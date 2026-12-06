/**
 * 北斗七星装饰（七步教学法的视觉符号）。
 *
 * 只做背景点缀：`aria-hidden`、不接收指针事件、不参与布局。
 * 七颗星对应七个学习步骤：光点沿星链滑到当前步骤那颗星的中心，停住片刻后
 * 淡出重来，如此循环；该星亮起、发光并向外扩散涟漪，其余星错峰闪烁。动效定义在 globals.css，
 * 并在 `prefers-reduced-motion` 下全部关闭。
 * 尺寸与显示断点由调用方通过 `className` 决定。
 */

import type { CSSProperties } from "react";

/** 七颗星的位置（与七步一一对应），导出给首页复用的星阵排布。 */
export const DIPPER_STARS = [
  [20, 60],
  [118, 98],
  [232, 102],
  [266, 48],
  [356, 84],
  [484, 58],
  [612, 38],
] as const;

/** 每颗星在连线路径上的累计长度（用户单位，与 DIPPER_STARS 对应）。 */
const STAR_DISTANCES = [0, 105, 219, 283, 380, 510, 640];

/** 斗魁四星 + 斗柄三星的连线。 */
export const DIPPER_PATH =
  "M20 60 L118 98 L232 102 L266 48 L356 84 L484 58 L612 38";

export function BigDipperMark({
  className,
  activeIndex = 3,
}: {
  className?: string;
  activeIndex?: number;
}) {
  const active = DIPPER_STARS[activeIndex];

  // 光点终点：让 14 单位长的亮段正好停在当前星的中心。
  // 一轮里前 70% 用于滑行，剩余时间停在星上，随后淡出并重新开始。
  const activeDistance = STAR_DISTANCES[activeIndex] ?? 0;
  const flowTarget = -(activeDistance - 7);
  const flowDuration = Math.max(1.8, activeDistance / 160 / 0.7);

  return (
    <svg
      aria-hidden
      viewBox="0 0 640 124"
      className={className}
      fill="none"
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      {/* 底盘连线 */}
      <path d={DIPPER_PATH} strokeWidth="1.4" opacity=".26" />
      <path d="M20 60 L266 48" strokeWidth="1.2" opacity=".16" />

      {/* 沿星链滑向当前星的光点：到达后停留、淡出，再循环 */}
      <path
        key={`flow-${activeIndex}`}
        d={DIPPER_PATH}
        strokeWidth="2.2"
        className="dipper-flow"
        style={
          {
            strokeDashoffset: flowTarget,
            "--dipper-target": `${flowTarget}px`,
            "--dipper-duration": `${flowDuration}s`,
          } as CSSProperties
        }
      />

      {/* 未点亮的星：错峰闪烁 */}
      <g fill="currentColor" stroke="none">
        {DIPPER_STARS.map(([cx, cy], index) =>
          index === activeIndex ? null : (
            <circle
              key={index}
              cx={cx}
              cy={cy}
              r="5.5"
              opacity=".55"
              className="dipper-twinkle"
              style={{ animationDelay: `${index * 0.55}s` }}
            />
          ),
        )}
      </g>

      {/* 当前步骤对应的星：光晕 + 双层涟漪 + 发光核心 */}
      {active ? (
        <g>
          <circle
            cx={active[0]}
            cy={active[1]}
            r="20"
            strokeWidth="1.2"
            fill="none"
            opacity=".35"
            className="dipper-ripple"
          />
          <circle
            cx={active[0]}
            cy={active[1]}
            r="20"
            strokeWidth="1.2"
            fill="none"
            opacity=".35"
            className="dipper-ripple"
            style={{ animationDelay: "1.4s" }}
          />
          <circle
            cx={active[0]}
            cy={active[1]}
            r="12"
            strokeWidth="1.2"
            fill="none"
            opacity=".38"
          />
          <circle
            cx={active[0]}
            cy={active[1]}
            r="7.5"
            fill="currentColor"
            stroke="none"
            className="dipper-core"
          />
        </g>
      ) : null}
    </svg>
  );
}
