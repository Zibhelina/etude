// Markdown with live preview, the way Obsidian edits: formatting renders in place, math renders
// with KaTeX, code blocks are highlighted, and the raw markup comes back only where the cursor is.
// Framework-free so card frames can use it; the app wraps it in a React component.
import { Compartment, EditorSelection, EditorState, Facet, Prec, StateEffect, StateField, type Extension, type Range, type Text } from "@codemirror/state";
import { Decoration, EditorView, WidgetType, drawSelection, keymap, placeholder as placeholderExt, type DecorationSet } from "@codemirror/view";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { ensureSyntaxTree, syntaxHighlighting, syntaxTree } from "@codemirror/language";
import type { Tree } from "@lezer/common";
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { classHighlighter } from "@lezer/highlight";
import type { BlockContext, InlineContext, Line, MarkdownConfig } from "@lezer/markdown";
import type { SyntaxNodeRef } from "@lezer/common";
import { editorTheme, leaveModEnter, type EditorHandle } from "./code-editor";

/** The parts of KaTeX the editor needs; passed in so card frames can share the copy they already load. */
export interface Katex {
  render(tex: string, el: HTMLElement, opts: Record<string, unknown>): void;
  renderToString?(tex: string, opts?: Record<string, unknown>): string;
}

export interface MarkdownEditorOptions {
  value?: string;
  placeholder?: string;
  ariaLabel?: string;
  readOnly?: boolean;
  /** Mark the editor as the card's first focus target. */
  autofocus?: boolean;
  /** Minimum visible lines (default 3). */
  minLines?: number;
  katex: Katex;
  onChange?(value: string): void;
  /** Custom Mod-Enter handler (defaults to swallowing Mod-Enter so host submit takes it). */
  onModEnter?(view: EditorView): boolean;
  extensions?: Extension[];
  /** More Markdown grammar (the file editor adds [[links]], ==marks== and the like); drawn by `mdNodes` handlers. */
  syntax?: MarkdownConfig[];
}

/** What a handler for extra syntax gets while the live preview is built. */
export interface MdBuild {
  state: EditorState;
  doc: Text;
  /** Add decorations. */
  push(...d: Range<Decoration>[]): void;
  /** The cursor or a selection touches this range (and the editor has focus): show its markup. */
  touches(from: number, to: number): boolean;
  /** The same, for the whole line at `pos`. */
  lineActive(pos: number): boolean;
  focused: boolean;
  /** When set, only decorations overlapping `[from, to]` are being incrementally rebuilt. */
  range?: { from: number; to: number };
}
/**
 * Extra drawing for the live preview, node by node. A handler returns false to skip the node's children, true when
 * it drew the node itself (the built-in drawing is skipped, children still visited), or nothing to leave it alone.
 */
export const mdNodes = Facet.define<(node: SyntaxNodeRef, cx: MdBuild) => boolean | void>();

// ---------------------------------------------------------------- math in the markdown grammar

const DOLLAR = 36, BACKSLASH = 92, NEWLINE = 10;
const isWord = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95;
const isSpace = (c: number) => c === 32 || c === 9 || c === NEWLINE;

/** `$…$`, `$$…$$`, `\(…\)` and `\[…\]` inline; `$$` or `\[` blocks on their own lines. Same rules as the card renderer. */
const mathSyntax: MarkdownConfig = {
  defineNodes: [{ name: "BlockMath", block: true }, { name: "InlineMath" }, { name: "MathMark" }],
  parseBlock: [
    {
      name: "BlockMath",
      before: "FencedCode",
      parse(cx: BlockContext, line: Line) {
        if (line.indent >= 4) return false;
        const t = line.text.slice(line.pos);
        const open = t.startsWith("$$") ? "$$" : t.startsWith("\\[") ? "\\[" : null;
        if (!open) return false;
        const close = open === "$$" ? "$$" : "\\]";
        const from = cx.lineStart + line.pos;
        const marks = [cx.elt("MathMark", from, from + 2)];
        const same = t.indexOf(close, 2);
        if (same >= 0) {
          // Text after the closing mark makes it inline math in a paragraph instead.
          if (t.slice(same + 2).trim()) return false;
          const to = from + same + 2;
          marks.push(cx.elt("MathMark", to - 2, to));
          cx.nextLine();
          cx.addElement(cx.elt("BlockMath", from, to, marks));
          return true;
        }
        let to = cx.lineStart + line.text.length;
        while (cx.nextLine()) {
          const j = line.text.indexOf(close);
          if (j >= 0) {
            const end = cx.lineStart + j + 2;
            marks.push(cx.elt("MathMark", end - 2, end));
            to = end;
            cx.nextLine();
            break;
          }
          to = cx.lineStart + line.text.length;
        }
        cx.addElement(cx.elt("BlockMath", from, to, marks));
        return true;
      },
      endLeaf: (_cx: BlockContext, line: Line) => /^ {0,3}(\$\$|\\\[)/.test(line.text),
    },
  ],
  parseInline: [
    {
      // $…$ and $$…$$ come after InlineCode, so `$5` inside backticks stays code.
      name: "InlineMath",
      after: "InlineCode",
      parse(cx: InlineContext, next: number, pos: number) {
        if (next !== DOLLAR) return -1;
        const add = (to: number, m: number) => {
          cx.addElement(cx.elt("InlineMath", pos, to, [cx.elt("MathMark", pos, pos + m), cx.elt("MathMark", to - m, to)]));
          return to;
        };
        if (cx.char(pos + 1) === DOLLAR) {
          for (let i = pos + 3; i < cx.end - 1; i++) if (cx.char(i) === DOLLAR && cx.char(i + 1) === DOLLAR) return add(i + 2, 2);
          return -1;
        }
        const prev = pos > cx.offset ? cx.char(pos - 1) : -1;
        if (prev === BACKSLASH || prev === DOLLAR || isWord(prev)) return -1;
        const first = cx.char(pos + 1);
        if (first < 0 || isSpace(first)) return -1;
        for (let i = pos + 1; i < cx.end; i++) {
          const c = cx.char(i);
          if (c === NEWLINE) return -1;
          if (c === BACKSLASH) { i++; continue; }
          if (c === DOLLAR) {
            if (isSpace(cx.char(i - 1))) return -1;
            const after = cx.char(i + 1);
            if (after >= 48 && after <= 57) return -1;
            return add(i + 1, 1);
          }
        }
        return -1;
      },
    },
    {
      // \(…\) and \[…\] have to beat Escape, which would otherwise eat the backslash.
      name: "InlineMathBackslash",
      before: "Escape",
      parse(cx: InlineContext, next: number, pos: number) {
        if (next !== BACKSLASH) return -1;
        const n = cx.char(pos + 1);
        if (n !== 40 && n !== 91) return -1;
        const close = n === 40 ? 41 : 93;
        for (let i = pos + 2; i < cx.end - 1; i++)
          if (cx.char(i) === BACKSLASH && cx.char(i + 1) === close) {
            cx.addElement(cx.elt("InlineMath", pos, i + 2, [cx.elt("MathMark", pos, pos + 2), cx.elt("MathMark", i, i + 2)]));
            return i + 2;
          }
        return -1;
      },
    },
  ],
};

// ---------------------------------------------------------------- widgets

let katexImpl: Katex | null = null;

class MathWidget extends WidgetType {
  constructor(readonly tex: string, readonly display: boolean, readonly block: boolean, readonly preview = false) {
    super();
  }
  eq(o: MathWidget) {
    return o.tex === this.tex && o.display === this.display && o.block === this.block && o.preview === this.preview;
  }
  toDOM() {
    const el = document.createElement(this.block ? "div" : "span");
    el.className = this.block ? `cm-md-math-block${this.preview ? " cm-md-math-preview" : ""}` : "cm-md-math";
    const tex = this.tex.trim();
    if (!tex) {
      el.textContent = this.preview ? "" : "$\u2009$";
      el.classList.add("cm-md-empty");
    } else {
      try {
        katexImpl?.render(tex, el, { displayMode: this.display, throwOnError: false, strict: "ignore", output: "html" });
      } catch {
        el.textContent = tex;
      }
    }
    // CodeMirror measures widget boxes and cannot see vertical margins; wrap block previews in a padded outer box.
    if (this.block && this.preview) {
      const box = document.createElement("div");
      box.className = "cm-md-math-preview-box";
      box.appendChild(el);
      return box;
    }
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

class TextWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string) {
    super();
  }
  eq(o: TextWidget) {
    return o.text === this.text && o.cls === this.cls;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.cls;
    el.textContent = this.text;
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

class RuleWidget extends WidgetType {
  eq() {
    return true;
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = "cm-md-hr";
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

// ---------------------------------------------------------------- decorations

const setFocus = StateEffect.define<boolean>();
const focusField = StateField.define<boolean>({
  create: () => false,
  update(v, tr) {
    for (const e of tr.effects) if (e.is(setFocus)) return e.value;
    return v;
  },
});

const hide = Decoration.replace({});
const mark = (cls: string) => Decoration.mark({ class: cls });
const lineDeco = (cls: string) => Decoration.line({ class: cls });

function mathSource(text: string): { tex: string; display: boolean; open: number } {
  const open = text.startsWith("$$") || text.startsWith("\\[") || text.startsWith("\\(") ? 2 : 1;
  const display = text.startsWith("$$") || text.startsWith("\\[");
  const closeMark = text.startsWith("$$") ? "$$" : text.startsWith("\\[") ? "\\]" : text.startsWith("\\(") ? "\\)" : "$";
  const closed = text.length >= open * 2 && text.endsWith(closeMark);
  return { tex: text.slice(open, closed ? text.length - closeMark.length : undefined), display, open };
}

function decorateTree(state: EditorState, tree: Tree, range?: { from: number; to: number }): Range<Decoration>[] {
  const focused = state.field(focusField);
  const doc = state.doc;
  const ranges = state.selection.ranges;
  const touches = (from: number, to: number) => focused && ranges.some((r) => r.from <= to && r.to >= from);
  const lineActive = (pos: number) => {
    const l = doc.lineAt(pos);
    return touches(l.from, l.to);
  };
  const head = state.selection.main.head;
  const out: Range<Decoration>[] = [];
  const extra = state.facet(mdNodes);
  const cx: MdBuild = { state, doc, push: (...d) => void out.push(...d), touches, lineActive, focused, range };

  tree.iterate({
    from: range?.from,
    to: range?.to,
    enter(node) {
      const { from, to } = node;
      const name = node.name;
      for (const h of extra) {
        const r = h(node, cx);
        if (r === false) return false;
        if (r === true) return undefined;
      }
      const parent = node.node.parent;
      switch (name) {
        case "ATXHeading1": case "ATXHeading2": case "ATXHeading3": case "ATXHeading4": case "ATXHeading5": case "ATXHeading6":
          out.push(lineDeco(`cm-md-h cm-md-h${name.slice(-1)}`).range(doc.lineAt(from).from));
          break;
        case "HeaderMark":
          if (!lineActive(from)) {
            const end = doc.sliceString(to, to + 1) === " " ? to + 1 : to;
            out.push(hide.range(from, end));
          } else out.push(mark("cm-md-mark").range(from, to));
          break;
        case "Emphasis":
          out.push(mark("cm-md-em").range(from, to));
          break;
        case "StrongEmphasis":
          out.push(mark("cm-md-strong").range(from, to));
          break;
        case "Strikethrough":
          out.push(mark("cm-md-strike").range(from, to));
          break;
        case "EmphasisMark":
        case "StrikethroughMark":
          if (parent && !touches(parent.from, parent.to)) out.push(hide.range(from, to));
          else out.push(mark("cm-md-mark").range(from, to));
          break;
        case "InlineCode": {
          out.push(mark("cm-md-code").range(from, to));
          if (!touches(from, to)) {
            for (let c = node.node.firstChild; c; c = c.nextSibling) if (c.name === "CodeMark") out.push(hide.range(c.from, c.to));
          }
          return false;
        }
        case "FencedCode": {
          const first = doc.lineAt(from), last = doc.lineAt(to);
          const active = touches(first.from, last.to);
          let info = "";
          for (let c = node.node.firstChild; c; c = c.nextSibling) if (c.name === "CodeInfo") info = doc.sliceString(c.from, c.to);
          const closed = last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text);
          for (let n = first.number; n <= last.number; n++) {
            const l = doc.line(n);
            const cls = ["cm-md-cb"];
            if (n === first.number) cls.push("cm-md-cb-first");
            if (n === last.number) cls.push("cm-md-cb-last");
            if ((n === first.number || (n === last.number && closed)) && !active) cls.push("cm-md-cb-fence");
            out.push(lineDeco(cls.join(" ")).range(l.from));
          }
          if (!active) {
            if (first.to > first.from) out.push(Decoration.replace({ widget: new TextWidget(info, "cm-md-cb-label") }).range(first.from, first.to));
            if (closed && last.to > last.from) out.push(hide.range(last.from, last.to));
          } else {
            out.push(mark("cm-md-mark").range(first.from, first.to));
            if (closed) out.push(mark("cm-md-mark").range(last.from, last.to));
          }
          return false;
        }
        case "Blockquote": {
          const a = doc.lineAt(from).number, b = doc.lineAt(to).number;
          for (let n = a; n <= b; n++) out.push(lineDeco("cm-md-quote").range(doc.line(n).from));
          break;
        }
        case "QuoteMark":
          if (!lineActive(from)) {
            const end = doc.sliceString(to, to + 1) === " " ? to + 1 : to;
            out.push(hide.range(from, end));
          } else out.push(mark("cm-md-mark").range(from, to));
          break;
        case "ListMark": {
          const list = parent?.parent;
          if (list?.name === "BulletList" && !lineActive(from)) out.push(Decoration.replace({ widget: new TextWidget("•", "cm-md-bullet") }).range(from, to));
          else out.push(mark("cm-md-listmark").range(from, to));
          break;
        }
        case "TaskMarker":
          out.push(mark("cm-md-listmark").range(from, to));
          break;
        case "Link":
          out.push(mark("cm-md-link").range(from, to));
          break;
        case "LinkMark":
        case "URL":
        case "LinkTitle":
          if (parent?.name === "Link" || parent?.name === "Image") {
            // Away from the cursor a link shows only its text: hide "[", "](", the URL and ")".
            out.push(touches(parent.from, parent.to) ? mark("cm-md-mark").range(from, to) : hide.range(from, to));
          } else if (name === "URL") out.push(mark("cm-md-link").range(from, to));
          break;
        case "HorizontalRule":
          if (!lineActive(from)) out.push(Decoration.replace({ widget: new RuleWidget() }).range(from, to));
          break;
        case "Table": {
          const a = doc.lineAt(from).number, b = doc.lineAt(to).number;
          for (let n = a; n <= b; n++) out.push(lineDeco("cm-md-table").range(doc.line(n).from));
          return false;
        }
        case "InlineMath": {
          const { tex, display } = mathSource(doc.sliceString(from, to));
          if (!touches(from, to)) out.push(Decoration.replace({ widget: new MathWidget(tex, display, false) }).range(from, to));
          else {
            out.push(mark("cm-md-math-src").range(from, to));
            // Live render under the line while the cursor is in it.
            if (focused && head >= from && head <= to) out.push(Decoration.widget({ widget: new MathWidget(tex, true, true, true), block: true, side: 1 }).range(doc.lineAt(to).to));
          }
          return false;
        }
        case "BlockMath": {
          const first = doc.lineAt(from), last = doc.lineAt(to);
          const { tex } = mathSource(doc.sliceString(from, to));
          if (!touches(first.from, last.to)) out.push(Decoration.replace({ widget: new MathWidget(tex, true, true), block: true }).range(first.from, last.to));
          else {
            for (let n = first.number; n <= last.number; n++) out.push(lineDeco("cm-md-mathline").range(doc.line(n).from));
            out.push(Decoration.widget({ widget: new MathWidget(tex, true, true, true), block: true, side: 1 }).range(last.to));
          }
          return false;
        }
      }
      return undefined;
    },
  });
  return out;
}

function build(state: EditorState): DecorationSet {
  const doc = state.doc;
  // Bound eager syntax parsing so opening huge Markdown files never stalls the UI thread synchronously;
  // CodeMirror's incremental background parser continues parsing the tail and updates `syntaxTree(state)`.
  const parseTarget = doc.length <= 24_000 ? doc.length : Math.min(doc.length, Math.max(state.selection.main.head + 8_000, 24_000));
  const tree = ensureSyntaxTree(state, parseTarget, 35) ?? syntaxTree(state);
  return Decoration.set(decorateTree(state, tree), true);
}

/** Expand a raw document span to its enclosing top-level Markdown block & any intersecting replace widgets. */
function expandToBlockSpan(doc: Text, tree: Tree, deco: DecorationSet, rawFrom: number, rawTo: number): [number, number] {
  const clampedFrom = Math.max(0, Math.min(doc.length, rawFrom));
  const clampedTo = Math.max(clampedFrom, Math.min(doc.length, rawTo));
  let a = doc.lineAt(clampedFrom).from;
  let b = doc.lineAt(clampedTo).to;

  const expandAt = (pos: number) => {
    let cur: { name: string; from: number; to: number; parent: any } | null = tree.resolveInner(pos, 1);
    while (cur && cur.parent && cur.parent.name !== "Document") cur = cur.parent;
    if (cur && cur.name !== "Document") {
      if (cur.from < a) a = cur.from;
      if (cur.to > b) b = cur.to;
    }
  };
  expandAt(clampedFrom);
  if (clampedTo !== clampedFrom) expandAt(clampedTo);

  // Also absorb any existing multi-line replace decoration (frontmatter, <details>, BlockMath, Table) touching [a, b].
  deco.between(a, b, (df, dt) => {
    if (df < a) a = df;
    if (dt > b) b = dt;
  });

  a = doc.lineAt(Math.max(0, Math.min(doc.length, a))).from;
  b = doc.lineAt(Math.max(0, Math.min(doc.length, b))).to;
  return [a, b];
}

function mergeIntervals(spans: [number, number][]): [number, number][] {
  if (spans.length <= 1) return spans;
  spans.sort((x, y) => x[0] - y[0]);
  const out: [number, number][] = [spans[0]];
  for (let i = 1; i < spans.length; i++) {
    const prev = out[out.length - 1];
    const cur = spans[i];
    if (cur[0] <= prev[1] + 1) {
      if (cur[1] > prev[1]) prev[1] = cur[1];
    } else {
      out.push(cur);
    }
  }
  return out;
}

const STRUCTURAL_DELIM = /```|~~~|\$\$|\\\[|\\\]|<details|<\/details/i;
const STRUCTURAL_ANCESTOR = new Set(["FencedCode", "BlockMath", "Table", "HTMLBlock"]);

function hasStructuralAncestor(tree: ReturnType<typeof syntaxTree>, pos: number): boolean {
  let node: { name: string; parent: unknown } | null = tree.resolveInner(pos, 1);
  while (node && node.name !== "Document") {
    if (STRUCTURAL_ANCESTOR.has(node.name)) return true;
    node = node.parent as typeof node;
  }
  return false;
}

function frontmatterSpanEnd(doc: Text): number {
  if (doc.lines < 2 || doc.line(1).text.trim() !== "---") return 0;
  const maxLine = Math.min(doc.lines, 120);
  for (let n = 2; n <= maxLine; n++) {
    const t = doc.line(n).text.trim();
    if (t === "---" || t === "...") return doc.line(n).to;
  }
  return 0;
}

function isStructuralChange(tr: { changes: any; startState: EditorState; state: EditorState }): boolean {
  const oldDoc = tr.startState.doc;
  const newDoc = tr.state.doc;
  const oldTree = syntaxTree(tr.startState);
  const oldFmEnd = frontmatterSpanEnd(oldDoc);
  const newFmEnd = frontmatterSpanEnd(newDoc);
  let structural = false;
  tr.changes.iterChanges((fromA: number, toA: number, fromB: number, toB: number) => {
    if (structural) return;
    if ((oldFmEnd > 0 && fromA <= oldFmEnd) || (newFmEnd > 0 && fromB <= newFmEnd) || fromA < 400 || fromB < 400) {
      const oldLineA = oldDoc.lineAt(Math.max(0, Math.min(fromA, oldDoc.length)));
      const oldLineB = oldDoc.lineAt(Math.max(0, Math.min(toA, oldDoc.length)));
      const newLineA = newDoc.lineAt(Math.max(0, Math.min(fromB, newDoc.length)));
      const newLineB = newDoc.lineAt(Math.max(0, Math.min(toB, newDoc.length)));
      if (
        (oldFmEnd > 0 && fromA <= oldFmEnd) ||
        (newFmEnd > 0 && fromB <= newFmEnd) ||
        oldDoc.sliceString(oldLineA.from, oldLineB.to).includes("---") ||
        newDoc.sliceString(newLineA.from, newLineB.to).includes("---")
      ) {
        structural = true;
        return;
      }
    }
    // Inspect full touched old & new lines (catches single-char edits to ``` / ~~~ / $$ / \[ / \] / <details>).
    const oldStartLine = oldDoc.lineAt(Math.max(0, Math.min(fromA, oldDoc.length)));
    const oldEndLine = oldDoc.lineAt(Math.max(0, Math.min(toA, oldDoc.length)));
    const newStartLine = newDoc.lineAt(Math.max(0, Math.min(fromB, newDoc.length)));
    const newEndLine = newDoc.lineAt(Math.max(0, Math.min(toB, newDoc.length)));
    if (
      STRUCTURAL_DELIM.test(oldDoc.sliceString(oldStartLine.from, oldEndLine.to)) ||
      STRUCTURAL_DELIM.test(newDoc.sliceString(newStartLine.from, newEndLine.to)) ||
      hasStructuralAncestor(oldTree, Math.max(0, Math.min(fromA, oldDoc.length)))
    ) {
      structural = true;
    }
  });
  return structural;
}

const DETAILS_TAG_RE = /<\/?details\b/i;
const docSpecialMetaCache = new WeakMap<Text, { fmEnd: number; hasDetails: boolean }>();

function getDocSpecialMeta(doc: Text): { fmEnd: number; hasDetails: boolean } {
  let cached = docSpecialMetaCache.get(doc);
  if (!cached) {
    const fmEnd = frontmatterSpanEnd(doc);
    let hasDetails = false;
    for (let n = 1; n <= doc.lines; n++) {
      if (DETAILS_TAG_RE.test(doc.line(n).text)) {
        hasDetails = true;
        break;
      }
    }
    cached = { fmEnd, hasDetails };
    docSpecialMetaCache.set(doc, cached);
  }
  return cached;
}

function touchesSpecialContainer(doc: Text, dirty: [number, number][]): boolean {
  const { fmEnd, hasDetails } = getDocSpecialMeta(doc);
  if (hasDetails) return true;
  if (fmEnd > 0 && dirty.some(([a, b]) => a <= fmEnd && b >= 0)) return true;
  return false;
}

const livePreview = StateField.define<DecorationSet>({
  create: (s) => build(s),
  update(deco, tr) {
    const focusChanged = tr.effects.some((e) => e.is(setFocus));
    const treeChanged = syntaxTree(tr.startState) !== syntaxTree(tr.state);
    if (!tr.docChanged && !tr.selection && !focusChanged && !treeChanged) return deco;

    // If the parser finished a background parse chunk (without doc change), rebuild cleanly once.
    if (!tr.docChanged && treeChanged) return build(tr.state);

    // Map existing decorations across edits first.
    const mapped = tr.docChanged ? deco.map(tr.changes) : deco;
    const state = tr.state;
    const doc = state.doc;

    // For document changes that touch multi-line structural delimiters (fences, $$, <details>, frontmatter), do a full pass.
    if (tr.docChanged && (doc.lines <= 120 || isStructuralChange(tr))) {
      return build(state);
    }

    const rawDirty: [number, number][] = [];
    const oldTree = syntaxTree(tr.startState);
    if (tr.docChanged) {
      tr.changes.iterChangedRanges((fromA, toA, fromB, toB) => {
        const lA = doc.lineAt(Math.max(0, fromB));
        const lB = doc.lineAt(Math.min(doc.length, toB));
        const prevFrom = lA.number > 1 ? doc.line(lA.number - 1).from : lA.from;
        const nextTo = lB.number < doc.lines ? doc.line(lB.number + 1).to : lB.to;
        rawDirty.push([prevFrom, nextTo]);
        // Also expand against the old syntax tree (mapped forward) in case a block collapsed or shrank.
        const [oldA, oldB] = expandToBlockSpan(tr.startState.doc, oldTree, deco, fromA, toA);
        rawDirty.push([tr.changes.mapPos(oldA, -1), tr.changes.mapPos(oldB, 1)]);
      });
    }
    // Always include previous selection (mapped into new doc) and current selection.
    for (const r of tr.startState.selection.ranges) {
      const f = tr.docChanged ? tr.changes.mapPos(r.from, -1) : r.from;
      const t = tr.docChanged ? tr.changes.mapPos(r.to, 1) : r.to;
      rawDirty.push([f, t]);
    }
    for (const r of state.selection.ranges) {
      rawDirty.push([r.from, r.to]);
    }
    if (!rawDirty.length) return mapped;

    const maxDirtyTo = rawDirty.reduce((m, [, b]) => Math.max(m, b), 0);
    const curTree = syntaxTree(state);
    const tree = curTree.length >= maxDirtyTo ? curTree : (ensureSyntaxTree(state, Math.min(doc.length, maxDirtyTo + 2000), 20) ?? curTree);

    const expanded = rawDirty.map(([a, b]) => expandToBlockSpan(doc, tree, mapped, a, b));
    const dirty = mergeIntervals(expanded);

    // Frontmatter and <details> emit spanning block-replace decorations when the cursor exits;
    // rebuild cleanly whenever dirty intervals touch them so inner decorations never overlap.
    if (touchesSpecialContainer(doc, dirty)) {
      return build(state);
    }

    const rebuildsStart = dirty.some(([a]) => a === 0);

    const add: Range<Decoration>[] = [];
    for (const [a, b] of dirty) {
      const part = decorateTree(state, tree, { from: a, to: b });
      for (let i = 0; i < part.length; i++) {
        const d = part[i];
        // Avoid duplicating the doc-start title widget when not rebuilding from 0.
        if (d.from === 0 && d.to === 0 && d.value.spec.side === -1 && !rebuildsStart) continue;
        add.push(d);
      }
    }

    return mapped.update({
      filter: (from, to, value) => {
        if (from === 0 && to === 0 && value.spec.side === -1 && !rebuildsStart) return true;
        for (let i = 0; i < dirty.length; i++) {
          const [a, b] = dirty[i];
          if (from <= b && to >= a) return false;
        }
        return true;
      },
      add,
      sort: true,
    });
  },
  provide: (f) => EditorView.decorations.from(f),
});

const previewTheme = EditorView.theme({
  "&": { fontSize: "0.95rem" },
  ".cm-content": { fontFamily: "var(--font-sans)", lineHeight: "1.65" },
  ".cm-line": { padding: "0 0.8rem" },
  ".cm-md-h": { fontWeight: "650", letterSpacing: "-0.01em" },
  ".cm-md-h1": { fontSize: "1.45em", lineHeight: "1.4" },
  ".cm-md-h2": { fontSize: "1.25em", lineHeight: "1.45" },
  ".cm-md-h3": { fontSize: "1.1em" },
  ".cm-md-mark": { color: "var(--muted-foreground)", fontWeight: "400", fontStyle: "normal" },
  ".cm-md-em": { fontStyle: "italic" },
  ".cm-md-strong": { fontWeight: "650" },
  ".cm-md-strike": { textDecoration: "line-through", color: "var(--muted-foreground)" },
  ".cm-md-code": { fontFamily: "var(--font-mono)", fontSize: "0.86em", backgroundColor: "color-mix(in oklab, var(--foreground) 8%, transparent)", borderRadius: "4px", padding: "0.1em 0.3em" },
  ".cm-md-cb": { fontFamily: "var(--font-mono)", fontSize: "0.86em", lineHeight: "1.6", backgroundColor: "color-mix(in oklab, var(--foreground) 5%, transparent)", paddingLeft: "1.1rem !important" },
  ".cm-md-cb-first": { borderTopLeftRadius: "6px", borderTopRightRadius: "6px", paddingTop: "0.15rem" },
  ".cm-md-cb-last": { borderBottomLeftRadius: "6px", borderBottomRightRadius: "6px", paddingBottom: "0.15rem" },
  ".cm-md-cb-fence": { fontSize: "0.7em", lineHeight: "1.5" },
  ".cm-md-cb-label": { fontFamily: "var(--font-sans)", color: "var(--muted-foreground)", letterSpacing: "0.02em" },
  ".cm-md-quote": { borderLeft: "2px solid var(--border)", paddingLeft: "1.1rem !important", color: "var(--muted-foreground)" },
  ".cm-md-bullet": { color: "var(--muted-foreground)", display: "inline-block", width: "0.8em" },
  ".cm-md-listmark": { color: "var(--muted-foreground)" },
  ".cm-md-link": { color: "var(--highlight)", textDecoration: "underline", textUnderlineOffset: "2px", textDecorationColor: "color-mix(in oklab, var(--highlight) 45%, transparent)" },
  ".cm-md-hr": { display: "inline-block", width: "100%", verticalAlign: "middle", borderTop: "1px solid var(--border)" },
  ".cm-md-table": { fontFamily: "var(--font-mono)", fontSize: "0.86em" },
  ".cm-md-math": { padding: "0 0.05em", cursor: "text" },
  ".cm-md-math-block": { textAlign: "center", padding: "0.3rem 0", overflowX: "auto", overflowY: "hidden", cursor: "text" },
  ".cm-md-math-block .katex-display": { margin: "0" },
  ".cm-md-math-preview-box": { padding: "0.15rem 0.8rem 0.35rem" },
  ".cm-md-math-preview": { margin: "0", borderRadius: "6px", backgroundColor: "color-mix(in oklab, var(--highlight) 7%, transparent)" },
  ".cm-md-math-src, .cm-md-mathline": { fontFamily: "var(--font-mono)", fontSize: "0.86em", color: "color-mix(in oklab, var(--highlight) 80%, var(--foreground))" },
  ".cm-md-empty": { color: "var(--muted-foreground)" },
});

function starRun(doc: Text, pos: number, step: -1 | 1): number {
  let n = 0;
  let i = pos;
  while (step < 0 ? i > 0 : i < doc.length) {
    const c = step < 0 ? doc.sliceString(i - 1, i) : doc.sliceString(i, i + 1);
    if (c !== "*") break;
    n++;
    i += step;
  }
  return n;
}

/** Mod-B / Mod-I wrap the selection, or toggle the markers off when already present. */
function wrap(marker: string) {
  const len = marker.length;
  const singleStar = marker === "*";
  return (view: EditorView) => {
    if (view.state.readOnly) return false;
    view.dispatch(
      view.state.changeByRange((r) => {
        const doc = view.state.doc;
        const inside = doc.sliceString(r.from, r.to);
        const insideWrapped =
          inside.length >= len * 2 &&
          inside.startsWith(marker) &&
          inside.endsWith(marker) &&
          (!singleStar || ((inside.match(/^\*+/)?.[0].length ?? 0) % 2 === 1 && (inside.match(/\*+$/)?.[0].length ?? 0) % 2 === 1));
        if (insideWrapped) {
          return {
            changes: [{ from: r.from, to: r.from + len }, { from: r.to - len, to: r.to }],
            range: EditorSelection.range(r.from, r.to - len * 2),
          };
        }
        const outsideWrapped =
          r.from >= len &&
          doc.sliceString(r.from - len, r.from) === marker &&
          doc.sliceString(r.to, r.to + len) === marker &&
          (!singleStar || (starRun(doc, r.from, -1) % 2 === 1 && starRun(doc, r.to, 1) % 2 === 1));
        if (outsideWrapped) {
          return {
            changes: [{ from: r.from - len, to: r.from }, { from: r.to, to: r.to + len }],
            range: EditorSelection.range(r.from - len, r.to - len),
          };
        }
        return {
          changes: [{ from: r.from, insert: marker }, { from: r.to, insert: marker }],
          range: EditorSelection.range(r.from + len, r.to + len),
        };
      }),
      { scrollIntoView: true, userEvent: "input" },
    );
    return true;
  };
}

export function createMarkdownEditor(parent: HTMLElement, opts: MarkdownEditorOptions): EditorHandle {
  katexImpl = opts.katex;
  const minLines = opts.minLines ?? 3;
  const ro = new Compartment();
  const ph = new Compartment();
  const aria = new Compartment();
  const view = new EditorView({
    parent,
    state: EditorState.create({
      doc: opts.value ?? "",
      extensions: [
        opts.onModEnter ? Prec.highest(keymap.of([{ key: "Mod-Enter", run: (v) => opts.onModEnter!(v) }])) : leaveModEnter,
        history(),
        drawSelection(),
        EditorView.lineWrapping,
        markdown({ base: markdownLanguage, codeLanguages: languages, extensions: [mathSyntax, ...(opts.syntax ?? [])], addKeymap: true }),
        markdownLanguage.data.of({ closeBrackets: { brackets: ["(", "[", "{"] } }),
        closeBrackets(),
        keymap.of([{ key: "Mod-b", preventDefault: true, run: wrap("**") }, { key: "Mod-i", preventDefault: true, run: wrap("*") }]),
        keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
        syntaxHighlighting(classHighlighter),
        focusField,
        livePreview,
        EditorView.focusChangeEffect.of((_s, focusing) => setFocus.of(focusing)),
        editorTheme,
        // Earlier extensions win, so the prose look has to outrank the shared code theme.
        Prec.high(previewTheme),
        EditorView.theme({ ".cm-content": { minHeight: `calc(${minLines} * 1.65em + 1.2rem)` } }),
        ph.of(opts.placeholder ? placeholderExt(opts.placeholder) : []),
        ro.of([EditorState.readOnly.of(!!opts.readOnly), EditorView.editable.of(!opts.readOnly)]),
        EditorView.updateListener.of((u) => {
          if (u.docChanged) opts.onChange?.(u.state.doc.toString());
        }),
        aria.of(EditorView.contentAttributes.of({ "aria-label": opts.ariaLabel ?? "Markdown", "aria-multiline": "true", ...(opts.autofocus ? { autofocus: "" } : {}) })),
        ...(opts.extensions ?? []),
      ],
    }),
  });
  return {
    view,
    value: () => view.state.doc.toString(),
    set(value) {
      view.dispatch({ changes: { from: 0, to: view.state.doc.length, insert: value } });
    },
    focus: () => view.focus(),
    setReadOnly(readOnly) {
      view.dispatch({ effects: ro.reconfigure([EditorState.readOnly.of(readOnly), EditorView.editable.of(!readOnly)]) });
    },
    setPlaceholder(value) {
      view.dispatch({ effects: ph.reconfigure(value ? placeholderExt(value) : []) });
    },
    setAriaLabel(value) {
      view.dispatch({ effects: aria.reconfigure(EditorView.contentAttributes.of({ "aria-label": value, "aria-multiline": "true", ...(opts.autofocus ? { autofocus: "" } : {}) })) });
    },
    destroy: () => view.destroy(),
  };
}
