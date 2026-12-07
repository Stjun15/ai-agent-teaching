import type { Metadata } from "next";
import Link from "next/link";
import { ArrowRight } from "lucide-react";

import { ForumBackdrop } from "@/components/forum/forum-backdrop";
import { ReportView } from "@/components/report/report-view";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "学习报告",
  description:
    "掌握度、六项子能力、趋势、薄弱点与建议 —— 全部数字来自真实学习记录。",
};

/**
 * 学习报告（`04-frontend.md`「路由」第 7 条）。
 *
 * 页面本身是服务端组件，只做元信息与外壳；取数在 `ReportView` 里 ——
 * 报告按学生身份聚合，而身份在浏览器里（`localStorage` / 种子身份），
 * 服务端渲染阶段拿不到。这一点在 `ReportView` 的文件头有说明。
 */
export default async function ReportPage() {
  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <ForumBackdrop />
      <PageContainer className="py-10 sm:py-14">
        <PageHeader
          eyebrow="Learning report"
          title="学习报告"
          description="掌握度、答题数、错题与 Prompt 得分，全部来自真实学习记录；还没测过的项目会写「尚无记录」。"
          actions={
            <Button asChild size="sm">
              <Link href="/learn">
                继续学习
                <ArrowRight className="size-4" />
              </Link>
            </Button>
          }
        />

        <div className="mt-8">
          <ReportView />
        </div>
      </PageContainer>
    </main>
  );
}
