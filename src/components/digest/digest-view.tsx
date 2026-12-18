"use client";

/**
 * 平台进化演示页
 *
 * 三块内容：规则口径、抓取漏斗、两个分区的进化卡。
 * 「筛选过程」不是一句装饰文案 —— 每张卡都列出按赞数排序的前 3 条候选，
 * 并标出哪一条被选中，评审可以直接对照规则复核结果。
 */

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  BookOpen,
  Clock,
  Download,
  ExternalLink,
  FileText,
  RefreshCw,
  Search,
  Sparkles,
  ThumbsUp,
  Wrench,
} from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardTitle } from "@/components/ui/card";
import { SkeletonGrid } from "@/components/ui/skeleton-card";
import { ApiError, apiGet, apiPost } from "@/lib/client-api";
import { forumRelativeTime } from "@/lib/forum-view";
import { isAbortError } from "@/lib/sse";
import { cn } from "@/lib/utils";
import {
  ADVICE_DOC_TITLES,
  type DigestArea,
  type DigestEntry,
  type DigestFeedbackRecord,
  type DigestFeedbackResponse,
  type DigestFeedbackSummary,
  type DigestHighlight,
  type ForumAdviceResponse,
  type ForumDigestResponse,
} from "@/schemas";

type ViewState =
  | { status: "loading" }
  | { status: "ready"; digest: ForumDigestResponse }
  | { status: "error"; error: ApiError };

function toApiError(cause: unknown): ApiError {
  return cause instanceof ApiError
    ? cause
    : new ApiError(0, "NETWORK_ERROR", String(cause), true);
}

/** 内容倾向标签：与 `classifyTone` 的关键词规则对应，只做展示辅助。 */
const TONE_LABELS: Record<DigestEntry["tone"], string> = {
  ask: "求助提问",
  advise: "经验分享",
};

export function DigestView() {
  const [state, setState] = React.useState<ViewState>({ status: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  const [force, setForce] = React.useState(false);
  const [elapsedMs, setElapsedMs] = React.useState<number | null>(null);
  const [advice, setAdvice] = React.useState<
    Partial<Record<DigestArea, ForumAdviceResponse>>
  >({});
  const [advising, setAdvising] = React.useState<DigestArea | null>(null);
  const [adviceError, setAdviceError] = React.useState<string | null>(null);
  const [refreshing, setRefreshing] = React.useState(false);
  const [refreshError, setRefreshError] = React.useState<string | null>(null);
  const [feedback, setFeedback] = React.useState<
    Partial<Record<DigestArea, DigestFeedbackRecord>>
  >({});
  const [archived, setArchived] = React.useState<
    Partial<Record<DigestArea, string>>
  >({});
  const [feedbackError, setFeedbackError] = React.useState<string | null>(null);

  const run = React.useCallback(
    (signal: AbortSignal, refresh: boolean): Promise<void> => {
      const started = performance.now();
      return apiGet<ForumDigestResponse>(
        `/api/forum/digest${refresh ? "?refresh=1" : ""}`,
        signal,
      ).then(
        (digest) => {
          setElapsedMs(Math.round(performance.now() - started));
          setState({ status: "ready", digest });
          setRefreshing(false);
          setRefreshError(null);
          if (refresh) {
            // 重新抓取后评论可能变了，旧建议应当作废。
            setAdvice({});
            setAdviceError(null);
          }
        },
        (cause: unknown) => {
          if (isAbortError(cause)) return;
          const error = toApiError(cause);
          setRefreshing(false);
          setRefreshError(error.message);
          // 已有结果时保留旧数据并提示失败，不把整页打回骨架屏。
          setState((current) =>
            current.status === "ready" ? current : { status: "error", error },
          );
        },
      );
    },
    [],
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void run(controller.signal, force);
    return () => controller.abort();
  }, [run, attempt, force]);

  const refresh = React.useCallback(() => {
    setRefreshing(true);
    setRefreshError(null);
    // 首次加载失败后的重试回到骨架屏；已有内容时原地刷新，不闪屏。
    setState((current) =>
      current.status === "error" ? { status: "loading" } : current,
    );
    setForce(true);
    setAttempt((value) => value + 1);
  }, []);

  const advise = async (kind: DigestArea): Promise<void> => {
    setAdvising(kind);
    setAdviceError(null);
    try {
      const result = await apiPost<ForumAdviceResponse>(
        "/api/forum/digest/advice",
        { kind },
      );
      setAdvice((current) => ({ ...current, [kind]: result }));
      // 生成即下载：文档不落到页面上，直接交给浏览器保存成 .md。
      if (result.document) {
        downloadMarkdown(result.document.filename, result.document.markdown);
      }
    } catch (cause) {
      setAdviceError(toApiError(cause).message);
    } finally {
      setAdvising(null);
    }
  };

  const submitFeedback = async (
    kind: DigestArea,
    status: "adopted" | "rejected",
    entry: DigestEntry,
    advice: ForumAdviceResponse,
  ): Promise<void> => {
    setFeedbackError(null);
    const first = advice.advice?.suggestions[0];
    try {
      const result = await apiPost<DigestFeedbackResponse>(
        "/api/forum/digest/feedback",
        {
          kind,
          answerId: entry.id,
          questionId: entry.questionId,
          status,
          suggestionTitle: first?.title ?? ADVICE_DOC_TITLES[kind],
          target: first?.target ?? entry.questionTitle,
        },
      );
      setFeedback((current) => ({ ...current, [kind]: result.record }));
      if (result.archive) {
        setArchived((current) => ({
          ...current,
          [kind]: result.archive!.target,
        }));
      }
      // 服务端已清缓存，重新拉一次预览：统计、规则回显与同赞判据都要刷新。
      // refresh=false 保留已生成的建议，不会把下载回执清掉。
      void run(new AbortController().signal, false);
    } catch (cause) {
      setFeedbackError(toApiError(cause).message);
    }
  };

  if (state.status === "loading") {
    return (
      // 与报告 / 证书页同口径：骨架占住版式，内容到达时原地替换。
      // 早先这里是一张居中卡片 + 一行字，抓取完成的那一下整页会跳。
      <div aria-busy="true" className="flex flex-col gap-6">
        <p className="sr-only">正在抓取最近七天的讨论…</p>
        <SkeletonGrid count={2} className="xl:grid-cols-2" />
        <SkeletonGrid count={2} className="xl:grid-cols-2" />
      </div>
    );
  }

  if (state.status === "error") {
    return (
      <Card className="max-w-xl gap-3 px-5">
        <p className="flex items-start gap-2 text-15 text-destructive-ink">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          {state.error.message}（{state.error.code}）
        </p>
        {state.error.recoverable ? (
          <Button type="button" variant="outline" size="sm" onClick={refresh}>
            <RefreshCw />
            重试
          </Button>
        ) : null}
      </Card>
    );
  }

  const { digest } = state;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-center gap-3">
        <Badge variant="secondary">规则筛选</Badge>
        <span className="flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-muted-foreground">
          <Clock className="size-3.5 shrink-0" />
          抓取于 {forumRelativeTime(digest.fetchedAt)}
          {elapsedMs !== null ? ` · 本次 ${elapsedMs} ms` : ""}
          {digest.cached ? " · 命中缓存" : " · 现算"}
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="ml-auto"
          onClick={refresh}
          disabled={refreshing}
          aria-busy={refreshing}
        >
          <RefreshCw className={cn(refreshing && "animate-spin")} />
          {refreshing ? "抓取中…" : "重新抓取"}
        </Button>
      </div>

      {refreshError ? (
        <p
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/20 bg-danger-soft px-3 py-2.5 text-15 leading-relaxed text-destructive-ink"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          重新抓取失败：{refreshError}。当前显示的是上一次抓取的结果。
        </p>
      ) : null}

      <RulesCard digest={digest} />
      <FunnelCard digest={digest} />

      <div className="grid grid-cols-1 gap-6 xl:grid-cols-2">
        <HighlightCard
          digest={digest}
          kind="course"
          highlight={digest.highlights.course}
          archivedAt={archived.course}
          advice={advice.course}
          advising={advising === "course"}
          onAdvise={() => void advise("course")}
          feedback={feedback.course}
          feedbackSummary={digest.feedback.course}
          onFeedback={(status) =>
            advice.course && digest.highlights.course.entry
              ? void submitFeedback(
                  "course",
                  status,
                  digest.highlights.course.entry,
                  advice.course,
                )
              : undefined
          }
        />
        <HighlightCard
          digest={digest}
          kind="platform"
          highlight={digest.highlights.platform}
          archivedAt={archived.platform}
          advice={advice.platform}
          advising={advising === "platform"}
          onAdvise={() => void advise("platform")}
          feedback={feedback.platform}
          feedbackSummary={digest.feedback.platform}
          onFeedback={(status) =>
            advice.platform && digest.highlights.platform.entry
              ? void submitFeedback(
                  "platform",
                  status,
                  digest.highlights.platform.entry,
                  advice.platform,
                )
              : undefined
          }
        />
      </div>

      {adviceError ? (
        <p className="flex items-start gap-2 text-15 text-destructive-ink">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          生成建议文档失败：{adviceError}
        </p>
      ) : null}
      {feedbackError ? (
        <p className="flex items-start gap-2 text-15 text-destructive-ink">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" />
          记录采纳反馈失败：{feedbackError}
        </p>
      ) : null}
    </div>
  );
}

function RulesCard({ digest }: { digest: ForumDigestResponse }) {
  const { rules } = digest;
  return (
    <Card className="px-5">
      <div className="flex items-center gap-2">
        <Sparkles className="size-4 text-primary-ink" />
        <CardTitle className="text-base">规则可复现</CardTitle>
      </div>
      <dl className="grid gap-x-8 gap-y-3 text-15 sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">时间窗</dt>
          <dd className="mt-0.5">
            最近 {rules.windowHours / 24} 天（{rules.windowHours}{" "}
            小时）滚动，不按自然日切
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">入选门槛</dt>
          <dd className="mt-0.5">赞 ≥ {rules.minUpvotes}，0 赞不参与比较</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">排序与取值</dt>
          <dd className="mt-0.5">{rules.selectionRule}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">分区范围</dt>
          <dd className="mt-0.5">
            课程讨论区 / 平台讨论区；{rules.chatPolicy}
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">课程进化用途</dt>
          <dd className="mt-0.5">{rules.courseLabel}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">平台进化用途</dt>
          <dd className="mt-0.5">{rules.platformLabel}（不进入教学文档）</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">更新机制</dt>
          <dd className="mt-0.5">
            预览缓存 10 分钟；「重新抓取」强制现算；归档按点击时点生成
          </dd>
        </div>
        <div>
          <dt className="text-muted-foreground">数据来源</dt>
          <dd className="mt-0.5">
            本机论坛库 forum_answers / forum_questions · 逐条可点回原帖
          </dd>
        </div>
      </dl>
    </Card>
  );
}

function FunnelCard({ digest }: { digest: ForumDigestResponse }) {
  const { funnel } = digest;
  const steps = [
    { label: "扫描全库回复", value: funnel.answersScanned },
    { label: "进入七天窗口", value: funnel.answersInWindow },
    {
      label: `课程讨论区候选（入选 ${funnel.courseSelected}）`,
      value: funnel.courseCandidates,
    },
    {
      label: `平台讨论区候选（入选 ${funnel.platformSelected}）`,
      value: funnel.platformCandidates,
    },
    { label: "闲聊区排除", value: funnel.chatExcluded },
  ];
  const max = Math.max(1, ...steps.map((step) => step.value));

  return (
    <Card className="px-5">
      <div className="flex flex-wrap items-center gap-2">
        <Search className="size-4 text-primary-ink" />
        <CardTitle className="text-base">筛选过程</CardTitle>
        <Badge variant="muted" className="ml-auto">
          窗口 {digest.since.slice(0, 10)} 起
        </Badge>
      </div>
      <ol className="flex flex-col gap-3">
        {steps.map((step, index) => {
          const pct = Math.round((step.value / max) * 100);
          return (
            <li
              key={step.label}
              className="grid gap-1 sm:grid-cols-[minmax(0,1fr)_4.5rem] sm:items-center sm:gap-2"
            >
              <div>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-15">
                    {index + 1}. {step.label}
                  </span>
                  <span className="shrink-0 text-sm text-muted-foreground tabular-nums">
                    {step.value} 条
                  </span>
                </div>
                <div aria-hidden className="mt-1.5 h-1.5 rounded-full bg-muted">
                  <div
                    className="h-full rounded-full bg-primary-strong transition-[width] duration-300 motion-reduce:transition-none"
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>
              <span className="text-sm whitespace-nowrap text-muted-foreground tabular-nums sm:text-right">
                {index === 0 ? "全库" : `占 ${pct}%`}
              </span>
            </li>
          );
        })}
      </ol>
    </Card>
  );
}

function HighlightCard({
  digest,
  kind,
  highlight,
  archivedAt,
  advice,
  advising,
  onAdvise,
  feedback,
  feedbackSummary,
  onFeedback,
}: {
  digest: ForumDigestResponse;
  kind: DigestArea;
  highlight: DigestHighlight;
  archivedAt?: string;
  advice?: ForumAdviceResponse;
  advising: boolean;
  onAdvise: () => void;
  feedback?: DigestFeedbackRecord;
  feedbackSummary: DigestFeedbackSummary;
  onFeedback: (status: "adopted" | "rejected") => void;
}) {
  const isCourse = kind === "course";
  const icon = isCourse ? (
    <BookOpen className="size-4 text-primary-ink" />
  ) : (
    <Wrench className="size-4 text-primary-ink" />
  );
  const label = isCourse ? "课程进化" : "平台进化";
  const docTitle = ADVICE_DOC_TITLES[kind];
  const note = isCourse
    ? "采纳后写入知识库，标记为教学文档备选；需人工审阅才会进入正式讲稿。"
    : "采纳后作为平台改进参考归档；不进入教学文档。";

  return (
    <Card className="px-5">
      <div className="flex flex-wrap items-center gap-2">
        {icon}
        <CardTitle className="text-base">{label}</CardTitle>
        <Badge variant={isCourse ? "secondary" : "outline"}>
          {isCourse ? "课程讨论区" : "平台讨论区"}
        </Badge>
        <span className="ml-auto text-sm text-muted-foreground">
          候选 {highlight.candidates} 条 · 入选 {highlight.entry ? 1 : 0} 条
        </span>
      </div>

      {highlight.entry ? (
        <SelectedEntry entry={highlight.entry} />
      ) : (
        <p className="rounded-lg border border-dashed border-muted-foreground/80 px-4 py-8 text-center text-15 text-muted-foreground">
          本窗口内该区没有达到「至少 1 赞」的回复。
        </p>
      )}

      <div>
        <p className="mb-3 text-15 font-semibold">按赞数排序的候选</p>
        {highlight.ranked.length === 0 ? (
          <p className="text-sm text-muted-foreground">无候选。</p>
        ) : (
          <ol className="flex flex-col gap-2">
            {highlight.ranked.map((entry, index) => (
              <li
                key={entry.id}
                className={cn(
                  "flex flex-col gap-1.5 rounded-md border px-3 py-2",
                  index === 0
                    ? "border-primary-strong bg-accent"
                    : "border-rule",
                )}
              >
                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-15">
                  <span className="w-5 shrink-0 text-sm text-muted-foreground tabular-nums">
                    #{index + 1}
                  </span>
                  <span className="inline-flex shrink-0 items-center gap-1 font-medium">
                    <ThumbsUp className="size-3.5" />
                    {entry.upvotes} 赞
                  </span>
                  <span className="min-w-0 flex-1 text-muted-foreground">
                    {entry.authorName} · {entry.questionTitle}
                  </span>
                  {index === 0 ? (
                    <Badge variant="default">入选</Badge>
                  ) : (
                    <Badge variant="muted">未入选</Badge>
                  )}
                </div>
                {/* #1 的正文已在上方「入选条目」完整展示，这里不再重复；
                    #2/#3 也展示完整正文，不做截断或省略。 */}
                {index > 0 ? (
                  <p className="pl-8 text-sm leading-relaxed text-muted-foreground">
                    {entry.excerpt}
                  </p>
                ) : null}
              </li>
            ))}
          </ol>
        )}
      </div>

      <div className="rounded-lg border border-rule bg-background px-4 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <FileText className="size-4 text-primary-ink" />
          <p className="text-15 font-semibold">{docTitle}</p>
          {advice?.usedFallback ? (
            <Badge variant="outline">规则兜底 · 非模型输出</Badge>
          ) : null}
        </div>

        {advice?.document ? (
          <p
            role="status"
            className="mt-2 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-sm text-ok-ink"
          >
            <Download className="size-3.5 shrink-0" />
            已生成并触发下载：
            <code className="text-xs break-all">
              {advice.document.filename}
            </code>
          </p>
        ) : (
          <p className="mt-2 text-sm text-muted-foreground">
            点击下面按钮，Agent 会阅读这条入选回复，直接生成《{docTitle}
            》文件并触发浏览器下载（不在页面内展示正文）。
          </p>
        )}

        <Button
          type="button"
          size="sm"
          variant="outline"
          className="mt-3 w-fit"
          disabled={advising || !highlight.entry}
          onClick={onAdvise}
        >
          <Sparkles className="size-4" />
          {advising
            ? "模型正在撰写建议文档…"
            : advice
              ? "重新生成"
              : isCourse
                ? "生成教学文档优化建议"
                : "生成平台修改建议文档"}
        </Button>

        <div className="mt-3 border-t border-rule pt-3">
          <p className="text-sm font-medium">这份建议被采纳了吗？</p>
          <p className="mt-0.5 text-xs leading-relaxed text-muted-foreground">
            采纳反馈会在下次抓取时影响同赞候选的排序——这是数据飞轮的回流信号。
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <Button
              type="button"
              size="sm"
              variant={feedback?.status === "adopted" ? "default" : "outline"}
              disabled={!advice || !highlight.entry}
              onClick={() => onFeedback("adopted")}
            >
              已采纳
            </Button>
            <Button
              type="button"
              size="sm"
              variant={feedback?.status === "rejected" ? "default" : "outline"}
              disabled={!advice || !highlight.entry}
              onClick={() => onFeedback("rejected")}
            >
              未采纳
            </Button>
            <span className="text-xs text-muted-foreground tabular-nums">
              累计 {feedbackSummary.total} 条 · 采纳 {feedbackSummary.adopted} ·
              未采纳 {feedbackSummary.rejected}
            </span>
          </div>
        </div>
      </div>

      <div className="mt-auto flex flex-col gap-2 border-t border-rule pt-4">
        <p className="text-sm leading-relaxed text-muted-foreground">{note}</p>
        {archivedAt ? (
          <p
            role="status"
            className="flex items-center gap-1.5 text-sm text-ok-ink"
          >
            已采纳的条目已归档至 <code className="text-xs">{archivedAt}</code>
          </p>
        ) : null}
        <span className="text-xs text-muted-foreground">
          窗口 {digest.windowHours / 24} 天 · 抓取于{" "}
          {digest.fetchedAt.slice(0, 16).replace("T", " ")} UTC
        </span>
      </div>
    </Card>
  );
}

/** 把 Markdown 文档直接交给浏览器下载；文档正文不落到页面上。 */
function downloadMarkdown(filename: string, markdown: string): void {
  const blob = new Blob([markdown], { type: "text/markdown;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  link.style.display = "none";
  document.body.appendChild(link);
  link.click();
  link.remove();
  // 立刻 revoke 会让部分浏览器拿不到 blob，延迟释放更稳。
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function SelectedEntry({ entry }: { entry: DigestEntry }) {
  return (
    <div className="rounded-lg border border-rule bg-background px-4 py-4">
      <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
        <Badge variant="default">
          <ThumbsUp className="size-3" />
          {entry.upvotes} 赞
        </Badge>
        <Badge variant="outline">{TONE_LABELS[entry.tone]}</Badge>
        <span className="font-medium text-foreground">{entry.authorName}</span>
        <span>{forumRelativeTime(entry.createdAt)}</span>
        <span>
          回答 {entry.answerCount} · 浏览 {entry.views}
        </span>
      </div>
      <p className="mt-3 text-base leading-[1.8] whitespace-pre-wrap text-foreground">
        {entry.excerpt}
      </p>
      <div className="mt-3 flex flex-wrap gap-1.5">
        {entry.criteria.map((item) => (
          <Badge key={item} variant="muted">
            {item}
          </Badge>
        ))}
      </div>
      <div className="mt-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5">
        <span className="min-w-0 text-sm text-muted-foreground">
          所属问题：{entry.questionTitle}
        </span>
        <Link
          href={entry.href}
          className="inline-flex shrink-0 items-center gap-1 text-15 text-primary-ink hover:underline"
        >
          查看原帖 <ExternalLink className="size-3.5" />
        </Link>
      </div>
    </div>
  );
}
