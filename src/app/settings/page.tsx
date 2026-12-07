import type { Metadata } from "next";

import { ForumBackdrop } from "@/components/forum/forum-backdrop";
import { SettingsView } from "@/components/settings/settings-view";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "设置",
  description: "主题、模型与服务端配置的现状。",
};

/**
 * 设置页（`04-frontend.md`「路由」第 9 条）。
 *
 * 页面是服务端组件，只做元信息与外壳；内容都在 `SettingsView` 里 ——
 * 它要读 `localStorage`（主题偏好、学生身份）和 `/api/health`，
 * 两者都只在浏览器侧成立。
 */
export default function SettingsPage() {
  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <ForumBackdrop />
      <PageContainer className="py-10 sm:py-14">
        <PageHeader
          eyebrow="Preferences"
          title="设置"
          description="只列出真实生效的设置项。还没接入的功能会明确标出来并说明原因——一个点了没反应的开关比没有这个开关更让人困惑。"
        />

        <div className="mt-8">
          <SettingsView />
        </div>
      </PageContainer>
    </main>
  );
}
