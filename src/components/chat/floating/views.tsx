"use client";

import { useCallback, useEffect, useState } from "react";
import {
  ArrowLeft,
  Bot,
  Check,
  Copy,
  CornerDownLeft,
  History,
  Loader2,
  Maximize2,
  MessageCircle,
  MessageSquarePlus,
  Minimize2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";

import { MarkdownView } from "@/components/chat/markdown-view";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type { FloatingMessage, FloatingSession } from "@/stores/floating-chat";

/** 全屏切换事件：detail 携带当前全屏态，按钮据此换图标。 */
export const PANEL_TOGGLE_SIZE_EVENT = "floating-panel:toggle-size";

const SUGGESTED_QUESTIONS = [
  "什么是 Vibe Coding？",
  "MCP 和普通 API 有什么区别？",
  "怎么开始复刻教学平台？",
  "RAG 是怎么工作的？",
  "System Prompt 怎么写才有效？",
];

export type PanelMode = "chat" | "agent";

export function HistoryView({
  sessions,
  sessionOrder,
  activeSessionId,
  onBack,
  onSwitch,
  onDelete,
  onNew,
}: {
  sessions: Record<string, FloatingSession>;
  sessionOrder: string[];
  activeSessionId: string | null;
  onBack: () => void;
  onSwitch: (id: string) => void;
  onDelete: (id: string, e: React.MouseEvent) => void;
  onNew: () => void;
}) {
  const list = sessionOrder.map((id) => sessions[id]).filter(Boolean);

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="返回对话"
            onClick={onBack}
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
          </button>
          <span className="text-sm font-semibold">历史对话</span>
        </div>
        <button
          type="button"
          aria-label="新建对话"
          onClick={onNew}
          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <MessageSquarePlus className="size-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {list.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            暂无历史对话
          </div>
        ) : (
          <div className="divide-y">
            {list.map((session) => {
              const lastMsg = session.messages[session.messages.length - 1];
              const preview = lastMsg
                ? lastMsg.content.slice(0, 50).replace(/\n/g, " ")
                : "";
              const isActive = session.id === activeSessionId;
              const date = formatDate(session.createdAt);

              return (
                <div
                  key={session.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSwitch(session.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSwitch(session.id);
                    }
                  }}
                  className={cn(
                    "w-full cursor-pointer px-4 py-3 text-left transition-colors hover:bg-muted/50",
                    isActive && "bg-muted/30",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {session.title}
                      </div>
                      {preview ? (
                        <div className="mt-0.5 truncate text-xs text-muted-foreground">
                          {preview}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="text-sm text-muted-foreground">
                        {date}
                      </span>
                      <button
                        type="button"
                        aria-label="删除对话"
                        onClick={(e) => onDelete(session.id, e)}
                        className="rounded p-0.5 text-muted-foreground transition-colors hover:text-destructive-ink"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  {isActive && (
                    <div className="mt-1.5 h-0.5 w-8 rounded-full bg-primary/40" />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

export function ChatView({
  messages,
  status,
  text,
  activeSession,
  onTextChange,
  onSend,
  onAbort,
  onKeyDown,
  onNew,
  onHistory,
  onClose,
  inputRef,
  scrollRef,
  mode,
  onModeChange,
}: {
  messages: FloatingMessage[];
  status: string;
  text: string;
  activeSession: FloatingSession | undefined;
  onTextChange: (v: string) => void;
  onSend: (contentOverride?: string) => void;
  onAbort: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onNew: () => void;
  onHistory: () => void;
  onClose: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  mode: PanelMode;
  onModeChange: (mode: PanelMode) => void;
}) {
  const handleAutoResize = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onTextChange(e.target.value);
      const el = e.target;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    },
    [onTextChange],
  );

  const handleSuggestedClick = useCallback(
    (question: string) => {
      onSend(question);
    },
    [onSend],
  );

  const showTyping =
    status === "streaming" &&
    messages.length > 0 &&
    messages[messages.length - 1].role === "student";

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Bot className="size-4 shrink-0 text-primary-ink" />
          <span className="truncate text-sm font-semibold">
            {activeSession?.title ?? "AI 助教"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {status === "streaming" && (
            <button
              type="button"
              aria-label="停止生成"
              onClick={onAbort}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Loader2 className="size-4 animate-spin" />
            </button>
          )}
          <button
            type="button"
            aria-label="历史对话"
            onClick={onHistory}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <History className="size-4" />
          </button>
          <button
            type="button"
            aria-label="新建对话"
            onClick={onNew}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <MessageSquarePlus className="size-4" />
          </button>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
          <PanelSizeButton inset />
        </div>
      </div>

      <ModeTabs mode={mode} onChange={onModeChange} />

      <div
        ref={scrollRef}
        className="flex-1 space-y-4 overflow-y-auto px-4 py-3"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <Bot className="size-8 text-primary-ink" />
            <p className="text-sm font-medium">有问题随时问我</p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTED_QUESTIONS.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => handleSuggestedClick(question)}
                  className="rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-foreground"
                >
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((message) => (
              <FloatingMessageItem key={message.id} message={message} />
            ))}
            {showTyping && <TypingIndicator />}
          </>
        )}
      </div>

      <div className="border-t px-3 py-2.5">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={text}
            onChange={handleAutoResize}
            onKeyDown={onKeyDown}
            placeholder="输入你的问题…"
            rows={1}
            disabled={status === "streaming"}
            spellCheck={false}
            className={cn(
              "max-h-[120px] min-h-[40px] flex-1 resize-none rounded-md border-0 bg-muted/50",
              "px-3 py-2 text-sm placeholder:text-muted-foreground",
              "focus:ring-1 focus:ring-ring focus:outline-none",
              "disabled:opacity-50",
            )}
          />
          <Button
            size="icon"
            variant="default"
            aria-label="发送"
            className="size-9 shrink-0"
            disabled={text.trim() === "" || status === "streaming"}
            onClick={() => onSend()}
          >
            {status === "streaming" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CornerDownLeft className="size-4" />
            )}
          </Button>
        </div>
        <p className="mt-1.5 text-right text-sm text-muted-foreground">
          Enter 发送 · Shift + Enter 换行
        </p>
      </div>
    </>
  );
}

export function ModeTabs({
  mode,
  onChange,
}: {
  mode: PanelMode;
  onChange: (mode: PanelMode) => void;
}) {
  const tabs = [
    { key: "chat" as const, label: "答疑", icon: MessageCircle },
    { key: "agent" as const, label: "验收", icon: ShieldCheck },
  ];

  return (
    <div className="flex gap-1 border-b bg-muted/30 p-1.5">
      {tabs.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          aria-pressed={mode === key}
          onClick={() => onChange(key)}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
            mode === key
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

/** 面板尺寸按钮：全屏↔还原，图标随 body[data-panel-enlarged] 真值切换。 */
export function PanelSizeButton({ inset }: { inset: boolean }) {
  const [enlarged, setEnlarged] = useState(false);
  // 状态源是面板写在 body 上的 data 属性（不经事件时序）；MutationObserver
  // 监听属性变化。事件 detail 只做即时提示，DOM 是唯一真值。
  useEffect(() => {
    const sync = () =>
      setEnlarged(document.body.dataset.panelEnlarged === "true");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-panel-enlarged"],
    });
    return () => observer.disconnect();
  }, []);
  return (
    <button
      type="button"
      aria-label={enlarged ? "退出全屏" : "全屏面板"}
      title={enlarged ? "退出全屏（Esc）" : "全屏"}
      onClick={() => window.dispatchEvent(new Event(PANEL_TOGGLE_SIZE_EVENT))}
      className={cn(
        "rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
        inset && "mr-1",
      )}
    >
      {enlarged ? (
        <Minimize2 className="size-4" />
      ) : (
        <Maximize2 className="size-4" />
      )}
    </button>
  );
}

function TypingIndicator() {
  return (
    <div className="flex gap-3">
      <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10">
        <Bot className="size-3.5 text-primary-ink" />
      </div>
      <div className="flex items-center gap-1 rounded-lg bg-muted px-3 py-2.5">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:0ms]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:150ms]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:300ms]" />
      </div>
    </div>
  );
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "刚刚";
    if (mins < 60) return `${mins} 分钟前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} 天前`;
    return `${d.getMonth() + 1}/${d.getDate()}`;
  } catch {
    return "";
  }
}

function FloatingMessageItem({ message }: { message: FloatingMessage }) {
  const isStudent = message.role === "student";
  const isStreaming = message.status === "streaming";
  const isError = message.status === "error";
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 降级：选中文本
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [message.content]);

  const showCopy = !isStudent && !isStreaming && !isError && message.content;

  return (
    <div
      className={cn(
        "group flex gap-3",
        isStudent ? "flex-row-reverse text-right" : "flex-row",
      )}
    >
      <div
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full",
          isStudent ? "bg-secondary" : "bg-primary/10",
        )}
      >
        {isStudent ? (
          <span className="text-xs">你</span>
        ) : (
          <Bot className="size-3.5 text-primary-ink" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "rounded-lg px-3 py-2 text-sm leading-relaxed",
            isStudent
              ? "bg-secondary text-secondary-foreground"
              : isError
                ? "bg-destructive/10 text-destructive-ink"
                : "bg-muted",
            isStreaming && "border-l-2 border-primary/50",
          )}
        >
          {isError ? (
            <span>{message.content || "回复失败，请重试"}</span>
          ) : isStudent ? (
            <span className="whitespace-pre-wrap">{message.content}</span>
          ) : (
            <MarkdownView source={message.content} />
          )}
          {isStreaming && (
            <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-primary/70 align-text-bottom" />
          )}
        </div>
        {showCopy && (
          <button
            type="button"
            onClick={handleCopy}
            className={cn(
              "mt-1 flex items-center gap-1 rounded px-1.5 py-0.5 text-sm text-muted-foreground",
              // 键盘也要看得见：focus-visible（Tab 到按钮本身）与
              // group-focus-within（焦点落在这一行消息里）都能让它显形，
              // 只靠 group-hover 的话键盘用户永远看不到复制入口。
              "opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100",
              "hover:bg-muted hover:text-muted-foreground",
            )}
          >
            {copied ? (
              <>
                <Check className="size-3 text-ok-ink" />
                <span>已复制</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>复制</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
