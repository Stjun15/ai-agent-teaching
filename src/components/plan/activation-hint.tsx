/**
 * 付费档能力的统一开通提示
 *
 * 个人档用户碰到机构 / 企业档能力（能力画像、截图识图等）时，统一给出
 * 「获取激活码」的下一步，而不是只说「不支持」。所有入口都指向定价页的
 * 激活码表单锚点，和 `plan-switcher.tsx` 的真实兑换入口保持同一口径。
 *
 * 这里只展示引导，不判断档位：是否放行仍由服务端下发的权益与 API 硬校验
 * 决定，避免前端自己算档位造成口径漂移。
 */

import Link from "next/link";

import { cn } from "@/lib/utils";

/** 所有付费能力提示都跳到定价页里真实存在的激活码表单。 */
export const ACTIVATION_HREF = "/pricing#activation";

export function ActivationHint({
  feature,
  id,
  className,
  compact = false,
}: {
  /** 被锁住的能力名，例如「识图」「能力画像」。 */
  feature: string;
  id?: string;
  className?: string;
  compact?: boolean;
}) {
  return (
    <span
      id={id}
      data-activation-hint=""
      data-feature={feature}
      className={cn(
        "inline-flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-15 leading-relaxed text-muted-foreground",
        compact && "gap-x-1",
        className,
      )}
    >
      <span>{feature}需机构 / 企业档，</span>
      <Link
        href={ACTIVATION_HREF}
        className="text-primary-ink underline-offset-4 hover:underline"
      >
        获取激活码 →
      </Link>
    </span>
  );
}
