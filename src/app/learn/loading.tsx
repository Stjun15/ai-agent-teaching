import { PageContainer } from "@/components/ui/page-container";

export default function LearnLoading() {
  return (
    <PageContainer as="main" className="flex-1 bg-background py-10 sm:py-14">
      <div aria-hidden className="animate-pulse motion-reduce:animate-none">
        <div className="h-3 w-24 rounded bg-muted" />
        <div className="mt-3 h-10 w-48 rounded bg-muted" />
        <div className="mt-4 h-4 w-full max-w-2xl rounded bg-muted" />
      </div>
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {Array.from({ length: 9 }).map((_, i) => (
          <div
            key={i}
            className="flex flex-col gap-3 rounded-xl border border-rule bg-card p-5"
          >
            <div className="h-4 w-3/4 animate-pulse rounded bg-muted" />
            <div className="h-3 w-full animate-pulse rounded bg-muted" />
            <div className="mt-2 h-8 w-24 animate-pulse rounded bg-muted" />
          </div>
        ))}
      </div>
    </PageContainer>
  );
}
