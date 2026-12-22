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
 *
 * 视图拆分（2026-12-15）：对话视图 / 历史视图 / 面板尺寸按钮在
 * ./floating/views.tsx，验收 Agent 视图在 ./floating/agent-view.tsx。
 */

import {
  useCallback,
  useEffect,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { usePathname } from "next/navigation";
import { Bot, GripVertical } from "lucide-react";

import { authHeaders } from "@/lib/client-identity";
import { getCollectedFiles } from "@/lib/collect-student-code";
import { handleSSE, isAbortError, SSEHttpError } from "@/lib/sse";
import { cn } from "@/lib/utils";
import {
  useFloatingChatStore,
  type FloatingMessage,
} from "@/stores/floating-chat";

import { AgentView } from "./floating/agent-view";
import {
  ChatView,
  HistoryView,
  PANEL_TOGGLE_SIZE_EVENT,
  type PanelMode,
} from "./floating/views";

/** 面板宽度：桌面固定 380px；窄屏由 --panel-w 的 min() 吃满视口减边距（见面板 style）。 */
const PANEL_WIDTH = 380;
const PANEL_HEIGHT = 480;
/** 拖动边界与视口边缘的留隙。 */
const PANEL_EDGE_GAP = 8;

/**
 * 「客户端是否已 hydrate」的订阅：没有外部事件源，快照恒定。
 *
 * 服务端快照为 false、客户端快照为 true —— 服务端与首次 hydrate 渲染因此
 * 一致（悬浮球先占位隐藏），挂载后自动切到真实坐标，不需要在 effect 里
 * setState（React 19 的 set-state-in-effect 规则）。
 */
const subscribeNoop = () => () => {};

type PanelView = "chat" | "history";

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
            headers: authHeaders(),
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
