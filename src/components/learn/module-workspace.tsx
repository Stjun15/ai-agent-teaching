"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { CSSProperties } from "react";
import Link from "next/link";
import {
  ChevronLeft,
  ChevronRight,
  MessageSquare,
  Target,
  X,
} from "lucide-react";

import { AssignmentCard } from "@/components/learn/assignment-card";
import { DifficultyBadge } from "@/components/learn/difficulty-badge";
import { ExplainFullscreen } from "@/components/learn/explain-fullscreen";
import { KnowledgeCard } from "@/components/learn/knowledge-card";
import { MasteryIndicator } from "@/components/learn/mastery-indicator";
import { MasteryCheck } from "@/components/learn/mastery-check";
import { NextLessonTeaser } from "@/components/learn/next-lesson-teaser";
import { ObservePanel } from "@/components/learn/observe-panel";
import { PathAdjustmentList } from "@/components/learn/path-adjustment-list";
import { PracticePanel } from "@/components/learn/practice-panel";
import { StepNav, StepNavCompact } from "@/components/learn/step-nav";
import { ChatPanel } from "@/components/chat/chat-panel";
import { TextAnswerArea } from "@/components/learn/text-answer-area";
import { ValidateSubmit } from "@/components/code/validate-submit";
import { Composer } from "@/components/chat/composer";
import { ExplainColdStart } from "@/components/learn/explain-cold-start";
import { ExplainNextButton } from "@/components/learn/explain-next-button";
import { LectureLauncher } from "@/components/chat/lecture-launcher";
import { lectureOpenerPrompt } from "@/lib/lecture-openers";
import { VisualizationPanel } from "@/components/chat/visualization-panel";
import { Badge } from "@/components/ui/badge";
import { BigDipperMark } from "@/components/ui/big-dipper-mark";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";

import type { StepType } from "@/lib/db";
import {
  selectMastery,
  useCodeStore,
  useQaStore,
  useStudentStore,
} from "@/stores";
import { SCENE_LABELS, isSceneId } from "@/lib/agent/scene-ids";
import { LEARNING_STEPS, stepIndex } from "@/lib/learning-steps";
import { levelOfMastery, masteryToPercent } from "@/lib/scores";
import { visibleTagLabels } from "@/lib/tag-labels";
import type { TeachingModule } from "@/lib/modules";

/**
 * 场景 id → 学生可读的名字（「scene-request-response」这类内部 id 不该
 * 出现在界面上）。id 不在登记表里时退回通用叫法，不硬编码。
 */
function sceneLabel(sceneId: string): string {
  return isSceneId(sceneId) ? SCENE_LABELS[sceneId] : "流程演示";
}

/**
 * explain 步不走 AI 自动讲课、而是直接渲染概念页内容的模块。
 *
 * 这些模块的概念页正文是给人读的（路径选择 / 三板斧 / 结算），
 * 不是给 TEACHING_EXPLAIN_PROMPT 当参考资料的。渲染 ExplainColdStart
 * 卡片后学生自己决定要不要启动 AI 对聊。
 */
/**
 * 冷启动交互卡的适用集合。2026-10-01 收窄到只剩 platform-replica：
 * ts-basics 的讲稿缓存早已生成（lecture_cache 表 model 列
 * 可查），却因在此集合内永远用不上；「开始对聊」点下去反而是一次现场等
 * 模型的调用。统一为与其余九讲相同——LectureLauncher 自动种入缓存讲稿，
 * 点开即有（学生 Agent 全链路模拟也是按这个口径验证的）。
 * platform-replica 是项目模块，三板斧交互卡就是它的导学形态，保留。
 */
const INTERACTIVE_EXPLAIN_MODULES = new Set(["platform-replica"]);

// ---------------------------------------------------------------------------
// 三栏可拖拽列宽
// ---------------------------------------------------------------------------

const STORAGE_KEY_LEFT = "ai-teaching:workspace-left-width";
const STORAGE_KEY_RIGHT = "ai-teaching:workspace-right-width";
const STORAGE_KEY_RIGHT_COLLAPSED = "ai-teaching:workspace-right-collapsed";
const DEFAULT_LEFT = 220;
const DEFAULT_RIGHT = 320;
const MIN_LEFT = 160;
const MAX_LEFT = 400;
const MIN_RIGHT = 240;
const MAX_RIGHT = 500;

function clamp(v: number, lo: number, hi: number) {
  return Math.min(Math.max(v, lo), hi);
}

function readPersistedWidth(key: string, fallback: number): number {
  if (typeof window === "undefined") return fallback;
  try {
    const raw = localStorage.getItem(key);
    if (raw !== null) {
      const n = Number.parseInt(raw, 10);
      if (!Number.isNaN(n) && n > 0) return n;
    }
  } catch {
    // 隐私模式
  }
  return fallback;
}

/**
 * 模块学习工作区 —— 三栏布局本体（`04-frontend.md`「模块学习页（三栏）」）。
 *
 * 为什么单独成组件而不是写在页面里
 * ------------------------------
 * 同一套三栏要服务两条路由：`/learn/[moduleId]`（默认停在第一步）与
 * `/learn/[moduleId]/[step]`（指定步骤）。页面只负责取数据与校验参数，
 * 布局与分栏职责在这里，一处定义。
 *
 * 分栏职责
 * -------
 * - 左：步骤导航 + 学习路径缩略图
 * - 中：对话区（底部输入区在对话卡片内）+ 代码编辑区 + 可视化区
 * - 右：只留两块 —— 掌握度（配「这个数字怎么算的」折叠说明）与本节目标。
 *   步骤位置合并进页头 eyebrow，难度 / 标签回页头 meta，不在右栏重复。
 *
 * 响应式：`xl`（≥1280px）三栏铺开；`lg` 收右栏到下方；更窄单栏。
 * 文档要求 <1024px 用抽屉、<768px 用底部 Tab —— 属于 Phase 6
 * 「响应式适配正常」验收项，本阶段先保证各断点可读、不破版。
 *
 * 本组件是客户端组件：\"use client\"。
 */
export function ModuleWorkspace({
  teachingModule,
  allModules,
  currentStepId,
  demoCode,
}: {
  teachingModule: TeachingModule;
  allModules: readonly TeachingModule[];
  currentStepId: StepType;
  demoCode?: string;
}) {
  const [explainChatStarted, setExplainChatStarted] = useState(false);
  const [observeChatOpen, setObserveChatOpen] = useState(false);

  // 三栏列宽（xl+ 拖拽可调，localStorage 持久化）。
  // 初始值用常量避免 hydration mismatch：服务端不读 localStorage，
  // 挂载后在 useEffect 里从 localStorage 同步真实宽度。
  const [leftWidth, setLeftWidth] = useState(DEFAULT_LEFT);
  const [rightWidth, setRightWidth] = useState(DEFAULT_RIGHT);
  const [rightCollapsed, setRightCollapsed] = useState(false);

  useEffect(() => {
    // 必须在挂载后同步，不能在渲染期读：服务端读不到 localStorage，
    // 渲染期读会让服务端渲染默认宽度、客户端渲染持久宽度 → 水合不一致
    // （React #418，本仓库曾因同类问题整站白屏）。这是一次性初始化、
    // 不产生级联渲染，属于「订阅外部存储后更新状态」的例外。
    // 同类处理的先例见 src/hooks/use-speech-recognition.ts。
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setLeftWidth(readPersistedWidth(STORAGE_KEY_LEFT, DEFAULT_LEFT));
    setRightWidth(readPersistedWidth(STORAGE_KEY_RIGHT, DEFAULT_RIGHT));
    setRightCollapsed(() => {
      try {
        return localStorage.getItem(STORAGE_KEY_RIGHT_COLLAPSED) === "1";
      } catch {
        return false;
      }
    });
  }, []);

  const toggleRight = useCallback(() => {
    setRightCollapsed((prev) => {
      const next = !prev;
      try {
        localStorage.setItem(STORAGE_KEY_RIGHT_COLLAPSED, next ? "1" : "0");
      } catch {
        // 隐私模式
      }
      return next;
    });
  }, []);

  // 声明草稿归属：换了讲就清掉上一讲的代码与文本回答，同讲内切步不动。
  // CodeStore / QaStore 都是全局单例（与 SessionStore 同构），不按讲清空
  // 会出现「上一讲动手步写的代码出现在这一讲」（2026-11-02 走查发现）。
  // 必须放在挂载后的 effect 里：渲染期改 store 会触发 React #418。
  useEffect(() => {
    useCodeStore.getState().syncModule(teachingModule.id);
    useQaStore.getState().syncModule(teachingModule.id);
  }, [teachingModule.id]);

  // 拖拽期间用 ref 避免闭包拿到旧值
  const leftWidthRef = useRef(leftWidth);
  useEffect(() => {
    leftWidthRef.current = leftWidth;
  }, [leftWidth]);
  const rightWidthRef = useRef(rightWidth);
  useEffect(() => {
    rightWidthRef.current = rightWidth;
  }, [rightWidth]);

  const dragRef = useRef<{
    side: "left" | "right";
    startX: number;
    startWidth: number;
  } | null>(null);

  const beginDrag = useCallback(
    (side: "left" | "right") => (e: React.MouseEvent) => {
      e.preventDefault();
      dragRef.current = {
        side,
        startX: e.clientX,
        startWidth:
          side === "left" ? leftWidthRef.current : rightWidthRef.current,
      };
      document.body.style.cursor = "col-resize";
      document.body.style.userSelect = "none";
    },
    [],
  );

  useEffect(() => {
    const onMove = (e: MouseEvent) => {
      const d = dragRef.current;
      if (!d) return;
      const delta = e.clientX - d.startX;
      if (d.side === "left") {
        setLeftWidth(clamp(d.startWidth + delta, MIN_LEFT, MAX_LEFT));
      } else {
        setRightWidth(clamp(d.startWidth - delta, MIN_RIGHT, MAX_RIGHT));
      }
    };
    const onUp = () => {
      if (dragRef.current) {
        try {
          localStorage.setItem(STORAGE_KEY_LEFT, String(leftWidthRef.current));
          localStorage.setItem(
            STORAGE_KEY_RIGHT,
            String(rightWidthRef.current),
          );
        } catch {
          // 隐私模式
        }
      }
      dragRef.current = null;
      document.body.style.cursor = "";
      document.body.style.userSelect = "";
    };

    document.addEventListener("mousemove", onMove);
    document.addEventListener("mouseup", onUp);
    return () => {
      document.removeEventListener("mousemove", onMove);
      document.removeEventListener("mouseup", onUp);
    };
  }, []);

  const prerequisiteNames = teachingModule.prerequisites.map(
    (id) => allModules.find((m) => m.id === id)?.name ?? id,
  );
  const tagLabels = visibleTagLabels(teachingModule.tags);
  // 依赖顺序的下一讲（allModules 已按拓扑序排列）。最后一讲为 null。
  const nextModule =
    allModules.find((m) => m.order === teachingModule.order + 1) ?? null;
  // 当前步的展示数据。LEARNING_STEPS 与 StepType 的一致性由编译期断言钉住，
  // find 理论上不会落空；万一落空就不渲染横幅，而不是让页面挂掉。
  const currentStep =
    LEARNING_STEPS.find((step) => step.id === currentStepId) ?? null;

  /**
   * 本概念的掌握度（0~5），右栏的掌握度卡据此渲染。
   *
   * 这里直连 StudentStore：右栏要的是默认折叠的「这个数字怎么算的」，
   * 而原来的 `MasteryCard` 是一段固定展开的口径文字 —— 同一段解释显示两遍。
   * `MasteryCard` 与 `LearnDashboard` 已随右栏去重一并删除。
   * 量纲换算仍由 `lib/scores` 一处提供。
   */
  const mastery = useStudentStore((state) =>
    selectMastery(state, teachingModule.id),
  );

  /**
   * 步骤分屏（2026-09-20 从 llm-api 原型推广到全部 9 讲）。
   *
   * 教学法上 explain（建立心智模型）与 observe（看清「对的」长什么样）
   * 目的不同，此前却共用同一屏 —— 走查实测学生感知不到切步。分屏改法：
   *   - explain：讲稿 + 问答聊天（不再同屏展示动手模仿与可视化）；
   *   - observe：示范代码卡（从讲稿提取）+ 问答聊天；
   *   - 其余五步照常不展示这些卡位。
   */
  // explain/observe 步收起面板，其余步展开。
  const showWorkspacePanels =
    currentStepId !== "explain" && currentStepId !== "observe";
  // 分屏后每一步的聊天只渲染本步消息；讲解稿在本步的呈现方式见
  // lib/lecture-split.ts（truncate=截到作业前 / skip=整条不显示）。
  const chatStepProps =
    currentStepId === "explain"
      ? { stepFilter: "explain", lectureMode: "truncate" as const }
      : currentStepId === "observe"
        ? { stepFilter: "observe", lectureMode: "skip" as const }
        : // 其余五步没有预生成讲稿（LectureLauncher 只管 explain），
          // 按步过滤即可去掉前面步骤的讲解残留；lectureMode 用 full，
          // 避免把本步问答里的首条导师回复误当讲稿跳掉。
          { stepFilter: currentStepId, lectureMode: "full" as const };

  return (
    // 三栏工作区直接铺在全局暖纸背景上，内容卡片负责分区。
    <div className="relative isolate flex w-full flex-1 flex-col bg-background">
      <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
      <PageContainer as="main" size="workspace" className="flex-1 py-6">
        {/* ---------- 面包屑 + 标题 ---------- */}
        <nav aria-label="面包屑" className="mb-3 text-sm text-muted-foreground">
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

        <div className="relative">
          <PageHeader
            eyebrow={
              currentStep
                ? `第 ${stepIndex(currentStep.id) + 1} / ${LEARNING_STEPS.length} 步 · ${currentStep.label}`
                : "Lesson workspace"
            }
            title={teachingModule.name}
            description={teachingModule.summary ?? undefined}
            meta={
              <>
                <DifficultyBadge difficulty={teachingModule.difficulty} />
                {teachingModule.sceneId !== null ? (
                  <Badge variant="muted">
                    配套动画：{sceneLabel(teachingModule.sceneId)}
                  </Badge>
                ) : null}
                <span>
                  前置：
                  {prerequisiteNames.length > 0
                    ? prerequisiteNames.join("、")
                    : "无"}
                </span>
                {/* 标签原在右栏「模块信息」卡里；右栏收成两块后并进页头 meta，
                  不让这条唯一只在右栏出现的信息随卡片一起消失。 */}
                {tagLabels.map((label) => (
                  <span
                    key={label}
                    className="rounded-full bg-muted px-2 py-0.5 text-sm"
                  >
                    {label}
                  </span>
                ))}
              </>
            }
          />
          {/* 页头右侧空白处的北斗七星：垂直居中于页头空白。
              宽度取「右侧空白」的可用宽度（随屏宽自适应，上限 640px），
              保证左边第一颗星始终落在文字列右边，居中也不会压字。
              当前步骤对应的星会闪烁；只在 xl 显示。 */}
          <BigDipperMark
            activeIndex={stepIndex(currentStepId)}
            className="pointer-events-none absolute top-1/2 right-0 hidden aspect-[640/124] w-[calc(100vw-800px)] max-w-[720px] -translate-y-1/2 text-primary xl:block"
          />
        </div>

        {/* ---------- 三栏 ---------- */}
        {/*
        列宽只在「真的并排」的断点生效，窄屏让每栏各占一行。

        曾经把 `width: leftWidth` 写成 inline style，而 inline style 不受断点
        约束 —— 390 宽视口下左栏仍死死占着 220px，加上 `shrink-0`，中栏（对话区）
        被挤到 123px，教学消息正文只剩 23px 宽、竖向排列（2026-11-10 交接文档
        记的就是这个现象）。

        所以列宽走 CSS 变量 + 断点前缀：lg（1024）起左栏固定宽、右栏落到下一行，
        xl（1280）起三栏并排；更窄的屏幕各栏 w-full 上下堆叠。
      */}
        <div className="mt-6 flex flex-wrap xl:flex-nowrap">
          {/* 左栏 */}
          <aside
            className="flex w-full shrink-0 flex-col gap-4 max-lg:order-2 lg:sticky lg:top-20 lg:w-[var(--col-w)] lg:self-start"
            style={{ "--col-w": `${leftWidth}px` } as CSSProperties}
          >
            {/* 窄屏用中栏顶部的一行步骤条，完整七步列表只在并排时作为左栏出现 */}
            <div className="hidden lg:block">
              <StepNav
                moduleId={teachingModule.id}
                currentStepId={currentStepId}
              />
            </div>
            <PathAdjustmentList />
          </aside>

          {/* 左拖拽手柄（xl+ 可见） */}
          <div
            className="hidden shrink-0 cursor-col-resize items-center justify-center px-1.5 transition-colors hover:bg-accent/50 xl:flex"
            onMouseDown={beginDrag("left")}
            role="separator"
            aria-orientation="vertical"
            aria-label="拖拽调整左栏宽度"
          >
            <div className="h-10 w-0.5 rounded-full bg-border" />
          </div>

          {/* 中栏 */}
          {/*
          `basis-full` 不是可有可无的：flex 容器允许换行时，`flex-1` 的
          `flex-basis: 0%` 会让中栏与左栏挤进同一行，可宽度已被左栏占满，
          中栏最终塌成 0 —— 实测 390 宽下中栏宽 0、ovf 63。给满基础宽度，
          它在窄屏才真的会换到下一行并占满整行。

          断点用 lg 而不是 xl：与左栏「lg 起固定宽」成对 —— 左栏一旦固定宽，
          中栏就得让出剩余空间，两者必须在同一个断点切换。
        */}
          <div className="flex min-w-0 basis-full flex-col gap-4 max-lg:order-1 lg:flex-1 lg:basis-0">
            {/* 窄屏：正文优先。步骤收成一行放在最上面，做完/切步都不必先滚过七行列表。 */}
            <StepNavCompact
              moduleId={teachingModule.id}
              currentStepId={currentStepId}
            />
            {/*
            当前步横幅：七步共用同一工作区，切步只换左栏高亮 —— 零基础
            走查实测学生感知不到「切步发生了」。
            「第 N / 7 步 · 步骤名」已合并进页头 eyebrow（左栏七步列表与窄屏
            步骤条也都还在），这里只留唯一有信息量的一句：这步要做什么。
          */}
            {currentStep ? (
              <div className="rounded-lg border border-rule bg-muted/40 px-3 py-2">
                <p className="text-15 leading-relaxed text-foreground">
                  {currentStep.detail}
                </p>
              </div>
            ) : null}
            {/*
            观察示范卡（分屏原型）：示范代码是这一步的主角，卡位排在
            聊天**之前** —— 聊天退居其下，学生先读代码、再提问。
          */}
            {currentStepId === "observe" ? (
              <Card>
                <CardHeader>
                  <CardTitle>观察示范</CardTitle>
                </CardHeader>
                <CardContent>
                  <ObservePanel
                    moduleId={teachingModule.id}
                    demoCode={demoCode}
                  />
                </CardContent>
              </Card>
            ) : null}

            {/*
            对话卡片用**定高**而不是 min-h：ChatPanel 的自动滚动依赖一个
            高度有界的滚动容器 —— auto 高度下 overflow 容器只会被内容撑开，
            overflow-y-auto 永远不会真的滚起来。

            变式练习（practice）与动手模仿（imitate）两步去掉顶上的对话卡：
            学生在此动手，不再需要一直挂着一个大对话框(2026-09-20)。

            概念讲解步包裹 ExplainFullscreen：学生可切换全屏沉浸阅读讲稿，
            此时对话卡片充满整个视口。其余步（观察示范等）不提供全屏开关。
          */}
            {currentStepId === "explain" ? (
              <>
                {INTERACTIVE_EXPLAIN_MODULES.has(teachingModule.id) ? (
                  <ExplainColdStart
                    moduleId={teachingModule.id}
                    moduleName={teachingModule.name}
                    onStarted={() => setExplainChatStarted(true)}
                  />
                ) : null}
                {/* 交互型模块：只有点击"开始对聊"后才弹出对话面板 */}
                {INTERACTIVE_EXPLAIN_MODULES.has(teachingModule.id) &&
                !explainChatStarted ? null : (
                  <ExplainFullscreen>
                    <Card className="h-[560px]">
                      <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
                        <ChatPanel
                          moduleId={teachingModule.id}
                          {...chatStepProps}
                        />
                        {INTERACTIVE_EXPLAIN_MODULES.has(
                          teachingModule.id,
                        ) ? null : (
                          <LectureLauncher
                            moduleId={teachingModule.id}
                            step={currentStepId}
                            prompt={lectureOpenerPrompt(
                              currentStepId,
                              teachingModule.name,
                            )}
                          />
                        )}
                        <ExplainNextButton moduleId={teachingModule.id} />
                        <Composer
                          step={currentStepId}
                          moduleId={teachingModule.id}
                        />
                      </CardContent>
                    </Card>
                  </ExplainFullscreen>
                )}
              </>
            ) : currentStepId === "observe" ? (
              observeChatOpen ? (
                <Card className="h-[calc(100vh-12rem)] min-h-[400px]">
                  <CardHeader className="flex flex-row items-center justify-between py-3">
                    <CardTitle className="text-sm">对示范代码的疑问</CardTitle>
                    <button
                      type="button"
                      onClick={() => setObserveChatOpen(false)}
                      aria-label="收起对话"
                      className="rounded p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                    >
                      <X className="size-4" />
                    </button>
                  </CardHeader>
                  <CardContent className="flex min-h-0 flex-1 flex-col gap-3">
                    <ChatPanel
                      moduleId={teachingModule.id}
                      {...chatStepProps}
                      hasCachedTask
                    />
                    <Composer
                      step={currentStepId}
                      moduleId={teachingModule.id}
                    />
                  </CardContent>
                </Card>
              ) : (
                <button
                  type="button"
                  onClick={() => setObserveChatOpen(true)}
                  className="flex items-center gap-2 rounded-lg border-2 border-dashed border-border px-4 py-3 text-sm text-muted-foreground transition-colors hover:border-primary/40 hover:text-foreground"
                >
                  <MessageSquare className="size-4" />
                  对示范代码有疑问？点这里问导师
                </button>
              )
            ) : null}

            {/*
            变式练习（2026-09-19 接线）：此前这一步点进去没有任何界面内容，
            学生不知道该干什么 —— 而出题与评分端点早就建好了，缺的只是消费方。
          */}
            {currentStepId === "practice" ? (
              <Card>
                <CardHeader>
                  <CardTitle>变式练习</CardTitle>
                </CardHeader>
                <CardContent>
                  <PracticePanel moduleId={teachingModule.id} />
                </CardContent>
              </Card>
            ) : null}

            {/*
            掌握判定（同日接线）：给出「过没过、过了去哪、没过怎么办」的答案。
            判定线与学习路径解锁用同一档（MASTERY_PASS_SCORE），两条口径不分叉。
          */}
            {currentStepId === "mastery" ? (
              <>
                <Card>
                  <CardHeader>
                    <CardTitle>掌握判定</CardTitle>
                  </CardHeader>
                  <CardContent>
                    <MasteryCheck
                      teachingModule={teachingModule}
                      nextModule={nextModule}
                    />
                  </CardContent>
                </Card>

                <div className="mt-4">
                  <KnowledgeCard
                    moduleId={teachingModule.id}
                    moduleName={teachingModule.name}
                  />
                </div>

                {/* 下一讲预告：一讲的收尾，勾住好奇心。最后一讲没有下一讲，
                    不渲染；判定没过也显示 —— 它也是回来再练一次的理由。 */}
                {nextModule !== null ? (
                  <div className="mt-4">
                    <Card>
                      <CardHeader>
                        <CardTitle>下一讲预告</CardTitle>
                      </CardHeader>
                      <CardContent>
                        <NextLessonTeaser
                          teachingModuleId={teachingModule.id}
                          nextModule={nextModule}
                        />
                      </CardContent>
                    </Card>
                  </div>
                ) : null}
              </>
            ) : null}

            {showWorkspacePanels &&
            currentStepId !== "visualize" &&
            currentStepId !== "mastery" &&
            currentStepId !== "practice" ? (
              <Card>
                <CardHeader>
                  <CardTitle>
                    {currentStepId === "validate"
                      ? "校验点评"
                      : teachingModule.taskType === "qa"
                        ? "回答问题"
                        : "动手模仿"}
                  </CardTitle>
                </CardHeader>
                <CardContent className="flex flex-col gap-3">
                  {currentStepId === "imitate" ? (
                    <>
                      <AssignmentCard
                        moduleId={teachingModule.id}
                        showTaskTypeFooter={teachingModule.taskType === "code"}
                      />
                      {teachingModule.taskType === "code" ? (
                        <p className="text-sm text-muted-foreground">
                          看不懂示范？{" "}
                          <Link
                            href={`/learn/${teachingModule.id}/observe`}
                            className="underline underline-offset-2"
                          >
                            回到观察示范
                          </Link>{" "}
                          再看一遍 —— 示范代码卡就在那一步。
                        </p>
                      ) : null}
                    </>
                  ) : null}
                  {teachingModule.taskType === "qa" ? (
                    <TextAnswerArea moduleId={teachingModule.id} />
                  ) : (
                    <ValidateSubmit moduleId={teachingModule.id} />
                  )}
                </CardContent>
              </Card>
            ) : null}

            {showWorkspacePanels &&
            currentStepId !== "practice" &&
            currentStepId !== "imitate" &&
            currentStepId !== "validate" &&
            currentStepId !== "mastery" ? (
              <Card>
                <CardHeader>
                  <CardTitle>可视化</CardTitle>
                </CardHeader>
                <CardContent>
                  <VisualizationPanel
                    sceneId={teachingModule.sceneId}
                    moduleId={teachingModule.id}
                  />
                </CardContent>
              </Card>
            ) : null}
          </div>

          {/* 右拖拽手柄（xl+ 可见，折叠时隐藏） */}
          {!rightCollapsed ? (
            <div
              className="hidden shrink-0 cursor-col-resize items-center justify-center px-1.5 transition-colors hover:bg-accent/50 xl:flex"
              onMouseDown={beginDrag("right")}
              role="separator"
              aria-orientation="vertical"
              aria-label="拖拽调整右栏宽度"
            >
              <div className="h-10 w-0.5 rounded-full bg-border" />
            </div>
          ) : null}

          {/* 右栏 */}
          {rightCollapsed ? (
            <aside className="hidden shrink-0 xl:sticky xl:top-20 xl:flex xl:self-start">
              <div className="w-fit rounded-md border bg-card p-2">
                <button
                  type="button"
                  onClick={toggleRight}
                  aria-label="展开本节信息"
                  title="展开本节信息"
                  aria-expanded={false}
                  className="flex flex-col items-center gap-3 text-muted-foreground transition-colors hover:text-foreground"
                >
                  <ChevronLeft className="size-4" aria-hidden />
                  <span className="text-sm [writing-mode:vertical-rl]">
                    本节信息
                  </span>
                </button>
              </div>
            </aside>
          ) : (
            <aside
              className="flex w-full shrink-0 flex-col gap-4 max-lg:order-3 xl:sticky xl:top-20 xl:w-[var(--col-w)] xl:self-start"
              style={{ "--col-w": `${rightWidth}px` } as CSSProperties}
            >
              {/*
                右栏只留两块：掌握度 + 本节目标。
                原先的「学习进度」与「模块信息」是重复信息 —— 步骤位置在页头
                eyebrow 与左栏七步列表里都有；难度与标签已并进页头 meta。
                （标签原本只在右栏出现，跟着「模块信息」卡一起删会丢信息，
                所以并进 meta，而不是直接删掉。）
              */}
              <Card>
                <CardContent className="flex flex-col gap-2">
                  <MasteryIndicator
                    moduleName={teachingModule.name}
                    // 0~5 → 0~100；`null` 保持 `null`（「没测过」与「0 分」是两件事）。
                    mastery={
                      mastery === null ? null : masteryToPercent(mastery.score)
                    }
                    level={
                      mastery === null
                        ? undefined
                        : levelOfMastery(mastery.score)
                    }
                  />
                  {mastery === null ? null : (
                    <details>
                      <summary className="cursor-pointer text-sm text-muted-foreground underline-offset-4 transition-colors hover:text-foreground hover:underline">
                        这个数字怎么算的
                      </summary>
                      <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                        这是「{teachingModule.name}」这一个概念的掌握度（原始{" "}
                        {mastery.score} / 5
                        换算成百分制）。报告页的「平均掌握度」
                        是全部概念的平均，两边口径不同。
                      </p>
                    </details>
                  )}
                </CardContent>
              </Card>

              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="flex items-center gap-2 text-sm">
                    <Target className="size-4 text-primary-ink" />
                    本节目标
                    <button
                      type="button"
                      onClick={toggleRight}
                      aria-label="收起本节信息"
                      title="收起本节信息"
                      className="ml-auto hidden text-muted-foreground transition-colors hover:text-foreground xl:block"
                    >
                      <ChevronRight className="size-4" aria-hidden />
                    </button>
                  </CardTitle>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {teachingModule.summary}
                  </p>
                  {teachingModule.keySteps.length > 0 ? (
                    <ul className="mt-2 space-y-1">
                      {teachingModule.keySteps.map((step) => (
                        <li
                          key={step}
                          className="flex items-center gap-1.5 text-sm text-muted-foreground before:block before:size-1 before:shrink-0 before:rounded-full before:bg-primary"
                        >
                          {step}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </CardContent>
              </Card>

              <Card>
                <CardContent className="py-3">
                  <Link
                    href={`/forum?module=${teachingModule.id}`}
                    className="group flex items-center gap-2 text-sm"
                  >
                    <MessageSquare
                      className="size-4 shrink-0 text-primary-ink"
                      aria-hidden
                    />
                    <span className="font-medium text-foreground transition-colors group-hover:text-primary-ink">
                      本节论坛
                    </span>
                    <span className="ml-auto text-muted-foreground">
                      提问 · 回答 →
                    </span>
                  </Link>
                  <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                    这一讲有专属讨论帖，卡住时来这里提问或补一条踩坑记录。
                  </p>
                </CardContent>
              </Card>
            </aside>
          )}
        </div>
      </PageContainer>
    </div>
  );
}
