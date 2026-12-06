import * as React from "react";

import { cn } from "@/lib/utils";

function Card({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card"
      className={cn(
        // scroll-mt-24：滚动定位（键盘 Tab、锚点、scrollIntoView）落到卡片时，
        // 给 sticky 页头（h-14）留出高度，否则卡片顶部被页头盖住 —— 实测
        // 自动化点击与键盘滚动都会命中「可见却被遮」的死区。
        //
        // 视觉：一张纸，边是裁切线。
        //
        // 全站只有一种卡片语言：bg-card + 1px --rule 发丝边，没有阴影。
        // 曾经桌面用「无边框内容卡」、窄屏再单独补 1px 边（module-card 的
        // max-md:border），同一张卡在两个断点是两种长相；而旁边真正需要
        // 区分的输入/操作块又各自描了更深的 border —— 两种边混在一屏里。
        // 收成一条：纸片一律用 --rule 裁切边，深浅只由底色与强调线表达。
        // 阴影一律不给 —— 纸是平铺的，浮起来的是按钮，不是内容。
        "flex scroll-mt-24 flex-col gap-4 rounded-xl border border-rule bg-card py-6 text-card-foreground transition-colors",
        className,
      )}
      {...props}
    />
  );
}

function CardHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-header"
      className={cn("flex flex-col gap-1 px-5", className)}
      {...props}
    />
  );
}

function CardTitle({ className, ...props }: React.ComponentProps<"h2">) {
  return (
    <h2
      data-slot="card-title"
      className={cn(
        // 卡片标题用无衬线：它是界面操作区的标题（「观察示范」「变式练习」），
        // 与正文一起被快速扫读；h2 默认衬线在中文小字号下会落到宋体、笔画发虚。
        // 衬线只留给页面级标题。
        //
        // 为什么是 h2 而不是 h3：卡片在页面里几乎总是直接挂在 h1 之下
        // （学习中心、证书、设置都是「h1 → 卡片」），写 h3 会让标题层级从
        // 1 直接跳到 3，读屏的标题列表里会凭空少一层。
        "font-sans text-[1.0625rem] leading-snug font-semibold",
        className,
      )}
      {...props}
    />
  );
}

function CardDescription({ className, ...props }: React.ComponentProps<"p">) {
  return (
    <p
      data-slot="card-description"
      className={cn("text-15 leading-relaxed text-muted-foreground", className)}
      {...props}
    />
  );
}

function CardContent({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-content"
      className={cn("px-5", className)}
      {...props}
    />
  );
}

function CardFooter({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="card-footer"
      className={cn("flex items-center px-5", className)}
      {...props}
    />
  );
}

export {
  Card,
  CardHeader,
  CardTitle,
  CardDescription,
  CardContent,
  CardFooter,
};
