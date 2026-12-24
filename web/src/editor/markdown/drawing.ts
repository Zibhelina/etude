import { syntaxTree } from "@codemirror/language";
import { Decoration } from "@codemirror/view";
import type { SyntaxNodeRef } from "@lezer/common";
import type { MdBuild } from "../markdown-editor";
import { isPseudocode, tokenizePseudocodeLine } from "../pseudocode";
import { parseMarkdownAltSize } from "../image-resize-math";
import { IMAGE } from "./syntax";
import { ImageWidget, occurrenceBefore } from "./image-widget";
import {
  CheckWidget,
  ChipWidget,
  DetailsWidget,
  HtmlWidget,
  PropsWidget,
  PseudocodeLiveLineWidget,
  PseudocodeWidget,
  TitleWidget,
} from "./widgets";
import { findDetailsBlocks, propRows, propsEnd, tableSource } from "./blocks";
import { GUTTER, INDENT_EM } from "./theme";
import type { RichMarkdownOptions } from "./options";

const hide = Decoration.replace({});

const CALLOUT = /^(\s*>\s*)\[!([A-Za-z-]+)\]([+-]?)[ \t]*/;

/**
 * How wide a list marker and the space after it are drawn, in em: a bullet, "12." by its digits, a to-do's box.
 * The same places a page puts them (its lists step in 1.5em and the text sits 0.15em further).
 */
const markWidth = (ordered: boolean, chars: number, task: boolean) => (task || !ordered ? 1.65 : Math.max(1.65, 0.62 * chars + 0.45));

/** Lines that are code, where an empty line is part of the code. */
const CODE_NODES = new Set(["FencedCode", "CodeBlock", "CodeText", "HTMLBlock", "CommentBlock", "ProcessingInstructionBlock"]);

export function richMarkdownDrawing(opts: RichMarkdownOptions) {
  const docMetaCache = new WeakMap<object, { end: number; details: [number, number][] }>();
  const htmlCache = new Map<string, string>();
  const cachedHtml = (kind: "t" | "d", raw: string, render: (src: string) => string): string => {
    const key = `${kind}\0${raw}`;
    const hit = htmlCache.get(key);
    if (hit !== undefined) return hit;
    const html = render(raw);
    htmlCache.set(key, html);
    if (htmlCache.size > 128) {
      const oldest = htmlCache.keys().next().value;
      if (oldest !== undefined) htmlCache.delete(oldest);
    }
    return html;
  };
  let skippedRanges: [number, number][] = [];
  const image = (target: string) => (/^(https?:|data:image\/|\/(?!\/))/i.test(target) ? target : opts.imageUrl?.(target) ?? null);
  const renderDetails = opts.renderDetails ?? opts.renderTable;
  const getDocMeta = (cx: MdBuild) => {
    let meta = docMetaCache.get(cx.doc);
    if (!meta) {
      const end = propsEnd(cx, opts.strictFrontmatter);
      const details = renderDetails ? findDetailsBlocks(cx.doc, end) : [];
      meta = { end, details };
      docMetaCache.set(cx.doc, meta);
    }
    return meta;
  };
  return (node: SyntaxNodeRef, cx: MdBuild): boolean | void => {
    const { from, to, name } = node;
    const doc = cx.doc;
    if (name === "Document") {
      const { end, details } = getDocMeta(cx);
      const range = cx.range;
      skippedRanges = [];
      if (opts.title && (!range || range.from === 0)) {
        cx.push(Decoration.widget({ widget: new TitleWidget(opts.title(), cx.state.readOnly, opts.onTitle), block: true, side: -1 }).range(0));
      }
      if (renderDetails && details.length) {
        for (const [df, dt] of details) {
          if (!cx.touches(df, dt)) {
            skippedRanges.push([df, dt]);
            if (!range || (df <= range.to && dt >= range.from)) {
              const src = tableSource(doc.sliceString(df, dt), image);
              cx.push(Decoration.replace({ widget: new DetailsWidget(cachedHtml("d", src, renderDetails)), block: true }).range(df, dt));
            }
          }
        }
      }
      // An empty line between two blocks is the space between them, as tall as a page leaves there. In code it's code.
      // Never shrink the first/last line, an empty document's placeholder line, or the line holding the cursor.
      const tree = syntaxTree(cx.state);
      const firstLine = range ? doc.lineAt(Math.max(0, range.from)).number : 1;
      const lastLine = range ? doc.lineAt(Math.min(doc.length, range.to)).number : doc.lines;
      for (let n = firstLine; n <= lastLine; n++) {
        const line = doc.line(n);
        if (line.length || line.from < end || n === 1 || n === doc.lines || cx.lineActive(line.from)) continue;
        if (skippedRanges.some(([a, b]) => line.from >= a && line.to <= b)) continue;
        let inCode = false;
        for (let at: { name: string; parent: unknown } | null = tree.resolveInner(line.from, 1); at; at = at.parent as typeof at) if (CODE_NODES.has(at.name)) inCode = true;
        if (!inCode) cx.push(Decoration.line({ class: "cm-md-blank" }).range(line.from));
      }
      if (!end || (range && range.from > end)) return;
      const last = doc.lineAt(end);
      if (!cx.touches(0, end)) {
        const lines: string[] = [];
        for (let n = 2; n < last.number; n++) lines.push(doc.line(n).text);
        cx.push(Decoration.replace({ widget: new PropsWidget(propRows(lines)), block: true }).range(0, end));
      } else for (let n = 1; n <= last.number; n++) cx.push(Decoration.line({ class: `cm-md-fm${n === 1 ? " cm-md-fm-first" : n === last.number ? " cm-md-fm-last" : ""}` }).range(doc.line(n).from));
      return;
    }
    // Inside the properties block or collapsed <details> nothing is decorated separately.
    if (from < (docMetaCache.get(doc)?.end ?? 0)) return false;
    if (skippedRanges.some(([a, b]) => from >= a && to <= b)) return false;
    switch (name) {
      case "FencedCode": {
        if (!opts.katex) return;
        let info = "";
        for (let c = node.node.firstChild; c; c = c.nextSibling) if (c.name === "CodeInfo") info = doc.sliceString(c.from, c.to).trim();
        if (!isPseudocode(info)) return;
        const first = doc.lineAt(from), last = doc.lineAt(to);
        const closed = last.number > first.number && /^\s*(`{3,}|~{3,})\s*$/.test(last.text);
        const bodyLines: string[] = [];
        const bodyLast = closed ? last.number - 1 : last.number;
        for (let n = first.number + 1; n <= bodyLast; n++) bodyLines.push(doc.line(n).text);
        const code = bodyLines.join("\n");
        if (!cx.touches(first.from, last.to)) {
          cx.push(Decoration.replace({ widget: new PseudocodeWidget(code, opts.katex), block: true }).range(first.from, last.to));
          return false;
        }
        if (cx.focused) {
          const curLine = doc.lineAt(cx.state.selection.main.head);
          if (curLine.number > first.number && curLine.number <= bodyLast) {
            const toks = tokenizePseudocodeLine(curLine.text);
            if (toks.some((tk) => tk.kind === "math")) {
              cx.push(Decoration.widget({ widget: new PseudocodeLiveLineWidget(curLine.number - first.number, curLine.text, opts.katex), block: true, side: 1 }).range(last.to));
            }
          }
        }
        return;
      }
      case "InlineUnderline":
        cx.push(Decoration.mark({ class: "cm-md-u" }).range(from, to));
        return;
      case "InlineMark":
        cx.push(Decoration.mark({ class: "cm-md-hl" }).range(from, to));
        return;
      case "InlineSub":
        cx.push(Decoration.mark({ class: "cm-md-sub" }).range(from, to));
        return;
      case "InlineSup":
        cx.push(Decoration.mark({ class: "cm-md-sup" }).range(from, to));
        return;
      case "InlineKbd":
        cx.push(Decoration.mark({ class: "cm-md-kbd" }).range(from, to));
        return;
      case "InlineHtmlMark": {
        const p = node.node.parent;
        cx.push(p && !cx.touches(p.from, p.to) ? hide.range(from, to) : Decoration.mark({ class: "cm-md-mark" }).range(from, to));
        return;
      }
      case "WikiLink": {
        const innerFrom = from + 2;
        const innerTo = to - 2;
        const inner = doc.sliceString(innerFrom, innerTo);
        const bar = inner.indexOf("|");
        const target = (bar < 0 ? inner : inner.slice(0, bar)).trim();
        if (cx.touches(from, to)) {
          cx.push(Decoration.mark({ class: "cm-md-mark" }).range(from, innerFrom));
          if (innerFrom < innerTo) cx.push(Decoration.mark({ class: "cm-md-link", attributes: { "data-md-wiki": target, "data-md-raw": "" } }).range(innerFrom, innerTo));
          cx.push(Decoration.mark({ class: "cm-md-mark" }).range(innerTo, to));
          return false;
        }
        if (bar >= 0) {
          const aliasFrom = innerFrom + bar + 1;
          const aliasText = inner.slice(bar + 1);
          if (aliasFrom < innerTo && aliasText.trim().length > 0) {
            cx.push(hide.range(from, aliasFrom), Decoration.mark({ class: "cm-md-link cm-md-wiki", attributes: { "data-md-wiki": target } }).range(aliasFrom, innerTo), hide.range(innerTo, to));
            return false;
          }
          // Empty or whitespace-only alias (e.g. `[[foo|]]`): fall back to displaying `target` if non-empty, else raw link.
          const targetEnd = innerFrom + bar;
          if (bar > 0 && target.length > 0 && innerFrom < targetEnd) {
            cx.push(hide.range(from, innerFrom), Decoration.mark({ class: "cm-md-link cm-md-wiki", attributes: { "data-md-wiki": target } }).range(innerFrom, targetEnd), hide.range(targetEnd, to));
            return false;
          }
          cx.push(Decoration.mark({ class: "cm-md-mark" }).range(from, innerFrom));
          if (innerFrom < innerTo) cx.push(Decoration.mark({ class: "cm-md-link", attributes: { "data-md-wiki": target, "data-md-raw": "" } }).range(innerFrom, innerTo));
          cx.push(Decoration.mark({ class: "cm-md-mark" }).range(innerTo, to));
          return false;
        }
        if (innerFrom < innerTo) {
          cx.push(hide.range(from, innerFrom), Decoration.mark({ class: "cm-md-link cm-md-wiki", attributes: { "data-md-wiki": target } }).range(innerFrom, innerTo), hide.range(innerTo, to));
        }
        return false;
      }
      case "WikiEmbed": {
        const raw = doc.sliceString(from, to);
        const inner = doc.sliceString(from + 3, to - 2);
        const parts = inner.split("|").map((s) => s.trim());
        const target = parts[0] ?? "";
        const last = parts.length > 1 ? parts[parts.length - 1] : "";
        const { width, height } = parseMarkdownAltSize(`|${last}`);
        const src = IMAGE.test(target.split("#")[0]) ? image(target) : null;
        const line = doc.lineAt(from);
        const occ = occurrenceBefore(line.text, raw, from - line.from);
        if (cx.touches(from, to)) {
          cx.push(Decoration.mark({ class: "cm-md-mark" }).range(from, to));
          if (src) cx.push(Decoration.widget({ widget: new ImageWidget(src, target, width, height, true, raw, occ), block: true, side: 1 }).range(doc.lineAt(to).to));
          return false;
        }
        if (src) cx.push(Decoration.replace({ widget: new ImageWidget(src, target, width, height, false, raw, occ) }).range(from, to));
        else cx.push(Decoration.replace({ widget: new ChipWidget(target, "cm-md-embed", { "data-md-wiki": target }) }).range(from, to));
        return false;
      }
      case "Image": {
        let url = "";
        for (let c = node.node.firstChild; c; c = c.nextSibling) if (c.name === "URL") url = doc.sliceString(c.from, c.to);
        const raw = doc.sliceString(from, to);
        const rawAlt = /^!\[([^\]]*)\]/.exec(raw)?.[1] ?? "";
        const { alt, width: w, height: h } = parseMarkdownAltSize(rawAlt);
        const src = url ? image(url.replace(/^<|>$/g, "")) : null;
        if (!src) return;
        const line = doc.lineAt(from);
        const occ = occurrenceBefore(line.text, raw, from - line.from);
        if (cx.touches(from, to)) {
          cx.push(Decoration.widget({ widget: new ImageWidget(src, alt, w, h, true, raw, occ), block: true, side: 1 }).range(doc.lineAt(to).to));
          return;
        }
        cx.push(Decoration.replace({ widget: new ImageWidget(src, alt, w, h, false, raw, occ) }).range(from, to));
        return false;
      }
      case "Link": {
        let url = "";
        for (let c = node.node.firstChild; c; c = c.nextSibling) if (c.name === "URL") url = doc.sliceString(c.from, c.to);
        if (url) cx.push(Decoration.mark({ attributes: { "data-md-href": url.replace(/^<|>$/g, ""), ...(cx.touches(from, to) ? { "data-md-raw": "" } : {}) } }).range(from, to));
        return;
      }
      case "URL":
      case "Autolink": {
        const parent = node.node.parent?.name;
        if (name === "URL" && (parent === "Link" || parent === "Image" || parent === "Autolink")) return;
        const url = doc.sliceString(from, to).replace(/^<|>$/g, "");
        if (/^(https?:\/\/|mailto:|www\.)/i.test(url)) cx.push(Decoration.mark({ class: "cm-md-link", attributes: { "data-md-href": /^www\./i.test(url) ? `https://${url}` : url, ...(cx.touches(from, to) ? { "data-md-raw": "" } : {}) } }).range(from, to));
        return;
      }
      case "Highlight":
        cx.push(Decoration.mark({ class: "cm-md-hl" }).range(from, to));
        return;
      case "HighlightMark": {
        const p = node.node.parent;
        cx.push(p && !cx.touches(p.from, p.to) ? hide.range(from, to) : Decoration.mark({ class: "cm-md-mark" }).range(from, to));
        return;
      }
      case "NoteComment":
        cx.push(Decoration.mark({ class: "cm-md-comment" }).range(from, to));
        return false;
      case "HashTag":
        cx.push(Decoration.mark({ class: "cm-md-tag" }).range(from, to));
        return false;
      case "ListItem": {
        // A long item wraps under its own text, not under its marker: the line is pushed in by the width of its
        // indent and marker and its first row pulled back by the same. Both have fixed widths, so this is exact.
        const line = doc.lineAt(from);
        const mark = node.node.firstChild;
        if (!mark || mark.name !== "ListMark" || mark.from < line.from || mark.from > line.to) return;
        let depth = 0;
        for (let p = node.node.parent; p; p = p.parent) if (p.name === "ListItem") depth++;
        const isPartialTask = mark.nextSibling?.name !== "Task" && mark.to + 4 <= line.to && doc.sliceString(mark.to, mark.to + 4) === " [/]" && (mark.to + 4 === line.to || doc.sliceString(mark.to + 4, mark.to + 5) === " ");
        const w = depth * INDENT_EM + markWidth(node.node.parent?.name === "OrderedList", mark.to - mark.from, mark.nextSibling?.name === "Task" || isPartialTask);
        cx.push(Decoration.line({ attributes: { style: `padding-left: calc(${GUTTER} + ${w}em); text-indent: -${w}em` } }).range(line.from));
        if (mark.from > line.from) cx.push(Decoration.mark({ class: "cm-md-indent", attributes: { style: `width: ${depth * INDENT_EM}em` } }).range(line.from, mark.from));
        return;
      }
      case "ListMark": {
        const end = doc.sliceString(to, to + 1) === " " ? to + 1 : to;
        const ordered = node.node.parent?.parent?.name === "OrderedList";
        const lineEnd = doc.lineAt(from).to;
        const isPartialTask = !ordered && node.node.nextSibling?.name !== "Task" && to + 4 <= lineEnd && doc.sliceString(to, to + 4) === " [/]" && (to + 4 === lineEnd || doc.sliceString(to + 4, to + 5) === " ");
        // A to-do's dash steps aside for its box.
        if (node.node.nextSibling?.name === "Task") cx.push(cx.lineActive(from) ? Decoration.mark({ class: "cm-md-listmark" }).range(from, to) : hide.range(from, end));
        else if (isPartialTask) {
          if (cx.lineActive(from)) cx.push(Decoration.mark({ class: "cm-md-listmark" }).range(from, to));
          else {
            cx.push(hide.range(from, end));
            const mFrom = to + 1;
            const mTo = to + 4 < lineEnd ? to + 5 : to + 4;
            cx.push(Decoration.replace({ widget: new CheckWidget("partial", mFrom) }).range(mFrom, mTo));
          }
        } else if (!ordered && !cx.lineActive(from)) {
          // A disc, and a ring for the lists inside it, as on a page.
          let depth = 0;
          for (let p = node.node.parent?.parent; p; p = p.parent) if (p.name === "ListItem") depth++;
          cx.push(Decoration.replace({ widget: new ChipWidget(depth ? "◦" : "•", "cm-md-lm cm-md-bullet") }).range(from, end));
        } else cx.push(Decoration.mark({ class: "cm-md-lm cm-md-listmark cm-md-num", attributes: { style: `width: ${markWidth(ordered, to - from, false)}em` } }).range(from, end));
        return true;
      }
      case "Task": {
        const marker = node.node.firstChild;
        if (marker?.name === "TaskMarker" && to > marker.to && /x/i.test(doc.sliceString(marker.from, marker.to))) cx.push(Decoration.mark({ class: "cm-md-done" }).range(marker.to, to));
        return;
      }
      case "TaskMarker": {
        if (cx.lineActive(from)) return;
        // The box takes the space after it too, so the text starts where a bullet's does and wraps under itself.
        cx.push(Decoration.replace({ widget: new CheckWidget(/x/i.test(doc.sliceString(from, to)) ? "done" : "todo", from) }).range(from, doc.sliceString(to, to + 1) === " " ? to + 1 : to));
        return true;
      }
      case "Blockquote": {
        const first = doc.lineAt(from);
        const m = CALLOUT.exec(first.text);
        if (!m) return;
        const kind = m[2].toLowerCase();
        const last = doc.lineAt(to).number;
        for (let n = first.number; n <= last; n++) cx.push(Decoration.line({ class: `cm-md-callout cm-md-callout-${kind}${n === first.number ? " cm-md-callout-head" : ""}${n === last ? " cm-md-callout-last" : ""}` }).range(doc.line(n).from));
        if (!cx.lineActive(from)) {
          const at = first.from + m[1].length;
          const titled = first.text.slice(m[0].length).trim().length > 0;
          cx.push(Decoration.replace({ widget: new ChipWidget(titled ? "" : kind[0].toUpperCase() + kind.slice(1), "cm-md-callout-label") }).range(at, first.from + m[0].length));
        }
        return;
      }
      case "Table": {
        const first = doc.lineAt(from), last = doc.lineAt(to);
        if (!opts.renderTable || cx.touches(first.from, last.to)) return;
        const src = tableSource(doc.sliceString(first.from, last.to), image);
        cx.push(Decoration.replace({ widget: new HtmlWidget(cachedHtml("t", src, opts.renderTable), "cm-md-table-view prose-etude"), block: true }).range(first.from, last.to));
        return false;
      }
    }
  };
}
