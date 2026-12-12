// Looks for text in notes: colour, highlight, font and size on words, alignment on blocks, and columns.
// Colours are named (red, blue…) and stored as theme variables (var(--nc-red)), so a page reads well in light
// and dark and pasted styles from other sites don't come in. Only the values below are kept.
import { Extension, Node, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey, TextSelection } from "@tiptap/pm/state";
import { TextStyle } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import { cssZoom } from "@/lib/pane-zoom";
import { t as tr } from "@/lib/i18n";
import {
  columnWeightsFromWidths,
  computeDividerResize,
  normalizeColumnWidth,
  normalizeRowColumnWeights,
} from "./image-resize-math";

export const COLORS = [
  { id: "gray", label: "Gray" },
  { id: "brown", label: "Brown" },
  { id: "orange", label: "Orange" },
  { id: "yellow", label: "Yellow" },
  { id: "green", label: "Green" },
  { id: "blue", label: "Blue" },
  { id: "purple", label: "Purple" },
  { id: "pink", label: "Pink" },
  { id: "red", label: "Red" },
] as const;
export const FONTS = [
  { id: "sans", label: "Sans", css: "var(--nf-sans)" },
  { id: "serif", label: "Serif", css: "var(--nf-serif)" },
  { id: "mono", label: "Mono", css: "var(--nf-mono)" },
] as const;
export const SIZES = [
  { id: "small", label: "Small", css: "0.85em" },
  { id: "large", label: "Large", css: "1.25em" },
  { id: "huge", label: "Huge", css: "1.6em" },
] as const;

const COLOR_RE = /^var\(--nc-(gray|brown|orange|yellow|green|blue|purple|pink|red)\)$/;
const BG_RE = /^var\(--nc-(gray|brown|orange|yellow|green|blue|purple|pink|red)-bg\)$/;
const FONT_SET = new Set<string>(FONTS.map((f) => f.css));
const SIZE_SET = new Set<string>(SIZES.map((s) => s.css));
const ok = (re: RegExp | Set<string>, v: string | null | undefined) => (v ? (re instanceof Set ? re.has(v) : re.test(v)) : false);
const clean = (v: string | null | undefined) => (v ?? "").trim().replace(/\s+/g, "");

declare module "@tiptap/core" {
  interface Commands<ReturnType> {
    noteStyle: {
      setTextColor: (color: string | null) => ReturnType;
      setHighlightColor: (color: string | null) => ReturnType;
      setNoteFont: (font: string | null) => ReturnType;
      setNoteSize: (size: string | null) => ReturnType;
    };
    noteColumns: {
      insertColumns: (n?: number) => ReturnType;
      addColumn: () => ReturnType;
      removeColumn: () => ReturnType;
      unwrapColumns: () => ReturnType;
    };
  }
}

/** The style a run of text can carry, each value checked against the lists above. */
const StyleAttrs = Extension.create({
  name: "noteStyleAttrs",
  addGlobalAttributes() {
    const attr = (prop: string, check: RegExp | Set<string>) => ({
      default: null,
      parseHTML: (el: HTMLElement) => {
        const v = clean(el.style.getPropertyValue(prop));
        return ok(check, v) ? v : null;
      },
      renderHTML: (a: Record<string, string | null>) => {
        const v = a[camel(prop)];
        return ok(check, v) ? { style: `${prop}: ${v}` } : {};
      },
    });
    return [
      {
        types: ["textStyle"],
        attributes: {
          color: attr("color", COLOR_RE),
          backgroundColor: attr("background-color", BG_RE),
          fontFamily: attr("font-family", FONT_SET),
          fontSize: attr("font-size", SIZE_SET),
        },
      },
    ];
  },
  addCommands() {
    const set = (key: string) => (value: string | null) => ({ chain }: any) => chain().setMark("textStyle", { [key]: value }).removeEmptyTextStyle().run();
    return {
      setTextColor: (c) => set("color")(c ? `var(--nc-${c})` : null),
      setHighlightColor: (c) => set("backgroundColor")(c ? `var(--nc-${c}-bg)` : null),
      setNoteFont: (f) => set("fontFamily")(FONTS.find((x) => x.id === f)?.css ?? null),
      setNoteSize: (s) => set("fontSize")(SIZES.find((x) => x.id === s)?.css ?? null),
    };
  },
});
const camel = (p: string) => p.replace(/-(\w)/g, (_, c) => c.toUpperCase());

/** A row of 2–4 columns, each holding blocks. "/" → Columns; the bar over them adds, removes or unwraps. */
export const Column = Node.create({
  name: "column",
  content: "block+",
  isolating: true,
  defining: true,
  addAttributes() {
    return {
      width: {
        default: null,
        parseHTML: (el: HTMLElement) =>
          normalizeColumnWidth(el.getAttribute("data-width") ?? el.style.getPropertyValue("--col-w")),
        renderHTML: (attrs: Record<string, any>) => {
          const w = normalizeColumnWidth(attrs.width);
          return w != null ? { "data-width": String(w), style: `--col-w: ${w}` } : {};
        },
      },
    };
  },
  parseHTML: () => [{ tag: "div[data-column]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-column": "", class: "note-col" }), 0],
  addNodeView() {
    return ({ node }) => {
      const dom = document.createElement("div");
      dom.setAttribute("data-column", "");
      dom.className = "note-col";
      const sync = (n: typeof node) => {
        const w = normalizeColumnWidth(n.attrs.width);
        if (w != null) {
          dom.setAttribute("data-width", String(w));
          dom.style.setProperty("--col-w", String(w));
        } else {
          dom.removeAttribute("data-width");
          dom.style.removeProperty("--col-w");
        }
      };
      sync(node);
      return {
        dom,
        contentDOM: dom,
        update(updatedNode) {
          if (updatedNode.type !== node.type) return false;
          sync(updatedNode);
          return true;
        },
        ignoreMutation(mutation) {
          return mutation.type === "attributes" && mutation.target === dom && (mutation.attributeName === "style" || mutation.attributeName === "data-width");
        },
      };
    };
  },
});

export const Columns = Node.create({
  name: "columns",
  group: "block",
  content: "column{2,4}",
  defining: true,
  parseHTML: () => [{ tag: "div[data-columns]" }],
  renderHTML: ({ node, HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-columns": node.childCount, class: "note-cols" }), 0],
  addProseMirrorPlugins() {
    return [
      new Plugin({
        key: new PluginKey("noteColumnDivider"),
        view(view) {
          const host = view.dom.parentElement;
          if (!host) return {};
          host.classList.add("note-handle-host");
          const bar = document.createElement("div");
          bar.className = "note-col-divider";
          bar.contentEditable = "false";
          bar.setAttribute("role", "separator");
          bar.setAttribute("aria-orientation", "vertical");
          bar.title = tr("notes.editor.resize.widthTitle");
          host.append(bar);

          let active: { rowEl: HTMLElement; idx: number } | null = null;
          let dragging = false;
          let dragCleanup: (() => void) | null = null;

          const hide = () => {
            if (dragging) return;
            active = null;
            bar.classList.remove("is-on");
          };

          const place = (rowEl: HTMLElement, cols: HTMLElement[], idx: number) => {
            const hr = host.getBoundingClientRect();
            const rr = rowEl.getBoundingClientRect();
            const rA = cols[idx].getBoundingClientRect();
            const rB = cols[idx + 1].getBoundingClientRect();
            const z = cssZoom(host) || 1;
            const midX = (rA.right + rB.left) / 2;
            bar.style.transform = `translate(${(midX - hr.left) / z - 5}px, ${(rr.top - hr.top) / z}px)`;
            bar.style.height = `${Math.max(24, rr.height / z)}px`;
            bar.classList.add("is-on");
            active = { rowEl, idx };
          };

          const resolveRowPos = (rowEl: HTMLElement): number | null => {
            try {
              const firstCol = rowEl.querySelector<HTMLElement>(":scope > .note-col");
              const inside = view.posAtDOM(firstCol ?? rowEl, 0);
              const $p = view.state.doc.resolve(inside);
              for (let d = $p.depth; d > 0; d--) {
                if ($p.node(d).type.name === "columns") return $p.before(d);
              }
            } catch {}
            return null;
          };

          const commitWeights = (rowEl: HTMLElement, weights: (number | null)[]) => {
            const rowPos = resolveRowPos(rowEl);
            if (rowPos == null) return;
            const rowNode = view.state.doc.nodeAt(rowPos);
            if (!rowNode || rowNode.type.name !== "columns" || rowNode.childCount !== weights.length) return;
            const trDoc = view.state.tr;
            let pos = rowPos + 1;
            let changed = false;
            rowNode.forEach((col, _offset, i) => {
              const nextW = weights[i] ?? null;
              if ((col.attrs.width ?? null) !== nextW) {
                trDoc.setNodeMarkup(pos, undefined, { ...col.attrs, width: nextW });
                changed = true;
              }
              pos += col.nodeSize;
            });
            if (changed) view.dispatch(trDoc);
          };

          const onMove = (e: MouseEvent) => {
            if (dragging || !view.editable) return;
            if (
              document.body.classList.contains("note-resizing-img") ||
              document.body.classList.contains("note-panning-img") ||
              document.body.classList.contains("note-dragging-block")
            ) {
              hide();
              return;
            }
            const target = e.target as HTMLElement | null;
            if (target === bar || bar.contains(target)) return;
            const rowEl = target?.closest<HTMLElement>(".note-cols") ?? null;
            if (!rowEl || !view.dom.contains(rowEl)) {
              hide();
              return;
            }
            const cols = Array.from(rowEl.querySelectorAll<HTMLElement>(":scope > .note-col"));
            if (cols.length < 2) {
              hide();
              return;
            }
            // Stacked on narrow screens -> no horizontal divider.
            if (Math.abs(cols[0].getBoundingClientRect().top - cols[1].getBoundingClientRect().top) > 12) {
              hide();
              return;
            }
            for (let i = 0; i < cols.length - 1; i++) {
              const rA = cols[i].getBoundingClientRect();
              const rB = cols[i + 1].getBoundingClientRect();
              const mid = (rA.right + rB.left) / 2;
              if (Math.abs(e.clientX - mid) <= 11) {
                place(rowEl, cols, i);
                return;
              }
            }
            hide();
          };

          const onLeave = (e: MouseEvent) => {
            const rel = e.relatedTarget as globalThis.Node | null;
            if (rel && (host.contains(rel) || bar.contains(rel))) return;
            hide();
          };

          const onPointerDown = (e: PointerEvent) => {
            if (!active || !view.editable || e.button !== 0) return;
            e.preventDefault();
            e.stopPropagation();
            const { rowEl, idx } = active;
            const cols = Array.from(rowEl.querySelectorAll<HTMLElement>(":scope > .note-col"));
            if (cols.length < 2 || idx >= cols.length - 1) return;

            try {
              bar.setPointerCapture(e.pointerId);
            } catch {}

            const z = cssZoom(host) || 1;
            dragCleanup?.();
            const colWidths0 = cols.map((c) => c.getBoundingClientRect().width / z);
            const savedInline = cols.map((c) => c.style.getPropertyValue("--col-w"));
            const x0 = e.clientX;
            let latestWeights: (number | null)[] | null = null;
            dragging = true;
            bar.classList.add("is-drag");
            document.body.classList.add("note-resizing-x");

            const restoreInline = () => {
              cols.forEach((c, i) => {
                if (savedInline[i]) c.style.setProperty("--col-w", savedInline[i]);
                else c.style.removeProperty("--col-w");
              });
            };

            const move = (ev: PointerEvent) => {
              const nextCols = computeDividerResize(colWidths0, idx, (ev.clientX - x0) / z, !ev.altKey);
              const weights = columnWeightsFromWidths(nextCols);
              latestWeights = weights;
              cols.forEach((c, i) => {
                const w = weights[i];
                if (w != null) c.style.setProperty("--col-w", String(w));
                else c.style.removeProperty("--col-w");
              });
              place(rowEl, cols, idx);
              window.dispatchEvent(new Event("etude:note-img-layout"));
            };

            const cleanup = () => {
              dragging = false;
              bar.classList.remove("is-drag");
              document.body.classList.remove("note-resizing-x");
              window.removeEventListener("pointermove", move);
              window.removeEventListener("pointerup", finish);
              window.removeEventListener("pointercancel", cancel);
              window.removeEventListener("keydown", onKey, true);
              try {
                if (bar.hasPointerCapture(e.pointerId)) bar.releasePointerCapture(e.pointerId);
              } catch {}
              dragCleanup = null;
            };

            const cancel = () => {
              cleanup();
              restoreInline();
              window.dispatchEvent(new Event("etude:note-img-layout"));
            };

            const finish = () => {
              cleanup();
              restoreInline();
              if (latestWeights) commitWeights(rowEl, latestWeights);
              window.dispatchEvent(new Event("etude:note-img-layout"));
            };

            const onKey = (ev: KeyboardEvent) => {
              if (ev.key !== "Escape") return;
              ev.preventDefault();
              ev.stopPropagation();
              cancel();
            };

            dragCleanup = cancel;
            window.addEventListener("pointermove", move);
            window.addEventListener("pointerup", finish);
            window.addEventListener("pointercancel", cancel);
            window.addEventListener("keydown", onKey, true);
          };

          const onDblClick = (e: MouseEvent) => {
            if (!active || !view.editable) return;
            e.preventDefault();
            e.stopPropagation();
            const cols = Array.from(active.rowEl.querySelectorAll<HTMLElement>(":scope > .note-col"));
            if (cols.length >= 2) commitWeights(active.rowEl, cols.map(() => null));
          };

          host.addEventListener("mousemove", onMove);
          host.addEventListener("mouseleave", onLeave);
          bar.addEventListener("pointerdown", onPointerDown);
          bar.addEventListener("dblclick", onDblClick);
          return {
            update() {
              if (!active || dragging) return;
              if (!view.editable || !active.rowEl.isConnected) return void hide();
              const cols = Array.from(active.rowEl.querySelectorAll<HTMLElement>(":scope > .note-col"));
              if (cols.length < 2 || active.idx >= cols.length - 1) hide();
              else place(active.rowEl, cols, active.idx);
            },
            destroy() {
              dragCleanup?.();
              host.removeEventListener("mousemove", onMove);
              host.removeEventListener("mouseleave", onLeave);
              bar.removeEventListener("pointerdown", onPointerDown);
              bar.removeEventListener("dblclick", onDblClick);
              bar.remove();
            },
          };
        },
      }),
    ];
  },
  addCommands() {
    const findCols = (state: any): { pos: number; node: any; at: number } | null => {
      const { $from } = state.selection;
      for (let d = $from.depth; d > 0; d--) {
        if ($from.node(d).type.name === "columns") return { pos: $from.before(d), node: $from.node(d), at: $from.index(d) };
      }
      return null;
    };
    return {
      insertColumns:
        (n = 2) =>
        ({ chain, state }) => {
          // The row goes where the cursor's block is; the cursor lands in the first column.
          const at = state.selection.$from.before(1);
          return chain()
            .insertContent({ type: "columns", content: Array.from({ length: Math.max(2, Math.min(4, n)) }, () => ({ type: "column", content: [{ type: "paragraph" }] })) })
            .command(({ tr }) => {
              let target = -1;
              tr.doc.nodesBetween(at, tr.doc.content.size, (node, pos) => {
                if (target >= 0) return false;
                if (node.type.name === "columns") target = pos + 3;
                return target < 0;
              });
              if (target >= 0) tr.setSelection(TextSelection.create(tr.doc, target));
              return true;
            })
            .run();
        },
      addColumn:
        () =>
        ({ state, tr, dispatch }) => {
          const c = findCols(state);
          if (!c || c.node.childCount >= 4) return false;
          if (dispatch) {
            const end = c.pos + c.node.nodeSize - 1;
            tr.insert(end, state.schema.nodes.column.create(null, state.schema.nodes.paragraph.create()));
          }
          return true;
        },
      removeColumn:
        () =>
        ({ state, tr, dispatch }) => {
          const c = findCols(state);
          if (!c) return false;
          if (dispatch) {
            // The column goes; what was written in it moves into the column beside it (nothing is lost).
            const cols: any[] = [];
            c.node.forEach((col: any) => cols.push(col));
            const gone = cols[c.at];
            const into = c.at > 0 ? c.at - 1 : 1;
            const keep = (b: any) => !(b.type.name === "paragraph" && b.content.size === 0);
            const moved = gone.content.content.filter(keep);
            const merged = cols.map((col: any, i: number) => (i === into ? col.type.create(col.attrs, into < c.at ? [...col.content.content, ...moved] : [...moved, ...col.content.content]) : col)).filter((_: any, i: number) => i !== c.at);
            if (merged.length < 2) {
              const blocks = merged.flatMap((col: any) => col.content.content);
              tr.replaceWith(c.pos, c.pos + c.node.nodeSize, blocks.length ? blocks : [state.schema.nodes.paragraph.create()]);
            } else {
              const weights = normalizeRowColumnWeights(merged.map((col: any) => col.attrs?.width));
              const normalized = merged.map((col: any, i: number) =>
                (col.attrs?.width ?? null) === weights[i] ? col : col.type.create({ ...col.attrs, width: weights[i] }, col.content),
              );
              tr.replaceWith(c.pos, c.pos + c.node.nodeSize, c.node.type.create(c.node.attrs, normalized));
            }
          }
          return true;
        },
      unwrapColumns:
        () =>
        ({ state, tr, dispatch }) => {
          const c = findCols(state);
          if (!c) return false;
          if (dispatch) {
            const blocks: any[] = [];
            c.node.forEach((col: any) => col.forEach((b: any) => blocks.push(b)));
            tr.replaceWith(c.pos, c.pos + c.node.nodeSize, blocks);
          }
          return true;
        },
    };
  },
});

export const NoteStyle = [TextStyle, StyleAttrs, TextAlign.configure({ types: ["heading", "paragraph"], alignments: ["left", "center", "right", "justify"] }), Columns, Column];
