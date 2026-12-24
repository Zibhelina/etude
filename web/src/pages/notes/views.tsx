// Leaf note-kind views and shared top-bar primitives for the Notebook screen: folder, page
// (with cover art/drag/picker and backlinks), canvas, kanban, PDF, code/Markdown file,
// web file, new-file dialog, and embedded screen/chat pane hosts.
import { createContext, useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Archive, ArrowUpRight, BookOpen, Check, ChevronDown, ChevronLeft, ChevronRight, Code2, Download, FileCode2, HardDrive, ImagePlus, MoreHorizontal, Pencil, RotateCw, Search, Smile } from "lucide-react";
import { isPhone } from "@/lib/device";
import { usePhone, usePhoneViewport } from "@/lib/phone";
import { isNativeApp } from "@/lib/platform";
import { haptic } from "@/lib/haptics";
import katex from "katex";
import type { NoteLinkOptions } from "@/editor/note-link";
import { etudeFetch, withApiToken } from "@/lib/transport";
import { deferScene, type SaveState } from "@/lib/note-saver";
import { api, type CanvasScene, type KanbanBoard, type Note, type NoteDoc, type NoteLook, type NoteSummary } from "@/lib/api";
import { BANNER_PRESETS } from "@/lib/banner";
import { saveBlobFile, useEtudeSrc } from "@/lib/local-url";
import { PatternSvg } from "@/components/profile-header";
import { NoteEditor, type NoteEditorHandle } from "@/editor/note-editor";
import { NoteIcon, NoteIconPicker } from "@/editor/note-icon";
import { DatabaseEditor } from "@/editor/database";
import { CanvasBoard, exportBoard } from "@/editor/canvas-board";
import { ArchivedList, KANBAN_CHANGED, KanbanView, kanbanChanged, latestBoard, type KanbanFilter } from "@/editor/kanban-board";
import { HtmlFrame, PdfDocument } from "@/editor/note-embed";
import { AnyCodeEditor } from "@/components/live-editor";
import { createFileEditor, fileLanguage, type FileEditorHandle } from "@/editor/file-editor";
import { createMarkdownFileEditor } from "@/editor/markdown-file";
import { renderMarkdown } from "@/components/markdown";
import { copyPath, diskPath } from "@/components/local-files";
import { setVimMode, useVimMode } from "@/lib/vim";
import { useScheme } from "@/lib/theme";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { Action, ToolPopover } from "@/components/ui/workspace";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import { t, useI18n } from "@/lib/i18n";
import { EditedBy, ShareBits, ShareCtx, useReadOnly } from "@/components/note-share";
import { chatKey, dock, dockNode, useDock } from "@/lib/agent-dock";
import { ScreenTabContext, screenTabs, screenTitle, useScreenRoutes } from "@/lib/screen-tabs";
import { clearScreenPanePointer, enterScreenPaneScope, ReplaceRouteContext } from "@/lib/router";
import { ScreenView } from "@/components/screen-view";
import { AgentAvatar } from "@/components/agent-avatar";
import { profileFrom, useAgentProfiles } from "@/lib/agent-profiles";
import { PaneIdCtx } from "@/lib/pane-zoom";
import { LazyLectureButton } from "@/lib/lazy-pages";
import { suppressScrollbar } from "@/lib/scrollbar";
import { startElementScrollRestore, tabScroll } from "@/lib/tab-scroll";
import { FolderExplorer, type FolderExplorerProps } from "./folder-explorer";
import { PhoneBackCtx, PhoneMoreButton } from "./phone-note-menu";
import { PhoneAskButton } from "@/components/phone-shell";
import { NotebookSheet } from "@/components/phone-notebook-sheets";
import { useEdited } from "@/components/phone-notebook";
import { buildCrumbs, display, fallbackIcon, isFile, isMarkdownFile, saveSource, saveWrap, sourceOf, wrapOf, type Tree } from "./helpers";

/** The open-page tabs, when two or more are open. They sit in the page's top bar, where the path would be. */
export const NoteTabsCtx = createContext<React.ReactNode>(null);
/** The + that shows when you hover the top bar: a new page in a new tab. */
export const NotePlusCtx = createContext<React.ReactNode>(null);
/** Desktop / iPad sidebar-tree drawer toggle on the left of the top bar when no drawer is docked. */
export const NoteDrawerCtx = createContext<React.ReactNode>(null);
/** Desktop pane back/forward navigation handlers shared across all Notebook views. */
export const NoteNavCtx = createContext<{ onBack?: () => void; onForward?: () => void } | null>(null);

export function NotebookBack({ onBack }: { onBack?: () => void }) {
  const { t } = useI18n();
  const from = useContext(PhoneBackCtx);
  const nav = useContext(NoteNavCtx);
  const phone = usePhone();
  if (!phone) {
    if (!nav && !onBack) return null;
    const goBack = nav ? nav.onBack : onBack;
    const goForward = nav?.onForward;
    return (
      <span className="note-nav">
        <button
          type="button"
          className="note-nav-btn"
          disabled={!goBack}
          onClick={goBack}
          title={t("desktop.menu.back")}
          aria-label={t("notes.view.backToNotebookAria")}
        >
          <ChevronLeft className="size-4" strokeWidth={2} />
        </button>
        <button
          type="button"
          className="note-nav-btn"
          disabled={!goForward}
          onClick={goForward}
          title={t("notes.folder.forwardAria")}
          aria-label={t("notes.folder.forwardAria")}
        >
          <ChevronRight className="size-4" strokeWidth={2} />
        </button>
      </span>
    );
  }
  if (!onBack) return null;
  return (
    <button type="button" className="note-back" onClick={onBack} aria-label={from ? t("shell.phone.backToAria", { label: from }) : t("notes.view.backToNotebookAria")}>
      <ChevronRight className="size-4 rotate-180" /> <span className="truncate">{from ?? t("notes.notebook")}</span>
    </button>
  );
}

// ---------------------------------------------------------------- shared breadcrumbs

/** Ancestor path bar shared by the note views (in the top bar when there are no tabs, or in the corner under them). */
export function NoteBreadcrumbs({
  crumbs,
  current,
  onPick,
  className = "flex min-w-0 items-center gap-0.5 text-[13px] text-muted-foreground",
  currentClassName,
  onPointerDown,
}: {
  crumbs: NoteSummary[];
  current?: string | null;
  onPick(id: string): void;
  className?: string;
  currentClassName?: string;
  onPointerDown?: React.PointerEventHandler<HTMLElement>;
}) {
  const { t } = useI18n();
  const navRef = useRef<HTMLElement>(null);
  // 0: wide (>=520px), 1: narrow (380..519px), 2: compact (<380px)
  const [sizeTier, setSizeTier] = useState<0 | 1 | 2>(0);

  useEffect(() => {
    const el = navRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const host = el.parentElement ?? el;
    const applyWidth = (w: number) => {
      const next: 0 | 1 | 2 = w > 0 && w < 380 ? 2 : w > 0 && w < 520 ? 1 : 0;
      setSizeTier((prev) => (prev === next ? prev : next));
    };
    applyWidth(host.clientWidth);
    const ro = new ResizeObserver((entries) => {
      const entry = entries[0];
      const w = entry?.contentBoxSize?.[0]?.inlineSize ?? host.clientWidth;
      applyWidth(w);
    });
    ro.observe(host);
    return () => ro.disconnect();
  }, []);

  const narrow = sizeTier >= 1;
  const compact = sizeTier === 2;

  const { head, middle, tail } = useMemo(() => {
    // Tight pane widths (e.g. split pane or iPad with docked drawer): collapse ancestors into the menu so titles never crush to 1 letter.
    if (compact && current != null && crumbs.length >= 1) {
      return { head: null as NoteSummary | null, middle: crumbs, tail: [] as NoteSummary[] };
    }
    if ((compact || narrow) && crumbs.length >= 2) {
      return {
        head: null as NoteSummary | null,
        middle: crumbs.slice(0, -1),
        tail: crumbs.slice(-1),
      };
    }
    const totalChars = crumbs.reduce((n, c) => n + display(c).length, 0) + (current?.length ?? 0);
    const shouldCollapse =
      crumbs.length >= 4 ||
      (crumbs.length === 3 && (narrow || totalChars > 52));
    if (!shouldCollapse) {
      return { head: null as NoteSummary | null, middle: [] as NoteSummary[], tail: crumbs };
    }
    const keepTail = narrow || crumbs.length <= 4 ? 1 : 2;
    return {
      head: crumbs[0] ?? null,
      middle: crumbs.slice(1, Math.max(1, crumbs.length - keepTail)),
      tail: crumbs.slice(Math.max(1, crumbs.length - keepTail)),
    };
  }, [crumbs, current, narrow, compact]);

  const crumbItem = (c: NoteSummary, showSep: boolean) => (
    <span key={c.id} className="flex min-w-0 shrink items-center gap-0.5">
      <button
        type="button"
        title={display(c)}
        className="max-w-[160px] min-w-[3.5ch] truncate rounded-md px-1.5 py-0.5 transition-colors hover:bg-foreground/[0.06] hover:text-foreground outline-ring focus-visible:outline-2"
        onClick={() => onPick(c.id)}
      >
        {display(c)}
      </button>
      {showSep && <ChevronRight className="size-3 shrink-0 opacity-45" aria-hidden="true" />}
    </span>
  );

  return (
    <nav ref={navRef} aria-label={t("notes.view.pathAria")} className={cn("min-w-0", className)} onPointerDown={onPointerDown}>
      {head && crumbItem(head, middle.length > 0 || tail.length > 0 || current != null)}
      {middle.length > 0 && (
        <span className="flex shrink-0 items-center gap-0.5">
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                aria-label={middle.map(display).join(" / ")}
                title={middle.map(display).join(" / ")}
                className="inline-flex h-5 items-center justify-center rounded-md px-1.5 text-muted-foreground transition-colors hover:bg-foreground/[0.07] hover:text-foreground outline-ring focus-visible:outline-2"
              >
                <MoreHorizontal className="size-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="min-w-[180px] max-w-[280px]">
              {middle.map((c) => (
                <DropdownMenuItem key={c.id} onSelect={() => onPick(c.id)}>
                  <NoteIcon icon={c.icon ?? fallbackIcon(c)} className="size-3.5 shrink-0 opacity-75" />
                  <span className="truncate">{display(c)}</span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          {(tail.length > 0 || current != null) && <ChevronRight className="size-3 shrink-0 opacity-45" aria-hidden="true" />}
        </span>
      )}
      {tail.map((c, i) => crumbItem(c, i < tail.length - 1 || current != null))}
      {current != null && <span className={cn("min-w-[6ch] max-w-full truncate px-1.5 text-foreground/80", currentClassName)}>{current}</span>}
    </nav>
  );
}

// ---------------------------------------------------------------- a folder

export function FolderView(props: Omit<FolderExplorerProps, "all" | "tree" | "breadcrumbs"> & Partial<Pick<FolderExplorerProps, "all" | "tree">>) {
  const { folder, kids, onBack, all = [folder, ...kids], tree = new Map([[folder.id, kids]]) } = props;
  const strip = useContext(NoteTabsCtx);
  const plus = useContext(NotePlusCtx);
  const drawer = useContext(NoteDrawerCtx);
  return (
    <article className="note-page note-canvas-page">
      <div className="note-topbar">
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip ?? <span className="ns-tabname"><span className="truncate">{display(folder)}</span></span>}
        {plus}
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-2">
          <ShareBits note={folder} />
        </span>
      </div>
      <FolderExplorer key={folder.id} {...props} hideNav all={all} tree={tree}
        breadcrumbs={<NoteBreadcrumbs crumbs={buildCrumbs(all, folder.parentId)} current={display(folder)} onPick={props.onPick} />} />
    </article>
  );
}

// ---------------------------------------------------------------- the page & its look

const WIDTHS: [NonNullable<NoteLook["width"]>, string][] = [["normal", "notes.view.widthNormal"], ["wide", "notes.view.widthWide"], ["full", "notes.view.widthFull"]];
export const PAGE_FONTS: [NonNullable<NoteLook["font"]>, string][] = [["sans", "notes.view.fontSans"], ["serif", "notes.view.fontSerif"], ["mono", "notes.view.fontMono"]];
export const PAGE_SIZES: [NonNullable<NoteLook["size"]>, string][] = [["small", "notes.view.sizeSmall"], ["normal", "notes.view.sizeNormal"], ["large", "notes.view.sizeLarge"]];

export function CoverArt({ cover }: { cover: NonNullable<NoteLook["cover"]> }) {
  const src = useEtudeSrc(cover.kind === "image" ? `/media/${cover.media}` : null);
  if (cover.kind === "image")
    return <div className="absolute inset-0 bg-muted">{src && <img src={src} alt="" draggable={false} className="size-full object-cover select-none" style={{ objectPosition: `50% ${cover.y}%` }} />}</div>;
  const p = BANNER_PRESETS.find((x) => x.id === cover.id) ?? BANNER_PRESETS[0];
  return (
    <div className="absolute inset-0" style={{ background: p.bg }}>
      <PatternSvg pattern={p.pattern} ink={p.ink} />
    </div>
  );
}

export function CoverPicker({ onPick, onUpload, onRemove, hasCover }: { onPick(id: string): void; onUpload(f: File): void; onRemove?(): void; hasCover: boolean }) {
  const { t } = useI18n();
  const file = useRef<HTMLInputElement>(null);
  return (
    <div className="flex w-[19rem] flex-col gap-3">
      <div className="grid grid-cols-4 gap-2">
        {BANNER_PRESETS.map((p) => (
          <button key={p.id} type="button" aria-label={t("notes.view.coverPresetAria", { name: p.id })} title={p.id} onClick={() => onPick(p.id)} className="relative h-12 overflow-hidden rounded-[8px] ring-1 ring-border transition-transform hover:scale-[1.04]">
            <CoverArt cover={{ kind: "preset", id: p.id }} />
          </button>
        ))}
      </div>
      <div className="flex gap-2">
        <Action variant="outline" onClick={() => file.current?.click()} className="flex-1 justify-center gap-2">
          <ImagePlus className="size-4" /> {t("notes.view.uploadPicture")}
        </Action>
        {hasCover && onRemove && (
          <Action variant="ghost" onClick={onRemove} className="text-muted-foreground hover:text-foreground">{t("notes.view.removeCover")}</Action>
        )}
      </div>
      <input ref={file} type="file" accept="image/*" className="hidden" onChange={(e) => (e.target.files?.[0] && onUpload(e.target.files[0]), (e.target.value = ""))} />
    </div>
  );
}

/** Drag the cover picture up or down to frame it; it saves when you let go. */
export function useCoverDrag(cover: NoteLook["cover"], onY: (y: number, done: boolean) => void) {
  const cleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => cleanupRef.current?.(), []);
  return (e: React.PointerEvent<HTMLDivElement>) => {
    if (cover?.kind !== "image" || e.button !== 0) return;
    const el = e.currentTarget;
    const h = el.getBoundingClientRect().height;
    if (h <= 0) return;
    cleanupRef.current?.();
    const y0 = e.clientY;
    const start = cover.y;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    let y = start;
    const detach = () => {
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", cancel);
      if (cleanupRef.current === detach) cleanupRef.current = null;
    };
    const move = (ev: PointerEvent) => {
      y = Math.max(0, Math.min(100, start - ((ev.clientY - y0) / h) * 100));
      onY(y, false);
    };
    const up = () => {
      detach();
      onY(y, true);
    };
    const cancel = () => {
      detach();
      onY(start, false);
    };
    cleanupRef.current = detach;
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", cancel);
  };
}

/**
 * A page or board kept as a file has a title of its own, apart from its name on disk. Until it has one, the name shows
 * faintly where the title goes, as a suggestion: Tab (or → at the end) takes it, and typing something else replaces it.
 * Returns the part of the name still to show after what's typed, or "" when the name isn't a way to finish it.
 */
export function titleHint(typed: string, name: string): string {
  if (!name) return "";
  if (!typed) return name;
  return typed.length < name.length && name.toLowerCase().startsWith(typed.toLowerCase()) ? name.slice(typed.length) : "";
}

const FIND_KEYS = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform) ? { find: "⌘F", replace: "⇧⌘H" } : { find: "Ctrl+F", replace: "Ctrl+H" };

export function PageView({ note, tree, all, onTitle, onPageTitle, onDoc, saveState, onPick, links, onIcon, onLook, onBack, editorRef, flushLecture }: {
  flushLecture(): Promise<void>;
  note: Note;
  /** The pane's hold on the editor, to put in a page saved somewhere else. */
  editorRef?: React.MutableRefObject<NoteEditorHandle | null>;
  /** Phones: back to the page list. It sits in the top bar, so a cover can start at the very top. */
  onBack?: () => void;
  onIcon(icon: string | null): void;
  onLook(look: NoteLook): void;
  links: NoteLinkOptions;
  tree: Tree;
  all: NoteSummary[];
  onTitle(t: string): void;
  /** A page kept as a file: its own title, which leaves the file's name alone. */
  onPageTitle(t: string): void;
  onDoc(d: NoteDoc | (() => NoteDoc)): void;
  saveState: SaveState;
  onPick(id: string): void;
}) {
  const { t, fmtNumber } = useI18n();
  const title = useRef<HTMLTextAreaElement>(null);
  const hintRef = useRef<HTMLDivElement>(null);
  const ownEd = useRef<NoteEditorHandle | null>(null);
  const ed = editorRef ?? ownEd;
  const findDock = useRef<HTMLDivElement>(null);
  // Find picked in the page's menu opens once the menu has closed (it gives the focus back to its button first).
  const findNext = useRef(false);
  // A page kept as a file shows the title it was given, never its file's name; that name is only suggested.
  const onDisk = !!note.local;
  const [titleText, setTitleText] = useState(onDisk ? (note.local?.pageTitle ?? "") : note.title);
  const phone = isPhone();
  const edited = useEdited();
  // Phones open existing pages with content in Reading mode; empty-body pages open ready to type.
  const [reading, setReading] = useState(() => phone && !!note.text?.trim());
  // Its title changed somewhere else (sidebar rename, another device, an agent): follow it, unless it's being typed here.
  useEffect(() => {
    if (document.activeElement === title.current) return;
    setTitleText(onDisk ? (note.local?.pageTitle ?? "") : note.title);
  }, [onDisk, note.title, note.local?.pageTitle]);
  // A blank-body page starts in editing mode (focusing title when untitled too); pages with content open in Reading mode on phone.
  useEffect(() => {
    const bodyEmpty = !note.text?.trim();
    const titleEmpty = onDisk ? !titleText : !note.title;
    setReading(phone && !bodyEmpty);
    if (titleEmpty && bodyEmpty && !note.share?.readonly) title.current?.focus();
  }, [note.id]);
  const ro = useReadOnly(note);
  const locked = ro || reading;
  const toggleReading = () => {
    haptic("selection");
    setReading((prev) => {
      const next = !prev;
      if (next) (document.activeElement as HTMLElement | null)?.blur?.();
      return next;
    });
  };
  const hint = onDisk && !locked ? titleHint(titleText, note.title) : "";
  useLayoutEffect(() => {
    const el = title.current;
    if (!el) return;
    el.style.height = "0";
    el.style.height = `${Math.max(el.scrollHeight, hintRef.current?.offsetHeight ?? 0)}px`;
  }, [titleText, hint]);
  const onEscapeUp = useCallback(() => title.current?.focus(), []);
  const editorPage = useMemo(() => ({ id: note.id, title: titleText || note.title }), [note.id, titleText, note.title]);
  const takeHint = () => {
    setTitleText(note.title);
    onPageTitle(note.title);
  };
  const crumbs = useMemo(() => buildCrumbs(all, note.parentId), [all, note.parentId]);
  const kids = tree.get(note.id) ?? [];
  const [icon, setIcon] = useState(note.icon);
  const [look, setLook] = useState<NoteLook>(note.look ?? {});
  const noteLookKey = JSON.stringify(note.look ?? {});
  useEffect(() => {
    setIcon(note.icon);
  }, [note.icon]);
  useEffect(() => {
    setLook(note.look ?? {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [noteLookKey]);
  const [iconOpen, setIconOpen] = useState(false);
  const [coverOpen, setCoverOpen] = useState(false);
  const setL = (patch: Partial<NoteLook>, save = true) => {
    const next = { ...look, ...patch };
    for (const k of Object.keys(next) as (keyof NoteLook)[]) if (next[k] === undefined) delete next[k];
    setLook(next);
    if (save) onLook(next);
  };
  const pickIcon = (e: string | null) => {
    setIcon(e);
    onIcon(e);
    setIconOpen(false);
  };
  const upload = async (f: File) => {
    try {
      const m = await api.uploadMedia(f);
      if (m.kind !== "image") throw new Error(t("notes.view.notAPicture"));
      setL({ cover: { kind: "image", media: m.file, y: 50 } });
      setCoverOpen(false);
    } catch (e) {
      toast.error(t("notes.view.coverUploadError", { error: (e as Error).message }));
    }
  };
  const dragCover = useCoverDrag(look.cover, (y, done) => look.cover?.kind === "image" && setL({ cover: { ...look.cover, y: Math.round(y * 10) / 10 } }, done));
  const strip = useContext(NoteTabsCtx);
  const plus = useContext(NotePlusCtx);
  const drawer = useContext(NoteDrawerCtx);
  const shareNow = useContext(ShareCtx)?.shareOf(note.id) ?? note.share;
  const coverRef = useRef<HTMLDivElement>(null);
  const [coverScrolled, setCoverScrolled] = useState(false);
  useEffect(() => {
    if (!phone || !look.cover) {
      setCoverScrolled(false);
      return;
    }
    const el = coverRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      ([entry]) => setCoverScrolled(!entry.isIntersecting),
      { rootMargin: "-58px 0px 0px 0px", threshold: 0 },
    );
    io.observe(el);
    return () => io.disconnect();
  }, [phone, look.cover]);
  const showPath = !!strip && crumbs.length > 0;
  const lookClass = cn("note-sheet", look.width && look.width !== "normal" && `is-${look.width}`, look.font && `font-${look.font}`, look.size && `size-${look.size}`, look.cover && "has-cover", icon && "has-icon", showPath && !look.cover && "has-path");
  return (
    <article className={cn("note-page", strip && "has-tabs")}>
      <div className="note-topbar" data-cover-scrolled={coverScrolled ? "true" : undefined}>
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip ?? (crumbs.length > 0 ? <NoteBreadcrumbs crumbs={crumbs} current={display({ title: titleText })} onPick={onPick} /> : null)}
        {plus}
        <span className={cn("flex shrink-0 items-center", phone ? "gap-0.5" : "gap-2")}>
          <EditedBy note={note} />
          {!ro && !(phone && saveState === "saved") && (
            <span className={cn("note-save", saveState)} aria-live="polite">
              {saveState === "saving" ? t("notes.save.saving") : saveState === "error" ? t("notes.save.error") : t("notes.save.saved")}
            </span>
          )}
          {(!phone || shareNow) && <ShareBits note={note} />}
          {!ro && phone && (
            <button
              type="button"
              onClick={toggleReading}
              data-note-mode={reading ? "reading" : "editing"}
              aria-label={t(reading ? "editor.common.edit" : "notes.phone.read")}
              className={cn("note-mode-btn", !reading && "is-editing")}
            >
              {reading ? <Pencil className="size-[19px]" /> : <BookOpen className="size-[19px]" />}
            </button>
          )}
          {!ro && <LazyLectureButton id={note.id} title={titleText} shared={!!shareNow} editor={ed} flush={flushLecture} />}
          {phone && <PhoneAskButton />}
          {phone ? (
            <PhoneMoreButton
              label={t("notes.view.pageOptionsAria")}
              note={note}
              canRename={onDisk}
              page={{ look, icon, setLook: setL, setIcon: pickIcon, uploadCover: (f) => void upload(f) }}
              onFind={() => ed.current?.find(locked ? "find" : "replace")}
              exports={[
                { label: t("notes.view.exportMarkdown"), onClick: () => void exportNote(note, "md") },
                { label: t("notes.view.exportHtml"), onClick: () => void exportNote(note, "html") },
              ]}
            />
          ) : <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("notes.view.pageOptionsAria")} className="note-row-act is-visible"><MoreHorizontal className="size-4" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56" onCloseAutoFocus={(e) => findNext.current && (e.preventDefault(), (findNext.current = false), ed.current?.find(locked ? "find" : "replace"))}>
              {!ro && <>
              <DropdownMenuLabel className="note-menu-label">{t("notes.view.font")}</DropdownMenuLabel>
              <div className="note-menu-fonts">
                {PAGE_FONTS.map(([id, labelKey]) => (
                  <button key={id} type="button" aria-pressed={(look.font ?? "sans") === id} onClick={() => setL({ font: id === "sans" ? undefined : id })} className={cn("note-menu-font", `font-${id}`, (look.font ?? "sans") === id && "is-on")}>
                    <span className="text-[19px] leading-none">Ag</span>
                    <span className="text-[11.5px] text-muted-foreground">{t(labelKey)}</span>
                  </button>
                ))}
              </div>
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="note-menu-label">{t("notes.view.width")}</DropdownMenuLabel>
              {WIDTHS.map(([id, labelKey]) => (
                <DropdownMenuItem key={id} onSelect={(e) => (e.preventDefault(), setL({ width: id === "normal" ? undefined : id }))}>
                  <Check className={cn("size-4", (look.width ?? "normal") !== id && "opacity-0")} /> {t(labelKey)}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              <DropdownMenuLabel className="note-menu-label">{t("notes.view.textSize")}</DropdownMenuLabel>
              {PAGE_SIZES.map(([id, labelKey]) => (
                <DropdownMenuItem key={id} onSelect={(e) => (e.preventDefault(), setL({ size: id === "normal" ? undefined : id }))}>
                  <Check className={cn("size-4", (look.size ?? "normal") !== id && "opacity-0")} /> {t(labelKey)}
                </DropdownMenuItem>
              ))}
              <DropdownMenuSeparator />
              </>}
              <DropdownMenuItem onSelect={() => void (findNext.current = true)}><Search className="size-4" /> {ro ? t("notes.view.findInPage") : t("notes.view.findAndReplace")}<DropdownMenuShortcut>{ro ? FIND_KEYS.find : FIND_KEYS.replace}</DropdownMenuShortcut></DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onSelect={() => void exportNote(note, "md")}><Download className="size-4" /> {t("notes.view.exportMarkdown")}</DropdownMenuItem>
              <DropdownMenuItem onSelect={() => void exportNote(note, "html")}><Download className="size-4" /> {t("notes.view.exportHtml")}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </span>
      </div>
      <div ref={findDock} className="note-find-dock" />
      {look.cover && (
        <div ref={coverRef} className={cn("note-cover group/cover", look.cover.kind === "image" && "is-image")} onPointerDown={ro ? undefined : dragCover}>
          <CoverArt cover={look.cover} />
          {showPath && (
            <div className="note-cover-path">
              <NoteBreadcrumbs crumbs={crumbs} onPick={onPick} className="note-path on-cover" onPointerDown={(e) => e.stopPropagation()} />
            </div>
          )}
          {!ro && !phone && <div className="note-cover-acts">
            <Popover open={coverOpen} onOpenChange={setCoverOpen}>
              <PopoverTrigger asChild>
                <button type="button" className="note-cover-btn" onPointerDown={(e) => e.stopPropagation()}>{t("notes.view.changeCover")}</button>
              </PopoverTrigger>
              <ToolPopover align="end" className="w-auto p-3">
                <CoverPicker hasCover onPick={(id) => (setL({ cover: { kind: "preset", id } }), setCoverOpen(false))} onUpload={(f) => void upload(f)} onRemove={() => (setL({ cover: undefined }), setCoverOpen(false))} />
              </ToolPopover>
            </Popover>
            {look.cover.kind === "image" && <span className="note-cover-hint">{t("notes.view.dragCoverHint")}</span>}
          </div>}
        </div>
      )}
      <div
        className={lookClass}
        onMouseDown={(e) => {
          if (e.target !== e.currentTarget || locked) return;
          e.preventDefault();
          ed.current?.focusEnd();
        }}
      >
        {/* With tabs in the top bar, the ancestor path sits in-flow on the reading column's left spine. */}
        {showPath && !look.cover && (
          <NoteBreadcrumbs crumbs={crumbs} onPick={onPick} className="note-path" />
        )}
        {/* The page's head: Add icon / Add cover (on hover), optional icon, and title. */}
        <div className="note-head">
        {phone && (
          <nav className="pn-crumb" aria-label={t("notes.view.pathAria")}>
            {(crumbs.length ? crumbs.slice(-2) : [null]).map((c) => <span key={c?.id ?? ""}><button type="button" onClick={() => (c ? onPick(c.id) : onBack?.())}>{c ? display(c) : t("notes.notebook")}</button><ChevronRight aria-hidden /></span>)}
            <span>{t("notes.kind.page")}</span>
          </nav>
        )}
        {!locked && !phone && <div className="note-addons">
          {!icon && (
            <Popover open={iconOpen} onOpenChange={setIconOpen}>
              <PopoverTrigger asChild>
                <button type="button" className="note-addon"><Smile className="size-3.5" /> {t("notes.view.addIcon")}</button>
              </PopoverTrigger>
              <ToolPopover align="start" className="w-auto p-2">
                <NoteIconPicker icon={null} onPick={pickIcon} onRemove={() => pickIcon(null)} />
              </ToolPopover>
            </Popover>
          )}
          {!look.cover && (
            <Popover open={coverOpen} onOpenChange={setCoverOpen}>
              <PopoverTrigger asChild>
                <button type="button" className="note-addon"><ImagePlus className="size-3.5" /> {t("notes.view.addCover")}</button>
              </PopoverTrigger>
              <ToolPopover align="start" className="w-auto p-3">
                <CoverPicker hasCover={false} onPick={(id) => (setL({ cover: { kind: "preset", id } }), setCoverOpen(false))} onUpload={(f) => void upload(f)} />
              </ToolPopover>
            </Popover>
          )}
        </div>}
        {icon && locked && <span className="note-page-icon"><NoteIcon icon={icon} size={72} /></span>}
        {icon && !locked && (
          <Popover open={iconOpen} onOpenChange={setIconOpen}>
            <PopoverTrigger asChild>
              <button type="button" className="note-page-icon" aria-label={t("notes.view.changeIconAria")}><NoteIcon icon={icon} size={72} /></button>
            </PopoverTrigger>
            <ToolPopover align="start" className="w-auto p-2">
              <NoteIconPicker icon={icon} onPick={pickIcon} onRemove={() => pickIcon(null)} />
            </ToolPopover>
          </Popover>
        )}
        <div className="note-title-box">
        {hint && (
          <div ref={hintRef} className="note-title note-title-hint" aria-hidden="true">
            <span className="note-title-typed">{titleText}</span>
            {hint}
          </div>
        )}
        <textarea
          ref={title}
          readOnly={locked}
          tabIndex={locked ? -1 : 0}
          rows={1}
          value={titleText}
          placeholder={onDisk ? undefined : t("notes.untitled.page")}
          aria-label={t("notes.view.titleAria")}
          spellCheck={false}
          autoCorrect="off"
          autoCapitalize="off"
          className={cn("note-title", reading && "pointer-events-none select-text")}
          onChange={(e) => {
            const v = e.target.value.replace(/\n/g, "");
            setTitleText(v);
            // A page kept as a file: the title is saved in the file, and its name on disk stays as it was.
            if (onDisk) onPageTitle(v);
            else onTitle(v);
          }}
          onBlur={() => {
            if (onDisk && titleText !== titleText.trim()) setTitleText(titleText.trim());
          }}
          onKeyDown={(e) => {
            const end = e.currentTarget.selectionStart === e.currentTarget.value.length && e.currentTarget.selectionEnd === e.currentTarget.value.length;
            if (hint && ((e.key === "Tab" && !e.shiftKey) || (e.key === "ArrowRight" && end))) {
              e.preventDefault();
              takeHint();
              return;
            }
            if (e.key === "Enter" || (e.key === "ArrowDown" && end)) {
              e.preventDefault();
              ed.current?.focusStart();
            }
          }}
        />
        </div>
        {phone && <p className="pn-edited">{edited(note.updated)}</p>}
        </div>
        <NoteEditor key={note.id} doc={note.doc} onChangeLazy={onDoc} editorRef={ed} onEscapeUp={onEscapeUp} links={links} page={editorPage} editable={!locked} allowTodoToggle={!ro} shared={!!shareNow} findDock={findDock} />
        <Backlinks id={note.id} title={titleText || note.title} onPick={onPick} />
        {kids.length > 0 && (
          <div className="note-subpages">
            <div className="note-subpages-head">{t("notes.view.pagesInside", { count: kids.length, n: fmtNumber(kids.length) })}</div>
            {kids.map((k) => (
              <button key={k.id} onClick={() => onPick(k.id)} className="note-subpage">
                <NoteIcon icon={k.icon} size={18} fallback={fallbackIcon(k)} />
                <span className="truncate">{display(k)}</span>
              </button>
            ))}
          </div>
        )}
      </div>
    </article>
  );
}

export async function exportNote(note: Note, format: "md" | "html") {
  try {
    const res = await etudeFetch(api.noteExportUrl(note.id, format));
    if (!res.ok) throw new Error(res.statusText);
    const base = (note.title.trim() || (isFile(note) ? t("notes.untitled.file") : t("notes.untitled.page"))).replace(/[\\/:*?"<>|]+/g, " ").trim();
    const filename = note.local ? note.local.name : isFile(note) ? base : `${base.replace(/\.html?$/i, "")}.${note.kind === "canvas" ? "excalidraw" : note.kind === "pdf" ? "pdf" : note.kind === "web" ? "html" : note.kind === "kanban" ? "md" : format}`;
    await saveBlobFile(await res.blob(), filename);
  } catch (e) {
    toast.error(t("notes.view.exportError", { error: (e as Error).message }));
  }
}

/** The pages that link here, under the page. */
function mark(text: string, word: string) {
  const at = word ? text.toLowerCase().indexOf(word.toLowerCase()) : -1;
  if (at < 0) return text;
  return <>{text.slice(0, at)}<mark>{text.slice(at, at + word.length)}</mark>{text.slice(at + word.length)}</>;
}

const backlinksCache = new Map<string, (NoteSummary & { snippet: string })[]>();
function rememberBacklinks(id: string, rows: (NoteSummary & { snippet: string })[]) {
  backlinksCache.delete(id);
  backlinksCache.set(id, rows);
  while (backlinksCache.size > 64) {
    const oldest = backlinksCache.keys().next().value;
    if (oldest === undefined) break;
    backlinksCache.delete(oldest);
  }
}

export function Backlinks({ id, title, onPick }: { id: string; title: string; onPick(id: string): void }) {
  const { t, fmtNumber } = useI18n();
  const [rows, setRows] = useState<(NoteSummary & { snippet: string })[]>(() => backlinksCache.get(id) ?? []);
  useEffect(() => {
    let live = true;
    setRows(backlinksCache.get(id) ?? []);
    api.noteBacklinks(id).then((r) => {
      rememberBacklinks(id, r);
      if (live) setRows(r);
    }).catch(() => {});
    return () => void (live = false);
  }, [id]);
  if (!rows.length) return null;
  return (
    <div className="note-backlinks">
      <div className="note-backlinks-head">{t("notes.view.backlinksCount", { count: rows.length, n: fmtNumber(rows.length) })}</div>
      {rows.map((r) => (
        <button key={r.id} onClick={() => onPick(r.id)} className="note-backlink">
          <span className="flex items-center gap-2 text-[14px] font-[550]"><NoteIcon icon={r.icon} size={18} fallback={fallbackIcon(r)} />{display(r)}<ArrowUpRight className="size-3.5 text-muted-foreground" /></span>
          {r.snippet && <span className="note-backlink-snip block truncate text-[13px] text-muted-foreground">{mark(r.snippet, title)}</span>}
        </button>
      ))}
    </div>
  );
}

// ---------------------------------------------------------------- a canvas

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
  const xapi = useRef<any>(null);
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
      <CanvasBoard key={`${note.id}:${ro}`} scene={note.scene!} onChange={onScene}
        onPrepare={(prepare, draft) => onScene(deferScene(draft, prepare))}
        name={noteTitle} onApi={(a) => (xapi.current = a)} className="note-canvas-full" readOnly={ro} presenceNote={canvasShared ? note.id : undefined} stateKey={note.id} />
    </article>
  );
}

// ---------------------------------------------------------------- a database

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

// ---------------------------------------------------------------- a kanban board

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
            <button key={l.id} type="button" className={cn("kb-chip", filter.labels.has(l.id) && "is-on")} style={{ ["--kc" as any]: `var(--kb-${l.color})` }} onClick={() => toggleLabel(l.id)}>{l.name}</button>
          ))}
          <button type="button" className={cn("kb-chip", filter.due && "is-on")} style={{ ["--kc" as any]: "var(--kb-red)" }} onClick={() => setFilter((f) => ({ ...f, due: !f.due }))}>{t("notes.view.dueSoon")}</button>
        </div>
      </div>
      <KanbanView boardId={note.id} boardTitle={titleText} board={board} onChange={change} links={links} filter={filter} startAdding={!ro && !Object.keys(board.cards).length && !!note.title} readOnly={ro} renderEditor={(p) => <NoteEditor {...p} />} />
    </article>
  );
}

// ---------------------------------------------------------------- a PDF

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

// ---------------------------------------------------------------- a file

/** A link in a Markdown file that was clicked: a [[name]], or the address or path of a [text](link). */
export type FileLink = { kind: "wiki" | "href"; target: string };

/**
 * A code or text file (main.py, report.tex): its name in the top bar and a plain editor filling the rest.
 * A Markdown file gets the live preview instead (its raw text is one menu item away).
 */
export function FileView({ note, all, onTitle, onContent, saveState, onPick, onSave, onBack, onLink }: {
  note: Note;
  all: NoteSummary[];
  onTitle(t: string): void;
  onContent(c: string): void;
  saveState: SaveState;
  onPick(id: string): void;
  onSave(): void;
  onBack?: () => void;
  onLink?(link: FileLink, newTab: boolean): void;
}) {
  const { t, fmtNumber } = useI18n();
  // The name lives in the tab and the sidebar; Rename there changes it, and the highlighting follows.
  // A file on disk shows its Markdown name without the extension there, so the real name comes from the disk.
  const fileName = note.local?.name ?? note.title;
  const host = useRef<HTMLDivElement>(null);
  const ed = useRef<FileEditorHandle | null>(null);
  const vim = useVimMode();
  const [wrap, setWrap] = useState(() => wrapOf(note.id, fileName));
  const [pos, setPos] = useState({ line: 1, col: 1, sel: 0 });
  const [mode, setMode] = useState<string | null>(null);
  const markdown = isMarkdownFile(note);
  const [source, setSource] = useState(() => sourceOf(note.id));
  const live = markdown && !source;
  // What's typed, so switching between the preview and the raw text carries it over.
  const text = useRef((note.content ?? "").replace(/\r\n/g, "\n"));
  // Set while text from somewhere else is put into the editor, so that isn't taken for typing and saved back.
  const quiet = useRef(false);
  const cb = useRef({ onTitle, onContent, onSave, onLink });
  cb.current = { onTitle, onContent, onSave, onLink };
  // A Markdown file's name is its title, shown above the text the way a page's is; typing a new one renames the file.
  const mdExt = /\.(md|markdown)$/i.exec(fileName)?.[0] ?? "";
  const titleRef = useRef("");
  titleRef.current = mdExt ? fileName.slice(0, -mdExt.length) : fileName;
  const extRef = useRef(mdExt);
  extRef.current = mdExt;
  const pane = useContext(PaneIdCtx);
  const paneRef = useRef(pane);
  paneRef.current = pane;
  const crumbs = useMemo(() => buildCrumbs(all, note.parentId), [all, note.parentId]);
  const strip = useContext(NoteTabsCtx);
  const plus = useContext(NotePlusCtx);
  const drawer = useContext(NoteDrawerCtx);
  const ro = useReadOnly(note) || !!note.local?.locked;
  const path = diskPath(note, all);
  useLayoutEffect(() => {
    if (!host.current) return;
    const common = {
      readOnly: ro,
      value: text.current,
      vim,
      onChange: (v: string) => {
        text.current = v;
        if (!quiet.current) cb.current.onContent(v);
      },
      onSave: () => cb.current.onSave(),
      onVimMode: setMode,
    };
    const h = live
      ? createMarkdownFileEditor(host.current, {
          ...common,
          katex,
          renderTable: renderMarkdown,
          title: () => titleRef.current,
          onTitle: (name) => cb.current.onTitle(name + extRef.current),
          onLink: (l, nt) => cb.current.onLink?.(l, nt),
          // Pictures named in a file on disk load from its folder: beside the file, from the folder's top, or by name.
          imageUrl: note.local ? (target) => withApiToken(`/api/folders/raw?from=${encodeURIComponent(note.id)}&target=${encodeURIComponent(target)}`) : undefined,
        })
      : createFileEditor(host.current, { ...common, name: fileName, wrap });
    ed.current = h;
    const where = () => {
      const st = h.view.state;
      const r = st.selection.main;
      const line = st.doc.lineAt(r.head);
      setPos({ line: line.number, col: r.head - line.from + 1, sel: Math.abs(r.to - r.from) });
    };
    const scrollDom = h.view.scrollDOM;
    const saved = tabScroll.getFile(paneRef.current, note.id);
    if (saved && saved.anchor != null && saved.head != null) {
      const len = h.view.state.doc.length;
      const anchor = Math.max(0, Math.min(len, saved.anchor));
      const head = Math.max(0, Math.min(len, saved.head));
      if (anchor !== 0 || head !== 0) {
        h.view.dispatch({ selection: { anchor, head } });
        where();
      }
    }
    let restoringFile = false;
    let restoreHandle: ReturnType<typeof startElementScrollRestore> | null = null;
    const recordScroll = () => {
      if (restoringFile) return;
      const r = h.view.state.selection.main;
      const topBlock = h.view.lineBlockAtHeight(scrollDom.scrollTop);
      tabScroll.saveFile(paneRef.current, note.id, {
        top: scrollDom.scrollTop,
        left: scrollDom.scrollLeft,
        topPos: topBlock.from,
        topOffset: Math.round(scrollDom.scrollTop - topBlock.top),
        anchor: r.anchor,
        head: r.head,
      });
    };
    const onCursor = () => {
      where();
      recordScroll();
    };
    if (saved && (saved.top > 0 || saved.left > 0 || (saved.topPos ?? 0) > 0)) {
      const computeTarget = () => {
        if (saved.topPos != null) {
          const pos = Math.max(0, Math.min(h.view.state.doc.length, saved.topPos));
          const blk = h.view.lineBlockAt(pos);
          return { top: Math.max(0, blk.top + (saved.topOffset ?? 0)), left: saved.left };
        }
        return { top: saved.top, left: saved.left };
      };
      restoringFile = true;
      restoreHandle = startElementScrollRestore(scrollDom, computeTarget, () => {
        restoringFile = false;
      });
      h.view.requestMeasure({
        read() {},
        write() {
          if (restoringFile) restoreHandle?.sync();
        },
      });
    }
    scrollDom.addEventListener("scroll", recordScroll, { passive: true });
    const obs = h.view.dom.addEventListener.bind(h.view.dom);
    obs("keyup", onCursor);
    obs("mouseup", onCursor);
    // A new, empty file starts with the cursor in it; one with something in it waits for a click.
    if (!text.current && !ro) setTimeout(() => h.focus(), 0);
    return () => {
      restoreHandle?.cancel();
      scrollDom.removeEventListener("scroll", recordScroll);
      h.view.dom.removeEventListener("keyup", onCursor);
      h.view.dom.removeEventListener("mouseup", onCursor);
      h.destroy();
      ed.current = null;
    };
    // The editor lives as long as this file is open in this mode; name, Vim and wrap change it in place below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [note.id, ro, live]);
  useEffect(() => void ed.current?.setVim(vim), [vim]);
  useEffect(() => ed.current?.setWrap(wrap), [wrap]);
  useEffect(() => ed.current?.setName(fileName), [fileName]);
  // The file changed somewhere else (another program wrote it, an agent, another window): the open editor takes the
  // new text where it differs, so the cursor and the scroll stay where they are.
  useEffect(() => {
    const h = ed.current;
    const next = (note.content ?? "").replace(/\r\n/g, "\n");
    if (!h || next === text.current) return;
    const cur = h.view.state.doc.toString();
    let a = 0;
    while (a < cur.length && a < next.length && cur.charCodeAt(a) === next.charCodeAt(a)) a++;
    let b = 0;
    while (b < cur.length - a && b < next.length - a && cur.charCodeAt(cur.length - 1 - b) === next.charCodeAt(next.length - 1 - b)) b++;
    quiet.current = true;
    try {
      h.view.dispatch({ changes: { from: a, to: cur.length - b, insert: next.slice(a, next.length - b) } });
    } finally {
      quiet.current = false;
    }
    text.current = next;
  }, [note.content]);
  // .m highlights with Octave's grammar, which is MATLAB's; call it what you'd call it.
  const language = markdown ? "Markdown" : /\.m$/i.test(fileName) ? "MATLAB" : fileLanguage(fileName)?.name ?? t("notes.view.plainText");
  const lines = ed.current?.view.state.doc.lines;
  return (
    <article className={cn("note-page note-canvas-page note-file-page", live && "note-md-page")}>
      <div className="note-topbar">
        {drawer}
        <NotebookBack onBack={onBack} />
        {strip}
        {!strip && <NoteBreadcrumbs crumbs={crumbs} current={(live ? note.title : fileName) || t("notes.untitled.file")} onPick={onPick} currentClassName={!live ? "note-file-name" : undefined} />}
        {plus}
        <span className="flex-1" />
        <span className="flex shrink-0 items-center gap-2">
          <EditedBy note={note} />
          {!ro && <span className={cn("note-save", saveState)} aria-live="polite">{saveState === "saving" ? t("notes.save.saving") : saveState === "error" ? t("notes.save.error") : t("notes.save.saved")}</span>}
          {note.local?.locked && <span className="note-save">{t("notes.view.readOnly")}</span>}
          <ShareBits note={note} />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button type="button" aria-label={t("notes.view.fileOptionsAria")} className="note-row-act is-visible"><MoreHorizontal className="size-4" /></button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-56" onCloseAutoFocus={(e) => (e.preventDefault(), ed.current?.focus())}>
              {markdown && (
                <DropdownMenuItem onSelect={() => setSource((v) => (saveSource(note.id, !v), !v))}>
                  <Check className={cn("size-4", !source && "opacity-0")} /> {t("notes.view.sourceMode")}
                </DropdownMenuItem>
              )}
              {!live && (
                <DropdownMenuItem onSelect={() => setWrap((w) => (saveWrap(note.id, !w), !w))}>
                  <Check className={cn("size-4", !wrap && "opacity-0")} /> {t("notes.view.wrapLongLines")}
                </DropdownMenuItem>
              )}
              <DropdownMenuItem onSelect={() => void setVimMode(!vim)?.catch((e: Error) => toast.error(t("notes.view.saveError", { error: e.message })))}>
                <Check className={cn("size-4", !vim && "opacity-0")} /> {t("notes.view.vimKeys")}
              </DropdownMenuItem>
              <DropdownMenuSeparator />
              {path && <DropdownMenuItem onSelect={() => copyPath(path)}><HardDrive className="size-4" /> {t("notes.local.copyPath")}</DropdownMenuItem>}
              <DropdownMenuItem onSelect={() => void exportNote({ ...note, title: fileName }, "md")}><Download className="size-4" /> {t("notes.view.downloadFile", { name: fileName.trim() || t("notes.untitled.file") })}</DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </span>
      </div>
      <div ref={host} className={cn("note-file-editor", live && "note-md-editor", vim && "is-vim")} />
      {!ro && isPhone() && <PhoneFileKeyboardBar hostRef={host} />}
      <div className="note-file-status" aria-label={t("notes.view.fileStatusAria")}>
        {vim && mode && <span className={cn("note-vim-mode", `is-${mode.split(" ")[0]}`)} aria-live="polite">{mode.toUpperCase()}</span>}
        <span>{language}</span>
        <span className="tabular-nums">
          {pos.sel
            ? t("notes.view.cursorPosSelected", { line: fmtNumber(pos.line), col: fmtNumber(pos.col), sel: fmtNumber(pos.sel) })
            : t("notes.view.cursorPos", { line: fmtNumber(pos.line), col: fmtNumber(pos.col) })}
        </span>
        {lines !== undefined && <span className="tabular-nums max-sm:hidden">{t("notes.view.lineCount", { count: lines, n: fmtNumber(lines) })}</span>}
        {!live && <span className="max-sm:hidden">{wrap ? t("notes.view.wrapOn") : t("notes.view.wrapOff")}</span>}
        {note.local?.broken && <span className="min-w-0 truncate text-[var(--danger)]" title={note.local.broken}>{t("notes.view.brokenFile", { reason: note.local.broken })}</span>}
        {path && <button type="button" className="min-w-0 truncate text-left hover:text-foreground max-sm:hidden" title={t("notes.local.copyPath")} onClick={() => copyPath(path)}>{path}</button>}
      </div>
    </article>
  );
}

/** Phone only: compact floating Done pill above the iOS keyboard while editing a file or Markdown note. */
function PhoneFileKeyboardBar({ hostRef }: { hostRef: React.RefObject<HTMLDivElement | null> }) {
  const { t } = useI18n();
  const [focused, setFocused] = useState(false);
  const nativeApp = isNativeApp();
  const vp = usePhoneViewport(focused && !nativeApp);
  useEffect(() => {
    const sync = () => {
      const a = document.activeElement as HTMLElement | null;
      setFocused(!!(a && hostRef.current?.contains(a)));
    };
    const onBlur = () => requestAnimationFrame(sync);
    document.addEventListener("focusin", sync, true);
    document.addEventListener("focusout", onBlur, true);
    sync();
    return () => {
      document.removeEventListener("focusin", sync, true);
      document.removeEventListener("focusout", onBlur, true);
    };
  }, [hostRef]);
  if (!focused || typeof document === "undefined") return null;
  const bottomOffset = !nativeApp && vp.keyboardOpen ? Math.max(0, window.innerHeight - (vp.top + vp.height)) : 0;
  return createPortal(
    <div
      data-note-kbd-bar
      data-above-keyboard
      style={bottomOffset > 0 ? { bottom: bottomOffset } : undefined}
      className="m-note-kbd-bar pointer-events-none fixed inset-x-0 bottom-0 z-50 flex justify-end px-3 pt-1.5 pb-[max(0.5rem,env(safe-area-inset-bottom))] desktop:hidden"
    >
      <button
        type="button"
        aria-label={t("study.hideKeyboard")}
        onPointerDown={(e) => e.preventDefault()}
        onClick={() => {
          haptic("light");
          (document.activeElement as HTMLElement | null)?.blur?.();
          setFocused(false);
        }}
        className="m-glass-pill pointer-events-auto inline-flex h-10 items-center gap-1.5 rounded-full px-4 text-[14px] font-semibold text-foreground transition-transform active:scale-95"
      >
        <span>{t("notes.editor.common.done")}</span>
        <ChevronDown className="size-4" strokeWidth={2.2} />
      </button>
    </div>,
    document.body,
  );
}

// ---------------------------------------------------------------- a web file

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

/** New file: asks for the name with its extension first, since the extension is what decides the language. */
export function NewFileDialog({ open, onClose, onCreate }: { open: boolean; onClose(): void; onCreate(name: string): void }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  useEffect(() => void (open && setName("")), [open]);
  const clean = name.trim();
  const bad = /[\\/:*?"<>|]/.test(clean);
  const lang = clean ? (/\.m$/i.test(clean) ? "MATLAB" : fileLanguage(clean)?.name ?? null) : null;
  const ok = !!clean && !bad;
  const submit = () => ok && onCreate(clean);
  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="note-newfile sm:max-w-[26rem]" onOpenAutoFocus={(e) => (e.preventDefault(), (e.currentTarget as HTMLElement).querySelector("input")?.focus())}>
        <DialogTitle className="text-[17px]">{t("notes.newFile.title")}</DialogTitle>
        <DialogDescription className="text-[13px]">{t("notes.newFile.desc")}</DialogDescription>
        <form
          className="flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="main.py"
            aria-label={t("notes.newFile.nameAria")}
            spellCheck={false}
            autoComplete="off"
            maxLength={200}
            className="note-newfile-input"
          />
          <div className={cn("flex min-h-[18px] items-center gap-1.5 text-[12.5px]", bad ? "text-[var(--danger)]" : "text-muted-foreground")} aria-live="polite">
            {bad ? (
              t("notes.newFile.invalidChars")
            ) : clean ? (
              <>
                <FileCode2 className="size-3.5" /> {lang ?? t("notes.view.plainText")}
              </>
            ) : null}
          </div>
          <div className="mt-2 flex justify-end gap-2">
            <button type="button" onClick={onClose} className="lib-raised inline-flex h-9 items-center rounded-[10px] px-4 text-[14px] font-[600]">{t("notes.common.cancel")}</button>
            <button type="submit" disabled={!ok} className="lib-primary inline-flex h-9 items-center rounded-[10px] px-4 text-[14px] font-[600] disabled:opacity-50">{t("notes.newFile.create")}</button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ---------------------------------------------------------------- embedded screen & chat tabs

/** A screen (Library, Browse, Stats…) in a split Workbench tab: keeps its own route & internal navigation inside this pane. */
export function ScreenPane({ id, drawer, strip, plus }: { id: string; focused?: boolean; drawer?: React.ReactNode; strip: React.ReactNode; plus: React.ReactNode }) {
  const routes = useScreenRoutes();
  const route = routes[id] ?? "/";
  const replaceRoute = useCallback(
    (to: string) => {
      screenTabs.go(id, to);
    },
    [id],
  );
  useEffect(() => () => clearScreenPanePointer(id), [id]);
  const scope = useCallback(() => enterScreenPaneScope(id), [id]);
  const top = (
    <div className="note-topbar">
      {drawer}
      <NotebookBack />
      {strip ?? <span className="ns-tabname"><span className="truncate">{screenTitle(route)}</span></span>}
      {plus}
      <span />
    </div>
  );
  return (
    <ReplaceRouteContext.Provider value={replaceRoute}>
      <div
        data-screen-pane={id}
        className="contents"
        onClickCapture={scope}
        onKeyDownCapture={scope}
        onSubmitCapture={scope}
        onChangeCapture={scope}
      >
        <ScreenTabContext.Provider value={id}>
          <ScreenView route={route} top={top} />
        </ScreenTabContext.Provider>
      </div>
    </ReplaceRouteContext.Provider>
  );
}

/** A chat open as a tab: the pane's top bar, and under it the chat's own box (kept mounted in its pane while
 *  backgrounded so widget iframes never reload and scroll position never jumps on tab switch). */
export function ChatPage({ id, active = true, roomActive = true, drawer, strip, plus, onFocus }: { id: string; active?: boolean; roomActive?: boolean; drawer?: React.ReactNode; strip: React.ReactNode; plus: React.ReactNode; onFocus(): void }) {
  const { t } = useI18n();
  const key = chatKey(id);
  const meta = useDock().metas[key];
  const profiles = useAgentProfiles();
  const pageRef = useRef<HTMLDivElement>(null);
  const host = useRef<HTMLDivElement>(null);
  const focusPane = useRef(onFocus);
  focusPane.current = onFocus;
  useLayoutEffect(() => {
    const el = host.current!;
    const node = dockNode(key);
    const moved = node.parentElement !== el;
    if (moved) {
      el.appendChild(node);
      // A box that just mounted or moved from another pane starts at its top: back to the newest message.
      const log = node.querySelector<HTMLElement>("[data-agent-scroll]");
      if (log) {
        suppressScrollbar(log);
        log.scrollTop = log.scrollHeight;
      }
    }
    // The chat isn't this pane's child for React, so the pane hears about clicks and focus from the box itself.
    const f = () => focusPane.current();
    el.addEventListener("pointerdown", f, true);
    el.addEventListener("focusin", f);
    return () => {
      el.removeEventListener("pointerdown", f, true);
      el.removeEventListener("focusin", f);
      if (node.parentElement === el) {
        dock.setShown(key, false);
        node.remove();
      }
    };
  }, [key]);
  useLayoutEffect(() => {
    const box = pageRef.current;
    dock.setShown(key, active && roomActive);
    if (!box) return;
    if (active) {
      box.style.height = "";
      box.inert = false;
    } else {
      // In split panes, freeze hidden chats to the pane's visible height (scaled by live pane zoom)
      // so a tall scrollable note in the same pane never stretches them and zoom never overflows past the viewport.
      const multi = !!box.closest(".notes-split.is-multi");
      const paneH = multi ? (box.closest<HTMLElement>(".note-pane-box")?.clientHeight || 0) : 0;
      box.style.height = paneH > 0 ? `calc(${paneH}px / var(--pane-zoom, 1))` : "";
      box.inert = true;
    }
  }, [key, active, roomActive]);
  const slot = useCallback((el: HTMLElement | null) => dock.setSlot(key, active ? el : null), [key, active]);
  return (
    <div ref={pageRef} className={cn("note-canvas-page note-chat-page", !active && "is-hidden")} aria-hidden={!active || undefined}>
      <div className="note-topbar">
        {active ? (
          <>
            {drawer}
            <NotebookBack />
            {strip ?? (
              <span className="ns-tabname">
                <AgentAvatar profile={profileFrom(profiles, meta?.profile || null)} size={16} /> <span className="truncate">{meta?.title || t("notes.tabs.newChat")}</span>
              </span>
            )}
            {plus}
            <span ref={slot} className="note-chat-slot" />
          </>
        ) : null}
      </div>
      <div ref={host} className="note-chat-host" />
    </div>
  );
}
