"use client";

/**
 * 复刻阶段验收进度 —— 学生亲手确认过的运行验证、以及阶段通过时间。
 *
 * 为什么单独存一份
 * --------------
 * 静态检查可以从会话里的采集文件随时重算，但「运行验证」是学生亲眼看过、
 * 亲手点过确认的事实，浏览器拿不到证据。它必须落盘，否则刷新一次就退回
 * 未确认，学生要重看一遍（验收流程失去闭环）。
 *
 * 存什么、不存什么
 * --------------
 * 只存「哪个阶段的哪些运行条目被确认过」「阶段何时通过」。不存静态检查
 * 结果 —— 那是对采集文件的派生事实，采集快照（sessionStorage）还在就重算，
 * 快照没了就如实显示「未采集」，不伪造历史通过记录。
 *
 * 存储不按学生隔离：与 `use-replica-phase` 同一取舍 —— 它记的是这台机器上
 * 的验收进度，不是可迁移的学习数据。
 */

export interface PhaseProgress {
  /** 阶段通过时间（毫秒）；null = 尚未通过。 */
  verifiedAt: number | null;
  /** 学生确认通过的运行验证条目（按 label 记，规则文案变了会自然失效）。 */
  runtimeOk: string[];
}

export type ReplicaProgress = Readonly<Record<number, PhaseProgress>>;

export const EMPTY_PHASE_PROGRESS: PhaseProgress = Object.freeze({
  verifiedAt: null,
  runtimeOk: [],
});

/** 服务端/首次渲染用的稳定空快照。 */
export const EMPTY_PROGRESS: ReplicaProgress = Object.freeze({});

const STORAGE_KEY = "ai-teaching:replicaProgress";
export const PROGRESS_EVENT = "ai-teaching:replica-progress-change";

let cache: ReplicaProgress | null = null;

function normalize(raw: unknown): ReplicaProgress {
  if (!raw || typeof raw !== "object") return EMPTY_PROGRESS;
  const out: Record<number, PhaseProgress> = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    const index = Number(key);
    if (!Number.isInteger(index) || index < 0) continue;
    const entry = value as { verifiedAt?: unknown; runtimeOk?: unknown };
    const runtimeOk = Array.isArray(entry?.runtimeOk)
      ? entry.runtimeOk.filter(
          (item): item is string => typeof item === "string",
        )
      : [];
    out[index] = {
      verifiedAt:
        typeof entry?.verifiedAt === "number" ? entry.verifiedAt : null,
      runtimeOk,
    };
  }
  return out;
}

function load(): ReplicaProgress {
  if (typeof window === "undefined") return EMPTY_PROGRESS;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return EMPTY_PROGRESS;
    return normalize(JSON.parse(raw));
  } catch {
    return EMPTY_PROGRESS;
  }
}

/** 当前进度快照（稳定引用；写入后才换新对象）。 */
export function getProgressSnapshot(): ReplicaProgress {
  if (cache === null) cache = load();
  return cache;
}

export function getPhaseProgress(
  progress: ReplicaProgress,
  phaseIndex: number,
): PhaseProgress {
  return progress[phaseIndex] ?? EMPTY_PHASE_PROGRESS;
}

function write(next: ReplicaProgress): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(next));
  } catch {
    // 存不进去不阻塞验收：本页内存里的快照仍然生效。
  }
  cache = next;
  window.dispatchEvent(new Event(PROGRESS_EVENT));
}

function patch(index: number, entry: PhaseProgress): void {
  write({ ...getProgressSnapshot(), [index]: entry });
}

export function setRuntimeConfirm(
  phaseIndex: number,
  label: string,
  ok: boolean,
): void {
  const current = getPhaseProgress(getProgressSnapshot(), phaseIndex);
  const set = new Set(current.runtimeOk);
  if (ok) set.add(label);
  else set.delete(label);
  patch(phaseIndex, { ...current, runtimeOk: [...set] });
}

/** 静态检查与运行验证都齐了 → 记下通过时间（幂等）。 */
export function markPhaseVerified(phaseIndex: number): void {
  const current = getPhaseProgress(getProgressSnapshot(), phaseIndex);
  if (current.verifiedAt !== null) return;
  patch(phaseIndex, { ...current, verifiedAt: Date.now() });
}

/**
 * 重新检查后不达标 → 撤销通过标记。
 * 撤销保留运行确认：学生重采一次代码不必把看过的运行验证再点一遍。
 */
export function clearPhaseVerified(phaseIndex: number): void {
  const current = getPhaseProgress(getProgressSnapshot(), phaseIndex);
  if (current.verifiedAt === null) return;
  patch(phaseIndex, { ...current, verifiedAt: null });
}

export function resetPhaseProgress(phaseIndex: number): void {
  const current = getProgressSnapshot();
  if (!(phaseIndex in current)) return;
  const next = { ...current };
  delete next[phaseIndex];
  write(next);
}

export function verifiedPhaseCount(progress: ReplicaProgress): number {
  return Object.values(progress).filter((entry) => entry.verifiedAt !== null)
    .length;
}

export function subscribeProgress(onChange: () => void): () => void {
  const sync = () => {
    cache = null;
    onChange();
  };
  window.addEventListener(PROGRESS_EVENT, sync);
  // 其他标签页改了进度也跟随。
  window.addEventListener("storage", sync);
  return () => {
    window.removeEventListener(PROGRESS_EVENT, sync);
    window.removeEventListener("storage", sync);
  };
}
