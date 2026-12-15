import { describe, expect, it } from "vitest";

import { isVisibleCitationSource } from "@/lib/agent/citations";

/**
 * 引用可见性守卫。
 *
 * 评分标准（`validation/`）与测验原文（`assessments/`）不该出现在对话引用面板：
 * 展示它们等于把「按什么维度打分、这次考什么」一并透露给学生。这里钉住过滤
 * 规则，防止后续有人为了「多给点引用」把排除项删掉。
 */
describe("引用来源可见性", () => {
  it("普通概念页 / 项目页可见", () => {
    expect(isVisibleCitationSource("concepts/llm-api.md")).toBe(true);
    expect(isVisibleCitationSource("projects/platform-replica.md")).toBe(true);
    expect(isVisibleCitationSource("patterns/agent-loop.md")).toBe(true);
  });

  it("评分标准与测验页不可见", () => {
    expect(isVisibleCitationSource("validation/code-rubric.md")).toBe(false);
    expect(isVisibleCitationSource("assessments/agent-loop.md")).toBe(false);
  });

  it("容忍前导斜杠与 Windows 反斜杠", () => {
    expect(isVisibleCitationSource("/validation/code-rubric.md")).toBe(false);
    expect(isVisibleCitationSource("validation\\code-rubric.md")).toBe(false);
    expect(isVisibleCitationSource("assessments\\mcp.md")).toBe(false);
  });

  it("只按目录前缀过滤，不误伤文件名里恰好含这些词的页", () => {
    expect(isVisibleCitationSource("concepts/validation-in-practice.md")).toBe(
      true,
    );
    expect(isVisibleCitationSource("concepts/assessments-overview.md")).toBe(
      true,
    );
  });
});
