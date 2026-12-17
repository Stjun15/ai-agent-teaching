/**
 * DELETE /api/forum/comments/[id] —— 删除自己发的评论
 *
 * 只有作者能删：仓库层比对 author_id，不是作者返回 403，不存在返回 404。
 * 删顶层评论会级联删除其下回复（两层楼中楼依附于顶层），响应带回被删的
 * 全部 id，前端据此局部更新，不用整页重拉。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { validForumId } from "@/lib/forum-api";
import { forumDb } from "@/lib/db";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import type { ForumCommentDeleteResult } from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function DELETE(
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
    const outcome = await forumDb.deleteComment(id, auth.student.id);
    if (outcome.status === "not_found") {
      return jsonError("NOT_FOUND", "这条评论不存在或已被删除。");
    }
    if (outcome.status === "forbidden") {
      return jsonError("FORBIDDEN", "只能删除自己发的评论。");
    }
    const result: ForumCommentDeleteResult = {
      deletedIds: outcome.deletedIds,
    };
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
