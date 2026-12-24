// Talks to the core worker. `core.call("next", { deck })` calls the engine directly;
// `core.fetch("/api/decks")` is a drop-in `fetch` for the app's own URLs, answered by the worker.
//
// The collection is one SQLite file in the browser's private storage (OPFS), and only one worker
// can hold it open. So only one tab runs the core: a tab takes the "etude-collection" lock before it
// starts its worker. A second tab says Etude is open elsewhere and waits; "Use it here" asks the
// other tab to let go, and that one steps aside the same way.
import { isAutomatedBrowser } from "../core/traffic-core.ts";
import { nativeError, type NativeHandler } from "./native-chatgpt.ts";
import type { StorageProblem } from "./storage-check.ts";
import { BrowserCollectionLifecycleError, type BrowserArgs, type BrowserMethod, type BrowserRequest, type BrowserResult, type CallArgs, type CollectionState, type HttpResult, type WorkerRequest, type WorkerResponse } from "./protocol.ts";

const LOCK = "etude-collection";
const FLUSH_TIMEOUT_MS = 2000;
const textEncoder = typeof TextEncoder !== "undefined" ? new TextEncoder() : null;

function syncBody(input: RequestInfo | URL, init: RequestInit): ArrayBuffer | null {
  if (input instanceof Request) return null;
  // Preserve custom Request subclasses (such as test doubles overriding arrayBuffer()).
  const proto = Object.getPrototypeOf(Request.prototype);
  if (proto && Object.getPrototypeOf(proto) !== null) return null;
  const { body } = init;
  if (body == null) return new ArrayBuffer(0);
  if (typeof body === "string") {
    if (!textEncoder) return null;
    const bytes = textEncoder.encode(body);
    return bytes.byteOffset === 0 && bytes.byteLength === bytes.buffer.byteLength && bytes.buffer instanceof ArrayBuffer
      ? bytes.buffer
      : bytes.slice().buffer;
  }
  if (body instanceof ArrayBuffer) return body.slice(0);
  if (ArrayBuffer.isView(body)) {
    const copy = new Uint8Array(body.byteLength);
    copy.set(new Uint8Array(body.buffer, body.byteOffset, body.byteLength));
    return copy.buffer;
  }
  return null;
}
type BarrierResult = boolean | { ok: boolean; status?: string; error?: unknown };
type Barrier = {
  flush: () => BarrierResult | Promise<BarrierResult>;
  busy?: () => boolean;
};
type Pending = {
  resolve(value: unknown): void;
  reject(error: Error): void;
  stream?: ReadableStreamDefaultController<Uint8Array>;
  cleanup?: () => void;
  start?: () => void;
  preparing?: Promise<void>;
};

export function checkWireValue(value: unknown, seen = new Set<object>()) {
  if (typeof value === "function" || typeof value === "symbol") throw new TypeError("Unsupported worker argument");
  if (!value || typeof value !== "object" || seen.has(value)) return;
  if (value instanceof Uint8Array || value instanceof ArrayBuffer || value instanceof Date || (typeof Blob !== "undefined" && value instanceof Blob)) return;
  seen.add(value);
  const array = Array.isArray(value);
  const proto = Object.getPrototypeOf(value);
  if (!array && proto && Object.getPrototypeOf(proto) !== null) throw new TypeError("Expected a plain worker argument");
  for (const key of Reflect.ownKeys(value)) {
    if (!Object.prototype.propertyIsEnumerable.call(value, key)) continue;
    if (typeof key === "symbol") throw new TypeError("Unsupported worker argument property");
    if (array) {
      const index = Number(key);
      if (!Number.isInteger(index) || index < 0 || index >= value.length || String(index) !== key) {
        throw new TypeError("Worker arrays may only contain indexed elements");
      }
    }
    checkWireValue((value as Record<string, unknown>)[key], seen);
  }
}

export function startCore(opts: { native?: NativeHandler; platform?: "ios" | "android" | "web" } = {}) {
  let worker: Worker | null = null;
  let state: CollectionState = "acquiring";
  let error: BrowserCollectionLifecycleError | null = null;
  let n = 0;
  const pending = new Map<number, Pending>();
  const barriers = new Set<Barrier>();
  let preparingHandoff = false;
  const active = () => state === "active" || state === "blocked";
  const post = (message: WorkerRequest, transfer: Transferable[] = []) => worker!.postMessage(message, transfer);
  const remove = (id: number) => {
    const entry = pending.get(id);
    pending.delete(id);
    entry?.cleanup?.();
    return entry;
  };
  const rejectRequest = (id: number, reason: Error) => {
    const entry = remove(id);
    if (entry?.stream) entry.stream.error(reason);
    else entry?.reject(reason);
  };
  const rejectAll = (reason: Error) => {
    for (const id of pending.keys()) rejectRequest(id, reason);
  };
  const stop = (reason: BrowserCollectionLifecycleError) => {
    state = reason.state;
    error = reason;
    if (worker) {
      worker.onmessage = worker.onerror = worker.onmessageerror = null;
      worker.terminate();
      worker = null;
    }
    dropLeaving();
    rejectAll(reason);
    lock.release(state === "released");
  };
  const crash = (cause: unknown) => stop(new BrowserCollectionLifecycleError("failed", String(cause), cause));

  const onmessage = ({ data: d }: MessageEvent<WorkerResponse>) => {
    if ("native" in d) {
      const { nid, op, args } = d.native;
      const w = worker;
      if (!opts.native) return post({ nativeReply: nid, ok: false, error: "no native host in this build" });
      void opts.native(op, args).then(
        (value) => { if (worker === w) post({ nativeReply: nid, ok: true, value }); },
        (e) => { if (worker === w) post({ nativeReply: nid, ok: false, error: nativeError(e) }); },
      );
      return;
    }
    const p = pending.get(d.id);
    if (!p) return;
    if ("chunk" in d) return p.stream?.enqueue(new Uint8Array(d.chunk));
    if ("end" in d) return remove(d.id)?.stream?.close();
    if (!d.ok) return rejectRequest(d.id, new Error(d.error));
    if (p.stream) return;
    p.resolve(d.value);
    if (!p.stream) remove(d.id);
  };

  const unavailable = () => error ?? new BrowserCollectionLifecycleError(state, "Collection is changing tabs");
  const isNativeMobile = opts.platform === "ios" || opts.platform === "android";
  let releasedForPagehide = false;
  /** The worker let go at pagehide, still saving and closing its files. No other starts until it's done. */
  let leaving: Worker | null = null;
  let leavingTimer: ReturnType<typeof setTimeout> | undefined;
  const dropLeaving = () => {
    clearTimeout(leavingTimer);
    if (!leaving) return;
    leaving.onmessage = leaving.onerror = leaving.onmessageerror = null;
    leaving.terminate();
    leaving = null;
  };
  const left = () => {
    dropLeaving();
    // Something was asked while it was closing.
    if (releasedForPagehide && !worker && state === "active" && pending.size) respawn();
  };
  const respawn = () => {
    if (leaving) return;
    releasedForPagehide = false;
    spawnWorker();
  };
  const spawnWorker = () => {
    const w = new Worker(new URL("./worker.ts", import.meta.url), { type: "module" });
    w.onmessage = onmessage;
    w.onerror = (ev) => crash(`Etude worker error: ${ev.message || ev.error?.message || "core worker crashed"}`);
    w.onmessageerror = () => crash("Etude worker message could not be deserialized");
    worker = w;
    post({ hello: { native: !!opts.native, platform: opts.platform ?? "web", automated: isAutomatedBrowser(navigator) } });
    state = "active";
    for (const entry of pending.values()) entry.start?.();
    return w;
  };
  const request = <T>(
    start: (id: number) => void, decode: (value: unknown, id: number) => T, signal?: AbortSignal, handoff = false,
  ): Promise<T> => new Promise((resolve, reject) => {
    if (!handoff && state !== "acquiring" && !active()) return reject(unavailable());
    if (!worker && releasedForPagehide && state === "active") respawn();
    const id = ++n;
    const entry: Pending = {
      resolve(value) {
        try {
          resolve(decode(value, id));
        } catch (e) {
          remove(id);
          reject(e);
        }
      },
      reject,
    };
    pending.set(id, entry);
    if (signal) {
      const abort = () => {
        rejectRequest(id, signal.reason instanceof Error ? signal.reason : new DOMException("The operation was aborted.", "AbortError"));
        if (worker) post({ cancel: id });
      };
      if (signal.aborted) return abort();
      signal.addEventListener("abort", abort, { once: true });
      entry.cleanup = () => signal.removeEventListener("abort", abort);
    }
    const run = () => {
      delete entry.start;
      try {
        start(id);
      } catch (e) {
        rejectRequest(id, e as Error);
      }
    };
    if (worker) run();
    else entry.start = run;
  });

  const handoff = async () => {
    if (!worker || preparingHandoff || (!active() && state !== "failed")) throw unavailable();
    // A failed frontend save still needs the owning tab's transport to retry.
    preparingHandoff = true;
    state = "active";
    error = null;
    const batch = new Set(barriers);
    const checkDrafts = () => {
      for (const barrier of barriers) {
        if (!batch.has(barrier) || barrier.busy?.()) throw new Error("Changes are still pending");
      }
    };
    const blocked = (cause: unknown) => {
      if (!worker) throw unavailable();
      state = "blocked";
      error = new BrowserCollectionLifecycleError(state, `Collection handoff blocked: ${String(cause)}`, cause);
      lock.notifyBlocked();
      return error;
    };
    // A fetch can already own an id but still be reading its body on this thread.
    const bodyReads = () => [...pending.values()].flatMap((entry) => entry.preparing ?? []);
    try {
      const checks = [...batch].map(async ({ flush }) => {
        const value = await flush();
        if (value === true) return;
        if (!value || !value.ok || value.status === "pending" || value.status === "failed") {
          throw (value && value.error) || new Error("Changes could not be saved");
        }
      });
      const results = await Promise.allSettled([...checks, ...bodyReads()]);
      for (const result of results) if (result.status === "rejected") throw result.reason;
      if (bodyReads().length) throw new Error("Request body still pending");
      checkDrafts();
      if (!worker) throw unavailable();
      state = "releasing";
    } catch (cause) {
      throw blocked(cause);
    } finally {
      preparingHandoff = false;
    }
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      await request((id) => {
        timer = setTimeout(() => rejectRequest(id, new Error("Timed out saving collection")), FLUSH_TIMEOUT_MS);
        post({ id, method: "_flush", args: [], handoff: true });
      }, () => undefined, undefined, true);
    } catch (cause) {
      // The VFS requeues failed writes. Only this worker can retry them.
      if (!worker) throw error ?? cause;
      state = "failed";
      error = new BrowserCollectionLifecycleError(state, `Collection handoff failed: ${String(cause)}`, cause);
      rejectAll(error);
      throw error;
    } finally {
      clearTimeout(timer);
    }
    if (!worker) throw unavailable();
    try {
      checkDrafts();
    } catch (cause) {
      const reason = blocked(cause);
      // The worker has already closed its event streams for the handoff.
      rejectAll(reason);
      throw reason;
    }
    stop(new BrowserCollectionLifecycleError("released", "Collection moved to another tab"));
  };
  // Capacitor mobile apps run a single WebView — skip cross-tab navigator.locks / BroadcastChannel arbitration.
  const lock = isNativeMobile
    ? { ready: Promise.resolve(), release() {}, notifyBlocked() {} }
    : takeCollection(() => {
        if (!preparingHandoff && (active() || (state === "failed" && worker))) {
          void handoff().catch((e) => console.warn(e));
        }
      });
  void lock.ready.then(() => {
    spawnWorker();
  }).catch(crash);

  // WebKit (iOS WKWebView / Safari) can leave OPFS SyncAccessHandle locks stranded across reload or BFCache
  // if a worker stays alive past pagehide. A page kept for later freezes with its worker, so that one is terminated
  // at once (what it had was saved when the page was hidden) and pageshow starts another. A page that's going away
  // lets its worker finish saving and close the files itself.
  if (typeof window !== "undefined") {
    if (typeof document !== "undefined") {
      document.addEventListener("visibilitychange", () => {
        if (document.visibilityState === "hidden" && worker && state === "active") post({ id: ++n, method: "_flush", args: [] });
      });
    }
    window.addEventListener("pagehide", (ev) => {
      const w = worker;
      if (!w) return;
      releasedForPagehide = true;
      worker = null;
      dropLeaving();
      leaving = w;
      const releaseId = ++n;
      w.onmessage = ({ data }: MessageEvent<WorkerResponse>) => {
        if ("id" in data && data.id === releaseId) left();
      };
      w.onerror = w.onmessageerror = left;
      try {
        w.postMessage({ id: releaseId, method: "_release", args: [] });
        leavingTimer = setTimeout(left, FLUSH_TIMEOUT_MS);
      } catch {
        dropLeaving();
      }
      if (ev.persisted) dropLeaving();
      rejectAll(new Error("page hidden"));
    });
    window.addEventListener("pageshow", (ev) => {
      if (ev.persisted && releasedForPagehide && !worker && state === "active") {
        dropLeaving();
        respawn();
      }
    });
  }

  return {
    get worker() { return worker; },
    get state() { return state; },
    get error() { return error; },
    registerBeforeHandoff(flush: Barrier["flush"], busy?: Barrier["busy"]) {
      const barrier = { flush, busy };
      barriers.add(barrier);
      return () => { barriers.delete(barrier); };
    },
    retryHandoff() {
      if ((state !== "failed" && state !== "blocked") || !worker) return Promise.reject(unavailable());
      return handoff();
    },
    call<K extends BrowserMethod, A extends BrowserArgs<K>>(method: K, ...args: CallArgs<A>): Promise<BrowserResult<K>> {
      // The pending id correlates this method's wire result with its caller.
      const message = { method, args } as BrowserRequest;
      return request((id) => {
        checkWireValue(args);
        post({ id, ...message });
      }, (value) => value as BrowserResult<K>);
    },
    async fetch(input: RequestInfo | URL, init: RequestInit = {}): Promise<Response> {
      if (!active() && state !== "acquiring") throw unavailable();
      const req = new Request(input instanceof Request ? input : new URL(String(input), location.href), init);
      const { method, url } = req;
      const headers = Object.fromEntries(req.headers.entries());
      const immediate = method === "GET" || method === "HEAD" ? null : syncBody(input, init);
      return request((id) => {
        if (method === "GET" || method === "HEAD") return post({ id, http: { method, url, headers, body: null } });
        if (immediate !== null) return post({ id, http: { method, url, headers, body: immediate } }, [immediate]);
        const entry = pending.get(id)!;
        // Aborting a Request doesn't necessarily stop a stream supplying its body.
        const cancelled = Promise.withResolvers<void>();
        const cleanup = entry.cleanup;
        entry.cleanup = () => { cleanup?.(); cancelled.resolve(); };
        const reading = req.arrayBuffer().then((body) => {
          if (!pending.has(id)) return;
          delete entry.preparing;
          entry.cleanup = cleanup;
          post({ id, http: { method, url, headers, body } }, [body]);
        });
        entry.preparing = Promise.race([reading, cancelled.promise]);
        void entry.preparing.catch((e) => rejectRequest(id, e));
      }, (value, id) => {
        const out = value as HttpResult;
        if ("stream" in out) {
          const body = new ReadableStream<Uint8Array>({
            start: (controller) => { pending.get(id)!.stream = controller; },
            cancel: () => { if (remove(id)) post({ cancel: id }); },
          });
          return new Response(body, out);
        }
        return new Response(method === "HEAD" || [204, 205, 304].includes(out.status) ? null : out.body, out);
      }, req.signal);
    },
  };
}

function takeCollection(onTake: () => void) {
  const ready = Promise.withResolvers<void>();
  const held = Promise.withResolvers<void>();
  const locks = navigator.locks;
  const channel = locks && typeof BroadcastChannel !== "undefined" ? new BroadcastChannel("etude-tabs") : null;
  let cover: HTMLElement | null = null;
  const setCoverNotice = (text: string) => {
    const note = cover?.querySelector<HTMLElement>("[data-etude-handoff-status]");
    if (!note) return;
    note.textContent = text;
    note.style.display = text ? "block" : "none";
  };
  const listenWhileCovered = () => {
    if (!channel) return;
    channel.onmessage = (e) => {
      if (e.data === "handoff-blocked") {
        setCoverNotice("The other tab has unsaved changes. Save or discard them there, then try again.");
      }
    };
  };
  const useHere = () => {
    setCoverNotice("");
    channel?.postMessage("take");
  };
  const acquire = () => {
    cover?.remove();
    cover = null;
    channel!.onmessage = (e) => { if (e.data === "take") onTake(); };
    ready.resolve();
    return held.promise;
  };
  if (!channel) ready.resolve();
  else {
    void locks.request(LOCK, { ifAvailable: true }, (lock) => {
      if (lock) return acquire();
      cover = showCover(false, useHere);
      listenWhileCovered();
      void locks.request(LOCK, acquire).catch(ready.reject);
    }).catch(ready.reject);
  }
  return {
    ready: ready.promise,
    notifyBlocked() {
      channel?.postMessage("handoff-blocked");
    },
    release(moved: boolean) {
      held.resolve();
      if (!channel) return;
      channel.onmessage = null;
      if (!moved) return channel.close();
      cover = showCover(true, useHere);
      listenWhileCovered();
      // This page's state left with the worker. Reload when the lock returns.
      void locks.request(LOCK, () => location.reload()).catch((e) => console.warn(e));
    },
  };
}

/** Covers the page: the collection is open in another tab. */
function showCover(movedAway: boolean, useHere: () => void): HTMLElement {
  document.querySelector(".et-boot")?.remove();
  const el = document.createElement("div");
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-labelledby", "etude-tab-cover-h");
  el.dataset.etudeTabCover = "";
  el.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;background:var(--background,#0b0b0b);color:var(--foreground,#f2f2f2);font:15px/1.5 Inter,system-ui,sans-serif;text-align:center";
  el.innerHTML = `<div style="max-width:340px">
    <img src="${import.meta.env.BASE_URL}logo.svg" alt="" width="72" height="72" style="display:block;margin:0 auto 16px">
    <h1 id="etude-tab-cover-h" style="font-size:20px;font-weight:600;margin:0 0 6px">Etude is open in another tab</h1>
    <p style="margin:0 0 20px;opacity:.65">${movedAway ? "You moved it to another tab." : "Your collection can be open in one tab at a time."} Close that tab, or keep studying here.</p>
    <p data-etude-handoff-status role="status" style="display:none;margin:0 0 16px;font-size:13px;color:var(--destructive,#f87171)"></p>
    <button type="button" style="font:inherit;font-weight:600;padding:10px 22px;border:0;border-radius:999px;background:var(--foreground,#f2f2f2);color:var(--background,#0b0b0b);cursor:pointer">Use it here</button>
  </div>`;
  el.querySelector("button")!.addEventListener("click", useHere);
  document.body.appendChild(el);
  return el;
}

/** Covers the page: this window has no storage for the collection. */
export function showStorageCover(problem: StorageProblem): HTMLElement {
  document.querySelector(".et-boot")?.remove();
  const el = document.createElement("div");
  el.setAttribute("role", "dialog");
  el.setAttribute("aria-modal", "true");
  el.setAttribute("aria-labelledby", "etude-storage-cover-h");
  el.dataset.etudeStorageCover = problem;
  el.style.cssText =
    "position:fixed;inset:0;z-index:2147483647;display:grid;place-items:center;padding:24px;background:var(--background,#0b0b0b);color:var(--foreground,#f2f2f2);font:15px/1.5 Inter,system-ui,sans-serif;text-align:center";
  const why =
    problem === "unavailable"
      ? "Etude couldn't open this browser's local storage. Try again, or open Etude in a regular window with site data enabled."
      : problem === "unsupported"
        ? "This browser doesn't give websites the private storage Etude keeps your collection in. Try a recent Firefox, Chrome, Edge or Safari."
        : "This window doesn't let websites keep data, so your collection has nowhere to live. Private windows do this, and so does blocking cookies and site data for this site. Open Etude in a normal window, or allow site data here.";
  el.innerHTML = `<div style="max-width:380px">
    <img src="${import.meta.env.BASE_URL}logo.svg" alt="" width="72" height="72" style="display:block;margin:0 auto 16px">
    <h1 id="etude-storage-cover-h" style="font-size:20px;font-weight:600;margin:0 0 6px">Etude can't save in this window</h1>
    <p style="margin:0 0 20px;opacity:.65"></p>
    <button type="button" style="font:inherit;font-weight:600;padding:10px 22px;border:0;border-radius:999px;background:var(--foreground,#f2f2f2);color:var(--background,#0b0b0b);cursor:pointer">Try again</button>
  </div>`;
  el.querySelector("p")!.textContent = why;
  el.querySelector("button")!.addEventListener("click", () => location.reload());
  document.body.appendChild(el);
  return el;
}
