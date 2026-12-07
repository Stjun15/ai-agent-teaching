/**
 * 论坛页背景装饰：暖纸之上极淡的「星图笔记」层。
 *
 * 由三件纯装饰组成，全部 aria-hidden、pointer-events-none、absolute 不占布局：
 *   1. 品牌绿柔光，落在页头右上；
 *   2. 点阵纸纹，只覆盖首屏并向下渐隐（论坛是长文阅读页，点阵铺满整页会抢注意力）；
 *   3. 右上角的北斗星轨 —— 七步教学法的站点符号，在这里只做静态淡化点缀，
 *      不复用 BigDipperMark 的动画版：那是「当前步骤」的语义，论坛没有当前步骤。
 *
 * 颜色全部走 CSS 变量（forum-soft-glow / forum-dot-grid 定义在 globals.css），
 * 深浅主题自动适配；星轨用 currentColor + opacity，不需要两套值。
 */

import { DIPPER_PATH, DIPPER_STARS } from "@/components/ui/big-dipper-mark";

export function ForumBackdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none absolute inset-0 -z-10 overflow-hidden"
    >
      <div className="forum-soft-glow absolute inset-x-0 top-0 h-[520px]" />
      <div className="forum-dot-grid absolute inset-x-0 top-0 h-[640px]" />
      <svg
        viewBox="0 0 640 124"
        fill="none"
        stroke="currentColor"
        strokeLinecap="round"
        className="absolute top-4 -right-24 hidden w-[min(46rem,64vw)] text-primary/20 opacity-70 lg:block"
      >
        <path d={DIPPER_PATH} strokeWidth="1.2" />
        <g fill="currentColor" stroke="none">
          {DIPPER_STARS.map(([cx, cy], index) => (
            <circle key={index} cx={cx} cy={cy} r="3.2" />
          ))}
        </g>
      </svg>
    </div>
  );
}
