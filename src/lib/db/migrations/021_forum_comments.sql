-- ============================================================================
-- 021_forum_comments —— 回答下的评论 / 楼中楼回复 / 评论赞同
--
-- 为什么评论独立于回答
-- --------
-- 回答是「对问题的完整解法」，评论是「对某条回答的补充、追问或纠正」。
-- 两者生命周期与字数都不同（回答 1~300 字，评论 1~200 字），混在一张表里
-- 会让「回答数」统计把一句「+1」也算成回答。
--
-- 为什么只有两层
-- --------
-- parent_id 指向顶层评论，回复的回复一律归到同一个顶层评论下（写库时拉平）。
-- 这样页面只需一层缩进，既符合知乎式讨论的阅读习惯，也避免无限嵌套带来的
-- 缩进溢出与递归渲染。repository 会校验 parent 必须属于同一回答且本身是顶层。
--
-- 赞同沿用回答的定式
-- --------
-- forum_comments.upvotes 是派生计数，与 forum_comment_votes 的行数一一对应，
-- 由 repository 在同一事务里增删维护；同一学生对同一评论只能赞一次，
-- 这个约束落在数据层主键上，不靠前端禁用按钮。
-- ============================================================================

CREATE TABLE IF NOT EXISTS forum_comments (
  id          TEXT PRIMARY KEY NOT NULL,
  answer_id   TEXT NOT NULL REFERENCES forum_answers(id) ON DELETE CASCADE,
  /** NULL = 顶层评论；非 NULL = 对顶层评论的回复（两层结构的第二层）。 */
  parent_id   TEXT REFERENCES forum_comments(id) ON DELETE CASCADE,
  author_id   TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body        TEXT NOT NULL,
  upvotes     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forum_comments_answer
  ON forum_comments(answer_id, created_at ASC);

CREATE INDEX IF NOT EXISTS idx_forum_comments_parent
  ON forum_comments(parent_id, created_at ASC);

CREATE TABLE IF NOT EXISTS forum_comment_votes (
  comment_id TEXT NOT NULL REFERENCES forum_comments(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (comment_id, student_id)
);

-- 示例评论。挂在已有示例回答下，时间固定以保证顺序稳定；
-- upvotes 与下面的 forum_comment_votes 行数一致，计数不是编出来的。
INSERT OR IGNORE INTO forum_comments
  (id, answer_id, parent_id, author_id, author_name, body, upvotes, created_at, updated_at)
VALUES
  ('c-seed-01', 'a-seed-01-1', NULL, 'seed-author-18', '林澈',
   '这个「输入 → 步骤 → 输出格式」三段式我照着改了一版，后半段的约束确实不再被忽略了。',
   3, '2026-12-05T10:31:00.000Z', '2026-12-05T10:31:00.000Z'),
  ('c-seed-02', 'a-seed-01-1', 'c-seed-01', 'seed-author-7', '乔木',
   '对，关键是让必须满足的条件可编号、可逐条自检，形容词式的约束模型只能猜。',
   2, '2026-12-05T10:48:00.000Z', '2026-12-05T10:48:00.000Z'),
  ('c-seed-03', 'a-seed-05-1', NULL, 'seed-author-19', '何川',
   '留痕这条太重要了，我之前调试全靠翻聊天记录，后来把所有 prompt 和输出写进文件才顺了。',
   4, '2026-12-01T10:12:00.000Z', '2026-12-01T10:12:00.000Z');

WITH RECURSIVE seq(n) AS (
  SELECT 1
  UNION ALL
  SELECT n + 1 FROM seq WHERE n < 4
)
INSERT OR IGNORE INTO forum_comment_votes (comment_id, student_id, created_at)
SELECT c.id,
       printf('00000000-0000-4000-8000-%012x', 9216 + s.n),
       c.created_at
FROM forum_comments AS c
JOIN seq AS s ON s.n <= c.upvotes
WHERE c.id LIKE 'c-seed-%';
