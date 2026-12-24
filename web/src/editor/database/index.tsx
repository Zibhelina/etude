import "@/lib/database-locale";
import { useTouchDrag } from "./touch-drag";
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { toast } from "sonner";
import { api, isFsId, type Note, type NoteSummary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { navigate, useLocation } from "@/lib/router";
import { useReadOnly } from "@/components/note-share";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import type { NoteLinkOptions } from "../note-link";
import {
  addPerson,
  addRow,
  addRows,
  checkDatabase,
  checkDatabaseView,
  databaseId,
  editRow,
  editView,
  emptyDatabase,
  isSafeOpenTarget,
  type DatabasePerson,
} from "../../../../src/core/database.ts";
import { inverseChanges } from "../../../../src/core/database-relations.ts";
import { queryDatabase } from "../../../../src/core/database-query.ts";
import {
  executeSteps,
  runAutomations,
  setRowParent,
  verifyRow,
  type AutomationRunResult,
  type ConfirmationRequest,
  type ExternalRowWrite,
} from "../../../../src/core/database-structure.ts";
import { missingEditorTarget } from "@/lib/local-save";
import { DATABASE_CHANGED, DATABASE_INVALIDATED, useDatabaseDraft } from "../database-events";
import {
  ActionsContext,
  CatalogContext,
  CellsContext,
  colors,
  DatabaseContext,
  UiContext,
  dt,
  fieldOrder,
  message,
  moved,
  type DatabaseDoc,
  type DatabaseProperty,
  type DatabaseView,
  type Editor,
  type Overrides,
  type Workspace,
  type WorkspaceActions,
  type WorkspaceCells,
  type WorkspaceData,
} from "./shared";
import { Header } from "./header";
import { NewRows, RowPeek } from "./row-peek";
import { PropertyDialog } from "./property";
import { Table } from "./table";
import { Board, Gallery, ListView } from "./cards";
import { Calendar, Timeline } from "./dates";
import { ChartView } from "./chart-view";
import { FormView } from "./form-view";
import { FeedView } from "./feed-view";
import { Starter, starterDocument } from "./setup";
import { boardTypes, FilterBar } from "./view-settings";
import "./database.css";

export const DatabaseWorkbenchActive = createContext(true);

const views = {
  table: Table,
  board: Board,
  gallery: Gallery,
  list: ListView,
  calendar: Calendar,
  timeline: Timeline,
  chart: ChartView,
  form: FormView,
  feed: FeedView,
};

interface Props {
  source: Note;
  initial?: { csv?: string; focus?: boolean };
  links: NoteLinkOptions;
  renderEditor?: Editor;
  readOnly?: boolean;
  overrides?: Overrides;
  onOverrides?: (value: Overrides) => void;
  onSaved?: (n: Note) => void;
  onTurnIntoPage?: () => void;
  all?: NoteSummary[];
}

type Activity = { visible: boolean; settle(scope: string): void; onChange?: () => void };

function isMacPlatform(): boolean {
  if (typeof navigator === "undefined") return false;
  return /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent);
}

function useRefresh(visible: boolean) {
  const [settled, settle] = useState<string>();
  const activity = useMemo<Activity>(() => ({ visible: false, settle }), []);
  const [minute, tick] = useState(0);
  useEffect(() => {
    if (!visible) {
      settle(undefined);
      return;
    }
    activity.visible = true;
    activity.onChange?.();
    const timer = setInterval(() => tick((t) => t + 1), 60_000);
    return () => {
      clearInterval(timer);
      activity.visible = false;
      activity.onChange?.();
    };
  }, [activity, visible]);
  // Relative dates can change during a pause, even when no row changed.
  const clock = useMemo(() => ({ visible, minute }), [visible, minute]);
  return { activity, clock, settled };
}

function useRelated(note: Note, activity?: Activity, scope = relationScope(note)) {
  const targets = (db: DatabaseDoc) => relationTargets(db, note.id);
  const [snapshot, set] = useState<{ scope: string; docs: Record<string, DatabaseDoc> }>();
  const docs = snapshot?.scope === scope ? snapshot.docs : undefined;
  useEffect(() => {
    const roots = targets(note.database!);
    if (!roots.length) {
      set(undefined);
      return;
    }
    let epoch = 0;
    let busy = false;
    let changed = false;
    let treeStamp: string | undefined;
    let sequence = 0;
    const generations = new Map(roots.map((id) => [id, 0]));
    const advance = (id: string) => {
      generations.set(id, ++sequence);
      return sequence;
    };
    const stamps = new Map<string, string>();
    const known = new Map<string, DatabaseDoc>();
    const publish = () => set({ scope, docs: Object.fromEntries(known) });
    const permitted = (n: NoteSummary) => !n.archived && (!note.share || n.share?.space === note.share.space);
    // Walk from the owner so shared descendants survive and detached cycles disappear together.
    const prune = () => {
      const reachable = new Set(roots);
      for (const id of reachable) {
        const db = known.get(id);
        if (db) for (const target of targets(db)) reachable.add(target);
      }
      let removed = false;
      for (const id of generations.keys()) {
        if (reachable.has(id)) continue;
        generations.delete(id);
        stamps.delete(id);
        known.delete(id);
        removed = true;
      }
      return removed;
    };
    const remember = (id: string, updated: string, db: DatabaseDoc) => {
      const previous = known.get(id);
      const newStamp = stamps.get(id) !== updated;
      stamps.set(id, updated);
      // Optimistic row edits share a stamp. Compare full bodies only on a new server revision.
      if (previous === db || (previous && newStamp && JSON.stringify(previous) === JSON.stringify(db))) return "unchanged";
      known.set(id, db);
      const next = new Set(targets(db));
      let added = false;
      for (const target of next) {
        if (generations.has(target)) continue;
        generations.set(target, 0);
        added = true;
      }
      if (previous && targets(previous).some((target) => !next.has(target)) && prune()) publish();
      return added ? "expanded" : "changed";
    };
    const remove = (id: string) => {
      advance(id);
      stamps.delete(id);
      if (known.delete(id)) {
        prune();
        publish();
      }
    };
    const refresh = async () => {
      if (busy || document.hidden || activity?.visible === false) return;
      const run = epoch;
      busy = true;
      const initialSequence = sequence;
      let nextStamp = treeStamp;
      let summaries: Map<string, NoteSummary> | undefined;
      try {
        const asked = ++catalog.clock;
        // Archive and restore change the tree fingerprint without updating the body timestamp.
        const { stamp } = await api.notesTreeStamp();
        const answered = ++catalog.clock;
        if (run === epoch && known.size && treeStamp !== stamp) {
          const { list, started } = await readCatalog(asked);
          summaries = new Map(list.map((n) => [n.id, n]));
          // A list requested before the fingerprint arrived may predate it, so check once more next poll.
          if (started > answered) nextStamp = stamp;
        } else {
          nextStamp = stamp;
        }
      } catch {
        // Retry the tree check next poll. Individual targets can still be refreshed.
      }
      // The iterator visits newly discovered targets and skips pruned ones.
      for (const [id, version] of generations) {
        if (run !== epoch) return;
        if (version > initialSequence) continue;
        let generation = advance(id);
        const current = () => run === epoch && generations.get(id) === generation;
        try {
          let stamp: { updated: string; archived?: boolean } | undefined;
          const summary = summaries && !isFsId(id) ? summaries.get(id) : undefined;
          if (summary) {
            if (!permitted(summary)) {
              remove(id);
              continue;
            }
            stamp = summary;
          } else if (known.has(id)) {
            stamp = await api.noteStamp(id);
            if (!current()) continue;
            if (stamp.archived) {
              remove(id);
              continue;
            }
          }
          if (!known.has(id) || stamp?.updated !== stamps.get(id)) {
            generation = advance(id);
            const n = await api.note(id);
            if (!current()) continue;
            if (!n.database || !permitted(n)) {
              remove(id);
              continue;
            }
            if (remember(id, n.updated, n.database) !== "unchanged") changed = true;
          }
        } catch (error) {
          if (!current()) continue;
          // Only a deleted target is gone. After any other failure, keep the last copy and try again next poll.
          if (missingEditorTarget(error)) remove(id);
          else nextStamp = treeStamp;
        }
      }
      if (run !== epoch) return;
      treeStamp = nextStamp;
      if (changed) publish();
      changed = false;
      busy = false;
    };
    const follow = (e: Event) => {
      const { note: n } = (e as CustomEvent<{ note: Note }>).detail;
      if (!generations.has(n.id)) return;
      if (!n.database || !permitted(n)) return remove(n.id);
      advance(n.id);
      const result = remember(n.id, n.updated, n.database);
      if (result === "unchanged") return;
      publish();
      if (result === "expanded") void refresh();
    };
    // Retain stamps across pauses, but invalidate every outstanding read.
    let timer: ReturnType<typeof setInterval> | undefined;
    const stop = () => {
      epoch++;
      busy = false;
      clearInterval(timer);
      window.removeEventListener(DATABASE_CHANGED, follow);
    };
    const sync = () => {
      if (activity?.visible === false) return stop();
      const run = epoch;
      void refresh().then(() => {
        if (run === epoch) activity?.settle(scope);
      });
      timer = setInterval(refresh, 4000);
      window.addEventListener(DATABASE_CHANGED, follow);
    };
    if (activity) activity.onChange = sync;
    sync();
    return () => {
      if (activity) activity.onChange = undefined;
      stop();
    };
  }, [scope, activity]);
  return useMemo(() => ({ ...docs, [note.id]: note.database! }), [docs, note.database, note.id]);
}

type Catalog = { list: NoteSummary[]; started: number };
// Every open database reads one list of databases. `clock` orders requests against the changes they must include.
const catalog: { clock: number; last?: Catalog; reading?: { started: number; result: Promise<Catalog> }; change?: Event; changed: number } = {
  clock: 0, changed: 0,
};

/** Joins a running read, unless it began before `since`. With `since`, a finished read from after it also counts. */
function readCatalog(since?: number): Promise<Catalog> {
  if (since !== undefined && catalog.last && catalog.last.started > since) return Promise.resolve(catalog.last);
  if (catalog.reading && catalog.reading.started > (since ?? catalog.changed)) return catalog.reading.result;
  const started = ++catalog.clock;
  const result = api.databases().then((list) => {
    const read = { list, started };
    if (!catalog.last || catalog.last.started < started) catalog.last = read;
    return read;
  }).finally(() => {
    if (catalog.reading?.started === started) catalog.reading = undefined;
  });
  catalog.reading = { started, result };
  return result;
}

/** One notebook change reaches every open database, but needs a single read. */
function catalogChanged(event: Event): number {
  if (catalog.change !== event) {
    catalog.change = event;
    catalog.changed = ++catalog.clock;
  }
  return catalog.changed;
}

function relationTargets(db: DatabaseDoc, owner: string) {
  return db.properties.flatMap((p) =>
    p.type === "relation" && p.databaseId && p.databaseId !== "self" && p.databaseId !== owner ? [p.databaseId] : [],
  );
}

function relationScope(note: Note) {
  const ids = relationTargets(note.database!, note.id);
  return ids.length ? JSON.stringify([note.id, note.share?.space, ids]) : "";
}

// Only offer schema replacement on an untouched blank database.
function isBlank(db: DatabaseDoc) {
  if (db.nextUniqueId !== 1 || db.rows.length || db.templates.length || db.description || db.activeViewId !== "table") return false;
  const schema = (d: DatabaseDoc) => JSON.stringify([d.properties, d.views]);
  const current = schema(db);
  return [emptyDatabase(), starterDocument("blank")].some(
    (blank) => current === schema(checkDatabase(blank, () => ({ type: "doc", content: [] }))),
  );
}

function linkedViews(db: DatabaseDoc, override?: Overrides) {
  if (!Array.isArray(override?.views)) return db;
  const views = checkViews(override.views, db.properties, db.views);
  return views.length ? { ...db, views, activeViewId: override.activeViewId } : db;
}

function checkViews(views: DatabaseView[], properties: DatabaseProperty[], fallback: DatabaseView[]) {
  return views.flatMap((v) => {
    try {
      return [checkDatabaseView(v, properties)];
    } catch {
      return fallback.filter((x) => x.id === v?.id);
    }
  });
}

/** A linked view keeps its identity while rows change, so only edits to the view itself rebuild it. */
function useLinkedViews(db: DatabaseDoc, override?: Overrides) {
  const { properties, views: own } = db;
  const linked = Array.isArray(override?.views) ? override.views : undefined;
  const views = useMemo(() => linked && checkViews(linked, properties, own), [linked, properties, own]);
  const activeViewId = override?.activeViewId;
  return useMemo(() => (views?.length ? { ...db, views, activeViewId } : db), [db, views, activeViewId]);
}

/** Returns the previous list while its items are unchanged. */
function useStableList<T>(list: T[]): T[] {
  const last = useRef(list);
  if (last.current.length !== list.length || list.some((item, i) => item !== last.current[i])) last.current = list;
  return last.current;
}

export function DatabaseEditor(props: Props) {
  const { source, onSaved, onOverrides } = props;
  const active = useContext(DatabaseWorkbenchActive);
  const draft = useDatabaseDraft(source, active);
  const { note, saving, error } = draft;
  const { activity, clock, settled } = useRefresh(draft.visible);
  const { t, locale } = useI18n();
  const canWrite = !useReadOnly(note) && !props.readOnly && !draft.missing;
  const scope = relationScope(note);
  const related = useRelated(note, activity, scope);
  // A source read can change the relation graph while the previous graph is still loading.
  const ready = draft.ready && (!scope || settled === scope || !!saving || !!error);
  const [choices, setChoices] = useState<NoteSummary[]>([]);
  const { params } = useLocation();
  const link = !onOverrides && params.get("id") === note.id ? params.get("row") : null;
  const saved = useRef(note);
  useEffect(() => {
    if (draft.missing || saving || error || saved.current === note) return;
    saved.current = note;
    onSaved?.(note);
  }, [note, saving, error, draft.missing, onSaved]);
  const catalogDirty = useRef(true);
  useEffect(() => {
    catalogDirty.current = true;
  }, [note.id, note.share?.space]);
  useEffect(() => {
    let generation = 0;
    const load = (event?: Event) => {
      catalogDirty.current = true;
      const since = event && catalogChanged(event);
      if (!draft.visible || document.hidden) return;
      const run = ++generation;
      void readCatalog(since)
        .then(({ list }) => {
          if (run !== generation) return;
          catalogDirty.current = false;
          const next = list.filter((n) => n.kind === "database" && !n.archived && (!note.share || note.share.space === n.share?.space));
          setChoices((prev) =>
            prev.length === next.length && prev.every((n, i) => n.id === next[i].id && n.title === next[i].title) ? prev : next,
          );
        })
        .catch((err) => {
          if (run === generation) message(err);
        });
    };
    if (catalogDirty.current) load();
    window.addEventListener("etude:notes-changed", load);
    return () => {
      generation++;
      window.removeEventListener("etude:notes-changed", load);
    };
  }, [note.id, note.share?.space, draft.visible]);
  return (
    <DatabasePresentation
      {...props}
      ready={ready}
      draft={draft}
      clock={clock}
      related={related}
      choices={choices}
      link={link}
      t={t}
      locale={locale}
      canWrite={canWrite}
    />
  );
}

type BodyProps = Props & {
  ready: boolean;
  draft: ReturnType<typeof useDatabaseDraft>;
  clock: { visible: boolean; minute: number };
  t: ReturnType<typeof useI18n>["t"];
  locale: string;
  canWrite: boolean;
  related: Record<string, DatabaseDoc>;
  choices: NoteSummary[];
  link: string | null;
};

// Keep the writer and its acknowledgements live without reformatting a background table.
const DatabasePresentation = memo(
  (props: BodyProps) => (props.ready ? <DatabaseBody {...props} /> : null),
  (previous, next) => !next.ready && previous.source.id === next.source.id,
);

const DatabaseBody = memo(function DatabaseBody({
  draft,
  initial,
  links,
  renderEditor,
  canWrite,
  overrides,
  onOverrides,
  onSaved,
  onTurnIntoPage,
  all,
  clock,
  related,
  choices,
  link,
  t,
  locale,
}: BodyProps) {
  const root = useTouchDrag();
  const { note, saving, error } = draft;
  const readonly = !canWrite || !!note.database!.locked;
  const db = useLinkedViews(note.database!, overrides);
  const actor = db.people?.[0]?.id || "Me";
  const [search, setSearch] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [requested, requestFilter] = useState<string>();
  const [side, setSide] = useState(false);
  const [localPeek, setLocalPeek] = useState<"side" | "center" | "full">();
  const [customizeLayoutOpen, setCustomizeLayoutOpen] = useState(false);
  const [jsonImportOpen, setJsonImportOpen] = useState(false);
  const [pendingConfirm, setPendingConfirm] = useState<{
    request: ConfirmationRequest;
    resolve: (confirmed: boolean) => void;
  } | null>(null);
  const pendingConfirmRef = useRef(pendingConfirm);
  pendingConfirmRef.current = pendingConfirm;
  useEffect(() => {
    return () => {
      pendingConfirmRef.current?.resolve(false);
    };
  }, []);
  const file = useRef<HTMLInputElement>(null);
  const workRef = useRef<HTMLDivElement>(null);
  const turningInlineRef = useRef(false);

  const starterKey = "etude.database.started." + note.id;
  const [dismissed, dismiss] = useState(() => localStorage.getItem(starterKey) === "yes");
  const closeStarter = () => {
    dismiss(true);
    localStorage.setItem(starterKey, "yes");
  };
  const blank = useMemo(() => isBlank(db), [db]);
  const starter = !onOverrides && !readonly && !dismissed && blank;
  const [field, setField] = useState<DatabaseProperty | null>();
  const [peek, setPeek] = useState<string | null>(null);
  const open = (id: string | null, forceSide = false) => {
    setSide(forceSide);
    setLocalPeek(id && forceSide ? "side" : undefined);
    setPeek(id);
  };
  const [localView, setLocal] = useState<string>();
  useEffect(() => {
    if (initial?.focus) root.current?.querySelector<HTMLElement>(".db-data .db-sticky .db-value")?.click();
  }, []);
  useEffect(() => {
    if (link) open(link);
  }, [link]);
  const { past, future } = draft;
  const { properties, views: allViews, activeViewId } = db;
  const view = useMemo(() => {
    const selected = allViews.find((x) => x.id === (localView ?? activeViewId)) ?? allViews[0];
    if (
      selected.layout !== "board" ||
      (selected.group && properties.some((p) => p.id === selected.group?.propertyId && boardTypes.includes(p.type)))
    ) {
      return selected;
    }
    const p = properties.find((x) => x.type === "status") ?? properties.find((x) => boardTypes.includes(x.type));
    return { ...selected, group: p ? { propertyId: p.id } : undefined };
  }, [allViews, properties, activeViewId, localView]);

  const defaultPeekMode: "side" | "center" | "full" =
    view.openPagesIn ?? (view.layout === "gallery" || view.layout === "calendar" ? "center" : "side");
  const peekMode = localPeek ?? defaultPeekMode;

  useEffect(() => {
    const work = workRef.current;
    if (!work) return;
    work.scrollTop = 0;
    const nested = work.querySelector<HTMLElement>(".db-table-scroll, .db-board-scroll, .db-timeline");
    if (nested) nested.scrollTop = 0;
  }, [view.id]);

  const result = useMemo(
    () => queryDatabase(db, { view, databases: related, search, actor, locale }),
    [db, view, related, search, actor, locale, clock],
  );
  const row = peek ? db.rows.find((r) => r.id === peek) : undefined;
  const titleProp = properties.find((p) => p.type === "title")!;
  const props = useStableList(fieldOrder(db, view).filter((p) => !view.hidden?.includes(p.id)));

  const commit = (fn: (d: DatabaseDoc) => DatabaseDoc, immediate = false): boolean => {
    const before = draft.latest().database!;
    if (readonly || before.locked) return false;
    try {
      const next = fn(before);
      if (next !== before) {
        // Project self-links before another local edit can race the server's inverse patch.
        const local = (doc: DatabaseDoc) => ({
          ...doc,
          properties: doc.properties.filter((p) => !p.databaseId || p.databaseId === "self" || p.databaseId === note.id),
        });
        const mirrored = inverseChanges(note.id, note.title, local(before), local(next), () => next).get(note.id);
        draft.record(before, next);
        draft.change({ database: mirrored ?? next }, immediate ? { immediate: true } : undefined);
      }
      return true;
    } catch (e) {
      message(e);
      return false;
    }
  };
  const update: Workspace["update"] = (fn) => commit(fn, false);

  const rewind = (stack: DatabaseDoc[], other: DatabaseDoc[]) => {
    const before = draft.latest().database!;
    const next = stack.pop();
    if (!next || readonly || before.locked) return;
    other.push(before);
    draft.change({ database: { ...next, nextUniqueId: Math.max(before.nextUniqueId, next.nextUniqueId) } });
  };

  const undo = !readonly && past.length ? () => rewind(past, future) : undefined;
  const redo = !readonly && future.length ? () => rewind(future, past) : undefined;
  const historyRef = useRef<{ undo?: () => void; redo?: () => void; embedded: boolean; visible: boolean }>({
    undo,
    redo,
    embedded: !!onOverrides,
    visible: draft.visible,
  });
  historyRef.current = { undo, redo, embedded: !!onOverrides, visible: draft.visible };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      const { undo: runUndo, redo: runRedo, embedded, visible } = historyRef.current;
      if (!visible) return;
      const key = e.key.toLowerCase();
      const isUndo = (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && key === "z";
      const isRedo =
        ((e.ctrlKey || e.metaKey) && !e.altKey && e.shiftKey && key === "z") ||
        (!isMacPlatform() && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && key === "y");
      if (!isUndo && !isRedo) return;
      const active = document.activeElement as HTMLElement | null;
      if (active?.closest("input,textarea,[contenteditable=true],[role=dialog]")) return;
      const inRoot = !!active && !!root?.current?.contains(active);
      if (embedded && !inRoot) return;
      if (!embedded && !inRoot && active?.closest(".db-root")) return;
      const action = isRedo ? runRedo : runUndo;
      if (!action) return;
      e.preventDefault();
      action();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [root]);

  function transformViews(fn: (d: DatabaseDoc) => DatabaseDoc) {
    if (readonly) {
      setLocal(fn({ ...db, locked: false }).activeViewId);
      return;
    }
    setLocal(undefined);
    if (!onOverrides) {
      update(fn);
      return;
    }
    try {
      const next = fn(linkedViews(draft.latest().database!, overrides));
      onOverrides({ activeViewId: next.activeViewId, views: next.views });
    } catch (e) {
      message(e);
    }
  }

  const updateWithView: Workspace["updateWithView"] = (fn) => {
    if (!onOverrides) {
      setLocal(undefined);
      return commit((d) => fn(d, view.id));
    }
    let linked: DatabaseDoc | undefined;
    const ok = commit((latest) => {
      linked = fn(linkedViews(latest, overrides), view.id);
      return { ...linked, views: latest.views, activeViewId: latest.activeViewId };
    });
    if (ok && linked) onOverrides({ activeViewId: linked.activeViewId, views: linked.views });
    return ok;
  };

  const setView = (patch: Partial<DatabaseView>) => transformViews((d) => editView(d, view.id, patch));

  const setPeekMode: Workspace["setPeekMode"] = (mode) => {
    if (readonly) {
      setLocalPeek(mode);
    } else {
      setLocalPeek(undefined);
      setView({ openPagesIn: mode });
    }
  };

  const dispatchExternalWrites = (writes: ExternalRowWrite[]) => {
    if (!writes.length) return;
    void (async () => {
      const extIds: string[] = [];
      for (const w of writes) {
        try {
          const updatedNote = await api.databaseChange(w.databaseId, "rows", "POST", {
            ...w.row,
            ...(w.templateId !== undefined ? { templateId: w.templateId } : {}),
            ...(actor ? { actor } : {}),
            skipAutomations: true,
          });
          extIds.push(w.databaseId);
          window.dispatchEvent(new CustomEvent(DATABASE_CHANGED, { detail: { note: updatedNote } }));
        } catch (err) {
          message(err);
        }
      }
      if (extIds.length) {
        window.dispatchEvent(new CustomEvent(DATABASE_INVALIDATED, { detail: { ids: [...new Set(extIds)] } }));
        window.dispatchEvent(new Event("etude:notes-changed"));
      }
    })();
  };

  type AutomationEffects = {
    notifications: string[];
    errors: string[];
    externalWrites: ExternalRowWrite[];
  };

  const createEffects = (): AutomationEffects => ({ notifications: [], errors: [], externalWrites: [] });

  const collectAuto = (fx: AutomationEffects, autoRes: AutomationRunResult): DatabaseDoc => {
    fx.notifications.push(...autoRes.notifications);
    fx.errors.push(...Object.values(autoRes.errors));
    let cur = autoRes.doc;
    for (const w of autoRes.externalWrites) {
      if (w.databaseId === note.id || w.databaseId === "self") {
        cur = addRow(cur, w.row, w.templateId, actor);
      } else {
        fx.externalWrites.push(w);
      }
    }
    return cur;
  };

  const flushEffects = (fx: AutomationEffects) => {
    for (const msg of fx.notifications) toast.info(msg);
    for (const err of fx.errors) toast.error(err);
    if (fx.externalWrites.length) dispatchExternalWrites(fx.externalWrites);
  };

  const handleOpenTarget = (dest: string | undefined, latestDoc: DatabaseDoc) => {
    if (!dest || /[\u0000-\u001f\u007f]/.test(dest)) return;
    const trimmed = dest.trim();
    if (!trimmed || /^\/[\\/]/.test(trimmed) || trimmed.startsWith("\\") || !isSafeOpenTarget(trimmed)) return;
    if (trimmed.startsWith("fs:")) {
      const raw = trimmed.slice(3);
      if (!raw || /[\\]|%2e|%2f|%5c/i.test(raw)) return;
      let decoded = raw;
      try {
        for (let i = 0; i < 4; i++) {
          const next = decodeURIComponent(decoded);
          if (next === decoded) break;
          decoded = next;
        }
      } catch {
        return;
      }
      if (/[\\]|[\u0000-\u001f\u007f]/.test(decoded) || decoded.split("/").some((seg) => seg === ".." || seg === ".")) return;
    }
    if (latestDoc.rows.some((r) => r.id === trimmed)) {
      open(trimmed);
      return;
    }
    if (/^https?:\/\//i.test(trimmed)) {
      try {
        const parsed = new URL(trimmed);
        if (parsed.protocol === "https:" || parsed.protocol === "http:") {
          window.open(trimmed, "_blank", "noopener,noreferrer");
        }
      } catch {
        // Ignore malformed external URL.
      }
      return;
    }
    if (trimmed.startsWith("/") && !/^\/[\\/]/.test(trimmed)) {
      navigate(trimmed);
      return;
    }
    links.open(trimmed);
  };

  const askConfirmation = (request: ConfirmationRequest) =>
    new Promise<boolean>((resolve) => {
      pendingConfirmRef.current?.resolve(false);
      setPendingConfirm({ request, resolve });
    });

  const runButton: Workspace["runButton"] = async (targetRow, prop) => {
    if (readonly || prop.type !== "button" || !prop.actions?.length) return;
    let initialCheck;
    try {
      initialCheck = executeSteps(draft.latest().database!, targetRow.id, prop.actions, {
        actor,
        databases: related,
        confirmed: false,
        depth: 0,
      });
    } catch (e) {
      message(e);
      return;
    }

    if (initialCheck.needsConfirmation) {
      const ok = await askConfirmation(initialCheck.needsConfirmation);
      if (!ok) return;
    }

    let preview;
    try {
      preview = executeSteps(draft.latest().database!, targetRow.id, prop.actions, {
        actor,
        databases: related,
        confirmed: true,
        depth: 0,
      });
    } catch (e) {
      message(e);
      return;
    }

    if (preview.externalWrites.length > 0) {
      try {
        const flushed = await draft.flush();
        if (!flushed) return;
        const { note: updatedNote, result: serverResult } = await draft.serverWrite(
          () => api.runDatabaseButton(note.id, targetRow.id, prop.id, true, actor),
          (reply) => reply.note,
        );
        onSaved?.(updatedNote);
        const extIds = [
          ...new Set(
            [...preview.externalWrites, ...(serverResult.externalWrites ?? [])]
              .map((w) => w.databaseId)
              .filter((id) => id !== "self" && id !== note.id),
          ),
        ];
        if (extIds.length) {
          window.dispatchEvent(new CustomEvent(DATABASE_INVALIDATED, { detail: { ids: extIds } }));
        }
        window.dispatchEvent(new Event("etude:notes-changed"));
        for (const msg of serverResult.notifications) toast.info(msg);
        handleOpenTarget(serverResult.openTarget, updatedNote.database ?? draft.latest().database!);
      } catch (e) {
        message(e);
      }
      return;
    }

    const fx = createEffects();
    let openTarget: string | undefined;
    let finalDoc = draft.latest().database!;
    const ok = commit((latest) => {
      const beforeById = new Map(latest.rows.map((r) => [r.id, r]));
      const nowIso = new Date().toISOString();
      const exec = executeSteps(latest, targetRow.id, prop.actions ?? [], {
        actor,
        now: nowIso,
        databases: related,
        confirmed: true,
        depth: 0,
      });
      let cur = exec.doc;
      fx.notifications.push(...exec.notifications);
      for (const w of exec.externalWrites) {
        if (w.databaseId === note.id || w.databaseId === "self") {
          cur = addRow(cur, w.row, w.templateId, actor);
        } else {
          fx.externalWrites.push(w);
        }
      }
      openTarget = exec.openTarget;
      const createdSet = new Set(exec.createdRowIds);
      for (const createdId of exec.createdRowIds) {
        cur = collectAuto(fx, runAutomations(cur, { type: "page_added", rowId: createdId }, { depth: 0, actor, now: nowIso, databases: related }));
      }
      for (const afterRow of exec.doc.rows) {
        if (createdSet.has(afterRow.id)) continue;
        const beforeRow = beforeById.get(afterRow.id);
        if (!beforeRow) continue;
        const propKeys = new Set([...Object.keys(beforeRow.props), ...Object.keys(afterRow.props)]);
        const changedProps = [...propKeys].filter((k) => JSON.stringify(beforeRow.props[k]) !== JSON.stringify(afterRow.props[k]));
        if (!changedProps.length) continue;
        cur = collectAuto(
          fx,
          runAutomations(
            cur,
            { type: "property_edited", rowId: afterRow.id, changedProps, beforeRow },
            { depth: 0, actor, now: nowIso, databases: related },
          ),
        );
      }
      finalDoc = cur;
      return cur;
    }, true);

    if (ok) {
      flushEffects(fx);
      handleOpenTarget(openTarget, finalDoc);
    }
  };

  const verify: Workspace["verify"] = (targetRow, prop, opts) => {
    const fx = createEffects();
    const ok = commit((d) => {
      const beforeRow = d.rows.find((r) => r.id === targetRow.id);
      const nowIso = new Date().toISOString();
      const verified = verifyRow(d, targetRow.id, prop.id, { ...opts, verifiedBy: actor, now: nowIso });
      return collectAuto(
        fx,
        runAutomations(
          verified,
          { type: "property_edited", rowId: targetRow.id, changedProps: [prop.id], beforeRow },
          { depth: 0, actor, now: nowIso, databases: related },
        ),
      );
    }, true);
    if (ok) flushEffects(fx);
  };

  const addPersonOption: Workspace["addPersonOption"] = (name, email) => {
    const trimmed = name.trim();
    const person: DatabasePerson = {
      id: databaseId(),
      name: trimmed,
      ...(email?.trim() ? { email: email.trim() } : {}),
      color: colors[((draft.latest().database?.people?.length ?? 0) + 1) % colors.length],
    };
    commit((d) => addPerson(d, person), true);
    return person;
  };

  const parentPageSummary =
    !onOverrides && !readonly && note.parentId
      ? all?.find((n) => n.id === note.parentId && n.kind === "page" && !n.archived && !n.local)
      : undefined;

  const turnIntoInline = parentPageSummary
    ? () => {
        if (turningInlineRef.current) return;
        turningInlineRef.current = true;
        void (async () => {
          try {
            const flushed = await draft.flush();
            if (!flushed) return;
            const parent = await api.note(parentPageSummary.id);
            if (parent.archived || parent.kind !== "page" || parent.doc?.type !== "doc") {
              throw new Error(dt("unavailable"));
            }
            const embedNode = { type: "databaseEmbed", attrs: { id: note.id, title: note.title } };
            const existingContent = Array.isArray(parent.doc.content) ? parent.doc.content : [];
            let replaced = false;
            const nextContent = existingContent.map((block) => {
              if (replaced || block?.type !== "paragraph" || !Array.isArray(block.content)) return block;
              const meaningful = block.content.filter((child) => !(child.type === "text" && !(child.text ?? "").trim()));
              if (meaningful.length === 1 && meaningful[0].type === "noteLink" && meaningful[0].attrs?.id === note.id) {
                replaced = true;
                return embedNode;
              }
              return block;
            });
            const nextDoc = {
              ...parent.doc,
              content: replaced ? nextContent : [...nextContent, embedNode],
            };
            await api.updateNote(parent.id, { base: parent.updated, doc: nextDoc });
            window.dispatchEvent(new Event("etude:notes-changed"));
            toast.success(t("notes.save.saved"));
            links.open(parent.id);
          } catch (e) {
            message(e);
          } finally {
            turningInlineRef.current = false;
          }
        })();
      }
    : undefined;

  const handleImportJson = async (doc: DatabaseDoc, mode: "replace" | "merge") => {
    const flushed = await draft.flush();
    if (!flushed) throw new Error(t("notes.save.error"));
    const updated = await draft.serverWrite(() => api.importDatabaseJson(note.id, doc, mode), (reply) => reply);
    onSaved?.(updated);
    window.dispatchEvent(new Event("etude:notes-changed"));
    toast.success(t("notes.save.saved"));
  };

  const mutate: Workspace["mutate"] = (fn, immediate = false) => {
    const fx = createEffects();
    const ok = commit((d) => {
      const res = fn(d, { actor });
      if ("doc" in res) {
        let cur = res.doc;
        const nowIso = new Date().toISOString();
        for (const addedId of res.addedIds ?? []) {
          if (cur.rows.some((r) => r.id === addedId)) {
            cur = collectAuto(fx, runAutomations(cur, { type: "page_added", rowId: addedId }, { depth: 0, actor, now: nowIso, databases: related }));
          }
        }
        for (const edited of res.editedRows ?? []) {
          if (cur.rows.some((r) => r.id === edited.rowId)) {
            cur = collectAuto(
              fx,
              runAutomations(
                cur,
                {
                  type: "property_edited",
                  rowId: edited.rowId,
                  ...(edited.changedProps ? { changedProps: edited.changedProps } : {}),
                  ...(edited.beforeRow ? { beforeRow: edited.beforeRow } : {}),
                },
                { depth: 0, actor, now: nowIso, databases: related },
              ),
            );
          }
        }
        return cur;
      }
      return res;
    }, immediate);
    if (ok) flushEffects(fx);
    return ok;
  };

  const implementation: WorkspaceActions = {
    open,
    update,
    updateWithView,
    mutate,
    setView,
    edit: (r, patch) => {
      const fx = createEffects();
      const ok = update((d) => {
        const beforeRow = d.rows.find((x) => x.id === r.id);
        const nowIso = new Date().toISOString();
        const edited = editRow(d, r.id, patch, actor);
        if (!patch.props) return edited;
        const changedProps = Object.keys(patch.props);
        if (!changedProps.length) return edited;
        return collectAuto(
          fx,
          runAutomations(
            edited,
            { type: "property_edited", rowId: r.id, changedProps, beforeRow },
            { depth: 0, actor, now: nowIso, databases: related },
          ),
        );
      });
      if (ok) flushEffects(fx);
    },
    create: (rowProps = {}, template, opts) => {
      const id = databaseId();
      const fx = createEffects();
      const effectiveActor = opts?.actor === null ? undefined : (opts?.actor ?? actor);
      const ok = update((d) => {
        const nowIso = new Date().toISOString();
        let cur = addRow(d, { id, props: rowProps, ...(opts?.doc ? { doc: opts.doc } : {}) }, template, effectiveActor);
        if (opts?.parentId) {
          cur = setRowParent(cur, id, opts.parentId);
        }
        if (opts?.afterRowId) {
          const added = cur.rows.find((r) => r.id === id);
          if (added) {
            const ordered = cur.rows.filter((r) => r.id !== id).toSorted((a, b) => a.order - b.order);
            const at = ordered.findIndex((r) => r.id === opts.afterRowId);
            ordered.splice(at >= 0 ? at + 1 : ordered.length, 0, added);
            cur = { ...cur, rows: ordered.map((r, order) => (r.order === order ? r : { ...r, order })) };
          }
        }
        return collectAuto(
          fx,
          runAutomations(
            cur,
            { type: "page_added", rowId: id },
            { depth: 0, ...(effectiveActor ? { actor: effectiveActor } : {}), now: nowIso, databases: related },
          ),
        );
      });
      if (!ok) return null;
      flushEffects(fx);
      if (opts?.open !== false) open(id);
      return id;
    },
    duplicate: (rows) => {
      const fx = createEffects();
      const ok = update((d) => {
        const beforeIds = new Set(d.rows.map((r) => r.id));
        const nowIso = new Date().toISOString();
        let cur = addRows(
          d,
          rows.map(({ icon, cover, props: p, doc }) => ({ icon, cover, props: p, doc })),
          null,
          actor,
        );
        for (const added of cur.rows) {
          if (beforeIds.has(added.id)) continue;
          cur = collectAuto(fx, runAutomations(cur, { type: "page_added", rowId: added.id }, { depth: 0, actor, now: nowIso, databases: related }));
        }
        return cur;
      });
      if (ok) flushEffects(fx);
    },
    setCell: (r, p, v) => {
      const fx = createEffects();
      const ok = update((d) => {
        const beforeRow = d.rows.find((x) => x.id === r.id);
        const nowIso = new Date().toISOString();
        const edited = editRow(d, r.id, { props: { [p.id]: v } }, actor);
        return collectAuto(
          fx,
          runAutomations(
            edited,
            { type: "property_edited", rowId: r.id, changedProps: [p.id], beforeRow },
            { depth: 0, actor, now: nowIso, databases: related },
          ),
        );
      });
      if (ok) flushEffects(fx);
    },
    property: (p) => setField(p ?? null),
    filter: (p) => {
      requestFilter(p.id);
      setFilterOpen(true);
    },
    order: (from, to) => {
      const ids = fieldOrder(db, view).map((p) => p.id);
      setView({ propertyOrder: moved(ids, ids.indexOf(from), ids.indexOf(to)) });
    },
    collapse: (g, sub) => {
      const key = sub ? "subgroup" : "group";
      const spec = view[key];
      if (!spec) return;
      const ids = spec.collapsed ?? [];
      setView({ [key]: { ...spec, collapsed: ids.includes(g.key) ? ids.filter((id) => id !== g.key) : [...ids, g.key] } });
    },
    setPeekMode,
    runButton,
    verify,
    addPersonOption,
    setCustomizeLayoutOpen,
  };
  const actions = useStableActions(implementation);
  const menu = useStableActions({ turnIntoPage: () => onTurnIntoPage?.(), turnIntoInline: () => turnIntoInline?.() });
  const canTurnIntoPage = !!onOverrides && !!onTurnIntoPage;
  const canTurnIntoInline = !!turnIntoInline;

  const catalogValue = useMemo(() => {
    const known = new Set(choices.map((n) => n.id));
    return [...choices, ...(all?.filter((n) => n.local && n.kind === "database" && !known.has(n.id)) ?? [])];
  }, [choices, all]);
  const peekingId = row ? peek : null;
  const ui = useMemo(() => ({ peekingId, peekMode, customizeLayoutOpen }), [peekingId, peekMode, customizeLayoutOpen]);
  const data = useMemo<WorkspaceData>(() => ({
    note,
    db,
    view,
    props,
    related,
    readonly,
    result,
    title: titleProp,
    actor,
    target: (p) => (!p.databaseId || p.databaseId === "self" ? db : related[p.databaseId]),
    turnIntoPage: canTurnIntoPage ? menu.turnIntoPage : undefined,
    turnIntoInline: canTurnIntoInline ? menu.turnIntoInline : undefined,
  }), [note, db, view, props, related, readonly, result, titleProp, actor, menu, canTurnIntoPage, canTurnIntoInline]);
  const value = useMemo<Workspace>(
    () => ({ ...data, ...ui, ...actions, choices: catalogValue }),
    [data, ui, actions, catalogValue],
  );

  // Cells read the latest document through this handle. Its identity changes only when every cell could look different.
  // A row's own values, colors and links to other rows are compared where the row is drawn.
  const latest = useRef(data);
  latest.current = data;
  const foreign = useStableList(Object.entries(related).flatMap(([id, doc]) => (id === note.id ? [] : [id, doc])));
  const wrap = !!view.wrap;
  const cells = useMemo<WorkspaceCells>(() => ({
    get db() { return latest.current.db; },
    get note() { return latest.current.note; },
    get view() { return latest.current.view; },
    get result() { return latest.current.result; },
    readonly,
    wrap,
    target: (p) => latest.current.target(p),
    open: actions.open,
    setCell: actions.setCell,
    runButton: actions.runButton,
  }), [actions, note.id, properties, db.people, db.locked, readonly, wrap, foreign, clock, locale]);

  if (draft.missing && !error) return <div role="status">{t("notes.database.unavailable")}</div>;
  const Layout = views[view.layout];

  return (
    <ActionsContext.Provider value={actions}>
    <CatalogContext.Provider value={catalogValue}>
    <UiContext.Provider value={ui}>
    <CellsContext.Provider value={cells}>
    <DatabaseContext.Provider value={value}>
      <div
        ref={root}
        className={"db-ui db-root" + (onOverrides ? " db-inline" : "")}
        data-layout={view.layout}
        onKeyDown={(e) => {
          const target = e.target as HTMLElement;
          if (!e.defaultPrevented && !target.closest("input,textarea,[contenteditable=true],[role=dialog]")) {
            const key = e.key.toLowerCase();
            if ((e.ctrlKey || e.metaKey) && !e.altKey && key === "z") {
              const action = e.shiftKey ? redo : undo;
              if (action) {
                e.preventDefault();
                action();
              }
            } else if (!isMacPlatform() && e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && key === "y") {
              if (redo) {
                e.preventDefault();
                redo();
              }
            }
          }
          e.stopPropagation();
        }}
      >
        <Header
          embedded={!!onOverrides}
          file={file}
          initialCsv={initial?.csv}
          jsonImportOpen={jsonImportOpen}
          setJsonImportOpen={setJsonImportOpen}
          onImportJson={handleImportJson}
          canWrite={canWrite}
          newRows={<NewRows links={links} renderEditor={renderEditor} />}
          transformViews={transformViews}
          rename={(title) => draft.change(note.local ? { local: { ...note.local, pageTitle: title } } : { title })}
          setIcon={(icon) => draft.change({ icon })}
          search={search}
          setSearch={setSearch}
          filterOpen={filterOpen}
          setFilterOpen={setFilterOpen}
          undo={undo}
          redo={redo}
          lock={() => {
            if (canWrite) {
              setLocal(undefined);
              draft.change({ database: { ...note.database!, locked: !db.locked } });
            }
          }}
          status={error ? t("notes.save.error") : saving ? t("notes.save.saving") : t("notes.save.saved")}
          error={error}
          recovery={draft.recovery}
          reload={() => void draft.reload().catch(message)}
          retry={() => void draft.mergeRetry().catch(message)}
        />
        {filterOpen && !readonly && <FilterBar key={view.id} requested={requested} handled={() => requestFilter(undefined)} />}
        <div className="db-work" ref={workRef}>
          <div className="db-layout">
            <Layout key={view.id} />
          </div>
          {starter && (
            <Starter
              close={closeStarter}
              csv={() => {
                file.current?.click();
                closeStarter();
              }}
              json={() => {
                setJsonImportOpen(true);
                closeStarter();
              }}
              choose={(key) => {
                if (update((d) => (key === "blank" ? addRow(d, {}, undefined, actor) : starterDocument(key)))) {
                  closeStarter();
                  if (key === "blank") {
                    requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(".db-data .db-sticky .db-value")?.click());
                  }
                }
              }}
            />
          )}
        </div>
        {row && <RowPeek row={row} side={side} links={links} renderEditor={renderEditor} />}
        {field !== undefined && <PropertyDialog property={field} open onClose={() => setField(undefined)} />}
        {pendingConfirm && (
          <Dialog
            open
            onOpenChange={(v) => {
              if (!v) {
                pendingConfirm.resolve(false);
                setPendingConfirm(null);
              }
            }}
          >
            <DialogContent className="db-dialog db-ui" aria-describedby={undefined}>
              <DialogTitle>{pendingConfirm.request.title}</DialogTitle>
              {pendingConfirm.request.body && <p className="db-muted text-[13.5px] leading-relaxed">{pendingConfirm.request.body}</p>}
              <div className="db-line db-end">
                <button
                  type="button"
                  onClick={() => {
                    pendingConfirm.resolve(false);
                    setPendingConfirm(null);
                  }}
                >
                  {pendingConfirm.request.cancelLabel || dt("cancel")}
                </button>
                <button
                  type="button"
                  className="db-primary"
                  onClick={() => {
                    pendingConfirm.resolve(true);
                    setPendingConfirm(null);
                  }}
                >
                  {pendingConfirm.request.confirmLabel || dt("confirm")}
                </button>
              </div>
            </DialogContent>
          </Dialog>
        )}
      </div>
    </DatabaseContext.Provider>
    </CellsContext.Provider>
    </UiContext.Provider>
    </CatalogContext.Provider>
    </ActionsContext.Provider>
  );
});

/** Callbacks that never change identity but always run the version from the latest render. */
function useStableActions<T extends { [K in keyof T]: (...args: never[]) => unknown }>(implementation: T): T {
  const latest = useRef(implementation);
  latest.current = implementation;
  return useMemo(() => {
    const names = Object.keys(latest.current) as (keyof T)[];
    return Object.fromEntries(
      names.map((name) => [name, (...args: never[]) => latest.current[name](...args)]),
    ) as unknown as T;
  }, []);
}
