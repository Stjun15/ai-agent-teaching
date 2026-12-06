import { cn } from "@/lib/utils";

/**
 * 进度条。
 *
 * 刻意不用 Radix 的 Progress 原语：本项目的进度条只有一个用途（掌握度），
 * 且不需要键盘交互。用一个带 `role="progressbar"` 的 div 反而更小更好审查。
 * 可访问性属性是必须的 —— 屏幕阅读器读不到「视觉上的宽度」。
 *
 * `value={null}` 是「未测评」，不是 0
 * ----------------------------------
 * 0 分和还没测过是两件事（`AGENTS.md`「不要为看起来完整造兜底」）。早先没有
 * 这个变体，调用方只能整条不渲染，于是同一排卡片里「测过的」比「没测过的」
 * 少一行，12 张卡的版式对不齐。现在 `null` 渲染成**空槽**：虚线描边、无填充，
 * 高度与实心条一致。
 *
 * 空槽为什么是 `aria-hidden`
 * ------------------------
 * 它不表达进度，只是版式占位；「未测评」这三个字由调用方在旁边写出来，
 * 读屏用户从文字就能拿到全部信息，再让读屏念一遍「进度条 未测评」是噪音。
 * 实心条仍带完整的 `role="progressbar"` + `aria-valuenow`。
 *
 * 描边用 `--muted-foreground/80`：纸面上实测约 3.2:1，刚过 WCAG 1.4.11 对
 * 「需要被看见的图形边界」的 3:1；再淡（/30、/25）就只剩 1.5:1，等于没画。
 */
function Progress({
  value,
  max = 100,
  label,
  className,
  indicatorClassName,
}: {
  /** `null` = 尚未测评，渲染空槽而不是 0%。 */
  value: number | null;
  max?: number;
  label: string;
  className?: string;
  indicatorClassName?: string;
}) {
  const safeMax = max > 0 ? max : 1;
  const unassessed = value === null;
  const ratio = unassessed ? 0 : Math.min(Math.max(value / safeMax, 0), 1);

  if (unassessed) {
    return (
      <div
        data-slot="progress"
        data-state="unassessed"
        aria-hidden
        className={cn(
          "h-2 w-full rounded-full border border-dashed border-muted-foreground/80",
          className,
        )}
      />
    );
  }

  return (
    <div
      data-slot="progress"
      data-state="assessed"
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={safeMax}
      aria-valuenow={value}
      className={cn(
        "h-2 w-full overflow-hidden rounded-full bg-muted",
        className,
      )}
    >
      <div
        data-slot="progress-indicator"
        className={cn("h-full bg-primary transition-all", indicatorClassName)}
        style={{ width: `${ratio * 100}%` }}
      />
    </div>
  );
}

export { Progress };
