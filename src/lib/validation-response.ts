import type { ValidationResult } from "@/lib/db";

/**
 * `/api/agent/validate` 的响应（route.ts 手写 JSON，形状以此为准）。
 *
 * 单独放在这里，是因为现在有两个消费方：
 * - 课程页的「提交点评」（`validate-submit.tsx`）；
 * - 悬浮球的验收 Agent。
 * 两边对 snake_case 的归一化必须一致，否则同一份点评会显示成两种结论。
 */
export interface ValidateResponse {
  totalScore: number;
  level: ValidationResult["level"];
  isCorrect: boolean;
  dimensions: ValidationResult["dimensions"];
  /** 通过（>= 75）时附带的「会丢分的反面写法」；其余情况为 null。 */
  counterExample?: CounterExample | null;
  /** ⚠️ 路由原样透传点评输出，字段是 snake_case（related_dimension 等）。 */
  issues: Array<{
    type: ValidationResult["issues"][number]["type"];
    detail: string;
    deduction: number;
    related_dimension: string;
    related_anti_pattern: string | null;
  }>;
  /**
   * 不是 `string[]`：点评 Agent 的建议是对象（priority/action/example），
   * validate 路由原样透传。展示前统一归一化成一行文本。
   */
  suggestions: Array<
    string | { priority: "高" | "中" | "低"; action: string; example: string }
  >;
  nextAction: "pass" | "retry" | "lower_difficulty";
  success: boolean;
  usedFallback: boolean;
}

/** 通过点评附带的反面示范（已归一化为 camelCase）。 */
export interface CounterExample {
  /** 刻意写坏的同类答案。 */
  answer: string;
  /** 对照 rubric 扣分规则的解释：会丢在哪、扣多少、大概多少分。 */
  whyLowScore: string;
  relatedDimensions: string[];
}

/** 建议对象 → 一行可读文本：`【高】做法（例：…）`。 */
export function normalizeSuggestion(
  item: ValidateResponse["suggestions"][number],
): string {
  if (typeof item === "string") return item;
  const parts = [item.action];
  if (item.example !== "") parts.push(`例：${item.example}`);
  return `【${item.priority}】${parts.join(" —— ")}`;
}

/** 问题对象 snake_case → 库行形状（展示层只认一种口径）。 */
export function normalizeIssue(
  item: ValidateResponse["issues"][number],
): ValidationResult["issues"][number] {
  return {
    type: item.type,
    detail: item.detail,
    deduction: item.deduction,
    relatedDimension: item.related_dimension,
    relatedAntiPattern: item.related_anti_pattern,
  };
}
