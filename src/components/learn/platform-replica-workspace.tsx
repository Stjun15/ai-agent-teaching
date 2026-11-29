"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Circle,
  FileText,
  FolderOpen,
  MessageSquare,
  Star,
} from "lucide-react";

import { Button } from "@/components/ui/button";

import { DifficultyBadge } from "@/components/learn/difficulty-badge";
import { ReplicaCardPattern, ReplicaNebula } from "@/components/learn/replica-nebula";
import { ReplicaStarTrail } from "@/components/learn/replica-star-trail";
import { ReplicaLessonDrawer } from "@/components/learn/replica-lesson-drawer";
import { ReplicaAcceptance } from "@/components/learn/replica-acceptance";
import { useReplicaPhase } from "@/hooks/use-replica-phase";
import { useCodeStore, useQaStore } from "@/stores";

import {
  REPLICA_PHASES,
  type PreKnowledgeEntry,
  type ReplicaPhase,
} from "@/lib/platform-replica-phases";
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
  const {
    phaseIndex: activePhaseIndex,
    visitedMask,
    setPhaseIndex: setActivePhaseIndex,
  } = useReplicaPhase(REPLICA_PHASES.length);
  /** 每个阶段的讲义独立缓存：切回看过的阶段不会串内容。 */
  const [lessons, setLessons] = useState<Record<number, PhaseLesson>>({});
  /** 主视图只有两个：动手与验收。讲义退到书脊抽屉，不占主屏。 */
  const [lessonOpen, setLessonOpen] = useState(false);

  const lesson = lessons[activePhaseIndex];
  const wikiContent = lesson?.content ?? null;
  const wikiError = lesson?.error ?? null;
  const wikiLoading = lesson === undefined;

  // 与 ModuleWorkspace 同一条规则：进复刻就清掉其它讲留下的草稿与点评结果。
  useEffect(() => {
    useCodeStore.getState().syncModule(teachingModule.id);
    useQaStore.getState().syncModule(teachingModule.id);
  }, [teachingModule.id]);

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
    // 外层只承载星空：它必须全宽，而任务卡住在 1400px 版心里。
    <div className="relative isolate flex w-full flex-1 flex-col">
      <ReplicaNebula />
      <ReplicaCardPattern />
      <main className="mx-auto w-full max-w-[1400px] flex-1 px-4 py-6 sm:px-6">
        <nav aria-label="面包屑" className="mb-3 text-xs text-muted-foreground">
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

        <header className="flex flex-wrap items-center gap-x-3 gap-y-2">
          <h1 className="text-xl font-semibold tracking-tight">
            {teachingModule.name}
          </h1>
          <DifficultyBadge difficulty={teachingModule.difficulty} />
          {prerequisiteNames.length > 0 ? (
            <span className="text-xs text-muted-foreground">
              前置：{prerequisiteNames.join("、")}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">
              无前置，从这里开始
            </span>
          )}
        </header>

        {teachingModule.summary ? (
          <p className="mt-3 max-w-3xl text-sm leading-relaxed text-muted-foreground">
            {teachingModule.summary}
          </p>
        ) : null}

        <p className="mt-2 max-w-3xl text-sm leading-relaxed text-muted-foreground">
          这一讲在浏览器外完成：命令敲在<b>你自己电脑的终端</b>里，代码写在
          <b>你自己的项目</b>
          里。这个页面是你的任务卡、验收速查和导师——卡住了随时问。
        </p>

        {/* ---- 移动端横向站点条：< md 时从双栏的左栏提出来，sticky 才有
            整页文档作滑动余地（左栏高度只等于自身内容，sticky 在里面滚不走）。
            md+ 这条不渲染，竖排星轨在双栏左栏里原样保留。 ---- */}
        <nav
          aria-label="搭建阶段"
          className="sticky top-[57px] z-10 -mx-4 overflow-x-auto border-b border-rule/60 bg-background/95 px-4 py-2 backdrop-blur md:hidden"
          style={{ scrollbarWidth: "none" } as React.CSSProperties}
        >
          <ol className="flex items-center gap-4">
            {REPLICA_PHASES.map((p, i) => {
              const isActive = i === activePhaseIndex;
              const isDone = !isActive && (visitedMask & (1 << i)) !== 0;
              return (
                <li key={p.index} className="shrink-0">
                  <button
                    type="button"
                    onClick={() => setActivePhaseIndex(i)}
                    aria-current={isActive ? "step" : undefined}
                    className={
                      "flex items-center gap-1.5 text-[11px] transition-colors " +
                      (isActive
                        ? "font-semibold text-foreground"
                        : isDone
                          ? "text-muted-foreground hover:text-foreground"
                          : "text-muted-foreground/80 hover:text-foreground")
                    }
                  >
                    {isDone ? (
                      <Star className="size-3 fill-current text-ok" />
                    ) : isActive ? (
                      <span className="flex size-4.5 items-center justify-center rounded-full border-2 border-primary bg-primary/10 text-[9px] font-bold text-primary">
                        {i + 1}
                      </span>
                    ) : (
                      <Circle className="size-2.5 text-muted-foreground/40" />
                    )}
                    <span
                      className={
                        isActive
                          ? ""
                          : "max-w-16 truncate " + (isDone ? "" : "opacity-70")
                      }
                    >
                      {p.title}
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
        </nav>

        {/* ---- 双栏：阶段导航 + 阶段详情 ---- */}
        <div className="mt-4 grid min-w-0 gap-6 md:mt-6 md:grid-cols-[220px_minmax(0,1fr)] xl:grid-cols-[260px_minmax(0,1fr)]">
          {/* 左栏：导航只有六条（实测 214–701px），而这一列要跟着右侧
              3501px 的阶段卡一路撑到 4568px —— 中间 3867px 是空的。
              星轨就长在这块空白里（不是背景，是留白本身的图形）。 */}
          <div className="flex min-w-0 flex-col max-md:hidden">
            <nav
              aria-label="搭建阶段"
              className="relative flex flex-col md:sticky md:top-20 md:z-10 md:rounded-lg md:bg-background/80 md:py-2 md:backdrop-blur-sm"
            >
              {/* 竖排星轨的连线：< md 横向站点条不需要它，md+ 才出现。 */}
              <div
                aria-hidden
                className="absolute top-3 bottom-3 left-[9px] hidden w-px bg-rule/70 md:block"
              />
              {REPLICA_PHASES.map((p, i) => {
                const isActive = i === activePhaseIndex;
                // 只认「真的打开过」的阶段，不再用序号小于当前阶段冒充完成。
                const isDone = !isActive && (visitedMask & (1 << i)) !== 0;

                return (
                  <div
                    key={p.index}
                    className="relative flex min-w-0 shrink-0 gap-3 pb-2 max-md:flex-col max-md:items-center max-md:gap-1 max-md:pb-0 md:pb-6 md:last:pb-0"
                  >
                    <div className="relative z-10 mt-0.5 flex size-5 shrink-0 items-center justify-center">
                      {isDone ? (
                        <Star className="size-4 fill-current text-ok" />
                      ) : isActive ? (
                        <span className="flex size-5 items-center justify-center rounded-full border-2 border-primary bg-primary/10 text-[10px] font-bold text-primary">
                          {i + 1}
                        </span>
                      ) : (
                        <Circle className="size-3.5 text-muted-foreground/40" />
                      )}
                    </div>

                    <button
                      type="button"
                      onClick={() => setActivePhaseIndex(i)}
                      className={
                        "min-w-0 flex-1 text-left text-sm transition-colors max-md:flex-none max-md:text-center " +
                        (isActive
                          ? "font-semibold text-foreground"
                          : isDone
                            ? "text-muted-foreground hover:text-foreground"
                            : "text-muted-foreground/80 hover:text-foreground")
                      }
                    >
                      <div className="max-md:max-w-16 max-md:truncate max-md:text-[11px]">{p.title}</div>
                      <div className="mt-0.5 text-xs leading-relaxed max-md:hidden">
                        {isDone
                          ? "已看过"
                          : p.goal.length > 28
                            ? p.goal.slice(0, 28) + "..."
                            : p.goal}
                      </div>
                    </button>
                  </div>
                );
              })}
            </nav>

            {/* 星空点缀：填住导航下方那段随阶段卡拉长的空白。
                flex-1 让它吃掉剩余高度，而高度是右侧内容撑出来的 ——
                所以无论切到哪个阶段它都正好铺满。 */}
            <ReplicaStarTrail className="min-h-[18rem] flex-1" />
          </div>

          {/* min-w-0：grid 子项默认 min-width:auto，里面一段长句/pre
            会把这一列撑到 570px，窄屏就横向溢出（实测 196px）。 */}
          <div className="flex min-w-0 flex-col gap-4 xl:max-w-[980px]">
            {!phase ? (
              <p className="text-sm text-muted-foreground">阶段数据缺失</p>
            ) : (
              <>
                <PhaseDetailCard key={`card-${phase.index}`} phase={phase} />
                {/* ---- 验收证据：采集表单。提交在悬浮球（验收 Agent + 工具链面板）---- */}
                <ReplicaAcceptance
                  key={`accept-${phase.index}`}
                  moduleId={teachingModule.id}
                />
              </>
            )}

            <div className="hidden items-center justify-between md:flex">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={activePhaseIndex === 0}
                  onClick={() =>
                    setActivePhaseIndex(Math.max(0, activePhaseIndex - 1))
                  }
                >
                  上一阶段
                </Button>
                <span className="text-xs text-muted-foreground">
                  {activePhaseIndex + 1} / {REPLICA_PHASES.length}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={activePhaseIndex === REPLICA_PHASES.length - 1}
                  onClick={() =>
                    setActivePhaseIndex(
                      Math.min(REPLICA_PHASES.length - 1, activePhaseIndex + 1),
                    )
                  }
                >
                  下一阶段
                  <ArrowRight className="ml-1.5 size-3.5" />
                </Button>
              </div>
          </div>
        </div>

        {/* ---- 讲义：书脊抽屉。桌面用右缘书脊把手，< lg 用这行入口 ---- */}
        <div className="mt-3 flex items-center gap-2 rounded-lg border border-dashed border-rule/70 px-4 py-2.5 lg:hidden">
            <button
              type="button"
              onClick={() => setLessonOpen(true)}
              className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm text-muted-foreground transition-colors hover:text-foreground"
            >
              <FileText className="size-4 shrink-0" />
              <span className="truncate">本阶段详细讲义</span>
              {wikiLoading ? (
                <span className="shrink-0 text-xs">加载中…</span>
              ) : wikiError ? (
                <span className="shrink-0 text-xs text-red-600">加载失败</span>
              ) : wikiContent ? (
                <span className="shrink-0 text-xs">
                  约 {(wikiContent.length / 10000).toFixed(1)} 万字
                </span>
              ) : null}
            </button>
            <span className="shrink-0 text-xs text-muted-foreground">
              查看
              <ChevronRight className="ml-0.5 inline size-3.5" />
            </span>
        </div>

        <ReplicaLessonDrawer
          open={lessonOpen}
          onOpenChange={setLessonOpen}
          phaseTitle={phase?.title ?? ""}
          content={wikiContent}
          error={wikiError}
          loading={wikiLoading}
          onRetry={retryLesson}
        />
        {/* 底部固定翻页条是 fixed：< md 时给主内容让出它的高度。 */}
        <div aria-hidden className="h-[53px] md:hidden" />
      </main>

      {/* ---- 移动端底部固定翻页：随滚动始终可达。悬浮球（56px，右下）
          悬在其上层（z-50 > z-20）且可拖走 —— 底栏主热区在左侧，右侧
          留出悬浮球的常驻区，两不相争。 ---- */}
      <div className="fixed inset-x-0 bottom-0 z-20 flex items-center justify-between gap-2 border-t border-rule/60 bg-background/95 pr-20 pl-4 py-2.5 backdrop-blur md:hidden">
          <Button
            variant="outline"
            size="sm"
            disabled={activePhaseIndex === 0}
            onClick={() =>
              setActivePhaseIndex(Math.max(0, activePhaseIndex - 1))
            }
          >
            上一阶段
          </Button>
          <span className="text-xs text-muted-foreground tabular-nums">
            {activePhaseIndex + 1} / {REPLICA_PHASES.length}
          </span>
          <Button
            variant="outline"
            size="sm"
            disabled={activePhaseIndex === REPLICA_PHASES.length - 1}
            onClick={() =>
              setActivePhaseIndex(
                Math.min(REPLICA_PHASES.length - 1, activePhaseIndex + 1),
              )
            }
          >
            下一阶段
            <ArrowRight className="ml-1.5 size-3.5" />
          </Button>
        </div>
    </div>
  );
}

/** 当前阶段的任务卡片（含详细指导和常见坑）+ 验收脚本。 */
function PhaseDetailCard({ phase }: { phase: ReplicaPhase }) {
  const [openStep, setOpenStep] = useState(0);
  const hasDetailTasks = phase.tasks.some(
    (t) => t.detail || (t.pitfalls && t.pitfalls.length > 0),
  );

  return (
    <section className="replica-card replica-phase-in relative overflow-hidden rounded-2xl border border-rule/70 bg-card">
      <span
        aria-hidden
        className="pointer-events-none absolute -top-7 right-2 hidden text-[7rem] leading-none font-semibold tracking-tighter text-foreground/[0.035] select-none sm:block"
      >
        0{phase.index + 1}
      </span>

      <header className="relative border-b border-rule/60 px-5 py-5 lg:px-6">
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            第 {phase.index + 1} / {REPLICA_PHASES.length} 阶段
          </span>
        </div>
        <h2 className="mt-2 max-w-[80%] text-xl font-semibold tracking-tight">
          {phase.title}
        </h2>
        <p className="mt-1 max-w-[85%] text-sm text-muted-foreground">
          {phase.goal}
        </p>
      </header>

      <div className="relative flex flex-col gap-4 px-5 py-4 lg:px-6">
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
                      "absolute top-3 left-0 z-10 flex size-[18px] items-center justify-center rounded-full border text-[10px] font-medium " +
                      (open
                        ? "border-primary bg-primary text-primary-foreground"
                        : "border-rule bg-background text-muted-foreground")
                    }
                  >
                    {i + 1}
                  </span>
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => setOpenStep(open ? -1 : i)}
                    className="flex w-full items-start gap-2 border-b border-rule/50 py-3 text-left"
                  >
                    <span className="min-w-0 flex-1">
                      <span className="block text-sm font-medium">
                        {task.label}
                      </span>
                      {task.file ? (
                        <span className="mt-0.5 flex items-center gap-1 truncate font-mono text-xs text-muted-foreground">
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
                    <div className="replica-step-open mt-2 mb-3 space-y-2 rounded-lg border border-l-2 border-rule border-l-primary bg-background/70 p-3">
                      {task.moduleRef ? (
                        <Link
                          href={"/learn/" + task.moduleRef}
                          className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                        >
                          <FolderOpen className="size-3" />
                          用到的模块：{task.moduleRef}
                        </Link>
                      ) : null}

                      {task.detail ? (
                        <p className="text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
                          {task.detail}
                        </p>
                      ) : null}

                      <div className="grid gap-2 sm:grid-cols-2">
                        {task.why ? (
                          <details className="rounded-md bg-primary/5 px-2.5 py-1.5">
                            <summary className="cursor-pointer text-sm font-medium text-primary">
                              为什么有这步
                            </summary>
                            <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                              {task.why}
                            </p>
                          </details>
                        ) : null}

                        {task.askAI ? (
                          <details className="rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1.5 dark:border-blue-800 dark:bg-blue-950/30">
                            <summary className="flex cursor-pointer items-center gap-1 text-sm font-medium text-blue-700 dark:text-blue-400">
                              <MessageSquare className="size-3" />
                              先问 AI
                            </summary>
                            <p className="mt-1.5 text-sm leading-relaxed text-blue-800 dark:text-blue-300">
                              {task.askAI}
                            </p>
                          </details>
                        ) : null}

                        {task.stuckPrompt ? (
                          <details className="rounded-md border border-warn bg-warn-soft px-2.5 py-1.5">
                            <summary className="flex cursor-pointer items-center gap-1 text-sm font-medium text-warn">
                              <AlertTriangle className="size-3" />
                              卡住了？
                            </summary>
                            <p className="mt-1.5 text-sm leading-relaxed text-warn">
                              {task.stuckPrompt}
                            </p>
                          </details>
                        ) : null}

                        {task.pitfalls && task.pitfalls.length > 0 ? (
                          <details className="rounded-md border border-warn bg-warn-soft px-2.5 py-1.5">
                            <summary className="flex cursor-pointer items-center gap-1 text-sm font-medium text-warn">
                              <AlertTriangle className="size-3" />
                              常见坑（{task.pitfalls.length}）
                            </summary>
                            <ul className="mt-1.5 space-y-1">
                              {task.pitfalls.map((p, j) => (
                                <li
                                  key={j}
                                  className="text-sm leading-relaxed text-warn"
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
                          className="text-primary underline-offset-4 hover:underline"
                        >
                          {task.moduleRef}
                        </Link>
                      ) : (
                        <span className="text-muted-foreground">—</span>
                      )}
                    </td>
                    <td className="hidden px-3 py-2 font-mono text-xs text-muted-foreground sm:table-cell">
                      {task.file ?? "—"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {/* 验收脚本：学生本机跑命令的参考（原工具箱 script tab 的内容）。 */}
        {phase.acceptanceScript ? (
          <details className="rounded-lg border border-rule/70 bg-card px-3 py-2">
            <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
              <FileText className="size-3.5" />
              验收脚本（复制到学生项目的终端逐条跑）
            </summary>
            <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted/40 p-3 font-mono text-xs leading-relaxed whitespace-pre">
              {phase.acceptanceScript}
            </pre>
          </details>
        ) : null}

        {phase.acceptanceScript || phase.acceptanceDesc ? (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 dark:border-blue-800 dark:bg-blue-950/30">
            <p className="text-xs text-blue-700 dark:text-blue-400">
              验收证据在本阶段下方填写；正式提交交给右下角悬浮球的「验收」Tab——
              那里能看到完整验收工具链。
            </p>
          </div>
        ) : null}
      </div>
    </section>
  );
}

/** 前置知识速查：可折叠的词条列表，零基础学生进入阶段前先扫一眼。 */
function PreKnowledgeSection({ entries }: { entries: PreKnowledgeEntry[] }) {
  const [expanded, setExpanded] = useState(false);

  return (
    <div className="rounded-lg border border-green-200 bg-green-50 dark:border-green-800 dark:bg-green-950/30">
      <button
        type="button"
        onClick={() => setExpanded((v) => !v)}
        className="flex w-full items-center justify-between px-3 py-2 text-left"
      >
        <div className="flex items-center gap-1.5 text-sm font-medium text-green-700 dark:text-green-400">
          <span className="text-sm">📖</span>
          前置知识速查
          <span className="text-sm font-normal text-green-600 dark:text-green-500">
            （{entries.length} 个词条，遇到不认识的先看这里）
          </span>
        </div>
        <ChevronRight
          className={`size-4 text-green-600 transition-transform ${expanded ? "rotate-90" : ""}`}
        />
      </button>
      {expanded ? (
        <div className="border-t border-green-200 px-3 py-2 dark:border-green-800">
          <ul className="space-y-1.5">
            {entries.map((e, i) => (
              <li key={i} className="text-sm leading-relaxed">
                <span className="font-medium text-green-800 dark:text-green-300">
                  {e.term}
                </span>
                <span className="text-green-700 dark:text-green-400">
                  {" —— "}
                  {e.explanation}
                </span>
              </li>
            ))}
          </ul>
          <p className="mt-2 text-sm text-green-600 dark:text-green-500">
            还有词不懂？在下方对话里直接问导师：「xxx 是什么意思？」
          </p>
        </div>
      ) : null}
    </div>
  );
}
