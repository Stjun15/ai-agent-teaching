/**
 * POST /api/forum/images —— 上传一张论坛图片，返回待绑定 id
 *
 * 为什么单独一步上传
 * ------------------
 * 表单是「先选图、后发帖」。上传先落库为未绑定行，发帖 / 回答时把 id 放进
 * JSON 请求体，由 repository 在同一个事务里绑定归属。这样正文和图片要么
 * 一起成功、要么一起回滚，不会出现「图传了但帖子没发出去」的孤儿展示。
 *
 * 校验边界
 * --------
 * 身份与限流走论坛写入口径；大小与 magic bytes 双查（前端也会查一遍，
 * 但前端的校验永远不能当安全边界）。上传完顺手清一小时前的未绑定图。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { forumImageDb, ForumImageError } from "@/lib/db";
import { validateForumImage } from "@/lib/forum-images";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import type { ForumImageMeta } from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const limited = enforceRateLimit(auth.student.id, "forum-write");
  if (limited) return limited;

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError("INVALID_INPUT", "请求体不是合法的表单数据。");
  }

  const file = form.get("file");
  if (!(file instanceof File))
    return jsonError("INVALID_INPUT", "缺少要上传的图片文件。");

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(await file.arrayBuffer());
  } catch {
    return jsonError("INVALID_INPUT", "图片读取失败，请重试。");
  }

  const invalid = validateForumImage(file, bytes);
  if (invalid) return jsonError("INVALID_INPUT", invalid);

  try {
    forumImageDb.purgeOrphans();
    const image: ForumImageMeta = forumImageDb.create(auth.student.id, bytes);
    return Response.json({ image }, { status: 201 });
  } catch (error) {
    if (error instanceof ForumImageError)
      return jsonError("INVALID_INPUT", error.message);
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
