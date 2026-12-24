import { useEffect, useId, useMemo, useRef, useState } from "react";
import { currentLocale, intlLocale } from "@/lib/i18n";
import type { ChartConfig, ChartReferenceLine } from "../../../../../src/core/database.ts";
import { computeChartData, type ChartData } from "../../../../../src/core/database-chart.ts";
import { dt, useDb } from "../shared";
import { COUNT_INT_AGGS, HEIGHT_PX, formatMetric, isEligibleAxisProp, resolveChartColor } from "./format";
import { buildStandaloneSvg, slugify, triggerDownload } from "./export";
import type { ShowTooltip, TooltipInfo } from "./chart-tooltip";

export interface DrilldownState {
  title: string;
  subtitle?: string;
  color: string;
  rowIds: string[];
}

/** Everything the chart parts read: the saved options, the computed data and the shared hover state. */
export function useChartModel() {
  const { db, note, view, result, related, setView, open, create, readonly, title } = useDb();
  const gradPrefix = useId().replace(/[^a-zA-Z0-9]/g, "");
  const stageRef = useRef<HTMLDivElement>(null);
  const svgRef = useRef<SVGSVGElement>(null);
  const [stageWidth, setStageWidth] = useState(680);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [hoveredKey, setHoveredKey] = useState<string | null>(null);
  const [crosshairIdx, setCrosshairIdx] = useState<number | null>(null);
  const tipRef = useRef<ShowTooltip>(() => {});
  const setTooltip: ShowTooltip = (tip) => tipRef.current(tip);
  const [drilldown, setDrilldown] = useState<DrilldownState | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    let raf = 0;
    const ro = new ResizeObserver((entries) => {
      const next = Math.round(entries[0]?.contentRect.width ?? 0);
      if (next < 40) return;
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setStageWidth((prev) => (Math.abs(prev - next) >= 2 ? next : prev));
      });
    });
    ro.observe(el);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
    };
  }, []);

  const axisProps = useMemo(() => db.properties.filter(isEligibleAxisProp), [db.properties]);
  const defaultXProp = useMemo(
    () =>
      axisProps.find((p) => p.type === "status" || p.type === "select" || p.type === "date")
      ?? axisProps[0],
    [axisProps],
  );

  const config: ChartConfig = useMemo(
    () => ({
      type: view.chart?.type ?? "column",
      xPropertyId: view.chart?.xPropertyId ?? defaultXProp?.id,
      yAggregation: view.chart?.yAggregation ?? "count_all",
      yPropertyId: view.chart?.yPropertyId,
      stackPropertyId: view.chart?.stackPropertyId,
      sort: view.chart?.sort ?? "manual",
      hideEmptyGroups: view.chart?.hideEmptyGroups ?? false,
      hiddenGroups: view.chart?.hiddenGroups,
      colorTheme: view.chart?.colorTheme ?? "auto",
      colorByValue: view.chart?.colorByValue ?? false,
      height: view.chart?.height ?? "medium",
      gridLines: view.chart?.gridLines ?? "horizontal",
      axisLabels: view.chart?.axisLabels ?? "both",
      legendPosition: view.chart?.legendPosition,
      showDataLabels: view.chart?.showDataLabels ?? false,
      caption: view.chart?.caption ?? "",
      yMin: view.chart?.yMin,
      yMax: view.chart?.yMax,
      referenceLines: view.chart?.referenceLines,
      cumulative: view.chart?.cumulative ?? false,
      smoothLine: view.chart?.smoothLine ?? false,
      fillArea: view.chart?.fillArea ?? false,
      groupStyle: view.chart?.groupStyle ?? "stacked",
      donutLabels: view.chart?.donutLabels ?? "none",
      showCenterValue: view.chart?.showCenterValue ?? true,
    }),
    [view.chart, defaultXProp?.id],
  );

  const patchChart = (patch: Partial<ChartConfig>) => {
    if (readonly) return;
    const merged: ChartConfig = { ...config, ...patch };
    const next: ChartConfig = {
      type: merged.type,
      yAggregation: merged.yAggregation,
    };
    if (merged.xPropertyId) next.xPropertyId = merged.xPropertyId;
    if (merged.yPropertyId) next.yPropertyId = merged.yPropertyId;
    if (merged.stackPropertyId && merged.type !== "donut" && merged.type !== "number") {
      next.stackPropertyId = merged.stackPropertyId;
    }
    if (merged.sort && merged.sort !== "manual") next.sort = merged.sort;
    if (merged.hideEmptyGroups) next.hideEmptyGroups = true;
    if (merged.hiddenGroups?.length) next.hiddenGroups = merged.hiddenGroups;
    if (merged.colorTheme && merged.colorTheme !== "auto") next.colorTheme = merged.colorTheme;
    if (merged.colorByValue) next.colorByValue = true;
    if (merged.height && merged.height !== "medium") next.height = merged.height;
    if (merged.gridLines && merged.gridLines !== "horizontal") next.gridLines = merged.gridLines;
    if (merged.axisLabels && merged.axisLabels !== "both") next.axisLabels = merged.axisLabels;
    if (merged.legendPosition) next.legendPosition = merged.legendPosition;
    if (merged.showDataLabels) next.showDataLabels = true;
    if (merged.caption?.trim()) next.caption = merged.caption.slice(0, 500);
    if (merged.yMin !== undefined && Number.isFinite(merged.yMin)) next.yMin = merged.yMin;
    if (merged.yMax !== undefined && Number.isFinite(merged.yMax)) next.yMax = merged.yMax;
    if (next.yMin !== undefined && next.yMax !== undefined && next.yMin > next.yMax) {
      delete next.yMax;
    }
    if (merged.referenceLines?.length) {
      next.referenceLines = merged.referenceLines
        .filter((r) => Number.isFinite(r.value))
        .slice(0, 32)
        .map((r) => {
          const line: ChartReferenceLine = { value: r.value };
          if (r.label?.trim()) line.label = r.label.slice(0, 128);
          if (r.color) line.color = r.color;
          if (r.dashStyle) line.dashStyle = r.dashStyle;
          return line;
        });
    }
    if (merged.cumulative) next.cumulative = true;
    if (merged.smoothLine) next.smoothLine = true;
    if (merged.fillArea) next.fillArea = true;
    if (merged.groupStyle && merged.groupStyle !== "stacked") next.groupStyle = merged.groupStyle;
    if (merged.donutLabels && merged.donutLabels !== "none") next.donutLabels = merged.donutLabels;
    if (merged.showCenterValue === false) next.showCenterValue = false;
    setView({ chart: next });
  };

  const locale = intlLocale(currentLocale());
  const xProp = useMemo(() => db.properties.find((p) => p.id === config.xPropertyId), [db.properties, config.xPropertyId]);
  const yProp = useMemo(() => db.properties.find((p) => p.id === config.yPropertyId), [db.properties, config.yPropertyId]);
  const stackProp = useMemo(
    () => (config.stackPropertyId && config.type !== "donut" && config.type !== "number"
      ? db.properties.find((p) => p.id === config.stackPropertyId)
      : undefined),
    [db.properties, config.stackPropertyId, config.type],
  );

  // Clear stale drilldown/hover state whenever the chart projection or subtask mode changes.
  useEffect(() => {
    setDrilldown(null);
    setTooltip(null);
    setHoveredKey(null);
    setCrosshairIdx(null);
  }, [
    config.type,
    config.xPropertyId,
    config.yAggregation,
    config.yPropertyId,
    config.stackPropertyId,
    view.subtasks?.mode,
    view.subtasks?.filterScope,
    db.subitems?.enabled,
  ]);

  const { chartResult, excludedSubitems } = useMemo(() => {
    const sub = db.subitems;
    const mode = view.subtasks?.mode ?? "nested";
    if (!sub?.enabled || mode === "flattened" || mode === "disabled" || view.subtasks?.filterScope === "subitems_only") {
      return { chartResult: result, excludedSubitems: 0 };
    }
    // In nested mode, match buildSubitemTree's root promotion so child-only filters render instead of going blank.
    const parentPool =
      mode === "hidden"
        ? new Set(db.rows.filter((r) => !r.archived).map((r) => r.id))
        : new Set(result.rows.map((r) => r.id));
    const childIds = new Set<string>();
    for (const row of db.rows) {
      if (row.archived) continue;
      const pVal = row.props[sub.parentPropertyId];
      if (Array.isArray(pVal) && pVal.some((pid) => typeof pid === "string" && pid !== row.id && parentPool.has(pid))) {
        childIds.add(row.id);
      }
      const cVal = row.props[sub.childPropertyId];
      if (parentPool.has(row.id) && Array.isArray(cVal)) {
        for (const cid of cVal) {
          if (typeof cid === "string" && cid !== row.id) childIds.add(cid);
        }
      }
    }
    if (!childIds.size) return { chartResult: result, excludedSubitems: 0 };
    const topRows = result.rows.filter((r) => !childIds.has(r.id));
    const excluded = result.rows.length - topRows.length;
    if (!excluded) return { chartResult: result, excludedSubitems: 0 };
    return { chartResult: { ...result, rows: topRows }, excludedSubitems: excluded };
  }, [db.rows, db.subitems, result, view.subtasks?.mode, view.subtasks?.filterScope]);

  const data: ChartData = useMemo(
    () => computeChartData(db, chartResult, config, related, { locale }),
    [db, chartResult, config, related, locale],
  );

  const allBucketsForToggle = useMemo(() => {
    if (!drawerOpen || config.type === "number") return [];
    return computeChartData(
      db,
      chartResult,
      { ...config, hiddenGroups: undefined, hideEmptyGroups: false },
      related,
      { locale },
    ).buckets;
  }, [drawerOpen, config, db, chartResult, related, locale]);

  const rowById = useMemo(() => new Map(db.rows.map((r) => [r.id, r])), [db.rows]);
  const statusProp = useMemo(() => db.properties.find((p) => p.type === "status" || p.type === "select"), [db.properties]);

  const isStacked = !!stackProp && data.seriesMeta.length > 0;
  const percentMode = isStacked && config.groupStyle === "percent" && (config.type === "column" || config.type === "bar");
  const colorTheme = config.colorTheme ?? "auto";
  const colorByValue = !!config.colorByValue && !isStacked;
  const effectiveLegend: NonNullable<ChartConfig["legendPosition"]> =
    config.legendPosition ?? (config.type === "donut" || isStacked ? "bottom" : "off");

  const ySubtitle = useMemo(() => {
    const aggName = dt(config.yAggregation);
    if (config.yAggregation === "count_all" || !yProp) return aggName;
    return `${aggName} · ${yProp.name}`;
  }, [config.yAggregation, yProp]);

  const kpiText = useMemo(() => {
    if (data.kpiValue == null) return "—";
    if (typeof data.kpiValue === "number") return formatMetric(data.kpiValue, yProp, config.yAggregation, false, false);
    return String(data.kpiValue);
  }, [data.kpiValue, yProp, config.yAggregation]);

  const openDrilldown = (titleText: string, rowIds: string[], color: string, subtitle?: string) => {
    setDrilldown({ title: titleText, rowIds, color, subtitle });
  };

  const showTip = (e: { clientX: number; clientY: number }, info: Omit<TooltipInfo, "x" | "y">) => {
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTooltip({
      ...info,
      x: e.clientX - rect.left,
      y: e.clientY - rect.top,
    });
  };

  const baseHeight = HEIGHT_PX[config.height ?? "medium"];
  const showSubitemHint = excludedSubitems > 0;

  const legendItems = useMemo<{ key: string; label: string; color: string; value?: string }[]>(() => {
    if (config.type === "number" || effectiveLegend === "off") return [];
    if (config.type === "donut") {
      return data.buckets
        .filter((b) => b.total > 0)
        .map((b, i) => ({
          key: b.key,
          label: b.label,
          color: resolveChartColor(colorTheme, b.color, i, false),
          value: formatMetric(b.total, yProp, config.yAggregation, false, true),
        }));
    }
    if (isStacked) {
      return data.seriesMeta.map((s, i) => ({
        key: s.key,
        label: s.label,
        color: resolveChartColor(colorTheme, s.color, i, false),
      }));
    }
    return data.buckets.map((b, i) => ({
      key: b.key,
      label: b.label,
      color: resolveChartColor(colorTheme, b.color, i, false),
    }));
  }, [config.type, effectiveLegend, data.buckets, data.seriesMeta, isStacked, colorTheme, yProp, config.yAggregation]);

  const buildExport = () =>
    buildStandaloneSvg(
      config.type === "number" ? null : svgRef.current,
      stageRef.current,
      {
        title: config.caption?.trim() || note.title || undefined,
        legend: legendItems,
        fallbackKpi:
          config.type === "number"
            ? { value: kpiText, subtitle: ySubtitle, caption: config.caption || undefined }
            : undefined,
      },
    );

  const handleExportSvg = () => {
    const built = buildExport();
    if (!built) return;
    const blob = new Blob([built.svgString], { type: "image/svg+xml;charset=utf-8" });
    triggerDownload(blob, `${slugify(note.title)}-${config.type}.svg`);
  };

  const handleExportPng = () => {
    const built = buildExport();
    if (!built) return;
    const svgBlob = new Blob([built.svgString], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(svgBlob);
    const img = new Image();
    img.onload = () => {
      try {
        const scale = 2;
        const canvas = document.createElement("canvas");
        canvas.width = built.width * scale;
        canvas.height = built.height * scale;
        const ctx = canvas.getContext("2d");
        if (ctx) {
          ctx.scale(scale, scale);
          ctx.drawImage(img, 0, 0, built.width, built.height);
          canvas.toBlob((pngBlob) => {
            if (pngBlob) triggerDownload(pngBlob, `${slugify(note.title)}-${config.type}.png`);
          }, "image/png");
        }
      } finally {
        URL.revokeObjectURL(url);
      }
    };
    img.onerror = () => URL.revokeObjectURL(url);
    img.src = url;
  };

  const refValues = useMemo(() => (config.referenceLines ?? []).map((r) => r.value).filter(Number.isFinite), [config.referenceLines]);
  const domainMin = useMemo(
    () => Math.min(data.minValue, ...refValues, 0),
    [data.minValue, refValues],
  );
  const domainMax = useMemo(
    () => Math.max(data.maxValue, ...refValues, 0),
    [data.maxValue, refValues],
  );

  const refDefaultValue = useMemo(() => {
    const span = domainMax - domainMin;
    if (span <= 0) return 5;
    return Math.round((domainMin + span / 2) * 10) / 10;
  }, [domainMin, domainMax]);
  const hasExportableChart = config.type === "number" || (config.type === "donut" ? data.buckets.some((b) => b.total > 0) : data.buckets.length > 0);
  const integerAxis = !percentMode && COUNT_INT_AGGS.has(config.yAggregation);
  const showHGrid = config.gridLines === "horizontal" || config.gridLines === "both";
  const showVGrid = config.gridLines === "vertical" || config.gridLines === "both";
  const showXAxisTitle = config.axisLabels === "x_axis" || config.axisLabels === "both";
  const showYAxisTitle = config.axisLabels === "y_axis" || config.axisLabels === "both";

  return {
    note, view, setView, open, create, readonly, title, gradPrefix, stageRef, svgRef, stageWidth, drawerOpen,
    setDrawerOpen, hoveredKey, setHoveredKey, crosshairIdx, setCrosshairIdx, tipRef, drilldown, setDrilldown,
    axisProps, config, patchChart, locale, xProp, yProp, stackProp, chartResult, excludedSubitems, data, rowById,
    statusProp, isStacked, percentMode, colorTheme, colorByValue, effectiveLegend, ySubtitle, kpiText,
    openDrilldown, showTip, baseHeight, showSubitemHint, legendItems, handleExportSvg, handleExportPng, domainMin,
    domainMax, refDefaultValue, hasExportableChart, integerAxis, showHGrid, showVGrid, showXAxisTitle,
    showYAxisTitle, db, allBucketsForToggle, setTooltip,
  };
}

export type ChartModel = ReturnType<typeof useChartModel>;
