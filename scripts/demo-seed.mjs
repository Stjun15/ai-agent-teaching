/**
 * 演示数据一键准备 —— 把本地 dev.db 调成「随时可录」的演示基线。
 *
 * 为什么需要它
 * -----------
 * 论坛种子（011/014/018）按迁移执行时刻算相对时间，库放几天后种子回复
 * 就滑出「平台进化」的七天窗口：/digest 变成 0 候选，飞轮镜头
 * （12 赞入选 → 生成建议 → 已采纳 → 同赞优先历史采纳）演不出来。
 * 本脚本把演示依赖的三件事拉回基线（口径见 `lib/demo-seed-plan.mjs`）：
 *   1. 时间：种子问题/回复刷到相对「现在」（-4 天 ~ -1 天），落回七天窗口；
 *   2. 同赞：课程区两条 12 赞回复并列（a-seed-01-1 与 a-seed-05-1），
 *      forum_votes 与 upvotes 同步，候选列表里看得见「同赞」；
 *   3. 历史反馈：给 q-seed-01 预置一条 30 天内的「已采纳」记录 ——
 *      规则行因此回显「同赞时优先历史建议被采纳的问题」，并列的两条
 *      12 赞里 a-seed-01-1 因「历史反馈净分 +1」排到 #1。
 * 同时清掉彩排残留（非基线的采纳反馈、彩排归档与 log.md 行、向量行）。
 *
 * 不动什么：学生数据、证书、账本、用户自己发的非种子帖、2026-12-08 的
 * 两份历史基线归档。证书现场领取按口播稿换 tmp1~tmp6 账号。
 *
 * 运行：pnpm demo:seed（幂等，可反复跑）；之后打开 /digest 点「重新抓取」
 * （进程内预览缓存 10 分钟，?refresh=1 强制现算）。
 */

import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

import { cleanupDigestArtifacts } from "./lib/demo-seed-artifacts.mjs";
import { applyDemoBaseline } from "./lib/demo-seed-db.mjs";
import {
  KEEP_DIGESTS,
  SEED_FEEDBACK_ID,
  TIE_ANSWER,
  TIE_QUESTION,
  TIE_RIVAL,
  TIE_VOTES,
  seedFeedback,
} from "./lib/demo-seed-plan.mjs";

const now = Date.now();
const db = new DatabaseSync("dev.db");
const seedStudent = JSON.parse(
  readFileSync(
    new URL("../src/lib/demo-student.json", import.meta.url),
    "utf8",
  ),
);

const { stats, removedFeedback } = applyDemoBaseline(
  db,
  now,
  seedStudent.studentId,
);
const { removedFiles, removedLogLines, removedVectors } =
  cleanupDigestArtifacts({ db, keep: KEEP_DIGESTS });

console.log("演示数据已就绪（pnpm demo:seed）\n");
console.log(
  `时间窗（七天）：窗口内回复 课程 ${stats.inWindow.course ?? 0} / 平台 ${stats.inWindow.platform ?? 0} / 闲聊 ${stats.inWindow.chat ?? 0}`,
);
console.log(
  `入选门槛（赞 ≥1）：课程候选 ${stats.candidates.course ?? 0} / 平台候选 ${stats.candidates.platform ?? 0}`,
);
console.log(
  `同赞对：${TIE_ANSWER} 与 ${TIE_RIVAL} 都是 ${TIE_VOTES} 赞；历史采纳反馈在 ${TIE_QUESTION} → ${TIE_ANSWER} 凭「历史反馈净分 +1」排 #1`,
);
console.log(
  `预置反馈：${SEED_FEEDBACK_ID}（已采纳 · ${seedFeedback(now).createdAt.slice(0, 10)}）`,
);
console.log(
  `清理：彩排反馈 ${removedFeedback} 条 / 彩排归档 ${removedFiles.length} 个文件 / log.md ${removedLogLines} 行 / 向量 ${removedVectors} 行`,
);
console.log(
  "\n下一步：打开 /digest 点「重新抓取」；课程进化应为 12 赞入选且判据含「历史反馈净分 +1」。",
);
