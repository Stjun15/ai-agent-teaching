"use client";

import * as React from "react";

import {
  applyTheme,
  loadPersistedTheme,
  useSettingsStore,
  type ThemeStorage,
} from "@/stores";

/**
 * 启动时把已保存的主题应用到 `<html>`。
 *
 * 只做 DOM 副作用，不改 React 状态
 * ------------------------------
 * `applyTheme` 是「同步外部系统」（这里的外部系统就是 DOM），正是 effect 该干的事。
 * 而「把偏好写回 store」不走这里 —— 见下面的取舍说明。
 *
 * 关于刷新时的闪烁（已知取舍）
 * ------------------------
 * effect 在 hydration 之后才跑，所以之前选过深色的访客刷新页面时会看到极短的
 * 浅色一瞬。彻底解决要在 `<head>` 里插一段同步脚本（需要 `dangerouslySetInnerHTML`），
 * 本项目对注入 HTML 一贯谨慎（Markdown 渲染那套也是刻意不用它），
 * 所以这里选择接受这一瞬，而不是为它开一个注入面。**这是取舍，不是遗漏。**
 *
 * 为什么留在这里
 * ------------
 * 主题偏好一旦存下就要在每一页生效，所以它必须挂全站（见 `app/layout.tsx`），
 * 与某个具体页面无关。原先它与「设置页里的主题按钮」同处一个文件，设置页移除后
 * 这里只保留底座；偏好值仍从 `localStorage` 读取，行为不变。
 */
export function ThemeBootstrap() {
  const theme = useSettingsStore((state) => state.theme);
  const setTheme = useSettingsStore((state) => state.setTheme);

  React.useEffect(() => {
    // 已保存的偏好优先于 store 的默认值（"system"）。
    // 只在两者不同才写回 store：相同就不必触发一次无谓的渲染。
    // 这一次同步发生在挂载后，不会造成服务端/客户端不一致 —— 首帧渲染
    // 两边用的都是 store 的默认值，改到深色是挂载之后的一次普通重渲染。
    const stored = loadPersistedTheme(browserStorage());
    if (stored !== theme) setTheme(stored);
  }, [theme, setTheme]);

  React.useEffect(() => {
    applyTheme(theme);
  }, [theme]);

  return null;
}

/** 读写当前浏览器的存储；不可用时返回 null（隐私模式下访问会抛）。 */
function browserStorage(): ThemeStorage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}
