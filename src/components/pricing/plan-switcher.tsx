"use client";

/**
 * 档位切换器（评委演示用）
 *
 * 真实调用 PUT /api/student/plan 写库，不是页面上的假按钮：
 * - 切换后账号档位持久化，报告 API 下发的权益随之变化；
 * - 未登录时不假装在切：明确提示登录后可用，并给出演示账号。
 *
 * 档位定义、价格、权益文案全部来自 `plans.ts` 单一真源，
 * 与定价页卡片、报告门控用同一份数据，不存在三处口径漂移。
 */

import * as React from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { ApiError, apiGet, apiPut } from "@/lib/client-api";
import { isAbortError } from "@/lib/sse";
import { PLANS, type PlanId } from "@/lib/plans";
import type { PlanResponse } from "@/schemas";

type State =
  | { status: "loading" }
  | { status: "guest" }
  | { status: "ready"; current: PlanId; detail: PlanResponse }
  | { status: "error"; message: string };

export function PlanSwitcher() {
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [pending, setPending] = React.useState<PlanId | null>(null);

  const load = React.useCallback((signal: AbortSignal) => {
    apiGet<PlanResponse>("/api/student/plan", signal).then(
      (detail) => setState({ status: "ready", current: detail.plan, detail }),
      (cause: unknown) => {
        if (isAbortError(cause)) return;
        // 未登录（401）不是故障：给出可操作的登录引导。
        if (cause instanceof ApiError && cause.status === 401) {
          setState({ status: "guest" });
          return;
        }
        setState({
          status: "error",
          message: cause instanceof Error ? cause.message : String(cause),
        });
      },
    );
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const select = (id: PlanId) => {
    if (state.status !== "ready" || pending !== null) return;
    setPending(id);
    apiPut<PlanResponse>("/api/student/plan", { plan: id }).then(
      (detail) => {
        setState({ status: "ready", current: detail.plan, detail });
        setPending(null);
      },
      (cause: unknown) => {
        setPending(null);
        setState({
          status: "error",
          message: cause instanceof Error ? cause.message : String(cause),
        });
      },
    );
  };

  if (state.status === "loading") {
    return (
      <p className="mt-3 text-sm text-muted-foreground">正在读取当前档位…</p>
    );
  }

  if (state.status === "guest") {
    return (
      <div className="mt-3 rounded-lg border border-dashed border-rule bg-card/60 px-4 py-3 text-sm leading-relaxed text-muted-foreground">
        这是账号级能力：用演示账号
        <span className="mx-1 font-medium text-foreground">
          test / test1234
        </span>
        登录到
        <Link
          href="/auth?redirect=/pricing"
          className="mx-1 text-primary-ink underline-offset-4 hover:underline"
        >
          这里
        </Link>
        登录后，就能真实切换档位并看到报告解锁范围随之变化。
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <p className="mt-3 text-sm text-destructive">
        读取档位失败：{state.message}
      </p>
    );
  }

  return (
    <div className="mt-4 rounded-xl border border-rule bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">试切档位</h3>
        <Badge variant="secondary">已实现</Badge>
        <span className="text-xs text-muted-foreground">
          切换会写入账号，刷新后仍然保留
        </span>
      </div>
      <p className="mt-2 text-sm text-muted-foreground">
        当前档位：
        <span className="font-medium text-foreground">
          {state.detail.planTitle}
        </span>
        ，报告范围：
        <span className="font-medium text-foreground">
          {state.detail.reportScope}
        </span>
      </p>

      <div className="mt-4 grid gap-3 sm:grid-cols-3">
        {PLANS.map((plan) => {
          const active = plan.id === state.current;
          return (
            <button
              key={plan.id}
              type="button"
              disabled={pending !== null}
              onClick={() => select(plan.id)}
              aria-pressed={active}
              className={`rounded-lg border px-4 py-3 text-left transition-colors disabled:opacity-60 ${
                active
                  ? "border-primary bg-primary/5"
                  : "border-rule hover:border-primary/40 hover:bg-muted/40"
              }`}
            >
              <span className="flex items-center justify-between gap-2">
                <span className="text-sm font-medium">{plan.title}</span>
                {active ? <Badge variant="secondary">当前</Badge> : null}
              </span>
              <span className="mt-1 block text-xs text-muted-foreground">
                {plan.reportScope}
              </span>
              <span className="mt-2 block text-xs text-primary-ink">
                {plan.price} · {plan.unit}
              </span>
            </button>
          );
        })}
      </div>
      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        档位只决定报告解锁范围；模型由部署方在环境变量里配置，不随切换变化。 到
        <Link
          href="/report"
          className="mx-1 text-primary-ink underline-offset-4 hover:underline"
        >
          学习报告
        </Link>
        看解锁区块。
      </p>
    </div>
  );
}
