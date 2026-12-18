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
  refreshGen?: number;
};
const drafts = new Map<string, Draft>();
export const DATABASE_CHANGED = "etude:database-changed";
export const DATABASE_INVALIDATED = "etude:database-invalidated";
const DEBOUNCED_PROP_TYPES = new Set(["title", "text", "number", "url", "email", "phone"]);

function syncGuard(d: Draft) {
  // The shared draft can outlive the last view while a write is pending, in flight, or needs a retry.
  if (d.current.saving || d.current.error || d.writing) {
    d.unguard ??= guardLocalSave(
      () => !!(d.current.saving || d.current.error || d.writing),
      (leaving) => (leaving && !d.current.saving && !d.writing ? Promise.resolve(false) : flush(d, leaving))
    );
  } else {
    d.unguard?.();
    d.unguard = undefined;
  }
}

function publish(d: Draft, next: Entry) {
  d.current = next;
  syncGuard(d);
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
  if (!d.current.saving && !d.current.error && !d.writing) drafts.delete(d.saved.id);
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
  // Local/WASM mode has no HTTP server; keepalive raw fetches bypass the worker client contract.
  if (leaving && !isLocal() && new TextEncoder().encode(JSON.stringify(patch)).byteLength < 56000) {
    const { res, data } = await jsonFetch<Note & { error?: string }>("PATCH", "/api/notes/" + encodeURIComponent(id), patch, {
      keepalive: true,
    });
    if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
    return data as Note;
  }
  return api.updateNote(id, patch);
}

function sameCellValue(a: unknown, b: unknown): boolean {
  if (Object.is(a, b)) return true;
  if (Array.isArray(a) && Array.isArray(b)) {
    return a.length === b.length && a.every((v, i) => v === b[i]);
  }
  return false;
}

function hasStructuralOrRelationDelta(saved: DatabaseDoc | undefined, next: DatabaseDoc): boolean {
  if (!saved) return true;
  if (saved.properties !== next.properties) return true;
  if (next.rows.length < saved.rows.length || next.rows.length > saved.rows.length + 1) return true;
  const relationIds: string[] = [];
  for (const p of next.properties) {
    if (p.type === "relation") relationIds.push(p.id);
  }
  if (!relationIds.length) return false;
  for (let i = 0; i < saved.rows.length; i++) {
    const a = saved.rows[i];
    const b = next.rows[i];
    if (a === b) continue;
    if (a.id !== b.id || a.archived !== b.archived) return true;
    for (const id of relationIds) {
      if (!sameCellValue(a.props[id], b.props[id])) return true;
    }
  }
  if (next.rows.length > saved.rows.length) {
    const added = next.rows[saved.rows.length];
    for (const id of relationIds) {
      const value = added.props[id];
      if (Array.isArray(value) ? value.length > 0 : value != null) return true;
    }
  }
  return false;
}

function isSingleNewTextRow(before: DatabaseDoc, after: DatabaseDoc): boolean {
  if (after.rows.length !== before.rows.length + 1) return false;
  for (let i = 0; i < before.rows.length; i++) {
    if (before.rows[i] !== after.rows[i]) return false;
  }
  const added = after.rows[before.rows.length];
  if (added.archived || added.icon != null || added.cover != null) return false;
  const propsById = new Map(after.properties.map((p) => [p.id, p]));
  for (const [key, value] of Object.entries(added.props)) {
    if (value == null || value === "" || (Array.isArray(value) && value.length === 0)) continue;
    const prop = propsById.get(key);
    if (!prop) return false;
    if (DEBOUNCED_PROP_TYPES.has(prop.type)) continue;
    // addRow() seeds status properties with their default first option.
    if (prop.type === "status" && value === prop.options?.[0]?.id) continue;
    return false;
  }
  return true;
}

function isTextOnlyDatabaseEdit(before: DatabaseDoc | undefined, after: DatabaseDoc): boolean {
  if (!before) return false;
  if (
    before.properties !== after.properties ||
    before.views !== after.views ||
    before.templates !== after.templates ||
    before.activeViewId !== after.activeViewId ||
    before.locked !== after.locked
  ) {
    return false;
  }
  if (before.description !== after.description) {
    return before.rows === after.rows && before.nextUniqueId === after.nextUniqueId;
  }
  if (after.rows.length !== before.rows.length) {
    return isSingleNewTextRow(before, after);
  }
  if (before.nextUniqueId !== after.nextUniqueId || before.rows === after.rows) return false;
  let changedIndex = -1;
  for (let i = 0; i < before.rows.length; i++) {
    if (before.rows[i] === after.rows[i]) continue;
    if (changedIndex !== -1) return false;
    changedIndex = i;
  }
  if (changedIndex === -1) return false;
  const a = before.rows[changedIndex];
  const b = after.rows[changedIndex];
  if (
    a.id !== b.id ||
    a.archived !== b.archived ||
    a.order !== b.order ||
    a.icon !== b.icon ||
    a.cover !== b.cover ||
    a.uniqueId !== b.uniqueId
  ) {
    return false;
  }
  const types = new Map(after.properties.map((p) => [p.id, p.type]));
  let diffProps = 0;
  const keys = new Set([...Object.keys(a.props), ...Object.keys(b.props)]);
  for (const key of keys) {
    if (sameCellValue(a.props[key], b.props[key])) continue;
    diffProps++;
    const type = types.get(key);
    if (!type || !DEBOUNCED_PROP_TYPES.has(type)) return false;
  }
  if (a.doc !== b.doc) return diffProps === 0;
  return diffProps > 0;
}

function shouldDebounceChange(
  d: Draft,
  patch: Partial<Note> & { database?: DatabaseDoc },
  options?: { immediate?: boolean },
): boolean {
  if (options?.immediate === true) return false;
  if (options?.immediate === false) return true;
  if (patch.database !== undefined) {
    if (patch.icon !== undefined || patch.look !== undefined) return false;
    if (hasStructuralOrRelationDelta(d.saved.database, patch.database)) return false;
    return isTextOnlyDatabaseEdit(d.current.note.database, patch.database);
  }
  const hasTitleText = patch.title !== undefined || patch.local?.pageTitle !== d.current.note.local?.pageTitle;
  const hasDiscreteMeta = patch.icon !== undefined || patch.look !== undefined;
  return hasTitleText && !hasDiscreteMeta;
}

function pairedRelationTargets(db: DatabaseDoc | undefined, ownerId: string): string[] {
  if (!db) return [];
  const targets: string[] = [];
  for (const p of db.properties) {
    if (p.type === "relation" && p.inverseId && p.databaseId && p.databaseId !== "self" && p.databaseId !== ownerId) {
      targets.push(p.databaseId);
    }
  }
  return targets;
}

function notifyMirroredInvalidation(ids: Iterable<string>) {
  const list = [...new Set(ids)];
  if (!list.length) return;
  window.dispatchEvent(new CustomEvent(DATABASE_INVALIDATED, { detail: { ids: list } }));
}

async function refreshMirroredDrafts(ids: Iterable<string>) {
  const tasks: Promise<void>[] = [];
  for (const targetId of new Set(ids)) {
    const target = drafts.get(targetId);
    if (!target || target.current.saving || target.current.error || target.writing) continue;
    const gen = (target.refreshGen ?? 0) + 1;
    target.refreshGen = gen;
    tasks.push((async () => {
      try {
        const fresh = await api.note(targetId);
        if (
          drafts.get(targetId) !== target ||
          target.refreshGen !== gen ||
          target.current.saving ||
          target.current.error ||
          target.writing
        ) return;
        if (fresh.archived || !fresh.database) return;
        if (
          fresh.updated === target.saved.updated &&
          JSON.stringify(fresh.database) === JSON.stringify(target.saved.database)
        ) return;
        receive(target, fresh, true);
      } catch {
        /* Retry on the mirrored database's next poll or reopen. */
      }
    })());
  }
  if (tasks.length) await Promise.all(tasks);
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
    const pendingRefreshes = new Set<string>();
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
        const mirroredTargets = body
          ? [
              ...pairedRelationTargets(old.database, note.id),
              ...pairedRelationTargets(fresh.database, note.id),
            ]
          : [];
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
        if (mirroredTargets.length) {
          notifyMirroredInvalidation(mirroredTargets);
          for (const targetId of mirroredTargets) pendingRefreshes.add(targetId);
        }
        if (!d.current.saving && !leaving && pendingRefreshes.size) {
          const targets = [...pendingRefreshes];
          pendingRefreshes.clear();
          await refreshMirroredDrafts(targets);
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
      syncGuard(d);
      release(d);
    }
  })();
  syncGuard(d);
  return d.writing;
}

export function flushDatabaseDraft(id: string, leaving = false): Promise<boolean> {
  const d = drafts.get(id);
  if (!d) return Promise.resolve(true);
  return flush(d, leaving);
}

export function flushAllDatabaseDrafts(leaving = false): Promise<boolean[]> {
  return Promise.all([...drafts.values()].map((d) => flush(d, leaving)));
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
    const saveLeaving = () => {
      if (d.current.saving) void flush(d, true);
    };
    const visibility = () => { if (document.hidden) saveLeaving(); };
    document.addEventListener("visibilitychange", visibility);
    if (!isLocal()) window.addEventListener("beforeunload", saveLeaving);
    window.addEventListener("pagehide", saveLeaving);
    return () => {
      document.removeEventListener("visibilitychange", visibility);
      window.removeEventListener("beforeunload", saveLeaving);
      window.removeEventListener("pagehide", saveLeaving);
      if (d.current.saving) void flush(d, false);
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
  const change = (patch: Partial<Note> & { database?: DatabaseDoc }, options?: { immediate?: boolean }) => {
    const current = d.current;
    if (current.missing) return;
    const debounce = shouldDebounceChange(d, patch, options);
    publish(d, { note: { ...current.note, ...patch }, saving: true, revision: current.revision + 1 });
    window.clearTimeout(d.timer);
    if (!d.writing) {
      if (debounce) d.timer = window.setTimeout(() => void flush(d), 180);
      else void flush(d);
    }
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
    receiveNote: (note: Note) => receive(d, note, true),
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
