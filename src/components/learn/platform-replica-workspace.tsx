"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  ChevronRight,
  Circle,
  FileText,
  FolderOpen,
  List,
  MessageSquare,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { MarkdownView } from "@/components/chat/markdown-view";

import { DifficultyBadge } from "@/components/learn/difficulty-badge";
import {
  ReplicaCardPattern,
  ReplicaNebula,
} from "@/components/learn/replica-nebula";
import { ReplicaStarTrail } from "@/components/learn/replica-star-trail";
import { ReplicaToolbox } from "@/components/learn/replica-toolbox";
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
  const [showToc, setShowToc] = useState(false);

  const lesson = lessons[activePhaseIndex];
  const wikiContent = lesson?.content ?? null;
  const wikiError = lesson?.error ?? null;
  const wikiLoading = lesson === undefined;

  // 与 ModuleWorkspace 同一条规则：进复刻就清掉其它讲留下的草稿与点评结果。
  useEffect(() => {
    useCodeStore.getState().syncModule(teachingModule.id);
    useQaStore.getState().syncModule(teachingModule.id);
  }, [teachingModule.id]);

  /** 从 wiki markdown 中提取 h2/h3 标题，生成目录项。 */
  interface TocItem {
    level: number;
    text: string;
    slug: string;
  }
  const tocItems = useMemo<TocItem[]>(() => {
    if (!wikiContent) return [];
    const headings: TocItem[] = [];
    const lines = wikiContent.split("\n");
    for (const line of lines) {
      const match = line.match(/^(#{2,3})\s+(.+)$/);
      if (!match) continue;
      const level = match[1].length;
      const text = match[2].trim();
      const slug = text
        .toLowerCase()
        .replace(/[^\w\u4e00-\u9fff]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
      headings.push({ level, text, slug });
    }
    return headings;
  }, [wikiContent]);

  const contentRef = useRef<HTMLDivElement>(null);

  const scrollToHeading = useCallback((slug: string) => {
    const container = contentRef.current;
    if (!container) return;
    const el = container.querySelector(
      `#${CSS.escape(slug)}`,
    ) as HTMLElement | null;
    if (!el) return;
    container.scrollTo({
      top:
        el.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop -
        8,
      behavior: "smooth",
    });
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

  useEffect(() => {
    contentRef.current?.scrollTo({
      top: 0,
      behavior: "instant" as ScrollBehavior,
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

        {/* ---- 双栏：阶段导航 + 阶段详情 ---- */}
        <div className="mt-6 grid min-w-0 gap-6 lg:grid-cols-[260px_minmax(0,1fr)]">
          {/* 左栏：导航只有六条（实测 214–701px），而这一列要跟着右侧
              3501px 的阶段卡一路撑到 4568px —— 中间 3867px 是空的。
              星轨就长在这块空白里（不是背景，是留白本身的图形）。 */}
          <div className="flex min-w-0 flex-col">
            <nav
              aria-label="搭建阶段"
              className="flex flex-col gap-1 lg:sticky lg:top-20 lg:z-10 lg:rounded-lg lg:bg-background/80 lg:py-2 lg:backdrop-blur-sm"
            >
              {REPLICA_PHASES.map((p, i) => {
                const isActive = i === activePhaseIndex;
                // 只认「真的打开过」的阶段，不再用序号小于当前阶段冒充完成。
                const isDone = !isActive && (visitedMask & (1 << i)) !== 0;
                const isLast = i === REPLICA_PHASES.length - 1;

                return (
                  <div key={p.index} className="flex min-w-0 gap-3">
                    <div className="flex flex-col items-center">
                      {isDone ? (
                        <CheckCircle2 className="size-5 shrink-0 text-ok" />
                      ) : isActive ? (
                        <div className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary text-xs font-bold text-primary-foreground">
                          {i + 1}
                        </div>
                      ) : (
                        <Circle className="size-5 shrink-0 text-muted-foreground/40" />
                      )}
                      {!isLast ? (
                        <div
                          className={
                            isDone
                              ? "my-0.5 w-px flex-1 bg-ok/30"
                              : "my-0.5 w-px flex-1 bg-muted"
                          }
                        />
                      ) : null}
                    </div>

                    <button
                      type="button"
                      onClick={() => setActivePhaseIndex(i)}
                      className={
                        "min-w-0 flex-1 pb-5 text-left text-sm transition-colors " +
                        (isActive
                          ? "font-semibold text-foreground"
                          : isDone
                            ? "text-muted-foreground hover:text-foreground"
                            : "text-muted-foreground/80 hover:text-foreground")
                      }
                    >
                      <div>{p.title}</div>
                      <div className="mt-0.5 text-xs leading-relaxed">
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
          <div className="flex min-w-0 flex-col gap-4">
            {phase ? (
              <PhaseDetailCard phase={phase} />
            ) : (
              <p className="text-sm text-muted-foreground">阶段数据缺失</p>
            )}

            {/* ---- 工具箱：验收脚本 / Skill 自查 / 交付与检验单 ---- */}
            <ReplicaToolbox
              key={phase.index}
              phase={phase!}
              moduleId={teachingModule.id}
            />

            <div className="flex items-center justify-between">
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

        {/* ---- 教案 ---- */}
        {wikiLoading ? (
          <Card className="mt-3">
            <CardContent className="flex items-center gap-2 py-8 text-sm text-muted-foreground">
              <span className="size-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
              正在加载教案…
            </CardContent>
          </Card>
        ) : wikiError ? (
          <Card className="mt-3">
            <CardContent className="flex items-center gap-2 py-4 text-sm text-red-600">
              <AlertTriangle className="size-4" />
              加载失败：{wikiError}
              <Button
                variant="outline"
                size="sm"
                className="ml-2"
                onClick={retryLesson}
              >
                重试
              </Button>
            </CardContent>
          </Card>
        ) : wikiContent ? (
          <Card className="mt-3">
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <CardTitle className="text-base">本阶段详细讲义</CardTitle>
                {tocItems.length > 0 ? (
                  <Button
                    variant={showToc ? "secondary" : "outline"}
                    size="sm"
                    className="hidden lg:inline-flex"
                    onClick={() => setShowToc((v) => !v)}
                  >
                    <List className="mr-1 size-3.5" />
                    {showToc ? "隐藏目录" : "目录"}
                  </Button>
                ) : null}
              </div>
            </CardHeader>
            <CardContent className="flex min-h-0 gap-0 p-0">
              {showToc && tocItems.length > 0 ? (
                <nav className="hidden w-52 shrink-0 overflow-y-auto border-r bg-muted/20 py-3 lg:block">
                  <div className="mb-2 px-3 text-xs font-semibold text-muted-foreground">
                    目录
                  </div>
                  <ul className="space-y-0.5">
                    {tocItems.map((item, i) => (
                      <li key={i}>
                        <button
                          type="button"
                          onClick={() => scrollToHeading(item.slug)}
                          className={
                            "block w-full truncate px-3 py-1 text-left text-xs transition-colors hover:bg-muted hover:text-foreground " +
                            (item.level === 2
                              ? "font-medium text-foreground/80"
                              : "pl-6 text-muted-foreground")
                          }
                          title={item.text}
                        >
                          {item.text}
                        </button>
                      </li>
                    ))}
                  </ul>
                </nav>
              ) : null}
              <div
                ref={contentRef}
                className="prose prose-sm dark:prose-invert max-w-none min-w-0 flex-1 overflow-y-auto overscroll-contain px-6 py-4 [&_h2]:text-[1.15rem] [&_h2]:font-semibold [&_h3]:text-[1.02rem] [&_h3]:font-semibold [&_li]:text-[clamp(12px,1.6vw,15px)] [&_p]:text-[clamp(12px,1.6vw,15px)] [&_pre]:text-[clamp(11px,1.6vw,14px)] [&_table]:text-[clamp(11px,1.6vw,14px)]"
                style={{ maxHeight: "70vh" }}
              >
                <MarkdownView source={wikiContent ?? ""} />
              </div>
            </CardContent>
          </Card>
        ) : null}
      </main>
    </div>
  );
}

/** 当前阶段的任务卡片（含详细指导和常见坑）+ 验收脚本。 */
function PhaseDetailCard({ phase }: { phase: ReplicaPhase }) {
  const hasDetailTasks = phase.tasks.some(
    (t) => t.detail || (t.pitfalls && t.pitfalls.length > 0),
  );

  return (
    <Card className="replica-card">
      <CardHeader>
        <div className="flex items-center gap-2">
          <span className="flex items-center gap-1 rounded-md bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
            第 {phase.index + 1} / {REPLICA_PHASES.length} 阶段
          </span>
        </div>
        <CardTitle className="text-lg">{phase.title}</CardTitle>
        <p className="text-sm text-muted-foreground">{phase.goal}</p>
      </CardHeader>

      <CardContent className="flex flex-col gap-4">
        {phase.preKnowledge && phase.preKnowledge.length > 0 ? (
          <PreKnowledgeSection entries={phase.preKnowledge} />
        ) : null}

        {hasDetailTasks ? (
          <div className="space-y-3">
            {phase.tasks.map((task, i) => (
              <div key={i} className="rounded-lg border bg-background p-3">
                <div className="mb-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                  <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-medium text-primary">
                    {i + 1}
                  </span>
                  <span className="text-sm font-medium">{task.label}</span>
                  {task.file ? (
                    <span className="inline-flex items-center gap-1 rounded bg-muted px-1.5 py-0.5 font-mono text-sm text-muted-foreground">
                      <FileText className="size-3" />
                      {task.file}
                    </span>
                  ) : null}
                  {task.moduleRef ? (
                    <Link
                      href={"/learn/" + task.moduleRef}
                      className="inline-flex items-center gap-1 text-sm text-primary underline-offset-4 hover:underline"
                    >
                      <FolderOpen className="size-3" />
                      {task.moduleRef}
                    </Link>
                  ) : null}
                </div>

                {task.detail ? (
                  <p className="mb-2 text-sm leading-relaxed whitespace-pre-line text-muted-foreground">
                    {task.detail}
                  </p>
                ) : null}

                {task.why ? (
                  <p className="mb-2 rounded-md bg-primary/5 px-2.5 py-1.5 text-sm leading-relaxed text-muted-foreground">
                    <span className="font-medium text-primary">
                      为什么有这步：
                    </span>
                    {task.why}
                  </p>
                ) : null}

                {task.askAI ? (
                  <div className="mb-2 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-2 dark:border-blue-800 dark:bg-blue-950/30">
                    <div className="mb-1 flex items-center gap-1 text-sm font-medium text-blue-700 dark:text-blue-400">
                      <MessageSquare className="size-3" />
                      试试先问 AI
                    </div>
                    <p className="text-sm leading-relaxed text-blue-800 dark:text-blue-300">
                      {task.askAI}
                    </p>
                  </div>
                ) : null}

                {task.stuckPrompt ? (
                  <div className="mb-2 rounded-md border border-warn bg-warn-soft px-2.5 py-2 dark:border-warn dark:bg-warn-soft">
                    <div className="mb-1 flex items-center gap-1 text-sm font-medium text-warn dark:text-warn">
                      <AlertTriangle className="size-3" />
                      卡住了？
                    </div>
                    <p className="text-sm leading-relaxed text-warn dark:text-warn">
                      {task.stuckPrompt}
                    </p>
                  </div>
                ) : null}

                {task.pitfalls && task.pitfalls.length > 0 ? (
                  <div className="rounded-md border border-warn bg-warn-soft px-2.5 py-2 dark:border-warn dark:bg-warn-soft">
                    <div className="mb-1 flex items-center gap-1 text-sm font-medium text-warn dark:text-warn">
                      <AlertTriangle className="size-3" />
                      常见坑
                    </div>
                    <ul className="space-y-0.5">
                      {task.pitfalls.map((p, j) => (
                        <li
                          key={j}
                          className="text-sm leading-relaxed text-warn dark:text-warn"
                        >
                          {p}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}
              </div>
            ))}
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

        {phase.acceptanceScript || phase.acceptanceDesc ? (
          <div className="rounded-lg border border-blue-200 bg-blue-50 px-3 py-2 dark:border-blue-800 dark:bg-blue-950/30">
            <p className="text-xs text-blue-700 dark:text-blue-400">
              验收脚本和 Skill
              自查清单已移至下方「工具箱」面板——一键复制、一键发送给导师。
            </p>
          </div>
        ) : null}
      </CardContent>
    </Card>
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
