/**
 * 演示脚本共用的 .env.local 读写
 *
 * 只处理最简单的 `KEY=VALUE` 行：链演示用到的变量都是单行、无多行值，
 * 没必要引入 dotenv。私钥只写入文件，绝不打印。
 */

import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

export const ENV_PATH = path.join(process.cwd(), ".env.local");

function parseLines(file) {
  if (!existsSync(file)) return [];
  return readFileSync(file, "utf8").split(/\r?\n/);
}

/** 把 .env.local 加载进 process.env；已存在的环境变量优先。 */
export function loadEnvFile(file = ENV_PATH) {
  for (const line of parseLines(file)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (!match) continue;
    const [, key, raw] = match;
    if (process.env[key] !== undefined) continue;
    process.env[key] = raw.replace(/^["']|["']$/g, "");
  }
}

/** 从文件（或当前环境）读取一个值；没有返回空字符串。 */
export function readEnvValue(key, file = ENV_PATH) {
  if (process.env[key] !== undefined && process.env[key] !== "") {
    return process.env[key];
  }
  for (const line of parseLines(file)) {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (match && match[1] === key) {
      return match[2].replace(/^["']|["']$/g, "");
    }
  }
  return "";
}

/** 覆盖或追加一组 KEY=VALUE，保留文件其余内容。 */
export function upsertEnvValues(values, file = ENV_PATH) {
  const remaining = new Map(Object.entries(values));
  const next = parseLines(file).map((line) => {
    const match = line.match(/^\s*([A-Z0-9_]+)\s*=/);
    if (!match || !remaining.has(match[1])) return line;
    const value = remaining.get(match[1]);
    remaining.delete(match[1]);
    return `${match[1]}=${value}`;
  });

  for (const [key, value] of remaining) {
    next.push(`${key}=${value}`);
  }

  writeFileSync(file, `${next.join("\n").replace(/\n+$/, "")}\n`, "utf8");
}
