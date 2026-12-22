import { describe, expect, it } from "vitest";

import {
  formatReport,
  reportToEvidence,
  resolvePhaseIndex,
  verifyPhase,
} from "@/lib/auto-verify";
import {
  getPhaseRules,
  parsePhaseIndex,
  VERIFY_RULES,
} from "@/lib/verify-rules";

describe("verify-rules 常量", () => {
  it("六阶段规则齐全，phaseIndex 连续", () => {
    expect(VERIFY_RULES.length).toBe(6);
    expect(VERIFY_RULES.map((r) => r.phaseIndex)).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("getPhaseRules 越界返回 undefined", () => {
    expect(getPhaseRules(6)).toBeUndefined();
    expect(getPhaseRules(-1)).toBeUndefined();
  });

  it("每条文件规则必有 fix 指引、路径候选非空", () => {
    for (const phase of VERIFY_RULES) {
      for (const file of phase.files) {
        expect(file.paths.length).toBeGreaterThan(0);
        expect(file.fix.length).toBeGreaterThan(0);
        for (const pattern of file.patterns ?? []) {
          // 正则字符串必须可编译
          expect(() => new RegExp(pattern.regex)).not.toThrow();
          expect(pattern.fix.length).toBeGreaterThan(0);
        }
      }
    }
  });

  it("龙骨阶段规则对齐当前页面：报告页与定价页，不再检查已下线的设置页", () => {
    const phase4 = getPhaseRules(4)!;
    const labels = phase4.files.map((file) => file.label);
    expect(labels).toContain("工作区页");
    expect(labels).toContain("报告页");
    expect(labels).toContain("定价页");
    expect(labels.join()).not.toContain("设置");
    const paths = phase4.files.flatMap((file) => file.paths).join();
    expect(paths).toContain("src/app/pricing/page.tsx");
    expect(paths).not.toContain("/settings/");
  });
});

describe("verifyPhase", () => {
  const phase0Files = {
    "package.json": '{ "dependencies": { "next": "15.0.0" } }',
  };

  it("全部命中：package.json 存在 + Next.js 依赖", () => {
    const report = verifyPhase(phase0Files, 0)!;
    expect(report).not.toBeNull();
    expect(report.passed).toBe(report.total);
    expect(report.sparse).toBe(false);
    expect(report.checks[0].ok).toBe(true);
  });

  it("缺文件：给修复指引而不是 ✓", () => {
    const report = verifyPhase({}, 0)!;
    expect(report.passed).toBe(0);
    expect(report.checks[0].ok).toBe(false);
    expect(report.checks[0].detail).toContain("create-next-app");
    expect(report.checks[0].detail.startsWith("未找到——")).toBe(true);
  });

  it("文件在但模式缺失：嵌套检查给 ✗ 与搜索关键词", () => {
    const report = verifyPhase({ "package.json": "{ }" }, 0)!;
    const fileCheck = report.checks[0];
    expect(fileCheck.ok).toBe(true);
    const patternCheck = report.checks[1];
    expect(patternCheck.ok).toBe(false);
    expect(patternCheck.detail).toContain("next");
  });

  it("路径候选命中任意一个即可（讲义里的合理变体）", () => {
    const report = verifyPhase(
      { "app/api/chat/route.ts": "ReadableStream" },
      1,
    )!;
    const routeCheck = report.checks.find((c) => c.label.includes("route.ts"));
    expect(routeCheck?.ok).toBe(true);
  });

  it("第一斧：照讲义做（src/components/chat/ + new Response(upstream.body)）能全绿", () => {
    const report = verifyPhase(
      {
        "src/app/api/chat/route.ts": `
          export async function POST(req: Request) {
            const upstream = await fetch(url, {
              method: "POST",
              body: JSON.stringify({
                messages: [{ role: "system", content: "你是教学导师" }],
                stream: true,
              }),
            });
            return new Response(upstream.body, {
              headers: { "Content-Type": "text/event-stream" },
            });
          }`,
        "src/components/chat/chat-panel.tsx": `"use client";
          const [messages, setMessages] = useState([]);
          fetch("/api/chat");
          const reader = response.body.getReader();
          const decoder = new TextDecoder();
          setMessages((prev) => prev);`,
      },
      1,
    )!;
    expect(report.sparse).toBe(false);
    expect(report.passed).toBe(report.total);
  });

  it("sparse：采集结果里没有规则要求的任何路径", () => {
    const report = verifyPhase({ "unrelated.txt": "hello" }, 0)!;
    expect(report.sparse).toBe(true);
    // 稀疏时证据导出为空串（不给评分 Agent 不可信的报告）
    expect(reportToEvidence(report)).toBe("");
  });

  it("runtime 条目不参与 passed/total（静态检查永不冒充运行验证）", () => {
    const report = verifyPhase(phase0Files, 0)!;
    expect(report.total).toBeGreaterThan(0);
    for (const check of report.checks) {
      expect(check.label).not.toContain("Node ≥ 22.5");
    }
    expect(report.runtime.length).toBeGreaterThan(0);
  });

  it("未知阶段返回 null", () => {
    expect(verifyPhase({}, 99)).toBeNull();
  });
});

describe("formatReport / reportToEvidence", () => {
  const phase0Files = {
    "package.json": '{ "dependencies": { "next": "15.0.0" } }',
  };

  it("报告含 ✓/✗ 行与修复指引", () => {
    const report = verifyPhase({ "package.json": "{}" }, 0)!;
    const md = formatReport(report);
    expect(md).toContain("✓");
    expect(md).toContain("✗");
    expect(md).toContain("启动台");
    expect(md).toContain("需运行验证");
  });

  it("证据导出：每条带状态与内容，runtime 用 □ 标注", () => {
    const report = verifyPhase(phase0Files, 0)!;
    const evidence = reportToEvidence(report);
    expect(evidence).toContain("✓");
    expect(evidence).toContain("□");
    expect(evidence.split("\n").length).toBe(
      report.checks.length + report.runtime.length,
    );
  });
});

describe("parsePhaseIndex（阶段名→序号，供上下文应答路由）", () => {
  it.each([
    ["要不要我帮你验收启动台", 0],
    ["要不要我帮你验收第一节", 1],
    ["要不要我帮你验收第二节", 2],
    ["帮我核验第二斧", 2],
    ["验收第三斧 · 知识 + 数据库 + 点评", 3],
    ["龙骨连线好了吗", 4],
    ["结算一下", 5],
    ["随便聊两句", null],
  ])("%s → %i", (text, expected) => {
    expect(parsePhaseIndex(text)).toBe(expected);
  });
});

/**
 * resolvePhaseIndex —— phaseHint 纠偏（页面一键验收的精确识别预设）：
 * 子页面 URL ?phase=N 是唯一真值，前端显式下发 hint；模型传的 phaseIndex
 * 缺失/超范围/与其冲突时以 hint 为准 —— 模型不参与模块识别，杜绝幻觉。
 * hint 缺省（答疑等自由对话路径）时模型传什么用什么。
 */
describe("resolvePhaseIndex（phaseHint 纠偏）", () => {
  it("模型传值合法且与 hint 一致 → 直接用", () => {
    expect(resolvePhaseIndex(2, 2)).toBe(2);
  });

  it("模型没传 → 用 hint（一键验收的默认路径）", () => {
    expect(resolvePhaseIndex(undefined, 3)).toBe(3);
  });

  it("模型传值超范围 → 用 hint 纠偏", () => {
    expect(resolvePhaseIndex(99, 1)).toBe(1);
    expect(resolvePhaseIndex(-1, 1)).toBe(1);
  });

  it("模型传值与 hint 冲突 → hint 优先（URL 真值高于模型猜测）", () => {
    expect(resolvePhaseIndex(4, 2)).toBe(2);
  });

  it("无 hint 且模型没传/超范围 → null（工具报「阶段不存在」）", () => {
    expect(resolvePhaseIndex(undefined, undefined)).toBeNull();
    expect(resolvePhaseIndex(99, undefined)).toBeNull();
  });

  it("无 hint 且模型传值合法 → 用模型传值（自由对话路径不受影响）", () => {
    expect(resolvePhaseIndex(5, undefined)).toBe(5);
  });
});

describe("verifyPhase 失败项带文件与修复指引", () => {
  it("缺 stream: true 时指出文件与修复文案", () => {
    const report = verifyPhase(
      {
        "src/app/api/chat/route.ts": [
          "export async function POST() {",
          "  const upstream = await fetch(url, { body: JSON.stringify({ stream: false }) });",
          '  return new Response(upstream.body, { headers: { "Content-Type": "text/event-stream" } });',
          "}",
        ].join("\n"),
      },
      1,
    )!;
    const failed = report.checks.find(
      (check) => !check.ok && check.label.includes("stream: true"),
    );
    expect(failed).toBeDefined();
    expect(failed?.file).toBe("src/app/api/chat/route.ts");
    expect(failed?.fix).toContain("stream: true");
  });

  it("整文件缺失时 file 指向首选候选路径", () => {
    const report = verifyPhase({}, 1)!;
    const missing = report.checks.find(
      (check) => !check.ok && check.label.includes("route.ts"),
    );
    expect(missing?.file).toBe("src/app/api/chat/route.ts");
    expect(missing?.fix).toBeTruthy();
  });
});
