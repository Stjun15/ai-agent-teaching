/**
 * 平台进化（Forum Digest）的规则内核
 *
 * 这个文件只做纯计算：七天窗口、分区、赞数排序、Top1 截取、漏斗统计、
 * Markdown 摘要生成。不碰数据库、不碰 HTTP —— 因此既能被 API 路由调用，
 * 也能被单测直接喂数据断言。
 *
 * 为什么规则要写成常量而不是散在路由里
 * ------------------------------------
 * 「最高赞」是产品判断，不是客观真理。窗口、门槛和归属会被评审追问
 * 「凭什么」，所以这里把每条判据写成具名常量，并由 `digestRules()` 回显到
 * 界面上。界面展示的规则与代码实际执行的规则必须同源。
 */

import type {
  DigestArea,
  DigestEntry,
  DigestFeedbackSummary,
  DigestHighlight,
  DigestTone,
  DigestFunnel,
  DigestRules,
  FeedbackSignal,
  ForumDigestResponse,
  HistoryAdvice,
} from "@/schemas";
import type { ForumArea } from "@/schemas";

/** 抓取窗口：最近七天（168 小时），滚动窗口，不按自然日切。 */
export const DIGEST_WINDOW_HOURS = 7 * 24;

/** 预览缓存：10 分钟内复用上次结果，避免每次进页都扫库。 */
export const DIGEST_CACHE_TTL_MS = 10 * 60 * 1000;

/**
 * 入选门槛：至少 1 个赞。
 *
 * 0 赞的回复谈不上「最高赞」。这个门槛只挡从未被认可的灌水，不做更难的
 * 数值阈值 —— 「最高赞」的本意就是相对排名，不是绝对分数。
 */
export const HIGHLIGHT_MIN_UPVOTES = 1;

/** 筛选过程展示前 3 条候选，足够说明排序又不把摘要变成整页搬运。 */
export const RANKED_PREVIEW_SIZE = 3;

/** 抓取窗口左边界。 */
export function digestSince(now: number, hours = DIGEST_WINDOW_HOURS): string {
  return new Date(now - hours * 3_600_000).toISOString();
}

/**
 * 内容倾向分类：关键词规则，只用于界面标签。
 *
 * 为什么不用模型：演示要可复现。同一条回复两次运行得到不同标签，
 * 会让「筛选过程」的说服力打折；这里的分类只是展示辅助。
 */
export function classifyTone(text: string): DigestTone {
  const normalized = text.trim();
  const askMarkers = [
    "？",
    "?",
    "怎么",
    "为什么",
    "如何",
    "哪",
    "是不是",
    "能不能",
    "有没有",
    "该不该",
    "求助",
    "报错",
    "卡在",
  ];
  return askMarkers.some((marker) => normalized.includes(marker))
    ? "ask"
    : "advise";
}

/** 数据层的原始行形状 —— 与 `forumDigestDb.listWindow` 的返回一致。 */
export interface DigestAnswerRow {
  id: string;
  questionId: string;
  questionTitle: string;
  /** 回复所属问题所在的分区，决定它进哪一区的进化。 */
  area: ForumArea;
  body: string;
  authorName: string;
  upvotes: number;
  createdAt: string;
  questionAnswerCount: number;
  questionViews: number;
}

export interface DigestRaw {
  /** 扫描到的全库回复数，用于漏斗第一阶段。 */
  scannedAnswers: number;
  answers: DigestAnswerRow[];
}

/**
 * 有反馈时的同赞打破平局规则。
 *
 * 关键纪律：反馈**不改变「最高赞」的产品承诺** —— 赞数不同时永远按赞数排。
 * 只有赞数完全相同，才用「这条问题下历史建议被采纳过」当第二判据；
 * 再相同才回到时间。规则回显里如实写明，界面上就不会说一套做一套。
 */
export const SELECTION_RULE_WITH_FEEDBACK =
  "赞数降序；同赞时优先历史建议被采纳的问题；再同赞取新；取第 1 名";
export const SELECTION_RULE_PLAIN = "赞数降序；同赞取更新的一条；取第 1 名";

/** 规则口径回显。界面与摘要正文共用它，不另抄一份。 */
export function digestRules(
  signals: readonly FeedbackSignal[] = [],
): DigestRules {
  return {
    windowHours: DIGEST_WINDOW_HOURS,
    minUpvotes: HIGHLIGHT_MIN_UPVOTES,
    selectionRule: signals.length
      ? SELECTION_RULE_WITH_FEEDBACK
      : SELECTION_RULE_PLAIN,
    courseLabel: "课程进化 · 教学文档优化建议",
    platformLabel: "平台进化",
    chatPolicy: "闲聊区不参与进化",
  };
}

/**
 * 赞数排序：降序；同赞先看历史采纳反馈，再同赞取更新的一条。
 *
 * 为什么同赞按时间倒序而不是按 id：补赞与并发写入会让 id 顺序与真实时间
 * 脱节，用 created_at 才符合「最新最高赞」的直觉。
 *
 * 为什么反馈只做同赞判据：一旦让反馈盖过赞数，「最高赞」就名不副实了，
 * 界面上的「候选 N 赞」会变成骗人的数字。飞轮要转，但不能靠偷换口径。
 */
export function rankByUpvotes(
  rows: readonly DigestAnswerRow[],
  signals: readonly FeedbackSignal[] = [],
): DigestAnswerRow[] {
  const scoreByQuestion = new Map(
    signals.map((signal) => [signal.questionId, signal.score]),
  );
  return [...rows].sort((a, b) => {
    const byVotes = b.upvotes - a.upvotes;
    if (byVotes !== 0) return byVotes;
    const byFeedback =
      (scoreByQuestion.get(b.questionId) ?? 0) -
      (scoreByQuestion.get(a.questionId) ?? 0);
    if (byFeedback !== 0) return byFeedback;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

/**
 * 主流程：原始窗口数据 → 两个区的进化结果。
 *
 * 顺序固定为「扫描 → 进窗口 → 分区 → 最低赞门槛 → 赞数排序 → 取 Top1」，
 * 每一步都计数并返回，界面因此能画出与代码完全一致的漏斗。
 */
export function buildForumDigest(
  raw: DigestRaw,
  options: {
    now?: number;
    /** 最近 30 天按问题聚合的净反馈；不传则退化为纯赞数排序。 */
    feedback?: readonly FeedbackSignal[];
    /** 两区采纳概况，随预览一次下发；不传则全为 0。 */
    feedbackSummary?: Record<DigestArea, DigestFeedbackSummary>;
  } = {},
): ForumDigestResponse {
  const now = options.now ?? Date.now();
  const signals = options.feedback ?? [];
  const since = digestSince(now);
  const sinceMs = Date.parse(since);

  const inWindow = raw.answers.filter(
    (row) => Date.parse(row.createdAt) >= sinceMs,
  );
  const eligible = inWindow.filter(
    (row) => row.upvotes >= HIGHLIGHT_MIN_UPVOTES,
  );

  const course = eligible.filter((row) => row.area === "course");
  const platform = eligible.filter((row) => row.area === "platform");

  const highlights = {
    course: buildHighlight("course", course, signals),
    platform: buildHighlight("platform", platform, signals),
  };

  const funnel: DigestFunnel = {
    answersScanned: raw.scannedAnswers,
    answersInWindow: inWindow.length,
    courseCandidates: course.length,
    platformCandidates: platform.length,
    chatExcluded: inWindow.filter((row) => row.area === "chat").length,
    courseSelected: highlights.course.entry ? 1 : 0,
    platformSelected: highlights.platform.entry ? 1 : 0,
  };

  return {
    fetchedAt: new Date(now).toISOString(),
    since,
    windowHours: DIGEST_WINDOW_HOURS,
    cached: false,
    funnel,
    highlights,
    rules: digestRules(signals),
    feedback: options.feedbackSummary ?? {
      course: emptyFeedbackSummary(),
      platform: emptyFeedbackSummary(),
    },
  };
}

function emptyFeedbackSummary(): DigestFeedbackSummary {
  return { adopted: 0, rejected: 0, total: 0, lastAt: null };
}

function buildHighlight(
  area: DigestArea,
  rows: DigestAnswerRow[],
  signals: readonly FeedbackSignal[],
): DigestHighlight {
  const rankedRows = rankByUpvotes(rows, signals).slice(0, RANKED_PREVIEW_SIZE);
  const ranked = rankedRows.map((row) =>
    toEntry(
      row,
      area,
      signals.find((signal) => signal.questionId === row.questionId)?.score,
    ),
  );
  return {
    area,
    candidates: rows.length,
    ranked,
    entry: ranked[0] ?? null,
  };
}

function toEntry(
  row: DigestAnswerRow,
  area: DigestArea,
  feedbackScore?: number,
): DigestEntry {
  return {
    id: row.id,
    questionId: row.questionId,
    questionTitle: row.questionTitle,
    // 入选条目展示完整正文（只压平空白、不按字数截断）：回答上限 300 字，
    // 早先截到 96 字会在英文单词中间断开（「prompt → too…」），
    // 既读不全也看不出入选理由。候选列表靠样式做两行省略即可。
    excerpt: row.body.replace(/\s+/g, " ").trim(),
    authorName: row.authorName,
    area,
    createdAt: row.createdAt,
    upvotes: row.upvotes,
    answerCount: row.questionAnswerCount,
    views: row.questionViews,
    tone: classifyTone(row.body),
    href: `/forum/${row.questionId}`,
    criteria: [
      `赞 ${row.upvotes} ≥ ${HIGHLIGHT_MIN_UPVOTES}`,
      `所属分区 ${area === "course" ? "课程讨论区" : "平台讨论区"}`,
      `发布于 ${row.createdAt.slice(0, 10)}（七天内）`,
      ...(feedbackScore
        ? [`历史反馈净分 +${feedbackScore}（同赞时优先）`]
        : []),
    ],
    ...(feedbackScore === undefined ? {} : { feedbackScore }),
  };
}

/** 摘要的源素材路径（相对仓库根）。 */
export function digestSourcePath(now: number, kind: DigestArea): string {
  return `knowledge/digests/forum-highlight-${kind}-${dateStamp(now)}.md`;
}

/** 摘要的 wiki 目标路径（相对 wiki 根）。 */
export function digestTargetPath(now: number, kind: DigestArea): string {
  return `digests/forum-highlight-${kind}-${dateStamp(now)}.md`;
}

function dateStamp(now: number): string {
  return new Date(now).toISOString().slice(0, 10);
}

/**
 * 生成可入库的 Markdown。
 *
 * frontmatter 只写 `type` 与 `last_updated`：SCHEMA.md 对「所有页面」的必填
 * 字段只有这两个，多写字段会引入 YAML 转义风险。其余元信息放正文。
 */
export function renderDigestMarkdown(
  digest: ForumDigestResponse,
  kind: DigestArea,
  history: readonly HistoryAdvice[] = [],
): string {
  const highlight = digest.highlights[kind];
  const isCourse = kind === "course";
  const label = isCourse ? "课程进化" : "平台进化";
  const lines: string[] = [];

  lines.push("---");
  lines.push("type: forum-digest");
  lines.push(`last_updated: ${digest.fetchedAt.slice(0, 10)}`);
  lines.push("---");
  lines.push("");
  lines.push(`# ${label} · 最近七天`);
  lines.push("");
  lines.push(
    `> 由平台进化 Agent 抓取于 ${utcLabel(digest.fetchedAt)}。窗口：${utcLabel(digest.since)} 至 ${utcLabel(digest.fetchedAt)}。`,
  );
  lines.push("");
  if (isCourse) {
    lines.push(
      "> **用途：教学文档修改建议。** 以下内容是给编码 Agent 的修改建议，按条修改教学文档，人工审核后合入正式讲稿。",
    );
    lines.push("");
  } else {
    lines.push("> **用途：平台修改建议。** 以下内容是给编码 Agent 的修改建议，按条修改平台代码，人工审核后合入。");
    lines.push("");
  }

  lines.push("## 判定标准");
  lines.push("");
  lines.push(
    `- 时间窗：最近 ${digest.rules.windowHours / 24} 天（${digest.rules.windowHours} 小时）滚动，不按自然日切分`,
  );
  lines.push(
    `- 范围：${isCourse ? "课程讨论区" : "平台讨论区"}的回复；闲聊区不参与`,
  );
  lines.push(
    `- 门槛：赞 ≥ ${digest.rules.minUpvotes}（0 赞不参与「最高赞」比较）`,
  );
  lines.push(`- 排序：${digest.rules.selectionRule}`);
  lines.push("");

  lines.push("## 抓取漏斗");
  lines.push("");
  lines.push(`- 扫描全库回复：${digest.funnel.answersScanned} 条`);
  lines.push(`- 进入七天窗口：${digest.funnel.answersInWindow} 条`);
  lines.push(`- 课程讨论区候选：${digest.funnel.courseCandidates} 条`);
  lines.push(`- 平台讨论区候选：${digest.funnel.platformCandidates} 条`);
  lines.push(`- 闲聊区排除：${digest.funnel.chatExcluded} 条`);
  lines.push("");

  lines.push(`## ${label}（${highlight.entry ? 1 : 0}）`);
  lines.push("");
  if (!highlight.entry) {
    lines.push("本窗口内该区没有达到门槛的回复。");
    lines.push("");
  } else {
    const entry = highlight.entry;
    lines.push(`### ${entry.authorName} · ${entry.upvotes} 赞`);
    lines.push("");
    lines.push(`- 所属问题：${entry.questionTitle}`);
    lines.push(
      `- 时间：${utcLabel(entry.createdAt)} ｜ 回答 ${entry.answerCount} ｜ 浏览 ${entry.views}`,
    );
    lines.push(`- 内容：${entry.excerpt}`);
    lines.push(`- 原帖：${entry.href}`);
    lines.push(`- 命中判据：${entry.criteria.join("；")}`);
    lines.push("");
    if (isCourse) {
      lines.push("- 用途：教学文档修改建议（交给编码 Agent 按建议修改）");
      lines.push("");
    }
  }

  lines.push("## 排序过程");
  lines.push("");
  if (highlight.ranked.length === 0) {
    lines.push("- 无候选。");
  } else {
    highlight.ranked.forEach((entry, index) => {
      // 入选标记自带前导空格：未入选的行不能留下尾随空格，
      // 否则写回 llm-wiki 后 prettier --check 会判格式不合格。
      const mark = index === 0 ? " ← 入选" : "";
      lines.push(
        `${index + 1}. ${entry.upvotes} 赞 · ${entry.authorName} · ${entry.questionTitle}${mark}`,
      );
    });
  }
  lines.push("");

  lines.push("## 历史建议与采纳情况");
  lines.push("");
  if (history.length === 0) {
    lines.push("- 暂无采纳反馈。");
  } else {
    history.forEach((item) => {
      lines.push(
        `- ${item.status === "adopted" ? "已采纳" : "未采纳"}${item.effect ? `（${item.effect === "improved" ? "有改善" : item.effect === "unchanged" ? "无变化" : "变差"}）` : ""}：${item.title} → ${item.target}（${item.createdAt.slice(0, 10)}）`,
      );
    });
  }
  lines.push("");

  return lines.join("\n");
}

/** 摘要正文里的时间戳统一用 UTC，避免读者误以为是本地时间。 */
function utcLabel(iso: string): string {
  return `${iso.slice(0, 16).replace("T", " ")} UTC`;
}
