-- 016_student_plan —— 学员合作档位
--
-- 档位决定报告解锁范围，是账号级属性，存在 students 表随账号持久化：
--   * personal   —— 个人训练营（默认），个人学习报告；
--   * institution —— 机构合作班，额外解锁能力画像；
--   * enterprise  —— 企业内训 / 能力评估，额外解锁评估摘要。
--
-- 默认 personal：存量学员与迁移期新注册都归个人档，不改变他们原有报告可见范围。
-- 合法取值由 src/lib/plans.ts 的 PLAN_IDS 单一定义，API 层校验。
ALTER TABLE students ADD COLUMN plan TEXT NOT NULL DEFAULT 'personal';
