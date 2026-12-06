import * as React from "react";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const badgeVariants = cva(
  // 徽标从「圆角填充块」收成「小字 + 极淡底」：它们在页面里出现几十次，
  // 每一次都是一个色块的话，页面读起来就是一串标签而不是一段话。
  "inline-flex w-fit shrink-0 items-center justify-center gap-1 whitespace-nowrap rounded border px-1.5 py-0.5 text-[0.90625rem] leading-none font-medium transition-colors [&>svg]:size-3",
  {
    variants: {
      variant: {
        default: "border-transparent bg-primary-strong text-primary-foreground",
        secondary: "border-transparent bg-secondary text-secondary-foreground",
        outline: "border-rule text-muted-foreground",
        muted: "border-transparent bg-muted text-muted-foreground",
        /**
         * 难度 / 掌握度的三档语义色（低 / 中 / 高）。
         *
         * 不用 `--chart-*` 那组变量：那套颜色是给图表准备的，本意是「序列区分」
         * 而不是「等级高低」，用在难度徽标上会出现「难度越高颜色越浅」这种
         * 与直觉相反的情况。这里复用低饱和状态色，让「通过 / 留意 / 风险」
         * 与页面其它位置保持同一套含义。
         *
         * 文字用各自的 `-ink` 档：--ok/--warn/--danger 在 soft 底上只有
         * 3.45 / 2.42 / 3.80:1，徽标里是 14.5px 的字，够不到 AA。
         */
        levelLow: "border-transparent bg-ok-soft text-ok-ink",
        levelMid: "border-transparent bg-warn-soft text-warn-ink",
        levelHigh: "border-transparent bg-danger-soft text-danger-ink",
      },
    },
    defaultVariants: {
      variant: "default",
    },
  },
);

function Badge({
  className,
  variant,
  ...props
}: React.ComponentProps<"span"> & VariantProps<typeof badgeVariants>) {
  return (
    <span
      data-slot="badge"
      className={cn(badgeVariants({ variant }), className)}
      {...props}
    />
  );
}

export { Badge, badgeVariants };
