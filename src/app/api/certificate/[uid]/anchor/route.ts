/**
 * POST /api/certificate/[uid]/anchor —— 重试本地账本锚定
 *
 * 发证时锚定失败会留下 `issued + anchor_error`，本接口是该状态的恢复路径。
 * 只有证书归属人本人可以重试；已锚定或已吊销时幂等返回当前状态。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import {
  CertificateError,
  retryCertificateAnchor,
} from "@/lib/certificate/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

interface AnchorRouteContext {
  params: Promise<{ uid: string }>;
}

export async function POST(
  request: Request,
  { params }: AnchorRouteContext,
): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  const { uid } = await params;

  try {
    const result = await retryCertificateAnchor(uid, auth.student.id);
    return Response.json(result, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof CertificateError) {
      if (error.code === "NOT_FOUND") {
        return jsonError("NOT_FOUND", error.message);
      }
      if (error.code === "FORBIDDEN") {
        return jsonError("FORBIDDEN", error.message);
      }
    }
    return jsonError(
      "DB_ERROR",
      error instanceof Error ? error.message : String(error),
    );
  }
}
