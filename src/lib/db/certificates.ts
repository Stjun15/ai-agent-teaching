/**
 * 通关证书的数据访问
 *
 * 发证记录是链下事实：证书 payload 的正文留在本地，链上只锚定
 * `payload_hash`。所以本表既要能按学生查「当前有效证书」，也要能按
 * `uid` / `payload_hash` 反查——验证页拿到的是哈希，不是学号。
 *
 * 状态只有三态（见 008_certificates.sql 的文件头）：上链失败不单独成态，
 * 写 `anchor_error` 并保持 issued，等重试推进。
 *
 * 所有方法都是 async 的，尽管 node:sqlite 是同步 API —— 见 students.ts 的说明。
 */

import { getDb } from "./sqlite";
import {
  asNullableNumber,
  asNullableString,
  asString,
  newId,
  nowIso,
  type Row,
} from "./helpers";

export type CertificateStatus = "issued" | "anchored" | "revoked";

/** 当前支持本地账本与 EVM 测试网；接入 FISCO BCOS 后增加 'fisco-bcos'。 */
export type CertificateChainType = "local" | "evm" | "fisco-bcos";

export interface CertificateRecord {
  id: string;
  uid: string;
  studentId: string;
  /** HMAC-SHA256(密钥, studentId)，`0x` + 64 位十六进制。 */
  studentHash: string;
  /** canonical JSON 原文（与 payload_hash 一一对应）。 */
  payloadJson: string;
  /** sha256(canonical JSON)，64 位小写十六进制。 */
  payloadHash: string;
  status: CertificateStatus;
  chainType: CertificateChainType;
  chainTxHash: string | null;
  blockNumber: number | null;
  anchoredAt: string | null;
  /** 本地账本块哈希；未锚定为 null。与链上字段分开，互不覆盖。 */
  ledgerEntryHash: string | null;
  /** 本地账本高度；未锚定为 null。 */
  ledgerHeight: number | null;
  /** 本地账本记账时间；未锚定为 null。 */
  ledgerRecordedAt: string | null;
  anchorError: string | null;
  revokedAt: string | null;
  revokeReason: string | null;
  issuedAt: string;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCertificateInput {
  id?: string;
  uid: string;
  studentId: string;
  studentHash: string;
  payloadJson: string;
  payloadHash: string;
  issuedAt: string;
  chainType?: CertificateChainType;
}

/** 本地账本锚定的结果。链上字段（chain_*）不在这里写。 */
export interface LocalAnchorInput {
  entryHash: string;
  height: number;
  recordedAt: string;
}

/** 链上锚定成功：同时写入本地账本与链上交易两组字段。 */
export interface OnChainAnchorInput {
  ledger: LocalAnchorInput;
  chainType: CertificateChainType;
  txHash: string;
  blockNumber: number;
  anchoredAt: string;
}

function mapCertificate(row: Row): CertificateRecord {
  return {
    id: asString(row.id),
    uid: asString(row.uid),
    studentId: asString(row.student_id),
    studentHash: asString(row.student_hash),
    payloadJson: asString(row.payload_json),
    payloadHash: asString(row.payload_hash),
    status: asString(row.status) as CertificateStatus,
    chainType: asString(row.chain_type) as CertificateChainType,
    chainTxHash: asNullableString(row.chain_tx_hash),
    blockNumber: asNullableNumber(row.block_number),
    anchoredAt: asNullableString(row.anchored_at),
    ledgerEntryHash: asNullableString(row.ledger_entry_hash),
    ledgerHeight: asNullableNumber(row.ledger_height),
    ledgerRecordedAt: asNullableString(row.ledger_recorded_at),
    anchorError: asNullableString(row.anchor_error),
    revokedAt: asNullableString(row.revoked_at),
    revokeReason: asNullableString(row.revoke_reason),
    issuedAt: asString(row.issued_at),
    createdAt: asString(row.created_at),
    updatedAt: asString(row.updated_at),
  };
}

export const certificateDb = {
  /** 取某学生当前有效（未吊销）的证书；没有返回 null。 */
  async getByStudent(studentId: string): Promise<CertificateRecord | null> {
    const row = getDb()
      .prepare(
        `SELECT * FROM certificates
         WHERE student_id = ? AND revoked_at IS NULL
         ORDER BY issued_at DESC, rowid DESC
         LIMIT 1`,
      )
      .get(studentId);
    return row ? mapCertificate(row as Row) : null;
  },

  /** 按证书编号取（含已吊销）；不存在返回 null。 */
  async getByUid(uid: string): Promise<CertificateRecord | null> {
    const row = getDb()
      .prepare("SELECT * FROM certificates WHERE uid = ? LIMIT 1")
      .get(uid);
    return row ? mapCertificate(row as Row) : null;
  },

  /** 按 payload 哈希取（验证页用）；不存在返回 null。 */
  async getByPayloadHash(
    payloadHash: string,
  ): Promise<CertificateRecord | null> {
    const row = getDb()
      .prepare("SELECT * FROM certificates WHERE payload_hash = ? LIMIT 1")
      .get(payloadHash);
    return row ? mapCertificate(row as Row) : null;
  },

  /** 某学生的全部发证记录（含已吊销），按签发时间倒序。 */
  async listByStudent(studentId: string): Promise<CertificateRecord[]> {
    const rows = getDb()
      .prepare(
        `SELECT * FROM certificates
         WHERE student_id = ?
         ORDER BY issued_at DESC, rowid DESC`,
      )
      .all(studentId);
    return (rows as Row[]).map(mapCertificate);
  },

  /**
   * 写入发证记录。
   *
   * 不在这里做「是否已有有效证书」的检查：并发窗口只能靠数据库的部分唯一
   * 索引关掉（见迁移文件头），由 service 捕获约束冲突后回读。
   */
  async create(input: CreateCertificateInput): Promise<CertificateRecord> {
    const now = nowIso();
    getDb()
      .prepare(
        `INSERT INTO certificates (
           id, uid, student_id, student_hash, payload_json, payload_hash,
           status, chain_type, issued_at, created_at, updated_at
         ) VALUES (?, ?, ?, ?, ?, ?, 'issued', ?, ?, ?, ?)`,
      )
      .run(
        input.id ?? newId(),
        input.uid,
        input.studentId,
        input.studentHash,
        input.payloadJson,
        input.payloadHash,
        input.chainType ?? "local",
        input.issuedAt,
        now,
        now,
      );

    const created = await this.getByUid(input.uid);
    if (!created) {
      throw new Error(`证书写入后读不回：${input.uid}`);
    }
    return created;
  },

  /**
   * 标记本地账本锚定成功。
   *
   * 双记录口径：本地值只写 `ledger_*`，并把 `chain_*` 显式清空 ——
   * `chain_type = 'local'` 时链上字段必须为空，接入 FISCO 后由另一条
   * 写入路径填 `chain_*`，两边不互相覆盖。
   */
  async markLocallyAnchored(
    uid: string,
    input: LocalAnchorInput,
  ): Promise<CertificateRecord | null> {
    getDb()
      .prepare(
        `UPDATE certificates
         SET status = 'anchored',
             chain_type = 'local',
             ledger_entry_hash = ?,
             ledger_height = ?,
             ledger_recorded_at = ?,
             chain_tx_hash = NULL,
             block_number = NULL,
             anchored_at = NULL,
             anchor_error = NULL,
             updated_at = ?
         WHERE uid = ? AND status != 'revoked'`,
      )
      .run(input.entryHash, input.height, input.recordedAt, nowIso(), uid);
    return this.getByUid(uid);
  },

  /**
   * 标记链上锚定成功：本地账本与链上交易两组字段同时落库。
   *
   * `status='anchored'` 表示已锚定到当前配置的目标链；`chain_type` 记录
   * 实际目标，便于验证页区分「本地账本」与「测试网交易」。
   */
  async markOnChainAnchored(
    uid: string,
    input: OnChainAnchorInput,
  ): Promise<CertificateRecord | null> {
    getDb()
      .prepare(
        `UPDATE certificates
         SET status = 'anchored',
             chain_type = ?,
             ledger_entry_hash = ?,
             ledger_height = ?,
             ledger_recorded_at = ?,
             chain_tx_hash = ?,
             block_number = ?,
             anchored_at = ?,
             anchor_error = NULL,
             updated_at = ?
         WHERE uid = ? AND status != 'revoked'`,
      )
      .run(
        input.chainType,
        input.ledger.entryHash,
        input.ledger.height,
        input.ledger.recordedAt,
        input.txHash,
        input.blockNumber,
        input.anchoredAt,
        nowIso(),
        uid,
      );
    return this.getByUid(uid);
  },

  /** 记录一次上链失败。状态保持 issued，可重试。 */
  async recordAnchorError(uid: string, message: string): Promise<void> {
    getDb()
      .prepare(
        `UPDATE certificates
         SET anchor_error = ?, updated_at = ?
         WHERE uid = ? AND status != 'revoked'`,
      )
      .run(message, nowIso(), uid);
  },

  /** 吊销证书。已吊销的再次调用不覆盖原吊销时间。 */
  async revoke(uid: string, reason: string): Promise<CertificateRecord | null> {
    const now = nowIso();
    getDb()
      .prepare(
        `UPDATE certificates
         SET status = 'revoked',
             revoked_at = ?,
             revoke_reason = ?,
             updated_at = ?
         WHERE uid = ? AND status != 'revoked'`,
      )
      .run(now, reason, now, uid);
    return this.getByUid(uid);
  },
};
