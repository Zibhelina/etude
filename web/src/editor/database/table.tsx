import { useMemo, useRef, useState, type DragEvent, type KeyboardEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowUp,
  Archive,
  Check,
  ChevronDown,
  ChevronRight,
  ChevronsLeft,
  Copy,
  EyeOff,
  Ellipsis,
  Filter,
  GripVertical,
  Pencil,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  addProperty,
  addRow,
  AGGREGATIONS,
  type DatabaseFilter,
  databaseId,
  editProperty,
  archiveRows,
  deleteRows,
  isComputed,
  removeProperty,
  updateRows,
} from "../../../../src/core/database.ts";
import { formatValue } from "../../../../src/core/database-query.ts";
import {
  dt,
  groupName,
  Glyph,
  Pop,
  RowIcon,
  useDb,
  type DatabaseProperty,
  type DatabaseRow,
  type CellValue,
  type Group,
} from "./shared";
import { AddProperty } from "./property";
import { Properties } from "./view-settings";
import { Cell, Field, TextInput, Value, Pill } from "./cell";

export function GroupLabel({ group, sub = false }: { group: Group; sub?: boolean }) {
  const { view, db, collapse } = useDb();
  const p = db.properties.find((p) => p.id === (sub ? view.subgroup : view.group)?.propertyId);
  const option = p?.options?.find((o) => o.id === group.key);
  const name = groupName(p, group, (sub ? view.subgroup : view.group)?.interval);
  return (
    <button type="button" aria-expanded={!group.collapsed} className="db-group" onClick={() => collapse(group, sub)}>
      {group.collapsed ? <ChevronRight size={15} /> : <ChevronDown size={15} />}
      {option ? <Pill option={option} /> : name}
      <small>{group.rows.length}</small>
    </button>
  );
}

function Header({ p }: { p: DatabaseProperty }) {
  const { view, setView, property, update, filter, order, readonly } = useDb();
  const sort = (direction: "asc" | "desc") =>
    setView({ sorts: [{ propertyId: p.id, direction }, ...(view.sorts?.filter((x) => x.propertyId !== p.id) ?? [])] });
  const isTitle = p.type === "title";
  const duplicate = () =>
    update((d) => {
      const id = databaseId();
      const clone = addProperty(d, {
        ...p,
        id,
        name: p.name + " " + dt("copy"),
        type: isTitle ? "text" : p.type,
        inverseId: undefined,
        inverseName: undefined,
      });
      if (isComputed(p.type)) return clone;
      return { ...clone, rows: clone.rows.map((r) => ({ ...r, props: { ...r.props, [id]: r.props[p.id] ?? null } })) };
    });
  return (
    <div
      role="columnheader"
      className={isTitle ? "db-sticky" : ""}
      draggable={!isTitle && !readonly}
      onDragStart={(e) => {
        e.dataTransfer.setData("application/x-db-column", p.id);
        e.dataTransfer.effectAllowed = "move";
      }}
      onDragOver={(e) => {
        if (!isTitle && e.dataTransfer.types.includes("application/x-db-column")) e.preventDefault();
      }}
      onDrop={(e) => {
        const id = e.dataTransfer.getData("application/x-db-column");
        if (id && !isTitle) {
          e.preventDefault();
          order(id, p.id);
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
              <label>
                <input
                  type="checkbox"
                  checked={!!p.wrap}
                  onChange={() => update((d) => editProperty(d, p.id, { wrap: !p.wrap }))}
                />
                {dt("wrap")}
              </label>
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
        {view.sorts?.some((s) => s.propertyId === p.id) && <ChevronDown size={13} />}
      </Pop>
      {!readonly && (
        <span
          className="db-resize"
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const handle = e.currentTarget,
              el = handle.parentElement!,
              grid = el.closest<HTMLElement>(".db-grid")!;
            const start = e.clientX,
              before = el.offsetWidth,
              ratio = before / el.getBoundingClientRect().width;
            let width = before;
            handle.setPointerCapture(e.pointerId);
            handle.onpointermove = (event) => {
              width = Math.min(720, Math.max(96, Math.round(before + (event.clientX - start) * ratio)));
              grid.style.setProperty("--col-" + p.id, width + "px");
            };
            handle.onlostpointercapture = () => {
              handle.onpointermove = null;
              setView({ widths: { ...view.widths, [p.id]: width } });
            };
          }}
        />
      )}
    </div>
  );
}

function pasteValue(p: DatabaseProperty, text: string): CellValue {
  if (!text) return null;
  if (p.options) {
    const options = p.options;
    const match = (v: string) => options.find((o) => o.name.toLowerCase() === v.toLowerCase())?.id ?? v;
    return p.type === "multi_select" ? text.split(/,\s*/).map(match) : match(text);
  }
  switch (p.type) {
    case "checkbox":
      return /^(true|1|yes|✓)$/i.test(text);
    case "number":
      return Number(text.replace(/[, $%€£]/g, ""));
    case "date": {
      const [start, end] = text.split(" → ");
      return { start, end };
    }
    case "files":
    case "relation":
    case "multi_select":
      return text.split(/,\s*/);
    default:
      return text;
  }
}
function GridCell({ p, row }: { p: DatabaseProperty; row: DatabaseRow }) {
  const { readonly, view, setCell, open, result } = useDb();
  const [editing, set] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const isTitle = p.type === "title",
    inline = ["title", "text", "number"].includes(p.type);
  const editable = !readonly && !isComputed(p.type);
  const move = (dx: number, dy: number, wrap = false) => {
    const cell = ref.current!,
      rows = [...cell.closest(".db-grid")!.querySelectorAll(".db-data")];
    const line = cell.parentElement!,
      idx = rows.indexOf(line),
      n = line.querySelectorAll('[role="gridcell"]').length;
    let c = [...line.children].indexOf(cell) + dx,
      r = idx + dy;
    if (wrap && c >= n) {
      c = 0;
      r++;
    } else if (wrap && c < 0) {
      c = n - 1;
      r--;
    }
    const target = rows[r]?.children[c] as HTMLElement | undefined;
    if (!target || target.getAttribute("role") !== "gridcell") return false;
    target.focus();
    const rect = target.getBoundingClientRect();
    const pinned = rows[r].querySelector(".db-sticky");
    if (pinned && pinned !== target) {
      const covered = pinned.getBoundingClientRect().right - rect.left;
      if (covered > 0) target.closest(".db-table-scroll")?.scrollBy(-covered, 0);
    }
    return true;
  };
  const key = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).closest("button") || editing || e.metaKey || e.ctrlKey || e.altKey) return;
    const steps: Record<string, [number, number]> = {
      ArrowLeft: [-1, 0],
      ArrowRight: [1, 0],
      ArrowUp: [0, -1],
      ArrowDown: [0, 1],
      Tab: [e.shiftKey ? -1 : 1, 0],
    };
    if (steps[e.key]) {
      if (!move(...steps[e.key], e.key === "Tab")) return;
    } else if (e.key === "Enter" && editable) {
      if (p.type === "checkbox") setCell(row, p, !row.props[p.id]);
      else set(true);
    } else if (e.key === " " && editable && p.type === "checkbox") setCell(row, p, !row.props[p.id]);
    else if (e.key === "Enter" && isTitle) open(row.id);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };
  return (
    <div
      ref={ref}
      role="gridcell"
      tabIndex={0}
      aria-label={p.name}
      className={(isTitle ? "db-sticky " : "") + (view.wrap || p.wrap ? "db-wrap" : "")}
      onKeyDown={key}
      onCopy={(e) => {
        if (editing) return;
        e.preventDefault();
        e.stopPropagation();
        const v = result.values[row.id][p.id];
        e.clipboardData.setData("text/plain", formatValue(p, v));
        if (!isComputed(p.type))
          e.clipboardData.setData("application/x-etude-cell", JSON.stringify({ id: p.id, value: row.props[p.id] ?? null }));
      }}
      onPaste={(e) => {
        if (!editable || editing) return;
        e.preventDefault();
        e.stopPropagation();
        const custom = e.clipboardData.getData("application/x-etude-cell");
        let data;
        try {
          data = custom ? JSON.parse(custom) : null;
        } catch {
          /* Use plain text for other clipboard formats. */
        }
        setCell(row, p, data?.id === p.id ? data.value : pasteValue(p, e.clipboardData.getData("text/plain")));
      }}
    >
      {isTitle && <RowIcon row={row} />}
      {inline ? (
        editing ? (
          <TextInput
            p={p}
            value={row.props[p.id]}
            change={(v) => setCell(row, p, v)}
            close={() => {
              set(false);
              ref.current?.focus();
            }}
            tab={(back) => move(back ? -1 : 1, 0, true)}
          />
        ) : (
          <span
            className="db-value"
            onClick={() => {
              if (editable) set(true);
              else if (isTitle) open(row.id);
            }}
          >
            <Value p={p} row={row} />
            {isTitle && !row.props[p.id] && <span className="db-muted">{dt("untitled")}</span>}
          </span>
        )
      ) : (
        <Cell p={p} row={row} editing={editing} onEditing={set} />
      )}
      {isTitle && !editing && (
        <button className="db-open" aria-label={dt("openSide")} title={dt("openSide")} onClick={() => open(row.id, true)}>
          <ChevronsLeft size={14} />
          {dt("open")}
        </button>
      )}
    </div>
  );
}

export function calculation(p: DatabaseProperty, values: Record<string, unknown>, op?: string) {
  const v = values[p.id];
  if (v == null) return "";
  const isPercent = Boolean(op?.startsWith("percent") || (p.format === "percent" && !op?.includes("count")));
  const displayValue = typeof v === "number" && Number.isFinite(v)
    ? isPercent
      ? Math.round(v * 10) / 10
      : Math.round(v * 100) / 100
    : v;
  return formatValue(
    op?.startsWith("percent") ? { ...p, format: "percent" } : op?.includes("count") ? { ...p, format: "number" } : p,
    displayValue,
  );
}
function Footer({ values, count }: { values: Record<string, unknown>; count: number }) {
  const { view, setView, props, readonly } = useDb();
  return (
    <div className="db-gridline db-foot">
      {props.map((p) => {
        const op = view.calculations?.[p.id] ?? (p.type === "title" ? "count_all" : "none");
        return (
          <div key={p.id} className={p.type === "title" ? "db-sticky" : ""}>
            <Pop
              disabled={readonly}
              label={dt("calculate") + " " + p.name}
              contentClass="db-calc-pop"
              body={(close) => (
                <>
                  {AGGREGATIONS.filter((x) => x !== "show_original").map((item) => (
                    <button
                      key={item}
                      className="db-calc-item"
                      data-selected={item === op}
                      onClick={() => {
                        setView({ calculations: { ...view.calculations, [p.id]: item } });
                        close();
                      }}
                    >
                      <span className="db-grow">{dt(item)}</span>
                      {item === op && <Check size={14} />}
                    </button>
                  ))}
                </>
              )}
            >
              <span className={op === "none" ? "db-hover" : ""}>{dt(op === "none" ? "calculate" : op === "count_all" ? "count" : op)}</span>
              <b>{op === "count_all" ? count : calculation(p, values, op)}</b>
            </Pop>
          </div>
        );
      })}
    </div>
  );
}
function BulkField({
  properties,
  apply,
  close,
}: {
  properties: DatabaseProperty[];
  apply: (props: Record<string, CellValue>) => void;
  close: () => void;
}) {
  const [p, set] = useState<DatabaseProperty>();
  const [value, change] = useState<CellValue>(null);
  if (!p)
    return (
      <>
        {properties
          .filter((x) => !isComputed(x.type))
          .map((x) => (
            <button key={x.id} onClick={() => set(x)}>
              <Glyph p={x} />
              {x.name}
            </button>
          ))}
      </>
    );
  const multiple = ["multi_select", "relation", "files"].includes(p.type);
  return (
    <>
      <Field p={p} value={value} close={close} change={(v) => (multiple ? change(v) : apply({ [p.id]: v }))} />
      {multiple && (
        <button className="db-primary" onClick={() => apply({ [p.id]: value })}>
          {dt("apply")}
        </button>
      )}
    </>
  );
}
function Bulk({ rows, clear }: { rows: DatabaseRow[]; clear: () => void }) {
  const { update, db, duplicate } = useDb();

  const operate = (action: "archive" | "delete" | DatabaseRow["props"]) => {
    if (action === "delete" && !confirm(dt("deleteRows"))) return;
    const ids = new Set(rows.map(r => r.id));
    if (update(d => {
      if (action === "delete") return deleteRows(d, ids);
      if (action === "archive") return archiveRows(d, ids);
      return updateRows(d, ids, { props: action });
    })) clear();
  };
  return createPortal(
    <div className="db-ui db-bulk">
      <button onClick={clear} title={dt("clear")}>
        <X size={15} />
        {rows.length}
      </button>
      <Pop
        label={dt("setProperty")}
        body={(close) => (
          <BulkField
            properties={db.properties}
            close={close}
            apply={(props) => {
              operate(props);
              close();
            }}
          />
        )}
      >
        <Pencil size={16} />
        {dt("edit")}
      </Pop>
      <button
        title={dt("duplicate")}
        onClick={() => {
          duplicate(rows);
          clear();
        }}
      >
        <Copy size={16} />
      </button>
      <button title={dt("archive")} onClick={() => operate("archive")}>
        <Archive size={16} />
      </button>
      <button title={dt("delete")} onClick={() => operate("delete")}>
        <Trash2 size={16} />
      </button>
    </div>,
    document.body
  );
}
function NewPage({ create }: { create: () => void }) {
  return <button className="db-add db-new-page" onClick={create}><Plus size={16} />{dt("newPage")}</button>;
}

export function Table() {
  const { props, result, view, create, update, open, readonly } = useDb();
  const [selected, set] = useState<string[]>([]);
  const selectedIds = useMemo(() => new Set(selected), [selected]);
  const rows = result.rows.filter((r) => selectedIds.has(r.id));
  const root = useRef<HTMLDivElement>(null);
  const insert = (after: DatabaseRow) => {
    const id = databaseId();
    if (update(d => {
      const fields = new Set([view.group?.propertyId, view.subgroup?.propertyId]);
      function inherit(filter: DatabaseFilter) {
        if ("rules" in filter) return filter.rules.forEach(inherit);
        const p = d.properties.find(p => p.id === filter.propertyId);
        if (p && ["status", "select", "multi_select", "relation", "date", "checkbox", "number"].includes(p.type))
          fields.add(p.id);
      }
      if (view.filter) inherit(view.filter);
      const props: DatabaseRow["props"] = {};
      for (const p of d.properties) {
        if (fields.has(p.id) && !isComputed(p.type) && p.id in after.props) props[p.id] = after.props[p.id];
      }
      const next = addRow(d, { id, props });
      const rows = d.rows.toSorted((a, b) => a.order - b.order);
      const at = rows.findIndex(r => r.id === after.id);
      rows.splice(at + 1, 0, next.rows.at(-1)!);
      return { ...next, rows: rows.map((r, order) => ({ ...r, order })) };
    })) requestAnimationFrame(() => {
      if (!root.current) return;
      const title = root.current.querySelector<HTMLElement>('[data-row="' + id + '"] .db-sticky .db-value');
      if (title) title.click();
      else open(id, true);
    });
  };
  const grid = props
    .map(
      (p) =>
        "var(--col-" +
        p.id +
        ", " +
        Math.min(
          720,
          Math.max(
            96,
            view.widths?.[p.id] ?? (p.type === "title" ? 302 : p.type === "date" ? 178 : p.type === "checkbox" ? 104 : 164)
          )
        ) +
        "px)"
    )
    .join(" ");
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
      return { ...d, rows: all.map((r, order) => ({ ...r, order })) };
    });
  };
  // Keep each row's JSX stable across selection changes. Editing and focus stay local to GridCell.
  const renderRow = useMemo(() => {
    const cache = new WeakMap<DatabaseRow, { selected: boolean; element: React.ReactElement }>();
    const select = (id: string, checked: boolean) =>
      set(current => checked ? [...current, id] : current.filter(key => key !== id));
    return (row: DatabaseRow, selected: boolean) => {
      const previous = cache.get(row);
      if (previous?.selected === selected) return previous.element;
      const element = databaseTableRow(row, selected, props, readonly, select, insert, drop);
      cache.set(row, { selected, element });
      return element;
    };
  }, [props, readonly, view, update, open]);
  function body(list: DatabaseRow[], values: Record<string, unknown>): ReactNode {
    return (
      <>
        {list.map(row => renderRow(row, selectedIds.has(row.id)))}
        {!readonly && !view.group && <NewPage create={() => create()} />}
        <Footer values={values} count={list.length} />
      </>
    );
  }
  return (
    <div className="db-table-scroll">
      <div
        role="grid"
        className="db-grid"
        ref={root}
        data-selecting={!!rows.length}
        style={
          {
            "--columns": grid + " max(76px,calc(var(--touch) * 2))",
            "--title-width": "var(--col-" + props[0].id + ", " + (view.widths?.[props[0].id] ?? 302) + "px)",
          } as React.CSSProperties
        }
      >
        <div role="row" className="db-gridline db-head">
          {props.map((p) => (
            <Header key={p.id} p={p} />
          ))}
          {!readonly && (
            <>
              <div className="db-line">
                <AddProperty compact />
                <Pop label={dt("properties")} align="end" body={<Properties />}><Ellipsis size={16} /></Pop>
              </div>
              <div className="db-gutter">
                <input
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
          ? result.groups.map((g) => (
              <div key={g.key}>
                <GroupLabel group={g} />
                {!g.collapsed && body(g.rows, g.calculations)}
              </div>
            ))
          : body(result.rows, result.calculations)}
        {!readonly && view.group && <NewPage create={() => create()} />}
        {!readonly && rows.length > 0 && <Bulk rows={rows} clear={() => set([])} />}
      </div>
    </div>
  );
}

function databaseTableRow(
  row: DatabaseRow,
  selected: boolean,
  props: DatabaseProperty[],
  readonly: boolean,
  select: (id: string, checked: boolean) => void,
  insert: (row: DatabaseRow) => void,
  drop: (event: DragEvent, row: DatabaseRow) => void,
) {
  return (
    <div
      role="row"
      key={row.id}
      data-row={row.id}
      className="db-gridline db-data"
      data-selected={selected}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes("application/x-db-row")) e.preventDefault();
      }}
      onDrop={(e) => drop(e, row)}
    >
      {props.map((p) => (
        <GridCell key={p.id} p={p} row={row} />
      ))}
      {!readonly && (
        <div className="db-gutter">
          <button title={dt("insertBelow")} onClick={() => insert(row)}><Plus size={15} /></button>
          <span title={dt("order")} draggable onDragStart={(e) => e.dataTransfer.setData("application/x-db-row", row.id)}>
            <GripVertical size={14} />
          </span>
          <input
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
