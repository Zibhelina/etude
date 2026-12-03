// Dev-only pseudolocalization (en-XA): accents Latin letters, pads length by ~35% and wraps
// strings in brackets so hardcoded English text and cramped layouts stand out immediately.

const ACCENT_MAP: Record<string, string> = {
  a: "å", b: "ƀ", c: "ç", d: "ð", e: "é", f: "ƒ", g: "ĝ", h: "ĥ",
  i: "î", j: "ĵ", k: "ķ", l: "ĺ", m: "ɱ", n: "ñ", o: "ö", p: "þ",
  q: "ǫ", r: "ŕ", s: "š", t: "ţ", u: "û", v: "ṽ", w: "ŵ", x: "ẋ",
  y: "ý", z: "ž",
  A: "Å", B: "Ƀ", C: "Ç", D: "Ð", E: "É", F: "Ƒ", G: "Ĝ", H: "Ĥ",
  I: "Î", J: "Ĵ", K: "Ķ", L: "Ĺ", M: "Ɱ", N: "Ñ", O: "Ö", P: "Þ",
  Q: "Ǫ", R: "Ŕ", S: "Š", T: "Ţ", U: "Û", V: "Ṽ", W: "Ŵ", X: "Ẋ",
  Y: "Ý", Z: "Ž",
};

// Matches placeholders ({name}), HTML tags (<...>), HTML entities (&amp;) and URLs so they stay intact.
const PRESERVE = /(\{[A-Za-z0-9_]+\}|<[^>]+>|&[A-Za-z0-9#]+;|https?:\/\/\S+)/g;

function accentChunk(text: string): string {
  let out = "";
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    out += ACCENT_MAP[ch] ?? ch;
  }
  return out;
}

/**
 * Pseudolocalizes a single template string while preserving `{variables}` and HTML tags.
 * Example: `"Show answer"` -> `"[Šĥöŵ åñšŵéŕ ~~~~]"`.
 */
export function pseudolocalize(text: string): string {
  if (!text) return text;
  let visibleChars = 0;
  let result = "";
  let last = 0;
  PRESERVE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = PRESERVE.exec(text)) !== null) {
    if (match.index > last) {
      const part = text.slice(last, match.index);
      visibleChars += part.length;
      result += accentChunk(part);
    }
    result += match[0];
    last = match.index + match[0].length;
  }
  if (last < text.length) {
    const tail = text.slice(last);
    visibleChars += tail.length;
    result += accentChunk(tail);
  }
  const padCount = visibleChars > 0 ? Math.max(2, Math.ceil(visibleChars * 0.35)) : 0;
  const pad = padCount > 0 ? ` ${"~".repeat(padCount)}` : "";
  return `[${result}${pad}]`;
}
