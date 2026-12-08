/**
 * 精选评论的数据读取
 *
 * 只做一件事：把「时间窗内的回复」原样取出来，附带所属问题的标题、分区、
 * 回答数与浏览数。分区判定、赞数排序、Top1 截取全部留给
 * `@/lib/forum-digest` 的纯函数 —— SQL 只负责取数，规则只负责判断。
 *
 * 为什么单独成文件而不塞进 `forum.ts`
 * ----------------------------------
 * `forum.ts` 服务的是列表/详情/写入这三条在线读写路径；精选是只读的
 * 批处理视角（扫窗口、按区排序、归档），混进去会让一次论坛列表请求
 * 带上「扫描全库」的 SQL 语义。
 */

import type { DigestAnswerRow, DigestRaw } from "@/lib/forum-digest";
import type { ForumArea } from "@/schemas";
import { asNumber, asString, type Row } from "./helpers";
import { getDb } from "./sqlite";

interface AnswerDigestRow extends Row {
  id: string;
  question_id: string;
  question_title: string;
  area: string;
  body: string;
  author_name: string;
  upvotes: number;
  created_at: string;
  question_answer_count: number;
  question_views: number;
}

export const forumDigestDb = {
  /**
   * 取窗口内的原始回复。
   *
   * `since` 由调用方给（ISO 字符串），本层不算时间 —— 单测可以直接喂固定
   * 时间复现同一份数据，不会因为跑测试的时钟不同而漂移。
   */
  async listWindow(since: string): Promise<DigestRaw> {
    const db = getDb();

    const scannedAnswers = asNumber(
      (db.prepare("SELECT COUNT(*) AS c FROM forum_answers").get() as Row).c,
    );

    const answerRows = db
      .prepare(
        `SELECT a.id, a.question_id, q.title AS question_title,
                q.area, a.body, a.author_name, a.upvotes, a.created_at,
                q.view_count AS question_views,
                (SELECT COUNT(*) FROM forum_answers x
                  WHERE x.question_id = a.question_id) AS question_answer_count
           FROM forum_answers a
           JOIN forum_questions q ON q.id = a.question_id
          WHERE a.created_at >= ?
          ORDER BY a.created_at DESC`,
      )
      .all(since) as AnswerDigestRow[];

    const answers: DigestAnswerRow[] = answerRows.map((row) => ({
      id: asString(row.id),
      questionId: asString(row.question_id),
      questionTitle: asString(row.question_title),
      area: asString(row.area) as ForumArea,
      body: asString(row.body),
      authorName: asString(row.author_name),
      upvotes: asNumber(row.upvotes),
      createdAt: asString(row.created_at),
      questionAnswerCount: asNumber(row.question_answer_count),
      questionViews: asNumber(row.question_views),
    }));

    return { scannedAnswers, answers };
  },
};
