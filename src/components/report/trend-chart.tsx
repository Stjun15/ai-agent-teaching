"use client";

import { MASTERY_MAX_SCORE } from "@/lib/scores";

/**
 * 掌握度趋势折线（手写 SVG，零新增依赖）
 *
 * 为什么不装图表库
 * -------------
 * 全站只有这一处画图，而且只是一条折线。引一个图表库要多几百 KB 客户端包、
 * 一套自己的主题系统（还得跟本项目的明暗变量对齐）、以及一次图表库版本升级
 * 的风险。手写 SVG 的代价是这里 100 行左右，收益是它天然用 CSS 变量着色、
 * 跟着 `dark` class 走、以及**可测试**（见下）。
 *
 * 为什么坐标用百分比而不是固定像素
 * ----------------------------
 * 原来画布固定 320×120，再靠 `h-32 w-full` 塞进报告页。SVG 保持宽高比，
 * 在 1000px 宽的列里只会居中出现一条 320px 的细线，右侧全是空白（走查确认）。
 * 现在路径用 0~100 的视图坐标 + `preserveAspectRatio="none"` 横向拉满，
 * 描边用 `vector-effect="non-scaling-stroke"` 防止被拉粗；
 * 点改成 HTML 圆点绝对定位 —— SVG 圆在非等比缩放下会变成椭圆。
 *
 * 坐标计算仍是纯函数
 * ----------------
 * `buildTrendPoints` 给一串分数，返回每个点在 0~100 坐标里的位置。
 * 「单点会不会除零、越界分数会不会画到框外」这类问题可以在 Node 里断言，
 * 而不是靠肉眼看图（肉眼对 1 像素的偏差是不可靠的）。
 *
 * 为什么要额外给屏幕阅读器一段文字
 * -----------------------------
 * SVG 折线对读屏软件等于不存在。所以坐标轴之外再挂一个 `sr-only` 的列表，
 * 把「哪一天多少分」逐条读出来 —— 图表是给眼睛的，但信息不能只有眼睛能拿到。
 */

export interface TrendPoint {
  /** `YYYY-MM-DD`。 */
  date: string;
  /** 0~5（`mastery.score` 的量纲，见 `src/lib/scores.ts`）。 */
  score: number;
}

export interface PlottedPoint {
  /** 0~100，相对绘图区宽度。 */
  x: number;
  /** 0~100，相对绘图区高度；0 是顶（满分），100 是底（0 分）。 */
  y: number;
  score: number;
  date: string;
}

/**
 * 把趋势点换算成 0~100 的绘图坐标。
 *
 * x 按**序号**均分而不是按日期：掌握度是「每次回顾后更新」的，日期间隔本身
 * 不代表学习的节奏。按日期铺开会把「隔了三天补测一次」画成一段很长的平线，
 * 读起来像「三天没进步」，而事实是那三天没有数据。
 */
export function buildTrendPoints(
  points: readonly TrendPoint[],
): PlottedPoint[] {
  return points.map((point, index) => {
    // 单点时除以 0 会得到 NaN，所以分母兜底为 1：单点就画在左端。
    const step = points.length > 1 ? index / (points.length - 1) : 0;
    const ratio = Math.min(Math.max(point.score / MASTERY_MAX_SCORE, 0), 1);
    return {
      x: step * 100,
      y: (1 - ratio) * 100,
      score: point.score,
      date: point.date,
    };
  });
}

/** 折线的 `d` 属性；点不足 2 个时返回空串（单点只画圆，不画线）。 */
export function trendPathD(plotted: readonly PlottedPoint[]): string {
  if (plotted.length < 2) return "";
  return plotted
    .map((point, index) => `${index === 0 ? "M" : "L"}${point.x} ${point.y}`)
    .join(" ");
}

export function TrendChart({ points }: { points: readonly TrendPoint[] }) {
  if (points.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        还没有掌握度记录。完成一次「校验点评」后这里会出现趋势线。
      </p>
    );
  }

  const plotted = buildTrendPoints(points);
  const first = points[0];
  const last = points[points.length - 1];

  return (
    <figure className="flex flex-col gap-2">
      {/* pl-7 留给 y 轴刻度，pb-6 留给首尾日期：绘图区本身只剩折线。 */}
      <div className="relative h-40 w-full pb-6 pl-7 sm:h-48">
        <span className="absolute top-0 left-0 w-6 text-right text-xs text-muted-foreground tabular-nums">
          {MASTERY_MAX_SCORE}
        </span>
        <span className="absolute bottom-6 left-0 w-6 text-right text-xs text-muted-foreground tabular-nums">
          0
        </span>

        <div className="relative h-full w-full border-b border-rule">
          {/* 满分参考线：没有它，折线的高低看不出量纲 */}
          <div className="absolute inset-x-0 top-0 border-t border-dashed border-border/70" />

          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`掌握度趋势，共 ${points.length} 个数据点，最新 ${last.date} 为 ${last.score} 分（满分 ${MASTERY_MAX_SCORE}）`}
            className="absolute inset-0 h-full w-full overflow-visible text-primary"
          >
            <path
              d={trendPathD(plotted)}
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              strokeLinecap="round"
              strokeLinejoin="round"
              vectorEffect="non-scaling-stroke"
            />
          </svg>

          {/* 圆点用 HTML：svg 圆会被横向拉伸成椭圆。 */}
          {plotted.map((point) => (
            <span
              key={point.date}
              title={`${point.date}：${point.score} 分`}
              className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-card"
              style={{ left: `${point.x}%`, top: `${point.y}%` }}
            />
          ))}
        </div>

        <div className="absolute right-0 bottom-0 left-7 flex justify-between text-xs text-muted-foreground tabular-nums">
          <span>{first.date}</span>
          <span>{last.date}</span>
        </div>
      </div>

      {/* 读屏用：把图上的信息逐条读出来，而不是只给一句「一张图」。 */}
      <ul className="sr-only">
        {points.map((point) => (
          <li key={point.date}>
            {point.date}：{point.score} 分
          </li>
        ))}
      </ul>

      <figcaption className="text-xs text-muted-foreground tabular-nums">
        共 {points.length} 天有记录 · 最新 {last.date}：{last.score} /{" "}
        {MASTERY_MAX_SCORE}
      </figcaption>
    </figure>
  );
}
