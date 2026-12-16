import Link from "next/link";
import QRCode from "qrcode";

import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";
import type { CertificateStatus } from "@/lib/db/certificates";
import type { PublicCertificateView } from "@/lib/certificate/service";

/**
 * 证书本体（服务端渲染）。
 *
 * 只展示**可以公开**的字段：证书编号、12 讲与掌握度、payload 哈希、
 * 锚定状态与账本高度。学号与姓名不在 payload 里，也不在这个组件的入参里。
 *
 * 诚实标注：本地账本不是链。页脚把「已锚定」的含义写死在这里，避免
 * 以后有人把「哈希对得上」说成「已上链」。
 */

const STATUS_META: Record<
  CertificateStatus,
  { label: string; variant: "levelLow" | "levelMid" | "levelHigh" }
> = {
  anchored: { label: "已锚定", variant: "levelLow" },
  issued: { label: "已签发 · 待锚定", variant: "levelMid" },
  revoked: { label: "已吊销", variant: "levelHigh" },
};

function formatTimestamp(iso: string): string {
  return iso.replace("T", " ").replace("Z", " UTC");
}

export async function CertificateSheet({
  view,
  moduleNames,
  verifyUrl,
}: {
  view: PublicCertificateView;
  moduleNames: Record<string, string>;
  /** 绝对地址，二维码扫出来直接进验证页。 */
  verifyUrl: string;
}) {
  const { certificate, ledger, chain } = view;
  const status = STATUS_META[certificate.status];
  const modules = certificate.payload?.modules ?? [];
  // 二维码用矩阵数据自己拼 SVG 元素，不走 dangerouslySetInnerHTML：
  // 注入面能不开就不开，哪怕内容此刻完全由本机生成。
  const qr = QRCode.create(verifyUrl, { errorCorrectionLevel: "M" });
  const qrSize = qr.modules.size;
  const qrPath = (() => {
    const parts: string[] = [];
    for (let row = 0; row < qrSize; row += 1) {
      for (let col = 0; col < qrSize; col += 1) {
        if (qr.modules.get(row, col)) parts.push(`M${col} ${row}h1v1h-1z`);
      }
    }
    return parts.join("");
  })();

  return (
    <article className="overflow-hidden rounded-2xl border border-rule bg-card">
      {certificate.status === "revoked" ? (
        <p className="border-b border-destructive/30 bg-danger-soft px-6 py-3 text-sm text-destructive-ink">
          此证书已被吊销，不能再作为通关凭证。
        </p>
      ) : null}

      {certificate.anchorError ? (
        <p className="border-b border-warn/30 bg-warn-soft px-6 py-3 text-sm text-warn-ink">
          锚定未完成：{certificate.anchorError}
        </p>
      ) : null}

      <header className="border-b border-rule bg-primary/5 px-6 py-10 text-center sm:px-10">
        <p className="text-sm font-medium tracking-[0.3em] text-primary-ink uppercase">
          Certificate of Completion
        </p>
        <h1 className="mt-3 font-serif text-[2rem] font-semibold tracking-tight sm:text-[2.5rem]">
          结业证书
        </h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-relaxed text-muted-foreground">
          兹证明该学习者已完成「AI Native 编程教学」全部 12 讲，
          每一讲的掌握度均达到通过线。本证书由平台代发，链上仅记录内容哈希。
        </p>
        <p className="mt-6 font-mono text-sm tracking-wider break-all">
          {certificate.uid}
        </p>
        <div className="mt-6 flex flex-col items-center gap-2">
          {/*
            这里的白底是**功能性的**，不是漏掉的 token：二维码的静区（quiet
            zone）必须是浅色、且与码点有足够对比，扫码器才认得。深色主题下把
            它换成 --card 会让整块二维码融进深底，实测扫不出来。
            所以两个主题都固定白色，注释写在这里防止后来者「顺手改成 bg-card」。
          */}
          <div className="rounded-lg border border-rule bg-white p-2">
            <svg
              viewBox={`-1 -1 ${qrSize + 2} ${qrSize + 2}`}
              className="block size-28 text-black"
              role="img"
              aria-label="扫码打开验证页"
              shapeRendering="crispEdges"
            >
              <path d={qrPath} fill="currentColor" />
            </svg>
          </div>
          <p className="text-xs text-muted-foreground">扫码打开验证页</p>
        </div>
      </header>

      <section className="px-6 py-8 sm:px-10">
        {modules.length > 0 ? (
          <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {modules.map((module, index) => (
              <li
                key={module.id}
                className="flex items-center gap-2 rounded-lg border border-rule px-3 py-2 text-sm"
              >
                <span className="w-5 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1 truncate">
                  {moduleNames[module.id] ?? module.id}
                </span>
                <Badge variant="levelLow">{module.mastery}/5</Badge>
              </li>
            ))}
          </ul>
        ) : (
          <p className="rounded-lg border border-rule bg-muted/40 px-4 py-3 text-sm text-muted-foreground">
            证书内容无法解析。这通常意味着本地数据损坏，请把证书编号反馈给平台。
          </p>
        )}

        <dl className="mt-8 grid gap-5 border-t border-rule pt-6 text-sm sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <dt className="text-xs tracking-wide text-muted-foreground uppercase">
              签发时间
            </dt>
            <dd className="font-mono">
              {formatTimestamp(certificate.issuedAt)}
            </dd>
          </div>

          <div className="flex flex-col gap-1">
            <dt className="text-xs tracking-wide text-muted-foreground uppercase">
              状态
            </dt>
            <dd>
              <Badge variant={status.variant}>{status.label}</Badge>
            </dd>
          </div>

          <div className="flex flex-col gap-1 sm:col-span-2">
            <dt className="text-xs tracking-wide text-muted-foreground uppercase">
              证书内容哈希（上链字段）
            </dt>
            <dd className="flex items-start gap-1">
              <code className="min-w-0 flex-1 font-mono text-xs leading-relaxed break-all">
                {certificate.payloadHash}
              </code>
              <CopyButton value={certificate.payloadHash} />
            </dd>
          </div>

          {certificate.ledgerEntryHash ? (
            <>
              <div className="flex flex-col gap-1">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  本地账本高度
                </dt>
                <dd className="font-mono">
                  #{certificate.ledgerHeight ?? "—"}
                </dd>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  本地账本块哈希
                </dt>
                <dd className="flex items-start gap-1">
                  <code className="min-w-0 flex-1 font-mono text-xs leading-relaxed break-all">
                    {certificate.ledgerEntryHash}
                  </code>
                  <CopyButton value={certificate.ledgerEntryHash} />
                </dd>
              </div>
            </>
          ) : null}

          {certificate.chainTxHash ? (
            <>
              <div className="flex flex-col gap-1">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  链上区块高度
                </dt>
                <dd className="font-mono">#{certificate.blockNumber ?? "—"}</dd>
              </div>
              <div className="flex flex-col gap-1 sm:col-span-2">
                <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                  链上交易哈希
                </dt>
                <dd className="flex items-start gap-1">
                  <code className="min-w-0 flex-1 font-mono text-xs leading-relaxed break-all">
                    {certificate.chainTxHash}
                  </code>
                  <CopyButton value={certificate.chainTxHash} />
                </dd>
                {chain.explorerUrl ? (
                  <a
                    href={chain.explorerUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="text-xs text-primary-ink underline-offset-4 hover:underline"
                  >
                    查看链上交易证据
                  </a>
                ) : null}
                {/* 站内证据页：从证书直接走到 /chain/tx/[hash]，
                    之前这个页面没有任何入口，只能靠手敲 URL。 */}
                <Link
                  href={`/chain/tx/${certificate.chainTxHash}`}
                  className="text-xs text-primary-ink underline-offset-4 hover:underline"
                >
                  在站内打开这笔交易
                </Link>
              </div>
            </>
          ) : null}
        </dl>
      </section>

      <footer className="border-t border-rule bg-muted/30 px-6 py-5 text-xs leading-relaxed text-muted-foreground sm:px-10">
        <p className="font-medium text-foreground">
          {chain.configured ? "链上存证（演示）" : "本地账本，未接入区块链"}
        </p>
        <p className="mt-1">
          {chain.configured
            ? "证书哈希已写入链上合约，任何人可打开交易证据页独立核对。演示链不提供生产级存证保证；生产环境将切换到联盟链。"
            : "「已锚定」表示该证书的哈希已写入本机只追加的哈希链，可校验内容未被改动；它不提供共识、多方副本或第三方存证。"}
        </p>
        <p className="mt-2">
          账本完整性：
          {ledger.ok
            ? `整条链校验通过，共 ${ledger.height} 块。`
            : `校验失败 —— ${ledger.message}`}
        </p>
        {chain.configured ? (
          <p className="mt-2 break-words">
            链上核对：
            {chain.error
              ? `读取失败 —— ${chain.error}（错误码 ${chain.errorCode ?? "CHAIN_READ_FAILED"}）`
              : chain.matches
                ? "链上记录与本地证书一致。"
                : "链上记录与本地证书不一致或尚未找到。"}
          </p>
        ) : null}
        <p className="mt-2">
          <Link
            href={`/verify/${certificate.uid}`}
            className="text-primary-ink underline-offset-4 hover:underline"
          >
            去验证页核对这张证书
          </Link>
        </p>
      </footer>
    </article>
  );
}
