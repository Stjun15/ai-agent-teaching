/**
 * DELETE /api/forum/answers/[id] —— 删除自己发的回答
 *
 * 只有作者能删：仓库层比对 author_id，不是作者返回 403，不存在返回 404。
 * 删除回答会连带清掉其下全部评论（含回复）、赞同与图片，响应带回
 * 被连带删除的评论 id，前端据此局部更新。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { validForumId } from "@/lib/forum-api";
import { forumDb } from "@/lib/db";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import type { ForumAnswerDeleteResult } from "@/schemas";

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
  if (!validForumId(id)) return jsonError("INVALID_INPUT", "回答 id 不合法。");

  try {
    const outcome = await forumDb.deleteAnswer(id, auth.student.id);
    if (outcome.status === "not_found") {
      return jsonError("NOT_FOUND", "这条回答不存在或已被删除。");
    }
    if (outcome.status === "forbidden") {
      return jsonError("FORBIDDEN", "只能删除自己发的回答。");
    }
    const result: ForumAnswerDeleteResult = {
      answerId: outcome.answerId,
      deletedCommentIds: outcome.deletedCommentIds,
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
