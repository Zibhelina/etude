import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { run } from "../src/cli/run.ts";
import { activityFor } from "../src/core/activity.ts";
import { agentFor } from "../src/core/agent.ts";
import { claudeBackgroundTasks, claudeProjectDirName, resetClaudeTaskCache } from "../src/core/claude-tasks.ts";
import { Etude } from "../src/core/engine.ts";
import { fsId } from "../src/core/folders.ts";
import { docFromText, sceneFromExcalidraw } from "../src/core/notes.ts";
import { drain, install, localEvent, receive } from "../src/core/sync/log.ts";
import { project, projectChanges, projectionPending } from "../src/core/sync/project.ts";
import { createApp } from "../src/server/app.ts";

async function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-core-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return e;
}

function cli(e: Etude, args: string[], input = "") {
  let out = "", err = "";
  return run(args, { env: {}, stdout: s => out += s, stderr: s => err += s, stdin: () => input, isTTY: false }, { etude: e })
    .then(code => ({ code, out, err }));
}

function media(e: Etude) {
  const dir = join(e.mediaDir, "files");
  return existsSync(dir) ? readdirSync(dir).sort().map(name => [name, readFileSync(join(dir, name))]) : [];
}

test("occlusion previews and caught duplicate conflicts cannot commit an item, deck, media or Sync change", async t => {
  const e = await collection(t);
  install(e.db);
  const image = join(e.home, "sample.png");
  writeFileSync(image, "original");
  const args = ["occlusion", "add", image, "--id", "sample", "--deck", "Study", "--box", "0,0,0.5,0.5=A"];
  assert.equal((await cli(e, args)).code, 0);
  assert.equal(JSON.parse((await cli(e, args)).out).result, "unchanged");
  e.db.run("UPDATE items SET notes='keep me' WHERE id='sample'");
  drain(e.db);
  const snapshot = () => [media(e), ...["items", "cards", "decks", "sync_outbox"].map(table => e.db.all(`SELECT * FROM ${table}`))];
  const before = snapshot();
  writeFileSync(image, "replacement");
  for (const nested of [false, true]) for (const upsert of [false, true]) {
    const preview = () => cli(e, [...args, "--dry-run", ...(upsert ? ["--upsert"] : [])]);
    // The command runs synchronously before run() awaits its result.
    const result = await (nested ? e.db.tx(preview) : preview());
    assert.equal(result.code, upsert ? 0 : 5, result.err);
    if (upsert) assert.equal(JSON.parse(result.out).result, "updated");
    assert.deepEqual(snapshot(), before);
  }
  for (const deck of ["Study", "Unused"]) {
    const conflict = await e.db.tx(() => cli(e, args.map(arg => arg === "Study" ? deck : arg)));
    assert.equal(conflict.code, 5);
    assert.deepEqual(snapshot(), before);
  }
  const fresh = await e.db.tx(() => cli(e, [...args.map(arg => arg === "sample" ? "fresh" : arg), "--dry-run"]));
  assert.equal(JSON.parse(fresh.out).result, "created");
  assert.deepEqual(snapshot(), before);
});

function protectedNotes(e: Etude) {
  return [
    e.notes.create({ kind: "canvas", scene: { elements: [{ id: "a", type: "text", text: "Sketch" }] } }),
    e.notes.create({ kind: "kanban", template: ["Pending"] }),
    e.notes.create({ kind: "database", template: "tasks" }),
    e.notes.create({ kind: "file", content: "Contents" }),
    e.notes.create({ kind: "web", content: "<p>Example</p>" }),
    e.notes.create({ kind: "pdf", file: "files/" + "a".repeat(64) + ".pdf" }),
  ];
}

for (const mode of ["full", "changes"] as const) {
  function projectMode(e: Etude) {
    if (mode === "full") e.db.run("DELETE FROM sync_meta WHERE key='projection'");
    assert.equal(projectChanges(e), mode);
  }

  test(`Sync ${mode} rejects missing, null and incompatible kinds on established notes`, async t => {
    const e = await collection(t);
    install(e.db);
    const ids = protectedNotes(e).map(n => n.id).sort();
    drain(e.db);
    project(e);
    const rows = () => e.db.all("SELECT * FROM notes ORDER BY id");
    const before = rows();
    for (const kind of [{ __etude_sync_deleted__: true }, null, "page", "folder"]) {
      for (const id of ids) localEvent(e.db, "notes", id, { "/kind": kind, "/title": "Invalid" });
      projectMode(e);
      assert.deepEqual(rows(), before);
      assert.deepEqual(e.db.all("SELECT key FROM sync_dirty WHERE tbl='notes' ORDER BY key").map(r => r.key), ids);
      const rejected = JSON.parse(e.db.get("SELECT value FROM sync_meta WHERE key='rejected_notes'")!.value);
      assert.deepEqual(Object.keys(rejected).sort(), ids);
    }
  });

  test(`Sync ${mode} keeps an offline document visible on both sides of a folder conversion`, async t => {
    const a = await collection(t), b = await collection(t);
    for (const e of [a, b]) install(e.db);
    const send = (from: Etude, to: Etude) => {
      for (const r of from.db.all("SELECT id,body FROM sync_events")) receive(to.db, r.id, JSON.parse(r.body));
    };
    const { id } = a.notes.create({ title: "Draft" });
    drain(a.db);
    send(a, b);
    for (const e of [a, b]) project(e);
    a.notes.update(id, { kind: "folder" });
    b.notes.update(id, { doc: docFromText("Draft B") });
    for (const e of [a, b]) drain(e.db);
    send(a, b);
    send(b, a);
    for (const e of [a, b]) {
      projectMode(e);
      const n = e.notes.get(id);
      assert.equal(n.kind, "page");
      assert.equal(n.text, "Draft B");
      project(e);
      assert.deepEqual(e.notes.get(id), n);
      assert.equal(projectionPending(e), null);
    }
  });
}

test("title-only legacy notes replay unchanged until an explicit invalid body arrives", async t => {
  const e = await collection(t);
  install(e.db);
  localEvent(e.db, "notes", "legacy", { "/title": "Legacy" });
  project(e);
  const initial = e.notes.get("legacy");
  for (let pass = 0; pass < 3; pass++) {
    project(e);
    assert.equal(projectionPending(e), null);
    assert.equal(e.db.get("SELECT 1 FROM sync_meta WHERE key='rejected_notes'"), undefined);
    assert.deepEqual(e.notes.get("legacy"), initial);
  }
  for (const doc of [{ __etude_sync_deleted__: true }, null, "null", "{"]) {
    localEvent(e.db, "notes", "legacy", { "/doc": doc });
    project(e);
    assert.equal(projectionPending(e), "changes");
    assert.deepEqual(e.notes.get("legacy"), initial);
  }
});

test("note edit previews validate collection and disk conversions without writes", async t => {
  const e = await collection(t);
  const folder = e.folders.open(e.home);
  const local = e.folders.create(fsId(folder.id), { title: "Local", kind: "page" });
  const page = e.notes.create({ doc: docFromText("Draft") });
  for (const n of [...protectedNotes(e), page, local]) {
    const args = ["note", "edit", n.id, "--kind", n.kind === "page" ? "folder" : "page"];
    for (const flags of [["--dry-run"], []]) {
      const r = await cli(e, [...args, ...flags]);
      assert.equal(r.code, 4, n.kind + r.err);
    }
  }
  const blank = e.notes.create({});
  const preview = await cli(e, ["note", "edit", blank.id, "--kind", "folder", "--dry-run"]);
  assert.equal(JSON.parse(preview.out).kind, "folder");
  assert.deepEqual(e.notes.get(blank.id), blank);
  assert.deepEqual(e.folders.get(local.id), local);
});

const drawing = {
  elements: [{ id: "a", type: "image", fileId: "pic" }],
  files: { pic: { dataURL: "data:image/png;base64,AQID" }, other: { dataURL: "data:image/png;base64,BAUG" } },
};
const invalid = { ...drawing, elements: [...drawing.elements, { id: "b", type: "image", fileId: "missing" }] };

test("Excalidraw validates every reference before invoking the media writer", () => {
  let calls = 0;
  assert.throws(() => sceneFromExcalidraw(invalid, () => {
    calls++;
    return { file: "files/" + "a".repeat(64) + ".png" };
  }), /missing file/);
  assert.equal(calls, 0);
});

test("HTTP drawing import rejects invalid scenes and failed persistence without orphaning pictures", async t => {
  const e = await collection(t);
  const app = createApp(e);
  const post = (scene: unknown, parentId?: string) => app.request("/api/notes/import-excalidraw", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data: JSON.stringify(scene), parentId }),
  });
  assert.equal((await post(invalid)).status, 400);
  assert.deepEqual(media(e), []);
  e.storeMedia("existing.png", Buffer.from([1, 2, 3]));
  const before = media(e);
  assert.equal((await post(drawing, "missing")).status, 404);
  assert.deepEqual(media(e), before);
  assert.equal((await post(drawing)).status, 200);
  assert.equal(media(e).length, 2);
});

for (const verb of ["new", "edit"]) test(`CLI note ${verb} validates inline images before writing and removes only new files on failure`, async t => {
  const e = await collection(t);
  const canvas = e.notes.create({ kind: "canvas" });
  const args = ["note", verb, verb === "edit" ? canvas.id : "Canvas", "--scene", "-"];
  for (const flags of [["--dry-run"], []]) {
    assert.equal((await cli(e, [...args, ...flags], JSON.stringify(invalid))).code, 4);
    assert.deepEqual(media(e), []);
  }
  assert.equal((await cli(e, [...args, "--dry-run"], JSON.stringify(drawing))).code, 0);
  assert.deepEqual(media(e), []);
  e.storeMedia("existing.png", Buffer.from([1, 2, 3]));
  const before = media(e);
  assert.equal((await cli(e, [...args, "--icon", "invalid icon"], JSON.stringify(drawing))).code, 4);
  assert.deepEqual(media(e), before);
  assert.deepEqual(e.notes.get(canvas.id), canvas);
  assert.equal((await cli(e, args, JSON.stringify(drawing))).code, 0);
  assert.equal(media(e).length, 2);
});

test("CLI drawing file imports and local edits share validation, including failed renames", async t => {
  const e = await collection(t);
  const file = join(e.home, "sample.excalidraw");
  writeFileSync(file, JSON.stringify(invalid));
  const parent = fsId(e.folders.open(e.home).id);
  const canvas = e.folders.create(parent, { title: "Local", kind: "canvas" });
  const page = e.folders.create(parent, { title: "Taken", kind: "page" });
  const args = ["note", "edit", canvas.id, "--scene", "-"];
  for (const flags of [["--dry-run"], []]) {
    assert.equal((await cli(e, ["note", "import", file, ...flags])).code, 4);
    assert.equal((await cli(e, [...args, "--title", "Taken", ...flags], JSON.stringify(drawing))).code, 5);
    assert.equal((await cli(e, ["note", "edit", page.id, "--scene", "-", ...flags], JSON.stringify(drawing))).code, 4);
    assert.deepEqual(e.folders.get(canvas.id), canvas);
    assert.deepEqual(media(e), []);
  }
  assert.equal((await cli(e, [...args, "--dry-run"], JSON.stringify(drawing))).code, 0);
  assert.deepEqual(e.folders.get(canvas.id), canvas);
  assert.deepEqual(media(e), []);
  const rename = e.folders.rename.bind(e.folders);
  t.mock.method(e.folders, "rename", (id: string, title: unknown, opts?: { dryRun?: boolean }) => {
    if (!opts?.dryRun) throw new Error("disk rename failed");
    return rename(id, title, opts);
  });
  const result = await cli(e, [...args, "--title", "New"], JSON.stringify(drawing));
  assert.notEqual(result.code, 0);
  const scene = e.folders.get(canvas.id).scene!;
  assert.ok(e.readMediaFile(scene.files.pic.media));
});

test("database picker filters summaries in SQL, including databases below ordinary pages", async t => {
  const e = await collection(t);
  const parentId = e.notes.create({}).id;
  const live = e.notes.create({ kind: "database", parentId });
  const archived = e.notes.create({ kind: "database" });
  e.notes.setArchived(archived.id, true);
  e.db.sql.exec(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n<1000)
    INSERT INTO notes(id,kind,created,updated) SELECT 'extra-'||n,'canvas','2026','2026' FROM seq`);
  const app = createApp(e);
  const queries = t.mock.method(e.db, "all");
  for (const [flag, expected] of [["0", live], ["1", archived]] as const) {
    const res = await app.request("/api/notes?kind=database&archived=" + flag);
    assert.deepEqual((await res.json()).map((n: { id: string }) => n.id), [expected.id]);
    const query = queries.mock.calls.find(c => c.arguments[0].includes("AS children"));
    assert.ok(query);
    assert.equal(query.result?.length, 1);
    const plan = e.db.all("EXPLAIN QUERY PLAN " + query.arguments[0], ...query.arguments.slice(1));
    assert.ok(plan.some(r => /notes_activity.*archived=.*kind=/.test(r.detail)));
    queries.mock.resetCalls();
  }
});

for (const rollback of ["savepoint", "outer"]) for (const store of ["notes", "folders", "Ask", "Activity", "Folder Sync"]) {
  test(`${store} can initialize again after ${rollback} rollback`, async t => {
    const e = await collection(t);
    let folderPath = e.home;
    if (store === "Folder Sync") {
      install(e.db);
      e.db.run("INSERT INTO sync_meta VALUES('config',?)", JSON.stringify({ enabled: true }));
      folderPath = e.folders.open(e.home).path;
    }
    function use() {
      switch (store) {
        case "notes": return e.notes.create({ title: "Draft" });
        case "folders": return e.folders.open(e.home);
        case "Ask": return agentFor(e).createConversation();
        case "Activity": return activityFor(e).status();
        case "Folder Sync": return e.folderSync.mark(folderPath);
      }
    }
    if (rollback === "savepoint") e.db.tx(() => e.db.dryRunTx(use));
    else assert.throws(() => e.db.tx(() => { use(); throw new Error("abort"); }), /abort/);
    assert.ok(use());
    assert.equal(e.db.sql.isTransaction, false);
  });
}

test("a busy obsolete snapshot cannot fail a saved reply and is retried on the next reply", async t => {
  const e = await collection(t);
  const a = agentFor(e);
  const { id } = a.createConversation();
  const path = join(e.home, "obsolete.db");
  mkdirSync(path);
  const reply = { changed: false, text: "Done", model: "sample", ms: 1, items: [], llm: [] };
  const saved = a.store.saveReply(id, reply, path);
  assert.equal(saved.snapshot, null);
  assert.equal(a.conversation(id).messages[0].id, saved.id);
  rmSync(path, { recursive: true });
  writeFileSync(path, "obsolete");
  a.store.saveReply(id, reply, null);
  assert.equal(existsSync(path), false);
});

test("Claude transcript replaces cached tasks on a same-size in-place rewrite", async t => {
  const e = await collection(t);
  t.after(resetClaudeTaskCache);
  const dir = join(e.home, "projects", claudeProjectDirName(e.home));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "sample.jsonl");
  const def = { id: "cc", name: "Claude", command: "claude-agent-acp", args: [], cwd: e.home, env: { CLAUDE_CONFIG_DIR: e.home } };
  for (const [index, id] of ["first", "other"].entries()) {
    const records = [
      { type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", id, input: { command: "echo" } }] } },
      { type: "user", toolUseResult: { backgroundTaskId: id }, message: { content: [{ type: "tool_result", tool_use_id: id }] } },
    ];
    writeFileSync(path, records.map(r => JSON.stringify(r) + "\n").join(""));
    utimesSync(path, 1000, 1000 + index);
    assert.deepEqual(claudeBackgroundTasks(def, "sample").map(task => task.id), [id]);
  }
});
