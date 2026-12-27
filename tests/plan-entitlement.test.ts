import { describe, expect, it } from "vitest";

import { resolveTextModel } from "@/lib/agent/dashscope-config";
import {
  FEATURE_ROWS,
  PLANS,
  canKeepPlan,
  entitlementsFor,
  highestActivatedPlan,
  normalizeActivatedPlan,
} from "@/lib/plans";

describe("定价口径", () => {
  it("个人档免费，付费两档才用建议价", () => {
    const personal = PLANS.find((plan) => plan.id === "personal");
    expect(personal?.price).toBe("免费");
    expect(personal?.unit).toContain("无需激活码");
    for (const plan of PLANS.filter((item) => item.id !== "personal")) {
      expect(plan.unit).toContain("建议价");
    }
  });
});

describe("已开通档位（activatedPlan）规则", () => {
  it("只认机构 / 企业档，空值与脏值归一为 null", () => {
    expect(normalizeActivatedPlan("institution")).toBe("institution");
    expect(normalizeActivatedPlan("enterprise")).toBe("enterprise");
    expect(normalizeActivatedPlan("personal")).toBeNull();
    expect(normalizeActivatedPlan("super-vip")).toBeNull();
    expect(normalizeActivatedPlan(null)).toBeNull();
    expect(normalizeActivatedPlan(undefined)).toBeNull();
  });

  it("多次兑换保留最高已开通档位", () => {
    expect(highestActivatedPlan(null, "institution")).toBe("institution");
    expect(highestActivatedPlan("institution", "enterprise")).toBe(
      "enterprise",
    );
    expect(highestActivatedPlan("enterprise", "institution")).toBe(
      "enterprise",
    );
    expect(highestActivatedPlan(null, "bad")).toBeNull();
  });

  it("档位固定停留在最高已开通档位，不支持切回个人档", () => {
    expect(canKeepPlan("enterprise", "enterprise")).toBe(true);
    expect(canKeepPlan("institution", "institution")).toBe(true);
    expect(canKeepPlan("personal", "personal")).toBe(true);
    expect(canKeepPlan("personal", "institution")).toBe(false);
    expect(canKeepPlan("personal", "enterprise")).toBe(false);
    expect(canKeepPlan("institution", "enterprise")).toBe(false);
  });
});

describe("识图档位权益", () => {
  it("只有机构 / 企业档下发 supportsVision=true", () => {
    expect(entitlementsFor("personal").supportsVision).toBe(false);
    expect(entitlementsFor("institution").supportsVision).toBe(true);
    expect(entitlementsFor("enterprise").supportsVision).toBe(true);
    expect(entitlementsFor("bad").supportsVision).toBe(false);
  });

  it("定价页功能对比与个人档不支持识图一致", () => {
    const row = FEATURE_ROWS.find((item) => item.name === "上传图片点评");
    expect(row?.cells).toEqual(["不支持", "支持", "支持"]);
    expect(row?.note).toContain("个人档不支持识图");
  });

  it("付费档升级 Pro 模型，定价页与实际模型档位一致", () => {
    const row = FEATURE_ROWS.find((item) => item.name === "模型档位");
    expect(row?.cells).toEqual(["默认模型", "Pro 模型", "Pro 模型"]);
    expect(row?.difference).toContain("Pro 模型");
    expect(entitlementsFor("personal").modelTier).toBe("flash");
    expect(entitlementsFor("institution").modelTier).toBe("pro");
    expect(entitlementsFor("enterprise").modelTier).toBe("pro");
  });

  it("报告权益与定价页的企业档评估摘要口径一致", () => {
    const row = FEATURE_ROWS.find((item) => item.name === "学习报告解锁");
    expect(row?.cells).toEqual([
      "个人报告",
      "个人 + 能力画像",
      "个人 + 能力画像 + 评估摘要",
    ]);
    expect(row?.difference).toContain("企业档");
  });
});

describe("每讲 AI 追问额度", () => {
  it("只有个人档每讲限 5 次，付费档不限次", () => {
    expect(entitlementsFor("personal").moduleFollowUpLimit).toBe(5);
    expect(entitlementsFor("institution").moduleFollowUpLimit).toBeNull();
    expect(entitlementsFor("enterprise").moduleFollowUpLimit).toBeNull();
  });

  it("评估摘要只属于企业档", () => {
    expect(entitlementsFor("personal").advancedAssessment).toBe(false);
    expect(entitlementsFor("institution").advancedAssessment).toBe(false);
    expect(entitlementsFor("enterprise").advancedAssessment).toBe(true);
  });

  it("定价页功能对比写明免费 5 次、付费不限次", () => {
    const row = FEATURE_ROWS.find((item) => item.name === "每讲 AI 追问");
    expect(row?.cells).toEqual(["5 次 / 讲", "不限次", "不限次"]);
    expect(row?.note).toContain("最多 5 次");
  });
});

describe("模型档位解析", () => {
  it("个人档用 Flash，付费档用 Pro，且允许部署方环境变量覆盖", () => {
    expect(resolveTextModel("personal", {})).toBe("deepseek-v4.1-flash");
    expect(resolveTextModel("institution", {})).toBe("deepseek-v4-pro");
    expect(resolveTextModel("enterprise", {})).toBe("deepseek-v4-pro");
    expect(resolveTextModel("invalid", {})).toBe("deepseek-v4.1-flash");
    expect(
      resolveTextModel("personal", { DASHSCOPE_TEXT_MODEL: "custom-flash" }),
    ).toBe("custom-flash");
    expect(
      resolveTextModel("enterprise", {
        DASHSCOPE_PAID_TEXT_MODEL: "custom-pro",
      }),
    ).toBe("custom-pro");
  });
});
