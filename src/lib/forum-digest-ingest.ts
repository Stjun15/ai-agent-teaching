/**
 * 平台进化的归档写入（采纳时自动执行）
 *
 * 为什么抽成独立模块
 * ------------------
 * 归档原本是页面上的单独按钮，但「加入备选」和「已采纳」语义重叠 ——
 * 都是「这条内容有价值」。合并后只有采纳反馈这一个动作：点「已采纳」
 * 时顺手写一份带历史建议的归档，页面不再出现两个让评审困惑的按钮。
 *
 * 归档产物仍不作为任何运行期输入（没有下游消费者），它是给人看的
 * 知识层留痕；真正驱动飞轮的是 `digest_feedback` 表里的净反馈信号。
 */

import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";

import { digestFeedbackDb } from "@/lib/db";
import { feedbackSignalSince } from "@/lib/feedback-window";
import {
  digestSourcePath,
  digestTargetPath,
  renderDigestMarkdown,
} from "@/lib/forum-digest";
import { collectDigest } from "@/lib/forum-digest-service";
import type { DigestArea } from "@/schemas";
import { ingest } from "@/wiki";

export interface DigestArchiveResult {
  source: string;
  target: string;
  message: string;
}

/** 把「点击这一刻」的入选回复 + 历史建议归档到 llm-wiki。 */
export async function archiveCurrentDigest(
  kind: DigestArea,
): Promise<DigestArchiveResult | null> {
  const digest = await collectDigest(true);
  const highlight = digest.highlights[kind];
  if (!highlight.entry) return null;

  const history = await digestFeedbackDb.listRecent(
    kind,
    10,
    feedbackSignalSince(Date.now()),
  );
  const markdown = renderDigestMarkdown(digest, kind, history);
  const now = Date.now();
  const sourceRel = digestSourcePath(now, kind);
  const targetRel = digestTargetPath(now, kind);
  // 参数来自常量拼接，但仍显式忽略追踪：Turbopack 无法静态确定这个路径，
  // 否则会把整个项目打进服务端产物（见 wiki/ingest.ts 的同类说明）。
  const sourceAbs = path.resolve(
    /*turbopackIgnore: true*/ process.cwd(),
    sourceRel,
  );
  await mkdir(path.dirname(sourceAbs), { recursive: true });
  await writeFile(sourceAbs, markdown, "utf8");
  await ingest(sourceAbs, targetRel, "SCHEMA.md");

  const label = kind === "course" ? "课程进化" : "平台进化";
  return {
    source: sourceRel,
    target: targetRel,
    message: `已将${label}归档至 ${targetRel}`,
  };
}
