/**
 * 论坛图片的浏览器安全规则
 *
 * 这个文件刻意不 import 任何服务端模块：上传前的前端校验、上传时的服务端
 * 校验、单测断言三处共用同一份常量与嗅探函数，避免「前端放行、服务端拒绝」
 * 这种只在真机上传时才暴露的分歧。
 *
 * 为什么按 magic bytes 而不是信 `file.type`
 * ----------------------------------------
 * 浏览器上报的 MIME 来自扩展名，改个后缀就能把 SVG / HTML 伪装成 PNG。
 * SVG 尤其危险：浏览器直接打开 `<img>` 里的 SVG 不会执行脚本，但本项目的
 * 图片走独立 API 路由返回，一旦按声明类型把 HTML 标成 image/svg+xml，
 * 就是一次存储型 XSS。只放行四种位图并按文件头复核，是最省事的防线。
 */

export const FORUM_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
export const FORUM_IMAGE_MAX_PER_POST = 3;
export const FORUM_IMAGE_ACCEPT = "image/png,image/jpeg,image/webp,image/gif";

export const FORUM_IMAGE_MIMES = [
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/gif",
] as const;

export type ForumImageMime = (typeof FORUM_IMAGE_MIMES)[number];

function startsWith(bytes: Uint8Array, prefix: number[]): boolean {
  if (bytes.length < prefix.length) return false;
  return prefix.every((value, index) => bytes[index] === value);
}

/** 按文件头判定图片类型；不支持或截断的文件返回 null。 */
export function detectForumImageMime(bytes: Uint8Array): ForumImageMime | null {
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))
    return "image/png";
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) return "image/jpeg";
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    startsWith(bytes.subarray(8, 12), [0x57, 0x45, 0x42, 0x50])
  )
    return "image/webp";
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) return "image/gif";
  return null;
}

/** 上传前的形状校验：单张大小 + 文件头都合格才发请求。 */
export function validateForumImage(
  file: File,
  bytes: Uint8Array,
): string | null {
  if (bytes.byteLength > FORUM_IMAGE_MAX_BYTES) return "单张图片最多 2MB。";
  if (!detectForumImageMime(bytes))
    return "只支持 PNG / JPEG / WebP / GIF 图片。";
  if (file.size !== bytes.byteLength) return "图片读取不完整，请重试。";
  return null;
}
