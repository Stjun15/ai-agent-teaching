"use client";

/**
 * 提交点评的接线层（2026-09-19 接通）
 *
 * 为什么单独成组件
 * --------------
 * `CodeEditor` 只管编辑——「提交」需要学生身份、一个真实会话、以及与
 * `/api/agent/validate` 的完整往返，这些属于接线层的事（编辑器文件头的
 * 注释从第一天就这么承诺：`onSubmit` 由外部注入）。此前没有注入方，
 * 「提交点评」按钮一直禁用，注释里写着「接线提交点：feat(integration)」
 * —— 就是现在。
 *
 * 会话从哪来
 * ---------
 * `ValidateSchema` 要求 `sessionId` 且必须是**本学生的真实会话**（服务端
 * 会查库校验归属）。学习页的对话走 `/api/chat`，不落库、没有会话 id，
 * 所以这里在首次提交时为该模块**开一个会话**（`POST /api/session`），
 * 之后本次挂载内的提交复用它 —— 每次提交都开会话会把 sessions 表刷成垃圾。
 *
 * 兜底点评的诚实展示
 * ----------------
 * 响应里的 `usedFallback` 为 true 时，分数与问题都是**编的**（模型没回来，
 * 系统给了个占位结果）。面板会明说「这次点评没能连上模型」，不让学生把
 * 兜底分数当成真实评价。
 */

import { useCallback, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ChevronDown,
  CircleCheck,
  Lightbulb,
  Loader2,
} from "lucide-react";

import { CodeEditor } from "@/components/code/code-editor";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { useElapsed } from "@/hooks/use-elapsed";
import { useCodeStore } from "@/stores";
import { submitValidation } from "@/lib/submit-validation";

export function ValidateSubmit({
  moduleId,
  redirectOnComplete = true,
  showReviewLinks = true,
}: {
  moduleId: string;
  /**
   * 提交成功后是否跳转该模块的 validate 步。通用七步的 imitate/validate
   * 卡里用默认跳转；platform-replica 结算阶段内嵌本组件时关掉 —— 复刻
   * 没有 validate 步（跳过去是 404），检验单就地展示。
   */
  redirectOnComplete?: boolean;
  /**
   * 未通过时是否给出「回概念讲解 / 观察示范」的链接。默认给；复刻模块的
   * 结算阶段关掉 —— 那一讲没有讲解步与示范步，链过去是死路。
   */
  showReviewLinks?: boolean;
}) {
  const router = useRouter();
  const [submitting, setSubmitting] = useState(false);
  // 兜底点评标记：store 的 ValidationResult 没有这个字段（那是库行的形状），
  // 放在组件 state 里，随结果一起交给面板做「这次分数不算数」的提示。
  const [usedFallback, setUsedFallback] = useState(false);
  // 本挂载内复用的会话。切模块/刷新后重建 —— 会话是廉价资源，缓存到
  // sessionStorage 反而要在模块切换时清理，得不偿失。
  const sessionIdRef = useRef<string | null>(null);

  const handleSubmit = useCallback(async (): Promise<void> => {
    if (submitting) return;
    const store = useCodeStore.getState();
    if (store.code.trim() === "") return;

    setSubmitting(true);

    // 先跳转，API 调用在后台继续 —— store 是全局的，validate 页会读到结果。
    if (redirectOnComplete) {
      router.push(`/learn/${moduleId}/validate`);
    }

    try {
      const result = await submitValidation({
        moduleId,
        content: store.code,
        sessionId: sessionIdRef.current,
      });
      sessionIdRef.current = result.sessionId;
      setUsedFallback(result.usedFallback);
    } catch {
      // 失败文案已经由 submitValidation 写进 store，这里只收尾。
    } finally {
      setSubmitting(false);
    }
  }, [moduleId, submitting, router, redirectOnComplete]);

  return (
    <div className="flex flex-col gap-4">
      <CodeEditor onSubmit={handleSubmit} submitting={submitting} />
      <ValidationReport
        usedFallback={usedFallback}
        moduleId={moduleId}
        showReviewLinks={showReviewLinks}
      />
    </div>
  );
}

/** 批改中提示：带等待秒数（百炼关思考后实测 6~10 秒，秒数走起来学生才安心）。 */
function ValidatingNotice() {
  const elapsed = useElapsed(true);
  return (
    <p
      className="flex items-center gap-2 rounded-lg border border-rule bg-muted/30 px-3 py-2.5 text-sm text-muted-foreground"
      role="status"
    >
      <Loader2 className="size-4 animate-spin" aria-hidden />
      点评 Agent 正在按评分维度逐项批改，已等 {elapsed} 秒（通常 10 秒左右）…
    </p>
  );
}

/** 点评结果面板：状态（批改中 / 失败 / 结果）三分支。 */
export function ValidationReport({
  usedFallback,
  moduleId,
  showReviewLinks,
}: {
  usedFallback: boolean;
  moduleId: string;
  showReviewLinks: boolean;
}) {
  const router = useRouter();
  const status = useCodeStore((state) => state.validationStatus);
  const result = useCodeStore((state) => state.validationResult);
  const counterExample = useCodeStore(
    (state) => state.validationCounterExample,
  );
  const error = useCodeStore((state) => state.validationError);

  if (status === "validating") {
    return <ValidatingNotice />;
  }

  if (status === "error") {
    return (
      <div
        className="flex flex-col gap-1 rounded-lg border border-destructive/40 bg-destructive/5 px-3 py-2.5 text-sm"
        role="alert"
      >
        <span className="flex items-center gap-1.5 font-medium">
          <AlertTriangle className="size-4" aria-hidden />
          这次点评没有完成
        </span>
        <span className="text-xs text-muted-foreground">
          {error} 你的内容还在编辑器里，改一改或直接再提交一次都行。
        </span>
      </div>
    );
  }

  if (status !== "done" || result === null) return null;

  const passed = result.isCorrect;
  return (
    <div className="flex flex-col gap-4 rounded-lg border border-rule bg-background px-4 py-3.5">
      {usedFallback ? (
        <p className="flex items-center gap-1.5 rounded-md bg-warn-soft px-2.5 py-1.5 text-xs text-warn-ink dark:bg-warn-soft dark:text-warn-ink">
          <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
          这次没能连上点评模型，以下是系统兜底的占位结果——分数仅供参考，别当真。
        </p>
      ) : null}
      {/* 总分与判定 */}
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
        <span className="text-2xl font-semibold tabular-nums">
          {result.totalScore}
          <span className="text-sm font-normal text-muted-foreground">
            {" "}
            / 100
          </span>
        </span>
        <span className="text-sm font-medium text-muted-foreground">
          {result.level}
        </span>
        {passed ? (
          <span className="flex items-center gap-1.5 text-sm font-medium text-ok-ink dark:text-ok-ink">
            <CircleCheck className="size-4" aria-hidden />
            通过
          </span>
        ) : (
          <span className="flex items-center gap-1.5 text-sm font-medium text-warn-ink dark:text-warn-ink">
            <AlertTriangle className="size-4" aria-hidden />
            还没通过
          </span>
        )}
      </div>

      {/* 维度得分 */}
      {result.dimensions.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {result.dimensions.map((dimension) => (
            <li key={dimension.name} className="flex items-center gap-3">
              <span className="w-24 shrink-0 text-xs">{dimension.name}</span>
              <Progress
                value={dimension.score}
                label={`${dimension.name} ${dimension.score} / 100`}
                className="flex-1"
              />
              <span className="w-14 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                {dimension.score} / 100
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* 问题清单 */}
      {result.issues.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {result.issues.map((issue, index) => (
            <li
              key={`${issue.type}-${index}`}
              className="flex flex-col gap-0.5 text-xs leading-relaxed"
            >
              <span className="flex items-center gap-2">
                <Badge
                  variant={issue.type === "严重错误" ? "outline" : "muted"}
                >
                  {issue.type}
                  {issue.deduction > 0 ? ` −${issue.deduction} 分` : ""}
                </Badge>
                <span className="text-muted-foreground">
                  影响「{issue.relatedDimension}」
                </span>
              </span>
              <span>{issue.detail}</span>
            </li>
          ))}
        </ul>
      ) : null}

      {/* 改进建议 */}
      {result.suggestions.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium">下一步建议</span>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-muted-foreground">
            {result.suggestions.map((suggestion) => (
              <li key={suggestion}>{suggestion}</li>
            ))}
          </ul>
        </div>
      ) : null}

      {/* 通过后的加餐：反面示范（默认收起，想练判断力的学生自己打开）。 */}
      {counterExample ? (
        <details className="group rounded-md border border-rule bg-muted/20 px-3 py-2">
          <summary className="flex cursor-pointer list-none items-center gap-1.5 text-xs font-medium">
            <Lightbulb
              className="size-3.5 shrink-0 text-primary-ink"
              aria-hidden
            />
            进阶加餐：看一个会丢分的反面写法
            <ChevronDown className="ml-auto size-3.5 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
          </summary>
          <div className="mt-2 flex flex-col gap-2 border-t border-rule pt-2 text-xs leading-relaxed">
            <div>
              <p className="text-muted-foreground">反面示范</p>
              <pre className="mt-1 rounded bg-background px-2 py-1.5 font-mono text-xs leading-relaxed whitespace-pre-wrap">
                {counterExample.answer}
              </pre>
            </div>
            <p>
              <span className="text-muted-foreground">为什么低分：</span>
              {counterExample.whyLowScore}
            </p>
            <div className="flex flex-wrap items-center gap-1">
              <span className="text-muted-foreground">涉及维度</span>
              {counterExample.relatedDimensions.map((dimension) => (
                <Badge key={dimension} variant="muted">
                  {dimension}
                </Badge>
              ))}
            </div>
          </div>
        </details>
      ) : null}

      {/* 未通过时先送学生回源头补概念，再回来改 —— 只在真实点评时给，
          兜底结果不算学生不会，不能据此劝人重学。 */}
      {!passed && !usedFallback && showReviewLinks ? (
        <div className="rounded-md border border-rule bg-muted/30 px-3 py-2.5 text-xs leading-relaxed">
          <p className="font-medium text-foreground">
            先回去补一下，改起来更快
          </p>
          <p className="mt-1 text-muted-foreground">
            上面这些失分点，大概率在前面两步就有答案：先回看概念讲解，再看一遍观察示范，然后按建议逐条改。
          </p>
          <div className="mt-2 flex flex-wrap gap-4">
            <Link
              href={`/learn/${moduleId}/explain`}
              className="font-medium underline underline-offset-2"
            >
              回看概念讲解
            </Link>
            <Link
              href={`/learn/${moduleId}/observe`}
              className="font-medium underline underline-offset-2"
            >
              再看观察示范
            </Link>
          </div>
        </div>
      ) : null}

      {result.totalScore > 90 ? (
        <Button
          onClick={() => router.push(`/learn/${moduleId}/visualize`)}
          className="self-start"
        >
          演示代码执行过程
        </Button>
      ) : (
        <div className="flex flex-wrap items-center gap-3">
          <Button
            variant="default"
            size="sm"
            onClick={() => {
              const ta = document.querySelector(
                'textarea[aria-label="代码编辑区"]',
              );
              if (ta instanceof HTMLElement) {
                ta.scrollIntoView({ behavior: "smooth", block: "center" });
                ta.focus();
              }
            }}
          >
            根据点评修改代码，重新提交
          </Button>
          <span className="text-xs text-muted-foreground">
            编辑器在上方，修改后点击“提交点评”即可再评一次
          </span>
        </div>
      )}
    </div>
  );
}
