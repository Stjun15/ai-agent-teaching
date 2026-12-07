import type { Metadata } from "next";

import { ForumHome } from "@/components/forum/forum-home";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { loadModules } from "@/lib/modules";

export const metadata: Metadata = {
  title: "论坛",
  description:
    "提出问题、分享排查过程、给有用的回答点赞 —— 讨论也是学习的一部分。",
};

interface ForumPageProps {
  searchParams: Promise<{ module?: string }>;
}

/** 论坛首页。取数与交互都在客户端组件里，页面只负责标题与排版外壳。 */
export default async function ForumPage({ searchParams }: ForumPageProps) {
  const { module } = await searchParams;
  // 讲名只从 wiki frontmatter 现读，不在 DB / 页面里另抄一份。
  const modules = await loadModules();
  const moduleNames = Object.fromEntries(
    modules.map(({ id, name }) => [id, name]),
  );
  const activeModuleId = module && moduleNames[module] ? module : null;
  const activeName = activeModuleId ? moduleNames[activeModuleId] : null;

  return (
    <main className="flex w-full flex-1 flex-col bg-background">
      <PageContainer className="py-10 sm:py-14">
        <PageHeader
          eyebrow="Forum"
          title={activeName ? `${activeName} · 讨论区` : "论坛"}
          description={
            activeName
              ? `围绕「${activeName}」这一讲提问和回答。置顶帖是本讲的专属讨论，也可以就一个具体问题另开提问。`
              : "把卡住的地方写成问题，把踩过的坑写成回答。讨论按真实记录排序，标「示例」的是初始化内容。"
          }
          meta={
            <span>
              {activeName ? "本节讨论 · 提问 · 回答" : "提问 · 回答 · 赞同"}
            </span>
          }
        />
        <div className="mt-8">
          <ForumHome
            activeModuleId={activeModuleId}
            moduleNames={moduleNames}
          />
        </div>
      </PageContainer>
    </main>
  );
}
