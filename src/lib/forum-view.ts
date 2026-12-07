/**
 * 论坛的纯展示/排序规则
 *
 * 放在 lib 而不是组件里，是为了让「热榜分数」「摘要截断」这类会被
 * 服务端排序、界面展示、测试断言同时用到的口径只有一份。这里不碰数据库，
 * 浏览器也能安全 import。
 */

import type { ForumQuestionSummary } from "@/schemas";

/** 每讲专属帖的固定 id —— 置顶规则与界面标题共用，不各写一份字符串拼接。 */
export function forumLessonPostId(moduleId: string): string {
  return `lesson-${moduleId}`;
}

/**
 * 列表标题：专属帖在库里只存通用的「本节讨论」，讲名从 wiki 现读后在这里拼。
 * 学生在讲内提的问题不是专属帖，保留自己的标题，不会被误改名。
 */
export function forumDisplayTitle(
  question: Pick<ForumQuestionSummary, "id" | "title" | "moduleId" | "isSeed">,
  moduleNames: Readonly<Record<string, string>>,
): string {
  if (!question.isSeed || !question.moduleId) return question.title;
  const name = moduleNames[question.moduleId];
  return name ? `${name} · 本节讨论` : question.title;
}

/** 摘要长度按中文字符数算，不按字节。 */
export function forumExcerpt(body: string, max = 110): string {
  const flat = body.replace(/\s+/g, " ").trim();
  return flat.length <= max ? flat : `${flat.slice(0, max)}…`;
}

/**
 * 热榜分数：回答权重最高，赞同次之，浏览只做轻微加成，再给近两天的
 * 新问题一点新鲜度。常数是产品判断，不是拟合出来的「客观真理」；
 * 写在具名函数里，将来要调权重时不用去 SQL 里翻公式。
 */
export function forumHotScore(
  question: Pick<
    ForumQuestionSummary,
    "answerCount" | "upvotes" | "views" | "createdAt"
  >,
  now: number = Date.now(),
): number {
  const ageHours = Math.max(
    0,
    (now - Date.parse(question.createdAt)) / 3_600_000,
  );
  const freshness = Math.max(0, 48 - ageHours) / 24;
  return (
    question.answerCount * 3 +
    question.upvotes * 2 +
    question.views / 20 +
    freshness
  );
}

/** 相对时间：服务端存 ISO，界面只负责说人话。 */
export function forumRelativeTime(
  iso: string,
  now: number = Date.now(),
): string {
  const timestamp = Date.parse(iso);
  if (!Number.isFinite(timestamp)) return "";
  const minutes = Math.max(0, Math.floor((now - timestamp) / 60_000));
  if (minutes < 1) return "刚刚";
  if (minutes < 60) return `${minutes} 分钟前`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} 小时前`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days} 天前`;
  return iso.slice(0, 10);
}
