import type { Metadata } from "next";
import Script from "next/script";

import { AppChrome } from "@/components/layout/app-chrome";
import { AuthGate } from "@/components/auth/auth-gate";
import { StudentBootstrap } from "@/components/student/student-bootstrap";
import { ThemeBootstrap } from "@/components/theme/theme-bootstrap";
import { siteConfig } from "@/lib/site";
import "./globals.css";

export const metadata: Metadata = {
  title: {
    default: siteConfig.name,
    template: `%s · ${siteConfig.name}`,
  },
  description: siteConfig.description,
};

/**
 * 应用外壳。
 *
 * 只负责「页面之外的东西」：`<html>` 语义、站点元信息、顶栏、内容容器。
 * 具体页面各自决定内部布局 —— 模块页要三栏铺满、首页要居中留白，
 * 把这些差异收进 layout 会让两者互相牵制。
 *
 * 三个例外，都是「全站常驻、与当前页面无关」的东西：
 * - `<TopNav>`：导航；
 * - `<ThemeBootstrap>`：把已保存的主题应用到 `<html>`。它必须挂在全站每一页上，
 *   否则主题偏好在页面之间不一致。它渲染 `null`，不占布局。
 * - `<StudentBootstrap>`：把画像 / 掌握度 / 学习路径灌进 `StudentStore`。
 *   同理必须全站在 —— 掌握度卡出现在学习中心、模块页、对话面板多处，
 *   挂在某一个页面里，别处的卡就会永远显示「尚未测评」。也渲染 `null`。
 */
export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang={siteConfig.locale}>
      <head>
        <Script id="auth-gate-inline" strategy="beforeInteractive">
          {`
(function() {
  var path = window.location.pathname;
  // /pricing（定价）与 /verify（证书公开核验）面向评委与访客，
  // 与 /auth 一样不需要登录。
  // 两处登录门（这里 + AuthGate）必须同步放行，缺一处都会被弹回 /auth。
  if (
    path.startsWith("/auth") ||
    path === "/pricing" ||
    path === "/verify" ||
    path.startsWith("/verify/")
  )
    return;
  var token = localStorage.getItem("ai-teaching:authToken");
  if (token && token.length > 0) return;
  var dest = path === "/" ? "/auth" : "/auth?redirect=" + encodeURIComponent(path);
  window.location.replace(dest);
})();
          `.trim()}
        </Script>
      </head>
      <body className="flex min-h-dvh flex-col antialiased">
        <ThemeBootstrap />
        <AuthGate>
          <StudentBootstrap />
          <AppChrome>{children}</AppChrome>
        </AuthGate>
      </body>
    </html>
  );
}
