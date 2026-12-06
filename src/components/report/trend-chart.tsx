"use client";

import { MASTERY_MAX_SCORE, MASTERY_PASS_SCORE } from "@/lib/scores";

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
 * 刻度与量纲（走查整改）
 * -------------------
 * 折线本身不自带量纲：只有首尾两个数字时，学生读不出「这条线是从 2 分涨到
 * 4 分，还是从 60 涨到 80」。所以：
 * - y 轴按**真实量纲**逐档给刻度：`mastery.score` 是 0~5（`scores.ts`），
 *   所以刻度是 0、1、2、3、4、5 六档，每档一条 `--rule` 网格线；
 * - 达标线（`MASTERY_PASS_SCORE`）单独用虚线标出 —— 「过线了没有」是这张图
 *   唯一真正要回答的问题；
 * - x 轴标出首 / 中 / 末三个日期；轴标题写明单位与「按记录先后等距」。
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

/** y 轴刻度：掌握度是 0~5 的整数档，逐档一条刻度 + 一条网格线。 */
const Y_TICKS: readonly number[] = Array.from(
  { length: MASTERY_MAX_SCORE + 1 },
  (_, index) => index,
);

/** 分数 → 距绘图区顶部的百分比。0 分在底、满分在顶。 */
function topPercent(score: number): string {
  return `${(1 - Math.min(Math.max(score / MASTERY_MAX_SCORE, 0), 1)) * 100}%`;
}

export function TrendChart({ points }: { points: readonly TrendPoint[] }) {
  if (points.length === 0) {
    return (
      <p className="text-sm leading-relaxed text-muted-foreground">
        还没有掌握度记录。完成一次「校验点评」后这里会出现趋势线。
      </p>
    );
  }

  const plotted = buildTrendPoints(points);
  const first = points[0];
  const last = points[points.length - 1];
  // 中间那个日期只在点够多时标：少于 3 个点时首尾已经占满整条轴。
  const middle =
    plotted.length >= 3 ? plotted[Math.floor((plotted.length - 1) / 2)] : null;

  return (
    <figure className="flex flex-col gap-2">
      {/* 轴标题：单位写在图外，图内只留数字 —— 刻度列窄，塞字会挤歪。 */}
      <p className="text-sm text-muted-foreground">
        纵轴：掌握度 0 ~ {MASTERY_MAX_SCORE} 分 · 虚线为达标线{" "}
        {MASTERY_PASS_SCORE} 分
      </p>

      <div className="flex pt-3">
        {/* y 轴刻度。flex 默认 stretch，这一列与绘图区等高，百分比定位才对得上。 */}
        <div className="relative w-8 shrink-0" aria-hidden>
          {Y_TICKS.map((tick) => (
            <span
              key={tick}
              style={{ top: topPercent(tick) }}
              className="absolute right-1.5 -translate-y-1/2 text-sm text-muted-foreground tabular-nums"
            >
              {tick}
            </span>
          ))}
        </div>

        <div className="relative h-40 flex-1 border-b border-rule sm:h-44">
          {/* 每档一条网格线（0 档由底边那条 border 承担） */}
          {Y_TICKS.map((tick) =>
            tick === 0 ? null : (
              <div
                key={tick}
                style={{ top: topPercent(tick) }}
                className="absolute inset-x-0 border-t border-rule"
              />
            ),
          )}

          {/* 达标线：整张图唯一要回答的问题是「过线了没有」 */}
          <div
            style={{ top: topPercent(MASTERY_PASS_SCORE) }}
            className="absolute inset-x-0 border-t border-dashed border-ok"
          />

          <svg
            viewBox="0 0 100 100"
            preserveAspectRatio="none"
            role="img"
            aria-label={`掌握度趋势，共 ${points.length} 个数据点，最新 ${last.date} 为 ${last.score} 分（满分 ${MASTERY_MAX_SCORE}）`}
            className="absolute inset-0 h-full w-full overflow-visible text-primary-ink"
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

          {/* 圆点用 HTML：svg 圆会被横向拉伸成椭圆。
              key 带 index：同一天可能有多条记录，只用 date 会 duplicate key。 */}
          {plotted.map((point, index) => (
            <span
              key={`${point.date}-${index}`}
              title={`${point.date}：${point.score} 分`}
              className="absolute size-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-primary ring-2 ring-card"
              style={{ left: `${point.x}%`, top: `${point.y}%` }}
            />
          ))}
        </div>
      </div>

      {/* x 轴时间标注：首 / 中 / 末。绝对定位在各自的 x 上，与点的位置对齐。 */}
      <div className="flex">
        <div className="w-8 shrink-0" />
        <div className="relative h-6 flex-1 text-sm text-muted-foreground tabular-nums">
          {plotted.length === 1 ? (
            <span className="absolute bottom-0 left-0">{first.date}</span>
          ) : (
            <>
              <span className="absolute bottom-0 left-0">{first.date}</span>
              {middle ? (
                <span
                  style={{ left: `${middle.x}%` }}
                  className="absolute bottom-0 -translate-x-1/2"
                >
                  {middle.date}
                </span>
              ) : null}
              <span className="absolute right-0 bottom-0">{last.date}</span>
            </>
          )}
        </div>
      </div>

      {/* 读屏用：把图上的信息逐条读出来，而不是只给一句「一张图」。 */}
      <ul className="sr-only">
        {points.map((point, index) => (
          <li key={`${point.date}-${index}`}>
            {point.date}：{point.score} 分
          </li>
        ))}
      </ul>

      <figcaption className="text-sm text-muted-foreground tabular-nums">
        共 {points.length} 个时间点 · 最新 {last.date}：{last.score} /{" "}
        {MASTERY_MAX_SCORE} · 横轴按记录先后等距排列，不按日期间隔
      </figcaption>
    </figure>
  );
}
