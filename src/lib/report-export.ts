/**
 * 学习报告导出（HTML / Markdown）
 *
 * 为什么放在 lib 里而不是组件里
 * --------------------------
 * 导出是「把一份 `ReportResponse` 变成一篇文章」，不碰 DOM、不碰 React。
 * 纯函数才能被单测覆盖，也才能保证 HTML 与 Markdown 两个格式读的是同一份
 * 口径（百分比、`/ 100`、未测评）—— 两边各写一遍，数字迟早对不上。
 *
 * 为什么不用 html2canvas / jsPDF
 * ---------------------------
 * 多一个重依赖，换来的是「截屏式 PDF」：文字不可选、深色主题会印成黑底。
 * 这里的 PDF 走浏览器打印，HTML 与 Markdown 走纯文本生成，零依赖。
 *
 * 口径与报告页一致
 * --------------
 * - 掌握度 0~5，展示时经 `masteryToPercent` 转百分制并保留原始值；
 * - 点评分 0~100，与掌握度不是同一量纲，不能混写；
 * - 没有证据一律写「未测评」，不写 0 分。
 */
import {
  MASTERY_MAX_SCORE,
  MASTERY_PASS_SCORE,
  PROMPT_SCORE_MAX,
  masteryToPercent,
} from "@/lib/scores";
import { siteConfig } from "@/lib/site";
import {
  RADAR_CENTER,
  RADAR_RINGS,
  RADAR_SIZE,
  SUB_ABILITY_SHORT_LABELS,
  buildRadarData,
  radarAxisPoint,
  radarRingPath,
} from "@/lib/sub-ability-radar";
import type { ReportResponse, ReportSubAbilityEvidence } from "@/schemas";

const NOT_MEASURED = "未测评";

/** 只取有真实证据的能力项：未测评不参与平均、不写 0 分。 */
type MeasuredAbility = ReportSubAbilityEvidence & { score: number };

function measuredAbilities(report: ReportResponse): MeasuredAbility[] {
  return report.subAbilityEvidence.filter(
    (item): item is MeasuredAbility => item.score !== null,
  );
}

/** 有证据的能力按分数降序；高低两头的口径与报告页一致。 */
function rankedAbilities(report: ReportResponse) {
  const ranked = [...measuredAbilities(report)].sort(
    (a, b) => b.score - a.score,
  );
  return {
    stronger: ranked.slice(0, 2),
    weaker: ranked.slice(-2).reverse(),
    measuredCount: ranked.length,
  };
}

interface OverviewRow {
  label: string;
  value: string;
  note: string;
}

/** 总览四格，HTML 与 Markdown 共用一份口径。 */
function overviewRows(report: ReportResponse): OverviewRow[] {
  const { overview } = report;
  const hasMastery = report.masteryTrend.length > 0;

  return [
    {
      label: "已掌握模块",
      value: `${overview.completedModules} 个`,
      note: `掌握度达到 ${MASTERY_PASS_SCORE} / ${MASTERY_MAX_SCORE} 的模块数`,
    },
    {
      label: "平均掌握度",
      value: hasMastery
        ? `${masteryToPercent(overview.averageMastery)} / 100`
        : "—",
      note: hasMastery
        ? `原始值 ${overview.averageMastery} / ${MASTERY_MAX_SCORE}`
        : "尚无掌握度记录（不是 0 分）",
    },
    {
      label: "累计答题",
      value: `${overview.totalQuestions} 题`,
      note: "来自真实的答题与点评记录",
    },
    {
      label: "Prompt 平均分",
      value: `${overview.averagePromptScore} / ${PROMPT_SCORE_MAX}`,
      note: "点评 Agent 的 rubric 总分，与掌握度不是同一量纲",
    },
  ];
}

function pad(value: number): string {
  return String(value).padStart(2, "0");
}

function dateStamp(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function timeStamp(date: Date): string {
  return `${dateStamp(date)} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

/** `学习报告-2026-12-02.md`；文件名带日期，导多份不会互相覆盖。 */
export function reportFileName(
  extension: "pdf" | "html" | "md",
  date: Date,
): string {
  return `学习报告-${dateStamp(date)}.${extension}`;
}

/** Markdown 表格单元格：`|` 会截断表格，换行会把一行拆成两行。 */
function mdCell(text: string): string {
  return text.replace(/\|/g, "\\|").replace(/\r?\n/g, " ");
}

/**
 * 付费权益区块（Markdown）——与页面 `PlanGatedReport` 同一口径。
 *
 * 个人档返回空数组：导出的报告不泄露付费视图，与页面「个人档看不到画像 /
 * 摘要、只看到获取激活码引导」一致。机构档拿到能力画像摘要；企业档再拿到
 * 能力评估摘要。所有数字都来自 `ReportResponse` 里已有的真实数据，不新增
 * 推断分数、不与他人比较，未测评的能力不参与平均、不写 0 分。
 */
function paidMarkdownSections(report: ReportResponse): string[] {
  const { advancedReport, advancedAssessment } = report.entitlements;
  if (!advancedReport) return [];

  const lines: string[] = [];
  const { stronger, weaker, measuredCount } = rankedAbilities(report);

  lines.push("## 能力画像摘要（付费解锁）", "");
  lines.push(
    "> 面向用人方的六项能力维度，数据来自本人真实掌握度聚合，满分 " +
      `${MASTERY_MAX_SCORE}；未测评如实标注、不填 0 分、不与他人比较。`,
    "",
  );
  lines.push("| 能力 | 分数 | 证据 | 来源模块 |", "| --- | --- | --- | --- |");
  for (const item of report.subAbilityEvidence) {
    const score =
      item.score === null
        ? NOT_MEASURED
        : `${item.score} / ${MASTERY_MAX_SCORE}（${masteryToPercent(item.score)} / 100）`;
    const evidence =
      item.score === null
        ? `学完 ${item.modules.join("、")} 后产生证据`
        : `${item.samples} 条掌握度记录`;
    lines.push(
      `| ${mdCell(item.label)} | ${score} | ${mdCell(evidence)} | ${mdCell(item.modules.join("、"))} |`,
    );
  }
  lines.push("");

  if (advancedAssessment) {
    const { overview } = report;
    lines.push("## 能力评估摘要（企业档专属）", "");
    lines.push(
      "> 只汇总本人已有的真实学习记录：未测评的能力不参与平均，不与他人比较，也不推断未产生的分数。",
      "",
    );
    lines.push("| 指标 | 数值 |", "| --- | --- |");
    lines.push(
      `| 平均掌握度 | ${overview.averageMastery.toFixed(1)} / ${MASTERY_MAX_SCORE}（${masteryToPercent(overview.averageMastery)} / 100） |`,
      `| 达标模块 | ${overview.completedModules} 个 |`,
      `| 有证据能力 | ${measuredCount} / 6 项 |`,
      `| 累计答题 | ${overview.totalQuestions} 条 |`,
    );
    lines.push("");
    if (measuredCount >= 4) {
      lines.push(
        `**当前得分较高**：${stronger.map((item) => `${item.label} ${item.score.toFixed(1)} / ${MASTERY_MAX_SCORE}`).join("、")}。`,
      );
      lines.push(
        `**可优先补强**：${weaker.map((item) => `${item.label} ${item.score.toFixed(1)} / ${MASTERY_MAX_SCORE}`).join("、")}。`,
        "",
      );
    } else {
      lines.push(
        "> 有真实证据的能力不足 4 项，暂不做高低对比；先看上面的已测分数与对应模块。",
        "",
      );
    }
  }

  return lines;
}

export function buildReportMarkdown(
  report: ReportResponse,
  generatedAt: Date,
): string {
  const lines: string[] = [];
  const hasMastery = report.masteryTrend.length > 0;

  lines.push("# 学习报告", "");
  lines.push(
    `> 生成时间：${timeStamp(generatedAt)} · ${siteConfig.name}`,
    `> 档位：${mdCell(report.entitlements.planTitle)} · 报告范围：${mdCell(report.entitlements.reportScope)}`,
    "> 所有数字来自真实学习记录；「未测评」不等于 0 分。",
    "",
  );

  lines.push("## 总览", "");
  lines.push("| 指标 | 数值 | 说明 |", "| --- | --- | --- |");
  for (const row of overviewRows(report)) {
    lines.push(
      `| ${mdCell(row.label)} | ${mdCell(row.value)} | ${mdCell(row.note)} |`,
    );
  }
  lines.push("");

  lines.push("## 六项子能力", "");
  lines.push("| 能力 | 分数 | 样本 | 来源模块 |", "| --- | --- | --- | --- |");
  for (const ability of report.subAbilityEvidence) {
    const score =
      ability.score === null
        ? NOT_MEASURED
        : `${ability.score} / ${MASTERY_MAX_SCORE}（${masteryToPercent(ability.score)} / 100）`;
    lines.push(
      `| ${mdCell(ability.label)} | ${score} | ${ability.samples} 条 | ${mdCell(ability.modules.join("、"))} |`,
    );
  }
  lines.push("", "> 六边形雷达图见 HTML / PDF 导出；数值与本表同源。", "");

  lines.push(...paidMarkdownSections(report));

  lines.push("## 评分维度（Prompt）", "");
  if (report.promptDimensions.length === 0) {
    lines.push("暂无点评记录 —— 维度要等点评 Agent 打过分才会出现。", "");
  } else {
    lines.push("| 维度 | 平均分 | 样本 |", "| --- | --- | --- |");
    for (const dimension of report.promptDimensions) {
      lines.push(
        `| ${mdCell(dimension.name)} | ${dimension.averageScore} / ${PROMPT_SCORE_MAX} | ${dimension.samples} 次 |`,
      );
    }
    lines.push("");
  }

  lines.push("## 掌握度趋势", "");
  if (!hasMastery) {
    lines.push("暂无掌握度记录。", "");
  } else {
    lines.push("| 日期 | 掌握度 | 百分制 |", "| --- | --- | --- |");
    for (const point of report.masteryTrend) {
      lines.push(
        `| ${point.date} | ${point.score} / ${MASTERY_MAX_SCORE} | ${masteryToPercent(point.score)} / 100 |`,
      );
    }
    lines.push("");
  }

  lines.push("## 薄弱点", "");
  if (report.weaknesses.length === 0) {
    lines.push("还没有错题记录。", "");
  } else {
    for (const weak of report.weaknesses) {
      lines.push(`- \`${weak.concept}\`：${weak.issue}`);
    }
    lines.push("");
  }

  lines.push("## 建议", "");
  if (report.recommendations.length === 0) {
    lines.push("暂无建议。", "");
  } else {
    for (const item of report.recommendations) {
      lines.push(`- ${item}`);
    }
    lines.push("");
  }

  lines.push("## 路径调整", "");
  if (report.adjustments.length === 0) {
    lines.push("暂无路径调整记录。", "");
  } else {
    for (const adjustment of report.adjustments) {
      // 历史数据里有一部分调整没有 `action`（只有 type），不能印出一个孤零零的箭头。
      const action = adjustment.action ? ` → ${adjustment.action}` : "";
      lines.push(`- ${adjustment.date} · ${adjustment.reason}${action}`);
    }
    lines.push("");
  }

  lines.push("---", "");
  lines.push(
    `由 ${siteConfig.name} 生成。完整错题本与 Prompt 历史请在平台的「学习报告」页查看。`,
    "",
  );

  return lines.join("\n");
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

/** 一段横向比例条，用来在 HTML 里直观看分数（0~100）。 */
function bar(percent: number): string {
  const width = Math.min(Math.max(percent, 0), 100);
  return `<span class="bar"><span class="bar-fill" style="width: ${width}%"></span></span>`;
}

/**
 * 导出用的六边形雷达图（自包含 SVG）。
 *
 * 与报告页共用 `lib/sub-ability-radar.ts` 的几何，导出的 PDF / HTML 与页面
 * 不会出现「页面上是六边形、导出还是横条」的两套口径。
 */
function subAbilityRadarSvg(report: ReportResponse): string {
  const { dataPoints, dataPath, measuredCount, hasUnmeasured, summary } =
    buildRadarData(report.subAbilityEvidence);

  const rings = Array.from({ length: RADAR_RINGS }, (_, index) => {
    const ratio = (index + 1) / RADAR_RINGS;
    return `<path d="${radarRingPath(ratio)}" fill="none" stroke="#e1e6e0" stroke-width="1" />`;
  }).join("");

  const axes = dataPoints
    .map((_, index) => {
      const end = radarAxisPoint(index, 1);
      return `<line x1="${RADAR_CENTER}" y1="${RADAR_CENTER}" x2="${end.x.toFixed(1)}" y2="${end.y.toFixed(1)}" stroke="#e1e6e0" stroke-width="1" />`;
    })
    .join("");

  const dots = dataPoints
    .map((point) => {
      if (point.ability.score === null) return "";
      return `<circle cx="${point.x.toFixed(1)}" cy="${point.y.toFixed(1)}" r="4.5" fill="#32945a" stroke="#ffffff" stroke-width="2" />`;
    })
    .join("");

  const labels = dataPoints
    .map((point, index) => {
      const at = radarAxisPoint(index, 1.17);
      const anchor =
        index === 0 || index === 3
          ? "middle"
          : index === 1 || index === 2
            ? "start"
            : "end";
      const short =
        SUB_ABILITY_SHORT_LABELS[point.ability.key] ?? point.ability.label;
      return `<text x="${at.x.toFixed(1)}" y="${at.y.toFixed(1)}" text-anchor="${anchor}" dominant-baseline="middle" font-size="14.5" fill="#202622">${escapeHtml(short)}</text>`;
    })
    .join("");

  const polygon =
    measuredCount === 0
      ? ""
      : `<path d="${dataPath}" fill="#32945a" fill-opacity="0.12" stroke="#32945a" stroke-width="2" stroke-linejoin="round" />`;

  const empty =
    measuredCount === 0
      ? `<text x="${RADAR_CENTER}" y="${RADAR_CENTER}" text-anchor="middle" font-size="14.5" fill="#69716c">尚无子能力证据</text>`
      : "";

  return `<div class="radar" role="img" aria-label="${escapeHtml(`六项子能力雷达图：${summary}`)}">
    <svg viewBox="0 0 ${RADAR_SIZE} ${RADAR_SIZE}" width="${RADAR_SIZE}" height="${RADAR_SIZE}" xmlns="http://www.w3.org/2000/svg" font-family="system-ui, -apple-system, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif">
      ${rings}${axes}${polygon}${dots}${empty}${labels}
    </svg>
    <p class="meta">外圈为 ${MASTERY_MAX_SCORE} 分，从正上方开始顺时针。${hasUnmeasured ? "未测评项按中心点闭合，只用于连线，不代表 0 分。" : ""}</p>
  </div>`;
}

/**
 * 付费权益区块（HTML）——与 `paidMarkdownSections` 同源同口径，供 PDF 复用。
 * 个人档返回空串：导出不泄露付费视图，与页面门控一致。
 */
function paidHtmlSections(report: ReportResponse): string {
  const { advancedReport, advancedAssessment } = report.entitlements;
  if (!advancedReport) return "";

  const { stronger, weaker, measuredCount } = rankedAbilities(report);

  const abilityRows = report.subAbilityEvidence
    .map((item) => {
      const percent = item.score === null ? null : masteryToPercent(item.score);
      const score =
        percent === null
          ? NOT_MEASURED
          : `${item.score} / ${MASTERY_MAX_SCORE} · ${percent} / 100`;
      const evidence =
        item.score === null
          ? `学完 ${item.modules.join("、")} 后产生证据`
          : `${item.samples} 条掌握度记录`;
      return `<tr>
        <td>${escapeHtml(item.label)}</td>
        <td class="num">${escapeHtml(score)}</td>
        <td class="muted">${escapeHtml(evidence)}</td>
      </tr>`;
    })
    .join("\n");

  let html = `<section class="paid">
  <h2>能力画像摘要 <span class="tier-badge">付费解锁</span></h2>
  <p class="meta">面向用人方的六项能力维度，数据来自本人真实掌握度聚合，满分 ${MASTERY_MAX_SCORE}；未测评如实标注、不填 0 分、不与他人比较。</p>
  <table>
    <thead><tr><th>能力</th><th>分数</th><th>证据</th></tr></thead>
    <tbody>
${abilityRows}
    </tbody>
  </table>
</section>`;

  if (advancedAssessment) {
    const { overview } = report;
    const stats = [
      {
        label: "平均掌握度",
        value: `${overview.averageMastery.toFixed(1)} / ${MASTERY_MAX_SCORE}`,
        note: `百分制 ${masteryToPercent(overview.averageMastery)} / 100`,
      },
      {
        label: "达标模块",
        value: `${overview.completedModules} 个`,
        note: `掌握度 ≥ ${MASTERY_PASS_SCORE}`,
      },
      {
        label: "有证据能力",
        value: `${measuredCount} / 6 项`,
        note: "未测评不计入",
      },
      {
        label: "累计答题",
        value: `${overview.totalQuestions} 条`,
        note: "真实答题记录",
      },
    ]
      .map(
        (row) => `<div class="stat">
          <div class="stat-label">${escapeHtml(row.label)}</div>
          <div class="stat-value">${escapeHtml(row.value)}</div>
          <div class="stat-note">${escapeHtml(row.note)}</div>
        </div>`,
      )
      .join("\n");

    const comparison =
      measuredCount >= 4
        ? `<div class="split">
          <div>
            <h3>当前得分较高</h3>
            <ul>${stronger
              .map(
                (item) =>
                  `<li>${escapeHtml(item.label)} · ${item.score.toFixed(1)} / ${MASTERY_MAX_SCORE}</li>`,
              )
              .join("\n")}</ul>
          </div>
          <div>
            <h3>可优先补强</h3>
            <ul>${weaker
              .map(
                (item) =>
                  `<li>${escapeHtml(item.label)} · ${item.score.toFixed(1)} / ${MASTERY_MAX_SCORE}</li>`,
              )
              .join("\n")}</ul>
          </div>
        </div>`
        : `<p class="meta">有真实证据的能力不足 4 项，暂不做高低对比；先看上面的已测分数与对应模块。</p>`;

    html += `
<section class="paid">
  <h2>能力评估摘要 <span class="tier-badge">企业档专属</span></h2>
  <p class="meta">只汇总本人已有的真实学习记录：未测评的能力不参与平均，不与他人比较，也不推断未产生的分数。</p>
  <div class="stats">
${stats}
  </div>
  ${comparison}
</section>`;
  }

  return html;
}

export function buildReportHtml(
  report: ReportResponse,
  generatedAt: Date,
): string {
  const hasMastery = report.masteryTrend.length > 0;

  const overview = overviewRows(report)
    .map(
      (row) => `<div class="stat">
        <div class="stat-label">${escapeHtml(row.label)}</div>
        <div class="stat-value">${escapeHtml(row.value)}</div>
        <div class="stat-note">${escapeHtml(row.note)}</div>
      </div>`,
    )
    .join("\n");

  const abilities = report.subAbilityEvidence
    .map((ability) => {
      const percent =
        ability.score === null ? null : masteryToPercent(ability.score);
      const score =
        percent === null
          ? `未测评`
          : `${ability.score} / ${MASTERY_MAX_SCORE} · ${percent} / 100`;
      return `<tr>
        <td>${escapeHtml(ability.label)}</td>
        <td class="num">${escapeHtml(score)}</td>
        <td class="muted">${ability.samples} 条 · ${escapeHtml(ability.modules.join("、"))}</td>
      </tr>`;
    })
    .join("\n");

  const dimensions =
    report.promptDimensions.length === 0
      ? `<p class="empty">暂无点评记录 —— 维度要等点评 Agent 打过分才会出现。</p>`
      : `<table>
          <thead><tr><th>维度</th><th>平均分</th><th></th><th>样本</th></tr></thead>
          <tbody>${report.promptDimensions
            .map(
              (dimension) => `<tr>
                <td>${escapeHtml(dimension.name)}</td>
                <td class="num">${dimension.averageScore} / ${PROMPT_SCORE_MAX}</td>
                <td>${bar(dimension.averageScore)}</td>
                <td class="muted">${dimension.samples} 次</td>
              </tr>`,
            )
            .join("\n")}</tbody>
        </table>`;

  const trend = !hasMastery
    ? `<p class="empty">暂无掌握度记录。</p>`
    : `<table>
        <thead><tr><th>日期</th><th>掌握度</th><th></th></tr></thead>
        <tbody>${report.masteryTrend
          .map(
            (point) => `<tr>
              <td>${point.date}</td>
              <td class="num">${point.score} / ${MASTERY_MAX_SCORE} · ${masteryToPercent(point.score)} / 100</td>
              <td>${bar(masteryToPercent(point.score))}</td>
            </tr>`,
          )
          .join("\n")}</tbody>
      </table>`;

  const weaknesses =
    report.weaknesses.length === 0
      ? `<p class="empty">还没有错题记录。</p>`
      : `<ul>${report.weaknesses
          .map(
            (weak) =>
              `<li><code>${escapeHtml(weak.concept)}</code>：${escapeHtml(weak.issue)}</li>`,
          )
          .join("\n")}</ul>`;

  const recommendations =
    report.recommendations.length === 0
      ? `<p class="empty">暂无建议。</p>`
      : `<ul>${report.recommendations
          .map((item) => `<li>${escapeHtml(item)}</li>`)
          .join("\n")}</ul>`;

  const adjustments =
    report.adjustments.length === 0
      ? `<p class="empty">暂无路径调整记录。</p>`
      : `<ul>${report.adjustments
          .map((adjustment) => {
            const action = adjustment.action
              ? ` → ${escapeHtml(adjustment.action)}`
              : "";
            return `<li>${escapeHtml(adjustment.date)} · ${escapeHtml(adjustment.reason)}${action}</li>`;
          })
          .join("\n")}</ul>`;

  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>学习报告 · ${escapeHtml(siteConfig.name)}</title>
<style>
  :root { color-scheme: light; }
  * { box-sizing: border-box; }
  body {
    margin: 0 auto;
    padding: 40px 24px 64px;
    max-width: 820px;
    background: #f9f7f5;
    color: #202622;
    font-family: system-ui, -apple-system, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif;
    font-size: 15px;
    line-height: 1.7;
  }
  header { border-bottom: 1px solid #e1e6e0; padding-bottom: 16px; margin-bottom: 28px; }
  h1 { font-size: 28px; margin: 0 0 8px; letter-spacing: 0.02em; }
  h2 { font-size: 18px; margin: 32px 0 12px; }
  .meta, .muted, .empty { color: #69716c; font-size: 14.5px; }
  .stats { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; }
  .stat { border: 1px solid #e1e6e0; border-radius: 8px; padding: 12px 14px; background: #fff; }
  .stat-label { font-size: 14.5px; color: #69716c; }
  .stat-value { font-size: 22px; font-weight: 600; margin: 4px 0; }
  .stat-note { font-size: 14.5px; color: #69716c; line-height: 1.5; }
  table { width: 100%; border-collapse: collapse; font-size: 14.5px; }
  th { text-align: left; font-weight: 600; color: #69716c; border-bottom: 1px solid #e1e6e0; padding: 6px 8px; }
  td { border-bottom: 1px solid #eef1ec; padding: 7px 8px; vertical-align: middle; }
  td.num { font-variant-numeric: tabular-nums; white-space: nowrap; }
  .bar { display: block; width: 120px; height: 6px; border-radius: 999px; background: #eef1ec; overflow: hidden; }
  .radar { display: flex; flex-direction: column; align-items: center; gap: 6px; margin: 10px 0 18px; }
  .radar svg { width: min(360px, 100%); height: auto; }
  .radar .meta { margin: 0; text-align: center; }
  .bar-fill { display: block; height: 100%; border-radius: 999px; background: #32945a; }
  ul { margin: 0; padding-left: 20px; }
  li { margin: 4px 0; }
  code { background: #eef1ec; border-radius: 4px; padding: 1px 5px; font-size: 14.5px; }
  footer { margin-top: 40px; border-top: 1px solid #e1e6e0; padding-top: 14px; }
  .paid { border: 1px solid #32945a; border-radius: 10px; padding: 16px 18px 6px; margin: 16px 0; background: #fbfdfb; }
  .paid h2 { margin-top: 0; color: #236b41; font-size: 17px; }
  .tier-badge { display: inline-block; font-size: 12.5px; color: #236b41; border: 1px solid #32945a; border-radius: 999px; padding: 1px 9px; vertical-align: middle; font-weight: 500; }
  .paid .stat { background: #fff; }
  .split { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 12px; margin: 14px 0; }
  .split h3 { font-size: 14.5px; margin: 0 0 8px; color: #202622; }
  @media print {
    body { background: #fff; padding: 0; max-width: none; }
    .stat, td, th { break-inside: avoid; }
    .paid, .split { break-inside: avoid; }
    @page { margin: 14mm; }
  }
</style>
</head>
<body>
<header>
  <h1>学习报告</h1>
  <p class="meta">生成时间：${timeStamp(generatedAt)} · ${escapeHtml(siteConfig.name)}<br />
  档位：${escapeHtml(report.entitlements.planTitle)} · 报告范围：${escapeHtml(report.entitlements.reportScope)}<br />
  所有数字来自真实学习记录；「未测评」不等于 0 分。</p>
</header>

<h2>总览</h2>
<div class="stats">
${overview}
</div>

<h2>六项子能力</h2>
${subAbilityRadarSvg(report)}
<table>
  <thead><tr><th>能力</th><th>分数</th><th>样本与来源</th></tr></thead>
  <tbody>
${abilities}
  </tbody>
</table>
${paidHtmlSections(report)}

<h2>评分维度（Prompt）</h2>
${dimensions}

<h2>掌握度趋势</h2>
${trend}

<h2>薄弱点</h2>
${weaknesses}

<h2>建议</h2>
${recommendations}

<h2>路径调整</h2>
${adjustments}

<footer>
  <p class="muted">由 ${escapeHtml(siteConfig.name)} 生成。完整错题本与 Prompt 历史请在平台的「学习报告」页查看。</p>
</footer>
</body>
</html>`;
}
