import type { Metadata } from "next";
import { redirect } from "next/navigation";

import { VerifyForm } from "@/components/certificate/verify-form";
import { Card, CardContent } from "@/components/ui/card";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";

export const metadata: Metadata = {
  title: "证书验证",
  description:
    "用证书编号或内容哈希公开核验证书：内容哈希、账本块与整条账本链三重核对。",
};

interface VerifyPageProps {
  searchParams: Promise<{ q?: string }>;
}

/**
 * 验证入口。
 *
 * 表单用原生 GET 提交到本页，再由服务端重定向到 `/verify/[ref]`：
 * 验证结果因此有可分享的地址，而不是一个只能当场看的 POST 响应。
 */
export default async function VerifyPage({ searchParams }: VerifyPageProps) {
  const { q } = await searchParams;
  const reference = q?.trim();
  if (reference) {
    redirect(`/verify/${encodeURIComponent(reference)}`);
  }

  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
      <PageContainer className="py-10 sm:py-14">
        <PageHeader
          eyebrow="Verify"
          title="证书验证"
          description="输入证书编号或证书内容哈希即可核验。验证不需要登录，页面只展示课程与哈希，不含姓名或学号。"
        />

        <Card className="mt-8">
          <CardContent className="flex flex-col gap-4">
            <VerifyForm />

            <div className="border-t border-rule pt-4 text-sm leading-relaxed text-muted-foreground">
              <p className="font-medium text-foreground">验证会核对三件事</p>
              <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
                <li>
                  重新计算证书 payload 的 sha256，与记录的证书内容哈希比对；
                </li>
                <li>
                  查本地哈希账本中对应的块，确认块内载荷哈希与块哈希一致；
                </li>
                <li>从头重算整条账本链，确认没有断裂或篡改。</li>
                <li>
                  若配置了链上存证，再核对链上哈希、密钥版本、签发时间与吊销状态。
                </li>
              </ul>
              <p className="mt-3">
                「验证通过」表示证书内容、平台账本与已配置的链上记录一致；
                未配置链时只核对本地账本。
              </p>
            </div>
          </CardContent>
        </Card>
      </PageContainer>
    </main>
  );
}
