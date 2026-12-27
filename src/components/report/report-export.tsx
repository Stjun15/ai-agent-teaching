"use client";

/**
 * 学习报告导出工具条（PDF / HTML / Markdown）
 *
 * 三种格式走同一种交互
 * ------------------
 * 点一下 → 生成 → 直接下载。PDF 不走「打印 → 另存为」的对话框：那要用户
 * 自己选目标、再点保存，而 HTML 与 Markdown 都是一键落盘。
 *
 * PDF 为什么是图片型
 * ----------------
 * 文字型 PDF 要嵌入中文字体（5~10MB）并自己实现断行分页；图片型直接复用
 * 浏览器排好的版，中文、表格、比例条都不会跑版。生成逻辑在
 * `lib/report-pdf.ts`，`html2canvas` / `jspdf` 只在点击 PDF 时才加载。
 *
 * HTML / Markdown 的生成在 `lib/report-export.ts`，这里只负责下载。
 */
import * as React from "react";
import Link from "next/link";
import {
  Download,
  FileCode2,
  FileDown,
  FileText,
  LockKeyhole,
  X,
} from "lucide-react";

import { ACTIVATION_HREF } from "@/components/plan/activation-hint";
import { Button } from "@/components/ui/button";
import { createReportPdf } from "@/lib/report-pdf";
import {
  buildReportHtml,
  buildReportMarkdown,
  reportFileName,
} from "@/lib/report-export";
import type { ReportResponse } from "@/schemas";

function downloadBlob(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  anchor.click();
  // Safari 在 click 返回后立刻 revoke 会取消下载，延后一拍。
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function downloadText(content: string, filename: string, type: string): void {
  downloadBlob(new Blob([content], { type }), filename);
}

export function ReportExport({ report }: { report: ReportResponse }) {
  const [generatingPdf, setGeneratingPdf] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [upgradeOpen, setUpgradeOpen] = React.useState(false);
  const [lastDownloaded, setLastDownloaded] = React.useState<string | null>(
    null,
  );
  const closeRef = React.useRef<HTMLButtonElement>(null);

  // 权益由服务端下发的 report.entitlements 决定，前端不自己判档位。
  const canExport = report.entitlements.canExportReport;

  /**
   * 免费档：三个按钮都可点（不置灰），点了弹开通引导而不是静默失败。
   * 打开时锁背景滚动、焦点进关闭按钮、挂 Esc；关闭后焦点还给原按钮——
   * 与讲义抽屉同一套可访问性纪律。
   */
  React.useEffect(() => {
    if (!upgradeOpen) return;
    const trigger = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = requestAnimationFrame(() => closeRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setUpgradeOpen(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKeyDown);
      trigger?.focus();
    };
  }, [upgradeOpen]);

  /**
   * 统一闸门。返回 false 表示已拦截（调用方应立刻 return），
   * 免费档在这里弹引导层，不碰任何导出函数。
   */
  const allowExport = React.useCallback((): boolean => {
    if (canExport) return true;
    setError(null);
    setUpgradeOpen(true);
    return false;
  }, [canExport]);

  const exportMarkdown = React.useCallback(() => {
    if (!allowExport()) return;
    const now = new Date();
    const filename = reportFileName("md", now);
    downloadText(
      buildReportMarkdown(report, now),
      filename,
      "text/markdown;charset=utf-8",
    );
    setLastDownloaded(filename);
  }, [allowExport, report]);

  const exportHtml = React.useCallback(() => {
    if (!allowExport()) return;
    const now = new Date();
    const filename = reportFileName("html", now);
    downloadText(
      buildReportHtml(report, now),
      filename,
      "text/html;charset=utf-8",
    );
    setLastDownloaded(filename);
  }, [allowExport, report]);

  const exportPdf = React.useCallback(async () => {
    if (generatingPdf) return;
    if (!allowExport()) return;
    setGeneratingPdf(true);
    setError(null);
    try {
      const now = new Date();
      const { blob, filename } = await createReportPdf(
        buildReportHtml(report, now),
        now,
      );
      downloadBlob(blob, filename);
      setLastDownloaded(filename);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "PDF 生成失败，请改用 HTML 或 Markdown。",
      );
    } finally {
      setGeneratingPdf(false);
    }
  }, [allowExport, generatingPdf, report]);

  return (
    <div className="flex flex-col items-end gap-1.5">
      <div
        data-export-toolbar
        aria-busy={generatingPdf}
        className="flex flex-wrap items-center justify-start gap-2 sm:justify-end"
      >
        <span className="text-sm text-muted-foreground">导出报告</span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={exportPdf}
          disabled={generatingPdf}
          aria-haspopup={canExport ? undefined : "dialog"}
          title={
            canExport
              ? "生成并下载 A4 PDF 文件"
              : "导出报告需机构 / 企业档，点击查看开通方式"
          }
        >
          <FileDown className="size-4" aria-hidden />
          {generatingPdf ? "生成中…" : "PDF"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={exportHtml}
          aria-haspopup={canExport ? undefined : "dialog"}
          title={
            canExport
              ? "下载一个自包含的 HTML 文件，双击即可查看"
              : "导出报告需机构 / 企业档，点击查看开通方式"
          }
        >
          <FileCode2 className="size-4" aria-hidden />
          HTML
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={exportMarkdown}
          aria-haspopup={canExport ? undefined : "dialog"}
          title={
            canExport
              ? "下载 Markdown 文本，便于粘贴到文档或仓库"
              : "导出报告需机构 / 企业档，点击查看开通方式"
          }
        >
          <FileText className="size-4" aria-hidden />
          Markdown
        </Button>
      </div>
      {lastDownloaded ? (
        <p
          role="status"
          className="flex flex-wrap items-center justify-end gap-x-1.5 gap-y-1 text-sm text-ok-ink"
        >
          <Download className="size-3.5 shrink-0" />
          已生成并触发下载：
          <code className="text-xs break-all">{lastDownloaded}</code>
        </p>
      ) : null}
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive-ink">
          {error}
        </p>
      )}

      {upgradeOpen ? (
        <div className="fixed inset-0 z-[70]">
          <div
            aria-hidden
            onClick={() => setUpgradeOpen(false)}
            className="absolute inset-0 bg-foreground/30"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="export-upgrade-title"
            data-export-upgrade=""
            className="absolute top-1/2 left-1/2 w-[min(92vw,26rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-primary/25 bg-card p-6 shadow-2xl"
          >
            <button
              ref={closeRef}
              type="button"
              onClick={() => setUpgradeOpen(false)}
              aria-label="关闭导出开通提示"
              className="absolute top-3 right-3 rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <X className="size-4" />
            </button>
            <div className="flex size-10 items-center justify-center rounded-full bg-primary/10 text-primary-ink">
              <LockKeyhole className="size-5" aria-hidden />
            </div>
            <h2
              id="export-upgrade-title"
              className="mt-4 text-lg font-semibold"
            >
              导出报告需开通付费档
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
              个人档可以在线查看完整学习报告；下载 PDF / HTML / Markdown 是机构
              / 企业档的专属能力。开通后导出的内容与页面同档位口径。
            </p>
            <div className="mt-5 flex flex-wrap gap-2">
              <Button asChild size="sm">
                <Link
                  href={ACTIVATION_HREF}
                  onClick={() => setUpgradeOpen(false)}
                >
                  查看开通方式 →
                </Link>
              </Button>
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setUpgradeOpen(false)}
              >
                稍后再说
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
