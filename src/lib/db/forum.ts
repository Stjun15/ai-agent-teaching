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

function mapAnswer(row: Row): ForumAnswer {
  return {
    id: asString(row.id),
    authorName: asString(row.author_name),
    body: asString(row.body),
    images: [],
    upvotes: asNumber(row.upvotes),
    voted: asBool(row.voted),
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

    const answerImages = forumImageDb.listByAnswers(
      answers.map((answer) => asString(answer.id)),
    );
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
        ...mapAnswer(answer),
        images: answerImages.get(asString(answer.id)) ?? [],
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
      createdAt: now,
    };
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
