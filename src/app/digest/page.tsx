import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { DigestView } from "@/components/digest/digest-view";
import { ForumBackdrop } from "@/components/forum/forum-backdrop";
import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "平台进化",
  description:
    "按固定规则扫描最近七天的论坛回复，按讨论区选出最高赞回复；课程进化与平台进化各自生成修改建议文档，交给编码 Agent 按建议修改。",
};

/**
 * 平台进化（演示模拟）。
 *
 * 页面是服务端组件，只提供排版外壳；抓取与筛选发生在客户端的
 * `/api/forum/digest`，因为演示需要手动刷新与入库按钮 —— 把结果固定在
 * 构建期会失去「抓取这一刻」的说服力。
 */
export default async function DigestPage() {
  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <ForumBackdrop />
      <PageContainer className="py-10 sm:py-14">
        <PageHeader
          eyebrow="Evolving by agent"
          title="平台进化"
          description="按固定规则扫描最近七天的论坛回复：课程讨论区与平台讨论区各取赞数最高的一条——两者都生成修改建议文档，交给编码 Agent 按建议修改教学文档与平台；闲聊区不参与进化。"
          actions={
            <Button asChild variant="outline" size="sm">
              <Link href="/forum">
                <ArrowLeft className="size-4" />
                回论坛
              </Link>
            </Button>
          }
        />

        <div className="mt-8">
          <DigestView />
        </div>
      </PageContainer>
    </main>
  );
}
