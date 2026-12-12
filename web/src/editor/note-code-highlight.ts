// Syntax colours inside the note editor's code blocks: ProseMirror decorations made from the same
// lezer highlighter the rest of the app uses (tok-* classes). Languages load on demand; when one
// arrives the blocks using it are coloured on the next pass.
// Unchanged code blocks are mapped through transaction changes and cached by (language, text).
import { Extension } from "@tiptap/core";
import { Plugin, PluginKey, type Transaction } from "@tiptap/pm/state";
import { Decoration, DecorationSet } from "@tiptap/pm/view";
import type { Node as PMNode } from "@tiptap/pm/model";
import { classHighlighter, highlightCode } from "@lezer/highlight";
import type { LanguageSupport } from "@codemirror/language";
import { loadLanguage } from "./highlight";
import { isPseudocode, pseudoTokenClass, tokenizePseudocodeLine } from "./pseudocode";

const key = new PluginKey<DecorationSet>("noteCodeHighlight");
const ready = new Map<string, LanguageSupport | null>();

type TokenSpan = { from: number; to: number; cls: string };
const SPAN_CACHE_MAX = 256;
const spanCache = new Map<string, TokenSpan[]>();

function getCachedSpans(lang: string, code: string): TokenSpan[] | undefined {
  const cacheKey = `${lang}\0${code}`;
  const hit = spanCache.get(cacheKey);
  if (hit) {
    // Refresh LRU order.
    spanCache.delete(cacheKey);
    spanCache.set(cacheKey, hit);
  }
  return hit;
}

function putCachedSpans(lang: string, code: string, spans: TokenSpan[]) {
  const cacheKey = `${lang}\0${code}`;
  spanCache.delete(cacheKey);
  spanCache.set(cacheKey, spans);
  if (spanCache.size > SPAN_CACHE_MAX) {
    const oldest = spanCache.keys().next().value;
    if (oldest !== undefined) spanCache.delete(oldest);
  }
}

function spansForBlock(lang: string, code: string, request: (lang: string) => void): TokenSpan[] | null {
  if (!lang || !code) return [];
  const cached = getCachedSpans(lang, code);
  if (cached) return cached;

  if (isPseudocode(lang)) {
    const spans: TokenSpan[] = [];
    const lines = code.split("\n");
    let offset = 0;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      for (const tok of tokenizePseudocodeLine(line)) {
        const cls = pseudoTokenClass(tok);
        if (cls && tok.to > tok.from) spans.push({ from: offset + tok.from, to: offset + tok.to, cls });
      }
      offset += line.length + 1;
    }
    putCachedSpans(lang, code, spans);
    return spans;
  }

  if (!ready.has(lang)) {
    request(lang);
    return null;
  }
  const support = ready.get(lang);
  if (!support) return null;

  const spans: TokenSpan[] = [];
  let offset = 0;
  highlightCode(
    code,
    support.language.parser.parse(code),
    classHighlighter,
    (text, classes) => {
      if (classes && text) spans.push({ from: offset, to: offset + text.length, cls: classes });
      offset += text.length;
    },
    () => {
      offset += 1;
    },
  );
  putCachedSpans(lang, code, spans);
  return spans;
}

function pushBlockDecos(node: PMNode, pos: number, request: (lang: string) => void, out: Decoration[]) {
  const lang = String(node.attrs.language ?? "").toLowerCase();
  if (!lang) return;
  const spans = spansForBlock(lang, node.textContent, request);
  if (!spans?.length) return;
  const base = pos + 1;
  for (let i = 0; i < spans.length; i++) {
    const s = spans[i];
    out.push(Decoration.inline(base + s.from, base + s.to, { class: s.cls }));
  }
}

function decorate(doc: PMNode, request: (lang: string) => void): DecorationSet {
  const decos: Decoration[] = [];
  doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return;
    pushBlockDecos(node, pos, request, decos);
    return false;
  });
  return DecorationSet.create(doc, decos);
}

/** Compute the document ranges modified by `tr` in the final `tr.doc` coordinate space. */
function changedRangesOf(tr: Transaction): [number, number][] {
  const ranges: [number, number][] = [];
  const maps = tr.mapping.maps;
  for (let i = 0; i < maps.length; i++) {
    let hadMapRange = false;
    const slice = tr.mapping.slice(i + 1);
    maps[i].forEach((_oldStart, _oldEnd, newStart, newEnd) => {
      hadMapRange = true;
      const from = slice.map(newStart, -1);
      const to = slice.map(newEnd, 1);
      ranges.push([Math.min(from, to), Math.max(from, to)]);
    });
    // Attribute-only steps (e.g. changing a codeBlock's language) have empty step maps even when combined with other steps.
    if (!hadMapRange && i < tr.steps.length) {
      const step = tr.steps[i] as { pos?: unknown; from?: unknown; to?: unknown };
      if (typeof step.pos === "number") {
        const p = slice.map(step.pos, -1);
        ranges.push([Math.max(0, p - 1), Math.min(tr.doc.content.size, p + 1)]);
      } else if (typeof step.from === "number" && typeof step.to === "number") {
        const a = slice.map(step.from, -1);
        const b = slice.map(step.to, 1);
        ranges.push([Math.min(a, b), Math.max(a, b)]);
      }
    }
  }
  return ranges;
}

function updateIncremental(tr: Transaction, old: DecorationSet, request: (lang: string) => void): DecorationSet {
  const ranges = changedRangesOf(tr);
  if (!ranges.length) return decorate(tr.doc, request);

  let mapped = old.map(tr.mapping, tr.doc);
  const toRemove: Decoration[] = [];
  const toAdd: Decoration[] = [];

  for (const [rFrom, rTo] of ranges) {
    // Drop any stale decorations inside the directly modified range (e.g. codeBlock converted to paragraph).
    const stale = mapped.find(Math.max(0, rFrom), Math.min(tr.doc.content.size, rTo));
    for (const d of stale) toRemove.push(d);
  }

  const seenBlocks = new Set<number>();
  tr.doc.descendants((node, pos) => {
    if (node.type.name !== "codeBlock") return;
    const end = pos + node.nodeSize;
    let touches = false;
    for (const [rFrom, rTo] of ranges) {
      if (rFrom <= end && rTo >= pos) {
        touches = true;
        break;
      }
    }
    if (!touches || seenBlocks.has(pos)) return false;
    seenBlocks.add(pos);
    const oldInBlock = mapped.find(pos, end);
    for (const d of oldInBlock) toRemove.push(d);
    pushBlockDecos(node, pos, request, toAdd);
    return false;
  });

  if (toRemove.length) mapped = mapped.remove(toRemove);
  if (toAdd.length) mapped = mapped.add(tr.doc, toAdd);
  return mapped;
}

export const NoteCodeHighlight = Extension.create({
  name: "noteCodeHighlight",
  addProseMirrorPlugins() {
    let view: { dispatch: (tr: any) => void; state: any } | null = null;
    const pending = new Set<string>();
    const request = (lang: string) => {
      if (pending.has(lang)) return;
      pending.add(lang);
      void loadLanguage(lang).then((s) => {
        ready.set(lang, s);
        if (view) view.dispatch(view.state.tr.setMeta(key, "lang"));
      });
    };
    return [
      new Plugin<DecorationSet>({
        key,
        state: {
          init: (_, state) => decorate(state.doc, request),
          apply(tr, old) {
            if (!tr.docChanged && !tr.getMeta(key)) return old;
            if (tr.getMeta(key)) return decorate(tr.doc, request);
            return updateIncremental(tr, old, request);
          },
        },
        view(v) {
          view = v as any;
          return { destroy: () => void (view = null) };
        },
        props: { decorations: (state) => key.getState(state) },
      }),
    ];
  },
});
