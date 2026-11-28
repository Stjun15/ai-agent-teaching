"use client";

/**
 * 复刻页的验收证据采集。
 *
 * 8 条验收点按语义配成 4 组，每组一屏、只放 2 条证据。证据自动存本地，
 * 切组/刷新不丢，并同步写入 `useCodeStore` —— 提交本身在悬浮球的
 * 「验收」Tab 里执行（工具链面板逐步点亮提交管线），本组件只负责
 * 把证据收集好，并给出去验收的入口。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  Circle,
  FolderOpen,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { currentStudentId } from "@/lib/client-identity";
import { useCodeStore } from "@/stores";

const GROUPS = [
  {
    key: "dialog",
    title: "对话与约束",
    short: "对话",
    items: [
      {
        key: "sse",
        label: "第 1 条 · SSE 流式对话",
        hint: "能和 AI 实时对话，回答像打字机一样逐字出现",
      },
      {
        key: "prompt",
        label: "第 2 条 · System Prompt 约束",
        hint: "AI 被约束成教学导师，不会答非所问",
      },
    ],
  },
  {
    key: "agent",
    title: "Agent 与出题",
    short: "Agent",
    items: [
      {
        key: "agent",
        label: "第 3 条 · Agent 多步输出",
        hint: "讲概念 → 给示范 → 出测验题，顺序能跑通",
      },
      {
        key: "schema",
        label: "第 4 条 · 题目符合 Schema",
        hint: "有选项、有答案、有解析，前端能直接渲染",
      },
    ],
  },
  {
    key: "knowledge",
    title: "知识库与点评",
    short: "知识",
    items: [
      {
        key: "citation",
        label: "第 5 条 · 知识库引用",
        hint: "对话里能看到引用的教材页与相关度",
      },
      {
        key: "review",
        label: "第 6 条 · 点评落库",
        hint: "维度分、扣分点、建议都有，并且能查到",
      },
    ],
  },
  {
    key: "data",
    title: "数据与导航",
    short: "数据",
    items: [
      {
        key: "sqlite",
        label: "第 7 条 · SQLite 持久化",
        hint: "刷新页面、重启服务，学习进度还在",
      },
      {
        key: "nav",
        label: "第 8 条 · 页面导航完整",
        hint: "首页 → 学习中心 → 工作区 → 报告 → 设置都能走通",
      },
    ],
  },
] as const;

type Values = Record<string, string>;
const TOTAL_ITEMS = GROUPS.reduce((sum, group) => sum + group.items.length, 0);

function buildContent(values: Values): string {
  const blocks: string[] = [];
  for (const group of GROUPS) {
    for (const item of group.items) {
      const value = values[item.key]?.trim();
      if (value) blocks.push(`## ${item.label}\n${value}`);
    }
  }
  return blocks.length > 0
    ? `# 教学平台复刻 · 验收证据\n\n${blocks.join("\n\n")}`
    : "";
}

function filledCount(values: Values): number {
  return GROUPS.reduce(
    (sum, group) =>
      sum + group.items.filter((item) => values[item.key]?.trim()).length,
    0,
  );
}

export function ReplicaAcceptance({ moduleId }: { moduleId: string }) {
  const [step, setStep] = useState(0);
  const [values, setValues] = useState<Values>({});
  const loadedRef = useRef(false);
  const validationStatus = useCodeStore((state) => state.validationStatus);
  const validationResult = useCodeStore((state) => state.validationResult);

  const filled = filledCount(values);
  // 学生代码采集：只读扫描 + 白名单 + 截断，结果拼成 Markdown 追加进证据。
  // 状态只在本组件内存（codeEvidence 不进 localStorage —— 代码内容可能很大，
  // 草稿存的是 8 条证据；代码每验收前重新选一次目录即可）。
  const [collecting, setCollecting] = useState(false);
  const [codeEvidence, setCodeEvidence] = useState("");
  const [codeFileCount, setCodeFileCount] = useState(0);
  const [codeStoppedEarly, setCodeStoppedEarly] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);

  const content = useMemo(
    () => buildContent(values) + codeEvidence,
    [values, codeEvidence],
  );

  useEffect(() => {
    let cancelled = false;
    const store = useCodeStore.getState();
    store.syncModule(moduleId);

    try {
      const raw = window.localStorage.getItem(
        `ai-teaching:replica-acceptance:v1:${currentStudentId()}`,
      );
      if (raw) {
        const parsed = JSON.parse(raw) as Values;
        // 放进微任务：先让首屏以空表单完成水合，再填入本地草稿。
        queueMicrotask(() => {
          if (cancelled) return;
          loadedRef.current = true;
          setValues(parsed);
        });
        return () => {
          cancelled = true;
        };
      }
    } catch {
      // 本地存坏了就当没填过，不阻塞验收。
    }

    loadedRef.current = true;
    return () => {
      cancelled = true;
    };
  }, [moduleId]);

  useEffect(() => {
    if (!loadedRef.current) return;
    useCodeStore.getState().setCode(content);
    try {
      window.localStorage.setItem(
        `ai-teaching:replica-acceptance:v1:${currentStudentId()}`,
        JSON.stringify(values),
      );
    } catch {
      // 存不进去不影响本次提交。
    }
  }, [content, values]);

  const activeGroup = step >= 1 && step <= 4 ? GROUPS[step - 1] : null;

  const handleCollect = async () => {
    setCollecting(true);
    setCollectError(null);
    try {
      const { collectStudentCode } = await import("@/lib/collect-student-code");
      const evidence = await collectStudentCode();
      setCodeEvidence(evidence);
      setCodeFileCount((evidence.match(/^### /gm) ?? []).length);
      setCodeStoppedEarly(evidence.includes("(达上限") || evidence.includes("（达上限"));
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

  // 打开悬浮球的验收 Tab：开球 + 切模式，事件名与 FloatingChatBot 的监听一致。
  const openAcceptance = () => {
    window.dispatchEvent(new Event("replica:open-acceptance"));
  };

  // 关卡轨道的五个站点：总览 → 4 组。提交与结果在悬浮球里，
  // 结果站只做只读摘要（数据来自 CodeStore，与悬浮球同一份）。
  const stations = [
    {
      key: "overview" as const,
      label: "总览",
      sub: `${filled} / ${TOTAL_ITEMS}`,
      lit: filled > 0,
      glyph: <Circle className="size-3" aria-hidden />,
      active: step === 0,
      disabled: false,
      onClick: () => setStep(0),
    },
    ...GROUPS.map((group, index) => ({
      key: group.key,
      label: group.short,
      sub: `${group.items.filter((item) => values[item.key]?.trim()).length} / ${group.items.length}`,
      lit: group.items.every((item) => values[item.key]?.trim()),
      glyph: <span>{index + 1}</span>,
      active: step === index + 1,
      disabled: false,
      onClick: () => setStep(index + 1),
    })),
    {
      key: "result" as const,
      label: "结果",
      sub: "",
      lit: validationStatus === "done",
      glyph: <Circle className="size-3" aria-hidden />,
      active: step === 5,
      disabled: validationStatus !== "done",
      onClick: () => setStep(5),
    },
  ];

  return (
    <div className="flex flex-col gap-4">
      {/* ---- 关卡轨道：站点即入口，进度细线随完成推进（原 6 个 chip 的替身）---- */}
      <nav
        aria-label="验收关卡"
        className="rounded-lg border bg-card px-3 py-4 sm:px-4"
      >
        <ol className="flex items-start">
          {stations.map((station, i) => (
            <li
              key={station.key}
              className={
                "flex min-w-0 items-start " +
                (i === stations.length - 1 ? "" : "flex-1")
              }
            >
              <button
                type="button"
                onClick={station.onClick}
                disabled={station.disabled}
                aria-current={station.active ? "step" : undefined}
                className="flex w-9 shrink-0 flex-col items-center gap-1 disabled:cursor-not-allowed"
              >
                <span
                  className={
                    "flex size-7 items-center justify-center rounded-full border text-[10px] font-medium transition-colors " +
                    (station.disabled
                      ? "border-transparent bg-muted/40 text-muted-foreground/50"
                      : station.active
                        ? "border-primary bg-primary/10 text-primary"
                        : station.lit
                          ? "border-ok/60 bg-ok/10 text-ok"
                          : "border-rule bg-background text-muted-foreground")
                  }
                >
                  {station.lit && !station.active ? (
                    <Check className="size-3.5" aria-hidden />
                  ) : (
                    station.glyph
                  )}
                </span>
                <span className="hidden text-[10px] text-muted-foreground sm:block">
                  {station.label}
                </span>
                {station.sub ? (
                  <span className="hidden text-[10px] tabular-nums text-muted-foreground/70 sm:block">
                    {station.sub}
                  </span>
                ) : null}
              </button>
              {i === stations.length - 1 ? null : (
                <span
                  aria-hidden
                  className={
                    "mt-[13px] h-px min-w-2 flex-1 transition-colors " +
                    (station.lit ? "bg-primary/70" : "bg-rule/60")
                  }
                />
              )}
            </li>
          ))}
        </ol>
      </nav>

      {step === 0 ? (
        <div className="rounded-lg border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b px-4 py-3">
            <div>
              <h3 className="text-sm font-semibold">验收总览</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                每条只填一句证据即可；未填的条目不会计分，也不会被扣分。
              </p>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              已填 {filled} / {TOTAL_ITEMS}
            </span>
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              {/* 学生代码采集：显式授权自己的项目目录，只读扫描白名单文件，
                  拼成代码块追加进证据 —— 验收 Agent 看到的是真代码。 */}
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={collecting}
                onClick={handleCollect}
              >
                <FolderOpen className="mr-1.5 size-3.5" />
                {collecting ? "正在采集…" : codeEvidence ? "重新采集代码" : "附带项目代码"}
              </Button>
              {codeEvidence ? (
                <span className="text-xs text-muted-foreground">
                  已采集 {codeFileCount} 个文件
                  {codeStoppedEarly ? "（达上限，仅一部分）" : ""}
                </span>
              ) : (
                <span className="text-xs text-muted-foreground/70">
                  选自己的项目文件夹，Agent 就能看到真实代码（可选）
                </span>
              )}
              {collectError ? (
                <span className="text-xs text-red-600">{collectError}</span>
              ) : null}
            </div>
            <Button
              type="button"
              size="sm"
              disabled={filled === 0}
              onClick={openAcceptance}
            >
              <Bot className="mr-1.5 size-3.5" />
              去悬浮球验收
            </Button>
          </div>
        </div>
      ) : null}

      {activeGroup ? (
        <div className="rounded-lg border bg-card">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
            <div>
              <p className="text-xs text-muted-foreground">第 {step} / 4 组</p>
              <h3 className="text-sm font-semibold">{activeGroup.title}</h3>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {
                activeGroup.items.filter((item) => values[item.key]?.trim())
                  .length
              }{" "}
              / {activeGroup.items.length}
            </span>
          </div>
          <div className="flex flex-col gap-4 px-4 py-4">
            {activeGroup.items.map((item) => (
              <label key={item.key} className="block">
                <span className="text-sm font-medium">{item.label}</span>
                <span className="mt-0.5 block text-xs text-muted-foreground">
                  {item.hint}
                </span>
                <textarea
                  value={values[item.key] ?? ""}
                  onChange={(event) =>
                    setValues((current) => ({
                      ...current,
                      [item.key]: event.target.value,
                    }))
                  }
                  rows={3}
                  placeholder="一句话写清楚你验证了什么，例如：输入问题后答案逐字出现，刷新后历史还在。"
                  className="mt-2 w-full resize-y rounded-md border bg-background px-3 py-2 text-sm leading-relaxed transition-colors outline-none focus-visible:border-primary"
                />
              </label>
            ))}
          </div>
          <div className="flex items-center justify-between gap-2 border-t px-4 py-3">
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={step === 1}
              onClick={() => setStep(step - 1)}
            >
              <ArrowLeft className="mr-1.5 size-3.5" />
              上一组
            </Button>
            <span className="text-xs text-muted-foreground">
              自动保存，切组不丢
            </span>
            {step < 4 ? (
              <Button type="button" size="sm" onClick={() => setStep(step + 1)}>
                下一组
                <ArrowRight className="ml-1.5 size-3.5" />
              </Button>
            ) : (
              <Button type="button" size="sm" onClick={() => setStep(0)}>
                去汇总
                <ArrowRight className="ml-1.5 size-3.5" />
              </Button>
            )}
          </div>
        </div>
      ) : null}

      {step === 5 ? (
        <div className="flex flex-col gap-3">
          {/* 结果摘要：真正的提交流程与完整报告在悬浮球里；
              这里只读 CodeStore 的最新一份结果（与悬浮球同一数据源）。 */}
          <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
            <div className="min-w-0">
              <h3 className="text-sm font-semibold">验收结果</h3>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {validationStatus === "done" && validationResult
                  ? `最新点评 ${validationResult.totalScore} / 100 · ${validationResult.level}；已填的 ${filled} / ${TOTAL_ITEMS} 条证据计入本次点评，未填条目不计分。`
                  : "还没有点评结果。填好证据后去悬浮球验收。"}
              </p>
            </div>
            <span
              aria-hidden
              className={
                "shrink-0 -rotate-6 rounded-md border-2 px-3 py-1.5 text-sm font-semibold tracking-[0.3em] " +
                (validationStatus === "done"
                  ? "border-ok/70 text-ok/80"
                  : "border-warn/70 text-warn/80")
              }
            >
              {validationStatus === "done" ? "已验收" : "待补证据"}
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => setStep(0)}
            >
              <ArrowLeft className="mr-1.5 size-3.5" />
              返回证据清单
            </Button>
            <Button type="button" size="sm" onClick={openAcceptance}>
              <Bot className="mr-1.5 size-3.5" />
              再验一次
            </Button>
          </div>
        </div>
      ) : null}
    </div>
  );
}

