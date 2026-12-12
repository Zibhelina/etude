// The block handle, like Notion's: hover a block and a ⋮⋮ grip shows on its left. Drag the
// grip to move the block (a line shows where it lands); click it for the block menu (turn into, colour, align,
// duplicate, delete). Blocks inside columns get their own handle, and so does every item of a list (bullets,
// numbers, to-dos, nested ones too): drag it to reorder the list, or out of it to make a list of its own. With
// several blocks selected, the grip of any of them drags them all, and Shift+click on a grip selects up to it.
import { Extension } from "@tiptap/core";
import { NodeSelection, Plugin, PluginKey, Selection, TextSelection } from "@tiptap/pm/state";
import { Fragment, type Node as PMNode, type Schema } from "@tiptap/pm/model";
import type { EditorView } from "@tiptap/pm/view";
import { extendTo, groupAt, moveGroup, type Units } from "./note-blocksel";
import { cssZoom } from "@/lib/pane-zoom";
import { scrollerOf, startDragScroll } from "./drag-scroll";
import { I18N_EVENT, t } from "@/lib/i18n";

export const BLOCK_MENU_EVENT = "etude:note-block-menu";
export interface BlockMenuDetail {
  pos: number;
  rect: DOMRect;
  view: EditorView;
}

const GRIP = `<svg viewBox="0 0 10 16" width="10" height="16" aria-hidden="true"><g fill="currentColor"><circle cx="2.5" cy="3" r="1.4"/><circle cx="7.5" cy="3" r="1.4"/><circle cx="2.5" cy="8" r="1.4"/><circle cx="7.5" cy="8" r="1.4"/><circle cx="2.5" cy="13" r="1.4"/><circle cx="7.5" cy="13" r="1.4"/></g></svg>`;

/** The block under a point: the outermost block, or one inside a column. Returns its start position. */
const ITEM = new Set(["listItem", "taskItem"]);

/** Where an item's grip sits: left of its bullet or number (the list's indent), or of the checkbox for a to-do. */
function itemGripLeft(li: HTMLElement): number {
  const z = cssZoom(li);
  const list = li.parentElement;
  let left = li.getBoundingClientRect().left;
  if (list && list.getAttribute("data-type") !== "taskList") left -= (parseFloat(getComputedStyle(list).paddingLeft) || 0) * z;
  return left - 28 * z;
}

/** The item's own row band: from its top to where its nested list starts (so a parent and its children never overlap). */
function ownBand(li: HTMLElement): { top: number; bottom: number } {
  const r = li.getBoundingClientRect();
  let bottom = r.bottom;
  for (const c of Array.from(li.querySelectorAll(":scope > ul, :scope > ol, :scope > div > ul, :scope > div > ol"))) bottom = Math.min(bottom, c.getBoundingClientRect().top);
  return { top: r.top, bottom };
}

/** The list item whose own line is under a point, from its grip to its right edge (the deepest one, so nested items
 * get their own handle), or null. Found by geometry, not by a probe in the text, so moving the pointer left toward
 * the grip keeps the same item instead of sliding to its parent or the list's first item. */
function itemAt(view: EditorView, x: number, y: number): { pos: number; dom: HTMLElement; item: true } | null {
  const box = view.dom.getBoundingClientRect();
  if (y < box.top || y > box.bottom) return null;
  // The item whose own band holds the pointer (deepest wins); in the thin gap between two items, the nearest one,
  // so the grip never falls back to the whole list (which would put it on the first item).
  let best: { li: HTMLElement; depth: number; dist: number } | null = null;
  for (const li of Array.from(view.dom.querySelectorAll<HTMLElement>("li"))) {
    const band = ownBand(li);
    const dist = y < band.top ? band.top - y : y >= band.bottom ? y - band.bottom + 0.01 : 0;
    if (dist > 6) continue;
    const r = li.getBoundingClientRect();
    if (x > r.right || x < itemGripLeft(li) - 6) continue;
    let depth = 0;
    for (let p = li.parentElement; p && p !== view.dom; p = p.parentElement) if (p.tagName === "LI") depth++;
    if (!best || dist < best.dist || (dist === best.dist && depth > best.depth)) best = { li, depth, dist };
  }
  if (!best) return null;
  let pos: number;
  try {
    pos = view.posAtDOM(best.li, 0);
  } catch {
    return null;
  }
  const $p = view.state.doc.resolve(pos);
  for (let d = $p.depth; d >= 1; d--) {
    if (!ITEM.has($p.node(d).type.name)) continue;
    // Only lists that sit in the page or in a column, like other blocks with handles (not in a table or callout).
    for (let a = d - 1; a >= 1; a--) {
      const t = $p.node(a).type.name;
      if (!(ITEM.has(t) || t === "bulletList" || t === "orderedList" || t === "taskList" || t === "column" || t === "columns")) return null;
    }
    const at = $p.before(d);
    const dom = view.nodeDOM(at) as HTMLElement | null;
    return dom && dom.nodeType === 1 ? { pos: at, dom, item: true } : null;
  }
  return null;
}

export function blockAt(view: EditorView, x: number, y: number): { pos: number; dom: HTMLElement } | null {
  const box = view.dom.getBoundingClientRect();
  if (y < box.top || y > box.bottom) return null;
  // Direct hit on an image block (including the empty horizontal space beside a resized image).
  const imgHit = imageBlockAtPoint(view, x, y);
  if (imgHit) return { pos: imgHit.pos, dom: imgHit.dom };
  // Probe a little inside the text column so the gutter on the left still finds the block beside it.
  const hit = view.posAtCoords({ left: Math.min(Math.max(x, box.left + 24), box.right - 8), top: y });
  if (!hit) return null;
  const $p = view.state.doc.resolve(hit.inside >= 0 ? hit.inside : hit.pos);
  // The deepest block that sits in the page or in a column (a row of columns itself is moved from its edge).
  let depth = 0;
  for (let d = 1; d <= $p.depth; d++) {
    const parent = $p.node(d - 1).type.name;
    // Blocks of the page, and blocks in a row of columns that is itself in the page (not in a table or callout).
    if (parent === "doc" || (parent === "column" && d === 3)) depth = d;
  }
  if (!depth) {
    // Right on an atom at the top level (a picture, an equation, a card).
    const after = $p.nodeAfter;
    if ($p.depth === 0 && after) {
      const dom = view.nodeDOM($p.pos) as HTMLElement | null;
      return dom ? { pos: $p.pos, dom } : null;
    }
    return null;
  }
  // Left of a row of columns (in the gutter): the whole row.
  if ($p.depth >= 1 && $p.node(1).type.name === "columns") {
    const rowPos = $p.before(1);
    const rowDom = view.nodeDOM(rowPos) as HTMLElement | null;
    if (rowDom && x < rowDom.getBoundingClientRect().left + 2) return { pos: rowPos, dom: rowDom };
  }
  const pos = $p.before(depth);
  const dom = view.nodeDOM(pos) as HTMLElement | null;
  return dom && dom.nodeType === 1 ? { pos, dom } : null;
}

/** Locate an image block (top-level or inside a column) whose DOM contains `frame`. */
function imageBlockAtFrame(view: EditorView, frame: HTMLElement): { pos: number; dom: HTMLElement; node: PMNode } | null {
  const doc = view.state.doc;
  let found: { pos: number; dom: HTMLElement; node: PMNode } | null = null;
  const check = (node: PMNode, pos: number) => {
    if (node.type.name !== "image") return;
    const dom = view.nodeDOM(pos) as HTMLElement | null;
    if (dom && (dom === frame || dom.contains(frame))) found = { pos, dom, node };
  };
  let p = 0;
  doc.forEach((child) => {
    if (found) return;
    if (child.type.name === "image") check(child, p);
    else if (child.type.name === "columns") {
      let cp = p + 1;
      child.forEach((col) => {
        let bp = cp + 1;
        col.forEach((b) => {
          if (!found && b.type.name === "image") check(b, bp);
          bp += b.nodeSize;
        });
        cp += col.nodeSize;
      });
    }
    p += child.nodeSize;
  });
  return found;
}

/** Locate an image block (top-level or inside a column) whose bounding box covers (x, y). */
function imageBlockAtPoint(view: EditorView, x: number, y: number): { pos: number; dom: HTMLElement; node: PMNode } | null {
  const doc = view.state.doc;
  let found: { pos: number; dom: HTMLElement; node: PMNode } | null = null;
  const check = (node: PMNode, pos: number) => {
    if (node.type.name !== "image") return;
    const dom = view.nodeDOM(pos) as HTMLElement | null;
    if (!dom) return;
    const r = dom.getBoundingClientRect();
    if (y >= r.top && y <= r.bottom && x >= r.left - 32 && x <= r.right + 16) found = { pos, dom, node };
  };
  let p = 0;
  doc.forEach((child) => {
    if (found) return;
    if (child.type.name === "image") check(child, p);
    else if (child.type.name === "columns") {
      let cp = p + 1;
      child.forEach((col) => {
        let bp = cp + 1;
        col.forEach((b) => {
          if (!found && b.type.name === "image") check(b, bp);
          bp += b.nodeSize;
        });
        cp += col.nodeSize;
      });
    }
    p += child.nodeSize;
  });
  return found;
}

/** The column (inside a row) around a DOM element, with its position. */
function columnOf(view: EditorView, el: Element | null): { pos: number; dom: HTMLElement; rowPos: number; count: number } | null {
  const col = el?.closest?.(".note-col") as HTMLElement | null;
  if (!col || !view.dom.contains(col)) return null;
  try {
    const $p = view.state.doc.resolve(view.posAtDOM(col, 0));
    // Only rows of columns that sit right in the page (doc > columns > column).
    if ($p.depth >= 2 && $p.node(2).type.name === "column") return { pos: $p.before(2), dom: col, rowPos: $p.before(1), count: $p.node(1).childCount };
  } catch {}
  return null;
}

// ---------------------------------------------------------------- moving blocks and columns

type Moving = { pos: number; node: PMNode; kind: "block" | "column" | "item" | "group"; units?: Units };
type Target = { kind: "between"; pos: number } | { kind: "sideCol"; pos: number; side: "left" | "right" } | { kind: "sideBlock"; pos: number; side: "left" | "right" };

/** The page after moving `src` to `tgt`, rebuilt from the old one. A column dropped between blocks becomes plain
 * blocks again (full width), a block dropped at a side makes or joins a row of columns, and a row left with one
 * column turns back into its blocks. Untouched blocks keep their identity, so cards and equations don't reload. */
function moved(doc: PMNode, schema: Schema, src: Moving, tgt: Target): PMNode[] | null {
  const S = schema.nodes;
  const asBlocks = (): PMNode[] => (src.kind === "column" ? (src.node.content as any).content.slice() : [src.node]);
  const asColumn = (): PMNode => (src.kind === "column" ? src.node : S.column.create(null, src.node));
  const touches = (start: number, size: number) => {
    const end = start + size;
    const inside = (p: number) => p > start && p < end;
    return inside(src.pos) || inside(tgt.pos) || (tgt.kind === "between" && tgt.pos === end - 1);
  };
  const kids = (container: PMNode, start: number): PMNode[] => {
    const out: PMNode[] = [];
    let p = start;
    container.forEach((child) => {
      const cp = p;
      p += child.nodeSize;
      if (tgt.kind === "between" && tgt.pos === cp) out.push(...asBlocks());
      if (cp === src.pos) return;
      let c = child;
      if (child.type.name === "columns") {
        if (touches(cp, child.nodeSize)) {
          const cols = kids(child, cp + 1).filter((k) => k.childCount > 0);
          if (cols.length >= 2) out.push(child.type.create(child.attrs, cols));
          else if (cols.length === 1) cols[0].forEach((b) => void out.push(b));
          return;
        }
      } else if (child.type.name === "column") {
        if (touches(cp, child.nodeSize)) c = child.type.create(child.attrs, kids(child, cp + 1));
        if (tgt.kind === "sideCol" && tgt.pos === cp) return void out.push(...(tgt.side === "left" ? [asColumn(), c] : [c, asColumn()]));
        return void out.push(c);
      }
      if (tgt.kind === "sideBlock" && tgt.pos === cp) {
        const pair = [asColumn(), S.column.create(null, c)];
        return void out.push(S.columns.create(null, tgt.side === "left" ? pair : pair.reverse()));
      }
      out.push(c);
    });
    if (tgt.kind === "between" && tgt.pos === p) out.push(...asBlocks());
    return out;
  };
  const top = kids(doc, 0);
  // What was dragged has to have left its old place exactly once, or nothing moves.
  let seen = 0;
  const want = src.kind === "column" ? src.node.firstChild : src.node;
  for (const n of top) n.descendants((d) => void (d === want && seen++)), n === want && seen++;
  if (seen !== 1) return null;
  try {
    doc.type.createChecked(doc.attrs, top.length ? top : [S.paragraph.create()]);
  } catch {
    return null;
  }
  return top.length ? top : [S.paragraph.create()];
}

/** Where something dragged would land at a point: at the side of a column or a block (making columns), or
 * between blocks. `line` is where to draw the marker, in client coordinates. */
function targetAt(view: EditorView, x: number, y: number, src: Moving): { tgt: Target; line: { left: number; top: number; width: number; height: number } } | null {
  const doc = view.state.doc;
  const b = blockAt(view, x, y);
  if (!b) return null;
  const node = doc.nodeAt(b.pos);
  if (!node) return null;
  const isRow = src.node.type.name === "columns";
  const r = b.dom.getBoundingClientRect();
  const $b = doc.resolve(b.pos);
  const inColumn = $b.parent.type.name === "column";
  // Only right at an edge (or past it) makes columns for text blocks, so an ordinary drag up or down never does by
  // accident. Images get a wider side zone (and the empty space beside a resized image counts) so placing pictures
  // side by side feels natural.
  const imgDrag = src.node.type.name === "image" || node.type.name === "image";
  const zone = (w: number) => (imgDrag ? Math.min(110, Math.max(36, w * 0.26)) : Math.min(26, w * 0.1));
  const colZone = (w: number) => (imgDrag ? Math.min(72, Math.max(30, w * 0.25)) : Math.min(26, w * 0.1));
  // Sides: beside a column (join its row) or beside a top-level block (make a row).
  if (!isRow) {
    const col = inColumn ? columnOf(view, b.dom) : null;
    if (col) {
      const cr = col.dom.getBoundingClientRect();
      const colNode = doc.nodeAt(col.pos);
      const sameSingle =
        src.kind === "block" &&
        colNode != null &&
        colNode.childCount === 1 &&
        src.pos > col.pos &&
        src.pos < col.pos + colNode.nodeSize;
      const sameRow = src.kind === "column" && doc.resolve(src.pos).before() === col.rowPos;
      const full = col.count >= 4 && !sameRow;
      const side = x < cr.left + colZone(cr.width) ? "left" : x > cr.right - colZone(cr.width) ? "right" : null;
      if (side && !full && col.pos !== src.pos && !sameSingle) return { tgt: { kind: "sideCol", pos: col.pos, side }, line: { left: side === "left" ? cr.left - 14 : cr.right + 11, top: cr.top, width: 3, height: cr.height } };
    } else if (node.type.name !== "columns" && b.pos !== src.pos) {
      const frame = node.type.name === "image" ? b.dom.querySelector<HTMLElement>(".note-img-frame") : null;
      if (frame) {
        const fr = frame.getBoundingClientRect();
        const fZone = Math.min(110, Math.max(36, fr.width * 0.28));
        const side = x < fr.left + fZone ? "left" : x > fr.right - fZone ? "right" : null;
        if (side) {
          const lineLeft =
            side === "left"
              ? fr.left > r.left + 16 ? fr.left - 12 : r.left - 5
              : fr.right < r.right - 16 ? fr.right + 9 : r.right + 2;
          return { tgt: { kind: "sideBlock", pos: b.pos, side }, line: { left: lineLeft, top: fr.top, width: 3, height: fr.height } };
        }
      } else {
        const side = x < r.left + zone(r.width) ? "left" : x > r.right - zone(r.width) ? "right" : null;
        if (side) return { tgt: { kind: "sideBlock", pos: b.pos, side }, line: { left: side === "left" ? r.left - 4 : r.right + 1, top: r.top, width: 3, height: r.height } };
      }
    }
  }
  // Between blocks (a whole row only lands between top-level blocks).
  let pos = b.pos;
  let dom = b.dom;
  let n = node;
  if (isRow && inColumn) {
    pos = $b.before(1);
    n = doc.nodeAt(pos)!;
    dom = view.nodeDOM(pos) as HTMLElement;
  }
  const rr = dom.getBoundingClientRect();
  const after = y > rr.top + rr.height / 2;
  return { tgt: { kind: "between", pos: after ? pos + n.nodeSize : pos }, line: { left: rr.left, top: after ? rr.bottom - 1.5 : rr.top - 1.5, width: rr.width, height: 3 } };
}

/** Where a dragged list item lands: between items of a list of its kind (bullets and numbers mix, to-dos stay
 * to-dos), or between blocks, where it becomes a list of its own. */
function itemTargetAt(view: EditorView, x: number, y: number, src: Moving): { pos: number; wrap: boolean; line: { left: number; top: number; width: number; height: number } } | null {
  const it = itemAt(view, x, y);
  if (it) {
    const node = view.state.doc.nodeAt(it.pos);
    if (node && node.type === src.node.type) {
      const r = it.dom.getBoundingClientRect();
      const after = y > r.top + r.height / 2;
      // Below an item with items nested in it, land after its whole subtree only past its last line.
      const pos = after ? it.pos + node.nodeSize : it.pos;
      return { pos, wrap: false, line: { left: r.left - 4, top: after ? r.bottom - 1.5 : r.top - 1.5, width: r.width + 4, height: 3 } };
    }
  }
  const b = blockAt(view, x, y);
  if (!b) return null;
  const node = view.state.doc.nodeAt(b.pos);
  if (!node) return null;
  const r = b.dom.getBoundingClientRect();
  const after = y > r.top + r.height / 2;
  return { pos: after ? b.pos + node.nodeSize : b.pos, wrap: true, line: { left: r.left, top: after ? r.bottom - 1.5 : r.top - 1.5, width: r.width, height: 3 } };
}

function applyItemMove(view: EditorView, src: Moving, t: { pos: number; wrap: boolean }) {
  const { state } = view;
  const end = src.pos + src.node.nodeSize;
  // Onto itself or into its own nested items: nothing to do.
  if (t.pos >= src.pos && t.pos <= end) return;
  const $s = state.doc.resolve(src.pos);
  const list = $s.parent;
  const tr = state.tr;
  // The last item of a list takes the list with it.
  if (list.childCount === 1) tr.delete($s.before(), $s.after());
  else tr.delete(src.pos, end);
  const at = tr.mapping.map(t.pos, t.pos > src.pos ? 1 : -1);
  const insert = t.wrap ? list.type.create(list.attrs, src.node) : src.node;
  try {
    tr.insert(at, insert);
    const p = t.wrap ? at + 1 : at;
    tr.setSelection(NodeSelection.create(tr.doc, p));
  } catch {
    return;
  }
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

function applyMove(view: EditorView, src: Moving, tgt: Target) {
  const doc = view.state.doc;
  // Dropping a block right before or after itself changes nothing.
  if (tgt.kind === "between" && tgt.pos >= src.pos && tgt.pos <= src.pos + src.node.nodeSize && src.kind === "block") return;
  const next = moved(doc, view.state.schema, src, tgt);
  if (!next) return;
  const tr = view.state.tr.replaceWith(0, doc.content.size, Fragment.from(next));
  // Select what moved (its first block, for a column that became blocks).
  const want = src.kind === "column" ? src.node.firstChild : src.node;
  let at = -1;
  tr.doc.descendants((n, p) => {
    if (at >= 0) return false;
    if (n === want) at = p;
    return true;
  });
  try {
    tr.setSelection(at >= 0 ? NodeSelection.create(tr.doc, at) : Selection.atStart(tr.doc));
  } catch {}
  view.dispatch(tr.scrollIntoView());
  view.focus();
}

export const BlockHandle = Extension.create({
  name: "noteBlockHandle",
  addProseMirrorPlugins() {
    let dragFrom: number | null = null;
    let moving: Moving | null = null;
    // While a grip is pressed, the pointer leaving it must not hide it (that would cancel the drag).
    let pressing = false;
    return [
      new Plugin({
        key: new PluginKey("noteBlockHandle"),
        view(view) {
          const host = view.dom.parentElement!;
          host.classList.add("note-handle-host");
          const el = document.createElement("div");
          el.className = "note-handle";
          el.contentEditable = "false";
          el.innerHTML = `<button type="button" class="note-handle-grip" draggable="true">${GRIP}</button>`;
          const line = document.createElement("div");
          line.className = "note-drop-line";
          // A column's own grip, centred over its top: drag the column like a block.
          const colGrip = document.createElement("button");
          colGrip.type = "button";
          colGrip.className = "note-colgrip";
          colGrip.draggable = true;
          colGrip.contentEditable = "false";
          colGrip.innerHTML = `<svg viewBox="0 0 16 10" width="16" height="10" aria-hidden="true"><g fill="currentColor"><circle cx="3" cy="2.5" r="1.4"/><circle cx="8" cy="2.5" r="1.4"/><circle cx="13" cy="2.5" r="1.4"/><circle cx="3" cy="7.5" r="1.4"/><circle cx="8" cy="7.5" r="1.4"/><circle cx="13" cy="7.5" r="1.4"/></g></svg>`;
          host.append(el, line, colGrip);
          const gripBtn = el.querySelector<HTMLButtonElement>(".note-handle-grip")!;
          const applyLabels = () => {
            gripBtn.setAttribute("aria-label", t("notes.editor.handle.gripAria"));
            gripBtn.title = t("notes.editor.handle.gripTitle");
            colGrip.title = t("notes.editor.handle.colGripTitle");
            colGrip.setAttribute("aria-label", t("notes.editor.handle.colGripAria"));
          };
          applyLabels();
          window.addEventListener(I18N_EVENT, applyLabels);
          let col: { pos: number; dom: HTMLElement } | null = null;
          const placeCol = (c: { pos: number; dom: HTMLElement } | null) => {
            col = c;
            if (!c) return void colGrip.classList.remove("is-on");
            const hr = host.getBoundingClientRect();
            const r = c.dom.getBoundingClientRect();
            const z = cssZoom(host);
            colGrip.style.transform = `translate(${(r.left - hr.left + r.width / 2) / z - 14}px, ${(r.top - hr.top) / z - 17}px)`;
            colGrip.classList.add("is-on");
          };
          let at: { pos: number; dom: HTMLElement } | null = null;
          let hideTimer: ReturnType<typeof setTimeout> | null = null;

          const place = (b: { pos: number; dom: HTMLElement; item?: boolean }) => {
            const was = at;
            at = b;
            const hr = host.getBoundingClientRect();
            const r = b.dom.getBoundingClientRect();
            // A list item: the grip goes left of its bullet or number (the list's indent), like a block's does.
            // Measured in the page's own (zoomed) pixels, then turned back into the host's for the translate.
            const z = cssZoom(host);
            const left = b.item ? itemGripLeft(b.dom) : r.left - 28 * z;
            // Line up with the first line of text: half a line from the top, or the middle of a short block.
            const cs = getComputedStyle(b.dom);
            const lh = (parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.6 || 26) * z;
            const pad = (parseFloat(cs.paddingTop) || 0) * z;
            // A list item lines up with its own first line, which a to-do's paragraph pushes down by its margin.
            const line = b.item ? b.dom.querySelector(":scope > p, :scope > div > p") : null;
            const mid = line ? line.getBoundingClientRect().top - r.top + lh / 2 : Math.min(r.height, lh) / 2 + (r.height > lh ? pad : 0);
            // It jumps straight to the new block (no glide); a quick, light fade marks the change.
            const shown = !!was && el.classList.contains("is-on");
            el.style.transform = `translate(${(left - hr.left) / z}px, ${(r.top - hr.top + mid) / z - 13}px)`;
            el.classList.add("is-on");
            if (shown && !matchMedia("(prefers-reduced-motion: reduce)").matches) el.animate([{ opacity: 0.4 }, { opacity: 1 }], { duration: 90, easing: "ease-out" });
          };
          const hide = () => {
            if (hideTimer) clearTimeout(hideTimer);
            hideTimer = null;
            el.classList.remove("is-on");
            at = null;
            placeCol(null);
          };
          const onMove = (e: MouseEvent) => {
            if (dragFrom !== null || pressing || !view.editable) return;
            if (hideTimer) clearTimeout(hideTimer);
            if (el.contains(e.target as globalThis.Node) || e.target === colGrip || colGrip.contains(e.target as globalThis.Node)) return;
            const b = itemAt(view, e.clientX, e.clientY) ?? blockAt(view, e.clientX, e.clientY);
            if (b) {
              if (at?.pos !== b.pos || at.dom !== b.dom || !el.classList.contains("is-on")) place(b);
            }
            else hideTimer = setTimeout(hide, 250);
            const under = document.elementFromPoint(e.clientX, e.clientY);
            const c = columnOf(view, under);
            if (c) placeCol(c);
            else if (!(under && colGrip.contains(under))) placeCol(null);
          };
          const onLeave = (e: MouseEvent) => {
            if (el.contains(e.relatedTarget as globalThis.Node) || colGrip.contains(e.relatedTarget as globalThis.Node)) return;
            hideTimer = setTimeout(hide, 250);
          };
          // The page around the text (its left gutter included) counts as hovering, so the grip is already there when
          // the pointer reaches it from the side, instead of waiting for it to cross into the text.
          const zone = (host.closest(".note-sheet") as HTMLElement | null) ?? host;
          zone.addEventListener("mousemove", onMove);
          zone.addEventListener("mouseleave", onLeave);
          const onKey = () => hide();
          view.dom.addEventListener("keydown", onKey);

          const grip = el.querySelector<HTMLButtonElement>(".note-handle-grip")!;
          const press = () => {
            pressing = true;
            window.addEventListener("mouseup", () => (pressing = false), { once: true });
          };
          const validPos = (pos: number) => pos >= 0 && pos <= view.state.doc.content.size && !!view.state.doc.nodeAt(pos);
          grip.addEventListener("mousedown", (e) => (e.stopPropagation(), press()));
          grip.addEventListener("click", (e) => {
            e.preventDefault();
            if (!at || !validPos(at.pos)) return;
            // Shift+click: select every block from the cursor's to this one.
            if (e.shiftKey) {
              extendTo(view, at.pos);
              view.focus();
              return;
            }
            view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, at.pos)));
            view.focus();
            window.dispatchEvent(new CustomEvent<BlockMenuDetail>(BLOCK_MENU_EVENT, { detail: { pos: at.pos, rect: grip.getBoundingClientRect(), view } }));
          });
          grip.addEventListener("dragstart", (e) => {
            if (!at || !e.dataTransfer || !validPos(at.pos)) return;
            // One of several selected blocks: they all go, and the selection stays as it is.
            const g = groupAt(view.state, at.pos);
            if (g) {
              dragFrom = g.start;
              moving = { pos: g.start, node: g.nodes[0], kind: "group", units: g };
              const slice = view.state.doc.slice(g.start, g.end);
              const { dom, text } = view.serializeForClipboard(slice);
              e.dataTransfer.clearData();
              e.dataTransfer.setData("text/html", dom.innerHTML);
              e.dataTransfer.setData("text/plain", text);
              e.dataTransfer.effectAllowed = "move";
              e.dataTransfer.setDragImage(at.dom, 0, 12);
              let p = g.start;
              for (const n of g.nodes) {
                (view.nodeDOM(p) as HTMLElement | null)?.classList?.add("note-dragging");
                p += n.nodeSize;
              }
              view.dragging = { slice, move: true } as any;
              el.classList.add("is-drag");
              return;
            }
            const sel = NodeSelection.create(view.state.doc, at.pos);
            view.dispatch(view.state.tr.setSelection(sel));
            dragFrom = at.pos;
            const n = view.state.doc.nodeAt(at.pos)!;
            moving = { pos: at.pos, node: n, kind: ITEM.has(n.type.name) ? "item" : "block" };
            const slice = sel.content();
            const { dom, text } = view.serializeForClipboard(slice);
            e.dataTransfer.clearData();
            e.dataTransfer.setData("text/html", dom.innerHTML);
            e.dataTransfer.setData("text/plain", text);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setDragImage(at.dom, 0, 12);
            at.dom.classList.add("note-dragging");
            view.dragging = { slice, move: true, node: sel } as any;
            el.classList.add("is-drag");
          });
          colGrip.addEventListener("mousedown", (e) => (e.stopPropagation(), press()));
          colGrip.addEventListener("dragstart", (e) => {
            if (!col || !e.dataTransfer || !validPos(col.pos)) return;
            const node = view.state.doc.nodeAt(col.pos);
            if (!node) return;
            dragFrom = col.pos;
            moving = { pos: col.pos, node, kind: "column" };
            e.dataTransfer.clearData();
            e.dataTransfer.setData("text/plain", node.textContent);
            e.dataTransfer.effectAllowed = "move";
            e.dataTransfer.setDragImage(col.dom, col.dom.getBoundingClientRect().width / 2, 10);
            col.dom.classList.add("note-dragging");
            view.dragging = { slice: view.state.doc.slice(col.pos, col.pos + node.nodeSize), move: true } as any;
            colGrip.classList.add("is-drag");
            el.classList.add("is-drag");
          });
          const endDrag = () => {
            pressing = false;
            document.body.classList.remove("note-dragging-block");
            view.dom.querySelectorAll(".note-dragging").forEach((n) => n.classList.remove("note-dragging"));
            dragFrom = null;
            moving = null;
            view.dragging = null;
            line.classList.remove("is-on");
            el.classList.remove("is-drag");
            colGrip.classList.remove("is-drag");
            hide();
            // And if a drop cursor did get drawn (a drag from somewhere else), tell it the drag is over.
            view.dom.dispatchEvent(new Event("dragend"));
          };
          grip.addEventListener("dragend", endDrag);
          colGrip.addEventListener("dragend", endDrag);
          const onDirectDragEnd = () => {
            if (moving) endDrag();
          };
          view.dom.addEventListener("dragend", onDirectDragEnd);
          const onDragOver = (e: DragEvent) => {
            if (!moving) return;
            e.preventDefault();
            // Our own line marks the spot; ProseMirror's drop cursor (a thin white line) must not see this drag,
            // or it stays behind on the page, since our drop and dragend never reach it to clear it.
            e.stopPropagation();
            const d = moving.kind === "item" || moving.kind === "group" ? itemTargetAt(view, e.clientX, e.clientY, moving) : targetAt(view, e.clientX, e.clientY, moving);
            if (!d) return void line.classList.remove("is-on");
            const hr = host.getBoundingClientRect();
            const z = cssZoom(host);
            line.style.transform = `translate(${(d.line.left - hr.left) / z}px, ${(d.line.top - hr.top) / z}px)`;
            line.style.width = `${d.line.width / z}px`;
            line.style.height = `${d.line.height / z}px`;
            line.classList.add("is-on");
          };
          const onDrop = (e: DragEvent) => {
            if (!moving) return;
            e.preventDefault();
            e.stopPropagation();
            const m = moving;
            if (m.kind === "group") {
              const d = itemTargetAt(view, e.clientX, e.clientY, m);
              endDrag();
              if (d && m.units) moveGroup(view, m.units, d.pos, d.wrap);
              return;
            }
            if (m.kind === "item") {
              const d = itemTargetAt(view, e.clientX, e.clientY, m);
              endDrag();
              if (d) applyItemMove(view, m, d);
              return;
            }
            const d = targetAt(view, e.clientX, e.clientY, m);
            endDrag();
            if (d) applyMove(view, m, d.tgt);
          };
          // Capture, so ProseMirror's own drop (which would paste the slice under the pointer) doesn't run too.
          host.addEventListener("dragover", onDragOver, true);
          host.addEventListener("drop", onDrop, true);
          // Any drag that starts in the page (a grip, a column's grip, a picture, selected text) scrolls it near the
          // pane's top and bottom, so it can reach the part of the page that's off screen.
          let stopScroll: (() => void) | null = null;
          const onDragStart = (e: DragEvent) => {
            // Dragging an image directly moves it through the same block/column pipeline as the ⋮⋮ grip.
            const target = e.target as HTMLElement | null;
            const imgFrame = view.editable && !moving ? target?.closest?.(".note-img-frame") as HTMLElement | null : null;
            if (imgFrame && view.dom.contains(imgFrame) && e.dataTransfer && !target?.closest?.(".note-img-rs, .note-img-rs-corner") && !document.body.classList.contains("note-resizing-img")) {
              const hit = imageBlockAtFrame(view, imgFrame);
              if (hit && validPos(hit.pos)) {
                e.stopPropagation();
                const sel = NodeSelection.create(view.state.doc, hit.pos);
                view.dispatch(view.state.tr.setSelection(sel));
                dragFrom = hit.pos;
                moving = { pos: hit.pos, node: hit.node, kind: "block" };
                const slice = sel.content();
                const { dom, text } = view.serializeForClipboard(slice);
                e.dataTransfer.clearData();
                e.dataTransfer.setData("text/html", dom.innerHTML);
                e.dataTransfer.setData("text/plain", text);
                e.dataTransfer.effectAllowed = "move";
                const fr = imgFrame.getBoundingClientRect();
                e.dataTransfer.setDragImage(imgFrame, Math.min(fr.width / 2, Math.max(12, e.clientX - fr.left)), Math.min(fr.height / 2, Math.max(12, e.clientY - fr.top)));
                imgFrame.classList.add("note-dragging");
                document.body.classList.add("note-dragging-block");
                view.dragging = { slice, move: true, node: sel } as any;
                el.classList.add("is-drag");
              }
            }
            stopScroll?.();
            const scroller = scrollerOf(host);
            const isDoc = scroller === document.scrollingElement || scroller === document.documentElement;
            const area = host.closest<HTMLElement>("[data-pane]") ?? scroller;
            const bar = (host.closest(".note-page") ?? scroller).querySelector<HTMLElement>(".note-topbar");
            stopScroll = startDragScroll(scroller, area, () => {
              if (!bar || getComputedStyle(bar).position !== "sticky") return 0;
              const top = isDoc ? 0 : scroller.getBoundingClientRect().top;
              return Math.max(0, bar.getBoundingClientRect().bottom - top);
            });
          };
          host.addEventListener("dragstart", onDragStart, true);
          return {
            destroy() {
              if (hideTimer) clearTimeout(hideTimer);
              hideTimer = null;
              stopScroll?.();
              window.removeEventListener(I18N_EVENT, applyLabels);
              host.removeEventListener("dragstart", onDragStart, true);
              view.dom.removeEventListener("dragend", onDirectDragEnd);
              zone.removeEventListener("mousemove", onMove);
              zone.removeEventListener("mouseleave", onLeave);
              host.removeEventListener("drop", onDrop, true);
              host.removeEventListener("dragover", onDragOver, true);
              view.dom.removeEventListener("keydown", onKey);
              el.remove();
              line.remove();
              colGrip.remove();
            },
          };
        },
      }),
    ];
  },
});
