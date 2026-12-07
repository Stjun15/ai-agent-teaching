/**
 * 论坛图片的数据访问
 *
 * 写入分两步，对应表单的真实时序：选图时还没有帖子 id，先以「未绑定」状态
 * 落库；发帖成功时再把图片挂到问题 / 回答上。绑定与帖子写入共用同一个
 * DatabaseSync 连接（getDb() 是进程内单例），由调用方在同一个事务里完成，
 * 因此不会出现「帖子发了但图片没挂上」或反过来。
 *
 * 读取只放行已绑定图片：未发布的截图不该因为 UUID 泄露就被看到。
 * 二进制不进任何 JSON 响应，只经 /api/forum/images/[id] 直出。
 */

import {
  detectForumImageMime,
  FORUM_IMAGE_MAX_PER_POST,
  type ForumImageMime,
} from "@/lib/forum-images";
import type { ForumImageMeta } from "@/schemas";

import { asNumber, asString, newId, nowIso, type Row } from "./helpers";
import { getDb } from "./sqlite";

interface ImageRow extends Row {
  id: string;
  mime: string;
  byte_size: number;
  question_id: string | null;
  answer_id: string | null;
  uploader_id: string;
  bytes: Uint8Array;
}

function toMeta(row: Row): ForumImageMeta {
  return {
    id: asString(row.id),
    mime: asString(row.mime) as ForumImageMime,
    byteSize: asNumber(row.byte_size),
  };
}

export class ForumImageError extends Error {}

export const forumImageDb = {
  /** 上传：先存为未绑定图片，返回 id 供表单提交时引用。 */
  create(uploaderId: string, bytes: Uint8Array): ForumImageMeta {
    const mime = detectForumImageMime(bytes);
    if (!mime) throw new ForumImageError("不是受支持的图片格式。");

    const id = newId();
    const now = nowIso();
    getDb()
      .prepare(
        `INSERT INTO forum_images
           (id, question_id, answer_id, uploader_id, mime, byte_size, bytes, created_at)
         VALUES (?, NULL, NULL, ?, ?, ?, ?, ?)`,
      )
      .run(id, uploaderId, mime, bytes.byteLength, bytes, now);
    return { id, mime, byteSize: bytes.byteLength };
  },

  /**
   * 绑定：必须在调用方的事务内执行。校验三件事 —— 图片存在、上传者本人、
   * 尚未绑定。任一不满足就抛错，由调用方回滚整个帖子写入。
   */
  attach(
    imageIds: readonly string[],
    uploaderId: string,
    target: { questionId: string } | { answerId: string },
  ): void {
    if (imageIds.length > FORUM_IMAGE_MAX_PER_POST)
      throw new ForumImageError("最多附带 3 张图片。");
    if (new Set(imageIds).size !== imageIds.length)
      throw new ForumImageError("同一张图片不能重复附带。");
    if (imageIds.length === 0) return;

    const db = getDb();
    const find = db.prepare(
      "SELECT uploader_id, question_id, answer_id FROM forum_images WHERE id = ?",
    );
    const bind = db.prepare(
      "UPDATE forum_images SET question_id = ?, answer_id = ? WHERE id = ?",
    );

    for (const id of imageIds) {
      const row = find.get(id) as ImageRow | undefined;
      if (!row || row.uploader_id !== uploaderId)
        throw new ForumImageError("图片不存在或不是你上传的。");
      if (row.question_id !== null || row.answer_id !== null)
        throw new ForumImageError("图片已被其他帖子使用。");
      bind.run(
        "questionId" in target ? target.questionId : null,
        "answerId" in target ? target.answerId : null,
        id,
      );
    }
  },

  /** 只返回已绑定的图片；未绑定的一律当作不存在。 */
  getBound(id: string): { mime: ForumImageMime; bytes: Uint8Array } | null {
    const row = getDb()
      .prepare(
        `SELECT mime, bytes FROM forum_images
         WHERE id = ? AND (question_id IS NOT NULL OR answer_id IS NOT NULL)`,
      )
      .get(id) as Pick<ImageRow, "mime" | "bytes"> | undefined;
    return row ? { mime: row.mime as ForumImageMime, bytes: row.bytes } : null;
  },

  listByQuestion(questionId: string): ForumImageMeta[] {
    const rows = getDb()
      .prepare(
        `SELECT id, mime, byte_size FROM forum_images
         WHERE question_id = ? ORDER BY created_at ASC, id ASC`,
      )
      .all(questionId) as Row[];
    return rows.map(toMeta);
  },

  listByAnswers(answerIds: readonly string[]): Map<string, ForumImageMeta[]> {
    const result = new Map<string, ForumImageMeta[]>();
    if (answerIds.length === 0) return result;
    const db = getDb();
    const statement = db.prepare(
      `SELECT id, answer_id, mime, byte_size FROM forum_images
       WHERE answer_id = ? ORDER BY created_at ASC, id ASC`,
    );
    for (const answerId of answerIds) {
      const rows = statement.all(answerId) as Row[];
      if (rows.length > 0) result.set(answerId, rows.map(toMeta));
    }
    return result;
  },

  /**
   * 清理超过 1 小时仍未绑定的孤儿图。上传接口调用， opportunistically：
   * 不新开定时任务，也不在读取路径上做写操作。
   */
  purgeOrphans(): void {
    getDb()
      .prepare(
        `DELETE FROM forum_images
         WHERE question_id IS NULL AND answer_id IS NULL
           AND created_at < ?`,
      )
      .run(new Date(Date.now() - 60 * 60_000).toISOString());
  },
};
