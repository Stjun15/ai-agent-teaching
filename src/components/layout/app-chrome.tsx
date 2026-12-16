"use client";

import { usePathname } from "next/navigation";

import { FloatingChatBot } from "@/components/chat/floating-bot";
import { SiteFooter } from "@/components/layout/site-footer";
import { TopNav } from "@/components/layout/top-nav";

/**
 * 登录/注册页使用独立扉页，不显示工作台导航、页脚和悬浮助手。
 *
 * 只对 `/auth` 本身生效：改密页 `/auth/change-password` 是**已登录**用户
 * 在工作台里改密码，它必须和站内其它页面一样有顶栏 —— 否则改完密码后
 * 只能点「返回首页」，没有出口回到自己原本所在的页面。
 */
export function AppChrome({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const isAuthPage = pathname === "/auth";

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
