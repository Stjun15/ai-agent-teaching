"use client";

/**
 * 复刻页的阶段验收区（页面内自动核验版）。
 *
 * 分工
 * ----
 * - 采集：学生授权项目目录 → 浏览器只读扫描白名单文件 → 快照存 sessionStorage；
 * - 静态检查：对采集快照跑 `verifyPhase`（与悬浮球 verify_phase 同一套规则），
 *   ✓/✗ 由代码算出，失败项带修复指引；
 * - 运行验证：静态检查看不到的事实（真的起服务、真的重启）只能学生亲手确认，
 *   面板给操作步骤，绝不由代码代勾；
 * - 阶段通过：静态全过 + 运行全确认 → 记下通过时间（localStorage），
 *   导航与动作条据此解锁「下一阶段」。
 *
 * 整模块点评是另一件事：六个阶段都通过后再交给点评 Agent 打分，单独一块，
 * 不与阶段验收混在同一个分数里。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  Bot,
  CheckCircle2,
  ChevronRight,
  FileText,
  FolderOpen,
  Lock,
  RefreshCw,
  ShieldCheck,
  XCircle,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCodeStore } from "@/stores";
import type { CollectResult } from "@/lib/collect-student-code";
import {
  buildCodeEvidence,
  getCollectedSnapshot,
} from "@/lib/collect-student-code";
import { isPhaseComplete, type CheckResult } from "@/lib/auto-verify";
import { getPhaseRules } from "@/lib/verify-rules";
import {
  clearPhaseVerified,
  getPhaseProgress,
  markPhaseVerified,
  setRuntimeConfirm,
  verifiedPhaseCount,
} from "@/lib/replica-progress";
import { refreshCheck } from "@/lib/replica-check-store";
import {
  usePhaseCheck,
  useReplicaProgress,
  useReviewResult,
} from "@/hooks/use-replica-verification";

interface CheckGroup {
  label: string;
  rows: Array<{ label: string; ok: boolean; detail: string; nested: boolean }>;
  passed: number;
}

/** 把扁平的检查列表按「文件规则 → 子模式」重新分组（面板要分组计数）。 */
function groupChecks(checks: readonly CheckResult[]): CheckGroup[] {
  const groups: CheckGroup[] = [];
  for (const check of checks) {
    const nested = check.label.startsWith("  ");
    const row = {
      label: check.label.trim(),
      ok: check.ok,
      detail: check.detail,
      nested,
    };
    if (nested && groups.length > 0) {
      const group = groups[groups.length - 1];
      group.rows.push(row);
      if (check.ok) group.passed += 1;
    } else {
      groups.push({
        label: check.label.trim(),
        rows: [row],
        passed: check.ok ? 1 : 0,
      });
    }
  }
  return groups;
}

function formatWhen(ts: number | null): string {
  if (!ts) return "";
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

export function ReplicaAcceptance({
  moduleId,
  phaseIndex,
  phaseTitle,
  acceptanceScript,
}: {
  moduleId: string;
  phaseIndex: number;
  phaseTitle: string;
  acceptanceScript?: string;
}) {
  const check = usePhaseCheck(phaseIndex);
  const progress = useReplicaProgress();
  const phaseProgress = getPhaseProgress(progress, phaseIndex);
  const runtimeConfirmed = phaseProgress.runtimeOk;

  const validationStatus = useCodeStore((state) => state.validationStatus);
  const validationResult = useCodeStore((state) => state.validationResult);

  const router = useRouter();
  const [collecting, setCollecting] = useState(false);
  const reviewResult = useReviewResult(phaseIndex);
  const reviewPassed =
    reviewResult !== null &&
    reviewResult.total > 0 &&
    !reviewResult.sparse &&
    reviewResult.passed === reviewResult.total;
  const reviewStale =
    reviewResult !== null &&
    check.collectedAt !== null &&
    reviewResult.collectedAt !== null &&
    check.collectedAt !== reviewResult.collectedAt;
  const [stoppedEarly, setStoppedEarly] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);

  const report = check.report;
  const groups = useMemo(
    () => (report ? groupChecks(report.checks) : []),
    [report],
  );
  const runtimeRules =
    report?.runtime ?? getPhaseRules(phaseIndex)?.runtime ?? [];
  const runtimeOk = runtimeRules.filter((item) =>
    runtimeConfirmed.includes(item.label),
  ).length;
  const complete = isPhaseComplete(report, runtimeConfirmed);
  const verified = phaseProgress.verifiedAt !== null;
  const moduleVerified = verifiedPhaseCount(progress);

  const inputRef = useRef<HTMLInputElement>(null);

  // 进复刻清掉其它讲留下的草稿与点评结果（与 ModuleWorkspace 同一规则）。
  useEffect(() => {
    useCodeStore.getState().syncModule(moduleId);
  }, [moduleId]);

  // 刷新后把会话里还留着的采集快照还原成证据，交给悬浮球的点评请求。
  useEffect(() => {
    const snapshot = getCollectedSnapshot();
    if (!snapshot) return;
    const files = Object.entries(snapshot.files).map(([path, content]) => ({
      path,
      content,
      truncated: false,
    }));
    useCodeStore.getState().setCode(buildCodeEvidence(files));
  }, []);

  // 达到/失去通过条件时同步落盘。报告为 null 或稀疏时不撤销历史通过 ——
  // 那只是「这次没读到代码」，不是学生退步。
  useEffect(() => {
    if (!report || report.sparse) return;
    if (complete) markPhaseVerified(phaseIndex);
    else clearPhaseVerified(phaseIndex);
  }, [complete, phaseIndex, report]);

  /** FileList（webkitdirectory）→ 证据 Markdown + sessionStorage + 本阶段重算。 */
  const applyCollected = async (run: () => Promise<CollectResult>) => {
    setCollecting(true);
    setCollectError(null);
    try {
      const result = await run();
      const evidence = buildCodeEvidence(result.files);
      useCodeStore.getState().setCode(evidence);
      setStoppedEarly(result.stoppedEarly);
      refreshCheck(phaseIndex);
    } catch (error: unknown) {
      // 用户取消选择（AbortError）不当作失败，只清提示。
      if (error instanceof DOMException && error.name === "AbortError") {
        setCollectError(null);
      } else {
        setCollectError(
          error instanceof Error ? error.message : "采集失败，请重试。",
        );
      }
    } finally {
      setCollecting(false);
    }
  };

  const handleCollect = async () => {
    const { showDirectoryPickerSupported } =
      await import("@/lib/collect-student-code");
    // secure context（HTTPS / localhost）：走 File System Access API。
    if (showDirectoryPickerSupported()) {
      await applyCollected(async () => {
        const { collectStudentCode, getLastCollectResult } =
          await import("@/lib/collect-student-code");
        await collectStudentCode();
        return (
          getLastCollectResult() ?? {
            files: [],
            stoppedEarly: false,
            skippedCount: 0,
          }
        );
      });
      return;
    }
    // http 公网入口：showDirectoryPicker 不存在 → 触发隐藏的
    // webkitdirectory input（普通文件选择器，不受 secure context 限制）。
    inputRef.current?.click();
  };

  const handleInputChange = async (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    await applyCollected(async () => {
      const { collectFromFileList } =
        await import("@/lib/collect-student-code");
      return collectFromFileList(files);
    });
    event.target.value = "";
  };

  /** 只重跑规则，不重新弹授权 —— 复核的是同一份已采集内容。 */
  const runChecks = () => {
    if (!getCollectedSnapshot()) {
      void handleCollect();
      return;
    }
    refreshCheck(phaseIndex);
  };

  // 跳转到独立的验收评语页；autorun=1 表示进页即自动跑当前阶段。
  const openReview = (autoRun: boolean) => {
    router.push(`/review?phase=${phaseIndex}${autoRun ? "&autorun=1" : ""}`);
  };

  const staticPassed = report?.passed ?? 0;
  const staticTotal = report?.total ?? 0;
  const statusLabel = verified
    ? "已通过"
    : report?.sparse
      ? "代码未匹配"
      : report
        ? "进行中"
        : "未验收";
  // 有快照但路径对不上时，重跑规则没有意义，顶部按钮改为重新采集；
  // 还没采集时顶部不出按钮，入口只留下面采集卡里的那一个。
  const topAction = report?.sparse ? "重新采集" : "重新验收";
  const handleTopAction = report && !report.sparse ? runChecks : handleCollect;

  return (
    <div className="flex flex-col gap-4">
      <p className="sr-only" aria-live="polite">
        {`${phaseTitle}：静态检查 ${staticPassed} / ${staticTotal}，运行验证 ${runtimeOk} / ${runtimeRules.length}，${statusLabel}`}
      </p>

      {/* ---- 核验对象：说清核的是什么、不会做什么 ---- */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rule/70 bg-background/60 px-3 py-2">
        <p className="flex min-w-0 items-start gap-1.5 text-15 text-muted-foreground">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-primary-ink" />
          <span>
            核验对象：{phaseTitle}（第 {phaseIndex + 1} 阶段）·
            只读本阶段相关文件， 不执行你的代码
          </span>
        </p>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            disabled={!check.fileCount || collecting}
            onClick={() => openReview(true)}
          >
            <Bot className="mr-1.5 size-3.5" aria-hidden />让 Agent 验收
          </Button>
          {report ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={collecting}
              onClick={handleTopAction}
            >
              {collecting ? "采集中…" : topAction}
            </Button>
          ) : null}
        </div>
      </div>

      {/* ---- Agent 结论卡：与评语页共用结构化结果，不埋在长文本里 ---- */}
      {reviewResult && reviewResult.total > 0 ? (
        <div
          className={
            "flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3.5 py-2.5 " +
            (reviewPassed
              ? "border-ok/40 bg-ok-soft"
              : reviewResult.sparse
                ? "border-warn/40 bg-warn-soft"
                : "border-danger/30 bg-danger-soft")
          }
        >
          <div className="flex min-w-0 items-center gap-2">
            {reviewPassed ? (
              <CheckCircle2
                className="size-4 shrink-0 text-ok-ink"
                aria-hidden
              />
            ) : (
              <AlertTriangle
                className={
                  "size-4 shrink-0 " +
                  (reviewResult.sparse ? "text-warn-ink" : "text-danger-ink")
                }
                aria-hidden
              />
            )}
            <p className="min-w-0 text-15 text-foreground">
              {reviewResult.sparse ? (
                <>
                  Agent 核验：
                  <span className="font-semibold text-warn-ink">
                    采集目录未匹配
                  </span>
                </>
              ) : (
                <>
                  Agent 核验：
                  <span
                    className={
                      "font-semibold " +
                      (reviewPassed ? "text-ok-ink" : "text-danger-ink")
                    }
                  >
                    {reviewResult.passed} / {reviewResult.total}{" "}
                    {reviewPassed ? "通过" : "未通过"}
                  </span>
                  {reviewPassed ? (
                    reviewResult.improvements > 0 ? (
                      <span className="ml-2 text-muted-foreground">
                        改进建议 {reviewResult.improvements} 条
                      </span>
                    ) : null
                  ) : (
                    <span className="ml-2 text-muted-foreground">
                      待修复{" "}
                      {reviewResult.failures.length ||
                        reviewResult.total - reviewResult.passed}{" "}
                      项
                    </span>
                  )}
                </>
              )}
            </p>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {reviewStale ? (
              <span className="text-sm text-warn-ink">快照已更新</span>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => openReview(false)}
            >
              {reviewPassed ? "查看完整评语" : "查看修复指引"}
            </Button>
          </div>
        </div>
      ) : null}

      {/* ---- 采集：唯一需要授权的地方 ---- */}
      <div className="rounded-lg border bg-card px-3.5 py-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 items-start gap-2.5">
            <FolderOpen className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0">
              <h3 className="text-15 font-semibold">
                {check.fileCount > 0
                  ? `已收集 ${check.fileCount} 个文件`
                  : "还没有采集项目代码"}
              </h3>
              <p className="mt-0.5 text-sm leading-relaxed break-words text-muted-foreground">
                {collecting
                  ? "正在只读扫描你的项目…"
                  : collectError
                    ? collectError
                    : check.fileCount > 0
                      ? `${check.samplePaths.join(" · ")}${check.fileCount > check.samplePaths.length ? " …" : ""}${check.collectedAt ? ` · 上次采集 ${formatWhen(check.collectedAt)}` : ""}${stoppedEarly ? "（达上限，仅一部分）" : ""}`
                      : "点右侧按钮授权项目文件夹，只读扫描源码与配置，不碰 node_modules 与构建产物"}
              </p>
            </div>
          </div>
          <input
            ref={inputRef}
            type="file"
            {...({ webkitdirectory: "", directory: "" } as Record<
              string,
              string
            >)}
            multiple
            aria-hidden
            tabIndex={-1}
            className="hidden"
            onChange={handleInputChange}
          />
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={collecting}
            onClick={handleCollect}
          >
            {check.fileCount > 0 ? (
              <RefreshCw className="mr-1.5 size-3.5" />
            ) : (
              <FolderOpen className="mr-1.5 size-3.5" />
            )}
            {collecting
              ? "采集中…"
              : check.fileCount > 0
                ? "重新采集"
                : "选择项目文件夹"}
          </Button>
        </div>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          浏览器确认框显示的是目录内全部文件（演示项目为 11
          个）；页面只读取源码/配置白名单文件，点开头的隐藏文件（.env.local、.gitignore）会跳过，实际采集{" "}
          {check.fileCount > 0 ? check.fileCount : 9} 个。
        </p>
      </div>

      {report?.sparse ? (
        <div className="flex items-start gap-2 rounded-lg border border-warn/40 bg-warn-soft px-3 py-2.5 text-15 leading-relaxed text-warn-ink">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          <span>
            采集的文件里没有本阶段规则要求的任何路径——可能项目目录选错，或文件超出采集范围。
            请确认选的是教学平台项目本体，再点「重新采集」。
          </span>
        </div>
      ) : null}

      {/* ---- 静态检查：按文件分组，失败项带修复指引 ---- */}
      {report && !report.sparse ? (
        <section aria-label="静态检查" className="flex flex-col gap-2">
          <div className="flex items-center justify-between gap-2 px-1">
            <h3 className="text-sm font-medium text-muted-foreground">
              本地速查（即时勾叉，不写报告）
            </h3>
            <span className="text-sm text-foreground tabular-nums">
              {staticPassed} / {staticTotal}
            </span>
          </div>
          {groups.map((group) => (
            <div
              key={group.label}
              className="overflow-hidden rounded-lg border border-rule/70 bg-card"
            >
              <header className="flex items-center justify-between gap-2 border-b border-rule/60 bg-muted/25 px-3 py-1.5">
                <h3 className="min-w-0 text-sm font-medium break-words">
                  {group.label}
                </h3>
                <span
                  className={
                    "shrink-0 text-sm tabular-nums " +
                    (group.passed === group.rows.length
                      ? "text-ok-ink"
                      : "text-danger-ink")
                  }
                >
                  {group.passed} / {group.rows.length}
                </span>
              </header>
              <ul>
                {group.rows.map((row, i) => (
                  <li
                    key={row.label + i}
                    className={
                      "flex items-start gap-2 border-t border-rule/40 px-3 py-1.5 first:border-t-0 " +
                      (row.nested ? "pl-8" : "")
                    }
                  >
                    {row.ok ? (
                      <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-ok-ink" />
                    ) : (
                      <XCircle className="mt-0.5 size-4 shrink-0 text-danger-ink" />
                    )}
                    <div className="min-w-0">
                      <p className="text-sm leading-relaxed break-words">
                        {row.label}
                      </p>
                      <p
                        className={
                          "mt-0.5 text-sm leading-relaxed break-words " +
                          (row.ok ? "text-muted-foreground" : "text-danger-ink")
                        }
                      >
                        {row.detail}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </div>
          ))}
        </section>
      ) : !report ? (
        <div className="rounded-lg border border-dashed border-muted-foreground/80 px-4 py-4 text-center">
          <p className="text-15 text-muted-foreground">
            {verified
              ? "这个阶段已记录为通过。本次会话还没采集代码，重新采集可以复核一遍。"
              : "采集一次项目代码，这里会逐条列出本阶段的检查结果与修复指引。"}
          </p>
        </div>
      ) : null}

      {/* ---- 运行验证：学生亲手确认，代码不代勾 ---- */}
      {runtimeRules.length > 0 ? (
        <section
          aria-label="运行验证"
          className="rounded-lg border border-warn/40 bg-warn-soft px-3 py-2.5"
        >
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="text-15 font-semibold text-warn-ink">运行验证</h3>
            <span className="text-sm text-warn-ink tabular-nums">
              已确认 {runtimeOk} / {runtimeRules.length} ·
              静态检查替代不了这一步
            </span>
          </header>
          <ul className="mt-2 space-y-2">
            {runtimeRules.map((item) => {
              const confirmed = runtimeConfirmed.includes(item.label);
              return (
                <li
                  key={item.label}
                  className="rounded-md border border-warn/25 bg-card/70 px-3 py-1.5"
                >
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="flex items-center gap-1.5 text-sm font-medium">
                        {confirmed ? (
                          <CheckCircle2 className="size-3.5 shrink-0 text-ok-ink" />
                        ) : null}
                        <span className="break-words">{item.label}</span>
                      </p>
                      <p className="mt-0.5 text-sm leading-relaxed break-words text-muted-foreground">
                        {item.steps}
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant={confirmed ? "outline" : "default"}
                      onClick={() =>
                        setRuntimeConfirm(phaseIndex, item.label, !confirmed)
                      }
                    >
                      {confirmed ? "撤销确认" : "确认通过"}
                    </Button>
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ) : null}

      {/* ---- 阶段小结：三格对账，自动保存 ---- */}
      <section aria-label="验收小结" className="flex flex-col gap-1.5">
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border border-rule/70 bg-rule/60 sm:grid-cols-3">
          <div className="bg-card px-3 py-2">
            <dt className="text-sm text-muted-foreground">静态检查</dt>
            <dd className="mt-0.5 text-15 font-medium tabular-nums">
              {report?.sparse
                ? "路径不匹配"
                : staticTotal > 0
                  ? `${staticPassed} / ${staticTotal}`
                  : "未采集"}
            </dd>
          </div>
          <div className="bg-card px-3 py-2">
            <dt className="text-sm text-muted-foreground">运行验证</dt>
            <dd className="mt-0.5 text-15 font-medium tabular-nums">
              {runtimeOk} / {runtimeRules.length}
            </dd>
          </div>
          <div className="bg-card px-3 py-2">
            <dt className="text-sm text-muted-foreground">阶段状态</dt>
            <dd
              className={
                "mt-0.5 text-15 font-medium " +
                (verified
                  ? "text-ok-ink"
                  : report
                    ? "text-warn-ink"
                    : "text-muted-foreground")
              }
            >
              {statusLabel}
            </dd>
          </div>
        </dl>
        <p className="text-sm text-muted-foreground">
          验收结果自动保存 · 刷新不丢
          {verified && phaseProgress.verifiedAt
            ? ` · 通过于 ${formatWhen(phaseProgress.verifiedAt)}`
            : ""}
        </p>
      </section>

      {/* ---- 验收脚本：本机终端逐条跑 ---- */}
      {acceptanceScript ? (
        <details className="rounded-lg border border-rule/70 bg-card px-3 py-2">
          <summary className="flex cursor-pointer items-center gap-1.5 text-sm font-medium text-muted-foreground transition-colors hover:text-foreground">
            <FileText className="size-3.5" />
            本阶段验收命令
            <span className="text-sm font-normal">可展开 · 完整版在讲义</span>
          </summary>
          <pre className="mt-2 max-h-64 overflow-auto rounded-md bg-muted/40 p-3 font-mono text-sm leading-relaxed whitespace-pre">
            {acceptanceScript}
          </pre>
        </details>
      ) : null}

      {/* ---- 整模块点评：计分项，六阶段全过后再提交 ---- */}
      <section className="rounded-lg border bg-card px-3.5 py-2.5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-15 font-semibold">整模块点评</h3>
              <span className="rounded-full border border-rule bg-muted/40 px-2 py-0.5 text-sm text-muted-foreground">
                计分项
              </span>
              <span className="inline-flex items-center gap-1 text-sm text-muted-foreground">
                <Lock className="size-3" />
                {moduleVerified} / 6
              </span>
            </div>
            <p className="mt-1 text-15 leading-relaxed text-muted-foreground">
              六个阶段都验收通过后提交。点评 Agent
              会给项目打分，并写入掌握度、学习报告与成长曲线。
            </p>
            {validationStatus === "done" && validationResult ? (
              <p className="mt-1 text-15 text-ok-ink">
                最新点评 {validationResult.totalScore} / 100 ·{" "}
                {validationResult.level}
              </p>
            ) : (
              <p className="mt-1 text-sm text-muted-foreground">
                还没有点评结果。
              </p>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button
              type="button"
              size="sm"
              disabled={moduleVerified < 6}
              onClick={() =>
                router.push(`/review?phase=${phaseIndex}&thread=review`)
              }
            >
              <Bot className="mr-1.5 size-3.5" />
              {moduleVerified < 6
                ? `还差 ${6 - moduleVerified} 个阶段`
                : "去点评"}
              <ChevronRight className="ml-0.5 size-3.5" />
            </Button>
          </div>
        </div>
      </section>
    </div>
  );
}
