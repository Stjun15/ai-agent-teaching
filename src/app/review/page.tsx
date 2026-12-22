import type { Metadata } from "next";

import { PageContainer } from "@/components/ui/page-container";
import { PaperBackdrop } from "@/components/ui/paper-backdrop";
import { ReviewAgent } from "@/components/review/review-agent";

export const metadata: Metadata = {
  title: "验收评语",
  description: "验收 Agent 逐条核验项目复刻代码，并给出改进建议。",
};

/** 验收评语页：从复刻页「让 Agent 验收」而来，独占整页宽度展示完整评语。 */
export default async function ReviewPage({
  searchParams,
}: {
  searchParams: Promise<{
    phase?: string;
    autorun?: string;
    thread?: string;
  }>;
}) {
  const params = await searchParams;
  const rawPhase = Number(params.phase);
  const phase =
    Number.isInteger(rawPhase) && rawPhase >= 0 && rawPhase < 6 ? rawPhase : 0;
  const autoRun = params.autorun === "1";
  const reviewThread = params.thread === "review";

  return (
    <main className="relative isolate flex w-full flex-1 flex-col overflow-hidden bg-background">
      <PaperBackdrop className="inset-x-0 top-0 -z-10 h-[760px]" />
      <PageContainer size="reading" className="py-10 sm:py-14">
        <ReviewAgent
          initialPhase={phase}
          autoRun={autoRun}
          reviewThread={reviewThread}
        />
      </PageContainer>
    </main>
  );
}
