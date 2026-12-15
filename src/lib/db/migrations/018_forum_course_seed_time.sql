-- 018_forum_course_seed_time —— 让课程区种子回答留在精选窗口内
--
-- 背景：/api/forum/digest 只扫描最近七天（DIGEST_WINDOW_HOURS = 168）的
-- 回答。011_forum.sql 里课程区种子回答的时间写死为 2026-12-05，随日历推进
-- 会掉出窗口，导致课程区精选候选为 0（2026-12-15 线上实测即如此）；
-- 平台区因为 014_forum_areas.sql 用 strftime(now) 相对时间而正常。
--
-- 修复：把课程区种子回答（a-seed-%）及其对应问题（q-seed-%）的创建时间
-- 改成相对当前时间。用 UPDATE 而非重放 011，是因为已初始化的库
-- （含生产库）011 早已应用，改源文件不会重放；本迁移对新库旧库都生效。
--
-- 只动 k-seed- 前缀的种子行，不碰学员真实回答，也不碰 014 的平台区种子。
-- 时间错开 1 天，保证「最新 / 热榜」顺序在每次初始化后仍稳定一致。
UPDATE forum_answers
   SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days')
 WHERE id LIKE 'a-seed-%';

UPDATE forum_questions
   SET created_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days'),
       updated_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days')
 WHERE id LIKE 'q-seed-%';
