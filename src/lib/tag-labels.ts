/**
 * 概念页 frontmatter 的 `tags` 是给检索用的英文关键词，不是给学生看的标签。
 *
 * 直接印在卡片上会出现 `core` / `methodology` / `beginner` / `workflow`
 * 这种「看得见、读不懂」的词（走查已确认）。这里只翻出能带信息的几项，
 * 并丢掉 `core` 这类每讲都有的噪声；没有对应中文词的 tag 不显示 ——
 * 宁可少一个标签，也不要再露出一个英文单词。
 */
const TAG_LABELS: Record<string, string> = {
  api: "接口设计",
  prompt: "提示词",
  token: "Token",
  mcp: "MCP",
  protocol: "协议",
  tool: "工具调用",
  "function-calling": "函数调用",
  agent: "智能体",
  loop: "循环",
  react: "ReAct",
  "multi-agent": "多智能体",
  orchestration: "多 Agent 编排",
  safety: "安全",
  security: "安全",
  rag: "RAG",
  retrieval: "检索",
  methodology: "方法论",
  workflow: "工作流",
  "vibe-coding": "Vibe Coding",
  language: "语言基础",
  typescript: "TypeScript",
  knowledge: "知识组织",
  reading: "深度阅读",
  role: "角色设定",
  integration: "集成",
  project: "项目实战",
  wiki: "知识库",
};

/**
 * 把英文 tag 换成最多 `limit` 个中文语义标签。
 *
 * 去重按**中文词**做：`safety` / `security` 都译成「安全」，
 * 不去重就会在同一个模块上出现两个「安全」。
 */
export function visibleTagLabels(
  tags: readonly string[],
  limit = 2,
): string[] {
  const labels: string[] = [];

  for (const tag of tags) {
    const label = TAG_LABELS[tag.toLowerCase()];
    if (label === undefined || labels.includes(label)) continue;
    labels.push(label);
    if (labels.length >= limit) break;
  }

  return labels;
}
