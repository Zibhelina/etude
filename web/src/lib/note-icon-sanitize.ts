// Pure validation & sanitization helpers for note and deck emoji/symbol icons.
// Re-exports the canonical validator from `src/core/errors.ts` so frontend and backend stay in 100% parity.
import { isValidEmojiIcon } from "../../../src/core/errors.ts";

export { isValidEmojiIcon };

/**
 * Returns the trimmed emoji string when `raw` is a valid bare emoji/symbol icon, or `null`
 * for unrecognized strings (e.g. plain words like "megaphone", empty values, or prefixed tokens).
 */
export function sanitizeBareNoteIcon(raw: string | null | undefined): string | null {
  if (typeof raw !== "string") return null;
  const s = raw.trim();
  if (!s || s === "none" || s === "default" || /^(art|emoji|media):/.test(s)) return null;
  return isValidEmojiIcon(s) ? s : null;
}
