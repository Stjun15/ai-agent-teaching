"use client";

/**
 * 档位开通器（评委演示 + 真实付费激活）
 *
 * 规则（与后端双重保证）：
 * - **个人档免费**：登录后可直接切回，真实写 PUT /api/student/plan；
 * - **机构 / 企业档**：后端已拒绝直接 PUT，只能在这里输入一次性激活码，
 *   真实调用 POST /api/activation/redeem 写库并刷新权益；
 * - 未登录时不假装在切：明确提示登录后可用，并给出演示账号。
 *
 * 档位定义、价格、权益文案全部来自 `plans.ts` 单一真源，
 * 与定价页卡片、报告门控用同一份数据，不存在三处口径漂移。
 * 在线支付尚未接入：这里只做「拿到码 → 开通服务」，不冒充已实现付款。
 */

import * as React from "react";
import Link from "next/link";

import { activationCodePlaceholder } from "@/lib/activation-codes";
import { Badge } from "@/components/ui/badge";
import { ApiError, apiGet, apiPost, apiPut } from "@/lib/client-api";
import { isAbortError } from "@/lib/sse";
import { PLANS, type PlanId } from "@/lib/plans";
import type { PlanResponse } from "@/schemas";

type State =
  | { status: "loading" }
  | { status: "guest" }
  | { status: "ready"; current: PlanId; detail: PlanResponse }
  | { status: "error"; message: string };

type Notice = { kind: "ok" | "error"; text: string };

const ACTIVATION_PLANS = PLANS.filter((plan) => plan.requiresActivation);

function describeError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function PlanSwitcher() {
  const [state, setState] = React.useState<State>({ status: "loading" });
  const [busy, setBusy] = React.useState<PlanId | "activation" | null>(null);
  const [activationPlan, setActivationPlan] = React.useState<PlanId>(
    ACTIVATION_PLANS[0]?.id ?? "enterprise",
  );
  const [code, setCode] = React.useState("");
  const [notice, setNotice] = React.useState<Notice | null>(null);
  const inputRef = React.useRef<HTMLInputElement>(null);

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
        setState({ status: "error", message: describeError(cause) });
      },
    );
  }, []);

  React.useEffect(() => {
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [load]);

  /** 个人档是免费档，保留直接切换；付费档请走激活码。 */
  const switchToPersonal = () => {
    if (state.status !== "ready" || busy !== null) return;
    setBusy("personal");
    setNotice(null);
    apiPut<PlanResponse>("/api/student/plan", { plan: "personal" }).then(
      (detail) => {
        setState({ status: "ready", current: detail.plan, detail });
        setBusy(null);
        setNotice({ kind: "ok", text: "已切回个人档，能力画像重新锁定。" });
      },
      (cause: unknown) => {
        setBusy(null);
        setNotice({ kind: "error", text: describeError(cause) });
      },
    );
  };

  /** 点付费档卡片只是准备输入，不直接开通。 */
  const prepareActivation = (planId: PlanId) => {
    setActivationPlan(planId);
    setNotice(null);
    inputRef.current?.focus();
  };

  const activate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (state.status !== "ready" || busy !== null) return;

    const trimmed = code.trim();
    if (!trimmed) {
      setNotice({ kind: "error", text: "请先输入激活码。" });
      return;
    }

    setBusy("activation");
    setNotice(null);
    apiPost<PlanResponse>("/api/activation/redeem", { code: trimmed }).then(
      (detail) => {
        setState({ status: "ready", current: detail.plan, detail });
        setCode("");
        setBusy(null);
        setNotice({
          kind: "ok",
          text: `已开通 ${detail.planTitle}，报告范围：${detail.reportScope}`,
        });
      },
      (cause: unknown) => {
        setBusy(null);
        setNotice({ kind: "error", text: describeError(cause) });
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
        这是账号级能力：个人档可免费切换，机构 /
        企业档凭运营方发放的一次性激活码开通。用演示账号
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
        后即可真实体验。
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

  const preparedTitle =
    PLANS.find((plan) => plan.id === activationPlan)?.title ?? "付费档位";

  return (
    <div className="mt-4 rounded-xl border border-rule bg-card p-5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-sm font-semibold">档位开通</h3>
        <Badge variant="secondary">激活码已实现</Badge>
        <Badge variant="muted">在线支付规划中</Badge>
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
          const active = state.current === plan.id;
          const personal = !plan.requiresActivation;
          const label = personal
            ? active
              ? "当前档位"
              : "切换回个人档"
            : "用激活码开通";

          return (
            <button
              key={plan.id}
              type="button"
              aria-pressed={active}
              disabled={busy !== null || (personal && active)}
              onClick={() =>
                personal ? switchToPersonal() : prepareActivation(plan.id)
              }
              className="rounded-lg border border-rule bg-background px-3 py-2.5 text-left text-sm transition-colors hover:border-primary/40 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <span className="block font-medium text-foreground">
                {plan.title}
              </span>
              <span className="mt-0.5 block text-xs text-muted-foreground">
                {active && !personal
                  ? `当前 · ${label}`
                  : active
                    ? "当前"
                    : label}
              </span>
            </button>
          );
        })}
      </div>

      <form
        onSubmit={activate}
        className="mt-4 rounded-lg border border-rule bg-background/60 p-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="activation-code" className="text-sm font-semibold">
            激活码开通
          </label>
          <span className="text-xs text-muted-foreground">
            准备开通：{preparedTitle}；最终档位以激活码为准
          </span>
        </div>
        <p className="mt-1.5 text-xs leading-relaxed text-muted-foreground">
          付款后由运营方发放一次性激活码，一码绑定一个账号、仅用一次。
          当前没有在线支付，这里只做「凭码开通」，不宣称已完成付款。
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            id="activation-code"
            ref={inputRef}
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={activationCodePlaceholder(activationPlan)}
            autoComplete="off"
            spellCheck={false}
            aria-label="激活码"
            className="min-w-0 flex-1 rounded-lg border border-rule bg-background px-3 py-2 font-mono text-sm tracking-wide outline-none focus:border-primary/50"
          />
          <button
            type="submit"
            disabled={busy !== null || code.trim() === ""}
            className="rounded-lg bg-primary px-4 py-2 text-sm font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {busy === "activation" ? "正在激活…" : "激活并开通"}
          </button>
        </div>
        {notice ? (
          <p
            role="status"
            aria-live="polite"
            className={`mt-2 text-sm ${
              notice.kind === "ok" ? "text-primary-ink" : "text-destructive"
            }`}
          >
            {notice.text}
          </p>
        ) : null}
      </form>

      <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
        个人档可随时切回；机构 / 企业档只能凭激活码开通，不能直接点选。
        档位真实影响的是报告解锁范围：个人档看成长数据，机构 /
        企业档额外解锁能力画像。
        模型档位由部署方环境变量决定，不随账号档位变化。
      </p>
    </div>
  );
}
