import type { Metadata } from "next";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowRight,
  Brain,
  Building2,
  Code2,
  MessageSquare,
  PartyPopper,
  ScrollText,
  Users,
  Wrench,
  Workflow,
  CheckCircle2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";
import { loadModules } from "@/lib/modules";

export const metadata: Metadata = {
  title: "写在最前面",
};

/**
 * 「这不是比喻」那一节列的六块，与产品现状一一对应：
 * 七步流程（会话状态机）、四个 Agent、混合检索与引用、SSE 流式 + 思维链、
 * 掌握度与复习排期、九个可交互场景。改这里之前先确认对应能力还在。
 */
const SUBSYSTEMS = [
  {
    icon: Workflow,
    title: "七步教学流程",
    detail: "讲解 → 示范 → 模仿 → 点评 → 可视化 → 变式 → 判掌握，写进会话状态",
  },
  {
    icon: MessageSquare,
    title: "四个 Agent",
    detail: "讲解、点评、出题、答疑各管一件事；权限写在代码里，不靠提示词自觉",
  },
  {
    icon: ScrollText,
    title: "混合检索与引用",
    detail: "关键词和向量两路召回，答案里标出参考了知识库哪几页",
  },
  {
    icon: Code2,
    title: "流式输出与思维链",
    detail: "回答逐字显示，第一个字出现前就能看到它的思考",
  },
  {
    icon: Brain,
    title: "掌握度与复习排期",
    detail: "哪一讲掌握了、哪道题做错过，按第 1、3、7、14 天提醒复习",
  },
  {
    icon: CheckCircle2,
    title: "九个可交互场景",
    detail: "Agent 循环、检索管线、MCP 握手、提示注入拦截，一步步演示给你看",
  },
];

/**
 * 建造顺序取自 `llm-wiki/concepts/` 的前置依赖链（vibe-coding → ts-basics →
 * llm-api → … → platform-replica），不是另排的课表。改这里要同步改依赖图。
 */
const ROADMAP = [
  {
    label: "先学会指挥",
    items: "有纪律的 Vibe Coding → TypeScript 基础速通",
  },
  {
    label: "让 AI 动起来",
    items: "LLM API → System Prompt → Agent Loop → 工具调用",
  },
  {
    label: "让 AI 有知识",
    items: "RAG → LLM Wiki",
  },
  {
    label: "让 AI 会协作",
    items: "多 Agent → MCP → AI 安全",
  },
  {
    label: "毕业课题",
    items: "教学平台复刻：把前面十一讲拼成一个能用的产品",
  },
];

export default async function WelcomePage() {
  const modules = await loadModules();

  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
      <PageContainer size="narrow" className="py-10 sm:py-14">
        {/* ---------- 冷水 ---------- */}
        <section>
          <PageHeader
            eyebrow="Start here"
            title="先说清楚这门课要干什么"
            description="你现在用的这个网页，就是最后要交的东西。"
          />
          <div className="mt-6 space-y-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            <p>
              它记得你学到第几讲、哪道题错在哪、什么时候该回来复习，也知道这一节该讲什么、什么先放一放。
            </p>
            <p>这些都在后台真的跑着，不是摆在页面上好看的。</p>
            <p>
              <strong className="text-foreground">
                所以有个问题绕不过去：这东西是谁写的？
              </strong>
            </p>
            <p>接下来的 {modules.length} 讲，你要自己把它做一遍。</p>
            <p className="font-semibold text-foreground">
              终点不是「你会用 AI 了」，而是 AI 能自己跑起来去教别人。
            </p>
          </div>
        </section>

        <hr className="my-10" />

        {/* ---------- 这不是比喻 ---------- */}
        <section>
          <h2 className="text-xl font-semibold tracking-tight">
            它是怎么拼起来的
          </h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            别把它当成一个整体。拆开就是下面这几块：前面几讲一块一块做，最后一讲再装回去。
          </p>

          <div className="mt-6 grid gap-3 sm:grid-cols-2">
            {SUBSYSTEMS.map((item) => (
              <div
                key={item.title}
                className="flex items-start gap-3 rounded-xl border border-rule bg-card px-4 py-3 transition-colors hover:border-primary/25"
              >
                <item.icon className="mt-0.5 size-5 shrink-0 text-muted-foreground" />
                <div>
                  <span className="text-sm font-semibold">{item.title}</span>
                  <p className="mt-1 text-xs text-muted-foreground">
                    {item.detail}
                  </p>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-6 rounded-xl border border-rule bg-surface px-5 py-4">
            <p className="text-sm font-medium">
              到时候，会有另一个人坐在你的网页前面。
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              他点开链接，AI
              助教开始给他讲课。对话怎么来的、步骤怎么切的、题是谁出的，他一概不知道，也没必要知道。
            </p>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              他只关心一件事：自己到底学会没有。而他用的这个东西，
              <strong className="text-foreground">是你写的。</strong>
            </p>
          </div>
        </section>

        <hr className="my-10" />

        {/* ---------- 你要交付什么 ---------- */}
        <section>
          <h2 className="text-xl font-semibold tracking-tight">你要交付什么</h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            一个完整的 AI 教学平台。别人打开浏览器、输入网址，就能跟着 AI
            从第一讲学到最后一讲，全程不用你坐在旁边。
          </p>

          <div className="mt-6 space-y-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            <div className="flex items-start gap-3 rounded-xl border border-rule bg-card px-4 py-3 transition-colors hover:border-primary/25">
              <Building2 className="mt-0.5 size-5 shrink-0 text-primary-ink" />
              <div>
                <span className="font-semibold text-foreground">
                  得放在公网服务器上。
                </span>
                <p className="mt-1">
                  不能只在你自己电脑上能跑。部署上去，谁拿到地址谁能用；你关机睡觉，它照样开着。
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-rule bg-card px-4 py-3 transition-colors hover:border-primary/25">
              <Brain className="mt-0.5 size-5 shrink-0 text-primary-ink" />
              <div>
                <span className="font-semibold text-foreground">
                  得自己拿主意。
                </span>
                <p className="mt-1">
                  学生说了什么，它要能判断下一步：讲哪块、出什么题、什么时候算过关。关掉再开，上次卡在哪儿还得记得。
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-xl border border-rule bg-card px-4 py-3 transition-colors hover:border-primary/25">
              <Users className="mt-0.5 size-5 shrink-0 text-primary-ink" />
              <div>
                <span className="font-semibold text-foreground">
                  用的人不是你。
                </span>
                <p className="mt-1">
                  找个室友、同学或者网友，让他真的用你做的东西学点东西。他不看你的成绩，只看这东西能不能教会他。
                </p>
              </div>
            </div>
          </div>
        </section>

        <hr className="my-10" />

        {/* ---------- 建造路线 ---------- */}
        <section>
          <h2 className="text-xl font-semibold tracking-tight">建造顺序</h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            一共 {modules.length}{" "}
            讲。顺序不是随手排的：上一讲掌握度没达标，下一讲就不开。
          </p>

          <div className="mt-5 space-y-0">
            <div className="flex items-center gap-3 rounded-xl border border-rule bg-surface px-4 py-3">
              <CheckCircle2 className="size-5 shrink-0 text-ok-ink" />
              <span className="text-sm font-medium">
                你正在看（写在最前面）
              </span>
            </div>
            <div className="-mt-px ml-[18px] h-5 border-l-2 border-dashed border-border" />
            {ROADMAP.map((step, index) => (
              <div key={step.label}>
                <div className="grid grid-cols-[3rem_minmax(0,1fr)] items-start gap-3 rounded-xl border border-rule bg-card px-4 py-3 sm:grid-cols-[5.5rem_minmax(0,1fr)]">
                  <span className="font-mono text-xs font-semibold text-primary-ink tabular-nums">
                    {String(index + 1).padStart(2, "0")}
                  </span>
                  <span className="min-w-0">
                    <span className="block text-xs font-semibold text-foreground">
                      {step.label}
                    </span>
                    <span className="mt-0.5 block text-sm text-muted-foreground">
                      {step.items}
                    </span>
                  </span>
                </div>
                <div className="-mt-px ml-[18px] h-5 border-l-2 border-dashed border-border" />
              </div>
            ))}
            <div className="flex items-center gap-3 rounded-xl border border-rule bg-surface px-4 py-3">
              <PartyPopper className="size-5 shrink-0 text-primary-ink" />
              <span className="text-sm font-medium">
                一个能教别人学 AI 的 AI 教学平台，上线运行
              </span>
            </div>
          </div>
        </section>

        <hr className="my-10" />

        {/* ---------- 先把工具备好 ---------- */}
        <section>
          <h2 className="text-xl font-semibold tracking-tight">先把工具备好</h2>
          <p className="mt-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            这门课不让你抄代码，也不替你写。你要找一个在
            <strong className="text-foreground">自己的编辑器里</strong>
            干活的 Agent：它动手，你在旁边看着，要不要接受你说了算。
          </p>

          <div className="mt-6 space-y-4 text-sm leading-relaxed text-muted-foreground sm:text-base">
            <div className="flex items-start gap-3 rounded-xl border border-rule bg-card px-4 py-3 transition-colors hover:border-primary/25">
              <Wrench className="mt-0.5 size-5 shrink-0 text-ok-ink" />
              <div>
                <span className="font-semibold text-foreground">
                  推荐 VS Code + Trae 插件 + DeepSeek V4.1 Flash。
                </span>
                <p className="mt-1">
                  它改哪个文件、加了哪几行，你都看得见，也能拒绝、能撤。想读懂代码，前提就是每次改动都从你眼前过一遍。
                </p>
                <p className="mt-1">
                  模型用 DeepSeek V4.1 Flash
                  这一档就够了：不算旧，跟得上现在的写法，也不贵，你可以放心多问。
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3 rounded-lg border border-warn/30 bg-warn-soft px-4 py-3">
              <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn-ink" />
              <div>
                <span className="font-semibold text-foreground">
                  先别用最顶级的 Agent 和最贵的模型。
                </span>
                <p className="mt-1">
                  它们一口气把功能全写完，你只剩点「同意」。代码是能跑，可六项能力一项都没练着，你还觉得自己学会了。
                </p>
                <p className="mt-1">
                  也别图便宜用太老的：现在的写法它可能都不认识，你会耗在各种报错上。用
                  DeepSeek V4.1 Flash
                  这种中档的，一次只让它干一小步：先解释你看不懂的那几行，再改一个函数，最后才动整块。每改一步，你都能说出为什么这么改。
                </p>
              </div>
            </div>
          </div>

          <ul className="mt-5 space-y-2 text-sm text-muted-foreground">
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok-ink" />装
              VS Code → 装 Trae 插件 → 模型选 DeepSeek V4.1 Flash
              这一档，别急着开最贵的那档。
            </li>
            <li className="flex items-start gap-2">
              <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok-ink" />
              新建一个空文件夹，让它改一个小文件，确认你能逐行看懂它改了什么。
            </li>
          </ul>
        </section>

        <hr className="my-10" />

        {/* ---------- 开工 ---------- */}
        <section>
          <h2 className="text-xl font-semibold tracking-tight">动手吧</h2>
          <div className="mt-4 space-y-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
            <p>
              卡住是一定的，而且不止一回。会烦，会怀疑自己是不是不适合干这个。
            </p>
            <p>但你查到原因、改完 bug、再刷新一次，页面亮了，AI 开始回你话。</p>
            <p className="font-medium text-foreground">
              那东西是你自己搭的，不是别人发给你的。
            </p>
            <p className="font-medium text-foreground">
              一行行提示词，一个个参数，一次次重试。
            </p>
          </div>

          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Button asChild size="lg">
              <Link href="/learn">
                开始学习
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          </div>
        </section>
      </PageContainer>
    </main>
  );
}
