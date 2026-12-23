import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { isLocal } from "@/lib/transport";
import { REMOTE_AGENT_EVENT, remoteAgentNow } from "@/lib/remote-agent";
import { SYNC_RECEIVED_EVENT } from "@/lib/sync";
import { t as tr } from "@/lib/i18n";
import { api, isFsId, type FolderStamps, type NoteSummary } from "@/lib/api";
import { fsAncestors, fsParent } from "@/components/local-files";
import { isStartTab } from "@/components/note-start";
import { isChatTab } from "@/lib/agent-dock";
import { isScreenTab } from "@/lib/screen-tabs";
import { isWebTab } from "@/lib/web-tabs";
import { panes } from "@/lib/note-layout";
import { buildCrumbs, buildSiblingIndex, buildTree, diskRows, flattenTree, loadOpenSet, OPEN_KEY, stampsDiffer, type Disk } from "./helpers";
import type { WorkspaceLayout } from "./use-workspace-layout";

/** The page whose place in the tree was last shown; kept outside the screen so coming back doesn't unfold it again. */
let revealedPage: string | null = null;

export function useNotebookTree(workspace: WorkspaceLayout, hasTreeDemand: boolean) {
  const { active, phone, id, layout, current } = workspace;
  const [dbList, setList] = useState<NoteSummary[] | null>(null);
  // Folders on this computer, open in the Notebook: their own rows, and what's inside each folder that was listed.
  // They sit in the same list as the collection's notes, under the last of them.
  const [disk, setDisk] = useState<Disk>({ roots: [], dirs: {} });
  const diskRef = useRef(disk);
  diskRef.current = disk;
  const [diskOk, setDiskOk] = useState<boolean | null>(() => isLocal() ? false : null);
  const list = useMemo(() => (dbList ? [...dbList, ...diskRows(disk)] : null), [dbList, disk]);
  const [open, setOpenSet] = useState<Set<string>>(loadOpenSet);
  const openRef = useRef(open);
  openRef.current = open;
  const tree = useMemo(() => buildTree(list ?? []), [list]);
  const siblingIndex = useMemo(() => buildSiblingIndex(tree), [tree]);
  const flatRows = useMemo(() => flattenTree(tree, open), [tree, open]);
  const flatRowsRef = useRef(flatRows);
  flatRowsRef.current = flatRows;
  const hasTreeDemandRef = useRef(hasTreeDemand);
  hasTreeDemandRef.current = hasTreeDemand;
  const listRef = useRef(list);
  listRef.current = list;
  const byId = useMemo(() => new Map((list ?? []).map((n) => [n.id, n])), [list]);
  const byIdRef = useRef(byId);
  byIdRef.current = byId;
  const setOpen = useCallback((oid: string, on: boolean) => {
    setOpenSet((s) => {
      const next = new Set(s);
      if (on) next.add(oid);
      else next.delete(oid);
      localStorage.setItem(OPEN_KEY, JSON.stringify([...next]));
      return next;
    });
  }, []);

  // Files of folders on this computer that are pinned or were opened lately. The tree only knows the folders that
  // are unfolded, so the start page gets these from the server: a pinned file shows there whether or not its
  // folder is listed.
  const [marked, setMarked] = useState<NoteSummary[]>([]);
  const markedSeq = useRef(0);
  const hasFolderHost = () => !isLocal() || !!remoteAgentNow().url;
  const reloadMarked = useCallback(async () => {
    if (!hasFolderHost()) return;
    const seq = ++markedSeq.current;
    const [pinned, recent] = await Promise.all([api.pinnedNotes(), api.recentNotes(36)]);
    if (seq !== markedSeq.current) return;
    const seen = new Set<string>();
    setMarked([...pinned, ...recent].filter((n) => isFsId(n.id) && !seen.has(n.id) && !!seen.add(n.id)));
  }, []);
  // Which folders on disk the tree lists; worked out further down, from what's unfolded and what's open in tabs.
  const diskNeed = useRef<string[]>([]);
  const diskStamps = useRef<FolderStamps | null>(null);
  const heldSeen = useRef(new Set<string>());
  const diskSeq = useRef(0);
  const diskReloadInFlight = useRef<Promise<void> | null>(null);
  const reloadDisk = useCallback(async (extra: string[] = []) => {
    // Standalone web/mobile builds have no disk unless a remote host is connected.
    if (!hasFolderHost()) {
      setDisk({ roots: [], dirs: {} });
      return;
    }
    if (!extra.length && diskReloadInFlight.current) return diskReloadInFlight.current;
    const run = (async () => {
      const seq = ++diskSeq.current;
      const want = extra.length ? [...new Set([...diskNeed.current, ...extra])].sort() : diskNeed.current;
      const r = await api.folderEntries(want);
      if (seq !== diskSeq.current) return;
      diskStamps.current = r.stamps;
      setDiskOk(isLocal() ? false : r.available);
      setDisk({ roots: r.roots, dirs: Object.fromEntries(Object.entries(r.dirs).filter((e): e is [string, NoteSummary[]] => !!e[1])) });
      void reloadMarked().catch(() => {});
    })();
    diskReloadInFlight.current = run;
    try {
      await run;
    } finally {
      if (diskReloadInFlight.current === run) diskReloadInFlight.current = null;
    }
  }, [reloadMarked]);
  const listSeq = useRef(0);
  const reloadInFlight = useRef<Promise<void> | null>(null);
  const reloadFor = useCallback(async (target?: string) => {
    if (!target && reloadInFlight.current) return reloadInFlight.current;
    const run = (async () => {
      const seq = ++listSeq.current;
      const dirs = target && isFsId(target) ? fsAncestors(target) : [];
      const [notes] = await Promise.all([api.notes(), reloadDisk(dirs).catch(() => {})]);
      // A chat tab belongs to Etudex, never to the notebook tree or its start-page count.
      if (seq !== listSeq.current) return;
      setList(notes.filter((n) => !isChatTab(n.id)));
    })();
    reloadInFlight.current = run;
    try {
      await run;
    } finally {
      if (reloadInFlight.current === run) reloadInFlight.current = null;
    }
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
    window.addEventListener(SYNC_RECEIVED_EVENT, h);
    const onRemoteHost = () => {
      if (hasTreeDemandRef.current) void reloadDisk().catch(() => {});
      else dirtyWhileBackground.current = true;
    };
    window.addEventListener(REMOTE_AGENT_EVENT, onRemoteHost);
    return () => {
      window.removeEventListener("etude:notes-changed", h);
      window.removeEventListener(SYNC_RECEIVED_EVENT, h);
      window.removeEventListener(REMOTE_AGENT_EVENT, onRemoteHost);
    };
  }, [reload, reloadDisk]);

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
  const replaceDiskRow = useCallback((id: string, note: NoteSummary) => {
    const swap = (rows: NoteSummary[]) => rows.some((x) => x.id === id) ? rows.map((x) => x.id === id ? note : x) : rows;
    setDisk((d) => ({ roots: swap(d.roots), dirs: Object.fromEntries(Object.entries(d.dirs).map(([k, v]) => [k, swap(v)])) }));
    setMarked(swap);
  }, []);
  // What the start page shows cards for: the tree's rows, and the pinned and lately opened files it doesn't list.
  const startList = useMemo(() => {
    if (!list || (!list.length && diskOk === null)) return null;
    const have = new Set(list.map((n) => n.id));
    const extra = marked.filter((n) => !have.has(n.id));
    return extra.length ? [...list, ...extra] : list;
  }, [list, marked, diskOk]);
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
    if (!hasFolderHost() || !dbList) return;
    const missing = diskNeedNow.filter((d) => !(d in diskRef.current.dirs));
    if (!missing.length) return;
    let live = true;
    const seq = diskSeq.current;
    api.folderEntries(missing).then(
      (r) => {
        if (!live || seq !== diskSeq.current) return;
        const got = Object.fromEntries(Object.entries(r.dirs).filter((e): e is [string, NoteSummary[]] => !!e[1]));
        diskStamps.current = { ...r.stamps, dirs: { ...(diskStamps.current?.dirs ?? {}), ...r.stamps.dirs } };
        setDiskOk(isLocal() ? false : r.available);
        setDisk((d) => ({ roots: r.roots, dirs: { ...d.dirs, ...got } }));
        // A folder that isn't there any more folds itself away.
        for (const [k, v] of Object.entries(r.dirs)) if (!v && openRef.current.has(k)) setOpen(k, false);
      },
      () => {},
    );
    return () => void (live = false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [diskNeedKey, !!dbList]);
  // Opening a note tells the server, for the start page's Jump back in (folders don't count, the server knows).
  useEffect(() => {
    if (!active || !current || isStartTab(current) || isChatTab(current) || isWebTab(current) || isScreenTab(current)) return;
    let live = true;
    api.noteOpened(current).then((n) => live && (patchRow(n.id, { opened: n.opened }), isFsId(n.id) && void reloadMarked().catch(() => {})), () => {});
    return () => void (live = false);
  }, [active, current]);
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

  const diskGone = useCallback((x: string) => {
    const d = diskRef.current;
    if (!diskStamps.current) return false;
    if (!d.roots.some((r) => r.id === x.split("/")[0])) return true;
    const parent = fsParent(x);
    const kids = parent ? d.dirs[parent] : undefined;
    return !!kids && !kids.some((n) => n.id === x);
  }, []);
  const lookup = useCallback((id: string) => byIdRef.current.get(id), []);
  const rows = useCallback(() => listRef.current, []);
  return {
    dbList, list, listRef, rows, tree, startList, byId, byIdRef, lookup, flatRows, flatRowsRef, siblingIndex,
    diskOk, diskGone, replaceDiskRow, open, setOpen, setOpenSet, patchRow, reload, reloadFor, reloadMarked,
  };
}

export type NotebookTree = ReturnType<typeof useNotebookTree>;
