/**
 * 档位与激活码真生效验收：付费档不能直切 + API 兑换 + UI 兑换 + 报告解锁。
 *
 * 前置：
 * 1. 服务已起；演示账号 test / test1234 可用；已跑 017 迁移。
 * 2. 生成两枚企业档激活码并传入（脚本本身不打印码）：
 *      pnpm db:activation-codes --plan enterprise --count 2 --note acceptance
 *      ACTIVATION_CODES="码1,码2" APP_URL=http://localhost:3000 node scripts/plan-switch-acceptance.mjs
 */
import { chromium } from "playwright";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const codes = (process.env.ACTIVATION_CODES ?? "")
  .split(/[\s,]+/)
  .filter(Boolean);
if (codes.length < 2) {
  console.error(
    "缺少 ACTIVATION_CODES：请先生成两枚企业档激活码，再用逗号分隔传入。",
  );
  process.exit(1);
}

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
  const getPlan = async () =>
    (await fetch(`${APP}/api/student/plan`, { headers: tokenHeaders })).json();
  const putPlan = (plan) =>
    fetch(`${APP}/api/student/plan`, {
      method: "PUT",
      headers: tokenHeaders,
      body: JSON.stringify({ plan }),
    });
  const redeem = (code) =>
    fetch(`${APP}/api/activation/redeem`, {
      method: "POST",
      headers: tokenHeaders,
      body: JSON.stringify({ code }),
    });
  const gotoReport = async () => {
    await page.goto(`${APP}/report`, { waitUntil: "domcontentloaded" });
    await page
      .locator('section[aria-label="档位与解锁"]')
      .waitFor({ timeout: 15000 });
  };

  // 先归一到个人档，避免历史状态影响断言。
  await putPlan("personal");
  const before = await getPlan();
  check("初始档位 = 个人训练营", before.plan === "personal", before.plan);
  check("个人档未解锁能力画像", before.advancedReport === false);

  // 付费档直切必须被后端拒绝（前端绕过也不行）。
  const directPaid = await putPlan("enterprise");
  check(
    "付费档不能通过 plan API 直切",
    directPaid.status === 403,
    `status=${directPaid.status}`,
  );
  check("被拒后档位仍为个人", (await getPlan()).plan === "personal");

  // 第 1 枚码：API 兑换后写库、下发权益、报告解锁。
  const redeemedRes = await redeem(codes[0]);
  check(
    "激活码 API 兑换成功",
    redeemedRes.status === 200,
    `status=${redeemedRes.status}`,
  );
  const switched = await redeemedRes.json();
  check("兑换后档位 = 企业档", switched.plan === "enterprise", switched.plan);
  check("企业档解锁能力画像", switched.advancedReport === true);
  check(
    "企业档报告范围正确",
    switched.reportScope.includes("评估摘要"),
    switched.reportScope,
  );

  const persisted = await getPlan();
  check("兑换结果已持久化（重读仍为企业档）", persisted.plan === "enterprise");

  const reportRes = await fetch(`${APP}/api/report`, { headers: tokenHeaders });
  const reportJson = await reportRes.json();
  check(
    "报告 API 同步企业档权益",
    reportJson.entitlements?.plan === "enterprise" &&
      reportJson.entitlements?.advancedReport === true,
    JSON.stringify(reportJson.entitlements),
  );

  await gotoReport();
  const reportBody = await page.locator("body").innerText();
  check("企业档报告页显示能力画像摘要", reportBody.includes("能力画像摘要"));
  check("报告页显示当前档位", reportBody.includes("企业内训 / 能力评估"));

  // 定价页：登录后显示入口与输入区，付费档按钮不再承诺直接切换。
  await page.goto(`${APP}/pricing`, { waitUntil: "domcontentloaded" });
  const switcher = page.locator("button[aria-pressed]");
  await switcher.first().waitFor({ timeout: 15000 });
  check("定价页出现三个档位按钮", (await switcher.count()) === 3);
  check(
    "切换器高亮当前企业档",
    (await page.locator('button[aria-pressed="true"]').count()) === 1 &&
      (
        await page.locator('button[aria-pressed="true"]').first().innerText()
      ).includes("企业内训"),
  );
  check(
    "付费档按钮改为激活码入口",
    (await switcher.nth(1).innerText()).includes("用激活码开通") &&
      (await switcher.nth(2).innerText()).includes("用激活码开通"),
  );
  check(
    "定价页出现激活码输入区",
    (await page.locator("#activation-code").count()) === 1,
  );
  check(
    "页面明说在线支付未实现",
    (await page.locator("body").innerText()).includes("在线支付"),
  );

  // 同一枚码不能二次使用；格式合法但不存在的码也不能改档。
  const reused = await redeem(codes[0]);
  check("已用激活码被拒绝", reused.status >= 400, `status=${reused.status}`);
  check("重复兑换后档位不变", (await getPlan()).plan === "enterprise");

  const invalid = await redeem("AIT-ENT-AAAA-BBBB-CCCC");
  check("不存在的码被拒绝", invalid.status >= 400, `status=${invalid.status}`);
  check("无效码不改变档位", (await getPlan()).plan === "enterprise");

  // 个人档是免费档，仍可直接切回并重新锁定画像。
  const back = await putPlan("personal");
  check("切回个人档成功", back.status === 200, `status=${back.status}`);
  await gotoReport();
  const personalBody = await page.locator("body").innerText();
  check("切回个人档后能力画像消失", !personalBody.includes("能力画像摘要"));
  check("个人档显示升级引导", personalBody.includes("机构 / 企业档可解锁"));

  // 第 2 枚码：从定价页 UI 真实输入兑换，验证按钮不是摆设。
  await page.goto(`${APP}/pricing`, { waitUntil: "domcontentloaded" });
  await page.locator("#activation-code").waitFor({ timeout: 15000 });
  await switcher.nth(2).click();
  await page.locator("#activation-code").fill(codes[1]);
  await page.locator('button[type="submit"]').click();
  const status = page.locator('[role="status"]');
  await status.waitFor({ timeout: 15000 });
  const noticeText = await status.innerText();
  check("UI 兑换显示成功反馈", noticeText.includes("已开通"), noticeText);
  check("UI 兑换后档位 = 企业档", (await getPlan()).plan === "enterprise");

  await gotoReport();
  const uiReportBody = await page.locator("body").innerText();
  check("UI 兑换后报告解锁能力画像", uiReportBody.includes("能力画像摘要"));

  // 非法档位仍被旧契约拒绝。
  const bad = await putPlan("super-vip");
  check("非法档位被拒绝（非 2xx）", bad.status >= 400, `status=${bad.status}`);

  // 收尾回个人档，不把演示账号留在付费档。
  await putPlan("personal");
  await context.close();
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`,
);
process.exit(failed.length === 0 ? 0 : 1);
