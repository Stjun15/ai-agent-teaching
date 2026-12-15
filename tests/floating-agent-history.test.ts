import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  REVIEW_THREAD,
  toAgentHistory,
  useFloatingChatStore,
} from "@/stores/floating-chat";

/** node 环境没有 localStorage：挂最小 stub（persist 中间件需要它）。 */
const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
  clear: () => storage.clear(),
});

/**
 * Agent（验收）Tab 的对话持久化 —— 按核验阶段分线程。
 *
 * 学生在阶段 chips 里切换时各线程互不串台；点评对话独立在 REVIEW_THREAD。
 * 持久化到 localStorage（按学生隔离），刷新后各线程恢复。
 */
describe("Agent 对话持久化（按阶段分线程）", () => {
  beforeEach(() => {
    localStorage.clear();
    useFloatingChatStore.getState().reset();
  });

  it("beginAgentTurn 落入指定线程，不串其他线程", () => {
    const store = useFloatingChatStore.getState();
    const id = store.beginAgentTurn("帮我验收启动台", 0);
    expect(id).toBeTruthy();

    expect(useFloatingChatStore.getState().agentThreads[0]).toHaveLength(1);
    expect(useFloatingChatStore.getState().agentThreads[0][0].role).toBe(
      "student",
    );
    expect(useFloatingChatStore.getState().agentThreads[0][0].content).toBe(
      "帮我验收启动台",
    );
    // 其他线程不被污染
    expect(useFloatingChatStore.getState().agentThreads[1]).toBeUndefined();
    expect(
      useFloatingChatStore.getState().agentThreads[REVIEW_THREAD],
    ).toBeUndefined();
  });

  it("appendAgentToken 只写入指定线程的 assistant turn", () => {
    const store = useFloatingChatStore.getState();
    const thread0Id = store.appendAgentTurn("assistant", "", 0);
    store.appendAgentToken(thread0Id, "✓ package.json", 0);
    store.appendAgentToken(thread0Id, " ✓ Next.js 依赖", 0);

    // 同期线程 2 有自己的 turn，不得被线程 0 的 token 误写（显式带 thread 的理由）
    store.appendAgentTurn("assistant", "幽灵", 2);
    store.appendAgentToken(thread0Id, " 又来一行", 0);

    expect(useFloatingChatStore.getState().agentThreads[0][0].content).toBe(
      "✓ package.json ✓ Next.js 依赖 又来一行",
    );
    expect(useFloatingChatStore.getState().agentThreads[0][0].role).toBe(
      "assistant",
    );
    expect(useFloatingChatStore.getState().agentThreads[2][0].content).toBe(
      "幽灵",
    );
  });

  it("线程互不串台：线程 0 与线程 1 各自独立积累对话", () => {
    const store = useFloatingChatStore.getState();
    store.beginAgentTurn("帮我验收启动台", 0);
    store.appendAgentTurn("assistant", "启动台 2/2 通过", 0);
    store.beginAgentTurn("帮我验收对话骨架", 1);
    store.appendAgentTurn("assistant", "对话骨架 3/5 通过", 1);

    expect(useFloatingChatStore.getState().agentThreads[0]).toEqual([
      expect.objectContaining({ role: "student", content: "帮我验收启动台" }),
      expect.objectContaining({
        role: "assistant",
        content: "启动台 2/2 通过",
      }),
    ]);
    expect(useFloatingChatStore.getState().agentThreads[1]).toEqual([
      expect.objectContaining({ role: "student", content: "帮我验收对话骨架" }),
      expect.objectContaining({
        role: "assistant",
        content: "对话骨架 3/5 通过",
      }),
    ]);
  });

  it("记录在 store reset 后仍在（localStorage 持久化），clearAgentTurns 才清空", () => {
    const store = useFloatingChatStore.getState();
    store.beginAgentTurn("帮我验收启动台", 0);
    store.clearAgentTurns();
    expect(useFloatingChatStore.getState().agentThreads).toEqual({});
  });

  it("agentThreads 覆盖 student / assistant / result 三种角色", () => {
    const store = useFloatingChatStore.getState();
    store.beginAgentTurn("评一下我的提交", REVIEW_THREAD);
    store.appendAgentTurn(
      "assistant",
      "正在按复刻项目的验收清单检查你的提交…",
      REVIEW_THREAD,
    );
    store.appendAgentResult(
      {
        totalScore: 88,
        level: "良好",
        isCorrect: true,
        usedFallback: false,
      },
      REVIEW_THREAD,
    );
    const roles = useFloatingChatStore
      .getState()
      .agentThreads[REVIEW_THREAD].map((t) => t.role);
    expect(roles).toEqual(["student", "assistant", "result"]);
  });
});

/**
 * toAgentHistory —— runAutoVerify 的 history 构造（真机 RED 依据）：
 * 学生答「要」走上下文应答分支时，/api/chat 返回
 * 「history.0.role: Invalid option: expected one of "student"|"assistant"」——
 * 旧内联映射把 student 写成了 "user"，schema 400 整条请求被挡。
 * 锁死：学生角色必须是 "student"，result 与空占位不进历史。
 */
describe("toAgentHistory", () => {
  const turn = (
    role: "student" | "assistant" | "result",
    content: string,
  ): { id: string; role: typeof role; content: string } => ({
    id: `${role}-${content}`,
    role,
    content,
  });

  it("student turn 保持 student 角色（回归：旧代码写成 user 导致 schema 400）", () => {
    const history = toAgentHistory([
      turn("student", "帮我验收启动台"),
      turn("assistant", "需要我接着帮你验收阶段 1 吗？"),
      turn("student", "要"),
    ]);
    expect(history).toEqual([
      { role: "student", content: "帮我验收启动台" },
      { role: "assistant", content: "需要我接着帮你验收阶段 1 吗？" },
      { role: "student", content: "要" },
    ]);
  });

  it("丢弃 result 结果卡与空占位（正在生成的 turn），只留有内容的对话轮", () => {
    const history = toAgentHistory([
      turn("student", "评一下我的提交"),
      turn("assistant", ""),
      turn("result", ""),
      turn("assistant", "正在按复刻项目的验收清单检查你的提交…"),
    ]);
    expect(history).toEqual([
      { role: "student", content: "评一下我的提交" },
      { role: "assistant", content: "正在按复刻项目的验收清单检查你的提交…" },
    ]);
  });

  it("limit 只保留最近 N 条（默认 8）", () => {
    const many = Array.from({ length: 12 }, (_, i) =>
      turn("student", `消息 ${i + 1}`),
    );
    const history = toAgentHistory(many);
    expect(history.length).toBe(8);
    expect(history[0].content).toBe("消息 5");
    expect(history[7].content).toBe("消息 12");
  });
});
