"use client";

import { useState } from "react";
import {
  AlertTriangle,
  ArrowRight,
  Check,
  Circle,
  Lightbulb,
  RotateCcw,
} from "lucide-react";

import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";

const LEARN_STEPS = [
  { label: "概念讲解", done: true },
  { label: "观察示范", done: true },
  { label: "动手模仿", done: false },
  { label: "校验点评", done: false },
  { label: "可视化演示", done: false },
  { label: "变式练习", done: false },
  { label: "掌握判定", done: false },
] as const;

const MOCK_ADJUSTMENTS: Array<{
  type: "consecutive" | "buildup" | "decline" | "skip";
  reason: string;
  action: string;
  date: string;
}> = [
  {
    type: "consecutive",
    reason: "概念「tool-calling」连续 3 次校验不通过",
    action: "建议插入 3 道变式练习题，回放该概念的教学讲解。",
    date: "2026-09-26",
  },
  {
    type: "buildup",
    reason: "概念「tool-calling」累计错题 5 次，已达预警线",
    action: "建议暂停推进至下一模块，先对 tool-calling 进行集中复习后再继续。",
    date: "2026-09-25",
  },
  {
    type: "decline",
    reason: "掌握度从「system-prompt」(5/5) 下降到「tool-calling」(2/5)",
    action: "建议换一种讲解方式重新学习（类比优先），巩固后再继续练习。",
    date: "2026-09-24",
  },
  {
    type: "skip",
    reason: "模块「system-prompt」掌握度已达 4，但尚未标记为完成",
    action: "建议跳过剩余练习，直接进入下一模块「tool-calling」。",
    date: "2026-09-23",
  },
];

function cardIcon(type: (typeof MOCK_ADJUSTMENTS)[number]["type"]) {
  switch (type) {
    case "consecutive":
      return <AlertTriangle className="size-3.5 shrink-0 text-warn" />;
    case "buildup":
      return <Lightbulb className="size-3.5 shrink-0 text-primary" />;
    case "decline":
      return <RotateCcw className="size-3.5 shrink-0 text-danger" />;
    case "skip":
      return <ArrowRight className="size-3.5 shrink-0 text-ok" />;
  }
}

function typeLabel(type: (typeof MOCK_ADJUSTMENTS)[number]["type"]) {
  switch (type) {
    case "consecutive":
      return "连续失败";
    case "buildup":
      return "错题积压";
    case "decline":
      return "掌握下降";
    case "skip":
      return "建议跳过";
  }
}

function typeBadgeColor(type: (typeof MOCK_ADJUSTMENTS)[number]["type"]) {
  switch (type) {
    case "consecutive":
      return "border-warn/25 bg-warn-soft text-warn";
    case "buildup":
      return "border-primary/20 bg-primary/10 text-primary";
    case "decline":
      return "border-danger/25 bg-danger-soft text-danger";
    case "skip":
      return "border-ok/25 bg-ok-soft text-ok";
  }
}

export default function DemoAdjustmentsPage() {
  const [visible, setVisible] = useState(true);

  return (
    <PageContainer size="workspace" className="min-w-0 py-8 sm:py-10">
      <PageHeader
        eyebrow="Design preview"
        title="路径调整演示"
        description="用一组明确标注的模拟数据，检查路径调整建议在模块工作台中的呈现方式。"
        meta={<span>演示数据 · 不写入真实学习记录</span>}
      />
      <div className="mt-8 flex min-w-0 flex-col gap-8 md:flex-row">
        {/* ================================================================ */}
        {/* 左栏 —— 模拟模块页 module-workspace 的 <aside>                    */}
        {/* ================================================================ */}
        {/* w-56 shrink-0 在窄屏是一根 224px 的硬柱子，加上主区的最小内容宽度
          直接把视口撑出 632px 横向滚动条（实测）。所以窄屏改为整行铺开、
          只保留 list 的横向滚动，宽屏才回到并排。
          min-w-0 不能省：flex 交叉轴的 min-width:auto 会让 w-full 失效，
          子项按 min-content 撑到 718px（实测），这是溢出的直接成因。 */}
        <aside className="flex w-full min-w-0 shrink-0 flex-col gap-4 md:w-56">
          {/* ---- StepNav 模拟 ---- */}
          <nav
            aria-label="学习步骤"
            className="rounded-xl border border-rule bg-card p-3"
          >
            <h3 className="mb-2 text-xs font-medium tracking-wide text-muted-foreground uppercase">
              学习步骤
            </h3>
            <ol className="flex flex-col gap-1.5">
              {LEARN_STEPS.map((step, i) => (
                <li
                  key={step.label}
                  className="flex items-center gap-2 rounded px-2 py-1 text-xs"
                >
                  {step.done ? (
                    <Check className="size-3.5 shrink-0 text-ok" />
                  ) : i === 2 ? (
                    <Circle className="size-3.5 shrink-0 fill-primary text-primary" />
                  ) : (
                    <Circle className="size-3.5 shrink-0 text-muted-foreground/30" />
                  )}
                  <span
                    className={
                      step.done
                        ? "text-muted-foreground line-through"
                        : i === 2
                          ? "font-medium text-foreground"
                          : "text-muted-foreground"
                    }
                  >
                    {step.label}
                  </span>
                </li>
              ))}
            </ol>
          </nav>

          {/* ---- 路径调整（仿真 PathAdjustmentList） ---- */}
          {visible && (
            <section aria-label="路径调整" className="flex flex-col gap-2">
              <h2 className="text-xs font-medium tracking-wide text-muted-foreground uppercase">
                路径调整
              </h2>
              <div className="flex flex-col gap-2">
                {MOCK_ADJUSTMENTS.map((adj, i) => (
                  <div
                    key={i}
                    className="flex gap-2 rounded-xl border border-rule bg-surface px-3 py-2.5 text-[14.5px] leading-relaxed"
                  >
                    <span className="mt-0.5">{cardIcon(adj.type)}</span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span
                          className={`inline-block rounded border px-1 text-[14.5px] font-medium ${typeBadgeColor(adj.type)}`}
                        >
                          {typeLabel(adj.type)}
                        </span>
                      </div>
                      <p className="mt-1 font-medium text-foreground">
                        {adj.reason}
                      </p>
                      <p className="mt-0.5 text-muted-foreground">
                        {adj.action}
                      </p>
                      <p className="mt-1 text-[14.5px] text-muted-foreground/60">
                        {adj.date}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* ---- 无调整状态（与 visible=false 对照） ---- */}
          {!visible && (
            <div className="rounded-md border border-dashed bg-muted/20 px-3 py-4 text-center text-[14.5px] text-muted-foreground">
              暂无路径调整建议
              <br />
              答题后系统会自动检测
            </div>
          )}
        </aside>

        {/* ================================================================ */}
        {/* 主区 —— 模拟教学区                                               */}
        {/* ================================================================ */}
        <section className="min-w-0 flex-1 rounded-xl border border-rule bg-card p-5 sm:p-8">
          <h2 className="text-lg font-semibold">闭环策略预览</h2>
          <p className="mt-2 mb-6 text-sm text-muted-foreground">
            系统在每次答题评分后自动分析掌握度快照，产出路径调整建议。
          </p>

          {/* 开关 */}
          <div className="mb-8 flex items-center gap-3">
            <span className="text-sm text-muted-foreground">调整建议：</span>
            <button
              type="button"
              onClick={() => setVisible((v) => !v)}
              className={`rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                visible
                  ? "bg-primary text-primary-foreground"
                  : "bg-muted text-muted-foreground"
              }`}
            >
              {visible ? "已展示（点击隐藏）" : "已隐藏（点击展示）"}
            </button>
          </div>

          {/* 四条规则说明 */}
          {/* 两列在小屏是硬性的：每列的最小内容宽度合起来超过 390px 视口，
            把父容器撑到 718px（实测）。窄屏堆成一列，宽屏才并排。 */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {[
              {
                rule: "规则 1 · 连续失败",
                desc: "同一概念连续 3 次校验不通过（72h 内）→ 插入变式题 + 回放教学",
                icon: <AlertTriangle className="size-4 text-warn" />,
              },
              {
                rule: "规则 2 · 掌握下降",
                desc: "当前模块掌握度比上一已完成模块低 ≥ 2 分 → 换讲法、巩固后再练",
                icon: <RotateCcw className="size-4 text-danger" />,
              },
              {
                rule: "规则 3 · 错题积压",
                desc: "累计错题数（DB errorCount 字段）≥ 3 → 暂停推进、集中复习",
                icon: <Lightbulb className="size-4 text-primary" />,
              },
              {
                rule: "规则 4 · 建议跳过",
                desc: "掌握度 ≥ 4 但模块 status 为 in_progress → 跳过余下练习",
                icon: <ArrowRight className="size-4 text-ok" />,
              },
            ].map((item) => (
              <div
                key={item.rule}
                className="flex items-start gap-2.5 rounded-xl border border-rule bg-surface px-4 py-3"
              >
                <span className="mt-0.5 shrink-0">{item.icon}</span>
                <div>
                  <p className="text-sm font-medium">{item.rule}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    {item.desc}
                  </p>
                </div>
              </div>
            ))}
          </div>

          {/* 数据流示意 */}
          <div className="mt-8 rounded-xl border border-rule bg-surface p-4">
            <p className="mb-2 text-xs font-medium text-muted-foreground">
              数据流
            </p>
            <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
              {/* 五个标签用同一组色，不按节点类型各取一色 ——
                这是同一条数据流，颜色只表达状态，不负责给节点编号。 */}
              <span className="rounded bg-warn-soft px-1.5 py-0.5 text-warn">
                answer-grade
              </span>
              <ArrowRight className="size-3 shrink-0" />
              <span className="rounded bg-ok-soft px-1.5 py-0.5 text-ok">
                path-adjuster.ts
              </span>
              <ArrowRight className="size-3 shrink-0" />
              <span className="rounded bg-muted px-1.5 py-0.5 text-foreground">
                learning_paths.adjustments
              </span>
              <ArrowRight className="size-3 shrink-0" />
              <span className="rounded bg-primary/10 px-1.5 py-0.5 text-primary">
                StudentStore
              </span>
              <ArrowRight className="size-3 shrink-0" />
              <span className="rounded bg-muted px-1.5 py-0.5 text-muted-foreground">
                PathAdjustmentList
              </span>
            </div>
          </div>
        </section>
      </div>
    </PageContainer>
  );
}
