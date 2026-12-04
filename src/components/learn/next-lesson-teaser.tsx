"use client";

/**
 * 下一讲预告卡（2026-12-02）
 *
 * 放在一讲结束（掌握判定步）的底部，无论判定过没过都显示 —— 没过的时候，
 * 它也是「再练一次」的理由。它回答的是学生读完一讲后最容易冒出的问题：
 * **「那接下来呢？」**
 *
 * 四层结构
 * -------
 * 1. 剧情钩子：两行字，指出本讲能力的边界（文案在 `lib/module-teasers.ts`）。
 * 2. 毕业项目里的位置：这一讲最终会变成毕业项目的哪一块 —— 课程的目标不是
 *    学完十二讲，而是能亲手复刻出这个平台。
 * 3. 先想一步：一个没有标准答案的取舍问题，要求学生先想一步再往下看。
 *    知识点会忘，判断方式会留下来。
 * 4. 知识预告：三枚盖着的牌（技能 / 反直觉 / 坑），点一枚揭晓一个真实知识点。
 *    一次只开一个，因为「自己选的」比「一次全给」更容易让人想看下去。
 *
 * 为什么入口放在这里
 * ----------------
 * 过关后的「进入下一讲」按钮由本卡承担：学生读完预告、好奇心被勾住后，
 * 入口就在眼前。是否可点仍由掌握度决定（`MASTERY_PASS_SCORE`），没通过时
 * 不渲染按钮，避免绕过判定直接跳讲。
 */
import { useState } from "react";
import Link from "next/link";
import { motion, useReducedMotion } from "motion/react";
import {
  ArrowRight,
  Compass,
  Gift,
  Layers,
  Lightbulb,
  TriangleAlert,
  Wrench,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { findTeaser } from "@/lib/module-teasers";
import { MASTERY_PASS_SCORE } from "@/lib/scores";
import { cn } from "@/lib/utils";
import { selectMastery, useStudentStore } from "@/stores";
import type { TeachingModule } from "@/lib/modules";

type BoxKey = "skill" | "counterintuitive" | "pitfall";

const BLIND_BOXES: readonly {
  key: BoxKey;
  label: string;
  Icon: typeof Wrench;
}[] = [
  { key: "skill", label: "一个能用的技能", Icon: Wrench },
  { key: "counterintuitive", label: "一个反直觉结论", Icon: Lightbulb },
  { key: "pitfall", label: "一个常见的坑", Icon: TriangleAlert },
];

export function NextLessonTeaser({
  teachingModuleId,
  nextModule,
}: {
  /** 当前讲 id，用来读取掌握度并决定是否解锁入口。 */
  teachingModuleId: string;
  /** 依赖顺序的下一讲；调用方保证非 null（最后一讲不渲染本组件）。 */
  nextModule: TeachingModule;
}) {
  const teaser = findTeaser(nextModule.id);
  const reduceMotion = useReducedMotion();
  const [picked, setPicked] = useState<BoxKey | null>(null);
  const mastery = useStudentStore((state) =>
    selectMastery(state, teachingModuleId),
  );
  const unlocked = mastery !== null && mastery.score >= MASTERY_PASS_SCORE;

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center gap-2">
        <Gift className="size-4 text-primary" aria-hidden />
        <span className="text-sm font-medium">下一讲 · {nextModule.name}</span>
        <Badge variant="muted">难度 {nextModule.difficulty} / 5</Badge>
      </div>

      {teaser === null ? (
        <p className="text-sm leading-relaxed text-muted-foreground">
          {nextModule.summary}
        </p>
      ) : (
        <>
          <p className="text-sm leading-relaxed">
            <span className="block text-muted-foreground">
              {teaser.hook[0]}
            </span>
            <span className="mt-0.5 block">{teaser.hook[1]}</span>
          </p>

          {/* 毕业项目里的位置：每一讲都要在最终作品里有落点。 */}
          <p className="flex items-start gap-2 text-sm leading-relaxed">
            <Layers
              className="mt-0.5 size-4 shrink-0 text-muted-foreground"
              aria-hidden
            />
            <span>
              <span className="text-muted-foreground">毕业项目里的位置：</span>
              {teaser.projectRole}
            </span>
          </p>

          {/* 先想一步：不翻牌也能看到，带着问题往下读。 */}
          <div className="flex items-start gap-2 rounded-md border border-rule bg-muted/30 px-3 py-2">
            <Compass
              className="mt-0.5 size-4 shrink-0 text-primary"
              aria-hidden
            />
            <p className="text-sm leading-relaxed">
              <span className="text-muted-foreground">先想一步：</span>
              {teaser.thinkQuestion}
            </p>
          </div>

          <div className="flex flex-col gap-2">
            <p className="text-[14.5px] text-muted-foreground">
              挑一枚翻开，先尝一口下一讲：
            </p>
            <div className="flex flex-wrap gap-2">
              {BLIND_BOXES.map(({ key, label, Icon }) => {
                const active = picked === key;

                return (
                  <button
                    key={key}
                    type="button"
                    aria-pressed={active}
                    onClick={() => setPicked(active ? null : key)}
                    className={cn(
                      "flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-[14.5px] transition-colors",
                      active
                        ? "border-primary bg-primary/10 font-medium text-primary"
                        : "border-border text-muted-foreground hover:border-primary/40 hover:text-foreground",
                    )}
                  >
                    <Icon className="size-3.5" aria-hidden />
                    {label}
                  </button>
                );
              })}
            </div>
            <div aria-live="polite">
              {picked === null ? (
                <p className="text-[14.5px] text-muted-foreground">
                  三枚都盖着 —— 点一枚才揭晓。
                </p>
              ) : (
                <motion.p
                  key={picked}
                  initial={reduceMotion ? false : { opacity: 0, y: 4 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.25, ease: "easeOut" }}
                  className="rounded-md border border-rule bg-muted/40 px-3 py-2 text-sm leading-relaxed"
                >
                  {teaser.blindBox[picked]}
                </motion.p>
              )}
            </div>
          </div>
        </>
      )}

      {unlocked ? (
        <Button asChild className="mt-1 self-start">
          <Link href={nextModule.href}>
            进入下一讲
            <ArrowRight className="size-4" aria-hidden />
          </Link>
        </Button>
      ) : null}
    </div>
  );
}
