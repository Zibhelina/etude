import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act, createElement } from "react";
import { rolldown } from "rolldown";
import { transformSync } from "rolldown/experimental";
import { addRow, emptyDatabase, type DatabaseDoc } from "../src/core/database.ts";
import { merge3 } from "../src/core/doc-merge.ts";
import { Etude } from "../src/core/engine.ts";
import { EtudeError } from "../src/core/errors.ts";
import { bringIntoNotebook } from "../src/core/folder-bring.ts";
import { takeIntoFolder } from "../src/core/folder-take.ts";
import { fsId } from "../src/core/folders.ts";
import { docFromText, type Note } from "../src/core/notes.ts";
import { docToHtml } from "../src/core/notes-md.ts";
import { createApp } from "../src/server/app.ts";
import { draftRecoveryActions, missingEditorTarget } from "../web/src/lib/local-save.ts";

const webSrc = fileURLToPath(new URL("../web/src/", import.meta.url));
const require = createRequire(import.meta.url);

class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

function makeTempDir(t: TestContext): string {
  const dir = mkdtempSync(join(tmpdir(), "etude-lh-notes-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

// ------------------------------------------------------------------ P1-1: Same-tick mtime bump across all local file kinds

test("P1-1: writeText and writePage strictly advance mtime for md, html, page, canvas, kanban, and database files", async (t) => {
  const dir = makeTempDir(t);
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const f = e.folders.open(dir);
  const rootId = fsId(f.id, "");

  // Force a future timestamp so a fast same-tick writeWithoutBump would land with saved.mtimeMs <= before.mtimeMs.
  const future = new Date(Date.now() + 60_000);

  const md = e.folders.create(rootId, { title: "note.md", kind: "file", content: "v1" });
  utimesSync(e.folders.pathOf(md.id), future, future);
  const mdBefore = e.folders.get(md.id);
  const mdAfter = e.folders.write(md.id, "v2", { base: mdBefore.updated });
  assert.ok(new Date(mdAfter.updated).getTime() > new Date(mdBefore.updated).getTime(), "md mtime must strictly advance");
  assert.throws(
    () => e.folders.write(md.id, "v3", { base: mdBefore.updated }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
    "stale base on .md must be rejected with 409",
  );

  const html = e.folders.create(rootId, { title: "widget.html", kind: "web", content: "<p>v1</p>" });
  utimesSync(e.folders.pathOf(html.id), future, future);
  const htmlBefore = e.folders.get(html.id);
  const htmlAfter = e.folders.write(html.id, "<p>v2</p>", { base: htmlBefore.updated });
  assert.ok(new Date(htmlAfter.updated).getTime() > new Date(htmlBefore.updated).getTime(), "html mtime must strictly advance");
  assert.throws(
    () => e.folders.write(html.id, "<p>v3</p>", { base: htmlBefore.updated }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
  );

  const page = e.folders.create(rootId, { title: "Page", kind: "page", doc: docFromText("v1") });
  utimesSync(e.folders.pathOf(page.id), future, future);
  const pageBefore = e.folders.get(page.id);
  const pageAfter = e.folders.writePage(page.id, { doc: docFromText("v2") }, { base: pageBefore.updated });
  assert.ok(new Date(pageAfter.updated).getTime() > new Date(pageBefore.updated).getTime(), "page .etude mtime must strictly advance");
  assert.throws(
    () => e.folders.writePage(page.id, { doc: docFromText("v3") }, { base: pageBefore.updated }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
  );

  const canvas = e.folders.create(rootId, { title: "Board", kind: "canvas" });
  utimesSync(e.folders.pathOf(canvas.id), future, future);
  const canvasBefore = e.folders.get(canvas.id);
  const canvasAfter = e.folders.writePage(
    canvas.id,
    { scene: { elements: [{ id: "e1", type: "rectangle" }], appState: {}, files: {} } },
    { base: canvasBefore.updated },
  );
  assert.ok(new Date(canvasAfter.updated).getTime() > new Date(canvasBefore.updated).getTime(), "canvas .etude mtime must strictly advance");
  assert.throws(
    () => e.folders.writePage(canvas.id, { scene: { elements: [], appState: {}, files: {} } }, { base: canvasBefore.updated }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
  );

  const kanban = e.folders.create(rootId, { title: "Tasks", kind: "kanban" });
  utimesSync(e.folders.pathOf(kanban.id), future, future);
  const kanbanBefore = e.folders.get(kanban.id);
  const nextBoard = structuredClone(kanbanBefore.board!);
  nextBoard.columns[0].name = "Next";
  const kanbanAfter = e.folders.writePage(kanban.id, { board: nextBoard }, { base: kanbanBefore.updated });
  assert.ok(new Date(kanbanAfter.updated).getTime() > new Date(kanbanBefore.updated).getTime(), "kanban .etude mtime must strictly advance");
  assert.throws(
    () => e.folders.writePage(kanban.id, { board: kanbanBefore.board! }, { base: kanbanBefore.updated }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
  );

  const db = e.folders.create(rootId, { title: "Tracker", kind: "database" });
  utimesSync(e.folders.pathOf(db.id), future, future);
  const dbBefore = e.folders.get(db.id);
  const dbAfter = e.folders.writePage(db.id, { database: addRow(dbBefore.database!, { id: "r1" }) }, { base: dbBefore.updated });
  assert.ok(new Date(dbAfter.updated).getTime() > new Date(dbBefore.updated).getTime(), "database .etude mtime must strictly advance");
  assert.throws(
    () => e.folders.writePage(db.id, { database: dbBefore.database! }, { base: dbBefore.updated }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
  );
});

// ------------------------------------------------------------------ P1-2: bringIntoNotebook & takeIntoFolder advance mtime on relinked .etude files

test("P1-2: bringIntoNotebook and takeIntoFolder advance mtime on relinked .etude files so stale saves get 409", async (t) => {
  const dir = makeTempDir(t);
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const f = e.folders.open(dir);
  const rootId = fsId(f.id, "");

  // Case A: bringIntoNotebook rewrites a referring local .etude file and strictly advances its mtime.
  const targetFile = e.folders.create(rootId, { title: "Target", kind: "page", doc: docFromText("hello") });
  const refFile = e.folders.create(rootId, {
    title: "Referrer",
    kind: "page",
    doc: {
      type: "doc",
      content: [{ type: "paragraph", content: [{ type: "noteLink", attrs: { id: targetFile.id, label: "Target" } }] }],
    },
  });
  const refBeforeBring = e.folders.get(refFile.id);
  const bringReport = await bringIntoNotebook(e, [targetFile.id], null);
  assert.equal(bringReport.relinked.files, 1);
  const refAfterBring = e.folders.get(refFile.id);
  assert.ok(new Date(refAfterBring.updated).getTime() > new Date(refBeforeBring.updated).getTime(), "bringIntoNotebook must advance referring file mtime");
  assert.throws(
    () => e.folders.writePage(refFile.id, { doc: refBeforeBring.doc }, { base: refBeforeBring.updated }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
    "stale editor save must not clobber relinked target ID back to dead fs: ID",
  );

  // Case B: takeIntoFolder rewrites a referring local .etude file and strictly advances its mtime.
  const broughtNoteId = bringReport.moved[0].id;
  const refBeforeTake = e.folders.get(refFile.id);
  const takeReport = await takeIntoFolder(e, broughtNoteId, fsId(f.id, "Moved"));
  assert.equal(takeReport.relinked.files, 1);
  const refAfterTake = e.folders.get(refFile.id);
  assert.ok(new Date(refAfterTake.updated).getTime() > new Date(refBeforeTake.updated).getTime(), "takeIntoFolder must advance referring file mtime");
  assert.throws(
    () => e.folders.writePage(refFile.id, { doc: refBeforeTake.doc }, { base: refBeforeTake.updated }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
    "stale editor save must not clobber relinked collection ID back to archived ID",
  );
});

// ------------------------------------------------------------------ P1-3 & P1-4: Database editor 409 merge/retry & backwards mtime detection

async function loadDatabaseEvents(t: TestContext, opts: {
  note: (id: string) => Promise<Note>;
  noteStamp: (id: string) => Promise<{ updated: string }>;
  updateNote: (id: string, patch: object) => Promise<Note>;
}) {
  const dom = new JSDOM("<main></main>", { url: "https://example.test/", pretendToBeVisual: true });
  const prev = Object.getOwnPropertyDescriptors(globalThis);
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    CustomEvent: dom.window.CustomEvent,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  Object.assign(globalThis, globals);
  const { createRoot } = await import("react-dom/client");
  const box = dom.window.document.body.appendChild(dom.window.document.createElement("div"));
  const root = createRoot(box);
  t.after(async () => {
    await act(() => root.unmount());
    box.remove();
    dom.window.close();
    for (const k of Object.keys(globals)) {
      if (prev[k]) Object.defineProperty(globalThis, k, prev[k]);
      else Reflect.deleteProperty(globalThis, k);
    }
  });

  const bundle = await rolldown({
    input: join(webSrc, "editor/database-events.ts"),
    makeAbsoluteExternalsRelative: false,
    external: (id) => id.startsWith("@/") || id.startsWith("react") || id === "sonner",
  });
  const { output } = await bundle.generate({ format: "cjs", codeSplitting: false });
  await bundle.close();

  const shell: Record<string, unknown> = {
    api: opts,
    ApiError,
    draftRecoveryActions,
    missingEditorTarget,
    isLocal: () => true,
    guardLocalSave: () => () => {},
    toast: { error: () => 1, dismiss() {}, success() {} },
    navigate() {},
    t: String,
  };
  const quiet = new Proxy(shell, {
    get: (all, name) => (name in all ? all[name as string] : name === "__esModule" ? true : () => null),
    has: () => true,
  });
  const mod: any = {};
  Function("exports", "require", "setInterval", "clearInterval", output[0].code)(
    mod,
    (id: string) => (id.startsWith("react") ? require(id) : quiet),
    () => 0,
    () => {},
  );
  return { mod, dom, root };
}

test("P1-3: database editor merges external 409 conflicts and retries (capped at 3 attempts)", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const app = createApp(e);
  const statuses: number[] = [];
  let force409 = false;
  const { mod, root } = await loadDatabaseEvents(t, {
    async updateNote(id, patch) {
      if (force409) {
        statuses.push(409);
        throw new ApiError("conflict", 409);
      }
      const res = await app.request("/api/notes/" + encodeURIComponent(id), {
        method: "PATCH",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(patch),
      });
      statuses.push(res.status);
      const body = await res.json();
      if (!res.ok) throw new ApiError(body.error, res.status);
      return body as Note;
    },
    note: async (id) => e.notes.get(id) as Note,
    noteStamp: async (id) => e.notes.stamp(id),
  });

  const initial = e.notes.create({ kind: "database", database: addRow(emptyDatabase(), { id: "base-row" }) }) as Note;
  let draft: any;
  const Probe = ({ note }: { note: Note }) => {
    draft = mod.useDatabaseDraft(note);
    return null;
  };
  await act(async () => root.render(createElement(Probe, { note: initial })));

  // External edit commits on the server before our local edit flushes.
  await new Promise((r) => setTimeout(r, 5));
  e.notes.update(initial.id, { database: addRow(initial.database!, { id: "external-row" }) });

  await act(async () => {
    draft.change({ database: addRow(draft.note.database!, { id: "local-row" }) }, { immediate: false });
    const first = await draft.flush();
    assert.equal(first, false, "initial external 409 preserves optimistic-concurrency error state");
  });
  assert.deepEqual(statuses, [409]);
  assert.ok(draft.error);
  await act(async () => {
    const ok = await draft.mergeRetry();
    assert.equal(ok, true, "mergeRetry should rebase external edits and succeed on retry");
  });
  assert.deepEqual(statuses, [409, 409, 200], "Retry should 3-way merge external edits and succeed");
  const mergedRows = (e.notes.get(initial.id).database as DatabaseDoc).rows.map((r) => r.id).sort();
  assert.deepEqual(mergedRows, ["base-row", "external-row", "local-row"]);
  assert.equal(draft.error, undefined);

  // Retry cap: if 409 keeps occurring externally, stop after 3 retries and enter error state.
  statuses.length = 0;
  force409 = true;
  let bump = 0;
  await act(async () => {
    // Advance server updated on each external edit so rebase succeeds each retry until cap is reached.
    const baseNote = e.notes.get(initial.id) as Note;
    draft.change({ database: addRow(baseNote.database!, { id: "local-2" }) }, { immediate: false });
    const origGet = e.notes.get.bind(e.notes);
    t.mock.method(e.notes, "get", (id: string) => {
      const n = origGet(id);
      return { ...n, updated: new Date(Date.now() + 10_000 + ++bump * 1000).toISOString() };
    });
    const ok = await draft.mergeRetry();
    assert.equal(ok, false);
  });
  assert.deepEqual(statuses, [409, 409, 409, 409], "1 initial attempt + 3 conflict retries = 4 total attempts");
  assert.ok(draft.error, "draft must enter error state after exhausting 3 conflict retries");
});

test("P1-4: database editor detects backwards mtime restores on local fs: databases", async (t) => {
  const dir = makeTempDir(t);
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const f = e.folders.open(dir);
  const rootId = fsId(f.id, "");
  const created = e.folders.create(rootId, { title: "LocalDB", kind: "database", database: addRow(emptyDatabase(), { id: "v1" }) });
  const path = e.folders.pathOf(created.id);
  const v1Text = readFileSync(path, "utf8");
  const tOld = new Date("2026-01-01T10:00:00.000Z");
  const tNew = new Date("2026-01-01T10:05:00.000Z");

  // Save a newer version with tNew.
  e.folders.writePage(created.id, { database: addRow(created.database!, { id: "v2" }) });
  utimesSync(path, tNew, tNew);
  const newer = e.folders.get(created.id) as Note;

  const { mod, dom, root } = await loadDatabaseEvents(t, {
    updateNote: async (id, patch) => e.folders.writePage(id, patch as any) as Note,
    note: async (id) => e.folders.get(id) as Note,
    noteStamp: async (id) => ({ updated: e.folders.get(id).updated }),
  });

  let draft: any;
  const Probe = ({ note }: { note: Note }) => {
    draft = mod.useDatabaseDraft(note);
    return null;
  };
  await act(async () => root.render(createElement(Probe, { note: newer })));
  assert.deepEqual(draft.note.database.rows.map((r: any) => r.id), ["v1", "v2"]);

  // Restore older backup on disk with a strictly OLDER mtime.
  writeFileSync(path, v1Text, "utf8");
  utimesSync(path, tOld, tOld);

  // Focusing the window triggers the stamp poll; noteChanged(id, older, newer) must detect the restore.
  await act(async () => {
    dom.window.dispatchEvent(new dom.window.Event("focus"));
    await new Promise((r) => setTimeout(r, 20));
  });
  assert.deepEqual(draft.note.database.rows.map((r: any) => r.id), ["v1"], "backwards mtime restore must refresh local fs: database");
  assert.equal(draft.note.updated, tOld.toISOString());
});

// ------------------------------------------------------------------ P1-5: Mounted & detached full-page recovery (404/409)

test("P1-5: mounted and detached full-page drafts expose Retry, Copy, Save as new note, and Discard", async (t) => {
  const dom = new JSDOM("<main></main>", { url: "https://example.test/", pretendToBeVisual: true });
  const prev = Object.getOwnPropertyDescriptors(globalThis);
  const globals: Record<string, unknown> = {
    window: dom.window,
    document: dom.window.document,
    IS_REACT_ACT_ENVIRONMENT: true,
    ...Object.fromEntries(
      ["Node", "NodeFilter", "HTMLElement", "HTMLInputElement", "MutationObserver", "CustomEvent", "getComputedStyle"].map((k) => [k, (dom.window as any)[k]]),
    ),
  };
  Object.assign(globalThis, globals);
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(dom.window.document.querySelector("main")!);
  t.after(async () => {
    await act(() => root.unmount());
    dom.window.close();
    for (const k of Object.keys(globals)) {
      if (prev[k]) Object.defineProperty(globalThis, k, prev[k]);
      else Reflect.deleteProperty(globalThis, k);
    }
  });

  const coordinatorPath = "../web/src/pages/notes/note-write-coordinator.ts";
  const { createNoteWriteCoordinator } = await import(coordinatorPath);
  const { AlertDialog } = await import("radix-ui");
  const savedCopies: { kind: string; title: string; content?: string | null }[] = [];
  const discarded: string[] = [];
  let attempts = 0;
  let copied = "";

  const writes = createNoteWriteCoordinator({
    save: async () => {
      attempts++;
      throw new ApiError("conflict", 409);
    },
    saveAsNew: async (note: Note, _draft: unknown, kind?: string) => {
      savedCopies.push({ kind: kind ?? "page", title: note.title, content: note.content });
    },
  });

  // Compile MountedDraftRecovery and DraftRecovery with test bindings.
  const barSrc = readFileSync(join(webSrc, "pages/notes/draft-recovery-bar.tsx"), "utf8");
  const barBody = barSrc.slice(barSrc.indexOf("export function saveAsNewLabel(")).replace(/^export /gm, "");
  const barJs = transformSync("draft-recovery-bar.tsx", barBody, { lang: "tsx", jsx: { runtime: "classic" } }).code;
  const notesSrc = readFileSync(join(webSrc, "pages/notes.tsx"), "utf8");
  const detachedBody = notesSrc.slice(notesSrc.indexOf("function DraftRecovery("), notesSrc.indexOf("export function NotesPage("));
  const detachedJs = transformSync("notes.tsx", detachedBody, { lang: "tsx", jsx: { runtime: "classic" } }).code;

  const commonBindings = {
    React,
    useSyncExternalStore: React.useSyncExternalStore,
    notebookWrites: writes,
    Action: "button",
    AlertDialog: AlertDialog.Root,
    AlertDialogTrigger: AlertDialog.Trigger,
    AlertDialogContent: AlertDialog.Content,
    AlertDialogHeader: "header",
    AlertDialogTitle: AlertDialog.Title,
    AlertDialogDescription: AlertDialog.Description,
    AlertDialogFooter: "footer",
    AlertDialogCancel: AlertDialog.Cancel,
    AlertDialogAction: AlertDialog.Action,
    tr: (key: string) => key,
    toast: { success() {}, error: (m: string) => assert.fail(`unexpected toast error: ${m}`) },
    navigator: { clipboard: { writeText: async (text: string) => { copied = text; } } },
  };
  const MountedRecovery = Function(...Object.keys(commonBindings), barJs + "\nreturn MountedDraftRecovery")(...Object.values(commonBindings));
  const DetachedRecovery = Function(...Object.keys(commonBindings), detachedJs + "\nreturn DraftRecovery")(...Object.values(commonBindings));

  const click = async (label: string) => {
    const btn = [...dom.window.document.querySelectorAll("button")].find((el) => el.textContent?.includes(label));
    assert.ok(btn, `button containing "${label}" not found in: ${dom.window.document.body.textContent}`);
    await act(async () => btn.click());
  };

  // 1) Mounted full-page web note hitting 409 exposes Retry, Copy, Save as new web note, and Discard.
  const client = { changed() {}, onSaved() {}, getHooks: () => undefined, onDiscard: (id: string) => discarded.push(id) };
  const detachWeb = writes.attach("web1", client);
  writes.queue("web1", { content: "<h1>Unsaved widget</h1>" }, client, { id: "web1", kind: "web", title: "My Widget", content: "<h1>Old</h1>" } as Note);
  await writes.flushTarget("web1");

  // Mounted contract: failedDetachedDrafts stays empty and 1-arg discardFailed stays false, while failedDraft is populated!
  assert.deepEqual(writes.failedDetachedDrafts(), []);
  assert.equal(writes.discardFailed("web1"), false);
  assert.ok(writes.failedDraft("web1"));

  await act(() => root.render(createElement(MountedRecovery, { noteId: "web1", writes })));
  assert.ok(dom.window.document.querySelector("[data-mounted-draft-recovery]"));
  await click("notes.database.copy");
  assert.equal(copied, "<h1>Unsaved widget</h1>");
  const beforeRetry = attempts;
  await click("notes.database.retry");
  assert.equal(attempts, beforeRetry + 1);
  // Save as a new web note persists the recovered content and clears the failed draft.
  await click("notes.editor.portal.saveDraft");
  assert.deepEqual(savedCopies, [{ kind: "web", title: "My Widget", content: "<h1>Unsaved widget</h1>" }]);
  assert.equal(writes.has("web1"), false);
  assert.deepEqual(discarded, ["web1"]);
  assert.equal(dom.window.document.querySelector("[data-mounted-draft-recovery]"), null);
  detachWeb();

  // 2) Mounted full-page note Discard requires confirmation and clears the draft via allowMounted.
  const detachPage = writes.attach("p1", client);
  writes.queue("p1", { title: "Lost Page" }, client, { id: "p1", kind: "page", title: "Old" } as Note);
  await writes.flushTarget("p1");
  await act(() => root.render(createElement(MountedRecovery, { noteId: "p1", writes })));
  await click("editor.common.discard");
  await click("notes.common.cancel");
  assert.equal(writes.has("p1"), true);
  await click("editor.common.discard");
  await click("compose.discardAction");
  assert.equal(writes.has("p1"), false);
  assert.equal(dom.window.document.querySelector("[data-mounted-draft-recovery]"), null);
  detachPage();

  // 3) Detached full-page note in DraftRecovery also exposes Save as new note.
  const detachFile = writes.attach("f1", client);
  writes.queue("f1", { content: "print(42)" }, client, { id: "f1", kind: "file", title: "script.py", content: "" } as Note);
  detachFile();
  await writes.writing("f1");
  await act(() => root.render(createElement(DetachedRecovery)));
  assert.ok(dom.window.document.querySelector("[data-draft-recovery]"));
  await click("notes.newFile.title");
  assert.deepEqual(savedCopies.at(-1), { kind: "file", title: "script.py", content: "print(42)" });
  assert.equal(writes.has("f1"), false);
  assert.equal(dom.window.document.querySelector("[data-draft-recovery]"), null);
});

// ------------------------------------------------------------------ P1-6: Stored XSS in docToHtml

test("P1-6: docToHtml allowlists safe URL schemes and blocks javascript:/data:/vbscript: URIs", () => {
  const html = docToHtml({
    type: "doc",
    content: [
      { type: "notePdf", attrs: { src: "javascript:alert(1)", name: "Evil PDF" } },
      { type: "notePdf", attrs: { src: "  JAVASCRIPT:alert(2)", name: "Whitespace Evil" } },
      { type: "notePdf", attrs: { src: "/media/files/safe.pdf", name: "Safe PDF" } },
      { type: "noteVideo", attrs: { src: "javascript:alert(3)" } },
      { type: "noteVideo", attrs: { src: "data:text/html,<script>alert(4)</script>" } },
      { type: "noteVideo", attrs: { src: "https://example.com/clip.mp4" } },
      { type: "image", attrs: { src: "javascript:alert(5)", alt: "bad" } },
      { type: "image", attrs: { src: "vbscript:msgbox(6)", alt: "bad2" } },
      { type: "image", attrs: { src: "file:///etc/passwd", alt: "local" } },
      { type: "image", attrs: { src: "/media/files/pic.png", alt: "good" } },
      {
        type: "paragraph",
        content: [
          { type: "text", text: "badlink", marks: [{ type: "link", attrs: { href: "javascript:alert(7)" } }] },
          { type: "text", text: "goodlink", marks: [{ type: "link", attrs: { href: "https://example.com/ok" } }] },
        ],
      },
    ],
  });

  assert.doesNotMatch(html, /javascript:/i);
  assert.doesNotMatch(html, /vbscript:/i);
  assert.doesNotMatch(html, /data:text\/html/i);
  assert.doesNotMatch(html, /file:\/\//i);
  assert.match(html, /<a href="\/media\/files\/safe\.pdf">Safe PDF<\/a>/);
  assert.match(html, /<video src="https:\/\/example\.com\/clip\.mp4" controls><\/video>/);
  assert.match(html, /<img src="\/media\/files\/pic\.png" alt="good">/);
  assert.match(html, /<a href="https:\/\/example\.com\/ok">goodlink<\/a>/);
});

// ------------------------------------------------------------------ P2 Bundle

test("P2-6a: dangling symlinks return 409 on createFile and advance suffix with unique: true", async (t) => {
  const dir = makeTempDir(t);
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const f = e.folders.open(dir);
  const rootId = fsId(f.id, "");

  symlinkSync(join(dir, "does-not-exist.md"), join(dir, "broken.md"));
  assert.throws(
    () => e.folders.create(rootId, { title: "broken.md", kind: "file", content: "hi" }),
    (err: unknown) => err instanceof EtudeError && err.status === 409,
    "dangling symlink must produce 409 instead of raw EEXIST 500",
  );
  const unique = e.folders.create(rootId, { title: "broken.md", kind: "file", content: "hi", unique: true });
  assert.equal(unique.local.name, "broken 1.md");
  assert.ok(statSync(e.folders.pathOf(unique.id)).isFile());
});

test("P2-6b: resolveLink strips alias and fragment before decodeURIComponent so C%23%20notes.md resolves", async (t) => {
  const dir = makeTempDir(t);
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  writeFileSync(join(dir, "index.md"), "");
  writeFileSync(join(dir, "C# notes.md"), "# C#");
  writeFileSync(join(dir, "100% done.md"), "# 100%");
  const f = e.folders.open(dir);
  const from = fsId(f.id, "index.md");

  assert.equal(await e.folders.resolveLink(from, "C%23%20notes.md"), fsId(f.id, "C# notes.md"));
  assert.equal(await e.folders.resolveLink(from, "C%23%20notes.md#Generics"), fsId(f.id, "C# notes.md"));
  assert.equal(await e.folders.resolveLink(from, "C%23%20notes.md|C sharp"), fsId(f.id, "C# notes.md"));
  assert.equal(await e.folders.resolveLink(from, "100% done.md"), fsId(f.id, "100% done.md"));
});

test("P2-6c: doc-merge strips common prefix/suffix and handles huge divergent slices without OOM", () => {
  const base = Array.from({ length: 5000 }, (_, i) => `line-${i}`);
  const mine = [...base];
  mine[2500] = "mine-edit";
  const theirs = [...base];
  theirs[2505] = "theirs-edit";
  const t0 = performance.now();
  const res = merge3(base, mine, theirs);
  const elapsed = performance.now() - t0;
  assert.equal(res.conflicts, 0);
  assert.equal(res.result[2500], "mine-edit");
  assert.equal(res.result[2505], "theirs-edit");
  assert.ok(elapsed < 500, `prefix/suffix stripped merge took ${elapsed.toFixed(1)}ms`);

  // > 2000x2000 remaining slice after stripping prefix/suffix must fall back cleanly without OOM.
  const hugeBase = Array.from({ length: 2400 }, (_, i) => `u-${i}`);
  const hugeMine = ["m-head", ...hugeBase.slice(1, -1), "m-tail"];
  const hugeTheirs = ["t-head", ...hugeBase.slice(1, -1), "t-tail"];
  const hugeRes = merge3(hugeBase, hugeMine, hugeTheirs);
  assert.equal(hugeRes.result.includes("u-1200"), true);
  assert.equal(hugeRes.result.includes("m-head"), true);
  assert.equal(hugeRes.result.includes("t-head"), true);
  assert.equal(hugeRes.result.includes("m-tail"), true);
  assert.equal(hugeRes.result.includes("t-tail"), true);
});

test("P2-6d: kanban.css expands .kb-colmenu hit area to >= 44x44px on phone", () => {
  const css = readFileSync(join(webSrc, "styles/kanban.css"), "utf8");
  assert.match(css, /\[data-device="phone"\]\s+\.kb-colmenu\s*\{\s*position:\s*relative;/);
  assert.match(css, /\[data-device="phone"\]\s+\.kb-colmenu::after\s*\{[^}]*inset:\s*-9px/);
});
