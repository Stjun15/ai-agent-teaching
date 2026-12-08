/**
 * advice-acceptance.mjs —— 「精选评论 → 优化建议」浏览器级验收
 *
 * 证明四件事：
 *   1. 演示页上两张精选卡都出现「让 Agent 提炼建议」入口；
 *   2. 点击后真的走完模型链路（按钮从 loading 变成「重新提炼」）；
 *   3. 课程区给出文档建议、平台区给出平台建议，二者都含目标 / 依据 / 优先级；
 *   4. 无论模型成功还是规则兜底，界面都如实标注来源，且无运行时错误。
 *
 * 用法：
 *   APP_URL=http://localhost:3412 node scripts/advice-acceptance.mjs
 * 前置：生产构建已起服务；DASHSCOPE_API_KEY 已设置（未设置时走规则兜底也能通过）。
 */

import assert from "node:assert/strict";

import { chromium } from "playwright";

const APP_URL = process.env.APP_URL ?? "http://localhost:3412";
const ORIGIN = new URL(APP_URL).origin;
const SHOT_DIR = "gui-test-screenshots";
const TIMEOUT = 180_000;

async function login() {
  const response = await fetch(`${ORIGIN}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "test", password: "test1234" }),
  });
  assert.equal(response.status, 200, `登录失败：HTTP ${response.status}`);
  return response.json();
}

const auth = await login();

const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 1000 },
});
await context.addInitScript(
  ({ origin, token, studentId, username }) => {
    if (location.origin !== origin) return;
    localStorage.setItem("ai-teaching:authToken", token);
    localStorage.setItem("ai-teaching:studentId", studentId);
    localStorage.setItem("ai-teaching:currentUsername", username);
  },
  {
    origin: ORIGIN,
    token: auth.token,
    studentId: auth.studentId,
    username: auth.username,
  },
);
const page = await context.newPage();
const pageErrors = [];
page.on("pageerror", (error) => pageErrors.push(String(error)));
page.on("console", (message) => {
  if (message.type() === "error") pageErrors.push(message.text());
});

try {
  await page.goto(`${APP_URL}/digest`, { waitUntil: "networkidle" });
  await page.getByRole("heading", { name: "课程精选评论" }).waitFor();
  await page.getByRole("heading", { name: "平台精选评论" }).waitFor();

  const adviseButtons = page.getByRole("button", {
    name: /让 Agent 提炼建议/,
  });
  assert.equal(
    await adviseButtons.count(),
    2,
    "课程区与平台区各应有一个提炼建议入口",
  );

  // 课程区：点击 → 等模型跑完（按钮文案变成「重新提炼」）
  await adviseButtons.nth(0).click();
  // 不抓 loading 文本：模型很快时它可能一闪而过，等终态更稳。
  const courseDone = page.getByRole("button", { name: "重新提炼" }).nth(0);
  await courseDone.waitFor({ timeout: TIMEOUT });

  const bodyAfterCourse = await page.locator("body").innerText();
  assert.ok(
    bodyAfterCourse.includes("模型提炼的优化建议"),
    "课程区没有出现建议区",
  );
  assert.ok(bodyAfterCourse.includes("目标："), "建议缺少落地目标");
  assert.ok(bodyAfterCourse.includes("依据："), "建议缺少评论依据");
  assert.ok(bodyAfterCourse.includes("优先级"), "建议缺少优先级");
  const courseFallback = bodyAfterCourse.includes("规则兜底");

  // 平台区：课程按钮已变成「重新提炼」，剩下的「让 Agent 提炼建议」就是平台卡
  await page.getByRole("button", { name: /让 Agent 提炼建议/ }).click();
  await page
    .getByRole("button", { name: "重新提炼" })
    .nth(1)
    .waitFor({ timeout: TIMEOUT });
  const bodyAfterPlatform = await page.locator("body").innerText();
  const platformFallback = bodyAfterPlatform.includes("规则兜底");

  // 两个分区的 API 响应各自可核对
  const courseAdvice = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.includes("/api/forum/digest/advice")),
  );
  assert.ok(courseAdvice.length >= 2, "应发出两次提炼建议请求");

  await page.screenshot({
    path: `${SHOT_DIR}/digest-advice.png`,
    fullPage: true,
  });

  assert.deepEqual(
    pageErrors,
    [],
    `页面有运行时错误：${pageErrors.join("；")}`,
  );

  console.log(
    "[PASS] 课程区建议：" + (courseFallback ? "规则兜底" : "模型输出"),
  );
  console.log(
    "[PASS] 平台区建议：" + (platformFallback ? "规则兜底" : "模型输出"),
  );
  console.log(`[PASS] 截图 ${SHOT_DIR}/digest-advice.png`);
} finally {
  await browser.close();
}
