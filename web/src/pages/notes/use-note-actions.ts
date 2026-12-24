import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { useI18n } from "@/lib/i18n";
import { api, isFsId, type Note, type NoteLook, type NoteSummary } from "@/lib/api";
import { navigate } from "@/lib/router";
import { copyPath, diskPath, fsParent } from "@/components/local-files";
import { setNotesPagesOpen } from "@/lib/sidebar-slot";
import { startShortcut } from "@/components/note-start";
import { type Placement } from "@/components/note-tree-drag";
import { renameTab } from "@/lib/note-layout";
import { tabScroll } from "@/lib/tab-scroll";
import { buildCrumbs, canOpenSplit, display, isFile, isFolder, isKanban, isWeb, OPEN_KEY } from "./helpers";
import { type MenuEntry, type RenameProps, type SelectProps } from "./tree";
import type { createNoteCache } from "./note-cache";
import type { NotebookTree } from "./use-notebook-tree";
import type { WorkspaceLayout, WorkspaceNavigation } from "./use-workspace-layout";

export function useNoteActions(
  workspace: WorkspaceLayout,
  notebook: NotebookTree,
  navigation: WorkspaceNavigation,
  { primed, patchCache, evictNote, bumpNote, pickPdf, canShare, setSharing }: {
    primed: Map<string, Note>;
    patchCache: ReturnType<typeof createNoteCache>["patchCache"];
    evictNote(id: string): void;
    bumpNote(id: string): void;
    pickPdf(parentId: string | null): void;
    canShare: boolean;
    setSharing(id: string): void;
  },
) {
  const { t: tr, fmtNumber } = useI18n();
  const { phone, id, current, layoutRef, setLayout, captureAllScrolls, writes, activeRef } = workspace;
  const { pick, pickIn, closeGone, openSide } = navigation;
  const { list, listRef, byId, tree, flatRowsRef, siblingIndex, setOpen, setOpenSet, patchRow,
    reload, reloadMarked, replaceDiskRow, lookup } = notebook;
  const ready = useCallback((ids: string[]) => writes.ready(ids, (id) => lookup(id)?.parentId), [writes, lookup]);
  // Starting or stopping Sync for a folder on this computer.
  const [syncAsk, setSyncAsk] = useState<{ kind: "on" | "off"; id: string; name: string } | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newDatabaseIn, setNewDatabaseIn] = useState<string | null>();
  const [newFileIn, setNewFileIn] = useState<string | null | undefined>(undefined);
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
      done: async (rid, t) => {
        setRenaming(null);
        if (t === null) return;
        const title = t.trim();
        const old = listRef.current?.find((x) => x.id === rid);
        if (!old || title === old.title) return;
        try {
          if (isFsId(rid)) {
            if (!(await ready([rid]))) return;
            const n = await api.updateNote(rid, { title });
            primed.set(n.id, n);
            replaceDiskRow(rid, n);
            diskMoved(rid, n.id);
            await reload();
            return;
          }
          if (!(await writes.ready([rid]))) return;
          patchRow(rid, { title });
          patchCache(rid, { title });
          const n = await api.updateNote(rid, { title });
          patchCache(rid, { title: n.title, updated: n.updated });
        } catch (e) {
          toast.error((e as Error).message);
          if (!isFsId(rid)) {
            patchRow(rid, { title: old.title });
            patchCache(rid, { title: old.title });
          } else void reload().catch((err) => toast.error((err as Error).message));
        }
      },
    }),
    [renaming, patchRow, patchCache, writes, ready, diskMoved, replaceDiskRow, reload, primed],
  );
  const setKind = useCallback(
    async (n: NoteSummary, kind: "page" | "folder") => {
      try {
        if (!(await writes.ready([n.id]))) return;
        await api.updateNote(n.id, { kind });
        await reload();
        bumpNote(n.id);
        if (kind === "page") navigate(`/notes?id=${encodeURIComponent(n.id)}`);
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    [writes, reload, bumpNote],
  );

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
    // A file on this computer goes to its folder's trash, once you've said yes.
    if (n.local) return void setTrashAsk({ items: [n], open: true });
    if (!(await ready([n.id]))) return;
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
      if (!(await ready([n.id]))) return;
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
    if (!(await writes.ready([n.id]))) return;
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
      const targets = items.map((it) => diskAlias.get(it.id) ?? it.id);
      if (!(await ready(targets))) throw new Error(tr("notes.toast.saveFailed", { error: tr("market.error.requestFailed") }));
      // Files on this computer move on disk, into another folder there, and take the place they were dropped at
      // (the folder remembers the order; a disk has none).
      if (items.some((it) => isFsId(it.id) || isFsId(it.parentId))) {
        // Between the collection and a folder on this computer, either way: notes become files, files become notes.
        // Nothing is deleted: the notes wait in the Archive, the files in their folder's trash.
        if (!items.every((it) => isFsId(it.id) && isFsId(it.parentId))) {
          const toDisk = items.every((it) => !isFsId(it.id) && isFsId(it.parentId));
          const toNotes = items.every((it) => isFsId(it.id) && !isFsId(it.parentId));
          if (!toDisk && !toNotes) throw new Error(tr("notes.toast.moveMixedError"));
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
    [reload, ready, diskMoved, diskAlias],
  );
  // Files on this computer leaving for their folder's trash: asked first. Then their tabs close (a pane left with
  // none shows the start page), and Undo puts them back.
  // (What was asked stays while the dialog fades out, so its words don't change under it.)
  const [trashAsk, setTrashAsk] = useState<{ items: NoteSummary[]; open: boolean } | null>(null);
  const trashNow = async (items: NoteSummary[]) => {
    if (!(await ready(items.map((n) => n.id)))) return;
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
        action: { label: tr("notes.common.undo"), onClick: () => void Promise.all(gone.map((n) => api.restoreFromTrash(n.id, where.get(n.id)!))).catch((e) => void toast.error((e as Error).message)).then(reload).catch(() => {}) },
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
    if (!(await ready(items.map((n) => n.id)))) return;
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
    if (!(await ready(ids))) return;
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
        action: { label: tr("notes.common.undo"), onClick: async () => void (await Promise.all(ids.map((id) => (trashed.has(id) ? api.restoreFromTrash(id, trashed.get(id)!) : isFsId(id) ? null : api.setNoteArchived(id, false)))).catch((e) => toast.error((e as Error).message)), await reload().catch(() => {})) },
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
    if (!(await writes.ready([n.id]))) return;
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
      // Usually offline, where reading the list again fails too.
      await reload().catch(() => {});
    }
  };

  const closeFolder = async (n: NoteSummary) => {
    try {
      if (!(await ready([n.id]))) return;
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
    const shareItem: MenuEntry[] = canShare ? [{ label: tr("notes.menu.share"), onSelect: () => setSharing(n.id) }] : [];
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
  // The phone's sheets call the latest of these from callbacks that outlive a render.
  const phoneRef = useRef({ archive, askDelete, place, rename });
  phoneRef.current = { archive, askDelete, place, rename };
  const phoneActions = useMemo(() => ({
    archive: (n: NoteSummary) => void phoneRef.current.archive(n).catch((e) => toast.error((e as Error).message)),
    askDelete: (nid: string) => phoneRef.current.askDelete([nid]),
    move: async (nid: string, parentId: string | null) => {
      try {
        await phoneRef.current.place([{ id: nid, parentId }]);
      } catch (e) {
        toast.error((e as Error).message);
      }
    },
    rename: async (nid: string, title: string) => phoneRef.current.rename.done(nid, title),
  }), []);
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


  return {
    add, addFolder, addTutorial, rename, setKind, setPinned, createFromStart, sel, stableMenuItems,
    place, selected: () => pickedRef.current(), trashAsk, setTrashAsk, trashNow, deleteAsk, setDeleteAsk,
    deleteNow, syncAsk, setSyncAsk, tutorialAsk, setTutorialAsk, newDatabaseIn, setNewDatabaseIn, newFileIn, setNewFileIn,
    phoneActions,
  };
}
