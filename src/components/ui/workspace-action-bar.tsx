import * as React from "react";

import { cn } from "@/lib/utils";

/** 工作台底部操作条：主行动常驻，进度与次要操作不抢注意力。 */
function WorkspaceActionBar({
  className,
  ...props
}: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="workspace-action-bar"
      className={cn(
        "sticky bottom-3 z-20 mt-2 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-rule bg-card px-3 py-2.5 sm:px-4",
        className,
      )}
      {...props}
    />
  );
}

export { WorkspaceActionBar };
