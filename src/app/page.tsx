import Link from "next/link";
import { Suspense } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  ClipboardCheck,
  FileText,
  FolderCode,
  ListTree,
  MessageCircle,
  ShieldCheck,
  SlidersHorizontal,
  TrendingUp,
  X,
} from "lucide-react";

import { difficultyLevelLabel } from "@/components/learn/difficulty-badge";
import { PageContainer } from "@/components/ui/page-container";
import {
  HeroActions,
  StudyProgress,
  StudyProgressSkeleton,
} from "@/components/home/study-progress";
import { loadModules } from "@/lib/modules";

const HOME_CONTAINER = "mx-auto max-w-[1248px] px-5 sm:px-6 lg:px-0";

// 设计图把「校验点评 / 可视化」合并为一个可见节点；无障碍文本仍完整读出七步。
const TEACHING_FLOW = [
  { step: "1", title: "概念讲解" },
  { step: "2", title: "观察示范" },
  { step: "3", title: "动手模仿" },
  { step: "4", title: "校验点评", groupedStep: "可视化" },
  { step: "6", title: "变式练习" },
  { step: "7", title: "掌握判定" },
] as const;

/** 首页：按已确认的浅色设计图复刻，不使用星云或纸张纹理。 */
export default function HomePage() {
  return (
    <main className="home-surface min-h-screen w-full overflow-x-clip bg-background">
      <Hero />
      <Suspense
        fallback={
          <section aria-label="继续学习">
            <PageContainer className={HOME_CONTAINER}>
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

/** 首屏：左侧标题、事实与双 CTA，右侧六能力环绕本周目标。 */
function Hero() {
  return (
    <section>
      <PageContainer
        className={`${HOME_CONTAINER} relative grid items-center gap-8 pt-16 pb-14 lg:grid-cols-[minmax(0,1fr)_28rem] lg:gap-12`}
      >
        <div>
          <p className="text-base font-medium tracking-[0.08em] text-primary">
            你的 AI 学习操作系统
          </p>
          <h1 className="mt-3 max-w-[15em] font-sans text-[2.375rem] leading-[1.12] font-bold tracking-[-0.045em] text-balance text-foreground sm:text-[3.25rem]">
            不是学会几个工具，
            <span className="mt-1 block">而是让 Agent 真正完成工作。</span>
          </h1>

          <p className="mt-4 max-w-[36em] text-[17px] leading-7 text-muted-foreground">
            12 个模块，7
            步掌握式学习。每一次练习都有真实点评，每一个项目都能运行。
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

/** 首屏右侧：六能力轨道 + 本周目标。 */
function AbilityOrbit() {
  return (
    <div
      role="img"
      aria-label="六项可迁移能力围绕本周目标：完成一次项目验收"
      className="relative mx-auto aspect-square w-full max-w-[18rem] self-center [--orbit-r:36%] sm:max-w-[27rem] sm:[--orbit-r:33%] lg:absolute lg:top-0 lg:right-6 lg:-translate-y-[6%]"
    >
      <svg
        aria-hidden
        viewBox="0 0 400 400"
        className="pointer-events-none absolute inset-0 size-full"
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

      {ORBIT_NODES.map((node) => {
        const radians = (node.angle * Math.PI) / 180;
        const x = `calc(50% + ${Math.cos(radians).toFixed(4)} * var(--orbit-r))`;
        const y = `calc(50% + ${Math.sin(radians).toFixed(4)} * var(--orbit-r))`;
        return (
          <div
            key={node.name}
            data-orbit-node
            className="absolute flex w-24 -translate-x-1/2 -translate-y-7 flex-col items-center text-center sm:-translate-y-9"
            style={{ left: x, top: y }}
          >
            <span className="flex size-12 items-center justify-center rounded-full border border-border bg-card text-ok shadow-[0_5px_16px_-12px_rgba(32,60,40,0.35)] sm:size-14">
              <node.icon className="strokeWidth={1.7} size-[22px] sm:size-7" />
            </span>
            <span className="mt-2 text-[15px] font-medium whitespace-nowrap text-muted-foreground sm:text-base">
              {node.name}
            </span>
          </div>
        );
      })}

      <div className="absolute top-1/2 left-1/2 flex size-24 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border border-border bg-card px-2 text-center shadow-[0_10px_28px_-22px_rgba(32,60,40,0.4)] sm:size-40 sm:px-4">
        <ClipboardCheck
          className="size-6 text-ok sm:size-7"
          strokeWidth={1.7}
        />
        <p className="mt-2 text-[16px] font-semibold text-foreground sm:text-lg">
          本周目标
        </p>
        <p className="mt-1 text-[15px] leading-relaxed text-muted-foreground">
          完成 1 次
          <br />
          项目验收
        </p>
      </div>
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
      tone: "bg-warn-soft text-warn",
    },
    {
      href: "/learn/platform-replica",
      icon: FolderCode,
      title: "完成项目实战",
      detail: "完成本阶段最终项目，应用所学解决真实问题。",
      tone: "bg-[#edf4fb] text-[#5685ad] dark:bg-[#17242e] dark:text-[#8fb6d6]",
    },
    {
      href: "/report",
      icon: TrendingUp,
      title: "看看能力变化",
      detail: "对比历史数据，了解你在各维度的能力成长。",
      tone: "bg-ok-soft text-ok",
    },
  ] as const;

  return (
    <section aria-label="推荐下一步" className="mt-5">
      <PageContainer className={HOME_CONTAINER}>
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
                <span className="mt-1.5 block text-[15px] leading-[1.6] text-muted-foreground">
                  {action.detail}
                </span>
              </span>
              <ArrowRight className="absolute top-6 right-5 size-4 text-muted-foreground/60 transition-transform group-hover:translate-x-0.5 group-hover:text-primary" />
            </Link>
          ))}
        </div>
      </PageContainer>
    </section>
  );
}

/** 横向流程：可见节点按设计图合并，七步口径保留在无障碍文本中。 */
function Flow() {
  return (
    <section aria-label="七步学习流程示意" className="mt-1">
      <PageContainer className={HOME_CONTAINER}>
        <h2 className="font-sans text-[26px] leading-tight font-semibold tracking-[-0.02em] text-foreground">
          七步，走完一次真实交付
        </h2>

        <div className="mt-3 sm:overflow-x-auto sm:pb-2">
          <ol className="grid grid-cols-3 gap-x-2 gap-y-6 sm:min-w-[760px] sm:grid-cols-6 sm:gap-0 lg:w-full">
            {TEACHING_FLOW.map((item, index) => {
              const done = index < 4;
              const active = index === 4;
              const groupedLabel =
                "groupedStep" in item
                  ? `${item.title}、${item.groupedStep}`
                  : item.title;
              return (
                <li
                  key={item.step}
                  data-flow-node
                  data-label={item.title}
                  aria-label={groupedLabel}
                  className="relative flex flex-col items-center text-center"
                >
                  {index < TEACHING_FLOW.length - 1 ? (
                    <span
                      aria-hidden
                      className="absolute top-14 left-1/2 hidden h-px w-full bg-border sm:block"
                    />
                  ) : null}

                  {active ? (
                    <span className="relative z-10 flex size-20 items-center justify-center rounded-full border-2 border-ok bg-card text-sm font-semibold text-ok shadow-[0_0_0_5px_var(--ok-soft)] sm:size-28 sm:text-base">
                      {item.title}
                    </span>
                  ) : (
                    <span
                      className={`relative z-10 mt-3 flex size-10 items-center justify-center rounded-full border sm:mt-8 sm:size-12 ${
                        done
                          ? "border-ok bg-card text-ok"
                          : "border-border bg-card text-muted-foreground/60"
                      }`}
                    >
                      {done ? (
                        <Check className="size-5" strokeWidth={2} />
                      ) : (
                        <X className="size-4" strokeWidth={1.7} />
                      )}
                    </span>
                  )}
                  <span
                    className={`mt-2 text-sm sm:mt-3 sm:text-base ${
                      active ? "sr-only" : "text-muted-foreground"
                    }`}
                  >
                    {item.title}
                    {"groupedStep" in item ? (
                      <span className="sr-only">、{item.groupedStep}</span>
                    ) : null}
                  </span>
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
      <PageContainer className={HOME_CONTAINER}>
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
    { label: "步掌握式学习", value: 7 },
  ];

  return (
    <dl className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2">
      {facts.map((fact, index) => (
        <div key={fact.label} className="flex items-center gap-2">
          {index > 0 ? (
            <span aria-hidden className="mr-1 text-muted-foreground/50">
              ·
            </span>
          ) : null}
          <dt className="order-2 text-[15px] text-muted-foreground">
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
      <PageContainer className={HOME_CONTAINER}>
        <div className="h-8 w-80 animate-pulse rounded bg-muted" />
        <div className="mt-8 h-12 animate-pulse rounded bg-muted" />
      </PageContainer>
    </section>
  );
}

/** 设计图下方的课程内容继续保留，但不再叠加任何纹理。 */
async function HomeCurriculum() {
  const modules = await loadModules();
  const rows = [
    {
      id: "welcome",
      href: "/learn/welcome",
      orderLabel: "0",
      name: "写在最前面",
      difficulty: 1,
    },
    ...modules,
  ];
  const firstId = modules[0]?.id ?? null;

  return (
    <section id="modules" className="mt-20 scroll-mt-24">
      <PageContainer className={HOME_CONTAINER}>
        <h2 className="font-sans text-[26px] leading-tight font-semibold tracking-[-0.02em] text-foreground">
          {modules.length} 讲加一篇序言，按依赖顺序排好
        </h2>
        <p className="mt-2 text-base leading-6 text-muted-foreground">
          每个模块的前置知识都已经排在它前面，从第一行 Prompt 一路走到完整 Agent
          系统。
        </p>

        <ul className="mt-6 border-t border-border">
          {rows.map((row) => (
            <li key={row.id} className="border-b border-border">
              <Link
                href={row.href}
                className="group grid grid-cols-[2.5rem_minmax(0,1fr)_auto] items-center gap-4 py-3.5 text-sm transition-colors hover:bg-card/70"
              >
                <span className="font-mono text-[15px] text-primary tabular-nums">
                  {row.orderLabel}
                </span>
                <span className="flex min-w-0 items-center gap-2">
                  <span className="truncate text-base font-medium text-foreground">
                    {row.name}
                  </span>
                  {row.id === firstId ? (
                    <span className="shrink-0 rounded-md bg-accent px-2 py-0.5 text-[15px] font-medium text-primary">
                      从这里开始
                    </span>
                  ) : null}
                </span>
                <span className="flex shrink-0 items-center gap-4">
                  <span
                    aria-label={`难度：${difficultyLevelLabel(row.difficulty)}`}
                    className="hidden text-[15px] text-muted-foreground sm:inline"
                  >
                    {difficultyLevelLabel(row.difficulty)}
                  </span>
                  <ArrowRight className="size-3.5 text-primary/60 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </PageContainer>
    </section>
  );
}
