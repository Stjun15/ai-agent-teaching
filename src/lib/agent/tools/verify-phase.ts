/**
 * verify_phase 工具 —— 验收 Agent 的自动核验手
 *
 * 作用
 * ----
 * 学生在悬浮球里说「帮我验收启动台」时，模型调用本工具：从请求转发的
 * 采集文件映射（浏览器 File System Access 只读扫描的产物）里，按该阶段
 * 的规则常量跑静态检查，返回 ✓/✗ 报告与修复指引。
 *
 * 安全边界
 * --------
 * 只做字符串断言，永不执行学生项目的代码（无 child_process、无 npm/node）。
 * 文件映射来自浏览器端已授权的只读扫描，经 /api/chat 请求体转发到服务端。
 *
 * 结构化 details
 * --------------
 * 评语页的结论卡、待修复清单不解析 Markdown，而是直接读 details：
 * `failures`（失败项 + 文件 + 修复指引）、`improvementNotes`（通过后的
 * 可改进项）、`sparse`（采集范围是否没覆盖到项目本体）。文本报告仍照旧
 * 返回，供对话里直接阅读。
 */

import { defineTool } from "@earendil-works/pi-coding-agent";
import { Type } from "typebox";

import {
  formatReport,
  resolvePhaseIndex,
  verifyPhase,
} from "@/lib/auto-verify";
import {
  collectImprovementNotes,
  formatImprovementNotes,
} from "@/lib/improvement-notes";

interface VerifyFailureDetail {
  label: string;
  detail: string;
  file: string;
}

interface VerifyDetails {
  phaseIndex: number;
  phaseTitle: string;
  verified: boolean;
  passed: number;
  total: number;
  improvements: number;
  improvementNotes: string[];
  failures: VerifyFailureDetail[];
  sparse: boolean;
}

/** 未核验（无文件 / 阶段不存在）时也给齐字段，避免联合类型缺字段。 */
function emptyDetails(phaseIndex: number): VerifyDetails {
  return {
    phaseIndex,
    phaseTitle: "",
    verified: false,
    passed: 0,
    total: 0,
    improvements: 0,
    improvementNotes: [],
    failures: [],
    sparse: false,
  };
}

export function createVerifyPhaseTool(
  collectedFiles: Record<string, string> | null,
  /** 页面一键验收下发的阶段真值（?phase=N）；缺省 = 自由对话路径。 */
  phaseHint?: number,
) {
  return defineTool({
    name: "verify_phase",
    label: "自动核验阶段",
    description:
      "自动核验学生教学平台项目的指定阶段（0=启动台, 1=对话骨架, 2=多步Agent, " +
      "3=知识+数据库+点评, 4=页面连线, 5=结算）。返回 ✓/✗ 逐条核验报告与修复指引。" +
      "学生说「帮我验收 XX」时调用；学生未采集项目文件时提示先点「附带项目代码」。",
    parameters: Type.Object({
      phaseIndex: Type.Number({
        description: "阶段序号 0-5",
      }),
    }),
    execute: async (_toolCallId, params) => {
      if (!collectedFiles || Object.keys(collectedFiles).length === 0) {
        return {
          content: [
            {
              type: "text" as const,
              text:
                "还没有采集到学生项目文件。请先在页面验收证据区点「附带项目代码」" +
                "选择你的项目文件夹，采集完成后再对我说「帮我验收 XX」。",
            },
          ],
          details: emptyDetails(params.phaseIndex),
        };
      }
      // phaseHint 纠偏：页面下发的 ?phase=N 是唯一真值，模型传值缺失/超范围/
      // 冲突时以 hint 为准（模型不参与模块识别）。
      const phaseIndex = resolvePhaseIndex(params.phaseIndex, phaseHint);
      const report =
        phaseIndex === null ? null : verifyPhase(collectedFiles, phaseIndex);
      if (phaseIndex === null || !report) {
        return {
          content: [
            {
              type: "text" as const,
              text: `阶段序号 ${params.phaseIndex} 不存在（有效范围 0-5）。`,
            },
          ],
          details: emptyDetails(params.phaseIndex),
        };
      }
      // 全过之后补几条「可改进项」：规则只判讲义要求是否齐备，不判工程质量。
      // 线索来自源码的纯字符串断言，不改 passed/total，也不影响通过判定。
      const improvements =
        report.passed === report.total && !report.sparse
          ? collectImprovementNotes(collectedFiles)
          : [];
      // 失败项直接给「改哪个文件 + 怎么改」，评语页据此渲染待修复清单。
      const failures: VerifyFailureDetail[] = report.checks
        .filter((check) => !check.ok)
        .map((check) => ({
          label: check.label.replace(/^\s*└\s*/, "").trim(),
          detail: check.fix ?? check.detail.replace(/^未找到——/, ""),
          file: check.file ?? "",
        }));
      return {
        content: [
          {
            type: "text" as const,
            text: formatReport(report) + formatImprovementNotes(improvements),
          },
        ],
        details: {
          phaseIndex,
          phaseTitle: report.phaseTitle,
          verified: true,
          passed: report.passed,
          total: report.total,
          improvements: improvements.length,
          improvementNotes: improvements,
          failures,
          sparse: report.sparse,
        } satisfies VerifyDetails,
      };
    },
  });
}
