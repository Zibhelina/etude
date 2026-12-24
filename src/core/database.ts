// A database travels as one note scene. Only source values live in rows; views derive their own results.
import { EtudeError } from "./errors.ts";
import type { DocNode } from "./notes-md.ts";
import { renameFormulaProperty } from "./database-formula.ts";

export const PROPERTY_TYPES = [
  "title", "text", "number", "select", "multi_select", "status", "checkbox", "date", "url", "email", "phone",
  "files", "relation", "rollup", "formula", "created_time", "last_edited_time", "unique_id",
  "person", "created_by", "last_edited_by", "button", "verification",
] as const;
export const AGGREGATIONS = [
  "none", "show_original", "show_unique", "count_all", "count_values", "count_unique", "count_empty", "count_not_empty",
  "percent_empty", "percent_not_empty", "sum", "average", "median", "min", "max", "range", "checked",
  "unchecked", "percent_checked", "percent_unchecked", "earliest_date", "latest_date", "date_range",
  "count_per_group", "percent_per_group",
] as const;
export const DEFAULT_LAYOUTS = ["table", "board", "gallery", "list", "calendar", "timeline"] as const;
export const LAYOUTS = ["table", "board", "gallery", "list", "calendar", "timeline", "chart", "form", "feed"] as const;
export const STARTERS = ["blank", "tasks", "study", "reading", "habit"] as const;
export const CURRENCIES = [
  "USD", "EUR", "BRL", "CAD", "GBP", "JPY", "CNY", "KRW", "INR", "AUD", "CHF",
  "MXN", "ARS", "SEK", "NOK", "DKK", "PLN", "TRY", "NZD", "SGD", "HKD",
] as const;
export const DATE_FORMATS = ["full", "short", "month_day_year", "day_month_year", "year_month_day", "relative"] as const;
export const TIME_FORMATS = ["12_hour", "24_hour", "hidden"] as const;
export const TIMELINE_ZOOMS = ["hours", "day", "week", "bi_week", "month", "quarter", "year", "5_years"] as const;
export const DATE_REMINDS = ["none", "at_time", "5m", "15m", "30m", "1h", "1d", "2d", "1w"] as const;

export type PropertyType = (typeof PROPERTY_TYPES)[number];
export type Aggregation = (typeof AGGREGATIONS)[number];
export type DatabaseLayout = (typeof LAYOUTS)[number];
export type DatabaseStarter = (typeof STARTERS)[number];
export type DatabaseCurrency = (typeof CURRENCIES)[number];
export type DatabaseDateFormat = (typeof DATE_FORMATS)[number];
export type DatabaseTimeFormat = (typeof TIME_FORMATS)[number];
export type TimelineZoom = (typeof TIMELINE_ZOOMS)[number];
export type DatabaseDateRemind = (typeof DATE_REMINDS)[number];

export interface DatabaseDate {
  start: string;
  end?: string;
  includeTime?: boolean;
  timeZone?: string;
  remind?: DatabaseDateRemind;
}
export interface DatabaseVerification {
  state: "verified" | "unverified";
  verifiedBy?: string;
  start?: string;
  end?: string | null;
}
export interface DatabasePerson {
  id: string;
  name: string;
  email?: string;
  color?: string;
  avatar?: string;
}
export type CellValue = string | number | boolean | null | string[] | DatabaseDate | DatabaseVerification;
export type ActionPropValue = CellValue | "@now" | "@today" | "@me";
export type DatabaseActionStep =
  | { type: "edit_row"; props: Record<string, ActionPropValue>; mode?: "set" | "add" | "remove" }
  | { type: "add_row"; databaseId?: string; templateId?: string | null; props?: Record<string, ActionPropValue> }
  | { type: "verify_row"; state: "verified" | "unverified"; days?: number | null }
  | { type: "archive_row" }
  | { type: "confirm"; title: string; body?: string; confirmLabel?: string; cancelLabel?: string }
  | { type: "open_page"; target: "this" | "created" | string }
  | { type: "notify"; message: string };
export type AutomationTrigger =
  | { type: "page_added" }
  | { type: "property_edited"; propertyId?: string; operator?: string; value?: CellValue };
export interface DatabaseAutomation {
  id: string;
  name: string;
  enabled: boolean;
  viewId?: string;
  triggerMatch?: "any" | "all";
  triggers: AutomationTrigger[];
  actions: DatabaseActionStep[];
  lastError?: string;
}
export interface ConditionalColorRule {
  id: string;
  enabled: boolean;
  color: string;
  scope?: "row" | "cell";
  matchOptionColors?: boolean;
  propertyId?: string;
  filter?: DatabaseFilter;
}
export interface SubitemsConfig {
  enabled: boolean;
  parentPropertyId: string;
  childPropertyId: string;
}
export interface DependenciesConfig {
  enabled: boolean;
  blockingPropertyId: string;
  blockedByPropertyId: string;
  shiftMode: "shift_overlapping" | "shift_maintain_gap" | "no_shift";
  avoidWeekends?: boolean;
}
export interface PageLayoutSection {
  id: string;
  name: string;
  propertyIds: string[];
  collapsed?: boolean;
}
export interface PageLayoutConfig {
  pinned?: string[];
  visibility?: Record<string, "always" | "hide_when_empty" | "always_hide">;
  sections?: PageLayoutSection[];
  modules?: string[];
  detailsPanel?: boolean;
  backlinks?: "always" | "hover" | "off";
  fullWidth?: boolean;
  showPropertyIcons?: boolean;
  subitemsDisplay?: "section" | "property" | "off";
  structure?: "simple" | "tabbed";
}
export interface ChartReferenceLine {
  value: number;
  label?: string;
  color?: string;
  dashStyle?: "solid" | "dash";
}
export interface ChartConfig {
  type: "column" | "bar" | "line" | "donut" | "number";
  xPropertyId?: string;
  yAggregation: Aggregation;
  yPropertyId?: string;
  stackPropertyId?: string;
  sort?: "manual" | "x_asc" | "x_desc" | "y_asc" | "y_desc";
  hideEmptyGroups?: boolean;
  hiddenGroups?: string[];
  colorTheme?: string;
  colorByValue?: boolean;
  height?: "small" | "medium" | "large" | "extra_large";
  gridLines?: "none" | "horizontal" | "vertical" | "both";
  axisLabels?: "none" | "x_axis" | "y_axis" | "both";
  legendPosition?: "off" | "bottom" | "side";
  showDataLabels?: boolean;
  caption?: string;
  yMin?: number;
  yMax?: number;
  referenceLines?: ChartReferenceLine[];
  cumulative?: boolean;
  smoothLine?: boolean;
  fillArea?: boolean;
  groupStyle?: "stacked" | "percent" | "side_by_side";
  donutLabels?: "none" | "value" | "name" | "name_and_value";
  showCenterValue?: boolean;
}
export interface FormShowWhen {
  propertyId: string;
  operator: string;
  value?: CellValue;
}
export interface FormQuestion {
  id: string;
  propertyId: string;
  label?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  longAnswer?: boolean;
  optionsDisplay?: "list" | "dropdown";
  maxSelections?: number;
  syncPropertyName?: boolean;
  showWhen?: FormShowWhen;
}
export interface FormConfig {
  title?: string;
  description?: string;
  icon?: string | null;
  cover?: string | null;
  questions: FormQuestion[];
  buttonText?: string;
  buttonColor?: string;
  confirmationTitle?: string;
  confirmationBody?: string;
  closed?: boolean;
  anonymous?: boolean;
}
export interface FeedConfig {
  excerptLines?: number;
  showCover?: boolean;
  showComposer?: boolean;
  showAuthor?: boolean;
}
export interface DeletedPropertyEntry {
  property: DatabaseProperty;
  deletedAt: string;
  values?: Record<string, CellValue>;
}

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
  currency?: DatabaseCurrency;
  display?: "number" | "bar" | "ring";
  max?: number;
  numberMin?: number;
  numberMax?: number;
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
  dateFormat?: DatabaseDateFormat;
  timeFormat?: DatabaseTimeFormat;
  timeZone?: string;
  showInAgenda?: boolean;
  statusShowAs?: "status" | "checkbox";
  defaultOptionId?: string;
  limit?: 1;
  showProperties?: string[];
  defaultPerson?: string;
  buttonLabel?: string;
  buttonIcon?: string;
  buttonColor?: string;
  actions?: DatabaseActionStep[];
  verificationDefaultDays?: number | null;
  ownerPropertyId?: string;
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
  createdBy?: string;
  updatedBy?: string;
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
  statusBy?: "option" | "group";
  rangeStart?: number;
  rangeEnd?: number;
  hidden?: string[];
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
  zoom?: TimelineZoom;
  rail?: boolean;
  frozenColumns?: number;
  showVerticalLines?: boolean;
  loadLimit?: 10 | 25 | 50 | 100 | null;
  openPagesIn?: "side" | "center" | "full";
  colorColumns?: boolean;
  cardLayout?: "list" | "compact";
  showWeekends?: boolean;
  startDayOfWeek?: 0 | 1;
  tableProperties?: string[];
  arrowsBy?: string;
  showPropertyNames?: boolean;
  subtasks?: {
    mode: "nested" | "flattened" | "hidden" | "disabled";
    toggleColumnId?: string;
    filterScope?: "parents_only" | "parents_and_subitems" | "subitems_only";
  };
  conditionalColors?: ConditionalColorRule[];
  chart?: ChartConfig;
  form?: FormConfig;
  feed?: FeedConfig;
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
  people?: DatabasePerson[];
  subitems?: SubitemsConfig;
  dependencies?: DependenciesConfig;
  automations?: DatabaseAutomation[];
  pageLayout?: PageLayoutConfig;
  deletedProperties?: DeletedPropertyEntry[];
}

export const databaseId = (): string => crypto.randomUUID?.() ?? Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");
export const isComputed = (type: PropertyType) =>
  ["formula", "rollup", "created_time", "last_edited_time", "created_by", "last_edited_by", "unique_id", "button"].includes(type);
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
  const views: DatabaseView[] = DEFAULT_LAYOUTS.map((layout) => ({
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
const MAX_DELETED_PROPERTIES = 64;
const MEDIA = /^files\/[0-9a-f]{64}\.[a-zA-Z0-9]{1,10}$/;
const COLOR = /^(?:[a-zA-Z][\w-]{0,40}|#(?:[a-fA-F0-9]{3}|[a-fA-F0-9]{6}|[a-fA-F0-9]{8}))$/;
const DAY_OR_TIME = /^\d{4}-\d{2}-\d{2}(?:T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-]\d\d:\d\d)?)?$/;
const DATE_LIKE_TYPES: readonly PropertyType[] = ["date", "created_time", "last_edited_time"];
const LOAD_LIMITS = [10, 25, 50, 100] as const;

// What toISOString writes: nearly every date in a database, and each one is checked on every edit.
const CANONICAL_TIME = /^\d{4}-(?:0[1-9]|1[0-2])-(?:0[1-9]|1\d|2[0-8])T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d\.\d{3}Z$/;

export function isDatabaseDate(x: unknown): x is string {
  // Days 29 to 31 depend on the month, so those take the full check.
  if (typeof x === "string" && x.length === 24 && CANONICAL_TIME.test(x)) return true;
  if (typeof x !== "string" || !DAY_OR_TIME.test(x) || !Number.isFinite(Date.parse(x))) return false;
  return new Date(x.slice(0, 10)).toISOString().slice(0, 10) === x.slice(0, 10);
}
export function isSafeOpenTarget(target: unknown): target is string {
  if (typeof target !== "string" || /[\x00-\x1f\x7f]/.test(target)) return false;
  const trimmed = target.trim();
  if (!trimmed || trimmed.length > 2048) return false;
  if (/^\/[\\/]/.test(trimmed) || trimmed.startsWith("\\")) return false;
  if (trimmed === "this" || trimmed === "created") return true;
  if (ID.test(trimmed)) return true;
  if (trimmed.startsWith("fs:")) {
    const rawPath = trimmed.slice(3);
    if (!rawPath || !/^[a-zA-Z0-9_-]+(?:\/.*)?$/.test(rawPath)) return false;
    const hasBadFsChars = (p: string) =>
      /[\u0000-\u001f\u007f\\]/.test(p)
      || /%2e|%2f|%5c/i.test(p)
      || /(?:^|[\\/])\.\.?(?:[\\/]|$)/.test(p);
    if (hasBadFsChars(rawPath)) return false;
    let decoded = rawPath;
    for (let i = 0; i < 4; i++) {
      let next: string;
      try {
        next = decodeURIComponent(decoded);
      } catch {
        // Fail closed on malformed percent-encoding instead of allowing undecoded payloads through.
        return false;
      }
      if (next === decoded) break;
      decoded = next;
      if (hasBadFsChars(decoded)) return false;
    }
    if (/%[0-9a-fA-F]{2}/.test(decoded)) return false;
    if (!/^[a-zA-Z0-9_-]+(?:\/.*)?$/.test(decoded)) return false;
    return true;
  }
  if (trimmed.startsWith("/")) return true;
  // Reject dangerous URI schemes even with hidden whitespace/case variations.
  const stripped = trimmed.replace(/\s+/g, "");
  if (/^(?:javascript|data|vbscript|file|blob):/i.test(stripped)) return false;
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const parsed = new URL(trimmed);
      return parsed.protocol === "https:" || parsed.protocol === "http:";
    } catch {
      return false;
    }
  }
  return false;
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
function safeKey(x: unknown, what: string, limit = 256): string {
  const k = string(x, what, limit);
  if (!k || k === "__proto__" || k === "constructor" || k === "prototype" || Object.hasOwn(Object.prototype, k)) fail(`invalid ${what}`);
  return k;
}
function idOf(x: unknown): string {
  if (typeof x !== "string" || !ID.test(x) || Object.hasOwn(Object.prototype, x) || x === "prototype") fail("invalid database identifier");
  return x;
}
function actorOf(x: unknown, what = "person"): string {
  return string(x, what, 128).trim() || fail(`${what} cannot be empty`);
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
const nonNegativeInt = (x: unknown, max: number, what: string) =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 0 && x <= max ? x : fail(`${what} must be an integer between 0 and ${max}`);
const positiveInt = (x: unknown, max: number, what: string) =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= 1 && x <= max ? x : fail(`${what} must be an integer between 1 and ${max}`);
/** Far enough for "never", and still a date with a four-digit year. */
export const MAX_VERIFICATION_DAYS = 1_000_000;
const verificationDays = (x: unknown) => positive(x) <= MAX_VERIFICATION_DAYS ? Number(x) : fail(`verification days must be at most ${MAX_VERIFICATION_DAYS}`);
const counter = (x: unknown) => Number.isSafeInteger(x) && positive(x) < Number.MAX_SAFE_INTEGER ? Number(x) : fail("invalid database counter");
const colorOf = (x: unknown) => typeof x === "string" && COLOR.test(x) ? x : fail("expected a color name or hex color");
const dateTime = (s: string) => Date.parse(s.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(s) ? s + "Z" : s);

function coverOf(x: unknown): string | null {
  if (!x) return null;
  const s = string(x, "cover", 500);
  if (/[\u0000-\u001f\u007f]/.test(s) || /^\/[\\/]/.test(s.trim())) fail("unsafe cover value");
  if (MEDIA.test(s) || COLOR.test(s) || /^(?:linear|radial)-gradient\([a-zA-Z0-9#.,%() /-]+\)$/.test(s) && !/url\s*\(/i.test(s)) return s;
  return fail("expected a cover color, gradient or collection media file");
}
function avatarOf(x: unknown): string {
  const raw = string(x, "avatar", 500);
  if (/[\x00-\x1f\x7f]/.test(raw)) fail("unsafe avatar value");
  const s = raw.trim();
  if (!s) fail("avatar cannot be empty");
  if (/^\/[\\/]/.test(s) || s.startsWith("\\")) fail("unsafe avatar value");
  if (/^(?:javascript|data|vbscript|file|blob):/i.test(s.replace(/\s+/g, ""))) fail("unsafe avatar value");
  if (MEDIA.test(s)) return s;
  if (/^https?:\/\//i.test(s)) {
    try {
      const parsed = new URL(s);
      if (parsed.protocol === "https:" || parsed.protocol === "http:") return s;
    } catch {
      fail("invalid avatar URL");
    }
    fail("invalid avatar URL");
  }
  if (/^files\//i.test(s) || /[\\/]/.test(s)) fail("invalid avatar media file");
  if (s.length <= 120) return s;
  return fail("expected a media file, HTTP(S) URL, or short avatar label");
}

function dateOf(raw: unknown): DatabaseDate {
  const obj = typeof raw === "string" ? { start: raw } : record(raw, "date");
  const { start, end, includeTime, timeZone, remind } = obj;
  if (!isDatabaseDate(start) || (end != null && end !== "" && !isDatabaseDate(end))) fail("dates must be valid YYYY-MM-DD or ISO datetimes");
  const out: DatabaseDate = { start };
  if (end) {
    // A floating datetime has the same ordering on every device, including during a DST transition.
    if (dateTime(end) < dateTime(start)) fail("date range ends before it starts");
    out.end = end;
  }
  if (includeTime !== undefined) out.includeTime = bool(includeTime);
  if (timeZone !== undefined && timeZone !== null && timeZone !== "") out.timeZone = string(timeZone, "time zone", 100).trim() || fail("time zone cannot be empty");
  if (remind !== undefined) out.remind = oneOf(remind, DATE_REMINDS, "date reminder");
  return out;
}

function verificationOf(raw: unknown): DatabaseVerification {
  const v = record(raw, "verification");
  const out: DatabaseVerification = { state: oneOf(v.state, ["verified", "unverified"], "verification state") };
  if (v.verifiedBy !== undefined && v.verifiedBy !== null && v.verifiedBy !== "") out.verifiedBy = actorOf(v.verifiedBy, "verifiedBy");
  if (v.start !== undefined && v.start !== null && v.start !== "") {
    if (!isDatabaseDate(v.start)) fail("verification start must be a valid date");
    out.start = v.start;
  }
  if (v.end !== undefined) {
    if (v.end === null || v.end === "") out.end = null;
    else {
      if (!isDatabaseDate(v.end)) fail("verification end must be a valid date");
      if (out.start && dateTime(v.end) < dateTime(out.start)) fail("verification ends before it starts");
      out.end = v.end;
    }
  }
  return out;
}

function actionPropValueOf(raw: unknown): ActionPropValue {
  if (raw === null || typeof raw === "boolean") return raw;
  if (typeof raw === "number") return finite(raw);
  if (typeof raw === "string") return string(raw, "action property value");
  if (Array.isArray(raw)) return list(raw, "action property values").map((x) => string(x, "action property value", 1000));
  const obj = record(raw, "action property value");
  if ("state" in obj) return verificationOf(obj);
  return dateOf(obj);
}

function actionPropsOf(raw: unknown): Record<string, ActionPropValue> {
  const obj = record(raw, "action properties");
  const entries = Object.entries(obj);
  if (entries.length > 256) throw new EtudeError("at most 256 action properties", 413);
  const out: Record<string, ActionPropValue> = {};
  for (const [k, v] of entries) {
    const key = safeKey(k, "action property", 256);
    out[key] = actionPropValueOf(v);
  }
  return out;
}

function actionStepOf(raw: unknown): DatabaseActionStep {
  const s = record(raw, "action step");
  const type = oneOf(s.type, ["edit_row", "add_row", "verify_row", "archive_row", "confirm", "open_page", "notify"], "action type");
  switch (type) {
    case "edit_row": {
      const out: Extract<DatabaseActionStep, { type: "edit_row" }> = { type, props: actionPropsOf(s.props) };
      if (s.mode !== undefined) out.mode = oneOf(s.mode, ["set", "add", "remove"], "edit_row mode");
      return out;
    }
    case "add_row": {
      const out: Extract<DatabaseActionStep, { type: "add_row" }> = { type };
      if (s.databaseId !== undefined && s.databaseId !== null && s.databaseId !== "") out.databaseId = string(s.databaseId, "target database", 4096);
      if (s.templateId !== undefined) out.templateId = s.templateId === null ? null : idOf(s.templateId);
      if (s.props !== undefined) out.props = actionPropsOf(s.props);
      return out;
    }
    case "verify_row": {
      const out: Extract<DatabaseActionStep, { type: "verify_row" }> = {
        type,
        state: oneOf(s.state, ["verified", "unverified"], "verification state"),
      };
      if (s.days !== undefined) out.days = s.days === null ? null : verificationDays(s.days);
      return out;
    }
    case "archive_row":
      return { type };
    case "confirm": {
      const out: Extract<DatabaseActionStep, { type: "confirm" }> = { type, title: nameOf(s.title, "confirmation title") };
      if (s.body !== undefined) out.body = string(s.body, "confirmation body", 2000);
      if (s.confirmLabel !== undefined) out.confirmLabel = string(s.confirmLabel, "confirm label", 128);
      if (s.cancelLabel !== undefined) out.cancelLabel = string(s.cancelLabel, "cancel label", 128);
      return out;
    }
    case "open_page": {
      if (!isSafeOpenTarget(s.target)) fail("unsafe or invalid open_page target");
      return { type, target: s.target.trim() };
    }
    case "notify":
      return { type, message: string(s.message, "notification message", 1000) };
  }
}

function personOf(raw: unknown): DatabasePerson {
  const p = record(raw, "person");
  const out: DatabasePerson = { id: idOf(p.id), name: nameOf(p.name, "person name") };
  if (p.email !== undefined && p.email !== null && p.email !== "") out.email = string(p.email, "person email", 256).trim();
  if (p.color !== undefined && p.color !== null && p.color !== "") out.color = colorOf(p.color);
  if (p.avatar !== undefined && p.avatar !== null && p.avatar !== "") out.avatar = avatarOf(p.avatar);
  return out;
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
      if (out.type === "status" && p.statusShowAs !== undefined) out.statusShowAs = oneOf(p.statusShowAs, ["status", "checkbox"], "status display");
      if ((out.type === "status" || out.type === "select") && p.defaultOptionId !== undefined && p.defaultOptionId !== null && p.defaultOptionId !== "") {
        const defaultId = idOf(p.defaultOptionId);
        if (!out.options.some((o) => o.id === defaultId)) fail(`unknown default option "${defaultId}" for ${out.name}`);
        out.defaultOptionId = defaultId;
      }
      break;
    }
    case "number":
      if (p.format !== undefined) out.format = oneOf(p.format, ["number", "integer", "percent", "currency"], "number format");
      if (p.currency !== undefined) out.currency = oneOf(p.currency, CURRENCIES, "currency");
      if (p.display !== undefined) out.display = oneOf(p.display, ["number", "bar", "ring"], "display");
      if (p.max !== undefined) out.max = positive(p.max);
      if (p.numberMin !== undefined && p.numberMin !== null) out.numberMin = finite(p.numberMin);
      if (p.numberMax !== undefined && p.numberMax !== null) out.numberMax = finite(p.numberMax);
      if (out.numberMin !== undefined && out.numberMax !== undefined && out.numberMin > out.numberMax) fail("numberMin cannot exceed numberMax");
      if (p.color !== undefined) out.color = colorOf(p.color);
      if (p.showNumber !== undefined) out.showNumber = bool(p.showNumber);
      break;
    case "date":
    case "created_time":
    case "last_edited_time":
      if (p.dateFormat !== undefined) out.dateFormat = oneOf(p.dateFormat, DATE_FORMATS, "date format");
      if (p.timeFormat !== undefined) out.timeFormat = oneOf(p.timeFormat, TIME_FORMATS, "time format");
      if (p.timeZone !== undefined && p.timeZone !== null && p.timeZone !== "") out.timeZone = string(p.timeZone, "time zone", 100).trim() || fail("time zone cannot be empty");
      if (out.type === "date" && p.showInAgenda !== undefined) out.showInAgenda = bool(p.showInAgenda);
      break;
    case "relation":
      if (p.databaseId) out.databaseId = string(p.databaseId, "relation target", 4096);
      if (p.inverseId) out.inverseId = idOf(p.inverseId);
      if (p.inverseName) out.inverseName = nameOf(p.inverseName, "inverse name");
      if (p.limit !== undefined && p.limit !== null) out.limit = p.limit === 1 ? 1 : fail("relation limit must be 1");
      if (p.showProperties !== undefined) out.showProperties = [...new Set(list(p.showProperties, "shown relation properties", 64).map(idOf))];
      break;
    case "rollup":
      if (p.relationId) out.relationId = idOf(p.relationId);
      if (p.targetId) out.targetId = idOf(p.targetId);
      if (p.aggregation !== undefined) out.aggregation = oneOf(p.aggregation, AGGREGATIONS, "rollup calculation");
      if (p.format !== undefined) out.format = oneOf(p.format, ["number", "integer", "percent", "currency"], "number format");
      if (p.currency !== undefined) out.currency = oneOf(p.currency, CURRENCIES, "currency");
      if (p.display !== undefined) out.display = oneOf(p.display, ["number", "bar", "ring"], "display");
      if (p.max !== undefined) out.max = positive(p.max);
      if (p.color !== undefined) out.color = colorOf(p.color);
      if (p.showNumber !== undefined) out.showNumber = bool(p.showNumber);
      break;
    case "formula":
      if (p.formula !== undefined) out.formula = string(p.formula, "formula", 16_384);
      if (p.format !== undefined) out.format = oneOf(p.format, ["number", "integer", "percent", "currency"], "number format");
      if (p.currency !== undefined) out.currency = oneOf(p.currency, CURRENCIES, "currency");
      if (p.display !== undefined) out.display = oneOf(p.display, ["number", "bar", "ring"], "display");
      if (p.max !== undefined) out.max = positive(p.max);
      if (p.color !== undefined) out.color = colorOf(p.color);
      if (p.showNumber !== undefined) out.showNumber = bool(p.showNumber);
      break;
    case "unique_id":
      if (p.prefix !== undefined) out.prefix = string(p.prefix, "ID prefix", 64);
      break;
    case "person":
      if (p.limit !== undefined && p.limit !== null) out.limit = p.limit === 1 ? 1 : fail("person limit must be 1");
      if (p.defaultPerson !== undefined && p.defaultPerson !== null && p.defaultPerson !== "") out.defaultPerson = actorOf(p.defaultPerson, "default person");
      break;
    case "button":
      if (p.buttonLabel !== undefined) out.buttonLabel = string(p.buttonLabel, "button label", 128);
      if (p.buttonIcon !== undefined && p.buttonIcon !== null) out.buttonIcon = string(p.buttonIcon, "button icon", 120);
      if (p.buttonColor !== undefined) out.buttonColor = colorOf(p.buttonColor);
      if (p.actions !== undefined) out.actions = list(p.actions, "button actions", 32).map(actionStepOf);
      break;
    case "verification":
      if (p.verificationDefaultDays !== undefined) out.verificationDefaultDays = p.verificationDefaultDays === null ? null : verificationDays(p.verificationDefaultDays);
      if (p.ownerPropertyId !== undefined && p.ownerPropertyId !== null && p.ownerPropertyId !== "") out.ownerPropertyId = idOf(p.ownerPropertyId);
      break;
  }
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
    case "number": {
      const n = finite(value);
      if (p.numberMin !== undefined && n < p.numberMin) fail(`${p.name} must be at least ${p.numberMin}`);
      if (p.numberMax !== undefined && n > p.numberMax) fail(`${p.name} must be at most ${p.numberMax}`);
      return n;
    }
    case "checkbox": return bool(value);
    case "date": return dateOf(value);
    case "verification": return verificationOf(value);
    case "select": case "status": return optionId(value);
    case "person": {
      const ids = [...new Set(list(value, p.name, 256).map((x) => actorOf(x, p.name)))];
      return p.limit === 1 && ids.length > 1 ? ids.slice(0, 1) : ids;
    }
    case "files": case "relation": case "multi_select": {
      const ids = list(value, p.name).map((x) => {
        if (p.type === "multi_select") return optionId(x);
        if (p.type === "relation") return idOf(x);
        return typeof x === "string" && MEDIA.test(x) ? x : fail("a file must reference collection media (files/<sha256>.<ext>)");
      });
      const deduped = [...new Set(ids)];
      return p.type === "relation" && p.limit === 1 && deduped.length > 1 ? deduped.slice(0, 1) : deduped;
    }
    default: return string(value, p.name);
  }
}

export const FILTER_OPERATORS = [
  "is", "is_not", "contains", "does_not_contain", "starts_with", "ends_with", "is_empty", "is_not_empty", "=", "!=", ">", ">=", "<", "<=",
  "before", "after", "on_or_before", "on_or_after", "is_within", "is_checked", "is_unchecked",
  "group_is", "group_is_not", "is_relative_to_today",
] as const;
export type FilterOperator = (typeof FILTER_OPERATORS)[number];
export const RELATIVE_DATES = ["today", "tomorrow", "yesterday", "past_week", "next_week", "past_month", "next_month"] as const;
function strings(raw: unknown, what: string, limit = 5000): string[] {
  return [...new Set(list(raw, what, limit).map((id) => string(id, what)))];
}
function filterValueOf(operator: FilterOperator, v: unknown): CellValue {
  if (operator === "is_within") return oneOf(v, RELATIVE_DATES, "relative date");
  if (v === null || typeof v === "boolean") return v;
  if (typeof v === "number") return finite(v);
  if (typeof v === "string") return string(v, "filter value");
  if (Array.isArray(v)) return strings(v, "filter values");
  const obj = record(v, "filter value");
  if ("state" in obj) return verificationOf(obj);
  return dateOf(obj);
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
  if (f.value !== undefined) out.value = filterValueOf(operator, f.value);
  return out;
}

function chartOf(raw: unknown, propertyId: (v: unknown) => string): ChartConfig {
  const c = record(raw, "chart config");
  const out: ChartConfig = {
    type: oneOf(c.type, ["column", "bar", "line", "donut", "number"], "chart type"),
    yAggregation: oneOf(c.yAggregation, AGGREGATIONS, "chart aggregation"),
  };
  if (c.xPropertyId !== undefined && c.xPropertyId !== null && c.xPropertyId !== "") out.xPropertyId = propertyId(c.xPropertyId);
  if (c.yPropertyId !== undefined && c.yPropertyId !== null && c.yPropertyId !== "") out.yPropertyId = propertyId(c.yPropertyId);
  if (c.stackPropertyId !== undefined && c.stackPropertyId !== null && c.stackPropertyId !== "") out.stackPropertyId = propertyId(c.stackPropertyId);
  if (c.sort !== undefined) out.sort = oneOf(c.sort, ["manual", "x_asc", "x_desc", "y_asc", "y_desc"], "chart sort");
  if (c.hideEmptyGroups !== undefined) out.hideEmptyGroups = bool(c.hideEmptyGroups);
  if (c.hiddenGroups !== undefined) out.hiddenGroups = strings(c.hiddenGroups, "hidden chart groups", 500);
  if (c.colorTheme !== undefined) out.colorTheme = string(c.colorTheme, "chart color theme", 64);
  if (c.colorByValue !== undefined) out.colorByValue = bool(c.colorByValue);
  if (c.height !== undefined) out.height = oneOf(c.height, ["small", "medium", "large", "extra_large"], "chart height");
  if (c.gridLines !== undefined) out.gridLines = oneOf(c.gridLines, ["none", "horizontal", "vertical", "both"], "chart grid lines");
  if (c.axisLabels !== undefined) out.axisLabels = oneOf(c.axisLabels, ["none", "x_axis", "y_axis", "both"], "chart axis labels");
  if (c.legendPosition !== undefined) out.legendPosition = oneOf(c.legendPosition, ["off", "bottom", "side"], "chart legend position");
  if (c.showDataLabels !== undefined) out.showDataLabels = bool(c.showDataLabels);
  if (c.caption !== undefined) out.caption = string(c.caption, "chart caption", 500);
  if (c.yMin !== undefined && c.yMin !== null) out.yMin = finite(c.yMin);
  if (c.yMax !== undefined && c.yMax !== null) out.yMax = finite(c.yMax);
  if (out.yMin !== undefined && out.yMax !== undefined && out.yMin > out.yMax) fail("chart yMin cannot exceed yMax");
  if (c.referenceLines !== undefined) {
    out.referenceLines = list(c.referenceLines, "reference lines", 32).map((rawLine) => {
      const line = record(rawLine, "reference line");
      const entry: ChartReferenceLine = { value: finite(line.value) };
      if (line.label !== undefined) entry.label = string(line.label, "reference line label", 128);
      if (line.color !== undefined) entry.color = colorOf(line.color);
      if (line.dashStyle !== undefined) entry.dashStyle = oneOf(line.dashStyle, ["solid", "dash"], "dash style");
      return entry;
    });
  }
  if (c.cumulative !== undefined) out.cumulative = bool(c.cumulative);
  if (c.smoothLine !== undefined) out.smoothLine = bool(c.smoothLine);
  if (c.fillArea !== undefined) out.fillArea = bool(c.fillArea);
  if (c.groupStyle !== undefined) out.groupStyle = oneOf(c.groupStyle, ["stacked", "percent", "side_by_side"], "chart group style");
  if (c.donutLabels !== undefined) out.donutLabels = oneOf(c.donutLabels, ["none", "value", "name", "name_and_value"], "donut labels");
  if (c.showCenterValue !== undefined) out.showCenterValue = bool(c.showCenterValue);
  return out;
}

function formOf(raw: unknown, propertyId: (v: unknown) => string): FormConfig {
  const fm = record(raw, "form config");
  const questions = unique(list(fm.questions, "form questions", 256).map((rawQ) => {
    const q = record(rawQ, "form question");
    const out: FormQuestion = { id: idOf(q.id), propertyId: propertyId(q.propertyId) };
    if (q.label !== undefined) out.label = string(q.label, "question label", 256);
    if (q.description !== undefined) out.description = string(q.description, "question description", 2000);
    if (q.required !== undefined) out.required = bool(q.required);
    if (q.hidden !== undefined) out.hidden = bool(q.hidden);
    if (q.longAnswer !== undefined) out.longAnswer = bool(q.longAnswer);
    if (q.optionsDisplay !== undefined) out.optionsDisplay = oneOf(q.optionsDisplay, ["list", "dropdown"], "options display");
    if (q.maxSelections !== undefined) out.maxSelections = positiveInt(q.maxSelections, 500, "maxSelections");
    if (q.syncPropertyName !== undefined) out.syncPropertyName = bool(q.syncPropertyName);
    if (q.showWhen !== undefined && q.showWhen !== null) {
      const sw = record(q.showWhen, "form showWhen");
      const op = oneOf(sw.operator, FILTER_OPERATORS, "showWhen operator");
      const cond: FormShowWhen = { propertyId: propertyId(sw.propertyId), operator: op };
      if (sw.value !== undefined) cond.value = filterValueOf(op, sw.value);
      out.showWhen = cond;
    }
    return out;
  }), "form question", false);
  const out: FormConfig = { questions };
  if (fm.title !== undefined) out.title = string(fm.title, "form title", 256);
  if (fm.description !== undefined) out.description = string(fm.description, "form description", 10_000);
  if (fm.icon !== undefined) out.icon = fm.icon === null ? null : string(fm.icon, "icon", 120);
  if (fm.cover !== undefined) out.cover = coverOf(fm.cover);
  if (fm.buttonText !== undefined) out.buttonText = string(fm.buttonText, "form button text", 128);
  if (fm.buttonColor !== undefined) out.buttonColor = colorOf(fm.buttonColor);
  if (fm.confirmationTitle !== undefined) out.confirmationTitle = string(fm.confirmationTitle, "confirmation title", 256);
  if (fm.confirmationBody !== undefined) out.confirmationBody = string(fm.confirmationBody, "confirmation body", 4000);
  if (fm.closed !== undefined) out.closed = bool(fm.closed);
  if (fm.anonymous !== undefined) out.anonymous = bool(fm.anonymous);
  return out;
}

function feedOf(raw: unknown): FeedConfig {
  const fd = record(raw, "feed config");
  const out: FeedConfig = {};
  if (fd.excerptLines !== undefined) out.excerptLines = nonNegativeInt(fd.excerptLines, 20, "excerptLines");
  if (fd.showCover !== undefined) out.showCover = bool(fd.showCover);
  if (fd.showComposer !== undefined) out.showComposer = bool(fd.showComposer);
  if (fd.showAuthor !== undefined) out.showAuthor = bool(fd.showAuthor);
  return out;
}

export function checkDatabaseView(raw: unknown, properties: DatabaseProperty[]): DatabaseView {
  const v = record(raw, "database view");
  const out: DatabaseView = { id: idOf(v.id), name: nameOf(v.name, "view name"), layout: oneOf(v.layout, LAYOUTS, "layout") };
  const ids = new Map(properties.map((p) => [p.id, p]));
  const propertyId = (x: unknown) => ids.get(idOf(x))?.id ?? fail(`unknown property "${x}" in view`);
  if (v.hidden !== undefined) {
    out.hidden = strings(v.hidden, "hidden properties")
      .map(propertyId)
      .filter((id) => out.layout === "gallery" || ids.get(id)?.type !== "title");
  }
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
    if (g.statusBy !== undefined) group.statusBy = oneOf(g.statusBy, ["option", "group"], "status grouping");
    if (g.rangeStart !== undefined && g.rangeStart !== null) group.rangeStart = finite(g.rangeStart);
    if (g.rangeEnd !== undefined && g.rangeEnd !== null) group.rangeEnd = finite(g.rangeEnd);
    if (group.rangeStart !== undefined && group.rangeEnd !== undefined && group.rangeStart > group.rangeEnd) fail("group rangeStart cannot exceed rangeEnd");
    if (g.hidden !== undefined) group.hidden = strings(g.hidden, "hidden groups");
    out[key] = group;
  }
  for (const k of ["dateId", "endDateId"] as const) {
    if (!v[k]) continue;
    const id = propertyId(v[k]);
    if (!DATE_LIKE_TYPES.includes(ids.get(id)!.type)) fail("a calendar or timeline uses a date or timestamp property");
    out[k] = id;
  }
  if (v.wrap !== undefined) out.wrap = bool(v.wrap);
  if (v.rail !== undefined) out.rail = bool(v.rail);
  if (v.preview !== undefined) out.preview = oneOf(v.preview, ["none", "cover", "content", "files"], "card preview");
  if (v.fit !== undefined) out.fit = oneOf(v.fit, ["contain", "cover"], "image fit");
  if (v.size !== undefined) out.size = oneOf(v.size, ["small", "medium", "large"], "card size");
  if (v.calendar !== undefined) out.calendar = oneOf(v.calendar, ["month", "week"], "calendar mode");
  if (v.zoom !== undefined) out.zoom = oneOf(v.zoom, TIMELINE_ZOOMS, "timeline zoom");
  if (v.frozenColumns !== undefined) out.frozenColumns = nonNegativeInt(v.frozenColumns, 16, "frozenColumns");
  if (v.showVerticalLines !== undefined) out.showVerticalLines = bool(v.showVerticalLines);
  if (v.loadLimit !== undefined) {
    if (v.loadLimit === null) out.loadLimit = null;
    else if (LOAD_LIMITS.includes(v.loadLimit as (typeof LOAD_LIMITS)[number])) out.loadLimit = v.loadLimit as (typeof LOAD_LIMITS)[number];
    else fail(`loadLimit must be one of ${LOAD_LIMITS.join(", ")} or null`);
  }
  if (v.openPagesIn !== undefined) out.openPagesIn = oneOf(v.openPagesIn, ["side", "center", "full"], "openPagesIn");
  if (v.colorColumns !== undefined) out.colorColumns = bool(v.colorColumns);
  if (v.cardLayout !== undefined) out.cardLayout = oneOf(v.cardLayout, ["list", "compact"], "cardLayout");
  if (v.showWeekends !== undefined) out.showWeekends = bool(v.showWeekends);
  if (v.startDayOfWeek !== undefined) {
    if (v.startDayOfWeek === 0 || v.startDayOfWeek === 1) out.startDayOfWeek = v.startDayOfWeek;
    else fail("startDayOfWeek must be 0 or 1");
  }
  if (v.tableProperties !== undefined) out.tableProperties = strings(v.tableProperties, "table properties").map(propertyId);
  if (v.arrowsBy !== undefined && v.arrowsBy !== null && v.arrowsBy !== "") {
    const id = propertyId(v.arrowsBy);
    if (ids.get(id)?.type !== "relation") fail("arrowsBy must reference a relation property");
    out.arrowsBy = id;
  }
  if (v.showPropertyNames !== undefined) out.showPropertyNames = bool(v.showPropertyNames);
  if (v.subtasks !== undefined && v.subtasks !== null) {
    const st = record(v.subtasks, "subtasks config");
    const subtasks: NonNullable<DatabaseView["subtasks"]> = {
      mode: oneOf(st.mode, ["nested", "flattened", "hidden", "disabled"], "subtasks mode"),
    };
    if (st.toggleColumnId !== undefined && st.toggleColumnId !== null && st.toggleColumnId !== "") subtasks.toggleColumnId = propertyId(st.toggleColumnId);
    if (st.filterScope !== undefined) subtasks.filterScope = oneOf(st.filterScope, ["parents_only", "parents_and_subitems", "subitems_only"], "subtasks filterScope");
    out.subtasks = subtasks;
  }
  if (v.conditionalColors !== undefined) {
    out.conditionalColors = unique(list(v.conditionalColors, "conditional colors", 64).map((rawRule) => {
      const r = record(rawRule, "conditional color rule");
      const rule: ConditionalColorRule = { id: idOf(r.id), enabled: bool(r.enabled), color: colorOf(r.color) };
      if (r.scope !== undefined) rule.scope = oneOf(r.scope, ["row", "cell"], "conditional color scope");
      if (r.matchOptionColors !== undefined) rule.matchOptionColors = bool(r.matchOptionColors);
      if (r.propertyId !== undefined && r.propertyId !== null && r.propertyId !== "") rule.propertyId = propertyId(r.propertyId);
      if (r.filter !== undefined && r.filter !== null) rule.filter = filterOf(r.filter, propertyId);
      return rule;
    }), "conditional color rule", false);
  }
  if (v.chart !== undefined && v.chart !== null) out.chart = chartOf(v.chart, propertyId);
  if (v.form !== undefined && v.form !== null) out.form = formOf(v.form, propertyId);
  if (v.feed !== undefined && v.feed !== null) out.feed = feedOf(v.feed);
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
    if (p.type === "verification" && p.ownerPropertyId && !properties.some((owner) => owner.id === p.ownerPropertyId && ["person", "created_by", "last_edited_by"].includes(owner.type))) {
      fail("a verification owner must reference a person, created_by or last_edited_by property");
    }
  }
}
function checkTemplates(templates: DatabaseTemplate[]) {
  if (templates.filter((t) => t.isDefault).length > 1) fail("only one default row template is allowed");
  return unique(templates, "template");
}

function pageLayoutOf(raw: unknown, propertyId: (v: unknown) => string): PageLayoutConfig {
  const pl = record(raw, "page layout");
  const out: PageLayoutConfig = {};
  if (pl.pinned !== undefined) out.pinned = strings(pl.pinned, "pinned properties").map(propertyId);
  if (pl.visibility !== undefined) {
    out.visibility = Object.fromEntries(
      Object.entries(record(pl.visibility, "property visibility")).map(([k, v]) => [
        propertyId(k),
        oneOf(v, ["always", "hide_when_empty", "always_hide"], "property visibility"),
      ]),
    );
  }
  if (pl.sections !== undefined) {
    out.sections = unique(list(pl.sections, "page layout sections", 64).map((rawSection) => {
      const s = record(rawSection, "page layout section");
      const section: PageLayoutSection = {
        id: idOf(s.id),
        name: nameOf(s.name, "section name"),
        propertyIds: strings(s.propertyIds, "section properties").map(propertyId),
      };
      if (s.collapsed !== undefined) section.collapsed = bool(s.collapsed);
      return section;
    }), "page layout section", false);
  }
  if (pl.modules !== undefined) out.modules = [...new Set(list(pl.modules, "page layout modules", 32).map((m) => string(m, "module", 64)))];
  if (pl.detailsPanel !== undefined) out.detailsPanel = bool(pl.detailsPanel);
  if (pl.backlinks !== undefined) out.backlinks = oneOf(pl.backlinks, ["always", "hover", "off"], "backlinks");
  if (pl.fullWidth !== undefined) out.fullWidth = bool(pl.fullWidth);
  if (pl.showPropertyIcons !== undefined) out.showPropertyIcons = bool(pl.showPropertyIcons);
  if (pl.subitemsDisplay !== undefined) out.subitemsDisplay = oneOf(pl.subitemsDisplay, ["section", "property", "off"], "subitemsDisplay");
  if (pl.structure !== undefined) out.structure = oneOf(pl.structure, ["simple", "tabbed"], "page layout structure");
  return out;
}

function automationOf(raw: unknown, propertyId: (v: unknown) => string, viewIds: ReadonlySet<string>): DatabaseAutomation {
  const a = record(raw, "automation");
  const triggers = list(a.triggers, "automation triggers", 16).map((rawTrigger): AutomationTrigger => {
    const t = record(rawTrigger, "automation trigger");
    const type = oneOf(t.type, ["page_added", "property_edited"], "trigger type");
    if (type === "page_added") return { type };
    const out: Extract<AutomationTrigger, { type: "property_edited" }> = { type };
    if (t.propertyId !== undefined && t.propertyId !== null && t.propertyId !== "") out.propertyId = propertyId(t.propertyId);
    if (t.operator !== undefined && t.operator !== null && t.operator !== "") {
      const op = oneOf(t.operator, FILTER_OPERATORS, "trigger operator");
      out.operator = op;
      if (t.value !== undefined) out.value = filterValueOf(op, t.value);
    } else if (t.value !== undefined) {
      out.value = filterValueOf("is", t.value);
    }
    return out;
  });
  const actions = list(a.actions, "automation actions", 32).map(actionStepOf);
  const out: DatabaseAutomation = { id: idOf(a.id), name: nameOf(a.name, "automation name"), enabled: bool(a.enabled), triggers, actions };
  if (a.viewId !== undefined && a.viewId !== null && a.viewId !== "") {
    const vid = idOf(a.viewId);
    if (!viewIds.has(vid)) fail(`unknown view "${vid}" in automation`);
    out.viewId = vid;
  }
  if (a.triggerMatch !== undefined) out.triggerMatch = oneOf(a.triggerMatch, ["any", "all"], "triggerMatch");
  if (a.lastError !== undefined && a.lastError !== null && a.lastError !== "") out.lastError = string(a.lastError, "lastError", 1000);
  return out;
}

/** Validate the full scene at every persistence boundary, including row/template documents. */
export function checkDatabase(raw: unknown, checkDoc: CheckDoc): DatabaseDoc {
  const d = record(raw, "database");
  if (d.type !== "database" || d.version !== 1) fail("expected a database, version 1");
  if (new TextEncoder().encode(JSON.stringify(d)).length > 16 * 1024 * 1024) throw new EtudeError("that database is too big (16 MB at most)", 413);
  const properties = list(d.properties, "properties", 512).map(propertyOf);
  checkProperties(properties);
  const propMap = new Map(properties.map((p) => [p.id, p]));
  const propertyId = (x: unknown) => propMap.get(idOf(x))?.id ?? fail(`unknown property "${x}"`);
  const selfRelationId = (x: unknown, what: string) => {
    const id = propertyId(x);
    const prop = propMap.get(id)!;
    if (prop.type !== "relation" || (prop.databaseId && prop.databaseId !== "self")) fail(`${what} must reference a self-relation property`);
    return id;
  };
  const propsOf = propsReader(properties);
  const views = unique(list(d.views, "views", 256).map((v) => checkDatabaseView(v, properties)), "view", false);
  if (!views.length) fail("keep at least one database view");
  const viewIds = new Set(views.map((v) => v.id));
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
    const row: DatabaseRow = {
      ...pageOf(r, propsOf, checkDoc), uniqueId, created: timestamp(r.created), updated: timestamp(r.updated),
      order: finite(r.order), archived: bool(r.archived),
    };
    if (r.createdBy !== undefined && r.createdBy !== null && r.createdBy !== "") row.createdBy = actorOf(r.createdBy, "createdBy");
    if (r.updatedBy !== undefined && r.updatedBy !== null && r.updatedBy !== "") row.updatedBy = actorOf(r.updatedBy, "updatedBy");
    return row;
  }), "row");
  const out: DatabaseDoc = { type: "database", version: 1, description: string(d.description ?? "", "description"), properties, views, rows, templates, nextUniqueId };
  if (d.activeViewId !== undefined) out.activeViewId = views.find((v) => v.id === d.activeViewId)?.id ?? fail("unknown active view");
  if (d.locked !== undefined) out.locked = bool(d.locked);
  if (d.people !== undefined) out.people = unique(list(d.people, "people", 500).map(personOf), "person", false);
  if (d.subitems !== undefined && d.subitems !== null) {
    const sub = record(d.subitems, "subitems");
    const parentPropertyId = selfRelationId(sub.parentPropertyId, "parentPropertyId");
    const childPropertyId = selfRelationId(sub.childPropertyId, "childPropertyId");
    if (parentPropertyId === childPropertyId) fail("subitems parent and child properties must be distinct");
    out.subitems = { enabled: bool(sub.enabled), parentPropertyId, childPropertyId };
  }
  if (d.dependencies !== undefined && d.dependencies !== null) {
    const dep = record(d.dependencies, "dependencies");
    const blockingPropertyId = selfRelationId(dep.blockingPropertyId, "blockingPropertyId");
    const blockedByPropertyId = selfRelationId(dep.blockedByPropertyId, "blockedByPropertyId");
    if (blockingPropertyId === blockedByPropertyId) fail("dependencies blocking and blockedBy properties must be distinct");
    const dependencies: DependenciesConfig = {
      enabled: bool(dep.enabled),
      blockingPropertyId,
      blockedByPropertyId,
      shiftMode: oneOf(dep.shiftMode, ["shift_overlapping", "shift_maintain_gap", "no_shift"], "dependency shiftMode"),
    };
    if (dep.avoidWeekends !== undefined) dependencies.avoidWeekends = bool(dep.avoidWeekends);
    out.dependencies = dependencies;
  }
  if (d.automations !== undefined) {
    out.automations = unique(list(d.automations, "automations", 64).map((a) => automationOf(a, propertyId, viewIds)), "automation", false);
  }
  if (d.pageLayout !== undefined && d.pageLayout !== null) out.pageLayout = pageLayoutOf(d.pageLayout, propertyId);
  if (d.deletedProperties !== undefined) {
    const rowIds = new Set(rows.map((r) => r.id));
    out.deletedProperties = list(d.deletedProperties, "deleted properties", MAX_DELETED_PROPERTIES).map((rawEntry) => {
      const e = record(rawEntry, "deleted property");
      const property = propertyOf(e.property);
      if (property.type === "title") fail("the title property cannot be in deletedProperties");
      const entry: DeletedPropertyEntry = { property, deletedAt: timestamp(e.deletedAt) };
      if (e.values !== undefined && e.values !== null && typeof e.values === "object" && !Array.isArray(e.values) && !isComputed(property.type)) {
        const optFn = property.options ? optionMap(property) : idOf;
        const values: Record<string, CellValue> = {};
        for (const [rowId, rawVal] of Object.entries(e.values as Record<string, unknown>)) {
          if (!rowIds.has(rowId) || !isNonEmptyCellValue(rawVal as CellValue | undefined)) continue;
          try {
            const checked = cellOf(property, rawVal, optFn);
            if (isNonEmptyCellValue(checked)) values[rowId] = checked;
          } catch {
            // Skip invalid or corrupt stashed cell entries so legacy/corrupt documents still load.
          }
        }
        if (Object.keys(values).length) entry.values = values;
      }
      return entry;
    });
  }
  return out;
}

export function uniqueLabel(p: DatabaseProperty, row: DatabaseRow): string {
  return (p.prefix ? p.prefix.replace(/-$/, "") + "-" : "") + row.uniqueId;
}

/** Include searchable labels, not opaque option keys, alongside each page's plain text. */
export function databaseText(db: DatabaseDoc, docText: (doc: DocNode) => string): string {
  const lines = [db.description, ...db.properties.map((p) => p.name)];
  const labels = new Map(db.properties.map((p) => [p.id, new Map(p.options?.map((o) => [o.id, o.name]))]));
  const people = new Map((db.people ?? []).map((person) => [person.id, person.name]));
  const personLabel = (id: string | undefined) => id ? people.get(id) ?? id : "";
  for (const row of db.rows) {
    const values: string[] = [];
    for (const p of db.properties) {
      const v = row.props[p.id];
      if (p.type === "unique_id") values.push(uniqueLabel(p, row));
      else if (p.type === "created_time") values.push(row.created);
      else if (p.type === "last_edited_time") values.push(row.updated);
      else if (p.type === "created_by") { if (row.createdBy) values.push(personLabel(row.createdBy)); }
      else if (p.type === "last_edited_by") { if (row.updatedBy) values.push(personLabel(row.updatedBy)); }
      else if (p.type === "button" || v == null || p.type === "relation" || p.type === "files") continue;
      else if (p.type === "person") {
        for (const id of Array.isArray(v) ? v : [String(v)]) values.push(personLabel(id));
      } else if (p.type === "verification" && typeof v === "object" && !Array.isArray(v) && "state" in v) {
        values.push(v.state);
        if (v.verifiedBy) values.push(personLabel(v.verifiedBy));
      } else if (p.options) {
        for (const id of Array.isArray(v) ? v : [v]) values.push(labels.get(p.id)?.get(String(id)) ?? "");
      } else if (typeof v === "object" && !Array.isArray(v)) {
        if ("state" in v) values.push(v.state);
        else values.push(v.start, v.end ?? "");
      } else values.push(String(v));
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
function defaults(db: DatabaseDoc, actor?: string): Record<string, CellValue> {
  const props: Record<string, CellValue> = {};
  for (const p of db.properties) {
    if (p.type === "title") props[p.id] = "";
    if (p.type === "checkbox") props[p.id] = false;
    if (p.type === "status") {
      const explicit = p.defaultOptionId && p.options?.some((o) => o.id === p.defaultOptionId) ? p.defaultOptionId : undefined;
      props[p.id] = explicit ?? p.options?.find((o) => o.group === "todo")?.id ?? p.options?.[0]?.id ?? null;
    }
    if (p.type === "select" && p.defaultOptionId && p.options?.some((o) => o.id === p.defaultOptionId)) {
      props[p.id] = p.defaultOptionId;
    }
    if (p.type === "person" && p.defaultPerson) {
      if (p.defaultPerson === "created_by") {
        if (actor) props[p.id] = [actor];
      } else {
        props[p.id] = [p.defaultPerson];
      }
    }
  }
  return props;
}

export function uniquePropertyName(db: DatabaseDoc, base: string): string {
  const stem = (base.trim() || "Property").slice(0, 240);
  const used = new Set(db.properties.map((p) => p.name.toLowerCase()));
  if (!used.has(stem.toLowerCase())) return stem;
  for (let i = 2; i < 10_000; i++) {
    const candidate = `${stem} ${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  fail(`too many properties named "${stem.slice(0, 80)}"`);
}

export function uniqueTemplateName(db: DatabaseDoc, base: string): string {
  const stem = (base.trim() || "Template").slice(0, 240);
  const used = new Set(db.templates.map((t) => t.name.toLowerCase()));
  if (!used.has(stem.toLowerCase())) return stem;
  for (let i = 2; i < 10_000; i++) {
    const candidate = `${stem} ${i}`;
    if (!used.has(candidate.toLowerCase())) return candidate;
  }
  fail(`too many templates named "${stem.slice(0, 80)}"`);
}

export function addPerson(db: DatabaseDoc, input: Omit<DatabasePerson, "id"> & { id?: string }): DatabaseDoc {
  writable(db);
  const person = personOf({ ...input, id: input.id ?? databaseId() });
  const people = unique([...(db.people ?? []), person], "person", false);
  if (people.length > 500) throw new EtudeError("at most 500 people", 413);
  return { ...db, people };
}

export function removePerson(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  requireId(db.people ?? [], id, "person");
  const people = (db.people ?? []).filter((p) => p.id !== id);
  const next: DatabaseDoc = { ...db };
  if (people.length) next.people = people;
  else delete next.people;
  return next;
}

/** Batch path keeps CSV import linear in row count. null explicitly bypasses the default template. */
export function addRows(db: DatabaseDoc, rows: Partial<DatabaseRow>[], templateId?: string | null, actor?: string): DatabaseDoc {
  writable(db);
  if (db.rows.length + rows.length > MAX_ROWS) throw new EtudeError(`at most ${MAX_ROWS} rows`, 413);
  const cleanActor = actor !== undefined && actor !== "" ? actorOf(actor, "actor") : undefined;
  const propsOf = propsReader(db.properties, true);
  const template = templateId === undefined ? db.templates.find((t) => t.isDefault) : templateId === null ? undefined : requireId(db.templates, templateId, "template");
  const init = defaults(db, cleanActor);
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
    const row: DatabaseRow = {
      id, ...styleOf(input, template, true), props, archived: bool(input.archived ?? false),
      created: stamp, updated: stamp, order: finite(input.order ?? order), uniqueId: counter(nextUniqueId++),
    };
    if (cleanActor) {
      row.createdBy = cleanActor;
      row.updatedBy = cleanActor;
    }
    all.push(row);
    order = Math.max(order, row.order + 1);
  }
  return { ...db, rows: all, nextUniqueId };
}
export function addRow(db: DatabaseDoc, input: Partial<DatabaseRow> = {}, templateId?: string | null, actor?: string): DatabaseDoc {
  return addRows(db, [input], templateId, actor);
}
type RowIds = ReadonlySet<string> | readonly string[];

function checkMissingRows(missing: Set<string>) {
  for (const id of missing) throw new EtudeError(`no row with id "${String(id).slice(0, 120)}"`, 404);
}

function isNonEmptyCellValue(value: CellValue | undefined): value is CellValue {
  if (value === undefined || value === null || value === "") return false;
  if (Array.isArray(value) && value.length === 0) return false;
  return true;
}

function nextRowUpdated(prev: string): string {
  return new Date(Math.max(Date.now(), Date.parse(prev) + 1)).toISOString();
}

function syncAndValidateSubitems(
  db: DatabaseDoc,
  rows: DatabaseRow[],
  beforeEdited: ReadonlyMap<string, DatabaseRow>,
  parsedPatch: Record<string, CellValue>,
  cleanActor?: string,
): DatabaseRow[] {
  const sub = db.subitems;
  if (!sub?.enabled) return rows;
  const { parentPropertyId, childPropertyId } = sub;
  const modifiesParent = Object.hasOwn(parsedPatch, parentPropertyId);
  const modifiesChild = Object.hasOwn(parsedPatch, childPropertyId);
  if (!modifiesParent && !modifiesChild) return rows;

  const byId = new Map(rows.map((r) => [r.id, r]));
  const cloned = new Set<string>();
  const mutableRow = (rowId: string): DatabaseRow | undefined => {
    const cur = byId.get(rowId);
    if (!cur) return undefined;
    if (!cloned.has(rowId)) {
      const copy: DatabaseRow = {
        ...cur,
        props: { ...cur.props },
        updated: nextRowUpdated(cur.updated),
        ...(cleanActor ? { updatedBy: cleanActor } : {}),
      };
      byId.set(rowId, copy);
      cloned.add(rowId);
      return copy;
    }
    return cur;
  };
  const arraysEqual = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((x, i) => x === b[i]);

  if (modifiesParent) {
    for (const [rowId, beforeRow] of beforeEdited) {
      const oldParents = subitemLinkIds(beforeRow, parentPropertyId);
      const newParents = subitemLinkIds(byId.get(rowId)!, parentPropertyId);
      for (const oldParentId of oldParents) {
        if (newParents.includes(oldParentId)) continue;
        const parentRow = byId.get(oldParentId);
        if (!parentRow) continue;
        const curChildren = subitemLinkIds(parentRow, childPropertyId);
        if (curChildren.includes(rowId)) {
          mutableRow(oldParentId)!.props[childPropertyId] = curChildren.filter((id) => id !== rowId);
        }
      }
      for (const newParentId of newParents) {
        if (newParentId === rowId) continue;
        const parentRow = byId.get(newParentId);
        if (!parentRow) continue;
        const curChildren = subitemLinkIds(parentRow, childPropertyId);
        if (!curChildren.includes(rowId)) {
          mutableRow(newParentId)!.props[childPropertyId] = [...curChildren, rowId];
        }
      }
    }
  }

  if (modifiesChild) {
    for (const [rowId, beforeRow] of beforeEdited) {
      const oldChildren = subitemLinkIds(beforeRow, childPropertyId);
      const newChildren = subitemLinkIds(byId.get(rowId)!, childPropertyId);
      for (const oldChildId of oldChildren) {
        if (newChildren.includes(oldChildId)) continue;
        const childRow = byId.get(oldChildId);
        if (!childRow) continue;
        const curParents = subitemLinkIds(childRow, parentPropertyId);
        if (curParents.includes(rowId)) {
          mutableRow(oldChildId)!.props[parentPropertyId] = curParents.filter((id) => id !== rowId);
        }
      }
      for (const newChildId of newChildren) {
        if (newChildId === rowId) continue;
        const childRow = byId.get(newChildId);
        if (!childRow) continue;
        const curParents = subitemLinkIds(childRow, parentPropertyId);
        if (!arraysEqual(curParents, [rowId])) {
          // Detach child from any prior parent before re-attaching under rowId.
          for (const prevParentId of curParents) {
            if (prevParentId === rowId) continue;
            const prevParentRow = byId.get(prevParentId);
            if (!prevParentRow) continue;
            const prevChildren = subitemLinkIds(prevParentRow, childPropertyId);
            if (prevChildren.includes(newChildId)) {
              mutableRow(prevParentId)!.props[childPropertyId] = prevChildren.filter((id) => id !== newChildId);
            }
          }
          mutableRow(newChildId)!.props[parentPropertyId] = [rowId];
        }
      }
    }
  }

  const candidateRows = rows.map((r) => byId.get(r.id)!);
  const adj = new Map<string, Set<string>>();
  const addEdge = (parent: string, child: string) => {
    let list = adj.get(parent);
    if (!list) adj.set(parent, list = new Set());
    list.add(child);
  };
  for (const row of candidateRows) {
    for (const childId of subitemLinkIds(row, childPropertyId)) {
      if (byId.has(childId)) addEdge(row.id, childId);
    }
    for (const parentId of subitemLinkIds(row, parentPropertyId)) {
      if (byId.has(parentId)) addEdge(parentId, row.id);
    }
  }
  const canReach = (start: string, target: string): boolean => {
    if (start === target) return true;
    const visited = new Set<string>([start]);
    const queue = [start];
    for (let i = 0; i < queue.length; i++) {
      const cur = queue[i];
      for (const next of adj.get(cur) ?? []) {
        if (next === target) return true;
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }
    return false;
  };
  for (const rowId of beforeEdited.keys()) {
    const row = byId.get(rowId)!;
    if (modifiesParent) {
      for (const parentId of subitemLinkIds(row, parentPropertyId)) {
        if (parentId === rowId || (byId.has(parentId) && canReach(rowId, parentId))) {
          throw new EtudeError("sub-item cycle is not allowed", 400);
        }
      }
    }
    if (modifiesChild) {
      for (const childId of subitemLinkIds(row, childPropertyId)) {
        if (childId === rowId || (byId.has(childId) && canReach(childId, rowId))) {
          throw new EtudeError("sub-item cycle is not allowed", 400);
        }
      }
    }
  }
  return candidateRows;
}

export function updateRows(db: DatabaseDoc, ids: RowIds, patch: Partial<DatabaseRow>, actor?: string): DatabaseDoc {
  writable(db);
  const missing = new Set(ids);
  if (!missing.size) return db;
  const cleanActor = actor !== undefined && actor !== "" ? actorOf(actor, "actor") : undefined;
  const propsOf = propsReader(db.properties, true);
  const parsedPatch = patch.props !== undefined ? propsOf(patch.props) : undefined;
  const tracksSubitems = !!(
    db.subitems?.enabled
    && parsedPatch
    && (Object.hasOwn(parsedPatch, db.subitems.parentPropertyId) || Object.hasOwn(parsedPatch, db.subitems.childPropertyId))
  );
  const beforeEdited = tracksSubitems ? new Map<string, DatabaseRow>() : undefined;
  const orderOnly = patch.order !== undefined
    && patch.props === undefined
    && patch.icon === undefined
    && patch.cover === undefined
    && patch.doc === undefined
    && patch.archived === undefined;
  const rows = db.rows.map((prev) => {
    if (!missing.delete(prev.id)) return prev;
    if (beforeEdited) beforeEdited.set(prev.id, prev);
    if (orderOnly) {
      const nextOrder = finite(patch.order);
      return nextOrder === prev.order ? prev : { ...prev, order: nextOrder };
    }
    const next: DatabaseRow = {
      ...prev, ...styleOf(patch, prev), props: parsedPatch ? { ...prev.props, ...structuredClone(parsedPatch) } : { ...prev.props },
      archived: bool(patch.archived ?? prev.archived), order: finite(patch.order ?? prev.order),
      updated: nextRowUpdated(prev.updated),
    };
    if (cleanActor) next.updatedBy = cleanActor;
    return next;
  });
  checkMissingRows(missing);
  const finalRows = beforeEdited && parsedPatch ? syncAndValidateSubitems(db, rows, beforeEdited, parsedPatch, cleanActor) : rows;
  return { ...db, rows: finalRows };
}
export function editRow(db: DatabaseDoc, id: string, patch: Partial<DatabaseRow>, actor?: string): DatabaseDoc {
  return updateRows(db, [id], patch, actor);
}
export function archiveRows(db: DatabaseDoc, ids: RowIds, actor?: string): DatabaseDoc {
  return updateRows(db, ids, { archived: true }, actor);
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
  if (v.arrowsBy === id) delete v.arrowsBy;
  if (v.calculations) delete v.calculations[id];
  if (v.filter) {
    const filter = withoutFilter(v.filter, id);
    if (filter) v.filter = filter;
    else delete v.filter;
  }
  if (v.conditionalColors) {
    const cleaned: ConditionalColorRule[] = [];
    for (const rule of v.conditionalColors) {
      if (rule.propertyId === id) continue;
      const nextRule = { ...rule };
      if (nextRule.filter) {
        const filter = withoutFilter(nextRule.filter, id);
        if (filter) nextRule.filter = filter;
        else {
          delete nextRule.filter;
          if (!nextRule.matchOptionColors && !nextRule.propertyId) continue;
        }
      }
      cleaned.push(nextRule);
    }
    if (cleaned.length) v.conditionalColors = cleaned;
    else delete v.conditionalColors;
  }
  if (v.chart) {
    if (v.chart.xPropertyId === id) delete v.chart.xPropertyId;
    if (v.chart.yPropertyId === id) delete v.chart.yPropertyId;
    if (v.chart.stackPropertyId === id) delete v.chart.stackPropertyId;
  }
  if (v.form) {
    v.form.questions = v.form.questions
      .filter((q) => !removed || q.propertyId !== id)
      .map((q) => {
        if (q.showWhen?.propertyId !== id) return q;
        const copy = { ...q };
        delete copy.showWhen;
        return copy;
      });
  }
  if (removed) {
    if (v.hidden) v.hidden = v.hidden.filter((k) => k !== id);
    if (v.propertyOrder) v.propertyOrder = v.propertyOrder.filter((k) => k !== id);
    if (v.tableProperties) v.tableProperties = v.tableProperties.filter((k) => k !== id);
    if (v.widths) delete v.widths[id];
    if (v.sorts) v.sorts = v.sorts.filter((s) => s.propertyId !== id);
    if (v.subtasks?.toggleColumnId === id) delete v.subtasks.toggleColumnId;
  }
  return v;
}
const TEXT_TYPES = ["text", "url", "phone", "email"];
function migratedValue(old: DatabaseProperty, p: DatabaseProperty, value: CellValue): CellValue {
  if (value == null) return null;
  if (p.type === old.type) {
    if (p.type === "relation" && (old.databaseId ?? "self") !== (p.databaseId ?? "self")) return [];
    if ((p.type === "relation" || p.type === "person") && p.limit === 1 && Array.isArray(value) && value.length > 1) return value.slice(0, 1);
    if (p.type === "number" && typeof value === "number") {
      let n = value;
      if (p.numberMin !== undefined && n < p.numberMin) n = p.numberMin;
      if (p.numberMax !== undefined && n > p.numberMax) n = p.numberMax;
      return n;
    }
    if (!p.options) return value;
    const present = (id: CellValue) => p.options?.some((o) => o.id === id);
    return Array.isArray(value) ? value.filter(present) : present(value) ? value : null;
  }
  const stringOf = (id: string) => old.options?.find((o) => o.id === id)?.name ?? id;
  const text = Array.isArray(value)
    ? value.map(stringOf).join(", ")
    : typeof value === "object"
      ? ("state" in value ? value.state : value.start)
      : stringOf(String(value));
  if (TEXT_TYPES.includes(p.type)) return text;
  if (p.type === "number" && text.trim() && Number.isFinite(Number(text))) {
    let n = Number(text);
    if (p.numberMin !== undefined && n < p.numberMin) n = p.numberMin;
    if (p.numberMax !== undefined && n > p.numberMax) n = p.numberMax;
    return n;
  }
  if (p.type === "date" && isDatabaseDate(text)) return { start: text };
  if (p.type === "checkbox" && /^(?:true|false|0|1)$/i.test(text)) return /^(?:true|1)$/i.test(text);
  if (p.type === "person") {
    const items = [...new Set(text.split(",").map((s) => s.trim()).filter((s) => s.length > 0 && s.length <= 128))];
    return p.limit === 1 ? items.slice(0, 1) : items;
  }
  if (p.type === "verification") {
    return /^(?:verified|true|1)$/i.test(text.trim()) ? { state: "verified" } : { state: "unverified" };
  }
  if (p.options) {
    const choices = p.options.filter((o) => o.name === text || o.id === value || Array.isArray(value) && value.includes(o.id));
    return p.type === "multi_select" ? choices.map((o) => o.id) : choices[0]?.id ?? null;
  }
  return null;
}

function cleanPageLayout(layout: PageLayoutConfig, id: string): PageLayoutConfig {
  const next = structuredClone(layout);
  if (next.pinned) next.pinned = next.pinned.filter((k) => k !== id);
  if (next.visibility) delete next.visibility[id];
  if (next.sections) next.sections = next.sections.map((s) => ({ ...s, propertyIds: s.propertyIds.filter((k) => k !== id) }));
  return next;
}

/** Drops the values steps set on this database's properties that `keep` refuses. Another database's keys are its own. */
function cleanActions(steps: DatabaseActionStep[], keep: (key: string) => boolean): DatabaseActionStep[] {
  return steps.map((step) => {
    if ((step.type !== "edit_row" && step.type !== "add_row") || !step.props) return step;
    if (step.type === "add_row" && step.databaseId && step.databaseId !== "self") return step;
    const entries = Object.entries(step.props);
    const kept = entries.filter(([key]) => keep(key));
    return kept.length === entries.length ? step : { ...step, props: Object.fromEntries(kept) };
  });
}

/** Whether a step's key (an id, or a name in any case) names one of these properties, and one that can be written. */
function writableKeys(properties: DatabaseProperty[]): (key: string) => boolean {
  const open = properties.filter((p) => !isComputed(p.type));
  const ids = new Set(open.map((p) => p.id)), names = new Set(open.map((p) => p.name.toLowerCase()));
  return (key) => ids.has(key) || names.has(key.toLowerCase());
}

function cleanAutomations(automations: DatabaseAutomation[], id: string, removed: boolean, keep: (key: string) => boolean): DatabaseAutomation[] {
  return automations.map((auto) => {
    const triggers = auto.triggers.flatMap((t): AutomationTrigger[] => {
      if (t.type !== "property_edited" || t.propertyId !== id) return [t];
      if (removed) return [];
      return [{ type: "property_edited", propertyId: id }];
    });
    const actions = cleanActions(auto.actions, keep);
    const disabled = removed && auto.triggers.length > 0 && triggers.length === 0;
    return { ...auto, triggers, actions, ...(disabled ? { enabled: false } : {}) };
  });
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
    if (changedType && p.type === "verification" && p.ownerPropertyId === old.id) {
      const copy = { ...p };
      delete copy.ownerPropertyId;
      return copy;
    }
    return p;
  });
  checkProperties(properties);
  // A step that sets a property nobody can write any more would stop its button or automation from running at all.
  const gone = !next || (changedType && isComputed(next.type));
  // A key is read as an id before it's read as a name.
  const keep = (key: string) => !gone ||
    (key !== old.id && (stableIds.has(key) || key.toLowerCase() !== old.name.toLowerCase()));
  if (gone) {
    properties.forEach((p, i) => {
      if (p.type === "button" && p.actions) properties[i] = { ...p, actions: cleanActions(p.actions, keep) };
    });
  }
  const stamp = now();
  function migrate<T extends RowPage>(page: T): T {
    const value = page.props[old.id];
    if (value === undefined) return page;
    const props = { ...page.props };
    if (!next || isComputed(next.type)) delete props[old.id];
    else {
      const migrated = migratedValue(old, next, value);
      if (
        value === migrated
        || (Array.isArray(value) && Array.isArray(migrated) && value.length === migrated.length && value.every((x, i) => x === migrated[i]) && !changedType)
      ) return page;
      props[old.id] = migrated;
    }
    return { ...page, props, ...("updated" in page && { updated: stamp }) };
  }
  const views = changedType ? db.views.map((v) => withoutProperty(v, old.id, !next)) : db.views;
  const out: DatabaseDoc = { ...db, properties, views, rows: db.rows.map(migrate), templates: db.templates.map(migrate) };
  if (changedType && out.subitems && (out.subitems.parentPropertyId === old.id || out.subitems.childPropertyId === old.id)) {
    delete out.subitems;
  }
  if (changedType && out.dependencies && (out.dependencies.blockingPropertyId === old.id || out.dependencies.blockedByPropertyId === old.id)) {
    delete out.dependencies;
  }
  if (changedType && out.automations) {
    out.automations = cleanAutomations(out.automations, old.id, !next, keep);
  }
  if (!next && out.pageLayout) {
    out.pageLayout = cleanPageLayout(out.pageLayout, old.id);
  }
  if (!next) {
    const prior = (db.deletedProperties ?? []).filter((entry) => entry.property.id !== old.id);
    const stashedValues: Record<string, CellValue> = {};
    if (!isComputed(old.type)) {
      for (const row of db.rows) {
        const val = row.props[old.id];
        if (isNonEmptyCellValue(val)) stashedValues[row.id] = structuredClone(val);
      }
    }
    const entry: DeletedPropertyEntry = {
      property: structuredClone(old),
      deletedAt: stamp,
      ...(Object.keys(stashedValues).length ? { values: stashedValues } : {}),
    };
    out.deletedProperties = [...prior, entry].slice(-MAX_DELETED_PROPERTIES);
  }
  return out;
}
/** Granular edits may supply new options without an id. Never allocate ids while replaying a complete scene. */
type PropertyInput = Omit<Partial<DatabaseProperty>, "options"> & { options?: (Partial<DatabaseOption> & { name: string })[] };
function propertyForEdit(input: PropertyInput, old?: DatabaseProperty) {
  const options = Array.isArray(input.options) ? input.options.map((o) => {
    if (!o || typeof o !== "object" || o.id !== undefined) return o;
    const same = old?.options?.find((item) => item.name === o.name);
    return { ...o, id: same?.id ?? databaseId() };
  }) : input.options;
  const merged: Record<string, unknown> = { ...old, ...input, ...(options !== undefined && { options }), id: old?.id ?? input.id ?? databaseId() };
  if (typeof merged.defaultOptionId === "string" && Array.isArray(merged.options) && !merged.options.some((o) => o && typeof o === "object" && (o as { id?: unknown }).id === merged.defaultOptionId)) {
    delete merged.defaultOptionId;
  }
  return propertyOf(merged);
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
export function restoreProperty(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  const deleted = db.deletedProperties ?? [];
  const entry = deleted.find((e) => e.property.id === id);
  if (!entry) throw new EtudeError(`no deleted property with id "${String(id).slice(0, 120)}"`, 404);
  const prop = structuredClone(entry.property);
  if (db.properties.some((p) => p.id === prop.id)) prop.id = databaseId();
  prop.name = uniquePropertyName(db, prop.name);
  if (prop.type === "relation") {
    delete prop.inverseId;
    delete prop.inverseName;
  }
  if (prop.type === "rollup" && prop.relationId && !db.properties.some((p) => p.type === "relation" && p.id === prop.relationId)) {
    delete prop.relationId;
    delete prop.targetId;
  }
  if (prop.type === "verification" && prop.ownerPropertyId && !db.properties.some((p) => p.id === prop.ownerPropertyId && ["person", "created_by", "last_edited_by"].includes(p.type))) {
    delete prop.ownerPropertyId;
  }
  // Its steps may set properties deleted since.
  if (prop.type === "button" && prop.actions) prop.actions = cleanActions(prop.actions, writableKeys(db.properties));
  const restoredProp = propertyOf(prop);
  const properties = [...db.properties, restoredProp];
  checkProperties(properties);
  const remaining = deleted.filter((e) => e !== entry);
  let rows = db.rows;
  if (entry.values && !isComputed(restoredProp.type)) {
    const optFn = restoredProp.options ? optionMap(restoredProp) : idOf;
    let restoredAny = false;
    const nextRows = db.rows.map((row) => {
      if (row.props[restoredProp.id] !== undefined || !Object.hasOwn(entry.values!, row.id)) return row;
      const rawVal = entry.values![row.id];
      if (!isNonEmptyCellValue(rawVal)) return row;
      try {
        const checked = cellOf(restoredProp, rawVal, optFn);
        if (!isNonEmptyCellValue(checked)) return row;
        restoredAny = true;
        return {
          ...row,
          props: { ...row.props, [restoredProp.id]: structuredClone(checked) },
          updated: nextRowUpdated(row.updated),
        };
      } catch {
        return row;
      }
    });
    if (restoredAny) rows = nextRows;
  }
  const next: DatabaseDoc = { ...db, properties, rows };
  if (remaining.length) next.deletedProperties = remaining;
  else delete next.deletedProperties;
  return next;
}
export function purgeDeletedProperty(db: DatabaseDoc, id: string): DatabaseDoc {
  writable(db);
  const deleted = db.deletedProperties ?? [];
  const entry = deleted.find((e) => e.property.id === id);
  if (!entry) throw new EtudeError(`no deleted property with id "${String(id).slice(0, 120)}"`, 404);
  const remaining = deleted.filter((e) => e !== entry);
  const next: DatabaseDoc = { ...db };
  if (remaining.length) next.deletedProperties = remaining;
  else delete next.deletedProperties;
  return next;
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
  const automations = db.automations?.map((a) => {
    if (a.viewId !== id) return a;
    const copy = { ...a };
    delete copy.viewId;
    return copy;
  });
  return {
    ...db,
    views,
    ...(db.activeViewId === id && { activeViewId: views[0].id }),
    ...(automations !== undefined && { automations }),
  };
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

// ---------------------------------------------------------------- Shared Structural Helpers

function parseIsoMs(iso: string): number {
  return Date.parse(iso.includes("T") && !/(?:Z|[+-]\d\d:\d\d)$/.test(iso) ? iso + "Z" : iso);
}

export type VerificationStatus = "verified" | "expired" | "unverified";

export function verificationStatus(v: CellValue | undefined, nowIso?: string): VerificationStatus {
  if (!v || typeof v !== "object" || Array.isArray(v) || !("state" in v)) return "unverified";
  if (v.state !== "verified") return "unverified";
  if (v.end) {
    const nowMs = nowIso ? parseIsoMs(nowIso) : Date.now();
    const endIso = /^\d{4}-\d{2}-\d{2}$/.test(v.end) ? `${v.end}T23:59:59.999Z` : v.end;
    if (Number.isFinite(nowMs) && parseIsoMs(endIso) < nowMs) return "expired";
  }
  return "verified";
}

function subitemLinkIds(row: DatabaseRow, propId: string): string[] {
  const value = row.props[propId];
  return Array.isArray(value) ? value : [];
}

function subitemChildAdjacency(db: DatabaseDoc): Map<string, Set<string>> {
  const adj = new Map<string, Set<string>>();
  if (!db.subitems) return adj;
  const { parentPropertyId, childPropertyId } = db.subitems;
  const addEdge = (parent: string, child: string) => {
    if (parent === child) return;
    let list = adj.get(parent);
    if (!list) adj.set(parent, list = new Set());
    list.add(child);
  };
  for (const row of db.rows) {
    for (const child of subitemLinkIds(row, childPropertyId)) addEdge(row.id, child);
    const parent = subitemLinkIds(row, parentPropertyId)[0];
    if (parent) addEdge(parent, row.id);
  }
  return adj;
}

export function subitemDescendants(db: DatabaseDoc, rootIds: Iterable<string>): Set<string> {
  const descendants = new Set<string>();
  if (!db.subitems) return descendants;
  const roots = new Set(rootIds);
  if (!roots.size) return descendants;
  const rowIds = new Set(db.rows.map((r) => r.id));
  const adj = subitemChildAdjacency(db);
  const queue = [...roots];
  const visited = new Set<string>(roots);
  for (let i = 0; i < queue.length; i++) {
    const id = queue[i];
    const children = adj.get(id);
    if (!children) continue;
    for (const childId of children) {
      if (!rowIds.has(childId) || visited.has(childId)) continue;
      visited.add(childId);
      descendants.add(childId);
      queue.push(childId);
    }
  }
  return descendants;
}
