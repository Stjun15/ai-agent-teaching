/**
 * 论坛路由共用的 HTTP 边界工具（仅服务端使用）
 *
 * 字段级错误不是「对用户体验好一点」这么简单：论坛的提问表单有三个字段，
 * 只说「参数错误」会让学生把正文删了重试十次也不知道错在标签。这里把
 * Zod 的 issue.path 拼进消息，与铁律 2 的「字段级回喂」保持同一口径。
 */

import { jsonError } from "@/lib/api-error";
import { CreateForumQuestionSchema } from "@/schemas";
import type { z } from "zod";

type ParseResult<S extends z.ZodType> =
  { ok: true; data: z.infer<S> } | { ok: false; response: Response };

export async function parseForumBody<S extends z.ZodType>(
  request: Request,
  schema: S,
): Promise<ParseResult<S>> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return {
      ok: false,
      response: jsonError("INVALID_INPUT", "请求体不是合法 JSON。"),
    };
  }

  const parsed = schema.safeParse(raw);
  if (!parsed.success) {
    const detail = parsed.error.issues
      .map((issue) =>
        issue.path.length > 0
          ? `${issue.path.map(String).join(".")}：${issue.message}`
          : issue.message,
      )
      .join("；");
    return { ok: false, response: jsonError("INVALID_INPUT", detail) };
  }

  return { ok: true, data: parsed.data as z.infer<S> };
}

/** 路径参数做形状校验，挡住把 `../../` 之类的字符串带进查询。 */
export function validForumId(id: string): boolean {
  return (
    id.length > 0 && id.length <= 120 && !id.includes("/") && !id.includes("\\")
  );
}

/**
 * 讲次 id 的形状校验。直接复用提问 schema 的那条规则，避免查询参数与
 * 请求体对「合法讲次」各有一套正则；讲次是否真的存在由路由查 wiki 决定。
 */
export function isForumModuleId(value: string): boolean {
  return CreateForumQuestionSchema.shape.moduleId.safeParse(value).success;
}
