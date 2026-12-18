/**
 * 平台进化（Forum Digest）的 HTTP 契约
 *
 * 这是「演示模拟」功能的边界契约：预览接口返回什么、入库接口接受什么。
 * 规则常量（窗口、门槛）不放在这里 —— 它们属于业务判断，放在
 * `@/lib/forum-digest` 里与排序/筛选实现同源，避免「界面显示 7 天、
 * 代码实际按 3 天筛」这种口径漂移。
 */

import { z } from "zod";

import type { DigestFeedbackSummary } from "./forum-feedback";

/** 参与精选的两个区；闲聊区只展示，不入选。 */
export const DIGEST_AREAS = ["course", "platform"] as const;
export type DigestArea = (typeof DIGEST_AREAS)[number];

export const DigestAreaSchema = z.enum(DIGEST_AREAS);

/** GET /api/forum/digest 的查询参数。`refresh=1` 跳过缓存。 */
export const ForumDigestQuerySchema = z.object({
  refresh: z.enum(["1", "true"]).optional(),
});
export type ForumDigestQuery = z.infer<typeof ForumDigestQuerySchema>;

/** POST /api/forum/digest 的请求体：归档哪一区的进化入选回复。 */
export const IngestForumDigestSchema = z.object({
  kind: DigestAreaSchema,
});
export type IngestForumDigestInput = z.infer<typeof IngestForumDigestSchema>;

/** 内容倾向：关键词规则的产物，只用于界面标签，不参与筛选。 */
export type DigestTone = "ask" | "advise";

/** 一条入选的精选回复。 */
export interface DigestEntry {
  id: string;
  questionId: string;
  /** 所属问题，作为上下文展示。 */
  questionTitle: string;
  /** 回复正文（压平空白、不截断）；候选列表按两行省略显示。 */
  excerpt: string;
  authorName: string;
  area: DigestArea;
  createdAt: string;
  upvotes: number;
  answerCount: number;
  views: number;
  tone: DigestTone;
  href: string;
  /** 命中的判据，逐条展示「为什么是它」。 */
  criteria: string[];
  /** 该目标的历史净反馈分（采纳 - 未采纳）；无反馈时不出现。 */
  feedbackScore?: number;
}

/** 某一区的精选结果：入选条目 + 参与排序的候选，供演示筛选过程。 */
export interface DigestHighlight {
  area: DigestArea;
  /** 窗口内该区达到最低赞门槛的回复数。 */
  candidates: number;
  /** 按赞数降序的前 3 条，界面用它展示「最高赞是怎么选出来的」。 */
  ranked: DigestEntry[];
  /** 最终入选（最多 1 条）。 */
  entry: DigestEntry | null;
}

/** 抓取漏斗：每个阶段的数量都能在界面上对上，不是装饰性数字。 */
export interface DigestFunnel {
  answersScanned: number;
  answersInWindow: number;
  courseCandidates: number;
  platformCandidates: number;
  chatExcluded: number;
  courseSelected: number;
  platformSelected: number;
}

/** 规则口径回显：界面直接展示它，不另抄一份。 */
export interface DigestRules {
  windowHours: number;
  minUpvotes: number;
  /** 排序与取值口径的人类可读描述。 */
  selectionRule: string;
  courseLabel: string;
  platformLabel: string;
  chatPolicy: string;
}

/** GET /api/forum/digest 的响应。 */
export interface ForumDigestResponse {
  fetchedAt: string;
  since: string;
  windowHours: number;
  /** true = 命中服务端 10 分钟缓存，不是本次现算。 */
  cached: boolean;
  funnel: DigestFunnel;
  highlights: Record<DigestArea, DigestHighlight>;
  rules: DigestRules;
  /** 两区的采纳概况：飞轮回流的可见证据，与预览一次下发。 */
  feedback: Record<DigestArea, DigestFeedbackSummary>;
}

/** POST /api/forum/digest 的响应。 */
export interface IngestForumDigestResponse {
  status: "ok";
  /** 源素材落在哪里（相对仓库根）。 */
  source: string;
  /** wiki 页面落在哪里（相对 wiki 根）。 */
  target: string;
  /** 入选条目数，便于界面反馈。 */
  entryCount: number;
  message: string;
}
