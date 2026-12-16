/**
 * POST /api/forum/comments/[id]/vote —— 赞同 / 取消赞同一条评论
 *
 * 与回答赞同同构：无请求体，点一次切一次；投票行与派生计数在
 * repository 的同一事务里维护，路由只负责鉴权、限流与错误映射。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { validForumId } from "@/lib/forum-api";
import { forumDb } from "@/lib/db";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import type { ForumCommentVoteResult } from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const limited = enforceRateLimit(auth.student.id, "forum-write");
  if (limited) return limited;

  const { id } = await context.params;
  if (!validForumId(id)) return jsonError("INVALID_INPUT", "评论 id 不合法。");

  try {
    const result: ForumCommentVoteResult | null =
      await forumDb.toggleCommentVote(id, auth.student.id);
    if (!result) return jsonError("NOT_FOUND", "这条评论不存在或已被删除。");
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
