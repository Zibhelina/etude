// Shared by Notebook, CSV, charts, the browser worker and the server. One evaluation per
// reachable row/property per query, including cells reached through other notes.
import {
  CURRENCIES, checkDatabaseView, isDatabaseDate, rowTitle, subitemDescendants, uniqueLabel, verificationStatus,
  type Aggregation, type DatabaseDate, type DatabaseDoc, type DatabaseFilter, type DatabaseGrouping,
  type DatabasePerson, type DatabaseProperty, type DatabaseRow, type DatabaseVerification, type DatabaseView,
  type VerificationStatus,
} from "./database.ts";
import {
  evaluateFormula, isFormulaRichText, parseFormula, richPlainText,
  type FormulaError, type FormulaRowRef,
  regexBudget,
} from "./database-formula.ts";
import { EtudeError } from "./errors.ts";

export interface DatabaseQuery {
  view?: DatabaseView;
  viewId?: string;
  /** Ignore the current view, e.g. when exporting the whole database. */
  all?: boolean;
  archived?: boolean;
  search?: string;
  filter?: DatabaseFilter;
  sorts?: DatabaseView["sorts"];
  group?: DatabaseGrouping;
  subgroup?: DatabaseGrouping;
  calculations?: DatabaseView["calculations"];
  databases?: Record<string, DatabaseDoc>;
  now?: string;
  actor?: string;
  locale?: string;
}

type Cells = Record<string, unknown>;

export interface ResolvedVerification {
  state: "verified" | "unverified";
  status: VerificationStatus;
  verifiedBy?: string;
  verifiedById?: string;
  start?: string;
  end?: string | null;
}

export interface StatusGroupBreakdown {
  todo: number;
  in_progress: number;
  complete: number;
}

export interface DatabaseGroup {
  key: string;
  label: string;
  rows: DatabaseRow[];
  count: number;
  calculations: Cells;
  groups: DatabaseGroup[];
  collapsed: boolean;
  hidden: boolean;
}

export interface DatabaseResult {
  rows: DatabaseRow[];
  values: Record<string, Cells>;
  errors: Record<string, Record<string, FormulaError>>;
  groups: DatabaseGroup[];
  calculations: Cells;
  rowColors?: Record<string, string>;
  cellColors?: Record<string, Record<string, string>>;
}

const CURRENCY_SET = new Set<string>(CURRENCIES);
const VERIFICATION_LABELS: Record<VerificationStatus, string> = {
  verified: "Verified",
  expired: "Expired",
  unverified: "Unverified",
};
const VERIFICATION_RANK: Record<VerificationStatus, number> = {
  verified: 0,
  expired: 1,
  unverified: 2,
};
const STATUS_GROUP_LABELS: Record<"todo" | "in_progress" | "complete", string> = {
  todo: "To-do",
  in_progress: "In progress",
  complete: "Complete",
};

const empty = (v: unknown): boolean => {
  if (v == null || v === "") return true;
  if (Array.isArray(v)) return !v.length;
  if (isFormulaRichText(v)) return richPlainText(v) === "";
  return false;
};

function isRange(v: unknown): v is DatabaseDate {
  return typeof v === "object" && v !== null && !Array.isArray(v) && !("state" in v) && !("__rich" in v)
    && "start" in v && typeof (v as DatabaseDate).start === "string";
}

function isVerificationValue(v: unknown): v is ResolvedVerification | DatabaseVerification {
  return typeof v === "object" && v !== null && !Array.isArray(v) && "state" in v
    && ((v as DatabaseVerification).state === "verified" || (v as DatabaseVerification).state === "unverified");
}

function isStatusGroupBreakdown(v: unknown): v is StatusGroupBreakdown {
  return typeof v === "object" && v !== null && !Array.isArray(v)
    && typeof (v as StatusGroupBreakdown).todo === "number"
    && typeof (v as StatusGroupBreakdown).in_progress === "number"
    && typeof (v as StatusGroupBreakdown).complete === "number";
}

function verificationStatusOf(v: ResolvedVerification | DatabaseVerification, nowIso?: string): VerificationStatus {
  if ("status" in v && (v.status === "verified" || v.status === "expired" || v.status === "unverified")) return v.status;
  return verificationStatus(v, nowIso);
}

const dateStart = (v: unknown) => isRange(v) ? v.start : v;
// Floating timestamps are wall times. Parse without the host's daylight-saving offset.
const time = (v: string) => Date.parse(v.includes("T") && !/(Z|[+-]\d\d:\d\d)$/.test(v) ? v + "Z" : v);

function plain(v: unknown): string {
  if (isFormulaRichText(v)) return richPlainText(v);
  if (isVerificationValue(v)) return VERIFICATION_LABELS[verificationStatusOf(v)];
  if (isStatusGroupBreakdown(v)) return `${v.todo} · ${v.in_progress} · ${v.complete}`;
  if (isRange(v)) return v.start + (v.end ? " → " + v.end : "");
  if (Array.isArray(v)) return v.map(plain).join(", ");
  return String(v ?? "");
}

const fold = (v: unknown) => plain(v).normalize("NFC").toLowerCase();

// Bounded caches for Intl formatters so locale switching never leaks unbounded memory.
const MAX_FORMATTER_CACHE = 256;
const numberFormatters = new Map<string, Intl.NumberFormat>();
const dateFormatters = new Map<string, Intl.DateTimeFormat>();
const relativeFormatters = new Map<string, Intl.RelativeTimeFormat>();

function cached<T>(map: Map<string, T>, key: string, create: () => T): T {
  const hit = map.get(key);
  if (hit) return hit;
  if (map.size >= MAX_FORMATTER_CACHE) {
    const firstKey = map.keys().next().value;
    if (firstKey !== undefined) map.delete(firstKey);
  }
  const value = create();
  map.set(key, value);
  return value;
}

function safeLocale(locale?: string): string {
  if (!locale) return "en-US";
  try {
    return Intl.DateTimeFormat.supportedLocalesOf([locale])[0] ?? "en-US";
  } catch {
    return "en-US";
  }
}

function safeTimeZone(tz?: string): string {
  if (!tz) return "UTC";
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return "UTC";
  }
}

const dayMs = 86_400_000;
const dayNumber = (day: string) => Date.parse(day.slice(0, 10) + "T00:00:00Z") / dayMs;
const pad = (n: number) => String(n).padStart(2, "0");

function datePartsInZone(d: Date, timeZone: string): { year: string; month: string; day: string } {
  const fmt = cached(dateFormatters, `parts|${timeZone}`, () => new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }));
  let year = "", month = "", day = "";
  for (const part of fmt.formatToParts(d)) {
    if (part.type === "year") year = part.value;
    else if (part.type === "month") month = part.value;
    else if (part.type === "day") day = part.value;
  }
  return { year, month, day };
}

function formatSingleDate(
  iso: string,
  prop: Partial<DatabaseProperty> | undefined,
  locale: string,
  nowDate: Date,
  includeTimeFlag?: boolean,
  overrideTz?: string,
): string {
  if (!isDatabaseDate(iso)) return iso;
  const dateOnly = !iso.includes("T");
  const tz = dateOnly ? "UTC" : safeTimeZone(overrideTz ?? prop?.timeZone ?? "UTC");
  const d = new Date(time(iso));
  if (!Number.isFinite(d.getTime())) return iso;
  const { year, month, day } = datePartsInZone(d, tz);
  const dateFmt = prop?.dateFormat ?? (prop?.type === "created_time" || prop?.type === "last_edited_time" ? "short" : "full");

  let datePart: string;
  switch (dateFmt) {
    case "month_day_year":
      datePart = `${month}/${day}/${year}`;
      break;
    case "day_month_year":
      datePart = `${day}/${month}/${year}`;
      break;
    case "year_month_day":
      datePart = `${year}-${month}-${day}`;
      break;
    case "short":
      datePart = cached(dateFormatters, `short|${locale}|${tz}`, () => new Intl.DateTimeFormat(locale, {
        month: "short", day: "numeric", year: "numeric", timeZone: tz,
      })).format(d);
      break;
    case "relative": {
      const nowParts = datePartsInZone(nowDate, tz);
      const diff = dayNumber(`${year}-${month}-${day}`) - dayNumber(`${nowParts.year}-${nowParts.month}-${nowParts.day}`);
      if (Math.abs(diff) <= 7) {
        const rtf = cached(relativeFormatters, locale, () => new Intl.RelativeTimeFormat(locale, { numeric: "auto" }));
        const raw = rtf.format(diff, "day");
        datePart = raw ? raw[0].toUpperCase() + raw.slice(1) : raw;
      } else {
        datePart = cached(dateFormatters, `short|${locale}|${tz}`, () => new Intl.DateTimeFormat(locale, {
          month: "short", day: "numeric", year: "numeric", timeZone: tz,
        })).format(d);
      }
      break;
    }
    case "full":
    default:
      datePart = cached(dateFormatters, `full|${locale}|${tz}`, () => new Intl.DateTimeFormat(locale, {
        month: "long", day: "numeric", year: "numeric", timeZone: tz,
      })).format(d);
      break;
  }

  const showTime = !dateOnly && includeTimeFlag !== false && prop?.timeFormat !== "hidden";
  if (!showTime) return datePart;
  const timeFmt = prop?.timeFormat ?? "12_hour";
  const timePart = (timeFmt === "24_hour"
    ? cached(dateFormatters, `t24|${locale}|${tz}`, () => new Intl.DateTimeFormat(locale, {
      hour: "2-digit", minute: "2-digit", hourCycle: "h23", timeZone: tz,
    })).format(d)
    : cached(dateFormatters, `t12|${locale}|${tz}`, () => new Intl.DateTimeFormat(locale, {
      hour: "numeric", minute: "2-digit", hour12: true, timeZone: tz,
    })).format(d)
  ).replace(/\u202f/g, " ");
  return `${datePart} ${timePart}`;
}

export function formatDateValue(
  value: unknown,
  prop?: Partial<DatabaseProperty>,
  locale?: string,
  now?: Date | string,
): string {
  if (value == null || value === "") return "";
  const loc = safeLocale(locale);
  const clock = now === undefined ? new Date() : now instanceof Date ? now : new Date(time(now));
  const nowDate = Number.isFinite(clock.getTime()) ? clock : new Date();
  if (isRange(value)) {
    const startText = formatSingleDate(value.start, prop, loc, nowDate, value.includeTime, value.timeZone);
    if (!value.end) return startText;
    const endText = formatSingleDate(value.end, prop, loc, nowDate, value.includeTime, value.timeZone);
    return `${startText} → ${endText}`;
  }
  if (typeof value === "string") {
    return formatSingleDate(value, prop, loc, nowDate);
  }
  return plain(value);
}

function formatBreakdown(breakdown: StatusGroupBreakdown, isPercent: boolean, loc: string): string {
  const fmt = cached(numberFormatters, `brk|${loc}`, () => new Intl.NumberFormat(loc, { maximumFractionDigits: 1 }));
  const suffix = isPercent ? "%" : "";
  return `${fmt.format(breakdown.todo)}${suffix} · ${fmt.format(breakdown.in_progress)}${suffix} · ${fmt.format(breakdown.complete)}${suffix}`;
}

export function formatValue(prop: DatabaseProperty, value: unknown, locale?: string): string {
  if (value == null) return "";
  const loc = safeLocale(locale);
  if (isFormulaRichText(value)) return richPlainText(value);
  if (isVerificationValue(value)) return VERIFICATION_LABELS[verificationStatusOf(value)];
  if (isStatusGroupBreakdown(value)) {
    return formatBreakdown(value, prop.format === "percent" || prop.aggregation === "percent_per_group", loc);
  }
  if (prop.type === "created_time" || prop.type === "last_edited_time") {
    return formatDateValue(value, prop, loc);
  }
  if (prop.type === "date" && (prop.dateFormat !== undefined || prop.timeFormat !== undefined || prop.timeZone !== undefined)) {
    return formatDateValue(value, prop, loc);
  }
  if (typeof value !== "number") return plain(value);
  const fmt = prop.format as string | undefined;
  if (fmt === "currency") {
    const currency = prop.currency && CURRENCY_SET.has(prop.currency) ? prop.currency : "USD";
    const formatter = cached(numberFormatters, `cur|${loc}|${currency}`, () => new Intl.NumberFormat(loc, { style: "currency", currency }));
    return formatter.format(value);
  }
  if (fmt === "integer") {
    return cached(numberFormatters, `int|${loc}`, () => new Intl.NumberFormat(loc, { maximumFractionDigits: 0 })).format(value);
  }
  if (fmt === "percent" || prop.aggregation?.startsWith("percent_")) {
    return cached(numberFormatters, `numg|${loc}`, () => new Intl.NumberFormat(loc, { maximumFractionDigits: 8 })).format(value) + "%";
  }
  if (fmt === "number") {
    return cached(numberFormatters, `nump|${loc}`, () => new Intl.NumberFormat(loc, { useGrouping: false, maximumFractionDigits: 8 })).format(value);
  }
  return cached(numberFormatters, `numg|${loc}`, () => new Intl.NumberFormat(loc, { useGrouping: true, maximumFractionDigits: 8 })).format(value);
}

/** Break down status values into counts across the three canonical status groups. */
export function groupBreakdown(values: readonly unknown[], prop?: DatabaseProperty): StatusGroupBreakdown {
  const counts: StatusGroupBreakdown = { todo: 0, in_progress: 0, complete: 0 };
  const byId = new Map<string, "todo" | "in_progress" | "complete">();
  const byName = new Map<string, "todo" | "in_progress" | "complete">();
  for (const opt of prop?.options ?? []) {
    const g = opt.group ?? "todo";
    byId.set(opt.id, g);
    byName.set(fold(opt.name), g);
  }
  const classify = (v: unknown): "todo" | "in_progress" | "complete" | null => {
    if (empty(v)) return null;
    const s = plain(v);
    const direct = byId.get(s) ?? byName.get(fold(s));
    if (direct) return direct;
    const f = fold(s);
    if (f === "todo" || f === "to do" || f === "to-do" || f === "not started") return "todo";
    if (f === "in_progress" || f === "in progress" || f === "doing") return "in_progress";
    if (f === "complete" || f === "completed" || f === "done") return "complete";
    return null;
  };
  for (const item of values) {
    const entries = Array.isArray(item) ? item : [item];
    for (const entry of entries) {
      const group = classify(entry);
      if (group) counts[group]++;
    }
  }
  return counts;
}

/** Empty cells participate in row counts. Multi-value cells contribute each of their values once to count_values. */
export function aggregate(values: readonly unknown[], op: Aggregation, prop?: DatabaseProperty): unknown {
  if (op === "none") return null;
  if (op === "count_all") return values.length;
  const populated = values.filter(v => !empty(v));
  const percent = (n: number) => values.length ? n * 100 / values.length : 0;
  switch (op) {
    case "count_empty": return values.length - populated.length;
    case "count_not_empty": return populated.length;
    case "percent_empty": return percent(values.length - populated.length);
    case "percent_not_empty": return percent(populated.length);
    case "checked": return values.filter(v => v === true).length;
    case "unchecked": return values.filter(v => v === false).length;
    case "percent_checked": return percent(values.filter(v => v === true).length);
    case "percent_unchecked": return percent(values.filter(v => v === false).length);
    case "count_per_group":
    case "percent_per_group": {
      const isGroupedStatus = !prop || prop.type === "status" || !!prop.options?.some(o => o.group !== undefined);
      if (!isGroupedStatus) {
        const count = prop.type === "checkbox" ? values.filter(v => v === true).length : populated.length;
        return op === "count_per_group" ? count : percent(count);
      }
      const counts = groupBreakdown(values, prop);
      if (op === "count_per_group") return counts;
      return {
        todo: percent(counts.todo),
        in_progress: percent(counts.in_progress),
        complete: percent(counts.complete),
      };
    }
  }
  const all = populated.flat().filter(v => !empty(v));
  switch (op) {
    case "show_original": return all;
    case "show_unique": {
      const seen = new Set<string>();
      const out: unknown[] = [];
      for (const item of all) {
        const key = JSON.stringify(item);
        if (!seen.has(key)) {
          seen.add(key);
          out.push(item);
        }
      }
      return out;
    }
    case "count_values": return all.length;
    case "count_unique": return new Set(all.map(v => JSON.stringify(v))).size;
    case "earliest_date":
    case "latest_date":
    case "date_range": {
      let start = "", end = "";
      for (const v of all) {
        const first = dateStart(v), last = isRange(v) && v.end ? v.end : first;
        if (!isDatabaseDate(first) || !isDatabaseDate(last)) continue;
        if (!start || time(first) < time(start)) start = first;
        if (!end || time(last) > time(end)) end = last;
      }
      if (!start) return null;
      return op === "date_range" ? { start, end } : op === "earliest_date" ? start : end;
    }
  }
  const nums = all.filter((v): v is number => typeof v === "number" && Number.isFinite(v));
  if (!nums.length) return op === "sum" ? 0 : null;
  if (op === "sum" || op === "average") {
    const sum = nums.reduce((s, x) => s + x, 0);
    return op === "sum" ? sum : sum / nums.length;
  }
  if (op === "median") {
    nums.sort((a, b) => a - b);
    const half = Math.floor(nums.length / 2);
    return nums.length % 2 ? nums[half] : (nums[half - 1] + nums[half]) / 2;
  }
  const min = nums.reduce((a, b) => Math.min(a, b)), max = nums.reduce((a, b) => Math.max(a, b));
  return op === "range" ? max - min : op === "min" ? min : max;
}

function indexDatabase(db: DatabaseDoc) {
  const rows = new Map(db.rows.map(r => [r.id, r]));
  const props = new Map(db.properties.map(p => [p.id, p]));
  const names = new Map(db.properties.map(p => [fold(p.name), p]));
  const property = (name: string) => props.get(name) ?? names.get(fold(name));
  const options = new Map(db.properties.filter(p => p.options).map(p => [p.id, new Map(p.options!.map(o => [o.id, o.name]))]));
  const optionObjects = new Map(db.properties.filter(p => p.options).map(p => [p.id, new Map(p.options!.map(o => [o.id, o]))]));
  const people = new Map<string, DatabasePerson>((db.people ?? []).map(person => [person.id, person]));
  const formulas = new Map(db.properties.filter(p => p.type === "formula").map(p => [p.id, parseFormula(p.formula ?? "")]));
  // Detect cycles even through an untaken conditional. Rollups can traverse a
  // hierarchy within the same column, so those cycles are detected per cell.
  const visiting = new Set<string>(), finished = new Set<string>(), cycles = new Set<string>();
  function visit(id: string) {
    const formula = formulas.get(id);
    if (!formula?.ok || finished.has(id)) return;
    if (visiting.has(id)) {
      const active = [...visiting];
      for (const member of active.slice(active.indexOf(id))) cycles.add(member);
      return;
    }
    visiting.add(id);
    for (const name of formula.dependencies) {
      const dep = property(name);
      if (dep) visit(dep.id);
    }
    visiting.delete(id);
    finished.add(id);
  }
  for (const id of formulas.keys()) visit(id);
  return { db, rows, props, options, optionObjects, people, property, formulas, cycles };
}

type Index = ReturnType<typeof indexDatabase>;
type Cell = { value: unknown; error?: FormulaError };

function invalid(error: string, pos = 0): Cell {
  return { value: error === "#CYCLE!" ? error : "#ERROR!", error: { ok: false, error, pos } };
}

const MAX_LINK_DEPTH = 128;

function resolver(doc: DatabaseDoc, databases: DatabaseQuery["databases"], now: Date, today: string) {
  const nowIso = now.toISOString();
  const main = indexDatabase(doc);
  const indexes = new Map([[doc, main]]);
  const refTargets = new WeakMap<FormulaRowRef, { index: Index; row: DatabaseRow }>();

  function target(index: Index, relation: DatabaseProperty): Index | undefined {
    const id = relation.databaseId;
    if (!id || id === "self") return index;
    const db = databases && Object.hasOwn(databases, id) ? databases[id] : undefined;
    if (!db) return;
    if (!indexes.has(db)) indexes.set(db, indexDatabase(db));
    return indexes.get(db);
  }

  function personRef(index: Index, id: string): FormulaRowRef {
    const person = index.people.get(id);
    return {
      __rowRef: true,
      id,
      title: person?.name ?? id,
      ...(person?.email ? { email: person.email } : {}),
    };
  }

  const pending = invalid("#CYCLE!");
  const unfinished = invalid("Too many linked calculations");
  const regex = regexBudget();
  const memo = new Map<DatabaseRow, Map<DatabaseProperty, Cell>>();

  interface Frame { index: Index; row: DatabaseRow; prop: DatabaseProperty; path: [Map<DatabaseProperty, Cell>, DatabaseProperty][] }
  // Set when a chain runs too deep for the call stack: the cell to work out before trying again.
  const descent: { next: Frame | null; path: Frame["path"] } = { next: null, path: [] };

  /**
   * A cell's value. A chain of linked calculations longer than MAX_LINK_DEPTH is taken in stretches, the far end
   * first, so its cells come out the same whichever row is read first.
   */
  function read(index: Index, row: DatabaseRow, prop: DatabaseProperty): Cell {
    const frames: Frame[] = [{ index, row, prop, path: [] }];
    for (;;) {
      const frame = frames[frames.length - 1];
      for (const [cache, p] of frame.path) cache.delete(p);
      frame.path = [];
      descent.path = frame.path;
      descent.next = null;
      const cell = descend(frame.index, frame.row, frame.prop, 0);
      const next = descent.next as Frame | null;
      if (next) frames.push(next);
      else {
        frames.pop();
        if (!frames.length) return cell;
      }
    }
  }

  function descend(index: Index, row: DatabaseRow, prop: DatabaseProperty, depth: number): Cell {
    if (prop.type !== "rollup" && prop.type !== "formula") return calculate(index, row, prop, depth);
    let cache = memo.get(row);
    if (!cache) { cache = new Map(); memo.set(row, cache); }
    const hit = cache.get(prop);
    if (hit) return hit;
    if (descent.next) return unfinished;
    if (depth > MAX_LINK_DEPTH) {
      descent.next = { index, row, prop, path: [] };
      return unfinished;
    }
    cache.set(prop, pending);
    const result = calculate(index, row, prop, depth);
    if (descent.next) {
      // Stays pending while the far end is worked out, so a loop back to it is still a cycle.
      descent.path.push([cache, prop]);
      return unfinished;
    }
    cache.set(prop, result);
    return result;
  }

  function readForFormula(index: Index, row: DatabaseRow, p: DatabaseProperty, depth: number): Cell {
    const raw = row.props[p.id] ?? null;
    const ids = Array.isArray(raw) ? raw : [];
    if (p.type === "relation") {
      const other = target(index, p);
      const refs: FormulaRowRef[] = [];
      for (const id of ids) {
        if (!other) {
          refs.push({ __rowRef: true, id, title: id });
          continue;
        }
        const related = other.rows.get(id);
        if (!related || related.archived) continue;
        const ref: FormulaRowRef = { __rowRef: true, id: related.id, title: rowTitle(other.db, related) || "Untitled" };
        refTargets.set(ref, { index: other, row: related });
        refs.push(ref);
      }
      return { value: refs };
    }
    if (p.type === "person") {
      return { value: ids.map(id => personRef(index, id)) };
    }
    if (p.type === "created_by") {
      return { value: row.createdBy ? personRef(index, row.createdBy) : null };
    }
    if (p.type === "last_edited_by") {
      return { value: row.updatedBy ? personRef(index, row.updatedBy) : null };
    }
    if (p.type === "verification") {
      return { value: verificationStatus(raw, nowIso) };
    }
    return descend(index, row, p, depth);
  }

  function calculate(index: Index, row: DatabaseRow, p: DatabaseProperty, depth: number): Cell {
    const raw = row.props[p.id] ?? null;
    const ids = Array.isArray(raw) ? raw : [];
    switch (p.type) {
      case "created_time": return { value: row.created };
      case "last_edited_time": return { value: row.updated };
      case "created_by": return { value: row.createdBy ? (index.people.get(row.createdBy)?.name ?? row.createdBy) : null };
      case "last_edited_by": return { value: row.updatedBy ? (index.people.get(row.updatedBy)?.name ?? row.updatedBy) : null };
      case "person": return { value: ids.map(id => index.people.get(id)?.name ?? id) };
      case "button": return { value: p.buttonLabel || p.name };
      case "verification": {
        const status = verificationStatus(raw, nowIso);
        const v = isVerificationValue(raw) ? raw : undefined;
        const resolved: ResolvedVerification = {
          state: v ? v.state : "unverified",
          status,
          ...(v?.verifiedBy ? {
            verifiedBy: index.people.get(v.verifiedBy)?.name ?? v.verifiedBy,
            verifiedById: v.verifiedBy,
          } : {}),
          ...(v?.start ? { start: v.start } : {}),
          ...(v?.end !== undefined ? { end: v.end } : {}),
        };
        return { value: resolved };
      }
      case "unique_id": return { value: uniqueLabel(p, row) };
      case "checkbox": return { value: raw === true };
      case "select": case "status": return { value: raw == null ? null : index.options.get(p.id)?.get(String(raw)) ?? raw };
      case "multi_select": return { value: ids.map(id => index.options.get(p.id)?.get(id) ?? id) };
      case "relation": {
        const other = target(index, p);
        return {
          value: ids.map(id => {
            const related = other?.rows.get(id);
            return other && related ? rowTitle(other.db, related) || "Untitled" : id;
          }),
        };
      }
      case "formula": {
        if (index.cycles.has(p.id)) return pending;
        const result = evaluateFormula(
          index.formulas.get(p.id)!,
          name => {
            const dependency = index.property(name);
            if (!dependency) return undefined;
            const cell = readForFormula(index, row, dependency, depth + 1);
            if (cell.error) throw new Error(cell.error.error);
            return cell.value;
          },
          now,
          today,
          {
            rowId: row.id,
            regex,
            resolveRelated: (ref, propName) => {
              const linked = refTargets.get(ref);
              if (!linked) throw new Error("Related database unavailable");
              const dep = linked.index.property(propName);
              if (!dep) return undefined;
              const cell = readForFormula(linked.index, linked.row, dep, depth + 1);
              if (cell.error) throw new Error(cell.error.error);
              return cell.value;
            },
          },
        );
        return result.ok ? { value: result.value } : invalid(result.error, result.pos);
      }
      case "rollup": {
        const relation = index.props.get(p.relationId ?? "");
        if (relation?.type !== "relation") return invalid("Choose a relation");
        const other = target(index, relation);
        if (!other) return invalid("Related database unavailable");
        const property = other.props.get(p.targetId ?? "");
        if (!property) return invalid("Choose a related property");
        const links = row.props[relation.id];
        const values: unknown[] = [];
        let elements = 0;
        if (Array.isArray(links)) {
          for (const id of links) {
            const linked = other.rows.get(id);
            if (!linked || linked.archived) continue;
            const cell = descend(other, linked, property, depth + 1);
            if (cell.error) return cell;
            // Chains of show_original rollups can fan out exponentially even without cycles.
            elements += Array.isArray(cell.value) ? cell.value.length : 1;
            if (elements > 65_536) return invalid("Too many values in this rollup");
            values.push(cell.value);
          }
        }
        return { value: aggregate(values, p.aggregation ?? "show_original", property) };
      }
      default: return { value: raw };
    }
  }
  return { main, target, read, nowIso };
}

function shiftCalendarMonths(today: string, deltaMonths: number): number {
  const boundary = new Date(today.slice(0, 10) + "T00:00:00Z");
  const origDay = boundary.getUTCDate();
  boundary.setUTCMonth(boundary.getUTCMonth() + deltaMonths, 1);
  const end = new Date(boundary);
  end.setUTCMonth(end.getUTCMonth() + 1, 0);
  boundary.setUTCDate(Math.min(origDay, end.getUTCDate()));
  return boundary.getTime() / dayMs;
}

function within(date: string, unit: unknown, today: string): boolean {
  const diff = dayNumber(date) - dayNumber(today);
  switch (unit) {
    case "today": return diff === 0;
    case "yesterday": return diff === -1;
    case "tomorrow": return diff === 1;
    case "past_week": return diff >= -7 && diff <= 0;
    case "next_week": return diff <= 7 && diff >= 0;
    case "past_month": case "next_month": {
      const delta = unit === "past_month" ? -1 : 1;
      const boundary = shiftCalendarMonths(today, delta);
      return diff * delta >= 0 && diff * delta <= (boundary - dayNumber(today)) * delta;
    }
    default: return false;
  }
}

interface RelativeSpec {
  direction: "past" | "this" | "next";
  count: number;
  unit: "day" | "week" | "month" | "year";
}

function parseRelativeSpec(spec: unknown): RelativeSpec | null {
  if (typeof spec === "string") {
    const trimmed = spec.trim().toLowerCase();
    const colon = /^(past|this|next):(\d+):(day|week|month|year)s?$/.exec(trimmed);
    if (colon) {
      const count = Number(colon[2]);
      if (!Number.isSafeInteger(count) || count < 1 || count > 10_000) return null;
      return {
        direction: colon[1] as RelativeSpec["direction"],
        count,
        unit: colon[3] as RelativeSpec["unit"],
      };
    }
    const short = /^([+-]?\d+)([dwmy])$/.exec(trimmed);
    if (short) {
      const n = Number(short[1]);
      if (!Number.isSafeInteger(n) || Math.abs(n) > 10_000) return null;
      const unitMap: Record<string, RelativeSpec["unit"]> = { d: "day", w: "week", m: "month", y: "year" };
      if (n === 0) return { direction: "this", count: 1, unit: unitMap[short[2]] };
      return { direction: n < 0 ? "past" : "next", count: Math.abs(n), unit: unitMap[short[2]] };
    }
    return null;
  }
  if (typeof spec === "object" && spec !== null && !Array.isArray(spec)) {
    const obj = spec as { direction?: unknown; count?: unknown; unit?: unknown };
    const dir = obj.direction;
    const unitRaw = typeof obj.unit === "string" ? obj.unit.toLowerCase().replace(/s$/, "") : "";
    const count = obj.count === undefined ? 1 : Number(obj.count);
    if (
      (dir === "past" || dir === "this" || dir === "next")
      && (unitRaw === "day" || unitRaw === "week" || unitRaw === "month" || unitRaw === "year")
      && Number.isSafeInteger(count) && count >= 1 && count <= 10_000
    ) {
      return { direction: dir, count, unit: unitRaw };
    }
  }
  return null;
}

function matchesRelativeToToday(dateIso: string, spec: unknown, today: string): boolean {
  if (typeof spec === "string" && within(dateIso, spec, today)) return true;
  const parsed = parseRelativeSpec(spec);
  if (!parsed) return false;
  const targetDay = dayNumber(dateIso);
  const todayDay = dayNumber(today);
  const diff = targetDay - todayDay;
  const { direction, count, unit } = parsed;

  if (direction === "this") {
    switch (unit) {
      case "day": return diff === 0;
      case "week": {
        const d = new Date(today.slice(0, 10) + "T00:00:00Z");
        const weekStart = todayDay - ((d.getUTCDay() + 6) % 7);
        return targetDay >= weekStart && targetDay <= weekStart + 6;
      }
      case "month": return dateIso.slice(0, 7) === today.slice(0, 7);
      case "year": return dateIso.slice(0, 4) === today.slice(0, 4);
    }
  }
  const sign = direction === "past" ? -1 : 1;
  switch (unit) {
    case "day":
      return sign < 0 ? diff >= -count && diff <= 0 : diff >= 0 && diff <= count;
    case "week":
      return sign < 0 ? diff >= -count * 7 && diff <= 0 : diff >= 0 && diff <= count * 7;
    case "month": {
      const boundary = shiftCalendarMonths(today, sign * count);
      return sign < 0 ? targetDay >= boundary && targetDay <= todayDay : targetDay >= todayDay && targetDay <= boundary;
    }
    case "year": {
      const boundary = shiftCalendarMonths(today, sign * count * 12);
      return sign < 0 ? targetDay >= boundary && targetDay <= todayDay : targetDay >= todayDay && targetDay <= boundary;
    }
  }
}

const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const dateType = (p: DatabaseProperty) => p.type === "date" || p.type === "created_time" || p.type === "last_edited_time";
const personType = (p: DatabaseProperty) => p.type === "person" || p.type === "created_by" || p.type === "last_edited_by";

function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return collator.compare(plain(a), plain(b));
}

function resolvePersonTarget(target: unknown, actor?: string): unknown {
  if ((target === "me" || target === "@me") && actor) return actor;
  return target;
}

function matches(
  filter: DatabaseFilter,
  index: Index,
  row: DatabaseRow,
  readCell: (p: DatabaseProperty) => unknown,
  today: string,
  actor?: string,
  nowIso?: string,
): boolean {
  if ("rules" in filter) {
    const test = (f: DatabaseFilter) => matches(f, index, row, readCell, today, actor, nowIso);
    return !filter.rules.length || (filter.op === "and" ? filter.rules.every(test) : filter.rules.some(test));
  }
  const { propertyId, operator: op, value: expected } = filter;
  const p = index.props.get(propertyId);
  if (!p || p.type === "button") return false;
  const value = readCell(p);

  if (p.type === "verification") {
    const status: VerificationStatus = isVerificationValue(value)
      ? verificationStatusOf(value, nowIso)
      : verificationStatus(row.props[p.id], nowIso);
    if (op === "is_empty") return status === "unverified";
    if (op === "is_not_empty") return status !== "unverified";
    const expectedList = Array.isArray(expected) ? expected.map(fold) : [fold(expected)];
    if (op === "is" || op === "=") return expectedList.includes(status);
    if (op === "is_not" || op === "!=") return !expectedList.includes(status);
    if (op === "contains" || op === "does_not_contain") {
      const target = fold(expected);
      const verifier = isVerificationValue(value) && value.verifiedBy ? fold(value.verifiedBy) : "";
      const hit = status.includes(target) || verifier.includes(target);
      return op === "contains" ? hit : !hit;
    }
    return false;
  }

  if (op === "is_empty" || op === "is_not_empty") return empty(value) === (op === "is_empty");
  if (op === "is_checked" || op === "is_unchecked") return value === (op === "is_checked");

  if (op === "group_is" || op === "group_is_not") {
    const rawId = row.props[p.id];
    const opt = (typeof rawId === "string" ? index.optionObjects.get(p.id)?.get(rawId) : undefined)
      ?? p.options?.find(o => fold(o.name) === fold(value));
    const group = opt?.group ?? "";
    const targets = Array.isArray(expected) ? expected.map(String) : [String(expected ?? "")];
    const hit = !!group && targets.includes(group);
    return op === "group_is" ? hit : !hit;
  }

  const a = dateStart(value), b = dateStart(expected);
  if (op === "is_within") return isDatabaseDate(a) && within(a, expected, today);
  if (op === "is_relative_to_today") return isDatabaseDate(a) && matchesRelativeToToday(a, expected, today);

  const raw = p.type === "created_by"
    ? row.createdBy ?? null
    : p.type === "last_edited_by"
      ? row.updatedBy ?? null
      : row.props[p.id];
  const actual = Array.isArray(value) ? value : [value];
  const originals: unknown[] = Array.isArray(raw) ? raw : [raw];
  const mapped = p.type === "relation" || p.type === "multi_select" || p.type === "select" || p.type === "status" || personType(p);

  const contains = (v: unknown) => {
    const resolvedTarget = personType(p) ? resolvePersonTarget(v, actor) : v;
    if (mapped && originals.includes(resolvedTarget)) return true;
    const fTarget = fold(resolvedTarget);
    if (actual.some(x => fold(x) === fTarget)) return true;
    if (personType(p)) {
      for (const orig of originals) {
        if (typeof orig !== "string") continue;
        const person = index.people.get(orig);
        if (person && (fold(person.name) === fTarget || (person.email && fold(person.email) === fTarget))) return true;
      }
    }
    return false;
  };

  if (op === "contains" || op === "does_not_contain") {
    const found = Array.isArray(value) || mapped ? contains(b) : fold(value).includes(fold(b));
    return op === "contains" ? found : !found;
  }
  if (op === "starts_with") return fold(value).startsWith(fold(b));
  if (op === "ends_with") return fold(value).endsWith(fold(b));
  const equality = op === "=" || op === "is" || op === "!=" || op === "is_not";
  const negate = op === "!=" || op === "is_not";
  if (empty(a) || empty(b)) return equality && ((empty(a) === empty(b)) !== negate);
  if (equality && (Array.isArray(value) || mapped)) {
    const equal = Array.isArray(b) ? b.length === actual.length && b.every(contains) : contains(b);
    return equal !== negate;
  }
  let diff: number;
  if (dateType(p) || op === "before" || op === "after" || op.startsWith("on_or_")) {
    if (!isDatabaseDate(a) || !isDatabaseDate(b)) return false;
    diff = b.length === 10 ? dayNumber(a) - dayNumber(b) : time(a) - time(b);
  } else if (typeof a === "number") {
    diff = a - Number(b);
  } else if (equality) {
    return (fold(a) === fold(b)) !== negate;
  } else {
    diff = compare(a, b);
  }
  switch (op) {
    case "is": case "=": return diff === 0;
    case "is_not": case "!=": return diff !== 0;
    case "<": case "before": return diff < 0;
    case "<=": case "on_or_before": return diff <= 0;
    case ">": case "after": return diff > 0;
    case ">=": case "on_or_after": return diff >= 0;
    default: return false;
  }
}

export interface FilterEvalOptions {
  today?: string;
  actor?: string;
  nowIso?: string;
  now?: string;
  databases?: Record<string, DatabaseDoc>;
}

/** Build a reusable canonical filter matcher that lazily evaluates computed properties (formulas, rollups, verification, relations). */
export function createFilterMatcher(
  db: DatabaseDoc,
  opts?: FilterEvalOptions,
): (filter: DatabaseFilter, row: DatabaseRow, cells?: Record<string, unknown>) => boolean {
  const nowStr = opts?.nowIso ?? opts?.now;
  const rawClock = nowStr ? new Date(time(nowStr)) : new Date();
  const clock = Number.isFinite(rawClock.getTime()) ? rawClock : new Date();
  const nowIso = nowStr ?? clock.toISOString();
  const today = opts?.today ?? nowStr?.slice(0, 10) ?? [clock.getFullYear(), pad(clock.getMonth() + 1), pad(clock.getDate())].join("-");
  const resolve = resolver(db, opts?.databases, clock, today);
  return (filter, row, cells) =>
    matches(
      filter,
      resolve.main,
      row,
      (p) => (cells && Object.hasOwn(cells, p.id) ? cells[p.id] : resolve.read(resolve.main, row, p).value),
      today,
      opts?.actor,
      nowIso,
    );
}

/** Public filter matcher shared by conditional coloring, automations, and UI previews. */
export function matchesFilter(
  filter: DatabaseFilter,
  db: DatabaseDoc,
  row: DatabaseRow,
  cells?: Record<string, unknown>,
  opts?: FilterEvalOptions,
): boolean {
  return createFilterMatcher(db, opts)(filter, row, cells);
}

const statusOrder = ["todo", "in_progress", "complete"];
function orderedOptions(p: DatabaseProperty) {
  const options = p.options ?? [];
  return p.type === "status" ? options.toSorted((a, b) => statusOrder.indexOf(a.group ?? "todo") - statusOrder.indexOf(b.group ?? "todo")) : options;
}

function sortRows(rows: DatabaseRow[], main: Index, values: Record<string, Cells>, sorts: DatabaseView["sorts"], nowIso: string) {
  const keys = (sorts ?? []).flatMap(s => {
    const p = main.props.get(s.propertyId);
    if (!p || p.type === "button") return [];
    const options = new Map(orderedOptions(p).map((o, i) => [o.id, i]));
    const get = (row: DatabaseRow) => {
      const v = values[row.id][p.id];
      if (p.type === "verification") {
        const ver = isVerificationValue(v) ? v : undefined;
        const status = ver ? verificationStatusOf(ver, nowIso) : verificationStatus(row.props[p.id], nowIso);
        const endMs = ver?.end && isDatabaseDate(ver.end) ? time(ver.end) : Number.POSITIVE_INFINITY;
        return { rank: VERIFICATION_RANK[status], endMs };
      }
      if (empty(v)) return null;
      if (p.type === "unique_id") return row.uniqueId;
      if (dateType(p)) return time(plain(dateStart(v)));
      if (p.type === "select" || p.type === "status") return options.get(String(row.props[p.id])) ?? null;
      if (p.type === "multi_select") {
        const tags = row.props[p.id];
        if (Array.isArray(tags)) return tags.map(id => options.get(id) ?? options.size).join(",");
      }
      if (personType(p)) return plain(v);
      return v;
    };
    return [{ p, get, direction: s.direction === "desc" ? -1 : 1 }];
  });
  rows.sort((a, b) => {
    for (const { p, get, direction } of keys) {
      const x = get(a), y = get(b);
      if (p.type === "verification") {
        const vx = x as { rank: number; endMs: number };
        const vy = y as { rank: number; endMs: number };
        const rankDiff = vx.rank - vy.rank;
        if (rankDiff) return rankDiff * direction;
        if (vx.endMs !== vy.endMs) return (vx.endMs < vy.endMs ? -1 : 1) * direction;
        continue;
      }
      if (x === null || y === null) {
        if (x !== y) return x === null ? 1 : -1;
      } else {
        const diff = compare(x, y);
        if (diff) return diff * direction;
      }
    }
    return a.order - b.order;
  });
}

/** Plain text for the in-browser row preview and quick search, including inline notes and math. */
export function databaseDocText(doc: DatabaseRow["doc"]): string {
  const words: string[] = [];
  function visit(node: DatabaseRow["doc"]) {
    switch (node.type) {
      case "text": words.push(node.text ?? ""); return;
      case "hardBreak": words.push("\n"); return;
      case "noteLink": words.push(String(node.attrs?.label || node.attrs?.title || "")); return;
      case "mathInline": case "mathBlock": words.push(String(node.attrs?.latex ?? "")); break;
      case "portal": case "canvasEmbed": case "kanbanEmbed": case "databaseEmbed": words.push(String(node.attrs?.title ?? "")); break;
    }
    for (const child of node.content ?? []) visit(child);
    if (node.type === "paragraph" || node.type === "heading" || node.type === "codeBlock" || node.type === "mathBlock") words.push("\n");
  }
  visit(doc);
  return words.join("").trim();
}

export function dateGroupKey(day: string, interval: DatabaseGrouping["interval"], today: string): string {
  switch (interval) {
    case "year": return day.slice(0, 4);
    case "month": return day.slice(0, 7);
    case "week": {
      const d = new Date(day.slice(0, 10) + "T00:00:00Z");
      d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
      return d.toISOString().slice(0, 10);
    }
    case "relative": {
      const n = dayNumber(day) - dayNumber(today);
      return n < -7 ? "Older" : n < -1 ? "Past week" : n === -1 ? "Yesterday" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : n <= 7 ? "Next week" : "Later";
    }
    default: return day.slice(0, 10);
  }
}

const cleanNum = (n: number) => Number(n.toPrecision(12));

function numberBucketSortKey(key: string): number {
  if (key.startsWith("<:")) return Number.NEGATIVE_INFINITY;
  if (key.startsWith(">=:")) return Number.POSITIVE_INFINITY;
  return Number(key);
}

function groupRows(
  rows: DatabaseRow[], group: DatabaseGrouping, subgroup: DatabaseGrouping | undefined, values: Record<string, Cells>,
  resolve: ReturnType<typeof resolver>, totals: (rows: DatabaseRow[]) => Cells, today: string, locale: string | undefined, seed = true,
): DatabaseGroup[] {
  const p = resolve.main.props.get(group.propertyId);
  if (!p || p.type === "button") return [];
  const labels = new Map<string, string>();
  const buckets = new Map<string, DatabaseRow[]>();
  const source = p.type === "relation" ? resolve.target(resolve.main, p) : undefined;
  function add(key: string, label: string, row?: DatabaseRow) {
    if (!labels.has(key)) labels.set(key, label);
    let items = buckets.get(key);
    if (!items) { items = []; buckets.set(key, items); }
    if (row) items.push(row);
  }

  if (p.type === "checkbox") {
    add("false", "Unchecked");
    add("true", "Checked");
  } else if (p.type === "verification" && seed) {
    add("verified", VERIFICATION_LABELS.verified);
    add("expired", VERIFICATION_LABELS.expired);
    add("unverified", VERIFICATION_LABELS.unverified);
  } else if (p.type === "status" && group.statusBy === "group" && seed) {
    add("todo", STATUS_GROUP_LABELS.todo);
    add("in_progress", STATUS_GROUP_LABELS.in_progress);
    add("complete", STATUS_GROUP_LABELS.complete);
  } else if (personType(p) && seed && !group.hideEmpty) {
    for (const person of resolve.main.db.people ?? []) add(person.id, person.name);
  } else if (p.type === "relation" && source && seed && !group.hideEmpty) {
    for (const row of source.db.rows) if (!row.archived) add(row.id, rowTitle(source.db, row) || "Untitled");
  } else if (p.options && seed) {
    for (const option of orderedOptions(p)) add(option.id, option.name);
  } else if (p.type === "number" && group.bucket && group.rangeStart !== undefined && group.rangeEnd !== undefined && seed && !group.hideEmpty) {
    const step = group.bucket;
    const count = Math.ceil((group.rangeEnd - group.rangeStart) / step);
    if (count > 0 && count <= 200) {
      for (let idx = 0; idx < count; idx++) {
        const lower = cleanNum(group.rangeStart + idx * step);
        const upper = Math.min(group.rangeEnd, cleanNum(lower + step));
        add(String(lower), formatValue(p, lower, locale) + " – " + formatValue(p, upper, locale));
      }
    }
  }

  for (const row of rows) {
    const value = values[row.id][p.id];
    const raw = row.props[p.id];
    if (p.type === "verification") {
      const status = isVerificationValue(value) ? verificationStatusOf(value, resolve.nowIso) : verificationStatus(raw, resolve.nowIso);
      add(status, VERIFICATION_LABELS[status], row);
    } else if (empty(value)) {
      add("", "No " + p.name, row);
    } else if (dateType(p)) {
      const key = dateGroupKey(plain(dateStart(value)).slice(0, 10), group.interval, today);
      add(key, key, row);
    } else if (p.type === "number" && typeof value === "number" && (group.bucket || group.rangeStart !== undefined || group.rangeEnd !== undefined)) {
      const start = group.rangeStart;
      const end = group.rangeEnd;
      if (start !== undefined && value < start) {
        add("<:" + start, "< " + formatValue(p, start, locale), row);
      } else if (end !== undefined && value >= end) {
        add(">=:" + end, "≥ " + formatValue(p, end, locale), row);
      } else if (group.bucket) {
        const anchor = start ?? 0;
        const step = group.bucket;
        const idx = Math.floor((value - anchor) / step + 1e-12);
        const lower = cleanNum(anchor + idx * step);
        const upper = end !== undefined ? Math.min(end, cleanNum(lower + step)) : cleanNum(lower + step);
        add(String(lower), formatValue(p, lower, locale) + " – " + formatValue(p, upper, locale), row);
      } else {
        add(String(value), formatValue(p, value, locale), row);
      }
    } else if (p.type === "person") {
      if (Array.isArray(raw)) {
        for (const id of raw) add(id, resolve.main.people.get(id)?.name ?? id, row);
      }
    } else if (p.type === "created_by" || p.type === "last_edited_by") {
      const actorId = p.type === "created_by" ? row.createdBy : row.updatedBy;
      if (!actorId) add("", "No " + p.name, row);
      else add(actorId, resolve.main.people.get(actorId)?.name ?? actorId, row);
    } else if (p.type === "multi_select" || p.type === "relation") {
      if (Array.isArray(raw)) raw.forEach((id, i) => add(id, Array.isArray(value) ? plain(value[i]) : id, row));
    } else if (p.type === "status" && group.statusBy === "group") {
      const opt = typeof raw === "string" ? resolve.main.optionObjects.get(p.id)?.get(raw) : undefined;
      const g = opt?.group ?? "todo";
      add(g, STATUS_GROUP_LABELS[g], row);
    } else if (p.type === "status" || p.type === "select") {
      add(plain(raw), plain(value), row);
    } else {
      add(plain(value), formatValue(p, value, locale), row);
    }
  }

  const manual = new Map(group.manual?.map((key, i) => [key, i]));
  const collapsed = new Set(group.collapsed);
  const hidden = new Set(group.hidden);
  const relative = ["Older", "Past week", "Yesterday", "Today", "Tomorrow", "Next week", "Later"];
  const keys = [...buckets.keys()].filter(key => !group.hideEmpty || buckets.get(key)!.length);
  const autoNumberRangeOrder = !group.order && !group.manual?.length
    && p.type === "number" && (group.rangeStart !== undefined || group.rangeEnd !== undefined);
  keys.sort((a, b) => {
    if (!autoNumberRangeOrder && (!group.order || group.order === "manual")) {
      return (manual.get(a) ?? Infinity) - (manual.get(b) ?? Infinity);
    }
    if (!a || !b) return a ? -1 : 1;
    const diff = p.type === "number"
      ? numberBucketSortKey(a) - numberBucketSortKey(b)
      : p.type === "verification"
        ? (VERIFICATION_RANK[a as VerificationStatus] ?? 9) - (VERIFICATION_RANK[b as VerificationStatus] ?? 9)
        : dateType(p) && group.interval === "relative"
          ? relative.indexOf(a) - relative.indexOf(b)
          : compare(labels.get(a), labels.get(b));
    return group.order === "desc" ? -diff : diff;
  });
  // Avoid materializing a Cartesian product of thousands of unrelated empty lanes.
  const subProp = subgroup && resolve.main.props.get(subgroup.propertyId);
  const cardinality = subProp?.type === "relation" ? resolve.target(resolve.main, subProp)?.rows.size : subProp?.options?.length;
  const seedChildren = keys.length * (cardinality ?? 0) <= 50_000;
  return keys.map(key => {
    const members = buckets.get(key)!;
    return {
      key,
      label: labels.get(key)!,
      rows: members,
      count: members.length,
      collapsed: collapsed.has(key),
      hidden: hidden.has(key),
      calculations: totals(members),
      groups: subgroup ? groupRows(members, subgroup, undefined, values, resolve, totals, today, locale, seedChildren) : [],
    };
  });
}

function queryView(db: DatabaseDoc, opts: DatabaseQuery) {
  const { viewId, search, now, all, archived, actor, locale } = opts;
  if (search !== undefined && typeof search !== "string") throw new EtudeError("search must be text");
  if (now !== undefined && !isDatabaseDate(now)) throw new EtudeError("now must be an ISO date");
  if (archived !== undefined && typeof archived !== "boolean") throw new EtudeError("archived must be boolean");
  if (all !== undefined && typeof all !== "boolean") throw new EtudeError("all must be boolean");
  if (actor !== undefined && typeof actor !== "string") throw new EtudeError("actor must be text");
  if (locale !== undefined && typeof locale !== "string") throw new EtudeError("locale must be text");
  const base = db.views.find(v => v.id === (viewId ?? db.activeViewId));
  if (viewId !== undefined && !base) throw new EtudeError("unknown database view", 404);
  const view: DatabaseView = { ...(opts.view ?? (all ? { id: "all", name: "All", layout: "table" } : base ?? db.views[0])) };
  if (opts.filter !== undefined) view.filter = opts.filter;
  if (opts.sorts !== undefined) view.sorts = opts.sorts;
  if (opts.group !== undefined) view.group = opts.group;
  if (opts.subgroup !== undefined) view.subgroup = opts.subgroup;
  if (opts.calculations !== undefined) view.calculations = opts.calculations;
  const checked = checkDatabaseView(view, db.properties);
  if (checked.layout === "board" && !checked.group) {
    const first = db.properties.find(p => p.type === "status") ?? db.properties.find(p => p.type === "select");
    if (first) checked.group = { propertyId: first.id };
  }
  return checked;
}

function activeSubitemIds(db: DatabaseDoc, activeRows: readonly DatabaseRow[]): Set<string> {
  const sub = db.subitems;
  const out = new Set<string>();
  if (!sub?.enabled) return out;
  const activeSet = new Set(activeRows.map(r => r.id));
  for (const row of activeRows) {
    const parent = Array.isArray(row.props[sub.parentPropertyId]) ? (row.props[sub.parentPropertyId] as string[])[0] : undefined;
    if (parent && parent !== row.id && activeSet.has(parent)) out.add(row.id);
    const children = Array.isArray(row.props[sub.childPropertyId]) ? (row.props[sub.childPropertyId] as string[]) : [];
    for (const childId of children) {
      if (childId !== row.id && activeSet.has(childId)) out.add(childId);
    }
  }
  return out;
}

export function queryDatabase(db: DatabaseDoc, opts: DatabaseQuery = {}): DatabaseResult {
  const view = queryView(db, opts);
  const clock = opts.now ? new Date(time(opts.now)) : new Date();
  const today = opts.now?.slice(0, 10) ?? [clock.getFullYear(), pad(clock.getMonth() + 1), pad(clock.getDate())].join("-");
  const search = fold(opts.search).trim();
  const locale = opts.locale;
  const resolve = resolver(db, opts.databases, clock, today);
  const values: DatabaseResult["values"] = {};
  const errors: DatabaseResult["errors"] = {};
  const activeRows = db.rows.filter(row => row.archived === !!opts.archived);

  const rowCells = new Map<string, Cells>();
  const rowErrors = new Map<string, Record<string, FormulaError>>();
  for (const row of activeRows) {
    const cells: Cells = {};
    const diagnostics: Record<string, FormulaError> = {};
    for (const p of db.properties) {
      const { value, error } = resolve.read(resolve.main, row, p);
      cells[p.id] = value;
      if (error) diagnostics[p.id] = error;
    }
    rowCells.set(row.id, cells);
    if (Object.keys(diagnostics).length) rowErrors.set(row.id, diagnostics);
  }

  const rowMatches = (row: DatabaseRow): boolean => {
    const cells = rowCells.get(row.id)!;
    if (view.filter && !matches(view.filter, resolve.main, row, (p) => cells[p.id], today, opts.actor, resolve.nowIso)) return false;
    if (
      search
      && !db.properties.some(p => p.type !== "button" && (fold(formatValue(p, cells[p.id], locale)).includes(search) || fold(cells[p.id]).includes(search)))
      && !fold(databaseDocText(row.doc)).includes(search)
    ) return false;
    return true;
  };

  const rows: DatabaseRow[] = [];
  const scope = db.subitems?.enabled ? view.subtasks?.filterScope : undefined;
  if (scope === "parents_only") {
    const subIds = activeSubitemIds(db, activeRows);
    const passingRoots: string[] = [];
    for (const row of activeRows) {
      if (!subIds.has(row.id) && rowMatches(row)) passingRoots.push(row.id);
    }
    const allowed = new Set<string>(passingRoots);
    for (const desc of subitemDescendants(db, passingRoots)) allowed.add(desc);
    for (const row of activeRows) {
      if (!allowed.has(row.id)) continue;
      rows.push(row);
      values[row.id] = rowCells.get(row.id)!;
      const diag = rowErrors.get(row.id);
      if (diag) errors[row.id] = diag;
    }
  } else if (scope === "subitems_only") {
    const subIds = activeSubitemIds(db, activeRows);
    for (const row of activeRows) {
      if (!subIds.has(row.id) || !rowMatches(row)) continue;
      rows.push(row);
      values[row.id] = rowCells.get(row.id)!;
      const diag = rowErrors.get(row.id);
      if (diag) errors[row.id] = diag;
    }
  } else {
    for (const row of activeRows) {
      if (!rowMatches(row)) continue;
      rows.push(row);
      values[row.id] = rowCells.get(row.id)!;
      const diag = rowErrors.get(row.id);
      if (diag) errors[row.id] = diag;
    }
  }

  sortRows(rows, resolve.main, values, view.sorts, resolve.nowIso);
  const calculations = Object.entries(view.calculations ?? {}).filter(([, op]) => op !== "none");
  const totals = (items: DatabaseRow[]) => Object.fromEntries(
    calculations.map(([id, op]) => [id, aggregate(items.map(row => values[row.id][id]), op, resolve.main.props.get(id))]),
  );
  const groups = view.group ? groupRows(rows, view.group, view.subgroup, values, resolve, totals, today, locale) : [];

  const result: DatabaseResult = { rows, values, errors, groups, calculations: totals(rows) };

  const enabledColors = view.conditionalColors?.filter(r => r.enabled);
  if (enabledColors?.length) {
    const matchFn = (f: DatabaseFilter, row: DatabaseRow, rowValues: Record<string, unknown>) =>
      matches(f, resolve.main, row, (p) => rowValues[p.id], today, opts.actor, resolve.nowIso);
    const hasRowRules = enabledColors.some(r => (r.scope ?? "row") === "row");
    const cellRules = enabledColors.filter(r => r.scope === "cell");
    const cellPropIds = cellRules.some(r => !r.propertyId)
      ? db.properties.map(p => p.id)
      : [...new Set(cellRules.map(r => r.propertyId!).filter(Boolean))];
    const rowColors: Record<string, string> = {};
    const cellColors: Record<string, Record<string, string>> = {};
    for (const row of rows) {
      const cells = values[row.id];
      if (hasRowRules) {
        const color = resolveConditionalColor(db, view, row, cells, undefined, matchFn);
        if (color) rowColors[row.id] = color;
      }
      if (cellPropIds.length) {
        for (const propId of cellPropIds) {
          const color = resolveConditionalColor(db, view, row, cells, propId, matchFn);
          if (color) {
            if (!cellColors[row.id]) cellColors[row.id] = {};
            cellColors[row.id][propId] = color;
          }
        }
      }
    }
    if (Object.keys(rowColors).length) result.rowColors = rowColors;
    if (Object.keys(cellColors).length) result.cellColors = cellColors;
  }

  return result;
}

export type FilterMatcher = (filter: DatabaseFilter, row: DatabaseRow, rowValues: Record<string, unknown>) => boolean;

export function resolveConditionalColor(
  db: DatabaseDoc,
  view: DatabaseView,
  row: DatabaseRow,
  rowValues: Record<string, unknown>,
  propId?: string,
  matchFilter?: FilterMatcher,
  opts?: FilterEvalOptions,
): string | null {
  const rules = view.conditionalColors;
  if (!rules?.length) return null;
  const wantCell = propId !== undefined;
  let fallbackMatcher: ((filter: DatabaseFilter, r: DatabaseRow, vals?: Record<string, unknown>) => boolean) | undefined;
  const evalFilter = (filter: DatabaseFilter) => {
    if (matchFilter) return matchFilter(filter, row, rowValues);
    if (!fallbackMatcher) fallbackMatcher = createFilterMatcher(db, opts);
    return fallbackMatcher(filter, row, rowValues);
  };
  for (const rule of rules) {
    if (!rule.enabled) continue;
    const scope = rule.scope ?? "row";
    if (wantCell) {
      if (scope !== "cell") continue;
      if (rule.propertyId && rule.propertyId !== propId) continue;
    } else if (scope !== "row") {
      continue;
    }
    if (rule.matchOptionColors) {
      const targetId = rule.propertyId ?? propId;
      const prop = targetId ? db.properties.find((p) => p.id === targetId) : undefined;
      if (prop?.options) {
        const raw = row.props[prop.id];
        const firstId = Array.isArray(raw) ? raw[0] : raw;
        const opt = prop.options.find((o) => o.id === firstId);
        if (opt?.color) return opt.color;
      }
      continue;
    }
    if (rule.filter) {
      if (evalFilter(rule.filter)) return rule.color;
    } else {
      return rule.color;
    }
  }
  return null;
}
