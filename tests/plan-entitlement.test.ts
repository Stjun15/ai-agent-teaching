import { describe, expect, it } from "vitest";

import {
  FEATURE_ROWS,
  canKeepPlan,
  entitlementsFor,
  highestActivatedPlan,
  normalizeActivatedPlan,
} from "@/lib/plans";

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

  it("模型档位不是账号付费差异，避免定价页自相矛盾", () => {
    const row = FEATURE_ROWS.find((item) => item.name === "模型档位");
    expect(new Set(row?.cells).size).toBe(1);
    expect(row?.cells[0]).toBe("按部署配置");
    expect(row?.difference).toContain("三档共用同一套模型配置");
  });
});

describe("每讲 AI 追问额度", () => {
  it("只有个人档每讲限 5 次，付费档不限次", () => {
    expect(entitlementsFor("personal").moduleFollowUpLimit).toBe(5);
    expect(entitlementsFor("institution").moduleFollowUpLimit).toBeNull();
    expect(entitlementsFor("enterprise").moduleFollowUpLimit).toBeNull();
  });

  it("定价页功能对比写明免费 5 次、付费不限次", () => {
    const row = FEATURE_ROWS.find((item) => item.name === "每讲 AI 追问");
    expect(row?.cells).toEqual(["5 次 / 讲", "不限次", "不限次"]);
    expect(row?.note).toContain("最多 5 次");
  });
});
