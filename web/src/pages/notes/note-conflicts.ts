import { toast } from "sonner";
import { api, ApiError, isFsId, type NoteDoc } from "@/lib/api";
import { t as tr } from "@/lib/i18n";
import { merge3, mergeDocs } from "../../../../src/core/doc-merge.ts";
import { resolveDoc, type ResolvedSavePatch } from "./note-cache";
import type { NoteWriteCoordinator } from "./note-write-coordinator";
import type { SaveHooks } from "./use-note-saver";

export function mergePageDocs(base: NoteDoc, mine: NoteDoc, theirs: NoteDoc) {
  const root = (doc: NoteDoc) => ({ ...doc, type: "doc" as const });
  const { doc, conflicts } = mergeDocs(root(base), root(mine), root(theirs));
  return { doc: doc as NoteDoc, conflicts };
}

const lf = (text: string | null | undefined) => (text ?? "").replace(/\r\n/g, "\n");

// Look up the editor after each read. A different pane may now own the same draft.
export function conflictHooks(writes: NoteWriteCoordinator): SaveHooks {
  return {
    base: (id) => {
      const snapshot = writes.snapshot(id);
      if (!snapshot) throw new Error(tr("error.conflict"));
      return snapshot.updated;
    },
    fileBase: (id) => {
      const note = writes.snapshot(id);
      return isFsId(id) || note?.kind === "file" ? note?.updated : undefined;
    },
    conflict: async (id, patch, absorbLatest) => {
      for (let i = 0; i < 3; i++) {
        const latest = await api.note(id);
        absorbLatest();
        let doc = writes.viewer(id)?.mergePage?.(latest);
        if (doc === undefined) {
          const mine = resolveDoc(patch.doc)!;
          doc = mergePageDocs(writes.snapshot(id)?.doc ?? latest.doc, mine, latest.doc).doc;
          if (JSON.stringify(doc) === JSON.stringify(latest.doc)) doc = null;
        }
        writes.rebase(latest);
        patch.doc = doc ?? latest.doc;
        if (!doc) {
          const { doc: _drop, ...rest } = patch;
          return Object.keys(rest).length ? api.updateNote(id, rest) : latest;
        }
        try {
          return await api.updateNote(id, { ...patch, doc, base: latest.updated });
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e;
        }
      }
      throw new Error(tr("notes.toast.pageConflictRetry"));
    },
    fileConflict: async (id, patch, absorbLatest) => {
      for (let i = 0; i < 3; i++) {
        const latest = await api.note(id);
        absorbLatest();
        const from = lf(writes.snapshot(id)?.content ?? latest.content);
        const theirs = lf(latest.content);
        const { result, conflicts } = merge3(from.split("\n"), lf(patch.content).split("\n"), theirs.split("\n"));
        patch.content = result.join("\n");
        writes.rebase(latest);
        writes.viewer(id)?.showFile?.(latest, patch.content);
        if (i === 0) toast(conflicts ? tr("notes.toast.fileConflictBoth") : tr("notes.toast.fileConflictMerged"));
        const pending: ResolvedSavePatch = { ...patch, doc: resolveDoc(patch.doc) };
        if (patch.content === theirs && Object.keys(patch).length === 1) return latest;
        try {
          return await api.updateNote(id, { ...pending, base: latest.updated });
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e;
        }
      }
      throw new Error(tr("notes.toast.fileConflictRetry"));
    },
  };
}
