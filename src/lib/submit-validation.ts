"use client";

/**
 * 提交一次正式点评。
 *
 * 课程页的编辑器与复刻页的验收分组都走这里，避免两套「建会话 → 调接口 →
 * 写 store」的实现慢慢分叉。调用方只负责 UI 状态（按钮禁用、跳转、兜底
 * 提示），身份校验、会话复用、结果归一化都在这一处。
 */

import { ApiError, apiPost } from "@/lib/client-api";
import { currentStudentId } from "@/lib/client-identity";
import { useCodeStore } from "@/stores";
import {
  normalizeIssue,
  normalizeSuggestion,
  type ValidateResponse,
} from "@/lib/validation-response";

/** 提交管线的可观测节点 —— 供悬浮球的工具链面板逐步点亮。 */
export type ValidationPipelineStep =
  "identity" | "session" | "validate" | "normalize" | "store";

export async function submitValidation({
  moduleId,
  content,
  sessionId,
  onStep,
}: {
  moduleId: string;
  content: string;
  /** 本次挂载内已创建的会话；没有则先建一个 */
  sessionId: string | null;
  /** 管线节点回调：每个阶段完成时触发一次（不传则静默，行为与旧版一致）。 */
  onStep?: (step: ValidationPipelineStep) => void;
}): Promise<{
  sessionId: string;
  usedFallback: boolean;
  response: ValidateResponse;
}> {
  const text = content.trim();
  if (text === "") {
    throw new ApiError(0, "EMPTY_CONTENT", "先写下点什么，再提交点评。", true);
  }

  const store = useCodeStore.getState();
  store.beginValidation();

  try {
    const studentId = currentStudentId();
    if (studentId === "") {
      throw new ApiError(
        0,
        "NO_IDENTITY",
        "还没有学生身份，刷新页面后再试。",
        true,
      );
    }
    onStep?.("identity");

    let currentSession = sessionId;
    if (currentSession === null) {
      const created = await apiPost<{ sessionId: string }>("/api/session", {
        studentId,
        moduleId,
      });
      currentSession = created.sessionId;
    }
    onStep?.("session");

    const result = await apiPost<ValidateResponse>("/api/agent/validate", {
      studentId,
      sessionId: currentSession,
      moduleId,
      taskType: store.taskType,
      content: text,
    });
    onStep?.("validate");

    useCodeStore.getState().resolveValidation(
      {
        id: "",
        studentId,
        sessionId: currentSession,
        taskType: store.taskType,
        totalScore: result.totalScore,
        level: result.level,
        isCorrect: result.isCorrect,
        dimensions: result.dimensions,
        issues: result.issues.map(normalizeIssue),
        suggestions: result.suggestions.map(normalizeSuggestion),
        createdAt: new Date().toISOString(),
      },
      result.counterExample ?? null,
    );
    onStep?.("normalize");
    onStep?.("store");

    return {
      sessionId: currentSession,
      usedFallback: result.usedFallback,
      response: result,
    };
  } catch (error) {
    useCodeStore
      .getState()
      .failValidation(
        error instanceof ApiError ? error.message : "网络异常，请重试。",
      );
    throw error;
  }
}
