import assert from "node:assert/strict";
import { test } from "node:test";
import {
  DEFAULT_LAYOUTS, LAYOUTS, PROPERTY_TYPES, STARTERS, addPerson, addProperty, addRow, addRows, addTemplate, addView, checkDatabase, checkDatabaseView,
  databaseDocs, databaseText, editProperty, editRow, editTemplate, editView, emptyDatabase, isDatabaseDate, removeProperty,
  removeRow, removeTemplate, removeView, rowTitle, type DatabaseDoc, type DatabaseProperty,
} from "../src/core/database.ts";
import { queryDatabase } from "../src/core/database-query.ts";
import { checkDoc, docText } from "../src/core/notes.ts";
import { docLinks, markdownToDoc } from "../src/core/notes-md.ts";

const roundTrip = (db: DatabaseDoc) => checkDatabase(JSON.parse(JSON.stringify(db)), checkDoc);
const image = "files/" + "e".repeat(64) + ".png";
const body = () => markdownToDoc("## Observation\n\n- [ ] Check [[Reference]]\n\n$x^2$", { page: () => "source" });

test("all five starter schemas have a working view of every default layout and accept blank rows", () => {
  for (const name of STARTERS) {
    const db = addRow(emptyDatabase(name));
    assert.deepEqual(roundTrip(db), db);
    assert.deepEqual(db.views.map((v) => v.layout), DEFAULT_LAYOUTS);
    for (const view of db.views) {
      const result = queryDatabase(db, { view });
      assert.equal(result.rows.length, 1);
      assert.deepEqual(result.errors, {});
    }
  }
  let extended = emptyDatabase("blank");
  for (const layout of LAYOUTS.filter((l) => !(DEFAULT_LAYOUTS as readonly string[]).includes(l))) {
    extended = addView(extended, { layout });
  }
  assert.deepEqual(roundTrip(extended), extended);
  const log = addRow(emptyDatabase("habit"), { props: { score: 12, baseline: 7 } });
  assert.equal(queryDatabase(log).values[log.rows[0].id].delta, 5);
});

test("every property type round-trips with rich row pages, labels, files and searchable links", () => {
  let db = addPerson(emptyDatabase("tasks"), { id: "alice", name: "Alice Chen", email: "alice@example.invalid", color: "teal" });
  const extras: DatabaseProperty[] = [
    { id: "tags", name: "Tags", type: "multi_select", options: [{ id: "tag", name: "Important", color: "orange" }] },
    { id: "url", name: "Source", type: "url" },
    { id: "email", name: "Address", type: "email" },
    { id: "phone", name: "Phone", type: "phone" },
    { id: "files", name: "Attachments", type: "files" },
    { id: "relation", name: "Related", type: "relation", databaseId: "project" },
    { id: "total", name: "Total", type: "rollup", relationId: "relation", targetId: "hours", aggregation: "sum" },
    { id: "double", name: "Double", type: "formula", formula: 'prop("Estimate") * 2' },
    { id: "created", name: "Created", type: "created_time" },
    { id: "updated", name: "Updated", type: "last_edited_time" },
    { id: "id", name: "ID", type: "unique_id", prefix: "ITEM" },
    { id: "owner", name: "Owner", type: "person" },
    { id: "creator", name: "Created by", type: "created_by" },
    { id: "editor", name: "Last edited by", type: "last_edited_by" },
    { id: "approve", name: "Approve", type: "button", buttonLabel: "Mark done", actions: [{ type: "edit_row", props: { done: true } }] },
    { id: "verified", name: "Verification", type: "verification", verificationDefaultDays: 30, ownerPropertyId: "owner" },
  ];
  for (const p of extras) db = addProperty(db, p);
  assert.deepEqual(new Set(db.properties.map((p) => p.type)), new Set(PROPERTY_TYPES));
  db = editProperty(db, "estimate", { format: "currency", currency: "BRL", display: "ring", max: 12, color: "#123abc", showNumber: false });
  db = addRow(db, { icon: "🪴", cover: image, doc: body(), props: {
    Title: "Prepare comparison", status: "In progress", Priority: "high", notes: "Line 1\nLine 2", estimate: 6.5,
    "Due date": { start: "2028-02-29T14:00:00Z", end: "2028-03-02T12:00:00Z", includeTime: true }, tags: ["tag", "Important"], done: true,
    url: "https://example.invalid", email: "inbox@example.invalid", phone: "+1-555-0100", files: [image], relation: ["p1"],
    owner: ["alice"], verified: { state: "verified", verifiedBy: "alice", start: "2028-02-29T14:00:00Z", end: "2028-03-30T14:00:00Z" },
  } }, undefined, "alice");
  assert.deepEqual(roundTrip(db), db);
  const row = db.rows[0];
  assert.equal(rowTitle(db, row), "Prepare comparison");
  assert.equal(row.props.status, "doing");
  assert.deepEqual(row.props.tags, ["tag"]);
  assert.deepEqual(docLinks(databaseDocs(db)), ["source", "project"]);
  const text = databaseText(db, docText);
  for (const word of ["Important", "In progress", "ITEM-1", "Line 2", "Observation", "Reference", "2028-03-02", "Alice Chen", "verified"]) assert.ok(text.includes(word), word);
  assert.equal(queryDatabase(db).values[row.id].double, 13);
  for (const key of ["total", "double", "id", "created", "updated", "creator", "editor", "approve"]) {
    assert.throws(() => editRow(db, row.id, { props: { [key]: 10 } }), /computed/);
  }
});

test("row numbering is monotonic, explicit metadata cannot rewrite it, self links and archived rows stay consistent", () => {
  let db = addProperty(emptyDatabase(), { type: "relation", name: "Previous", id: "prev", databaseId: "self" });
  db = addRows(db, [{ id: "one", uniqueId: 99 }, { id: "two", props: { prev: ["one"] } }]);
  assert.deepEqual(db.rows.map((r) => r.uniqueId), [1, 2]);
  const first = db.rows[0];
  const next = editRow(db, first.id, { id: "renamed", created: "invalid", uniqueId: 7, archived: true });
  assert.equal(next.rows[0].id, "one");
  assert.equal(next.rows[0].uniqueId, 1);
  assert.equal(next.rows[0].created, first.created);
  assert.ok(next.rows[0].updated > first.updated);
  assert.deepEqual(queryDatabase(next, { archived: true }).rows, [next.rows[0]]);
  const replaced = addRow(removeRow(next, "one"));
  assert.deepEqual(replaced.rows.map((r) => r.uniqueId), [2, 3]);
  assert.deepEqual(replaced.rows[0].props.prev, []);
  assert.deepEqual(db.rows[1].props.prev, ["one"]);
  assert.equal(first.archived, false);
  assert.throws(() => addRow(db, { id: "one" }), /duplicate/);
  assert.throws(() => addRow({ ...db, locked: true }), /unlock/);
  assert.throws(() => removeRow(db, "gone"), /no row/);
});

test("default, explicit and blank row templates are independent snapshots", () => {
  let db = addTemplate(emptyDatabase("tasks"), {
    id: "review", name: "Review", icon: "🌱", cover: "linear-gradient(90deg, #abcdef, #ffacbb)",
    doc: body(), props: { title: "Check", status: "doing", estimate: 2 }, isDefault: true,
  });
  db = addTemplate(db, { id: "test", name: "Test", props: { title: "Test" } });
  db = addRow(db, { props: { estimate: 4 } });
  db = addRow(db, {}, "test");
  db = addRow(db, {}, null);
  assert.deepEqual(db.rows.map((r) => r.props.title), ["Check", "Test", ""]);
  assert.deepEqual(db.rows.map((r) => r.props.status), ["doing", "todo", "todo"]);
  assert.equal(db.rows[0].props.estimate, 4);
  assert.equal(db.templates[0].props.estimate, 2);
  assert.notEqual(db.rows[0].doc, db.templates[0].doc);
  assert.deepEqual(db.rows[0].doc, body());
  assert.deepEqual(db.rows[1].doc.content, []);
  assert.equal(db.rows[0].cover, db.templates[0].cover);
  db = editTemplate(db, "test", { isDefault: true });
  assert.equal(db.templates[0].isDefault, false);
  assert.equal(addRow(db).rows.at(-1)?.props.title, "Test");
  assert.throws(() => addRow(removeTemplate(db, "test"), {}, "test"), /no template/);
  assert.deepEqual(roundTrip(db), db);
});

test("granular edits assign option ids once and switching a relation target cannot reuse old links", () => {
  let db = editProperty(emptyDatabase(), "tags", { options: [{ name: "Follow up" }] });
  const initial = db.properties[2].options![0].id;
  db = addProperty(db, { id: "link", name: "Project", type: "relation", databaseId: "previous" });
  db = addRow(db, { props: { tags: ["Follow up"], link: ["draft"] } });
  db = editProperty(db, "tags", { options: [{ name: "Follow up", color: "gold" }] });
  assert.deepEqual(db.rows[0].props.tags, [initial]);
  assert.equal(db.properties[2].options![0].color, "gold");
  db = editProperty(db, "link", { databaseId: "different" });
  assert.deepEqual(db.rows[0].props.link, []);
  assert.deepEqual(roundTrip(db), db);
});

test("renames update property references only, and schema edits remove dangling view/option references", () => {
  let db = addProperty(emptyDatabase("tasks"), { id: "copy", name: "Copy", type: "formula", formula: 'concat(prop("Title"), "Title", prop("title"))' });
  db = addRow(db, { id: "one", props: { title: "A", priority: "high", estimate: 4 } });
  const renamed = editProperty(db, "title", { name: "Subject" });
  assert.equal(renamed.properties.at(-1)?.formula, 'concat(prop("Subject"), "Title", prop("title"))');
  assert.equal(queryDatabase(renamed).values.one.copy, "ATitleA");
  db = addTemplate(db, { name: "Urgent", props: { priority: "high" } });
  db = editProperty(db, "priority", { options: [] });
  assert.equal(db.rows[0].props.priority, null);
  assert.equal(db.templates[0].props.priority, null);
  db = editProperty(db, "estimate", { type: "text" });
  assert.equal(db.rows[0].props.estimate, "4");
  db = addView(db, { id: "extra", layout: "table", propertyOrder: ["progress", "due"], widths: { progress: 180 }, hidden: ["progress"],
    group: { propertyId: "progress" }, sorts: [{ propertyId: "progress", direction: "asc" }], calculations: { progress: "sum" },
    filter: { op: "and", rules: [{ propertyId: "due", operator: "is_not_empty" }, { op: "or", rules: [{ propertyId: "progress", operator: ">", value: 1 }] }] } });
  const after = removeProperty(db, "progress");
  assert.deepEqual(roundTrip(after), after);
  assert.ok(!JSON.stringify(after.views).includes("progress"));
  assert.equal(after.activeViewId, "extra");
  assert.equal(editView(after, "extra", { name: "Review" }).views.at(-1)?.name, "Review");
  assert.equal(removeView(after, "extra").activeViewId, "table");
  assert.throws(() => removeView({ ...db, views: [db.views[0]] }, "table"), /at least one/);
});

test("strict schema checks reject bad dates, duplicate IDs and invalid data without changing previous snapshots", () => {
  const db = addRow(emptyDatabase("tasks"));
  const original = structuredClone(db);
  for (const invalid of ["2027-02-29", "2027-13-01", "2027-01-32", "2027-01-01T25:00", "2027-01-01x", "", 42]) assert.equal(isDatabaseDate(invalid), false);
  for (const invalid of [
    { version: 2 }, { type: "other" }, { properties: db.properties.slice(1) }, { rows: [...db.rows, ...db.rows] },
    { templates: [{ id: "x", name: "Start", doc: { type: "invalid" } }] }, { views: [] }, { nextUniqueId: 1 }, { activeViewId: "gone" },
  ]) assert.throws(() => checkDatabase({ ...db, ...invalid }, checkDoc));
  assert.throws(() => addProperty(db, { type: "text", id: "__proto__", name: "Bad" }), /identifier/);
  assert.throws(() => addProperty(db, { type: "text", name: "Status" }), /duplicate/);
  assert.throws(() => addProperty(db, { type: "title", name: "Extra" }), /one title/);
  assert.throws(() => removeProperty(db, "title"), /title/);
  assert.throws(() => editProperty(db, "title", { type: "text" }), /title/);
  assert.throws(() => addRow(db, { props: { due: { start: "2031-10-14", end: "2031-10-12" } } }), /before/);
  assert.throws(() => addRow(db, { props: { due: "2029-02-29" } }), /date/);
  assert.throws(() => addRow(db, { props: { progress: Infinity } }), /finite/);
  assert.throws(() => addRow(db, { props: { done: "false" } }), /true or false/);
  assert.throws(() => addRow(db, { props: { status: "other" } }), /option/);
  assert.throws(() => addRow(db, { props: { extra: "value" } }), /unknown property/);
  assert.throws(() => addRow(db, { cover: "url(external)" }), /cover/);
  assert.throws(() => addRow(addProperty(db, { id: "picture", name: "Photo", type: "files" }), { props: { picture: ["outside.png"] } }), /media/);
  assert.throws(() => checkDatabaseView({ ...db.views[0], group: { propertyId: "missing" } }, db.properties), /unknown property/);
  assert.throws(() => checkDatabaseView({ ...db.views[0], filter: { propertyId: "title", operator: "invalid" } }, db.properties), /filter operator/);
  assert.deepEqual(db, original);
});

test("renaming to an existing property id preserves the formula's referenced column", () => {
  let db = addProperty(emptyDatabase("tasks"), { id: "effort", name: "Budget", type: "number" });
  db = addProperty(db, { id: "calc", name: "Calculated", type: "formula", formula: 'prop("Estimate")' });
  db = addRow(db, { id: "one", props: { estimate: 3, effort: 8 } });
  const renamed = editProperty(db, "estimate", { name: "effort" });
  assert.equal(queryDatabase(renamed).values.one.calc, 3);
});
