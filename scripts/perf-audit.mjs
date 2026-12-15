/**
 * perf-audit.mjs —— 生产构建下的页面性能与公开页冒烟
 *
 * 用法：先起生产服务（例如 PORT=3311 pnpm start），再：
 *   APP_URL=http://localhost:3311 node scripts/perf-audit.mjs
 *
 * 输出：每个页面的 TTFB / FCP / LCP / 加载耗时 / JS 传输字节 / console error，
 * 并验证 /verify 未登录可访问（不被 AuthGate 弹回 /auth）。
 */
import { chromium } from "playwright";

const BASE = (process.env.APP_URL ?? "http://localhost:3311").replace(
  /\/$/,
  "",
);

async function login() {
  const response = await fetch(`${BASE}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "demo1", password: "demo1234" }),
  });
  if (!response.ok) {
    throw new Error(`登录失败 HTTP ${response.status}`);
  }
  return response.json();
}

const LCP_INIT = `
  window.__lcp = 0;
  try {
    new PerformanceObserver((list) => {
      for (const entry of list.getEntries()) {
        if (entry.startTime > window.__lcp) window.__lcp = entry.startTime;
      }
    }).observe({ type: "largest-contentful-paint", buffered: true });
  } catch {}
`;

async function measure(context, path, { waitMs = 400 } = {}) {
  const page = await context.newPage();
  const consoleErrors = [];
  page.on("console", (msg) => {
    if (msg.type() === "error") consoleErrors.push(msg.text());
  });
  page.on("pageerror", (err) => consoleErrors.push(String(err)));
  const started = Date.now();
  const response = await page.goto(`${BASE}${path}`, {
    waitUntil: "load",
    timeout: 30_000,
  });
  await page.waitForTimeout(waitMs);
  const metrics = await page.evaluate(() => {
    const nav = performance.getEntriesByType("navigation")[0];
    const paints = performance.getEntriesByType("paint");
    const fcp = paints.find((p) => p.name === "first-contentful-paint");
    const jsBytes = performance
      .getEntriesByType("resource")
      .filter((r) => r.name.includes(".js"))
      .reduce((acc, r) => acc + (r.transferSize || 0), 0);
    return {
      ttfb: nav ? Math.round(nav.responseStart - nav.requestStart) : null,
      domContentLoaded: nav ? Math.round(nav.domContentLoadedEventEnd) : null,
      load: nav ? Math.round(nav.loadEventEnd) : null,
      fcp: fcp ? Math.round(fcp.startTime) : null,
      lcp: Math.round(window.__lcp || 0),
      jsBytes,
      url: location.pathname,
      title: document.title,
    };
  });
  const wall = Date.now() - started;
  await page.close();
  return {
    path,
    status: response?.status() ?? 0,
    ...metrics,
    jsKb: Math.round(metrics.jsBytes / 1024),
    wallMs: wall,
    consoleErrors: consoleErrors.length,
    errorSamples: consoleErrors.slice(0, 2),
  };
}

async function main() {
  const browser = await chromium.launch({ channel: "msedge", headless: true });
  try {
    // 1) 未登录：/verify 必须公开可访问
    const anon = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await anon.addInitScript(LCP_INIT);
    const verify = await measure(anon, "/verify");
    const pricing = await measure(anon, "/pricing");
    await anon.close();

    // 2) 登录态：核心页面
    const auth = await login();
    const authed = await browser.newContext({
      viewport: { width: 1440, height: 900 },
    });
    await authed.addInitScript(LCP_INIT);
    await authed.addInitScript(({ token, studentId, username }) => {
      localStorage.setItem("ai-teaching:authToken", token);
      localStorage.setItem("ai-teaching:studentId", studentId);
      localStorage.setItem("ai-teaching:currentUsername", username);
    }, auth);
    const pages = [
      "/",
      "/learn",
      "/learn/agent-loop/explain",
      "/learn/platform-replica/explain",
      "/report",
      "/digest",
      "/forum",
    ];
    const rows = [verify, pricing];
    for (const path of pages) {
      rows.push(await measure(authed, path));
    }
    await authed.close();

    console.log("=== 生产构建页面性能（1440×900，Edge headless）===");
    for (const r of rows) {
      console.log(
        `${r.path.padEnd(32)} HTTP ${r.status}  TTFB ${r.ttfb}ms  FCP ${r.fcp}ms  LCP ${r.lcp}ms  load ${r.load}ms  JS ${r.jsKb}KB  consoleErr ${r.consoleErrors}  final=${r.url}`,
      );
      if (r.consoleErrors > 0) console.log("   errors:", r.errorSamples);
    }
    const verifyOk = verify.url === "/verify" && verify.status === 200;
    console.log(
      `\n/verify 未登录公开访问: ${verifyOk ? "PASS" : `FAIL（最终路径 ${verify.url}）`}`,
    );
    if (!verifyOk) process.exitCode = 1;
  } finally {
    await browser.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
