import type { Metadata } from "next";
import Link from "next/link";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { ArrowLeft } from "lucide-react";

import { CertificateSheet } from "@/components/certificate/certificate-sheet";
import { DipperBackdrop } from "@/components/ui/dipper-backdrop";
import { PageContainer } from "@/components/ui/page-container";
import { getCertificateByUid } from "@/lib/certificate/service";
import { loadModules } from "@/lib/modules";

interface CertificateDetailPageProps {
  params: Promise<{ uid: string }>;
}

/**
 * 证书展示页。
 *
 * 服务端直接读库：证书编号是 40 bit 随机值，拿到链接即可查看，
 * 但返回值里没有 studentId —— 公开的是「这张证书」，不是「这个人」。
 * 账本状态在每次请求时重算，不做静态缓存。
 */
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: CertificateDetailPageProps): Promise<Metadata> {
  const { uid } = await params;
  return {
    title: `证书 ${uid}`,
    description: "AI Native 编程教学结业证书：12 讲通关记录与内容哈希。",
  };
}

export default async function CertificateDetailPage({
  params,
}: CertificateDetailPageProps) {
  const { uid } = await params;
  const view = await getCertificateByUid(uid);
  if (!view) notFound();

  const modules = await loadModules();
  const moduleNames = Object.fromEntries(
    modules.map((module) => [module.id, module.name]),
  );

  // 二维码需要绝对地址：取当前请求的 host 与协议，不在代码里写死域名。
  const headerList = await headers();
  const host = headerList.get("host") ?? "localhost:3000";
  const protocol = headerList.get("x-forwarded-proto") ?? "http";
  const verifyUrl = `${protocol}://${host}/verify/${encodeURIComponent(uid)}`;

  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <DipperBackdrop />
      <PageContainer className="py-10 sm:py-14">
        <Link
          href="/certificate"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-primary-ink"
        >
          <ArrowLeft className="size-4" aria-hidden />
          我的证书
        </Link>
        <div className="mt-6">
          <CertificateSheet
            view={view}
            moduleNames={moduleNames}
            verifyUrl={verifyUrl}
          />
        </div>
      </PageContainer>
    </main>
  );
}
