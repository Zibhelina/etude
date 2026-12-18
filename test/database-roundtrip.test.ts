import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { run } from "../src/cli/run.ts";
import { addProperty, addRow, addTemplate, addView, editView, emptyDatabase } from "../src/core/database.ts";
import { enableDependencies, enableSubitems } from "../src/core/database-structure.ts";
import { Etude } from "../src/core/engine.ts";
import { markdownToDoc } from "../src/core/notes-md.ts";
import { installShareTables, mediaOf, stateHash, stateOf } from "../src/core/share/local.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { project } from "../src/core/sync/project.ts";

const temp = () => mkdtempSync(join(tmpdir(), "database-roundtrip-"));
const open = async (home: string) => {
  mkdirSync(home, { recursive: true });
  return Etude.open(join(home, "etude.db"), { home });
};

function seed(e: Etude) {
  const linked = e.notes.create({ title: "Reference" });
  const doc = markdownToDoc("## Background\n\nSee [[Reference]] for the calibration procedure.", { page: () => linked.id });
  const file = e.storeMedia("test.png", Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10])).file;
  let db = addProperty(emptyDatabase("tasks"), { type: "files", name: "Figures", id: "figures" });
  db = addTemplate(db, { id: "start", name: "Start", doc, isDefault: true });
  db = addRow(db, { id: "item", props: { title: "Research", estimate: 6, figures: [file] } });
  db = editView(db, "table", { group: { propertyId: "status" }, calculations: { estimate: "sum" } });
  const note = e.notes.create({ title: "Tasks", kind: "database", database: db });
  return { id: note.id, linkedId: linked.id, db, file };
}

function verify(e: Etude, fixture: ReturnType<typeof seed>) {
  const { id, db, linkedId, file } = fixture;
  const note = e.notes.get(id);
  assert.equal(note.kind, "database");
  assert.deepEqual(note.database, db);
  assert.equal(e.databases.query(id).calculations.estimate, 6);
  assert.equal(e.notes.search("calibration")[0].id, id);
  assert.equal(e.notes.backlinks(linkedId)[0].id, id);
  assert.equal(e.mediaInUse([file])?.(file), true);
}

test("folder transport syncs database scenes and media in both directions and a full replay rebuilds text and links", async () => {
  const root = temp();
  const devices: Etude[] = [];
  try {
    const folder = join(root, "sync");
    for (const name of ["one", "two"]) {
      const device = await open(join(root, name));
      devices.push(device);
      syncFor(device).setup({ folder });
      await syncFor(device).unlock({ password: "temporary sync test phrase" });
    }
    const [a, b] = devices;
    const fixture = seed(a);
    const sync = async () => {
      for (const e of [a, b, a]) await syncFor(e).now({ waitMedia: true });
    };
    const projects = a.notes.create({
      kind: "database", title: "Projects", database: addRow(emptyDatabase(), { id: "project", props: { title: "Pilot" } }),
    });
    await sync();
    verify(b, fixture);
    assert.deepEqual(b.readMediaFile(fixture.file), a.readMediaFile(fixture.file));
    assert.ok(b.db.get("SELECT 1 FROM sync_registers WHERE tbl='notes' AND key=? AND field='/scene'", fixture.id));
    assert.equal(b.db.get("SELECT 1 FROM sync_registers WHERE tbl='notes' AND key=? AND field='/text'", fixture.id), undefined);
    project(b);
    verify(b, fixture);
    b.databases.change(fixture.id, "prop-add", { id: "projects", name: "Projects", type: "relation", databaseId: projects.id, inverseId: "tasks" });
    b.databases.change(projects.id, "prop-add", { id: "effort", name: "Effort", type: "rollup", relationId: "tasks", targetId: "estimate", aggregation: "sum" });
    const edited = b.databases.change(fixture.id, "row-edit", { props: { title: "Review", estimate: 9, projects: ["project"] } }, "item");
    await sync();
    assert.deepEqual(a.notes.get(fixture.id).database, edited.database);
    assert.equal(a.databases.query(fixture.id).calculations.estimate, 9);
    assert.deepEqual(a.databases.get(projects.id).database.rows[0].props.tasks, ["item"]);
    assert.equal(a.databases.query(projects.id).values.project.effort, 9);
    a.databases.change(projects.id, "row-edit", { props: { tasks: [] } }, "project");
    await sync();
    assert.deepEqual(b.databases.get(fixture.id).database.rows[0].props.projects, []);
    assert.equal(b.databases.query(projects.id).values.project.effort, 0);
  } finally {
    for (const e of devices) e.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("shared-space state preserves database scenes, media, indexed pages and read-only access", async () => {
  const root = temp();
  const devices: Etude[] = [];
  try {
    for (const name of ["owner", "reader"]) devices.push(await open(join(root, name)));
    const [a, b] = devices;
    const fixture = seed(a);
    const { id, linkedId, file } = fixture;
    const state = (e: Etude, key: string) => stateOf(e.db.get("SELECT * FROM notes WHERE id = ?", key), key);
    const snapshot = state(a, id);
    assert.deepEqual(mediaOf(snapshot), [file]);
    b.notes.writeSynced(linkedId, state(a, linkedId));
    b.notes.writeSynced(id, snapshot);
    assert.equal(stateHash(state(b, id)), stateHash(snapshot));
    verify(b, fixture);
    installShareTables(b.db);
    b.db.run("INSERT INTO share_spaces(id,root_id,role) VALUES('space',?, 'view')", id);
    assert.equal(b.notes.get(id).share?.readonly, true);
    assert.throws(() => b.databases.change(id, "row-add", { props: { title: "New" } }), /view only/);
    assert.throws(() => b.notes.writeSynced(id, { ...snapshot, scene: { type: "database", version: 5 } }), /version/);
    verify(b, fixture);
  } finally {
    for (const e of devices) e.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("CLI backup and restore recover a database with its row pages, views and media references", async () => {
  const root = temp();
  const cli = async (...args: string[]) => {
    let errors = "";
    const result = await run(["db", ...args], {
      stdout: () => {}, stderr: (s) => { errors += s; }, isTTY: false, stdin: () => "", env: { ETUDE_HOME: root },
    });
    assert.equal(result, 0, errors);
  };
  try {
    const e = await open(root);
    let fixture: ReturnType<typeof seed>;
    try { fixture = seed(e); } finally { e.close(); }
    const copy = join(root, "copy.db");
    await cli("backup", copy);
    const live = await open(root);
    try {
      live.notes.delete(fixture.id);
      assert.throws(() => live.notes.get(fixture.id));
    } finally { live.close(); }
    await cli("restore", copy, "--yes");
    const restored = await open(root);
    try { verify(restored, fixture); } finally { restored.close(); }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("full-fidelity JSON export and import-json preserve schema, views, templates, subitems, dependencies, automations, conditional colors, page layout, people and row bodies", async () => {
  const root = temp();
  let e: Etude | undefined;
  try {
    e = await open(root);
    let db = emptyDatabase("tasks");
    db.description = "Roadmap Q4";
    db.people = [{ id: "u1", name: "Alex", email: "alex@example.invalid", color: "blue" }];
    db = addProperty(db, { id: "owner", name: "Owner", type: "person", defaultPerson: "u1" });
    db = addProperty(db, { id: "ver", name: "Verification", type: "verification", verificationDefaultDays: 90, ownerPropertyId: "owner" });
    db = addProperty(db, {
      id: "btn", name: "Complete", type: "button", buttonLabel: "Mark complete",
      actions: [{ type: "edit_row", props: { status: "done", done: true } }, { type: "notify", message: "Completed" }],
    });
    db = enableSubitems(db);
    db = enableDependencies(db, { shiftMode: "shift_maintain_gap", avoidWeekends: true });
    db = addView(db, {
      id: "chart1", name: "Summary chart", layout: "chart",
      chart: { type: "column", xPropertyId: "status", yAggregation: "count_all", showDataLabels: true },
    });
    db = addView(db, {
      id: "form1", name: "Intake", layout: "form",
      form: { title: "New task", questions: [{ id: "q1", propertyId: "title", required: true }] },
    });
    db = addView(db, {
      id: "feed1", name: "Updates", layout: "feed",
      feed: { excerptLines: 3, showCover: true, showAuthor: true },
    });
    db = editView(db, "table", {
      frozenColumns: 1,
      showVerticalLines: true,
      conditionalColors: [{
        id: "cc1", enabled: true, color: "red", scope: "row",
        filter: { propertyId: "priority", operator: "is", value: "high" },
      }],
    });
    db = addTemplate(db, {
      id: "tpl1", name: "Feature", isDefault: true,
      props: { priority: "high" },
      doc: markdownToDoc("## Spec\n\n- [ ] Write tests"),
    });
    db.pageLayout = {
      pinned: ["status", "owner"],
      visibility: { notes: "hide_when_empty" },
      fullWidth: true,
      subitemsDisplay: "section",
    };
    db.automations = [{
      id: "auto1", name: "Auto-check", enabled: true,
      triggers: [{ type: "property_edited", propertyId: "status", operator: "is", value: "done" }],
      actions: [{ type: "edit_row", props: { done: true } }],
    }];
    db = addRow(db, {
      id: "parent1",
      props: {
        title: "Ship parity", priority: "high", estimate: 8, owner: ["u1"],
        ver: { state: "verified", verifiedBy: "u1", start: "2026-01-01T00:00:00.000Z", end: null },
      },
      doc: markdownToDoc("## Launch plan\n\nPreserve rich row body."),
    }, null, "u1");
    db = addRow(db, {
      id: "child1",
      props: { title: "Subtask A", [db.subitems!.parentPropertyId]: ["parent1"] },
      doc: markdownToDoc("Child body."),
    }, null, "u1");

    const source = e.notes.create({ title: "Source DB", kind: "database", database: db });
    const exported = e.databases.export(source.id, "json");

    // 1. Replace import into a fresh database restores every single field identically.
    const target = e.notes.create({ title: "Imported DB", kind: "database" });
    const replaced = e.databases.change(target.id, "import-json", { database: exported, mode: "replace" });
    const expected = e.databases.get(source.id).database;
    assert.deepEqual(replaced.database, expected);
    assert.deepEqual(e.databases.get(target.id).database, expected);

    // 2. Merge import into an existing database preserves existing rows and appends incoming rows + views + schema.
    const existing = e.notes.create({ title: "Existing DB", kind: "database", template: "tasks" });
    e.databases.change(existing.id, "row-add", { id: "keep1", props: { title: "Keep me" } });
    const merged = e.databases.change(existing.id, "import-json", { database: exported, mode: "merge" });
    assert.equal(merged.database!.rows.length, 3);
    assert.equal(merged.database!.rows[0].props.title, "Keep me");
    assert.ok(merged.database!.rows.some((r) => r.props.title === "Ship parity"));
    assert.ok(merged.database!.subitems?.enabled);
    assert.ok(merged.database!.dependencies?.enabled);
    assert.ok(merged.database!.automations?.some((a) => a.name === "Auto-check"));
    assert.ok(merged.database!.views.some((v) => v.layout === "chart"));
    assert.ok(merged.database!.views.some((v) => v.layout === "form"));
    assert.ok(merged.database!.views.some((v) => v.layout === "feed"));
    assert.equal(merged.database!.people?.[0].name, "Alex");
    assert.equal(merged.database!.pageLayout?.fullWidth, true);
  } finally {
    e?.close();
    rmSync(root, { recursive: true, force: true });
  }
});
