import { describe, expect, it } from "vitest";

import {
  buildCodeEvidence,
  collectFromDirectory,
  isAllowedFile,
  isSkippedDir,
  type CollectedCode,
} from "@/lib/collect-student-code";

type FakeEntry =
  | { kind: "file"; name: string; text: string }
  | { kind: "dir"; name: string; children: FakeEntry[] };

/**
 * 把声明式树转成 File System Access 风格的异步句柄。
 * 目录项展开为 { kind, name, values() }，文件项展开为 { kind, name, getFile() }。
 */
function fakeHandle(name: string, children: FakeEntry[]): unknown {
  return {
    name,
    async *values() {
      for (const entry of children) {
        if (entry.kind === "file") {
          yield {
            kind: "file" as const,
            name: entry.name,
            getFile: async () => ({ text: async () => entry.text }),
          };
        } else {
          const child = fakeHandle(entry.name, entry.children) as Record<
            string,
            unknown
          >;
          yield { kind: "directory" as const, name: entry.name, ...child };
        }
      }
    },
  };
}

describe("isAllowedFile", () => {
  it("放行白名单扩展名", () => {
    expect(isAllowedFile("session.ts")).toBe(true);
    expect(isAllowedFile("page.tsx")).toBe(true);
    expect(isAllowedFile("package.json")).toBe(true);
    expect(isAllowedFile("globals.css")).toBe(true);
  });

  it("拒绝无扩展名与未收录扩展名", () => {
    expect(isAllowedFile("Dockerfile")).toBe(false);
    expect(isAllowedFile("image.png")).toBe(false);
    expect(isAllowedFile("archive.zip")).toBe(false);
  });

  it("点开头的隐藏文件只放行 .env.example", () => {
    expect(isAllowedFile(".env.example")).toBe(true);
    expect(isAllowedFile(".env")).toBe(false);
    expect(isAllowedFile(".gitignore")).toBe(false);
  });
});

describe("isSkippedDir", () => {
  it("跳过依赖、构建产物与版本库内部", () => {
    expect(isSkippedDir("node_modules")).toBe(true);
    expect(isSkippedDir(".next")).toBe(true);
    expect(isSkippedDir(".git")).toBe(true);
    expect(isSkippedDir("dist")).toBe(true);
  });

  it("不跳过正常源码目录", () => {
    expect(isSkippedDir("src")).toBe(false);
    expect(isSkippedDir("components")).toBe(false);
  });
});

describe("collectFromDirectory", () => {
  it("只收白名单文件，递归子目录，路径带父目录前缀", async () => {
    const result = await collectFromDirectory(
      fakeHandle("root", [
        { kind: "file", name: "package.json", text: '{"name":"x"}' },
        { kind: "file", name: "logo.png", text: "binary" },
        {
          kind: "dir",
          name: "src",
          children: [{ kind: "file", name: "index.ts", text: "export {};" }],
        },
      ]) as never,
    );
    const paths = result.files.map((f) => f.path).sort();
    expect(paths).toEqual(["package.json", "src/index.ts"]);
    expect(result.skippedCount).toBe(1);
    expect(result.stoppedEarly).toBe(false);
  });

  it("超长文件被截断并标注 truncated", async () => {
    const result = await collectFromDirectory(
      fakeHandle("root", [
        { kind: "file", name: "big.ts", text: "a".repeat(5000) },
      ]) as never,
    );
    expect(result.files.length).toBe(1);
    expect(result.files[0].truncated).toBe(true);
    expect(result.files[0].content.length).toBe(4000);
  });

  it("跳过 node_modules，不进入递归", async () => {
    const result = await collectFromDirectory(
      fakeHandle("root", [
        { kind: "file", name: "app.ts", text: "ok" },
        {
          kind: "dir",
          name: "node_modules",
          children: [{ kind: "file", name: "dep.ts", text: "dep" }],
        },
      ]) as never,
    );
    expect(result.files.length).toBe(1);
    expect(result.files[0].path).toBe("app.ts");
    expect(result.skippedCount).toBe(1);
  });

  it("达到文件数上限时提前停止并标注", async () => {
    const entries: FakeEntry[] = Array.from({ length: 5 }, (_, i) => ({
      kind: "file" as const,
      name: `f${i}.ts`,
      text: `export const a${i} = 1;`,
    }));
    const result = await collectFromDirectory(
      fakeHandle("root", entries) as never,
      { maxFiles: 2 },
    );
    expect(result.files.length).toBe(2);
    expect(result.stoppedEarly).toBe(true);
  });
});

describe("buildCodeEvidence", () => {
  it("空文件列表返回空串（不追加任何代码节）", () => {
    expect(buildCodeEvidence([])).toBe("");
  });

  it("拼出的 Markdown 含路径、代码围栏与截断注记", () => {
    const files: CollectedCode[] = [
      { path: "src/a.ts", content: "export const a = 1;", truncated: false },
      { path: "src/b.ts", content: "const b;", truncated: true },
    ];
    const md = buildCodeEvidence(files);
    expect(md.includes("### 学生项目代码：src/a.ts")).toBe(true);
    expect(md.includes("```")).toBe(true);
    expect(md.includes("export const a = 1;")).toBe(true);
    expect(md.includes("超长截断")).toBe(true);
    // 截断注记只跟着 truncated 的那一份
    expect(md.split("超长截断").length - 1).toBe(1);
  });
});
