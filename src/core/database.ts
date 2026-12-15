// A database travels as one note scene. Only source values live in rows; views derive their own results.
import { EtudeError } from "./errors.ts";
import type { DocNode } from "./notes-md.ts";
import { renameFormulaProperty } from "./database-formula.ts";

export const PROPERTY_TYPES = [
  "title", "text", "number", "select", "multi_select", "status", "checkbox", "date", "url", "email", "phone",
  "files", "relation", "rollup", "formula", "created_time", "last_edited_time", "unique_id",
] as const;
export const AGGREGATIONS = [
  "none", "show_original", "count_all", "count_values", "count_unique", "count_empty", "count_not_empty",
  "percent_empty", "percent_not_empty", "sum", "average", "median", "min", "max", "range", "checked",
  "unchecked", "percent_checked", "earliest_date", "latest_date", "date_range",
] as const;
export const LAYOUTS = ["table", "board", "gallery", "list", "calendar", "timeline"] as const;
export const STARTERS = ["blank", "tasks", "study", "reading", "habit"] as const;
export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type Aggregation = (typeof AGGREGATIONS)[number];
export type DatabaseLayout = (typeof LAYOUTS)[number];
export type DatabaseStarter = (typeof STARTERS)[number];

export interface DatabaseDate { start: string; end?: string; includeTime?: boolean }
export type CellValue = string | number | boolean | null | string[] | DatabaseDate;
export interface DatabaseOption {
  id: string;
  name: string;
  color: string;
  group?: "todo" | "in_progress" | "complete";
}
export interface DatabaseProperty {
  id: string;
  name: string;
  type: PropertyType;
  options?: DatabaseOption[];
  format?: "number" | "integer" | "percent" | "currency";
  currency?: "USD" | "EUR" | "BRL" | "CAD" | "GBP";
  display?: "number" | "bar" | "ring";
  max?: number;
  color?: string;
  showNumber?: boolean;
  wrap?: boolean;
  prefix?: string;
  formula?: string;
  databaseId?: string;
  inverseId?: string;
  inverseName?: string;
  relationId?: string;
  targetId?: string;
  aggregation?: Aggregation;
}
interface RowPage {
  id: string;
  icon: string | null;
  cover: string | null;
  props: Record<string, CellValue>;
  doc: DocNode;
}
export interface DatabaseRow extends RowPage {
  archived: boolean;
  created: string;
  updated: string;
  order: number;
  uniqueId: number;
}
export interface DatabaseTemplate extends RowPage { name: string; isDefault?: boolean }
export type DatabaseFilter =
  | { op: "and" | "or"; rules: DatabaseFilter[] }
  | { propertyId: string; operator: string; value?: CellValue };
export interface DatabaseGrouping {
  propertyId: string;
  order?: "asc" | "desc" | "manual";
  manual?: string[];
  collapsed?: string[];
  hideEmpty?: boolean;
  interval?: "day" | "week" | "month" | "year" | "relative";
  bucket?: number;
}
export interface DatabaseView {
  id: string;
  name: string;
  layout: DatabaseLayout;
  hidden?: string[];
  propertyOrder?: string[];
  widths?: Record<string, number>;
  filter?: DatabaseFilter;
  sorts?: { propertyId: string; direction: "asc" | "desc" }[];
  group?: DatabaseGrouping;
  subgroup?: DatabaseGrouping;
  calculations?: Record<string, Aggregation>;
  wrap?: boolean;
  preview?: "none" | "cover" | "content" | "files";
  fit?: "contain" | "cover";
  size?: "small" | "medium" | "large";
  dateId?: string;
  endDateId?: string;
  calendar?: "month" | "week";
  zoom?: "day" | "week" | "month" | "quarter" | "year";
  rail?: boolean;
}
export interface DatabaseDoc {
  type: "database";
  version: 1;
  description: string;
  properties: DatabaseProperty[];
  rows: DatabaseRow[];
  views: DatabaseView[];
  templates: DatabaseTemplate[];
  activeViewId?: string;
  locked?: boolean;
  nextUniqueId: number;
}

export const databaseId = (): string => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
export const isComputed = (type: PropertyType) => ["formula", "rollup", "created_time", "last_edited_time", "unique_id"].includes(type);
export const rowTitle = (db: DatabaseDoc, row: DatabaseRow) => String(row.props[db.properties.find((p) => p.type === "title")!.id] ?? "");
const option = (id: string, name: string, color: string, group?: DatabaseOption["group"]): DatabaseOption => ({ id, name, color, ...(group && { group }) });
const statuses = () => [
  option("todo", "To do", "grey", "todo"), option("doing", "In progress", "blue", "in_progress"), option("done", "Complete", "green", "complete"),
];

export function emptyDatabase(starter: DatabaseStarter = "blank"): DatabaseDoc {
  const properties: DatabaseProperty[] = [{ id: "title", type: "title", name: "Title" }];
  const status: DatabaseProperty = { id: "status", type: "status", name: "Status", options: statuses() };
  const date = (id: string, name: string): DatabaseProperty => ({ id, type: "date", name });
  const text = (id: string, name: string): DatabaseProperty => ({ id, type: "text", name });
  const choices = (id: string, name: string, labels: string[]): DatabaseProperty => ({
    id, type: "select", name, options: labels.map((label, i) => option(label.toLowerCase(), label, ["green", "gold", "red", "blue"][i])),
  });
  const notes = { ...text("notes", "Notes"), wrap: true };
  switch (starter) {
    case "blank":
      properties.push(status, { id: "tags", name: "Tags", type: "multi_select", options: [] }, date("date", "Date"));
      break;
    case "tasks":
      properties.push(status, choices("priority", "Priority", ["Low", "Medium", "High"]), date("due", "Due date"),
        { id: "progress", type: "number", name: "Progress", format: "percent", display: "bar", max: 100 },
        { id: "estimate", type: "number", name: "Estimate" }, { id: "done", type: "checkbox", name: "Done" }, notes);
      break;
    case "study":
      properties.push(text("course", "Course"), status, date("exam", "Exam date"),
        { id: "mastery", type: "number", name: "Mastery", format: "percent", display: "ring", max: 100 },
        choices("difficulty", "Difficulty", ["Easy", "Moderate", "Hard"]), notes, { id: "resources", name: "Resources", type: "url" });
      break;
    case "reading":
      properties.push(text("author", "Author"), choices("type", "Type", ["Book", "Article", "Video", "Podcast"]), status,
        { id: "rating", type: "number", name: "Rating", format: "integer", max: 5 }, date("finished", "Finished date"),
        { id: "url", type: "url", name: "URL" }, notes);
      break;
    case "habit":
      properties.push(status, choices("category", "Category", ["Trial", "Control"]), { id: "score", name: "Score", type: "number" },
        date("date", "Date"), { id: "baseline", name: "Baseline", type: "number" },
        { id: "delta", name: "Delta", type: "formula", formula: 'if(empty(prop("score")), null, prop("score") - coalesce(prop("baseline"), 0))' }, text("findings", "Findings"));
      break;
    default:
      throw new EtudeError(`choose a database starter: ${STARTERS.join(", ")}`);
  }
  const views: DatabaseView[] = LAYOUTS.map((layout) => ({
    id: layout, name: layout[0].toUpperCase() + layout.slice(1), layout,
    ...(layout === "board" && { group: { propertyId: status.id } }),
    ...(layout === "gallery" && { preview: "content" }),
    ...(layout === "calendar" || layout === "timeline" ? { dateId: properties.find((p) => p.type === "date")!.id } : {}),
    ...(["board", "gallery", "list", "timeline"].includes(layout) && { hidden: properties.slice(4).map((p) => p.id) }),
  }));
  return { type: "database", version: 1, description: "", properties, rows: [], views, templates: [], activeViewId: views[0].id, nextUniqueId: 1 };
}

const now = () => new Date().toISOString();
const blankPage = (): DocNode => ({ type: "doc", content: [] });
const ID = /^[a-zA-Z0-9_-]{1,128}$/;
const MAX_ROWS = 50_000;
const MEDIA = /^files\/[0-9a-f]{64}\.[a-zA-Z0-9]{1,10}$/;
const COLOR = /^(?:[a-zA-Z][\w-]{0,40}|#(?:[a-fA-F0-9]{3}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8}))$/;
const DAY_OR_TIME = /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)?)?$/;
export function isDatabaseDate(x: unknown): x is string {
  if (typeof x !== "string" || !DAY_OR_TIME.test(x) || !Number.isFinite(Date.parse(x))) return false;
  return new Date(x.slice(0, 10)).toISOString().slice(0, 10) === x.slice(0, 10);
}
function fail(message: string): never { throw new EtudeError(message); }
function record(x: unknown, what: string): Record<string, unknown> {
  if (!x || typeof x !== "object" || Array.isArray(x)) fail(`${what} must be an object`);
  return x as Record<string, unknown>;
}
function list(x: unknown, what: string, limit = 5000): unknown[] {
  if (!Array.isArray(x)) fail(`${what} must be a list`);
  if (x.length > limit) throw new EtudeError(`at most ${limit} ${what}`, 413);
  return x;
}
function string(x: unknown, what: string, limit = 100_000): string {
  if (typeof x !== "string" || x.includes("\0") || x.length > limit) fail(`${what} must be text up to ${limit} characters`);
  return x;
}
function nameOf(x: unknown, what: string): string {
  return string(x, what, 256).trim() || fail(`${what} cannot be empty`);
}
function idOf(x: unknown): string {
  if (typeof x !== "string" || !ID.test(x) || Object.hasOwn(Object.prototype, x) || x === "prototype") fail("invalid database identifier");
  return x;
}
function unique<T extends { id: string; name?: string }>(a: T[], what: string, names = true): T[] {
  const ids = new Set<string>(), seen = new Set<string>();
  for (const item of a) {
    const name = item.name?.toLowerCase();
    if (ids.has(item.id)) fail(`duplicate ${what} id "${item.id}"`);
    if (names && name && seen.has(name)) fail(`duplicate ${what} name "${item.name}"`);
    ids.add(item.id);
    if (name) seen.add(name);
  }
  return a;
}
function oneOf<const T extends string>(x: unknown, values: readonly T[], what: string): T {
  const value = values.find((v) => v === x);
  if (value === undefined) fail(`${what} must be one of ${values.join(", ")}`);
  return value;
}
const bool = (x: unknown): boolean => typeof x === "boolean" ? x : fail("expected true or false");
const finite = (x: unknown): number => typeof x === "number" && Number.isFinite(x) ? x : fail("expected a finite number");
const positive = (x: unknown) => finite(x) > 0 ? Number(x) : fail("expected a positive number");
const counter = (x: unknown) => Number.isSafeInteger(x) && positive(x) < Number.MAX_SAFE_INTEGER ? Number(x) : fail("invalid database counter");
const colorOf = (x: unknown) => typeof x === "string" && COLOR.test(x) ? x : fail("expected a color name or hex color");
function coverOf(x: unknown): string | null {
  if (!x) return null;
  const s = string(x, "cover", 500);
  if (MEDIA.test(s) || COLOR.test(s) || /^(?:linear|radial)-gradient\([a-zA-Z0-9#.,%() /-]+\)$/.test(s) && !/url\s*\(/i.test(s)) return s;
  return fail("expected a cover color, gradient or collection media file");
}
function propertyOf(raw: unknown): DatabaseProperty {
  const p = record(raw, "database property");
  const out: DatabaseProperty = { id: idOf(p.id), name: nameOf(p.name, "property name"), type: oneOf(p.type, PROPERTY_TYPES, "property type") };
  if (p.wrap !== undefined) out.wrap = bool(p.wrap);
  switch (out.type) {
    case "status":
    case "select":
    case "multi_select": {
      const options = p.options === undefined ? (out.type === "status" ? statuses() : []) : list(p.options, "options");
      out.options = unique(options.map((rawOption) => {
        const o = record(rawOption, "option");
        return option(idOf(o.id), nameOf(o.name, "option name"), colorOf(o.color ?? "grey"),
          out.type === "status" ? oneOf(o.group ?? "todo", ["todo", "in_progress", "complete"], "status group") : undefined);
      }), "option");
      break;
    }
    case "number":
      if (p.format !== undefined) out.format = oneOf(p.format, ["number", "integer", "percent", "currency"], "number format");
      if (p.currency !== undefined) out.currency = oneOf(p.currency, ["USD", "EUR", "BRL", "CAD", "GBP"], "currency");
      if (p.display !== undefined) out.display = oneOf(p.display, ["number", "bar", "ring"], "display");
      if (p.max !== undefined) out.max = positive(p.max);
      if (p.color !== undefined) out.color = colorOf(p.color);
      if (p.showNumber !== undefined) out.showNumber = bool(p.showNumber);
      break;
    case "relation":
      if (p.databaseId) out.databaseId = string(p.databaseId, "relation target", 4096);
      if (p.inverseId) out.inverseId = idOf(p.inverseId);
      if (p.inverseName) out.inverseName = nameOf(p.inverseName, "inverse name");
      break;
    case "rollup":
      if (p.relationId) out.relationId = idOf(p.relationId);
      if (p.targetId) out.targetId = idOf(p.targetId);
      if (p.aggregation !== undefined) out.aggregation = oneOf(p.aggregation, AGGREGATIONS, "rollup calculation");
      break;
    case "formula":
      if (p.formula !== undefined) out.formula = string(p.formula, "formula", 16_384);
      break;
    case "unique_id":
      if (p.prefix !== undefined) out.prefix = string(p.prefix, "ID prefix", 64);
      break;
  }
  return out;
}

function dateOf(raw: unknown): DatabaseDate {
  const obj = typeof raw === "string" ? { start: raw } : record(raw, "date");
  const { start, end, includeTime } = obj;
  if (!isDatabaseDate(start) || (end != null && end !== "" && !isDatabaseDate(end))) fail("dates must be valid YYYY-MM-DD or ISO datetimes");
  const out: DatabaseDate = { start };
  if (end) {
    // A floating datetime has the same ordering on every device, including during a DST transition.
    const time = (s: string) => Date.parse(s.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s + "Z" : s);
    if (time(end) < time(start)) fail("date range ends before it starts");
    out.end = end;
  }
  if (includeTime !== undefined) out.includeTime = bool(includeTime);
  return out;
}

function optionMap(p: DatabaseProperty) {
  const ids = new Set(p.options?.map((o) => o.id));
  const byName = new Map(p.options?.map((o) => [o.name.toLowerCase(), o.id]));
  return (value: unknown) => {
    const v = string(value, "option");
    return ids.has(v) ? v : byName.get(v.toLowerCase()) ?? fail(`unknown option "${v.slice(0, 100)}" for ${p.name}`);
  };
}
function cellOf(p: DatabaseProperty, value: unknown, optionId: (value: unknown) => string): CellValue {
  if (isComputed(p.type)) fail(`${p.name} is a computed property`);
  if (value == null) return p.type === "title" ? "" : null;
  switch (p.type) {
    case "number": return finite(value);
    case "checkbox": return bool(value);
    case "date": return dateOf(value);
    case "select": case "status": return optionId(value);
    case "files": case "relation": case "multi_select": {
      const ids = list(value, p.name).map((x) => {
        if (p.type === "multi_select") return optionId(x);
        if (p.type === "relation") return idOf(x);
        return typeof x === "string" && MEDIA.test(x) ? x : fail("a file must reference collection media (files/<sha256>.<ext>)");
      });
      return [...new Set(ids)];
    }
    default: return string(value, p.name);
  }
}

export const FILTER_OPERATORS = [
  "is", "is_not", "contains", "does_not_contain", "starts_with", "ends_with", "is_empty", "is_not_empty", "=", "!=", ">", ">=", "<", "<=",
  "before", "after", "on_or_before", "on_or_after", "is_within", "is_checked", "is_unchecked",
] as const;
export const RELATIVE_DATES = ["today", "tomorrow", "yesterday", "past_week", "next_week", "past_month", "next_month"] as const;
function strings(raw: unknown, what: string): string[] {
  return [...new Set(list(raw, what).map((id) => string(id, what)))];
}
function filterOf(raw: unknown, propertyId: (v: unknown) => string, depth = 0): DatabaseFilter {
  if (depth > 16) fail("too many nested filter groups");
  const f = record(raw, "filter");
  if (f.op !== undefined) return {
    op: oneOf(f.op, ["and", "or"], "filter group"),
    rules: list(f.rules, "filter rules", 256).map((rule) => filterOf(rule, propertyId, depth + 1)),
  };
  const operator = oneOf(f.operator, FILTER_OPERATORS, "filter operator");
  const out: DatabaseFilter = { propertyId: propertyId(f.propertyId), operator };
  const v = f.value;
  if (v !== undefined) {
    if (operator === "is_within") out.value = oneOf(v, RELATIVE_DATES, "relative date");
    else if (v === null || typeof v === "boolean") out.value = v;
    else if (typeof v === "number") out.value = finite(v);
    else if (typeof v === "string") out.value = string(v, "filter value");
    else if (Array.isArray(v)) out.value = strings(v, "filter values");
    else out.value = dateOf(v);
  }
  return out;
}

export function checkDatabaseView(raw: unknown, properties: DatabaseProperty[]): DatabaseView {
  const v = record(raw, "database view");
  const out: DatabaseView = { id: idOf(v.id), name: nameOf(v.name, "view name"), layout: oneOf(v.layout, LAYOUTS, "layout") };
  const ids = new Map(properties.map((p) => [p.id, p]));
  const propertyId = (x: unknown) => ids.get(idOf(x))?.id ?? fail(`unknown property "${x}" in view`);
  if (v.hidden !== undefined) out.hidden = strings(v.hidden, "hidden properties").map(propertyId).filter((id) => ids.get(id)?.type !== "title");
  if (v.propertyOrder !== undefined) out.propertyOrder = strings(v.propertyOrder, "property order").map(propertyId);
  if (v.widths !== undefined) out.widths = Object.fromEntries(Object.entries(record(v.widths, "column widths")).map(([k, n]) => [propertyId(k), positive(n)]));
  if (v.calculations !== undefined) out.calculations = Object.fromEntries(Object.entries(record(v.calculations, "calculations")).map(([k, a]) => [propertyId(k), oneOf(a, AGGREGATIONS, "calculation")]));
  if (v.filter != null) out.filter = filterOf(v.filter, propertyId);
  if (v.sorts !== undefined) out.sorts = list(v.sorts, "sorts").map((s) => {
    const sort = record(s, "sort");
    return { propertyId: propertyId(sort.propertyId), direction: oneOf(sort.direction, ["asc", "desc"], "sort direction") };
  });
  for (const key of ["group", "subgroup"] as const) {
    if (v[key] == null) continue;
    const g = record(v[key], "group");
    const group: DatabaseGrouping = { propertyId: propertyId(g.propertyId) };
    if (g.manual !== undefined) group.manual = strings(g.manual, "manual order");
    if (g.collapsed !== undefined) group.collapsed = strings(g.collapsed, "collapsed groups");
    if (g.order !== undefined) group.order = oneOf(g.order, ["asc", "desc", "manual"], "group order");
    if (g.interval !== undefined) group.interval = oneOf(g.interval, ["day", "week", "month", "year", "relative"], "date interval");
    if (g.bucket !== undefined) group.bucket = positive(g.bucket);
    if (g.hideEmpty !== undefined) group.hideEmpty = bool(g.hideEmpty);
    out[key] = group;
  }
  for (const k of ["dateId", "endDateId"] as const) {
    if (!v[k]) continue;
    const id = propertyId(v[k]);
    if (ids.get(id)?.type !== "date") fail("a calendar or timeline uses a date property");
    out[k] = id;
  }
  if (v.wrap !== undefined) out.wrap = bool(v.wrap);
  if (v.rail !== undefined) out.rail = bool(v.rail);
  if (v.preview !== undefined) out.preview = oneOf(v.preview, ["none", "cover", "content", "files"], "card preview");
  if (v.fit !== undefined) out.fit = oneOf(v.fit, ["contain", "cover"], "image fit");
  if (v.size !== undefined) out.size = oneOf(v.size, ["small", "medium", "large"], "card size");
  if (v.calendar !== undefined) out.calendar = oneOf(v.calendar, ["month", "week"], "calendar mode");
  if (v.zoom !== undefined) out.zoom = oneOf(v.zoom, ["day", "week", "month", "quarter", "year"], "timeline zoom");
  return out;
}

type CheckDoc = (raw: unknown) => DocNode;
function propsReader(properties: DatabaseProperty[], names = false) {
  const ids = new Map(properties.map((p) => [p.id, p]));
  const byName = names && new Map(properties.map((p) => [p.name.toLowerCase(), p]));
  const options = new Map<string, ReturnType<typeof optionMap>>();
  return (raw: unknown): Record<string, CellValue> => {
    const props: Record<string, CellValue> = {};
    for (const [k, v] of Object.entries(record(raw, "row properties"))) {
      const p = ids.get(k) ?? (byName && byName.get(k.toLowerCase()));
      if (!p) fail(`unknown property "${k.slice(0, 100)}"`);
      if (Object.hasOwn(props, p.id)) fail(`duplicate property "${p.name}"`);
      if (p.options && !options.has(p.id)) options.set(p.id, optionMap(p));
      props[p.id] = cellOf(p, v, options.get(p.id) ?? idOf);
    }
    return props;
  };
}
function pageOf(r: Record<string, unknown>, propsOf: ReturnType<typeof propsReader>, checkDoc: CheckDoc): RowPage {
  return {
    id: idOf(r.id), icon: r.icon == null ? null : string(r.icon, "icon", 120), cover: coverOf(r.cover),
    props: propsOf(r.props ?? {}), doc: checkDoc(r.doc ?? blankPage()),
  };
}
function timestamp(x: unknown) {
  if (!isDatabaseDate(x) || x.length <= 10) fail("expected an ISO timestamp");
  return x;
}
function checkProperties(properties: DatabaseProperty[]) {
  unique(properties, "property");
  if (properties.filter((p) => p.type === "title").length !== 1) fail("a database has exactly one title property");
  for (const p of properties) {
    if (p.type === "rollup" && p.relationId && !properties.some((rel) => rel.type === "relation" && rel.id === p.relationId)) fail("a rollup needs a relation property");
  }
}
function checkTemplates(templates: DatabaseTemplate[]) {
  if (templates.filter((t) => t.isDefault).length > 1) fail("only one default row template is allowed");
  return unique(templates, "template");
}

/** Validate the full scene at every persistence boundary, including row/template documents. */
export function checkDatabase(raw: unknown, checkDoc: CheckDoc): DatabaseDoc {
  const d = record(raw, "database");
  if (d.type !== "database" || d.version !== 1) fail("expected a database, version 1");
  if (new TextEncoder().encode(JSON.stringify(d)).length > 16 * 1024 * 1024) throw new EtudeError("that database is too big (16 MB at most)", 413);
  const properties = list(d.properties, "properties", 512).map(propertyOf);
  checkProperties(properties);
  const propsOf = propsReader(properties);
  const views = unique(list(d.views, "views", 256).map((v) => checkDatabaseView(v, properties)), "view", false);
  if (!views.length) fail("keep at least one database view");
  const templates = checkTemplates(list(d.templates ?? [], "templates", 256).map((rawTemplate) => {
    const t = record(rawTemplate, "template");
    return { ...pageOf(t, propsOf, checkDoc), name: nameOf(t.name, "template name"), ...(t.isDefault !== undefined && { isDefault: bool(t.isDefault) }) };
  }));
  const numbers = new Set<number>();
  const nextUniqueId = counter(d.nextUniqueId);
  const rows = unique(list(d.rows, "rows", MAX_ROWS).map((rawRow) => {
    const r = record(rawRow, "row");
    const uniqueId = counter(r.uniqueId);
    if (numbers.has(uniqueId) || uniqueId >= nextUniqueId) fail("row numbers must be unique and below nextUniqueId");
    numbers.add(uniqueId);
    return {
      ...pageOf(r, propsOf, checkDoc), uniqueId, created: timestamp(r.created), updated: timestamp(r.updated),
      order: finite(r.order), archived: bool(r.archived),
    };
  }), "row");
  const out: DatabaseDoc = { type: "database", version: 1, description: string(d.description ?? "", "description"), properties, views, rows, templates, nextUniqueId };
  if (d.activeViewId !== undefined) out.activeViewId = views.find((v) => v.id === d.activeViewId)?.id ?? fail("unknown active view");
  if (d.locked !== undefined) out.locked = bool(d.locked);
  return out;
}

export function uniqueLabel(p: DatabaseProperty, row: DatabaseRow): string {
  return (p.prefix ? p.prefix.replace(/-$/, "") + "-" : "") + row.uniqueId;
}

/** Include searchable labels, not opaque option keys, alongside each page's plain text. */
export function databaseText(db: DatabaseDoc, docText: (doc: DocNode) => string): string {
  const lines = [db.description, ...db.properties.map((p) => p.name)];
  const labels = new Map(db.properties.map((p) => [p.id, new Map(p.options?.map((o) => [o.id, o.name]))]));
  for (const row of db.rows) {
    const values: string[] = [];
    for (const p of db.properties) {
      const v = row.props[p.id];
      if (p.type === "unique_id") values.push(uniqueLabel(p, row));
      else if (p.type === "created_time") values.push(row.created);
      else if (p.type === "last_edited_time") values.push(row.updated);
      else if (v == null || p.type === "relation" || p.type === "files") continue;
      else if (p.options) {
        for (const id of Array.isArray(v) ? v : [v]) values.push(labels.get(p.id)?.get(String(id)) ?? "");
      } else if (typeof v === "object" && !Array.isArray(v)) values.push(v.start, v.end ?? "");
      else values.push(String(v));
    }
    lines.push(values.filter(Boolean).join(" "), docText(row.doc));
  }
  return lines.filter(Boolean).join("\n");
}

/** Share the child nodes so resolving a new backlink updates the row's original page. */
export function databaseDocs(db: DatabaseDoc): DocNode {
  const content = db.rows.flatMap((r) => r.doc.content ?? []);
  for (const p of db.properties) {
    if (p.type === "relation" && p.databaseId && p.databaseId !== "self") content.push({ type: "noteLink", attrs: { id: p.databaseId } });
  }
  return { type: "doc", content };
}

// Edits keep previous snapshots intact for undo. Whole scenes and rich documents are rechecked on save.
function writable(db: DatabaseDoc) {
  if (db.locked) throw new EtudeError("unlock the database before editing it", 409);
}
function requireId<T extends { id: string }>(items: T[], id: string, what: string): T {
  const item = items.find((x) => x.id === id);
  if (!item) throw new EtudeError(`no ${what} with id "${String(id).slice(0, 120)}"`, 404);
  return item;
}
function bodyOf(doc: DocNode | undefined): DocNode {
  if (doc === undefined) return blankPage();
  if (doc?.type !== "doc") fail("a database row body must be a rich document");
  return structuredClone(doc);
}
function styleOf(input: Partial<RowPage>, base?: RowPage, copy = false) {
  const icon = input.icon === undefined ? base?.icon : input.icon;
  return {
    icon: icon == null ? null : string(icon, "icon", 120),
    cover: coverOf(input.cover === undefined ? base?.cover : input.cover),
    doc: input.doc === undefined && base && !copy ? base.doc : bodyOf(input.doc ?? base?.doc),
  };
}
function defaults(db: DatabaseDoc): Record<string, CellValue> {
  const props: Record<string, CellValue> = {};
  for (const p of db.properties) {
    if (p.type === "title") props[p.id] = "";
    if (p.type === "checkbox") props[p.id] = false;
    if (p.type === "status") props[p.id] = p.options?.find((o) => o.group === "todo")?.id ?? p.options?.[0]?.id ?? null;
  }
  return props;
}

/** Batch path keeps CSV import linear in row count. null explicitly bypasses the default template. */
export function addRows(db: DatabaseDoc, rows: Partial<DatabaseRow>[], templateId?: string | null): DatabaseDoc {
  writable(db);
  if (db.rows.length + rows.length > MAX_ROWS) throw new EtudeError(`at most ${MAX_ROWS} rows`, 413);
  const propsOf = propsReader(db.properties, true);
  const template = templateId === undefined ? db.templates.find((t) => t.isDefault) : templateId === null ? undefined : requireId(db.templates, templateId, "template");
  const init = defaults(db);
  const ids = new Set(db.rows.map((r) => r.id));
  const all = db.rows.slice();
  let nextUniqueId = db.nextUniqueId;
  let order = db.rows.reduce((n, r) => Math.max(n, r.order + 1), 0);
  for (const input of rows) {
    const id = idOf(input.id ?? databaseId());
    if (ids.has(id)) fail("duplicate row id");
    ids.add(id);
    const stamp = now();
    const props = { ...init, ...(template && structuredClone(template.props)), ...propsOf(input.props ?? {}) };
    all.push({
      id, ...styleOf(input, template, true), props, archived: bool(input.archived ?? false),
      created: stamp, updated: stamp, order: finite(input.order ?? order), uniqueId: counter(nextUniqueId++),
    });
    order = Math.max(order, all[all.length - 1].order + 1);
  }
  return { ...db, rows: all, nextUniqueId };
}
export function addRow(db: DatabaseDoc, input: Partial<DatabaseRow> = {}, templateId?: string | null): DatabaseDoc {
  return addRows(db, [input], templateId);
}
type RowIds = ReadonlySet<string> | readonly string[];

function checkMissingRows(missing: Set<string>) {
  for (const id of missing) throw new EtudeError(`no row with id "${String(id).slice(0, 120)}"`, 404);
}

export function updateRows(db: DatabaseDoc, ids: RowIds, patch: Partial<DatabaseRow>): DatabaseDoc {
  writable(db);
  const missing = new Set(ids);
  if (!missing.size) return db;
  const propsOf = propsReader(db.properties, true);
  const rows = db.rows.map((prev) => {
    if (!missing.delete(prev.id)) return prev;
    return {
      ...prev, ...styleOf(patch, prev), props: { ...prev.props, ...propsOf(patch.props ?? {}) },
      archived: bool(patch.archived ?? prev.archived), order: finite(patch.order ?? prev.order),
      updated: new Date(Math.max(Date.now(), Date.parse(prev.updated) + 1)).toISOString(),
    };
  });
  checkMissingRows(missing);
  return { ...db, rows };
}
export function editRow(db: DatabaseDoc, id: string, patch: Partial<DatabaseRow>): DatabaseDoc {
  return updateRows(db, [id], patch);
}
export function archiveRows(db: DatabaseDoc, ids: RowIds): DatabaseDoc {
  return updateRows(db, ids, { archived: true });
}
export function deleteRows(db: DatabaseDoc, ids: RowIds): DatabaseDoc {
  writable(db);
  const selected = ids instanceof Set ? ids : new Set(ids);
  if (!selected.size) return db;
  const missing = new Set<string>(selected);
  const self = db.properties.filter((p) => p.type === "relation" && (!p.databaseId || p.databaseId === "self"));
  function unlink<T extends RowPage>(row: T): T {
    let props = row.props;
    for (const p of self) {
      const links = props[p.id];
      if (!Array.isArray(links) || !links.some(key => selected.has(key))) continue;
      if (props === row.props) props = { ...row.props };
      props[p.id] = links.filter((key) => !selected.has(key));
    }
    return props === row.props ? row : { ...row, props, ...("updated" in row && { updated: now() }) };
  }
  const rows: DatabaseRow[] = [];
  for (const row of db.rows) if (!missing.delete(row.id)) rows.push(unlink(row));
  checkMissingRows(missing);
  return { ...db, rows, templates: db.templates.map(unlink) };
}
export function removeRow(db: DatabaseDoc, id: string): DatabaseDoc {
  return deleteRows(db, [id]);
}

function withoutFilter(f: DatabaseFilter, id: string): DatabaseFilter | undefined {
  if ("propertyId" in f) return f.propertyId === id ? undefined : f;
  const rules = f.rules.flatMap((r) => withoutFilter(r, id) ?? []);
  return rules.length ? { op: f.op, rules } : undefined;
}
function withoutProperty(view: DatabaseView, id: string, removed: boolean): DatabaseView {
  const v = structuredClone(view);
  if (v.group?.propertyId === id) delete v.group;
  if (v.subgroup?.propertyId === id) delete v.subgroup;
  if (v.dateId === id) delete v.dateId;
  if (v.endDateId === id) delete v.endDateId;
  if (v.calculations) delete v.calculations[id];
  if (v.filter) {
    const filter = withoutFilter(v.filter, id);
    if (filter) v.filter = filter;
    else delete v.filter;
  }
  if (removed) {
    if (v.hidden) v.hidden = v.hidden.filter((k) => k !== id);
    if (v.propertyOrder) v.propertyOrder = v.propertyOrder.filter((k) => k !== id);
    if (v.widths) delete v.widths[id];
    if (v.sorts) v.sorts = v.sorts.filter((s) => s.propertyId !== id);
  }
  return v;
}
const TEXT_TYPES = ["text", "url", "phone", "email"];
function migratedValue(old: DatabaseProperty, p: DatabaseProperty, value: CellValue): CellValue {
  if (value == null) return null;
  if (p.type === old.type) {
    if (p.type === "relation" && (old.databaseId ?? "self") !== (p.databaseId ?? "self")) return [];
    if (!p.options) return value;
    const present = (id: CellValue) => p.options?.some((o) => o.id === id);
    return Array.isArray(value) ? value.filter(present) : present(value) ? value : null;
  }
  const stringOf = (id: string) => old.options?.find((o) => o.id === id)?.name ?? id;
  const text = Array.isArray(value) ? value.map(stringOf).join(", ") : typeof value === "object" ? value.start : stringOf(String(value));
  if (TEXT_TYPES.includes(p.type)) return text;
  if (p.type === "number" && text.trim() && Number.isFinite(Number(text))) return Number(text);
  if (p.type === "date" && isDatabaseDate(text)) return { start: text };
  if (p.type === "checkbox" && /^(?:true|false|0|1)$/i.test(text)) return /^(?:true|1)$/i.test(text);
  if (p.options) {
    const choices = p.options.filter((o) => o.name === text || o.id === value || Array.isArray(value) && value.includes(o.id));
    return p.type === "multi_select" ? choices.map((o) => o.id) : choices[0]?.id ?? null;
  }
  return null;
}

function replaceProperty(db: DatabaseDoc, old: DatabaseProperty, next?: DatabaseProperty): DatabaseDoc {
  writable(db);
  if ((old.type === "title") !== (next?.type === "title")) fail("the title property can only be renamed");
  const changedType = old.type !== next?.type || old.type === "relation" && (old.databaseId ?? "self") !== (next?.databaseId ?? "self");
  const stableIds = new Set(db.properties.map((p) => p.id));
  const properties = db.properties.filter((p) => p !== old || next).map((p) => {
    if (p === old && next) return next;
    if (next && old.name !== next.name && p.type === "formula" && p.formula) {
      return { ...p, formula: renameFormulaProperty(p.formula, old.name, stableIds.has(next.name) ? next.id : next.name, stableIds) };
    }
    if (changedType && p.type === "rollup" && p.relationId === old.id) {
      const copy = { ...p };
      delete copy.relationId;
      delete copy.targetId;
      return copy;
    }
    return p;
  });
  checkProperties(properties);
  const stamp = now();
  function migrate<T extends RowPage>(page: T): T {
    const value = page.props[old.id];
    if (value === undefined) return page;
    const props = { ...page.props };
    if (!next || isComputed(next.type)) delete props[old.id];
    else {
      const migrated = migratedValue(old, next, value);
      if (value === migrated || Array.isArray(value) && Array.isArray(migrated) && value.length === migrated.length && !changedType) return page;
      props[old.id] = migrated;
    }
    return { ...page, props, ...("updated" in page && { updated: stamp }) };
  }
  const views = changedType ? db.views.map((v) => withoutProperty(v, old.id, !next)) : db.views;
  return { ...db, properties, views, rows: db.rows.map(migrate), templates: db.templates.map(migrate) };
}
/** Granular edits may supply new options without an id. Never allocate ids while replaying a complete scene. */
type PropertyInput = Omit<Partial<DatabaseProperty>, "options"> & { options?: (Partial<DatabaseOption> & { name: string })[] };
function propertyForEdit(input: PropertyInput, old?: DatabaseProperty) {
  const options = Array.isArray(input.options) ? input.options.map((o) => {
    if (!o || typeof o !== "object" || o.id !== undefined) return o;
    const same = old?.options?.find((item) => item.name === o.name);
    return { ...o, id: same?.id ?? databaseId() };
  }) : input.options;
  return propertyOf({ ...old, ...input, ...(options !== undefined && { options }), id: old?.id ?? input.id ?? databaseId() });
}
export function addProperty(db: DatabaseDoc, input: PropertyInput): DatabaseDoc {
  writable(db);
  const property = propertyForEdit(input);
  const properties = [...db.properties, property];
  checkProperties(properties);
  return { ...db, properties };
}
export function editProperty(db: DatabaseDoc, id: string, patch: PropertyInput): DatabaseDoc {
  const old = requireId(db.properties, id, "property");
  return replaceProperty(db, old, propertyForEdit(patch, old));
}
export function removeProperty(db: DatabaseDoc, id: string): DatabaseDoc {
  return replaceProperty(db, requireId(db.properties, id, "property"));
}

export function addView(db: DatabaseDoc, input: Partial<DatabaseView>): DatabaseDoc {
  writable(db);
  const layout = oneOf(input.layout ?? "table", LAYOUTS, "layout");
  const defaults = { layout, name: layout[0].toUpperCase() + layout.slice(1) };
  const view = checkDatabaseView({ ...defaults, ...input, id: input.id ?? databaseId() }, db.properties);
  return { ...db, views: unique([...db.views, view], "view", false), activeViewId: view.id };
}
export function editView(db: DatabaseDoc, id: string, patch: Partial<DatabaseView>): DatabaseDoc {
  writable(db);
  const old = requireId(db.views, id, "view");
  const view = checkDatabaseView({ ...old, ...patch, id }, db.properties);
  return { ...db, views: db.views.map((v) => v === old ? view : v) };
}
export function removeView(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  requireId(db.views, id, "view");
  if (db.views.length === 1) fail("keep at least one database view");
  const views = db.views.filter((v) => v.id !== id);
  return { ...db, views, ...(db.activeViewId === id && { activeViewId: views[0].id }) };
}

function setTemplate(db: DatabaseDoc, old: DatabaseTemplate | undefined, input: Partial<DatabaseTemplate>): DatabaseDoc {
  writable(db);
  const t: DatabaseTemplate = {
    id: idOf(old?.id ?? input.id ?? databaseId()), name: nameOf(input.name ?? old?.name, "template name"),
    ...styleOf(input, old), props: { ...old?.props, ...propsReader(db.properties, true)(input.props ?? {}) },
    isDefault: bool(input.isDefault ?? old?.isDefault ?? false),
  };
  const templates = db.templates.map((item) => item === old ? t : t.isDefault && item.isDefault ? { ...item, isDefault: false } : item);
  if (!old) templates.push(t);
  return { ...db, templates: checkTemplates(templates) };
}
export function addTemplate(db: DatabaseDoc, input: Partial<DatabaseTemplate>): DatabaseDoc {
  return setTemplate(db, undefined, input);
}
export function editTemplate(db: DatabaseDoc, id: string, patch: Partial<DatabaseTemplate>): DatabaseDoc {
  return setTemplate(db, requireId(db.templates, id, "template"), patch);
}
export function removeTemplate(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  requireId(db.templates, id, "template");
  return { ...db, templates: db.templates.filter((t) => t.id !== id) };
}
