import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import createDOMPurify from "dompurify";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { rolldown } from "rolldown";
import { transformSync } from "rolldown/experimental";
import { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import TaskList from "@tiptap/extension-task-list";
import { NoteTaskItem } from "../web/src/editor/note-task-item.ts";
import { NoteSaver } from "../web/src/lib/note-saver.ts";
import { buildDrawerChatGroups } from "../web/src/lib/chat-groups.ts";
import { chartSpec, chartTicks, richSegments } from "../web/src/lib/agent-rich.ts";
import { renderMarkdown } from "../web/src/lib/render-markdown.ts";
import { merge3 } from "../src/core/doc-merge.ts";
import { CalendarStore } from "../src/core/calendar.ts";
import { Db } from "../src/core/db.ts";

process.env.TZ = "America/New_York";
const calendarPath = "../web/src/pages/calendar/calendar-utils.ts";
const calendar = await import(calendarPath);
const noop = () => {};
const dom = new JSDOM("<!doctype html><main></main>", { url: "https://example.test/" });
const { window } = dom;
Object.assign(globalThis, {
  window, document: window.document, location: window.location, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
  getComputedStyle: window.getComputedStyle, requestAnimationFrame: noop, cancelAnimationFrame: noop,
});
test.after(() => window.close());

// Exercise the UI callbacks with controlled transports, without starting a browser or a collection.
function webFunction(file: string, name: string, end: string | null, deps: Record<string, unknown> = {}) {
  const source = readFileSync(new URL("../web/src/" + file, import.meta.url), "utf8");
  const start = source.indexOf("function " + name + "(");
  const stop = end === null ? source.length : source.indexOf(end, start);
  assert.ok(start >= 0 && stop > start, name);
  const code = source.slice(start - (source.slice(start - 6, start) === "async " ? 6 : 0), stop);
  const js = transformSync(file, code, { lang: "tsx", jsx: { runtime: "classic" } }).code;
  const bindings = { React, ...Object.fromEntries(Object.entries(React).filter(([k]) => k.startsWith("use"))), ...deps };
  return Function(...Object.keys(bindings), js + "\nreturn " + name)(...Object.values(bindings));
}

type Patch = { content?: string; doc?: string; scene?: string };
test("syncing the selected note URL on return from another screen preserves the restored viewport", () => {
  const viewport = {
    scrollX: 0, scrollY: 5304,
    scrollTo({ top }: { top: number }) { this.scrollY = top; },
  };
  const sync = webFunction("pages/notes.tsx", "syncNotebookUrl", "const IMAGE =", {
    window: viewport, navigate: (path: string) => {
      assert.equal(path, "/notes?id=a%2Fb");
      viewport.scrollY = 0;
    },
  });
  sync("a/b");
  assert.equal(viewport.scrollY, 5304);
});

test("a full flush during a failed write's handover still saves the last keystroke", async () => {
  const first = Promise.withResolvers<null>();
  const second = Promise.withResolvers<null>();
  const writes: unknown[] = [];
  const saver = new NoteSaver<never, Patch>({
    save: (id, patch, options) => {
      writes.push([id, patch.content, !!options?.keepalive]);
      return writes.length === 1 ? first.promise : second.promise;
    },
  });
  saver.setTarget("a");
  saver.queue({ content: "old" });
  const writing = saver.flush();
  saver.queue({ content: "background" }, "b");
  first.reject(new Error("offline"));
  await new Promise<void>((resolve) => setImmediate(resolve));
  saver.queue({ content: "new" });
  const closing = saver.dispose();
  second.resolve(null);
  await Promise.all([writing, closing]);
  assert.deepEqual(writes, [["a", "old", false], ["b", "background", false], ["a", "new", true]]);
  assert.equal(saver.busy(), false);
});

test("edits during a conflict read survive a tab switch and a three-way file merge", async () => {
  const reading = Promise.withResolvers<void>();
  const fetched = Promise.withResolvers<string>();
  let written = "";
  const saver = new NoteSaver<never, Patch>({
    save: async () => { throw Object.assign(new Error("changed"), { status: 409 }); },
    getHooks: () => ({
      fileConflict: async (_, patch, absorbLatest) => {
        reading.resolve();
        const external = await fetched.promise;
        absorbLatest();
        written = merge3(["old", "middle", "end"], patch.content!.split("\n"), external.split("\n")).result.join("\n");
        return null;
      },
    }),
  });
  saver.setTarget("file");
  saver.queue({ content: "edited\nmiddle\nend" });
  const job = saver.flush();
  await reading.promise;
  saver.queue({ content: "latest\nmiddle\nend" });
  saver.setTarget("next");
  fetched.resolve("old\nmiddle\nexternal");
  await job;
  assert.equal(written, "latest\nmiddle\nexternal");
  assert.equal(saver.busy(), false);
});

test("an image finishing after pane teardown saves only the latest canvas snapshot", async () => {
  const writes: unknown[] = [];
  const saver = new NoteSaver<never, Patch>({
    save: async (id, patch, opts) => { writes.push([id, patch.scene, opts?.keepalive]); return null; },
  });
  saver.setTarget("board");
  const upload = Promise.withResolvers<string>();
  const useSceneSaver = webFunction("editor/canvas-board.tsx", "useSceneSaver", "export interface CanvasBoardProps", {
    uploading: new Map(), storePicture: () => upload.promise,
  });
  const root = createRoot(window.document.querySelector("main")!);
  let change: (scene: unknown) => void;
  function Board() {
    change = useSceneSaver(null, (scene: any) => saver.queue({ scene: scene.elements[0].version }, "board"), "board");
    return null;
  }
  await act(() => root.render(React.createElement(Board)));
  const files = { pic: { dataURL: "data:,pic", mimeType: "image/png" } };
  const draw = (version: number) => change({ elements: [{ type: "image", id: "x", fileId: "pic", version }], appState: {}, files });
  draw(1);
  await Promise.resolve();
  draw(2);
  await act(() => root.unmount());
  await saver.dispose();
  saver.queue({ content: "stale" }, "board");
  upload.resolve("pic.png");
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(writes, [["board", 2, true]]);
});

test("an unrelated canvas edit survives a failed image upload without retrying on mouse movement", async () => {
  const writes: object[] = [];
  let attempts = 0;
  const useSceneSaver = webFunction("editor/canvas-board.tsx", "useSceneSaver", "export interface CanvasBoardProps", {
    uploading: new Map(), storePicture: async () => { attempts++; throw new Error("offline"); },
    toast: { error: noop }, t: String,
  });
  const root = createRoot(window.document.querySelector("main")!);
  let change!: (scene: object) => void;
  function Board() {
    change = useSceneSaver(null, (scene: any) => writes.push(scene.elements[0]), "b");
    return null;
  }
  await act(() => root.render(React.createElement(Board)));
  const box = { id: "a", type: "rectangle", version: 2 };
  const scene = { elements: [box, { id: "x", type: "image", fileId: "pic" }], appState: {}, files: { pic: { dataURL: "data:,x" } } };
  change(scene);
  await new Promise<void>((resolve) => setImmediate(resolve));
  change(scene);
  await act(() => root.unmount());
  assert.equal(attempts, 1);
  assert.deepEqual(writes, [box]);
});

test("closing an HTML block before the preview timer fires keeps the final edit", async () => {
  const root = createRoot(window.document.querySelector("main")!);
  let edit!: (html: string) => void;
  const Html = webFunction("editor/note-embed.tsx", "HtmlView", "export function videoPlayer", {
    NodeViewWrapper: "div", Code2: "i", RotateCw: "i", FullButton: () => null, WidgetFrame: () => null,
    useI18n: () => ({ t: String }), useResizable: () => ({}), useWidgetRoom: () => ({}), cn: noop, STARTER: "",
    AnyCodeEditor: (props: any) => { edit = props.onChange; return null; },
  });
  const attrs = { html: "" };
  await act(() => root.render(React.createElement(Html, {
    node: { attrs }, editor: { isEditable: true }, updateAttributes: (patch: object) => Object.assign(attrs, patch),
  })));
  await act(() => { edit("<p>last</p>"); root.unmount(); });
  assert.equal(attrs.html, "<p>last</p>");
});

test("a PDF page releases its offscreen bitmap, retains searchable text and repaints on return", async () => {
  const main = window.document.querySelector("main")!;
  const root = createRoot(main);
  let visibility!: (v: boolean) => void;
  const Page = webFunction("editor/note-embed.tsx", "PdfPage", "const pdfMetaCache", {
    IntersectionObserver: class {
      constructor(cb: (entries: { isIntersecting: boolean }[]) => void) { visibility = (v) => cb([{ isIntersecting: v }]); }
      observe() {}
      disconnect() {}
    },
  });
  const doc = { getPage: async () => ({
    getViewport: () => ({ width: 42, height: 60 }), render: () => ({ promise: Promise.resolve() }), streamTextContent: noop,
  }) };
  const pdfjs = { TextLayer: class {
    constructor({ container }: { container: HTMLElement }) { container.textContent = "page"; }
    async render() {}
  } };
  await act(() => root.render(React.createElement(Page, { doc, pdfjs, n: 1, scale: 1, ratio: 1.4 })));
  try {
    await act(async () => visibility(true));
    const first = main.querySelector("canvas")!;
    assert.equal(first.width, 42);
    await act(async () => visibility(false));
    assert.equal(first.width, 0);
    assert.equal(main.querySelector("canvas"), null);
    assert.equal(main.textContent, "page");
    await act(async () => visibility(true));
    assert.equal(main.querySelector("canvas")!.width, 42);
  } finally {
    await act(() => root.unmount());
  }
});

test("task controls reflect partial and read-only state after editing", async () => {
  const editor = new Editor({
    element: window.document.body.appendChild(window.document.createElement("div")),
    extensions: [StarterKit, TaskList, NoteTaskItem],
    content: { type: "doc", content: [{ type: "taskList", content: [{ type: "taskItem", content: [{ type: "paragraph" }] }] }] },
  });
  try {
    const box = editor.view.dom.querySelector("input")!;
    box.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true, altKey: true }));
    await Promise.resolve();
    assert.equal(box.indeterminate, true);
    box.click();
    assert.equal(box.checked, true);
    editor.setEditable(false);
    box.click();
    assert.equal(box.getAttribute("aria-checked"), "true");
    assert.equal(box.checked, true);
  } finally {
    editor.destroy();
  }
});

test("dropping several images preserves order and respects a mid-upload read-only change", async () => {
  const insertImages = webFunction("editor/note-editor.tsx", "insertImages", "import { Bold", {
    api: { uploadMedia: async (file: File) => ({ url: file.name }) },
  });
  const drawn: string[] = [];
  const editor = {
    isEditable: true, state: { doc: { content: { size: 1 } } },
    chain: () => ({
      focus() { return this; },
      insertContentAt(i: number, nodes: any) {
        drawn.splice(i, 0, ...[nodes].flat().map((node) => node.attrs.src));
        return { run: noop };
      },
    }),
  };
  const files = [{ name: "1.png" }, { name: "2.png" }];
  await insertImages(editor, files, 0);
  const pending = insertImages(editor, files.slice(1), 0);
  editor.isEditable = false;
  await pending;
  assert.deepEqual(drawn, ["1.png", "2.png"]);
});

test("archive undo retains later edits and does not duplicate manually restored cards", () => {
  const restore = webFunction("editor/kanban-board.tsx", "restoreArchive", "export interface KanbanFilter", { clone: structuredClone });
  const original = { id: "a", cards: ["1", "2"] };
  const edited = { columns: [{ id: "b", cards: ["1", "3"] }], archived: ["2", "4"] };
  const next = restore(edited, original, 0);
  assert.deepEqual(next.columns, [{ id: "a", cards: ["2"] }, ...edited.columns]);
  assert.deepEqual(next.archived, ["4"]);
  assert.equal(restore(next, original, 0, "1"), next);
  assert.deepEqual(restore(edited, { id: "b", cards: ["1", "2"] }, 0, "2").columns[0].cards, ["1", "2", "3"]);
});

test("drawer replacement follows focus when two panes are visible", () => {
  const front = webFunction("lib/agent-dock.ts", "frontDockedChat", "// A chat on its way");
  const state = { chats: [{ key: "a" }, { key: "b" }], shown: { a: true, b: true }, focused: "b" };
  assert.equal(front(state).key, "b");
  state.shown.b = false;
  assert.equal(front(state).key, "a");
});

test("fall-back hour subdivision never reorders the conversation history", () => {
  const now = new Date("2025-11-02T06:55:00Z");
  const items = Array.from({ length: 16 }, (_, i) => ({ id: String(i), updated: new Date(+now - i * 420_000).toISOString() }));
  const { groups } = buildDrawerChatGroups({
    now, items, runningIds: new Set(), activeIds: new Set(), visibleLimit: 80, isPinned: () => false,
    labels: { active: "", pinned: "", today: "", yesterday: "", prev7Days: "", older: "" },
    fmt: { weekday: String, month: String, monthDay: String },
  });
  assert.deepEqual(groups.flatMap((g) => g.items), items);
});

test("chart bounds, malformed labels and keyed categories", () => {
  assert.equal(chartSpec('{"x":"day","data":[3]}'), null);
  const chart = chartSpec('{"series":[{"data":{"a":1,"b":2}},{"data":{"b":3,"a":4,"c":5}}]}')!;
  assert.deepEqual(chart.x, ["a", "b", "c"]);
  assert.deepEqual(chart.series[1].data, [4, 3, 5]);
  for (const [lo, hi] of [[0, 12], [-3, 23], [0, 1e-12], [1e16, 1e16], [1e16, 1e16 + 2]]) {
    const ticks = chartTicks(lo, hi);
    assert.ok(ticks.length >= 2 && ticks.length <= 7);
    assert.ok(ticks[0] <= lo && ticks.at(-1)! >= hi);
    assert.ok(ticks.every((v, i) => Number.isFinite(v) && (!i || ticks[i - 1] < v)));
  }
});

test("an empty aside preserves the following text and rich blocks", () => {
  assert.deepEqual(richSegments(':::aside\r\n:::\r\nbody\r\n::answer{}\r\n:::clear\r\nend').map((s) => s.kind), ["md", "answer", "md"]);
});

test("code preserves literal math and escaped markup while the following formula renders", () => {
  const purify = createDOMPurify(window as any);
  for (const code of ["  ```txt\n  $x$\n  ```", "    $x$", "> ```\n> $x$\n> ```", "```js\r\n$x$\r\n```"]) {
    const fragment = JSDOM.fragment(renderMarkdown(code + "\n\n$y$", purify));
    assert.equal(fragment.querySelector("code")?.textContent?.trim(), "$x$");
    assert.equal(fragment.querySelectorAll(".katex").length, 1);
  }
  const literal = JSDOM.fragment(renderMarkdown("    $<b>x</b>$", purify));
  assert.equal(literal.querySelector("code")?.textContent?.trim(), "$<b>x</b>$");
});

test("quick add separates ISO dates from ranges and handles noon and midnight", () => {
  assert.deepEqual(calendar.parseQuickAdd("Review 2026-01-02 09:00-11:00"), {
    title: "Review", dateKey: "2026-01-02", startTime: "09:00", endTime: "11:00", allDay: false, matched: true,
  });
  assert.equal(calendar.parseQuickAdd("Review 11-12pm").startTime, "11:00");
  assert.equal(calendar.parseQuickAdd("Review 23:45").endTime, "00:45");
});

test("calendar drags preserve elapsed time at both clock changes and untouched ambiguous times", () => {
  const event = { startAt: "2026-01-01T10:00:00Z", endAt: "2026-01-01T12:00:00Z" };
  assert.deepEqual(calendar.moveTimedEvent(event, "2026-03-08", 90), { startAt: "2026-03-08T06:30:00.000Z", endAt: "2026-03-08T08:30:00.000Z" });
  assert.deepEqual(calendar.moveTimedEvent(event, "2026-11-01", 90), { startAt: "2026-11-01T05:30:00.000Z", endAt: "2026-11-01T07:30:00.000Z" });
  const original = "2026-11-01T06:30:32.000Z";
  assert.equal(calendar.combineLocalDateTime("2026-11-01", "01:30", original), original);
  assert.deepEqual([...calendar.spanDaysInWindow({ startDay: "2025-01-01", endDay: "2026-03-10" }, { startDay: "2026-03-07", endDay: "2026-03-12" })],
    ["2026-03-07", "2026-03-08", "2026-03-09"]);
});

for (const scope of ["all", "following"] as const) {
  test("a title-only edit retains count and exclusions for scope " + scope, async () => {
    const db = await Db.open(":memory:");
    try {
      const store = new CalendarStore(db);
      const series = store.createEvent({ title: "Old", allDay: true, startAt: "2026-05-01", rrule: "FREQ=DAILY;COUNT=5" });
      if (scope === "all") store.updateEvent(series.id, { title: "Override" }, "this", "2026-05-02");
      store.deleteEvent(series.id, "this", "2026-05-04");
      const list = () => store.listEvents({ start: "2026-05-01", end: "2026-05-10" });
      const occurrence = list()[1];
      const patch = calendar.calendarEditPatch(occurrence, { ...occurrence, title: "New" });
      assert.deepEqual(patch, { title: "New" });
      store.updateEvent(occurrence.id, patch, scope, occurrence.occurrenceKey);
      assert.deepEqual(list().map((ev) => ev.startAt), ["2026-05-01", "2026-05-02", "2026-05-03", "2026-05-05"]);
      assert.deepEqual(calendar.calendarEditPatch(series, { ...series, rrule: null }), { rrule: null });
    } finally {
      db.close();
    }
  });
}

test("a stale chat cannot replace its successor, keep reload blocked, or transfer pending files", async () => {
  const root = createRoot(window.document.querySelector("main")!);
  const conversation = (id: string) => ({ id, messages: [], profile: "p", running: null });
  let busy!: () => boolean;
  let chat: any;
  let follow!: (event: object) => void;
  const transport: Record<string, (...args: any[]) => any> = {
    list: async () => ({ conversations: [] }), models: async () => ({}), controls: async () => ({ controls: [] }),
    get: async (id) => conversation(id),
    follow: async (_, fn, signal) => {
      follow = fn;
      await new Promise((resolve) => signal.addEventListener("abort", resolve));
    },
    send: async (id, _, fn) => fn({ type: "start", turnId: "t", conversation: conversation(id), userMessage: { id: 1 } }),
    upload: async (id, file) => ({ id: file.name, conversationId: id }),
    confirm: async () => { throw new Error("offline"); },
    remove: async () => { throw new Error("offline"); },
  };
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/components/agent/use-agent-chat.ts", import.meta.url)),
    external: (id) => id === "react" || id === "sonner" || id.startsWith("@/") || id === "./helpers",
  });
  const { output } = await bundle.generate({ format: "cjs" });
  await bundle.close();
  const services: Record<string, unknown> = {
    agentApi: transport, usePhone: noop, useAgentProfiles: noop, useAiConsent: () => ({}),
    profileFrom: () => ({ brain: { kind: "model" }, available: true, id: "p" }), readRecentFolders: () => [],
    useAgentReadiness: () => ({ status: "ready" }), permissionStore: { subscribe: noop, get: () => "" },
    holdReload: (check: () => boolean) => { busy = check; }, btwQuestion: () => null,
    peekAsked: noop, peekAskedPrefill: noop, t: String, appPath: noop, currentView: noop,
    location: window.location, toast: Object.assign(() => {}, { error: noop }), agentKeptSession: noop, asksAiConsent: () => false,
    SYNC_RECEIVED_EVENT: "etude:sync-received", REMOTE_AGENT_EVENT: "etude:remote-agent",
    isRemoteAgentConnected: () => false, remoteAgentNow: () => ({ status: "idle", connected: false, host: null }),
    isLocal: () => false, isPhone: () => false, autoSync: noop, setActivePhoneConvId: noop, setLocalRunningConv: noop,
    announceChat: noop, refreshPage: noop, refreshTheme: noop, notifyEtudeAiQuotaExhausted: noop, formatQuotedMessage: (q: string, msg: string) => `${q}\n${msg}`,
    pageLabel: () => "", folderBase: (p: string) => p, CONV_KEY: "etude.agent.conv", WITH_KEY: "etude.agent.with", tabKey: () => "tab",
  };
  const exportsObj: Record<string, unknown> = {};
  const mod = { exports: exportsObj };
  Function("require", "exports", "module", output[0].code)((id: string) => id === "react" ? React : services, exportsObj, mod);
  const useChat = (mod.exports as { useAgentChat: (opts: unknown) => any }).useAgentChat;
  function Panel() {
    chat = useChat({ store: { get: () => null, set: noop }, lastWith: false, takeAsk: false, onClose: noop, onChanged: noop, active: false });
    return null;
  }
  await act(async () => root.render(React.createElement(Panel)));
  try {
    await act(() => chat.openConv("a"));
    await act(() => chat.setText("hello"));
    const recovery = Promise.withResolvers<object>();
    transport.get = async (id) => id === "a" ? recovery.promise : conversation(id);
    let sending!: Promise<void>;
    await act(async () => { sending = chat.send(); });
    assert.ok(chat.busy);
    await act(() => chat.openConv("b"));
    assert.equal(chat.busy, false);
    await act(async () => { recovery.resolve(conversation("a")); await sending; });
    assert.equal(chat.conv.id, "b");

    transport.get = async (id) => ({ ...conversation(id), running: "turn" });
    await act(() => chat.openConv("c"));
    assert.ok(busy());
    assert.equal(await chat.answer({ id: "step" }, true), false);
    transport.confirm = async () => {};
    assert.equal(await chat.answer({ id: "step" }, true), true);
    await act(async () => follow({ type: "done", message: { id: 2 } }));
    assert.equal(chat.busy, false);
    assert.equal(busy(), false);

    await act(() => chat.openConv("d"));
    const steering = Promise.withResolvers<object>();
    transport.steer = () => steering.promise;
    await act(() => chat.setText("reply"));
    let steered!: Promise<void>;
    await act(async () => { steered = chat.steer(); });
    await act(() => chat.openConv(null));
    assert.equal(chat.conv, null);
    await act(async () => { steering.resolve({ steered: false }); await steered; });
    assert.equal(chat.text, "");

    const creation = Promise.withResolvers<object>();
    let created = 0;
    let uploads!: Promise<unknown>;
    transport.create = () => { created++; return creation.promise; };
    await act(async () => {
      uploads = Promise.all(["1", "2"].map((name) => chat.addFiles([{ name, size: 1 }])));
    });
    assert.equal(created, 1);
    assert.equal(chat.ready, false);
    await act(async () => { creation.resolve(conversation("e")); await uploads; });
    await act(() => chat.openConv("e"));
    assert.deepEqual(chat.atts.map((a: any) => a.conversationId), ["e", "e"]);
    assert.equal(await chat.removeConv("e"), false);
    assert.equal(chat.conv.id, "e");
    const upload = Promise.withResolvers<object>();
    transport.upload = () => upload.promise;
    await act(async () => { uploads = chat.addFiles([{ name: "3", size: 1 }, { name: "4", size: 1 }]); });
    await act(async () => chat.pickProfile("q"));
    await act(async () => { upload.resolve({ id: "3", conversationId: "e" }); await uploads; });
    assert.equal(chat.atts.length, 0);

    const firstSend = Promise.withResolvers<object>();
    transport.create = () => firstSend.promise;
    transport.send = async (_, __, fn) => fn({ type: "done", message: { id: 3 } });
    await act(() => chat.setText("first"));
    await act(async () => { sending = chat.send(); });
    await act(() => chat.setText("second"));
    await act(async () => { firstSend.resolve(conversation("f")); await sending; });
    assert.equal(chat.text, "second");

    const start = Promise.withResolvers<void>();
    transport.send = () => start.promise;
    transport.upload = async (id, file) => ({ id: file.name, conversationId: id });
    await act(() => chat.addFiles([{ name: "a", size: 1 }]));
    await act(async () => { sending = chat.send(); });
    await act(() => chat.addFiles([{ name: "b", size: 1 }]));
    await act(async () => { start.reject(new Error("offline")); await sending; });
    assert.deepEqual(chat.atts.map((a: any) => a.id), ["a", "b"]);
  } finally {
    await act(() => root.unmount());
  }
});

test("canceling a revised answer preserves the submitted version in storage and in the editor", async () => {
  const main = window.document.querySelector("main")!;
  const root = createRoot(main);
  let edit!: (value: string) => void;
  const Answer = webFunction("components/agent-rich.tsx", "AnswerCard", "function Media(", {
    RichContext: React.createContext({ conv: "c", message: 2, send: noop }), useSend: () => noop,
    sessionStorage: window.sessionStorage, useI18n: () => ({ t: String }), hashStr: () => "h",
    answerSpec: () => ({}), readAnswerState: () => ({ doc: "sent", submitted: true }), docToMarkdown: String,
    Check: "i", SquarePen: "i", Pencil: "i", cn: noop, NO_LINKS: {},
    NoteEditor: (props: any) => { edit = props.onChange; return props.doc; },
  });
  await act(() => root.render(React.createElement(Answer, { body: "" })));
  try {
    await act(() => main.querySelector<HTMLButtonElement>("[data-answer-edit]")!.click());
    await act(() => edit("unsent"));
    const stored = window.sessionStorage.getItem("etude.answer:c:2:h")!;
    assert.deepEqual(JSON.parse(stored), { doc: "sent", submitted: true });
    await act(() => main.querySelector<HTMLButtonElement>(".achat-answer-foot .achat-answer-ghost")!.click());
    assert.equal(main.querySelector(".achat-answer-note")?.textContent, "sent");
  } finally {
    await act(() => root.unmount());
  }
});

test("failed approval re-enables both decisions until a successful reply", async () => {
  const root = createRoot(window.document.querySelector("main")!);
  const useToolAnswer = webFunction("components/agent/message-list.tsx", "useToolAnswer", "export function ConfirmCard");
  let state: any;
  function Approval() {
    state = useToolAnswer({}, async (_: object, allowed: boolean) => !allowed);
    return null;
  }
  await act(() => root.render(React.createElement(Approval)));
  try {
    await act(() => state.answer(true));
    assert.equal(state.sent, false);
    await act(() => state.answer(false));
    assert.equal(state.sent, true);
  } finally {
    await act(() => root.unmount());
  }
});
