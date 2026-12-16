import * as React from "react";
import { Slot } from "@radix-ui/react-slot";
import { cva, type VariantProps } from "class-variance-authority";

import { cn } from "@/lib/utils";

const buttonVariants = cva(
  "inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-lg text-15 font-medium outline-none transition-colors focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-50 aria-invalid:border-destructive aria-invalid:ring-destructive/20 [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg:not([class*='size-'])]:size-4",
  {
    variants: {
      variant: {
        /* 实心按钮用 --primary-strong 而不是品牌本色：#32945a 上叠白字只有
           3.81:1，而按钮文字是 15px 的正常字号，AA 要 4.5:1。
           hover 也回到 token 上（原来越级写死 #27824f / #7bd39b 两处十六进制）。 */
        default:
          "bg-primary-strong text-primary-foreground hover:bg-primary-strong/90",
        destructive:
          "bg-destructive-strong text-destructive-foreground hover:bg-destructive-strong/90 focus-visible:ring-destructive/20",
        outline:
          "border border-border bg-card text-foreground hover:border-primary/30 hover:bg-accent hover:text-accent-foreground",
        secondary:
          "bg-secondary text-secondary-foreground hover:bg-secondary/80",
        ghost: "hover:bg-accent hover:text-accent-foreground",
        link: "text-primary-ink underline-offset-4 hover:underline",
      },
      size: {
        /*
         * 触控区：移动端一律 ≥44px，桌面（`sm` 起，有鼠标）回到原来的高度。
         * 手指没有指针精度，36px 的按钮在 390 宽的屏上实测很难点准；
         * 但桌面端把按钮撑到 44px 会让工具条整体变松，所以按视口分档。
         */
        default: "h-11 px-4 py-2 sm:h-10 has-[>svg]:px-3.5",
        sm: "h-11 gap-1.5 rounded-lg px-3 sm:h-9 has-[>svg]:px-2.5",
        lg: "h-12 rounded-lg px-6 sm:h-11 has-[>svg]:px-4",
        icon: "size-11 sm:size-9",
      },
    },
    defaultVariants: {
      variant: "default",
      size: "default",
    },
  },
);

function Button({
  className,
  variant,
  size,
  asChild = false,
  ...props
}: React.ComponentProps<"button"> &
  VariantProps<typeof buttonVariants> & {
    asChild?: boolean;
  }) {
  const Comp = asChild ? Slot : "button";

  return (
    <Comp
      data-slot="button"
      className={cn(buttonVariants({ variant, size, className }))}
      {...props}
    />
  );
}

export { Button, buttonVariants };
