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
  if (!unregister && !isLocal()) return () => {};
  const beforeUnload = (event: BeforeUnloadEvent) => {
    if (!busy()) return;
    event.preventDefault();
    event.returnValue = true;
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
  if (!keepalive || new TextEncoder().encode(JSON.stringify(patch)).byteLength >= 56_000) return update(id, patch);
  const { res, data } = await jsonFetch<N & { error?: string }>("PATCH", `/api/notes/${encodeURIComponent(id)}`, patch, { keepalive: true });
  if (!res.ok || !data) throw new ApiError(data?.error ?? res.statusText, res.status);
  return data;
}

// Embedded views borrow one queue per note. The queue, including its original
// server precondition, outlives the last view while a draft still needs saving.
export function createEditorWriters<D, N extends { updated: string }>(options: {
  delay: number;
  save(id: string, value: D, base: string, keepalive: boolean): Promise<N | null>;
  saved?(note: N, value: D): boolean | void;
  error(error: Error): void;
}) {
  type Draft = { revision: number; base: string; read(): D | Promise<D>; detached: boolean };
  const writers = new Map<string, ReturnType<typeof create>>();
  let revision = 0;
  function create(id: string) {
    const listeners = new Set<(note: N) => void>();
    const inFlight = { current: null as Promise<void> | null };
    let confirmed: string | undefined;
    let pending: Draft | null = null;
    let conflict: Error | null = null;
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
      // Never rebase a live edit on an unrelated refresh. A reopened view can
      // reconcile a conflict by editing the newly loaded server copy.
      if (pending && !pending.detached) return;
      confirmed = updated;
      if (!conflict) pending = null;
      cleanup();
    }
    async function drain() {
      while (pending && !conflict) {
        const draft = pending;
        try {
          const result = draft.read();
          const value = result instanceof Promise ? await result : result;
          if (draft.revision !== pending?.revision) continue;
          const note = await options.save(id, value, draft.base, leaving);
          // A newer local edit can build on our own acknowledgement. A
          // different server snapshot must keep its own precondition.
          if (!pending || pending.base !== draft.base) continue;
          if (note) {
            confirmed = note.updated;
            pending.base = note.updated;
          }
          if (draft.revision !== pending.revision) continue;
          pending = null;
          if (note && options.saved?.(note, value) !== false) {
            for (const listener of listeners) listener(note);
          }
        } catch (cause) {
          if (!pending || pending.base !== draft.base) continue;
          const error = cause instanceof Error ? cause : new Error(String(cause));
          if ((cause as { status?: number } | null)?.status === 409) conflict = error;
          if (conflict || pending.revision === draft.revision) {
            options.error(error);
            break;
          }
        }
      }
    }
    function flush(opts?: { keepalive?: boolean }) {
      clearTimeout(timer);
      if (pending && !conflict && opts?.keepalive) leaving = true;
      if (inFlight.current) return inFlight.current;
      if (!pending || conflict) return Promise.resolve();
      inFlight.current = drain().finally(() => {
        inFlight.current = null;
        leaving = false;
        cleanup();
      });
      return inFlight.current;
    }
    function queue(updated: string, read: Draft["read"], prepare = false) {
      confirmed ??= updated;
      if (conflict && pending?.detached && updated === confirmed && updated !== pending.base) conflict = null;
      const base = conflict && pending ? pending.base : confirmed;
      pending = { revision: ++revision, base, read, detached: false };
      unguard ??= guardLocalSave(busy, async (keepalive) => {
        await flush({ keepalive });
        return conflict ? { ok: false, error: conflict } : !busy();
      });
      clearTimeout(timer);
      if (prepare) void flush();
      else timer = setTimeout(() => void flush(), options.delay);
    }
    function attach(listener: (note: N) => void) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
        if (!listeners.size && pending) pending.detached = true;
        cleanup();
      };
    }
    return { attach, inFlight, observe, queue, flush, get pending() { return pending !== null; } };
  }
  return {
    get: (id: string | null) => id ? writers.get(id) : undefined,
    attach(id: string, listener: (note: N) => void) {
      const writer = writers.get(id) ?? create(id);
      writers.set(id, writer);
      return writer.attach(listener);
    },
  };
}
