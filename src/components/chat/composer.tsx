"use client";

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import NextImage from "next/image";
import {
  Code2,
  CornerDownLeft,
  ImagePlus,
  Loader2,
  Send,
  Square,
  Undo2,
  X,
} from "lucide-react";

import { Button } from "@/components/ui/button";
import { ActivationHint } from "@/components/plan/activation-hint";
import { useChatStream } from "@/hooks/useChatStream";
import { useElapsed } from "@/hooks/use-elapsed";
import { useCodeStore, useSessionStore } from "@/stores";
import { apiGet } from "@/lib/client-api";
import type { StepType } from "@/lib/db";
import type { ChatUsageResponse, PlanResponse } from "@/schemas";
import { cn } from "@/lib/utils";

/** 图片上传限制 */
const MAX_IMAGES = 3;
const MAX_IMAGE_DIMENSION = 4096;
const JPEG_QUALITY = 0.75;
const MAX_FILE_BYTES = 5 * 1024 * 1024; // 5 MB
const ACCEPTED_TYPES = "image/png,image/jpeg,image/webp";

/**
 * 客户端图片压缩：超过尺寸上限时等比缩小，全部转 JPEG 以控制体积。
 * 纯 Canvas 实现，不依赖外部库。
 */
function compressImage(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;

        if (width > MAX_IMAGE_DIMENSION || height > MAX_IMAGE_DIMENSION) {
          const ratio = Math.min(
            MAX_IMAGE_DIMENSION / width,
            MAX_IMAGE_DIMENSION / height,
          );
          width = Math.round(width * ratio);
          height = Math.round(height * ratio);
        }

        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          reject(new Error("无法创建 Canvas 上下文。"));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL("image/jpeg", JPEG_QUALITY));
      };
      img.onerror = () => reject(new Error("图片加载失败。"));
      img.src = reader.result as string;
    };
    reader.onerror = () => reject(new Error("文件读取失败。"));
    reader.readAsDataURL(file);
  });
}

/**
 * 输入区（模块页中栏底部）。
 *
 * 依据 `04-frontend.md`：底部输入区含「输入框（文本/语音/截图/发送）」。
 * 文本与发送已接；语音需要相应能力（语音识别），分在后续 Phase。
 *
 * 「提交图片」为什么在这里（2026-09-26）
 * ---------------------------------
 * 学生要把代码截图、终端报错、作品效果发出来让导师看。图片走后端的视觉评审
 * 管线（`vision-review.ts`），默认用多模态模型 `deepseek-v4.1-flash`
 * （可被 `DASHSCOPE_VISION_MODEL` 覆盖）做点评。前端只负责采集 + 压缩 + 预览
 * —— 不调模型、不做 OCR。
 *
 * 档位门槛（2026-12-15）：个人档不支持识图。组件按 `/api/student/plan`
 * 下发的 `supportsVision` 禁用上传按钮（默认关闭，拿到权益后才放开），
 * 并在输入区给出「获取激活码」引导，指向定价页真实兑换入口；
 * 后端 `/api/chat` 图片分支再做一次硬校验，防止绕过 UI 直接 POST。
 *
 * 「附带代码」为什么放在这里
 * ----------------------
 * 教学流程第 3 步「动手模仿」要求学生写 Prompt / 工具定义 / 核心逻辑，
 * 第 4 步才是 AI 校验。学生写完要能让导师看到，代码就必须能随消息发出去。
 *
 * step（2026-09-19 新增）
 * ----------------------
 * 学习页随每条消息携带当前步骤（`step`），后端据此决定用讲解导师还是
 * 通用答疑口径回答。由模块工作区（知道当前步骤）传入；演练场不传。
 */
export function Composer({
  step,
  moduleId,
  phaseContext,
}: {
  step?: StepType;
  moduleId?: string;
  /** 复刻项目当前阶段上下文（仅复刻工作区携带），随消息带给导师。 */
  phaseContext?: string;
}) {
  const { send, abort } = useChatStream();

  const status = useSessionStore((state) => state.status);
  const messages = useSessionStore((state) => state.messages);
  const recallLastTurn = useSessionStore((state) => state.recallLastTurn);
  const code = useCodeStore((state) => state.code);
  const language = useCodeStore((state) => state.language);
  const setCode = useCodeStore((state) => state.setCode);

  const [text, setText] = useState("");
  const [showCode, setShowCode] = useState(false);
  const [images, setImages] = useState<string[]>([]);
  const [imageError, setImageError] = useState<string | null>(null);
  // 默认关闭：拿到账号权益后才放开识图，避免个人档先看到按钮再被后端拒绝。
  const [supportsVision, setSupportsVision] = useState(false);
  // null = 付费档不限次；读到免费档后才拉本讲已用次数。
  const [followUpLimit, setFollowUpLimit] = useState<number | null>(null);
  const [usedFollowUps, setUsedFollowUps] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    apiGet<PlanResponse>("/api/student/plan", controller.signal).then(
      (detail) => {
        setSupportsVision(detail.supportsVision === true);
        setFollowUpLimit(detail.moduleFollowUpLimit ?? null);
      },
      () => {
        setSupportsVision(false);
        setFollowUpLimit(null);
      },
    );
    return () => controller.abort();
  }, []);

  const loadUsage = useCallback(
    (signal?: AbortSignal) => {
      if (followUpLimit === null || moduleId === undefined) {
        return Promise.resolve();
      }
      return apiGet<ChatUsageResponse>(
        `/api/student/chat-usage?moduleId=${moduleId}`,
        signal,
      ).then(
        (usage) => setUsedFollowUps(usage.used),
        () => setUsedFollowUps(0),
      );
    },
    [followUpLimit, moduleId],
  );

  useEffect(() => {
    const controller = new AbortController();
    void loadUsage(controller.signal);
    return () => controller.abort();
  }, [loadUsage]);

  // 语音输入入口已整体撤下（2026-10-23）：生产的 `http://` 明文页面上，
  // Chrome / Edge 按安全上下文策略**不允许**发起麦克风请求，点了只会弹一句
  // 误导人的「请在浏览器设置中允许」。实现保留在
  // `src/hooks/use-speech-recognition.ts`（含四条降级文案），配好 HTTPS 后
  // 重新接回即可 —— 只恢复按钮，别忘了一并恢复空格键 PTT 与占位文案。

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const streaming = status === "streaming";
  const usableImages = supportsVision ? images.length : 0;
  const remainingFollowUps =
    followUpLimit === null ? null : Math.max(0, followUpLimit - usedFollowUps);
  const quotaExhausted = remainingFollowUps === 0;
  const canSend =
    (text.trim() !== "" || usableImages > 0) && !streaming && !quotaExhausted;
  const elapsed = useElapsed(streaming);

  /**
   * 概念讲解里是否还有可撤回的一问（2026-10-28）。
   *
   * 只订阅原始 `messages` 切片、派生计算放 `useMemo`：zustand v5 的选择器
   * 每次返回新数组会让 `useSyncExternalStore` 快照不稳定，直接触发
   * React #185 整页白屏（见 `stores/session.ts` 末尾的警告）。
   */
  const recallable = useMemo(() => {
    if (step !== "explain") return undefined;
    for (let i = messages.length - 1; i >= 0; i -= 1) {
      const message = messages[i];
      if (message.role === "student" && message.step === step) return message;
    }
    return undefined;
  }, [messages, step]);

  useEffect(() => {
    if (imageError === null) return;
    const timer = setTimeout(() => setImageError(null), 3000);
    return () => clearTimeout(timer);
  }, [imageError]);

  function handleFileChange(event: ChangeEvent<HTMLInputElement>): void {
    if (!supportsVision) {
      resetFileInput();
      return;
    }
    const files = event.target.files;
    if (!files || files.length === 0) return;

    const remaining = MAX_IMAGES - images.length;
    if (remaining <= 0) {
      setImageError(`最多 ${MAX_IMAGES} 张图片`);
      resetFileInput();
      return;
    }

    const selected = Array.from(files).slice(0, remaining);

    void (async () => {
      for (const file of selected) {
        if (file.size > MAX_FILE_BYTES) {
          setImageError(`${file.name} 超过 5 MB，已跳过`);
          continue;
        }
        if (!file.type.match(/^image\/(png|jpeg|webp)$/)) {
          setImageError(`${file.name} 不是支持的图片格式，已跳过`);
          continue;
        }
        try {
          const dataUrl = await compressImage(file);
          setImages((prev) => [...prev, dataUrl]);
        } catch {
          setImageError(`${file.name} 处理失败，已跳过`);
        }
      }
      resetFileInput();
    })();
  }

  function resetFileInput(): void {
    if (fileInputRef.current) {
      fileInputRef.current.value = "";
    }
  }

  function removeImage(index: number): void {
    setImages((prev) => prev.filter((_, i) => i !== index));
  }

  function openFilePicker(): void {
    if (!supportsVision) return;
    fileInputRef.current?.click();
  }

  function sendContent(content: string): void {
    // 同一步骤已有助手回复（含讲解步点开即显示的缓存讲稿）→ 这轮是追问，
    // 换短答口径。首讲式回答要 8~10 秒、2000 字以上，追问答疑不必这么长。
    // 判定放在这一层而不是服务端：服务端只看得到 history，拿不到 step。
    const followUp =
      step !== undefined &&
      messages.some(
        (message) => message.role === "assistant" && message.step === step,
      );
    void send(
      {
        content,
        ...(step !== undefined ? { step } : {}),
        ...(moduleId ? { moduleId } : {}),
        ...(followUp ? { followUp: true } : {}),
        ...(phaseContext ? { phaseContext } : {}),
        ...(showCode && code.trim() !== ""
          ? { code: code.trim(), language }
          : {}),
        ...(supportsVision && images.length > 0 ? { images } : {}),
      },
      { moduleId },
    ).then(() => loadUsage());
    setText("");
    setImages([]);
  }

  function submit(): void {
    if (!canSend) return;
    sendContent(text.trim());
  }

  /**
   * 撤回概念讲解里最近的一问，并把原话回填到输入框（2026-10-28）。
   *
   * 流式途中也能点：先 abort 掉在途请求（服务端随即停止生成，不再烧
   * token），再从 Store 里移走这一问与它的半截回复。已经收到的内容不再
   * 留在对话里 —— 学生要的是「当这条没发过」。
   */
  function recall(): void {
    if (step === undefined) return;
    abort();
    const recalled = recallLastTurn(step);
    if (recalled === null) return;
    setText(recalled.content);
    setImages(recalled.images ?? []);
  }

  function handleKeyDown(
    event: React.KeyboardEvent<HTMLTextAreaElement>,
  ): void {
    if (event.key !== "Enter" || event.shiftKey) return;
    if (event.nativeEvent.isComposing) return;
    event.preventDefault();
    submit();
  }

  return (
    <div className="flex flex-col gap-2">
      {showCode ? (
        <textarea
          value={code}
          onChange={(event) => setCode(event.target.value)}
          spellCheck={false}
          rows={6}
          placeholder="把你的 Prompt / 工具定义 / 核心逻辑贴在这里，导师会按评分标准逐项点评。"
          className="w-full resize-y rounded-md border bg-background p-2.5 font-mono text-xs leading-relaxed transition-colors duration-200 outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />
      ) : null}

      {images.length > 0 ? (
        <div className="flex flex-wrap items-start gap-2">
          {images.map((dataUrl, i) => (
            <div
              key={i}
              className="group relative size-16 shrink-0 overflow-hidden rounded-md border"
            >
              <NextImage
                src={dataUrl}
                alt={`截图 ${i + 1}`}
                width={64}
                height={64}
                unoptimized
                className="size-full object-cover"
              />
              <button
                type="button"
                onClick={() => removeImage(i)}
                className="absolute top-0.5 right-0.5 flex size-5 items-center justify-center rounded-full bg-black/60 text-white opacity-0 transition-opacity group-hover:opacity-100"
                aria-label="移除图片"
              >
                <X className="size-3" />
              </button>
            </div>
          ))}
        </div>
      ) : null}

      {imageError !== null ? (
        <p role="alert" className="text-xs text-destructive-ink">
          {imageError}
        </p>
      ) : null}

      {!supportsVision ? (
        <p className="text-15 text-muted-foreground">
          <ActivationHint id="vision-activation-hint" feature="识图" />
          开通后即可上传代码截图、报错或作品图让导师点评。
        </p>
      ) : null}

      {followUpLimit !== null && moduleId !== undefined ? (
        <p
          data-follow-up-quota=""
          data-remaining={remainingFollowUps}
          className="text-15 text-muted-foreground"
        >
          {quotaExhausted ? (
            <>
              本讲免费追问已用完（{usedFollowUps}/{followUpLimit}）。
              <ActivationHint feature="不限次追问" compact />
            </>
          ) : (
            <>
              本讲免费追问还可 {remainingFollowUps} 次（共 {followUpLimit}{" "}
              次）。
            </>
          )}
        </p>
      ) : null}

      <input
        ref={fileInputRef}
        type="file"
        accept={ACCEPTED_TYPES}
        multiple
        onChange={handleFileChange}
        className="hidden"
        aria-label="选择截图"
      />

      <div className="flex items-end gap-2">
        <textarea
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={handleKeyDown}
          rows={2}
          aria-label="向 AI 助教提问"
          placeholder={
            usableImages > 0
              ? "想对截图说什么？（可选，直接发图也行）"
              : "说说你的思路，或问一个具体的问题…（Enter 发送）"
          }
          className="min-h-[60px] flex-1 resize-y rounded-md border bg-background p-2.5 text-sm leading-relaxed transition-colors duration-200 outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50"
        />

        <div className="flex flex-col gap-2">
          <div className="flex gap-1">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={openFilePicker}
              disabled={!supportsVision || images.length >= MAX_IMAGES}
              aria-label={
                supportsVision ? "提交截图" : "提交截图（个人档不支持识图）"
              }
              aria-describedby={
                supportsVision ? undefined : "vision-activation-hint"
              }
              title={
                supportsVision
                  ? "提交截图"
                  : "个人档不支持识图，请到定价页获取激活码开通机构 / 企业档"
              }
            >
              <ImagePlus className="size-4" />
              {images.length > 0 ? images.length : ""}
            </Button>
            <Button
              type="button"
              variant={showCode ? "secondary" : "outline"}
              size="sm"
              onClick={() => setShowCode((value) => !value)}
              aria-pressed={showCode}
              aria-label={showCode ? "收起代码" : "附带代码"}
              title={showCode ? "收起代码" : "附带代码"}
              className={cn(showCode && "border-ring")}
            >
              <Code2 className="size-4" />
            </Button>
            {recallable !== undefined ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={recall}
                aria-label="撤回上一条，重新编辑"
                title="撤回上一条，重新编辑"
              >
                <Undo2 className="size-4" />
              </Button>
            ) : null}
          </div>

          {streaming ? (
            <Button type="button" variant="outline" size="sm" onClick={abort}>
              <Square className="size-3.5" />
              停止
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              onClick={submit}
              disabled={!canSend}
            >
              {status === "idle" ? (
                <Send className="size-4" />
              ) : (
                <CornerDownLeft className="size-4" />
              )}
              发送
            </Button>
          )}
        </div>
      </div>

      {streaming ? (
        <p
          className={cn(
            "flex items-center gap-1.5 text-xs",
            elapsed >= 30 ? "text-warn-ink" : "text-muted-foreground",
          )}
        >
          <Loader2 className="size-3 animate-spin" />
          {elapsed < 15
            ? "导师推了推眼镜，准备开口……"
            : elapsed < 25
              ? "正在整理措辞，马上就好 ✍️"
              : elapsed < 40
                ? "这个问题不简单，导师多想了会儿 🧠"
                : elapsed < 60
                  ? "还在写，思考得越久回答越靠谱 👀"
                  : "这个话题可不小，导师键盘快敲出火星了 🔥"}
        </p>
      ) : null}
    </div>
  );
}
