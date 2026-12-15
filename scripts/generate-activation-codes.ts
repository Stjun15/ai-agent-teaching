/**
 * 运营发码脚本：付款后按档位生成一次性激活码
 *
 * 用法（在项目根目录）：
 *   pnpm db:activation-codes --plan institution --count 1 --note "订单 A001"
 *   pnpm db:activation-codes --plan enterprise  --count 3 --note "某企业内训"
 *
 * 明文只在终端输出这一次；数据库只存规范化码的 SHA-256 哈希。
 * 请把输出的码交给付款学员，让其在定价页输入兑换。
 */

import { closeDb } from "@/lib/db/sqlite";
import { activationCodeDb } from "@/lib/db";
import { getPlan, isActivatablePlanId } from "@/lib/plans";

function readOption(name: string): string | undefined {
  const index = process.argv.indexOf(`--${name}`);
  if (index < 0) return undefined;
  const value = process.argv[index + 1];
  return value && !value.startsWith("--") ? value : undefined;
}

function main(): void {
  if (process.argv.includes("--help")) {
    console.log(
      "用法: pnpm db:activation-codes --plan institution|enterprise --count <1-100> [--note <备注>]",
    );
    return;
  }

  const plan = readOption("plan") ?? "institution";
  if (!isActivatablePlanId(plan)) {
    throw new Error(
      `--plan 只接受 institution 或 enterprise；个人档免费，不发激活码。收到：${plan}`,
    );
  }

  const rawCount = readOption("count") ?? "1";
  const count = Number(rawCount);
  if (!Number.isInteger(count) || count < 1 || count > 100) {
    throw new Error(`--count 必须是 1–100 的整数，收到：${rawCount}`);
  }

  const note = readOption("note") ?? "";
  const title = getPlan(plan).title;
  const issued = [];
  for (let i = 0; i < count; i += 1) {
    issued.push(activationCodeDb.issue(plan, note));
  }

  console.log(
    `已生成 ${count} 枚「${title}」激活码（明文只显示这一次，请妥善交付）：`,
  );
  issued.forEach((item, index) => {
    console.log(`${index + 1}. ${item.code}`);
  });
  if (note.trim()) console.log(`运营备注：${note.trim()}`);
  console.log(
    "数据库只保存 SHA-256 哈希；一码一账号一次，已在库中使用的码不能再次兑换。",
  );
}

try {
  main();
} catch (error) {
  const message = error instanceof Error ? error.message : String(error);
  console.error(`发码失败：${message}`);
  if (/no such table/i.test(message)) {
    console.error("激活码表不存在，请先执行 pnpm db:migrate。");
  }
  process.exitCode = 1;
} finally {
  closeDb();
}
