import type { Metadata } from "next";
import Link from "next/link";
import { Sparkles } from "lucide-react";

import { ForumBackdrop } from "@/components/forum/forum-backdrop";
import { ForumHome } from "@/components/forum/forum-home";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { loadModules } from "@/lib/modules";
import { FORUM_AREA_LABELS, ForumAreaSchema } from "@/schemas";

export const metadata: Metadata = {
  title: "论坛",
  description:
    "提出问题、分享排查过程、给有用的回答点赞 —— 讨论也是学习的一部分。",
};

interface ForumPageProps {
  searchParams: Promise<{ module?: string; area?: string }>;
}

const AREA_DESCRIPTIONS = {
  course: "按讲次整理的课程讨论。每一讲都有专属帖，也可以就具体问题另开提问。",
  platform:
    "讨论这个平台本身：复刻校验、页面故障、功能建议。每周选出最高赞的回复作为平台进化的参考素材。",
  chat: "轻松一点，分享工具、踩坑和心情。这里的讨论不参与进化。",
} as const;

/** 论坛首页。取数与交互都在客户端组件里，页面只负责标题与排版外壳。 */
export default async function ForumPage({ searchParams }: ForumPageProps) {
  const { module, area: rawArea } = await searchParams;
  // 讲名只从 wiki frontmatter 现读，不在 DB / 页面里另抄一份。
  const modules = await loadModules();
  const moduleNames = Object.fromEntries(
    modules.map(({ id, name }) => [id, name]),
  );
  const activeModuleId = module && moduleNames[module] ? module : null;
  const activeName = activeModuleId ? moduleNames[activeModuleId] : null;
  // /forum?module=<id> 是课程讨论的单讲视图，Tab 必须落在「课程讨论区」上。
  const area = activeModuleId
    ? "course"
    : ForumAreaSchema.parse(rawArea ?? "course");

  return (
    <main className="relative isolate flex w-full flex-1 flex-col bg-background">
      <ForumBackdrop />
      <PageContainer className="py-10 sm:py-14">
        <PageHeader
          eyebrow="Forum"
          title={
            activeName ? `${activeName} · 讨论区` : FORUM_AREA_LABELS[area]
          }
          description={
            activeName
              ? `围绕「${activeName}」这一讲提问和回答。置顶帖是本讲的专属讨论，也可以就一个具体问题另开提问。`
              : AREA_DESCRIPTIONS[area]
          }
          meta={
            <span>
              {activeName
                ? "本节讨论 · 提问 · 回答"
                : area === "course"
                  ? "按讲分组 · 提问 · 回答"
                  : "提问 · 回答 · 赞同"}
            </span>
          }
          actions={
            <Button asChild variant="outline" size="sm">
              <Link
                href={
                  activeModuleId
                    ? `/digest?module=${activeModuleId}`
                    : "/digest"
                }
              >
                <Sparkles className="size-4" />
                平台进化
              </Link>
            </Button>
          }
        />
        <div className="mt-8">
          <ForumHome
            area={area}
            activeModuleId={activeModuleId}
            moduleNames={moduleNames}
            modules={modules.map(({ id, name, order }) => ({
              id,
              name,
              order,
            }))}
          />
        </div>
      </PageContainer>
    </main>
  );
}
