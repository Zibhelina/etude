// Table controls, like Notion's: hover a table and a + bar shows under it (new row) and at its right (new column).
// Hover a row or column and a small grip shows at its start: drag it to move the row or column, or click it for
// a menu (insert before/after, move, header, clear, delete). Tab still moves cell to cell and adds a row at the end.
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import { CellSelection, TableMap, moveTableColumn, moveTableRow } from "@tiptap/pm/tables";
import { TextSelection } from "@tiptap/pm/state";
import { ArrowDown, ArrowLeft, ArrowRight, ArrowUp, Eraser, Heading, Plus, Trash2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue } from "@/lib/motion-presence";

type Hover = { pos: number; el: HTMLTableElement; wrap: HTMLElement; row: number; col: number; rows: number; cols: number };
type Menu = { kind: "row" | "col"; index: number; x: number; y: number; pos: number; el: HTMLTableElement };
type AddGeom = { left: number; top: number; bottom: number; right: number; height: number };
type MenuSnap = { menu: Menu; rows: number; cols: number };
type Bounds = [number, number][];
type TableGeometry = { el: HTMLTableElement; rowBounds: Bounds; colBounds: Bounds; width: number; height: number };

function measureLines(table: HTMLTableElement, kind: "row" | "col", rect: DOMRect): Bounds {
  const row = kind === "row";
  const lines = row ? table.rows : table.rows[0]?.cells ?? [];
  return [...lines].map(line => {
    const b = line.getBoundingClientRect();
    return row ? [b.top - rect.top, b.bottom - rect.top] : [b.left - rect.left, b.right - rect.left];
  });
}

// Offsets stay valid when either the page or the horizontal table wrapper scrolls.
function measureTable(el: HTMLTableElement, rect: DOMRect, previous: TableGeometry | null, refresh?: "row" | "col"): TableGeometry {
  const cached = previous?.el === el && previous.width === rect.width && previous.height === rect.height ? previous : null;
  if (cached && !refresh) return cached;
  return {
    el, width: rect.width, height: rect.height,
    rowBounds: cached && refresh !== "row" ? cached.rowBounds : measureLines(el, "row", rect),
    colBounds: cached && refresh !== "col" ? cached.colBounds : measureLines(el, "col", rect),
  };
}

const stop = (e: React.MouseEvent) => e.preventDefault();

/** The table's position in the document from its DOM element. */
function tablePos(editor: Editor, el: HTMLElement): number | null {
  try {
    const p = editor.view.posAtDOM(el, 0);
    const $p = editor.state.doc.resolve(p);
    for (let d = $p.depth; d >= 0; d--) if ($p.node(d).type.name === "table") return $p.before(d);
  } catch {}
  return null;
}

/** Re-resolves a table node safely from its live DOM element (falling back to `pos`), verifying it is still a `table`. */
function resolveTable(editor: Editor, pos: number, el?: HTMLTableElement | null) {
  if (el?.isConnected) {
    const livePos = tablePos(editor, el);
    if (livePos !== null) {
      const t = editor.state.doc.nodeAt(livePos);
      if (t?.type.name === "table") return { pos: livePos, table: t };
    }
  }
  if (pos >= 0 && pos <= editor.state.doc.content.size) {
    const t = editor.state.doc.nodeAt(pos);
    if (t?.type.name === "table") return { pos, table: t };
  }
  return null;
}

/** Puts the cursor in cell (row, col) of the table at `pos`, so the table commands act there. */
function focusCell(editor: Editor, pos: number, row: number, col: number) {
  const table = editor.state.doc.nodeAt(pos);
  if (!table || table.type.name !== "table") return false;
  const map = TableMap.get(table);
  if (map.height === 0 || map.width === 0) return false;
  const r = Math.max(0, Math.min(map.height - 1, row));
  const c = Math.max(0, Math.min(map.width - 1, col));
  const cell = pos + 1 + map.map[r * map.width + c];
  const sel = TextSelection.near(editor.state.doc.resolve(cell + 1));
  editor.view.dispatch(editor.state.tr.setSelection(sel));
  return true;
}

/** Selects a whole row or column (shown highlighted while its menu is open). */
function selectLine(editor: Editor, pos: number, kind: "row" | "col", index: number): boolean {
  const table = editor.state.doc.nodeAt(pos);
  if (!table || table.type.name !== "table") return false;
  const map = TableMap.get(table);
  if (map.height === 0 || map.width === 0) return false;
  const i = kind === "row" ? Math.max(0, Math.min(map.height - 1, index)) : Math.max(0, Math.min(map.width - 1, index));
  const at = (r: number, c: number) => editor.state.doc.resolve(pos + 1 + map.map[r * map.width + c]);
  const sel =
    kind === "row"
      ? CellSelection.create(editor.state.doc, at(i, 0).pos, at(i, map.width - 1).pos)
      : CellSelection.create(editor.state.doc, at(0, i).pos, at(map.height - 1, i).pos);
  editor.view.dispatch(editor.state.tr.setSelection(sel));
  return true;
}

export function TableControls({ editor }: { editor: Editor }) {
  const { t, fmtNumber } = useI18n();
  const [hover, setHover] = useState<Hover | null>(null);
  const [menu, setMenu] = useState<Menu | null>(null);
  const [drag, setDrag] = useState<{ kind: "row" | "col"; from: number; to: number; geometry: TableGeometry } | null>(null);
  const [, tick] = useState(0);
  const menuBox = useRef<HTMLDivElement>(null);
  const hoverRef = useRef(hover);
  hoverRef.current = hover;
  const tableGeomCache = useRef<TableGeometry | null>(null);
  const dragRefresh = useRef<(() => void) | null>(null);
  const dragCleanupRef = useRef<(() => void) | null>(null);
  useEffect(() => () => dragCleanupRef.current?.(), []);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const clearHide = useCallback(() => {
    if (hideTimer.current) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  }, []);
  const scheduleHide = useCallback(() => {
    clearHide();
    hideTimer.current = setTimeout(() => {
      hideTimer.current = null;
      if (!drag && !menu) setHover(null);
    }, 260);
  }, [clearHide, drag, menu]);

  // Which table, row and column the mouse is over.
  useEffect(() => {
    const root = editor.view.dom.parentElement;
    if (!root) return;
    const runMove = (ptX: number, ptY: number, t: HTMLElement | null) => {
      if (!editor.isEditable) {
        if (hoverRef.current) setHover(null);
        return;
      }
      if (dragCleanupRef.current || drag || menu || !t) return;
      if (t.closest?.(".note-tbl-ui")) {
        clearHide();
        return;
      }
      const wrap = t.closest?.(".tableWrapper") as HTMLElement | null;
      const el = wrap?.querySelector("table") as HTMLTableElement | null;
      if (!wrap || !el) {
        // Keep the active table alive while crossing the small gap to its + bars or grips.
        const cur = hoverRef.current;
        if (cur?.el.isConnected) {
          const tb = cur.el.getBoundingClientRect();
          const wb = cur.wrap.getBoundingClientRect();
          const r = Math.min(tb.right, wb.right);
          if (ptX >= tb.left - 24 && ptX <= r + 32 && ptY >= tb.top - 24 && ptY <= tb.bottom + 32) {
            clearHide();
            return;
          }
        }
        scheduleHide();
        return;
      }
      clearHide();
      const pos = tablePos(editor, el);
      if (pos === null) return;
      const rect = el.getBoundingClientRect();
      const geom = measureTable(el, rect, tableGeomCache.current);
      tableGeomCache.current = geom;
      ptX -= rect.left;
      ptY -= rect.top;
      let row = -1;
      for (let i = 0; i < geom.rowBounds.length; i++) {
        const [top, bottom] = geom.rowBounds[i];
        if (ptY >= top && ptY < bottom) {
          row = i;
          break;
        }
      }
      let col = -1;
      for (let i = 0; i < geom.colBounds.length; i++) {
        const [left, right] = geom.colBounds[i];
        if (ptX >= left && ptX < right) {
          col = i;
          break;
        }
      }
      const prev = hoverRef.current;
      if (row < 0) row = prev?.pos === pos ? prev.row : 0;
      if (col < 0) col = prev?.pos === pos ? prev.col : 0;
      const numRows = geom.rowBounds.length;
      const numCols = geom.colBounds.length;
      if (prev && prev.pos === pos && prev.el === el && prev.wrap === wrap && prev.row === row && prev.col === col && prev.rows === numRows && prev.cols === numCols) {
        return;
      }
      setHover({ pos, el, wrap, row, col, rows: numRows, cols: numCols });
    };
    let moveRaf = 0;
    let pendingEv: { x: number; y: number; target: HTMLElement | null } | null = null;
    const onMove = (e: MouseEvent) => {
      pendingEv = { x: e.clientX, y: e.clientY, target: e.target as HTMLElement | null };
      if (!moveRaf) {
        moveRaf = requestAnimationFrame(() => {
          moveRaf = 0;
          const ev = pendingEv;
          pendingEv = null;
          if (ev) runMove(ev.x, ev.y, ev.target);
        });
      }
    };
    const leave = (e: MouseEvent) => {
      if (moveRaf) {
        cancelAnimationFrame(moveRaf);
        moveRaf = 0;
        pendingEv = null;
      }
      if ((e.relatedTarget as HTMLElement | null)?.closest?.(".note-tbl-ui")) {
        clearHide();
        return;
      }
      scheduleHide();
    };
    root.addEventListener("mousemove", onMove, { passive: true });
    root.addEventListener("mouseleave", leave);
    return () => {
      if (moveRaf) cancelAnimationFrame(moveRaf);
      root.removeEventListener("mousemove", onMove);
      root.removeEventListener("mouseleave", leave);
      clearHide();
    };
  }, [editor, drag, menu, clearHide, scheduleHide]);

  // Redraw on edits and scroll (the table moves), only when a table overlay is active.
  useEffect(() => {
    let raf = 0;
    const f = (event: Event | { transaction: { docChanged: boolean } }) => {
      const changed = "transaction" in event && event.transaction.docChanged;
      if (changed) tableGeomCache.current = null;
      if (!hoverRef.current) return;
      if (!editor.isEditable || !hoverRef.current.el.isConnected) {
        setHover(null);
        setMenu(null);
        return;
      }
      if (dragRefresh.current) {
        dragRefresh.current();
        return;
      }
      if (!raf) {
        raf = requestAnimationFrame(() => {
          raf = 0;
          if (hoverRef.current) tick((n) => n + 1);
        });
      }
    };
    editor.on("transaction", f);
    window.addEventListener("scroll", f, true);
    window.addEventListener("resize", f);
    return () => {
      if (raf) cancelAnimationFrame(raf);
      editor.off("transaction", f);
      window.removeEventListener("scroll", f, true);
      window.removeEventListener("resize", f);
    };
  }, [editor]);

  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent) => !menuBox.current?.contains(e.target as globalThis.Node) && setMenu(null);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [menu]);

  const addRow = useCallback(() => {
    if (!editor.isEditable) return;
    const h = hoverRef.current;
    if (!h) return;
    const resolved = resolveTable(editor, h.pos, h.el);
    if (!resolved) {
      setHover(null);
      setMenu(null);
      return;
    }
    const lastRow = TableMap.get(resolved.table).height - 1;
    if (!focusCell(editor, resolved.pos, lastRow, 0)) return;
    editor.chain().focus().addRowAfter().run();
    const after = resolveTable(editor, resolved.pos, h.el);
    if (after) {
      const m = TableMap.get(after.table);
      focusCell(editor, after.pos, m.height - 1, 0);
      setHover((cur) => (cur && cur.el === h.el ? { ...cur, pos: after.pos, rows: m.height, cols: m.width } : cur));
    } else {
      setHover(null);
    }
  }, [editor]);
  const addCol = useCallback(() => {
    if (!editor.isEditable) return;
    const h = hoverRef.current;
    if (!h) return;
    const resolved = resolveTable(editor, h.pos, h.el);
    if (!resolved) {
      setHover(null);
      setMenu(null);
      return;
    }
    const lastCol = TableMap.get(resolved.table).width - 1;
    if (!focusCell(editor, resolved.pos, 0, lastCol)) return;
    editor.chain().focus().addColumnAfter().run();
    const after = resolveTable(editor, resolved.pos, h.el);
    if (after) {
      const m = TableMap.get(after.table);
      focusCell(editor, after.pos, 0, m.width - 1);
      setHover((cur) => (cur && cur.el === h.el ? { ...cur, pos: after.pos, rows: m.height, cols: m.width } : cur));
    } else {
      setHover(null);
    }
  }, [editor]);

  // Dragging a row or column grip: follow the pointer, then move it.
  const startDrag = (kind: "row" | "col", from: number) => (e: React.PointerEvent) => {
    if (!editor.isEditable || e.button !== 0 || !hover) return;
    e.preventDefault();
    dragCleanupRef.current?.();
    const h = hover;
    const gripEl = e.currentTarget;
    const x0 = e.clientX;
    const y0 = e.clientY;
    let moved = false;
    const row = kind === "row";
    tableGeomCache.current = measureTable(h.el, h.el.getBoundingClientRect(), tableGeomCache.current, kind);
    let raf = 0;
    let point = row ? y0 : x0;
    const gap = (coordinate: number) => {
      const live = h.el.getBoundingClientRect();
      const geometry = measureTable(h.el, live, tableGeomCache.current);
      tableGeomCache.current = geometry;
      const v = coordinate - (row ? live.top : live.left);
      const bounds = row ? geometry.rowBounds : geometry.colBounds;
      let lo = 0, hi = bounds.length;
      while (lo < hi) {
        const mid = (lo + hi) >>> 1;
        const [start, end] = bounds[mid];
        if (v < (start + end) / 2) hi = mid;
        else lo = mid + 1;
      }
      return { to: lo, geometry };
    };
    const schedule = () => {
      if (!moved || raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        setDrag({ kind, from, ...gap(point) });
      });
    };
    dragRefresh.current = schedule;
    const mv = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) return;
      moved = true;
      point = row ? ev.clientY : ev.clientX;
      schedule();
    };
    const detach = () => {
      if (raf) cancelAnimationFrame(raf);
      dragRefresh.current = null;
      window.removeEventListener("pointermove", mv);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      if (dragCleanupRef.current === detach) dragCleanupRef.current = null;
    };
    const cancel = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      detach();
      setDrag(null);
    };
    const up = (ev: PointerEvent) => {
      if (ev.pointerId !== e.pointerId) return;
      detach();
      setDrag(null);
      if (!editor.isEditable || !h.el.isConnected) return;
      const resolved = resolveTable(editor, h.pos, h.el);
      if (!resolved) {
        setHover(null);
        setMenu(null);
        return;
      }
      if (!moved && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 5) {
        // A click: the menu.
        const g = gripEl.getBoundingClientRect();
        selectLine(editor, resolved.pos, kind, from);
        setMenu({ kind, index: from, x: g.left, y: g.bottom + 6, pos: resolved.pos, el: h.el });
        return;
      }
      const map = TableMap.get(resolved.table);
      const max = kind === "row" ? map.height : map.width;
      if (from < 0 || from >= max) return;
      const { to } = gap(row ? ev.clientY : ev.clientX);
      const target = Math.max(0, Math.min(max - 1, to > from ? to - 1 : to));
      if (target === from) return;
      if (!focusCell(editor, resolved.pos, kind === "row" ? from : 0, kind === "col" ? from : 0)) return;
      const cmd = kind === "row" ? moveTableRow({ from, to: target, pos: resolved.pos + 1 }) : moveTableColumn({ from, to: target, pos: resolved.pos + 1 });
      cmd(editor.state, editor.view.dispatch);
      editor.commands.focus();
    };
    dragCleanupRef.current = detach;
    window.addEventListener("pointermove", mv);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
  };

  const editable = editor.isEditable;
  const liveHover = editable && hover && hover.el.isConnected ? hover : null;
  const tb = liveHover ? liveHover.el.getBoundingClientRect() : null;
  const wb = liveHover ? liveHover.wrap.getBoundingClientRect() : null;
  const right = tb && wb ? Math.min(tb.right, wb.right) : 0;
  const liveGeom: AddGeom | null = tb ? { left: tb.left, top: tb.top, bottom: tb.bottom, right, height: tb.height } : null;

  const addPresence = usePresence(Boolean(liveGeom), 140);
  const shownGeom = useRetainedValue(liveGeom, addPresence.mounted);

  const liveMenu: MenuSnap | null = editable && menu ? { menu, rows: liveHover?.rows ?? hover?.rows ?? 0, cols: liveHover?.cols ?? hover?.cols ?? 0 } : null;
  const menuPresence = usePresence(Boolean(liveMenu), EXIT_MS.pop);
  const shownMenu = useRetainedValue(liveMenu, menuPresence.mounted);

  if (!editable || (!addPresence.mounted && !menuPresence.mounted)) return null;

  const geometry = drag?.geometry ?? tableGeomCache.current;
  const cached = geometry && liveHover && tb && geometry.el === liveHover.el && geometry.width === tb.width && geometry.height === tb.height
    ? geometry : null;
  const rb = liveHover && cached?.rowBounds[liveHover.row];
  const cb = liveHover && cached?.colBounds[liveHover.col];
  const rowRect = !rb && liveHover?.el.rows[liveHover.row]?.getBoundingClientRect();
  const colRect = !cb && liveHover?.el.rows[0]?.cells[liveHover.col]?.getBoundingClientRect();
  const rowY = rb && tb ? tb.top + (rb[0] + rb[1]) / 2 : rowRect ? rowRect.top + rowRect.height / 2 : undefined;
  const colX = cb && tb ? tb.left + (cb[0] + cb[1]) / 2 : colRect ? colRect.left + colRect.width / 2 : undefined;
  let marker: React.ReactNode = null;
  const bounds = drag?.kind === "row" ? cached?.rowBounds : cached?.colBounds;
  if (drag && tb && bounds?.length) {
    const edge = bounds[drag.to]?.[0] ?? bounds[bounds.length - 1][1];
    marker = drag.kind === "row"
      ? <div className="note-tbl-mark" style={{ left: tb.left, top: tb.top + edge - 1.5, width: right - tb.left, height: 3 }} />
      : <div className="note-tbl-mark" style={{ left: tb.left + edge - 1.5, top: tb.top, width: 3, height: tb.height }} />;
  }
  const run = (f: (pos: number, map: TableMap) => void) => () => {
    if (!menu || !editor.isEditable) return;
    const resolved = resolveTable(editor, menu.pos, menu.el);
    setMenu(null);
    if (!resolved) {
      setHover(null);
      return;
    }
    const map = TableMap.get(resolved.table);
    f(resolved.pos, map);
    if (!resolveTable(editor, resolved.pos, menu.el)) setHover(null);
    editor.commands.focus();
  };
  const at = (pos: number, r: number, c: number) => focusCell(editor, pos, r, c);
  const activeMenu = shownMenu?.menu ?? null;
  return createPortal(
    <div
      className="note-tbl-ui"
      onMouseEnter={clearHide}
      onMouseMove={clearHide}
      onMouseLeave={(e) => {
        const rel = e.relatedTarget as HTMLElement | null;
        if (rel?.closest?.(".note-tbl-ui") || (hoverRef.current?.wrap && rel && hoverRef.current.wrap.contains(rel))) return;
        scheduleHide();
      }}
    >
      {liveHover && tb && rowY !== undefined && (
        <button type="button" className={cn("note-tbl-grip is-row", drag?.kind === "row" && "is-drag")} style={{ left: tb.left - 9, top: rowY - 12 }} onMouseDown={stop} onPointerDown={startDrag("row", liveHover.row)} title={t("notes.editor.table.rowGripTitle")} aria-label={t("notes.editor.table.rowOptionsAria", { n: fmtNumber(liveHover.row + 1) })}>
          <svg viewBox="0 0 10 16" width="8" height="14" aria-hidden="true"><g fill="currentColor"><circle cx="2.5" cy="3" r="1.4" /><circle cx="7.5" cy="3" r="1.4" /><circle cx="2.5" cy="8" r="1.4" /><circle cx="7.5" cy="8" r="1.4" /><circle cx="2.5" cy="13" r="1.4" /><circle cx="7.5" cy="13" r="1.4" /></g></svg>
        </button>
      )}
      {liveHover && tb && colX !== undefined && (
        <button type="button" className={cn("note-tbl-grip is-col", drag?.kind === "col" && "is-drag")} style={{ left: colX - 12, top: tb.top - 9 }} onMouseDown={stop} onPointerDown={startDrag("col", liveHover.col)} title={t("notes.editor.table.colGripTitle")} aria-label={t("notes.editor.table.colOptionsAria", { n: fmtNumber(liveHover.col + 1) })}>
          <svg viewBox="0 0 16 10" width="14" height="8" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="2.5" r="1.4" /><circle cx="8" cy="2.5" r="1.4" /><circle cx="13" cy="2.5" r="1.4" /><circle cx="3" cy="7.5" r="1.4" /><circle cx="8" cy="7.5" r="1.4" /><circle cx="13" cy="7.5" r="1.4" /></g></svg>
        </button>
      )}
      {addPresence.mounted && shownGeom && (
        <>
          <button type="button" className="note-tbl-add is-row" style={{ left: shownGeom.left, top: shownGeom.bottom + 4, width: shownGeom.right - shownGeom.left }} onMouseDown={stop} onClick={addRow} title={t("notes.editor.table.addRow")} aria-label={t("notes.editor.table.addRow")} {...addPresence.props}>
            <Plus className="size-3.5" />
          </button>
          <button type="button" className="note-tbl-add is-col" style={{ left: shownGeom.right + 4, top: shownGeom.top, height: shownGeom.height }} onMouseDown={stop} onClick={addCol} title={t("notes.editor.table.addColumn")} aria-label={t("notes.editor.table.addColumn")} {...addPresence.props}>
            <Plus className="size-3.5" />
          </button>
        </>
      )}
      {marker}
      {menuPresence.mounted && shownMenu && activeMenu && (
        <div ref={menuBox} className="note-bm" style={{ left: activeMenu.x, top: activeMenu.y }} role="menu" {...menuPresence.props}>
          {activeMenu.kind === "row" ? (
            <>
              <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos) => (at(pos, activeMenu.index, 0) && editor.chain().addRowBefore().run()))}><ArrowUp className="size-4" /> {t("notes.editor.table.insertAbove")}</button>
              <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos) => (at(pos, activeMenu.index, 0) && editor.chain().addRowAfter().run()))}><ArrowDown className="size-4" /> {t("notes.editor.table.insertBelow")}</button>
              {activeMenu.index > 0 && <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos, map) => activeMenu.index < map.height && moveTableRow({ from: activeMenu.index, to: activeMenu.index - 1, pos: pos + 1 })(editor.state, editor.view.dispatch))}><ArrowUp className="size-4" /> {t("notes.editor.table.moveUp")}</button>}
              {activeMenu.index < shownMenu.rows - 1 && <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos, map) => activeMenu.index + 1 < map.height && moveTableRow({ from: activeMenu.index, to: activeMenu.index + 1, pos: pos + 1 })(editor.state, editor.view.dispatch))}><ArrowDown className="size-4" /> {t("notes.editor.table.moveDown")}</button>}
              {activeMenu.index === 0 && <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos) => (at(pos, 0, 0) && editor.chain().toggleHeaderRow().run()))}><Heading className="size-4" /> {t("notes.editor.table.headerRowToggle")}</button>}
            </>
          ) : (
            <>
              <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos) => (at(pos, 0, activeMenu.index) && editor.chain().addColumnBefore().run()))}><ArrowLeft className="size-4" /> {t("notes.editor.table.insertLeft")}</button>
              <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos) => (at(pos, 0, activeMenu.index) && editor.chain().addColumnAfter().run()))}><ArrowRight className="size-4" /> {t("notes.editor.table.insertRight")}</button>
              {activeMenu.index > 0 && <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos, map) => activeMenu.index < map.width && moveTableColumn({ from: activeMenu.index, to: activeMenu.index - 1, pos: pos + 1 })(editor.state, editor.view.dispatch))}><ArrowLeft className="size-4" /> {t("notes.editor.table.moveLeft")}</button>}
              {activeMenu.index < shownMenu.cols - 1 && <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos, map) => activeMenu.index + 1 < map.width && moveTableColumn({ from: activeMenu.index, to: activeMenu.index + 1, pos: pos + 1 })(editor.state, editor.view.dispatch))}><ArrowRight className="size-4" /> {t("notes.editor.table.moveRight")}</button>}
              {activeMenu.index === 0 && <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos) => (at(pos, 0, 0) && editor.chain().toggleHeaderColumn().run()))}><Heading className="size-4" /> {t("notes.editor.table.headerColumnToggle")}</button>}
            </>
          )}
          <button type="button" className="note-bm-item" onMouseDown={stop} onClick={run((pos) => (selectLine(editor, pos, activeMenu.kind, activeMenu.index) && editor.chain().deleteSelection().run()))}><Eraser className="size-4" /> {t("notes.editor.common.clear")}</button>
          <div className="note-bm-sep" />
          <button type="button" className="note-bm-item is-danger" onMouseDown={stop} onClick={run((pos) => (at(pos, activeMenu.kind === "row" ? activeMenu.index : 0, activeMenu.kind === "col" ? activeMenu.index : 0) && (activeMenu.kind === "row" ? editor.chain().deleteRow().run() : editor.chain().deleteColumn().run())))}><Trash2 className="size-4" /> {activeMenu.kind === "row" ? t("notes.editor.table.deleteRow") : t("notes.editor.table.deleteColumn")}</button>
          <button type="button" className="note-bm-item is-danger" onMouseDown={stop} onClick={run((pos) => (at(pos, 0, 0) && editor.chain().deleteTable().run()))}><Trash2 className="size-4" /> {t("notes.editor.table.deleteTable")}</button>
        </div>
      )}
    </div>,
    document.body,
  );
}
