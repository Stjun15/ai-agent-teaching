/**
 * advice-acceptance.mjs —— 「精选评论 → 建议文档」浏览器级验收
 *
 * 证明五件事：
 *   1. 课程卡出现「生成教学文档优化建议」、平台卡出现「生成平台修改建议文档」入口；
 *   2. 点击后真的走完模型链路并**直接触发浏览器下载**（不经页面展示正文）；
 *   3. 课程区下载《教学文档优化建议-YYYY-MM-DD.md》、平台区下载
 *      《平台修改建议文档-YYYY-MM-DD.md》，文件内容含背景 / 建议清单 / 材料来源；
 *   4. 无论模型成功还是规则兜底，界面都如实标注来源，且无运行时错误；
 *   5. 页面正文里不出现文档内容（背景 / 建议清单 / 材料来源都不上屏）。
 *
 * 用法：
 *   APP_URL=http://localhost:3412 node scripts/advice-acceptance.mjs
 * 前置：生产构建已起服务；DASHSCOPE_API_KEY 已设置（未设置时走规则兜底也能通过）。
 */

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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
  acceptDownloads: true,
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

  const courseButton = page.getByRole("button", {
    name: "生成教学文档优化建议",
  });
  const platformButton = page.getByRole("button", {
    name: "生成平台修改建议文档",
  });
  assert.equal(
    await courseButton.count(),
    1,
    "课程区应有「生成教学文档优化建议」入口",
  );
  assert.equal(
    await platformButton.count(),
    1,
    "平台区应有「生成平台修改建议文档」入口",
  );

  // 课程区：点击 → 模型跑完 → 直接触发下载
  const [courseDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: TIMEOUT }),
    courseButton.click(),
  ]);
  await page
    .getByRole("button", { name: "重新生成" })
    .nth(0)
    .waitFor({ timeout: TIMEOUT });

  const courseFile = courseDownload.suggestedFilename();
  assert.match(
    courseFile,
    /^教学文档优化建议-\d{4}-\d{2}-\d{2}\.md$/,
    `课程文档文件名不对：${courseFile}`,
  );
  const courseText = readFileSync(await courseDownload.path(), "utf8");
  assert.ok(
    courseText.startsWith("# 教学文档优化建议\n"),
    "课程文档没有以《教学文档优化建议》标题开头",
  );
  assert.ok(courseText.includes("## 背景"), "课程文档缺少背景");
  assert.ok(courseText.includes("## 建议清单"), "课程文档缺少建议清单");
  assert.ok(courseText.includes("- 优先级："), "课程文档缺少优先级");
  assert.ok(courseText.includes("- 目标："), "课程文档缺少落地目标");
  assert.ok(courseText.includes("- 依据："), "课程文档缺少评论依据");
  assert.ok(courseText.includes("## 材料来源"), "课程文档缺少材料来源");

  const bodyAfterCourse = await page.locator("body").innerText();
  assert.ok(
    bodyAfterCourse.includes("已生成并触发下载"),
    "课程区没有出现下载回执",
  );
  assert.ok(
    bodyAfterCourse.includes(courseFile),
    "下载回执里没有出现课程文档文件名",
  );
  // 文档正文不应出现在页面上
  assert.ok(
    !bodyAfterCourse.includes("建议清单"),
    "文档正文不应在页面内展示（出现了「建议清单」）",
  );
  assert.ok(
    !bodyAfterCourse.includes("材料来源"),
    "文档正文不应在页面内展示（出现了「材料来源」）",
  );
  const courseFallback = bodyAfterCourse.includes("规则兜底");

  // 平台区：点击 → 模型跑完 → 直接触发下载
  const [platformDownload] = await Promise.all([
    page.waitForEvent("download", { timeout: TIMEOUT }),
    platformButton.click(),
  ]);
  await page
    .getByRole("button", { name: "重新生成" })
    .nth(1)
    .waitFor({ timeout: TIMEOUT });
  const platformFile = platformDownload.suggestedFilename();
  assert.match(
    platformFile,
    /^平台修改建议文档-\d{4}-\d{2}-\d{2}\.md$/,
    `平台文档文件名不对：${platformFile}`,
  );
  const platformText = readFileSync(await platformDownload.path(), "utf8");
  assert.ok(
    platformText.startsWith("# 平台修改建议文档\n"),
    "平台文档没有以《平台修改建议文档》标题开头",
  );
  assert.ok(platformText.includes("## 建议清单"), "平台文档缺少建议清单");
  assert.ok(platformText.includes("## 材料来源"), "平台文档缺少材料来源");

  const bodyAfterPlatform = await page.locator("body").innerText();
  assert.ok(
    bodyAfterPlatform.includes(platformFile),
    "下载回执里没有出现平台文档文件名",
  );
  const platformFallback = bodyAfterPlatform.includes("规则兜底");

  // 两个分区的 API 响应各自可核对
  const courseAdvice = await page.evaluate(() =>
    performance
      .getEntriesByType("resource")
      .map((entry) => entry.name)
      .filter((name) => name.includes("/api/forum/digest/advice")),
  );
  assert.ok(courseAdvice.length >= 2, "应发出两次生成建议文档请求");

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
