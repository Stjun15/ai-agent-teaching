import * as React from "react";

import { cn } from "@/lib/utils";

/**
 * 通用单行输入框。
 *
 * 此前全站没有 Input 组件，各处直接写 `<input className="...">`；论坛同时
 * 需要搜索框与提问表单，两个地方的边框/聚焦口径必须一致，所以收成共享件。
 * 样式只走全站 token，深色主题不需要另行覆盖。
 */
function Input({
  className,
  type = "text",
  ...props
}: React.ComponentProps<"input">) {
  return (
    <input
      type={type}
      data-slot="input"
      className={cn(
        "h-11 w-full min-w-0 rounded-md border border-input bg-background px-3 text-15 text-foreground transition-colors outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50 sm:h-9",
        className,
      )}
      {...props}
    />
  );
}

export { Input };
