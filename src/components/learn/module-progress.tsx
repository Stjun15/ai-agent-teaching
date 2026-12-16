"use client";

import { Progress } from "@/components/ui/progress";
import { MASTERY_MAX_SCORE, MASTERY_PASS_SCORE } from "@/lib/scores";
import { selectMastery, useStudentStore } from "@/stores";

/**
 * 模块卡片上的掌握度指示。
 *
 * 订阅 StudentStore 取学生在该模块上的真实掌握度（0~5，`scores.ts`）。
 *
 * 一张卡只留**一个**进度指示
 * ------------------------
 * 改版前这里是「进度条 + 分数 + 一行档位词」三层，12 张卡就是 36 个视觉元素，
 * 而且档位词用的是自相矛盾的说法：4 分（满分 5）被写成「已精通」。现在只留
 * 进度条 + 一行文案，档位词按**达标线**（`MASTERY_PASS_SCORE`）说人话：
 * 「已达标」或「差 N 分达标」—— 学生要判断的是「能不能进下一讲」，不是四档词。
 *
 * 没测过画空槽、不写 0
 * --------------------
 * 没有掌握度记录时进度条传 `value={null}`（`Progress` 的未测评变体：虚线空槽、
 * 无填充、`aria-hidden`），文案只写「未测评」。0 分与还没测过是两件事
 * （同 `AGENTS.md`「不要为看起来完整造兜底」），而且空槽让 12 张卡的版式
 * 保持一致 —— 早先整条不渲染，测过的卡比没测过的多一行。
 *
 * 加载中不等于未测评
 * ----------------
 * `loaded` 为 false 时数据还在路上（`StudentBootstrap` 正在拉三个端点）。
 * 这时渲染「未测评」是把**加载中**当成了**最终态**：学生看到 12 张卡全是
 * 「未测评」，会以为掌握度被清空了。所以三态分开：
 * 加载中 → 骨架 + `aria-busy`；取到了但没这条 → 未测评；取失败 → 未测评
 * （失败时拿不到真相，只能显示未测评，但不能让骨架永远挂着）。
 */
export function ModuleProgress({
  moduleId,
  moduleName,
}: {
  moduleId: string;
  moduleName: string;
}) {
  const mastery = useStudentStore((state) => selectMastery(state, moduleId));
  const loaded = useStudentStore((state) => state.loaded);
  const loadFailed = useStudentStore((state) => state.loadFailed);

  if (!loaded && !loadFailed) {
    return (
      <div className="flex flex-col gap-1.5" aria-busy="true">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm text-muted-foreground">掌握度</span>
          <span className="text-sm text-muted-foreground">读取中…</span>
        </div>
        <div
          aria-hidden
          className="h-1.5 w-full animate-pulse rounded-full bg-muted motion-reduce:animate-none"
        />
      </div>
    );
  }

  if (mastery === null) {
    return (
      <div className="flex flex-col gap-1.5">
        <div className="flex items-baseline justify-between gap-2">
          <span className="text-sm text-muted-foreground">掌握度</span>
          <span className="text-sm text-muted-foreground">未测评</span>
        </div>
        <Progress
          value={null}
          max={MASTERY_MAX_SCORE}
          label={`${moduleName} 尚未测评`}
          className="h-1.5"
        />
      </div>
    );
  }

  const score = mastery.score;
  const passed = score >= MASTERY_PASS_SCORE;
  const gap = Math.round((MASTERY_PASS_SCORE - score) * 10) / 10;
  const statusText = passed ? "已达标" : `差 ${gap} 分达标`;

  return (
    <div className="flex flex-col gap-1.5">
      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
        <span className="text-sm text-muted-foreground">掌握度</span>
        <span className="text-sm tabular-nums">
          <span className="font-semibold text-foreground">{score}</span>
          <span className="text-muted-foreground">
            {" "}
            / {MASTERY_MAX_SCORE} ·{" "}
          </span>
          <span className={passed ? "text-ok-ink" : "text-warn-ink"}>
            {statusText}
          </span>
        </span>
      </div>
      <Progress
        value={score}
        max={MASTERY_MAX_SCORE}
        label={`${moduleName} 掌握度 ${score} / ${MASTERY_MAX_SCORE}，${statusText}`}
        className="h-1.5"
        indicatorClassName={passed ? "bg-ok" : "bg-warn"}
      />
    </div>
  );
}
