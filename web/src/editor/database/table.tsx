import {
  useEffect,
  useId,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type Dispatch,
  type DragEvent,
  type KeyboardEvent,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";
import { createPortal } from "react-dom";
import {
  ArrowDown,
  ArrowLeftToLine,
  ArrowRightToLine,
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
  Pin,
  PinOff,
  Plus,
  Trash2,
  X,
} from "lucide-react";
import {
  addProperty,
  AGGREGATIONS,
  archiveRows,
  type DatabaseFilter,
  databaseId,
  deleteRows,
  editProperty,
  editView,
  isComputed,
  removeProperty,
  rowTitle,
  uniquePropertyName,
  updateRows,
} from "../../../../src/core/database.ts";
import { formatValue } from "../../../../src/core/database-query.ts";
import {
  buildSubitemTree,
  deleteRowsWithSubitems,
  duplicateRowWithSubitems,
  subitemDescendants,
} from "../../../../src/core/database-structure.ts";
import {
  dt,
  fieldOrder,
  Glyph,
  Pop,
  RowIcon,
  tone,
  useDb,
  type DatabaseProperty,
  type DatabaseRow,
  type CellValue,
} from "./shared";
import { AddPropertyPopover } from "./property";
import { Properties } from "./view-settings";
import { calculation } from "./calculation";
import { Cell, Field, parseNumber, TextInput, Value } from "./cell";
import { GroupLabel } from "./group-label";
import { sameValue } from "./merge.ts";
import { followPointer } from "./pointer-drag";
import { rowInputs, sameInputs, type RowInputs } from "./row-inputs";

const PRINTABLE_INLINE_TYPES = new Set(["title", "text", "number", "url", "email", "phone"]);
const BULK_DRAFT_TYPES = new Set(["title", "text", "number", "url", "email", "phone"]);

type ColDropState = { id: string; side: "before" | "after" } | null;

function Header({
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
  const live = useDb("cells");
  const head = useRef<HTMLDivElement>(null);
  const stopResize = useRef<(() => void) | undefined>(undefined);
  const savedWidth = view.widths?.[p.id];
  // The width drawn during a drag gives way as soon as the saved one renders, so undo and resets show through.
  const clearDrawnWidth = () => {
    head.current?.closest<HTMLElement>(".db-grid")?.style.removeProperty("--col-" + p.id);
  };
  useLayoutEffect(clearDrawnWidth, [savedWidth, p.id]);
  useEffect(() => () => stopResize.current?.(), []);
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
          onPointerDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
            const handle = e.currentTarget,
              el = handle.parentElement!,
              grid = el.closest<HTMLElement>(".db-grid")!;
            const start = e.clientX,
              before = el.offsetWidth,
              ratio = before / el.getBoundingClientRect().width;
            const widthAt = (x: number) => Math.min(720, Math.max(96, Math.round(before + (x - start) * ratio)));
            const draw = (width: number) => grid.style.setProperty("--col-" + p.id, width + "px");
            handle.setPointerCapture(e.pointerId);
            stopResize.current?.();
            stopResize.current = followPointer(
              handle,
              e,
              (spot) => draw(widthAt(spot.x)),
              (spot) => {
                const width = spot && spot.reach > 0 ? widthAt(spot.x) : before;
                if (width === before) return clearDrawnWidth();
                draw(width);
                setView({ widths: { ...live.view.widths, [p.id]: width } });
                // A refused change never renders a new width, so drop the drawn one shortly after.
                requestAnimationFrame(() => requestAnimationFrame(clearDrawnWidth));
              },
            );
          }}
        />
      )}
    </div>
  );
}

export function pasteValue(p: DatabaseProperty, text: string): CellValue {
  const trimmed = text.trim();
  if (!trimmed) return p.type === "title" ? "" : null;
  if (p.options) {
    const options = p.options;
    const match = (v: string) => options.find((o) => o.name.toLowerCase() === v.toLowerCase())?.id ?? v;
    return p.type === "multi_select" ? trimmed.split(/,\s*/).filter(Boolean).map(match) : match(trimmed);
  }
  switch (p.type) {
    case "checkbox":
      return /^(true|1|yes|✓)$/i.test(trimmed);
    case "number": {
      const cleaned = trimmed.replace(/[, $%€£]/g, "");
      if (!cleaned) return null;
      const num = Number(cleaned);
      return Number.isFinite(num) ? num : null;
    }
    case "date": {
      const [start, end] = trimmed.split(" → ");
      return end ? { start, end } : { start };
    }
    case "files":
    case "relation":
    case "multi_select":
    case "person":
      return trimmed.split(/,\s*/).filter(Boolean);
    default:
      return text;
  }
}

function clearedCellValue(p: DatabaseProperty): CellValue {
  switch (p.type) {
    case "checkbox":
      return false;
    case "multi_select":
    case "relation":
    case "files":
    case "person":
      return [];
    case "verification":
      return { state: "unverified" };
    default:
      return null;
  }
}

function InlineTypedInput({
  p,
  initial,
  original,
  change,
  close,
  tab,
}: {
  p: DatabaseProperty;
  initial: string;
  original: CellValue | undefined;
  change: (v: CellValue) => void;
  close: () => void;
  tab: (back: boolean) => void;
}) {
  const [text, setText] = useState(initial);
  const finished = useRef(false);
  const inputRef = useRef<HTMLInputElement & HTMLTextAreaElement>(null);

  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.focus();
    const len = el.value.length;
    try {
      el.setSelectionRange(len, len);
    } catch {
      /* Ignore selection range errors on unsupported input types. */
    }
  }, []);

  const commit = (accept = true) => {
    if (finished.current) return;
    finished.current = true;
    if (accept) {
      if (p.type === "number") {
        const next = parseNumber(p, text);
        if (next !== undefined && next !== (original ?? null)) change(next);
      } else if (text !== String(original ?? "")) {
        change(text);
      }
    }
    close();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    e.stopPropagation();
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Tab" || e.key === "Escape" || (e.key === "Enter" && !e.shiftKey)) {
      e.preventDefault();
      commit(e.key !== "Escape");
      if (e.key === "Tab") tab(e.shiftKey);
    }
  };

  if (p.type === "text") {
    return (
      <textarea
        ref={inputRef}
        rows={2}
        aria-label={p.name}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={onKeyDown}
        onBlur={() => commit(true)}
      />
    );
  }
  return (
    <input
      ref={inputRef}
      type="text"
      inputMode={p.type === "number" ? "decimal" : p.type === "email" ? "email" : p.type === "url" ? "url" : p.type === "phone" ? "tel" : undefined}
      aria-label={p.name}
      value={text}
      onChange={(e) => setText(e.target.value)}
      onKeyDown={onKeyDown}
      onBlur={() => commit(true)}
    />
  );
}

function GridCell({
  p,
  row,
  frozen = false,
  freezeEdge = false,
  stickyX,
  cellColor,
  isToggleCol = false,
  subMode = "disabled",
  depth = 0,
  hasChildren = false,
  childCount = 0,
  expanded = false,
  parentTitle,
  onToggleExpand,
}: {
  p: DatabaseProperty;
  row: DatabaseRow;
  frozen?: boolean;
  freezeEdge?: boolean;
  stickyX?: string;
  cellColor?: string;
  isToggleCol?: boolean;
  subMode?: "nested" | "flattened" | "hidden" | "disabled";
  depth?: number;
  hasChildren?: boolean;
  childCount?: number;
  expanded?: boolean;
  parentTitle?: string;
  onToggleExpand?: (rowId: string) => void;
}) {
  const cells = useDb("cells");
  const { readonly, wrap: wrapView, setCell, open } = cells;
  const [editing, set] = useState(false);
  const [seed, setSeed] = useState<string | null>(null);
  const ref = useRef<HTMLDivElement>(null);
  const isTitle = p.type === "title";
  const inline = ["title", "text", "number"].includes(p.type);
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
    const pinned = rows[r].querySelector('[data-freeze-edge="true"]') ?? rows[r].querySelector(".db-sticky");
    if (pinned && pinned !== target && !target.classList.contains("db-sticky")) {
      const covered = pinned.getBoundingClientRect().right - rect.left;
      if (covered > 0) target.closest(".db-table-scroll")?.scrollBy(-covered, 0);
    }
    return true;
  };

  const finishEdit = () => {
    setSeed(null);
    set(false);
    ref.current?.focus();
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
    } else if ((e.key === "Delete" || e.key === "Backspace") && editable && !isTitle) {
      setCell(row, p, clearedCellValue(p));
    } else if (e.key === "Enter" && editable) {
      if (p.type === "checkbox") setCell(row, p, !row.props[p.id]);
      else {
        setSeed(null);
        set(true);
      }
    } else if (e.key === " " && editable && p.type === "checkbox") {
      setCell(row, p, !row.props[p.id]);
    } else if (e.key === "Enter" && isTitle) {
      open(row.id);
    } else if (
      editable &&
      e.key.length === 1 &&
      e.key !== " " &&
      PRINTABLE_INLINE_TYPES.has(p.type) &&
      (p.type !== "number" || /^[0-9.\-+]$/.test(e.key))
    ) {
      setSeed(e.key);
      set(true);
    } else {
      return;
    }
    e.preventDefault();
    e.stopPropagation();
  };

  const cellStyle: CSSProperties = {};
  if (frozen && stickyX) cellStyle["--sticky-x" as keyof CSSProperties] = stickyX as never;
  if (cellColor) cellStyle["--cell-tint" as keyof CSSProperties] = tone(cellColor) as never;
  if (isToggleCol && subMode === "nested" && depth > 0) cellStyle["--depth" as keyof CSSProperties] = depth as never;

  const classes = [
    frozen ? "db-sticky" : "",
    wrapView || p.wrap ? "db-wrap" : "",
    cellColor ? "db-cell-tinted" : "",
    isToggleCol && subMode === "nested" && depth > 0 ? "db-sub-cell" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      ref={ref}
      role="gridcell"
      tabIndex={0}
      aria-label={p.name}
      className={classes || undefined}
      data-freeze-edge={freezeEdge ? "true" : undefined}
      style={Object.keys(cellStyle).length ? cellStyle : undefined}
      onKeyDown={key}
      onCopy={(e) => {
        if (editing) return;
        e.preventDefault();
        e.stopPropagation();
        const v = cells.result.values[row.id]?.[p.id];
        e.clipboardData.setData("text/plain", formatValue(p, v));
        if (!isComputed(p.type)) {
          e.clipboardData.setData(
            "application/x-etude-cell",
            JSON.stringify({ id: p.id, type: p.type, value: row.props[p.id] ?? null }),
          );
        }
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
        const canReuseTyped =
          data &&
          (data.id === p.id ||
            (data.type === p.type &&
              ["date", "person", "checkbox", "number", "files", "verification"].includes(p.type)));
        let nextValue = canReuseTyped ? data.value : pasteValue(p, e.clipboardData.getData("text/plain"));
        if (canReuseTyped && p.type === "person" && p.limit === 1 && Array.isArray(nextValue) && nextValue.length > 1) {
          nextValue = nextValue.slice(0, 1);
        }
        setCell(row, p, nextValue);
      }}
    >
      {isToggleCol && subMode === "nested" ? (
        <span className="db-sub-indent" style={depth > 0 ? ({ "--depth": depth } as CSSProperties) : undefined}>
          <button
            type="button"
            className={"db-sub-toggle" + (!hasChildren && !expanded ? " db-hover" : "")}
            data-has-children={hasChildren || expanded ? "true" : "false"}
            aria-expanded={expanded}
            aria-label={dt(expanded ? "collapseSubitems" : "expandSubitems")}
            onClick={(e) => {
              e.stopPropagation();
              onToggleExpand?.(row.id);
            }}
          >
            {expanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>
          {isTitle && <RowIcon row={row} />}
        </span>
      ) : (
        isTitle && <RowIcon row={row} />
      )}
      {isToggleCol && subMode === "flattened" && parentTitle && (
        <span className="db-sub-parent" title={parentTitle}>
          {parentTitle} /
        </span>
      )}
      {editing && seed !== null ? (
        <InlineTypedInput
          p={p}
          initial={seed}
          original={row.props[p.id]}
          change={(v) => setCell(row, p, v)}
          close={finishEdit}
          tab={(back) => move(back ? -1 : 1, 0, true)}
        />
      ) : inline ? (
        editing ? (
          <TextInput
            p={p}
            value={row.props[p.id]}
            change={(v) => setCell(row, p, v)}
            close={finishEdit}
            tab={(back) => move(back ? -1 : 1, 0, true)}
          />
        ) : (
          <span
            className="db-value"
            onClick={() => {
              if (editable) {
                setSeed(null);
                set(true);
              } else if (isTitle) {
                open(row.id);
              }
            }}
          >
            <Value p={p} row={row} />
            {isTitle && !row.props[p.id] && <span className="db-muted">{dt("untitled")}</span>}
          </span>
        )
      ) : (
        <Cell p={p} row={row} editing={editing} onEditing={set} />
      )}
      {isToggleCol && hasChildren && (!expanded || subMode === "hidden") && (
        <span className="db-sub-count" title={dt("subitems")}>
          {childCount}
        </span>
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

function Footer({
  values,
  count,
  frozenCount,
  stickyVars,
}: {
  values: Record<string, unknown>;
  count: number;
  frozenCount: number;
  stickyVars: string[];
}) {
  const { view, setView, props, readonly } = useDb();
  return (
    <div className="db-gridline db-foot">
      {props.map((p, colIndex) => {
        const op = view.calculations?.[p.id] ?? (p.type === "title" ? "count_all" : "none");
        const frozen = colIndex < frozenCount;
        const freezeEdge = frozen && colIndex === frozenCount - 1;
        return (
          <div
            key={p.id}
            className={frozen ? "db-sticky" : ""}
            data-freeze-edge={freezeEdge ? "true" : undefined}
            style={frozen ? ({ "--sticky-x": stickyVars[colIndex] } as CSSProperties) : undefined}
          >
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
              <span className={op === "none" ? "db-hover" : ""}>
                {dt(op === "none" ? "calculate" : op === "count_all" ? "count" : op)}
              </span>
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
  const [draft, setDraft] = useState("");

  if (!p) {
    return (
      <>
        {properties
          .filter((x) => !isComputed(x.type))
          .map((x) => (
            <button
              key={x.id}
              onClick={() => {
                set(x);
                setDraft("");
                change(null);
              }}
            >
              <Glyph p={x} />
              {x.name}
            </button>
          ))}
      </>
    );
  }

  // Never commit text/number/url/email/phone on blur — require explicit Apply or Enter.
  if (BULK_DRAFT_TYPES.has(p.type)) {
    const trimmed = draft.trim();
    const invalidNumber = p.type === "number" && trimmed !== "" && !Number.isFinite(Number(trimmed));
    const commit = () => {
      if (invalidNumber) return;
      const next: CellValue = p.type === "number" ? (trimmed ? Number(trimmed) : null) : draft;
      apply({ [p.id]: next });
    };
    const onKeyDown = (e: KeyboardEvent) => {
      e.stopPropagation();
      if (e.nativeEvent.isComposing) return;
      if (e.key === "Escape") {
        e.preventDefault();
        close();
      } else if (e.key === "Enter" && (!e.shiftKey || p.type !== "text")) {
        e.preventDefault();
        commit();
      }
    };
    return (
      <>
        <div className="db-label">{p.name}</div>
        {p.type === "text" ? (
          <textarea
            autoFocus
            rows={2}
            aria-label={p.name}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
          />
        ) : (
          <input
            autoFocus
            type={p.type === "number" ? "number" : "text"}
            step={p.type === "number" ? "any" : undefined}
            aria-label={p.name}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={onKeyDown}
          />
        )}
        <div className="db-line db-end">
          <button type="button" onClick={close}>
            {dt("cancel")}
          </button>
          <button type="button" className="db-primary" disabled={invalidNumber} onClick={commit}>
            {dt("apply")}
          </button>
        </div>
      </>
    );
  }

  const multiple =
    p.type === "multi_select" ||
    p.type === "files" ||
    ((p.type === "relation" || p.type === "person") && p.limit !== 1);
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
  const { mutate, db, duplicate } = useDb();

  const operate = (action: "archive" | "delete" | DatabaseRow["props"]) => {
    const ids = new Set(rows.map((r) => r.id));
    if (action === "delete") {
      const hasSub = !!db.subitems?.enabled && subitemDescendants(db, ids).size > 0;
      if (!confirm(dt(hasSub ? "deleteRowsWithSubitems" : "deleteRows"))) return;
    }
    if (
      mutate((d, { actor }) => {
        if (action === "delete") return d.subitems?.enabled ? deleteRowsWithSubitems(d, ids) : deleteRows(d, ids);
        if (action === "archive") return archiveRows(d, ids, actor);
        const beforeById = new Map(d.rows.filter((r) => ids.has(r.id)).map((r) => [r.id, r]));
        const changedProps = Object.keys(action);
        const next = updateRows(d, ids, { props: action }, actor);
        return {
          doc: next,
          editedRows: [...beforeById.entries()].map(([rowId, beforeRow]) => ({ rowId, changedProps, beforeRow })),
        };
      })
    ) {
      clear();
    }
  };

  const duplicateSelected = () => {
    if (db.subitems?.enabled) {
      const ids = new Set(rows.map((r) => r.id));
      const descendants = subitemDescendants(db, ids);
      const topRows = rows.filter((r) => !descendants.has(r.id));
      if (
        mutate((d, { actor }) => {
          const beforeIds = new Set(d.rows.map((r) => r.id));
          let next = d;
          for (const r of topRows) next = duplicateRowWithSubitems(next, r.id, actor);
          const addedIds = next.rows.filter((r) => !beforeIds.has(r.id)).map((r) => r.id);
          return { doc: next, addedIds };
        })
      ) {
        clear();
      }
      return;
    }
    duplicate(rows);
    clear();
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
      <button title={dt("duplicate")} onClick={duplicateSelected}>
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

interface RowRenderMeta {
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

interface RowCacheEntry extends RowRenderMeta {
  selected: boolean;
  element: ReactElement;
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

function SubitemAddRow({ depth, onAdd }: { depth: number; onAdd: () => void }) {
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

function databaseTableRow(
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
