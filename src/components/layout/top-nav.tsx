"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  Award,
  Compass,
  Home,
  LineChart,
  MessagesSquare,
  Tags,
} from "lucide-react";

import { PageContainer } from "@/components/ui/page-container";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";
import { UserMenu } from "./user-menu";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "首页", icon: Home },
  { href: "/learn", label: "学习中心", icon: Compass },
  // 论坛放在学习中心与报告之间：先学 → 讨论 → 看结果，符合学习动线。
  { href: "/forum", label: "论坛", icon: MessagesSquare },
  { href: "/report", label: "学习报告", icon: LineChart },
  { href: "/certificate", label: "证书", icon: Award },
  { href: "/pricing", label: "定价", icon: Tags },
];

function isActive(pathname: string, href: string): boolean {
  return pathname === href || pathname.startsWith(`${href}/`);
}

/** 全站共用的主导航：与首页相同的品牌绿、72px 高度和 compact 用户入口。 */
export function TopNav() {
  const pathname = usePathname();

  return (
    <header className="sticky top-0 z-30 border-b border-border bg-background">
      <PageContainer
        size="shell"
        className="flex h-[var(--nav-h)] items-center gap-3 sm:gap-6"
      >
        <Link
          href="/"
          className="flex min-h-11 min-w-11 items-center justify-center gap-2.5"
          aria-label="返回首页"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary font-serif text-22 font-bold text-primary-foreground">
            A
          </span>
          <span className="hidden text-17 font-semibold sm:inline">
            {siteConfig.name}
          </span>
        </Link>

        {/*
          导航在品牌与用户入口之间的剩余空间里居中。
          早先写的是 `lg:ml-96`（384px 的魔法偏移，用来「大概居中」）：品牌字宽度
          一变就偏，且窄视口下六个图标项 + 头像会把顶栏撑出横向滚动。
          现在靠 flex-1 + justify-center 居中，窄屏再收一档内边距。
        */}
        <nav
          aria-label="主导航"
          className="flex min-w-0 flex-1 items-center justify-center gap-0 sm:gap-1"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = isActive(pathname, item.href);

            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                title={item.label}
                className={cn(
                  // 移动端只显示图标：44×44 的触控区靠 min-w/min-h 撑出来，
                  // 桌面端（`sm` 起）文字回来，尺寸交给内容。
                  "relative flex h-11 min-w-11 items-center justify-center gap-2 rounded-md px-2 text-15 transition-colors sm:h-10 sm:min-w-0 sm:justify-start sm:px-3",
                  active
                    ? "font-medium text-primary-ink"
                    : "text-muted-foreground hover:text-primary-ink",
                )}
              >
                <Icon className="size-[18px] shrink-0" />
                <span className="hidden sm:inline">{item.label}</span>
              </Link>
            );
          })}
        </nav>

        <UserMenu className="ml-auto" compact />
      </PageContainer>
    </header>
  );
}
