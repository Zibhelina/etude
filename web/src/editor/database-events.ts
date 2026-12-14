// A full note and all of its portals share one optimistic draft and one ordered writer.
import { useEffect, useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";
import { jsonFetch } from "@/lib/http";
import { isLocal } from "@/lib/transport";
import { guardLocalSave } from "@/lib/local-save";
import { api, ApiError, type Note } from "@/lib/api";
import type { DatabaseDoc } from "../../../src/core/database.ts";
import { toast } from "sonner";

type Entry = { note: Note; saving?: boolean; error?: string; revision: number };
type Draft = {
  past: DatabaseDoc[];
  future: DatabaseDoc[];
  current: Entry;
  saved: Note;
  listeners: Set<() => void>;
  timer?: number;
  writing?: Promise<boolean>;
  unguard?: () => void;
};
const drafts = new Map<string, Draft>();
export const DATABASE_CHANGED = "etude:database-changed";

function publish(d: Draft, next: Entry) {
  d.current = next;
  // The shared draft can outlive the last view while a write is pending or needs a retry.
  if (next.saving || next.error) {
    d.unguard ??= guardLocalSave(
      () => !!(d.current.saving || d.current.error),
      (leaving) => (leaving && !d.current.saving ? Promise.resolve(false) : flush(d, leaving))
    );
  } else {
    d.unguard?.();
    d.unguard = undefined;
  }
  d.listeners.forEach((f) => f());
  window.dispatchEvent(new CustomEvent(DATABASE_CHANGED, { detail: next }));
}
function receive(d: Draft, note: Note, force = false) {
  if (!note.database || (!force && (d.current.saving || d.current.error || note.updated <= d.saved.updated))) return;
  d.past.length = d.future.length = 0;
  d.saved = note;
  publish(d, { note, revision: d.current.revision + 1 });
}
function release(d: Draft) {
  if (!d.listeners.size && !d.current.saving && !d.current.error && drafts.get(d.saved.id) === d) drafts.delete(d.saved.id);
}

async function write(id: string, patch: Parameters<typeof api.updateNote>[1], leaving: boolean) {
  // Browsers cap outstanding keepalive payloads at 64 KiB across the whole page.
  if (leaving && new TextEncoder().encode(JSON.stringify(patch)).byteLength < 56000) {
    const { res, data } = await jsonFetch<Note & { error?: string }>("PATCH", "/api/notes/" + encodeURIComponent(id), patch, {
      keepalive: true,
    });
    if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
    return data as Note;
  }
  return api.updateNote(id, patch);
}

async function flush(d: Draft, leaving = false) {
  window.clearTimeout(d.timer);
  if (d.writing) return d.writing;
  if (d.current.error) publish(d, { note: d.current.note, revision: d.current.revision, saving: true });
  if (!d.current.saving) return true;
  d.writing = (async () => {
    try {
      while (d.current.saving) {
        const { note, revision } = d.current;
        const old = d.saved;
        const fresh = await write(
          note.id,
          {
            base: old.updated,
            ...(old.database !== note.database ? { database: note.database } : {}),
            ...(old.icon !== note.icon ? { icon: note.icon } : {}),
            ...(old.title !== note.title ? { title: note.title } : {}),
            ...(old.local?.pageTitle !== note.local?.pageTitle ? { pageTitle: note.local?.pageTitle ?? null } : {}),
          },
          leaving
        );
        d.saved = fresh;
        if (revision === d.current.revision) publish(d, { note: fresh, revision });
      }
      return true;
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)) || t("notes.view.saveError", { error: String(error) });
      publish(d, { ...d.current, saving: false, error: message });
      toast.error(message);
      return false;
    } finally {
      d.writing = undefined;
      release(d);
    }
  })();
  return d.writing;
}
export function useDatabaseDraft(initial: Note) {
  const id = initial.id;
  let draft = drafts.get(id);
  if (!draft) {
    draft = { past: [], future: [], current: { note: initial, revision: 0 }, saved: initial, listeners: new Set() };
    drafts.set(id, draft);
  }
  const d = draft;
  const snapshot = useSyncExternalStore(
    (listener) => {
      d.listeners.add(listener);
      return () => {
        d.listeners.delete(listener);
      };
    },
    () => d.current
  );
  useEffect(() => {
    receive(d, initial);
  }, [initial, d]);
  useEffect(() => {
    drafts.set(id, d);
    let live = true;
    const check = async () => {
      if (d.current.saving || d.current.error || document.hidden) return;
      try {
        const { updated } = await api.noteStamp(id);
        if (!live || updated <= d.saved.updated) return;
        const n = await api.note(id);
        if (live) receive(d, n);
      } catch {
        /* Retry when the window comes back online. */
      }
    };
    void check();
    const timer = setInterval(check, 3500);
    const save = () => {
      if (d.current.saving) void flush(d, true);
    };
    const visibility = () => (document.hidden ? save() : void check());
    document.addEventListener("visibilitychange", visibility);
    if (!isLocal()) window.addEventListener("beforeunload", save);
    window.addEventListener("pagehide", save);
    window.addEventListener("focus", check);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", check);
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("beforeunload", save);
      window.removeEventListener("pagehide", save);
      save();
      queueMicrotask(() => release(d));
    };
  }, [id, d]);
  const change = (patch: Partial<Note> & { database?: DatabaseDoc }) => {
    const current = d.current;
    publish(d, { note: { ...current.note, ...patch }, saving: true, revision: current.revision + 1 });
    window.clearTimeout(d.timer);
    d.timer = window.setTimeout(() => void flush(d), 180);
  };
  return {
    ...snapshot,
    past: d.past,
    future: d.future,
    change,
    latest: () => d.current.note,
    flush: () => flush(d),
    reload: async () => receive(d, await api.note(id), true),
  };
}
