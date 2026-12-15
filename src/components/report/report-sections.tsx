"use client";

import dynamic from "next/dynamic";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { SkeletonCard } from "@/components/ui/skeleton-card";
import { SubAbilityRadar } from "@/components/report/sub-ability-radar";
import { SubAbilitySparkline } from "@/components/report/sub-ability-sparkline";
import {
  MASTERY_MAX_SCORE,
  MASTERY_PASS_SCORE,
  PROMPT_SCORE_MAX,
  masteryToPercent,
} from "@/lib/scores";
import { trendDelta } from "@/lib/sub-abilities";
import type { PathAdjustment, ReportResponse } from "@/schemas";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  BookOpenCheck,
  ChevronDown,
  Hash,
  Lightbulb,
  RotateCcw,
  TrendingUp,
} from "lucide-react";

const TrendChart = dynamic(
  () => import("@/components/report/trend-chart").then((mod) => mod.TrendChart),
  {
    ssr: false,
    loading: () => <SkeletonCard className="h-56" />,
  },
);

/**
 * 学习报告的四个区块（总览 / 子能力 / 趋势 / 薄弱点与建议）。
 *
 * 纯 props 组件：给一份 `ReportResponse` 就画出来，不取数、不管加载与错误状态。
 * 与 `report-view.tsx` 分开的理由是那一边要处理「正在加载 / 取数失败 /
 * 不可恢复错误不给重试按钮 / 一条数据都没有」四种情况，混在一起会淹掉这里的
 * 渲染逻辑；而这里的每个数字都有**量纲**要交代，本身也需要空间写清楚。
 *
 * 本文件处处在处理量纲，这是刻意的
 * ---------------------------------
 * `ReportResponse` 里有两个不同的 `number` 量纲（掌握度 0~5、点评分 0~100）。
 * 所以每个数字要么经过 `masteryToPercent`，要么明确带上 `/ 100` 的单位，
 * 并在 `hint` 里写出原始值 —— 读者不该需要翻代码才知道「2.5」是什么意思。
 */
export function ReportSections({ report }: { report: ReportResponse }) {
  const hasMastery = report.masteryTrend.length > 0;
  const masteryPercent = masteryToPercent(report.overview.averageMastery);
  const measuredAbilities = report.subAbilityEvidence.filter(
    (ability) => ability.score !== null,
  ).length;
  // 曲线按 key 建索引：六项能力的点序列都来自同一份 `buildSubAbilityTimeline`。
  const trendsByKey = new Map(
    report.subAbilityTrends.map((trend) => [trend.key, trend.points]),
  );

  return (
    <div className="flex flex-col gap-8">
      {/* ---------- 总览 ---------- */}
      <section aria-label="总览">
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
          <StatCard
            label="已掌握模块"
            value={String(report.overview.completedModules)}
            hint={`掌握度达到 ${MASTERY_PASS_SCORE} / ${MASTERY_MAX_SCORE} 的模块数`}
          />
          <StatCard
            label="平均掌握度"
            value={hasMastery ? String(masteryPercent) : "—"}
            unit={hasMastery ? "/ 100" : undefined}
            hint={
              hasMastery
                ? `百分制；原始值 ${report.overview.averageMastery} / ${MASTERY_MAX_SCORE}`
                : "尚无掌握度记录（不是 0 分）"
            }
          />
          <StatCard
            label="累计答题"
            value={String(report.overview.totalQuestions)}
            unit="题"
          />
          <StatCard
            label="Prompt 平均分"
            value={String(report.overview.averagePromptScore)}
            unit={`/ ${PROMPT_SCORE_MAX}`}
            hint="点评 Agent 的 rubric 总分，与上面的掌握度不是同一量纲"
          />
        </div>
      </section>

      {/* ---------- 成果 CTA ---------- */}
      <section
        aria-label="我的成果"
        className="flex flex-wrap items-center gap-3 rounded-xl border border-primary/25 bg-primary/5 px-5 py-4"
      >
        <Award className="size-6 shrink-0 text-primary-ink" strokeWidth={1.8} />
        <div className="min-w-0 flex-1">
          <p className="text-base font-semibold text-foreground">
            把这份报告变成一张证书
          </p>
          <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
            12 讲达标后即可领取；证书内容哈希可公开核验。
          </p>
        </div>
        <div className="flex shrink-0 flex-wrap gap-2">
          <Link
            href="/certificate"
            className="inline-flex items-center gap-1.5 rounded-lg bg-primary-strong px-3.5 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90"
          >
            查看我的证书 <ArrowRight className="size-3.5" />
          </Link>
          <Link
            href="/verify"
            className="inline-flex items-center gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2 text-sm font-medium text-foreground transition-colors hover:border-primary/40"
          >
            验证证书 <ArrowRight className="size-3.5" />
          </Link>
        </div>
      </section>

      {/* ---------- 子能力 ---------- */}
      <section aria-label="子能力">
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
          <h2 className="shrink-0 text-xl font-semibold">六项子能力</h2>
          <span className="text-sm text-muted-foreground">
            由对应教学模块的真实掌握度聚合，{measuredAbilities} / 6 项有证据 ·
            曲线按截至当日的最新掌握度重算
          </span>
        </div>
        <div className="mt-4 grid gap-5 lg:grid-cols-[minmax(0,0.9fr)_minmax(0,1.1fr)] lg:items-start">
          <div className="rounded-xl border border-rule bg-card/40 p-4">
            <SubAbilityRadar abilities={report.subAbilityEvidence} />
          </div>

          <ul className="flex flex-col gap-2">
            {report.subAbilityEvidence.map((ability) => {
              const points = trendsByKey.get(ability.key) ?? [];
              const delta = trendDelta(points);
              const first = points[0];
              const last = points[points.length - 1];

              return (
                <li
                  key={ability.key}
                  className="rounded-lg border border-rule bg-card/60 px-4 py-3"
                >
                  <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
                    <span className="text-base font-medium text-foreground">
                      {ability.label}
                    </span>
                    {ability.score === null ? (
                      <span className="text-sm text-muted-foreground">
                        未测评
                      </span>
                    ) : (
                      <span className="text-sm text-muted-foreground tabular-nums">
                        <span className="text-lg font-semibold text-foreground">
                          {ability.score}
                        </span>{" "}
                        / {MASTERY_MAX_SCORE} · {ability.samples} 条
                      </span>
                    )}
                  </div>

                  {ability.score === null ? (
                    <p className="mt-1 text-sm leading-relaxed text-muted-foreground">
                      学完 {ability.modules.join(" / ")}{" "}
                      中任意一讲并留下掌握度记录后出现
                    </p>
                  ) : (
                    <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                      {points.length >= 2 ? (
                        <>
                          <SubAbilitySparkline points={points} />
                          <span className="min-w-0 flex-1 text-sm leading-relaxed text-muted-foreground tabular-nums">
                            {first.date} {first.score} → {last.date}{" "}
                            {last.score}（
                            {delta !== null && delta > 0 ? "+" : ""}
                            {delta}，{points.length} 个时间点）
                          </span>
                        </>
                      ) : points.length === 1 ? (
                        <span className="text-sm text-muted-foreground">
                          {points[0].date} 首次记录 {points[0].score} 分 ——
                          再有新记录才画得出曲线
                        </span>
                      ) : (
                        <span className="text-sm text-muted-foreground">
                          暂无时间点
                        </span>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </section>

      {/* ---------- 评分维度（真实） ---------- */}
      <details
        open
        className="group rounded-lg border border-rule bg-card/60 px-4 py-3 open:bg-card"
      >
        <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
          <span>
            <h2 className="text-lg font-semibold">评分维度</h2>
            <span className="mt-0.5 block text-xs text-muted-foreground">
              点评 Agent 实际打过的维度，满分 {PROMPT_SCORE_MAX}
            </span>
          </span>
          <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>
        <div className="mt-4 border-t border-rule pt-4">
          {report.promptDimensions.length === 0 ? (
            <p className="text-sm leading-relaxed text-muted-foreground">
              还没有点评记录，维度要等点评 Agent 打过分才会出现。
            </p>
          ) : (
            <ul className="flex flex-col gap-2">
              {report.promptDimensions.map((dimension, index) => (
                // key 不能只用 dimension.name：同一维度名可能在多讲里各出现一次
                // （例如「代码质量：边界处理」在 1 讲和 12 讲都有），
                // name 相同就会触发 React 的 duplicate key 警告（本轮实测 7 条）。
                // 加 index 兜底：顺序稳定，且不需要维度名唯一。
                <li
                  key={`${dimension.name}-${index}`}
                  className="flex flex-wrap items-center gap-x-3 gap-y-2"
                >
                  <span className="min-w-0 flex-1 text-base text-foreground sm:w-40 sm:flex-none">
                    {dimension.name}
                  </span>
                  {/* 维度分本身就是 0~100（`ReviewerOutputSchema`），
                      不再过 `masteryToPercent` —— 那是给 0~5 的掌握度用的。 */}
                  <Progress
                    value={dimension.averageScore}
                    label={`${dimension.name} ${dimension.averageScore} / ${PROMPT_SCORE_MAX}`}
                    className="order-last basis-full sm:order-none sm:flex-1 sm:basis-0"
                  />
                  <span className="w-20 shrink-0 text-right text-base font-medium text-foreground tabular-nums">
                    {dimension.averageScore} / {PROMPT_SCORE_MAX}
                  </span>
                  <span className="w-14 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                    {dimension.samples} 次
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </details>

      {/* ---------- 趋势 ---------- */}
      <section aria-label="掌握度趋势">
        <h2 className="text-xl font-semibold">掌握度趋势</h2>
        <div className="mt-3">
          <TrendChart points={report.masteryTrend} />
        </div>
      </section>

      {/* ---------- 薄弱点与建议 ---------- */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section aria-label="薄弱点">
          <h2 className="text-xl font-semibold">薄弱点</h2>
          {report.weaknesses.length === 0 ? (
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
              还没有错题记录。
            </p>
          ) : (
            <ul className="mt-3 flex flex-col gap-2">
              {report.weaknesses.map((weak) => (
                <li key={weak.concept}>
                  <Link
                    href={`/learn/${weak.concept}`}
                    className="flex items-center justify-between gap-2 rounded-lg border border-rule px-3.5 py-2.5 text-base transition-colors hover:border-ring/60"
                  >
                    <span className="font-medium">{weak.concept}</span>
                    <Badge variant="levelMid">{weak.issue}</Badge>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section aria-label="学习建议">
          <h2 className="text-xl font-semibold">建议</h2>
          <ul className="mt-3 flex flex-col gap-2">
            {report.recommendations.map((recommendation) => (
              <li
                key={recommendation}
                className="rounded-lg border border-rule px-3.5 py-2.5 text-base leading-relaxed"
              >
                {recommendation}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* ---------- 路径调整记录 ---------- */}
      {report.adjustments.length > 0 && (
        <details className="group rounded-lg border border-rule bg-card/60 px-4 py-3 open:bg-card">
          <summary className="flex cursor-pointer list-none items-center justify-between gap-3">
            <span>
              <h2 className="text-lg font-semibold">路径调整记录</h2>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                系统自动检测并按紧迫性排序的建议，来自答题评分时的实时分析
              </span>
            </span>
            <ChevronDown className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-4 grid gap-3 border-t border-rule pt-4 sm:grid-cols-2">
            {report.adjustments.map((adj, i) => (
              <div
                key={`${adj.date}-${i}`}
                className="flex gap-2.5 rounded-lg border border-rule bg-muted/20 px-4 py-3"
              >
                <span className="mt-0.5">{pickAdjustmentIcon(adj)}</span>
                <div className="min-w-0">
                  <p className="text-base font-medium text-foreground">
                    {adj.reason}
                  </p>
                  <p className="mt-0.5 text-sm leading-relaxed text-muted-foreground">
                    {adj.action}
                  </p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {adj.date}
                  </p>
                </div>
              </div>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}

function pickAdjustmentIcon(adj: PathAdjustment) {
  if (adj.reason.includes("连续") && adj.reason.includes("校验")) {
    return <AlertTriangle className="size-4 shrink-0 text-warn-ink" />;
  }
  if (adj.reason.includes("错题")) {
    return <Lightbulb className="size-4 shrink-0 text-primary-ink" />;
  }
  if (adj.reason.includes("下降")) {
    return <RotateCcw className="size-4 shrink-0 text-danger-ink" />;
  }
  return <ArrowRight className="size-4 shrink-0 text-ok-ink" />;
}

/** 一个总览数字。`hint` 用来交代这个数量纲是什么，避免读者自己猜。 */
const STAT_ICONS: Record<
  string,
  React.ComponentType<{ className?: string }>
> = {
  已掌握模块: BookOpenCheck,
  平均掌握度: TrendingUp,
  累计答题: Hash,
  "Prompt 平均分": Award,
};

function StatCard({
  label,
  value,
  unit,
  hint,
}: {
  label: string;
  value: string;
  unit?: string;
  hint?: string;
}) {
  const Icon = STAT_ICONS[label];

  return (
    <Card className="group relative overflow-hidden transition-colors hover:bg-muted/30">
      <CardHeader className="pb-2">
        <div className="flex items-center gap-2">
          {Icon ? (
            <span className="flex size-7 items-center justify-center rounded-lg bg-primary/10 text-primary-ink transition-colors group-hover:bg-primary/15">
              <Icon className="size-3.5" />
            </span>
          ) : null}
          <CardTitle className="text-15 font-medium text-muted-foreground">
            {label}
          </CardTitle>
        </div>
      </CardHeader>
      <CardContent>
        <p className="text-3xl font-semibold tracking-tight tabular-nums">
          {value}
          {unit ? (
            <span className="ml-1 text-base font-normal text-muted-foreground">
              {unit}
            </span>
          ) : null}
        </p>
        {hint ? (
          <p className="mt-1.5 text-sm leading-relaxed text-muted-foreground">
            {hint}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
