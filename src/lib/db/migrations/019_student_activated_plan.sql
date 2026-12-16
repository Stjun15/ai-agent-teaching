-- 019_student_activated_plan —— 记录账号「已开通过的付费档位」
--
-- 背景：students.plan 只表示当前档位；付费档一旦切回个人档，原激活码已核销，
-- 账号就再也回不去付费档了。新增 activated_plan 记住账号凭激活码开通过的
-- 最高付费档（institution / enterprise；从未开通为 NULL），并让 plan 固定
-- 停留在最高已开通档位：
--   * 兑换激活码时写入（与占用激活码同一事务），只升不降；
--   * 不支持切回个人档：付费档开通后 plan 一直保持在最高已开通档位。
--
-- 存量回填：历史上已核销的激活码按 redeemed_by 归到对应账号，
-- 取其中最高档位写入 activated_plan，并把 plan 校正到该档位。
ALTER TABLE students ADD COLUMN activated_plan TEXT;

UPDATE students
SET activated_plan = (
  SELECT CASE MAX(CASE plan WHEN 'enterprise' THEN 2 WHEN 'institution' THEN 1 ELSE 0 END)
    WHEN 2 THEN 'enterprise'
    WHEN 1 THEN 'institution'
  END
  FROM activation_codes
  WHERE activation_codes.redeemed_by = students.id
    AND activation_codes.status = 'used'
)
WHERE EXISTS (
  SELECT 1 FROM activation_codes
  WHERE activation_codes.redeemed_by = students.id
    AND activation_codes.status = 'used'
);

UPDATE students
SET plan = activated_plan
WHERE activated_plan IS NOT NULL;
