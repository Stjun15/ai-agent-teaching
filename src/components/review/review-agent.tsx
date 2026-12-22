"use client";

/**
 * 验收评语页的主体（独立路由 `/review`）。
 *
 * 与旧的悬浮球 AgentView 的分工
 * ----------------------------
 * 悬浮球只保留「答疑」；验收移到此页，独占整页宽度，让评语（含 Markdown
 * 标题、代码块、改进建议）完整可读，适合演示与回看。
 *
 * 数据仍复用 `useFloatingChatStore`：
 * - `agentThreads` 按阶段分线程持久化评语对话，刷新/换页不丢；
 * - `lastVerifyResult` 存最近一次 verify_phase 的 passed/total/改进建议数，
 *   供页内结论卡展示。
 *
 * URL：`/review?phase=N`（默认 0）可选 `&autorun=1` 表示挂载后自动跑当前阶段。
 */

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  CircleCheck,
  CornerDownLeft,
  Loader2,
  ShieldCheck,
} from "lucide-react";

import { MarkdownView } from "@/components/chat/markdown-view";
import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/client-api";
import { authHeaders } from "@/lib/client-identity";
import { getCollectedFiles } from "@/lib/collect-student-code";
import { handleSSE } from "@/lib/sse";
import {
  submitValidation,
  type ValidationPipelineStep,
} from "@/lib/submit-validation";
import { cn } from "@/lib/utils";
import { randomUuid } from "@/lib/uuid";
import type { ValidateResponse } from "@/lib/validation-response";
import { parsePhaseIndex, VERIFY_RULES } from "@/lib/verify-rules";
import { useCodeStore } from "@/stores";
import {
  REVIEW_THREAD,
  toAgentHistory,
  useFloatingChatStore,
} from "@/stores/floating-chat";

import { AgentResultCard } from "./agent-result-card";

const AGENT_MODULE_ID = "platform-replica";
const ACCEPT_INTENT = /验收|批改|点评|评一下|过没过|通过吗|能不能过/;
const VERIFY_INTENT =
  /帮我验收|核验|自动核验|验收第?[一二三四五]节|验收第?[一二三四五]斧|验收(启动台|龙骨|结算)|验证.*(阶段|启动台|第一斧|第二斧|第三斧|龙骨|结算)/;
const AFFIRMATIVE =
  /^(要|好|好的|可以|嗯|行|是的|对|麻烦|麻烦了|请|OK|ok|好呀|好啊|需要|验吧|验一下)[吧呢啊呀。！!！]?$/;
const VERIFY_OFFER = /(帮你|来)?(自动)?(验收|核验)|要不要.*验|说一声.*验/;

const PIPELINE_STEPS = [
  { key: "identity", label: "身份确认", desc: "读取当前学生身份" },
  {
    key: "session",
    label: "建会话",
    desc: "POST /api/session，同一挂载内复用",
  },
  {
    key: "validate",
    label: "点评 Agent",
    desc: "POST /api/agent/validate，编排层按清单评分",
  },
  {
    key: "normalize",
    label: "结果归一",
    desc: "issues/suggestions 转统一结构",
  },
  {
    key: "store",
    label: "写报告链路",
    desc: "结果写入 CodeStore → 报告页/掌握度",
  },
] as const;
type PipelineKey = (typeof PIPELINE_STEPS)[number]["key"];

const PHASES = VERIFY_RULES.map((r) => ({
  index: r.phaseIndex,
  title: r.title,
}));

interface AgentTurn {
  id: string;
  role: "student" | "assistant" | "result";
  content: string;
  response?: ValidateResponse;
}

function fromStoredTurns(
  stored: {
    id: string;
    role: "student" | "assistant" | "result";
    content: string;
    result?: {
      totalScore: number;
      level: string;
      isCorrect: boolean;
      usedFallback: boolean;
    };
  }[],
): AgentTurn[] {
  return stored.map((t) =>
    t.role === "result" && t.result
      ? {
          id: t.id,
          role: "result" as const,
          content: t.content,
          response: {
            totalScore: t.result.totalScore,
            level: t.result.level,
            isCorrect: t.result.isCorrect,
            issues: [],
            suggestions: [],
            usedFallback: t.result.usedFallback,
          } as unknown as ValidateResponse,
        }
      : { id: t.id, role: t.role, content: t.content },
  );
}

function toStoredTurn(t: AgentTurn): {
  id: string;
  role: "student" | "assistant" | "result";
  content: string;
  result?: {
    totalScore: number;
    level: string;
    isCorrect: boolean;
    usedFallback: boolean;
  };
} {
  if (t.role === "result") {
    return {
      id: t.id,
      role: "result" as const,
      content: "",
      result: {
        totalScore: t.response?.totalScore ?? 0,
        level: t.response?.level ?? "",
        isCorrect: t.response?.isCorrect ?? false,
        usedFallback: t.response?.usedFallback ?? false,
      },
    };
  }
  return { id: t.id, role: t.role, content: t.content };
}

export function ReviewAgent({
  initialPhase = 0,
  autoRun = false,
  reviewThread = false,
}: {
  initialPhase?: number;
  autoRun?: boolean;
  reviewThread?: boolean;
}) {
  const initial =
    Number.isInteger(initialPhase) &&
    initialPhase >= 0 &&
    initialPhase < PHASES.length
      ? initialPhase
      : 0;
  const startThread = reviewThread ? REVIEW_THREAD : initial;
  const [activeThread, setActiveThread] = useState<number>(startThread);
  const [currentPhase, setCurrentPhase] = useState<number>(initial);
  const [turns, setTurnsState] = useState<AgentTurn[]>(() =>
    fromStoredTurns(
      useFloatingChatStore.getState().agentThreads[startThread] ?? [],
    ),
  );
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pipelineStep, setPipelineStep] = useState<PipelineKey | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [pipelineBusy, setPipelineBusy] = useState(false);
  const [verifySteps, setVerifySteps] = useState<
    { label: string; state: "running" | "done" }[]
  >([]);
  const sessionRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const autoRanRef = useRef(false);

  const lastVerify = useFloatingChatStore((s) => s.lastVerifyResult);

  const setTurns = useCallback(
    (updater: (prev: AgentTurn[]) => AgentTurn[], thread: number) => {
      setTurnsState((prev) => {
        const next = updater(prev);
        useFloatingChatStore.setState((state) => ({
          agentThreads: {
            ...state.agentThreads,
            [thread]: next.map(toStoredTurn),
          },
        }));
        return next;
      });
    },
    [],
  );

  const switchThread = useCallback((thread: number) => {
    setActiveThread(thread);
    setTurnsState(
      fromStoredTurns(
        useFloatingChatStore.getState().agentThreads[thread] ?? [],
      ),
    );
  }, []);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, busy]);

  const validateSubmission = useCallback(async () => {
    setError(null);
    setPipelineError(null);
    setPipelineBusy(true);
    setPipelineStep(null);
    setBusy(true);
    try {
      const store = useCodeStore.getState();
      if (store.moduleId !== AGENT_MODULE_ID) {
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "assistant",
              content:
                "还没读到复刻项目的验收证据。先在复刻页的验收区把证据填好，再回来验收。",
            },
          ],
          REVIEW_THREAD,
        );
        return;
      }
      const content = store.code.trim();
      if (content === "") {
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "assistant",
              content:
                "复刻项目的验收证据还是空的。先在复刻页的验收区把证据填好，再让我验收。",
            },
          ],
          REVIEW_THREAD,
        );
        return;
      }
      setTurns(
        (prev) => [
          ...prev,
          {
            id: randomUuid(),
            role: "assistant",
            content: "正在按复刻项目的验收清单检查你的提交…",
          },
        ],
        REVIEW_THREAD,
      );
      const result = await submitValidation({
        moduleId: AGENT_MODULE_ID,
        content,
        sessionId: sessionRef.current,
        onStep: (step: ValidationPipelineStep) => setPipelineStep(step),
      });
      sessionRef.current = result.sessionId;
      setTurns(
        (prev) => [
          ...prev,
          {
            id: randomUuid(),
            role: "result",
            content: "",
            response: result.response,
          },
        ],
        REVIEW_THREAD,
      );
      setActiveThread(REVIEW_THREAD);
    } catch (err: unknown) {
      const message =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "验收请求失败，请稍后重试。";
      setError(message);
      setPipelineError(message);
    } finally {
      setPipelineBusy(false);
      setBusy(false);
    }
  }, [setTurns]);

  const runAutoVerify = useCallback(
    async (instruction: string, thread: number, phaseHint?: number) => {
      const turnId = randomUuid();
      setTurns(
        (prev) => [...prev, { id: turnId, role: "assistant", content: "" }],
        thread,
      );
      setPipelineBusy(true);
      try {
        const history = toAgentHistory(
          useFloatingChatStore.getState().agentThreads[thread] ?? [],
        );
        await handleSSE(
          "/api/chat",
          {
            content: instruction,
            history,
            moduleId: AGENT_MODULE_ID,
            collectedFiles: getCollectedFiles() ?? undefined,
            phaseHint,
          },
          (event) => {
            if (event.type === "token") {
              setTurns(
                (prev) =>
                  prev.map((t) =>
                    t.id === turnId && t.role === "assistant"
                      ? { ...t, content: t.content + event.data.content }
                      : t,
                  ),
                thread,
              );
            } else if (event.type === "tool_call") {
              setVerifySteps((prev) => [
                ...prev,
                { label: `调用 ${event.data.toolName}`, state: "running" },
              ]);
            } else if (event.type === "tool_result") {
              setVerifySteps((prev) =>
                prev.map((s, i) =>
                  i === prev.length - 1 && s.state === "running"
                    ? { ...s, state: "done" }
                    : s,
                ),
              );
              const result = event.data.result as
                | {
                    details?: {
                      phaseIndex?: number;
                      passed?: number;
                      total?: number;
                      improvements?: number;
                      verified?: boolean;
                    };
                  }
                | undefined;
              const details = result?.details;
              if (
                details &&
                typeof details.phaseIndex === "number" &&
                details.verified === true
              ) {
                useFloatingChatStore.getState().setLastVerifyResult({
                  phaseIndex: details.phaseIndex,
                  passed: details.passed ?? 0,
                  total: details.total ?? 0,
                  improvements: details.improvements ?? 0,
                  at: Date.now(),
                });
              }
            }
          },
          {
            signal: undefined,
            headers: authHeaders(),
            onInvalidFrame: () => {},
          },
        );
      } catch (err: unknown) {
        const message =
          err instanceof ApiError || err instanceof Error
            ? err.message
            : "核验请求失败，请稍后重试。";
        setError(message);
        setPipelineError(message);
      } finally {
        setPipelineBusy(false);
      }
    },
    [setTurns],
  );

  // 浏览器前进/后退导致 ?phase= 变化时同步线程与上下文。
  useEffect(() => {
    const sync = () => {
      const n = Number(
        new URLSearchParams(window.location.search).get("phase"),
      );
      if (Number.isInteger(n) && n >= 0 && n < PHASES.length) {
        setCurrentPhase(n);
        switchThread(n);
      }
    };
    window.addEventListener("popstate", sync);
    return () => window.removeEventListener("popstate", sync);
  }, [switchThread]);

  const runPhaseVerify = useCallback(
    (phaseIndex: number) => {
      if (busy) return;
      if (getCollectedFiles() === null) {
        switchThread(phaseIndex);
        setVerifySteps([{ label: "前置检查：未采集项目代码", state: "done" }]);
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "assistant",
              content:
                "还没读到你的项目代码。先回到复刻页点「选择项目文件夹」采集代码，再回来验收。",
            },
          ],
          phaseIndex,
        );
        return;
      }
      switchThread(phaseIndex);
      setVerifySteps([
        { label: `定位模块：${PHASES[phaseIndex].title}`, state: "done" },
      ]);
      const instruction =
        phaseIndex === 0
          ? "帮我验收启动台"
          : `帮我验收${PHASES[phaseIndex].title}`;
      void runAutoVerify(instruction, phaseIndex);
    },
    [busy, runAutoVerify, setTurns, switchThread],
  );

  // 从复刻页「让 Agent 验收」带 autorun=1 跳来：挂载后自动跑一遍当前阶段。
  // 延时回调里跑，避免 effect 里直接 setState 触发 lint 与 StrictMode 双跑。
  useEffect(() => {
    if (!autoRun || autoRanRef.current) return;
    const timer = window.setTimeout(() => {
      if (autoRanRef.current) return;
      autoRanRef.current = true;
      runPhaseVerify(initial);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autoRun, initial, runPhaseVerify]);

  const handleSend = useCallback(() => {
    const trimmed = text.trim();
    if (trimmed === "" || busy) return;
    setText("");
    setTurns(
      (prev) => [
        ...prev,
        { id: randomUuid(), role: "student", content: trimmed },
      ],
      activeThread,
    );
    const lastAssistant = [...turns]
      .reverse()
      .find((t) => t.role === "assistant");
    const offeredPhase =
      lastAssistant &&
      (VERIFY_OFFER.test(lastAssistant.content) ||
        /继续|下一/.test(lastAssistant.content))
        ? parsePhaseIndex(lastAssistant.content)
        : null;
    if (/^(继续|下一[个步])?$/.test(trimmed) && offeredPhase !== null) {
      const instruction =
        offeredPhase === 0
          ? "帮我验收启动台"
          : `帮我验收${PHASES[offeredPhase].title}`;
      void runAutoVerify(instruction, offeredPhase);
      switchThread(offeredPhase);
      return;
    }
    if (AFFIRMATIVE.test(trimmed) && offeredPhase !== null) {
      const instruction =
        offeredPhase === 0
          ? "帮我验收启动台"
          : `帮我验收${PHASES[offeredPhase].title}`;
      void runAutoVerify(instruction, offeredPhase);
      switchThread(offeredPhase);
      return;
    }
    if (VERIFY_INTENT.test(trimmed)) {
      const phaseIdx = parsePhaseIndex(trimmed);
      const instruction =
        phaseIdx !== null ? `${trimmed}（阶段序号：${phaseIdx}）` : trimmed;
      void runAutoVerify(instruction, phaseIdx ?? activeThread);
      if (phaseIdx !== null) setActiveThread(phaseIdx);
      return;
    }
    if (!ACCEPT_INTENT.test(trimmed)) {
      setTurns(
        (prev) => [
          ...prev,
          {
            id: randomUuid(),
            role: "assistant",
            content:
              "想让我自动核验项目，点上面的阶段按钮或说「帮我验收启动台」这类句子；要按已填证据正式点评，切到「点评」线程说「评一下我的提交」。",
          },
        ],
        activeThread,
      );
      return;
    }
    void validateSubmission();
  }, [
    text,
    busy,
    activeThread,
    turns,
    validateSubmission,
    runAutoVerify,
    setTurns,
    switchThread,
  ]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  const selectPhase = (index: number) => {
    setCurrentPhase(index);
    switchThread(index);
  };

  const conclusion =
    lastVerify && lastVerify.phaseIndex === currentPhase && lastVerify.total > 0
      ? lastVerify
      : null;

  return (
    <div className="flex flex-col gap-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <ShieldCheck className="size-5 text-primary-ink" />
          <div>
            <h1 className="text-2xl font-semibold">验收评语</h1>
            <p className="text-sm text-muted-foreground">
              验收 Agent 逐条核验你的复刻项目，并给出可执行的改进建议
            </p>
          </div>
        </div>
        <Link
          href={`/learn/platform-replica?phase=${currentPhase}`}
          className="inline-flex items-center gap-1.5 rounded-lg border border-rule bg-card px-3 py-2 text-sm text-muted-foreground transition-colors hover:border-primary/30 hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          返回复刻页
        </Link>
      </div>

      {/* 阶段切换 */}
      <div
        className="flex flex-wrap gap-1.5"
        role="tablist"
        aria-label="验收阶段"
      >
        {PHASES.map((phase) => (
          <button
            key={phase.index}
            type="button"
            role="tab"
            aria-selected={activeThread === phase.index}
            onClick={() => selectPhase(phase.index)}
            className={cn(
              "rounded-full border px-3 py-1.5 text-sm transition-colors",
              activeThread === phase.index
                ? "border-primary/40 bg-primary/10 font-medium text-primary-ink"
                : "border-rule bg-card text-muted-foreground hover:border-primary/25 hover:text-foreground",
            )}
          >
            {phase.title}
          </button>
        ))}
        <button
          type="button"
          role="tab"
          aria-selected={activeThread === REVIEW_THREAD}
          onClick={() => switchThread(REVIEW_THREAD)}
          className={cn(
            "rounded-full border px-3 py-1.5 text-sm transition-colors",
            activeThread === REVIEW_THREAD
              ? "border-primary/40 bg-primary/10 font-medium text-primary-ink"
              : "border-rule bg-card text-muted-foreground hover:border-primary/25 hover:text-foreground",
          )}
        >
          整模块点评
        </button>
      </div>

      {/* 结论卡 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3">
        <div className="flex min-w-0 items-center gap-2.5">
          <ShieldCheck className="size-5 shrink-0 text-primary-ink" />
          <div className="min-w-0 text-15">
            {conclusion ? (
              <>
                <span className="font-medium text-foreground">
                  {PHASES[currentPhase]?.title ?? PHASES[0].title}：
                </span>
                <span className="font-semibold text-primary-ink">
                  {conclusion.passed} / {conclusion.total} 通过
                </span>
                <span className="ml-2 text-muted-foreground">
                  改进建议 {conclusion.improvements} 条
                </span>
              </>
            ) : (
              <span className="text-muted-foreground">
                当前阶段：{PHASES[currentPhase]?.title ?? PHASES[0].title} ·
                尚未核验，点右侧按钮让 Agent 验收
              </span>
            )}
          </div>
        </div>
        <Button
          type="button"
          size="sm"
          disabled={busy || pipelineBusy}
          onClick={() => runPhaseVerify(currentPhase)}
        >
          {busy || pipelineBusy ? (
            <Loader2 className="mr-1.5 size-3.5 animate-spin" aria-hidden />
          ) : (
            <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
          )}
          帮我验收这一模块
        </Button>
      </div>

      {/* 执行轨迹 + 工具链 */}
      {verifySteps.length > 0 ? (
        <div className="rounded-xl border border-rule/70 bg-card px-4 py-3">
          <span className="text-sm font-medium text-primary-ink">
            Agent 执行轨迹
          </span>
          <ol className="mt-1.5 flex flex-wrap gap-x-5 gap-y-1">
            {verifySteps.map((s, i) => (
              <li key={i} className="flex items-center gap-1.5 text-sm">
                {s.state === "running" ? (
                  <Loader2
                    className="size-3.5 shrink-0 animate-spin text-primary-ink"
                    aria-hidden
                  />
                ) : (
                  <CircleCheck
                    className="size-3.5 shrink-0 text-ok-ink"
                    aria-hidden
                  />
                )}
                <span className="text-muted-foreground">{s.label}</span>
              </li>
            ))}
          </ol>
        </div>
      ) : null}

      <div className="rounded-xl border border-rule/70 bg-card px-4 py-3">
        <div className="flex items-center justify-between">
          <span className="text-sm font-medium text-muted-foreground">
            验收工具链
          </span>
          {pipelineBusy ? (
            <Loader2 className="size-4 animate-spin text-primary-ink" />
          ) : pipelineError ? (
            <AlertTriangle className="size-4 text-warn-ink" aria-hidden />
          ) : pipelineStep === "store" ? (
            <CircleCheck className="size-4 text-ok-ink" aria-hidden />
          ) : null}
        </div>
        <ol className="mt-2 grid gap-2 sm:grid-cols-5">
          {PIPELINE_STEPS.map((step, i) => {
            const order = PIPELINE_STEPS.findIndex(
              (s) => s.key === pipelineStep,
            );
            const done = pipelineStep !== null && i <= order;
            const active = pipelineStep === step.key;
            return (
              <li
                key={step.key}
                className="flex items-start gap-2 rounded-lg border border-rule/50 bg-background/60 px-2.5 py-2"
              >
                <span
                  aria-hidden
                  className={cn(
                    "mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border text-sm leading-none font-bold",
                    done
                      ? "border-ok/60 bg-ok/10 text-ok-ink"
                      : "border-rule bg-card text-muted-foreground",
                  )}
                >
                  {done ? "✓" : i + 1}
                </span>
                <span className="min-w-0">
                  <span
                    className={cn(
                      "block text-sm leading-tight",
                      done
                        ? "font-medium text-foreground"
                        : "text-muted-foreground",
                    )}
                  >
                    {step.label}
                  </span>
                  <span
                    className={cn(
                      "block text-sm leading-tight",
                      active ? "text-primary-ink" : "text-muted-foreground",
                    )}
                  >
                    {step.desc}
                  </span>
                </span>
              </li>
            );
          })}
        </ol>
        {pipelineError ? (
          <p className="mt-2 text-sm text-warn-ink">{pipelineError}</p>
        ) : null}
      </div>

      {/* 完整评语正文 */}
      <section
        ref={scrollRef}
        aria-label="评语正文"
        className="flex max-h-[640px] flex-col gap-4 overflow-y-auto rounded-xl border bg-card px-5 py-4"
      >
        {turns.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <ShieldCheck className="size-9 text-primary-ink" />
            <p className="text-15 font-medium">
              这个阶段还没有评语，点「帮我验收这一模块」开始
            </p>
            <p className="text-sm text-muted-foreground">
              验收 Agent 会逐条核对代码，并给出可执行的改进建议
            </p>
          </div>
        ) : (
          turns.map((turn) => {
            if (turn.role === "result") {
              if (!turn.response) return null;
              return <AgentResultCard key={turn.id} response={turn.response} />;
            }
            if (turn.role === "student") {
              return (
                <div key={turn.id} className="flex justify-end">
                  <div className="max-w-[80%] rounded-lg bg-primary-strong px-3.5 py-2 text-15 whitespace-pre-wrap text-primary-foreground">
                    {turn.content}
                  </div>
                </div>
              );
            }
            return (
              <div
                key={turn.id}
                className="rounded-lg border border-rule/60 bg-background/60 px-4 py-3 text-15 leading-relaxed"
              >
                {turn.content ? (
                  <MarkdownView source={turn.content} />
                ) : (
                  <span className="inline-flex items-center gap-2 text-sm text-muted-foreground">
                    <Loader2 className="size-3.5 animate-spin" />
                    Agent 正在撰写评语…
                  </span>
                )}
              </div>
            );
          })
        )}
        {busy ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            正在验收，通常需要 6–10 秒…
          </div>
        ) : null}
        {error ? (
          <p className="rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-ink">
            {error}
          </p>
        ) : null}
      </section>

      {/* 继续追问 */}
      <div className="rounded-xl border bg-card px-4 py-3">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="例如：帮我验收第一斧、评一下我的提交"
            rows={1}
            disabled={busy}
            spellCheck={false}
            className={cn(
              "max-h-[120px] min-h-[44px] flex-1 resize-none rounded-lg border border-rule bg-background/60",
              "px-3 py-2 text-15 placeholder:text-muted-foreground",
              "focus:ring-1 focus:ring-ring focus:outline-none",
              "disabled:opacity-50",
            )}
          />
          <Button
            size="icon"
            variant="default"
            aria-label="发送"
            className="size-11 shrink-0"
            disabled={text.trim() === "" || busy}
            onClick={handleSend}
          >
            {busy ? (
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
    </div>
  );
}
