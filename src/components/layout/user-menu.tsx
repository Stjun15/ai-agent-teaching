"use client";

/**
 * 顶栏右上角「个人信息」菜单
 *
 * 判别逻辑：
 *   - 有 JWT 令牌 → 视为已登录 → 显示用户名、修改密码、退出登录
 *   - 无 JWT 令牌 → 显示「登录」按钮
 *
 * 与 client-identity.ts 的 token 体系对接，不再依赖 localStorage 账号数组。
 */

import * as React from "react";
import { useSyncExternalStore } from "react";
import { ChevronDown, KeyRound, LogOut, User as UserIcon } from "lucide-react";

import {
  clearAuthToken as clearToken,
  clearStudentId,
  currentAuthToken as getToken,
} from "@/lib/client-identity";
import { useSessionStore } from "@/stores/session";
import { cn } from "@/lib/utils";

const USERNAME_STORAGE_KEY = "ai-teaching:currentUsername";
const AVATAR_STORAGE_KEY = "ai-teaching:avatar";

function browserStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 显示名与头像一起读：改名换头像永远同时发生，分成两个订阅没必要。 */
interface Identity {
  username: string | null;
  avatar: string | null;
}

function readIdentity(): Identity {
  const storage = browserStorage();
  if (!storage) return { username: null, avatar: null };
  const raw = storage.getItem(USERNAME_STORAGE_KEY);
  const avatar = storage.getItem(AVATAR_STORAGE_KEY);
  return {
    username: raw && raw.length > 0 ? raw : null,
    avatar: avatar && avatar.length > 0 ? avatar : null,
  };
}

// 快照必须是稳定引用：每次返回新对象会让 useSyncExternalStore 无限重渲染
// （本仓库 zustand v5 踩过同款坑）。值不变时复用上一个对象。
let _identityCache: Identity | null = null;
function identitySnapshot(): Identity {
  const next = readIdentity();
  if (
    _identityCache !== null &&
    _identityCache.username === next.username &&
    _identityCache.avatar === next.avatar
  ) {
    return _identityCache;
  }
  _identityCache = next;
  return next;
}

function subscribeIdentity(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener("auth:changed", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("auth:changed", onChange);
  };
}

// useSyncExternalStore 读当前登录状态
let _tokenCache: { val: boolean } | null = null;
function tokenSnapshot(): boolean {
  const v = getToken() !== null;
  if (_tokenCache !== null && _tokenCache.val === v) return _tokenCache.val;
  _tokenCache = { val: v };
  return v;
}
function subscribeToken(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener("auth:changed", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("auth:changed", onChange);
  };
}

/**
 * 是否已水合（客户端渲染阶段）。
 *
 * 服务端快照必须与首帧客户端快照一致，否则 React 会保留服务端渲染的 DOM ——
 * 现象是顶栏只显示一个未登录图标，但 localStorage 里明明有账号（曾实测）。
 * 所以统一约定：**服务端一律按「未登录」渲染**，水合完成后才读 localStorage。
 */
const noopSubscribe = () => () => {};
function useHydrated(): boolean {
  return useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

/** 服务端快照：必须是模块级常量，否则每次渲染都是新对象。 */
const EMPTY_IDENTITY: Identity = { username: null, avatar: null };

/** 派发鉴权状态变化事件，供顶栏菜单即时刷新。 */
export function notifyAuthChanged(): void {
  window.dispatchEvent(new Event("auth:changed"));
}

interface Props {
  className?: string;
  compact?: boolean;
}

export function UserMenu({ className, compact = false }: Props) {
  const hydrated = useHydrated();
  const loggedIn = useSyncExternalStore(
    subscribeToken,
    tokenSnapshot,
    () => false,
  );
  const [menuOpen, setMenuOpen] = React.useState(false);
  // 服务端渲染时没有 localStorage，先按空渲染，水合后取真实值。
  const identity = useSyncExternalStore(
    subscribeIdentity,
    identitySnapshot,
    () => EMPTY_IDENTITY,
  );
  const username = identity.username;

  const wrapperRef = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!menuOpen) return;
    function onClick(event: MouseEvent) {
      if (
        wrapperRef.current !== null &&
        !wrapperRef.current.contains(event.target as Node)
      ) {
        setMenuOpen(false);
      }
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [menuOpen]);

  function handleLogout() {
    clearStudentId(browserStorage());
    clearToken(browserStorage());
    browserStorage()?.removeItem?.(USERNAME_STORAGE_KEY);
    browserStorage()?.removeItem?.(AVATAR_STORAGE_KEY);
    // 清空对话缓存，退出后不再显示前一个身份的对话
    useSessionStore.getState().reset();
    setMenuOpen(false);
    notifyAuthChanged();
    window.location.href = "/auth";
  }

  const menuItem =
    "flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-left text-sm transition-colors hover:bg-accent/60";

  // 水合前（服务端渲染 + 首帧）一律按未登录渲染，与 key 依赖保持一致。
  // compact 布局下未登录只显示图标，避免服务端/客户端两张结构不同的按钮打架。
  if (!hydrated || !loggedIn || !username) {
    if (compact) {
      return (
        <button
          type="button"
          aria-label="登录"
          onClick={() => {
            window.location.href = "/auth";
          }}
          className={cn(
            "flex size-9 items-center justify-center rounded-full bg-accent text-primary-ink transition-colors hover:bg-accent/80",
            className,
          )}
        >
          <UserIcon className="size-5" aria-hidden />
        </button>
      );
    }
    return (
      <button
        type="button"
        onClick={() => {
          window.location.href = "/auth";
        }}
        className={cn(
          "flex h-10 items-center gap-1.5 rounded-md px-2.5 text-sm text-muted-foreground transition-colors hover:bg-accent/60 hover:text-foreground sm:h-auto sm:py-1.5",
          className,
        )}
      >
        <UserIcon className="size-4" aria-hidden />
        登录
      </button>
    );
  }

  return (
    <div ref={wrapperRef} className={cn("relative", className)}>
      <button
        type="button"
        onClick={() => setMenuOpen((value) => !value)}
        aria-label="用户菜单"
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        // compact 下把显示名带进 title，悬停即可确认当前是谁（顶栏只显示头像）。
        title={compact ? username : undefined}
        className={cn(
          "flex items-center gap-1.5 rounded-md text-sm text-muted-foreground transition-colors sm:h-9",
          compact
            ? "h-9 px-0 hover:bg-transparent hover:text-foreground"
            : "h-10 px-2.5 hover:bg-accent/60 hover:text-foreground",
        )}
      >
        <span
          className={cn(
            "flex items-center justify-center overflow-hidden rounded-full",
            compact
              ? "size-9 bg-accent text-primary-ink"
              : "size-5 bg-muted text-sm leading-none",
          )}
        >
          {identity.avatar ? (
            // 本地压缩后的 data URL，不是外链；用 next/image 反而会被优化器拦。
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={identity.avatar}
              alt=""
              className="size-full object-cover"
            />
          ) : compact ? (
            <UserIcon className="size-5" />
          ) : (
            username.slice(0, 1)
          )}
        </span>
        {compact ? null : (
          <>
            <span className="max-w-[8rem] truncate">{username}</span>
            <ChevronDown className="size-3.5" aria-hidden />
          </>
        )}
      </button>

      {menuOpen ? (
        <div
          role="menu"
          onClick={(e) => e.stopPropagation()}
          className="absolute top-full right-0 z-50 mt-1 w-52 rounded-lg border bg-popover p-1.5 text-popover-foreground shadow-md"
        >
          <div className="mb-1 flex flex-col gap-0.5 border-b px-2.5 py-2">
            <span className="truncate text-sm font-medium text-foreground">
              {username}
            </span>
            <span className="text-xs text-muted-foreground">
              改名与头像在「设置 → 个人资料」
            </span>
          </div>
          <div className="py-1">
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setMenuOpen(false);
                window.location.href = "/auth/change-password";
              }}
              className={menuItem}
            >
              <KeyRound className="size-4" aria-hidden />
              修改密码
            </button>
            <button
              type="button"
              role="menuitem"
              onMouseDown={(e) => e.preventDefault()}
              onClick={handleLogout}
              className={cn(
                menuItem,
                "text-destructive-ink hover:text-destructive-ink",
              )}
            >
              <LogOut className="size-4" aria-hidden />
              退出登录
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
