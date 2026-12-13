// Formatting UI for notes: the "Aa" picker in the selection bar (text colour, highlight, font, size), the
// alignment buttons, and the block menu that the ⋮⋮ grip opens (turn into, colour the whole block, align,
// duplicate, delete).
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Editor } from "@tiptap/react";
import type { ChainedCommands } from "@tiptap/core";
import { turnBlock } from "./note-list-turn";
import { setToggleAt, turnLineToToggle, untoggle } from "./note-toggle";
import { toggleLevel, type ToggleLevel } from "./toggle-turn.ts";
import { isPseudocode } from "./pseudocode";
import type { TurnKind } from "./list-turn";
import { NodeSelection, TextSelection } from "@tiptap/pm/state";
import { AlignCenter, AlignJustify, AlignLeft, AlignRight, ChevronDown, Columns2, Copy, Trash2 } from "lucide-react";
import { COLORS, FONTS, SIZES } from "./note-style";
import { BLOCK_MENU_EVENT, type BlockMenuDetail } from "./note-handle";
import { IMAGE_WIDTH_PRESETS, normalizeImageWidth, presetWidthPx } from "./image-resize-math";
import { RESIZABLE_BLOCK_TYPES } from "./note-block-resize";
import { cssZoom } from "@/lib/pane-zoom";
import { cn } from "@/lib/utils";
import { intlLocale, useI18n } from "@/lib/i18n";
import { EXIT_MS, usePresence, useRetainedValue, type PresenceProps } from "@/lib/motion-presence";

const stop = (e: React.MouseEvent) => e.preventDefault();

/** The current text style at the selection (the first value found). */
function current(editor: Editor) {
  const a = editor.getAttributes("textStyle") as Record<string, string | undefined>;
  const id = (re: RegExp, v?: string) => (v && re.exec(v)?.[1]) || null;
  return {
    color: id(/^var\(--nc-(\w+)\)$/, a.color),
    bg: id(/^var\(--nc-(\w+)-bg\)$/, a.backgroundColor),
    font: FONTS.find((f) => f.css === a.fontFamily)?.id ?? null,
    size: SIZES.find((s) => s.css === a.fontSize)?.id ?? null,
  };
}

function Swatches({ editor, onDone, presenceProps }: { editor: Editor; onDone?(): void; presenceProps?: PresenceProps }) {
  const { t } = useI18n();
  const cur = current(editor);
  const chip = (key: string, on: boolean, label: string, run: () => void, child: React.ReactNode) => (
    <button key={key} type="button" title={label} aria-label={label} aria-pressed={on} onMouseDown={stop} onClick={() => (run(), onDone?.())} className={cn("note-swatch", on && "is-on")}>
      {child}
    </button>
  );
  return (
    <div className="note-fmt-pop" onMouseDown={stop} {...presenceProps}>
      <div className="note-fmt-head">{t("notes.editor.format.textColour")}</div>
      <div className="note-swatches">
        {chip("color-default", !cur.color, t("notes.editor.format.defaultColour"), () => editor.chain().focus().setTextColor(null).run(), <span className="note-swatch-a">A</span>)}
        {COLORS.map((c) => chip(`color-${c.id}`, cur.color === c.id, t("notes.editor.format.colorText", { color: t(`notes.editor.format.color.${c.id}`) }), () => editor.chain().focus().setTextColor(c.id).run(), <span className="note-swatch-a" style={{ color: `var(--nc-${c.id})` }}>A</span>))}
      </div>
      <div className="note-fmt-head">{t("notes.editor.format.highlight")}</div>
      <div className="note-swatches">
        {chip("bg-none", !cur.bg, t("notes.editor.format.noHighlight"), () => editor.chain().focus().setHighlightColor(null).run(), <span className="note-swatch-bg is-none" />)}
        {COLORS.map((c) => chip(`bg-${c.id}`, cur.bg === c.id, t("notes.editor.format.colorHighlight", { color: t(`notes.editor.format.color.${c.id}`) }), () => editor.chain().focus().setHighlightColor(c.id).run(), <span className="note-swatch-bg" style={{ background: `var(--nc-${c.id}-bg)` }} />))}
      </div>
      <div className="note-fmt-head">{t("notes.editor.format.fontHeading")}</div>
      <div className="note-fmt-row">
        {chip("font-page", !cur.font, t("notes.editor.format.pageFont"), () => editor.chain().focus().setNoteFont(null).run(), <span className="note-fmt-word">{t("notes.editor.format.pageFontShort")}</span>)}
        {FONTS.map((f) => {
          const label = t(`notes.editor.format.font.${f.id}`);
          return chip(`font-${f.id}`, cur.font === f.id, t("notes.editor.format.fontOption", { font: label }), () => editor.chain().focus().setNoteFont(f.id).run(), <span className="note-fmt-word" style={{ fontFamily: f.css }}>{label}</span>);
        })}
      </div>
      <div className="note-fmt-head">{t("notes.editor.format.sizeHeading")}</div>
      <div className="note-fmt-row">
        {chip("size-normal", !cur.size, t("notes.editor.format.normalSize"), () => editor.chain().focus().setNoteSize(null).run(), <span className="note-fmt-word">{t("notes.editor.format.normalSizeShort")}</span>)}
        {SIZES.map((s) => {
          const label = t(`notes.editor.format.size.${s.id}`);
          return chip(`size-${s.id}`, cur.size === s.id, t("notes.editor.format.sizeText", { size: label }), () => editor.chain().focus().setNoteSize(s.id).run(), <span className="note-fmt-word">{label}</span>);
        })}
      </div>
    </div>
  );
}

/** Re-renders on every editor change, so selected states follow what was just picked. */
function useTick(editor: Editor) {
  const [, set] = useState(0);
  useEffect(() => {
    const f = () => set((n) => n + 1);
    editor.on("transaction", f);
    return () => void editor.off("transaction", f);
  }, [editor]);
}

/** "Aa ▾" in the selection bar: opens the colour, highlight, font and size picker above it (below near the top). */
export function StyleButton({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [up, setUp] = useState(true);
  const btn = useRef<HTMLButtonElement>(null);
  const presence = usePresence(open, EXIT_MS.pop);
  useTick(editor);
  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => !(e.target as HTMLElement).closest(".note-fmt-anchor") && setOpen(false);
    const esc = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    const off = () => setOpen(false);
    editor.on("blur", off);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
      editor.off("blur", off);
    };
  }, [open, editor]);
  const cur = current(editor);
  return (
    <span className="note-fmt-anchor">
      <button
        ref={btn}
        type="button"
        aria-label={t("notes.editor.format.styleButton")}
        title={t("notes.editor.format.styleButton")}
        aria-expanded={open}
        onMouseDown={stop}
        onClick={() => {
          // Above the bar when there's room, so the picker doesn't sit on the words being styled.
          // Preserve orientation during close so the exit animation stays anchored.
          if (!open) setUp((btn.current?.getBoundingClientRect().top ?? 0) > 400);
          setOpen((o) => !o);
        }}
        className={cn("flex h-8 items-center gap-0.5 rounded-[7px] px-1.5 text-muted-foreground hover:bg-accent hover:text-foreground", open && "bg-accent text-foreground")}
      >
        <span className="text-[14px] font-[650] leading-none" style={{ color: cur.color ? `var(--nc-${cur.color})` : undefined, background: cur.bg ? `var(--nc-${cur.bg}-bg)` : undefined, padding: "1px 2px", borderRadius: 3 }}>Aa</span>
        <ChevronDown className="size-3" />
      </button>
      {presence.mounted && (
        <div className={cn("note-fmt-wrap", up ? "is-up" : "is-down")}>
          <Swatches editor={editor} presenceProps={presence.props} />
        </div>
      )}
    </span>
  );
}

const ALIGNS = [
  { id: "left", label: "Align left", Icon: AlignLeft },
  { id: "center", label: "Centre", Icon: AlignCenter },
  { id: "right", label: "Align right", Icon: AlignRight },
  { id: "justify", label: "Justify", Icon: AlignJustify },
] as const;

/** The alignment of the block the selection starts in. */
function alignOf(editor: Editor): string {
  return String(editor.getAttributes("paragraph").textAlign ?? editor.getAttributes("heading").textAlign ?? "left");
}

export function AlignButton({ editor }: { editor: Editor }) {
  const { t, locale } = useI18n();
  useTick(editor);
  const now = alignOf(editor);
  const at = Math.max(0, ALIGNS.findIndex((a) => a.id === now));
  const A = ALIGNS[at];
  const next = ALIGNS[(at + 1) % ALIGNS.length];
  const curLabel = t(`notes.editor.format.align.${A.id}`);
  const nextLabel = t(`notes.editor.format.align.${next.id}`);
  const tip = t("notes.editor.format.alignCycle", { current: curLabel, next: nextLabel.toLocaleLowerCase(intlLocale(locale)) });
  return (
    <button type="button" aria-label={tip} title={tip} onMouseDown={stop} onClick={() => editor.chain().focus().setTextAlign(next.id).run()} className="flex size-8 items-center justify-center rounded-[7px] text-muted-foreground hover:bg-accent hover:text-foreground">
      <A.Icon className="size-4" />
    </button>
  );
}

// ---------------------------------------------------------------- the block menu

type PMNode = NonNullable<ReturnType<Editor["state"]["doc"]["nodeAt"]>>;
type Cmd = (c: ChainedCommands) => ChainedCommands;
/**
 * `kind` is what a list item becomes; text kinds (`after`) first make the item plain text, in place. `toggle` marks the
 * toggles: a line becomes one taking in its section (a heading's), a toggle just changes size.
 */
const TURN_INTO: { id: string; labelKey: string; level?: number; glyph: string; kind: TurnKind; cmd: Cmd; after?: Cmd; toggle?: ToggleLevel; on(n: PMNode): boolean }[] = [
  { id: "p", labelKey: "notes.editor.block.text", glyph: "¶", kind: "text", cmd: (c) => c.setParagraph(), on: (n) => n.type.name === "paragraph" },
  ...([1, 2, 3] as const).map((level) => ({ id: `h${level}`, labelKey: "notes.editor.block.heading", level, glyph: `H${level}`, kind: "text" as const, cmd: (c: ChainedCommands) => c.setHeading({ level }), after: (c: ChainedCommands) => c.setHeading({ level }), on: (n: PMNode) => n.type.name === "heading" && n.attrs.level === level })),
  { id: "ul", labelKey: "notes.editor.block.bulletList", glyph: "•", kind: "bulletList", cmd: (c) => c.toggleBulletList(), on: (n) => n.type.name === "bulletList" },
  { id: "ol", labelKey: "notes.editor.block.orderedList", glyph: "1.", kind: "orderedList", cmd: (c) => c.toggleOrderedList(), on: (n) => n.type.name === "orderedList" },
  { id: "todo", labelKey: "notes.editor.block.todoList", glyph: "☐", kind: "taskList", cmd: (c) => c.toggleTaskList(), on: (n) => n.type.name === "taskList" },
  { id: "quote", labelKey: "notes.editor.block.quote", glyph: "❝", kind: "text", cmd: (c) => c.toggleBlockquote(), after: (c) => c.toggleBlockquote(), on: (n) => n.type.name === "blockquote" },
  { id: "code", labelKey: "notes.editor.block.code", glyph: "</>", kind: "text", cmd: (c) => c.toggleCodeBlock(), after: (c) => c.toggleCodeBlock(), on: (n) => n.type.name === "codeBlock" && !isPseudocode(n.attrs.language) },
  { id: "pseudocode", labelKey: "notes.editor.block.pseudocode", glyph: "ƒ", kind: "text", cmd: (c) => c.setCodeBlock({ language: "pseudocode" }), after: (c) => c.setCodeBlock({ language: "pseudocode" }), on: (n) => n.type.name === "codeBlock" && isPseudocode(n.attrs.language) },
  { id: "toggle", labelKey: "notes.editor.block.toggle", glyph: "▸", kind: "text", cmd: (c) => c, toggle: null, on: (n) => n.type.name === "details" && !toggleLevel(n) },
  ...([1, 2, 3] as const).map((level) => ({ id: `th${level}`, labelKey: "notes.editor.block.toggleHeading", level, glyph: `▸H${level}`, kind: "text" as const, cmd: (c: ChainedCommands) => c, toggle: level, on: (n: PMNode) => n.type.name === "details" && toggleLevel(n) === level })),
];

/** "Turn into" on a toggle, or into one: a toggle changes size or lets its title out as a line first. */
function turnToggle(editor: Editor, pos: number, node: PMNode, t: (typeof TURN_INTO)[number]) {
  if (node.type.name === "details") {
    if (t.toggle !== undefined) return setToggleAt(editor, pos, t.toggle);
    if (!untoggle(editor, pos)) return;
    return turnBlock(editor, t.kind, t.cmd, undefined, t.after);
  }
  turnLineToToggle(editor, t.toggle ?? null);
}

/** Puts the cursor inside the block at `pos` (text blocks) so the turn-into commands act on it. */
function selectInside(editor: Editor, pos: number) {
  const node = editor.state.doc.nodeAt(pos);
  if (!node) return;
  if (node.isTextblock) editor.commands.setTextSelection({ from: pos + 1, to: pos + node.nodeSize - 1 });
  else {
    // A list or a quote: select its first text line.
    let inner = -1;
    node.descendants((n, p) => {
      if (inner < 0 && n.isTextblock) inner = pos + 1 + p;
      return inner < 0;
    });
    if (inner >= 0) {
      const t = editor.state.doc.nodeAt(inner)!;
      editor.commands.setTextSelection({ from: inner + 1, to: inner + t.nodeSize - 1 });
    }
  }
}

type BlockMenuSnapshot = {
  pos: number;
  x: number;
  y: number;
  node: PMNode;
  kindOf: PMNode;
  isItem: boolean;
  isToggle: boolean;
  textish: boolean;
  turns: typeof TURN_INTO;
  inColumns: boolean;
  colW: number;
};

export function BlockMenu({ editor }: { editor: Editor }) {
  const { t } = useI18n();
  const [at, setAt] = useState<{ pos: number; x: number; y: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const h = (ev: Event) => {
      const d = (ev as CustomEvent<BlockMenuDetail>).detail;
      if (d.view !== editor.view) return;
      setAt({ pos: d.pos, x: d.rect.left, y: d.rect.bottom + 6 });
    };
    window.addEventListener(BLOCK_MENU_EVENT, h);
    return () => window.removeEventListener(BLOCK_MENU_EVENT, h);
  }, [editor]);
  let liveSnap: BlockMenuSnapshot | null = null;
  if (at && at.pos >= 0 && at.pos <= editor.state.doc.content.size) {
    const liveNode = editor.state.doc.nodeAt(at.pos);
    if (liveNode) {
      const parent = editor.state.doc.resolve(at.pos).parent;
      // A list item's grip: "Turn into" changes that item alone, and shows the kind of list it's in.
      const isItem = liveNode.type.name === "listItem" || liveNode.type.name === "taskItem";
      const kindOf = isItem ? parent : liveNode;
      const isToggle = liveNode.type.name === "details";
      const textish = isItem || isToggle || (liveNode.isTextblock && liveNode.type.name !== "codeBlock") || ["bulletList", "orderedList", "taskList", "blockquote"].includes(liveNode.type.name);
      // Toggles turn from and into lines of text (and each other), not lists or quotes.
      const turns = TURN_INTO.filter((turn) => turn.toggle === undefined || isToggle || (liveNode.isTextblock && !isItem));
      const inColumns = parent.type.name === "column";
      const dom = editor.view.nodeDOM(at.pos);
      const colW =
        dom && dom.nodeType === 1
          ? (dom as HTMLElement).getBoundingClientRect().width / (cssZoom(dom as HTMLElement) || 1) || 720
          : 720;
      liveSnap = { pos: at.pos, x: at.x, y: at.y, node: liveNode, kindOf, isItem, isToggle, textish, turns, inColumns, colW };
    }
  }
  const hasLive = Boolean(liveSnap);

  useEffect(() => {
    if (at && !hasLive) setAt(null);
  }, [at, hasLive]);

  useEffect(() => {
    if (!hasLive) return;
    const close = (e: MouseEvent) => !box.current?.contains(e.target as globalThis.Node) && setAt(null);
    const esc = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      setAt(null);
      editor.commands.focus();
    };
    window.addEventListener("mousedown", close);
    window.addEventListener("keydown", esc);
    return () => {
      window.removeEventListener("mousedown", close);
      window.removeEventListener("keydown", esc);
    };
  }, [hasLive, editor]);
  // Keep it on screen.
  useEffect(() => {
    const el = box.current;
    if (!el || !at || !hasLive) return;
    const r = el.getBoundingClientRect();
    if (r.bottom > innerHeight - 8) el.style.top = `${Math.max(8, innerHeight - 8 - r.height)}px`;
  }, [at, hasLive]);

  const bmPresence = usePresence(hasLive, EXIT_MS.pop);
  const snap = useRetainedValue(liveSnap, bmPresence.mounted);

  if (!bmPresence.mounted || !snap) return null;
  const { pos, x, y, node, kindOf, isItem, isToggle, textish, turns, inColumns, colW } = snap;
  const done = () => setAt(null);
  const run = (f: () => void) => () => {
    if (!at) return;
    f();
    done();
  };
  const item = (label: string, Icon: React.ComponentType<{ className?: string }>, f: () => void, danger = false) => (
    <button type="button" onMouseDown={stop} onClick={run(f)} className={cn("note-bm-item", danger && "is-danger")}>
      <Icon className="size-4" /> {label}
    </button>
  );
  return createPortal(
    <div ref={box} className="note-bm" style={{ left: x, top: y }} role="menu" aria-label={t("notes.editor.blockMenu.aria")} {...bmPresence.props}>
      {textish && (
        <>
          <div className="note-fmt-head">{t("notes.editor.blockMenu.turnInto")}</div>
          <div className="note-bm-grid">
            {turns.map((turn) => {
              const on = turn.on(kindOf);
              const label = turn.level !== undefined ? t(turn.labelKey, { level: turn.level }) : t(turn.labelKey);
              return (
                <button key={turn.id} type="button" title={label} aria-pressed={on} onMouseDown={stop} onClick={run(() => (selectInside(editor, pos), on ? undefined : isToggle || turn.toggle !== undefined ? turnToggle(editor, pos, node, turn) : node.isTextblock || isItem ? turnBlock(editor, turn.kind, turn.cmd, undefined, turn.after) : turn.cmd(editor.chain().focus()).run()))} className={cn("note-bm-turn", on && "is-on")}>
                  <span className="note-bm-glyph">{turn.glyph}</span>
                  <span className="truncate">{label}</span>
                </button>
              );
            })}
          </div>
          <div className="note-fmt-head">{t("notes.editor.blockMenu.colour")}</div>
          <div className="note-swatches">
            <button type="button" title={t("notes.editor.blockMenu.defaultColourShort")} aria-label={t("notes.editor.format.defaultColour")} onMouseDown={stop} onClick={run(() => (selectInside(editor, pos), editor.chain().focus().setTextColor(null).setHighlightColor(null).run()))} className="note-swatch">
              <span className="note-swatch-a">A</span>
            </button>
            {COLORS.map((c) => {
              const colorLabel = t(`notes.editor.format.color.${c.id}`);
              return (
                <button key={c.id} type="button" title={colorLabel} aria-label={t("notes.editor.format.colorText", { color: colorLabel })} onMouseDown={stop} onClick={run(() => (selectInside(editor, pos), editor.chain().focus().setTextColor(c.id).run()))} className="note-swatch">
                  <span className="note-swatch-a" style={{ color: `var(--nc-${c.id})` }}>A</span>
                </button>
              );
            })}
          </div>
          <div className="note-fmt-head">{t("notes.editor.format.highlight")}</div>
          <div className="note-swatches">
            <button type="button" title={t("notes.editor.format.noHighlight")} aria-label={t("notes.editor.format.noHighlight")} onMouseDown={stop} onClick={run(() => (selectInside(editor, pos), editor.chain().focus().setHighlightColor(null).run()))} className="note-swatch">
              <span className="note-swatch-bg is-none" />
            </button>
            {COLORS.map((c) => {
              const hlLabel = t("notes.editor.format.colorHighlight", { color: t(`notes.editor.format.color.${c.id}`) });
              return (
                <button key={c.id} type="button" title={hlLabel} aria-label={hlLabel} onMouseDown={stop} onClick={run(() => (selectInside(editor, pos), editor.chain().focus().setHighlightColor(c.id).run()))} className="note-swatch">
                  <span className="note-swatch-bg" style={{ background: `var(--nc-${c.id}-bg)` }} />
                </button>
              );
            })}
          </div>
          {node.isTextblock && (
            <>
            <div className="note-fmt-head">{t("notes.editor.blockMenu.align")}</div>
            <div className="note-bm-aligns">
              {ALIGNS.map((a) => {
                const aLabel = t(`notes.editor.format.align.${a.id}`);
                return (
                  <button key={a.id} type="button" title={aLabel} aria-label={aLabel} aria-pressed={(node.attrs.textAlign ?? "left") === a.id} onMouseDown={stop} onClick={run(() => (selectInside(editor, pos), editor.chain().focus().setTextAlign(a.id).run()))} className={cn("note-bm-align", (node.attrs.textAlign ?? "left") === a.id && "is-on")}>
                    <a.Icon className="size-4" />
                  </button>
                );
              })}
            </div>
            </>
          )}
          <div className="note-bm-sep" />
        </>
      )}
      {(node.type.name === "image" || RESIZABLE_BLOCK_TYPES.has(node.type.name)) && (() => {
        const isResizableBlock = RESIZABLE_BLOCK_TYPES.has(node.type.name);
        const curAlign = node.attrs.align ?? "left";
        const savedW = normalizeImageWidth(node.attrs.width);
        const curPct = savedW != null ? Math.round((Math.min(colW, savedW) / Math.max(1, colW)) * 100) : 100;
        const minW = node.type.name === "mathBlock" ? 160 : 180;
        const patchNode = (patch: Record<string, unknown>) => {
          if (pos < 0 || pos >= editor.state.doc.content.size) return;
          const live = editor.state.doc.nodeAt(pos);
          if (!live || live.type !== node.type) return;
          const tr = editor.state.tr.setNodeMarkup(pos, undefined, { ...live.attrs, ...patch });
          try {
            tr.setSelection(NodeSelection.create(tr.doc, pos));
          } catch {}
          editor.view.dispatch(tr);
          editor.view.focus();
          window.dispatchEvent(new Event("etude:note-img-layout"));
        };
        return (
          <>
            <div className="note-fmt-head">{t("notes.editor.blockMenu.align")}</div>
            <div className="note-bm-aligns">
              {ALIGNS.slice(0, 3).map((a) => {
                const aLabel = t(`notes.editor.format.align.${a.id}`);
                return (
                  <button
                    key={a.id}
                    type="button"
                    title={aLabel}
                    aria-label={aLabel}
                    aria-pressed={curAlign === a.id}
                    onMouseDown={stop}
                    onClick={run(() => patchNode({ align: a.id === "left" ? null : a.id }))}
                    className={cn("note-bm-align", curAlign === a.id && "is-on")}
                  >
                    <a.Icon className="size-4" />
                  </button>
                );
              })}
            </div>
            {isResizableBlock && (
              <>
                <div className="note-fmt-head">{t("notes.editor.format.sizeHeading")}</div>
                <div className="note-bm-aligns">
                  {IMAGE_WIDTH_PRESETS.map((pct) => {
                    const label = t("notes.editor.image.widthPercent", { percent: pct });
                    const active = Math.abs(curPct - pct) <= 2;
                    return (
                      <button
                        key={pct}
                        type="button"
                        title={label}
                        aria-label={label}
                        aria-pressed={active}
                        onMouseDown={stop}
                        onClick={run(() => {
                          const rawW = presetWidthPx(pct, colW, null);
                          const nextW = rawW == null ? null : Math.min(Math.round(colW), Math.max(minW, rawW));
                          patchNode({ width: nextW });
                        })}
                        className={cn("note-bm-align text-[12px] font-medium tabular-nums", active && "is-on")}
                      >
                        {pct}%
                      </button>
                    );
                  })}
                </div>
              </>
            )}
            <div className="note-bm-sep" />
          </>
        );
      })()}
      {!inColumns && !isItem && node.type.name !== "columns" &&
        item(t("notes.editor.blockMenu.twoColumns"), Columns2, () => {
          const tr = editor.state.tr;
          const s = editor.state.schema;
          const empty = s.nodes.column.create(null, s.nodes.paragraph.create());
          tr.replaceWith(pos, pos + node.nodeSize, s.nodes.columns.create(null, [s.nodes.column.create(null, node), empty]));
          editor.view.dispatch(tr);
          editor.commands.focus();
        })}
      {item(t("notes.editor.blockMenu.duplicate"), Copy, () => {
        const tr = editor.state.tr.insert(pos + node.nodeSize, node.copy(node.content));
        tr.setSelection(NodeSelection.create(tr.doc, pos + node.nodeSize));
        editor.view.dispatch(tr);
        editor.commands.focus();
      })}
      {item(
        t("notes.editor.blockMenu.delete"),
        Trash2,
        () => {
          const tr = editor.state.tr.delete(pos, pos + node.nodeSize);
          const p = Math.min(pos, tr.doc.content.size);
          try {
            tr.setSelection(TextSelection.near(tr.doc.resolve(p)));
          } catch {}
          editor.view.dispatch(tr);
          editor.commands.focus();
        },
        true,
      )}
    </div>,
    document.body,
  );
}
