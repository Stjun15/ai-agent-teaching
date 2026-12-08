"use client";

/**
 * 论坛首页：三个分区 Tab（课程讨论 / 平台讨论 / 闲聊）+ 问题流 + 标签云 + 提问入口
 *
 * 交互口径参照知乎但保持本站的克制排版：问题是一行行的「标题 + 摘要 +
 * 数据」，不是一排卡片；排序只有「最新 / 热榜」两档，不做关注流 ——
 * 这个站点没有关注关系，硬做一个空壳反而是假功能。
 *
 * 所有正文用 React 文本渲染，不走 dangerouslySetInnerHTML：学生可以
 * 自由输入标题与正文，任何 HTML 都只会以字面量出现。图片只按 upload
 * 返回的 UUID 渲染，不接受用户填的 URL。
 */

import * as React from "react";
import Link from "next/link";
import {
  AlertTriangle,
  Image as ImageIcon,
  MessageCircle,
  RefreshCw,
  Search,
  ThumbsUp,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ApiError, apiGet, apiPost } from "@/lib/client-api";
import {
  forumDisplayTitle,
  forumExcerpt,
  forumRelativeTime,
} from "@/lib/forum-view";
import { isAbortError } from "@/lib/sse";
import { cn } from "@/lib/utils";
import {
  FORUM_AREAS,
  FORUM_AREA_LABELS,
  type ForumArea,
  type ForumListResponse,
  type ForumQuestionSummary,
} from "@/schemas";

import { ImagePicker } from "./image-picker";

type ListState =
  | { status: "loading" }
  | { status: "ready"; data: ForumListResponse }
  | { status: "error"; error: ApiError };

function toApiError(cause: unknown): ApiError {
  return cause instanceof ApiError
    ? cause
    : new ApiError(0, "NETWORK_ERROR", String(cause), true);
}

interface ModuleOption {
  id: string;
  name: string;
  order: number;
}

export interface ForumHomeProps {
  /** 当前讨论区；课程讨论区按讲分组。 */
  area: ForumArea;
  /** 从 /forum?module=<id> 进来时，只展示这一讲的讨论并让新提问归属该讲。 */
  activeModuleId?: string | null;
  /** 讲次 id → 讲名，由服务端从 wiki现读；专属帖的显示标题在这里拼。 */
  moduleNames?: Readonly<Record<string, string>>;
  /** 按 wiki 依赖顺序排列的讲次，课程讨论分组按这个顺序展示。 */
  modules?: readonly ModuleOption[];
}

export function ForumHome({
  area,
  activeModuleId = null,
  moduleNames = {},
  modules = [],
}: ForumHomeProps) {
  const [sort, setSort] = React.useState<"new" | "hot">("new");
  const [tag, setTag] = React.useState("");
  const [queryInput, setQueryInput] = React.useState("");
  const [query, setQuery] = React.useState("");
  const [state, setState] = React.useState<ListState>({ status: "loading" });
  const [attempt, setAttempt] = React.useState(0);

  const [composing, setComposing] = React.useState(false);
  const [draft, setDraft] = React.useState({
    title: "",
    body: "",
    tags: "",
    moduleId: activeModuleId ?? "",
  });
  const [imageIds, setImageIds] = React.useState<string[]>([]);
  const [submitting, setSubmitting] = React.useState(false);
  const [formError, setFormError] = React.useState("");
  const [notice, setNotice] = React.useState("");

  const load = React.useCallback(
    (signal: AbortSignal): Promise<void> => {
      const params = new URLSearchParams({ sort, area });
      if (activeModuleId) params.set("module", activeModuleId);
      if (tag) params.set("tag", tag);
      if (query) params.set("q", query);
      return apiGet<ForumListResponse>(
        `/api/forum?${params.toString()}`,
        signal,
      ).then(
        (data) => setState({ status: "ready", data }),
        (cause: unknown) => {
          if (isAbortError(cause)) return;
          setState({ status: "error", error: toApiError(cause) });
        },
      );
    },
    [sort, area, tag, query, activeModuleId],
  );

  React.useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load, attempt]);

  const submitQuestion = async (event: React.FormEvent) => {
    event.preventDefault();
    setFormError("");
    setNotice("");
    const tags = draft.tags
      .split(/[,，\s]+/)
      .map((value) => value.trim())
      .filter(Boolean)
      .slice(0, 5);

    // 课程讨论区的提问必须归属某一讲：否则学生以为发在本讲，
    // 实际在别的分区里找不到。平台/闲聊区不带讲次。
    const moduleId = area === "course" ? activeModuleId || draft.moduleId : "";
    if (area === "course" && !moduleId) {
      setFormError("请选择这一讲，再发布提问。");
      return;
    }

    setSubmitting(true);
    try {
      const result = await apiPost<{ question: ForumQuestionSummary }>(
        "/api/forum",
        {
          title: draft.title,
          body: draft.body,
          tags,
          moduleId: moduleId || null,
          area,
          imageIds,
        },
      );
      setDraft({
        title: "",
        body: "",
        tags: "",
        moduleId: activeModuleId ?? "",
      });
      setImageIds([]);
      setComposing(false);
      setNotice("提问已发布，回答会出现在问题详情里。");
      setSort("new");
      setTag("");
      setQuery("");
      setQueryInput("");
      setState((current) =>
        current.status === "ready"
          ? {
              status: "ready",
              data: {
                ...current.data,
                questions: [result.question, ...current.data.questions],
                total: current.data.total + 1,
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

  const questionRow = (question: ForumQuestionSummary) => (
    <article
      key={question.id}
      className="border-b border-rule py-5 first:border-t"
    >
      <Link
        href={`/forum/${question.id}`}
        className="text-[1.0625rem] leading-snug font-semibold text-foreground hover:text-primary-ink"
      >
        {forumDisplayTitle(question, moduleNames)}
      </Link>
      <p className="mt-2 line-clamp-2 text-15 leading-relaxed text-muted-foreground">
        {forumExcerpt(question.excerpt)}
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-muted-foreground">
        <span>{question.authorName}</span>
        <span>{forumRelativeTime(question.createdAt)}</span>
        <span className="inline-flex items-center gap-1">
          <MessageCircle className="size-3.5" />
          {question.answerCount} 回答
        </span>
        <span className="inline-flex items-center gap-1">
          <ThumbsUp className="size-3.5" />
          {question.upvotes}
        </span>
        {question.imageCount > 0 ? (
          <span className="inline-flex items-center gap-1">
            <ImageIcon className="size-3.5" />
            {question.imageCount} 图
          </span>
        ) : null}
        <span>{question.views} 浏览</span>
        {question.isSeed ? (
          <span className="rounded border border-rule px-1.5 py-0.5 text-xs">
            示例
          </span>
        ) : null}
      </div>
      {question.tags.length ? (
        <div className="mt-3 flex flex-wrap gap-2">
          {question.tags.map((item) => (
            <button
              key={item}
              type="button"
              onClick={() => setTag(item)}
              className="rounded-md bg-muted px-2 py-1 text-sm text-muted-foreground hover:bg-accent hover:text-accent-foreground"
            >
              {item}
            </button>
          ))}
        </div>
      ) : null}
    </article>
  );

  const groupedQuestions = () => {
    if (state.status !== "ready") return null;
    const byModule = new Map<string, ForumQuestionSummary[]>();
    for (const question of state.data.questions) {
      const key = question.moduleId ?? "";
      const list = byModule.get(key) ?? [];
      list.push(question);
      byModule.set(key, list);
    }
    const ordered = [...modules].sort((a, b) => a.order - b.order);
    const general = byModule.get("") ?? [];
    const rest = [...byModule.keys()]
      .filter((id) => id && !modules.some((module) => module.id === id))
      .sort();

    return (
      <>
        {/* 课程区里也有不带讲次的通用提问；它们不属于任何一讲，单独成组。 */}
        {general.length ? (
          <section className="mt-7 first:mt-0">
            <h3 className="border-b border-rule pb-2 text-base font-semibold">
              课程通用讨论
            </h3>
            {general.map(questionRow)}
          </section>
        ) : null}
        {ordered
          .filter((module) => (byModule.get(module.id)?.length ?? 0) > 0)
          .map((module) => (
            <section key={module.id} className="mt-7 first:mt-0">
              <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule pb-2">
                <h3 className="text-base font-semibold">{module.name}</h3>
                <Link
                  href={`/forum?module=${module.id}`}
                  className="text-sm text-muted-foreground hover:text-primary-ink"
                >
                  进入本节讨论区 →
                </Link>
              </div>
              {(byModule.get(module.id) ?? []).map(questionRow)}
            </section>
          ))}
        {rest.map((id) => (
          <section key={id} className="mt-7 first:mt-0">
            <h3 className="border-b border-rule pb-2 text-base font-semibold">
              {moduleNames[id] ?? id}
            </h3>
            {(byModule.get(id) ?? []).map(questionRow)}
          </section>
        ))}
      </>
    );
  };

  return (
    <>
      {/* 三个分区是页面级视图：链接保留 URL 语义，浏览器可前进后退。 */}
      <div
        className="mb-5 flex items-center gap-1 overflow-x-auto border-b border-rule"
        role="tablist"
        aria-label="讨论区"
      >
        {FORUM_AREAS.map((item) => {
          const selected = area === item && !activeModuleId;
          return (
            <Link
              key={item}
              href={`/forum?area=${item}`}
              role="tab"
              aria-selected={selected}
              scroll={false}
              className={cn(
                "-mb-px shrink-0 border-b-2 px-4 py-2.5 text-15 transition-colors",
                selected
                  ? "border-primary font-medium text-primary-ink"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {FORUM_AREA_LABELS[item]}
            </Link>
          );
        })}
      </div>

      {activeModuleId ? (
        <div className="mb-4">
          <Link
            href="/forum?area=course"
            className="inline-flex items-center gap-1.5 text-15 text-muted-foreground hover:text-primary-ink"
          >
            ← 返回课程讨论区
          </Link>
        </div>
      ) : null}
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_248px]">
        <div className="min-w-0">
          <div className="flex flex-col gap-3 border-b border-rule pb-4 sm:flex-row sm:items-center sm:justify-between">
            <div
              className="flex items-center gap-1"
              role="tablist"
              aria-label="问题排序"
            >
              {(["new", "hot"] as const).map((value) => (
                <button
                  key={value}
                  type="button"
                  role="tab"
                  aria-selected={sort === value}
                  onClick={() => setSort(value)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-15 transition-colors",
                    sort === value
                      ? "bg-accent font-medium text-accent-foreground"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {value === "new" ? "最新" : "热榜"}
                </button>
              ))}
              {tag ? (
                <button
                  type="button"
                  onClick={() => setTag("")}
                  className="ml-2 rounded-md border border-rule px-2.5 py-1 text-sm text-muted-foreground hover:text-foreground"
                >
                  标签：{tag} ×
                </button>
              ) : null}
              <Button
                type="button"
                size="sm"
                className="sm:ml-3"
                onClick={() => {
                  setComposing((value) => !value);
                  setFormError("");
                }}
              >
                {composing ? "收起" : "提问"}
              </Button>
            </div>

            <form
              className="flex w-full gap-2 sm:w-64"
              onSubmit={(event) => {
                event.preventDefault();
                setQuery(queryInput.trim());
              }}
            >
              <Input
                value={queryInput}
                onChange={(event) => setQueryInput(event.target.value)}
                placeholder="搜索问题、标签"
                aria-label="搜索论坛问题"
                className="h-9"
              />
              <Button
                type="submit"
                variant="outline"
                size="sm"
                aria-label="搜索"
              >
                <Search />
              </Button>
            </form>
          </div>

          {notice ? (
            <p className="mt-4 rounded-md border border-rule bg-accent px-4 py-3 text-15 text-accent-foreground">
              {notice}
            </p>
          ) : null}

          {composing ? (
            <form
              onSubmit={submitQuestion}
              className="mt-5 flex flex-col gap-4 rounded-lg border border-border bg-card p-5"
            >
              <div>
                <label
                  htmlFor="forum-title"
                  className="block text-15 font-medium"
                >
                  问题标题
                </label>
                <Input
                  id="forum-title"
                  value={draft.title}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      title: event.target.value,
                    }))
                  }
                  placeholder="一句话说清你卡在哪里"
                  maxLength={120}
                  required
                  className="mt-2"
                />
              </div>
              <div>
                <label
                  htmlFor="forum-body"
                  className="block text-15 font-medium"
                >
                  问题描述
                </label>
                <textarea
                  id="forum-body"
                  value={draft.body}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      body: event.target.value,
                    }))
                  }
                  placeholder="写下你试过什么、期望什么、实际发生了什么"
                  maxLength={4000}
                  rows={4}
                  required
                  className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-15 leading-relaxed outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40"
                />
              </div>
              {area === "course" && !activeModuleId ? (
                <div>
                  <label
                    htmlFor="forum-module"
                    className="block text-15 font-medium"
                  >
                    归属讲次
                  </label>
                  <select
                    id="forum-module"
                    value={draft.moduleId}
                    onChange={(event) =>
                      setDraft((current) => ({
                        ...current,
                        moduleId: event.target.value,
                      }))
                    }
                    required
                    className="mt-2 w-full rounded-md border border-input bg-background px-3 py-2 text-15 outline-none focus-visible:border-ring"
                  >
                    <option value="">请选择这一讲</option>
                    {modules.map((module) => (
                      <option key={module.id} value={module.id}>
                        {module.order}. {module.name}
                      </option>
                    ))}
                  </select>
                </div>
              ) : null}
              <div>
                <label
                  htmlFor="forum-tags"
                  className="block text-15 font-medium"
                >
                  标签（最多 5 个，逗号或空格分隔）
                </label>
                <Input
                  id="forum-tags"
                  value={draft.tags}
                  onChange={(event) =>
                    setDraft((current) => ({
                      ...current,
                      tags: event.target.value,
                    }))
                  }
                  placeholder="提示词, Agent, 排错"
                  className="mt-2"
                />
              </div>
              <div>
                <p className="mb-2 text-15 font-medium">附图（可选）</p>
                <ImagePicker
                  images={imageIds}
                  onChange={setImageIds}
                  onError={setFormError}
                  disabled={submitting}
                />
              </div>
              {formError ? (
                <p className="flex items-start gap-2 text-15 text-destructive-ink">
                  <AlertTriangle className="mt-0.5 size-4 shrink-0" />
                  {formError}
                </p>
              ) : null}
              <div className="flex gap-2">
                <Button type="submit" size="sm" disabled={submitting}>
                  {submitting ? "发布中…" : "发布提问"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setComposing(false);
                    setFormError("");
                  }}
                >
                  取消
                </Button>
              </div>
            </form>
          ) : null}

          <div className="mt-1">
            {state.status === "loading" ? (
              <p className="py-10 text-15 text-muted-foreground">
                正在加载讨论…
              </p>
            ) : null}

            {state.status === "error" ? (
              <div className="flex max-w-xl flex-col gap-3 py-10">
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

            {state.status === "ready" && state.data.questions.length === 0 ? (
              <div className="py-12">
                <p className="text-base font-medium">这里还没有匹配的讨论</p>
                <p className="mt-2 text-15 text-muted-foreground">
                  换个关键词，或者成为第一个提问的人。
                </p>
              </div>
            ) : null}

            {state.status === "ready"
              ? area === "course" && !activeModuleId
                ? groupedQuestions()
                : state.data.questions.map(questionRow)
              : null}
          </div>
        </div>

        <aside className="flex flex-col gap-6 lg:sticky lg:top-[calc(var(--nav-h)+1.5rem)] lg:self-start">
          <div className="rounded-lg border border-rule bg-card p-4">
            <p className="text-15 font-semibold">热门标签</p>
            {state.status === "ready" ? (
              <div className="mt-3 flex flex-wrap gap-2">
                {state.data.tags.map((item) => (
                  <button
                    key={item.name}
                    type="button"
                    onClick={() => setTag(item.name === tag ? "" : item.name)}
                    className={cn(
                      "rounded-md px-2 py-1 text-sm transition-colors",
                      item.name === tag
                        ? "bg-accent font-medium text-accent-foreground"
                        : "bg-muted text-muted-foreground hover:bg-accent hover:text-accent-foreground",
                    )}
                  >
                    {item.name} · {item.count}
                  </button>
                ))}
              </div>
            ) : (
              <p className="mt-3 text-sm text-muted-foreground">加载中…</p>
            )}
          </div>

          <div className="text-sm leading-relaxed text-muted-foreground">
            <p className="text-15 font-semibold text-foreground">提问须知</p>
            <ul className="mt-3 flex list-disc flex-col gap-2 pl-4">
              <li>标题写清具体症状，别只写「求助」。</li>
              <li>描述里附上你试过的步骤和报错信息，可加最多 3 张截图。</li>
              <li>回答限 1~300 字，先给结论，再给可复现的步骤。</li>
              <li>课程讨论按讲分组；你的提问与回答会真实保存。</li>
            </ul>
          </div>
        </aside>
      </div>
    </>
  );
}
