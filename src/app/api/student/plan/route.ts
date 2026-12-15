/**
 * GET / PUT /api/student/plan —— 当前学员的合作档位
 *
 * GET 返回当前档位与该档权益；PUT 只允许**免费切回个人档**。
 *
 * 机构 / 企业档不能靠这个端点直接点开：付款后由运营方发一次性激活码，
 * 学员去 POST /api/activation/redeem 开通（真实写库、按身份限流）。
 * 这样「付费后发码」才有实际约束力，前端按钮也不能绕过。
 *
 * 档位决定报告解锁范围，但**不决定模型**：模型由部署方 env 配置，
 * 一次部署一个档位口径，与本项目既有模型配置模式一致。
 * 切换只改账号属性，不动登录名、不动学习记录归属。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { entitlementsFor } from "@/lib/plans";
import { studentDb } from "@/lib/db";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { UpdatePlanSchema, type PlanResponse } from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toResponse(plan: unknown): PlanResponse {
  return entitlementsFor(plan);
}

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;
  return Response.json(toResponse(auth.student.plan));
}

export async function PUT(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const limited = enforceRateLimit(auth.student.id, "plan-switch");
  if (limited) return limited;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError("INVALID_INPUT", "请求体不是合法 JSON。");
  }

  const parsed = UpdatePlanSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("INVALID_INPUT", "档位取值不合法。");
  }

  // 付费档必须走激活码；这里即便收到合法 plan id 也拒绝，防止前端绕过 UI。
  if (parsed.data.plan !== "personal") {
    return jsonError(
      "FORBIDDEN",
      "机构 / 企业档需使用激活码开通，请使用定价页的激活码入口。",
    );
  }

  try {
    await studentDb.update(auth.student.id, { plan: parsed.data.plan });
    const updated = await studentDb.get(auth.student.id);
    if (!updated) return jsonError("NOT_FOUND", "学生不存在。");
    return Response.json(toResponse(updated.plan));
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
