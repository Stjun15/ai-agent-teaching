/**
 * POST /api/forum/answers/[id]/comments —— 给一条回答写评论
 *
 * parentId 非空 = 回复某条顶层评论。仓库层会校验 parent 的归属与层级，
 * 路由只负责鉴权、限流、形状校验与错误映射 —— 与回答路由同一套边界定式。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { parseForumBody, validForumId } from "@/lib/forum-api";
import { forumDb } from "@/lib/db";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { CreateForumCommentSchema } from "@/schemas";
import type { ForumComment } from "@/schemas";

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
  if (!validForumId(id)) return jsonError("INVALID_INPUT", "回答 id 不合法。");

  const parsed = await parseForumBody(request, CreateForumCommentSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const comment: ForumComment = await forumDb.createComment({
      answerId: id,
      studentId: auth.student.id,
      authorName: auth.student.nickname,
      body: parsed.data.body,
      parentId: parsed.data.parentId ?? null,
    });
    return Response.json({ comment }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return jsonError(
      message.includes("回答不存在") ? "NOT_FOUND" : "DB_ERROR",
      message,
    );
  }
}
