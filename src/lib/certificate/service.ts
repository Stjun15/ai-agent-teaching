/**
 * 证书业务层：资格判定 + 幂等发证
 *
 * 为什么单独一层
 * -------------
 * 资格判定的数据源有两份：课程顺序来自 `loadModules()`（wiki 概念页），
 * 掌握度来自 `masteryDb`。把这两份拼在一起、再换算成证书 payload 的逻辑
 * 如果写进路由，将来做定时补发 / 后台重试 / 批量审计时只能复制一遍。
 * 路由只做鉴权与 HTTP 语义，业务口径留在这里。
 *
 * 幂等的两层
 * ----------
 *   1. 先查：已有有效证书直接返回，生成新编号意味着链上多一条不可删改的记录；
 *   2. 唯一约束兜底：`UNIQUE(student_id) WHERE revoked_at IS NULL` 关掉
 *      「先查后写」之间的竞态窗口，冲突时回读已有记录返回 200。
 *
 * 密钥只从环境变量读，缺失时报配置错误，**不落库、不进日志、不回显**。
 */

import { certificateDb, masteryDb } from "@/lib/db";
import type {
  CertificateRecord,
  CertificateStatus,
} from "@/lib/db/certificates";
import { loadModules } from "@/lib/modules";
import { MASTERY_PASS_SCORE } from "@/lib/scores";

import {
  appendCertificateAnchor,
  findLedgerEntry,
  verifyCertificateLedger,
} from "./ledger";
import type { LedgerEntry, LedgerVerification } from "./ledger";
import {
  ChainConfigError,
  describeChainError,
  explorerTxUrl,
  issueOnChain,
  readEvmChainConfig,
  readOnChainCertificate,
  revokeOnChain,
  type EvmChainConfig,
  type OnChainCertificate,
} from "./chain";
import {
  buildCertificatePayload,
  canonicalize,
  checkCertificateEligibility,
  generateCertificateUid,
  hashCertificatePayload,
  normalizeIssuedAt,
  sha256Hex,
  type CertificatePayload,
} from "./payload";

/** 学生标识 HMAC 密钥的环境变量名。只在这里读一次。 */
export const CERTIFICATE_SECRET_ENV = "CERTIFICATE_HMAC_SECRET";

/**
 * HMAC 密钥版本的环境变量名。
 *
 * 未配置时按 1 处理 —— 首次部署没有版本概念，默认值让老环境无需改配置。
 * 密钥轮换时递增此值，证书 payload 里会记下当时用的是哪一版。
 */
export const CERTIFICATE_KEY_VERSION_ENV = "CERTIFICATE_HMAC_KEY_VERSION";

export type CertificateErrorCode =
  "CONFIG" | "INELIGIBLE" | "INVALID" | "NOT_FOUND" | "FORBIDDEN" | "CHAIN";

/** 业务错误：路由据此映射 HTTP 状态，不把内部细节拼进响应。 */
export class CertificateError extends Error {
  readonly code: CertificateErrorCode;

  constructor(code: CertificateErrorCode, message: string) {
    super(message);
    this.name = "CertificateError";
    this.code = code;
  }
}

/** 单讲在资格判定里的展示状态（比 payload 多了名称与讲次，供界面用）。 */
export interface CertificateModuleStatus {
  id: string;
  name: string;
  /** 相对教学顺序，从 1 开始。 */
  order: number;
  /** 0~5，与 `mastery.score` 同量纲；无记录按 0。 */
  mastery: number;
  passed: boolean;
}

export interface CertificateEligibility {
  eligible: boolean;
  requiredMastery: number;
  totalModules: number;
  passedModules: number;
  /** 未达标的讲次（按课程顺序）。 */
  missing: CertificateModuleStatus[];
  /** 全部 12 讲的状态，便于证书页直接渲染。 */
  modules: CertificateModuleStatus[];
}

/** 返回给前端的证书视图：数据库记录 + 解析好的 payload。 */
export interface CertificateSummary {
  uid: string;
  payloadHash: string;
  status: CertificateStatus;
  chainType: string;
  chainTxHash: string | null;
  blockNumber: number | null;
  anchoredAt: string | null;
  /** 本地账本块哈希；未锚定为 null。与链上 `chainTxHash` 分开存。 */
  ledgerEntryHash: string | null;
  /** 本地账本高度；未锚定为 null。 */
  ledgerHeight: number | null;
  /** 本地账本记账时间；未锚定为 null。 */
  ledgerRecordedAt: string | null;
  /** 最近一次锚定失败的原因；成功时为 null。 */
  anchorError: string | null;
  issuedAt: string;
  revokedAt: string | null;
  /** payload_json 解析结果；损坏时为 null（不抛错，验证页需能显示异常）。 */
  payload: CertificatePayload | null;
}

export interface CertificateOverview {
  eligibility: CertificateEligibility;
  certificate: CertificateSummary | null;
}

function parsePayload(payloadJson: string): CertificatePayload | null {
  try {
    const parsed: unknown = JSON.parse(payloadJson);
    return parsed !== null && typeof parsed === "object"
      ? (parsed as CertificatePayload)
      : null;
  } catch {
    return null;
  }
}

function toSummary(record: CertificateRecord): CertificateSummary {
  return {
    uid: record.uid,
    payloadHash: record.payloadHash,
    status: record.status,
    chainType: record.chainType,
    chainTxHash: record.chainTxHash,
    blockNumber: record.blockNumber,
    anchoredAt: record.anchoredAt,
    ledgerEntryHash: record.ledgerEntryHash,
    ledgerHeight: record.ledgerHeight,
    ledgerRecordedAt: record.ledgerRecordedAt,
    anchorError: record.anchorError,
    issuedAt: record.issuedAt,
    revokedAt: record.revokedAt,
    payload: parsePayload(record.payloadJson),
  };
}

/** 读签发密钥；缺失时抛配置错误，绝不把值写进错误消息。 */
function readSecret(): string {
  const secret = process.env[CERTIFICATE_SECRET_ENV]?.trim() ?? "";
  if (secret === "") {
    throw new CertificateError(
      "CONFIG",
      `服务端未配置 ${CERTIFICATE_SECRET_ENV}，无法生成学生标识，证书未签发。`,
    );
  }
  return secret;
}

/**
 * 读密钥版本；未配置按 1，配置了就必须是正整数。
 *
 * 不静默把非法值当成 1：版本号参与证书哈希，猜错会让「密钥轮换后的
 * 新证书」看起来用了旧密钥，排查成本远高于启动即报错。
 */
function readKeyVersion(): number {
  const raw = process.env[CERTIFICATE_KEY_VERSION_ENV]?.trim() ?? "";
  if (raw === "") return 1;
  if (!/^\d+$/.test(raw)) {
    throw new CertificateError(
      "CONFIG",
      `${CERTIFICATE_KEY_VERSION_ENV} 必须是从 1 开始的整数。`,
    );
  }
  const version = Number(raw);
  if (!Number.isSafeInteger(version) || version < 1) {
    throw new CertificateError(
      "CONFIG",
      `${CERTIFICATE_KEY_VERSION_ENV} 必须是从 1 开始的整数。`,
    );
  }
  return version;
}

/**
 * 资格判定：12 讲掌握度是否全部达到通过线。
 *
 * 顺序直接取 `loadModules()`（wiki 依赖图拓扑排序），不硬编码 id 列表 ——
 * 课程顺序改了，证书的哈希口径必须跟着改，而不是悄悄漂移。
 */
export async function evaluateEligibility(
  studentId: string,
): Promise<CertificateEligibility> {
  const [modules, mastery] = await Promise.all([
    loadModules(),
    masteryDb.get(studentId),
  ]);

  const scoreById = new Map(
    mastery.map((record) => [record.conceptId, record.score]),
  );

  const statuses: CertificateModuleStatus[] = modules.map((module, index) => {
    const score = scoreById.get(module.id) ?? 0;
    return {
      id: module.id,
      name: module.name,
      order: index + 1,
      mastery: score,
      passed: score >= MASTERY_PASS_SCORE,
    };
  });

  const { eligible, missing } = checkCertificateEligibility(
    statuses.map(({ id, mastery: score }) => ({ id, mastery: score })),
  );
  const missingIds = new Set(missing.map((entry) => entry.id));

  return {
    eligible,
    requiredMastery: MASTERY_PASS_SCORE,
    totalModules: statuses.length,
    passedModules: statuses.length - missing.length,
    missing: statuses.filter((status) => missingIds.has(status.id)),
    modules: statuses,
  };
}

/** 把链配置错误映射成业务错误；其余异常原样抛出。 */
function readChainConfigOrThrow(): EvmChainConfig | null {
  try {
    return readEvmChainConfig();
  } catch (error) {
    if (error instanceof ChainConfigError) {
      throw new CertificateError("CONFIG", error.message);
    }
    throw error;
  }
}

/** 从已落库的 payload 里取上链需要的元数据。 */
function readPayloadMeta(record: CertificateRecord): {
  keyVersion: number;
  issuedAt: string;
} {
  const payload = parsePayload(record.payloadJson);
  if (
    payload === null ||
    typeof payload.keyVersion !== "number" ||
    !Number.isInteger(payload.keyVersion)
  ) {
    throw new Error("证书 payload 缺少合法 keyVersion，无法上链。");
  }
  return { keyVersion: payload.keyVersion, issuedAt: payload.issuedAt };
}

/**
 * 把刚签发的证书追加到本地哈希链，并（若配置了链）锚定到链上。
 *
 * 顺序是刻意的：**先本地、后链上**。本地账本块是平台自己的审计记录，
 * 即使链上失败也要留下；链上成功后再把两组字段合并写回。
 *
 * 锚定失败**不回滚发证**：证书已经落库是事实，失败只是过程。写
 * `anchor_error` 并保持 issued，后续可由重试推进 —— 这比「整笔失败」
 * 更接近真实链上的语义（交易失败不影响业务记录，只是没上链）。
 */
async function anchorCertificate(
  record: CertificateRecord,
  chainConfig: EvmChainConfig | null,
): Promise<CertificateRecord> {
  try {
    const entry = await appendCertificateAnchor({
      certificateUid: record.uid,
      payloadHash: record.payloadHash,
    });
    const ledger = {
      entryHash: entry.entryHash,
      height: entry.height,
      recordedAt: entry.recordedAt,
    };

    if (chainConfig === null) {
      const updated = await certificateDb.markLocallyAnchored(
        record.uid,
        ledger,
      );
      return updated ?? record;
    }

    const meta = readPayloadMeta(record);
    const receipt = await issueOnChain(chainConfig, {
      certUid: record.uid,
      payloadHash: record.payloadHash,
      keyVersion: meta.keyVersion,
      issuedAt: meta.issuedAt,
    });
    const updated = await certificateDb.markOnChainAnchored(record.uid, {
      ledger,
      chainType: "evm",
      txHash: receipt.txHash,
      blockNumber: receipt.blockNumber,
      anchoredAt: receipt.anchoredAt,
    });
    return updated ?? record;
  } catch (error) {
    await certificateDb.recordAnchorError(
      record.uid,
      error instanceof Error ? error.message : String(error),
    );
    return (await certificateDb.getByUid(record.uid)) ?? record;
  }
}

/**
 * 发证（幂等）。
 *
 * 已有有效证书 → 原样返回 `created: false`；未达标 → `INELIGIBLE`；
 * 缺密钥 → `CONFIG`。并发插入由部分唯一索引兜底，冲突后回读。
 */
export async function issueCertificate(
  studentId: string,
): Promise<{ certificate: CertificateSummary; created: boolean }> {
  const existing = await certificateDb.getByStudent(studentId);
  if (existing) {
    return { certificate: toSummary(existing), created: false };
  }

  const eligibility = await evaluateEligibility(studentId);
  if (!eligibility.eligible) {
    const detail = eligibility.missing
      .map(
        (module) =>
          `第 ${module.order} 讲「${module.name}」当前 ${module.mastery} 分（门槛 ${MASTERY_PASS_SCORE} 分）`,
      )
      .join("；");
    throw new CertificateError(
      "INELIGIBLE",
      `还有 ${eligibility.missing.length} 讲未达到掌握度 ${MASTERY_PASS_SCORE}，暂不能发证：${detail}`,
    );
  }

  const secret = readSecret();
  const keyVersion = readKeyVersion();
  // 链配置在写库前校验：配置错了就整笔失败，不留下「看起来发了证、其实没上链」的记录。
  const chainConfig = readChainConfigOrThrow();
  const issuedAt = normalizeIssuedAt(new Date());
  const payload = buildCertificatePayload({
    certUid: generateCertificateUid({ now: new Date(issuedAt) }),
    studentId,
    studentHashSecret: secret,
    keyVersion,
    modules: eligibility.modules.map(({ id, mastery }) => ({ id, mastery })),
    issuedAt,
  });
  // 存 canonical JSON 而不是 JSON.stringify(payload)：读回时字节可直接重算哈希。
  const payloadJson = canonicalize(payload);
  const payloadHash = hashCertificatePayload(payload);

  try {
    const record = await certificateDb.create({
      uid: payload.certUid,
      studentId,
      studentHash: payload.studentHash,
      payloadJson,
      payloadHash,
      issuedAt,
      chainType: "local",
    });
    const anchored = await anchorCertificate(record, chainConfig);
    return { certificate: toSummary(anchored), created: true };
  } catch (error) {
    // 并发窗口：另一个请求已经发了证，唯一约束拦下了这次插入。回读即可。
    const raced = await certificateDb.getByStudent(studentId);
    if (raced) {
      return { certificate: toSummary(raced), created: false };
    }
    throw error;
  }
}

/** 手动重试锚定的结果。 */
export interface AnchorRetryResult {
  certificate: CertificateSummary;
  anchored: boolean;
}

/**
 * 重试锚定（发证时锚定失败的恢复路径）。
 *
 * 只有证书归属人本人能重试；已吊销的不再锚定，未锚定的重新追加账本块。
 * 追加与标记都幂等：同一张证书不会在账本里出现第二块。
 */
export async function retryCertificateAnchor(
  uid: string,
  studentId: string,
): Promise<AnchorRetryResult> {
  const record = await certificateDb.getByUid(uid);
  if (!record) {
    throw new CertificateError("NOT_FOUND", "证书不存在。");
  }
  if (record.studentId !== studentId) {
    throw new CertificateError("FORBIDDEN", "只能为自己的证书重试锚定。");
  }
  if (record.status === "revoked") {
    return { certificate: toSummary(record), anchored: false };
  }
  if (record.status === "anchored") {
    return { certificate: toSummary(record), anchored: true };
  }

  const chainConfig = readChainConfigOrThrow();
  const updated = await anchorCertificate(record, chainConfig);
  return {
    certificate: toSummary(updated),
    anchored: updated.status === "anchored",
  };
}

/** 吊销结果；`revoked: false` 表示此前已吊销（幂等）。 */
export interface RevokeCertificateResult {
  certificate: CertificateSummary;
  revoked: boolean;
  /** 本次链上吊销交易；链未配置或此前已上链吊销时为 null。 */
  chainRevokeTxHash: string | null;
}

/**
 * 吊销证书（管理员路径）。
 *
 * 为什么不做成 HTTP 接口
 * --------------------
 * 吊销是单向、不可撤销、且能直接影响他人凭证的操作。当前没有后台与管理员
 * 角色体系，暴露一个 HTTP 端点等于把「谁能吊销」交给网络边界；本轮先用
 * 受控 CLI（`pnpm certificate:revoke`）收口，等后台权限模型落地后再考虑接口化。
 *
 * 幂等：已吊销的再次调用返回原记录与 `revoked: false`，不覆盖首次吊销时间。
 * 吊销只改本地状态，不删记录、不动账本 —— 历史必须可审计。
 */
export async function revokeCertificate(
  uid: string,
  reason: string,
): Promise<RevokeCertificateResult> {
  const trimmed = reason.trim();
  if (trimmed === "") {
    throw new CertificateError("INVALID", "吊销原因不能为空。");
  }

  const record = await certificateDb.getByUid(uid);
  if (!record) {
    throw new CertificateError("NOT_FOUND", "证书不存在。");
  }

  const chainConfig = readChainConfigOrThrow();

  // 已吊销时仍尝试一次链上吊销：首次链上失败后，重跑 CLI 就是重试路径。
  if (record.status === "revoked") {
    const chainRevokeTxHash =
      chainConfig === null
        ? null
        : await revokeOnChainOrThrow(chainConfig, uid, trimmed);
    return {
      certificate: toSummary(record),
      revoked: false,
      chainRevokeTxHash,
    };
  }

  const updated = await certificateDb.revoke(uid, trimmed);
  if (!updated) {
    throw new CertificateError("NOT_FOUND", "证书不存在。");
  }

  const chainRevokeTxHash =
    chainConfig === null
      ? null
      : await revokeOnChainOrThrow(chainConfig, uid, trimmed);

  return {
    certificate: toSummary(updated),
    revoked: true,
    chainRevokeTxHash,
  };
}

/** 链上吊销失败时保留本地吊销结果，并给出可重试的明确错误。 */
async function revokeOnChainOrThrow(
  config: EvmChainConfig,
  uid: string,
  reason: string,
): Promise<string | null> {
  try {
    const result = await revokeOnChain(config, uid, reason);
    return result.txHash;
  } catch (error) {
    throw new CertificateError(
      "CHAIN",
      `证书已在本地吊销，但链上吊销失败：${
        error instanceof Error ? error.message : String(error)
      }。可重新执行吊销命令重试。`,
    );
  }
}

/** 证书页一次拿全：资格进度 + 当前有效证书。 */
export async function getCertificateOverview(
  studentId: string,
): Promise<CertificateOverview> {
  const [eligibility, record] = await Promise.all([
    evaluateEligibility(studentId),
    certificateDb.getByStudent(studentId),
  ]);
  return {
    eligibility,
    certificate: record ? toSummary(record) : null,
  };
}

/**
 * 公开视图（证书页 / 验证页用）。
 *
 * 只呈现可以公开的内容：payload 原文、内容哈希是否自洽、账本块是否与
 * 证书记录一致、整条链是否连续。不含 `studentId` —— 证书编号本身是
 * 40 bit 随机值，拿到链接只能看到「这张证书」，看不到是谁。
 */
/** 链上核对结果。未配置链时 configured=false，其余字段为 null。 */
export interface ChainVerification {
  configured: boolean;
  /** 该证书链上交易在区块浏览器的链接；没有交易时为 null。 */
  explorerUrl: string | null;
  /** 链上读到的记录；未找到为 null。 */
  onChain: OnChainCertificate | null;
  /** 链上内容与本地 payload、状态是否一致。 */
  matches: boolean;
  /**
   * 链上读取失败的**可读**说明；成功为 null。
   *
   * 这里刻意不放原始错误文本：viem 的 message 含 RPC 地址、完整请求体与依赖
   * 版本，核验页是公开页，原样渲染既泄露内部拓扑又会在窄容器里横向溢出。
   * 原始错误只在服务端日志里（见 `buildChainVerification` 的 console.error）。
   */
  error: string | null;
  /** 与 `error` 对应的稳定错误码；成功为 null。 */
  errorCode: string | null;
}

export interface PublicCertificateView {
  certificate: CertificateSummary;
  /** 数据库中存下的 canonical JSON 原文，供第三方独立复算 sha256。 */
  payloadJson: string;
  /** sha256(payloadJson) 是否等于证书记录的 payloadHash。 */
  hashMatches: boolean;
  /** 账本中对应这块；未锚定为 null。 */
  ledgerEntry: LedgerEntry | null;
  /** 账本块的哈希与载荷哈希是否与证书记录一致。 */
  ledgerMatches: boolean;
  ledger: LedgerVerification;
  /** 链上证据（配置了 EVM 测试网时才有内容）。 */
  chain: ChainVerification;
}

async function buildChainVerification(
  record: CertificateRecord,
): Promise<ChainVerification> {
  let config: EvmChainConfig | null;
  try {
    config = readEvmChainConfig();
  } catch (error) {
    const info = describeChainError(error);
    return {
      configured: true,
      explorerUrl: null,
      onChain: null,
      matches: false,
      error: info.message,
      errorCode: info.code,
    };
  }
  if (config === null) {
    return {
      configured: false,
      explorerUrl: null,
      onChain: null,
      matches: false,
      error: null,
      errorCode: null,
    };
  }

  try {
    const onChain = await readOnChainCertificate(config, record.uid);
    const payload = parsePayload(record.payloadJson);
    const matches =
      onChain !== null &&
      payload !== null &&
      onChain.payloadHash === `0x${record.payloadHash.toLowerCase()}` &&
      onChain.keyVersion === payload.keyVersion &&
      onChain.issuedAt === payload.issuedAt &&
      onChain.revoked === (record.status === "revoked");

    return {
      configured: true,
      explorerUrl: record.chainTxHash
        ? explorerTxUrl(config, record.chainTxHash)
        : null,
      onChain,
      matches,
      error: null,
      errorCode: null,
    };
  } catch (error) {
    // 原始错误只进服务端日志；页面拿可读文案 + 错误码。
    console.error("[certificate] 链上核对读取失败：", error);
    const info = describeChainError(error);
    return {
      configured: true,
      explorerUrl: null,
      onChain: null,
      matches: false,
      error: info.message,
      errorCode: info.code,
    };
  }
}

async function buildPublicView(
  record: CertificateRecord,
): Promise<PublicCertificateView> {
  const [ledger, ledgerEntry, chain] = await Promise.all([
    verifyCertificateLedger(),
    findLedgerEntry(record.uid),
    buildChainVerification(record),
  ]);

  return {
    certificate: toSummary(record),
    payloadJson: record.payloadJson,
    hashMatches: sha256Hex(record.payloadJson) === record.payloadHash,
    ledgerEntry,
    ledgerMatches:
      ledgerEntry !== null &&
      ledgerEntry.payloadHash === record.payloadHash &&
      ledgerEntry.entryHash === record.ledgerEntryHash,
    ledger,
    chain,
  };
}

/** 按证书编号取公开视图。 */
export async function getCertificateByUid(
  uid: string,
): Promise<PublicCertificateView | null> {
  const record = await certificateDb.getByUid(uid);
  if (!record) return null;
  return buildPublicView(record);
}

/** 按 payload 哈希取公开视图（验证页贴哈希也能查）。 */
export async function getCertificateByPayloadHash(
  payloadHash: string,
): Promise<PublicCertificateView | null> {
  const record = await certificateDb.getByPayloadHash(payloadHash);
  if (!record) return null;
  return buildPublicView(record);
}

/** 验证页入口：先按编号查，再按内容哈希查。 */
export async function getCertificateByReference(
  reference: string,
): Promise<PublicCertificateView | null> {
  const ref = reference.trim();
  if (ref === "") return null;

  const byUid = await getCertificateByUid(ref);
  if (byUid) return byUid;
  return getCertificateByPayloadHash(ref.toLowerCase());
}
