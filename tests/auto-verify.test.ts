import { describe, expect, it } from "vitest";

import {
  formatReport,
  reportToEvidence,
  verifyPhase,
} from "@/lib/auto-verify";
import { getPhaseRules, parsePhaseIndex, VERIFY_RULES } from "@/lib/verify-rules";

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
    const report = verifyPhase({ "app/api/chat/route.ts": "ReadableStream" }, 1)!;
    const routeCheck = report.checks.find((c) => c.label.includes("route.ts"));
    expect(routeCheck?.ok).toBe(true);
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
