/**
 * /api/forum/digest —— 精选评论（演示模拟）
 *
 * GET  预览：扫描最近七天的问题回复，按分区取出赞数最高的一条，
 *      返回漏斗、排序过程与入选条目。10 分钟内复用缓存，`?refresh=1` 强制现算。
 * POST 入库：把某一区的精选生成 Markdown，写入 `knowledge/digests/`，
 *      再经 `ingest` 编译进 `llm-wiki/digests/`（需登录，走 forum-write 限流）。
 *
 * 边界
 * ----
 * 路由只做「取参数 → 调纯函数 → 落盘 / 入库」；窗口、门槛、排序规则全部在
 * `@/lib/forum-digest` 里，界面回显的规则也来自同一处，避免两套口径。
 *
 * 为什么预览不需要登录
 * ------------------
 * 论坛内容本身是公开的，精选只是换一种聚合口径；要求登录才能看一眼会让
 * 演示前的评审多一步。真正写知识库的 POST 才需要身份与限流。
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { forumDigestDb } from "@/lib/db";
import {
  DIGEST_CACHE_TTL_MS,
  buildForumDigest,
  digestSince,
  digestSourcePath,
  digestTargetPath,
  renderDigestMarkdown,
  type DigestRaw,
} from "@/lib/forum-digest";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { ingest } from "@/wiki";
import {
  ForumDigestQuerySchema,
  IngestForumDigestSchema,
  type DigestArea,
  type ForumDigestResponse,
} from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface CacheEntry {
  at: number;
  since: string;
  digest: ForumDigestResponse;
}

/** 进程内缓存。窗口滚动时 `since` 变了，旧条目自然失效。 */
let previewCache: CacheEntry | null = null;

async function collectDigest(refresh: boolean): Promise<ForumDigestResponse> {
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

export async function GET(request: Request): Promise<Response> {
  const parsed = ForumDigestQuerySchema.safeParse({
    refresh: new URL(request.url).searchParams.get("refresh") ?? undefined,
  });
  if (!parsed.success) {
    return jsonError(
      "INVALID_INPUT",
      parsed.error.issues.map((issue) => issue.message).join("；"),
    );
  }

  try {
    const digest = await collectDigest(parsed.data.refresh !== undefined);
    return Response.json(digest);
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const limited = enforceRateLimit(auth.student.id, "forum-write");
  if (limited) return limited;

  let kind: DigestArea;
  try {
    const parsed = IngestForumDigestSchema.safeParse(await request.json());
    if (!parsed.success) {
      return jsonError(
        "INVALID_INPUT",
        parsed.error.issues.map((issue) => issue.message).join("；"),
      );
    }
    kind = parsed.data.kind;
  } catch {
    return jsonError("INVALID_INPUT", "请求体不是合法 JSON。");
  }

  try {
    // 入库永远现算，不复用预览缓存：归档要对应「点击这一刻」的真实窗口。
    const digest = await collectDigest(true);
    const highlight = digest.highlights[kind];
    if (!highlight.entry) {
      return jsonError(
        "NOT_FOUND",
        "本窗口内该讨论区没有达到门槛的回复，无需归档。",
      );
    }

    const markdown = renderDigestMarkdown(digest, kind);
    const now = Date.now();
    const sourceRel = digestSourcePath(now, kind);
    const targetRel = digestTargetPath(now, kind);
    // 参数来自常量拼接，但仍然显式忽略追踪：Turbopack 无法静态确定这个路径，
    // 否则会把整个项目打进服务端产物（见 wiki/ingest.ts 的同类说明）。
    const sourceAbs = path.resolve(
      /*turbopackIgnore: true*/ process.cwd(),
      sourceRel,
    );
    await mkdir(path.dirname(sourceAbs), { recursive: true });
    await writeFile(sourceAbs, markdown, "utf8");

    await ingest(sourceAbs, targetRel, "SCHEMA.md");

    const label = kind === "course" ? "课程精选评论" : "平台精选评论";
    return Response.json({
      status: "ok",
      source: sourceRel,
      target: targetRel,
      entryCount: 1,
      message: `已将${label}归档至 ${targetRel}`,
    });
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
