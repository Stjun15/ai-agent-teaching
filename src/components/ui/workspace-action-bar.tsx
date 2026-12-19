import * as React from "react";

import { cn } from "@/lib/utils";

/** 工作台底部操作条：放在卡片下方，不吸底遮挡正文。 */
function WorkspaceActionBar({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="workspace-action-bar"
      className={cn(
        "mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-card px-3 py-2.5 sm:px-4",
        className,
      )}
      {...props}
    />
  );
}

export { WorkspaceActionBar };
