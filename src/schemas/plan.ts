/**
 * 合作档位切换（/api/student/plan）的 HTTP 契约
 *
 * 档位取值直接引用 `PLAN_IDS` 单一真源，不在 schema 里再誊一份字面量——
 * 否则 plans.ts 加档位时，API 会静默拒绝新档位。
 */

import { z } from "zod";

import {
  PLAN_IDS,
  type ActivatablePlanId,
  type PlanEntitlements,
} from "@/lib/plans";

/** PUT /api/student/plan 请求体：只接受合法档位 id。 */
export const UpdatePlanSchema = z.object({
  plan: z.enum(PLAN_IDS),
});
export type UpdatePlanInput = z.infer<typeof UpdatePlanSchema>;

/** GET / PUT /api/student/plan 响应：当前档位 + 该档权益 + 已开通过的付费档。 */
export interface PlanResponse extends PlanEntitlements {
  /**
   * 账号已凭激活码开通过的最高付费档位；从未开通为 null。
   * 档位只升不降，前端据此把已激活档的激活码入口关闭。
   */
  activatedPlan: ActivatablePlanId | null;
}

/** GET /api/student/chat-usage 响应：某一讲的追问额度。 */
export interface ChatUsageResponse {
  /** 本讲上限；null = 不限次。 */
  limit: number | null;
  /** 已用次数。 */
  used: number;
  /** 剩余次数；null = 不限次。 */
  remaining: number | null;
}
