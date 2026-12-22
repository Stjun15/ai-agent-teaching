/**
 * 自动核验引擎 —— 对采集到的学生项目文件跑规则，产出可采信的核验报告
 *
 * 与 collect-student-code.ts 的分工
 * --------------------------------
 * 采集器负责「把学生项目读进来」（授权 → 白名单扫描 → 文件映射）；
 * 本文件负责「对着读进来的文件跑规则」。纯函数：输入文件映射 + 规则，
 * 输出报告 —— 采集器在浏览器跑，引擎两端都能跑（悬浮球的 verify_phase
 * 工具在服务端调用它，验收区的前置检查在客户端调用）。
 *
 * 判定纪律
 * --------
 * - ✓ 只来自真实的模式命中；
 * - ✗ 必须带修复指引（缺什么、去哪搜）；
 * - runtime 条目永不给 ✓ —— 静态检查覆盖不到的运行期验证，输出操作步骤
 *   让学生自己确认。宁可少一个 ✓，不可编一个分数（与 rubric 同源纪律）。
 */

import { getPhaseRules, type PhaseRules } from "@/lib/verify-rules";

/** 采集器产出的文件映射：相对路径 → 文本内容。 */
export type CollectedFiles = Readonly<Record<string, string>>;

export interface CheckResult {
  label: string;
  ok: boolean;
  /** 命中时给证据（哪个文件）；失败时给修复指引。 */
  detail: string;
  /** 相关文件路径：失败时告诉学生去改哪个文件。 */
  file?: string;
  /** 失败时的修复指引（不含「未找到——」前缀，供结构化清单展示）。 */
  fix?: string;
}

export interface VerifyReport {
  phaseIndex: number;
  phaseTitle: string;
  /** 所有文件检查点（含嵌套 pattern）。 */
  checks: CheckResult[];
  passed: number;
  total: number;
  /** 运行期条目：静态覆盖不到，交给学生自己确认。 */
  runtime: ReadonlyArray<{ label: string; steps: string }>;
  /** true = 采集的文件里连规则要求的候选路径都没见过（可能采集范围没覆盖）。 */
  sparse: boolean;
}

/** 在文件映射里找第一条候选路径。返回 [实际路径, 内容] 或 null。 */
function findFile(
  files: CollectedFiles,
  candidates: readonly string[],
): [string, string] | null {
  for (const path of candidates) {
    const content = files[path];
    if (content !== undefined) return [path, content];
  }
  return null;
}

/** 对一份文件跑嵌套模式检查。 */
function checkFileRule(
  files: CollectedFiles,
  rule: PhaseRules["files"][number],
): CheckResult[] {
  const results: CheckResult[] = [];
  const hit = findFile(files, rule.paths);

  if (hit === null) {
    results.push({
      label: rule.label,
      ok: false,
      detail: `未找到——${rule.fix}`,
      file: rule.paths[0],
      fix: rule.fix,
    });
    return results;
  }
  const [path, content] = hit;
  results.push({
    label: rule.label,
    ok: true,
    detail: `文件存在：${path}`,
    file: path,
  });

  if (rule.patterns) {
    for (const pattern of rule.patterns) {
      const matched = new RegExp(pattern.regex).test(content);
      results.push({
        label: `  └ ${pattern.label}`,
        ok: matched,
        detail: matched ? `已检测到（${path}）` : `未找到——${pattern.fix}`,
        file: path,
        ...(matched ? {} : { fix: pattern.fix }),
      });
    }
  }
  return results;
}

/**
 * phaseHint 纠偏：页面一键验收时前端把子页面 URL 的 ?phase=N 显式下发，
 * URL 是模块识别的唯一真值 —— 模型传的 phaseIndex 缺失/超范围/与 hint
 * 冲突时一律以 hint 为准（模型不参与识别，杜绝幻觉）。hint 缺省
 * （答疑等自由对话路径）时模型传什么用什么；两边都没有则 null，
 * 由工具返回「阶段不存在」。
 */
export function resolvePhaseIndex(
  requested: number | undefined,
  hint: number | undefined,
): number | null {
  const valid = (n: number | undefined): n is number =>
    typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= 5;
  if (valid(hint)) return hint;
  if (valid(requested)) return requested;
  return null;
}

/** 对一个阶段跑全部规则。 */
export function verifyPhase(
  files: CollectedFiles,
  phaseIndex: number,
): VerifyReport | null {
  const rules = getPhaseRules(phaseIndex);
  if (!rules) return null;

  const checks = rules.files.flatMap((rule) => checkFileRule(files, rule));
  const passed = checks.filter((c) => c.ok).length;

  // 稀疏判定：规则要求的候选路径一个都没出现在采集结果里，
  // 说明采集范围可能没覆盖到项目本体（比如学生选了父目录）。
  const anyCandidateSeen = rules.files.some((rule) =>
    rule.paths.some((p) => p in files),
  );

  return {
    phaseIndex,
    phaseTitle: rules.title,
    checks,
    passed,
    total: checks.length,
    runtime: rules.runtime,
    sparse: !anyCandidateSeen,
  };
}

/**
 * 阶段通过判据（页面验收与导航共用一份口径）：
 * 静态检查全部命中、采集范围非稀疏、运行条目逐条由学生确认。
 * 运行条目永不由代码代为确认 —— 静态检查覆盖不到的事实只能人看到。
 */
export function isPhaseComplete(
  report: VerifyReport | null,
  confirmedRuntime: readonly string[],
): boolean {
  if (!report || report.sparse || report.total === 0) return false;
  if (report.passed !== report.total) return false;
  return report.runtime.every((item) => confirmedRuntime.includes(item.label));
}

/** 把报告拼成给 Agent 回复用的 Markdown（对话里直接可读）。 */
export function formatReport(report: VerifyReport): string {
  const lines: string[] = [];
  lines.push(
    `**${report.phaseTitle} 自动核验：${report.passed}/${report.total} 通过**`,
  );
  if (report.sparse) {
    lines.push(
      "",
      "⚠️ 采集的文件里没有找到本阶段规则要求的任何路径——可能项目目录选择不对，或文件超出采集范围。请确认选择的文件夹是教学平台项目本体，然后重新点「附带项目代码」采集。",
    );
  }
  lines.push("");
  for (const check of report.checks) {
    lines.push(
      `${check.ok ? "✓" : "✗"} ${check.label}　${check.ok ? check.detail : "→ " + check.detail}`,
    );
  }
  if (report.runtime.length > 0) {
    lines.push("", "**需运行验证的条目**（静态检查覆盖不到）：");
    for (const item of report.runtime) {
      lines.push(`- ${item.label}：${item.steps}`);
    }
  }
  if (report.passed === report.total && !report.sparse) {
    lines.push(
      "",
      `✅ ${report.phaseTitle}静态检查全部通过！完成上面的运行验证后，这些证据可以填进验收清单。`,
    );
  }
  return lines.join("\n");
}

/** 把报告压缩成可放进验收证据的纯文本（每条一行，含 ✓/✗ 与证据/指引）。 */
export function reportToEvidence(report: VerifyReport): string {
  if (report.sparse) return "";
  const lines = report.checks.map(
    (c) => `${c.ok ? "✓" : "✗"} ${c.label.trim()}：${c.detail}`,
  );
  const runtimeLines = report.runtime.map(
    (r) => `□ ${r.label}（需运行验证）：${r.steps}`,
  );
  return lines.concat(runtimeLines).join("\n");
}
