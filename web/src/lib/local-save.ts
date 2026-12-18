import type { BrowserCoreClient, BrowserMethod } from "../../../src/browser/protocol.ts";
import { jsonFetch } from "./http.ts";
import { isLocal } from "./transport.ts";

type SaveResult = boolean | { ok: boolean; status?: string; error?: unknown };

// Shared by the native bridge and writers that must not pull in the app's API client.
const workerCore = () => (globalThis as { __etudeCore?: BrowserCoreClient<BrowserMethod> }).__etudeCore ?? null;
export const localCore = (): BrowserCoreClient | null => workerCore();
export const backupLocalCollection = () => workerCore()?.call("_backup");

// The client awaits all writers, then checks busy again on both sides of the worker flush.
export function registerBeforeHandoff(busy: () => boolean, flush: () => Promise<SaveResult>) {
  return localCore()?.registerBeforeHandoff(flush, busy);
}

// Closing the tab stops its worker even when keepalive was requested.
export function guardLocalSave(busy: () => boolean, flush: (leaving: boolean) => Promise<SaveResult>) {
  const unregister = registerBeforeHandoff(busy, async () => {
    if (!busy()) return true;
    const result = await flush(false);
    if (typeof result === "object" && !result.ok) return result;
    return busy() ? false : result;
  });
  if (typeof window === "undefined") return () => { unregister?.(); };
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!busy()) return;
    if (unregister || isLocal()) {
      event.preventDefault();
      event.returnValue = true;
    }
    void flush(true).catch(console.error);
  };
  window.addEventListener("beforeunload", beforeUnload);
  return () => {
    unregister?.();
    window.removeEventListener("beforeunload", beforeUnload);
  };
}

// A detached editor still owns its last write, including a failed draft awaiting retry.
export function guardEditorSave(busy: () => boolean, flush: (opts: { keepalive: boolean }) => Promise<void>) {
  let detached = false;
  const save = async (keepalive: boolean) => {
    await flush({ keepalive });
    const clean = !busy();
    if (detached && clean) unguard();
    return clean;
  };
  const unguard = guardLocalSave(busy, save);
  return () => {
    detached = true;
    if (busy()) void save(true).catch(console.error);
    else unguard();
  };
}

// Keep the normal API path for large bodies and inject its error type to avoid
// loading the whole API client in the native bridge.
export async function saveEditorPatch<P extends { base: string }, N>(
  id: string, patch: P, keepalive: boolean, update: (id: string, patch: P) => Promise<N>,
  ApiError: new (message: string, status: number) => Error,
) {
  if (!keepalive || isLocal() || new TextEncoder().encode(JSON.stringify(patch)).byteLength >= 56_000) return update(id, patch);
  const { res, data } = await jsonFetch<N & { error?: string }>("PATCH", `/api/notes/${encodeURIComponent(id)}`, patch, { keepalive: true });
  if (!res.ok || !data) throw new ApiError(data?.error ?? res.statusText, res.status);
  return data;
}

export function missingEditorTarget(error: unknown): error is Error {
  const status = error instanceof Error && "status" in error ? error.status : undefined;
  return status === 404 || status === 410;
}

// Keep this module usable by the native save bridge without importing the UI.
export function draftRecoveryActions(t: (key: string) => string, toast: {
  success(message: string): unknown;
  error(message: string, options?: { description: string }): unknown;
}, options: {
  busy: boolean;
  newNote: string;
  read(): unknown;
  save(): Promise<void>;
  discard(): void;
}) {
  return [
    {
      label: t("notes.editor.portal.copyDraft"),
      onClick: async () => {
        try {
          await navigator.clipboard.writeText(JSON.stringify(await options.read()));
          toast.success(t("settings.common.copied"));
        } catch (cause) {
          toast.error(t("settings.common.copyFailed"), { description: String(cause) });
        }
      },
    },
    {
      label: t("editor.common.save") + " · " + options.newNote,
      disabled: options.busy,
      onClick: () => void options.save().catch((error: unknown) =>
        toast.error(t("notes.save.error"), { description: String(error) })),
    },
    {
      label: t("notes.editor.portal.discardDraft"),
      disabled: options.busy,
      destructive: true,
      onClick: () => { if (window.confirm(t("compose.discard"))) options.discard(); },
    },
  ];
}

// The preview owns the original bytes until upload succeeds. Keep them off PATCH bodies.
export type BoardPictures = Record<string, { id: string; mimeType: string; dataURL?: string; created?: number }>;
export const pendingPictures = new WeakMap<object, BoardPictures>();

export function copyScene(scene: { files: object; appState: object }, title: string) {
  const pictures = pendingPictures.get(scene);
  return {
    ...scene,
    appState: { ...scene.appState, name: title },
    files: pictures ? { ...scene.files, ...pictures } : scene.files,
  };
}

type EmbeddedDraft = {
  kind: "canvas" | "kanban" | "web";
  id: string;
  title: string;
  error: string;
  busy: boolean;
  copyText(): Promise<string>;
  save(): Promise<void>;
  discard(): void;
  retry?: () => Promise<void>;
};

const detached = new Map<string, EmbeddedDraft>();
const subscribers = new Set<() => void>();
let snapshot: EmbeddedDraft[] = [];
export const detachedEditorDrafts = {
  subscribe(notify: () => void) {
    subscribers.add(notify);
    return () => { subscribers.delete(notify); };
  },
  getSnapshot: () => snapshot,
};

function publish(key: string, entry?: EmbeddedDraft) {
  if (entry) detached.set(key, entry);
  else if (!detached.delete(key)) return;
  snapshot = [...detached.values()];
  for (const notify of subscribers) notify();
}

// Embedded views borrow one queue per note. The queue, including its original
// server precondition, outlives the last view while a draft still needs saving.
export function createEditorWriters<D, N extends { updated: string }>(options: {
  delay: number;
  recovery?: {
    kind: EmbeddedDraft["kind"];
    create(value: D, title: string): Promise<N>;
    copy?(value: D, title: string): unknown;
    clear?(id: string, preview?: D): void;
  };
  save(id: string, value: D, base: string, keepalive: boolean): Promise<N | null>;
  saved?(note: N, value: D): boolean | void;
  isMissing?(error: Error): boolean;
  error(error: Error): void;
}) {
  type Draft = {
    revision: number;
    base: string;
    title: string;
    read(): D | Promise<D>;
    preview?: D;
    detached: boolean;
    failure?: Error;
    conflict?: Error;
    missing?: boolean;
    recovering?: boolean;
  };
  const writers = new Map<string, ReturnType<typeof create>>();
  let revision = 0;
  function create(id: string) {
    const listeners = new Map<(note: N) => void, (() => void) | undefined>();
    function syncRecovery() {
      const config = options.recovery;
      if (!config) return;
      const key = config.kind + ":" + id;
      const draft = pending;
      const error = draft?.conflict ?? draft?.failure;
      if (listeners.size || !draft || !error) return publish(key);
      const current = () => !listeners.size && pending === draft;
      publish(key, {
        id, kind: config.kind, title: draft.title, error: error.message,
        busy: !!(draft.recovering || inFlight.current),
        async copyText() {
          const value = config.copy ? config.copy(draft.preview ?? await draft.read(), draft.title) : await draft.read();
          return typeof value === "string" ? value : JSON.stringify(value);
        },
        async save() {
          if (!current()) return;
          const note = await recover(draft);
          if (note) window.dispatchEvent(new window.Event("etude:notes-changed"));
        },
        discard() { if (current()) discard(draft); },
        retry: draft.conflict ? undefined : async () => { if (current()) await flush(); },
      });
    }
    function changed() {
      syncRecovery();
      for (const notify of listeners.values()) notify?.();
    }
    const inFlight = { current: null as Promise<void> | null };
    let confirmed: string | undefined;
    let pending: Draft | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let leaving = false;
    let unguard: (() => void) | undefined;

    const busy = () => !!pending || !!inFlight.current;
    function cleanup() {
      if (busy()) return;
      clearTimeout(timer);
      unguard?.();
      unguard = undefined;
      if (!listeners.size) writers.delete(id);
    }
    function observe(updated: string) {
      if (confirmed && (id.startsWith("fs:") ? updated === confirmed : updated <= confirmed)) return;
      // A GET can identify a new copy for reconciliation, never acknowledge a PATCH.
      confirmed = updated;
    }
    function missing(error: Error) {
      if (!pending || pending.missing) return;
      clearTimeout(timer);
      pending = { ...pending, conflict: error, missing: true };
      changed();
    }
    function canResolve(draft: Draft) {
      return draft === pending && (draft.conflict || draft.failure) && !draft.recovering && !inFlight.current;
    }
    async function recover(draft: Draft, title = draft.title) {
      if (!options.recovery || !canResolve(draft)) return;
      pending = { ...draft, recovering: true };
      changed();
      try {
        const note = await options.recovery.create(await draft.read(), title);
        if (pending?.revision !== draft.revision) return;
        pending = null;
        cleanup();
        options.recovery?.clear?.(id, draft.preview);
        return note;
      } finally {
        if (pending?.revision === draft.revision) pending = { ...pending, recovering: false };
        changed();
      }
    }
    function discard(draft: Draft) {
      if (!canResolve(draft)) return false;
      pending = null;
      cleanup();
      options.recovery?.clear?.(id, draft.preview);
      changed();
      return true;
    }
    async function drain() {
      while (pending && !pending.conflict) {
        const draft = pending;
        let writing = false;
        try {
          const result = draft.read();
          const value = result instanceof Promise ? await result : result;
          if (draft.revision !== pending?.revision || pending.conflict) continue;
          writing = true;
          const note = await options.save(id, value, draft.base, leaving);
          // A newer local edit can build on our own acknowledgement. A
          // different server snapshot must keep its own precondition.
          if (!pending || pending.missing || pending.base !== draft.base) continue;
          if (note) {
            confirmed = note.updated;
            if (draft.revision !== pending.revision) {
              pending = { ...pending, base: note.updated };
              changed();
            }
          }
          if (draft.revision !== pending.revision) continue;
          pending = null;
          if (note && options.saved?.(note, value) !== false) {
            for (const listener of listeners.keys()) listener(note);
          }
          changed();
        } catch (cause) {
          if (!pending || pending.missing || pending.base !== draft.base) continue;
          const error = cause instanceof Error ? cause : new Error(String(cause));
          if (writing && (options.isMissing ?? missingEditorTarget)(error)) missing(error);
          else if (writing && (cause as { status?: number } | null)?.status === 409) pending = { ...pending, conflict: error };
          if (pending.conflict || pending.revision === draft.revision) {
            if (!pending.conflict) pending = { ...pending, failure: error };
            options.error(error);
            break;
          }
        }
      }
    }
    function flush(opts?: { keepalive?: boolean }) {
      clearTimeout(timer);
      if (pending && !pending.conflict && opts?.keepalive) leaving = true;
      if (inFlight.current) return inFlight.current;
      if (!pending || pending.conflict || pending.recovering) return Promise.resolve();
      inFlight.current = drain().finally(() => {
        inFlight.current = null;
        leaving = false;
        cleanup();
        if (pending?.conflict || pending?.failure) {
          pending = { ...pending };
          changed();
        }
      });
      if (pending?.failure) {
        pending = { ...pending };
        changed();
      }
      return inFlight.current;
    }
    function queue(updated: string, read: Draft["read"], opts?: { preview?: D; prepare?: boolean; title?: string }) {
      if (pending?.missing || pending?.recovering) return;
      // Only an edit made on a freshly opened server copy resolves a detached conflict.
      const reconcile = pending?.conflict && pending.detached && updated === confirmed && updated !== pending.base;
      const base = !pending || reconcile ? updated : pending.base;
      pending = { revision: ++revision, base, title: opts?.title || id, read, preview: opts?.preview, detached: false, conflict: reconcile ? undefined : pending?.conflict };
      unguard ??= guardLocalSave(busy, async (keepalive) => {
        await flush({ keepalive });
        return pending?.conflict ? { ok: false, error: pending.conflict } : !busy();
      });
      clearTimeout(timer);
      changed();
      if (pending.conflict) return;
      if (opts?.prepare) void flush();
      else timer = setTimeout(() => void flush(), options.delay);
    }
    function attach(listener: (note: N) => void, notify?: () => void) {
      listeners.set(listener, notify);
      syncRecovery();
      return () => {
        listeners.delete(listener);
        if (!listeners.size && pending) pending = { ...pending, detached: true };
        cleanup();
        syncRecovery();
      };
    }
    return {
      attach, inFlight, observe, queue, flush, discard, missing, recover,
      get draft() { return pending; },
      get pending() { return pending !== null; },
    };
  }
  return {
    get: (id: string | null) => id ? writers.get(id) : undefined,
    attach(id: string, listener: (note: N) => void, notify?: () => void) {
      const writer = writers.get(id) ?? create(id);
      writers.set(id, writer);
      return writer.attach(listener, notify);
    },
  };
}
