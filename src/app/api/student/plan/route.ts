/**
 * GET / PUT /api/student/plan —— 当前学员的合作档位
 *
 * GET 返回当前档位、权益与已开通的最高付费档。
 *
 * 档位由激活码决定：付费档凭一次性激活码开通后固定停留在已开通的最高档位，
 * 不支持切回个人档。PUT 因此不再提供降级 / 升级切换——它只保留为幂等读取，
 * 任何真正的档位变更都返回 403，必须走 POST /api/activation/redeem。
 *
 * 档位决定报告解锁范围，但**不决定模型**：模型由部署方 env 配置，
 * 一次部署一个档位口径，与本项目既有模型配置模式一致。
 * 激活只改账号属性，不动登录名、不动学习记录归属。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import {
  canKeepPlan,
  entitlementsFor,
  normalizeActivatedPlan,
} from "@/lib/plans";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { UpdatePlanSchema, type PlanResponse } from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toResponse(plan: unknown, activatedPlan: unknown): PlanResponse {
  return {
    ...entitlementsFor(plan),
    activatedPlan: normalizeActivatedPlan(activatedPlan),
  };
}

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;
  return Response.json(
    toResponse(auth.student.plan, auth.student.activatedPlan),
  );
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

  // 档位由激活码决定，开通后固定停留在最高已开通档位，不支持切回个人档。
  if (!canKeepPlan(parsed.data.plan, auth.student.plan)) {
    return jsonError(
      "FORBIDDEN",
      parsed.data.plan === "personal"
        ? "付费档开通后固定停留在已开通的最高档位，不支持切回个人档。"
        : "该付费档尚未开通，请使用激活码开通；已开通的付费档不能降级。",
    );
  }

  return Response.json(
    toResponse(auth.student.plan, auth.student.activatedPlan),
  );
}
