import type { DocNode } from "./notes-md.ts";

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

export interface RowPage {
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

export const option = (id: string, name: string, color: string, group?: DatabaseOption["group"]): DatabaseOption => ({ id, name, color, ...(group && { group }) });

export const statuses = () => [
  option("todo", "To do", "grey", "todo"), option("doing", "In progress", "blue", "in_progress"), option("done", "Complete", "green", "complete"),
];
