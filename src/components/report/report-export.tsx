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
import { FileCode2, FileDown, FileText } from "lucide-react";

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

  const exportMarkdown = React.useCallback(() => {
    const now = new Date();
    downloadText(
      buildReportMarkdown(report, now),
      reportFileName("md", now),
      "text/markdown;charset=utf-8",
    );
  }, [report]);

  const exportHtml = React.useCallback(() => {
    const now = new Date();
    downloadText(
      buildReportHtml(report, now),
      reportFileName("html", now),
      "text/html;charset=utf-8",
    );
  }, [report]);

  const exportPdf = React.useCallback(async () => {
    if (generatingPdf) return;
    setGeneratingPdf(true);
    setError(null);
    try {
      const now = new Date();
      const { blob, filename } = await createReportPdf(
        buildReportHtml(report, now),
        now,
      );
      downloadBlob(blob, filename);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "PDF 生成失败，请改用 HTML 或 Markdown。",
      );
    } finally {
      setGeneratingPdf(false);
    }
  }, [generatingPdf, report]);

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
          title="生成并下载 A4 PDF 文件"
        >
          <FileDown className="size-4" aria-hidden />
          {generatingPdf ? "生成中…" : "PDF"}
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={exportHtml}
          title="下载一个自包含的 HTML 文件，双击即可查看"
        >
          <FileCode2 className="size-4" aria-hidden />
          HTML
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={exportMarkdown}
          title="下载 Markdown 文本，便于粘贴到文档或仓库"
        >
          <FileText className="size-4" aria-hidden />
          Markdown
        </Button>
      </div>
      {error === null ? null : (
        <p role="alert" className="text-sm text-destructive-ink">
          {error}
        </p>
      )}
    </div>
  );
}
