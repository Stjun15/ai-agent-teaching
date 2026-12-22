import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";
import {
  describeChainError,
  getChainTransaction,
  readEvmChainConfig,
  type ChainTransactionEvidence,
  type EvmChainConfig,
} from "@/lib/certificate/chain";

const HASH_PATTERN = /^0x[0-9a-fA-F]{64}$/;

interface ChainTransactionPageProps {
  params: Promise<{ hash: string }>;
}

/** 交易证据页：每次请求都从链上读，不做静态缓存。 */
export const dynamic = "force-dynamic";

export async function generateMetadata({
  params,
}: ChainTransactionPageProps): Promise<Metadata> {
  const { hash } = await params;
  return {
    title: `链上交易 ${hash.slice(0, 10)}…`,
    description: "公开只读的链上交易证据页：交易、合约调用与事件。",
  };
}

function stringify(value: unknown): string {
  return (
    JSON.stringify(
      value,
      (_key, item) => (typeof item === "bigint" ? item.toString() : item),
      2,
    ) ?? ""
  );
}

function StatusBadge({
  status,
}: {
  status: ChainTransactionEvidence["status"];
}) {
  if (status === "success") {
    return <Badge variant="levelLow">交易成功</Badge>;
  }
  if (status === "reverted") {
    return <Badge variant="levelHigh">交易回滚</Badge>;
  }
  return <Badge variant="levelMid">等待确认</Badge>;
}

export default async function ChainTransactionPage({
  params,
}: ChainTransactionPageProps) {
  const { hash } = await params;
  if (!HASH_PATTERN.test(hash)) notFound();

  let config: EvmChainConfig | null = null;
  try {
    config = readEvmChainConfig();
  } catch (error) {
    return (
      <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
        <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
        <PageContainer className="py-10 sm:py-14">
          <PageHeader
            eyebrow="Chain Evidence"
            title="链上交易证据"
            description="当前链配置不完整，无法读取交易。"
          />
          <p className="mt-8 rounded-xl border border-warn/30 bg-warn-soft px-5 py-4 text-sm text-warn-ink">
            {error instanceof Error ? error.message : String(error)}
          </p>
        </PageContainer>
      </main>
    );
  }

  if (config === null) {
    return (
      <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
        <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
        <PageContainer className="py-10 sm:py-14">
          <PageHeader
            eyebrow="Chain Evidence"
            title="链上交易证据"
            description="当前部署未启用链上存证。"
          />
          <p className="mt-8 rounded-xl border border-rule bg-card px-5 py-4 text-sm text-muted-foreground">
            设置 CERTIFICATE_CHAIN=evm
            并配置链参数后，这里会显示真实的链上交易。
          </p>
        </PageContainer>
      </main>
    );
  }

  let evidence: ChainTransactionEvidence | null = null;
  let readFailure: ReturnType<typeof describeChainError> | null = null;
  try {
    evidence = await getChainTransaction(config, hash as `0x${string}`);
  } catch (error) {
    // 原始错误含 RPC 地址与请求体，只留可读文案 + 错误码。
    readFailure = describeChainError(error);
  }

  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
      <PageContainer className="py-10 sm:py-14">
        <Link
          href="/verify"
          className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-primary-ink"
        >
          <ArrowLeft className="size-4" aria-hidden />
          返回验证
        </Link>

        <div className="mt-6">
          <PageHeader
            eyebrow="Chain Evidence"
            title="链上交易证据"
            description="公开只读页面：直接读取链上的交易、合约调用与事件，不依赖平台数据库。"
          />
        </div>

        {readFailure ? (
          <div className="mt-8 rounded-xl border border-warn/30 bg-warn-soft px-5 py-4 text-sm text-warn-ink">
            <p className="font-medium">读取链上交易失败</p>
            <p className="mt-1 break-words">{readFailure.message}</p>
            <p className="mt-1 font-mono text-xs break-all">
              错误码：{readFailure.code}
            </p>
          </div>
        ) : null}

        {!readFailure && evidence === null ? (
          <p className="mt-8 rounded-xl border border-rule bg-card px-5 py-4 text-sm text-muted-foreground">
            链上节点已连通，但没有找到这笔交易。请确认交易哈希与链配置是否匹配。
          </p>
        ) : null}

        {evidence ? (
          <section className="mt-8 overflow-hidden rounded-xl border border-rule bg-card">
            <div className="flex flex-col gap-3 border-b border-rule px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
              <div className="min-w-0">
                <p className="text-xs tracking-wide text-muted-foreground uppercase">
                  Transaction
                </p>
                <p className="mt-1 font-mono text-sm break-all">
                  {evidence.hash}
                </p>
              </div>
              <StatusBadge status={evidence.status} />
            </div>

            <dl className="grid gap-5 px-5 py-5 text-sm sm:grid-cols-2">
              <div className="flex flex-col gap-1">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  区块高度
                </dt>
                <dd className="font-mono">
                  {evidence.blockNumber === null
                    ? "等待打包"
                    : `#${evidence.blockNumber}`}
                </dd>
              </div>

              <div className="flex flex-col gap-1">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  调用方法
                </dt>
                <dd className="font-mono">
                  {evidence.functionName ?? "未知（非本合约调用）"}
                </dd>
              </div>

              <div className="flex flex-col gap-1">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  Chain ID
                </dt>
                <dd className="font-mono">
                  {config.chainId}
                  {config.chainId === 20200 ? (
                    <span className="ml-1 text-xs text-muted-foreground">
                      （FISCO BCOS 演示链）
                    </span>
                  ) : null}
                </dd>
              </div>

              <div className="flex flex-col gap-1 sm:col-span-2">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  发送地址
                </dt>
                <dd className="flex items-start gap-1">
                  <code className="min-w-0 flex-1 font-mono text-xs break-all">
                    {evidence.from}
                  </code>
                  <CopyButton value={evidence.from} />
                </dd>
              </div>

              <div className="flex flex-col gap-1 sm:col-span-2">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  合约地址
                </dt>
                <dd className="flex items-start gap-1">
                  <code className="min-w-0 flex-1 font-mono text-xs break-all">
                    {evidence.contractAddress}
                  </code>
                  <CopyButton value={evidence.contractAddress} />
                </dd>
              </div>

              <div className="flex flex-col gap-1 sm:col-span-2">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  外部链接
                </dt>
                <dd>
                  <a
                    href={evidence.explorerUrl}
                    className="inline-flex items-center gap-1 text-sm text-primary-ink underline-offset-4 hover:underline"
                  >
                    打开当前链的交易链接
                    <ExternalLink className="size-3.5" aria-hidden />
                  </a>
                </dd>
              </div>
            </dl>

            {evidence.args ? (
              <div className="border-t border-rule px-5 py-5">
                <p className="text-xs tracking-wide text-muted-foreground uppercase">
                  调用参数
                </p>
                <pre className="mt-2 overflow-x-auto rounded-lg bg-muted/40 p-4 font-mono text-xs leading-relaxed">
                  {stringify(evidence.args)}
                </pre>
              </div>
            ) : null}

            <div className="border-t border-rule px-5 py-5">
              <p className="text-xs tracking-wide text-muted-foreground uppercase">
                合约事件
              </p>
              {evidence.events.length === 0 ? (
                <p className="mt-2 text-sm text-muted-foreground">
                  这笔交易没有产生可解码的合约事件。
                </p>
              ) : (
                <ul className="mt-3 flex flex-col gap-4">
                  {evidence.events.map((event, index) => (
                    <li
                      key={`${event.eventName}-${index}`}
                      className="rounded-lg border border-rule px-4 py-3"
                    >
                      <p className="font-mono text-sm">{event.eventName}</p>
                      <pre className="mt-2 overflow-x-auto font-mono text-xs leading-relaxed text-muted-foreground">
                        {stringify(event.args)}
                      </pre>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <p className="border-t border-rule bg-muted/30 px-5 py-4 text-xs leading-relaxed text-muted-foreground">
              本页只证明链上存在这笔交易与事件；证书内容是否自洽、是否被吊销，
              仍以验证页的核对结果为准。
            </p>
          </section>
        ) : null}
      </PageContainer>
    </main>
  );
}
