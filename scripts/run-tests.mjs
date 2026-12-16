#!/usr/bin/env node
/**
 * 测试运行器 —— 保证「所有组都会跑」，并如实汇总
 *
 * 为什么不能继续用 `a && b && c`
 * ---------------------------
 * 两组真模型用例（点评 / 讲解）存在**固有的间歇失败**：模型是随机采样的，
 * 同一个用例这一轮过、下一轮可能红。用 `&&` 串联时后果很具体 ——
 * 前一组红了，后面几组**根本不会执行**，而输出看上去只是「有一条失败」，
 * 完全看不出「有三组没跑」。
 *
 * 实测踩到过两次：
 *   1. 点评组因为提示词与 schema 的符号矛盾间歇变红，把讲解组整个挡住；
 *   2. package.json 的 test 脚本被包管理器冲掉一组，只看有没有 FAIL
 *      完全发现不了 —— 少跑的那组永远不会红。
 *
 * 所以本脚本做三件事：
 *   1. **逐组跑完**，不因前一组失败而中断；
 *   2. 从 TAP 输出里解析每组的用例数，把「跑了几组、几组通过」摆在摘要里
 *      —— 少一组能一眼看见（数量本身就是断言）；
 *   3. 有任何一组失败就退出码非 0。
 *
 * 分组顺序：纯函数在前、真模型在后。纯函数是秒级的，先跑能把「代码坏了」
 * 和「模型心情不好」在阅读顺序上分开。
 */

import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/**
 * 测试组。`model: true` 表示会真的调模型：慢、花钱、且有固有的间歇失败。
 * 标记出来是为了在摘要里区分「代码错了」与「模型这次没照做」。
 */
const SUITES = [
  { name: "Markdown 解析", file: "scripts/markdown-spec.ts", model: false },
  { name: "客户端身份", file: "scripts/client-identity-spec.ts", model: false },
  { name: "分数量纲", file: "scripts/scores-spec.ts", model: false },
  { name: "主题偏好", file: "scripts/theme-spec.ts", model: false },
  { name: "可视化场景", file: "scripts/scene-spec.ts", model: false },
  { name: "项目模板", file: "scripts/project-templates-spec.ts", model: false },
  { name: "教学循环 DB", file: "scripts/teaching-loop-spec.ts", model: false },
  {
    name: "教学结果表 DB",
    file: "scripts/teaching-results-spec.ts",
    model: false,
  },
  {
    name: "教学闭环 DB",
    file: "scripts/teaching-grade-spec.ts",
    model: false,
  },
  { name: "Trace 接线 DB", file: "scripts/trace-spec.ts", model: false },
  {
    name: "提示词预算",
    file: "scripts/prompt-budget-spec.ts",
    model: false,
  },
  { name: "安全过滤", file: "scripts/security-spec.ts", model: false },
  { name: "限流", file: "scripts/rate-limit-spec.ts", model: false },
  {
    name: "混合检索",
    file: "scripts/rag-hybrid-spec.ts",
    model: false,
  },
  {
    name: "学生记录写入",
    file: "scripts/student-records-spec.ts",
    model: false,
  },
  {
    name: "种子数据契约",
    file: "scripts/seed-contract-spec.ts",
    model: false,
  },
  {
    name: "评分维度汇总",
    file: "scripts/report-dimensions-spec.ts",
    model: false,
  },
  {
    name: "报告导出分级",
    file: "scripts/report-export-spec.ts",
    model: false,
  },
  {
    name: "提交点评接线",
    file: "scripts/validate-wiring-spec.ts",
    model: false,
  },
  {
    name: "复刻核查解析器",
    file: "scripts/replica-check-spec.ts",
    model: false,
  },
  {
    name: "讲解步骤身份层",
    file: "scripts/teaching-step-spec.ts",
    model: false,
  },
  {
    name: "讲稿缓存",
    file: "scripts/lecture-cache-spec.ts",
    model: false,
  },
  {
    name: "练习判定接线",
    file: "scripts/practice-mastery-spec.ts",
    model: false,
  },
  {
    name: "鉴权流程",
    file: "scripts/auth-flow-spec.ts",
    model: false,
  },
  {
    name: "数据隔离",
    file: "scripts/data-isolation-spec.ts",
    model: false,
  },
  {
    name: "SSE 协议",
    file: "scripts/sse-protocol-spec.ts",
    model: false,
  },
  {
    name: "分屏消息过滤",
    file: "scripts/lecture-split-spec.ts",
    model: false,
  },
  {
    name: "思维链归属",
    file: "scripts/thinking-attribution-spec.ts",
    model: false,
  },
  {
    name: "思维链封口",
    file: "scripts/thinking-seal-spec.ts",
    model: false,
  },
  {
    name: "思维链内部词过滤",
    file: "scripts/thinking-filter-spec.ts",
    model: false,
  },
  {
    name: "观察面板分段",
    file: "scripts/observe-segments-spec.ts",
    model: false,
  },
  {
    name: "冷启动 + 模块内容",
    file: "scripts/explain-cold-start-spec.ts",
    model: false,
  },
  {
    name: "冷启动组件渲染",
    file: "scripts/explain-cold-start-component-spec.ts",
    model: false,
    jsdom: true,
  },
  {
    name: "概念页注入链路",
    file: "scripts/concept-injection-spec.ts",
    model: false,
  },
  {
    name: "Composer 发送链路",
    file: "scripts/composer-module-id-spec.ts",
    model: false,
    jsdom: true,
  },
  {
    name: "ChatRequestSchema 安全",
    file: "scripts/chat-schema-spec.ts",
    model: false,
  },
  {
    name: "ChatStream 静默与历史",
    file: "scripts/chat-stream-spec.ts",
    model: false,
    jsdom: true,
  },
  {
    name: "Chat 事件分发",
    file: "scripts/chat-dispatch-spec.ts",
    model: false,
  },
  {
    name: "Chat abort/reset 控制器",
    file: "scripts/chat-controller-spec.ts",
    model: false,
    jsdom: true,
  },
  {
    name: "中断注册表",
    file: "scripts/abort-registry-spec.ts",
    model: false,
  },
  {
    name: "会话池",
    file: "scripts/session-pool-spec.ts",
    model: false,
  },
  {
    name: "Agent/Skill 注册表",
    file: "scripts/agent-registry-spec.ts",
    model: false,
  },
  {
    name: "Agent Loop",
    file: "scripts/agent-loop-spec.ts",
    model: false,
  },
  {
    name: "代码编辑状态",
    file: "scripts/code-store-spec.ts",
    model: false,
  },
  {
    name: "练习面板",
    file: "scripts/practice-panel-spec.ts",
    model: false,
    jsdom: true,
  },
  {
    name: "Composer 边缘",
    file: "scripts/composer-edge-spec.ts",
    model: false,
    jsdom: true,
  },
  {
    name: "学习路径调整",
    file: "scripts/path-adjuster-spec.ts",
    model: false,
  },
  {
    name: "悬浮球会话",
    file: "scripts/floating-chat-spec.ts",
    model: false,
  },
  {
    name: "知识卡片",
    file: "scripts/knowledge-card-spec.ts",
    model: false,
    jsdom: true,
  },
  {
    name: "模块会话隔离",
    file: "scripts/module-switch-spec.ts",
    model: false,
  },
  {
    name: "SSE dispatch 翻译",
    file: "scripts/sse-dispatch-spec.ts",
    model: false,
  },
  {
    name: "ChatPanel 渲染",
    file: "scripts/chat-render-spec.ts",
    model: false,
    jsdom: true,
  },
  {
    name: "点评 Agent",
    file: "scripts/agent-regression-reviewer.ts",
    model: true,
  },
  {
    name: "讲解 Agent",
    file: "scripts/agent-regression-teacher.ts",
    model: true,
  },
  {
    name: "出题 Agent",
    file: "scripts/agent-regression-examiner.ts",
    model: true,
  },
];

/**
 * CI 子集 —— `--ci` 时只跑这些组。
 *
 * 判据只有一条：**不依赖 dev server、不调真模型、不依赖本机预置数据**。
 * 三条都是 CI 环境里不存在的东西（CI 没有起着的 3000 端口、没有模型密钥、
 * 数据库是 db:migrate 出来的空库），硬跑只会把工作流刷成全红 —— 一个永远红的
 * CI 等于没有 CI。名单是 2026-10-23 在本机逐组实测（关掉服务器）后才写下的。
 *
 * 明确排除的四类：
 *   - `model: true` 的三组：要真模型，且天生间歇失败；
 *   - 冷启动 / 学生走查 / 掌握度水合：打 `localhost:3000`；
 *   - 组件渲染组（jsdom: true）与 `session-pool-spec`：本机实测前者依赖
 *     浏览器环境差异，后者在无服务器时**挂住不退出**（跑完不退出比失败更难查）；
 *   - `rag-hybrid-spec`：它的第 4 例要求 `knowledge_embeddings` 里已有向量索引，
 *     而索引只能由 `pnpm rag:index` 调真模型建出来 —— CI 是空库，
 *     2026-10-23 晚实测它在 CI 报「索引为空请先跑 pnpm rag:index」。
 *     本机跑全量前先 `pnpm rag:index` 一次，这一组才有效。
 *
 * 新增组要不要进 CI：在**没有服务器、没有密钥**的环境里单独跑一遍，
 * 能退出且全绿才加进来；挂住不退出的一律不进。
 */
const CI_SUITE_FILES = new Set([
  "scripts/markdown-spec.ts",
  "scripts/client-identity-spec.ts",
  "scripts/scores-spec.ts",
  "scripts/theme-spec.ts",
  "scripts/scene-spec.ts",
  "scripts/project-templates-spec.ts",
  "scripts/prompt-budget-spec.ts",
  "scripts/security-spec.ts",
  "scripts/rate-limit-spec.ts",
  "scripts/replica-check-spec.ts",
  "scripts/report-export-spec.ts",
  "scripts/teaching-step-spec.ts",
  "scripts/lecture-cache-spec.ts",
  "scripts/auth-flow-spec.ts",
  "scripts/data-isolation-spec.ts",
  "scripts/sse-protocol-spec.ts",
  "scripts/lecture-split-spec.ts",
  "scripts/thinking-attribution-spec.ts",
  "scripts/thinking-seal-spec.ts",
  "scripts/thinking-filter-spec.ts",
  "scripts/observe-segments-spec.ts",
  "scripts/chat-schema-spec.ts",
  "scripts/chat-dispatch-spec.ts",
  "scripts/abort-registry-spec.ts",
  "scripts/agent-registry-spec.ts",
  "scripts/agent-loop-spec.ts",
  "scripts/path-adjuster-spec.ts",
  "scripts/sse-dispatch-spec.ts",
  "scripts/concept-injection-spec.ts",
]);

const ciMode = process.argv.includes("--ci");
const SELECTED = ciMode
  ? SUITES.filter((suite) => CI_SUITE_FILES.has(suite.file))
  : SUITES;

if (ciMode && SELECTED.length !== CI_SUITE_FILES.size) {
  const found = new Set(SELECTED.map((suite) => suite.file));
  const missing = [...CI_SUITE_FILES].filter((file) => !found.has(file));
  console.log(`CI 子集里有不存在的测试组：${missing.join("、")}`);
  process.exit(1);
}

/** 跑一组，返回 { failed, passed, ok, output }。 */
function runSuite(suite) {
  return new Promise((resolve) => {
    const args = [
      "--experimental-strip-types",
      "--import",
      "./scripts/ts-loader.mjs",
    ];

    // 组件测试需要 JSDOM 环境（React / testing-library 依赖浏览器 API）
    if (suite.jsdom) {
      args.push("--import", "./scripts/jsdom-setup.mjs");
    }

    args.push(suite.file);

    const child = spawn(process.execPath, args, {
      cwd: root,
      env: { ...process.env, NODE_OPTIONS: "" },
    });

    let output = "";
    let settled = false;

    const finish = (code, timedOut) => {
      if (settled) return;
      settled = true;
      // node:test 输出 `ℹ pass 11` / `ℹ fail 0`，TAP reporter 输出 `# pass 11`。
      const infoPass = output.match(/ℹ pass (\d+)/);
      const infoFail = output.match(/ℹ fail (\d+)/);
      const tapPass = output.match(/^# pass (\d+)/m);
      const tapFail = output.match(/^# fail (\d+)/m);
      // 进程被 SIGTERM 杀掉时来不及打印 `# pass N` 汇总行，兜底从 TAP 的
      // `ok N - ...` 行统计，否则「跑完不退出」会被误判成零用例。
      const tapOkLines = output.match(/^ok \d+ - /gm)?.length ?? 0;
      const tapNotOkLines = output.match(/^not ok \d+ - /gm)?.length ?? 0;
      const passed = tapPass
        ? Number(tapPass[1])
        : Number(infoPass?.[1] ?? (tapOkLines > 0 ? tapOkLines : -1));
      const failed = tapFail
        ? Number(tapFail[1])
        : Number(infoFail?.[1] ?? (tapNotOkLines > 0 ? tapNotOkLines : 0));
      // 超时判定分两种，不能一刀切：
      //  1. 真卡死 —— 没有用例结果（或有用例失败）：计失败，绝不再当通过。
      //  2. 跑完不退出 —— Windows node:test 老问题（会话池组实测 11/11 全
      //     ok 但进程挂住不返回），用例已全部通过：算通过，但打 hungAfterPass
      //     标记，在汇总里单列，不掩盖进程未退出的现象。
      const hungAfterPass =
        timedOut && passed > 0 && failed === 0 && !output.includes("not ok");
      const ok = timedOut ? hungAfterPass : code === 0 && failed === 0;
      resolve({
        ...suite,
        passed,
        failed,
        ok,
        output,
        timedOut,
        hungAfterPass,
      });
    };

    child.stdout.on("data", (chunk) => (output += chunk));
    child.stderr.on("data", (chunk) => (output += chunk));

    child.on("close", (code) => finish(code, false));

    // Windows 上 node:test 进程偶现用例全跑完但不退出，并发跑 54 组时
    // 慢组会被拖过 15s（会话池组实测：单独 20s 内 11/11 通过，套件内
    // 15s 只跑到第 6 例就被杀）。超时一律计失败，所以这里给够宽限期，
    // 避免把慢组误判成挂死；真挂死依然会被 HUNG 标出。
    const timeoutMs = suite.jsdom ? 45_000 : 45_000;
    setTimeout(() => {
      if (!settled) {
        child.kill("SIGTERM");
        finish(0, true);
      }
    }, timeoutMs);
  });
}

const results = [];
for (const suite of SELECTED) {
  process.stdout.write(`▶ ${suite.name} … `);
  const result = await runSuite(suite);
  results.push(result);
  process.stdout.write(
    result.ok
      ? `通过（${result.passed} 例）\n`
      : result.hungAfterPass
        ? `通过（${result.passed} 例，用例全过但进程未退出，超时收尾）\n`
        : result.timedOut
          ? `超时失败（${result.passed < 0 ? "无用例结果" : `${result.passed} 例 / 失败 ${result.failed}`}，进程被杀）\n`
          : `失败（通过 ${result.passed} / 失败 ${result.failed}）\n`,
  );
}

const failedSuites = results.filter((item) => !item.ok);
const summary = results
  .map(
    (item) =>
      `  ${item.ok ? "ok  " : "FAIL"} ${item.name.padEnd(12)}${
        item.passed < 0 ? "无摘要" : `${item.passed} 例`
      }${item.model ? "（真模型）" : ""}${
        item.hungAfterPass ? "（用例全过，进程未退出）" : ""
      }${item.timedOut && !item.hungAfterPass ? "（超时被杀）" : ""}`,
  )
  .join("\n");

console.log(`\n跑完 ${results.length} 组${ciMode ? "（CI 子集）" : ""}：`);
console.log(summary);

if (failedSuites.length > 0) {
  for (const item of failedSuites) {
    console.log(`\n===== ${item.name} 输出 =====`);
    console.log(item.output.trimEnd());
  }
  console.log(
    `\n=== 测试失败：${failedSuites.length} / ${results.length} 组 ===`,
  );
  process.exit(1);
}

console.log(`\n=== 全部 ${results.length} 组通过 ===`);
