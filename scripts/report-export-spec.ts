/**
 * 学习报告导出的规格测试
 *
 * 守的是「导出件与页面同口径」这条边界：页面按档位解锁能力画像 / 评估摘要，
 * 导出件也必须一致 —— 个人档看不到付费视图，机构 / 企业档导出的 PDF/HTML/MD
 * 要带上自己解锁的区块（PDF 复用 buildReportHtml，测 HTML 即覆盖 PDF 内容源）。
 *
 * 钉六件事：
 *   1. 导出权益按档位下发：个人档 false，机构 / 企业档 true；
 *   2. 个人档导出不含任何付费区块、也不泄露付费文案；
 *   3. 机构档含能力画像摘要，但不含企业档评估摘要；
 *   4. 企业档两个区块都在，且高低对比与证据数门槛一致（<4 项不对比）；
 *   5. 三档导出都带档位标识与报告范围；
 *   6. 未测评的能力在导出里写「未测评」，不写成 0 分。
 *
 * 运行：
 *   node --experimental-strip-types --import ./scripts/ts-loader.mjs scripts/report-export-spec.ts
 */

import test from "node:test";
import assert from "node:assert/strict";

import { buildReportHtml, buildReportMarkdown } from "@/lib/report-export";
import { entitlementsFor } from "@/lib/plans";
import { SUB_ABILITY_KEYS } from "@/lib/sub-abilities";
import type { ReportResponse } from "@/schemas";

const GENERATED_AT = new Date("2026-12-16T14:30:00");

/** 造一份可控的报告：4 项有证据、2 项未测评，覆盖高低对比门槛。 */
function makeReport(
  plan: "personal" | "institution" | "enterprise",
): ReportResponse {
  const scores: (number | null)[] = [4.5, 3.2, 2.1, 1.0, null, null];
  return {
    entitlements: entitlementsFor(plan),
    overview: {
      completedModules: 3,
      averageMastery: 3.4,
      totalQuestions: 12,
      averagePromptScore: 82,
    },
    subAbilities: Object.fromEntries(
      SUB_ABILITY_KEYS.map((key, index) => [key, scores[index]]),
    ) as ReportResponse["subAbilities"],
    subAbilityEvidence: SUB_ABILITY_KEYS.map((key, index) => ({
      key,
      label: `能力${index + 1}`,
      score: scores[index],
      samples: scores[index] === null ? 0 : 3,
      modules: [`module-${index + 1}`],
    })),
    subAbilityTrends: [],
    promptDimensions: [],
    masteryTrend: [{ date: "2026-12-16", score: 3.4 }],
    weaknesses: [],
    recommendations: [],
    adjustments: [],
  };
}

test("导出权益按档位下发：个人档关闭，机构 / 企业档开放", () => {
  assert.equal(entitlementsFor("personal").canExportReport, false);
  assert.equal(entitlementsFor("institution").canExportReport, true);
  assert.equal(entitlementsFor("enterprise").canExportReport, true);
  // 非法 id 回退个人档，导出许可也必须关闭——不因脏值意外放行。
  assert.equal(entitlementsFor("garbage").canExportReport, false);
});

test("个人档导出不含付费区块，也不泄露付费文案", () => {
  const report = makeReport("personal");
  const md = buildReportMarkdown(report, GENERATED_AT);
  const html = buildReportHtml(report, GENERATED_AT);

  for (const output of [md, html]) {
    assert.ok(!output.includes("能力画像摘要"), "个人档导出不该有画像摘要");
    assert.ok(!output.includes("能力评估摘要"), "个人档导出不该有评估摘要");
    assert.ok(!output.includes("企业档专属"), "个人档导出不该有企业徽章");
    assert.ok(!output.includes("付费解锁"), "个人档导出不该有付费徽章");
  }
});

test("机构档导出含能力画像摘要，但不含企业档评估摘要", () => {
  const report = makeReport("institution");
  const md = buildReportMarkdown(report, GENERATED_AT);
  const html = buildReportHtml(report, GENERATED_AT);

  for (const output of [md, html]) {
    assert.ok(output.includes("能力画像摘要"), "机构档导出应有画像摘要");
    assert.ok(!output.includes("能力评估摘要"), "机构档导出不该有企业评估摘要");
  }
});

test("企业档导出两个区块都在，且高低对比按证据数门槛给出", () => {
  const report = makeReport("enterprise");
  const md = buildReportMarkdown(report, GENERATED_AT);
  const html = buildReportHtml(report, GENERATED_AT);

  for (const output of [md, html]) {
    assert.ok(output.includes("能力画像摘要"), "企业档导出应有画像摘要");
    assert.ok(output.includes("能力评估摘要"), "企业档导出应有评估摘要");
    assert.ok(output.includes("当前得分较高"), "4 项证据应触发高低对比");
    assert.ok(output.includes("可优先补强"), "4 项证据应触发高低对比");
  }
  // HTML 里两个付费区块各自独立（PDF 与 HTML 同源）
  assert.equal((html.match(/class="paid"/g) ?? []).length, 2);
});

test("证据不足 4 项时不做高低对比，如实说明", () => {
  const report = makeReport("enterprise");
  report.subAbilityEvidence = report.subAbilityEvidence.map((item, index) =>
    index < 2 ? item : { ...item, score: null, samples: 0 },
  );

  const md = buildReportMarkdown(report, GENERATED_AT);
  const html = buildReportHtml(report, GENERATED_AT);
  for (const output of [md, html]) {
    assert.ok(!output.includes("当前得分较高"), "证据不足不该给高低对比");
    assert.ok(output.includes("不足 4 项"), "证据不足应如实说明");
  }
});

test("三档导出都带档位标识与报告范围", () => {
  for (const plan of ["personal", "institution", "enterprise"] as const) {
    const report = makeReport(plan);
    const md = buildReportMarkdown(report, GENERATED_AT);
    const html = buildReportHtml(report, GENERATED_AT);
    for (const output of [md, html]) {
      assert.ok(output.includes(report.entitlements.planTitle), "应带档位标识");
      assert.ok(
        output.includes(report.entitlements.reportScope),
        "应带报告范围",
      );
    }
  }
});

test("未测评的能力导出为「未测评」，不写成 0 分", () => {
  const report = makeReport("enterprise");
  const md = buildReportMarkdown(report, GENERATED_AT);
  const html = buildReportHtml(report, GENERATED_AT);
  assert.match(md, /\| 能力5 \| 未测评 \|/);
  assert.ok(html.includes("未测评"));
});
