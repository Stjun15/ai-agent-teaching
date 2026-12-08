-- ============================================================================
-- 014_forum_areas —— 论坛开阔为三个讨论区
--
-- 三个区的边界
-- ------------
-- course   : 课程讨论区。每一讲有一个专属帖（module_id 不为空），也可以有
--            不带讲次的通用课程问题。七天内最高赞的回复 → 课程精选评论，
--            作为知识库教学文档的备选素材（需人工审阅，不自动进讲稿）。
-- platform : 平台讨论区。讨论本站功能、复刻项目、故障排查。七天内最高赞
--            的回复 → 平台精选评论，作为平台改进参考。
-- chat     : 闲聊区。自由交流，不参与精选。
--
-- 为什么用独立列而不是靠 module_id / 标签推断
-- --------------------------------------------
-- 旧口径只有「综合 / 课程」，综合区里既有课程问题也有平台故障帖，靠标签
-- 猜分区会一改名就断。area 是路由契约（/forum?area=platform），必须落在
-- 独立列上；module_id 保留原义，只表示「这一讲」，两者正交。
--
-- 为什么新种子用 now 相对时间
-- ----------------------------
-- 精选窗口是七天。固定日期的种子会在七天后全部掉出窗口，演示变空。新种子
-- 用 strftime 以迁移执行时刻为基准插入，保证新建库在接下来七天内可演示。
-- 历史种子保持固定时间，不改写既有「示例」数据的语义。
-- ============================================================================

ALTER TABLE forum_questions ADD COLUMN area TEXT NOT NULL DEFAULT 'course';

CREATE INDEX IF NOT EXISTS idx_forum_questions_area
  ON forum_questions(area, created_at DESC);

-- 旧综合区里的两条平台话题归位；其余仍按课程讨论处理。
UPDATE forum_questions
   SET area = 'platform'
 WHERE id IN ('q-seed-04', 'q-seed-06');

INSERT OR IGNORE INTO forum_questions
  (id, author_id, author_name, title, body, tags, view_count, is_seed, module_id, area, created_at, updated_at)
VALUES
  ('q-area-platform-01', 'seed-author-18', '沈屿',
   '复刻页的校验点评一直提示采集不足，怎么定位到底缺哪一步？',
   '阶段检查全绿，但校验点评总说代码采集不够。想知道应该先看采集器还是先看学生的确认记录。',
   '["平台","复刻"]', 84, 1, NULL, 'platform',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days'),
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days')),
  ('q-area-platform-02', 'seed-author-19', '闻溪',
   '论坛图片上传成功，详情页却看不到图，是哪一步没绑定？',
   '上传接口返回了图片 id，发帖时也带上了，但详情页只有文字。想知道发布绑定和读取展示分别该查哪里。',
   '["平台","排错"]', 37, 1, NULL, 'platform',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days'),
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days')),
  ('q-area-chat-01', 'seed-author-20', '木木',
   '用 Agent 给自己做了个自动整理笔记的小工具，顺便分享踩坑',
   '本来只想让它帮我归类 Markdown，结果顺手写了个标签推荐。最大的坑是没给输出定 schema，格式每次都不一样。',
   '["闲聊","工具"]', 19, 1, NULL, 'chat',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days'),
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days')),
  ('q-area-chat-02', 'seed-author-21', '阿澄',
   '凌晨两点终于把那道 CLI 报错跑通了，记一笔',
   '问题其实只是一个环境变量写错，排查了三个小时。留个痕迹，给以后熬夜的自己看。',
   '["闲聊"]', 11, 1, NULL, 'chat',
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days'),
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days'));

INSERT OR IGNORE INTO forum_answers
  (id, question_id, author_id, author_name, body, upvotes, created_at, updated_at)
VALUES
  ('a-area-platform-01', 'q-area-platform-01', 'seed-author-22', '方桥',
   '先看学生的逐条确认记录，再看采集器。校验点评的判据是「学生确认 + 代码采集」两条同时成立，代码能跑不等于确认已勾；确认齐全还失败，再查采集是否稀疏。',
   12,
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days', '+1 hours'),
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-2 days', '+1 hours')),
  ('a-area-platform-02', 'q-area-platform-02', 'seed-author-23', '陆栖',
   '查两个点：发帖时 imageIds 是否真的随请求提交；详情页渲染是否走了发布图片读取接口。上传成功只说明图片进了临时表，未绑定前不会展示。',
   5,
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days', '+2 hours'),
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days', '+2 hours')),
  ('a-area-chat-01', 'q-area-chat-01', 'seed-author-24', '禾风',
   '给输出定 schema 这一步太真实了，我也栽过。后来干脆让模型只回 JSON，展示层自己排版，稳定多了。',
   2,
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days', '+3 hours'),
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-3 days', '+3 hours')),
  ('a-area-chat-02', 'q-area-chat-02', 'seed-author-25', '未央',
   '环境变量这种最折磨人，命令行明明能跑，一到服务里就换了一套配置。恭喜跑通。',
   1,
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days', '+4 hours'),
   strftime('%Y-%m-%dT%H:%M:%fZ', 'now', '-1 days', '+4 hours'));

-- 新回答同样生成与 upvotes 等量的赞同行，维持「计数来自投票表」的口径。
WITH RECURSIVE seq(n) AS (
  SELECT 1
  UNION ALL
  SELECT n + 1 FROM seq WHERE n < 12
)
INSERT OR IGNORE INTO forum_votes (answer_id, student_id, created_at)
SELECT a.id,
       printf('00000000-0000-4000-8000-%012x', 8192 + s.n),
       a.created_at
FROM forum_answers AS a
JOIN seq AS s ON s.n <= a.upvotes
WHERE a.id LIKE 'a-area-%';
