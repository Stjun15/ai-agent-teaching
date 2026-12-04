/**
 * GET / POST /api/certificate —— 通关证书
 *
 * GET  : 返回资格进度（12 讲逐讲掌握度）与当前有效证书。
 * POST : 达标后领取证书。已有有效证书时幂等返回同一张（200），
 *        首次签发返回 201；未达标 400；服务端缺密钥 500。
 *
 * 路由只做鉴权与 HTTP 语义，资格口径与幂等在 `@/lib/certificate/service`。
 */

import { resolveStudent } from "@/lib/api-auth";
import { jsonError } from "@/lib/api-error";
import {
  CertificateError,
  getCertificateOverview,
  issueCertificate,
} from "@/lib/certificate/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function GET(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  try {
    const overview = await getCertificateOverview(auth.student.id);
    return Response.json(overview, {
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    return jsonError("DB_ERROR", errorMessage(error));
  }
}

export async function POST(request: Request): Promise<Response> {
  const auth = await resolveStudent(request);
  if (!auth.ok) return auth.response;

  try {
    const result = await issueCertificate(auth.student.id);
    return Response.json(result, {
      status: result.created ? 201 : 200,
      headers: { "Cache-Control": "no-store" },
    });
  } catch (error) {
    if (error instanceof CertificateError) {
      // 未达标是输入/状态问题；缺密钥是服务端配置问题，必须区分，
      // 否则前端会把「运维没配环境变量」显示成「你还差几讲」。
      if (error.code === "INELIGIBLE") {
        return jsonError("INVALID_INPUT", error.message);
      }
      return jsonError("DB_ERROR", error.message);
    }
    return jsonError("DB_ERROR", errorMessage(error));
  }
}
