-- ============================================================================
-- 008_certificates —— 通关证书的发证记录
--
-- 为什么单独一张表
-- --------------
-- 证书一旦上链就不可删改，本地必须先有一份**可审计**的发证记录：谁、什么时候、
-- 发了哪张（payload_hash）、链上锚定到哪笔交易。上链的是 `payload_hash`，
-- 不是 `payload_json` —— 正文留在本地，链上只存指纹。
--
-- 隐私边界
-- --------
-- `student_hash` 是 HMAC-SHA256(服务端密钥, student_id)，链上只出现它；
-- 姓名/学号/邮箱一律不落证书 payload。`student_id` 留在本表是本地归属关系，
-- 不上链。
--
-- 状态机（三态）
-- -------------
--   issued  → anchored       上链成功，写 chain_tx_hash / block_number / anchored_at
--   issued  → revoked        吊销（可发生在锚定前或后）
--   anchored→ revoked
-- 上链失败**不单独成态**：写 `anchor_error` 并保持 issued，由重试推进 ——
-- 失败是过程，不是终态，不该让证书看起来“废了”。
--
-- 一人一张有效证书
-- ----------------
-- 部分唯一索引只约束 `revoked_at IS NULL` 的行：吊销后允许重发，
-- 历史吊销记录保留可审计。这是「先查后写」之外的并发兜底 ——
-- 两个请求同时通过检查时，数据库只放行一个。
-- ============================================================================

CREATE TABLE certificates (
  id            TEXT PRIMARY KEY NOT NULL,
  uid           TEXT NOT NULL UNIQUE,
  student_id    TEXT NOT NULL REFERENCES students(id),
  student_hash  TEXT NOT NULL,
  -- canonical JSON 原文：同一份 payload 无论何时读回，字节都不变。
  payload_json  TEXT NOT NULL,
  -- 上链内容：sha256(canonical JSON)，64 位小写十六进制。
  payload_hash  TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'issued'
                CHECK (status IN ('issued', 'anchored', 'revoked')),
  -- 当前固定 'local'（本地追加账本）；接入 FISCO BCOS 后为 'fisco-bcos'。
  chain_type    TEXT NOT NULL DEFAULT 'local',
  chain_tx_hash TEXT,
  block_number  INTEGER,
  anchored_at   TEXT,
  anchor_error  TEXT,
  revoked_at    TEXT,
  revoke_reason TEXT,
  issued_at     TEXT NOT NULL,
  created_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at    TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

-- 有效证书一人一张；吊销后可重发。
CREATE UNIQUE INDEX idx_certificates_student_active
  ON certificates(student_id)
  WHERE revoked_at IS NULL;

-- 验证页按哈希反查，且同一份 payload 不应被锚定两次。
CREATE UNIQUE INDEX idx_certificates_payload_hash
  ON certificates(payload_hash);
