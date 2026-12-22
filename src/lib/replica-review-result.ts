"use client";

/**
 * 验收结论快照 —— 每个阶段最近一次 Agent 验收的结构化结果。
 *
 * 为什么单独存一份
 * --------------
 * 评语页的结论卡、待修复清单、复刻页的结论条要读同一份事实；如果只在
 * 组件 state 里，刷新一次结论就没了（评语线程还在，但结论卡变回「尚未核验」）。
 *
 * 与采集快照同寿命：sessionStorage。刷新还在，新标签页/新会话清空 ——
 * 不拿旧结论冒充当前代码。`collectedAt` 记录结论对应哪一份采集快照，
 * 页面据此判断「代码已经重新采集过，结论过期」。
 */

/** 一条未通过项：改哪个文件、怎么改。 */
export interface ReviewFailure {
  label: string;
  detail: string;
  file: string;
}

export interface ReplicaReviewResult {
  phaseIndex: number;
  passed: number;
  total: number;
  /** 可改进项条数（不计入通过判定）。 */
  improvements: number;
  /** 可改进项正文（通过后仍可给出）。 */
  improvementNotes: string[];
  /** 未通过项的结构化清单。 */
  failures: ReviewFailure[];
  /** 采集范围没覆盖到项目本体（目录选错/超出白名单）。 */
  sparse: boolean;
  /** 本次核验基于哪一份采集快照（采集时间）；无快照为 null。 */
  collectedAt: number | null;
  /** 本次快照里的文件数。 */
  fileCount: number;
  /** 核验完成时间。 */
  at: number;
}

const STORAGE_KEY = "ai-teaching:replicaReviewResults";
const EVENT = "ai-teaching:replica-review-result-change";

let cache: Record<number, ReplicaReviewResult> | null = null;

function normalizeFailure(raw: unknown): ReviewFailure | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as { label?: unknown; detail?: unknown; file?: unknown };
  if (typeof entry.label !== "string" || entry.label === "") return null;
  return {
    label: entry.label,
    detail: typeof entry.detail === "string" ? entry.detail : "",
    file: typeof entry.file === "string" ? entry.file : "",
  };
}

function normalizeResult(
  raw: unknown,
  phaseKey: number,
): ReplicaReviewResult | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Record<string, unknown>;
  if (typeof entry.passed !== "number" || typeof entry.total !== "number") {
    return null;
  }
  const notes = Array.isArray(entry.improvementNotes)
    ? entry.improvementNotes.filter(
        (note): note is string => typeof note === "string",
      )
    : [];
  const failures = Array.isArray(entry.failures)
    ? entry.failures
        .map(normalizeFailure)
        .filter((item): item is ReviewFailure => item !== null)
    : [];
  return {
    phaseIndex:
      typeof entry.phaseIndex === "number" ? entry.phaseIndex : phaseKey,
    passed: entry.passed,
    total: entry.total,
    improvements:
      typeof entry.improvements === "number"
        ? entry.improvements
        : notes.length,
    improvementNotes: notes,
    failures,
    sparse: entry.sparse === true,
    collectedAt:
      typeof entry.collectedAt === "number" ? entry.collectedAt : null,
    fileCount: typeof entry.fileCount === "number" ? entry.fileCount : 0,
    at: typeof entry.at === "number" ? entry.at : 0,
  };
}

function load(): Record<number, ReplicaReviewResult> {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.sessionStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    const out: Record<number, ReplicaReviewResult> = {};
    for (const [key, value] of Object.entries(parsed)) {
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0) continue;
      const result = normalizeResult(value, index);
      if (result) out[index] = result;
    }
    return out;
  } catch {
    return {};
  }
}

export function getReviewResults(): Record<number, ReplicaReviewResult> {
  if (cache === null) cache = load();
  return cache;
}

export function getReviewResult(
  phaseIndex: number,
): ReplicaReviewResult | null {
  return getReviewResults()[phaseIndex] ?? null;
}

function write(next: Record<number, ReplicaReviewResult>): void {
  cache = next;
  if (typeof window === "undefined") return;
  try {
    window.sessionStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 存不进去不阻塞验收：本页内存里的结论仍然生效。
  }
  window.dispatchEvent(new Event(EVENT));
}

export function setReviewResult(result: ReplicaReviewResult): void {
  write({ ...getReviewResults(), [result.phaseIndex]: result });
}

/**
 * 从 verify_phase 工具结果的 details 还原结构化结论。
 * 不是一次成功的核验（verified !== true / 缺 phaseIndex）返回 null。
 */
export function reviewResultFromDetails(
  rawDetails: unknown,
  snapshot: { at: number | null; fileCount: number } | null,
  now: number = Date.now(),
): ReplicaReviewResult | null {
  if (!rawDetails || typeof rawDetails !== "object") return null;
  const details = rawDetails as Record<string, unknown>;
  if (details.verified !== true || typeof details.phaseIndex !== "number") {
    return null;
  }
  const notes = Array.isArray(details.improvementNotes)
    ? details.improvementNotes.filter(
        (note): note is string => typeof note === "string",
      )
    : [];
  const failures = Array.isArray(details.failures)
    ? details.failures
        .map(normalizeFailure)
        .filter((item): item is ReviewFailure => item !== null)
    : [];
  return {
    phaseIndex: details.phaseIndex,
    passed: typeof details.passed === "number" ? details.passed : 0,
    total: typeof details.total === "number" ? details.total : 0,
    improvements:
      typeof details.improvements === "number"
        ? details.improvements
        : notes.length,
    improvementNotes: notes,
    failures,
    sparse: details.sparse === true,
    collectedAt: snapshot?.at ?? null,
    fileCount: snapshot?.fileCount ?? 0,
    at: now,
  };
}

export function clearReviewResult(phaseIndex: number): void {
  const current = getReviewResults();
  if (!(phaseIndex in current)) return;
  const next = { ...current };
  delete next[phaseIndex];
  write(next);
}

export function subscribeReviewResults(onChange: () => void): () => void {
  if (typeof window === "undefined") return () => {};
  const sync = () => {
    cache = null;
    onChange();
  };
  window.addEventListener(EVENT, sync);
  return () => window.removeEventListener(EVENT, sync);
}
