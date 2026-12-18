import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { run } from "../src/cli/run.ts";
import { databaseTasks } from "../src/core/agenda.ts";
import {
  AGGREGATIONS, CURRENCIES, DATE_FORMATS, DEFAULT_LAYOUTS, FILTER_OPERATORS, LAYOUTS, PROPERTY_TYPES,
  TIMELINE_ZOOMS, TIME_FORMATS, addPerson, addProperty, addRow, addRows, addTemplate, addView,
  checkDatabase, checkDatabaseView, databaseText, editProperty, editRow, editView, emptyDatabase,
  isComputed, isSafeOpenTarget, purgeDeletedProperty, removePerson, removeProperty, removeView,
  restoreProperty, uniquePropertyName, uniqueTemplateName, updateRows, type DatabaseActionStep, type DatabaseDoc, type DatabaseView,
} from "../src/core/database.ts";
import { databaseToCsv, importCsv, parseCsv } from "../src/core/database-csv.ts";
import { evaluateFormula } from "../src/core/database-formula.ts";
import { inverseChanges, prepareDatabase } from "../src/core/database-relations.ts";
import {
  buildSubitemTree, deleteRowsWithSubitems, dependencyEdges, disableDependencies, disableSubitems,
  duplicateRowWithSubitems, enableDependencies, enableSubitems, executeSteps, linkDependency,
  resolveConditionalColor, runAutomations, setRowParent, shiftDependentDates, subitemDescendants,
  unlinkDependency, verificationStatus, verifyRow, wouldCreateDependencyCycle, wouldCreateSubitemCycle,
} from "../src/core/database-structure.ts";
import { Etude } from "../src/core/engine.ts";
import { fsId, MAX_NATIVE_BYTES, MAX_TEXT_BYTES } from "../src/core/folders.ts";
import { checkDoc, docText } from "../src/core/notes.ts";
import { createApp } from "../src/server/app.ts";

const roundTrip = (db: DatabaseDoc) => checkDatabase(JSON.parse(JSON.stringify(db)), checkDoc);

async function setup(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "etude-db-parity-")));
  const dbPath = join(dir, "collection.db");
  const e = await Etude.open(dbPath, { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  return { e, dir, dbPath };
}

test("turning off two-way relation disconnects target inverse without wiping target links", async (t) => {
  const { e } = await setup(t);
  const a = e.notes.create({ title: "Projects", kind: "database" }).id;
  const b = e.notes.create({ title: "Tasks", kind: "database", template: "tasks" }).id;
  e.databases.change(a, "row-add", { id: "p1", props: { title: "Alpha" } });
  e.databases.change(b, "prop-add", { id: "project", name: "Project", type: "relation", databaseId: a, inverseId: "tasks", inverseName: "Tasks" });
  e.databases.change(b, "row-add", { id: "t1", props: { title: "Build", project: ["p1"] } });
  assert.deepEqual(e.databases.get(a).database.rows[0].props.tasks, ["t1"]);

  // Turn off two-way relation on Tasks.project (keep property, clear inverseId/inverseName).
  e.databases.change(b, "prop-edit", { inverseId: null }, "project");
  const projectsAfter = e.databases.get(a).database;
  const tasksProp = projectsAfter.properties.find((p) => p.id === "tasks")!;
  assert.equal(tasksProp.inverseId, undefined);
  assert.equal(tasksProp.inverseName, undefined);
  // Target DB B MUST preserve its existing links as a one-way relation snapshot!
  assert.deepEqual(projectsAfter.rows[0].props.tasks, ["t1"]);

  // Also test self-relation two-way disconnect: inverse property disconnects and preserves links without re-attaching.
  const selfId = e.notes.create({ title: "Chain", kind: "database" }).id;
  e.databases.change(selfId, "prop-add", { id: "prev", name: "Previous", type: "relation", databaseId: "self", inverseId: "next", inverseName: "Next" });
  e.databases.change(selfId, "row-add", { id: "r1", props: { title: "First" } });
  e.databases.change(selfId, "row-add", { id: "r2", props: { title: "Second", prev: ["r1"] } });
  assert.deepEqual(e.databases.get(selfId).database.rows[0].props.next, ["r2"]);
  e.databases.change(selfId, "prop-edit", { inverseId: null }, "prev");
  const chain = e.databases.get(selfId).database;
  assert.equal(chain.properties.find((p) => p.id === "prev")!.inverseId, undefined);
  assert.equal(chain.properties.find((p) => p.id === "next")!.inverseId, undefined);
  assert.deepEqual(chain.rows[0].props.next, ["r2"]);
  assert.deepEqual(chain.rows[1].props.prev, ["r1"]);

  // Direct unit check on inverseChanges: removing an active paired link still unlinks, while removing pairing preserves links.
  const docA = addRow(addProperty(emptyDatabase(), { id: "rel", name: "Rel", type: "relation", databaseId: "B", inverseId: "inv", inverseName: "Inv" }), { id: "a1", props: { rel: ["b1"] } });
  const docB = addRow(addProperty(emptyDatabase(), { id: "inv", name: "Inv", type: "relation", databaseId: "A", inverseId: "rel", inverseName: "Rel" }), { id: "b1", props: { inv: ["a1"] } });
  const unlinkedA = editRow(docA, "a1", { props: { rel: [] } });
  const unlinkedChanges = inverseChanges("A", "DocA", docA, unlinkedA, () => docB);
  assert.deepEqual(unlinkedChanges.get("B")!.rows[0].props.inv, []);
  const oneWayA = editProperty(docA, "rel", { inverseId: undefined, inverseName: undefined });
  const disconnectChanges = inverseChanges("A", "DocA", docA, oneWayA, () => docB);
  assert.deepEqual(disconnectChanges.get("B")!.rows[0].props.inv, ["a1"]);
  assert.equal(disconnectChanges.get("B")!.properties.find((p) => p.id === "inv")!.inverseId, undefined);
});

test("reordering rows preserves row.updated while real edits bump it", async (t) => {
  const { e } = await setup(t);
  let db = addRows(emptyDatabase(), [
    { id: "r1", props: { title: "First" } },
    { id: "r2", props: { title: "Second" } },
  ]);
  db.rows[0].updated = "2026-01-01T10:00:00.000Z";
  db.rows[1].updated = "2026-01-01T10:00:00.000Z";

  // Unit check: editRow with order-only patch keeps updated identical.
  const reorderedDirect = editRow(db, "r1", { order: 10 });
  assert.equal(reorderedDirect.rows[0].order, 10);
  assert.equal(reorderedDirect.rows[0].updated, "2026-01-01T10:00:00.000Z");

  // Unit check: prepareDatabase when ONLY order changes keeps old updated.
  const sceneReordered = structuredClone(db);
  sceneReordered.rows[0].order = 5;
  sceneReordered.rows[1].order = 0;
  prepareDatabase(sceneReordered, db);
  assert.equal(sceneReordered.rows[0].updated, "2026-01-01T10:00:00.000Z");
  assert.equal(sceneReordered.rows[1].updated, "2026-01-01T10:00:00.000Z");

  // End-to-end save via Etude note update.
  const note = e.notes.create({ title: "Ordered", kind: "database", database: db });
  const initialUpdated = note.database!.rows[0].updated;
  const swapped = structuredClone(note.database!);
  swapped.rows[0].order = 10;
  swapped.rows[1].order = 1;
  const savedReorder = e.notes.update(note.id, { database: swapped, base: note.updated });
  assert.equal(savedReorder.database!.rows[0].updated, initialUpdated);
  assert.equal(savedReorder.database!.rows[1].updated, note.database!.rows[1].updated);

  // Real property edit MUST bump updated.
  const realEdit = structuredClone(savedReorder.database!);
  realEdit.rows[0].props.title = "Renamed";
  const savedEdit = e.notes.update(note.id, { database: realEdit, base: savedReorder.updated });
  assert.ok(savedEdit.database!.rows[0].updated > initialUpdated);
});

test("local .etude database files support up to 16 MB while plain text stays capped at 5 MB", async (t) => {
  const { e, dir } = await setup(t);
  const vault = join(dir, "Vault");
  mkdirSync(vault);
  const folder = e.folders.open(vault, { name: "Vault" });
  const root = fsId(folder.id);

  assert.equal(MAX_TEXT_BYTES, 5 * 1024 * 1024);
  assert.equal(MAX_NATIVE_BYTES, 16 * 1024 * 1024);

  // Build a valid ~6 MB database (> 5 MB MAX_TEXT_BYTES, < 16 MB MAX_NATIVE_BYTES).
  let big = emptyDatabase("tasks");
  const chunk = "x".repeat(60_000);
  const rows = Array.from({ length: 105 }, (_, i) => ({
    id: `r${i}`,
    props: { title: `Row ${i}`, notes: chunk, ...(i === 0 ? { due: { start: "2030-06-15" } } : {}) },
  }));
  big = addRows(big, rows);
  const created = e.folders.create(root, { kind: "database", title: "BigDB", database: big });
  assert.equal(created.kind, "database");
  assert.ok(created.local.size > MAX_TEXT_BYTES, `expected > 5 MB, got ${created.local.size}`);
  assert.ok(created.local.size < MAX_NATIVE_BYTES);

  // Re-reading, agenda scanning, and updating all succeed cleanly.
  const reloaded = e.folders.get(created.id);
  assert.equal(reloaded.kind, "database");
  assert.equal(reloaded.database!.rows.length, 105);
  assert.equal(e.folders.summary(created.id).kind, "database");
  const agendaItems = e.folders.databaseTasks();
  assert.equal(agendaItems.length, 1);
  assert.equal(agendaItems[0].title, "Row 0");

  const updated = e.databases.change(created.id, "row-edit", { title: "Row 0 Updated" }, "r0");
  assert.equal(updated.database!.rows[0].props.title, "Row 0 Updated");

  // Plain Markdown file > 5 MB still enforces MAX_TEXT_BYTES (5 MB).
  const mdPath = join(vault, "Huge.md");
  writeFileSync(mdPath, "a".repeat(MAX_TEXT_BYTES + 16));
  const hugeMd = e.folders.get(fsId(folder.id, "Huge.md"));
  assert.equal(hugeMd.local.locked, "large");
  assert.throws(() => e.folders.write(hugeMd.id, "smaller"), { status: 413 });
});

test("agenda excludes rows with done/complete checkboxes and respects date showInAgenda=false", async (t) => {
  const { e } = await setup(t);
  let db = emptyDatabase("tasks");
  db = addProperty(db, { id: "completed_flag", name: "Completed", type: "checkbox" });
  db = addProperty(db, { id: "reminder", name: "Private reminder", type: "date", showInAgenda: false });
  db = addRows(db, [
    { id: "open", props: { title: "Active task", status: "todo", done: false, due: { start: "2030-05-01" }, reminder: { start: "2030-05-02" } } },
    { id: "checked_done", props: { title: "Checked done", status: "todo", done: true, due: { start: "2030-05-03" } } },
    { id: "checked_completed", props: { title: "Checked completed", status: "doing", completed_flag: true, due: { start: "2030-05-04" } } },
    { id: "status_done", props: { title: "Status complete", status: "done", done: false, due: { start: "2030-05-05" } } },
  ]);

  const direct = databaseTasks({ id: "db1", title: "Work" }, db);
  assert.deepEqual(direct.map((x) => [x.cardId, x.propertyId]), [["open", "due"]]);

  const note = e.notes.create({ title: "Work", kind: "database", database: db });
  const agenda = e.agenda({ now: new Date("2030-01-01") }).items;
  assert.equal(agenda.length, 1);
  assert.equal(agenda[0].kind === "task" && agenda[0].cardId, "open");
  assert.equal(agenda[0].kind === "task" && agenda[0].propertyId, "due");
  assert.ok(note.id);
});

test("schema v1 parity: enums, 5 new property types, view/doc validation, deletedProperties restore, and security bounds", () => {
  assert.equal(PROPERTY_TYPES.length, 23);
  assert.equal(AGGREGATIONS.length, 25);
  assert.equal(LAYOUTS.length, 9);
  assert.equal(DEFAULT_LAYOUTS.length, 6);
  assert.equal(CURRENCIES.length, 21);
  assert.equal(DATE_FORMATS.length, 6);
  assert.equal(TIME_FORMATS.length, 3);
  assert.equal(TIMELINE_ZOOMS.length, 8);
  for (const op of ["group_is", "group_is_not", "is_relative_to_today"] as const) assert.ok(FILTER_OPERATORS.includes(op));
  for (const type of ["created_by", "last_edited_by", "button", "formula", "rollup", "created_time", "last_edited_time", "unique_id"] as const) {
    assert.equal(isComputed(type), true);
  }
  assert.equal(isComputed("person"), false);
  assert.equal(isComputed("verification"), false);

  let db = emptyDatabase("tasks");
  db = addPerson(db, { id: "u1", name: "Ada Lovelace", email: "ada@example.invalid", color: "purple" });
  db = addPerson(db, { id: "u2", name: "Grace Hopper", color: "blue" });
  db = editProperty(db, "status", { statusShowAs: "checkbox", defaultOptionId: "doing" });
  db = editProperty(db, "due", { dateFormat: "year_month_day", timeFormat: "24_hour", timeZone: "UTC", showInAgenda: true });
  db = editProperty(db, "estimate", { currency: "JPY", format: "currency", numberMin: 0, numberMax: 100 });
  db = addProperty(db, { id: "assignee", name: "Assignee", type: "person", limit: 1, defaultPerson: "created_by" });
  db = addProperty(db, { id: "creator", name: "Creator", type: "created_by", dateFormat: undefined });
  db = addProperty(db, { id: "editor", name: "Editor", type: "last_edited_by" });
  db = addProperty(db, { id: "createdAt", name: "Created At", type: "created_time", dateFormat: "relative", timeFormat: "hidden" });
  db = addProperty(db, { id: "editedAt", name: "Edited At", type: "last_edited_time" });
  db = addProperty(db, { id: "rel", name: "Parent", type: "relation", databaseId: "self", limit: 1, showProperties: ["status"] });
  db = addProperty(db, {
    id: "btn", name: "Complete", type: "button", buttonLabel: "Done", buttonIcon: "check", buttonColor: "green",
    actions: [
      { type: "confirm", title: "Mark complete?", confirmLabel: "Yes" },
      { type: "edit_row", props: { status: "done", due: "@today" } },
      { type: "open_page", target: "this" },
      { type: "notify", message: "Completed!" },
    ],
  });
  db = addProperty(db, { id: "ver", name: "Verified", type: "verification", verificationDefaultDays: 90, ownerPropertyId: "assignee" });

  // Defaults apply status.defaultOptionId and person.defaultPerson="created_by" + actor tracking.
  db = addRow(db, { id: "r1", props: { title: "Spec", estimate: 50, rel: ["r1", "r2"], assignee: ["u1", "u2"] } }, undefined, "u1");
  assert.equal(db.rows[0].props.status, "doing");
  assert.deepEqual(db.rows[0].props.rel, ["r1"]); // limit: 1 enforced
  assert.deepEqual(db.rows[0].props.assignee, ["u1"]); // limit: 1 enforced
  assert.equal(db.rows[0].createdBy, "u1");
  assert.equal(db.rows[0].updatedBy, "u1");

  const withDefaultPerson = addRow(db, { id: "r2", props: { title: "Auto assignee" } }, undefined, "u2");
  assert.deepEqual(withDefaultPerson.rows[1].props.assignee, ["u2"]);
  assert.equal(withDefaultPerson.rows[1].props.status, "doing");

  // numberMin / numberMax enforced while reading starter rating max: 5 stays unrestricted on upper bound if no numberMax.
  assert.throws(() => addRow(db, { props: { estimate: 101 } }), /at most 100/);
  assert.throws(() => addRow(db, { props: { estimate: -1 } }), /at least 0/);
  const reading = addRow(emptyDatabase("reading"), { props: { title: "Book", rating: 5 } });
  assert.equal(reading.rows[0].props.rating, 5);

  // Narrowing numberMax migrates existing rows safely.
  const clamped = editProperty(db, "estimate", { numberMax: 25 });
  assert.equal(clamped.rows[0].props.estimate, 25);
  assert.deepEqual(roundTrip(clamped), clamped);

  // Date reminder + timeZone round-trip.
  db = editRow(db, "r1", { props: { due: { start: "2028-06-01T09:00:00Z", includeTime: true, timeZone: "Europe/London", remind: "15m" } } }, "u2");
  assert.equal(db.rows[0].updatedBy, "u2");

  // Gallery allows hiding title; Table strips title from hidden.
  const galView = checkDatabaseView({ id: "g1", name: "Gallery", layout: "gallery", hidden: ["title", "notes"], showPropertyNames: true }, db.properties);
  assert.deepEqual(galView.hidden, ["title", "notes"]);
  const tblView = checkDatabaseView({
    id: "t1", name: "Table", layout: "table", hidden: ["title", "notes"],
    frozenColumns: 2, showVerticalLines: true, loadLimit: 50, openPagesIn: "center",
    conditionalColors: [{ id: "c1", enabled: true, color: "red", scope: "row", filter: { propertyId: "status", operator: "group_is", value: "complete" } }],
  }, db.properties);
  assert.deepEqual(tblView.hidden, ["notes"]);

  // Calendar and Timeline accept created_time and last_edited_time for dateId / endDateId.
  const tlView = checkDatabaseView({
    id: "tl1", name: "Timeline", layout: "timeline", dateId: "createdAt", endDateId: "editedAt",
    zoom: "bi_week", showWeekends: false, startDayOfWeek: 1, tableProperties: ["status"], arrowsBy: "rel",
    subtasks: { mode: "nested", toggleColumnId: "title", filterScope: "parents_and_subitems" },
  }, db.properties);
  assert.equal(tlView.dateId, "createdAt");
  assert.equal(tlView.endDateId, "editedAt");
  assert.equal(tlView.zoom, "bi_week");
  assert.throws(() => checkDatabaseView({ id: "badtl", name: "Bad", layout: "timeline", dateId: "notes" }, db.properties), /date or timestamp/);

  // New views: chart, form, feed + pageLayout + automations round-trip cleanly.
  db = addView(db, {
    id: "v_chart", name: "Chart", layout: "chart",
    chart: {
      type: "column", xPropertyId: "status", yAggregation: "sum", yPropertyId: "estimate",
      sort: "y_desc", gridLines: "horizontal", axisLabels: "both", legendPosition: "bottom",
      yMin: 0, yMax: 500, referenceLines: [{ value: 100, label: "Goal", color: "green", dashStyle: "dash" }],
    },
  });
  db = addView(db, {
    id: "v_form", name: "Intake", layout: "form",
    form: {
      title: "Submit task", buttonText: "Send", buttonColor: "blue",
      questions: [
        { id: "q1", propertyId: "title", required: true },
        { id: "q2", propertyId: "estimate", showWhen: { propertyId: "status", operator: "is", value: "doing" } },
      ],
    },
  });
  db = addView(db, { id: "v_feed", name: "Feed", layout: "feed", feed: { excerptLines: 4, showCover: true, showComposer: true, showAuthor: true } });
  db = {
    ...db,
    pageLayout: {
      pinned: ["status", "assignee"],
      visibility: { estimate: "hide_when_empty" },
      sections: [{ id: "s1", name: "Details", propertyIds: ["estimate", "due"], collapsed: false }],
      backlinks: "hover",
      fullWidth: true,
      showPropertyIcons: true,
      subitemsDisplay: "section",
      structure: "tabbed",
    },
    automations: [{
      id: "auto1", name: "Notify on estimate", enabled: true, viewId: "v_chart", triggerMatch: "any",
      triggers: [{ type: "property_edited", propertyId: "estimate", operator: ">", value: 10 }],
      actions: [{ type: "notify", message: "High estimate" }],
    }],
  };
  assert.deepEqual(roundTrip(db), db);

  // databaseText indexes person names, createdBy, updatedBy, verification state.
  const verifiedDb = verifyRow(db, "r1", "ver", { state: "verified", verifiedBy: "u2", days: 30, now: "2028-01-01T00:00:00Z" });
  const text = databaseText(verifiedDb, docText);
  assert.ok(text.includes("Ada Lovelace"));
  assert.ok(text.includes("Grace Hopper"));
  assert.ok(text.includes("verified"));

  // removeProperty archives into deletedProperties, cleans all view/doc references, and restoreProperty / purgeDeletedProperty work.
  const removed = removeProperty(verifiedDb, "estimate");
  assert.equal(removed.deletedProperties?.length, 1);
  assert.equal(removed.deletedProperties![0].property.id, "estimate");
  assert.equal(removed.views.find((v) => v.id === "v_chart")!.chart!.yPropertyId, undefined);
  assert.equal(removed.views.find((v) => v.id === "v_form")!.form!.questions.some((q) => q.propertyId === "estimate"), false);
  assert.equal(removed.pageLayout!.visibility!.estimate, undefined);
  assert.deepEqual(removed.pageLayout!.sections![0].propertyIds, ["due"]);
  assert.equal(removed.automations![0].enabled, false);
  assert.deepEqual(roundTrip(removed), removed);

  const restored = restoreProperty(removed, "estimate");
  assert.ok(restored.properties.some((p) => p.id === "estimate"));
  assert.equal(restored.deletedProperties, undefined);
  assert.deepEqual(roundTrip(restored), restored);

  const purged = purgeDeletedProperty(removeProperty(restored, "estimate"), "estimate");
  assert.equal(purged.deletedProperties, undefined);

  // uniquePropertyName & uniqueTemplateName avoid duplicate-twice collisions.
  assert.equal(uniquePropertyName(db, "Status"), "Status 2");
  const withDup = addProperty(db, { name: uniquePropertyName(db, "Status Copy"), type: "text" });
  assert.equal(uniquePropertyName(withDup, "Status Copy"), "Status Copy 2");
  const withTpl = addTemplate(db, { name: "Sprint" });
  assert.equal(uniqueTemplateName(withTpl, "Sprint"), "Sprint 2");

  // removePerson & removeView clean view references on automations.
  const withoutUser = removePerson(db, "u2");
  assert.equal(withoutUser.people!.length, 1);
  const withoutChart = removeView(db, "v_chart");
  assert.equal(withoutChart.automations![0].viewId, undefined);
  assert.deepEqual(roundTrip(withoutChart), withoutChart);

  // Security guards: dangerous open_page URLs & prototype pollution keys rejected.
  for (const bad of ["javascript:alert(1)", "  JaVaScRiPt:alert(1)", "data:text/html,<script>", "vbscript:msgbox(1)", "//evil.example/x", ""]) {
    assert.equal(isSafeOpenTarget(bad), false, bad);
    assert.throws(() => addProperty(db, { name: "BadBtn", type: "button", actions: [{ type: "open_page", target: bad }] }), /unsafe|invalid/i);
  }
  assert.throws(
    () => addProperty(db, { name: "ProtoBtn", type: "button", actions: [{ type: "edit_row", props: JSON.parse('{"__proto__":"x"}') }] }),
    /invalid/,
  );
});

test("sub-items engine: cycle guard, reparenting, deep duplicate, cascade delete, and 4 tree modes", () => {
  let db = enableSubitems(emptyDatabase("tasks"));
  assert.equal(db.subitems?.enabled, true);
  assert.deepEqual(roundTrip(db), db);

  db = addRows(db, [
    { id: "root", props: { title: "Epic" } },
    { id: "child1", props: { title: "Story 1" } },
    { id: "child2", props: { title: "Story 2" } },
    { id: "grand", props: { title: "Subtask" } },
    { id: "other", props: { title: "Other Epic" } },
  ]);

  db = setRowParent(db, "child1", "root");
  db = setRowParent(db, "child2", "root");
  db = setRowParent(db, "grand", "child1");
  assert.deepEqual(roundTrip(db), db);

  // Cycle detection: self-parent & descendant-as-parent rejected.
  assert.equal(wouldCreateSubitemCycle(db, "root", "root"), true);
  assert.equal(wouldCreateSubitemCycle(db, "root", "grand"), true);
  assert.equal(wouldCreateSubitemCycle(db, "child2", "root"), false);
  assert.throws(() => setRowParent(db, "root", "grand"), /descendants|itself/i);

  // Descendants BFS.
  assert.deepEqual([...subitemDescendants(db, ["root"])].sort(), ["child1", "child2", "grand"]);

  // Tree modes: nested (collapsed vs expanded), flattened, hidden, disabled.
  const nestedCollapsed = buildSubitemTree(db, db.rows, "nested", new Set());
  assert.deepEqual(nestedCollapsed.map((n) => [n.row.id, n.depth, n.childCount]), [["root", 0, 2], ["other", 0, 0]]);
  const nestedExpanded = buildSubitemTree(db, db.rows, "nested", new Set(["root", "child1"]));
  assert.deepEqual(nestedExpanded.map((n) => [n.row.id, n.depth]), [["root", 0], ["child1", 1], ["grand", 2], ["child2", 1], ["other", 0]]);
  assert.equal(buildSubitemTree(db, db.rows, "flattened").length, 5);
  assert.deepEqual(buildSubitemTree(db, db.rows, "hidden").map((n) => n.row.id), ["root", "other"]);
  assert.deepEqual(buildSubitemTree(db, db.rows, "disabled").map((n) => n.depth), [0, 0, 0, 0, 0]);

  // Reparent child2 from root to other atomically updates both old & new parents.
  db = setRowParent(db, "child2", "other");
  assert.deepEqual(db.rows.find((r) => r.id === "root")!.props[db.subitems!.childPropertyId], ["child1"]);
  assert.deepEqual(db.rows.find((r) => r.id === "other")!.props[db.subitems!.childPropertyId], ["child2"]);

  // Deep duplicate clones root + child1 + grand with remapped internal links.
  const duped = duplicateRowWithSubitems(db, "root");
  assert.equal(duped.rows.length, db.rows.length + 3);
  assert.deepEqual(roundTrip(duped), duped);
  const clonedRoot = duped.rows[5];
  const clonedChild = duped.rows[6];
  const clonedGrand = duped.rows[7];
  assert.deepEqual(clonedRoot.props[db.subitems!.childPropertyId], [clonedChild.id]);
  assert.deepEqual(clonedChild.props[db.subitems!.parentPropertyId], [clonedRoot.id]);
  assert.deepEqual(clonedGrand.props[db.subitems!.parentPropertyId], [clonedChild.id]);

  // Cascade delete removes root + descendants while preserving other + child2.
  const deleted = deleteRowsWithSubitems(db, ["root"]);
  assert.deepEqual(deleted.rows.map((r) => r.id), ["child2", "other"]);
  assert.deepEqual(roundTrip(deleted), deleted);

  // Disable preserves existing relation data.
  const disabled = disableSubitems(db);
  assert.equal(disabled.subitems?.enabled, false);
  assert.deepEqual(disabled.rows.find((r) => r.id === "child1")!.props[db.subitems!.parentPropertyId], ["root"]);

  // Corrupted pure cycle still renders without losing rows or recursing forever.
  const cyclicDb = structuredClone(db);
  cyclicDb.rows.find((r) => r.id === "root")!.props[db.subitems!.parentPropertyId] = ["grand"];
  const cyclicTree = buildSubitemTree(cyclicDb, cyclicDb.rows, "nested", new Set(["root", "child1", "grand", "other"]));
  assert.equal(cyclicTree.length, 5);
});

test("dependencies engine: cycle guard, all 3 auto-shift modes, avoidWeekends, diamond DAG, and conflicts", () => {
  // May 2026: Mon 4, Tue 5, Wed 6, Thu 7, Fri 8, Sat 9, Sun 10, Mon 11, Tue 12, Wed 13, Thu 14, Fri 15.
  let db = enableDependencies(emptyDatabase("tasks"), { shiftMode: "shift_overlapping" });
  db = addRows(db, [
    { id: "a", props: { title: "A", due: { start: "2026-05-04", end: "2026-05-06" } } },
    { id: "b", props: { title: "B", due: { start: "2026-05-07", end: "2026-05-08" } } },
    { id: "c", props: { title: "C", due: { start: "2026-05-09", end: "2026-05-10" } } },
    { id: "d", props: { title: "D (later)", due: { start: "2026-05-20", end: "2026-05-21" } } },
  ]);
  db = linkDependency(db, "a", "b");
  db = linkDependency(db, "b", "c");
  db = linkDependency(db, "a", "d");
  assert.deepEqual(roundTrip(db), db);

  // Cycle guard rejects self & transitive cycle c -> a.
  assert.equal(wouldCreateDependencyCycle(db, "a", "a"), true);
  assert.equal(wouldCreateDependencyCycle(db, "c", "a"), true);
  assert.throws(() => linkDependency(db, "c", "a"), /circular/i);

  // Initial edges: no conflicts.
  assert.equal(dependencyEdges(db, db.rows, "due").every((e) => !e.conflict), true);

  // Mode 1: shift_overlapping — move A forward to May 6–8 (now overlaps B starting May 7).
  const aMoved = editRow(db, "a", { props: { due: { start: "2026-05-06", end: "2026-05-08" } } });
  // Before shift, A -> B has conflict = true.
  assert.equal(dependencyEdges(aMoved, aMoved.rows, "due").find((e) => e.fromRowId === "a" && e.toRowId === "b")!.conflict, true);
  const shiftedOverlap = shiftDependentDates(aMoved, "a", { start: "2026-05-04", end: "2026-05-06" }, { start: "2026-05-06", end: "2026-05-08" }, "due");
  assert.deepEqual(shiftedOverlap.rows.find((r) => r.id === "b")!.props.due, { start: "2026-05-09", end: "2026-05-10" });
  assert.deepEqual(shiftedOverlap.rows.find((r) => r.id === "c")!.props.due, { start: "2026-05-11", end: "2026-05-12" });
  // D (May 20–21) was not overlapping so it stays put.
  assert.deepEqual(shiftedOverlap.rows.find((r) => r.id === "d")!.props.due, { start: "2026-05-20", end: "2026-05-21" });
  // After shift, zero conflicts!
  assert.equal(dependencyEdges(shiftedOverlap, shiftedOverlap.rows, "due").every((e) => !e.conflict), true);

  // Mode 2: shift_maintain_gap (also test diamond DAG: a -> b, a -> d, b -> c, d -> c so c shifts once!).
  let gapDb = enableDependencies(db, { shiftMode: "shift_maintain_gap" });
  gapDb = editRow(gapDb, "d", { props: { due: { start: "2026-05-10", end: "2026-05-11" } } });
  const movedGap = editRow(gapDb, "a", { props: { due: { start: "2026-05-06", end: "2026-05-08" } } });
  const shiftedGap = shiftDependentDates(movedGap, "a", { start: "2026-05-04", end: "2026-05-06" }, { start: "2026-05-06", end: "2026-05-08" }, "due");
  // Every downstream task shifts by +2 days maintaining exact gaps.
  assert.deepEqual(shiftedGap.rows.find((r) => r.id === "b")!.props.due, { start: "2026-05-09", end: "2026-05-10" });
  assert.deepEqual(shiftedGap.rows.find((r) => r.id === "c")!.props.due, { start: "2026-05-11", end: "2026-05-12" });
  assert.deepEqual(shiftedGap.rows.find((r) => r.id === "d")!.props.due, { start: "2026-05-12", end: "2026-05-13" });

  // Mode 3: no_shift leaves downstream dates unchanged.
  const noShiftDb = enableDependencies(aMoved, { shiftMode: "no_shift" });
  const afterNoShift = shiftDependentDates(noShiftDb, "a", { start: "2026-05-04", end: "2026-05-06" }, { start: "2026-05-06", end: "2026-05-08" }, "due");
  assert.deepEqual(afterNoShift.rows.find((r) => r.id === "b")!.props.due, { start: "2026-05-07", end: "2026-05-08" });

  // avoidWeekends: A moves to end Fri May 8 -> B (2 working days: Thu 7–Fri 8) must skip Sat 9 / Sun 10 and land on Mon 11–Tue 12!
  const wkndDb = enableDependencies(aMoved, { shiftMode: "shift_overlapping", avoidWeekends: true });
  const shiftedWknd = shiftDependentDates(wkndDb, "a", { start: "2026-05-04", end: "2026-05-06" }, { start: "2026-05-06", end: "2026-05-08" }, "due");
  assert.deepEqual(shiftedWknd.rows.find((r) => r.id === "b")!.props.due, { start: "2026-05-11", end: "2026-05-12" });

  // Unlink & disable work cleanly.
  const unlinked = unlinkDependency(db, "a", "d");
  assert.equal(dependencyEdges(unlinked, unlinked.rows, "due").length, 2);
  assert.equal(dependencyEdges(disableDependencies(db), db.rows, "due").length, 0);
});

test("verification helpers and conditional color evaluator", () => {
  let db = addProperty(emptyDatabase("tasks"), { id: "ver", name: "Verified", type: "verification", verificationDefaultDays: 30 });
  db = addRow(db, { id: "r1", props: { title: "Policy", priority: "high", status: "doing" } });

  assert.equal(verificationStatus(db.rows[0].props.ver, "2026-05-01T00:00:00Z"), "unverified");
  const vActive = verifyRow(db, "r1", "ver", { state: "verified", verifiedBy: "alice", now: "2026-05-01T00:00:00Z" });
  assert.equal(verificationStatus(vActive.rows[0].props.ver, "2026-05-15T00:00:00Z"), "verified");
  assert.equal(verificationStatus(vActive.rows[0].props.ver, "2026-06-05T00:00:00Z"), "expired");

  const vIndef = verifyRow(db, "r1", "ver", { state: "verified", days: null, now: "2026-05-01T00:00:00Z" });
  assert.equal(verificationStatus(vIndef.rows[0].props.ver, "2099-01-01T00:00:00Z"), "verified");

  const vCleared = verifyRow(vIndef, "r1", "ver", { state: "unverified" });
  assert.equal(verificationStatus(vCleared.rows[0].props.ver), "unverified");

  // Conditional color rules: row vs cell, first-match-wins, matchOptionColors, disabled skipped.
  const view: DatabaseView = {
    ...db.views[0],
    conditionalColors: [
      { id: "disabled", enabled: false, color: "purple", scope: "row", filter: { propertyId: "priority", operator: "is", value: "high" } },
      { id: "cell1", enabled: true, color: "gold", scope: "cell", propertyId: "priority", matchOptionColors: true },
      { id: "row1", enabled: true, color: "red", scope: "row", filter: { propertyId: "priority", operator: "is", value: "high" } },
      { id: "row2", enabled: true, color: "blue", scope: "row", filter: { propertyId: "status", operator: "group_is", value: "in_progress" } },
    ],
  };
  assert.equal(resolveConditionalColor(db, view, db.rows[0], {}), "red");
  assert.equal(resolveConditionalColor(db, view, db.rows[0], {}, "priority"), "red"); // priority high option color is red
  assert.equal(resolveConditionalColor(db, view, db.rows[0], {}, "notes"), null);
});

test("button execution and local automations enforce confirm, XSS guard, no-chain, lock halt, and error isolation", () => {
  let db = emptyDatabase("tasks");
  db = addProperty(db, { id: "owner", name: "Owner", type: "person" });
  db = addProperty(db, { id: "ver", name: "Verified", type: "verification" });
  db = addRow(db, { id: "r1", props: { title: "Release", estimate: 4, status: "todo" } });

  const steps: DatabaseActionStep[] = [
    { type: "confirm", title: "Confirm ship?", confirmLabel: "Ship" },
    { type: "edit_row", props: { status: "done", due: "@today", owner: "@me", estimate: 2 }, mode: "add" },
    { type: "verify_row", state: "verified", days: 14 },
    { type: "add_row", props: { title: "Follow-up", due: "@now" } },
    { type: "open_page", target: "created" },
    { type: "notify", message: "Shipped!" },
  ];

  // Without confirmed: true -> returns confirmation prompt with ZERO mutations.
  const pending = executeSteps(db, "r1", steps, { now: "2026-05-10T12:00:00Z", actor: "alice" });
  assert.equal(pending.needsConfirmation?.title, "Confirm ship?");
  assert.deepEqual(pending.doc, db);

  // With confirmed: true -> executes all steps cleanly.
  const ran = executeSteps(db, "r1", steps, { now: "2026-05-10T12:00:00Z", actor: "alice", confirmed: true });
  assert.equal(ran.doc.rows.find((r) => r.id === "r1")!.props.status, "done");
  assert.equal(ran.doc.rows.find((r) => r.id === "r1")!.props.estimate, 6);
  assert.deepEqual(ran.doc.rows.find((r) => r.id === "r1")!.props.owner, ["alice"]);
  assert.equal(verificationStatus(ran.doc.rows.find((r) => r.id === "r1")!.props.ver, "2026-05-15T00:00:00Z"), "verified");
  assert.equal(ran.createdRowIds.length, 1);
  assert.equal(ran.openTarget, ran.createdRowIds[0]);
  assert.deepEqual(ran.notifications, ["Shipped!"]);
  assert.deepEqual(roundTrip(ran.doc), ran.doc);

  // XSS / unsafe open_page target rejected at runtime too!
  assert.throws(() => executeSteps(db, "r1", [{ type: "open_page", target: "javascript:alert(1)" }], { confirmed: true }), /unsafe|invalid/i);
  assert.throws(() => executeSteps(db, "r1", [{ type: "open_page", target: "data:text/html,<svg/onload=alert(1)>" }], { confirmed: true }), /unsafe|invalid/i);

  // Automations: trigger match, no-chain guard, locked DB halt, and error isolation.
  let autoDb: DatabaseDoc = {
    ...db,
    automations: [
      {
        id: "a_ok", name: "Auto verify on done", enabled: true,
        triggers: [{ type: "property_edited", propertyId: "status", operator: "is", value: "done" }],
        actions: [{ type: "verify_row", state: "verified", days: 7 }, { type: "notify", message: "Auto verified" }],
      },
      {
        id: "a_broken", name: "Broken step", enabled: true,
        triggers: [{ type: "property_edited", propertyId: "status" }],
        actions: [{ type: "edit_row", props: { nonexistent_prop: 123 } }],
      },
      {
        id: "a_add", name: "On page added", enabled: true,
        triggers: [{ type: "page_added" }],
        actions: [{ type: "edit_row", props: { priority: "high" } }],
      },
    ],
  };

  // Locked DB halts automations completely.
  const lockedRun = runAutomations({ ...autoDb, locked: true }, { type: "property_edited", rowId: "r1", changedProps: ["status"] });
  assert.deepEqual(lockedRun.ranIds, []);

  // Non-zero depth enforces strict no-chain guard.
  const nestedRun = runAutomations(autoDb, { type: "property_edited", rowId: "r1", changedProps: ["status"] }, { depth: 1 });
  assert.deepEqual(nestedRun.ranIds, []);

  // Real edit triggers a_ok (succeeds) and a_broken (caught, disabled, lastError recorded without crashing).
  const edited = editRow(autoDb, "r1", { props: { status: "done" } });
  const res = runAutomations(edited, { type: "property_edited", rowId: "r1", changedProps: ["status"] }, { now: "2026-05-10T00:00:00Z", actor: "bob" });
  assert.deepEqual(res.ranIds, ["a_ok"]);
  assert.deepEqual(res.notifications, ["Auto verified"]);
  assert.equal(verificationStatus(res.doc.rows[0].props.ver, "2026-05-12T00:00:00Z"), "verified");
  assert.ok(res.errors.a_broken);
  const brokenAfter = res.doc.automations!.find((a) => a.id === "a_broken")!;
  assert.equal(brokenAfter.enabled, false);
  assert.ok(brokenAfter.lastError);

  // page_added trigger fires cleanly.
  const withNew = addRow(res.doc, { id: "r2", props: { title: "New item" } });
  const addRes = runAutomations(withNew, { type: "page_added", rowId: "r2" });
  assert.deepEqual(addRes.ranIds, ["a_add"]);
  assert.equal(addRes.doc.rows.find((r) => r.id === "r2")!.props.priority, "high");
});

test("automations and conditional color share canonical filter evaluation (relative dates, expired verification, @me, formulas)", () => {
  let db = emptyDatabase("tasks");
  db = addPerson(db, { id: "u1", name: "Ada Lovelace" });
  db = addProperty(db, { id: "owner", name: "Owner", type: "person" });
  db = addProperty(db, { id: "ver", name: "Verified", type: "verification" });
  db = addProperty(db, { id: "double", name: "Double", type: "formula", formula: 'prop("Estimate") * 2' });
  db = addRow(db, {
    id: "r1",
    props: {
      title: "Audit",
      status: "todo",
      estimate: 6,
      due: { start: "2026-05-12" },
      owner: ["u1"],
      ver: { state: "verified", start: "2026-04-01T00:00:00Z", end: "2026-05-01T00:00:00Z" },
    },
  });

  const now = "2026-05-13T12:00:00.000Z"; // Wednesday; ISO week Mon 2026-05-11 .. Sun 2026-05-17
  const relView: DatabaseView = {
    ...db.views[0],
    id: "v_rel",
    filter: {
      op: "and",
      rules: [
        { propertyId: "due", operator: "is_relative_to_today", value: "this:1:week" },
        { propertyId: "ver", operator: "is", value: "expired" },
        { propertyId: "owner", operator: "contains", value: "@me" },
        { propertyId: "double", operator: ">=", value: 12 },
      ],
    },
    conditionalColors: [
      {
        id: "c_rel",
        enabled: true,
        color: "orange",
        scope: "row",
        filter: { propertyId: "due", operator: "is_relative_to_today", value: "this:1:week" },
      },
      {
        id: "c_exp",
        enabled: true,
        color: "red",
        scope: "cell",
        propertyId: "ver",
        filter: { propertyId: "ver", operator: "is", value: "expired" },
      },
      {
        id: "c_form",
        enabled: true,
        color: "green",
        scope: "cell",
        propertyId: "double",
        filter: { propertyId: "double", operator: ">", value: 10 },
      },
    ],
  };

  assert.equal(resolveConditionalColor(db, relView, db.rows[0], {}, undefined, undefined, { now, actor: "u1" }), "orange");
  assert.equal(resolveConditionalColor(db, relView, db.rows[0], {}, "ver", undefined, { now, actor: "u1" }), "red");
  assert.equal(resolveConditionalColor(db, relView, db.rows[0], {}, "double", undefined, { now, actor: "u1" }), "green");

  const autoDb: DatabaseDoc = {
    ...db,
    views: [...db.views, relView],
    automations: [
      {
        id: "a_canonical",
        name: "Escalate matching view row",
        enabled: true,
        viewId: "v_rel",
        triggers: [{ type: "property_edited", propertyId: "due", operator: "is_relative_to_today", value: "past:7:day" }],
        actions: [{ type: "edit_row", props: { priority: "high" } }],
      },
    ],
  };
  const res = runAutomations(autoDb, { type: "property_edited", rowId: "r1", changedProps: ["due"] }, { now, actor: "u1" });
  assert.deepEqual(res.ranIds, ["a_canonical"]);
  assert.equal(res.doc.rows[0].props.priority, "high");

  // Wrong actor does not satisfy @me in view filter.
  const wrongActor = runAutomations(autoDb, { type: "property_edited", rowId: "r1", changedProps: ["due"] }, { now, actor: "u2" });
  assert.deepEqual(wrongActor.ranIds, []);
});

test("verifyRow normalizes date-only end to end-of-day UTC so expiring today succeeds", () => {
  let db = addProperty(emptyDatabase("tasks"), { id: "ver", name: "Verified", type: "verification" });
  db = addRow(db, { id: "r1", props: { title: "Policy" } });

  const verifiedToday = verifyRow(db, "r1", "ver", {
    state: "verified",
    end: "2026-06-15",
    now: "2026-06-15T14:30:00.000Z",
  });
  const cell = verifiedToday.rows[0].props.ver as { state: string; start?: string; end?: string | null };
  assert.equal(cell.state, "verified");
  assert.equal(cell.end, "2026-06-15T23:59:59.999Z");
  assert.equal(verificationStatus(verifiedToday.rows[0].props.ver, "2026-06-15T18:00:00.000Z"), "verified");
  assert.equal(verificationStatus(verifiedToday.rows[0].props.ver, "2026-06-16T00:00:00.000Z"), "expired");
  assert.deepEqual(roundTrip(verifiedToday), verifiedToday);

  // Yesterday's date-only end still fails validation.
  assert.throws(
    () => verifyRow(db, "r1", "ver", { state: "verified", end: "2026-06-14", now: "2026-06-15T14:30:00.000Z" }),
    /ends before it starts/,
  );
});

test("CSV export and import round-trip formatted dates losslessly in canonical ISO", () => {
  let schema = editProperty(emptyDatabase("tasks"), "due", { dateFormat: "day_month_year" });
  schema = addProperty(schema, { id: "rel_date", name: "Relative Date", type: "date", dateFormat: "relative" });
  schema = addProperty(schema, { id: "us_date", name: "US Date", type: "date", dateFormat: "month_day_year" });

  const src = addRow(schema, {
    props: {
      title: "Launch",
      due: { start: "2026-06-15", end: "2026-06-20" },
      rel_date: { start: new Date().toISOString().slice(0, 10) },
      us_date: { start: "2026-11-05T09:30:00Z", end: "2026-11-05T11:00:00Z", includeTime: true },
    },
  });

  const csv = databaseToCsv(src);
  const records = parseCsv(csv);
  const dueName = schema.properties.find((p) => p.id === "due")!.name;
  const dueIdx = records[0].indexOf(dueName);
  const relIdx = records[0].indexOf("Relative Date");
  const usIdx = records[0].indexOf("US Date");
  assert.equal(records[1][dueIdx], "2026-06-15 → 2026-06-20");
  assert.equal(records[1][relIdx], new Date().toISOString().slice(0, 10));
  assert.equal(records[1][usIdx], "2026-11-05T09:30:00Z → 2026-11-05T11:00:00Z");

  const reimported = importCsv(schema, csv);
  assert.deepEqual(reimported.rows[0].props.due, src.rows[0].props.due);
  assert.deepEqual(reimported.rows[0].props.rel_date, src.rows[0].props.rel_date);
  assert.deepEqual(reimported.rows[0].props.us_date, src.rows[0].props.us_date);
});

test("creating a new database from imported JSON degrades dangling two-way relations to one-way across HTTP and CLI", async (t) => {
  const { e, dbPath } = await setup(t);
  let raw = emptyDatabase("tasks");
  raw = addProperty(raw, {
    id: "ext_rel",
    name: "Missing Project",
    type: "relation",
    databaseId: "nonexistent-target-db",
    inverseId: "inv_tasks",
    inverseName: "Tasks",
  });
  raw = addRow(raw, { id: "r1", props: { title: "Orphaned task" } });

  // HTTP POST /api/notes with JSON string
  const app = createApp(e);
  const res = await app.request("/api/notes", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ title: "Imported HTTP", kind: "database", database: JSON.stringify(raw) }),
  });
  assert.equal(res.status, 200, await res.clone().text());
  const createdHttp = await res.json();
  const relHttp = createdHttp.database.properties.find((p: { id: string }) => p.id === "ext_rel");
  assert.equal(relHttp.databaseId, "nonexistent-target-db");
  assert.equal(relHttp.inverseId, undefined);
  assert.equal(relHttp.inverseName, undefined);

  // CLI note db create --data -
  let stdout = "";
  let stderr = "";
  const code = await run(["--db", dbPath, "note", "db", "create", "Imported CLI", "--data", "-"], {
    stdout: (s) => { stdout += s; },
    stderr: (s) => { stderr += s; },
    stdin: () => JSON.stringify(raw),
    isTTY: false,
    env: process.env,
  });
  assert.equal(code, 0, stderr);
  const createdCli = JSON.parse(stdout);
  const relCli = createdCli.database.properties.find((p: { id: string }) => p.id === "ext_rel");
  assert.equal(relCli.databaseId, "nonexistent-target-db");
  assert.equal(relCli.inverseId, undefined);
  assert.equal(relCli.inverseName, undefined);
});

test("two-way relation inverse with limit=1 evicts stale forward link on source database", async (t) => {
  const { e } = await setup(t);
  const projectsId = e.notes.create({ title: "Projects", kind: "database" }).id;
  const tasksId = e.notes.create({ title: "Tasks", kind: "database" }).id;

  e.databases.change(projectsId, "row-add", { id: "p1", props: { title: "Alpha" } });
  e.databases.change(tasksId, "prop-add", {
    id: "project",
    name: "Project",
    type: "relation",
    databaseId: projectsId,
    inverseId: "lead_task",
    inverseName: "Lead Task",
  });
  e.databases.change(projectsId, "prop-edit", { limit: 1 }, "lead_task");

  e.databases.change(tasksId, "row-add", { id: "t1", props: { title: "Task 1", project: ["p1"] } });
  assert.deepEqual(e.databases.get(projectsId).database.rows[0].props.lead_task, ["t1"]);

  // Linking t2 -> p1 evicts t1 on Projects.lead_task (limit: 1) AND must strip p1 from t1.project!
  e.databases.change(tasksId, "row-add", { id: "t2", props: { title: "Task 2", project: ["p1"] } });
  const projectsAfter = e.databases.get(projectsId).database;
  const tasksAfter = e.databases.get(tasksId).database;
  assert.deepEqual(projectsAfter.rows[0].props.lead_task, ["t2"]);
  assert.deepEqual(tasksAfter.rows.find((r) => r.id === "t1")!.props.project, []);
  assert.deepEqual(tasksAfter.rows.find((r) => r.id === "t2")!.props.project, ["p1"]);
});

test("import-json merge remaps property and option IDs inside button actions and automations", async (t) => {
  const { e } = await setup(t);
  // Target DB has status property with id "status" and option "done" ("Done"), plus text property "p_collide"
  let target = emptyDatabase("tasks");
  target = addProperty(target, { id: "p_collide", name: "Notes Copy", type: "text" });
  target = addRow(target, { id: "r_target", props: { title: "Existing" } });
  const targetNote = e.notes.create({ title: "Target", kind: "database", database: target });

  // Incoming DB uses different IDs for Status ("st_in", option "opt_done" named "Complete") and collides on "p_collide" (as number)
  let incoming = purgeDeletedProperty(removeProperty(emptyDatabase(), "status"), "status");
  incoming = addProperty(incoming, {
    id: "st_in",
    name: "Status",
    type: "status",
    options: [
      { id: "opt_todo", name: "To do", color: "grey", group: "todo" },
      { id: "opt_done", name: "Complete", color: "green", group: "complete" },
    ],
  });
  incoming = addProperty(incoming, { id: "p_collide", name: "Score", type: "number" });
  incoming = addProperty(incoming, {
    id: "btn_in",
    name: "Finish",
    type: "button",
    actions: [{ type: "edit_row", props: { st_in: "opt_done", p_collide: 99 } }],
  });
  incoming = {
    ...incoming,
    automations: [
      {
        id: "auto_in",
        name: "On finish",
        enabled: true,
        triggers: [{ type: "property_edited", propertyId: "st_in", operator: "is", value: "opt_done" }],
        actions: [{ type: "edit_row", props: { p_collide: 42 } }],
      },
    ],
  };

  const mergedNote = e.databases.change(targetNote.id, "import-json", { database: incoming, mode: "merge" });
  const merged = mergedNote.database!;
  const remappedScore = merged.properties.find((p) => p.type === "number" && p.name === "Score")!;
  assert.notEqual(remappedScore.id, "p_collide");

  const mergedBtn = merged.properties.find((p) => p.type === "button" && p.name === "Finish")!;
  const editStep = mergedBtn.actions![0];
  assert.equal(editStep.type, "edit_row");
  assert.equal(editStep.props.status, "done");
  assert.equal(editStep.props[remappedScore.id], 99);
  assert.equal(editStep.props.st_in, undefined);
  assert.equal(editStep.props.p_collide, undefined);

  const mergedAuto = merged.automations!.find((a) => a.name === "On finish")!;
  assert.equal(mergedAuto.triggers[0].type, "property_edited");
  assert.equal(mergedAuto.triggers[0].propertyId, "status");
  assert.equal(mergedAuto.triggers[0].value, "done");
  assert.equal(mergedAuto.actions[0].type, "edit_row");
  assert.equal(mergedAuto.actions[0].props[remappedScore.id], 42);

  // Executing the merged button mutates the target row cleanly using the remapped property/option IDs!
  const ran = e.databases.change(targetNote.id, "button-run", { propId: mergedBtn.id }, "r_target");
  assert.equal(ran.note.database!.rows[0].props.status, "done");
  assert.equal(ran.note.database!.rows[0].props[remappedScore.id], 42); // automation ran on status -> done!
});

test("Formula ReDoS guards, unique() step budget, and open/cover/avatar URL validation", () => {
  for (const pat of [
    "((a)|a)+$",
    "[a-z]*[a-z]*[a-z]*[a-z]*[a-z]*[a-z]*!",
    "([a-z]|a)+$",
    "(\\w|a)+$",
    "(a|A)+$",
    "(a{0}|b)+$",
    "[^z]*x?[^z]*z",
    "a*b?a*!",
    "a*\\ba*",
    "[^z]*(?:x?)[^z]*z",
  ]) {
    assert.equal(evaluateFormula(`test("aaaaaaaaaa!", ${JSON.stringify(pat)})`).ok, false, pat);
  }
  assert.deepEqual(evaluateFormula('test("catdog", "^(cat|dog)+$")'), { ok: true, value: true });
  assert.deepEqual(evaluateFormula('test("aaabcc", "^a+b?c+$")'), { ok: true, value: true });

  // Primitive Set fast-path in unique() + step budget bound.
  const large = Array.from({ length: 500 }, (_, i) => i % 25);
  const uniqRes = evaluateFormula('prop("Nums").unique()', () => large);
  assert.equal(uniqRes.ok, true);
  assert.equal((uniqRes.value as number[]).length, 25);

  const hugeComplex = Array.from({ length: 400 }, (_, i) => ({ start: `2026-01-${String((i % 28) + 1).padStart(2, "0")}`, end: `2026-02-${String((i % 28) + 1).padStart(2, "0")}` }));
  // Exceeds MAX_STEPS in O(k^2) complex comparisons if not deduplicated early, verifying budget enforcement.
  const distinctDates = Array.from({ length: 250 }, (_, i) => {
    const d = new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);
    const d2 = new Date(Date.UTC(2026, 0, 2 + i)).toISOString().slice(0, 10);
    return { start: d, end: d2 };
  });
  assert.equal(evaluateFormula('prop("Dates").unique()', () => distinctDates).ok, false);
  assert.equal(evaluateFormula('prop("Dates").unique()', () => hugeComplex.slice(0, 30)).ok, true);

  // fs: targets fail closed on malformed percent-encoding, encoded slashes/dots, and traversal.
  for (const badTarget of [
    "fs:root/%ZZ/secret.md",
    "fs:root/%E0%A4%A/secret.md",
    "fs:root/a%2fb",
    "fs:root/a%2eb",
    "fs:root/%5csecret.md",
    "fs:root/%252e%252e/secret.md",
    "fs:root\\..\\secret.md",
    "/\\evil.example",
    "//evil.example",
    "https://example.org/a\nb",
  ]) {
    assert.equal(isSafeOpenTarget(badTarget), false, badTarget);
  }
  assert.equal(isSafeOpenTarget("fs:root/sub/page.etude"), true);
  assert.equal(isSafeOpenTarget("fs:root/100%20done.md"), true);

  // avatarOf and coverOf reject backslash protocol-relative URLs and C0 control chars.
  const db = emptyDatabase("tasks");
  for (const badAvatar of ["/\\evil.example", "//evil.example", "\\\\evil.example", "https://example.org/a\nb.png", "ok\x00bad"]) {
    assert.throws(() => addPerson(db, { id: "u_bad", name: "Bad", avatar: badAvatar }), /unsafe|invalid|text/i, badAvatar);
  }
  for (const badCover of ["/\\evil.example", "//evil.example", "red\nblue", "\x01red"]) {
    assert.throws(() => addRow(db, { cover: badCover, props: { title: "Bad cover" } }), /unsafe|expected a cover|text/i, badCover);
  }
  const okPerson = addPerson(db, { id: "u_ok", name: "Good", avatar: "https://example.org/avatar.png" });
  assert.equal(okPerson.people![0].avatar, "https://example.org/avatar.png");
});

test("removeProperty stashes non-empty row values, restoreProperty brings them back, and purgeDeletedProperty discards them", () => {
  let db = addProperty(emptyDatabase("tasks"), { id: "secret_note", name: "Secret Note", type: "text" });
  db = addProperty(db, { id: "empty_col", name: "Empty Col", type: "text" });
  db = addRows(db, [
    { id: "r1", props: { title: "First", secret_note: "sentinel 42", empty_col: "" } },
    { id: "r2", props: { title: "Second", secret_note: "", empty_col: null } },
  ]);

  // Deleting a property with only empty values omits `values` cleanly.
  const removedEmpty = removeProperty(db, "empty_col");
  assert.equal(removedEmpty.deletedProperties?.length, 1);
  assert.equal(removedEmpty.deletedProperties![0].values, undefined);
  assert.deepEqual(roundTrip(removedEmpty), removedEmpty);

  // Deleting a property with real values strips it from rows and stashes non-empty entries in deletedProperties.
  const removed = removeProperty(db, "secret_note");
  assert.equal(removed.properties.some((p) => p.id === "secret_note"), false);
  assert.equal(removed.rows[0].props.secret_note, undefined);
  assert.equal(removed.rows[1].props.secret_note, undefined);
  assert.deepEqual(removed.deletedProperties![0].values, { r1: "sentinel 42" });
  assert.deepEqual(roundTrip(removed), removed);

  // Corrupt or stale row IDs in deletedProperties[].values are safely skipped by checkDatabase without failing.
  const corrupt = structuredClone(removed);
  corrupt.deletedProperties![0].values = {
    r1: "sentinel 42",
    missing_row: "ghost",
    r2: 12345 as unknown as string,
  };
  const checked = checkDatabase(corrupt, checkDoc);
  assert.deepEqual(checked.deletedProperties![0].values, { r1: "sentinel 42" });

  // Restoring brings back BOTH the property schema AND the stashed cell value on r1.
  const restored = restoreProperty(removed, "secret_note");
  assert.ok(restored.properties.some((p) => p.id === "secret_note"));
  assert.equal(restored.deletedProperties, undefined);
  assert.equal(restored.rows[0].props.secret_note, "sentinel 42");
  assert.equal(restored.rows[1].props.secret_note, undefined);
  assert.deepEqual(roundTrip(restored), restored);

  // Deleting again and purging permanently removes both schema and stashed values.
  const deletedAgain = removeProperty(restored, "secret_note");
  assert.deepEqual(deletedAgain.deletedProperties![0].values, { r1: "sentinel 42" });
  const purged = purgeDeletedProperty(deletedAgain, "secret_note");
  assert.equal(purged.deletedProperties, undefined);
  assert.equal(purged.properties.some((p) => p.id === "secret_note"), false);
  assert.equal(purged.rows[0].props.secret_note, undefined);
  assert.deepEqual(roundTrip(purged), purged);
});

test("direct editRow/updateRows rejects sub-item cycles, preserves parent/child symmetry, and buildSubitemTree never drops cyclic rows", () => {
  let db = enableSubitems(emptyDatabase("tasks"));
  const { parentPropertyId, childPropertyId } = db.subitems!;
  db = addRows(db, [
    { id: "prd25", props: { title: "PRD-25" } },
    { id: "prd39", props: { title: "PRD-39" } },
    { id: "prd40", props: { title: "PRD-40" } },
    { id: "other", props: { title: "Other" } },
  ]);

  // Direct editRow on parentPropertyId keeps parent/child symmetric.
  db = editRow(db, "prd39", { props: { [parentPropertyId]: ["prd25"] } });
  assert.deepEqual(db.rows.find((r) => r.id === "prd39")!.props[parentPropertyId], ["prd25"]);
  assert.deepEqual(db.rows.find((r) => r.id === "prd25")!.props[childPropertyId], ["prd39"]);

  db = editRow(db, "prd40", { props: { [parentPropertyId]: ["prd39"] } });
  assert.deepEqual(db.rows.find((r) => r.id === "prd39")!.props[childPropertyId], ["prd40"]);

  // Direct editRow cycle attempts (self-loop, 2-node cycle, 3-node cycle) via parent OR child property MUST fail with 400.
  assert.throws(
    () => editRow(db, "prd25", { props: { [parentPropertyId]: ["prd25"] } }),
    (err: unknown) => err instanceof Error && /sub-item cycle is not allowed/i.test(err.message) && (err as { status?: number }).status === 400,
  );
  assert.throws(
    () => editRow(db, "prd25", { props: { [parentPropertyId]: ["prd39"] } }),
    (err: unknown) => err instanceof Error && /sub-item cycle is not allowed/i.test(err.message) && (err as { status?: number }).status === 400,
  );
  assert.throws(
    () => editRow(db, "prd25", { props: { [parentPropertyId]: ["prd40"] } }),
    (err: unknown) => err instanceof Error && /sub-item cycle is not allowed/i.test(err.message) && (err as { status?: number }).status === 400,
  );
  assert.throws(
    () => updateRows(db, ["prd39"], { props: { [childPropertyId]: ["prd40", "prd25"] } }),
    (err: unknown) => err instanceof Error && /sub-item cycle is not allowed/i.test(err.message) && (err as { status?: number }).status === 400,
  );
  assert.throws(
    () => editRow(db, "prd40", { props: { [childPropertyId]: ["prd25"] } }),
    (err: unknown) => err instanceof Error && /sub-item cycle is not allowed/i.test(err.message) && (err as { status?: number }).status === 400,
  );

  // Valid reparenting via editRow stays symmetric without error.
  const reparented = editRow(db, "prd39", { props: { [parentPropertyId]: ["other"] } });
  assert.deepEqual(reparented.rows.find((r) => r.id === "prd25")!.props[childPropertyId], []);
  assert.deepEqual(reparented.rows.find((r) => r.id === "other")!.props[childPropertyId], ["prd39"]);

  // Corrupted legacy doc with a pure 2-node cycle (PRD-25 <-> PRD-39) must NEVER drop rows in buildSubitemTree.
  const corrupted = structuredClone(db);
  corrupted.rows.find((r) => r.id === "prd25")!.props[parentPropertyId] = ["prd39"];
  corrupted.rows.find((r) => r.id === "prd25")!.props[childPropertyId] = ["prd39"];
  corrupted.rows.find((r) => r.id === "prd39")!.props[parentPropertyId] = ["prd25"];
  corrupted.rows.find((r) => r.id === "prd39")!.props[childPropertyId] = ["prd25"];
  corrupted.rows.find((r) => r.id === "prd40")!.props[parentPropertyId] = [];
  const pairRows = corrupted.rows.filter((r) => r.id === "prd25" || r.id === "prd39");

  const collapsedNested = buildSubitemTree(corrupted, pairRows, "nested", new Set());
  assert.equal(collapsedNested.length, 1);
  assert.equal(collapsedNested[0].row.id, "prd25");
  assert.equal(collapsedNested[0].depth, 0);
  assert.equal(collapsedNested[0].hasChildren, true);
  assert.equal(collapsedNested[0].childCount, 1);

  const expandedNested = buildSubitemTree(corrupted, pairRows, "nested", new Set(["prd25", "prd39"]));
  assert.deepEqual(expandedNested.map((n) => [n.row.id, n.depth]), [["prd25", 0], ["prd39", 1]]);
  assert.equal(expandedNested[1].hasChildren, false);

  const hiddenMode = buildSubitemTree(corrupted, pairRows, "hidden", new Set());
  assert.equal(hiddenMode.length, 1);
  assert.equal(hiddenMode[0].row.id, "prd25");
});
