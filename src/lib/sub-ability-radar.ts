import type { ReportSubAbilityEvidence } from "@/schemas";

import { MASTERY_MAX_SCORE } from "@/lib/scores";

/**
 * 六项子能力雷达图的纯几何与短标签。
 *
 * 学习报告页（React SVG）与导出（HTML / PDF 的 SVG 字符串）共用这一份，
 * 避免两处的轴顺序、半径、短标签各写一套后慢慢漂移。
 */
export const RADAR_SIZE = 360;
export const RADAR_CENTER = RADAR_SIZE / 2;
export const RADAR_RADIUS = 110;
export const RADAR_RINGS = 5;
export const RADAR_AXIS_COUNT = 6;

/** 轴上的短标签；键与 `SubAbilityKey` 一致。 */
export const SUB_ABILITY_SHORT_LABELS: Record<string, string> = {
  intentExpression: "表达",
  taskDecomposition: "分解",
  contextManagement: "上下文",
  qualityJudgment: "质量",
  iterativeOptimization: "迭代",
  understandingAI: "AI 行为",
};

/** 一个轴上的数据点。`ratio` 为 0~1，未测评项固定为 0。 */
export interface RadarDatum {
  ability: ReportSubAbilityEvidence;
  ratio: number;
  x: number;
  y: number;
}

function axisAngle(index: number) {
  // 从正上方开始，顺时针每 60° 一根轴。
  return ((-90 + (index * 360) / RADAR_AXIS_COUNT) * Math.PI) / 180;
}

/** 第 `index` 根轴、距圆心 `ratio`（0~1）处的坐标。 */
export function radarAxisPoint(index: number, ratio: number) {
  const angle = axisAngle(index);
  return {
    x: RADAR_CENTER + Math.cos(angle) * RADAR_RADIUS * ratio,
    y: RADAR_CENTER + Math.sin(angle) * RADAR_RADIUS * ratio,
  };
}

/** 某一圈六边形的闭合路径。 */
export function radarRingPath(ratio: number) {
  return (
    Array.from({ length: RADAR_AXIS_COUNT }, (_, index) => {
      const point = radarAxisPoint(index, ratio);
      return `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`;
    }).join(" ") + " Z"
  );
}

/**
 * 把六项能力换算成雷达图数据。
 *
 * 未测评项（`score === null`）按中心点参与闭合，但不画数据点；
 * 返回值里同时给出 `hasUnmeasured`，调用方负责把「不代表 0 分」写清楚。
 */
export function buildRadarData(abilities: readonly ReportSubAbilityEvidence[]) {
  const dataPoints: RadarDatum[] = abilities.map((ability, index) => {
    const ratio =
      ability.score === null
        ? 0
        : Math.max(0, Math.min(1, ability.score / MASTERY_MAX_SCORE));
    return { ability, ratio, ...radarAxisPoint(index, ratio) };
  });

  const dataPath =
    dataPoints
      .map((point, index) => {
        return `${index === 0 ? "M" : "L"}${point.x.toFixed(1)},${point.y.toFixed(1)}`;
      })
      .join(" ") + " Z";

  const measuredCount = abilities.filter(
    (ability) => ability.score !== null,
  ).length;

  const summary = abilities
    .map(
      (ability) =>
        `${ability.label} ${ability.score === null ? "未测评" : `${ability.score} 分`}`,
    )
    .join("；");

  return {
    dataPoints,
    dataPath,
    measuredCount,
    hasUnmeasured: measuredCount < abilities.length,
    summary,
  };
}
