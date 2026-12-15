/**
 * 混合检索 —— 关键词路 + 向量路双路召回，RRF 融合
 *
 * 为什么两条路都要
 * ----------------
 * 关键词路（`wiki/query.ts`）毫秒级、可解释、零依赖，但对**语义改述**无能为力：
 * 问「系统提示词」召不回 id 叫 system-prompt 的页（实测基线 recall@3 = 17/22，
 * 5 个 miss 全是改述形态）。向量路补的正是这一块。反过来，向量路对术语的
 * 精确匹配并不占优，且依赖一次 embedding 调用与一份离线索引。生产 RAG 的
 * 常规做法是双路召回、排名融合（RRF），本模块照此实现。
 *
 * 降级纪律（与全仓库兜底哲学一致）
 * -------------------------------
 * 向量路任何失败（无密钥、无索引、接口错误）→ **整体回退纯关键词路**并打
 * `usedFallback` 标记。检索是锦上添花，绝不让它让对话失败，但降级必须可识别。
 *
 * RRF（Reciprocal Rank Fusion）
 * ---------------------------
 * fused(d) = Σ 1/(K + rank_i(d))，K=60（原论文值）。只用排名不用分数：
 * 两路分数量纲完全不同（关键词无上界、余弦 0~1），排名是唯一公共语言。
 */

import { knowledgeEmbeddingDb, replicaEmbeddingDb } from "@/lib/db";
import { isReplicaDocPath } from "@/lib/replica-docs";

import { getPage, listPagePaths, query, type WikiHit } from "@/wiki";

import { embedTexts, readEmbeddingSettings } from "./embeddings";

/** 每路召回的候选数。融合前多取一些，融合后截到 topK。 */
export const HYBRID_CANDIDATES = 8;

/** RRF 常数，原论文（Cormack et al., 2009）取 60。 */
export const RRF_K = 60;

export type RetrievalMode = "keyword" | "hybrid";

/** 检索目标知识库。`replica` 只含复刻页的 8 篇文档。 */
export type KnowledgeCollection = "default" | "replica";

export interface HybridRetrievalResult {
  drafts: {
    source: string;
    /**
     * 文章标题（frontmatter `name`），如「System Prompt 设计」。
     *
     * 学生要看到的是「出自哪篇文章」，不是 `concepts/system-prompt.md`
     * 这种给开发者看的路径 —— 路径留给需要跳转的界面用。
     * 读不到时回 null，界面退回显示路径，不影响引用本身。
     */
    title: string | null;
    snippet: string;
    relevance: number;
  }[];
  mode: RetrievalMode;
  /** true = 向量路失败，实际只走了关键词路。 */
  usedFallback: boolean;
}

/**
 * RRF 融合。输入两路的「已排序列表」（每路一个 string[]，下标即排名），
 * 输出融合后的排序列表。纯函数，供守卫测试直接断言。
 */
export function fuseRrf(
  keywordRanked: readonly string[],
  vectorRanked: readonly string[],
  k: number = RRF_K,
): string[] {
  const scores = new Map<string, number>();
  const add = (ranked: readonly string[]) => {
    for (let rank = 0; rank < ranked.length; rank += 1) {
      const source = ranked[rank];
      scores.set(source, (scores.get(source) ?? 0) + 1 / (k + rank + 1));
    }
  };
  add(keywordRanked);
  add(vectorRanked);
  return [...scores.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .map(([source]) => source);
}

/** 缓存里的章节块：向量已归一化，查询时只需一次点积。 */
export interface CachedChunk {
  pagePath: string;
  content: string;
  vector: Float32Array;
}

interface VectorCacheEntry {
  version: string;
  chunks: CachedChunk[];
}

/**
 * 进程内向量缓存（按知识库分桶）。
 *
 * 此前每次检索都 `store.listAll()` 全表读取 + 每块重算余弦（含两次范数开方），
 * 语料变大后每问都是 O(N) 的重复工作。索引运行期只读（见 db/embeddings.ts
 * 头注释），所以按 `store.version()`（条数 + 最近写入时间）判断失效即可：
 * 重建索引后版本变化会自动重新加载。
 */
const vectorCache = new Map<KnowledgeCollection, VectorCacheEntry>();

/** 清空向量缓存（测试 / 手动失效用）。 */
export function clearVectorCache(): void {
  vectorCache.clear();
}

/** 单位化向量；零向量原样返回（没有方向的嵌入相似度按 0 处理）。 */
export function normalizeVector(vector: Float32Array): Float32Array {
  let norm = 0;
  for (let i = 0; i < vector.length; i += 1) norm += vector[i] * vector[i];
  if (norm === 0) return new Float32Array(vector.length);
  const scale = 1 / Math.sqrt(norm);
  const out = new Float32Array(vector.length);
  for (let i = 0; i < vector.length; i += 1) out[i] = vector[i] * scale;
  return out;
}

/** 两个已归一化向量的点积（= 余弦相似度）；维度不一致按 0。 */
export function dotNormalized(a: Float32Array, b: Float32Array): number {
  if (a.length !== b.length || a.length === 0) return 0;
  let dot = 0;
  for (let i = 0; i < a.length; i += 1) dot += a[i] * b[i];
  return dot;
}

function loadCachedChunks(collection: KnowledgeCollection): CachedChunk[] {
  const store =
    collection === "replica" ? replicaEmbeddingDb : knowledgeEmbeddingDb;
  const version = store.version();
  const cached = vectorCache.get(collection);
  if (cached && cached.version === version) return cached.chunks;

  const chunks: CachedChunk[] = store.listAll().map((chunk) => ({
    pagePath: chunk.pagePath,
    content: chunk.content,
    vector: normalizeVector(chunk.embedding),
  }));
  vectorCache.set(collection, { version, chunks });
  return chunks;
}

/**
 * 纯函数：用已归一化的查询向量对章节块排序，每页取最好块。
 * 抽出为纯函数便于单测，也避免在循环里重复计算范数。
 */
export function rankChunksByVector(
  normalizedQuery: Float32Array,
  chunks: readonly CachedChunk[],
  candidates: number,
): { path: string; snippet: string; cosine: number }[] {
  const bestPerPage = new Map<string, { snippet: string; cosine: number }>();
  for (const chunk of chunks) {
    const similarity = dotNormalized(normalizedQuery, chunk.vector);
    const known = bestPerPage.get(chunk.pagePath);
    if (!known || similarity > known.cosine) {
      bestPerPage.set(chunk.pagePath, {
        snippet: chunk.content,
        cosine: similarity,
      });
    }
  }
  return [...bestPerPage.entries()]
    .map(([path, { snippet, cosine: value }]) => ({
      path,
      snippet,
      cosine: value,
    }))
    .sort((a, b) => b.cosine - a.cosine)
    .slice(0, candidates);
}

/** 向量路：查询向量化 → 与缓存中的章节块算余弦 → 每页取最好块 → 排序。 */
export async function vectorRank(
  question: string,
  candidates: number = HYBRID_CANDIDATES,
  collection: KnowledgeCollection = "default",
): Promise<{ path: string; snippet: string; cosine: number }[]> {
  const chunks = loadCachedChunks(collection);
  if (chunks.length === 0) {
    throw new Error("向量索引为空，请先运行 pnpm rag:index。");
  }
  const settings = readEmbeddingSettings();
  const [queryVector] = await embedTexts([question], settings);
  return rankChunksByVector(normalizeVector(queryVector), chunks, candidates);
}

/** 关键词 excerpts 索引：融合后给「关键词路见过的页」用它的原文摘录。 */
function excerptIndex(hits: WikiHit[]): Map<string, string> {
  return new Map(hits.map((hit) => [hit.path, hit.excerpt]));
}

/**
 * 混合检索引用。永不抛错：向量路失败降级为纯关键词（`usedFallback: true`），
 * 关键词路也失败则返回空（引用缺失好过对话失败）。
 */
export async function retrieveHybrid(
  question: string,
  topK: number,
  toRelevance: (score: number) => number,
  collection: KnowledgeCollection = "default",
): Promise<HybridRetrievalResult> {
  // 关键词路也得限定范围，否则全量库里同名的通用概念页会混进复刻引用。
  const scopePaths =
    collection === "replica"
      ? listPagePaths().filter((path) => isReplicaDocPath(path))
      : undefined;
  const keyword = await query(question, {
    topK: HYBRID_CANDIDATES,
    paths: scopePaths,
  })
    .then((result) => result.hits)
    .catch(() => [] as WikiHit[]);

  let vector: Awaited<ReturnType<typeof vectorRank>> = [];
  let usedFallback = false;
  try {
    vector = await vectorRank(question, HYBRID_CANDIDATES, collection);
  } catch {
    usedFallback = true;
  }

  // 索引为空 / 无密钥等场景下向量路没有候选：退化成纯关键词，但要如实标注。
  if (vector.length === 0) usedFallback = true;

  const excerpts = excerptIndex(keyword);
  const vectorByPath = new Map(vector.map((hit) => [hit.path, hit]));
  // 标题：关键词路命中时直接带回来（`WikiHit.name`）；向量路独有的页面
  // 关键词路没见过，要单独读一次 frontmatter（最多 topK 个小文件）。
  const titles = new Map<string, string>();
  for (const hit of keyword) {
    if (hit.name !== null && hit.name !== "") titles.set(hit.path, hit.name);
  }
  const fused = fuseRrf(
    keyword.map((hit) => hit.path),
    vector.map((hit) => hit.path),
  ).slice(0, topK);
  await Promise.all(
    fused
      .filter((path) => !titles.has(path))
      .map(async (path) => {
        try {
          const page = await getPage(path);
          const name = page.frontmatter.name;
          if (typeof name === "string" && name !== "") titles.set(path, name);
        } catch {
          // 读不到就退回显示路径，引用本身不受影响。
        }
      }),
  );

  const drafts = fused.map((path) => {
    const keywordHit = keyword.find((hit) => hit.path === path);
    const vectorHit = vectorByPath.get(path);
    const relevance = keywordHit
      ? toRelevance(keywordHit.score)
      : Math.max(0, Math.min(1, vectorHit?.cosine ?? 0));
    // 关键词路的摘录是问句相关行；向量路只有章节块，截一段作摘录。
    const snippet =
      excerpts.get(path) ??
      (vectorHit?.snippet ?? "").split("\n").find((line) => line.trim()) ??
      "";
    return {
      source: path,
      title: titles.get(path) ?? null,
      snippet,
      relevance,
    };
  });

  return { drafts, mode: usedFallback ? "keyword" : "hybrid", usedFallback };
}
