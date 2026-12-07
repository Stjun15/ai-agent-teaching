/**
 * POST /api/forum/answers/[id]/vote —— 赞同 / 取消赞同
 *
 * 无请求体：点一次切一次。计数与投票行在 repository 的同一事务里维护，
 * 路由只负责鉴权、限流与错误映射。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { validForumId } from "@/lib/forum-api";
import { forumDb } from "@/lib/db";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import type { ForumVoteResult } from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(
  _request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await resolveStudent(_request);
  if (!auth.ok) return auth.response;

  const limited = enforceRateLimit(auth.student.id, "forum-write");
  if (limited) return limited;

  const { id } = await context.params;
  if (!validForumId(id)) return jsonError("INVALID_INPUT", "回答 id 不合法。");

  try {
    const result: ForumVoteResult | null = await forumDb.toggleVote(
      id,
      auth.student.id,
    );
    if (!result) return jsonError("NOT_FOUND", "这条回答不存在或已被删除。");
    return Response.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
