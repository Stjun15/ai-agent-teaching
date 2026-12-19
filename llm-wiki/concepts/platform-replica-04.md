---
type: concept
last_updated: 2026-12-19
id: platform-replica-04
name: 复刻龙骨：页面连线
prerequisites: [platform-replica-03]
difficulty: 3
estimated_time: 50min
tags: [replica, retired-teaching]
---

### 龙骨：页面连线

#### 这一节的目标

把前三斧的功能连成一条完整的用户路径：学生打开网站 → 看到模块列表 → 进入某个模块学习 → 查看学习报告 → 看三档合作方式与定价。

这一节做完，你的产出就是一个在 `localhost:3000` 跑通的**本地服务**——不用部署上线，不买服务器、不配域名、不接在线支付。

#### 前置知识速查

| 概念                   | 解释                                                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| **Next.js App Router** | 基于文件夹的路由系统。`src/app/page.tsx` → `/`，`src/app/learn/page.tsx` → `/learn`，`src/app/learn/[id]/page.tsx` → `/learn/llm-api` 等。 |
| **`[id]` 动态路由**    | 方括号表示「这段路径是变量」。`src/app/learn/[id]/page.tsx` 匹配 `/learn/llm-api`、`/learn/system-prompt` 等所有 `/learn/xxx` 路径。       |
| **`layout.tsx`**       | Next.js 的布局文件。包裹在页面外层的固定结构（导航栏、侧边栏），页面切换时布局不重新渲染。                                                 |
| **`<Link>`**           | Next.js 提供的导航组件。用它代替 `<a>` 标签，页面切换更快（不需要整页刷新）。                                                              |

#### 页面地图

每连一段跑通一段。不攒到最后。

```
首页     → /               模块列表 + 进入学习
学习中心  → /learn          按拓扑顺序排列的模块卡片
工作区    → /learn/[id]     概念讲解 + AI 对话
学习报告  → /report         掌握度 + 错题本
定价      → /pricing        三档合作方式 + 功能对比
```

#### 第一步：首页 `/`

修改 `src/app/page.tsx`（第一斧已经放了一个聊天组件在这里——现在把它扩展为导航入口）：

```typescript
import Link from "next/link";

export default function Home() {
  return (
    <main className="flex min-h-screen flex-col items-center justify-center gap-8 p-8">
      <h1 className="text-3xl font-bold">AI 教学平台</h1>
      <p className="max-w-md text-center text-gray-500">
        从零学 AI，每学一个概念就做一个零件，最后拼出一台自己的 AI 教学平台。
      </p>
      <div className="flex gap-4">
        <Link
          href="/learn"
          className="rounded-lg bg-blue-500 px-6 py-3 text-white hover:bg-blue-600"
        >
          开始学习
        </Link>
        <Link
          href="/report"
          className="rounded-lg border px-6 py-3 hover:bg-gray-50"
        >
          查看报告
        </Link>
      </div>
    </main>
  );
}
```

---

#### 第二步：学习中心 `/learn`

新建 `src/app/learn/page.tsx`：

```typescript
import Link from "next/link";

// 模块列表——后续可以从文件系统动态读取
const MODULES = [
  { id: "ts-basics", name: "TypeScript 基础", desc: "给 JS 装上类型安全带" },
  { id: "vibe-coding", name: "有纪律的 Vibe Coding", desc: "跟 AI 结对编程的正确姿势" },
  { id: "llm-api", name: "LLM API 入门", desc: "第一次调通大模型" },
  { id: "system-prompt", name: "System Prompt", desc: "让模型按角色说话" },
  { id: "agent-loop", name: "Agent Loop", desc: "模型不止说一句" },
  { id: "tool-calling", name: "Tool Calling", desc: "给模型装上手" },
  { id: "rag", name: "RAG 检索增强", desc: "让模型读教材" },
  { id: "llm-wiki", name: "LLM Wiki", desc: "结构化你的教材库" },
  { id: "multi-agent", name: "多 Agent 协作", desc: "让多个 Agent 分工干活" },
  { id: "mcp", name: "MCP 工具集成", desc: "给 Agent 接上外部工具" },
  { id: "ai-safety", name: "AI 安全", desc: "可控的 AI" },
];

export default function LearnPage() {
  return (
    <main className="mx-auto max-w-3xl p-8">
      <h1 className="mb-2 text-2xl font-bold">学习中心</h1>
      <p className="mb-8 text-gray-500">按顺序学——每一讲都是下一讲的前置</p>

      <div className="space-y-3">
        {MODULES.map((mod, i) => (
          <Link
            key={mod.id}
            href={`/learn/${mod.id}`}
            className="flex items-center gap-4 rounded-lg border p-4 hover:bg-gray-50"
          >
            <span className="flex h-8 w-8 items-center justify-center rounded-full bg-blue-100 text-sm font-medium text-blue-700">
              {i + 1}
            </span>
            <div>
              <h2 className="font-medium">{mod.name}</h2>
              <p className="text-sm text-gray-500">{mod.desc}</p>
            </div>
          </Link>
        ))}
      </div>
    </main>
  );
}
```

---

#### 第三步：工作区 `/learn/[id]`

新建 `src/app/learn/[id]/page.tsx`：

```typescript
import Link from "next/link";
import { ChatPanel } from "@/components/chat/chat-panel";

export default async function LearnModulePage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;

  return (
    <main className="flex h-screen flex-col">
      <header className="flex items-center gap-4 border-b px-6 py-3">
        <Link href="/learn" className="text-sm text-blue-500 hover:underline">
          ← 返回
        </Link>
        <h1 className="text-lg font-semibold">学习：{id}</h1>
      </header>

      <div className="flex flex-1 gap-0">
        {/* 左侧：概念讲解 */}
        <div className="w-1/2 overflow-y-auto border-r p-6">
          <h2 className="mb-4 text-xl font-bold">概念讲解</h2>
          <p className="text-gray-500">
            这里将显示模块 <code>{id}</code> 的讲稿内容。
            后面的进阶任务：把第三斧的 RAG 注入接到这里。
          </p>
        </div>

        {/* 右侧：AI 对话 */}
        <div className="w-1/2">
          <ChatPanel />
        </div>
      </div>
    </main>
  );
}
```

---

#### 第四步：学习报告 `/report`

新建 `src/app/report/page.tsx`，直接读第三斧写进 `dev.db` 的 `mastery` 表：

```typescript
// src/app/report/page.tsx
import { DatabaseSync } from "node:sqlite";

type Row = { module_id: string; score: number };

export default function ReportPage() {
  let rows: Row[] = [];
  try {
    const db = new DatabaseSync("dev.db", { readOnly: true });
    rows = db
      .prepare("SELECT module_id, score FROM mastery ORDER BY score DESC")
      .all() as Row[];
    db.close();
  } catch {
    rows = [];
  }

  return (
    <main className="mx-auto max-w-2xl p-8">
      <h1 className="mb-6 text-2xl font-bold">学习报告</h1>
      {rows.length === 0 ? (
        <p className="text-gray-500">
          还没有学习记录，去学习中心开始学习吧。
        </p>
      ) : (
        <ul className="space-y-3">
          {rows.map((row) => (
            <li
              key={row.module_id}
              className="flex items-center justify-between rounded-lg border p-4"
            >
              <span>{row.module_id}</span>
              <span className="font-medium">{row.score} 分</span>
            </li>
          ))}
        </ul>
      )}
    </main>
  );
}
```

---

#### 第五步：定价 `/pricing`

新建 `src/app/pricing/page.tsx`。三档合作方式直接对齐当前平台的口径：**个人训练营免费 / 机构合作班 ¥599 每班每期（30 人内约合 ¥20 / 人）/ 企业内训 ¥2,980 起每项目（50 人内）**。

```typescript
// src/app/pricing/page.tsx
const PLANS = [
  {
    name: "个人训练营",
    price: "免费",
    unit: "注册即可使用",
    detail: "每讲 5 次 AI 追问，完整走完课程。",
  },
  {
    name: "机构合作班",
    price: "¥599",
    unit: "每班 / 期（30 人内）",
    detail: "约合 ¥20 / 人，支持识图、报告导出与不限次追问。",
  },
  {
    name: "企业内训 / 能力评估",
    price: "¥2,980 起",
    unit: "每项目（50 人内）",
    detail: "额外解锁能力评估摘要。",
  },
] as const;

export default function PricingPage() {
  return (
    <main className="mx-auto max-w-4xl p-8">
      <h1 className="mb-2 text-2xl font-bold">定价</h1>
      <p className="mb-8 text-gray-500">
        个人免费；机构与企业按班、按项目合作。
      </p>
      <div className="grid gap-4 md:grid-cols-3">
        {PLANS.map((plan) => (
          <div key={plan.name} className="rounded-lg border p-5">
            <h2 className="font-semibold">{plan.name}</h2>
            <p className="mt-3 text-2xl font-bold">{plan.price}</p>
            <p className="text-sm text-gray-500">{plan.unit}</p>
            <p className="mt-3 text-sm">{plan.detail}</p>
          </div>
        ))}
      </div>
    </main>
  );
}
```

> **口径单一**：价格与权益集中写在 `src/lib/plans.ts`（或页面顶部的 `PLANS` 常量）里，卡片和对比表都从它读，别在 JSX 里到处写死金额。
>
> **边界**：这一页只做展示——**不接在线支付、不接激活码**；页面如实写「个人免费，机构 / 企业按班、按项目合作」即可。

---

#### 验收

> 🤖 **Agent 自查**：不用贴 prompt——给你的 Agent 装一个校验工具。打开右侧「工具箱 → Agent 自查」，按步骤把 `check_pages` 工具的 Schema 和执行函数装到你的 Agent 里。装好后在对话框说「检查页面」，Agent 自动扫描五个页面路由。

**🔍 自助验证：浏览器手动走通五个页面：**

```bash
# ① 首页
curl -s http://localhost:3000 | grep -o "开始学习\|查看报告\|教学平台"
# → 预期：输出包含 "开始学习" 和 "查看报告"

# ② 学习中心（模块列表）
curl -s http://localhost:3000/learn | grep -o "LLM\|Agent"
# → 预期：输出包含模块名称（如 "LLM"、"Agent"）

# ③ 工作区（概念区 + 聊天区）
curl -s http://localhost:3000/learn/llm-api | head -c 200
# → 预期：返回 HTML（非 404），包含页面结构

# ④ 学习报告
curl -s http://localhost:3000/report | head -c 200
# → 预期：返回 HTML（非 404）

# ⑤ 定价页
curl -s http://localhost:3000/pricing | head -c 200
# → 预期：返回 HTML（非 404）
```

**预期结果：**

- [ ] 浏览器访问 `/` → 看到首页，有「开始学习」和「查看报告」两个入口
- [ ] 点击「开始学习」→ 跳转到 `/learn`，看到 11 个模块卡片
- [ ] 点击任意模块 → 跳转到 `/learn/llm-api`（或对应模块），看到左侧概念区 + 右侧聊天区
- [ ] 访问 `/report` → 看到学习报告（没有记录时显示引导语，不白屏）
- [ ] 访问 `/pricing` → 看到三档合作方式卡片

五条路由都在 `localhost:3000` 上跑通即可——**产出是可跑通的本地服务，不需要部署上线**。

---
