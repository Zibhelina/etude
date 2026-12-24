import { dayKey, parseDay, type Part } from "@/components/stats-charts";
import type { Stats, StatsDeck } from "@/lib/api";
import { fmtFixedPercent, fmtNumber, t } from "@/lib/i18n";

export type PhoneStatsRange = "7d" | "30d" | "1y" | "all";

/** The engine window on phones: ratings, verdicts and the heatmap cover this many weeks. */
export const WEEKS = 26;
/** Desktop reads a year, for the 52-week activity grid. */
export const YEAR = 365;
export const weeksOf = (s: Stats) => Math.round(s.window.days / 7);
export const pct = (v: number | null | undefined, digits = 0) => (v == null ? "—" : fmtFixedPercent(v, digits));
export const num = (n: number) => fmtNumber(Math.round(n));
/** Deck names often start with an ordering number ("3 Find it on the table"); the page shows the words. */
export const shortName = (deck: string) => deck.split("::").pop()!.replace(/^\d+\s+/, "") || deck.split("::").pop()!;
/** Escapes `\` and `"` inside a quoted `deck:"..."` Browse search clause. */
export const deckScopeQuery = (deck?: string) => (deck ? `deck:"${deck.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}" ` : "");

export const studyUrl = (deck?: string, extra = "") => (deck ? `/study?deck=${encodeURIComponent(deck)}${extra}` : `/study${extra ? `?${extra.slice(1)}` : ""}`);

// ------------------------------------------------------------------ derived numbers

export interface DeckRoll {
  deck: string;
  cards: number;
  new: number;
  learning: number;
  young: number;
  mature: number;
  seen: number;
  recall: number | null;
  due: number;
  scripted: number;
}

const rollsOf = new WeakMap<StatsDeck[], Map<string, DeckRoll>>();

/** Every deck's own rows added up into itself and each deck above it, in one pass per stats read. */
function rollAll(rows: StatsDeck[]): Map<string, DeckRoll> {
  const known = rollsOf.get(rows);
  if (known) return known;
  const rolls = new Map<string, DeckRoll>();
  const sums = new Map<string, number>();
  for (const r of rows) {
    for (let name = r.deck; ; name = name.slice(0, name.lastIndexOf("::"))) {
      let out = rolls.get(name);
      if (!out) rolls.set(name, out = emptyRoll(name));
      out.cards += r.cards;
      out.new += r.new;
      out.learning += r.learning;
      out.young += r.review - r.mature;
      out.mature += r.mature;
      out.seen += r.seen;
      out.due += r.due;
      out.scripted += r.scripted;
      if (r.recall != null) sums.set(name, (sums.get(name) ?? 0) + r.recall * r.seen);
      if (!name.includes("::")) break;
    }
  }
  for (const [name, out] of rolls) out.recall = out.seen ? (sums.get(name) ?? 0) / out.seen : null;
  rollsOf.set(rows, rolls);
  return rolls;
}

const emptyRoll = (deck: string): DeckRoll => ({ deck, cards: 0, new: 0, learning: 0, young: 0, mature: 0, seen: 0, recall: null, due: 0, scripted: 0 });
export const rollUp = (rows: StatsDeck[], name: string): DeckRoll => rollAll(rows).get(name) ?? emptyRoll(name);

export function derive(s: Stats) {
  const act = (d: { reviews: number; runs?: number }) => d.reviews + (d.runs ?? 0);
  const totalReviews = s.days.reduce((a, d) => a + d.reviews, 0);
  const totalAnswers = s.days.reduce((a, d) => a + act(d), 0);
  const totalMs = s.days.reduce((a, d) => a + d.ms, 0);
  const activeDays = s.days.filter((d) => act(d) > 0).length;
  const target = s.desiredRetention ?? 0.9;
  // Seconds per answer: today's pace once there are enough answers today, else the window's, else a guess.
  const perAnswer = s.today.reviews >= 10 && s.today.ms ? s.today.ms / s.today.reviews : totalAnswers >= 20 && totalMs ? totalMs / totalAnswers : 10_000;
  const minutes = (n: number) => Math.max(1, Math.round((n * perAnswer) / 60000));
  const byDay = new Map(s.days.map((d) => [d.day, d]));
  const end = parseDay(s.today.day);
  const back = (n: number) => {
    const d = new Date(end);
    d.setDate(d.getDate() - n);
    return dayKey(d);
  };
  const weekMs = Array.from({ length: 7 }, (_, i) => byDay.get(back(i))?.ms ?? 0).reduce((a, b) => a + b, 0);
  const hours = s.hours;
  const hourTotal = hours.reduce((a, h) => a + h.reviews, 0);
  const LATE = [21, 22, 23, 0, 1];
  const lateShare = hourTotal ? LATE.reduce((a, h) => a + hours[h].reviews, 0) / hourTotal : 0;
  const busiest = hours.reduce((a, b) => (b.reviews > a.reviews ? b : a), hours[0]);
  const totalRated = hours.reduce((a, h) => a + h.rated, 0);
  const eligible = totalRated >= 40 ? hours.filter((h) => h.rated >= Math.max(10, totalRated * 0.05)) : [];
  const sharpest = eligible.length ? eligible.reduce((a, b) => (b.passed / b.rated > a.passed / a.rated ? b : a)) : null;
  const rows = s.decks ?? [];
  return { act, totalReviews, totalAnswers, totalMs, activeDays, target, minutes, byDay, back, weekMs, hourTotal, lateShare, LATE, busiest, sharpest, rows };
}
export type D = ReturnType<typeof derive>;

// ------------------------------------------------------------------ the page

export type StatsTab = "overview" | "memory" | "drills" | "activity";

// ------------------------------------------------------------------ weak spots

/** The decks with their own studied cards, weakest first: the subdecks of the scope, or every deck. */
export function weakDecks(s: Stats, d: D, deck?: string) {
  const rows = d.rows.filter((r) => r.seen >= 3 && r.recall != null && r.deck !== deck);
  // A scope with no subdecks has only itself: weak spots go by tag then.
  return rows.map((r) => rollUp(d.rows, r.deck)).filter((r) => r.recall != null).sort((a, b) => a.recall! - b.recall! || b.seen - a.seen);
}

export function statesParts(x: { new: number; learning: number; young: number; mature: number }, browse?: (q: string) => void): Part[] {
  return [
    { key: "new", label: t("stats.state.new"), value: x.new, color: "var(--new)", hint: t("stats.state.newHint"), onPick: browse && (() => browse("is:new")) },
    { key: "learning", label: t("stats.state.learning"), value: x.learning, color: "var(--learn)", hint: t("stats.state.learningHint"), onPick: browse && (() => browse("is:learning")) },
    { key: "young", label: t("stats.state.young"), value: x.young, color: "color-mix(in oklab, var(--highlight) 55%, var(--card))", hint: t("stats.state.youngHint"), onPick: browse && (() => browse("is:review prop:stability<21")) },
    { key: "mature", label: t("stats.state.mature"), value: x.mature, color: "var(--highlight)", hint: t("stats.state.matureHint"), onPick: browse && (() => browse("is:review prop:stability>=21")) },
  ];
}

// ------------------------------------------------------------------ desktop

export const RANGES = { "7d": 7, "30d": 30, "1y": YEAR, all: 3660 } as const;
export type RangeKey = keyof typeof RANGES;
export const RANGE_KEYS = Object.keys(RANGES) as RangeKey[];
export type Answers = { reviews: number; runs?: number };
export const answersOf = (d?: Answers) => (d ? d.reviews + (d.runs ?? 0) : 0);

/** The days a range averages over. All time starts on the first study day. */
export function spanOf(s: Stats, range: RangeKey) {
  if (range !== "all") return RANGES[range];
  const first = s.days.find((x) => answersOf(x) > 0)?.day;
  return first ? Math.max(1, Math.round((parseDay(s.today.day).getTime() - parseDay(first).getTime()) / 86_400_000) + 1) : 1;
}
