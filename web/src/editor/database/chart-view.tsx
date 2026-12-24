import { useEffect, useId, useMemo, useRef, useState, type MouseEvent, type ReactNode, type RefObject } from "react";
import { currentLocale, intlLocale } from "@/lib/i18n";
import {
  BarChart3,
  BarChartHorizontal,
  Download,
  Eye,
  EyeOff,
  Hash,
  Info,
  PieChart,
  Plus,
  SlidersHorizontal,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";
import {
  type Aggregation,
  type ChartConfig,
  type ChartReferenceLine,
  type DatabaseProperty,
  type DatabaseRow,
} from "../../../../src/core/database.ts";
import {
  computeChartData,
  type ChartBucket,
  type ChartData,
} from "../../../../src/core/database-chart.ts";
import { formatValue } from "../../../../src/core/database-query.ts";
import { Pill } from "./cell";
import {
  colors,
  dt,
  label,
  MenuSelect,
  PropertyChoice,
  RowIcon,
  useDb,
  type SelectOption,
} from "./shared";
import { NumberInput } from "./number-input";

const CHART_TYPES: readonly { type: ChartConfig["type"]; key: string; Icon: typeof BarChart3 }[] = [
  { type: "column", key: "chartColumn", Icon: BarChart3 },
  { type: "bar", key: "chartBar", Icon: BarChartHorizontal },
  { type: "line", key: "chartLine", Icon: TrendingUp },
  { type: "donut", key: "chartDonut", Icon: PieChart },
  { type: "number", key: "chartNumber", Icon: Hash },
];

const ORU_PALETTE = ["teal", "blue", "gold", "orange", "purple", "green", "pink", "red", "grey", "brown"] as const;

const HEIGHT_PX: Record<NonNullable<ChartConfig["height"]>, number> = {
  small: 240,
  medium: 340,
  large: 440,
  extra_large: 560,
};

const HEIGHT_OPTIONS: readonly { value: NonNullable<ChartConfig["height"]>; short: string }[] = [
  { value: "small", short: "S" },
  { value: "medium", short: "M" },
  { value: "large", short: "L" },
  { value: "extra_large", short: "XL" },
];

const Y_AGGREGATIONS: readonly Aggregation[] = [
  "count_all",
  "sum",
  "average",
  "median",
  "min",
  "max",
  "range",
  "count_values",
  "count_unique",
  "count_empty",
  "count_not_empty",
  "percent_empty",
  "percent_not_empty",
  "checked",
  "unchecked",
  "percent_checked",
  "percent_unchecked",
];

const NUMERIC_AGGS = new Set<Aggregation>(["sum", "average", "median", "min", "max", "range"]);
const COUNT_INT_AGGS = new Set<Aggregation>([
  "count_all",
  "count_values",
  "count_unique",
  "count_empty",
  "count_not_empty",
  "checked",
  "unchecked",
]);
const PERCENT_AGGS = new Set<Aggregation>([
  "percent_empty",
  "percent_not_empty",
  "percent_checked",
  "percent_unchecked",
]);

function kbColor(name: string): string {
  if (/^#[\da-f]{3,8}$/i.test(name)) return name;
  if (name === "brown") return "var(--kb-brown, #9a7457)";
  return colors.includes(name as (typeof colors)[number]) ? `var(--kb-${name})` : "var(--primary)";
}

function resolveChartColor(
  theme: string,
  baseColor: string | undefined,
  index: number,
  colorByValue: boolean,
  ratio?: number,
): string {
  const intensity = colorByValue && ratio !== undefined ? Math.round(30 + Math.max(0, Math.min(1, ratio)) * 70) : null;
  if (theme === "monochrome" || theme === "primary") {
    const pct = intensity ?? Math.max(36, 96 - (index % 6) * 11);
    return pct >= 95 ? "var(--primary)" : `color-mix(in oklab, var(--primary) ${pct}%, var(--background))`;
  }
  if (theme !== "auto" && theme !== "colorful") {
    const hue = kbColor(theme);
    const pct = intensity ?? Math.max(40, 96 - (index % 6) * 10);
    return pct >= 95 ? hue : `color-mix(in oklab, ${hue} ${pct}%, var(--background))`;
  }
  const token = theme === "colorful" ? ORU_PALETTE[index % ORU_PALETTE.length] : (baseColor ?? ORU_PALETTE[index % ORU_PALETTE.length]);
  const hue = kbColor(token);
  if (intensity !== null) {
    return `color-mix(in oklab, ${hue} ${intensity}%, var(--background))`;
  }
  return hue;
}

function isEligibleAxisProp(p: DatabaseProperty): boolean {
  return p.type !== "button" && p.type !== "files";
}

function isNumericCandidate(p: DatabaseProperty): boolean {
  return p.type === "number" || p.type === "formula" || p.type === "rollup";
}

const numberFormats = new Map<string, Intl.NumberFormat>();
// Building a formatter costs far more than using one, and a chart needs one per tick, label and point.
function numberFormat(locale: string, options: Intl.NumberFormatOptions): Intl.NumberFormat {
  const key = locale + JSON.stringify(options);
  let format = numberFormats.get(key);
  if (!format) numberFormats.set(key, (format = new Intl.NumberFormat(locale, options)));
  return format;
}

function formatMetric(
  value: number,
  yProp: DatabaseProperty | undefined,
  agg: Aggregation,
  percentMode = false,
  compact = false,
): string {
  if (!Number.isFinite(value)) return "—";
  const locale = intlLocale(currentLocale());
  if (percentMode || PERCENT_AGGS.has(agg)) {
    const rounded = Math.abs(value - Math.round(value)) < 0.05 ? Math.round(value) : Number(value.toFixed(1));
    return `${rounded}%`;
  }
  if (yProp && NUMERIC_AGGS.has(agg) && yProp.type === "number") {
    if (compact && Math.abs(value) >= 1000 && yProp.format !== "percent") {
      try {
        return numberFormat(locale, {
          notation: "compact",
          maximumFractionDigits: 1,
          ...(yProp.format === "currency" ? { style: "currency", currency: yProp.currency ?? "USD" } : {}),
        }).format(value);
      } catch {
        // Fall through to standard formatting.
      }
    }
    return formatValue(yProp, Math.abs(value - Math.round(value)) < 1e-9 ? Math.round(value) : Number(value.toFixed(2)), locale);
  }
  if (compact && Math.abs(value) >= 1000) {
    return numberFormat(locale, { notation: "compact", maximumFractionDigits: 1 }).format(value);
  }
  const maxFrac = COUNT_INT_AGGS.has(agg) ? 0 : 2;
  return numberFormat(locale, { maximumFractionDigits: maxFrac }).format(value);
}

function niceStep(raw: number, integerOnly: boolean): number {
  if (!Number.isFinite(raw) || raw <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(raw));
  const scaled = raw / pow;
  const step = (scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10) * pow;
  return integerOnly ? Math.max(1, Math.ceil(step)) : step;
}

function computeScale(
  rawMin: number,
  rawMax: number,
  opts: { percent?: boolean; integerOnly?: boolean; fixedMin?: number; fixedMax?: number; ticks?: number },
): { min: number; max: number; ticks: number[] } {
  if (opts.percent && opts.fixedMin === undefined && opts.fixedMax === undefined) {
    return { min: 0, max: 100, ticks: [0, 25, 50, 75, 100] };
  }
  let lo = opts.fixedMin ?? Math.min(0, rawMin);
  let hi = opts.fixedMax ?? Math.max(0, rawMax);
  if (hi <= lo) {
    hi = lo + (opts.integerOnly ? 4 : 1);
  }
  const target = opts.ticks ?? 5;
  const step = niceStep((hi - lo) / Math.max(2, target - 1), !!opts.integerOnly);
  const niceMin = opts.fixedMin ?? Math.floor(lo / step) * step;
  const niceMax = opts.fixedMax ?? Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  const safeMax = niceMax <= niceMin ? niceMin + step : niceMax;
  for (let v = niceMin; v <= safeMax + step * 1e-6 && ticks.length < 16; v += step) {
    ticks.push(Number(v.toPrecision(10)));
  }
  return { min: niceMin, max: safeMax, ticks };
}

function truncateText(text: string, maxChars: number): string {
  if (text.length <= maxChars) return text;
  return maxChars <= 1 ? "…" : text.slice(0, maxChars - 1).trimEnd() + "…";
}

function roundedVBarPath(x: number, y: number, w: number, h: number, r: number, roundTop: boolean, roundBottom: boolean): string {
  if (w <= 0 || h <= 0) return "";
  const rad = Math.min(r, w / 2, h / 2);
  const tl = roundTop ? rad : 0;
  const tr = roundTop ? rad : 0;
  const br = roundBottom ? rad : 0;
  const bl = roundBottom ? rad : 0;
  return [
    `M ${x + tl} ${y}`,
    `H ${x + w - tr}`,
    tr ? `Q ${x + w} ${y} ${x + w} ${y + tr}` : "",
    `V ${y + h - br}`,
    br ? `Q ${x + w} ${y + h} ${x + w - br} ${y + h}` : "",
    `H ${x + bl}`,
    bl ? `Q ${x} ${y + h} ${x} ${y + h - bl}` : "",
    `V ${y + tl}`,
    tl ? `Q ${x} ${y} ${x + tl} ${y}` : "",
    "Z",
  ].filter(Boolean).join(" ");
}

function roundedHBarPath(x: number, y: number, w: number, h: number, r: number, roundRight: boolean, roundLeft: boolean): string {
  if (w <= 0 || h <= 0) return "";
  const rad = Math.min(r, w / 2, h / 2);
  const tl = roundLeft ? rad : 0;
  const bl = roundLeft ? rad : 0;
  const tr = roundRight ? rad : 0;
  const br = roundRight ? rad : 0;
  return [
    `M ${x + tl} ${y}`,
    `H ${x + w - tr}`,
    tr ? `Q ${x + w} ${y} ${x + w} ${y + tr}` : "",
    `V ${y + h - br}`,
    br ? `Q ${x + w} ${y + h} ${x + w - br} ${y + h}` : "",
    `H ${x + bl}`,
    bl ? `Q ${x} ${y + h} ${x} ${y + h - bl}` : "",
    `V ${y + tl}`,
    tl ? `Q ${x} ${y} ${x + tl} ${y}` : "",
    "Z",
  ].filter(Boolean).join(" ");
}

/** Fritsch-Carlson monotone cubic Hermite spline path so smoothed charts never overshoot below 0. */
function linePath(points: readonly { x: number; y: number }[], smooth: boolean): string {
  if (!points.length) return "";
  if (points.length === 1) return `M ${points[0].x} ${points[0].y}`;
  if (!smooth || points.length === 2) {
    return points.map((pt, i) => `${i === 0 ? "M" : "L"} ${pt.x.toFixed(2)} ${pt.y.toFixed(2)}`).join(" ");
  }
  const n = points.length;
  const dx: number[] = [];
  const dy: number[] = [];
  const slopes: number[] = [];
  for (let i = 0; i < n - 1; i++) {
    dx.push(points[i + 1].x - points[i].x);
    dy.push(points[i + 1].y - points[i].y);
    slopes.push(dx[i] === 0 ? 0 : dy[i] / dx[i]);
  }
  const m: number[] = new Array(n).fill(0);
  m[0] = slopes[0];
  m[n - 1] = slopes[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (slopes[i - 1] * slopes[i] <= 0) {
      m[i] = 0;
    } else {
      m[i] = (slopes[i - 1] + slopes[i]) / 2;
    }
  }
  for (let i = 0; i < n - 1; i++) {
    if (slopes[i] === 0) {
      m[i] = 0;
      m[i + 1] = 0;
    } else {
      const a = m[i] / slopes[i];
      const b = m[i + 1] / slopes[i];
      const h = Math.hypot(a, b);
      if (h > 3) {
        const tau = 3 / h;
        m[i] = tau * a * slopes[i];
        m[i + 1] = tau * b * slopes[i];
      }
    }
  }
  const cmds = [`M ${points[0].x.toFixed(2)} ${points[0].y.toFixed(2)}`];
  for (let i = 0; i < n - 1; i++) {
    const seg = dx[i] / 3;
    const c1x = points[i].x + seg;
    const c1y = points[i].y + m[i] * seg;
    const c2x = points[i + 1].x - seg;
    const c2y = points[i + 1].y - m[i + 1] * seg;
    cmds.push(`C ${c1x.toFixed(2)} ${c1y.toFixed(2)} ${c2x.toFixed(2)} ${c2y.toFixed(2)} ${points[i + 1].x.toFixed(2)} ${points[i + 1].y.toFixed(2)}`);
  }
  return cmds.join(" ");
}

function donutArcPath(cx: number, cy: number, outerR: number, innerR: number, startAngle: number, endAngle: number): string {
  const sweep = endAngle - startAngle;
  if (sweep >= Math.PI * 2 - 1e-4) {
    const mid = startAngle + Math.PI;
    return [
      `M ${(cx + outerR * Math.cos(startAngle)).toFixed(2)} ${(cy + outerR * Math.sin(startAngle)).toFixed(2)}`,
      `A ${outerR} ${outerR} 0 1 1 ${(cx + outerR * Math.cos(mid)).toFixed(2)} ${(cy + outerR * Math.sin(mid)).toFixed(2)}`,
      `A ${outerR} ${outerR} 0 1 1 ${(cx + outerR * Math.cos(startAngle)).toFixed(2)} ${(cy + outerR * Math.sin(startAngle)).toFixed(2)}`,
      `M ${(cx + innerR * Math.cos(startAngle)).toFixed(2)} ${(cy + innerR * Math.sin(startAngle)).toFixed(2)}`,
      `A ${innerR} ${innerR} 0 1 0 ${(cx + innerR * Math.cos(mid)).toFixed(2)} ${(cy + innerR * Math.sin(mid)).toFixed(2)}`,
      `A ${innerR} ${innerR} 0 1 0 ${(cx + innerR * Math.cos(startAngle)).toFixed(2)} ${(cy + innerR * Math.sin(startAngle)).toFixed(2)}`,
      "Z",
    ].join(" ");
  }
  const large = sweep > Math.PI ? 1 : 0;
  const x1 = cx + outerR * Math.cos(startAngle);
  const y1 = cy + outerR * Math.sin(startAngle);
  const x2 = cx + outerR * Math.cos(endAngle);
  const y2 = cy + outerR * Math.sin(endAngle);
  const x3 = cx + innerR * Math.cos(endAngle);
  const y3 = cy + innerR * Math.sin(endAngle);
  const x4 = cx + innerR * Math.cos(startAngle);
  const y4 = cy + innerR * Math.sin(startAngle);
  return [
    `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
    `A ${outerR} ${outerR} 0 ${large} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
    `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
    `A ${innerR} ${innerR} 0 ${large} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
    "Z",
  ].join(" ");
}

function slugify(name: string): string {
  const s = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  return s || "chart";
}

function resolveCssColor(host: HTMLElement, value: string): string {
  if (!value || value === "none" || value === "transparent" || value.startsWith("url(")) return value;
  if (!value.includes("var(") && !value.includes("color-mix(")) return value;
  const probe = document.createElement("span");
  probe.style.position = "absolute";
  probe.style.visibility = "hidden";
  probe.style.pointerEvents = "none";
  probe.style.color = value;
  host.appendChild(probe);
  try {
    const resolved = getComputedStyle(probe).color;
    return resolved || value;
  } finally {
    probe.remove();
  }
}

interface ExportLegendItem {
  label: string;
  color: string;
  value?: string;
}

function buildStandaloneSvg(
  svgEl: SVGSVGElement | null,
  hostEl: HTMLElement | null,
  options?: {
    title?: string;
    legend?: ExportLegendItem[];
    fallbackKpi?: { value: string; subtitle: string; caption?: string };
  },
): { svgString: string; width: number; height: number } | null {
  const host = hostEl ?? document.body;
  const bg = resolveCssColor(host, "var(--background)") || "#141414";
  const fg = resolveCssColor(host, "var(--foreground)") || "#f5f5f5";
  const quiet = resolveCssColor(host, "var(--quiet)") || "#8c8c8c";
  const titleText = (options?.title ?? "").trim();
  const fallbackKpi = options?.fallbackKpi;

  if (!svgEl && fallbackKpi) {
    const width = 520;
    const showCaption = Boolean(fallbackKpi.caption && fallbackKpi.caption.trim() !== titleText);
    const hasTitle = Boolean(titleText);
    const headerOffset = hasTitle ? 32 : 0;
    const height = (showCaption ? 216 : 190) + headerOffset;
    const esc = (s: string) => s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
    const svgString = [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" style="font-family: Inter, -apple-system, BlinkMacSystemFont, sans-serif;">`,
      `<rect width="${width}" height="${height}" fill="${bg}" />`,
      hasTitle ? `<text x="36" y="40" fill="${fg}" font-size="15" font-weight="600" letter-spacing="-0.01em">${esc(titleText)}</text>` : "",
      `<text x="36" y="${96 + headerOffset}" fill="${fg}" font-size="54" font-weight="650" letter-spacing="-0.04em">${esc(fallbackKpi.value)}</text>`,
      `<text x="36" y="${132 + headerOffset}" fill="${quiet}" font-size="14" font-weight="500">${esc(fallbackKpi.subtitle)}</text>`,
      showCaption ? `<text x="36" y="${160 + headerOffset}" fill="${quiet}" font-size="12.5">${esc(fallbackKpi.caption!)}</text>` : "",
      "</svg>",
    ].join("");
    return { svgString, width, height };
  }
  if (!svgEl) return null;

  const rect = svgEl.getBoundingClientRect();
  const width = Math.max(1, Math.round(Number(svgEl.getAttribute("width")) || rect.width || 680));
  const chartHeight = Math.max(1, Math.round(Number(svgEl.getAttribute("height")) || rect.height || 340));
  const clone = svgEl.cloneNode(true) as SVGSVGElement;

  const colorAttrs = ["fill", "stroke", "stop-color"] as const;
  const walk = [clone, ...Array.from(clone.querySelectorAll("*"))];
  for (const node of walk) {
    for (const attr of colorAttrs) {
      const val = node.getAttribute(attr);
      if (val && (val.includes("var(") || val.includes("color-mix("))) {
        node.setAttribute(attr, resolveCssColor(host, val));
      }
    }
    if (node instanceof SVGElement) {
      if (node.style.fill) node.style.fill = resolveCssColor(host, node.style.fill);
      if (node.style.stroke) node.style.stroke = resolveCssColor(host, node.style.stroke);
    }
  }

  const ns = "http://www.w3.org/2000/svg";
  const headerPad = titleText ? 38 : 0;
  const legendItems = options?.legend ?? [];
  const padX = 18;
  const maxRowW = Math.max(140, width - padX * 2);
  const legendRows: { item: ExportLegendItem; x: number; labelW: number; valueW: number }[][] = [];
  if (legendItems.length > 0) {
    let row: { item: ExportLegendItem; x: number; labelW: number; valueW: number }[] = [];
    let curX = 0;
    for (const item of legendItems) {
      const labelW = Math.ceil(item.label.length * 7.1);
      const valueW = item.value ? Math.ceil(item.value.length * 6.9) : 0;
      const itemW = 10 + 6 + labelW + (valueW ? 6 + valueW : 0);
      if (row.length > 0 && curX + itemW > maxRowW) {
        legendRows.push(row);
        row = [];
        curX = 0;
      }
      row.push({ item, x: curX, labelW, valueW });
      curX += itemW + 18;
    }
    if (row.length > 0) legendRows.push(row);
  }
  const legendRowH = 22;
  const legendPad = legendRows.length > 0 ? 12 + legendRows.length * legendRowH + 10 : 0;
  const totalHeight = headerPad + chartHeight + legendPad;

  clone.setAttribute("xmlns", ns);
  clone.setAttribute("width", String(width));
  clone.setAttribute("height", String(totalHeight));
  clone.setAttribute("viewBox", `0 0 ${width} ${totalHeight}`);
  clone.style.fontFamily = "Inter, -apple-system, BlinkMacSystemFont, sans-serif";

  if (headerPad > 0) {
    const chartGroup = document.createElementNS(ns, "g");
    chartGroup.setAttribute("transform", `translate(0, ${headerPad})`);
    const existing = Array.from(clone.childNodes);
    for (const child of existing) {
      if (child instanceof SVGElement && child.tagName.toLowerCase() === "defs") continue;
      chartGroup.appendChild(child);
    }
    clone.appendChild(chartGroup);
  }

  const bgRect = document.createElementNS(ns, "rect");
  bgRect.setAttribute("x", "0");
  bgRect.setAttribute("y", "0");
  bgRect.setAttribute("width", String(width));
  bgRect.setAttribute("height", String(totalHeight));
  bgRect.setAttribute("fill", bg);
  clone.insertBefore(bgRect, clone.firstChild);

  if (titleText) {
    const titleEl = document.createElementNS(ns, "text");
    titleEl.setAttribute("x", String(padX));
    titleEl.setAttribute("y", "25");
    titleEl.setAttribute("fill", fg);
    titleEl.setAttribute("font-size", "14.5");
    titleEl.setAttribute("font-weight", "600");
    titleEl.setAttribute("letter-spacing", "-0.01em");
    titleEl.textContent = truncateText(titleText, Math.max(20, Math.floor((width - padX * 2) / 8)));
    clone.appendChild(titleEl);
  }

  if (legendRows.length > 0) {
    const legendGroup = document.createElementNS(ns, "g");
    const baseY = headerPad + chartHeight + 10;
    legendRows.forEach((row, rIdx) => {
      const y = baseY + rIdx * legendRowH;
      for (const entry of row) {
        const ix = padX + entry.x;
        const swatch = document.createElementNS(ns, "rect");
        swatch.setAttribute("x", String(ix));
        swatch.setAttribute("y", String(y));
        swatch.setAttribute("width", "10");
        swatch.setAttribute("height", "10");
        swatch.setAttribute("rx", "2.5");
        swatch.setAttribute("fill", resolveCssColor(host, entry.item.color));
        legendGroup.appendChild(swatch);

        const lbl = document.createElementNS(ns, "text");
        lbl.setAttribute("x", String(ix + 16));
        lbl.setAttribute("y", String(y + 9));
        lbl.setAttribute("fill", quiet);
        lbl.setAttribute("font-size", "12");
        lbl.setAttribute("font-weight", "500");
        lbl.textContent = entry.item.label;
        legendGroup.appendChild(lbl);

        if (entry.item.value) {
          const val = document.createElementNS(ns, "text");
          val.setAttribute("x", String(ix + 16 + entry.labelW + 6));
          val.setAttribute("y", String(y + 9));
          val.setAttribute("fill", fg);
          val.setAttribute("font-size", "12");
          val.setAttribute("font-weight", "600");
          val.textContent = entry.item.value;
          legendGroup.appendChild(val);
        }
      }
    });
    clone.appendChild(legendGroup);
  }

  const serializer = new XMLSerializer();
  return { svgString: serializer.serializeToString(clone), width, height: totalHeight };
}

function triggerDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface TooltipInfo {
  x: number;
  y: number;
  title: string;
  items: { color: string; label?: string; value: string; share?: string }[];
  rowCount: number;
}

interface DrilldownState {
  title: string;
  subtitle?: string;
  color: string;
  rowIds: string[];
}

type ShowTooltip = (tip: TooltipInfo | null) => void;

/** Follows the pointer on its own, so moving over the chart does not redraw it. */
function ChartTooltip({ show, stageWidth }: { show: RefObject<ShowTooltip>; stageWidth: number }) {
  const [tooltip, setTooltip] = useState<TooltipInfo | null>(null);
  useEffect(() => {
    show.current = setTooltip;
    return () => {
      show.current = () => {};
    };
  }, [show]);
  if (!tooltip) return null;
  return (
    <div
      className="db-chart-tip"
      role="tooltip"
      style={{
        left: Math.max(8, Math.min(stageWidth - 210, tooltip.x + 14)),
        top: Math.max(8, tooltip.y - 14),
        minWidth: 160,
        maxWidth: 240,
        whiteSpace: "normal",
        display: "flex",
        flexDirection: "column",
        gap: 4,
      }}
    >
      <div style={{ fontSize: 12.5, fontWeight: 600, color: "var(--foreground)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
        {tooltip.title}
      </div>
      {tooltip.items.map((item, i) => (
        <div key={i} className="db-line" style={{ gap: 6, fontSize: 12 }}>
          <span style={{ width: 9, height: 9, borderRadius: 2.5, background: item.color, flexShrink: 0 }} />
          {item.label && (
            <span style={{ color: "var(--quiet)", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
              {item.label}
            </span>
          )}
          <span style={{ marginLeft: "auto", fontWeight: 600, fontVariantNumeric: "tabular-nums", color: "var(--foreground)" }}>
            {item.value}
          </span>
          {item.share && (
            <span style={{ color: "var(--quiet)", fontVariantNumeric: "tabular-nums" }}>{item.share}</span>
          )}
        </div>
      ))}
      <div style={{ fontSize: 11, color: "var(--quiet)", paddingTop: 2, borderTop: "1px solid var(--et-hairline)" }}>
        {tooltip.rowCount} {dt("pages")}
      </div>
    </div>
  );
}

/** The pages behind one legend entry: a whole series when the chart is stacked, otherwise one bucket. */
export function legendRowIds(data: Pick<ChartData, "buckets">, key: string, stacked: boolean): string[] {
  if (!stacked) return data.buckets.find((b) => b.key === key)?.rowIds ?? [];
  return [...new Set(data.buckets.flatMap((b) => b.series.filter((x) => x.key === key).flatMap((x) => x.rowIds)))];
}

export function ChartView() {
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

  const renderSvgChart = (): ReactNode => {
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

    // ---- DONUT CHART ----
    if (config.type === "donut") {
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

    // ---- HORIZONTAL BAR CHART ----
    if (config.type === "bar") {
      const seriesCount = isStacked ? data.seriesMeta.length : 1;
      const sideBySide = isStacked && config.groupStyle === "side_by_side";
      const rowStep = sideBySide ? Math.max(38, seriesCount * 18 + 14) : 40;
      const padTop = 18;
      const padRight = config.showDataLabels || !isStacked ? 54 : 20;
      const padBottom = showXAxisTitle ? 50 : 32;
      const padLeft = Math.round(Math.min(136, Math.max(78, svgW * 0.25)));
      const svgH = Math.max(baseHeight, data.buckets.length * rowStep + padTop + padBottom);
      const plotW = Math.max(80, svgW - padLeft - padRight);
      const plotH = svgH - padTop - padBottom;

      const scale = computeScale(domainMin, domainMax, {
        percent: percentMode,
        integerOnly: integerAxis,
        fixedMin: config.yMin,
        fixedMax: config.yMax,
        ticks: Math.max(3, Math.min(6, Math.floor(plotW / 80))),
      });
      const xPos = (v: number) => padLeft + ((v - scale.min) / (scale.max - scale.min)) * plotW;
      const zeroX = xPos(Math.max(scale.min, Math.min(scale.max, 0)));
      const maxChars = Math.max(8, Math.floor((padLeft - 14) / 7));
      const maxBucketTotal = Math.max(...data.buckets.map((b) => Math.abs(b.total)), 1);

      return (
        <svg
          ref={svgRef}
          width={svgW}
          height={svgH}
          viewBox={`0 0 ${svgW} ${svgH}`}
          role="img"
          aria-label={`${note.title} ${dt("chartBar")}`}
          style={{ display: "block", width: "100%", height: svgH }}
        >
          {/* Vertical gridlines */}
          {scale.ticks.map((tick) => {
            const tx = xPos(tick);
            return (
              <g key={tick}>
                {(showVGrid || showHGrid) && (
                  <line
                    x1={tx}
                    y1={padTop}
                    x2={tx}
                    y2={padTop + plotH}
                    stroke="var(--et-hairline)"
                    strokeWidth={1}
                  />
                )}
                <text
                  x={tx}
                  y={padTop + plotH + 18}
                  textAnchor="middle"
                  fill="var(--quiet)"
                  fontSize={11}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {formatMetric(tick, yProp, config.yAggregation, percentMode, true)}
                </text>
              </g>
            );
          })}

          {/* Baseline */}
          <line x1={zeroX} y1={padTop} x2={zeroX} y2={padTop + plotH} stroke="var(--et-tile-border)" strokeWidth={1} />

          {/* Bars */}
          {data.buckets.map((bucket, bi) => {
            const bandY = padTop + (bi * plotH) / data.buckets.length;
            const bandH = plotH / data.buckets.length;
            const barH = Math.min(32, Math.max(18, bandH * 0.64));
            const barY = bandY + (bandH - barH) / 2;
            const ratio = Math.abs(bucket.total) / maxBucketTotal;

            if (!isStacked) {
              const color = resolveChartColor(colorTheme, bucket.color, bi, colorByValue, ratio);
              const vx = xPos(bucket.total);
              const rx = Math.min(zeroX, vx);
              const rw = Math.max(0, Math.abs(vx - zeroX));
              const valStr = formatMetric(bucket.total, yProp, config.yAggregation, false, false);
              const pctStr = data.grandTotal > 0 ? `${Math.round((bucket.total / data.grandTotal) * 1000) / 10}%` : "";
              const dimmed = hoveredKey !== null && hoveredKey !== bucket.key;
              return (
                <g key={bucket.key}>
                  <text
                    x={padLeft - 10}
                    y={bandY + bandH / 2 + 4}
                    textAnchor="end"
                    fill="var(--foreground)"
                    fontSize={12}
                  >
                    <title>{bucket.label}</title>
                    {truncateText(bucket.label, maxChars)}
                  </text>
                  <path
                    d={roundedHBarPath(rx, barY, Math.max(rw, bucket.total !== 0 ? 2 : 0), barH, 2.5, bucket.total >= 0, bucket.total < 0)}
                    fill={color}
                    opacity={dimmed ? 0.32 : 1}
                    tabIndex={0}
                    role="button"
                    aria-label={`${bucket.label}: ${valStr}`}
                    style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                    onMouseEnter={(e) => {
                      setHoveredKey(bucket.key);
                      showTip(e, {
                        title: bucket.label,
                        items: [{ color, value: valStr, share: pctStr }],
                        rowCount: bucket.rowIds.length,
                      });
                    }}
                    onMouseMove={(e) =>
                      showTip(e, {
                        title: bucket.label,
                        items: [{ color, value: valStr, share: pctStr }],
                        rowCount: bucket.rowIds.length,
                      })
                    }
                    onMouseLeave={() => {
                      setHoveredKey(null);
                      setTooltip(null);
                    }}
                    onClick={() => openDrilldown(bucket.label, bucket.rowIds, color, valStr)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openDrilldown(bucket.label, bucket.rowIds, color, valStr);
                      }
                    }}
                  />
                  <text
                    x={Math.max(zeroX, vx) + 8}
                    y={bandY + bandH / 2 + 4}
                    textAnchor="start"
                    fill="var(--quiet)"
                    fontSize={11.5}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {formatMetric(bucket.total, yProp, config.yAggregation, false, true)}
                  </text>
                </g>
              );
            }

            if (sideBySide) {
              const subH = Math.min(24, Math.max(6, (bandH * 0.78 - (seriesCount - 1) * 2) / seriesCount));
              const totalSubH = subH * seriesCount + (seriesCount - 1) * 2;
              const startY = bandY + (bandH - totalSubH) / 2;
              return (
                <g key={bucket.key}>
                  <text x={padLeft - 10} y={bandY + bandH / 2 + 4} textAnchor="end" fill="var(--foreground)" fontSize={12}>
                    <title>{bucket.label}</title>
                    {truncateText(bucket.label, maxChars)}
                  </text>
                  {bucket.series.map((seg, si) => {
                    const color = resolveChartColor(colorTheme, seg.color, si, false);
                    const vx = xPos(seg.value);
                    const rx = Math.min(zeroX, vx);
                    const rw = Math.abs(vx - zeroX);
                    const sy = startY + si * (subH + 2);
                    const valStr = formatMetric(seg.value, yProp, config.yAggregation, false, false);
                    const pctStr = `${Math.round(seg.percent * 10) / 10}%`;
                    const dimmed = hoveredKey !== null && hoveredKey !== seg.key;
                    return (
                      <g key={seg.key}>
                        <path
                          d={roundedHBarPath(rx, sy, rw, subH, 2.5, seg.value >= 0, seg.value < 0)}
                          fill={color}
                          opacity={dimmed ? 0.28 : 1}
                          tabIndex={0}
                          role="button"
                          aria-label={`${bucket.label} · ${seg.label}: ${valStr}`}
                          style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                          onMouseEnter={(e) => {
                            setHoveredKey(seg.key);
                            showTip(e, {
                              title: bucket.label,
                              items: [{ color, label: seg.label, value: valStr, share: pctStr }],
                              rowCount: seg.rowIds.length,
                            });
                          }}
                          onMouseMove={(e) =>
                            showTip(e, {
                              title: bucket.label,
                              items: [{ color, label: seg.label, value: valStr, share: pctStr }],
                              rowCount: seg.rowIds.length,
                            })
                          }
                          onMouseLeave={() => {
                            setHoveredKey(null);
                            setTooltip(null);
                          }}
                          onClick={() => openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr)}
                          onKeyDown={(e) => {
                            if (e.key === "Enter" || e.key === " ") {
                              e.preventDefault();
                              openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr);
                            }
                          }}
                        />
                        {config.showDataLabels && seg.value !== 0 && (
                          <text x={Math.max(zeroX, vx) + 6} y={sy + subH / 2 + 4} fill="var(--quiet)" fontSize={10.5} style={{ fontVariantNumeric: "tabular-nums" }}>
                            {formatMetric(seg.value, yProp, config.yAggregation, false, true)}
                          </text>
                        )}
                      </g>
                    );
                  })}
                </g>
              );
            }

            // Stacked or 100% horizontal
            let posAcc = 0;
            let negAcc = 0;
            const segEntries = bucket.series
              .map((seg, si) => ({ seg, si, v: percentMode ? seg.percent : seg.value }))
              .filter((e) => e.v !== 0);
            const lastPosIdx = segEntries.findLastIndex((e) => e.v > 0);
            const lastNegIdx = segEntries.findLastIndex((e) => e.v < 0);

            return (
              <g key={bucket.key}>
                <text x={padLeft - 10} y={bandY + bandH / 2 + 4} textAnchor="end" fill="var(--foreground)" fontSize={12}>
                  <title>{bucket.label}</title>
                  {truncateText(bucket.label, maxChars)}
                </text>
                {segEntries.map(({ seg, si, v }, ei) => {
                  const startVal = v >= 0 ? posAcc : negAcc;
                  const endVal = startVal + v;
                  if (v >= 0) posAcc = endVal;
                  else negAcc = endVal;
                  const x1 = xPos(startVal);
                  const x2 = xPos(endVal);
                  const rx = Math.min(x1, x2);
                  const rw = Math.abs(x2 - x1);
                  const color = resolveChartColor(colorTheme, seg.color, si, false);
                  const valStr = formatMetric(percentMode ? seg.percent : seg.value, yProp, config.yAggregation, percentMode, false);
                  const pctStr = `${Math.round(seg.percent * 10) / 10}%`;
                  const dimmed = hoveredKey !== null && hoveredKey !== seg.key;
                  return (
                    <path
                      key={seg.key}
                      d={roundedHBarPath(rx, barY, rw, barH, 2.5, ei === lastPosIdx, ei === lastNegIdx)}
                      fill={color}
                      opacity={dimmed ? 0.28 : 1}
                      tabIndex={0}
                      role="button"
                      aria-label={`${bucket.label} · ${seg.label}: ${valStr}`}
                      style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                      onMouseEnter={(e) => {
                        setHoveredKey(seg.key);
                        showTip(e, {
                          title: bucket.label,
                          items: [{ color, label: seg.label, value: valStr, share: percentMode ? undefined : pctStr }],
                          rowCount: seg.rowIds.length,
                        });
                      }}
                      onMouseMove={(e) =>
                        showTip(e, {
                          title: bucket.label,
                          items: [{ color, label: seg.label, value: valStr, share: percentMode ? undefined : pctStr }],
                          rowCount: seg.rowIds.length,
                        })
                      }
                      onMouseLeave={() => {
                        setHoveredKey(null);
                        setTooltip(null);
                      }}
                      onClick={() => openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr);
                        }
                      }}
                    />
                  );
                })}
                {config.showDataLabels && (
                  <text
                    x={xPos(percentMode ? (posAcc > 0 ? 100 : 0) : posAcc) + 8}
                    y={bandY + bandH / 2 + 4}
                    fill="var(--quiet)"
                    fontSize={11}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {percentMode ? "100%" : formatMetric(bucket.total, yProp, config.yAggregation, false, true)}
                  </text>
                )}
              </g>
            );
          })}

          {/* Vertical Reference Lines */}
          {(config.referenceLines ?? []).map((ref, idx) => {
            const rx = xPos(ref.value);
            const rColor = ref.color ? kbColor(ref.color) : "var(--quiet)";
            return (
              <g key={idx} style={{ pointerEvents: "none" }}>
                <line
                  x1={rx}
                  y1={padTop}
                  x2={rx}
                  y2={padTop + plotH}
                  stroke={rColor}
                  strokeWidth={1.5}
                  strokeDasharray={ref.dashStyle === "dash" ? "5 4" : undefined}
                />
                {ref.label && (
                  <text x={rx + 4} y={padTop + 12} fill={rColor} fontSize={10.5} fontWeight={550}>
                    {ref.label}
                  </text>
                )}
              </g>
            );
          })}

          {showXAxisTitle && (
            <text x={padLeft + plotW / 2} y={svgH - 8} textAnchor="middle" fill="var(--quiet)" fontSize={11.5} fontWeight={500}>
              {ySubtitle}
            </text>
          )}
        </svg>
      );
    }

    // ---- COLUMN & LINE CHARTS (shared Y axis & X band layout) ----
    const svgH = baseHeight;
    const padTop = config.showDataLabels ? 26 : 18;
    const padRight = 18;
    const padBottom = showXAxisTitle ? 54 : 36;
    const padLeft = showYAxisTitle ? 62 : 48;
    const plotW = Math.max(80, svgW - padLeft - padRight);
    const plotH = Math.max(80, svgH - padTop - padBottom);

    const scale = computeScale(domainMin, domainMax, {
      percent: percentMode,
      integerOnly: integerAxis,
      fixedMin: config.yMin,
      fixedMax: config.yMax,
      ticks: Math.max(3, Math.min(6, Math.floor(plotH / 54))),
    });
    const yPos = (v: number) => padTop + plotH - ((v - scale.min) / (scale.max - scale.min)) * plotH;
    const zeroY = yPos(Math.max(scale.min, Math.min(scale.max, 0)));
    const bandW = plotW / data.buckets.length;
    const labelStride = Math.max(1, Math.ceil((data.buckets.length * 64) / plotW));
    const maxLabelChars = Math.max(5, Math.floor((bandW * labelStride) / 7));

    // ---- LINE CHART ----
    if (config.type === "line") {
      const seriesList = isStacked
        ? data.seriesMeta.map((meta, si) => ({
            key: meta.key,
            label: meta.label,
            color: resolveChartColor(colorTheme, meta.color, si, false),
            points: data.buckets.map((b, bi) => {
              const seg = b.series[si];
              const val = seg?.value ?? 0;
              return {
                x: padLeft + (bi + 0.5) * bandW,
                y: yPos(val),
                val,
                bucket: b,
                rowIds: seg?.rowIds ?? [],
                percent: seg?.percent ?? 0,
              };
            }),
          }))
        : [
            {
              key: "__main__",
              label: ySubtitle,
              color: resolveChartColor(colorTheme, undefined, 0, false),
              points: data.buckets.map((b, bi) => ({
                x: padLeft + (bi + 0.5) * bandW,
                y: yPos(b.total),
                val: b.total,
                bucket: b,
                rowIds: b.rowIds,
                percent: data.grandTotal > 0 ? (b.total / data.grandTotal) * 100 : 0,
              })),
            },
          ];

      const handleLinePointer = (e: MouseEvent<SVGRectElement>) => {
        const rect = e.currentTarget.getBoundingClientRect();
        const relX = e.clientX - rect.left;
        const idx = Math.max(0, Math.min(data.buckets.length - 1, Math.floor((relX / Math.max(1, rect.width)) * data.buckets.length)));
        setCrosshairIdx(idx);
        const bucket = data.buckets[idx];
        if (!bucket) return;
        const items = seriesList.map((s) => {
          const pt = s.points[idx];
          const valStr = formatMetric(pt.val, yProp, config.yAggregation, false, false);
          return {
            color: s.color,
            label: isStacked ? s.label : undefined,
            value: valStr,
            share: !isStacked && data.grandTotal > 0 ? `${Math.round(pt.percent * 10) / 10}%` : undefined,
          };
        });
        showTip(e, { title: bucket.label, items, rowCount: bucket.rowIds.length });
      };

      const activeBucket = crosshairIdx !== null ? data.buckets[crosshairIdx] : undefined;
      const activeX = crosshairIdx !== null ? padLeft + (crosshairIdx + 0.5) * bandW : null;

      return (
        <svg
          ref={svgRef}
          width={svgW}
          height={svgH}
          viewBox={`0 0 ${svgW} ${svgH}`}
          role="img"
          aria-label={`${note.title} ${dt("chartLine")}`}
          style={{ display: "block", width: "100%", height: svgH }}
        >
          <defs>
            {config.fillArea &&
              seriesList.map((s, si) => (
                <linearGradient key={s.key} id={`${gradPrefix}area${si}`} x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={s.color} stopOpacity={0.24} />
                  <stop offset="100%" stopColor={s.color} stopOpacity={0.01} />
                </linearGradient>
              ))}
          </defs>

          {/* Horizontal gridlines + Y ticks */}
          {scale.ticks.map((tick) => {
            const ty = yPos(tick);
            return (
              <g key={tick}>
                {showHGrid && <line x1={padLeft} y1={ty} x2={padLeft + plotW} y2={ty} stroke="var(--et-hairline)" strokeWidth={1} />}
                <text x={padLeft - 8} y={ty + 4} textAnchor="end" fill="var(--quiet)" fontSize={11} style={{ fontVariantNumeric: "tabular-nums" }}>
                  {formatMetric(tick, yProp, config.yAggregation, false, true)}
                </text>
              </g>
            );
          })}

          {/* Vertical gridlines + X ticks */}
          {data.buckets.map((b, bi) => {
            const cx = padLeft + (bi + 0.5) * bandW;
            return (
              <g key={b.key}>
                {showVGrid && <line x1={cx} y1={padTop} x2={cx} y2={padTop + plotH} stroke="var(--et-hairline)" strokeWidth={1} />}
                {bi % labelStride === 0 && (
                  <text x={cx} y={padTop + plotH + 18} textAnchor="middle" fill="var(--quiet)" fontSize={11}>
                    <title>{b.label}</title>
                    {truncateText(b.label, maxLabelChars)}
                  </text>
                )}
              </g>
            );
          })}

          <line x1={padLeft} y1={zeroY} x2={padLeft + plotW} y2={zeroY} stroke="var(--et-tile-border)" strokeWidth={1} />

          {/* Reference Lines */}
          {(config.referenceLines ?? []).map((ref, idx) => {
            const ry = yPos(ref.value);
            const rColor = ref.color ? kbColor(ref.color) : "var(--quiet)";
            return (
              <g key={idx} style={{ pointerEvents: "none" }}>
                <line x1={padLeft} y1={ry} x2={padLeft + plotW} y2={ry} stroke={rColor} strokeWidth={1.5} strokeDasharray={ref.dashStyle === "dash" ? "5 4" : undefined} />
                {ref.label && (
                  <text x={padLeft + plotW - 4} y={ry - 5} textAnchor="end" fill={rColor} fontSize={10.5} fontWeight={550}>
                    {ref.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Area fills + Strokes */}
          {seriesList.map((s, si) => {
            const pathD = linePath(s.points, !!config.smoothLine);
            // A plain line has one series, while its legend lists buckets.
            const dimmed = isStacked && hoveredKey !== null && hoveredKey !== s.key;
            const areaD =
              config.fillArea && s.points.length >= 2
                ? `${pathD} L ${s.points[s.points.length - 1].x.toFixed(2)} ${zeroY.toFixed(2)} L ${s.points[0].x.toFixed(2)} ${zeroY.toFixed(2)} Z`
                : "";
            return (
              <g key={s.key} opacity={dimmed ? 0.25 : 1} style={{ transition: "opacity 140ms ease" }}>
                {areaD && <path d={areaD} fill={`url(#${gradPrefix}area${si})`} style={{ pointerEvents: "none" }} />}
                <path
                  d={pathD}
                  fill="none"
                  stroke={s.color}
                  strokeWidth={2}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  style={{ pointerEvents: "none" }}
                />
              </g>
            );
          })}

          {/* Crosshair */}
          {activeX !== null && (
            <line
              x1={activeX}
              y1={padTop}
              x2={activeX}
              y2={padTop + plotH}
              stroke="var(--quiet)"
              strokeWidth={1}
              strokeDasharray="3 3"
              opacity={0.7}
              style={{ pointerEvents: "none" }}
            />
          )}

          {/* Pointer tracking overlay for crosshair + click */}
          <rect
            x={padLeft}
            y={padTop}
            width={plotW}
            height={plotH}
            fill="transparent"
            style={{ cursor: "pointer" }}
            onMouseMove={handleLinePointer}
            onMouseLeave={() => {
              setCrosshairIdx(null);
              setTooltip(null);
            }}
            onClick={() => {
              if (!activeBucket) return;
              openDrilldown(
                activeBucket.label,
                activeBucket.rowIds,
                seriesList[0]?.color ?? "var(--primary)",
                formatMetric(activeBucket.total, yProp, config.yAggregation, false, false),
              );
            }}
          />

          {/* Interactive / Hover Dots + Optional Data Labels */}
          {seriesList.map((s) =>
            s.points.map((pt, bi) => {
              const isHover = crosshairIdx === bi;
              const alwaysDot = s.points.length <= 24;
              if (!isHover && !alwaysDot && !config.showDataLabels) return null;
              const valStr = formatMetric(pt.val, yProp, config.yAggregation, false, true);
              return (
                <g key={`${s.key}-${bi}`}>
                  {(isHover || alwaysDot) && (
                    <circle
                      cx={pt.x}
                      cy={pt.y}
                      r={isHover ? 4.5 : 3.5}
                      fill={s.color}
                      stroke="var(--background)"
                      strokeWidth={2}
                      tabIndex={0}
                      role="button"
                      aria-label={`${pt.bucket.label}${isStacked ? " · " + s.label : ""}: ${valStr}`}
                      style={{ cursor: "pointer" }}
                      onFocus={() => setCrosshairIdx(bi)}
                      onBlur={() => setCrosshairIdx(null)}
                      onClick={(e) => {
                        e.stopPropagation();
                        openDrilldown(
                          isStacked ? `${pt.bucket.label} · ${s.label}` : pt.bucket.label,
                          pt.rowIds,
                          s.color,
                          valStr,
                        );
                      }}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === " ") {
                          e.preventDefault();
                          openDrilldown(
                            isStacked ? `${pt.bucket.label} · ${s.label}` : pt.bucket.label,
                            pt.rowIds,
                            s.color,
                            valStr,
                          );
                        }
                      }}
                    />
                  )}
                  {config.showDataLabels && bi % labelStride === 0 && (
                    <text
                      x={pt.x}
                      y={pt.y - 9}
                      textAnchor="middle"
                      fill="var(--quiet)"
                      fontSize={10.5}
                      style={{ pointerEvents: "none", fontVariantNumeric: "tabular-nums" }}
                    >
                      {valStr}
                    </text>
                  )}
                </g>
              );
            }),
          )}

          {showXAxisTitle && xProp && (
            <text x={padLeft + plotW / 2} y={svgH - 8} textAnchor="middle" fill="var(--quiet)" fontSize={11.5} fontWeight={500}>
              {xProp.name}
            </text>
          )}
          {showYAxisTitle && (
            <text
              x={14}
              y={padTop + plotH / 2}
              textAnchor="middle"
              fill="var(--quiet)"
              fontSize={11.5}
              fontWeight={500}
              transform={`rotate(-90 14 ${padTop + plotH / 2})`}
            >
              {ySubtitle}
            </text>
          )}
        </svg>
      );
    }

    // ---- COLUMN (VERTICAL BAR) CHART ----
    const sideBySide = isStacked && config.groupStyle === "side_by_side";
    const seriesCount = isStacked ? data.seriesMeta.length : 1;
    const barW = Math.min(56, Math.max(6, bandW * 0.62));
    const maxBucketTotal = Math.max(...data.buckets.map((b) => Math.abs(b.total)), 1);

    return (
      <svg
        ref={svgRef}
        width={svgW}
        height={svgH}
        viewBox={`0 0 ${svgW} ${svgH}`}
        role="img"
        aria-label={`${note.title} ${dt("chartColumn")}`}
        style={{ display: "block", width: "100%", height: svgH }}
      >
        {/* Horizontal gridlines + Y ticks */}
        {scale.ticks.map((tick) => {
          const ty = yPos(tick);
          return (
            <g key={tick}>
              {showHGrid && <line x1={padLeft} y1={ty} x2={padLeft + plotW} y2={ty} stroke="var(--et-hairline)" strokeWidth={1} />}
              <text x={padLeft - 8} y={ty + 4} textAnchor="end" fill="var(--quiet)" fontSize={11} style={{ fontVariantNumeric: "tabular-nums" }}>
                {formatMetric(tick, yProp, config.yAggregation, percentMode, true)}
              </text>
            </g>
          );
        })}

        {/* Vertical gridlines */}
        {showVGrid &&
          data.buckets.map((b, bi) => {
            const cx = padLeft + (bi + 0.5) * bandW;
            return <line key={b.key} x1={cx} y1={padTop} x2={cx} y2={padTop + plotH} stroke="var(--et-hairline)" strokeWidth={1} />;
          })}

        {/* Baseline */}
        <line x1={padLeft} y1={zeroY} x2={padLeft + plotW} y2={zeroY} stroke="var(--et-tile-border)" strokeWidth={1} />

        {/* Bars */}
        {data.buckets.map((bucket, bi) => {
          const cx = padLeft + (bi + 0.5) * bandW;
          const xLabelEl =
            bi % labelStride === 0 ? (
              <text x={cx} y={padTop + plotH + 18} textAnchor="middle" fill="var(--quiet)" fontSize={11}>
                <title>{bucket.label}</title>
                {truncateText(bucket.label, maxLabelChars)}
              </text>
            ) : null;

          if (!isStacked) {
            const ratio = Math.abs(bucket.total) / maxBucketTotal;
            const color = resolveChartColor(colorTheme, bucket.color, bi, colorByValue, ratio);
            const vy = yPos(bucket.total);
            const ry = Math.min(zeroY, vy);
            const rh = Math.abs(vy - zeroY);
            const bx = cx - barW / 2;
            const valStr = formatMetric(bucket.total, yProp, config.yAggregation, false, false);
            const pctStr = data.grandTotal > 0 ? `${Math.round((bucket.total / data.grandTotal) * 1000) / 10}%` : "";
            const dimmed = hoveredKey !== null && hoveredKey !== bucket.key;
            return (
              <g key={bucket.key}>
                <path
                  d={roundedVBarPath(bx, ry, barW, Math.max(rh, bucket.total !== 0 ? 2 : 0), 2.5, bucket.total >= 0, bucket.total < 0)}
                  fill={color}
                  opacity={dimmed ? 0.3 : 1}
                  tabIndex={0}
                  role="button"
                  aria-label={`${bucket.label}: ${valStr}`}
                  style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                  onMouseEnter={(e) => {
                    setHoveredKey(bucket.key);
                    showTip(e, {
                      title: bucket.label,
                      items: [{ color, value: valStr, share: pctStr }],
                      rowCount: bucket.rowIds.length,
                    });
                  }}
                  onMouseMove={(e) =>
                    showTip(e, {
                      title: bucket.label,
                      items: [{ color, value: valStr, share: pctStr }],
                      rowCount: bucket.rowIds.length,
                    })
                  }
                  onMouseLeave={() => {
                    setHoveredKey(null);
                    setTooltip(null);
                  }}
                  onClick={() => openDrilldown(bucket.label, bucket.rowIds, color, valStr)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      openDrilldown(bucket.label, bucket.rowIds, color, valStr);
                    }
                  }}
                />
                {config.showDataLabels && bandW >= 24 && (
                  <text
                    x={cx}
                    y={bucket.total >= 0 ? ry - 6 : ry + rh + 13}
                    textAnchor="middle"
                    fill="var(--quiet)"
                    fontSize={11}
                    style={{ fontVariantNumeric: "tabular-nums" }}
                  >
                    {formatMetric(bucket.total, yProp, config.yAggregation, false, true)}
                  </text>
                )}
                {xLabelEl}
              </g>
            );
          }

          if (sideBySide) {
            const groupW = Math.min(bandW * 0.82, seriesCount * 42);
            const subW = Math.min(56, Math.max(4, (groupW - (seriesCount - 1) * 2) / seriesCount));
            const totalW = subW * seriesCount + (seriesCount - 1) * 2;
            const startX = cx - totalW / 2;
            return (
              <g key={bucket.key}>
                {bucket.series.map((seg, si) => {
                  const color = resolveChartColor(colorTheme, seg.color, si, false);
                  const vy = yPos(seg.value);
                  const ry = Math.min(zeroY, vy);
                  const rh = Math.abs(vy - zeroY);
                  const sx = startX + si * (subW + 2);
                  const valStr = formatMetric(seg.value, yProp, config.yAggregation, false, false);
                  const pctStr = `${Math.round(seg.percent * 10) / 10}%`;
                  const dimmed = hoveredKey !== null && hoveredKey !== seg.key;
                  return (
                    <g key={seg.key}>
                      <path
                        d={roundedVBarPath(sx, ry, subW, rh, 2.5, seg.value >= 0, seg.value < 0)}
                        fill={color}
                        opacity={dimmed ? 0.28 : 1}
                        tabIndex={0}
                        role="button"
                        aria-label={`${bucket.label} · ${seg.label}: ${valStr}`}
                        style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                        onMouseEnter={(e) => {
                          setHoveredKey(seg.key);
                          showTip(e, {
                            title: bucket.label,
                            items: [{ color, label: seg.label, value: valStr, share: pctStr }],
                            rowCount: seg.rowIds.length,
                          });
                        }}
                        onMouseMove={(e) =>
                          showTip(e, {
                            title: bucket.label,
                            items: [{ color, label: seg.label, value: valStr, share: pctStr }],
                            rowCount: seg.rowIds.length,
                          })
                        }
                        onMouseLeave={() => {
                          setHoveredKey(null);
                          setTooltip(null);
                        }}
                        onClick={() => openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr)}
                        onKeyDown={(e) => {
                          if (e.key === "Enter" || e.key === " ") {
                            e.preventDefault();
                            openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr);
                          }
                        }}
                      />
                      {config.showDataLabels && seg.value !== 0 && subW >= 18 && (
                        <text
                          x={sx + subW / 2}
                          y={seg.value >= 0 ? ry - 5 : ry + rh + 12}
                          textAnchor="middle"
                          fill="var(--quiet)"
                          fontSize={10}
                          style={{ fontVariantNumeric: "tabular-nums" }}
                        >
                          {formatMetric(seg.value, yProp, config.yAggregation, false, true)}
                        </text>
                      )}
                    </g>
                  );
                })}
                {xLabelEl}
              </g>
            );
          }

          // Stacked or 100% column
          let posAcc = 0;
          let negAcc = 0;
          const bx = cx - barW / 2;
          const segEntries = bucket.series
            .map((seg, si) => ({ seg, si, v: percentMode ? seg.percent : seg.value }))
            .filter((e) => e.v !== 0);
          const lastPosIdx = segEntries.findLastIndex((e) => e.v > 0);
          const lastNegIdx = segEntries.findLastIndex((e) => e.v < 0);

          return (
            <g key={bucket.key}>
              {segEntries.map(({ seg, si, v }, ei) => {
                const startVal = v >= 0 ? posAcc : negAcc;
                const endVal = startVal + v;
                if (v >= 0) posAcc = endVal;
                else negAcc = endVal;
                const y1 = yPos(startVal);
                const y2 = yPos(endVal);
                const ry = Math.min(y1, y2);
                const rh = Math.abs(y2 - y1);
                const color = resolveChartColor(colorTheme, seg.color, si, false);
                const valStr = formatMetric(percentMode ? seg.percent : seg.value, yProp, config.yAggregation, percentMode, false);
                const pctStr = `${Math.round(seg.percent * 10) / 10}%`;
                const dimmed = hoveredKey !== null && hoveredKey !== seg.key;
                return (
                  <path
                    key={seg.key}
                    d={roundedVBarPath(bx, ry, barW, rh, 2.5, ei === lastPosIdx, ei === lastNegIdx)}
                    fill={color}
                    opacity={dimmed ? 0.28 : 1}
                    tabIndex={0}
                    role="button"
                    aria-label={`${bucket.label} · ${seg.label}: ${valStr}`}
                    style={{ cursor: "pointer", transition: "opacity 140ms ease" }}
                    onMouseEnter={(e) => {
                      setHoveredKey(seg.key);
                      showTip(e, {
                        title: bucket.label,
                        items: [{ color, label: seg.label, value: valStr, share: percentMode ? undefined : pctStr }],
                        rowCount: seg.rowIds.length,
                      });
                    }}
                    onMouseMove={(e) =>
                      showTip(e, {
                        title: bucket.label,
                        items: [{ color, label: seg.label, value: valStr, share: percentMode ? undefined : pctStr }],
                        rowCount: seg.rowIds.length,
                      })
                    }
                    onMouseLeave={() => {
                      setHoveredKey(null);
                      setTooltip(null);
                    }}
                    onClick={() => openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        openDrilldown(`${bucket.label} · ${seg.label}`, seg.rowIds, color, valStr);
                      }
                    }}
                  />
                );
              })}
              {config.showDataLabels && bandW >= 24 && (
                <text
                  x={cx}
                  y={yPos(percentMode ? (posAcc > 0 ? 100 : 0) : posAcc) - 6}
                  textAnchor="middle"
                  fill="var(--quiet)"
                  fontSize={11}
                  style={{ fontVariantNumeric: "tabular-nums" }}
                >
                  {percentMode ? "100%" : formatMetric(bucket.total, yProp, config.yAggregation, false, true)}
                </text>
              )}
              {xLabelEl}
            </g>
          );
        })}

        {/* Horizontal Reference Lines */}
        {(config.referenceLines ?? []).map((ref, idx) => {
          const ry = yPos(ref.value);
          const rColor = ref.color ? kbColor(ref.color) : "var(--quiet)";
          return (
            <g key={idx} style={{ pointerEvents: "none" }}>
              <line
                x1={padLeft}
                y1={ry}
                x2={padLeft + plotW}
                y2={ry}
                stroke={rColor}
                strokeWidth={1.5}
                strokeDasharray={ref.dashStyle === "dash" ? "5 4" : undefined}
              />
              {ref.label && (
                <text x={padLeft + plotW - 4} y={ry - 5} textAnchor="end" fill={rColor} fontSize={10.5} fontWeight={550}>
                  {ref.label}
                </text>
              )}
            </g>
          );
        })}

        {showXAxisTitle && xProp && (
          <text x={padLeft + plotW / 2} y={svgH - 8} textAnchor="middle" fill="var(--quiet)" fontSize={11.5} fontWeight={500}>
            {xProp.name}
          </text>
        )}
        {showYAxisTitle && (
          <text
            x={14}
            y={padTop + plotH / 2}
            textAnchor="middle"
            fill="var(--quiet)"
            fontSize={11.5}
            fontWeight={500}
            transform={`rotate(-90 14 ${padTop + plotH / 2})`}
          >
            {ySubtitle}
          </text>
        )}
      </svg>
    );
  };

  const svgChart = useMemo(renderSvgChart, [
    config, data, stageWidth, hoveredKey, crosshairIdx, xProp, yProp, isStacked, percentMode, colorTheme, colorByValue,
    domainMin, domainMax, kpiText, ySubtitle, baseHeight, gradPrefix, note.title, readonly, create, locale,
  ]);

  const yAggOptions: SelectOption[] = Y_AGGREGATIONS.map((op) => ({ value: op, label: dt(op) }));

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

  const colorThemeOptions: SelectOption[] = [
    { value: "auto", label: dt("auto") },
    { value: "colorful", label: dt("colorful") },
    { value: "monochrome", label: dt("monochrome") },
    ...ORU_PALETTE.map((c) => ({ value: c, label: "● " + dt(c), style: { color: kbColor(c) } })),
  ];

  const sortOptions: SelectOption[] = [
    { value: "manual", label: dt("manual") },
    { value: "x_asc", label: dt("xAsc") },
    { value: "x_desc", label: dt("xDesc") },
    { value: "y_asc", label: dt("yAsc") },
    { value: "y_desc", label: dt("yDesc") },
  ];

  const gridOptions: SelectOption[] = [
    { value: "none", label: dt("none") },
    { value: "horizontal", label: dt("horizontal") },
    { value: "vertical", label: dt("vertical") },
    { value: "both", label: dt("both") },
  ];

  const axisLabelOptions: SelectOption[] = [
    { value: "none", label: dt("none") },
    { value: "x_axis", label: dt("xAxis") },
    { value: "y_axis", label: dt("yAxis") },
    { value: "both", label: dt("both") },
  ];

  const legendOptions: SelectOption[] = [
    { value: "off", label: dt("off") },
    { value: "bottom", label: dt("bottom") },
    { value: "side", label: dt("side") },
  ];

  const groupStyleOptions: SelectOption[] = [
    { value: "stacked", label: dt("stacked") },
    { value: "percent", label: dt("percentStacked") },
    { value: "side_by_side", label: dt("sideBySide") },
  ];

  const donutLabelOptions: SelectOption[] = [
    { value: "none", label: dt("none") },
    { value: "value", label: dt("value") },
    { value: "name", label: dt("name") },
    { value: "name_and_value", label: dt("nameAndValue") },
  ];

  const refColorOptions: SelectOption[] = [
    { value: "", label: dt("default") },
    ...ORU_PALETTE.map((c) => ({ value: c, label: "● " + dt(c), style: { color: kbColor(c) } })),
  ];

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

  const renderLegend = () => {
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
            {renderLegend()}
          </div>

          <ChartTooltip show={tipRef} stageWidth={stageWidth} />

          {/* Solid Drilldown Panel */}
          {drilldown && (
            <div
              role="region"
              aria-label={drilldown.title}
              style={{
                marginTop: 10,
                padding: 12,
                borderRadius: 12,
                background: "var(--card)",
                backdropFilter: "none",
                WebkitBackdropFilter: "none",
                border: "1px solid var(--et-tile-border)",
                boxShadow: "var(--et-glass-shadow)",
                display: "flex",
                flexDirection: "column",
                gap: 8,
              }}
            >
              <div className="db-line" style={{ gap: 8 }}>
                <span style={{ width: 10, height: 10, borderRadius: 3, background: drilldown.color, flexShrink: 0 }} />
                <strong style={{ fontSize: 13.5, fontWeight: 600 }}>{drilldown.title}</strong>
                {drilldown.subtitle && <span className="db-muted" style={{ fontSize: 12.5 }}>{drilldown.subtitle}</span>}
                <span className="db-muted" style={{ fontSize: 12, marginLeft: "auto", fontVariantNumeric: "tabular-nums" }}>
                  {drillRows.length} {dt("pages")}
                </span>
                <button type="button" title={dt("close")} aria-label={dt("close")} onClick={() => setDrilldown(null)}>
                  <X size={15} />
                </button>
              </div>
              <hr className="db-sep" />
              {drillRows.length === 0 ? (
                <div className="db-muted" style={{ fontSize: 12.5, padding: "6px 4px" }}>
                  {dt("noResults")}
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 240, overflowY: "auto" }}>
                  {drillRows.map((row) => {
                    const statusVal = statusProp ? row.props[statusProp.id] : undefined;
                    const statusOpt = statusProp?.options?.find((o) => o.id === statusVal);
                    return (
                      <button
                        key={row.id}
                        type="button"
                        className="db-action"
                        style={{ padding: "5px 8px", borderRadius: 8, alignItems: "center" }}
                        onClick={() => open(row.id, true)}
                      >
                        <RowIcon row={row} />
                        <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                          {label(row, title)}
                        </span>
                        {statusOpt && <Pill option={statusOpt} />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}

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
      {drawerOpen && (
        <aside
          className="db-chart-drawer"
          aria-label={dt("editChart")}
        >
            <div className="db-line" style={{ justifyContent: "space-between" }}>
              <strong style={{ fontSize: 13.5, fontWeight: 600 }}>{dt("editChart")}</strong>
              <button type="button" title={dt("close")} aria-label={dt("close")} onClick={() => setDrawerOpen(false)}>
                <X size={15} />
              </button>
            </div>

            {/* 5-tile Chart Type Selector */}
            <div style={{ display: "grid", gridTemplateColumns: "repeat(5, minmax(0, 1fr))", gap: 4 }}>
              {CHART_TYPES.map(({ type, key, Icon }) => {
                const active = config.type === type;
                return (
                  <button
                    key={type}
                    type="button"
                    disabled={readonly}
                    aria-pressed={active}
                    title={dt(key)}
                    style={{
                      flexDirection: "column",
                      gap: 3,
                      padding: "7px 2px",
                      fontSize: 10.5,
                      borderRadius: 8,
                      border: `1px solid ${active ? "var(--primary)" : "var(--et-tile-border)"}`,
                    }}
                    onClick={() => patchChart({ type })}
                  >
                    <Icon size={15} />
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", maxWidth: "100%", textTransform: "capitalize" }}>
                      {dt(key).replace(/^Chart\s+/i, "")}
                    </span>
                  </button>
                );
              })}
            </div>

            <hr className="db-sep" />

            {/* Data section */}
            <div className="db-label">{dt("data")}</div>

            {config.type !== "number" && (
              <label>
                <span>{dt("xAxis")}</span>
                <PropertyChoice
                  name={dt("xAxis")}
                  value={config.xPropertyId}
                  options={axisProps}
                  change={(xPropertyId) => patchChart({ xPropertyId, hiddenGroups: [] })}
                />
              </label>
            )}

            <label>
              <span>{dt("yAxis")}</span>
              <MenuSelect
                name={dt("yAxis")}
                value={config.yAggregation}
                options={yAggOptions}
                change={(next) => {
                  const yAggregation = next as Aggregation;
                  const needsProp = yAggregation !== "count_all" && yAggregation !== "none";
                  const nextYProp =
                    needsProp && !config.yPropertyId
                      ? (NUMERIC_AGGS.has(yAggregation) ? db.properties.find(isNumericCandidate) : axisProps[0])?.id
                      : config.yPropertyId;
                  patchChart({ yAggregation, ...(needsProp ? { yPropertyId: nextYProp } : { yPropertyId: undefined }) });
                }}
              />
            </label>

            {config.yAggregation !== "count_all" && config.yAggregation !== "none" && (
              <label>
                <span>{dt("property")}</span>
                <PropertyChoice
                  name={dt("property")}
                  value={config.yPropertyId}
                  options={yPropCandidates}
                  change={(yPropertyId) => patchChart({ yPropertyId })}
                />
              </label>
            )}

            {config.type !== "donut" && config.type !== "number" && (
              <label>
                <span>{dt("groupBy")}</span>
                <PropertyChoice
                  name={dt("groupBy")}
                  value={config.stackPropertyId}
                  options={axisProps.filter((p) => p.id !== config.xPropertyId)}
                  nullable
                  change={(stackPropertyId) => patchChart({ stackPropertyId: stackPropertyId || undefined })}
                />
              </label>
            )}

            {config.type !== "number" && (
              <>
                <label>
                  <span>{dt("sort")}</span>
                  <MenuSelect
                    name={dt("sort")}
                    value={config.sort ?? "manual"}
                    options={sortOptions}
                    change={(sort) => patchChart({ sort: sort as ChartConfig["sort"] })}
                  />
                </label>

                <label>
                  <input
                    type="checkbox"
                    disabled={readonly}
                    checked={!!config.hideEmptyGroups}
                    onChange={(e) => patchChart({ hideEmptyGroups: e.target.checked })}
                  />
                  <span>{dt("omitZeroValues")}</span>
                </label>

                {allBucketsForToggle.length > 0 && (
                  <details>
                    <summary style={{ fontSize: 12.5, padding: "2px 4px" }}>
                      {dt("visibleGroups")} ({allBucketsForToggle.length - hiddenSet.size}/{allBucketsForToggle.length})
                    </summary>
                    <div style={{ display: "flex", flexDirection: "column", gap: 2, maxHeight: 140, overflowY: "auto", paddingTop: 4 }}>
                      {allBucketsForToggle.map((b) => {
                        const isHidden = hiddenSet.has(b.key);
                        return (
                          <button
                            key={b.key}
                            type="button"
                            disabled={readonly}
                            className="db-action"
                            style={{ minHeight: 28, padding: "2px 6px", fontSize: 12.5, opacity: isHidden ? 0.55 : 1 }}
                            onClick={() => toggleBucketHidden(b.key)}
                          >
                            {isHidden ? <EyeOff size={13} /> : <Eye size={13} />}
                            <span style={{ flex: 1, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{b.label}</span>
                            <span className="db-muted" style={{ fontVariantNumeric: "tabular-nums" }}>{b.rowIds.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  </details>
                )}
              </>
            )}

            <hr className="db-sep" />
            <div className="db-label">{dt("style")}</div>

            {config.type !== "number" && (
              <>
                <label>
                  <span>{dt("color")}</span>
                  <MenuSelect
                    name={dt("color")}
                    value={colorTheme}
                    options={colorThemeOptions}
                    change={(colorTheme) => patchChart({ colorTheme })}
                  />
                </label>

                {!isStacked && (config.type === "column" || config.type === "bar") && (
                  <label>
                    <input
                      type="checkbox"
                      disabled={readonly}
                      checked={!!config.colorByValue}
                      onChange={(e) => patchChart({ colorByValue: e.target.checked })}
                    />
                    <span>{dt("colorByValue")}</span>
                  </label>
                )}

                <div className="db-line" style={{ justifyContent: "space-between" }}>
                  <span className="db-muted" style={{ fontSize: 13 }}>{dt("height")}</span>
                  <div className="db-line" style={{ gap: 2 }}>
                    {HEIGHT_OPTIONS.map((opt) => (
                      <button
                        key={opt.value}
                        type="button"
                        disabled={readonly}
                        aria-pressed={(config.height ?? "medium") === opt.value}
                        style={{ minWidth: 30, padding: "2px 6px", fontSize: 12 }}
                        onClick={() => patchChart({ height: opt.value })}
                      >
                        {opt.short}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            )}

            {(config.type === "column" || config.type === "bar" || config.type === "line") && (
              <>
                <label>
                  <span>{dt("gridLines")}</span>
                  <MenuSelect
                    name={dt("gridLines")}
                    value={config.gridLines ?? "horizontal"}
                    options={gridOptions}
                    change={(gridLines) => patchChart({ gridLines: gridLines as ChartConfig["gridLines"] })}
                  />
                </label>
                <label>
                  <span>{dt("axisLabels")}</span>
                  <MenuSelect
                    name={dt("axisLabels")}
                    value={config.axisLabels ?? "both"}
                    options={axisLabelOptions}
                    change={(axisLabels) => patchChart({ axisLabels: axisLabels as ChartConfig["axisLabels"] })}
                  />
                </label>
                <label>
                  <input
                    type="checkbox"
                    disabled={readonly}
                    checked={!!config.showDataLabels}
                    onChange={(e) => patchChart({ showDataLabels: e.target.checked })}
                  />
                  <span>{dt("showDataLabels")}</span>
                </label>
              </>
            )}

            {config.type !== "number" && (
              <label>
                <span>{dt("legend")}</span>
                <MenuSelect
                  name={dt("legend")}
                  value={effectiveLegend}
                  options={legendOptions}
                  change={(legendPosition) => patchChart({ legendPosition: legendPosition as ChartConfig["legendPosition"] })}
                />
              </label>
            )}

            {(config.type === "column" || config.type === "bar") && isStacked && (
              <label>
                <span>{dt("barStyle")}</span>
                <MenuSelect
                  name={dt("barStyle")}
                  value={config.groupStyle ?? "stacked"}
                  options={groupStyleOptions}
                  change={(groupStyle) => patchChart({ groupStyle: groupStyle as ChartConfig["groupStyle"] })}
                />
              </label>
            )}

            {config.type === "line" && (
              <>
                <label>
                  <input
                    type="checkbox"
                    disabled={readonly}
                    checked={!!config.smoothLine}
                    onChange={(e) => patchChart({ smoothLine: e.target.checked })}
                  />
                  <span>{dt("smoothLine")}</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    disabled={readonly}
                    checked={!!config.cumulative}
                    onChange={(e) => patchChart({ cumulative: e.target.checked })}
                  />
                  <span>{dt("cumulative")}</span>
                </label>
                <label>
                  <input
                    type="checkbox"
                    disabled={readonly}
                    checked={!!config.fillArea}
                    onChange={(e) => patchChart({ fillArea: e.target.checked })}
                  />
                  <span>{dt("fillArea")}</span>
                </label>
              </>
            )}

            {config.type === "donut" && (
              <>
                <label>
                  <input
                    type="checkbox"
                    disabled={readonly}
                    checked={config.showCenterValue !== false}
                    onChange={(e) => patchChart({ showCenterValue: e.target.checked })}
                  />
                  <span>{dt("showCenterValue")}</span>
                </label>
                <label>
                  <span>{dt("sliceLabels")}</span>
                  <MenuSelect
                    name={dt("sliceLabels")}
                    value={config.donutLabels ?? "none"}
                    options={donutLabelOptions}
                    change={(donutLabels) => patchChart({ donutLabels: donutLabels as ChartConfig["donutLabels"] })}
                  />
                </label>
              </>
            )}

            <label>
              <span>{dt("caption")}</span>
              <input
                type="text"
                disabled={readonly}
                placeholder={dt("caption")}
                value={config.caption ?? ""}
                onChange={(e) => patchChart({ caption: e.target.value })}
              />
            </label>

            {(config.type === "column" || config.type === "bar" || config.type === "line") && (
              <>
                <div className="db-line" style={{ gap: 6 }}>
                  <NumberInput
                    disabled={readonly}
                    aria-label={dt("yMin")}
                    placeholder={dt("min")}
                    value={config.yMin}
                    style={{ flex: 1 }}
                    commit={(yMin) => patchChart({ yMin })}
                  />
                  <NumberInput
                    disabled={readonly}
                    aria-label={dt("yMax")}
                    placeholder={dt("max")}
                    value={config.yMax}
                    style={{ flex: 1 }}
                    commit={(yMax) => patchChart({ yMax })}
                  />
                </div>

                {/* Reference Lines Editor */}
                <hr className="db-sep" />
                <div className="db-line" style={{ justifyContent: "space-between" }}>
                  <span className="db-label">{dt("referenceLines")}</span>
                  {!readonly && (
                    <button
                      type="button"
                      className="db-chart-flatten-btn"
                      style={{ fontSize: 12 }}
                      onClick={() =>
                        patchChart({
                          referenceLines: [
                            ...(config.referenceLines ?? []),
                            { value: refDefaultValue, label: dt("target"), dashStyle: "dash", color: "teal" },
                          ],
                        })
                      }
                    >
                      <Plus size={13} />
                      {dt("add")}
                    </button>
                  )}
                </div>

                {(config.referenceLines ?? []).map((ref, idx) => {
                  const updateRef = (patch: Partial<ChartReferenceLine>) => {
                    const next = (config.referenceLines ?? []).map((item, i) => (i === idx ? { ...item, ...patch } : item));
                    patchChart({ referenceLines: next });
                  };
                  return (
                    <div
                      key={idx}
                      style={{
                        display: "flex",
                        flexDirection: "column",
                        gap: 6,
                        padding: 8,
                        borderRadius: 8,
                        border: "1px solid var(--et-hairline)",
                        background: "var(--et-tile-bg)",
                      }}
                    >
                      <div className="db-line" style={{ gap: 4 }}>
                        <NumberInput
                          disabled={readonly}
                          aria-label={dt("value")}
                          value={ref.value}
                          style={{ width: 76 }}
                          commit={(value) => value !== undefined && updateRef({ value })}
                        />
                        <input
                          type="text"
                          disabled={readonly}
                          aria-label={dt("label")}
                          placeholder={dt("label")}
                          value={ref.label ?? ""}
                          className="db-grow"
                          onChange={(e) => updateRef({ label: e.target.value })}
                        />
                        {!readonly && (
                          <button
                            type="button"
                            title={dt("remove")}
                            aria-label={dt("remove")}
                            onClick={() =>
                              patchChart({
                                referenceLines: (config.referenceLines ?? []).filter((_, i) => i !== idx),
                              })
                            }
                          >
                            <Trash2 size={13} />
                          </button>
                        )}
                      </div>
                      <div className="db-line" style={{ gap: 6 }}>
                        <MenuSelect
                          name={dt("color")}
                          value={ref.color ?? ""}
                          options={refColorOptions}
                          style={{ flex: 1 }}
                          change={(color) => updateRef({ color: color || undefined })}
                        />
                        <button
                          type="button"
                          disabled={readonly}
                          aria-pressed={ref.dashStyle !== "dash"}
                          style={{ minHeight: 28, fontSize: 11.5 }}
                          onClick={() => updateRef({ dashStyle: ref.dashStyle === "dash" ? "solid" : "dash" })}
                        >
                          {ref.dashStyle === "dash" ? dt("dashed") : dt("solid")}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </>
            )}
        </aside>
      )}
    </div>
  );
}
