// Pure ProseMirror document logic for block/column drag-and-drop: no-op target detection, trailing empty
// paragraph collapsing, and immutable document rebuilding for moves across top-level blocks and columns.
import type { Node as PMNode, Schema } from "@tiptap/pm/model";

export interface MovingLike {
  pos: number;
  node: PMNode;
  kind: "block" | "column" | "item" | "group";
}

export type Target =
  | { kind: "between"; pos: number }
  | { kind: "sideCol"; pos: number; side: "left" | "right" }
  | { kind: "sideBlock"; pos: number; side: "left" | "right" };

export interface RectLike {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** Block types resolved directly by DOM bounding box (atom, framed, or resizable blocks) so ProseMirror's
 * text-oriented `posAtCoords` never misattributes them to an enclosing `columns` row or misses margin space. */
export const GEOMETRY_BLOCK_TYPES = new Set([
  "image",
  "mathBlock",
  "codeBlock",
  "callout",
  "noteCard",
  "noteCards",
  "canvasEmbed",
  "databaseEmbed",
  "kanbanEmbed",
  "portal",
  "htmlEmbed",
  "noteVideo",
  "notePdf",
  "horizontalRule",
  "card",
  "cards",
  "canvas",
  "kanban",
  "embed",
]);

export function isGeometryBlock(node: PMNode): boolean {
  return node.isAtom || GEOMETRY_BLOCK_TYPES.has(node.type.name) || node.attrs?.width != null;
}

/** Geometry-based block resolver for both hover grip lookup (`pad = true`) and drag targeting (`pad = false`).
 * Resolves exact child blocks inside `columns` rows (preventing atom nodes like `mathBlock` from falling back to
 * the enclosing `columns` row) as well as top-level atom, framed, or resized blocks. */
export function resolveBlockGeometryAtPoint(
  doc: PMNode,
  rectOf: (pos: number) => RectLike | null,
  x: number,
  y: number,
  opts?: { pad?: boolean; zoom?: number; docBox?: RectLike | null },
): { pos: number; node: PMNode } | null {
  const pad = opts?.pad ?? true;
  const z = opts?.zoom ?? 1;
  const docBox = opts?.docBox ?? null;
  const padLeft = 28 * z;
  const padRight = 4 * z;
  let paddedLeft: { pos: number; node: PMNode } | null = null;
  let paddedRight: { pos: number; node: PMNode } | null = null;

  let p = 0;
  for (let i = 0; i < doc.childCount; i++) {
    const child = doc.child(i);
    if (child.type.name === "columns") {
      const rowRect = rectOf(p);
      if (rowRect && y >= rowRect.top && y <= rowRect.bottom) {
        if (x < rowRect.left + 2) return { pos: p, node: child };
        let rowPadLeft: { pos: number; node: PMNode } | null = null;
        let rowPadRight: { pos: number; node: PMNode } | null = null;
        let nearestInCol: { pos: number; node: PMNode; dist: number } | null = null;
        let cp = p + 1;
        for (let ci = 0; ci < child.childCount; ci++) {
          const col = child.child(ci);
          const colRect = rectOf(cp);
          const inThisColX = colRect ? x >= colRect.left && x <= colRect.right : false;
          let bp = cp + 1;
          for (let bi = 0; bi < col.childCount; bi++) {
            const b = col.child(bi);
            const r = rectOf(bp);
            if (r) {
              if (y >= r.top && y <= r.bottom) {
                if (x >= r.left && x <= r.right) return { pos: bp, node: b };
                if (pad) {
                  if (x >= r.left - padLeft && x < r.left) {
                    if (!rowPadLeft) rowPadLeft = { pos: bp, node: b };
                  } else if (x > r.right && x <= r.right + padRight) {
                    if (!rowPadRight) rowPadRight = { pos: bp, node: b };
                  }
                }
              } else if (inThisColX) {
                const dist = y < r.top ? r.top - y : y - r.bottom;
                if ((!pad || dist <= 8 * z) && (!nearestInCol || dist < nearestInCol.dist)) {
                  nearestInCol = { pos: bp, node: b, dist };
                }
              }
            }
            bp += b.nodeSize;
          }
          cp += col.nodeSize;
        }
        if (rowPadLeft) return rowPadLeft;
        if (rowPadRight) return rowPadRight;
        if (nearestInCol) return { pos: nearestInCol.pos, node: nearestInCol.node };
      }
    } else if (isGeometryBlock(child)) {
      const r = rectOf(p);
      if (r && y >= r.top && y <= r.bottom) {
        if (x >= r.left && x <= r.right) return { pos: p, node: child };
        if (pad) {
          if (x >= r.left - padLeft && x < r.left) {
            if (!paddedLeft) paddedLeft = { pos: p, node: child };
          } else if (x > r.right && x <= r.right + padRight) {
            if (!paddedRight) paddedRight = { pos: p, node: child };
          } else if (docBox && x >= docBox.left - padLeft && x <= docBox.right + padRight) {
            if (!paddedRight) paddedRight = { pos: p, node: child };
          }
        } else if (docBox && x >= docBox.left && x <= docBox.right) {
          if (!paddedRight) paddedRight = { pos: p, node: child };
        }
      }
    }
    p += child.nodeSize;
  }
  return paddedLeft ?? paddedRight;
}

export const isEmptyParagraph = (n: PMNode | null | undefined): boolean =>
  !!n && n.type.name === "paragraph" && n.content.size === 0;

/** If the document ends in one or more empty paragraphs after real content, returns the position right after
 * the last non-empty top-level block (so dragging below content snaps to one steady slot instead of multiple
 * lines over invisible trailing paragraphs). */
export function trailingEmptyStart(doc: PMNode): number | null {
  let i = doc.childCount - 1;
  while (i > 0 && isEmptyParagraph(doc.child(i))) i--;
  if (i === doc.childCount - 1) return null;
  let pos = 0;
  for (let k = 0; k <= i; k++) pos += doc.child(k).nodeSize;
  return pos;
}

/** True when dropping `src` at `tgt` would leave the document layout unchanged (so we never draw a misleading
 * drop indicator that silently snaps back on release). */
export function isNoOpTarget(doc: PMNode, src: MovingLike, tgt: Target): boolean {
  const srcEnd = src.pos + src.node.nodeSize;
  if (tgt.kind === "between") {
    return tgt.pos >= src.pos && tgt.pos <= srcEnd;
  }
  if (tgt.kind === "sideBlock") {
    return tgt.pos === src.pos;
  }
  if (tgt.kind === "sideCol") {
    let srcColPos = -1;
    let srcColEnd = -1;
    let srcRowPos = -1;
    if (src.kind === "column") {
      const $s = doc.resolve(src.pos);
      srcColPos = src.pos;
      srcColEnd = srcEnd;
      srcRowPos = $s.depth >= 1 ? $s.before(1) : -1;
    } else if (src.kind === "block") {
      const $s = doc.resolve(src.pos);
      if ($s.depth >= 2 && $s.parent.type.name === "column" && $s.parent.childCount === 1) {
        srcColPos = $s.before(2);
        srcColEnd = $s.after(2);
        srcRowPos = $s.before(1);
      }
    }
    if (srcColPos < 0) return false;
    if (tgt.pos === srcColPos) return true;
    const $t = doc.resolve(tgt.pos);
    const tgtRowPos = $t.depth >= 1 ? $t.before(1) : -1;
    if (tgtRowPos !== srcRowPos) return false;
    const tgtNode = doc.nodeAt(tgt.pos);
    if (!tgtNode) return false;
    if (tgt.side === "left" && srcColEnd === tgt.pos) return true;
    if (tgt.side === "right" && tgt.pos + tgtNode.nodeSize === srcColPos) return true;
    return false;
  }
  return false;
}

/** The page after moving `src` to `tgt`, rebuilt from the old one. A column dropped between blocks becomes plain
 * blocks again (full width), a block dropped at a side makes or joins a row of columns, and a row left with one
 * column turns back into its blocks. Untouched blocks keep their identity, so cards and equations don't reload. */
export function moved(doc: PMNode, schema: Schema, src: MovingLike, tgt: Target): PMNode[] | null {
  const S = schema.nodes;
  const asBlocks = (): PMNode[] => (src.kind === "column" ? (src.node.content as any).content.slice() : [src.node]);
  const asColumn = (): PMNode => (src.kind === "column" ? src.node : S.column.create(null, src.node));
  const touches = (start: number, size: number) => {
    const end = start + size;
    const inside = (p: number) => p > start && p < end;
    return inside(src.pos) || inside(tgt.pos) || (tgt.kind === "between" && tgt.pos === end - 1);
  };
  let removed = false;
  let inserted = 0;
  const pushBlocks = (out: PMNode[]) => {
    inserted++;
    out.push(...asBlocks());
  };
  const kids = (container: PMNode, start: number): PMNode[] => {
    const out: PMNode[] = [];
    let p = start;
    container.forEach((child) => {
      const cp = p;
      p += child.nodeSize;
      if (tgt.kind === "between" && tgt.pos === cp) pushBlocks(out);
      if (cp === src.pos) {
        removed = true;
        return;
      }
      let c = child;
      if (child.type.name === "columns") {
        if (touches(cp, child.nodeSize)) {
          const cols = kids(child, cp + 1).filter((k) => k.childCount > 0);
          if (cols.length >= 2) out.push(child.type.createChecked(child.attrs, cols));
          else if (cols.length === 1) cols[0].forEach((b) => void out.push(b));
          return;
        }
      } else if (child.type.name === "column") {
        if (touches(cp, child.nodeSize)) c = child.type.create(child.attrs, kids(child, cp + 1));
        if (tgt.kind === "sideCol" && tgt.pos === cp) {
          inserted++;
          return void out.push(...(tgt.side === "left" ? [asColumn(), c] : [c, asColumn()]));
        }
        return void out.push(c);
      }
      if (tgt.kind === "sideBlock" && tgt.pos === cp) {
        inserted++;
        const pair = [asColumn(), S.column.create(null, c)];
        return void out.push(S.columns.create(null, tgt.side === "left" ? pair : pair.reverse()));
      }
      out.push(c);
    });
    if (tgt.kind === "between" && tgt.pos === p) pushBlocks(out);
    return out;
  };
  let top: PMNode[];
  try {
    top = kids(doc, 0);
    if (!removed || inserted !== 1) return null;
    const nextDoc = doc.type.createChecked(doc.attrs, top.length ? top : [S.paragraph.create()]);
    nextDoc.check();
  } catch {
    return null;
  }
  return top.length ? top : [S.paragraph.create()];
}
