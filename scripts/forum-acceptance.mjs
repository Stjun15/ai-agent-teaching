/**
 * forum-acceptance.mjs —— 论坛的浏览器级验收
 *
 * 为什么必须有这一层
 * ------------------
 * curl / 单测只能证明接口和 SQL 对了，证明不了按钮顺序、三个分区的切换、
 * 图片上传后的回显、赞同切换和刷新后仍在。这个脚本在真 Edge 里走一遍完整
 * 学生动线：导航位置 → 问题流 → 详情 → 赞同 → 提问(带图) → 回答 → 刷新仍在。
 *
 * 用法：
 *   APP_URL=http://localhost:3412 node scripts/forum-acceptance.mjs
 * 需要先起生产构建的服务，并播种评审账号（test / test1234）。
 */

import assert from "node:assert/strict";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";

const APP_URL = process.env.APP_URL ?? "http://localhost:3412";
const ORIGIN = new URL(APP_URL).origin;
const SHOT_DIR = "gui-test-screenshots";
const TITLE = `【验收】论坛闭环测试 ${Date.now()}`;
const ANSWER = "这是一条用于验证回答真实落库的验收回答，刷新页面后仍应可见。";

// 1x1 透明 PNG：足够触发 magic bytes 校验与真实的 BLOB 读写。
const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

async function login() {
  const response = await fetch(`${ORIGIN}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "test", password: "test1234" }),
  });
  assert.equal(response.status, 200, `登录失败：HTTP ${response.status}`);
  return response.json();
}

function cleanup() {
  const db = new DatabaseSync("dev.db");
  db.prepare(
    "DELETE FROM forum_images WHERE question_id IN (SELECT id FROM forum_questions WHERE title = ?)",
  ).run(TITLE);
  db.prepare("DELETE FROM forum_questions WHERE title = ?").run(TITLE);
  db.close();
}

const auth = await login();
const browser = await chromium.launch({ channel: "msedge", headless: true });
const context = await browser.newContext({
  viewport: { width: 1440, height: 900 },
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
  await page.goto(APP_URL, { waitUntil: "networkidle" });

  // A1 顶栏顺序：学习中心 → 论坛 → 学习报告
  const nav = page.getByRole("navigation", { name: "主导航" });
  const labels = (await nav.locator("a").allTextContents()).map((text) =>
    text.trim(),
  );
  const learnAt = labels.indexOf("学习中心");
  const forumAt = labels.indexOf("论坛");
  const reportAt = labels.indexOf("学习报告");
  assert.ok(
    learnAt >= 0 && forumAt === learnAt + 1 && reportAt === forumAt + 1,
    `导航顺序不对：${labels.join(" / ")}`,
  );

  // A2 论坛首页：三个分区 Tab，默认课程讨论区里有真实讨论流与示例标记
  await nav.getByRole("link", { name: "论坛" }).click();
  await page.waitForURL("**/forum");
  await page.locator("article").first().waitFor();
  const tabs = page.getByRole("tab", { name: /讨论区|闲聊区/ });
  assert.equal(await tabs.count(), 3, "论坛页缺少课程/平台/闲聊三个分区 Tab");
  const seeded = await page
    .locator("article")
    .filter({ hasText: "示例" })
    .count();
  assert.ok(seeded > 0, "示例讨论没有出现在列表里");

  // A3 分区筛选互斥：平台讨论区不出现课程专属帖，课程讨论区按讲分组
  await page.getByRole("tab", { name: "平台讨论区" }).click();
  await page.waitForURL("**/forum?area=platform");
  await page.locator("article").first().waitFor();
  assert.equal(
    await page.getByRole("link", { name: /进入本节讨论区/ }).count(),
    0,
    "平台讨论区里混进了课程专属帖",
  );
  await page.screenshot({
    path: path.join(SHOT_DIR, "forum-areas-platform.png"),
    fullPage: true,
  });

  await page.getByRole("tab", { name: "闲聊区" }).click();
  await page.waitForURL("**/forum?area=chat");
  await page.locator("article").first().waitFor();
  await page.screenshot({
    path: path.join(SHOT_DIR, "forum-areas-chat.png"),
    fullPage: true,
  });

  await page.getByRole("tab", { name: "课程讨论区" }).click();
  await page.waitForURL("**/forum?area=course");
  await page.getByRole("heading", { name: "LLM API 入门" }).waitFor();
  const courseGroups = await page
    .locator("section")
    .filter({ has: page.getByRole("link", { name: /进入本节讨论区/ }) })
    .count();
  assert.ok(courseGroups >= 10, `课程讨论按讲分组不足：${courseGroups}`);
  await page.screenshot({
    path: path.join(SHOT_DIR, "forum-areas-course.png"),
    fullPage: true,
  });

  // A4 详情与赞同切换（选有回答的种子问题）
  await page.getByRole("link", { name: /提示词写得很详细/ }).click();
  await page.waitForURL(/\/forum\/.+/);
  await page.getByRole("heading", { name: "个回答" }).waitFor();
  const vote = page.getByRole("button", { name: /赞同/ }).first();
  const before = Number((await vote.innerText()).match(/(\d+)/)?.[1] ?? "-1");
  await vote.click();
  await page.waitForFunction(
    ([oldCount]) => {
      const button = document.querySelector('button[aria-pressed="true"]');
      return button && button.textContent.includes(String(oldCount + 1));
    },
    [before],
  );
  await vote.click();
  await page.waitForFunction(() => {
    const button = document.querySelector('button[aria-pressed="false"]');
    return button !== null;
  });

  // A5 提问（带图）→ 列表可见 → 图片经 API 可读
  await page.getByRole("link", { name: "返回论坛" }).click();
  await page.waitForURL("**/forum?area=course");
  // 提问放到平台讨论区：它不要求选讲次，顺便验证分区字段随提问落库。
  await page.getByRole("tab", { name: "平台讨论区" }).click();
  await page.waitForURL("**/forum?area=platform");
  await page.getByRole("button", { name: "提问", exact: true }).click();
  await page.locator("#forum-title").fill(TITLE);
  await page
    .locator("#forum-body")
    .fill(
      "这条提问由浏览器验收脚本创建，附一张截图验证图片随问题真实落库并在列表出现。",
    );
  await page.locator("#forum-tags").fill("验收 论坛");
  await page.locator('input[type="file"]').setInputFiles({
    name: "proof.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await page.getByText("1 / 3 张").waitFor();
  await page.getByRole("button", { name: "发布提问" }).click();
  await page.getByRole("link", { name: TITLE }).waitFor();
  await page.getByText("1 图").first().waitFor();

  // A6 回答 → 刷新后仍在（证明落库而不是前端乐观更新）
  await page.getByRole("link", { name: TITLE }).click();
  const answerQuestionId = new URL(page.url()).pathname.split("/").pop();
  const questionImage = page.getByRole("link", { name: "查看图片 1 原图" });
  await questionImage.waitFor();
  const imageResponse = await fetch(
    `${ORIGIN}/api/forum/images/${await questionImage.getAttribute("href").then((href) => href.split("/").pop())}`,
  );
  assert.equal(imageResponse.status, 200, "已绑定图片读不到");
  assert.match(imageResponse.headers.get("content-type") ?? "", /image\/png/);
  assert.equal(
    Buffer.from(await imageResponse.arrayBuffer()).length,
    PNG.length,
  );

  await page.getByRole("textbox", { name: "回答内容" }).fill(ANSWER);
  await page.getByRole("button", { name: "发布回答" }).click();
  await page.getByText(ANSWER).first().waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByText(ANSWER).first().waitFor();

  // A7 回答限 1~300 字：前端 maxLength + 服务端 Zod 双边都要挡住 301 字
  assert.equal(
    await page
      .getByRole("textbox", { name: "回答内容" })
      .getAttribute("maxLength"),
    "300",
    "回答框没有 300 字上限",
  );
  await page.getByText("1~300 字").waitFor();
  const tooLong = await fetch(
    `${ORIGIN}/api/forum/${answerQuestionId}/answers`,
    {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-auth-token": auth.token,
      },
      body: JSON.stringify({ body: "一".repeat(301) }),
    },
  );
  assert.equal(tooLong.status, 400, "301 字的回答被服务端放行了");

  // A8 未绑定图片读不到；SVG 伪装成 PNG 上传被 magic bytes 拦下
  const notBound = await fetch(
    `${ORIGIN}/api/forum/images/00000000-0000-4000-8000-000000000000`,
  );
  assert.equal(notBound.status, 404, "未绑定图片被读到了");
  const fakeForm = new FormData();
  fakeForm.set(
    "file",
    new Blob(["<svg onload=alert(1)>"], { type: "image/png" }),
    "fake.png",
  );
  const fakeUpload = await fetch(`${ORIGIN}/api/forum/images`, {
    method: "POST",
    headers: { "x-auth-token": auth.token },
    body: fakeForm,
  });
  assert.equal(fakeUpload.status, 400, "伪装的 SVG 被上传接口放行了");

  // A9 讲页入口 → 该讲讨论区：专属帖置顶，标题从 wiki 现读的讲名拼出
  await page.goto(`${APP_URL}/learn/llm-api`, { waitUntil: "networkidle" });
  await page.getByRole("link", { name: "本节论坛" }).click();
  await page.waitForURL(/\/forum\?module=llm-api/);
  await page.locator("article").first().waitFor();
  const firstTitle = await page
    .locator("article")
    .first()
    .locator("a")
    .first()
    .innerText();
  assert.match(
    firstTitle,
    /LLM API 入门 · 本节讨论/,
    `专属帖没有置顶或讲名不对：${firstTitle}`,
  );
  await page.locator("article").first().getByRole("link").first().click();
  await page.getByRole("link", { name: "返回本节讨论区" }).waitFor();

  // A10 页面无未捕获异常
  assert.deepEqual(pageErrors, [], `页面出现异常：${pageErrors.join(" | ")}`);
  console.log(
    "PASS 论坛浏览器验收：导航顺序 / 三个分区 Tab / 分区互斥 / 按讲分组 / 详情 / 赞同 / 带图提问 / 图片读取 / 回答 / 刷新持久化 / 300 字上限 / 讲页入口",
  );
} finally {
  await browser.close();
  cleanup();
}
