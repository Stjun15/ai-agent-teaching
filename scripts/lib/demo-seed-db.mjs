/**
 * 演示数据写入：把论坛种子刷回基线（时间 / 同赞 / 历史采纳 / 窗口计数）
 *
 * 为什么单独成文件
 * --------------
 * 落库是事务里的一组写操作（forum_questions / forum_answers / forum_votes /
 * digest_feedback）：口径在 `demo-seed-plan.mjs`、归档清理在
 * `demo-seed-artifacts.mjs`、入口编排在 `demo-seed.mjs`。拆开后每一步都能
 * 单独读、单独核对。
 */

import {
  DAY,
  PLATFORM_TOP_ANSWER,
  PLATFORM_TOP_VOTES,
  SEED_FEEDBACK_ID,
  TIE_ANSWER,
  TIE_RIVAL,
  TIE_VOTES,
  areaDays,
  daysAgo,
  iso,
  seedAnswerMs,
  seedFeedback,
  seedQuestionDays,
} from "./demo-seed-plan.mjs";

/** 同步 upvotes 与 forum_votes（多删少补，补的是合成投票人）。 */
function syncVotes(db, answerId, target, now) {
  const current = db
    .prepare("SELECT COUNT(*) AS c FROM forum_votes WHERE answer_id = ?")
    .get(answerId).c;
  if (current > target) {
    db.prepare(
      `DELETE FROM forum_votes WHERE rowid IN (
         SELECT rowid FROM forum_votes WHERE answer_id = ?
          ORDER BY student_id DESC LIMIT ?)`,
    ).run(answerId, current - target);
  } else if (current < target) {
    const insert = db.prepare(
      "INSERT OR IGNORE INTO forum_votes (answer_id, student_id, created_at) VALUES (?, ?, ?)",
    );
    for (let i = 0; i < target - current; i += 1) {
      insert.run(answerId, `demo-seed-voter-${answerId}-${i}`, iso(now));
    }
  }
  db.prepare(
    "UPDATE forum_answers SET upvotes = ?, updated_at = ? WHERE id = ?",
  ).run(target, iso(now), answerId);
}

/** 刷新种子问题与回复的时间（回复永远晚于所属问题）。 */
function refreshSeedTimes(db, now) {
  const updateQuestion = db.prepare(
    "UPDATE forum_questions SET created_at = ?, updated_at = ? WHERE id = ?",
  );
  const updateAnswer = db.prepare(
    "UPDATE forum_answers SET created_at = ?, updated_at = ? WHERE id = ?",
  );

  for (const row of db
    .prepare("SELECT id FROM forum_questions WHERE id LIKE 'q-seed-%'")
    .all()) {
    const at = daysAgo(now, seedQuestionDays(Number(row.id.slice(-2))));
    updateQuestion.run(at, at, row.id);
  }
  for (const row of db
    .prepare("SELECT id FROM forum_questions WHERE id LIKE 'q-area-%'")
    .all()) {
    const at = daysAgo(now, areaDays(row.id).q);
    updateQuestion.run(at, at, row.id);
  }

  for (const row of db
    .prepare("SELECT id, question_id FROM forum_answers ORDER BY id")
    .all()) {
    if (row.id.startsWith("a-seed-")) {
      // a-seed-05-2 → 所属 q-seed-05，第 2 条回复
      const [, index, nth] = row.id.match(/^a-seed-(\d+)-(\d+)$/) ?? [];
      if (!index) continue;
      const at = iso(seedAnswerMs(now, Number(index), Number(nth)));
      updateAnswer.run(at, at, row.id);
    } else if (row.id.startsWith("a-area-")) {
      const at = daysAgo(now, areaDays(row.question_id).a);
      updateAnswer.run(at, at, row.id);
    }
  }
}

/** 把历史采纳反馈写成基线那一条，返回被清掉的彩排残留条数。 */
function seedFeedbackRow(db, now, studentId) {
  const removed = db
    .prepare("DELETE FROM digest_feedback WHERE id <> ?")
    .run(SEED_FEEDBACK_ID).changes;

  const feedback = seedFeedback(now);
  db.prepare(
    `INSERT INTO digest_feedback
       (id, answer_id, question_id, kind, student_id, status, effect,
        suggestion_title, target, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       answer_id = excluded.answer_id,
       question_id = excluded.question_id,
       kind = excluded.kind,
       student_id = excluded.student_id,
       status = excluded.status,
       effect = excluded.effect,
       suggestion_title = excluded.suggestion_title,
       target = excluded.target,
       created_at = excluded.created_at,
       updated_at = excluded.updated_at`,
  ).run(
    feedback.id,
    feedback.answerId,
    feedback.questionId,
    feedback.kind,
    studentId,
    feedback.status,
    feedback.effect,
    feedback.suggestionTitle,
    feedback.target,
    feedback.createdAt,
    feedback.createdAt,
  );
  return removed;
}

/** 与 forumDigestDb.listWindow 同口径的窗口计数（脚本自检用）。 */
function windowStats(db, now) {
  const since = new Date(now - 7 * DAY).toISOString();
  const count = (sql) =>
    Object.fromEntries(
      db
        .prepare(sql)
        .all(since)
        .map((row) => [row.area, row.c]),
    );
  return {
    inWindow: count(
      `SELECT q.area, COUNT(*) AS c FROM forum_answers a
         JOIN forum_questions q ON q.id = a.question_id
        WHERE a.created_at >= ? GROUP BY q.area`,
    ),
    candidates: count(
      `SELECT q.area, COUNT(*) AS c FROM forum_answers a
         JOIN forum_questions q ON q.id = a.question_id
        WHERE a.created_at >= ? AND a.upvotes >= 1 GROUP BY q.area`,
    ),
  };
}

/** 一个事务里把基线写完；返回窗口计数与清掉的彩排反馈条数。 */
export function applyDemoBaseline(db, now, studentId) {
  db.exec("BEGIN");
  try {
    refreshSeedTimes(db, now);
    syncVotes(db, TIE_ANSWER, TIE_VOTES, now);
    syncVotes(db, TIE_RIVAL, TIE_VOTES, now);
    syncVotes(db, PLATFORM_TOP_ANSWER, PLATFORM_TOP_VOTES, now);
    const removedFeedback = seedFeedbackRow(db, now, studentId);
    const stats = windowStats(db, now);
    db.exec("COMMIT");
    return { stats, removedFeedback };
  } catch (error) {
    db.exec("ROLLBACK");
    throw error;
  }
}
