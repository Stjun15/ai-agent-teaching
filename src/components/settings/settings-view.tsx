"use client";

import * as React from "react";
import Link from "next/link";

import { Badge } from "@/components/ui/badge";
import { CopyButton } from "@/components/ui/copy-button";
import {
  SettingRow,
  SettingsSection,
} from "@/components/settings/settings-section";
import { AccountProfile } from "@/components/settings/account-profile";
import { ThemeChoice } from "@/components/settings/theme-choice";
import { ApiError, apiGet } from "@/lib/client-api";
import { currentStudentId } from "@/lib/client-identity";
import { isAbortError } from "@/lib/sse";
import { useSettingsStore } from "@/stores";
import type { DashScopeSettings } from "@/lib/agent/dashscope-config";

/**
 * `/api/health` 的响应里本页用到的部分。
 *
 * 模型三项直接复用服务端 `dashscope-config.ts` 的 `DashScopeSettings`（那是纯逻辑模块，
 * 不 import SDK，两端都能引用），「模型 id 叫什么」只有一份口径。
 * 密钥状态是**本页独有的展示字段**，不进全局 store —— 全局状态只放
 * 「多个页面都要读」的东西，而它只有这里看。
 */
interface HealthConfig extends DashScopeSettings {
  apiKeyConfigured: boolean;
}

interface HealthResponse {
  checks: { config: HealthConfig };
}

/**
 * 设置页。
 *
 * 只有主题是真能改的，其余一律如实标注
 * ---------------------------------
 * `04-frontend.md` 的 SettingsStore 列了四项（模型 / 主题 / 语言 / 语音），
 * 但**当前只有主题有真实消费方**：主题能改 `<html>` 的 class 与代码编辑器的
 * 配色。模型一项的现状是：
 *
 * | 项 | 现状 | 为什么 |
 * |---|---|---|
 * | 模型 | 只能看，不能改 | 实际模型来自服务端环境变量（`DASHSCOPE_TEXT_MODEL`）；没有任何路由接受 per-request 的模型参数，做一个改不了任何东西的下拉框就是「看着能用、点了没反应」 |
 *
 * 把它显示成可点的开关会让评审以为功能齐了 —— 所以这里显示为不可点的
 * 徽标 + 一句原因。这与顶栏「规划中」的处理是同一种做法。
 */
export function SettingsView() {
  const modelSettings = useSettingsStore((state) => state.modelSettings);
  const setModelSettings = useSettingsStore((state) => state.setModelSettings);
  const [configError, setConfigError] = React.useState<string | null>(null);
  const [studentId, setStudentId] = React.useState<string | null>(null);
  const [apiKeyConfigured, setApiKeyConfigured] = React.useState<
    boolean | null
  >(null);

  /**
   * 读服务端配置与学生身份。
   *
   * 身份为什么也在这里读、而不是渲染时直接调 `currentStudentId()`
   * ----------------------------------------------------------
   * 它要读 `localStorage`，而服务端渲染阶段没有 localStorage —— 渲染期调用会让
   * 服务端渲染出种子 id、浏览器渲染出本地存的 id，两边不一致触发 hydration
   * 报错。放进异步回调里读则首帧两边都是 `null`（都显示「读取中」），
   * 之后再补上，不依赖任何抑制不一致的开关。
   *
   * 状态只由 promise 回调改写，不在 effect 同步路径上 setState：后者会触发
   * 级联渲染（`react-hooks/set-state-in-effect` 会拦，已实测）。
   */
  const load = React.useCallback(
    (signal: AbortSignal): Promise<void> =>
      apiGet<HealthResponse>("/api/health", signal).then(
        (health) => {
          setModelSettings(health.checks.config);
          setApiKeyConfigured(health.checks.config.apiKeyConfigured);
          setStudentId(currentStudentId());
        },
        (cause: unknown) => {
          // 主动 abort（换页面）不是错误，不写进状态。
          if (isAbortError(cause)) return;
          setConfigError(
            cause instanceof ApiError ? cause.message : String(cause),
          );
        },
      ),
    [setModelSettings],
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  return (
    // 两栏：左边是真正能改/能看的配置，右边是身份与「这一页管什么」。
    // 之前单栏 max-w-2xl 贴左，1120 宽的版心右边空掉 400px，
    // 看起来像页面没写完；两栏不是为了塞更多东西，是让留白落在两栏之间。
    <div className="grid gap-10 lg:grid-cols-[minmax(0,1.45fr)_minmax(0,1fr)] lg:items-start">
      <div className="flex flex-col gap-8">
        {/* ---------- 个人资料（真实可改） ---------- */}
        <SettingsSection
          title="个人资料"
          description="头像与显示名会显示在顶栏和讨论区。"
          badge={<Badge variant="levelLow">可用</Badge>}
        >
          <AccountProfile />
        </SettingsSection>

        {/* ---------- 主题（真实可用） ---------- */}
        <SettingsSection
          title="主题"
          description="立即生效，并记住你的选择。"
          badge={<Badge variant="levelLow">可用</Badge>}
        >
          <ThemeChoice />
        </SettingsSection>

        {/* ---------- 模型（只读） ---------- */}
        <SettingsSection
          title="模型"
          description="由服务端环境变量决定，页面内不可切换。"
          badge={<Badge variant="muted">只读</Badge>}
        >
          {configError !== null ? (
            <p className="text-sm leading-relaxed text-destructive-ink">
              读取服务端配置失败：{configError}
            </p>
          ) : modelSettings === null ? (
            <p className="text-sm text-muted-foreground">正在读取服务端配置…</p>
          ) : (
            <dl className="grid gap-3 text-sm sm:grid-cols-[8rem_1fr]">
              <SettingRow label="接入点">{modelSettings.baseUrl}</SettingRow>
              <SettingRow label="文本模型">
                <code className="rounded bg-muted px-1.5 py-0.5">
                  {modelSettings.textModel}
                </code>
              </SettingRow>
              <SettingRow label="多模态模型">
                <code className="rounded bg-muted px-1.5 py-0.5">
                  {modelSettings.visionModel}
                </code>
              </SettingRow>
              <SettingRow label="API 密钥">
                {apiKeyConfigured === null ? (
                  <span className="text-muted-foreground">读取中…</span>
                ) : apiKeyConfigured ? (
                  <Badge variant="levelLow">已配置</Badge>
                ) : (
                  <Badge variant="levelHigh">未配置</Badge>
                )}
              </SettingRow>
            </dl>
          )}
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            换模型要改服务端的 <code>DASHSCOPE_TEXT_MODEL</code> 环境变量并重启
            —— 模型对全部学生生效，所以不在个人设置里切换。
          </p>
        </SettingsSection>
      </div>

      <div className="flex flex-col gap-8 lg:border-l lg:border-rule lg:pl-8">
        {/* ---------- 账号（只读） ---------- */}
        <SettingsSection
          title="账号 ID"
          description="报告、掌握度与作业都记在这个账号下。"
          badge={<Badge variant="muted">只读</Badge>}
        >
          <div className="flex items-start gap-2">
            <code className="block min-w-0 flex-1 overflow-x-auto rounded bg-muted px-2 py-1.5 text-xs">
              {studentId ?? "读取中…"}
            </code>
            {studentId ? (
              <CopyButton value={studentId} label="复制 ID" />
            ) : null}
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            退出或切换账号，请使用右上角的用户菜单。
          </p>
        </SettingsSection>

        {/* ---------- 口径说明 ---------- */}
        <section className="flex flex-col gap-3 rounded-xl border border-rule bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">这一页管什么</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            主题在这里改，立即生效。模型对全部学生生效，由服务端统一配置；
            学习记录、掌握度与报告都跟账号走，账号决定这些记录归谁。
          </p>
          <p className="text-sm leading-relaxed text-muted-foreground">
            换账号请用右上角的用户菜单。
          </p>
        </section>

        {/* 右栏只有两块时，宽屏下会在下方留出一大段空白；补一组真实入口，
            让这一栏有实际用途，而不是用空白撑高度。 */}
        <section className="flex flex-col gap-3 rounded-xl border border-rule bg-card p-5 sm:p-6">
          <h2 className="text-lg font-semibold">快捷入口</h2>
          <div className="flex flex-col gap-2 text-sm">
            <Link
              href="/report"
              className="text-foreground/80 underline-offset-4 transition-colors hover:text-primary-ink hover:underline"
            >
              学习报告
            </Link>
            <Link
              href="/certificate"
              className="text-foreground/80 underline-offset-4 transition-colors hover:text-primary-ink hover:underline"
            >
              通关证书
            </Link>
            <Link
              href="/verify"
              className="text-foreground/80 underline-offset-4 transition-colors hover:text-primary-ink hover:underline"
            >
              验证证书
            </Link>
          </div>
        </section>
      </div>
    </div>
  );
}
