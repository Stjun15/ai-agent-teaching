/**
 * 激活码格式与哈希规则测试（纯函数，不碰数据库）
 *
 * 守的是发码脚本与兑换 API 之间最容易漂移的三件事：
 *   1. 用户输入的大小写 / 空格 / 连字符差异都收敛到同一个规范化码；
 *   2. 只有机构 / 企业前缀能解析出档位，个人档没有激活码；
 *   3. 哈希只认规范化后的码，且不同码不会撞在一起。
 *
 * 运行：pnpm test:activation-code
 */

import assert from "node:assert/strict";
import test from "node:test";

import {
  ACTIVATION_CODE_ALPHABET,
  activationCodePlaceholder,
  formatActivationCode,
  isValidActivationCodeFormat,
  normalizeActivationCode,
  parseActivationPlan,
} from "@/lib/activation-codes";
import { hashActivationCode } from "@/lib/db/activation-codes";
import { ACTIVATABLE_PLAN_IDS, isActivatablePlanId } from "@/lib/plans";

const VALID_PAYLOAD = "ABCDEFGHJKLM";

test("规范性：可激活档位只有机构与企业，个人档不发码", () => {
  assert.deepEqual([...ACTIVATABLE_PLAN_IDS], ["institution", "enterprise"]);
  assert.equal(isActivatablePlanId("institution"), true);
  assert.equal(isActivatablePlanId("enterprise"), true);
  assert.equal(isActivatablePlanId("personal"), false);
  assert.equal(isActivatablePlanId("super-vip"), false);
});

test("generate 出来的格式能被解析回同一档位", () => {
  for (const plan of ACTIVATABLE_PLAN_IDS) {
    const code = formatActivationCode(plan, VALID_PAYLOAD);
    const normalized = normalizeActivationCode(code);

    assert.match(
      code,
      /^AIT-(INS|ENT)-[A-HJ-NP-Z2-9]{4}(-[A-HJ-NP-Z2-9]{4}){2}$/,
    );
    assert.equal(parseActivationPlan(normalized), plan);
    assert.equal(isValidActivationCodeFormat(normalized), true);
  }
});

test("用户输入容错：小写、空格、缺连字符都归一到同一码", () => {
  const canonical = normalizeActivationCode(
    formatActivationCode("enterprise", VALID_PAYLOAD),
  );
  const messy = "  ait ent abcdefgh jklm  ";

  assert.equal(normalizeActivationCode(messy), canonical);
  assert.equal(
    parseActivationPlan(normalizeActivationCode(messy)),
    "enterprise",
  );
});

test("非法格式：个人档前缀、错长度、含易混字符都不放行", () => {
  const cases = [
    "",
    "AIT-PER-ABCDEFGHJKLM",
    "AIT-INS-ABCDEFGHJKL", // 少一位
    "AIT-INS-ABCDEFGHJKLMN", // 多一位
    "AIT-INS-ABCDEFGHIJKLM", // I 是故意排除的字符
    "AIT-INS-ABCDEFGHJKLM0", // 0 也是故意排除的字符
  ];

  for (const raw of cases) {
    const normalized = normalizeActivationCode(raw);
    assert.equal(isValidActivationCodeFormat(normalized), false, raw);
    assert.equal(parseActivationPlan(normalized), null, raw);
  }
});

test("字符集本身排除 I / O / 0 / 1", () => {
  for (const forbidden of ["I", "O", "0", "1"]) {
    assert.equal(
      ACTIVATION_CODE_ALPHABET.includes(forbidden),
      false,
      `${forbidden} 不应出现在随机段字符集中`,
    );
  }
});

test("哈希：等价输入同哈希，不同码不同哈希", () => {
  const code = formatActivationCode("institution", VALID_PAYLOAD);
  const equivalent = "ait ins abcdefgh jklm";
  const other = formatActivationCode("institution", "NPQRSTUVWXYZ");

  assert.equal(
    hashActivationCode(normalizeActivationCode(code)),
    hashActivationCode(normalizeActivationCode(equivalent)),
  );
  assert.notEqual(
    hashActivationCode(normalizeActivationCode(code)),
    hashActivationCode(normalizeActivationCode(other)),
  );
});

test("占位文案跟随档位，未知档位不泄露具体前缀", () => {
  assert.equal(
    activationCodePlaceholder("enterprise"),
    "AIT-ENT-XXXX-XXXX-XXXX",
  );
  assert.equal(activationCodePlaceholder("personal"), "AIT-XXX-XXXX-XXXX-XXXX");
});
