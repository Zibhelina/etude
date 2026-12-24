import { useContext, useMemo, useState } from "react";
import { ArrowUpRight, Download, MoreHorizontal } from "lucide-react";
import { isPhone } from "@/lib/device";
import type { Note, NoteSummary } from "@/lib/api";
import { useEtudeSrc } from "@/lib/local-url";
import { PdfDocument } from "@/editor/note-embed";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { useI18n } from "@/lib/i18n";
import { ShareBits } from "@/components/note-share";
import { PhoneMoreButton } from "./phone-note-menu";
import { buildCrumbs, display } from "./helpers";
import { NoteBreadcrumbs, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, NotebookBack } from "./note-topbar";
import { exportNote } from "./export-note";

/** A PDF note: its title in the top bar and the document filling the rest, like opening the file itself. */
export function PdfNoteView({ note, all, onPick, onBack }: { note: Note; all: NoteSummary[]; onPick(id: string): void; onBack?: () => void }) {
  const { t } = useI18n();
  const url = useEtudeSrc(note.src ?? (note.file ? `/media/${note.file}` : null));
  const [ctl, setCtl] = useState<HTMLSpanElement | null>(null);
  const crumbs = useMemo(() => buildCrumbs(all, note.parentId), [all, note.parentId]);
  const strip = useContext(NoteTabsCtx);
  const plus = useContext(NotePlusCtx);
  const drawer = useContext(NoteDrawerCtx);
  return (
    <article className="note-page note-canvas-page note-pdf-note">
      <div className="note-topbar">
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip}
        {!strip && <NoteBreadcrumbs crumbs={crumbs} current={display(note)} onPick={onPick} />}
        {plus}
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-1">
          <span ref={setCtl} className="flex items-center" />
          <ShareBits note={note} />
          {isPhone() ? (
            <PhoneMoreButton label={t("notes.view.pdfOptionsAria")} note={note} exports={[{ label: t("notes.view.downloadPdf"), onClick: () => void exportNote(note, "md") }]}
              extra={url ? [{ label: t("notes.view.openInBrowserViewer"), icon: ArrowUpRight, onClick: () => void window.open(url, "_blank", "noopener") }] : []} />
          ) : <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("notes.view.pdfOptionsAria")} className="note-row-act is-visible"><MoreHorizontal className="size-4" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => void exportNote(note, "md")}><Download className="size-4" /> {t("notes.view.downloadPdf")}</DropdownMenuItem>
              {url && <DropdownMenuItem onSelect={() => window.open(url, "_blank", "noopener")}><ArrowUpRight className="size-4" /> {t("notes.view.openInBrowserViewer")}</DropdownMenuItem>}
            </DropdownMenuContent>
          </DropdownMenu>}
        </span>
      </div>
      {note.file || note.src ? <PdfDocument url={url ?? null} name={display(note)} className="note-canvas-full" controls={ctl} stateKey={note.id} /> : <div className="px-6 py-5 text-[14px] text-[var(--danger)]">{t("notes.view.pdfMissing")}</div>}
    </article>
  );
}
