"use client";

/**
 * 档位驱动的报告视图
 *
 * - 档位横幅：所有档位都显示当前档位与报告范围，让评委一眼看到切换生效；
 * - 能力画像摘要：机构 / 企业档才解锁，数据来自该学员自己的真实六维能力
 *   （`subAbilityEvidence`），不是横向排名、不是他人数据、不编造结论。
 *
 * 权益来自服务端下发的 `report.entitlements`，前端不自己判档位能力——
 * 前后端同一口径，避免「页面显示解锁、API 却没给数据」的漂移。
 */

import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { MASTERY_MAX_SCORE } from "@/lib/scores";
import type { ReportResponse } from "@/schemas";

export function PlanGatedReport({ report }: { report: ReportResponse }) {
  const { planTitle, reportScope, advancedReport } = report.entitlements;
  const measured = report.subAbilityEvidence.filter(
    (item) => item.score !== null,
  );

  return (
    <section aria-label="档位与解锁" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rule bg-card px-4 py-3">
        <Badge variant="secondary">{planTitle}</Badge>
        <span className="text-sm text-muted-foreground">
          报告范围：{reportScope}
        </span>
        {advancedReport ? (
          <Badge variant="outline">能力画像已解锁</Badge>
        ) : (
          <Link
            href="/pricing"
            className="ml-auto text-xs text-primary-ink underline-offset-4 hover:underline"
          >
            机构 / 企业档可解锁能力画像 →
          </Link>
        )}
      </div>

      {advancedReport ? (
        <div className="rounded-xl border border-primary/25 bg-card p-5">
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <h2 className="text-lg font-semibold">能力画像摘要</h2>
            <span className="text-sm text-muted-foreground">
              面向用人方的能力维度 · {measured.length} / 6 项有真实证据
            </span>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            下面六项来自该学员自己的真实掌握度聚合，满分 {MASTERY_MAX_SCORE}；
            未测评的能力如实标注，不填 0 分、不与他人比较。
          </p>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {report.subAbilityEvidence.map((item) => (
              <li
                key={item.key}
                className="rounded-lg border border-rule bg-muted/30 px-4 py-3"
              >
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-sm font-medium">{item.label}</span>
                  <span className="text-sm text-muted-foreground tabular-nums">
                    {item.score === null
                      ? "未测评"
                      : `${item.score} / ${MASTERY_MAX_SCORE}`}
                  </span>
                </div>
                <p className="mt-1 text-xs text-muted-foreground">
                  {item.score === null
                    ? `学完 ${item.modules.join(" / ")} 后产生证据`
                    : `${item.samples} 条掌握度记录聚合`}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
