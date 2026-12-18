import { readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import {
  buildForumDigest,
  digestRules,
  rankByUpvotes,
  renderDigestMarkdown,
  SELECTION_RULE_PLAIN,
  SELECTION_RULE_WITH_FEEDBACK,
  type DigestAnswerRow,
} from "@/lib/forum-digest";

function row(id: string, upvotes: number, createdAt: string): DigestAnswerRow {
  return {
    id,
    questionId: `q-${id}`,
    questionTitle: `问题 ${id}`,
    area: "course",
    body: "正文",
    authorName: "作者",
    upvotes,
    createdAt,
    questionAnswerCount: 1,
    questionViews: 10,
  };
}

describe("采纳反馈调权（纯规则）", () => {
  const older = row("a", 3, "2026-12-10T10:00:00.000Z");
  const newer = row("b", 3, "2026-12-12T10:00:00.000Z");
  const higher = row("c", 5, "2026-12-09T10:00:00.000Z");

  it("赞数不同时反馈不盖过赞数，最高赞承诺不变", () => {
    const ranked = rankByUpvotes(
      [older, higher],
      [{ questionId: older.questionId, score: 9, samples: 3 }],
    );
    expect(ranked.map((item) => item.id)).toEqual(["c", "a"]);
  });

  it("赞数相同时正反馈的问题优先于更新的问题", () => {
    const ranked = rankByUpvotes(
      [older, newer],
      [{ questionId: older.questionId, score: 2, samples: 2 }],
    );
    expect(ranked.map((item) => item.id)).toEqual(["a", "b"]);
  });

  it("无反馈时退回原规则：同赞取新", () => {
    expect(rankByUpvotes([older, newer]).map((item) => item.id)).toEqual([
      "b",
      "a",
    ]);
  });

  it("规则回显随反馈切换，判据里写出净分", () => {
    expect(digestRules([]).selectionRule).toBe(SELECTION_RULE_PLAIN);
    expect(
      digestRules([{ questionId: "q-a", score: 2, samples: 2 }]).selectionRule,
    ).toBe(SELECTION_RULE_WITH_FEEDBACK);

    const digest = buildForumDigest(
      { scannedAnswers: 2, answers: [older, newer] },
      {
        now: Date.parse("2026-12-13T00:00:00.000Z"),
        feedback: [{ questionId: older.questionId, score: 2, samples: 2 }],
      },
    );
    expect(digest.highlights.course.entry?.id).toBe("a");
    expect(digest.highlights.course.entry?.criteria).toContain(
      "历史反馈净分 +2（同赞时优先）",
    );
    expect(digest.feedback.course.total).toBe(0);
  });

  it("归档 Markdown 带历史建议与采纳情况", () => {
    const digest = buildForumDigest(
      { scannedAnswers: 1, answers: [older] },
      { now: Date.parse("2026-12-13T00:00:00.000Z") },
    );
    const md = renderDigestMarkdown(digest, "course", [
      {
        title: "补一个可运行的最小示例",
        target: "第 3 讲",
        status: "adopted",
        effect: "improved",
        answerId: "a",
        createdAt: "2026-12-11T10:00:00.000Z",
      },
    ]);
    expect(md).toContain("## 历史建议与采纳情况");
    expect(md).toContain("已采纳（有改善）：补一个可运行的最小示例");
    expect(renderDigestMarkdown(digest, "course")).toContain("暂无采纳反馈");
  });
});

describe("采纳反馈数据层（临时库）", () => {
  const dbPath = path.join(tmpdir(), `ai-feedback-test-${process.pid}.db`);
  const previousUrl = process.env.DATABASE_URL;
  let digestFeedbackDb: typeof import("@/lib/db/digest-feedback").digestFeedbackDb;
  let closeDb: typeof import("@/lib/db/sqlite").closeDb;

  beforeAll(async () => {
    process.env.DATABASE_URL = `file:${dbPath}`;
    const { DatabaseSync } = await import("node:sqlite");
    const db = new DatabaseSync(dbPath);
    db.exec(
      readFileSync(
        path.resolve(
          process.cwd(),
          "src/lib/db/migrations/022_digest_feedback.sql",
        ),
        "utf8",
      ),
    );
    db.close();
    digestFeedbackDb = (await import("@/lib/db/digest-feedback"))
      .digestFeedbackDb;
    closeDb = (await import("@/lib/db/sqlite")).closeDb;
  });

  afterAll(() => {
    closeDb();
    for (const suffix of ["", "-wal", "-shm"])
      rmSync(dbPath + suffix, { force: true });
    if (previousUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = previousUrl;
  });

  it("同一人同一回复同一建议只留一条，重复点击是改主意", async () => {
    const input = {
      answerId: "a-1",
      questionId: "q-1",
      kind: "course" as const,
      studentId: "s-1",
      status: "adopted" as const,
      effect: "improved" as const,
      suggestionTitle: "补示例",
      target: "第 3 讲",
    };
    const first = await digestFeedbackDb.upsert(input);
    const second = await digestFeedbackDb.upsert({
      ...input,
      status: "rejected",
      effect: null,
    });
    expect(second.id).toBe(first.id);
    expect(second.status).toBe("rejected");

    const summary = await digestFeedbackDb.summary("course");
    expect(summary).toMatchObject({ adopted: 0, rejected: 1, total: 1 });
    expect(summary.lastAt).toBeTruthy();
  });

  it("按问题聚合净反馈，负分不进排序信号", async () => {
    await digestFeedbackDb.upsert({
      answerId: "a-2",
      questionId: "q-2",
      kind: "platform",
      studentId: "s-1",
      status: "adopted",
      effect: null,
      suggestionTitle: "补入口",
      target: "论坛页",
    });
    await digestFeedbackDb.upsert({
      answerId: "a-3",
      questionId: "q-3",
      kind: "platform",
      studentId: "s-1",
      status: "rejected",
      effect: null,
      suggestionTitle: "改按钮",
      target: "登录页",
    });
    const signals = await digestFeedbackDb.signals("2000-01-01T00:00:00.000Z");
    expect(signals).toHaveLength(1);
    expect(signals[0]).toMatchObject({
      questionId: "q-2",
      score: 1,
      samples: 1,
    });

    const history = await digestFeedbackDb.listRecent("platform", 5);
    expect(history.map((item) => item.status)).toEqual(["rejected", "adopted"]);
  });
});
