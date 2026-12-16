/**
 * 激活码仓库：发码与兑换
 *
 * 两条硬规则
 * --------
 * 1. **明文只出不存**：`issue()` 把明文返回给运营脚本打印一次，库里只有
 *    SHA-256 哈希；`redeem()` 先把用户输入规范化再哈希，库中永远查不到明文。
 * 2. **兑换是事务**：占码（unused → used）与改学员档位在同一事务里。
 *    `BEGIN IMMEDIATE` 串行化写锁，条件 UPDATE 只认一次成功，
 *    两个账号同时抢同一码时只会有一个成功。
 *
 * 本文件只在服务端被引用（API 路由与离线发码脚本），
 * 因此可以使用 node:crypto 与 node:sqlite。
 */

import { createHash, randomBytes } from "node:crypto";

import {
  ACTIVATION_CODE_ALPHABET,
  ACTIVATION_CODE_PAYLOAD_LENGTH,
  formatActivationCode,
  normalizeActivationCode,
  parseActivationPlan,
} from "@/lib/activation-codes";
import {
  highestActivatedPlan,
  isActivatablePlanId,
  normalizeActivatedPlan,
  type ActivatablePlanId,
} from "@/lib/plans";

import { asNullableString, asString, newId, nowIso, type Row } from "./helpers";
import { getDb } from "./sqlite";
import type { ActivationCode } from "./types";

export interface IssuedActivationCode {
  /** 明文，仅本次输出；调用方负责交给学员，库里不留。 */
  code: string;
  plan: ActivatablePlanId;
}

export type RedeemFailure = { ok: false; reason: "invalid" };
export type RedeemSuccess = {
  ok: true;
  /** 兑换后账号档位 = 已开通的最高付费档（只升不降）。 */
  plan: ActivatablePlanId;
  /** 账号的「已开通最高付费档位」。 */
  activatedPlan: ActivatablePlanId;
  code: ActivationCode;
};
export type RedeemResult = RedeemSuccess | RedeemFailure;

/** 规范化后的码 → 库里存的哈希。大小写、连字符、空白都不影响。 */
export function hashActivationCode(normalized: string): string {
  return createHash("sha256").update(normalized, "utf8").digest("hex");
}

function randomPayload(): string {
  const bytes = randomBytes(ACTIVATION_CODE_PAYLOAD_LENGTH);
  let payload = "";
  for (const byte of bytes) {
    payload += ACTIVATION_CODE_ALPHABET[byte % ACTIVATION_CODE_ALPHABET.length];
  }
  return payload;
}

function isUniqueViolation(error: unknown): boolean {
  return (
    error instanceof Error && /UNIQUE constraint failed/i.test(error.message)
  );
}

function mapCode(row: Row): ActivationCode {
  return {
    id: asString(row.id),
    plan: row.plan as ActivatablePlanId,
    status: asString(row.status) === "used" ? "used" : "unused",
    note: asNullableString(row.note) ?? undefined,
    createdAt: asString(row.created_at),
    redeemedAt: asNullableString(row.redeemed_at) ?? undefined,
    redeemedBy: asNullableString(row.redeemed_by) ?? undefined,
  };
}

function rollback(db: ReturnType<typeof getDb>): void {
  try {
    db.exec("ROLLBACK");
  } catch {
    // 事务已经结束时 ROLLBACK 会报错；这里只是收尾，不覆盖原始错误。
  }
}

export const activationCodeDb = {
  /**
   * 运营发码：生成一枚一次性激活码，库里只落哈希。
   * 明文通过返回值交给调用方（发码脚本）输出一次，之后不再可恢复。
   */
  issue(plan: unknown, note?: string): IssuedActivationCode {
    if (!isActivatablePlanId(plan)) {
      throw new Error(`只有机构 / 企业档可以发激活码，收到：${String(plan)}`);
    }

    const db = getDb();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      const code = formatActivationCode(plan, randomPayload());
      const codeHash = hashActivationCode(normalizeActivationCode(code));

      try {
        db.prepare(
          `INSERT INTO activation_codes
             (id, code_hash, plan, status, note, created_at)
           VALUES (?, ?, ?, 'unused', ?, ?)`,
        ).run(newId(), codeHash, plan, note?.trim() || null, nowIso());
        return { code, plan };
      } catch (error) {
        if (isUniqueViolation(error)) continue;
        throw error;
      }
    }

    throw new Error("连续 10 次生成重复激活码，请重试");
  },

  /**
   * 学员兑换：原子占码 + 改档。
   * 任何格式错、码不存在、已使用、串档都返回同一个 `invalid`，
   * 不向前端透露「码存在但已用」这类可用于枚举的信息。
   */
  redeem(rawCode: string, studentId: string): RedeemResult {
    const normalized = normalizeActivationCode(rawCode);
    const parsedPlan = parseActivationPlan(normalized);
    if (parsedPlan === null) return { ok: false, reason: "invalid" };

    const codeHash = hashActivationCode(normalized);
    const db = getDb();
    const now = nowIso();

    db.exec("BEGIN IMMEDIATE");
    try {
      const row = db
        .prepare(
          `SELECT id, plan, status, note, created_at, redeemed_at, redeemed_by
             FROM activation_codes WHERE code_hash = ?`,
        )
        .get(codeHash) as Row | undefined;

      if (
        !row ||
        asString(row.status) !== "unused" ||
        !isActivatablePlanId(row.plan) ||
        row.plan !== parsedPlan
      ) {
        rollback(db);
        return { ok: false, reason: "invalid" };
      }

      const claimed = db
        .prepare(
          `UPDATE activation_codes
              SET status = 'used', redeemed_at = ?, redeemed_by = ?
            WHERE id = ? AND status = 'unused'`,
        )
        .run(now, studentId, asString(row.id));
      if (claimed.changes !== 1) {
        rollback(db);
        return { ok: false, reason: "invalid" };
      }

      const studentRow = db
        .prepare("SELECT activated_plan FROM students WHERE id = ?")
        .get(studentId) as Row | undefined;
      if (!studentRow) {
        throw new Error("兑换时找不到该学员账号");
      }
      // 记住账号开通过的最高付费档：多次兑换只升不降，
      // 且当前 plan 直接固定在该最高档（不支持切回个人档）。
      const activatedPlan =
        highestActivatedPlan(
          normalizeActivatedPlan(studentRow.activated_plan),
          parsedPlan,
        ) ?? parsedPlan;
      const updatedStudent = db
        .prepare(
          "UPDATE students SET plan = ?, activated_plan = ?, updated_at = ? WHERE id = ?",
        )
        .run(activatedPlan, activatedPlan, now, studentId);
      if (updatedStudent.changes !== 1) {
        throw new Error("兑换时找不到该学员账号");
      }

      db.exec("COMMIT");

      // 不再回查：COMMIT 之后任何额外 IO 失败都不该把已成功的兑换报成错误。
      return {
        ok: true,
        // 对外返回的是兑换后的账号档位，不是这枚码本身的档位：
        // 企业档用户兑换机构码时账号仍是企业档，反馈不能误报成机构档。
        plan: activatedPlan,
        activatedPlan,
        code: mapCode({
          ...row,
          status: "used",
          redeemed_at: now,
          redeemed_by: studentId,
        }),
      };
    } catch (error) {
      rollback(db);
      throw error;
    }
  },
};
