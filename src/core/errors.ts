/** Shared core error and lightweight value validators kept in a leaf module to prevent cycles. */

export class EtudeError extends Error {
  status: number;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

const iconGraphemeSegmenter =
  typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
    ? new Intl.Segmenter("en", { granularity: "grapheme" })
    : null;

function graphemeCount(s: string): number {
  if (iconGraphemeSegmenter) {
    let n = 0;
    for (const _ of iconGraphemeSegmenter.segment(s)) {
      if (++n > 1) return n;
    }
    return n;
  }
  return [...s].length <= 2 ? 1 : 2;
}

/**
 * True when `raw` is a single emoji (including ZWJ sequences, skin tones, flags, and keycaps)
 * or a single short non-alphanumeric Unicode symbol (e.g. ★, ✦, ✓).
 * Rejects plain ASCII words like "megaphone", multi-character text, whitespace, and markup.
 */
export function isValidEmojiIcon(raw: string | null | undefined): boolean {
  if (typeof raw !== "string") return false;
  const s = raw.trim();
  if (!s || [...s].length > 12 || /[\s<>"'`:]/.test(s)) return false;
  if (graphemeCount(s) !== 1) return false;
  // Keycap emoji sequences: 0-9, #, * followed by optional VS16 + Combining Enclosing Keycap.
  if (/^[0-9#*]\uFE0F?\u20E3$/u.test(s)) return true;
  // Single Unicode symbol (e.g. ★, ✦, ⚡, ✓) with optional text/emoji variation selector.
  if (/^\p{Symbol}[\uFE0E\uFE0F]?$/u.test(s)) return true;
  // Emoji pictographs and regional indicator flag pairs; exempt Extended_Pictographic (e.g. U+2139 ℹ️,
  // the sole Extended_Pictographic codepoint in General Category Ll) and regional indicators from \p{L}/\p{N} rejection.
  const nonPictographic = s.replace(/[\u{1F1E6}-\u{1F1FF}]/gu, "").replace(/\p{Extended_Pictographic}/gu, "");
  return (/\p{Extended_Pictographic}|\p{Regional_Indicator}/u.test(s)) && !/[\p{L}\p{N}]/u.test(nonPictographic);
}

/**
 * A deck icon as stored: `art:<id>`, `emoji:<emoji>`, `media:files/<sha256>.<ext>` (an image in the collection's media),
 * `none` (no badge at all), or null (the default: the count rings). Empty or "default" clears it to null.
 */
export function deckIcon(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  const s = String(v).trim();
  if (!s || s === "default") return null;
  if (s === "none") return "none";
  if (/^art:[a-z0-9][a-z0-9-]{0,39}$/.test(s)) return s;
  if (/^media:files\/[0-9a-f]{64}\.(?:png|jpg|gif|webp|avif|svg|bmp)$/.test(s)) return s;
  const m = /^emoji:(.+)$/su.exec(s);
  if (m && !/^\s/.test(m[1]) && isValidEmojiIcon(m[1])) return `emoji:${m[1]}`;
  throw new EtudeError(`deck icon must be default, none, art:<id>, emoji:<emoji> or media:files/<image>, got "${s.slice(0, 40)}"`);
}
