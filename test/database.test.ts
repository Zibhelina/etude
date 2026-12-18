import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { COMMANDS } from "../src/cli/registry.ts";
import { parseInvocation, run } from "../src/cli/run.ts";
import { DATABASE_READS, DATABASE_WRITES, agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { addRow, emptyDatabase, PROPERTY_TYPES, type DatabaseProperty } from "../src/core/database.ts";
import { Etude } from "../src/core/engine.ts";
import { bringIntoNotebook } from "../src/core/folder-bring.ts";
import { takeIntoFolder } from "../src/core/folder-take.ts";
import { fsId, nativeFromText, nativeToText } from "../src/core/folders.ts";
import { markdownToDoc } from "../src/core/notes-md.ts";
import { mediaOf, stateOf } from "../src/core/share/local.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { createApp } from "../src/server/app.ts";

async function setup(t: TestContext) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "etude-database-")));
  const file = join(dir, "collection.db");
  const e = await Etude.open(file, { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });
  return { e, dir, file };
}

test("database scenes keep all property kinds, rich pages, media, search, links and agenda dates", async (t) => {
  const { e } = await setup(t);
  const media = "files/" + "a".repeat(64) + ".png";
  const starter = emptyDatabase("tasks");
  starter.people = [{ id: "u1", name: "Alex" }];
  const columns: DatabaseProperty[] = [
    { id: "tags", type: "multi_select", name: "Tags", options: [{ id: "art", name: "Illustration", color: "blue" }] },
    { id: "source", type: "url", name: "Source" },
    { id: "address", type: "email", name: "Email" },
    { id: "contact", type: "phone", name: "Contact" },
    { id: "files", type: "files", name: "Files" },
    { id: "linked", type: "relation", name: "Linked", databaseId: "self" },
    { id: "hours", type: "rollup", name: "Hours", relationId: "linked", targetId: "estimate", aggregation: "sum" },
    { id: "extra", type: "formula", name: "Extra", formula: 'prop("Estimate") + 1' },
    { id: "created", type: "created_time", name: "Created" },
    { id: "updated", type: "last_edited_time", name: "Updated" },
    { id: "key", type: "unique_id", name: "ID", prefix: "TASK" },
    { id: "assignee", type: "person", name: "Assignee" },
    { id: "author", type: "created_by", name: "Created by" },
    { id: "editor", type: "last_edited_by", name: "Last edited by" },
    { id: "action", type: "button", name: "Complete", buttonLabel: "Mark done", actions: [{ type: "edit_row", props: { done: true } }] },
    { id: "verified", type: "verification", name: "Verification", verificationDefaultDays: 30, ownerPropertyId: "assignee" },
  ];
  starter.properties.push(...columns);
  const database = addRow(starter, {
    id: "draft", icon: "✏️", cover: media, doc: markdownToDoc("## Outline\n\n- [ ] Revise [[Draft]] before publication."),
    props: {
      title: "Illustrate", status: "doing", priority: "high", due: { start: "2030-01-01", end: "2030-01-03" },
      notes: "Watercolor", estimate: 4, progress: 75, done: false, tags: ["art"], files: [media], source: "https://example.invalid",
      address: "contact@example.invalid", contact: "+1-555-0100", linked: [], assignee: ["u1"],
      verified: { state: "verified", verifiedBy: "u1", start: "2029-12-01T00:00:00.000Z", end: "2030-01-01T00:00:00.000Z" },
    },
  }, undefined, "u1");
  const n = e.notes.create({ title: "Editorial", kind: "database", database });
  const saved = e.databases.get(n.id);
  assert.deepEqual(new Set(saved.database.properties.map((p) => p.type)), new Set(PROPERTY_TYPES));
  assert.deepEqual(saved.database, database);
  const row = e.db.get("SELECT * FROM notes WHERE id=?", n.id)!;
  assert.deepEqual(JSON.parse(row.scene), database);
  assert.deepEqual(mediaOf(stateOf(row, n.id)), [media]);
  assert.equal(e.databases.query(n.id).values.draft.extra, 5);
  for (const word of ["Watercolor", "Illustration", "publication", "TASK-1"]) {
    assert.ok(e.notes.search(word).some((r) => r.id === n.id), word);
  }
  const page = e.notes.create({ title: "Draft" });
  assert.ok(e.notes.backlinks(page.id).some((r) => r.id === n.id));
  assert.ok(JSON.stringify(e.databases.get(n.id).database.rows[0].doc).includes(page.id));
  const embed = e.notes.portal(page.id, n.id);
  assert.equal(embed.doc.content!.at(-1)!.type, "databaseEmbed");
  assert.ok(e.notes.backlinks(n.id).some((r) => r.id === page.id));
  const agenda = () => e.agenda({ now: new Date("2029-12-01") }).items;
  assert.deepEqual(agenda(), [{ kind: "task", date: "2030-01-01", end: "2030-01-03", title: "Illustrate", noteId: n.id, board: "Editorial", column: "Due date", cardId: "draft", propertyId: "due" }]);
  e.databases.change(n.id, "row-edit", { props: { status: "done" } }, "draft");
  assert.deepEqual(agenda(), []);
  e.databases.change(n.id, "row-edit", { archived: true, props: { status: "todo" } }, "draft");
  assert.deepEqual(agenda(), []);
  assert.equal(e.databases.query(n.id, { archived: true }).rows.length, 1);
});

test("database validation, optimistic saves, template defaults, locks and undo protect stored state", async (t) => {
  const { e } = await setup(t);
  const n = e.notes.create({ title: "Backlog", kind: "database" });
  assert.throws(() => e.notes.create({ title: "Invalid", database: n.database }), /only a database/);
  assert.throws(() => e.notes.update(n.id, { kind: "page" }), /stays a database/);
  assert.throws(() => e.notes.update(n.id, { doc: markdownToDoc("Body") }), /rows/);
  assert.throws(() => e.notes.update(n.id, { database: { ...n.database, properties: [] } }), /title/i);
  assert.throws(() => e.databases.change(n.id, "prop-rm", {}, "title"), /title/i);
  const templated = e.databases.change(n.id, "template-add", {
    id: "review", name: "Review", props: { status: "doing" }, doc: markdownToDoc("Review the work."), isDefault: true,
  });
  const made = e.databases.change(n.id, "row-add", { props: { title: "Check" } });
  assert.deepEqual(made.database!.rows[0].doc, templated.database!.templates[0].doc);
  assert.equal(made.database!.rows[0].props.status, "doing");
  assert.throws(() => e.notes.update(n.id, { database: templated.database, base: templated.updated }), /changed/);
  const broken = structuredClone(made.database!);
  broken.rows[0].doc.content = [{ type: "7invalid" }];
  assert.throws(() => e.notes.update(n.id, { database: broken }), /document/);
  assert.deepEqual(e.notes.get(n.id).database, made.database);
  e.notes.update(n.id, { database: templated.database, base: made.updated });
  const blank = e.databases.change(n.id, "row-add", { templateId: null });
  assert.equal(blank.database!.rows[0].uniqueId, 2);
  assert.equal(blank.database!.rows[0].props.status, "todo");
  e.databases.change(n.id, "edit", { locked: true });
  assert.throws(() => e.databases.change(n.id, "row-add"), /unlock/);
  assert.throws(() => e.notes.update(n.id, { database: { ...blank.database, locked: true } }), /unlock/);
  e.databases.change(n.id, "edit", { locked: false });
  assert.equal(e.databases.change(n.id, "row-add").database!.rows.length, 2);
});

function related(e: Etude) {
  const a = e.notes.create({ title: "Projects", kind: "database" }).id;
  const b = e.notes.create({ title: "Tasks", kind: "database", template: "tasks" }).id;
  e.databases.change(a, "row-add", { id: "p", props: { title: "Release" } });
  e.databases.change(b, "prop-add", { id: "project", name: "Project", type: "relation", databaseId: a, inverseId: "tasks", inverseName: "Tasks" });
  e.databases.change(b, "row-add", { id: "t", props: { title: "Review", project: ["p"], estimate: 3 } });
  e.databases.change(a, "prop-add", { id: "hours", name: "Hours", type: "rollup", relationId: "tasks", targetId: "estimate", aggregation: "sum" });
  return { a, b };
}

test("either end of a relation edits the other note atomically, with current rollups and clean unlinking", async (t) => {
  const { e } = await setup(t);
  const { a, b } = related(e);
  const db = e.databases;
  const links = () => db.get(a).database.rows[0].props.tasks;
  assert.deepEqual(links(), ["t"]);
  assert.equal(db.query(a).values.p.hours, 3);
  assert.match(db.export(a, "csv"), /Release,.*?,3\r\n/);
  db.change(b, "prop-edit", { inverseName: "Work items" }, "project");
  assert.equal(db.get(a).database.properties.find((p) => p.id === "tasks")!.name, "Work items");
  db.change(a, "prop-edit", { name: "Tasks" }, "tasks");
  assert.equal(db.get(b).database.properties.find((p) => p.id === "project")!.inverseName, "Tasks");
  const snapshot = db.get(b);
  assert.throws(() => db.change(b, "row-edit", { props: { project: ["missing"] } }, "t"), /related row/);
  assert.deepEqual(db.get(b), snapshot);
  db.change(a, "edit", { locked: true });
  assert.throws(() => db.change(b, "row-rm", {}, "t"), /locked/);
  assert.deepEqual(db.get(b), snapshot);
  db.change(a, "edit", { locked: false });
  db.change(a, "row-edit", { props: { tasks: [] } }, "p");
  assert.deepEqual(db.get(b).database.rows[0].props.project, []);
  db.change(a, "row-edit", { props: { tasks: ["t"] } }, "p");
  assert.deepEqual(db.get(b).database.rows[0].props.project, ["p"]);
  db.change(b, "row-rm", {}, "t");
  assert.deepEqual(links(), []);
  db.change(b, "prop-rm", {}, "project");
  assert.equal(db.get(a).database.properties.find((p) => p.id === "tasks")!.inverseId, undefined);
});

test("a self relation mirrors edits from both directions without recursion", async (t) => {
  const { e } = await setup(t);
  const db = e.databases;
  const { id } = e.notes.create({ kind: "database", title: "Sequence" });
  db.change(id, "row-add", { id: "one" });
  db.change(id, "prop-add", { id: "prev", name: "Previous", type: "relation", databaseId: "self", inverseName: "Next" });
  const key = db.get(id).database.properties.find((p) => p.name === "Next")!.id;
  const second = db.change(id, "row-add", { id: "two", props: { prev: ["one"] } });
  assert.deepEqual(second.database!.rows[0].props[key], ["two"]);
  db.change(id, "row-edit", { props: { [key]: [] } }, "one");
  assert.deepEqual(db.get(id).database.rows[1].props.prev, []);
  db.change(id, "row-edit", { props: { prev: ["one"] } }, "two");
  db.change(id, "row-rm", {}, "two");
  assert.deepEqual(db.get(id).database.rows[0].props[key], []);
});

test("a native database file keeps row pages, embeds and inverse relations through folder take and bring", async (t) => {
  const { e, dir } = await setup(t);
  const vault = join(dir, "Notes");
  mkdirSync(vault);
  const f = e.folders.open(vault, { name: "Notes" });
  const local = e.folders.create(fsId(f.id), { kind: "database", title: "Local", template: "study" });
  const raw = readFileSync(join(vault, "Local.etude"), "utf8");
  assert.deepEqual(nativeFromText(raw).database, local.database);
  assert.equal(nativeToText(nativeFromText(raw)), raw);
  const { a, b } = related(e);
  const page = e.notes.create({ title: "Guide" });
  e.notes.portal(page.id, b);
  e.databases.change(b, "row-edit", { props: { notes: b }, doc: markdownToDoc("Revise the outline") }, "t");
  const moved = (await takeIntoFolder(e, b, "Notes")).moved[0].file;
  assert.equal(e.databases.get(moved).database.rows[0].props.notes, b);
  const file = e.folders.rename(moved, "Renamed").id;
  assert.equal(e.databases.get(a).database.properties.find((p) => p.id === "tasks")!.databaseId, file);
  e.databases.change(file, "row-edit", { props: { project: [] } }, "t");
  assert.deepEqual(e.databases.get(a).database.rows[0].props.tasks, []);
  e.databases.change(file, "row-edit", { props: { project: ["p"] } }, "t");
  assert.equal(e.folders.get(file).kind, "database");
  assert.equal(e.notes.get(page.id).doc.content!.at(-1)!.attrs!.id, file);
  assert.equal(e.databases.query(a).values.p.hours, 3);
  const saved = e.databases.change(file, "row-edit", { props: { estimate: 6 } }, "t");
  assert.match(saved.text, /Revise the outline/);
  assert.equal(e.databases.query(a).values.p.hours, 6);
  const { id } = (await bringIntoNotebook(e, [file], null)).moved[0];
  assert.equal(e.notes.get(page.id).doc.content!.at(-1)!.attrs!.id, id);
  assert.deepEqual(e.databases.get(id).database, saved.database);
  e.databases.change(id, "row-rm", {}, "t");
  assert.deepEqual(e.databases.get(a).database.rows[0].props.tasks, []);
});

test("sync projects a database scene on another collection and shared-space state preserves it", async (t) => {
  const { e, dir } = await setup(t);
  const other = await Etude.open(join(dir, "other.db"), { home: join(dir, "other") });
  try {
    for (const device of [e, other]) {
      syncFor(device).setup({ folder: join(dir, "sync") });
      await syncFor(device).unlock({ password: "Notebook test password" });
    }
    const { a, b } = related(e);
    await syncFor(e).now({ waitMedia: true });
    await syncFor(other).now({ waitMedia: true });
    assert.deepEqual(other.notes.get(b).database, e.notes.get(b).database);
    assert.equal(other.databases.query(a).values.p.hours, 3);
    assert.ok(other.notes.search("Review").some((r) => r.id === b));
    const state = stateOf(e.db.get("SELECT * FROM notes WHERE id=?", b), b);
    other.notes.writeSynced("shared", state);
    assert.deepEqual(other.notes.get("shared").database, e.notes.get(b).database);
    assert.equal(other.notes.writeFromSync(b, { ...state, scene: { type: "database" } }), false);
    assert.deepEqual(other.notes.get(b).database, e.notes.get(b).database);
    other.databases.change(b, "row-rm", {}, "t");
    await syncFor(other).now({ waitMedia: true });
    await syncFor(e).now({ waitMedia: true });
    assert.deepEqual(e.databases.get(a).database.rows[0].props.tasks, []);
  } finally {
    other.close();
  }
});

test("HTTP supports full saves, granular CRUD, nested queries, CSV import and all three exports", async (t) => {
  const { e } = await setup(t);
  const app = createApp(e);
  const request = async (method: string, path: string, data?: unknown, status = 200) => {
    const res = await app.request("/api/notes" + path, {
      method, headers: { "content-type": "application/json" }, body: JSON.stringify(data),
    });
    const result = await res.json();
    assert.equal(res.status, status, method + " " + path + ": " + JSON.stringify(result));
    return result;
  };
  const made = await request("POST", "", { title: "Work", kind: "database", template: "tasks" });
  const root = "/" + made.id;
  const db = root + "/database/";
  const full = await request("PATCH", root, { database: { ...made.database, description: "In progress" }, base: made.updated });
  assert.equal((await request("GET", root)).database.description, "In progress");
  await request("PATCH", root, { database: made.database, base: made.updated }, 409);
  await request("POST", db + "properties", { id: "cost", type: "number", name: "Cost", base: full.updated });
  await request("PATCH", db + "properties/cost", { name: "Budget", format: "currency", currency: "CAD" });
  await request("POST", db + "templates", { id: "example", name: "Example", props: { cost: 50 } });
  await request("PATCH", db + "templates/example", { name: "Plan" });
  await request("POST", db + "views", { id: "planned", layout: "list", name: "Planned" });
  await request("PATCH", db + "views/planned", { layout: "table", calculations: { cost: "sum" } });
  await request("POST", db + "rows", { id: "draft", templateId: "example", props: { title: "Draft" } });
  const edited = await request("PATCH", db + "rows/draft", { props: { priority: "high" } });
  assert.equal(edited.database.rows[0].props.cost, 50);
  await request("POST", db + "rows", { id: "discard", base: made.updated }, 409);
  const original = structuredClone(edited.database);
  original.rows[0].created = "2000-01-01T00:00:00.000Z";
  await request("PATCH", root, { database: original }, 400);
  const changed = structuredClone(edited.database);
  changed.rows[0].props.cost = 55;
  const saved = await request("PATCH", root, { database: changed });
  assert.ok(saved.database.rows[0].updated > edited.database.rows[0].updated);
  await request("POST", db + "import-csv", { csv: 'Title,Budget\r\n"Design, revised",20\r\n' });
  const result = await request("GET", db + "query?view=planned");
  assert.equal(result.calculations.cost, 75);
  const filter = { op: "and", rules: [{ op: "or", rules: [{ propertyId: "cost", operator: ">", value: 40 }] }] };
  assert.equal((await request("POST", db + "query", { filter })).rows[0].id, "draft");
  const q = await request("GET", db + "query?filter=" + encodeURIComponent(JSON.stringify(filter)));
  assert.equal(q.rows.length, 1);
  await request("GET", db + "query?filter=bad", undefined, 400);
  const exp = "/api/notes" + root + "/export";
  const csv = await app.request(exp);
  assert.match(csv.headers.get("content-type")!, /text\/csv/);
  assert.match(await csv.text(), /"Design, revised"/);
  assert.match(await (await app.request(exp + "?format=md")).text(), /Draft/);
  assert.deepEqual(await (await app.request(exp + "?format=json")).json(), e.notes.get(made.id).database);
  for (const [part, key] of [["views", "planned"], ["templates", "example"], ["rows", "draft"], ["properties", "cost"]]) {
    const removed = await request("DELETE", db + part + "/" + key);
    assert.ok(!removed.database[part].some((item: { id: string }) => item.id === key));
  }
});

test("local folder HTTP create, update, query and native or CSV export use the same document", async (t) => {
  const { e, dir } = await setup(t);
  const vault = join(dir, "Vault");
  mkdirSync(vault);
  const parentId = fsId(e.folders.open(vault).id);
  const app = createApp(e);
  const send = async (path: string, data: object, method = "POST") => {
    const res = await app.request("/api/notes" + path, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(data) });
    const note = await res.json();
    assert.equal(res.status, 200, JSON.stringify(note));
    return note;
  };
  const created = await send("", { title: "Works", parentId, kind: "database", database: emptyDatabase() });
  const root = "/" + encodeURIComponent(created.id);
  const collection = e.notes.create({ title: "Projects", kind: "database" });
  e.notes.create({ title: "Ordinary" });
  const picker = await (await app.request("/api/notes?kind=database")).json();
  assert.deepEqual(picker.map((n: { id: string }) => n.id), [collection.id, created.id]);
  const db = addRow(created.database, { props: { title: "First" } });
  await send(root, { database: db, base: created.updated }, "PATCH");
  await send(root + "/database/rows", { props: { title: "Second" } });
  assert.equal((await send(root + "/database/query", {})).rows.length, 2);
  let current = e.databases.get(created.id);
  for (let i = 0; i < 10; i++) {
    const prior = current;
    e.databases.change(created.id, "row-edit", { title: "Draft " + i }, db.rows[0].id);
    current = e.databases.get(created.id);
    assert.ok(current.updated > prior.updated);
    assert.throws(() => e.folders.writePage(created.id, { database: prior.database }, { base: prior.updated }), /changed/);
  }
  const stamp = await (await app.request("/api/notes" + root + "/stamp")).json();
  assert.equal(stamp.updated, e.folders.get(created.id).updated);
  const exp = "/api/notes" + root + "/export";
  assert.match(await (await app.request(exp)).text(), /Second/);
  const native = await (await app.request(exp + "?format=native")).text();
  assert.deepEqual(nativeFromText(native).database, e.folders.get(created.id).database);
});

test("CLI database commands share storage, support dry run and use explicit Agent Guard classifications", async (t) => {
  const { e, dir } = await setup(t);
  const command = async (...args: string[]) => {
    const out: string[] = [];
    const code = await run(["--json", "note", "db", ...args], {
      stdout: (s) => out.push(s), stderr: (s) => out.push(s), stdin: () => "", isTTY: false,
      env: { ...process.env, ETUDE_HOME: dir },
    }, { etude: e });
    assert.equal(code, 0, out.join(""));
    return JSON.parse(out.join(""));
  };
  const db = (await command("create", "Work", "--template", "tasks")).id;
  await command("row-add", db, "--title", "Preview", "--dry-run");
  assert.equal((await command("show", db)).rows.length, 0);
  await command("prop-add", db, "--name", "Score", "--type", "number", "--data", '{"id":"score"}');
  await command("prop-edit", db, "score", "--name", "Points");
  await command("view-add", db, "--name", "Outline", "--layout", "list", "--data", '{"id":"outline"}');
  await command("view-edit", db, "outline", "--name", "Overview");
  await command("row-add", db, "--title", "Plan", "--props", '{"Points":3}', "--md", "See [[Design]]", "--data", '{"id":"p"}');
  assert.equal((await command("row-show", db, "p")).props.score, 3);
  await command("row-edit", db, "p", "--props", '{"score":5}');
  const query = await command("query", db, "--view", "outline", "--search", "Design", "--filter", '{"propertyId":"score","operator":">","value":4}');
  assert.equal(query.rows.length, 1);
  await command("import-csv", db, "--csv", "Title,Points\nPrepare,4");
  assert.equal((await command("show", db)).rows.length, 2);
  assert.equal((await command("schema", db)).views.at(-1).name, "Overview");
  await command("export", db, "--as", "md", "-o", join(dir, "output.md"));
  assert.match(readFileSync(join(dir, "output.md"), "utf8"), /Prepare/);
  await command("view-rm", db, "outline", "--yes");
  await command("row-rm", db, "p", "--yes");
  await command("prop-rm", db, "score", "--yes");
  const cmds = COMMANDS.filter((c) => c.name.startsWith("note db "));
  assert.deepEqual(new Set(cmds.map((c) => c.name.slice(8))), new Set([...DATABASE_READS, ...DATABASE_WRITES]));
  for (const argv of [
    ["export", db, "-o", "output.csv"],
    ["import-csv", db, "--csv-file", "input.csv"],
    ["import-json", db, "--json-file", "input.json"],
  ]) {
    const inv = parseInvocation(["note", "db", ...argv])!;
    assert.ok(mcpRefusal(inv.cmd, inv.values, inv.named));
    assert.ok(agentRefusal({ ...inv, attachmentDir: join(dir, "attachments") }));
  }
});

test("MCP notes_create and notes_database execute queries and writes with read-only and confirmation rules", async (t) => {
  const { dir, file } = await setup(t);
  const db = (action: string, data: object = {}, id?: string, confirm?: boolean) =>
    ({ name: "notes_database", arguments: { action, database: "Work", data, id, confirm } });
  const call = (readonly: boolean, ...params: object[]) => {
    const args = [join(import.meta.dirname, "..", "src", "cli", "main.ts"), "--db", file, "mcp"];
    if (readonly) args.push("--read-only");
    const proc = spawnSync(process.execPath, args, {
      env: { ...process.env, ETUDE_HOME: join(dir, "home"), ETUDE_MCP_PROFILE: "" }, encoding: "utf8", timeout: 30_000,
      input: params.map((p, id) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: p })).join("\n") + "\n",
    });
    assert.equal(proc.status, 0, proc.stderr);
    return proc.stdout.trim().split("\n").map((line) => JSON.parse(line).result);
  };
  const [created, added, imported, refused] = call(false,
    { name: "notes_create", arguments: { title: "Work", kind: "database", template: "tasks" } },
    db("row-add", { id: "plan", props: { title: "Plan", estimate: 5 } }),
    db("import-csv", { csv: "Title,Estimate\nDesign,4" }),
    db("row-rm", {}, "plan"));
  for (const r of [created, added, imported]) assert.ok(!r.isError, r.content[0].text);
  assert.ok(refused.isError);
  const [query, denied, csv] = call(true, db("query", { search: "Plan" }), db("row-add"), db("export", { format: "csv" }));
  assert.equal(JSON.parse(query.content[0].text).rows[0].props.estimate, 5);
  assert.ok(denied.isError);
  assert.match(csv.content[0].text, /Design/);
  const [removed] = call(false, db("row-rm", {}, "plan", true));
  assert.equal(JSON.parse(removed.content[0].text).database.rows.length, 1);
});

test("local two-way relations and embedded views follow a directory move while literal text is untouched", async (t) => {
  const { e, dir } = await setup(t);
  const vault = join(dir, "Workspace");
  mkdirSync(vault);
  const root = fsId(e.folders.open(vault).id);
  const folder = e.folders.create(root, { title: "Open", kind: "folder" });
  const a = e.folders.create(folder.id, { title: "Projects", kind: "database" });
  const b = e.folders.create(root, { title: "Tasks", kind: "database", template: "tasks" });
  e.databases.change(a.id, "row-add", { id: "p", title: "Release" });
  e.databases.change(b.id, "prop-add", { id: "project", name: "Project", type: "relation", databaseId: a.id, inverseId: "tasks" });
  e.databases.change(b.id, "row-add", { id: "t", props: { title: "Review", project: ["p"], notes: a.id } });
  const page = e.folders.create(root, { title: "Guide", doc: { type: "doc", content: [{ type: "databaseEmbed", attrs: { id: a.id } }] } });
  const next = e.folders.rename(folder.id, "Moved").id + "/Projects.etude";
  const saved = e.databases.get(b.id).database;
  assert.equal(saved.properties.find((p) => p.id === "project")!.databaseId, next);
  assert.equal(saved.rows[0].props.notes, a.id);
  assert.equal(e.folders.get(page.id).doc.content![0].attrs!.id, next);
  e.databases.change(next, "row-rm", {}, "p");
  assert.deepEqual(e.databases.get(b.id).database.rows[0].props.project, []);
});

test("field registers preserve inverse edges when another device edits an unrelated field offline", async (t) => {
  const { e, dir } = await setup(t);
  const other = await Etude.open(join(dir, "other.db"), { home: join(dir, "other") });
  try {
    const { a, b } = related(e);
    e.databases.change(b, "row-edit", { props: { project: [] } }, "t");
    const sync = async () => {
      for (const device of [e, other, e, other]) await syncFor(device).now({ waitMedia: true });
    };
    for (const device of [e, other]) {
      syncFor(device).setup({ folder: join(dir, "shared") });
      await syncFor(device).unlock({ password: "Notebook test password" });
    }
    await sync();
    for (const linked of [true, false]) {
      e.databases.change(b, "row-edit", { props: { project: linked ? ["p"] : [] } }, "t");
      // The second device is still offline and has the previous link state.
      await syncFor(e).now({ waitMedia: true });
      const title = linked ? "Planned" : "Reviewed";
      other.databases.change(a, "row-edit", { title }, "p");
      await sync();
      for (const device of [e, other]) {
        const project = device.databases.get(a).database.rows[0];
        assert.deepEqual(project.props.tasks, linked ? ["t"] : []);
        assert.deepEqual(device.databases.get(b).database.rows[0].props.project, linked ? ["p"] : []);
        assert.deepEqual(project.props.title, title);
      }
    }
  } finally {
    other.close();
  }
});

test("dry runs reject invalid documents, views and inverse targets, and stale links remain removable", async (t) => {
  const { e } = await setup(t);
  const { a, b } = related(e);
  const before = e.databases.get(b);
  const dry = (patch: Record<string, unknown>) => e.databases.change(b, "row-edit", patch, "t", true);
  assert.throws(() => dry({ doc: { type: "doc", content: [{ type: "7invalid" }] } }), /document/);
  assert.throws(() => dry({ props: { project: ["missing"] } }), /related row/);
  assert.throws(() => e.databases.change(b, "edit", { activeViewId: "bad" }, "", true), /unknown active view/);
  assert.deepEqual(e.databases.get(b), before);
  e.notes.delete(a);
  const changed = e.databases.change(b, "row-edit", { props: { project: [] } }, "t");
  assert.deepEqual(changed.database!.rows[0].props.project, []);
  e.databases.change(b, "prop-rm", {}, "project");
});

test("Agenda includes active dated rows in local databases and follows edits, moves and closed folders", async (t) => {
  const { e, dir } = await setup(t);
  const vault = join(dir, "Studio");
  mkdirSync(vault);
  const folder = e.folders.open(vault);
  const agenda = () => e.agenda({ now: new Date("2029-12-01") }).items;
  assert.deepEqual(agenda(), []);
  const db = e.notes.create({ kind: "database", title: "Projects" });
  e.databases.change(db.id, "row-add", { id: "publish", title: "Publish", props: { date: { start: "2030-02-01" } } });
  const local = (await takeIntoFolder(e, db.id, "Studio")).moved[0].file;
  const task = { kind: "task", date: "2030-02-01", title: "Publish", noteId: local, board: "Projects", column: "Date", cardId: "publish", propertyId: "date" };
  assert.deepEqual(agenda(), [task]);
  e.databases.change(local, "row-edit", { props: { date: { start: "2030-02-02" } } }, "publish");
  assert.deepEqual(agenda(), [{ ...task, date: "2030-02-02" }]);
  const next = e.folders.rename(local, "Schedule");
  assert.deepEqual(agenda(), [{ ...task, date: "2030-02-02", noteId: next.id }]);
  e.folders.close(folder.id);
  assert.deepEqual(agenda(), []);
});

test("structural actions (button-run, verify-row, subitems, dependencies, prop-restore, automations, import-json) work across Engine, HTTP, CLI and MCP", async (t) => {
  const { e, dir, file } = await setup(t);
  const app = createApp(e);
  const req = async (method: string, path: string, data?: unknown, status = 200) => {
    const res = await app.request("/api/notes" + path, {
      method,
      headers: { "content-type": "application/json" },
      ...(data !== undefined ? { body: JSON.stringify(data) } : {}),
    });
    const json = await res.json();
    assert.equal(res.status, status, `${method} ${path}: ${JSON.stringify(json)}`);
    return json;
  };

  // Create target log database for atomic external button add_row writes.
  const logDb = e.notes.create({ title: "Audit Log", kind: "database" });
  const main = e.notes.create({ title: "Sprint", kind: "database", template: "tasks" });

  // Edit database metadata with people & pageLayout.
  const editedMeta = e.databases.change(main.id, "edit", {
    people: [{ id: "u1", name: "Ada" }],
    pageLayout: { pinned: ["status"], fullWidth: true },
  });
  assert.equal(editedMeta.database!.people?.[0].name, "Ada");
  assert.equal(editedMeta.database!.pageLayout?.fullWidth, true);

  // Enable/disable subitems & dependencies.
  const withSub = e.databases.change(main.id, "subitems-enable", { parent: "Parent item", child: "Sub-item" });
  assert.equal(withSub.database!.subitems?.enabled, true);
  assert.equal(e.databases.change(main.id, "subitems-disable").database!.subitems?.enabled, false);
  assert.equal(e.databases.change(main.id, "subitems-enable").database!.subitems?.enabled, true);

  const withDep = e.databases.change(main.id, "dependencies-enable", { shiftMode: "shift_maintain_gap", avoidWeekends: true });
  assert.equal(withDep.database!.dependencies?.enabled, true);
  assert.equal(withDep.database!.dependencies?.shiftMode, "shift_maintain_gap");
  assert.equal(e.databases.change(main.id, "dependencies-disable").database!.dependencies?.enabled, false);

  // Soft-delete property -> prop-restore -> delete again -> prop-purge.
  e.databases.change(main.id, "prop-add", { id: "temp", name: "Temp", type: "text" });
  const afterRm = e.databases.change(main.id, "prop-rm", {}, "temp");
  assert.ok(!afterRm.database!.properties.some((p) => p.id === "temp"));
  assert.ok(afterRm.database!.deletedProperties?.some((dp) => dp.property.id === "temp"));
  const restored = e.databases.change(main.id, "prop-restore", {}, "temp");
  assert.ok(restored.database!.properties.some((p) => p.id === "temp"));
  assert.equal(restored.database!.deletedProperties, undefined);
  e.databases.change(main.id, "prop-rm", {}, "temp");
  const purged = e.databases.change(main.id, "prop-purge", {}, "temp");
  assert.equal(purged.database!.deletedProperties, undefined);

  // Verification property + verify-row.
  e.databases.change(main.id, "prop-add", { id: "ver", name: "Verification", type: "verification", verificationDefaultDays: 30 });
  e.databases.change(main.id, "row-add", { id: "r1", props: { title: "Release spec", priority: "high", estimate: 5 } });
  const verified = e.databases.change(main.id, "verify-row", { propId: "ver", state: "verified", days: 60, verifiedBy: "u1" }, "r1");
  assert.equal((verified.database!.rows[0].props.ver as { state: string }).state, "verified");

  // Automation: when done becomes true, set notes = "Automated"; plus another automation that would chain on notes (must NOT chain!).
  e.databases.change(main.id, "automation-add", {
    id: "a1", name: "Stamp notes", enabled: true,
    triggers: [{ type: "property_edited", propertyId: "done", operator: "is_checked" }],
    actions: [{ type: "edit_row", props: { notes: "Automated" } }],
  });
  e.databases.change(main.id, "automation-add", {
    id: "a2", name: "No chain", enabled: true,
    triggers: [{ type: "property_edited", propertyId: "notes", operator: "is", value: "Automated" }],
    actions: [{ type: "edit_row", props: { estimate: 999 } }],
  });

  // Button property with confirm + edit_row + external add_row to Audit Log.
  e.databases.change(main.id, "prop-add", {
    id: "ship", name: "Ship", type: "button", buttonLabel: "Ship item",
    actions: [
      { type: "confirm", title: "Ship this item?" },
      { type: "edit_row", props: { done: true, status: "done" } },
      { type: "add_row", databaseId: logDb.id, props: { Title: "Shipped r1" } },
      { type: "notify", message: "Shipped!" },
    ],
  });

  // Unconfirmed button-run pauses cleanly without mutating either DB.
  const pause = e.databases.change(main.id, "button-run", { propId: "ship", confirmed: false }, "r1");
  assert.equal(pause.result.needsConfirmation?.title, "Ship this item?");
  assert.equal(e.databases.get(main.id).database.rows[0].props.done, false);
  assert.equal(e.databases.get(logDb.id).database.rows.length, 0);

  // Confirmed button-run over HTTP commits local + external write atomically AND triggers automation a1 (not chained a2).
  const ran = await req("POST", `/${main.id}/database/buttons/ship/run`, { rowId: "r1", confirmed: true, actor: "u1" });
  assert.deepEqual(ran.result.notifications, ["Shipped!"]);
  const mainAfter = e.databases.get(main.id).database;
  assert.equal(mainAfter.rows[0].props.done, true);
  assert.equal(mainAfter.rows[0].props.notes, "Automated");
  assert.equal(mainAfter.rows[0].props.estimate, 5, "automations must never chain into another automation");
  assert.equal(e.databases.get(logDb.id).database.rows.length, 1);
  assert.equal(e.databases.get(logDb.id).database.rows[0].props.title, "Shipped r1");

  // Current-view CSV export via GET /api/notes/:id/database/export?view=table.
  e.databases.change(main.id, "row-add", { id: "r2", props: { title: "Backlog item", priority: "low", estimate: 2 } });
  e.databases.change(main.id, "view-edit", {
    filter: { propertyId: "priority", operator: "is", value: "high" },
    hidden: ["status", "due", "progress", "done", "notes", "ver", "ship", mainAfter.subitems!.parentPropertyId, mainAfter.subitems!.childPropertyId, mainAfter.dependencies!.blockingPropertyId, mainAfter.dependencies!.blockedByPropertyId],
    propertyOrder: ["title", "estimate"],
  }, "table");
  const viewRes = await app.request(`/api/notes/${main.id}/database/export?format=csv&view=table`);
  assert.equal(viewRes.status, 200);
  const viewCsv = await viewRes.text();
  assert.match(viewCsv, /Release spec/);
  assert.doesNotMatch(viewCsv, /Backlog item/);

  // HTTP import-json & POST /api/notes with JSON database string.
  const exportedJson = await (await app.request(`/api/notes/${main.id}/database/export?format=json`)).text();
  const createdFromJson = await req("POST", "", { title: "Cloned via POST", kind: "database", database: exportedJson });
  assert.equal(createdFromJson.database.rows.length, 2);
  const freshTarget = await req("POST", "", { title: "Import Target", kind: "database" });
  const importedHttp = await req("POST", `/${freshTarget.id}/database/import-json`, { database: exportedJson, mode: "replace" });
  assert.equal(importedHttp.database.rows.length, 2);
  assert.equal(importedHttp.database.subitems?.enabled, true);

  // MCP parity: create with --data, import-json, button-run, verify-row, subitems-enable, dependencies-enable, restore-prop, automation-add/edit/rm!
  const mcpCall = (...params: object[]) => {
    const args = [join(import.meta.dirname, "..", "src", "cli", "main.ts"), "--db", file, "mcp"];
    const proc = spawnSync(process.execPath, args, {
      env: { ...process.env, ETUDE_HOME: join(dir, "home"), ETUDE_MCP_PROFILE: "" }, encoding: "utf8", timeout: 30_000,
      input: params.map((p, i) => JSON.stringify({ jsonrpc: "2.0", id: i, method: "tools/call", params: p })).join("\n") + "\n",
    });
    assert.equal(proc.status, 0, proc.stderr);
    return proc.stdout.trim().split("\n").map((line) => JSON.parse(line).result);
  };
  const mdb = (database: string, action: string, data: object = {}, id?: string, confirm?: boolean) =>
    ({ name: "notes_database", arguments: { database, action, data, id, confirm } });
  const mcpReplies = mcpCall(
    mdb("FromJSON", "create", { database: JSON.parse(exportedJson) }),
    mdb("FromJSON", "subitems-enable", {}),
    mdb("FromJSON", "dependencies-enable", { shiftMode: "no_shift" }),
    mdb("FromJSON", "verify-row", { propId: "ver", state: "unverified" }, "r1"),
    mdb("FromJSON", "button-run", { propId: "ship", confirmed: true }, "r2"),
    mdb("FromJSON", "prop-add", { id: "ephem", name: "Ephemeral", type: "text" }),
    mdb("FromJSON", "prop-rm", {}, "ephem", true),
    mdb("FromJSON", "restore-prop", {}, "ephem"),
    mdb("FromJSON", "automation-add", { id: "ma1", name: "MCP Auto", triggers: [{ type: "page_added" }], actions: [{ type: "notify", message: "Hi" }] }),
    mdb("FromJSON", "automation-edit", { enabled: false }, "ma1"),
    mdb("FromJSON", "automation-rm", {}, "ma1", true),
    mdb("FromJSON", "import-json", { database: JSON.parse(exportedJson), mode: "replace" }),
  );
  for (const [idx, r] of mcpReplies.entries()) {
    assert.ok(!r.isError, `MCP step ${idx} failed: ${r.content[0].text}`);
  }
  assert.equal(JSON.parse(mcpReplies[0].content[0].text).database.rows.length, 2);
  assert.equal(JSON.parse(mcpReplies[4].content[0].text).note.database.rows[1].props.done, true);
  assert.ok(JSON.parse(mcpReplies[7].content[0].text).database.properties.some((p: { id: string }) => p.id === "ephem"));
});
