import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  forumDisplayTitle,
  forumExcerpt,
  forumHotScore,
  forumLessonPostId,
  forumRelativeTime,
} from "@/lib/forum-view";
import { CreateForumAnswerSchema } from "@/schemas";

describe("论坛展示规则", () => {
  it("摘要压平换行并在上限处截断", () => {
    expect(forumExcerpt("第一行\n第二行  第三行")).toBe("第一行 第二行 第三行");
    expect(forumExcerpt("一".repeat(20), 10)).toBe("一".repeat(10) + "…");
  });

  it("热榜把回答数看得比单纯浏览数更重，并给新问题一点新鲜度", () => {
    const now = Date.parse("2026-12-07T12:00:00.000Z");
    const discussed = forumHotScore(
      {
        answerCount: 3,
        upvotes: 2,
        views: 20,
        createdAt: "2026-12-07T10:00:00.000Z",
      },
      now,
    );
    const browsed = forumHotScore(
      {
        answerCount: 0,
        upvotes: 0,
        views: 200,
        createdAt: "2026-12-01T10:00:00.000Z",
      },
      now,
    );
    expect(discussed).toBeGreaterThan(browsed);
  });

  it("相对时间按分钟/小时/天分档", () => {
    const now = Date.parse("2026-12-07T12:00:00.000Z");
    expect(forumRelativeTime("2026-12-07T11:59:00.000Z", now)).toBe("1 分钟前");
    expect(forumRelativeTime("2026-12-07T09:00:00.000Z", now)).toBe("3 小时前");
    expect(forumRelativeTime("2026-12-05T12:00:00.000Z", now)).toBe("2 天前");
  });

  it("专属帖的讲名从 wiki 现读，学生提的问题保留自己的标题", () => {
    const names = { "llm-api": "LLM API 入门" };
    expect(
      forumDisplayTitle(
        {
          id: forumLessonPostId("llm-api"),
          title: "本节讨论",
          moduleId: "llm-api",
          isSeed: true,
        },
        names,
      ),
    ).toBe("LLM API 入门 · 本节讨论");
    expect(
      forumDisplayTitle(
        {
          id: "random-id",
          title: "我的提问",
          moduleId: "llm-api",
          isSeed: false,
        },
        names,
      ),
    ).toBe("我的提问");
  });
});

describe("回答字数契约", () => {
  it("接受 1~300 字，拒绝空串与 301 字", () => {
    expect(CreateForumAnswerSchema.safeParse({ body: "一" }).success).toBe(
      true,
    );
    expect(
      CreateForumAnswerSchema.safeParse({ body: "一".repeat(300) }).success,
    ).toBe(true);
    expect(
      CreateForumAnswerSchema.safeParse({ body: "一".repeat(301) }).success,
    ).toBe(false);
    expect(CreateForumAnswerSchema.safeParse({ body: "   " }).success).toBe(
      false,
    );
  });
});

describe("论坛数据层（临时库）", () => {
  const dbPath = path.join(tmpdir(), `ai-forum-test-${process.pid}.db`);
  const previousUrl = process.env.DATABASE_URL;
  let forumDb: typeof import("@/lib/db/forum").forumDb;
  let closeDb: typeof import("@/lib/db/sqlite").closeDb;

  beforeAll(async () => {
    process.env.DATABASE_URL = `file:${dbPath}`;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(dbPath);
    for (const name of ["011_forum.sql", "012_forum_lesson_posts.sql"]) {
      db.exec(
        readFileSync(
          path.resolve(process.cwd(), `src/lib/db/migrations/${name}`),
          "utf8",
        ),
      );
    }
    db.close();
    forumDb = (await import("@/lib/db/forum")).forumDb;
    closeDb = (await import("@/lib/db/sqlite")).closeDb;
  });

  afterAll(() => {
    closeDb();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(dbPath + suffix, { force: true });
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  });

  it("提问 → 列表 → 详情 → 回答 → 赞同/取消，全链路数据自洽", async () => {
    const question = await forumDb.createQuestion({
      studentId: "00000000-0000-4000-8000-000000000001",
      authorName: "测试学生",
      title: "如何验证论坛写入真的落库？",
      body: "我要用一条真实问题走完提问、回答和赞同的完整流程。",
      tags: ["测试", "论坛"],
    });
    expect(question.isSeed).toBe(false);
    expect(question.answerCount).toBe(0);

    const list = await forumDb.list({ tag: "论坛" });
    expect(list.questions.some((item) => item.id === question.id)).toBe(true);
    expect(list.tags.some((item) => item.name === "测试")).toBe(true);

    const answer = await forumDb.createAnswer({
      questionId: question.id,
      studentId: "00000000-0000-4000-8000-000000000001",
      authorName: "测试学生",
      body: "直接查库：问题、回答、赞同三张表的行数与计数必须一致。",
    });
    expect(answer.upvotes).toBe(0);

    const firstVote = await forumDb.toggleVote(answer.id, "voter-1");
    expect(firstVote).toMatchObject({ upvotes: 1, voted: true });
    const secondVote = await forumDb.toggleVote(answer.id, "voter-1");
    expect(secondVote).toMatchObject({ upvotes: 0, voted: false });

    await forumDb.incrementViews(question.id);
    const detail = await forumDb.getDetail(
      question.id,
      "00000000-0000-4000-8000-000000000001",
    );
    expect(detail).toMatchObject({ answerCount: 1, views: 1 });
    expect(detail?.answers[0].upvotes).toBe(0);
    expect(detail?.body).toContain("真实问题");
  });

  it("12 讲各有专属帖；按讲筛选时置顶，新提问归属该讲且不会串到别的讲", async () => {
    const all = await forumDb.list();
    const lessonPosts = all.questions.filter((item) =>
      item.id.startsWith("lesson-"),
    );
    expect(lessonPosts).toHaveLength(12);
    expect(
      lessonPosts.every(
        (item) => item.moduleId === item.id.slice("lesson-".length),
      ),
    ).toBe(true);
    expect(lessonPosts.every((item) => item.isSeed)).toBe(true);

    const before = await forumDb.list({ moduleId: "llm-api" });
    expect(before.questions.map((item) => item.id)).toEqual([
      forumLessonPostId("llm-api"),
    ]);

    const question = await forumDb.createQuestion({
      studentId: "00000000-0000-4000-8000-000000000002",
      authorName: "本节学生",
      title: "这一讲的专用提问怎么落库？",
      body: "我要确认提问带上讲次 id 后，只在这一讲的讨论区里出现。",
      tags: ["测试"],
      moduleId: "llm-api",
    });
    expect(question.moduleId).toBe("llm-api");

    const after = await forumDb.list({ moduleId: "llm-api" });
    expect(after.questions.map((item) => item.id)).toEqual([
      forumLessonPostId("llm-api"),
      question.id,
    ]);
    const other = await forumDb.list({ moduleId: "rag" });
    expect(other.questions.some((item) => item.id === question.id)).toBe(false);
  });
});
