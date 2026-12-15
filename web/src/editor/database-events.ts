// A full note and all of its portals share one optimistic draft and one ordered writer.
import { createElement, useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { t } from "@/lib/i18n";
import { jsonFetch } from "@/lib/http";
import { isLocal } from "@/lib/transport";
import { navigate } from "@/lib/router";
import { draftRecoveryActions, guardLocalSave, missingEditorTarget } from "@/lib/local-save";
import { api, ApiError, type Note } from "@/lib/api";
import type { DatabaseDoc } from "../../../src/core/database.ts";
import { toast } from "sonner";

type Entry = { note: Note; saving?: boolean; error?: string; missing?: boolean; recovering?: boolean; revision: number };
type Draft = {
  past: DatabaseDoc[];
  future: DatabaseDoc[];
  current: Entry;
  saved: Note;
  listeners: Set<() => void>;
  timer?: number;
  writing?: Promise<boolean>;
  unguard?: () => void;
  notice?: string | number;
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
  if (d.notice !== undefined && !next.error) dismissRecovery(d);
  d.listeners.forEach((f) => f());
  window.dispatchEvent(new CustomEvent(DATABASE_CHANGED, { detail: next }));
}
function receive(d: Draft, note: Note, force = false) {
  if (note.archived || !note.database || (!force && (d.current.saving || d.current.error || note.updated <= d.saved.updated))) return;
  d.past.length = d.future.length = 0;
  d.saved = note;
  publish(d, { note, revision: d.current.revision + 1 });
}
function dismissRecovery(d: Draft) {
  if (d.notice !== undefined) toast.dismiss(d.notice);
  d.notice = undefined;
}

function release(d: Draft) {
  if (d.listeners.size || drafts.get(d.saved.id) !== d) return;
  if (!d.current.saving && !d.current.error) drafts.delete(d.saved.id);
  // A deleted note cannot mount its editor again to show the recovery controls.
  if (d.current.missing && d.current.error && !d.current.recovering && d.notice === undefined) {
    const buttons = recoveryActions(d, d.current).map(({ label, onClick }) =>
      createElement("button", { key: label, type: "button", className: "min-h-11 px-2 underline", onClick }, label));
    d.notice = toast.error(d.current.note.title || t("notes.menu.newDatabase"), {
      duration: Infinity, dismissible: false,
      description: createElement("div", { className: "flex flex-wrap" }, t("notes.save.error"), ...buttons),
    });
  }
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

function metadata(before: Note, after: Note) {
  return {
    ...(before.icon !== after.icon && { icon: after.icon }),
    ...(before.title !== after.title && { title: after.title }),
    ...(before.look !== after.look && { look: after.look }),
  };
}

async function flush(d: Draft, leaving = false) {
  window.clearTimeout(d.timer);
  if (d.writing) return d.writing;
  if (d.current.missing) return !d.current.error;
  if (d.current.error) publish(d, { note: d.current.note, revision: d.current.revision, saving: true });
  if (!d.current.saving) return true;
  d.writing = (async () => {
    try {
      while (d.current.saving) {
        const { note, revision } = d.current;
        const old = d.saved;
        const body = old.database !== note.database;
        const fresh = await write(
          note.id,
          {
            base: old.updated,
            ...(body && { database: note.database }),
            ...metadata(old, note),
            ...(old.local?.pageTitle !== note.local?.pageTitle ? { pageTitle: note.local?.pageTitle ?? null } : {}),
          },
          leaving
        );
        if (fresh.archived || !fresh.database) throw new ApiError(t("notes.database.unavailable"), 404);
        const pending = d.current.note;
        const dirty = pending.database !== note.database;
        // A metadata write can succeed against a different body. Its revision cannot authorize our queued rows.
        const external = !body && JSON.stringify(old.database) !== JSON.stringify(fresh.database);
        d.saved = external && dirty ? { ...fresh, database: old.database, updated: old.updated } : fresh;
        if (external && !dirty) d.past.length = d.future.length = 0;
        if (revision === d.current.revision) {
          publish(d, { note: fresh, revision });
        } else {
          // Carry forward only edits made during the request, including a local file's page title.
          publish(d, { ...d.current, note: {
            ...d.saved, ...metadata(note, pending),
            ...(dirty && { database: pending.database }),
            ...(pending.local !== note.local && { local: pending.local }),
          } });
        }
      }
      return true;
    } catch (error) {
      const message = (error instanceof Error ? error.message : String(error)) || t("notes.view.saveError", { error: String(error) });
      let missing = missingEditorTarget(error);
      if ((error as { status?: number })?.status === 409) {
        try {
          const target = await api.note(d.saved.id);
          missing = target.archived || !target.database;
        } catch (cause) {
          missing = missingEditorTarget(cause);
        }
      }
      publish(d, { ...d.current, saving: false, error: message, missing });
      toast.error(message);
      return false;
    } finally {
      d.writing = undefined;
      release(d);
    }
  })();
  return d.writing;
}
function discard(d: Draft, entry: Entry) {
  if (d.current !== entry || !entry.missing || !entry.error || d.writing) return;
  d.past.length = d.future.length = 0;
  publish(d, { note: d.saved, revision: entry.revision + 1, missing: true });
  release(d);
}

function subscribeVisibility(change: () => void) {
  document.addEventListener("visibilitychange", change);
  return () => document.removeEventListener("visibilitychange", change);
}

export function useDatabaseDraft(initial: Note, active = true) {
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
    dismissRecovery(d);
    const save = () => {
      if (d.current.saving) void flush(d, true);
    };
    const visibility = () => { if (document.hidden) save(); };
    document.addEventListener("visibilitychange", visibility);
    if (!isLocal()) window.addEventListener("beforeunload", save);
    window.addEventListener("pagehide", save);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("beforeunload", save);
      window.removeEventListener("pagehide", save);
      save();
      queueMicrotask(() => release(d));
    };
  }, [id, d]);
  const visible = useSyncExternalStore(subscribeVisibility, () => active && !document.hidden);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!visible) {
      setReady(false);
      return;
    }
    let live = true;
    let checking = false;
    const check = async () => {
      if (!live || checking || d.current.saving || d.current.error || document.hidden) return;
      checking = true;
      try {
        const { updated } = await api.noteStamp(id);
        if (!live || document.hidden || updated <= d.saved.updated) return;
        const n = await api.note(id);
        if (live) receive(d, n);
      } catch {
        /* Retry when the window comes back online. */
      } finally {
        checking = false;
      }
    };
    // Resume with the latest snapshot so a changed source only formats the table once.
    void check().then(() => { if (live) setReady(true); });
    const timer = setInterval(check, 3500);
    window.addEventListener("focus", check);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", check);
    };
  }, [id, d, visible]);
  const change = (patch: Partial<Note> & { database?: DatabaseDoc }) => {
    const current = d.current;
    if (current.missing) return;
    publish(d, { note: { ...current.note, ...patch }, saving: true, revision: current.revision + 1 });
    window.clearTimeout(d.timer);
    if (!d.writing) d.timer = window.setTimeout(() => void flush(d), 180);
  };
  // Pending edits and recovery controls must never wait on a source read.
  const present = visible && (ready || !!snapshot.saving || !!snapshot.error);
  return useMemo(() => ({
    ...snapshot,
    visible,
    ready: present,
    past: d.past,
    future: d.future,
    change,
    latest: () => d.current.note,
    flush: () => flush(d),
    reload: async () => {
      // A retry also replaces the entry, even when it keeps the same edit revision.
      if (snapshot !== d.current || d.writing || snapshot.saving || snapshot.missing) return;
      try {
        const note = await api.note(id);
        if (snapshot !== d.current) return;
        if (note.archived || !note.database) publish(d, { ...snapshot, missing: true });
        else receive(d, note, true);
      } catch (error) {
        if (snapshot !== d.current) return;
        if (missingEditorTarget(error)) publish(d, { ...snapshot, missing: true });
        else throw error;
      }
    },
    recovery: snapshot.missing && snapshot.error ? recoveryActions(d, snapshot) : undefined,
  }), [snapshot, visible, present, d, id]);
}

function recoveryActions(d: Draft, snapshot: Entry) {
  return draftRecoveryActions(t, toast, {
    busy: !!snapshot.recovering,
    newNote: t("notes.menu.newDatabase"),
    read: () => snapshot.note.database,
    discard: () => { if (!snapshot.recovering) discard(d, snapshot); },
    save: async () => {
      if (snapshot !== d.current || snapshot.recovering || d.writing) return;
      const entry = { ...snapshot, recovering: true };
      publish(d, entry);
      try {
        const { note } = entry;
        const saved = await api.createNote({
          kind: "database", title: note.local?.pageTitle ?? note.title, icon: note.icon, database: note.database!,
        });
        discard(d, entry);
        window.dispatchEvent(new window.Event("etude:notes-changed"));
        toast.success(t("notes.save.saved"), {
          action: { label: t("notes.editor.common.open"), onClick: () => navigate("/notes?id=" + encodeURIComponent(saved.id)) },
        });
      } finally {
        if (d.current === entry) {
          publish(d, snapshot);
          release(d);
        }
      }
    },
  });
}
