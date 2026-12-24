import { useContext } from "react";
import { isPhone } from "@/lib/device";
import type { NoteLinkOptions } from "@/editor/note-link";
import type { Note, NoteSummary } from "@/lib/api";
import { NoteEditor } from "@/editor/note-editor";
import { DatabaseEditor } from "@/editor/database";
import { t } from "@/lib/i18n";
import { EditedBy, ShareBits } from "@/components/note-share";
import { PhoneMoreButton } from "./phone-note-menu";
import { buildCrumbs, display } from "./helpers";
import { NoteBreadcrumbs, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, NotebookBack } from "./note-topbar";

export function DatabaseNoteView({ note, all, links, onPick, onBack, onSaved }: {
  note: Note;
  all: NoteSummary[];
  links: NoteLinkOptions;
  onPick(id: string): void;
  onBack?: () => void;
  onSaved(note: Note): void;
}) {
  const strip = useContext(NoteTabsCtx);
  const drawer = useContext(NoteDrawerCtx);
  const plus = useContext(NotePlusCtx);
  return (
    <article className="note-page note-canvas-page db-page">
      <div className="note-topbar">
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip ?? <NoteBreadcrumbs crumbs={buildCrumbs(all, note.parentId)} current={display(note)} onPick={onPick} />}
        {plus}
        <span className="flex-1" />
        <EditedBy note={note} />
        <ShareBits note={note} />
        {isPhone() && <PhoneMoreButton label={t("notes.view.pageOptionsAria")} note={note} canRename={false} />}
      </div>
      <DatabaseEditor source={note} all={all} links={links} onSaved={onSaved} renderEditor={(p) => <NoteEditor {...p} />} />
    </article>
  );
}
