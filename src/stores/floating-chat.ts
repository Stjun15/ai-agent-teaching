"use client";

/**
 * FloatingChatStore —— 悬浮球 AI 对话的独立会话状态（多会话版）
 *
 * 与教学主对话（useSessionStore）完全隔离：
 * - 消息不混合：教学页的讲稿/追问与悬浮球的闲聊互不可见
 * - 多会话：支持新建/切换/删除历史对话（类似智能客服）
 * - 持久化到 localStorage：刷新页面后所有对话记录仍在
 * - 标题自动生成：取第一条学生消息前 30 字作为会话名
 */

import { create } from "zustand";
import { persist, type PersistStorage } from "zustand/middleware";

import { currentStudentId } from "@/lib/client-identity";
import { randomUuid } from "@/lib/uuid";

export interface FloatingMessage {
  id: string;
  role: "student" | "assistant";
  content: string;
  status: "streaming" | "done" | "error";
  createdAt: string;
}

export interface FloatingSession {
  id: string;
  title: string;
  messages: FloatingMessage[];
  createdAt: string;
}

export type FloatingStatus = "idle" | "streaming" | "error";

/** Agent（验收）Tab 的一条对话记录。result 携带点评结果卡数据。 */
export interface AgentTurn {
  id: string;
  role: "student" | "assistant" | "result";
  content: string;
  /** role === "result" 时的点评结果（ValidateResponse 的展示子集）。 */
  result?: {
    totalScore: number;
    level: string;
    isCorrect: boolean;
    usedFallback: boolean;
  };
}

/**
 * agentTurns → `/api/chat` 请求体的 `history` 字段。
 *
 * schema 只收 `student` | `assistant` 两种角色（api.ts 的 history），result
 * turn 是点评结果卡、不是对话轮，直接丢弃；content 为空的 turn 是正在生成
 * 的流式占位，也不进历史（调用方刚 push 的空 assistant turn 因此自动排除）。
 * 此前调用方内联映射时把学生角色写成了 `"user"`，整条请求被 schema 400
 * 挡下（真机实测：history.0.role: Invalid option）—— 收进本文件做单一出口，
 * 角色值域与 schema 的漂移在 `tsc` 处就地爆掉。
 */
export function toAgentHistory(
  turns: readonly AgentTurn[],
  limit = 8,
): { role: "student" | "assistant"; content: string }[] {
  return turns
    .filter(
      (t): t is AgentTurn & { role: "student" | "assistant" } =>
        t.role !== "result" && t.content !== "",
    )
    .slice(-limit)
    .map((t) => ({ role: t.role, content: t.content }));
}

/**
 * 验收 Tab 的点评线程 key —— 与 0-5 的核验阶段线程并列存放。
 * 「评一下我的提交」不属于某个阶段，独立成线程。
 */
export const REVIEW_THREAD = -1;

/** Agent 核验结论：页面验收区的结论卡与面板评语共用一份事实。 */
export interface ReplicaVerifyResult {
  phaseIndex: number;
  passed: number;
  total: number;
  improvements: number;
  at: number;
}

export interface FloatingChatState {
  sessions: Record<string, FloatingSession>;
  sessionOrder: string[];
  activeSessionId: string | null;
  status: FloatingStatus;
  errorMessage: null | string;

  /**
   * Agent（验收）Tab 的对话线程：按核验阶段独立分桶（0-5），
   * 点评对话在 REVIEW_THREAD。学生切换阶段 chip 时各看各的，
   * 互不串台 —— 对话记忆（toAgentHistory）也只带本线程的 turns。
   */
  agentThreads: Record<number, AgentTurn[]>;

  /** 最近一次 verify_phase 的结论；页面验收区的结论卡订阅它，不进持久化。 */
  lastVerifyResult: ReplicaVerifyResult | null;
  setLastVerifyResult: (result: ReplicaVerifyResult) => void;

  beginAgentTurn: (content: string, thread: number) => string;
  appendAgentTurn: (
    role: "assistant" | "result",
    content: string,
    thread: number,
    result?: AgentTurn["result"],
  ) => string;
  appendAgentToken: (turnId: string, content: string, thread: number) => void;
  appendAgentResult: (result: AgentTurn["result"], thread: number) => string;
  clearAgentTurns: () => void;

  ensureSession: () => string;
  createSession: () => string;
  switchSession: (sessionId: string) => void;
  deleteSession: (sessionId: string) => void;

  beginTurn: (content: string) => string;
  appendToken: (content: string, messageId: string) => void;
  completeTurn: (messageId: string) => void;
  failTurn: (errorMessage: string) => void;
  abortTurn: () => void;
  reset: () => void;
}

function newId(): string {
  return randomUuid();
}

function titleFrom(content: string): string {
  return content.slice(0, 30).replace(/\n/g, " ").trim();
}

function findStreamingAssistant(
  messages: FloatingMessage[],
): FloatingMessage | undefined {
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    if (
      messages[i].role === "assistant" &&
      messages[i].status === "streaming"
    ) {
      return messages[i];
    }
  }
  return undefined;
}

function replaceMessage(
  messages: FloatingMessage[],
  id: string,
  patch: (msg: FloatingMessage) => FloatingMessage,
): FloatingMessage[] {
  const index = messages.findIndex((m) => m.id === id);
  if (index === -1) return messages;
  const next = messages.slice();
  next[index] = patch(messages[index]);
  return next;
}

function settleStreaming(messages: FloatingMessage[]): FloatingMessage[] {
  let changed = false;
  const next = messages.map((m) => {
    if (m.role === "assistant" && m.status === "streaming") {
      changed = true;
      return { ...m, status: "done" as const };
    }
    return m;
  });
  return changed ? next : (messages as FloatingMessage[]);
}

function settleSessions(
  sessions: Record<string, FloatingSession>,
): Record<string, FloatingSession> {
  const result: Record<string, FloatingSession> = {};
  for (const [id, session] of Object.entries(sessions)) {
    result[id] = { ...session, messages: settleStreaming(session.messages) };
  }
  return result;
}

/**
 * 落盘的字段子集 —— 与 `partialize` 的返回类型逐字段对齐。
 *
 * `persist` 的第二参泛型是 `PersistStorage<partialize 的返回类型>`，
 * 而不是整个 `FloatingChatState`；用 `Pick` 表达子集，避免把 storage
 * 断言成完整 State 导致的泛型不匹配。
 */
type PersistedFloatingChatState = Pick<
  FloatingChatState,
  "sessions" | "sessionOrder" | "activeSessionId" | "agentThreads"
>;

export const useFloatingChatStore = create<FloatingChatState>()(
  persist(
    (set, get) => {
      function updateActiveSession(
        fn: (session: FloatingSession) => FloatingSession,
      ): Partial<FloatingChatState> {
        const { activeSessionId, sessions } = get();
        if (!activeSessionId || !sessions[activeSessionId]) return {};
        return {
          sessions: {
            ...sessions,
            [activeSessionId]: fn(sessions[activeSessionId]),
          },
        };
      }

      function activeMessages(): FloatingMessage[] {
        const { activeSessionId, sessions } = get();
        if (!activeSessionId || !sessions[activeSessionId]) return [];
        return sessions[activeSessionId].messages;
      }

      return {
        sessions: {},
        sessionOrder: [],
        activeSessionId: null,
        status: "idle",
        errorMessage: null,

        ensureSession: (): string => {
          const { activeSessionId, sessions } = get();
          if (activeSessionId && sessions[activeSessionId]) {
            return activeSessionId;
          }
          return get().createSession();
        },

        createSession: (): string => {
          const id = newId();
          const now = new Date().toISOString();
          set((s) => ({
            sessions: {
              ...s.sessions,
              [id]: {
                id,
                title: "新对话",
                messages: [],
                createdAt: now,
              },
            },
            sessionOrder: [id, ...s.sessionOrder],
            activeSessionId: id,
            status: "idle" as const,
            errorMessage: null,
          }));
          return id;
        },

        switchSession: (sessionId: string) => {
          const { sessions } = get();
          if (!sessions[sessionId]) return;
          set({
            activeSessionId: sessionId,
            status: "idle",
            errorMessage: null,
          });
        },

        deleteSession: (sessionId: string) => {
          set((s) => {
            const next = { ...s.sessions };
            delete next[sessionId];
            const order = s.sessionOrder.filter((id) => id !== sessionId);
            const activeId =
              s.activeSessionId === sessionId
                ? (order[0] ?? null)
                : s.activeSessionId;
            return {
              sessions: next,
              sessionOrder: order,
              activeSessionId: activeId,
              status: "idle",
              errorMessage: null,
            };
          });
        },

        // ---- Agent（验收）Tab：按阶段分桶的持久化对话线程 ----
        agentThreads: {},

        lastVerifyResult: null,
        setLastVerifyResult: (result) => set({ lastVerifyResult: result }),

        beginAgentTurn: (content: string, thread: number): string => {
          const turn: AgentTurn = {
            id: newId(),
            role: "student",
            content,
          };
          set((state) => ({
            agentThreads: {
              ...state.agentThreads,
              [thread]: [...(state.agentThreads[thread] ?? []), turn],
            },
          }));
          return turn.id;
        },

        appendAgentTurn: (
          role: "assistant" | "result",
          content: string,
          thread: number,
          result?: AgentTurn["result"],
        ): string => {
          const turn: AgentTurn = {
            id: newId(),
            role,
            content,
            ...(result ? { result } : {}),
          };
          set((state) => ({
            agentThreads: {
              ...state.agentThreads,
              [thread]: [...(state.agentThreads[thread] ?? []), turn],
            },
          }));
          return turn.id;
        },

        appendAgentToken: (
          turnId: string,
          content: string,
          thread: number,
        ): void => {
          set((state) => ({
            agentThreads: {
              ...state.agentThreads,
              [thread]: (state.agentThreads[thread] ?? []).map((t) =>
                t.id === turnId && t.role === "assistant"
                  ? { ...t, content: t.content + content }
                  : t,
              ),
            },
          }));
        },

        appendAgentResult: (
          result: AgentTurn["result"],
          thread: number,
        ): string => {
          const turn: AgentTurn = {
            id: newId(),
            role: "result",
            content: "",
            result,
          };
          set((state) => ({
            agentThreads: {
              ...state.agentThreads,
              [thread]: [...(state.agentThreads[thread] ?? []), turn],
            },
          }));
          return turn.id;
        },

        clearAgentTurns: () => set((state) => ({ ...state, agentThreads: {} })),

        beginTurn: (content: string): string => {
          get().ensureSession();
          const studentId = newId();
          set(() => ({
            ...updateActiveSession((session) => {
              const isFirst = session.messages.length === 0;
              return {
                ...session,
                title: isFirst ? titleFrom(content) : session.title,
                messages: [
                  ...session.messages,
                  {
                    id: studentId,
                    role: "student",
                    content,
                    status: "done",
                    createdAt: new Date().toISOString(),
                  },
                ],
              };
            }),
            status: "streaming",
            errorMessage: null,
          }));
          return studentId;
        },

        appendToken: (content: string, messageId: string) => {
          set(() => {
            const messages = activeMessages();
            const streaming = findStreamingAssistant(messages);
            if (streaming) {
              return updateActiveSession((session) => ({
                ...session,
                messages: replaceMessage(
                  session.messages,
                  streaming.id,
                  (m) => ({
                    ...m,
                    content: m.content + content,
                  }),
                ),
              }));
            }
            return updateActiveSession((session) => ({
              ...session,
              messages: [
                ...session.messages,
                {
                  id: messageId,
                  role: "assistant",
                  content,
                  status: "streaming",
                  createdAt: new Date().toISOString(),
                },
              ],
            }));
          });
        },

        completeTurn: (_messageId: string) => {
          set(() => {
            const messages = activeMessages();
            const streaming = findStreamingAssistant(messages);
            if (streaming) {
              return {
                ...updateActiveSession((session) => ({
                  ...session,
                  messages: replaceMessage(
                    session.messages,
                    streaming.id,
                    (m) => ({
                      ...m,
                      status: "done",
                    }),
                  ),
                })),
                status: "idle" as const,
              };
            }
            return { status: "idle" as const };
          });
        },

        failTurn: (errorMessage: string) => {
          set(() => {
            const messages = activeMessages();
            const streaming = findStreamingAssistant(messages);
            if (streaming) {
              return {
                ...updateActiveSession((session) => ({
                  ...session,
                  messages: replaceMessage(
                    session.messages,
                    streaming.id,
                    (m) => ({
                      ...m,
                      status: "error",
                    }),
                  ),
                })),
                status: "error",
                errorMessage,
              };
            }
            return { status: "error", errorMessage };
          });
        },

        abortTurn: () => {
          set(() => {
            const messages = activeMessages();
            const streaming = findStreamingAssistant(messages);
            if (streaming) {
              return {
                ...updateActiveSession((session) => ({
                  ...session,
                  messages: replaceMessage(
                    session.messages,
                    streaming.id,
                    (m) => ({
                      ...m,
                      status: "done",
                    }),
                  ),
                })),
                status: "idle" as const,
              };
            }
            return { status: "idle" as const };
          });
        },

        reset: () =>
          set({
            sessions: {},
            sessionOrder: [],
            activeSessionId: null,
            status: "idle",
            errorMessage: null,
            agentThreads: {},
            lastVerifyResult: null,
          }),
      };
    },
    {
      name: "ai-teaching:floating-chat",
      storage: {
        getItem: (name) => {
          try {
            const key = `${name}:${currentStudentId()}`;
            const raw = localStorage.getItem(key);
            return raw ? (JSON.parse(raw) as Record<string, unknown>) : null;
          } catch {
            return null;
          }
        },
        setItem: (name, value) => {
          try {
            const key = `${name}:${currentStudentId()}`;
            localStorage.setItem(key, JSON.stringify(value));
          } catch {
            // silently ignore
          }
        },
        removeItem: (name) => {
          try {
            const key = `${name}:${currentStudentId()}`;
            localStorage.removeItem(key);
          } catch {
            // silently ignore
          }
        },
      } as PersistStorage<PersistedFloatingChatState>,
      partialize: (state) => ({
        sessions: settleSessions(state.sessions),
        sessionOrder: state.sessionOrder,
        activeSessionId: state.activeSessionId,
        agentThreads: state.agentThreads,
      }),
      merge: (persisted, current) => {
        const p = persisted as Partial<FloatingChatState>;
        // 迁移：v1 存的是扁平 agentTurns（不分线程）—— 全部落入点评线程，
        // 学生在阶段线程里看不到旧核验对话，但数据不丢。
        const legacy = (p as { agentTurns?: AgentTurn[] }).agentTurns;
        if (legacy && !p.agentThreads) {
          return {
            ...current,
            ...p,
            agentThreads: { [REVIEW_THREAD]: legacy },
          };
        }
        return { ...current, ...p };
      },
    },
  ),
);
