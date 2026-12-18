import assert from "node:assert/strict";
import test from "node:test";
import {
  AGGREGATIONS, CURRENCIES, PROPERTY_TYPES, addPerson, addProperty, addRows, editProperty, editRow, editView, emptyDatabase,
  type Aggregation, type CellValue, type DatabaseDoc, type DatabaseFilter, type DatabaseProperty,
} from "../src/core/database.ts";
import { computeChartData } from "../src/core/database-chart.ts";
import {
  aggregate, databaseDocText, formatDateValue, formatValue, groupBreakdown, matchesFilter, queryDatabase,
  type DatabaseQuery,
} from "../src/core/database-query.ts";
import { enableSubitems, setRowParent } from "../src/core/database-structure.ts";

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
  { id: "owner", name: "Owner", type: "person" },
  { id: "creator", name: "Created by", type: "created_by" },
  { id: "editor", name: "Last edited by", type: "last_edited_by" },
  { id: "approve", name: "Approve", type: "button", buttonLabel: "Mark done" },
  { id: "verified", name: "Verification", type: "verification" },
];
function sample() {
  let db = addPerson(emptyDatabase("tasks"), { id: "u1", name: "Ada Lovelace", email: "ada@example.invalid", color: "purple" });
  db = addPerson(db, { id: "u2", name: "Grace Hopper", email: "grace@example.invalid", color: "blue" });
  db = extra.reduce((d, p) => addProperty(d, p), db);
  const result = addRows(db, [
    { id: "a", props: {
      title: "Draw diagrams", priority: "high", status: "doing", progress: 45, estimate: 15, due: { start: "2024-02-29", end: "2024-03-03" },
      notes: "print ready", url: "https://example.org", email: "team@example.org", phone: "123", files: [file], project: ["p", "q"], tags: ["r", "g"],
      owner: ["u1", "u2"], verified: { state: "verified", verifiedBy: "u1", start: "2024-02-20T00:00:00Z", end: "2024-04-01T00:00:00Z" },
    }, doc: { type: "doc", content: [
      { type: "paragraph", content: [{ type: "text", text: "Card" }, { type: "text", text: "stock" }, { type: "hardBreak" }, { type: "noteLink", attrs: { title: "Supplies" } }] },
      { type: "mathBlock", attrs: { latex: "x^2" } },
    ] } },
    { id: "b", props: {
      title: "Read drafts", priority: "low", status: "todo", progress: 0, estimate: 2, due: { start: "2024-03-01T02:00:00Z" }, tags: ["r"], project: ["q"],
      owner: ["u2"], verified: { state: "verified", verifiedBy: "u2", start: "2024-01-01T00:00:00Z", end: "2024-02-15T00:00:00Z" },
    } },
    { id: "c", props: {
      title: "Collect data", priority: "medium", status: "done", progress: 100, estimate: 15, due: { start: "2024-03-02" }, done: true,
      verified: { state: "verified", verifiedBy: "u1", start: "2024-02-01T00:00:00Z", end: null },
    } },
    { id: "d", props: { title: "Label sources", status: "doing", priority: "low" } },
    { id: "e", props: { title: "Review proofs", priority: "high", status: "done", estimate: 8 }, archived: true },
  ]);
  const creators = ["u1", "u2", "u1", undefined, "u2"];
  const editors = ["u2", "u2", "u1", "u1", "u2"];
  for (const [i, row] of result.rows.entries()) {
    row.created = "2024-02-2" + (5 + i) + "T13:00:00Z";
    row.updated = "2024-03-0" + (1 + i) + "T14:15:00Z";
    if (creators[i]) row.createdBy = creators[i];
    if (editors[i]) row.updatedBy = editors[i];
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
    none: ["estimate", null], show_original: ["estimate", [15, 2, 15]], show_unique: ["tags", ["Review", "Graphics"]],
    count_all: ["estimate", 4],
    count_values: ["tags", 3], count_unique: ["tags", 2], count_empty: ["tags", 2], count_not_empty: ["tags", 2],
    percent_empty: ["estimate", 25], percent_not_empty: ["estimate", 75], sum: ["estimate", 32],
    average: ["estimate", 32 / 3], median: ["estimate", 15], min: ["estimate", 2], max: ["estimate", 15], range: ["estimate", 13],
    checked: ["done", 1], unchecked: ["done", 3], percent_checked: ["done", 25], percent_unchecked: ["done", 75],
    earliest_date: ["due", "2024-02-29"], latest_date: ["due", "2024-03-03"],
    date_range: ["due", { start: "2024-02-29", end: "2024-03-03" }],
    count_per_group: ["status", { todo: 1, in_progress: 2, complete: 1 }],
    percent_per_group: ["status", { todo: 25, in_progress: 50, complete: 25 }],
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

test("new property types: person, created_by, last_edited_by, verification, button across filter/sort/group", () => {
  const db = sample();
  const res = query(db);

  // Person & actor resolution
  assert.deepEqual(res.values.a.owner, ["Ada Lovelace", "Grace Hopper"]);
  assert.deepEqual(res.values.b.owner, ["Grace Hopper"]);
  assert.deepEqual(res.values.c.owner, []);
  assert.equal(res.values.a.creator, "Ada Lovelace");
  assert.equal(res.values.d.creator, null);
  assert.equal(res.values.a.editor, "Grace Hopper");
  assert.equal(res.values.a.approve, "Mark done");

  // Verification structured status (now = 2024-03-01): a active, b expired, c indefinite verified, d unverified
  assert.deepEqual(res.values.a.verified, {
    state: "verified", status: "verified", verifiedBy: "Ada Lovelace", verifiedById: "u1",
    start: "2024-02-20T00:00:00Z", end: "2024-04-01T00:00:00Z",
  });
  assert.equal((res.values.b.verified as { status: string }).status, "expired");
  assert.equal((res.values.c.verified as { status: string }).status, "verified");
  assert.equal((res.values.d.verified as { status: string }).status, "unverified");

  // Filtering: person + "me" alias, created_by/last_edited_by, verification, button excluded
  assert.equal(ids(db, { filter: filter("owner", "contains", "u1") }), "a");
  assert.equal(ids(db, { filter: filter("owner", "contains", "Grace Hopper") }), "ab");
  assert.equal(ids(db, { filter: filter("owner", "contains", "me"), actor: "u1" }), "a");
  assert.equal(ids(db, { filter: filter("owner", "does_not_contain", "me"), actor: "u2" }), "cd");
  assert.equal(ids(db, { filter: filter("owner", "is_empty") }), "cd");
  assert.equal(ids(db, { filter: filter("creator", "is", "me"), actor: "u1" }), "ac");
  assert.equal(ids(db, { filter: filter("editor", "is", "u2") }), "ab");
  assert.equal(ids(db, { filter: filter("verified", "is", "verified") }), "ac");
  assert.equal(ids(db, { filter: filter("verified", "is", "expired") }), "b");
  assert.equal(ids(db, { filter: filter("verified", "is", "unverified") }), "d");
  assert.equal(ids(db, { filter: filter("verified", "is_not", "verified") }), "bd");
  assert.equal(ids(db, { filter: filter("verified", "is_empty") }), "d");
  assert.equal(ids(db, { filter: filter("verified", "is_not_empty") }), "abc");
  // Button excluded from filter, search, sort, and group
  assert.equal(ids(db, { filter: filter("approve", "is", "Mark done") }), "");
  assert.equal(ids(db, { search: "Mark done" }), "");
  assert.equal(ids(db, { sorts: [{ propertyId: "approve", direction: "desc" }] }), "abcd");
  assert.deepEqual(query(db, { group: { propertyId: "approve" } }).groups, []);

  // Sorting: verification orders verified (by expiry soonest first, indefinite last) -> expired -> unverified
  assert.equal(ids(db, { sorts: [{ propertyId: "verified", direction: "asc" }] }), "acbd");
  assert.equal(ids(db, { sorts: [{ propertyId: "verified", direction: "desc" }] }), "dbca");
  assert.equal(ids(db, { sorts: [{ propertyId: "owner", direction: "asc" }] }), "abcd");

  // Grouping: multi-membership person + verification 3 buckets
  assert.deepEqual(
    query(db, { group: { propertyId: "owner" } }).groups.map(g => [g.label, g.rows.map(r => r.id).join("")]),
    [["Ada Lovelace", "a"], ["Grace Hopper", "ab"], ["No Owner", "cd"]],
  );
  assert.deepEqual(
    query(db, { group: { propertyId: "verified" } }).groups.map(g => [g.label, g.rows.map(r => r.id).join("")]),
    [["Verified", "ac"], ["Expired", "b"], ["Unverified", "d"]],
  );
});

test("status group_is/group_is_not, statusBy=group, is_relative_to_today, number rangeStart/rangeEnd, decimal buckets, hidden groups", () => {
  let db = sample();
  const statusProp = db.properties.find(p => p.id === "status")!;
  db = editProperty(db, "status", {
    options: [...statusProp.options!, { id: "qa", name: "In QA", color: "purple", group: "in_progress" }],
  });
  db = editRow(db, "d", { props: { status: "qa" } });

  // Newly added option in "in_progress" automatically matches group_is & statusBy: "group"!
  assert.equal(ids(db, { filter: filter("status", "group_is", "in_progress") }), "ad");
  assert.equal(ids(db, { filter: filter("status", "group_is_not", "in_progress") }), "bc");
  const byGroup = query(db, { group: { propertyId: "status", statusBy: "group", hidden: ["complete"] } });
  assert.deepEqual(
    byGroup.groups.map(g => [g.key, g.label, g.rows.map(r => r.id).join(""), g.hidden]),
    [["todo", "To-do", "b", false], ["in_progress", "In progress", "ad", false], ["complete", "Complete", "c", true]],
  );

  // is_relative_to_today: past:N:unit, this:1:unit, next:N:unit + leap day clamping
  const dateDb = addRows(emptyDatabase(), [
    "2023-03-01", "2024-02-01", "2024-02-26", "2024-02-28", "2024-02-29", "2024-03-01", "2024-03-03", "2024-03-10", "2024-05-01", "2025-03-01",
  ].map((start, i) => ({ id: String(i), props: { date: { start } } })));
  // now = 2024-03-01 (Friday; ISO week Mon 2024-02-26 .. Sun 2024-03-03)
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "this:1:day") }), "5");
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "past:2:day") }), "345");
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "next:2:day") }), "56");
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "this:1:week") }), "23456");
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "this:1:month") }), "567");
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "past:1:month") }), "12345");
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "next:2:month") }), "5678");
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "past:1:year") }), "012345");
  assert.equal(ids(dateDb, { filter: filter("date", "is_relative_to_today", "next:1:year") }), "56789");
  // Direct matchesFilter accepts object form too
  assert.equal(
    matchesFilter(
      { propertyId: "date", operator: "is_relative_to_today", value: { direction: "this", count: 1, unit: "week" } as unknown as CellValue },
      dateDb,
      dateDb.rows[2],
      { date: { start: "2024-02-26" } },
      { today: "2024-03-01" },
    ),
    true,
  );

  // Number grouping with rangeStart/rangeEnd and decimal bucket = 0.5
  let numDb = addProperty(emptyDatabase(), { id: "score", name: "Score", type: "number" });
  numDb = addRows(numDb, [
    { id: "r1", props: { score: -0.5 } },
    { id: "r2", props: { score: 0.2 } },
    { id: "r3", props: { score: 0.7 } },
    { id: "r4", props: { score: 1.5 } },
    { id: "r5", props: { score: null } },
  ]);
  const ranged = query(numDb, { group: { propertyId: "score", bucket: 0.5, rangeStart: 0, rangeEnd: 1 } });
  assert.deepEqual(
    ranged.groups.map(g => [g.label, g.rows.map(r => r.id).join("")]),
    [["< 0", "r1"], ["0 – 0.5", "r2"], ["0.5 – 1", "r3"], ["≥ 1", "r4"], ["No Score", "r5"]],
  );
});

test("locale-aware formatDateValue (6 date formats x 3 time formats) and formatValue (21 currencies, plain vs comma, rich, verification, breakdowns)", () => {
  const iso = "2024-03-01T14:15:00Z";
  assert.equal(formatDateValue(iso, { dateFormat: "full", timeFormat: "12_hour" }, "en-US"), "March 1, 2024 2:15 PM");
  assert.equal(formatDateValue(iso, { dateFormat: "short", timeFormat: "24_hour" }, "en-US"), "Mar 1, 2024 14:15");
  assert.equal(formatDateValue(iso, { dateFormat: "month_day_year", timeFormat: "hidden" }, "en-US"), "03/01/2024");
  assert.equal(formatDateValue(iso, { dateFormat: "day_month_year", timeFormat: "hidden" }, "en-US"), "01/03/2024");
  assert.equal(formatDateValue(iso, { dateFormat: "year_month_day", timeFormat: "hidden" }, "en-US"), "2024-03-01");
  assert.equal(formatDateValue("2024-03-01", { dateFormat: "relative" }, "en-US", "2024-03-01T12:00:00Z"), "Today");
  assert.equal(formatDateValue("2024-03-02", { dateFormat: "relative" }, "en-US", "2024-03-01T12:00:00Z"), "Tomorrow");
  assert.equal(formatDateValue("2024-02-29", { dateFormat: "relative" }, "en-US", "2024-03-01T12:00:00Z"), "Yesterday");

  // created_time / last_edited_time NEVER format as raw UTC ISO strings!
  const createdFormatted = formatValue({ id: "c", name: "Created", type: "created_time" }, iso, "en-US");
  assert.equal(createdFormatted.includes("T14:15:00Z"), false);
  assert.equal(createdFormatted, "Mar 1, 2024 2:15 PM");

  // All 21 CURRENCIES format cleanly
  for (const currency of CURRENCIES) {
    const out = formatValue({ id: "m", name: "Money", type: "number", format: "currency", currency }, 1234, "en-US");
    assert.ok(out.length > 0 && /1,234/.test(out), currency);
  }
  // Plain "number" (no commas) vs default/number_with_commas (with commas) + locale
  assert.equal(formatValue({ id: "n", name: "N", type: "number", format: "number" }, 1250), "1250");
  assert.equal(formatValue({ id: "n", name: "N", type: "number", format: "number_with_commas" as never }, 1250), "1,250");
  assert.match(formatValue({ id: "n", name: "N", type: "number" }, 1250.5, "pt-BR"), /1\.250,5/);

  // Rich text, verification, and status breakdowns
  assert.equal(
    formatValue({ id: "f", name: "F", type: "formula" }, { __rich: true, segments: [{ text: "Hi ", bold: true }, { text: "world" }] }),
    "Hi world",
  );
  assert.equal(formatValue({ id: "v", name: "V", type: "verification" }, { state: "verified", status: "expired" }), "Expired");
  assert.equal(formatValue({ id: "s", name: "S", type: "status" }, { todo: 1, in_progress: 2, complete: 1 }), "1 · 2 · 1");
  assert.equal(
    formatValue({ id: "s", name: "S", type: "rollup", aggregation: "percent_per_group" }, { todo: 25, in_progress: 50, complete: 25 }),
    "25% · 50% · 25%",
  );
  assert.deepEqual(groupBreakdown(["todo", "doing", "done", "doing"]), { todo: 1, in_progress: 2, complete: 1 });
});

test("queryDatabase evaluates conditionalColors (row + cell) and sub-items filterScope", () => {
  let db = sample();
  db = editView(db, "table", {
    conditionalColors: [
      { id: "off", enabled: false, color: "purple", scope: "row", filter: filter("status", "is", "done") },
      { id: "rowDone", enabled: true, color: "green", scope: "row", filter: filter("status", "group_is", "complete") },
      { id: "rowHeavy", enabled: true, color: "orange", scope: "row", filter: filter("weight", ">=", 30) },
      { id: "cellPrio", enabled: true, color: "grey", scope: "cell", propertyId: "priority", matchOptionColors: true },
    ],
  });
  const colored = query(db, { viewId: "table" });
  assert.deepEqual(colored.rowColors, { a: "orange", c: "green" });
  assert.equal(colored.cellColors?.a?.priority, "red");
  assert.equal(colored.cellColors?.b?.priority, "green");
  assert.equal(colored.cellColors?.c?.priority, "gold");

  // Sub-items filterScope: parents_only vs parents_and_subitems vs subitems_only
  let subDb = enableSubitems(emptyDatabase("tasks"));
  subDb = addRows(subDb, [
    { id: "epic1", props: { title: "Epic High", priority: "high", status: "doing" } },
    { id: "sub1", props: { title: "Child Low Done", priority: "low", status: "done" } },
    { id: "sub2", props: { title: "Child High Todo", priority: "high", status: "todo" } },
    { id: "epic2", props: { title: "Epic Low Done", priority: "low", status: "done" } },
    { id: "sub3", props: { title: "Child of Low Epic", priority: "high", status: "done" } },
  ]);
  subDb = setRowParent(subDb, "sub1", "epic1");
  subDb = setRowParent(subDb, "sub2", "epic1");
  subDb = setRowParent(subDb, "sub3", "epic2");

  const highFilter = filter("priority", "is", "high");
  const parentsOnly = queryDatabase(editView(subDb, "table", {
    filter: highFilter,
    subtasks: { mode: "nested", filterScope: "parents_only" },
  }), { viewId: "table", now });
  // epic1 passes -> epic1 + its descendants (sub1, sub2) included; epic2 fails -> epic2 + sub3 excluded!
  assert.deepEqual(parentsOnly.rows.map(r => r.id), ["epic1", "sub1", "sub2"]);

  const bothScope = queryDatabase(editView(subDb, "table", {
    filter: highFilter,
    subtasks: { mode: "nested", filterScope: "parents_and_subitems" },
  }), { viewId: "table", now });
  assert.deepEqual(bothScope.rows.map(r => r.id), ["epic1", "sub2", "sub3"]);

  const subitemsOnly = queryDatabase(editView(subDb, "table", {
    filter: filter("status", "is", "done"),
    subtasks: { mode: "nested", filterScope: "subitems_only" },
  }), { viewId: "table", now });
  // Only sub-items matching status=done (epic2 is a parent, so excluded!)
  assert.deepEqual(subitemsOnly.rows.map(r => r.id), ["sub1", "sub3"]);
});

test("computeChartData supports all 5 chart types, stacking, percent/cumulative modes, drilldown rowIds, and caps", () => {
  const db = sample();
  const q = query(db);

  // 1. Column chart grouped by status, summed by estimate, sorted y_desc
  const col = computeChartData(db, q, {
    type: "column", xPropertyId: "status", yAggregation: "sum", yPropertyId: "estimate", sort: "y_desc",
  }, databases, { today: "2024-03-01" });
  assert.equal(col.type, "column");
  assert.equal(col.grandTotal, 32);
  assert.deepEqual(col.buckets.map(b => [b.label, b.total, b.rowIds]), [
    ["Complete", 15, ["c"]],
    ["In progress", 15, ["a", "d"]],
    ["To do", 2, ["b"]],
  ]);

  // 2. Stacked Bar chart (status x priority) with 100% stacked percent mode + exact segment drilldown rowIds
  const stacked = computeChartData(db, q, {
    type: "bar", xPropertyId: "status", yAggregation: "count_all", stackPropertyId: "priority", groupStyle: "percent",
  }, databases);
  assert.equal(stacked.maxValue, 100);
  const inProg = stacked.buckets.find(b => b.key === "doing")!;
  assert.equal(inProg.total, 2);
  assert.deepEqual(inProg.rowIds, ["a", "d"]);
  const highSeg = inProg.series.find(s => s.key === "high")!;
  const lowSeg = inProg.series.find(s => s.key === "low")!;
  assert.equal(highSeg.value, 1);
  assert.equal(highSeg.percent, 50);
  assert.deepEqual(highSeg.rowIds, ["a"]);
  assert.equal(lowSeg.value, 1);
  assert.equal(lowSeg.percent, 50);
  assert.deepEqual(lowSeg.rowIds, ["d"]);

  // 3. Cumulative Line chart over due date (omitting undated rows via hiddenGroups: [""])
  const line = computeChartData(db, q, {
    type: "line", xPropertyId: "due", yAggregation: "sum", yPropertyId: "estimate", cumulative: true, hiddenGroups: [""],
  }, databases, { today: "2024-03-01" });
  assert.deepEqual(line.buckets.map(b => [b.label, b.total, b.rowIds]), [
    ["2024-02-29", 15, ["a"]],
    ["2024-03-01", 17, ["b"]],
    ["2024-03-02", 32, ["c"]],
  ]);
  assert.equal(line.grandTotal, 32);

  // Verify hideEmptyGroups omits 0-row seeded options while keeping non-empty groups
  const withUnused = computeChartData(db, q, {
    type: "column", xPropertyId: "project", yAggregation: "count_all", hideEmptyGroups: false,
  }, databases);
  assert.ok(withUnused.buckets.some(b => b.label === "Backlog" && b.total === 0));
  const hideUnused = computeChartData(db, q, {
    type: "column", xPropertyId: "project", yAggregation: "count_all", hideEmptyGroups: true,
  }, databases);
  assert.equal(hideUnused.buckets.some(b => b.label === "Backlog"), false);

  // 4. Donut chart by verification with hiddenGroups
  const donut = computeChartData(db, q, {
    type: "donut", xPropertyId: "verified", yAggregation: "count_all", hiddenGroups: ["unverified"],
  }, databases);
  assert.deepEqual(donut.buckets.map(b => [b.key, b.total, Math.round(b.series[0].percent)]), [
    ["verified", 2, 67],
    ["expired", 1, 33],
  ]);

  // 5. Number KPI chart
  const kpi = computeChartData(db, q, {
    type: "number", yAggregation: "average", yPropertyId: "estimate",
  }, databases);
  assert.equal(kpi.kpiValue, 32 / 3);
  assert.deepEqual(kpi.buckets, []);

  // 6. Multi-membership X axes (person, relation)
  const byPerson = computeChartData(db, q, {
    type: "column", xPropertyId: "owner", yAggregation: "count_all", hideEmptyGroups: true,
  }, databases);
  assert.deepEqual(byPerson.buckets.map(b => [b.label, b.total, b.rowIds]), [
    ["Ada Lovelace", 1, ["a"]],
    ["Grace Hopper", 2, ["a", "b"]],
    ["No Owner", 2, ["c", "d"]],
  ]);

  // 7. Caps: max 200 buckets and max 50 series set truncated=true
  let bigDb = addProperty(emptyDatabase(), { id: "grp", name: "Group", type: "text" });
  bigDb = addProperty(bigDb, { id: "ser", name: "Series", type: "text" });
  bigDb = addRows(bigDb, Array.from({ length: 230 }, (_, i) => ({
    id: `r${i}`, props: { title: `Row ${i}`, grp: `G${String(i).padStart(3, "0")}`, ser: `S${i % 65}` },
  })));
  const bigRes = queryDatabase(bigDb, { now });
  const capped = computeChartData(bigDb, bigRes, {
    type: "column", xPropertyId: "grp", stackPropertyId: "ser", yAggregation: "count_all",
  });
  assert.equal(capped.buckets.length, 200);
  assert.equal(capped.seriesMeta.length, 50);
  assert.equal(capped.truncated, true);
});
