"use client";

/**
 * 设置页「个人资料」区：编辑展示用户名与头像
 *
 * 只改 nickname 与 avatar，不改登录名 —— 登录名决定记录归属，演示时改名
 * 不该把账号弄丢。保存成功后同步浏览器里的身份展示信息，顶栏即时刷新。
 */

import * as React from "react";
import { Camera, Loader2, Save, UserRound } from "lucide-react";

import { notifyAuthChanged } from "@/components/layout/user-menu";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, apiGet, apiPut } from "@/lib/client-api";
import { isAbortError } from "@/lib/sse";
import { cn } from "@/lib/utils";
import type { AccountResponse } from "@/schemas";

const USERNAME_STORAGE_KEY = "ai-teaching:currentUsername";
const AVATAR_STORAGE_KEY = "ai-teaching:avatar";

function browserStorage(): Storage | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 压到 512px JPEG，避免把几 MB 的手机照片塞进 SQLite。 */
async function compressImage(file: File): Promise<string> {
  const bitmap = await createImageBitmap(file);
  try {
    const maxSide = 512;
    const scale = Math.min(1, maxSide / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error("浏览器不支持图片压缩。");
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);

    const blob = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (value) =>
          value ? resolve(value) : reject(new Error("图片压缩失败。")),
        "image/jpeg",
        0.82,
      );
    });
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(new Error("读取图片失败。"));
      reader.readAsDataURL(blob);
    });
  } finally {
    bitmap.close();
  }
}

type LoadState =
  | { status: "loading" }
  | { status: "ready"; savedNickname: string; savedAvatar: string | null }
  | { status: "error"; message: string };

export function AccountProfile() {
  const [load, setLoad] = React.useState<LoadState>({ status: "loading" });
  const [nickname, setNickname] = React.useState("");
  const [avatar, setAvatar] = React.useState<string | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);
  const fileRef = React.useRef<HTMLInputElement>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    void apiGet<AccountResponse>(
      "/api/student/account",
      controller.signal,
    ).then(
      (account) => {
        setNickname(account.nickname);
        setAvatar(account.avatar);
        setLoad({
          status: "ready",
          savedNickname: account.nickname,
          savedAvatar: account.avatar,
        });
      },
      (cause: unknown) => {
        if (isAbortError(cause)) return;
        setLoad({
          status: "error",
          message: cause instanceof ApiError ? cause.message : String(cause),
        });
      },
    );
    return () => controller.abort();
  }, []);

  const chooseAvatar = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ): Promise<void> => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setError(null);
    setMessage(null);
    try {
      setAvatar(await compressImage(file));
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  };

  /** 当前输入与上次保存值不同才算「有改动」，否则禁用保存（避免空点）。 */
  const dirty =
    load.status === "ready" &&
    (nickname.trim() !== load.savedNickname ||
      (avatar ?? "") !== (load.savedAvatar ?? ""));

  const save = async (): Promise<void> => {
    setSaving(true);
    setError(null);
    setMessage(null);
    try {
      const result = await apiPut<AccountResponse>("/api/student/account", {
        nickname,
        avatar,
      });
      const storage = browserStorage();
      storage?.setItem(USERNAME_STORAGE_KEY, result.nickname);
      if (result.avatar) {
        storage?.setItem(AVATAR_STORAGE_KEY, result.avatar);
      } else {
        storage?.removeItem(AVATAR_STORAGE_KEY);
      }
      // 顶栏订阅这个事件，改名/换头像后立即重读本地身份。
      notifyAuthChanged();
      setNickname(result.nickname);
      setAvatar(result.avatar);
      setLoad({
        status: "ready",
        savedNickname: result.nickname,
        savedAvatar: result.avatar,
      });
      setMessage("已保存，顶栏显示已更新。");
    } catch (cause) {
      setError(cause instanceof ApiError ? cause.message : String(cause));
    } finally {
      setSaving(false);
    }
  };

  if (load.status === "loading") {
    return <p className="text-sm text-muted-foreground">正在读取个人资料…</p>;
  }
  if (load.status === "error") {
    return (
      <p className="text-sm leading-relaxed text-destructive-ink">
        读取个人资料失败：{load.message}
      </p>
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          aria-label="更换头像"
          className="group relative flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-full border border-rule bg-muted text-xl text-muted-foreground transition-colors hover:border-primary-strong"
        >
          {avatar ? (
            // data URL 来自本地压缩，不是外链；不使用 next/image 以避免优化器拦截。
            // eslint-disable-next-line @next/next/no-img-element
            <img src={avatar} alt="头像" className="size-full object-cover" />
          ) : (
            <UserRound className="size-7" aria-hidden />
          )}
          <span className="absolute inset-0 flex items-center justify-center bg-foreground/50 text-background opacity-0 transition-opacity group-hover:opacity-100">
            <Camera className="size-5" aria-hidden />
          </span>
        </button>
        <div className="min-w-0">
          <p className="text-sm font-medium">头像</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            点圆形头像上传，自动压缩到 512px 存本地。
          </p>
          <input
            ref={fileRef}
            type="file"
            accept="image/png,image/jpeg,image/webp"
            className="hidden"
            onChange={(event) => void chooseAvatar(event)}
          />
          {avatar ? (
            <button
              type="button"
              onClick={() => {
                setAvatar(null);
                setMessage(null);
              }}
              className="mt-1 text-xs text-muted-foreground underline-offset-2 hover:text-destructive-ink hover:underline"
            >
              移除头像
            </button>
          ) : null}
        </div>
      </div>

      <div className="flex flex-col gap-1.5">
        <label htmlFor="account-nickname" className="text-sm font-medium">
          用户名
        </label>
        <Input
          id="account-nickname"
          value={nickname}
          maxLength={24}
          onChange={(event) => {
            setNickname(event.target.value);
            setMessage(null);
          }}
          placeholder="输入显示名"
        />
        <p className="text-xs text-muted-foreground">
          这是顶栏和讨论区显示的名字。登录账号不变，下次仍用原账号登录。
        </p>
      </div>

      <div className="flex items-center gap-3">
        <Button
          type="button"
          size="sm"
          onClick={() => void save()}
          disabled={saving || nickname.trim().length === 0 || !dirty}
        >
          {saving ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Save className="size-4" />
          )}
          {saving ? "保存中…" : "保存资料"}
        </Button>
        {message ? (
          <span role="status" className="text-sm text-ok-ink">
            {message}
          </span>
        ) : !dirty ? (
          <span className="text-xs text-muted-foreground">
            已是最新，改名字或换头像后可保存
          </span>
        ) : null}
      </div>

      {error ? (
        <p className={cn("text-sm leading-relaxed text-destructive-ink")}>
          {error}
        </p>
      ) : null}
    </div>
  );
}
