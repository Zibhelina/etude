import type { ExcalidrawImperativeAPI } from "@excalidraw/excalidraw/types";
import { useContext, useMemo, useRef } from "react";
import { Download, MoreHorizontal } from "lucide-react";
import { isPhone } from "@/lib/device";
import { deferScene, type SaveState } from "@/lib/note-saver";
import type { CanvasScene, Note, NoteSummary } from "@/lib/api";
import { CanvasBoard, exportBoard } from "@/editor/canvas-board";
import { useScheme } from "@/lib/theme";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { EditedBy, ShareBits, ShareCtx, useReadOnly } from "@/components/note-share";
import { PhoneMoreButton } from "./phone-note-menu";
import { buildCrumbs, display } from "./helpers";
import { NoteBreadcrumbs, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, NotebookBack } from "./note-topbar";
import { exportNote } from "./export-note";
import { MountedDraftRecovery } from "./draft-recovery-bar";

/** A canvas note: its title in the top bar and the board filling the rest of the screen. */
export function CanvasView({ note, all, onScene, saveState, onPick, onBack }: {
  note: Note;
  all: NoteSummary[];
  onTitle(t: string): void;
  onScene(s: CanvasScene): void;
  saveState: SaveState;
  onPick(id: string): void;
  onBack?: () => void;
}) {
  const { t } = useI18n();
  const noteTitle = note.title;
  const xapi = useRef<ExcalidrawImperativeAPI | null>(null);
  const dark = useScheme() === "dark";
  const crumbs = useMemo(() => buildCrumbs(all, note.parentId), [all, note.parentId]);
  const strip = useContext(NoteTabsCtx);
  const plus = useContext(NotePlusCtx);
  const drawer = useContext(NoteDrawerCtx);
  const ro = useReadOnly(note);
  const canvasShared = !!(useContext(ShareCtx)?.shareOf(note.id) ?? note.share);
  return (
    <article className="note-page note-canvas-page">
      <div className="note-topbar">
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip ?? <NoteBreadcrumbs crumbs={crumbs} current={display({ title: noteTitle, kind: "canvas" })} onPick={onPick} />}
        {plus}
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-2">
          <EditedBy note={note} />
          {!ro && <span className={cn("note-save", saveState)} aria-live="polite">{saveState === "saving" ? t("notes.save.saving") : saveState === "error" ? t("notes.save.error") : t("notes.save.saved")}</span>}
          <ShareBits note={note} />
          {isPhone() ? (
            <PhoneMoreButton label={t("notes.view.canvasOptionsAria")} note={note} exports={[
              { label: t("notes.view.exportPng"), onClick: () => xapi.current && void exportBoard(xapi.current, "png", noteTitle, dark) },
              { label: t("notes.view.exportSvg"), onClick: () => xapi.current && void exportBoard(xapi.current, "svg", noteTitle, dark) },
              { label: t("notes.view.exportExcalidraw"), onClick: () => void exportNote(note, "md") },
            ]} />
          ) : <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("notes.view.canvasOptionsAria")} className="note-row-act is-visible"><MoreHorizontal className="size-4" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => xapi.current && void exportBoard(xapi.current, "png", noteTitle, dark)}><Download className="size-4" /> {t("notes.view.exportPng")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => xapi.current && void exportBoard(xapi.current, "svg", noteTitle, dark)}><Download className="size-4" /> {t("notes.view.exportSvg")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void exportNote(note, "md")}><Download className="size-4" /> {t("notes.view.exportExcalidraw")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </span>
      </div>
      {!ro && <MountedDraftRecovery noteId={note.id} />}
      <CanvasBoard key={`${note.id}:${ro}`} scene={note.scene!} onChange={onScene}
        onPrepare={(prepare, draft) => onScene(deferScene(draft, prepare))}
        name={noteTitle} onApi={(a) => (xapi.current = a)} className="note-canvas-full" readOnly={ro} presenceNote={canvasShared ? note.id : undefined} stateKey={note.id} />
    </article>
  );
}
