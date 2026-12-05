"use client";

import * as React from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  AlertTriangle,
  ArrowRight,
  Award,
  Loader2,
  RefreshCw,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { SkeletonGrid } from "@/components/ui/skeleton-card";
import { ApiError, apiGet, apiPost } from "@/lib/client-api";
import { MASTERY_MAX_SCORE } from "@/lib/scores";
import { isAbortError } from "@/lib/sse";
import type {
  AnchorRetryResult,
  CertificateOverview,
  CertificateSummary,
} from "@/lib/certificate/service";

/**
 * 我的证书：资格进度 + 领取。
 *
 * 身份在浏览器里（令牌或种子学生），所以取数只能发生在客户端 —— 与
 * `ReportView` 同样的理由。领取成功后跳到 `/certificate/[uid]`，
 * 由服务端渲染公开证书视图。
 */

type ViewState =
  | { status: "loading" }
  | { status: "ready"; overview: CertificateOverview }
  | { status: "error"; error: ApiError };

const STATUS_META = {
  anchored: { label: "已锚定", variant: "levelLow" as const },
  issued: { label: "已签发 · 待锚定", variant: "levelMid" as const },
  revoked: { label: "已吊销", variant: "levelHigh" as const },
};

function formatTimestamp(iso: string): string {
  return iso.replace("T", " ").replace("Z", " UTC");
}

export function CertificateClaim() {
  const router = useRouter();
  const [state, setState] = React.useState<ViewState>({ status: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  const [claiming, setClaiming] = React.useState(false);
  const [retryingAnchor, setRetryingAnchor] = React.useState(false);
  const [claimError, setClaimError] = React.useState<string | null>(null);

  React.useEffect(() => {
    const controller = new AbortController();
    apiGet<CertificateOverview>("/api/certificate", controller.signal).then(
      (overview) => setState({ status: "ready", overview }),
      (cause: unknown) => {
        if (isAbortError(cause)) return;
        setState({
          status: "error",
          error:
            cause instanceof ApiError
              ? cause
              : new ApiError(0, "NETWORK_ERROR", String(cause), true),
        });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  const retry = React.useCallback(() => {
    setState({ status: "loading" });
    setAttempt((value) => value + 1);
  }, []);

  const claim = React.useCallback(async () => {
    if (claiming) return;
    setClaiming(true);
    setClaimError(null);
    try {
      const result = await apiPost<{
        certificate: CertificateSummary;
        created: boolean;
      }>("/api/certificate", {});
      router.push(`/certificate/${result.certificate.uid}`);
    } catch (cause) {
      setClaimError(
        cause instanceof ApiError ? cause.message : "领取失败，请稍后重试。",
      );
      setClaiming(false);
    }
  }, [claiming, router]);

  const retryAnchor = React.useCallback(async () => {
    if (retryingAnchor || state.status !== "ready") return;
    const current = state.overview.certificate;
    if (!current) return;

    setRetryingAnchor(true);
    setClaimError(null);
    try {
      const result = await apiPost<AnchorRetryResult>(
        `/api/certificate/${current.uid}/anchor`,
        {},
      );
      setState((prev) =>
        prev.status === "ready"
          ? {
              status: "ready",
              overview: { ...prev.overview, certificate: result.certificate },
            }
          : prev,
      );
    } catch (cause) {
      setClaimError(
        cause instanceof ApiError
          ? cause.message
          : "重试锚定失败，请稍后再试。",
      );
    } finally {
      setRetryingAnchor(false);
    }
  }, [retryingAnchor, state]);

  if (state.status === "loading") {
    return <SkeletonGrid count={2} className="sm:grid-cols-2" />;
  }

  if (state.status === "error") {
    const { error } = state;
    return (
      <div className="flex max-w-xl flex-col gap-3">
        <p className="flex items-start gap-2 rounded-xl border border-destructive/30 bg-danger-soft px-4 py-3 text-sm leading-relaxed">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-destructive-ink" />
          <span>
            {error.message}
            <span className="ml-1 text-muted-foreground">（{error.code}）</span>
          </span>
        </p>
        {error.recoverable ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="w-fit"
            onClick={retry}
          >
            <RefreshCw className="size-4" />
            重试
          </Button>
        ) : (
          <p className="text-sm text-muted-foreground">
            这类错误重试不会有不同结果，请先检查登录状态是否有效。
          </p>
        )}
      </div>
    );
  }

  const { eligibility, certificate } = state.overview;

  if (certificate) {
    const status = STATUS_META[certificate.status];
    return (
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <Award className="size-5 text-primary-ink" aria-hidden />
            你已领取证书
          </CardTitle>
          <CardDescription>
            证书编号 <span className="font-mono">{certificate.uid}</span>
          </CardDescription>
        </CardHeader>
        <CardContent className="flex flex-col gap-4">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-sm">
            <Badge variant={status.variant}>{status.label}</Badge>
            <span className="text-muted-foreground">
              签发于 {formatTimestamp(certificate.issuedAt)}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm" className="w-fit">
              <Link href={`/certificate/${certificate.uid}`}>
                查看证书
                <ArrowRight className="size-4" />
              </Link>
            </Button>
            {certificate.status === "issued" ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={retryingAnchor}
                onClick={retryAnchor}
              >
                {retryingAnchor ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <RefreshCw className="size-4" aria-hidden />
                )}
                {retryingAnchor ? "锚定中…" : "重试锚定"}
              </Button>
            ) : null}
          </div>
          {claimError ? (
            <p
              role="alert"
              className="text-xs leading-relaxed text-destructive-ink"
            >
              {claimError}
            </p>
          ) : null}
          <p className="text-xs leading-relaxed text-muted-foreground">
            「已锚定」表示证书哈希已写入平台账本；若部署配置了链上存证，
            还会同时记录链上交易，请以证书页与验证页的链上核对结果为准。
          </p>
        </CardContent>
      </Card>
    );
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>
          通关进度 {eligibility.passedModules} / {eligibility.totalModules} 讲
        </CardTitle>
        <CardDescription>
          下面是你每一讲的实际掌握度；达到 {eligibility.requiredMastery}{" "}
          分即记为通过。
        </CardDescription>
      </CardHeader>
      <CardContent className="flex flex-col gap-5">
        <ul className="grid gap-2 sm:grid-cols-2">
          {eligibility.modules.map((module) => (
            <li
              key={module.id}
              className="flex flex-col gap-1.5 rounded-lg border border-rule px-3 py-2.5"
            >
              <div className="flex items-center justify-between gap-2 text-sm">
                <span className="min-w-0 truncate">
                  <span className="mr-1.5 text-muted-foreground tabular-nums">
                    {module.order}.
                  </span>
                  {module.name}
                </span>
                <Badge variant={module.passed ? "levelLow" : "levelMid"}>
                  {module.passed
                    ? `已达标 · ${module.mastery} 分`
                    : `${module.mastery} 分 · 差 ${eligibility.requiredMastery - module.mastery} 分`}
                </Badge>
              </div>
              <Progress
                value={module.mastery}
                max={MASTERY_MAX_SCORE}
                label={`${module.name} 掌握度 ${module.mastery} / ${MASTERY_MAX_SCORE} 分`}
              />
            </li>
          ))}
        </ul>

        <p className="text-xs text-muted-foreground">
          进度条按 0~{MASTERY_MAX_SCORE} 分的掌握度画；达到{" "}
          {eligibility.requiredMastery} 分即记为达标。
        </p>

        <div className="flex flex-col gap-3 border-t border-rule pt-4 sm:flex-row sm:items-center sm:justify-between">
          <p className="text-sm leading-relaxed text-muted-foreground">
            {eligibility.eligible
              ? "已全部通关，可以领取证书。"
              : `还差 ${eligibility.missing.length} 讲达到 ${eligibility.requiredMastery} 分。`}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button asChild variant="outline" size="sm">
              <Link href="/learn">继续学习</Link>
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={!eligibility.eligible || claiming}
              onClick={claim}
            >
              {claiming ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Award className="size-4" aria-hidden />
              )}
              {claiming ? "领取中…" : "领取证书"}
            </Button>
          </div>
        </div>

        {claimError ? (
          <p
            role="alert"
            className="text-xs leading-relaxed text-destructive-ink"
          >
            {claimError}
          </p>
        ) : null}
      </CardContent>
    </Card>
  );
}
