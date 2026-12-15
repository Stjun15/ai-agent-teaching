import { describe, expect, it } from "vitest";

import {
  dotNormalized,
  HYBRID_CANDIDATES,
  normalizeVector,
  RRF_K,
  rankChunksByVector,
  fuseRrf,
} from "@/lib/agent/rag-hybrid";

describe("RRF 融合", () => {
  it("两路都命中的文档排在只单路命中的前面", () => {
    const fused = fuseRrf(["page-a", "page-c"], ["page-b", "page-a"]);

    expect(fused[0]).toBe("page-a");
    expect(new Set(fused)).toEqual(new Set(["page-a", "page-b", "page-c"]));
    // 单路命中时，排名更靠前的 page-b 优于 page-c
    expect(fused.indexOf("page-b")).toBeLessThan(fused.indexOf("page-c"));
  });

  it("只用排名不用分数：两路各命中一条时第二路会因排名先出", () => {
    // 两篇都是 1/(K+2) 与 1/(K+1)，分数不同，不会并列
    expect(fuseRrf(["top"], ["second"])).toEqual(["second", "top"]);
    expect(1 / (RRF_K + 1)).toBeGreaterThan(1 / (RRF_K + 2));
  });

  it("两路完全重合时保持原排名顺序", () => {
    expect(fuseRrf(["a", "b", "c"], ["a", "b", "c"])).toEqual(["a", "b", "c"]);
  });

  it("两路都为空时返回空数组", () => {
    expect(fuseRrf([], [])).toEqual([]);
  });

  it("分数相同时按路径字典序稳定输出", () => {
    expect(fuseRrf(["page-z"], ["page-a"])).toEqual(["page-a", "page-z"]);
  });

  it("常量与融合语义一致：K=60、每路多取候选", () => {
    expect(RRF_K).toBe(60);
    expect(HYBRID_CANDIDATES).toBeGreaterThan(1);
  });
});

describe("向量缓存与归一化检索", () => {
  it("normalizeVector 单位化且零向量返回零向量", () => {
    const unit = normalizeVector(new Float32Array([3, 4]));
    expect(unit[0]).toBeCloseTo(0.6, 6);
    expect(unit[1]).toBeCloseTo(0.8, 6);
    expect([...normalizeVector(new Float32Array([0, 0]))]).toEqual([0, 0]);
  });

  it("dotNormalized 对单位向量等于余弦，维度不一致按 0", () => {
    expect(
      dotNormalized(new Float32Array([1, 0]), new Float32Array([1, 0])),
    ).toBeCloseTo(1, 6);
    expect(
      dotNormalized(new Float32Array([1, 0]), new Float32Array([0, 1])),
    ).toBeCloseTo(0, 6);
    expect(
      dotNormalized(new Float32Array([1, 0]), new Float32Array([1, 0, 0])),
    ).toBe(0);
  });

  it("rankChunksByVector 每页取最好块并按相似度降序截断", () => {
    const chunks = [
      {
        pagePath: "a.md",
        content: "a-low",
        vector: normalizeVector(new Float32Array([0.8, 0.6])),
      },
      {
        pagePath: "a.md",
        content: "a-high",
        vector: normalizeVector(new Float32Array([0.95, 0.05])),
      },
      {
        pagePath: "b.md",
        content: "b",
        vector: normalizeVector(new Float32Array([0.5, 0.5])),
      },
    ];
    const ranked = rankChunksByVector(
      normalizeVector(new Float32Array([1, 0])),
      chunks,
      1,
    );
    expect(ranked).toHaveLength(1);
    expect(ranked[0].path).toBe("a.md");
    expect(ranked[0].snippet).toBe("a-high");
  });
});
