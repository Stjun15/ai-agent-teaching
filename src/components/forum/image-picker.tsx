"use client";

/**
 * 论坛图片选择器：提问与回答共用
 *
 * 选图时先上传到 /api/forum/images 拿待绑定 id，提交正文时把 id 一起带上；
 * repository 在同一次事务里绑定归属。选了图但没发帖的，由服务端定时清理。
 *
 * 上传前用与服务端同一份 `validateForumImage` 校验（magic bytes + 2MB），
 * 避免用户选完一整批才被后端逐张拒绝。缩略图用 URL.createObjectURL，
 * 而不是已上传的 API 地址 —— 未绑定图片读接口会拒绝，本地预览更直接。
 */

import * as React from "react";
import { ImagePlus, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError, apiUpload } from "@/lib/client-api";
import {
  FORUM_IMAGE_ACCEPT,
  FORUM_IMAGE_MAX_PER_POST,
  validateForumImage,
} from "@/lib/forum-images";
import type { ForumImageMeta } from "@/schemas";

interface UploadedImage extends ForumImageMeta {
  previewUrl: string;
}

export function ImagePicker({
  images,
  onChange,
  onError,
  disabled = false,
}: {
  /** 已上传图片的 id 列表（表单提交用）。 */
  images: readonly string[];
  onChange: (ids: string[]) => void;
  onError: (message: string) => void;
  disabled?: boolean;
}) {
  const [details, setDetails] = React.useState<UploadedImage[]>([]);
  const [uploading, setUploading] = React.useState(false);
  const inputRef = React.useRef<HTMLInputElement>(null);
  const detailsRef = React.useRef<UploadedImage[]>([]);

  React.useEffect(() => {
    detailsRef.current = details;
  }, [details]);

  // 组件卸载时回收本地预览 URL（否则大图会一直占着内存）。
  React.useEffect(
    () => () => {
      for (const image of detailsRef.current)
        URL.revokeObjectURL(image.previewUrl);
    },
    [],
  );

  const addFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    onError("");
    const room = FORUM_IMAGE_MAX_PER_POST - images.length;
    if (room <= 0) {
      onError(`最多附带 ${FORUM_IMAGE_MAX_PER_POST} 张图片。`);
      return;
    }

    const files = Array.from(fileList).slice(0, room);
    const accepted: Array<{ file: File; previewUrl: string }> = [];
    for (const file of files) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const invalid = validateForumImage(file, bytes);
      if (invalid) {
        onError(`${file.name}：${invalid}`);
        continue;
      }
      accepted.push({ file, previewUrl: URL.createObjectURL(file) });
    }
    if (accepted.length === 0) return;

    setUploading(true);
    const nextIds: string[] = [];
    const nextDetails: UploadedImage[] = [];
    try {
      for (const { file, previewUrl } of accepted) {
        const form = new FormData();
        form.set("file", file);
        try {
          const result = await apiUpload<{ image: ForumImageMeta }>(
            "/api/forum/images",
            form,
          );
          nextIds.push(result.image.id);
          nextDetails.push({ ...result.image, previewUrl });
        } catch (cause) {
          URL.revokeObjectURL(previewUrl);
          onError(`${file.name}：${apiMessage(cause)}`);
        }
      }
      if (nextIds.length > 0) {
        onChange([...images, ...nextIds]);
        setDetails((current) => [...current, ...nextDetails]);
      }
    } finally {
      setUploading(false);
      if (inputRef.current) inputRef.current.value = "";
    }
  };

  const remove = (index: number) => {
    const target = details[index];
    if (target) URL.revokeObjectURL(target.previewUrl);
    setDetails((current) => current.filter((_, i) => i !== index));
    onChange(images.filter((_, i) => i !== index));
  };

  return (
    <div>
      <input
        ref={inputRef}
        type="file"
        accept={FORUM_IMAGE_ACCEPT}
        multiple
        className="hidden"
        aria-label="选择图片"
        onChange={(event) => void addFiles(event.target.files)}
      />
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={
            disabled || uploading || images.length >= FORUM_IMAGE_MAX_PER_POST
          }
          onClick={() => inputRef.current?.click()}
        >
          <ImagePlus />
          {uploading ? "上传中…" : "添加图片"}
        </Button>
        <span className="text-sm text-muted-foreground">
          {images.length} / {FORUM_IMAGE_MAX_PER_POST} 张 · PNG/JPG/WebP/GIF ·
          单张 ≤2MB
        </span>
      </div>

      {details.length > 0 ? (
        <div className="mt-3 flex flex-wrap gap-3">
          {details.map((image, index) => (
            <div
              key={image.id}
              className="relative size-20 overflow-hidden rounded-md border border-rule bg-muted"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={image.previewUrl}
                alt={`待发布的图片 ${index + 1}`}
                className="size-full object-cover"
              />
              <button
                type="button"
                aria-label={`移除图片 ${index + 1}`}
                disabled={disabled}
                onClick={() => remove(index)}
                className="absolute top-0 right-0 rounded-bl-md bg-background/90 p-0.5 text-foreground hover:text-destructive-ink"
              >
                <X className="size-3.5" />
              </button>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

function apiMessage(cause: unknown): string {
  return cause instanceof ApiError
    ? cause.message
    : cause instanceof Error
      ? cause.message
      : String(cause);
}
