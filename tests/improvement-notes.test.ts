import { describe, expect, it } from "vitest";

import {
  collectImprovementNotes,
  formatImprovementNotes,
} from "@/lib/improvement-notes";

describe("验收通过后的改进线索", () => {
  it("从演示项目源码里挑出可改进项，且不超过 3 条", () => {
    const notes = collectImprovementNotes({
      "src/app/api/chat/route.ts": [
        'const model = "deepseek-v4.1-flash";',
        "const upstream = await fetch(baseUrl, { method: 'POST' });",
        "return new Response(upstream.body);",
      ].join("\n"),
      "src/components/chat/chat-panel.tsx": [
        "const [messages, setMessages] = useState([]);",
        "const reader = response.body.getReader();",
      ].join("\n"),
    });
    expect(notes.length).toBe(3);
    expect(notes.join("\n")).toContain("AbortController");
    expect(notes.join("\n")).toContain("try/catch");
    expect(notes.join("\n")).toContain("环境变量");
  });

  it("已经是稳健写法时不再报改进项", () => {
    const notes = collectImprovementNotes({
      "route.ts": [
        "const model = process.env.MODEL;",
        "try {",
        "const upstream = await fetch(url, { signal: controller.signal });",
        "} catch (error) { return Response.json({ error: 'x' }); }",
      ].join("\n"),
      "chat-panel.tsx": [
        '<div aria-live="polite">',
        "try { const reader = response.body.getReader(); } finally { setLoading(false); }",
      ].join("\n"),
    });
    expect(notes).toEqual([]);
  });

  it("格式化只在有线索时追加文本块", () => {
    expect(formatImprovementNotes([])).toBe("");
    const text = formatImprovementNotes(["加取消控制"]);
    expect(text).toContain("**可改进项（不计入通过判定）**");
    expect(text).toContain("- 加取消控制");
  });
});
