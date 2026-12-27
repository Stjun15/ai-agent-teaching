"use client";

/**
 * 档位状态与激活码开通（评委演示 + 真实付费激活）
 *
 * 规则（与后端双重保证）：
 * - 三个档位并列展示，账号实际所在档位用「当前档位」标出；
 * - 机构 / 企业档可点选为「待开通档位」，只切换激活码格式提示，
 *   不会把该档位显示成当前档位，也不会绕过激活码直接改账号档位；
 * - 「已激活」徽章只标实际开通的那一档（企业码只解锁企业档，不标机构档）；
 *   已开通最高付费档后关闭激活码入口，避免重复兑换；
 * - **个人档免费**：从未开通付费档时保持个人档，不提供切回入口；
 * - **机构 / 企业档**：后端拒绝直接 PUT，只能在这里输入一次性激活码，
 *   真实调用 POST /api/activation/redeem 写库；开通后账号固定停留在已开通的
 *   最高档位（只升不降）；
 * - 未登录时不假装在切：明确提示登录后可用，并给出演示账号。
 *
 * 档位定义、价格、权益文案全部来自 `plans.ts` 单一真源，
 * 与定价页卡片、报告门控用同一份数据，不存在三处口径漂移。
 * 在线支付尚未接入：这里只做「拿到码 → 开通服务」，不冒充已实现付款。
 */

import * as React from "react";
import Link from "next/link";

import { activationCodePlaceholder } from "@/lib/activation-codes";
import { currentAuthToken } from "@/lib/client-identity";
import { Badge } from "@/components/ui/badge";
import { ApiError, apiGet, apiPost } from "@/lib/client-api";
import { isAbortError } from "@/lib/sse";
import {
  ACTIVATABLE_PLAN_IDS,
  PLANS,
  isActivatablePlanId,
  normalizeActivatedPlan,
  type ActivatablePlanId,
  type PlanId,
} from "@/lib/plans";
import type { PlanResponse } from "@/schemas";

type State =
  | { status: "idle" }
  | { status: "guest" }
  | { status: "ready"; current: PlanId; detail: PlanResponse }
  | { status: "error"; message: string };

type Notice = { kind: "ok" | "error"; text: string };

const DEFAULT_SELECTED_PLAN: ActivatablePlanId = ACTIVATABLE_PLAN_IDS[0];

/**
 * 是否已水合。
 *
 * 服务端快照必须是「未登录」：早先这里用 `useState(() => currentAuthToken() ? …)`
 * 在首帧读 localStorage，服务端渲染 guest、客户端首帧渲染 loading，整棵树
 * 在客户端重建（实测报 Hydration failed）。改为服务端一律按最保守状态渲染，
 * 水合完成后才读令牌 —— 与 `user-menu.tsx` 是同一套定式。
 */
const noopSubscribe = () => () => {};
function useHydrated(): boolean {
  return React.useSyncExternalStore(
    noopSubscribe,
    () => true,
    () => false,
  );
}

function subscribeToken(onChange: () => void): () => void {
  window.addEventListener("storage", onChange);
  window.addEventListener("auth:changed", onChange);
  return () => {
    window.removeEventListener("storage", onChange);
    window.removeEventListener("auth:changed", onChange);
  };
}

/** 机构 < 企业：只用于「已开通最高档后关闭激活码入口」与默认待开通档位推导。 */
const ACTIVATION_RANK: Record<ActivatablePlanId, number> = {
  institution: 1,
  enterprise: 2,
};

/** 徽章口径：只标实际开通的那一档。企业码只解锁企业档，机构档不显示「已激活」。 */
function isActivatedBadge(
  plan: ActivatablePlanId,
  activatedPlan: unknown,
): boolean {
  return normalizeActivatedPlan(activatedPlan) === plan;
}

function isActivatedTier(
  plan: ActivatablePlanId,
  activatedPlan: unknown,
): boolean {
  const highest = normalizeActivatedPlan(activatedPlan);
  return highest !== null && ACTIVATION_RANK[plan] <= ACTIVATION_RANK[highest];
}

/** 默认待开通档：比当前档高的首档未激活付费档；个人→机构，机构→企业，企业保持最高档。 */
function preferredActivationPlan(detail: PlanResponse): ActivatablePlanId {
  const currentRank = isActivatablePlanId(detail.plan)
    ? ACTIVATION_RANK[detail.plan]
    : 0;
  const next = ACTIVATABLE_PLAN_IDS.find(
    (id) =>
      ACTIVATION_RANK[id] > currentRank &&
      !isActivatedTier(id, detail.activatedPlan),
  );
  if (next !== undefined) return next;
  return isActivatablePlanId(detail.plan) ? detail.plan : DEFAULT_SELECTED_PLAN;
}

function describeError(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause);
}

export function PlanSwitcher() {
  // 匿名访客不会走 API：客户端默认会退回演示学生身份，激活必须是真登录账号。
  const hydrated = useHydrated();
  const hasToken = React.useSyncExternalStore(
    subscribeToken,
    () => currentAuthToken() !== null,
    () => false,
  );
  const [state, setState] = React.useState<State>({ status: "idle" });
  const [busy, setBusy] = React.useState(false);
  const [selectedPlan, setSelectedPlan] = React.useState<ActivatablePlanId>(
    DEFAULT_SELECTED_PLAN,
  );
  const [code, setCode] = React.useState("");
  const [notice, setNotice] = React.useState<Notice | null>(null);

  const load = React.useCallback((signal: AbortSignal) => {
    apiGet<PlanResponse>("/api/student/plan", signal).then(
      (detail) => {
        setState({ status: "ready", current: detail.plan, detail });
        setSelectedPlan(preferredActivationPlan(detail));
      },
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
    if (!hasToken) return;
    const controller = new AbortController();
    load(controller.signal);
    return () => controller.abort();
  }, [hasToken, load]);

  const activate = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (state.status !== "ready" || busy) return;
    if (!currentAuthToken()) {
      setNotice({ kind: "error", text: "请先登录后再兑换激活码。" });
      return;
    }
    if (isActivatedTier(selectedPlan, state.detail.activatedPlan)) return;

    const trimmed = code.trim();
    if (!trimmed) {
      setNotice({ kind: "error", text: "请先输入激活码。" });
      return;
    }

    setBusy(true);
    setNotice(null);
    apiPost<PlanResponse>("/api/activation/redeem", { code: trimmed }).then(
      (detail) => {
        setState({ status: "ready", current: detail.plan, detail });
        setSelectedPlan(preferredActivationPlan(detail));
        setCode("");
        setBusy(false);
        setNotice({
          kind: "ok",
          text: `已开通 ${detail.planTitle}，报告范围：${detail.reportScope}`,
        });
      },
      (cause: unknown) => {
        setBusy(false);
        setNotice({ kind: "error", text: describeError(cause) });
      },
    );
  };

  // 水合前一律按未登录渲染（服务端与客户端首帧一致）；水合后才知道有没有令牌。
  const showGuest =
    !hydrated ||
    state.status === "guest" ||
    (state.status === "idle" && !hasToken);

  if (showGuest) {
    return (
      <div
        id="activation"
        className="mt-3 scroll-mt-24 rounded-lg border border-dashed border-muted-foreground/80 bg-card/60 px-4 py-3 text-15 leading-relaxed text-muted-foreground"
      >
        这是账号级能力：个人档可免费使用，机构 /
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

  if (state.status === "idle") {
    return (
      <p className="mt-3 text-15 text-muted-foreground">正在读取当前档位…</p>
    );
  }

  if (state.status === "error") {
    return (
      <p className="mt-3 text-15 text-destructive">
        读取档位失败：{state.message}
      </p>
    );
  }

  const selectedActivated = isActivatedTier(
    selectedPlan,
    state.detail.activatedPlan,
  );
  const selectedTitle =
    PLANS.find((plan) => plan.id === selectedPlan)?.title ?? "付费档位";

  return (
    <div
      id="activation"
      className="mt-6 scroll-mt-24 rounded-xl border border-rule bg-card p-5"
    >
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="font-sans text-15 font-semibold">我的档位与激活</h3>
        <Badge variant="secondary">激活码已实现</Badge>
        <Link
          href="#plans"
          className="text-15 text-primary-ink underline-offset-4 hover:underline"
        >
          查看三档详情 ↓
        </Link>
      </div>
      <p className="mt-2 text-15 text-muted-foreground">
        当前档位：
        <span className="font-medium text-foreground">
          {state.detail.planTitle}
        </span>
        ，报告范围：
        <span className="font-medium text-foreground">
          {state.detail.reportScope}
        </span>
      </p>
      <p className="mt-1 text-15 text-muted-foreground">
        请确认上方当前档位是你要开通的账号；未登录时会使用演示身份。
        激活结果写入账号，刷新或重新登录后仍然保留。
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {PLANS.map((plan) => {
          const active = state.current === plan.id;
          const activatableId = isActivatablePlanId(plan.id) ? plan.id : null;
          const selected =
            activatableId !== null && selectedPlan === activatableId;
          const activated =
            activatableId !== null &&
            isActivatedBadge(activatableId, state.detail.activatedPlan);
          // 个人档是默认档位：保留「当前档位」标记，但不用强调色高亮，
          // 避免看起来像被刻意选中的付费档；真正开通的付费档仍高亮。
          const tone =
            active && plan.id !== "personal"
              ? "border-primary/50 bg-primary/5 font-medium text-foreground"
              : selected
                ? "border-primary bg-primary/10 text-foreground"
                : "border-rule bg-background text-muted-foreground";
          const className = `flex items-center gap-2 rounded-full border px-3 py-1.5 text-15 transition-colors ${tone} ${
            activatableId !== null && !busy
              ? "cursor-pointer hover:border-primary/60"
              : ""
          }`;
          const common = {
            "data-plan-card": "",
            "data-plan-id": plan.id,
            "data-current": active ? "true" : "false",
            "data-selected":
              activatableId !== null
                ? selected
                  ? "true"
                  : "false"
                : undefined,
            "data-activated":
              activatableId !== null
                ? activated
                  ? "true"
                  : "false"
                : undefined,
            "aria-current": active ? ("true" as const) : undefined,
            className,
          };
          const body = (
            <>
              <span>{plan.title}</span>
              {active ? <Badge variant="secondary">当前档位</Badge> : null}
              {activated ? (
                <Badge variant="muted">已激活</Badge>
              ) : selected ? (
                <span
                  className="size-1.5 rounded-full bg-primary"
                  aria-hidden="true"
                />
              ) : null}
            </>
          );

          return activatableId !== null ? (
            <button
              key={plan.id}
              {...common}
              type="button"
              aria-pressed={selected}
              disabled={busy}
              onClick={() => {
                setSelectedPlan(activatableId);
                setCode("");
                setNotice(null);
              }}
            >
              {body}
            </button>
          ) : (
            <div key={plan.id} {...common}>
              {body}
            </div>
          );
        })}
      </div>

      <form
        onSubmit={activate}
        className="mt-4 rounded-lg border border-rule bg-background/60 p-4"
      >
        <div className="flex flex-wrap items-center gap-2">
          <label htmlFor="activation-code" className="text-15 font-semibold">
            激活码开通
          </label>
          <span className="text-15 text-muted-foreground">
            {selectedActivated
              ? `${selectedTitle} 已激活，无需重复开通`
              : `待开通档位：${selectedTitle}；最终以激活码为准`}
          </span>
        </div>
        <p
          id="activation-code-help"
          className="mt-1.5 text-15 leading-relaxed text-muted-foreground"
        >
          {selectedActivated
            ? "该档位已激活，激活码入口已关闭。若需开通更高档位，请点选上方未激活的档位。"
            : "付款后由运营方发放一次性激活码，一码绑定一个账号、仅用一次，凭码即可开通。"}
        </p>
        <div className="mt-3 flex flex-col gap-2 sm:flex-row">
          <input
            id="activation-code"
            value={code}
            onChange={(event) => setCode(event.target.value)}
            placeholder={
              selectedActivated
                ? "已激活，无需输入"
                : activationCodePlaceholder(selectedPlan)
            }
            autoComplete="off"
            spellCheck={false}
            aria-label="激活码"
            aria-describedby="activation-code-help"
            disabled={selectedActivated || busy}
            className="min-w-0 flex-1 rounded-lg border border-rule bg-background px-3 py-2.5 font-mono text-15 tracking-wide outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 disabled:cursor-not-allowed disabled:opacity-60"
          />
          <button
            type="submit"
            disabled={selectedActivated || busy || code.trim() === ""}
            className="rounded-lg bg-primary-strong px-4 py-2 text-15 font-medium text-primary-foreground transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {selectedActivated ? "已激活" : busy ? "正在激活…" : "激活并开通"}
          </button>
        </div>
        {notice ? (
          <p
            role="status"
            aria-live="polite"
            className={`mt-2 text-15 ${
              notice.kind === "ok" ? "text-primary-ink" : "text-destructive"
            }`}
          >
            {notice.text}
          </p>
        ) : null}
      </form>

      <p className="mt-3 text-15 leading-relaxed text-muted-foreground">
        三个档位如上，当前档位带「当前档位」标记，实际开通的那一档标「已激活」（企业码只解锁企业档）；已开通最高付费档后关闭激活码入口；
        点击未激活的机构 / 企业档只切换待开通档位与激活码格式提示，
        不会把该档位显示成当前档位，也不会绕过激活码改账号。个人档免费使用；
        机构 / 企业档凭激活码开通后，账号固定停留在已开通的最高档位。
        档位真实影响的是报告解锁范围：个人档看成长数据，机构 /
        企业档额外解锁能力画像。模型接入阿里云百炼平台，由我们在上游统一控制、可随时切换替换。
      </p>
    </div>
  );
}
