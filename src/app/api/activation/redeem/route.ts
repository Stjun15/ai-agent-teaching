/**
 * POST /api/activation/redeem —— 用一次性激活码开通付费档位
 *
 * 为什么不是直接 PUT /api/student/plan：
 *   付费档不能靠前端点一下就改库，否则「付款后发码」没有约束力。
 *   本端点校验码、原子占码、写档位，一步完成；只读当前档位仍走 plan API。
 *
 * 不接支付网关：付款在线下/第三方完成后，运营方用发码脚本生成码并发给学员。
 * 这里只负责「拿到码 → 开通服务」，不冒充已实现在线支付。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { activationCodeDb } from "@/lib/db";
import { entitlementsFor } from "@/lib/plans";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import {
  RedeemActivationSchema,
  type RedeemActivationResponse,
} from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  // 先限流再解析请求体：畸形 body 也计数，不留免检通道。
  const limited = enforceRateLimit(auth.student.id, "activation-redeem");
  if (limited) return limited;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError("INVALID_INPUT", "请求体不是合法 JSON。");
  }

  const parsed = RedeemActivationSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError("INVALID_INPUT", "请输入正确的激活码。");
  }

  try {
    const result = activationCodeDb.redeem(parsed.data.code, auth.student.id);
    if (!result.ok) {
      return jsonError("INVALID_INPUT", "激活码无效或已被使用。");
    }

    const body: RedeemActivationResponse = {
      ...entitlementsFor(result.plan),
      activatedPlan: result.activatedPlan,
    };
    return Response.json(body, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
