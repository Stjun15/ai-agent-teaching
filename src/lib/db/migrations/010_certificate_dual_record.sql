-- ============================================================================
-- 010_certificate_dual_record —— 本地账本与链上交易分开记录
--
-- 为什么要拆
-- --------
-- 008 把「锚定」统一写成 chain_tx_hash / block_number / anchored_at 三列。
-- 本地账本与将来的 FISCO BCOS 都往这三列写，语义会混：同一张证书到底
-- 锚在本机哈希链，还是锚在联盟链，只看列名分不出来，验证页也无法分别
-- 展示两种证据。
--
-- 本迁移拆成两组：
--   ledger_*  —— 本地只追加哈希链（height / entry_hash / recorded_at）
--   chain_*   —— 真链交易（tx_hash / block_number / anchored_at），本轮留空
--
-- 约束：chain_type = 'local' 时 chain_* 必须为空；接 FISCO 后 chain_type
-- 改为 'fisco-bcos'，chain_* 才允许有值，ledger_* 保留为本地预锚定证据。
--
-- 历史数据
-- --------
-- 008/009 期间产生的本地锚定值都存在 chain_*，这里一次性回填到 ledger_*，
-- 再把 chain_* 清空。回填只针对 chain_type = 'local' 且确实有值的行。
-- ============================================================================

ALTER TABLE certificates ADD COLUMN ledger_entry_hash  TEXT;
ALTER TABLE certificates ADD COLUMN ledger_height      INTEGER;
ALTER TABLE certificates ADD COLUMN ledger_recorded_at TEXT;

UPDATE certificates
SET ledger_entry_hash   = chain_tx_hash,
    ledger_height       = block_number,
    ledger_recorded_at  = anchored_at,
    chain_tx_hash       = NULL,
    block_number        = NULL,
    anchored_at         = NULL
WHERE chain_type = 'local'
  AND (chain_tx_hash IS NOT NULL
       OR block_number IS NOT NULL
       OR anchored_at IS NOT NULL);
