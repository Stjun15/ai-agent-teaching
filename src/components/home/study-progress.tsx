"use client";

/**
 * 首页行动与真实学习进度。
 *
 * 课程顺序由服务端 `loadModules()` 按前置依赖算好；当前进度、掌握度来自
 * StudentStore。未加载时不编进度数字，零分与未测也保持不同口径。
 */

import Link from "next/link";
import { ArrowRight, Crosshair, FolderOpen, GraduationCap } from "lucide-react";

import { MASTERY_PASS_SCORE } from "@/lib/scores";
import { useStudentStore } from "@/stores";

export interface PlanLesson {
  id: string;
  href: string;
  orderLabel: string;
  name: string;
}

function useCurrentLesson(lessons: PlanLesson[]) {
  const loaded = useStudentStore((state) => state.loaded);
  const mastery = useStudentStore((state) => state.mastery);
  const learningPath = useStudentStore((state) => state.learningPath);

  const passedCount = lessons.filter(
    (lesson) => (mastery[lesson.id]?.score ?? -1) >= MASTERY_PASS_SCORE,
  ).length;
  const currentIndex = learningPath?.currentModule
    ? lessons.findIndex((lesson) => lesson.id === learningPath.currentModule)
    : -1;
  const index = currentIndex >= 0 ? currentIndex : passedCount;
  const current = lessons[Math.min(index, lessons.length - 1)];
  const started = loaded && (currentIndex >= 0 || passedCount > 0);

  return { loaded, passedCount, current, started };
}

/** 首屏双行动：一个继续学，一个看全貌。 */
export function HeroActions({ lessons }: { lessons: PlanLesson[] }) {
  const { current, started } = useCurrentLesson(lessons);
  if (!current) return null;

  return (
    <div className="mt-5 flex flex-wrap items-center gap-6">
      <Link
        href={current.href}
        className="inline-flex h-12 items-center gap-2.5 rounded-lg bg-primary px-5 text-base font-semibold text-primary-foreground shadow-[0_8px_20px_-16px_rgba(35,115,70,0.8)] transition-colors hover:bg-primary/90"
      >
        <Crosshair className="size-5" strokeWidth={1.9} />
        {started ? `继续第 ${current.orderLabel} 讲` : "开始第一讲"}
      </Link>
      <Link
        href="/learn"
        className="group inline-flex items-center gap-2 text-base font-medium text-primary transition-colors hover:text-primary/80"
      >
        查看完整学习路径
        <ArrowRight className="size-4 transition-transform group-hover:translate-x-0.5" />
      </Link>
    </div>
  );
}

/** 横向继续学习卡：当前位置、真实掌握度、进入工作台。 */
export function StudyProgress({ lessons }: { lessons: PlanLesson[] }) {
  const { loaded, passedCount, current } = useCurrentLesson(lessons);
  if (!current) return null;

  const percent = loaded ? Math.round((passedCount / lessons.length) * 100) : 0;

  return (
    <div className="overflow-hidden rounded-xl border border-border bg-card shadow-[0_10px_30px_-26px_rgba(32,55,38,0.38)]">
      <div className="flex flex-col gap-4 px-4 py-4 lg:min-h-[80px] lg:flex-row lg:items-center lg:gap-3 lg:px-4 lg:py-2">
        <div className="flex min-w-[176px] items-center gap-4 lg:gap-4">
          <span className="flex size-12 shrink-0 items-center justify-center rounded-xl bg-primary text-primary-foreground lg:size-14">
            <GraduationCap className="strokeWidth={1.8} size-6 lg:size-7" />
          </span>
          <div className="min-w-0">
            <p className="text-[15px] font-medium text-muted-foreground lg:text-base">
              继续学习
            </p>
            <p className="mt-0.5 truncate text-lg font-semibold tracking-[-0.01em] text-foreground lg:text-[19px]">
              {current.name}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 md:min-w-0 md:flex-1">
          <span className="rounded-md border border-border bg-muted/50 px-3 py-1.5 text-[15px] font-medium text-muted-foreground">
            {current.name}
          </span>
          <span className="flex items-center gap-2 text-[15px] text-muted-foreground">
            <span aria-hidden className="size-1 rounded-full bg-primary" />
            {loaded
              ? `第 ${current.orderLabel} 讲 · 已掌握 ${passedCount} / ${lessons.length} 讲`
              : "正在读取学习进度"}
          </span>
        </div>

        <div className="flex min-w-[220px] items-center gap-3 lg:max-w-[380px] lg:flex-1">
          <span className="w-12 shrink-0 text-right text-xl leading-none font-semibold text-primary tabular-nums">
            {loaded ? `${percent}%` : "—"}
          </span>
          <div
            role="progressbar"
            aria-label="课程掌握度"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={loaded ? percent : undefined}
            className="h-2.5 flex-1 overflow-hidden rounded-full bg-muted"
          >
            <div
              className="h-full rounded-full bg-primary transition-[width] duration-500 motion-reduce:transition-none"
              style={{ width: `${loaded ? percent : 0}%` }}
            />
          </div>
        </div>

        <Link
          href={current.href}
          className="inline-flex h-12 min-w-36 shrink-0 items-center justify-center gap-2 rounded-lg bg-primary px-5 text-base font-semibold text-primary-foreground transition-colors hover:bg-primary/90 lg:mr-3"
        >
          <FolderOpen className="size-[18px]" strokeWidth={1.8} />
          进入工作台
        </Link>
      </div>
    </div>
  );
}

export function StudyProgressSkeleton() {
  return (
    <div className="h-[108px] animate-pulse rounded-xl border border-border bg-card motion-reduce:animate-none lg:h-[80px]" />
  );
}
