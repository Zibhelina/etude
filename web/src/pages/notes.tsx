// Notes (beta): a tree of pages on the left, the open page on the right. Every change saves on its own
// (a short pause after you stop typing, and when you leave the page). On a phone the tree is the list
// screen and a page opens on its own.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ChevronRight, ChevronsRight, Code2, Database, FileCode2, FilePlus2, FolderInput, FolderPlus, PenTool, Plus, RotateCw, SquareKanban } from "lucide-react";
import { EtudeLoadingScreen } from "@/components/etude-logo-fold";
import type { NoteLinkOptions, PageRef } from "@/editor/note-link";
import { isLocal } from "@/lib/transport";
import { guardLocalSave } from "@/lib/local-save";
import { jsonFetch } from "@/lib/http";
import { fmtFixedPercent, fmtNumber, t as tr, useI18n } from "@/lib/i18n";
import { NoteSaver, type SaveHooks as SaverHooks, type SaveState } from "@/lib/note-saver";
import { api, ApiError, isFsId, type FolderStamps, type ViewTarget, type ViewCommand, type CanvasScene, type KanbanBoard, type Note, type NoteDoc, type NoteLook, type NoteSummary } from "@/lib/api";
import { addBeforeNavigate, navigate, registerScreenPaneNavigator } from "@/lib/router";
import { usePhone } from "@/lib/phone";
import type { NoteEditorHandle } from "@/editor/note-editor";
import { merge3, mergeDocs } from "../../../src/core/doc-merge.ts";
import { holdReload } from "@/lib/live-reload";
import { clearLatestBoard, kanbanChanged, latestBoard, markBoardSaved, syncLatestBoard } from "@/editor/kanban-board";
import { NotionImportDialog } from "@/components/notion-import-dialog";
import { CreateDatabaseDialog } from "@/editor/database/setup";
import { saveBoardPatch } from "@/editor/kanban-events";
import { webChanged } from "@/editor/note-portal";
import { uploadPdf } from "@/editor/note-embed";
import { copyPath, diskPath, FolderSyncDialog, fsAncestors, fsParent, LocalMediaView, LocalOtherView, OpenFolderDialog } from "@/components/local-files";
import { isTextFile } from "../../../src/core/text-files.ts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { ShareCtx, ShareDialog, ShareInvites, useShareStatus, type ShareCtxValue } from "@/components/note-share";
import { openPresence, usePresencePoll } from "@/lib/presence";
import { shareApi } from "@/lib/share";
import { registerNotesActions, setNotesPagesOpen, setNotesView, toggleSidebarDrawer, useDockedDrawer, useNotesSlot } from "@/lib/sidebar-slot";
import { HomeNotebookContext } from "@/components/home-shelf";
import { getWorkspaceHome } from "@/lib/sidebar-prefs";
import { computeNotebookStatus, setNotebookStatus } from "@/lib/workbench-status";
import {
  findBestDocTab,
  findExistingStartTab,
  isEtudexPath,
  isNotesPath,
  planCloseLastTab,
  shouldShowPaneTabs,
} from "@/lib/workbench-nav";
import { FirstNote, NoteStart, isStartTab, newStartTab, startShortcut, type StartActions } from "@/components/note-start";
import { reportView, setViewHandler } from "@/lib/view-remote";
import { OPEN_NOTE_EVENT, type OpenNoteDetail } from "@/components/agent-rich";
import { isChatTab } from "@/lib/agent-dock";
import { hasScreenGuards, isScreenTab, openScreen, registerScreenOpener, requestScreenExit, screenTabs, screenOf, useScreenRoutes, type ScreenOpen } from "@/lib/screen-tabs";
import { useNoteTreeDrag, type Placement } from "@/components/note-tree-drag";
import { useScreenLines } from "@/lib/screen";
import { inAskPanel, tabShortcut, type TabShortcut } from "@/lib/tab-keys";
import { WEB_HOME, WebLayer, WebPage, canWebTabs, focusAddress, isWebTab, linksInTabs, useWebSettings, webBridge, webTabOfGuest, webTabs, webTitle } from "@/lib/web-tabs";
import { activate, dropPage, closeTab as closeLayoutTab, count, editGroup, findPane, focus as focusLayout, focusedPane, GROUP_COLORS, groupOf, isGroupColor, groupTabs, isPinned, MAX_PANES, moveGroup, moveTab, newGroupId, nextZoom, openIn, openSplit, panes, paneZoom, pinTab, prune, rects, renameTab, setPaneZoom, setRatio, setTabIcon, tabToEnd, ungroup, ungroupTab, type GroupColor, type Layout, type LayoutNode, type PaneNode, type Rect, type Side, type TabDrop, type TabGroup } from "@/lib/note-layout";
import { anchorAt, keepAnchor, ownZoom, PaneIdCtx, wheelFactor, zoomKey, type ZoomBy } from "@/lib/pane-zoom";
import { capturePaneScroll, primaryScroller, startScrollRestore, tabScroll, tabScrollKey } from "@/lib/tab-scroll";
import { beginShellMotion } from "@/lib/shell-motion";
import { canOpenWindows, openNewWindow, windowStore } from "@/lib/window-store";
import {
  buildCrumbs,
  buildSiblingIndex,
  buildTree,
  canOpenSplit,
  diskRows,
  display,
  flattenTree,
  tabDisplay,
  GROUP_DRAG,
  hitTabDrop,
  isFile,
  isFolder,
  isKanban,
  isWeb,
  LAYOUT_KEY,
  loadLayout,
  loadOpenSet,
  OPEN_KEY,
  stampsDiffer,
  type Disk,
  type PanelDrop,
  type TabDragView,
  type Tree,
} from "./notes/helpers";
import { NotebookDrawer } from "./notes/notebook-drawer";
import { VirtualTreeList, type MenuEntry, type RenameProps, type SelectProps, type TabMode } from "./notes/tree";
import { groupLabel, NoteTabs, type GroupActions, type IconActions } from "./notes/note-tabs";
import {
  CanvasView,
  FileView,
  FolderView,
  DatabaseNoteView,
  KanbanNoteView,
  NewFileDialog,
  NotebookBack,
  NoteDrawerCtx,
  NotePlusCtx,
  NoteTabsCtx,
  PageView,
  PdfNoteView,
  ScreenPane,
  WebNoteView,
  type FileLink,
} from "./notes/views";

export { titleHint } from "./notes/views";

const SAVE_MS = 600;

// A restored file can have an older modification time. Collection revisions are ordered.
function noteChanged(id: string, updated: string, current: string) {
  return isFsId(id) ? updated !== current : updated > current;
}

// ---------------------------------------------------------------- saving

type LazyNoteDoc = NoteDoc | (() => NoteDoc);
const resolveDoc = (d: LazyNoteDoc | undefined): NoteDoc | undefined => (typeof d === "function" ? d() : d);
type SavePatch = { title?: string; pageTitle?: string | null; doc?: LazyNoteDoc; scene?: CanvasScene; content?: string; board?: KanbanBoard; icon?: string | null; look?: NoteLook };
type ResolvedSavePatch = Omit<SavePatch, "doc"> & { doc?: NoteDoc };
type CachePatch = SavePatch & { updated?: string; local?: Note["local"] };
type SaveHooks = SaverHooks<Note, SavePatch>;

// A new pane can reopen the same page while its old pane is still flushing edits.
const closingSavers = new Map<NoteSaver<Note, SavePatch>, Promise<void>>();

/** Keeps a page's edits and writes them a moment after the last one, or at once on flush. Only one write runs at a time so slow saves never collide with themselves. */
function useSaver(id: string | null, onSaved: (n: Note, sent: SavePatch) => void, hooks?: React.MutableRefObject<SaveHooks>) {
  const [state, setState] = useState<SaveState>("saved");
  const saved = useRef(onSaved);
  saved.current = onSaved;
  const saverRef = useRef<NoteSaver<Note, SavePatch> | null>(null);
  if (!saverRef.current) {
    saverRef.current = new NoteSaver<Note, SavePatch>({
      debounceMs: SAVE_MS,
      save: (target, pending, opts) => {
        if (typeof pending.doc === "function") {
          pending.doc = pending.doc();
        }
        return saveBoardPatch(target, pending as ResolvedSavePatch & { base?: string }, async (patch) => {
          // Use keepalive on unload/hide when payload fits safely under the browser 64 KiB keepalive cap.
          if (opts?.keepalive && new TextEncoder().encode(JSON.stringify(patch)).byteLength < 56_000) {
            const { res, data } = await jsonFetch<Note & { error?: string }>("PATCH", `/api/notes/${encodeURIComponent(target)}`, patch, { keepalive: true });
            if (!res.ok) throw new ApiError(data?.error ?? res.statusText, res.status);
            return data as Note;
          }
          return api.updateNote(target, patch);
        });
      },
      onSaved: (n, sent) => saved.current(n, sent),
      onError: (e) => toast.error(tr("notes.toast.saveFailed", { error: (e as Error).message })),
      onStateChange: setState,
      getHooks: () => hooks?.current,
    });
    saverRef.current.setTarget(id);
  }
  const saver = saverRef.current;
  // Switching pages: hand off what's left of the old one before moving to the new id.
  useEffect(() => {
    saver.setTarget(id);
  }, [id, saver]);
  useEffect(() => {
    saver.revive();
    const onPageHide = () => void saver.flush({ keepalive: true });
    const unguard = guardLocalSave(() => saver.busy(), onPageHide);
    const onVisibility = () => {
      if (document.visibilityState === "hidden") void saver.flush({ keepalive: true });
    };
    window.addEventListener("pagehide", onPageHide);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      document.removeEventListener("visibilitychange", onVisibility);
      const done = saver.dispose();
      if (saver.busy()) closingSavers.set(saver, done);
      void done.finally(() => {
        if (closingSavers.get(saver) === done) closingSavers.delete(saver);
        unguard();
      });
    };
  }, [saver]);
  const queue = useCallback((patch: SavePatch, targetId?: string) => saver.queue(patch, targetId), [saver]);
  const flush = useCallback(() => saver.flush(), [saver]);
  const busy = useCallback(() => saver.busy(), [saver]);
  const has = useCallback((target: string) => saver.has(target), [saver]);
  const hasKey = useCallback((target: string, key: keyof SavePatch) => saver.hasKey(target, key), [saver]);
  // A new build of the app waits for this page's edits to be written before the window reloads.
  useEffect(() => holdReload(busy), [busy]);
  return { queue, flush, state, busy, has, hasKey };
}

// The pane already restored its scroll before the selected tab is reflected in the address.
function syncNotebookUrl(id: string | null) {
  const { scrollX: left, scrollY: top } = window;
  navigate(id ? `/notes?id=${encodeURIComponent(id)}` : "/notes", { replace: true, top: true });
  if (window.scrollY !== top || window.scrollX !== left) window.scrollTo({ top, left, behavior: "instant" });
}

const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif)$/i;

/** Reads a picked folder (or files) and imports its markdown, uploading its images first. */
async function importPicked(files: FileList, parentId: string | null) {
  const list = [...files].filter((f) => !(f.webkitRelativePath || f.name).split("/").some((p) => p.startsWith(".")));
  const md = list.filter((f) => /\.(md|markdown)$/i.test(f.name) || isTextFile(f.name));
  const pdfFiles = list.filter((f) => /\.pdf$/i.test(f.name));
  if (!md.length && !pdfFiles.length) throw new Error(tr("notes.import.noSupportedFiles"));
  const media: Record<string, string> = {};
  for (const f of list.filter((f) => IMAGE.test(f.name))) {
    const m = await api.uploadMedia(f);
    const rel = (f.webkitRelativePath || f.name).split("/").slice(1).join("/");
    if (rel) media[rel] = m.url;
    media[f.name] ??= m.url;
  }
  const pdfs: { path: string; file: string }[] = [];
  for (const f of pdfFiles) {
    const m = await api.uploadMedia(f);
    if (m.kind === "document") pdfs.push({ path: f.webkitRelativePath || f.name, file: m.url });
  }
  const texts = await Promise.all(md.map(async (f) => ({ path: f.webkitRelativePath || f.name, text: await f.text() })));
  return api.importNotes(texts, media, parentId, pdfs);
}

// ---------------------------------------------------------------- a pane

/** Leaf subscriber keeping Notebook's open-document count synced independently for the sidebar badge. */
function NotebookStatusSync({ layout }: { layout: Layout }) {
  useEffect(() => {
    setNotebookStatus(computeNotebookStatus(layout));
  }, [layout]);
  return null;
}

type PaneCtx = {
  phone: boolean;
  list: NoteSummary[] | null;
  /** `list`, and the pinned and lately opened files of folders the tree doesn't list: what the start page shows. */
  startList: NoteSummary[] | null;
  byId: Map<string, NoteSummary>;
  byIdRef: React.MutableRefObject<Map<string, NoteSummary>>;
  tree: Tree;
  listRef: React.MutableRefObject<NoteSummary[] | null>;
  primed: Map<string, Note>;
  getCachedNote(id: string): Note | undefined;
  cacheNote(n: Note): void;
  patchCache(id: string, patch: CachePatch): void;
  evictNote(id: string): void;
  bumps: Record<string, number>;
  flushers: Set<() => Promise<void>>;
  captureScroll: Map<string, () => void>;
  patchRow(id: string, p: Partial<NoteSummary>): void;
  /** A new name, as typing one in the sidebar gives: a file on this computer is renamed on disk and its tabs follow. */
  renameNote(id: string, title: string): void;
  pick(pane: string, id: string, mode?: "replace" | "new" | "background"): void;
  focus(pane: string): void;
  /** A pane's zoom: a step in (1), out (-1), or back to 100% (0). */
  zoom(pane: string, by: ZoomBy): void;
  missing(pane: string, id: string): void;
  add(parentId: string | null, kind?: "page" | "canvas" | "file" | "web" | "kanban" | "database", title?: string, unique?: boolean): Promise<void>;
  addFolder(parentId: string | null): Promise<void>;
  setKind(n: NoteSummary, kind: "page" | "folder"): Promise<void>;
  setOpen(id: string, on: boolean): void;
  reload(): Promise<void>;
  importVault(): void;
  importNotion(): void;
  /** Open a folder from this computer (not there in the web edition or on a phone). */
  openFolder?: () => void;
  addTutorial(): void;
  importMd(): void;
  pickPdf(parentId: string | null): void;
  newFile(): void;
  setPinned(ids: string[], on: boolean): Promise<void>;
  createFromStart(pane: string, title: string, newTab: boolean): Promise<void>;
};

// No database notes, but the open-folders request failed. Don't guess that the notebook is empty.
function RetryNotebook({ reload }: { reload(): Promise<void> }) {
  return (
    <div className="notes-empty">
      <button type="button" className="inline-flex min-h-11 items-center gap-2 px-4 text-sm" onClick={() => void reload().catch((e) => toast.error((e as Error).message))}>
        <RotateCw className="size-4" />{tr("market.action.tryAgain")}
      </button>
    </div>
  );
}

function startActions(ctx: PaneCtx, pane: string): StartActions {
  return {
    chat: () => {
      if (!openScreen("/agents", "new")) navigate("/agents", { top: true });
    },
    // Replace the invoking tab. An untitled page starts with focus in its title editor.
    page: () => ctx.createFromStart(pane, "", false),
    canvas: () => void ctx.add(null, "canvas"),
    database: () => void ctx.add(null, "database"),
    board: () => void ctx.add(null, "kanban"),
    file: ctx.newFile,
    folder: () => void ctx.addFolder(null),
    pdf: () => ctx.pickPdf(null),
    tutorial: ctx.addTutorial,
    importMd: ctx.importMd,
    importVault: ctx.importVault,
    importNotion: ctx.importNotion,
    openFolder: ctx.openFolder,
    web: canWebTabs() ? () => ctx.pick(pane, webTabs.create(WEB_HOME), "replace") : undefined,
  };
}

/** One open page and its own top bar, editor and saving. With one pane it scrolls with the window, as before. */
function NotePane({ pane, noteId, tabs, ctx, focused, activePane, workbenchActive, multi, zoom, drawer, strip, plus }: {
  pane: string;
  noteId: string | null;
  tabs: string[];
  ctx: PaneCtx;
  focused: boolean;
  activePane: boolean;
  workbenchActive: boolean;
  multi: boolean;
  zoom: number;
  drawer: React.ReactNode;
  strip: React.ReactNode;
  plus: React.ReactNode;
}) {
  const { t: tr } = useI18n();
  const { list, tree, phone } = ctx;
  const workbenchActiveRef = useRef(workbenchActive);
  workbenchActiveRef.current = workbenchActive;
  const screenRoutes = useScreenRoutes();
  const paneRef = useRef<HTMLElement>(null);
  const [note, setNote] = useState<Note | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingSlow, setLoadingSlow] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const bump = noteId ? (ctx.bumps[noteId] ?? 0) : 0;
  const seen = useRef<{ id: string | null; bump: number; retry: number }>({ id: null, bump: 0, retry: 0 });
  const isNoteTab = !!noteId && !isStartTab(noteId) && !isChatTab(noteId) && !isWebTab(noteId) && !isScreenTab(noteId);
  // Instant tab switching: if this note was already opened or primed in this session, render it on frame 0
  // while revalidating in the background instead of blanking the pane over network latency.
  const loaded = isNoteTab
    ? (note && note.id === noteId ? note : (ctx.primed.get(noteId) ?? ctx.getCachedNote(noteId) ?? null))
    : null;

  // The page as this pane last read or wrote it: its time and body, the base for merging a save made somewhere else.
  const base = useRef<{ id: string; updated: string; doc: NoteDoc } | null>(null);
  // Boards, files, web files and canvases: when this pane last read or wrote one, and a count that opens the view
  // again on a version saved somewhere else.
  const stamp = useRef<{ id: string; updated: string } | null>(null);
  const [rev, setRev] = useState(0);
  // A file on this computer: its text as this pane last read or wrote it, the base for putting together what was
  // typed here and what another program wrote to the file meanwhile.
  const fileText = useRef<{ id: string; text: string } | null>(null);
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  // Per-target snapshots kept while a note is active or still draining in handover, so conflict merges after a page switch keep their own base.
  const bases = useRef(new Map<string, { updated: string; doc?: NoteDoc; text?: string }>());
  const edRef = useRef<NoteEditorHandle | null>(null);
  const hooks = useRef<SaveHooks>({});
  // Monotonic generation bumped on every local edit and save so stale in-flight GET responses are discarded.
  const editGen = useRef(0);
  const saverCheckRef = useRef<{ has: (target: string) => boolean; hasKey: (target: string, key: keyof SavePatch) => boolean }>({
    has: () => false,
    hasKey: () => false,
  });
  const saver = useSaver(
    noteId,
    (n, sent) => {
      if (n.id === noteIdRef.current) editGen.current++;
      const stillDirty = saverCheckRef.current.has(n.id);
      const dirtyTitle = saverCheckRef.current.hasKey(n.id, "title");
      const dirtyIcon = saverCheckRef.current.hasKey(n.id, "icon");
      const dirtyLook = saverCheckRef.current.hasKey(n.id, "look");
      const dirtyPageTitle = saverCheckRef.current.hasKey(n.id, "pageTitle");
      if (stillDirty) {
        ctx.patchCache(n.id, {
          updated: n.updated,
          ...(!dirtyTitle ? { title: n.title } : {}),
          ...(!dirtyIcon ? { icon: n.icon } : {}),
          ...(!dirtyLook ? { look: n.look } : {}),
          ...(n.local && !dirtyPageTitle ? { local: n.local } : {}),
        });
      } else {
        if (n.kind === "kanban" && n.board && !markBoardSaved(n.id, n.updated, n.board, sent.board)) {
          ctx.patchCache(n.id, { board: latestBoard(n.id) });
        } else ctx.cacheNote(n);
      }
      if (n.kind === "web" && sent.content !== undefined) webChanged(n.id);
      const sentDoc = resolveDoc(sent.doc);
      const prev = bases.current.get(n.id);
      bases.current.set(n.id, {
        updated: n.updated,
        doc: n.kind === "page" ? (n.doc ?? sentDoc ?? prev?.doc) : prev?.doc,
        text: typeof n.content === "string" ? n.content.replace(/\r\n/g, "\n") : prev?.text,
      });
      if (base.current?.id === n.id) base.current = { id: n.id, updated: n.updated, doc: n.doc ?? sentDoc ?? base.current.doc };
      if (stamp.current?.id === n.id) stamp.current = { id: n.id, updated: n.updated };
      if (fileText.current?.id === n.id && typeof n.content === "string") fileText.current = { id: n.id, text: n.content.replace(/\r\n/g, "\n") };
      ctx.patchRow(n.id, {
        updated: n.updated,
        ...(!dirtyTitle ? { title: n.title } : {}),
        ...(!dirtyIcon ? { icon: n.icon } : {}),
        ...(!dirtyLook ? { look: n.look } : {}),
        ...(n.local && !dirtyPageTitle ? { local: n.local } : {}),
      });
    },
    hooks,
  );
  saverCheckRef.current = { has: saver.has, hasKey: saver.hasKey };
  // Debounce title propagation into the sidebar tree while keeping PageView's local input instant.
  const titlePatchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const titlePatchPendingRef = useRef<{ id: string; patch: Partial<NoteSummary> } | null>(null);
  const flushTitlePatch = useCallback(() => {
    if (titlePatchTimerRef.current !== null) {
      clearTimeout(titlePatchTimerRef.current);
      titlePatchTimerRef.current = null;
    }
    const pending = titlePatchPendingRef.current;
    if (pending) {
      titlePatchPendingRef.current = null;
      ctx.patchRow(pending.id, pending.patch);
    }
  }, [ctx.patchRow]);
  const scheduleTitlePatch = useCallback(
    (rid: string, patch: Partial<NoteSummary>) => {
      if (titlePatchPendingRef.current && titlePatchPendingRef.current.id !== rid) {
        flushTitlePatch();
      }
      titlePatchPendingRef.current = {
        id: rid,
        patch: titlePatchPendingRef.current ? { ...titlePatchPendingRef.current.patch, ...patch } : patch,
      };
      if (titlePatchTimerRef.current !== null) clearTimeout(titlePatchTimerRef.current);
      titlePatchTimerRef.current = setTimeout(flushTitlePatch, 200);
    },
    [flushTitlePatch],
  );
  useEffect(() => () => flushTitlePatch(), [noteId, flushTitlePatch]);
  const queueSave = useCallback(
    (id: string, patch: SavePatch) => {
      if (id === noteIdRef.current) editGen.current++;
      ctx.patchCache(id, patch);
      saver.queue(patch, id);
    },
    [ctx.patchCache, saver.queue],
  );
  useEffect(() => {
    if (loaded && loaded.kind === "page") {
      const savedBase = saver.has(loaded.id) ? bases.current.get(loaded.id) : undefined;
      base.current = { id: loaded.id, updated: savedBase?.updated ?? loaded.updated, doc: savedBase?.doc ?? loaded.doc };
    }
  }, [loaded, saver.has]);
  useEffect(() => {
    if (loaded && loaded.kind !== "page") {
      const savedBase = saver.has(loaded.id) ? bases.current.get(loaded.id) : undefined;
      stamp.current = { id: loaded.id, updated: savedBase?.updated ?? loaded.updated };
    }
  }, [loaded, saver.has]);
  useEffect(() => {
    if (loaded?.local && typeof loaded.content === "string") {
      const savedBase = saver.has(loaded.id) ? bases.current.get(loaded.id) : undefined;
      fileText.current = { id: loaded.id, text: savedBase?.text ?? loaded.content.replace(/\r\n/g, "\n") };
    }
  }, [loaded, saver.has]);
  useEffect(() => {
    if (!loaded) return;
    if (loaded.local) {
      const row = ctx.byIdRef.current.get(loaded.id);
      if (row?.local && row.local.pageTitle !== loaded.local.pageTitle) {
        const local = { ...row.local };
        if (loaded.local.pageTitle) local.pageTitle = loaded.local.pageTitle;
        else delete local.pageTitle;
        ctx.patchRow(loaded.id, { local });
      }
    }
    if (!saver.has(loaded.id)) {
      bases.current.set(loaded.id, {
        updated: loaded.updated,
        doc: loaded.kind === "page" ? loaded.doc : undefined,
        text: loaded.local && typeof loaded.content === "string" ? loaded.content.replace(/\r\n/g, "\n") : undefined,
      });
    }
    for (const k of bases.current.keys()) if (k !== loaded.id && !saver.has(k)) bases.current.delete(k);
  }, [loaded, saver.has]);
  /** Puts the newest saved page in the editor with this pane's unsaved edits merged in. Returns the body to write, or null when nothing of ours is left to save. */
  const takeTheirs = useCallback((latest: Note): NoteDoc | null => {
    const ed = edRef.current;
    const b = base.current;
    if (!ed || !b || b.id !== latest.id) return null;
    const theirs = ed.normalize(latest.doc);
    const mine = ed.json();
    const { doc, conflicts } = mergeDocs(ed.normalize(b.doc) as any, mine as any, theirs as any);
    const merged = doc as NoteDoc;
    if (JSON.stringify(merged) !== JSON.stringify(mine)) ed.replace(merged);
    base.current = { id: latest.id, updated: latest.updated, doc: theirs };
    bases.current.set(latest.id, { updated: latest.updated, doc: theirs });
    setNote((cur) =>
      cur?.id === latest.id
        ? { ...cur, doc: theirs, title: latest.title, icon: latest.icon, look: latest.look, updated: latest.updated, local: latest.local, share: latest.share }
        : { ...latest, doc: theirs },
    );
    if (conflicts) toast(tr("notes.toast.pageConflict"));
    return JSON.stringify(merged) === JSON.stringify(theirs) ? null : merged;
  }, []);
  useEffect(() => {
    if (!isNoteTab || !noteId) {
      setNote(null);
      setLoadError(null);
      setLoadingSlow(false);
      return;
    }
    const p = ctx.primed.get(noteId);
    if (p) {
      ctx.primed.delete(noteId);
      ctx.cacheNote(p);
      if (p.kind === "kanban" && p.board) syncLatestBoard(p.id, p.board, p.updated);
      seen.current = { id: noteId, bump, retry: retryNonce };
      setNote(p);
      setLoadError(null);
      setLoadingSlow(false);
      return;
    }
    const cached = ctx.getCachedNote(noteId) ?? (note?.id === noteId ? note : null);
    if (cached && note?.id !== noteId) setNote(cached);
    if (seen.current.id === noteId && seen.current.bump === bump && seen.current.retry === retryNonce && note?.id === noteId) return;
    seen.current = { id: noteId, bump, retry: retryNonce };
    setLoadError(null);
    let live = true;
    let slowTimer: number | null = null;
    if (!cached) {
      setLoadingSlow(false);
      slowTimer = window.setTimeout(() => {
        if (live) setLoadingSlow(true);
      }, 180);
    } else {
      setLoadingSlow(false);
    }
    let activeCtrl: AbortController | null = null;
    let retryTimer: number | null = null;
    const fetchOnce = async (): Promise<Note> => {
      const ctrl = new AbortController();
      activeCtrl = ctrl;
      let timedOut = false;
      const timer = window.setTimeout(() => {
        timedOut = true;
        ctrl.abort();
      }, 10_000);
      try {
        return await api.note(noteId, { signal: ctrl.signal });
      } catch (e) {
        if (timedOut) throw new Error(tr("market.error.requestFailed"));
        throw e;
      } finally {
        window.clearTimeout(timer);
        if (activeCtrl === ctrl) activeCtrl = null;
      }
    };
    const currentStamp = () =>
      (base.current?.id === noteId ? base.current.updated : undefined) ??
      (stamp.current?.id === noteId ? stamp.current.updated : undefined) ??
      bases.current.get(noteId)?.updated ??
      cached?.updated;
    const load = async () => {
      for (const [previous, done] of closingSavers) {
        if (previous.has(noteId)) await done;
        if (!live) return;
      }
      let lastErr: unknown = null;
      for (let attempt = 0; attempt < 2; attempt++) {
        if (!live) return;
        const startGen = editGen.current;
        const startStamp = currentStamp();
        try {
          const fresh = await fetchOnce();
          if (!live) return;
          if (slowTimer !== null) {
            window.clearTimeout(slowTimer);
            slowTimer = null;
          }
          setLoadingSlow(false);
          setLoadError(null);
          if (cached) {
            if (saver.has(noteId) || editGen.current !== startGen) return;
            if (currentStamp() !== startStamp) return;
            if (startStamp && !noteChanged(noteId, fresh.updated, startStamp)) {
              setNote((cur) => (cur?.id === fresh.id ? cur : fresh));
              return;
            }
          }
          ctx.cacheNote(fresh);
          if (!cached) {
            if (fresh.kind === "kanban" && fresh.board) syncLatestBoard(fresh.id, fresh.board, fresh.updated);
            setNote(fresh);
            return;
          }
          if (fresh.kind === "page" && edRef.current && base.current?.id === fresh.id) {
            const doc = takeTheirs(fresh);
            ctx.patchRow(fresh.id, {
              title: fresh.title,
              updated: fresh.updated,
              icon: fresh.icon,
              look: fresh.look,
              ...(fresh.local ? { local: fresh.local } : {}),
            });
            if (doc) queueSave(fresh.id, { doc });
            return;
          }
          if (fresh.kind === "kanban" && fresh.board) kanbanChanged(fresh.id, fresh.board, "outside", { updated: fresh.updated, dirty: false });
          else if (fresh.kind === "canvas" || fresh.kind === "web" || (fresh.kind === "file" && fresh.content === null)) setRev((r) => r + 1);
          setNote(fresh);
          ctx.patchRow(fresh.id, {
            title: fresh.title,
            updated: fresh.updated,
            icon: fresh.icon,
            look: fresh.look,
            ...(fresh.local ? { local: fresh.local } : {}),
          });
          return;
        } catch (e) {
          if (!live) return;
          // Only close the tab when the server explicitly says the note or file is gone (404), never on a transient network error.
          if (e instanceof ApiError && e.status === 404) {
            ctx.evictNote(noteId);
            ctx.missing(pane, noteId);
            return;
          }
          lastErr = e;
          if (attempt === 0) {
            await new Promise<void>((resolve) => {
              retryTimer = window.setTimeout(() => {
                retryTimer = null;
                resolve();
              }, 400);
            });
          }
        }
      }
      if (!live) return;
      if (slowTimer !== null) {
        window.clearTimeout(slowTimer);
        slowTimer = null;
      }
      setLoadingSlow(false);
      if (!cached) {
        const msg = lastErr instanceof Error && lastErr.message ? lastErr.message : tr("market.error.requestFailed");
        setLoadError(msg);
      }
    };
    void load();
    return () => {
      live = false;
      if (slowTimer !== null) window.clearTimeout(slowTimer);
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      activeCtrl?.abort();
    };
  }, [noteId, isNoteTab, bump, retryNonce]);
  // If a transient network error hit while opening a tab, retry automatically as soon as the connection or window comes back.
  useEffect(() => {
    if (!loadError) return;
    const retry = () => setRetryNonce((n) => n + 1);
    window.addEventListener("online", retry);
    window.addEventListener("focus", retry);
    return () => {
      window.removeEventListener("online", retry);
      window.removeEventListener("focus", retry);
    };
  }, [loadError]);
  hooks.current = {
    base: (target) => bases.current.get(target)?.updated ?? (base.current?.id === target ? base.current.updated : undefined),
    conflict: async (target, p, absorbLatest) => {
      for (let i = 0; i < 3; i++) {
        const latest = await api.note(target);
        absorbLatest();
        const isActive = target === noteIdRef.current && !!edRef.current && base.current?.id === target;
        let doc: NoteDoc | null;
        if (isActive) {
          doc = takeTheirs(latest);
        } else if (p.doc !== undefined) {
          const mineDoc = resolveDoc(p.doc)!;
          const norm = (d: NoteDoc) => edRef.current?.normalize(d) ?? d;
          const from = norm(bases.current.get(target)?.doc ?? latest.doc);
          const theirs = norm(latest.doc);
          const { doc: merged } = mergeDocs(from as any, norm(mineDoc) as any, theirs as any);
          bases.current.set(target, { updated: latest.updated, doc: theirs });
          doc = JSON.stringify(merged) === JSON.stringify(theirs) ? null : (merged as NoteDoc);
        } else {
          doc = null;
        }
        if (!doc) {
          p.doc = latest.doc;
          const { doc: _drop, ...rest } = p;
          if (Object.keys(rest).length) return await api.updateNote(target, rest);
          return latest;
        }
        p.doc = doc;
        ctx.patchCache(target, { doc });
        try {
          return await api.updateNote(target, { ...(p as ResolvedSavePatch), doc, base: latest.updated });
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e;
        }
      }
      throw new Error(tr("notes.toast.pageConflictRetry"));
    },
    fileBase: (target) => (isFsId(target) ? (bases.current.get(target)?.updated ?? (stamp.current?.id === target ? stamp.current.updated : undefined)) : undefined),
    // Another program wrote the file while it was being edited here. What was typed and what was written are put
    // together line by line (where both changed the same lines, both stay), shown in the editor, and saved.
    fileConflict: async (target, p, absorbLatest) => {
      const lf = (t: string) => t.replace(/\r\n/g, "\n");
      for (let i = 0; i < 3; i++) {
        const latest = await api.note(target);
        // Typing can continue during every conflict read, even if the tab has since closed.
        absorbLatest();
        let mine = lf(p.content ?? "");
        const theirs = lf(latest.content ?? "");
        const from = bases.current.get(target)?.text ?? (fileText.current?.id === target ? fileText.current.text : theirs);
        const { result, conflicts } = merge3(from.split("\n"), mine.split("\n"), theirs.split("\n"));
        mine = result.join("\n");
        bases.current.set(target, { updated: latest.updated, text: theirs });
        const isActive = target === noteIdRef.current;
        if (isActive) {
          fileText.current = { id: target, text: theirs };
          stamp.current = { id: target, updated: latest.updated };
        }
        // A later try writes the text put together, never the one from before.
        p.content = mine;
        ctx.patchCache(target, { content: mine });
        if (isActive) setNote({ ...latest, content: mine });
        if (i === 0) toast(conflicts ? tr("notes.toast.fileConflictBoth") : tr("notes.toast.fileConflictMerged"));
        if (mine === theirs) return latest;
        try {
          return await api.updateNote(target, { content: mine, base: latest.updated });
        } catch (e) {
          if (!(e instanceof ApiError && e.status === 409)) throw e;
        }
      }
      throw new Error(tr("notes.toast.fileConflictRetry"));
    },
  };
  // A page saved somewhere else (the CLI, an agent, another window) shows up here on its own, without reopening it.
  const isPage = !!loaded && loaded.id === noteId && loaded.kind === "page";
  useEffect(() => {
    if (!isPage || !noteId || isLocal() || !workbenchActive) return;
    let live = true;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== "visible" || saver.busy()) return;
      const b = base.current;
      if (!b || b.id !== noteId) return;
      const startGen = editGen.current;
      checking = true;
      try {
        const { updated } = await api.noteStamp(noteId);
        if (!live || !noteChanged(noteId, updated, b.updated) || saver.busy() || editGen.current !== startGen) return;
        if (base.current !== b) return;
        const latest = await api.note(noteId);
        if (!live || saver.busy() || editGen.current !== startGen) return;
        if (base.current !== b || !noteChanged(noteId, latest.updated, b.updated)) return;
        ctx.cacheNote(latest);
        const doc = takeTheirs(latest);
        ctx.patchRow(latest.id, {
          title: latest.title,
          updated: latest.updated,
          icon: latest.icon,
          look: latest.look,
          ...(latest.local ? { local: latest.local } : {}),
        });
        if (doc) queueSave(latest.id, { doc });
      } catch {
        // Offline or the page went away: the next look or save says so.
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = setInterval(() => void check(), 2000);
    const now = () => void check();
    window.addEventListener("focus", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [isPage, noteId, takeTheirs, workbenchActive]);
  // A board, file, web file or canvas changed somewhere else (the CLI, an agent, another window) shows up here too.
  // A board takes the new version in place, like a change from one of its portals; the others open again on it.
  // Nothing is taken while this pane has a change of its own waiting to be written.
  const watchOther = !!loaded && loaded.id === noteId && (loaded.kind === "kanban" || loaded.kind === "file" || loaded.kind === "web" || loaded.kind === "canvas");
  useEffect(() => {
    if (!watchOther || !noteId || isLocal() || !workbenchActive) return;
    let live = true;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== "visible" || saver.busy()) return;
      const s = stamp.current;
      if (!s || s.id !== noteId) return;
      const startGen = editGen.current;
      checking = true;
      try {
        const { updated } = await api.noteStamp(noteId);
        if (!live || !noteChanged(noteId, updated, s.updated) || saver.busy() || editGen.current !== startGen) return;
        if (stamp.current !== s) return;
        const latest = await api.note(noteId);
        if (!live || saver.busy() || editGen.current !== startGen || latest.id !== noteId) return;
        if (stamp.current !== s || !noteChanged(noteId, latest.updated, s.updated)) return;
        ctx.cacheNote(latest);
        stamp.current = { id: latest.id, updated: latest.updated };
        bases.current.set(latest.id, {
          updated: latest.updated,
          text: latest.local && typeof latest.content === "string" ? latest.content.replace(/\r\n/g, "\n") : undefined,
        });
        ctx.patchRow(latest.id, {
          title: latest.title,
          updated: latest.updated,
          icon: latest.icon,
          look: latest.look,
          ...(latest.local ? { local: latest.local } : {}),
        });
        if (latest.kind === "kanban" && latest.board) kanbanChanged(latest.id, latest.board, "outside", { updated: latest.updated, dirty: false });
        // A file's editor takes the new text where it differs, keeping the cursor; a web file or canvas opens again.
        else if (latest.kind !== "file" || latest.content === null) setRev((r) => r + 1);
        setNote(latest);
      } catch {
        // Offline or it went away: the next look says so.
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = setInterval(() => void check(), 2000);
    const now = () => void check();
    window.addEventListener("focus", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [watchOther, noteId, workbenchActive]);
  useEffect(() => {
    ctx.flushers.add(saver.flush);
    return () => void ctx.flushers.delete(saver.flush);
  }, [saver.flush]);

  const onPick = useCallback((oid: string) => ctx.pick(pane, oid), [ctx.pick, pane]);
  // What [[links]] in the editor see: the pages as they are now. A link opens in this pane.
  const links: NoteLinkOptions = useMemo(
    () => ({
      pages: (q: string): PageRef[] => {
        const all = ctx.listRef.current ?? [];
        const by = new Map(all.map((n) => [n.id, n]));
        const path = (n: NoteSummary) => buildCrumbs(by, n.parentId).map(display).join(" › ");
        const ql = q.toLowerCase();
        const hits = ql
          ? all.filter((n) => n.title.toLowerCase().includes(ql)).sort((a, b) => Number(!a.title.toLowerCase().startsWith(ql)) - Number(!b.title.toLowerCase().startsWith(ql)) || a.title.length - b.title.length)
          : [...all].sort((a, b) => b.updated.localeCompare(a.updated));
        // Pages link to pages of the collection; files on this computer link among themselves, by name.
        return hits.filter((n) => n.id !== noteId && !isFolder(n) && !n.local).map((n) => ({ id: n.id, title: n.title, icon: n.icon, path: path(n) }));
      },
      create: async (title: string) => {
        const n = await api.createNote({ title });
        await ctx.reload();
        return { id: n.id, title: n.title, icon: n.icon, path: "" };
      },
      open: (oid: string) => ctx.pick(pane, oid),
      titleOf: (oid: string) => {
        const n = ctx.byIdRef.current.get(oid);
        return n ? display(n) : null;
      },
    }),
    [noteId, pane, ctx.pick, ctx.reload],
  );

  // A link clicked in a Markdown file: a web address opens as one; anything else is looked for in the file's folder
  // (beside it, from the folder's top, or by name anywhere, as Obsidian does).
  const followLink = useCallback(
    (link: FileLink, newTab: boolean) => {
      const target = link.target.trim();
      if (link.kind === "href" && /^(https?:|mailto:|tel:)/i.test(target)) return void window.open(target, "_blank", "noopener");
      if (!isFsId(noteId)) return void toast(tr("notes.toast.fileLinksOnlyLocal"));
      void api.resolveFolderLink(noteId, target).then(
        ({ id }) => {
          if (id === noteId) return;
          if (id) return ctx.pick(pane, id, newTab ? "new" : "replace");
          const dir = fsParent(noteId);
          const name = target.split("|")[0].split("#")[0].trim();
          toast(tr("notes.toast.missingFileLink", { name }), link.kind === "wiki" && dir && name && !name.includes("/") ? { action: { label: tr("notes.toast.createIt"), onClick: () => void ctx.add(dir, "file", /\.[a-z0-9]+$/i.test(name) ? name : `${name}.md`) } } : undefined);
        },
        (e) => toast.error((e as Error).message),
      );
    },
    [noteId, pane, ctx.pick, ctx.add],
  );

  // A rename or metadata change in the sidebar shows here too (canvases, files, and pages follow row metadata when not locally dirty).
  const row = noteId ? ctx.byId.get(noteId) : undefined;
  const shown = loaded
    ? row && (row.title !== loaded.title || row.icon !== loaded.icon || row.look !== loaded.look || row.local !== loaded.local)
      ? {
          ...loaded,
          ...(!saver.hasKey(loaded.id, "title") ? { title: row.title } : {}),
          ...(!saver.hasKey(loaded.id, "icon") ? { icon: row.icon } : {}),
          ...(!saver.hasKey(loaded.id, "look") ? { look: row.look } : {}),
          ...(row.local && !saver.hasKey(loaded.id, "pageTitle") ? { local: row.local } : {}),
        }
      : loaded
    : null;
  const screenRoute = isScreenTab(noteId) ? (screenRoutes[noteId] ?? "/") : null;
  const scrollKey = noteId ? tabScrollKey(noteId, screenRoute) : null;
  const scrollReady = !noteId ? false : isNoteTab ? Boolean(shown) : isStartTab(noteId) ? Boolean(list) : true;
  const restoringScrollRef = useRef(false);
  const committedScrollKeyRef = useRef<string | null>(null);
  const latestScrollRef = useRef({ scrollKey, ready: scrollReady, multi });
  latestScrollRef.current = { scrollKey, ready: scrollReady, multi };
  const captureNow = useCallback(
    (includeAnchor = true) => {
      const el = paneRef.current;
      const { scrollKey: key, ready: isReady, multi: isMulti } = latestScrollRef.current;
      if (phone || !workbenchActiveRef.current || !el || !key || !isReady || restoringScrollRef.current || committedScrollKeyRef.current !== key) return;
      const snap = capturePaneScroll(el, isMulti, includeAnchor);
      if (snap) tabScroll.save(pane, key, snap);
    },
    [pane, phone],
  );
  useEffect(() => {
    if (phone) return;
    const fn = () => captureNow(true);
    ctx.captureScroll.set(pane, fn);
    return () => {
      if (ctx.captureScroll.get(pane) === fn) ctx.captureScroll.delete(pane);
    };
  }, [ctx.captureScroll, pane, phone, captureNow]);
  useEffect(() => {
    if (phone || !workbenchActive || !scrollKey || !scrollReady) return;
    const el = paneRef.current;
    if (!el) return;
    const scroller = primaryScroller(el, multi);
    let anchorTimer: number | null = null;
    const record = (includeAnchor: boolean) => {
      if (restoringScrollRef.current || committedScrollKeyRef.current !== scrollKey) return;
      const snap = capturePaneScroll(el, multi, includeAnchor);
      if (!snap) return;
      if (!includeAnchor) {
        const prev = tabScroll.get(pane, scrollKey);
        if (prev?.anchor && Math.abs(prev.top - snap.top) <= 2) snap.anchor = prev.anchor;
      }
      tabScroll.save(pane, scrollKey, snap);
    };
    const onScroll = (e: Event) => {
      const t = e.target;
      if (t instanceof Element && t.closest(".is-hidden")) return;
      record(false);
      if (anchorTimer !== null) window.clearTimeout(anchorTimer);
      anchorTimer = window.setTimeout(() => {
        anchorTimer = null;
        record(true);
      }, 120);
    };
    scroller?.addEventListener("scroll", onScroll, { passive: true });
    el.addEventListener("scroll", onScroll, { capture: true, passive: true });
    return () => {
      if (anchorTimer !== null) window.clearTimeout(anchorTimer);
      scroller?.removeEventListener("scroll", onScroll);
      el.removeEventListener("scroll", onScroll, true);
    };
  }, [pane, phone, workbenchActive, multi, scrollKey, scrollReady]);
  useLayoutEffect(() => {
    if (phone || !workbenchActive || !scrollKey) return;
    const el = paneRef.current;
    if (!el) return;
    if (!scrollReady) {
      restoringScrollRef.current = true;
      return;
    }
    committedScrollKeyRef.current = scrollKey;
    restoringScrollRef.current = true;
    const snap = tabScroll.get(pane, scrollKey);
    const cancel = startScrollRestore({
      paneEl: el,
      multi,
      snap,
      onDone: () => {
        restoringScrollRef.current = false;
      },
    });
    return () => {
      cancel();
    };
  }, [pane, phone, workbenchActive, scrollKey, scrollReady, multi]);
  const back = phone ? () => navigate("/notes") : undefined;
  // The top bar of a file from disk that isn't text: its tabs (or its name), nothing to save.
  const localTop = (n: Note) => (
    <div className="note-topbar">
      <NotebookBack onBack={back} />
      {drawer}
      {strip ?? <span className="ns-tabname">{n.local?.name ?? display(n)}</span>}
      {plus}
      <span className="flex-1" />
    </div>
  );
  // Keep the tab bar mounted while a note loads, retries after a network blip, or waits for the list.
  const fallbackTop = (
    <div className="note-topbar">
      <NotebookBack onBack={back} />
      {drawer}
      {strip ?? (row ? <span className="ns-tabname">{tabDisplay(row)}</span> : null)}
      {plus}
      <span className="flex-1" />
    </div>
  );
  // Zoom: CSS zoom on what the pane shows (its top bar stays as it is); a web page and a canvas zoom themselves,
  // a PDF takes the keys and re-renders. The size shows for a moment when it changes, like a browser's.
  const selfZoom = isWebTab(noteId) || (!!shown && (shown.kind === "pdf" || shown.kind === "canvas"));
  const [pill, setPill] = useState(false);
  const firstZoom = useRef(true);
  useEffect(() => {
    if (firstZoom.current) return void (firstZoom.current = false);
    setPill(true);
    const t = setTimeout(() => setPill(false), 1200);
    return () => clearTimeout(t);
  }, [zoom]);
  return (
    <PaneIdCtx.Provider value={pane}>
    <NoteDrawerCtx.Provider value={drawer}>
    <NoteTabsCtx.Provider value={strip}>
      <NotePlusCtx.Provider value={plus}>
        <section
          ref={paneRef}
          data-pane={pane}
          data-pane-note={noteId ?? ""}
          data-pane-kind={shown?.kind ?? ""}
          data-zoom={zoom !== 1 && !selfZoom ? "" : undefined}
          style={zoom !== 1 && !selfZoom ? ({ "--pane-zoom": zoom } as React.CSSProperties) : undefined}
          className={cn("notes-main note-pane", focused && "is-focus")}
          onPointerDownCapture={() => ctx.focus(pane)}
          onFocusCapture={() => ctx.focus(pane)}
        >
          {pill && !(shown && shown.kind === "pdf") && !(shown && shown.kind === "canvas") && (
            <button key={zoom} type="button" className="pane-zoom-pill" onClick={() => ctx.zoom(pane, 0)} title={`${tr("notes.pane.resetZoomTooltip")} (Ctrl 0)`}>
              {fmtFixedPercent(zoom, 0)}
            </button>
          )}
          {isScreenTab(noteId) ? (
            <HomeNotebookContext.Provider value={{
              list: ctx.startList,
              onOpen: (oid, tab) => ctx.pick(pane, oid, tab ?? "replace"),
              onPin: (oid, on) => ctx.setPinned([oid], on),
            }}>
              <ScreenPane id={noteId} focused={activePane} drawer={drawer} strip={strip} plus={plus} />
            </HomeNotebookContext.Provider>
          ) : isWebTab(noteId) ? (
            <WebPage
              key={noteId}
              id={noteId}
              zoom={zoom}
              onFocus={() => ctx.focus(pane)}
              top={
                <div className="note-topbar">
                  {drawer}
                  {strip ?? <span className="ns-tabname">{webTitle(webTabs.get(noteId))}</span>}
                  {plus}
                  <span />
                </div>
              }
            />
          ) : (!noteId || isStartTab(noteId)) && ctx.startList?.length === 0 ? (
            <FirstNote bar={fallbackTop} actions={startActions(ctx, pane)} />
          ) : isStartTab(noteId) ? (
            ctx.startList ? (
              <NoteStart
                key={noteId}
                list={ctx.startList}
                phone={phone}
                autoFocus={workbenchActive && activePane}
                bar={fallbackTop}
                onOpen={(oid, tab) => ctx.pick(pane, oid, tab ?? "replace")}
                onCreate={(title, nt) => void ctx.createFromStart(pane, title, nt)}
                onPin={(n, on) => void ctx.setPinned([n.id], on)}
                actions={startActions(ctx, pane)}
              />
            ) : (
              <article className="note-page" data-note-loading={!list ? "" : undefined}>
                {fallbackTop}
                {list && <RetryNotebook reload={ctx.reload} />}
              </article>
            )
          ) : shown && shown.local && shown.kind === "file" && shown.content === null ? (
            shown.local.type === "image" || shown.local.type === "audio" || shown.local.type === "video" ? (
              <LocalMediaView key={shown.id} note={shown} top={localTop(shown)} />
            ) : (
              <LocalOtherView key={shown.id} note={shown} top={localTop(shown)} path={diskPath(shown, list ?? [])} />
            )
          ) : shown && isFile(shown) ? (
            <FileView
              key={`${shown.id}:${rev}`}
              note={shown}
              all={list ?? []}
              saveState={saver.state}
              onPick={onPick}
              onLink={followLink}
              onTitle={(title) => {
                // A file on this computer is renamed on disk, and its tab follows it to its new name.
                if (isFsId(shown.id)) return ctx.renameNote(shown.id, title);
                ctx.patchRow(shown.id, { title });
                queueSave(shown.id, { title });
              }}
              onContent={(content) => queueSave(shown.id, { content })}
              onSave={() => void saver.flush()}
              onBack={back}
            />
          ) : shown && isWeb(shown) ? (
            <WebNoteView key={`${shown.id}:${rev}`} note={shown} all={list ?? []} saveState={saver.state} onPick={onPick} onContent={(content) => queueSave(shown.id, { content })} onBack={back} />
          ) : shown?.kind === "database" && shown.database ? (
            <DatabaseNoteView key={shown.id} note={shown} all={list ?? []} links={links} onBack={back} onPick={onPick}
              onSaved={(fresh) => {
                ctx.cacheNote(fresh);
                ctx.patchRow(fresh.id, { title: fresh.title, icon: fresh.icon, updated: fresh.updated, ...(fresh.local ? { local: fresh.local } : {}) });
              }} />
          ) : shown && isKanban(shown) ? (
            <KanbanNoteView
              key={shown.id}
              note={shown}
              all={list ?? []}
              saveState={saver.state}
              onPick={onPick}
              links={links}
              onBack={back}
              onTitle={(title) => {
                if (isFsId(shown.id)) return ctx.renameNote(shown.id, title);
                scheduleTitlePatch(shown.id, { title });
                queueSave(shown.id, { title });
              }}
              onPageTitle={(pageTitle) => {
                const row = ctx.byIdRef.current.get(shown.id);
                if (row?.local) {
                  const trimmed = pageTitle.trim();
                  const local = { ...row.local };
                  if (trimmed) local.pageTitle = trimmed;
                  else delete local.pageTitle;
                  scheduleTitlePatch(shown.id, { local });
                }
                queueSave(shown.id, { pageTitle });
              }}
              onBoard={(board) => queueSave(shown.id, { board })}
            />
          ) : shown && shown.kind === "pdf" ? (
            <PdfNoteView key={shown.id} note={shown} all={list ?? []} onPick={onPick} onBack={back} />
          ) : shown && shown.kind === "canvas" ? (
            <CanvasView
              onBack={back}
              key={`${shown.id}:${rev}`}
              note={shown}
              all={list ?? []}
              saveState={saver.state}
              onPick={onPick}
              onTitle={(title) => {
                ctx.patchRow(shown.id, { title });
                queueSave(shown.id, { title });
              }}
              onScene={(scene) => queueSave(shown.id, { scene })}
            />
          ) : shown && isFolder(shown) ? (
            <FolderView
              folder={shown}
              kids={tree.get(shown.id) ?? []}
              onPick={onPick}
              onAdd={() => void ctx.add(shown.id)}
              onAddMarkdown={shown.local ? () => void ctx.add(shown.id, "file", "Untitled.md", true) : undefined}
              onAddFolder={() => void ctx.addFolder(shown.id)}
              onMakePage={shown.local ? undefined : () => void ctx.setKind(shown, "page")}
              path={diskPath(shown, list ?? [])}
              onOpenFolder={(fid) => ctx.setOpen(fid, true)}
              onBack={back}
            />
          ) : shown ? (
            <PageView
              key={shown.id}
              editorRef={edRef}
              note={shown}
              tree={tree}
              all={list ?? []}
              saveState={saver.state}
              onPick={onPick}
              onTitle={(title) => {
                if (isFsId(shown.id)) return ctx.renameNote(shown.id, title);
                scheduleTitlePatch(shown.id, { title });
                queueSave(shown.id, { title });
              }}
              onPageTitle={(pageTitle) => {
                const row = ctx.byIdRef.current.get(shown.id);
                if (row?.local) {
                  const trimmed = pageTitle.trim();
                  const local = { ...row.local };
                  if (trimmed) local.pageTitle = trimmed;
                  else delete local.pageTitle;
                  scheduleTitlePatch(shown.id, { local });
                }
                queueSave(shown.id, { pageTitle });
              }}
              onDoc={(doc) => queueSave(shown.id, { doc })}
              onIcon={(icon) => {
                ctx.patchRow(shown.id, { icon });
                queueSave(shown.id, { icon });
              }}
              onLook={(look) => {
                // The page keeps its own copy of the look; the list icon may have changed in the sidebar since, so that part comes from the row.
                const row = ctx.byIdRef.current.get(shown.id);
                const next: NoteLook = { ...look };
                if (row?.look?.showIcon) next.showIcon = true;
                else delete next.showIcon;
                ctx.patchRow(shown.id, { look: next });
                queueSave(shown.id, { look: next });
              }}
              links={links}
              onBack={back}
            />
          ) : isNoteTab ? (
            <article className="note-page" data-note-loading={loadError ? undefined : ""} data-note-load-error={loadError ? "" : undefined}>
              {fallbackTop}
              {loadError ? (
                <div className="notes-empty">
                  <p className="max-w-sm text-[14px] text-muted-foreground">{loadError}</p>
                  <button
                    type="button"
                    onClick={() => setRetryNonce((n) => n + 1)}
                    className="lib-raised mt-1 inline-flex h-9 items-center gap-2 rounded-[10px] px-4 text-[13.5px] font-[600]"
                  >
                    <RotateCw className="size-3.5" /> {tr("market.action.tryAgain")}
                  </button>
                </div>
              ) : loadingSlow ? (
                <EtudeLoadingScreen size={88} label={tr("decks.common.loading")} className="min-h-[calc(100dvh-96px)] p-6 pb-12" />
              ) : null}
            </article>
          ) : (
            <article className="note-page">{fallbackTop}</article>
          )}
        </section>
      </NotePlusCtx.Provider>
    </NoteTabsCtx.Provider>
    </NoteDrawerCtx.Provider>
    </PaneIdCtx.Provider>
  );
}

// ---------------------------------------------------------------- the screen

/** The page whose place in the tree was last shown; kept outside the screen so coming back doesn't unfold it again. */
let revealedPage: string | null = null;

export function NotesPage({
  id,
  active = true,
}: {
  id: string | null;
  active?: boolean;
}) {
  const { t: tr, fmtNumber } = useI18n();
  const activeRef = useRef(active);
  activeRef.current = active;
  const wasActiveRef = useRef(active);
  useEffect(() => {
    wasActiveRef.current = active;
  }, [active]);
  const phone = usePhone();
  const [dbList, setList] = useState<NoteSummary[] | null>(null);
  // Folders on this computer, open in the Notebook: their own rows, and what's inside each folder that was listed.
  // They sit in the same list as the collection's notes, under the last of them.
  const [disk, setDisk] = useState<Disk>({ roots: [], dirs: {} });
  const diskRef = useRef(disk);
  diskRef.current = disk;
  const [diskOk, setDiskOk] = useState<boolean | null>(() => isLocal() ? false : null);
  const [folderDialog, setFolderDialog] = useState(false);
  // Starting or stopping Sync for a folder on this computer.
  const [syncAsk, setSyncAsk] = useState<{ kind: "on" | "off"; id: string; name: string } | null>(null);
  const list = useMemo(() => (dbList ? [...dbList, ...diskRows(disk)] : null), [dbList, disk]);
  const [open, setOpenSet] = useState<Set<string>>(loadOpenSet);
  const openRef = useRef(open);
  openRef.current = open;
  const tree = useMemo(() => buildTree(list ?? []), [list]);
  const siblingIndex = useMemo(() => buildSiblingIndex(tree), [tree]);
  const flatRows = useMemo(() => flattenTree(tree, open), [tree, open]);
  const flatRowsRef = useRef(flatRows);
  flatRowsRef.current = flatRows;
  const slot = useNotesSlot();
  const dockedDrawer = useDockedDrawer();
  const hasTreeDemand = active || (!phone && !!slot);
  const hasTreeDemandRef = useRef(hasTreeDemand);
  hasTreeDemandRef.current = hasTreeDemand;
  const [renaming, setRenaming] = useState<string | null>(null);
  // New file asks for its name first: undefined = closed, otherwise the parent it goes in.
  const [notionOpen, setNotionOpen] = useState(false);
  const [newDatabaseIn, setNewDatabaseIn] = useState<string | null>();
  const [newFileIn, setNewFileIn] = useState<string | null | undefined>(undefined);
  // A note just made, handed to the pane that opens it so it shows without a reload.
  const primed = useRef(new Map<string, Note>()).current;
  // Session cache of recently opened notes (LRU, 32 entries) so switching tabs never flashes blank over remote latency.
  const noteCache = useRef(new Map<string, Note>()).current;
  // Deferred doc getters for cached notes so typing never runs ProseMirror toJSON() until save or cache read.
  const lazyCacheDocs = useRef(new Map<string, () => NoteDoc>()).current;
  const getCachedNote = useCallback(
    (nid: string) => {
      const cur = noteCache.get(nid);
      if (!cur) return undefined;
      const getDoc = lazyCacheDocs.get(nid);
      if (getDoc) {
        lazyCacheDocs.delete(nid);
        const materialized = { ...cur, doc: getDoc() };
        noteCache.set(nid, materialized);
        return materialized;
      }
      return cur;
    },
    [noteCache, lazyCacheDocs],
  );
  const cacheNote = useCallback(
    (n: Note) => {
      lazyCacheDocs.delete(n.id);
      noteCache.delete(n.id);
      noteCache.set(n.id, n);
      if (noteCache.size > 32) {
        const oldest = noteCache.keys().next().value;
        if (oldest !== undefined) {
          noteCache.delete(oldest);
          lazyCacheDocs.delete(oldest);
        }
      }
    },
    [noteCache, lazyCacheDocs],
  );
  const patchCache = useCallback(
    (nid: string, patch: CachePatch) => {
      const cur = noteCache.get(nid);
      if (!cur) return;
      let nextLocal = patch.local !== undefined ? patch.local : cur.local;
      if (patch.pageTitle !== undefined && nextLocal) {
        const local = { ...nextLocal };
        const trimmed = patch.pageTitle?.trim() ?? "";
        if (trimmed) local.pageTitle = trimmed;
        else delete local.pageTitle;
        nextLocal = local;
      }
      let nextDoc: NoteDoc | undefined;
      if (typeof patch.doc === "function") {
        lazyCacheDocs.set(nid, patch.doc);
      } else if (patch.doc !== undefined) {
        lazyCacheDocs.delete(nid);
        nextDoc = patch.doc;
      }
      const next: Note = {
        ...cur,
        ...(patch.updated !== undefined ? { updated: patch.updated } : {}),
        ...(patch.title !== undefined ? { title: patch.title } : {}),
        ...(patch.icon !== undefined ? { icon: patch.icon } : {}),
        ...(patch.look !== undefined ? { look: patch.look } : {}),
        ...(nextDoc !== undefined ? { doc: nextDoc } : {}),
        ...(patch.scene !== undefined ? { scene: patch.scene } : {}),
        ...(patch.content !== undefined ? { content: patch.content } : {}),
        ...(patch.board !== undefined ? { board: patch.board } : {}),
        ...(nextLocal !== cur.local ? { local: nextLocal } : {}),
      };
      noteCache.delete(nid);
      noteCache.set(nid, next);
    },
    [noteCache, lazyCacheDocs],
  );
  const evictNote = useCallback(
    (nid: string) => {
      noteCache.delete(nid);
      lazyCacheDocs.delete(nid);
      clearLatestBoard(nid);
      for (const k of [...noteCache.keys()]) if (k.startsWith(`${nid}/`)) { noteCache.delete(k); lazyCacheDocs.delete(k); }
    },
    [noteCache, lazyCacheDocs],
  );
  // Bumping a note's number makes the pane showing it read it again (it turned into a folder or a page).
  const [bumps, setBumps] = useState<Record<string, number>>({});
  const bumpNote = (nid: string) => {
    evictNote(nid);
    setBumps((b) => ({ ...b, [nid]: (b[nid] ?? 0) + 1 }));
  };
  // Each pane's saver; flushed before tabs move between panes, so the new pane reads what was typed.
  const flushers = useRef(new Set<() => Promise<void>>()).current;
  const flushAll = useCallback(() => Promise.all([...flushers].map((f) => f())).then(() => {}), [flushers]);
  // Each pane's live scroll capturer, called right before tab switches or layout changes.
  const captureScroll = useRef(new Map<string, () => void>()).current;
  const captureAllScrolls = useCallback(() => {
    for (const fn of captureScroll.values()) fn();
  }, [captureScroll]);

  // Files of folders on this computer that are pinned or were opened lately. The tree only knows the folders that
  // are unfolded, so the start page gets these from the server: a pinned file shows there whether or not its
  // folder is listed.
  const [marked, setMarked] = useState<NoteSummary[]>([]);
  const reloadMarked = useCallback(async () => {
    if (isLocal()) return;
    const [pinned, recent] = await Promise.all([api.pinnedNotes(), api.recentNotes(36)]);
    const seen = new Set<string>();
    setMarked([...pinned, ...recent].filter((n) => isFsId(n.id) && !seen.has(n.id) && !!seen.add(n.id)));
  }, []);
  // Which folders on disk the tree lists; worked out further down, from what's unfolded and what's open in tabs.
  const diskNeed = useRef<string[]>([]);
  const diskStamps = useRef<FolderStamps | null>(null);
  const heldSeen = useRef(new Set<string>());
  const diskReloadInFlight = useRef<Promise<void> | null>(null);
  const reloadDisk = useCallback(async (extra: string[] = []) => {
    // The web edition and the phone apps have no disk to open.
    if (isLocal()) return;
    if (!extra.length && diskReloadInFlight.current) return diskReloadInFlight.current;
    const run = (async () => {
      const want = extra.length ? [...new Set([...diskNeed.current, ...extra])].sort() : diskNeed.current;
      const r = await api.folderEntries(want);
      diskStamps.current = r.stamps;
      setDiskOk(r.available);
      setDisk({ roots: r.roots, dirs: Object.fromEntries(Object.entries(r.dirs).filter((e): e is [string, NoteSummary[]] => !!e[1])) });
      void reloadMarked().catch(() => {});
    })();
    if (!extra.length) {
      diskReloadInFlight.current = run;
      run.finally(() => {
        if (diskReloadInFlight.current === run) diskReloadInFlight.current = null;
      });
    }
    return run;
  }, [reloadMarked]);
  const reloadInFlight = useRef<Promise<void> | null>(null);
  const reloadFor = useCallback(async (target?: string) => {
    if (!target && reloadInFlight.current) return reloadInFlight.current;
    const run = (async () => {
      const dirs = target && isFsId(target) ? fsAncestors(target) : [];
      const [notes] = await Promise.all([api.notes(), reloadDisk(dirs).catch(() => {})]);
      // A chat tab belongs to Etudex, never to the notebook tree or its start-page count.
      setList(notes.filter((n) => !isChatTab(n.id)));
    })();
    if (!target) {
      reloadInFlight.current = run;
      run.finally(() => {
        if (reloadInFlight.current === run) reloadInFlight.current = null;
      });
    }
    return run;
  }, [reloadDisk]);
  const reload = useCallback(() => reloadFor(), [reloadFor]);
  const dirtyWhileBackground = useRef(false);
  useEffect(() => {
    if (!hasTreeDemand || (listRef.current && !dirtyWhileBackground.current)) return;
    dirtyWhileBackground.current = false;
    void reload().catch((e) => toast.error((e as Error).message));
  }, [hasTreeDemand, reload]);
  // A canvas made from a page's /canvas block shows up in the tree.
  useEffect(() => {
    const h = () => {
      if (hasTreeDemandRef.current) void reload().catch(() => {});
      else dirtyWhileBackground.current = true;
    };
    window.addEventListener("etude:notes-changed", h);
    return () => window.removeEventListener("etude:notes-changed", h);
  }, [reload]);

  // Notes made, moved, renamed or deleted somewhere else (the CLI, an agent, another window) show up in the tree.
  // Gated on active Notebook demand (active route OR mounted Notes sidebar slot) so backgrounded Notebook does zero 3s polling.
  const lastTreeStampRef = useRef<string | null>(null);
  useEffect(() => {
    if (isLocal() || !hasTreeDemand) return;
    let live = true;
    let checking = false;
    const check = async () => {
      if (checking || document.visibilityState !== "visible") return;
      checking = true;
      try {
        const { stamp } = await api.notesTreeStamp();
        if (!live) return;
        if (!listRef.current || dirtyWhileBackground.current || (lastTreeStampRef.current !== null && stamp !== lastTreeStampRef.current)) {
          dirtyWhileBackground.current = false;
          await reload();
        }
        lastTreeStampRef.current = stamp;
        // Folders on this computer: a file added, removed or renamed in a listed folder, by any program, shows up too.
        const now = await api.folderStamps(Object.keys(diskRef.current.dirs));
        if (live && stampsDiffer(diskStamps.current, now)) await reloadDisk();
        // Removals Sync is holding back for a folder: said once, with the way to let them through.
        for (const h of now.held ?? [])
          toast(tr("notes.toast.syncHeldRemovals", { name: h.name }), { id: `folder-held-${h.syncId}`, description: h.why, duration: Infinity, action: { label: tr("notes.toast.goAhead"), onClick: () => void api.folderSyncGo(h.syncId).catch((e) => toast.error((e as Error).message)) } });
        for (const id of heldSeen.current) if (!(now.held ?? []).some((h) => h.syncId === id)) toast.dismiss(`folder-held-${id}`);
        heldSeen.current = new Set((now.held ?? []).map((h) => h.syncId));
      } catch {
        // Offline: the next look says so.
      } finally {
        checking = false;
      }
    };
    void check();
    const timer = setInterval(() => void check(), 3000);
    const now = () => void check();
    window.addEventListener("focus", now);
    document.addEventListener("visibilitychange", now);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener("focus", now);
      document.removeEventListener("visibilitychange", now);
    };
  }, [hasTreeDemand, reload, reloadDisk]);

  // The title in the tree follows what's typed, before it's saved.
  // Skip whole-tree array rebuilds on autosave acks when only `updated` changed.
  const patchRow = useCallback((rid: string, p: Partial<NoteSummary>) => {
    const existing = byIdRef.current.get(rid);
    if (existing) {
      let visualChanged = false;
      for (const k of Object.keys(p) as (keyof NoteSummary)[]) {
        if (k === "updated") continue;
        const nextVal = p[k];
        const prevVal = existing[k];
        if (nextVal === prevVal) continue;
        if (k === "look" || k === "local" || k === "share") {
          if (JSON.stringify(nextVal ?? null) === JSON.stringify(prevVal ?? null)) continue;
        }
        visualChanged = true;
        break;
      }
      if (!visualChanged) {
        if (p.updated !== undefined) existing.updated = p.updated;
        return;
      }
    }
    if (!isFsId(rid)) return setList((l) => l?.map((n) => (n.id === rid ? { ...n, ...p } : n)) ?? l);
    const at = (rows: NoteSummary[]) => (rows.some((n) => n.id === rid) ? rows.map((n) => (n.id === rid ? { ...n, ...p } : n)) : rows);
    setDisk((d) => ({ roots: at(d.roots), dirs: Object.fromEntries(Object.entries(d.dirs).map(([k, v]) => [k, at(v)])) }));
    setMarked(at);
  }, []);
  // What the start page shows cards for: the tree's rows, and the pinned and lately opened files it doesn't list.
  const startList = useMemo(() => {
    if (!list || (!list.length && diskOk === null)) return null;
    const have = new Set(list.map((n) => n.id));
    const extra = marked.filter((n) => !have.has(n.id));
    return extra.length ? [...list, ...extra] : list;
  }, [list, marked, diskOk]);
  const listRef = useRef(list);
  listRef.current = list;

  // Sharing: the local server syncs shared folders while Notes is open; the tree reads itself again when something came in.
  // Presence: the open note goes to the others (the page's editor adds the cursor), and who's here is read every second.
  const [together, setTogether] = useState(false);
  const share = useShareStatus(() => void reload().catch(() => {}), together);
  const [sharing, setSharing] = useState<string | null>(null);
  const shareBy = useMemo(() => new Map((list ?? []).map((n) => [n.id, n.share])), [list]);
  const shareChanged = useCallback(() => {
    void reload().catch(() => {});
    share.refresh();
  }, [reload, share.refresh]);

  // ---- panes and their tabs. Desktop only: a phone shows one page at a time, from the address.
  const [layout, applyLayout] = useState<Layout>(() => loadLayout(!phone));
  const layoutRef = useRef(layout);
  layoutRef.current = layout;
  const setLayout = useCallback((update: (current: Layout) => Layout) => {
    if (!hasScreenGuards()) return applyLayout(update);
    // Check the proposed change outside React's updater. A split can remove
    // more than one editor, but simply focusing a neighbour unmounts none.
    const current = layoutRef.current;
    const next = update(current);
    const leaving = panes(current.root).flatMap(({ id, active }) =>
      isScreenTab(active) && findPane(next.root, id)?.active !== active ? [active] : [],
    );
    requestScreenExit(leaving, () => applyLayout((l) => l === current ? next : update(l)));
  }, []);
  const splitResizingRef = useRef(false);
  useEffect(() => {
    if (!splitResizingRef.current) windowStore.set(LAYOUT_KEY, JSON.stringify(layout));
  }, [layout]);
  // Capture exact pre-mutation Notebook scroll right before navigating away to Etudex or an App Room.
  useEffect(() => {
    if (phone) return;
    return addBeforeNavigate((to) => {
      if (!activeRef.current) return;
      const destPath = new URL(to, location.origin).pathname;
      if (!isNotesPath(destPath)) captureAllScrolls();
    });
  }, [phone, captureAllScrolls]);
  // Opt-in split ScreenPanes inside the Workbench keep their own internal links inside that ScreenPane.
  useEffect(() => {
    if (phone) return;
    registerScreenPaneNavigator((paneTabId, to) => {
      if (!activeRef.current || !screenTabs.has(paneTabId)) return false;
      const live = panes(layoutRef.current.root).some((p) => p.active === paneTabId);
      if (!live) return false;
      requestScreenExit([paneTabId], () => screenTabs.go(paneTabId, to));
      return true;
    });
    return () => registerScreenPaneNavigator(null);
  }, [phone]);
  const multi = !phone && count(layout.root) > 1;
  const current = phone ? id : (focusedPane(layout)?.active ?? null);
  const openShared = !!current && !!shareBy.get(current);
  const people = usePresencePoll(current, openShared);
  useEffect(() => openPresence(openShared ? current : null), [current, openShared]);
  useEffect(() => setTogether(people.some((p) => p.here)), [people]);
  const shareCtx: ShareCtxValue = useMemo(
    () => ({ available: share.available, status: share.status, shareOf: (nid) => shareBy.get(nid), open: setSharing, people }),
    [shareBy, share.available, share.status, people],
  );

  // Ask Etude hears which pages are open: each pane's tabs, the one in front, and which pane has focus.
  const byId = useMemo(() => new Map((list ?? []).map((n) => [n.id, n])), [list]);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  // The folders on disk whose contents the tree needs: the ones unfolded, and the ones above (or shown in) an open tab.
  const diskNeedNow = useMemo(() => {
    const need = new Set<string>();
    for (const o of open) if (isFsId(o)) need.add(o);
    for (const t of phone ? (id ? [id] : []) : panes(layout.root).flatMap((p) => p.tabs)) {
      if (!isFsId(t)) continue;
      for (const a of fsAncestors(t)) need.add(a);
      if (byId.get(t)?.kind === "folder") need.add(t);
    }
    return [...need].sort();
  }, [open, layout, byId, phone, id]);
  diskNeed.current = diskNeedNow;
  const diskNeedKey = diskNeedNow.join("\n");
  useEffect(() => {
    if (isLocal() || !dbList) return;
    const missing = diskNeedNow.filter((d) => !(d in diskRef.current.dirs));
    if (!missing.length) return;
    let live = true;
    api.folderEntries(missing).then(
      (r) => {
        if (!live) return;
        const got = Object.fromEntries(Object.entries(r.dirs).filter((e): e is [string, NoteSummary[]] => !!e[1]));
        diskStamps.current = { ...r.stamps, dirs: { ...(diskStamps.current?.dirs ?? {}), ...r.stamps.dirs } };
        setDiskOk(r.available);
        setDisk((d) => ({ roots: r.roots, dirs: { ...d.dirs, ...got } }));
        // A folder that isn't there any more folds itself away.
        for (const [k, v] of Object.entries(r.dirs)) if (!v && openRef.current.has(k)) setOpen(k, false);
      },
      () => {},
    );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diskNeedKey, !!dbList]);
  const shownPaneList = phone ? null : panes(layout.root);
  const noteName = (nid: string) => {
    const n = byId.get(nid);
    if (!n) return null;
    // A file on this computer says where it is, so an agent can read the same file.
    if (n.local) return `"${n.local.name}" (a ${n.kind === "folder" ? "folder" : "file"} on this computer at ${diskPath(n, list ?? []) ?? n.local.path}, id ${n.id})`;
    return `"${display(n)}" (${n.kind}, id ${n.id})`;
  };
  useScreenLines(
    "notes",
    !active || !list || !shownPaneList
      ? null
      : shownPaneList.map((p, i) => {
          const webName = (t: string) => `the web page "${webTitle(webTabs.get(t))}" (${webTabs.get(t)?.url || "blank"})`;
          const tabs = p.tabs.filter((t) => !isStartTab(t)).map((t) => (isWebTab(t) ? webName(t) : noteName(t))).filter(Boolean);
          const front = isWebTab(p.active) ? webName(p.active) : p.active && !isStartTab(p.active) ? noteName(p.active) : p.active ? "a New tab (start page)" : "nothing";
          const which = shownPaneList.length > 1 ? `Notebook pane ${i + 1} of ${shownPaneList.length}${layout.focus === p.id ? " (focused)" : ""}` : "Notebook";
          return `${which}: showing ${front}${tabs.length > 1 ? `; tabs open: ${tabs.join(", ")}` : ""}`;
        }),
  );

  // The address opens a page in the focused pane (a plain click in the sidebar, a link, Ctrl+K), or goes to the
  // pane where it's already open. With nothing open, ONE NoteStart opens (never duplicating NoteStart).
  const lastId = useRef<string | null | undefined>(undefined);
  const preserveFocusOnSurface = useRef(false);
  useEffect(() => {
    if (phone) return;
    // Notebook stays mounted warm behind Etudex and App Rooms: never mutate layout or URL while backgrounded.
    if (!active) {
      lastId.current = undefined;
      return;
    }
    if (!list) return;
    const effectiveId = isChatTab(id) ? null : id;
    if (lastId.current === effectiveId) return;
    lastId.current = effectiveId;
    const l = layoutRef.current;
    const captureIfLive = () => {
      if (wasActiveRef.current) captureAllScrolls();
    };
    if (!effectiveId) {
      const focused = focusedPane(l);
      let front = focused?.active ?? null;
      if (preserveFocusOnSurface.current) {
        preserveFocusOnSurface.current = false;
        if (front && !isChatTab(front)) {
          lastId.current = front;
          lastActive.current = front;
          syncNotebookUrl(front);
          return;
        }
      }
      if (front && !isScreenTab(front) && !isChatTab(front)) {
        lastId.current = front;
        syncNotebookUrl(front);
        return;
      }
      const bestDoc = findBestDocTab(l);
      if (bestDoc) {
        captureIfLive();
        setLayout((x) => activate(x, bestDoc.paneId, bestDoc.tabId));
        front = bestDoc.tabId;
      } else {
        const existingStart = findExistingStartTab(l);
        if (existingStart) {
          captureIfLive();
          setLayout((x) => activate(x, existingStart.paneId, existingStart.tabId));
          front = existingStart.tabId;
        } else {
          captureIfLive();
          const t = newStartTab();
          setLayout((x) => openIn(x, x.focus, t, "new"));
          front = t;
        }
      }
      if (front) {
        lastId.current = front;
        syncNotebookUrl(front);
      }
      return;
    }
    captureIfLive();
    const newTab = new URLSearchParams(location.search).get("tab") === "new";
    if (newTab) syncNotebookUrl(effectiveId);
    setLayout((x) => {
      const owner = panes(x.root).find((p) => p.tabs.includes(effectiveId));
      if (owner) return activate(x, owner.id, effectiveId);
      const front = focusedPane(x)?.active ?? null;
      const mode = newTab || isScreenTab(front) ? "new" : "replace";
      return openIn(x, x.focus, effectiveId, mode);
    });
  }, [id, list, phone, active, captureAllScrolls]);
  const lastActive = useRef(current);
  // …and the address follows the focused pane's tab ONLY while Notebook is active (never hijacking Etudex or App Room URLs).
  useEffect(() => {
    if (phone) return;
    if (!active) {
      lastActive.current = current;
      return;
    }
    if (lastActive.current === current) return;
    lastActive.current = current;
    lastId.current = current;
    if (current !== id) syncNotebookUrl(current);
  }, [current, phone, active, id]);
  // Prune any legacy /agents or /etudex screen tabs or stray chat:* tabs from Notebook (chats live strictly in Etudex).
  useEffect(() => {
    if (phone) return;
    const isForbidden = (t: string) => isChatTab(t) || (isScreenTab(t) && isEtudexPath(screenOf(screenTabs.route(t) ?? "/")));
    if (!panes(layout.root).some((p) => p.tabs.some(isForbidden))) return;
    setLayout((l) => prune(l, (t) => !isForbidden(t)));
  }, [layout, phone]);
  // Opening a note tells the server, for the start page's Jump back in (folders don't count, the server knows).
  useEffect(() => {
    if (!active || !current || isStartTab(current) || isChatTab(current) || isWebTab(current) || isScreenTab(current)) return;
    let live = true;
    api.noteOpened(current).then((n) => live && (patchRow(n.id, { opened: n.opened }), isFsId(n.id) && void reloadMarked().catch(() => {})), () => {});
    return () => void (live = false);
  }, [active, current]);
  // Pages that were archived or deleted leave their tabs.
  useEffect(() => {
    if (!list) return;
    const ids = new Set(list.map((n) => n.id));
    // A file on disk leaves its tab once its open folder was closed, or its own folder was listed without it. Until
    // a folder is listed, its files' tabs wait.
    const d = diskRef.current;
    const diskGone = (x: string) => {
      if (!diskStamps.current) return false;
      if (!d.roots.some((r) => r.id === x.split("/")[0])) return true;
      const parent = fsParent(x);
      const kids = parent ? d.dirs[parent] : undefined;
      return !!kids && !kids.some((n) => n.id === x);
    };
    setLayout((l) => {
      const keep = (x: string) => ids.has(x) || isStartTab(x) || (isScreenTab(x) && screenTabs.has(x) && !isEtudexPath(screenOf(screenTabs.route(x) ?? "/"))) || (isWebTab(x) && webTabs.has(x)) || (isFsId(x) && !diskGone(x));
      for (const p of panes(l.root)) for (const t of p.tabs) if (!keep(t)) tabScroll.clear(p.id, t);
      const next = prune(l, keep);
      if (!phone && activeRef.current && list.length > 0 && count(next.root) === 1) {
        const only = panes(next.root)[0];
        if (only.tabs.length === 0) return openIn(next, only.id, newStartTab(), "new");
      }
      return next;
    });
  }, [list]);
  // Keep web tabs and split screen tabs in sync with Notebook's open tabs (Etudex owns docked chats).
  useEffect(() => {
    if (phone) return;
    // A web tab that closed forgets its page (in the desktop app; elsewhere they stay for when it's opened there).
    if (canWebTabs()) webTabs.keep(new Set(panes(layout.root).flatMap((p) => p.tabs).filter(isWebTab)));
    // A screen tab that closed forgets its route.
    screenTabs.keep(new Set(panes(layout.root).flatMap((p) => p.tabs).filter(isScreenTab)));
  }, [layout, phone]);

  const setOpen = useCallback((oid: string, on: boolean) => {
    setOpenSet((s) => {
      const next = new Set(s);
      if (on) next.add(oid);
      else next.delete(oid);
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
      return next;
    });
  }, []);

  // Going to a page shows it in the tree: its parents unfold, once. Folding one of them afterwards stays folded
  // while the page is edited (every edit reloads the list) and after a visit to another screen.
  useEffect(() => {
    if (!current || !list || revealedPage === current) return;
    const by = new Map(list.map((n) => [n.id, n]));
    if (!by.has(current)) return;
    revealedPage = current;
    const up = buildCrumbs(by, by.get(current)?.parentId).map((p) => p.id);
    if (up.some((u) => !open.has(u))) for (const u of up) setOpen(u, true);
  }, [current, list]);

  /** Opening a page in a pane: a plain click replaces the pane's current tab, like a browser; "new" opens a tab
   *  next to it, "background" adds it without going there. A page already open in another pane goes there. */
  const pickIn = useCallback(
    (pane: string, pid: string, mode: "replace" | "new" | "background" = "replace") => {
      if (phone) return navigate(`/notes?id=${encodeURIComponent(pid)}`);
      if (mode !== "background") captureAllScrolls();
      setLayout((l) => {
        const owner = panes(l.root).find((p) => p.tabs.includes(pid));
        if (owner) return mode === "background" ? l : activate(l, owner.id, pid);
        const front = findPane(l.root, pane)?.active ?? null;
        const effectiveMode = mode === "replace" && (isChatTab(front) || isScreenTab(front)) ? "new" : mode;
        const next = openIn(l, pane, pid, effectiveMode);
        return mode === "background" ? next : focusLayout(next, pane);
      });
    },
    [phone, captureAllScrolls],
  );
  const pick = useCallback((pid: string, tab?: TabMode) => pickIn(layoutRef.current.focus, pid, tab ?? "replace"), [pickIn]);
  const focusPane = useCallback((pane: string) => setLayout((l) => focusLayout(l, pane)), []);
  const closeTabIn = useCallback((pane: string, tid: string) => {
    captureAllScrolls();
    tabScroll.clear(pane, tid);
    const curLayout = layoutRef.current;
    const curPane = findPane(curLayout.root, pane);
    if (!curPane) return;
    if (count(curLayout.root) === 1 && curPane.tabs.length <= 1) {
      const action = planCloseLastTab(tid, getWorkspaceHome());
      if (action.kind === "noop") return;
      if (action.kind === "leave-workbench") {
        requestScreenExit([tid], () => {
          applyLayout((l) => closeLayoutTab(l, pane, tid));
          if (activeRef.current) navigate(action.to, { top: true });
        });
        return;
      }
      setLayout((l) => openIn(l, pane, newStartTab(), "replace"));
      return;
    }
    setLayout((l) => closeLayoutTab(l, pane, tid));
  }, [captureAllScrolls]);

  /** Tabs showing something that's gone (a file moved to the trash, or anything in a folder that was) close. A pane left with none shows the start page. */
  const closeGone = useCallback((ids: string[]) => {
    captureAllScrolls();
    for (const id of ids) evictNote(id);
    const gone = (tid: string) => ids.some((id) => tid === id || tid.startsWith(`${id}/`));
    setLayout((l) => {
      let next = l;
      for (const p of panes(l.root))
        for (const tid of p.tabs) {
          if (!gone(tid)) continue;
          tabScroll.clear(p.id, tid);
          const cur = findPane(next.root, p.id);
          if (!cur?.tabs.includes(tid)) continue;
          next = count(next.root) === 1 && cur.tabs.length <= 1 ? openIn(next, p.id, newStartTab(), "replace") : closeLayoutTab(next, p.id, tid);
        }
      return next;
    });
  }, [captureAllScrolls]);

  /** A page in a new pane beside one (the focused pane unless said), moving it there if it's open elsewhere. */
  const sideLayout = (pid: string, side: Side, beside?: string): Layout | null => {
    const l = layoutRef.current;
    const target = beside ?? l.focus;
    const owner = panes(l.root).find((p) => p.tabs.includes(pid));
    if (owner) return moveTab(l, owner.id, pid, { pane: target, side });
    if (count(l.root) === 1 && panes(l.root)[0].tabs.length === 0) return openIn(l, l.focus, pid, "new");
    return openSplit(l, target, pid, side);
  };
  const openSide = async (pid: string, side: Side, beside?: string) => {
    if (!sideLayout(pid, side, beside)) {
      toast(count(layoutRef.current.root) >= MAX_PANES ? tr("notes.toast.maxPagesSplit") : tr("notes.toast.alreadyOpenAlone"));
      return;
    }
    captureAllScrolls();
    await flushAll();
    const next = sideLayout(pid, side, beside);
    if (next) {
      setLayout(() => next);
      if (!activeRef.current) {
        lastActive.current = pid;
        lastId.current = pid;
        navigate(`/notes?id=${encodeURIComponent(pid)}`, { top: true });
      }
    }
  };

  // A reply that opens a note (::open{note=...} or clicking a /notes?id=... link in Etudex or the right sidebar):
  // - background: true (auto ::open from full-screen Etudex) silently opens/prepares the tab in Notebook WITHOUT navigating away.
  // - background: false/undefined opens/focuses the note tab in Notebook AND navigates to /notes?id=... when Notebook isn't active.
  const openSideRef = useRef(openSide);
  openSideRef.current = openSide;
  const openNoteFromChatRef = useRef<(pid: string, opts?: { background?: boolean; side?: Side; split?: boolean }) => void>(() => {});
  openNoteFromChatRef.current = (pid, opts) => {
    const bg = !!opts?.background;
    if (!bg && activeRef.current) captureAllScrolls();
    const l = layoutRef.current;
    const ps = panes(l.root);
    const show = () => {
      if (!bg && !activeRef.current) {
        lastActive.current = pid;
        lastId.current = pid;
        navigate(`/notes?id=${encodeURIComponent(pid)}`, { top: true });
      }
    };
    const owner = ps.find((p) => p.tabs.includes(pid));
    if (owner) {
      setLayout((x) => focusLayout(activate(x, owner.id, pid), owner.id));
      return show();
    }
    if (!bg && opts?.split && opts.side && activeRef.current && sideLayout(pid, opts.side)) {
      void openSideRef.current(pid, opts.side);
      return;
    }
    setLayout((x) => {
      const existing = panes(x.root).find((p) => p.tabs.includes(pid));
      if (existing) return focusLayout(activate(x, existing.id, pid), existing.id);
      const focused = focusedPane(x);
      const mode = isStartTab(focused?.active) ? "replace" : "new";
      return focusLayout(openIn(x, x.focus, pid, mode), x.focus);
    });
    show();
  };
  useEffect(() => {
    if (phone) return;
    const h = (e: Event) => {
      const d = (e as CustomEvent<OpenNoteDetail>).detail;
      if (!d?.note || isChatTab(d.note)) return;
      d.handled = true;
      void reloadFor(d.note)
        .catch(() => {})
        .then(() =>
          openNoteFromChatRef.current(d.note, {
            background: d.background,
            side: d.side,
            split: d.mode !== "tab",
          }),
        );
    };
    window.addEventListener(OPEN_NOTE_EVENT, h);
    return () => window.removeEventListener(OPEN_NOTE_EVENT, h);
  }, [phone, reloadFor]);

  // Web links (desktop app): a link clicked in Etude opens as a web tab beside where it was clicked: in the pane next
  // to it, or in a new one on its right when it's alone; from the side panel, in the focused pane. A page's own
  // new-window links open as a tab next to it. The same address already open just comes to the front.
  const openWebRef = useRef<(url: string, from: string | null, opts?: { after?: string; background?: boolean }) => void>(() => {});
  openWebRef.current = (url, from, opts) => {
    if (!opts?.background) captureAllScrolls();
    const l = layoutRef.current;
    const ps = panes(l.root);
    const there = webTabs.find(url, ps.flatMap((p) => p.tabs));
    // Off the Workbench (a chat in the side panel on an App Room), the Workbench surfaces showing it.
    const show = (tab: string) => {
      if (!activeRef.current) {
        lastActive.current = tab;
        lastId.current = tab;
        navigate(`/notes?id=${encodeURIComponent(tab)}`, { top: true });
      }
    };
    if (there) {
      const owner = ps.find((p) => p.tabs.includes(there))!;
      setLayout((x) => focusLayout(activate(x, owner.id, there), owner.id));
      return show(there);
    }
    const id = webTabs.create(url);
    const src = from && findPane(l.root, from) ? from : null;
    const boxes = rects(l.root).panes;
    const me = boxes.find((r) => r.id === src);
    const others = boxes.filter((r) => r.id !== src);
    if (!src || opts?.after) pickIn(src ?? l.focus, id, opts?.background ? "background" : "new");
    else if (others.length && me) {
      // The pane on its right, else the nearest one.
      const d = (r: Rect) => Math.hypot(r.x + r.w / 2 - (me.x + me.w / 2), r.y + r.h / 2 - (me.y + me.h / 2)) - (r.x >= me.x + me.w - 0.01 ? 10 : 0);
      pickIn(others.reduce((a, b) => (d(b) < d(a) ? b : a)).id, id, "new");
    } else if (openSplit(l, src, id, "right")) void flushAll().then(() => setLayout((x) => openSplit(x, src, id, "right") ?? openIn(x, src, id, "new")));
    else pickIn(src, id, "new");
    if (!opts?.background) show(id);
  };
  const webSettings = useWebSettings();
  useEffect(() => {
    const bridge = webBridge();
    if (!bridge || phone) return;
    const on = linksInTabs();
    void bridge.takeLinks(on);
    // Where the last press was: the pane (or the side panel) a link clicked there came from.
    let from: { pane: string | null; panel: boolean; at: number } = { pane: null, panel: false, at: 0 };
    const press = (e: Event) => {
      const t = e.target as Element | null;
      from = { pane: t?.closest?.<HTMLElement>("[data-pane]")?.dataset.pane ?? null, panel: !!t?.closest?.("[data-agent-panel]"), at: Date.now() };
    };
    // Off the Notebook, only a chat's link brings it up (a card's link while studying goes to the browser).
    const here = (panel: boolean) => activeRef.current || panel;
    // A plain click on a web link in Etude (a chat's citation, a link in a page). Shift opens it in the browser.
    const click = (e: MouseEvent) => {
      if (!on || e.defaultPrevented || e.button !== 0 || e.altKey) return;
      const a = (e.target as Element | null)?.closest?.<HTMLAnchorElement>("a[href]");
      if (!a || a.hasAttribute("download") || a.closest("[contenteditable=true]")) return;
      const href = a.href;
      if (!/^https?:\/\//i.test(href) || new URL(href).origin === location.origin) return;
      e.preventDefault();
      if (e.shiftKey || !here(!!a.closest("[data-agent-panel]"))) return void bridge.outside(href);
      openWebRef.current(href, a.closest<HTMLElement>("[data-pane]")?.dataset.pane ?? null);
    };
    document.addEventListener("pointerdown", press, true);
    window.addEventListener("click", click);
    const offOpen = bridge.onOpen(({ url, guest, background }) => {
      if (guest != null) {
        const tab = webTabOfGuest(guest);
        const pane = tab ? panes(layoutRef.current.root).find((p) => p.tabs.includes(tab))?.id ?? null : null;
        return openWebRef.current(url, pane, { after: tab, background });
      }
      const recent = Date.now() - from.at < 4000;
      if (!here(recent && from.panel)) return void bridge.outside(url);
      openWebRef.current(url, recent ? from.pane : null);
    });
    // App shortcuts pressed in a page: Ctrl+L is its address bar; the rest go to the app as if pressed here.
    const offKey = bridge.onKey((k) => {
      const tab = webTabOfGuest(k.guest);
      if (tab && k.key.toLowerCase() === "l" && (k.ctrl || k.meta) && !k.alt) return focusAddress(tab);
      const el = (tab && document.querySelector(`webview[data-web-tab="${CSS.escape(tab)}"]`)) || document.body;
      el.dispatchEvent(new KeyboardEvent("keydown", { key: k.key, code: k.code, ctrlKey: k.ctrl, metaKey: k.meta, altKey: k.alt, shiftKey: k.shift, bubbles: true, cancelable: true }));
    });
    return () => {
      void bridge.takeLinks(false);
      document.removeEventListener("pointerdown", press, true);
      window.removeEventListener("click", click);
      offOpen();
      offKey();
    };
  }, [phone, webSettings]);

  // `etude view` (the CLI, an agent over MCP): what the Notebook shows, and changing it the way a person can.
  const viewTab = (t: string, p?: PaneNode) => {
    const base = isWebTab(t)
      ? { id: t, kind: "web", title: webTitle(webTabs.get(t)), url: webTabs.get(t)?.url ?? "" }
      : isStartTab(t)
        ? { id: t, kind: "new", title: "New tab" }
        : byIdRef.current.get(t)
          ? { id: t, kind: byIdRef.current.get(t)!.kind, title: tabDisplay(byIdRef.current.get(t)!) }
          : null;
    if (!base || !p) return base;
    const g = groupOf(p, t);
    return { ...base, ...(isPinned(p, t) ? { pinned: true } : {}), ...(p.icons?.[t] ? { icon: p.icons[t] } : {}), ...(g ? { group: g.id } : {}) };
  };
  useEffect(() => {
    if (!list) return;
    const ps = phone ? [] : panes(layout.root);
    const boxes = new Map(rects(layout.root).panes.map((r) => [r.id, r]));
    const r2 = (v: number) => Math.round(v * 1000) / 1000;
    reportView(
      "/notes",
      ps.map((p, i) => {
        const b = boxes.get(p.id);
        return {
          n: i + 1,
          focused: layout.focus === p.id,
          front: p.active ? viewTab(p.active, p) : null,
          tabs: p.tabs.map((t) => viewTab(t, p)).filter(Boolean),
          groups: (p.groups ?? []).map((g) => ({ id: g.id, name: g.name, color: g.color, collapsed: !!g.collapsed, tabs: g.tabs })),
          ...(b ? { box: { x: r2(b.x), y: r2(b.y), w: r2(b.w), h: r2(b.h) } } : {}),
          ...(p.zoom ? { zoom: p.zoom } : {}),
        };
      }),
    );
  }, [layout, list, phone]); // eslint-disable-line react-hooks/exhaustive-deps
  // What a command does; set further down, once everything it calls exists.
  const viewRun = useRef<(c: ViewCommand) => Promise<void> | void>(() => {});
  useEffect(() => {
    setViewHandler((c) => viewRun.current(c));
    return () => setViewHandler(null);
  }, []);

  // Dragging a tab: to reorder it, to another pane's tabs or middle, or to a pane's edge to split it.
  const [tabDrag, setTabDrag] = useState<TabDragView | null>(null);
  const lastDropZoneRef = useRef<TabDragView["zone"]>(null);
  const lastDropLineRef = useRef<TabDragView["line"]>(null);
  if (!tabDrag) {
    lastDropZoneRef.current = null;
    lastDropLineRef.current = null;
  } else {
    if (tabDrag.zone) lastDropZoneRef.current = tabDrag.zone;
    if (tabDrag.line) lastDropLineRef.current = tabDrag.line;
  }
  const dragEnded = useRef(0);
  const tabDragCleanupRef = useRef<(() => void) | null>(null);
  const splitResizeCleanupRef = useRef<(() => void) | null>(null);
  useEffect(
    () => () => {
      tabDragCleanupRef.current?.();
      splitResizeCleanupRef.current?.();
    },
    [],
  );
  /** Follows the pointer with a tab (one of a pane's, or a chat's from the side panel) until it's dropped. */
  const runTabDrag = (pane: string | null, note: string, label: string, e: { clientX: number; clientY: number }, apply: (drop: TabDrop | PanelDrop) => void) => {
    tabDragCleanupRef.current?.();
    const sx = e.clientX;
    const sy = e.clientY;
    let on = false;
    let moveRaf = 0;
    let pendingPt: { x: number; y: number } | null = null;
    let hit: Pick<TabDragView, "drop" | "zone" | "line" | "tint" | "into"> = { drop: null, zone: null, line: null };
    const flushMove = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      const pt = pendingPt;
      pendingPt = null;
      if (!pt) return;
      hit = hitTabDrop(layoutRef.current, pane, note, pt.x, pt.y);
      setTabDrag({ pane: pane ?? "", note, label, x: pt.x, y: pt.y, tint: undefined, into: undefined, ...hit });
    };
    const detach = () => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
      }
      pendingPt = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      document.body.classList.remove("note-tab-dragging");
      if (tabDragCleanupRef.current === detach) tabDragCleanupRef.current = null;
    };
    const move = (ev: PointerEvent) => {
      if (!on) {
        if (Math.hypot(ev.clientX - sx, ev.clientY - sy) < 5) return;
        on = true;
        document.body.classList.add("note-tab-dragging");
      }
      pendingPt = { x: ev.clientX, y: ev.clientY };
      if (!moveRaf) moveRaf = requestAnimationFrame(flushMove);
    };
    const end = (ok: boolean) => {
      if (ok && on && pendingPt) {
        const pt = pendingPt;
        pendingPt = null;
        hit = hitTabDrop(layoutRef.current, pane, note, pt.x, pt.y);
      }
      detach();
      setTabDrag(null);
      if (!on) return;
      dragEnded.current = performance.now();
      const drop = hit.drop;
      if (ok && drop) apply(drop);
    };
    const up = () => end(true);
    const cancel = () => end(false);
    const key = (ev: KeyboardEvent) => {
      if (ev.key !== "Escape") return;
      ev.preventDefault();
      ev.stopPropagation();
      end(false);
    };
    tabDragCleanupRef.current = detach;
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  };
  const startTabDrag = (pane: string, note: string, e: React.PointerEvent<HTMLElement>) => {
    if (phone || e.button !== 0) return;
    const n = listRef.current?.find((x) => x.id === note);
    const label = n ? tabDisplay(n) : tr("notes.kind.page");
    runTabDrag(pane, note, label, e, (drop) => {
      if (drop === "panel") return;
      captureAllScrolls();
      void flushAll().then(() => setLayout((l) => moveTab(l, pane, note, drop) ?? l));
    });
  };
  /** A group dragged by its label: along the strip, or onto another pane's tabs or page. */
  const startGroupDrag = (pane: string, g: TabGroup, e: React.PointerEvent<HTMLElement>) => {
    if (phone || e.button !== 0) return;
    runTabDrag(pane, GROUP_DRAG + g.id, groupLabel(g), e, (drop) => {
      if (drop === "panel" || "side" in drop) return;
      captureAllScrolls();
      void flushAll().then(() => setLayout((l) => moveGroup(l, pane, g.id, drop) ?? l));
    });
  };

  // Dragging the line between two panes resizes them; double-click puts it back in the middle.
  const area = useRef<HTMLDivElement>(null);
  const startResize = (bar: { path: string; dir: "row" | "col"; x: number; y: number; w: number; h: number }, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || !area.current) return;
    e.preventDefault();
    splitResizeCleanupRef.current?.();
    const endMotion = beginShellMotion();
    splitResizingRef.current = true;
    const C = area.current.getBoundingClientRect();
    const el = e.currentTarget;
    try {
      el.setPointerCapture(e.pointerId);
    } catch {}
    el.dataset.on = "";
    document.body.classList.add("note-split-resizing", bar.dir === "row" ? "is-row" : "is-col");
    const size = bar.dir === "row" ? bar.w * C.width : bar.h * C.height;
    const min = Math.min(0.45, 220 / Math.max(size, 1));
    let resizeRaf = 0;
    let pendingRatio: number | null = null;
    const commitRatio = () => {
      resizeRaf = 0;
      const next = pendingRatio;
      pendingRatio = null;
      if (next !== null) setLayout((l) => ({ ...l, root: setRatio(l.root, bar.path, next) }));
    };
    const move = (ev: PointerEvent) => {
      const f = bar.dir === "row" ? ((ev.clientX - C.left) / C.width - bar.x) / bar.w : ((ev.clientY - C.top) / C.height - bar.y) / bar.h;
      pendingRatio = Math.max(min, Math.min(1 - min, f));
      if (!resizeRaf) resizeRaf = requestAnimationFrame(commitRatio);
    };
    const up = () => {
      if (resizeRaf) {
        cancelAnimationFrame(resizeRaf);
        resizeRaf = 0;
      }
      splitResizingRef.current = false;
      if (pendingRatio !== null) {
        const next = pendingRatio;
        pendingRatio = null;
        setLayout((l) => {
          const updated = { ...l, root: setRatio(l.root, bar.path, next) };
          windowStore.set(LAYOUT_KEY, JSON.stringify(updated));
          return updated;
        });
      } else {
        windowStore.set(LAYOUT_KEY, JSON.stringify(layoutRef.current));
      }
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
      delete el.dataset.on;
      document.body.classList.remove("note-split-resizing", "is-row", "is-col");
      endMotion();
      if (splitResizeCleanupRef.current === up) splitResizeCleanupRef.current = null;
    };
    splitResizeCleanupRef.current = up;
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
  };

  const [tutorialAsk, setTutorialAsk] = useState(false);
  const addTutorial = useCallback(async () => {
    const t = toast.loading(tr("notes.tutorial.adding"));
    try {
      const r = await api.notesTutorial();
      if (!phone) setNotesPagesOpen(true);
      await reload();
      if (r.root) setOpen(r.root, true);
      if (r.start) navigate(`/notes?id=${encodeURIComponent(r.start)}`);
      if (r.added) toast.success(tr("notes.tutorial.added"), { id: t, description: tr("notes.tutorial.addedDesc") });
      else toast.dismiss(t);
    } catch (e) {
      toast.error(tr("notes.tutorial.addError", { error: (e as Error).message }), { id: t });
    }
  }, [reload, setOpen, phone]);
  const add = useCallback(
    async (parentId: string | null, kind: "page" | "canvas" | "file" | "web" | "kanban" | "database" = "page", title = "", unique = false) => {
      try {
        if (kind === "database") return setNewDatabaseIn(parentId);
        const n = await api.createNote({ title, parentId, kind, ...(unique ? { unique: true } : {}) });
        if (parentId) setOpen(parentId, true);
        await reload();
        primed.set(n.id, n);
        navigate(`/notes?id=${encodeURIComponent(n.id)}`);
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    [reload, setOpen, primed],
  );

  // A folder holds pages and has no page of its own. It appears in the tree with its name ready to type.
  const addFolder = useCallback(
    async (parentId: string | null) => {
      try {
        if (!phone) setNotesPagesOpen(true);
        const n = await api.createNote({ title: tr("notes.untitled.folder"), parentId, kind: "folder" });
        if (parentId) setOpen(parentId, true);
        await reload();
        setRenaming(n.id);
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    [reload, setOpen, phone],
  );
  // A file on this computer that was renamed or moved has a new id (its id is where it is): its tab, its pin in the
  // strip and the folders unfolded inside it follow.
  const diskMoved = useCallback((from: string, to: string) => {
    if (from === to) return;
    captureAllScrolls();
    evictNote(from);
    tabScroll.rename(from, to);
    const map = (x: string) => (x === from ? to : x.startsWith(from + "/") ? to + x.slice(from.length) : x);
    setLayout((l) => renameTab(l, from, to));
    setOpenSet((o) => {
      if (![...o].some((x) => map(x) !== x)) return o;
      const next = new Set([...o].map(map));
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
      return next;
    });
  }, []);
  const rename = useMemo<RenameProps>(
    () => ({
      id: renaming,
      done: (rid, t) => {
        setRenaming(null);
        if (t === null) return;
        const title = t.trim();
        const old = listRef.current?.find((x) => x.id === rid);
        if (!old || title === old.title) return;
        // On disk the rename happens first (what's typed in the file is written before it).
        if (isFsId(rid)) {
          void flushAll()
            .then(() => api.updateNote(rid, { title }))
            .then((n) => {
              primed.set(n.id, n);
              const swap = (rows: NoteSummary[]) => (rows.some((x) => x.id === rid) ? rows.map((x) => (x.id === rid ? n : x)) : rows);
              setDisk((d) => ({ roots: swap(d.roots), dirs: Object.fromEntries(Object.entries(d.dirs).map(([k, v]) => [k, swap(v)])) }));
              setMarked(swap);
              diskMoved(rid, n.id);
              return reload();
            })
            .catch((e) => (toast.error((e as Error).message), void reload().catch(() => {})));
          return;
        }
        patchRow(rid, { title });
        patchCache(rid, { title });
        void api.updateNote(rid, { title }).then(
          (n) => patchCache(rid, { title: n.title, updated: n.updated }),
          (e) => toast.error((e as Error).message),
        );
      },
    }),
    [renaming, patchRow, patchCache, flushAll, diskMoved, reload],
  );
  const setKind = useCallback(
    async (n: NoteSummary, kind: "page" | "folder") => {
      try {
        await flushAll();
        await api.updateNote(n.id, { kind });
        await reload();
        bumpNote(n.id);
        if (kind === "page") navigate(`/notes?id=${encodeURIComponent(n.id)}`);
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    [flushAll, reload],
  );

  // Ctrl/⌘+T: a New tab in the pane you're in; Ctrl/⌘+W closes its tab in front; Ctrl/⌘+1…9 picks a tab (9 = last).
  const tabKeysRef = useRef<(k: TabShortcut) => void>(() => {});
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const k = tabShortcut(e);
      if (!k || !activeRef.current || inAskPanel()) return;
      e.preventDefault();
      tabKeysRef.current(k);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  // Ctrl/⌘+Alt+N / C / F: a new page, canvas or file at the top level (never AltGr, which types characters).
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      const k = startShortcut(e);
      if (!k || e.defaultPrevented || !activeRef.current) return;
      e.preventDefault();
      if (k === "file") setNewFileIn(null);
      else void add(null, k);
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [add]);

  const archive = async (n: NoteSummary) => {
    await flushAll();
    // A file on this computer goes to its folder's trash, once you've said yes.
    if (n.local) return void setTrashAsk({ items: [n], open: true });
    const r = await api.setNoteArchived(n.id, true);
    await reload();
    if (phone && id && r.ids.includes(id)) navigate("/notes", { replace: true });
    const inside = r.ids.length - 1;
    toast(
      inside > 0
        ? tr("notes.toast.archivedWithChildren", { title: display(n), count: inside, n: fmtNumber(inside) })
        : tr("notes.toast.archivedOne", { title: display(n) }),
      {
        action: { label: tr("notes.common.undo"), onClick: async () => void (await api.setNoteArchived(n.id, false), await reload()) },
      },
    );
  };

  const move = async (n: NoteSummary, parentId: string | null) => {
    try {
      await api.moveNote(n.id, parentId);
      if (parentId) setOpen(parentId, true);
      await reload();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const reorder = async (n: NoteSummary, delta: number) => {
    const sibs = tree.get(n.parentId) ?? [];
    const at = sibs.findIndex((s) => s.id === n.id);
    const to = at + delta;
    if (to < 0 || to >= sibs.length) return;
    await api.moveNote(n.id, n.parentId, to);
    await reload();
  };

  // ---- several pages at once (Shift+click)
  const [picked, setPicked] = useState<Set<string>>(() => new Set());
  const anchor = useRef<string | null>(null);
  const sel = useMemo<SelectProps>(
    () => ({
      ids: picked,
      clear: () => {
        anchor.current = null;
        setPicked(new Set());
      },
      shift: (id) => {
        // The pages in the order they show in the tree right now (works across virtualized rows too).
        const rows = flatRowsRef.current.map((r) => r.note.id);
        const from = anchor.current && rows.includes(anchor.current) ? anchor.current : current && rows.includes(current) ? current : id;
        anchor.current = from;
        const a = rows.indexOf(from), b = rows.indexOf(id);
        setPicked(new Set(a < 0 || b < 0 ? [id] : rows.slice(Math.min(a, b), Math.max(a, b) + 1)));
      },
    }),
    [picked, current],
  );
  // Esc lets go of them; so does the list changing under them.
  useEffect(() => {
    if (!picked.size) return;
    // An open menu takes its own Esc; only a second Esc lets go of the pages.
    const h = (e: KeyboardEvent) => e.key === "Escape" && !document.querySelector("[role=menu]") && sel.clear();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [picked, sel]);
  useEffect(() => {
    if (!list || !picked.size) return;
    const ids = new Set(list.map((n) => n.id));
    if ([...picked].some((x) => !ids.has(x))) setPicked(new Set([...picked].filter((x) => ids.has(x))));
  }, [list]);
  /** The picked pages without the ones inside another picked page (those go along with their parent), in tree order. */
  const outermost = useCallback((): string[] => {
    const by = new Map((listRef.current ?? []).map((n) => [n.id, n]));
    const inPicked = (id: string) => buildCrumbs(by, by.get(id)?.parentId).some((p) => picked.has(p.id));
    return (listRef.current ?? []).filter((n) => picked.has(n.id) && !inPicked(n.id)).map((n) => n.id);
  }, [picked]);
  const pickedRef = useRef(outermost);
  pickedRef.current = outermost;

  /** Puts several pages in place, one after another. They first go to the end of the top level so the order
   * they land in can't be shuffled by each other, then each goes to its spot (lowest place first). */
  // Files moved on disk in this session, old id → where they are now, so Undo (which names them as they were) finds them.
  const diskAlias = useRef(new Map<string, string>()).current;
  const place = useCallback(
    async (items: Placement[]) => {
      // Files on this computer move on disk, into another folder there, and take the place they were dropped at
      // (the folder remembers the order; a disk has none).
      if (items.some((it) => isFsId(it.id) || isFsId(it.parentId))) {
        // Between the collection and a folder on this computer, either way: notes become files, files become notes.
        // Nothing is deleted: the notes wait in the Archive, the files in their folder's trash.
        if (!items.every((it) => isFsId(it.id) && isFsId(it.parentId))) {
          const toDisk = items.every((it) => !isFsId(it.id) && isFsId(it.parentId));
          const toNotes = items.every((it) => isFsId(it.id) && !isFsId(it.parentId));
          if (!toDisk && !toNotes) throw new Error(tr("notes.toast.moveMixedError"));
          await flushAll();
          try {
            if (toDisk) {
              const r = await api.takeNotes(items.map((it) => it.id), items[0].parentId!);
              for (const m of r.moved) if (m.file) diskMoved(m.id, m.file);
              const fileCount = r.moved.filter((m) => m.file).length;
              const key =
                items.length === 1
                  ? fileCount === 1
                    ? "notes.toast.movedOneToDiskOneFile"
                    : "notes.toast.movedOneToDiskFiles"
                  : fileCount === 1
                    ? "notes.toast.movedManyToDiskOneFile"
                    : "notes.toast.movedManyToDiskFiles";
              return { told: tr(key, { count: items.length, n: fmtNumber(items.length) }) };
            }
            const r = await api.bringFiles(items.map((it) => it.id), items[0].parentId, items[0].index);
            for (const m of r.moved) if (m.kind !== "folder") diskMoved(m.file, m.id);
            return { told: tr("notes.toast.movedToNotebook", { count: items.length, n: fmtNumber(items.length) }) };
          } finally {
            await reload();
          }
        }
        await flushAll();
        try {
          const asked = items.map((it) => ({ id: diskAlias.get(it.id) ?? it.id, parentId: it.parentId!, index: it.index }));
          const todo = asked.filter((a) => fsParent(a.id) !== a.parentId || a.index !== undefined);
          const done = todo.length ? await api.placeFiles(todo) : [];
          for (const d of done) {
            if (d.id === d.from) continue;
            const asId = items[asked.findIndex((a) => a.id === d.from)].id;
            diskMoved(d.from, d.id);
            if (d.id === asId) diskAlias.delete(asId);
            else diskAlias.set(asId, d.id);
            diskAlias.set(d.from, d.id);
          }
        } finally {
          await reload();
        }
        return;
      }
      if (items.length === 1) return void (await api.moveNote(items[0].id, items[0].parentId, items[0].index), await reload());
      try {
        for (const it of items) await api.moveNote(it.id, null);
        const order = [...items].sort((a, b) => (a.index ?? Infinity) - (b.index ?? Infinity));
        for (const it of order) await api.moveNote(it.id, it.parentId, it.index);
      } finally {
        await reload();
      }
    },
    [reload, flushAll, diskMoved, diskAlias],
  );
  // Files on this computer leaving for their folder's trash: asked first. Then their tabs close (a pane left with
  // none shows the start page), and Undo puts them back.
  // (What was asked stays while the dialog fades out, so its words don't change under it.)
  const [trashAsk, setTrashAsk] = useState<{ items: NoteSummary[]; open: boolean } | null>(null);
  const trashNow = async (items: NoteSummary[]) => {
    await flushAll();
    const where = new Map<string, string>();
    try {
      for (const n of items) {
        const r = await api.setNoteArchived(n.id, true);
        if (r.trashed) where.set(n.id, r.trashed);
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
    const gone = items.filter((n) => where.has(n.id));
    sel.clear();
    closeGone(gone.map((n) => n.id));
    await reload();
    if (!gone.length) return;
    if (phone && id && gone.some((n) => id === n.id || id.startsWith(`${n.id}/`))) navigate("/notes", { replace: true });
    toast(
      gone.length === 1
        ? tr("notes.toast.trashedOne", { name: gone[0].local?.name ?? display(gone[0]) })
        : tr("notes.toast.trashedMany", { count: gone.length, n: fmtNumber(gone.length) }),
      {
        description: gone.length === 1 ? where.get(gone[0].id) : undefined,
        action: { label: tr("notes.common.undo"), onClick: () => void Promise.all(gone.map((n) => api.restoreFromTrash(n.id, where.get(n.id)!))).then(reload, (e) => (toast.error((e as Error).message), void reload())) },
      },
    );
  };
  // Deleting for good (Archive keeps things): asked first, with how many pages inside go too. No Undo.
  const [deleteAsk, setDeleteAsk] = useState<{ items: NoteSummary[]; inside: number; open: boolean } | null>(null);
  const askDelete = (ids: string[]) => {
    const items = (list ?? []).filter((n) => ids.includes(n.id));
    if (!items.length) return;
    let inside = 0;
    const count = (pid: string) => (tree.get(pid) ?? []).forEach((k) => (inside++, count(k.id)));
    items.forEach((n) => count(n.id));
    setDeleteAsk({ items, inside, open: true });
  };
  const deleteNow = async (items: NoteSummary[]) => {
    await flushAll();
    const gone: string[] = [];
    try {
      for (const n of items) gone.push(...(await api.deleteNote(n.id)).ids);
    } catch (e) {
      toast.error((e as Error).message);
    }
    sel.clear();
    closeGone(gone);
    await reload();
    if (!gone.length) return;
    if (phone && id && gone.includes(id)) navigate("/notes", { replace: true });
    const done = items.filter((n) => gone.includes(n.id));
    const extra = gone.length - done.length;
    toast(
      done.length === 1
        ? extra > 0
          ? tr("notes.toast.deletedOneWithChildren", { title: display(done[0]), count: extra, n: fmtNumber(extra) })
          : tr("notes.toast.deletedOne", { title: display(done[0]) })
        : extra > 0
          ? tr("notes.toast.deletedManyWithChildren", { count: done.length, n: fmtNumber(done.length), inside: fmtNumber(extra) })
          : tr("notes.toast.deletedMany", { count: done.length, n: fmtNumber(done.length) }),
    );
  };
  const archiveMany = async (ids: string[]) => {
    const disk = (list ?? []).filter((n) => ids.includes(n.id) && n.local);
    if (disk.length && disk.length === ids.length) return void setTrashAsk({ items: disk, open: true });
    await flushAll();
    const gone = new Set<string>();
    // Where each file on this computer went in its folder's trash, for Undo.
    const trashed = new Map<string, string>();
    try {
      for (const id of ids) {
        const r = await api.setNoteArchived(id, true);
        r.ids.forEach((x) => gone.add(x));
        if (r.trashed) trashed.set(id, r.trashed);
      }
    } catch (e) {
      toast.error((e as Error).message);
    }
    sel.clear();
    await reload();
    if (phone && id && gone.has(id)) navigate("/notes", { replace: true });
    const extra = gone.size - ids.length;
    toast(
      trashed.size
        ? tr("notes.toast.trashedMany", { count: ids.length, n: fmtNumber(ids.length) })
        : extra > 0
          ? tr("notes.toast.archivedManyWithChildren", { count: ids.length, n: fmtNumber(ids.length), inside: fmtNumber(extra) })
          : tr("notes.toast.archivedMany", { count: ids.length, n: fmtNumber(ids.length) }),
      {
        action: { label: tr("notes.common.undo"), onClick: async () => void (await Promise.all(ids.map((id) => (trashed.has(id) ? api.restoreFromTrash(id, trashed.get(id)!) : isFsId(id) ? null : api.setNoteArchived(id, false)))).catch((e) => toast.error((e as Error).message)), await reload()) },
      },
    );
  };
  const toTopMany = async (ids: string[]) => {
    const by = new Map((list ?? []).map((n) => [n.id, n]));
    const before: Placement[] = ids.map((id) => {
      const p = by.get(id)?.parentId ?? null;
      return { id, parentId: p, index: (tree.get(p) ?? []).findIndex((s) => s.id === id) };
    });
    try {
      await place(ids.map((id) => ({ id, parentId: null })));
      toast(tr("notes.toast.movedToTopLevel", { count: ids.length, n: fmtNumber(ids.length) }), { action: { label: tr("notes.common.undo"), onClick: () => void place(before) } });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const iconMany = async (ids: string[], show: boolean) => {
    for (const id of ids) {
      const n = list?.find((x) => x.id === id);
      if (n) await setListIcon(n, show);
    }
  };
  const bulkItems = (): MenuEntry[] => {
    const ids = outermost();
    const ro = (list ?? []).some((n) => picked.has(n.id) && n.share?.readonly);
    const all = [...picked];
    const pages = (list ?? []).filter((n) => picked.has(n.id) && !isFolder(n));
    const anyShown = (list ?? []).some((n) => picked.has(n.id) && n.look?.showIcon);
    // Files on this computer: open them, or move them to the trash.
    if ((list ?? []).some((n) => picked.has(n.id) && n.local))
      return [
        { label: tr("notes.menu.openManyInTabs", { count: pages.length, n: fmtNumber(pages.length) }), disabled: !pages.length, onSelect: () => (pages.forEach((p, i) => pick(p.id, i === 0 ? "new" : "background")), sel.clear()) },
        "sep",
        { label: tr("notes.menu.moveManyToTrash", { count: ids.length, n: fmtNumber(ids.length) }), danger: true, disabled: (list ?? []).some((n) => picked.has(n.id) && (!n.local || n.local.root)), onSelect: () => void archiveMany(ids) },
      ];
    return [
      { label: tr("notes.menu.openManyInTabs", { count: pages.length, n: fmtNumber(pages.length) }), disabled: !pages.length, onSelect: () => (pages.forEach((p, i) => pick(p.id, i === 0 ? "new" : "background")), sel.clear()) },
      ...(ro ? [] : [anyShown ? { label: tr("notes.menu.hideIcons"), onSelect: () => void iconMany(all, false) } : { label: tr("notes.menu.showIcons"), onSelect: () => void iconMany(all, true) }]),
      all.every((x) => list?.find((n) => n.id === x)?.pinned)
        ? { label: tr("notes.menu.unpinMany", { count: all.length, n: fmtNumber(all.length) }), onSelect: () => void setPinned(all, false).then(sel.clear) }
        : { label: tr("notes.menu.pinManyToStart", { count: all.length, n: fmtNumber(all.length) }), onSelect: () => void setPinned(all.filter((x) => !list?.find((n) => n.id === x)?.pinned), true).then(sel.clear) },
      ...(ro
        ? []
        : ([
            "sep",
            { label: tr("notes.menu.moveToTopLevel"), disabled: ids.every((id) => !list?.find((x) => x.id === id)?.parentId), onSelect: () => void toTopMany(ids).then(sel.clear) },
            "sep",
            { label: tr("notes.menu.archiveMany", { count: ids.length, n: fmtNumber(ids.length) }), danger: true, onSelect: () => void archiveMany(ids) },
            { label: tr("notes.menu.deleteMany", { count: ids.length, n: fmtNumber(ids.length) }), danger: true, onSelect: () => askDelete(ids) },
          ] as MenuEntry[])),
    ];
  };

  // Whether a page's icon shows in the list (off unless asked for). It lives in the page's look.
  const setListIcon = async (n: NoteSummary, show: boolean) => {
    const look: NoteLook = { ...(n.look ?? {}) };
    if (show) look.showIcon = true;
    else delete look.showIcon;
    patchRow(n.id, { look });
    patchCache(n.id, { look });
    try {
      const saved = await api.updateNote(n.id, { look });
      patchCache(n.id, { look: saved.look, updated: saved.updated });
    } catch (e) {
      patchRow(n.id, { look: n.look });
      patchCache(n.id, { look: n.look });
      toast.error((e as Error).message);
    }
  };

  // Pinned pages show at the top of the start page (a New tab).
  const setPinned = async (ids: string[], on: boolean) => {
    const stamp = new Date().toISOString();
    for (const pid of ids) patchRow(pid, { pinned: on ? (listRef.current?.find((x) => x.id === pid)?.pinned ?? stamp) : null });
    try {
      for (const pid of ids) {
        const r = await api.pinNote(pid, on);
        patchRow(r.id, { pinned: r.pinned });
      }
      if (ids.some(isFsId)) await reloadMarked().catch(() => {});
    } catch (e) {
      toast.error((e as Error).message);
      await reload();
    }
  };

  const closeFolder = async (n: NoteSummary) => {
    try {
      await flushAll();
      await api.closeFolder(n.local!.folder);
      await reload();
      toast(tr("notes.toast.closedFolder", { name: display(n) }), { description: tr("notes.toast.closedFolderDesc") });
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  // The menu of a file or folder on this computer.
  const diskMenu = (n: NoteSummary): MenuEntry[] => {
    const local = n.local!;
    const path = diskPath(n, list ?? []);
    const dir = local.type === "dir";
    const make: MenuEntry[] = [
      { label: tr("notes.menu.newPage"), onSelect: () => void add(n.id) },
      { label: tr("notes.menu.newCanvas"), onSelect: () => void add(n.id, "canvas") },
      { label: tr("notes.menu.newDatabase"), onSelect: () => void add(n.id, "database") },
      { label: tr("notes.menu.newKanban"), onSelect: () => void add(n.id, "kanban") },
      { label: tr("notes.menu.newWebFile"), onSelect: () => void add(n.id, "web") },
      { label: tr("notes.menu.newMarkdownFile"), onSelect: () => void add(n.id, "file", "Untitled.md", true) },
      { label: tr("notes.menu.newFileEllipsis"), onSelect: () => setNewFileIn(n.id) },
      { label: tr("notes.menu.newFolder"), onSelect: () => void addFolder(n.id) },
    ];
    const copy: MenuEntry = { label: tr("notes.local.copyPath"), disabled: !path, onSelect: () => copyPath(path) };
    // A folder Sync carries says so and can stop; one inside a carried folder travels with it; any other can start.
    const sync: MenuEntry[] = !dir || local.root?.missing || local.synced === "inside" ? [] : [local.synced === "root" ? { label: tr("notes.menu.stopSyncing"), onSelect: () => setSyncAsk({ kind: "off", id: n.id, name: display(n) }) } : { label: tr("notes.menu.syncToDevices"), onSelect: () => setSyncAsk({ kind: "on", id: n.id, name: display(n) }) }];
    // A folder whose files were put in an order by hand can go back to the order of their names.
    const byName: MenuEntry[] = dir && local.arranged ? [{ label: tr("notes.menu.sortByName"), onSelect: () => void api.sortFolder(n.id).then(reload, (e) => toast.error((e as Error).message)) }] : [];
    if (local.root) {
      const hidden = !!local.root.hidden;
      return [
        ...(local.root.missing ? [] : [...make, "sep" as const]),
        { label: tr("notes.menu.renameInNotebook"), onSelect: () => setRenaming(n.id) },
        { label: hidden ? tr("notes.menu.hideDotfiles") : tr("notes.menu.showDotfiles"), onSelect: () => void api.editFolder(local.folder, { hidden: !hidden }).then(reload, (e) => toast.error((e as Error).message)) },
        copy,
        ...byName,
        ...sync,
        "sep",
        { label: tr("notes.menu.closeFolder"), onSelect: () => void closeFolder(n) },
      ];
    }
    const splitAllowed = !phone && canOpenSplit(layoutRef.current, n.id);
    const split: MenuEntry[] = phone
      ? []
      : [
          { label: tr("notes.menu.openRight"), disabled: !splitAllowed, onSelect: () => void openSide(n.id, "right") },
          { label: tr("notes.menu.openBelow"), disabled: !splitAllowed, onSelect: () => void openSide(n.id, "bottom") },
        ];
    return [
      ...(dir ? make : [{ label: tr("notes.common.open"), onSelect: () => pick(n.id) }, { label: tr("notes.menu.openInNewTab"), onSelect: () => pick(n.id, "new") }, ...split]),
      "sep",
      { label: tr("notes.menu.rename"), onSelect: () => setRenaming(n.id) },
      ...(dir ? [] : [n.pinned ? { label: tr("notes.menu.unpin"), onSelect: () => void setPinned([n.id], false) } : { label: tr("notes.menu.pinToStart"), onSelect: () => void setPinned([n.id], true) }]),
      copy,
      ...byName,
      ...sync,
      "sep",
      { label: tr("notes.menu.moveToTrash"), danger: true, onSelect: () => void archive(n) },
    ];
  };
  // The same menu on ⋯ and on right-click.
  const menuItems = (n: NoteSummary): MenuEntry[] => {
    if (picked.size > 1 && picked.has(n.id)) return bulkItems();
    if (n.local) return diskMenu(n);
    // Shared with you as view only: open it, see who has it, pin it here; nothing that would change it.
    const shareItem: MenuEntry[] = share.available ? [{ label: tr("notes.menu.share"), onSelect: () => setSharing(n.id) }] : [];
    if (n.share?.readonly)
      return [
        ...(isFolder(n) ? [] : [{ label: tr("notes.common.open"), onSelect: () => pick(n.id) }, { label: tr("notes.menu.openInNewTab"), onSelect: () => pick(n.id, "new") }]),
        ...shareItem,
        "sep",
        n.pinned ? { label: tr("notes.menu.unpin"), onSelect: () => void setPinned([n.id], false) } : { label: tr("notes.menu.pinToStart"), onSelect: () => void setPinned([n.id], true) },
      ];
    const parent = n.parentId ? byId.get(n.parentId) : undefined;
    const sibInfo = siblingIndex.get(n.id);
    const at = sibInfo?.index ?? -1;
    const sibCount = sibInfo?.count ?? 0;
    const prev = sibInfo?.prev;
    const splitAllowed = !phone && canOpenSplit(layoutRef.current, n.id);
    const split: MenuEntry[] = phone
      ? []
      : [
          { label: tr("notes.menu.openRight"), disabled: !splitAllowed, onSelect: () => void openSide(n.id, "right") },
          { label: tr("notes.menu.openBelow"), disabled: !splitAllowed, onSelect: () => void openSide(n.id, "bottom") },
        ];
    return [
      ...(isFolder(n) ? [] : [{ label: tr("notes.common.open"), onSelect: () => pick(n.id) }, { label: tr("notes.menu.openInNewTab"), onSelect: () => pick(n.id, "new") }, ...split]),
      ...(shareItem.length ? [...shareItem, "sep" as const] : []),
      { label: tr("notes.menu.newPageInside"), onSelect: () => void add(n.id) },
      { label: tr("notes.menu.newCanvasInside"), onSelect: () => void add(n.id, "canvas") },
      { label: tr("notes.menu.newFileInside"), onSelect: () => setNewFileIn(n.id) },
      { label: tr("notes.menu.newWebFileInside"), onSelect: () => void add(n.id, "web") },
      { label: tr("notes.menu.newDatabase"), onSelect: () => void add(n.id, "database") },
      { label: tr("notes.menu.newKanbanInside"), onSelect: () => void add(n.id, "kanban") },
      { label: tr("notes.menu.newFolderInside"), onSelect: () => void addFolder(n.id) },
      { label: tr("notes.menu.addPdfInside"), onSelect: () => pickPdf(n.id) },
      { label: tr("notes.menu.rename"), onSelect: () => setRenaming(n.id) },
      n.look?.showIcon ? { label: tr("notes.menu.hideIcon"), onSelect: () => void setListIcon(n, false) } : { label: tr("notes.menu.showIcon"), onSelect: () => void setListIcon(n, true) },
      n.pinned ? { label: tr("notes.menu.unpin"), onSelect: () => void setPinned([n.id], false) } : { label: tr("notes.menu.pinToStart"), onSelect: () => void setPinned([n.id], true) },
      n.kind === "canvas" || n.kind === "pdf" || isFile(n) || isWeb(n) || isKanban(n) || n.kind === "database"
        ? "sep"
        : isFolder(n)
        ? { label: tr("notes.menu.turnIntoPage"), onSelect: () => void setKind(n, "page") }
        : { label: n.empty === false ? tr("notes.menu.turnIntoFolderEmptyOnly") : tr("notes.menu.turnIntoFolder"), disabled: n.empty === false, onSelect: () => void setKind(n, "folder") },
      "sep",
      { label: tr("notes.menu.moveUp"), disabled: at <= 0, onSelect: () => void reorder(n, -1) },
      { label: tr("notes.menu.moveDown"), disabled: at < 0 || at >= sibCount - 1, onSelect: () => void reorder(n, 1) },
      { label: tr("notes.menu.putInside", { title: prev ? display(prev) : tr("notes.menu.thePageAbove") }), disabled: !prev, onSelect: () => prev && void move(n, prev.id) },
      { label: tr("notes.menu.moveOutLevel"), disabled: !n.parentId, onSelect: () => void move(n, parent?.parentId ?? null) },
      "sep",
      { label: tr("notes.menu.archive"), danger: true, onSelect: () => void archive(n) },
      { label: tr("notes.menu.deleteEllipsis"), danger: true, onSelect: () => askDelete([n.id]) },
    ];
  };
  const menuItemsRef = useRef(menuItems);
  menuItemsRef.current = menuItems;
  const stableMenuItems = useCallback((n: NoteSummary) => menuItemsRef.current(n), []);
  // A tab's right-click menu.
  // Tab groups: the one whose card is open (a group just made opens its card, to be named).
  const [editingGroup, setEditingGroupNow] = useState<string | null>(null);
  // A card opened from a tab's menu isn't shut by that menu's own closing (focus going back), which can come late on a busy machine.
  const cardOpened = useRef(0);
  const setEditingGroup = (id: string | null) => {
    if (id) cardOpened.current = performance.now();
    setEditingGroupNow(id);
  };
  const groupActs = (pane: string): GroupActions => ({
    editing: editingGroup,
    setEditing: setEditingGroup,
    edit: (gid, patch) => setLayout((l) => editGroup(l, pane, gid, patch)),
    ungroup: (gid) => setLayout((l) => ungroup(l, pane, gid)),
    // Its chats and pages close one by one, so the last tab of all still leaves a New tab behind.
    close: (gid) => (findPane(layoutRef.current.root, pane)?.groups?.find((g) => g.id === gid)?.tabs ?? []).forEach((t) => closeTabIn(pane, t)),
    drag: (g, e) => startGroupDrag(pane, g, e),
    clickable: () => performance.now() - dragEnded.current > 250,
    settled: () => performance.now() - cardOpened.current > 450,
    target: tabDrag?.into ?? null,
    moving: tabDrag?.note.startsWith(GROUP_DRAG) ? tabDrag.note.slice(GROUP_DRAG.length) : null,
  });
  // A pinned tab's icon picker: which tab's is open ("pane\ntab").
  const [iconFor, setIconForNow] = useState<string | null>(null);
  const setIconFor = (v: string | null) => {
    if (v) cardOpened.current = performance.now();
    setIconForNow(v);
  };
  const iconActs = (pane: string): IconActions => ({
    editing: iconFor?.startsWith(pane + "\n") ? iconFor.slice(pane.length + 1) : null,
    setEditing: (t) => setIconFor(t ? `${pane}\n${t}` : null),
    set: (t, icon) => setLayout((l) => setTabIcon(l, pane, t, icon)),
    settled: () => performance.now() - cardOpened.current > 450,
  });
  const tabMenu = (pane: string, tid: string): MenuEntry[] => {
    const p = findPane(layout.root, pane);
    const others = (p?.tabs.length ?? 0) > 1;
    const pinned = isPinned(p, tid);
    const mine = groupOf(p, tid);
    return [
      { label: pinned ? tr("notes.menu.unpin") : tr("notes.menu.pin"), onSelect: () => setLayout((l) => pinTab(l, pane, tid, !pinned)) },
      // After the menu has closed, or its closing would shut the picker.
      ...(pinned ? [{ label: p?.icons?.[tid] ? tr("notes.menu.changeIcon") : tr("notes.menu.setIcon"), onSelect: () => void setTimeout(() => setIconFor(`${pane}\n${tid}`), 180) }] : []),
      {
        label: tr("notes.menu.addToNewGroup"),
        onSelect: () => {
          const gid = newGroupId();
          setLayout((l) => groupTabs(l, pane, [tid], gid));
          // After the menu has closed, or its closing would shut the card.
          setTimeout(() => setEditingGroup(gid), 180);
        },
      },
      ...(p?.groups ?? []).filter((g) => g.id !== mine?.id).map((g) => ({ label: tr("notes.menu.addToGroup", { group: groupLabel(g) }), dot: g.color, onSelect: () => setLayout((l) => groupTabs(l, pane, [tid], g.id)) })),
      ...(mine ? [{ label: tr("notes.menu.removeFromGroup"), onSelect: () => setLayout((l) => ungroupTab(l, pane, tid)) }] : []),
      "sep",
      { label: tr("notes.menu.splitRight"), disabled: !canOpenSplit(layoutRef.current, tid, pane), onSelect: () => void openSide(tid, "right", pane) },
      { label: tr("notes.menu.splitDown"), disabled: !canOpenSplit(layoutRef.current, tid, pane), onSelect: () => void openSide(tid, "bottom", pane) },
      // A page or file (web pages live in this window).
      ...(canOpenWindows() && !isWebTab(tid) && !isStartTab(tid) ? [{ label: tr("notes.menu.openInNewWindow"), onSelect: () => openNewWindow(`/notes?id=${encodeURIComponent(tid)}`) }] : []),
      ...(isWebTab(tid) && webTabs.get(tid)?.url ? [{ label: tr("notes.web.openInBrowser"), onSelect: () => void webBridge()?.outside(webTabs.get(tid)!.url) }] : []),
      "sep",
      { label: tr("notes.menu.close"), disabled: !multi && !others && getWorkspaceHome() === "/notes" && isStartTab(tid), onSelect: () => closeTabIn(pane, tid) },
      {
        label: tr("notes.menu.closeOtherTabs"),
        disabled: !others,
        // Pinned tabs stay, like in a browser.
        onSelect: () => {
          captureAllScrolls();
          setLayout((l) => {
            const p = findPane(l.root, pane);
            const drop = (p?.tabs ?? []).filter((t) => t !== tid && !isPinned(p, t));
            for (const t of drop) tabScroll.clear(pane, t);
            return drop.reduce((acc, t) => closeLayoutTab(acc, pane, t), activate(l, pane, tid));
          });
        },
      },
    ];
  };

  const folderInput = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const pdfInput = useRef<HTMLInputElement>(null);
  const pdfParent = useRef<string | null>(null);
  // Each PDF becomes a note of its own that opens as the document; the last one opens.
  const addPdfs = async (files: FileList | File[] | null, parentId: string | null) => {
    const pdfs = [...(files ?? [])].filter((f) => /\.pdf$/i.test(f.name) || f.type === "application/pdf");
    if (!pdfs.length) return;
    try {
      let last: Note | null = null;
      for (const f of pdfs) {
        const m = await uploadPdf(f);
        if (!m) continue;
        last = await api.createNote({ title: f.name.replace(/\.pdf$/i, ""), parentId, kind: "pdf", file: m.url });
      }
      if (!last) return;
      if (parentId) setOpen(parentId, true);
      if (!phone) setNotesPagesOpen(true);
      await reload();
      primed.set(last.id, last);
      navigate(`/notes?id=${encodeURIComponent(last.id)}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const pickPdf = (parentId: string | null) => {
    pdfParent.current = parentId;
    pdfInput.current?.click();
  };
  const runImport = async (files: FileList | null) => {
    if (!files?.length) return;
    const t = toast.loading(tr("notes.import.loading"));
    try {
      await flushAll();
      const drawings = [...files].filter((f) => /\.excalidraw(\.json)?$/i.test(f.name));
      let lastCanvas: string | null = null;
      for (const f of drawings) lastCanvas = (await api.importExcalidraw(await f.text(), f.name, null)).id;
      if (drawings.length === files.length) {
        await reload();
        toast.success(tr("notes.import.canvasesSuccess", { count: drawings.length, n: fmtNumber(drawings.length) }), { id: t });
        if (lastCanvas) navigate(`/notes?id=${encodeURIComponent(lastCanvas)}`);
        return;
      }
      const r = await importPicked(files, null);
      await reload();
      const parts = [tr("notes.import.countPages", { count: r.pages, n: fmtNumber(r.pages) })];
      if (r.pdfs) parts.push(tr("notes.import.countPdfs", { count: r.pdfs, n: fmtNumber(r.pdfs) }));
      if (r.files) parts.push(tr("notes.import.countFiles", { count: r.files, n: fmtNumber(r.files) }));
      if (r.links) parts.push(tr("notes.import.countLinks", { count: r.links, n: fmtNumber(r.links) }));
      const summary = parts.join(", ");
      toast.success(
        r.unresolved
          ? tr("notes.import.successWithUnresolved", { summary, count: r.unresolved, n: fmtNumber(r.unresolved) })
          : tr("notes.import.success", { summary }),
        { id: t },
      );
      const first = r.root ?? r.ids[0];
      if (first) navigate(`/notes?id=${encodeURIComponent(first)}`);
    } catch (e) {
      toast.error(tr("notes.import.error", { error: (e as Error).message }), { id: t });
    }
  };

  // What Notes' right-click menu in the sidebar does.
  useEffect(() => {
    registerNotesActions((a) => {
      if (a === "new") void add(null);
      else if (a === "new-canvas") void add(null, "canvas");
      else if (a === "new-file") setNewFileIn(null);
      else if (a === "new-web") void add(null, "web");
      else if (a === "new-database") void add(null, "database");
      else if (a === "new-kanban") void add(null, "kanban");
      else if (a === "new-folder") void addFolder(null);
      else if (a === "add-pdf") pickPdf(null);
      else if (a === "import-md") fileInput.current?.click();
      else if (a === "import-notion") setNotionOpen(true);
      else if (a === "import-vault") folderInput.current?.click();
      else if (a === "open-folder") setFolderDialog(true);
      else if (a === "tutorial") setTutorialAsk(true);
      else if (a === "fold-all") {
        localStorage.setItem(OPEN_KEY, "[]");
        setOpenSet(new Set());
      }
    });
    return () => registerNotesActions(null);
  }, [add, addFolder]);

  // A page dragged out of the sidebar onto the pages opens there: in a pane's tabs, its middle, or at an edge as a new pane.
  const outside = phone
    ? undefined
    : {
        hit: (nid: string, x: number, y: number) => {
          const h = hitTabDrop(layoutRef.current, null, nid, x, y);
          return h.drop ? h : null;
        },
        drop: (nid: string, d: TabDrop) => {
          captureAllScrolls();
          void flushAll().then(() => setLayout((l) => dropPage(l, nid, d) ?? l));
        },
      };
  const dnd = useNoteTreeDrag({ list, tree, open, setOpen, place, selected: () => pickedRef.current(), outside });

  const top = tree.get(null) ?? [];
  const invites = share.available && share.status?.signedIn ? (
    <ShareInvites
      invites={share.status.invites}
      waiting={share.status.spaces.filter((s) => s.status === "active" && s.waitingKey && !(s.rootId && listRef.current?.some((x) => x.id === s.rootId)))}
      onAccept={async (i) => {
        const r = await shareApi.accept(i.spaceId);
        await reload();
        share.refresh();
        const root = listRef.current?.find((x) => x.id === r.rootId);
        toast.success(tr("notes.share.addedToNotebook", { name: i.name?.trim() || tr("notes.share.theSharedFolder") }));
        if (root && isFolder(root)) setOpen(root.id, true);
        else if (r.rootId) navigate(`/notes?id=${encodeURIComponent(r.rootId)}`);
      }}
      onDecline={async (i) => {
        await shareApi.decline(i.spaceId);
        share.refresh();
      }}
    />
  ) : null;
  // Desktop: the pages live only in the app sidebar, under the Notes row. Folded sidebar or pages hidden (click
  // Notes) means no tree anywhere. Phones have no sidebar, so there the tree is the list screen.
  const inSidebar = !phone && !!slot;
  const showTree = phone && !id;
  const showPage = !phone || !!id;
  const pickers = (
    <>
      <input ref={folderInput} type="file" className="hidden" {...({ webkitdirectory: "", directory: "" } as any)} multiple onChange={(e) => void runImport(e.target.files).finally(() => (e.target.value = ""))} />
      <input ref={fileInput} type="file" className="hidden" accept=".md,.markdown,text/markdown,.excalidraw,.json,.pdf,application/pdf,.py,.tex,.bib,.sty,.cls,.js,.ts,.tsx,.jsx,.c,.h,.cpp,.hpp,.java,.go,.rs,.m,.r,.jl,.sh,.sql,.yaml,.yml,.toml,.txt,.csv,.html,.css" multiple onChange={(e) => void runImport(e.target.files).finally(() => (e.target.value = ""))} />
      <input ref={pdfInput} type="file" className="hidden" accept=".pdf,application/pdf" multiple onChange={(e) => void addPdfs(e.target.files, pdfParent.current).finally(() => (e.target.value = ""))} />
    </>
  );
  // From an App Room, a page picked in the sidebar drawer opens and surfaces the Workbench.
  const pickFromAway = (pid: string, tab?: TabMode) => {
    pick(pid, tab);
    lastActive.current = pid;
    lastId.current = pid;
    navigate(`/notes?id=${encodeURIComponent(pid)}`, { top: true });
  };
  // The sidebar always shows the pages now; the chats live in the Agents drawer and chat tabs.
  useEffect(() => setNotesView("pages"), []);
  const surfaceWorkbenchTab = (tabId: string) => {
    lastActive.current = tabId;
    lastId.current = tabId;
    navigate(`/notes?id=${encodeURIComponent(tabId)}`, { top: true });
  };
  const openTabToSide = (tabId: string) => {
    if (activeRef.current) captureAllScrolls();
    const cur = layoutRef.current;
    const isEmpty = count(cur.root) === 1 && panes(cur.root)[0].tabs.length === 0;
    if (isEmpty) {
      setLayout((x) => focusLayout(openIn(x, x.focus, tabId, "new"), x.focus));
    } else {
      const next = openSplit(cur, cur.focus, tabId, "right");
      if (next) setLayout(() => next);
      else {
        toast(tr("notes.toast.maxPanesSplit"));
        setLayout((x) => focusLayout(tabToEnd(ungroupTab(openIn(x, x.focus, tabId, "new"), x.focus, tabId), x.focus, tabId), x.focus));
      }
    }
    surfaceWorkbenchTab(tabId);
  };
  const openTabInFocused = (tabId: string, mode: "replace" | "new") => {
    if (activeRef.current) captureAllScrolls();
    setLayout((x) => {
      const opened = openIn(x, x.focus, tabId, mode);
      const placed = mode === "new" ? tabToEnd(ungroupTab(opened, x.focus, tabId), x.focus, tabId) : opened;
      return focusLayout(placed, x.focus);
    });
    surfaceWorkbenchTab(tabId);
  };
  // ScreenMenu & sidebar opener for Notebook (/notes) and opt-in App Room splits inside Notebook.
  // Etudex (/agents, /etudex) registers its own independent opener in etudex.tsx.
  const openScreenRef = useRef<(route: string, how: ScreenOpen) => void>(() => {});
  openScreenRef.current = (r, how) => {
    if (how === "here") return navigate(r, { top: true });
    const screen = screenOf(r);
    if (isEtudexPath(screen)) {
      navigate("/agents", { top: true });
      return;
    }
    if (how === "new") {
      if (screen === "/notes") {
        openTabInFocused(newStartTab(), "new");
        return;
      }
      navigate(r, { top: true });
      return;
    }
    const tab = screen === "/notes" ? newStartTab() : screenTabs.create(r);
    openTabToSide(tab);
  };
  useEffect(() => {
    if (phone) return;
    registerScreenOpener((r, how) => openScreenRef.current(r, how));
    return () => {
      registerScreenOpener(null);
    };
  }, [phone]);
  const pickTreeRef = useRef<(pid: string, tab?: TabMode) => void>(() => {});
  pickTreeRef.current = (pid, tab) => (activeRef.current ? pick(pid, tab) : pickFromAway(pid, tab));
  const stablePickTree = useCallback((pid: string, tab?: TabMode) => pickTreeRef.current(pid, tab), []);
  const stableAddInside = useCallback((p: string) => void add(p), [add]);
  const sidebarTree = inSidebar && createPortal(
    <NotebookDrawer list={startList} rows={flatRows} invites={invites} local={!!diskOk}
      current={active ? current : null} dnd={dnd} rename={rename} sel={sel} onToggleOpen={setOpen}
      onPick={stablePickTree} onAdd={stableAddInside} menuItems={stableMenuItems} />,
    slot!,
  );

  // + in a pane's top bar: a New tab (the start page) next to that pane's page.
  // The + opens a New tab of its own, outside the group the front tab is in, always the rightmost one.
  const newTab = (pane: string) => {
    const t = newStartTab();
    pickIn(pane, t, "new");
    setLayout((l) => tabToEnd(ungroupTab(l, pane, t), pane, t));
  };
  tabKeysRef.current = (k) => {
    const pane = layoutRef.current.focus;
    if (k === "new") return newTab(pane);
    const node = findPane(layoutRef.current.root, pane);
    if (!node) return;
    if (typeof k === "object") {
      // Follow the visible strip order (skipping tabs folded into collapsed tab groups); 9 jumps to the last tab.
      const visible = node.tabs.filter((tid) => !groupOf(node, tid)?.collapsed);
      const list = visible.length ? visible : node.tabs;
      const target = k.pick === 9 ? list[list.length - 1] : list[k.pick - 1];
      if (target) pickIn(pane, target);
      return;
    }
    if (node.active) closeTabIn(pane, node.active);
  };

  // `etude view`: each command does what the same click, drag or menu item does.
  // When invoked while Workbench is backgrounded behind an App Room, surface /notes so remote commands are never silent.
  viewRun.current = async (c) => {
    const ps = () => panes(layoutRef.current.root);
    const paneOf = (t: ViewTarget | undefined): string | undefined => {
      if (!t || "panel" in t) return undefined;
      if ("pane" in t) return ps()[t.pane - 1]?.id;
      if ("chat" in t) return (ps().find((p) => isChatTab(p.active)) ?? ps().find((p) => p.tabs.some(isChatTab)))?.id;
      return ps().find((p) => p.tabs.includes(t.note))?.id;
    };
    const must = (t: ViewTarget | undefined, what = "pane") => {
      const p = paneOf(t);
      if (!p) throw new Error(t && "pane" in t ? `there's no pane ${t.pane}` : t && "chat" in t ? "no pane has an Ask chat" : `that ${what} isn't open`);
      return p;
    };
    const tabPane = (tab: string) => must({ note: tab }, "tab");
    // A group by id or name, in any pane.
    const groupAt = (ref: string) => {
      const want = ref.trim().toLowerCase();
      for (const p of ps()) for (const g of p.groups ?? []) if (g.id === ref || g.name.trim().toLowerCase() === want || groupLabel(g).toLowerCase() === want) return { pane: p.id, g };
      throw new Error(`no tab group "${ref}"`);
    };
    const colour = (v: string | undefined): GroupColor | undefined => {
      if (v === undefined) return undefined;
      if (!isGroupColor(v)) throw new Error(`a group colour is one of ${GROUP_COLORS.join(", ")}, or #rrggbb`);
      return v;
    };
    const surface = (hintTab?: string | null) => {
      if (activeRef.current) return;
      if (hintTab) {
        lastActive.current = hintTab;
        lastId.current = hintTab;
        navigate(`/notes?id=${encodeURIComponent(hintTab)}`, { top: true });
      } else {
        preserveFocusOnSurface.current = true;
        lastActive.current = null;
        lastId.current = undefined;
        navigate("/notes", { top: true });
      }
    };
    const exec = async (): Promise<string | null | undefined> => {
      switch (c.action) {
        case "open": {
          const beside = c.beside ? must(c.beside) : undefined;
          // As a tab at a chosen place in the strip: in front of `before`, or at the end (null).
          const at = c.where === "tab" && c.before !== undefined ? beside ?? layoutRef.current.focus : null;
          if (at && c.before && !findPane(layoutRef.current.root, at)?.tabs.includes(c.before)) throw new Error("the tab to open it in front of isn't in that pane");
          const place = (id: string) =>
            at &&
            setLayout((l) => (findPane(l.root, at)?.tabs.includes(id) && id !== c.before ? (moveTab(l, at, id, { pane: at, before: c.before ?? null }) ?? l) : l));
          if (!c.note) {
            const pane = beside ?? layoutRef.current.focus;
            if (at) {
              const t = newStartTab();
              pickIn(pane, t, "new");
              setLayout((l) => ungroupTab(l, pane, t));
              place(t);
              return t;
            }
            if (c.where === "tab" || c.where === "replace") {
              const t = newStartTab();
              pickIn(pane, t, "new");
              setLayout((l) => tabToEnd(ungroupTab(l, pane, t), pane, t));
              return t;
            }
            const t = newStartTab();
            const splitNext = sideLayout(t, c.where, pane);
            if (!splitNext) throw new Error(count(layoutRef.current.root) >= MAX_PANES ? "up to four panes side by side" : "it can't split there");
            captureAllScrolls();
            setLayout(() => splitNext);
            return t;
          }
          if (!isChatTab(c.note) && !isStartTab(c.note) && !isWebTab(c.note) && !byIdRef.current.has(c.note))
            await reloadFor(c.note).catch(() => {});
          if (c.where === "tab" || c.where === "replace") {
            const pane = beside ?? layoutRef.current.focus;
            pickIn(pane, c.note, c.where === "tab" ? "new" : "replace");
            place(c.note);
            return c.note;
          }
          if (!sideLayout(c.note, c.where, beside)) throw new Error(count(layoutRef.current.root) >= MAX_PANES ? "up to four panes side by side" : "it's already open there on its own");
          await openSide(c.note, c.where, beside);
          return c.note;
        }
        case "close": {
          const pane = must(c.target, "tab");
          if ("note" in c.target) {
            closeTabIn(pane, c.target.note);
            return undefined;
          }
          const tabs = [...(findPane(layoutRef.current.root, pane)?.tabs ?? [])];
          if (!tabs.length) return undefined;
          captureAllScrolls();
          for (const t of tabs) tabScroll.clear(pane, t);
          if (count(layoutRef.current.root) === 1) {
            const action = planCloseLastTab(tabs[tabs.length - 1], getWorkspaceHome());
            if (action.kind === "noop") return undefined;
            if (action.kind === "leave-workbench") {
              setLayout((l) => tabs.reduce((acc, t) => closeLayoutTab(acc, pane, t), l));
              if (activeRef.current) navigate(action.to, { top: true });
              return undefined;
            }
            setLayout((l) => openIn(tabs.reduce((acc, t) => closeLayoutTab(acc, pane, t), l), pane, newStartTab(), "replace"));
            return undefined;
          }
          setLayout((l) => tabs.reduce((acc, t) => closeLayoutTab(acc, pane, t), l));
          return undefined;
        }
        case "close-others": {
          const pane = tabPane(c.tab);
          captureAllScrolls();
          setLayout((l) => {
            const p = findPane(l.root, pane);
            const drop = (p?.tabs ?? []).filter((t) => t !== c.tab && !isPinned(p, t));
            for (const t of drop) tabScroll.clear(pane, t);
            return drop.reduce((acc, t) => closeLayoutTab(acc, pane, t), activate(l, pane, c.tab));
          });
          return c.tab;
        }
        case "focus": {
          const pane = must(c.target, "tab");
          if ("note" in c.target) captureAllScrolls();
          setLayout((l) => ("note" in c.target ? activate(l, pane, c.target.note) : focusLayout(l, pane)));
          return "note" in c.target ? c.target.note : findPane(layoutRef.current.root, pane)?.active ?? undefined;
        }
        case "pin": {
          const pane = tabPane(c.tab);
          setLayout((l) => pinTab(l, pane, c.tab, c.on));
          return undefined;
        }
        case "icon": {
          const pane = tabPane(c.tab);
          if (!isPinned(findPane(layoutRef.current.root, pane), c.tab)) throw new Error("only a pinned tab has an icon of its own: pin it first");
          setLayout((l) => setTabIcon(l, pane, c.tab, c.icon));
          return undefined;
        }
        case "move": {
          const from = tabPane(c.tab);
          if ("panel" in c.to) {
            throw new Error("Ask chats live in Etudex (/agents), not Notebook");
          }
          const to = must(c.to);
          const drop: TabDrop = c.side ? { pane: to, side: c.side } : { pane: to, before: c.before ?? null };
          captureAllScrolls();
          await flushAll();
          const next = moveTab(layoutRef.current, from, c.tab, drop);
          if (!next) throw new Error(c.side ? (count(layoutRef.current.root) >= MAX_PANES ? "up to four panes side by side" : "it can't split there") : "it can't go there");
          setLayout(() => next);
          return c.tab;
        }
        case "group": {
          if (!c.tabs.length) throw new Error("give the tabs to group");
          const pane = tabPane(c.tabs[0]);
          const p = findPane(layoutRef.current.root, pane);
          const away = c.tabs.filter((t) => !p?.tabs.includes(t));
          if (away.length) throw new Error(`a group lives in one pane; move ${away.join(", ")} there first`);
          if (c.group) {
            const at = groupAt(c.group);
            if (at.pane !== pane) throw new Error("that group is in another pane; move the tabs there first");
            setLayout((l) => groupTabs(l, pane, c.tabs, at.g.id));
            return undefined;
          }
          const gid = newGroupId();
          setLayout((l) => groupTabs(l, pane, c.tabs, gid, { name: c.name, color: colour(c.color) }));
          return undefined;
        }
        case "group-edit": {
          const at = groupAt(c.group);
          const patch = { ...(c.name !== undefined ? { name: c.name } : {}), ...(c.color !== undefined ? { color: colour(c.color)! } : {}), ...(c.collapsed !== undefined ? { collapsed: c.collapsed } : {}) };
          setLayout((l) => editGroup(l, at.pane, at.g.id, patch));
          return undefined;
        }
        case "ungroup": {
          if (c.tab) {
            const pane = tabPane(c.tab);
            if (!groupOf(findPane(layoutRef.current.root, pane), c.tab)) throw new Error("that tab isn't in a group");
            setLayout((l) => ungroupTab(l, pane, c.tab!));
            return undefined;
          }
          const at = groupAt(c.group ?? "");
          setLayout((l) => ungroup(l, at.pane, at.g.id));
          return undefined;
        }
        case "group-close": {
          const at = groupAt(c.group);
          for (const t of at.g.tabs) closeTabIn(at.pane, t);
          return undefined;
        }
        case "group-move": {
          const at = groupAt(c.group);
          const to = must(c.to);
          captureAllScrolls();
          await flushAll();
          const next = moveGroup(layoutRef.current, at.pane, at.g.id, { pane: to, before: c.before ?? null });
          if (!next) throw new Error("the group can't go there");
          setLayout(() => next);
          return undefined;
        }
        case "resize": {
          const pane = must(c.target);
          // The split right above the pane, by its path from the root; the pane's side of it gets the share.
          const walk = (n: LayoutNode, path: string): { path: string; first: boolean } | null => {
            if (n.k === "pane") return null;
            if (n.a.k === "pane" && n.a.id === pane) return { path, first: true };
            if (n.b.k === "pane" && n.b.id === pane) return { path, first: false };
            return walk(n.a, path + "a") ?? walk(n.b, path + "b");
          };
          const at = walk(layoutRef.current.root, "");
          if (!at) throw new Error("that pane is alone: there's nothing to resize it against");
          const size = Math.min(0.95, Math.max(0.05, c.size));
          setLayout((l) => ({ ...l, root: setRatio(l.root, at.path, at.first ? size : 1 - size) }));
          return undefined;
        }
        case "zoom": {
          const pane = must(c.target);
          const z = c.zoom;
          setLayout((l) => setPaneZoom(l, pane, typeof z === "number" ? z : nextZoom(paneZoom(findPane(l.root, pane)), z === "in" ? 1 : z === "out" ? -1 : 0)));
          return undefined;
        }
        default:
          throw new Error(`the Notebook doesn't know ${c.action}`);
      }
    };
    const hint = await exec();
    surface(hint);
  };
  // Zoom just the focused pane (Ctrl/⌘ + − 0), apart from the rest of the window. The desktop app's View menu asks
  // through globalThis.etudePaneZoom and zooms the whole window when it answers false (another screen, a phone).
  const zoomPane = useCallback((pane: string, by: ZoomBy) => setLayout((l) => (findPane(l.root, pane) ? setPaneZoom(l, pane, nextZoom(paneZoom(findPane(l.root, pane)), by)) : l)), []);
  const zoomFocused = useRef<(by: ZoomBy, from: "key" | "menu") => boolean>(() => false);
  zoomFocused.current = (by, from) => {
    if (phone || !activeRef.current) return false;
    const p = findPane(layoutRef.current.root, layoutRef.current.focus);
    if (!p) return false;
    const kind = p.active ? byIdRef.current.get(p.active)?.kind : undefined;
    const own = ownZoom(p.id);
    if (own) return own(by), true;
    if (kind === "canvas") {
      // The whiteboard zooms itself on these keys; from the menu, they're pressed for it.
      if (from === "menu") {
        const mac = /Mac|iPhone|iPad/.test(navigator.platform);
        const code = by === 1 ? "Equal" : by === -1 ? "Minus" : "Digit0";
        const key = by === 1 ? "=" : by === -1 ? "-" : "0";
        document.dispatchEvent(new KeyboardEvent("keydown", { key, code, ctrlKey: !mac, metaKey: mac, bubbles: true, cancelable: true }));
      }
      return true;
    }
    zoomPane(p.id, by);
    return true;
  };
  useEffect(() => {
    let keyAt = 0;
    let menuAt = 0;
    const key = (e: KeyboardEvent) => {
      if (!e.isTrusted || !activeRef.current) return;
      const by = zoomKey(e);
      if (by === null || e.defaultPrevented) return;
      if (performance.now() - menuAt < 400) return void e.preventDefault(); // the menu just did it
      // In the Ask side panel the keys are the window's.
      if ((e.target as HTMLElement | null)?.closest?.("[data-agent-panel]")) return;
      const p = findPane(layoutRef.current.root, layoutRef.current.focus);
      const canvas = !!p?.active && byIdRef.current.get(p.active)?.kind === "canvas";
      keyAt = performance.now();
      if (canvas) return; // the whiteboard takes them itself
      if (zoomFocused.current(by, "key")) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    window.addEventListener("keydown", key, true);
    // A pinch on a trackpad (Ctrl + scroll to the page) zooms the pane under the fingers, smoothly: the size changes
    // on the pane at once and goes into the layout when the fingers rest. A whiteboard pinches itself.
    let pinch: { pane: string; el: HTMLElement; start: number; scale: number; own: boolean; timer: number; x: number; y: number } | null = null;
    const settle = () => {
      if (!pinch) return;
      const { pane, start, scale, own, x, y } = pinch;
      pinch = null;
      if (own) ownZoom(pane)?.({ scale, end: true, x, y });
      else setLayout((l) => setPaneZoom(l, pane, start * scale));
    };
    const wheel = (e: WheelEvent) => {
      if (!e.ctrlKey || e.metaKey || phone || !activeRef.current) return;
      const el = (e.target as Element | null)?.closest?.<HTMLElement>("section[data-pane]");
      if (!el) return;
      const pane = el.dataset.pane!;
      const p = findPane(layoutRef.current.root, pane);
      if (!p || (p.active && byIdRef.current.get(p.active)?.kind === "canvas")) return;
      e.preventDefault();
      if (pinch && pinch.pane !== pane) settle();
      if (!pinch) {
        if (layoutRef.current.focus !== pane) focusPane(pane);
        pinch = { pane, el, start: paneZoom(p), scale: 1, own: !!ownZoom(pane), timer: 0, x: e.clientX, y: e.clientY };
      }
      const g = pinch;
      g.x = e.clientX;
      g.y = e.clientY;
      g.scale = Math.min(3 / g.start, Math.max(0.5 / g.start, g.scale * wheelFactor(e.deltaY, e.deltaMode)));
      if (g.own) ownZoom(pane)?.({ scale: g.scale, end: false, x: g.x, y: g.y });
      else if (!(p.active && isWebTab(p.active))) {
        // The size changes around the pointer: what's under it stays under it, as in a browser.
        const a = anchorAt(g.x, g.y);
        const z = g.start * g.scale;
        if (Math.abs(z - 1) < 0.005) g.el.removeAttribute("data-zoom");
        else g.el.setAttribute("data-zoom", "");
        g.el.style.setProperty("--pane-zoom", String(z));
        keepAnchor(a);
      }
      clearTimeout(g.timer);
      g.timer = window.setTimeout(settle, 160);
    };
    window.addEventListener("wheel", wheel, { passive: false, capture: true });
    // The menu's Zoom In/Out/Actual Size; a key press this page already took counts as done.
    const g = globalThis as { etudePaneZoom?: (by: ZoomBy) => boolean };
    g.etudePaneZoom = (by) => {
      if (!activeRef.current || document.activeElement?.closest?.("[data-agent-panel]")) return false;
      if (performance.now() - keyAt < 400) return !phone;
      const done = zoomFocused.current(by, "menu");
      if (done) menuAt = performance.now();
      return done;
    };
    return () => {
      window.removeEventListener("keydown", key, true);
      window.removeEventListener("wheel", wheel, { capture: true });
      if (pinch) clearTimeout(pinch.timer), settle();
      delete g.etudePaneZoom;
    };
  }, [phone]);

  // A page made from the start page opens in its tab; Ctrl/⌘ makes a new tab.
  const createFromStart = async (pane: string, title: string, nt: boolean) => {
    try {
      const n = await api.createNote({ title, parentId: null });
      await reload();
      primed.set(n.id, n);
      pickIn(pane, n.id, nt ? "new" : "replace");
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const ctx: PaneCtx = {
    phone,
    list,
    startList,
    byId,
    byIdRef,
    tree,
    listRef,
    primed,
    getCachedNote,
    cacheNote,
    patchCache,
    evictNote,
    bumps,
    flushers,
    captureScroll,
    patchRow,
    renameNote: (rid, title) => rename.done(rid, title),
    pick: pickIn,
    focus: focusPane,
    zoom: zoomPane,
    missing: (pane, nid) => {
      tabScroll.clear(pane, nid);
      if (phone) return navigate("/notes", { replace: true });
      setLayout((l) =>
        count(l.root) === 1 && (findPane(l.root, pane)?.tabs.length ?? 0) <= 1
          ? openIn(l, pane, newStartTab(), "replace")
          : closeLayoutTab(l, pane, nid),
      );
    },
    add,
    addFolder,
    setKind,
    setOpen,
    reload,
    importVault: () => folderInput.current?.click(),
    importNotion: () => setNotionOpen(true),
    openFolder: diskOk ? () => setFolderDialog(true) : undefined,
    addTutorial: () => setTutorialAsk(true),
    importMd: () => fileInput.current?.click(),
    pickPdf,
    newFile: () => setNewFileIn(null),
    setPinned,
    createFromStart,
  };

  const allPanes = useMemo(() => panes(layout.root), [layout.root]);
  const shownPanes = useMemo(
    () => (phone ? [{ k: "pane" as const, id: "phone", tabs: id ? [id] : [], active: id }] : allPanes),
    [phone, id, allPanes],
  );
  const geo = useMemo(() => (multi ? rects(layout.root) : null), [multi, layout.root]);
  const webTabIds = useMemo(() => allPanes.flatMap((p) => p.tabs).filter(isWebTab), [allPanes]);
  const sharingNote = sharing ? byId.get(sharing) : undefined;
  return (
    <ShareCtx.Provider value={shareCtx}>
    <div className="notes-shell">
      {!phone && <NotebookStatusSync layout={layout} />}
      {pickers}
      {canWebTabs() && !phone && <WebLayer open={webTabIds} active={active} />}
      <ShareDialog noteId={sharing} noteTitle={sharingNote ? display(sharingNote) : ""} status={share.status} onClose={() => setSharing(null)} onChanged={shareChanged} />
      <OpenFolderDialog
        open={folderDialog}
        onClose={() => setFolderDialog(false)}
        onOpened={(fid, name, synced) => {
          setFolderDialog(false);
          if (!phone) setNotesPagesOpen(true);
          setOpen(`fs:${fid}`, true);
          void reload().catch(() => {});
          toast.success(tr("notes.toast.openedFolder", { name }), { description: synced ? tr("notes.toast.openedFolderSyncedDesc") : tr("notes.toast.openedFolderLocalDesc") });
        }}
      />
      <AlertDialog open={tutorialAsk} onOpenChange={setTutorialAsk}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{tr("notes.menu.tutorial")}</AlertDialogTitle>
            <AlertDialogDescription>{tr("wave1.examplesConfirm")}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("notes.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => void addTutorial()}>{tr("wave1.addExamples")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!deleteAsk?.open} onOpenChange={(o) => !o && setDeleteAsk((d) => d && { ...d, open: false })}>
        <AlertDialogContent data-delete-ask>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {deleteAsk?.items.length === 1
                ? tr("notes.deleteDialog.titleOne", { title: display(deleteAsk.items[0]) })
                : tr("notes.deleteDialog.titleMany", { count: deleteAsk?.items.length ?? 0, n: fmtNumber(deleteAsk?.items.length ?? 0) })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {[
                deleteAsk?.inside
                  ? tr(deleteAsk.items.length === 1 ? "notes.deleteDialog.insideOne" : "notes.deleteDialog.insideMany", {
                      count: deleteAsk.inside,
                      n: fmtNumber(deleteAsk.inside),
                    })
                  : null,
                deleteAsk?.items.some((n) => n.share) ? tr("notes.deleteDialog.sharedAlsoLoses") : null,
                deleteAsk?.items.length === 1 && !deleteAsk.inside ? tr("notes.deleteDialog.cannotUndoOne") : tr("notes.deleteDialog.cannotUndoMany"),
              ]
                .filter(Boolean)
                .join(" ")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("notes.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const items = deleteAsk?.items;
                setDeleteAsk((d) => d && { ...d, open: false });
                if (items) void deleteNow(items);
              }}
            >
              {tr("notes.deleteDialog.confirm")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <AlertDialog open={!!trashAsk?.open} onOpenChange={(o) => !o && setTrashAsk((t) => t && { ...t, open: false })}>
        <AlertDialogContent data-trash-ask>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {trashAsk?.items.length === 1
                ? tr("notes.trashDialog.titleOne", { name: trashAsk.items[0].local?.name ?? display(trashAsk.items[0]) })
                : tr("notes.trashDialog.titleMany", { count: trashAsk?.items.length ?? 0, n: fmtNumber(trashAsk?.items.length ?? 0) })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {[
                trashAsk?.items.some((n) => n.local?.type === "dir") ? tr("notes.trashDialog.folderIncluded") : null,
                trashAsk?.items.length === 1 ? tr("notes.trashDialog.descOne") : tr("notes.trashDialog.descMany"),
              ]
                .filter(Boolean)
                .join(" ")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{tr("notes.common.cancel")}</AlertDialogCancel>
            <AlertDialogAction
              variant="destructive"
              onClick={() => {
                const items = trashAsk?.items;
                setTrashAsk((t) => t && { ...t, open: false });
                if (items) void trashNow(items);
              }}
            >
              {tr("notes.menu.moveToTrash")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <FolderSyncDialog
        ask={syncAsk}
        onClose={() => setSyncAsk(null)}
        onDone={(what) => {
          const name = syncAsk?.name ?? "";
          setSyncAsk(null);
          void reload().catch(() => {});
          if (what === "on") toast.success(tr("notes.toast.syncingFolder", { name }), { description: tr("notes.toast.syncingFolderDesc") });
          else toast(what === "ended" ? tr("notes.toast.folderLeftSync", { name }) : tr("notes.toast.folderStoppedSync", { name }), { description: tr("notes.toast.filesStillOnComputer") });
        }}
      />
      {notionOpen && (
        <NotionImportDialog notes={dbList ?? []} onClose={() => setNotionOpen(false)} beforeImport={flushAll}
          onImported={async (root, parent) => {
            setNotionOpen(false);
            if (parent) setOpen(parent, true);
            setOpen(root, true);
            await reload();
            navigate(`/notes?id=${encodeURIComponent(root)}`);
          }} />
      )}
      {newDatabaseIn !== undefined && <CreateDatabaseDialog parentId={newDatabaseIn} onClose={() => setNewDatabaseIn(undefined)}
        onMade={async (n) => {
          setNewDatabaseIn(undefined);
          if (n.parentId) setOpen(n.parentId, true);
          await reload();
          primed.set(n.id, n);
          navigate(`/notes?id=${encodeURIComponent(n.id)}`);
        }} />}
      <NewFileDialog
        open={newFileIn !== undefined}
        onClose={() => setNewFileIn(undefined)}
        onCreate={(name) => {
          const parent = newFileIn ?? null;
          setNewFileIn(undefined);
          void add(parent, "file", name);
        }}
      />
      {sidebarTree}
      {dnd.overlay}
      {showTree && list && !startList && <RetryNotebook reload={reload} />}
      {showTree && startList?.length === 0 && <FirstNote bar={invites} actions={startActions(ctx, "phone")} />}
      {showTree && !!startList?.length && (
        <aside className="notes-tree" aria-label={tr("notes.pagesAria")}>
          <div className="notes-tree-head">
            <span className="flex items-center gap-2 font-[650]">
              {tr("notes.notebook")}
            </span>
            <span className="flex items-center">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button type="button" aria-label={tr("notes.start.import")} title={tr("notes.tree.importTooltip")} className="note-row-act is-visible"><FolderInput className="size-4" /></button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-60">
                  <DropdownMenuItem onSelect={() => folderInput.current?.click()}>{tr("notes.menu.importVault")}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setNotionOpen(true)}>{tr("notes.notion.import")}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => fileInput.current?.click()}>{tr("notes.menu.importFiles")}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => pickPdf(null)}>{tr("notes.menu.addPdf")}</DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => setTutorialAsk(true)}>{tr("notes.menu.tutorial")}</DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
              <button type="button" onClick={() => void add(null, "canvas")} aria-label={tr("notes.menu.newCanvas")} title={tr("notes.menu.newCanvas")} className="note-row-act is-visible">
                <PenTool className="size-4" />
              </button>
              <button type="button" onClick={() => void addFolder(null)} aria-label={tr("notes.menu.newFolder")} title={tr("notes.menu.newFolder")} className="note-row-act is-visible">
                <FolderPlus className="size-4" />
              </button>
              <button type="button" onClick={() => void add(null)} aria-label={tr("notes.menu.newPage")} title={`${tr("notes.menu.newPage")} (Ctrl+Alt+N)`} className="note-row-act is-visible">
                <FilePlus2 className="size-4" />
              </button>
            </span>
          </div>
          <div role="tree" className="notes-tree-list">
            {invites}
            {list === null ? null : top.length === 0 ? (
              <p className="px-3 py-2 text-[13px] text-muted-foreground">{tr("notes.tree.empty")}</p>
            ) : (
              <VirtualTreeList
                rows={flatRows}
                current={current}
                dnd={dnd}
                rename={rename}
                sel={sel}
                onToggleOpen={setOpen}
                onPick={stablePickTree}
                onAdd={stableAddInside}
                menuItems={stableMenuItems}
              />
            )}
            <button type="button" onClick={() => void add(null)} className="note-row note-new">
              <Plus className="size-3.5" /> {tr("notes.menu.newPage")}
            </button>
            <button type="button" onClick={() => void add(null, "canvas")} className="note-row note-new">
              <PenTool className="size-3.5" /> {tr("notes.menu.newCanvas")}
            </button>
            <button type="button" onClick={() => setNewFileIn(null)} className="note-row note-new">
              <FileCode2 className="size-3.5" /> {tr("notes.newFile.title")}
            </button>
            <button type="button" onClick={() => void add(null, "web")} className="note-row note-new">
              <Code2 className="size-3.5" /> {tr("notes.menu.newWebFile")}
            </button>
            <button type="button" onClick={() => void add(null, "database")} className="note-row note-new">
              <Database className="size-3.5" /> {tr("notes.menu.newDatabase")}
            </button>
            <button type="button" onClick={() => void add(null, "kanban")} className="note-row note-new">
              <SquareKanban className="size-3.5" /> {tr("notes.menu.newKanban")}
            </button>
          </div>
        </aside>
      )}
      {showPage && (
        <div ref={area} className={cn("notes-split", multi && "is-multi")} data-panes={shownPanes.length}>
          {shownPanes.map((p) => {
            const g = geo?.panes.find((r) => r.id === p.id);
            // Progressive tab bar: single unpinned, ungrouped tab hides Chrome tab pills and renders a clean minimal topbar.
            const showTabs = !phone && shouldShowPaneTabs(p, multi);
            const strip = showTabs ? (
              <NoteTabs
                scope="notes"
                active={active}
                pane={p.id}
                node={p}
                groupAct={groupActs(p.id)}
                iconAct={iconActs(p.id)}
                tabs={p.tabs}
                all={list ?? []}
                current={p.active}
                onPick={(t) => performance.now() - dragEnded.current > 250 && pickIn(p.id, t)}
                onClose={(t) => closeTabIn(p.id, t)}
                onDrag={(t, e) => startTabDrag(p.id, t, e)}
                menu={(t) => tabMenu(p.id, t)}
                dragging={tabDrag?.pane === p.id ? tabDrag.note : null}
              />
            ) : null;
            const isTopLeft = !g || (g.x < 0.001 && g.y < 0.001);
            const drawerBtn =
              !phone && isTopLeft && dockedDrawer !== "notes" ? (
                <button
                  type="button"
                  className="note-drawer-btn"
                  data-drawer-expand="notes"
                  onClick={() => toggleSidebarDrawer("notes")}
                  aria-label={tr("shell.sidebar.notes.showPages")}
                  title={tr("shell.sidebar.notes.showPages")}
                >
                  <ChevronsRight className="size-4" />
                </button>
              ) : null;
            const plus = phone ? null : (
              <ContextMenu>
                <ContextMenuTrigger asChild>
                  <button type="button" className="note-tab-plus" onClick={() => newTab(p.id)} aria-label={tr("notes.tabs.newTab")} title={tr("notes.tabs.newTab")}>
                    <Plus className="size-4" />
                  </button>
                </ContextMenuTrigger>
                <ContextMenuContent className="w-48" onCloseAutoFocus={(e) => e.preventDefault()}>
                  <ContextMenuItem onSelect={() => newTab(p.id)}>{tr("notes.tabs.newTab")}</ContextMenuItem>
                  {!!startList?.length && (
                    <ContextMenuItem onSelect={() => {
                      if (!openScreen("/agents", "new")) navigate("/agents", { top: true });
                    }}>{tr("agent.newChat")}</ContextMenuItem>
                  )}
                  <ContextMenuSeparator />
                  <ContextMenuItem onSelect={() => void add(null)}>{tr("shell.sidebar.notes.newPage")}</ContextMenuItem>
                  <ContextMenuItem onSelect={() => void add(null, "canvas")}>{tr("shell.sidebar.notes.newCanvas")}</ContextMenuItem>
                </ContextMenuContent>
              </ContextMenu>
            );
            return (
              <div
                key={p.id}
                className={cn("note-pane-box", g && g.x > 0.001 && "has-left", g && g.y > 0.001 && "has-top")}
                style={g ? { left: `${g.x * 100}%`, top: `${g.y * 100}%`, width: `${g.w * 100}%`, height: `${g.h * 100}%` } : undefined}
              >
                <NotePane pane={p.id} noteId={p.active} tabs={p.tabs} ctx={ctx} focused={multi && layout.focus === p.id} activePane={layout.focus === p.id} workbenchActive={active} multi={multi} zoom={paneZoom(p)} drawer={drawerBtn} strip={strip} plus={plus} />
              </div>
            );
          })}
          {geo?.bars.map((b) => (
            <div
              key={b.path}
              role="separator"
              aria-orientation={b.dir === "row" ? "vertical" : "horizontal"}
              aria-label={tr("notes.pane.resizeAria")}
              className={cn("note-split-bar", b.dir === "row" ? "is-row" : "is-col")}
              style={
                b.dir === "row"
                  ? { left: `${(b.x + b.w * b.r) * 100}%`, top: `${b.y * 100}%`, height: `${b.h * 100}%` }
                  : { top: `${(b.y + b.h * b.r) * 100}%`, left: `${b.x * 100}%`, width: `${b.w * 100}%` }
              }
              onPointerDown={(e) => startResize(b, e)}
              onDoubleClick={() => setLayout((l) => ({ ...l, root: setRatio(l.root, b.path, 0.5) }))}
            />
          ))}
        </div>
      )}
      {tabDrag &&
        createPortal(
          <>
            {(tabDrag.zone ?? lastDropZoneRef.current) && (() => {
              const z = (tabDrag.zone ?? lastDropZoneRef.current)!;
              return (
                <div
                  className={cn("note-drop-zone", !tabDrag.zone && "is-hidden")}
                  style={{ left: z.x, top: z.y, width: z.w, height: z.h }}
                />
              );
            })()}
            {(tabDrag.line ?? lastDropLineRef.current) && (() => {
              const l = (tabDrag.line ?? lastDropLineRef.current)!;
              return (
                <div
                  className={cn("note-drop-tabline", !tabDrag.line && "is-hidden")}
                  style={{ left: l.x, top: l.y, height: l.h, ...(tabDrag.tint ? { background: tabDrag.tint } : {}) }}
                />
              );
            })()}
            <div className="note-tab-ghost" style={{ transform: `translate(${Math.min(tabDrag.x + 14, window.innerWidth - 214)}px, ${Math.min(tabDrag.y + 12, window.innerHeight - 40)}px)` }}>{tabDrag.label}</div>
          </>,
          document.body,
        )}
    </div>
    </ShareCtx.Provider>
  );
}
