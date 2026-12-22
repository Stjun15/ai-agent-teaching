"use client";

/**
 * 评语页的结论区与下一步 —— 把「验收结果 → 怎么改 → 怎么再提交」讲清楚。
 *
 * 三种结论各自对应一条明确的下一步：
 * - 未通过：待修复清单（文件 + 修复指引）+「重新采集并复验」；
 * - 通过：可改进项（不计入通过）+ 运行验证 / 下一阶段 / 整模块点评；
 * - 采集未匹配：重新选择项目文件夹。
 *
 * 所有结论都带「基于哪次采集快照」的时间，快照更新后提示结论已过期，
 * 避免学生改完代码没重新采集、拿旧结论当新结果。
 */

import {
  AlertTriangle,
  ArrowRight,
  Bot,
  CheckCircle2,
  ChevronRight,
  FileText,
  FolderOpen,
  Loader2,
  RefreshCw,
  ShieldCheck,
  Wrench,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import type { ReplicaProgress } from "@/lib/replica-progress";
import { getPhaseProgress, verifiedPhaseCount } from "@/lib/replica-progress";
import type {
  ReplicaReviewResult,
  ReviewFailure,
} from "@/lib/replica-review-result";
import { VERIFY_RULES } from "@/lib/verify-rules";
import { cn } from "@/lib/utils";

const PHASES = VERIFY_RULES.map((rule) => ({
  index: rule.phaseIndex,
  title: rule.title,
}));

function formatWhen(ts: number): string {
  const date = new Date(ts);
  const now = new Date();
  const hm = date.toLocaleTimeString("zh-CN", {
    hour: "2-digit",
    minute: "2-digit",
  });
  return date.toDateString() === now.toDateString()
    ? `今天 ${hm}`
    : `${date.toLocaleDateString("zh-CN", { month: "numeric", day: "numeric" })} ${hm}`;
}

function SnapshotLine({
  result,
  snapshotAt,
  snapshotFileCount,
}: {
  result: ReplicaReviewResult;
  snapshotAt: number | null;
  snapshotFileCount: number;
}) {
  const collectedAt = result.collectedAt ?? snapshotAt;
  const fileCount = result.fileCount || snapshotFileCount;
  return (
    <p className="mt-0.5 text-sm text-muted-foreground">
      {collectedAt
        ? `基于 ${formatWhen(collectedAt)} 采集的 ${fileCount} 个文件`
        : "基于当前会话的采集快照"}
      {result.at ? ` · 核验于 ${formatWhen(result.at)}` : ""}
    </p>
  );
}

function StaleNote({
  snapshotAt,
  onVerify,
  busy,
}: {
  snapshotAt: number | null;
  onVerify: () => void;
  busy: boolean;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-warn/30 bg-card/70 px-3 py-2 text-sm text-warn-ink">
      <span className="flex items-start gap-1.5">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        采集快照已更新
        {snapshotAt ? `（${formatWhen(snapshotAt)}）` : ""}
        ，上面的结论对应旧代码，建议重新验收。
      </span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={busy}
        onClick={onVerify}
      >
        重新验收最新代码
      </Button>
    </div>
  );
}

function ErrorStrip({
  error,
  onRetry,
}: {
  error: string;
  onRetry: () => void;
}) {
  return (
    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md bg-danger-soft px-3 py-2 text-sm text-danger-ink">
      <span className="flex items-start gap-1.5">
        <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
        {error}
      </span>
      <Button type="button" size="sm" variant="outline" onClick={onRetry}>
        重试
      </Button>
    </div>
  );
}

function FailureList({
  failures,
  count,
}: {
  failures: ReviewFailure[];
  count: number;
}) {
  return (
    <section
      aria-label="待修复清单"
      className="rounded-xl border border-danger/25 bg-card px-4 py-3"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="flex items-center gap-1.5 text-15 font-semibold">
          <Wrench className="size-4 text-danger-ink" aria-hidden />
          待修复清单
          <span className="rounded-full bg-danger-soft px-1.5 py-0.5 text-sm text-danger-ink tabular-nums">
            {count}
          </span>
        </h2>
        <span className="text-sm text-muted-foreground">
          在本地项目改完后，回到这里重新采集并复验
        </span>
      </header>
      {failures.length > 0 ? (
        <ol className="mt-2.5 flex flex-col gap-2">
          {failures.map((failure, index) => (
            <li
              key={`${failure.label}-${index}`}
              className="rounded-lg border border-rule/70 bg-background/60 px-3 py-2"
            >
              <div className="flex flex-wrap items-baseline justify-between gap-2">
                <p className="min-w-0 text-15 font-medium break-words">
                  <span className="mr-1.5 text-sm text-danger-ink tabular-nums">
                    {index + 1}.
                  </span>
                  {failure.label}
                </p>
                {failure.file ? (
                  <code className="flex items-center gap-1 font-mono text-sm break-all text-muted-foreground">
                    <FileText className="size-3 shrink-0" aria-hidden />
                    {failure.file}
                  </code>
                ) : null}
              </div>
              {failure.detail ? (
                <p className="mt-1 text-15 leading-relaxed break-words text-danger-ink">
                  {failure.detail}
                </p>
              ) : null}
            </li>
          ))}
        </ol>
      ) : (
        <p className="mt-2 text-15 leading-relaxed text-muted-foreground">
          具体 ✗ 项在下方完整评语里，按评语里的修复指引改完，再重新采集。
        </p>
      )}
    </section>
  );
}

function HowToFixLoop() {
  const steps = [
    { n: "1", title: "在本地项目改代码", desc: "按清单里的文件与指引改" },
    { n: "2", title: "重新采集并复验", desc: "只读扫描最新代码，自动再跑一遍" },
    {
      n: "3",
      title: "通过后继续",
      desc: "确认运行验证 → 下一阶段 / 整模块点评",
    },
  ];
  return (
    <ol
      aria-label="修复到提交的三步"
      className="flex flex-col gap-2 rounded-xl border border-rule/70 bg-card px-4 py-3 sm:flex-row sm:items-center sm:gap-3"
    >
      {steps.map((step, index) => (
        <li key={step.n} className="flex min-w-0 flex-1 items-start gap-2">
          <span
            aria-hidden
            className="mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full border border-rule bg-background text-sm font-medium text-muted-foreground tabular-nums"
          >
            {step.n}
          </span>
          <span className="min-w-0">
            <span className="block text-sm font-medium text-foreground">
              {step.title}
            </span>
            <span className="block text-sm leading-relaxed text-muted-foreground">
              {step.desc}
            </span>
          </span>
          {index < steps.length - 1 ? (
            <ChevronRight
              className="mt-0.5 hidden size-4 shrink-0 text-muted-foreground sm:block"
              aria-hidden
            />
          ) : null}
        </li>
      ))}
    </ol>
  );
}

function ImprovementList({ notes }: { notes: string[] }) {
  return (
    <section
      aria-label="可改进项"
      className="rounded-xl border border-rule/70 bg-card px-4 py-3"
    >
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 className="text-15 font-semibold">可改进项（不计入通过判定）</h2>
        <span className="text-sm text-muted-foreground">
          已经通过，可以按需继续优化
        </span>
      </header>
      <ul className="mt-2 flex list-disc flex-col gap-1 pl-5 text-15 leading-relaxed text-muted-foreground">
        {notes.map((note) => (
          <li key={note} className="break-words">
            {note}
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ReviewVerdict({
  phaseTitle,
  result,
  snapshotAt,
  snapshotFileCount,
  stale,
  busy,
  collecting,
  error,
  onVerify,
  onRecollect,
  onRetry,
}: {
  phaseTitle: string;
  result: ReplicaReviewResult | null;
  snapshotAt: number | null;
  snapshotFileCount: number;
  stale: boolean;
  busy: boolean;
  collecting: boolean;
  error: string | null;
  onVerify: () => void;
  onRecollect: () => void;
  onRetry: () => void;
}) {
  const hasSnapshot = snapshotAt !== null || snapshotFileCount > 0;

  if (collecting) {
    return (
      <section className="flex items-center gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3.5 text-15">
        <Loader2
          className="size-4 shrink-0 animate-spin text-primary-ink"
          aria-hidden
        />
        <span>正在只读扫描项目文件夹…</span>
      </section>
    );
  }

  if (busy) {
    return (
      <section className="flex items-center gap-2.5 rounded-xl border border-primary/25 bg-primary/5 px-4 py-3.5 text-15">
        <Loader2
          className="size-4 shrink-0 animate-spin text-primary-ink"
          aria-hidden
        />
        <span>Agent 正在核验「{phaseTitle}」…通常需要 6–10 秒</span>
      </section>
    );
  }

  if (!result) {
    return (
      <section className="rounded-xl border border-primary/25 bg-primary/5 px-4 py-3.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <ShieldCheck className="size-5 shrink-0 text-primary-ink" />
            <div className="min-w-0 text-15">
              {hasSnapshot ? (
                <>
                  <span className="font-medium text-foreground">
                    {phaseTitle}：
                  </span>
                  <span className="text-muted-foreground">
                    已采集 {snapshotFileCount} 个文件
                    {snapshotAt ? `（${formatWhen(snapshotAt)}）` : ""}
                    ，还没有验收
                  </span>
                </>
              ) : (
                <span className="text-muted-foreground">
                  当前阶段：{phaseTitle} · 还没有采集项目代码
                </span>
              )}
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {hasSnapshot ? (
              <>
                <Button type="button" size="sm" onClick={onVerify}>
                  <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
                  开始验收
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={onRecollect}
                >
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
                  重新采集
                </Button>
              </>
            ) : (
              <Button type="button" size="sm" onClick={onRecollect}>
                <FolderOpen className="mr-1.5 size-3.5" aria-hidden />
                选择项目文件夹并验收
              </Button>
            )}
          </div>
        </div>
        {error ? <ErrorStrip error={error} onRetry={onRetry} /> : null}
      </section>
    );
  }

  if (result.sparse) {
    return (
      <section className="rounded-xl border border-warn/40 bg-warn-soft px-4 py-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <AlertTriangle className="mt-0.5 size-5 shrink-0 text-warn-ink" />
            <div className="min-w-0 text-15">
              <p className="font-semibold text-warn-ink">
                采集目录未匹配：{phaseTitle}
              </p>
              <p className="mt-0.5 text-sm leading-relaxed text-warn-ink">
                采集的文件里没有本阶段规则要求的任何路径——可能项目目录选错，或文件超出采集范围。
                请确认选的是教学平台项目本体，再重新采集。
              </p>
            </div>
          </div>
          <Button type="button" size="sm" onClick={onRecollect}>
            <FolderOpen className="mr-1.5 size-3.5" aria-hidden />
            重新选择项目文件夹
          </Button>
        </div>
        {error ? <ErrorStrip error={error} onRetry={onRetry} /> : null}
      </section>
    );
  }

  const passed = result.passed === result.total && result.total > 0;
  const failureCount =
    result.failures.length || Math.max(0, result.total - result.passed);

  if (passed) {
    return (
      <div className="flex flex-col gap-3">
        <section className="rounded-xl border border-ok/40 bg-ok-soft px-4 py-3.5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-2.5">
              <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ok-ink" />
              <div className="min-w-0 text-15">
                <p>
                  <span className="font-medium text-foreground">
                    {phaseTitle}：
                  </span>
                  <span className="font-semibold text-ok-ink">
                    {result.passed} / {result.total} 通过
                  </span>
                  {result.improvements > 0 ? (
                    <span className="ml-2 text-muted-foreground">
                      改进建议 {result.improvements} 条（不影响通过）
                    </span>
                  ) : null}
                </p>
                <SnapshotLine
                  result={result}
                  snapshotAt={snapshotAt}
                  snapshotFileCount={snapshotFileCount}
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onVerify}
              >
                <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
                重新验收
              </Button>
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onRecollect}
              >
                <FolderOpen className="mr-1.5 size-3.5" aria-hidden />
                重新采集
              </Button>
            </div>
          </div>
          {stale ? (
            <StaleNote
              snapshotAt={snapshotAt}
              onVerify={onVerify}
              busy={busy}
            />
          ) : null}
          {error ? <ErrorStrip error={error} onRetry={onRetry} /> : null}
        </section>
        {result.improvementNotes.length > 0 ? (
          <ImprovementList notes={result.improvementNotes} />
        ) : null}
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <section className="rounded-xl border border-danger/30 bg-danger-soft px-4 py-3.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <XCircle className="mt-0.5 size-5 shrink-0 text-danger-ink" />
            <div className="min-w-0 text-15">
              <p>
                <span className="font-medium text-foreground">
                  {phaseTitle}：
                </span>
                <span className="font-semibold text-danger-ink">
                  {result.passed} / {result.total} 未通过
                </span>
                <span className="ml-2 text-muted-foreground">
                  待修复 {failureCount} 项
                </span>
              </p>
              <SnapshotLine
                result={result}
                snapshotAt={snapshotAt}
                snapshotFileCount={snapshotFileCount}
              />
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {stale ? (
              <Button type="button" size="sm" onClick={onVerify}>
                <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
                重新验收最新代码
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={onRecollect}>
                <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
                重新采集并复验
              </Button>
            )}
            {stale ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onRecollect}
              >
                <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
                重新采集
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={onVerify}
              >
                <ShieldCheck className="mr-1.5 size-3.5" aria-hidden />
                只重跑验收
              </Button>
            )}
          </div>
        </div>
        {stale ? (
          <StaleNote snapshotAt={snapshotAt} onVerify={onVerify} busy={busy} />
        ) : null}
        {error ? <ErrorStrip error={error} onRetry={onRetry} /> : null}
      </section>
      <FailureList failures={result.failures} count={failureCount} />
      <HowToFixLoop />
    </div>
  );
}

/**
 * 通过之后的下一步：运行验证 → 下一阶段 → 整模块点评。
 * 阶段是否通过仍以「静态全过 + 运行验证亲手确认」为准，静态通过不代勾运行项。
 */
export function ReviewNextStep({
  phaseIndex,
  phaseVerified,
  runtimeTotal,
  runtimeConfirmed,
  verifiedCount,
  onGoReplicaAccept,
  onNextPhase,
  onVerifyNextPhase,
  onSubmitModule,
}: {
  phaseIndex: number;
  phaseVerified: boolean;
  runtimeTotal: number;
  runtimeConfirmed: number;
  verifiedCount: number;
  onGoReplicaAccept: () => void;
  onNextPhase: () => void;
  onVerifyNextPhase: () => void;
  onSubmitModule: () => void;
}) {
  const runtimePending = Math.max(0, runtimeTotal - runtimeConfirmed);
  const nextPhase = PHASES[phaseIndex + 1];

  if (!phaseVerified) {
    if (runtimePending === 0) {
      return (
        <p className="rounded-xl border border-rule/70 bg-card px-4 py-3 text-sm text-muted-foreground">
          运行验证已确认，正在记录阶段通过状态…
        </p>
      );
    }
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-warn/40 bg-warn-soft px-4 py-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <AlertTriangle className="mt-0.5 size-4 shrink-0 text-warn-ink" />
          <div className="min-w-0 text-15">
            <p className="font-semibold text-warn-ink">
              静态检查已全部通过，还差 {runtimePending} 项运行验证
            </p>
            <p className="mt-0.5 text-sm leading-relaxed text-warn-ink">
              运行验证要你亲手确认（真的起服务、发一条消息看打字机）——静态检查替代不了。
            </p>
          </div>
        </div>
        <Button type="button" size="sm" onClick={onGoReplicaAccept}>
          去确认运行验证
          <ArrowRight className="size-3.5" aria-hidden />
        </Button>
      </section>
    );
  }

  if (nextPhase) {
    return (
      <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ok/40 bg-card px-4 py-3">
        <div className="flex min-w-0 items-start gap-2.5">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ok-ink" />
          <div className="min-w-0 text-15">
            <p className="font-semibold text-foreground">
              本阶段已通过 · 已通过 {verifiedCount} / {PHASES.length} 阶段
            </p>
            <p className="mt-0.5 text-sm text-muted-foreground">
              可以进入下一阶段，继续下一段的任务与验收。
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={onVerifyNextPhase}
          >
            验收下一阶段
          </Button>
          <Button type="button" size="sm" onClick={onNextPhase}>
            进入下一阶段：{nextPhase.title}
            <ArrowRight className="size-3.5" aria-hidden />
          </Button>
        </div>
      </section>
    );
  }

  return (
    <section className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-ok/40 bg-card px-4 py-3">
      <div className="flex min-w-0 items-start gap-2.5">
        <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-ok-ink" />
        <div className="min-w-0 text-15">
          <p className="font-semibold text-foreground">
            {verifiedCount >= PHASES.length
              ? "六个阶段全部通过"
              : "本阶段已通过"}
          </p>
          <p className="mt-0.5 text-sm text-muted-foreground">
            可以提交整模块点评，让点评 Agent 给项目打分。
          </p>
        </div>
      </div>
      <Button type="button" size="sm" onClick={onSubmitModule}>
        提交整模块点评
        <ArrowRight className="size-3.5" aria-hidden />
      </Button>
    </section>
  );
}

/**
 * 整模块点评线程的提交卡：六阶段进度、逐阶段状态、提交入口。
 * 六个阶段都通过才可提交；未通过时给出「去验收」的直达按钮。
 */
export function ModuleReviewCard({
  progress,
  results,
  latestScore,
  hasSnapshot,
  snapshotFileCount,
  busy,
  collecting,
  onSelectPhase,
  onSubmit,
  onRecollect,
}: {
  progress: ReplicaProgress;
  results: Readonly<Record<number, ReplicaReviewResult>>;
  latestScore: {
    totalScore: number;
    level: string;
    isCorrect: boolean;
  } | null;
  hasSnapshot: boolean;
  snapshotFileCount: number;
  busy: boolean;
  collecting: boolean;
  onSelectPhase: (index: number) => void;
  onSubmit: () => void;
  onRecollect: () => void;
}) {
  const verifiedCount = verifiedPhaseCount(progress);
  const allVerified = verifiedCount >= PHASES.length;
  const firstUnverified = PHASES.find(
    (phase) => getPhaseProgress(progress, phase.index).verifiedAt === null,
  );

  return (
    <section
      aria-label="整模块点评"
      className="rounded-xl border border-primary/25 bg-card px-4 py-3.5"
    >
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-15 font-semibold">整模块点评</h2>
            <span className="rounded-full border border-rule bg-muted/40 px-2 py-0.5 text-sm text-muted-foreground">
              计分项
            </span>
            <span className="text-sm text-muted-foreground tabular-nums">
              {verifiedCount} / {PHASES.length} 阶段已通过
            </span>
          </div>
          <p className="mt-1 text-15 leading-relaxed text-muted-foreground">
            {allVerified
              ? "六个阶段都已通过。提交后点评 Agent 会给项目打分，并写入掌握度、学习报告与成长曲线；改完代码先重新采集，再重新提交点评。"
              : "六个阶段都验收通过后才能提交。点评 Agent 会给项目打分，并写入掌握度、学习报告与成长曲线。"}
          </p>
          {latestScore ? (
            <p
              className={cn(
                "mt-1 text-15",
                latestScore.isCorrect ? "text-ok-ink" : "text-danger-ink",
              )}
            >
              最新点评 {latestScore.totalScore} / 100 · {latestScore.level}
            </p>
          ) : (
            <p className="mt-1 text-sm text-muted-foreground">
              {hasSnapshot
                ? `当前采集快照：${snapshotFileCount} 个文件`
                : "还没有点评结果。"}
            </p>
          )}
        </div>
        <div className="flex shrink-0 flex-wrap items-center gap-2">
          {allVerified ? (
            hasSnapshot ? (
              <>
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy || collecting}
                  onClick={onRecollect}
                >
                  <RefreshCw className="mr-1.5 size-3.5" aria-hidden />
                  重新采集
                </Button>
                <Button
                  type="button"
                  size="sm"
                  disabled={busy || collecting}
                  onClick={onSubmit}
                >
                  {busy ? (
                    <Loader2
                      className="mr-1.5 size-3.5 animate-spin"
                      aria-hidden
                    />
                  ) : (
                    <Bot className="mr-1.5 size-3.5" aria-hidden />
                  )}
                  {latestScore ? "重新提交点评" : "提交整模块点评"}
                </Button>
              </>
            ) : (
              <Button
                type="button"
                size="sm"
                disabled={collecting}
                onClick={onRecollect}
              >
                <FolderOpen className="mr-1.5 size-3.5" aria-hidden />
                选择项目文件夹
              </Button>
            )
          ) : (
            <>
              {firstUnverified ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => onSelectPhase(firstUnverified.index)}
                >
                  去验收：{firstUnverified.title}
                </Button>
              ) : null}
              <Button type="button" size="sm" disabled>
                还差 {PHASES.length - verifiedCount} 个阶段
              </Button>
            </>
          )}
        </div>
      </div>

      <ul className="mt-3 grid gap-1.5 sm:grid-cols-2 lg:grid-cols-3">
        {PHASES.map((phase) => {
          const verified =
            getPhaseProgress(progress, phase.index).verifiedAt !== null;
          const result = results[phase.index];
          const failed =
            result !== undefined &&
            result.total > 0 &&
            !result.sparse &&
            result.passed < result.total;
          return (
            <li key={phase.index}>
              <button
                type="button"
                onClick={() => onSelectPhase(phase.index)}
                className={cn(
                  "flex w-full items-center justify-between gap-2 rounded-lg border border-rule/70 bg-background/60 px-3 py-2 text-left text-sm transition-colors",
                  "hover:border-primary/30 hover:bg-card",
                )}
              >
                <span className="flex min-w-0 items-center gap-1.5">
                  {verified ? (
                    <CheckCircle2
                      className="size-3.5 shrink-0 text-ok-ink"
                      aria-hidden
                    />
                  ) : failed ? (
                    <XCircle
                      className="size-3.5 shrink-0 text-danger-ink"
                      aria-hidden
                    />
                  ) : (
                    <span
                      aria-hidden
                      className="size-3.5 shrink-0 rounded-full border border-rule"
                    />
                  )}
                  <span className="truncate">{phase.title}</span>
                </span>
                <span
                  className={cn(
                    "shrink-0 tabular-nums",
                    verified
                      ? "text-ok-ink"
                      : failed
                        ? "text-danger-ink"
                        : "text-muted-foreground",
                  )}
                >
                  {verified
                    ? "已通过"
                    : failed
                      ? `${result.passed}/${result.total}`
                      : "未验收"}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
