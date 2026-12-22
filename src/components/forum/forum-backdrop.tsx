/**
 * 论坛页背景装饰：暖纸之上极淡的「星图笔记」层。
 *
 * 与定价、证书页共用 `DipperBackdrop`（品牌绿柔光 + 首屏点阵 + 右上角静态北斗星轨），
 * 保证三页背景完全一致。星轨不做动画：论坛没有「当前步骤」的语义。
 */

import { DipperBackdrop } from "@/components/ui/dipper-backdrop";

export function ForumBackdrop() {
  return <DipperBackdrop />;
}
