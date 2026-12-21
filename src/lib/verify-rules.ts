/**
 * 复刻阶段自动核验规则 —— 六份 `skills/platform-replica-XX-check.md` 的结构化提取
 *
 * 为什么规则放在这里而不是让模型现场发挥
 * ------------------------------------
 * 六份 check skill 已经写好了每个阶段「验什么、怎么判定、修不好去哪找」的完整
 * 规则（44 个检查点）。把它们变成**结构化常量**，核验就从「模型口头判断」升级为
 * 「程序化断言」：✓/✗ 是代码算出来的，不是模型说出来的 —— 评分 Agent 可以直接
 * 采信（rubric 的「说明了 ≠ 验证了」条款由此有了程序级证据）。
 *
 * 执行环境纪律
 * -----------
 * 规则全部是「读文件 + 正则匹配」的静态检查：**永不执行学生项目的代码**
 * （不跑 npm/node/child_process）。运行期才能验证的条目（如「重启服务后数据还在」）
 * 用 `runtime: true` 标注 —— 引擎对这类规则输出「需运行验证」而不是给 ✓。
 */

/** 一条子检查：在某个文件里找某个模式。 */
export interface PatternRule {
  label: string;
  regex: string;
  /** 命中失败时给学生的修复指引（指路，不代修）。 */
  fix: string;
}

/** 一条检查：文件存在性 + 若干嵌套模式。 */
export interface FileRule {
  label: string;
  /** 相对学生项目根的路径候选：命中任意一个即视为存在。 */
  paths: readonly string[];
  patterns?: readonly PatternRule[];
  /** 文件缺失时的修复指引。 */
  fix: string;
}

/**
 * 运行期条目：静态检查覆盖不到（要真的重启服务/调 API），引擎不给 ✓，
 * 输出「需运行验证」与操作步骤。
 */
export interface RuntimeRule {
  label: string;
  steps: string;
}

export interface PhaseRules {
  phaseIndex: number;
  title: string;
  files: readonly FileRule[];
  runtime: readonly RuntimeRule[];
}

/**
 * 提取自六份 check skill。路径候选覆盖讲义里出现过的合理变体；
 * 正则以字符串存放（引擎侧 `new RegExp`），避免常量文件里转义噪音。
 */
export const VERIFY_RULES: readonly PhaseRules[] = [
  {
    phaseIndex: 0,
    title: "启动台",
    files: [
      {
        label: "teaching-platform 项目存在",
        paths: ["package.json"],
        patterns: [
          {
            label: "Next.js 依赖",
            regex: '"next"\\s*:',
            fix: "package.json 里没有 next 依赖——按第一斧步骤补装",
          },
        ],
        fix: "还没建项目——回到启动台第 2 步跑 npx create-next-app teaching-platform",
      },
    ],
    runtime: [
      {
        label: "Node ≥ 22.5 与 dev server 可启动",
        steps:
          "在你的终端跑 node --version（需 v22.5.0+），再跑 npm run dev 并打开 localhost:3000 看到 Next.js 欢迎页。",
      },
      {
        label: "Git 已存档",
        steps:
          "在项目目录跑 git log --oneline，确认至少 1 条「空项目跑通」commit。",
      },
    ],
  },
  {
    phaseIndex: 1,
    title: "第一斧 · 对话骨架",
    files: [
      {
        label: "API 路由 route.ts（SSE 流式）",
        paths: ["src/app/api/chat/route.ts", "app/api/chat/route.ts"],
        patterns: [
          {
            label: "流式响应（ReadableStream / upstream.body）",
            regex: "ReadableStream|upstream\\.body",
            fix: "把模型的响应流原样桥接出去：new Response(upstream.body, ...) 或 new ReadableStream(...)",
          },
          {
            label: "text/event-stream",
            regex: "text/event-stream",
            fix: "响应头要有 Content-Type: text/event-stream",
          },
          {
            label: "stream: true（关闭缓冲）",
            regex: "stream:\\s*true",
            fix: "调用模型时记得传 stream: true",
          },
          {
            label: "System Prompt（角色定义）",
            regex: "system|role.*system",
            fix: "请求体里要有 role: system 的导师角色提示词",
          },
        ],
        fix: "新建 src/app/api/chat/route.ts——按第一斧讲义搭 SSE 端点",
      },
      {
        label: "前端组件 chat-panel.tsx（SSE 解码 + 打字机）",
        // 讲义与任务卡让学生把组件建在 src/components/chat/ 下，
        // 扁平路径只是合理变体——先列讲义路径，避免「照着讲义做却判缺文件」。
        paths: [
          "src/components/chat/chat-panel.tsx",
          "components/chat/chat-panel.tsx",
          "src/components/chat-panel.tsx",
          "app/chat-panel.tsx",
          "src/app/chat-panel.tsx",
          "components/chat-panel.tsx",
        ],
        patterns: [
          {
            label: "'use client'",
            regex: "[\"']use client[\"']",
            fix: "组件第一行加 'use client'",
          },
          {
            label: "useState（messages）",
            regex: "useState",
            fix: "消息列表要用 useState 保存",
          },
          {
            label: "fetch（POST /api/chat）",
            regex: "fetch\\(",
            fix: "要 fetch 你自己的 /api/chat",
          },
          {
            label: "reader（SSE 解码）",
            regex: "\\.getReader|response\\.body",
            fix: "用 response.body.getReader() 读 SSE 流",
          },
          {
            label: "TextDecoder",
            regex: "TextDecoder",
            fix: "用 TextDecoder 解码 SSE 字节流",
          },
          {
            label: "打字机效果",
            regex: "setMessages|setStreaming",
            fix: "每收到一段 delta 就 setState 追加——打字机效果由此而来",
          },
        ],
        fix: "新建对话组件（chat-panel.tsx）——按第一斧讲义实现打字机渲染",
      },
    ],
    runtime: [
      {
        label: "对话实测",
        steps:
          "在页面发一条消息，确认回答逐字出现（打字机），且 AI 被约束成导师口吻。",
      },
    ],
  },
  {
    phaseIndex: 2,
    title: "第二斧 · 多步 Agent",
    files: [
      {
        label: "Agent 循环（agent-loop）",
        paths: [
          "src/lib/agent-loop.ts",
          "src/lib/agent/agent-loop.ts",
          "lib/agent-loop.ts",
        ],
        patterns: [
          {
            label: "循环结构（while/for）",
            regex: "while|for\\s*\\(",
            fix: "Agent Loop 需要 while/for 包住模型调用",
          },
          {
            label: "tools 参数",
            regex: "tools",
            fix: "模型调用要传 tools 数组",
          },
          {
            label: "tool_calls 解析",
            regex: "tool_calls|toolCalls",
            fix: "要解析模型返回的 tool_calls 并执行",
          },
        ],
        fix: "新建 src/lib/agent-loop.ts——按第二斧讲义实现循环",
      },
      {
        label: "出题 Schema 校验",
        paths: [
          "src/lib/question-schema.ts",
          "src/schemas/question.ts",
          "lib/question-schema.ts",
        ],
        patterns: [
          {
            label: "zod/字段校验",
            regex: "zod|safeParse|options|answer",
            fix: "出题结果要用 Schema 校验（选项/答案/解析）",
          },
        ],
        fix: "新建题目 Schema——第二斧讲义有完整的字段定义",
      },
    ],
    runtime: [
      {
        label: "讲课三步实测",
        steps:
          "对 Agent 说「讲一个概念」，确认输出顺序为：讲概念 → 给示范 → 出测验题。",
      },
    ],
  },
  {
    phaseIndex: 3,
    title: "第三斧 · 知识 + 数据库 + 点评",
    files: [
      {
        label: "RAG 注入函数",
        paths: [
          "src/lib/rag-inject.ts",
          "src/lib/agent/rag-inject.ts",
          "lib/rag-inject.ts",
        ],
        patterns: [
          {
            label: "注入函数导出",
            regex: "injectKnowledge|ragInject",
            fix: "要导出注入函数（如 injectKnowledge）",
          },
        ],
        fix: "新建 src/lib/rag-inject.ts——按第三斧讲义注入检索到的知识",
      },
      {
        label: "向量索引脚本",
        paths: ["scripts/index.ts", "scripts/embed.ts", "script/index.ts"],
        patterns: [
          {
            label: "Embedding 调用",
            regex: "embed|Embedding",
            fix: "索引脚本要调用 Embedding API",
          },
          {
            label: "向量表",
            regex: "knowledge_embeddings|embeddings",
            fix: "向量要存进 knowledge_embeddings 表",
          },
        ],
        fix: "新建离线索引脚本 scripts/index.ts",
      },
      {
        label: "SQLite 持久化",
        paths: [
          "src/lib/db.ts",
          "src/lib/db/index.ts",
          "lib/db.ts",
          "src/lib/store.ts",
        ],
        patterns: [
          {
            label: "node:sqlite / 数据库连接",
            regex: "node:sqlite|better-sqlite|DatabaseSync",
            fix: "用 Node 22.5 内置的 node:sqlite 建库",
          },
          {
            label: "建表语句",
            regex: "CREATE TABLE",
            fix: "要有 CREATE TABLE（进度/点评结果）",
          },
        ],
        fix: "新建 src/lib/db.ts——按第三斧讲义建库建表",
      },
    ],
    runtime: [
      {
        label: "持久化实测",
        steps:
          "完成一次点评后 Ctrl+C 停服务再重启，确认进度与点评分数还在；可用 SQLite 工具查 dev.db 行数。",
      },
    ],
  },
  {
    phaseIndex: 4,
    title: "龙骨 · 页面连线",
    files: [
      {
        label: "首页 page.tsx",
        paths: ["src/app/page.tsx", "app/page.tsx"],
        patterns: [
          {
            label: "学习中心入口",
            regex: "learn|学习中心",
            fix: "首页要有通往 /learn 的入口",
          },
        ],
        fix: "确认 src/app/page.tsx 存在且有导航",
      },
      {
        label: "学习中心页",
        paths: ["src/app/learn/page.tsx", "app/learn/page.tsx"],
        patterns: [
          {
            label: "模块列表/入口",
            regex: "modules|模块|platform-replica",
            fix: "学习中心要列出十二讲模块",
          },
        ],
        fix: "新建 src/app/learn/page.tsx",
      },
      {
        label: "工作区页",
        paths: [
          "src/app/learn/[id]/page.tsx",
          "src/app/learn/[moduleId]/page.tsx",
          "app/learn/[id]/page.tsx",
        ],
        patterns: [
          {
            label: "动态路由 + 聊天面板",
            regex: "params|moduleId|ChatPanel|chat",
            fix: "工作区要接收动态路由参数并挂上聊天组件",
          },
        ],
        fix: "新建 src/app/learn/[id]/page.tsx",
      },
      {
        label: "报告页",
        paths: ["src/app/report/page.tsx", "app/report/page.tsx"],
        patterns: [
          {
            label: "进度/掌握度数据",
            regex: "mastery|progress|掌握|进度",
            fix: "报告页要读学习进度数据",
          },
        ],
        fix: "新建 src/app/report/page.tsx",
      },
      {
        label: "定价页",
        paths: ["src/app/pricing/page.tsx", "app/pricing/page.tsx"],
        patterns: [
          {
            label: "档位/价格展示",
            regex: "定价|价格|套餐|pricing|plan",
            fix: "定价页要展示三档合作方式与价格",
          },
        ],
        fix: "新建 src/app/pricing/page.tsx",
      },
    ],
    runtime: [
      {
        label: "导航走查实测",
        steps:
          "浏览器里从首页走到学习中心 → 工作区 → 报告 → 定价，每页都能打开且互相可达（localhost:3000 本地跑通即可，不用部署）。",
      },
    ],
  },
  {
    phaseIndex: 5,
    title: "结算",
    files: [
      {
        label: "项目提交留痕",
        paths: [".git/HEAD"],
        patterns: [],
        fix: "项目还没有 git 仓库——在项目目录跑 git init 并提交存档",
      },
    ],
    runtime: [
      {
        label: "commit 数量",
        steps:
          "跑 git log --oneline，确认 5 条以上有意义的 commit（过程留痕）。",
      },
      {
        label: "逐条对照验收清单",
        steps:
          "把 8 条验收清单逐条过一遍，确认每条都有证据；然后在下方验收证据区补齐。",
      },
    ],
  },
];

/** 取某阶段的规则；越界返回 undefined。 */
export function getPhaseRules(phaseIndex: number): PhaseRules | undefined {
  return VERIFY_RULES.find((r) => r.phaseIndex === phaseIndex);
}

/** 从自然语言抽阶段序号（「启动台」=0…「结算」=5）；匹配不到返回 null。 */
export function parsePhaseIndex(text: string): number | null {
  const patterns: Array<[RegExp, number]> = [
    [/启动台/, 0],
    [/(第一斧|对话骨架|第一节|第 ?1 节)/, 1],
    [/(第二斧|多步 ?agent|第二节|第 ?2 节)/i, 2],
    [/(第三斧|知识.*数据库.*点评|第三节|第 ?3 节)/, 3],
    [/(龙骨|页面连线|第四节|第 ?4 节)/, 4],
    [/(结算|第五节|第 ?5 节)/, 5],
  ];
  for (const [re, idx] of patterns) {
    if (re.test(text)) return idx;
  }
  return null;
}
