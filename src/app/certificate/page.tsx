import type { Metadata } from "next";

import { CertificateClaim } from "@/components/certificate/certificate-claim";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";

export const metadata: Metadata = {
  title: "通关证书",
  description: "12 讲掌握度全部达标后领取结业证书，证书内容哈希锚定到平台账本。",
};

/** 我的证书入口：展示 12 讲通关进度与领取按钮。 */
export default function CertificatePage() {
  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <PageContainer className="py-10 sm:py-14">
        <PageHeader
          eyebrow="Certificate"
          title="通关证书"
          description="完成全部 12 讲、每讲掌握度达到 3 分即可领取。证书编号随机生成，公开链接只展示课程与哈希，不含姓名或学号。"
        />
        <div className="mt-8">
          <CertificateClaim />
        </div>
      </PageContainer>
    </main>
  );
}
