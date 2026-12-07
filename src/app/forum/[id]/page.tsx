import type { Metadata } from "next";

import { ForumBackdrop } from "@/components/forum/forum-backdrop";
import { QuestionDetail } from "@/components/forum/question-detail";
import { PageContainer } from "@/components/ui/page-container";
import { loadModules } from "@/lib/modules";

export const metadata: Metadata = {
  title: "问题详情",
  description: "问题正文、回答与赞同。",
};

/**
 * 详情页外壳。问题 id 交给客户端组件：`resolveStudent` 依赖浏览器的
 * localStorage 令牌，服务端渲染阶段拿不到当前身份，也就算不出「我赞过没」。
 * 讲名在这里现读一次，与列表页共用同一个 wiki 来源。
 */
export default async function ForumQuestionPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const modules = await loadModules();
  const moduleNames = Object.fromEntries(
    modules.map(({ id: moduleId, name }) => [moduleId, name]),
  );

  return (
    <main className="relative isolate flex w-full flex-1 flex-col bg-background">
      <ForumBackdrop />
      <PageContainer className="py-8 sm:py-12">
        <QuestionDetail id={id} moduleNames={moduleNames} />
      </PageContainer>
    </main>
  );
}
