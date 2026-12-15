/**
 * 设置页移除后的浏览器级验收。
 *
 * 验证四件事：
 *   1. 顶栏、页脚不再有「设置」入口；
 *   2. /settings 渲染 404（页面确实不存在，不是重定向到别处）；
 *   3. 主题底座仍生效：预置 localStorage=dark → 刷新 → <html> 带 dark class；
 *   4. 核心页（首页 / 学习中心 / 报告 / 证书）仍可打开。
 *
 * 前置：生产构建已起服务；本机需 AUTH_SECRET（登录 API 用）。
 */
import { chromium } from "playwright";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const THEME_KEY = "ai-teaching:theme";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`,
  );
};

// 演示账号登录，拿到注入登录态所需的字段。
const loginRes = await fetch(`${APP}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ username: "test", password: "test1234" }),
});
if (!loginRes.ok) throw new Error(`登录失败 HTTP ${loginRes.status}`);
const auth = await loginRes.json();

const browser = await chromium.launch({ headless: true });
const context = await browser.newContext();
await context.addInitScript((a) => {
  localStorage.setItem("ai-teaching:authToken", a.token);
  localStorage.setItem("ai-teaching:studentId", a.studentId);
  localStorage.setItem("ai-teaching:currentUsername", a.username);
}, auth);
const page = await context.newPage();

try {
  // --- 1. 首页顶栏 / 页脚无「设置」入口 ---
  await page.goto(`${APP}/`, { waitUntil: "networkidle" });
  // 顶栏要用 has([aria-label='用户菜单']) 精确定位：页面标题区也渲染 <header>。
  const navText = await page
    .locator("header:has([aria-label='用户菜单'])")
    .first()
    .innerText();
  const footerText = await page.locator("footer").first().innerText();
  check(
    "顶栏无「设置」入口",
    !navText.includes("设置"),
    navText.replace(/\s+/g, " ").slice(0, 120),
  );
  check(
    "页脚无「设置」入口",
    !footerText.includes("设置"),
    footerText.replace(/\s+/g, " ").slice(0, 120),
  );
  const settingsHref = await page.locator('a[href="/settings"]').count();
  check("全页无 /settings 链接", settingsHref === 0, `count=${settingsHref}`);

  // --- 2. /settings 返回 404 且渲染 not-found ---
  const resp = await page.goto(`${APP}/settings`, {
    waitUntil: "domcontentloaded",
  });
  check(
    "/settings HTTP 404",
    resp?.status() === 404,
    `status=${resp?.status()}`,
  );
  const body = await page.locator("body").innerText();
  check(
    "/settings 显示 404 内容",
    /404|找不到|not found/i.test(body),
    body.replace(/\s+/g, " ").slice(0, 100),
  );

  // --- 3. 主题底座仍生效 ---
  await page.goto(`${APP}/`, { waitUntil: "networkidle" });
  await page.evaluate((key) => localStorage.setItem(key, "dark"), THEME_KEY);
  await page.reload({ waitUntil: "networkidle" });
  await page.waitForTimeout(500);
  const theme = await page.evaluate(
    (key) => ({
      dark: document.documentElement.classList.contains("dark"),
      stored: localStorage.getItem(key),
    }),
    THEME_KEY,
  );
  check("主题底座读回深色偏好", theme.dark === true, JSON.stringify(theme));
  check(
    "主题偏好仍在 localStorage",
    theme.stored === "dark",
    String(theme.stored),
  );
  // 清掉测试写入的偏好，避免污染后续用例。
  await page.evaluate((key) => localStorage.removeItem(key), THEME_KEY);

  // --- 4. 核心页仍可打开 ---
  for (const path of ["/", "/learn", "/report", "/certificate"]) {
    const r = await page.goto(`${APP}${path}`, {
      waitUntil: "domcontentloaded",
    });
    check(`${path} 仍可打开`, r?.status() === 200, `status=${r?.status()}`);
  }

  // --- 5. 无页面级未捕获异常 ---
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(`${APP}/`, { waitUntil: "networkidle" });
  await page.waitForTimeout(400);
  check("无页面级未捕获异常", errors.length === 0, errors[0] ?? "");
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`,
);
process.exit(failed.length === 0 ? 0 : 1);
