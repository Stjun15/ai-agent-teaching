/**
 * 本地证书哈希链（未接入 FISCO BCOS）
 *
 * 用途只有一个：在真链接入之前，把「锚定一张证书」与「验证整条链」的
 * 行为先跑通 —— 接口形状、三态流转、断裂定位都与将来换链时一致。
 *
 * 块哈希口径
 * ----------
 * entry_hash = sha256(canonical({
 *   height, prevHash, certificateUid, payloadHash, recordedAt
 * }))
 *
 * 高度与前哈希让块与块串起来；证书编号与 payload 哈希把块绑定到具体证书；
 * 记账时间纳入哈希后，改时间同样会被检出。时间统一 UTC 秒级，避免毫秒噪音。
 *
 * 追加的原子性
 * ------------
 * 「读链头 → 算哈希 → 插入」在同一进程的同步调用里完成，中间没有 await，
 * 单线程下不会被别的请求插入。跨进程部署后需要换成数据库事务或链上交易，
 * 这一点在注释里标明，不假装已经解决。
 */

import { getDb } from "@/lib/db/sqlite";
import { asNumber, asString, type Row } from "@/lib/db/helpers";

import { canonicalize, normalizeIssuedAt, sha256Hex } from "./payload";

/** 首块的前哈希：64 个 0。 */
export const LEDGER_GENESIS_HASH = "0".repeat(64);

export interface LedgerEntry {
  height: number;
  prevHash: string;
  entryHash: string;
  certificateUid: string;
  payloadHash: string;
  recordedAt: string;
}

export interface AppendAnchorInput {
  certificateUid: string;
  payloadHash: string;
  /** 仅测试注入用；正常运行取当前时间。 */
  recordedAt?: string;
}

export type LedgerBreakReason =
  "HEIGHT_GAP" | "PREV_HASH_MISMATCH" | "ENTRY_HASH_MISMATCH";

export type LedgerVerification =
  | { ok: true; height: number; headHash: string }
  | {
      ok: false;
      reason: LedgerBreakReason;
      height: number;
      message: string;
    };

function mapEntry(row: Row): LedgerEntry {
  return {
    height: asNumber(row.height),
    prevHash: asString(row.prev_hash),
    entryHash: asString(row.entry_hash),
    certificateUid: asString(row.certificate_uid),
    payloadHash: asString(row.payload_hash),
    recordedAt: asString(row.recorded_at),
  };
}

/** 计算一块的哈希。纯函数：验证时用它重算，不依赖数据库。 */
export function hashLedgerEntry(input: {
  height: number;
  prevHash: string;
  certificateUid: string;
  payloadHash: string;
  recordedAt: string;
}): string {
  return sha256Hex(
    canonicalize({
      height: input.height,
      prevHash: input.prevHash,
      certificateUid: input.certificateUid,
      payloadHash: input.payloadHash,
      recordedAt: input.recordedAt,
    }),
  );
}

/**
 * 追加一块。同一证书已锚定时幂等返回已有块（重试安全）。
 */
export async function appendCertificateAnchor(
  input: AppendAnchorInput,
): Promise<LedgerEntry> {
  const db = getDb();

  const existing = db
    .prepare(
      "SELECT * FROM certificate_ledger WHERE certificate_uid = ? LIMIT 1",
    )
    .get(input.certificateUid);
  if (existing) return mapEntry(existing as Row);

  const head = db
    .prepare("SELECT * FROM certificate_ledger ORDER BY height DESC LIMIT 1")
    .get() as Row | undefined;

  const height = head ? asNumber(head.height) + 1 : 0;
  const prevHash = head ? asString(head.entry_hash) : LEDGER_GENESIS_HASH;
  const recordedAt = normalizeIssuedAt(input.recordedAt ?? new Date());
  const entryHash = hashLedgerEntry({
    height,
    prevHash,
    certificateUid: input.certificateUid,
    payloadHash: input.payloadHash,
    recordedAt,
  });

  db.prepare(
    `INSERT INTO certificate_ledger (
       height, prev_hash, entry_hash, certificate_uid, payload_hash, recorded_at
     ) VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(
    height,
    prevHash,
    entryHash,
    input.certificateUid,
    input.payloadHash,
    recordedAt,
  );

  return {
    height,
    prevHash,
    entryHash,
    certificateUid: input.certificateUid,
    payloadHash: input.payloadHash,
    recordedAt,
  };
}

/**
 * 按证书编号取账本块；未锚定返回 null。
 *
 * 验证页用它做交叉核对：证书表里记的高度与块哈希，必须和账本里真实的
 * 那一块一致，而不是各说各话。
 */
export async function findLedgerEntry(
  certificateUid: string,
): Promise<LedgerEntry | null> {
  const row = getDb()
    .prepare(
      "SELECT * FROM certificate_ledger WHERE certificate_uid = ? LIMIT 1",
    )
    .get(certificateUid);
  return row ? mapEntry(row as Row) : null;
}

/**
 * 从头重算整条链，返回第一处断裂。
 *
 * 三种断裂分别对应三种事故：高度不连续（行被删/插）、前哈希对不上（块被换）、
 * 本块哈希对不上（块内容被改）。分开报是为了让人能定位，而不是只说「链坏了」。
 */
export async function verifyCertificateLedger(): Promise<LedgerVerification> {
  const rows = getDb()
    .prepare("SELECT * FROM certificate_ledger ORDER BY height ASC")
    .all() as Row[];

  let expectedHeight = 0;
  let prevHash = LEDGER_GENESIS_HASH;

  for (const row of rows) {
    const entry = mapEntry(row);

    if (entry.height !== expectedHeight) {
      return {
        ok: false,
        reason: "HEIGHT_GAP",
        height: entry.height,
        message: `高度不连续：期望 ${expectedHeight}，实际 ${entry.height}`,
      };
    }
    if (entry.prevHash !== prevHash) {
      return {
        ok: false,
        reason: "PREV_HASH_MISMATCH",
        height: entry.height,
        message: `高度 ${entry.height} 的前哈希与上一块不一致`,
      };
    }

    const recomputed = hashLedgerEntry(entry);
    if (recomputed !== entry.entryHash) {
      return {
        ok: false,
        reason: "ENTRY_HASH_MISMATCH",
        height: entry.height,
        message: `高度 ${entry.height} 的内容与记录哈希不一致（可能被篡改）`,
      };
    }

    prevHash = entry.entryHash;
    expectedHeight += 1;
  }

  return { ok: true, height: rows.length, headHash: prevHash };
}
