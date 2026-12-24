import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { Archive, Download, MoreHorizontal } from "lucide-react";
import { isPhone } from "@/lib/device";
import type { NoteLinkOptions } from "@/editor/note-link";
import type { SaveState } from "@/lib/note-saver";
import type { KanbanBoard, Note, NoteSummary } from "@/lib/api";
import { NoteEditor } from "@/editor/note-editor";
import { ArchivedList, KANBAN_CHANGED, KanbanView, kanbanChanged, kcStyle, latestBoard, type KanbanFilter } from "@/editor/kanban-board";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { EditedBy, ShareBits, useReadOnly } from "@/components/note-share";
import { PhoneMoreButton } from "./phone-note-menu";
import { NotebookSheet } from "@/components/phone-notebook-sheets";
import { buildCrumbs, display } from "./helpers";
import { NoteBreadcrumbs, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, NotebookBack } from "./note-topbar";
import { titleHint } from "./page-view";
import { exportNote } from "./export-note";
import { MountedDraftRecovery } from "./draft-recovery-bar";

/** A board open on its own: its name, a filter, and the columns filling the rest of the screen. */
export function KanbanNoteView({ note, all, saveState, onPick, onTitle, onPageTitle, onBoard, links, onBack }: {
  note: Note;
  all: NoteSummary[];
  saveState: SaveState;
  onPick(id: string): void;
  onTitle(t: string): void;
  /** A board kept as a file: its own title, which leaves the file's name alone. */
  onPageTitle(t: string): void;
  onBoard(b: KanbanBoard): void;
  links: NoteLinkOptions;
  onBack?: () => void;
}) {
  const { t } = useI18n();
  const [board, setBoard] = useState<KanbanBoard>(() => latestBoard(note.id, note.updated) ?? note.board!);
  // A board kept as a file shows the title it was given; its file's name is only suggested (see titleHint).
  const onDisk = !!note.local;
  const [titleText, setTitleText] = useState(onDisk ? (note.local?.pageTitle ?? "") : note.title);
  const [filter, setFilter] = useState<KanbanFilter>({ q: "", labels: new Set(), due: false });
  const phone = isPhone();
  const [archivedOpen, setArchivedOpen] = useState(false);
  const me = useRef(Math.random().toString(36).slice(2));
  const titleRef = useRef<HTMLInputElement>(null);
  const crumbs = useMemo(() => buildCrumbs(all, note.parentId), [all, note.parentId]);
  useEffect(() => {
    if (!onDisk) setTitleText(note.title);
    else if (document.activeElement !== titleRef.current) setTitleText(note.local?.pageTitle ?? "");
  }, [note.title, note.local?.pageTitle]);
  // A new board starts in its name.
  useEffect(() => {
    if (!note.title) titleRef.current?.focus();
  }, [note.id]);
  // The same board changed in a portal in this window: follow it.
  useEffect(() => {
    const h = (e: Event) => {
      const d = (e as CustomEvent).detail as { id: string; board: KanbanBoard; from: string };
      if (d.id === note.id && d.from !== me.current) setBoard(d.board);
    };
    window.addEventListener(KANBAN_CHANGED, h);
    return () => window.removeEventListener(KANBAN_CHANGED, h);
  }, [note.id]);
  const change = useCallback(
    (b: KanbanBoard) => {
      setBoard(b);
      kanbanChanged(note.id, b, me.current, { updated: note.updated, dirty: true, origin: board });
      onBoard(b);
    },
    [note.id, note.updated, board, onBoard],
  );
  const strip = useContext(NoteTabsCtx);
  const plus = useContext(NotePlusCtx);
  const drawer = useContext(NoteDrawerCtx);
  const ro = useReadOnly(note);
  const used = board.labels.filter((l) => Object.values(board.cards).some((c) => c.labels.includes(l.id)));
  const toggleLabel = (id: string) =>
    setFilter((f) => {
      const labels = new Set(f.labels);
      labels.has(id) ? labels.delete(id) : labels.add(id);
      return { ...f, labels };
    });
  return (
    <article className="note-page note-canvas-page kb-page">
      <div className="note-topbar">
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip ?? <NoteBreadcrumbs crumbs={crumbs} current={display({ title: titleText, kind: "kanban" })} onPick={onPick} />}
        {plus}
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-1">
          <EditedBy note={note} />
          {!ro && <span className={cn("note-save", saveState)} aria-live="polite">{saveState === "saving" ? t("notes.save.saving") : saveState === "error" ? t("notes.save.error") : t("notes.save.saved")}</span>}
          <ShareBits note={note} />
          {!ro && !phone && <Popover>
            <PopoverTrigger asChild>
              <button type="button" className="note-row-act is-visible" aria-label={t("notes.view.archivedCards")} title={t("notes.view.archivedCards")}>
                <Archive className="size-4" />
              </button>
            </PopoverTrigger>
            <ToolPopover align="end" className="kb-pop w-72 p-1.5">
              <div className="kb-pop-label">{t("notes.view.archivedCards")}</div>
              <ArchivedList board={board} onChange={change} />
            </ToolPopover>
          </Popover>}
          {phone ? (
            <PhoneMoreButton label={t("notes.view.boardOptionsAria")} note={note} canRename={false}
              exports={[{ label: t("notes.view.exportKanban"), onClick: () => void exportNote(note, "md") }]}
              extra={ro ? [] : [{ label: t("notes.view.archivedCards"), icon: Archive, onClick: () => setArchivedOpen(true) }]} />
          ) : <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("notes.view.boardOptionsAria")} className="note-row-act is-visible"><MoreHorizontal className="size-4" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-64">
              <DropdownMenuItem onSelect={() => void exportNote(note, "md")}><Download className="size-4" /> {t("notes.view.exportKanban")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </span>
      </div>
      {!ro && <MountedDraftRecovery noteId={note.id} />}
      {phone && (
        <NotebookSheet open={archivedOpen} onClose={() => setArchivedOpen(false)} title={t("notes.view.archivedCards")} done={t("decks.common.done")}>
          <div className="kb-pop"><ArchivedList board={board} onChange={change} /></div>
        </NotebookSheet>
      )}
      <div className="kb-page-head">
        <span className="kb-page-title-box">
        {onDisk && !ro && titleHint(titleText, note.title) && (
          <span className="kb-page-title kb-page-title-hint" aria-hidden="true">
            <span className="note-title-typed">{titleText}</span>
            {titleHint(titleText, note.title)}
          </span>
        )}
        <input
          ref={titleRef}
          className="kb-page-title"
          readOnly={ro}
          value={titleText}
          placeholder={onDisk ? undefined : t("notes.untitled.kanban")}
          spellCheck={false}
          aria-label={t("notes.view.boardNameAria")}
          onChange={(e) => {
            setTitleText(e.target.value);
            // A board kept as a file: the title is saved in the file, and its name on disk stays as it was.
            if (onDisk) onPageTitle(e.target.value);
            else onTitle(e.target.value);
          }}
          onBlur={() => {
            if (onDisk && titleText !== titleText.trim()) setTitleText(titleText.trim());
          }}
          onKeyDown={(e) => {
            const end = e.currentTarget.selectionStart === titleText.length && e.currentTarget.selectionEnd === titleText.length;
            if (onDisk && !ro && titleHint(titleText, note.title) && ((e.key === "Tab" && !e.shiftKey) || (e.key === "ArrowRight" && end))) {
              e.preventDefault();
              setTitleText(note.title);
              onPageTitle(note.title);
              return;
            }
            if (e.key === "Enter") (e.preventDefault(), e.currentTarget.blur());
          }}
        />
        </span>
        <div className="kb-filter">
          <input value={filter.q} placeholder={t("notes.view.filterCards")} spellCheck={false} onChange={(e) => setFilter((f) => ({ ...f, q: e.target.value }))} onKeyDown={(e) => e.key === "Escape" && setFilter((f) => ({ ...f, q: "" }))} aria-label={t("notes.view.filterCards")} />
          {used.map((l) => (
            <button key={l.id} type="button" className={cn("kb-chip", filter.labels.has(l.id) && "is-on")} style={kcStyle(l.color)} onClick={() => toggleLabel(l.id)}>{l.name}</button>
          ))}
          <button type="button" className={cn("kb-chip", filter.due && "is-on")} style={kcStyle("red")} onClick={() => setFilter((f) => ({ ...f, due: !f.due }))}>{t("notes.view.dueSoon")}</button>
        </div>
      </div>
      <KanbanView boardId={note.id} boardTitle={titleText} board={board} onChange={change} links={links} filter={filter} startAdding={!ro && !Object.keys(board.cards).length && !!note.title} readOnly={ro} renderEditor={(p) => <NoteEditor {...p} />} />
    </article>
  );
}
