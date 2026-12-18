-- ============================================================================
-- 022_digest_feedback —— 平台进化的采纳反馈（数据飞轮的回流信号）
--
-- 为什么需要这张表
-- ----------------
-- 022 之前的链路是单向的：论坛讨论 → 规则入选 → Agent 建议文档 → 下载，
-- 系统永远不知道建议有没有被采纳、落地后有没有效果。没有这个信号，
-- 「数据飞轮」就只是一句口号：下周的排序与提示词与上周完全无关。
--
-- 本表只记**用户显式确认**的采纳/未采纳，不自动推断：
-- 模型生成了文档不等于被采纳，归档成教学备选也不等于进了正式讲稿。
-- 反馈由登录用户在页面上点击产生，一人对同一条入选回复只留一条记录
--（UNIQUE 约束），重复点击是更新而不是灌水。
--
-- 为什么建议标题与目标要冗余存一份
-- --------------------------------
-- 排序调权按 `question_id`（所属讨论）聚合，历史上下文按 `status` 展示。
-- 若只存 advice JSON，读取方必须先解密/解析 JSON 才能统计；这里把两个
-- 高 Signal 字段摊平，让 SQL 直接能 GROUP BY，也让归档 Markdown 能逐条引用。
-- ============================================================================

CREATE TABLE IF NOT EXISTS digest_feedback (
  id                TEXT PRIMARY KEY NOT NULL,
  /** 入选回复 id（forum_answers.id），可空：归档后的历史建议可能已找不到回复。 */
  answer_id         TEXT,
  /** 所属问题 id：调权按问题聚合，让跨周的同类讨论都能吃到历史反馈。 */
  question_id       TEXT,
  kind              TEXT NOT NULL CHECK (kind IN ('course', 'platform')),
  student_id        TEXT NOT NULL,
  status            TEXT NOT NULL CHECK (status IN ('adopted', 'rejected')),
  /** 效果：有改善 / 无变化 / 变差；可为 null（用户只标了采纳没标效果）。 */
  effect            TEXT CHECK (effect IN ('improved', 'unchanged', 'declined')),
  suggestion_title  TEXT NOT NULL,
  target            TEXT NOT NULL,
  created_at        TEXT NOT NULL,
  updated_at        TEXT NOT NULL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_digest_feedback_once
  ON digest_feedback(answer_id, student_id, suggestion_title);

CREATE INDEX IF NOT EXISTS idx_digest_feedback_kind_time
  ON digest_feedback(kind, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_digest_feedback_target
  ON digest_feedback(target, status);

CREATE INDEX IF NOT EXISTS idx_digest_feedback_question
  ON digest_feedback(question_id, status);
