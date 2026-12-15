import { useTouchDrag } from "./touch-drag";
import { createContext, memo, useContext, useEffect, useMemo, useRef, useState } from "react";
import { api, isFsId, type Note, type NoteSummary } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useLocation } from "@/lib/router";
import { useReadOnly } from "@/components/note-share";
import type { NoteLinkOptions } from "../note-link";
import { addRow, addRows, checkDatabase, emptyDatabase, checkDatabaseView, databaseId, editRow, editView } from "../../../../src/core/database.ts";
import { inverseChanges } from "../../../../src/core/database-relations.ts";
import { queryDatabase } from "../../../../src/core/database-query.ts";
import { DATABASE_CHANGED, useDatabaseDraft } from "../database-events";
import {
  DatabaseContext,
  fieldOrder,
  message,
  moved,
  type DatabaseDoc,
  type DatabaseProperty,
  type DatabaseView,
  type Editor,
  type Overrides,
  type Workspace,
} from "./shared";
import { Header } from "./header";
import { NewRows, RowPeek } from "./row-peek";
import { PropertyDialog } from "./property";
import { Table } from "./table";
import { Board, Gallery, ListView } from "./cards";
import { Calendar, Timeline } from "./dates";
import { Starter, starterDocument } from "./setup";
import { boardTypes, FilterBar } from "./view-settings";
import "./database.css";

export const DatabaseWorkbenchActive = createContext(true);

const views = { table: Table, board: Board, gallery: Gallery, list: ListView, calendar: Calendar, timeline: Timeline };
interface Props {
  source: Note;
  initial?: { csv?: string; focus?: boolean };
  links: NoteLinkOptions;
  renderEditor?: Editor;
  readOnly?: boolean;
  overrides?: Overrides;
  onOverrides?: (value: Overrides) => void;
  onSaved?: (n: Note) => void;
  all?: NoteSummary[];
}

type Activity = { visible: boolean; settle(scope: string): void; onChange?: () => void };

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
    const timer = setInterval(() => tick(t => t + 1), 60_000);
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
    const generations = new Map(roots.map(id => [id, 0]));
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
      if (previous && targets(previous).some(target => !next.has(target)) && prune()) publish();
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
        // Archive and restore change the tree fingerprint without updating the body timestamp.
        const { stamp } = await api.notesTreeStamp();
        if (run === epoch && known.size && treeStamp !== stamp) {
          summaries = new Map((await api.notes()).map(n => [n.id, n]));
        }
        nextStamp = stamp;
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
          if (summaries && !isFsId(id)) {
            const summary = summaries.get(id);
            if (!summary || !permitted(summary)) {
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
        } catch {
          if (current()) remove(id);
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

function relationTargets(db: DatabaseDoc, owner: string) {
  return db.properties.flatMap(p =>
    p.type === "relation" && p.databaseId && p.databaseId !== "self" && p.databaseId !== owner ? [p.databaseId] : []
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
  return [emptyDatabase(), starterDocument("blank")].some(blank =>
    current === schema(checkDatabase(blank, () => ({ type: "doc", content: [] })))
  );
}

function linkedViews(db: DatabaseDoc, override?: Overrides) {
  if (!Array.isArray(override?.views)) return db;
  const views = override.views.flatMap((v) => {
    try {
      return [checkDatabaseView(v, db.properties)];
    } catch {
      return db.views.filter((x) => x.id === v?.id);
    }
  });
  return views.length ? { ...db, views, activeViewId: override.activeViewId } : db;
}

export function DatabaseEditor(props: Props) {
  const { source, onSaved, onOverrides } = props;
  const active = useContext(DatabaseWorkbenchActive);
  const draft = useDatabaseDraft(source, active);
  const { note, saving, error } = draft;
  const { activity, clock, settled } = useRefresh(draft.visible);
  const { t } = useI18n();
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
  useEffect(() => { catalogDirty.current = true; }, [note.id, note.share?.space]);
  useEffect(() => {
    let generation = 0;
    const load = () => {
      catalogDirty.current = true;
      if (!draft.visible || document.hidden) return;
      const run = ++generation;
      void api.databases().then((list) => {
        if (run !== generation) return;
        catalogDirty.current = false;
        const next = list.filter(n => n.kind === "database" && !n.archived && (!note.share || note.share.space === n.share?.space));
        setChoices(prev => prev.length === next.length && prev.every((n, i) => n.id === next[i].id && n.title === next[i].title) ? prev : next);
      }).catch(error => { if (run === generation) message(error); });
    };
    if (catalogDirty.current) load();
    window.addEventListener("etude:notes-changed", load);
    return () => {
      generation++;
      window.removeEventListener("etude:notes-changed", load);
    };
  }, [note.id, note.share?.space, draft.visible]);
  return <DatabasePresentation {...props} ready={ready} draft={draft} clock={clock} related={related} choices={choices} link={link} t={t} canWrite={canWrite} />;
}

type BodyProps = Props & {
  ready: boolean;
  draft: ReturnType<typeof useDatabaseDraft>;
  clock: { visible: boolean; minute: number };
  t: ReturnType<typeof useI18n>["t"];
  canWrite: boolean;
  related: Record<string, DatabaseDoc>;
  choices: NoteSummary[];
  link: string | null;
};

// Keep the writer and its acknowledgements live without reformatting a background table.
const DatabasePresentation = memo(
  (props: BodyProps) => props.ready ? <DatabaseBody {...props} /> : null,
  (previous, next) => !next.ready && previous.source.id === next.source.id,
);

const DatabaseBody = memo(function DatabaseBody({
  draft, initial, links, renderEditor, canWrite, overrides, onOverrides, all, clock, related, choices, link, t,
}: BodyProps) {
  const root = useTouchDrag();
  const { note, saving, error } = draft;
  const readonly = !canWrite || !!note.database!.locked;
  const db = useMemo(() => linkedViews(note.database!, overrides), [note.database, overrides]);
  const [search, setSearch] = useState("");
  const [filterOpen, setFilterOpen] = useState(false);
  const [requested, requestFilter] = useState<string>();
  const [side, setSide] = useState(false);
  const file = useRef<HTMLInputElement>(null);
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
  const open = (id: string | null, forceSide = false) => { setSide(forceSide); setPeek(id); };
  const [localView, setLocal] = useState<string>();
  useEffect(() => {
    if (initial?.focus) root.current?.querySelector<HTMLElement>(".db-data .db-sticky .db-value")?.click();
  }, []);
  useEffect(() => {
    if (link) open(link);
  }, [link]);
  const { past, future } = draft;
  const view = useMemo(() => {
    const selected = db.views.find((x) => x.id === (localView ?? db.activeViewId)) ?? db.views[0];
    if (
      selected.layout !== "board" ||
      (selected.group && db.properties.some((p) => p.id === selected.group?.propertyId && boardTypes.includes(p.type)))
    )
      return selected;
    const p = db.properties.find((p) => p.type === "status") ?? db.properties.find((p) => boardTypes.includes(p.type));
    return { ...selected, group: p ? { propertyId: p.id } : undefined };
  }, [db, localView]);
  const result = useMemo(() => queryDatabase(db, { view, databases: related, search }), [db, view, related, search, clock]);
  const row = peek ? db.rows.find((r) => r.id === peek) : undefined;
  const props = fieldOrder(db, view).filter((p) => !view.hidden?.includes(p.id));
  const update: Workspace["update"] = (fn) => {
    if (readonly) return false;
    const before = draft.latest().database!;
    try {
      const next = fn(before);
      if (next !== before) {
        // Project self-links before another local edit can race the server's inverse patch.
        const local = (doc: DatabaseDoc) => ({
          ...doc,
          properties: doc.properties.filter((p) => !p.databaseId || p.databaseId === "self" || p.databaseId === note.id),
        });
        const mirrored = inverseChanges(note.id, note.title, local(before), local(next), () => next).get(note.id);
        past.push(before);
        if (past.length > 60) past.shift();
        future.length = 0;
        draft.change({ database: mirrored ?? next });
      }
      return true;
    } catch (e) {
      message(e);
      return false;
    }
  };
  const rewind = (stack: DatabaseDoc[], other: DatabaseDoc[]) => {
    const before = draft.latest().database!,
      next = stack.pop();
    if (!next || readonly) return;
    other.push(before);
    draft.change({ database: { ...next, nextUniqueId: Math.max(before.nextUniqueId, next.nextUniqueId) } });
  };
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
      const { activeViewId, views } = fn(db);
      onOverrides({ activeViewId, views });
    } catch (e) {
      message(e);
    }
  }
  const setView = (patch: Partial<DatabaseView>) => transformViews((d) => editView(d, view.id, patch));
  const value: Workspace = {
    note,
    db,
    view,
    props,
    related,
    choices: [...choices, ...(all?.filter((n) => n.local && n.kind === "database" && !choices.some((x) => x.id === n.id)) ?? [])],
    readonly,
    result,
    title: props[0],
    open,
    update,
    setView,
    target: (p) => (!p.databaseId || p.databaseId === "self" ? db : related[p.databaseId]),
    edit: (r, patch) => update((d) => editRow(d, r.id, patch)),
    create: (props = {}, template) => {
      const id = databaseId();
      if (update((d) => addRow(d, { id, props }, template))) open(id);
    },
    duplicate: (rows) =>
      update((d) =>
        addRows(
          d,
          rows.map(({ icon, cover, props, doc }) => ({ icon, cover, props, doc })),
          null
        )
      ),
    setCell: (r, p, v) => update((d) => editRow(d, r.id, { props: { [p.id]: v } })),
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
      const key = sub ? "subgroup" : "group",
        spec = view[key];
      if (!spec) return;
      const ids = spec.collapsed ?? [];
      setView({ [key]: { ...spec, collapsed: ids.includes(g.key) ? ids.filter((id) => id !== g.key) : [...ids, g.key] } });
    },
  };
  if (draft.missing && !error) return <div role="status">{t("notes.database.unavailable")}</div>;
  const Layout = views[view.layout];
  const undo = !readonly && past.length ? () => rewind(past, future) : undefined;
  const redo = !readonly && future.length ? () => rewind(future, past) : undefined;
  return (
    <DatabaseContext.Provider value={value}>
      <div
        ref={root}
        className={"db-ui db-root" + (onOverrides ? " db-inline" : "")}
        data-layout={view.layout}
        onKeyDown={(e) => {
          if (
            (e.ctrlKey || e.metaKey) &&
            e.key.toLowerCase() === "z" &&
            !(e.target as HTMLElement).closest("input,textarea,[contenteditable=true]")
          ) {
            e.preventDefault();
            (e.shiftKey ? redo : undo)?.();
          }
          e.stopPropagation();
        }}
      >
        <Header
          embedded={!!onOverrides}
          file={file}
          initialCsv={initial?.csv}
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
          retry={() => draft.change({})}
        />
        {filterOpen && !readonly && <FilterBar key={view.id} requested={requested} handled={() => requestFilter(undefined)} />}
        <div className="db-work">
          <div className="db-layout">
            <Layout key={view.id} />
          </div>
          {starter && <Starter close={closeStarter} csv={() => { file.current?.click(); closeStarter(); }}
            choose={key => {
              if (update(d => key === "blank" ? addRow(d) : starterDocument(key))) {
                closeStarter();
                if (key === "blank") requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(".db-data .db-sticky .db-value")?.click());
              }
            }} />}
        </div>
        {row && <RowPeek row={row} side={side} links={links} renderEditor={renderEditor} />}
        {field !== undefined && <PropertyDialog original={field ?? undefined} close={() => setField(undefined)} />}
      </div>
    </DatabaseContext.Provider>
  );
});
