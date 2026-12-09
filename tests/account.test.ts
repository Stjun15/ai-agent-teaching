import { describe, expect, it } from "vitest";

import { UpdateAccountSchema } from "@/schemas/account";

/** 最小合法头像：16×16 PNG 的 data URL 形态（只用前缀校验，不解码）。 */
const PNG_DATA_URL = "data:image/png;base64,iVBORw0KGgo=";

describe("UpdateAccountSchema", () => {
  it("接受只改昵称、不带头像", () => {
    const parsed = UpdateAccountSchema.safeParse({ nickname: "乔木" });
    expect(parsed.success).toBe(true);
    expect(parsed.data?.nickname).toBe("乔木");
    expect(parsed.data?.avatar).toBeUndefined();
  });

  it("去掉昵称首尾空白", () => {
    const parsed = UpdateAccountSchema.safeParse({ nickname: "  方桥  " });
    expect(parsed.data?.nickname).toBe("方桥");
  });

  it("拒绝空昵称（只有空白也算空）", () => {
    expect(UpdateAccountSchema.safeParse({ nickname: "" }).success).toBe(false);
    expect(UpdateAccountSchema.safeParse({ nickname: "   " }).success).toBe(
      false,
    );
  });

  it("拒绝超过 24 字符的昵称", () => {
    expect(
      UpdateAccountSchema.safeParse({ nickname: "名".repeat(25) }).success,
    ).toBe(false);
    expect(
      UpdateAccountSchema.safeParse({ nickname: "名".repeat(24) }).success,
    ).toBe(true);
  });

  it("接受头像 data URL 与显式清空（null）", () => {
    expect(
      UpdateAccountSchema.safeParse({ nickname: "乔木", avatar: PNG_DATA_URL })
        .success,
    ).toBe(true);
    const cleared = UpdateAccountSchema.safeParse({
      nickname: "乔木",
      avatar: null,
    });
    expect(cleared.success).toBe(true);
    expect(cleared.data?.avatar).toBeNull();
  });

  it("拒绝外链与非图片 data URL", () => {
    for (const avatar of [
      "https://example.com/a.png",
      "data:text/html;base64,PHNjcmlwdD4=",
      "data:image/svg+xml;base64,PHN2Zz4=",
      "javascript:alert(1)",
    ]) {
      expect(
        UpdateAccountSchema.safeParse({ nickname: "乔木", avatar }).success,
        `${avatar} 不应被接受`,
      ).toBe(false);
    }
  });

  it("拒绝超过 2MB 的 data URL", () => {
    const huge = `data:image/png;base64,${"A".repeat(2_000_001)}`;
    expect(
      UpdateAccountSchema.safeParse({ nickname: "乔木", avatar: huge }).success,
    ).toBe(false);
  });
});
