"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { Award, Compass, Home, LineChart, Settings } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { PageContainer } from "@/components/ui/page-container";
import { siteConfig } from "@/lib/site";
import { cn } from "@/lib/utils";
import { UserMenu } from "./user-menu";

interface NavItem {
  href: string;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
  status: "ready" | "planned";
}

const NAV_ITEMS: readonly NavItem[] = [
  { href: "/", label: "首页", icon: Home, status: "ready" },
  { href: "/learn", label: "学习中心", icon: Compass, status: "ready" },
  { href: "/report", label: "学习报告", icon: LineChart, status: "ready" },
  { href: "/certificate", label: "证书", icon: Award, status: "ready" },
  { href: "/settings", label: "设置", icon: Settings, status: "ready" },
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
        className="flex h-[72px] items-center gap-3 sm:gap-6"
      >
        <Link
          href="/"
          className="flex items-center gap-2.5"
          aria-label="返回首页"
        >
          <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-primary font-serif text-[22px] font-bold text-primary-foreground">
            A
          </span>
          <span className="hidden text-[17px] font-semibold sm:inline">
            {siteConfig.name}
          </span>
        </Link>

        <nav
          aria-label="主导航"
          className="relative flex flex-1 items-center gap-0.5 sm:gap-1 lg:ml-96"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active =
              item.status === "ready" && isActive(pathname, item.href);

            if (item.status === "planned") {
              return (
                <span
                  key={item.href}
                  className="flex cursor-not-allowed items-center gap-1.5 rounded-md px-2 py-1.5 text-sm text-muted-foreground/70 sm:px-2.5"
                  title="该页面在后续阶段实现"
                >
                  <Icon className="size-[18px] shrink-0" />
                  <span className="hidden sm:inline">{item.label}</span>
                  <Badge
                    variant="muted"
                    className="ml-0.5 hidden sm:inline-flex"
                  >
                    规划中
                  </Badge>
                </span>
              );
            }

            return (
              <Link
                key={item.href}
                href={item.href}
                prefetch={false}
                aria-current={active ? "page" : undefined}
                title={item.label}
                className={cn(
                  "relative flex h-10 items-center justify-center gap-2 rounded-md px-3 text-[15px] transition-colors sm:justify-start",
                  active
                    ? "font-medium text-primary"
                    : "text-muted-foreground hover:text-primary",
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
