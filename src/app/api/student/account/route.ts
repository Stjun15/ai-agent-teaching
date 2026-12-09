/**
 * GET / PUT /api/student/account —— 账号展示资料
 *
 * 只改昵称与头像，**不改登录名 username**：登录名决定身份与学习记录归属，
 * 演示时改个显示名不该把账号弄丢。需要登录，写入按学生限流。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import { studentDb } from "@/lib/db";
import { enforceRateLimit } from "@/lib/security/rate-limit";
import { UpdateAccountSchema, type AccountResponse } from "@/schemas";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function toResponse(student: {
  id: string;
  nickname: string;
  avatar?: string;
}): AccountResponse {
  return {
    studentId: student.id,
    nickname: student.nickname,
    avatar: student.avatar ?? null,
  };
}

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;
  return Response.json(toResponse(auth.student));
}

export async function PUT(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const limited = enforceRateLimit(auth.student.id, "account-update");
  if (limited) return limited;

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError("INVALID_INPUT", "请求体不是合法 JSON。");
  }

  const parsed = UpdateAccountSchema.safeParse(raw);
  if (!parsed.success) {
    return jsonError(
      "INVALID_INPUT",
      parsed.error.issues
        .map((issue) =>
          issue.path.length > 0
            ? `${issue.path.map(String).join(".")}: ${issue.message}`
            : issue.message,
        )
        .join("；"),
    );
  }

  try {
    // null 表示清空头像：写空串，mapStudent 读回时还原成 undefined。
    const { avatar } = parsed.data;
    await studentDb.update(auth.student.id, {
      nickname: parsed.data.nickname,
      ...(avatar === undefined ? {} : { avatar: avatar ?? "" }),
    });
    const updated = await studentDb.get(auth.student.id);
    if (!updated) return jsonError("NOT_FOUND", "学生不存在。");
    return Response.json(toResponse(updated));
  } catch (error) {
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
