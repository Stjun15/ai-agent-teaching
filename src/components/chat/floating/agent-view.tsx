"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AlertTriangle,
  CircleCheck,
  CornerDownLeft,
  Loader2,
  ShieldCheck,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError } from "@/lib/client-api";
import { authHeaders } from "@/lib/client-identity";
import { getCollectedFiles } from "@/lib/collect-student-code";
import { consumeReplicaVerify } from "@/lib/replica-verify-bridge";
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
import { ModeTabs, PanelSizeButton, type PanelMode } from "./views";

const AGENT_MODULE_ID = "platform-replica";
/** 验收意图：只处理「验收/批改/点评/过没过」这类句子。 */
const ACCEPT_INTENT = /验收|批改|点评|评一下|过没过|通过吗|能不能过/;
/**
 * 自动核验意图：学生说「帮我验收启动台 / 核验第一斧 / 验证一下 XX 阶段」这类句子时，
 * 走 /api/chat 的 verify_phase 工具管线（程序化核验），而不是提交证据点评。
 * 必须先于 ACCEPT_INTENT 判定 ——「帮我验收启动台」同时含「验收」，若先命中
 * ACCEPT_INTENT 会把空表单提交给点评 Agent，出现「让学生填表单」的倒退体验。
 */
const VERIFY_INTENT =
  /帮我验收|核验|自动核验|验收第?[一二三四五]节|验收第?[一二三四五]斧|验收(启动台|龙骨|结算)|验证.*(阶段|启动台|第一斧|第二斧|第三斧|龙骨|结算)/;

/** 本地 UI 形态的 Agent 对话 turn（result 携带完整点评响应）。 */
interface AgentTurnLocal {
  id: string;
  role: "student" | "assistant" | "result";
  content: string;
  response?: ValidateResponse;
}
type AgentTurn = AgentTurnLocal;

/**
 * 从自然语言里抽阶段序号：「启动台」=0、「第一斧/对话骨架/第二节」=1 …
 * 验收 Agent 的发问（「要不要我帮你验收第二节」）与学生回答（「要」）都靠它
 * 把语义落到 verify_phase 的 phaseIndex。
 */

/** 学生对 Agent 提问的肯定应答（配合 VERIFY_OFFER 上下文触发核验）。 */
const AFFIRMATIVE =
  /^(要|好|好的|可以|嗯|行|是的|对|麻烦|麻烦了|请|OK|ok|好呀|好啊|需要|验吧|验一下)[吧呢啊呀。！!！]?$/;

/** 最近一条 assistant 消息是否在提议验收（含「帮你验收/核验/要不要.*验」）。 */
const VERIFY_OFFER = /(帮你|来)?(自动)?(验收|核验)|要不要.*验|说一声.*验/;

/** 工具链面板的可视节点：与 submitValidation 的管线回调一一对应。 */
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

/**
 * 阶段 chips 的数据源 —— 直接复用核验规则常量的 title，不抄第二份。
 * （replica-acceptance.tsx 的状态条同源；两处永远一致。）
 */
const PHASES = VERIFY_RULES.map((r) => ({
  index: r.phaseIndex,
  title: r.title,
}));

/** 持久层 turn（result 只存子集）→ 本地渲染 turn（result 补最小 response）。 */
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

/** 本地渲染 turn → 持久层 turn（result 收敛为五字段子集）。 */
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

/**
 * 验收 Agent。
 *
 * 验收的执行器：证据在页面验收区（useCodeStore），这里把提交链路
 * （submitValidation 共享实现）跑完，工具链面板把管线逐步点亮，
 * 结果就地渲染。会话在本次挂载内复用（sessionRef）。
 */
export function AgentView({
  mode,
  onModeChange,
  onClose,
}: {
  mode: PanelMode;
  onModeChange: (mode: PanelMode) => void;
  onClose: () => void;
}) {
  // Agent 对话持久化：按阶段分线程。activeThread 由阶段 chips 切换（点评
  // 线程用 REVIEW_THREAD）；切线程 = 换一份 turns，互不串台。当前线程从
  // store 恢复（result turn 只存子集，回放补成最小 response）。
  const [activeThread, setActiveThread] = useState<number>(0);
  const [turns, setTurnsState] = useState<AgentTurn[]>(() =>
    fromStoredTurns(useFloatingChatStore.getState().agentThreads[0] ?? []),
  );
  const setTurns = useCallback(
    (updater: (prev: AgentTurn[]) => AgentTurn[], thread: number) => {
      setTurnsState((prev) => {
        const next = updater(prev);
        // 持久化：result turn 只存展示子集（response 的完整对象过大且含
        // dimensions 等渲染专用字段）。显式带 thread —— 流式 token 在
        // appendAgentToken 里也带，防中途切线程把报告写错桶。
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
  /** 切线程：从 store 恢复目标线程的持久化 turns。 */
  const switchThread = useCallback((thread: number) => {
    setActiveThread(thread);
    setTurnsState(
      fromStoredTurns(
        useFloatingChatStore.getState().agentThreads[thread] ?? [],
      ),
    );
  }, []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 工具链面板：最近一次点亮到哪一步；null = 本次会话还没跑过管线。 */
  const [pipelineStep, setPipelineStep] = useState<PipelineKey | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [pipelineBusy, setPipelineBusy] = useState(false);
  /**
   * 核验管线可视化：Agent 执行步骤的实时轨迹（tool_call/tool_result 驱动）。
   * 学生看到的是「Agent 正在读你的代码 → 调用 verify_phase → 报告」，不是黑盒。
   */
  const [verifySteps, setVerifySteps] = useState<
    { label: string; state: "running" | "done" }[]
  >([]);
  const sessionRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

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
                "还没读到复刻项目的验收证据。先在页面下方的「验收证据」区把证据填好，再回来验收。",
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
                "复刻项目的验收证据还是空的。先在页面下方的「验收证据」区填好证据，再让我验收。",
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

  // 自动核验路径：说「帮我验收 XX」→ /api/chat 的 verify_phase 工具管线。
  // token 流进当前 assistant turn；tool_call/tool_result 驱动核验管线
  // 可视化面板 —— 学生看到的不是黑盒，是 Agent 的执行步骤。
  const runAutoVerify = useCallback(
    async (instruction: string, thread: number, phaseHint?: number) => {
      const turnId = randomUuid();
      setTurns(
        (prev) => [...prev, { id: turnId, role: "assistant", content: "" }],
        thread,
      );
      setPipelineBusy(true);
      try {
        // Agent 的对话记忆：只带本线程的 turns（各阶段线程互不串台），
        // 排除 result 结果卡与空占位。映射收敛在 toAgentHistory。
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
            // 子页面 ?phase=N 的真值：服务端据此纠偏模型传的 phaseIndex。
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
              // verify_phase 的 details 里有 passed/total —— 回传页面刷新
              // 状态条（此前恒「未验」的接线缺口）。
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
                // 回传页面刷新状态条（此前恒「未验」的接线缺口）。
                window.dispatchEvent(
                  new CustomEvent("replica:verify-done", {
                    detail: {
                      phaseIndex: details.phaseIndex,
                      passed: details.passed ?? 0,
                      total: details.total ?? 0,
                    },
                  }),
                );
                // 页面验收区的结论卡与面板评语共用同一份工具结果。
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
      } catch (error: unknown) {
        const message =
          error instanceof ApiError || error instanceof Error
            ? error.message
            : "核验请求失败，请稍后重试。";
        setError(message);
        setPipelineError(message);
      } finally {
        setPipelineBusy(false);
      }
    },
    [setTurns],
  );

  /**
   * 复刻页当前子页面：URL ?phase=N 是模块识别的唯一真值（默认 0=启动台，
   * 上下文条始终明示当前模块）。切子页面时页面会 dispatch
   * `replica:phase-changed`，这里同步线程与上下文。
   */
  const [currentPhase, setCurrentPhase] = useState<number>(() =>
    typeof window === "undefined"
      ? 0
      : Number(new URLSearchParams(window.location.search).get("phase")) || 0,
  );
  useEffect(() => {
    const sync = () => {
      const n =
        Number(new URLSearchParams(window.location.search).get("phase")) || 0;
      setCurrentPhase(n);
      switchThread(n);
    };
    window.addEventListener("popstate", sync);
    window.addEventListener("replica:phase-changed", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("replica:phase-changed", sync);
    };
  }, [switchThread]);

  /**
   * 一键验收当前模块：instruction 带阶段序号（history 里模型可读），
   * phaseHint 走 runAutoVerify 的请求字段 —— 模型不参与识别。
   */
  const runPhaseVerify = useCallback(
    (phaseIndex: number) => {
      if (busy) return;
      // 无采集文件时不发请求：轨迹面板直接给前置检查失败 + 引导（省 token）。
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
                "还没读到你的项目代码。先在页面下方点「附带项目代码」选择项目文件夹，采集完成后再点「帮我验收这一模块」。",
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

  // 页面验收区的主按钮只负责开面板 + 留下阶段；面板挂载后取走这次请求，
  // 自动跑一遍当前阶段，学生不必在两处各点一次。
  useEffect(() => {
    // 在延时回调里消费：StrictMode 下 effect 会先挂载→卸载→再挂载，
    // 若在 effect 体里就取走 pending，第一次的 timer 被清掉后第二次拿到的是 null。
    const timer = window.setTimeout(() => {
      const phase = consumeReplicaVerify();
      if (phase !== null && phase >= 0 && phase < PHASES.length) {
        runPhaseVerify(phase);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [runPhaseVerify]);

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

    // 短应答「继续/好/要」：Agent 刚提议验收（或刚核验完某阶段）时，
    // 解析它文案里的阶段，重放核验 —— 不再掉进 fallthrough 引导文案
    // （公网实测：核验完第一斧答「继续」被引导文案接住）。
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

    // 自动核验优先：说「帮我验收启动台/第一板斧」这类句子时走 verify_phase
    // 管线（板斧说法实测漏接，正则补「板斧」）；阶段名序号随请求带给模型。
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

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldCheck className="size-4 shrink-0 text-primary-ink" />
          <span className="truncate text-sm font-semibold">验收 Agent</span>
        </div>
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

      <ModeTabs mode={mode} onChange={onModeChange} />

      <div
        ref={scrollRef}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
      >
        <div className="rounded-md border border-primary/15 bg-primary/5 px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">
          验收范围仅限教学平台复刻的交付内容。结果会写入报告与掌握度，请确认提交的是最终版。
        </div>

        {/* ---- 当前模块上下文条 + 唯一选项：一键验收这一模块 ---- */}
        <div className="rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm text-muted-foreground">
              当前模块：
              <span className="font-medium text-foreground">
                {PHASES[currentPhase]?.title ?? PHASES[0].title}
              </span>
            </span>
          </div>
          <button
            type="button"
            disabled={busy || pipelineBusy}
            onClick={() => runPhaseVerify(currentPhase)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md bg-primary-strong px-3 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-strong/90 disabled:opacity-50"
          >
            {busy || pipelineBusy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <ShieldCheck className="size-3.5" aria-hidden />
            )}
            帮我验收这一模块
          </button>
        </div>

        {/* ---- 核验管线可视化：Agent 执行轨迹实时点亮（非黑盒）---- */}
        {verifySteps.length > 0 ? (
          <div className="rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2">
            <span className="text-sm font-medium text-primary-ink">
              Agent 执行轨迹
            </span>
            <ol className="mt-1 space-y-0.5">
              {verifySteps.map((s, i) => (
                <li key={i} className="flex items-center gap-1.5 text-sm">
                  {s.state === "running" ? (
                    <Loader2
                      className="size-3 shrink-0 animate-spin text-primary-ink"
                      aria-hidden
                    />
                  ) : (
                    <CircleCheck
                      className="size-3 shrink-0 text-ok-ink"
                      aria-hidden
                    />
                  )}
                  <span
                    className={
                      s.state === "running"
                        ? "text-primary-ink"
                        : "text-muted-foreground"
                    }
                  >
                    {s.label}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {/* ---- 工具链面板：验收管线的可视轨道（执行时逐步点亮）---- */}
        <div className="rounded-md border border-rule/60 bg-muted/20 px-2.5 py-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted-foreground">
              验收工具链
            </span>
            {pipelineBusy ? (
              <Loader2 className="size-3 animate-spin text-primary-ink" />
            ) : pipelineError ? (
              <AlertTriangle className="size-3 text-warn-ink" aria-hidden />
            ) : pipelineStep === "store" ? (
              <CircleCheck className="size-3 text-ok-ink" aria-hidden />
            ) : null}
          </div>
          <ol className="mt-1.5 space-y-1">
            {PIPELINE_STEPS.map((step, i) => {
              const order = PIPELINE_STEPS.findIndex(
                (s) => s.key === pipelineStep,
              );
              const done = pipelineStep !== null && i <= order;
              const active = pipelineStep === step.key;
              return (
                <li key={step.key} className="flex items-start gap-1.5">
                  <span
                    aria-hidden
                    className={
                      "mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full border text-sm leading-none font-bold " +
                      (done
                        ? "border-ok/60 bg-ok/10 text-ok-ink"
                        : "border-rule bg-background text-muted-foreground")
                    }
                  >
                    {done ? "✓" : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={
                        "block text-sm leading-tight " +
                        (done
                          ? "font-medium text-foreground"
                          : "text-muted-foreground")
                      }
                    >
                      {step.label}
                    </span>
                    <span
                      className={
                        "block text-sm leading-tight " +
                        (active ? "text-primary-ink" : "text-muted-foreground")
                      }
                    >
                      {step.desc}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
          {pipelineError ? (
            <p className="mt-1.5 text-sm text-warn-ink">{pipelineError}</p>
          ) : null}
        </div>

        {turns.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <ShieldCheck className="size-8 text-primary-ink" />
            <p className="text-sm font-medium">
              把复刻的检验单写好后，直接说验收
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {["帮我验收这一讲", "看看我哪里没过"].map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => {
                    setText(question);
                    inputRef.current?.focus();
                  }}
                  className="rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-foreground"
                >
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => {
            if (turn.role === "result") {
              if (!turn.response) return null;
              return <AgentResultCard key={turn.id} response={turn.response} />;
            }
            const isStudent = turn.role === "student";
            return (
              <div
                key={turn.id}
                className={cn(
                  "flex",
                  isStudent ? "justify-end" : "justify-start",
                )}
              >
                <div
                  className={cn(
                    "max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap",
                    isStudent
                      ? "bg-primary-strong text-primary-foreground"
                      : "bg-muted text-foreground",
                  )}
                >
                  {turn.content}
                </div>
              </div>
            );
          })
        )}

        {busy ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            正在验收，通常需要 6–10 秒…
          </div>
        ) : null}

        {error ? (
          <p className="rounded-md bg-danger-soft px-2.5 py-1.5 text-xs text-danger-ink">
            {error}
          </p>
        ) : null}
      </div>

      <div className="border-t px-3 py-2.5">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="例如：帮我验收这一讲"
            rows={1}
            disabled={busy}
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
    </>
  );
}
