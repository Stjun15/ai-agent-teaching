/**
 * 合作档位切换（/api/student/plan）的 HTTP 契约
 *
 * 档位取值直接引用 `PLAN_IDS` 单一真源，不在 schema 里再誊一份字面量——
 * 否则 plans.ts 加档位时，API 会静默拒绝新档位。
 */

import { z } from "zod";

import { PLAN_IDS } from "@/lib/plans";

/** PUT /api/student/plan 请求体：只接受合法档位 id。 */
export const UpdatePlanSchema = z.object({
  plan: z.enum(PLAN_IDS),
});
export type UpdatePlanInput = z.infer<typeof UpdatePlanSchema>;

/** GET / PUT /api/student/plan 响应：当前档位 + 该档权益。 */
export interface PlanResponse {
  plan: (typeof PLAN_IDS)[number];
  planTitle: string;
  reportScope: string;
  advancedReport: boolean;
}
