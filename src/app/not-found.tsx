import Link from "next/link";
import { Compass } from "lucide-react";

import { Button } from "@/components/ui/button";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";

/** 全局 404：给中文学生一句说明和两个明确去处。 */
export default function NotFound() {
  return (
    <PageContainer
      as="main"
      className="flex flex-1 flex-col items-center justify-center gap-5 bg-background py-24 text-center"
    >
      <span className="flex size-16 items-center justify-center rounded-2xl bg-accent text-primary-ink">
        <Compass className="size-8" aria-hidden />
      </span>
      <PageHeader
        eyebrow="404 · Page not found"
        title="这一页不存在"
        description="可能是链接过期了，或者地址打错了。学习内容都在学习中心里，从那里继续。"
        actions={
          <>
            <Button asChild>
              <Link href="/learn">返回学习中心</Link>
            </Button>
            <Button asChild variant="outline">
              <Link href="/">回到首页</Link>
            </Button>
          </>
        }
      />
    </PageContainer>
  );
}
