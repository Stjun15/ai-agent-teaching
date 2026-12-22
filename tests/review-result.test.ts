import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  clearReviewResult,
  getReviewResult,
  reviewResultFromDetails,
  setReviewResult,
  subscribeReviewResults,
} from "@/lib/replica-review-result";

/** node 环境没有 window / sessionStorage：挂最小 stub。 */
const storage = new Map<string, string>();
const sessionStorageStub = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, v),
  removeItem: (k: string) => void storage.delete(k),
  clear: () => storage.clear(),
};
const events = new EventTarget();
vi.stubGlobal("sessionStorage", sessionStorageStub);
vi.stubGlobal("window", {
  sessionStorage: sessionStorageStub,
  dispatchEvent: (event: Event) => events.dispatchEvent(event),
  addEventListener: (type: string, listener: EventListener) =>
    events.addEventListener(type, listener),
  removeEventListener: (type: string, listener: EventListener) =>
    events.removeEventListener(type, listener),
});

describe("reviewResultFromDetails（工具结果 → 结构化结论）", () => {
  const details = {
    phaseIndex: 1,
    phaseTitle: "第一斧 · 对话骨架",
    verified: true,
    passed: 11,
    total: 12,
    improvements: 0,
    improvementNotes: [],
    failures: [
      {
        label: "stream: true（关闭缓冲）",
        detail: "调用模型时记得传 stream: true",
        file: "src/app/api/chat/route.ts",
      },
    ],
    sparse: false,
  };

  it("还原失败项、快照时间与文件数", () => {
    const result = reviewResultFromDetails(
      details,
      { at: 1700000000000, fileCount: 9 },
      1700000001000,
    );
    expect(result).toEqual({
      phaseIndex: 1,
      passed: 11,
      total: 12,
      improvements: 0,
      improvementNotes: [],
      failures: [
        {
          label: "stream: true（关闭缓冲）",
          detail: "调用模型时记得传 stream: true",
          file: "src/app/api/chat/route.ts",
        },
      ],
      sparse: false,
      collectedAt: 1700000000000,
      fileCount: 9,
      at: 1700000001000,
    });
  });

  it("通过后保留可改进项", () => {
    const result = reviewResultFromDetails(
      {
        ...details,
        passed: 12,
        improvements: 2,
        improvementNotes: ["加取消控制", "补 try/catch"],
        failures: [],
      },
      { at: 1700000000000, fileCount: 9 },
      1700000002000,
    );
    expect(result?.failures).toEqual([]);
    expect(result?.improvementNotes).toEqual(["加取消控制", "补 try/catch"]);
    expect(result?.improvements).toBe(2);
  });

  it("不是成功核验（verified !== true / 缺 phaseIndex）返回 null", () => {
    expect(
      reviewResultFromDetails({ ...details, verified: false }, null),
    ).toBeNull();
    expect(reviewResultFromDetails({ verified: true }, null)).toBeNull();
    expect(reviewResultFromDetails(null, null)).toBeNull();
  });
});

describe("按阶段持久化的验收结论", () => {
  beforeEach(() => {
    sessionStorage.clear();
    for (let i = 0; i < 6; i += 1) clearReviewResult(i);
  });

  it("set 后按阶段读取，并写入 sessionStorage；clear 只清指定阶段", () => {
    const result = reviewResultFromDetails(
      {
        phaseIndex: 1,
        verified: true,
        passed: 11,
        total: 12,
        failures: [{ label: "x", detail: "y", file: "z" }],
      },
      { at: 1, fileCount: 9 },
      2,
    )!;
    setReviewResult(result);
    expect(getReviewResult(1)?.passed).toBe(11);
    expect(getReviewResult(0)).toBeNull();
    expect(
      sessionStorage.getItem("ai-teaching:replicaReviewResults"),
    ).toContain('"passed":11');
    clearReviewResult(1);
    expect(getReviewResult(1)).toBeNull();
  });

  it("写入时通知订阅者", () => {
    const onChange = vi.fn();
    const unsubscribe = subscribeReviewResults(onChange);
    setReviewResult({
      phaseIndex: 2,
      passed: 5,
      total: 5,
      improvements: 0,
      improvementNotes: [],
      failures: [],
      sparse: false,
      collectedAt: 10,
      fileCount: 9,
      at: 20,
    });
    expect(onChange).toHaveBeenCalledTimes(1);
    unsubscribe();
  });
});
