import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { toast } from "sonner";
import { ChevronsRight, Code2, Database, FileCode2, FilePlus2, FolderInput, FolderPlus, PenTool, Plus, SquareKanban } from "lucide-react";
import { t as tr, useI18n } from "@/lib/i18n";
import { api, isFsId, type Note, type NoteSummary } from "@/lib/api";
import { navigate } from "@/lib/router";
import { usePhone } from "@/lib/phone";
import { setPhoneNavDir, takePhoneNavDir } from "@/lib/phone-nav";
import { PhoneNotebook } from "@/components/phone-notebook";
import { NameSheet, type CreateKind } from "@/components/phone-notebook-sheets";
import "@/components/phone-notebook-ask-rework.css";
import "@/components/phone-notebook-parity.css";
import { requestLecture } from "@/components/lecture-host";
import { clearLatestBoard } from "@/editor/kanban-board";
import { NotionImportDialog } from "@/components/notion-import-dialog";
import { CreateDatabaseDialog, starterDocument } from "@/editor/database/setup";
import { dt } from "@/editor/database/shared";
import { STARTERS, type DatabaseStarter } from "../../../src/core/database.ts";
import { uploadPdf } from "@/editor/note-embed";
import { FolderSyncDialog, OpenFolderDialog } from "@/components/local-files";
import { isTextFile } from "../../../src/core/text-files.ts";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuSeparator, ContextMenuTrigger } from "@/components/ui/context-menu";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Action } from "@/components/ui/workspace";
import { cn } from "@/lib/utils";
import { ShareCtx, ShareDialog, ShareInvites, useShareStatus, type ShareCtxValue } from "@/components/note-share";
import { openPresence, usePresencePoll } from "@/lib/presence";
import { shareApi } from "@/lib/share";
import { registerNotesActions, setNotesPagesOpen, toggleSidebarDrawer, useDockedDrawer, useNotesSlot } from "@/lib/sidebar-slot";
import { computeNotebookStatus, setNotebookStatus } from "@/lib/workbench-status";
import { shouldShowPaneTabs } from "@/lib/workbench-nav";
import { FirstNote, newStartTab } from "@/components/note-start";
import { openScreen } from "@/lib/screen-tabs";
import { useNoteTreeDrag } from "@/components/note-tree-drag";
import { WebLayer, canWebTabs, isWebTab } from "@/lib/web-tabs";
import { closeTab as closeLayoutTab, count, findPane, openIn, panes, paneZoom, rects, setRatio, type Layout } from "@/lib/note-layout";
import { tabScroll } from "@/lib/tab-scroll";
import { display, isFolder, OPEN_KEY } from "./notes/helpers";
import { NotebookDrawer } from "./notes/notebook-drawer";
import { VirtualTreeList } from "./notes/tree";
import { NoteTabs } from "./notes/note-tabs";
import { NewFileDialog } from "./notes/views";
import { createNoteCache } from "./notes/note-cache";
import { NotePane, RetryNotebook, startActions, type PaneCtx } from "./notes/note-pane";
import { notebookWrites } from "./notes/use-note-saver";
import { useWorkspaceLayout, useWorkspaceNavigation } from "./notes/use-workspace-layout";
import { useNotebookTree } from "./notes/use-notebook-tree";
import { useNoteActions } from "./notes/use-note-actions";
import { useTabDrag } from "./notes/use-tab-drag";
import { useTabMenus } from "./notes/use-tab-menus";
import { useWorkspaceZoom } from "./notes/use-workspace-zoom";
import { useNotebookView } from "./notes/use-notebook-view";
import { PhoneMenuCtx, PhoneNoteMenu, type PhoneMenuActions } from "./notes/phone-note-menu";

export { titleHint } from "./notes/views";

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

/** Leaf subscriber keeping Notebook's open-document count synced independently for the sidebar badge. */
function NotebookStatusSync({ layout }: { layout: Layout }) {
  useEffect(() => {
    setNotebookStatus(computeNotebookStatus(layout));
  }, [layout]);
  return null;
}

export function DraftRecovery() {
  const pages = useSyncExternalStore(notebookWrites.subscribe, notebookWrites.failedDetachedDrafts);
  const { detachedEditorDrafts } = notebookWrites;
  const embedded = useSyncExternalStore(detachedEditorDrafts.subscribe, detachedEditorDrafts.getSnapshot);
  const drafts = [...pages, ...embedded];
  if (!drafts.length) return null;

  async function copy(draft: typeof drafts[number]) {
    try {
      await navigator.clipboard.writeText(await draft.copyText());
      toast.success(tr("settings.common.copied"));
    } catch (error) {
      toast.error(tr("settings.common.copyFailed"), { description: String(error) });
    }
  }

  return (
    <div className="max-h-[40dvh] divide-y overflow-y-auto border-b bg-muted/50 text-sm text-foreground" data-draft-recovery>
      {drafts.map((draft) => {
        const portal = "kind" in draft ? draft : null;
        const saveLabel = portal?.kind === "web" ? tr("notes.editor.portal.saveDraft")
          : tr("editor.common.save") + " · " + (portal?.kind === "canvas" ? tr("notes.menu.newCanvas") : tr("notes.menu.newKanban"));
        return (
          <div key={(portal?.kind ?? "page") + ":" + draft.id} role="group" aria-label={draft.title} className="flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-2">
            <div role="status" className="min-w-0 flex-1 basis-56 wrap-anywhere">
              <strong className="font-medium">{draft.title}</strong>
              <p className="text-muted-foreground">{tr("notes.view.saveError", { error: draft.error })}</p>
            </div>
            {(!portal || portal.retry) && (
              <Action variant="outline" disabled={portal?.busy} onClick={() => void (portal ? portal.retry?.() : notebookWrites.flushTarget(draft.id))}>{tr("notes.database.retry")}</Action>
            )}
            <Action variant="ghost" onClick={() => void copy(draft)}>{portal ? tr("notes.editor.portal.copyDraft") : tr("notes.database.copy")}</Action>
            {portal && (
              <Action variant="outline" disabled={portal.busy} className="h-auto max-w-full whitespace-normal py-2"
                onClick={() => void portal.save().catch(error => toast.error(tr("notes.save.error"), { description: String(error) }))}>{saveLabel}</Action>
            )}
            <AlertDialog>
              <AlertDialogTrigger asChild><Action variant="ghost" disabled={portal?.busy}>{portal ? tr("notes.editor.portal.discardDraft") : tr("editor.common.discard")}</Action></AlertDialogTrigger>
              <AlertDialogContent>
                <AlertDialogHeader>
                  <AlertDialogTitle>{tr("compose.discard")}</AlertDialogTitle>
                  <AlertDialogDescription className="wrap-anywhere">{draft.title}</AlertDialogDescription>
                </AlertDialogHeader>
                <AlertDialogFooter>
                  <AlertDialogCancel>{tr("notes.common.cancel")}</AlertDialogCancel>
                  <AlertDialogAction variant="destructive" disabled={portal?.busy} onClick={() => portal ? portal.discard() : notebookWrites.discardFailed(draft.id)}>{tr("compose.discardAction")}</AlertDialogAction>
                </AlertDialogFooter>
              </AlertDialogContent>
            </AlertDialog>
          </div>
        );
      })}
    </div>
  );
}

export function NotesPage({
  id,
  active = true,
}: {
  id: string | null;
  active?: boolean;
}) {
  const { t: tr, fmtNumber } = useI18n();
  const phone = usePhone();
  const slot = useNotesSlot();
  const dockedDrawer = useDockedDrawer();
  const hasTreeDemand = active || (!phone && !!slot);
  useEffect(() => notebookWrites.mount(), []);
  const workspace = useWorkspaceLayout(id, active, phone, notebookWrites);
  const { layout, current, multi, setLayout, registerScroll } = workspace;
  const notebook = useNotebookTree(workspace, hasTreeDemand);
  const { dbList, list, listRef, startList, tree, byId, flatRows, open, setOpen, setOpenSet, diskOk, reload, patchRow } = notebook;
  const [folderDialog, setFolderDialog] = useState(false);
  const [notionOpen, setNotionOpen] = useState(false);
  // A note just made, handed to the pane that opens it so it shows without a reload.
  const primed = useRef(new Map<string, Note>()).current;
  const [{ getCachedNote, cacheNote, patchCache, evictNote }] = useState(() => createNoteCache(clearLatestBoard));
  // Bumping a note's number makes the pane showing it read it again (it turned into a folder or a page).
  const [bumps, setBumps] = useState<Record<string, number>>({});
  const bumpNote = useCallback((nid: string) => {
    evictNote(nid);
    setBumps((b) => ({ ...b, [nid]: (b[nid] ?? 0) + 1 }));
  }, [evictNote]);
  const navigation = useWorkspaceNavigation(workspace, notebook, syncNotebookUrl, evictNote);
  const { stablePickTree, pickIn, newTab, closeTabIn } = navigation;
  const drag = useTabDrag(workspace, notebook);
  const { tabDrag, lastDropZoneRef, lastDropLineRef, dragEnded, area, startTabDrag, startResize, outside } = drag;
  const { groupActs, iconActs, tabMenu } = useTabMenus(workspace, navigation, drag);
  const zoomPane = useWorkspaceZoom(workspace, notebook, navigation);
  useNotebookView(workspace, notebook, navigation);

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

  const openShared = !!current && !!shareBy.get(current);
  const people = usePresencePoll(current, openShared);
  useEffect(() => openPresence(openShared ? current : null), [current, openShared]);
  useEffect(() => setTogether(people.some((p) => p.here)), [people]);
  const shareCtx: ShareCtxValue = useMemo(
    () => ({ available: share.available, status: share.status, shareOf: (nid) => shareBy.get(nid), open: setSharing, people }),
    [shareBy, share.available, share.status, people],
  );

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
  const pickPdf = useCallback((parentId: string | null) => {
    pdfParent.current = parentId;
    pdfInput.current?.click();
  }, []);

  const {
    add, addFolder, addTutorial, rename, setKind, setPinned, createFromStart, sel, stableMenuItems,
    place, selected, trashAsk, setTrashAsk, trashNow, deleteAsk, setDeleteAsk, deleteNow, syncAsk, setSyncAsk,
    tutorialAsk, setTutorialAsk, newDatabaseIn, setNewDatabaseIn, newFileIn, setNewFileIn, phoneActions,
  } = useNoteActions(workspace, notebook, navigation, {
    primed, patchCache, evictNote, bumpNote, pickPdf, canShare: share.available, setSharing,
  });
  const dnd = useNoteTreeDrag({ list, tree, open, setOpen, place, selected, outside });

  // Phones: what Create, Record lecture and the "…" sheets do.
  const [naming, setNaming] = useState<{ kind: "folder" | "database" | "kanban"; parentId: string | null; from?: string; open: boolean } | null>(null);
  const [starter, setStarter] = useState<DatabaseStarter>("blank");
  const [held, setHeld] = useState<{ note: NoteSummary; open: boolean } | null>(null);
  const createOnPhone = useCallback(async (kind: CreateKind, parentId: string | null, from?: string) => {
    if (kind === "folder" || kind === "database" || kind === "kanban") {
      setStarter("blank");
      return setNaming({ kind, parentId, from, open: true });
    }
    if (kind === "pdf") return pickPdf(parentId);
    if (kind === "import") return fileInput.current?.click();
    setPhoneNavDir("push");
    if (kind !== "lecture") return add(parentId, kind);
    try {
      const n = await api.createNote({ title: "", parentId, kind: "page" });
      if (parentId) setOpen(parentId, true);
      await reload();
      primed.set(n.id, n);
      requestLecture(n.id);
      navigate(`/notes?id=${encodeURIComponent(n.id)}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  }, [add, pickPdf, primed, reload, setOpen]);
  const makeNamed = async (title: string): Promise<boolean> => {
    if (!naming) return false;
    const { kind, parentId, from } = naming;
    try {
      const n = await api.createNote({ kind, title, parentId, ...(kind === "database" ? { database: starterDocument(starter), unique: true } : {}) });
      if (parentId) setOpen(parentId, true);
      // The untouched Untitled page this was started from has nothing in it. It goes to the Archive.
      const blank = from ? listRef.current?.find((x) => x.id === from) : undefined;
      const left = !!blank && !blank.local && !blank.title.trim() && blank.empty && (await notebookWrites.ready([blank.id]).catch(() => false));
      if (left) await api.setNoteArchived(blank.id, true).catch(() => {});
      await reload();
      if (kind === "folder") return true;
      primed.set(n.id, n);
      setPhoneNavDir("push");
      navigate(`/notes?id=${encodeURIComponent(n.id)}`, { replace: left });
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
  const openOnPhone = useCallback((oid: string) => {
    if (isFsId(oid) && isFolder(listRef.current?.find((n) => n.id === oid) ?? { kind: "page" })) setOpen(oid, true);
    setPhoneNavDir("push");
    navigate(`/notes?id=${encodeURIComponent(oid)}`);
  }, [listRef, setOpen]);
  const holdOnPhone = useCallback((note: NoteSummary) => setHeld({ note, open: true }), []);
  const setKindRef = useRef(setKind);
  setKindRef.current = setKind;
  const setPinnedRef = useRef(setPinned);
  setPinnedRef.current = setPinned;
  const phoneMenu = useMemo<PhoneMenuActions>(() => ({
    ...phoneActions,
    list: startList ?? [],
    canShare: share.available,
    share: setSharing,
    setPinned: (ids, on) => setPinnedRef.current(ids, on),
    makePage: (n) => void setKindRef.current(n, "page"),
  }), [phoneActions, startList, share.available]);

  const beforeImport = async () => {
    const results = await notebookWrites.flushAll();
    for (const result of results.values()) {
      if (!result.ok) throw result.status === "failed" ? result.error : new Error(tr("market.error.requestFailed"));
    }
  };
  const runImport = async (files: FileList | null) => {
    if (!files?.length) return;
    const t = toast.loading(tr("notes.import.loading"));
    try {
      await beforeImport();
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
      <input ref={folderInput} type="file" className="hidden" {...{ webkitdirectory: "", directory: "" }} multiple onChange={(e) => void runImport(e.target.files).finally(() => (e.target.value = ""))} />
      <input ref={fileInput} type="file" className="hidden" accept=".md,.markdown,text/markdown,.excalidraw,.json,.pdf,application/pdf,.py,.tex,.bib,.sty,.cls,.js,.ts,.tsx,.jsx,.c,.h,.cpp,.hpp,.java,.go,.rs,.m,.r,.jl,.sh,.sql,.yaml,.yml,.toml,.txt,.csv,.html,.css" multiple onChange={(e) => void runImport(e.target.files).finally(() => (e.target.value = ""))} />
      <input ref={pdfInput} type="file" className="hidden" accept=".pdf,application/pdf" multiple onChange={(e) => void addPdfs(e.target.files, pdfParent.current).finally(() => (e.target.value = ""))} />
    </>
  );
  const stableAddInside = useCallback((p: string) => void add(p), [add]);
  const sidebarTree = inSidebar && createPortal(
    <NotebookDrawer list={startList} rows={flatRows} invites={invites} local={!!diskOk}
      current={active ? current : null} dnd={dnd} rename={rename} sel={sel} onToggleOpen={setOpen}
      onPick={stablePickTree} onAdd={stableAddInside} menuItems={stableMenuItems} />,
    slot!,
  );

  const renameDoneRef = useRef(rename.done);
  renameDoneRef.current = rename.done;
  const renameNote = useCallback((rid: string, title: string) => renameDoneRef.current(rid, title), []);
  const handleMissing = useCallback(
    (pane: string, nid: string) => {
      tabScroll.clear(pane, nid);
      if (phone) return navigate("/notes", { replace: true });
      setLayout((l) =>
        count(l.root) === 1 && (findPane(l.root, pane)?.tabs.length ?? 0) <= 1
          ? openIn(l, pane, newStartTab(), "replace")
          : closeLayoutTab(l, pane, nid),
      );
    },
    [phone, setLayout],
  );
  const importVault = useCallback(() => folderInput.current?.click(), []);
  const importNotion = useCallback(() => setNotionOpen(true), []);
  const openFolder = useMemo(() => (diskOk ? () => setFolderDialog(true) : undefined), [diskOk]);
  const importMd = useCallback(() => fileInput.current?.click(), []);
  const newFileAction = useCallback(() => setNewFileIn(null), [setNewFileIn]);

  const ctxDocuments = useMemo(
    () => ({
      writes: notebookWrites,
      lookup: notebook.lookup,
      rows: notebook.rows,
      primed,
      getCachedNote,
      cacheNote,
      patchCache,
      evictNote,
      bumps,
      patchRow,
      missing: handleMissing,
    }),
    [notebook.lookup, notebook.rows, primed, getCachedNote, cacheNote, patchCache, evictNote, bumps, patchRow, handleMissing],
  );
  const ctxNavigation = useMemo(
    () => ({ pick: pickIn, focus: navigation.focusPane, zoom: zoomPane, registerScroll }),
    [pickIn, navigation.focusPane, zoomPane, registerScroll],
  );
  const ctxActions = useMemo(
    () => ({
      renameNote,
      add,
      addFolder,
      setKind,
      setOpen,
      reload,
      importVault,
      importNotion,
      openFolder,
      addTutorial: () => setTutorialAsk(true),
      importMd,
      pickPdf,
      newFile: newFileAction,
      setPinned,
      createFromStart,
      createOnPhone,
      holdOnPhone,
      openOnPhone,
    }),
    [createOnPhone, holdOnPhone, openOnPhone, renameNote, add, addFolder, setKind, setOpen, reload, importVault, importNotion, openFolder, setTutorialAsk, importMd, pickPdf, newFileAction, setPinned, createFromStart],
  );
  const ctx: PaneCtx = useMemo(
    () => ({ phone, list, startList, byId, tree, documents: ctxDocuments, navigation: ctxNavigation, actions: ctxActions }),
    [phone, list, startList, byId, tree, ctxDocuments, ctxNavigation, ctxActions],
  );

  const allPanes = useMemo(() => panes(layout.root), [layout.root]);
  const shownPanes = useMemo(
    () => (phone ? [{ k: "pane" as const, id: "phone", tabs: id ? [id] : [], active: id }] : allPanes),
    [phone, id, allPanes],
  );
  const geo = useMemo(() => (multi ? rects(layout.root) : null), [multi, layout.root]);
  const webTabIds = useMemo(() => allPanes.flatMap((p) => p.tabs).filter(isWebTab), [allPanes]);
  const sharingNote = sharing ? byId.get(sharing) : undefined;
  const phoneViewKey = showPage ? `page:${id ?? ""}` : "list";
  const phoneNavRef = useRef<{ key: string; dir: "push" | "pop" | null }>({ key: phoneViewKey, dir: null });
  if (phone && phoneNavRef.current.key !== phoneViewKey) {
    phoneNavRef.current = { key: phoneViewKey, dir: takePhoneNavDir() };
  }
  const phoneNavDir = phone ? phoneNavRef.current.dir : null;
  return (
    <ShareCtx.Provider value={shareCtx}>
    <PhoneMenuCtx.Provider value={phone ? phoneMenu : null}>
    {active && <DraftRecovery />}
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
        <NotionImportDialog notes={dbList ?? []} onClose={() => setNotionOpen(false)} beforeImport={beforeImport}
          onImported={async (root, parent) => {
            setNotionOpen(false);
            if (parent) setOpen(parent, true);
            setOpen(root, true);
            await reload();
            navigate(`/notes?id=${encodeURIComponent(root)}`);
          }} />
      )}
      {phone && (
        <NameSheet
          open={!!naming?.open}
          title={tr(naming?.kind === "database" ? "notes.menu.newDatabase" : naming?.kind === "kanban" ? "notes.editor.kanban.tabNew" : "notes.menu.newFolder")}
          placeholder={tr(naming?.kind === "database" ? "notes.untitled.database" : naming?.kind === "kanban" ? "notes.untitled.kanban" : "notes.untitled.folder")}
          action={tr("notes.newFile.create")}
          onClose={() => setNaming((n) => n && { ...n, open: false })}
          onSubmit={makeNamed}
        >
          {naming?.kind === "database" && (
            <div className="pn-form-field" role="group" aria-label={tr("decks.starter.title")}>
              <span className="pn-form-label">{tr("decks.starter.title")}</span>
              <div className="pn-form-chips">
                {STARTERS.map((s) => <button key={s} type="button" aria-pressed={starter === s} onClick={() => setStarter(s)}>{dt(`starter.${s}`)}</button>)}
              </div>
            </div>
          )}
        </NameSheet>
      )}
      {phone && held && (
        <PhoneNoteMenu key={held.note.id} note={held.note} open={held.open} onClose={() => setHeld((h) => h && { ...h, open: false })} onOpen={held.note.id === id ? undefined : () => openOnPhone(held.note.id)} />
      )}
      {newDatabaseIn !== undefined && !phone && <CreateDatabaseDialog parentId={newDatabaseIn} onClose={() => setNewDatabaseIn(undefined)}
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
      {!phone && showTree && startList?.length === 0 && <FirstNote bar={invites} actions={startActions(ctx, "phone")} />}
      {showTree && phone && (!list || !!startList) && (
        <div key="phone-notebook-list" className={phoneNavDir === "pop" ? "m-nav-pop w-full" : "w-full"}>
          <PhoneNotebook
            list={startList}
            top={top}
            tree={tree}
            notice={invites}
            onOpen={openOnPhone}
            onCreate={(kind) => void createOnPhone(kind, null)}
            onHold={holdOnPhone}
            onPin={(n, on) => void setPinned([n.id], on)}
            onExamples={() => setTutorialAsk(true)}
          />
        </div>
      )}
      {showTree && !phone && !!startList?.length && (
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
        <div
          key={phone ? (id ?? "phone-empty") : "desktop-split"}
          ref={area}
          className={cn(
            "notes-split",
            multi && "is-multi",
            phone && (phoneNavDir === "pop" ? "m-nav-pop" : phoneNavDir === "push" ? "m-nav-push" : ""),
          )}
          data-panes={shownPanes.length}
        >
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
    </PhoneMenuCtx.Provider>
    </ShareCtx.Provider>
  );
}
