"use client";

/**
 * 复刻页的讲义书脊抽屉。
 *
 * 为什么讲义要离开主流程
 * ----------------------
 * 交接文档定下的方向：讲义是「书脊里的抽屉」，不是主流程里的一张卡。
 * 学生动手时讲义只占一条把手的空间；要看时从右侧滑出来，看完合上。
 * 抽屉是 fixed 定位，不参与布局 —— 开合前后纸面高度一个像素都不跳。
 *
 * 桌面（lg+）：视口右缘一条竖排「讲义」书脊把手，点开 480px 右抽屉。
 * 1440 视口下纸面右缘与视口右缘几乎重合，把手读起来就是贴着纸的书签；
 * 更宽的视口里它悬在星空留白上，仍然是「从这一页伸出来的」。
 * 移动端（< md）：把手不显示，用主流程里的「讲义」行打开底部抽屉
 * —— 同一个组件，滑入方向由 CSS 变量在断点处翻转（见 globals.css）。
 *
 * 焦点与滚动纪律
 * --------------
 * - Esc 关闭；打开时焦点进抽屉的关闭按钮，关闭后焦点回书脊把手；
 * - 打开期间锁定 body 滚动，抽屉内滚动不会把背景页一起拽动；
 * - 抽屉内只有一层滚动（正文），TOC 点击在容器内平滑跳转 —— 不新增嵌套滚动。
 */

import { useEffect, useMemo, useRef } from "react";
import { AlertTriangle, FileText, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { MarkdownView } from "@/components/chat/markdown-view";

interface TocItem {
  text: string;
  slug: string;
}

export function ReplicaLessonDrawer({
  open,
  onOpenChange,
  phaseTitle,
  content,
  error,
  loading,
  onRetry,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  phaseTitle: string;
  content: string | null;
  error: string | null;
  loading: boolean;
  onRetry: () => void;
}) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const spineRef = useRef<HTMLButtonElement>(null);
  const bodyRef = useRef<HTMLDivElement>(null);

  /** 从 wiki markdown 提取 h2 标题生成目录 —— slug 规则与 MarkdownView 的标题 id 一致。 */
  const tocItems = useMemo<TocItem[]>(() => {
    if (!content) return [];
    const items: TocItem[] = [];
    for (const line of content.split("\n")) {
      const match = line.match(/^##\s+(.+)$/);
      if (!match) continue;
      const text = match[1].trim();
      const slug = text
        .toLowerCase()
        .replace(/[^\w\u4e00-\u9fff]+/g, "-")
        .replace(/^-+|-+$/g, "")
        .slice(0, 80);
      if (slug) items.push({ text, slug });
    }
    return items;
  }, [content]);

  // 打开时：锁背景滚动、焦点进抽屉、挂 Esc；关闭时归还焦点给书脊把手。
  useEffect(() => {
    if (!open) return;
    const spine = spineRef.current;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const raf = requestAnimationFrame(() => closeRef.current?.focus());
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onOpenChange(false);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      cancelAnimationFrame(raf);
      document.removeEventListener("keydown", onKeyDown);
      spine?.focus();
    };
  }, [open, onOpenChange]);

  // 换阶段重开抽屉时把滚动归零，不停在上一个阶段读到的地方。
  useEffect(() => {
    if (!open) return;
    bodyRef.current?.scrollTo({ top: 0 });
  }, [open, content]);

  const scrollToHeading = (slug: string) => {
    const container = bodyRef.current;
    if (!container) return;
    const el = container.querySelector(
      `#${CSS.escape(slug)}`,
    ) as HTMLElement | null;
    if (!el) return;
    container.scrollTo({
      top:
        el.getBoundingClientRect().top -
        container.getBoundingClientRect().top +
        container.scrollTop -
        8,
      behavior: "smooth",
    });
  };

  return (
    <>
      {/* 书脊把手：lg+ 常驻，任何滚动位置都能翻开讲义。
          定位：顶栏是 `sticky top-0`、高度即 --nav-h，把手从 --nav-h 往下
          1.5rem 起算 —— 原来是量出来的 `top-[30%]`，随视口高度漂移，短屏会
          贴到顶栏上、长屏又掉到正文中间。窄屏（< lg）把手不渲染，讲义从阶段卡
          标题行的「讲义」按钮打开，落成底部抽屉（见文件头注释）。
          z 层级（自低到高）：页内 sticky 10 → 吸底操作条 20 → 顶栏 / 本把手 30
          → 悬浮球与悬浮面板 50 → 讲义抽屉 60。把手与顶栏同为 30，但起点在
          --nav-h 之下、两者不可能相交；与吸底操作条也不相交（右缘上部 vs 底部）。 */}
      <button
        ref={spineRef}
        type="button"
        onClick={() => onOpenChange(true)}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label="打开本阶段讲义"
        className="fixed top-[calc(var(--nav-h)+1.5rem)] right-0 z-30 hidden flex-col items-center rounded-l-lg border border-r-0 border-rule bg-card/90 px-1.5 py-3 text-sm text-muted-foreground shadow-sm backdrop-blur transition-colors hover:bg-muted hover:text-foreground lg:flex"
      >
        <FileText className="size-3" aria-hidden />
        <span className="mt-1 flex flex-col leading-4">
          <span>讲</span>
          <span>义</span>
        </span>
      </button>

      {open ? (
        <div className="fixed inset-0 z-[60]">
          <div
            aria-hidden
            onClick={() => onOpenChange(false)}
            className="replica-fade-in absolute inset-0 bg-foreground/25"
          />
          {/* 桌面：右抽屉 480px；< md：底部抽屉 85vh（方向由 CSS 变量翻转）。 */}
          <div
            role="dialog"
            aria-modal="true"
            aria-label={`阶段讲义：${phaseTitle}`}
            className="replica-drawer-in absolute inset-y-0 right-0 flex w-full max-w-[480px] flex-col border-l border-rule bg-card shadow-2xl max-md:inset-x-0 max-md:top-auto max-md:h-[85vh] max-md:max-w-none max-md:rounded-t-2xl max-md:border-t max-md:border-l-0"
          >
            <header className="flex shrink-0 items-center gap-2 border-b border-rule/60 px-4 py-2.5">
              <FileText className="size-4 shrink-0 text-muted-foreground" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-base font-semibold">
                  本阶段详细讲义
                </p>
                <p className="truncate text-sm text-muted-foreground">
                  {phaseTitle}
                  {content
                    ? ` · 约 ${(content.length / 10000).toFixed(1)} 万字`
                    : ""}
                </p>
              </div>
              <button
                ref={closeRef}
                type="button"
                onClick={() => onOpenChange(false)}
                aria-label="关闭讲义"
                className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
              >
                <X className="size-4" />
              </button>
            </header>

            {tocItems.length > 0 ? (
              <nav
                aria-label="讲义目录"
                className="flex shrink-0 gap-1.5 overflow-x-auto border-b border-rule/60 px-4 py-2"
              >
                {tocItems.map((item, i) => (
                  <button
                    key={`${i}-${item.slug}`}
                    type="button"
                    onClick={() => scrollToHeading(item.slug)}
                    className="shrink-0 rounded-full border border-rule bg-background px-2.5 py-1 text-sm text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
                  >
                    {item.text}
                  </button>
                ))}
              </nav>
            ) : null}

            {loading ? (
              <div className="flex flex-1 items-center justify-center gap-2 text-sm text-muted-foreground">
                <span className="size-4 animate-spin rounded-full border-2 border-primary border-t-transparent" />
                正在加载讲义…
              </div>
            ) : error ? (
              <div className="flex flex-1 flex-col items-center justify-center gap-2 px-6 text-sm text-danger-ink">
                <span className="flex items-center gap-2">
                  <AlertTriangle className="size-4" />
                  讲义加载失败：{error}
                </span>
                <Button variant="outline" size="sm" onClick={onRetry}>
                  重试
                </Button>
              </div>
            ) : content ? (
              <div
                ref={bodyRef}
                className="prose prose-sm dark:prose-invert min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 py-3.5 max-md:px-4 [&_h2]:text-[1.15rem] [&_h2]:font-semibold [&_h3]:text-[1.02rem] [&_h3]:font-semibold [&_li]:text-[clamp(14.5px,1.6vw,15.5px)] [&_p]:text-[clamp(14.5px,1.6vw,15.5px)] [&_pre]:text-sm [&_table]:text-sm"
              >
                <MarkdownView source={content} />
              </div>
            ) : null}
          </div>
        </div>
      ) : null}
    </>
  );
}
