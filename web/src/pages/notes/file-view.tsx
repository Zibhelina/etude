import { useContext, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { Check, ChevronDown, Download, HardDrive, MoreHorizontal } from "lucide-react";
import { isPhone } from "@/lib/device";
import { usePhoneViewport } from "@/lib/phone";
import { isNativeApp } from "@/lib/platform";
import { haptic } from "@/lib/haptics";
import katex from "katex";
import { withApiToken } from "@/lib/transport";
import type { SaveState } from "@/lib/note-saver";
import type { Note, NoteSummary } from "@/lib/api";
import { createFileEditor, fileLanguage, type FileEditorHandle } from "@/editor/file-editor";
import { createMarkdownFileEditor } from "@/editor/markdown-file";
import { renderMarkdown } from "@/components/markdown";
import { copyPath, diskPath } from "@/components/local-files";
import { setVimMode, useVimMode } from "@/lib/vim";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { EditedBy, ShareBits, useReadOnly } from "@/components/note-share";
import { PaneIdCtx } from "@/lib/pane-zoom";
import { startElementScrollRestore, tabScroll } from "@/lib/tab-scroll";
import { buildCrumbs, isMarkdownFile, saveSource, saveWrap, sourceOf, wrapOf } from "./helpers";
import { NoteBreadcrumbs, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, NotebookBack } from "./note-topbar";
import { exportNote } from "./export-note";
import { MountedDraftRecovery } from "./draft-recovery-bar";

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
      {!ro && <MountedDraftRecovery noteId={note.id} />}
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
