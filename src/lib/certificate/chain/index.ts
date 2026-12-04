/**
 * EVM 测试网链适配层（演示用）
 *
 * 为什么单独一层
 * -------------
 * 证书业务只关心「把哈希锚到某条链，并拿回交易哈希/区块号」。具体是
 * Conflux eSpace、Polygon Amoy 还是将来的 FISCO BCOS，不应该渗进 service 与页面。
 * 本文件是唯一允许出现 viem / 私钥 / RPC 的地方。
 *
 * 环境变量（全部只在服务端读取）
 * ----------------------------
 *   CERTIFICATE_CHAIN=local | evm      默认 local
 *   EVM_RPC_URL                        RPC 地址（默认 Conflux eSpace 测试网）
 *   EVM_CHAIN_ID                       链 ID，默认 71（Conflux eSpace 测试网）
 *   EVM_PRIVATE_KEY                    0x + 64 位十六进制（不落日志、不回显）
 *   EVM_CONTRACT_ADDRESS               已部署的 CertificateRegistry 地址
 *   EVM_EXPLORER_URL                   区块浏览器根地址，如 https://evmtestnet.confluxscan.org
 *   EVM_CONFIRMATIONS                  等待确认数，默认 1
 *   EVM_DEPLOY_BLOCK                   合约部署区块，用于按事件反查，默认 0
 *
 * 失败语义
 * --------
 * 配置错误抛 `ChainConfigError`（由 service 映射成 CONFIG，不写半张证书）；
 * RPC / 合约调用失败抛普通 Error，由 service 记录 `anchor_error` 并保持
 * issued，等待重试 —— 与本地账本锚定失败的处理保持一致。
 */

import {
  BaseError,
  ContractFunctionRevertedError,
  createPublicClient,
  createWalletClient,
  decodeEventLog,
  decodeFunctionData,
  defineChain,
  http,
  keccak256,
  toBytes,
  type Address,
  type Hash,
  type Hex,
  type PublicClient,
  type Account,
  type Chain,
  type Transport,
  type WalletClient,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { CERTIFICATE_REGISTRY_ABI } from "./abi";

const PRIVATE_KEY_PATTERN = /^0x[0-9a-fA-F]{64}$/;
const ADDRESS_PATTERN = /^0x[0-9a-fA-F]{40}$/;
const PAYLOAD_HASH_PATTERN = /^[0-9a-fA-F]{64}$/;

export interface EvmChainConfig {
  chainId: number;
  rpcUrl: string;
  privateKey: `0x${string}`;
  contractAddress: Address;
  explorerUrl: string;
  confirmations: number;
  deployBlock: bigint;
}

export interface ChainIssueInput {
  certUid: string;
  /** 64 位十六进制，可带或不带 0x。 */
  payloadHash: string;
  keyVersion: number;
  /** UTC 秒级 ISO 字符串。 */
  issuedAt: string;
}

export interface ChainAnchorReceipt {
  txHash: Hash;
  blockNumber: number;
  /** 区块时间，UTC 秒级 ISO；拿不到时用当前时间。 */
  anchoredAt: string;
}

export interface OnChainCertificate {
  payloadHash: string;
  keyVersion: number;
  issuedAt: string;
  revoked: boolean;
}

export class ChainConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ChainConfigError";
  }
}

function env(name: string): string {
  return process.env[name]?.trim() ?? "";
}

function parsePositiveInt(raw: string, name: string): number {
  if (!/^\d+$/.test(raw)) {
    throw new ChainConfigError(`${name} 必须是非负整数。`);
  }
  const value = Number(raw);
  if (!Number.isSafeInteger(value)) {
    throw new ChainConfigError(`${name} 超出安全整数范围。`);
  }
  return value;
}

/**
 * 读取链配置。`CERTIFICATE_CHAIN=local` 或未配置时返回 null。
 *
 * 一旦选择 `evm`，所有必填项缺失都直接报错 —— 演示场景宁可启动失败，
 * 也不能悄悄退回本地账本，让评委看到一张「没有链上交易」的证书。
 */
export function readEvmChainConfig(): EvmChainConfig | null {
  const mode = (env("CERTIFICATE_CHAIN") || "local").toLowerCase();
  if (mode === "local") return null;
  if (mode !== "evm") {
    throw new ChainConfigError("CERTIFICATE_CHAIN 只能是 local 或 evm。");
  }

  const rpcUrl = env("EVM_RPC_URL");
  const chainIdRaw = env("EVM_CHAIN_ID");
  const privateKey = env("EVM_PRIVATE_KEY");
  const contractAddress = env("EVM_CONTRACT_ADDRESS");
  const explorerUrl = env("EVM_EXPLORER_URL");
  const confirmationsRaw = env("EVM_CONFIRMATIONS") || "1";
  const deployBlockRaw = env("EVM_DEPLOY_BLOCK") || "0";

  if (rpcUrl === "") {
    throw new ChainConfigError(
      "CERTIFICATE_CHAIN=evm 时必须配置 EVM_RPC_URL。",
    );
  }
  if (!/^https?:\/\//i.test(rpcUrl)) {
    throw new ChainConfigError("EVM_RPC_URL 必须是 http(s) 地址。");
  }
  if (chainIdRaw === "") {
    throw new ChainConfigError(
      "CERTIFICATE_CHAIN=evm 时必须配置 EVM_CHAIN_ID。",
    );
  }
  if (!PRIVATE_KEY_PATTERN.test(privateKey)) {
    throw new ChainConfigError(
      "EVM_PRIVATE_KEY 必须是 0x + 64 位十六进制的私钥。",
    );
  }
  if (!ADDRESS_PATTERN.test(contractAddress)) {
    throw new ChainConfigError(
      "EVM_CONTRACT_ADDRESS 必须是 0x + 40 位十六进制的合约地址。",
    );
  }
  if (explorerUrl === "") {
    throw new ChainConfigError(
      "CERTIFICATE_CHAIN=evm 时必须配置 EVM_EXPLORER_URL。",
    );
  }

  const chainId = parsePositiveInt(chainIdRaw, "EVM_CHAIN_ID");
  const confirmations = parsePositiveInt(confirmationsRaw, "EVM_CONFIRMATIONS");
  const deployBlock = BigInt(
    parsePositiveInt(deployBlockRaw, "EVM_DEPLOY_BLOCK"),
  );

  return {
    chainId,
    rpcUrl,
    privateKey: privateKey as `0x${string}`,
    contractAddress: contractAddress as Address,
    explorerUrl: explorerUrl.replace(/\/+$/, ""),
    confirmations,
    deployBlock,
  };
}

function createClients(config: EvmChainConfig): {
  publicClient: PublicClient;
  walletClient: WalletClient<Transport, Chain, Account>;
} {
  const chain = defineChain({
    id: config.chainId,
    name: `evm-${config.chainId}`,
    nativeCurrency: { name: "CFX", symbol: "CFX", decimals: 18 },
    rpcUrls: { default: { http: [config.rpcUrl] } },
  });
  const transport = http(config.rpcUrl, { timeout: 10_000, retryCount: 1 });

  return {
    publicClient: createPublicClient({ chain, transport }) as PublicClient,
    walletClient: createWalletClient({
      chain,
      account: privateKeyToAccount(config.privateKey),
      transport,
    }),
  };
}

/** 证书编号在合约里的 key：keccak256(utf8(certUid))。 */
export function certificateKey(certUid: string): `0x${string}` {
  return keccak256(toBytes(certUid));
}

function toPayloadHashBytes(payloadHash: string): `0x${string}` {
  if (!PAYLOAD_HASH_PATTERN.test(payloadHash)) {
    throw new Error("payloadHash 必须是 64 位十六进制");
  }
  return `0x${payloadHash.toLowerCase()}`;
}

function toIssuedAtSeconds(issuedAt: string): bigint {
  const ms = Date.parse(issuedAt);
  if (Number.isNaN(ms)) {
    throw new Error(`issuedAt 不是合法时间：${issuedAt}`);
  }
  return BigInt(Math.floor(ms / 1000));
}

function secondsToIso(seconds: bigint): string {
  return new Date(Number(seconds) * 1000)
    .toISOString()
    .replace(/\.\d{3}Z$/, "Z");
}

function isNotFoundError(error: unknown): boolean {
  if (!(error instanceof BaseError)) return false;
  return (
    error.walk(
      (cause) =>
        cause instanceof ContractFunctionRevertedError &&
        cause.data?.errorName === "NotFound",
    ) !== null
  );
}

async function readCertificateOrNull(
  publicClient: PublicClient,
  config: EvmChainConfig,
  certUid: string,
): Promise<OnChainCertificate | null> {
  try {
    const [payloadHash, keyVersion, issuedAt, revoked] =
      await publicClient.readContract({
        address: config.contractAddress,
        abi: CERTIFICATE_REGISTRY_ABI,
        functionName: "get",
        args: [certUid],
      });
    return {
      payloadHash: payloadHash.toLowerCase(),
      keyVersion: Number(keyVersion),
      issuedAt: secondsToIso(issuedAt),
      revoked,
    };
  } catch (error) {
    if (isNotFoundError(error)) return null;
    throw error;
  }
}

async function findIssueReceipt(
  publicClient: PublicClient,
  config: EvmChainConfig,
  certKey: `0x${string}`,
): Promise<ChainAnchorReceipt> {
  const events = await publicClient.getContractEvents({
    address: config.contractAddress,
    abi: CERTIFICATE_REGISTRY_ABI,
    eventName: "CertificateIssued",
    args: { certKey },
    fromBlock: config.deployBlock,
  });

  const event = events.at(-1);
  if (!event || event.transactionHash === null || event.blockNumber === null) {
    throw new Error(
      "链上已有该证书，但未找到签发事件；请核对 EVM_DEPLOY_BLOCK 是否覆盖部署区块。",
    );
  }

  const block = await publicClient.getBlock({ blockNumber: event.blockNumber });
  return {
    txHash: event.transactionHash,
    blockNumber: Number(event.blockNumber),
    anchoredAt: secondsToIso(block.timestamp),
  };
}

/**
 * 把证书锚定到链上；同一编号已存在且哈希一致时返回已有交易（幂等）。
 */
export async function issueOnChain(
  config: EvmChainConfig,
  input: ChainIssueInput,
): Promise<ChainAnchorReceipt> {
  const { publicClient, walletClient } = createClients(config);
  const payloadHash = toPayloadHashBytes(input.payloadHash);
  const certKey = certificateKey(input.certUid);

  // FISCO 3.x 对「证书不存在」的 get() 调用返回空 data 的通用 RPC 错误，
  // viem 无法识别成 ContractFunctionRevertedError。这里把读取失败视为
  // 「链上暂无记录」，继续尝试 issue；如果链真的不可用，issue 会带着
  // 真实错误失败，不会被误吞。
  const existing = await readCertificateOrNull(
    publicClient,
    config,
    input.certUid,
  ).catch(() => null);
  if (existing) {
    if (existing.payloadHash.toLowerCase() !== payloadHash) {
      throw new Error(
        "链上已存在同一证书编号，但 payload 哈希不同；拒绝覆盖。",
      );
    }
    return findIssueReceipt(publicClient, config, certKey);
  }

  const hash = await walletClient.writeContract({
    address: config.contractAddress,
    abi: CERTIFICATE_REGISTRY_ABI,
    functionName: "issue",
    args: [
      input.certUid,
      payloadHash,
      BigInt(input.keyVersion),
      toIssuedAtSeconds(input.issuedAt),
    ],
  });
  const receipt = await publicClient.waitForTransactionReceipt({
    hash,
    confirmations: config.confirmations,
  });

  let anchoredAt = new Date().toISOString().replace(/\.\d{3}Z$/, "Z");
  if (receipt.blockNumber !== null) {
    const block = await publicClient.getBlock({
      blockNumber: receipt.blockNumber,
    });
    anchoredAt = secondsToIso(block.timestamp);
  }

  return {
    txHash: receipt.transactionHash,
    blockNumber: Number(receipt.blockNumber),
    anchoredAt,
  };
}

/**
 * 链上吊销；已吊销视为成功（幂等）。
 */
export async function revokeOnChain(
  config: EvmChainConfig,
  certUid: string,
  reason: string,
): Promise<{ txHash: Hash | null; alreadyRevoked: boolean }> {
  const { publicClient, walletClient } = createClients(config);
  const existing = await readCertificateOrNull(publicClient, config, certUid);
  if (!existing) {
    throw new Error("链上不存在该证书，无法吊销。");
  }
  if (existing.revoked) {
    return { txHash: null, alreadyRevoked: true };
  }

  const hash = await walletClient.writeContract({
    address: config.contractAddress,
    abi: CERTIFICATE_REGISTRY_ABI,
    functionName: "revoke",
    args: [certUid, reason],
  });
  await publicClient.waitForTransactionReceipt({
    hash,
    confirmations: config.confirmations,
  });
  return { txHash: hash, alreadyRevoked: false };
}

/** 读链上记录；不存在返回 null。 */
export async function readOnChainCertificate(
  config: EvmChainConfig,
  certUid: string,
): Promise<OnChainCertificate | null> {
  const { publicClient } = createClients(config);
  return readCertificateOrNull(publicClient, config, certUid);
}

/** 区块浏览器交易链接。 */
export function explorerTxUrl(config: EvmChainConfig, txHash: string): string {
  return `${config.explorerUrl}/tx/${txHash}`;
}

export interface ChainTransactionEvent {
  eventName: string;
  args: Record<string, unknown>;
}

export interface ChainTransactionEvidence {
  hash: Hash;
  from: Address;
  to: Address | null;
  blockNumber: number | null;
  status: "success" | "reverted" | "pending";
  functionName: string | null;
  args: readonly unknown[] | null;
  events: ChainTransactionEvent[];
  contractAddress: Address;
  explorerUrl: string;
}

/**
 * 读取一笔交易的公开证据（交易证据页用）。
 *
 * 只读、不签名：任何人拿到交易哈希都能看，和区块浏览器的语义一致。
 * FISCO 的 Web3 RPC 与 EVM 测试网都走这套接口。
 */
export async function getChainTransaction(
  config: EvmChainConfig,
  hash: Hash,
): Promise<ChainTransactionEvidence | null> {
  const { publicClient } = createClients(config);
  const tx = await publicClient.getTransaction({ hash }).catch(() => null);
  if (!tx) return null;

  const receipt = await publicClient
    .getTransactionReceipt({ hash })
    .catch(() => null);

  let functionName: string | null = null;
  let args: readonly unknown[] | null = null;
  try {
    const decoded = decodeFunctionData({
      abi: CERTIFICATE_REGISTRY_ABI,
      data: tx.input,
    });
    functionName = decoded.functionName;
    args = decoded.args ?? null;
  } catch {
    // 不是本合约的调用：仍然展示原始交易，不阻断页面。
  }

  const events: ChainTransactionEvent[] = [];
  for (const log of receipt?.logs ?? []) {
    try {
      const decoded = decodeEventLog({
        abi: CERTIFICATE_REGISTRY_ABI,
        data: log.data,
        topics: log.topics as [Hex, ...Hex[]],
      });
      events.push({
        eventName: decoded.eventName,
        args: (decoded.args ?? {}) as unknown as Record<string, unknown>,
      });
    } catch {
      // 忽略无法解码的日志。
    }
  }

  return {
    hash: tx.hash,
    from: tx.from,
    to: tx.to,
    blockNumber:
      receipt?.blockNumber != null ? Number(receipt.blockNumber) : null,
    status: receipt?.status ?? "pending",
    functionName,
    args,
    events,
    contractAddress: config.contractAddress,
    explorerUrl: `${config.explorerUrl}/tx/${tx.hash}`,
  };
}
