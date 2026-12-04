/**
 * 证书 payload 规格测试
 *
 * 守的是一件事：**同一张证书，任何环境算出来都是同一个哈希**。
 *
 * 为什么这条值得单独测
 * ------------------
 * 链上只存哈希。序列化只要对键顺序、空白、时区其中一处敏感，
 * 验证页就会把一张真证书判成假证书，而且现象只在「换一台机器」时出现 ——
 * 这是存证系统最贵的 bug。
 *
 * 运行：
 *   pnpm test:certificate
 */

import test from "node:test";
import assert from "node:assert/strict";

import {
  CERTIFICATE_MODULE_COUNT,
  CERTIFICATE_SCHEMA_VERSION,
  buildCertificatePayload,
  canonicalize,
  checkCertificateEligibility,
  generateCertificateUid,
  hashCertificatePayload,
  hmacStudentHash,
  normalizeIssuedAt,
  type CertificateModuleInput,
} from "@/lib/certificate/payload";

const SECRET = "test-certificate-secret";

/** 12 讲假的模块表，顺序即路径顺序。 */
function modules(mastery = 3): CertificateModuleInput[] {
  return Array.from({ length: CERTIFICATE_MODULE_COUNT }, (_, index) => ({
    id: `module-${String(index + 1).padStart(2, "0")}`,
    mastery,
  }));
}

function payload(mastery = 4, keyVersion = 1) {
  return buildCertificatePayload({
    certUid: "AIT-2026-7F3K9Q2M",
    studentId: "student-001",
    studentHashSecret: SECRET,
    keyVersion,
    modules: modules(mastery),
    issuedAt: "2026-12-02T08:00:00.456Z",
  });
}

test("canonicalize：键顺序不同，字节相同", () => {
  assert.equal(canonicalize({ b: 1, a: 2 }), canonicalize({ a: 2, b: 1 }));
  assert.equal(canonicalize({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test("canonicalize：空白与换行不影响结果", () => {
  const spaced = JSON.stringify({ a: 2, b: { d: 4, c: 3 } }, null, 2);
  assert.equal(
    canonicalize(JSON.parse(spaced)),
    canonicalize({ b: { c: 3, d: 4 }, a: 2 }),
  );
});

test("canonicalize：undefined 被丢弃，数组顺序保留", () => {
  assert.equal(canonicalize({ a: 1, b: undefined }), '{"a":1}');
  assert.equal(canonicalize([2, 1]), "[2,1]");
  assert.equal(canonicalize([1, 2]), "[1,2]");
});

test("canonicalize：NaN / Infinity 直接拒绝", () => {
  assert.throws(() => canonicalize({ score: Number.NaN }), /NaN/);
  assert.throws(() => canonicalize({ score: Number.POSITIVE_INFINITY }), /NaN/);
});

test("证书编号：格式合法且不可读出错字符", () => {
  const uid = generateCertificateUid({
    now: new Date("2026-12-02T00:00:00Z"),
    random: () => Uint8Array.from([0, 0, 0, 0, 0]),
  });
  assert.equal(uid, "AIT-2026-00000000");
  assert.match(uid, /^AIT-2026-[0-9ABCDEFGHJKMNPQRSTVWXYZ]{8}$/);

  const allBits = generateCertificateUid({
    now: new Date("2026-12-02T00:00:00Z"),
    random: () => Uint8Array.from([255, 255, 255, 255, 255]),
  });
  assert.equal(allBits, "AIT-2026-ZZZZZZZZ");
  assert.ok(!/[ILOU]/.test(allBits.split("-")[2]), "编号不得包含 I/L/O/U");
});

test("证书编号：不同随机数给出不同编号", () => {
  const first = generateCertificateUid({
    random: () => Uint8Array.from([1, 2, 3, 4, 5]),
  });
  const second = generateCertificateUid({
    random: () => Uint8Array.from([1, 2, 3, 4, 6]),
  });
  assert.notEqual(first, second);
});

test("issuedAt：毫秒与时区都被归一化为 UTC 秒级", () => {
  assert.equal(
    normalizeIssuedAt("2026-12-02T08:00:00.456Z"),
    "2026-12-02T08:00:00Z",
  );
  assert.equal(
    normalizeIssuedAt("2026-12-02T16:00:00+08:00"),
    "2026-12-02T08:00:00Z",
  );
  assert.throws(() => normalizeIssuedAt("not-a-date"), /合法时间/);
});

test("学生标识：同一学生稳定，换密钥不同，且不带明文", () => {
  const first = hmacStudentHash("student-001", SECRET);
  assert.equal(first, hmacStudentHash("student-001", SECRET));
  assert.match(first, /^0x[0-9a-f]{64}$/);
  assert.notEqual(first, hmacStudentHash("student-001", "another-secret"));
  assert.notEqual(first, hmacStudentHash("student-002", SECRET));
});

test("payload：同一输入两次构建，哈希完全一致", () => {
  assert.equal(
    hashCertificatePayload(payload()),
    hashCertificatePayload(payload()),
  );
});

test("payload：不包含姓名 / 学号明文", () => {
  const json = canonicalize(payload());
  assert.ok(!json.includes("student-001"), "证书里不能出现学号明文");
  assert.ok(!json.includes("studentId"), "证书里不能出现 studentId 字段");
});

test("payload：schema 版本为 2，keyVersion 参与哈希", () => {
  const current = payload();
  assert.equal(current.version, 2);
  assert.equal(current.version, CERTIFICATE_SCHEMA_VERSION);
  assert.equal(current.keyVersion, 1);

  const rotated = payload(4, 2);
  assert.equal(rotated.keyVersion, 2);
  assert.notEqual(
    hashCertificatePayload(current),
    hashCertificatePayload(rotated),
  );
});

test("payload：keyVersion 必须是 ≥1 的整数", () => {
  for (const keyVersion of [0, -1, 1.5, Number.NaN]) {
    assert.throws(
      () => payload(4, keyVersion),
      /keyVersion/,
      `keyVersion=${keyVersion} 应被拒绝`,
    );
  }
});

test("payload：改一个掌握度，哈希必须变化", () => {
  const changed = modules().map((module, index) =>
    index === 0 ? { ...module, mastery: 3 } : module,
  );
  const next = buildCertificatePayload({
    certUid: "AIT-2026-7F3K9Q2M",
    studentId: "student-001",
    studentHashSecret: SECRET,
    keyVersion: 1,
    modules: changed,
    issuedAt: "2026-12-02T08:00:00Z",
  });
  assert.notEqual(
    hashCertificatePayload(payload()),
    hashCertificatePayload(next),
  );
});

test("payload：模块顺序参与哈希，不可随意打乱", () => {
  const reversed = [...modules()].reverse();
  const next = buildCertificatePayload({
    certUid: "AIT-2026-7F3K9Q2M",
    studentId: "student-001",
    studentHashSecret: SECRET,
    keyVersion: 1,
    modules: reversed,
    issuedAt: "2026-12-02T08:00:00Z",
  });
  assert.notEqual(
    hashCertificatePayload(payload()),
    hashCertificatePayload(next),
  );
});

test("payload：非法编号 / 重复模块 / 越界掌握度都会被拒绝", () => {
  const base = {
    studentId: "student-001",
    studentHashSecret: SECRET,
    keyVersion: 1,
    modules: modules(3),
    issuedAt: "2026-12-02T08:00:00Z",
  };
  assert.throws(
    () => buildCertificatePayload({ ...base, certUid: "AIT-2026-123" }),
    /编号不合法/,
  );

  const duplicated = modules(3);
  duplicated[1] = { ...duplicated[1], id: duplicated[0].id };
  assert.throws(
    () =>
      buildCertificatePayload({
        ...base,
        certUid: "AIT-2026-7F3K9Q2M",
        modules: duplicated,
      }),
    /重复/,
  );

  const overflow = modules(3);
  overflow[0] = { ...overflow[0], mastery: 6 };
  assert.throws(
    () =>
      buildCertificatePayload({
        ...base,
        certUid: "AIT-2026-7F3K9Q2M",
        modules: overflow,
      }),
    /0~5 的整数/,
  );
});

test("通关判定：全部 ≥3 才通过，并列出未达标讲次", () => {
  assert.deepEqual(checkCertificateEligibility(modules(3)), {
    eligible: true,
    missing: [],
  });

  const almost = modules(4);
  almost[5] = { ...almost[5], mastery: 2 };
  const result = checkCertificateEligibility(almost);
  assert.equal(result.eligible, false);
  assert.deepEqual(result.missing, [{ id: "module-06", mastery: 2 }]);
});

test("通关判定：讲数不足直接报错，避免拿半个课程发证", () => {
  assert.throws(
    () => checkCertificateEligibility(modules(3).slice(0, 11)),
    /需要 12 讲/,
  );
});
