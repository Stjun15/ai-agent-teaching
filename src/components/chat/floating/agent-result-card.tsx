"use client";

import { AlertTriangle, CircleCheck } from "lucide-react";

import { Progress } from "@/components/ui/progress";
import {
  normalizeIssue,
  normalizeSuggestion,
  type ValidateResponse,
} from "@/lib/validation-response";

export function AgentResultCard({ response }: { response: ValidateResponse }) {
  const issues = response.issues.map(normalizeIssue);
  const suggestions = response.suggestions.map(normalizeSuggestion);
  const passed = response.isCorrect;

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-background px-3 py-2.5">
      {response.usedFallback ? (
        <p className="flex items-start gap-1.5 rounded-md bg-warn-soft px-2.5 py-1.5 text-xs text-warn-ink">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          这次没能连上点评模型，以下是系统兜底的占位结果，分数仅供参考。
        </p>
      ) : null}

      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-2xl font-semibold tabular-nums">
          {response.totalScore}
          <span className="text-xs font-normal text-muted-foreground">
            {" "}
            / 100
          </span>
        </span>
        <span className="text-xs font-medium text-muted-foreground">
          {response.level}
        </span>
        {passed ? (
          <span className="flex items-center gap-1 text-xs font-medium text-ok-ink">
            <CircleCheck className="size-3.5" aria-hidden />
            通过
          </span>
        ) : (
          <span className="flex items-center gap-1 text-xs font-medium text-warn-ink">
            <AlertTriangle className="size-3.5" aria-hidden />
            还没通过
          </span>
        )}
      </div>

      {response.dimensions.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {response.dimensions.map((dimension) => (
            <li key={dimension.name} className="flex items-center gap-2">
              <span className="w-20 shrink-0 text-xs">{dimension.name}</span>
              <Progress
                value={dimension.score}
                label={`${dimension.name} ${dimension.score} / 100`}
                className="h-1.5 flex-1"
              />
              <span className="w-10 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                {dimension.score}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {issues.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {issues.map((issue, index) => (
            <li
              key={`${issue.type}-${index}`}
              className="text-xs leading-relaxed"
            >
              <span className="mr-1 font-medium">
                {issue.type}
                {issue.deduction > 0 ? ` −${issue.deduction} 分` : ""}
              </span>
              <span className="text-muted-foreground">
                影响「{issue.relatedDimension}」
              </span>
              <div>{issue.detail}</div>
            </li>
          ))}
        </ul>
      ) : null}

      {suggestions.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium">下一步建议</span>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-muted-foreground">
            {suggestions.map((suggestion) => (
              <li key={suggestion}>{suggestion}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}
