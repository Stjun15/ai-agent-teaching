/**
 * 论坛的 HTTP 契约
 *
 * 输入用 Zod 在路由边界校验（铁律 2 的输入侧）；响应是普通 TS 接口，
 * 服务端 repository 与客户端组件共用同一份形状，字段改名会在编译期暴露。
 *
 * 为什么不在 schemas/api.ts 里追加
 * ------------------------------
 * 那份文件逐字实现设计文档的 7 个 schema，改动它会让「文档 ↔ 代码」
 * 的对应关系失真。论坛是本轮新增功能，单独成文件，再从 index 出口统一导出。
 */

import { z } from "zod";

import {
  FORUM_IMAGE_MAX_PER_POST,
  type ForumImageMime,
} from "@/lib/forum-images";

/** 图片附件 id 的形状：服务端生成 uuid，客户端只回传已上传的 id。 */
const ForumImageIdsSchema = z
  .array(z.string().uuid("图片 id 不合法"))
  .max(FORUM_IMAGE_MAX_PER_POST, "最多附带 3 张图片")
  .default([]);

/** 论坛分区：课程讨论 / 平台讨论 / 闲聊。它是路由契约（?area=...），不是标签。 */
export const FORUM_AREAS = ["course", "platform", "chat"] as const;
export const ForumAreaSchema = z.enum(FORUM_AREAS).catch("course");
export type ForumArea = z.infer<typeof ForumAreaSchema>;

/** 分区的中文名，页面、详情返回链接与提示文案共用一份。 */
export const FORUM_AREA_LABELS: Record<ForumArea, string> = {
  course: "课程讨论区",
  platform: "平台讨论区",
  chat: "闲聊区",
};

/** 创建新问题。标题与正文都设下限：只写「help」的问题无法被回答。 */
export const CreateForumQuestionSchema = z.object({
  title: z
    .string()
    .trim()
    .min(6, "标题至少 6 个字")
    .max(120, "标题最多 120 个字"),
  body: z
    .string()
    .trim()
    .min(10, "描述至少 10 个字")
    .max(4000, "描述最多 4000 个字"),
  tags: z
    .array(z.string().trim().min(1).max(16))
    .max(5, "最多 5 个标签")
    .default([]),
  /**
   * 讲页发起的提问归属到该讲。形状校验只挡乱写；「讲次是否真的存在」
   * 由路由用 wiki 的模块表确认，避免把问题塞进一个不存在的讨论区。
   */
  moduleId: z
    .string()
    .regex(/^[a-z0-9][a-z0-9-]{0,63}$/, "讲次 id 不合法")
    .nullish(),
  /** 发帖时选择的分区。默认课程讨论区；平台/闲聊区不带讲次。 */
  area: ForumAreaSchema.default("course"),
  /** 已上传到论坛、尚未挂载的图片 id；写入时由服务端校验归属与数量。 */
  imageIds: ForumImageIdsSchema,
});

/**
 * 写回答：1~300 字。
 *
 * 上限 300 是产品决定 —— 一屏能读完的回答才适合这个站点；下限只挡空串，
 * 「同上」「+1」这类灌水交给赞同按钮表达，不再用 10 字门槛逼学生凑字数。
 */
export const CreateForumAnswerSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, "回答至少 1 个字")
    .max(300, "回答最多 300 个字"),
  imageIds: ForumImageIdsSchema,
});

/**
 * 写评论：1~200 字，纯文字（不带图片）。
 *
 * 比回答更短 —— 评论是补充、追问或纠正，一屏内能读完才不会被当成第二条回答。
 * parentId 非空 = 对某条顶层评论的回复；为空/缺省 = 直接评论这条回答。
 * 「parent 必须属于同一回答且本身是顶层」由 repository 校验，schema 只管形状。
 */
export const CreateForumCommentSchema = z.object({
  body: z
    .string()
    .trim()
    .min(1, "评论至少 1 个字")
    .max(200, "评论最多 200 个字"),
  parentId: z.string().min(1).nullish(),
});

export type CreateForumQuestionInput = z.infer<
  typeof CreateForumQuestionSchema
>;
export type CreateForumAnswerInput = z.infer<typeof CreateForumAnswerSchema>;
export type CreateForumCommentInput = z.infer<typeof CreateForumCommentSchema>;

/** 「最新 / 热榜」排序；标签与关键词筛选都在服务端完成。 */
export const ForumSortSchema = z.enum(["new", "hot"]).catch("new");

/** 图片的展示信息。bytes 不进 JSON，只能经 /api/forum/images/[id] 取。 */
export interface ForumImageMeta {
  id: string;
  mime: ForumImageMime;
  byteSize: number;
}

export interface ForumQuestionSummary {
  id: string;
  title: string;
  excerpt: string;
  tags: string[];
  authorName: string;
  createdAt: string;
  answerCount: number;
  upvotes: number;
  views: number;
  /** true = 初始化时种入的示例讨论，界面上要标出来。 */
  isSeed: boolean;
  /** 所属讲次；null = 不限定讲次。每一讲有一个 moduleId 等于其 id 的专属帖。 */
  moduleId: string | null;
  /** 所属讨论区。 */
  area: ForumArea;
  /** 图片数量。列表只显示缩略图数量，不把二进制塞进列表响应。 */
  imageCount: number;
}

export interface ForumTagStat {
  name: string;
  count: number;
}

export interface ForumListResponse {
  questions: ForumQuestionSummary[];
  tags: ForumTagStat[];
  total: number;
}

/** 回答下的评论。parentId 为 null = 顶层；否则 = 回复某条顶层评论（只做两层）。 */
export interface ForumComment {
  id: string;
  answerId: string;
  parentId: string | null;
  authorName: string;
  body: string;
  upvotes: number;
  /** 当前登录学生是否已赞。 */
  voted: boolean;
  /** 当前登录学生是否是作者（只有作者能删自己的评论）。 */
  canDelete: boolean;
  createdAt: string;
}

export interface ForumAnswer {
  id: string;
  authorName: string;
  body: string;
  images: ForumImageMeta[];
  upvotes: number;
  /** 当前登录学生是否已赞。 */
  voted: boolean;
  /** 当前登录学生是否是作者（只有作者能删自己的回答）。 */
  canDelete: boolean;
  createdAt: string;
  /** 这条回答下的评论（按时间正序，含楼中楼回复）。 */
  comments: ForumComment[];
}

export interface ForumCommentVoteResult {
  commentId: string;
  upvotes: number;
  voted: boolean;
}

/** 删除评论的结果：`deletedIds` 含被删评论本身与其下全部回复（删顶层时级联）。 */
export interface ForumCommentDeleteResult {
  deletedIds: string[];
}

/** 删除回答的结果：连带清掉其下全部评论（含回复），`deletedCommentIds` 供前端清理状态。 */
export interface ForumAnswerDeleteResult {
  answerId: string;
  deletedCommentIds: string[];
}

export interface ForumQuestionDetail extends Omit<
  ForumQuestionSummary,
  "excerpt" | "imageCount"
> {
  body: string;
  images: ForumImageMeta[];
  answers: ForumAnswer[];
}

export interface ForumVoteResult {
  answerId: string;
  upvotes: number;
  voted: boolean;
}
