import { Button } from "@/components/ui/button";

/**
 * 验证输入框（服务端渲染，无需客户端 JS）。
 *
 * 提交到 `/verify?q=...`，由该页重定向到 `/verify/[ref]` —— 让验证结果
 * 有一个可分享、可收藏的地址。
 */
export function VerifyForm({ defaultValue = "" }: { defaultValue?: string }) {
  return (
    <form
      action="/verify"
      method="get"
      className="flex flex-col gap-2 sm:flex-row sm:items-center"
    >
      <input
        name="q"
        required
        defaultValue={defaultValue}
        placeholder="证书编号（AIT-2026-XXXXXXXX）或 64 位内容哈希"
        aria-label="证书编号或内容哈希"
        className="h-11 w-full rounded-xl border border-border bg-muted/40 px-3.5 font-mono text-sm outline-none transition-colors placeholder:font-sans placeholder:text-muted-foreground/60 focus:border-primary focus:bg-card"
      />
      <Button type="submit" className="shrink-0 sm:w-28">
        验证
      </Button>
    </form>
  );
}
