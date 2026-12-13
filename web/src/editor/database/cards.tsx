import { useState, type CSSProperties, type DragEvent } from "react";
import { Archive, Copy, Plus } from "lucide-react";
import { databaseId, editProperty, editRow } from "../../../../src/core/database.ts";
import { databaseDocText } from "../../../../src/core/database-query.ts";
import { Media, Value } from "./cell";
import { calculation, GroupLabel } from "./table";
import {
  dt,
  isImage,
  label,
  Pop,
  RowIcon,
  strings,
  tone,
  useDb,
  type DatabaseProperty,
  type Group,
  type DatabaseRow,
  type CellValue,
} from "./shared";

export function Cover({ cover, fit }: { cover: string; fit?: "cover" | "contain" }) {
  return (
    <div
      className="db-cover"
      style={{
        background: cover.startsWith("files/") ? undefined : /^(linear|radial)-gradient\(/.test(cover) ? cover : tone(cover),
      }}
    >
      {cover.startsWith("files/") && <Media file={cover} fit={fit} preview />}
    </div>
  );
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
export function Badges({ row, board = false, calendarDate }: { row: DatabaseRow; board?: boolean; calendarDate?: string }) {
  const { props, view } = useDb();
  return (
    <div className="db-badges">
      {props
        .filter((p) => p.type !== "title" && p.id !== calendarDate && (!board || (p.id !== view.group?.propertyId && p.id !== view.subgroup?.propertyId)))
        .map((p) => (
          <span className="db-badge" title={p.name} key={p.id}>
            <Value row={row} p={p} passive />
          </span>
        ))}
    </div>
  );
}
function Tile({ row, group, lane }: { row: DatabaseRow; group?: Group; lane?: Group }) {
  const { readonly, title, open } = useDb();
  return (
    <div
      className="db-tile"
      tabIndex={0}
      role="button"
      aria-label={label(row, title)}
      data-card={row.id}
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
        <div className="db-row-title">
          <RowIcon row={row} />
          <span>{label(row, title)}</span>
        </div>
        <Badges row={row} board={!!group} />
      </div>
    </div>
  );
}
export function Gallery() {
  const { view, result, create, readonly } = useDb();
  return (
    <div className="db-gallery" data-size={view.size}>
      {result.rows.map((r) => (
        <Tile row={r} key={r.id} />
      ))}
      {!readonly && (
        <button className="db-add-tile" onClick={() => create()}>
          <Plus size={17} />
          {dt("new")}
        </button>
      )}
    </div>
  );
}
export function ListView() {
  const { result, view, title, open, readonly, duplicate, edit, create } = useDb();
  const list = (rows: DatabaseRow[]) =>
    rows.map((row) => (
      <div className={"db-item" + (view.wrap ? " db-wrap" : "")} key={row.id}>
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
            <span>{label(row, title)}</span>
          </div>
          <Badges row={row} />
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
    ));
  return (
    <div className="db-list">
      {view.group
        ? result.groups.map((g) => (
            <div key={g.key}>
              <GroupLabel group={g} />
              {!g.collapsed && list(g.rows)}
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
                options: [...(p.options ?? []), { id: databaseId(), name: name.trim(), group: "todo", color: "grey" }],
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

function membership(p: DatabaseProperty, key: string, old?: string, raw?: CellValue): CellValue {
  if (p.type === "checkbox") return key === "true";
  if (p.type === "multi_select" || p.type === "relation")
    return key ? [...new Set([...strings(raw).filter((id) => id !== old), key])] : [];
  return key || null;
}

export function Board() {
  const { view, result, db, readonly, create, update, property } = useDb();
  const p = db.properties.find((x) => x.id === view.group?.propertyId);
  const sub = db.properties.find((x) => x.id === view.subgroup?.propertyId);
  const [over, setOver] = useState<string>();
  if (!p) return <button onClick={() => property()}>{dt("addProperty")}</button>;
  const props = (group: Group, lane?: Group, row?: DatabaseRow, from?: { group: string; lane: string }) => ({
    [p.id]: membership(p, group.key, from?.group, row?.props[p.id]),
    ...(sub && lane ? { [sub.id]: membership(sub, lane.key, from?.lane, row?.props[sub.id]) } : {}),
  });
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
    update((d) => {
      const row = d.rows.find((r) => r.id === from.id);
      if (!row || row.id === anchor) return d;
      const next = editRow(d, row.id, { props: props(group, lane, row, from) });
      const moving = next.rows.find((r) => r.id === row.id)!;
      const all = next.rows.filter((r) => r !== moving).sort((a, b) => a.order - b.order);
      const below = tile && e.clientY > tile.getBoundingClientRect().top + tile.offsetHeight / 2;
      const idx = anchor ? all.findIndex((r) => r.id === anchor) + (below ? 1 : 0) : all.length;
      all.splice(idx, 0, moving);
      return { ...next, rows: all.map((r, order) => (r.order === order ? r : { ...r, order })) };
    });
  }
  const columns = (groups: Group[], lane?: Group) => (
    <div className="db-board" data-size={view.size}>
      {groups.map((g) => {
        const key = JSON.stringify([g.key, lane?.key]);
        return (
          <section
            key={key}
            data-column={g.key}
            data-over={over === key}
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
            <div className="db-line">
              <GroupLabel group={g} />
              {Object.entries(g.calculations).map(([id]) => {
                const prop = db.properties.find((x) => x.id === id)!;
                return (
                  <small key={id} title={prop.name} className="db-muted ml-auto">
                    {calculation(prop, g.calculations, view.calculations?.[id])}
                  </small>
                );
              })}
            </div>
            {!g.collapsed && (
              <>
                {g.rows.map((r) => (
                  <Tile key={r.id} row={r} group={g} lane={lane} />
                ))}
                {!readonly && (
                  <button className="db-add" onClick={() => create(props(g, lane))}>
                    <Plus size={15} />
                    {dt("new")}
                  </button>
                )}
              </>
            )}
          </section>
        );
      })}
      {!readonly && <AddGroup p={p} />}
    </div>
  );
  const lanes = [...new Map(result.groups.flatMap((g) => g.groups.map((l) => [l.key, l] as const))).values()];
  return (
    <div className="db-board-scroll" style={{ "--cols": result.groups.length } as CSSProperties}>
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
