// Run on both drivers: `node --test` uses node:sqlite, and ETUDE_SQL=wasm the WebAssembly build.
import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, openSync, closeSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { EtudeError } from "../src/core/errors.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { openSql } from "../src/core/sql.ts";
import * as D from "../src/core/database.ts";
import { queryDatabase } from "../src/core/database-query.ts";
import { runAutomations, executeSteps, verifyRow } from "../src/core/database-structure.ts";
import { evaluateFormula } from "../src/core/database-formula.ts";
import { expandRRule } from "../src/core/calendar-recurrence.ts";
import { localDayKey } from "../src/core/calendar-time.ts";
import { claudeBackgroundTasks, claudeProjectDirName, extendMark, markHolds, newMark, resetClaudeTaskCache } from "../src/core/claude-tasks.ts";
import { fsId } from "../src/core/folders.ts";

function scratch(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "etude-core-db-"));
  const opened: Etude[] = [];
  // Handles close before the folder goes, or Windows refuses to delete it.
  t.after(() => {
    for (const e of opened) e.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const open = async (name = "a") => {
    const home = join(dir, name);
    mkdirSync(home, { recursive: true });
    const e = await Etude.open(join(home, "e.db"), { home });
    opened.push(e);
    return e;
  };
  const vault = (e: Etude) => {
    const path = join(dir, "vault");
    mkdirSync(path, { recursive: true });
    e.folders.open(path);
    return { path, root: e.folders.roots()[0].id };
  };
  return { dir, open, vault };
}

const para = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });
const titleOf = (db: any) => db.properties.find((p: any) => p.type === "title").id;
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const count = (e: Etude, sql: string, ...args: any[]) => e.db.get<{ n: number }>(`SELECT count(*) AS n FROM ${sql}`, ...args)!.n;

/** Runs `other` just before this collection's next transaction begins, where a read made too early goes stale. */
function beforeNextTx(e: Etude, other: () => void) {
  const tx = e.db.tx;
  e.db.tx = function (this: any, fn: any) {
    e.db.tx = tx;
    other();
    return tx.call(this, fn);
  } as typeof tx;
}

test("calendar edits from two processes both survive", async (t) => {
  const { open } = scratch(t);
  const e = await open(), f = await open();
  const cal = e.calendar.listCalendars()[0];
  const ev = e.calendar.createEvent({ calendarId: cal.id, title: "S", startAt: "2026-12-01", allDay: true, rrule: "FREQ=DAILY;COUNT=5" });
  beforeNextTx(e, () => f.calendar.deleteEvent(ev.id, "this", "2026-12-02"));
  e.calendar.deleteEvent(ev.id, "this", "2026-12-03");
  assert.deepEqual([...e.calendar.getEvent(ev.id).exdates].sort(), ["2026-12-02", "2026-12-03"]);

  beforeNextTx(e, () => f.calendar.updateEvent(ev.id, { location: "Room 2" }));
  e.calendar.updateEvent(ev.id, { title: "Seminar" });
  const both = e.calendar.getEvent(ev.id);
  assert.deepEqual([both.title, both.location], ["Seminar", "Room 2"]);

  const c = e.calendar.createCalendar({ name: "C" });
  beforeNextTx(e, () => f.calendar.updateCalendar(c.id, { visible: false }));
  e.calendar.updateCalendar(c.id, { name: "C2" });
  const got = e.calendar.getCalendar(c.id);
  assert.deepEqual([got.name, got.visible], ["C2", false]);
});

for (const mode of ["one batch", "two batches"]) test(`a page cleared, then turned into a folder, arrives as a folder in ${mode}`, async (t) => {
  const { dir, open } = scratch(t);
  const a = await open("a"), b = await open("b");
  for (const e of [a, b]) {
    syncFor(e).setup({ folder: join(dir, "sync") });
    await syncFor(e).unlock({ password: "temporary pass phrase" });
  }
  const settle = async () => { for (const e of [a, b, a, b]) await syncFor(e).now({ waitMedia: true }); };
  const n = a.notes.create({ title: "P", doc: para("hi") }), kept = a.notes.create({ title: "K", doc: para("hi") });
  await settle();
  a.notes.update(n.id, { doc: { type: "doc", content: [] } });
  if (mode === "two batches") await settle();
  a.notes.update(n.id, { kind: "folder" });
  const kid = a.notes.create({ title: "kid", parentId: n.id });
  await settle();
  await settle();
  for (const e of [a, b]) {
    assert.equal(e.notes.get(n.id).kind, "folder");
    assert.equal(e.notes.get(kid.id).parentId, n.id);
  }

  // Text written on the other device at the same time wins over the conversion.
  a.notes.update(kept.id, { doc: { type: "doc", content: [] } });
  a.notes.update(kept.id, { kind: "folder" });
  await new Promise((r) => setTimeout(r, 5));
  b.notes.update(kept.id, { doc: para("written meanwhile") });
  await settle();
  await settle();
  for (const e of [a, b]) {
    assert.equal(e.notes.get(kept.id).kind, "page");
    assert.match(e.notes.get(kept.id).text, /written meanwhile/);
  }
});

test("a sync record without a document can't turn a page with text into a folder", async (t) => {
  const e = await scratch(t).open();
  const n = e.notes.create({ title: "P", doc: para("text") });
  const { doc: _doc, text: _text, ...bare } = e.db.get<Record<string, any>>("SELECT * FROM notes WHERE id = ?", n.id)!;
  assert.equal(e.notes.writeFromSync(n.id, { ...bare, kind: "folder" }), false);
  assert.equal(e.notes.get(n.id).text, "text");
});

test("renaming a page, canvas or board on disk carries the links to it", async (t) => {
  const { open, vault } = scratch(t);
  const e = await open(), { root } = vault(e);
  for (const [kind, type] of [["page", "noteLink"], ["canvas", "canvasEmbed"], ["kanban", "kanbanEmbed"]] as const) {
    const c = e.folders.create(root, { title: "Old " + kind, kind });
    const link = { type, attrs: { id: c.id, title: "x" } };
    const n = e.notes.create({ title: "H", doc: { type: "doc", content: [type === "noteLink" ? { type: "paragraph", content: [link] } : link] } });
    const r = e.folders.rename(c.id, "New " + kind);
    assert.notEqual(r.id, c.id);
    const doc = JSON.stringify(e.notes.get(n.id).doc);
    assert.ok(doc.includes(JSON.stringify(r.id)), kind);
    assert.ok(!doc.includes(JSON.stringify(c.id)), kind);
    e.folders.get(r.id);
  }
});

test("a formula that doubles its lists stops early", () => {
  const chain = (p: string, k: number) => {
    let s = `${p}0,[1,1,1,1,1,1,1,1,1,1]`;
    for (let i = 1; i < k; i++) s += `,${p}${i},[${Array(10).fill(p + (i - 1)).join(",")}]`;
    return s;
  };
  for (const k of [7, 8, 9, 10]) for (const src of [
    `lets(${chain("a", k)},${chain("b", k)},a${k - 1}==b${k - 1})`,
    `lets(${chain("a", k)},length(format(a${k - 1})))`,
  ]) {
    const start = performance.now();
    const r = evaluateFormula(src);
    // About 15 ms; the slack is for a busy CI machine.
    assert.ok(performance.now() - start < 1000);
    assert.equal(r.ok, false);
    assert.match((r as { error: string }).error, /Too much data for one formula/);
  }
  assert.deepEqual(evaluateFormula("[1,[2,3]]==[1,[2,3]]"), { ok: true, value: true });
});

test("a failed import or occlusion inside a larger transaction leaves nothing behind", async (t) => {
  const { dir, open } = scratch(t);
  const e = await open();
  const png = join(dir, "p.png");
  writeFileSync(png, PNG);
  const files = join(e.mediaDir, "files");
  mkdirSync(e.mediaDir, { recursive: true });
  rmSync(files, { recursive: true, force: true });
  writeFileSync(files, "in the way");
  e.db.tx(() => {
    assert.throws(() => e.addOcclusion({ image: png, boxes: [{ x: 0.1, y: 0.1, w: 0.2, h: 0.2, label: "a" }], deck: "Occ", id: "occ1" }));
    assert.throws(() => e.importPack({ format: "etude-pack", version: 1, decks: [{ name: "Pk" }], items: [
      { id: "g1", type: "basic", deck: "Pk", fields: { front: "a", back: "b" } }, { id: "g2", type: "nope", deck: "Pk", fields: {} }] } as any));
    e.notes.create({ title: "kept" });
  });
  rmSync(files);
  assert.equal(count(e, "items"), 0);
  assert.equal(count(e, "decks WHERE name IN ('Occ', 'Pk')"), 0);
  assert.equal(count(e, "notes WHERE title = 'kept'"), 1);
});

test("a nested savepoint takes back its commit hooks with its rows", async (t) => {
  const e = await scratch(t).open();
  const ran: string[] = [];
  e.db.sql.exec("CREATE TABLE zz (v)");
  e.db.tx(() => {
    e.db.savepoint(() => { e.db.run("INSERT INTO zz VALUES (1)"); e.db.afterCommit(() => ran.push("kept")); });
    assert.throws(() => e.db.savepoint(() => {
      e.db.run("INSERT INTO zz VALUES (2)");
      e.db.afterCommit(() => ran.push("dropped"));
      throw new Error("stop");
    }), /stop/);
  });
  assert.deepEqual(ran, ["kept"]);
  assert.deepEqual(e.db.all("SELECT v FROM zz").map((r) => r.v), [1]);
});

test("caches filled inside a rolled-back write are not served afterwards", async (t) => {
  const e = await scratch(t).open();
  e.notes.create({ title: "zero" });
  const before = e.notes.treeStamp();
  let inside = "";
  const write = () => { e.notes.create({ title: "phantom" }); e.ensureDeck("Phantom"); inside = e.notes.treeStamp(); e.deckTree(); };
  assert.throws(() => e.db.tx(() => { write(); throw new Error("stop"); }), /stop/);
  assert.notEqual(inside, before);
  assert.equal(e.notes.treeStamp(), before);
  assert.ok(!JSON.stringify(e.deckTree()).includes("Phantom"));
  e.db.dryRunTx(write);
  assert.equal(e.notes.treeStamp(), before);
  assert.ok(!JSON.stringify(e.deckTree()).includes("Phantom"));
});

test("a row id too large for a number is refused without writing, and the next write works", async () => {
  const sql = await openSql(":memory:");
  try {
    sql.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, v)");
    const n = () => Number((sql.prepare("SELECT count(*) AS n FROM t").get() as any).n);
    const big = 2n ** 60n;
    for (const nested of [false, true]) {
      if (nested) sql.exec("BEGIN");
      sql.prepare("INSERT INTO t VALUES (1, 1)").run();
      for (const verb of ["INSERT", "REPLACE"]) {
        assert.throws(() => sql.prepare(`${verb} INTO t VALUES (?, 1)`).run(big), RangeError);
        assert.equal(n(), 1);
        assert.equal(Number(sql.prepare("UPDATE t SET v = 2").run().changes), 1);
        assert.equal(Number(sql.prepare("INSERT INTO t VALUES (1, 1) ON CONFLICT DO UPDATE SET v = 3").run().changes), 1);
      }
      sql.prepare("DELETE FROM t").run();
      if (nested) sql.exec("COMMIT");
    }
  } finally { sql.close(); }
});

test("text keeps a leading byte order mark", async (t) => {
  const e = await scratch(t).open();
  assert.equal(e.db.get("SELECT ? AS v", "\uFEFFhi")!.v, "\uFEFFhi");
});

test("a transcript rewritten in place is read again, even when it grew", (t) => {
  const { dir } = scratch(t);
  resetClaudeTaskCache();
  t.after(resetClaudeTaskCache);
  const project = join(dir, "projects", claudeProjectDirName(dir));
  mkdirSync(project, { recursive: true });
  const path = join(project, "s1.jsonl"), at = new Date().toISOString();
  const record = (id: string, pad = 0) => [
    { type: "assistant", timestamp: at, message: { content: [{ type: "tool_use", id: "t" + id, name: "Bash", input: { command: "x".repeat(pad + 1), description: "job " + id } }] } },
    { type: "user", timestamp: at, message: { content: [{ type: "tool_result", tool_use_id: "t" + id, content: "ok" }] }, toolUseResult: { backgroundTaskId: "bg" + id } },
  ].map((r) => JSON.stringify(r) + "\n").join("");
  const def = { id: "claude", name: "Claude", command: "claude-agent-acp", args: [], env: { CLAUDE_CONFIG_DIR: dir } } as any;
  const ids = () => claudeBackgroundTasks(def, "s1", dir).map((x) => x.id);
  writeFileSync(path, record("1"));
  assert.deepEqual(ids(), ["bg1"]);
  const { ino } = statSync(path);
  writeFileSync(path, record("2", 3000));
  assert.equal(statSync(path).ino, ino);
  assert.deepEqual(ids(), ["bg2"]);
});

test("a read mark holds while a file only grows", (t) => {
  const path = join(scratch(t).dir, "log"), mark = newMark();
  const body = Buffer.from("0123456789".repeat(500));
  for (let i = 0; i < body.length; i += 700) extendMark(mark, body.subarray(i, i + 700));
  const holds = (text: Buffer) => {
    writeFileSync(path, text);
    const fd = openSync(path, "r");
    try { return markHolds(fd, mark, body.length); } finally { closeSync(fd); }
  };
  assert.ok(holds(Buffer.concat([body, Buffer.from("more")])));
  for (const at of [0, body.length - 1]) {
    const changed = Buffer.concat([body, Buffer.from("more")]);
    changed[at] = 33;
    assert.ok(!holds(changed), "changed at " + at);
  }
  assert.ok(!holds(body.subarray(0, 100)));
});

test("a failed button puts back every database file it wrote", async (t) => {
  const { open, vault } = scratch(t);
  const e = await open(), { path, root } = vault(e);
  const make = (title: string) => e.folders.create(root, { title, kind: "database" });
  const main = make("Main"), rel = make("Rel"), ext = make("Ext");
  e.databases.change(rel.id, "row-add", { id: "rr", props: {} });
  e.databases.change(main.id, "prop-add", { id: "lk", name: "Lk", type: "relation", databaseId: rel.id, inverseId: "inv" });
  e.databases.change(main.id, "prop-add", { id: "btn", name: "Go", type: "button", actions: [{ type: "edit_row", props: { lk: ["rr"] } }, { type: "add_row", databaseId: ext.id, props: {} }] });
  e.databases.change(main.id, "row-add", { id: "mr", props: {} });
  const read = () => ["Main", "Rel", "Ext"].map((n) => JSON.parse(readFileSync(join(path, n + ".etude"), "utf8"),
    // Putting a row back is itself an edit, so its time moves on.
    (key, value) => key === "updated" ? undefined : value));
  const before = read();
  const write = e.folders.writePage;
  (e.folders as any).writePage = function (id: string, ...rest: any[]) {
    if (id === ext.id) throw new Error("disk full");
    return (write as any).call(this, id, ...rest);
  };
  assert.throws(() => e.databases.change(main.id, "button-run", { propId: "btn" }, "mr"), /disk full/);
  delete (e.folders as any).writePage;
  assert.deepEqual(read(), before);
  e.databases.change(main.id, "button-run", { propId: "btn" }, "mr");
  assert.notDeepEqual(read(), before);
});

test("@today is this computer's day, unless the caller names another moment", (t) => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  let db = D.addProperty(D.emptyDatabase(), { id: "d", name: "D", type: "date" });
  db = D.addRow(db, { id: "r", props: {} });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-10T02:00:00Z") });
  process.env.TZ = "America/Los_Angeles";
  // Windows doesn't always take a new zone while running; the engine must agree with the local day either way.
  const local = localDayKey(new Date());
  const steps = [{ type: "edit_row", props: { d: "@today" } }] as any;
  const day = (ctx: any) => (executeSteps(db, "r", steps, ctx).doc.rows[0].props.d as D.DatabaseDate).start;
  assert.equal(day({}), local);
  assert.equal(day({ now: "2026-05-05T23:00:00.000Z" }), "2026-05-05");
});

test("a long chain of rows computes the same in any order", () => {
  const N = 200;
  const values = (reversed: boolean) => {
    let db = D.emptyDatabase();
    db = D.addProperty(db, { id: "nx", name: "Next", type: "relation", databaseId: "self" });
    db = D.addProperty(db, { id: "ru", name: "Ru", type: "rollup", relationId: "nx", targetId: "f", aggregation: "sum" } as any);
    db = D.addProperty(db, { id: "f", name: "F", type: "formula", formula: 'prop("Ru") + 1' });
    const rows = Array.from({ length: N }, (_, i) => ({ id: "r" + i, props: { nx: i + 1 < N ? ["r" + (i + 1)] : [] } }));
    db = D.addRows(db, reversed ? rows.reverse() : rows);
    const q = queryDatabase(db, {});
    return Array.from({ length: N }, (_, i) => q.values["r" + i].f);
  };
  const forward = values(false);
  assert.deepEqual(forward, Array.from({ length: N }, (_, i) => N - i));
  assert.deepEqual(values(true), forward);
});

test("deleting a property takes it out of the buttons that set it", () => {
  let db = D.addProperty(D.emptyDatabase(), { id: "n", name: "N", type: "number" });
  db = D.addProperty(db, { id: "m", name: "M", type: "number" });
  db = D.addProperty(db, { id: "b", name: "B", type: "button", actions: [{ type: "edit_row", props: { n: 5, m: 6 } }] });
  db = D.addRow(db, { id: "r", props: {} });
  db = D.removeProperty(db, "n");
  assert.deepEqual((db.properties.find((p) => p.id === "b") as any).actions[0].props, { m: 6 });
  const out = executeSteps(db, "r", (db.properties.find((p) => p.id === "b") as any).actions, {});
  assert.equal(out.doc.rows[0].props.m, 6);
});

test("verification days past the calendar are refused as bad input", () => {
  let db = D.addProperty(D.emptyDatabase(), { id: "v", name: "V", type: "verification" });
  db = D.addRow(db, { id: "r", props: {} });
  for (const days of [1e9, 1e300, D.MAX_VERIFICATION_DAYS + 1]) {
    assert.throws(() => verifyRow(db, "r", "v", { state: "verified", days }), EtudeError, String(days));
    assert.throws(() => D.addProperty(db, { id: "w", name: "W", type: "verification", verificationDefaultDays: days }), EtudeError);
    assert.throws(() => D.addProperty(db, { id: "b", name: "B", type: "button", actions: [{ type: "verify_row", days }] } as any), EtudeError);
  }
  verifyRow(db, "r", "v", { state: "verified", days: 90 });
});

test("undoing a delete on disk brings back pins and the arranged order", async (t) => {
  const { open, vault } = scratch(t);
  const e = await open(), { root } = vault(e);
  const sub = e.folders.create(root, { title: "Sub", kind: "folder" });
  const a = e.folders.create(sub.id, { title: "A", kind: "page" }), b = e.folders.create(sub.id, { title: "B", kind: "page" });
  e.folders.pin(a.id, true);
  e.folders.arrange(sub.id, [b.id.split("/").pop()!], 0);
  assert.ok(e.folders.isArranged(sub.id));
  const { trashed } = e.folders.trash(sub.id);
  assert.equal(count(e, "local_order"), 0);
  e.folders.restore(sub.id, trashed);
  assert.ok(e.folders.get(a.id).pinned);
  assert.ok(e.folders.isArranged(sub.id));

  // A new folder under the same name starts clean.
  e.folders.trash(sub.id);
  const again = e.folders.create(root, { title: "Sub", kind: "folder" });
  assert.equal(again.id, sub.id);
  assert.equal(e.folders.isArranged(again.id), false);
});

test("a move with one name clash moves nothing", async (t) => {
  const { open, vault } = scratch(t);
  const e = await open(), { path, root } = vault(e);
  const a = e.folders.create(root, { title: "A", kind: "page" }), b = e.folders.create(root, { title: "B", kind: "page" });
  const dir = e.folders.create(root, { title: "Dir", kind: "folder" });
  e.folders.create(dir.id, { title: "B", kind: "page" });
  assert.throws(() => e.folders.place([{ id: a.id, parentId: dir.id }, { id: b.id, parentId: dir.id }]));
  assert.ok(existsSync(join(path, "A.etude")) && existsSync(join(path, "B.etude")));
  assert.ok(!existsSync(join(path, "Dir", "A.etude")));
});

test("a link to somewhere that doesn't exist can't be written through", async (t) => {
  const { dir, open, vault } = scratch(t);
  const e = await open(), { path, root } = vault(e);
  const outside = join(dir, "outside");
  try {
    symlinkSync(outside + ".md", join(path, "file.md"), "file");
    symlinkSync(outside, join(path, "dir"), "dir");
  } catch (error: any) {
    if (error.code === "EPERM") return t.skip("links need a permission this account lacks");
    throw error;
  }
  const folder = root.slice("fs:".length);
  for (const rel of ["file.md", "dir", "dir/new.md"]) {
    assert.throws(() => (e.folders as any).at(fsId(folder, rel)), /leaves the folder/, rel);
  }
  assert.throws(() => e.folders.create(fsId(folder, "dir"), { title: "X", kind: "page" }));
  assert.ok(!existsSync(outside) && !existsSync(outside + ".md"));
});

test("a repeat with a count ends on the same day whichever month is read", () => {
  const start = "2020-01-31T15:00:00.000Z", end = "2020-01-31T16:00:00.000Z";
  for (const rrule of ["FREQ=DAILY;COUNT=2400", "FREQ=WEEKLY;BYDAY=MO,FR;COUNT=700", "FREQ=MONTHLY;COUNT=40", "FREQ=YEARLY;COUNT=5", "FREQ=DAILY;INTERVAL=3;COUNT=1"]) {
    const event = { startAt: start, endAt: end, allDay: false, timezone: "America/New_York", rrule, exdates: [] };
    const slots = (from: string, to: string, opts = {}) => expandRRule(event, from, to, { maxOccurrences: 5000, ...opts }).map((s) => s.startAt);
    const all = slots("2020-01-01T00:00:00.000Z", "2040-01-01T00:00:00.000Z", { includeBeforeRangeForCount: true });
    assert.equal(all.length, Number(rrule.match(/COUNT=(\d+)/)![1]), rrule);
    const parts: string[] = [];
    for (let y = 2020; y < 2040; y++) for (const [from, to] of [[`${y}-01-01`, `${y}-07-01`], [`${y}-07-01`, `${y + 1}-01-01`]]) parts.push(...slots(from + "T00:00:00.000Z", to + "T00:00:00.000Z"));
    assert.deepEqual([...new Set(parts)], all, rrule);
  }
});

test("reading a late month of a long counted repeat doesn't replay it from the start", () => {
  const event = { startAt: "2020-01-01T10:00:00.000Z", endAt: "2020-01-01T11:00:00.000Z", allDay: false, timezone: "America/New_York", rrule: "FREQ=DAILY;COUNT=5000", exdates: [] };
  const time = (opts: object) => {
    const runs = Array.from({ length: 5 }, () => {
      const start = performance.now();
      const n = expandRRule(event, "2026-12-01", "2027-01-01", opts).length;
      assert.ok(n >= 31);
      return performance.now() - start;
    });
    return Math.min(...runs);
  };
  const replayed = time({ includeBeforeRangeForCount: true, maxOccurrences: 5000 });
  assert.ok(time({}) < replayed / 4);
});

test("slow regular expressions are refused or stopped", () => {
  const text = "a".repeat(4000) + "c";
  assert.equal(evaluateFormula(`test("${text}", "(a)?[ab](\\\\w*?)?!")`).ok, false);
  for (const ok of ["^[a-z]+$", "(foo|bar)?baz", "\\\\d{4}-\\\\d{2}", "a?b?c?"]) assert.equal(evaluateFormula(`test("${text}", "${ok}")`).ok, true, ok);

  let db = D.emptyDatabase();
  const title = titleOf(db);
  db = D.addProperty(db, { id: "f", name: "F", type: "formula", formula: `test(prop("${db.properties.find((p) => p.id === title)!.name}"), "(a|b)+.?!")` });
  db = D.addRows(db, Array.from({ length: 300 }, (_, i) => ({ id: "r" + i, props: { [title]: text } })));
  const start = performance.now();
  queryDatabase(db, {});
  assert.ok(performance.now() - start < 15_000, "the whole query shares one limit");
});

test("the notes tree is read without the bodies", async (t) => {
  const e = await scratch(t).open();
  const parent = e.notes.create({ title: "Parent", doc: para("text") });
  const blank = e.notes.create({ title: "Blank", parentId: parent.id });
  const gone = e.notes.create({ title: "Gone", parentId: parent.id });
  const ruled = e.notes.create({ title: "Rule", doc: { type: "doc", content: [{ type: "horizontalRule" }] } });
  e.notes.setArchived(gone.id, true);
  e.notes.treeStamp();
  const queries = t.mock.method(e.db, "all"), one = t.mock.method(e.db, "get");
  const by = new Map(e.notes.list().map((n) => [n.id, n] as const));
  assert.equal(by.get(parent.id)!.children, 1);
  assert.deepEqual([parent, blank, ruled].map((n) => by.get(n.id)!.empty), [false, true, false]);
  assert.deepEqual(e.notes.list({ archived: true }).map((n) => n.id), [gone.id]);
  e.notes.create({ title: "Another" });
  e.notes.treeStamp();
  const list = queries.mock.calls.find((c) => c.arguments[0].includes("AS children"))!;
  const stamp = one.mock.calls.find((c) => c.arguments[0].includes("group_concat"))!;
  for (const call of [list, stamp]) {
    const plan = e.db.all("EXPLAIN QUERY PLAN " + call.arguments[0], ...call.arguments.slice(1)).map((r) => String(r.detail));
    assert.ok(plan.some((p) => p.includes("COVERING INDEX notes_tree")), plan.join("\n"));
    assert.deepEqual(plan.filter((p) => /^SCAN (notes|n)\b/.test(p) && !/notes_tree|notes_blank/.test(p)), []);
  }

  // The indexes follow edits.
  e.notes.update(blank.id, { doc: para("now has text") });
  assert.equal(e.notes.list().find((n) => n.id === blank.id)!.empty, false);
});

test("backlinks come from links by id and by title, once each, through indexes", async (t) => {
  const e = await scratch(t).open();
  const target = e.notes.create({ title: "Target" });
  const from = (title: string) => e.notes.create({ title }).id;
  const [id, name, both, archived] = ["id", "name", "both", "archived"].map(from);
  const link = (a: string, to: string | null, title: string) => e.db.run("INSERT INTO note_links (from_id, to_id, to_title) VALUES (?, ?, ?)", a, to, title);
  link(id, target.id, "x"); link(name, null, "tARGET"); link(both, target.id, "x"); link(both, null, "Target"); link(archived, target.id, "x");
  link(target.id, target.id, "self"); link(name, "elsewhere", "Target");
  e.notes.setArchived(archived, true);
  const queries = t.mock.method(e.db, "all");
  assert.deepEqual(e.notes.backlinks(target.id).map((n) => n.id).sort(), [id, name, both].sort());
  const call = queries.mock.calls.find((c) => c.arguments[0].includes("note_links"))!;
  const plan = e.db.all("EXPLAIN QUERY PLAN " + call.arguments[0], ...call.arguments.slice(1)).map((r) => String(r.detail)).join("\n");
  assert.match(plan, /note_links_to\b/);
  assert.match(plan, /note_links_title\b/);
  assert.doesNotMatch(plan, /SCAN (note_links|notes)\b/);
});

test("timestamps are still checked as real moments", () => {
  for (const ok of ["2026-02-28", "2024-02-29", "2026-12-23T10:20:30.123Z", "2026-12-23T10:20:30Z", "2026-12-23T10:20"]) assert.ok(D.isDatabaseDate(ok), ok);
  for (const bad of ["2026-02-30T10:00:00.000Z", "2026-13-01T10:00:00.000Z", "2026-02-29", "2026-12-23T25:00:00.000Z", "2026-12-23T10:60:00.000Z", "2023-02-29T00:00:00.000Z", "", "today", null, 5]) assert.ok(!D.isDatabaseDate(bad), String(bad));
});

test("automations match dates against the local day", (t) => {
  const zone = process.env.TZ;
  t.after(() => { if (zone === undefined) delete process.env.TZ; else process.env.TZ = zone; });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-10T02:00:00Z") });
  process.env.TZ = "America/Los_Angeles";
  let db = D.addProperty(D.emptyDatabase(), { id: "d", name: "D", type: "date" });
  db = D.addProperty(db, { id: "n", name: "N", type: "number" });
  db = D.addRow(db, { id: "r", props: { d: { start: localDayKey(new Date()) } } });
  db = { ...db, automations: [{ id: "a", name: "A", enabled: true, triggers: [{ type: "property_edited", propertyId: "d", operator: "is_within", value: "today" }], actions: [{ type: "edit_row", props: { n: 1 } }] }] };
  const out = runAutomations(db, { type: "property_edited", rowId: "r", changedProps: ["d"] });
  assert.deepEqual(out.ranIds, ["a"]);
  assert.equal(out.doc.rows[0].props.n, 1);
});
