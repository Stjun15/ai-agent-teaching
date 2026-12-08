/**
 * 精选窗口查询（预览页与建议 API 共用）
 *
 * 为什么抽出来
 * ------------
 * `/api/forum/digest` 的预览与 `/api/forum/digest/advice` 的模型输入都必须来自
 * **同一个窗口、同一套排序**。各写一份查询迟早会在窗口或门槛上漂移 ——
 * 界面显示「课程精选是 A」，模型却拿 B 去提炼，演示当场就穿帮。
 *
 * 缓存是进程内状态，随模块单例共享：`?refresh=1` 强制现算，窗口滚动时
 * `since` 变了旧条目自然失效。
 */

import { forumDigestDb } from "@/lib/db";
import type { ForumDigestResponse } from "@/schemas";

import {
  buildForumDigest,
  DIGEST_CACHE_TTL_MS,
  digestSince,
  type DigestRaw,
} from "./forum-digest";

interface CacheEntry {
  at: number;
  since: string;
  digest: ForumDigestResponse;
}

let previewCache: CacheEntry | null = null;

/** 取当前精选；`refresh=true` 跳过缓存强制现算。 */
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

  const raw: DigestRaw = await forumDigestDb.listWindow(since);
  const digest = buildForumDigest(raw, { now });
  previewCache = { at: now, since, digest };
  return digest;
}
