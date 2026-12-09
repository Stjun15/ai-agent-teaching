-- 015_account_avatar —— 个人资料头像
--
-- 头像以 data URL 存在 students.avatar：
--   * 前端上传时压到 512px JPEG，通常 < 100 KB，TEXT 足够；
--   * 与昵称同表同事务写入，不需要再造一张 BLOB 表维护引用一致性；
--   * 留空表示未设置头像，界面回退到首字母占位。
ALTER TABLE students ADD COLUMN avatar TEXT;
