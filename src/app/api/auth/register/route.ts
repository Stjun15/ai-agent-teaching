/**
 * POST /api/auth/register —— 注册新账号（已停用）
 *
 * 公网防盗刷：注册入口停用。公网部署后账号由种子脚本预建
 * （scripts/seed-auth-accounts.mjs），匿名访客批量建号即可白嫖模型配额，
 * 所以端点只返回 FORBIDDEN 提示。前端登录页的「注册」标签仅作展示。
 * 如未来要重开（如内网部署），恢复本文件的完整注册逻辑见 git 历史。
 */

import { jsonError } from "@/lib/api-error";
import { clientKeyFrom, enforceRateLimit } from "@/lib/security/rate-limit";

export const runtime = "nodejs";

export async function POST(request: Request): Promise<Response> {
  // 限流仍挂在最前：停用期也不给爆破者提供无限制端点。
  const limited = enforceRateLimit(clientKeyFrom(request), "auth-register");
  if (limited) return limited;

  return jsonError(
    "FORBIDDEN",
    "注册通道已关闭：请使用预建账号登录（见登录页演示账号）。如需新账号请联系课程管理员。",
  );
}
