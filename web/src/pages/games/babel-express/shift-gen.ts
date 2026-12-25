// Shift generation, deducibility solver, and pure run transitions for Babel Express.
// Every train is checked so its order can be worked out from the board alone, never by luck.

import { hashSeed, mulberry32, seededPick, seededShuffle, type Rng } from "../shared/daily.ts";
import { allUtterances, classOf, composeRoots, isGrammatical } from "./languages.ts";
import {
  MAX_STARS, SHIFT_TRAINS, SHIFT_VOCAB, TRIPLET,
  type ConceptId, type DispatchVerdict, type RunMode, type RunState, type Track, type TrainOrder, type TrainResult,
  type Utterance, type UtteranceKind,
} from "./types.ts";

const SHIFT_KINDS: readonly UtteranceKind[] = ["plain", "plain", "plain", "negated", "plain", "negated", "boss"];
const SHIFT_SECONDS: readonly number[] = [0, 100, 90, 85, 75, 70, 85];
const DISTRACTORS = 3;
const SEARCH_TRIES = 220;

export const sameUtterance = (a: Utterance, b: Utterance): boolean =>
  a.concepts.length === b.concepts.length && a.concepts.every((c, i) => c === b.concepts[i]);
const contains = (rows: readonly Utterance[], u: Utterance): boolean => rows.some((r) => sameUtterance(r, u));

/**
 * The words a careful player can pin down from announcements paired with pictures.
 * A word and its picture always appear in the same rows, so a unique set of rows settles it. Ties break by
 * elimination, or by sentence position once that position's word class has been observed.
 */
export function deducible(track: Track, rows: readonly Utterance[]): Set<ConceptId> {
  const signature = new Map<ConceptId, string>();
  const slotsOf = new Map<ConceptId, string[]>();
  rows.forEach((row, i) => row.concepts.forEach((c, pos) => {
    signature.set(c, `${signature.get(c) ?? ""}${i},`);
    slotsOf.set(c, [...(slotsOf.get(c) ?? []), `${row.kind}:${pos}`]);
  }));
  const groups = new Map<string, ConceptId[]>();
  for (const [c, sig] of signature) groups.set(sig, [...(groups.get(sig) ?? []), c]);

  const known = new Set<ConceptId>();
  const knownSlots = new Set<string>();
  const learn = (c: ConceptId): void => {
    known.add(c);
    for (const slot of slotsOf.get(c) ?? []) knownSlots.add(slot);
  };
  const placed = (c: ConceptId): boolean => (slotsOf.get(c) ?? []).some((s) => knownSlots.has(s));
  for (let changed = true; changed;) {
    changed = false;
    for (const group of groups.values()) {
      const open = group.filter((c) => !known.has(c));
      for (const c of open) {
        const rivals = open.filter((o) => o !== c && !known.has(o));
        const distinct = rivals.every((o) => classOf(track, o) !== classOf(track, c));
        if (rivals.length === 0 || (distinct && (placed(c) || rivals.every(placed)))) {
          learn(c);
          changed = true;
        }
      }
    }
  }
  return known;
}

/** Picks a vocabulary of exactly `size` words that contains a boss sentence and wastes no word. */
function pickVocabulary(track: Track, rng: Rng, size: number, keep: ReadonlySet<ConceptId>): Set<ConceptId> {
  if (size >= track.lexemes.length) return new Set(track.lexemes.map((l) => l.concept));
  const pool = [...allUtterances(track, "plain"), ...allUtterances(track, "negated")];
  const bosses = allUtterances(track, "boss");
  for (let attempt = 0; attempt < 400; attempt++) {
    const vocab = new Set<ConceptId>([...keep, ...seededPick(rng, bosses).concepts]);
    for (const u of seededShuffle(rng, pool)) {
      const fresh = u.concepts.filter((c) => !vocab.has(c));
      if (vocab.size + fresh.length <= size) for (const c of fresh) vocab.add(c);
      if (vocab.size === size) break;
    }
    const plain = pool.filter((u) => u.kind === "plain" && u.concepts.every((c) => vocab.has(c)));
    const classes = [...vocab].map((c) => classOf(track, c));
    const balanced = classes.filter((c) => c === "modifier").length >= 3 && classes.filter((c) => c === "thing").length >= 3
      && classes.filter((c) => c === "action").length >= 2;
    if (vocab.size === size && balanced && plain.length >= 10) return vocab;
  }
  throw new Error(`No ${size}-word vocabulary for ${track.id}`);
}

/** Produces trains one at a time so a shift and an endless run share the same generator. */
export class TrainDispatcher {
  private readonly track: Track;
  private readonly mode: RunMode;
  private readonly rng: Rng;
  private vocab: Set<ConceptId>;
  private rows: Utterance[] = [];
  private requests: Utterance[] = [];
  private count = 0;
  private pools = new Map<UtteranceKind, Utterance[]>();

  constructor(track: Track, mode: RunMode, seed: number) {
    this.track = track;
    this.mode = mode;
    this.rng = mulberry32(hashSeed(`babel-shift:${track.id}:${mode}:${seed >>> 0}`));
    this.vocab = pickVocabulary(track, this.rng, SHIFT_VOCAB, new Set());
  }

  private pool(kind: UtteranceKind): Utterance[] {
    let pool = this.pools.get(kind);
    if (!pool) this.pools.set(kind, (pool = allUtterances(this.track, kind).filter((u) => u.concepts.every((c) => this.vocab.has(c)))));
    return pool;
  }

  next(): TrainOrder {
    const index = this.count++;
    if (this.mode === "endless" && index === SHIFT_TRAINS) {
      this.vocab = new Set(this.track.lexemes.map((l) => l.concept));
      this.pools.clear();
    }
    const slot = index < SHIFT_TRAINS ? index : 1 + ((index - SHIFT_TRAINS) % (SHIFT_TRAINS - 1));
    const wanted = SHIFT_KINDS[slot];
    const kind: UtteranceKind = this.track.grammar[wanted] ? wanted : "plain";
    const { request, evidence } = this.search(kind);
    this.rows.push(...evidence, request);
    this.requests.push(request);
    return {
      index, request, evidence, bank: this.fillBank(request), boss: kind === "boss",
      seconds: index < SHIFT_TRAINS ? SHIFT_SECONDS[index] : Math.max(35, 72 - 2 * (index - SHIFT_TRAINS)),
    };
  }

  private search(kind: UtteranceKind): { request: Utterance; evidence: Utterance[] } {
    const { rng, track } = this;
    const unused = this.pool(kind).filter((u) => !contains(this.rows, u));
    const fresh = unused.length > 0 ? unused : this.pool(kind).filter((u) => !contains(this.requests.slice(-3), u));
    const announcements = [...this.pool("plain"), ...this.pool("negated")];
    const heard = new Set(this.rows.flatMap((r) => r.concepts));
    const unheard = announcements.filter((u) => !contains(this.rows, u));
    // More rows never hide a word, so once the whole vocabulary is settled any draw is fair.
    const settled = deducible(track, this.rows).size === this.vocab.size;
    let best: { request: Utterance; evidence: Utterance[]; value: number } | null = null;
    for (let attempt = 0; attempt < SEARCH_TRIES; attempt++) {
      const request = seededPick(rng, fresh);
      const evidence = [] as Utterance[];
      for (let i = 0; i < 12 && evidence.length < 3 && unheard.length > 0; i++) {
        const u = seededPick(rng, unheard);
        if (!sameUtterance(u, request) && !contains(evidence, u)) evidence.push(u);
      }
      while (evidence.length < 3) {
        const u = seededPick(rng, announcements);
        if (!sameUtterance(u, request) && !contains(evidence, u)) evidence.push(u);
      }
      if (settled) return { request, evidence };
      const all = [...this.rows, ...evidence];
      const solved = deducible(track, all);
      if (!request.concepts.every((c) => solved.has(c))) continue;
      const news = new Set(evidence.flatMap((e) => e.concepts).filter((c) => !heard.has(c))).size;
      const value = solved.size * 2 + news;
      if (!best || value > best.value) best = { request, evidence, value };
    }
    if (!best) throw new Error(`No deducible ${kind} train for ${track.id}`);
    return best;
  }

  private fillBank(request: Utterance): ConceptId[] {
    const { rng, track } = this;
    const heard = new Set(this.rows.flatMap((r) => r.concepts));
    const spare = seededShuffle(rng, [...heard].filter((c) => !request.concepts.includes(c)));
    const picks: ConceptId[] = [];
    // One plausible stand-in per word class first, so reading the grammar alone is never enough.
    for (const c of seededShuffle(rng, request.concepts)) {
      const twin = spare.find((s) => !picks.includes(s) && classOf(track, s) === classOf(track, c));
      if (twin && picks.length < DISTRACTORS) picks.push(twin);
    }
    for (const s of spare) if (picks.length < DISTRACTORS && !picks.includes(s)) picks.push(s);
    return seededShuffle(rng, [...request.concepts, ...picks]);
  }
}

export function buildShift(track: Track, seed: number): TrainOrder[] {
  const dispatcher = new TrainDispatcher(track, "daily", seed);
  return Array.from({ length: SHIFT_TRAINS }, () => dispatcher.next());
}

/** Judges a gantry line: exact match, broken word order, or a grammatical sentence about something else. */
export function judgeDispatch(track: Track, request: Utterance, placed: readonly ConceptId[]): DispatchVerdict {
  if (placed.length === request.concepts.length && placed.every((c, i) => c === request.concepts[i])) return "ok";
  return isGrammatical(track, placed) ? "meaning" : "syntax";
}

/** The finished compound inside a root announcement, for the arrival caption. */
export function compoundOf(track: Track, u: Utterance): string | null {
  return track.id === "roots" ? composeRoots(u.concepts.filter((c) => classOf(track, c) !== "action")) : null;
}

// ── Run state ───────────────────────────────────────────────────────────────

export function startRun(mode: RunMode, trains: readonly TrainOrder[]): RunState {
  return {
    mode, trains, index: 0, attempts: 0, stars: MAX_STARS, score: 0, combo: 0, bestCombo: 0, crashes: 0,
    results: [], sightings: [...trains[0].evidence], pencil: {}, tray: [], verified: [], triplets: 0, rejected: 0, over: false,
  };
}

export const currentTrain = (run: RunState): TrainOrder => run.trains[run.index];

/** Pencils a guess and slides the word under the stamp, pushing out the oldest of three. */
export function pencilWord(run: RunState, word: ConceptId, guess: ConceptId): RunState {
  if (run.verified.includes(word) || run.verified.includes(guess)) return run;
  const pencil: Partial<Record<ConceptId, ConceptId>> = {};
  // One picture belongs to one word: moving a guess lifts it from wherever it was.
  for (const [key, value] of Object.entries(run.pencil) as [ConceptId, ConceptId][]) if (value !== guess) pencil[key] = value;
  pencil[word] = guess;
  const tray = [...run.tray.filter((x) => x !== word && pencil[x]), word].slice(-TRIPLET);
  return { ...run, pencil, tray };
}

export function erasePencil(run: RunState, word: ConceptId): RunState {
  const pencil = { ...run.pencil };
  delete pencil[word];
  return { ...run, pencil, tray: run.tray.filter((x) => x !== word) };
}

/** Moves an already pencilled word in or out of the three stamp slots. */
export function toggleTray(run: RunState, word: ConceptId): RunState {
  if (run.tray.includes(word)) return { ...run, tray: run.tray.filter((x) => x !== word) };
  if (!run.pencil[word] || run.verified.includes(word)) return run;
  return { ...run, tray: [...run.tray, word].slice(-TRIPLET) };
}

export type StampVerdict = "verified" | "rejected" | "incomplete";

/** All three or nothing. A rejected stamp never says which guess, or how many, were wrong. */
export function stampTriplet(run: RunState): { run: RunState; verdict: StampVerdict } {
  const words = run.tray;
  if (words.length !== TRIPLET || new Set(words).size !== TRIPLET || words.some((x) => !run.pencil[x] || run.verified.includes(x))) {
    return { run, verdict: "incomplete" };
  }
  if (!words.every((x) => run.pencil[x] === x)) {
    return { run: { ...run, rejected: run.rejected + 1, score: Math.max(0, run.score - 40) }, verdict: "rejected" };
  }
  const pencil = { ...run.pencil };
  for (const x of words) delete pencil[x];
  return {
    run: { ...run, pencil, tray: [], verified: [...run.verified, ...words], triplets: run.triplets + 1, score: run.score + 200 },
    verdict: "verified",
  };
}

export function trainPoints(train: TrainOrder, attempts: number, combo: number, timeLeft: number): number {
  const base = train.boss ? 300 : 100;
  if (attempts > 0) return Math.round(base * 0.5);
  const fraction = Math.max(0, Math.min(1, Number.isFinite(timeLeft) ? timeLeft : 0));
  return Math.round(base * (1 + 0.25 * Math.min(8, combo)) + 50 * fraction);
}

/** Closes the current train and hears its correct announcement, which joins the notebook's sightings. */
function finishTrain(run: RunState, result: TrainResult): RunState {
  const train = currentTrain(run);
  const results = [...run.results, result];
  const over = run.mode === "daily" ? results.length >= run.trains.length : run.stars <= 0;
  const sightings = contains(run.sightings, train.request) ? run.sightings : [...run.sightings, train.request];
  return { ...run, results, sightings, over };
}

/** Records a clean pass. `timeLeft` is the remaining fraction of the departure clock. */
export function routeTrain(run: RunState, timeLeft: number): { run: RunState; points: number } {
  const points = trainPoints(currentTrain(run), run.attempts, run.combo, timeLeft);
  const combo = run.attempts === 0 ? run.combo + 1 : 1;
  const next = { ...run, score: run.score + points, combo, bestCombo: Math.max(run.bestCombo, combo) };
  return { run: finishTrain(next, run.attempts === 0 ? "clean" : "retry"), points };
}

/** Costs a star. The first miss lets you retry the same train; the second diverts it. */
export function crashTrain(run: RunState): RunState {
  const next = { ...run, crashes: run.crashes + 1, combo: 0, stars: Math.max(0, run.stars - 1), attempts: run.attempts + 1 };
  const outOfStars = next.mode === "endless" && next.stars <= 0;
  return next.attempts >= 2 || outOfStars ? finishTrain(next, "lost") : next;
}

/** Whether the current train has been closed, by routing or diversion. */
export const trainClosed = (run: RunState): boolean => run.results.length > run.index;

/** Rolls the next train in. `supply` provides endless trains on demand. */
export function advanceTrain(run: RunState, supply?: () => TrainOrder): RunState {
  if (run.over || !trainClosed(run)) return run;
  const index = run.index + 1;
  const trains = index < run.trains.length ? run.trains : supply ? [...run.trains, supply()] : run.trains;
  if (index >= trains.length) return { ...run, over: true };
  const fresh = trains[index].evidence.filter((e) => !contains(run.sightings, e));
  return { ...run, trains, index, attempts: 0, sightings: [...run.sightings, ...fresh] };
}

export type ShiftGrade = "S+" | "S" | "A" | "B" | "C";

/** S+ needs a spotless shift with every heard word verified. */
export function gradeShift(run: RunState): ShiftGrade {
  const total = Math.max(1, run.results.length);
  const routed = run.results.filter((r) => r !== "lost").length / total;
  const clean = run.results.filter((r) => r === "clean").length / total;
  if (run.mode === "endless") {
    const n = run.results.filter((r) => r !== "lost").length;
    return n >= 20 ? "S+" : n >= 14 ? "S" : n >= 9 ? "A" : n >= 4 ? "B" : "C";
  }
  if (clean === 1 && run.triplets >= SHIFT_VOCAB / TRIPLET) return "S+";
  if (clean === 1) return "S";
  if (routed === 1 && clean >= 0.6) return "A";
  return routed >= 0.6 ? "B" : "C";
}

/** End-of-shift bonus for stars still pinned to the board. */
export const starBonus = (run: RunState): number => (run.mode === "daily" ? run.stars * 100 : 0);

/** Spoiler-free stamp grid: one row of trains, one row of verified triplets. */
export function manifestRows(run: RunState): string[] {
  const marks: Record<TrainResult, string> = { clean: "■", retry: "▣", lost: "□" };
  const cells = run.results.map((r) => marks[r]);
  const rows: string[] = [];
  for (let i = 0; i < cells.length; i += SHIFT_TRAINS) rows.push(cells.slice(i, i + SHIFT_TRAINS).join(""));
  if (run.triplets > 0) rows.push("◆".repeat(Math.min(SHIFT_TRAINS, run.triplets)));
  return rows.slice(0, 6);
}
