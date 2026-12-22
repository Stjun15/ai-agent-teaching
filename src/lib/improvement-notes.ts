/**
 * 验收通过之后的「可改进项」线索。
 *
 * 背景
 * ----
 * `verify_phase` 的 12 条静态规则只判「讲义要求的写法在不在」，判不出工程质量：
 * 一个 12/12 通过的对话骨架，仍可能没有取消请求、没有错误兜底、模型名写死。
 * 这里从采集到的源码里读几条**低成本、可解释**的线索，让 Agent 在通过之后
 * 仍能以导师身份给出具体建议 —— 不参与通过判定，也不替换规则报告。
 *
 * 纪律：纯字符串断言，不执行学生代码；每条建议必须能从源码里指出依据；
 * 最多 3 条，避免把「改进空间」写成一页检查清单压过验收结论。
 */

const HINTS: readonly {
  label: string;
  match: (content: string) => boolean;
}[] = [
  {
    label:
      "上游 fetch 没有 signal / AbortController：建议加超时与取消控制，页面离开或超时后不再空等模型。",
    match: (c) => /fetch\s*\(/.test(c) && !/signal\s*:|AbortController/.test(c),
  },
  {
    label:
      "请求路径没有 try/catch：网络异常会直接冒泡成前端白屏，建议捕获后返回可读的错误信息。",
    match: (c) => /fetch\s*\(/.test(c) && !/try\s*\{|catch\s*\(/.test(c),
  },
  {
    label:
      "模型名写死在代码里：建议和 API Key 一样放到环境变量，切换模型档位时不用改源码。",
    match: (c) => /(?:const|let)\s+model\s*=\s*["']/.test(c),
  },
  {
    label:
      "SSE 读取没有 finally 收尾：中途出错时 loading 状态会卡住，建议 try/finally 复位。",
    match: (c) => /getReader\s*\(/.test(c) && !/finally\s*\{/.test(c),
  },
  {
    label:
      "消息区域没有 aria-live：读屏学生听不到新回复，建议给消息列表加无障碍标注。",
    match: (c) => /setMessages|messages/.test(c) && !/aria-live/.test(c),
  },
];

/** 从采集文件里挑最多 3 条可改进项；同一条只报一次。 */
export function collectImprovementNotes(
  files: Readonly<Record<string, string>>,
): string[] {
  const notes: string[] = [];
  for (const [path, content] of Object.entries(files)) {
    if (!/\.tsx?$/.test(path)) continue;
    for (const hint of HINTS) {
      if (notes.includes(hint.label)) continue;
      if (hint.match(content)) notes.push(hint.label);
      if (notes.length >= 3) return notes;
    }
  }
  return notes;
}

/** 拼到核验报告末尾的纯文本块；没有线索时返回空串。 */
export function formatImprovementNotes(notes: readonly string[]): string {
  if (notes.length === 0) return "";
  return (
    "\n\n**可改进项（不计入通过判定）**：\n" +
    notes.map((note) => `- ${note}`).join("\n")
  );
}
