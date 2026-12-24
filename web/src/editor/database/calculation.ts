import type { Aggregation, DatabaseProperty } from "../../../../src/core/database.ts";
import { formatValue } from "../../../../src/core/database-query.ts";

export function calculation(p: DatabaseProperty, values: Record<string, unknown>, op?: string) {
  const v = values[p.id];
  if (v == null) return "";
  if (typeof v === "object" && "todo" in v) {
    return formatValue({ ...p, aggregation: op as Aggregation | undefined }, v);
  }
  const isPercent = Boolean(op?.startsWith("percent") || (p.format === "percent" && !op?.includes("count")));
  const displayValue =
    typeof v === "number" && Number.isFinite(v)
      ? isPercent
        ? Math.round(v * 10) / 10
        : Math.round(v * 100) / 100
      : v;
  return formatValue(
    op?.startsWith("percent") ? { ...p, format: "percent" } : op?.includes("count") ? { ...p, format: "number" } : p,
    displayValue
  );
}
