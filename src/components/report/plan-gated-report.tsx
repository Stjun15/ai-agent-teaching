"use client";

/**
 * 档位驱动的报告视图
 *
 * - 档位横幅：所有档位都显示当前档位与报告范围，让评委一眼看到切换生效；
 * - 能力画像摘要：机构 / 企业档才解锁，数据来自该学员自己的真实六维能力
 *   （`subAbilityEvidence`），不是横向排名、不是他人数据、不编造结论；
 * - 能力评估摘要：企业档额外汇总达标模块、有证据能力与相对高低维度，
 *   只从现有真实数据派生，不新增推断分数；
 *   个人档看到统一的「获取激活码」引导，而不是只显示「不支持」。
 *
 * 权益来自服务端下发的 `report.entitlements`，前端不自己判档位能力——
 * 前后端同一口径，避免「页面显示解锁、API 却没给数据」的漂移。
 */

import { Crown, Sparkles, TrendingDown, TrendingUp } from "lucide-react";

import { ActivationHint } from "@/components/plan/activation-hint";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { MASTERY_MAX_SCORE, masteryToPercent } from "@/lib/scores";
import type { ReportResponse, ReportSubAbilityEvidence } from "@/schemas";

type MeasuredAbility = ReportSubAbilityEvidence & { score: number };

function scoreLine(item: MeasuredAbility): string {
  return `${item.score.toFixed(1)} / ${MASTERY_MAX_SCORE}`;
}

export function PlanGatedReport({ report }: { report: ReportResponse }) {
  const { planTitle, reportScope, advancedReport, advancedAssessment } =
    report.entitlements;
  const measured = report.subAbilityEvidence.filter(
    (item): item is MeasuredAbility => item.score !== null,
  );
  const ranked = [...measured].sort((a, b) => b.score - a.score);
  const stronger = ranked.slice(0, 2);
  const weaker = ranked.slice(-2).reverse();

  return (
    <section aria-label="档位与解锁" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2 rounded-lg border border-rule bg-card px-4 py-3">
        <Badge variant="secondary">{planTitle}</Badge>
        <span className="text-sm text-muted-foreground">
          报告范围：{reportScope}
        </span>
        {advancedReport ? (
          <>
            <Badge variant="outline">能力画像已解锁</Badge>
            {advancedAssessment ? (
              <Badge variant="outline">评估摘要已解锁</Badge>
            ) : null}
          </>
        ) : (
          <ActivationHint feature="能力画像" compact className="ml-auto" />
        )}
      </div>

      {advancedReport ? (
        <div className="rounded-xl border border-primary/30 bg-card p-5 shadow-[inset_3px_0_0_0_var(--primary)]">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Sparkles
              className="size-[18px] shrink-0 text-primary-ink"
              aria-hidden
            />
            <h2 className="text-lg font-semibold">能力画像摘要</h2>
            <Badge variant="secondary" className="border-primary/30">
              付费解锁
            </Badge>
            <span className="w-full text-sm text-muted-foreground sm:w-auto">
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
                <Progress
                  className="mt-2"
                  value={item.score}
                  max={MASTERY_MAX_SCORE}
                  label={`${item.label}掌握度`}
                />
                <p className="mt-1.5 text-xs text-muted-foreground">
                  {item.score === null
                    ? `学完 ${item.modules.join(" / ")} 后产生证据`
                    : `${item.samples} 条掌握度记录聚合 · ${masteryToPercent(item.score)} / 100`}
                </p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {advancedAssessment ? (
        <div
          data-assessment-summary=""
          className="rounded-xl border border-primary/30 bg-card p-5 shadow-[inset_3px_0_0_0_var(--primary)]"
        >
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <Crown
              className="size-[18px] shrink-0 text-primary-ink"
              aria-hidden
            />
            <h2 className="text-lg font-semibold">能力评估摘要</h2>
            <Badge variant="secondary" className="border-primary/30">
              企业档专属
            </Badge>
          </div>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            下面只汇总该学员已有的真实学习记录：未测评的能力不参与平均，
            不与他人比较，也不推断未产生的分数。
          </p>

          <dl className="mt-4 grid gap-3 sm:grid-cols-4">
            <div className="rounded-lg border border-rule bg-muted/30 px-4 py-3">
              <dt className="text-sm text-muted-foreground">平均掌握度</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {report.overview.averageMastery.toFixed(1)} /{" "}
                {MASTERY_MAX_SCORE}
              </dd>
            </div>
            <div className="rounded-lg border border-rule bg-muted/30 px-4 py-3">
              <dt className="text-sm text-muted-foreground">达标模块</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {report.overview.completedModules} 个
              </dd>
            </div>
            <div className="rounded-lg border border-rule bg-muted/30 px-4 py-3">
              <dt className="text-sm text-muted-foreground">有证据能力</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {measured.length} / 6 项
              </dd>
            </div>
            <div className="rounded-lg border border-rule bg-muted/30 px-4 py-3">
              <dt className="text-sm text-muted-foreground">累计答题</dt>
              <dd className="mt-1 text-lg font-semibold tabular-nums">
                {report.overview.totalQuestions} 条
              </dd>
            </div>
          </dl>

          {measured.length >= 4 ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-lg border border-ok/30 bg-ok-soft/40 px-4 py-3">
                <h3 className="flex items-center gap-1.5 font-sans text-sm font-medium text-ok-ink">
                  <TrendingUp className="size-3.5" aria-hidden />
                  当前得分较高
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {stronger.map((item) => (
                    <li key={item.key} className="flex justify-between gap-2">
                      <span>{item.label}</span>
                      <span className="tabular-nums">{scoreLine(item)}</span>
                    </li>
                  ))}
                </ul>
              </div>
              <div className="rounded-lg border border-warn/30 bg-warn-soft/40 px-4 py-3">
                <h3 className="flex items-center gap-1.5 font-sans text-sm font-medium text-warn-ink">
                  <TrendingDown className="size-3.5" aria-hidden />
                  可优先补强
                </h3>
                <ul className="mt-2 space-y-1.5 text-sm text-muted-foreground">
                  {weaker.map((item) => (
                    <li key={item.key} className="flex justify-between gap-2">
                      <span>{item.label}</span>
                      <span className="tabular-nums">{scoreLine(item)}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          ) : (
            <p className="mt-4 text-sm leading-relaxed text-muted-foreground">
              有真实证据的能力不足 4
              项，暂不做高低对比；先看上面的已测分数与对应模块。
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
