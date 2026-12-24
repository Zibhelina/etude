import type { ReactNode } from "react";
import type { ChartData } from "../../../../../src/core/database-chart.ts";
import { dt } from "../shared";
import { formatMetric } from "./format";
import type { ChartModel } from "./use-chart-model";

/** The pages behind one legend entry: a whole series when the chart is stacked, otherwise one bucket. */
export function legendRowIds(data: Pick<ChartData, "buckets">, key: string, stacked: boolean): string[] {
  if (!stacked) return data.buckets.find((b) => b.key === key)?.rowIds ?? [];
  return [...new Set(data.buckets.flatMap((b) => b.series.filter((x) => x.key === key).flatMap((x) => x.rowIds)))];
}

export function chartLegend(m: ChartModel): ReactNode {
  const {
    stageWidth, hoveredKey, setHoveredKey, config, yProp, data, isStacked, effectiveLegend, openDrilldown,
    baseHeight, legendItems,
  } = m;
  if (!legendItems.length) return null;
  const isSide = effectiveLegend === "side" && stageWidth > 620;
  return (
    <div
      role="list"
      aria-label={dt("legend")}
      style={{
        display: "flex",
        flexDirection: isSide ? "column" : "row",
        flexWrap: isSide ? "nowrap" : "wrap",
        gap: isSide ? 4 : "6px 14px",
        padding: isSide ? "8px 0 8px 16px" : "10px 4px 2px",
        width: isSide ? 168 : "100%",
        flexShrink: 0,
        alignContent: "flex-start",
        maxHeight: isSide ? baseHeight : undefined,
        overflowY: isSide ? "auto" : undefined,
      }}
    >
      {legendItems.map((item) => (
        <button
          key={item.key}
          type="button"
          role="listitem"
          className="db-chart-legend-btn"
          style={{
            padding: "2px 6px",
            gap: 6,
            fontSize: 12,
            justifyContent: "flex-start",
            color: hoveredKey === item.key ? "var(--foreground)" : "var(--quiet)",
            opacity: hoveredKey !== null && hoveredKey !== item.key ? 0.45 : 1,
          }}
          onMouseEnter={() => setHoveredKey(item.key)}
          onMouseLeave={() => setHoveredKey(null)}
          onClick={() => {
            const b = isStacked ? undefined : data.buckets.find((x) => x.key === item.key);
            if (isStacked) {
              openDrilldown(item.label, legendRowIds(data, item.key, true), item.color);
            } else if (b) {
              openDrilldown(b.label, b.rowIds, item.color, formatMetric(b.total, yProp, config.yAggregation, false, false));
            }
          }}
        >
          <span
            aria-hidden
            style={{
              width: 9,
              height: 9,
              borderRadius: 2.5,
              background: item.color,
              flexShrink: 0,
            }}
          />
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{item.label}</span>
          {item.value && (
            <span style={{ marginLeft: "auto", fontVariantNumeric: "tabular-nums", color: "var(--foreground)", fontWeight: 520 }}>
              {item.value}
            </span>
          )}
        </button>
      ))}
    </div>
  );
}
