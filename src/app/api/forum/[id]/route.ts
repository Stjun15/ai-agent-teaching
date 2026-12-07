/**
 * GET /api/forum/[id] —— 问题详情（含回答与当前学生是否已赞）
 *
 * `trackView=1` 时记一次浏览。只有详情页首次挂载会带这个参数；刷新数据
 * （发完回答、点完赞）不带，避免「自己刷新一次就给自己刷一次浏览量」。
 * 浏览量是展示数据，不是考核指标，这里不做严格的会话去重。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { validForumId } from "@/lib/forum-api";
import { forumDb } from "@/lib/db";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(
  request: Request,
  context: RouteContext,
): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const { id } = await context.params;
  if (!validForumId(id)) return jsonError("INVALID_INPUT", "问题 id 不合法。");

  const trackView = new URL(request.url).searchParams.get("trackView") === "1";

  try {
    if (trackView) await forumDb.incrementViews(id);
    const detail = await forumDb.getDetail(id, auth.student.id);
    if (!detail) return jsonError("NOT_FOUND", "这个问题不存在或已被删除。");
    return Response.json(detail, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
