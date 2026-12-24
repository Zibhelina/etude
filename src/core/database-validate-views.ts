import {
  AGGREGATIONS, type CellValue, type ChartConfig, type ChartReferenceLine, type ConditionalColorRule, type DatabaseFilter,
  type DatabaseGrouping, type DatabaseProperty, type DatabaseView, type FeedConfig, type FormConfig, type FormQuestion,
  type FormShowWhen, LAYOUTS, TIMELINE_ZOOMS,
} from "./database-types.ts";
import {
  bool, colorOf, coverOf, DATE_LIKE_TYPES, dateOf, fail, finite, idOf, list, LOAD_LIMITS, nameOf, nonNegativeInt, oneOf,
  positive, positiveInt, record, string, strings, unique, verificationOf,
} from "./database-validate-values.ts";

export const FILTER_OPERATORS = [
  "is", "is_not", "contains", "does_not_contain", "starts_with", "ends_with", "is_empty", "is_not_empty", "=", "!=", ">", ">=", "<", "<=",
  "before", "after", "on_or_before", "on_or_after", "is_within", "is_checked", "is_unchecked",
  "group_is", "group_is_not", "is_relative_to_today",
] as const;

export type FilterOperator = (typeof FILTER_OPERATORS)[number];

export const RELATIVE_DATES = ["today", "tomorrow", "yesterday", "past_week", "next_week", "past_month", "next_month"] as const;

export function filterValueOf(operator: FilterOperator, v: unknown): CellValue {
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
