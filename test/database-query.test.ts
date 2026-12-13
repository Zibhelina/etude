import assert from "node:assert/strict";
import test from "node:test";
import {
  AGGREGATIONS, PROPERTY_TYPES, addProperty, addRows, editProperty, editRow, editView, emptyDatabase,
  type Aggregation, type CellValue, type DatabaseDoc, type DatabaseFilter, type DatabaseProperty,
} from "../src/core/database.ts";
import { aggregate, databaseDocText, formatValue, queryDatabase, type DatabaseQuery } from "../src/core/database-query.ts";

const file = "files/" + "0".repeat(64) + ".png";
const now = "2024-03-01T12:00:00Z";
const projects = addRows(emptyDatabase(), [
  { id: "p", props: { title: "Field guide", status: "doing" } },
  { id: "q", props: { title: "Index", status: "done" } },
  { id: "s", props: { title: "Backlog" } },
]);
const databases = { projects };
const tags = [{ id: "r", name: "Review", color: "grey" }, { id: "g", name: "Graphics", color: "blue" }];
const extra: DatabaseProperty[] = [
  { id: "tags", name: "Tags", type: "multi_select", options: tags },
  { id: "url", name: "Reference", type: "url" }, { id: "email", name: "Contact", type: "email" },
  { id: "phone", name: "Phone", type: "phone" }, { id: "files", name: "Files", type: "files" },
  { id: "project", name: "Project", type: "relation", databaseId: "projects" },
  { id: "linked", name: "Linked", type: "rollup", relationId: "project", targetId: "title", aggregation: "count_all" },
  { id: "weight", name: "Weight", type: "formula", formula: 'prop("Linked") * coalesce(prop("Estimate"), 0)' },
  { id: "created", name: "Created", type: "created_time" }, { id: "updated", name: "Edited", type: "last_edited_time" },
  { id: "id", name: "ID", type: "unique_id", prefix: "TASK" },
];
function sample() {
  const db = extra.reduce((d, p) => addProperty(d, p), emptyDatabase("tasks"));
  const result = addRows(db, [
    { id: "a", props: {
      title: "Draw diagrams", priority: "high", status: "doing", progress: 45, estimate: 15, due: { start: "2024-02-29", end: "2024-03-03" },
      notes: "print ready", url: "https://example.org", email: "team@example.org", phone: "123", files: [file], project: ["p", "q"], tags: ["r", "g"],
    }, doc: { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Card" }, { type: "text", text: "stock" }, { type: "hardBreak" }, { type: "noteLink", attrs: { title: "Supplies" } }] },
      { type: "mathBlock", attrs: { latex: "x^2" } },
    ] } },
    { id: "b", props: {
      title: "Read drafts", priority: "low", status: "todo", progress: 0, estimate: 2, due: { start: "2024-03-01T02:00:00Z" }, tags: ["r"], project: ["q"],
    } },
    { id: "c", props: {
      title: "Collect data", priority: "medium", status: "done", progress: 100, estimate: 15, due: { start: "2024-03-02" }, done: true,
    } },
    { id: "d", props: { title: "Label sources", status: "doing", priority: "low" } },
    { id: "e", props: { title: "Review proofs", priority: "high", status: "done", estimate: 8 }, archived: true },
  ]);
  for (const [i, row] of result.rows.entries()) {
    row.created = "2024-02-2" + (5 + i) + "T13:00:00Z";
    row.updated = "2024-03-0" + (1 + i) + "T14:15:00Z";
  }
  return result;
}
function query(db: DatabaseDoc, opts: DatabaseQuery = {}) {
  return queryDatabase(db, { now, databases, ...opts });
}
const ids = (db: DatabaseDoc, opts: DatabaseQuery = {}) => query(db, opts).rows.map(row => row.id).join("");
const filter = (propertyId: string, operator: string, value?: CellValue): DatabaseFilter => ({ propertyId, operator, value });

test("values retain source IDs in rows, expand references, and search page text, links, formulas and formatting", () => {
  const db = sample(), before = structuredClone(db);
  assert.deepEqual(new Set(db.properties.map(p => p.type)), new Set(PROPERTY_TYPES));
  const result = query(db);
  assert.equal(result.rows[0].props.priority, "high");
  assert.equal(result.values.a.priority, "High");
  assert.equal(result.values.a.status, "In progress");
  assert.equal(result.values.a.id, "TASK-1");
  assert.equal(result.values.a.created, db.rows[0].created);
  assert.equal(result.values.b.updated, db.rows[1].updated);
  assert.deepEqual(result.values.a.tags, ["Review", "Graphics"]);
  assert.deepEqual(result.values.a.project, ["Field guide", "Index"]);
  assert.equal(result.values.a.linked, 2);
  assert.equal(result.values.a.weight, 30);
  assert.deepEqual(result.errors, {});
  assert.equal(databaseDocText(db.rows[0].doc), "Cardstock\nSupplies\nx^2");
  for (const search of ["draw", "GRAPHICS", "cardstock", "supplies", "45%", "field guide", "task-1", "x^2"]) assert.equal(ids(db, { search }), "a", search);
  assert.equal(ids(db, { search: "PROOFS" }), "");
  assert.equal(ids(db, { archived: true, search: "proofs" }), "e");
  assert.deepEqual(db, before);
  const db2 = addProperty(db, { id: "label", name: "Label", type: "formula", formula: 'concat("Total ", prop("weight"))' });
  assert.equal(ids(db2, { search: "total 30" }), "a");
});
test("nested filter groups, all property types and operators", () => {
  const db = sample();
  const filterTree: DatabaseFilter = { op: "and", rules: [
    filter("done", "is_unchecked"),
    { op: "or", rules: [
      filter("status", "is", "todo"),
      { op: "and", rules: [filter("status", "is", "In progress"), filter("priority", "is", "high")] },
    ] },
  ] };
  assert.equal(ids(db, { filter: filterTree }), "ab");
  const cases: [string, string, CellValue | undefined, string][] = [
    ["title", "starts_with", "draw", "a"], ["title", "ends_with", "rafts", "b"], ["title", "does_not_contain", "data", "abd"],
    ["notes", "is_not_empty", undefined, "a"], ["notes", "is_empty", undefined, "bcd"], ["notes", "contains", "READY", "a"],
    ["priority", "is_not", "low", "ac"], ["priority", "is", "High", "a"], ["status", "is", "Complete", "c"],
    ["tags", "contains", "g", "a"], ["tags", "contains", "Review", "ab"], ["tags", "is", ["r", "g"], "a"],
    ["progress", ">=", 45, "ac"], ["progress", ">", "45", "c"], ["estimate", "<", 15, "b"],
    ["estimate", "<=", 2, "b"], ["progress", "=", 0, "b"], ["progress", "!=", 0, "acd"],
    ["done", "is_checked", undefined, "c"], ["done", "is_unchecked", undefined, "abd"],
    ["due", "before", "2024-03-01", "a"], ["due", "on_or_before", "2024-03-01", "ab"],
    ["due", "after", "2024-03-01", "c"], ["due", "on_or_after", "2024-03-01", "bc"],
    ["due", "is", "2024-03-01", "b"], ["due", "is_empty", undefined, "d"],
    ["url", "contains", "example.org", "a"], ["email", "ends_with", ".org", "a"], ["phone", "is", "123", "a"],
    ["files", "contains", file, "a"], ["project", "contains", "q", "ab"], ["project", "contains", "index", "ab"],
    ["linked", ">", 0, "ab"], ["weight", "=", 30, "a"], ["id", "is", "task-2", "b"],
    ["created", "before", "2024-02-27", "ab"], ["updated", "on_or_after", "2024-03-03", "cd"],
  ];
  for (const [p, op, value, expected] of cases) assert.equal(ids(db, { filter: filter(p, op, value) }), expected, p + " " + op + " " + value);
});
test("relative date windows include today, stop at seven days or one calendar month and handle leap days", () => {
  const db = addRows(emptyDatabase(), ["2024-01-31", "2024-02-01", "2024-02-23", "2024-02-29", "2024-03-01", "2024-03-02", "2024-03-08", "2024-04-01", "2024-04-02"].map((start, i) => ({ id: String(i), props: { date: { start } } })));
  for (const [window, expected] of Object.entries({
    today: "4", tomorrow: "5", yesterday: "3", past_week: "234", next_week: "456", past_month: "1234", next_month: "4567",
  })) assert.equal(ids(db, { filter: filter("date", "is_within", window) }), expected, window);
  assert.equal(ids(db, { now: "2024-03-31", filter: filter("date", "is_within", "past_month") }), "3456");
});
test("floating dates use the same day in formulas and filters regardless of the machine's timezone", () => {
  let db = addProperty(emptyDatabase(), { id: "day", name: "Today", type: "formula", formula: "today()" });
  db = addProperty(db, { id: "now", name: "Now", type: "formula", formula: "now()" });
  db = addRows(db, [{ id: "entry", props: { date: "2024-03-31" } }]);
  const result = query(db, { now: "2024-03-31T23:45:00-05:00", filter: filter("date", "is_within", "today") });
  assert.equal(result.values.entry.day, "2024-03-31");
  assert.equal(result.values.entry.now, "2024-04-01T04:45:00.000Z");
  assert.equal(query(db, { now: "2024-03-31T23:45" }).values.entry.now, "2024-03-31T23:45:00.000Z");
});
test("ordered stable sorts honor option order, status groups, dates, numbers, text, checkbox and empty-last in both directions", () => {
  const db = sample();
  const asc = (propertyId: string) => ({ propertyId, direction: "asc" as const });
  const desc = (propertyId: string) => ({ propertyId, direction: "desc" as const });
  assert.equal(ids(db, { sorts: [asc("estimate")] }), "bacd");
  assert.equal(ids(db, { sorts: [desc("estimate")] }), "acbd");
  assert.equal(ids(db, { sorts: [asc("priority"), desc("title")] }), "bdca");
  assert.equal(ids(db, { sorts: [asc("priority"), asc("title")] }), "dbca");
  assert.equal(ids(db, { sorts: [desc("done"), asc("title")] }), "cadb");
  assert.equal(ids(db, { sorts: [desc("due")] }), "cbad");
  assert.equal(ids(db, { sorts: [desc("id")] }), "dcba");
  assert.equal(ids(db, { sorts: [desc("created")] }), "dcba");
  assert.equal(ids(db, { sorts: [asc("weight")] }), "cdba");
  const statuses = db.properties.find(p => p.id === "status")!.options!;
  assert.equal(ids(editProperty(db, "status", { options: [...statuses].reverse() }), { sorts: [asc("status")] }), "badc");
  const ordered = editRow(db, "c", { order: -1 });
  assert.equal(ids(ordered, { sorts: [desc("estimate")] }), "cabd");
});
test("views select persistent or temporary grouping, nested lanes, collapse, manual order, hide empty and per-group calculations", () => {
  const db = editView(sample(), "board", {
    group: { propertyId: "status", order: "manual", manual: ["done", "todo", "doing"], collapsed: ["doing"] },
    subgroup: { propertyId: "priority" }, calculations: { title: "count_all", estimate: "sum" },
  });
  const result = query(db, { viewId: "board" });
  assert.deepEqual(result.calculations, { title: 4, estimate: 32 });
  assert.deepEqual(result.groups.map(g => g.key), ["done", "todo", "doing"]);
  const inProgress = result.groups[2];
  assert.equal(inProgress.count, 2);
  assert.equal(inProgress.collapsed, true);
  assert.deepEqual(inProgress.calculations, { title: 2, estimate: 15 });
  assert.deepEqual(inProgress.groups.map(g => [g.label, g.count]), [["Low", 1], ["Medium", 0], ["High", 1]]);
  assert.deepEqual(inProgress.groups[2].calculations, { title: 1, estimate: 15 });
  const hidden = query(db, { view: { ...db.views[1], group: { propertyId: "status", hideEmpty: true } }, search: "Draw" });
  assert.deepEqual(hidden.groups.map(g => g.key), ["doing"]);
  const current = { ...db, activeViewId: "board" };
  assert.equal(query(current).groups.length, 3);
  assert.equal(query(current, { all: true }).groups.length, 0);
  assert.equal(query(current, { viewId: "table" }).groups.length, 0);
});
test("grouping supports multi-value membership, relation options, numbers, empty, checkbox, text and date intervals", () => {
  const db = sample();
  const groups = (propertyId: string, options: Partial<DatabaseQuery["group"]> = {}) =>
    query(db, { group: { propertyId, ...options } }).groups.map(g => [g.label, g.rows.map(r => r.id).join("")]);
  assert.deepEqual(groups("tags", { order: "asc" }), [["Graphics", "a"], ["Review", "ab"], ["No Tags", "cd"]]);
  assert.deepEqual(groups("project"), [["Field guide", "a"], ["Index", "ab"], ["Backlog", ""], ["No Project", "cd"]]);
  assert.deepEqual(groups("done"), [["Unchecked", "abd"], ["Checked", "c"]]);
  assert.deepEqual(groups("notes"), [["print ready", "a"], ["No Notes", "bcd"]]);
  assert.deepEqual(groups("estimate", { order: "asc", bucket: 10 }), [["0 – 10", "b"], ["10 – 20", "ac"], ["No Estimate", "d"]]);
  assert.deepEqual(groups("due", { interval: "day" }), [["2024-02-29", "a"], ["2024-03-01", "b"], ["2024-03-02", "c"], ["No Due date", "d"]]);
  assert.deepEqual(groups("due", { interval: "week" }), [["2024-02-26", "abc"], ["No Due date", "d"]]);
  assert.deepEqual(groups("due", { interval: "month" }), [["2024-02", "a"], ["2024-03", "bc"], ["No Due date", "d"]]);
  assert.deepEqual(groups("due", { interval: "year" }), [["2024", "abc"], ["No Due date", "d"]]);
  assert.deepEqual(groups("due", { interval: "relative", order: "desc" }), [["Tomorrow", "c"], ["Today", "b"], ["Yesterday", "a"], ["No Due date", "d"]]);
});
test("every calculation agrees between footer and linked rollup, including dates, booleans and multi-value cells", () => {
  const target = sample();
  const cases: Record<Aggregation, [string, unknown]> = {
    none: ["estimate", null], show_original: ["estimate", [15, 2, 15]], count_all: ["estimate", 4],
    count_values: ["tags", 3], count_unique: ["tags", 2], count_empty: ["tags", 2], count_not_empty: ["tags", 2],
    percent_empty: ["estimate", 25], percent_not_empty: ["estimate", 75], sum: ["estimate", 32],
    average: ["estimate", 32 / 3], median: ["estimate", 15], min: ["estimate", 2], max: ["estimate", 15], range: ["estimate", 13],
    checked: ["done", 1], unchecked: ["done", 3], percent_checked: ["done", 25], earliest_date: ["due", "2024-02-29"], latest_date: ["due", "2024-03-03"],
    date_range: ["due", { start: "2024-02-29", end: "2024-03-03" }],
  };
  let db = addProperty(emptyDatabase(), { id: "links", name: "Items", type: "relation", databaseId: "items" });
  db = addRows(db, [{ id: "r", props: { links: ["a", "b", "c", "d", "e", "missing"] } }]);
  for (const op of AGGREGATIONS) {
    const [id, expected] = cases[op];
    db = addProperty(db, { id: op, name: op, type: "rollup", relationId: "links", targetId: id, aggregation: op });
    assert.deepEqual(query(target, { calculations: { [id]: op } }).calculations[id] ?? null, expected, op);
  }
  db = addProperty(db, { id: "subtotal", name: "Subtotal", type: "formula", formula: 'sum(prop("show_original"))' });
  db = addProperty(db, { id: "weights", name: "Weights", type: "rollup", relationId: "links", targetId: "weight", aggregation: "sum" });
  const result = query(db, { databases: { items: target, projects } });
  assert.deepEqual(result.errors, {});
  for (const op of AGGREGATIONS) assert.deepEqual(result.values.r[op], cases[op][1], op);
  assert.equal(result.values.r.subtotal, 32);
  assert.equal(result.values.r.weights, 32);
  assert.equal(aggregate([], "sum"), 0);
  assert.equal(aggregate([], "percent_checked"), 0);
  assert.equal(aggregate([null, ""], "median"), null);
  assert.equal(aggregate([2, 8, -1, 4], "median"), 3);
});
test("self relation rollups recurse through distinct rows, detect real cycles and isolate missing targets", () => {
  let db = addProperty(emptyDatabase("tasks"), { id: "children", name: "Parts", type: "relation", databaseId: "self" });
  db = addProperty(db, { id: "total", name: "Total", type: "formula", formula: 'prop("estimate")+prop("subtotal")' });
  db = addProperty(db, { id: "subtotal", name: "Subtotal", type: "rollup", relationId: "children", targetId: "total", aggregation: "sum" });
  db = addRows(db, [
    { id: "whole", props: { title: "Volume", children: ["part"], estimate: 10 } },
    { id: "part", props: { title: "Chapter", estimate: 2 } },
  ]);
  assert.equal(query(db).values.whole.total, 12);
  const cyclic = query(editRow(db, "part", { props: { children: ["whole"] } }));
  assert.equal(cyclic.values.whole.total, "#CYCLE!");
  assert.equal(cyclic.values.part.subtotal, "#CYCLE!");
  assert.equal(cyclic.values.whole.estimate, 10);
  const missing = query(sample(), { databases: {} });
  assert.equal(missing.values.a.weight, "#ERROR!");
  assert.match(missing.errors.a.linked.error, /unavailable/);
});
test("cross-database rollup cycles are detected even when source and target use the same row and property IDs", () => {
  function linked(target: string) {
    let db = addProperty(emptyDatabase(), { id: "next", name: "Next", type: "relation", databaseId: target });
    db = addProperty(db, { id: "sum", name: "Sum", type: "rollup", relationId: "next", targetId: "sum", aggregation: "sum" });
    return addRows(db, [{ id: "a", props: { next: ["a"] } }]);
  }
  const first = linked("second"), second = linked("first");
  assert.equal(query(first, { databases: { first, second } }).values.a.sum, "#CYCLE!");
  const disconnected = editRow(second, "a", { props: { next: [] } });
  assert.equal(query(first, { databases: { first, second: disconnected } }).values.a.sum, 0);
});
test("validation rejects malformed requests before a query, even for an empty database", () => {
  for (const options of [
    { filter: filter("title", "bad") }, { filter: filter("title", "is_within", "other") },
    { group: { propertyId: "missing" } }, { viewId: "missing" }, { now: "2024-02-31" },
    { sorts: [{ propertyId: "missing", direction: "asc" as const }] },
  ]) assert.throws(() => query(emptyDatabase(), options));
});
test("numeric formatting and original values for a rich page", () => {
  const p: DatabaseProperty = { id: "n", type: "number", name: "Number" };
  assert.equal(formatValue(p, 1250), "1,250");
  assert.equal(formatValue({ ...p, format: "integer" }, 2.6), "3");
  assert.equal(formatValue({ ...p, format: "percent" }, 37.5), "37.5%");
  assert.equal(formatValue({ ...p, format: "currency", currency: "USD" }, 12), "$12.00");
  for (const currency of ["EUR", "CAD", "GBP", "BRL"] as const) assert.match(formatValue({ ...p, format: "currency", currency }, 123), /123\.00/);
  assert.equal(formatValue(p, null), "");
  assert.equal(formatValue(p, { start: "2024-03-05", end: "2024-03-06" }), "2024-03-05 → 2024-03-06");
});
