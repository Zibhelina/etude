import type { Note, NoteDoc } from "@/lib/api";
import { registerBeforeHandoff } from "../../lib/local-save.ts";
import { NoteSaver, type FlushOptions, type FlushResult, type NoteSaverOptions, type SaveHooks, type SaveState } from "../../lib/note-saver.ts";
import { applyNotePatch, resolveDoc, type SavePatch } from "./note-cache.ts";

type Options = Pick<NoteSaverOptions<Note, SavePatch>, "save" | "onError" | "retryMs"> & {
  holdReload?: (busy: () => boolean) => () => void;
};

export interface WriteClient {
  onSaved(note: Note, sent: SavePatch): void;
  getHooks(): SaveHooks<Note, SavePatch> | undefined;
  changed(): void;
  onDiscard?(id: string): void;
  mergePage?(latest: Note): NoteDoc | null | undefined;
  showFile?(latest: Note, content: string): void;
}

type Entry = {
  saver: NoteSaver<Note, SavePatch>;
  snapshot?: Note;
  client: WriteClient;
  error?: string;
};

type DetachedDraft = { id: string; title: string; error: string; copyText(): string };

// A pane borrows a writer. Changing the pane never changes the writer's target or
// sends its draft through the lossy, bounded background queue of another note.
export function createNoteWriteCoordinator(options: Options) {
  const entries = new Map<string, Entry>();
  const clients = new Map<string, WriteClient[]>();
  const viewer = (id: string) => clients.get(id)?.at(-1);
  let unguard: (() => void) | undefined;
  let unregister: (() => void) | undefined;
  let mounts = 0;

  // A phone route can unmount the entire workspace while a detached write is failing.
  function syncHandoff() {
    if (!mounts && !entries.size) {
      unregister?.();
      unregister = undefined;
    } else if (!unregister) {
      unregister = registerBeforeHandoff(() => entries.size > 0, async () => {
        const results = await flushAll();
        for (const result of results.values()) if (!result.ok) return result;
        return { ok: true, status: "clean" };
      });
    }
  }

  function mount() {
    mounts++;
    syncHandoff();
    return () => {
      mounts--;
      syncHandoff();
    };
  }

  const listeners = new Set<() => void>();
  let drafts: DetachedDraft[] = [];
  function subscribe(listener: () => void) {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }

  function updateDrafts() {
    const next: DetachedDraft[] = [];
    for (const [id, entry] of entries) {
      if (clients.has(id) || entry.saver.state !== "error") continue;
      const patch = entry.saver.pendingPatch(id);
      if (!patch) continue;
      next.push({
        id, title: patch.pageTitle || patch.title || entry.snapshot?.local?.pageTitle || entry.snapshot?.title || id,
        error: entry.error ?? "",
        copyText() {
          if (Object.keys(patch).length === 1) {
            if (patch.content !== undefined) return patch.content;
            if (patch.title !== undefined) return patch.title;
          }
          // Preserve structure, including non-text blocks, canvas elements and board data.
          return JSON.stringify({ ...patch, doc: resolveDoc(patch.doc) }, null, 2);
        },
      });
    }
    if (!next.length && !drafts.length) return;
    drafts = next;
    for (const listener of listeners) listener();
  }

  function protect() {
    if (unguard) return;
    syncHandoff();
    const hide = () => void flushAll({ keepalive: true });
    const visibility = () => { if (document.visibilityState === "hidden") hide(); };
    const online = () => void flushAll();
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!entries.size) return;
      hide();
      event.preventDefault();
      event.returnValue = true;
    };
    const release = options.holdReload?.(() => entries.size > 0);
    window.addEventListener("beforeunload", beforeUnload);
    window.addEventListener("pagehide", hide);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visibility);
    unguard = () => {
      syncHandoff();
      release?.();
      window.removeEventListener("beforeunload", beforeUnload);
      window.removeEventListener("pagehide", hide);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visibility);
      unguard = undefined;
    };
  }

  function attach(id: string, client: WriteClient) {
    const panes = clients.get(id) ?? [];
    panes.push(client);
    clients.set(id, panes);
    const entry = entries.get(id);
    if (entry) {
      entry.client = client;
      updateDrafts();
    }
    return () => {
      const index = panes.indexOf(client);
      if (index < 0) return;
      panes.splice(index, 1);
      if (!panes.length) clients.delete(id);
      const current = entries.get(id);
      if (!current) return;
      current.client = viewer(id) ?? client;
      void flushTarget(id, { keepalive: true });
    };
  }

  function createEntry(id: string, client: WriteClient, snapshot?: Note): Entry {
    const saver = new NoteSaver<Note, SavePatch>({
      save: options.save,
      retryMs: options.retryMs,
      retryActive: (target) => !clients.has(target),
      getHooks: () => entry.client.getHooks(),
      onSaved: (note, sent) => {
        entry.snapshot = note;
        entry.client.onSaved(note, sent);
      },
      onError: (error, target) => {
        entry.error = error instanceof Error ? error.message : String(error);
        options.onError?.(error, target);
      },
      onStateChange: (state) => {
        if (state === "saved") {
          entries.delete(id);
          if (!entries.size) unguard?.();
        }
        updateDrafts();
        for (const client of clients.get(id) ?? []) client.changed();
      },
    });
    const entry: Entry = { saver, snapshot, client };
    saver.setTarget(id);
    entries.set(id, entry);
    protect();
    return entry;
  }

  function queue(id: string, patch: SavePatch, client: WriteClient, snapshot?: Note) {
    const active = viewer(id);
    const entry = entries.get(id) ?? createEntry(id, active ?? client, snapshot);
    entry.saver.queue(patch);
    if (!active) void flushTarget(id, { keepalive: true });
  }

  // A mounted editor still owns its visible text. Only abandon a detached draft.
  function discardFailed(id: string) {
    const entry = entries.get(id);
    if (clients.has(id) || !entry?.saver.discardFailed()) return false;
    entry.client.onDiscard?.(id);
    return true;
  }

  const writing = (id: string) => entries.get(id)?.saver.writing;
  const has = (id: string) => entries.get(id)?.saver.has(id) ?? false;
  const hasKey = (id: string, key: keyof SavePatch) => entries.get(id)?.saver.hasKey(id, key) ?? false;
  const state = (id: string): SaveState => entries.get(id)?.saver.state ?? "saved";
  const snapshot = (id: string) => entries.get(id)?.snapshot;
  function rebase(note: Note) {
    const entry = entries.get(note.id);
    if (entry) entry.snapshot = note;
  }
  function recover(id: string, fallback?: Note) {
    const entry = entries.get(id);
    const patch = entry?.saver.pendingPatch(id);
    const base = entry?.snapshot ?? fallback;
    return base && patch ? applyNotePatch(base, patch, resolveDoc(patch.doc)) : undefined;
  }

  async function flushTarget(id: string, opts?: FlushOptions): Promise<FlushResult> {
    const entry = entries.get(id);
    if (!entry) return { ok: true, status: "clean" };
    const result = await entry.saver.flush(opts);
    return result.ok && has(id) ? { ok: false, status: "pending" } : result;
  }

  async function flushAll(opts?: FlushOptions) {
    const results = new Map<string, FlushResult>(await Promise.all([...entries.keys()].map(async (id) => [id, await flushTarget(id, opts)] as const)));
    for (const id of entries.keys()) {
      if (results.get(id)?.ok !== false) results.set(id, { ok: false, status: "pending" });
    }
    return results;
  }

  // Folder operations affect even unlisted disk children. Recheck after the slowest
  // request so an edit made while a sibling was saving cannot pass the barrier.
  async function ready(ids: string[], parentOf?: (id: string) => string | null | undefined) {
    const roots = new Set(ids);
    const affected = (id: string) => {
      if (roots.has(id)) return true;
      if (!parentOf) return false;
      if (id.startsWith("fs:")) return ids.some((root) => id.startsWith(root + "/"));
      const seen = new Set<string>();
      for (let p = parentOf(id); p && !seen.has(p); p = parentOf(p)) {
        if (roots.has(p)) return true;
        seen.add(p);
      }
      return false;
    };
    const results = await Promise.all([...entries.keys()].filter(affected).map((id) => flushTarget(id)));
    return results.every((result) => result.ok) && ![...entries.keys()].some(affected);
  }

  return { mount, subscribe, failedDetachedDrafts: () => drafts, attach, queue, discardFailed, viewer, writing, state, has, hasKey, recover, snapshot, rebase, flushTarget, flushAll, ready };
}

export type NoteWriteCoordinator = ReturnType<typeof createNoteWriteCoordinator>;
