import type { ReactNode } from "react";
import type { ChartBucket } from "../../../../../src/core/database-chart.ts";
import { dt } from "../shared";
import { formatMetric, resolveChartColor } from "./format";
import { donutArcPath, truncateText } from "./geometry";
import type { ChartModel } from "./use-chart-model";

export function donutChart(m: ChartModel, svgW: number, positiveDonutBuckets: ChartBucket[]): ReactNode {
  const {
    note, svgRef, hoveredKey, setHoveredKey, config, yProp, colorTheme, openDrilldown, showTip, baseHeight,
    setTooltip,
  } = m;
  const svgH = baseHeight;
  const cx = svgW / 2;
  const cy = svgH / 2;
  const outerR = Math.max(44, Math.min(svgW * (config.donutLabels !== "none" ? 0.28 : 0.38), svgH * 0.41));
  const innerR = outerR * 0.62;
  const total = positiveDonutBuckets.reduce((acc, b) => acc + b.total, 0);
  let angle = -Math.PI / 2;
  const slices = positiveDonutBuckets.map((bucket, idx) => {
    const share = total > 0 ? bucket.total / total : 0;
    const start = angle;
    const end = start + share * Math.PI * 2;
    angle = end;
    return {
      bucket,
      idx,
      share,
      start,
      end,
      mid: (start + end) / 2,
      color: resolveChartColor(colorTheme, bucket.color, idx, false),
    };
  });
  const hoveredSlice = hoveredKey ? slices.find((s) => s.bucket.key === hoveredKey) : undefined;
  const centerVal = hoveredSlice
    ? formatMetric(hoveredSlice.bucket.total, yProp, config.yAggregation, false, true)
    : formatMetric(total, yProp, config.yAggregation, false, true);
  const centerLbl = hoveredSlice ? truncateText(hoveredSlice.bucket.label, 18) : dt("total");

  return (
    <svg
      ref={svgRef}
      width={svgW}
      height={svgH}
      viewBox={`0 0 ${svgW} ${svgH}`}
      role="img"
      aria-label={`${note.title} ${dt("chartDonut")}`}
      style={{ display: "block", width: "100%", height: svgH, overflow: "visible" }}
    >
      {slices.map((s) => {
        const dimmed = hoveredKey !== null && hoveredKey !== s.bucket.key;
        const pctStr = `${Math.round(s.share * 1000) / 10}%`;
        const valStr = formatMetric(s.bucket.total, yProp, config.yAggregation, false, false);
        const labelR = outerR + 16;
        const lx = cx + labelR * Math.cos(s.mid);
        const ly = cy + labelR * Math.sin(s.mid);
        const rightSide = Math.cos(s.mid) >= 0;
        const sliceText =
          config.donutLabels === "value"
            ? valStr
            : config.donutLabels === "name"
              ? truncateText(s.bucket.label, 14)
              : config.donutLabels === "name_and_value"
                ? `${truncateText(s.bucket.label, 12)} (${valStr})`
                : "";
        return (
          <g key={s.bucket.key}>
            <path
              d={donutArcPath(cx, cy, outerR, innerR, s.start, s.end)}
              fill={s.color}
              stroke={slices.length > 1 ? "var(--background)" : "none"}
              strokeWidth={slices.length > 1 ? 1.5 : 0}
              opacity={dimmed ? 0.28 : 1}
              tabIndex={0}
              role="button"
              aria-label={`${s.bucket.label}: ${valStr} (${pctStr})`}
              style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
              onMouseEnter={(e) => {
                setHoveredKey(s.bucket.key);
                showTip(e, {
                  title: s.bucket.label,
                  items: [{ color: s.color, value: valStr, share: pctStr }],
                  rowCount: s.bucket.rowIds.length,
                });
              }}
              onMouseMove={(e) =>
                showTip(e, {
                  title: s.bucket.label,
                  items: [{ color: s.color, value: valStr, share: pctStr }],
                  rowCount: s.bucket.rowIds.length,
                })
              }
              onMouseLeave={() => {
                setHoveredKey(null);
                setTooltip(null);
              }}
              onClick={() => openDrilldown(s.bucket.label, s.bucket.rowIds, s.color, `${valStr} · ${pctStr}`)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  openDrilldown(s.bucket.label, s.bucket.rowIds, s.color, `${valStr} · ${pctStr}`);
                }
              }}
            />
            {sliceText && s.share >= 0.045 && (
              <text
                x={lx}
                y={ly + 4}
                textAnchor={rightSide ? "start" : "end"}
                fill="var(--quiet)"
                fontSize={11}
                style={{ pointerEvents: "none", fontVariantNumeric: "tabular-nums" }}
              >
                {sliceText}
              </text>
            )}
          </g>
        );
      })}
      {config.showCenterValue !== false && (
        <g style={{ pointerEvents: "none" }}>
          <text
            x={cx}
            y={cy + 3}
            textAnchor="middle"
            fill="var(--foreground)"
            fontSize={28}
            fontWeight={600}
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {centerVal}
          </text>
          <text
            x={cx}
            y={cy + 21}
            textAnchor="middle"
            fill="var(--quiet)"
            fontSize={11}
            fontWeight={550}
            letterSpacing="0.06em"
            style={{ textTransform: "uppercase" }}
          >
            {centerLbl}
          </text>
        </g>
      )}
    </svg>
  );
}
