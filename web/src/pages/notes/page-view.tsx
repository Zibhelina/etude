import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { BookOpen, Check, ChevronRight, Download, ImagePlus, MoreHorizontal, Pencil, Search, Smile } from "lucide-react";
import { isPhone } from "@/lib/device";
import { haptic } from "@/lib/haptics";
import type { NoteLinkOptions } from "@/editor/note-link";
import type { SaveState } from "@/lib/note-saver";
import { api, type Note, type NoteDoc, type NoteLook, type NoteSummary } from "@/lib/api";
import { NoteEditor, type NoteEditorHandle } from "@/editor/note-editor";
import { NoteIcon, NoteIconPicker } from "@/editor/note-icon";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Popover, PopoverTrigger } from "@/components/ui/popover";
import { ToolPopover } from "@/components/ui/workspace";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { EditedBy, ShareBits, ShareCtx, useReadOnly } from "@/components/note-share";
import { LazyLectureButton } from "@/lib/lazy-pages";
import { CoverArt, CoverPicker, PAGE_FONTS, PAGE_SIZES, useCoverDrag, WIDTHS } from "./page-look";
import { PhoneMoreButton } from "./phone-note-menu";
import { PhoneAskButton } from "@/components/phone-shell";
import { useEdited } from "@/components/phone-notebook";
import { buildCrumbs, display, fallbackIcon, type Tree } from "./helpers";
import { NoteBreadcrumbs, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, NotebookBack } from "./note-topbar";
import { exportNote } from "./export-note";
import { Backlinks } from "./backlinks";
import { MountedDraftRecovery } from "./draft-recovery-bar";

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
      {!ro && <MountedDraftRecovery noteId={note.id} />}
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
