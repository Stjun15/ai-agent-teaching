-- ============================================================================
-- 011_forum —— 论坛（知乎式的提问 / 回答 / 赞同）
--
-- 为什么三张表
-- --------
-- 论坛的最小闭环是「问题 → 回答 → 赞同」。把赞同单独成表而不是在 answers
-- 上放一个裸计数：同一学生对同一回答只能赞一次，这个约束必须落在数据层，
-- 靠前端禁用按钮是挡不住重复请求的。answers.upvotes 是派生计数，由
-- forum_votes 的增删在同一事务里维护，读列表时不必再聚合。
--
-- author_name 是发帖时的昵称快照，不做外键
-- --------------------------------------
-- 昵称改了不该把历史讨论的署名一起改掉（知乎也是这个语义）。students 表
-- 只负责「当前用户是谁」，论坛行保留当时的名字，因此示例讨论的作者不必
-- 是库里的真实学生行。
--
-- 示例数据
-- --------
-- INSERT 用固定 id + OR IGNORE：重复跑迁移不会产生第二份。is_seed = 1
-- 的行在界面上明确标「示例」，与用户真实发布的内容区分开 —— 本项目的
-- 报告口径是「不把示例当真实数据」，论坛沿用同一条纪律。
-- ============================================================================

CREATE TABLE IF NOT EXISTS forum_questions (
  id          TEXT PRIMARY KEY NOT NULL,
  author_id   TEXT NOT NULL,
  author_name TEXT NOT NULL,
  title       TEXT NOT NULL,
  body        TEXT NOT NULL,
  tags        TEXT NOT NULL DEFAULT '[]',
  view_count  INTEGER NOT NULL DEFAULT 0,
  is_seed     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forum_questions_created
  ON forum_questions(created_at DESC);

CREATE TABLE IF NOT EXISTS forum_answers (
  id          TEXT PRIMARY KEY NOT NULL,
  question_id TEXT NOT NULL REFERENCES forum_questions(id) ON DELETE CASCADE,
  author_id   TEXT NOT NULL,
  author_name TEXT NOT NULL,
  body        TEXT NOT NULL,
  upvotes     INTEGER NOT NULL DEFAULT 0,
  created_at  TEXT NOT NULL,
  updated_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forum_answers_question
  ON forum_answers(question_id, upvotes DESC);

CREATE TABLE IF NOT EXISTS forum_votes (
  answer_id  TEXT NOT NULL REFERENCES forum_answers(id) ON DELETE CASCADE,
  student_id TEXT NOT NULL,
  created_at TEXT NOT NULL,
  PRIMARY KEY (answer_id, student_id)
);

-- 示例问题。时间固定，保证「最新 / 热榜」的顺序在每次初始化后一致。
INSERT OR IGNORE INTO forum_questions
  (id, author_id, author_name, title, body, tags, view_count, is_seed, created_at, updated_at)
VALUES
  ('q-seed-01', 'seed-author-1', '林澈',
   '提示词写得很详细，模型却总忽略后半段要求，怎么改？',
   '我把角色、格式、限制都写进了提示词，但输出经常只满足前半部分。是提示词太长，还是约束之间没有优先级？有没有一个稳定的写法？',
   '["提示词","Agent"]', 128, 1, '2026-12-05T09:20:00.000Z', '2026-12-05T09:20:00.000Z'),
  ('q-seed-02', 'seed-author-2', '周牧',
   '工具调用返回错误后，Agent 应该怎么恢复而不是直接放弃？',
   '工具超时或参数不合法时，我现在的做法是让 Agent 重试三次，结果经常把同一个错参数反复传。想听听大家怎么设计失败分支。',
   '["工具调用","排错"]', 96, 1, '2026-12-04T14:05:00.000Z', '2026-12-04T14:05:00.000Z'),
  ('q-seed-03', 'seed-author-3', '苏禾',
   'RAG 检索到的片段和问题不相关，应该先查哪一层？',
   '向量检索能返回结果，但塞进提示词后模型答得很虚。怀疑是切分粒度、embedding 模型、检索阈值里某一环出了问题，排查顺序怎么定？',
   '["RAG","排错"]', 74, 1, '2026-12-03T11:42:00.000Z', '2026-12-03T11:42:00.000Z'),
  ('q-seed-04', 'seed-author-4', '陈屿',
   '复刻项目卡在「校验点评」这一步，代码明明能跑。',
   '静态检查全绿，运行验证也都勾了，但阶段还是不算通过。是不是采集到的代码不够完整？',
   '["课程","校验点评"]', 61, 1, '2026-12-02T16:30:00.000Z', '2026-12-02T16:30:00.000Z'),
  ('q-seed-05', 'seed-author-5', '何川',
   '从 Java 企业级开发转 AI 工程，最该先补哪一块？',
   'Spring 那套我很熟，但面对 Agent、工具调用、提示词工程有点无从下手。想问一条投入产出比最高的学习路径。',
   '["学习路径","课程"]', 155, 1, '2026-12-01T08:15:00.000Z', '2026-12-01T08:15:00.000Z'),
  ('q-seed-06', 'seed-author-6', '许宁',
   '页面白屏但接口返回 200，浏览器控制台该看什么？',
   'Next.js 页面空白，网络面板全是 200，后来才知道是前端渲染时抛了异常。这类问题有没有固定的排查顺序？',
   '["Next.js","排错"]', 88, 1, '2026-11-30T19:10:00.000Z', '2026-11-30T19:10:00.000Z');

-- 示例回答。upvotes 与下面 forum_votes 的行数一一对应。
INSERT OR IGNORE INTO forum_answers
  (id, question_id, author_id, author_name, body, upvotes, created_at, updated_at)
VALUES
  ('a-seed-01-1', 'q-seed-01', 'seed-author-7', '乔木',
   '先做减法。把角色设定和背景故事删掉，只留「输入 → 步骤 → 输出格式」三段。长提示词丢约束，通常不是模型记性差，而是关键约束被埋在段落里没有层次。把必须满足的条件单独列成编号清单，再让模型逐条自检，稳定性会明显好一档。',
   12, '2026-12-05T10:02:00.000Z', '2026-12-05T10:02:00.000Z'),
  ('a-seed-01-2', 'q-seed-01', 'seed-author-8', '温言',
   '补一个具体做法：把硬性要求从「不要写废话」改成「回答不超过三段，每段首句给结论」。可验证的约束才容易被遵守；形容词式的约束模型只能猜。',
   5, '2026-12-05T12:40:00.000Z', '2026-12-05T12:40:00.000Z'),
  ('a-seed-02-1', 'q-seed-02', 'seed-author-9', '沈野',
   '重试前先分类：参数不合法属于确定性错误，重试同一个参数没有意义，应该让 Agent 读错误信息改写参数；超时属于瞬时错误，才适合退避重试。把这两类分开写进工具的描述里，模型会照着做。',
   9, '2026-12-04T15:11:00.000Z', '2026-12-04T15:11:00.000Z'),
  ('a-seed-02-2', 'q-seed-02', 'seed-author-10', '方知',
   '还要给「放弃」一个体面的出口：连续失败三次后返回结构化错误和下一步建议，比让模型硬编一个答案安全得多。',
   3, '2026-12-04T17:25:00.000Z', '2026-12-04T17:25:00.000Z'),
  ('a-seed-03-1', 'q-seed-03', 'seed-author-11', '骆青',
   '按「检索 → 切分 → 模型」的顺序查：先看 top-k 里有没有正确原文，没有就是检索问题；有但被截断得不成句，是切分问题；原文完整还答不好，才轮到提示词。别一上来就换 embedding 模型。',
   7, '2026-12-03T13:08:00.000Z', '2026-12-03T13:08:00.000Z'),
  ('a-seed-04-1', 'q-seed-04', 'seed-author-12', '陆遥',
   '运行验证要学生逐条确认，代码不能代确认。检查是不是有一条还停在未确认状态；另外采集代码稀疏也会让阶段判据不成立。',
   4, '2026-12-02T18:02:00.000Z', '2026-12-02T18:02:00.000Z'),
  ('a-seed-04-2', 'q-seed-04', 'seed-author-13', '程一',
   '我遇到过一次是 ?phase=N 切换时阶段状态不同步，刷新页面再走一遍就好了。',
   2, '2026-12-02T19:47:00.000Z', '2026-12-02T19:47:00.000Z'),
  ('a-seed-05-1', 'q-seed-05', 'seed-author-14', '白露',
   '先补「把需求拆成可验证的步骤」这件事，而不是先学框架。Java 背景最大的优势是已经懂边界和异常，缺的是把自然语言目标转成 Agent 能执行的约束。用真实项目练两轮 prompt → tool → code 的闭环，比刷十篇概念文有效。',
   18, '2026-12-01T09:33:00.000Z', '2026-12-01T09:33:00.000Z'),
  ('a-seed-05-2', 'q-seed-05', 'seed-author-15', '顾南',
   '同意楼上，再加一条：把每次模型的输出都留痕。AI 工程的调试对象和传统后端不一样，日志里没有 prompt 和输出，出了问题基本靠猜。',
   11, '2026-12-01T10:56:00.000Z', '2026-12-01T10:56:00.000Z'),
  ('a-seed-05-3', 'q-seed-05', 'seed-author-16', '叶生',
   '从你最熟的 Spring 那套迁移过来会快很多：先理解 MCP 就是给模型用的接口层，工具定义等价于你以前写的 API 契约。',
   6, '2026-12-01T14:20:00.000Z', '2026-12-01T14:20:00.000Z'),
  ('a-seed-06-1', 'q-seed-06', 'seed-author-17', '莫凡',
   '先看 Console 的 Runtime exception，不要先看 Network。HTTP 200 只说明文档取到了，React 渲染阶段抛错会把 DOM 清空。抓不到就打开 React 的报错叠加层，或者用 CDP 订阅 exceptionThrown。',
   8, '2026-12-01T20:04:00.000Z', '2026-12-01T20:04:00.000Z');

-- 为示例回答生成与 upvotes 等量的赞同行，保证计数不是「编出来的数字」。
WITH RECURSIVE seq(n) AS (
  SELECT 1
  UNION ALL
  SELECT n + 1 FROM seq WHERE n < 18
)
INSERT OR IGNORE INTO forum_votes (answer_id, student_id, created_at)
SELECT a.id,
       printf('00000000-0000-4000-8000-%012x', 4096 + s.n),
       a.created_at
FROM forum_answers AS a
JOIN seq AS s ON s.n <= a.upvotes
WHERE a.id LIKE 'a-seed-%';
