#!/usr/bin/env node
/**
 * 管理员吊销证书（受控 CLI，不对外暴露 HTTP）
 *
 * 为什么用脚本而不是接口
 * --------------------
 * 吊销是单向、不可撤销、且直接影响他人凭证的操作。当前没有后台与管理员
 * 角色体系，开一个 HTTP 端点等于把「谁能吊销」交给网络边界；本轮先用
 * 本机 CLI 收口，且必须显式 `--yes`，避免误触发。
 *
 * 用法：
 *   pnpm certificate:revoke -- --uid AIT-2026-XXXXXXXX --reason "原因" --yes
 *
 * 边界：
 *   - 只改本地状态，不删记录、不动账本（历史必须可审计）；
 *   - 幂等：已吊销的再次执行不会覆盖首次吊销时间；
 *   - 数据库路径沿用 DATABASE_URL（缺省 dev.db），与迁移脚本一致。
 */

import { CertificateError, revokeCertificate } from "@/lib/certificate/service";
import { explorerTxUrl, readEvmChainConfig } from "@/lib/certificate/chain";

function readArg(name: string): string | undefined {
  const args = process.argv.slice(2);
  const index = args.indexOf(`--${name}`);
  if (index === -1) return undefined;
  const value = args[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

function usage(): void {
  console.log(`用法：
  pnpm certificate:revoke -- --uid <证书编号> --reason <原因> --yes

说明：
  --uid     证书编号，形如 AIT-2026-XXXXXXXX
  --reason  吊销原因，写入本地记录，不能为空
  --yes     必填，确认执行吊销；缺少时只打印本说明，不改任何数据
`);
}

async function main(): Promise<void> {
  const uid = readArg("uid")?.trim();
  const reason = readArg("reason")?.trim();
  const confirmed = process.argv.slice(2).includes("--yes");

  if (!uid || !reason) {
    usage();
    process.exitCode = 1;
    return;
  }
  if (!confirmed) {
    console.error("未执行：吊销会立即生效，必须显式加 --yes。");
    usage();
    process.exitCode = 1;
    return;
  }

  const result = await revokeCertificate(uid, reason);
  console.log(
    result.revoked
      ? "已吊销证书"
      : "该证书此前已吊销（幂等，未覆盖原吊销时间）",
  );
  console.log(`证书编号: ${result.certificate.uid}`);
  console.log(`状态: ${result.certificate.status}`);
  console.log(`吊销时间: ${result.certificate.revokedAt ?? "—"}`);

  if (result.chainRevokeTxHash) {
    console.log(`链上吊销交易: ${result.chainRevokeTxHash}`);
    try {
      const config = readEvmChainConfig();
      if (config) {
        console.log(
          `区块浏览器: ${explorerTxUrl(config, result.chainRevokeTxHash)}`,
        );
      }
    } catch {
      // 配置错误已在 service 阶段抛出；这里只影响展示链接，不影响吊销结果。
    }
  } else {
    console.log("链上吊销: 未配置链，或该证书此前已在链上吊销。");
  }
}

main().catch((error: unknown) => {
  if (error instanceof CertificateError) {
    console.error(`吊销失败（${error.code}）：${error.message}`);
  } else {
    console.error("吊销失败：", error instanceof Error ? error.message : error);
  }
  process.exitCode = 1;
});
