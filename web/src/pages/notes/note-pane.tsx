import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { RotateCw } from "lucide-react";
import { EtudeLoadingScreen } from "@/components/etude-logo-fold";
import { DatabaseWorkbenchActive } from "@/editor/database";
import { DATABASE_CHANGED, DATABASE_INVALIDATED } from "@/editor/database-events";
import type { NoteLinkOptions, PageRef } from "@/editor/note-link";
import { fmtFixedPercent, t as tr, useI18n } from "@/lib/i18n";
import { api, isFsId, type Note, type NoteLook, type NoteSummary } from "@/lib/api";
import { navigate } from "@/lib/router";
import { diskPath, fsParent, LocalMediaView, LocalOtherView } from "@/components/local-files";
import { cn } from "@/lib/utils";
import { HomeNotebookContext } from "@/components/home-shelf";
import { FirstNote, NoteStart, isStartTab, newStartTab, type StartActions } from "@/components/note-start";
import { isScreenTab, openScreen, useScreenRoutes } from "@/lib/screen-tabs";
import { WEB_HOME, WebPage, canWebTabs, isWebTab, webTabs, webTitle } from "@/lib/web-tabs";
import { PaneIdCtx, type ZoomBy } from "@/lib/pane-zoom";
import { capturePaneScroll, primaryScroller, startScrollRestore, tabScroll, tabScrollKey } from "@/lib/tab-scroll";
import type { FolderHistory } from "./folder-explorer-model";
import { buildCrumbs, display, tabDisplay, isFile, isFolder, isKanban, isWeb, type Tree } from "./helpers";
import { CanvasView, FileView, FolderView, DatabaseNoteView, KanbanNoteView, NotebookBack, NoteDrawerCtx, NotePlusCtx, NoteTabsCtx, PageView, PdfNoteView, ScreenPane, WebNoteView, type FileLink } from "./views";
import { invalidateCachedNotes } from "./note-cache";
import { usePaneDocument, type PaneDocuments } from "./use-pane-document";

const DATABASE_INVALIDATED_LISTENER = Symbol.for("etude.noteCache.databaseInvalidated");
if (typeof window !== "undefined") {
  const host = window as unknown as Record<symbol, EventListener | undefined>;
  const prev = host[DATABASE_INVALIDATED_LISTENER];
  if (prev) window.removeEventListener(DATABASE_INVALIDATED, prev);
  const onInvalidated: EventListener = (event: Event) => {
    const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
    if (Array.isArray(ids) && ids.length) invalidateCachedNotes(ids);
  };
  host[DATABASE_INVALIDATED_LISTENER] = onInvalidated;
  window.addEventListener(DATABASE_INVALIDATED, onInvalidated);
}

export interface PaneNavigation {
  registerScroll(pane: string, capture: () => void): () => void;
  pick(pane: string, id: string, mode?: "replace" | "new" | "background"): void;
  focus(pane: string): void;
  /** A pane's zoom: a step in (1), out (-1), or back to 100% (0). */
  zoom(pane: string, by: ZoomBy): void;
}

export interface WorkspaceActions {
  /** A new name, as typing one in the sidebar gives: a file on this computer is renamed on disk and its tabs follow. */
  renameNote(id: string, title: string): void;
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
}

export interface PaneCtx {
  phone: boolean;
  list: NoteSummary[] | null;
  /** `list`, and the pinned and lately opened files of folders the tree doesn't list: what the start page shows. */
  startList: NoteSummary[] | null;
  byId: Map<string, NoteSummary>;
  tree: Tree;
  documents: PaneDocuments;
  navigation: PaneNavigation;
  actions: WorkspaceActions;
}

// No database notes, but the open-folders request failed. Don't guess that the notebook is empty.
export function RetryNotebook({ reload }: { reload(): Promise<void> }) {
  return (
    <div className="notes-empty">
      <button type="button" className="inline-flex min-h-11 items-center gap-2 px-4 text-sm" onClick={() => void reload().catch((e) => toast.error((e as Error).message))}>
        <RotateCw className="size-4" />{tr("market.action.tryAgain")}
      </button>
    </div>
  );
}

export function startActions(ctx: PaneCtx, pane: string): StartActions {
  return {
    chat: () => {
      if (!openScreen("/agents", "new")) navigate("/agents", { top: true });
    },
    // Replace the invoking tab. An untitled page starts with focus in its title editor.
    page: () => ctx.actions.createFromStart(pane, "", false),
    canvas: () => void ctx.actions.add(null, "canvas"),
    database: () => void ctx.actions.add(null, "database"),
    board: () => void ctx.actions.add(null, "kanban"),
    file: ctx.actions.newFile,
    folder: () => void ctx.actions.addFolder(null),
    pdf: () => ctx.actions.pickPdf(null),
    tutorial: ctx.actions.addTutorial,
    importMd: ctx.actions.importMd,
    importVault: ctx.actions.importVault,
    importNotion: ctx.actions.importNotion,
    openFolder: ctx.actions.openFolder,
    web: canWebTabs() ? () => ctx.navigation.pick(pane, webTabs.create(WEB_HOME), "replace") : undefined,
  };
}

/** One open page and its own top bar, editor and saving. With one pane it scrolls with the window, as before. */
export const NotePane = memo(function NotePane({ pane, noteId, tabs, ctx, focused, activePane, workbenchActive, multi, zoom, drawer, strip, plus }: {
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
  // The folder view can unmount while its next document is loading.
  const folderHistory = useRef<FolderHistory>({ ids: [], index: -1 });
  const paneRef = useRef<HTMLElement>(null);
  const { loaded, saver, edRef, rev, isNoteTab, queueSave, scheduleTitlePatch,
    loadError, loadingSlow, setRetryNonce } = usePaneDocument(ctx.documents, pane, noteId, workbenchActive);

  useEffect(() => {
    const onInvalidated = (event: Event) => {
      const ids = (event as CustomEvent<{ ids?: string[] }>).detail?.ids;
      if (!Array.isArray(ids)) return;
      for (const targetId of ids) {
        ctx.documents.evictNote(targetId);
        ctx.documents.primed.delete(targetId);
      }
    };
    const onDatabaseChanged = (event: Event) => {
      const detail = (event as CustomEvent<{ note?: Note; saving?: boolean; error?: string; missing?: boolean }>).detail;
      if (!detail?.note) return;
      const fresh = detail.note;
      if (detail.missing) {
        ctx.documents.evictNote(fresh.id);
        ctx.documents.primed.delete(fresh.id);
        return;
      }
      if (detail.saving || detail.error) return;
      if (ctx.documents.getCachedNote(fresh.id)) ctx.documents.cacheNote(fresh);
      ctx.documents.patchRow(fresh.id, {
        title: fresh.title,
        icon: fresh.icon,
        updated: fresh.updated,
        ...(fresh.local ? { local: fresh.local } : {}),
      });
    };
    window.addEventListener(DATABASE_INVALIDATED, onInvalidated);
    window.addEventListener(DATABASE_CHANGED, onDatabaseChanged);
    return () => {
      window.removeEventListener(DATABASE_INVALIDATED, onInvalidated);
      window.removeEventListener(DATABASE_CHANGED, onDatabaseChanged);
    };
  }, [ctx.documents]);

  const onPick = useCallback((oid: string) => ctx.navigation.pick(pane, oid), [ctx.navigation.pick, pane]);
  // What [[links]] in the editor see: the pages as they are now. A link opens in this pane.
  const links: NoteLinkOptions = useMemo(
    () => ({
      pages: (q: string): PageRef[] => {
        const all = ctx.documents.rows() ?? [];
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
        await ctx.actions.reload();
        return { id: n.id, title: n.title, icon: n.icon, path: "" };
      },
      open: (oid: string) => ctx.navigation.pick(pane, oid),
      titleOf: (oid: string) => {
        const n = ctx.documents.lookup(oid);
        return n ? display(n) : null;
      },
    }),
    [noteId, pane, ctx.navigation.pick, ctx.actions.reload],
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
          if (id) return ctx.navigation.pick(pane, id, newTab ? "new" : "replace");
          const dir = fsParent(noteId);
          const name = target.split("|")[0].split("#")[0].trim();
          toast(tr("notes.toast.missingFileLink", { name }), link.kind === "wiki" && dir && name && !name.includes("/") ? { action: { label: tr("notes.toast.createIt"), onClick: () => void ctx.actions.add(dir, "file", /\.[a-z0-9]+$/i.test(name) ? name : `${name}.md`) } } : undefined);
        },
        (e) => toast.error((e as Error).message),
      );
    },
    [noteId, pane, ctx.navigation.pick, ctx.actions.add],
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
    return ctx.navigation.registerScroll(pane, fn);
  }, [ctx.navigation.registerScroll, pane, phone, captureNow]);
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
  // Track in-pane navigation history (including the main Notebook start tab) so desktop < steps back cleanly.
  const paneHistoryRef = useRef<string[]>([]);
  const prevNoteIdRef = useRef<string | null>(noteId);
  const poppingHistoryRef = useRef(false);
  if (prevNoteIdRef.current !== noteId) {
    const prev = prevNoteIdRef.current;
    prevNoteIdRef.current = noteId;
    if (poppingHistoryRef.current) {
      poppingHistoryRef.current = false;
    } else if (prev && prev !== noteId) {
      const stack = paneHistoryRef.current;
      if (stack[stack.length - 1] !== prev) {
        stack.push(prev);
        if (stack.length > 50) stack.shift();
      }
    }
  }
  const canStepBack = !phone && (paneHistoryRef.current.length > 0 || (!!noteId && !isStartTab(noteId)));
  const back = phone
    ? () => navigate("/notes")
    : canStepBack
      ? () => {
          const prev = paneHistoryRef.current.pop();
          poppingHistoryRef.current = true;
          ctx.navigation.pick(pane, prev ?? newStartTab(), "replace");
        }
      : undefined;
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
  const homeNotebookCtx = useMemo(
    () => ({
      list: ctx.startList,
      onOpen: (oid: string, tab?: "replace" | "new" | "background") => ctx.navigation.pick(pane, oid, tab ?? "replace"),
      onPin: (oid: string, on: boolean) => ctx.actions.setPinned([oid], on),
    }),
    [ctx.startList, ctx.navigation.pick, ctx.actions.setPinned, pane],
  );
  return (
    <DatabaseWorkbenchActive.Provider value={workbenchActive}>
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
          onPointerDownCapture={() => ctx.navigation.focus(pane)}
          onFocusCapture={() => ctx.navigation.focus(pane)}
        >
          {pill && !(shown && shown.kind === "pdf") && !(shown && shown.kind === "canvas") && (
            <button key={zoom} type="button" className="pane-zoom-pill" onClick={() => ctx.navigation.zoom(pane, 0)} title={`${tr("notes.pane.resetZoomTooltip")} (Ctrl 0)`}>
              {fmtFixedPercent(zoom, 0)}
            </button>
          )}
          {isScreenTab(noteId) ? (
            <HomeNotebookContext.Provider value={homeNotebookCtx}>
              <ScreenPane id={noteId} focused={activePane} drawer={drawer} strip={strip} plus={plus} />
            </HomeNotebookContext.Provider>
          ) : isWebTab(noteId) ? (
            <WebPage
              key={noteId}
              id={noteId}
              zoom={zoom}
              onFocus={() => ctx.navigation.focus(pane)}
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
                tree={ctx.tree}
                phone={phone}
                autoFocus={workbenchActive && activePane}
                bar={fallbackTop}
                onOpen={(oid, tab) => ctx.navigation.pick(pane, oid, tab ?? "replace")}
                onCreate={(title, nt) => void ctx.actions.createFromStart(pane, title, nt)}
                onPin={(n, on) => void ctx.actions.setPinned([n.id], on)}
                actions={startActions(ctx, pane)}
              />
            ) : (
              <article className="note-page" data-note-loading={!list ? "" : undefined}>
                {fallbackTop}
                {list && <RetryNotebook reload={ctx.actions.reload} />}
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
                if (isFsId(shown.id)) return ctx.actions.renameNote(shown.id, title);
                ctx.documents.patchRow(shown.id, { title });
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
                ctx.documents.cacheNote(fresh);
                ctx.documents.patchRow(fresh.id, { title: fresh.title, icon: fresh.icon, updated: fresh.updated, ...(fresh.local ? { local: fresh.local } : {}) });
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
                if (isFsId(shown.id)) return ctx.actions.renameNote(shown.id, title);
                scheduleTitlePatch(shown.id, { title });
                queueSave(shown.id, { title });
              }}
              onPageTitle={(pageTitle) => {
                const row = ctx.documents.lookup(shown.id);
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
                ctx.documents.patchRow(shown.id, { title });
                queueSave(shown.id, { title });
              }}
              onScene={(scene) => queueSave(shown.id, { scene })}
            />
          ) : shown && isFolder(shown) ? (
            <FolderView
              folder={shown}
              kids={tree.get(shown.id) ?? []}
              all={list ?? []}
              tree={tree}
              history={folderHistory}
              onPick={(targetId, tab) => ctx.navigation.pick(pane, targetId, tab ?? "replace")}
              onPin={(targetId, on) => ctx.actions.setPinned([targetId], on)}
              onAddCanvas={() => void ctx.actions.add(shown.id, "canvas")}
              onAddDatabase={() => void ctx.actions.add(shown.id, "database")}
              onAddKanban={() => void ctx.actions.add(shown.id, "kanban")}
              onAdd={() => void ctx.actions.add(shown.id)}
              onAddMarkdown={shown.local ? () => void ctx.actions.add(shown.id, "file", "Untitled.md", true) : undefined}
              onAddFolder={() => void ctx.actions.addFolder(shown.id)}
              onMakePage={shown.local ? undefined : () => void ctx.actions.setKind(shown, "page")}
              path={diskPath(shown, list ?? [])}
              onOpenFolder={(fid) => ctx.actions.setOpen(fid, true)}
              onBack={back}
            />
          ) : shown ? (
            <PageView
              flushLecture={async () => {
                const saved = await saver.flush();
                if (!saved.ok || saver.has(shown.id)) throw new Error(tr("notes.lecture.pending"));
              }}
              key={shown.id}
              editorRef={edRef}
              note={shown}
              tree={tree}
              all={list ?? []}
              saveState={saver.state}
              onPick={onPick}
              onTitle={(title) => {
                if (isFsId(shown.id)) return ctx.actions.renameNote(shown.id, title);
                scheduleTitlePatch(shown.id, { title });
                queueSave(shown.id, { title });
              }}
              onPageTitle={(pageTitle) => {
                const row = ctx.documents.lookup(shown.id);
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
                ctx.documents.patchRow(shown.id, { icon });
                queueSave(shown.id, { icon });
              }}
              onLook={(look) => {
                // The page keeps its own copy of the look; the list icon may have changed in the sidebar since, so that part comes from the row.
                const row = ctx.documents.lookup(shown.id);
                const next: NoteLook = { ...look };
                if (row?.look?.showIcon) next.showIcon = true;
                else delete next.showIcon;
                ctx.documents.patchRow(shown.id, { look: next });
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
    </DatabaseWorkbenchActive.Provider>
  );
});
