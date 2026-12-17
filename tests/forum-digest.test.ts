import { describe, expect, it } from "vitest";

import {
  DIGEST_WINDOW_HOURS,
  HIGHLIGHT_MIN_UPVOTES,
  buildForumDigest,
  digestSince,
  digestSourcePath,
  digestTargetPath,
  renderDigestMarkdown,
  type DigestAnswerRow,
  type DigestRaw,
} from "@/lib/forum-digest";

const NOW = Date.parse("2026-12-08T12:00:00.000Z");

function row(
  id: string,
  area: DigestAnswerRow["area"],
  upvotes: number,
  createdAt: string,
): DigestAnswerRow {
  return {
    id,
    questionId: `q-${id}`,
    questionTitle: `问题 ${id}`,
    area,
    body: "这是一条用来验证精选规则的回复内容。",
    authorName: `作者${id}`,
    upvotes,
    createdAt,
    questionAnswerCount: 3,
    questionViews: 100,
  };
}

const raw: DigestRaw = {
  scannedAnswers: 9,
  answers: [
    row("course-top", "course", 12, "2026-12-05T09:00:00.000Z"),
    row("course-second", "course", 5, "2026-12-06T09:00:00.000Z"),
    row("course-zero", "course", 0, "2026-12-07T09:00:00.000Z"),
    row("course-old", "course", 30, "2026-11-25T09:00:00.000Z"),
    row("platform-top", "platform", 12, "2026-12-06T09:00:00.000Z"),
    row("platform-second", "platform", 5, "2026-12-07T09:00:00.000Z"),
    row("platform-low", "platform", 1, "2026-12-07T23:00:00.000Z"),
    row("chat-hot", "chat", 99, "2026-12-07T09:00:00.000Z"),
    row("chat-old", "chat", 7, "2026-11-01T09:00:00.000Z"),
  ],
};

describe("精选评论规则", () => {
  it("窗口是七天滚动窗口", () => {
    expect(DIGEST_WINDOW_HOURS).toBe(168);
    expect(digestSince(NOW)).toBe("2026-12-01T12:00:00.000Z");
  });

  it("每区只取赞数最高的一条，闲聊区不参与", () => {
    const digest = buildForumDigest(raw, { now: NOW });
    expect(digest.highlights.course.entry?.id).toBe("course-top");
    expect(digest.highlights.platform.entry?.id).toBe("platform-top");
    expect(digest.highlights.course.ranked.map((item) => item.id)).toEqual([
      "course-top",
      "course-second",
    ]);
    expect(digest.funnel.chatExcluded).toBe(1);
  });

  it("0 赞回复不参与最高赞比较", () => {
    expect(HIGHLIGHT_MIN_UPVOTES).toBe(1);
    const digest = buildForumDigest(raw, { now: NOW });
    expect(digest.highlights.course.candidates).toBe(2);
    expect(
      digest.highlights.course.ranked.some((item) => item.id === "course-zero"),
    ).toBe(false);
  });

  it("七天外的更高赞回复不会挤掉窗口内的候选", () => {
    const digest = buildForumDigest(raw, { now: NOW });
    expect(digest.highlights.course.entry?.upvotes).toBe(12);
    expect(digest.highlights.course.entry?.id).not.toBe("course-old");
  });

  it("入选条目保留完整正文，不在 96 字处截断", () => {
    const longBody =
      "先补「把需求拆成可验证的步骤」这件事，而不是先学框架。\n" +
      "用真实项目练两轮 prompt → tool → code 的闭环，比刷十篇概念文有效。";
    const single: DigestRaw = {
      scannedAnswers: 1,
      answers: [
        {
          ...row("long", "course", 9, "2026-12-05T09:00:00.000Z"),
          body: longBody,
        },
      ],
    };
    const digest = buildForumDigest(single, { now: NOW });
    const entry = digest.highlights.course.entry;
    expect(entry?.excerpt).toBe(longBody.replace(/\s+/g, " ").trim());
    expect(entry?.excerpt.endsWith("有效。")).toBe(true);
  });

  it("同赞时取更新的一条", () => {
    const tied: DigestRaw = {
      scannedAnswers: 2,
      answers: [
        row("older", "course", 12, "2026-12-05T09:00:00.000Z"),
        row("newer", "course", 12, "2026-12-06T18:00:00.000Z"),
      ],
    };
    const digest = buildForumDigest(tied, { now: NOW });
    expect(digest.highlights.course.entry?.id).toBe("newer");
  });

  it("漏斗与入选数量自洽", () => {
    const { funnel } = buildForumDigest(raw, { now: NOW });
    expect(funnel.answersScanned).toBe(9);
    expect(funnel.answersInWindow).toBe(7);
    expect(funnel.courseCandidates).toBe(2);
    expect(funnel.platformCandidates).toBe(3);
    expect(funnel.courseSelected + funnel.platformSelected).toBe(2);
  });

  it("课程归档带教学文档备选标记，平台归档明确不进教学文档", () => {
    const digest = buildForumDigest(raw, { now: NOW });
    const courseMd = renderDigestMarkdown(digest, "course");
    const platformMd = renderDigestMarkdown(digest, "platform");
    expect(courseMd).toContain("# 课程精选评论");
    expect(courseMd).toContain("知识库教学文档备选");
    expect(courseMd).toContain(
      "教学文档备选：是（待人工审阅，未纳入正式讲稿）",
    );
    expect(courseMd).toContain("排序过程");
    expect(platformMd).toContain("# 平台精选评论");
    expect(platformMd).toContain("不进入教学文档");
    expect(platformMd).not.toContain("教学文档备选：是");
  });

  it("两个区的归档路径互不覆盖", () => {
    expect(digestSourcePath(NOW, "course")).toBe(
      "knowledge/digests/forum-highlight-course-2026-12-08.md",
    );
    expect(digestTargetPath(NOW, "platform")).toBe(
      "digests/forum-highlight-platform-2026-12-08.md",
    );
  });

  it("窗口内没有候选时给出空结果而不是报错", () => {
    const digest = buildForumDigest(
      {
        scannedAnswers: 1,
        answers: [row("none", "course", 0, "2026-12-07T09:00:00.000Z")],
      },
      { now: NOW },
    );
    expect(digest.highlights.course.entry).toBeNull();
    expect(digest.highlights.course.ranked).toHaveLength(0);
  });
});
