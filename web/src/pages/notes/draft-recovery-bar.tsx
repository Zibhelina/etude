import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import { t as tr } from "@/lib/i18n";
import type { Note } from "@/lib/api";
import { Action } from "@/components/ui/workspace";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { notebookWrites } from "./use-note-saver";
import type { NoteWriteCoordinator } from "./note-write-coordinator";

export function saveAsNewLabel(kind: Note["kind"] | "canvas" | "kanban" | "web" | undefined) {
  if (kind === "web") return tr("notes.editor.portal.saveDraft");
  const target =
    kind === "canvas"
      ? tr("notes.menu.newCanvas")
      : kind === "kanban"
        ? tr("notes.menu.newKanban")
        : kind === "file"
          ? tr("notes.newFile.title")
          : tr("notes.menu.newPage");
  return `${tr("editor.common.save")} · ${target}`;
}

/** Inline recovery banner for a mounted full-page editor whose save failed (404, 409, 503, offline). */
export function MountedDraftRecovery({
  noteId,
  writes = notebookWrites,
}: {
  noteId: string;
  writes?: NoteWriteCoordinator;
}) {
  const draft = useSyncExternalStore(
    writes.subscribe,
    () => writes.failedDraft(noteId),
  );
  if (!draft) return null;

  async function copy() {
    if (!draft) return;
    try {
      await navigator.clipboard.writeText(draft.copyText());
      toast.success(tr("settings.common.copied"));
    } catch (error) {
      toast.error(tr("settings.common.copyFailed"), { description: String(error) });
    }
  }

  return (
    <div
      className="flex flex-wrap items-center gap-x-2 gap-y-1 border-b bg-muted/50 px-4 py-2 text-sm text-foreground"
      role="group"
      aria-label={draft.title}
      data-mounted-draft-recovery
    >
      <div role="status" className="min-w-0 flex-1 basis-56 wrap-anywhere">
        <p className="text-muted-foreground">{tr("notes.view.saveError", { error: draft.error })}</p>
      </div>
      <Action variant="outline" disabled={draft.busy} onClick={() => void writes.flushTarget(draft.id)}>
        {tr("notes.database.retry")}
      </Action>
      <Action variant="ghost" onClick={() => void copy()}>
        {tr("notes.database.copy")}
      </Action>
      {draft.save && (
        <Action
          variant="outline"
          disabled={draft.busy}
          className="h-auto max-w-full whitespace-normal py-2"
          onClick={() =>
            void draft.save!().catch((error) =>
              toast.error(tr("notes.save.error"), { description: String(error) }),
            )
          }
        >
          {saveAsNewLabel(draft.noteKind)}
        </Action>
      )}
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Action variant="ghost" disabled={draft.busy}>
            {tr("editor.common.discard")}
          </Action>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("compose.discard")}</AlertDialogTitle>
            <AlertDialogDescription className="wrap-anywhere">{draft.title}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("notes.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              disabled={draft.busy}
              onClick={() => writes.discardFailed(draft.id, { allowMounted: true })}
            >
              {tr("compose.discardAction")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
