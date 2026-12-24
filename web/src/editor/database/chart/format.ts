import { currentLocale, intlLocale } from "@/lib/i18n";
import { BarChart3, BarChartHorizontal, Hash, PieChart, TrendingUp } from "lucide-react";
import type { Aggregation, ChartConfig, DatabaseProperty } from "../../../../../src/core/database.ts";
import { formatValue } from "../../../../../src/core/database-query.ts";
import { colors } from "../shared";

export const CHART_TYPES: readonly { type: ChartConfig["type"]; key: string; Icon: typeof BarChart3 }[] = [
  { type: "column", key: "chartColumn", Icon: BarChart3 },
  { type: "bar", key: "chartBar", Icon: BarChartHorizontal },
  { type: "line", key: "chartLine", Icon: TrendingUp },
  { type: "donut", key: "chartDonut", Icon: PieChart },
  { type: "number", key: "chartNumber", Icon: Hash },
];

export const ORU_PALETTE = ["teal", "blue", "gold", "orange", "purple", "green", "pink", "red", "grey", "brown"] as const;

export const HEIGHT_PX: Record<NonNullable<ChartConfig["height"]>, number> = {
  small: 240,
  medium: 340,
  large: 440,
  extra_large: 560,
};

export const HEIGHT_OPTIONS: readonly { value: NonNullable<ChartConfig["height"]>; short: string }[] = [
  { value: "small", short: "S" },
  { value: "medium", short: "M" },
  { value: "large", short: "L" },
  { value: "extra_large", short: "XL" },
];

export const Y_AGGREGATIONS: readonly Aggregation[] = [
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

export const NUMERIC_AGGS = new Set<Aggregation>(["sum", "average", "median", "min", "max", "range"]);

export const COUNT_INT_AGGS = new Set<Aggregation>([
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

export function kbColor(name: string): string {
  if (/^#[\da-f]{3,8}$/i.test(name)) return name;
  if (name === "brown") return "var(--kb-brown, #9a7457)";
  return colors.includes(name as (typeof colors)[number]) ? `var(--kb-${name})` : "var(--primary)";
}

export function resolveChartColor(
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

export function isEligibleAxisProp(p: DatabaseProperty): boolean {
  return p.type !== "button" && p.type !== "files";
}

export function isNumericCandidate(p: DatabaseProperty): boolean {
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

export function formatMetric(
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
