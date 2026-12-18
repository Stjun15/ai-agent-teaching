/**
 * 平台进化窗口查询（预览页与建议 API 共用）
 *
 * 为什么抽出来
 * ------------
 * `/api/forum/digest` 的预览与 `/api/forum/digest/advice` 的模型输入都必须来自
 * **同一个窗口、同一套排序**。各写一份查询迟早会在窗口或门槛上漂移 ——
 * 界面显示「课程进化选的是 A」，模型却拿 B 去提炼，演示当场就穿帮。
 *
 * 缓存是进程内状态，随模块单例共享：`?refresh=1` 强制现算，窗口滚动时
 * `since` 变了旧条目自然失效。
 */

import { digestFeedbackDb, forumDigestDb } from "@/lib/db";
import type { ForumDigestResponse } from "@/schemas";

import {
  buildForumDigest,
  DIGEST_CACHE_TTL_MS,
  digestSince,
} from "./forum-digest";
import { feedbackSignalSince } from "./feedback-window";

interface CacheEntry {
  at: number;
  since: string;
  digest: ForumDigestResponse;
}

let previewCache: CacheEntry | null = null;

/** 取当前进化入选；`refresh=true` 跳过缓存强制现算。 */
export async function collectDigest(
  refresh: boolean,
): Promise<ForumDigestResponse> {
  const now = Date.now();
  const since = digestSince(now);
  if (
    !refresh &&
    previewCache &&
    previewCache.since === since &&
    now - previewCache.at < DIGEST_CACHE_TTL_MS
  ) {
    return { ...previewCache.digest, cached: true };
  }

  const [raw, signals, feedback] = await Promise.all([
    forumDigestDb.listWindow(since),
    digestFeedbackDb.signals(feedbackSignalSince(now)),
    digestFeedbackDb.summaryAll(),
  ]);
  const digest = buildForumDigest(raw, {
    now,
    feedback: signals,
    feedbackSummary: feedback,
  });
  previewCache = { at: now, since, digest };
  return digest;
}

/**
 * 反馈写入后清缓存：否则刚点的「已采纳」要等 10 分钟才影响排序，
 * 演示现场会看起来像飞轮没转。
 */
export function invalidateDigestCache(): void {
  previewCache = null;
}
