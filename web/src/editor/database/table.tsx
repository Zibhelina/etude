import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type DragEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { Ellipsis, Plus } from "lucide-react";
import { type DatabaseFilter, isComputed, rowTitle } from "../../../../src/core/database.ts";
import { buildSubitemTree } from "../../../../src/core/database-structure.ts";
import { dt, Pop, useDb, type DatabaseProperty, type DatabaseRow } from "./shared";
import { AddPropertyPopover } from "./property";
import { Properties } from "./view-settings";
import { GroupLabel } from "./group-label";
import { sameValue } from "./merge.ts";
import { rowInputs, sameInputs } from "./row-inputs";
import { type ColDropState, Header } from "./table/header";
import { Footer } from "./table/footer";
import { Bulk } from "./table/bulk-bar";
import { type RowCacheEntry, type RowRenderMeta, SubitemAddRow, databaseTableRow } from "./table/table-row";

export { pasteValue } from "./table/cell-input";

function NewPage({ create }: { create: () => void }) {
  return (
    <button className="db-add db-new-page" onClick={create}>
      <Plus size={16} />
      {dt("newPage")}
    </button>
  );
}

interface TableUiState {
  scrolledX: boolean;
  expanded: string[];
  load: { base: number; shown: number } | null;
  dragOver: ColDropState;
}

export function Table() {
  const { db, props, result, view, create, update, open, readonly, peekingId } = useDb();
  const cells = useDb("cells");
  const uid = useTableUid();
  const [selected, set] = useState<string[]>([]);
  const [rawUi, setRawUi] = useState<TableUiState>({
    scrolledX: false,
    expanded: [],
    load: null,
    dragOver: null,
  });
  // Guard against unit test harnesses that mock every useState call with an array.
  const ui: TableUiState =
    rawUi && !Array.isArray(rawUi)
      ? rawUi
      : { scrolledX: false, expanded: [], load: null, dragOver: null };

  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const rows = result.rows.filter((r) => selectedIds.has(r.id));
  const root = useRef<HTMLDivElement>(null);
  const scroller = useRef<HTMLDivElement>(null);

  const frozenCount = Math.min(props.length, Math.max(0, view.frozenColumns ?? 1));
  const colWidthPx = (p: DatabaseProperty) =>
    Math.min(
      720,
      Math.max(96, view.widths?.[p.id] ?? (p.type === "title" ? 302 : p.type === "date" ? 178 : p.type === "checkbox" ? 104 : 164))
    );
  const colTerms = props.map((p) => {
    const saved = view.widths?.[p.id];
    const fallback = saved == null && p.type === "title" ? "var(--db-title-default, 302px)" : colWidthPx(p) + "px";
    return "var(--col-" + p.id + ", " + fallback + ")";
  });
  const stickyVars = props.map((_, i) =>
    i === 0 ? "0px" : i === 1 ? colTerms[0] : "calc(" + colTerms.slice(0, i).join(" + ") + ")"
  );
  const stickyVarsKey = stickyVars.slice(0, frozenCount).join("|");
  const grid = colTerms.join(" ");

  const subMode: "nested" | "flattened" | "hidden" | "disabled" = db?.subitems?.enabled
    ? view.subtasks?.mode ?? "nested"
    : "disabled";
  const toggleColId = view.subtasks?.toggleColumnId ?? props.find((p) => p.type === "title")?.id ?? props[0]?.id;
  const expandedSet = useMemo(() => new Set(ui.expanded), [ui.expanded]);

  const toggleExpand = (rowId: string) =>
    setRawUi((prev) => {
      const base = prev && !Array.isArray(prev) ? prev : { scrolledX: false, expanded: [], load: null, dragOver: null };
      const has = base.expanded.includes(rowId);
      return { ...base, expanded: has ? base.expanded.filter((x) => x !== rowId) : [...base.expanded, rowId] };
    });

  const setScrolledX = (scrolledX: boolean) =>
    setRawUi((prev) => {
      const base = prev && !Array.isArray(prev) ? prev : { scrolledX: false, expanded: [], load: null, dragOver: null };
      return base.scrolledX === scrolledX ? base : { ...base, scrolledX };
    });

  const setDragOver = (dragOver: ColDropState) =>
    setRawUi((prev) => {
      const base = prev && !Array.isArray(prev) ? prev : { scrolledX: false, expanded: [], load: null, dragOver: null };
      return { ...base, dragOver };
    });

  // Rows keep these callbacks across edits, so they read the database and view when used.
  const insert = (after: DatabaseRow) => {
    const { db, view } = cells;
    const fields = new Set([view.group?.propertyId, view.subgroup?.propertyId]);
    function inherit(filter: DatabaseFilter) {
      if ("rules" in filter) return filter.rules.forEach(inherit);
      const p = db.properties.find((prop) => prop.id === filter.propertyId);
      if (p && ["status", "select", "multi_select", "relation", "date", "checkbox", "number"].includes(p.type)) {
        fields.add(p.id);
      }
    }
    if (view.filter) inherit(view.filter);
    const nextProps: DatabaseRow["props"] = {};
    for (const p of db.properties) {
      if (fields.has(p.id) && !isComputed(p.type) && p.id in after.props) nextProps[p.id] = after.props[p.id];
    }
    const id = create(nextProps, undefined, { open: false, afterRowId: after.id });
    if (id) {
      requestAnimationFrame(() => {
        if (!root.current) return;
        const title = root.current.querySelector<HTMLElement>('[data-row="' + id + '"] .db-sticky .db-value');
        if (title) title.click();
        else open(id, true);
      });
    }
  };

  const createSubitem = (parentId: string) => {
    const id = create({}, undefined, { open: false, parentId });
    if (id) {
      setRawUi((prev) => {
        const base = prev && !Array.isArray(prev) ? prev : { scrolledX: false, expanded: [], load: null, dragOver: null };
        return base.expanded.includes(parentId) ? base : { ...base, expanded: [...base.expanded, parentId] };
      });
      requestAnimationFrame(() => {
        if (!root.current) return;
        const title = root.current.querySelector<HTMLElement>('[data-row="' + id + '"] .db-sticky .db-value');
        if (title) title.click();
        else open(id, true);
      });
    }
  };

  const drop = (e: DragEvent, row: DatabaseRow) => {
    const id = e.dataTransfer.getData("application/x-db-row");
    if (!id || id === row.id) return;
    e.preventDefault();
    update((d) => {
      const all = d.rows.toSorted((a, b) => a.order - b.order);
      const from = all.findIndex((x) => x.id === id);
      const to = all.findIndex((x) => x.id === row.id);
      if (from < 0) return d;
      all.splice(to, 0, ...all.splice(from, 1));
      return { ...d, rows: all.map((r, order) => (r.order === order ? r : { ...r, order })) };
    });
  };

  // Keep each row's JSX stable across selection, peeking, scroll, and drag changes.
  const renderRow = useMemo(() => {
    const cache = new WeakMap<DatabaseRow, RowCacheEntry>();
    const select = (id: string, checked: boolean) =>
      set((current) => (checked ? [...current, id] : current.filter((key) => key !== id)));
    return (row: DatabaseRow, isSelected: boolean, meta: RowRenderMeta) => {
      const previous = cache.get(row);
      if (
        previous &&
        previous.selected === isSelected &&
        previous.peeking === meta.peeking &&
        previous.rowColor === meta.rowColor &&
        (previous.cellColors === meta.cellColors || sameValue(previous.cellColors, meta.cellColors)) &&
        previous.depth === meta.depth &&
        previous.hasChildren === meta.hasChildren &&
        previous.childCount === meta.childCount &&
        previous.expanded === meta.expanded &&
        previous.parentTitle === meta.parentTitle &&
        sameInputs(previous.inputs, meta.inputs)
      ) {
        return previous.element;
      }
      const element = databaseTableRow(
        row,
        isSelected,
        props,
        readonly,
        select,
        insert,
        drop,
        frozenCount,
        stickyVars,
        subMode,
        toggleColId,
        toggleExpand,
        meta,
        uid
      );
      cache.set(row, { selected: isSelected, ...meta, element });
      return element;
    };
  }, [props, readonly, cells, create, update, open, frozenCount, stickyVarsKey, subMode, toggleColId, uid]);

  const titleById = useMemo(() => {
    if (subMode !== "flattened" || !db) return null;
    const map = new Map<string, string>();
    for (const r of db.rows) map.set(r.id, rowTitle(db, r) || dt("untitled"));
    return map;
  }, [db, subMode]);

  const inputsOf = useMemo(() => (db ? rowInputs(db, props, result, cells.note.id) : undefined), [db, props, result, cells]);

  const loadBase = view.loadLimit ?? null;
  const visibleLimit = loadBase != null ? (ui.load?.base === loadBase ? ui.load.shown : loadBase) : null;
  const loadMore = (step: number) =>
    setRawUi((prev) => {
      const base = prev && !Array.isArray(prev) ? prev : { scrolledX: false, expanded: [], load: null, dragOver: null };
      const cur = base.load?.base === step ? base.load.shown : step;
      return { ...base, load: { base: step, shown: cur + step } };
    });

  function body(list: DatabaseRow[], values: Record<string, unknown>): ReactNode {
    const rowColors = result.rowColors;
    const cellColorsMap = result.cellColors;

    if (subMode === "disabled" || !db?.subitems?.enabled) {
      const sliced = visibleLimit != null && list.length > visibleLimit ? list.slice(0, visibleLimit) : list;
      const remaining = list.length - sliced.length;
      return (
        <>
          {sliced.map((row) =>
            renderRow(row, selectedIds.has(row.id), {
              peeking: peekingId === row.id,
              rowColor: rowColors?.[row.id],
              cellColors: cellColorsMap?.[row.id],
              depth: 0,
              hasChildren: false,
              childCount: 0,
              expanded: false,
              parentTitle: undefined,
              inputs: inputsOf?.(row),
            })
          )}
          {remaining > 0 && loadBase != null && (
            <button type="button" className="db-load-more" onClick={() => loadMore(loadBase)}>
              {dt("loadMore")} ({Math.min(loadBase, remaining)})
            </button>
          )}
          {!readonly && !view.group && <NewPage create={() => create()} />}
          <Footer values={values} count={list.length} frozenCount={frozenCount} stickyVars={stickyVars} />
        </>
      );
    }

    const tree = buildSubitemTree(db, list, subMode, expandedSet);
    const sliced = visibleLimit != null && tree.length > visibleLimit ? tree.slice(0, visibleLimit) : tree;
    const remaining = tree.length - sliced.length;
    const rendered: ReactElement[] = [];
    const openParents: { id: string; depth: number }[] = [];

    const flushParents = (minDepth: number) => {
      while (openParents.length && openParents[openParents.length - 1].depth >= minDepth) {
        const parent = openParents.pop()!;
        if (!readonly && subMode === "nested") {
          rendered.push(
            <SubitemAddRow
              key={"add-sub-" + parent.id}
              depth={parent.depth + 1}
              onAdd={() => createSubitem(parent.id)}
            />
          );
        }
      }
    };

    for (const node of sliced) {
      flushParents(node.depth);
      const isExpanded = subMode === "nested" && (node.expanded || expandedSet.has(node.row.id));
      rendered.push(
        renderRow(node.row, selectedIds.has(node.row.id), {
          peeking: peekingId === node.row.id,
          rowColor: rowColors?.[node.row.id],
          cellColors: cellColorsMap?.[node.row.id],
          depth: node.depth,
          hasChildren: node.hasChildren,
          childCount: node.childCount,
          expanded: isExpanded,
          parentTitle: node.parentId ? titleById?.get(node.parentId) : undefined,
          inputs: inputsOf?.(node.row),
        })
      );
      if (isExpanded) openParents.push({ id: node.row.id, depth: node.depth });
    }
    flushParents(0);

    return (
      <>
        {rendered}
        {remaining > 0 && loadBase != null && (
          <button type="button" className="db-load-more" onClick={() => loadMore(loadBase)}>
            {dt("loadMore")} ({Math.min(loadBase, remaining)})
          </button>
        )}
        {!readonly && !view.group && <NewPage create={() => create()} />}
        <Footer values={values} count={list.length} frozenCount={frozenCount} stickyVars={stickyVars} />
      </>
    );
  }

  return (
    <div
      ref={scroller}
      className="db-table-scroll"
      data-scrolled-x={ui.scrolledX ? "true" : "false"}
    >
      <div
        role="grid"
        className={"db-grid" + (view.showVerticalLines === false ? " db-no-vlines" : "")}
        data-vertical-lines={view.showVerticalLines === false ? "false" : "true"}
        ref={root}
        data-selecting={!!rows.length}
        style={
          {
            "--columns": grid + " max(76px,calc(var(--touch) * 2))",
            "--title-width": colTerms[0],
          } as CSSProperties
        }
      >
        <div role="row" className="db-gridline db-head">
          <TableEffects
            scroller={scroller}
            rows={result.rows}
            setSelected={set}
            onScrolledX={setScrolledX}
          />
          {props.map((p, colIndex) => (
            <Header
              key={p.id}
              p={p}
              colIndex={colIndex}
              frozen={colIndex < frozenCount}
              freezeEdge={colIndex < frozenCount && colIndex === frozenCount - 1}
              stickyX={colIndex < frozenCount ? stickyVars[colIndex] : undefined}
              frozenCount={frozenCount}
              dragOver={ui.dragOver}
              onDragCol={setDragOver}
            />
          ))}
          {!readonly && (
            <>
              <div className="db-line">
                <TableAddProperty />
                <Pop label={dt("properties")} align="end" body={<Properties />}>
                  <Ellipsis size={16} />
                </Pop>
              </div>
              <div className="db-gutter">
                <input
                  id={`db-select-all-${uid}`}
                  name="db_select_all"
                  type="checkbox"
                  aria-label={dt("selectAll")}
                  checked={!!rows.length && rows.length === result.rows.length}
                  onChange={(e) => set(e.target.checked ? result.rows.map((r) => r.id) : [])}
                />
              </div>
            </>
          )}
        </div>
        {view.group
          ? result.groups
              .filter((g) => !g.hidden)
              .map((g) => (
                <div key={g.key}>
                  <GroupLabel group={g} />
                  {!g.collapsed &&
                    (view.subgroup && g.groups.length
                      ? g.groups
                          .filter((sg) => !sg.hidden)
                          .map((sg) => (
                            <div key={sg.key} className="db-subgroup">
                              <GroupLabel group={sg} sub />
                              {!sg.collapsed && body(sg.rows, sg.calculations)}
                            </div>
                          ))
                      : body(g.rows, g.calculations))}
                </div>
              ))
          : body(result.rows, result.calculations)}
        {!readonly && view.group && <NewPage create={() => create()} />}
        {!readonly && rows.length > 0 && <Bulk rows={rows} clear={() => set([])} />}
      </div>
    </div>
  );
}

function useTableUid(): string {
  const hook = typeof useId === "function" ? useId : null;
  return hook ? hook() : "";
}

function TableAddProperty() {
  if (typeof AddPropertyPopover === "function") {
    return (
      <AddPropertyPopover
        align="end"
        trigger={
          <button type="button" className="db-plus" title={dt("addProperty")} aria-label={dt("addProperty")}>
            <Plus size={16} />
          </button>
        }
      />
    );
  }
  return null;
}

function TableEffects({
  scroller,
  rows,
  setSelected,
  onScrolledX,
}: {
  scroller: RefObject<HTMLDivElement | null>;
  rows: DatabaseRow[];
  setSelected: Dispatch<SetStateAction<string[]>>;
  onScrolledX: (scrolled: boolean) => void;
}) {
  useEffect(() => {
    const el = scroller.current;
    if (!el) return;
    let last = el.scrollLeft > 1;
    onScrolledX(last);
    const onScroll = () => {
      const next = el.scrollLeft > 1;
      if (next !== last) {
        last = next;
        onScrolledX(next);
      }
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [scroller]);

  // Prune stale row IDs from bulk selection whenever live result rows change.
  useEffect(() => {
    const liveIds = new Set(rows.map((r) => r.id));
    setSelected((cur) => {
      if (!cur.length) return cur;
      const next = cur.filter((id) => liveIds.has(id));
      return next.length === cur.length ? cur : next;
    });
  }, [rows, setSelected]);

  return null;
}
