import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";
import { addNotesTutorial, loadTutorial, NOTES_TUTORIAL_FLAG } from "../src/core/notes-tutorial.ts";
import type { DocNode } from "../src/core/notes.ts";

const scratch = () => mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-notes-tutorial-"));
async function collection(t: { after(fn: () => void): void }) {
  const dir = scratch();
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { e, dir };
}
const tops = (e: Etude) => e.notes.list().filter((n) => n.parentId === null).map((n) => n.title);
const nodes = (d: DocNode, type: string): DocNode[] => [...(d.type === type ? [d] : []), ...(d.content ?? []).flatMap((c) => nodes(c, type))];

test("notes tutorial: explicit import, with its pages, links, media, pins and cards", async (t) => {
  const { e } = await collection(t);
  const r = await addNotesTutorial(e);
  assert.equal(r.added, true);
  assert.equal(r.notes, 16);
  assert.equal(r.items, 6);
  assert.deepEqual(tops(e), ["Notes showcase"]);
  const list = e.notes.list();
  const under = list.filter((n) => n.parentId === r.root).map((n) => n.title);
  assert.deepEqual(under.slice(0, 10), ["Start here", "Writing basics", "Links, tags and the graph", "Math, tables and callouts", "Look and layout", "Cards inside a page", "Code you can run", "Pictures, video and PDFs", "Drawing with canvases", "Tabs, split view and the sidebar"]);
  assert.deepEqual(list.map((n) => n.kind).sort(), ["canvas", "file", "file", "folder", "folder", "page", "page", "page", "page", "page", "page", "page", "page", "page", "page", "pdf"]);
  assert.equal(e.notes.get(r.start!).title, "Start here");
  assert.deepEqual(e.notes.pinnedList().map((n) => n.title), ["Start here", "Cards inside a page", "Why spaced retrieval works.pdf"]);

  // Every link and embed points at a note of this copy; every media file is in the collection.
  const ids = new Set(list.map((n) => n.id));
  for (const n of list.filter((x) => x.kind === "page")) {
    const doc = e.notes.get(n.id).doc;
    for (const l of [...nodes(doc, "noteLink"), ...nodes(doc, "canvasEmbed")]) if (l.attrs?.id) assert.ok(ids.has(String(l.attrs.id)), `${n.title}: ${l.attrs.title}`);
    for (const m of [...nodes(doc, "image"), ...nodes(doc, "notePdf")]) assert.ok(e.readMediaFile(String(m.attrs!.src).replace(/^\/media\//, "")), `${n.title}: ${m.attrs!.src}`);
    for (const c of nodes(doc, "noteCard")) assert.ok(e.db.get("SELECT 1 FROM items WHERE id = ?", String(c.attrs!.item)), `${n.title}: card ${c.attrs!.item}`);
    for (const c of nodes(doc, "noteCards")) assert.equal(c.attrs!.deck, "Notes::Notes showcase");
  }
  const pdf = list.find((n) => n.kind === "pdf")!;
  assert.ok(e.readMediaFile(e.notes.get(pdf.id).file!));
  assert.deepEqual(e.notes.backlinks(list.find((n) => n.title === "Writing basics")!.id).map((n) => n.title).sort(), ["Links, tags and the graph", "Start here"]);
  assert.equal(e.notes.get(list.find((n) => n.title === "fourier.py")!.id).content!.includes("def square"), true);
  const items = e.db.all("SELECT i.id, i.source FROM items i JOIN decks d ON d.id = i.deck_id WHERE d.name = 'Notes::Notes showcase' ORDER BY i.id");
  assert.equal(items.length, 6);
  for (const it of items) assert.ok(ids.has(String(it.source).replace(/^note:/, "")), it.id);

  // Opening Notes again adds nothing.
  assert.deepEqual(await addNotesTutorial(e, { ifNew: true }), { added: false, reason: "seen", root: null, start: null, notes: 0, items: 0 });
  assert.equal(e.notes.list().length, 16);
});

function snapshot(e: Etude) {
  void e.notes;
  return ["notes", "decks", "items", "cards", "reviews"].map((table) => e.db.all(`SELECT * FROM ${table}`))
    .concat([e.db.all("SELECT * FROM meta WHERE key LIKE 'notes_tutorial%'")]);
}

test("notes tutorial: automatic requests never seed or mark fresh or mixed collections", async (t) => {
  const { e, dir } = await collection(t);
  const app = createApp(e);
  for (const mixed of [false, true]) {
    if (mixed) {
      const root = e.notes.create({ title: "Notes showcase", kind: "folder" });
      e.notes.create({ title: "Start here", parentId: root.id });
    }
    const before = snapshot(e);
    assert.equal((await addNotesTutorial(e, { ifNew: true })).added, false);
    for (const ifNew of [true, true, "true"]) {
      const res = await app.request("/api/notes/tutorial", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ ifNew }) });
      assert.equal((await res.json()).added, false);
    }
    assert.deepEqual(snapshot(e), before);
    assert.equal(existsSync(join(dir, "media", "files")), false);
  }
});

test("notes tutorial: verify legacy examples by content, not titles, and leave mixed trees and edits alone", async (t) => {
  const { e } = await collection(t);
  const mine = e.notes.create({ title: "Notes showcase", kind: "folder" });
  const page = e.notes.create({ title: "Start here", parentId: mine.id });
  e.db.run("INSERT INTO meta (key, value) VALUES (?, '1')", NOTES_TUTORIAL_FLAG);
  const first = await addNotesTutorial(e);
  assert.notEqual(first.start, page.id);
  assert.notEqual(first.root, mine.id);
  e.notes.update(first.start!, { title: "My edited title" });
  e.notes.create({ title: "Personal page", parentId: first.root });
  e.db.run("DELETE FROM meta WHERE key = 'notes_tutorial_location'");
  const before = snapshot(e);
  assert.deepEqual(await addNotesTutorial(e), { added: false, reason: "exists", root: first.root, start: first.start, notes: 0, items: 0 });
  assert.deepEqual(snapshot(e), before);
  e.notes.update(first.start!, { doc: e.notes.get(page.id).doc });
  const edited = snapshot(e);
  await assert.rejects(addNotesTutorial(e), /already exist/);
  assert.deepEqual(snapshot(e), edited);
});

test("notes tutorial: never restore archived examples or overwrite orphaned cards", async (t) => {
  const { e } = await collection(t);
  const first = await addNotesTutorial(e);
  e.notes.setArchived(first.root!, true);
  const archived = snapshot(e);
  await assert.rejects(addNotesTutorial(e), /already exist/);
  assert.deepEqual(snapshot(e), archived);
  e.notes.setArchived(first.root!, false);
  e.notes.delete(first.root!);
  const deleted = snapshot(e);
  await assert.rejects(addNotesTutorial(e), /already exist/);
  assert.deepEqual(snapshot(e), deleted);
});

test("notes tutorial: a dry run writes nothing, not even the flag", async (t) => {
  const { e, dir } = await collection(t);
  const r = await addNotesTutorial(e, { dryRun: true });
  assert.equal(r.added, true);
  assert.equal(r.dryRun, true);
  assert.equal(e.notes.list().length, 0);
  assert.equal(e.db.get("SELECT 1 FROM meta WHERE key = ?", NOTES_TUTORIAL_FLAG), undefined);
  assert.equal(existsSync(join(dir, "media", "files")), false);
  assert.equal((await addNotesTutorial(e)).added, true);
});

test("notes tutorial: simultaneous explicit HTTP requests share one import", async (t) => {
  const { e } = await collection(t);
  const app = createApp(e);
  const post = async (body: unknown) => (await app.request("/api/notes/tutorial", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) })).json();
  const results = await Promise.all([post({}), post({ ifNew: false })]);
  assert.equal(results.filter((r) => r.added).length, 1);
  assert.equal(results[0].start, results[1].start);
  assert.equal(e.notes.list().length, 16);
  e.notes.update(results[0].start, { doc: { type: "doc", content: [{ type: "paragraph" }] } });
  const before = snapshot(e);
  assert.equal((await post({})).start, results[0].start);
  assert.deepEqual(snapshot(e), before);
});

test("notes tutorial: etude note tutorial from the command line", async (t) => {
  const dir = scratch();
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const cli = async (args: string[]) => {
    let out = "";
    const code = await run(args, { stdout: (s) => (out += s), stderr: () => {}, stdin: () => "", isTTY: false, env: { ETUDE_HOME: dir } });
    return { code, json: JSON.parse(out) };
  };
  assert.equal((await cli(["note", "tutorial", "--dry-run"])).json.dryRun, true);
  assert.deepEqual((await cli(["note", "list"])).json, []);
  const r = await cli(["note", "tutorial"]);
  assert.equal(r.code, 0);
  assert.equal(r.json.added, true);
  assert.equal((await cli(["note", "tutorial", "--if-new"])).json.reason, "seen");
  assert.equal((await cli(["note", "tutorial"])).json.start, r.json.start);
  assert.equal((await cli(["note", "list"])).json.length, 16);
});

test("notes tutorial: the bundle carries nothing from a personal collection and stays small", async () => {
  const { bundle, media } = await loadTutorial();
  const text = JSON.stringify(bundle);
  // No ids, media hashes, paths or course names from the collection it was written in.
  assert.doesNotMatch(text, /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
  assert.doesNotMatch(text, /files\/[0-9a-f]{64}/);
  assert.doesNotMatch(text, /\/home\/|\/Users\/|@gmail|CMPT|University::/i);
  for (const n of bundle.notes) if (n.parent) assert.ok(bundle.notes.some((p) => p.key === n.parent), n.key);
  const bytes = [...media.values()].reduce((a, b) => a + b.byteLength, 0) + Buffer.byteLength(text);
  assert.ok(bytes < 600_000, `the tutorial is ${bytes} bytes`);
  assert.equal(readFileSync(new URL("../examples/notes-tutorial/media/spaced-retrieval.pdf", import.meta.url)).subarray(0, 5).toString(), "%PDF-");
});
