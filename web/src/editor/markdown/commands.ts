import { EditorSelection, type Extension } from "@codemirror/state";
import { indentLess, indentMore } from "@codemirror/commands";
import { EditorView, keymap } from "@codemirror/view";
import type { MdBuild } from "../markdown-editor";
import type { RichMarkdownOptions } from "./options";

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
