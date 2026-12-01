"use client";

/**
 * 复刻六阶段的「学生停在第几阶段」持久化。
 *
 * 为什么必须持久化
 * --------------
 * 复刻是 180 分钟的项目模块，学生必然中途关页面、刷新、明天再来。
 * 阶段位置此前是组件 useState —— 任何一次整页刷新都把学生打回启动台、
 * 左栏全部变回未完成（2026-10-04 学生视角走查实测）。
 *
 * 为什么用 useSyncExternalStore 而不是 useState + useEffect 回读
 * ------------------------------------------------------------
 * localStorage 是「外部系统」，React 19 的正规接法就是它：水合期用
 * getServerSnapshot 渲染第 0 阶段（与服务端一致，不炸水合），挂载后
 * 切到客户端快照。这和麦克风探测（挂载后才置真）是同一个取舍，但
 * 不需要在 effect 里 setState —— `react-hooks/set-state-in-effect`
 * 会拦（见 use-speech-recognition.ts 的行级豁免注释，a4089fe）。
 *
 * 存储不按学生隔离：换账号读到的是上一个账号的阶段位置 —— 可接受，
 * 它只是「界面停在哪」，不是学习数据（掌握度/会话都按学生走库）。
 */

import { useCallback, useEffect, useSyncExternalStore } from "react";

const STORAGE_KEY = "ai-teaching:replicaPhase";
const VISITED_KEY = "ai-teaching:replicaPhaseVisited";
const CHANGE_EVENT = "ai-teaching:replica-phase-change";

/** 从 `?phase=N` 读阶段；没有或越界返回 null。 */
function readUrlPhase(phaseCount: number): number | null {
  if (typeof window === "undefined") return null;
  const raw = new URLSearchParams(window.location.search).get("phase");
  if (raw === null) return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed < phaseCount
    ? parsed
    : null;
}

/**
 * 读阶段位置。
 * 优先级：URL（可分享「我卡在第 N 阶段」）> 本地记录 > 第 0 阶段。
 */
export function readReplicaPhase(phaseCount: number): number {
  if (typeof window === "undefined") return 0;
  const fromUrl = readUrlPhase(phaseCount);
  if (fromUrl !== null) return fromUrl;
  const raw = window.localStorage.getItem(STORAGE_KEY);
  const parsed = raw === null ? 0 : Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 && parsed < phaseCount
    ? parsed
    : 0;
}

export function writeReplicaPhase(index: number): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(STORAGE_KEY, String(index));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

/**
 * 真正打开过的阶段（位图）。
 *
 * 不能用「序号小于当前阶段」冒充已完成：学生可以直接点第五阶段，
 * 前四个阶段并没有被访问过。这里只记录「确实打开过」，界面上的
 * 「已看过」才有事实依据。
 */
function readVisitedMask(): number {
  if (typeof window === "undefined") return 0;
  const raw = window.localStorage.getItem(VISITED_KEY);
  const parsed = raw === null ? 0 : Number(raw);
  return Number.isInteger(parsed) && parsed >= 0 ? parsed : 0;
}

function writeVisitedMask(mask: number): void {
  if (typeof window === "undefined") return;
  window.localStorage.setItem(VISITED_KEY, String(mask));
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

function subscribe(onChange: () => void): () => void {
  window.addEventListener(CHANGE_EVENT, onChange);
  // 同浏览器的其他标签页改了位置也跟随（storage 事件只发给其他标签页）。
  window.addEventListener("storage", onChange);
  // 手动改 URL 或前进/后退时也重新读 ?phase。
  window.addEventListener("popstate", onChange);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onChange);
    window.removeEventListener("popstate", onChange);
  };
}

export function useReplicaPhase(phaseCount: number): {
  phaseIndex: number;
  visitedMask: number;
  setPhaseIndex: (index: number) => void;
} {
  const phaseIndex = useSyncExternalStore(
    subscribe,
    () => readReplicaPhase(phaseCount),
    () => 0,
  );
  const visitedMask = useSyncExternalStore(subscribe, readVisitedMask, () => 0);
  const setPhaseIndex = useCallback((index: number) => {
    // 先改 URL 再通知订阅者：否则 getSnapshot 仍会从旧 URL 读到旧阶段。
    if (typeof window !== "undefined") {
      const url = new URL(window.location.href);
      url.searchParams.set("phase", String(index));
      window.history.replaceState(null, "", url);
      // 悬浮球据 ?phase=N 切线程与上下文；此前只在 popstate 时同步，
      // 页面内点阶段按钮不触发 popstate，球会停在上一阶段（2026-12-01 修）。
      window.dispatchEvent(
        new CustomEvent("replica:phase-changed", {
          detail: { phaseIndex: index },
        }),
      );
    }
    writeReplicaPhase(index);
  }, []);

  // 打开过的阶段落盘，并把从 URL 进来的阶段同步成本地记录。
  useEffect(() => {
    writeReplicaPhase(phaseIndex);
    const mask = readVisitedMask();
    const bit = 1 << phaseIndex;
    if ((mask & bit) === 0) writeVisitedMask(mask | bit);
  }, [phaseIndex]);

  return { phaseIndex, visitedMask, setPhaseIndex };
}
