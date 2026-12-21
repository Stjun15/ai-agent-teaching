"use client";

import * as React from "react";
import {
  ArrowRight,
  Check,
  Eye,
  EyeOff,
  GraduationCap,
  LockKeyhole,
  ShieldCheck,
  UserRound,
} from "lucide-react";

import { AuthBrandPanel } from "@/components/auth/auth-brand-panel";
import { Button } from "@/components/ui/button";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";
import { rememberAuthToken, rememberStudentId } from "@/lib/client-identity";
import { useSessionStore } from "@/stores/session";
import { useFloatingChatStore } from "@/stores/floating-chat";

type Tab = "login" | "register";
type PasswordField = "login" | "register" | "confirm" | null;

const DEMO_ACCOUNTS = [
  { username: "test", password: "test1234", label: "全部学完" },
  { username: "demo1", password: "demo1234", label: "演示账号 1" },
  { username: "demo2", password: "demo1234", label: "演示账号 2" },
] as const;

function browserStorage() {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

function readRedirectDestination(): string | null {
  if (typeof window === "undefined") return null;
  const params = new URLSearchParams(window.location.search);
  const raw = params.get("redirect");
  if (!raw) return null;
  // 防开放重定向：只允许站内相对路径（以 / 开头且不含 //）。
  if (!raw.startsWith("/") || raw.includes("//")) return null;
  return raw;
}

const inputClass = (hasError: boolean, hasTrailingAction = false) =>
  cn(
    "h-13 w-full rounded-xl border bg-card pr-4 pl-11 text-base text-foreground outline-none transition-colors placeholder:text-muted-foreground focus:border-primary",
    hasTrailingAction && "pr-12",
    hasError ? "border-danger" : "border-input",
  );

export default function AuthPage() {
  const [tab, setTab] = React.useState<Tab>("login");
  const [loginUsername, setLoginUsername] = React.useState("");
  const [loginPassword, setLoginPassword] = React.useState("");
  const [loginError, setLoginError] = React.useState<string | null>(null);
  const [regUsername, setRegUsername] = React.useState("");
  const [regPassword, setRegPassword] = React.useState("");
  const [regConfirm, setRegConfirm] = React.useState("");
  const [regError, setRegError] = React.useState<string | null>(null);
  const [submitting, setSubmitting] = React.useState(false);
  const [visiblePassword, setVisiblePassword] =
    React.useState<PasswordField>(null);

  function adoptIdentity(
    id: string,
    token: string,
    username: string,
    avatar?: string | null,
  ) {
    rememberStudentId(id, browserStorage());
    rememberAuthToken(token, browserStorage());
    browserStorage()?.setItem("ai-teaching:currentUsername", username);
    // 顶栏头像与展示名一起初始化；注册接口不返回头像时按「未设置」处理。
    if (avatar) {
      browserStorage()?.setItem("ai-teaching:avatar", avatar);
    } else {
      browserStorage()?.removeItem("ai-teaching:avatar");
    }
    // 清空前一个身份的对话缓存，避免账号切换后看到旧对话。
    useSessionStore.getState().reset();
    useFloatingChatStore.getState().reset();
    const redirect = readRedirectDestination();
    window.location.href = redirect ?? "/";
  }

  async function readAuthResponse(res: Response, fallback: string) {
    if (!res.ok) {
      let message = fallback;
      try {
        const body = (await res.json()) as {
          error?: { message?: string };
          message?: string;
        };
        message = body.error?.message ?? body.message ?? message;
      } catch {
        /* ignore parse error */
      }
      throw new Error(message);
    }
    return (await res.json()) as {
      token: string;
      studentId: string;
      username: string;
      avatar?: string | null;
    };
  }

  async function handleLogin(event: React.FormEvent) {
    event.preventDefault();
    setLoginError(null);
    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: loginUsername.trim(),
          password: loginPassword,
        }),
      });
      const data = await readAuthResponse(res, "登录失败，请稍后再试。");
      adoptIdentity(data.studentId, data.token, data.username, data.avatar);
    } catch (error) {
      setLoginError(
        error instanceof Error ? error.message : "网络错误，请检查连接后重试。",
      );
    } finally {
      setSubmitting(false);
    }
  }

  async function handleRegister(event: React.FormEvent) {
    event.preventDefault();
    setRegError(null);

    if (regPassword !== regConfirm) {
      setRegError("两次输入的密码不一致。");
      return;
    }

    setSubmitting(true);
    try {
      const res = await fetch("/api/auth/register", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          username: regUsername.trim(),
          password: regPassword,
        }),
      });
      const data = await readAuthResponse(res, "注册失败，请稍后再试。");
      adoptIdentity(data.studentId, data.token, data.username, data.avatar);
    } catch (error) {
      setRegError(
        error instanceof Error ? error.message : "网络错误，请检查连接后重试。",
      );
    } finally {
      setSubmitting(false);
    }
  }

  function handleDemoFill(username: string, password: string) {
    setTab("login");
    setLoginUsername(username);
    setLoginPassword(password);
    setLoginError(null);
    setVisiblePassword(null);
  }

  function switchTab(next: Tab) {
    setTab(next);
    setLoginError(null);
    setRegError(null);
    setVisiblePassword(null);
  }

  return (
    <main className="relative isolate flex min-h-dvh w-full flex-1 overflow-hidden bg-background">
      {/*
        登录页是全站唯一的「满屏对开」布局：左侧扉页要一直顶到屏幕边缘，
        所以它不走 PageContainer 的正文轴线（1248）。这是有意的例外 ——
        把它收进 1248 会让扉页两侧留出背景色 gutter，扉页感就没了。
        其余页面的宽度一律来自 PageContainer 的五档。
      */}
      <div className="mx-auto grid w-full max-w-[1440px] flex-1 lg:grid-cols-[minmax(0,1fr)_420px]">
        {/* 左侧扉页：桌面讲清这是什么，移动端只保留最短主张。 */}
        <section className="relative isolate hidden overflow-hidden border-r border-border bg-surface px-16 py-16 lg:flex lg:items-center xl:px-24">
          <PaperBackdrop className="inset-0 -z-10" />
          <AuthBrandPanel />
        </section>

        <section className="relative isolate flex flex-col bg-card px-5 py-8 sm:px-10 lg:px-4 lg:py-12">
          <PaperBackdrop
            variant="card"
            className="inset-x-0 top-0 -z-10 h-[420px]"
          />
          <div className="mx-auto flex w-full max-w-[420px] flex-1 flex-col justify-center">
            <div className="mb-8 lg:hidden">
              <div className="flex items-center gap-2.5">
                <span className="flex size-10 items-center justify-center rounded-xl bg-primary font-serif text-2xl font-bold text-primary-foreground">
                  A
                </span>
                <span className="text-17 font-semibold text-foreground">
                  {siteConfig.name}
                </span>
              </div>
              <p className="mt-6 text-15 font-semibold tracking-[0.08em] text-primary-ink">
                你的 AI 学习操作系统
              </p>
              <p className="mt-3 font-serif text-[2rem] leading-[1.12] font-bold tracking-[-0.04em] text-foreground">
                让 Agent 完成工作，
                <span className="mt-1 block">
                  把<span className="text-primary-ink">成长</span>留给你。
                </span>
              </p>
              <p className="mt-4 text-base leading-relaxed text-muted-foreground">
                登录后继续学习路径，让每一次练习都成为可追踪的能力证据。
              </p>
            </div>

            <div>
              <div className="px-6 sm:px-8">
                <div className="flex size-12 items-center justify-center rounded-2xl bg-accent text-primary-ink">
                  <GraduationCap className="size-6" aria-hidden />
                </div>
                {/* 全页唯一的 h1：这页是登录 / 注册，口号不是标题。 */}
                <h1 className="mt-5 text-[2rem] leading-tight font-bold tracking-[-0.03em] text-foreground">
                  {tab === "login" ? "欢迎回来" : "创建你的账号"}
                </h1>
                <p className="mt-2 text-base leading-relaxed text-muted-foreground">
                  {tab === "login"
                    ? "继续你的 AI 原生学习旅程。"
                    : "从第一讲开始，建立可追踪的学习记录。"}
                </p>
              </div>

              <div className="mt-7 px-6 sm:px-8">
                <div
                  role="tablist"
                  aria-label="登录或注册"
                  className="flex gap-7 border-b border-rule"
                >
                  {(
                    [
                      { id: "login", label: "登录" },
                      { id: "register", label: "注册" },
                    ] as const
                  ).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      role="tab"
                      aria-selected={tab === item.id}
                      aria-controls={`${item.id}-panel`}
                      onClick={() => switchTab(item.id)}
                      className={cn(
                        "-mb-px border-b-2 pb-2.5 text-17 font-medium transition-colors",
                        tab === item.id
                          ? "border-primary text-primary-ink"
                          : "border-transparent text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {item.label}
                    </button>
                  ))}
                </div>

                {tab === "login" ? (
                  <form
                    id="login-panel"
                    role="tabpanel"
                    onSubmit={handleLogin}
                    className="mt-6 flex flex-col gap-5"
                  >
                    <label
                      htmlFor="login-username"
                      className="flex flex-col gap-2"
                    >
                      <span className="text-15 font-semibold text-foreground">
                        用户名
                      </span>
                      <span className="relative block">
                        <UserRound
                          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                        <input
                          id="login-username"
                          type="text"
                          autoComplete="username"
                          required
                          value={loginUsername}
                          onChange={(event) =>
                            setLoginUsername(event.target.value)
                          }
                          placeholder="请输入用户名"
                          className={inputClass(false)}
                        />
                      </span>
                    </label>

                    <label
                      htmlFor="login-password"
                      className="flex flex-col gap-2"
                    >
                      <span className="text-15 font-semibold text-foreground">
                        密码
                      </span>
                      <span className="relative block">
                        <LockKeyhole
                          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                        <input
                          id="login-password"
                          type={
                            visiblePassword === "login" ? "text" : "password"
                          }
                          autoComplete="current-password"
                          required
                          value={loginPassword}
                          onChange={(event) =>
                            setLoginPassword(event.target.value)
                          }
                          placeholder="请输入密码"
                          className={inputClass(false, true)}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setVisiblePassword((current) =>
                              current === "login" ? null : "login",
                            )
                          }
                          aria-label={
                            visiblePassword === "login"
                              ? "隐藏密码"
                              : "显示密码"
                          }
                          className="absolute top-1/2 right-3 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {visiblePassword === "login" ? (
                            <EyeOff className="size-5" aria-hidden />
                          ) : (
                            <Eye className="size-5" aria-hidden />
                          )}
                        </button>
                      </span>
                    </label>

                    <p className="flex items-center gap-2 text-15 text-muted-foreground">
                      <ShieldCheck
                        className="size-4 text-primary-ink"
                        aria-hidden
                      />
                      登录状态将安全保存在此浏览器
                    </p>

                    {loginError ? (
                      <p
                        role="alert"
                        className="rounded-xl border border-danger/20 bg-danger-soft px-3 py-2.5 text-sm leading-relaxed text-danger-ink"
                      >
                        {loginError}
                      </p>
                    ) : null}

                    <Button
                      type="submit"
                      disabled={submitting}
                      className="h-12 w-full"
                    >
                      {submitting ? "正在登录…" : "登录"}
                      {!submitting ? (
                        <ArrowRight className="size-4" aria-hidden />
                      ) : null}
                    </Button>

                    <div className="flex items-center gap-3 text-sm text-muted-foreground">
                      <span className="h-px flex-1 bg-rule" />
                      或
                      <span className="h-px flex-1 bg-rule" />
                    </div>

                    <div>
                      <div className="flex items-center gap-2 text-15 font-semibold text-foreground">
                        <GraduationCap
                          className="size-4 text-primary-ink"
                          aria-hidden
                        />
                        评审演示账号
                      </div>
                      <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                        一键填充，快速体验完整学习路径。
                      </p>
                      <div className="mt-3 grid gap-2">
                        {DEMO_ACCOUNTS.map((account) => (
                          <button
                            key={account.username}
                            type="button"
                            onClick={() =>
                              handleDemoFill(account.username, account.password)
                            }
                            className="flex items-center justify-between gap-3 rounded-lg border border-border bg-card px-4 py-3 text-left text-sm font-medium text-foreground transition-colors hover:border-primary/40 hover:text-primary-ink"
                          >
                            <span className="min-w-0">
                              <span className="block truncate">
                                {account.username} / {account.password}
                              </span>
                              <span className="mt-0.5 block text-sm font-normal text-muted-foreground">
                                {account.label}
                              </span>
                            </span>
                            <span className="shrink-0 rounded-md bg-accent px-2 py-1 text-xs font-semibold text-primary-ink">
                              填充
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  </form>
                ) : (
                  <form
                    id="register-panel"
                    role="tabpanel"
                    onSubmit={handleRegister}
                    className="mt-6 flex flex-col gap-5"
                  >
                    <label
                      htmlFor="reg-username"
                      className="flex flex-col gap-2"
                    >
                      <span className="text-15 font-semibold text-foreground">
                        用户名
                      </span>
                      <span className="relative block">
                        <UserRound
                          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                        <input
                          id="reg-username"
                          type="text"
                          autoComplete="username"
                          required
                          minLength={2}
                          maxLength={32}
                          value={regUsername}
                          onChange={(event) =>
                            setRegUsername(event.target.value)
                          }
                          placeholder="用户名（2–32 个字符）"
                          className={inputClass(false)}
                        />
                      </span>
                    </label>

                    <label
                      htmlFor="reg-password"
                      className="flex flex-col gap-2"
                    >
                      <span className="text-15 font-semibold text-foreground">
                        密码
                      </span>
                      <span className="relative block">
                        <LockKeyhole
                          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                        <input
                          id="reg-password"
                          type={
                            visiblePassword === "register" ? "text" : "password"
                          }
                          autoComplete="new-password"
                          required
                          minLength={6}
                          value={regPassword}
                          onChange={(event) =>
                            setRegPassword(event.target.value)
                          }
                          placeholder="密码（至少 6 个字符）"
                          className={inputClass(false, true)}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setVisiblePassword((current) =>
                              current === "register" ? null : "register",
                            )
                          }
                          aria-label={
                            visiblePassword === "register"
                              ? "隐藏密码"
                              : "显示密码"
                          }
                          className="absolute top-1/2 right-3 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {visiblePassword === "register" ? (
                            <EyeOff className="size-5" aria-hidden />
                          ) : (
                            <Eye className="size-5" aria-hidden />
                          )}
                        </button>
                      </span>
                    </label>

                    <label
                      htmlFor="reg-confirm"
                      className="flex flex-col gap-2"
                    >
                      <span className="text-15 font-semibold text-foreground">
                        确认密码
                      </span>
                      <span className="relative block">
                        <LockKeyhole
                          className="pointer-events-none absolute top-1/2 left-4 size-5 -translate-y-1/2 text-muted-foreground"
                          aria-hidden
                        />
                        <input
                          id="reg-confirm"
                          type={
                            visiblePassword === "confirm" ? "text" : "password"
                          }
                          autoComplete="new-password"
                          required
                          minLength={6}
                          value={regConfirm}
                          onChange={(event) =>
                            setRegConfirm(event.target.value)
                          }
                          placeholder="再次输入密码"
                          className={inputClass(false, true)}
                        />
                        <button
                          type="button"
                          onClick={() =>
                            setVisiblePassword((current) =>
                              current === "confirm" ? null : "confirm",
                            )
                          }
                          aria-label={
                            visiblePassword === "confirm"
                              ? "隐藏密码"
                              : "显示密码"
                          }
                          className="absolute top-1/2 right-3 flex size-8 -translate-y-1/2 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                        >
                          {visiblePassword === "confirm" ? (
                            <EyeOff className="size-5" aria-hidden />
                          ) : (
                            <Eye className="size-5" aria-hidden />
                          )}
                        </button>
                      </span>
                    </label>

                    {regError ? (
                      <p
                        role="alert"
                        className="rounded-xl border border-danger/20 bg-danger-soft px-3 py-2.5 text-sm leading-relaxed text-danger-ink"
                      >
                        {regError}
                      </p>
                    ) : null}

                    <Button
                      type="submit"
                      disabled={submitting}
                      className="h-12 w-full"
                    >
                      {submitting ? "正在创建…" : "注册并登录"}
                      {!submitting ? (
                        <ArrowRight className="size-4" aria-hidden />
                      ) : null}
                    </Button>

                    <p className="flex items-start gap-2 text-sm leading-relaxed text-muted-foreground">
                      <Check
                        className="mt-0.5 size-4 shrink-0 text-primary-ink"
                        aria-hidden
                      />
                      注册后会直接登录，学习记录与报告都将保存在这个账号下。
                    </p>
                  </form>
                )}
              </div>
            </div>

            <p className="mt-5 text-center text-sm leading-relaxed text-muted-foreground">
              登录即表示你同意学习记录用于个性化反馈
            </p>
          </div>
        </section>
      </div>
    </main>
  );
}
