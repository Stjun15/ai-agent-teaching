"use client";

/**
 * 复刻页的验收证据区（自动核验版）。
 *
 * 证据从哪来：学生点「附带项目代码」授权自己的项目目录 → 只读扫描白名单
 * 文件 → 存 sessionStorage 并同步写 `useCodeStore`。核对工作全部交给悬浮球
 * 的验收 Agent（verify_phase 工具按六阶段规则程序化核验，✓/✗ 由代码算出）。
 * 页面不再要求学生手写 8 条证据 —— 手填表单已被自动核验取代。
 *
 * 这里只剩三件事：
 * 1. 采集入口（附带项目代码 / 重新采集）；
 * 2. 六阶段核验状态条（每阶段由悬浮球的 verify_phase 出报告）；
 * 3. 验收结果摘要（点评分数 + 印章，数据与悬浮球同源）。
 */

import { useEffect, useMemo, useRef, useState } from "react";
import { Bot, FolderOpen, RefreshCw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useCodeStore } from "@/stores";
import type { CollectResult } from "@/lib/collect-student-code";

/** 六阶段清单：与 verify-rules.ts 的阶段一一对应（只取展示信息）。 */
const PHASES = [
  { index: 0, title: "启动台" },
  { index: 1, title: "对话骨架" },
  { index: 2, title: "多步 Agent" },
  { index: 3, title: "知识 + 数据库 + 点评" },
  { index: 4, title: "页面连线" },
  { index: 5, title: "结算" },
] as const;

export function ReplicaAcceptance({ moduleId }: { moduleId: string }) {
  const validationStatus = useCodeStore((state) => state.validationStatus);
  const validationResult = useCodeStore((state) => state.validationResult);

  const [collecting, setCollecting] = useState(false);
  const [codeEvidence, setCodeEvidence] = useState("");
  const [codeFileCount, setCodeFileCount] = useState(0);
  const [codeStoppedEarly, setCodeStoppedEarly] = useState(false);
  const [collectError, setCollectError] = useState<string | null>(null);

  const hasCollected = codeEvidence !== "";

  // 采集完成后把证据写进 CodeStore —— 悬浮球验收 Tab 的点评与 /api/chat 的
  // verify_phase 都从这里拿到学生项目内容。
  useEffect(() => {
    if (codeEvidence === "") return;
    useCodeStore.getState().setCode(codeEvidence);
  }, [codeEvidence]);

  // 进复刻清掉其它讲留下的草稿与点评结果（与 ModuleWorkspace 同一规则）。
  useEffect(() => {
    useCodeStore.getState().syncModule(moduleId);
  }, [moduleId]);

  const inputRef = useRef<HTMLInputElement>(null);

  /** FileList（webkitdirectory）→ 证据 Markdown + sessionStorage。 */
  const applyCollected = async (
    run: () => Promise<CollectResult>,
  ) => {
    setCollecting(true);
    setCollectError(null);
    try {
      const result = await run();
      const { buildCodeEvidence } = await import("@/lib/collect-student-code");
      const evidence = buildCodeEvidence(result.files);
      setCodeEvidence(evidence);
      setCodeFileCount(result.files.length);
      setCodeStoppedEarly(result.stoppedEarly);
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

  const handleCollect = async () => {
    const { showDirectoryPickerSupported } = await import(
      "@/lib/collect-student-code"
    );
    // secure context（HTTPS / localhost）：走 File System Access API。
    if (showDirectoryPickerSupported()) {
      await applyCollected(async () => {
        const { collectStudentCode, getLastCollectResult } = await import(
          "@/lib/collect-student-code"
        );
        await collectStudentCode();
        return getLastCollectResult() ?? { files: [], stoppedEarly: false, skippedCount: 0 };
      });
      return;
    }
    // http 公网入口：showDirectoryPicker 不存在 → 触发隐藏的
    // webkitdirectory input（普通文件选择器，不受 secure context 限制）。
    inputRef.current?.click();
  };

  const handleInputChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const files = event.target.files;
    if (!files || files.length === 0) return;
    await applyCollected(async () => {
      const { collectFromFileList } = await import("@/lib/collect-student-code");
      return collectFromFileList(files);
    });
    event.target.value = "";
  };

  // 打开悬浮球的验收 Tab：开球 + 切模式，事件名与 FloatingChatBot 的监听一致。
  const openAcceptance = () => {
    window.dispatchEvent(new Event("replica:open-acceptance"));
  };

  const hint = useMemo(() => {
    if (collecting) return "正在只读扫描你的项目…";
    if (collectError) return collectError;
    if (hasCollected) {
      return `已采集 ${codeFileCount} 个文件${codeStoppedEarly ? "（达上限，仅一部分）" : ""}——去悬浮球说「帮我验收启动台」`;
    }
    return "点下方按钮授权你的项目文件夹，Agent 就能看到真实代码";
  }, [collecting, collectError, hasCollected, codeFileCount, codeStoppedEarly]);

  return (
    <div className="flex flex-col gap-4">
      {/* ---- 采集面板：唯一需要学生动手的地方 ---- */}
      <div className="rounded-lg border bg-card px-4 py-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <h3 className="text-sm font-semibold">项目代码采集</h3>
            <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p>
          </div>
          <input
            ref={inputRef}
            type="file"
            {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
            multiple
            aria-hidden
            tabIndex={-1}
            className="hidden"
            onChange={handleInputChange}
          />
          <Button
            type="button"
            variant={hasCollected ? "outline" : "default"}
            size="sm"
            disabled={collecting}
            onClick={handleCollect}
          >
            {hasCollected ? (
              <RefreshCw className="mr-1.5 size-3.5" />
            ) : (
              <FolderOpen className="mr-1.5 size-3.5" />
            )}
            {collecting ? "采集中…" : hasCollected ? "重新采集" : "附带项目代码"}
          </Button>
        </div>
      </div>

      {/* ---- 六阶段核验状态条：每阶段由 Agent 的 verify_phase 出报告 ---- */}
      <nav
        aria-label="核验阶段"
        className="rounded-lg border bg-card px-3 py-4 sm:px-4"
      >
        <ol className="flex items-start">
          {PHASES.map((phase, i) => {
            const result = undefined as undefined | { passed: number; total: number };
            const allPass =
              result !== undefined && result.passed === result.total;
            return (
              <li
                key={phase.index}
                className={
                  "flex min-w-0 items-start " +
                  (i === PHASES.length - 1 ? "" : "flex-1")
                }
              >
                <button
                  type="button"
                  onClick={openAcceptance}
                  className="flex w-9 shrink-0 flex-col items-center gap-1"
                  title={`去悬浮球核验「${phase.title}」`}
                >
                  <span
                    className={
                      "flex size-7 items-center justify-center rounded-full border text-[10px] font-medium transition-colors " +
                      (allPass
                        ? "border-ok/60 bg-ok/10 text-ok"
                        : result !== undefined
                          ? "border-warn/60 bg-warn-soft text-warn"
                          : "border-rule bg-background text-muted-foreground")
                    }
                  >
                    {allPass ? "✓" : result !== undefined ? "!" : phase.index + 1}
                  </span>
                  <span className="hidden text-[10px] text-muted-foreground sm:block">
                    {phase.title}
                  </span>
                  <span className="hidden text-[10px] tabular-nums text-muted-foreground/70 sm:block">
                    {result ? `${result.passed}/${result.total}` : "未验"}
                  </span>
                </button>
                {i === PHASES.length - 1 ? null : (
                  <span
                    aria-hidden
                    className="mt-[13px] h-px min-w-2 flex-1 bg-rule/60"
                  />
                )}
              </li>
            );
          })}
        </ol>
        <p className="mt-2 text-center text-xs text-muted-foreground">
          点任意阶段 → 悬浮球自动核验 → ✓ 逐条报告；运行期条目（重启实测等）按提示自己确认。
        </p>
      </nav>

      {/* ---- 结果摘要：点评分数与印章（数据与悬浮球同源）---- */}
      <div className="flex items-center justify-between gap-3 rounded-lg border bg-card px-4 py-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold">验收结果</h3>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {validationStatus === "done" && validationResult
              ? `最新点评 ${validationResult.totalScore} / 100 · ${validationResult.level}`
              : "还没有点评结果。采集代码后去悬浮球核验、提交。"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span
            aria-hidden
            className={
              "-rotate-6 rounded-md border-2 px-3 py-1.5 text-sm font-semibold tracking-[0.3em] " +
              (validationStatus === "done"
                ? "border-ok/70 text-ok/80"
                : "border-warn/70 text-warn/80")
            }
          >
            {validationStatus === "done" ? "已验收" : "待核验"}
          </span>
          <Button type="button" size="sm" onClick={openAcceptance}>
            <Bot className="mr-1.5 size-3.5" />
            去核验
          </Button>
        </div>
      </div>
    </div>
  );
}

