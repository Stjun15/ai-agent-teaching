-- ============================================================================
-- 009_certificate_ledger —— 本地证书哈希链（FISCO BCOS 接入前的预演）
--
-- 这是什么
-- --------
-- 全局一条**只追加**的哈希链：每发一张证书追加一块，块里记录证书编号与
-- payload 哈希，并用「高度 + 前一块哈希 + 证书编号 + payload 哈希 + 记账时间」
-- 算出本块哈希。任何一行被改动，重算链时都会在那一块断裂。
--
-- ⚠️ 这不是上链
-- -------------
-- 它只是把「锚定 + 可验证」的接口形状与状态流转先跑通。数据仍然只存在本机
-- SQLite，没有共识、没有多方副本、没有不可篡改保证 —— 界面必须如实标注
-- 「本地账本，未接入 FISCO BCOS」，不能冒充真上链。
--
-- 为什么没有创世块
-- ----------------
-- 高度从 0 开始，第一块的前哈希取 64 个 0（`LEDGER_GENESIS_HASH`）。
-- 不额外插一行创世记录：空链与「只有一张证书」在验证逻辑上更简单，
-- 也不会出现「创世块的哈希由谁定义」的额外口径。
-- ============================================================================

CREATE TABLE certificate_ledger (
  -- 高度即链上位置，从 0 连续递增；断号即视为链损坏。
  height          INTEGER PRIMARY KEY NOT NULL CHECK (height >= 0),
  prev_hash       TEXT NOT NULL,
  entry_hash      TEXT NOT NULL UNIQUE,
  certificate_uid TEXT NOT NULL,
  payload_hash    TEXT NOT NULL,
  recorded_at     TEXT NOT NULL
);

-- 一张证书只允许锚定一次，重试时直接返回已有块。
CREATE UNIQUE INDEX idx_certificate_ledger_uid
  ON certificate_ledger(certificate_uid);
