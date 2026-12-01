import * as React from "react";

import { cn } from "@/lib/utils";

const containerVariants = {
  /**
   * 阅读页：课程、报告、设置与登录共用一条正文轴线。宽屏不再各自取
   * 1160 / 1400 之类的近似值，避免相邻两页的首行位置对不上。
   */
  reading: "max-w-[1248px] px-5 sm:px-6 lg:px-0",
  /** 工作台：三栏教学区需要横向空间，不能为了统一而压窄可操作区域。 */
  workspace: "max-w-[1504px] px-4 sm:px-6",
  /** 全站外壳：导航与页脚共用首页的内容轴线。 */
  shell: "max-w-[1248px] px-5 sm:px-6 lg:px-0",
} as const;

function PageContainer({
  as: Comp = "div",
  className,
  size = "reading",
  ...props
}: React.ComponentProps<"div"> & {
  as?: "div" | "main";
  size?: keyof typeof containerVariants;
}) {
  return (
    <Comp
      data-slot="page-container"
      data-layout={size}
      className={cn("mx-auto w-full", containerVariants[size], className)}
      {...props}
    />
  );
}

export { PageContainer };
