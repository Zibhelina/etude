import { useMemo, useState, type CSSProperties, type DragEvent } from "react";
import { Archive, ChevronDown, ChevronRight, Copy, CornerDownRight, EyeOff, Plus } from "lucide-react";
import { databaseId, editProperty, editRow, isComputed, rowTitle, verificationStatus } from "../../../../src/core/database.ts";
import { databaseDocText } from "../../../../src/core/database-query.ts";
import { buildSubitemTree } from "../../../../src/core/database-structure.ts";
import { calculation } from "./calculation";
import { Value } from "./cell";
import { Cover } from "./cover";
import { GroupLabel } from "./group-label";
import { sameValue } from "./merge.ts";
import {
  dt,
  groupName,
  isImage,
  label,
  Pop,
  RowIcon,
  strings,
  tone,
  useDb,
  type DatabaseDoc,
  type DatabaseGrouping,
  type DatabaseProperty,
  type Group,
  type DatabaseRow,
  type CellValue,
} from "./shared";

function subitemChildrenMap(db: DatabaseDoc): Map<string, DatabaseRow[]> {
  const map = new Map<string, DatabaseRow[]>();
  if (!db.subitems?.enabled) return map;
  const { parentPropertyId, childPropertyId } = db.subitems;
  const byId = new Map<string, DatabaseRow>();
  for (const r of db.rows) if (!r.archived) byId.set(r.id, r);
  const seen = new Map<string, Set<string>>();
  const push = (parentId: string, child: DatabaseRow) => {
    if (parentId === child.id || !byId.has(parentId)) return;
    let set = seen.get(parentId);
    if (!set) {
      set = new Set();
      seen.set(parentId, set);
    }
    if (set.has(child.id)) return;
    set.add(child.id);
    let list = map.get(parentId);
    if (!list) {
      list = [];
      map.set(parentId, list);
    }
    list.push(child);
  };
  for (const r of db.rows) {
    if (r.archived) continue;
    const parentId = strings(r.props[parentPropertyId])[0];
    if (parentId) push(parentId, r);
    for (const childId of strings(r.props[childPropertyId])) {
      const child = byId.get(childId);
      if (child) push(r.id, child);
    }
  }
  return map;
}

function groupToneColor(p: DatabaseProperty | undefined, key: string, spec?: DatabaseGrouping): string | undefined {
  if (!p || !key) return undefined;
  if (p.type === "status" && spec?.statusBy === "group") {
    if (key === "todo") return "grey";
    if (key === "in_progress") return "blue";
    if (key === "complete") return "green";
    return undefined;
  }
  const opt = p.options?.find((o) => o.id === key);
  if (opt?.color) return opt.color;
  if (p.type === "checkbox") return key === "true" ? "green" : "grey";
  if (p.type === "verification") return key === "verified" ? "green" : key === "expired" ? "orange" : "grey";
  return undefined;
}

function Preview({ row }: { row: DatabaseRow }) {
  const { db, view } = useDb();
  if (view.preview === "content") {
    return (
      <div className="db-preview">
        {row.doc.content?.slice(0, 6).map((node, i) => {
          const text = databaseDocText({ type: "doc", content: [node] });
          return node.type === "heading" ? <b key={i}>{text}</b> : <div key={i}>{text}</div>;
        })}
      </div>
    );
  }
  const path =
    view.preview === "files"
      ? db.properties
          .filter((p) => p.type === "files")
          .flatMap((p) => strings(row.props[p.id]))
          .find(isImage)
      : view.preview === "cover"
      ? row.cover
      : null;
  return path ? <Cover cover={path} fit={view.fit} /> : null;
}

export function Badges({
  row,
  board = false,
  calendarDate,
  showLabel = false,
}: {
  row: DatabaseRow;
  board?: boolean;
  calendarDate?: string;
  showLabel?: boolean;
}) {
  const { props, view } = useDb();
  return (
    <div className="db-badges">
      {props
        .filter(
          (p) =>
            p.type !== "title" &&
            p.id !== calendarDate &&
            (!board || (p.id !== view.group?.propertyId && p.id !== view.subgroup?.propertyId))
        )
        .map((p) => (
          <span className="db-badge" title={p.name} key={p.id}>
            <Value row={row} p={p} passive showLabel={showLabel} />
          </span>
        ))}
    </div>
  );
}

function SubitemChips({ children, titleProp }: { children: DatabaseRow[]; titleProp: DatabaseProperty }) {
  const { open } = useDb();
  if (!children.length) return null;
  const shown = children.slice(0, 3);
  const extra = children.length - shown.length;
  return (
    <div className="db-sub-chips" onClick={(e) => e.stopPropagation()}>
      <span className="db-sub-count" title={dt("subitems")}>
        <CornerDownRight size={12} />
        {children.length}
      </span>
      {shown.map((child) => (
        <button
          type="button"
          key={child.id}
          className="db-sub-chip"
          title={label(child, titleProp)}
          onClick={(e) => {
            e.stopPropagation();
            open(child.id);
          }}
        >
          <span className="truncate">{label(child, titleProp)}</span>
        </button>
      ))}
      {extra > 0 && <span className="db-muted">+{extra}</span>}
    </div>
  );
}

function Tile({
  row,
  group,
  lane,
  subitems,
}: {
  row: DatabaseRow;
  group?: Group;
  lane?: Group;
  subitems?: DatabaseRow[];
}) {
  const { db, view, result, readonly, title, open, peekingId } = useDb();
  const titleProp = db.properties.find((p) => p.type === "title") ?? title;
  const hideTitle = view.layout === "gallery" && !!view.hidden?.includes(titleProp.id);
  const rowColor = result.rowColors?.[row.id];
  const cardLayout = view.cardLayout ?? "list";

  return (
    <div
      className={"db-tile" + (rowColor ? " db-row-tinted" : "")}
      tabIndex={0}
      role="button"
      aria-label={label(row, titleProp)}
      data-card={row.id}
      data-card-layout={cardLayout}
      data-peeking={peekingId === row.id ? "true" : undefined}
      style={rowColor ? ({ "--row-tint": tone(rowColor) } as CSSProperties) : undefined}
      draggable={!!group && !readonly}
      onDragStart={(e) => {
        if (!group) return;
        e.dataTransfer.effectAllowed = "move";
        e.dataTransfer.setData("application/x-db-card", JSON.stringify({ id: row.id, group: group.key, lane: lane?.key }));
      }}
      onClick={() => open(row.id)}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          open(row.id);
        }
      }}
    >
      <Preview row={row} />
      <div className="db-caption">
        {!hideTitle && (
          <div className="db-row-title">
            <RowIcon row={row} />
            <span>{label(row, titleProp)}</span>
          </div>
        )}
        <Badges row={row} board={!!group} showLabel={!!view.showPropertyNames} />
        {subitems && subitems.length > 0 && <SubitemChips children={subitems} titleProp={titleProp} />}
      </div>
    </div>
  );
}

export function Gallery() {
  const { db, view, result, create, readonly } = useDb();
  const [loadState, setLoadState] = useState<{ base: number; shown: number } | null>(null);
  const loadBase = view.loadLimit ?? null;
  const visibleLimit = loadBase != null ? (loadState?.base === loadBase ? loadState.shown : loadBase) : null;
  const loadMore = () => {
    if (loadBase == null) return;
    setLoadState((prev) => ({
      base: loadBase,
      shown: (prev?.base === loadBase ? prev.shown : loadBase) + loadBase,
    }));
  };

  const showSubitems = !!db.subitems?.enabled && (view.subtasks?.mode ?? "nested") !== "flattened" && (view.subtasks?.mode ?? "nested") !== "disabled";
  const childrenByParent = useMemo(() => (showSubitems ? subitemChildrenMap(db) : null), [db, showSubitems]);
  const cardLayout = view.cardLayout ?? "list";

  const renderGrid = (items: DatabaseRow[], showAdd: boolean) => {
    const sliced = visibleLimit != null && items.length > visibleLimit ? items.slice(0, visibleLimit) : items;
    const remaining = items.length - sliced.length;
    return (
      <>
        <div className="db-gallery" data-size={view.size} data-card-layout={cardLayout}>
          {sliced.map((r) => (
            <Tile row={r} key={r.id} subitems={childrenByParent?.get(r.id)} />
          ))}
          {showAdd && !readonly && (
            <button className="db-add-tile" onClick={() => create()}>
              <Plus size={17} />
              {dt("new")}
            </button>
          )}
        </div>
        {remaining > 0 && loadBase != null && (
          <button type="button" className="db-load-more" onClick={loadMore}>
            {dt("loadMore")} ({Math.min(loadBase, remaining)})
          </button>
        )}
      </>
    );
  };

  if (view.group && result.groups.length > 0) {
    return (
      <div className="db-gallery-groups">
        {result.groups
          .filter((g) => !g.hidden)
          .map((g) => (
            <div key={g.key} className="db-gallery-group">
              <GroupLabel group={g} />
              {!g.collapsed &&
                (view.subgroup && g.groups.length
                  ? g.groups
                      .filter((sg) => !sg.hidden)
                      .map((sg) => (
                        <div key={sg.key} className="db-subgroup">
                          <GroupLabel group={sg} sub />
                          {!sg.collapsed && renderGrid(sg.rows, false)}
                        </div>
                      ))
                  : renderGrid(g.rows, false))}
            </div>
          ))}
        {!readonly && (
          <button className="db-add" onClick={() => create()}>
            <Plus size={16} />
            {dt("new")}
          </button>
        )}
      </div>
    );
  }

  return renderGrid(result.rows, true);
}

export function ListView() {
  const { db, result, view, title, open, readonly, duplicate, edit, create, peekingId } = useDb();
  const titleProp = db.properties.find((p) => p.type === "title") ?? title;
  const [expanded, setExpanded] = useState<string[]>([]);
  const [loadState, setLoadState] = useState<{ base: number; shown: number } | null>(null);
  const expandedSet = useMemo(() => new Set(expanded), [expanded]);
  const toggleExpand = (id: string) =>
    setExpanded((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const subMode: "nested" | "flattened" | "hidden" | "disabled" = db.subitems?.enabled
    ? view.subtasks?.mode ?? "nested"
    : "disabled";
  const titleById = useMemo(() => {
    if (subMode !== "flattened") return null;
    const map = new Map<string, string>();
    for (const r of db.rows) map.set(r.id, rowTitle(db, r) || dt("untitled"));
    return map;
  }, [db, subMode]);

  const loadBase = view.loadLimit ?? null;
  const visibleLimit = loadBase != null ? (loadState?.base === loadBase ? loadState.shown : loadBase) : null;
  const loadMore = () => {
    if (loadBase == null) return;
    setLoadState((prev) => ({
      base: loadBase,
      shown: (prev?.base === loadBase ? prev.shown : loadBase) + loadBase,
    }));
  };

  const showPropertyNames = view.showPropertyNames !== false;

  const list = (rows: DatabaseRow[]) => {
    const nodes =
      subMode === "disabled"
        ? rows.map((row) => ({ row, depth: 0, parentId: null as string | null, hasChildren: false, childCount: 0, expanded: false }))
        : buildSubitemTree(db, rows, subMode, expandedSet);
    const sliced = visibleLimit != null && nodes.length > visibleLimit ? nodes.slice(0, visibleLimit) : nodes;
    const remaining = nodes.length - sliced.length;

    return (
      <>
        {sliced.map((node) => {
          const { row, depth, parentId, hasChildren, childCount } = node;
          const isExpanded = subMode === "nested" && node.expanded;
          const rowColor = result.rowColors?.[row.id];
          const itemStyle: CSSProperties = {};
          if (rowColor) itemStyle["--row-tint" as keyof CSSProperties] = tone(rowColor) as never;
          if (depth > 0) itemStyle["--depth" as keyof CSSProperties] = depth as never;
          const parentName = parentId ? titleById?.get(parentId) : undefined;

          return (
            <div
              className={
                "db-item" +
                (view.wrap ? " db-wrap" : "") +
                (rowColor ? " db-row-tinted" : "") +
                (depth > 0 ? " db-sub-row" : "")
              }
              data-peeking={peekingId === row.id ? "true" : undefined}
              style={Object.keys(itemStyle).length ? itemStyle : undefined}
              key={row.id}
            >
              {subMode === "nested" && hasChildren && (
                <button
                  type="button"
                  className="db-sub-toggle"
                  aria-expanded={isExpanded}
                  aria-label={dt(isExpanded ? "collapseSubitems" : "expandSubitems")}
                  onClick={(e) => {
                    e.stopPropagation();
                    toggleExpand(row.id);
                  }}
                >
                  {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                </button>
              )}
              <div
                role="button"
                tabIndex={0}
                className="db-list-row"
                onKeyDown={(e) => {
                  if (e.key === "Enter") open(row.id);
                }}
                onClick={() => open(row.id)}
              >
                <div className="db-row-title">
                  <RowIcon row={row} />
                  {subMode === "flattened" && parentName && (
                    <span className="db-sub-parent" title={parentName}>
                      {parentName} /
                    </span>
                  )}
                  <span>{label(row, titleProp)}</span>
                  {hasChildren && subMode !== "flattened" && !isExpanded && (
                    <span className="db-sub-count" title={dt("subitems")}>
                      {childCount}
                    </span>
                  )}
                </div>
                <Badges row={row} showLabel={showPropertyNames} />
              </div>
              {!readonly && (
                <div className="db-line db-hover">
                  <button title={dt("duplicate")} onClick={() => duplicate([row])}>
                    <Copy size={15} />
                  </button>
                  <button title={dt("archive")} onClick={() => edit(row, { archived: true })}>
                    <Archive size={15} />
                  </button>
                </div>
              )}
            </div>
          );
        })}
        {remaining > 0 && loadBase != null && (
          <button type="button" className="db-load-more" onClick={loadMore}>
            {dt("loadMore")} ({Math.min(loadBase, remaining)})
          </button>
        )}
      </>
    );
  };

  return (
    <div className="db-list">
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
                            {!sg.collapsed && list(sg.rows)}
                          </div>
                        ))
                    : list(g.rows))}
              </div>
            ))
        : list(result.rows)}
      {!readonly && (
        <button className="db-add" onClick={() => create()}>
          <Plus size={16} />
          {dt("new")}
        </button>
      )}
    </div>
  );
}

function AddGroup({ p }: { p: DatabaseProperty }) {
  const { property, update } = useDb();
  const [name, setName] = useState("");
  if (!p.options)
    return (
      <button className="db-add" onClick={() => property(p)}>
        {dt("editProperty")}
      </button>
    );
  return (
    <Pop
      label={dt("addGroup")}
      classes="db-add"
      body={(close) => {
        const add = () => {
          if (!name.trim()) return;
          if (
            update((db) =>
              editProperty(db, p.id, {
                options: [...(db.properties.find((x) => x.id === p.id)?.options ?? []), { id: databaseId(), name: name.trim(), group: "todo", color: "grey" }],
              })
            )
          ) {
            setName("");
            close();
          }
        };
        return (
          <>
            <input
              autoFocus
              value={name}
              placeholder={dt("name")}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") add();
              }}
            />
            <button onClick={add}>{dt("addGroup")}</button>
          </>
        );
      }}
    >
      <Plus size={16} />
      {dt("addGroup")}
    </Pop>
  );
}

function membership(
  p: DatabaseProperty,
  key: string,
  old?: string,
  raw?: CellValue,
  spec?: DatabaseGrouping
): CellValue {
  // A card that stays in its group keeps the exact value it has there.
  if (key && old === key && raw != null && p.type !== "status" && p.type !== "verification") return raw;
  if (p.type === "checkbox") return key === "true";
  if (p.type === "status" && spec?.statusBy === "group") {
    const current = raw == null ? undefined : p.options?.find((o) => o.id === raw);
    if (current && (current.group ?? "todo") === key) return raw!;
    const match = p.options?.find((o) => (o.group ?? "todo") === key);
    return match?.id ?? null;
  }
  if (p.type === "verification") {
    if (raw != null && verificationStatus(raw) === key) return raw;
    return key === "verified" ? { state: "verified", start: new Date().toISOString() } : { state: "unverified" };
  }
  if (p.type === "person") {
    if (!key) return [];
    const next = [...new Set([...strings(raw).filter((id) => id !== old), key])];
    return p.limit === 1 ? next.slice(-1) : next;
  }
  if (p.type === "multi_select" || p.type === "relation") {
    if (!key) return [];
    const next = [...new Set([...strings(raw).filter((id) => id !== old), key])];
    return p.type === "relation" && p.limit === 1 ? next.slice(-1) : next;
  }
  return key || null;
}

const emptyCell = (v: CellValue | undefined) => v == null || v === false || (Array.isArray(v) && !v.length);

/** The values a card takes on when it lands in a group and lane, without the ones it already has or cannot be given. */
export function boardMove(
  row: DatabaseRow | undefined,
  targets: { p: DatabaseProperty; key: string; old?: string; spec?: DatabaseGrouping }[]
): Record<string, CellValue> {
  const next: Record<string, CellValue> = {};
  for (const { p, key, old, spec } of targets) {
    if (isComputed(p.type)) continue;
    const raw = row?.props[p.id];
    const value = membership(p, key, old, raw, spec);
    if (row && (sameValue(value, raw) || (emptyCell(value) && emptyCell(raw)))) continue;
    next[p.id] = value;
  }
  return next;
}

export function Board() {
  const { view, setView, result, db, readonly, create, mutate, property, collapse } = useDb();
  const p = db.properties.find((x) => x.id === view.group?.propertyId);
  const sub = db.properties.find((x) => x.id === view.subgroup?.propertyId);
  const [over, setOver] = useState<string>();
  const [hiddenOpen, setHiddenOpen] = useState(true);
  const [colLimits, setColLimits] = useState<Record<string, number>>({});

  const showSubitems = !!db.subitems?.enabled && (view.subtasks?.mode ?? "nested") !== "flattened" && (view.subtasks?.mode ?? "nested") !== "disabled";
  const childrenByParent = useMemo(() => (showSubitems ? subitemChildrenMap(db) : null), [db, showSubitems]);

  if (!p) return <button onClick={() => property()}>{dt("addProperty")}</button>;

  const propsFor = (group: Group, lane?: Group, row?: DatabaseRow, from?: { group: string; lane: string }) =>
    boardMove(row, [
      { p, key: group.key, old: from?.group, spec: view.group },
      ...(sub && lane ? [{ p: sub, key: lane.key, old: from?.lane, spec: view.subgroup }] : []),
    ]);

  function drop(e: DragEvent, group: Group, lane?: Group) {
    setOver(undefined);
    const raw = e.dataTransfer.getData("application/x-db-card");
    if (!raw || readonly) return;
    e.preventDefault();
    let from;
    try {
      from = JSON.parse(raw);
    } catch {
      return;
    }
    if (!from?.id) return;
    const tile = (e.target as HTMLElement).closest<HTMLElement>("[data-card]");
    const anchor = tile?.dataset.card;
    mutate((d, { actor }) => {
      const row = d.rows.find((r) => r.id === from.id);
      if (!row || row.id === anchor) return d;
      const nextProps = propsFor(group, lane, row, from);
      const changedProps = Object.keys(nextProps);
      const next = changedProps.length ? editRow(d, row.id, { props: nextProps }, actor) : d;
      const moving = next.rows.find((r) => r.id === row.id)!;
      const all = next.rows.filter((r) => r !== moving).sort((a, b) => a.order - b.order);
      const below = tile && e.clientY > tile.getBoundingClientRect().top + tile.offsetHeight / 2;
      const idx = anchor ? all.findIndex((r) => r.id === anchor) + (below ? 1 : 0) : all.length;
      all.splice(idx, 0, moving);
      if (!changedProps.length && all.every((r, order) => r.order === order)) return d;
      return {
        doc: { ...next, rows: all.map((r, order) => (r.order === order ? r : { ...r, order })) },
        editedRows: changedProps.length ? [{ rowId: row.id, changedProps, beforeRow: row }] : [],
      };
    });
  }

  const unhideGroup = (groupKey: string) => {
    if (!view.group) return;
    setView({
      group: {
        ...view.group,
        hidden: (view.group.hidden ?? []).filter((id) => id !== groupKey),
      },
    });
  };

  const cardLayout = view.cardLayout ?? "list";
  const loadBase = view.loadLimit ?? null;

  const columns = (groups: Group[], lane?: Group) => {
    const visibleGroups = groups.filter((g) => !g.hidden);
    const hiddenGroups = groups.filter((g) => g.hidden);

    return (
      <div className="db-board" data-size={view.size} data-card-layout={cardLayout}>
        {visibleGroups.map((g) => {
          const key = JSON.stringify([g.key, lane?.key]);
          const groupColor = groupToneColor(p, g.key, view.group);
          const colored = Boolean(view.colorColumns && groupColor);
          const colTitle = groupName(p, g, view.group?.interval);
          const colLimit = loadBase != null ? (colLimits[key] ?? loadBase) : null;
          const shownRows = colLimit != null && g.rows.length > colLimit ? g.rows.slice(0, colLimit) : g.rows;
          const remaining = g.rows.length - shownRows.length;

          return (
            <section
              key={key}
              data-column={g.key}
              data-over={over === key}
              data-color-col={colored ? "true" : undefined}
              style={colored && groupColor ? ({ "--col-tone": tone(groupColor) } as CSSProperties) : undefined}
              className={"db-column" + (g.collapsed ? " collapsed" : "")}
              onDragOver={(e) => {
                if (!readonly && e.dataTransfer.types.includes("application/x-db-card")) {
                  e.preventDefault();
                  setOver(key);
                }
              }}
              onDragLeave={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(undefined);
              }}
              onDrop={(e) => drop(e, g, lane)}
            >
              {g.collapsed ? (
                <div className="db-line">
                  <button
                    type="button"
                    className="db-group db-col-rail"
                    aria-expanded={false}
                    aria-label={colTitle}
                    title={colTitle}
                    onClick={() => collapse(g)}
                  >
                    <ChevronRight size={15} className="db-col-rail-chevron" />
                    <small className="db-col-rail-count">{g.rows.length}</small>
                    <span className="db-col-rail-title">
                      {groupColor && (
                        <i
                          className="db-col-rail-dot"
                          style={{
                            display: "inline-block",
                            width: 7,
                            height: 7,
                            borderRadius: "50%",
                            marginBottom: 6,
                            background: tone(groupColor),
                          }}
                        />
                      )}
                      {colTitle}
                    </span>
                  </button>
                </div>
              ) : (
                <>
                  <div className="db-line db-col-head">
                    <GroupLabel group={g} />
                    {Object.entries(g.calculations).map(([id]) => {
                      const prop = db.properties.find((x) => x.id === id);
                      if (!prop) return null;
                      return (
                        <small key={id} title={prop.name} className="db-muted ml-auto">
                          {calculation(prop, g.calculations, view.calculations?.[id])}
                        </small>
                      );
                    })}
                  </div>
                  {shownRows.map((r) => (
                    <Tile key={r.id} row={r} group={g} lane={lane} subitems={childrenByParent?.get(r.id)} />
                  ))}
                  {remaining > 0 && loadBase != null && (
                    <button
                      type="button"
                      className="db-load-more"
                      onClick={() =>
                        setColLimits((cur) => ({ ...cur, [key]: (cur[key] ?? loadBase) + loadBase }))
                      }
                    >
                      {dt("loadMore")} ({Math.min(loadBase, remaining)})
                    </button>
                  )}
                  {!readonly && (
                    <button className="db-add" onClick={() => create(propsFor(g, lane))}>
                      <Plus size={15} />
                      {dt("new")}
                    </button>
                  )}
                </>
              )}
            </section>
          );
        })}
        {hiddenGroups.length > 0 && (
          <aside className="db-hidden-groups" aria-label={dt("hiddenGroups")}>
            <button
              type="button"
              className="db-hidden-groups-toggle"
              aria-expanded={hiddenOpen}
              onClick={() => setHiddenOpen((v) => !v)}
            >
              <EyeOff size={14} />
              <span>
                {dt("hiddenGroups")} ({hiddenGroups.length})
              </span>
            </button>
            {hiddenOpen && (
              <div className="db-hidden-groups-list">
                {hiddenGroups.map((hg) => {
                  const hKey = "hidden:" + JSON.stringify([hg.key, lane?.key]);
                  const hgColor = groupToneColor(p, hg.key, view.group);
                  const hgTitle = groupName(p, hg, view.group?.interval);
                  return (
                    <button
                      type="button"
                      key={hKey}
                      className="db-hidden-group-pill"
                      data-column={hg.key}
                      data-over={over === hKey}
                      title={dt("showGroup") + ": " + hgTitle}
                      onClick={() => !readonly && unhideGroup(hg.key)}
                      onDragOver={(e) => {
                        if (!readonly && e.dataTransfer.types.includes("application/x-db-card")) {
                          e.preventDefault();
                          setOver(hKey);
                        }
                      }}
                      onDragLeave={(e) => {
                        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver(undefined);
                      }}
                      onDrop={(e) => drop(e, hg, lane)}
                    >
                      {hgColor && <i className="db-col-rail-dot" style={{ background: tone(hgColor) }} />}
                      <span className="truncate">{hgTitle}</span>
                      <small>{hg.rows.length}</small>
                    </button>
                  );
                })}
              </div>
            )}
          </aside>
        )}
        {!readonly && <AddGroup p={p} />}
      </div>
    );
  };

  const lanes = [...new Map(result.groups.flatMap((g) => g.groups.map((l) => [l.key, l] as const))).values()].filter(
    (l) => !l.hidden
  );

  return (
    <div className="db-board-scroll" style={{ "--cols": result.groups.filter((g) => !g.hidden).length } as CSSProperties}>
      {sub && lanes.length
        ? lanes.map((lane) => {
            const groups = result.groups.map((g) => {
              const child = g.groups.find((l) => l.key === lane.key);
              return { ...g, rows: child?.rows ?? [], calculations: child?.calculations ?? {} };
            });
            return (
              <div className="db-lane" key={lane.key}>
                <GroupLabel sub group={{ ...lane, rows: groups.flatMap((g) => g.rows) }} />
                {!lane.collapsed && columns(groups, lane)}
              </div>
            );
          })
        : columns(result.groups)}
    </div>
  );
}
