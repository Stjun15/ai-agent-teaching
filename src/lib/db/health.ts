/**
 * 数据层健康检查
 *
 * 为什么放在 db 目录里、而不是直接在路由里查：
 * `sqlite.ts` 的文件头定了一条分层约束 ——「驱动名只允许出现在本文件，上层一律通过
 * repository 接口访问数据，不直接 import 这里」。健康检查因此由数据层内部实现，
 * 再经 `./index` 出口暴露；路由拿到的是一份**与驱动无关**的报告。SQLite 专有的
 * `sqlite_master` 与连接管理都留在 `sqlite.ts`，本文件只负责健康语义
 * （阈值、判定、面向运维的措辞）。
 *
 * 只读，不创建：`getDb()` 会隐式创建库文件，这对健康检查是坏行为 —— 一次探测就把
 * 「没初始化」变成「看起来有库」。因此先判文件存在，再决定是否打开连接。
 */

import { existsSync } from "node:fs";
import path from "node:path";

import {
  listAppliedMigrationIds,
  listUserTableNames,
  MIGRATION_TABLE,
  resolveSqlitePath,
} from "./sqlite";

/**
 * 业务表数量的期望下限。
 *
 * 取自 `06-execution-plan.md` Phase 1 验收标准「15 张表全部创建」。用 `>=` 而非 `===`：
 * 后续 Phase 会增加表，健康检查不该因为「表变多了」报红灯，但**变少**必须报。
 */
export const EXPECTED_BUSINESS_TABLES = 15;

/**
 * 仓库内应存在的全部迁移文件（按文件名排序）。
 *
 * 为什么把清单写进代码而不是运行时 `readdirSync`：
 * - 服务端代码做动态目录读取会触发打包器追踪整个项目（见 `sqlite.ts` 的 turbopackIgnore 注释）；
 * - 清单是确定性的，配一条单测钉住「清单 === migrations 目录实际文件」即可防漂移。
 *
 * 历史上 `004_audit` / `005_audit_score_columns` / `006_teacher_simulation` 只在库里
 * 有应用记录、源码无文件，故不在清单中；缺文件只影响空库重放，不影响已迁移的库。
 */
export const EXPECTED_MIGRATION_IDS = [
  "001_init.sql",
  "002_auth.sql",
  "002_lecture_cache.sql",
  "003_knowledge_embeddings.sql",
  "006_review_schedule.sql",
  "007_replica_embeddings.sql",
  "008_certificates.sql",
  "009_certificate_ledger.sql",
  "010_certificate_dual_record.sql",
  "011_forum.sql",
  "012_forum_lesson_posts.sql",
  "013_forum_images.sql",
  "014_forum_areas.sql",
  "015_account_avatar.sql",
  "016_student_plan.sql",
  "017_activation_codes.sql",
  "018_forum_course_seed_time.sql",
  "019_student_activated_plan.sql",
  "020_chat_usage.sql",
  "021_forum_comments.sql",
  "022_digest_feedback.sql",
] as const;

/** 返回「仓库应有但库里尚未应用」的迁移 id 列表（按清单顺序）。 */
export function findMissingMigrations(applied: readonly string[]): string[] {
  const appliedSet = new Set(applied);
  return EXPECTED_MIGRATION_IDS.filter((id) => !appliedSet.has(id));
}

export interface DatabaseHealth {
  /** 库可用、业务表数量达标且迁移已跑到最新 */
  ok: boolean;
  /** 库文件是否已存在（本检查不会创建它） */
  initialized: boolean;
  /** 库文件名。只给 basename，不回显本机绝对路径 */
  file: string;
  /** 业务表数量（不含 schema_migrations） */
  businessTables: number;
  /** 已应用的迁移 id */
  migrations: string[];
  /** 仓库应有但库里缺失的迁移 id（空数组 = 迁移已最新） */
  missingMigrations: string[];
  /** 不可用时的原因，面向运维可读 */
  error?: string;
}

/**
 * 检查开发期数据库。
 *
 * 刻意不抛错 —— 健康检查的职责是把问题**报告出来**，而不是让调用方再去处理异常。
 * 失败原因放在 `error` 字段里。
 */
export function checkDatabaseHealth(): DatabaseHealth {
  const absolutePath = resolveSqlitePath();
  const file = path.basename(absolutePath);

  if (!existsSync(absolutePath)) {
    return {
      ok: false,
      initialized: false,
      file,
      businessTables: 0,
      migrations: [],
      missingMigrations: [...EXPECTED_MIGRATION_IDS],
      error: `库文件 ${file} 不存在，请先执行 pnpm db:migrate`,
    };
  }

  try {
    const businessTables = listUserTableNames().filter(
      (name) => name !== MIGRATION_TABLE,
    ).length;
    const migrations = listAppliedMigrationIds();
    const missingMigrations = findMissingMigrations(migrations);
    const ok =
      businessTables >= EXPECTED_BUSINESS_TABLES &&
      migrations.length > 0 &&
      missingMigrations.length === 0;

    const problems: string[] = [];
    if (businessTables < EXPECTED_BUSINESS_TABLES) {
      problems.push(
        `业务表 ${businessTables} 张（期望 ≥ ${EXPECTED_BUSINESS_TABLES}）`,
      );
    }
    if (migrations.length === 0) {
      problems.push("尚未应用任何迁移");
    }
    if (missingMigrations.length > 0) {
      problems.push(
        `缺少迁移 ${missingMigrations.length} 个（${missingMigrations.join("、")}）`,
      );
    }

    return {
      ok,
      initialized: true,
      file,
      businessTables,
      migrations,
      missingMigrations,
      error: ok
        ? undefined
        : `${problems.join("；")}，请检查是否漏跑 pnpm db:migrate`,
    };
  } catch (error) {
    return {
      ok: false,
      initialized: true,
      file,
      businessTables: 0,
      migrations: [],
      missingMigrations: [...EXPECTED_MIGRATION_IDS],
      error: error instanceof Error ? error.message : String(error),
    };
  }
}
