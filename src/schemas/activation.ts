/**
 * 激活码兑换（POST /api/activation/redeem）的 HTTP 契约
 *
 * 前端只传码本身，**不传目标档位**：档位由码的 prefix 与库里记录决定，
 * 避免学员把企业码「指定」成机构档这类口径漂移。
 */

import { z } from "zod";

import type { PlanResponse } from "./plan";

/** POST /api/activation/redeem 请求体。 */
export const RedeemActivationSchema = z.object({
  code: z.string().trim().min(1, "请输入激活码。").max(64, "激活码过长。"),
});
export type RedeemActivationInput = z.infer<typeof RedeemActivationSchema>;

/** 兑换成功返回当前档位与权益，形状与 GET /api/student/plan 一致。 */
export type RedeemActivationResponse = PlanResponse;
