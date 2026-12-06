"use client";

/**
 * FloatingChatBot —— 独立于教学对话的悬浮 AI 助教（多会话版）
 *
 * 数据隔离
 * -------
 * - 消息存在 useFloatingChatStore，与教学主对话（useSessionStore）完全隔离
 * - 多会话：支持新建/切换/删除历史对话
 * - 持久化到 localStorage（key: "ai-teaching:floating-chat"），刷新后恢复
 * - 自助 SSE：直接调 handleSSE，不走 useChatStream（后者绑定教学 Store）
 *
 * 交互
 * ----
 * - 右下角悬浮球（Bot 图标），点击展开 380×480 的聊天面板
 * - 面板内两种视图：对话视图 / 历史记录视图
 * - Enter 发送、Shift+Enter 换行
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePathname } from "next/navigation";
import {
  AlertTriangle,
  ArrowLeft,
  Bot,
  Check,
  CircleCheck,
  Copy,
  CornerDownLeft,
  GripVertical,
  History,
  Loader2,
  Maximize2,
  MessageCircle,
  MessageSquarePlus,
  Minimize2,
  ShieldCheck,
  Trash2,
  X,
} from "lucide-react";

import { MarkdownView } from "@/components/chat/markdown-view";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { ApiError } from "@/lib/client-api";
import {
  submitValidation,
  type ValidationPipelineStep,
} from "@/lib/submit-validation";
import { cn } from "@/lib/utils";
import { randomUuid } from "@/lib/uuid";
import {
  normalizeIssue,
  normalizeSuggestion,
  type ValidateResponse,
} from "@/lib/validation-response";
import { getCollectedFiles } from "@/lib/collect-student-code";
import { handleSSE, isAbortError, SSEHttpError } from "@/lib/sse";
import { parsePhaseIndex, VERIFY_RULES } from "@/lib/verify-rules";
import { REVIEW_THREAD } from "@/stores/floating-chat";
import { useCodeStore } from "@/stores";
import {
  toAgentHistory,
  useFloatingChatStore,
  type FloatingMessage,
  type FloatingSession,
} from "@/stores/floating-chat";

/** 面板宽度：桌面固定 380px；窄屏由 --panel-w 的 min() 吃满视口减边距（见面板 style）。 */
const PANEL_WIDTH = 380;
const PANEL_HEIGHT = 480;
/** 拖动边界与视口边缘的留隙。 */
const PANEL_EDGE_GAP = 8;
/** 全屏切换事件：detail 携带当前全屏态，按钮据此换图标。 */
const PANEL_TOGGLE_SIZE_EVENT = "floating-panel:toggle-size";

const SUGGESTED_QUESTIONS = [
  "什么是 Vibe Coding？",
  "MCP 和普通 API 有什么区别？",
  "怎么开始复刻教学平台？",
  "RAG 是怎么工作的？",
  "System Prompt 怎么写才有效？",
];

/**
 * 「客户端是否已 hydrate」的订阅：没有外部事件源，快照恒定。
 *
 * 服务端快照为 false、客户端快照为 true —— 服务端与首次 hydrate 渲染因此
 * 一致（悬浮球先占位隐藏），挂载后自动切到真实坐标，不需要在 effect 里
 * setState（React 19 的 set-state-in-effect 规则）。
 */
const subscribeNoop = () => () => {};

type PanelView = "chat" | "history";
type PanelMode = "chat" | "agent";

const BUBBLE_SIZE = 56;

export function FloatingChatBot() {
  const pathname = usePathname();
  const isReplicaPage = pathname.startsWith("/learn/platform-replica");

  const [open, setOpen] = useState(false);
  const [view, setView] = useState<PanelView>("chat");
  const [mode, setMode] = useState<PanelMode>("chat");
  const [text, setText] = useState("");
  const inputRef = useRef<HTMLTextAreaElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const abortRef = useRef<AbortController | null>(null);
  const mountedRef = useRef(true);

  // --- 拖动 ----
  const hydrated = useSyncExternalStore(
    subscribeNoop,
    () => true,
    () => false,
  );

  // 页面验收区的「去悬浮球验收」按钮会派发这个事件：开球 + 切到验收 Tab。
  useEffect(() => {
    const onOpenAcceptance = () => {
      setOpen(true);
      setView("chat");
      setMode("agent");
    };
    window.addEventListener(
      "replica:open-acceptance",
      onOpenAcceptance as EventListener,
    );
    return () =>
      window.removeEventListener(
        "replica:open-acceptance",
        onOpenAcceptance as EventListener,
      );
  }, []);

  /**
   * 悬浮球坐标：`null` = 还没被拖过，停在默认停靠位（由 CSS 类决定，随断点
   * 切换）；拖过一次才记坐标，改由内联 left/top 接管。
   *
   * 原来在初始化时用 window.innerWidth/innerHeight 算死坐标：视口一变就停在
   * 旧位置，窄屏还正好压在复刻页的吸底操作条上。默认位交给类之后，位置跟着
   * 断点走，不需要 JS 读视口。
   */
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);

  const dragRef = useRef({
    dragging: false,
    startX: 0,
    startY: 0,
    startPosX: 0,
    startPosY: 0,
    moved: false,
  });

  // pointer capture 的 try/catch：合成事件（自动化测试）的 pointerId 没有
  // 活动指针会抛 NotFoundError——不能让它中断拖动/拉动流程。
  const capturePointer = (el: HTMLElement, pointerId: number) => {
    try {
      el.setPointerCapture(pointerId);
    } catch {
      /* 无活动指针时忽略（真实指针不会发生） */
    }
  };
  const releasePointer = (el: HTMLElement, pointerId: number) => {
    try {
      el.releasePointerCapture(pointerId);
    } catch {
      /* 同上 */
    }
  };

  const onPointerDown = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      // 起点取当前 rect：默认停靠位由类决定，state 里没有坐标可读。
      const rect = e.currentTarget.getBoundingClientRect();
      dragRef.current = {
        dragging: true,
        startX: e.clientX,
        startY: e.clientY,
        startPosX: rect.left,
        startPosY: rect.top,
        moved: false,
      };
      capturePointer(e.target as HTMLElement, e.pointerId);
    },
    [],
  );

  const onPointerMove = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      if (!dragRef.current.dragging) return;
      const dx = e.clientX - dragRef.current.startX;
      const dy = e.clientY - dragRef.current.startY;
      // 3px 以内算抖动：不接管定位，纯点击不会把默认停靠位改写成内联坐标。
      if (!dragRef.current.moved && Math.abs(dx) <= 3 && Math.abs(dy) <= 3) {
        return;
      }
      dragRef.current.moved = true;
      // 实时跟随：直写 DOM（同面板拖动），完全跟手；pointerup 才落 state。
      const bubble = e.currentTarget;
      const x = Math.min(
        Math.max(0, dragRef.current.startPosX + dx),
        window.innerWidth - BUBBLE_SIZE,
      );
      const y = Math.min(
        Math.max(0, dragRef.current.startPosY + dy),
        window.innerHeight - BUBBLE_SIZE,
      );
      // 定位从类切到内联：类里的 right/bottom 必须显式让位 —— 宽高固定时
      // left+right 同时生效会按书写方向忽略其中一边，行为不可靠。
      bubble.style.right = "auto";
      bubble.style.bottom = "auto";
      bubble.style.left = `${x}px`;
      bubble.style.top = `${y}px`;
    },
    [],
  );

  const onPointerUp = useCallback(
    (e: React.PointerEvent<HTMLButtonElement>) => {
      dragRef.current.dragging = false;
      releasePointer(e.target as HTMLElement, e.pointerId);
      // 拖动结束落 state（React style prop 接管，重渲染不回弹）。
      // 没动过（纯点击）不落 state：默认停靠位继续由类接管，窄屏才不会被
      // parseFloat("") || 0 甩到左上角。
      if (!dragRef.current.moved) return;
      const bubble = e.currentTarget;
      setPos({
        x: parseFloat(bubble.style.left) || 0,
        y: parseFloat(bubble.style.top) || 0,
      });
    },
    [],
  );

  // --- 面板拖动 + 放大 ----
  // 面板默认贴右下角（与气泡一致的视觉锚点）；拖过之后记住位置。
  // enlarged 只切高度档位（480/640），宽度保持 --panel-w 的断点逻辑。
  // --- 面板拖动 + 全屏 ----
  // 面板默认贴右下角（与气泡一致的视觉锚点）；拖过之后记住位置。
  // 全屏态吃满视口，拖动停用。
  const [panelPos, setPanelPos] = useState<{ x: number; y: number } | null>(
    null,
  );
  /** 用户拉动（resize）后的面板尺寸；null = 未拉动过（走默认 380×480）。 */
  const [panelSize, setPanelSize] = useState<{ w: number; h: number } | null>(
    null,
  );
  const panelDragRef = useRef({
    dragging: false,
    startX: 0,
    startY: 0,
    originX: 0,
    originY: 0,
  });

  // 标题栏全屏按钮（子组件拿不到这里的 state）→ 事件解耦，与
  // replica:open-acceptance 同款既有模式。事件协议：
  //   按钮 → 普通 Event（无 detail）=「请翻转」；面板翻转后 → CustomEvent
  //   带 detail =「当前态是 X」的回传，只给按钮换图标。回传事件必须被面板
  //   监听器忽略（instanceof CustomEvent 检查）—— 否则 Esc 路径的
  //   setEnlarged(false) 会被面板再翻转一次，状态弹回、永远退不出全屏
  //   （Playwright 实测抓到的真 bug）。
  const [enlarged, setEnlargedState] = useState(false);
  // 全屏态广播到 DOM（data 属性）：按钮/键盘钩子读真值，不经事件时序猜测。
  useEffect(() => {
    document.body.dataset.panelEnlarged = enlarged ? "true" : "false";
    return () => {
      delete document.body.dataset.panelEnlarged;
    };
  }, [enlarged]);
  useEffect(() => {
    const onToggleSize = (e: Event) => {
      // detail = 状态回传（来自 setEnlarged），不翻转；无 detail = 按钮请求。
      if (e instanceof CustomEvent) return;
      setEnlargedState((prev) => !prev);
    };
    window.addEventListener(
      PANEL_TOGGLE_SIZE_EVENT,
      onToggleSize as EventListener,
    );
    return () =>
      window.removeEventListener(
        PANEL_TOGGLE_SIZE_EVENT,
        onToggleSize as EventListener,
      );
  }, []);
  const setEnlarged = useCallback((next: boolean) => {
    setEnlargedState(next);
    window.dispatchEvent(
      new CustomEvent(PANEL_TOGGLE_SIZE_EVENT, { detail: { enlarged: next } }),
    );
  }, []);
  // 全屏态按 Escape 退出（拖动/普通态不受影响）。
  useEffect(() => {
    if (!enlarged) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setEnlarged(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [enlarged, setEnlarged]);

  const onPanelPointerDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // 只响应标题栏抓手；交互元素与 resize 把手不受影响。
      if (
        (e.target as HTMLElement).closest(
          "button, textarea, input, a, [data-panel-resize-grip]",
        )
      )
        return;
      const rect = (e.currentTarget as HTMLElement).getBoundingClientRect();
      panelDragRef.current = {
        dragging: true,
        startX: e.clientX,
        startY: e.clientY,
        originX: rect.left,
        originY: rect.top,
      };
      capturePointer(e.currentTarget as HTMLElement, e.pointerId);
    },
    [],
  );

  const onPanelPointerMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!panelDragRef.current.dragging) return;
      const dx = e.clientX - panelDragRef.current.startX;
      const dy = e.clientY - panelDragRef.current.startY;
      // 实时跟随：直写 DOM（跳过 React 渲染管线——每次 move setState 会
      // 因面板子树重渲染产生明显延迟），pointerup 时才把最终位置落 state。
      const panel = e.currentTarget;
      const x = Math.min(
        Math.max(PANEL_EDGE_GAP, panelDragRef.current.originX + dx),
        window.innerWidth - PANEL_WIDTH - PANEL_EDGE_GAP,
      );
      const y = Math.min(
        Math.max(PANEL_EDGE_GAP, panelDragRef.current.originY + dy),
        window.innerHeight - PANEL_HEIGHT + PANEL_EDGE_GAP,
      );
      panel.style.left = `${x}px`;
      panel.style.top = `${y}px`;
      panel.style.right = "auto";
      panel.style.bottom = "auto";
    },
    [],
  );

  const onPanelPointerUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // resize 把手上的 up 属于拉动手势，面板拖动不处理（不依赖事件顺序，
      // 直接按目标判断）。
      if ((e.target as HTMLElement).closest("[data-panel-resize-grip]")) return;
      panelDragRef.current.dragging = false;
      releasePointer(e.currentTarget as HTMLElement, e.pointerId);
      // 拖动结束才走 React state（供重渲染与全屏切换恢复使用）。
      const panel = e.currentTarget;
      setPanelPos({
        x: parseFloat(panel.style.left) || 0,
        y: parseFloat(panel.style.top) || 0,
      });
    },
    [],
  );

  // --- 面板拉动（resize）：左下角把手改变宽高，同款实时直写 DOM 模式 ----
  const MIN_PANEL_W = 300;
  const MIN_PANEL_H = 400;
  const panelResizeRef = useRef({
    resizing: false,
    startX: 0,
    startY: 0,
    originW: 0,
    originH: 0,
    originX: 0,
    originY: 0,
    /** move 落定的最终尺寸——up 落 state 的数据源（不读 rect，免时序竞态）。 */
    lastW: undefined as number | undefined,
    lastH: undefined as number | undefined,
  });

  const onPanelResizeDown = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      e.stopPropagation();
      const panel = e.currentTarget.parentElement;
      if (!panel) return;
      const rect = panel.getBoundingClientRect();
      panelResizeRef.current = {
        resizing: true,
        startX: e.clientX,
        startY: e.clientY,
        originW: rect.width,
        originH: rect.height,
        originX: rect.left,
        originY: rect.top,
        lastW: undefined,
        lastH: undefined,
      };
      capturePointer(e.currentTarget as HTMLElement, e.pointerId);
    },
    [],
  );

  const onPanelResizeMove = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (!panelResizeRef.current.resizing) return;
      // 隔离手势：不许冒泡到面板的拖动 move（两套直写互相覆盖）。
      e.stopPropagation();
      // 左下角把手：向左拉变宽、向下拉变高（面板右上角锚定不动）。
      const dw = panelResizeRef.current.startX - e.clientX;
      const dh = e.clientY - panelResizeRef.current.startY;
      const panel = (e.currentTarget as HTMLElement).parentElement;
      if (!panel) return;
      const w = Math.min(
        Math.max(MIN_PANEL_W, panelResizeRef.current.originW + dw),
        window.innerWidth - PANEL_EDGE_GAP - panelResizeRef.current.originX,
      );
      const h = Math.min(
        Math.max(MIN_PANEL_H, panelResizeRef.current.originH + dh),
        window.innerHeight - PANEL_EDGE_GAP - panelResizeRef.current.originY,
      );
      // 实时直写（与拖动同款）：width 走内联样式覆盖 --panel-w。
      panel.style.width = `${w}px`;
      panel.style.height = `${h}px`;
      // 收尾数据源：up 不再读 rect（时序不可控），直接用 move 落定的值。
      panelResizeRef.current.lastW = w;
      panelResizeRef.current.lastH = h;
    },
    [],
  );

  const onPanelResizeUp = useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      // 阻断冒泡：面板的拖动 pointerup 会误处理 resize 的收尾（把手在面板
      // 内部，up 冒泡上去会把 panelPos 设成 NaN→0，重渲染覆盖回默认尺寸）。
      e.stopPropagation();
      panelResizeRef.current.resizing = false;
      releasePointer(e.currentTarget as HTMLElement, e.pointerId);
      const panel = (e.currentTarget as HTMLElement).parentElement;
      if (!panel) return;
      // 拉动结束落 state（供全屏切换退出后恢复用户拉好的尺寸）。
      // 数据源 = move 落定的 ref 值；没 move 过（纯点击）不更新。
      const { lastW, lastH } = panelResizeRef.current;
      if (lastW !== undefined && lastH !== undefined) {
        setPanelSize({ w: Math.round(lastW), h: Math.round(lastH) });
      }
    },
    [],
  );

  const store = useFloatingChatStore;
  const activeSessionId = useFloatingChatStore((s) => s.activeSessionId);
  const sessions = useFloatingChatStore((s) => s.sessions);
  const sessionOrder = useFloatingChatStore((s) => s.sessionOrder);
  const status = useFloatingChatStore((s) => s.status);

  const activeSession = activeSessionId ? sessions[activeSessionId] : undefined;
  const messages = activeSession?.messages ?? [];

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortRef.current?.abort();
    };
  }, []);

  const getActiveHistory = useCallback((): FloatingMessage[] => {
    const id = store.getState().activeSessionId;
    if (!id) return [];
    return store.getState().sessions[id]?.messages ?? [];
  }, [store]);

  const handleSend = useCallback(
    async (contentOverride?: string) => {
      const trimmed = (contentOverride ?? text).trim();
      if (trimmed === "" || status === "streaming") return;

      if (!contentOverride) setText("");
      const controller = new AbortController();
      abortRef.current = controller;

      store.getState().beginTurn(trimmed);

      try {
        await handleSSE(
          "/api/chat",
          {
            content: trimmed,
            history: buildHistory(getActiveHistory()),
            // 悬浮球只在复刻页出现：把模块带进请求，答疑会读这一讲的教材。
            moduleId: "platform-replica",
            phaseContext: buildPhaseContext(),
            // 学生点过「附带项目代码」后，把采集的项目文件随请求转发 ——
            // 服务端的 verify_phase 工具据此跑自动核验。
            collectedFiles: getCollectedFiles() ?? undefined,
          },
          (event) => {
            if (!mountedRef.current) return;
            switch (event.type) {
              case "token":
                store
                  .getState()
                  .appendToken(event.data.content, event.data.messageId);
                return;
              case "done":
                store.getState().completeTurn(event.data.messageId);
                return;
              case "error":
                store.getState().failTurn(event.data.message);
                return;
            }
          },
          {
            signal: controller.signal,
            onInvalidFrame: () => {},
          },
        );

        if (mountedRef.current && store.getState().status === "streaming") {
          store.getState().completeTurn("");
        }
      } catch (error) {
        if (!mountedRef.current) return;
        if (isAbortError(error)) {
          store.getState().abortTurn();
          return;
        }
        const msg =
          error instanceof SSEHttpError
            ? error.message
            : "网络异常，请稍后重试";
        store.getState().failTurn(msg);
      } finally {
        abortRef.current = null;
      }
    },
    [text, status, store, getActiveHistory],
  );

  const handleAbort = useCallback(() => {
    abortRef.current?.abort();
  }, []);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  const handleNewSession = useCallback(() => {
    abortRef.current?.abort();
    store.getState().createSession();
    setView("chat");
  }, [store]);

  const handleSwitchSession = useCallback(
    (sessionId: string) => {
      store.getState().switchSession(sessionId);
      setView("chat");
    },
    [store],
  );

  const handleDeleteSession = useCallback(
    (sessionId: string, e: React.MouseEvent) => {
      e.stopPropagation();
      store.getState().deleteSession(sessionId);
    },
    [store],
  );

  const handleOpen = useCallback(() => {
    if (dragRef.current.moved) return;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        store.getState().ensureSession();
        setView("chat");
      }
      return next;
    });
  }, [store]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el || !open || view !== "chat" || mode !== "chat") return;
    el.scrollTop = el.scrollHeight;
  }, [messages.length, open, view, mode]);

  useEffect(() => {
    if (open && view === "chat" && mode === "chat") inputRef.current?.focus();
  }, [open, view, mode]);

  if (!isReplicaPage) return null;

  return (
    <>
      <button
        type="button"
        aria-label={open ? "关闭对话" : "打开 AI 对话"}
        onClick={handleOpen}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        className={cn(
          "fixed z-50 flex size-14 items-center justify-center select-none",
          "rounded-full border border-input bg-background shadow-lg",
          "transition-shadow duration-200 hover:shadow-xl",
          "focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
          "touch-none",
          // 默认停靠位（没拖过才生效，拖过之后由内联 left/top 接管）：
          // - 宽屏 bottom-6（24px）：与展开后的面板同一个视觉锚点。
          // - 窄屏 bottom-24（96px）：复刻页的吸底操作条是 `sticky bottom-3`
          //   （12px）加自身高度（390px 实测 58px），条顶距视口底约 70px；球高
          //   56px，抬到 96px 后球底距视口底 96px，比条顶高 26px，两者不再重叠。
          //   （原来固定 24px，球在 390px 视口下实测矩形 [310,764,56,56]，
          //   压在操作条 [16,774,358,58] 上。）
          pos === null && "right-6 bottom-6 max-md:bottom-24",
          open && "pointer-events-none scale-0 opacity-0",
        )}
        style={
          !hydrated
            ? { visibility: "hidden" }
            : pos
              ? { left: pos.x, top: pos.y }
              : undefined
        }
      >
        <GripVertical className="pointer-events-none absolute -top-1 left-1/2 size-3 -translate-x-1/2 text-muted-foreground" />
        <Bot className="pointer-events-none size-6 text-primary-ink" />
      </button>

      {open && (
        <div
          onPointerDown={enlarged ? undefined : onPanelPointerDown}
          onPointerMove={enlarged ? undefined : onPanelPointerMove}
          onPointerUp={enlarged ? undefined : onPanelPointerUp}
          className={cn(
            "fixed z-50 flex flex-col overflow-hidden",
            "rounded-xl border border-input bg-background shadow-2xl",
            "animate-in duration-300 slide-in-from-bottom-4",
            // 全屏：吃满视口（inset-0），不圆角不拖动；普通态未拖动贴右下角。
            enlarged
              ? "inset-0 rounded-none border-x-0 border-t-0 border-b-0"
              : "rounded-xl max-md:right-4 max-md:left-4",
            panelPos === null && !enlarged && "right-6 bottom-6",
            // 拖动抓手中光标反馈（窄屏布局由 max-md 定位类接管，禁拖）。
            !enlarged && "md:cursor-grab md:active:cursor-grabbing",
          )}
          style={
            (enlarged
              ? { width: "100vw", height: "100dvh", "--panel-w": "100vw" }
              : {
                  width: panelSize ? `${panelSize.w}px` : "var(--panel-w)",
                  height: panelSize ? `${panelSize.h}px` : PANEL_HEIGHT,
                  // 内联 style 优先级高于任何类，所以窄屏宽度不能用类改 ——
                  // 让变量自己响应断点：≤767px 吃满视口减边距，否则固定 380px。
                  // 拉动过的尺寸直接内联，优先于断点变量（用户显式选择优先）。
                  "--panel-w": `min(${PANEL_WIDTH}px, 100vw - 32px)`,
                  ...(hydrated && panelPos !== null
                    ? {
                        left: panelPos.x,
                        top: panelPos.y,
                        right: "auto",
                        bottom: "auto",
                      }
                    : {}),
                }) as unknown as React.CSSProperties
          }
        >
          {view === "history" ? (
            <HistoryView
              sessions={sessions}
              sessionOrder={sessionOrder}
              activeSessionId={activeSessionId}
              onBack={() => setView("chat")}
              onSwitch={handleSwitchSession}
              onDelete={handleDeleteSession}
              onNew={handleNewSession}
            />
          ) : mode === "chat" ? (
            <ChatView
              messages={messages}
              status={status}
              text={text}
              activeSession={activeSession}
              onTextChange={setText}
              onSend={handleSend}
              onAbort={handleAbort}
              onKeyDown={handleKeyDown}
              onNew={handleNewSession}
              onHistory={() => setView("history")}
              onClose={() => setOpen(false)}
              inputRef={inputRef}
              scrollRef={scrollRef}
              mode={mode}
              onModeChange={setMode}
            />
          ) : (
            <AgentView
              mode={mode}
              onModeChange={setMode}
              onClose={() => setOpen(false)}
            />
          )}
          {/* 拉动把手（resize）：左下角，普通态可见；全屏态隐藏。 */}
          {!enlarged && (
            <div
              data-panel-resize-grip
              onPointerDown={onPanelResizeDown}
              onPointerMove={onPanelResizeMove}
              onPointerUp={onPanelResizeUp}
              aria-label="拉动改变面板大小"
              title="拉动改变大小"
              className="absolute bottom-0 left-0 z-10 size-4 cursor-nwse-resize touch-none rounded-br-xl select-none"
              style={{
                background:
                  "linear-gradient(135deg, transparent 0 50%, var(--muted-foreground, #888) 50% 60%, transparent 60% 70%, var(--muted-foreground, #888) 70% 80%, transparent 80%)",
                opacity: 0.5,
              }}
            />
          )}
        </div>
      )}
    </>
  );
}

function HistoryView({
  sessions,
  sessionOrder,
  activeSessionId,
  onBack,
  onSwitch,
  onDelete,
  onNew,
}: {
  sessions: Record<string, FloatingSession>;
  sessionOrder: string[];
  activeSessionId: string | null;
  onBack: () => void;
  onSwitch: (id: string) => void;
  onDelete: (id: string, e: React.MouseEvent) => void;
  onNew: () => void;
}) {
  const list = sessionOrder.map((id) => sessions[id]).filter(Boolean);

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            aria-label="返回对话"
            onClick={onBack}
            className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <ArrowLeft className="size-4" />
          </button>
          <span className="text-sm font-semibold">历史对话</span>
        </div>
        <button
          type="button"
          aria-label="新建对话"
          onClick={onNew}
          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <MessageSquarePlus className="size-4" />
        </button>
      </div>

      <div className="flex-1 overflow-y-auto">
        {list.length === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-muted-foreground">
            暂无历史对话
          </div>
        ) : (
          <div className="divide-y">
            {list.map((session) => {
              const lastMsg = session.messages[session.messages.length - 1];
              const preview = lastMsg
                ? lastMsg.content.slice(0, 50).replace(/\n/g, " ")
                : "";
              const isActive = session.id === activeSessionId;
              const date = formatDate(session.createdAt);

              return (
                <div
                  key={session.id}
                  role="button"
                  tabIndex={0}
                  onClick={() => onSwitch(session.id)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      onSwitch(session.id);
                    }
                  }}
                  className={cn(
                    "w-full cursor-pointer px-4 py-3 text-left transition-colors hover:bg-muted/50",
                    isActive && "bg-muted/30",
                  )}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">
                        {session.title}
                      </div>
                      {preview ? (
                        <div className="mt-0.5 truncate text-xs text-muted-foreground">
                          {preview}
                        </div>
                      ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <span className="text-sm text-muted-foreground">
                        {date}
                      </span>
                      <button
                        type="button"
                        aria-label="删除对话"
                        onClick={(e) => onDelete(session.id, e)}
                        className="rounded p-0.5 text-muted-foreground transition-colors hover:text-destructive-ink"
                      >
                        <Trash2 className="size-3.5" />
                      </button>
                    </div>
                  </div>
                  {isActive && (
                    <div className="mt-1.5 h-0.5 w-8 rounded-full bg-primary/40" />
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}

function ChatView({
  messages,
  status,
  text,
  activeSession,
  onTextChange,
  onSend,
  onAbort,
  onKeyDown,
  onNew,
  onHistory,
  onClose,
  inputRef,
  scrollRef,
  mode,
  onModeChange,
}: {
  messages: FloatingMessage[];
  status: string;
  text: string;
  activeSession: FloatingSession | undefined;
  onTextChange: (v: string) => void;
  onSend: (contentOverride?: string) => void;
  onAbort: () => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onNew: () => void;
  onHistory: () => void;
  onClose: () => void;
  inputRef: React.RefObject<HTMLTextAreaElement | null>;
  scrollRef: React.RefObject<HTMLDivElement | null>;
  mode: PanelMode;
  onModeChange: (mode: PanelMode) => void;
}) {
  const handleAutoResize = useCallback(
    (e: React.ChangeEvent<HTMLTextAreaElement>) => {
      onTextChange(e.target.value);
      const el = e.target;
      el.style.height = "auto";
      el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
    },
    [onTextChange],
  );

  const handleSuggestedClick = useCallback(
    (question: string) => {
      onSend(question);
    },
    [onSend],
  );

  const showTyping =
    status === "streaming" &&
    messages.length > 0 &&
    messages[messages.length - 1].role === "student";

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <Bot className="size-4 shrink-0 text-primary-ink" />
          <span className="truncate text-sm font-semibold">
            {activeSession?.title ?? "AI 助教"}
          </span>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          {status === "streaming" && (
            <button
              type="button"
              aria-label="停止生成"
              onClick={onAbort}
              className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
            >
              <Loader2 className="size-4 animate-spin" />
            </button>
          )}
          <button
            type="button"
            aria-label="历史对话"
            onClick={onHistory}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <History className="size-4" />
          </button>
          <button
            type="button"
            aria-label="新建对话"
            onClick={onNew}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <MessageSquarePlus className="size-4" />
          </button>
          <button
            type="button"
            aria-label="关闭"
            onClick={onClose}
            className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
          >
            <X className="size-4" />
          </button>
          <PanelSizeButton inset />
        </div>
      </div>

      <ModeTabs mode={mode} onChange={onModeChange} />

      <div
        ref={scrollRef}
        className="flex-1 space-y-4 overflow-y-auto px-4 py-3"
      >
        {messages.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-3">
            <Bot className="size-8 text-primary-ink" />
            <p className="text-sm font-medium">有问题随时问我</p>
            <div className="flex flex-wrap justify-center gap-2">
              {SUGGESTED_QUESTIONS.map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => handleSuggestedClick(question)}
                  className="rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-foreground"
                >
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : (
          <>
            {messages.map((message) => (
              <FloatingMessageItem key={message.id} message={message} />
            ))}
            {showTyping && <TypingIndicator />}
          </>
        )}
      </div>

      <div className="border-t px-3 py-2.5">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={text}
            onChange={handleAutoResize}
            onKeyDown={onKeyDown}
            placeholder="输入你的问题…"
            rows={1}
            disabled={status === "streaming"}
            spellCheck={false}
            className={cn(
              "max-h-[120px] min-h-[40px] flex-1 resize-none rounded-md border-0 bg-muted/50",
              "px-3 py-2 text-sm placeholder:text-muted-foreground",
              "focus:ring-1 focus:ring-ring focus:outline-none",
              "disabled:opacity-50",
            )}
          />
          <Button
            size="icon"
            variant="default"
            aria-label="发送"
            className="size-9 shrink-0"
            disabled={text.trim() === "" || status === "streaming"}
            onClick={() => onSend()}
          >
            {status === "streaming" ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CornerDownLeft className="size-4" />
            )}
          </Button>
        </div>
        <p className="mt-1.5 text-right text-sm text-muted-foreground">
          Enter 发送 · Shift + Enter 换行
        </p>
      </div>
    </>
  );
}

function ModeTabs({
  mode,
  onChange,
}: {
  mode: PanelMode;
  onChange: (mode: PanelMode) => void;
}) {
  const tabs = [
    { key: "chat" as const, label: "答疑", icon: MessageCircle },
    { key: "agent" as const, label: "验收", icon: ShieldCheck },
  ];

  return (
    <div className="flex gap-1 border-b bg-muted/30 p-1.5">
      {tabs.map(({ key, label, icon: Icon }) => (
        <button
          key={key}
          type="button"
          aria-pressed={mode === key}
          onClick={() => onChange(key)}
          className={cn(
            "flex flex-1 items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-medium transition-colors",
            mode === key
              ? "bg-background text-foreground shadow-sm"
              : "text-muted-foreground hover:text-foreground",
          )}
        >
          <Icon className="size-3.5" aria-hidden />
          {label}
        </button>
      ))}
    </div>
  );
}

const AGENT_MODULE_ID = "platform-replica";
/** 验收意图：只处理「验收/批改/点评/过没过」这类句子。 */
const ACCEPT_INTENT = /验收|批改|点评|评一下|过没过|通过吗|能不能过/;
/**
 * 自动核验意图：学生说「帮我验收启动台 / 核验第一斧 / 验证一下 XX 阶段」这类句子时，
 * 走 /api/chat 的 verify_phase 工具管线（程序化核验），而不是提交证据点评。
 * 必须先于 ACCEPT_INTENT 判定 ——「帮我验收启动台」同时含「验收」，若先命中
 * ACCEPT_INTENT 会把空表单提交给点评 Agent，出现「让学生填表单」的倒退体验。
 */
const VERIFY_INTENT =
  /帮我验收|核验|自动核验|验收第?[一二三四五]节|验收第?[一二三四五]斧|验收(启动台|龙骨|结算)|验证.*(阶段|启动台|第一斧|第二斧|第三斧|龙骨|结算)/;

/** 本地 UI 形态的 Agent 对话 turn（result 携带完整点评响应）。 */
interface AgentTurnLocal {
  id: string;
  role: "student" | "assistant" | "result";
  content: string;
  response?: ValidateResponse;
}
type AgentTurn = AgentTurnLocal;

/**
 * 从自然语言里抽阶段序号：「启动台」=0、「第一斧/对话骨架/第二节」=1 …
 * 验收 Agent 的发问（「要不要我帮你验收第二节」）与学生回答（「要」）都靠它
 * 把语义落到 verify_phase 的 phaseIndex。
 */

/** 学生对 Agent 提问的肯定应答（配合 VERIFY_OFFER 上下文触发核验）。 */
const AFFIRMATIVE =
  /^(要|好|好的|可以|嗯|行|是的|对|麻烦|麻烦了|请|OK|ok|好呀|好啊|需要|验吧|验一下)[吧呢啊呀。！!！]?$/;

/** 最近一条 assistant 消息是否在提议验收（含「帮你验收/核验/要不要.*验」）。 */
const VERIFY_OFFER = /(帮你|来)?(自动)?(验收|核验)|要不要.*验|说一声.*验/;

/** 工具链面板的可视节点：与 submitValidation 的管线回调一一对应。 */
const PIPELINE_STEPS = [
  { key: "identity", label: "身份确认", desc: "读取当前学生身份" },
  {
    key: "session",
    label: "建会话",
    desc: "POST /api/session，同一挂载内复用",
  },
  {
    key: "validate",
    label: "点评 Agent",
    desc: "POST /api/agent/validate，编排层按清单评分",
  },
  {
    key: "normalize",
    label: "结果归一",
    desc: "issues/suggestions 转统一结构",
  },
  {
    key: "store",
    label: "写报告链路",
    desc: "结果写入 CodeStore → 报告页/掌握度",
  },
] as const;

type PipelineKey = (typeof PIPELINE_STEPS)[number]["key"];

/**
 * 阶段 chips 的数据源 —— 直接复用核验规则常量的 title，不抄第二份。
 * （replica-acceptance.tsx 的状态条同源；两处永远一致。）
 */
const PHASES = VERIFY_RULES.map((r) => ({
  index: r.phaseIndex,
  title: r.title,
}));

/** 持久层 turn（result 只存子集）→ 本地渲染 turn（result 补最小 response）。 */
function fromStoredTurns(
  stored: {
    id: string;
    role: "student" | "assistant" | "result";
    content: string;
    result?: {
      totalScore: number;
      level: string;
      isCorrect: boolean;
      usedFallback: boolean;
    };
  }[],
): AgentTurn[] {
  return stored.map((t) =>
    t.role === "result" && t.result
      ? {
          id: t.id,
          role: "result" as const,
          content: t.content,
          response: {
            totalScore: t.result.totalScore,
            level: t.result.level,
            isCorrect: t.result.isCorrect,
            issues: [],
            suggestions: [],
            usedFallback: t.result.usedFallback,
          } as unknown as ValidateResponse,
        }
      : { id: t.id, role: t.role, content: t.content },
  );
}

/** 本地渲染 turn → 持久层 turn（result 收敛为五字段子集）。 */
function toStoredTurn(t: AgentTurn): {
  id: string;
  role: "student" | "assistant" | "result";
  content: string;
  result?: {
    totalScore: number;
    level: string;
    isCorrect: boolean;
    usedFallback: boolean;
  };
} {
  if (t.role === "result") {
    return {
      id: t.id,
      role: "result" as const,
      content: "",
      result: {
        totalScore: t.response?.totalScore ?? 0,
        level: t.response?.level ?? "",
        isCorrect: t.response?.isCorrect ?? false,
        usedFallback: t.response?.usedFallback ?? false,
      },
    };
  }
  return { id: t.id, role: t.role, content: t.content };
}

/** 面板尺寸按钮：全屏↔还原，图标随 body[data-panel-enlarged] 真值切换。 */
function PanelSizeButton({ inset }: { inset: boolean }) {
  const [enlarged, setEnlarged] = useState(false);
  // 状态源是面板写在 body 上的 data 属性（不经事件时序）；MutationObserver
  // 监听属性变化。事件 detail 只做即时提示，DOM 是唯一真值。
  useEffect(() => {
    const sync = () =>
      setEnlarged(document.body.dataset.panelEnlarged === "true");
    sync();
    const observer = new MutationObserver(sync);
    observer.observe(document.body, {
      attributes: true,
      attributeFilter: ["data-panel-enlarged"],
    });
    return () => observer.disconnect();
  }, []);
  return (
    <button
      type="button"
      aria-label={enlarged ? "退出全屏" : "全屏面板"}
      title={enlarged ? "退出全屏（Esc）" : "全屏"}
      onClick={() => window.dispatchEvent(new Event(PANEL_TOGGLE_SIZE_EVENT))}
      className={cn(
        "rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground",
        inset && "mr-1",
      )}
    >
      {enlarged ? (
        <Minimize2 className="size-4" />
      ) : (
        <Maximize2 className="size-4" />
      )}
    </button>
  );
}

/**
 * 验收 Agent。
 *
 * 验收的执行器：证据在页面验收区（useCodeStore），这里把提交链路
 * （submitValidation 共享实现）跑完，工具链面板把管线逐步点亮，
 * 结果就地渲染。会话在本次挂载内复用（sessionRef）。
 */
function AgentView({
  mode,
  onModeChange,
  onClose,
}: {
  mode: PanelMode;
  onModeChange: (mode: PanelMode) => void;
  onClose: () => void;
}) {
  // Agent 对话持久化：按阶段分线程。activeThread 由阶段 chips 切换（点评
  // 线程用 REVIEW_THREAD）；切线程 = 换一份 turns，互不串台。当前线程从
  // store 恢复（result turn 只存子集，回放补成最小 response）。
  const [activeThread, setActiveThread] = useState<number>(0);
  const [turns, setTurnsState] = useState<AgentTurn[]>(() =>
    fromStoredTurns(useFloatingChatStore.getState().agentThreads[0] ?? []),
  );
  const setTurns = useCallback(
    (updater: (prev: AgentTurn[]) => AgentTurn[], thread: number) => {
      setTurnsState((prev) => {
        const next = updater(prev);
        // 持久化：result turn 只存展示子集（response 的完整对象过大且含
        // dimensions 等渲染专用字段）。显式带 thread —— 流式 token 在
        // appendAgentToken 里也带，防中途切线程把报告写错桶。
        useFloatingChatStore.setState((state) => ({
          agentThreads: {
            ...state.agentThreads,
            [thread]: next.map(toStoredTurn),
          },
        }));
        return next;
      });
    },
    [],
  );
  /** 切线程：从 store 恢复目标线程的持久化 turns。 */
  const switchThread = useCallback((thread: number) => {
    setActiveThread(thread);
    setTurnsState(
      fromStoredTurns(
        useFloatingChatStore.getState().agentThreads[thread] ?? [],
      ),
    );
  }, []);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 工具链面板：最近一次点亮到哪一步；null = 本次会话还没跑过管线。 */
  const [pipelineStep, setPipelineStep] = useState<PipelineKey | null>(null);
  const [pipelineError, setPipelineError] = useState<string | null>(null);
  const [pipelineBusy, setPipelineBusy] = useState(false);
  /**
   * 核验管线可视化：Agent 执行步骤的实时轨迹（tool_call/tool_result 驱动）。
   * 学生看到的是「Agent 正在读你的代码 → 调用 verify_phase → 报告」，不是黑盒。
   */
  const [verifySteps, setVerifySteps] = useState<
    { label: string; state: "running" | "done" }[]
  >([]);
  const sessionRef = useRef<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const el = scrollRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [turns.length, busy]);

  const validateSubmission = useCallback(async () => {
    setError(null);
    setPipelineError(null);
    setPipelineBusy(true);
    setPipelineStep(null);
    setBusy(true);
    try {
      const store = useCodeStore.getState();
      if (store.moduleId !== AGENT_MODULE_ID) {
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "assistant",
              content:
                "还没读到复刻项目的验收证据。先在页面下方的「验收证据」区把证据填好，再回来验收。",
            },
          ],
          REVIEW_THREAD,
        );
        return;
      }

      const content = store.code.trim();
      if (content === "") {
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "assistant",
              content:
                "复刻项目的验收证据还是空的。先在页面下方的「验收证据」区填好证据，再让我验收。",
            },
          ],
          REVIEW_THREAD,
        );
        return;
      }

      setTurns(
        (prev) => [
          ...prev,
          {
            id: randomUuid(),
            role: "assistant",
            content: "正在按复刻项目的验收清单检查你的提交…",
          },
        ],
        REVIEW_THREAD,
      );

      const result = await submitValidation({
        moduleId: AGENT_MODULE_ID,
        content,
        sessionId: sessionRef.current,
        onStep: (step: ValidationPipelineStep) => setPipelineStep(step),
      });
      sessionRef.current = result.sessionId;

      setTurns(
        (prev) => [
          ...prev,
          {
            id: randomUuid(),
            role: "result",
            content: "",
            response: result.response,
          },
        ],
        REVIEW_THREAD,
      );
      setActiveThread(REVIEW_THREAD);
    } catch (err: unknown) {
      const message =
        err instanceof ApiError || err instanceof Error
          ? err.message
          : "验收请求失败，请稍后重试。";
      setError(message);
      setPipelineError(message);
    } finally {
      setPipelineBusy(false);
      setBusy(false);
    }
  }, [setTurns]);

  // 自动核验路径：说「帮我验收 XX」→ /api/chat 的 verify_phase 工具管线。
  // token 流进当前 assistant turn；tool_call/tool_result 驱动核验管线
  // 可视化面板 —— 学生看到的不是黑盒，是 Agent 的执行步骤。
  const runAutoVerify = useCallback(
    async (instruction: string, thread: number, phaseHint?: number) => {
      const turnId = randomUuid();
      setTurns(
        (prev) => [...prev, { id: turnId, role: "assistant", content: "" }],
        thread,
      );
      setPipelineBusy(true);
      try {
        // Agent 的对话记忆：只带本线程的 turns（各阶段线程互不串台），
        // 排除 result 结果卡与空占位。映射收敛在 toAgentHistory。
        const history = toAgentHistory(
          useFloatingChatStore.getState().agentThreads[thread] ?? [],
        );
        await handleSSE(
          "/api/chat",
          {
            content: instruction,
            history,
            moduleId: AGENT_MODULE_ID,
            collectedFiles: getCollectedFiles() ?? undefined,
            // 子页面 ?phase=N 的真值：服务端据此纠偏模型传的 phaseIndex。
            phaseHint,
          },
          (event) => {
            if (event.type === "token") {
              setTurns(
                (prev) =>
                  prev.map((t) =>
                    t.id === turnId && t.role === "assistant"
                      ? { ...t, content: t.content + event.data.content }
                      : t,
                  ),
                thread,
              );
            } else if (event.type === "tool_call") {
              setVerifySteps((prev) => [
                ...prev,
                { label: `调用 ${event.data.toolName}`, state: "running" },
              ]);
            } else if (event.type === "tool_result") {
              setVerifySteps((prev) =>
                prev.map((s, i) =>
                  i === prev.length - 1 && s.state === "running"
                    ? { ...s, state: "done" }
                    : s,
                ),
              );
              // verify_phase 的 details 里有 passed/total —— 回传页面刷新
              // 状态条（此前恒「未验」的接线缺口）。
              const result = event.data.result as
                | {
                    details?: {
                      phaseIndex?: number;
                      passed?: number;
                      total?: number;
                      verified?: boolean;
                    };
                  }
                | undefined;
              const details = result?.details;
              if (
                details &&
                typeof details.phaseIndex === "number" &&
                details.verified === true
              ) {
                // 回传页面刷新状态条（此前恒「未验」的接线缺口）。
                window.dispatchEvent(
                  new CustomEvent("replica:verify-done", {
                    detail: {
                      phaseIndex: details.phaseIndex,
                      passed: details.passed ?? 0,
                      total: details.total ?? 0,
                    },
                  }),
                );
              }
            }
          },
          { signal: undefined, onInvalidFrame: () => {} },
        );
      } catch (error: unknown) {
        const message =
          error instanceof ApiError || error instanceof Error
            ? error.message
            : "核验请求失败，请稍后重试。";
        setError(message);
        setPipelineError(message);
      } finally {
        setPipelineBusy(false);
      }
    },
    [setTurns],
  );

  /**
   * 复刻页当前子页面：URL ?phase=N 是模块识别的唯一真值（默认 0=启动台，
   * 上下文条始终明示当前模块）。切子页面时页面会 dispatch
   * `replica:phase-changed`，这里同步线程与上下文。
   */
  const [currentPhase, setCurrentPhase] = useState<number>(() =>
    typeof window === "undefined"
      ? 0
      : Number(new URLSearchParams(window.location.search).get("phase")) || 0,
  );
  useEffect(() => {
    const sync = () => {
      const n =
        Number(new URLSearchParams(window.location.search).get("phase")) || 0;
      setCurrentPhase(n);
      switchThread(n);
    };
    window.addEventListener("popstate", sync);
    window.addEventListener("replica:phase-changed", sync);
    return () => {
      window.removeEventListener("popstate", sync);
      window.removeEventListener("replica:phase-changed", sync);
    };
  }, [switchThread]);

  /**
   * 一键验收当前模块：instruction 带阶段序号（history 里模型可读），
   * phaseHint 走 runAutoVerify 的请求字段 —— 模型不参与识别。
   */
  const runPhaseVerify = useCallback(
    (phaseIndex: number) => {
      if (busy) return;
      // 无采集文件时不发请求：轨迹面板直接给前置检查失败 + 引导（省 token）。
      if (getCollectedFiles() === null) {
        switchThread(phaseIndex);
        setVerifySteps([{ label: "前置检查：未采集项目代码", state: "done" }]);
        setTurns(
          (prev) => [
            ...prev,
            {
              id: randomUuid(),
              role: "assistant",
              content:
                "还没读到你的项目代码。先在页面下方点「附带项目代码」选择项目文件夹，采集完成后再点「帮我验收这一模块」。",
            },
          ],
          phaseIndex,
        );
        return;
      }
      switchThread(phaseIndex);
      setVerifySteps([
        { label: `定位模块：${PHASES[phaseIndex].title}`, state: "done" },
      ]);
      const instruction =
        phaseIndex === 0
          ? "帮我验收启动台"
          : `帮我验收${PHASES[phaseIndex].title}`;
      void runAutoVerify(instruction, phaseIndex);
    },
    [busy, runAutoVerify, setTurns, switchThread],
  );

  const handleSend = useCallback(() => {
    const trimmed = text.trim();
    if (trimmed === "" || busy) return;

    setText("");
    setTurns(
      (prev) => [
        ...prev,
        { id: randomUuid(), role: "student", content: trimmed },
      ],
      activeThread,
    );

    // 短应答「继续/好/要」：Agent 刚提议验收（或刚核验完某阶段）时，
    // 解析它文案里的阶段，重放核验 —— 不再掉进 fallthrough 引导文案
    // （公网实测：核验完第一斧答「继续」被引导文案接住）。
    const lastAssistant = [...turns]
      .reverse()
      .find((t) => t.role === "assistant");
    const offeredPhase =
      lastAssistant &&
      (VERIFY_OFFER.test(lastAssistant.content) ||
        /继续|下一/.test(lastAssistant.content))
        ? parsePhaseIndex(lastAssistant.content)
        : null;
    if (/^(继续|下一[个步])?$/.test(trimmed) && offeredPhase !== null) {
      const instruction =
        offeredPhase === 0
          ? "帮我验收启动台"
          : `帮我验收${PHASES[offeredPhase].title}`;
      void runAutoVerify(instruction, offeredPhase);
      switchThread(offeredPhase);
      return;
    }
    if (AFFIRMATIVE.test(trimmed) && offeredPhase !== null) {
      const instruction =
        offeredPhase === 0
          ? "帮我验收启动台"
          : `帮我验收${PHASES[offeredPhase].title}`;
      void runAutoVerify(instruction, offeredPhase);
      switchThread(offeredPhase);
      return;
    }

    // 自动核验优先：说「帮我验收启动台/第一板斧」这类句子时走 verify_phase
    // 管线（板斧说法实测漏接，正则补「板斧」）；阶段名序号随请求带给模型。
    if (VERIFY_INTENT.test(trimmed)) {
      const phaseIdx = parsePhaseIndex(trimmed);
      const instruction =
        phaseIdx !== null ? `${trimmed}（阶段序号：${phaseIdx}）` : trimmed;
      void runAutoVerify(instruction, phaseIdx ?? activeThread);
      if (phaseIdx !== null) setActiveThread(phaseIdx);
      return;
    }

    if (!ACCEPT_INTENT.test(trimmed)) {
      setTurns(
        (prev) => [
          ...prev,
          {
            id: randomUuid(),
            role: "assistant",
            content:
              "想让我自动核验项目，点上面的阶段按钮或说「帮我验收启动台」这类句子；要按已填证据正式点评，切到「点评」线程说「评一下我的提交」。",
          },
        ],
        activeThread,
      );
      return;
    }

    void validateSubmission();
  }, [
    text,
    busy,
    activeThread,
    turns,
    validateSubmission,
    runAutoVerify,
    setTurns,
    switchThread,
  ]);

  const handleKeyDown = useCallback(
    (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        handleSend();
      }
    },
    [handleSend],
  );

  return (
    <>
      <div className="flex items-center justify-between border-b px-4 py-3">
        <div className="flex min-w-0 items-center gap-2">
          <ShieldCheck className="size-4 shrink-0 text-primary-ink" />
          <span className="truncate text-sm font-semibold">验收 Agent</span>
        </div>
        <button
          type="button"
          aria-label="关闭"
          onClick={onClose}
          className="rounded-md p-1.5 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
        >
          <X className="size-4" />
        </button>
        <PanelSizeButton inset />
      </div>

      <ModeTabs mode={mode} onChange={onModeChange} />

      <div
        ref={scrollRef}
        className="flex-1 space-y-3 overflow-y-auto px-4 py-3"
      >
        <div className="rounded-md border border-primary/15 bg-primary/5 px-2.5 py-2 text-xs leading-relaxed text-muted-foreground">
          验收范围仅限教学平台复刻的交付内容。结果会写入报告与掌握度，请确认提交的是最终版。
        </div>

        {/* ---- 当前模块上下文条 + 唯一选项：一键验收这一模块 ---- */}
        <div className="rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2">
          <div className="flex items-center justify-between gap-2">
            <span className="min-w-0 truncate text-sm text-muted-foreground">
              当前模块：
              <span className="font-medium text-foreground">
                {PHASES[currentPhase]?.title ?? PHASES[0].title}
              </span>
            </span>
          </div>
          <button
            type="button"
            disabled={busy || pipelineBusy}
            onClick={() => runPhaseVerify(currentPhase)}
            className="mt-2 flex w-full items-center justify-center gap-1.5 rounded-md bg-primary-strong px-3 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-strong/90 disabled:opacity-50"
          >
            {busy || pipelineBusy ? (
              <Loader2 className="size-3.5 animate-spin" aria-hidden />
            ) : (
              <ShieldCheck className="size-3.5" aria-hidden />
            )}
            帮我验收这一模块
          </button>
        </div>

        {/* ---- 核验管线可视化：Agent 执行轨迹实时点亮（非黑盒）---- */}
        {verifySteps.length > 0 ? (
          <div className="rounded-md border border-primary/20 bg-primary/5 px-2.5 py-2">
            <span className="text-sm font-medium text-primary-ink">
              Agent 执行轨迹
            </span>
            <ol className="mt-1 space-y-0.5">
              {verifySteps.map((s, i) => (
                <li key={i} className="flex items-center gap-1.5 text-sm">
                  {s.state === "running" ? (
                    <Loader2
                      className="size-3 shrink-0 animate-spin text-primary-ink"
                      aria-hidden
                    />
                  ) : (
                    <CircleCheck
                      className="size-3 shrink-0 text-ok-ink"
                      aria-hidden
                    />
                  )}
                  <span
                    className={
                      s.state === "running"
                        ? "text-primary-ink"
                        : "text-muted-foreground"
                    }
                  >
                    {s.label}
                  </span>
                </li>
              ))}
            </ol>
          </div>
        ) : null}

        {/* ---- 工具链面板：验收管线的可视轨道（执行时逐步点亮）---- */}
        <div className="rounded-md border border-rule/60 bg-muted/20 px-2.5 py-2">
          <div className="flex items-center justify-between">
            <span className="text-sm font-medium text-muted-foreground">
              验收工具链
            </span>
            {pipelineBusy ? (
              <Loader2 className="size-3 animate-spin text-primary-ink" />
            ) : pipelineError ? (
              <AlertTriangle className="size-3 text-warn-ink" aria-hidden />
            ) : pipelineStep === "store" ? (
              <CircleCheck className="size-3 text-ok-ink" aria-hidden />
            ) : null}
          </div>
          <ol className="mt-1.5 space-y-1">
            {PIPELINE_STEPS.map((step, i) => {
              const order = PIPELINE_STEPS.findIndex(
                (s) => s.key === pipelineStep,
              );
              const done = pipelineStep !== null && i <= order;
              const active = pipelineStep === step.key;
              return (
                <li key={step.key} className="flex items-start gap-1.5">
                  <span
                    aria-hidden
                    className={
                      "mt-0.5 flex size-3.5 shrink-0 items-center justify-center rounded-full border text-sm leading-none font-bold " +
                      (done
                        ? "border-ok/60 bg-ok/10 text-ok-ink"
                        : "border-rule bg-background text-muted-foreground")
                    }
                  >
                    {done ? "✓" : i + 1}
                  </span>
                  <span className="min-w-0">
                    <span
                      className={
                        "block text-sm leading-tight " +
                        (done
                          ? "font-medium text-foreground"
                          : "text-muted-foreground")
                      }
                    >
                      {step.label}
                    </span>
                    <span
                      className={
                        "block text-sm leading-tight " +
                        (active ? "text-primary-ink" : "text-muted-foreground")
                      }
                    >
                      {step.desc}
                    </span>
                  </span>
                </li>
              );
            })}
          </ol>
          {pipelineError ? (
            <p className="mt-1.5 text-sm text-warn-ink">{pipelineError}</p>
          ) : null}
        </div>

        {turns.length === 0 ? (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <ShieldCheck className="size-8 text-primary-ink" />
            <p className="text-sm font-medium">
              把复刻的检验单写好后，直接说验收
            </p>
            <div className="flex flex-wrap justify-center gap-2">
              {["帮我验收这一讲", "看看我哪里没过"].map((question) => (
                <button
                  key={question}
                  type="button"
                  onClick={() => {
                    setText(question);
                    inputRef.current?.focus();
                  }}
                  className="rounded-full border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:border-primary/30 hover:bg-primary/5 hover:text-foreground"
                >
                  {question}
                </button>
              ))}
            </div>
          </div>
        ) : (
          turns.map((turn) => {
            if (turn.role === "result") {
              if (!turn.response) return null;
              return <AgentResultCard key={turn.id} response={turn.response} />;
            }
            const isStudent = turn.role === "student";
            return (
              <div
                key={turn.id}
                className={cn(
                  "flex",
                  isStudent ? "justify-end" : "justify-start",
                )}
              >
                <div
                  className={cn(
                    "max-w-[85%] rounded-lg px-3 py-2 text-sm leading-relaxed whitespace-pre-wrap",
                    isStudent
                      ? "bg-primary-strong text-primary-foreground"
                      : "bg-muted text-foreground",
                  )}
                >
                  {turn.content}
                </div>
              </div>
            );
          })
        )}

        {busy ? (
          <div className="flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 className="size-3.5 animate-spin" />
            正在验收，通常需要 6–10 秒…
          </div>
        ) : null}

        {error ? (
          <p className="rounded-md bg-danger-soft px-2.5 py-1.5 text-xs text-danger-ink">
            {error}
          </p>
        ) : null}
      </div>

      <div className="border-t px-3 py-2.5">
        <div className="flex items-end gap-2">
          <textarea
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder="例如：帮我验收这一讲"
            rows={1}
            disabled={busy}
            spellCheck={false}
            className={cn(
              "max-h-[120px] min-h-[40px] flex-1 resize-none rounded-md border-0 bg-muted/50",
              "px-3 py-2 text-sm placeholder:text-muted-foreground",
              "focus:ring-1 focus:ring-ring focus:outline-none",
              "disabled:opacity-50",
            )}
          />
          <Button
            size="icon"
            variant="default"
            aria-label="发送"
            className="size-9 shrink-0"
            disabled={text.trim() === "" || busy}
            onClick={handleSend}
          >
            {busy ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <CornerDownLeft className="size-4" />
            )}
          </Button>
        </div>
        <p className="mt-1.5 text-right text-sm text-muted-foreground">
          Enter 发送 · Shift + Enter 换行
        </p>
      </div>
    </>
  );
}

function AgentResultCard({ response }: { response: ValidateResponse }) {
  const issues = response.issues.map(normalizeIssue);
  const suggestions = response.suggestions.map(normalizeSuggestion);
  const passed = response.isCorrect;

  return (
    <div className="flex flex-col gap-3 rounded-lg border bg-background px-3 py-2.5">
      {response.usedFallback ? (
        <p className="flex items-start gap-1.5 rounded-md bg-warn-soft px-2.5 py-1.5 text-xs text-warn-ink">
          <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
          这次没能连上点评模型，以下是系统兜底的占位结果，分数仅供参考。
        </p>
      ) : null}

      <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
        <span className="text-2xl font-semibold tabular-nums">
          {response.totalScore}
          <span className="text-xs font-normal text-muted-foreground">
            {" "}
            / 100
          </span>
        </span>
        <span className="text-xs font-medium text-muted-foreground">
          {response.level}
        </span>
        {passed ? (
          <span className="flex items-center gap-1 text-xs font-medium text-ok-ink">
            <CircleCheck className="size-3.5" aria-hidden />
            通过
          </span>
        ) : (
          <span className="flex items-center gap-1 text-xs font-medium text-warn-ink">
            <AlertTriangle className="size-3.5" aria-hidden />
            还没通过
          </span>
        )}
      </div>

      {response.dimensions.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {response.dimensions.map((dimension) => (
            <li key={dimension.name} className="flex items-center gap-2">
              <span className="w-20 shrink-0 text-xs">{dimension.name}</span>
              <Progress
                value={dimension.score}
                label={`${dimension.name} ${dimension.score} / 100`}
                className="h-1.5 flex-1"
              />
              <span className="w-10 shrink-0 text-right text-sm text-muted-foreground tabular-nums">
                {dimension.score}
              </span>
            </li>
          ))}
        </ul>
      ) : null}

      {issues.length > 0 ? (
        <ul className="flex flex-col gap-1.5">
          {issues.map((issue, index) => (
            <li
              key={`${issue.type}-${index}`}
              className="text-xs leading-relaxed"
            >
              <span className="mr-1 font-medium">
                {issue.type}
                {issue.deduction > 0 ? ` −${issue.deduction} 分` : ""}
              </span>
              <span className="text-muted-foreground">
                影响「{issue.relatedDimension}」
              </span>
              <div>{issue.detail}</div>
            </li>
          ))}
        </ul>
      ) : null}

      {suggestions.length > 0 ? (
        <div className="flex flex-col gap-1">
          <span className="text-xs font-medium">下一步建议</span>
          <ul className="flex list-disc flex-col gap-1 pl-4 text-xs leading-relaxed text-muted-foreground">
            {suggestions.map((suggestion) => (
              <li key={suggestion}>{suggestion}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function TypingIndicator() {
  return (
    <div className="flex gap-3">
      <div className="flex size-7 shrink-0 items-center justify-center rounded-full bg-primary/10">
        <Bot className="size-3.5 text-primary-ink" />
      </div>
      <div className="flex items-center gap-1 rounded-lg bg-muted px-3 py-2.5">
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:0ms]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:150ms]" />
        <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-muted-foreground/50 [animation-delay:300ms]" />
      </div>
    </div>
  );
}

function buildHistory(
  messages: FloatingMessage[],
): { role: "student" | "assistant"; content: string }[] {
  return messages.slice(-10).map((m) => ({
    role: m.role,
    content: m.content,
  }));
}

/**
 * 复刻页的当前阶段（`?phase=N`）→ 一句位置上下文。
 * 只报位置，不带教材内容；教材由 `/api/chat` 按 moduleId 注入。
 */
function buildPhaseContext(): string | undefined {
  if (typeof window === "undefined") return undefined;
  const raw = new URLSearchParams(window.location.search).get("phase");
  const index = Number(raw);
  if (!Number.isInteger(index) || index < 0) return undefined;
  return `教学平台复刻当前处于第 ${index + 1} 阶段。`;
}

function formatDate(iso: string): string {
  try {
    const d = new Date(iso);
    const now = new Date();
    const diff = now.getTime() - d.getTime();
    const mins = Math.floor(diff / 60000);
    if (mins < 1) return "刚刚";
    if (mins < 60) return `${mins} 分钟前`;
    const hours = Math.floor(mins / 60);
    if (hours < 24) return `${hours} 小时前`;
    const days = Math.floor(hours / 24);
    if (days < 7) return `${days} 天前`;
    return `${d.getMonth() + 1}/${d.getDate()}`;
  } catch {
    return "";
  }
}

function FloatingMessageItem({ message }: { message: FloatingMessage }) {
  const isStudent = message.role === "student";
  const isStreaming = message.status === "streaming";
  const isError = message.status === "error";
  const [copied, setCopied] = useState(false);

  const handleCopy = useCallback(async () => {
    try {
      await navigator.clipboard.writeText(message.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // 降级：选中文本
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }, [message.content]);

  const showCopy = !isStudent && !isStreaming && !isError && message.content;

  return (
    <div
      className={cn(
        "group flex gap-3",
        isStudent ? "flex-row-reverse text-right" : "flex-row",
      )}
    >
      <div
        className={cn(
          "flex size-7 shrink-0 items-center justify-center rounded-full",
          isStudent ? "bg-secondary" : "bg-primary/10",
        )}
      >
        {isStudent ? (
          <span className="text-xs">你</span>
        ) : (
          <Bot className="size-3.5 text-primary-ink" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div
          className={cn(
            "rounded-lg px-3 py-2 text-sm leading-relaxed",
            isStudent
              ? "bg-secondary text-secondary-foreground"
              : isError
                ? "bg-destructive/10 text-destructive-ink"
                : "bg-muted",
            isStreaming && "border-l-2 border-primary/50",
          )}
        >
          {isError ? (
            <span>{message.content || "回复失败，请重试"}</span>
          ) : isStudent ? (
            <span className="whitespace-pre-wrap">{message.content}</span>
          ) : (
            <MarkdownView source={message.content} />
          )}
          {isStreaming && (
            <span className="ml-0.5 inline-block h-4 w-0.5 animate-pulse bg-primary/70 align-text-bottom" />
          )}
        </div>
        {showCopy && (
          <button
            type="button"
            onClick={handleCopy}
            className={cn(
              "mt-1 flex items-center gap-1 rounded px-1.5 py-0.5 text-sm text-muted-foreground",
              // 键盘也要看得见：focus-visible（Tab 到按钮本身）与
              // group-focus-within（焦点落在这一行消息里）都能让它显形，
              // 只靠 group-hover 的话键盘用户永远看不到复制入口。
              "opacity-0 transition-opacity group-focus-within:opacity-100 group-hover:opacity-100 focus-visible:opacity-100",
              "hover:bg-muted hover:text-muted-foreground",
            )}
          >
            {copied ? (
              <>
                <Check className="size-3 text-ok-ink" />
                <span>已复制</span>
              </>
            ) : (
              <>
                <Copy className="size-3" />
                <span>复制</span>
              </>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
