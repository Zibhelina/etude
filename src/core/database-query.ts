// Shared by Notebook, CSV, the browser worker and the server. One evaluation per
// reachable row/property per query, including cells reached through other notes.
import {
  checkDatabaseView, isDatabaseDate, rowTitle, uniqueLabel, type Aggregation, type DatabaseDate, type DatabaseDoc, type DatabaseFilter,
  type DatabaseGrouping, type DatabaseProperty, type DatabaseRow, type DatabaseView,
} from "./database.ts";
import { evaluateFormula, parseFormula, type FormulaError } from "./database-formula.ts";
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
}
type Cells = Record<string, unknown>;
export interface DatabaseGroup {
  key: string;
  label: string;
  rows: DatabaseRow[];
  count: number;
  calculations: Cells;
  groups: DatabaseGroup[];
  collapsed: boolean;
}
export interface DatabaseResult {
  rows: DatabaseRow[];
  values: Record<string, Cells>;
  errors: Record<string, Record<string, FormulaError>>;
  groups: DatabaseGroup[];
  calculations: Cells;
}

const empty = (v: unknown): boolean => v == null || v === "" || (Array.isArray(v) && !v.length);
function isRange(v: unknown): v is DatabaseDate {
  return typeof v === "object" && v !== null && "start" in v && typeof v.start === "string";
}
const dateStart = (v: unknown) => isRange(v) ? v.start : v;
// Floating timestamps are wall times. Parse without the host's daylight-saving offset.
const time = (v: string) => Date.parse(v.includes("T") && !/(Z|[+-]\d\d:\d\d)$/.test(v) ? v + "Z" : v);
const plain = (v: unknown): string => isRange(v) ? v.start + (v.end ? " → " + v.end : "") : Array.isArray(v) ? v.map(plain).join(", ") : String(v ?? "");
const fold = (v: unknown) => plain(v).normalize("NFC").toLowerCase();
const cash = new Map<string, Intl.NumberFormat>();
const number = new Intl.NumberFormat("en-US", { maximumFractionDigits: 8 });
const integer = new Intl.NumberFormat("en-US", { maximumFractionDigits: 0 });

export function formatValue(prop: DatabaseProperty, value: unknown): string {
  if (typeof value !== "number") return plain(value);
  if (prop.format === "currency") {
    const currency = prop.currency ?? "USD";
    let format = cash.get(currency);
    if (!format) {
      format = new Intl.NumberFormat("en-US", { style: "currency", currency });
      cash.set(currency, format);
    }
    return format.format(value);
  }
  if (prop.format === "integer") return integer.format(value);
  if (prop.format === "percent" || prop.aggregation?.startsWith("percent_")) return number.format(value) + "%";
  return number.format(value);
}

/** Empty cells participate in row counts. Multi-value cells contribute each of their values once to count_values. */
export function aggregate(values: readonly unknown[], op: Aggregation): unknown {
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
  }
  const all = populated.flat().filter(v => !empty(v));
  switch (op) {
    case "show_original": return all;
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
  return { db, rows, props, options, property, formulas, cycles };
}
type Index = ReturnType<typeof indexDatabase>;
type Cell = { value: unknown; error?: FormulaError };
function invalid(error: string, pos = 0): Cell {
  return { value: error === "#CYCLE!" ? error : "#ERROR!", error: { ok: false, error, pos } };
}
function resolver(doc: DatabaseDoc, databases: DatabaseQuery["databases"], now: Date, today: string) {
  const main = indexDatabase(doc);
  const indexes = new Map([[doc, main]]);
  function target(index: Index, relation: DatabaseProperty): Index | undefined {
    const id = relation.databaseId;
    if (!id || id === "self") return index;
    const db = databases && Object.hasOwn(databases, id) ? databases[id] : undefined;
    if (!db) return;
    if (!indexes.has(db)) indexes.set(db, indexDatabase(db));
    return indexes.get(db);
  }

  const pending = invalid("#CYCLE!");
  const memo = new Map<DatabaseRow, Map<DatabaseProperty, Cell>>();
  function read(index: Index, row: DatabaseRow, prop: DatabaseProperty, depth = 0): Cell {
    if (prop.type !== "rollup" && prop.type !== "formula") return calculate(index, row, prop, depth);
    let cache = memo.get(row);
    if (!cache) { cache = new Map(); memo.set(row, cache); }
    const hit = cache.get(prop);
    if (hit) return hit;
    if (depth > 128) return invalid("Too many linked calculations");
    cache.set(prop, pending);
    const result = calculate(index, row, prop, depth);
    cache.set(prop, result);
    return result;
  }

  function calculate(index: Index, row: DatabaseRow, p: DatabaseProperty, depth: number): Cell {
    const raw = row.props[p.id] ?? null;
    const ids = Array.isArray(raw) ? raw : [];
    switch (p.type) {
      case "created_time": return { value: row.created };
      case "last_edited_time": return { value: row.updated };
      case "unique_id": return { value: uniqueLabel(p, row) };
      case "checkbox": return { value: raw === true };
      case "select": case "status": return { value: raw == null ? null : index.options.get(p.id)?.get(String(raw)) ?? raw };
      case "multi_select": return { value: ids.map(id => index.options.get(p.id)?.get(id) ?? id) };
      case "relation": {
        const other = target(index, p);
        return { value: ids.map(id => {
          const related = other?.rows.get(id);
          return other && related ? rowTitle(other.db, related) || "Untitled" : id;
        }) };
      }
      case "formula": {
        if (index.cycles.has(p.id)) return pending;
        const result = evaluateFormula(index.formulas.get(p.id)!, name => {
          const dependency = index.property(name);
          if (!dependency) return undefined;
          const cell = read(index, row, dependency, depth + 1);
          if (cell.error) throw new Error(cell.error.error);
          return cell.value;
        }, now, today);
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
            const cell = read(other, linked, property, depth + 1);
            if (cell.error) return cell;
            // Chains of show_original rollups can fan out exponentially even without cycles.
            elements += Array.isArray(cell.value) ? cell.value.length : 1;
            if (elements > 65_536) return invalid("Too many values in this rollup");
            values.push(cell.value);
          }
        }
        return { value: aggregate(values, p.aggregation ?? "show_original") };
      }
      default: return { value: raw };
    }
  }
  return { main, target, read };
}

const dayMs = 86_400_000;
const dayNumber = (day: string) => Date.parse(day.slice(0, 10)) / dayMs;
const pad = (n: number) => String(n).padStart(2, "0");
function within(date: string, unit: unknown, today: string): boolean {
  const diff = dayNumber(date) - dayNumber(today);
  switch (unit) {
    case "today": return diff === 0;
    case "yesterday": return diff === -1;
    case "tomorrow": return diff === 1;
    case "past_week": return diff >= -7 && diff <= 0;
    case "next_week": return diff <= 7 && diff >= 0;
    case "past_month": case "next_month": {
      const boundary = new Date(today);
      const delta = unit === "past_month" ? -1 : 1;
      boundary.setUTCMonth(boundary.getUTCMonth() + delta, 1);
      const end = new Date(boundary);
      end.setUTCMonth(end.getUTCMonth() + 1, 0);
      boundary.setUTCDate(Math.min(Number(today.slice(8)), end.getUTCDate()));
      return diff * delta >= 0 && diff * delta <= (boundary.getTime() / dayMs - dayNumber(today)) * delta;
    }
    default: return false;
  }
}
const collator = new Intl.Collator("en", { numeric: true, sensitivity: "base" });
const dateType = (p: DatabaseProperty) => p.type === "date" || p.type === "created_time" || p.type === "last_edited_time";
function compare(a: unknown, b: unknown): number {
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "boolean" && typeof b === "boolean") return Number(a) - Number(b);
  return collator.compare(plain(a), plain(b));
}

function matches(filter: DatabaseFilter, index: Index, row: DatabaseRow, cells: Cells, today: string): boolean {
  if ("rules" in filter) {
    const test = (f: DatabaseFilter) => matches(f, index, row, cells, today);
    return !filter.rules.length || (filter.op === "and" ? filter.rules.every(test) : filter.rules.some(test));
  }
  const { propertyId, operator: op, value: expected } = filter;
  const p = index.props.get(propertyId);
  if (!p) return false;
  const value = cells[p.id];
  if (op === "is_empty" || op === "is_not_empty") return empty(value) === (op === "is_empty");
  if (op === "is_checked" || op === "is_unchecked") return value === (op === "is_checked");
  const a = dateStart(value), b = dateStart(expected);
  if (op === "is_within") return isDatabaseDate(a) && within(a, expected, today);
  const raw = row.props[p.id];
  const actual = Array.isArray(value) ? value : [value];
  const originals: unknown[] = Array.isArray(raw) ? raw : [raw];
  const mapped = p.type === "relation" || p.type === "multi_select" || p.type === "select" || p.type === "status";
  const contains = (v: unknown) => mapped && originals.includes(v) || actual.some(x => fold(x) === fold(v));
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

const statusOrder = ["todo", "in_progress", "complete"];
function orderedOptions(p: DatabaseProperty) {
  const options = p.options ?? [];
  return p.type === "status" ? options.toSorted((a, b) => statusOrder.indexOf(a.group ?? "todo") - statusOrder.indexOf(b.group ?? "todo")) : options;
}
function sortRows(rows: DatabaseRow[], main: Index, values: Record<string, Cells>, sorts: DatabaseView["sorts"]) {
  const keys = (sorts ?? []).flatMap(s => {
    const p = main.props.get(s.propertyId);
    if (!p) return [];
    const options = new Map(orderedOptions(p).map((o, i) => [o.id, i]));
    const get = (row: DatabaseRow) => {
      const v = values[row.id][p.id];
      if (empty(v)) return null;
      if (p.type === "unique_id") return row.uniqueId;
      if (dateType(p)) return time(plain(dateStart(v)));
      if (p.type === "select" || p.type === "status") return options.get(String(row.props[p.id])) ?? null;
      if (p.type === "multi_select") {
        const tags = row.props[p.id];
        if (Array.isArray(tags)) return tags.map(id => options.get(id) ?? options.size).join(",");
      }
      return v;
    };
    return [{ get, direction: s.direction === "desc" ? -1 : 1 }];
  });
  rows.sort((a, b) => {
    for (const { get, direction } of keys) {
      const x = get(a), y = get(b);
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

function dateGroup(day: string, interval: DatabaseGrouping["interval"], today: string) {
  switch (interval) {
    case "year": return day.slice(0, 4);
    case "month": return day.slice(0, 7);
    case "week": {
      const d = new Date(day);
      d.setUTCDate(d.getUTCDate() - (d.getUTCDay() + 6) % 7);
      return d.toISOString().slice(0, 10);
    }
    case "relative": {
      const n = dayNumber(day) - dayNumber(today);
      return n < -7 ? "Older" : n < -1 ? "Past week" : n === -1 ? "Yesterday" : n === 0 ? "Today" : n === 1 ? "Tomorrow" : n <= 7 ? "Next week" : "Later";
    }
    default: return day;
  }
}

function groupRows(
  rows: DatabaseRow[], group: DatabaseGrouping, subgroup: DatabaseGrouping | undefined, values: Record<string, Cells>,
  resolve: ReturnType<typeof resolver>, totals: (rows: DatabaseRow[]) => Cells, today: string, seed = true,
): DatabaseGroup[] {
  const p = resolve.main.props.get(group.propertyId)!;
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
  } else if (p.type === "relation" && source && seed && !group.hideEmpty) {
    for (const row of source.db.rows) if (!row.archived) add(row.id, rowTitle(source.db, row) || "Untitled");
  } else if (p.options && seed) {
    for (const option of orderedOptions(p)) add(option.id, option.name);
  }

  for (const row of rows) {
    const value = values[row.id][p.id];
    const raw = row.props[p.id];
    if (empty(value)) add("", "No " + p.name, row);
    else if (dateType(p)) {
      const key = dateGroup(plain(dateStart(value)).slice(0, 10), group.interval, today);
      add(key, key, row);
    } else if (p.type === "number" && typeof value === "number" && group.bucket) {
      const lower = Math.floor(value / group.bucket) * group.bucket;
      add(String(lower), formatValue(p, lower) + " – " + formatValue(p, lower + group.bucket), row);
    } else if (p.type === "multi_select" || p.type === "relation") {
      if (Array.isArray(raw)) raw.forEach((id, i) => add(id, Array.isArray(value) ? plain(value[i]) : id, row));
    } else if (p.type === "status" || p.type === "select") {
      add(plain(raw), plain(value), row);
    } else add(plain(value), formatValue(p, value), row);
  }

  const manual = new Map(group.manual?.map((key, i) => [key, i]));
  const collapsed = new Set(group.collapsed);
  const relative = ["Older", "Past week", "Yesterday", "Today", "Tomorrow", "Next week", "Later"];
  const keys = [...buckets.keys()].filter(key => !group.hideEmpty || buckets.get(key)!.length);
  keys.sort((a, b) => {
    if (!group.order || group.order === "manual") return (manual.get(a) ?? Infinity) - (manual.get(b) ?? Infinity);
    if (!a || !b) return a ? -1 : 1;
    const diff = p.type === "number" ? Number(a) - Number(b) : dateType(p) && group.interval === "relative"
      ? relative.indexOf(a) - relative.indexOf(b) : compare(labels.get(a), labels.get(b));
    return group.order === "asc" ? diff : -diff;
  });
  // Avoid materializing a Cartesian product of thousands of unrelated empty lanes.
  const subProp = subgroup && resolve.main.props.get(subgroup.propertyId);
  const cardinality = subProp?.type === "relation" ? resolve.target(resolve.main, subProp)?.rows.size : subProp?.options?.length;
  const seedChildren = keys.length * (cardinality ?? 0) <= 50_000;
  return keys.map(key => {
    const members = buckets.get(key)!;
    return {
      key, label: labels.get(key)!, rows: members, count: members.length, collapsed: collapsed.has(key),
      calculations: totals(members),
      groups: subgroup ? groupRows(members, subgroup, undefined, values, resolve, totals, today, seedChildren) : [],
    };
  });
}

function queryView(db: DatabaseDoc, opts: DatabaseQuery) {
  const { viewId, search, now, all, archived } = opts;
  if (search !== undefined && typeof search !== "string") throw new EtudeError("search must be text");
  if (now !== undefined && !isDatabaseDate(now)) throw new EtudeError("now must be an ISO date");
  if (archived !== undefined && typeof archived !== "boolean") throw new EtudeError("archived must be boolean");
  if (all !== undefined && typeof all !== "boolean") throw new EtudeError("all must be boolean");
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

export function queryDatabase(db: DatabaseDoc, opts: DatabaseQuery = {}): DatabaseResult {
  const view = queryView(db, opts);
  const clock = opts.now ? new Date(time(opts.now)) : new Date();
  const today = opts.now?.slice(0, 10) ?? [clock.getFullYear(), pad(clock.getMonth() + 1), pad(clock.getDate())].join("-");
  const search = fold(opts.search).trim();
  const resolve = resolver(db, opts.databases, clock, today);
  const values: DatabaseResult["values"] = {};
  const errors: DatabaseResult["errors"] = {};
  const rows: DatabaseRow[] = [];
  for (const row of db.rows) {
    if (row.archived !== !!opts.archived) continue;
    const cells: Cells = {};
    const diagnostics: Record<string, FormulaError> = {};
    for (const p of db.properties) {
      const { value, error } = resolve.read(resolve.main, row, p);
      cells[p.id] = value;
      if (error) diagnostics[p.id] = error;
    }
    if (view.filter && !matches(view.filter, resolve.main, row, cells, today)) continue;
    if (search && !db.properties.some(p => fold(formatValue(p, cells[p.id])).includes(search) || fold(cells[p.id]).includes(search)) && !fold(databaseDocText(row.doc)).includes(search)) continue;
    rows.push(row);
    values[row.id] = cells;
    if (Object.keys(diagnostics).length) errors[row.id] = diagnostics;
  }
  sortRows(rows, resolve.main, values, view.sorts);
  const calculations = Object.entries(view.calculations ?? {}).filter(([, op]) => op !== "none");
  const totals = (items: DatabaseRow[]) => Object.fromEntries(calculations.map(([id, op]) => [id, aggregate(items.map(row => values[row.id][id]), op)]));
  const groups = view.group ? groupRows(rows, view.group, view.subgroup, values, resolve, totals, today) : [];
  return { rows, values, errors, groups, calculations: totals(rows) };
}
