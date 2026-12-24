import type { CSSProperties } from "react";
import { ArrowDown, ArrowLeftToLine, ArrowRightToLine, ArrowUp, Copy, EyeOff, Filter, Pencil, Pin, PinOff, Trash2 } from "lucide-react";
import {
  addProperty,
  databaseId,
  editProperty,
  editView,
  isComputed,
  removeProperty,
  uniquePropertyName,
} from "../../../../../src/core/database.ts";
import { dt, fieldOrder, Glyph, Pop, useDb, type DatabaseProperty } from "../shared";
import { useColumnResize } from "./use-column-resize";

export type ColDropState = { id: string; side: "before" | "after" } | null;

export function Header({
  p,
  colIndex,
  frozen,
  freezeEdge,
  stickyX,
  frozenCount,
  dragOver,
  onDragCol,
}: {
  p: DatabaseProperty;
  colIndex: number;
  frozen: boolean;
  freezeEdge: boolean;
  stickyX?: string;
  frozenCount: number;
  dragOver: ColDropState;
  onDragCol: (next: ColDropState) => void;
}) {
  const { db, view, setView, property, update, filter, readonly } = useDb();
  const { head, startResize } = useColumnResize(p);
  const sortIndex = view.sorts?.findIndex((s) => s.propertyId === p.id) ?? -1;
  const sortSpec = sortIndex >= 0 ? view.sorts?.[sortIndex] : undefined;
  const sortCount = view.sorts?.length ?? 0;
  const sort = (direction: "asc" | "desc") =>
    setView({ sorts: [{ propertyId: p.id, direction }, ...(view.sorts?.filter((x) => x.propertyId !== p.id) ?? [])] });
  const isTitle = p.type === "title";

  const duplicate = () =>
    update((d) => {
      const id = databaseId();
      const cloneName = uniquePropertyName(d, p.name + " " + dt("copy"));
      const clone = addProperty(d, {
        ...p,
        id,
        name: cloneName,
        type: isTitle ? "text" : p.type,
        inverseId: undefined,
        inverseName: undefined,
      });
      if (isComputed(p.type)) return clone;
      return {
        ...clone,
        rows: clone.rows.map((r) => ({ ...r, props: { ...r.props, [id]: r.props[p.id] ?? null } })),
      };
    });

  const insertAdjacent = (direction: "left" | "right") => {
    const id = databaseId();
    let nextOrder: string[] | null = null;
    const ok = update((d) => {
      const name = uniquePropertyName(d, dt("property"));
      const next = addProperty(d, { id, name, type: "text" });
      const ids = fieldOrder(next, view)
        .map((x) => x.id)
        .filter((x) => x !== id);
      const idx = ids.indexOf(p.id);
      if (idx >= 0) {
        const at = direction === "left" ? Math.max(1, idx) : idx + 1;
        ids.splice(at, 0, id);
      } else {
        ids.push(id);
      }
      nextOrder = ids;
      return next.views.some((v) => v.id === view.id) ? editView(next, view.id, { propertyOrder: ids }) : next;
    });
    if (ok && nextOrder && !db.views.some((v) => v.id === view.id)) {
      setView({ propertyOrder: nextOrder });
    }
  };

  const dropSide = dragOver?.id === p.id ? dragOver.side : undefined;
  const SortIcon = sortSpec ? (sortSpec.direction === "asc" ? ArrowUp : ArrowDown) : null;
  const headStyle: CSSProperties = {};
  if (frozen && stickyX) headStyle["--sticky-x" as keyof CSSProperties] = stickyX as never;
  if (dropSide === "before") headStyle.boxShadow = "inset 2px 0 0 var(--primary)";
  else if (dropSide === "after") headStyle.boxShadow = "inset -2px 0 0 var(--primary)";

  return (
    <div
      ref={head}
      role="columnheader"
      className={frozen ? "db-sticky" : ""}
      data-freeze-edge={freezeEdge ? "true" : undefined}
      data-drop-col={dropSide}
      style={Object.keys(headStyle).length ? headStyle : undefined}
      draggable={!isTitle && !readonly}
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-db-column", p.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragEnd={() => onDragCol(null)}
      onDragOver={(e) => {
        if (!isTitle && e.dataTransfer.types.includes("application/x-db-column")) {
          e.preventDefault();
          const rect = e.currentTarget.getBoundingClientRect();
          const side: "before" | "after" = e.clientX < rect.left + rect.width / 2 ? "before" : "after";
          if (dragOver?.id !== p.id || dragOver.side !== side) onDragCol({ id: p.id, side });
        }
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null) && dragOver?.id === p.id) {
          onDragCol(null);
        }
      }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData("application/x-db-column");
        const side = dropSide ?? "before";
        onDragCol(null);
        if (id && id !== p.id && !isTitle) {
          e.preventDefault();
          const ids = fieldOrder(db, view).map((x) => x.id);
          const fromIdx = ids.indexOf(id);
          if (fromIdx < 0) return;
          ids.splice(fromIdx, 1);
          const targetIdx = ids.indexOf(p.id);
          if (targetIdx < 0) return;
          ids.splice(side === "after" ? targetIdx + 1 : Math.max(1, targetIdx), 0, id);
          setView({ propertyOrder: ids });
        }
      }}
    >
      <Pop
        disabled={readonly}
        label={p.name}
        classes="db-head-button"
        body={(close) => {
          const action = (f: () => void) => () => {
            close();
            f();
          };
          return (
            <>
              <button onClick={action(() => property(p))}>
                <Pencil size={15} />
                {dt("editProperty")}
              </button>
              <button onClick={action(() => sort("asc"))}>
                <ArrowUp size={15} />
                {dt("asc")}
              </button>
              <button onClick={action(() => sort("desc"))}>
                <ArrowDown size={15} />
                {dt("desc")}
              </button>
              <button onClick={action(() => filter(p))}>
                <Filter size={15} />
                {dt("filter")}
              </button>
              <hr className="db-sep" />
              <button onClick={action(() => setView({ frozenColumns: colIndex + 1 }))}>
                <Pin size={15} />
                {dt("freezeUpToColumn")}
              </button>
              {frozenCount > 0 && (
                <button onClick={action(() => setView({ frozenColumns: 0 }))}>
                  <PinOff size={15} />
                  {dt("unfreezeColumns")}
                </button>
              )}
              <label>
                <input
                  type="checkbox"
                  checked={!!p.wrap}
                  onChange={() => update((d) => editProperty(d, p.id, { wrap: !p.wrap }))}
                />
                {dt("wrap")}
              </label>
              <hr className="db-sep" />
              {!isTitle && (
                <button onClick={action(() => insertAdjacent("left"))}>
                  <ArrowLeftToLine size={15} />
                  {dt("insertLeft")}
                </button>
              )}
              <button onClick={action(() => insertAdjacent("right"))}>
                <ArrowRightToLine size={15} />
                {dt("insertRight")}
              </button>
              {!isTitle && (
                <button onClick={action(() => setView({ hidden: [...(view.hidden ?? []), p.id] }))}>
                  <EyeOff size={15} />
                  {dt("hide")}
                </button>
              )}
              <button onClick={action(duplicate)}>
                <Copy size={15} />
                {dt("duplicate")}
              </button>
              {!isTitle && (
                <button
                  className="db-danger"
                  onClick={action(() => {
                    if (confirm(dt("deleteProperty"))) update((d) => removeProperty(d, p.id));
                  })}
                >
                  <Trash2 size={15} />
                  {dt("delete")}…
                </button>
              )}
            </>
          );
        }}
      >
        <Glyph p={p} />
        <span className="truncate">{p.name}</span>
        {SortIcon && (
          <span className="db-sort-indicator" aria-label={dt(sortSpec!.direction)}>
            <SortIcon size={13} />
            {sortCount > 1 && <span className="db-sort-rank">{sortIndex + 1}</span>}
          </span>
        )}
      </Pop>
      {!readonly && (
        <span
          className="db-resize"
          onPointerDown={startResize}
        />
      )}
    </div>
  );
}
