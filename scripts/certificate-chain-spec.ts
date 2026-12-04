/**
 * 链适配层规格测试
 *
 * 守的是「配置错了必须在发证前失败」这件事：一旦 CERTIFICATE_CHAIN=evm，
 * 任何必填项缺失或格式不对都要立刻抛错，不能悄悄退回本地账本 —— 否则
 * 演示时会出现「证书页没有交易哈希」的尴尬，而且评委无法核对。
 *
 * 不需要网络：只测配置解析、证书 key 推导与 ABI 编码。
 *
 * 运行：
 *   pnpm test:certificate-chain
 */

import test from "node:test";
import assert from "node:assert/strict";

import { encodeFunctionData, keccak256, toBytes } from "viem";

import { CERTIFICATE_REGISTRY_ABI } from "@/lib/certificate/chain/abi";
import {
  ChainConfigError,
  certificateKey,
  readEvmChainConfig,
} from "@/lib/certificate/chain";

const KEYS = [
  "CERTIFICATE_CHAIN",
  "EVM_RPC_URL",
  "EVM_CHAIN_ID",
  "EVM_PRIVATE_KEY",
  "EVM_CONTRACT_ADDRESS",
  "EVM_EXPLORER_URL",
  "EVM_CONFIRMATIONS",
  "EVM_DEPLOY_BLOCK",
] as const;

const original = Object.fromEntries(
  KEYS.map((key) => [key, process.env[key]]),
) as Record<(typeof KEYS)[number], string | undefined>;

const PRIVATE_KEY = `0x${"11".repeat(32)}` as `0x${string}`;
const CONTRACT = `0x${"22".repeat(20)}` as `0x${string}`;
const PAYLOAD_HASH = `0x${"33".repeat(32)}` as `0x${string}`;

function setCompleteEnv() {
  process.env.CERTIFICATE_CHAIN = "evm";
  process.env.EVM_RPC_URL = "https://evmtestnet.confluxrpc.com";
  process.env.EVM_CHAIN_ID = "71";
  process.env.EVM_PRIVATE_KEY = PRIVATE_KEY;
  process.env.EVM_CONTRACT_ADDRESS = CONTRACT;
  process.env.EVM_EXPLORER_URL = "https://evmtestnet.confluxscan.org/";
  process.env.EVM_CONFIRMATIONS = "2";
  process.env.EVM_DEPLOY_BLOCK = "100";
}

test("未配置或 local：返回 null，走本地账本", () => {
  for (const key of KEYS) delete process.env[key];
  assert.equal(readEvmChainConfig(), null);

  process.env.CERTIFICATE_CHAIN = "local";
  assert.equal(readEvmChainConfig(), null);
});

test("选择 evm 但缺必填项：抛配置错误，不退化", () => {
  for (const key of KEYS) delete process.env[key];
  process.env.CERTIFICATE_CHAIN = "evm";

  assert.throws(
    () => readEvmChainConfig(),
    (error: unknown) =>
      error instanceof ChainConfigError && /EVM_RPC_URL/.test(error.message),
  );
});

test("完整配置：解析正确，浏览器地址去掉尾斜杠", () => {
  setCompleteEnv();
  const config = readEvmChainConfig();
  assert.ok(config);
  assert.equal(config.chainId, 71);
  assert.equal(config.rpcUrl, "https://evmtestnet.confluxrpc.com");
  assert.equal(config.contractAddress, CONTRACT);
  assert.equal(config.explorerUrl, "https://evmtestnet.confluxscan.org");
  assert.equal(config.confirmations, 2);
  assert.equal(config.deployBlock, 100n);
  assert.equal(config.privateKey, PRIVATE_KEY);
});

test("非法链 ID / 确认数 / 部署区块：拒绝", () => {
  setCompleteEnv();

  process.env.EVM_CHAIN_ID = "abc";
  assert.throws(() => readEvmChainConfig(), /EVM_CHAIN_ID/);

  setCompleteEnv();
  process.env.EVM_CONFIRMATIONS = "-1";
  assert.throws(() => readEvmChainConfig(), /EVM_CONFIRMATIONS/);

  setCompleteEnv();
  process.env.EVM_DEPLOY_BLOCK = "1.5";
  assert.throws(() => readEvmChainConfig(), /EVM_DEPLOY_BLOCK/);
});

test("非法私钥：拒绝且错误信息不回显私钥", () => {
  setCompleteEnv();
  const badKey = "0xnot-a-real-private-key";
  process.env.EVM_PRIVATE_KEY = badKey;

  assert.throws(
    () => readEvmChainConfig(),
    (error: unknown) =>
      error instanceof ChainConfigError &&
      /EVM_PRIVATE_KEY/.test(error.message) &&
      !error.message.includes(badKey),
  );
});

test("证书 key：keccak256(utf8 certUid)，稳定且为 bytes32", () => {
  const first = certificateKey("AIT-2026-7F3K9Q2M");
  const second = certificateKey("AIT-2026-7F3K9Q2M");
  assert.equal(first, second);
  assert.match(first, /^0x[0-9a-f]{64}$/);
  assert.notEqual(first, certificateKey("AIT-2026-XXXXXXXX"));
});

test("ABI：issue 的 selector 与函数签名一致", () => {
  const data = encodeFunctionData({
    abi: CERTIFICATE_REGISTRY_ABI,
    functionName: "issue",
    args: ["AIT-2026-7F3K9Q2M", PAYLOAD_HASH, 1n, 1764662400n],
  });
  const expected = keccak256(
    toBytes("issue(string,bytes32,uint64,uint64)"),
  ).slice(0, 10);
  assert.equal(data.slice(0, 10), expected);
});

test("清理：恢复原始环境变量", () => {
  for (const key of KEYS) {
    const value = original[key];
    if (value === undefined) {
      delete process.env[key];
    } else {
      process.env[key] = value;
    }
  }
});
