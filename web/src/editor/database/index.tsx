import { useTouchDrag } from "./touch-drag";
import { useEffect, useMemo, useRef, useState } from "react";
import { api, type Note, type NoteSummary } from "@/lib/api";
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
function useRelated(note: Note) {
  const ids = JSON.stringify(
    note.database!.properties.flatMap((p) =>
      p.type === "relation" && p.databaseId && p.databaseId !== "self" ? [p.databaseId] : []
    )
  );
  const [docs, set] = useState<Record<string, DatabaseDoc>>({});
  useEffect(() => {
    const roots = JSON.parse(ids) as string[];
    if (!roots.length) {
      set({});
      return;
    }
    let live = true,
      busy = false;
    const stamps = new Map<string, string>();
    const known = new Map<string, DatabaseDoc>();
    const refresh = async () => {
      if (busy || document.hidden) return;
      busy = true;
      const todo = new Set(roots);
      let changed = false;
      for (const id of todo) {
        if (!live) break;
        if (id === note.id || id === "self") continue;
        try {
          if (!known.has(id) || (await api.noteStamp(id)).updated !== stamps.get(id)) {
            const n = await api.note(id);
            if (n.database && !n.archived && (!note.share || n.share?.space === note.share.space)) {
              stamps.set(id, n.updated);
              known.set(id, n.database);
              changed = true;
            } else changed = known.delete(id) || changed;
          }
          for (const p of known.get(id)?.properties ?? []) if (p.type === "relation" && p.databaseId) todo.add(p.databaseId);
        } catch {
          changed = known.delete(id) || changed;
        }
      }
      if (live && changed) set(Object.fromEntries(known));
      busy = false;
    };
    const follow = (e: Event) => {
      const { note: n } = (e as CustomEvent<{ note: Note }>).detail;
      if (!n.database || !known.has(n.id)) return;
      known.set(n.id, n.database);
      set(Object.fromEntries(known));
    };
    void refresh();
    const timer = setInterval(refresh, 4000);
    window.addEventListener(DATABASE_CHANGED, follow);
    return () => {
      live = false;
      clearInterval(timer);
      window.removeEventListener(DATABASE_CHANGED, follow);
    };
  }, [ids, note.id, note.share?.space]);
  return useMemo(() => ({ ...docs, [note.id]: note.database! }), [docs, note.database, note.id]);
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

export function DatabaseEditor({ source, initial, links, renderEditor, readOnly, overrides, onOverrides, onSaved, all }: Props) {
  const { t } = useI18n();
  const draft = useDatabaseDraft(source);
  const root = useTouchDrag();
  const { note, saving, error } = draft;
  const canWrite = !useReadOnly(note) && !readOnly;
  const readonly = !canWrite || !!note.database!.locked;
  const db = useMemo(() => linkedViews(note.database!, overrides), [note.database, overrides]);
  const related = useRelated(note);
  const [choices, setChoices] = useState<NoteSummary[]>([]);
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
  const { params } = useLocation();
  const link = !onOverrides && params.get("id") === note.id ? params.get("row") : null;
  useEffect(() => {
    if (link) open(link);
  }, [link]);
  const { past, future } = draft;
  const saved = useRef(note);
  useEffect(() => {
    if (saving || error || saved.current === note) return;
    saved.current = note;
    onSaved?.(note);
  }, [note, saving, error, onSaved]);
  useEffect(() => {
    let live = true;
    const load = () =>
      void api
        .databases()
        .then((list) => {
          if (live)
            setChoices(
              list.filter((n) => n.kind === "database" && !n.archived && (!note.share || note.share.space === n.share?.space))
            );
        })
        .catch(message);
    load();
    window.addEventListener("etude:notes-changed", load);
    return () => {
      live = false;
      window.removeEventListener("etude:notes-changed", load);
    };
  }, [note.id, note.share?.space]);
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
  const [minute, tick] = useState(0);
  useEffect(() => {
    const timer = setInterval(() => tick((t) => t + 1), 60000);
    return () => clearInterval(timer);
  }, []);
  const result = useMemo(() => queryDatabase(db, { view, databases: related, search }), [db, view, related, search, minute]);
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
}
