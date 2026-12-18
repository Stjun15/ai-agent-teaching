/**
 * 平台进化 → 建议文档的 HTTP 契约
 *
 * 边界
 * ----
 * 请求只带「生成哪一区的文档」，**不带评论正文** —— 评论由服务端从当前精选窗口
 * 现取，避免客户端塞入任意文本诱导模型（提示注入）。模型只负责输出结构化建议
 * （Zod 校验），文档由服务端按固定模板拼成 Markdown；模型失败时由规则式兜底
 * 接管，并明确标记 `usedFallback`，不把兜底冒充模型判断。
 */

import { z } from "zod";

import {
  DigestAreaSchema,
  type DigestArea,
  type DigestEntry,
} from "./forum-digest";

/** 建议优先级。模型必须给出，界面按高→低排序展示。 */
export const AdvicePrioritySchema = z.enum(["high", "medium", "low"]);
export type AdvicePriority = z.infer<typeof AdvicePrioritySchema>;

export const ADVICE_PRIORITY_LABELS: Record<AdvicePriority, string> = {
  high: "高",
  medium: "中",
  low: "低",
};

/** 单条可执行的优化建议。 */
export const AdviceItemSchema = z.object({
  /** 一句话标题。 */
  title: z.string().min(2).max(60),
  /** 具体怎么做，不能是「建议优化」这类空话。 */
  detail: z.string().min(10).max(300),
  /** 落到哪一讲 / 哪个页面 / 哪个功能。 */
  target: z.string().min(2).max(120),
  /** 依据来自评论的哪句话，便于人工复核。 */
  evidence: z.string().min(2).max(160),
  priority: AdvicePrioritySchema,
});
export type AdviceItem = z.infer<typeof AdviceItemSchema>;

/** 模型的完整输出。最多 3 条，强迫它排序而不是罗列。 */
export const ForumAdviceSchema = z.object({
  summary: z.string().min(10).max(240),
  suggestions: z.array(AdviceItemSchema).min(1).max(3),
});
export type ForumAdvice = z.infer<typeof ForumAdviceSchema>;

/** POST /api/forum/digest/advice 请求体。 */
export const ForumAdviceRequestSchema = z.object({
  kind: DigestAreaSchema,
});
export type ForumAdviceRequest = z.infer<typeof ForumAdviceRequestSchema>;

/** 两个区产出的文档标题：课程区是《教学文档优化建议》，平台区是《平台修改建议文档》。 */
export const ADVICE_DOC_TITLES: Record<DigestArea, string> = {
  course: "教学文档优化建议",
  platform: "平台修改建议文档",
};

/** 模型生成的完整建议文档：页面展示与「复制 / 下载 .md」都用这一份。 */
export interface AdviceDocument {
  /** 文档标题（不带书名号），与 `ADVICE_DOC_TITLES` 同源。 */
  title: string;
  /** 下载文件名，如 `教学文档优化建议-2026-12-17.md`。 */
  filename: string;
  /** 完整 Markdown 正文。 */
  markdown: string;
}

/** POST /api/forum/digest/advice 响应。 */
export interface ForumAdviceResponse {
  kind: DigestArea;
  /** 模型实际读到的入选评论（服务端现取，不是客户端传的）。 */
  entry: DigestEntry | null;
  advice: ForumAdvice | null;
  /** 建议文档；模型与兜底都成功时必有值，仅 `advice` 为空时为 null。 */
  document: AdviceDocument | null;
  /** 本次生成的时刻（ISO），文档抬头与文件名日期都取它。 */
  generatedAt: string;
  /** true = 规则兜底，不是模型输出。 */
  usedFallback: boolean;
  model: string;
  tokens: { input: number; output: number };
  durationMs: number;
  attempts: number;
  error?: string;
}
