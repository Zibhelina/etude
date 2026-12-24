// A Markdown file open in the Notebook: the live preview of markdown-editor.ts at page size, with the things a
// folder of notes uses on top of plain Markdown: [[links]] and ![[embeds]], pictures shown in place, ==marks==,
// %%comments%%, #tags, to-dos you can tick, callouts, tables drawn as tables, and the properties block at the top.
// The file's text is never rewritten on its own: what's saved is what was typed.
import { Compartment, EditorSelection, Prec, type Extension } from "@codemirror/state";
import { indentLess, indentMore } from "@codemirror/commands";
import { syntaxTree } from "@codemirror/language";
import { Decoration, EditorView, WidgetType, keymap } from "@codemirror/view";
import { search, searchKeymap } from "@codemirror/search";
import type { InlineContext, MarkdownConfig } from "@lezer/markdown";
import type { SyntaxNodeRef } from "@lezer/common";
import { createMarkdownEditor, mdNodes, type Katex, type MdBuild } from "./markdown-editor";
import { loadVim, replaceKeymap, saveOf, type FileEditorHandle } from "./file-editor";
import { isPseudocode, renderPseudocodeHtml, renderPseudocodeLineHtml, tokenizePseudocodeLine, type PseudoMathRender } from "./pseudocode";
import { safeDecodeURIComponent } from "@/lib/http";
import { cssZoom } from "@/lib/pane-zoom";
import { t } from "@/lib/i18n";
import {
  computeImageResize,
  IMAGE_MAX_HEIGHT,
  IMAGE_MIN_HEIGHT,
  IMAGE_WIDTH_PRESETS,
  parseMarkdownAltSize,
  presetWidthPx,
  setMarkdownImageSize,
  type ImageResizeEdge,
  type ImageResizeResult,
} from "./image-resize-math";

export interface RichMarkdownOptions {
  katex?: Katex;
  /** A link was clicked: a [[wiki]] target, a path in the folder, or a web address. */
  onLink?(link: { kind: "wiki" | "href"; target: string }, newTab: boolean): void;
  /** Require Ctrl/⌘+click (or middle-click) to follow links; plain click places the cursor for editing. */
  modClickLinks?: boolean;
  /** Where a picture named in the file loads from (null: it can't be shown here). */
  imageUrl?(target: string): string | null;
  /** A table's Markdown as safe HTML. */
  renderTable?(markdown: string): string;
  /** A `<details>` block's Markdown/HTML as safe HTML (defaults to `renderTable`). */
  renderDetails?(markdown: string): string;
  /** The file's name as a title above the text, the way a page has one (left out: no title is drawn). Asked each time it's drawn. */
  title?: () => string;
  /** The title was changed. */
  onTitle?(title: string): void;
  /** Only treat leading `--- ... ---` as YAML frontmatter when it holds valid `key: value` lines (avoids false positives on horizontal rules). */
  strictFrontmatter?: boolean;
}

export interface MarkdownFileOptions extends RichMarkdownOptions {
  value: string;
  katex: Katex;
  vim?: boolean;
  readOnly?: boolean;
  onChange?(value: string): void;
  /** Ctrl/⌘+S, and :w in Vim. */
  onSave?(): void;
  onVimMode?(mode: string | null): void;
}

// ---------------------------------------------------------------- grammar

const BANG = 33, HASH = 35, PERCENT = 37, LT = 60, EQUALS = 61, OPEN = 91, CLOSE = 93, NEWLINE = 10;
const HighlightDelim = { resolve: "Highlight", mark: "HighlightMark" };
const INLINE_HTML_DELIMS: Record<string, { resolve: string; mark: string }> = {
  u: { resolve: "InlineUnderline", mark: "InlineHtmlMark" },
  mark: { resolve: "InlineMark", mark: "InlineHtmlMark" },
  sub: { resolve: "InlineSub", mark: "InlineHtmlMark" },
  sup: { resolve: "InlineSup", mark: "InlineHtmlMark" },
  kbd: { resolve: "InlineKbd", mark: "InlineHtmlMark" },
};
const INLINE_HTML_RE = /^<(\/?)(u|mark|sub|sup|kbd)>/i;

/** `[[…]]` from `pos`, where the opening brackets are: the end of the closing ones, or -1. */
function wikiEnd(cx: InlineContext, pos: number): number {
  for (let i = pos + 2; i < cx.end - 1; i++) {
    const c = cx.char(i);
    if (c === NEWLINE || c === OPEN) return -1;
    if (c === CLOSE) return cx.char(i + 1) === CLOSE && i > pos + 2 ? i + 2 : -1;
  }
  return -1;
}
const tagChar = (c: number) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 45 || c === 47 || c > 127;

export const noteSyntax: MarkdownConfig = {
  defineNodes: [
    { name: "WikiLink" },
    { name: "WikiEmbed" },
    { name: "WikiMark" },
    { name: "Highlight" },
    { name: "HighlightMark" },
    { name: "NoteComment" },
    { name: "HashTag" },
    { name: "InlineUnderline" },
    { name: "InlineMark" },
    { name: "InlineSub" },
    { name: "InlineSup" },
    { name: "InlineKbd" },
    { name: "InlineHtmlMark" },
  ],
  parseInline: [
    {
      name: "InlineHtmlTag",
      before: "HTMLTag",
      parse(cx, next, pos) {
        if (next !== LT) return -1;
        const m = INLINE_HTML_RE.exec(cx.slice(pos, Math.min(cx.end, pos + 10)));
        if (!m) return -1;
        const delim = INLINE_HTML_DELIMS[m[2].toLowerCase()];
        if (!delim) return -1;
        const closing = m[1] === "/";
        return cx.addDelimiter(delim, pos, pos + m[0].length, !closing, closing);
      },
    },
    {
      name: "WikiEmbed",
      before: "Image",
      parse(cx, next, pos) {
        if (next !== BANG || cx.char(pos + 1) !== OPEN || cx.char(pos + 2) !== OPEN) return -1;
        const end = wikiEnd(cx, pos + 1);
        return end < 0 ? -1 : cx.addElement(cx.elt("WikiEmbed", pos, end, [cx.elt("WikiMark", pos, pos + 3), cx.elt("WikiMark", end - 2, end)]));
      },
    },
    {
      name: "WikiLink",
      before: "Link",
      parse(cx, next, pos) {
        if (next !== OPEN || cx.char(pos + 1) !== OPEN) return -1;
        const end = wikiEnd(cx, pos);
        return end < 0 ? -1 : cx.addElement(cx.elt("WikiLink", pos, end, [cx.elt("WikiMark", pos, pos + 2), cx.elt("WikiMark", end - 2, end)]));
      },
    },
    {
      // ==marked text==, with other formatting allowed inside, the way ~~strikethrough~~ works.
      name: "Highlight",
      after: "Emphasis",
      parse(cx, next, pos) {
        if (next !== EQUALS || cx.char(pos + 1) !== EQUALS || cx.char(pos + 2) === EQUALS) return -1;
        const before = cx.slice(pos - 1, pos), after = cx.slice(pos + 2, pos + 3);
        return cx.addDelimiter(HighlightDelim, pos, pos + 2, !/\s|^$/.test(after), !/\s|^$/.test(before));
      },
    },
    {
      name: "NoteComment",
      parse(cx, next, pos) {
        if (next !== PERCENT || cx.char(pos + 1) !== PERCENT) return -1;
        for (let i = pos + 2; i < cx.end - 1; i++) if (cx.char(i) === PERCENT && cx.char(i + 1) === PERCENT) return cx.addElement(cx.elt("NoteComment", pos, i + 2));
        return -1;
      },
    },
    {
      // #tag and #nested/tag: after a space or at the start, with a letter somewhere in it (#123 is a number).
      name: "HashTag",
      parse(cx, next, pos) {
        if (next !== HASH) return -1;
        const prev = pos > cx.offset ? cx.char(pos - 1) : -1;
        if (prev !== -1 && prev !== 32 && prev !== 9 && prev !== NEWLINE && prev !== 40) return -1;
        let i = pos + 1;
        let letter = false;
        for (; i < cx.end && tagChar(cx.char(i)); i++) if (!(cx.char(i) >= 48 && cx.char(i) <= 57)) letter = true;
        return i > pos + 1 && letter ? cx.addElement(cx.elt("HashTag", pos, i)) : -1;
      },
    },
  ],
};

// ---------------------------------------------------------------- widgets

/** Count how many times `needle` occurs in `haystack` strictly before `offset`. */
function occurrenceBefore(haystack: string, needle: string, offset: number): number {
  if (!needle) return 0;
  let count = 0;
  let idx = 0;
  while (idx < offset) {
    const hit = haystack.indexOf(needle, idx);
    if (hit < 0 || hit >= offset) break;
    count++;
    idx = hit + needle.length;
  }
  return count;
}

/** Locate the `occ`-th occurrence of `needle` in `haystack`, falling back to the first match. */
function nthIndexOf(haystack: string, needle: string, occ: number): number {
  if (!needle) return -1;
  let idx = 0;
  for (let i = 0; i <= occ; i++) {
    const hit = haystack.indexOf(needle, idx);
    if (hit < 0) return i === 0 ? -1 : haystack.indexOf(needle);
    if (i === occ) return hit;
    idx = hit + needle.length;
  }
  return -1;
}

class ImageWidget extends WidgetType {
  private dragCleanup: (() => void) | null = null;
  constructor(
    readonly src: string,
    readonly alt: string,
    readonly width: number | null,
    readonly height: number | null,
    readonly block: boolean,
    readonly raw: string,
    readonly occ: number,
  ) {
    super();
  }
  eq(o: ImageWidget) {
    return (
      o.src === this.src &&
      o.alt === this.alt &&
      o.width === this.width &&
      o.height === this.height &&
      o.block === this.block &&
      o.raw === this.raw &&
      o.occ === this.occ
    );
  }
  toDOM(view: EditorView) {
    const wrap = document.createElement(this.block ? "div" : "span");
    wrap.className = this.block ? "cm-md-img cm-md-img-block" : "cm-md-img";
    const frame = document.createElement("span");
    frame.className = this.block ? "cm-md-img-frame is-active" : "cm-md-img-frame";
    const img = document.createElement("img");
    img.alt = this.alt;
    img.draggable = false;

    const applyBox = (w: number | null, h: number | null, livePx = false) => {
      const cropped = h != null;
      frame.classList.toggle("is-cropped", cropped);
      if (cropped) {
        if (livePx && w != null) {
          frame.style.width = `${w}px`;
          frame.style.height = `${h}px`;
          frame.style.aspectRatio = "";
        } else if (w != null) {
          frame.style.width = `${w}px`;
          frame.style.height = "";
          frame.style.aspectRatio = `${w} / ${h}`;
        } else {
          frame.style.width = "100%";
          frame.style.height = `${h}px`;
          frame.style.aspectRatio = "";
        }
        img.style.width = "";
      } else {
        frame.style.width = w != null ? `${w}px` : "";
        frame.style.height = "";
        frame.style.aspectRatio = "";
        img.style.width = w != null ? "100%" : "";
      }
    };
    applyBox(this.width, this.height);

    // The picture arrives after the line was measured: the editor measures again, or clicks and arrow keys below
    // it would land a few lines off.
    img.onload = () => {
      syncActivePreset();
      view.requestMeasure();
    };
    // A picture that isn't there shows its name, the way the file names it.
    img.onerror = () => {
      wrap.classList.add("is-missing");
      wrap.textContent = this.alt || t("notes.editor.markdown.pictureNotFound");
      view.requestMeasure();
    };
    img.src = this.src;
    frame.appendChild(img);
    wrap.appendChild(frame);

    const measureCol = (z: number) => {
      const host = this.block
        ? wrap
        : wrap.closest<HTMLElement>(".cm-line") ?? wrap.closest<HTMLElement>(".cm-content");
      if (!host) return 720;
      const cs = getComputedStyle(host);
      const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0);
      return Math.max(80, host.getBoundingClientRect().width / z - padX);
    };

    const commitSize = (nextWidth: number | null, nextHeight: number | null) => {
      if (view.state.readOnly) return;
      let pos: number;
      try {
        pos = view.posAtDOM(wrap);
      } catch {
        return;
      }
      const line = view.state.doc.lineAt(pos);
      const hit = nthIndexOf(line.text, this.raw, this.occ);
      if (hit < 0) return;
      const from = line.from + hit;
      const to = from + this.raw.length;
      const nextRaw = setMarkdownImageSize(this.raw, nextWidth, nextHeight);
      if (nextRaw === this.raw) return;
      view.dispatch({ changes: { from, to, insert: nextRaw } });
      view.requestMeasure();
    };

    const presetButtons: { pct: number; el: HTMLButtonElement }[] = [];
    const syncActivePreset = () => {
      if (!presetButtons.length) return;
      const z = cssZoom(frame) || 1;
      const col = measureCol(z);
      const curW = frame.getBoundingClientRect().width / z;
      if (curW <= 0) return;
      const pct = Math.round((curW / col) * 100);
      for (const b of presetButtons) {
        const on = Math.abs(pct - b.pct) <= 2;
        b.el.classList.toggle("is-on", on);
        b.el.setAttribute("aria-pressed", String(on));
      }
    };

    if (!view.state.readOnly) {
      const resizeTitle = t("notes.editor.image.resizeTitle");
      const badge = document.createElement("span");
      badge.className = "note-img-badge";
      badge.style.display = "none";

      const startResize = (edge: ImageResizeEdge) => (e: PointerEvent) => {
        if (view.state.readOnly || e.button !== 0) return;
        e.preventDefault();
        e.stopPropagation();
        this.dragCleanup?.();

        const handle = e.currentTarget as HTMLElement;
        try {
          handle.setPointerCapture(e.pointerId);
        } catch {}

        const z = cssZoom(frame) || 1;
        const col = measureCol(z);
        const rect = frame.getBoundingClientRect();
        const w0 = rect.width / z;
        const h0 = rect.height / z || w0;
        const naturalW = img.naturalWidth > 0 ? img.naturalWidth : null;
        const naturalH = img.naturalHeight > 0 ? img.naturalHeight : null;
        const x0 = e.clientX;
        const y0 = e.clientY;
        const cursorClass =
          edge === "corner-br"
            ? "note-resizing-nwse"
            : edge === "corner-bl"
              ? "note-resizing-nesw"
              : edge === "bottom"
                ? "note-resizing-y"
                : "note-resizing-x";

        let latest: ImageResizeResult | null = null;
        let moved = false;
        let cancelled = false;
        let lastX = x0;
        let lastY = y0;
        frame.classList.add("is-resizing");
        handle.classList.add("is-active");
        document.body.classList.add(cursorClass, "note-resizing-img");

        const applyAt = (clientX: number, clientY: number, shiftKey: boolean, altKey: boolean) => {
          lastX = clientX;
          lastY = clientY;
          if (Math.abs(clientX - x0) > 2 || Math.abs(clientY - y0) > 2) moved = true;
          const res = computeImageResize({
            edge,
            align: "left",
            startWidth: w0,
            startHeight: h0,
            hadCustomHeight: this.height != null,
            dx: (clientX - x0) / z,
            dy: (clientY - y0) / z,
            columnWidth: col,
            naturalWidth: naturalW,
            naturalHeight: naturalH,
            lockAspect: shiftKey,
            snap: !altKey,
          });
          latest = res;
          applyBox(res.width, res.cropped ? res.height : null, true);
          badge.textContent = res.cropped ? `${res.width} × ${res.height}` : `${res.width} px · ${res.percent}%`;
          badge.style.display = "";
          view.requestMeasure();
        };

        const move = (ev: PointerEvent) => {
          applyAt(ev.clientX, ev.clientY, ev.shiftKey, ev.altKey);
        };

        const onKey = (ev: KeyboardEvent) => {
          if (ev.key === "Escape") {
            ev.preventDefault();
            ev.stopPropagation();
            cancelled = true;
            finish();
            return;
          }
          if ((ev.key === "Shift" || ev.key === "Alt") && moved) {
            applyAt(lastX, lastY, ev.shiftKey, ev.altKey);
          }
        };

        const cancel = () => {
          cancelled = true;
          finish();
        };

        const finish = () => {
          window.removeEventListener("pointermove", move);
          window.removeEventListener("pointerup", finish);
          window.removeEventListener("pointercancel", cancel);
          window.removeEventListener("keydown", onKey, true);
          window.removeEventListener("keyup", onKey, true);
          frame.classList.remove("is-resizing");
          handle.classList.remove("is-active");
          document.body.classList.remove(cursorClass, "note-resizing-img");
          badge.style.display = "none";
          try {
            if (handle.hasPointerCapture(e.pointerId)) handle.releasePointerCapture(e.pointerId);
          } catch {}
          this.dragCleanup = null;
          if (cancelled || !moved || !latest) {
            applyBox(this.width, this.height);
            view.requestMeasure();
            return;
          }
          const fillsCol = latest.width >= Math.round(col) - 2 && (naturalW == null || naturalW >= col - 4);
          const nextW =
            edge === "bottom" && this.width == null && w0 >= col - 4 && (naturalW == null || naturalW >= col - 4)
              ? null
              : fillsCol
                ? null
                : latest.width;
          commitSize(nextW, latest.persistHeight);
        };

        this.dragCleanup = cancel;
        window.addEventListener("pointermove", move);
        window.addEventListener("pointerup", finish);
        window.addEventListener("pointercancel", cancel);
        window.addEventListener("keydown", onKey, true);
        window.addEventListener("keyup", onKey, true);
      };

      const makeHandle = (cls: string, edge: ImageResizeEdge, dblResetHeightOnly = false) => {
        const h = document.createElement("span");
        h.className = cls;
        h.title = resizeTitle;
        h.setAttribute("aria-label", resizeTitle);
        h.addEventListener("mousedown", (e) => e.stopPropagation());
        h.addEventListener("pointerdown", startResize(edge));
        h.addEventListener("dblclick", (e) => {
          e.preventDefault();
          e.stopPropagation();
          commitSize(dblResetHeightOnly ? this.width : null, null);
        });
        return h;
      };

      frame.appendChild(makeHandle("note-img-rs note-img-rs-r", "right"));
      frame.appendChild(makeHandle("note-img-rs note-img-rs-b", "bottom", true));
      frame.appendChild(makeHandle("note-img-rs-corner is-br", "corner-br"));
      frame.appendChild(badge);

      const bar = document.createElement("span");
      bar.className = "cm-md-img-bar";
      bar.setAttribute("role", "toolbar");
      bar.setAttribute("aria-label", t("notes.editor.image.toolbarAria"));
      bar.addEventListener("mousedown", (e) => {
        e.preventDefault();
        e.stopPropagation();
      });

      for (const pct of IMAGE_WIDTH_PRESETS) {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "cm-md-img-btn";
        btn.textContent = `${pct}%`;
        const label = t("notes.editor.image.widthPercent", { percent: pct });
        btn.title = label;
        btn.setAttribute("aria-label", label);
        btn.addEventListener("click", (e) => {
          e.preventDefault();
          e.stopPropagation();
          const z = cssZoom(frame) || 1;
          const col = measureCol(z);
          const fRect = frame.getBoundingClientRect();
          const curW = fRect.width / z || col;
          const curH = fRect.height / z || this.height || 0;
          const naturalW = img.naturalWidth > 0 ? img.naturalWidth : null;
          const nextW = presetWidthPx(pct, col, naturalW);
          const targetW = nextW ?? col;
          const nextH =
            this.height != null && curW > 0 && curH > 0
              ? Math.min(IMAGE_MAX_HEIGHT, Math.max(IMAGE_MIN_HEIGHT, Math.round(curH * (targetW / curW))))
              : null;
          commitSize(nextW, nextH);
        });
        presetButtons.push({ pct, el: btn });
        bar.appendChild(btn);
      }

      const reset = document.createElement("button");
      reset.type = "button";
      reset.className = "cm-md-img-btn cm-md-img-reset";
      reset.textContent = "↺";
      reset.title = t("notes.editor.image.originalSize");
      reset.setAttribute("aria-label", t("notes.editor.image.originalSize"));
      reset.disabled = this.width == null && this.height == null;
      reset.addEventListener("click", (e) => {
        e.preventDefault();
        e.stopPropagation();
        commitSize(null, null);
      });
      bar.appendChild(reset);
      frame.appendChild(bar);
      frame.addEventListener("pointerenter", syncActivePreset);
      if (this.block) requestAnimationFrame(syncActivePreset);
    }

    return wrap;
  }
  destroy() {
    this.dragCleanup?.();
  }
  ignoreEvent(event: Event) {
    const el = event.target as HTMLElement | null;
    return !!el?.closest?.(".note-img-rs, .note-img-rs-corner, .cm-md-img-bar");
  }
}

class ChipWidget extends WidgetType {
  constructor(readonly text: string, readonly cls: string, readonly attrs: Record<string, string> = {}) {
    super();
  }
  eq(o: ChipWidget) {
    return o.text === this.text && o.cls === this.cls && JSON.stringify(o.attrs) === JSON.stringify(this.attrs);
  }
  toDOM() {
    const el = document.createElement("span");
    el.className = this.cls;
    el.textContent = this.text;
    for (const [k, v] of Object.entries(this.attrs)) el.setAttribute(k, v);
    return el;
  }
  ignoreEvent() {
    return false;
  }
}

type CheckState = "todo" | "partial" | "done";

class CheckWidget extends WidgetType {
  constructor(readonly state: CheckState, readonly at: number) {
    super();
  }
  eq(o: CheckWidget) {
    return o.state === this.state && o.at === this.at;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = this.state === "done";
    box.indeterminate = this.state === "partial";
    if (this.state === "partial") box.dataset.partial = "true";
    box.className = "cm-md-check";
    box.setAttribute("aria-checked", this.state === "done" ? "true" : this.state === "partial" ? "mixed" : "false");
    box.setAttribute("aria-label", this.state === "done" ? t("notes.editor.markdown.taskDoneAria") : t("notes.editor.markdown.taskTodoAria"));
    box.onmousedown = (e) => e.preventDefault();
    const apply = (togglePartial: boolean) => {
      if (view.state.readOnly) return;
      // The mark may have moved since this box was drawn: find it again from where the box sits.
      const pos = view.posAtDOM(box);
      const text = view.state.doc.sliceString(pos, pos + 3);
      if (/^\[[ xX/]\]$/.test(text)) {
        const next = togglePartial ? (text[1] === "/" ? " " : "/") : text[1] === " " || text[1] === "/" ? "x" : " ";
        view.dispatch({ changes: { from: pos + 1, to: pos + 2, insert: next } });
      }
    };
    box.onclick = (e) => {
      e.preventDefault();
      apply(e.altKey);
    };
    box.oncontextmenu = (e) => {
      if (view.state.readOnly) return;
      e.preventDefault();
      apply(true);
    };
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

class HtmlWidget extends WidgetType {
  constructor(readonly html: string, readonly cls: string) {
    super();
  }
  eq(o: HtmlWidget) {
    return o.html === this.html && o.cls === this.cls;
  }
  toDOM() {
    // The space around the block is padding on an outer box: the editor measures boxes, and can't see margins.
    const box = document.createElement("div");
    box.className = "cm-md-block";
    const el = document.createElement("div");
    el.className = this.cls;
    el.innerHTML = this.html;
    // A link in here would take the whole window to its address: it becomes one the editor follows (a [[link]]
    // arrives as #wiki:name, see tableSource).
    for (const a of el.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      a.removeAttribute("href");
      if (href.startsWith(WIKI_HREF)) a.setAttribute("data-md-wiki", safeDecodeURIComponent(href.slice(WIKI_HREF.length)));
      else a.setAttribute("data-md-href", href);
      a.classList.add("cm-md-link");
    }
    box.appendChild(el);
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

class DetailsWidget extends WidgetType {
  constructor(readonly html: string) {
    super();
  }
  eq(o: DetailsWidget) {
    return o.html === this.html;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("div");
    box.className = "cm-md-block";
    const el = document.createElement("div");
    el.className = "cm-md-details prose-etude";
    el.innerHTML = this.html;
    for (const a of el.querySelectorAll("a[href]")) {
      const href = a.getAttribute("href") ?? "";
      a.removeAttribute("href");
      if (href.startsWith(WIKI_HREF)) a.setAttribute("data-md-wiki", safeDecodeURIComponent(href.slice(WIKI_HREF.length)));
      else a.setAttribute("data-md-href", href);
      a.classList.add("cm-md-link");
    }
    for (const det of el.querySelectorAll("details")) {
      det.addEventListener("toggle", () => view.requestMeasure());
    }
    box.appendChild(el);
    return box;
  }
  ignoreEvent(event: Event) {
    return Boolean((event.target as Element | null)?.closest?.("summary"));
  }
}

function makePseudoMath(katex: Katex): PseudoMathRender {
  return (latex: string) => {
    if (katex.renderToString) {
      try {
        return {
          html: katex.renderToString(latex, { displayMode: false, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 }),
          error: null,
        };
      } catch (e) {
        return {
          html: katex.renderToString(latex, { displayMode: false, throwOnError: false, strict: "ignore", trust: false }),
          error: (e as Error).message.replace(/^KaTeX parse error: /, ""),
        };
      }
    }
    const span = document.createElement("span");
    try {
      katex.render(latex, span, { displayMode: false, throwOnError: true, strict: "ignore", trust: false, maxSize: 50, maxExpand: 500 });
      return { html: span.innerHTML, error: null };
    } catch (e) {
      katex.render(latex, span, { displayMode: false, throwOnError: false, strict: "ignore", trust: false });
      return { html: span.innerHTML, error: (e as Error).message.replace(/^KaTeX parse error: /, "") };
    }
  };
}

class PseudocodeWidget extends WidgetType {
  constructor(readonly code: string, readonly katex: Katex) {
    super();
  }
  eq(o: PseudocodeWidget) {
    return o.code === this.code;
  }
  toDOM() {
    const box = document.createElement("div");
    box.className = "cm-md-block";
    const card = document.createElement("div");
    card.className = "cm-md-pseudo note-pseudo-view";
    const label = document.createElement("span");
    label.className = "cm-md-pseudo-label";
    label.textContent = "Pseudocode";
    card.appendChild(label);
    const body = document.createElement("div");
    body.className = "note-pseudo-rows";
    body.innerHTML = renderPseudocodeHtml(this.code, makePseudoMath(this.katex)).html;
    card.appendChild(body);
    box.appendChild(card);
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

class PseudocodeLiveLineWidget extends WidgetType {
  constructor(readonly lineNum: number, readonly lineText: string, readonly katex: Katex) {
    super();
  }
  eq(o: PseudocodeLiveLineWidget) {
    return o.lineNum === this.lineNum && o.lineText === this.lineText;
  }
  toDOM() {
    const box = document.createElement("div");
    box.className = "cm-md-block cm-md-pseudo-live-box";
    const bar = document.createElement("div");
    bar.className = "note-pseudo-live";
    const { html, error } = renderPseudocodeLineHtml(tokenizePseudocodeLine(this.lineText), makePseudoMath(this.katex));
    const ln = document.createElement("span");
    ln.className = "note-pseudo-ln";
    ln.textContent = String(this.lineNum);
    const code = document.createElement("span");
    code.className = "note-pseudo-code";
    code.innerHTML = html;
    bar.append(ln, code);
    if (error) {
      const err = document.createElement("span");
      err.className = "note-pseudo-live-err";
      err.textContent = error;
      bar.appendChild(err);
    }
    box.appendChild(bar);
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

class PropsWidget extends WidgetType {
  constructor(readonly rows: [string, string][]) {
    super();
  }
  eq(o: PropsWidget) {
    return JSON.stringify(o.rows) === JSON.stringify(this.rows);
  }
  toDOM() {
    const box = document.createElement("div");
    box.className = "cm-md-block cm-md-props-box";
    const el = document.createElement("div");
    el.className = "cm-md-props";
    box.appendChild(el);
    for (const [k, v] of this.rows) {
      const key = document.createElement("span");
      key.className = "cm-md-props-key";
      key.textContent = k;
      const val = document.createElement("span");
      val.className = "cm-md-props-val";
      val.textContent = v;
      el.append(key, val);
    }
    return box;
  }
  ignoreEvent() {
    return false;
  }
}

/** The file's name as the page's title: typed over like a page's, and the file is renamed when it's left. */
class TitleWidget extends WidgetType {
  constructor(readonly title: string, readonly readOnly: boolean, readonly commit: ((t: string) => void) | undefined) {
    super();
  }
  eq(o: TitleWidget) {
    return o.title === this.title && o.readOnly === this.readOnly;
  }
  toDOM(view: EditorView) {
    const box = document.createElement("div");
    box.className = "cm-md-title-box";
    const el = document.createElement("textarea");
    el.className = "note-title cm-md-title";
    el.rows = 1;
    el.value = this.title;
    el.readOnly = this.readOnly || !this.commit;
    el.spellcheck = false;
    el.setAttribute("aria-label", t("notes.editor.markdown.titleAria"));
    const fit = () => {
      el.style.height = "auto";
      el.style.height = `${el.scrollHeight}px`;
      view.requestMeasure();
    };
    const done = () => {
      const t = el.value.replace(/[\r\n]+/g, " ").trim();
      if (!t) el.value = this.title;
      else if (t !== this.title) this.commit?.(t);
    };
    el.addEventListener("input", fit);
    el.addEventListener("blur", done);
    el.addEventListener("keydown", (e) => {
      e.stopPropagation();
      if (e.key === "Enter" || (e.key === "ArrowDown" && el.selectionStart === el.value.length)) {
        e.preventDefault();
        view.focus();
        view.dispatch({ selection: { anchor: 0 }, scrollIntoView: true });
      } else if (e.key === "Escape") {
        el.value = this.title;
        view.focus();
      }
    });
    box.appendChild(el);
    // Its height is only known once it's on the page.
    requestAnimationFrame(fit);
    return box;
  }
  ignoreEvent() {
    return true;
  }
}

// ---------------------------------------------------------------- drawing

const hide = Decoration.replace({});
const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;
const WIKI_HREF = "#wiki:";
/** A table's Markdown with its [[links]] (and ![[pictures]]) as plain Markdown ones, which the table renderer knows. */
function tableSource(src: string, image: (target: string) => string | null): string {
  return src.replace(/(!?)\[\[([^\]\n]+?)\]\]/g, (all, bang: string, inner: string) => {
    // In a table cell the bar between a link's name and its alias is escaped.
    const [target, alias] = inner.split(/\\?\|/).map((x) => x.trim());
    if (!target) return all;
    if (bang) {
      const url = IMAGE.test(target) ? image(target) : null;
      return url ? `![${target}](<${url}>)` : `[${target}](<${WIKI_HREF}${encodeURIComponent(target)}>)`;
    }
    return `[${alias || target}](<${WIKI_HREF}${encodeURIComponent(target)}>)`;
  });
}
const CALLOUT = /^(\s*>\s*)\[!([A-Za-z-]+)\]([+-]?)[ \t]*/;

/** The page's side padding (CSS custom property so compact composers and full pages share exact layout math), and how far each level of a list steps in. */
const GUTTER = "var(--md-gutter, 32px)";
const INDENT_EM = 1.5;
/**
 * How wide a list marker and the space after it are drawn, in em: a bullet, "12." by its digits, a to-do's box.
 * The same places a page puts them (its lists step in 1.5em and the text sits 0.15em further).
 */
const markWidth = (ordered: boolean, chars: number, task: boolean) => (task || !ordered ? 1.65 : Math.max(1.65, 0.62 * chars + 0.45));
/** Lines that are code, where an empty line is part of the code. */
const CODE_NODES = new Set(["FencedCode", "CodeBlock", "CodeText", "HTMLBlock", "CommentBlock", "ProcessingInstructionBlock"]);

/** Where the properties block ends (after its closing ---), or 0 when the file doesn't start with one. */
function propsEnd(cx: MdBuild, strict = false): number {
  const doc = cx.doc;
  if (doc.lines < 2 || doc.line(1).text.trimEnd() !== "---") return 0;
  let hasKey = false;
  for (let n = 2; n <= Math.min(doc.lines, 200); n++) {
    const t = doc.line(n).text.trimEnd();
    if (t === "---" || t === "...") return !strict || hasKey ? doc.line(n).to : 0;
    if (strict) {
      if (!t || /^(?:#|>|```|~~~)/.test(t)) return 0;
      if (/^[A-Za-z0-9_ -]+:\s*/.test(t)) hasKey = true;
    }
  }
  return 0;
}

function hasDetails(doc: MdBuild["doc"]) {
  for (const text of doc.iter()) if (/<details/i.test(text)) return true;
  return false;
}

/** Finds top-level `<details>…</details>` blocks outside code fences and frontmatter. */
function findDetailsBlocks(doc: MdBuild["doc"], afterPos: number): [number, number][] {
  const out: [number, number][] = [];
  // This runs on every edit, and most documents have none.
  if (!hasDetails(doc)) return out;
  let fence: string | null = null;
  let openFrom = -1;
  let depth = 0;
  for (let n = 1; n <= doc.lines; n++) {
    const line = doc.line(n);
    if (line.from < afterPos) continue;
    const text = line.text;
    const fm = /^ {0,3}(`{3,}|~{3,})/.exec(text);
    if (fm) {
      if (!fence) fence = fm[1][0].repeat(fm[1].length);
      else if (text.trimStart().startsWith(fence[0].repeat(fence.length)) && /^\s*(`{3,}|~{3,})\s*$/.test(text)) fence = null;
      continue;
    }
    if (fence) continue;
    const opens = (text.match(/<details(?:\s[^>]*)?>/gi) ?? []).length;
    const closes = (text.match(/<\/details>/gi) ?? []).length;
    if (depth === 0 && opens > 0 && /^ {0,3}<details(?:\s[^>]*)?>/i.test(text)) {
      openFrom = line.from;
      depth = opens - closes;
      if (depth <= 0) {
        out.push([openFrom, line.to]);
        openFrom = -1;
        depth = 0;
      }
    } else if (depth > 0) {
      depth += opens - closes;
      if (depth <= 0) {
        out.push([openFrom, line.to]);
        openFrom = -1;
        depth = 0;
      }
    }
  }
  return out;
}

/** `key: value` lines as rows; a list under a key joins its items. Anything deeper shows as written. */
function propRows(lines: string[]): [string, string][] {
  const rows: [string, string][] = [];
  for (const line of lines) {
    const m = /^([A-Za-z0-9_ -]+):\s*(.*)$/.exec(line);
    if (m) rows.push([m[1].trim(), m[2].trim().replace(/^(["'])(.*)\1$/, "$2")]);
    else if (rows.length && /^\s+-\s+/.test(line)) rows[rows.length - 1][1] += `${rows[rows.length - 1][1] ? ", " : ""}${line.replace(/^\s+-\s+/, "").trim()}`;
    else if (rows.length && line.trim()) rows[rows.length - 1][1] += ` ${line.trim()}`;
  }
  return rows;
}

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

// ---------------------------------------------------------------- look

// The look of a page (index.css, .note-sheet and .note-prose), measure for measure, so a Markdown file, a page,
// and the Ask composer read the same: the same sizes, list marks, to-do boxes, quote, code, pseudocode, table, callouts and links.
const MUTED_MARK = "color-mix(in oklab, var(--muted-foreground) 70%, transparent)";
const tint = (v: string, pct: number) => `color-mix(in oklab, var(${v}) ${pct}%, var(--background))`;
export const richMarkdownTheme = EditorView.theme({
  ".cm-line": { padding: `0 ${GUTTER}` },
  // Nothing drawn in the editor has a top or bottom margin: the editor measures boxes and can't see margins, and a
  // click or an arrow key below one would land lines away. Space around a block is padding.
  ".cm-md-title-box": { padding: `0 ${GUTTER} 24px` },
  ".cm-md-title": { margin: "0", fontFamily: "var(--font-sans)" },
  ".cm-md-blank": { fontSize: "0.45em" },
  ".cm-md-h": { fontWeight: "650", letterSpacing: "-0.015em" },
  ".cm-md-h1": { fontSize: "1.85em", fontWeight: "700", letterSpacing: "-0.02em", lineHeight: "1.25", paddingTop: "0.4em", paddingBottom: "0.15em" },
  ".cm-md-h2": { fontSize: "1.45em", lineHeight: "1.3", paddingTop: "0.4em", paddingBottom: "0.1em" },
  ".cm-md-h3": { fontSize: "1.2em", lineHeight: "1.35", paddingTop: "0.35em", paddingBottom: "0.05em" },
  ".cm-md-h4": { fontSize: "1.05em", paddingTop: "0.4em" },
  ".cm-md-h5, .cm-md-h6": { fontSize: "0.95em", color: "var(--muted-foreground)", paddingTop: "0.3em" },
  ".cm-md-strong": { fontWeight: "650" },
  ".cm-md-u": { textDecoration: "underline", textUnderlineOffset: "2.5px" },
  ".cm-md-sub": { fontSize: "0.78em", verticalAlign: "sub", lineHeight: "0" },
  ".cm-md-sup": { fontSize: "0.78em", verticalAlign: "super", lineHeight: "0" },
  ".cm-md-kbd": { fontFamily: "var(--font-mono)", fontSize: "0.82em", padding: "0.08em 0.38em", borderRadius: "5px", border: "1px solid var(--border)", backgroundColor: "var(--muted)", boxShadow: "inset 0 -1px 0 color-mix(in oklab, var(--foreground) 10%, transparent)" },
  ".cm-md-link": { color: "var(--foreground)", textDecoration: "underline", textDecorationColor: "color-mix(in oklab, var(--foreground) 35%, transparent)", textUnderlineOffset: "3px" },
  ".cm-md-link *, [data-md-href] *": { color: "inherit" },
  ".cm-md-wiki": { fontWeight: "550", textDecorationColor: "color-mix(in oklab, var(--foreground) 30%, transparent)", textDecorationThickness: "1px" },
  "[data-md-wiki]:not([data-md-raw]), [data-md-href]:not([data-md-raw])": { cursor: "pointer" },
  ".cm-md-code": { fontFamily: "var(--font-mono)", fontSize: "0.86em", backgroundColor: "var(--muted)", color: "color-mix(in oklab, var(--danger) 70%, var(--foreground))", padding: "0.12em 0.36em", borderRadius: "5px" },
  ".cm-md-embed": { display: "inline-flex", alignItems: "center", padding: "0.05em 0.5em", borderRadius: "6px", border: "1px solid var(--border)", fontSize: "0.92em" },
  ".cm-md-embed::before": { content: '"↗"', marginRight: "0.35em", opacity: "0.7" },
  ".cm-md-img img": { display: "block", maxWidth: "100%", height: "auto", borderRadius: "8px", verticalAlign: "middle" },
  ".cm-md-img-frame": { position: "relative", display: "inline-block", maxWidth: "100%", lineHeight: "0", borderRadius: "8px", verticalAlign: "middle" },
  ".cm-md-img-frame.is-cropped": { overflow: "hidden" },
  ".cm-md-img-frame.is-cropped img": { position: "absolute", inset: "0", width: "100%", height: "100%", maxWidth: "none", objectFit: "cover", objectPosition: "center", borderRadius: "0" },
  ".cm-md-img-frame > .note-img-rs:hover::after, .cm-md-img-frame > .note-img-rs.is-active::after": { opacity: "1" },
  ".cm-md-img-frame > .note-img-rs-corner:hover, .cm-md-img-frame > .note-img-rs-corner.is-active": { opacity: "1" },
  ".cm-md-img-frame.is-resizing > .note-img-rs:not(.is-active)::after, .cm-md-img-frame.is-resizing > .note-img-rs-corner:not(.is-active)": { opacity: "0 !important" },
  ".cm-md-img-bar": { position: "absolute", top: "8px", left: "8px", zIndex: "6", display: "inline-flex", alignItems: "center", gap: "2px", padding: "3px", borderRadius: "9px", border: "1px solid var(--et-glass-border)", backgroundColor: "var(--et-glass-bg-strong)", boxShadow: "var(--et-glass-shadow)", backdropFilter: "blur(14px) saturate(150%)", WebkitBackdropFilter: "blur(14px) saturate(150%)", opacity: "0", pointerEvents: "none", transition: "opacity 120ms", lineHeight: "1" },
  ".cm-md-img-frame:hover > .cm-md-img-bar, .cm-md-img-frame.is-active > .cm-md-img-bar": { opacity: "1", pointerEvents: "auto" },
  ".cm-md-img-frame.is-resizing > .cm-md-img-bar": { opacity: "0", pointerEvents: "none" },
  ".cm-md-img-btn": { height: "24px", padding: "0 7px", borderRadius: "6px", border: "0", background: "transparent", color: "var(--muted-foreground)", font: "500 11.5px/1 var(--font-sans)", fontVariantNumeric: "tabular-nums", cursor: "pointer" },
  ".cm-md-img-btn:hover": { backgroundColor: "var(--accent)", color: "var(--foreground)" },
  ".cm-md-img-btn.is-on": { backgroundColor: "var(--accent)", color: "var(--foreground)" },
  ".cm-md-img-btn:disabled": { opacity: "0.35", pointerEvents: "none" },
  ".cm-md-img-reset": { padding: "0 6px", fontSize: "13px" },
  ".cm-md-img-block": { display: "block", padding: `0.3em ${GUTTER}` },
  ".cm-md-img.is-missing": { color: "var(--muted-foreground)", fontSize: "0.88em", fontStyle: "italic" },
  ".cm-md-hl": { backgroundColor: "color-mix(in oklab, var(--warning) 32%, transparent)", borderRadius: "3px", padding: "0 2px" },
  ".cm-md-comment": { color: "var(--muted-foreground)", opacity: "0.7" },
  ".cm-md-tag": { color: "var(--highlight)", backgroundColor: "color-mix(in oklab, var(--highlight) 12%, transparent)", borderRadius: "999px", padding: "0.08em 0.5em", fontSize: "0.9em" },
  // What sits in a line keeps its own text where it is: only the line itself is pulled back for a hanging indent.
  ".cm-line > *": { textIndent: "0" },
  ".cm-md-lm": { display: "inline-block", whiteSpace: "pre", boxSizing: "border-box", textAlign: "right", fontVariantNumeric: "tabular-nums", fontStyle: "normal", fontWeight: "400", color: "var(--muted-foreground)" },
  ".cm-md-lm *": { fontStyle: "normal", fontWeight: "400", color: "inherit" },
  ".cm-md-bullet": { width: "1.65em", paddingRight: "0.6em" },
  ".cm-md-num": { paddingRight: "0.15em" },
  ".cm-md-indent": { display: "inline-block", whiteSpace: "pre", overflow: "hidden", verticalAlign: "bottom" },
  ".cm-md-done": { color: "var(--muted-foreground)", textDecoration: "line-through", textDecorationThickness: "1.5px", textDecorationColor: MUTED_MARK },
  ".cm-md-quote:not(.cm-md-callout)": { marginLeft: `calc(${GUTTER} + 0.1em)`, marginRight: GUTTER, borderLeft: "3px solid var(--foreground)", paddingLeft: "1em !important", paddingRight: "0 !important", color: "color-mix(in oklab, var(--foreground) 85%, transparent)" },
  ".cm-md-callout": { border: "0", backgroundColor: "var(--muted)", color: "var(--foreground)", marginLeft: GUTTER, marginRight: GUTTER, paddingLeft: "14px !important", paddingRight: "14px !important" },
  ".cm-md-callout-head": { fontWeight: "600", borderTopLeftRadius: "10px", borderTopRightRadius: "10px", paddingTop: "8px" },
  ".cm-md-callout-last": { borderBottomLeftRadius: "10px", borderBottomRightRadius: "10px", paddingBottom: "8px" },
  ".cm-md-callout-label": { fontWeight: "600" },
  ".cm-md-callout-tip, .cm-md-callout-hint, .cm-md-callout-success, .cm-md-callout-check, .cm-md-callout-done": { backgroundColor: tint("--success", 11) },
  ".cm-md-callout-warning, .cm-md-callout-caution, .cm-md-callout-attention": { backgroundColor: tint("--warning", 13) },
  ".cm-md-callout-danger, .cm-md-callout-error, .cm-md-callout-bug, .cm-md-callout-failure, .cm-md-callout-fail, .cm-md-callout-missing": { backgroundColor: tint("--danger", 11) },
  ".cm-md-callout-question, .cm-md-callout-help, .cm-md-callout-faq": { backgroundColor: tint("--easy", 11) },
  ".cm-md-fm": { fontFamily: "var(--font-mono)", fontSize: "0.82em", color: "var(--muted-foreground)", backgroundColor: "var(--muted)", marginLeft: GUTTER, marginRight: GUTTER, paddingLeft: "14px !important" },
  ".cm-md-fm-first": { borderTopLeftRadius: "10px", borderTopRightRadius: "10px", paddingTop: "0.3rem" },
  ".cm-md-fm-last": { borderBottomLeftRadius: "10px", borderBottomRightRadius: "10px", paddingBottom: "0.3rem" },
  ".cm-md-block": { padding: `0.35em ${GUTTER}`, cursor: "text" },
  ".cm-md-props-box": { padding: `0 ${GUTTER} 0.8em` },
  ".cm-md-props": { display: "grid", gridTemplateColumns: "max-content 1fr", columnGap: "1.1rem", rowGap: "0.15rem", padding: "10px 14px", borderRadius: "10px", backgroundColor: "var(--muted)", fontSize: "0.82em" },
  ".cm-md-props-key": { color: "var(--muted-foreground)" },
  ".cm-md-props-val": { minWidth: "0", overflowWrap: "anywhere" },
  ".cm-md-table-view": { overflowX: "auto" },
  ".cm-md-table-view table, .cm-md-table-view > *": { margin: "0" },
  ".cm-md-details > *": { margin: "0" },
  ".cm-md-details details": { borderRadius: "10px", border: "1px solid var(--border)", padding: "8px 12px", backgroundColor: "color-mix(in oklab, var(--foreground) 2.5%, transparent)" },
  ".cm-md-details summary": { cursor: "pointer", fontWeight: "600", listStylePosition: "outside", marginLeft: "1em" },
  ".cm-md-pseudo": { position: "relative", paddingTop: "2.1em", paddingBottom: "0.75em" },
  ".cm-md-pseudo-label": { position: "absolute", top: "7px", left: "12px", fontFamily: "var(--font-sans)", fontSize: "11.5px", fontWeight: "500", color: "var(--muted-foreground)", letterSpacing: "0", pointerEvents: "none" },
  ".cm-md-pseudo-live-box": { paddingTop: "0", paddingBottom: "0.35em" },
  // A code block is a page's: the same box, the language named small in its top corner.
  ".cm-md-cb": { fontFamily: "var(--font-mono)", fontSize: "0.86em", lineHeight: "1.6", backgroundColor: "var(--muted)", marginLeft: GUTTER, marginRight: GUTTER, paddingLeft: "1.1em !important", paddingRight: "1.1em !important" },
  ".cm-md-cb-first": { borderTopLeftRadius: "10px", borderTopRightRadius: "10px", paddingTop: "0.5em" },
  ".cm-md-cb-last": { borderBottomLeftRadius: "10px", borderBottomRightRadius: "10px", paddingBottom: "0.7em" },
  ".cm-md-cb-fence.cm-md-cb-first": { fontSize: "11.5px", lineHeight: "2", paddingLeft: "12px !important", paddingTop: "4px", paddingBottom: "2px" },
  ".cm-md-cb-fence.cm-md-cb-last": { fontSize: "0.3em", lineHeight: "1", paddingBottom: "1em" },
  ".cm-md-cb-label": { fontFamily: "var(--font-sans)", fontWeight: "500", color: "var(--muted-foreground)", letterSpacing: "0" },
  ".cm-md-math-preview-box": { padding: `0.15rem ${GUTTER} 0.35rem` },
  ".cm-md-math-preview": { margin: "0" },
});

export const pageLayoutTheme = EditorView.theme({
  "&": { height: "100%", fontSize: "16.5px", "--md-gutter": "32px" },
  ".cm-scroller": { overflow: "auto", fontFamily: "var(--font-sans)", lineHeight: "1.7" },
  ".cm-content": { maxWidth: "720px", margin: "0 auto", padding: "40px 0 30vh", fontFamily: "var(--font-sans)", lineHeight: "1.7" },
  ".cm-panels-top": { borderBottom: "1px solid color-mix(in oklab, var(--border) 70%, transparent)", background: "var(--background)" },
  ".cm-fat-cursor": { background: "color-mix(in oklab, var(--foreground) 70%, transparent) !important", color: "var(--background) !important" },
  "&:not(.cm-focused) .cm-fat-cursor": { display: "none !important", background: "none !important", outline: "none !important" },
});

/** Counts consecutive copies of single-char `ch` walking outward from `pos` in direction `step` (-1 or +1). */
function runLength(doc: MdBuild["doc"], pos: number, ch: string, step: -1 | 1): number {
  let n = 0;
  let i = pos;
  while (step < 0 ? i > 0 : i < doc.length) {
    const c = step < 0 ? doc.sliceString(i - 1, i) : doc.sliceString(i, i + 1);
    if (c !== ch) break;
    n++;
    i += step;
  }
  return n;
}

/** Ctrl/⌘+B, I, E, U: the marks go around the selection, or come off when they're already there. Nothing selected: an empty pair to type in. */
function togglePair(open: string, close = open) {
  return (view: EditorView): boolean => {
    if (view.state.readOnly) return false;
    const o = open.length;
    const c = close.length;
    view.dispatch(
      view.state.changeByRange((r) => {
        const doc = view.state.doc;
        const inside = doc.sliceString(r.from, r.to);
        const singleStar = open === "*" && close === "*";
        const insideMatches =
          inside.length >= o + c &&
          inside.startsWith(open) &&
          inside.endsWith(close) &&
          (!singleStar || ((inside.match(/^\*+/)?.[0].length ?? 0) % 2 === 1 && (inside.match(/\*+$/)?.[0].length ?? 0) % 2 === 1));
        if (insideMatches) return { changes: [{ from: r.from, to: r.from + o }, { from: r.to - c, to: r.to }], range: EditorSelection.range(r.from, r.to - o - c) };
        const outsideMatches =
          r.from >= o &&
          doc.sliceString(r.from - o, r.from) === open &&
          doc.sliceString(r.to, r.to + c) === close &&
          (!singleStar || (runLength(doc, r.from, "*", -1) % 2 === 1 && runLength(doc, r.to, "*", 1) % 2 === 1));
        if (outsideMatches) return { changes: [{ from: r.from - o, to: r.from }, { from: r.to, to: r.to + c }], range: EditorSelection.range(r.from - o, r.to - o) };
        return { changes: [{ from: r.from, insert: open }, { from: r.to, insert: close }], range: EditorSelection.range(r.from + o, r.to + o) };
      }),
      { scrollIntoView: true, userEvent: "input" },
    );
    return true;
  };
}
/** Tab and Shift+Tab step a list item in and out. Anywhere else Tab is left alone (it moves the focus, as in the rest of the app). */
function inList(run: (view: EditorView) => boolean) {
  return (view: EditorView): boolean => {
    const { state } = view;
    if (state.readOnly) return false;
    const line = state.doc.lineAt(state.selection.main.head);
    if (!/^\s*(?:[-*+]|\d+[.)])\s/.test(line.text)) return false;
    return run(view);
  };
}
export const markdownEditKeys = keymap.of([
  { key: "Mod-b", preventDefault: true, run: togglePair("**") },
  { key: "Mod-i", preventDefault: true, run: togglePair("*") },
  { key: "Mod-e", preventDefault: true, run: togglePair("`") },
  { key: "Mod-u", preventDefault: true, run: togglePair("<u>", "</u>") },
  { key: "Tab", run: inList(indentMore) },
  { key: "Shift-Tab", run: inList(indentLess) },
]);

/** A plain click follows a link drawn as a link; with its markup showing (or when `modClickLinks` is set), Ctrl/⌘+click does. */
export function markdownLinkClicks(opts: Pick<RichMarkdownOptions, "onLink" | "modClickLinks">): Extension {
  const follow = (e: MouseEvent, newTab: boolean): boolean => {
    const el = (e.target as Element | null)?.closest?.<HTMLElement>("[data-md-wiki],[data-md-href]");
    if (!el || !opts.onLink) return false;
    const mod = e.ctrlKey || e.metaKey;
    if ((opts.modClickLinks || el.hasAttribute("data-md-raw")) && !mod && !newTab) return false;
    e.preventDefault();
    const wiki = el.getAttribute("data-md-wiki");
    opts.onLink(wiki !== null ? { kind: "wiki", target: wiki } : { kind: "href", target: el.getAttribute("data-md-href") ?? "" }, newTab || mod);
    return true;
  };
  return EditorView.domEventHandlers({
    mousedown: (e) => (e.button === 0 ? follow(e, false) : e.button === 1 ? follow(e, true) : false),
    // The middle button's own click would paste (Linux) or scroll.
    auxclick: (e) => (e.button === 1 && !!(e.target as Element | null)?.closest?.("[data-md-wiki],[data-md-href]") ? (e.preventDefault(), true) : false),
  });
}

export function createMarkdownFileEditor(parent: HTMLElement, opts: MarkdownFileOptions): FileEditorHandle {
  const vimC = new Compartment();
  const save = () => opts.onSave?.();
  const h = createMarkdownEditor(parent, {
    value: opts.value,
    katex: opts.katex,
    readOnly: opts.readOnly,
    minLines: 1,
    onChange: opts.onChange,
    syntax: [noteSyntax],
    extensions: [
      // Vim has to see keys before the other keymaps do.
      Prec.highest(vimC.of([])),
      Prec.highest(keymap.of([{ key: "Mod-s", preventDefault: true, run: () => (save(), true) }])),
      mdNodes.of(richMarkdownDrawing(opts)),
      Prec.high(markdownEditKeys),
      search({ top: true }),
      keymap.of([...replaceKeymap, ...searchKeymap]),
      markdownLinkClicks(opts),
      Prec.highest(richMarkdownTheme),
      Prec.highest(pageLayoutTheme),
      EditorView.contentAttributes.of({ "aria-label": t("notes.editor.markdown.ariaLabel") }),
    ],
  });
  const view = h.view;
  saveOf.set(view, save);
  let destroyed = false;
  let vimOn = false;
  const handle: FileEditorHandle = {
    view,
    value: h.value,
    set: (v) => !destroyed && h.set(v),
    focus: () => !destroyed && h.focus(),
    setName() {},
    async setVim(on) {
      vimOn = on;
      if (destroyed) return;
      if (!on) {
        view.dispatch({ effects: vimC.reconfigure([]) });
        return opts.onVimMode?.(null);
      }
      const m = await loadVim();
      if (destroyed || !vimOn) return;
      view.dispatch({ effects: vimC.reconfigure(m.vim({ status: false })) });
      const cm = m.getCM(view) as any;
      if (cm && !cm.__etudeMode) {
        cm.__etudeMode = true;
        cm.on("vim-mode-change", (e: { mode: string; subMode?: string }) => {
          if (destroyed) return;
          opts.onVimMode?.(vimOn ? (e.subMode === "linewise" ? `${e.mode} line` : e.subMode === "blockwise" ? `${e.mode} block` : e.mode) : null);
        });
      }
      if (!destroyed) opts.onVimMode?.("normal");
    },
    // Prose always wraps.
    setWrap() {},
    destroy: () => {
      destroyed = true;
      h.destroy();
    },
  };
  if (opts.vim) void handle.setVim(true).catch(() => {});
  return handle;
}
