/**
 * 定价页（/pricing）浏览器级验收。
 *
 * 验证：
 *   1. 未登录访问 /pricing 不被弹回 /auth（两处登录门同步放行）；
 *   2. 三档给出成本加成建议价并标注性质；功能对比按代码现状标注；真实成本段列出实测 tokens、成本构成与官方单价换算；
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
  for (const title of ["个人训练营", "机构合作班", "企业内训 / 能力评估"]) {
    check(`档位标题「${title}」`, body.includes(title));
  }
  check("明示建议价非已实现收入", body.includes("不是已实现的收入"));
  check("未实现能力标「规划中」", body.includes("规划中"));
  // 三档给出具体建议价，且每档都标注「建议价」性质（成本加成测算）。
  const planPrices = await anonPage
    .locator('section[aria-label="合作方式"] .text-2xl')
    .allInnerTexts();
  const planUnits = await anonPage
    .locator('section[aria-label="合作方式"] .text-xs')
    .allInnerTexts();
  check(
    "三档给出具体建议价",
    planPrices.length === 3 &&
      planPrices[0].includes("¥199") &&
      planPrices[1].includes("¥2,999") &&
      planPrices[2].includes("按项目报价"),
    planPrices.join(" | "),
  );
  check(
    "三档均标注建议价",
    planUnits.length === 3 && planUnits.every((u) => u.includes("建议价")),
    planUnits.join(" | "),
  );

  // 功能对比：三项维度 + 真实能力标注（模型可配 / 图片上传 / 报告解锁）。
  const featureSection = await anonPage
    .locator('section[aria-label="功能对比"]')
    .innerText();
  for (const feature of ["模型档位", "上传图片点评", "学习报告解锁"]) {
    check(`功能项「${feature}」`, featureSection.includes(feature));
  }
  for (const detail of [
    "环境变量选高 / 低级模型",
    "单张 ≤2MB",
    "按账号档位决定报告开放范围",
    "不随账号档位变化",
  ]) {
    check(`功能口径「${detail}」`, featureSection.includes(detail));
  }
  check(
    "三档功能对比列齐全",
    ["个人训练营", "机构合作班", "企业内训 / 能力评估"].every((c) =>
      featureSection.includes(c),
    ),
  );

  // 真实成本段：数字来自项目自身实测 + 百练官方单价（2026-12-15）。
  const costSection = await anonPage
    .locator('section[aria-label="真实成本"]')
    .innerText();
  for (const token of ["2459", "5118", "3454", "6349", "2957", "5734"]) {
    check(`实测 token ${token} 在页面`, costSection.includes(token));
  }
  for (const price of ["¥0.052", "¥0.026", "¥0.62", "¥0.31"]) {
    check(`实测成本 ${price} 在页面`, costSection.includes(price));
  }
  check("成本段标注非整期总成本", costSection.includes("不是一期班的总成本"));
  // 详细成本构成：一次性缓存、每人边际成本、未量化项如实说明。
  for (const item of [
    "成本构成",
    "一次性生成、全员复用",
    "约 ¥0.33 / 人",
    "没有公开账单",
    "按成本加成给的建议价",
  ]) {
    check(`成本构成项「${item}」`, costSection.includes(item));
  }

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
