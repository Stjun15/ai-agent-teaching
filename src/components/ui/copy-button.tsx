"use client";

import * as React from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/ui/button";

/** 复制一段长文本（哈希 / 编号 / 账号 ID）。剪贴板不可用时静默失败，不打断阅读。 */
export function CopyButton({
  value,
  label = "复制",
}: {
  value: string;
  label?: string;
}) {
  const [copied, setCopied] = React.useState(false);

  const copy = React.useCallback(async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      // 隐私模式或浏览器策略禁用剪贴板：保持原样，不弹错误。
    }
  }, [value]);

  return (
    <Button
      type="button"
      variant="ghost"
      size="sm"
      onClick={copy}
      className="h-7 shrink-0 px-2 text-xs text-muted-foreground hover:text-foreground"
    >
      {copied ? (
        <Check className="size-3.5 text-ok-ink" aria-hidden />
      ) : (
        <Copy className="size-3.5" aria-hidden />
      )}
      {copied ? "已复制" : label}
    </Button>
  );
}
