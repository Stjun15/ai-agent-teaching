import Link from "next/link";
import { Suspense } from "react";
import {
  AlertTriangle,
  ArrowRight,
  FileText,
  FolderCode,
  ListTree,
  MessageCircle,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
} from "lucide-react";

import { difficultyLevelLabel } from "@/components/learn/difficulty-badge";
import { DIPPER_PATH, DIPPER_STARS } from "@/components/ui/big-dipper-mark";
import { PageContainer } from "@/components/ui/page-container";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";
import {
  HeroActions,
  HomeGoal,
  StudyProgress,
  StudyProgressSkeleton,
} from "@/components/home/study-progress";
import { LEARNING_STEPS } from "@/lib/learning-steps";
import { PREFACE, loadModules } from "@/lib/modules";

// 七步就是七步：早先把「校验点评 / 可视化」压成一个可见节点、编号从 4 直接跳到 6，
// 换来的是首屏少一列，代价是文案写着「七步」、图上只有六步、编号还缺一个。
//
// 标题与序号都从 `LEARNING_STEPS` 推出来，不再在这里抄第二份：抄一份的后果是
// 改了一步的中文名，首页这张图还写着旧名字，而两处都编译得过、没人会收到提醒。
const TEACHING_FLOW = LEARNING_STEPS.map((step, index) => ({
  step: String(index + 1),
  title: step.label,
}));

/** 首页：按已确认的浅色设计图复刻，首屏只叠一层极淡的星图点阵底纹。 */
export default function HomePage() {
  return (
    <main className="relative isolate min-h-screen w-full overflow-x-clip bg-background">
      <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
      <Hero />
      <Suspense
        fallback={
          <section aria-label="继续学习">
            <PageContainer>
              <StudyProgressSkeleton />
            </PageContainer>
          </section>
        }
      >
        <HomeStudyPlan />
      </Suspense>
      <NextActions />
      <Flow />
      <Suspense fallback={<CurriculumSkeleton />}>
        <HomeCurriculum />
      </Suspense>
    </main>
  );
}

/** 首屏：左侧标题、事实与双 CTA，右侧六能力环绕当前目标。 */
function Hero() {
  return (
    <section>
      <PageContainer className="relative grid items-center gap-8 pt-16 pb-14 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-12">
        <div>
          <p className="text-base font-medium tracking-[0.08em] text-primary-ink">
            你的 AI 学习操作系统
          </p>
          <h1 className="mt-3 max-w-[15em] text-[2.375rem] leading-[1.12] font-bold tracking-[-0.045em] text-balance text-foreground sm:text-[3.25rem]">
            不是学会几个工具，
            <span className="mt-1 block">而是让 Agent 完成工作。</span>
          </h1>

          <p className="mt-4 max-w-[36em] text-17 leading-7 text-muted-foreground">
            12 个模块，7 步掌握式学习。每次练习都有真实点评，每个项目都能运行。
          </p>

          <Suspense fallback={<FactsPlaceholder />}>
            <HomeFacts />
          </Suspense>

          <Suspense
            fallback={
              <div className="mt-6 h-12 w-64 animate-pulse rounded-lg bg-muted motion-reduce:animate-none" />
            }
          >
            <HomeHeroActions />
          </Suspense>
        </div>

        <AbilityOrbit />
      </PageContainer>
    </section>
  );
}

const ORBIT_NODES = [
  { name: "意图表达", icon: MessageCircle, angle: -90 },
  { name: "任务分解", icon: ListTree, angle: -150 },
  { name: "上下文管理", icon: FileText, angle: -30 },
  { name: "质量判断", icon: ShieldCheck, angle: 150 },
  { name: "迭代调优", icon: SlidersHorizontal, angle: 90 },
  { name: "行为模式", icon: TrendingUp, angle: 30 },
] as const;

/** 首屏右侧：六能力轨道 + 真实学习进度。 */
async function AbilityOrbit() {
  const modules = await loadModules();

  return (
    <div
      role="img"
      aria-label="六项可迁移能力围绕当前学习进度"
      className="relative mx-auto aspect-square w-full max-w-[18rem] self-center [--orbit-r:36%] sm:max-w-[27rem] sm:[--orbit-r:33%] lg:absolute lg:top-0 lg:right-6 lg:-translate-y-[6%]"
    >
      <svg
        aria-hidden
        viewBox="0 0 400 400"
        className="animate-orbit-slow pointer-events-none absolute inset-0 size-full"
        fill="none"
      >
        <circle
          cx="200"
          cy="200"
          r="176"
          className="text-border"
          stroke="currentColor"
          strokeDasharray="2 7"
        />
        <circle
          cx="200"
          cy="200"
          r="126"
          className="text-border"
          stroke="currentColor"
        />
        <circle
          cx="200"
          cy="200"
          r="76"
          className="text-border"
          stroke="currentColor"
          strokeDasharray="3 7"
        />
        {ORBIT_NODES.map((node) => {
          const radians = (node.angle * Math.PI) / 180;
          const x = 200 + Math.cos(radians) * 132;
          const y = 200 + Math.sin(radians) * 132;
          return (
            <line
              key={node.name}
              x1="200"
              y1="200"
              x2={x}
              y2={y}
              className="text-border"
              stroke="currentColor"
              strokeDasharray="3 6"
            />
          );
        })}
      </svg>

      {/* 整圈极慢旋转：外层转轨道（与 SVG 的连线同步），节点再反向自转，文字始终保持直立。 */}
      <div className="animate-orbit-slow pointer-events-none absolute inset-0">
        {ORBIT_NODES.map((node) => {
          const radians = (node.angle * Math.PI) / 180;
          const x = `calc(50% + ${Math.cos(radians).toFixed(4)} * var(--orbit-r))`;
          const y = `calc(50% + ${Math.sin(radians).toFixed(4)} * var(--orbit-r))`;
          return (
            <div
              key={node.name}
              className="absolute size-0"
              style={{ left: x, top: y }}
            >
              <div className="animate-orbit-counter size-0">
                <div
                  data-orbit-node
                  className="flex w-24 -translate-x-1/2 -translate-y-7 flex-col items-center text-center sm:-translate-y-9"
                >
                  <span className="flex size-12 items-center justify-center rounded-full border border-border bg-card text-ok-ink shadow-[0_5px_16px_-12px_rgba(32,60,40,0.35)] sm:size-14">
                    <node.icon className="strokeWidth={1.7} size-[22px] sm:size-7" />
                  </span>
                  <span className="mt-2 text-15 font-medium whitespace-nowrap text-muted-foreground sm:text-base">
                    {node.name}
                  </span>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <HomeGoal
        lessons={modules.map((teachingModule) => ({
          id: teachingModule.id,
          href: teachingModule.href,
          orderLabel: teachingModule.orderLabel,
          name: teachingModule.name,
        }))}
      />
    </div>
  );
}

/** 三张下一步卡片：先处理卡点，再推进项目与能力复盘。 */
function NextActions() {
  const actions = [
    {
      href: "/learn",
      icon: AlertTriangle,
      title: "先修复当前卡点",
      detail: "根据掌握度和错题记录，找到需要先补强的地方。",
      tone: "bg-warn-soft text-warn-ink",
    },
    {
      href: "/learn/platform-replica",
      icon: FolderCode,
      title: "完成项目实战",
      detail: "完成本阶段的最终项目，把前面学到的东西拼成一个能跑的产品。",
      tone: "bg-surface text-surface-foreground",
    },
    {
      href: "/report",
      icon: TrendingUp,
      title: "看看能力变化",
      detail: "对比历史数据，了解你在各维度的能力成长。",
      tone: "bg-ok-soft text-ok-ink",
    },
  ] as const;

  return (
    <section aria-label="推荐下一步" className="mt-5">
      <PageContainer>
        <div className="grid gap-5 md:grid-cols-3">
          {actions.map((action) => (
            <Link
              key={action.href}
              href={action.href}
              className="group relative flex min-h-[104px] items-start gap-3 rounded-xl border border-border bg-card px-5 py-4 transition-[border-color,box-shadow] hover:border-primary/30 hover:shadow-[0_10px_28px_-24px_rgba(32,60,40,0.45)]"
            >
              <span
                className={`flex size-12 shrink-0 items-center justify-center rounded-xl ${action.tone}`}
              >
                <action.icon className="size-6" strokeWidth={1.8} />
              </span>
              <span className="min-w-0 flex-1 pr-5">
                <span className="block text-lg font-semibold text-foreground">
                  {action.title}
                </span>
                <span className="mt-1.5 block text-15 leading-[1.6] text-muted-foreground">
                  {action.detail}
                </span>
              </span>
              <ArrowRight className="absolute top-6 right-5 size-4 text-muted-foreground transition-transform group-hover:translate-x-0.5 group-hover:text-primary-ink" />
            </Link>
          ))}
        </div>
      </PageContainer>
    </section>
  );
}

/** 一颗“星”：步骤名写在圈里，四字拆两行、三字一行。 */
function StepStar({ title }: { title: string }) {
  const lines =
    title.length > 3 ? [title.slice(0, 2), title.slice(2)] : [title];

  return (
    <span className="relative flex size-16 items-center justify-center rounded-full border border-primary/30 bg-card text-center text-sm font-semibold text-muted-foreground shadow-[0_0_18px_-10px_var(--primary)] sm:size-14 md:size-16 lg:size-20">
      <span className="px-1 leading-[1.25]">
        {lines.map((line) => (
          <span key={line} className="block">
            {line}
          </span>
        ))}
      </span>
    </span>
  );
}

/** 七步流程：桌面按北斗七星排布，手机退回三列网格。 */
function Flow() {
  return (
    <section aria-label="七步学习流程示意" className="mt-1">
      <PageContainer>
        <h2 className="text-26 leading-tight font-semibold tracking-[-0.02em] text-foreground">
          七步，走完一次真实交付
        </h2>

        {/* 手机：三列网格，避免星阵过密 */}
        <ol className="mt-4 grid grid-cols-3 gap-x-2 gap-y-6 sm:hidden">
          {TEACHING_FLOW.map((item) => (
            <li
              key={item.step}
              data-flow-node
              data-label={item.title}
              aria-label={item.title}
              className="flex justify-center last:col-span-3"
            >
              <StepStar title={item.title} />
            </li>
          ))}
        </ol>

        {/* sm 以上：七颗星按北斗七星排布，步骤名写在星圈里 */}
        <div className="relative mt-5 hidden aspect-[640/124] w-full sm:block">
          <svg
            aria-hidden
            viewBox="0 0 640 124"
            fill="none"
            stroke="currentColor"
            strokeWidth="1"
            strokeLinecap="round"
            strokeDasharray="4 6"
            className="absolute inset-0 size-full text-border"
          >
            <path d={DIPPER_PATH} />
            <path d="M20 60 L266 48" opacity=".6" />
          </svg>
          <ol>
            {TEACHING_FLOW.map((item, index) => {
              const [x, y] = DIPPER_STARS[index] ?? [0, 0];
              return (
                <li
                  key={item.step}
                  data-flow-node
                  data-label={item.title}
                  aria-label={item.title}
                  className="absolute -translate-x-1/2 -translate-y-1/2"
                  style={{
                    left: `${(x / 640) * 100}%`,
                    top: `${(y / 124) * 100}%`,
                  }}
                >
                  <StepStar title={item.title} />
                </li>
              );
            })}
          </ol>
        </div>
      </PageContainer>
    </section>
  );
}

/** 课程顺序来自服务端模块注册表。 */
async function HomeHeroActions() {
  const modules = await loadModules();

  return (
    <HeroActions
      lessons={modules.map((teachingModule) => ({
        id: teachingModule.id,
        href: teachingModule.href,
        orderLabel: teachingModule.orderLabel,
        name: teachingModule.name,
      }))}
    />
  );
}

/** 继续学习：课程顺序与进度均来自真实模块 / 学生状态。 */
async function HomeStudyPlan() {
  const modules = await loadModules();

  return (
    <section aria-label="继续学习">
      <PageContainer>
        <StudyProgress
          lessons={modules.map((teachingModule) => ({
            id: teachingModule.id,
            href: teachingModule.href,
            orderLabel: teachingModule.orderLabel,
            name: teachingModule.name,
          }))}
        />
      </PageContainer>
    </section>
  );
}

/** 三个数字：一行图例，数字与分隔点都按设计图排布。 */
async function HomeFacts() {
  const modules = await loadModules();
  const sceneCount = modules.filter(
    (teachingModule) => teachingModule.sceneId !== null,
  ).length;

  const facts = [
    { label: "个教学模块", value: modules.length },
    { label: "个可视化场景", value: sceneCount },
    { label: "步掌握式学习", value: LEARNING_STEPS.length },
  ];

  return (
    <dl className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
      {facts.map((fact, index) => (
        <div key={fact.label} className="flex items-center gap-2">
          {index > 0 ? (
            <span aria-hidden className="mr-1 text-muted-foreground">
              ·
            </span>
          ) : null}
          <dt className="order-2 text-15 text-muted-foreground">
            {fact.label}
          </dt>
          <dd className="order-1 text-xl leading-none font-semibold text-foreground tabular-nums">
            {fact.value}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function FactsPlaceholder() {
  return (
    <div className="mt-5 flex gap-6">
      {[0, 1, 2].map((item) => (
        <div
          key={item}
          className="h-6 w-28 animate-pulse rounded bg-muted motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

function CurriculumSkeleton() {
  return (
    <section className="mt-24">
      <PageContainer>
        <div className="h-8 w-80 animate-pulse rounded bg-muted" />
        <div className="mt-8 h-12 animate-pulse rounded bg-muted" />
      </PageContainer>
    </section>
  );
}

/** 设计图下方的课程内容继续保留，但不再叠加任何纹理。 */
async function HomeCurriculum() {
  const modules = await loadModules();
  const rows = [PREFACE, ...modules];

  return (
    <section id="modules" className="mt-20 scroll-mt-24">
      <PageContainer>
        <h2 className="text-26 leading-tight font-semibold tracking-[-0.02em] text-foreground">
          {modules.length} 讲加一篇序言，按依赖顺序排好
        </h2>
        <p className="mt-2 text-base leading-6 text-muted-foreground">
          每个模块的前置知识都排在它前面，从第一行 Prompt 走到完整的 Agent
          系统。
        </p>

        <ul className="mt-6 border-t border-border">
          {rows.map((row) => (
            <li key={row.id} className="border-b border-border">
              <Link
                href={row.href}
                className="group grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-4 py-3.5 text-sm transition-colors hover:bg-card/70"
              >
                <span className="font-mono text-15 text-primary-ink tabular-nums">
                  {row.orderLabel}
                </span>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-base font-medium text-foreground">
                    {row.name}
                  </span>
                </span>
                <span className="flex shrink-0 items-center gap-4">
                  <span
                    aria-label={`难度：${difficultyLevelLabel(row.difficulty)}`}
                    className="hidden text-15 text-muted-foreground sm:inline"
                  >
                    {difficultyLevelLabel(row.difficulty)}
                  </span>
                  <ArrowRight className="size-3.5 text-primary-ink transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </PageContainer>
    </section>
  );
}
