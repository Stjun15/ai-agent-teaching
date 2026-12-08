import { describe, expect, it } from "vitest";

import {
  advisorSystemPrompt,
  advisorUserMessage,
  ruleBasedAdvice,
} from "@/lib/forum-advice";
import { ForumAdviceSchema, type AdviceItem } from "@/schemas/forum-advice";
import type { DigestEntry } from "@/schemas/forum-digest";

const courseEntry: DigestEntry = {
  id: "answer-1",
  questionId: "question-1",
  questionTitle: "第 3 讲 RAG 检索增强生成没看懂，步骤太多了",
  excerpt: "例子太少，术语也没有定义，看到向量检索那一步就卡住了。",
  authorName: "乔木",
  area: "course",
  createdAt: "2026-12-07T09:00:00.000Z",
  upvotes: 12,
  answerCount: 3,
  views: 120,
  tone: "ask",
  href: "/forum/question-1",
  criteria: ["赞数最高"],
};

const platformEntry: DigestEntry = {
  ...courseEntry,
  id: "answer-2",
  area: "platform",
  questionTitle: "论坛页找不到入口，按钮点了没反馈",
  excerpt: "找不到课程讨论区的入口，提交按钮点了也没反应。",
};

describe("建议提示词", () => {
  it("课程区强调文档对象与禁止臆造", () => {
    const prompt = advisorSystemPrompt("course");
    expect(prompt).toContain("教学文档优化顾问");
    expect(prompt).toContain("不要臆造课程内容");
    expect(prompt).toContain("某一讲");
    expect(prompt).toContain("evidence 必须引用评论原文");
  });

  it("平台区落到具体页面或功能，与课程提示词不同", () => {
    const prompt = advisorSystemPrompt("platform");
    expect(prompt).toContain("平台体验优化顾问");
    expect(prompt).toContain("具体页面或功能");
    expect(prompt).not.toContain("教学文档优化顾问");
    expect(prompt).not.toBe(advisorSystemPrompt("course"));
  });

  it("用户消息只带本次材料，包含评论原文与上下文", () => {
    const message = advisorUserMessage("course", courseEntry);
    expect(message).toContain(courseEntry.questionTitle);
    expect(message).toContain(courseEntry.excerpt);
    expect(message).toContain("12 赞");
    expect(message).toContain("课程讨论区");
  });
});

describe("建议输出校验", () => {
  const valid: AdviceItem = {
    title: "补一个可运行的最小示例",
    detail: "在对应讲次增加一段能直接复制运行的代码，并逐行对应讲解。",
    target: "第 3 讲 RAG 检索增强生成",
    evidence: "例子太少，术语也没有定义",
    priority: "high",
  };

  it("接受合法的一条建议", () => {
    const parsed = ForumAdviceSchema.safeParse({
      summary: "这条评论反映文档缺少可运行示例与术语定义。",
      suggestions: [valid],
    });
    expect(parsed.success).toBe(true);
  });

  it("拒绝空建议列表与非法优先级", () => {
    expect(
      ForumAdviceSchema.safeParse({ summary: "没有问题。", suggestions: [] })
        .success,
    ).toBe(false);
    expect(
      ForumAdviceSchema.safeParse({
        summary: "没问题，文档很好。",
        suggestions: [{ ...valid, priority: "urgent" }],
      }).success,
    ).toBe(false);
  });
});

describe("规则兜底", () => {
  it("课程评论命中关键词时给出具体建议，并标明非模型输出", () => {
    const advice = ruleBasedAdvice("course", courseEntry);
    expect(advice.suggestions.length).toBeGreaterThan(0);
    expect(advice.suggestions.length).toBeLessThanOrEqual(3);
    expect(advice.suggestions.some((s) => s.title.includes("示例"))).toBe(true);
    expect(advice.suggestions[0]!.target).toBe(courseEntry.questionTitle);
    expect(
      advice.suggestions.every((s) => s.evidence.includes("规则匹配")),
    ).toBe(true);
    expect(advice.summary).toContain("规则兜底");
  });

  it("平台评论给出页面级建议", () => {
    const advice = ruleBasedAdvice("platform", platformEntry);
    expect(advice.suggestions.some((s) => s.title.includes("入口"))).toBe(true);
  });

  it("没有关键词时仍给出一条可核对的建议", () => {
    const advice = ruleBasedAdvice("course", {
      ...courseEntry,
      excerpt: "今天天气不错。",
      questionTitle: "随便聊聊",
    });
    expect(advice.suggestions).toHaveLength(1);
    expect(advice.suggestions[0]!.detail.length).toBeGreaterThan(10);
  });
});
