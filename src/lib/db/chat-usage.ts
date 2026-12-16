/**
 * 每讲 AI 追问次数的数据访问
 *
 * 免费档每一讲有 5 次上限；计数按「学生 + 模块」持久化，进程重启不清零。
 * `consume()` 用一条 UPSERT 原子完成「没满才 +1」，避免并发请求同时通过
 * 同一个名额。自动开讲的缓存讲稿不经过这里，不计入学生追问。
 */

import { getDb } from "./sqlite";
import { asNumber, nowIso, type Row } from "./helpers";

function getUsed(studentId: string, moduleId: string): number {
  const row = getDb()
    .prepare(
      "SELECT used_count FROM chat_usage WHERE student_id = ? AND module_id = ?",
    )
    .get(studentId, moduleId) as Row | undefined;
  return row === undefined ? 0 : asNumber(row.used_count);
}

export interface ConsumeResult {
  allowed: boolean;
  used: number;
}

export const chatUsageDb = {
  /** 读取某学生在某一讲已用的追问次数。 */
  async getUsed(studentId: string, moduleId: string): Promise<number> {
    return getUsed(studentId, moduleId);
  },

  /**
   * 扣一次追问额度。
   *
   * `limit` 为 null 时表示不限次 —— 调用方无限额的付费档无需记账，
   * 这里直接放行且不写库，避免产生永远用不到的行。
   */
  async consume(
    studentId: string,
    moduleId: string,
    limit: number | null,
  ): Promise<ConsumeResult> {
    if (limit === null) return { allowed: true, used: 0 };

    const result = getDb()
      .prepare(
        `INSERT INTO chat_usage (student_id, module_id, used_count, updated_at)
         VALUES (?, ?, 1, ?)
         ON CONFLICT(student_id, module_id) DO UPDATE
           SET used_count = chat_usage.used_count + 1,
               updated_at = excluded.updated_at
         WHERE chat_usage.used_count < ?`,
      )
      .run(studentId, moduleId, nowIso(), limit);

    return {
      allowed: result.changes > 0,
      used: getUsed(studentId, moduleId),
    };
  },
};
