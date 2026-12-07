/**
 * POST /api/forum/[id]/answers —— 回答一个问题
 *
 * 写入后返回完整详情，前端直接替换本地状态：少一次请求，也避免
 * 「回答成功但列表没刷新」这种只在慢网络下出现的假失败。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { parseForumBody, validForumId } from "@/lib/forum-api";
import { forumDb, ForumImageError } from "@/lib/db";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { CreateForumAnswerSchema } from "@/schemas";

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
  if (!validForumId(id)) return jsonError("INVALID_INPUT", "问题 id 不合法。");

  const parsed = await parseForumBody(request, CreateForumAnswerSchema);
  if (!parsed.ok) return parsed.response;

  try {
    const answer = await forumDb.createAnswer({
      questionId: id,
      studentId: auth.student.id,
      authorName: auth.student.nickname,
      body: parsed.data.body,
      imageIds: parsed.data.imageIds,
    });
    const detail = await forumDb.getDetail(id, auth.student.id);
    return Response.json({ answer, detail }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (error instanceof ForumImageError)
      return jsonError("INVALID_INPUT", message);
    return jsonError(
      message.includes("问题不存在") ? "NOT_FOUND" : "DB_ERROR",
      message,
    );
  }
}
