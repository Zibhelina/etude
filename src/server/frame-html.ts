// Text helpers for building frame documents.


export const esc = (s: string) => s.replace(/<\/(script|style)/gi, "<\\/$1");

/** First match of `re` in `html` that is not inside an HTML comment (`<!-- ... -->`). */
function matchOutsideComments(html: string, re: RegExp): RegExpExecArray | null {
  const comments: [number, number][] = [];
  for (const m of html.matchAll(/<!--[\s\S]*?(?:-->|$)/g)) {
    comments.push([m.index, m.index + m[0].length]);
  }
  const flags = re.flags.includes("g") ? re.flags : re.flags + "g";
  const globalRe = new RegExp(re.source, flags);
  for (let m = globalRe.exec(html); m; m = globalRe.exec(html)) {
    const idx = m.index;
    if (!comments.some(([s, e]) => idx >= s && idx < e)) return m;
  }
  return null;
}

/** Inserts `headInject` into a real `<head>` only when no script or raw-text element precedes it outside comments. */
export function injectIntoHead(cleaned: string, headInject: string): string {
  const headMatch = matchOutsideComments(cleaned, /<head\b[^>]*>/i);
  const earlyTag = matchOutsideComments(cleaned, /<(?:script|style|title|textarea|noscript|xmp|iframe|noembed|noframes|plaintext|template|svg|math)\b/i);
  if (headMatch && (!earlyTag || headMatch.index < earlyTag.index)) {
    return cleaned.slice(0, headMatch.index + headMatch[0].length) + "\n" + headInject + cleaned.slice(headMatch.index + headMatch[0].length);
  }
  return `<!doctype html><html><head><meta charset="utf-8">${headInject}</head><body>${cleaned}</body></html>`;
}
