#!/usr/bin/env node
/**
 * 编译并部署 CertificateRegistry 到 EVM 测试网
 *
 * 用法：
 *   pnpm chain:wallet     # 首次：生成账户并领测试币
 *   pnpm chain:deploy     # 编译 + 部署 + 写回 .env.local
 *
 * 默认目标：Conflux eSpace 测试网（chainId 71，国产公链，EVM 兼容）
 *   RPC       https://evmtestnet.confluxrpc.com
 *   浏览器    https://evmtestnet.confluxscan.org
 *   测试币    CFX，eSpace 测试网水龙头 https://efaucet.confluxnetwork.org/
 * 可用 EVM_RPC_URL / EVM_CHAIN_ID / EVM_EXPLORER_URL 覆盖。
 *
 * 私钥只从 .env.local 读取，**不打印、不写日志**。
 */

import { readFileSync } from "node:fs";
import path from "node:path";

import solc from "solc";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  formatEther,
  http,
} from "viem";
import { privateKeyToAccount } from "viem/accounts";

import { loadEnvFile, upsertEnvValues } from "./chain-env.mjs";

const DEFAULTS = {
  rpcUrl: "https://evmtestnet.confluxrpc.com",
  chainId: 71,
  explorerUrl: "https://evmtestnet.confluxscan.org",
  nativeSymbol: "CFX",
};

loadEnvFile();

const rpcUrl = process.env.EVM_RPC_URL?.trim() || DEFAULTS.rpcUrl;
const chainId = Number(process.env.EVM_CHAIN_ID?.trim() || DEFAULTS.chainId);
const explorerUrl = (
  process.env.EVM_EXPLORER_URL?.trim() || DEFAULTS.explorerUrl
).replace(/\/+$/, "");
const nativeSymbol =
  process.env.EVM_NATIVE_SYMBOL?.trim() || DEFAULTS.nativeSymbol;
const privateKey = process.env.EVM_PRIVATE_KEY?.trim() || "";

if (!/^0x[0-9a-fA-F]{64}$/.test(privateKey)) {
  console.error("缺少合法的 EVM_PRIVATE_KEY。请先运行：pnpm chain:wallet");
  process.exitCode = 1;
} else {
  await main();
}

async function main() {
  const sourcePath = path.join(
    process.cwd(),
    "contracts",
    "CertificateRegistry.sol",
  );
  const source = readFileSync(sourcePath, "utf8");

  console.log("编译合约：", sourcePath);
  const input = {
    language: "Solidity",
    sources: { "CertificateRegistry.sol": { content: source } },
    settings: {
      optimizer: { enabled: true, runs: 200 },
      outputSelection: { "*": { "*": ["abi", "evm.bytecode.object"] } },
    },
  };
  const output = JSON.parse(solc.compile(JSON.stringify(input)));
  const errors = (output.errors ?? []).filter(
    (item) => item.severity === "error",
  );
  if (errors.length > 0) {
    console.error(errors.map((item) => item.formattedMessage).join("\n"));
    process.exitCode = 1;
    return;
  }

  const artifact =
    output.contracts?.["CertificateRegistry.sol"]?.CertificateRegistry;
  if (!artifact?.evm?.bytecode?.object) {
    console.error("编译成功但未找到 CertificateRegistry 的 bytecode。");
    process.exitCode = 1;
    return;
  }

  const chain = defineChain({
    id: chainId,
    name: `evm-${chainId}`,
    nativeCurrency: {
      name: nativeSymbol,
      symbol: nativeSymbol,
      decimals: 18,
    },
    rpcUrls: { default: { http: [rpcUrl] } },
  });
  const account = privateKeyToAccount(privateKey);
  const transport = http(rpcUrl, { timeout: 20_000, retryCount: 2 });
  const publicClient = createPublicClient({ chain, transport });
  const walletClient = createWalletClient({ chain, account, transport });

  console.log("部署账户：", account.address);
  const balance = await publicClient.getBalance({ address: account.address });
  console.log("账户余额：", formatEther(balance), nativeSymbol);
  // FISCO BCOS 默认关闭余额计费，账户余额为 0 也能发交易；
  // 其他链仍要求有余额，避免把「没领币」误判成部署成功。
  const allowZeroBalance =
    process.env.EVM_ALLOW_ZERO_BALANCE === "1" || chainId === 20200;
  if (balance === 0n && !allowZeroBalance) {
    console.error(
      `余额为 0，无法支付部署 gas。请先到 Conflux eSpace 测试网水龙头领取测试 CFX：`,
    );
    console.error("  https://efaucet.confluxnetwork.org/");
    console.error(
      "注意：faucet.confluxnetwork.org 是 Core Space 水龙头，不适用于 0x 地址。",
    );
    console.error("领到后重跑 pnpm chain:deploy。");
    process.exitCode = 1;
    return;
  }
  if (balance === 0n) {
    console.log("余额为 0：按 FISCO/零 gas 模式继续部署。");
  }

  console.log("部署中……");
  const hash = await walletClient.deployContract({
    abi: artifact.abi,
    bytecode: `0x${artifact.evm.bytecode.object}`,
  });
  const receipt = await publicClient.waitForTransactionReceipt({ hash });

  if (receipt.status !== "success" || receipt.contractAddress === null) {
    console.error("部署交易失败：", hash);
    process.exitCode = 1;
    return;
  }

  const contractAddress = receipt.contractAddress;
  const deployBlock = receipt.blockNumber;

  console.log("");
  console.log("部署成功");
  console.log("合约地址：", contractAddress);
  console.log("部署交易：", hash);
  console.log("部署区块：", deployBlock.toString());
  console.log("浏览器：", `${explorerUrl}/address/${contractAddress}`);

  const values = {
    CERTIFICATE_CHAIN: "evm",
    EVM_RPC_URL: rpcUrl,
    EVM_CHAIN_ID: String(chainId),
    EVM_EXPLORER_URL: explorerUrl,
    EVM_CONTRACT_ADDRESS: contractAddress,
    EVM_DEPLOY_BLOCK: deployBlock.toString(),
    EVM_CONFIRMATIONS: process.env.EVM_CONFIRMATIONS?.trim() || "1",
  };

  if (process.argv.includes("--write")) {
    upsertEnvValues(values);
    console.log("");
    console.log("已写入 .env.local。重启开发服务器后生效。");
  } else {
    console.log("");
    console.log(
      "把下面几行加入 .env.local（或重跑 pnpm chain:deploy -- --write）：",
    );
    for (const [key, value] of Object.entries(values)) {
      console.log(`${key}=${value}`);
    }
  }
}
