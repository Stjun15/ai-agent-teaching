"use client";

/**
 * 问题详情：问题正文 + 回答列表 + 赞同 + 写回答
 *
 * 参照知乎的核心动作顺序：先看问题与高赞回答，再决定自己要不要写。
 * 回答按赞同数倒序由服务端给好，客户端只做「发回答 / 点赞」的局部更新，
 * 不做整页刷新 —— 否则学生刚写的长回答会被一次多余请求冲掉。
 */

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  ArrowLeft,
  Eye,
  MessageCircle,
  RefreshCw,
  ThumbsUp,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError, apiGet, apiPost } from "@/lib/client-api";
import { forumDisplayTitle, forumRelativeTime } from "@/lib/forum-view";
import { isAbortError } from "@/lib/sse";
import { cn } from "@/lib/utils";
import {
  FORUM_AREA_LABELS,
  type ForumAnswer,
  type ForumQuestionDetail,
  type ForumVoteResult,
} from "@/schemas";

import { ImageGallery } from "./image-gallery";
import { ImagePicker } from "./image-picker";

type DetailState =
  | { status: "loading" }
  | { status: "ready"; data: ForumQuestionDetail }
  | { status: "error"; error: ApiError };

function toApiError(cause: unknown): ApiError {
  return cause instanceof ApiError
    ? cause
    : new ApiError(0, "NETWORK_ERROR", String(cause), true);
}

export function QuestionDetail({
  id,
  moduleNames = {},
}: {
  id: string;
  moduleNames?: Readonly<Record<string, string>>;
}) {
  const [state, setState] = React.useState<DetailState>({ status: "loading" });
  const [attempt, setAttempt] = React.useState(0);
  const trackedView = React.useRef(false);

  const [draft, setDraft] = React.useState("");
  const [imageIds, setImageIds] = React.useState<string[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState("");
  const [votingId, setVotingId] = React.useState<string | null>(null);

  const load = React.useCallback(
    (signal: AbortSignal): Promise<void> => {
      const firstLoad = !trackedView.current;
      trackedView.current = true;
      const suffix = firstLoad ? "?trackView=1" : "";
      return apiGet<ForumQuestionDetail>(
        `/api/forum/${id}${suffix}`,
        signal,
      ).then(
        (data) => setState({ status: "ready", data }),
        (cause: unknown) => {
          if (isAbortError(cause)) return;
          setState({ status: "error", error: toApiError(cause) });
        },
      );
    },
    [id],
  );

  // 同一个路由组件在 /forum/A → /forum/B 之间会被复用，ref 不会自动归零；
  // 不重置的话第二个问题就永远不计浏览。这个 effect 必须排在加载 effect 之前。
  React.useEffect(() => {
    trackedView.current = false;
  }, [id]);

  React.useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, attempt]);

  const submitAnswer = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError("");
    setSubmitting(true);
    try {
      const result = await apiPost<{ answer: ForumAnswer }>(
        `/api/forum/${id}/answers`,
        { body: draft, imageIds },
      );
      setDraft("");
      setImageIds([]);
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: {
                ...current.data,
                answerCount: current.data.answerCount + 1,
                answers: [...current.data.answers, result.answer],
              },
            }
          : current,
      );
    } catch (cause) {
      setFormError(toApiError(cause).message);
    } finally {
      setSubmitting(false);
    }
  };

  const toggleVote = async (answerId: string) => {
    if (votingId) return;
    setVotingId(answerId);
    try {
      const result = await apiPost<ForumVoteResult>(
        `/api/forum/answers/${answerId}/vote`,
        {},
      );
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: {
                ...current.data,
                answers: current.data.answers.map((answer) =>
                  answer.id === result.answerId
                    ? {
                        ...answer,
                        upvotes: result.upvotes,
                        voted: result.voted,
                      }
                    : answer,
                ),
              },
            }
          : current,
      );
    } catch (cause) {
      setFormError(toApiError(cause).message);
    } finally {
      setVotingId(null);
    }
  };

  const backHref =
    state.status === "ready"
      ? state.data.moduleId
        ? `/forum?module=${state.data.moduleId}`
        : `/forum?area=${state.data.area}`
      : "/forum?area=course";

  return (
    <div>
      <Link
        href={backHref}
        className="inline-flex items-center gap-1.5 text-15 text-muted-foreground hover:text-primary-ink"
      >
        <ArrowLeft className="size-4" />
        {state.status === "ready" && state.data.moduleId
          ? "返回本节讨论区"
          : "返回论坛"}
      </Link>

      {state.status === "loading" ? (
        <p className="py-12 text-15 text-muted-foreground">正在加载讨论…</p>
      ) : null}

      {state.status === "error" ? (
        <div className="flex max-w-xl flex-col gap-3 py-12">
          <p className="flex items-start gap-2 text-15 text-destructive-ink">
            <AlertTriangle className="mt-0.5 size-4 shrink-0" />
            {state.error.message}（{state.error.code}）
          </p>
          {state.error.recoverable ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="w-fit"
              onClick={() => setAttempt((value) => value + 1)}
            >
              <RefreshCw />
              重试
            </Button>
          ) : null}
        </div>
      ) : null}

      {state.status === "ready" ? (
        <div className="mt-5 grid gap-10 lg:grid-cols-[minmax(0,1fr)_240px]">
          <div className="min-w-0">
            <article className="border-b border-rule pb-7">
              <h2 className="text-[1.6rem] leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-[1.9rem]">
                {forumDisplayTitle(state.data, moduleNames)}
              </h2>
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-muted-foreground">
                <span>{state.data.authorName}</span>
                <span>{forumRelativeTime(state.data.createdAt)}</span>
                <span className="inline-flex items-center gap-1">
                  <Eye className="size-3.5" />
                  {state.data.views} 浏览
                </span>
                <span className="rounded border border-rule px-1.5 py-0.5 text-xs">
                  {FORUM_AREA_LABELS[state.data.area]}
                </span>
                {state.data.isSeed ? (
                  <span className="rounded border border-rule px-1.5 py-0.5 text-xs">
                    示例
                  </span>
                ) : null}
              </div>
              <p className="mt-5 text-base leading-[1.9] whitespace-pre-wrap text-foreground">
                {state.data.body}
              </p>
              <ImageGallery images={state.data.images} />
              {state.data.tags.length ? (
                <div className="mt-5 flex flex-wrap gap-2">
                  {state.data.tags.map((tag) => (
                    <Link
                      key={tag}
                      href={backHref}
                      className="rounded-md bg-muted px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
                    >
                      {tag}
                    </Link>
                  ))}
                </div>
              ) : null}
            </article>

            <section className="mt-7" aria-labelledby="forum-answers-title">
              <h3
                id="forum-answers-title"
                className="flex items-center gap-2 text-base font-semibold"
              >
                <MessageCircle className="size-4" />
                {state.data.answerCount} 个回答
              </h3>

              {state.data.answers.length === 0 ? (
                <p className="mt-5 text-15 text-muted-foreground">
                  还没有人回答。写下你的思路，哪怕只是一个排查方向。
                </p>
              ) : (
                <div className="mt-2">
                  {state.data.answers.map((answer) => (
                    <article
                      key={answer.id}
                      className="border-b border-rule py-6"
                    >
                      <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                        <span className="text-15 font-medium text-foreground">
                          {answer.authorName}
                        </span>
                        <span>{forumRelativeTime(answer.createdAt)}</span>
                      </div>
                      <p className="mt-3 text-base leading-[1.9] whitespace-pre-wrap text-foreground">
                        {answer.body}
                      </p>
                      <ImageGallery images={answer.images} />
                      <div className="mt-4">
                        <button
                          type="button"
                          disabled={votingId === answer.id}
                          aria-pressed={answer.voted}
                          onClick={() => void toggleVote(answer.id)}
                          className={cn(
                            "inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-colors disabled:opacity-50",
                            answer.voted
                              ? "border-primary/40 bg-accent font-medium text-accent-foreground"
                              : "border-rule text-muted-foreground hover:border-primary/30 hover:text-primary-ink",
                          )}
                        >
                          <ThumbsUp className="size-3.5" />
                          {answer.voted ? "已赞同" : "赞同"} · {answer.upvotes}
                        </button>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </section>

            <section className="mt-8" aria-labelledby="forum-answer-form-title">
              <h3
                id="forum-answer-form-title"
                className="text-base font-semibold"
              >
                写下你的回答
              </h3>
              <form
                onSubmit={submitAnswer}
                className="mt-3 flex flex-col gap-3"
              >
                <textarea
                  value={draft}
                  onChange={(event) => setDraft(event.target.value)}
                  rows={6}
                  maxLength={300}
                  required
                  aria-label="回答内容"
                  placeholder="先给结论，再说理由。你踩过的坑往往比标准答案更有用。"
                  className="w-full rounded-md border border-input bg-background px-3 py-3 text-base leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                />
                <div className="flex items-center justify-between text-sm text-muted-foreground">
                  <span>回答限 1~300 字，可附最多 3 张图片</span>
                  <span className="tabular-nums" aria-live="polite">
                    {draft.length} / 300
                  </span>
                </div>
                <ImagePicker
                  images={imageIds}
                  onChange={setImageIds}
                  onError={setFormError}
                  disabled={submitting}
                />
                {formError ? (
                  <p className="flex items-start gap-2 text-15 text-destructive-ink">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                    {formError}
                  </p>
                ) : null}
                <Button
                  type="submit"
                  size="sm"
                  className="w-fit"
                  disabled={submitting || draft.trim().length === 0}
                >
                  {submitting ? "发布中…" : "发布回答"}
                </Button>
              </form>
            </section>
          </div>

          <aside className="text-sm leading-relaxed text-muted-foreground lg:sticky lg:top-[calc(var(--nav-h)+1.5rem)] lg:self-start">
            <p className="text-15 font-semibold text-foreground">
              好的回答长什么样
            </p>
            <ul className="mt-3 flex list-disc flex-col gap-2 pl-4">
              <li>第一句话就给结论。</li>
              <li>给出可复现的步骤或代码位置。</li>
              <li>说清楚适用边界，不把个例当通则。</li>
            </ul>
          </aside>
        </div>
      ) : null}
    </div>
  );
}
