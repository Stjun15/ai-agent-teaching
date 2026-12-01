"use client";

import { useMemo } from "react";
import { Brain, ChevronRight, Timer, Wrench } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { selectTimeline, useSessionStore } from "@/stores";

/**
 * Agent 时间线（模块页右栏）。
 *
 * 依据 `04-frontend.md` 的组件树（`<AgentTimeline>` 在 `<RightPanel>` 下）。
 *
 * 为什么「思考」默认展开（2026-11-02 作者裁定）
 * -----------------------------------------
 * 原先是折叠成一行摘要（实测一条流 39 帧里 33 帧是 thinking 增量，
 * 展开会淹没 tool_call）。现在改为**默认展开**：思维链本身就是这门课要教
 * 的内容（学生要看到「AI 怎么想」），收起来等于把教学过程藏进一次点击。
 * 每条思考段仍是 `<details>`，学生想收起时点一下即可。
 *
 * 时间线把思考段与工具调用**按发生时间交错**排列，而不是分成两组 ——
 * 「先思考、再调工具、再思考」的顺序本身就是 Agent Loop 的教学内容。
 */
export function AgentTimeline() {
  // 只订阅原始切片（引用稳定），派生的时间线放 useMemo ——
  // 把 selectTimeline 直接传给 hook 会因快照不稳定导致无限重渲染
  // （React #185，见 selectTimeline 上方的说明）。
  const thinking = useSessionStore((state) => state.thinking);
  const tools = useSessionStore((state) => state.tools);
  const entries = useMemo(
    () => selectTimeline(thinking, tools),
    [thinking, tools],
  );
  const status = useSessionStore((state) => state.status);

  if (entries.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        {status === "streaming"
          ? "等待 Agent 动作…"
          : "还没有 Agent 动作。发一条消息后，这里会显示模型的思考与工具调用过程。"}
      </p>
    );
  }

  return (
    <ol className="flex flex-col gap-2">
      {entries.map((entry) =>
        entry.kind === "thinking" ? (
          <li key={entry.step.id}>
            <details className="group" open>
              <summary className="flex cursor-pointer list-none items-center gap-1.5 rounded-md px-1.5 py-1 text-xs hover:bg-accent/60">
                <ChevronRight className="size-3 transition-transform group-open:rotate-90" />
                <Brain className="size-3.5 text-muted-foreground" />
                <span className="font-medium">{entry.step.step}</span>
                {entry.step.endedAt === undefined ? (
                  <Badge variant="muted">进行中</Badge>
                ) : (
                  <span className="ml-auto flex items-center gap-1 text-muted-foreground">
                    <Timer className="size-3" />
                    {formatDuration(entry.step.endedAt - entry.step.startedAt)}
                  </span>
                )}
              </summary>
              <pre className="mt-1 max-h-40 overflow-auto rounded-md bg-muted/60 p-2 text-[14.5px] leading-relaxed whitespace-pre-wrap text-muted-foreground">
                {entry.step.content}
              </pre>
              <p className="mt-1 px-1.5 text-[14.5px] text-muted-foreground">
                {entry.step.deltas} 个增量 · {entry.step.content.length} 字
                {entry.step.endedAt === undefined ? " · 还在累积" : ""}
              </p>
            </details>
          </li>
        ) : (
          <li key={entry.tool.callId}>
            <div className="rounded-md border px-2 py-1.5">
              <div className="flex items-center gap-1.5 text-xs">
                <Wrench className="size-3.5 text-muted-foreground" />
                <span className="font-mono font-medium">
                  {entry.tool.toolName}
                </span>
                {entry.tool.durationMs === undefined ? (
                  <Badge variant="muted">执行中</Badge>
                ) : (
                  <span className="ml-auto text-muted-foreground">
                    {entry.tool.durationMs}ms
                  </span>
                )}
              </div>

              <dl className="mt-1.5 flex flex-col gap-1 text-[14.5px]">
                <div className="flex gap-1.5">
                  <dt className="shrink-0 text-muted-foreground">参数</dt>
                  <dd className="min-w-0">
                    <code className="block overflow-x-auto whitespace-pre">
                      {JSON.stringify(entry.tool.params)}
                    </code>
                  </dd>
                </div>
                {entry.tool.result !== undefined ? (
                  <div className="flex gap-1.5">
                    <dt className="shrink-0 text-muted-foreground">结果</dt>
                    <dd className="min-w-0">
                      <code className="block max-h-24 overflow-auto whitespace-pre-wrap">
                        {JSON.stringify(entry.tool.result)}
                      </code>
                    </dd>
                  </div>
                ) : null}
              </dl>
            </div>
          </li>
        ),
      )}
    </ol>
  );
}

/** 毫秒 → 人读的时长。超过 1 分钟就带分钟，免得出现「83421ms」这种。 */
function formatDuration(ms: number): string {
  if (ms < 1000) return `${ms}ms`;
  const seconds = ms / 1000;
  if (seconds < 60) return `${seconds.toFixed(1)}s`;
  const minutes = Math.floor(seconds / 60);
  return `${minutes}m${Math.round(seconds - minutes * 60)}s`;
}
