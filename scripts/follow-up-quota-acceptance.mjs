/**
 * 免费档每讲 5 次 AI 追问额度的浏览器 + API 验收。
 *
 * 前置：
 * 1. 本地服务已起；
 * 2. 生成一枚企业码传入 ACTIVATION_CODE（仅用于验证付费档不限次）。
 *
 * 用法：
 *   ACTIVATION_CODE="AIT-ENT-..." APP_URL=http://localhost:3000 \
 *     node scripts/follow-up-quota-acceptance.mjs
 *
 * 脚本会把 QUOTA_USER（默认 tmp4）重置回个人档并清空 ts-basics 的计数，
 * 然后直接把计数写到 5，验证第 6 次请求在调用模型之前就被拒绝；
 * 不真的发 5 次模型请求，避免验收烧 token。
 */
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright";

const APP = process.env.APP_URL ?? "http://localhost:3000";
const USERNAME = process.env.QUOTA_USER ?? "tmp4";
const PASSWORD = "tmp1234";
const MODULE_ID = "ts-basics";
const CODE = process.env.ACTIVATION_CODE ?? "";
if (!CODE.toUpperCase().startsWith("AIT-ENT-")) {
  console.error("缺少 ACTIVATION_CODE：请传入一枚 AIT-ENT-... 企业码。");
  process.exit(1);
}

const results = [];
const check = (name, ok, detail = "") => {
  results.push({ name, ok });
  console.log(
    `${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`,
  );
};

const db = new DatabaseSync("dev.db");
db.prepare(
  "UPDATE students SET plan = 'personal', activated_plan = NULL WHERE username = ?",
).run(USERNAME);
db.prepare(
  `DELETE FROM chat_usage
   WHERE module_id = ? AND student_id = (SELECT id FROM students WHERE username = ?)`,
).run(MODULE_ID, USERNAME);

const login = await fetch(`${APP}/api/auth/login`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ username: USERNAME, password: PASSWORD }),
});
if (!login.ok) throw new Error(`登录失败 HTTP ${login.status}`);
const auth = await login.json();
const headers = {
  "content-type": "application/json",
  "x-auth-token": auth.token,
};

const usageUrl = `${APP}/api/student/chat-usage?moduleId=${MODULE_ID}`;
const getUsage = async () => await (await fetch(usageUrl, { headers })).json();

const initial = await getUsage();
check(
  "个人档每讲额度为 5 次且从 0 开始",
  initial.limit === 5 && initial.used === 0 && initial.remaining === 5,
  JSON.stringify(initial),
);

// 直接把计数写到上限，避免真的跑 5 次模型。
db.prepare(
  `INSERT INTO chat_usage (student_id, module_id, used_count, updated_at)
   SELECT id, ?, 5, ? FROM students WHERE username = ?
   ON CONFLICT(student_id, module_id) DO UPDATE SET
     used_count = 5, updated_at = excluded.updated_at`,
).run(MODULE_ID, new Date().toISOString(), USERNAME);

const blocked = await fetch(`${APP}/api/chat`, {
  method: "POST",
  headers,
  body: JSON.stringify({ content: "第六次追问", moduleId: MODULE_ID }),
});
const blockedBody = await blocked.text();
check(
  "第 6 次追问被后端拒绝且不调用模型",
  blocked.status === 403 && blockedBody.includes("最多追问 5 次"),
  `${blocked.status} ${blockedBody}`,
);
check("超额请求不再增加计数", (await getUsage()).used === 5);

const browser = await chromium.launch({ headless: true });
try {
  const context = await browser.newContext();
  await context.addInitScript((a) => {
    localStorage.setItem("ai-teaching:authToken", a.token);
    localStorage.setItem("ai-teaching:studentId", a.studentId);
    localStorage.setItem("ai-teaching:currentUsername", a.username);
  }, auth);
  const page = await context.newPage();
  await page.goto(`${APP}/learn/${MODULE_ID}`, { waitUntil: "networkidle" });
  const quota = page.locator('[data-follow-up-quota][data-remaining="0"]');
  await quota.waitFor({ timeout: 15000 });
  check(
    "额度用尽时输入框下方给出明确提示",
    (await quota.innerText()).includes("已用完"),
    await quota.innerText(),
  );
  check(
    "提示里有获取激活码入口",
    (await quota.locator('a[href="/pricing#activation"]').count()) > 0,
  );
  check(
    "额度用尽时发送按钮禁用",
    await page.getByRole("button", { name: "发送" }).first().isDisabled(),
  );
  await context.close();
} finally {
  await browser.close();
}

const redeemed = await fetch(`${APP}/api/activation/redeem`, {
  method: "POST",
  headers,
  body: JSON.stringify({ code: CODE }),
});
check("企业码兑换成功", redeemed.status === 200, `status=${redeemed.status}`);
const paidUsage = await getUsage();
check(
  "付费档不限次且不再显示剩余额度",
  paidUsage.limit === null &&
    paidUsage.remaining === null &&
    paidUsage.used === 0,
  JSON.stringify(paidUsage),
);

db.close();
const failed = results.filter((item) => !item.ok);
console.log(
  `\n合计 ${results.length} 项，通过 ${results.length - failed.length}，失败 ${failed.length}`,
);
process.exit(failed.length === 0 ? 0 : 1);
