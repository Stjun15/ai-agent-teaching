import type { Metadata } from "next";
import { notFound } from "next/navigation";

import { ModuleWorkspace } from "@/components/learn/module-workspace";
import { PlatformReplicaWorkspace } from "@/components/learn/platform-replica-workspace";
import { FIRST_STEP_ID } from "@/lib/learning-steps";
import { findModule, loadModules } from "@/lib/modules";

interface ModulePageProps {
  params: Promise<{ moduleId: string }>;
}

/**
 * 模块学习页（默认停在第一步）。
 *
 * 只做三件事：取模块 → 取全量模块（用于把前置依赖显示成名称）→ 交给工作区渲染。
 * 布局与分栏职责在 `ModuleWorkspace`，与 `/learn/[moduleId]/[step]` 共用一份。
 *
 * **platform-replica 例外**：不是学概念，是做项目。有自己专属的
 * 「三板斧 + 一条龙骨」六阶段布局，不走通用七步教学法。
 *
 * 预渲染全部模块页：内容来自仓库里的 markdown，构建期就确定，
 * 没有理由让每次访问都去读一遍磁盘。
 *
 * 为什么必须 `dynamicParams = false`
 * --------------------------------
 * 同级有 `loading.tsx`：有它在场时 Next 会先把骨架流式发出去（响应头 200
 * 已经定死），`page.tsx` 里的 `notFound()` 只能等客户端把内容替换掉 ——
 * 于是 `/learn/not-a-module` 实测返回 **HTTP 200**，与「非法 moduleId 一律
 * 404」的意图不符。`dynamicParams = false` 把判定提前到路由匹配阶段：
 * 不在 `generateStaticParams` 里的 moduleId 直接 404，压根不进渲染。
 * 新增模块后需要重新构建 —— 模块本来就来自仓库里的 markdown，这与
 * 「预渲染全部模块页」的前提一致。
 */

export const dynamicParams = false;

export async function generateStaticParams() {
  const modules = await loadModules();
  return modules.map((teachingModule) => ({ moduleId: teachingModule.id }));
}

export async function generateMetadata({
  params,
}: ModulePageProps): Promise<Metadata> {
  const { moduleId } = await params;
  const teachingModule = await findModule(moduleId);
  if (!teachingModule) return { title: "模块不存在" };
  return { title: teachingModule.name, description: teachingModule.summary };
}

export default async function ModulePage({ params }: ModulePageProps) {
  const { moduleId } = await params;
  const [teachingModule, allModules] = await Promise.all([
    findModule(moduleId),
    loadModules(),
  ]);

  if (!teachingModule) notFound();

  if (moduleId === "platform-replica") {
    return (
      <PlatformReplicaWorkspace
        teachingModule={teachingModule}
        allModules={allModules}
      />
    );
  }

  return (
    <ModuleWorkspace
      teachingModule={teachingModule}
      allModules={allModules}
      currentStepId={FIRST_STEP_ID}
    />
  );
}
