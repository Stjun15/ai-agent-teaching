import Link from "next/link";

import { PageContainer } from "@/components/ui/page-container";
import { siteConfig } from "@/lib/site";

/** 全站页脚：与首页共用暖纸底色、品牌绿和内容轴线。 */
export function SiteFooter() {
  return (
    <footer className="mt-24 border-t border-border bg-background">
      <PageContainer
        size="shell"
        className="flex flex-col gap-6 py-10 sm:flex-row sm:items-start sm:justify-between"
      >
        <div className="max-w-sm">
          <div className="flex items-center gap-2">
            {/* 字母是 17px 正文级文字，白字压在品牌本色上只有 3.8:1（AA 要 4.5:1），
                填实心色块一律用 --primary-strong（白字 4.91:1）。 */}
            <span className="flex size-7 items-center justify-center rounded-md bg-primary-strong text-primary-foreground">
              A
            </span>
            <span className="text-sm font-semibold">{siteConfig.name}</span>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            用 Agent 教 Agent —— 训练六项可迁移的 AI
            协作能力。你的每一次作业都由教学 Agent 按公开的评分标准点评：AI
            的评价不替你背书，掌握度由你自己一步步挣出来。
          </p>
        </div>

        <nav
          aria-label="页脚导航"
          className="flex gap-10 text-sm sm:justify-end"
        >
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold tracking-wide text-foreground">
              学习
            </span>
            <Link
              href="/learn"
              className="text-foreground/80 transition-colors hover:text-primary-ink"
            >
              学习中心
            </Link>
            <Link
              href="/forum"
              className="text-foreground/80 transition-colors hover:text-primary-ink"
            >
              论坛
            </Link>
            <Link
              href="/report"
              className="text-foreground/80 transition-colors hover:text-primary-ink"
            >
              学习报告
            </Link>
            <Link
              href="/settings"
              className="text-foreground/80 transition-colors hover:text-primary-ink"
            >
              设置
            </Link>
          </div>
          {/* 验证页此前只能从证书二维码与证书页进入：拿到证书编号的第三方
              （用人单位、评审）没有入口。页脚是这类「对外」页面该在的位置。 */}
          <div className="flex flex-col gap-2">
            <span className="text-sm font-semibold tracking-wide text-foreground">
              证书
            </span>
            <Link
              href="/certificate"
              className="text-foreground/80 transition-colors hover:text-primary-ink"
            >
              我的证书
            </Link>
            <Link
              href="/verify"
              className="text-foreground/80 transition-colors hover:text-primary-ink"
            >
              验证证书
            </Link>
          </div>
        </nav>
      </PageContainer>
      <div className="border-t border-border">
        <PageContainer
          size="shell"
          className="flex items-center justify-between py-4 text-xs text-muted-foreground"
        >
          <span>{siteConfig.name}</span>
        </PageContainer>
      </div>
    </footer>
  );
}
