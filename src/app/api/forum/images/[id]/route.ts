/**
 * GET /api/forum/images/[id] —— 直出已绑定图片的二进制
 *
 * 为什么不做鉴权
 * --------------
 * `<img src>` 没法带自定义请求头，而论坛内容本身对登录学生开放：图片一旦
 * 绑定到问题 / 回答，就与正文同 visibility，不再额外设一道无法在 img 标签
 * 上使用的门槛。未绑定图片 repository 直接拒绝，所以"猜 UUID 看未发布截图"
 * 这条路不通。缓存设为不可变：id 是 UUID，内容永不覆盖。
 */

import { jsonError } from "@/lib/api-error";
import { forumImageDb } from "@/lib/db";
import { validForumId } from "@/lib/forum-api";

export const runtime = "nodejs";

type RouteContext = { params: Promise<{ id: string }> };

export async function GET(
  _request: Request,
  context: RouteContext,
): Promise<Response> {
  const { id } = await context.params;
  if (!validForumId(id)) return jsonError("INVALID_INPUT", "图片 id 不合法。");

  try {
    const image = forumImageDb.getBound(id);
    if (!image) return jsonError("NOT_FOUND", "图片不存在或尚未发布。");
    return new Response(new Uint8Array(image.bytes), {
      headers: {
        "Content-Type": image.mime,
        "Cache-Control": "public, max-age=31536000, immutable",
        "X-Content-Type-Options": "nosniff",
        "Content-Length": String(image.bytes.byteLength),
      },
    });
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
