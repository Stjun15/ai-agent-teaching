/**
 * POST /api/forum/digest/advice —— 从平台进化的入选回复生成建议文档
 *
 * 演示链路
 * --------
 * 1. 服务端现取当前精选窗口（与 `/api/forum/digest` 共用同一套查询）；
 * 2. 取该区入选回复作为**唯一材料**交给模型（不接受客户端自带文本）；
 * 3. 结构化输出 + Zod 校验，失败回喂字段级错误重试；
 * 4. 用固定模板把建议拼成 Markdown 文档（课程区《教学文档优化建议》、
 *    平台区《平台修改建议文档》），页面展示与复制 / 下载共用这一份；
 * 5. 模型不可用时用规则兜底并标记 `usedFallback`。
 *
 * 为什么不需要登录
 * ----------------
 * 演示页 `/digest` 对评审公开，预览接口也不要求登录。这里按客户端 IP 限流
 * （6 次/分钟），既不挡演示，也挡住脚本循环刷模型 token。
 */

import { digestFeedbackDb } from "@/lib/db";
import { jsonError } from "@/lib/api-error";
import { feedbackSignalSince } from "@/lib/feedback-window";
import { deriveAdvice, renderAdviceDocument } from "@/lib/forum-advice";
import { collectDigest } from "@/lib/forum-digest-service";
import { clientKeyFrom, enforceRateLimit } from "@/lib/security/rate-limit";
import {
  ForumAdviceRequestSchema,
  type DigestArea,
  type ForumAdviceResponse,
} from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(req: Request): Promise<Response> {
  const limited = enforceRateLimit(clientKeyFrom(req), "forum-advice");
  if (limited) return limited;

  let kind: DigestArea;
  try {
    const parsed = ForumAdviceRequestSchema.safeParse(await req.json());
    if (!parsed.success) {
      return jsonError(
        "INVALID_INPUT",
        parsed.error.issues.map((issue) => issue.message).join("；"),
      );
    }
    kind = parsed.data.kind;
  } catch {
    return jsonError("INVALID_INPUT", "请求体不是合法 JSON。");
  }

  try {
    // 现算而非复用预览缓存：模型必须读到「点击这一刻」的入选评论。
    const digest = await collectDigest(true);
    const entry = digest.highlights[kind].entry;
    if (!entry) {
      return jsonError(
        "NOT_FOUND",
        "本窗口内该区没有达到门槛的回复，无法生成建议文档。",
      );
    }

    const generatedAt = new Date().toISOString();
    const history = await digestFeedbackDb.listRecent(
      kind,
      5,
      feedbackSignalSince(Date.parse(generatedAt)),
    );
    const result = await deriveAdvice({ kind, entry, history });
    const document = result.advice
      ? renderAdviceDocument(
          kind,
          entry,
          result.advice,
          {
            generatedAt,
            model: result.model,
            usedFallback: result.usedFallback,
            durationMs: result.durationMs,
            tokens: result.tokens,
            attempts: result.attempts,
            ...(result.error === undefined ? {} : { error: result.error }),
          },
          history,
        )
      : null;
    const response: ForumAdviceResponse = {
      kind,
      entry,
      advice: result.advice,
      document,
      generatedAt,
      usedFallback: result.usedFallback,
      model: result.model,
      tokens: result.tokens,
      durationMs: result.durationMs,
      attempts: result.attempts,
      ...(result.error === undefined ? {} : { error: result.error }),
    };
    return Response.json(response);
  } catch (error) {
    return jsonError(
      "LLM_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
