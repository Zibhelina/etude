

export const PAGE = 200;
export const REFRESH_BATCH = 1000;

export const DAY = 86_400_000;

/** Plain-word filters; each adds one term of the search language. */
export const CHIPS = [
  ["due", "editor.filter.due", "is:due"],
  ["new", "editor.filter.new", "is:new"],
  ["learning", "editor.filter.learning", "is:learning"],
  ["missed", "editor.filter.oftenMissed", "prop:lapses>=2"],
  ["today", "editor.filter.missedToday", "rated:1:1"],
  ["suspended", "editor.filter.suspended", "is:suspended"],
] as const;

/** A flag is a plain tag, so it syncs, exports and searches like any other (tag:flagged). */
export const FLAG = "flagged";
// These say where a card is in its life, so on desktop they widen each other; the rest narrow.
export const STAGES = new Set(["due", "new", "learning"]);
const FLAGGED = ["flagged", "editor.filter.flagged", "tag:flagged"] as const;
export const FILTERS = [...CHIPS, FLAGGED];
const chip = (key: string) => FILTERS.find(([k]) => k === key)!;
// The phone rail leads with the everyday filters and ends with the rarer ones.
export const RAIL_LEAD = ["due", "new", "flagged", "suspended"].map(chip);
export const RAIL_TAIL = ["learning", "missed", "today"].map(chip);
// Deck and type share the prompt's byline. Their sort orders are also in the menu.
export const DESCENDING = new Set(["lapses", "difficulty", "updated"]);

export const quote = (s: string) => (!s || /[\s()"\\]/.test(s) ? `"${s.replace(/([\\"])/g, "\\$1")}"` : s);

/** The words a search looks for in card text (not field:value terms), for highlighting. */
export function searchWords(q: string): string[] {
  const out: string[] = [];
  q.replace(/(-?\S+?:"(?:\\["\\]|[^"])*"|-?"(?:\\["\\]|[^"])*"|\S+)/g, (m) => (out.push(m), m));
  return out
    .filter((t) => !t.startsWith("-") && t !== "OR" && t !== "or" && !/^[a-z]+:/i.test(t))
    .map((t) => t.replace(/^\(+|\)+$/g, "").replace(/^"|"$/g, "").replace(/\\(["\\])/g, "$1").replace(/\*/g, ""))
    .filter((t) => t.length > 1);
}

// FSRS-6: recall t days after a review for stability S. Decay is a trained weight per deck, 0.1542 by default.
export const recallAt = (days: number, S: number, decay: number) => (1 + ((0.9 ** (-1 / decay) - 1) * days) / S) ** -decay;

/** The item doesn't carry its deck's decay, but today's recall pins it down. */
export function decayOf(S: number, elapsed: number, recall: number) {
  if (elapsed < 0.05 || Math.abs(elapsed - S) / S < 0.02 || recall <= 0 || recall >= 1) return 0.1542;
  let lo = 0.05, hi = 1.5;
  const off = (d: number) => recallAt(elapsed, S, d) - recall;
  if (off(lo) * off(hi) > 0) return 0.1542;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (off(lo) * off(mid) <= 0) hi = mid; else lo = mid;
  }
  return (lo + hi) / 2;
}
