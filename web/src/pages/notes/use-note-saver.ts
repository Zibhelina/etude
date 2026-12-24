import { useCallback, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import { toast } from "sonner";
import { jsonFetch } from "@/lib/http";
import { isLocal } from "@/lib/transport";
import { t as tr } from "@/lib/i18n";
import { type SaveHooks as SaverHooks } from "@/lib/note-saver";
import { api, ApiError, type Note } from "@/lib/api";
import { holdReload } from "@/lib/live-reload";
import { copyScene } from "@/lib/local-save";
import { navigate } from "@/lib/router";
import { saveBoardPatch } from "@/editor/kanban-events";
import type { ResolvedSavePatch, SavePatch } from "./note-cache";
import { createNoteWriteCoordinator, type NoteWriteCoordinator, type WriteClient } from "./note-write-coordinator";

export type SaveHooks = SaverHooks<Note, SavePatch>;

// The phone route can unmount the whole Notebook. Only outstanding writes survive it.
export const notebookWrites = createNoteWriteCoordinator({
  holdReload,
  save: (target, pending, opts) => {
    if (typeof pending.doc === "function") {
      pending.doc = pending.doc();
    }
    return saveBoardPatch(target, pending as ResolvedSavePatch & { base?: string }, async (patch) => {
      // Use keepalive on unload/hide when payload fits safely under the browser 64 KiB keepalive cap.
      if (opts?.keepalive && !isLocal() && new TextEncoder().encode(JSON.stringify(patch)).byteLength < 56_000) {
        const { res, data } = await jsonFetch<Note & { error?: string }>("PATCH", `/api/notes/${encodeURIComponent(target)}`, patch, { keepalive: true });
        if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
        return data as Note;
      }
      return api.updateNote(target, patch);
    });
  },
  onError: (e) => toast.error(tr("notes.toast.saveFailed", { error: (e as Error).message })),
  async saveAsNew(recovered, draft, kind) {
    const title = recovered.local?.pageTitle ?? recovered.title ?? "";
    let saved: Note;
    if (kind === "canvas") {
      const scene = draft.scene ?? recovered.scene;
      const copied = scene ? copyScene(scene, title) : null;
      const hasPendingPicture = !!copied && Object.values(copied.files as Record<string, { dataURL?: string }>).some((f) => !!f?.dataURL);
      saved = hasPendingPicture
        ? await api.importExcalidraw(JSON.stringify(copied), title)
        : await api.createNote({ kind: "canvas", title, icon: recovered.icon, scene: scene ?? undefined });
    } else if (kind === "kanban") {
      saved = await api.createNote({ kind: "kanban", title, icon: recovered.icon, board: draft.board ?? recovered.board ?? undefined });
    } else if (kind === "web") {
      saved = await api.createNote({ kind: "web", title, icon: recovered.icon, content: draft.content ?? recovered.content ?? "" });
    } else if (kind === "file") {
      saved = await api.createNote({ kind: "file", title: recovered.local?.name ?? title, icon: recovered.icon, content: draft.content ?? recovered.content ?? "" });
    } else {
      saved = await api.createNote({ kind: "page", title, icon: recovered.icon, doc: draft.doc ?? recovered.doc });
    }
    window.dispatchEvent(new window.Event("etude:notes-changed"));
    toast.success(tr("notes.save.saved"), {
      action: { label: tr("notes.editor.common.open"), onClick: () => navigate("/notes?id=" + encodeURIComponent(saved.id)) },
    });
    return saved;
  },
});

export function* pendingSavesFor(id: string) {
  const writing = notebookWrites.writing(id);
  if (writing) yield writing.then(() => {});
}

export function useSaver(
  id: string | null,
  onSaved: (n: Note, sent: SavePatch) => void,
  hooks?: React.MutableRefObject<SaveHooks>,
  writes: NoteWriteCoordinator = notebookWrites,
  snapshot?: React.RefObject<Note | null>,
  view?: Pick<WriteClient, "mergePage" | "showFile" | "onDiscard">,
) {
  const [, changed] = useReducer((n: number) => n + 1, 0);
  const viewer = useRef(view);
  viewer.current = view;
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const client = useMemo<WriteClient>(() => ({
    onSaved: (note, sent) => saved.current(note, sent),
    getHooks: () => hooks?.current,
    changed,
    onDiscard: (target) => viewer.current?.onDiscard?.(target),
    mergePage: (note) => viewer.current?.mergePage?.(note),
    showFile: (note, content) => viewer.current?.showFile?.(note, content),
  }), [hooks]);
  useLayoutEffect(() => {
    if (id) return writes.attach(id, client);
  }, [id, writes, client]);

  const queue = useCallback((patch: SavePatch, target = id) => {
    if (!target) return;
    const base = snapshot?.current;
    writes.queue(target, patch, client, base?.id === target ? base : undefined);
  }, [id, writes, client, snapshot]);
  const flush = useCallback(() => writes.flushTarget(id ?? ""), [writes, id]);
  const busy = useCallback(() => !!id && writes.has(id), [writes, id]);
  return { queue, flush, state: writes.state(id ?? ""), busy, has: writes.has, hasKey: writes.hasKey };
}
