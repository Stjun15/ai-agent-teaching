/**
 * 账号展示资料（昵称 + 头像）的 HTTP 契约
 *
 * 边界
 * ----
 * 这里只改**展示名** `nickname`，不改登录名 `username`。登录账号决定身份与
 * 数据归属，改名不该影响登录；界面上也会写明这一点。
 *
 * 头像接受前端压缩后的 data URL，不接受任意外链 —— 外链会引入第三方请求、
 * 追踪与加载失败，而这是本地演示站。
 */

import { z } from "zod";

/** 前端压到 512px JPEG 后通常 < 100 KB；2 MB 是宽松上限，防恶意灌库。 */
const AVATAR_MAX_LENGTH = 2_000_000;

const AvatarSchema = z
  .string()
  .max(AVATAR_MAX_LENGTH, "头像过大，请先压缩。")
  .regex(
    /^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$/,
    "头像必须是 PNG / JPEG / WebP 的 data URL。",
  );

/** PUT /api/student/account 请求体。 */
export const UpdateAccountSchema = z.object({
  nickname: z
    .string()
    .trim()
    .min(1, "用户名不能为空。")
    .max(24, "用户名最多 24 个字符。"),
  avatar: AvatarSchema.nullable().optional(),
});
export type UpdateAccountInput = z.infer<typeof UpdateAccountSchema>;

/** GET / PUT /api/student/account 响应。 */
export interface AccountResponse {
  studentId: string;
  nickname: string;
  /** null = 未设置头像，界面回退首字母占位。 */
  avatar: string | null;
}
