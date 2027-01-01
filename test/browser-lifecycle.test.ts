import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import vm from "node:vm";
import { JSDOM } from "jsdom";
import { rolldown } from "rolldown";
import * as React from "react";
import * as jsx from "react/jsx-runtime";
import { createPortal } from "react-dom";
import type { startCore } from "../src/browser/client.ts";
import { addCard, emptyBoard } from "../src/core/kanban.ts";
import { coursesFor, packageFromHtml } from "../src/core/courses.ts";
import { addRow } from "../src/core/database.ts";
import type { CanvasScene, Note } from "../src/core/notes.ts";
import { backupLocalCollection, guardEditorSave, guardLocalSave, localCore } from "../web/src/lib/local-save.ts";
import type { BrowserArgs, BrowserMethod, BrowserResult, Cloneable, WireArgs } from "../src/browser/protocol.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";

const bundle = await rolldown({
  input: fileURLToPath(new URL("../src/browser/client.ts", import.meta.url)),
  external: ["./native-chatgpt.ts"],
  transform: { define: { "import.meta.url": '"https://example.test/"', "import.meta.env.BASE_URL": '"/"' } },
});
const { output } = await bundle.generate({ format: "cjs" });
await bundle.close();
const start = new vm.Script(output[0].code + "\nexports.startCore()");

type RequestMessage = { id: number; method?: string; args?: unknown[]; http?: { url: string; method: string; body?: ArrayBuffer } };
class MockWorker {
  sent: RequestMessage[] = [];
  stopped = false;
  onmessage?: (event: object) => void;
  onerror?: (event: object) => void;
  postMessage(data: RequestMessage) { this.sent.push(data); }
  terminate() { this.stopped = true; }
  reply(request: RequestMessage, value?: unknown, error?: string) {
    this.onmessage?.({ target: this, data: { id: request.id, ok: !error, value, error } });
  }
  flush() {
    const message = this.sent.findLast((msg) => msg.method === "_flush");
    assert.ok(message);
    return message;
  }
}

interface Core {
  worker: MockWorker | null;
  state: string;
  error: Error | null;
  retryHandoff(): Promise<void>;
  registerBeforeHandoff(fn: () => boolean | { ok: boolean; status?: string } | Promise<never>): () => void;
  call(method: string, ...args: unknown[]): Promise<unknown>;
  fetch(path: string, init?: RequestInit): Promise<Response>;
}

const tick = () => new Promise<void>((resolve) => setImmediate(resolve));
const lifecycleError = (e: unknown) => (e as Error).name === "BrowserCollectionLifecycleError";

// Run the real client in separate window globals, sharing only Web Locks and the broadcast bus.
async function tabs(t: import("node:test").TestContext, RequestClass = Request) {
  const channels = new Set<Channel>();
  class Channel {
    onmessage?: (event: { data: string }) => void;
    constructor() { channels.add(this); }
    postMessage(data: string) {
      for (const other of channels) if (other !== this) other.onmessage?.({ data });
    }
    close() { channels.delete(this); }
  }
  let held = false;
  const queue: (() => void)[] = [];
  type Grant = (lock: object | null) => Promise<void> | undefined;
  const locks = {
    request(name: string, options: Grant | { ifAvailable: boolean }, grant?: Grant) {
      assert.equal(name, "etude-collection");
      const take = typeof options === "function" ? options : grant!;
      if (held && typeof options !== "function" && options.ifAvailable) return Promise.resolve(take(null));
      return new Promise<void>((resolve, reject) => {
        const acquire = () => {
          held = true;
          Promise.resolve(take({ name })).then(resolve, reject).finally(() => {
            held = false;
            queue.shift()?.();
          });
        };
        if (held) queue.push(acquire);
        else acquire();
      });
    },
  };
  const tab = () => {
    const dom = new JSDOM("<body/>", { url: "https://example.test/" });
    t.after(() => dom.window.close());
    const context = vm.createContext({
      document: dom.window.document, navigator: { locks }, location: dom.window.location,
      Blob, Uint8Array, ArrayBuffer, Date, Worker: MockWorker, BroadcastChannel: Channel, URL, Request: RequestClass, Response, ReadableStream,
      setTimeout, clearTimeout, DOMException, AbortController, exports: {}, require: () => ({ nativeError: String }),
    });
    const core: Core = start.runInContext(context);
    return { core, take: () => dom.window.document.querySelector("button")!.click() };
  };
  const a = tab();
  await tick();
  const b = tab();
  await tick();
  const worker = a.core.worker!;
  assert.ok(worker);
  assert.equal(b.core.worker, null);
  return { a: a.core, b: b.core, take: b.take, worker };
}

test("handoff settles pending calls, fetches and stream readers and starts only the next owner", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const pending = assert.rejects(a.call("_boot"), lifecycleError);
  const fetch = assert.rejects(a.fetch("/pending"), lifecycleError);
  const stream = a.fetch("/stream");
  await tick();
  worker.reply(worker.sent.find((msg) => msg.http?.url.endsWith("/stream"))!, { stream: true, status: 200, headers: {} });
  const read = assert.rejects((await stream).body!.getReader().read(), lifecycleError);
  take();
  await tick();
  assert.equal(a.state, "releasing");
  await assert.rejects(a.call("_boot"), lifecycleError);
  assert.equal(worker.stopped, false);
  worker.reply(worker.flush());
  await tick();
  assert.equal(a.state, "released");
  assert.equal(worker.stopped, true);
  assert.equal(b.state, "active");
  await Promise.all([pending, fetch, read, assert.rejects(a.call("_boot"), lifecycleError), assert.rejects(a.fetch("/later"), lifecycleError)]);
  const boot = b.call("_boot");
  await tick();
  b.worker!.reply(b.worker!.sent.at(-1)!, 1);
  assert.equal(await boot, 1);
});

test("a rejected flush retains ownership and can retry without losing queued writes", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const pending = assert.rejects(a.call("_boot"), lifecycleError);
  take();
  await tick();
  worker.reply(worker.flush(), undefined, "storage full");
  await pending;
  await tick();
  assert.equal(a.state, "failed");
  assert.match(a.error!.message, /storage full/);
  assert.equal(a.worker, worker);
  assert.equal(worker.stopped, false);
  assert.equal(b.worker, null);
  await assert.rejects(a.call("_boot"), lifecycleError);
  const retry = a.retryHandoff();
  await tick();
  assert.equal(worker.sent.filter((msg) => msg.method === "_flush").length, 2);
  worker.reply(worker.flush());
  await retry;
  await tick();
  assert.equal(a.state, "released");
  assert.equal(b.state, "active");
});

test("a slow flush never grants the lock on timeout or on a late reply to an expired request", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { a, b, worker, take } = await tabs(t);
  take();
  await tick();
  const slow = worker.flush();
  t.mock.timers.tick(2001);
  await tick();
  assert.equal(a.state, "failed");
  assert.equal(worker.stopped, false);
  assert.equal(b.worker, null);
  take();
  await tick();
  worker.reply(slow);
  await tick();
  assert.equal(b.worker, null);
  worker.reply(worker.flush());
  await tick();
  assert.equal(b.state, "active");
});

test("abort while acquiring and worker crashes settle without a successful handoff", async (t) => {
  const { a, b, worker } = await tabs(t);
  const controller = new AbortController();
  const queued = b.fetch("/queued", { signal: controller.signal });
  await tick();
  controller.abort();
  await assert.rejects(queued, { name: "AbortError" });
  const call = assert.rejects(a.call("_boot"), lifecycleError);
  await tick();
  worker.onerror!({ message: "worker crashed" });
  await call;
  await assert.rejects(a.fetch("/later"), lifecycleError);
  assert.equal(a.state, "failed");
  assert.equal(worker.stopped, true);
  await tick();
  assert.equal(b.state, "active");
});

test("a flush completed just before timeout releases once even after repeated requests", async (t) => {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const { a, b, worker, take } = await tabs(t);
  take();
  take();
  t.mock.timers.tick(1999);
  await tick();
  assert.equal(a.state, "releasing");
  assert.equal(worker.stopped, false);
  assert.equal(worker.sent.filter((message) => message.method === "_flush").length, 1);
  worker.reply(worker.flush());
  await tick();
  t.mock.timers.tick(2);
  assert.equal(a.state, "released");
  assert.equal(b.state, "active");
});

const forbidden = ["onClose", "withDeckRead", "connectLocalAgent", "mediaInUse"] as const;
type MustBeNever<T extends never> = T;
export type ForbiddenMethod = MustBeNever<Extract<typeof forbidden[number], BrowserMethod>>;

// Check the browser DTOs against the real engine without leaking Node globals into the UI.
type EngineMethod = Exclude<BrowserMethod, `_${string}`>;
type EngineArgs<M extends EngineMethod> = WireArgs<Parameters<Etude[M]>>;
type EngineResult<M extends EngineMethod> = Awaited<ReturnType<Etude[M]>>;
type WireResult<M extends EngineMethod> = M extends "watchCard"
  ? Omit<EngineResult<M>, "demo"> & { demo: Omit<EngineResult<"watchCard">["demo"], "answer"> & { answer: Cloneable } }
  : EngineResult<M>;
export type ArgumentMismatch = MustBeNever<{
  [M in EngineMethod]: BrowserArgs<M> extends EngineArgs<M> ? EngineArgs<M> extends BrowserArgs<M> ? never : M : M
}[EngineMethod]>;
export type ResultMismatch = MustBeNever<{
  [M in EngineMethod]: BrowserResult<M> extends WireResult<M> ? WireResult<M> extends BrowserResult<M> ? never : M : M
}[EngineMethod]>;

export function checkWireArguments(core: ReturnType<typeof startCore>) {
  const list = Object.assign([1, 2], { onReady: () => 0 });
  const negative = Object.assign([1, 2], { "-1": () => 0 });
  const padded = Object.assign([1, 2], { "01": "extra" });
  const fractional = Object.assign([1, 2], { "1.5": "extra" });
  // @ts-expect-error Negative properties are not array indices.
  core.call("submit", 1, 2, negative);
  // @ts-expect-error Leading zeros denote extra properties.
  core.call("next", { allowedCardIds: padded });
  // @ts-expect-error Fractional keys are not indices.
  core.call("submit", 1, 2, fractional);
  // @ts-expect-error Both clients must reject negative keys.
  localCore()?.call("submit", 1, 2, negative);
  // @ts-expect-error Both clients must reject leading zeros.
  localCore()?.call("next", { allowedCardIds: padded });
  // @ts-expect-error Both clients must reject fractional keys.
  localCore()?.call("submit", 1, 2, fractional);
  core.call("submit", 1, 2, [1, "a"] as const);
  localCore()?.call("next", { allowedCardIds: [1, 2] });
  // @ts-expect-error A concrete wire tuple must reject the extra array key.
  const augmented: WireArgs<[typeof list]> = [list];
  // @ts-expect-error Array properties must also be safe on the wire.
  core.call("submit", 1, 2, list);
  // @ts-expect-error A nested array can carry a callback too.
  core.call("next", { allowedCardIds: list });
  // @ts-expect-error The wrapper has the same answer constraint.
  localCore()?.call("submit", 1, 2, list);
  // @ts-expect-error The wrapper has the same options constraint.
  localCore()?.call("next", { allowedCardIds: list });
  core.call("next", { allowedCardIds: [1, 2] });
  localCore()?.call("submit", 1, 2, { values: [1, "a"] as const });
  // @ts-expect-error A pack cannot contain a callback.
  const pack: BrowserArgs<"importPack"> = [{ etude: "pack/1", callback: () => 0 }];
  // @ts-expect-error An answer cannot be a function.
  const answer: BrowserArgs<"submit"> = [1, 2, () => 0];
  // @ts-expect-error Nested symbols cannot cross the worker boundary.
  const watch: BrowserArgs<"watchGrade"> = [1, 2, { values: [Symbol()] }];
  const scope = { deck: "example", callback: () => 0 };
  // @ts-expect-error Extra function properties also fail on a previously assigned object.
  localCore()?.call("next", scope);
  // @ts-expect-error Engine callbacks never cross the worker boundary.
  localCore()?.call("onClose", () => {});
  // @ts-expect-error Full backups use the dedicated Settings action.
  localCore()?.call("_backup");
  // @ts-expect-error Only known RPCs may be called.
  localCore()?.call("notAnEtudeMethod", 3);
  // @ts-expect-error Callers cannot supply an arbitrary result type.
  localCore()?.call<boolean>("_setEnv", "key", null);
  // @ts-expect-error The wrapper must preserve the answer type.
  localCore()?.call("submit", 1, 2, { nested: [() => 0] });
  const valid: Promise<{ media: number }> | undefined = localCore()?.call("_restore", new Uint8Array());
  const values: BrowserArgs<"submit"> = [1, 2, { values: [1n, new Date(), new Blob(), new ArrayBuffer(0), null, undefined] as const }];
  return { augmented, pack, answer, watch, valid, values };
}

// Run the production worker dispatcher without OPFS. The test supplies its collection and Hono app.
async function workerRuntime(collection: object, app: object = {}) {
  const workerBundle = await rolldown({
    input: fileURLToPath(new URL("../src/browser/worker-core.ts", import.meta.url)),
    transform: { define: { "import.meta.env.DEV": "true" } },
    plugins: [{
      name: "test-collection",
      resolveId(id) {
        if (id === "../core/engine.ts" || id === "../server/app.ts") return "\0" + id;
      },
      load(id) {
        if (id === "\0../core/engine.ts") return "export const Etude = { open: () => globalThis.collection }";
        if (id === "\0../server/app.ts") return "export const createApp = () => globalThis.app";
      },
    }],
    external: (id) => !id.startsWith("\0") && !id.endsWith("worker-core.ts") && !id.endsWith("protocol.ts") && !id.endsWith("retryable-boot.ts") && !["../core/engine.ts", "../server/app.ts"].includes(id),
  });
  const { output } = await workerBundle.generate({ format: "cjs", codeSplitting: false });
  await workerBundle.close();
  type Reply = { id: number; ok: boolean; error?: string; value?: unknown };
  const replies = new Map<number, (reply: Reply) => void>();
  const self = {
    onmessage(_event: { data: RequestMessage }) {},
    addEventListener() {},
    postMessage(message: Reply) { replies.get(message.id)!(message); },
  };
  const context = vm.createContext({
    exports: {}, performance, collection, app, self, AbortController, Request, URL, Buffer,
    require: () => ({ mountOpfs() {}, existsSync: () => false, allReady() {}, takeMissed: () => [], async flush() {}, Buffer }),
  });
  vm.runInContext(output[0].code + "\nexports.start([])", context);
  return (data: RequestMessage) => new Promise<Reply>((resolve) => {
    replies.set(data.id, resolve);
    self.onmessage({ data });
  });
}

test("worker dispatch refuses callback-bearing engine methods even on untyped messages", async () => {
  const methods = [...forbidden, "constructor", "next"];
  const dispatch = await workerRuntime(Object.fromEntries(methods.map((name) => [name, () => name])));
  for (const [id, method] of methods.entries()) {
    const reply = await dispatch({ id, method, args: [] });
    if (method === "next") assert.equal(reply.value, method);
    else assert.match(reply.error ?? "", new RegExp("no such method: " + method));
  }
});

async function editorWindow(t: import("node:test").TestContext, core: Core) {
  const { window } = new JSDOM("<main/>", { url: "https://example.test/" });
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  const globals = {
    window, matchMedia: () => ({ matches: true }), document: window.document, CustomEvent: window.CustomEvent, getComputedStyle: window.getComputedStyle, IS_REACT_ACT_ENVIRONMENT: true,
    __etudeCore: core, __etudeTransport: core.fetch,
    ...Object.fromEntries(["Node", "NodeFilter", "HTMLElement", "HTMLInputElement", "MutationObserver"].map(key => [key, window[key]])),
  };
  Object.assign(globalThis, globals);
  // React detects input event support when the DOM client loads.
  const { createRoot } = await import("react-dom/client");
  const root = createRoot(window.document.querySelector("main")!);
  t.after(async () => {
    await React.act(() => root.unmount());
    window.close();
    for (const key of Object.keys(globals)) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  return { window, root };
}

test("both core clients reject augmented arrays and unsafe nested values before posting", async (t) => {
  const { a, worker } = await tabs(t);
  await editorWindow(t, a);
  const list = Object.assign([1, 2], { onReady: () => 0 });
  const sent = worker.sent.length;
  for (const core of [a, localCore()!]) {
    const call = core.call as Core["call"];
    const invalid = ["-1", "01", "1.5"].map((key) => Object.assign([1, 2], { [key]: "extra" }));
    for (const value of [list, ...invalid, Object.assign([1], { extra: 3 }), { nested: [Symbol()] }, { fn: () => 0 }]) {
      const result = call("submit", 1, 2, value);
      assert.equal(worker.sent.length, sent);
      await assert.rejects(result, { name: "TypeError" });
    }
    await assert.rejects(call("next", { allowedCardIds: list }), { name: "TypeError" });
    assert.equal(worker.sent.length, sent);
  }
  const reply = a.call("submit", 1, 2, { values: [new Blob(), new Date(), new ArrayBuffer(2), new Uint8Array(2), 1n] });
  assert.equal(worker.sent.length, sent + 1);
  worker.reply(worker.sent.at(-1)!);
  await reply;
});

// Keep the writers, API client and worker transport together, without the app shell.
async function editorModule<T>(file: string | string[], stubs: Record<string, unknown> = {}) {
  const bundle = await rolldown({
    input: "test-entry",
    makeAbsoluteExternalsRelative: false,
    plugins: [{
      name: "test-entry",
      resolveId(id) {
        if (id === "test-entry") return "\0test-entry";
        if (id.endsWith(".css")) return "\0test-style";
        if (id.endsWith("?url") || /\.(?:webp|png|jpe?g|gif|svg|woff2?)$/i.test(id)) return "\0test-url";
      },
      load(id) {
        if (id === "\0test-style") return "";
        if (id === "\0test-url") return 'export default "";';
        if (id === "\0test-entry") return [file].flat().map((path) => `export * from "@/${path}";`).join("\n");
      },
    }],
    resolve: { alias: { "@": fileURLToPath(new URL("../web/src", import.meta.url)) } },
    external: (id, importer) =>
      (importer?.replace(/\\/g, "/").endsWith("/pages/notes.tsx") && !id.includes("local-save") && !id.includes("use-note-saver")) ||
      Object.hasOwn(stubs, id) || id.startsWith("@/components/") || id.startsWith("react") ||
      ["sonner", "lucide-react", "@/lib/i18n", "@/lib/router", "@/lib/theme", "./i18n", "./home", "./router", "./kanban-template"].includes(id),
  });
  const { output } = await bundle.generate({ format: "cjs", dynamicImportInCjs: false });
  await bundle.close();
  const exports = {};
  const shell = { withBase: String, useScheme: () => "light", t: String, translateApiError: String, toast: { error() {}, success() {} }, useI18n: () => ({ t: String, fmtNumber: String }), THEME_EVENT: "theme", pageScheme: () => "light" };
  const controls = new Proxy({}, { get: () => () => null });
  new Function("exports", "location", "localStorage", "require", output[0].code)(exports, window.location, window.localStorage, (id: string) => {
    if (Object.hasOwn(stubs, id)) return stubs[id];
    if (id === "react-dom") return { createPortal };
    if (id === "react") return React;
    if (id === "react/jsx-runtime") return jsx;
    return id.startsWith("@/components/") || id === "lucide-react" ? controls : shell;
  });
  return exports as T;
}

async function noteSession(t: import("node:test").TestContext, kind: "web" | "canvas" | "kanban") {
  const { a, b, worker, take } = await tabs(t);
  const collection = await Etude.open(":memory:");
  t.after(() => collection.close());
  const { board, card } = addCard(emptyBoard(), undefined, { title: "initial" });
  const note = collection.notes.create({ title: kind, kind, ...(kind === "kanban" ? { board } : {}) });
  const app = createApp(collection);
  const dispatch = await workerRuntime(collection, app);
  const { window, root } = await editorWindow(t, a);
  const path = "/api/notes/" + note.id;
  const latest = () => collection.notes.get(note.id);
  const patches = () => worker.sent.filter((r) => r.http?.method === "PATCH");
  const last = (method: string) => {
    const request = worker.sent.findLast((r) => r.http?.method === method);
    assert.ok(request, "missing " + method);
    return request;
  };
  const reply = async (request: RequestMessage, status = 200) => {
    const result = await dispatch(request);
    assert.ok(result.ok, result.error ?? "dispatcher failed");
    if (request.http) assert.equal((result.value as { status: number }).status, status);
    await React.act(async () => { worker.reply(request, result.value); await tick(); });
  };
  const fail = async (request: RequestMessage) => {
    worker.reply(request, { status: 503, headers: {}, body: new ArrayBuffer(0) });
    await tick();
  };
  const release = async () => {
    assert.equal(b.worker, null);
    await reply(worker.flush());
    assert.equal(a.state, "released");
    assert.equal(b.state, "active");
  };
  return { a, b, worker, take, note, card, path, app, latest, patches, last, reply, fail, release, window, root };
}

// Mount the production node view and board. Only the Tiptap shell, code input and drawing surface are stand-ins.
async function embedded(t: import("node:test").TestContext, kind: "web" | "canvas" | "kanban") {
  const session = await noteSession(t, kind);
  const { note, window, root, last, reply } = session;
  const { document } = window;
  const displayed: string[] = [];
  let code!: (value: string) => void;
  let draw!: (value: object) => void;
  let initial!: Pick<CanvasScene, "elements"> & { files: Record<string, { dataURL: string }> };
  const name = kind === "web" ? "portal" : kind;
  type NodeView = { addNodeView(): React.ComponentType<Record<string, unknown>> };
  const { AlertDialog } = await import("radix-ui");
  const views = await editorModule<{
    DraftRecovery: React.ComponentType;
    detachedEditorDrafts: { getSnapshot(): { discard(): void }[] };
    Portal: NodeView;
    KanbanEmbed: NodeView;
    CanvasEmbed: NodeView;
    notebookWrites: {
      attach(id: string, client: object): () => void;
      queue(id: string, patch: object, client: object, snapshot: Note): void;
      flushTarget(id: string): Promise<{ ok: boolean }>;
      discardFailed(id: string): boolean;
    };
    conflictHooks(writes: object): object;
    latestBoard(id: string): Note["board"];
    kanbanChanged(id: string, board: Note["board"], from: string, options: { updated: string; origin: Note["board"] }): void;
  }>(["pages/notes.tsx", "lib/local-save.ts", `editor/note-${name}.tsx`, ...(kind === "kanban" ? [
    "editor/kanban-events.ts", "pages/notes/use-note-saver.ts", "pages/notes/note-conflicts.ts",
  ] : [])], {
    "@/lib/live-reload": {},
    "@/components/ui/alert-dialog": {
      AlertDialog: AlertDialog.Root, AlertDialogTrigger: AlertDialog.Trigger, AlertDialogContent: AlertDialog.Content,
      AlertDialogHeader: "header", AlertDialogTitle: AlertDialog.Title, AlertDialogDescription: AlertDialog.Description,
      AlertDialogFooter: "footer", AlertDialogCancel: AlertDialog.Cancel, AlertDialogAction: AlertDialog.Action,
    },
    "@tiptap/core": { Node: { create: (spec: object) => spec } },
    "@tiptap/react": { NodeViewWrapper: "div", ReactNodeViewRenderer: (view: unknown) => view },
    "./note-resize": { useResizable: () => ({ box: React.useRef(null) }) },
    "./note-embed": { FullButton: () => null, WidgetFrame: () => null, useWidgetRoom: () => ({}) },
    "@/components/ui/workspace": { Action: "button" },
    "@/components/live-editor": { AnyCodeEditor: (props: { value: string; onChange: typeof code }) => { displayed.push(props.value); code = props.onChange; return null; } },
    "@/lib/local-url": {}, "@/lib/sounds": {}, "@excalidraw/excalidraw": {},
    "./canvas-excalidraw": (props: { initial: typeof initial; onChange: typeof draw }) => { initial = props.initial; draw = props.onChange; return null; },
  });
  const View = views[({ web: "Portal", canvas: "CanvasEmbed", kanban: "KanbanEmbed" } as const)[kind]].addNodeView();
  const updates: { id: string; title: string }[] = [];
  const open = async (status = 200, activate = true) => {
    await React.act(() => root.render(React.createElement(View, {
      updateAttributes: (attrs: { id: string; title: string }) => updates.push(attrs),
      node: { attrs: { id: note.id, title: kind } }, editor: { isEditable: true }, extension: { options: { links: () => null } },
    })));
    await reply(last("GET"), status);
    if (!activate) return;
    const button = kind === "web" ? [...document.querySelectorAll("button")].find((el) => el.textContent === "notes.editor.common.edit")
      : document.querySelector<HTMLElement>(kind === "canvas" ? ".note-canvas-rest" : ".kb-card");
    assert.ok(button, document.body.textContent ?? "");
    await React.act(async () => { button.click(); await tick(); });
  };
  const edit = (value: string, picture = false) => React.act(() => {
    if (kind === "web") return code(value);
    if (kind === "canvas") return draw({
      elements: [{ id: value, type: "rectangle", version: 1 }, ...(picture ? [{ id: "photo", type: "image", version: 1, fileId: "pic" }] : [])],
      appState: {}, files: picture ? { pic: { mimeType: "image/png", dataURL: "data:image/png;base64,iVBORw0KGgo=" } } : {},
    });
    const el = document.querySelector<HTMLTextAreaElement>(".kb-sheet-title")!;
    el.focus();
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  const detach = async () => {
    await React.act(() => root.render(null));
    await tick();
  };
  await open();
  const append = (id: string) => React.act(() => draw({
    elements: [...initial.elements, { id, type: "rectangle", version: 1 }], files: initial.files, appState: {},
  }));
  return { ...session, append, initial: () => initial, views, updates, displayed, html: () => displayed.at(-1)!, open, edit, detach };
}

const patchBody = (r: RequestMessage) => JSON.parse(new TextDecoder().decode(r.http!.body));

for (const kind of ["web", "canvas"] as const) {
  test(`a reopened ${kind} supersedes a detached failed draft before takeover`, async (t) => {
    const e = await embedded(t, kind);
    await e.edit("old edit");
    await e.detach();
    await e.fail(e.last("PATCH"));
    await e.open();
    await e.edit("new edit");
    await e.detach();
    await e.reply(e.last("PATCH"));
    e.take();
    await tick();
    assert.equal(e.patches().length, 2);
    assert.deepEqual(e.patches().map((r) => patchBody(r).base), [e.note.updated, e.note.updated]);
    await e.release();
    assert.equal(kind === "web" ? e.latest().content : e.latest().scene!.elements[0].id, "new edit");
  });
}

function nextUpload(t: import("node:test").TestContext, worker: MockWorker) {
  const upload = Promise.withResolvers<RequestMessage>();
  const post = t.mock.method(worker, "postMessage", (request: RequestMessage) => {
    worker.sent.push(request);
    if (request.http?.method === "POST") {
      post.mock.restore();
      upload.resolve(request);
    }
  });
  return upload.promise;
}

async function fullPage(t: import("node:test").TestContext, kind: "web" | "canvas" | "kanban") {
  const e = await noteSession(t, kind);
  let draw!: (change: object) => void;
  type Patch = Partial<Pick<Note, "scene" | "board" | "content" | "title">>;
  type Writes = {
    queue(id: string, patch: Patch, client: object, snapshot: Note): void;
    attach(id: string, client: object): () => void;
    recover(id: string): Note;
    state(id: string): string;
    failedDetachedDrafts(): { copyText(): string }[];
    discardFailed(id: string): boolean;
  };
  const { notebookWrites: writes, conflictHooks, CanvasView, sceneForBoard } = await editorModule<{
    notebookWrites: Writes;
    conflictHooks(writes: Writes): object;
    sceneForBoard(scene: CanvasScene): Promise<{ files: Record<string, { dataURL: string }> }>;
    CanvasView: React.ComponentType<{ note: Note; all: Note[]; onScene(scene: CanvasScene): void }>;
  }>(["pages/notes/use-note-saver.ts", "pages/notes/note-conflicts.ts", "pages/notes/views.tsx", "editor/canvas-board.tsx"], {
    "@/lib/live-reload": {}, "@/lib/local-url": {}, "@/lib/agent-dock": {}, "@/lib/screen-tabs": {}, "@/lib/agent-profiles": {},
    "@/lib/vim": {}, "@/lib/pane-zoom": {}, "@/lib/tab-scroll": {}, "@/lib/banner": {}, "@/lib/lazy-pages": {}, katex: {},
    "@/editor/note-editor": {}, "@/editor/note-icon": {}, "@/editor/database": {}, "@/editor/kanban-board": {},
    "@/editor/note-embed": {}, "@/editor/file-editor": {}, "@/editor/markdown-file": {},
    "@/components/note-share": { ShareCtx: React.createContext(null), EditedBy: () => null, ShareBits: () => null, useReadOnly: () => false },
    "@excalidraw/excalidraw": {},
    "./canvas-excalidraw": (props: { onChange: typeof draw }) => { draw = props.onChange; return null; },
  });
  const client = { getHooks: () => conflictHooks(writes), changed() {}, onSaved() {} };
  const { id } = e.note;
  const detach = writes.attach(id, client);
  const queue = (patch: Patch) => writes.queue(id, patch, client, e.note);
  const mountCanvas = async () => {
    await React.act(async () => {
      e.root.render(React.createElement(CanvasView, { note: e.note, all: [], onScene: (scene) => queue({ scene }) }));
    });
    return draw;
  };
  return { ...e, writes, queue, detach, mountCanvas, sceneForBoard };
}

for (const kind of ["canvas", "kanban", "web"] as const) {
  test(`a full-page ${kind} conflict protects both the external edit and the recoverable draft`, async (t) => {
    const e = await fullPage(t, kind);
    const { id, updated } = e.note;
    const body = (text: string) => kind === "web" ? { content: text } : kind === "kanban"
      ? { board: addCard(emptyBoard(), undefined, { title: text }).board }
      : { scene: { ...e.note.scene!, elements: [{ id: text, type: "rectangle" }] } };
    const local = body("mine");
    e.queue(local);
    const res = await e.app.request(e.path, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body("theirs")) });
    assert.equal(res.status, 200);
    const external = e.latest();
    e.take();
    await tick();
    const patch = e.last("PATCH");
    assert.equal(patchBody(patch).base, updated);
    await e.reply(patch, 409);
    assert.equal(e.a.state, "blocked");
    assert.equal(e.b.worker, null);
    assert.equal(e.writes.state(id), "error");
    assert.deepEqual(e.writes.recover(id), { ...e.note, ...local });
    e.detach();
    await tick();
    assert.equal(patchBody(e.last("PATCH")).base, updated);
    await e.reply(e.last("PATCH"), 409);
    assert.match(e.writes.failedDetachedDrafts()[0].copyText(), /mine/);
    assert.deepEqual(e.latest(), external);
    assert.ok(e.writes.discardFailed(id));
    e.take();
    await tick();
    await e.release();
  });
}

test("a detached Canvas copy imports pending picture bytes through HTTP after a failed upload", async t => {
  const e = await fullPage(t, "canvas");
  const draw = await e.mountCanvas();
  const upload = nextUpload(t, e.worker);
  const dataURL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
  const elements = [
    { type: "image", id: "photo", fileId: "pic", x: 13, y: 42, width: 64, height: 64 },
    { type: "rectangle", id: "box", x: 0, y: 30, width: 90, height: 90 },
  ];
  const title = "Sketch – 画";
  e.queue({ title });
  draw({ elements, appState: { viewBackgroundColor: "#abcdef" }, files: { pic: { mimeType: "image/png", dataURL } } });
  e.detach();
  await e.fail(await upload);
  const data = e.writes.failedDetachedDrafts()[0].copyText();
  const imported = await e.app.request("/api/notes/import-excalidraw", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data }),
  });
  assert.equal(imported.status, 200);
  const drawing = JSON.parse(data);
  assert.equal(drawing.type, "excalidraw");
  assert.equal(drawing.version, 2);
  assert.deepEqual(drawing.elements, elements);
  assert.equal(drawing.files.pic.dataURL, dataURL);
  const saved = await imported.json();
  assert.equal(saved.title, title);
  assert.deepEqual(saved.scene.elements, elements);
  assert.equal(saved.scene.appState.viewBackgroundColor, "#abcdef");
  assert.match(saved.scene.files.pic.media, /^files\//);
  const exported = await e.app.request(`/api/notes/${saved.id}/export`);
  assert.equal(exported.status, 200);
  assert.equal((await exported.json()).files.pic.dataURL, dataURL);
  const renamed = await e.app.request("/api/notes/import-excalidraw", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ data, title: "Override.excalidraw" }),
  });
  assert.equal(renamed.status, 200);
  assert.equal((await renamed.json()).title, "Override");
  assert.equal(e.writes.state(e.note.id), "error");
  assert.ok(e.writes.discardFailed(e.note.id));
});

test("full-page Canvas retains the picture after a 503 and saves only a complete scene on retry", async (t) => {
  const e = await fullPage(t, "canvas");
  const draw = await e.mountCanvas();
  const upload = nextUpload(t, e.worker);
  const dataURL = "data:image/png;base64,iVBORw0KGgo=";
  const files = { pic: { mimeType: "image/png", dataURL } };
  draw({ elements: [{ type: "image", id: "photo", fileId: "pic" }], appState: {}, files });
  files.pic.dataURL = "";
  assert.equal(e.writes.state(e.note.id), "saving");
  e.take();
  await e.fail(await upload);
  assert.equal(e.a.state, "blocked");
  assert.equal(e.writes.state(e.note.id), "error");
  assert.equal(e.patches().length, 0);
  assert.deepEqual(e.latest().scene, e.note.scene);
  const recovered = await e.sceneForBoard(e.writes.recover(e.note.id).scene!);
  assert.equal(recovered.files.pic.dataURL, dataURL);
  const retryUpload = nextUpload(t, e.worker);
  const retry = e.a.retryHandoff();
  await e.reply(await retryUpload);
  const patch = e.last("PATCH");
  assert.equal(patchBody(patch).base, e.note.updated);
  assert.match(patchBody(patch).scene.files.pic.media, /^files\//);
  await e.reply(patch);
  await e.release();
  await retry;
  assert.equal(e.patches().length, 1);
  assert.equal(e.latest().scene!.elements[0].fileId, "pic");
  assert.match(e.latest().scene!.files.pic.media, /^files\//);
});

async function externalWebEdit(e: Awaited<ReturnType<typeof embedded>>) {
  const res = await e.app.request(e.path, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: "external" }) });
  assert.equal(res.status, 200);
  return e.latest().updated;
}

for (const dirty of [false, true]) {
  test(`Portal refresh keeps the displayed HTML and base together when ${dirty ? "dirty" : "clean"}`, async (t) => {
    const e = await embedded(t, "web");
    if (dirty) await e.edit("local");
    const external = await externalWebEdit(e);
    e.window.dispatchEvent(new e.window.CustomEvent("etude:web-changed", { detail: e.note.id }));
    await e.reply(e.last("GET"));
    assert.equal(e.html(), dirty ? "local" : "external");
    await e.edit(e.html() + " edit");
    e.take();
    await tick();
    const patch = e.last("PATCH");
    assert.equal(patchBody(patch).base, dirty ? e.note.updated : external);
    await e.reply(patch, dirty ? 409 : 200);
    if (dirty) {
      assert.equal(e.a.state, "blocked");
      assert.equal(e.latest().content, "external");
    } else {
      await e.release();
      assert.equal(e.latest().content, "external edit");
    }
  });
}

test("Portal edits during a PATCH follow its acknowledgement without reverting the displayed text", async (t) => {
  const e = await embedded(t, "web");
  await e.edit("first");
  e.window.dispatchEvent(new e.window.Event("pagehide"));
  await tick();
  const first = e.last("PATCH");
  await e.edit("second");
  e.displayed.length = 0;
  await e.reply(first);
  const second = e.last("PATCH");
  assert.deepEqual(patchBody(second), { base: e.latest().updated, content: "second" });
  await e.reply(second);
  assert.equal(e.html(), "second");
  assert.ok(e.displayed.every((text) => text === "second"));
  await e.edit("third");
  e.take();
  await tick();
  assert.equal(patchBody(e.last("PATCH")).base, e.latest().updated);
  await e.reply(e.last("PATCH"));
  await e.release();
});

for (const pending of [false, true]) {
  test(`a Portal reopened after an external edit retains its ${pending ? "in-flight" : "failed"} detached draft`, async (t) => {
    const e = await embedded(t, "web");
    await e.edit("old edit");
    await e.detach();
    const first = e.last("PATCH");
    if (!pending) await e.fail(first);
    await externalWebEdit(e);
    await e.open();
    if (pending) await e.reply(first, 409);
    await React.act(async () => { e.take(); await tick(); });
    if (!pending) {
      assert.equal(e.patches().length, 2);
      await e.reply(e.last("PATCH"), 409);
    }
    assert.equal(e.a.state, "blocked");
    assert.ok(e.a.error);
    assert.equal((e.a.error.cause as { status: number }).status, 409);
    assert.equal(e.b.worker, null);
    assert.ok(!e.worker.sent.some((r) => r.method === "_flush"));
    assert.equal(e.html(), "old edit");
    assert.equal(e.latest().content, "external");
    assert.ok(e.patches().every((r) => patchBody(r).base === e.note.updated));
    await assert.rejects(e.a.retryHandoff(), lifecycleError);
    const discard = [...e.window.document.querySelectorAll("button")].find((el) => el.textContent === "editor.common.discard");
    assert.ok(discard);
    e.window.confirm = () => true;
    await React.act(() => discard.click());
    await e.reply(e.last("GET"));
    assert.equal(e.html(), "external");
    e.take();
    await tick();
    await e.release();
  });
}

for (const state of ["failed", "in flight", "conflict"] as const) {
  test(`reopening a Canvas with a detached ${state} PATCH starts with its actual drawing`, async t => {
    const e = await embedded(t, "canvas");
    await e.edit("first");
    await e.detach();
    const first = e.last("PATCH");
    if (state === "failed") await e.fail(first);
    if (state === "conflict") {
      const res = await e.app.request(e.path, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "external" }) });
      assert.equal(res.status, 200);
      await e.reply(first, 409);
    }
    await e.open();
    assert.deepEqual(e.initial().elements.map(x => x.id), ["first"]);
    await e.append("second");
    e.take();
    await tick();
    if (state === "conflict") {
      assert.equal(e.a.state, "blocked");
      assert.equal(e.patches().length, 1);
      return;
    }
    if (state === "in flight") await e.reply(first);
    assert.equal(e.patches().length, 2);
    assert.equal(patchBody(e.last("PATCH")).base, e.latest().updated);
    await e.reply(e.last("PATCH"));
    await e.release();
    assert.deepEqual(e.latest().scene!.elements.map(x => x.id), ["first", "second"]);
  });
}

test("reopened Canvas preserves a pending picture across an upload failure and additive edit", async t => {
  const e = await embedded(t, "canvas");
  const upload = nextUpload(t, e.worker);
  await e.edit("first", true);
  await e.detach();
  await e.fail(await upload);
  await e.open();
  assert.match(e.initial().files.pic.dataURL, /^data:image/);
  const retry = nextUpload(t, e.worker);
  await e.append("second");
  e.take();
  await e.reply(await retry);
  await e.reply(e.last("PATCH"));
  await e.release();
  assert.deepEqual(e.latest().scene!.elements.map(x => x.id), ["first", "photo", "second"]);
  assert.match(e.latest().scene!.files.pic.media, /^files\//);
});

for (const kind of ["canvas", "kanban", "web"] as const) {
  for (const status of [404, 409, 503]) {
    test(`detached ${kind} ${status} exposes global recovery until the draft is resolved`, async t => {
      const e = await embedded(t, kind);
      await e.edit("retained");
      await e.detach();
      const patch = e.last("PATCH");
      const bar = () => e.window.document.querySelector("[data-draft-recovery]");
      const mount = () => React.act(() => e.root.render(React.createElement(e.views.DraftRecovery)));
      await mount();
      assert.equal(bar(), null);
      if (status === 503) await React.act(() => e.fail(patch));
      else {
        const res = await e.app.request(e.path + (status === 409 ? "/archive" : ""), {
          method: status === 409 ? "POST" : "DELETE", headers: { "content-type": "application/json" },
          body: status === 409 ? JSON.stringify({ archived: true }) : undefined,
        });
        assert.equal(res.status, 200);
        await e.reply(patch, status);
      }
      assert.ok(bar());
      const click = async (key: string) => {
        const button = [...bar()!.querySelectorAll("button")].find(el => el.textContent?.includes(key));
        assert.ok(button && !button.disabled, key);
        await React.act(async () => { button.click(); await tick(); });
      };
      let copied = "";
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { copied = text; } } });
      t.after(() => { Reflect.deleteProperty(navigator, "clipboard"); });
      await click("notes.editor.portal.copyDraft");
      if (kind === "web") assert.equal(copied, "retained");
      else assert.match(copied, /retained/);
      if (status === 503) {
        await click("notes.database.retry");
        await e.reply(e.last("PATCH"));
      } else {
        await click("notes.editor.portal.discardDraft");
        assert.ok(bar()?.querySelector('[role="alertdialog"]'));
        await click("notes.common.cancel");
        assert.ok(bar());
        e.take();
        await tick();
        assert.equal(e.a.state, "blocked");
        const save = kind === "web" ? "notes.editor.portal.saveDraft" : "editor.common.save";
        await click(save);
        await React.act(() => e.fail(e.last("POST")));
        assert.ok(bar());
        if (status === 404) {
          await click(save);
          const request = e.last("POST");
          assert.equal(patchBody(request).kind, kind);
          assert.match(JSON.stringify(patchBody(request)), /retained/);
          await e.reply(request);
        } else {
          const [stale] = e.views.detachedEditorDrafts.getSnapshot();
          await e.open(200, false);
          assert.deepEqual(e.views.detachedEditorDrafts.getSnapshot(), []);
          stale.discard();
          assert.match(e.window.document.body.textContent ?? "", /notes.editor.portal.copyDraft/);
          await e.detach();
          await mount();
          await click("notes.editor.portal.discardDraft");
          await click("compose.discardAction");
        }
        if (kind === "kanban") assert.equal(e.views.latestBoard(e.note.id), undefined);
        assert.equal(e.patches().length, 1);
      }
      assert.equal(bar(), null);
      e.take();
      await tick();
      await e.release();
    });
  }
}

for (const kind of ["canvas", "kanban"] as const) {
  for (const archived of [false, true]) {
    for (const action of ["save", "discard"]) {
      test(`${kind} ${archived ? "archived" : "deleted"} target keeps takeover blocked until ${action}`, async t => {
        const e = await embedded(t, kind);
        await e.edit("retained");
        e.window.dispatchEvent(new e.window.Event("pagehide"));
        await tick();
        const res = await e.app.request(e.path + (archived ? "/archive" : ""), {
          method: archived ? "POST" : "DELETE", headers: { "content-type": "application/json" },
          body: archived ? JSON.stringify({ archived: true }) : undefined,
        });
        assert.equal(res.status, 200);
        await e.reply(e.last("PATCH"), archived ? 409 : 404);
        const click = (key: string) => React.act(async () => {
          const button = [...e.window.document.querySelectorAll("button")].find(el => el.textContent?.includes(key));
          assert.ok(button, key);
          assert.ok(!button.disabled);
          button.click();
          await tick();
        });
        let copied = "";
        Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { copied = text; } } });
        t.after(() => { Reflect.deleteProperty(navigator, "clipboard"); });
        await click("notes.editor.portal.copyDraft");
        assert.match(copied, /retained/);
        if (action === "save") {
          await e.detach();
          await e.open(archived ? 200 : 404, false);
          await click("editor.common.save");
          await React.act(async () => e.fail(e.last("POST")));
        }
        e.window.confirm = () => false;
        await click("notes.editor.portal.discardDraft");
        e.take();
        await tick();
        assert.equal(e.a.state, "blocked");
        if (action === "save") {
          await click("editor.common.save");
          const request = e.last("POST");
          assert.equal(patchBody(request).kind, kind);
          await e.reply(request);
          const id = e.updates.at(-1)!.id;
          assert.notEqual(id, e.note.id);
          const saved = await (await e.app.request("/api/notes/" + id)).json();
          assert.equal(kind === "canvas" ? saved.scene.elements[0].id : saved.board.cards[e.card.id].title, "retained");
        } else {
          e.window.confirm = () => true;
          await click("notes.editor.portal.discardDraft");
        }
        if (kind === "kanban") assert.equal(e.views.latestBoard(e.note.id), undefined);
        assert.equal(e.patches().length, 1);
        e.take();
        await tick();
        await e.release();
      });
    }
  }
}

test("a second Canvas edit during a detached save uses the acknowledged base", async (t) => {
  const e = await embedded(t, "canvas");
  await e.edit("first");
  await e.detach();
  const first = e.last("PATCH");
  await e.open();
  await e.edit("second");
  e.take();
  await tick();
  assert.equal(e.patches().length, 1);
  await e.reply(first);
  assert.equal(e.patches().length, 2);
  assert.notEqual(e.latest().updated, e.note.updated);
  assert.equal(patchBody(e.last("PATCH")).base, e.latest().updated);
  await e.reply(e.last("PATCH"));
  await e.release();
  assert.equal(e.latest().scene!.elements[0].id, "second");
});

test("a failed detached picture upload blocks takeover and retries only the newest scene", async (t) => {
  const e = await embedded(t, "canvas");
  const first = nextUpload(t, e.worker);
  await e.edit("superseded", true);
  await e.edit("latest", true);
  await e.detach();
  e.take();
  const request = await first;
  const second = nextUpload(t, e.worker);
  await e.fail(request);
  await e.fail(await second);
  assert.equal(e.a.state, "blocked");
  assert.equal(e.patches().length, 0);
  const upload = nextUpload(t, e.worker);
  const retry = e.a.retryHandoff();
  await e.reply(await upload);
  await e.reply(e.last("PATCH"));
  await e.release();
  await retry;
  assert.equal(e.patches().length, 1);
  assert.deepEqual(e.latest().scene!.elements.map((el) => el.id), ["latest", "photo"]);
  assert.match(e.latest().scene!.files.pic.media, /^files\//);
});

test("canvas takeover waits for picture preparation and the complete scene PATCH", async (t) => {
  const e = await embedded(t, "canvas");
  const picture = Promise.withResolvers<Response>();
  const upload = nextUpload(t, e.worker);
  t.mock.method(globalThis, "fetch", () => picture.promise);
  await e.edit("shape", true);
  e.take();
  await tick();
  assert.equal(e.a.state, "active");
  assert.ok(!e.worker.sent.some((r) => r.method === "_flush"));
  picture.resolve(new Response(Buffer.from("iVBORw0KGgo=", "base64")));
  await e.reply(await upload);
  assert.equal(e.a.state, "active");
  assert.equal(patchBody(e.last("PATCH")).base, e.note.updated);
  await e.reply(e.last("PATCH"));
  await e.release();
  assert.deepEqual(e.latest().scene!.elements.map((el) => el.id), ["shape", "photo"]);
  assert.match(e.latest().scene!.files.pic.media, /^files\//);
});

test("reopening a failed Kanban edit before takeover retains the draft and conflicts on its original base", async (t) => {
  const e = await embedded(t, "kanban");
  await e.edit("mine");
  await e.detach();
  await e.fail(e.last("PATCH"));
  const board = e.latest().board!;
  board.cards[e.card.id].title = "theirs";
  const res = await e.app.request(e.path, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ board }) });
  assert.equal(res.status, 200);
  await e.open();
  await React.act(async () => { e.take(); await tick(); });
  assert.equal(e.patches().length, 2);
  const retry = e.last("PATCH");
  assert.equal(patchBody(retry).board.cards[e.card.id].title, "mine");
  assert.equal(patchBody(retry).base, e.note.updated);
  await e.reply(retry, 409);
  assert.equal(e.a.state, "blocked");
  assert.equal(e.b.worker, null);
  assert.equal(e.latest().board!.cards[e.card.id].title, "theirs");
  assert.equal(e.window.document.querySelector<HTMLTextAreaElement>(".kb-sheet-title")!.value, "mine");
});

for (const external of [false, true]) {
  test(`a page rename superseded by a portal edit ${external ? "keeps a real conflict" : "saves both edits"}`, async (t) => {
    const e = await embedded(t, "kanban");
    const { notebookWrites: writes, kanbanChanged, conflictHooks } = e.views;
    const { id, updated } = e.note;
    const saved: object[] = [];
    const client = { changed() {}, onSaved(_note: Note, sent: object) { saved.push(sent); }, getHooks: () => conflictHooks(writes) };
    const detach = writes.attach(id, client);
    writes.queue(id, { title: "Renamed" }, client, e.note);
    const { board, card } = addCard(e.note.board!, undefined, { title: "page" });
    await React.act(() => kanbanChanged(id, board, "page", { updated, origin: e.note.board }));
    writes.queue(id, { board }, client, e.note);
    await e.edit("portal");
    if (external) {
      const theirs = addCard(e.note.board!, undefined, { title: "external" }).board;
      const response = await e.app.request(e.path, {
        method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ board: theirs, base: updated }),
      });
      assert.equal(response.status, 200);
    }
    const before = e.latest();
    const saving = writes.flushTarget(id);
    await tick();
    assert.deepEqual(patchBody(e.last("PATCH")), { title: "Renamed" });
    await e.reply(e.last("PATCH"));
    assert.ok((await saving).ok);
    assert.deepEqual(saved, [{ title: "Renamed" }]);
    detach();
    e.take();
    await tick();
    const portal = e.last("PATCH");
    assert.equal(patchBody(portal).base, external ? updated : e.latest().updated);
    await e.reply(portal, external ? 409 : 200);
    assert.equal(e.latest().title, "Renamed");
    if (external) {
      assert.deepEqual(e.latest().board, before.board);
      assert.equal(e.a.state, "blocked");
    } else {
      assert.equal(e.latest().board!.cards[card.id].title, "page");
      assert.equal(e.latest().board!.cards[e.card.id].title, "portal");
      await e.release();
    }
  });
}

test("a portal acknowledgement advances the next page edit on that board", async (t) => {
  const e = await embedded(t, "kanban");
  const { notebookWrites: writes, kanbanChanged, conflictHooks } = e.views;
  const { id, updated } = e.note;
  const client = { changed() {}, onSaved() {}, getHooks: () => conflictHooks(writes) };
  const detach = writes.attach(id, client);
  await e.edit("portal");
  const origin = e.views.latestBoard(id);
  e.window.dispatchEvent(new e.window.Event("pagehide"));
  await tick();
  await e.reply(e.last("PATCH"));
  const saved = e.latest();
  const board = saved.board!;
  board.cards[e.card.id].title = "page";
  await React.act(() => kanbanChanged(id, board, "page", { updated, origin }));
  writes.queue(id, { board }, client, e.note);
  const saving = writes.flushTarget(id);
  await tick();
  assert.equal(patchBody(e.last("PATCH")).base, saved.updated);
  await e.reply(e.last("PATCH"));
  assert.ok((await saving).ok);
  assert.equal(e.latest().board!.cards[e.card.id].title, "page");
  await e.edit("back in portal");
  e.take();
  await tick();
  assert.equal(patchBody(e.last("PATCH")).base, e.latest().updated);
  await e.reply(e.last("PATCH"));
  assert.equal(e.latest().board!.cards[e.card.id].title, "back in portal");
  detach();
  await e.release();
});

test("discarding a detached page draft reloads the mounted portal and releases its guard", async (t) => {
  const e = await embedded(t, "kanban");
  const { notebookWrites: writes, kanbanChanged, conflictHooks } = e.views;
  const { id, updated } = e.note;
  const client = { changed() {}, onSaved() {}, getHooks: () => conflictHooks(writes) };
  const detach = writes.attach(id, client);
  const board = e.latest().board!;
  board.cards[e.card.id].title = "discarded";
  await React.act(() => kanbanChanged(id, board, "page", { updated, origin: e.note.board }));
  writes.queue(id, { board }, client, e.note);
  detach();
  await tick();
  await e.fail(e.last("PATCH"));
  const previous = e.last("GET");
  await React.act(async () => { assert.ok(writes.discardFailed(id)); await tick(); });
  assert.notEqual(e.last("GET").id, previous.id);
  await e.reply(e.last("GET"));
  assert.equal(e.views.latestBoard(id)!.cards[e.card.id].title, "initial");
  assert.match(e.window.document.querySelector(".kb-card")!.textContent!, /initial/);
  e.take();
  await tick();
  await e.release();
});

for (const recover of ["save", "discard", "archive", "archive patch", "patch only"] as const) {
  test(`a missing Web target retains its guarded HTML until recovery via ${recover}`, async (t) => {
    const e = await embedded(t, "web");
    const html = "<p>draft ✓</p>";
    await e.edit(html);
    const archive = recover.startsWith("archive");
    const patch = recover !== "archive";
    if (patch) {
      e.window.dispatchEvent(new e.window.Event("pagehide"));
      await tick();
    }
    const res = await e.app.request(e.path + (archive ? "/archive" : ""), archive
      ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ archived: true }) }
      : { method: "DELETE", headers: { "content-type": "application/json" } });
    assert.equal(res.status, 200);
    if (recover !== "patch only" && recover !== "archive patch") {
      e.window.dispatchEvent(new e.window.CustomEvent("etude:web-changed", { detail: e.note.id }));
      await e.reply(e.last("GET"), archive ? 200 : 404);
    }
    if (patch) await e.reply(e.last("PATCH"), archive ? 409 : 404);
    if (recover === "archive patch") {
      const get = e.last("GET");
      assert.ok(get.id > e.last("PATCH").id);
      await e.reply(get);
    }
    const button = (key: string) => {
      const el = [...e.window.document.querySelectorAll("button")].find((el) => el.textContent === "notes.editor.portal." + key);
      assert.ok(el, key);
      return el;
    };
    const copy = button("copyDraft"), save = button("saveDraft"), discard = button("discardDraft");
    let copied = "";
    Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => { copied = text; } } });
    t.after(() => { Reflect.deleteProperty(navigator, "clipboard"); });
    await React.act(async () => copy.click());
    assert.equal(copied, html);
    e.window.confirm = () => false;
    await React.act(() => discard.click());
    e.take();
    await tick();
    assert.equal(e.a.state, "blocked");
    assert.equal(e.patches().length, patch ? 1 : 0);
    if (recover === "save") {
      await React.act(async () => { save.click(); await tick(); });
      await React.act(async () => e.fail(e.last("POST")));
      assert.ok(button("saveDraft"));
      await React.act(async () => { button("saveDraft").click(); await tick(); });
      const request = e.last("POST");
      assert.equal(patchBody(request).kind, "web");
      assert.equal(patchBody(request).content, html);
      await e.reply(request);
      const created = e.updates.at(-1)!.id;
      assert.notEqual(created, e.note.id);
      assert.equal((await (await e.app.request("/api/notes/" + created)).json()).content, html);
    } else {
      e.window.confirm = () => true;
      await React.act(() => discard.click());
      assert.ok(!e.window.document.querySelector(".note-embed-code"));
    }
    e.take();
    await tick();
    await e.release();
  });
}

test("Kanban takeover saves a focused CardSheet title without blur", async (t) => {
  const e = await embedded(t, "kanban");
  await e.edit("edited title");
  assert.ok(e.window.document.activeElement?.matches(".kb-sheet-title"));
  e.take();
  await tick();
  assert.equal(patchBody(e.last("PATCH")).base, e.note.updated);
  await e.reply(e.last("PATCH"));
  await e.release();
  assert.equal(e.latest().board!.cards[e.card.id].title, "edited title");
});

test("a detached Kanban draft conflicts with an external API edit and keeps ownership", async (t) => {
  const e = await embedded(t, "kanban");
  await e.edit("  old   edit ");
  const title = e.window.document.querySelector<HTMLTextAreaElement>(".kb-sheet-title")!;
  assert.equal(title.value, "  old   edit ");
  await React.act(() => title.blur());
  assert.equal(title.value, "old edit");
  await e.detach();
  await e.fail(e.last("PATCH"));
  const board = e.latest().board!;
  board.cards[e.card.id].title = "new edit";
  const res = await e.app.request(e.path, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ board }) });
  assert.equal(res.status, 200);
  e.take();
  await tick();
  assert.equal(e.patches().length, 2);
  await e.reply(e.last("PATCH"), 409);
  assert.equal(e.a.state, "blocked");
  assert.equal(e.b.worker, null);
  assert.ok(!e.worker.sent.some((r) => r.method === "_flush"));
  assert.deepEqual(e.patches().map((r) => patchBody(r).base), [e.note.updated, e.note.updated]);
  assert.equal(e.latest().board!.cards[e.card.id].title, "new edit");
  assert.ok(e.a.error);
  assert.equal((e.a.error.cause as { status: number }).status, 409);
  const external = e.latest().updated;
  await e.open();
  await assert.rejects(e.a.retryHandoff(), lifecycleError);
  assert.equal(e.patches().length, 2);
  await e.edit("reconciled");
  e.take();
  await tick();
  assert.equal(patchBody(e.last("PATCH")).base, external);
  await e.reply(e.last("PATCH"));
  await e.release();
  assert.equal(e.latest().board!.cards[e.card.id].title, "reconciled");
});

async function databaseDraft(t: import("node:test").TestContext, core: Core, initial: Note) {
  const { root } = await editorWindow(t, core);
  type Draft = { change(patch: Partial<Note>): void; saving?: boolean };
  const hooks = await editorModule<{ useDatabaseDraft(note: Note): Draft }>("editor/database-events.ts");
  let draft!: Draft;
  function Editor() {
    draft = hooks.useDatabaseDraft(initial);
    return null;
  }
  await React.act(() => root.render(React.createElement(Editor)));
  return {
    edit: () => React.act(() => draft.change({ database: addRow(initial.database!, { id: "new", props: { title: "Queued" } }) })),
    current: () => draft,
    detach: () => React.act(() => root.render(null)),
  };
}

test("takeover drains the debounced database PATCH before worker flush and transfer", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const collection = await Etude.open(":memory:");
  t.after(() => collection.close());
  const note = collection.notes.create({ title: "Database", kind: "database" });
  const dispatch = await workerRuntime(collection, createApp(collection));
  const draft = await databaseDraft(t, a, note);
  await draft.edit();
  assert.ok(!worker.sent.some((msg) => msg.http?.method === "PATCH"));
  take();
  await tick();
  const patch = worker.sent.at(-1)!;
  assert.equal(patch.http?.method, "PATCH");
  assert.ok(patch.http.url.endsWith("/api/notes/" + note.id));
  const saved = await dispatch(patch);
  assert.ok(saved.ok, saved.error ?? "database PATCH failed");
  assert.equal(a.state, "active");
  assert.equal(b.worker, null);
  assert.ok(!worker.sent.some((msg) => msg.method === "_flush"));
  await React.act(async () => { worker.reply(patch, saved.value); await tick(); });
  assert.ok(!draft.current().saving);
  assert.equal(collection.databases.get(note.id).database.rows.at(-1)?.props.title, "Queued");
  assert.equal(worker.sent.at(-1), worker.flush());
  assert.equal(b.worker, null);
  worker.reply(worker.flush());
  await tick();
  assert.equal(a.state, "released");
  assert.equal(b.state, "active");
});

test("a delayed database PATCH that fails keeps ownership and retries the detached draft", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const collection = await Etude.open(":memory:");
  t.after(() => collection.close());
  const note = collection.notes.create({ title: "Database", kind: "database" });
  const draft = await databaseDraft(t, a, note);
  await draft.edit();
  await draft.detach();
  await tick();
  const patch = worker.sent.at(-1)!;
  assert.equal(patch.http?.method, "PATCH");
  take();
  await tick();
  assert.equal(a.state, "active");
  worker.reply(patch, { status: 503, headers: {}, body: new ArrayBuffer(0) });
  await tick();
  assert.equal(a.state, "blocked");
  assert.equal(a.worker, worker);
  assert.equal(worker.stopped, false);
  assert.equal(b.worker, null);
  assert.ok(!worker.sent.some((msg) => msg.method === "_flush"));
  const retry = a.retryHandoff();
  await tick();
  const second = worker.sent.at(-1)!;
  assert.notEqual(second, patch);
  assert.deepEqual(second.http, patch.http);
  const dispatch = await workerRuntime(collection, createApp(collection));
  const saved = await dispatch(second);
  assert.ok(saved.ok, saved.error ?? "database PATCH failed");
  worker.reply(second, saved.value);
  await tick();
  worker.reply(worker.flush());
  await retry;
  await tick();
  assert.equal(collection.databases.get(note.id).database.rows.at(-1)?.props.title, "Queued");
  assert.equal(b.state, "active");
});

async function courseReader(t: import("node:test").TestContext) {
  const { a, b, worker, take } = await tabs(t);
  const { window, root } = await editorWindow(t, a);
  const container = ({ children }: React.PropsWithChildren) => children;
  const navigations: string[] = [];
  const { CoursePage } = await editorModule<{ CoursePage: React.ComponentType<{ id: string }> }>("pages/course.tsx", {
    "@/lib/router": { navigate: (path: string) => navigations.push(path), withBase: String },
    "@/components/ui/dropdown-menu": {
      DropdownMenu: container, DropdownMenuContent: container, DropdownMenuTrigger: container, DropdownMenuSeparator: () => null,
      DropdownMenuItem: ({ onSelect, children }: React.PropsWithChildren<{ onSelect(): void }>) => React.createElement("button", { onClick: onSelect }, children),
    },
    "@/components/ui/dialog": {
      Dialog: ({ open, children }: React.PropsWithChildren<{ open: boolean }>) => open && children,
      DialogContent: container, DialogDescription: container, DialogFooter: container, DialogHeader: container, DialogTitle: container,
    },
    "@/components/ui/workspace": { Action: "button" },
  });
  const id = "lesson";
  const reply = async (path: string, data: object, status = 200) => {
    const request = worker.sent.at(-1)!;
    assert.ok(request.http?.url.endsWith(path), request.http?.url ?? "missing request");
    await React.act(async () => {
      worker.reply(request, { status, headers: {}, body: new TextEncoder().encode(JSON.stringify(data)).buffer });
      await tick();
    });
  };
  const render = (...keys: string[]) => React.act(() => root.render(keys.map((key) => React.createElement(CoursePage, { id, key }))));
  await render("original");
  await reply("/api/courses/lesson", { id, manifest: { name: "Lesson" }, progress: {} });
  await reply("/frame-course/lesson", {});
  const source = window.document.querySelector("iframe")!.contentWindow;
  const post = (data: object) => React.act(() => {
    window.dispatchEvent(new window.MessageEvent("message", { source, data: { etudeCourse: id, ...data } }));
  });
  const click = async (label: string) => {
    const button = [...window.document.querySelectorAll("button")].find((el) => el.textContent?.trim() === label);
    assert.ok(button, label);
    await React.act(async () => { button.click(); await tick(); });
  };
  return { a, b, worker, take, reply, post, click, window, render, navigations };
}

for (const remove of [false, true]) {
  const action = remove ? "removal" : "reset";
  const course = "/api/courses/lesson";
  const progress = course + "/progress";
  for (const success of [true, false]) {
    test(`reopening during course ${action} waits for DELETE (${success ? "committed, refresh offline" : "failed"})`, async (t) => {
      const { worker, window, render, click, post, reply, b, take, navigations } = await courseReader(t);
      const collection = await Etude.open(":memory:");
      t.after(() => collection.close());
      const store = coursesFor(collection);
      store.install(packageFromHtml("<html><title>Lesson</title><body>Example</body></html>", { id: "lesson" }));
      const dispatch = await workerRuntime(collection, createApp(collection));
      const deliver = async (method: string) => {
        const request = worker.sent.at(-1)!;
        assert.equal(request.http?.method, method);
        const result = await dispatch(request);
        assert.ok(result.ok, result.error ?? "dispatcher failed");
        assert.equal((result.value as { status: number }).status, 200);
        await React.act(async () => { worker.reply(request, result.value); await tick(); });
      };
      const hide = async () => { window.dispatchEvent(new window.Event("pagehide")); await tick(); };
      await post({ kind: "save", state: { lesson: 3 } });
      await hide();
      await deliver("PUT");
      assert.deepEqual(store.getProgress("lesson").state, { lesson: 3 });
      if (remove) await click("decks.course.removeCourse");
      await click(remove ? "decks.common.remove" : "decks.courses.resetProgress");
      const deletion = worker.sent.at(-1)!;
      assert.equal(deletion.http?.method, "DELETE");
      await post({ kind: "save", state: { lesson: 4 } });
      await post({ kind: "progress", summary: { doneCount: 3 } });
      await render();
      await render("reopened");
      assert.equal(worker.sent.at(-1), deletion, "no pre-commit progress GET");
      assert.equal(window.document.querySelector("iframe"), null);
      if (success) {
        await deliver("DELETE");
        assert.deepEqual(navigations, []);
        assert.equal(worker.sent.at(-1)?.http?.method, "GET");
        await reply(course, { error: "offline" }, 503);
        assert.equal(window.document.querySelector("iframe"), null);
        await post({ kind: "save", state: { lesson: 3 } });
        await hide();
        assert.equal(worker.sent.filter((r) => r.http?.method === "PUT").length, 1);
        if (remove) assert.equal(store.get("lesson"), null);
        else assert.deepEqual(store.getProgress("lesson").state, {});
      } else {
        await reply(remove ? course : progress, { error: "offline" }, 503);
        const get = worker.sent.at(-1)!;
        assert.equal(get.http?.method, "GET");
        const stale = await dispatch(get);
        assert.ok(stale.ok, stale.error ?? "dispatcher failed");
        const unload = new window.Event("beforeunload", { cancelable: true });
        window.dispatchEvent(unload);
        assert.ok(unload.defaultPrevented);
        await tick();
        assert.deepEqual(patchBody(worker.sent.at(-1)!), { state: { lesson: 4 }, doneCount: 3 });
        await deliver("PUT");
        assert.deepEqual(store.getProgress("lesson").state, { lesson: 4 });
        assert.equal(store.getProgress("lesson").doneCount, 3);
        // Deliver the earlier read after the buffered PUT has already drained.
        await React.act(async () => { worker.reply(get, stale.value); await tick(); });
        await reply("/frame-course/lesson", {});
        const source = window.document.querySelector("iframe")!.contentWindow!;
        const messages: unknown[] = [];
        source.postMessage = (message: unknown) => { messages.push(message); };
        window.dispatchEvent(new window.MessageEvent("message", { source, data: { etudeCourse: "lesson", kind: "ready" } }));
        assert.deepEqual(messages.at(-1), { etudeCourse: "lesson", kind: "state", state: { lesson: 4 } });
      }
      take();
      await tick();
      worker.reply(worker.flush());
      await tick();
      assert.equal(b.state, "active");
    });
  }

  test(`course ${action} invalidates an already mounted sibling before refresh`, async (t) => {
    const { worker, window, render, click, reply, navigations } = await courseReader(t);
    await render("original", "sibling");
    await reply(course, { id: "lesson", manifest: { name: "Lesson" }, progress: { state: { lesson: 3 } } });
    await reply("/frame-course/lesson", {});
    const source = window.document.querySelectorAll("iframe")[1].contentWindow;
    if (remove) await click("decks.course.removeCourse");
    await click(remove ? "decks.common.remove" : "decks.courses.resetProgress");
    await reply(remove ? course : progress, remove ? { removed: "lesson" } : { reset: "lesson" });
    assert.deepEqual(navigations, remove ? ["/courses"] : []);
    await React.act(() => {
      window.dispatchEvent(new window.MessageEvent("message", {
        source, data: { etudeCourse: "lesson", kind: "save", state: { lesson: 3 } },
      }));
    });
    window.dispatchEvent(new window.Event("pagehide"));
    await tick();
    assert.ok(!worker.sent.some((r) => r.http?.method === "PUT"));
    assert.equal(window.document.querySelector("iframe"), null);
  });
}

for (const remove of [false, true]) {
  test(`a failed course ${remove ? "removal" : "reset"} before debounce preserves lesson progress and its guard`, async (t) => {
    const { b, worker, take, reply, post, click, window } = await courseReader(t);
    const progress = { state: { lesson: 3 }, doneCount: 2 };
    await post({ kind: "save", state: progress.state, summary: { doneCount: progress.doneCount } });
    if (remove) await click("decks.course.removeCourse");
    await click(remove ? "decks.common.remove" : "decks.courses.resetProgress");
    assert.equal(worker.sent.at(-1)?.http?.method, "DELETE");
    const path = "/api/courses/lesson/progress";
    await reply(remove ? "/api/courses/lesson" : path, { error: "offline" }, 503);
    const unload = new window.Event("beforeunload", { cancelable: true });
    window.dispatchEvent(unload);
    assert.ok(unload.defaultPrevented);
    take();
    await tick();
    assert.equal(b.worker, null);
    assert.equal(worker.sent.at(-1)?.http?.method, "PUT");
    assert.deepEqual(patchBody(worker.sent.at(-1)!), progress);
    await reply(path, progress);
    worker.reply(worker.flush());
    await tick();
    assert.equal(b.state, "active");
  });
}

for (const remove of [false, true]) {
  test(`progress arriving during a failed course ${remove ? "removal" : "reset"} wins over the previous lesson`, async (t) => {
    const { worker, post, click, reply, take, b } = await courseReader(t);
    await post({ kind: "save", state: { lesson: 3 } });
    if (remove) await click("decks.course.removeCourse");
    await click(remove ? "decks.common.remove" : "decks.courses.resetProgress");
    await post({ kind: "save", state: { lesson: 4 } });
    await post({ kind: "progress", summary: { doneCount: 3 } });
    assert.equal(worker.sent.at(-1)?.http?.method, "DELETE");
    const path = "/api/courses/lesson/progress";
    await reply(remove ? "/api/courses/lesson" : path, { error: "offline" }, 503);
    take();
    await tick();
    assert.equal(worker.sent.at(-1)?.http?.method, "PUT");
    const progress = { state: { lesson: 4 }, doneCount: 3 };
    assert.deepEqual(patchBody(worker.sent.at(-1)!), progress);
    await reply(path, progress);
    worker.reply(worker.flush());
    await tick();
    assert.equal(b.state, "active");
  });
}

test("a successful reset releases the guard only after DELETE and never replays old progress", async (t) => {
  const { a, b, worker, take, reply, post, click, window } = await courseReader(t);
  await post({ kind: "save", state: { lesson: 3 } });
  await click("decks.courses.resetProgress");
  take();
  await tick();
  assert.equal(a.state, "blocked");
  assert.equal(worker.sent.at(-1)?.http?.method, "DELETE");
  await reply("/api/courses/lesson/progress", { reset: "lesson" });
  await post({ kind: "save", state: { lesson: 3 } });
  await reply("/api/courses/lesson", { error: "offline" }, 503);
  await post({ kind: "save", state: { lesson: 3 } });
  assert.ok(!window.document.querySelector("iframe"));
  const unload = new window.Event("beforeunload", { cancelable: true });
  window.dispatchEvent(unload);
  assert.equal(unload.defaultPrevented, false);
  take();
  await tick();
  assert.ok(!worker.sent.some((r) => r.http?.method === "PUT"));
  worker.reply(worker.flush());
  await tick();
  assert.equal(b.state, "active");
});

test("a reset ignores pre-commit reads and accepts progress only from the new frame", async (t) => {
  const { window, render, post, click, reply, worker } = await courseReader(t);
  await render("original", "loading");
  const stale = worker.sent.at(-1)!;
  assert.equal(stale.http?.method, "GET");
  await click("decks.courses.resetProgress");
  await render("loading");
  await reply("/api/courses/lesson/progress", { reset: "lesson" });
  const fresh = worker.sent.at(-1)!;
  assert.notEqual(fresh.id, stale.id);
  await reply("/api/courses/lesson", { id: "lesson", manifest: { name: "Lesson" }, progress: {} });
  await reply("/frame-course/lesson", {});
  const source = window.document.querySelector("iframe")!.contentWindow;
  await React.act(async () => {
    worker.reply(stale, { status: 503, headers: {}, body: new ArrayBuffer(0) });
    await tick();
  });
  assert.ok(window.document.querySelector("iframe")?.contentWindow === source, "iframe contentWindow preserved");
  await post({ kind: "save", state: { lesson: 3 } });
  await React.act(() => {
    window.dispatchEvent(new window.MessageEvent("message", {
      source, data: { etudeCourse: "lesson", kind: "save", state: { lesson: 1 } },
    }));
  });
  window.dispatchEvent(new window.Event("pagehide"));
  await tick();
  assert.equal(worker.sent.at(-1)?.http?.method, "PUT");
  assert.deepEqual(patchBody(worker.sent.at(-1)!), { state: { lesson: 1 } });
  await reply("/api/courses/lesson/progress", { state: { lesson: 1 } });
});

test("a failed reset restores a failed in-flight lesson save and its newer summary", async (t) => {
  const { worker, take, reply, post, click, window, b } = await courseReader(t);
  const state = { lesson: 3 };
  const path = "/api/courses/lesson/progress";
  await post({ kind: "save", state });
  window.dispatchEvent(new window.Event("pagehide"));
  await tick();
  await post({ kind: "progress", summary: { doneCount: 2 } });
  await click("decks.courses.resetProgress");
  assert.equal(worker.sent.at(-1)?.http?.method, "PUT");
  await reply(path, { error: "offline" }, 503);
  assert.equal(worker.sent.at(-1)?.http?.method, "DELETE");
  await reply(path, { error: "offline" }, 503);
  take();
  await tick();
  assert.equal(worker.sent.at(-1)?.http?.method, "PUT");
  assert.deepEqual(patchBody(worker.sent.at(-1)!), { state, doneCount: 2 });
  await reply(path, { state, doneCount: 2 });
  worker.reply(worker.flush());
  await tick();
  assert.equal(b.state, "active");
});

test("course takeover retries failed lesson state together with progress received during the save", async (t) => {
  const { a, b, worker, take, reply, post } = await courseReader(t);
  const state = { page: 2 };
  await post({ kind: "save", state, summary: { doneCount: 1 } });
  take();
  await tick();
  assert.equal(worker.sent.at(-1)?.http?.method, "PUT");
  await post({ kind: "progress", summary: { doneCount: 2 } });
  const path = "/api/courses/lesson/progress";
  await reply(path, { error: "offline" }, 503);
  assert.equal(a.state, "blocked");
  assert.equal(b.worker, null);
  const retry = a.retryHandoff();
  await tick();
  const progress = { state, doneCount: 2 };
  assert.deepEqual(JSON.parse(new TextDecoder().decode(worker.sent.at(-1)?.http?.body)), progress);
  await reply(path, progress);
  worker.reply(worker.flush());
  await retry;
  await tick();
  assert.equal(b.state, "active");
});

test("local writers drain together, retain failures and unregister when clean", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const { window } = await editorWindow(t, a);
  let pending = true;
  let fail = true;
  const saved = Promise.withResolvers<void>();
  const release = guardLocalSave(() => pending, async () => {
    await saved.promise;
    pending = false;
    return { ok: true };
  });
  let attempts = 0;
  const retry = guardLocalSave(() => fail, async () => {
    attempts++;
    return !fail;
  });
  let detached = false;
  const unmount = guardLocalSave(() => detached, async () => assert.fail("clean writer was unmounted"));
  unmount();
  detached = true;
  take();
  await tick();
  assert.equal(attempts, 1);
  assert.equal(a.state, "active");
  saved.resolve();
  await tick();
  assert.equal(a.state, "blocked");
  assert.equal(b.worker, null);
  assert.ok(!worker.sent.some((msg) => msg.method === "_flush"));
  release();
  fail = false;
  retry();
  pending = true;
  const event = new window.Event("beforeunload", { cancelable: true });
  assert.ok(window.dispatchEvent(event));
  take();
  await tick();
  worker.reply(worker.flush());
  await tick();
  assert.equal(b.state, "active");
});

test("a thrown save or a dirty success retains the lock and the unload warning", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const { window } = await editorWindow(t, a);
  let attempt = 0;
  let dirty = true;
  const release = guardLocalSave(() => dirty, async (leaving) => {
    if (leaving) return false;
    if (++attempt === 1) throw new Error("offline");
    dirty = attempt < 3;
    return true;
  });
  for (let i = 0; i < 2; i++) {
    take();
    await tick();
    assert.equal(a.state, "blocked");
    assert.equal(b.worker, null);
    assert.ok(!window.dispatchEvent(new window.Event("beforeunload", { cancelable: true })));
  }
  take();
  await tick();
  assert.ok(window.dispatchEvent(new window.Event("beforeunload", { cancelable: true })));
  worker.reply(worker.flush());
  await tick();
  assert.equal(b.state, "active");
  release();
});

test("the Settings backup action still talks to the worker", async (t) => {
  const { a, worker } = await tabs(t);
  await editorWindow(t, a);
  const backup = backupLocalCollection();
  const request = worker.sent.at(-1)!;
  assert.equal(request.method, "_backup");
  const bytes = new Uint8Array([1, 2, 3]);
  worker.reply(request, bytes);
  assert.deepEqual(await backup, bytes);
});

test("an editor retains its guard on failed unmount and clears it after a successful retry", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const { window } = await editorWindow(t, a);
  let dirty = true;
  const attempts: boolean[] = [];
  const detach = guardEditorSave(() => dirty, async ({ keepalive }) => {
    attempts.push(keepalive);
    dirty = attempts.length < 3;
  });
  detach();
  await tick();
  take();
  await tick();
  assert.equal(a.state, "blocked");
  assert.equal(b.worker, null);
  const retry = a.retryHandoff();
  await tick();
  assert.deepEqual(attempts, [true, false, false]);
  dirty = true;
  assert.ok(window.dispatchEvent(new window.Event("beforeunload", { cancelable: true })));
  worker.reply(worker.flush());
  await retry;
  await tick();
  assert.equal(b.state, "active");
});

async function draft(t: import("node:test").TestContext, core: Core, target = "draft") {
  const dom = new JSDOM();
  const previous = Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis, { window: dom.window, document: dom.window.document, __etudeCore: core });
  t.after(() => {
    dom.window.close();
    for (const key of ["window", "document", "__etudeCore"]) {
      if (previous[key]) Object.defineProperty(globalThis, key, previous[key]);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const path = "../web/src/pages/notes/note-write-coordinator.ts";
  const { createNoteWriteCoordinator } = await import(path);
  const client = { changed() {}, getHooks() {}, onSaved() {} };
  const writes = createNoteWriteCoordinator({
    async save(id: string, patch: { title: string }) {
      const res = await core.fetch("/api/notes/" + id, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
      if (!res.ok) throw Object.assign(new Error("HTTP " + res.status), { status: res.status });
      return { id, ...patch };
    },
  });
  const unmount = writes.mount();
  const detach = writes.attach(target, client);
  let mounted = true;
  const close = () => {
    if (!mounted) return;
    mounted = false;
    detach();
    unmount();
  };
  t.after(close);
  const edit = (title: string) => writes.queue(target, { title }, client, { id: target });
  edit("before debounce");
  return { writes, edit, close };
}

test("takeover saves a debounced Notebook PATCH before the worker flush and lock transfer", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const collection = await Etude.open(":memory:");
  t.after(() => collection.close());
  const note = collection.notes.create({ title: "Before" });
  const dispatch = await workerRuntime(collection, createApp(collection));
  const { writes } = await draft(t, a, note.id);
  take();
  take();
  await tick();
  const patch = worker.sent.at(-1)!;
  assert.equal(patch.http?.method, "PATCH");
  assert.ok(patch.http.url.endsWith("/api/notes/" + note.id));
  assert.equal(worker.sent.some((msg) => msg.method === "_flush"), false);
  assert.equal(b.worker, null);
  const saved = await dispatch(patch);
  assert.ok(saved.ok, saved.error ?? "PATCH failed");
  worker.reply(patch, saved.value);
  await tick();
  assert.equal(writes.has(note.id), false);
  assert.equal(worker.sent.at(-1), worker.flush());
  assert.equal(collection.notes.get(note.id).title, "before debounce");
  const flushed = await dispatch(worker.flush());
  assert.ok(flushed.ok, flushed.error ?? "flush failed");
  worker.reply(worker.flush(), flushed.value);
  await tick();
  assert.equal(a.state, "released");
  assert.equal(b.state, "active");
});

test("a request body still being read must settle before handoff", async (t) => {
  const body = Promise.withResolvers<ArrayBuffer>();
  const { a, b, worker, take } = await tabs(t, class extends Request {
    override arrayBuffer() { return body.promise; }
  });
  const saving = a.fetch("/pending", { method: "PATCH", body: "delayed" });
  take();
  await tick();
  assert.equal(worker.sent.some((msg) => msg.method === "_flush"), false);
  body.reject(new Error("could not read body"));
  await assert.rejects(saving, /could not read body/);
  await tick();
  assert.equal(a.state, "blocked");
  assert.equal(worker.stopped, false);
  assert.equal(b.worker, null);
});

test("cancelling a slow body read releases its handoff wait without sending a late write", async (t) => {
  const body = Promise.withResolvers<ArrayBuffer>();
  const { a, b, worker, take } = await tabs(t, class extends Request {
    override arrayBuffer() { return body.promise; }
  });
  const controller = new AbortController();
  const saving = a.fetch("/cancel", { method: "PATCH", signal: controller.signal });
  take();
  await tick();
  controller.abort();
  await assert.rejects(saving, { name: "AbortError" });
  await tick();
  worker.reply(worker.flush());
  body.resolve(new ArrayBuffer(0));
  await tick();
  assert.equal(worker.sent.some((msg) => msg.http), false);
  assert.equal(b.state, "active");
});

test("a failed Notebook PATCH keeps the worker usable and the same draft can retry", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const { writes } = await draft(t, a);
  take();
  await tick();
  const patch = worker.sent.at(-1)!;
  assert.equal(patch.http?.method, "PATCH");
  worker.reply(patch, { status: 503, headers: {}, body: new ArrayBuffer(0) });
  await tick();
  assert.equal(a.state, "blocked");
  assert.match(a.error!.message, /HTTP 503/);
  assert.equal(writes.recover("draft").title, "before debounce");
  assert.equal(worker.stopped, false);
  assert.equal(worker.sent.some((msg) => msg.method === "_flush"), false);
  assert.equal(b.worker, null);
  const retry = a.retryHandoff();
  await tick();
  const second = worker.sent.at(-1)!;
  assert.notEqual(second, patch);
  assert.deepEqual(second.http, patch.http);
  worker.reply(second, { status: 204, headers: {} });
  await tick();
  worker.reply(worker.flush());
  await retry;
  await tick();
  assert.equal(b.state, "active");
});

test("a detached failed draft still guards handoff after the Notebook unmounts", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const { writes, close } = await draft(t, a);
  close();
  take();
  await tick();
  const patch = worker.sent.at(-1)!;
  assert.equal(patch.http?.method, "PATCH");
  worker.reply(patch, { status: 404, headers: {}, body: new ArrayBuffer(0) });
  await tick();
  assert.equal(a.state, "blocked");
  assert.equal(b.worker, null);
  assert.equal(writes.failedDetachedDrafts()[0].copyText(), "before debounce");
  assert.equal(writes.discardFailed("draft"), true);
  take();
  await tick();
  worker.reply(worker.flush());
  await tick();
  assert.equal(b.state, "active");
});

test("edits queued during the last worker flush still prevent release", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const { writes, edit } = await draft(t, a);
  take();
  await tick();
  worker.reply(worker.sent.at(-1)!, { status: 204, headers: {} });
  await tick();
  edit("late edit");
  worker.reply(worker.flush());
  await tick();
  assert.equal(a.state, "blocked");
  assert.equal(worker.stopped, false);
  assert.equal(b.worker, null);
  assert.equal(writes.recover("draft").title, "late edit");
  const saving = writes.flushTarget("draft");
  await tick();
  worker.reply(worker.sent.at(-1)!, { status: 204, headers: {} });
  assert.equal((await saving).ok, true);
});

test("pending, failed and throwing barriers block transfer until unsubscribed", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  for (const barrier of [() => false, () => ({ ok: true, status: "pending" }), () => ({ ok: false, status: "failed" }), async () => { throw new Error("blocked"); }]) {
    const release = a.registerBeforeHandoff(barrier);
    take();
    await tick();
    assert.equal(a.state, "blocked");
    assert.equal(worker.sent.some((msg) => msg.method === "_flush"), false);
    assert.equal(b.worker, null);
    release();
  }
  take();
  await tick();
  worker.reply(worker.flush());
  await tick();
  assert.equal(b.state, "active");
});
