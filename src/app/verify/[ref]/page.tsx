import type { Metadata } from "next";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";

import { VerifyForm } from "@/components/certificate/verify-form";
import { VerifyResult } from "@/components/certificate/verify-result";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";
import { getCertificateByReference } from "@/lib/certificate/service";

interface VerifyReferencePageProps {
  params: Promise<{ ref: string }>;
}

/** 验证结果页：编号与内容哈希都接受。数据每次请求重算，不做静态缓存。 */
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: VerifyReferencePageProps): Promise<Metadata> {
  const { ref } = await params;
  return {
    title: `验证 ${ref}`,
    description:
      "AI Native 编程教学证书验证：内容哈希、账本块与账本链核对结果。",
  };
}

export default async function VerifyReferencePage({
  params,
}: VerifyReferencePageProps) {
  const { ref } = await params;
  const view = await getCertificateByReference(ref);

  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
      <PageContainer className="py-10 sm:py-14">
        <Link
          href="/verify"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-primary-ink"
        >
          <ArrowLeft className="size-4" aria-hidden />
          重新验证
        </Link>

        <div className="mt-6">
          <PageHeader
            eyebrow="Verify"
            title="验证结果"
            description="验证公开，不需要登录；页面不含姓名或学号。证书内容哈希、本地账本与链上记录会分别核对。"
          />
        </div>

        <div className="mt-8">
          {view ? (
            <VerifyResult view={view} />
          ) : (
            <section className="flex flex-col gap-4 rounded-xl border border-rule bg-card px-5 py-6">
              <div>
                <p className="font-semibold">未找到这张证书</p>
                <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
                  没有与「<span className="font-mono break-all">{ref}</span>
                  」匹配的发证记录。请检查编号是否完整（AIT-年份-8 位），
                  或换用证书内容哈希再试。
                </p>
              </div>
              <VerifyForm defaultValue={ref} />
            </section>
          )}
        </div>
      </PageContainer>
    </main>
  );
}
