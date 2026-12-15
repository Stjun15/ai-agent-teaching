/**
 * 激活码的纯格式规则（无 IO、无 node 依赖）
 *
 * 发码脚本、兑换 API 与前端占位文案共用这一份定义：
 *   - 明文格式：`AIT-<档位前缀>-XXXX-XXXX-XXXX`
 *   - 规范化：去空白与连字符、转大写后用于哈希与比对；
 *   - 字符集去掉容易看错的 I / O / 0 / 1，人工抄写更可靠。
 *
 * 这里刻意不生成码，也不做哈希：随机源与哈希算法属于服务端实现，
 * 放在 `src/lib/db/activation-codes.ts`，避免被客户端 bundle 误引用。
 */

import { ACTIVATABLE_PLAN_IDS, isActivatablePlanId } from "@/lib/plans";

/** 可用于随机段的字符：去掉 I、O、0、1。 */
export const ACTIVATION_CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

/** 随机段长度与分组：3 组 × 4 位 = 12 位（约 60 bit 熵）。 */
export const ACTIVATION_CODE_PAYLOAD_LENGTH = 12;
export const ACTIVATION_CODE_GROUP_SIZE = 4;

/** 档位 → 激活码前缀。只有需要激活的档位才有前缀。 */
const PREFIXES: Record<(typeof ACTIVATABLE_PLAN_IDS)[number], string> = {
  institution: "INS",
  enterprise: "ENT",
};

/** 生成展示用明文；payload 必须已经是 12 位合法字符。 */
export function formatActivationCode(
  plan: (typeof ACTIVATABLE_PLAN_IDS)[number],
  payload: string,
): string {
  const size = ACTIVATION_CODE_GROUP_SIZE;
  const groups = [
    payload.slice(0, size),
    payload.slice(size, size * 2),
    payload.slice(size * 2, size * 3),
  ];
  return `AIT-${PREFIXES[plan]}-${groups.join("-")}`;
}

/**
 * 用户输入 → 规范化形式。
 *
 * 允许大小写混输、带/不带连字符、带空格（从聊天窗口复制常见），
 * 统一收敛成 `AITINSXXXXXXXXXXXX` 再哈希。
 */
export function normalizeActivationCode(raw: string): string {
  return raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "");
}

/** 规范化后的码是否符合格式；不查库、不判是否已用。 */
export function isValidActivationCodeFormat(normalized: string): boolean {
  return parseActivationPlan(normalized) !== null;
}

/**
 * 从规范化码里读出目标档位；格式不合法返回 null。
 * 兑换时用它和库里记录的 plan 交叉核对，避免哈希碰撞或脏数据串档。
 */
export function parseActivationPlan(
  normalized: string,
): (typeof ACTIVATABLE_PLAN_IDS)[number] | null {
  const match = /^AIT(INS|ENT)([A-HJ-NP-Z2-9]{12})$/.exec(normalized);
  if (!match) return null;
  const id = match[1] === "INS" ? "institution" : "enterprise";
  return isActivatablePlanId(id) ? id : null;
}

/** 前端占位文案，按当前准备开通的档位给出。 */
export function activationCodePlaceholder(plan: unknown): string {
  const prefix = isActivatablePlanId(plan) ? PREFIXES[plan] : "XXX";
  return `AIT-${prefix}-XXXX-XXXX-XXXX`;
}
