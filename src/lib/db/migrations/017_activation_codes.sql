-- 017_activation_codes —— 付费档位的一次性激活码
--
-- 付款后由运营方发码，学员在定价页输入激活码开通对应档位。
-- 安全口径：**不存明文**。库里只有规范化激活码的 SHA-256 哈希，
-- 明文只在生成脚本的终端输出一次；库泄露也不能直接拿到未使用的码。
--
-- 只有机构 / 企业档需要激活码（个人档免费），所以 plan 用 CHECK 限定。
-- 一码一账号一次：status 从 unused 变 used 时记录 redeemed_by / redeemed_at，
-- 重复兑换由应用层事务 + 条件 UPDATE 兜住（见 activation-codes.ts#redeem）。
CREATE TABLE activation_codes (
  id           TEXT PRIMARY KEY NOT NULL,
  code_hash    TEXT NOT NULL UNIQUE,
  plan         TEXT NOT NULL CHECK (plan IN ('institution', 'enterprise')),
  status       TEXT NOT NULL DEFAULT 'unused' CHECK (status IN ('unused', 'used')),
  note         TEXT,
  created_at   TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  redeemed_at  TEXT,
  redeemed_by  TEXT,
  FOREIGN KEY (redeemed_by) REFERENCES students(id) ON DELETE SET NULL
);

CREATE INDEX idx_activation_codes_plan_status
  ON activation_codes(plan, status);

CREATE INDEX idx_activation_codes_redeemed_by
  ON activation_codes(redeemed_by);
