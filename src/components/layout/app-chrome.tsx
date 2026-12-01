"use client";

import { usePathname } from "next/navigation";

import { FloatingChatBot } from "@/components/chat/floating-bot";
import { SiteFooter } from "@/components/layout/site-footer";
import { TopNav } from "@/components/layout/top-nav";

/** 登录/注册页使用独立扉页，不显示工作台导航、页脚和悬浮助手。 */
export function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname.startsWith("/auth");

  return (
    <>
      {!isAuthPage ? <TopNav /> : null}
      {children}
      {!isAuthPage ? (
        <>
          <SiteFooter />
          <FloatingChatBot />
        </>
      ) : null}
    </>
  );
}
