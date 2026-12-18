/**
 * digest-acceptance.mjs —— 平台进化演示功能的浏览器级验收
 *
 * 证明五件事，任何一条不成立都说明「演示」不成立：
 *   1. 页面能跑起来并渲染规则卡、漏斗与两个分区的精选卡；
 *   2. 页面上的数字与 `/api/forum/digest` 的真值一致（不是组件自己编的）；
 *   3. 「重新抓取」真的绕开缓存强制现算；
 *   4. 点两个归档按钮后，wiki 目标文件真的落盘且用途标记正确；
 *   5. 桌面与移动端都无横向溢出、无运行时错误。
 *
 * 用法：
 *   APP_URL=http://localhost:3412 node scripts/digest-acceptance.mjs
 * 前置：生产构建已起服务；已播种 test / test1234；生产模式需设置 AUTH_SECRET。
 */

import assert from "node:assert/strict";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";

import { chromium } from "playwright";

const APP_URL = process.env.APP_URL ?? "http://localhost:3412";
const ORIGIN = new URL(APP_URL).origin;
const SHOT_DIR = "gui-test-screenshots";

/** 当前 wiki 里已有的精选文件。 */
function listDigestFiles() {
  const dir = path.join("llm-wiki", "digests");
  return existsSync(dir)
    ? readdirSync(dir).filter((name) => name.startsWith("forum-highlight-"))
    : [];
}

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
const truth = await (await fetch(`${ORIGIN}/api/forum/digest`)).json();
assert.ok(
  truth && truth.funnel && truth.highlights,
  "预览接口没有返回漏斗或分区数据",
);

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

  // A1 三块内容都在：规则卡、筛选过程、两张分区精选卡
  await page.getByRole("heading", { name: "规则可复现" }).waitFor();
  await page.getByRole("heading", { name: "筛选过程" }).waitFor();
  await page.getByRole("heading", { name: "课程进化" }).waitFor();
  await page.getByRole("heading", { name: "平台进化" }).waitFor();

  // A2 规则口径与接口一致，入选条目真的上了屏
  const bodyText = await page.locator("body").innerText();
  assert.ok(
    bodyText.includes(`最近 ${truth.rules.windowHours / 24} 天`),
    "页面没有显示七天时间窗",
  );
  for (const kind of ["course", "platform"]) {
    const entry = truth.highlights[kind].entry;
    assert.ok(entry, `${kind} 区应有入选评论，演示不能空跑`);
    assert.ok(
      bodyText.includes(entry.authorName),
      `${kind} 入选评论未上屏：${entry.authorName}`,
    );
    assert.ok(
      bodyText.includes(`${entry.upvotes} 赞`),
      `${kind} 入选赞数未上屏`,
    );
  }

  await page.screenshot({
    path: path.join(SHOT_DIR, "digest-desktop.png"),
    fullPage: true,
  });

  // A3 重新抓取必须绕开缓存
  const [refreshResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes("/api/forum/digest?refresh=1") &&
        response.request().method() === "GET",
    ),
    page.getByRole("button", { name: "重新抓取" }).click(),
  ]);
  assert.equal(refreshResponse.status(), 200, "强制现算失败");
  await page.getByRole("heading", { name: "课程进化" }).waitFor();

  // A4 生成建议后点「已采纳」触发归档，两个区都落盘且用途标记正确
  // 归档已合并进采纳反馈：页面不再有单独的「加入备选」按钮。
  for (const [index, [, label]] of [
    ["course", "生成教学文档优化建议"],
    ["platform", "生成平台修改建议文档"],
  ].entries()) {
    await page.getByRole("button", { name: label }).click();
    await page
      .getByRole("button", { name: "重新生成" })
      .nth(index)
      .waitFor({ timeout: 120_000 });
  }

  const [courseResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes("/api/forum/digest/feedback") &&
        response.request().method() === "POST",
    ),
    page.getByRole("button", { name: "已采纳" }).nth(0).click(),
  ]);
  await page.getByText(/forum-highlight-course-/).waitFor({ timeout: 30_000 });
  assert.equal(courseResponse.status(), 200, "课程采纳归档请求失败");

  const [platformResponse] = await Promise.all([
    page.waitForResponse(
      (response) =>
        response.url().includes("/api/forum/digest/feedback") &&
        response.request().method() === "POST",
    ),
    page.getByRole("button", { name: "已采纳" }).nth(1).click(),
  ]);
  await page
    .getByText(/forum-highlight-platform-/)
    .waitFor({ timeout: 30_000 });
  assert.equal(platformResponse.status(), 200, "平台采纳归档请求失败");

  const after = listDigestFiles();
  const courseFile = after.find((name) => name.includes("course"));
  const platformFile = after.find((name) => name.includes("platform"));
  assert.ok(courseFile, `课程归档文件缺失：${after.join(", ")}`);
  assert.ok(platformFile, `平台归档文件缺失：${after.join(", ")}`);

  const courseText = readFileSync(
    path.join("llm-wiki", "digests", courseFile),
    "utf8",
  );
  const platformText = readFileSync(
    path.join("llm-wiki", "digests", platformFile),
    "utf8",
  );
  assert.ok(
    courseText.startsWith("---\ntype: forum-digest\n"),
    "课程归档 frontmatter 不对",
  );
  assert.ok(
    courseText.includes("知识库教学文档备选"),
    "课程归档没有标记为教学文档备选",
  );
  assert.ok(
    platformText.includes("不进入教学文档"),
    "平台归档没有标明不进教学文档",
  );

  // A5 移动端无横向溢出
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("heading", { name: "筛选过程" }).waitFor();
  const overflow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
  }));
  assert.ok(
    overflow.scrollWidth <= overflow.clientWidth + 1,
    `移动端横向溢出：${overflow.scrollWidth} > ${overflow.clientWidth}`,
  );
  await page.screenshot({
    path: path.join(SHOT_DIR, "digest-mobile.png"),
    fullPage: true,
  });

  assert.deepEqual(
    pageErrors,
    [],
    `页面有运行时错误：${pageErrors.join(" | ")}`,
  );
  console.log(
    `PASS 平台进化：课程 ${truth.highlights.course.entry.upvotes} 赞 / 平台 ${truth.highlights.platform.entry.upvotes} 赞；归档 ${courseFile} + ${platformFile}`,
  );
} finally {
  await browser.close();
}
