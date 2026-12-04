/**
 * 证书业务层规格测试
 *
 * 钉的是四件事：
 *   1. **资格口径**：12 讲全部 ≥ `MASTERY_PASS_SCORE` 才算达标，差一讲就不发；
 *   2. **幂等**：同一学生重复领取只返回同一张证书，不生成新编号；
 *   3. **内容可复算**：从库里读回的 payload 重算哈希，必须等于存下的
 *      `payload_hash` —— 这是上链验证的根基；
 *   4. **隐私**：payload 里不出现明文 studentId；缺密钥时拒绝签发。
 *
 * 跑在真实 dev.db 上（与 lecture-cache-spec 同款口径），用探针学生并在末尾
 * 清干净。运行前需 `pnpm db:migrate` 应用 008。
 *
 * 运行：
 *   pnpm test:certificate-service
 */

import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";

import { certificateDb, masteryDb } from "@/lib/db";
import { getDb } from "@/lib/db/sqlite";
import { loadModules } from "@/lib/modules";
import { hashCertificatePayload, sha256Hex } from "@/lib/certificate/payload";
import { verifyCertificateLedger } from "@/lib/certificate/ledger";
import {
  CERTIFICATE_KEY_VERSION_ENV,
  CERTIFICATE_SECRET_ENV,
  CertificateError,
  evaluateEligibility,
  getCertificateByPayloadHash,
  getCertificateByReference,
  getCertificateByUid,
  issueCertificate,
  retryCertificateAnchor,
  revokeCertificate,
} from "@/lib/certificate/service";
import { MASTERY_PASS_SCORE } from "@/lib/scores";

const studentId = `spec-cert-${randomUUID()}`;
const originalSecret = process.env[CERTIFICATE_SECRET_ENV];
const originalKeyVersion = process.env[CERTIFICATE_KEY_VERSION_ENV];
const originalChainMode = process.env.CERTIFICATE_CHAIN;

// 本套测试守的是本地账本口径；显式关掉链，避免外部环境变量把测试带到 RPC。
delete process.env.CERTIFICATE_CHAIN;

test("资格判定：12 讲全达标才可发证", async () => {
  const modules = await loadModules();
  assert.equal(modules.length, 12, "课程应有 12 讲");

  getDb()
    .prepare("INSERT INTO students (id, nickname) VALUES (?, ?)")
    .run(studentId, "证书规格探针");

  const empty = await evaluateEligibility(studentId);
  assert.equal(empty.totalModules, 12);
  assert.equal(empty.passedModules, 0);
  assert.equal(empty.missing.length, 12);
  assert.equal(empty.eligible, false);

  for (const teachingModule of modules) {
    await masteryDb.update(studentId, teachingModule.id, MASTERY_PASS_SCORE);
  }

  const passed = await evaluateEligibility(studentId);
  assert.equal(passed.eligible, true);
  assert.equal(passed.passedModules, 12);
  assert.equal(passed.missing.length, 0);

  // 差一讲也不能发：把最后一讲降一级，缺失列表必须精确指向它。
  await masteryDb.update(studentId, modules[modules.length - 1].id, 2);
  const almost = await evaluateEligibility(studentId);
  assert.equal(almost.eligible, false);
  assert.deepEqual(
    almost.missing.map((module) => module.id),
    [modules[modules.length - 1].id],
  );
  await masteryDb.update(
    studentId,
    modules[modules.length - 1].id,
    MASTERY_PASS_SCORE,
  );
});

test("缺签发密钥：拒绝发证且不落库", async () => {
  delete process.env[CERTIFICATE_SECRET_ENV];

  await assert.rejects(
    () => issueCertificate(studentId),
    (error: unknown) =>
      error instanceof CertificateError && error.code === "CONFIG",
  );
  assert.equal(
    await certificateDb.getByStudent(studentId),
    null,
    "配置错误时不应留下发证记录",
  );
});

test("发证幂等：重复领取返回同一张，payload 可复算哈希", async () => {
  process.env[CERTIFICATE_SECRET_ENV] = "spec-certificate-secret";

  const first = await issueCertificate(studentId);
  assert.equal(first.created, true);
  assert.equal(first.certificate.status, "anchored");
  assert.equal(first.certificate.chainType, "local");
  assert.match(first.certificate.uid, /^AIT-\d{4}-[0-9A-HJKMNP-TV-Z]{8}$/);
  assert.equal(
    first.certificate.chainTxHash,
    null,
    "本地锚定不得写链上交易字段",
  );
  assert.equal(first.certificate.blockNumber, null, "本地锚定不得写链上区块号");
  assert.match(
    first.certificate.ledgerEntryHash ?? "",
    /^[0-9a-f]{64}$/,
    "锚定后应记录本地账本块哈希",
  );
  assert.equal(typeof first.certificate.ledgerHeight, "number");
  assert.match(first.certificate.ledgerRecordedAt ?? "", /Z$/);
  assert.equal(first.certificate.anchorError, null);

  const second = await issueCertificate(studentId);
  assert.equal(second.created, false, "第二次领取不应新建证书");
  assert.equal(second.certificate.uid, first.certificate.uid);
  assert.equal(second.certificate.payloadHash, first.certificate.payloadHash);

  // 重复领取不得重复记账：一张证书在账本里只能有一块。
  const ledgerRows = getDb()
    .prepare(
      "SELECT COUNT(*) AS count FROM certificate_ledger WHERE certificate_uid = ?",
    )
    .get(first.certificate.uid) as { count: number };
  assert.equal(ledgerRows.count, 1, "重复领取不应重复记账");

  const payload = first.certificate.payload;
  assert.ok(payload, "payload 应能解析");
  assert.equal(payload.version, 2, "新证书应使用 schema v2");
  assert.equal(payload.keyVersion, 1, "未配置版本时应默认为 1");
  assert.equal(payload.modules.length, 12, "证书应记录 12 讲");
  assert.deepEqual(
    payload.modules.map((module) => module.mastery),
    Array(12).fill(MASTERY_PASS_SCORE),
  );
  assert.match(payload.studentHash, /^0x[0-9a-f]{64}$/);
  assert.ok(
    !JSON.stringify(payload).includes(studentId),
    "payload 不得出现明文 studentId",
  );

  // 上链验证的根基：库里存下的 canonical JSON 必须能复算出同一个哈希。
  const record = await certificateDb.getByStudent(studentId);
  assert.ok(record);
  assert.equal(record.payloadHash, first.certificate.payloadHash);
  assert.equal(
    hashCertificatePayload(JSON.parse(record.payloadJson)),
    record.payloadHash,
  );
});

test("吊销后可重发：旧记录保留，新证书编号不同", async () => {
  const before = await certificateDb.getByStudent(studentId);
  assert.ok(before);

  const revoked = await revokeCertificate(before.uid, "规格测试吊销");
  assert.equal(revoked.revoked, true);
  assert.equal(revoked.certificate.status, "revoked");
  assert.equal(await certificateDb.getByStudent(studentId), null);

  // 幂等：再次吊销不覆盖首次时间。
  const again = await revokeCertificate(before.uid, "再次吊销");
  assert.equal(again.revoked, false, "已吊销的再次调用应幂等");
  assert.equal(
    again.certificate.revokedAt,
    revoked.certificate.revokedAt,
    "不得覆盖首次吊销时间",
  );

  // 参数与目标校验。
  await assert.rejects(
    () => revokeCertificate(before.uid, "   "),
    (error: unknown) =>
      error instanceof CertificateError && error.code === "INVALID",
  );
  await assert.rejects(
    () => revokeCertificate("AIT-2026-ZZZZZZZZ", "不存在"),
    (error: unknown) =>
      error instanceof CertificateError && error.code === "NOT_FOUND",
  );

  const reissued = await issueCertificate(studentId);
  assert.equal(reissued.created, true);
  assert.notEqual(reissued.certificate.uid, before.uid);

  const history = await certificateDb.listByStudent(studentId);
  assert.equal(history.length, 2, "吊销记录必须保留");
  assert.ok(
    history.some((record) => record.status === "revoked"),
    "历史里应有一条已吊销记录",
  );
});

test("本地账本：链连续，篡改可定位，恢复后重新通过", async () => {
  const before = await verifyCertificateLedger();
  assert.equal(before.ok, true, "正常状态下整条链应校验通过");

  const current = await certificateDb.getByStudent(studentId);
  assert.ok(current);
  assert.equal(current.status, "anchored");
  assert.equal(current.chainType, "local");
  assert.equal(current.chainTxHash, null, "本地锚定不得写链上交易字段");
  assert.equal(current.blockNumber, null, "本地锚定不得写链上区块号");
  assert.match(current.ledgerEntryHash ?? "", /^[0-9a-f]{64}$/);
  assert.equal(typeof current.ledgerHeight, "number");

  const row = getDb()
    .prepare(
      "SELECT recorded_at FROM certificate_ledger WHERE certificate_uid = ?",
    )
    .get(current.uid) as { recorded_at: string } | undefined;
  assert.ok(row, "账本里应有这张证书的块");

  // 篡改块的记账时间：块内容变了，重算哈希必须对不上。
  getDb()
    .prepare(
      "UPDATE certificate_ledger SET recorded_at = ? WHERE certificate_uid = ?",
    )
    .run("1999-01-01T00:00:00Z", current.uid);

  const broken = await verifyCertificateLedger();
  assert.equal(broken.ok, false);
  if (!broken.ok) {
    assert.equal(broken.reason, "ENTRY_HASH_MISMATCH");
    assert.equal(broken.height, current.ledgerHeight);
  }

  // 恢复原值后应重新通过，证明失败确实来自这一次改动。
  getDb()
    .prepare(
      "UPDATE certificate_ledger SET recorded_at = ? WHERE certificate_uid = ?",
    )
    .run(row.recorded_at, current.uid);

  const restored = await verifyCertificateLedger();
  assert.equal(restored.ok, true);
});

test("验证视图：编号与哈希都能查，三重核对通过", async () => {
  const current = await certificateDb.getByStudent(studentId);
  assert.ok(current);

  const view = await getCertificateByUid(current.uid);
  assert.ok(view);
  assert.equal(view.hashMatches, true, "payload 原文应能复算出记录的哈希");
  assert.equal(view.ledgerMatches, true, "账本块应与证书记录一致");
  assert.equal(view.ledger.ok, true, "整条账本链应校验通过");
  assert.equal(view.chain.configured, false, "未配置链时不应尝试链上读取");
  assert.equal(sha256Hex(view.payloadJson), current.payloadHash);
  assert.equal(view.ledgerEntry?.payloadHash, current.payloadHash);

  const byHash = await getCertificateByPayloadHash(current.payloadHash);
  assert.ok(byHash, "按内容哈希应能查到证书");

  // 大小写与空白都不影响哈希查询；不存在的引用返回 null。
  const byReference = await getCertificateByReference(
    ` ${current.payloadHash.toUpperCase()} `,
  );
  assert.ok(byReference);
  assert.equal(byReference.certificate.uid, current.uid);
  assert.equal(await getCertificateByReference("AIT-2026-ZZZZZZZZ"), null);
  assert.equal(await getCertificateByReference("   "), null);
});

test("密钥版本：非法配置拒绝签发，轮换后新证书带新版本号", async () => {
  const current = await certificateDb.getByStudent(studentId);
  assert.ok(current);

  // 非法版本号必须在写库前失败，不能退化成默认 1。
  process.env[CERTIFICATE_KEY_VERSION_ENV] = "abc";
  await revokeCertificate(current.uid, "密钥版本规格测试");
  await assert.rejects(
    () => issueCertificate(studentId),
    (error: unknown) =>
      error instanceof CertificateError && error.code === "CONFIG",
  );

  process.env[CERTIFICATE_KEY_VERSION_ENV] = "2";
  const reissued = await issueCertificate(studentId);
  assert.equal(reissued.created, true);
  assert.equal(
    reissued.certificate.payload?.keyVersion,
    2,
    "payload 应记录轮换后的密钥版本",
  );

  const record = await certificateDb.getByStudent(studentId);
  assert.ok(record);
  assert.equal(
    hashCertificatePayload(JSON.parse(record.payloadJson)),
    record.payloadHash,
  );

  delete process.env[CERTIFICATE_KEY_VERSION_ENV];
});

test("重试锚定：已锚定幂等，非本人拒绝，吊销后不再锚定", async () => {
  const current = await certificateDb.getByStudent(studentId);
  assert.ok(current);

  const idempotent = await retryCertificateAnchor(current.uid, studentId);
  assert.equal(idempotent.anchored, true, "已锚定的重试应直接返回成功");

  await assert.rejects(
    () => retryCertificateAnchor(current.uid, "another-student"),
    (error: unknown) =>
      error instanceof CertificateError && error.code === "FORBIDDEN",
  );
  await assert.rejects(
    () => retryCertificateAnchor("AIT-2026-ZZZZZZZZ", studentId),
    (error: unknown) =>
      error instanceof CertificateError && error.code === "NOT_FOUND",
  );

  await certificateDb.revoke(current.uid, "重试锚定规格测试");
  const revoked = await retryCertificateAnchor(current.uid, studentId);
  assert.equal(revoked.anchored, false);
  assert.equal(revoked.certificate.status, "revoked");
});

test("清理探针数据", async () => {
  const db = getDb();
  db.prepare(
    `DELETE FROM certificate_ledger
     WHERE certificate_uid IN (SELECT uid FROM certificates WHERE student_id = ?)`,
  ).run(studentId);
  db.prepare("DELETE FROM certificates WHERE student_id = ?").run(studentId);
  db.prepare("DELETE FROM mastery WHERE student_id = ?").run(studentId);
  db.prepare("DELETE FROM students WHERE id = ?").run(studentId);

  if (originalSecret === undefined) {
    delete process.env[CERTIFICATE_SECRET_ENV];
  } else {
    process.env[CERTIFICATE_SECRET_ENV] = originalSecret;
  }
  if (originalKeyVersion === undefined) {
    delete process.env[CERTIFICATE_KEY_VERSION_ENV];
  } else {
    process.env[CERTIFICATE_KEY_VERSION_ENV] = originalKeyVersion;
  }
  if (originalChainMode === undefined) {
    delete process.env.CERTIFICATE_CHAIN;
  } else {
    process.env.CERTIFICATE_CHAIN = originalChainMode;
  }

  assert.equal(
    db
      .prepare(
        "SELECT COUNT(*) AS count FROM certificates WHERE student_id = ?",
      )
      .get(studentId)?.count,
    0,
  );
});
