"use client";

/**
 * 复刻验收的 React 接入口：阶段进度 + 当前阶段的静态检查快照。
 *
 * 两者都走 `useSyncExternalStore`：localStorage / sessionStorage 是外部系统，
 * 水合期用稳定的服务端快照（空进度、未采集），挂载后再切到真实快照 ——
 * 与 `use-replica-phase` 同一套接法，避免水合不一致。
 */

import { useEffect, useSyncExternalStore } from "react";

import {
  EMPTY_PROGRESS,
  getProgressSnapshot,
  subscribeProgress,
  type ReplicaProgress,
} from "@/lib/replica-progress";
import {
  EMPTY_CHECK,
  getCheckSnapshot,
  refreshCheck,
  subscribeCheck,
  type PhaseCheck,
} from "@/lib/replica-check-store";
import {
  getReviewResult,
  getReviewResults,
  subscribeReviewResults,
  type ReplicaReviewResult,
} from "@/lib/replica-review-result";

const EMPTY_REVIEW_RESULTS: Readonly<Record<number, ReplicaReviewResult>> =
  Object.freeze({});

export function useReplicaProgress(): ReplicaProgress {
  return useSyncExternalStore(
    subscribeProgress,
    getProgressSnapshot,
    () => EMPTY_PROGRESS,
  );
}

/** 某阶段最近一次 Agent 验收的结构化结论；没有为 null。 */
export function useReviewResult(
  phaseIndex: number,
): ReplicaReviewResult | null {
  return useSyncExternalStore(
    subscribeReviewResults,
    () => getReviewResult(phaseIndex),
    () => null,
  );
}

/** 全部阶段的验收结论（阶段标签上的通过/待修复徽标用）。 */
export function useReviewResults(): Readonly<
  Record<number, ReplicaReviewResult>
> {
  return useSyncExternalStore(
    subscribeReviewResults,
    getReviewResults,
    () => EMPTY_REVIEW_RESULTS,
  );
}

export function usePhaseCheck(phaseIndex: number): PhaseCheck {
  const check = useSyncExternalStore(
    subscribeCheck,
    () => getCheckSnapshot(phaseIndex),
    () => EMPTY_CHECK,
  );

  // 进阶段 / 切阶段时按当前采集快照重算一次 —— 页面刷新后也能恢复结果。
  useEffect(() => {
    refreshCheck(phaseIndex);
  }, [phaseIndex]);

  return check;
}
