/**
 * GET  /api/forum —— 问题列表（最新 / 热榜、标签、关键词）
 * POST /api/forum —— 发起提问
 *
 * 身份沿用 `resolveStudent`：登录令牌优先，种子身份兜底。论坛写入加
 * `forum-write` 限流，防止脚本刷屏；读取不限流（它是普通页面数据）。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { isForumModuleId, parseForumBody } from "@/lib/forum-api";
import { forumDb, ForumImageError } from "@/lib/db";
import { findModule } from "@/lib/modules";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import {
  CreateForumQuestionSchema,
  ForumAreaSchema,
  ForumSortSchema,
  type ForumArea,
  type ForumListResponse,
  type ForumQuestionSummary,
} from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** 单讲视图永远是课程讨论区；其余按 URL 上的 area，缺省课程讨论。 */
function activeArea(
  rawArea: string | null,
  moduleId: string | undefined,
): ForumArea {
  return moduleId ? "course" : ForumAreaSchema.parse(rawArea ?? "course");
}

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const url = new URL(request.url);
  const sort = ForumSortSchema.parse(url.searchParams.get("sort") ?? "new");
  const tag = (url.searchParams.get("tag") ?? "").slice(0, 32);
  const query = (url.searchParams.get("q") ?? "").slice(0, 100);
  const requestedModule = (url.searchParams.get("module") ?? "").trim();
  const moduleId = isForumModuleId(requestedModule)
    ? requestedModule
    : undefined;
  const area = activeArea(url.searchParams.get("area"), moduleId);

  try {
    const payload: ForumListResponse = await forumDb.list({
      sort,
      tag,
      query,
      moduleId,
      area,
    });
    return Response.json(payload, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return jsonError("DB_ERROR", errorMessage(error));
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const limited = enforceRateLimit(auth.student.id, "forum-write");
  if (limited) return limited;

  const parsed = await parseForumBody(request, CreateForumQuestionSchema);
  if (!parsed.ok) return parsed.response;

  // 形状对不等于讲次存在：把问题挂到不存在的讨论区，界面上就成了孤儿帖。
  const moduleId = parsed.data.moduleId ?? null;
  if (moduleId && !(await findModule(moduleId))) {
    return jsonError("INVALID_INPUT", "讲次不存在，无法把问题归入这一讲。");
  }
  if (moduleId && parsed.data.area !== "course") {
    return jsonError(
      "INVALID_INPUT",
      "讲次只属于课程讨论区，请改到课程讨论区发布。",
    );
  }

  try {
    const question: ForumQuestionSummary = await forumDb.createQuestion({
      studentId: auth.student.id,
      authorName: auth.student.nickname,
      title: parsed.data.title,
      body: parsed.data.body,
      tags: parsed.data.tags,
      moduleId,
      area: parsed.data.area,
      imageIds: parsed.data.imageIds,
    });
    return Response.json({ question }, { status: 201 });
  } catch (error) {
    if (error instanceof ForumImageError)
      return jsonError("INVALID_INPUT", error.message);
    return jsonError("DB_ERROR", errorMessage(error));
  }
}
