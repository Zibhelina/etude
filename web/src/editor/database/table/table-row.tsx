import type { CSSProperties, DragEvent, ReactElement } from "react";
import { GripVertical, Plus } from "lucide-react";
import { dt, tone, type DatabaseProperty, type DatabaseRow } from "../shared";
import type { RowInputs } from "../row-inputs";
import { GridCell } from "./grid-cell";

export interface RowRenderMeta {
  peeking: boolean;
  rowColor: string | undefined;
  cellColors: Record<string, string> | undefined;
  depth: number;
  hasChildren: boolean;
  childCount: number;
  expanded: boolean;
  parentTitle: string | undefined;
  inputs?: RowInputs;
}

export interface RowCacheEntry extends RowRenderMeta {
  selected: boolean;
  element: ReactElement;
}

export function SubitemAddRow({ depth, onAdd }: { depth: number; onAdd: () => void }) {
  return (
    <div
      className="db-gridline db-sub-row db-sub-add-row"
      style={{ "--depth": depth } as CSSProperties}
    >
      <div className="db-sticky">
        <span className="db-sub-indent" style={{ "--depth": depth } as CSSProperties}>
          <button type="button" className="db-add db-sub-add" onClick={onAdd}>
            <Plus size={14} />
            {dt("newSubitem")}
          </button>
        </span>
      </div>
    </div>
  );
}

export function databaseTableRow(
  row: DatabaseRow,
  selected: boolean,
  props: DatabaseProperty[],
  readonly: boolean,
  select: (id: string, checked: boolean) => void,
  insert: (row: DatabaseRow) => void,
  drop: (event: DragEvent, row: DatabaseRow) => void,
  frozenCount: number,
  stickyVars: string[],
  subMode: "nested" | "flattened" | "hidden" | "disabled",
  toggleColId: string | undefined,
  onToggleExpand: (rowId: string) => void,
  meta: RowRenderMeta,
  uid = ""
) {
  const rowStyle: CSSProperties = {};
  if (meta.rowColor) rowStyle["--row-tint" as keyof CSSProperties] = tone(meta.rowColor) as never;
  if (meta.depth > 0) rowStyle["--depth" as keyof CSSProperties] = meta.depth as never;

  const rowClasses = [
    "db-gridline",
    "db-data",
    meta.rowColor ? "db-row-tinted" : "",
    meta.depth > 0 ? "db-sub-row" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      role="row"
      key={row.id}
      data-row={row.id}
      className={rowClasses}
      data-selected={selected}
      data-peeking={meta.peeking ? "true" : undefined}
      style={Object.keys(rowStyle).length ? rowStyle : undefined}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-db-row")) e.preventDefault();
      }}
      onDrop={(e) => drop(e, row)}
    >
      {props.map((p, colIndex) => (
        <GridCell
          key={p.id}
          p={p}
          row={row}
          frozen={colIndex < frozenCount}
          freezeEdge={colIndex < frozenCount && colIndex === frozenCount - 1}
          stickyX={colIndex < frozenCount ? stickyVars[colIndex] : undefined}
          cellColor={meta.cellColors?.[p.id]}
          isToggleCol={subMode !== "disabled" && p.id === toggleColId}
          subMode={subMode}
          depth={meta.depth}
          hasChildren={meta.hasChildren}
          childCount={meta.childCount}
          expanded={meta.expanded}
          parentTitle={meta.parentTitle}
          onToggleExpand={onToggleExpand}
        />
      ))}
      {!readonly && (
        <div className="db-gutter">
          <button title={dt("insertBelow")} onClick={() => insert(row)}>
            <Plus size={15} />
          </button>
          <span title={dt("order")} draggable onDragStart={(e) => e.dataTransfer.setData("application/x-db-row", row.id)}>
            <GripVertical size={14} />
          </span>
          <input
            id={`db-select-row-${uid}-${row.id}`}
            name={`db_select_row_${row.id}`}
            type="checkbox"
            aria-label={dt("selectRow")}
            checked={selected}
            onChange={(e) => select(row.id, e.target.checked)}
          />
        </div>
      )}
    </div>
  );
}
