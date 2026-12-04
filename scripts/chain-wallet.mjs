#!/usr/bin/env node
/**
 * 生成（或读取）演示用的 EVM 测试网账户
 *
 * 用法：pnpm chain:wallet
 *
 * 行为：
 *   - .env.local 已有 EVM_PRIVATE_KEY → 沿用，只打印地址；
 *   - 没有 → 生成新私钥写入 .env.local（不打印私钥），再打印地址；
 *   - 检查 .env.local 是否被 .gitignore 忽略。
 *
 * 下一步：用打印出的地址去水龙头领测试币，然后 `pnpm chain:deploy`。
 */

import { existsSync, readFileSync } from "node:fs";
import path from "node:path";

import { generatePrivateKey, privateKeyToAccount } from "viem/accounts";

import { ENV_PATH, readEnvValue, upsertEnvValues } from "./chain-env.mjs";

const PRIVATE_KEY_PATTERN = /^0x[0-9a-fA-F]{64}$/;

let privateKey = readEnvValue("EVM_PRIVATE_KEY");

if (privateKey === "") {
  privateKey = generatePrivateKey();
  upsertEnvValues({ EVM_PRIVATE_KEY: privateKey });
  console.log("已生成新的演示账户，私钥写入 .env.local（不显示、请勿提交）。");
} else {
  console.log("检测到 .env.local 已有 EVM_PRIVATE_KEY，沿用该账户。");
}

if (!PRIVATE_KEY_PATTERN.test(privateKey)) {
  console.error("EVM_PRIVATE_KEY 格式不正确，应为 0x + 64 位十六进制。");
  process.exitCode = 1;
} else {
  const account = privateKeyToAccount(privateKey);
  console.log("");
  console.log("演示账户地址：", account.address);
  console.log("");
  console.log("下一步：用这个地址领取 Conflux eSpace 测试网测试币（CFX）：");
  console.log("  https://efaucet.confluxnetwork.org/");
  console.log(
    "注意：faucet.confluxnetwork.org 是 Core Space 水龙头，不适用于 0x 地址。",
  );
  console.log("");
  console.log("领到测试 CFX 后运行：pnpm chain:deploy");
}

// 安全提醒：私钥文件必须被 git 忽略。
const gitignorePath = path.join(process.cwd(), ".gitignore");
const ignored = existsSync(gitignorePath)
  ? readFileSync(gitignorePath, "utf8")
      .split(/\r?\n/)
      .map((line) => line.trim())
      .some(
        (line) =>
          line === ".env.local" ||
          line === "/.env.local" ||
          line === ".env*" ||
          line === ".env.*" ||
          line === ".env*.local",
      )
  : false;

if (!ignored) {
  console.warn(
    "警告：.gitignore 未明确忽略 .env.local，请先确认，避免私钥被提交。",
  );
}

console.log("");
console.log(`配置文件：${ENV_PATH}`);
