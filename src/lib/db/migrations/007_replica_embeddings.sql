-- 复刻知识库向量索引（replica_knowledge_embeddings 表）
--
-- 与 knowledge_embeddings 同构，但只收录复刻页相关的 8 篇文档：
--   concepts/platform-replica.md
--   concepts/platform-replica-00.md … -05.md
--   validation/platform-replica-rubric.md
--
-- 为什么要单独一张表，而不是给 knowledge_embeddings 加一列：
-- 1. 现有表的联合唯一性由 `page_path + ordinal` 决定，同一篇文档如果同时
--    属于全量库和复刻库，加列后主键会冲突，必须重建整表；
-- 2. 复刻页的检索只该看到这 8 篇，单独建表可以在数据层直接隔离，
--    不依赖查询时记得加过滤条件。
--
-- 写入者仍然只有离线脚本 `scripts/rag-index.ts`（`--replica-only` 只重建
-- 这张表）；应用运行期只读，纪律与 knowledge_embeddings 相同。

CREATE TABLE replica_knowledge_embeddings (
  id         TEXT PRIMARY KEY NOT NULL,
  page_path  TEXT NOT NULL,
  page_id    TEXT,
  heading    TEXT NOT NULL DEFAULT '',
  ordinal    INTEGER NOT NULL DEFAULT 0,
  content    TEXT NOT NULL,
  embedding  BLOB NOT NULL,
  model      TEXT NOT NULL,
  dim        INTEGER NOT NULL,
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE INDEX idx_replica_knowledge_embeddings_page
  ON replica_knowledge_embeddings(page_path);
