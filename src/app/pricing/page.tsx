import type { Metadata } from "next";
import Link from "next/link";

import { CostSection } from "@/components/pricing/cost-section";
import { PlanSwitcher } from "@/components/pricing/plan-switcher";
import { Badge } from "@/components/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { FEATURE_ROWS, PLANS } from "@/lib/plans";

export const metadata: Metadata = {
  title: "定价",
  description: "三种合作方式的计费口径与交付形态。",
};

/**
 * 定价页。
 *
 * 三档的价格是**建议价**，按「成本加成」测算，不是已实现收入、也不是标价：
 *   成本底数（2026-12-15 实测，详见下方「真实成本」段）：
 *     - 12 讲开场讲稿缓存：一次性 ≈ ¥0.62（忙时）/ ¥0.31（闲时），全员复用；
 *     - 每人个性化交互（追问/点评）：按实测追问 in2598/out982 ≈ ¥0.013/次，
 *       一人一期按 12 讲 × 2 次估 ≈ ¥0.31；
 *     - 每人模型边际成本合计约 ¥0.33（按 30 人班摊缓存）。
 *   服务器（1C1G ECS）、存储、人力是真实成本但无公开账单，不在此编数字；
 *   加成覆盖的是内容制作、平台运营与持续维护，具体比例属商业判断，
 *   因此价格统一标注「建议价」，可随合作范围商议。
 *
 * 在线支付、多租户、班级管理尚未实现，页内明确标注「规划中」；
 * 付费档的开通已落地为「运营方发一次性激活码 → 学员在页面兑换」，不冒充已实现收款。
 * 交付形态按真实能力写：一期班一台实例、单机即可交付。
 */
export default function PricingPage() {
  return (
    <main className="flex w-full flex-1 flex-col bg-background">
      <PageContainer size="reading" className="py-12 sm:py-16">
        <PageHeader
          eyebrow="Pricing · 定价"
          title="三种合作方式"
          description="这套教学既可以个人自学，也可以按班、按项目交付。下面的金额是按成本加成测算的建议价，不是已实现的收入，最终按合作范围商议。"
        />

        <section aria-label="合作方式" className="mt-10">
          <div className="grid gap-5 lg:grid-cols-3">
            {PLANS.map((plan) => (
              <Card key={plan.title} className="h-full">
                <CardHeader>
                  <CardTitle>{plan.title}</CardTitle>
                  <CardDescription>{plan.detail}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-end gap-3">
                  <p className="text-sm text-muted-foreground">计费方式</p>
                  <p className="text-2xl font-semibold text-primary-ink">
                    {plan.price}
                  </p>
                  <p className="text-xs text-muted-foreground">{plan.unit}</p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        {/*
          功能对比三行来自 `lib/plans.ts` 的 FEATURE_ROWS 单一真源：
            - 模型档位：DASHSCOPE_TEXT_MODEL / DASHSCOPE_VISION_MODEL 可被环境变量覆盖，
              即「部署时可选高 / 低级模型」已实现；但这是部署配置，不是学员自助切换。
            - 图片上传：composer.tsx 接 vision-review.ts、forum 的 image-picker 上传，
              已实现（PNG/JPG/WebP/GIF、单张 ≤2MB）。
            - 学习报告解锁：016 迁移给 students 加了 plan 列，/api/report 按档位
              下发 entitlements，机构 / 企业档额外解锁能力画像视图——已实现。
        */}
        <section aria-label="功能对比" className="mt-12">
          <h2 className="text-lg font-semibold">按功能区分</h2>
          <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
            三档共用同一套教学引擎，差别在交付形态与可配置项。
            下表按当前代码的真实能力标注，「规划中」不代表已实现。
          </p>

          <div className="mt-4 overflow-x-auto rounded-xl border border-rule bg-card">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b bg-muted/50">
                  <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                    功能
                  </th>
                  <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                    个人训练营
                  </th>
                  <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                    机构合作班
                  </th>
                  <th className="px-4 py-2.5 text-left font-medium text-muted-foreground">
                    企业内训 / 能力评估
                  </th>
                </tr>
              </thead>
              <tbody>
                {FEATURE_ROWS.map((row) => (
                  <tr
                    key={row.name}
                    className="border-b align-top last:border-0"
                  >
                    <td className="px-4 py-3 font-medium">
                      {row.name}
                      <span className="mt-1 block text-xs leading-relaxed font-normal text-muted-foreground">
                        {row.note}
                      </span>
                    </td>
                    {row.cells.map((cell, index) => (
                      <td key={index} className="px-4 py-3">
                        <Badge
                          variant={row.done ? "secondary" : "muted"}
                          className="whitespace-nowrap"
                        >
                          {cell}
                        </Badge>
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            「模型档位」由部署方在环境变量里配置文本 / 视觉模型， 当前默认
            deepseek-v4.1-flash，不随账号档位变化。账号档位真实影响的是报告解锁范围：
            个人档看自己的成长数据，机构 / 企业档额外看到六维能力画像。
            开通方式也已落地：个人档免费；机构 / 企业档凭一次性激活码开通，
            付款后由运营方发码，在线支付本身仍在规划中。
          </p>
          <PlanSwitcher />
        </section>

        <CostSection />

        <section
          aria-label="说明"
          className="mt-10 flex flex-col gap-4 rounded-xl border border-rule bg-card p-6"
        >
          <h2 className="text-lg font-semibold">关于价格与交付</h2>
          <p className="text-sm leading-relaxed text-muted-foreground">
            上面的金额是按成本加成测算的
            <span className="font-medium text-foreground">建议价</span>
            ：模型边际成本有实测支撑，内容制作与平台运营的投入按行业惯例加成，
            不宣称已实现收入，最终按合作范围商议。交付形态是一期班一台实例，
            单机部署即可运行，当前不需要多租户。
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="secondary">已实现</Badge>
            <span className="text-sm text-muted-foreground">
              一次性激活码：付款后由运营方发码，学员在上方输入即可开通对应档位。
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="muted">规划中</Badge>
            <span className="text-sm text-muted-foreground">
              在线支付、班级管理与多租户隔离尚未实现；当前不宣称已实现收款。
            </span>
          </div>
          <p className="text-sm leading-relaxed text-muted-foreground">
            想先看教学本身？用演示账号到
            <Link
              href="/learn"
              className="mx-1 text-primary-ink underline-offset-4 hover:underline"
            >
              学习中心
            </Link>
            试学，再决定是否合作。
          </p>
        </section>
      </PageContainer>
    </main>
  );
}
