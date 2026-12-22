"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  FileText,
  FolderOpen,
  MessageSquare,
  ShieldCheck,
} from "lucide-react";

import { InlineMarkdown } from "@/components/chat/markdown-view";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";
import { WorkspaceActionBar } from "@/components/ui/workspace-action-bar";

import { DifficultyBadge } from "@/components/learn/difficulty-badge";
import { ReplicaLessonDrawer } from "@/components/learn/replica-lesson-drawer";
import { ReplicaAcceptance } from "@/components/learn/replica-acceptance";
import { useReplicaPhase } from "@/hooks/use-replica-phase";
import {
  usePhaseCheck,
  useReplicaProgress,
} from "@/hooks/use-replica-verification";
import { useCodeStore, useQaStore } from "@/stores";

import {
  REPLICA_PHASES,
  type PreKnowledgeEntry,
  type ReplicaPhase,
} from "@/lib/platform-replica-phases";
import { getPhaseProgress, verifiedPhaseCount } from "@/lib/replica-progress";
import { getPhaseRules } from "@/lib/verify-rules";
import type { TeachingModule } from "@/lib/modules";

interface PhaseLesson {
  content: string | null;
  error: string | null;
}

export function PlatformReplicaWorkspace({
  teachingModule,
  allModules,
}: {
  teachingModule: TeachingModule;
  allModules: readonly TeachingModule[];
}) {
  const { phaseIndex: activePhaseIndex, setPhaseIndex: setActivePhaseIndex } =
    useReplicaPhase(REPLICA_PHASES.length);
  /** 每个阶段的讲义独立缓存：切回看过的阶段不会串内容。 */
  const [lessons, setLessons] = useState<Record<number, PhaseLesson>>({});
  /** 讲义退到抽屉：桌面右缘书脊，窄屏用阶段卡标题行的「讲义」按钮打开。 */
  const [lessonOpen, setLessonOpen] = useState(false);
  /** 主视图只有两个：任务清单与本阶段验收。 */
  const [view, setView] = useState<"tasks" | "accept">("tasks");

  const progress = useReplicaProgress();
  const check = usePhaseCheck(activePhaseIndex);
  const phaseProgress = getPhaseProgress(progress, activePhaseIndex);
  const phaseVerified = phaseProgress.verifiedAt !== null;
  const verifiedCount = verifiedPhaseCount(progress);
  const acceptBadge = phaseVerified
    ? "已通过"
    : !check.report
      ? "未采集"
      : check.report.sparse
        ? "未匹配"
        : `${check.report.passed}/${check.report.total}`;

  const lesson = lessons[activePhaseIndex];
  const wikiContent = lesson?.content ?? null;
  const wikiError = lesson?.error ?? null;
  const wikiLoading = lesson === undefined;

  /** 切阶段统一入口：回到任务清单，并把视线带回阶段卡顶部。 */
  const goToPhase = useCallback(
    (index: number) => {
      setActivePhaseIndex(index);
      setView("tasks");
      window.requestAnimationFrame(() => {
        document
          .getElementById("replica-phase")
          ?.scrollIntoView({ behavior: "smooth", block: "start" });
      });
    },
    [setActivePhaseIndex],
  );

  // 与 ModuleWorkspace 同一条规则：进复刻就清掉其它讲留下的草稿与点评结果。
  useEffect(() => {
    useCodeStore.getState().syncModule(teachingModule.id);
    useQaStore.getState().syncModule(teachingModule.id);
  }, [teachingModule.id]);

  // 从评语页「去确认运行验证」带 view=accept 回来：直接打开本阶段验收视图。
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("view") === "accept") setView("accept");
  }, []);

  /**
   * 按阶段拉取讲义。
   *
   * 每个阶段的正文单独缓存：`lessons[阶段]` 既代表「已加载完成」，
   * 也保存该阶段自己的内容。这样切回看过的阶段不会停在上一阶段的正文上。
   * 失败只影响当前阶段；点「重试」会删掉该阶段的缓存，让 effect 重新拉取。
   */
  useEffect(() => {
    if (lessons[activePhaseIndex]) return;

    let cancelled = false;
    const phaseId = String(activePhaseIndex).padStart(2, "0");

    void (async () => {
      try {
        const res = await fetch(
          `/api/module-content?moduleId=platform-replica-${phaseId}`,
        );
        if (!res.ok) {
          const body = await res.json().catch(() => ({}));
          throw new Error(
            (body as { message?: string }).message ?? String(res.status),
          );
        }
        const data = (await res.json()) as { content: string };
        if (cancelled) return;
        setLessons((prev) => ({
          ...prev,
          [activePhaseIndex]: { content: data.content, error: null },
        }));
      } catch (err: unknown) {
        if (cancelled) return;
        setLessons((prev) => ({
          ...prev,
          [activePhaseIndex]: {
            content: null,
            error: err instanceof Error ? err.message : String(err),
          },
        }));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [activePhaseIndex, lessons]);

  const retryLesson = useCallback(() => {
    setLessons((prev) => {
      const next = { ...prev };
      delete next[activePhaseIndex];
      return next;
    });
  }, [activePhaseIndex]);

  const prerequisiteNames = teachingModule.prerequisites.map(
    (id) => allModules.find((m) => m.id === id)?.name ?? id,
  );
  const phase = REPLICA_PHASES[activePhaseIndex];

  return (
    // 项目复刻工作台与普通模块共用全局暖纸背景，阶段导航保留清晰的时间线。
    <div className="relative isolate flex w-full flex-1 flex-col bg-background">
      <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
      <PageContainer as="main" size="workspace" className="flex-1 py-5">
        <nav
          aria-label="面包屑"
          className="mb-2.5 text-sm text-muted-foreground"
        >
          <ol className="flex items-center gap-1">
            <li>
              <Link
                href="/learn"
                className="underline-offset-4 hover:underline"
              >
                学习中心
              </Link>
            </li>
            <ChevronRight className="size-3" aria-hidden />
            <li className="text-foreground">{teachingModule.name}</li>
          </ol>
        </nav>

        <PageHeader
          compact
          eyebrow="Project replica"
          title={teachingModule.name}
          description="这一讲在浏览器外完成：命令敲在你自己的终端里，代码写在你自己的项目里。产出是一个能在 localhost:3000 跑通的本地服务，不用部署上线。这个页面是你的任务卡、验收速查和导师——卡住了随时问。"
          meta={
            <>
              <DifficultyBadge difficulty={teachingModule.difficulty} />
              <span>
                前置：
                {prerequisiteNames.length > 0
                  ? prerequisiteNames.join("、")
                  : "无"}
              </span>
              <span>
                第 {activePhaseIndex + 1} / {REPLICA_PHASES.length} 阶段
              </span>
            </>
          }
        />

        {/* 复刻这一讲也有专属讨论帖：项目制的坑往往最值得留在论坛里。 */}
        <div className="mt-3">
          <Link
            href="/forum?module=platform-replica"
            className="inline-flex items-center gap-1.5 text-15 text-muted-foreground underline-offset-4 transition-colors hover:text-primary-ink hover:underline"
          >
            <MessageSquare className="size-4" aria-hidden />
            本节论坛 · 卡住就在这里提问和回答
          </Link>
        </div>

        {/* ---- 移动端横向站点条：< md 时从双栏的左栏提出来，sticky 才有
            整页文档作滑动余地（左栏高度只等于自身内容，sticky 在里面滚不走）。
            md+ 这条不渲染，竖排星轨在双栏左栏里原样保留。
            吸顶偏移取 --nav-h（顶栏高度 token），不再写量出来的 73px。 ---- */}
        <nav
          aria-label="搭建阶段"
          className="sticky top-[var(--nav-h)] z-10 -mx-4 border-b border-rule/60 bg-background/95 px-4 py-2 backdrop-blur md:hidden"
        >
          <div className="mx-auto max-w-md">
            <div className="flex items-baseline justify-between gap-2 text-sm text-muted-foreground tabular-nums">
              <span>
                {String(activePhaseIndex + 1).padStart(2, "0")} /{" "}
                {String(REPLICA_PHASES.length).padStart(2, "0")} · 阶段进度
              </span>
              <span>
                已验收 {verifiedCount} / {REPLICA_PHASES.length} 阶段
              </span>
            </div>
            <p className="mt-0.5 line-clamp-2 text-15 font-semibold text-foreground">
              {phase?.title ?? "阶段"}
            </p>
            <ol className="mt-1.5 flex items-center justify-between gap-1.5">
              {REPLICA_PHASES.map((p, i) => {
                const isActive = i === activePhaseIndex;
                const isVerified =
                  getPhaseProgress(progress, i).verifiedAt !== null;
                return (
                  <li key={p.index}>
                    <button
                      type="button"
                      onClick={() => goToPhase(i)}
                      aria-current={isActive ? "step" : undefined}
                      aria-label={`${p.title}${isVerified ? "，已验收" : isActive ? "，进行中" : "，未开始"}`}
                      className={
                        "flex size-8 items-center justify-center rounded-full border text-sm font-medium tabular-nums transition-colors " +
                        (isVerified
                          ? "border-ok bg-ok text-primary-foreground"
                          : isActive
                            ? "border-primary bg-accent text-primary-ink ring-2 ring-ring/40"
                            : "border-rule bg-card text-muted-foreground hover:border-primary/40 hover:text-foreground")
                      }
                    >
                      {isVerified ? <Check className="size-3.5" /> : i + 1}
                    </button>
                  </li>
                );
              })}
            </ol>
          </div>
        </nav>

        {/* ---- 双栏：阶段导航 + 阶段详情 ---- */}
        <div className="mt-4 grid min-w-0 gap-5 md:grid-cols-[240px_minmax(0,1fr)]">
          {/* 左栏只保留阶段导航；不再用星空填充长页面的空白。 */}
          <div className="flex min-w-0 flex-col max-md:hidden">
            <nav
              aria-label="搭建阶段"
              className="relative flex flex-col md:sticky md:top-20 md:z-10 md:max-h-[calc(100vh-6rem)] md:overflow-y-auto md:rounded-lg md:bg-background/80 md:py-2 md:pr-1 md:backdrop-blur-sm"
            >
              <div className="flex items-baseline justify-between gap-2 px-3">
                <span className="text-sm font-medium">阶段进度</span>
                <span className="text-sm text-muted-foreground tabular-nums">
                  {verifiedCount} / {REPLICA_PHASES.length}
                </span>
              </div>
              <div className="mx-3 mt-2 h-1 overflow-hidden rounded-full bg-muted">
                <span
                  className="block h-full rounded-full bg-primary transition-[width] duration-300"
                  style={{
                    width: `${(verifiedCount / REPLICA_PHASES.length) * 100}%`,
                  }}
                />
              </div>

              {/* 阶段连线：只作视觉引导，状态由圆点与文字表达。 */}
              <div
                aria-hidden
                className="absolute top-16 bottom-10 left-[22px] hidden w-px bg-rule/70 md:block"
              />

              <ol className="relative mt-3 flex flex-col gap-1.5">
                {REPLICA_PHASES.map((p, i) => {
                  const isActive = i === activePhaseIndex;
                  const isVerified =
                    getPhaseProgress(progress, i).verifiedAt !== null;
                  const status = isVerified
                    ? isActive
                      ? "已通过"
                      : "已验收"
                    : isActive
                      ? "进行中"
                      : "未开始";

                  return (
                    <li key={p.index}>
                      <button
                        type="button"
                        onClick={() => goToPhase(i)}
                        aria-current={isActive ? "step" : undefined}
                        className={
                          "relative flex w-full items-start gap-2.5 rounded-lg px-3 py-2.5 text-left transition-colors " +
                          (isActive ? "bg-card shadow-sm" : "hover:bg-muted/50")
                        }
                      >
                        <span
                          className={
                            "relative z-10 mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border text-sm font-medium tabular-nums " +
                            (isVerified
                              ? "border-ok bg-ok text-primary-foreground"
                              : isActive
                                ? "border-primary bg-accent font-bold text-primary-ink"
                                : "border-rule bg-background text-muted-foreground")
                          }
                        >
                          {isVerified ? <Check className="size-3" /> : i + 1}
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="flex items-start justify-between gap-2">
                            <span
                              className={
                                "text-sm leading-relaxed text-pretty " +
                                (isActive ? "font-semibold " : "font-medium ") +
                                (isVerified || isActive
                                  ? "text-foreground"
                                  : "text-muted-foreground")
                              }
                            >
                              {p.title}
                            </span>
                            <span
                              className={
                                "shrink-0 text-sm " +
                                (isVerified
                                  ? "text-ok-ink"
                                  : isActive
                                    ? "text-warn-ink"
                                    : "text-muted-foreground")
                              }
                            >
                              {status}
                            </span>
                          </span>
                          <span className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                            {p.goal}
                          </span>
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ol>
              <p className="mt-3 px-3 text-sm text-muted-foreground">
                验收逐阶段保存 · 刷新不丢
              </p>
            </nav>
          </div>

          {/* min-w-0：grid 子项默认 min-width:auto，里面一段长句/pre
            会把这一列撑到 570px，窄屏就横向溢出（实测 196px）。 */}
          <div className="flex min-w-0 flex-col gap-4">
            {!phase ? (
              <p className="text-sm text-muted-foreground">阶段数据缺失</p>
            ) : (
              <>
                <div id="replica-phase" className="scroll-mt-24">
                  <PhaseDetailCard
                    key={`card-${phase.index}`}
                    phase={phase}
                    view={view}
                    onViewChange={setView}
                    acceptBadge={acceptBadge}
                    verified={phaseVerified}
                    onOpenLesson={() => setLessonOpen(true)}
                  >
                    <ReplicaAcceptance
                      moduleId={teachingModule.id}
                      phaseIndex={phase.index}
                      phaseTitle={phase.title}
                      acceptanceScript={phase.acceptanceScript}
                    />
                  </PhaseDetailCard>
                </div>

                {/*
                  右侧留白是给悬浮导师球让位：球是 `fixed right-6 bottom-6`（56px），
                  视口右缘往左 24~80px 是它的地盘。
                  ⚠️ 必须写成 `sm:pr-20` 而不是 `pr-20` —— 组件基类带 `sm:px-4`，
                  同一断点下 `sm:px-4` 会盖掉无前缀的 `pr-20`（实测 desktop
                  padding-right 只有 16px），按钮直接被球压住；而窄屏球已经抬到
                  `max-md:bottom-24`、不与操作条同高，留白纯属浪费。
                */}
                <WorkspaceActionBar className="justify-end sm:justify-between sm:pr-20 sm:pl-4">
                  <div className="hidden items-center gap-2 text-sm text-muted-foreground sm:flex">
                    {phaseVerified ? (
                      <CheckCircle2 className="hidden size-4 text-ok-ink sm:block" />
                    ) : (
                      <ShieldCheck className="hidden size-4 text-primary-ink sm:block" />
                    )}
                    <span className="hidden sm:inline">
                      {phaseVerified
                        ? "本阶段已通过"
                        : view === "accept"
                          ? "全过之后才能进入下一阶段"
                          : "进度自动保存"}
                    </span>
                    <span className="tabular-nums">
                      <span className="sm:hidden">
                        {activePhaseIndex + 1}/{REPLICA_PHASES.length}
                      </span>
                      <span className="hidden sm:inline">
                        第 {activePhaseIndex + 1} / {REPLICA_PHASES.length} 阶段
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={activePhaseIndex === 0}
                      onClick={() => goToPhase(activePhaseIndex - 1)}
                    >
                      上一阶段
                    </Button>
                    {view === "tasks" ? (
                      phaseVerified ? (
                        <Button
                          size="sm"
                          disabled={
                            activePhaseIndex === REPLICA_PHASES.length - 1
                          }
                          onClick={() => goToPhase(activePhaseIndex + 1)}
                        >
                          下一阶段
                          <ArrowRight className="size-3.5" />
                        </Button>
                      ) : (
                        <Button
                          type="button"
                          size="sm"
                          onClick={() => setView("accept")}
                        >
                          去验收{" "}
                          <span className="hidden sm:inline">
                            {acceptBadge}
                          </span>
                          <ArrowRight className="size-3.5" />
                        </Button>
                      )
                    ) : (
                      <Button
                        size="sm"
                        disabled={
                          !phaseVerified ||
                          activePhaseIndex === REPLICA_PHASES.length - 1
                        }
                        onClick={() => goToPhase(activePhaseIndex + 1)}
                      >
                        下一阶段
                        <ArrowRight className="size-3.5" />
                      </Button>
                    )}
                  </div>
                </WorkspaceActionBar>
              </>
            )}
          </div>
        </div>

        {/* 桌面右缘书脊把手在抽屉组件里；< lg 的入口在阶段卡标题行。 */}
        <ReplicaLessonDrawer
          open={lessonOpen}
          onOpenChange={setLessonOpen}
          phaseTitle={phase?.title ?? ""}
          content={wikiContent}
          error={wikiError}
          loading={wikiLoading}
          onRetry={retryLesson}
        />
      </PageContainer>
    </div>
  );
}

/** 当前阶段的卡片：任务清单与本阶段验收共用同一张纸，靠标签切换。 */
function PhaseDetailCard({
  phase,
  view,
  onViewChange,
  acceptBadge,
  verified,
  onOpenLesson,
  children,
}: {
  phase: ReplicaPhase;
  view: "tasks" | "accept";
  onViewChange: (view: "tasks" | "accept") => void;
  acceptBadge: string;
  verified: boolean;
  onOpenLesson: () => void;
  children: ReactNode;
}) {
  const [openStep, setOpenStep] = useState(0);
  const hasDetailTasks = phase.tasks.some(
    (t) => t.detail || (t.pitfalls && t.pitfalls.length > 0),
  );
  const rules = getPhaseRules(phase.index);
  const staticCount =
    rules?.files.reduce(
      (count, file) => count + 1 + (file.patterns?.length ?? 0),
      0,
    ) ?? 0;
  const runtimeCount = rules?.runtime.length ?? 0;

  return (
    <section className="replica-card replica-phase-in relative overflow-hidden rounded-2xl border border-rule/70 bg-card">
      <header className="relative border-b border-rule/60 px-4 py-4 lg:px-5">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm tracking-[0.12em] text-muted-foreground">
              PHASE 0{phase.index + 1} / 06
            </p>
            <h2 className="mt-0.5 text-lg font-semibold tracking-tight">
              {phase.title}
            </h2>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <span
              className={
                "rounded-full border px-2.5 py-0.5 text-sm " +
                (verified
                  ? "border-ok/40 bg-ok-soft text-ok-ink"
                  : "border-warn/40 bg-warn-soft text-warn-ink")
              }
            >
              {verified ? "已通过" : "进行中"}
            </span>
            <button
              type="button"
              onClick={onOpenLesson}
              className="inline-flex items-center gap-1 rounded-md border border-rule bg-card px-2.5 py-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground lg:hidden"
            >
              <BookOpen className="size-3.5" />
              讲义
            </button>
          </div>
        </div>
        <p className="mt-1.5 max-w-[85%] text-15 leading-relaxed text-muted-foreground">
          {phase.goal}
        </p>
        <p className="mt-1.5 text-sm text-muted-foreground tabular-nums">
          {phase.tasks.length} 个任务 · {staticCount} 项静态检查 ·{" "}
          {runtimeCount} 项运行验证
        </p>
      </header>

      <div
        role="tablist"
        aria-label="阶段内容"
        className="flex gap-1 border-b border-rule/60 px-3 sm:px-4 lg:px-5"
      >
        <button
          type="button"
          role="tab"
          id="replica-tab-tasks"
          aria-selected={view === "tasks"}
          aria-controls="replica-tabpanel"
          onClick={() => onViewChange("tasks")}
          className={
            "-mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 px-2.5 text-sm transition-colors " +
            (view === "tasks"
              ? "border-primary font-medium text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground")
          }
        >
          任务清单
          <span className="rounded-full bg-muted px-1.5 py-0.5 text-sm text-muted-foreground tabular-nums">
            {phase.tasks.length}
          </span>
        </button>
        <button
          type="button"
          role="tab"
          id="replica-tab-accept"
          aria-selected={view === "accept"}
          aria-controls="replica-tabpanel"
          onClick={() => onViewChange("accept")}
          className={
            "-mb-px inline-flex min-h-10 items-center gap-1.5 border-b-2 px-2.5 text-sm transition-colors " +
            (view === "accept"
              ? "border-primary font-medium text-foreground"
              : "border-transparent text-muted-foreground hover:text-foreground")
          }
        >
          本阶段验收
          <span
            className={
              "rounded-full px-1.5 py-0.5 text-sm tabular-nums " +
              (verified
                ? "bg-ok-soft text-ok-ink"
                : "bg-muted text-muted-foreground")
            }
          >
            {acceptBadge}
          </span>
        </button>
      </div>

      <div
        role="tabpanel"
        id="replica-tabpanel"
        aria-labelledby={
          view === "tasks" ? "replica-tab-tasks" : "replica-tab-accept"
        }
        className="relative px-4 py-3.5 lg:px-5"
      >
        {view === "tasks" ? (
          <div className="flex flex-col gap-3">
            {phase.preKnowledge && phase.preKnowledge.length > 0 ? (
              <PreKnowledgeSection entries={phase.preKnowledge} />
            ) : null}

            {hasDetailTasks ? (
              <div className="relative">
                <div
                  aria-hidden
                  className="absolute top-3 bottom-3 left-[9px] w-px bg-rule/60"
                />
                {phase.tasks.map((task, i) => {
                  const open = openStep === i;
                  return (
                    <div key={i} className="relative pl-7">
                      <span
                        className={
                          "absolute top-3 left-0 z-10 flex size-5 items-center justify-center rounded-full border text-sm font-medium " +
                          (open
                            ? "border-primary-strong bg-primary-strong text-primary-foreground"
                            : "border-rule bg-background text-muted-foreground")
                        }
                      >
                        {i + 1}
                      </span>
                      <button
                        type="button"
                        aria-expanded={open}
                        onClick={() => setOpenStep(open ? -1 : i)}
                        className="flex w-full items-start gap-2 border-b border-rule/50 py-2.5 text-left"
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block text-15 font-medium">
                            {task.label}
                          </span>
                          {task.file ? (
                            <span className="mt-0.5 flex items-center gap-1 truncate font-mono text-sm text-muted-foreground">
                              <FileText className="size-3 shrink-0" />
                              {task.file}
                            </span>
                          ) : null}
                        </span>
                        <ChevronRight
                          className={
                            "mt-0.5 size-4 shrink-0 text-muted-foreground transition-transform " +
                            (open ? "rotate-90" : "")
                          }
                        />
                      </button>

                      {open ? (
                        <div className="replica-step-open mt-1.5 mb-2.5 space-y-2 rounded-lg border border-l-2 border-rule border-l-primary bg-background/70 p-2.5">
                          {task.moduleRef ? (
                            <Link
                              href={"/learn/" + task.moduleRef}
                              className="inline-flex items-center gap-1 text-sm text-primary-ink underline-offset-4 hover:underline"
                            >
                              <FolderOpen className="size-3" />
                              用到的模块：{task.moduleRef}
                            </Link>
                          ) : null}

                          {task.detail ? (
                            <p className="text-15 leading-relaxed whitespace-pre-line text-muted-foreground">
                              <InlineMarkdown source={task.detail} />
                            </p>
                          ) : null}

                          <div className="grid gap-1.5 sm:grid-cols-2">
                            {task.why ? (
                              <details className="rounded-md bg-primary/5 px-2.5 py-1.5">
                                <summary className="cursor-pointer text-15 font-medium text-primary-ink">
                                  为什么有这步
                                </summary>
                                <p className="mt-1.5 text-15 leading-relaxed text-muted-foreground">
                                  <InlineMarkdown source={task.why} />
                                </p>
                              </details>
                            ) : null}

                            {task.askAI ? (
                              <details className="rounded-md border border-primary/25 bg-primary/5 px-2.5 py-1.5">
                                <summary className="flex cursor-pointer items-center gap-1 text-15 font-medium text-primary-ink">
                                  <MessageSquare className="size-3.5" />
                                  先问 AI
                                </summary>
                                <p className="mt-1.5 text-15 leading-relaxed text-muted-foreground">
                                  <InlineMarkdown source={task.askAI} />
                                </p>
                              </details>
                            ) : null}

                            {task.stuckPrompt ? (
                              <details className="rounded-md border border-warn bg-warn-soft px-2.5 py-1.5">
                                <summary className="flex cursor-pointer items-center gap-1 text-sm font-medium text-warn-ink">
                                  <AlertTriangle className="size-3" />
                                  卡住了？
                                </summary>
                                <p className="mt-1.5 text-sm leading-relaxed text-warn-ink">
                                  {task.stuckPrompt}
                                </p>
                              </details>
                            ) : null}

                            {task.pitfalls && task.pitfalls.length > 0 ? (
                              <details className="rounded-md border border-warn bg-warn-soft px-2.5 py-1.5">
                                <summary className="flex cursor-pointer items-center gap-1 text-sm font-medium text-warn-ink">
                                  <AlertTriangle className="size-3" />
                                  常见坑（{task.pitfalls.length}）
                                </summary>
                                <ul className="mt-1.5 space-y-1">
                                  {task.pitfalls.map((p, j) => (
                                    <li
                                      key={j}
                                      className="text-sm leading-relaxed text-warn-ink"
                                    >
                                      {p}
                                    </li>
                                  ))}
                                </ul>
                              </details>
                            ) : null}
                          </div>
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="overflow-x-auto rounded-lg border">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50">
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        做什么
                      </th>
                      <th className="px-3 py-2 text-left font-medium text-muted-foreground">
                        用到的模块
                      </th>
                      <th className="hidden px-3 py-2 text-left font-medium text-muted-foreground sm:table-cell">
                        关键文件
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {phase.tasks.map((task, i) => (
                      <tr
                        key={i}
                        className={
                          "border-b last:border-0 " +
                          (i % 2 === 0 ? "bg-background" : "bg-muted/20")
                        }
                      >
                        <td className="px-3 py-2">{task.label}</td>
                        <td className="px-3 py-2">
                          {task.moduleRef ? (
                            <Link
                              href={"/learn/" + task.moduleRef}
                              className="text-primary-ink underline-offset-4 hover:underline"
                            >
                              {task.moduleRef}
                            </Link>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </td>
                        <td className="hidden px-3 py-2 font-mono text-sm text-muted-foreground sm:table-cell">
                          {task.file ?? "—"}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        ) : (
          children
        )}
      </div>
    </section>
  );
}

/** 前置知识速查：可折叠的词条列表，零基础学生进入阶段前先扫一眼。 */
function PreKnowledgeSection({ entries }: { entries: PreKnowledgeEntry[] }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-lg border border-primary/20 bg-primary/5">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left"
      >
        <div className="flex min-w-0 items-center gap-2 text-15 font-medium text-primary-ink">
          <BookOpen className="size-4 shrink-0" />
          <span className="shrink-0">前置知识速查</span>
          <span className="hidden text-sm font-normal text-muted-foreground sm:inline">
            （{entries.length} 个词条，遇到不认识的先看这里）
          </span>
        </div>
        <ChevronRight
          className={`size-4 text-primary-ink transition-transform ${expanded ? "rotate-90" : ""}`}
        />
      </button>
      {expanded ? (
        <div className="border-t border-primary/15 px-3 py-2">
          <ul className="space-y-1.5">
            {entries.map((e, i) => (
              <li key={i} className="text-15 leading-relaxed">
                <span className="font-medium text-foreground">{e.term}</span>
                <span className="text-muted-foreground">
                  {" —— "}
                  <InlineMarkdown source={e.explanation} />
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-15 text-muted-foreground">
            还有词不懂？在下方对话里直接问导师：「xxx 是什么意思？」
          </p>
        </div>
      ) : null}
    </div>
  );
}
