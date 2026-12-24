import { useMemo, type ReactNode } from "react";
import { Download, Info, Plus, SlidersHorizontal } from "lucide-react";
import type { DatabaseRow } from "../../../../src/core/database.ts";
import type { ChartBucket } from "../../../../src/core/database-chart.ts";
import { dt } from "./shared";
import { NUMERIC_AGGS, formatMetric, isNumericCandidate } from "./chart/format";
import { ChartTooltip } from "./chart/chart-tooltip";
import { type ChartModel, useChartModel } from "./chart/use-chart-model";
import { donutChart } from "./chart/donut-chart";
import { barChart } from "./chart/bar-chart";
import { lineChart } from "./chart/line-chart";
import { columnChart } from "./chart/column-chart";
import { chartLegend } from "./chart/chart-legend";
import { chartDrilldown } from "./chart/chart-drilldown";
import { chartConfigDrawer } from "./chart/chart-config-drawer";

export { legendRowIds } from "./chart/chart-legend";

function renderSvgChart(m: ChartModel): ReactNode {
  const {
    create, readonly, stageWidth, setDrawerOpen, config, chartResult, data, effectiveLegend, ySubtitle, kpiText,
    openDrilldown, baseHeight,
  } = m;
  if (config.type === "number") {
    return (
      <div
        style={{
          padding: "36px 8px 28px",
          display: "flex",
          flexDirection: "column",
          alignItems: "flex-start",
          gap: 10,
        }}
      >
        <div
          style={{
            fontSize: "clamp(42px, 6.5cqw, 68px)",
            fontWeight: 650,
            lineHeight: 1.05,
            letterSpacing: "-0.04em",
            fontVariantNumeric: "tabular-nums",
            color: "var(--foreground)",
          }}
        >
          {kpiText}
        </div>
        <div style={{ fontSize: 14, fontWeight: 500, color: "var(--quiet)" }}>{ySubtitle}</div>
        {config.caption && (
          <div style={{ fontSize: 13, color: "var(--quiet)", maxWidth: 520 }}>{config.caption}</div>
        )}
        <button
          type="button"
          style={{
            marginTop: 4,
            border: "1px solid var(--et-tile-border)",
            background: "var(--et-tile-bg)",
            color: "var(--foreground)",
            borderRadius: 8,
            padding: "4px 10px",
            fontSize: 12.5,
          }}
          onClick={() =>
            openDrilldown(
              ySubtitle,
              chartResult.rows.map((r) => r.id),
              "var(--primary)",
              kpiText,
            )
          }
        >
          {chartResult.rows.length} {dt("pages")}
        </button>
      </div>
    );
  }

  const positiveDonutBuckets = config.type === "donut" ? data.buckets.filter((b) => b.total > 0) : data.buckets;
  const isEmpty = positiveDonutBuckets.length === 0;
  if (isEmpty) {
    return (
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          justifyContent: "center",
          gap: 12,
          minHeight: Math.min(baseHeight, 260),
          padding: "28px 16px",
          textAlign: "center",
        }}
      >
        <svg
          width={220}
          height={88}
          viewBox="0 0 220 88"
          aria-hidden
          style={{ opacity: 0.16, color: "var(--foreground)" }}
        >
          <rect x={14} y={44} width={28} height={38} rx={2.5} fill="currentColor" />
          <rect x={54} y={18} width={28} height={64} rx={2.5} fill="currentColor" />
          <rect x={94} y={32} width={28} height={50} rx={2.5} fill="currentColor" />
          <rect x={134} y={8} width={28} height={74} rx={2.5} fill="currentColor" />
          <rect x={174} y={50} width={28} height={32} rx={2.5} fill="currentColor" />
          <line x1={6} y1={82} x2={214} y2={82} stroke="currentColor" strokeWidth={1.5} />
        </svg>
        <div style={{ fontSize: 13.5, color: "var(--quiet)" }}>{dt("chartEmpty")}</div>
        <div className="db-line" style={{ gap: 8 }}>
          <button
            type="button"
            style={{ border: "1px solid var(--et-tile-border)", background: "var(--et-tile-bg)", color: "var(--foreground)" }}
            onClick={() => setDrawerOpen(true)}
          >
            <SlidersHorizontal size={14} />
            {dt("configureChart")}
          </button>
          {!readonly && (
            <button type="button" className="db-primary" onClick={() => create()}>
              <Plus size={14} />
              {dt("newPage")}
            </button>
          )}
        </div>
      </div>
    );
  }

  const svgW = Math.max(260, stageWidth - (effectiveLegend === "side" && stageWidth > 620 ? 184 : 0));

  if (config.type === "donut") return donutChart(m, svgW, positiveDonutBuckets);
  if (config.type === "bar") return barChart(m, svgW);
  if (config.type === "line") return lineChart(m, svgW);
  return columnChart(m, svgW);
}

export function ChartView() {
  const m = useChartModel();
  const {
    note, view, setView, create, readonly, gradPrefix, stageRef, stageWidth, drawerOpen, setDrawerOpen, hoveredKey,
    crosshairIdx, tipRef, drilldown, axisProps, config, patchChart, locale, xProp, yProp, data, rowById, isStacked,
    percentMode, colorTheme, colorByValue, effectiveLegend, ySubtitle, kpiText, baseHeight, showSubitemHint,
    handleExportSvg, handleExportPng, domainMin, domainMax, hasExportableChart, db,
  } = m;

  const svgChart = useMemo(() => renderSvgChart(m), [
    config, data, stageWidth, hoveredKey, crosshairIdx, xProp, yProp, isStacked, percentMode, colorTheme, colorByValue,
    domainMin, domainMax, kpiText, ySubtitle, baseHeight, gradPrefix, note.title, readonly, create, locale,
  ]);

  const yPropCandidates = useMemo(() => {
    if (NUMERIC_AGGS.has(config.yAggregation)) {
      const nums = db.properties.filter(isNumericCandidate);
      return nums.length ? nums : axisProps;
    }
    if (config.yAggregation === "checked" || config.yAggregation === "unchecked" || config.yAggregation === "percent_checked" || config.yAggregation === "percent_unchecked") {
      const checks = db.properties.filter((p) => p.type === "checkbox");
      return checks.length ? checks : axisProps;
    }
    return axisProps;
  }, [db.properties, axisProps, config.yAggregation]);

  const drillRows: DatabaseRow[] = useMemo(
    () => (drilldown ? drilldown.rowIds.flatMap((id) => { const r = rowById.get(id); return r ? [r] : []; }) : []),
    [drilldown, rowById],
  );

  const hiddenSet = useMemo(() => new Set(config.hiddenGroups ?? []), [config.hiddenGroups]);
  const toggleBucketHidden = (key: string) => {
    const next = new Set(hiddenSet);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    patchChart({ hiddenGroups: [...next] });
  };

  return (
    <div
      className="db-chart-wrap"
      data-drawer={drawerOpen ? "true" : undefined}
    >
      {/* Main Open Editorial Canvas Column */}
      <div style={{ display: "flex", flexDirection: "column", gap: 12, minWidth: 0 }}>
        {/* Top Compact Bar */}
        <div
          className="db-chart-head"
          style={{
            flexWrap: "wrap",
            paddingBottom: 8,
            borderBottom: "1px solid var(--et-hairline)",
          }}
        >
          <div className="db-line" style={{ gap: 8, flex: "1 1 200px", minWidth: 0 }}>
            {config.caption && config.type !== "number" ? (
              <span style={{ fontSize: 13.5, fontWeight: 520, color: "var(--foreground)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                {config.caption}
              </span>
            ) : (
              <span className="db-muted" style={{ fontSize: 12.5 }}>
                {config.type === "number" ? ySubtitle : `${ySubtitle}${xProp ? ` · ${xProp.name}` : ""}`}
              </span>
            )}
            {data.truncated && (
              <span className="db-muted" style={{ fontSize: 11.5 }}>
                ({dt("truncated")})
              </span>
            )}
          </div>
          <div className="db-line" style={{ gap: 4 }}>
            <button type="button" disabled={!hasExportableChart} onClick={handleExportSvg} title={dt("exportSvg")}>
              <Download size={14} />
              {dt("exportSvg")}
            </button>
            <button type="button" disabled={!hasExportableChart} onClick={handleExportPng} title={dt("exportPng")}>
              <Download size={14} />
              {dt("exportPng")}
            </button>
            <button
              type="button"
              aria-expanded={drawerOpen}
              data-active={drawerOpen}
              onClick={() => setDrawerOpen((v) => !v)}
            >
              <SlidersHorizontal size={14} />
              {dt("editChart")}
            </button>
          </div>
        </div>

        {/* Sub-items flattening hint */}
        {showSubitemHint && (
          <div
            className="db-line"
            style={{
              gap: 8,
              fontSize: 12.5,
              color: "var(--quiet)",
              padding: "6px 10px",
              borderRadius: 8,
              border: "1px solid var(--et-hairline)",
              background: "var(--et-tile-bg)",
              flexWrap: "wrap",
            }}
          >
            <Info size={14} style={{ flexShrink: 0 }} />
            <span className="db-grow">{dt("chartSubitemsHint")}</span>
            {!readonly && (
              <button
                type="button"
                className="db-chart-flatten-btn"
                style={{ fontSize: 12, color: "var(--foreground)" }}
                onClick={() => setView({ subtasks: { ...view.subtasks, mode: "flattened" } })}
              >
                {dt("flattenSubitems")}
              </button>
            )}
          </div>
        )}

        {/* Open Editorial Chart Stage */}
        <div
          className="db-chart-stage"
          data-height={config.height ?? "medium"}
          ref={stageRef}
          style={{
            background: "var(--background)",
            border: "none",
            borderRadius: 0,
            padding: "4px 0",
          }}
        >
          <div
            style={{
              display: "flex",
              flexDirection: effectiveLegend === "side" && stageWidth > 620 ? "row" : "column",
              alignItems: effectiveLegend === "side" && stageWidth > 620 ? "center" : "stretch",
              minWidth: 0,
            }}
          >
            <div style={{ flex: 1, minWidth: 0 }}>{svgChart}</div>
            {chartLegend(m)}
          </div>

          <ChartTooltip show={tipRef} stageWidth={stageWidth} />

          {/* Solid Drilldown Panel */}
          {drilldown && chartDrilldown(m, drilldown, drillRows)}

          {/* Accessible SR-only summary table */}
          <table className="sr-only">
            <caption>{config.caption || `${note.title} ${ySubtitle}`}</caption>
            <thead>
              <tr>
                <th>{xProp?.name ?? dt("group")}</th>
                {isStacked ? data.seriesMeta.map((s) => <th key={s.key}>{s.label}</th>) : <th>{ySubtitle}</th>}
              </tr>
            </thead>
            <tbody>
              {data.buckets.map((b: ChartBucket) => (
                <tr key={b.key}>
                  <td>{b.label}</td>
                  {isStacked ? (
                    b.series.map((s) => <td key={s.key}>{formatMetric(s.value, yProp, config.yAggregation, false, false)}</td>)
                  ) : (
                    <td>{formatMetric(b.total, yProp, config.yAggregation, false, false)}</td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      {/* Collapsible Right Config Drawer */}
      {drawerOpen && chartConfigDrawer(m, yPropCandidates, hiddenSet, toggleBucketHidden)}
    </div>
  );
}
