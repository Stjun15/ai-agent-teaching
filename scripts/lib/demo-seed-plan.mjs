/**
 * 演示数据基线：论坛种子时间表 + 同赞对 + 预置历史采纳
 *
 * 为什么单独成文件
 * --------------
 * 这些是「演示要长什么样」的**数据判断**（哪两条 12 赞并列、哪条带历史
 * 采纳、种子回复落在几天前），与「怎么把它写进 dev.db」（`demo-seed.mjs`）
 * 是两件事：改演示口径只改这一份，脚本只负责落库。
 */

export const DAY = 86_400_000;

export const iso = (ms) => new Date(ms).toISOString();

/** n 天前的 ISO 时间（n 可以是小数，如 2.5 = 两天半前）。 */
export const daysAgo = (now, n) => iso(now - n * DAY);

/** 课程区并列 12 赞的两条回复：前者带历史采纳反馈，因此排 #1。 */
export const TIE_ANSWER = "a-seed-01-1";
export const TIE_QUESTION = "q-seed-01";
export const TIE_RIVAL = "a-seed-05-1";
export const TIE_VOTES = 12;

/** 平台区头名保持 12 赞，与课程区口径一致。 */
export const PLATFORM_TOP_ANSWER = "a-area-platform-01";
export const PLATFORM_TOP_VOTES = 12;

/** 预置的历史采纳反馈（30 天窗口内、同赞调权的来源）。 */
export const SEED_FEEDBACK_ID = "demo-seed-feedback-course-01";

export function seedFeedback(now) {
  return {
    id: SEED_FEEDBACK_ID,
    answerId: TIE_ANSWER,
    questionId: TIE_QUESTION,
    kind: "course",
    status: "adopted",
    effect: "improved",
    suggestionTitle:
      "在 system-prompt 概念页补一组「删掉角色设定后模型仍然跑偏」的对比示例",
    target: "system-prompt 概念页",
    createdAt: daysAgo(now, 3),
  };
}

/** 归档清理时保留的历史基线文件（2026-12-08 首次归档）。 */
export const KEEP_DIGESTS = new Set([
  "forum-highlight-course-2026-12-08.md",
  "forum-highlight-platform-2026-12-08.md",
]);

/** 区域种子帖的发布/回复时间（天前）。 */
export const AREA_TIMES = {
  "q-area-platform-01": { q: 3, a: 2 },
  "q-area-platform-02": { q: 2, a: 1 },
  "q-area-chat-01": { q: 4, a: 3 },
  "q-area-chat-02": { q: 3, a: 2 },
};

/** q-seed-0N 的发布时间：-4 天 … -1.5 天，全部落在七天窗口内。 */
export function seedQuestionDays(index) {
  return 4.5 - 0.5 * index;
}

/** a-seed-0N-M 的回复时间：晚于所属问题、仍在窗口内（第 M 条再晚 10 分钟）。 */
export function seedAnswerMs(now, index, nth) {
  return now - (2.75 - 0.25 * index) * DAY + (nth - 1) * 10 * 60_000;
}

/** q-area-* 的发布/回复时间（天前），未知 id 走默认值。 */
export function areaDays(questionId) {
  return AREA_TIMES[questionId] ?? { q: 3, a: 2 };
}
