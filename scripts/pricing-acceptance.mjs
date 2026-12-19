/**
 * 定价页（/pricing）浏览器级验收。
 *
 * 验证：
 *   1. 未登录访问 /pricing 不被弹回 /auth（两处登录门同步放行）；
 *   2. 三档给出成本加成建议价并标注性质；功能对比按代码现状标注；「按功能区分」之后不再有其他板块；
 *   3. 顶栏与页脚的「定价」入口都放在原「设置」的位置；
 *   4. 需登录的核心页仍受保护（没有被误放开），核心功能页正常。
 * 档位切换单独由 scripts/plan-switch-acceptance.mjs 验收。
 *
 * 前置：生产构建已起服务。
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
  // --- 1) 匿名上下文：未登录直达 /pricing ---
  const anon = await browser.newContext();
  await anon.addInitScript(() => localStorage.clear());
  const anonPage = await anon.newPage();
  const resp = await anonPage.goto(`${APP}/pricing`, {
    waitUntil: "networkidle",
  });
  check(
    "/pricing HTTP 200",
    resp?.status() === 200,
    `status=${resp?.status()}`,
  );
  check(
    "/pricing 未被弹回 /auth",
    !anonPage.url().includes("/auth"),
    `最终 URL=${anonPage.url()}`,
  );

  const body = await anonPage.locator("body").innerText();
  const guestActivation = await anonPage.locator("#activation").innerText();
  check(
    "匿名不显示激活码输入框",
    (await anonPage.locator("#activation-code").count()) === 0,
  );
  check("匿名显示登录引导", guestActivation.includes("登录"));
  check(
    "匿名登录入口带定价页回跳",
    (await anonPage.locator('#activation a[href^="/auth"]').count()) > 0,
  );
  for (const title of ["个人训练营", "机构合作班", "企业内训 / 能力评估"]) {
    check(`档位标题「${title}」`, body.includes(title));
  }
  check("明示建议价非已实现收入", body.includes("不是已实现的收入"));
  check("未实现能力标「规划中」", body.includes("规划中"));
  // 三档计费口径：个人档免费；付费两档标注「建议价」（成本加成测算）。
  const planPrices = await anonPage
    .locator('section[aria-label="合作方式"] .text-2xl')
    .allInnerTexts();
  const planUnits = await anonPage
    .locator('section[aria-label="合作方式"] [data-plan-unit]')
    .allInnerTexts();
  check(
    "个人档免费且付费档给出建议价",
    planPrices.length === 3 &&
      planPrices[0].includes("免费") &&
      planPrices[1].includes("¥599") &&
      planPrices[2].includes("¥2,980 起"),
    planPrices.join(" | "),
  );
  check(
    "个人档无需激活码且付费档标注建议价",
    planUnits.length === 3 &&
      planUnits[0].includes("无需激活码") &&
      planUnits[1].includes("建议价") &&
      planUnits[2].includes("建议价"),
    planUnits.join(" | "),
  );

  // 功能对比：默认只看免费 / 付费差异，点开一行看具体怎么用。
  const featureArea = anonPage.locator('section[aria-label="功能对比"]');
  const defaultSection = await featureArea.innerText();
  const initialFeatures = await anonPage
    .locator("[data-feature-row]")
    .evaluateAll((rows) => rows.map((row) => row.dataset.feature));
  check(
    "默认只看付费差异",
    defaultSection.includes("只看差异") &&
      !initialFeatures.includes("模型档位") &&
      initialFeatures.includes("上传图片点评"),
  );
  check(
    "差异行数与真实付费差异一致",
    (await anonPage
      .locator('[data-feature-row][data-is-difference="true"]')
      .count()) === 5,
  );

  const visionRow = anonPage.locator(
    '[data-feature-row][data-feature="上传图片点评"]',
  );
  await visionRow.locator("button").first().click();
  check(
    "点击差异行展开具体区别",
    (await visionRow.innerText()).includes("免费版：只能在文字里描述"),
  );
  check(
    "具体区别里可直接获取激活码",
    (await visionRow
      .locator("[data-activation-hint] a")
      .getAttribute("href")) === "/pricing#activation",
  );

  // 切到「全部能力」后仍保留四项维度与真实能力标注。
  await anonPage.locator('[data-diff-mode="all"]').click();
  const featureSection = await featureArea.innerText();
  for (const feature of [
    "模型档位",
    "上传图片点评",
    "每讲 AI 追问",
    "学习报告解锁",
  ]) {
    check(`功能项「${feature}」`, featureSection.includes(feature));
  }
  for (const detail of [
    "环境变量选高 / 低级模型",
    "单张 ≤2MB",
    "按账号档位决定报告开放范围",
    "不随账号档位变化",
    "最多 5 次",
    "企业档再加评估摘要",
  ]) {
    check(`功能口径「${detail}」`, featureSection.includes(detail));
  }
  check(
    "三档功能对比列齐全",
    ["个人训练营", "机构合作班", "企业内训 / 能力评估"].every((c) =>
      featureSection.includes(c),
    ),
  );

  const modelRow = anonPage.locator(
    '[data-feature-row][data-feature="模型档位"]',
  );
  await modelRow.locator("button").first().click();
  check(
    "三档一致项说明为何不是付费差异",
    (await modelRow.innerText()).includes("三档共用同一套模型配置"),
  );

  // 「按功能区分」是最后一个板块：真实成本与关于价格与交付已移除。
  check(
    "已移除真实成本段",
    (await anonPage.locator('section[aria-label="真实成本"]').count()) === 0 &&
      !body.includes("真实成本"),
  );
  check(
    "已移除「关于价格与交付」段",
    !body.includes("关于价格与交付") && !body.includes("想先看教学本身"),
  );
  check(
    "激活区排在档位详情之前",
    (await anonPage.locator("#activation").boundingBox()).y <
      (await anonPage.locator("#plans").boundingBox()).y,
  );

  // 顶栏「定价」入口：放在原「设置」的位置（主导航末项，证书之后）。
  const navOrder = await anonPage
    .locator('nav[aria-label="主导航"] a')
    .evaluateAll((els) => els.map((el) => el.getAttribute("href")));
  check("顶栏有 /pricing 链接", navOrder.includes("/pricing"));
  check(
    "顶栏 /pricing 位于原「设置」末位",
    navOrder.at(-1) === "/pricing",
    navOrder.join(" > "),
  );

  // 页脚「定价」入口：占据原「设置」位置（学习组末项，证书组之前）。
  const footerText = await anonPage.locator("footer").first().innerText();
  check("页脚有「定价」入口", footerText.includes("定价"));
  const pricingLink = anonPage.locator('footer a[href="/pricing"]');
  check("页脚 /pricing 链接存在", (await pricingLink.count()) > 0);
  const footerOrder = await anonPage
    .locator("footer nav a")
    .evaluateAll((els) => els.map((el) => el.getAttribute("href")));
  check(
    "页脚 /pricing 在原「设置」位置（学习组末项）",
    footerOrder.indexOf("/pricing") === footerOrder.indexOf("/certificate") - 1,
    footerOrder.join(" > "),
  );

  // 未登录访问核心页仍会被弹回（证明只放开了指定路径）
  await anonPage.goto(`${APP}/report`, { waitUntil: "networkidle" });
  check(
    "/report 未登录仍受保护",
    anonPage.url().includes("/auth"),
    `最终 URL=${anonPage.url()}`,
  );
  await anon.close();

  // --- 2) 登录态：核心页正常 ---
  const loginRes = await fetch(`${APP}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "test", password: "test1234" }),
  });
  if (!loginRes.ok) throw new Error(`登录失败 HTTP ${loginRes.status}`);
  const auth = await loginRes.json();
  const authed = await browser.newContext();
  await authed.addInitScript((a) => {
    localStorage.setItem("ai-teaching:authToken", a.token);
    localStorage.setItem("ai-teaching:studentId", a.studentId);
    localStorage.setItem("ai-teaching:currentUsername", a.username);
  }, auth);
  const authPage = await authed.newPage();
  for (const path of ["/", "/learn", "/report", "/certificate"]) {
    const r = await authPage.goto(`${APP}${path}`, {
      waitUntil: "domcontentloaded",
    });
    check(`登录后 ${path} 正常`, r?.status() === 200, `status=${r?.status()}`);
  }

  await authed.close();
} finally {
  await browser.close();
}

const failed = results.filter((r) => !r.ok);
console.log(
  `\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`,
);
process.exit(failed.length === 0 ? 0 : 1);
