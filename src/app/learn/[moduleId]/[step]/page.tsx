import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";

import { ModuleWorkspace } from "@/components/learn/module-workspace";
import { RefreshOnMount } from "@/components/learn/refresh-on-mount";
import { isStepType, LEARNING_STEPS } from "@/lib/learning-steps";
import { findModule, loadModules } from "@/lib/modules";
import { readDemoCode } from "@/lib/teaching-script";

interface ModuleStepPageProps {
  params: Promise<{ moduleId: string; step: string }>;
}

/**
 * 模块子步骤页（`/learn/[moduleId]/[step]`）。
 *
 * 与 `/learn/[moduleId]` 渲染同一个工作区，区别只在于左栏高亮哪一步。
 * 抽成两条路由而不是「一条路由 + 前端切状态」，是因为步骤要能被直接分享与
 * 收藏 —— 学生问「我卡在第三步」时，链接能直接指向那一步。
 *
 * 非法的 step 一律 404，不做「静默回退到第一步」：URL 写错却看起来正常，
 * 会让人以为自己的操作生效了。step 取值的权威是 `data-models.md` 的 `StepType`
 * （7 个取值），`LEARNING_STEPS` 是它的界面映射，并在编译期与之双向钉死。
 *
 * **platform-replica 例外**：不是学概念，是做项目，没有七步教学法。
 * 访问 `/learn/platform-replica/xxx` 一律重定向到专属页。
 *
 * 为什么必须 `dynamicParams = false`
 * --------------------------------
 * 同级有 `loading.tsx`：有它在场时 Next 会先把骨架流式发出去（响应头 200
 * 已经定死），`page.tsx` 里的 `notFound()` 只能等客户端把内容替换掉 ——
 * 于是 `/learn/llm-api/not-a-step` 实测返回 **HTTP 200**，与上面「非法的
 * step 一律 404」直接矛盾。`dynamicParams = false` 把判定提前到路由匹配
 * 阶段：不在 `generateStaticParams` 里的组合直接 404，压根不进渲染。
 *
 * 这也是 `platform-replica` 必须**留在**静态参数里的原因：它原本被
 * `.filter()` 排除在外，靠 `dynamicParams` 默认值走到页面里再 `redirect()`；
 * 一旦关掉 `dynamicParams`，`/learn/platform-replica/observe` 就会从
 * 「重定向到专属页」变成 404，行为悄悄变味。
 */

export const dynamicParams = false;

export async function generateStaticParams() {
  const modules = await loadModules();
  return modules.flatMap((teachingModule) =>
    LEARNING_STEPS.map((step) => ({
      moduleId: teachingModule.id,
      step: step.id,
    })),
  );
}

export async function generateMetadata({
  params,
}: ModuleStepPageProps): Promise<Metadata> {
  const { moduleId, step } = await params;
  const teachingModule = await findModule(moduleId);
  const matched = LEARNING_STEPS.find((item) => item.id === step);
  if (!teachingModule || !matched) return { title: "模块不存在" };
  return {
    title: `${teachingModule.name} · ${matched.label}`,
    description: matched.detail,
  };
}

export default async function ModuleStepPage({ params }: ModuleStepPageProps) {
  const { moduleId, step } = await params;
  const [teachingModule, allModules] = await Promise.all([
    findModule(moduleId),
    loadModules(),
  ]);

  if (!teachingModule || !isStepType(step)) notFound();

  if (moduleId === "platform-replica") {
    redirect("/learn/platform-replica");
  }

  const demoCode = step === "observe" ? readDemoCode(moduleId) : "";

  return (
    <>
      <RefreshOnMount moduleId={moduleId} />
      <ModuleWorkspace
        teachingModule={teachingModule}
        allModules={allModules}
        currentStepId={step}
        demoCode={demoCode}
      />
    </>
  );
}
