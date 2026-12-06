import Link from "next/link";
import { ArrowRight, Film } from "lucide-react";

import { DifficultyBadge } from "@/components/learn/difficulty-badge";
import { ModuleProgress } from "@/components/learn/module-progress";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { TeachingModule } from "@/lib/modules";
import { visibleTagLabels } from "@/lib/tag-labels";

/**
 * 讲次索引色：同一色相里从浅到深。
 *
 * 原来这里是 11 个互不相干的高饱和色（amber / teal / blue / purple / coral …），
 * 每张卡取一种描在顶上，一屏三张就是三条撞色的横杠 —— 这正是被否决过的
 * 「色彩太多」。但颜色本身不该取消：学生扫一眼要看得出「这是第几讲」。
 *
 * 所以保留一讲一色，收进同一个色相（色相 150，与品牌绿同源），只让明度递减。
 * 第 0 讲最浅、越往后越深：位置本身携带了「进度」的含义，
 * 而页面上不再出现第二种色相。
 *
 * 具体色值在 `globals.css` 的 `--module-accent-0..11`（两个主题各一套）——
 * 写死在组件里的话，深色主题下这 12 条横杠不会跟着变，浅色档会亮成荧光杠。
 */
const ACCENT_STEPS = Array.from(
  { length: 12 },
  (_, index) => `var(--module-accent-${index})`,
);

/** 取讲次对应的索引色。超出表长时回落到最深一档，不循环 —— 循环会让第 13 讲
 *  和第 1 讲撞色，反而破坏「越深越靠后」这条唯一的可读规律。 */
function accentFor(order: number): string {
  const index = Math.min(Math.max(order, 0), ACCENT_STEPS.length - 1);
  return ACCENT_STEPS[index];
}

/**
 * 学习中心的模块卡片。
 *
 * 纯展示组件：数据由服务端组件传入（`loadModules()` 读 LLM Wiki），
 * 自己不读文件、不持状态 —— 这样它将来能被放进任何容器里复用，
 * 也不会因为「客户端组件偷偷读 wiki」而构建失败。
 *
 * 等高靠结构，不靠写死高度
 * ------------------------
 * 卡片是 grid 的直接子项（`learn/page.tsx` 不再包一层 div），`h-full` 吃满
 * grid 拉伸出来的行高；`CardContent` 用 `flex-1` 吃掉剩余空间，底部的
 * 前置 / 标签 / 掌握度块用 `mt-auto` 贴底。
 * ⚠️ 之前页脚那一行**也**带 `mt-auto` —— 同一个 flex 列里两个 auto 外边距会
 * 把空白平分成两段，卡片中间凭空多出一条缝（走查里的「空洞」）。页脚必须
 * 直接跟在内容后面，不加 `mt-auto`。
 */
export function ModuleCard({
  teachingModule,
  prerequisites,
}: {
  teachingModule: TeachingModule;
  /** 前置模块的 id → 名称，用于把 `prerequisites` 里的 id 显示成人能读的名字。 */
  prerequisites: ReadonlyMap<string, string>;
}) {
  return (
    <Card
      className="group h-full gap-3 overflow-hidden border-t-2 border-t-rule transition-colors duration-300 hover:bg-muted/40"
      style={{
        borderTopColor: accentFor(teachingModule.order),
      }}
    >
      <CardHeader>
        <div className="flex items-start justify-between gap-3">
          <CardTitle className="text-base">
            <Link
              href={teachingModule.href}
              className="underline-offset-4 hover:underline"
            >
              {teachingModule.name}
            </Link>
          </CardTitle>
          <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
            {teachingModule.orderLabel || `第 ${teachingModule.order + 1} 讲`}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 pt-1">
          <DifficultyBadge difficulty={teachingModule.difficulty} />
          {teachingModule.sceneId !== null ? (
            <Badge variant="muted">
              <Film />
              可视化
            </Badge>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="flex flex-1 flex-col gap-3">
        {teachingModule.summary ? (
          <p className="line-clamp-2 text-base leading-relaxed text-muted-foreground">
            {teachingModule.summary}
          </p>
        ) : null}

        {/* 掌握度块放在这一块的**最后**：这一块贴底（mt-auto），底边固定，
            所以进度条的位置就不再随「前置」换行、标签多少而上下漂。
            之前它排在最前，前置或标签多一行，进度条就被顶高一整行，
            同一行卡片之间对不齐。 */}
        <div className="mt-auto flex flex-col gap-2">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-muted-foreground">
            <span>前置：</span>
            {teachingModule.prerequisites.length === 0 ? (
              <span>无（从这里开始）</span>
            ) : (
              teachingModule.prerequisites.map((id) => (
                <span key={id} className="text-foreground/80">
                  {prerequisites.get(id) ?? id}
                </span>
              ))
            )}
          </div>

          <div className="flex flex-wrap gap-1.5 text-muted-foreground">
            {visibleTagLabels(teachingModule.tags).map((label) => (
              <span
                key={label}
                className="rounded bg-muted px-1.5 py-0.5 text-sm"
              >
                {label}
              </span>
            ))}
          </div>

          <ModuleProgress
            moduleId={teachingModule.id}
            moduleName={teachingModule.name}
          />
        </div>
      </CardContent>

      <div className="border-t border-rule px-5 pt-3">
        <Link
          href={teachingModule.href}
          className="flex items-center justify-between text-15 font-medium transition-colors group-hover:text-primary-ink"
        >
          进入本讲
          <ArrowRight className="size-3.5 transition-transform duration-300 group-hover:translate-x-1" />
        </Link>
      </div>
    </Card>
  );
}
