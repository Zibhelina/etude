// Pure, zero-DOM chart aggregation engine shared by ChartView, CLI, and API.
import {
  rowTitle,
  type ChartConfig, type DatabaseDoc, type DatabaseGrouping, type DatabaseProperty, type DatabaseRow,
} from "./database.ts";
import {
  aggregate, dateGroupKey, formatValue,
  type DatabaseResult, type ResolvedVerification, type StatusGroupBreakdown,
} from "./database-query.ts";

export interface ChartSeriesSegment {
  key: string;
  label: string;
  color?: string;
  value: number;
  percent: number;
  rowIds: string[];
}

export interface ChartBucket {
  key: string;
  label: string;
  color?: string;
  total: number;
  rowIds: string[];
  series: ChartSeriesSegment[];
}

export interface ChartSeriesMeta {
  key: string;
  label: string;
  color?: string;
}

export interface ChartData {
  type: ChartConfig["type"];
  buckets: ChartBucket[];
  seriesMeta: ChartSeriesMeta[];
  grandTotal: number;
  kpiValue: number | string | null;
  minValue: number;
  maxValue: number;
  truncated?: boolean;
}

export interface ChartComputeOptions {
  xInterval?: DatabaseGrouping["interval"];
  xBucket?: number;
  today?: string;
  locale?: string;
}

const MAX_BUCKETS = 200;
const MAX_SERIES = 50;
const CHART_PALETTE = ["blue", "teal", "green", "gold", "orange", "red", "pink", "purple", "brown", "grey"] as const;
const STATUS_ORDER = ["todo", "in_progress", "complete"];
const VERIFICATION_ORDER = ["verified", "expired", "unverified"] as const;
const VERIFICATION_META: Record<(typeof VERIFICATION_ORDER)[number], { label: string; color: string }> = {
  verified: { label: "Verified", color: "green" },
  expired: { label: "Expired", color: "orange" },
  unverified: { label: "Unverified", color: "grey" },
};
const RELATIVE_ORDER = ["Older", "Past week", "Yesterday", "Today", "Tomorrow", "Next week", "Later"];
const DAY_MS = 86_400_000;
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });

const cleanNum = (n: number) => Number(n.toPrecision(12));

function isDateProp(p: DatabaseProperty): boolean {
  return p.type === "date" || p.type === "created_time" || p.type === "last_edited_time";
}

function isPersonProp(p: DatabaseProperty): boolean {
  return p.type === "person" || p.type === "created_by" || p.type === "last_edited_by";
}

function isStatusBreakdown(v: unknown): v is StatusGroupBreakdown {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    && typeof (v as StatusGroupBreakdown).todo === "number"
    && typeof (v as StatusGroupBreakdown).in_progress === "number"
    && typeof (v as StatusGroupBreakdown).complete === "number";
}

function isResolvedVerification(v: unknown): v is ResolvedVerification {
  return typeof v === "object" && v !== null && !Array.isArray(v) && "status" in v
    && ((v as ResolvedVerification).status === "verified" || (v as ResolvedVerification).status === "expired" || (v as ResolvedVerification).status === "unverified");
}

function isDateCell(v: unknown): v is { start: string; end?: string } {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !("state" in v) && "start" in v && typeof (v as { start: unknown }).start === "string";
}

function isEmptyValue(v: unknown): boolean {
  return v == null || v === "" || (Array.isArray(v) && v.length === 0);
}

function orderedOptions(p: DatabaseProperty) {
  const options = p.options ?? [];
  return p.type === "status"
    ? options.toSorted((a, b) => STATUS_ORDER.indexOf(a.group ?? "todo") - STATUS_ORDER.indexOf(b.group ?? "todo"))
    : options;
}

function niceBucketStep(rawStep: number): number {
  if (!Number.isFinite(rawStep) || rawStep <= 0) return 1;
  const pow = 10 ** Math.floor(Math.log10(rawStep));
  const scaled = rawStep / pow;
  const nice = scaled <= 1 ? 1 : scaled <= 2 ? 2 : scaled <= 5 ? 5 : 10;
  return cleanNum(nice * pow);
}

function inferDateInterval(rows: readonly DatabaseRow[], values: DatabaseResult["values"], propId: string): DatabaseGrouping["interval"] {
  let minDay = Infinity, maxDay = -Infinity;
  for (const row of rows) {
    const val = values[row.id]?.[propId];
    const iso = isDateCell(val) ? val.start : typeof val === "string" ? val : "";
    if (!/^\d{4}-\d\d-\d\d/.test(iso)) continue;
    const ms = Date.parse(iso.slice(0, 10) + "T00:00:00Z");
    if (!Number.isFinite(ms)) continue;
    const day = ms / DAY_MS;
    if (day < minDay) minDay = day;
    if (day > maxDay) maxDay = day;
  }
  if (!Number.isFinite(minDay)) return "day";
  const span = maxDay - minDay;
  if (span <= 60) return "day";
  if (span <= 730) return "month";
  return "year";
}

function inferNumberBucket(rows: readonly DatabaseRow[], values: DatabaseResult["values"], propId: string): number | undefined {
  const distinct = new Set<number>();
  let min = Infinity, max = -Infinity;
  for (const row of rows) {
    const val = values[row.id]?.[propId];
    if (typeof val !== "number" || !Number.isFinite(val)) continue;
    distinct.add(val);
    if (val < min) min = val;
    if (val > max) max = val;
  }
  if (distinct.size <= 20 || min === max) return undefined;
  return niceBucketStep((max - min) / 10);
}

interface PartitionBucket {
  key: string;
  label: string;
  color?: string;
  rows: DatabaseRow[];
  sortNum?: number;
}

function partitionRows(
  db: DatabaseDoc,
  rows: readonly DatabaseRow[],
  values: DatabaseResult["values"],
  prop: DatabaseProperty,
  databases: Record<string, DatabaseDoc> | undefined,
  opts: { seedEmpty: boolean; interval?: DatabaseGrouping["interval"]; bucket?: number; today: string; locale?: string },
): { buckets: PartitionBucket[]; dateInterval?: DatabaseGrouping["interval"] } {
  const map = new Map<string, PartitionBucket>();
  const people = new Map((db.people ?? []).map(person => [person.id, person]));
  const targetDb = prop.type === "relation"
    ? (!prop.databaseId || prop.databaseId === "self" ? db : databases && Object.hasOwn(databases, prop.databaseId) ? databases[prop.databaseId] : undefined)
    : undefined;
  const targetRows = targetDb ? new Map(targetDb.rows.map(r => [r.id, r])) : undefined;

  const ensure = (key: string, label: string, color?: string, sortNum?: number): PartitionBucket => {
    let entry = map.get(key);
    if (!entry) {
      entry = { key, label, color, rows: [], sortNum };
      map.set(key, entry);
    }
    return entry;
  };

  if (opts.seedEmpty) {
    if (prop.type === "checkbox") {
      ensure("false", "Unchecked", "grey");
      ensure("true", "Checked", "green");
    } else if (prop.type === "verification") {
      for (const st of VERIFICATION_ORDER) ensure(st, VERIFICATION_META[st].label, VERIFICATION_META[st].color);
    } else if (prop.options) {
      for (const option of orderedOptions(prop)) ensure(option.id, option.name, option.color);
    } else if (isPersonProp(prop)) {
      for (const person of db.people ?? []) ensure(person.id, person.name, person.color);
    } else if (prop.type === "relation" && targetDb) {
      for (const relRow of targetDb.rows) {
        if (!relRow.archived) ensure(relRow.id, rowTitle(targetDb, relRow) || "Untitled");
      }
    }
  }

  const dateInterval = isDateProp(prop)
    ? (opts.interval ?? inferDateInterval(rows, values, prop.id))
    : undefined;
  const numBucket = prop.type === "number"
    ? (opts.bucket ?? inferNumberBucket(rows, values, prop.id))
    : undefined;
  const optionById = new Map((prop.options ?? []).map(o => [o.id, o]));

  for (const row of rows) {
    const val = values[row.id]?.[prop.id];
    const raw = row.props[prop.id];
    if (prop.type === "verification") {
      const st = isResolvedVerification(val) ? val.status : "unverified";
      ensure(st, VERIFICATION_META[st].label, VERIFICATION_META[st].color).rows.push(row);
    } else if (isEmptyValue(val)) {
      ensure("", "No " + prop.name, "grey").rows.push(row);
    } else if (prop.type === "checkbox") {
      const key = val === true ? "true" : "false";
      ensure(key, key === "true" ? "Checked" : "Unchecked", key === "true" ? "green" : "grey").rows.push(row);
    } else if (isDateProp(prop)) {
      const iso = isDateCell(val) ? val.start : String(val);
      const key = dateGroupKey(iso.slice(0, 10), dateInterval, opts.today);
      ensure(key, key).rows.push(row);
    } else if (prop.type === "number" && typeof val === "number") {
      if (numBucket) {
        const lower = cleanNum(Math.floor(val / numBucket + 1e-12) * numBucket);
        const upper = cleanNum(lower + numBucket);
        ensure(String(lower), `${formatValue(prop, lower, opts.locale)} – ${formatValue(prop, upper, opts.locale)}`, undefined, lower).rows.push(row);
      } else {
        ensure(String(val), formatValue(prop, val, opts.locale), undefined, val).rows.push(row);
      }
    } else if (prop.type === "select" || prop.type === "status") {
      const id = String(raw ?? val);
      const opt = optionById.get(id);
      ensure(id, opt?.name ?? formatValue(prop, val, opts.locale), opt?.color).rows.push(row);
    } else if (prop.type === "multi_select") {
      const ids = Array.isArray(raw) ? raw : [];
      if (!ids.length) ensure("", "No " + prop.name, "grey").rows.push(row);
      else {
        for (const id of ids) {
          const opt = optionById.get(id);
          ensure(id, opt?.name ?? id, opt?.color).rows.push(row);
        }
      }
    } else if (prop.type === "person") {
      const ids = Array.isArray(raw) ? raw : [];
      if (!ids.length) ensure("", "No " + prop.name, "grey").rows.push(row);
      else {
        for (const id of ids) {
          const person = people.get(id);
          ensure(id, person?.name ?? id, person?.color).rows.push(row);
        }
      }
    } else if (prop.type === "created_by" || prop.type === "last_edited_by") {
      const actorId = prop.type === "created_by" ? row.createdBy : row.updatedBy;
      if (!actorId) ensure("", "No " + prop.name, "grey").rows.push(row);
      else {
        const person = people.get(actorId);
        ensure(actorId, person?.name ?? actorId, person?.color).rows.push(row);
      }
    } else if (prop.type === "relation") {
      const ids = Array.isArray(raw) ? raw : [];
      if (!ids.length) ensure("", "No " + prop.name, "grey").rows.push(row);
      else {
        for (const id of ids) {
          const linked = targetRows?.get(id);
          const label = targetDb && linked ? rowTitle(targetDb, linked) || "Untitled" : id;
          ensure(id, label).rows.push(row);
        }
      }
    } else {
      const label = formatValue(prop, val, opts.locale);
      ensure(label, label).rows.push(row);
    }
  }

  return { buckets: [...map.values()], dateInterval };
}

function numericMetric(
  rows: readonly DatabaseRow[],
  values: DatabaseResult["values"],
  config: ChartConfig,
  yProp: DatabaseProperty | undefined,
): number {
  if (config.yAggregation === "none") return 0;
  if (config.yAggregation === "count_all" || !yProp) return rows.length;
  const vals = rows.map(r => values[r.id]?.[yProp.id]);
  const raw = aggregate(vals, config.yAggregation, yProp);
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (Array.isArray(raw)) return raw.length;
  if (isStatusBreakdown(raw)) return raw.complete;
  return 0;
}

function compareBucketsByX(
  a: PartitionBucket,
  b: PartitionBucket,
  prop: DatabaseProperty,
  dateInterval: DatabaseGrouping["interval"] | undefined,
): number {
  if (!a.key || !b.key) return a.key ? -1 : b.key ? 1 : 0;
  if (prop.type === "number") return (a.sortNum ?? Number(a.key)) - (b.sortNum ?? Number(b.key));
  if (prop.type === "verification") {
    return VERIFICATION_ORDER.indexOf(a.key as (typeof VERIFICATION_ORDER)[number])
      - VERIFICATION_ORDER.indexOf(b.key as (typeof VERIFICATION_ORDER)[number]);
  }
  if (isDateProp(prop) && dateInterval === "relative") {
    return RELATIVE_ORDER.indexOf(a.key) - RELATIVE_ORDER.indexOf(b.key);
  }
  if (isDateProp(prop)) return a.key < b.key ? -1 : a.key > b.key ? 1 : 0;
  return collator.compare(a.label, b.label);
}

export function computeChartData(
  db: DatabaseDoc,
  queryResult: DatabaseResult,
  config: ChartConfig,
  databases?: Record<string, DatabaseDoc>,
  options: ChartComputeOptions = {},
): ChartData {
  const yProp = config.yPropertyId ? db.properties.find(p => p.id === config.yPropertyId) : undefined;
  const rows = queryResult.rows;
  const values = queryResult.values;

  if (config.type === "number") {
    let kpiValue: number | string | null;
    let grandTotal = 0;
    if (config.yAggregation === "count_all" || !yProp) {
      kpiValue = rows.length;
      grandTotal = rows.length;
    } else if (config.yAggregation === "none") {
      kpiValue = null;
    } else {
      const raw = aggregate(rows.map(r => values[r.id]?.[yProp.id]), config.yAggregation, yProp);
      if (typeof raw === "number" && Number.isFinite(raw)) {
        kpiValue = raw;
        grandTotal = raw;
      } else if (raw == null) {
        kpiValue = null;
      } else if (typeof raw === "string") {
        kpiValue = raw;
      } else {
        kpiValue = formatValue(yProp, raw, options.locale);
      }
    }
    const minValue = config.yMin ?? Math.min(0, grandTotal);
    const maxValue = config.yMax ?? Math.max(0, grandTotal);
    return { type: "number", buckets: [], seriesMeta: [], grandTotal, kpiValue, minValue, maxValue };
  }

  const xProp = (config.xPropertyId ? db.properties.find(p => p.id === config.xPropertyId) : undefined)
    ?? db.properties.find(p => p.type === "status" || p.type === "select" || p.type === "date")
    ?? db.properties[0];

  if (!xProp || xProp.type === "button") {
    return {
      type: config.type,
      buckets: [],
      seriesMeta: [],
      grandTotal: 0,
      kpiValue: null,
      minValue: config.yMin ?? 0,
      maxValue: config.yMax ?? 0,
    };
  }

  const today = options.today ?? new Date().toISOString().slice(0, 10);
  const hiddenSet = new Set(config.hiddenGroups ?? []);
  const { buckets: rawBuckets, dateInterval } = partitionRows(db, rows, values, xProp, databases, {
    seedEmpty: !config.hideEmptyGroups,
    interval: options.xInterval,
    bucket: options.xBucket,
    today,
    locale: options.locale,
  });

  let filtered = rawBuckets.filter(b => !hiddenSet.has(b.key) && (!config.hideEmptyGroups || b.rows.length > 0));
  const totalsByBucket = new Map(filtered.map(b => [b, numericMetric(b.rows, values, config, yProp)]));

  const sortMode = config.sort ?? "manual";
  if (sortMode === "x_asc" || sortMode === "x_desc") {
    const dir = sortMode === "x_desc" ? -1 : 1;
    filtered.sort((a, b) => {
      if (!a.key || !b.key) return a.key ? -1 : b.key ? 1 : 0;
      return compareBucketsByX(a, b, xProp, dateInterval) * dir;
    });
  } else if (sortMode === "y_asc" || sortMode === "y_desc") {
    const dir = sortMode === "y_desc" ? -1 : 1;
    filtered.sort((a, b) => {
      const diff = (totalsByBucket.get(a)! - totalsByBucket.get(b)!) * dir;
      return diff || collator.compare(a.label, b.label);
    });
  } else if (isDateProp(xProp) || xProp.type === "number") {
    // Natural chronological/numeric ordering for continuous axes when sort is manual/default.
    filtered.sort((a, b) => compareBucketsByX(a, b, xProp, dateInterval));
  }

  let truncated = false;
  if (filtered.length > MAX_BUCKETS) {
    filtered = filtered.slice(0, MAX_BUCKETS);
    truncated = true;
  }

  const stackProp = config.stackPropertyId && config.type !== "donut"
    ? db.properties.find(p => p.id === config.stackPropertyId && p.type !== "button")
    : undefined;

  const seriesMetaMap = new Map<string, ChartSeriesMeta>();
  const bucketSeriesPartitions = new Map<PartitionBucket, Map<string, PartitionBucket>>();

  if (stackProp) {
    // Seed series order from the stack property across all rows so legend/color order is stable.
    const globalSeries = partitionRows(db, rows, values, stackProp, databases, {
      seedEmpty: false,
      today,
      locale: options.locale,
    }).buckets;
    let colorIdx = 0;
    for (const s of globalSeries) {
      if (seriesMetaMap.size >= MAX_SERIES) {
        truncated = true;
        break;
      }
      seriesMetaMap.set(s.key, {
        key: s.key,
        label: s.label,
        color: s.color ?? CHART_PALETTE[colorIdx++ % CHART_PALETTE.length],
      });
    }
    for (const bucket of filtered) {
      const sub = partitionRows(db, bucket.rows, values, stackProp, databases, {
        seedEmpty: false,
        today,
        locale: options.locale,
      }).buckets;
      const byKey = new Map<string, PartitionBucket>();
      for (const s of sub) {
        if (!seriesMetaMap.has(s.key)) {
          if (seriesMetaMap.size >= MAX_SERIES) {
            truncated = true;
            continue;
          }
          seriesMetaMap.set(s.key, {
            key: s.key,
            label: s.label,
            color: s.color ?? CHART_PALETTE[colorIdx++ % CHART_PALETTE.length],
          });
        }
        byKey.set(s.key, s);
      }
      bucketSeriesPartitions.set(bucket, byKey);
    }
  }

  const seriesMeta: ChartSeriesMeta[] = [...seriesMetaMap.values()];
  const buckets: ChartBucket[] = filtered.map((bucket, idx) => {
    const color = bucket.color ?? CHART_PALETTE[idx % CHART_PALETTE.length];
    const rowIds = bucket.rows.map(r => r.id);
    const total = totalsByBucket.get(bucket)!;

    if (stackProp) {
      const byKey = bucketSeriesPartitions.get(bucket)!;
      const segments: ChartSeriesSegment[] = seriesMeta.map(meta => {
        const sub = byKey.get(meta.key);
        const segRows = sub?.rows ?? [];
        const val = segRows.length ? numericMetric(segRows, values, config, yProp) : 0;
        return {
          key: meta.key,
          label: meta.label,
          color: meta.color,
          value: val,
          percent: 0,
          rowIds: segRows.map(r => r.id),
        };
      });
      const segSum = segments.reduce((acc, seg) => acc + seg.value, 0);
      for (const seg of segments) {
        seg.percent = segSum > 0 ? (seg.value / segSum) * 100 : 0;
      }
      return { key: bucket.key, label: bucket.label, color, total, rowIds, series: segments };
    }

    return {
      key: bucket.key,
      label: bucket.label,
      color,
      total,
      rowIds,
      series: [{ key: bucket.key, label: bucket.label, color, value: total, percent: 0, rowIds }],
    };
  });

  if (config.cumulative) {
    let runningTotal = 0;
    const runningSeries = new Map<string, number>();
    for (const bucket of buckets) {
      runningTotal += bucket.total;
      bucket.total = runningTotal;
      if (stackProp) {
        let segSum = 0;
        for (const seg of bucket.series) {
          const next = (runningSeries.get(seg.key) ?? 0) + seg.value;
          runningSeries.set(seg.key, next);
          seg.value = next;
          segSum += next;
        }
        for (const seg of bucket.series) {
          seg.percent = segSum > 0 ? (seg.value / segSum) * 100 : 0;
        }
      } else if (bucket.series[0]) {
        bucket.series[0].value = runningTotal;
      }
    }
  }

  const grandTotal = config.cumulative
    ? (buckets.at(-1)?.total ?? 0)
    : buckets.reduce((sum, b) => sum + b.total, 0);

  if (!stackProp) {
    for (const bucket of buckets) {
      if (bucket.series[0]) {
        bucket.series[0].percent = grandTotal > 0 ? (bucket.total / grandTotal) * 100 : 0;
      }
    }
  }

  let minVal = 0;
  let maxVal = 0;
  if (stackProp && config.groupStyle === "percent") {
    minVal = 0;
    maxVal = buckets.some(b => b.series.some(s => s.value > 0)) ? 100 : 0;
  } else if (stackProp && config.groupStyle === "side_by_side") {
    for (const b of buckets) {
      for (const s of b.series) {
        if (s.value < minVal) minVal = s.value;
        if (s.value > maxVal) maxVal = s.value;
      }
    }
  } else if (stackProp) {
    for (const b of buckets) {
      const posSum = b.series.reduce((sum, s) => sum + Math.max(0, s.value), 0);
      const negSum = b.series.reduce((sum, s) => sum + Math.min(0, s.value), 0);
      if (negSum < minVal) minVal = negSum;
      if (posSum > maxVal) maxVal = posSum;
    }
  } else {
    for (const b of buckets) {
      if (b.total < minVal) minVal = b.total;
      if (b.total > maxVal) maxVal = b.total;
    }
  }

  const minValue = config.yMin ?? minVal;
  const maxValue = config.yMax ?? maxVal;

  return {
    type: config.type,
    buckets,
    seriesMeta,
    grandTotal,
    kpiValue: null,
    minValue,
    maxValue,
    ...(truncated ? { truncated: true } : {}),
  };
}
