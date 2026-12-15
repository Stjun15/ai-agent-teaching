import { describe, expect, it } from "vitest";

import type { ReviewerOutput } from "@/lib/agent/outputs";
import {
  auditReviewScores,
  DIMENSION_FLOOR,
  isPassing,
  PASS_SCORE,
  TOTAL_SCORE_TOLERANCE,
} from "@/lib/agent/orchestrator/validation-loop";

function review(overrides: Partial<ReviewerOutput> = {}): ReviewerOutput {
  return {
    total_score: 80,
    level: "良好",
    is_correct: true,
    dimensions: [
      { name: "维度A", score: 80, weight: 0.5, comment: "" },
      { name: "维度B", score: 80, weight: 0.5, comment: "" },
    ],
    issues: [],
    suggestions: [],
    next_action: "pass",
    ...overrides,
  };
}

describe("auditReviewScores", () => {
  it("按 score×weight 重算加权分并归一化权重", () => {
    const audit = auditReviewScores(
      review({
        total_score: 76,
        dimensions: [
          { name: "A", score: 90, weight: 0.6, comment: "" },
          { name: "B", score: 55, weight: 0.4, comment: "" },
        ],
      }),
    );
    expect(audit.weightedScore).toBeCloseTo(76, 1);
    expect(audit.consistent).toBe(true);
    expect(audit.belowFloor).toEqual(["B"]);
  });

  it("自报总分与维度加权分偏差超过容差判不一致", () => {
    const audit = auditReviewScores(
      review({
        total_score: 90,
        dimensions: [{ name: "A", score: 60, weight: 1, comment: "" }],
      }),
    );
    expect(audit.weightedScore).toBe(60);
    expect(audit.consistent).toBe(false);
  });

  it("容差边界内的偏差算一致", () => {
    const audit = auditReviewScores(
      review({
        total_score: 80 + TOTAL_SCORE_TOLERANCE,
        dimensions: [{ name: "A", score: 80, weight: 1, comment: "" }],
      }),
    );
    expect(audit.consistent).toBe(true);
  });
});

describe("isPassing：代码侧硬规则", () => {
  it("维度加权分达标、is_correct、无严重错误、无短板 → 通过", () => {
    expect(isPassing(review())).toBe(true);
  });

  it("模型自报 total_score 达标但维度加权分不达标 → 不通过", () => {
    expect(
      isPassing(
        review({
          total_score: 85,
          dimensions: [
            { name: "A", score: 60, weight: 0.5, comment: "" },
            { name: "B", score: 60, weight: 0.5, comment: "" },
          ],
        }),
      ),
    ).toBe(false);
  });

  it("加权分达标但存在低于底线的短板维度 → 不通过", () => {
    expect(
      isPassing(
        review({
          total_score: 77,
          dimensions: [
            { name: "A", score: 100, weight: 0.5, comment: "" },
            { name: "B", score: 54, weight: 0.5, comment: "" },
          ],
        }),
      ),
    ).toBe(false);
  });

  it("单维度恰好等于底线分不算短板", () => {
    const audit = auditReviewScores(
      review({
        total_score: 80,
        dimensions: [
          { name: "A", score: 100, weight: 0.5, comment: "" },
          { name: "B", score: DIMENSION_FLOOR, weight: 0.5, comment: "" },
        ],
      }),
    );
    expect(audit.belowFloor).toEqual([]);
    expect(audit.consistent).toBe(true);
  });

  it("有严重错误不通过", () => {
    expect(
      isPassing(
        review({
          issues: [
            {
              type: "严重错误",
              detail: "缺少必填参数",
              deduction: 20,
              related_dimension: "参数",
            },
          ],
        }),
      ),
    ).toBe(false);
  });

  it("is_correct=false 时分数再高也不通过", () => {
    expect(
      isPassing(
        review({
          is_correct: false,
          total_score: 100,
          dimensions: [{ name: "A", score: 100, weight: 1, comment: "" }],
        }),
      ),
    ).toBe(false);
  });

  it("模型 skill_condition_check.met=true 不能豁免代码硬规则", () => {
    expect(
      isPassing(
        review({
          total_score: 60,
          dimensions: [{ name: "A", score: 60, weight: 1, comment: "" }],
          skill_condition_check: { met: true, detail: "模型说满足" },
        }),
      ),
    ).toBe(false);
  });

  it("模型 skill_condition_check.met=false 仍可否决已满足硬规则的答案", () => {
    expect(
      isPassing(
        review({
          skill_condition_check: { met: false, detail: "三篇文档未全覆盖" },
        }),
      ),
    ).toBe(false);
  });

  it("缺少 skill_condition_check 时按代码硬规则判定", () => {
    expect(isPassing(review())).toBe(true);
  });

  it("通过线常量与需求一致", () => {
    expect(PASS_SCORE).toBe(75);
    expect(DIMENSION_FLOOR).toBe(60);
  });
});
