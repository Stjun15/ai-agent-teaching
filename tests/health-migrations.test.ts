import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";

import { EXPECTED_MIGRATION_IDS, findMissingMigrations } from "@/lib/db/health";

describe("迁移清单与健康检查", () => {
  it("EXPECTED_MIGRATION_IDS 与 migrations 目录实际文件完全一致", () => {
    const dir = path.resolve(process.cwd(), "src", "lib", "db", "migrations");
    const actual = readdirSync(dir)
      .filter((name) => name.endsWith(".sql"))
      .sort();
    expect([...EXPECTED_MIGRATION_IDS]).toEqual(actual);
  });

  it("库已应用全部迁移时没有缺失", () => {
    expect(findMissingMigrations([...EXPECTED_MIGRATION_IDS])).toEqual([]);
  });

  it("缺迁移时按清单顺序列出缺失项", () => {
    const applied = EXPECTED_MIGRATION_IDS.filter(
      (id) => id !== "011_forum.sql" && id !== "015_account_avatar.sql",
    );
    expect(findMissingMigrations(applied)).toEqual([
      "011_forum.sql",
      "015_account_avatar.sql",
    ]);
  });

  it("库里多出的历史迁移记录不影响判定", () => {
    const applied = [
      ...EXPECTED_MIGRATION_IDS,
      "004_audit.sql",
      "005_audit_score_columns.sql",
      "006_teacher_simulation.sql",
    ];
    expect(findMissingMigrations(applied)).toEqual([]);
  });
});
