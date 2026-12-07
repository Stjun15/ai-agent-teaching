"use client";

/**
 * 已发布图片的展示条：问题正文与回答正文共用。
 *
 * 图片走 /api/forum/images/[id] 单独取，只有已绑定的 id 能读到；
 * 缩略图点击打开原图。这里不写 dangerouslySetInnerHTML —— 图片 URL 由
 * 服务端生成的 UUID 拼出，用户无法注入任意 src。
 */

import type { ForumImageMeta } from "@/schemas";

export function ImageGallery({
  images,
}: {
  images: readonly ForumImageMeta[];
}) {
  if (images.length === 0) return null;

  return (
    <div className="mt-4 flex flex-wrap gap-3">
      {images.map((image, index) => (
        <a
          key={image.id}
          href={`/api/forum/images/${image.id}`}
          target="_blank"
          rel="noreferrer"
          aria-label={`查看图片 ${index + 1} 原图`}
          className="block overflow-hidden rounded-lg border border-rule bg-muted transition-opacity hover:opacity-80"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src={`/api/forum/images/${image.id}`}
            alt={`附件图片 ${index + 1}`}
            loading="lazy"
            className="max-h-56 w-auto max-w-full object-contain"
          />
        </a>
      ))}
    </div>
  );
}
