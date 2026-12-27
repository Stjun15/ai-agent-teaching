/**
 * POST /api/chat —— 一轮对话（SSE 流式）
 *
 * 依据
 * ----
 * - `06-execution-plan.md` Phase 3 首个提交点 `feat(api): add chat sse endpoint`：
 *   「把 Phase 1 已跑通的 Agent 循环接入 HTTP 层 —— 一个提交点即可让前端对接」。
 * - `api-spec.md`「五、后端 SSE 服务端工具」的响应形态；
 *   「六、错误码」的状态码约定；「八、API 输入输出 Zod 校验」的输入校验要求。
 *
 * 本端点做什么
 * -----------
 * 校验请求体（Zod）→ 检查模型可用性 → 交给 `runAgentLoop` 跑一轮 → 返回 SSE 响应。
 * 就这三步。**它刻意是最小的**：
 *
 * - **不落库**。会话与消息的持久化是 Phase 5 的 `feat(api): add SSE message endpoint`。
 *   `06-execution-plan.md` 明确写了这条边界。这里不建 session、不写 message，
 *   否则 Phase 5 会变成「再实现一遍同样的落库逻辑」。
 * - **文本对话不做鉴权**。`api-spec.md` 的鉴权列标的是「是」，但本项目长期没有登录体系；
 *   只有图片分支要按档位放行识图能力，才解析一次身份做权益校验，文本链路保持原边界。
 * - **不 import SDK**。本文件只依赖 `runAgentLoop` 与纯逻辑模块 —— 与 `/api/health`
 *   同一个理由：路由层的依赖图越窄，构建产物越干净。
 *
 * 错误分两类，前端要知道区别
 * ------------------------
 * 1. **流开始之前失败**（请求体非法 / 没配密钥）→ 普通 JSON + 非 2xx 状态码，
 *    由 `jsonError` 产出。此时还没推过任何字节，回 JSON 才符合 HTTP 语义。
 * 2. **流开始之后失败**（模型报错、网络中断）→ 流内 `error` 事件，
 *    HTTP 状态码仍是 200（响应头早就发出去了，改不了）。这类失败在 loop.ts 里
 *    统一映射为 `LLM_ERROR`。
 *
 * 前端两种都要处理 —— 见 `src/lib/sse.ts`。
 */

import {
  DEFAULT_CITATION_COUNT,
  retrieveCitations,
  toCitationEvents,
  type CitationDraft,
} from "@/lib/agent/citations";
import {
  DASHSCOPE_API_KEY_ENV,
  isDashScopeApiKeyConfigured,
} from "@/lib/agent/dashscope-config";
import { runAgentLoop, type AgentLoopOptions } from "@/lib/agent/loop";
import {
  resolveStepAgent,
  resolveFollowUpPrompt,
} from "@/lib/agent/step-prompt";
import { runVisionReview } from "@/lib/agent/vision-review";
import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { chatUsageDb } from "@/lib/db";
import { entitlementsFor } from "@/lib/plans";
import { clientKeyFrom, enforceRateLimit } from "@/lib/security/rate-limit";
import { isReplicaDocPath } from "@/lib/replica-docs";
import { buildTeachingScript, parseSections } from "@/lib/teaching-script";
import { ChatRequestSchema } from "@/schemas";
import { listPages, type WikiPage } from "@/wiki";

/** 从 WikiPage 取可读标题。 */
function pageTitle(page: WikiPage): string {
  return (
    (page.frontmatter.name as string) ||
    (page.frontmatter.id as string) ||
    page.path.replace(/^concepts\//, "").replace(/\.md$/, "")
  );
}

/** 从正文中提取指定 H2 小节。未命中时返回空串。 */
function extractSections(body: string, headings: string[]): string {
  const all = parseSections(body);
  const selected = all.filter((s) => headings.includes(s.heading));
  if (selected.length === 0) return "";
  return selected.map((s) => `## ${s.heading}\n\n${s.content}`).join("\n\n");
}

/** 取正文首段前 N 个字符作为摘要，去掉换行。 */
function pageTeaser(body: string, maxLen = 100): string {
  const firstPara = body.split(/\n\n/)[0] ?? "";
  const flat = firstPara.replace(/\n/g, " ").trim();
  if (flat.length <= maxLen) return flat;
  return flat.slice(0, maxLen) + "…";
}

/**
 * 把检索片段渲染成系统提示词里的「本轮资料」。
 *
 * 为什么要放进提示词而不是只发 `citation` 事件
 * ------------------------------------------
 * `citation` 事件只让**学生**看到「参考了哪几页」，模型自己看不到这些片段，
 * 回答仍然是凭记忆写的。资料必须同时进提示词，检索才真正参与作答。
 *
 * 为什么每条截到 240 字：片段来自章节块，长的有上千字；三条全量注入会让每轮
 * 输入多出近千 token，而排序靠后的内容对回答的边际价值很低。240 字足够给出
 * 定性与关键句，代价可控。
 */
function formatCitationBlock(drafts: readonly CitationDraft[]): string {
  if (drafts.length === 0) return "";
  return [
    "## 本轮从知识库检索到的资料",
    "以下是和学生问题最相关的片段。回答有依据就基于它们；片段里没有的内容不要假装有。",
    "回答里用到某段资料时，**指名它是哪篇文章**（用方括号里的文章标题，例如「《System Prompt 设计》里说……」），",
    "不要只说「资料库提到」「有资料显示」——学生要能顺着名字自己去看原文。",
    "",
    ...drafts.map(
      (draft, index) =>
        `[资料 ${index + 1}]《${draft.title ?? draft.source}》（文件 ${draft.source}）\n` +
        draft.snippet.slice(0, 240),
    ),
  ].join("\n");
}

// Agent 内核依赖 node:sqlite 与 pi SDK，不能跑在 Edge Runtime。
export const runtime = "nodejs";

// 流式接口不能被静态化或缓存。
export const dynamic = "force-dynamic";

/** 把 Zod 的 issue 列表压成一行可读文本，避免把整个 issue 对象丢给前端。 */
function describeIssues(error: {
  issues: { path: PropertyKey[]; message: string }[];
}): string {
  return error.issues
    .map((issue) => {
      const path = issue.path.map(String).join(".");
      return path ? `${path}: ${issue.message}` : issue.message;
    })
    .join("; ");
}

export async function POST(req: Request): Promise<Response> {
  // 限流放在第一行：本端点没有身份（见文件头「不做鉴权」），只能按客户端 IP
  // 计数，所以它是整条路由里唯一必须在「知道这是谁」之前就拦的地方。
  // 取不到转发头时会归入同一个桶 —— 那是刻意的降级，理由见 rate-limit.ts。
  const limited = enforceRateLimit(clientKeyFrom(req), "chat");
  if (limited) return limited;

  let raw: unknown;
  try {
    raw = await req.json();
  } catch {
    return jsonError("INVALID_INPUT", "请求体不是合法 JSON。");
  }

  const parsed = ChatRequestSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(
      "INVALID_INPUT",
      `请求体不符合 ChatRequestSchema：${describeIssues(parsed.error)}`,
    );
  }

  // 提前失败，而不是让 loop 在流里抛错。理由：这里能给出「去配哪个环境变量」的
  // 可操作提示，而流内的 LLM_ERROR 只能给出 SDK 的原始报错。
  if (!isDashScopeApiKeyConfigured()) {
    return jsonError(
      "LLM_ERROR",
      `缺少环境变量 ${DASHSCOPE_API_KEY_ENV}，无法调用模型。请在 .env.local（已被 .gitignore 排除）或系统环境变量中设置，不要写进仓库。`,
    );
  }

  // 图片评审分支：学生提交了截图 → 先按档位校验识图权益，再走多模态视觉模型。
  // 个人档不支持识图；前端会禁用上传按钮，这里做后端硬拦截防止绕过 UI。
  if (parsed.data.images && parsed.data.images.length > 0) {
    const auth = await resolveStudent(req);
    if (!auth.ok) return auth.response;
    if (!entitlementsFor(auth.student.plan).supportsVision) {
      return jsonError(
        "FORBIDDEN",
        "个人档不支持识图，请到定价页获取激活码开通机构 / 企业档后使用。",
      );
    }

    const visionImages = parsed.data.images.map((dataUrl, i) => ({
      data: dataUrl,
      name: `screenshot-${i + 1}`,
    }));
    return runVisionReview(parsed.data.content, visionImages, req.signal);
  }

  // 免费档每讲追问额度：调用模型之前原子扣减，超额直接拒绝，不烧 token。
  // 自动开讲（silent）与演练场（无 moduleId）不属于「按讲追问」，不计数。
  if (parsed.data.silent !== true && parsed.data.moduleId !== undefined) {
    const auth = await resolveStudent(req);
    if (!auth.ok) return auth.response;

    const limit = entitlementsFor(auth.student.plan).moduleFollowUpLimit;
    if (limit !== null) {
      try {
        const usage = await chatUsageDb.consume(
          auth.student.id,
          parsed.data.moduleId,
          limit,
        );
        if (!usage.allowed) {
          return jsonError(
            "FORBIDDEN",
            `免费档每一讲最多追问 ${limit} 次（本讲已用 ${usage.used} 次）。开通机构 / 企业档后不限次。`,
          );
        }
      } catch (error) {
        return jsonError(
          "DB_ERROR",
          error instanceof Error ? error.message : String(error),
        );
      }
    }
  }

  // 身份层按学习步骤选（2026-09-19 修正）。与落库端点
  // `/api/session/[id]/message` 共用同一张表（`resolveStepAgent`）——
  // 两条管道、一份口径。这里曾经只给 loop 的临时答疑提示词，学生在
  // 「概念讲解」步骤得到的也是答疑口径的一句话（学生反馈：「概念讲解就
  // 一句话吗？」）。为什么 validate / practice 不在这张表里、为什么教学
  // 提示词必须是 Markdown 而非 JSON，见 step-prompt.ts 与
  // prompts/teaching-chat.ts 的头部注释。
  const stepAgent = resolveStepAgent(parsed.data.step);

  // 追问短答（2026-11-02）：学生在同一步骤已经看过讲稿，这一轮只是追问细节。
  // 完整讲解口径要 8~10 秒、2000 字以上，追问答疑不该这么重 —— 换成短答结构。
  // 前端判定（同步骤已有助手回复）在这里落地为独立提示词，见 `TEACHING_FOLLOWUP_PROMPT`。
  const followUpPrompt = parsed.data.followUp
    ? resolveFollowUpPrompt(parsed.data.step)
    : null;

  // 知识库检索（关键词 + 向量混合路）在这里**先启动**，不等它：
  // 下面的概念页读取与 MCP 工具发现都是异步的，三方交错进行，
  // 总等待约为 max(检索, 工具发现) 而不是各自相加。
  // 检索永不抛错（失败自动降级关键词、再失败返回空数组），所以不需要 catch。
  const citationsPromise = retrieveCitations(
    parsed.data.content,
    DEFAULT_CITATION_COUNT,
    parsed.data.moduleId === "platform-replica" ? "replica" : "default",
  );

  // 读概念页作为教学脚本注入系统提示词。
  // 不靠前端把数千字的内容硬塞进 `content`：那样会突破 5000 字限制，
  // 并且内容类数据不该挤在用户消息里。有 moduleId 才会读；读不到不报错
  //（可能该模块没有概念页），静默回退到纯身份层提示词。
  //
  // 2026-09-24 重构：不再用 `readFileSync` 裸读文件，改走 `@/wiki` 引擎 +
  // `buildTeachingScript` 按教学步骤裁剪段落。裸读绕过了 schema 校验
  //（frontmatter 缺字段不报错），而且全文注入浪费 token：
  // explain 阶段不需要"动手任务"，imitate 阶段不需要"定义"。
  let conceptScript = "";
  if (parsed.data.moduleId && parsed.data.step) {
    const result = buildTeachingScript(parsed.data.moduleId, parsed.data.step);
    if (result.sectionCount === 0 && result.script === "") {
      // 页面不存在或步骤无匹配段落：静默回退到纯身份层。
    } else {
      conceptScript = result.script;
    }
  } else {
    // 悬浮助教模式（无 step）：注入课程目录 + 知识库。
    // 复刻页悬浮球会带 moduleId 但不带 step，这里按复刻范围收敛：
    // 目录只列复刻的 8 篇，正文只注入总览（定义/为什么）与验收 rubric，
    // 阶段讲义细节交给本轮 RAG 检索，避免把 80KB 操作手册塞进提示词。
    const isReplicaFloating = parsed.data.moduleId === "platform-replica";
    try {
      const allPages = await listPages();
      const scopedPages = isReplicaFloating
        ? allPages.filter((page) => isReplicaDocPath(page.path))
        : allPages;
      if (scopedPages.length > 0) {
        // 课程目录：每篇标题 + 首段摘要
        const catalogLines = scopedPages.map((page) => {
          const name = pageTitle(page);
          const teaser = pageTeaser(page.body);
          return `- **${name}**：${teaser}`;
        });

        // 知识库正文
        const pageTexts = isReplicaFloating
          ? scopedPages.flatMap((page) => {
              const title = pageTitle(page);
              if (page.frontmatter.id === "platform-replica") {
                const body =
                  extractSections(page.body, [
                    "定义（开始前先看！）",
                    "为什么需要：最终目标",
                  ]) || page.body; // 降级：小节提取失败时回退全文
                return [`## ${title}\n\n${body}`];
              }
              if (page.path.endsWith("platform-replica-rubric.md")) {
                return [`## ${title}\n\n${page.body}`];
              }
              return [];
            })
          : allPages.map((page) => {
              const title = pageTitle(page);
              const isReplica = page.frontmatter.id === "platform-replica";
              const body = isReplica
                ? extractSections(page.body, [
                    "定义（开始前先看！）",
                    "为什么需要：最终目标",
                  ]) || page.body // 降级：小节提取失败时回退全文
                : page.body;
              return `## ${title}\n\n${body}`;
            });

        conceptScript = [
          isReplicaFloating ? "## 复刻项目知识库" : "## 课程知识库",
          isReplicaFloating
            ? "你正在复刻页面的悬浮助教里回答学生问题。以下是复刻项目的文档目录、项目总览与验收标准；阶段操作细节以本轮检索资料为准。"
            : "你是本课程的教学助教。以下是课程目录和全部教学文档。",
          "请基于这些文档回答学生问题，引用时指出出自哪篇文档。",
          "如果学生的问题与文档无关，可以用通用知识回答。",
          "",
          isReplicaFloating ? "### 文档目录" : "### 课程目录",
          ...catalogLines,
          "",
          "---",
          "",
          ...pageTexts,
        ].join("\n");
      }
    } catch {
      // listPages 失败：静默回退到纯身份层提示词。
    }
  }

  // 等检索结果：它同时供两处使用 —— ① 系统提示词的「本轮资料」，
  // ② 建流后先推给前端的 `citation` 事件（学生先看到参考了哪几页）。
  const citations = await citationsPromise;
  const citationScript = formatCitationBlock(citations);

  // 演练场 / 自动开讲可不登录；能解析到身份就按账号档位选模型，匿名按个人档。
  const planAuth = await resolveStudent(req);
  const studentPlan = planAuth.ok ? planAuth.student.plan : "personal";

  const loopOptions: AgentLoopOptions = {
    prompt: parsed.data.content,
    code: parsed.data.code,
    language: parsed.data.language,
    agent: parsed.data.agent ?? stepAgent.id,
    signal: req.signal,
    history: parsed.data.history,
    preludeEvents: toCitationEvents(citations),
    plan: studentPlan,
  };
  // 身份层系统提示词 + 概念页教学脚本 + 本轮检索资料拼接。
  // 概念脚本在前：让模型先看到「怎么教」，再看「身份是什么」，最后看材料。
  const parts = [
    conceptScript,
    followUpPrompt ?? stepAgent.systemPrompt,
    citationScript,
  ].filter((p) => p !== "");
  // 复刻项目的阶段上下文（可选）：让学生不必重复描述自己卡在哪一步。
  // 只注入位置，不注入教材 —— 教材已随 moduleId 的概念页进来。
  if (parsed.data.phaseContext) {
    parts.push(
      "## 学生当前所处位置（复刻项目实时上下文）\n" +
        parsed.data.phaseContext +
        "\n回答时默认学生就停在这一步，直接针对它给指导，不要反问「你做到哪一步了」。",
    );
  }
  if (parts.length > 0) {
    loopOptions.systemPrompt = parts.join("\n\n");
  }

  // MCP 工具发现：动态导入避免 MCP SDK 进客户端 bundle。
  // 发现失败（未装依赖、进程启动失败）时静默回退 —— 不影响对话功能。
  try {
    const { discoverTools } = await import("@/lib/agent/tools/mcp-discover");
    const { tools: mcpCustomTools, error: mcpError } = await discoverTools();
    if (mcpCustomTools.length > 0) {
      const names = mcpCustomTools.map((t) => t.name);
      loopOptions.extraTools = [...(loopOptions.extraTools ?? []), ...names];
      loopOptions.extraCustomTools = [
        ...(loopOptions.extraCustomTools ?? []),
        ...mcpCustomTools,
      ];
    }
    if (mcpError) {
      console.warn("[mcp] Wiki 工具发现失败（对话不受影响）:", mcpError);
    }
  } catch {
    // MCP SDK 未安装或加载失败 —— 静默回退
  }

  // verify_phase 工具：学生说「帮我验收 XX」时，Agent 调它对采集的项目文件
  // 跑静态核验。采集文件由前端经请求转发（sessionStorage → collectedFiles），
  // 工厂闭包持有 —— 工具读的是**本次请求**带进来的数据，服务端不落盘。
  if (parsed.data.collectedFiles) {
    const { createVerifyPhaseTool } =
      await import("@/lib/agent/tools/verify-phase");
    // phaseHint = 子页面 ?phase=N 的真值，工具据此纠偏模型的 phaseIndex。
    const tool = createVerifyPhaseTool(
      parsed.data.collectedFiles,
      parsed.data.phaseHint,
    );
    loopOptions.extraTools = [...(loopOptions.extraTools ?? []), tool.name];
    loopOptions.extraCustomTools = [
      ...(loopOptions.extraCustomTools ?? []),
      tool,
    ];
  }

  const { response } = runAgentLoop(loopOptions);

  return response;
}
