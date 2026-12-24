import type { InlineContext, MarkdownConfig } from "@lezer/markdown";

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

export const IMAGE = /\.(png|jpe?g|gif|webp|svg|avif|bmp|ico)$/i;

export const WIKI_HREF = "#wiki:";
