"use client";

/**
 * 免费版 vs 付费版的可交互差异对比
 *
 * - 默认「只看差异」，把三档一致的配置项收起来，先回答用户真正关心的
 *   「付了钱到底多什么」；
 * - 点开任意一行展开具体变化：免费版怎么用、付费版怎么用，付费差异行
 *   直接给出获取激活码的入口；
 * - 所有文案仍来自 `plans.ts` 的 `FEATURE_ROWS` 单一真源，不在页面里
 *   另写一套「免费 / 付费」口径。
 */

import { useState } from "react";
import { ChevronDown } from "lucide-react";

import { ActivationHint } from "@/components/plan/activation-hint";
import { Badge } from "@/components/ui/badge";
import { FEATURE_ROWS, PLANS, type FeatureRow } from "@/lib/plans";
import { cn } from "@/lib/utils";

type Mode = "diff" | "all";

function isPaidDifference(row: FeatureRow): boolean {
  return row.cells.some((cell) => cell !== row.cells[0]);
}

const DIFF_ROWS = FEATURE_ROWS.filter(isPaidDifference);

export function FeatureComparison() {
  const [mode, setMode] = useState<Mode>("diff");
  const [expanded, setExpanded] = useState<string[]>([]);
  const rows = mode === "diff" ? DIFF_ROWS : FEATURE_ROWS;

  const toggle = (name: string) => {
    setExpanded((current) =>
      current.includes(name)
        ? current.filter((item) => item !== name)
        : [...current, name],
    );
  };

  return (
    <div className="mt-4 overflow-hidden rounded-xl border border-rule bg-card">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b bg-muted/50 px-4 py-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-15 font-medium">对比范围</span>
          <div className="inline-flex rounded-lg border border-rule bg-background p-0.5">
            <button
              type="button"
              data-diff-mode="diff"
              aria-pressed={mode === "diff"}
              onClick={() => setMode("diff")}
              className={cn(
                "rounded-md px-3 py-1.5 text-15 transition-colors",
                mode === "diff"
                  ? "bg-primary/10 font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              只看差异 {DIFF_ROWS.length}
            </button>
            <button
              type="button"
              data-diff-mode="all"
              aria-pressed={mode === "all"}
              onClick={() => setMode("all")}
              className={cn(
                "rounded-md px-3 py-1.5 text-15 transition-colors",
                mode === "all"
                  ? "bg-primary/10 font-medium text-foreground"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              全部能力 {FEATURE_ROWS.length}
            </button>
          </div>
        </div>
        <p className="text-15 text-muted-foreground">
          点开一行，看免费版和付费版具体怎么用
        </p>
      </div>

      <div className="hidden grid-cols-[minmax(0,1.8fr)_repeat(3,minmax(0,1fr))] gap-3 border-b bg-muted/30 px-4 py-2.5 text-15 font-medium text-muted-foreground sm:grid">
        <span>功能</span>
        {PLANS.map((plan) => (
          <span key={plan.id}>{plan.title}</span>
        ))}
      </div>

      {rows.map((row) => {
        const paidDifference = isPaidDifference(row);
        const open = expanded.includes(row.name);

        return (
          <div
            key={row.name}
            data-feature-row=""
            data-feature={row.name}
            data-is-difference={paidDifference ? "true" : "false"}
            className="border-b last:border-0"
          >
            <button
              type="button"
              aria-expanded={open}
              onClick={() => toggle(row.name)}
              className="grid w-full grid-cols-1 gap-2 px-4 py-3 text-left transition-colors hover:bg-muted/30 sm:grid-cols-[minmax(0,1.8fr)_repeat(3,minmax(0,1fr))] sm:items-center sm:gap-3"
            >
              <span className="flex min-w-0 flex-col gap-1">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="font-medium">{row.name}</span>
                  {paidDifference ? (
                    <Badge variant="outline">付费差异</Badge>
                  ) : (
                    <Badge variant="muted">三档一致</Badge>
                  )}
                  <ChevronDown
                    className={cn(
                      "size-4 text-muted-foreground transition-transform",
                      open && "rotate-180",
                    )}
                    aria-hidden="true"
                  />
                </span>
                <span className="block text-15 leading-relaxed font-normal text-muted-foreground">
                  {row.note}
                </span>
              </span>

              {row.cells.map((cell, index) => (
                <span
                  key={index}
                  className={cn(
                    "inline-flex items-center gap-1.5 text-15 leading-relaxed",
                    paidDifference && index > 0
                      ? "font-medium text-primary-ink"
                      : "text-muted-foreground",
                  )}
                >
                  <span className="text-muted-foreground sm:hidden">
                    {PLANS[index].title}：
                  </span>
                  <span
                    aria-hidden="true"
                    className={cn(
                      "hidden size-1.5 rounded-full sm:inline-block",
                      paidDifference && index > 0
                        ? "bg-primary"
                        : "bg-muted-foreground/50",
                    )}
                  />
                  {cell}
                </span>
              ))}
            </button>

            {open ? (
              <div className="border-t bg-background/60 px-4 py-3 text-15 leading-relaxed">
                <p>{row.difference}</p>
                {paidDifference ? (
                  <p className="mt-2 flex flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="text-muted-foreground">下一步：</span>
                    <ActivationHint feature={row.name} compact />
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
