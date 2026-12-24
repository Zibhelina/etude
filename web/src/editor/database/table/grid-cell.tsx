import { useEffect, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { ChevronDown, ChevronRight, ChevronsLeft } from "lucide-react";
import { isComputed } from "../../../../../src/core/database.ts";
import { formatValue } from "../../../../../src/core/database-query.ts";
import { dt, RowIcon, tone, useDb, type DatabaseProperty, type DatabaseRow, type CellValue } from "../shared";
import { Cell, parseNumber, TextInput, Value } from "../cell";
import { PRINTABLE_INLINE_TYPES, clearedCellValue, pasteValue } from "./cell-input";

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

export function GridCell({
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
