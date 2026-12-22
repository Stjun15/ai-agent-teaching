import {
  FileText,
  ListTree,
  MessageCircle,
  ShieldCheck,
  SlidersHorizontal,
  Target,
  TrendingUp,
} from "lucide-react";

const ORBIT_NODES = [
  { name: "意图表达", icon: MessageCircle, angle: -90 },
  { name: "任务分解", icon: ListTree, angle: -150 },
  { name: "上下文管理", icon: FileText, angle: -30 },
  { name: "质量判断", icon: ShieldCheck, angle: 150 },
  { name: "迭代调优", icon: SlidersHorizontal, angle: 90 },
  { name: "行为模式", icon: TrendingUp, angle: 30 },
] as const;

/** 登录页左侧品牌叙事：与首页相同的六能力轨道，但只承担品牌解释。 */
export function AuthBrandPanel() {
  return (
    <section className="hidden max-w-[680px] lg:block" aria-label="课程介绍">
      <p className="text-15 font-semibold tracking-[0.08em] text-primary-ink">
        你的 AI 学习操作系统
      </p>
      {/*
        这句是品牌口号，不是页面标题：真正的 h1 是右栏的「欢迎回来 / 创建你的账号」。
        早先桌面与移动两份文案各写一个 h1，DOM 里同时存在两个 h1（一份 hidden），
        读屏的标题列表会读到两条同级标题。口号降级为 p，视觉靠 font-serif 保持不变。
      */}
      <p className="mt-5 font-serif text-[3.375rem] leading-[1.08] font-bold tracking-[-0.045em] text-balance text-foreground">
        让 Agent 完成工作，
        <span className="mt-1 block">
          把<span className="text-primary-ink">成长</span>留给你。
        </span>
      </p>
      <p className="mt-6 max-w-[34em] text-17 leading-7 text-muted-foreground">
        登录后继续你的学习路径。每一次练习、点评与项目交付，都会成为可追踪的能力证据。
      </p>

      <div
        className="relative mx-auto mt-10 aspect-square w-full max-w-[420px]"
        role="img"
        aria-label="六项可迁移能力：意图表达、任务分解、上下文管理、质量判断、迭代调优、行为模式"
      >
        {/* 圆环与节点整圈缓慢旋转（120s 一圈），节点再反向自转，文字始终保持直立；中心卡不动。 */}
        <div className="animate-orbit-slow absolute inset-0">
          <div className="absolute inset-[12%] rounded-full border border-dashed border-border" />
          <div className="absolute inset-[24%] rounded-full border border-rule" />
          <div className="absolute inset-[36%] rounded-full border border-dashed border-border" />
        </div>

        <div className="animate-orbit-slow pointer-events-none absolute inset-0">
          {ORBIT_NODES.map((node) => {
            const radians = (node.angle * Math.PI) / 180;
            const left = 50 + Math.cos(radians) * 36;
            const top = 50 + Math.sin(radians) * 36;
            const Icon = node.icon;
            return (
              <div
                key={node.name}
                className="absolute size-0"
                style={{ left: `${left}%`, top: `${top}%` }}
              >
                <div className="animate-orbit-counter size-0">
                  <div className="absolute top-0 left-0 size-14 -translate-x-1/2 -translate-y-1/2">
                    <span className="flex size-14 items-center justify-center rounded-full border border-border bg-card text-primary-ink shadow-[0_8px_20px_-16px_rgba(32,60,40,0.45)]">
                      <Icon className="size-6" aria-hidden />
                    </span>
                    {/* 外层节点自身已经按 -50% 居中，标签再相对这个 56px 盒子
                        从 100% 往下 6px 就是图标下沿外的间距，不会横向偏到圆心。 */}
                    <span className="absolute top-[calc(100%+6px)] left-1/2 -translate-x-1/2 text-15 font-medium whitespace-nowrap text-muted-foreground">
                      {node.name}
                    </span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>

        <div className="absolute top-1/2 left-1/2 flex size-36 -translate-x-1/2 -translate-y-1/2 flex-col items-center justify-center rounded-full border border-border bg-card px-4 text-center shadow-[0_12px_30px_-22px_rgba(32,60,40,0.5)]">
          <Target className="size-6 text-primary-ink" aria-hidden />
          <p className="mt-2 text-lg font-semibold text-foreground">当前目标</p>
          <p className="mt-1 text-sm text-muted-foreground">登录后继续学习</p>
        </div>
      </div>

      <p className="mt-8 text-sm text-muted-foreground">
        12 个模块 · 7 步掌握式学习 · 每一次努力都有证据
      </p>
    </section>
  );
}
