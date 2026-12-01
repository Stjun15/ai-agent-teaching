import * as React from "react";

import { cn } from "@/lib/utils";

export interface PageHeaderProps extends Omit<
  React.ComponentProps<"header">,
  "title"
> {
  eyebrow?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  meta?: React.ReactNode;
  actions?: React.ReactNode;
  /** 紧凑版：标题与间距收一号，说明文字不缩 —— 用于信息密度高的工具页。 */
  compact?: boolean;
}

/** 页面级标题区：全站共用一条阅读轴线和一个主行动槽位。 */
function PageHeader({
  eyebrow,
  title,
  description,
  meta,
  actions,
  compact = false,
  className,
  ...props
}: PageHeaderProps) {
  return (
    <header
      data-slot="page-header"
      data-compact={compact ? "true" : undefined}
      className={cn(
        "flex flex-col lg:flex-row lg:items-end lg:justify-between",
        compact ? "gap-4" : "gap-5",
        className,
      )}
      {...props}
    >
      <div className="max-w-3xl min-w-0">
        {eyebrow ? (
          <p className="text-[0.90625rem] font-medium tracking-[0.2em] text-primary uppercase">
            {eyebrow}
          </p>
        ) : null}
        <h1
          className={cn(
            "leading-[1.15] font-semibold tracking-[-0.03em] text-balance text-foreground",
            compact
              ? "mt-1.5 text-[1.75rem] sm:text-[2.125rem]"
              : "mt-2 text-[2rem] sm:text-[2.5rem]",
          )}
        >
          {title}
        </h1>
        {description ? (
          <p
            className={cn(
              "max-w-[46em] leading-relaxed text-pretty text-muted-foreground",
              compact
                ? "mt-2 text-[15px] sm:text-base"
                : "mt-3 text-[15px] sm:text-base",
            )}
          >
            {description}
          </p>
        ) : null}
        {meta ? (
          <div
            className={cn(
              "flex flex-wrap items-center gap-x-3 gap-y-1.5 text-muted-foreground",
              compact ? "mt-2 text-[15px]" : "mt-3 text-sm",
            )}
          >
            {meta}
          </div>
        ) : null}
      </div>
      {actions ? (
        <div className="flex shrink-0 flex-wrap items-center gap-2 lg:justify-end">
          {actions}
        </div>
      ) : null}
    </header>
  );
}

export { PageHeader };
