import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight, BarChart3, Sparkles } from "lucide-react";

import { ForumBackdrop } from "@/components/forum/forum-backdrop";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { ModuleCard } from "@/components/learn/module-card";
import { RefreshOnMount } from "@/components/learn/refresh-on-mount";
import { ReviewDueCard } from "@/components/learn/review-due-card";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { LEARNING_STEPS } from "@/lib/learning-steps";
import { PREFACE, loadModules } from "@/lib/modules";

export const metadata: Metadata = {
  title: "学习中心",
  description: "按依赖关系顺序学习 AI Agent 的核心概念。",
};

/**
 * 学习中心。
 *
 * 服务端组件，模块列表来自 LLM Wiki 的概念页 frontmatter —— 与首页同一份数据源。
 * 新增一个概念页，这里自动多一张卡片，不需要改代码。
 *
 * 前置依赖的显示：`prerequisites` 里存的是模块 id，直接把 id 印在卡片上很难读，
 * 所以先在服务端建一张 id → 名称的表传下去。在客户端组件里现算这张表也可以，
 * 但那会把整个模块列表打进客户端包 —— 这是不必要的水。
 */
export default async function LearnPage() {
  const modules = await loadModules();
  const prerequisites = new Map(modules.map((m) => [m.id, m.name]));
  // 七步的名字与数量都从 `LEARNING_STEPS` 取：这段文案曾经把七个中文名手抄
  // 一遍，改一步的名字时页面描述会静默留在旧版本。
  const stepChain = LEARNING_STEPS.map((step) => step.label).join(" → ");
  const stepCount = LEARNING_STEPS.length;

  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <ForumBackdrop />
      <PageContainer className="py-10 sm:py-14">
        <RefreshOnMount />
        <PageHeader
          eyebrow="Learning"
          title="学习中心"
          description={`按依赖关系逐讲前进。每一讲都走完「${stepChain}」${stepCount} 步，掌握度达标后再进入下一讲。`}
          meta={
            <span>
              {modules.length} 个模块 · {stepCount} 步掌握式学习 · 不建议跳讲
            </span>
          }
          actions={
            <Button asChild variant="outline" size="sm">
              <Link href="/report">
                <BarChart3 className="size-4" />
                查看学习报告
              </Link>
            </Button>
          }
        />

        <div className="mt-8">
          <ReviewDueCard />
        </div>

        <Card className="mt-4 gap-4 border-l-2 border-l-primary bg-card py-5 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex min-w-0 items-start gap-4">
            <span className="flex size-11 shrink-0 items-center justify-center rounded-xl bg-accent text-primary-ink">
              <Sparkles className="size-5" />
            </span>
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <CardTitle className="text-base">
                  <Link
                    href={PREFACE.href}
                    className="underline-offset-4 hover:underline"
                  >
                    {PREFACE.name}
                  </Link>
                </CardTitle>
                <Badge variant="outline">序言</Badge>
              </div>
              <p className="mt-1 max-w-2xl text-15 leading-relaxed text-muted-foreground">
                这门课最后要做成什么？你正在用的网页就是期末作业——用 AI 教
                AI，用 Agent 教 Agent。它不走七步流程，也不计掌握度。
              </p>
            </div>
          </div>
          <Button asChild variant="ghost" size="sm" className="w-fit shrink-0">
            <Link href={PREFACE.href}>
              进来坐
              <ArrowRight className="size-3.5" />
            </Link>
          </Button>
        </Card>

        {modules.length === 0 ? (
          <p className="mt-10 text-15 text-muted-foreground">
            课程内容暂时读不出来，请刷新页面重试；如果一直这样，请联系课程维护者。
          </p>
        ) : (
          // 卡片是 grid 的**直接**子项（不再包一层 div）：包一层的话 `h-full`
          // 参照的是那个 div 的自动高度，等高就失效了。
          <div className="mt-6 grid items-stretch gap-4 md:grid-cols-2 xl:grid-cols-3">
            {modules.map((teachingModule) => (
              <ModuleCard
                key={teachingModule.id}
                teachingModule={teachingModule}
                prerequisites={prerequisites}
              />
            ))}
          </div>
        )}
      </PageContainer>
    </main>
  );
}
