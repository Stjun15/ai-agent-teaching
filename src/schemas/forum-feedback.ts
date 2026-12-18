/**
 * 平台进化的采纳反馈契约（数据飞轮的回流信号）
 *
 * 边界
 * ----
 * 请求只带「哪一区 + 哪条入选回复 + 采纳与否 + 建议标题与目标」，
 * 身份由服务端从请求头解析，客户端不能以 `studentId` 字段冒名。
 * 反馈是**用户显式确认**的信号：生成了建议文档、甚至归档成教学备选，
 * 都不等于被采纳，所以这里不接受「自动采纳」这类状态。
 */

import { z } from "zod";

import { DigestAreaSchema, type DigestArea } from "./forum-digest";

/** 采纳 = 建议已被用进讲稿/平台；未采纳 = 看过但不采用。 */
export const DigestFeedbackStatusSchema = z.enum(["adopted", "rejected"]);
export type DigestFeedbackStatus = z.infer<typeof DigestFeedbackStatusSchema>;

/** 效果：采纳后同类反馈是否变化。未填时为 null，不猜测。 */
export const DigestFeedbackEffectSchema = z.enum([
  "improved",
  "unchanged",
  "declined",
]);
export type DigestFeedbackEffect = z.infer<typeof DigestFeedbackEffectSchema>;

export const FEEDBACK_STATUS_LABELS: Record<DigestFeedbackStatus, string> = {
  adopted: "已采纳",
  rejected: "未采纳",
};

export const FEEDBACK_EFFECT_LABELS: Record<DigestFeedbackEffect, string> = {
  improved: "有改善",
  unchanged: "无变化",
  declined: "变差",
};

/** 一条落库的反馈（与 `digest_feedback` 表一一对应）。 */
export interface DigestFeedbackRecord {
  id: string;
  answerId: string | null;
  questionId: string | null;
  kind: DigestArea;
  studentId: string;
  status: DigestFeedbackStatus;
  effect: DigestFeedbackEffect | null;
  suggestionTitle: string;
  target: string;
  createdAt: string;
  updatedAt: string;
}

/** 某区的采纳概况，随预览接口一起下发，界面不必再发一次请求。 */
export interface DigestFeedbackSummary {
  adopted: number;
  rejected: number;
  total: number;
  /** 最近一次反馈时间，null = 还没有反馈。 */
  lastAt: string | null;
}

/** 排序调权用的聚合信号：按所属问题聚合净反馈。 */
export interface FeedbackSignal {
  questionId: string;
  /** adopted 数 - rejected 数，正数表示这类问题被验证过有效。 */
  score: number;
  samples: number;
}

/** 历史建议：进入下一轮提示词与归档 Markdown 的最小字段。 */
export interface HistoryAdvice {
  title: string;
  target: string;
  status: DigestFeedbackStatus;
  effect: DigestFeedbackEffect | null;
  answerId: string | null;
  createdAt: string;
}

/** POST /api/forum/digest/feedback 请求体。 */
export const DigestFeedbackRequestSchema = z.object({
  kind: DigestAreaSchema,
  answerId: z.string().min(1).max(64),
  questionId: z.string().min(1).max(64),
  status: DigestFeedbackStatusSchema,
  effect: DigestFeedbackEffectSchema.nullable().optional(),
  suggestionTitle: z.string().min(2).max(120),
  target: z.string().min(2).max(120),
});
export type DigestFeedbackRequest = z.infer<typeof DigestFeedbackRequestSchema>;

/** 采纳时自动归档的回执。 */
export interface DigestFeedbackArchive {
  source: string;
  target: string;
  message: string;
}

/** POST /api/forum/digest/feedback 响应。 */
export interface DigestFeedbackResponse {
  kind: DigestArea;
  record: DigestFeedbackRecord;
  summary: DigestFeedbackSummary;
  /** 仅 status=adopted 时存在；归档失败时省略，不影响反馈落库。 */
  archive?: DigestFeedbackArchive;
}
