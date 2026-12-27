import type { Metadata } from "next";

import { CostSection } from "@/components/pricing/cost-section";
import { FeatureComparison } from "@/components/pricing/feature-comparison";
import { PlanSwitcher } from "@/components/pricing/plan-switcher";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import { DipperBackdrop } from "@/components/ui/dipper-backdrop";
import { PageContainer } from "@/components/ui/page-container";
import { PageHeader } from "@/components/ui/page-header";
import { PLANS } from "@/lib/plans";

export const metadata: Metadata = {
  title: "定价",
  description: "三种合作方式的计费口径与交付形态。",
};

/**
 * 定价页。
 *
 * 个人档免费；机构 / 企业档的价格是**建议价**，按「成本加成」测算，
 * 不是已实现收入、也不是标价：
 *   成本底数（2026-12-15 实测）：
 *     - 12 讲开场讲稿缓存：一次性 ≈ ¥0.62（忙时）/ ¥0.31（闲时），全员复用；
 *     - 每人个性化交互（追问/点评）：按实测追问 in2598/out982 ≈ ¥0.013/次，
 *       一人一期按 12 讲 × 2 次估 ≈ ¥0.31；
 *     - 每人模型边际成本合计约 ¥0.33（按 30 人班摊缓存）。
 *   服务器（1C1G ECS）、存储、人力是真实成本但无公开账单，不在此编数字；
 *   加成覆盖的是内容制作、平台运营与持续维护，具体比例属商业判断，
 *   因此付费两档标注「建议价」，可随合作范围商议；个人档不收费。
 *
 * 在线支付、多租户、班级管理尚未实现，页内明确标注「规划中」；
 * 付费档的开通已落地为「运营方发一次性激活码 → 学员在页面兑换」，不冒充已实现收款。
 * 交付形态按真实能力写：一期班一台实例、单机即可交付。
 */
export default function PricingPage() {
  return (
    <main className="relative isolate flex w-full flex-1 flex-col bg-background">
      <DipperBackdrop />
      <PageContainer size="reading" className="py-12 sm:py-16">
        <PageHeader
          eyebrow="Pricing · 定价"
          title="三种合作方式"
          description="这套教学既可以个人自学，也可以按班、按项目交付。个人档免费；机构 / 企业档的金额是按成本加成测算的建议价，不是已实现的收入，最终按合作范围商议。"
        />

        <PlanSwitcher />

        <section id="plans" aria-label="合作方式" className="mt-10">
          <div className="grid gap-5 lg:grid-cols-3">
            {PLANS.map((plan) => (
              <Card key={plan.title} className="h-full">
                <CardHeader>
                  <CardTitle>{plan.title}</CardTitle>
                  <CardDescription>{plan.detail}</CardDescription>
                </CardHeader>
                <CardContent className="flex flex-1 flex-col justify-end gap-3">
                  <p className="text-15 text-muted-foreground">计费方式</p>
                  <p className="text-2xl font-semibold text-primary-ink">
                    {plan.price}
                  </p>
                  <p
                    data-plan-unit=""
                    className="text-15 text-muted-foreground"
                  >
                    {plan.unit}
                  </p>
                </CardContent>
              </Card>
            ))}
          </div>
        </section>

        <CostSection />

        {/*
          功能对比各行来自 `lib/plans.ts` 的 FEATURE_ROWS 单一真源：
            - 模型档位：个人档默认模型，机构 / 企业档 Pro 模型；
              由 `dashscope-config.ts` 的 resolveTextModel(plan) 按账号档位选中。
            - 图片上传：composer.tsx 接 vision-review.ts 视觉评审管线，
              仅机构 / 企业档开放（PNG/JPG/WebP、单张 ≤2MB）。
            - 学习报告解锁：016 迁移给 students 加了 plan 列，/api/report 按档位
              下发 entitlements，机构 / 企业档额外解锁能力画像视图——已实现。
        */}
        <section aria-label="功能对比" className="mt-12">
          <h2 className="text-lg font-semibold">按功能区分</h2>
          <p className="mt-2 text-15 leading-relaxed text-muted-foreground">
            三档共用同一套教学引擎，差别在模型档位、交付形态与可配置项。
            默认先看免费版和付费版的差异；点开任意一行看具体怎么用，
            「规划中」不代表已实现。
          </p>

          <FeatureComparison />
          <p className="mt-3 text-15 leading-relaxed text-muted-foreground">
            「模型档位」：个人档使用默认模型，机构 / 企业档升级 Pro 模型，
            开通后由服务端按账号档位自动切换，无需手动选择。账号档位还真实影响报告解锁范围：
            个人档看自己的成长数据，机构 / 企业档额外看到六维能力画像。
            开通方式也已落地：个人档免费；机构 / 企业档凭一次性激活码开通，
            付款后由运营方发码，一码一次。
          </p>
        </section>
      </PageContainer>
    </main>
  );
}
