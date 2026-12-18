import { useCallback, useLayoutEffect, useMemo, useReducer, useRef } from "react";
import { toast } from "sonner";
import { jsonFetch } from "@/lib/http";
import { isLocal } from "@/lib/transport";
import { t as tr } from "@/lib/i18n";
import { type SaveHooks as SaverHooks } from "@/lib/note-saver";
import { api, ApiError, type Note } from "@/lib/api";
import { holdReload } from "@/lib/live-reload";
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
