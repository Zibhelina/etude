import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { transformSync } from "rolldown/experimental";
import { checkPack } from "../src/cli/pack-check.ts";
import { Etude } from "../src/core/engine.ts";
import { fsId } from "../src/core/folders.ts";
import { noteChanged } from "../web/src/lib/note-revision.ts";
import { createApp } from "../src/server/app.ts";

async function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-cross-"));
  let e: Etude | undefined;
  t.after(() => {
    e?.close();
    rmSync(home, { recursive: true, force: true });
  });
  e = await Etude.open(join(home, "collection.db"), { home });
  return e;
}

test("WASM data_version advances for other writers and stays stable for local writes", async (t) => {
  const { openWasm } = await import("../src/core/sql-wasm.ts");
  const path = join((await collection(t)).home, "shared.db");
  const db = await openWasm(path);
  try {
    db.exec("CREATE TABLE counter (n); INSERT INTO counter VALUES (1)");
    const direct = db.prepare("PRAGMA main.data_version;");
    const version = () => Number((direct.get() as { data_version: number }).data_version);
    const query = db.prepare("SELECT (SELECT data_version FROM pragma_data_version) AS v");
    const initial = version();
    db.exec("INSERT INTO counter VALUES (2)");
    assert.equal(version(), initial);
    const other = await openWasm(path);
    try {
      other.exec("INSERT INTO counter VALUES (3)");
    } finally {
      other.close();
    }
    const changed = version();
    assert.ok(changed > initial);
    assert.equal((query.get() as { v: number }).v, changed);
    assert.deepEqual({ ...db.prepare("SELECT * FROM pragma_data_version()").get() as object }, { data_version: changed });
    assert.equal(version(), changed);
  } finally {
    db.close();
  }
});

test("WASM decodes each column name once per result regardless of row count", async (t) => {
  const { openWasm, loadSqliteWasm } = await import("../src/core/sql-wasm.ts");
  const db = await openWasm(":memory:");
  try {
    db.exec("CREATE TABLE counter (n); INSERT INTO counter VALUES (1), (2), (3)");
    const names = t.mock.method((await loadSqliteWasm()).oo1.Stmt.prototype, "getColumnName");
    const rows = db.prepare("SELECT n AS value, n * 2 AS doubled FROM counter ORDER BY n").all();
    assert.deepEqual(rows.map((row) => ({ ...row as object })), [
      { value: 1, doubled: 2 }, { value: 2, doubled: 4 }, { value: 3, doubled: 6 },
    ]);
    assert.equal(names.mock.callCount(), 2);
  } finally {
    db.close();
  }
});

test("a partial temp write never replaces the original or leaves scratch files", async (t) => {
  const { default: fs } = await import("node:fs");
  const e = await collection(t);
  const dir = join(e.home, "files");
  fs.mkdirSync(dir);
  const folder = e.folders.open(dir);
  const path = join(dir, "note.md");
  fs.writeFileSync(path, "original");
  const write = fs.writeFileSync;
  t.mock.method(fs, "writeFileSync", (...args: Parameters<typeof write>) => {
    if (String(args[0]).endsWith(".etude-tmp")) {
      write(args[0], "part");
      throw Object.assign(new Error("disk full"), { code: "ENOSPC" });
    }
    return write(...args);
  });
  assert.throws(() => e.folders.write(fsId(folder.id, "note.md"), "replacement"), { code: "ENOSPC" });
  assert.equal(fs.readFileSync(path, "utf8"), "original");
  assert.deepEqual(fs.readdirSync(dir), ["note.md"]);
});

test("folder size limits include restored CRLF and BOM and precede native page reads", async (t) => {
  const { default: fs } = await import("node:fs");
  const { MAX_TEXT_BYTES, MAX_NATIVE_BYTES } = await import("../src/core/folders.ts");
  const e = await collection(t);
  const dir = join(e.home, "files");
  fs.mkdirSync(dir);
  const folder = e.folders.open(dir);
  const path = join(dir, "note.md");
  fs.writeFileSync(path, "\uFEFForiginal\r\n");
  const content = "a".repeat(MAX_TEXT_BYTES - 4) + "\n";
  assert.throws(() => e.folders.write(fsId(folder.id, "note.md"), content), { status: 413 });
  assert.equal(fs.readFileSync(path, "utf8"), "\uFEFForiginal\r\n");
  const page = join(dir, "large.etude");
  fs.writeFileSync(page, "");
  fs.truncateSync(page, MAX_NATIVE_BYTES + 1);
  const reads = t.mock.method(fs, "readFileSync");
  const id = fsId(folder.id, "large.etude");
  assert.throws(() => e.folders.write(id, "{}"), { status: 413 });
  assert.throws(() => e.folders.writePage(id, { title: "New" }), { status: 413 });
  assert.equal(reads.mock.callCount(), 0);
});

test("calendar HTTP preserves the explicit fall-back instant and rejects impossible timed dates", async (t) => {
  const app = createApp(await collection(t));
  const events = "/api/calendar/events";
  const post = (input: object) => app.request(events, {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Meeting", ...input }),
  });
  assert.equal((await post({
    startAt: "2026-11-01T06:30:00Z", endAt: "2026-11-01T07:30:00Z", timezone: "America/New_York", rrule: "FREQ=DAILY;COUNT=3",
  })).status, 200);
  const listed = await app.request(events + "?start=2026-11-01T00:00:00Z&end=2026-11-05T00:00:00Z");
  const { events: slots } = await listed.json() as { events: { startAt: string }[] };
  assert.deepEqual(slots.map((slot) => slot.startAt), [1, 2, 3].map((d) => `2026-11-0${d}T06:30:00.000Z`));
  for (const startAt of ["2027-02-29T09:00:00Z", "2027-04-31T09:00:00Z"]) {
    assert.equal((await post({ startAt })).status, 400);
    assert.equal((await post({ startAt: "2027-01-01T09:00:00Z", endAt: startAt })).status, 400);
  }
  assert.equal((await post({ startAt: "2028-02-29T23:00:00-04:00" })).status, 200);
});

test("calendar applies BYSETPOS within complete periods before range, exclusions and COUNT", async (t) => {
  const { calendar } = await collection(t);
  const create = (rrule: string) => calendar.createEvent({ title: "Schedule", startAt: "2027-01-29", rrule });
  const rrule = "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3";
  const series = create(rrule);
  assert.equal(calendar.getEvent(series.id).rrule, rrule);
  const dates = (start: string, end: string) => calendar.listEvents({ start, end }).map((o) => o.startAt);
  assert.deepEqual(dates("2027-01-01", "2027-05-01"), ["2027-01-29", "2027-02-26", "2027-03-31"]);
  assert.deepEqual(dates("2027-02-01", "2027-02-25"), []);
  calendar.deleteEvent(series.id, "this", "2027-02-26");
  assert.deepEqual(dates("2027-01-01", "2027-05-01"), ["2027-01-29", "2027-03-31"]);
  for (const rule of ["BYDAY=MO;BYSETPOS=0", "BYMONTH=1;BYSETPOS=367", "BYSETPOS=1", "BYHOUR=8"]) {
    assert.throws(() => create("FREQ=MONTHLY;" + rule), { status: 400 });
  }
});

test("moving a recurring series shifts skipped and overridden keys across DST", async (t) => {
  const { calendar } = await collection(t);
  const series = calendar.createEvent({
    title: "Daily", startAt: "2026-03-06T14:00:00Z", timezone: "America/New_York", rrule: "FREQ=DAILY;COUNT=4",
  });
  calendar.deleteEvent(series.id, "this", "2026-03-07T14:00:00Z");
  const custom = calendar.updateEvent(series.id, { title: "Custom" }, "this", "2026-03-08T13:00:00Z");
  const shifted = calendar.updateEvent(series.id, { startAt: "2026-03-07T14:00:00Z" }, "all");
  assert.deepEqual(shifted.exdates, ["2026-03-08T13:00:00.000Z"]);
  const slots = calendar.listEvents({ start: "2026-03-05", end: "2026-03-12" });
  assert.deepEqual(slots.map((o) => [o.id, o.startAt]), [
    [series.id, "2026-03-07T14:00:00.000Z"], [custom.id, "2026-03-09T13:00:00.000Z"], [series.id, "2026-03-10T13:00:00.000Z"],
  ]);
  assert.equal(slots[1].occurrenceKey, slots[1].startAt);
});

test("following edits transfer future overrides and exclusions to the new series", async (t) => {
  const { calendar } = await collection(t);
  const series = calendar.createEvent({ title: "Daily", startAt: "2027-01-01", rrule: "FREQ=DAILY;COUNT=6" });
  const edit = (day: string) => calendar.updateEvent(series.id, { title: "Special" }, "this", day);
  const before = edit("2027-01-02");
  edit("2027-01-03");
  const after = edit("2027-01-05");
  calendar.deleteEvent(series.id, "this", "2027-01-04");
  const split = calendar.updateEvent(series.id, { title: "Moved", startAt: "2027-01-04" }, "following", "2027-01-03");
  assert.deepEqual(split.exdates, ["2027-01-05"]);
  const slots = calendar.listEvents({ start: "2027-01-01", end: "2027-01-10" });
  assert.deepEqual(slots.map((o) => [o.id, o.startAt]), [
    [series.id, "2027-01-01"], [before.id, "2027-01-02"], [split.id, "2027-01-04"], [after.id, "2027-01-06"], [split.id, "2027-01-07"],
  ]);
  assert.equal(slots[3].masterId, split.id);
  assert.equal(calendar.getEvent(after.id).uid, split.uid);
});

test("series moves keep adjacent overrides distinct and skip months without the new date", async (t) => {
  const { calendar } = await collection(t);
  const master = calendar.createEvent({ title: "Daily", startAt: "2027-01-01", rrule: "FREQ=DAILY;COUNT=4" });
  calendar.updateEvent(master.id, { title: "Second" }, "this", "2027-01-02");
  calendar.updateEvent(master.id, { title: "Third" }, "this", "2027-01-03");
  calendar.updateEvent(master.id, { startAt: "2027-01-02" }, "all");
  const list = (start: string, end: string) => calendar.listEvents({ start, end }).map((o) => [o.title, o.startAt]);
  assert.deepEqual(list("2027-01-01", "2027-01-10"), [
    ["Daily", "2027-01-02"], ["Second", "2027-01-03"], ["Third", "2027-01-04"], ["Daily", "2027-01-05"],
  ]);

  const monthly = calendar.createEvent({ title: "Monthly", startAt: "2027-01-28", rrule: "FREQ=MONTHLY;COUNT=4" });
  calendar.deleteEvent(monthly.id, "this", "2027-02-28");
  calendar.updateEvent(monthly.id, { title: "Custom" }, "this", "2027-03-28");
  calendar.updateEvent(monthly.id, { startAt: "2027-01-29" }, "all");
  assert.deepEqual(list("2027-01-10", "2027-08-01"), [["Monthly", "2027-01-29"], ["Custom", "2027-04-29"], ["Monthly", "2027-05-29"]]);
  calendar.updateEvent(monthly.id, { startAt: "2027-01-31" }, "all");
  assert.deepEqual(list("2027-01-10", "2027-08-01"), [["Monthly", "2027-01-31"], ["Custom", "2027-05-31"], ["Monthly", "2027-07-31"]]);
});

test("calendar rolls over at the same study-day boundary as Stats in a repeated hour", async (t) => {
  const prior = process.env.TZ;
  process.env.TZ = "Pacific/Chatham";
  t.after(() => { if (prior === undefined) delete process.env.TZ; else process.env.TZ = prior; });
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2025-04-04T00:00:00Z") });
  const e = await collection(t);
  e.updateSettings({ dayStartHour: 3 });
  const due = "2025-04-05T14:05:00.000Z";
  e.upsertItem({ id: "fall", type: "basic", deck: "Facts", fields: { front: "Q", back: "A" } });
  e.db.run("UPDATE cards SET state = 2, due = ? WHERE item_id = 'fall'", due);
  assert.equal(e.studyDay(new Date(due)), "2025-04-06");
  assert.deepEqual(e.stats().forecast[2], { day: "2025-04-06", due: 1 });
  assert.deepEqual(e.calendar.reviewForecast("2025-04-05", "2025-04-06"), { "2025-04-06": 1 });
});

test("calendar excludes always-ready drills from the review forecast", async (t) => {
  const e = await collection(t);
  const { cardIds } = e.createItem({ id: "repeat", type: "basic", deck: "Runs", fields: { front: "Q", back: "A" } });
  e.updateDeck("Runs", { config: { scheduler: "drill", schedulerOptions: { perDay: 0 } } });
  e.rate(cardIds[0], 0);
  const day = e.studyDay();
  assert.equal(e.stats().forecast[0].due, 0);
  assert.equal(e.libraryStats().forecast[0].due, 0);
  assert.deepEqual(e.calendar.reviewForecast(day, day), {});
});

test("note titles truncate without splitting an emoji at the length limit", async (t) => {
  const e = await collection(t);
  const prefix = "a".repeat(299);
  const note = e.notes.create({ title: prefix + "🍎" });
  assert.equal(note.title, prefix);
  const exact = "a".repeat(298) + "🍎";
  assert.equal(e.notes.update(note.id, { title: exact + "b" }).title, exact);
});

test("Deck Home never publishes a private cloze answer from a fresh or cached title", async (t) => {
  const e = await collection(t);
  e.upsertItem({ id: "gap", type: "cloze", deck: "Facts", fields: { text: "A {{secret}}." } });
  e.upsertItem({ id: "plain", type: "basic", deck: "Facts", fields: { front: "Question", back: "secret" } });
  const cards = e.deckHome("Facts").cards;
  assert.doesNotMatch(JSON.stringify(cards), /secret/);
  assert.equal(cards.find((c) => c.itemId === "plain")?.title, "Question");
  e.db.run("UPDATE items SET title = 'stale secret' WHERE id = 'gap'");
  assert.doesNotMatch(JSON.stringify(e.deckHome("Facts").cards), /secret/);
});

test("pack check accepts nested TeX blanks and rejects contradictory single-select choices", () => {
  const check = (type: string, fields: object) => checkPack({ etude: "pack/1", items: [{ id: "item", deck: "Facts", type, fields }] });
  assert.equal(check("cloze", { text: String.raw`Find {{\frac{1}{\sqrt{x}}}}` }).ok, true);
  assert.equal(check("cloze", { text: "No blank" }).ok, false);
  const choices = { prompt: "Select", options: [{ text: "A", correct: true }, { text: "B", correct: true }] };
  assert.equal(check("mcq", choices).ok, true);
  assert.equal(check("mcq", { ...choices, multiple: true }).ok, true);
  assert.equal(check("mcq", { ...choices, multiple: false }).ok, false);
});

const read = (file: string) => readFileSync(new URL("../" + file, import.meta.url), "utf8");

// Execute the UI callbacks with controlled browser state and transports.
function section(file: string, start: string, end?: string) {
  const source = read("web/src/" + file);
  const a = source.indexOf(start);
  const b = end === undefined ? source.length : source.indexOf(end, a + start.length);
  assert.ok(a >= 0 && b > a, file + ": " + start);
  return source.slice(a, b);
}

function evaluate(source: string, result: string, deps: Record<string, unknown> = {}) {
  const js = transformSync("test.tsx", source, { lang: "tsx", jsx: { runtime: "classic" } }).code;
  return Function("React", ...Object.keys(deps), js + "\nreturn " + result)(React, ...Object.values(deps));
}

test("the calendar editor keeps positional recurrence rules on a round trip", async () => {
  const path = "../web/src/pages/calendar/calendar-utils.ts";
  const { rruleToDraft, draftToRRule, describeRRule } = await import(path);
  const rule = "FREQ=MONTHLY;BYDAY=MO,TU,WE,TH,FR;BYSETPOS=-1;COUNT=3";
  assert.equal(draftToRRule(rruleToDraft(rule, "2027-01-29"), true), rule);
  assert.equal(describeRRule(rule, "en-US"), "Last weekday of every month, 3 times");
});

test("card frames never forward held grading keys but allow typing and fresh shortcuts", async (t) => {
  const { window } = new JSDOM("<input>", { runScripts: "outside-only" });
  t.after(() => window.close());
  const messages: string[] = [];
  const src = read("runtime/runtime.js");
  Object.assign(window, { send: (_type: string, data: { key: string }) => messages.push(data.key) });
  window.eval(src.slice(src.indexOf("function isEmptyField("), src.indexOf("function splitResultBlocks(")) + "\nforwardKeys()");
  const body = window.document.body;
  const press = (key: string, repeat: boolean, ctrlKey = false, target: Element = body) =>
    target.dispatchEvent(new window.KeyboardEvent("keydown", { key, repeat, ctrlKey, bubbles: true, cancelable: true }));
  press(" ", false);
  assert.equal(press(" ", true), false);
  assert.equal(press(" ", true, false, body.querySelector("input")!), true);
  body.dataset.mode = "result";
  for (const key of [" ", "Enter", "1", "2", "3", "4"]) press(key, true);
  press("Enter", true, true);
  press("3", false);
  await new Promise((resolve) => window.setTimeout(resolve, 0));
  assert.deepEqual(messages, [" ", "3"]);
});

test("free answers wait for the host to focus the frame, even on a direct Study load", async (t) => {
  const { window } = new JSDOM('<div class="answer-box"></div>', { runScripts: "outside-only" });
  t.after(() => window.close());
  const noop = () => {};
  const editor = { setAriaLabel: noop, setPlaceholder: noop, focus: () => assert.fail("focused before mount") };
  const makeEditor = (_el: Element, opts: { autofocus?: boolean }) => {
    assert.ok(!opts.autofocus);
    return editor;
  };
  const render = window.eval("(async etude => {" + read("types/free/card.js") + "\n})") as (api: object) => Promise<void>;
  for (const input of [undefined, "code", "text", "plain"]) {
    await render({
      view: { input }, mode: "answer", $: (s: string) => window.document.querySelector(s),
      t: String, escape: String, getAnswer: noop, onLocale: noop, onResult: noop, setReady: noop,
      markdownEditor: makeEditor, codeEditor: makeEditor,
    });
    assert.equal(window.document.querySelector("[autofocus]"), null);
  }
  const canFocus = evaluate(section("components/card-frame.tsx", "function canAutoFocusCardFrame(", "export const CardFrame"), "canAutoFocusCardFrame");
  const page = { visibilityState: "visible", hasFocus: () => true };
  const cold = { userActivation: { hasBeenActive: false } };
  assert.equal(canFocus(page, cold, true), true);
  assert.equal(canFocus(page, cold, false), false);
  assert.equal(canFocus({ ...page, visibilityState: "hidden" }, cold, true), false);
});

test("Canvas, PDF, and Folder views render unified desktop topbar nav and omit phone note-back", () => {
  const noop = () => null;
  const context = React.createContext(null);
  const { CanvasView, PdfNoteView, FolderView } = evaluate([
    section("pages/notes/note-topbar.tsx", "function NotebookBack(", "export function NoteBreadcrumbs("),
    section("pages/notes/folder-view.tsx", "function FolderView("),
    section("pages/notes/canvas-view.tsx", "function CanvasView("),
    section("pages/notes/pdf-view.tsx", "function PdfNoteView("),
  ].join("\n"), "({ CanvasView, PdfNoteView, FolderView })", {
    useRef: React.useRef, useMemo: React.useMemo, useContext: React.useContext, useState: React.useState,
    useI18n: () => ({ t: String }), useScheme: noop, useReadOnly: noop, useEtudeSrc: noop, buildCrumbs: noop, crumbsOf: () => [],
    isPhone: () => false, usePhone: () => false, PhoneBackCtx: context, PhoneMoreButton: noop,
    NoteTabsCtx: context, NotePlusCtx: context, NoteDrawerCtx: context, NoteNavCtx: context, ShareCtx: context, display: noop, cn: noop,
    ChevronLeft: noop, ChevronRight: noop, EditedBy: noop, ShareBits: noop, MoreHorizontal: noop, NoteBreadcrumbs: noop, CanvasBoard: noop,
    FolderExplorer: noop, MountedDraftRecovery: noop,
    DropdownMenu: noop, DropdownMenuTrigger: noop, DropdownMenuContent: noop, DropdownMenuItem: noop, Download: noop,
  });
  for (const View of [CanvasView, PdfNoteView]) {
    const render = (onBack?: () => void) => renderToStaticMarkup(React.createElement(View, { note: {}, all: [], onBack }));
    assert.equal(render(noop).match(/aria-label="notes.view.backToNotebookAria"/g)?.length, 1);
    assert.doesNotMatch(render(noop), /note-back/);
    assert.doesNotMatch(render(), /note-nav-btn/);
  }
  const folderMarkup = renderToStaticMarkup(React.createElement(FolderView, { folder: { id: "f1" }, kids: [], onBack: noop, onPick: noop }));
  assert.equal(folderMarkup.match(/aria-label="notes.view.backToNotebookAria"/g)?.length, 1);
  assert.doesNotMatch(folderMarkup, /note-back/);
});

test("Settings only summarizes AI tools as off when the assistant and grading are both off", () => {
  const summary = section("pages/settings.tsx", "const summary: Record<GroupId", "const body =");
  const label = (assistantEnabled: boolean, gradingOff = true) => evaluate(summary, "summary.ai", {
    draft: { ai: { assistantEnabled } }, gradingOff, signedIn: false, dayOk: false, preset: "local", tr: String, themeName: "", saved: {},
  });
  assert.equal(label(true), "shell.nav.agents");
  assert.equal(label(false), "settings.common.off");
  assert.equal(label(false, false), "settings.page.providerSummary.local");
});

test("selecting and dismissing a Deck card updates the URL without resetting the viewport", (t) => {
  const { window } = new JSDOM("", { url: "https://example.test/deck?name=Deck&tab=cards" });
  t.after(() => window.close());
  let y = 1932;
  window.scrollTo = () => { y = 0; };
  const router = section("lib/router.ts", "export function appPath(", "export function useReplaceRoute(").replace(/^export /gm, "");
  const replaceRoute = evaluate(router, "replaceWindowRoute", { BASE: "", window, location: window.location, history: window.history, createContext: React.createContext });
  const open = () => evaluate(section("pages/deck/cards.tsx", "const open = (id: string | null)", "useEffect("), "open", {
    params: new URLSearchParams(window.location.search), setSelected: () => {}, replaceRoute,
  });
  open()("item.1");
  assert.equal(new URL(window.location.href).searchParams.get("item"), "item.1");
  assert.equal(y, 1932);
  open()(null);
  assert.equal(window.location.search, "?name=Deck&tab=cards");
  assert.equal(y, 1932);
  replaceRoute("/deck?name=Other");
  assert.equal(y, 0);
});

test("desktop setup quotes executable paths in shell commands and keeps the raw path in JSON", () => {
  const setup = section("components/settings-desktop.tsx", "function shellPath(", "export function DesktopSection");
  const render = (path: string, platform: string) => {
    const AgentSetup = evaluate(setup, "AgentSetup", {
      desktopApp: () => ({ platform }), useI18n: () => ({ t: String }), Button: () => null, Copy: () => null, rich: () => null,
    });
    const html = renderToStaticMarkup(React.createElement(AgentSetup, { cmd: { path, ours: true } }));
    return [...JSDOM.fragment(html).querySelectorAll("pre")].map((el) => el.textContent);
  };
  const bin = "/Tools/It's $here/etude";
  const [first, second, config, install] = render(bin, "linux");
  const quoted = "'/Tools/It'\\''s $here/etude'";
  assert.equal(first, `claude mcp add etude -- ${quoted} mcp`);
  assert.equal(second, `codex mcp add etude -- ${quoted} mcp`);
  assert.equal(JSON.parse(config).mcpServers.etude.command, bin);
  assert.equal(install, `${quoted} skill install etude-tutor --target claude`);
  const win = "C:\\Program Files\\Etude\\etude.cmd";
  assert.equal(render(win, "win32")[3], `& '${win}' skill install etude-tutor --target claude`);
});

test("restored local notes accept older timestamps without rolling back collection notes or unsaved boards", async () => {
  const older = "2025-01-01T00:00:00Z", newer = "2026-01-01T00:00:00Z";
  const id = "fs:root/board.etude";
  assert.ok(noteChanged(id, older, newer));
  assert.ok(!noteChanged(id, older, older));
  assert.ok(!noteChanged("collection", older, newer));
  assert.ok(noteChanged("collection", newer, older));
  const path = "../web/src/editor/kanban-events.ts";
  const { syncLatestBoard, latestBoard, kanbanChanged, clearLatestBoard } = await import(path);
  const restored = {}, draft = {};
  try {
    assert.ok(syncLatestBoard(id, {}, newer));
    assert.equal(latestBoard(id, older), undefined);
    assert.ok(syncLatestBoard(id, restored, older));
    assert.equal(latestBoard(id), restored);
    kanbanChanged(id, draft, "editor");
    assert.ok(!syncLatestBoard(id, {}, newer));
    assert.equal(latestBoard(id, newer), draft);
  } finally {
    clearLatestBoard(id);
  }
});

test("preview requests preserve commas and URL punctuation in filenames and support legacy ids", async (t) => {
  const e = await collection(t);
  const app = createApp(e);
  const dir = join(e.home, "previews");
  mkdirSync(dir);
  const folder = e.folders.open(dir);
  const name = "one, two & three+.md";
  writeFileSync(join(dir, name), "File contents");
  const id = fsId(folder.id, name);
  const note = e.notes.create({ title: "Page" });
  const previews = evaluate("const api = {" + section("lib/api/notes.ts", "notePreviews:", "notesTutorial:") + "}", "api.notePreviews", {
    call: (_method: string, url: string) => app.request(url),
  });
  const rows = await (await previews([id, note.id])).json();
  assert.equal(rows.length, 2);
  assert.equal(rows.find((r: { id: string }) => r.id === id)?.head, "File contents");
  const legacy = await app.request("/api/notes/previews?ids=" + note.id);
  assert.deepEqual(await legacy.json(), rows.filter((r: { id: string }) => r.id === note.id));
});
