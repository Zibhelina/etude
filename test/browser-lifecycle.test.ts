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
import { addRow } from "../src/core/database.ts";
import type { Note } from "../src/core/notes.ts";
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
    external: (id) => !id.startsWith("\0") && !id.endsWith("worker-core.ts") && !id.endsWith("protocol.ts") && !["../core/engine.ts", "../server/app.ts"].includes(id),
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
    for (const value of [list, Object.assign([1], { extra: 3 }), { nested: [Symbol()] }, { fn: () => 0 }]) {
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
async function editorModule<T>(file: string, stubs: Record<string, unknown> = {}) {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/" + file, import.meta.url)),
    resolve: { alias: { "@": fileURLToPath(new URL("../web/src", import.meta.url)) } },
    external: (id) => Object.hasOwn(stubs, id) || id.startsWith("@/components/") || id.startsWith("react") ||
      ["sonner", "lucide-react", "@/lib/i18n", "@/lib/router", "@/lib/theme", "./i18n", "./home", "./router", "./kanban-template"].includes(id),
  });
  const { output } = await bundle.generate({ format: "cjs", dynamicImportInCjs: false });
  await bundle.close();
  const exports = {};
  const shell = { withBase: String, useScheme: () => "light", t: String, translateApiError: String, toast: { error() {} }, useI18n: () => ({ t: String, fmtNumber: String }), THEME_EVENT: "theme", pageScheme: () => "light" };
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

// Mount the production node view and board. Only the Tiptap shell, code input and drawing surface are stand-ins.
async function embedded(t: import("node:test").TestContext, kind: "web" | "canvas" | "kanban") {
  const { a, b, worker, take } = await tabs(t);
  const collection = await Etude.open(":memory:");
  t.after(() => collection.close());
  const { board, card } = addCard(emptyBoard(), undefined, { title: "initial" });
  const note = collection.notes.create({ title: kind, kind, ...(kind === "kanban" ? { board } : {}) });
  const app = createApp(collection);
  const dispatch = await workerRuntime(collection, app);
  const { window, root } = await editorWindow(t, a);
  const { document } = window;
  let code!: (value: string) => void;
  let draw!: (value: object) => void;
  const name = kind === "web" ? "portal" : kind;
  const views = await editorModule<Record<string, { addNodeView(): React.ComponentType<Record<string, unknown>> }>>(`editor/note-${name}.tsx`, {
    "@tiptap/core": { Node: { create: (spec: object) => spec } },
    "@tiptap/react": { NodeViewWrapper: "div", ReactNodeViewRenderer: (view: unknown) => view },
    "./note-resize": { useResizable: () => ({ box: React.useRef(null) }) },
    "./note-embed": { FullButton: () => null, WidgetFrame: () => null, useWidgetRoom: () => ({}) },
    "@/components/live-editor": { AnyCodeEditor: (props: { onChange: typeof code }) => { code = props.onChange; return null; } },
    "@/lib/local-url": {}, "@/lib/sounds": {}, "@excalidraw/excalidraw": {}, "@excalidraw/excalidraw/index.css": {},
    "./canvas-excalidraw": (props: { onChange: typeof draw }) => { draw = props.onChange; return null; },
  });
  const View = views[{ web: "Portal", canvas: "CanvasEmbed", kanban: "KanbanEmbed" }[kind]].addNodeView();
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
  const open = async () => {
    await React.act(() => root.render(React.createElement(View, {
      node: { attrs: { id: note.id, title: kind } }, editor: { isEditable: true }, extension: { options: { links: () => null } },
    })));
    await reply(last("GET"));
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
  const release = async () => {
    assert.equal(b.worker, null);
    await reply(worker.flush());
    assert.equal(a.state, "released");
    assert.equal(b.state, "active");
  };
  await open();
  return { a, b, worker, take, note, card, path, app, latest, patches, last, reply, fail, open, edit, detach, release, window };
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

test("a fresher Portal load retires a failed detached edit without replaying it", async (t) => {
  const e = await embedded(t, "web");
  await e.edit("old edit");
  await e.detach();
  await e.fail(e.last("PATCH"));
  const res = await e.app.request(e.path, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ content: "external" }) });
  assert.equal(res.status, 200);
  await e.open();
  e.take();
  await tick();
  await e.release();
  assert.equal(e.patches().length, 1);
  assert.equal(e.latest().content, "external");
});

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

test("course takeover retries failed lesson state together with progress received during the save", async (t) => {
  const { a, b, worker, take } = await tabs(t);
  const { window, root } = await editorWindow(t, a);
  const { CoursePage } = await editorModule<{ CoursePage: React.ComponentType<{ id: string }> }>("pages/course.tsx");
  const id = "lesson";
  const reply = async (path: string, data: object, status = 200) => {
    const request = worker.sent.at(-1)!;
    assert.ok(request.http?.url.endsWith(path), request.http?.url ?? "missing request");
    await React.act(async () => {
      worker.reply(request, { status, headers: {}, body: new TextEncoder().encode(JSON.stringify(data)).buffer });
      await tick();
    });
  };
  await React.act(() => root.render(React.createElement(CoursePage, { id })));
  await reply("/api/courses/lesson", { id, manifest: { name: "Lesson" }, progress: {} });
  await reply("/frame-course/lesson", {});
  const source = window.document.querySelector("iframe")!.contentWindow;
  const post = (data: object) => React.act(() => {
    window.dispatchEvent(new window.MessageEvent("message", { source, data: { etudeCourse: id, ...data } }));
  });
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
