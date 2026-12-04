import type { ReportSubAbilityEvidence } from "@/schemas";

import { MASTERY_MAX_SCORE } from "@/lib/scores";
import {
  RADAR_CENTER,
  RADAR_RINGS,
  RADAR_SIZE,
  SUB_ABILITY_SHORT_LABELS,
  buildRadarData,
  radarAxisPoint,
  radarRingPath,
} from "@/lib/sub-ability-radar";

/**
 * 六项子能力的六边形雷达图。
 *
 * 为什么用雷达图而不是六条横线
 * --------------------------
 * 六项能力是一个整体画像：只看单条进度条，读者要自己在脑子里把六个数拼起来；
 * 六边形把「哪一项凸出、哪一项凹进去」直接画出来，一眼能看到形状。
 *
 * 为什么轴上是缩写
 * --------------
 * 「理解 AI 行为模式」这类全名放在顶点外侧会撑破画布，所以轴上用两到四个字的
 * 缩写，图下的图例再给出全名与分数。轴从正上方开始顺时针排列，与图例顺序一致。
 *
 * 未测评项（`score === null`）的处理
 * ------------------------------
 * 雷达图必须闭合才能连线，所以未测评项按中心点（0 位置）参与闭合，但：
 * - 不画数据点，避免看起来像「测得 0 分」；
 * - 图下明确写「未测评项按中心闭合，不代表 0 分」；
 * - 图例仍写「未测评」，与报告其它地方的口径一致。
 * 全都没测评时只画网格，不画数据多边形。
 */
export function SubAbilityRadar({
  abilities,
}: {
  abilities: readonly ReportSubAbilityEvidence[];
}) {
  const { dataPoints, dataPath, measuredCount, hasUnmeasured, summary } =
    buildRadarData(abilities);

  return (
    <figure className="flex flex-col items-center gap-3">
      <svg
        viewBox={`0 0 ${RADAR_SIZE} ${RADAR_SIZE}`}
        role="img"
        aria-label={`六项子能力雷达图：${summary}`}
        className="w-full max-w-[360px]"
      >
        <title>六项子能力雷达图</title>
        <desc>{summary}</desc>

        {/* 五层同心六边形网格 */}
        {Array.from({ length: RADAR_RINGS }, (_, index) => (
          <path
            key={`ring-${index}`}
            d={radarRingPath((index + 1) / RADAR_RINGS)}
            className="fill-none stroke-border"
            strokeWidth={1}
          />
        ))}

        {/* 六根轴线 */}
        {abilities.map((ability, index) => {
          const point = radarAxisPoint(index, 1);
          return (
            <line
              key={`axis-${ability.key}`}
              x1={RADAR_CENTER}
              y1={RADAR_CENTER}
              x2={point.x}
              y2={point.y}
              className="stroke-border"
              strokeWidth={1}
            />
          );
        })}

        {measuredCount === 0 ? (
          <text
            x={RADAR_CENTER}
            y={RADAR_CENTER}
            textAnchor="middle"
            className="fill-muted-foreground text-[14.5px]"
          >
            尚无子能力证据
          </text>
        ) : (
          <path
            d={dataPath}
            className="fill-primary/10 stroke-primary"
            strokeWidth={2}
            strokeLinejoin="round"
          />
        )}

        {/* 只给有证据的项画点；未测评项留在中心，不画点 */}
        {dataPoints.map((point) => {
          if (point.ability.score === null) return null;
          return (
            <circle
              key={`dot-${point.ability.key}`}
              cx={point.x}
              cy={point.y}
              r={4.5}
              className="fill-primary stroke-background"
              strokeWidth={2}
            />
          );
        })}

        {/* 轴标签：正上方与正下方居中，左右两侧分别向外对齐 */}
        {abilities.map((ability, index) => {
          const point = radarAxisPoint(index, 1.17);
          const anchor =
            index === 0 || index === 3
              ? "middle"
              : index === 1 || index === 2
                ? "start"
                : "end";
          return (
            <text
              key={`label-${ability.key}`}
              x={point.x}
              y={point.y}
              textAnchor={anchor}
              dominantBaseline="middle"
              className="fill-foreground text-[14.5px]"
            >
              {SUB_ABILITY_SHORT_LABELS[ability.key] ?? ability.label}
            </text>
          );
        })}
      </svg>

      <figcaption className="w-full">
        <ul className="grid grid-cols-2 gap-x-4 gap-y-2 text-sm">
          {abilities.map((ability) => (
            <li
              key={ability.key}
              className="flex min-w-0 items-baseline justify-between gap-2"
            >
              <span className="min-w-0 truncate text-foreground">
                {ability.label}
              </span>
              <span className="shrink-0 text-muted-foreground tabular-nums">
                {ability.score === null
                  ? "未测评"
                  : `${ability.score} / ${MASTERY_MAX_SCORE}`}
              </span>
            </li>
          ))}
        </ul>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          外圈为 {MASTERY_MAX_SCORE} 分，从正上方开始顺时针。
          {hasUnmeasured && "未测评项按中心点闭合，只用于连线，不代表 0 分。"}
        </p>
      </figcaption>
    </figure>
  );
}
