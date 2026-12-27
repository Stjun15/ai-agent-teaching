/**
 * 编排层：校验循环
 *
 * 设计依据 `agent-prompts-lib.md`「三、编排层提示词 → validation-loop.md」：
 *   1. 调用点评 Agent
 *   2. Zod 校验输出格式
 *   3. 格式错误 → 附带错误重试（最多 2 次）
 *   4. 格式正确 → 判断 is_correct
 *   5. 通过 → 返回 success
 *   6. 不通过 → 给反馈，等待修改
 *   7. 3 次未通过 → 降难度
 *
 * 第 2、3 步 `runAgent` 已经承担（见 `runtime.ts`），本文件负责第 1、4~7 步。
 *
 * 关于「通过条件」实现到哪一层（2026-12-15 再收紧）
 * --------------------------------------------------
 * 此前通过条件按 task_type 分四档（prompt/tool/code/qa），代码里硬编码
 * "code 类无条件通过"。2026-10-21 为 11 个教学模块各写了一份专属 Skill，
 * 每个 Skill 自带通过条件（skill_condition_check），代码层只守共性三条 +
 * 尊重模型在 skill_condition_check 中的判定。
 *
 * 问题在于「模型说 met=true 就过」把最终裁定权交回给了模型自己。2026-12-15
 * 起改为：代码用 dimensions 的 score×weight 重算加权分（与自报 total_score
 * 对账）、单维度 60 分底线、严重错误与 is_correct 组成硬规则；模型的
 * skill_condition_check 只保留否决权，不能再放行代码规则不满足的答案。
 */

import { readPageSync } from "@/wiki";
import { selectSections } from "@/lib/teaching-script";
import { lowerDifficultyInstruction, reviewerFallback } from "../fallback";
import { runAgent } from "../runtime";
import { moduleRubricSupplement } from "../skills/module-rubric";
import type { ReviewerOutput } from "../outputs";
import type { SkillId } from "../types";
import type { DashScopeEnv } from "../dashscope";
import type { TraceContext } from "../trace";

/** 通过线。三个校验 Skill 的通过条件一致。 */
export const PASS_SCORE = 75;

/**
 * 单维度最低分。任一维度低于此分即视为存在「严重短板」，整体不通过。
 * 把「关键维度必须过线」这类规则从模型措辞里收回到代码可复核的硬线。
 */
export const DIMENSION_FLOOR = 60;

/**
 * 模型自报 total_score 与「维度分×权重」加权和的允许误差。
 * 超过误差说明总分不可复核（模型自相矛盾），按不通过处理。
 */
export const TOTAL_SCORE_TOLERANCE = 2;

/** 模块 ID → 校验 Skill。每个教学模块有自己专属的点评方式。 */
export const VALIDATION_SKILLS: Record<string, SkillId> = {
  "ts-basics": "validate-ts-basics",
  "vibe-coding": "validate-vibe-coding",
  "llm-api": "validate-llm-api",
  "system-prompt": "validate-system-prompt",
  "tool-calling": "validate-tool-calling",
  "agent-loop": "validate-agent-loop",
  rag: "validate-rag",
  "llm-wiki": "validate-llm-wiki",
  "multi-agent": "validate-multi-agent",
  mcp: "validate-mcp",
  "ai-safety": "validate-ai-safety",
  // platform-replica 保留通用 code skill + supplement 兜底，不建专属 skill
  "platform-replica": "validate-code",
};

/** 向后兼容别名：taskType → Skill（platform-replica 的旧路由仍依赖此映射）。 */
export const VALIDATION_SKILLS_BY_TYPE: Record<string, SkillId> = {
  prompt: "validate-prompt",
  tool: "validate-tool",
  code: "validate-code",
  qa: "validate-qa",
};

/** 可被点评 Agent 校验的四种任务。取值与 `ValidationResult.taskType` 一致。 */
export type ValidationTaskType = "prompt" | "tool" | "code" | "qa";

export interface ValidationLoopInput {
  taskType: ValidationTaskType;
  /** 学生这次提交的内容。 */
  studentAnswer: string;
  moduleId: string;
  conceptId?: string;
  /**
   * 这次提交对应的题目原文（题面）。给了它，点评 Agent 才能对着
   * 「题面要求了什么」评分；不给（自主提交的作业没有题面），它只能按
   * 模块通用 rubric 评 —— 实测会把「答自己组织语言」误判成跑题。
   */
  questionText?: string;
  /**
   * 示范内容（code / tool 类任务的参考答案）。
   *
   * 来自概念页"示范代码"节 —— 观察步展示过的 demo。
   * 给了它，reviewer 评分时就有东西可对照：不是用"我猜的对不对"来评，
   * 而是用"demo 长这样，学生的和它比差在哪"来评。
   *
   * code / tool 类传此字段，qa 类不传（逐字比对会破坏"用自己的话"的教学目标）。
   * 空串视为未提供。
   */
  demoContent?: string;
  /** 学生上一次提交的内容。给了才能生成 `progress_note` 的对比。 */
  previousAnswer?: string;
  /**
   * 强制指定 Skill（覆盖 moduleId → Skill 路由）。
   *
   * 变式练习评分时使用：练习的题目是出题 Agent 动态生成的，
   * 与模块专属的动手题不是同一道题，不能走模块专属 Skill。
   * 设置此字段后，runValidationLoop 直接用它，不再查 VALIDATION_SKILLS 映射表。
   */
  forceSkill?: SkillId;
  /** 该生在这道题上的尝试次数（1 起）。>= 3 时触发降难度指令。 */
  attemptNumber?: number;
  maxRetries?: number;
  env?: DashScopeEnv;
  plan?: unknown;
  signal?: AbortSignal;
  /** Trace 上下文。由 HTTP 路由层构造，编排层只透传；见 question-loop.ts 同名参数。 */
  trace?: TraceContext;
}

export interface ValidationLoopResult {
  /** 是否通过：分数达标 + is_correct + 无严重错误。 */
  success: boolean;
  review: ReviewerOutput;
  /** 编排层的下一步动作。 */
  nextAction: "pass" | "retry" | "lower_difficulty";
  /** runAgent 的实际尝试次数。 */
  attempts: number;
  /** 是否用了兜底输出。**用了兜底时必须跳过掌握度更新**。 */
  usedFallback: boolean;
  tokens: { input: number; output: number };
  durationMs: number;
}

/** 对一份点评做代码侧可复核的分数审计。 */
export interface ScoreAudit {
  /** 按 dimensions 的 score×weight 加权平均重算的分数（0–100，保留 1 位小数） */
  weightedScore: number;
  /** 模型自报 total_score 与加权和是否一致（容差 TOTAL_SCORE_TOLERANCE） */
  consistent: boolean;
  /** 低于 DIMENSION_FLOOR 的维度名 */
  belowFloor: string[];
}

/**
 * 从维度明细重算总分并找出短板维度。
 *
 * 权重之和已在 Zod schema 里约束约等于 1；这里再除以实际权重和，
 * 保证模型给出残缺权重时也能得到可比的 0–100 分。
 */
export function auditReviewScores(
  review: Pick<ReviewerOutput, "dimensions" | "total_score">,
): ScoreAudit {
  const totalWeight = review.dimensions.reduce((acc, d) => acc + d.weight, 0);
  const raw =
    totalWeight > 0
      ? review.dimensions.reduce((acc, d) => acc + d.score * d.weight, 0) /
        totalWeight
      : 0;
  const weightedScore = Math.round(raw * 10) / 10;
  return {
    weightedScore,
    consistent:
      Math.abs(weightedScore - review.total_score) <= TOTAL_SCORE_TOLERANCE,
    belowFloor: review.dimensions
      .filter((d) => d.score < DIMENSION_FLOOR)
      .map((d) => d.name),
  };
}

/**
 * 判断一份点评结果是否通过（2026-12-15 起判定权收回代码）。
 *
 * 单独导出为纯函数：通过条件是**规则**，不是过程，必须能脱离模型直接断言。
 *
 * 代码侧硬规则（全部满足才可能通过）：
 * 1. 用 dimensions 的 score×weight 重算加权分 >= 75，且与模型自报 total_score 一致；
 * 2. is_correct === true；
 * 3. issues 中没有「严重错误」；
 * 4. 没有任何维度低于 DIMENSION_FLOOR（60 分）。
 *
 * 模型的 skill_condition_check 只保留**否决权**：显式 met=false 直接不通过；
 * met=true 或缺失都不能覆盖上面任何一条代码规则（不再「模型说 met 就过」）。
 * 它仍承担代码无法结构化的 Skill 个性条件（如「三篇文档是否全覆盖」）的说明。
 */
export function isPassing(review: ReviewerOutput): boolean {
  const hasSevereIssue = review.issues.some((i) => i.type === "严重错误");
  const audit = auditReviewScores(review);
  const commonPassed =
    audit.consistent &&
    audit.weightedScore >= PASS_SCORE &&
    review.is_correct &&
    !hasSevereIssue &&
    audit.belowFloor.length === 0;

  if (!commonPassed) return false;

  const check = review.skill_condition_check;
  if (check && !check.met) return false;

  return true;
}

/**
 * 跑一次校验。
 *
 * 注意 `success` 与 `nextAction` 的区别：`success` 是**这次是否通过**，
 * `nextAction` 是**接下来做什么**。两者在「兜底」时不同步 ——
 * 兜底一定不通过（不能拿编的分数当通过），但动作是 retry 而不是 lower_difficulty，
 * 因为学生还没真正失败，是系统没评出来。
 */
export async function runValidationLoop(
  input: ValidationLoopInput,
): Promise<ValidationLoopResult> {
  const {
    taskType,
    studentAnswer,
    moduleId,
    conceptId,
    questionText,
    demoContent,
    previousAnswer,
    forceSkill,
    attemptNumber = 1,
    maxRetries,
    env,
    plan,
    signal,
    trace,
  } = input;

  const lower = lowerDifficultyInstruction(attemptNumber);
  const rubricSupplement = moduleRubricSupplement(moduleId);

  let moduleContext = "";
  try {
    const page = readPageSync(`concepts/${moduleId}.md`);
    const sections = selectSections(page.body, [
      "definition",
      "keyPoints",
      "misconceptions",
    ]);
    moduleContext = sections.join("\n\n");
  } catch {
    // 概念页缺失时静默降级。
  }

  let rubricContext = "";
  try {
    const rubricPage = readPageSync(`validation/${moduleId}-rubric.md`);
    rubricContext = rubricPage.body;
  } catch {
    try {
      const rubricPage = readPageSync(`validation/${taskType}-rubric.md`);
      rubricContext = rubricPage.body;
    } catch {
      // rubric 文件缺失时静默降级。
    }
  }

  // forceSkill 优先：变式练习评分需要走通用评分 Skill，不能走模块专属 Skill。
  // 其次是模块专属 Skill；未注册的 moduleId 回退 taskType 路由。
  const skill: SkillId =
    forceSkill ??
    VALIDATION_SKILLS[moduleId] ??
    VALIDATION_SKILLS_BY_TYPE[taskType] ??
    "validate-code";

  const result = await runAgent({
    agent: "reviewer",
    skill,
    ...(rubricSupplement === undefined
      ? {}
      : { skillSupplement: rubricSupplement }),
    input: {
      task_type: taskType,
      student_answer: studentAnswer,
      module_id: moduleId,
      module_context: moduleContext,
      rubric_context: rubricContext,
      ...(conceptId ? { concept_id: conceptId } : {}),
      ...(questionText ? { question_text: questionText } : {}),
      ...(demoContent ? { demo_content: demoContent } : {}),
      ...(previousAnswer ? { previous_answer: previousAnswer } : {}),
      attempt_number: attemptNumber,
      ...(lower ? { teaching_strategy: lower } : {}),
    },
    ...(maxRetries === undefined ? {} : { maxRetries }),
    fallback: () => reviewerFallback("模型输出未通过校验"),
    // 点评只产出 JSON，思考 token 不展示给任何人，却直接变成学生的等待时间。
    // Trace 实测（2026-12-02）：JSON 约 1.7k 字符，输出 4.5k token → 29s；
    // 历史最长一条 11.5k token → 126s。关掉思考是这条链路最大的一笔延迟开销。
    thinkingLevel: "off",
    env,
    plan,
    signal,
    trace,
  });

  // 兜底路径下 data 一定存在（fallback 提供了）；非兜底失败时不应发生，
  // 但类型上 data 仍可选，这里显式兜住，避免把 undefined 传给下游。
  const review = result.data ?? reviewerFallback(result.error ?? "未知原因");

  if (result.usedFallback) {
    return {
      success: false,
      review,
      nextAction: "retry",
      attempts: result.attempts,
      usedFallback: true,
      tokens: result.tokens,
      durationMs: result.durationMs,
    };
  }

  const success = isPassing(review);
  const nextAction = success
    ? "pass"
    : attemptNumber >= 3
      ? "lower_difficulty"
      : "retry";

  return {
    success,
    review,
    nextAction,
    attempts: result.attempts,
    usedFallback: false,
    tokens: result.tokens,
    durationMs: result.durationMs,
  };
}
