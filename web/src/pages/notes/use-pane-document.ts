import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { isLocal } from "@/lib/transport";
import { t as tr } from "@/lib/i18n";
import { api, ApiError, type Note, type NoteDoc, type NoteSummary } from "@/lib/api";
import type { NoteEditorHandle } from "@/editor/note-editor";
import { kanbanChanged, retainBoard, syncLatestBoard } from "@/editor/kanban-events";
import { webChanged } from "@/editor/note-portal";
import { isStartTab } from "@/components/note-start";
import { isChatTab } from "@/lib/agent-dock";
import { isScreenTab } from "@/lib/screen-tabs";
import { isWebTab } from "@/lib/web-tabs";
import { noteChanged } from "@/lib/note-revision";
import { useSaver } from "./use-note-saver";
import { type CachePatch, type SavePatch } from "./note-cache";
import type { NoteWriteCoordinator } from "./note-write-coordinator";
import { conflictHooks, mergePageDocs } from "./note-conflicts";

export interface PaneDocuments {
  writes: NoteWriteCoordinator;
  rows(): NoteSummary[] | null;
  lookup(id: string): NoteSummary | undefined;
  primed: Map<string, Note>;
  getCachedNote(id: string): Note | undefined;
  cacheNote(n: Note): void;
  patchCache(id: string, patch: CachePatch): void;
  evictNote(id: string, mode?: "discard"): void;
  bumps: Record<string, number>;
  patchRow(id: string, p: Partial<NoteSummary>): void;
  missing(pane: string, id: string): void;
}

export function usePaneDocument(ctx: PaneDocuments, pane: string, noteId: string | null, workbenchActive: boolean) {
  const { writes } = ctx;
  const [note, setNote] = useState<Note | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loadingSlow, setLoadingSlow] = useState(false);
  const [retryNonce, setRetryNonce] = useState(0);
  const bump = noteId ? (ctx.bumps[noteId] ?? 0) : 0;
  const seen = useRef<{ id: string | null; bump: number; retry: number }>({ id: null, bump: 0, retry: 0 });
  const isNoteTab = !!noteId && !isStartTab(noteId) && !isChatTab(noteId) && !isWebTab(noteId) && !isScreenTab(noteId);
  // Instant tab switching: if this note was already opened or primed in this session, render it on frame 0
  // while revalidating in the background instead of blanking the pane over network latency.
  const initial = useMemo(() => {
    if (!isNoteTab || !noteId) return null;
    const cached = writes.snapshot(noteId) ?? ctx.primed.get(noteId) ?? ctx.getCachedNote(noteId);
    return writes.recover(noteId, cached) ?? cached ?? null;
  }, [noteId, bump, isNoteTab, writes]);
  const loaded = isNoteTab && note?.id === noteId ? note : initial;
  useLayoutEffect(() => {
    if (noteId && loaded?.kind === "kanban") return retainBoard(noteId, writes.has);
  }, [noteId, loaded?.kind, writes]);
  const base = useRef<Note | null>(null);
  useLayoutEffect(() => {
    base.current = loaded && (writes.snapshot(loaded.id) ?? loaded);
  }, [loaded, writes]);
  const [rev, setRev] = useState(0);
  const noteIdRef = useRef(noteId);
  noteIdRef.current = noteId;
  const edRef = useRef<NoteEditorHandle | null>(null);
  const hooks = useRef(conflictHooks(writes));
  // Monotonic generation bumped on every local edit and save so stale in-flight GET responses are discarded.
  const editGen = useRef(0);
  /** Puts the newest saved page in the editor with this pane's unsaved edits merged in. Returns the body to write, or null when nothing of ours is left to save. */
  const takeTheirs = useCallback((latest: Note): NoteDoc | null => {
    const ed = edRef.current;
    const b = base.current;
    if (!ed || !b || b.id !== latest.id) return null;
    const theirs = ed.normalize(latest.doc);
    const mine = ed.json();
    const { doc: merged, conflicts } = mergePageDocs(ed.normalize(b.doc), mine, theirs);
    if (JSON.stringify(merged) !== JSON.stringify(mine)) ed.replace(merged);
    base.current = { ...latest, doc: theirs };
    setNote((cur) =>
      cur?.id === latest.id
        ? { ...cur, doc: theirs, title: latest.title, icon: latest.icon, look: latest.look, updated: latest.updated, local: latest.local, share: latest.share }
        : { ...latest, doc: theirs },
    );
    if (conflicts) toast(tr("notes.toast.pageConflict"));
    return JSON.stringify(merged) === JSON.stringify(theirs) ? null : merged;
  }, []);
  const saver = useSaver(
    noteId,
    (n, sent) => {
      if (n.id === noteIdRef.current) editGen.current++;
      const metadata = {
        updated: n.updated,
        ...(!writes.hasKey(n.id, "title") ? { title: n.title } : {}),
        ...(!writes.hasKey(n.id, "icon") ? { icon: n.icon } : {}),
        ...(!writes.hasKey(n.id, "look") ? { look: n.look } : {}),
        ...(n.local && !writes.hasKey(n.id, "pageTitle") ? { local: n.local } : {}),
      };
      if (writes.has(n.id)) ctx.patchCache(n.id, metadata);
      else ctx.cacheNote(n);
      if (n.kind === "web" && sent.content !== undefined) webChanged(n.id);
      if (base.current?.id === n.id) base.current = n;
      ctx.patchRow(n.id, metadata);
    },
    hooks,
    writes,
    base,
    {
      onDiscard: (id) => {
        ctx.evictNote(id, "discard");
        if (id === noteIdRef.current) {
          base.current = null;
          setNote(null);
          setRev((r) => r + 1);
          setRetryNonce((n) => n + 1);
        }
      },
      mergePage: (latest) => edRef.current && base.current?.id === latest.id ? takeTheirs(latest) : undefined,
      showFile: (latest, content) => {
        base.current = latest;
        setNote({ ...latest, content });
      },
    },
  );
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
    if (!loaded) return;
    if (loaded.local) {
      const row = ctx.lookup(loaded.id);
      if (row?.local && row.local.pageTitle !== loaded.local.pageTitle) {
        const local = { ...row.local };
        if (loaded.local.pageTitle) local.pageTitle = loaded.local.pageTitle;
        else delete local.pageTitle;
        ctx.patchRow(loaded.id, { local });
      }
    }
  }, [loaded, ctx.lookup, ctx.patchRow]);
  useEffect(() => {
    if (!isNoteTab || !noteId) {
      setNote(null);
      setLoadError(null);
      setLoadingSlow(false);
      return;
    }
    const draft = writes.has(noteId) ? initial : null;
    const p = draft ?? ctx.primed.get(noteId);
    if (p) {
      ctx.primed.delete(noteId);
      ctx.cacheNote(p);
      if (!draft && p.kind === "kanban" && p.board) syncLatestBoard(p.id, p.board, p.updated);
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
    const currentStamp = () => base.current?.id === noteId ? base.current.updated : cached?.updated;
    const load = async () => {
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
          if (editGen.current !== startGen) return;
          if (saver.has(noteId)) {
            // A late canvas upload may have queued after the pane and cache were gone.
            if (!cached) {
              writes.rebase(fresh);
              setNote(writes.recover(noteId) ?? fresh);
            }
            return;
          }
          if (cached) {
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
          if (!live || saver.has(noteId) || editGen.current !== startGen) return;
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
        // A dropped connection throws a TypeError with the browser's own wording.
        const msg = lastErr instanceof TypeError ? tr("error.network") : lastErr instanceof Error && lastErr.message ? lastErr.message : tr("market.error.requestFailed");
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

  // Poll only the visible workbench. A changed base or edit generation invalidates both reads.
  const kind = loaded?.kind;
  const watch = kind === "page" || kind === "kanban" || kind === "file" || kind === "web" || kind === "canvas";
  useEffect(() => {
    if (!watch || !noteId || isLocal() || !workbenchActive) return;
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
        if (!live || saver.busy() || editGen.current !== startGen || latest.id !== noteId) return;
        if (base.current !== b || !noteChanged(noteId, latest.updated, b.updated)) return;
        ctx.cacheNote(latest);
        ctx.patchRow(latest.id, {
          title: latest.title,
          updated: latest.updated,
          icon: latest.icon,
          look: latest.look,
          ...(latest.local ? { local: latest.local } : {}),
        });
        if (latest.kind === "page") {
          const doc = takeTheirs(latest);
          if (doc) queueSave(latest.id, { doc });
          return;
        }
        base.current = latest;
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
  }, [watch, noteId, workbenchActive, takeTheirs, queueSave]);

  return { loaded, saver, edRef, rev, isNoteTab, queueSave, scheduleTitlePatch, loadError, loadingSlow, setRetryNonce };
}
