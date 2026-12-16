/**
 * 档位与激活码真生效验收：付费档不能直切 + UI/API 兑换 + 报告解锁 +
 * 已激活档位关闭激活码入口 + 开通后固定停留在最高已开通档位。
 *
 * 前置：
 * 1. 服务已起；tmp1~tmp5 中至少有一个从未开通付费档；已跑 017 与 019 迁移。
 * 2. 生成两枚企业码 + 两枚机构码并传入（脚本本身不打印码）：
 *      pnpm db:activation-codes --plan enterprise --count 2 --note acceptance
 *      pnpm db:activation-codes --plan institution --count 2 --note acceptance
 *      ACTIVATION_CODES="企1,企2,机1,机2" APP_URL=http://localhost:3000 node scripts/plan-switch-acceptance.mjs
 *    机1 用于验证「机构档后默认选中企业档」，机2 用于不降级回归；
 *    脚本自动挑一个仍是个人档的临时账号，避免污染已开通账号。
 */
import { chromium } from "playwright";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const codes = (process.env.ACTIVATION_CODES ?? "")
  .split(/[\s,]+/)
  .filter(Boolean);
if (codes.length < 4) {
  console.error(
    "缺少 ACTIVATION_CODES：请先生成两枚企业码 + 两枚机构码，再用逗号分隔传入。",
  );
  process.exit(1);
}
if (
  !codes[2].toUpperCase().startsWith("AIT-INS") ||
  !codes[3].toUpperCase().startsWith("AIT-INS")
) {
  console.error("第三、四枚码必须是机构码（AIT-INS-...）。");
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
  // 找一个从未开通付费档的临时账号，保证 UI 兑换路径可走。
  let auth = null;
  let account = null;
  for (const username of ["tmp1", "tmp2", "tmp3", "tmp4", "tmp5"]) {
    const login = await fetch(`${APP}/api/auth/login`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ username, password: "tmp1234" }),
    });
    if (!login.ok) continue;
    const candidate = await login.json();
    const detail = await (
      await fetch(`${APP}/api/student/plan`, {
        headers: { "x-auth-token": candidate.token },
      })
    ).json();
    if (detail.activatedPlan === null) {
      auth = candidate;
      account = username;
      break;
    }
  }
  if (!auth)
    throw new Error("tmp1~tmp5 均已开通付费档，没有可用于 UI 兑换的账号");
  check("已选未开通付费档的临时账号", true, account);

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
  const redeemUI = async (code) => {
    await page.locator("#activation-code").fill(code);
    await page.locator('button[type="submit"]').click();
    const status = page.locator('[role="status"]');
    await status.waitFor({ timeout: 15000 });
    return status.innerText();
  };
  const gotoPricing = async () => {
    await page.goto(`${APP}/pricing`, { waitUntil: "domcontentloaded" });
    await page.locator("[data-plan-card]").first().waitFor({ timeout: 15000 });
  };
  const gotoReport = async () => {
    await page.goto(`${APP}/report`, { waitUntil: "domcontentloaded" });
    await page
      .locator('section[aria-label="档位与解锁"]')
      .waitFor({ timeout: 15000 });
  };

  const before = await getPlan();
  check(
    "初始档位与已开通档位一致",
    before.plan === "personal" && before.activatedPlan === null,
    JSON.stringify({ plan: before.plan, activatedPlan: before.activatedPlan }),
  );

  // 未开通的付费档不能通过 API 直切。
  const directPaid = await putPlan("enterprise");
  check(
    "未开通付费档不能通过 plan API 直切",
    directPaid.status === 403,
    `status=${directPaid.status}`,
  );
  check("被拒后档位保持不变", (await getPlan()).plan === "personal");

  // 个人档碰到付费能力时，必须给出「获取激活码」的下一步。
  await gotoReport();
  const abilityHint = page.locator(
    'section[aria-label="档位与解锁"] [data-activation-hint][data-feature="能力画像"]',
  );
  check(
    "个人档报告页提示获取激活码",
    (await abilityHint.count()) === 1 &&
      (await abilityHint.innerText()).includes("获取激活码"),
  );
  check(
    "报告提示指向激活码表单锚点",
    (await abilityHint.locator("a").getAttribute("href")) ===
      "/pricing#activation",
  );

  await page.goto(`${APP}/learn/llm-api`, { waitUntil: "domcontentloaded" });
  const visionHint = page.locator(
    '[data-activation-hint][data-feature="识图"]',
  );
  await visionHint.first().waitFor({ timeout: 15000 });
  check(
    "个人档识图入口提示获取激活码",
    (await visionHint.count()) >= 1 &&
      (await visionHint.first().innerText()).includes("获取激活码"),
  );
  check(
    "识图提示指向激活码表单锚点",
    (await visionHint.first().locator("a").getAttribute("href")) ===
      "/pricing#activation",
  );
  const visionButton = page.locator('button[aria-label^="提交截图"]');
  check(
    "个人档识图按钮保持禁用",
    (await visionButton.count()) === 1 && (await visionButton.isDisabled()),
  );
  check(
    "识图按钮关联开通提示",
    (await visionButton.getAttribute("aria-describedby")) ===
      "vision-activation-hint",
  );

  // 定价页（个人档）：付费档均未激活，激活码表单可用。
  await gotoPricing();
  const switcher = page.locator("[data-plan-card]");
  const personalChip = switcher.nth(0);
  const institutionChip = switcher.nth(1);
  const enterpriseChip = switcher.nth(2);
  check("定价页列出三个档位", (await switcher.count()) === 3);
  check(
    "三档顺序与个人/机构/企业一致",
    (await personalChip.getAttribute("data-plan-id")) === "personal" &&
      (await institutionChip.getAttribute("data-plan-id")) === "institution" &&
      (await enterpriseChip.getAttribute("data-plan-id")) === "enterprise",
  );
  check(
    "个人档被标出且付费档未标已激活",
    (await personalChip.getAttribute("data-current")) === "true" &&
      (await personalChip.innerText()).includes("当前档位") &&
      (await institutionChip.getAttribute("data-activated")) === "false" &&
      (await enterpriseChip.getAttribute("data-activated")) === "false",
  );
  const personalClass = (await personalChip.getAttribute("class")) ?? "";
  check(
    "个人档作为默认档不高亮",
    !personalClass.includes("bg-primary/5") &&
      !personalClass.includes("bg-primary/10"),
    personalClass,
  );
  check(
    "定价页不提供切回个人档入口",
    !(await switcher.allInnerTexts()).join("\n").includes("切回个人档") &&
      !(await switcher.allInnerTexts()).join("\n").includes("切换回"),
  );

  await institutionChip.click();
  check(
    "点选机构档只改选择不改当前档位",
    (await institutionChip.getAttribute("data-selected")) === "true" &&
      (await personalChip.getAttribute("data-current")) === "true" &&
      (await page.locator("#activation-code").isEnabled()) &&
      (
        await page.locator("#activation-code").getAttribute("placeholder")
      )?.startsWith("AIT-INS-") &&
      (await page.locator("form:has(#activation-code)").innerText()).includes(
        "待开通档位：机构合作班",
      ),
  );
  await enterpriseChip.click();
  check(
    "点选企业档前缀同步且表单可用",
    (await enterpriseChip.getAttribute("data-selected")) === "true" &&
      (await page.locator("#activation-code").isEnabled()) &&
      (
        await page.locator("#activation-code").getAttribute("placeholder")
      )?.startsWith("AIT-ENT-"),
  );
  check(
    "定价页出现激活码输入区并说明在线支付未实现",
    (await page.locator("#activation-code").count()) === 1 &&
      (await page.locator("body").innerText()).includes("在线支付"),
  );

  // 机构码先开机构档：验证默认选中会跳到下一档，而不是停在已激活档。
  const insNotice = await redeemUI(codes[2]);
  check(
    "机构码开通机构档",
    insNotice.includes("机构") && (await getPlan()).plan === "institution",
    insNotice,
  );
  check(
    "机构档后默认选中企业档",
    (await enterpriseChip.getAttribute("data-selected")) === "true" &&
      (await institutionChip.getAttribute("data-selected")) === "false",
  );
  check(
    "机构档后激活输入框保持可用",
    (await page.locator("#activation-code").isEnabled()) &&
      (
        await page.locator("#activation-code").getAttribute("placeholder")
      )?.startsWith("AIT-ENT-"),
  );
  check(
    "机构档已激活企业档未激活",
    (await institutionChip.getAttribute("data-activated")) === "true" &&
      (await enterpriseChip.getAttribute("data-activated")) === "false",
  );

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
