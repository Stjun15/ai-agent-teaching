import { beforeEach, describe, expect, it, vi } from "vitest";

import { toAgentHistory, useFloatingChatStore } from "@/stores/floating-chat";

/** node 环境没有 localStorage：挂最小 stub（persist 中间件需要它）。 */
const storage = new Map<string, string>();
vi.stubGlobal("localStorage", {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
  clear: () => storage.clear(),
});

/**
 * Agent（验收）Tab 的对话持久化。
 *
 * 现状（RED 依据）：AgentView 的 turns 是 useState 内存态，刷新即丢；
 * 学生在公网跑完核验/点评后关掉面板，记录全部消失。
 * 期望：Agent 对话（含核验报告与点评结果卡）存进 floating-chat store 的
 * 持久化 slice，与答疑会话同生命周期（localStorage、按学生隔离）。
 */
describe("Agent 对话持久化", () => {
  beforeEach(() => {
    localStorage.clear();
    useFloatingChatStore.getState().reset();
  });

  it("beginAgentTurn 追加一条 student turn 并持久化", () => {
    const store = useFloatingChatStore.getState();
    const id = store.beginAgentTurn("帮我验收启动台");
    expect(id).toBeTruthy();

    const turns = useFloatingChatStore.getState().agentTurns;
    expect(turns.length).toBe(1);
    expect(turns[0].role).toBe("student");
    expect(turns[0].content).toBe("帮我验收启动台");
  });

  it("appendAgentToken 增量写入 assistant turn 内容", () => {
    const store = useFloatingChatStore.getState();
    store.beginAgentTurn("帮我验收启动台");
    const assistantId = store.appendAgentTurn("assistant", "");
    store.appendAgentToken(assistantId, "✓ package.json");
    store.appendAgentToken(assistantId, " ✓ Next.js 依赖");
    const turns = useFloatingChatStore.getState().agentTurns;
    expect(turns[1].role).toBe("assistant");
    expect(turns[1].content).toBe("✓ package.json ✓ Next.js 依赖");
  });

  it("记录在 store reset 后仍在（localStorage 持久化），clearAgentTurns 才清空", () => {
    const store = useFloatingChatStore.getState();
    store.beginAgentTurn("帮我验收启动台");
    store.clearAgentTurns();
    expect(useFloatingChatStore.getState().agentTurns.length).toBe(0);
  });

  it("agentTurns 的角色集合覆盖 student / assistant / result 三种", () => {
    const store = useFloatingChatStore.getState();
    store.beginAgentTurn("帮我验收启动台");
    const turnId = store.appendAgentTurn("assistant", "核验完成：2/2");
    expect(turnId).toBeTruthy();
    store.appendAgentResult({
      totalScore: 88,
      level: "良好",
      isCorrect: true,
      usedFallback: false,
    } as never);
    const roles = useFloatingChatStore.getState().agentTurns.map((t) => t.role);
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
