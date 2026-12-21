/**
 * 演示归档清理：彩排留下的 forum-highlight 归档、log.md 行与向量行
 *
 * 为什么单独成文件
 * --------------
 * 这是**文件系统与日志的清理**（knowledge/digests、llm-wiki/digests、
 * llm-wiki/log.md、向量表），与「怎么把论坛种子写回基线」
 * （`demo-seed.mjs`）是两件事：数据库部分在事务里，这部分在事务外，
 * 且要能单独核对删了什么。只删「非基线的 forum-highlight-*.md」——
 * 2026-12-08 的两份历史归档保留。
 */

import {
  existsSync,
  readdirSync,
  readFileSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

const DIGEST_DIRS = ["knowledge/digests", "llm-wiki/digests"];
const VECTOR_TABLES = ["knowledge_embeddings", "replica_knowledge_embeddings"];
const LOG_PATH = "llm-wiki/log.md";

export function cleanupDigestArtifacts({ db, keep, root = process.cwd() }) {
  const removedFiles = [];
  for (const dir of DIGEST_DIRS) {
    const abs = join(root, dir);
    if (!existsSync(abs)) continue;
    for (const name of readdirSync(abs)) {
      if (!name.startsWith("forum-highlight-") || keep.has(name)) continue;
      unlinkSync(join(abs, name));
      removedFiles.push(name);
    }
  }

  const removedNames = new Set(removedFiles);
  let removedLogLines = 0;
  const logPath = join(root, LOG_PATH);
  if (existsSync(logPath) && removedNames.size > 0) {
    const lines = readFileSync(logPath, "utf8").split(/\r?\n/);
    const kept = lines.filter(
      (line) => ![...removedNames].some((name) => line.includes(name)),
    );
    removedLogLines = lines.length - kept.length;
    if (removedLogLines > 0) writeFileSync(logPath, kept.join("\n"));
  }

  let removedVectors = 0;
  for (const name of removedNames) {
    for (const table of VECTOR_TABLES) {
      try {
        removedVectors += db
          .prepare(`DELETE FROM ${table} WHERE page_path LIKE ?`)
          .run(`%${name}`).changes;
      } catch {
        // 表还没建（空库 / 未跑迁移）—— 跳过
      }
    }
  }

  return { removedFiles, removedLogLines, removedVectors };
}
