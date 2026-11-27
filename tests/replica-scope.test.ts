import { describe, expect, it } from "vitest";

import { isReplicaDocPath } from "@/lib/replica-docs";
import { listPagePaths, query } from "@/wiki";

const REPLICA_PATHS = [
  "concepts/platform-replica.md",
  "concepts/platform-replica-00.md",
  "concepts/platform-replica-01.md",
  "concepts/platform-replica-02.md",
  "concepts/platform-replica-03.md",
  "concepts/platform-replica-04.md",
  "concepts/platform-replica-05.md",
  "validation/platform-replica-rubric.md",
];

describe("复刻知识库范围", () => {
  it("只认复刻相关文档", () => {
    for (const pagePath of REPLICA_PATHS) {
      expect(isReplicaDocPath(pagePath)).toBe(true);
    }

    expect(isReplicaDocPath("concepts/rag.md")).toBe(false);
    expect(isReplicaDocPath("validation/rag-rubric.md")).toBe(false);
    expect(isReplicaDocPath("concepts/platform-replica-extra.md")).toBe(false);
  });

  it("关键词检索可以限定在复刻文档内", async () => {
    const paths = listPagePaths().filter((pagePath) =>
      isReplicaDocPath(pagePath),
    );
    expect(paths.length).toBe(REPLICA_PATHS.length);

    const result = await query("复刻", { topK: 5, paths });
    expect(result.hits.length).toBeGreaterThan(0);
    expect(result.hits.every((hit) => isReplicaDocPath(hit.path))).toBe(true);
  });
});
