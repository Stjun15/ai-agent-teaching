/**
 * POST /api/forum/digest/feedback —— 标记建议是否被采纳
 *
 * 这是数据飞轮的回流入口：用户看完建议文档后，显式确认「已采纳 / 未采纳」，
 * 服务端按问题聚合净反馈，下一轮同赞候选因此会优先历史上被验证过的问题。
 *
 * 为什么要求登录
 * --------------
 * 反馈会改变排序，匿名可写就等于任何人都能刷榜。身份从请求头解析，
 * 请求体里的 `studentId` 一律不接受（契约里也没有这个字段）。
 *
 * 为什么校验 answerId + questionId 属于当前窗口
 * --------------------------------------------
 * 防止客户端拿任意 id 造反馈污染信号；窗口查询与预览接口共用同一套 SQL，
 * 口径不会漂移。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { digestFeedbackDb, forumDigestDb } from "@/lib/db";
import { archiveCurrentDigest } from "@/lib/forum-digest-ingest";
import { digestSince } from "@/lib/forum-digest";
import { invalidateDigestCache } from "@/lib/forum-digest-service";
import { clientKeyFrom, enforceRateLimit } from "@/lib/security/rate-limit";
import {
  DigestFeedbackRequestSchema,
  type DigestFeedbackResponse,
} from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const limited = enforceRateLimit(clientKeyFrom(req), "digest-feedback");
  if (limited) return limited;

  const auth = await resolveStudent(req);
  if (!auth.ok) return auth.response;

  let input;
  try {
    const parsed = DigestFeedbackRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonError(
        "INVALID_INPUT",
        parsed.error.issues.map((issue) => issue.message).join("；"),
      );
    }
    input = parsed.data;
  } catch {
    return jsonError("INVALID_INPUT", "请求体不是合法 JSON。");
  }

  try {
    const raw = await forumDigestDb.listWindow(digestSince(Date.now()));
    const matched = raw.answers.find(
      (row) => row.id === input.answerId && row.questionId === input.questionId,
    );
    if (!matched) {
      return jsonError("NOT_FOUND", "这条入选回复不在当前抓取窗口内。");
    }

    const record = await digestFeedbackDb.upsert({
      answerId: input.answerId,
      questionId: input.questionId,
      kind: input.kind,
      studentId: auth.student.id,
      status: input.status,
      effect: input.effect ?? null,
      suggestionTitle: input.suggestionTitle,
      target: input.target,
    });
    // 采纳即归档：一次点击完成「信号回流 + 知识层留痕」，页面不再需要单独的
    // 「加入备选」按钮。归档失败不回滚反馈，只省略回执（见契约注释）。
    let archive: Awaited<ReturnType<typeof archiveCurrentDigest>> = null;
    if (input.status === "adopted") {
      try {
        archive = await archiveCurrentDigest(input.kind);
      } catch (error) {
        console.warn(
          "digest feedback archived failed",
          error instanceof Error ? error.message : String(error),
        );
      }
    }
    invalidateDigestCache();
    const summary = await digestFeedbackDb.summary(input.kind);
    const response: DigestFeedbackResponse = {
      kind: input.kind,
      record,
      summary,
      ...(archive ? { archive } : {}),
    };
    return Response.json(response);
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
