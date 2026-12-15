/**
 * 档位切换真生效验收：API 持久化 + 报告解锁 + 定价页切换器。
 *
 * 前置：生产构建已起服务；演示账号 test / test1234 可用。
 */
import { chromium } from "playwright";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok, detail });
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`,
  );
};

const browser = await chromium.launch({ headless: true });

try {
  const loginRes = await fetch(`${APP}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "test", password: "test1234" }),
  });
  if (!loginRes.ok) throw new Error(`登录失败 HTTP ${loginRes.status}`);
  const auth = await loginRes.json();
  const context = await browser.newContext();
  await context.addInitScript((a) => {
    localStorage.setItem("ai-teaching:authToken", a.token);
    localStorage.setItem("ai-teaching:studentId", a.studentId);
    localStorage.setItem("ai-teaching:currentUsername", a.username);
  }, auth);
  const page = await context.newPage();
  const tokenHeaders = {
    "content-type": "application/json",
    "x-auth-token": auth.token,
  };

  // 先归一到个人档，避免历史状态影响断言。
  await fetch(`${APP}/api/student/plan`, {
    method: "PUT",
    headers: tokenHeaders,
    body: JSON.stringify({ plan: "personal" }),
  });
  const before = await (
    await fetch(`${APP}/api/student/plan`, { headers: tokenHeaders })
  ).json();
  check("初始档位 = 个人训练营", before.plan === "personal", before.plan);
  check("个人档未解锁能力画像", before.advancedReport === false);

  // 切到企业档：API 返回新权益，且报告 API 同步反映。
  const switched = await (
    await fetch(`${APP}/api/student/plan`, {
      method: "PUT",
      headers: tokenHeaders,
      body: JSON.stringify({ plan: "enterprise" }),
    })
  ).json();
  check(
    "切档 API 生效 = 企业档",
    switched.plan === "enterprise",
    switched.plan,
  );
  check("企业档解锁能力画像", switched.advancedReport === true);
  check(
    "企业档报告范围正确",
    switched.reportScope.includes("评估摘要"),
    switched.reportScope,
  );

  // 持久化验证：重新 GET 仍是新档位（不是前端本地状态）。
  const persisted = await (
    await fetch(`${APP}/api/student/plan`, { headers: tokenHeaders })
  ).json();
  check("切档已持久化（重读仍为企业档）", persisted.plan === "enterprise");

  const reportRes = await fetch(`${APP}/api/report`, { headers: tokenHeaders });
  const reportJson = await reportRes.json();
  check(
    "报告 API 同步企业档权益",
    reportJson.entitlements?.plan === "enterprise" &&
      reportJson.entitlements?.advancedReport === true,
    JSON.stringify(reportJson.entitlements),
  );

  // 报告页真实渲染出「能力画像摘要」区块。
  // 用 domcontentloaded + 等具体元素，不用 networkidle（报告页客户端请求较多）。
  await page.goto(`${APP}/report`, { waitUntil: "domcontentloaded" });
  await page
    .locator('section[aria-label="档位与解锁"]')
    .waitFor({ timeout: 15000 });
  const reportBody = await page.locator("body").innerText();
  check("企业档报告页显示能力画像摘要", reportBody.includes("能力画像摘要"));
  check("报告页显示当前档位", reportBody.includes("企业内训 / 能力评估"));

  // 定价页切换器：登录后显示可点选按钮，且当前档位与 API 一致。
  await page.goto(`${APP}/pricing`, { waitUntil: "domcontentloaded" });
  await page
    .locator("button[aria-pressed]")
    .first()
    .waitFor({ timeout: 15000 });
  const switcher = page.locator("button[aria-pressed]");
  check("定价页出现可点选档位按钮", (await switcher.count()) === 3);
  const enterpriseBtn = page.locator('button[aria-pressed="true"]');
  check(
    "切换器高亮当前企业档",
    (await enterpriseBtn.count()) === 1 &&
      (await enterpriseBtn.first().innerText()).includes("企业内训"),
  );

  // 切回个人档，验证画像区块消失（双向切换都生效）。
  await fetch(`${APP}/api/student/plan`, {
    method: "PUT",
    headers: tokenHeaders,
    body: JSON.stringify({ plan: "personal" }),
  });
  await page.goto(`${APP}/report`, { waitUntil: "domcontentloaded" });
  await page
    .locator('section[aria-label="档位与解锁"]')
    .waitFor({ timeout: 15000 });
  const personalBody = await page.locator("body").innerText();
  check("切回个人档后能力画像消失", !personalBody.includes("能力画像摘要"));
  check("个人档显示升级引导", personalBody.includes("机构 / 企业档可解锁"));

  // 非法档位应被拒绝（API 契约守卫）。
  const badRes = await fetch(`${APP}/api/student/plan`, {
    method: "PUT",
    headers: tokenHeaders,
    body: JSON.stringify({ plan: "super-vip" }),
  });
  check(
    "非法档位被拒绝（非 2xx）",
    badRes.status >= 400,
    `status=${badRes.status}`,
  );

  await context.close();
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`,
);
process.exit(failed.length === 0 ? 0 : 1);
