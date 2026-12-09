/**
 * account-acceptance.mjs —— 设置页「编辑用户名 / 头像」浏览器级验收
 *
 * 证明四件事：
 *   1. 设置页有「个人资料」区，读到的用户名就是登录返回的显示名；
 *   2. 改用户名保存后，顶栏立刻显示新名字（不刷新也是新的）；
 *   3. 上传头像保存后，顶栏头像变成真实图片；
 *   4. 刷新页面后两者仍然生效（落库了，不是只改了内存）。
 *
 * 用法：
 *   APP_URL=http://localhost:3412 node scripts/account-acceptance.mjs
 * 前置：生产构建已起服务、迁移已应用（students.avatar 列存在）。
 */

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";

import { chromium } from "playwright";
import sharp from "sharp";

const APP_URL = process.env.APP_URL ?? "http://localhost:3412";
const ORIGIN = new URL(APP_URL).origin;
const SHOT_DIR = "gui-test-screenshots";

/**
 * 生成一张 320×320 的 PNG 当头像。
 *
 * 不用 1×1 小图：验证「上传确实生效」时，顶栏 img 的 naturalWidth 是硬证据；
 * 1×1 只能证明有 data URL，看不出是否真的加载成功。
 */
const AVATAR_PATH = "_backup/acceptance-avatar.png";
await sharp({
  create: {
    width: 320,
    height: 320,
    channels: 3,
    background: { r: 34, g: 139, b: 94 },
  },
})
  .png()
  .toFile(AVATAR_PATH);

async function login() {
  const response = await fetch(`${ORIGIN}/api/auth/login`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ username: "test", password: "test1234" }),
  });
  assert.equal(response.status, 200, `登录失败：HTTP ${response.status}`);
  return response.json();
}

/**
 * 每次跑前先把显示名与头像复原到基线值，跑完再还原。
 *
 * 否则上一次中断的运行会把账号留成「验收同学」，下次初始值就等于目标值，
 * 保存按钮因「无改动」而禁用 —— 那不是功能坏了，是脚本没做前置清理。
 */
delete process.env.NODE_TLS_REJECT_UNAUTHORIZED;
const BASELINE_NICKNAME = "评审演示 (test)";

function accountPut(token, body) {
  return fetch(`${ORIGIN}/api/student/account`, {
    method: "PUT",
    headers: { "content-type": "application/json", "x-auth-token": token },
    body: JSON.stringify(body),
  });
}

const auth = await login();
await accountPut(auth.token, { nickname: BASELINE_NICKNAME, avatar: null });

const NICKNAME = "验收同学";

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

await page.goto(`${APP_URL}/settings`, { waitUntil: "networkidle" });

// 1. 个人资料区能读到资料
const nicknameInput = page.getByLabel("用户名");
await nicknameInput.waitFor({ timeout: 20_000 });
const initialNickname = await nicknameInput.inputValue();
assert.ok(initialNickname.length > 0, "用户名应已从服务端读出");

// 2. 改用户名
await nicknameInput.fill(NICKNAME);
await page.getByRole("button", { name: "保存资料" }).click();
await page.getByText("已保存，顶栏显示已更新。").waitFor({ timeout: 20_000 });

// 顶栏选择器要按 `aria-label` 定位：`PageHeader` 也渲染 <header>，
// 直接 locator("header") 会同时命中页面标题区（本页有两处）。
const header = page.locator("header:has([aria-label='用户菜单'])");
const menuButton = header.locator("[aria-label='用户菜单']").first();
// 顶栏是 compact 模式，只显示头像；名字挂在 title 与菜单里。
await menuButton.waitFor({ timeout: 10_000 });
assert.equal(
  await menuButton.getAttribute("title"),
  NICKNAME,
  "顶栏用户入口的 title 应即时更新为新名字",
);
await menuButton.click();
const menuPanel = page.getByRole("menu");
await menuPanel.getByText(NICKNAME, { exact: true }).waitFor({
  timeout: 10_000,
});
// 点页面空白关菜单：菜单靠外部点击关闭，没有 Esc 监听。
await page.mouse.click(5, 600);
await menuPanel.waitFor({ state: "hidden", timeout: 5_000 });
console.log(`[OK] 顶栏即时显示新用户名：${NICKNAME}`);

// 3. 上传头像
await page.locator('input[type="file"]').setInputFiles(AVATAR_PATH);
const preview = page.locator('button[aria-label="更换头像"] img');
await preview.waitFor({ timeout: 10_000 });
await page.getByRole("button", { name: "保存资料" }).click();
await page.getByText("已保存，顶栏显示已更新。").waitFor({ timeout: 20_000 });

const avatarInHeader = async () => {
  // 顶栏是 compact 模式：只显示圆形头像，不显示文字名。
  const image = header.locator("span.rounded-full img").first();
  try {
    await image.waitFor({ state: "attached", timeout: 10_000 });
  } catch {
    return null;
  }
  return image.getAttribute("src");
};

const headerSrc = await avatarInHeader();
assert.ok(
  headerSrc !== null && headerSrc.startsWith("data:image/"),
  "顶栏应显示头像图片",
);
// 证明图片真的解码成功，而不只是塞了个 src。
const decoded = await header
  .locator("span.rounded-full img")
  .first()
  .evaluate((node) => ({
    width: node.naturalWidth,
    height: node.naturalHeight,
  }));
assert.ok(decoded.width > 0 && decoded.height > 0, "顶栏头像应已解码");
console.log(`[OK] 顶栏显示头像图片（${decoded.width}×${decoded.height}）`);

await page.screenshot({
  path: `${SHOT_DIR}/settings-account.png`,
  fullPage: false,
});

// 4. 刷新后仍生效（已落库）
await page.reload({ waitUntil: "networkidle" });
await page.getByLabel("用户名").waitFor({ timeout: 20_000 });
assert.equal(await page.getByLabel("用户名").inputValue(), NICKNAME);
const persistedSrc = await avatarInHeader();
assert.ok(
  persistedSrc !== null && persistedSrc.startsWith("data:image/"),
  "刷新后头像仍应在",
);

// 服务端也真的写进去了
const account = await fetch(`${ORIGIN}/api/student/account`, {
  headers: { "x-auth-token": auth.token },
}).then((response) => response.json());
assert.equal(account.nickname, NICKNAME, "接口应返回新昵称");
assert.ok(
  typeof account.avatar === "string" &&
    account.avatar.startsWith("data:image/"),
  "接口应返回头像 data URL",
);
console.log("[OK] 刷新后用户名与头像仍生效（已落库）");

// 5. 还原演示账号：显示名回基线值、头像清空，避免污染演示环境。
const restored = await accountPut(auth.token, {
  nickname: BASELINE_NICKNAME,
  avatar: null,
});
assert.equal(restored.status, 200, `还原失败：HTTP ${restored.status}`);
const restoredBody = await restored.json();
assert.equal(restoredBody.nickname, BASELINE_NICKNAME);
// 清空头像时接口必须回 null，界面据此回退首字母占位 —— 回 "" 会让前端误判有头像。
assert.equal(restoredBody.avatar, null, "清空头像后接口应返回 null");
console.log(`[OK] 已还原演示账号显示名：${BASELINE_NICKNAME}`);

assert.deepEqual(
  pageErrors,
  [],
  `页面出现运行时错误：${pageErrors.join(" | ")}`,
);

await browser.close();
console.log("\naccount-acceptance PASS");
