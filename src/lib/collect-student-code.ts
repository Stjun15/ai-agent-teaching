"use client";

/**
 * 学生代码采集 —— 验收 Agent 的「眼睛」
 *
 * 为什么在浏览器里做
 * ----------------
 * 复刻讲的产品设定是「代码写在学生自己的项目里」：学生项目在学生本机，
 * 服务端读不到、也不该读（路径穿越与越权面收不住）。浏览器侧的
 * File System Access API（`showDirectoryPicker`）让学生显式授权自己的
 * 项目目录，前端只读扫描，把关键源码文件拼成 Markdown 附在验收证据后 ——
 * reviewer 的 `student_answer` 原样透传（`validation-loop.ts` 不用改），
 * Agent 就真的看到代码而不是学生转述。
 *
 * 纪律
 * ----
 * - 只读：只调用 `getFileHandle()`，从不请求写句柄；
 * - 白名单：只收源码/配置文本文件（见 `ALLOWED_EXTENSIONS`），排除
 *   node_modules/.next/.git 等产物目录（见 `SKIP_DIRS`）；
 * - 有界：单文件超限截断、总字节超限停止采集 —— 防止一个巨型 lock 文件
 *   把 prompt 撑爆；采集结果注明截断，诚实呈现「这是一部分」。
 * - 纯函数拆分：扫描/过滤/拼装分开，浏览器 API 只在入口壳里出现，
 *   核心逻辑可单测（见 tests/collect-student-code.test.ts）。
 */

/** 单文件注入 prompt 的上限（字符）：超过则截断并注明。 */
const MAX_FILE_CHARS = 4000;

/** 全部采集内容的总字符上限：超过则停止继续读文件。 */
const MAX_TOTAL_CHARS = 40000;

/** 收录的源码/配置扩展名 —— 教学平台复刻项目用得到的那几类。 */
const ALLOWED_EXTENSIONS = new Set([
  ".ts",
  ".tsx",
  ".js",
  ".jsx",
  ".mjs",
  ".cjs",
  ".json",
  ".css",
  ".md",
  ".env.example",
  ".yml",
  ".yaml",
]);

/** 明确跳过的目录：依赖、构建产物、版本库内部。 */
const SKIP_DIRS = new Set([
  "node_modules",
  ".next",
  ".git",
  "dist",
  "build",
  ".turbo",
  "coverage",
]);

/** 最多采集的文件数：防止目录结构异常时无限递归。 */
const MAX_FILES = 24;

/** 递归深度上限：真实项目够用，防符号链接环。 */
const MAX_DEPTH = 6;

/** 一份已采集的学生代码快照。 */
export interface CollectedCode {
  /** 相对学生项目根的路径，如 `src/lib/agent/session.ts`。 */
  path: string;
  /** 文件内容（可能被截断，见 `truncated`）。 */
  content: string;
  truncated: boolean;
}

export interface CollectResult {
  files: CollectedCode[];
  /** 采集是否因总上限提前停止（诚实呈现：这不是全量）。 */
  stoppedEarly: boolean;
  /** 被跳过的文件数（不在白名单/超文件数），让学生知道扫描覆盖面。 */
  skippedCount: number;
}

/** 扩展名是否在白名单内。`.env.example` 这类点开头文件按完整名匹配。 */
export function isAllowedFile(name: string): boolean {
  if (name.startsWith(".")) {
    // 点开头的隐藏文件只放行 .env.example 这类明示的样例。
    return ALLOWED_EXTENSIONS.has(name);
  }
  const dot = name.lastIndexOf(".");
  if (dot === -1) return false;
  return ALLOWED_EXTENSIONS.has(name.slice(dot));
}

/** 目录名是否跳过。 */
export function isSkippedDir(name: string): boolean {
  return SKIP_DIRS.has(name) || name.startsWith(".");
}

/**
 * 把采集结果拼成追加到验收证据后的 Markdown。
 *
 * 纯函数：输入 files 输出文本。reviewer 看到的是真实的代码内容，
 * 且每份都标注了路径 —— 评分时可以按文件对照检查。
 */
export function buildCodeEvidence(files: readonly CollectedCode[]): string {
  if (files.length === 0) return "";
  const blocks = files.map(
    (file) =>
      `### 学生项目代码：${file.path}\n\n\`\`\`\n${file.content}${
        file.truncated ? "\n…（超长截断，仅前 4000 字符）" : ""
      }\n\`\`\``,
  );
  return `\n\n# 学生项目代码（自动采集）\n\n${blocks.join("\n\n")}`;
}

/**
 * 从一个已授权的目录句柄递归采集。
 *
 * `handle` 类型来自 File System Access API；这里用结构化类型让纯逻辑
 * 可以在测试里用假句柄驱动，不必真的开浏览器。
 */
interface DirHandleLike {
  name: string;
  values: () => AsyncIterable<
    | { kind: "file"; name: string; getFile: () => Promise<File> }
    | { kind: "directory"; name: string }
  >;
}

export async function collectFromDirectory(
  handle: DirHandleLike,
  options?: { maxFiles?: number },
): Promise<CollectResult> {
  const files: CollectedCode[] = [];
  let totalChars = 0;
  let skippedCount = 0;
  const maxFiles = options?.maxFiles ?? MAX_FILES;

  const walk = async (
    dir: DirHandleLike,
    prefix: string,
    depth: number,
  ): Promise<void> => {
    if (depth > MAX_DEPTH) return;
    for await (const entry of dir.values()) {
      if (files.length >= maxFiles || totalChars >= MAX_TOTAL_CHARS) return;

      if (entry.kind === "directory") {
        if (isSkippedDir(entry.name)) {
          skippedCount += 1;
          continue;
        }
        await walk(
          entry as unknown as DirHandleLike,
          `${prefix}${entry.name}/`,
          depth + 1,
        );
        continue;
      }

      if (!isAllowedFile(entry.name)) {
        skippedCount += 1;
        continue;
      }

      const file = await entry.getFile();
      const text = await file.text();
      const truncated = text.length > MAX_FILE_CHARS;
      const content = truncated ? text.slice(0, MAX_FILE_CHARS) : text;
      files.push({
        path: `${prefix}${entry.name}`,
        content,
        truncated,
      });
      totalChars += content.length;
    }
  };

  await walk(handle, "", 0);

  // 顺序稳定：按路径排序，同一次选择与同一次提交的拼装是确定性的。
  files.sort((a, b) => a.path.localeCompare(b.path));
  return {
    files,
    stoppedEarly: files.length >= maxFiles || totalChars >= MAX_TOTAL_CHARS,
    skippedCount,
  };
}

/**
 * 浏览器入口：让用户选项目目录，采集后返回拼好的代码证据块。
 *
 * 不支持 File System Access API 的浏览器（Firefox/Safari）抛出
 * 明确错误 —— 调用方据此显示降级文案（手贴代码），不静默失败。
 */
declare global {
  interface Window {
    showDirectoryPicker?: (options?: {
      mode?: "read" | "readwrite";
    }) => Promise<unknown>;
  }
}

export async function collectStudentCode(): Promise<string> {
  if (
    typeof window === "undefined" ||
    typeof window.showDirectoryPicker !== "function"
  ) {
    throw new Error(
      "当前浏览器不支持选择文件夹（需要 Chrome / Edge）。可以先手动把关键代码贴进证据。",
    );
  }
  const handle = await window.showDirectoryPicker({ mode: "read" });
  const result = await collectFromDirectory(handle as DirHandleLike);
  return buildCodeEvidence(result.files);
}
