"use client";

/**
 * 复刻阶段检查快照 —— 对会话里采集到的项目文件跑一遍 `verifyPhase`。
 *
 * 为什么要有这层外部存储
 * --------------------
 * 「本阶段验收 5/6」既出现在阶段标签上，也出现在验收面板里。两处如果各算
 * 各的，切一次标签就会有一处落后。这里把检查结果存成一份外部快照：
 * 采集完成 / 主动重验 / 切换阶段时刷新，所有消费方订阅同一个引用。
 *
 * 数据源只有 sessionStorage 里的采集快照。页面刷新后它还在，就重算；
 * 新标签页/新会话没有了，就如实返回「未采集」，不拿旧结论冒充当前代码。
 */

import { verifyPhase, type VerifyReport } from "@/lib/auto-verify";
import { getCollectedSnapshot } from "@/lib/collect-student-code";

export interface PhaseCheck {
  /** 静态检查报告；没有采集快照时为 null。 */
  report: VerifyReport | null;
  /** 采集时间（毫秒）；无采集为 null。 */
  collectedAt: number | null;
  /** 采集到的文件数（用于「已收集 N 个文件」）。 */
  fileCount: number;
  /** 采集文件里的前几个路径（采集条上展示，证明扫的是哪个项目）。 */
  samplePaths: readonly string[];
  /** 本快照的计算时间。 */
  checkedAt: number;
}

export const EMPTY_CHECK: PhaseCheck = Object.freeze({
  report: null,
  collectedAt: null,
  fileCount: 0,
  samplePaths: [],
  checkedAt: 0,
});

const EVENT = "ai-teaching:replica-check-change";

let cache: Record<number, PhaseCheck> = {};

export function getCheckSnapshot(phaseIndex: number): PhaseCheck {
  return cache[phaseIndex] ?? EMPTY_CHECK;
}

/**
 * 重新对当前采集快照跑本阶段规则。
 * 不重新弹目录授权 —— 复核的是同一份已授权内容；要换代码走「重新采集」。
 */
export function refreshCheck(phaseIndex: number): PhaseCheck {
  const snapshot = getCollectedSnapshot();
  const report = snapshot ? verifyPhase(snapshot.files, phaseIndex) : null;
  const paths = snapshot ? Object.keys(snapshot.files).sort() : [];
  const next: PhaseCheck = {
    report,
    collectedAt: snapshot?.at ?? null,
    fileCount: paths.length,
    samplePaths: paths.slice(0, 3),
    checkedAt: Date.now(),
  };
  cache = { ...cache, [phaseIndex]: next };
  if (typeof window !== "undefined") {
    window.dispatchEvent(new Event(EVENT));
  }
  return next;
}

export function subscribeCheck(onChange: () => void): () => void {
  window.addEventListener(EVENT, onChange);
  return () => window.removeEventListener(EVENT, onChange);
}
