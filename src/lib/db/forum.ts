/**
 * 论坛的数据访问
 *
 * 与其余 repository 同构：只经 `@/lib/db` 出口被上层引用，SQL 里的驱动细节
 * 留在 sqlite.ts。本文件负责三件事：
 *   1. 问题 / 回答 / 赞同的读写；
 *   2. 派生字段（回答数、总赞数、是否已赞）在 SQL 里算好，页面不再二次请求；
 *   3. 赞同的增删与计数维护放在同一事务里 —— 裸计数和投票表一旦不同步，
 *      界面上就会出现「已赞但数字没变」这类最难查的 bug。
 *
 * 所有方法写成 async 是为了与其余 repository 的调用方式一致（见 students.ts），
 * 尽管 node:sqlite 本身是同步的。
 */

import { forumHotScore, forumLessonPostId } from "@/lib/forum-view";
import { forumImageDb } from "./forum-images";
import type {
  ForumAnswer,
  ForumArea,
  ForumComment,
  ForumCommentVoteResult,
  ForumListResponse,
  ForumQuestionDetail,
  ForumQuestionSummary,
  ForumTagStat,
  ForumVoteResult,
} from "@/schemas";

import {
  asBool,
  asNumber,
  asString,
  newId,
  parseJson,
  toJson,
  type Row,
} from "./helpers";
import { getDb } from "./sqlite";

interface QuestionRow extends Row {
  id: string;
  author_name: string;
  title: string;
  body: string;
  tags: string;
  view_count: number;
  is_seed: number;
  /** 012 迁移加入；NULL = 不限定讲次。 */
  module_id: string | null;
  /** 014 迁移加入：课程 / 平台 / 闲聊。 */
  area: string;
  created_at: string;
  updated_at: string;
  answer_count: number;
  total_upvotes: number;
  image_count: number;
}

const QUESTION_SELECT = `
  SELECT q.*,
         (SELECT COUNT(*) FROM forum_answers a WHERE a.question_id = q.id) AS answer_count,
         (SELECT COALESCE(SUM(a.upvotes), 0) FROM forum_answers a WHERE a.question_id = q.id) AS total_upvotes,
         (SELECT COUNT(*) FROM forum_images i WHERE i.question_id = q.id) AS image_count
  FROM forum_questions q
`;

function mapSummary(row: QuestionRow): ForumQuestionSummary {
  return {
    id: asString(row.id),
    title: asString(row.title),
    excerpt: asString(row.body).replace(/\s+/g, " ").trim(),
    tags: parseJson<string[]>(row.tags, []),
    authorName: asString(row.author_name),
    createdAt: asString(row.created_at),
    answerCount: asNumber(row.answer_count),
    upvotes: asNumber(row.total_upvotes),
    views: asNumber(row.view_count),
    isSeed: asBool(row.is_seed),
    moduleId: row.module_id == null ? null : asString(row.module_id),
    area: asString(row.area) as ForumArea,
    imageCount: asNumber(row.image_count),
  };
}

function mapAnswer(row: Row, viewerId: string): ForumAnswer {
  return {
    id: asString(row.id),
    authorName: asString(row.author_name),
    body: asString(row.body),
    images: [],
    upvotes: asNumber(row.upvotes),
    voted: asBool(row.voted),
    // author_id 不下发到前端，只折算成「当前查看者能否删除」。
    canDelete: asString(row.author_id) === viewerId,
    createdAt: asString(row.created_at),
    comments: [],
  };
}

function mapComment(row: Row, viewerId: string): ForumComment {
  return {
    id: asString(row.id),
    answerId: asString(row.answer_id),
    parentId: row.parent_id == null ? null : asString(row.parent_id),
    authorName: asString(row.author_name),
    body: asString(row.body),
    upvotes: asNumber(row.upvotes),
    voted: asBool(row.voted),
    // author_id 不下发到前端，只折算成「当前查看者能否删除」。
    canDelete: asString(row.author_id) === viewerId,
    createdAt: asString(row.created_at),
  };
}

export interface ForumListOptions {
  sort?: "new" | "hot";
  tag?: string;
  query?: string;
  /** 只看某一讲的讨论；不传 = 全部分区。 */
  moduleId?: string;
  /** 讨论区；不传 = 不限分区。 */
  area?: ForumArea;
}

export interface ForumQuestionSeed {
  studentId: string;
  authorName: string;
  title: string;
  body: string;
  tags: string[];
  moduleId?: string | null;
  /** 缺省课程讨论区；路由层总是显式传入当前分区。 */
  area?: ForumArea;
  imageIds?: readonly string[];
}

export interface ForumAnswerSeed {
  studentId: string;
  authorName: string;
  questionId: string;
  body: string;
  imageIds?: readonly string[];
}

export interface ForumCommentSeed {
  studentId: string;
  authorName: string;
  answerId: string;
  /** 非空 = 回复某条顶层评论；repository 会校验它属于同一回答且本身是顶层。 */
  parentId?: string | null;
  body: string;
}

/** 删除评论的结果：不存在 / 不是作者 / 已删除（附被删 id 列表）。 */
export type DeleteForumCommentOutcome =
  | { status: "deleted"; deletedIds: string[] }
  | { status: "not_found" }
  | { status: "forbidden" };

/** 删除回答的结果：不存在 / 不是作者 / 已删除（附被连带清掉的评论 id）。 */
export type DeleteForumAnswerOutcome =
  | { status: "deleted"; answerId: string; deletedCommentIds: string[] }
  | { status: "not_found" }
  | { status: "forbidden" };

export const forumDb = {
  /**
   * 问题列表 + 标签云。筛选在内存里做：论坛当前规模是几十条，
   * 把「标签 JSON 的 LIKE 匹配」这种容易踩转义坑的 SQL 换成明确的字符串比较，
   * 比省一次全表扫描更值。
   */
  async list(options: ForumListOptions = {}): Promise<ForumListResponse> {
    const rows = getDb().prepare(QUESTION_SELECT).all() as QuestionRow[];
    const all = rows.map(mapSummary);

    const tag = options.tag?.trim();
    const query = options.query?.trim().toLocaleLowerCase();
    const filtered = all.filter((question) => {
      if (options.moduleId && question.moduleId !== options.moduleId)
        return false;
      if (options.area && question.area !== options.area) return false;
      // 课程区只展示归属某一讲的帖：提问表单本就强制选讲次，
      // 不带讲次的历史种子帖不再单独成组，直接在这里过滤，
      // 让列表 / 总数 / 标签云口径一致（详情页与精选仍可访问这些帖）。
      if (options.area === "course" && !options.moduleId && !question.moduleId)
        return false;
      if (tag && !question.tags.includes(tag)) return false;
      if (!query) return true;
      const haystack = [question.title, question.excerpt, ...question.tags]
        .join(" ")
        .toLocaleLowerCase();
      return haystack.includes(query);
    });

    const sort = options.sort === "hot" ? "hot" : "new";
    // 这一讲的专属帖始终置顶：它是入口，不是按时间排的一条普通讨论。
    const pinnedId = options.moduleId
      ? forumLessonPostId(options.moduleId)
      : null;
    filtered.sort((a, b) => {
      if (pinnedId && a.id !== b.id) {
        const aPinned = a.id === pinnedId ? 1 : 0;
        const bPinned = b.id === pinnedId ? 1 : 0;
        if (aPinned !== bPinned) return bPinned - aPinned;
      }
      return sort === "hot"
        ? forumHotScore(b) - forumHotScore(a) ||
            b.createdAt.localeCompare(a.createdAt)
        : b.createdAt.localeCompare(a.createdAt);
    });

    // 标签云跟着当前筛选走：按讲看时，不该出现别的讲才有的问题标签。
    const tagCounts = new Map<string, number>();
    for (const question of filtered) {
      for (const name of question.tags) {
        tagCounts.set(name, (tagCounts.get(name) ?? 0) + 1);
      }
    }
    const tags: ForumTagStat[] = [...tagCounts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .map(([name, count]) => ({ name, count }));

    return { questions: filtered, tags, total: filtered.length };
  },

  /** 详情。不含 views 自增 —— 自增由 incrementViews 单独控制，避免重复请求重复计数。 */
  async getDetail(
    id: string,
    viewerId: string,
  ): Promise<ForumQuestionDetail | null> {
    const row = getDb()
      .prepare(`${QUESTION_SELECT} WHERE q.id = ? LIMIT 1`)
      .get(id) as QuestionRow | undefined;
    if (!row) return null;

    const answers = getDb()
      .prepare(
        `SELECT a.*,
                EXISTS(SELECT 1 FROM forum_votes v
                       WHERE v.answer_id = a.id AND v.student_id = ?) AS voted
         FROM forum_answers a
         WHERE a.question_id = ?
         ORDER BY a.upvotes DESC, a.created_at ASC`,
      )
      .all(viewerId, id) as Row[];

    const answerIds = answers.map((answer) => asString(answer.id));
    const answerImages = forumImageDb.listByAnswers(answerIds);

    // 评论按回答分组一次查回，避免「N 条回答各查一次评论」的 N+1。
    const commentRows = answerIds.length
      ? (getDb()
          .prepare(
            `SELECT c.*,
                    EXISTS(SELECT 1 FROM forum_comment_votes v
                           WHERE v.comment_id = c.id AND v.student_id = ?) AS voted
             FROM forum_comments c
             WHERE c.answer_id IN (${answerIds.map(() => "?").join(",")})
             ORDER BY c.created_at ASC, c.rowid ASC`,
          )
          .all(viewerId, ...answerIds) as Row[])
      : [];
    const commentsByAnswer = new Map<string, ForumComment[]>();
    for (const row of commentRows) {
      const comment = mapComment(row, viewerId);
      const list = commentsByAnswer.get(comment.answerId) ?? [];
      list.push(comment);
      commentsByAnswer.set(comment.answerId, list);
    }

    const detail = mapSummary(row);

    return {
      id: detail.id,
      title: detail.title,
      tags: detail.tags,
      authorName: detail.authorName,
      createdAt: detail.createdAt,
      answerCount: detail.answerCount,
      upvotes: detail.upvotes,
      views: detail.views,
      isSeed: detail.isSeed,
      moduleId: detail.moduleId,
      area: detail.area,
      body: asString(row.body),
      images: forumImageDb.listByQuestion(id),
      answers: answers.map((answer) => ({
        ...mapAnswer(answer, viewerId),
        images: answerImages.get(asString(answer.id)) ?? [],
        comments: commentsByAnswer.get(asString(answer.id)) ?? [],
      })),
    };
  },

  /** 详情页首次打开时记一次浏览。 */
  async incrementViews(id: string): Promise<void> {
    getDb()
      .prepare(
        "UPDATE forum_questions SET view_count = view_count + 1 WHERE id = ?",
      )
      .run(id);
  },

  async createQuestion(seed: ForumQuestionSeed): Promise<ForumQuestionSummary> {
    const db = getDb();
    const id = newId();
    const now = new Date().toISOString();

    // 帖子行与图片绑定必须同生共死：图片校验失败时回滚，否则会留下
    // 「问题存在但附件消失」这种用户无法自己修复的半成品。
    db.exec("BEGIN");
    try {
      db.prepare(
        `INSERT INTO forum_questions
           (id, author_id, author_name, title, body, tags, view_count, is_seed, module_id, area, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, 0, 0, ?, ?, ?, ?)`,
      ).run(
        id,
        seed.studentId,
        seed.authorName,
        seed.title,
        seed.body,
        toJson(seed.tags),
        seed.moduleId ?? null,
        seed.area ?? "course",
        now,
        now,
      );
      forumImageDb.attach(seed.imageIds ?? [], seed.studentId, {
        questionId: id,
      });
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    return {
      id,
      title: seed.title,
      excerpt: seed.body.replace(/\s+/g, " ").trim(),
      tags: seed.tags,
      authorName: seed.authorName,
      createdAt: now,
      answerCount: 0,
      upvotes: 0,
      views: 0,
      isSeed: false,
      moduleId: seed.moduleId ?? null,
      area: seed.area ?? "course",
      imageCount: (seed.imageIds ?? []).length,
    };
  },

  async createAnswer(seed: ForumAnswerSeed): Promise<ForumAnswer> {
    const db = getDb();
    const question = db
      .prepare("SELECT id FROM forum_questions WHERE id = ?")
      .get(seed.questionId);
    if (!question) throw new Error("问题不存在或已被删除。");

    const id = newId();
    const now = new Date().toISOString();
    db.exec("BEGIN");
    try {
      db.prepare(
        `INSERT INTO forum_answers
           (id, question_id, author_id, author_name, body, upvotes, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 0, ?, ?)`,
      ).run(
        id,
        seed.questionId,
        seed.studentId,
        seed.authorName,
        seed.body,
        now,
        now,
      );
      forumImageDb.attach(seed.imageIds ?? [], seed.studentId, {
        answerId: id,
      });
      db.exec("COMMIT");
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }

    const images = forumImageDb.listByAnswers([id]).get(id) ?? [];
    return {
      id,
      authorName: seed.authorName,
      body: seed.body,
      images,
      upvotes: 0,
      voted: false,
      canDelete: true,
      createdAt: now,
      comments: [],
    };
  },

  /**
   * 给回答写评论。只做两层：parentId 指向的必须是同一回答下的顶层评论，
   * 否则一律按「直接评论回答」处理（parentId 置 null）—— 既挡住跨回答乱挂，
   * 也避免第三层嵌套。回答不存在时抛错，由路由映射成 404。
   */
  async createComment(seed: ForumCommentSeed): Promise<ForumComment> {
    const db = getDb();
    const answer = db
      .prepare("SELECT id FROM forum_answers WHERE id = ?")
      .get(seed.answerId);
    if (!answer) throw new Error("回答不存在或已被删除。");

    let parentId: string | null = null;
    if (seed.parentId) {
      const parent = db
        .prepare(
          "SELECT id, parent_id FROM forum_comments WHERE id = ? AND answer_id = ?",
        )
        .get(seed.parentId, seed.answerId) as
        { id: string; parent_id: string | null } | undefined;
      // 只挂到顶层评论；指向一条回复时拉平到它所在的顶层，全程不出现第三层。
      if (parent) {
        parentId = parent.parent_id == null ? parent.id : parent.parent_id;
      }
    }

    const id = newId();
    const now = new Date().toISOString();
    db.prepare(
      `INSERT INTO forum_comments
         (id, answer_id, parent_id, author_id, author_name, body, upvotes, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?)`,
    ).run(
      id,
      seed.answerId,
      parentId,
      seed.studentId,
      seed.authorName,
      seed.body,
      now,
      now,
    );

    return {
      id,
      answerId: seed.answerId,
      parentId,
      authorName: seed.authorName,
      body: seed.body,
      upvotes: 0,
      voted: false,
      canDelete: true,
      createdAt: now,
    };
  },

  /**
   * 删除评论：只有作者能删。删顶层评论时连同其下全部回复一起删（两层结构，
   * 回复依附于顶层，留下孤儿回复只会让讨论断章取义），投票行同步清理。
   * 返回被删的 id 列表，前端据此做局部更新，不用整页重拉。
   */
  async deleteComment(
    commentId: string,
    studentId: string,
  ): Promise<DeleteForumCommentOutcome> {
    const db = getDb();
    db.exec("BEGIN");
    try {
      const row = db
        .prepare(
          "SELECT id, parent_id, author_id FROM forum_comments WHERE id = ?",
        )
        .get(commentId) as
        { id: string; parent_id: string | null; author_id: string } | undefined;
      if (!row) {
        db.exec("ROLLBACK");
        return { status: "not_found" };
      }
      if (asString(row.author_id) !== studentId) {
        db.exec("ROLLBACK");
        return { status: "forbidden" };
      }

      const replies = db
        .prepare("SELECT id FROM forum_comments WHERE parent_id = ?")
        .all(commentId) as Row[];
      const deletedIds = [commentId, ...replies.map((r) => asString(r.id))];

      // 显式按依赖顺序删（投票行 → 回复 → 评论本身），不依赖连接是否开启外键级联。
      const removeVotes = db.prepare(
        "DELETE FROM forum_comment_votes WHERE comment_id = ?",
      );
      for (const id of deletedIds) removeVotes.run(id);
      db.prepare("DELETE FROM forum_comments WHERE parent_id = ?").run(
        commentId,
      );
      db.prepare("DELETE FROM forum_comments WHERE id = ?").run(commentId);
      db.exec("COMMIT");
      return { status: "deleted", deletedIds };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },

  /**
   * 评论赞同 / 取消，与回答赞同同构：投票行与派生计数在同一事务维护。
   */
  async toggleCommentVote(
    commentId: string,
    studentId: string,
  ): Promise<ForumCommentVoteResult | null> {
    const db = getDb();
    db.exec("BEGIN");
    try {
      const comment = db
        .prepare("SELECT upvotes FROM forum_comments WHERE id = ?")
        .get(commentId) as { upvotes: number } | undefined;
      if (!comment) {
        db.exec("ROLLBACK");
        return null;
      }

      const existing = db
        .prepare(
          "SELECT 1 FROM forum_comment_votes WHERE comment_id = ? AND student_id = ?",
        )
        .get(commentId, studentId);
      const now = new Date().toISOString();

      if (existing) {
        db.prepare(
          "DELETE FROM forum_comment_votes WHERE comment_id = ? AND student_id = ?",
        ).run(commentId, studentId);
        db.prepare(
          "UPDATE forum_comments SET upvotes = MAX(0, upvotes - 1) WHERE id = ?",
        ).run(commentId);
      } else {
        db.prepare(
          "INSERT INTO forum_comment_votes (comment_id, student_id, created_at) VALUES (?, ?, ?)",
        ).run(commentId, studentId, now);
        db.prepare(
          "UPDATE forum_comments SET upvotes = upvotes + 1 WHERE id = ?",
        ).run(commentId);
      }
      db.exec("COMMIT");

      const updated = db
        .prepare("SELECT upvotes FROM forum_comments WHERE id = ?")
        .get(commentId) as { upvotes: number };
      return {
        commentId,
        upvotes: asNumber(updated.upvotes),
        voted: !existing,
      };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },

  /**
   * 删除回答：只有作者能删。回答下的评论（含楼中楼回复）、评论赞同、
   * 回答赞同与回答图片一并清理 —— 否则会留下挂不到任何回答上的孤儿行。
   * 返回被连带删掉的评论 id，前端据此收起指向这些评论的回复框。
   */
  async deleteAnswer(
    answerId: string,
    studentId: string,
  ): Promise<DeleteForumAnswerOutcome> {
    const db = getDb();
    db.exec("BEGIN");
    try {
      const row = db
        .prepare("SELECT id, author_id FROM forum_answers WHERE id = ?")
        .get(answerId) as { id: string; author_id: string } | undefined;
      if (!row) {
        db.exec("ROLLBACK");
        return { status: "not_found" };
      }
      if (asString(row.author_id) !== studentId) {
        db.exec("ROLLBACK");
        return { status: "forbidden" };
      }

      const commentRows = db
        .prepare("SELECT id FROM forum_comments WHERE answer_id = ?")
        .all(answerId) as Row[];
      const deletedCommentIds = commentRows.map((item) => asString(item.id));

      // 显式按依赖顺序删：评论赞同 → 评论（自引用级联）→ 回答赞同 → 图片 → 回答本身。
      const removeCommentVotes = db.prepare(
        "DELETE FROM forum_comment_votes WHERE comment_id = ?",
      );
      for (const id of deletedCommentIds) removeCommentVotes.run(id);
      db.prepare("DELETE FROM forum_comments WHERE answer_id = ?").run(
        answerId,
      );
      db.prepare("DELETE FROM forum_votes WHERE answer_id = ?").run(answerId);
      db.prepare("DELETE FROM forum_images WHERE answer_id = ?").run(answerId);
      db.prepare("DELETE FROM forum_answers WHERE id = ?").run(answerId);
      db.exec("COMMIT");
      return { status: "deleted", answerId, deletedCommentIds };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },

  /**
   * 赞同 / 取消赞同。重复点击是切换语义（知乎的点赞也是这样），
   * 不是「再点也没事」—— 误触后能自己撤回。
   */
  async toggleVote(
    answerId: string,
    studentId: string,
  ): Promise<ForumVoteResult | null> {
    const db = getDb();
    db.exec("BEGIN");
    try {
      const answer = db
        .prepare("SELECT upvotes FROM forum_answers WHERE id = ?")
        .get(answerId) as { upvotes: number } | undefined;
      if (!answer) {
        db.exec("ROLLBACK");
        return null;
      }

      const existing = db
        .prepare(
          "SELECT 1 FROM forum_votes WHERE answer_id = ? AND student_id = ?",
        )
        .get(answerId, studentId);
      const now = new Date().toISOString();

      if (existing) {
        db.prepare(
          "DELETE FROM forum_votes WHERE answer_id = ? AND student_id = ?",
        ).run(answerId, studentId);
        db.prepare(
          "UPDATE forum_answers SET upvotes = MAX(0, upvotes - 1) WHERE id = ?",
        ).run(answerId);
      } else {
        db.prepare(
          "INSERT INTO forum_votes (answer_id, student_id, created_at) VALUES (?, ?, ?)",
        ).run(answerId, studentId, now);
        db.prepare(
          "UPDATE forum_answers SET upvotes = upvotes + 1 WHERE id = ?",
        ).run(answerId);
      }
      db.exec("COMMIT");

      const updated = db
        .prepare("SELECT upvotes FROM forum_answers WHERE id = ?")
        .get(answerId) as { upvotes: number };
      return { answerId, upvotes: asNumber(updated.upvotes), voted: !existing };
    } catch (error) {
      db.exec("ROLLBACK");
      throw error;
    }
  },
};
