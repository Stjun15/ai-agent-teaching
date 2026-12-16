/**
 * GET /api/student/chat-usage?moduleId=xxx —— 某一讲的 AI 追问额度
 *
 * 个人档每讲 5 次、机构 / 企业档不限。前端据此显示「还可追问 N 次」并在
 * 用尽后禁用发送；真正的硬拦截在 `/api/chat` 扣减同一张表，前端只做展示。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { chatUsageDb } from "@/lib/db";
import { entitlementsFor } from "@/lib/plans";
import type { ChatUsageResponse } from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const MODULE_ID_RE = /^[a-z0-9-]+$/;

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const moduleId = new URL(request.url).searchParams.get("moduleId");
  if (moduleId === null || !MODULE_ID_RE.test(moduleId)) {
    return jsonError("INVALID_INPUT", "moduleId 不合法。");
  }

  const limit = entitlementsFor(auth.student.plan).moduleFollowUpLimit;
  const used =
    limit === null ? 0 : await chatUsageDb.getUsed(auth.student.id, moduleId);

  const body: ChatUsageResponse = {
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used),
  };
  return Response.json(body);
}
