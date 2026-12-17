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
  CornerDownRight,
  Eye,
  MessageCircle,
  RefreshCw,
  ThumbsUp,
  Trash2,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ApiError, apiDelete, apiGet, apiPost } from "@/lib/client-api";
import { forumDisplayTitle, forumRelativeTime } from "@/lib/forum-view";
import { isAbortError } from "@/lib/sse";
import { cn } from "@/lib/utils";
import {
  FORUM_AREA_LABELS,
  type ForumAnswer,
  type ForumAnswerDeleteResult,
  type ForumComment,
  type ForumCommentDeleteResult,
  type ForumCommentVoteResult,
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
  const [answerDeletingId, setAnswerDeletingId] = React.useState<string | null>(
    null,
  );

  // 评论区：每个回答独立展开；草稿按「回答 id + 父评论 id」存放，
  // 保证切到另一个回答或另一条回复时，已写的一半不会串到别处。
  const [openComments, setOpenComments] = React.useState<string | null>(null);
  const [commentDrafts, setCommentDrafts] = React.useState<
    Record<string, string>
  >({});
  const [replyTo, setReplyTo] = React.useState<{
    answerId: string;
    commentId: string;
    authorName: string;
  } | null>(null);
  const [commentSubmitting, setCommentSubmitting] = React.useState<
    string | null
  >(null);
  const [commentVotingId, setCommentVotingId] = React.useState<string | null>(
    null,
  );
  const [commentDeletingId, setCommentDeletingId] = React.useState<
    string | null
  >(null);
  const [commentError, setCommentError] = React.useState("");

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

  const commentDraftKey = (answerId: string, parentId: string | null) =>
    `${answerId}:${parentId ?? "root"}`;

  const submitComment = async (
    event: React.FormEvent,
    answerId: string,
    parentId: string | null,
  ) => {
    event.preventDefault();
    const key = commentDraftKey(answerId, parentId);
    const body = (commentDrafts[key] ?? "").trim();
    if (!body) return;
    setCommentError("");
    setCommentSubmitting(key);
    try {
      const result = await apiPost<{ comment: ForumComment }>(
        `/api/forum/answers/${answerId}/comments`,
        { body, parentId },
      );
      setCommentDrafts((current) => ({ ...current, [key]: "" }));
      setReplyTo(null);
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: {
                ...current.data,
                answers: current.data.answers.map((answer) =>
                  answer.id === answerId
                    ? {
                        ...answer,
                        comments: [...answer.comments, result.comment],
                      }
                    : answer,
                ),
              },
            }
          : current,
      );
    } catch (cause) {
      setCommentError(toApiError(cause).message);
    } finally {
      setCommentSubmitting(null);
    }
  };

  const toggleCommentVote = async (commentId: string) => {
    if (commentVotingId) return;
    setCommentVotingId(commentId);
    setCommentError("");
    try {
      const result = await apiPost<ForumCommentVoteResult>(
        `/api/forum/comments/${commentId}/vote`,
        {},
      );
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: {
                ...current.data,
                answers: current.data.answers.map((answer) => ({
                  ...answer,
                  comments: answer.comments.map((comment) =>
                    comment.id === result.commentId
                      ? {
                          ...comment,
                          upvotes: result.upvotes,
                          voted: result.voted,
                        }
                      : comment,
                  ),
                })),
              },
            }
          : current,
      );
    } catch (cause) {
      setCommentError(toApiError(cause).message);
    } finally {
      setCommentVotingId(null);
    }
  };

  /** 删除自己的回答（含其下评论与赞同），先确认再发请求。 */
  const removeAnswer = async (answerId: string, commentCount: number) => {
    if (answerDeletingId) return;
    const confirmed = window.confirm(
      commentCount > 0
        ? `删除这条回答？它下面的 ${commentCount} 条评论也会一起删除，且无法恢复。`
        : "删除这条回答？删除后无法恢复。",
    );
    if (!confirmed) return;
    setAnswerDeletingId(answerId);
    setFormError("");
    try {
      const result = await apiDelete<ForumAnswerDeleteResult>(
        `/api/forum/answers/${answerId}`,
      );
      const removedComments = new Set(result.deletedCommentIds);
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: {
                ...current.data,
                answerCount: Math.max(0, current.data.answerCount - 1),
                answers: current.data.answers.filter(
                  (answer) => answer.id !== result.answerId,
                ),
              },
            }
          : current,
      );
      setOpenComments((current) =>
        current === result.answerId ? null : current,
      );
      setReplyTo((current) =>
        current &&
        (current.answerId === result.answerId ||
          removedComments.has(current.commentId))
          ? null
          : current,
      );
    } catch (cause) {
      setFormError(toApiError(cause).message);
    } finally {
      setAnswerDeletingId(null);
    }
  };

  /** 删除自己的评论（或回复）。删顶层评论会连同其下回复一起删，先确认再发请求。 */
  const removeComment = async (commentId: string, hasReplies: boolean) => {
    if (commentDeletingId) return;
    const confirmed = window.confirm(
      hasReplies
        ? "删除这条评论？它下面的回复也会一起删除，且无法恢复。"
        : "删除这条评论？删除后无法恢复。",
    );
    if (!confirmed) return;
    setCommentDeletingId(commentId);
    setCommentError("");
    try {
      const result = await apiDelete<ForumCommentDeleteResult>(
        `/api/forum/comments/${commentId}`,
      );
      const removed = new Set(result.deletedIds);
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: {
                ...current.data,
                answers: current.data.answers.map((answer) => ({
                  ...answer,
                  comments: answer.comments.filter(
                    (comment) => !removed.has(comment.id),
                  ),
                })),
              },
            }
          : current,
      );
      setReplyTo((current) =>
        current && removed.has(current.commentId) ? null : current,
      );
    } catch (cause) {
      setCommentError(toApiError(cause).message);
    } finally {
      setCommentDeletingId(null);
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
        // 骨架按详情页的形状搭（标题 / 元信息 / 正文 / 回答）：就绪时内容
        // 原地替换，而不是先塌成一行字再撑开。文字留给读屏用户。
        <div aria-busy="true" className="mt-5">
          <p className="sr-only">正在加载讨论…</p>
          <div aria-hidden className="border-b border-rule pb-7">
            <div className="h-8 w-3/4 animate-pulse rounded bg-muted motion-reduce:animate-none" />
            <div className="mt-4 flex gap-4">
              <div className="h-3 w-20 animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
              <div className="h-3 w-16 animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
              <div className="h-3 w-16 animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
            </div>
            <div className="mt-6 flex flex-col gap-2">
              <div className="h-4 w-full animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
              <div className="h-4 w-full animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
              <div className="h-4 w-2/3 animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
            </div>
          </div>
          <div aria-hidden className="mt-7 flex flex-col gap-6">
            {Array.from({ length: 2 }).map((_, index) => (
              <div key={index} className="border-b border-rule pb-6">
                <div className="h-3 w-24 animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
                <div className="mt-4 h-4 w-full animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
                <div className="mt-2 h-4 w-5/6 animate-pulse rounded bg-muted/70 motion-reduce:animate-none" />
              </div>
            ))}
          </div>
        </div>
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
            <article className="animate-in rounded-xl border border-rule bg-card px-4 py-6 duration-300 fade-in sm:px-6 sm:py-7">
              <h1 className="text-26 leading-tight font-semibold tracking-[-0.02em] text-foreground sm:text-30">
                {forumDisplayTitle(state.data, moduleNames)}
              </h1>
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
                <div className="mt-3 flex flex-col gap-4">
                  {state.data.answers.map((answer) => {
                    const roots = answer.comments.filter(
                      (comment) => comment.parentId === null,
                    );
                    const open = openComments === answer.id;
                    return (
                      <article
                        key={answer.id}
                        className="animate-in rounded-xl border border-rule bg-card px-4 py-5 duration-300 fade-in hover:border-primary/25 sm:px-6"
                      >
                        <div className="flex items-center justify-between gap-3 text-sm text-muted-foreground">
                          <span className="flex items-center gap-2 text-15 font-medium text-foreground">
                            <span
                              aria-hidden
                              className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary-ink"
                            >
                              {answer.authorName.slice(0, 1)}
                            </span>
                            {answer.authorName}
                          </span>
                          <span>{forumRelativeTime(answer.createdAt)}</span>
                        </div>
                        <p className="mt-3 text-base leading-[1.9] whitespace-pre-wrap text-foreground">
                          {answer.body}
                        </p>
                        <ImageGallery images={answer.images} />
                        <div className="mt-4 flex flex-wrap items-center gap-2">
                          <button
                            type="button"
                            disabled={votingId === answer.id}
                            aria-pressed={answer.voted}
                            onClick={() => void toggleVote(answer.id)}
                            className={cn(
                              "inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-all active:scale-95 disabled:opacity-50 sm:min-h-0",
                              answer.voted
                                ? "border-primary/40 bg-accent font-medium text-accent-foreground"
                                : "border-rule text-muted-foreground hover:border-primary/30 hover:bg-primary/5 hover:text-primary-ink",
                            )}
                          >
                            <ThumbsUp
                              className={cn(
                                "size-3.5 transition-transform",
                                answer.voted && "scale-110",
                              )}
                            />
                            {answer.voted ? "已赞同" : "赞同"} ·{" "}
                            {answer.upvotes}
                          </button>
                          <button
                            type="button"
                            aria-expanded={open}
                            aria-label={`${answer.authorName} 的回答，${answer.comments.length} 条评论`}
                            onClick={() => {
                              setOpenComments(open ? null : answer.id);
                              setReplyTo(null);
                              setCommentError("");
                            }}
                            className={cn(
                              "inline-flex min-h-11 items-center gap-1.5 rounded-md border px-3 py-1.5 text-sm transition-all active:scale-95 sm:min-h-0",
                              open
                                ? "border-primary/40 bg-accent font-medium text-accent-foreground"
                                : "border-rule text-muted-foreground hover:border-primary/30 hover:bg-primary/5 hover:text-primary-ink",
                            )}
                          >
                            <MessageCircle className="size-3.5" />
                            评论 · {answer.comments.length}
                          </button>
                          {answer.canDelete ? (
                            <button
                              type="button"
                              disabled={answerDeletingId === answer.id}
                              aria-label={`删除 ${answer.authorName} 的回答`}
                              onClick={() =>
                                void removeAnswer(
                                  answer.id,
                                  answer.comments.length,
                                )
                              }
                              className="inline-flex min-h-11 items-center gap-1.5 rounded-md border border-rule px-3 py-1.5 text-sm text-muted-foreground transition-all hover:border-danger/30 hover:bg-danger-soft hover:text-danger-ink active:scale-95 disabled:opacity-50 sm:min-h-0"
                            >
                              <Trash2 className="size-3.5" />
                              {answerDeletingId === answer.id
                                ? "删除中…"
                                : "删除"}
                            </button>
                          ) : null}
                        </div>

                        {open ? (
                          <div className="mt-4 animate-in border-t border-rule pt-4 duration-200 fade-in slide-in-from-top-1">
                            {roots.length === 0 ? (
                              <p className="text-15 text-muted-foreground">
                                还没有评论。补一句追问或补充，讨论会更完整。
                              </p>
                            ) : (
                              <ul className="flex flex-col gap-4">
                                {roots.map((comment) => {
                                  const replies = answer.comments.filter(
                                    (item) => item.parentId === comment.id,
                                  );
                                  return (
                                    <li key={comment.id}>
                                      <div className="flex items-start justify-between gap-3">
                                        <p className="min-w-0 text-15 leading-relaxed text-foreground">
                                          <span className="font-medium">
                                            {comment.authorName}
                                          </span>
                                          <span className="ml-2 text-sm text-muted-foreground">
                                            {forumRelativeTime(
                                              comment.createdAt,
                                            )}
                                          </span>
                                        </p>
                                        <div className="flex shrink-0 items-center gap-1">
                                          <button
                                            type="button"
                                            disabled={
                                              commentVotingId === comment.id
                                            }
                                            aria-pressed={comment.voted}
                                            aria-label={`赞同 ${comment.authorName} 的评论`}
                                            onClick={() =>
                                              void toggleCommentVote(comment.id)
                                            }
                                            className={cn(
                                              "inline-flex min-h-11 items-center gap-1 rounded-md px-2 py-1 text-sm transition-all active:scale-95 disabled:opacity-50 sm:min-h-0",
                                              comment.voted
                                                ? "font-medium text-primary-ink"
                                                : "text-muted-foreground hover:text-primary-ink",
                                            )}
                                          >
                                            <ThumbsUp className="size-3.5" />
                                            {comment.upvotes}
                                          </button>
                                          <button
                                            type="button"
                                            aria-label={`回复 ${comment.authorName}`}
                                            onClick={() => {
                                              setReplyTo((current) =>
                                                current?.commentId ===
                                                comment.id
                                                  ? null
                                                  : {
                                                      answerId: answer.id,
                                                      commentId: comment.id,
                                                      authorName:
                                                        comment.authorName,
                                                    },
                                              );
                                              setCommentError("");
                                            }}
                                            className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground transition-all hover:text-primary-ink active:scale-95 sm:min-h-0"
                                          >
                                            <CornerDownRight className="size-3.5" />
                                            回复
                                          </button>
                                          {comment.canDelete ? (
                                            <button
                                              type="button"
                                              disabled={
                                                commentDeletingId === comment.id
                                              }
                                              aria-label={`删除 ${comment.authorName} 的评论`}
                                              onClick={() =>
                                                void removeComment(
                                                  comment.id,
                                                  replies.length > 0,
                                                )
                                              }
                                              className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground transition-all hover:text-danger-ink active:scale-95 disabled:opacity-50 sm:min-h-0"
                                            >
                                              <Trash2 className="size-3.5" />
                                              {commentDeletingId === comment.id
                                                ? "删除中…"
                                                : "删除"}
                                            </button>
                                          ) : null}
                                        </div>
                                      </div>
                                      <p className="mt-1 text-15 leading-relaxed whitespace-pre-wrap text-foreground">
                                        {comment.body}
                                      </p>
                                      {replies.length ? (
                                        <ul className="mt-3 flex flex-col gap-3 border-l-2 border-rule pl-4">
                                          {replies.map((reply) => (
                                            <li key={reply.id}>
                                              <div className="flex items-start justify-between gap-3">
                                                <p className="min-w-0 text-15 leading-relaxed text-foreground">
                                                  <span className="font-medium">
                                                    {reply.authorName}
                                                  </span>
                                                  <span className="ml-2 text-sm text-muted-foreground">
                                                    {forumRelativeTime(
                                                      reply.createdAt,
                                                    )}
                                                  </span>
                                                </p>
                                                <div className="flex shrink-0 items-center gap-1">
                                                  <button
                                                    type="button"
                                                    disabled={
                                                      commentVotingId ===
                                                      reply.id
                                                    }
                                                    aria-pressed={reply.voted}
                                                    aria-label={`赞同 ${reply.authorName} 的回复`}
                                                    onClick={() =>
                                                      void toggleCommentVote(
                                                        reply.id,
                                                      )
                                                    }
                                                    className={cn(
                                                      "inline-flex min-h-11 items-center gap-1 rounded-md px-2 py-1 text-sm transition-colors disabled:opacity-50 sm:min-h-0",
                                                      reply.voted
                                                        ? "font-medium text-primary-ink"
                                                        : "text-muted-foreground hover:text-primary-ink",
                                                    )}
                                                  >
                                                    <ThumbsUp className="size-3.5" />
                                                    {reply.upvotes}
                                                  </button>
                                                  {reply.canDelete ? (
                                                    <button
                                                      type="button"
                                                      disabled={
                                                        commentDeletingId ===
                                                        reply.id
                                                      }
                                                      aria-label={`删除 ${reply.authorName} 的回复`}
                                                      onClick={() =>
                                                        void removeComment(
                                                          reply.id,
                                                          false,
                                                        )
                                                      }
                                                      className="inline-flex min-h-11 items-center gap-1 rounded-md px-2 py-1 text-sm text-muted-foreground transition-all hover:text-danger-ink active:scale-95 disabled:opacity-50 sm:min-h-0"
                                                    >
                                                      <Trash2 className="size-3.5" />
                                                      {commentDeletingId ===
                                                      reply.id
                                                        ? "删除中…"
                                                        : "删除"}
                                                    </button>
                                                  ) : null}
                                                </div>
                                              </div>
                                              <p className="mt-1 text-15 leading-relaxed whitespace-pre-wrap text-foreground">
                                                {reply.body}
                                              </p>
                                            </li>
                                          ))}
                                        </ul>
                                      ) : null}
                                    </li>
                                  );
                                })}
                              </ul>
                            )}

                            {replyTo?.answerId === answer.id ? (
                              <form
                                onSubmit={(event) =>
                                  void submitComment(
                                    event,
                                    answer.id,
                                    replyTo.commentId,
                                  )
                                }
                                className="mt-4 rounded-md border border-rule bg-muted/30 p-3"
                              >
                                <p className="text-sm text-muted-foreground">
                                  回复 {replyTo.authorName}
                                </p>
                                <textarea
                                  value={
                                    commentDrafts[
                                      commentDraftKey(
                                        answer.id,
                                        replyTo.commentId,
                                      )
                                    ] ?? ""
                                  }
                                  onChange={(event) =>
                                    setCommentDrafts((current) => ({
                                      ...current,
                                      [commentDraftKey(
                                        answer.id,
                                        replyTo.commentId,
                                      )]: event.target.value,
                                    }))
                                  }
                                  rows={2}
                                  maxLength={200}
                                  required
                                  aria-label={`回复 ${replyTo.authorName} 的内容`}
                                  placeholder="写下你的回复…"
                                  className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-15 leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                                />
                                <div className="mt-2 flex flex-wrap items-center gap-2">
                                  <Button
                                    type="submit"
                                    size="sm"
                                    className="w-fit"
                                    disabled={
                                      commentSubmitting ===
                                        commentDraftKey(
                                          answer.id,
                                          replyTo.commentId,
                                        ) ||
                                      (
                                        commentDrafts[
                                          commentDraftKey(
                                            answer.id,
                                            replyTo.commentId,
                                          )
                                        ] ?? ""
                                      ).trim().length === 0
                                    }
                                  >
                                    {commentSubmitting ===
                                    commentDraftKey(
                                      answer.id,
                                      replyTo.commentId,
                                    )
                                      ? "发布中…"
                                      : "发布回复"}
                                  </Button>
                                  <Button
                                    type="button"
                                    variant="outline"
                                    size="sm"
                                    className="w-fit"
                                    onClick={() => setReplyTo(null)}
                                  >
                                    取消
                                  </Button>
                                </div>
                              </form>
                            ) : null}

                            <form
                              onSubmit={(event) =>
                                void submitComment(event, answer.id, null)
                              }
                              className="mt-4 flex flex-col gap-2"
                            >
                              <label
                                htmlFor={`comment-${answer.id}`}
                                className="text-sm text-muted-foreground"
                              >
                                写评论
                              </label>
                              <textarea
                                id={`comment-${answer.id}`}
                                value={
                                  commentDrafts[
                                    commentDraftKey(answer.id, null)
                                  ] ?? ""
                                }
                                onChange={(event) =>
                                  setCommentDrafts((current) => ({
                                    ...current,
                                    [commentDraftKey(answer.id, null)]:
                                      event.target.value,
                                  }))
                                }
                                rows={2}
                                maxLength={200}
                                required
                                aria-label={`评论 ${answer.authorName} 的回答`}
                                placeholder="补充一个追问，或指出回答里可以改进的地方…"
                                className="w-full rounded-md border border-input bg-background px-3 py-2 text-15 leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/30"
                              />
                              <div className="flex items-center justify-between text-sm text-muted-foreground">
                                <span>评论限 1~200 字，只支持文字</span>
                                <span
                                  className="tabular-nums"
                                  aria-live="polite"
                                >
                                  {
                                    (
                                      commentDrafts[
                                        commentDraftKey(answer.id, null)
                                      ] ?? ""
                                    ).length
                                  }{" "}
                                  / 200
                                </span>
                              </div>
                              <Button
                                type="submit"
                                size="sm"
                                className="w-fit"
                                disabled={
                                  commentSubmitting ===
                                    commentDraftKey(answer.id, null) ||
                                  (
                                    commentDrafts[
                                      commentDraftKey(answer.id, null)
                                    ] ?? ""
                                  ).trim().length === 0
                                }
                              >
                                {commentSubmitting ===
                                commentDraftKey(answer.id, null)
                                  ? "发布中…"
                                  : "发布评论"}
                              </Button>
                            </form>

                            {commentError ? (
                              <p
                                role="alert"
                                className="mt-3 flex items-start gap-2 text-15 text-destructive-ink"
                              >
                                <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                                {commentError}
                              </p>
                            ) : null}
                          </div>
                        ) : null}
                      </article>
                    );
                  })}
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
                className="mt-3 flex flex-col gap-3 rounded-xl border border-rule bg-card px-4 py-5 sm:px-6"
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

          <aside className="rounded-lg border border-rule bg-card p-4 text-sm leading-relaxed text-muted-foreground lg:sticky lg:top-[calc(var(--nav-h)+1.5rem)] lg:self-start">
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
