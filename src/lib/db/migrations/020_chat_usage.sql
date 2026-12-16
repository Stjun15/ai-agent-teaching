-- 020_chat_usage —— 免费档每讲 AI 追问次数的持久化计数
--
-- 个人档每讲最多 5 次追问；机构 / 企业档不限。
-- 计数按「学生 + 讲/模块」记账，进程重启后仍保留；一次真实学生追问在调用
-- 模型之前原子 +1，超额直接拒绝，不消耗 token。自动开讲的讲稿不计入。
CREATE TABLE IF NOT EXISTS chat_usage (
  student_id TEXT NOT NULL,
  module_id TEXT NOT NULL,
  used_count INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (student_id, module_id)
);
