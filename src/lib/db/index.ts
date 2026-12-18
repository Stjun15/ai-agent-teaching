/**
 * 数据访问层出口
 *
 * 上层（API 路由、Agent 运行时、脚本）统一从这里取 repository，不要直接
 * import ./sqlite —— 那是唯一允许出现数据库驱动名的文件，把它挡住，
 * 将来从 SQLite 切到 CloudBase PostgreSQL 时改动范围才可控。
 *
 * 当前覆盖 8 张表（students、student_profiles、mastery、learning_paths、
 * sessions、messages、agent_traces、questions）—— 即 data-models.md「四、数据访问层设计」
 * 明确给出签名的全部模块，外加按同层风格补齐的 questions。其余表（errors、
 * prompt_history、projects、citations、agent_events、question_results、
 * validation_results）文档未定义访问方法，按同层风格补齐：其中 question_result_db
 * / validation_result_db 已在此处导出（写入路径在 Phase 7 收口时补齐），
 * 其余仍在各自所属 Phase 再补，不在这里提前发明接口。
 */

export type * from "./types";

export { studentDb } from "./students";
// 激活码：付款后由运营方发一次性码，学员兑换后开通机构 / 企业档。
export { activationCodeDb } from "./activation-codes";
export { masteryDb } from "./mastery";
export { learningPathDb } from "./learning-path";
export { sessionDb } from "./sessions";
export { messageDb } from "./messages";
// 免费档每讲追问额度：按学生 + 模块持久化，超额不调用模型。
export { chatUsageDb } from "./chat-usage";
export { traceDb } from "./traces";
// 这三张表（errors / prompt_history / projects）的 repository 文档未定义签名，
// 按同层风格补齐，供 Phase 5 的学生类端点使用。只有读 —— 写入点在编排层。
export { errorDb } from "./errors";
export { promptHistoryDb } from "./prompt-history";
export { projectDb } from "./projects";
export { questionResultDb } from "./question-results";
export { validationResultDb } from "./validation-results";
export { questionDb } from "./questions";
// 论坛（2026-12-07）：问题 / 回答 / 赞同三张表，知乎式问答的最小闭环。
export { forumDb } from "./forum";
// 论坛图片（2026-12-07）：BLOB 存库，写入随帖子同事务，读取只放行已绑定图片。
export { forumImageDb, ForumImageError } from "./forum-images";
// 平台进化（2026-12-07）：只读窗口扫描，筛选与打分在 lib/forum-digest.ts。
export { forumDigestDb } from "./forum-digest";
// 平台进化的采纳反馈（2026-12-18）：数据飞轮的回流信号。
export {
  digestFeedbackDb,
  FEEDBACK_SIGNAL_WINDOW_DAYS,
} from "./digest-feedback";
export type {
  ForumAnswerSeed,
  ForumListOptions,
  ForumQuestionSeed,
} from "./forum";
// 通关证书（2026-12-02）：链上只锚定 payload_hash，本表保留发证记录与锚定状态。
export { certificateDb } from "./certificates";
export type {
  CertificateChainType,
  CertificateRecord,
  CertificateStatus,
} from "./certificates";
// 讲稿预生成缓存（2026-09-19）：运行期只读，写入仅限预生成脚本，见 lecture-cache.ts 文件头。
export { lectureCacheDb } from "./lecture-cache";
export type { LectureCacheEntry, LectureCacheStep } from "./lecture-cache";

// 知识库向量索引（2026-09-30 混合检索）：运行期只读，写入仅限离线索引脚本，
// 见 embeddings.ts 文件头。
export { knowledgeEmbeddingDb, replicaEmbeddingDb } from "./embeddings";

export type { KnowledgeChunk } from "./embeddings";

// 健康检查。与 repository 一样走本出口，让路由不必碰 ./sqlite。
export { checkDatabaseHealth, EXPECTED_BUSINESS_TABLES } from "./health";
export type { DatabaseHealth } from "./health";
