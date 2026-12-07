-- ============================================================================
-- 013_forum_images —— 提问 / 回答的图片附件
--
-- 为什么 BLOB 而不是写 public/ 目录
-- --------------------------------------
-- 上传的文件属于用户数据（存在数据库里，随 dev.db 一起备份 / 清理），不属于
-- 前端静态资源。写进 public/ 会让「构建产物」和「运行期数据」混在一起：部署时
-- 要么被 next build 清掉，要么得给静态目录开写权限。BLOB 走 /api/forum/images/[id]
-- 读取，读写口径与其余论坛数据一致，也不新增一个需要 gitignore 的目录。
--
-- 为什么 question_id / answer_id 可空
-- -----------------------------------
-- 表单是「先选图 → 再发帖」：选图时还没有帖子 id。上传先把 BLOB 存成未绑定行，
-- 发帖 / 回答时在同一个事务里绑定归属。未绑定的孤儿图由上传接口顺手清理
-- （超过 1 小时的），读接口只放行已绑定图片，避免未发布内容被 URL 猜到。
--
-- 数量与大小
-- ----------
-- 单帖最多 3 张、单张最多 2MB，由论坛契约（Zod）+ 上传路由（magic bytes）
-- 双层把关；这里只存 byte_size 供界面显示，不在 SQL 里重复一套业务规则。
-- ============================================================================

CREATE TABLE IF NOT EXISTS forum_images (
  id          TEXT PRIMARY KEY NOT NULL,
  question_id TEXT,
  answer_id   TEXT,
  uploader_id TEXT NOT NULL,
  mime        TEXT NOT NULL,
  byte_size   INTEGER NOT NULL,
  bytes       BLOB NOT NULL,
  created_at  TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_forum_images_question
  ON forum_images(question_id)
  WHERE question_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_forum_images_answer
  ON forum_images(answer_id)
  WHERE answer_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_forum_images_orphan
  ON forum_images(created_at)
  WHERE question_id IS NULL AND answer_id IS NULL;
