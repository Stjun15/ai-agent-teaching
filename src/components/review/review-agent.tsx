"use client";

/**
 * 验收评语页的主体（独立路由 `/review`）。
 *
 * 与旧的悬浮球 AgentView 的分工
 * ----------------------------
 * 悬浮球只保留「答疑」；验收移到此页，独占整页宽度，让评语（含 Markdown
 * 标题、代码块、改进建议）完整可读，适合演示与回看。
 *
 * 验收闭环（未通过时怎么改、怎么再提交）
 * ------------------------------------
 * - 未通过：结论卡给「待修复清单」（文件 + 修复指引），主按钮「重新采集并复验」；
 * - 重新采集：页面内直接选项目文件夹（与复刻页同一套只读采集），刷新
 *   sessionStorage 快照与 CodeStore 证据，然后自动再跑一遍当前阶段；
 * - 通过：展示可改进项（不计入通过），下一步按「运行验证 → 下一阶段 →
 *   整模块点评」推进；
 * - 结论与采集快照同寿命（sessionStorage），刷新不丢；快照更新后会提示
 *   结论过期，避免拿旧代码的结论当新结果。
 *
 * 数据
 * ----
 * - `agentThreads` 按阶段分线程持久化评语对话，刷新/换页不丢；
 * - `replica-review-result` 存每个阶段最近一次 verify_phase 的结构化结果，
 *   供结论卡、待修复清单与复刻页结论条共用。
 *
 * URL：`/review?phase=N`（默认 0）可选 `&autorun=1` 表示挂载后自动跑当前阶段。
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  CircleCheck,
  CornerDownLeft,
  Loader2,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { MarkdownView } from "@/components/chat/markdown-view";
import { Button } from "@/components/ui/button";
import {
  usePhaseCheck,
  useReplicaProgress,
  useReviewResult,
  useReviewResults,
} from "@/hooks/use-replica-verification";
import { isPhaseComplete } from "@/lib/auto-verify";
import { ApiError } from "@/lib/client-api";
import { authHeaders } from "@/lib/client-identity";
import {
  buildCodeEvidence,
  getCollectedFiles,
  getCollectedSnapshot,
  type CollectResult,
} from "@/lib/collect-student-code";
import { refreshCheck } from "@/lib/replica-check-store";
import {
  clearPhaseVerified,
  getPhaseProgress,
  markPhaseVerified,
  verifiedPhaseCount,
} from "@/lib/replica-progress";
import {
  reviewResultFromDetails,
  setReviewResult,
} from "@/lib/replica-review-result";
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
import {
  ModuleReviewCard,
  ReviewNextStep,
  ReviewVerdict,
} from "./review-verdict";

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

/**
 * 「客户端是否已 hydrate」的订阅：没有外部事件源，快照恒定。
 *
 * 服务端快照为 false、客户端快照为 true —— 服务端与首次 hydrate 渲染因此
 * 一致（评语先不渲染），挂载后自动切到持久化线程，避免 localStorage 里的
 * 旧评语造成 React 水合不一致（#418）。
 */
const subscribeNoop = () => () => {};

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
  const router = useRouter();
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
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );
  // 水合首屏与服务端一致（空），挂载后再展示持久化线程里的评语。
  const visibleTurns = hydrated ? turns : [];
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pipelineStep, setPipelineStep] = useState<PipelineKey | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [pipelineBusy, setPipelineBusy] = useState(false);
  const [verifySteps, setVerifySteps] = useState<
    { label: string; state: "running" | "done" }[]
  >([]);
  const [collecting, setCollecting] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);
  const sessionRef = useRef<string | null>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const autoRanRef = useRef(false);
  const runningRef = useRef(false);
  const verifyAfterCollectRef = useRef(true);

  const reviewResult = useReviewResult(currentPhase);
  const reviewResults = useReviewResults();
  const check = usePhaseCheck(currentPhase);
  const progress = useReplicaProgress();
  const validationStatus = useCodeStore((state) => state.validationStatus);
  const validationResult = useCodeStore((state) => state.validationResult);

  const phaseProgress = getPhaseProgress(progress, currentPhase);
  const runtimeConfirmed = phaseProgress.runtimeOk;
  const runtimeRules = VERIFY_RULES[currentPhase]?.runtime ?? [];
  const runtimeOk = runtimeRules.filter((item) =>
    runtimeConfirmed.includes(item.label),
  ).length;
  const phaseVerified = phaseProgress.verifiedAt !== null;
  const verifiedCount = verifiedPhaseCount(progress);
  const stale =
    reviewResult !== null &&
    check.collectedAt !== null &&
    reviewResult.collectedAt !== null &&
    check.collectedAt !== reviewResult.collectedAt;
  const conclusionPassed =
    reviewResult !== null &&
    reviewResult.total > 0 &&
    !reviewResult.sparse &&
    reviewResult.passed === reviewResult.total;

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

  const syncUrl = useCallback((thread: number, phase: number) => {
    if (typeof window === "undefined") return;
    const url = new URL(window.location.href);
    if (thread === REVIEW_THREAD) {
      url.searchParams.set("thread", "review");
      url.searchParams.delete("autorun");
    } else {
      url.searchParams.delete("thread");
      url.searchParams.set("phase", String(phase));
      url.searchParams.delete("autorun");
    }
    window.history.replaceState(null, "", url);
  }, []);

  useEffect(() => {
    // preventScroll：评语页再次进入时底部输入框会被 focus，若不阻止滚动会把
    // 整页拽到最底部，结论卡与下一步被顶出屏幕。
    inputRef.current?.focus({ preventScroll: true });
  }, []);

  // 直接打开/刷新 /review 时 CodeStore 是空的：从会话里的采集快照还原证据，
  // 并把模块归属钉在 platform-replica，整模块点评才读得到代码。
  useEffect(() => {
    const store = useCodeStore.getState();
    store.syncModule(AGENT_MODULE_ID);
    const snapshot = getCollectedSnapshot();
    if (!snapshot) return;
    const files = Object.entries(snapshot.files).map(([path, content]) => ({
      path,
      content,
      truncated: false,
    }));
    store.setCode(buildCodeEvidence(files));
  }, []);

  // 静态全过 + 运行验证亲手确认 → 记下阶段通过；重新采集后静态不达标 → 撤销。
  useEffect(() => {
    if (!check.report || check.report.sparse) return;
    if (isPhaseComplete(check.report, runtimeConfirmed)) {
      markPhaseVerified(currentPhase);
    } else {
      clearPhaseVerified(currentPhase);
    }
  }, [currentPhase, check.report, runtimeConfirmed]);

  const validateSubmission = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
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
                "复刻项目的验收证据还是空的。先在复刻页的验收区采集项目代码，再回来点评。",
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
      runningRef.current = false;
      setPipelineBusy(false);
      setBusy(false);
    }
  }, [setTurns]);

  const runAutoVerify = useCallback(
    async (instruction: string, thread: number, phaseHint?: number) => {
      if (runningRef.current) return;
      runningRef.current = true;
      const turnId = randomUuid();
      setTurns(
        (prev) => [...prev, { id: turnId, role: "assistant", content: "" }],
        thread,
      );
      setBusy(true);
      setPipelineBusy(true);
      setError(null);
      setPipelineError(null);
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
                { details?: unknown } | undefined;
              const snapshot = getCollectedSnapshot();
              const parsed = reviewResultFromDetails(result?.details, {
                at: snapshot?.at ?? null,
                fileCount: snapshot ? Object.keys(snapshot.files).length : 0,
              });
              if (parsed) setReviewResult(parsed);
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
        runningRef.current = false;
        setBusy(false);
        setPipelineBusy(false);
      }
    },
    [setTurns],
  );

  // 浏览器前进/后退导致 ?phase= / ?thread= 变化时同步线程与上下文。
  useEffect(() => {
    const sync = () => {
      const params = new URLSearchParams(window.location.search);
      if (params.get("thread") === "review") {
        setActiveThread(REVIEW_THREAD);
        setTurnsState(
          fromStoredTurns(
            useFloatingChatStore.getState().agentThreads[REVIEW_THREAD] ?? [],
          ),
        );
        return;
      }
      const n = Number(params.get("phase"));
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
      if (runningRef.current) return;
      setCurrentPhase(phaseIndex);
      switchThread(phaseIndex);
      syncUrl(phaseIndex, phaseIndex);
      setError(null);
      if (getCollectedFiles() === null) {
        setVerifySteps([{ label: "前置检查：未采集项目代码", state: "done" }]);
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "assistant",
              content:
                "还没读到你的项目代码。先点上面的「选择项目文件夹」采集代码，再回来验收。",
            },
          ],
          phaseIndex,
        );
        return;
      }
      setVerifySteps([
        { label: `定位模块：${PHASES[phaseIndex].title}`, state: "done" },
      ]);
      const instruction =
        phaseIndex === 0
          ? "帮我验收启动台"
          : `帮我验收${PHASES[phaseIndex].title}`;
      void runAutoVerify(instruction, phaseIndex, phaseIndex);
    },
    [runAutoVerify, setTurns, switchThread, syncUrl],
  );

  // 从复刻页「让 Agent 验收」带 autorun=1 跳来：挂载后自动跑一遍当前阶段。
  // 延时回调里跑，避免 effect 里直接 setState 触发 lint 与 StrictMode 双跑。
  useEffect(() => {
    if (!autoRun || reviewThread || autoRanRef.current) return;
    const timer = window.setTimeout(() => {
      if (autoRanRef.current) return;
      autoRanRef.current = true;
      // 没采集过代码时不自动跑：结论卡会给出「选择项目文件夹并验收」。
      if (getCollectedFiles() === null) return;
      runPhaseVerify(initial);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [autoRun, reviewThread, initial, runPhaseVerify]);

  /** 采集完成后：刷新 CodeStore 证据与本地速查，按需自动复验。 */
  const applyCollected = async (
    run: () => Promise<CollectResult>,
    verifyAfter: boolean,
  ) => {
    setCollecting(true);
    setCollectError(null);
    setError(null);
    try {
      const result = await run();
      if (result.files.length === 0) {
        setCollectError(
          "没有读到可验收的源码文件——请确认选择的是教学平台项目根目录。",
        );
        return;
      }
      useCodeStore.getState().setCode(buildCodeEvidence(result.files));
      refreshCheck(currentPhase);
      const phase = currentPhase;
      if (verifyAfter) {
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "student",
              content: `已修改代码，重新采集并复验（${result.files.length} 个文件）`,
            },
          ],
          phase,
        );
        setVerifySteps([
          { label: `重新采集：${result.files.length} 个文件`, state: "done" },
          { label: `定位模块：${PHASES[phase].title}`, state: "done" },
        ]);
        const instruction =
          phase === 0 ? "帮我验收启动台" : `帮我验收${PHASES[phase].title}`;
        void runAutoVerify(instruction, phase, phase);
      } else {
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "student",
              content: `已采集项目代码（${result.files.length} 个文件）`,
            },
          ],
          activeThread,
        );
      }
    } catch (err: unknown) {
      // 用户取消选择（AbortError）不当作失败，只清提示。
      if (err instanceof DOMException && err.name === "AbortError") {
        setCollectError(null);
      } else {
        setCollectError(
          err instanceof Error ? err.message : "采集失败，请重试。",
        );
      }
    } finally {
      setCollecting(false);
    }
  };

  const handleRecollect = async (verifyAfter: boolean) => {
    if (collecting || busy) return;
    const { showDirectoryPickerSupported } =
      await import("@/lib/collect-student-code");
    // secure context（HTTPS / localhost）：走 File System Access API。
    if (showDirectoryPickerSupported()) {
      await applyCollected(async () => {
        const { collectStudentCode, getLastCollectResult } =
          await import("@/lib/collect-student-code");
        await collectStudentCode();
        return (
          getLastCollectResult() ?? {
            files: [],
            stoppedEarly: false,
            skippedCount: 0,
          }
        );
      }, verifyAfter);
      return;
    }
    // http 公网入口：showDirectoryPicker 不存在 → 触发隐藏的
    // webkitdirectory input（普通文件选择器，不受 secure context 限制）。
    verifyAfterCollectRef.current = verifyAfter;
    fileInputRef.current?.click();
  };

  const handleFileInputChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    const verifyAfter = verifyAfterCollectRef.current;
    await applyCollected(async () => {
      const { collectFromFileList } =
        await import("@/lib/collect-student-code");
      return collectFromFileList(files);
    }, verifyAfter);
    event.target.value = "";
  };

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
      setCurrentPhase(offeredPhase);
      setActiveThread(offeredPhase);
      syncUrl(offeredPhase, offeredPhase);
      void runAutoVerify(instruction, offeredPhase, offeredPhase);
      return;
    }
    if (AFFIRMATIVE.test(trimmed) && offeredPhase !== null) {
      const instruction =
        offeredPhase === 0
          ? "帮我验收启动台"
          : `帮我验收${PHASES[offeredPhase].title}`;
      setCurrentPhase(offeredPhase);
      setActiveThread(offeredPhase);
      syncUrl(offeredPhase, offeredPhase);
      void runAutoVerify(instruction, offeredPhase, offeredPhase);
      return;
    }
    if (VERIFY_INTENT.test(trimmed)) {
      const phaseIdx = parsePhaseIndex(trimmed);
      const target = phaseIdx ?? currentPhase;
      const instruction =
        phaseIdx !== null ? `${trimmed}（阶段序号：${phaseIdx}）` : trimmed;
      if (phaseIdx !== null) {
        setCurrentPhase(phaseIdx);
        setActiveThread(phaseIdx);
        syncUrl(phaseIdx, phaseIdx);
      }
      void runAutoVerify(instruction, target, target);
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
              "想让我自动核验项目，点上面的阶段按钮或说「帮我验收启动台」这类句子；要按已采集证据正式点评，切到「整模块点评」说「评一下我的提交」。",
          },
        ],
        activeThread,
      );
      return;
    }
    void validateSubmission();
  }, [
    text,
    setText,
    busy,
    activeThread,
    currentPhase,
    turns,
    validateSubmission,
    runAutoVerify,
    setTurns,
    syncUrl,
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
    setError(null);
    setCollectError(null);
    setVerifySteps([]);
    syncUrl(index, index);
  };

  const openReviewThread = () => {
    switchThread(REVIEW_THREAD);
    syncUrl(REVIEW_THREAD, currentPhase);
  };

  const goVerifyNextPhase = () => {
    const next = currentPhase + 1;
    if (next >= PHASES.length) return;
    setCollectError(null);
    runPhaseVerify(next);
  };

  const displayError = collectError ?? error;
  const retryAction = collectError
    ? () => void handleRecollect(activeThread !== REVIEW_THREAD)
    : () => runPhaseVerify(currentPhase);

  const renderTurn = (turn: AgentTurn) => {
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
  };

  // 阶段线程里最近一次「重新采集并复验」之前的评语折叠起来：
  // 页面停在最新一轮结果上，旧结论（如 11/12）不再抢视线。
  const lastRecollectIndex =
    activeThread !== REVIEW_THREAD
      ? visibleTurns.reduce(
          (found, turn, index) =>
            turn.role === "student" &&
            turn.content.startsWith("已修改代码，重新采集并复验")
              ? index
              : found,
          -1,
        )
      : -1;
  const earlierTurns =
    lastRecollectIndex > 0 ? visibleTurns.slice(0, lastRecollectIndex) : [];
  const currentTurns =
    lastRecollectIndex > 0
      ? visibleTurns.slice(lastRecollectIndex)
      : visibleTurns;

  return (
    <div className="flex flex-col gap-5">
      <p className="sr-only" aria-live="polite">
        {reviewResult
          ? `${PHASES[currentPhase].title}：${reviewResult.passed} / ${reviewResult.total}，${conclusionPassed ? "通过" : "未通过"}`
          : ""}
      </p>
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
        {PHASES.map((phase) => {
          const verified =
            getPhaseProgress(progress, phase.index).verifiedAt !== null;
          const result = reviewResults[phase.index];
          const failed =
            result !== undefined &&
            result.total > 0 &&
            !result.sparse &&
            result.passed < result.total;
          return (
            <button
              key={phase.index}
              type="button"
              role="tab"
              aria-selected={activeThread === phase.index}
              onClick={() => selectPhase(phase.index)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
                activeThread === phase.index
                  ? "border-primary/40 bg-primary/10 font-medium text-primary-ink"
                  : "border-rule bg-card text-muted-foreground hover:border-primary/25 hover:text-foreground",
              )}
            >
              {verified ? (
                <CheckCircle2
                  className="size-3.5 shrink-0 text-ok-ink"
                  aria-hidden
                />
              ) : failed ? (
                <XCircle
                  className="size-3.5 shrink-0 text-danger-ink"
                  aria-hidden
                />
              ) : null}
              {phase.title}
            </button>
          );
        })}
        <button
          type="button"
          role="tab"
          aria-selected={activeThread === REVIEW_THREAD}
          onClick={openReviewThread}
          className={cn(
            "inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm transition-colors",
            activeThread === REVIEW_THREAD
              ? "border-primary/40 bg-primary/10 font-medium text-primary-ink"
              : "border-rule bg-card text-muted-foreground hover:border-primary/25 hover:text-foreground",
          )}
        >
          整模块点评
          <span className="text-sm text-muted-foreground tabular-nums">
            {verifiedCount}/{PHASES.length}
          </span>
        </button>
      </div>

      {activeThread === REVIEW_THREAD ? (
        <>
          <ModuleReviewCard
            progress={progress}
            results={reviewResults}
            latestScore={
              validationStatus === "done" && validationResult
                ? {
                    totalScore: validationResult.totalScore,
                    level: validationResult.level,
                    isCorrect: validationResult.isCorrect,
                  }
                : null
            }
            hasSnapshot={check.collectedAt !== null || check.fileCount > 0}
            snapshotFileCount={check.fileCount}
            busy={busy}
            collecting={collecting}
            onSelectPhase={selectPhase}
            onSubmit={() => void validateSubmission()}
            onRecollect={() => void handleRecollect(false)}
          />
          {displayError ? (
            <p className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-2.5 text-sm text-danger-ink">
              {displayError}
            </p>
          ) : null}
        </>
      ) : (
        <>
          <ReviewVerdict
            phaseTitle={PHASES[currentPhase].title}
            result={reviewResult}
            snapshotAt={check.collectedAt}
            snapshotFileCount={check.fileCount}
            stale={stale}
            busy={busy}
            collecting={collecting}
            error={displayError}
            onVerify={() => runPhaseVerify(currentPhase)}
            onRecollect={() => void handleRecollect(true)}
            onRetry={retryAction}
          />
          {conclusionPassed && !stale && !busy && !collecting ? (
            <ReviewNextStep
              phaseIndex={currentPhase}
              phaseVerified={phaseVerified}
              runtimeTotal={runtimeRules.length}
              runtimeConfirmed={runtimeOk}
              verifiedCount={verifiedCount}
              onGoReplicaAccept={() =>
                router.push(
                  `/learn/platform-replica?phase=${currentPhase}&view=accept`,
                )
              }
              onNextPhase={() =>
                router.push(`/learn/platform-replica?phase=${currentPhase + 1}`)
              }
              onVerifyNextPhase={goVerifyNextPhase}
              onSubmitModule={openReviewThread}
            />
          ) : null}
        </>
      )}

      {/* 执行轨迹（阶段核验） */}
      {activeThread !== REVIEW_THREAD && verifySteps.length > 0 ? (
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

      {/* 验收工具链（整模块点评的提交流水线） */}
      {activeThread === REVIEW_THREAD ||
      pipelineStep !== null ||
      pipelineError !== null ? (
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
      ) : null}

      {/* 完整评语正文 */}
      <section
        aria-label="评语正文"
        className="flex flex-col gap-4 rounded-xl border bg-card px-5 py-4"
      >
        {visibleTurns.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-10 text-center">
            <ShieldCheck className="size-9 text-primary-ink" />
            <p className="text-15 font-medium">
              {activeThread === REVIEW_THREAD
                ? "还没有整模块点评，点上面的「提交整模块点评」开始"
                : "这个阶段还没有评语，点上面的「开始验收」开始"}
            </p>
            <p className="text-sm text-muted-foreground">
              验收 Agent 会逐条核对代码，并给出可执行的改进建议
            </p>
          </div>
        ) : (
          <>
            {earlierTurns.length > 0 ? (
              <details className="rounded-lg border border-rule/60 bg-background/40 px-4 py-2.5">
                <summary className="cursor-pointer text-sm text-muted-foreground">
                  上一轮评语与对话（{earlierTurns.length} 条）· 点击展开
                </summary>
                <div className="mt-3 flex flex-col gap-4">
                  {earlierTurns.map(renderTurn)}
                </div>
              </details>
            ) : null}
            {currentTurns.map(renderTurn)}
          </>
        )}
        {busy ? (
          <div className="flex items-center gap-2 text-sm text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            正在{activeThread === REVIEW_THREAD ? "点评" : "验收"}，通常需要
            6–10 秒…
          </div>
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
            placeholder={
              activeThread === REVIEW_THREAD
                ? "例如：评一下我的提交、哪里还能改进？"
                : "例如：帮我验收第一斧、这一项怎么改？"
            }
            rows={1}
            disabled={busy || collecting}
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
            disabled={text.trim() === "" || busy || collecting}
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

      <input
        ref={fileInputRef}
        type="file"
        {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
        multiple
        aria-hidden
        tabIndex={-1}
        className="hidden"
        onChange={handleFileInputChange}
      />
    </div>
  );
}
