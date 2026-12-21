import { cn } from "@/lib/utils";

/**
 * 首页 / 登录页的背景底纹：与论坛页同一套「星图笔记」视觉语言。
 *
 * 两层纯装饰：品牌绿柔光 + 极淡点阵，全部 aria-hidden、pointer-events-none、
 * 不占布局；颜色走 CSS 变量（定义在 globals.css），深浅主题自动适配。
 *
 * 调用方只负责给尺寸与层级（如 `inset-x-0 top-0 -z-10 h-[760px]`）——
 * 父容器需要 `relative isolate`，底纹才会压在背景色之上、内容之下。
 */
export function PaperBackdrop({
  variant = "paper",
  className,
}: {
  /** paper = 暖纸底（首页 / 登录页左扉页）；card = 纯白表单栏，点阵更淡一档 */
  variant?: "paper" | "card";
  className?: string;
}) {
  return (
    <div
      aria-hidden
      className={cn("pointer-events-none absolute overflow-hidden", className)}
    >
      <div className="paper-soft-glow absolute inset-0" />
      <div
        className={cn(
          "absolute inset-0",
          variant === "card" ? "paper-dot-grid-faint" : "paper-dot-grid",
        )}
      />
    </div>
  );
}
