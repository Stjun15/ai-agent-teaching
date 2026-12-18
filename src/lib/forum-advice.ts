/**
 * 平台进化 → 建议文档（演示用模型链路）
 *
 * 设计
 * ----
 * 用真实模型把「本周最高赞评论」翻译成**可执行建议**：课程讨论区产出
 * 《教学文档优化建议》，平台讨论区产出《平台修改建议文档》。模型只输出结构化
 * 建议（Zod 校验），文档正文由 `renderAdviceDocument` 按固定模板拼成 Markdown ——
 * 这样文档结构不会随模型发挥而漂移，下载下来的 .md 与页面上看到的是同一份内容。
 * 两条提示词都是 TS 常量、随仓库走 Git；校验失败把**字段级错误**回喂重试
 * （不是只说「格式错了」）。
 *
 * 为什么有规则兜底
 * ----------------
 * 演示现场不能因为端点欠费 / 限流 / 网络抖动就白屏。重试用尽或调用抛错时，
 * 用评论文本关键词生成一组**同样具体**的建议，并明确 `usedFallback: true` ——
 * 兜底不会被冒充成模型判断，界面上会如实标注。
 *
 * 权限边界
 * --------
 * 会话统一走 `createSession`（资源发现全关、无工具、思考关），评论正文由
 * 服务端从精选窗口现取后传入，不接受客户端自带文本，避免提示注入。
 */

import {
  FEEDBACK_EFFECT_LABELS,
  FEEDBACK_STATUS_LABELS,
  type HistoryAdvice,
} from "@/schemas";
import {
  ADVICE_DOC_TITLES,
  ADVICE_PRIORITY_LABELS,
  ForumAdviceSchema,
  type AdviceDocument,
  type AdviceItem,
  type AdvicePriority,
  type ForumAdvice,
} from "@/schemas/forum-advice";
import type { DigestArea, DigestEntry } from "@/schemas/forum-digest";

import {
  readDashScopeSettings,
  type DashScopeEnv,
} from "./agent/dashscope-config";
import { extractJson } from "./agent/runtime";
import { createSession } from "./agent/session";

/** 最多尝试 3 次（首次 + 2 次重试），与 Agent 内核口径一致。 */
const MAX_RETRIES = 2;
/** 回喂原文截断长度，防止长评论把重试请求撑爆。 */
const RAW_FEEDBACK_LIMIT = 800;

interface AdvisorPrompt {
  role: string;
  task: string;
  targetRule: string;
  detailRule: string;
}

const COURSE_PROMPT: AdvisorPrompt = {
  role: "教学文档优化顾问",
  task: "阅读学生在课程讨论区的入选回复，提炼出能改进课程文档的具体建议，用于生成《教学文档优化建议》文档。",
  targetRule:
    "target 必须落到具体对象：某一讲（如「第 3 讲 RAG 检索增强生成」）、某个概念页，或「全站术语表」。评论没指明讲次时写「课程通用」。",
  detailRule:
    "detail 必须是可执行动作（补充什么例子、拆分哪一步、定义哪个术语、补哪段前置说明），禁止「建议进一步优化」「可以加强说明」这类空话。",
};

const PLATFORM_PROMPT: AdvisorPrompt = {
  role: "平台体验优化顾问",
  task: "阅读学生在平台讨论区的入选回复，提炼出能改进这个教学平台的具体建议，用于生成《平台修改建议文档》。",
  targetRule:
    "target 必须落到具体页面或功能：如「论坛页」「讲次学习页」「学习报告页」「登录流程」「平台进化演示页」。不要写「平台整体」这种空泛对象。",
  detailRule:
    "detail 必须是可执行动作（改哪个交互、加什么引导、补什么状态反馈、修哪类错误），禁止「提升用户体验」这类空话。",
};

const ADVISOR_PROMPTS: Record<DigestArea, AdvisorPrompt> = {
  course: COURSE_PROMPT,
  platform: PLATFORM_PROMPT,
};

/** 系统提示词：角色、边界、输出格式。随仓库走 Git，不拼运行时数据。 */
export function advisorSystemPrompt(kind: DigestArea): string {
  const p = ADVISOR_PROMPTS[kind];
  return [
    `你是「${p.role}」，服务于一个教 Java 工程师学 AI 工程的课程站。`,
    "",
    `任务：${p.task}`,
    "",
    "硬性边界：",
    "1. 只依据提供的评论与问题标题，不要臆造课程内容，不要凭空编造讲次或页面。",
    "2. 输出 1~3 条建议，按重要性从高到低。宁可少而准，不要多而空。",
    `3. ${p.targetRule}`,
    `4. ${p.detailRule}`,
    "5. evidence 必须引用评论原文里的短句（不超过 40 字），便于人工复核。",
    "6. 你的职责是提炼建议要点，文档正文由系统按固定模板生成：不要输出 Markdown 文档或代码，只输出 JSON 建议。",
    "",
    "输出格式：严格 JSON，不要 Markdown 围栏，不要任何解释或寒暄。",
    "{",
    '  "summary": "一句话概括这批评论反映的问题（10~200字）",',
    '  "suggestions": [',
    "    {",
    '      "title": "建议标题（2~60字）",',
    '      "detail": "具体做法（10~300字）",',
    '      "target": "落到哪一讲/哪个页面（2~120字）",',
    '      "evidence": "评论原句（2~160字）",',
    '      "priority": "high|medium|low"',
    "    }",
    "  ]",
    "}",
  ].join("\n");
}

/** 用户消息：只有「这次的材料」，重试时原样带上并追加字段级错误。 */
export function advisorUserMessage(
  kind: DigestArea,
  entry: DigestEntry,
  history: readonly HistoryAdvice[] = [],
): string {
  const areaLabel = kind === "course" ? "课程讨论区" : "平台讨论区";
  const historyLines = history.length
    ? [
        "",
        "## 历史建议与采纳情况（最近 30 天，供你避免重复）",
        ...history.map(
          (item) =>
            `- ${FEEDBACK_STATUS_LABELS[item.status]}${item.effect ? `（${FEEDBACK_EFFECT_LABELS[item.effect]}）` : ""}：${item.title} → 目标 ${item.target}`,
        ),
        "上面已经提过且被采纳的建议，这次不要原样重复；如果同类问题再次出现，请说明上次为什么没解决、这次改提什么。",
      ]
    : [];
  return [
    `## 本次材料：${areaLabel}的入选回复`,
    "",
    `- 所属问题：${entry.questionTitle}`,
    `- 评论作者：${entry.authorName}（${entry.upvotes} 赞）`,
    `- 同问题共有 ${entry.answerCount} 条回答、${entry.views} 次浏览`,
    "- 这条是最近七天内该区赞数最高的一条回复",
    "",
    "评论正文：",
    entry.excerpt,
    ...historyLines,
    "",
    "请按系统提示词的输出格式返回 JSON。",
  ].join("\n");
}

export interface ForumAdviceResult {
  advice: ForumAdvice | null;
  usedFallback: boolean;
  model: string;
  tokens: { input: number; output: number };
  durationMs: number;
  attempts: number;
  error?: string;
  rawText: string;
}

/** 跑一轮非流式对话，只收集正文增量与 token 用量。 */
async function collectCompletion(options: {
  systemPrompt: string;
  userMessage: string;
  env?: DashScopeEnv;
  signal?: AbortSignal;
}): Promise<{ text: string; tokens: { input: number; output: number } }> {
  let text = "";
  const tokens = { input: 0, output: 0 };

  const handle = await createSession({
    systemPrompt: options.systemPrompt,
    onEvent: (event) => {
      if (event.type === "message_update") {
        const inner = event.assistantMessageEvent;
        if (inner.type === "text_delta") text += inner.delta;
        return;
      }
      if (event.type === "turn_end" && event.message.role === "assistant") {
        tokens.input += event.message.usage.input;
        tokens.output += event.message.usage.output;
      }
    },
    // 结构化输出不要思考链：那些 token 只是等待时间。
    thinkingLevel: "off",
    env: options.env,
    signal: options.signal,
  });

  try {
    await handle.prompt(options.userMessage);
  } finally {
    handle.dispose();
  }

  return { text, tokens };
}

/**
 * 生成建议文档。模型不可用时返回规则兜底结果，绝不抛错给 API 层。
 */
export async function deriveAdvice(options: {
  kind: DigestArea;
  entry: DigestEntry;
  /** 最近 30 天的历史建议与采纳状态，注入用户消息避免重复提建议。 */
  history?: readonly HistoryAdvice[];
  env?: DashScopeEnv;
  signal?: AbortSignal;
}): Promise<ForumAdviceResult> {
  const started = Date.now();
  const systemPrompt = advisorSystemPrompt(options.kind);
  const baseMessage = advisorUserMessage(
    options.kind,
    options.entry,
    options.history,
  );
  const model = readDashScopeSettings(options.env).textModel;

  let rawText = "";
  let tokens = { input: 0, output: 0 };
  let attempts = 0;
  let lastError = "";

  try {
    for (let i = 0; i <= MAX_RETRIES; i += 1) {
      attempts += 1;
      const userMessage =
        i === 0
          ? baseMessage
          : [
              baseMessage,
              "",
              "## 上一次输出未通过校验",
              `错误：${lastError}`,
              ...(rawText
                ? [
                    "",
                    "你上一次的输出（已截断）：",
                    rawText.slice(0, RAW_FEEDBACK_LIMIT),
                  ]
                : []),
              "",
              "请修正后重新输出完整 JSON。",
            ].join("\n");

      const turn = await collectCompletion({
        systemPrompt,
        userMessage,
        env: options.env,
        signal: options.signal,
      });
      rawText = turn.text;
      tokens = {
        input: tokens.input + turn.tokens.input,
        output: tokens.output + turn.tokens.output,
      };

      const json = extractJson(turn.text);
      if (json === null) {
        lastError = "输出里找不到 JSON 对象。";
        continue;
      }

      let parsed: unknown;
      try {
        parsed = JSON.parse(json);
      } catch (error) {
        lastError = `JSON 解析失败：${error instanceof Error ? error.message : String(error)}`;
        continue;
      }

      const result = ForumAdviceSchema.safeParse(parsed);
      if (result.success) {
        return {
          advice: result.data,
          usedFallback: false,
          model,
          tokens,
          durationMs: Date.now() - started,
          attempts,
          rawText,
        };
      }

      lastError = `Zod 校验失败：${result.error.issues
        .slice(0, 5)
        .map((issue) => `${issue.path.join(".") || "(根)"} ${issue.message}`)
        .join("；")}`;
    }
  } catch (error) {
    lastError = error instanceof Error ? error.message : String(error);
  }

  return {
    advice: ruleBasedAdvice(options.kind, options.entry),
    usedFallback: true,
    model,
    tokens,
    durationMs: Date.now() - started,
    attempts,
    ...(lastError ? { error: lastError } : {}),
    rawText,
  };
}

function clip(text: string, max = 40): string {
  const clean = text.replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max)}…` : clean;
}

/** 规则式兜底：按评论关键词给出同样具体的建议，并标明来源不是模型。 */
export function ruleBasedAdvice(
  kind: DigestArea,
  entry: DigestEntry,
): ForumAdvice {
  const text = `${entry.questionTitle} ${entry.excerpt}`;
  const evidence = clip(entry.excerpt);
  const target = entry.questionTitle;
  const suggestions: AdviceItem[] = [];

  const push = (
    title: string,
    detail: string,
    priority: AdvicePriority,
    specificTarget = target,
  ) => {
    if (suggestions.length >= 3) return;
    suggestions.push({
      title,
      detail,
      target: clip(specificTarget, 120),
      evidence,
      priority,
    });
  };

  if (kind === "course") {
    if (/例子|示例|案例|实操|代码|演示/.test(text)) {
      push(
        "补一个可运行的最小示例",
        "在对应讲次增加一段能直接复制运行的示例代码，并把代码逐行与讲解对应起来，避免学生只知道概念不知道怎么写。",
        "high",
      );
    }
    if (/不懂|没听懂|看不懂|解释|说明|术语|概念/.test(text)) {
      push(
        "补前置概念与术语定义",
        "在讲稿开头增加一页「先要知道什么」，把这段评论里提到的术语逐一定义，并链接到已有概念页。",
        "high",
      );
    }
    if (/步骤|顺序|流程|卡住|卡在|哪一步/.test(text)) {
      push(
        "拆分操作步骤并标出检查点",
        "把该讲的操作流程拆成编号步骤，每步补一个「做对了会看到什么」的检查点，让学生能自己定位卡在哪一步。",
        "medium",
      );
    }
    if (/练|作业|习题|实践/.test(text)) {
      push(
        "补一道针对性练习",
        "为该讲增加一道从这条评论出发的小练习，给出输入、期望输出和判分要点，让学生立刻验证理解。",
        "medium",
      );
    }
  } else {
    if (/卡|慢|性能|加载|转圈/.test(text)) {
      push(
        "定位并优化慢路径",
        "给对应页面加请求计时日志，找出耗时最长的一段；对重复请求加缓存，对长任务给出进度反馈，避免用户以为卡死。",
        "high",
      );
    }
    if (/找不到|入口|导航|隐藏|位置/.test(text)) {
      push(
        "补齐入口与导航指引",
        "在相关页面显眼位置加入直达入口，并在首次进入时用一句话说明它解决什么问题，减少学生到处找功能的时间。",
        "high",
      );
    }
    if (/报错|失败|错误|异常|500|bug/i.test(text)) {
      push(
        "把失败原因说清楚",
        "给该操作补上可读的错误文案与恢复动作：告诉用户失败在哪一步、能不能重试、失败后数据有没有写入。",
        "high",
      );
    }
    if (/按钮|交互|体验|流程|反馈/.test(text)) {
      push(
        "补全操作状态反馈",
        "为对应按钮补上 loading / 成功 / 失败三态，关键操作完成后给出明确回执，避免用户重复点击。",
        "medium",
      );
    }
  }

  if (suggestions.length === 0) {
    push(
      kind === "course" ? "把这条疑问写进讲稿" : "把这条反馈列入迭代清单",
      kind === "course"
        ? "在对应讲次增加一个常见问题小节，直接回答这条评论提出的问题，并附上可验证的例子。"
        : "在对应页面的说明区补充这条反馈涉及的行为说明，并明确后续版本会如何调整。",
      "medium",
    );
  }

  return {
    summary: `（规则兜底，非模型输出）根据「${clip(entry.questionTitle, 40)}」下的入选回复，归纳出 ${suggestions.length} 条可核对的改进方向。`,
    // 规则兜底没有「模型引用原句」可言，evidence 如实标成规则命中的片段。
    suggestions: suggestions.map((item) => ({
      ...item,
      evidence: `${item.evidence}（规则匹配，非模型引用）`,
    })),
  };
}

export interface AdviceDocumentMeta {
  /** 本次生成的时刻（ISO），文档抬头与文件名日期都取它。 */
  generatedAt: string;
  model: string;
  usedFallback: boolean;
  durationMs: number;
  tokens: { input: number; output: number };
  attempts: number;
  error?: string;
}

const AREA_LABELS: Record<DigestArea, string> = {
  course: "课程讨论区",
  platform: "平台讨论区",
};

/** 压成单行：模型返回的字段若自带换行，会把 Markdown 结构顶断。 */
function oneLine(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * 把结构化建议拼成一份完整的 Markdown 建议文档。
 *
 * 为什么不让模型直接写文档：结构固定（标题 / 背景 / 建议清单 / 材料来源）才
 * 保证两区产物形态一致，也才能让页面展示与下载下来的 .md 出自同一份数据。
 */
export function renderAdviceDocument(
  kind: DigestArea,
  entry: DigestEntry,
  advice: ForumAdvice,
  meta: AdviceDocumentMeta,
  history: readonly HistoryAdvice[] = [],
): AdviceDocument {
  const title = ADVICE_DOC_TITLES[kind];
  const date = meta.generatedAt.slice(0, 10);
  const generatedAt = `${meta.generatedAt.slice(0, 16).replace("T", " ")} UTC`;
  const lines: string[] = [
    `# ${title}`,
    "",
    `> 生成于 ${generatedAt} · 来源：${AREA_LABELS[kind]}最近七天入选回复`,
  ];
  if (meta.usedFallback) {
    lines.push("> 注意：本次为规则兜底结果，不是模型输出。");
  }
  lines.push("", "## 背景", "", oneLine(advice.summary), "", "## 建议清单", "");

  advice.suggestions.forEach((item, index) => {
    lines.push(
      `### ${index + 1}. ${oneLine(item.title)}`,
      "",
      `- 优先级：${ADVICE_PRIORITY_LABELS[item.priority]}`,
      `- 目标：${oneLine(item.target)}`,
      `- 依据：${oneLine(item.evidence)}`,
      "",
      oneLine(item.detail),
      "",
    );
  });

  lines.push(
    "## 材料来源",
    "",
    `- 分区：${AREA_LABELS[kind]}`,
    `- 所属问题：${oneLine(entry.questionTitle)}`,
    `- 入选回复：${oneLine(entry.authorName)}（${entry.upvotes} 赞）`,
    `- 原帖：${entry.href}`,
    "",
  );

  if (history.length) {
    lines.push("## 历史建议与采纳情况", "");
    for (const item of history) {
      lines.push(
        `- ${FEEDBACK_STATUS_LABELS[item.status]}${item.effect ? `（${FEEDBACK_EFFECT_LABELS[item.effect]}）` : ""}：${oneLine(item.title)} → ${oneLine(item.target)}（${item.createdAt.slice(0, 10)}）`,
      );
    }
    lines.push("");
  }

  lines.push(
    "---",
    "",
    meta.usedFallback
      ? `*生成方式：规则兜底（非模型输出）${meta.error ? ` · ${oneLine(meta.error)}` : ""}*`
      : `*生成方式：模型 ${meta.model} · ${meta.durationMs} ms · 输入 ${meta.tokens.input} / 输出 ${meta.tokens.output} token · 尝试 ${meta.attempts} 次*`,
    "",
  );

  return {
    title,
    filename: `${title}-${date}.md`,
    markdown: lines.join("\n"),
  };
}
