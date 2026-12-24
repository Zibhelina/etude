import { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Code2, Download, MoreHorizontal, RotateCw } from "lucide-react";
import type { SaveState } from "@/lib/note-saver";
import type { Note, NoteSummary } from "@/lib/api";
import { HtmlFrame } from "@/editor/note-embed";
import { AnyCodeEditor } from "@/components/live-editor";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { EditedBy, ShareBits, useReadOnly } from "@/components/note-share";
import { buildCrumbs, display } from "./helpers";
import { NoteBreadcrumbs, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, NotebookBack } from "./note-topbar";
import { exportNote } from "./export-note";
import { MountedDraftRecovery } from "./draft-recovery-bar";

/** A web file, open on its own: running big, and its HTML beside it (or under it) while you edit. */
export function WebNoteView({ note, all, saveState, onPick, onContent, onBack }: {
  note: Note;
  all: NoteSummary[];
  saveState: SaveState;
  onPick(id: string): void;
  onContent(c: string): void;
  onBack?: () => void;
}) {
  const { t } = useI18n();
  const noteTitle = note.title;
  const [html, setHtml] = useState(note.content ?? "");
  const [shown, setShown] = useState(html);
  const [code, setCode] = useState(() => localStorage.getItem("etude.web.code") === "1");
  const [run, setRun] = useState(0);
  const crumbs = useMemo(() => buildCrumbs(all, note.parentId), [all, note.parentId]);
  const strip = useContext(NoteTabsCtx);
  const plus = useContext(NotePlusCtx);
  const drawer = useContext(NoteDrawerCtx);
  // It follows the code after a short pause, so it doesn't restart on every key.
  useEffect(() => {
    if (html === shown) return;
    const tm = setTimeout(() => setShown(html), 450);
    return () => clearTimeout(tm);
  }, [html, shown]);
  // Saved elsewhere (an embed, the CLI) while this is open and untouched: show that.
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current && note.content !== null && note.content !== html) (setHtml(note.content), setShown(note.content));
  }, [note.content]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (saveState === "saved") touched.current = false;
  }, [saveState]);
  const toggleCode = () => setCode((c) => (localStorage.setItem("etude.web.code", c ? "0" : "1"), !c));
  const ro = useReadOnly(note);
  return (
    <article className="note-page note-canvas-page note-web-page">
      <div className="note-topbar">
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip ?? <NoteBreadcrumbs crumbs={crumbs} current={display({ title: noteTitle, kind: "web" })} onPick={onPick} />}
        {plus}
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-1">
          <EditedBy note={note} />
          {!ro && <span className={cn("note-save", saveState)} aria-live="polite">{saveState === "saving" ? t("notes.save.saving") : saveState === "error" ? t("notes.save.error") : t("notes.save.saved")}</span>}
          <ShareBits note={note} />
          <button type="button" onClick={() => setRun((r) => r + 1)} className="note-row-act is-visible" title={t("notes.view.runAgainTooltip")} aria-label={t("notes.view.runAgainAria")}><RotateCw className="size-4" /></button>
          {!ro && <button type="button" onClick={toggleCode} className={cn("note-row-act is-visible", code && "is-on")} title={code ? t("notes.view.hideCode") : t("notes.view.editCode")} aria-label={code ? t("notes.view.hideCode") : t("notes.view.editCode")} aria-pressed={code}><Code2 className="size-4" /></button>}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("notes.view.webFileOptionsAria")} className="note-row-act is-visible"><MoreHorizontal className="size-4" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56">
              <DropdownMenuItem onSelect={() => void exportNote({ ...note, title: noteTitle }, "md")}><Download className="size-4" /> {t("notes.view.downloadHtml")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>
      {!ro && <MountedDraftRecovery noteId={note.id} />}
      <div className={cn("note-web-body", code && !ro && "has-code")}>
        <div className="note-web-stage">
          <HtmlFrame html={shown} run={run} title={display({ title: noteTitle, kind: "web" })} className="note-web-frame" minHeight={200} />
        </div>
        {code && !ro && (
          <div className="note-web-code">
            <AnyCodeEditor
              value={html}
              onChange={(v) => {
                touched.current = true;
                setHtml(v);
                onContent(v);
              }}
              language="html"
              minLines={20}
              className="px-1 py-1"
            />
          </div>
        )}
      </div>
    </article>
  );
}
