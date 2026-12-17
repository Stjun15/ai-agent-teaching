import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  detectForumImageMime,
  FORUM_IMAGE_MAX_BYTES,
} from "@/lib/forum-images";
import {
  forumDisplayTitle,
  forumExcerpt,
  forumHotScore,
  forumLessonPostId,
  forumRelativeTime,
} from "@/lib/forum-view";
import {
  CreateForumAnswerSchema,
  CreateForumCommentSchema,
  CreateForumQuestionSchema,
} from "@/schemas";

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

describe("评论字数与层级契约", () => {
  it("接受 1~200 字，拒绝空串与 201 字", () => {
    expect(CreateForumCommentSchema.safeParse({ body: "一" }).success).toBe(
      true,
    );
    expect(
      CreateForumCommentSchema.safeParse({ body: "一".repeat(200) }).success,
    ).toBe(true);
    expect(
      CreateForumCommentSchema.safeParse({ body: "一".repeat(201) }).success,
    ).toBe(false);
    expect(CreateForumCommentSchema.safeParse({ body: "  " }).success).toBe(
      false,
    );
  });

  it("parentId 可空、可指向顶层评论；空串被拒", () => {
    expect(
      CreateForumCommentSchema.safeParse({ body: "评论", parentId: null })
        .success,
    ).toBe(true);
    expect(
      CreateForumCommentSchema.safeParse({
        body: "回复",
        parentId: "comment-id",
      }).success,
    ).toBe(true);
    expect(
      CreateForumCommentSchema.safeParse({ body: "回复", parentId: "" })
        .success,
    ).toBe(false);
  });
});

describe("论坛图片契约与校验", () => {
  it("按文件头识别四种位图，拒绝伪装成图片的 HTML/SVG", () => {
    expect(
      detectForumImageMime(
        new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
    ).toBe("image/png");
    expect(detectForumImageMime(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      "image/jpeg",
    );
    expect(
      detectForumImageMime(
        new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61]),
      ),
    ).toBe("image/gif");
    expect(
      detectForumImageMime(
        new Uint8Array([
          0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50,
        ]),
      ),
    ).toBe("image/webp");
    expect(
      detectForumImageMime(new TextEncoder().encode("<svg onload=alert(1)>")),
    ).toBeNull();
    expect(detectForumImageMime(new Uint8Array([0x89, 0x50]))).toBeNull();
  });

  it("单张上限 2MB，提问与回答都最多带 3 张且 id 必须是 uuid", () => {
    expect(FORUM_IMAGE_MAX_BYTES).toBe(2 * 1024 * 1024);
    const base = {
      title: "一个合法的问题标题",
      body: "这是一段足够长的问题描述。",
    };
    expect(
      CreateForumQuestionSchema.safeParse({
        ...base,
        imageIds: ["00000000-0000-4000-8000-000000000001"],
      }).success,
    ).toBe(true);
    expect(
      CreateForumQuestionSchema.safeParse({
        ...base,
        imageIds: ["../etc/passwd"],
      }).success,
    ).toBe(false);
    expect(
      CreateForumQuestionSchema.safeParse({
        ...base,
        imageIds: Array(4).fill("00000000-0000-4000-8000-000000000001"),
      }).success,
    ).toBe(false);
    expect(
      CreateForumAnswerSchema.safeParse({ body: "回答", imageIds: [] }).success,
    ).toBe(true);
  });
});

describe("论坛数据层（临时库）", () => {
  const dbPath = path.join(tmpdir(), `ai-forum-test-${process.pid}.db`);
  const previousUrl = process.env.DATABASE_URL;
  let forumDb: typeof import("@/lib/db/forum").forumDb;
  let forumImageDb: typeof import("@/lib/db/forum-images").forumImageDb;
  let closeDb: typeof import("@/lib/db/sqlite").closeDb;

  beforeAll(async () => {
    process.env.DATABASE_URL = `file:${dbPath}`;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(dbPath);
    for (const name of [
      "011_forum.sql",
      "012_forum_lesson_posts.sql",
      "013_forum_images.sql",
      "014_forum_areas.sql",
      "021_forum_comments.sql",
    ]) {
      db.exec(
        readFileSync(
          path.resolve(process.cwd(), `src/lib/db/migrations/${name}`),
          "utf8",
        ),
      );
    }
    db.close();
    forumDb = (await import("@/lib/db/forum")).forumDb;
    forumImageDb = (await import("@/lib/db/forum-images")).forumImageDb;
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

  it("论坛分为课程/平台/闲聊三区，筛选互斥且专属帖只在课程区", async () => {
    const platform = await forumDb.createQuestion({
      studentId: "00000000-0000-4000-8000-000000000001",
      authorName: "分区测试",
      title: "平台讨论区的提问应该只出现在平台区",
      body: "验证 area 字段随提问落库，并且列表筛选能按分区互斥。",
      tags: ["分区测试"],
      area: "platform",
    });
    const chat = await forumDb.createQuestion({
      studentId: "00000000-0000-4000-8000-000000000001",
      authorName: "分区测试",
      title: "闲聊区的提问不会混进课程区",
      body: "验证闲聊区的内容不参与课程讨论与精选。",
      tags: ["分区测试"],
      area: "chat",
    });

    expect(platform.area).toBe("platform");
    expect(chat.area).toBe("chat");

    const courseList = await forumDb.list({ area: "course" });
    const platformList = await forumDb.list({ area: "platform" });
    const chatList = await forumDb.list({ area: "chat" });
    expect(courseList.questions.some((item) => item.id === platform.id)).toBe(
      false,
    );
    expect(platformList.questions.some((item) => item.id === chat.id)).toBe(
      false,
    );
    expect(chatList.questions.some((item) => item.id === chat.id)).toBe(true);
    expect(
      platformList.questions.filter((item) => item.id.startsWith("lesson-")),
    ).toHaveLength(0);
    expect(
      courseList.questions.filter((item) => item.id.startsWith("lesson-")),
    ).toHaveLength(12);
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

  it("回答下评论可发布、可楼中楼回复、可赞同，且只保留两层", async () => {
    const studentId = "00000000-0000-4000-8000-000000000005";
    const question = await forumDb.createQuestion({
      studentId,
      authorName: "评论测试",
      title: "评论与回复是否真的落库？",
      body: "验证评论挂在回答下、回复只做两层、赞同计数与投票行一致。",
      tags: [],
    });
    const answer = await forumDb.createAnswer({
      questionId: question.id,
      studentId,
      authorName: "评论测试",
      body: "这条回答用来承载评论，看看楼中楼与赞同是否会串到别的回答。",
    });

    const comment = await forumDb.createComment({
      answerId: answer.id,
      studentId,
      authorName: "评论者甲",
      body: "这是对回答的第一条评论。",
    });
    expect(comment.parentId).toBeNull();
    expect(comment.upvotes).toBe(0);

    const reply = await forumDb.createComment({
      answerId: answer.id,
      parentId: comment.id,
      studentId,
      authorName: "评论者乙",
      body: "这是对评论的回复。",
    });
    expect(reply.parentId).toBe(comment.id);

    // 对「回复」再回复：仓库层拉平到同一顶层评论，不出现第三层。
    const flattened = await forumDb.createComment({
      answerId: answer.id,
      parentId: reply.id,
      studentId,
      authorName: "评论者丙",
      body: "对回复再回复，应该仍挂在顶层评论下。",
    });
    expect(flattened.parentId).toBe(comment.id);

    // 跨回答挂 parent：静默降级为顶层评论，不把评论挂到别的回答。
    const otherAnswer = await forumDb.createAnswer({
      questionId: question.id,
      studentId,
      authorName: "评论测试",
      body: "另一条回答，用来验证跨回答的 parentId 不会串。",
    });
    const cross = await forumDb.createComment({
      answerId: otherAnswer.id,
      parentId: comment.id,
      studentId,
      authorName: "评论者丁",
      body: "这条本想挂到别的回答的评论下。",
    });
    expect(cross.parentId).toBeNull();

    const firstVote = await forumDb.toggleCommentVote(comment.id, "voter-1");
    expect(firstVote).toMatchObject({ upvotes: 1, voted: true });
    const secondVote = await forumDb.toggleCommentVote(comment.id, "voter-1");
    expect(secondVote).toMatchObject({ upvotes: 0, voted: false });
    expect(
      await forumDb.toggleCommentVote("no-such-comment", "voter-1"),
    ).toBeNull();

    const detail = await forumDb.getDetail(question.id, studentId);
    const saved = detail?.answers.find((item) => item.id === answer.id);
    expect(saved?.comments.map((item) => item.id)).toEqual([
      comment.id,
      reply.id,
      flattened.id,
    ]);
    expect(saved?.comments[0].upvotes).toBe(0);
  });

  it("评论仅作者可删；删顶层评论会连同回复与赞同一起清理", async () => {
    const authorId = "00000000-0000-4000-8000-000000000006";
    const otherId = "00000000-0000-4000-8000-000000000007";
    const question = await forumDb.createQuestion({
      studentId: authorId,
      authorName: "删除测试",
      title: "评论删除后数据是否真的清掉？",
      body: "验证只有作者能删、删顶层连回复一起删、赞同行不残留。",
      tags: [],
    });
    const answer = await forumDb.createAnswer({
      questionId: question.id,
      studentId: authorId,
      authorName: "删除测试",
      body: "这条回答用来挂评论，验证删除的归属与级联。",
    });
    const comment = await forumDb.createComment({
      answerId: answer.id,
      studentId: authorId,
      authorName: "作者甲",
      body: "顶层评论，稍后由作者本人删除。",
    });
    const reply = await forumDb.createComment({
      answerId: answer.id,
      parentId: comment.id,
      studentId: otherId,
      authorName: "回复者乙",
      body: "挂在顶层评论下的回复，应随顶层一起被删。",
    });

    // canDelete 是查看者相对的：作者看到 true，其他人看到 false。
    const asAuthor = await forumDb.getDetail(question.id, authorId);
    const authorComments =
      asAuthor?.answers.find((item) => item.id === answer.id)?.comments ?? [];
    expect(
      authorComments.find((item) => item.id === comment.id)?.canDelete,
    ).toBe(true);
    const asOther = await forumDb.getDetail(question.id, otherId);
    const otherComments =
      asOther?.answers.find((item) => item.id === answer.id)?.comments ?? [];
    expect(
      otherComments.find((item) => item.id === comment.id)?.canDelete,
    ).toBe(false);

    // 非作者不能删，评论原样保留；不存在的评论返回 not_found。
    expect(await forumDb.deleteComment(comment.id, otherId)).toEqual({
      status: "forbidden",
    });
    expect(await forumDb.deleteComment("no-such-comment", authorId)).toEqual({
      status: "not_found",
    });
    const stillThere = await forumDb.getDetail(question.id, authorId);
    expect(
      stillThere?.answers
        .find((item) => item.id === answer.id)
        ?.comments.map((item) => item.id),
    ).toEqual([comment.id, reply.id]);

    // 先给评论点个赞，删除后投票行不应残留（再点赞应返回 null）。
    await forumDb.toggleCommentVote(comment.id, "voter-2");
    expect(await forumDb.deleteComment(comment.id, authorId)).toEqual({
      status: "deleted",
      deletedIds: [comment.id, reply.id],
    });
    expect(await forumDb.toggleCommentVote(comment.id, "voter-2")).toBeNull();
    const afterDelete = await forumDb.getDetail(question.id, authorId);
    expect(
      afterDelete?.answers.find((item) => item.id === answer.id)?.comments,
    ).toEqual([]);

    // 只删回复时顶层评论保留，其余回复不受影响。
    const root = await forumDb.createComment({
      answerId: answer.id,
      studentId: authorId,
      authorName: "作者甲",
      body: "新的顶层评论，用来验证只删回复的场景。",
    });
    const replyToKeep = await forumDb.createComment({
      answerId: answer.id,
      parentId: root.id,
      studentId: authorId,
      authorName: "作者甲",
      body: "这条回复保留。",
    });
    const replyToDelete = await forumDb.createComment({
      answerId: answer.id,
      parentId: root.id,
      studentId: authorId,
      authorName: "作者甲",
      body: "这条回复要被删掉。",
    });
    expect(await forumDb.deleteComment(replyToDelete.id, authorId)).toEqual({
      status: "deleted",
      deletedIds: [replyToDelete.id],
    });
    const remaining = await forumDb.getDetail(question.id, authorId);
    expect(
      remaining?.answers
        .find((item) => item.id === answer.id)
        ?.comments.map((item) => item.id),
    ).toEqual([root.id, replyToKeep.id]);
  });

  it("回答仅作者可删；删除回答连带清理评论、赞同与图片", async () => {
    const authorId = "00000000-0000-4000-8000-000000000008";
    const otherId = "00000000-0000-4000-8000-000000000009";
    const question = await forumDb.createQuestion({
      studentId: authorId,
      authorName: "回答删除测试",
      title: "删除自己的回答后，评论与赞同是否一起清掉？",
      body: "验证回答的归属判断，以及删回答时的级联清理。",
      tags: [],
    });
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 8, 7,
    ]);
    const image = forumImageDb.create(authorId, png);
    const answer = await forumDb.createAnswer({
      questionId: question.id,
      studentId: authorId,
      authorName: "回答者甲",
      body: "带一张图与若干评论的回答，稍后由作者本人删除。",
      imageIds: [image.id],
    });
    const comment = await forumDb.createComment({
      answerId: answer.id,
      studentId: otherId,
      authorName: "评论者乙",
      body: "回答下的一条评论，应随回答一起被删。",
    });
    const reply = await forumDb.createComment({
      answerId: answer.id,
      parentId: comment.id,
      studentId: otherId,
      authorName: "评论者乙",
      body: "评论下的回复，同样随回答一起被删。",
    });
    await forumDb.toggleVote(answer.id, otherId);
    await forumDb.toggleCommentVote(comment.id, otherId);

    // canDelete 是查看者相对的：作者看到 true，其他人看到 false。
    const asAuthor = await forumDb.getDetail(question.id, authorId);
    expect(
      asAuthor?.answers.find((item) => item.id === answer.id)?.canDelete,
    ).toBe(true);
    const asOther = await forumDb.getDetail(question.id, otherId);
    expect(
      asOther?.answers.find((item) => item.id === answer.id)?.canDelete,
    ).toBe(false);

    // 非作者不能删，回答原样保留；不存在的回答返回 not_found。
    expect(await forumDb.deleteAnswer(answer.id, otherId)).toEqual({
      status: "forbidden",
    });
    expect(await forumDb.deleteAnswer("no-such-answer", authorId)).toEqual({
      status: "not_found",
    });
    const stillThere = await forumDb.getDetail(question.id, authorId);
    expect(stillThere?.answers.some((item) => item.id === answer.id)).toBe(
      true,
    );

    expect(await forumDb.deleteAnswer(answer.id, authorId)).toEqual({
      status: "deleted",
      answerId: answer.id,
      deletedCommentIds: [comment.id, reply.id],
    });
    const afterDelete = await forumDb.getDetail(question.id, authorId);
    expect(afterDelete?.answerCount).toBe(0);
    expect(afterDelete?.answers.some((item) => item.id === answer.id)).toBe(
      false,
    );
    // 评论、回答赞同、图片都不残留：再投票返回 null，图片不再可读。
    expect(await forumDb.toggleVote(answer.id, otherId)).toBeNull();
    expect(await forumDb.toggleCommentVote(comment.id, otherId)).toBeNull();
    expect(forumImageDb.getBound(image.id)).toBeNull();
  });

  it("三个分区的列表筛选互斥，且都从迁移种子拿到内容", async () => {
    const course = await forumDb.list({ area: "course" });
    const platform = await forumDb.list({ area: "platform" });
    const chat = await forumDb.list({ area: "chat" });
    expect(course.questions.length).toBeGreaterThan(0);
    expect(platform.questions.length).toBeGreaterThan(0);
    expect(chat.questions.length).toBeGreaterThan(0);
    expect(course.questions.every((item) => item.area === "course")).toBe(true);
    expect(platform.questions.every((item) => item.area === "platform")).toBe(
      true,
    );
    expect(chat.questions.every((item) => item.area === "chat")).toBe(true);
  });

  it("图片先上传为待绑定；发帖同事务绑定，未绑定时读不到", async () => {
    const studentId = "00000000-0000-4000-8000-000000000003";
    const png = new Uint8Array([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3,
    ]);
    const image = forumImageDb.create(studentId, png);
    expect(image.mime).toBe("image/png");
    expect(forumImageDb.getBound(image.id)).toBeNull();

    const question = await forumDb.createQuestion({
      studentId,
      authorName: "图片学生",
      title: "这张截图应该随问题一起保存",
      body: "把报错截图附上，验证图片与正文同事务落库。",
      tags: [],
      imageIds: [image.id],
    });
    expect(question.imageCount).toBe(1);
    expect(forumImageDb.getBound(image.id)?.bytes.length).toBe(png.length);

    const detail = await forumDb.getDetail(question.id, studentId);
    expect(detail?.images.map((item) => item.id)).toEqual([image.id]);

    // 同一张图不能被第二次提问复用：事务回滚，问题也不该留下。
    const title = "这条问题应当因图片被占用而回滚";
    await expect(
      forumDb.createQuestion({
        studentId,
        authorName: "图片学生",
        title,
        body: "复用已经绑定的图片 id，期望整条写入回滚。",
        tags: [],
        imageIds: [image.id],
      }),
    ).rejects.toThrow();
    const after = await forumDb.list({ query: title });
    expect(after.questions).toHaveLength(0);
  });

  it("回答附图随回答落库，并在详情里返回给读者", async () => {
    const studentId = "00000000-0000-4000-8000-000000000004";
    const jpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 1]);
    const image = forumImageDb.create(studentId, jpeg);
    const question = await forumDb.createQuestion({
      studentId,
      authorName: "回答学生",
      title: "回答里的截图是否能正确显示？",
      body: "我想在回答里附一张图，验证详情接口的图片字段。",
      tags: [],
    });
    const answer = await forumDb.createAnswer({
      questionId: question.id,
      studentId,
      authorName: "回答学生",
      body: "按控制台截图一步步看，确实能定位到渲染异常。",
      imageIds: [image.id],
    });
    expect(answer.images.map((item) => item.id)).toEqual([image.id]);
    const detail = await forumDb.getDetail(question.id, studentId);
    expect(detail?.answers[0].images.map((item) => item.id)).toEqual([
      image.id,
    ]);
  });
});
