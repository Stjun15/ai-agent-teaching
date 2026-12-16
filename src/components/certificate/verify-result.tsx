import Link from "next/link";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";
import type { CertificateStatus } from "@/lib/db/certificates";
import type { PublicCertificateView } from "@/lib/certificate/service";

/**
 * 验证结论 + 证据。
 *
 * 验证不是「把数据库里的字段再显示一遍」，而是三次核对：
 *   1. sha256(payload 原文) == 记录的 payloadHash；
 *   2. 账本里这一块的 payloadHash / entryHash == 证书记录；
 *   3. 整条账本链从头重算无断裂。
 * 三项都过且状态为 anchored 才给「验证通过」。
 *
 * 仍然要反复说明：这是本地账本，不等于 FISCO BCOS 存证。
 */

const STATUS_META: Record<
  CertificateStatus,
  { label: string; variant: "levelLow" | "levelMid" | "levelHigh" }
> = {
  anchored: { label: "已锚定", variant: "levelLow" },
  issued: { label: "待锚定", variant: "levelMid" },
  revoked: { label: "已吊销", variant: "levelHigh" },
};

const TONE_CLASS = {
  ok: "border-ok/30 bg-ok-soft",
  warn: "border-warn/30 bg-warn-soft",
  danger: "border-destructive/30 bg-danger-soft",
} as const;

const TONE_ICON_CLASS = {
  ok: "text-ok-ink",
  warn: "text-warn-ink",
  danger: "text-destructive-ink",
} as const;

function verdictOf(view: PublicCertificateView) {
  const { certificate, chain, ledger, hashMatches, ledgerMatches } = view;

  if (certificate.status === "revoked") {
    return {
      tone: "danger" as const,
      title: "证书已吊销",
      detail: "该证书已被平台吊销，不能再作为有效通关凭证。",
    };
  }
  if (!hashMatches) {
    return {
      tone: "danger" as const,
      title: "内容校验失败",
      detail: "库中 payload 与其哈希不一致，内容可能被改动。",
    };
  }
  if (!ledger.ok) {
    return {
      tone: "danger" as const,
      title: "账本链校验失败",
      detail: ledger.message,
    };
  }
  if (chain.configured) {
    if (chain.error) {
      return {
        tone: "danger" as const,
        title: "链上读取失败",
        detail: `${chain.error}（错误码 ${chain.errorCode ?? "CHAIN_READ_FAILED"}）`,
      };
    }
    if (chain.onChain === null) {
      return {
        tone: "warn" as const,
        title: "链上未找到",
        detail: "本地有这张证书，但当前配置的链上没有对应记录。",
      };
    }
    if (!chain.matches) {
      return {
        tone: "danger" as const,
        title: "链上记录不一致",
        detail: "链上的哈希、密钥版本、签发时间或吊销状态与本地证书不一致。",
      };
    }
  }
  if (certificate.status !== "anchored" || !ledgerMatches) {
    return {
      tone: "warn" as const,
      title: "尚未完成锚定",
      detail: "证书已签发，但本地账本中没有与之一致的块。",
    };
  }
  return {
    tone: "ok" as const,
    title: "验证通过",
    detail: chain.configured
      ? "证书内容哈希、本地账本与链上记录均一致。链上记录仅用于演示，不是生产级存证。"
      : "证书内容哈希、账本块与整条链均一致。注意：未配置链上存证，这里核对的是平台本地账本。",
  };
}

function formatTimestamp(iso: string): string {
  return iso.replace("T", " ").replace("Z", " UTC");
}

function CheckRow({
  ok,
  label,
  detail,
}: {
  ok: boolean;
  label: string;
  detail: string;
}) {
  const Icon = ok ? CheckCircle2 : XCircle;
  return (
    <li className="flex items-start gap-2 text-sm">
      <Icon
        className={
          ok
            ? "mt-0.5 size-4 shrink-0 text-ok-ink"
            : "mt-0.5 size-4 shrink-0 text-destructive-ink"
        }
        aria-hidden
      />
      <span className="min-w-0">
        <span className="font-medium">{label}</span>
        <span className="ml-1.5 break-words text-muted-foreground">
          — {detail}
        </span>
      </span>
    </li>
  );
}

export function VerifyResult({ view }: { view: PublicCertificateView }) {
  const { certificate, chain, ledger, ledgerEntry } = view;
  const verdict = verdictOf(view);
  const status = STATUS_META[certificate.status];
  const Icon = verdict.tone === "ok" ? CheckCircle2 : AlertTriangle;

  return (
    <div className="flex flex-col gap-6">
      <section
        className={`rounded-xl border px-5 py-4 ${TONE_CLASS[verdict.tone]}`}
        aria-live="polite"
      >
        <p className="flex items-center gap-2 font-semibold">
          <Icon
            className={`size-4 shrink-0 ${TONE_ICON_CLASS[verdict.tone]}`}
            aria-hidden
          />
          {verdict.title}
        </p>
        <p className="mt-1.5 text-sm leading-relaxed break-words text-muted-foreground">
          {verdict.detail}
        </p>
      </section>

      <section className="rounded-xl border border-rule bg-card">
        <div className="flex flex-col gap-3 border-b border-rule px-5 py-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <p className="font-mono text-sm break-all">{certificate.uid}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              AI Native 编程教学 · 签发于{" "}
              {formatTimestamp(certificate.issuedAt)}
            </p>
          </div>
          <Badge variant={status.variant}>{status.label}</Badge>
        </div>

        <dl className="grid gap-4 px-5 py-5 text-sm sm:grid-cols-2">
          <div className="flex flex-col gap-1">
            <dt className="text-xs tracking-wide text-muted-foreground uppercase">
              证书内容哈希
            </dt>
            <dd className="flex items-start gap-1">
              <code className="min-w-0 flex-1 font-mono text-xs break-all">
                {certificate.payloadHash}
              </code>
              <CopyButton value={certificate.payloadHash} />
            </dd>
          </div>

          <div className="flex flex-col gap-1">
            <dt className="text-xs tracking-wide text-muted-foreground uppercase">
              账本高度
            </dt>
            <dd className="font-mono">
              {ledgerEntry ? `#${ledgerEntry.height}` : "未锚定"}
            </dd>
          </div>

          {ledgerEntry ? (
            <div className="flex flex-col gap-1 sm:col-span-2">
              <dt className="text-xs tracking-wide text-muted-foreground uppercase">
                账本块哈希
              </dt>
              <dd className="flex items-start gap-1">
                <code className="min-w-0 flex-1 font-mono text-xs break-all">
                  {ledgerEntry.entryHash}
                </code>
                <CopyButton value={ledgerEntry.entryHash} />
              </dd>
            </div>
          ) : null}

          {chain.explorerUrl ? (
            <div className="sm:col-span-2">
              <a
                href={chain.explorerUrl}
                target="_blank"
                rel="noreferrer"
                className="text-sm text-primary-ink underline-offset-4 hover:underline"
              >
                在区块浏览器查看链上交易
              </a>
            </div>
          ) : null}
        </dl>
      </section>

      <section className="rounded-xl border border-rule bg-card px-5 py-5">
        <h2 className="font-sans text-sm font-semibold">核对项</h2>
        <ul className="mt-3 flex flex-col gap-2.5">
          <CheckRow
            ok={view.hashMatches}
            label="内容哈希自洽"
            detail="sha256(payload 原文) 等于记录的 payloadHash"
          />
          <CheckRow
            ok={view.ledgerMatches}
            label="账本块一致"
            detail="账本块的载荷哈希与块哈希都对应这张证书"
          />
          <CheckRow
            ok={ledger.ok}
            label="账本链连续"
            detail={
              ledger.ok
                ? `从头重算 ${ledger.height} 块，无断裂`
                : ledger.message
            }
          />
          {chain.configured ? (
            <CheckRow
              ok={!chain.error && chain.matches}
              label="链上记录"
              detail={
                chain.error
                  ? `读取失败：${chain.error}（错误码 ${chain.errorCode ?? "CHAIN_READ_FAILED"}）`
                  : chain.matches
                    ? "链上哈希、密钥版本、签发时间与吊销状态均与本地一致"
                    : "链上记录与本地证书不一致或尚未找到"
              }
            />
          ) : null}
          <CheckRow
            ok={certificate.status === "anchored"}
            label="已锚定"
            detail={
              certificate.status === "anchored"
                ? "证书状态为 anchored"
                : "证书尚未完成锚定"
            }
          />
        </ul>
      </section>

      <details className="rounded-xl border border-rule bg-card px-5 py-4">
        <summary className="cursor-pointer text-sm font-semibold">
          独立复算：查看 canonical payload 原文
        </summary>
        <p className="mt-2 text-xs leading-relaxed text-muted-foreground">
          对下面这段文本计算 sha256，应得到上面的「证书内容哈希」。
          规范序列化规则：键排序、无空白、时间统一 UTC 秒级。
        </p>
        <pre className="mt-3 max-h-64 overflow-auto rounded-lg border border-rule bg-muted/40 p-3 font-mono text-xs leading-relaxed break-all whitespace-pre-wrap">
          {view.payloadJson}
        </pre>
        <div className="mt-2 flex justify-end">
          <CopyButton value={view.payloadJson} label="复制 JSON" />
        </div>
      </details>

      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link
          href={`/certificate/${certificate.uid}`}
          className="text-primary-ink underline-offset-4 hover:underline"
        >
          查看证书页
        </Link>
        <span className="text-muted-foreground">
          验证公开，不需要登录；页面不含姓名或学号。
        </span>
      </div>
    </div>
  );
}
