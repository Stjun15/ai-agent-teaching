/**
 * 反馈信号的窗口口径（叶子模块）
 *
 * 抓取窗口是七天，反馈窗口是 30 天 —— 两者故意不同：
 * 七天内被赞过的回复才参与入选，但一条建议的价值往往要过几周才看得出来。
 * 反馈窗口太短会让飞轮几乎不转，太长则一次采纳会永久左右排序。
 */

import { FEEDBACK_SIGNAL_WINDOW_DAYS } from "@/lib/db";
import { digestSince } from "./forum-digest";

export function feedbackSignalSince(now = Date.now()): string {
  return digestSince(now, FEEDBACK_SIGNAL_WINDOW_DAYS * 24);
}
