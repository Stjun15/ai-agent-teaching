/**
 * 出题方式对比实验（一次性，不进产品）
 *
 * 比较两条路：
 * A. 现状：出题 Agent 现场生成 3 道题（runQuestionLoop：题干 + 选项 + 答案 + 解析 + 提示全写出来）
 * B. 设想：题库预先写好，模型只读掌握度 + 题库目录，选 3 个 id
 *
 * 只测「出题这一段」的墙钟时间与输出量，不测判分。
 *
 * 用法：
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs scripts/quiz-bank-bench.ts
 */

import { readDashScopeSettings } from "@/lib/agent/dashscope-config";
import { runQuestionLoop } from "@/lib/agent/orchestrator/question-loop";

const MODULE_ID = "agent-loop";
const COUNT = 3;
const MASTERY = 3;

interface BankItem {
  id: string;
  stem: string;
  type: "single_choice" | "short_answer";
  difficulty: number;
  tags: string[];
}

/** 手写题库：10 道够用，用于测「选题」这一跳的耗时。 */
const BANK: BankItem[] = [
  {
    id: "al-01",
    stem: "Agent Loop 在哪里判断「任务已完成」？",
    type: "short_answer",
    difficulty: 1,
    tags: ["终止条件", "function_call"],
  },
  {
    id: "al-02",
    stem: "为什么工具执行结果必须用 role:'tool' 拼回 messages？",
    type: "short_answer",
    difficulty: 2,
    tags: ["tool role", "消息格式"],
  },
  {
    id: "al-03",
    stem: "不加 maxSteps 会出现什么现象？",
    type: "single_choice",
    difficulty: 2,
    tags: ["死循环", "maxSteps"],
  },
  {
    id: "al-04",
    stem: "工具抛出异常后，正确的处理是什么？",
    type: "short_answer",
    difficulty: 3,
    tags: ["错误处理", "tool role"],
  },
  {
    id: "al-05",
    stem: "Think 这一步的输出会不会进入下一轮 messages？",
    type: "single_choice",
    difficulty: 3,
    tags: ["Think", "上下文"],
  },
  {
    id: "al-06",
    stem: "把「观察结果」写成自然语言塞进 user 消息，会破坏什么？",
    type: "short_answer",
    difficulty: 4,
    tags: ["role 混淆", "反模式"],
  },
  {
    id: "al-07",
    stem: "单步超时 30 秒该 abort 还是继续等？给出判据。",
    type: "short_answer",
    difficulty: 4,
    tags: ["超时", "兜底"],
  },
  {
    id: "al-08",
    stem: "ReAct 与 Agent Loop 的关系，哪个是骨架哪个是策略？",
    type: "short_answer",
    difficulty: 3,
    tags: ["ReAct", "概念边界"],
  },
  {
    id: "al-09",
    stem: "循环里如何避免同一个工具被连续调用 5 次？",
    type: "short_answer",
    difficulty: 5,
    tags: ["重复调用", "设计取舍"],
  },
  {
    id: "al-10",
    stem: "模型返回纯文本而没有 function_call，意味着什么？",
    type: "single_choice",
    difficulty: 1,
    tags: ["终止条件", "纯文本"],
  },
];

/** 大题库（40 条）：只是把上面 10 条按变体复制，用于测输入规模对耗时的影响。 */
const BIG_BANK: BankItem[] = Array.from({ length: 4 }).flatMap((_, round) =>
  BANK.map((item) => ({
    ...item,
    id: `${item.id}-v${round + 1}`,
    stem: round === 0 ? item.stem : `${item.stem}（变体 ${round + 1}）`,
  })),
);

const SELECT_SYSTEM = `你是出题 Agent 的选题器。你只做一件事：从给定题库里挑出最合适的题目 id。
规则：
1. 只能选题库里存在的 id，不许编；
2. 难度要贴合学生掌握度（0=刚接触，5=熟练）：掌握度低优先 1~2 分题，掌握度高优先 4~5 分题；
3. 优先覆盖学生最近的错题概念；
4. 只输出 JSON，形如 {"ids":["id1","id2","id3"],"why":"不超过 60 字"}，不要任何其它文字。`;

function selectionPrompt(
  bank: BankItem[],
  mastery: number,
  weakTags: string[],
): string {
  const catalog = bank
    .map(
      (b) =>
        `${b.id} | 难度${b.difficulty} | ${b.type} | ${b.tags.join("/")} | ${b.stem}`,
    )
    .join("\n");
  return `学生掌握度：${mastery}/5
最近错题概念：${weakTags.length > 0 ? weakTags.join("、") : "暂无"}
需要选：${COUNT} 道

题库（共 ${bank.length} 道）：
${catalog}`;
}

interface RunResult {
  label: string;
  ms: number;
  outChars: number;
  pt: number;
  ct: number;
}

async function selectOnce(
  label: string,
  bank: BankItem[],
): Promise<RunResult & { ids: string[] }> {
  const settings = readDashScopeSettings(process.env);
  const base = settings.baseUrl.replace(/\/$/, "");
  const key = process.env.DASHSCOPE_API_KEY;
  if (!key) throw new Error("缺少 DASHSCOPE_API_KEY");

  const body = {
    model: settings.textModel,
    messages: [
      { role: "system", content: SELECT_SYSTEM },
      {
        role: "user",
        content: selectionPrompt(bank, MASTERY, ["role 混淆", "终止条件"]),
      },
    ],
    temperature: 0.2,
  };

  const t0 = performance.now();
  const res = await fetch(`${base}/chat/completions`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${key}`,
    },
    body: JSON.stringify(body),
  });
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  };
  const ms = performance.now() - t0;
  if (!res.ok)
    throw new Error(
      `${label} 请求失败 ${res.status}: ${json.error?.message ?? ""}`,
    );

  const content = json.choices?.[0]?.message?.content ?? "";
  let ids: string[] = [];
  try {
    const parsed = JSON.parse(
      content.replace(/^```(?:json)?|```$/g, "").trim(),
    ) as { ids?: string[] };
    ids = parsed.ids ?? [];
  } catch {
    ids = [];
  }
  return {
    label,
    ms,
    outChars: content.length,
    pt: json.usage?.prompt_tokens ?? 0,
    ct: json.usage?.completion_tokens ?? 0,
    ids,
  };
}

async function baselineOnce(
  label: string,
  count: number = COUNT,
): Promise<RunResult & { preview: string }> {
  const t0 = performance.now();
  const result = await runQuestionLoop({
    moduleId: MODULE_ID,
    conceptId: MODULE_ID,
    mastery: MASTERY,
    count,
  });
  const ms = performance.now() - t0;
  const text = result.questions.map((q) => q.question).join(" ｜ ");
  return {
    label,
    ms,
    outChars: result.questions.reduce(
      (n, q) =>
        n +
        q.question.length +
        q.explanation.length +
        (q.options ?? []).join("").length,
      0,
    ),
    pt: 0,
    ct: 0,
    preview: `${result.questions.length} 道${result.usedFallback ? "（兜底）" : ""}｜${text.slice(0, 60)}…`,
  };
}

const REWRITE_SYSTEM = `你是出题 Agent。给你一道题，换一个场景或换一组数值改写成变式题，考点和难度不变。
只输出题干，不超过 60 字，不要输出选项、答案或解释。`;

async function chatOnce(
  label: string,
  messages: { role: "system" | "user"; content: string }[],
): Promise<RunResult & { content: string }> {
  const settings = readDashScopeSettings(process.env);
  const key = process.env.DASHSCOPE_API_KEY;
  if (!key) throw new Error("缺少 DASHSCOPE_API_KEY");
  const t0 = performance.now();
  const res = await fetch(
    `${settings.baseUrl.replace(/\/$/, "")}/chat/completions`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${key}`,
      },
      body: JSON.stringify({
        model: settings.textModel,
        messages,
        temperature: 0.4,
      }),
    },
  );
  const json = (await res.json()) as {
    choices?: { message?: { content?: string } }[];
    usage?: { prompt_tokens?: number; completion_tokens?: number };
    error?: { message?: string };
  };
  const ms = performance.now() - t0;
  if (!res.ok)
    throw new Error(
      `${label} 请求失败 ${res.status}: ${json.error?.message ?? ""}`,
    );
  const content = json.choices?.[0]?.message?.content ?? "";
  return {
    label,
    ms,
    outChars: content.length,
    pt: json.usage?.prompt_tokens ?? 0,
    ct: json.usage?.completion_tokens ?? 0,
    content,
  };
}

function fmt(n: number): string {
  return (n / 1000).toFixed(1) + "s";
}

async function main(): Promise<void> {
  const phase = process.argv[2] ?? "all";
  const rows: string[] = [];
  console.log(
    `模型：${readDashScopeSettings(process.env).textModel}｜模块 ${MODULE_ID}｜掌握度 ${MASTERY}｜要 ${COUNT} 道\n`,
  );

  if (phase === "all" || phase === "A") {
    console.log("A. 现状（模型现场生成 3 道）");
    for (let i = 1; i <= 2; i++) {
      try {
        const r = await baselineOnce(`A${i}`);
        rows.push(
          `A${i} 生成 | ${fmt(r.ms)} | 输出约 ${r.outChars} 字 | ${r.preview}`,
        );
        console.log(`  ${rows.at(-1)}`);
      } catch (error) {
        console.log(`  A${i} 失败：${(error as Error).message}`);
      }
    }
  }

  if (phase === "all" || phase === "B") {
    console.log("\nB. 题库选题（10 条题库）");
    for (let i = 1; i <= 3; i++) {
      try {
        const r = await selectOnce(`B${i}`, BANK);
        rows.push(
          `B${i} 选题 | ${fmt(r.ms)} | 输出 ${r.outChars} 字 | prompt ${r.pt} + completion ${r.ct} tokens | ${r.ids.join(",") || "解析失败"}`,
        );
        console.log(`  ${rows.at(-1)}`);
      } catch (error) {
        console.log(`  B${i} 失败：${(error as Error).message}`);
      }
    }
  }

  if (phase === "all" || phase === "C") {
    console.log("\nC. 题库选题（40 条题库，测输入规模）");
    for (let i = 1; i <= 2; i++) {
      try {
        const r = await selectOnce(`C${i}`, BIG_BANK);
        rows.push(
          `C${i} 选题 | ${fmt(r.ms)} | 输出 ${r.outChars} 字 | prompt ${r.pt} + completion ${r.ct} tokens | ${r.ids.join(",") || "解析失败"}`,
        );
        console.log(`  ${rows.at(-1)}`);
      } catch (error) {
        console.log(`  C${i} 失败：${(error as Error).message}`);
      }
    }
  }

  if (phase === "all" || phase === "D") {
    console.log("\nD. 现场生成，只要 1 道（首题优先）");
    for (let i = 1; i <= 3; i++) {
      try {
        const r = await baselineOnce(`D${i}`, 1);
        rows.push(
          `D${i} 生成1道 | ${fmt(r.ms)} | 输出约 ${r.outChars} 字 | ${r.preview}`,
        );
        console.log(`  ${rows.at(-1)}`);
      } catch (error) {
        console.log(`  D${i} 失败：${(error as Error).message}`);
      }
    }
  }

  if (phase === "all" || phase === "E") {
    console.log("\nE. 选题 + 改写题干（两步，输出短）");
    for (let i = 1; i <= 2; i++) {
      try {
        const pick = await selectOnce(`E${i}-选`, BANK);
        const item = BANK.find((b) => b.id === pick.ids[0]) ?? BANK[0];
        const rw = await chatOnce(`E${i}-改`, [
          { role: "system", content: REWRITE_SYSTEM },
          {
            role: "user",
            content: `原题：${item.stem}\n考点：${item.tags.join("、")}\n难度：${item.difficulty}`,
          },
        ]);
        const total = pick.ms + rw.ms;
        rows.push(
          `E${i} 选+改 | ${fmt(total)}（选 ${fmt(pick.ms)} + 改 ${fmt(rw.ms)}）| 输出 ${pick.outChars + rw.outChars} 字 | ${item.id} →「${rw.content.trim().slice(0, 40)}…」`,
        );
        console.log(`  ${rows.at(-1)}`);
      } catch (error) {
        console.log(`  E${i} 失败：${(error as Error).message}`);
      }
    }
  }
}

await main();
