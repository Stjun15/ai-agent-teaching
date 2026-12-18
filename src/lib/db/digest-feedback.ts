/**
 * 平台进化的采纳反馈数据访问（数据飞轮的回流信号）
 *
 * 写入只有一条路径：登录用户在页面上显式点「已采纳 / 未采纳」。
 * 同一个人对同一条入选回复 + 同一个建议标题只保留一条记录，
 * 重复点击是更新（改主意了），不是灌水 —— 唯一约束落在索引上。
 *
 * 读取分两类：
 * - `summary` / `summaryAll`：给预览接口下发采纳概况，界面直接显示；
 * - `signals` / `listRecent`：给规则内核与提示词用，前者按 target 聚合净分，
 *   后者取最近的历史建议原文。两者都只统计最近 30 天，避免陈旧反馈
 *   永久左右排序（数据飞轮要流动，不是一次采纳定终身）。
 */

import type {
  DigestArea,
  DigestFeedbackEffect,
  DigestFeedbackRecord,
  DigestFeedbackStatus,
  DigestFeedbackSummary,
  FeedbackSignal,
  HistoryAdvice,
} from "@/schemas";

import { asNullableString, asString, newId, nowIso, type Row } from "./helpers";
import { getDb } from "./sqlite";

export const FEEDBACK_SIGNAL_WINDOW_DAYS = 30;

interface FeedbackRow extends Row {
  id: string;
  answer_id: string | null;
  question_id: string | null;
  kind: string;
  student_id: string;
  status: string;
  effect: string | null;
  suggestion_title: string;
  target: string;
  created_at: string;
  updated_at: string;
}

function mapRecord(row: FeedbackRow): DigestFeedbackRecord {
  return {
    id: asString(row.id),
    answerId: asNullableString(row.answer_id),
    questionId: asNullableString(row.question_id),
    kind: asString(row.kind) as DigestArea,
    studentId: asString(row.student_id),
    status: asString(row.status) as DigestFeedbackStatus,
    effect: asNullableString(row.effect) as DigestFeedbackEffect | null,
    suggestionTitle: asString(row.suggestion_title),
    target: asString(row.target),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

function emptySummary(): DigestFeedbackSummary {
  return { adopted: 0, rejected: 0, total: 0, lastAt: null };
}

export const digestFeedbackDb = {
  /** 写入或更新一条反馈，返回落库后的完整记录。 */
  async upsert(input: {
    answerId: string;
    questionId: string;
    kind: DigestArea;
    studentId: string;
    status: DigestFeedbackStatus;
    effect: DigestFeedbackEffect | null;
    suggestionTitle: string;
    target: string;
  }): Promise<DigestFeedbackRecord> {
    const db = getDb();
    const now = nowIso();
    const existing = db
      .prepare(
        `SELECT id, created_at FROM digest_feedback
          WHERE answer_id = ? AND student_id = ? AND suggestion_title = ?`,
      )
      .get(input.answerId, input.studentId, input.suggestionTitle) as
      Row | undefined;

    const id = existing ? asString(existing.id) : newId();
    const createdAt = existing ? asString(existing.created_at) : now;

    db.prepare(
      `INSERT INTO digest_feedback
         (id, answer_id, question_id, kind, student_id, status, effect,
          suggestion_title, target, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(answer_id, student_id, suggestion_title) DO UPDATE SET
         status = excluded.status,
         effect = excluded.effect,
         target = excluded.target,
         updated_at = excluded.updated_at`,
    ).run(
      id,
      input.answerId,
      input.questionId,
      input.kind,
      input.studentId,
      input.status,
      input.effect,
      input.suggestionTitle,
      input.target,
      createdAt,
      now,
    );

    const row = db
      .prepare("SELECT * FROM digest_feedback WHERE id = ?")
      .get(id) as FeedbackRow;
    return mapRecord(row);
  },

  /** 某区的采纳概况。 */
  async summary(kind: DigestArea): Promise<DigestFeedbackSummary> {
    const row = getDb()
      .prepare(
        `SELECT
           SUM(CASE WHEN status = 'adopted' THEN 1 ELSE 0 END) AS adopted,
           SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
           COUNT(*) AS total,
           MAX(created_at) AS last_at
         FROM digest_feedback WHERE kind = ?`,
      )
      .get(kind) as Row;
    return {
      adopted: Number(row.adopted ?? 0),
      rejected: Number(row.rejected ?? 0),
      total: Number(row.total ?? 0),
      lastAt: asNullableString(row.last_at),
    };
  },

  /** 两区的采纳概况，一次查询下发给预览接口。 */
  async summaryAll(): Promise<Record<DigestArea, DigestFeedbackSummary>> {
    const rows = getDb()
      .prepare(
        `SELECT kind,
                SUM(CASE WHEN status = 'adopted' THEN 1 ELSE 0 END) AS adopted,
                SUM(CASE WHEN status = 'rejected' THEN 1 ELSE 0 END) AS rejected,
                COUNT(*) AS total,
                MAX(created_at) AS last_at
           FROM digest_feedback GROUP BY kind`,
      )
      .all() as Row[];
    const byKind = new Map<string, DigestFeedbackSummary>();
    for (const row of rows) {
      byKind.set(asString(row.kind), {
        adopted: Number(row.adopted ?? 0),
        rejected: Number(row.rejected ?? 0),
        total: Number(row.total ?? 0),
        lastAt: asNullableString(row.last_at),
      });
    }
    return {
      course: byKind.get("course") ?? emptySummary(),
      platform: byKind.get("platform") ?? emptySummary(),
    };
  },

  /**
   * 最近 30 天按问题聚合的净反馈。
   *
   * 只数 `adopted` 与 `rejected` 的差：同一个人改主意只留一条，不会双计；
   * 效果字段（improved/unchanged/declined）不参与排序，因为那是采纳后的
   * 二次评价，样本量太小且语义比「采纳与否」弱。
   *
   * 按 question_id 聚合而不是按建议标题：同一问题跨周仍会进窗口，
   * 反馈才能真的回流到下一轮排序；标题是模型自由命名，换个说法就断了。
   */
  async signals(since: string): Promise<FeedbackSignal[]> {
    const rows = getDb()
      .prepare(
        `SELECT question_id,
                SUM(CASE WHEN status = 'adopted' THEN 1 ELSE -1 END) AS score,
                COUNT(*) AS samples
           FROM digest_feedback
          WHERE created_at >= ? AND question_id IS NOT NULL
          GROUP BY question_id
          HAVING score > 0
          ORDER BY score DESC, question_id ASC`,
      )
      .all(since) as Row[];
    return rows.map((row) => ({
      questionId: asString(row.question_id),
      score: Number(row.score ?? 0),
      samples: Number(row.samples ?? 0),
    }));
  },

  /** 最近的历史建议（含采纳状态），给提示词与归档 Markdown 用。 */
  async listRecent(
    kind: DigestArea,
    limit = 5,
    since?: string,
  ): Promise<HistoryAdvice[]> {
    const sql = since
      ? `SELECT suggestion_title, target, status, effect, answer_id, created_at
           FROM digest_feedback
          WHERE kind = ? AND created_at >= ?
          ORDER BY created_at DESC LIMIT ?`
      : `SELECT suggestion_title, target, status, effect, answer_id, created_at
           FROM digest_feedback
          WHERE kind = ?
          ORDER BY created_at DESC LIMIT ?`;
    const rows = getDb()
      .prepare(sql)
      .all(...(since ? [kind, since, limit] : [kind, limit])) as FeedbackRow[];
    return rows.map((row) => ({
      title: asString(row.suggestion_title),
      target: asString(row.target),
      status: asString(row.status) as DigestFeedbackStatus,
      effect: asNullableString(row.effect) as DigestFeedbackEffect | null,
      answerId: asNullableString(row.answer_id),
      createdAt: asString(row.created_at),
    }));
  },
};
