/**
 * 复刻知识库的文档范围。
 *
 * 只有这 8 篇属于「复刻页知识库」：项目总览、6 个阶段讲义、验收 rubric。
 * 索引脚本与检索链路共用同一个判断，避免两边各写一份正则后悄悄漂移。
 */
const REPLICA_DOC_PATTERN =
  /(^|[\\/])platform-replica(?:-\d{2})?(?:-rubric)?\.md$/;

export function isReplicaDocPath(pagePath: string): boolean {
  return REPLICA_DOC_PATTERN.test(pagePath);
}
