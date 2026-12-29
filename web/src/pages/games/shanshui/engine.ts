// Shanshui session rules: Radical Forge, stroke writing, tone flight, scoring and the valley's awakening.
// A session is a mutable object owned by the caller. Every action updates it and returns what to play and show.

import { mulberry32 } from "../shared/daily.ts";
import { CHAPTERS, CURRICULUM_A } from "./curriculum-a.ts";
import { CURRICULUM_B } from "./curriculum-b.ts";
import { checkStroke, samplePointOnStroke } from "./strokes.ts";
import { checkToneGesture } from "./tones.ts";
import {
  AWAKENING_KEYS, createEmptyAwakening,
  type AudioEvent, type AwakeningKey, type ChapterId, type ChapterMeta, type EncounterPhase, type HanziEntry,
  type Point2D, type RadicalPart, type Selection, type StrokeCheckResult, type ToneCheckResult, type ToneId,
  type WorldAwakening, type WorldTriggerEvent,
} from "./types.ts";

export { CHAPTERS };
export const CURRICULUM: readonly HanziEntry[] = [...CURRICULUM_A, ...CURRICULUM_B];

const BY_ID: ReadonlyMap<string, HanziEntry> = new Map(CURRICULUM.map((e) => [e.id, e]));
const BY_CHAR: ReadonlyMap<string, HanziEntry> = new Map(CURRICULUM.map((e) => [e.char, e]));

/** Mistakes on one character that send it back for a recall pass. */
const WEAK_MISTAKES = 2;
/** Glow of an element once its first character is mastered; the rest fill the remainder. */
const FIRST_GLOW = 0.6;
const DAWN_TIME = 0.12;

export function chapterById(id: ChapterId): ChapterMeta {
  const chapter = CHAPTERS.find((c) => c.id === id);
  if (!chapter) throw new Error(`Unknown chapter: ${id}`);
  return chapter;
}

export function entriesForChapter(id: ChapterId): readonly HanziEntry[] {
  return CURRICULUM.filter((e) => e.chapter === id);
}

export function entryById(id: string): HanziEntry | undefined {
  return BY_ID.get(id);
}

export function entryByChar(char: string): HanziEntry | undefined {
  return BY_CHAR.get(char);
}

/**
 * With an active chapter, time moves from the previous chapter's hour to this one's as its characters are mastered.
 * Without one, it follows overall progress.
 */
export function computeAwakening(
  masteredIds: ReadonlySet<string>,
  activeChapter: ChapterId | null = null,
): WorldAwakening {
  const total = createEmptyAwakening().elements as Record<AwakeningKey, number>;
  const lit = { ...total };
  let mastered = 0;
  for (const entry of CURRICULUM) {
    total[entry.awaken]++;
    if (!masteredIds.has(entry.id)) continue;
    lit[entry.awaken]++;
    mastered++;
  }
  const elements = { ...lit };
  for (const key of AWAKENING_KEYS) {
    if (lit[key] === 0) continue;
    elements[key] = lit[key] >= total[key] ? 1 : FIRST_GLOW + (1 - FIRST_GLOW) * ((lit[key] - 1) / (total[key] - 1));
  }
  const overall = mastered / CURRICULUM.length;

  let from = DAWN_TIME;
  let to = 1;
  let progress = overall;
  if (activeChapter) {
    const chapter = chapterById(activeChapter);
    const entries = entriesForChapter(activeChapter);
    from = chapter.index > 0 ? CHAPTERS[chapter.index - 1].targetTimeOfDay : DAWN_TIME;
    to = chapter.targetTimeOfDay;
    progress = entries.filter((e) => masteredIds.has(e.id)).length / entries.length;
  }
  return { elements, overall, timeOfDay: from + (to - from) * progress };
}

function shuffle<T>(items: readonly T[], rng: () => number): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const asRoot = ({ char, pinyin, en, pt }: { char: string; pinyin: string; en: string; pt: string }): RadicalPart =>
  ({ char, pinyin, en, pt, role: "root" });

/**
 * Distinct tablets for the Radical Forge, or none for characters that skip it.
 * A repeated component (木 + 木) appears once and is picked twice.
 */
export function buildForgeChoices(entry: HanziEntry, seed: number): RadicalPart[] {
  if (!entry.components?.length) return [];
  const choices = new Map<string, RadicalPart>();
  for (const part of entry.components) if (!choices.has(part.char)) choices.set(part.char, part);
  const size = choices.size > 1 ? 5 : 4;
  const parts = [...choices.keys()];
  const rng = mulberry32(seed);

  // One look-alike of a real component makes the choice about shape, not only meaning.
  const lookAlikes = parts.flatMap((char) => entryByChar(char)?.lookAlike ?? []).map(asRoot);
  // The rest are simple characters the player has already met.
  const position = CURRICULUM.findIndex((e) => e.id === entry.id);
  const known = CURRICULUM.slice(0, Math.max(position, size + 1)).filter((e) => !e.components).map(asRoot);
  const distractors = [...shuffle(lookAlikes, rng).slice(0, 1), ...shuffle(known, rng)];
  for (const part of distractors) {
    if (choices.size >= size) break;
    if (part.char !== entry.char && !choices.has(part.char)) choices.set(part.char, part);
  }
  return shuffle([...choices.values()], rng);
}

export interface QueueItem {
  readonly entryId: string;
  /** A second, forge-free pass over a character that gave trouble. Hide the stroke guide here. */
  readonly revisit: boolean;
}

export interface CharacterStats {
  mistakes: number;
  hints: number;
  toneMisses: number;
  /** Best mean stroke accuracy over a whole character, in [0, 1]. */
  bestStrokeAccuracy: number;
  completions: number;
}

export interface ShanshuiSession {
  readonly selection: Selection;
  /** Characters of a study step, which replace the selection's own. */
  readonly customEntries: readonly HanziEntry[] | null;
  readonly strictStrokes: boolean;
  readonly coarse: boolean;
  /** The lesson's characters, then any revisits. Free play holds only the selected character. */
  queue: QueueItem[];
  queueIndex: number;
  phase: EncounterPhase;
  /** Component characters already placed in the forge, in pick order. */
  forged: string[];
  strokeIndex: number;
  /** Accuracy of each stroke accepted so far on the current character. */
  strokeAccuracies: number[];
  /** Stroke currently shown as a hint, or null. */
  hintStroke: number | null;
  /** Mistakes and hints on the current pass, which decide the combo. */
  slips: number;
  /** Characters completed in a row without a slip. */
  combo: number;
  score: number;
  mistakes: number;
  hints: number;
  /** Characters completed in this session, revisits included. */
  completed: number;
  readonly mastered: Set<string>;
  readonly stats: Record<string, CharacterStats>;
  finished: boolean;
}

export interface ActionOutcome {
  /** True when the action was correct and moved the session forward. */
  ok: boolean;
  audio: AudioEvent[];
  world: WorldTriggerEvent[];
  completedChar?: HanziEntry;
  completedChapter?: boolean;
  strokeResult?: StrokeCheckResult;
  toneResult?: ToneCheckResult;
  /** A stray tap on the tone pad: worth a cue, but not a mistake. */
  forgiven?: boolean;
}

const ignored = (): ActionOutcome => ({ ok: false, audio: [], world: [] });

function beginEncounter(session: ShanshuiSession): void {
  const item = session.queue[session.queueIndex];
  const entry = currentEntry(session);
  session.phase = entry?.components?.length && !item.revisit ? "forge" : "write";
  session.forged = [];
  session.strokeIndex = 0;
  session.strokeAccuracies = [];
  session.hintStroke = null;
  session.slips = 0;
}

export interface SessionOptions {
  /** Teach exactly these characters, in order. An empty list is ignored. */
  readonly customEntries?: readonly HanziEntry[];
  readonly strictStrokes?: boolean;
  readonly coarse?: boolean;
}

/** Free play, which wanders from character to character without an end. */
const isFreePlay = (session: ShanshuiSession): boolean => session.selection === "free" && !session.customEntries;

export function createSession(
  selection: Selection, alreadyMastered: readonly string[], opts: SessionOptions = {},
): ShanshuiSession {
  const mastered = new Set(alreadyMastered.filter((id) => BY_ID.has(id)));
  const customEntries = opts.customEntries?.length ? [...opts.customEntries] : null;
  const entries = customEntries ?? (selection === "free"
    ? [CURRICULUM.find((e) => !mastered.has(e.id)) ?? CURRICULUM[0]]
    : entriesForChapter(selection));
  const session: ShanshuiSession = {
    selection,
    customEntries,
    strictStrokes: opts.strictStrokes ?? false,
    coarse: opts.coarse ?? false,
    queue: entries.map((e) => ({ entryId: e.id, revisit: false })),
    queueIndex: 0,
    phase: "write",
    forged: [],
    strokeIndex: 0,
    strokeAccuracies: [],
    hintStroke: null,
    slips: 0,
    combo: 0,
    score: 0,
    mistakes: 0,
    hints: 0,
    completed: 0,
    mastered,
    stats: {},
    finished: false,
  };
  beginEncounter(session);
  return session;
}

export function currentEntry(session: ShanshuiSession): HanziEntry | null {
  if (session.finished) return null;
  const item = session.queue[session.queueIndex];
  if (!item) return null;
  return session.customEntries?.find((e) => e.id === item.entryId) ?? BY_ID.get(item.entryId) ?? null;
}

function statsFor(session: ShanshuiSession, id: string): CharacterStats {
  return session.stats[id] ??= { mistakes: 0, hints: 0, toneMisses: 0, bestStrokeAccuracy: 0, completions: 0 };
}

function recordMistake(session: ShanshuiSession, entry: HanziEntry): void {
  session.mistakes++;
  session.slips++;
  session.combo = 0;
  statsFor(session, entry.id).mistakes++;
}

/** Entry for the current character when the session is in `phase`, otherwise null. */
function entryInPhase(session: ShanshuiSession, phase: EncounterPhase): HanziEntry | null {
  return session.phase === phase ? currentEntry(session) : null;
}

/** True when a component is already in place as many times as the character needs it. */
export function isPartPlaced(entry: HanziEntry, forged: readonly string[], partChar: string): boolean {
  const count = (chars: readonly string[]) => chars.filter((c) => c === partChar).length;
  const needed = count((entry.components ?? []).map((c) => c.char));
  return needed > 0 && count(forged) >= needed;
}

/** Components may be placed in any order. Picking one that is already in place does nothing. */
export function submitForgePick(session: ShanshuiSession, partChar: string): ActionOutcome {
  const entry = entryInPhase(session, "forge");
  if (!entry?.components || isPartPlaced(entry, session.forged, partChar)) return ignored();

  const remaining = entry.components.map((c) => c.char);
  for (const char of session.forged) remaining.splice(remaining.indexOf(char), 1);
  if (!remaining.includes(partChar)) {
    recordMistake(session, entry);
    return { ok: false, audio: [{ kind: "forge-miss" }], world: [{ kind: "mist-ripple" }] };
  }

  session.forged.push(partChar);
  session.score += 40;
  const audio: AudioEvent[] = [{ kind: "forge-pick", step: session.forged.length }];
  if (remaining.length > 1) return { ok: true, audio, world: [] };

  session.phase = "write";
  audio.push({ kind: "forge-complete" });
  return { ok: true, audio, world: [{ kind: "forge-flash", char: entry.char }] };
}

export function submitStroke(session: ShanshuiSession, drawnPoints: readonly Point2D[]): ActionOutcome {
  const entry = entryInPhase(session, "write");
  if (!entry) return ignored();

  const strokeIndex = session.strokeIndex;
  const strokeResult = checkStroke(drawnPoints, entry.strokes[strokeIndex], { strict: session.strictStrokes, coarse: session.coarse });
  if (!strokeResult.accepted) {
    // A stray touch is not an attempt, so it costs nothing.
    if (strokeResult.reason !== "too-short") recordMistake(session, entry);
    return { ok: false, audio: [{ kind: "stroke-miss" }], world: [{ kind: "mist-ripple" }], strokeResult };
  }

  session.strokeAccuracies.push(strokeResult.accuracy);
  session.score += Math.round(100 * strokeResult.accuracy);
  session.strokeIndex++;
  session.hintStroke = null;
  if (session.strokeIndex >= entry.strokes.length) {
    const mean = session.strokeAccuracies.reduce((sum, a) => sum + a, 0) / session.strokeAccuracies.length;
    const stats = statsFor(session, entry.id);
    stats.bestStrokeAccuracy = Math.max(stats.bestStrokeAccuracy, mean);
    session.phase = "tone";
  }
  const end = samplePointOnStroke(entry.strokes[strokeIndex], 1);
  return {
    ok: true,
    audio: [{ kind: "stroke-ok", strokeIndex }],
    world: [{ kind: "stroke-spark", normX: end.x, normY: end.y }],
    strokeResult,
  };
}

/** Reveals the current stroke. Asking again for the same stroke is free. */
export function requestStrokeHint(session: ShanshuiSession): ActionOutcome {
  const entry = entryInPhase(session, "write");
  if (!entry) return ignored();
  if (session.hintStroke !== session.strokeIndex) {
    session.hintStroke = session.strokeIndex;
    session.hints++;
    session.slips++;
    session.combo = 0;
    statsFor(session, entry.id).hints++;
  }
  const start = samplePointOnStroke(entry.strokes[session.strokeIndex], 0);
  return { ok: true, audio: [{ kind: "ui-tap" }], world: [{ kind: "stroke-spark", normX: start.x, normY: start.y }] };
}

export function submitToneGesture(session: ShanshuiSession, points: readonly Point2D[]): ActionOutcome {
  const entry = entryInPhase(session, "tone");
  if (!entry || points.length === 0) return ignored();
  const toneResult = checkToneGesture(points, entry.tone);
  if (toneResult.detected === 5 && entry.tone !== 5) return { ...ignored(), toneResult, forgiven: true };
  return resolveTone(session, entry, toneResult);
}

export function submitToneKey(session: ShanshuiSession, tone: ToneId): ActionOutcome {
  const entry = entryInPhase(session, "tone");
  if (!entry) return ignored();
  return resolveTone(session, entry, { detected: tone, matches: tone === entry.tone, confidence: 1 });
}

function resolveTone(session: ShanshuiSession, entry: HanziEntry, toneResult: ToneCheckResult): ActionOutcome {
  if (!toneResult.matches) {
    recordMistake(session, entry);
    statsFor(session, entry.id).toneMisses++;
    return {
      ok: false,
      audio: [{ kind: "tone-miss" }],
      world: [{ kind: "tone-arc", tone: toneResult.detected, success: false }, { kind: "mist-ripple" }],
      toneResult,
    };
  }

  if (session.slips === 0) session.combo++;
  session.score += 150 + 25 * Math.min(session.combo, 8);
  session.completed++;
  session.mastered.add(entry.id);
  statsFor(session, entry.id).completions++;

  const intensity = computeAwakening(session.mastered).elements[entry.awaken];
  const outcome: ActionOutcome = {
    ok: true,
    audio: [
      { kind: "tone-ok", tone: entry.tone },
      { kind: "char-complete", combo: session.combo },
      { kind: "world-awaken", element: entry.awaken },
    ],
    world: [
      { kind: "tone-arc", tone: entry.tone, success: true },
      { kind: "talisman-launch", char: entry.char, awaken: entry.awaken },
      { kind: "awaken", element: entry.awaken, intensity },
    ],
    completedChar: entry,
    toneResult,
  };
  if (advance(session, entry)) {
    outcome.completedChapter = true;
    outcome.audio.push({ kind: "chapter-clear", stars: calculateStars(session) });
  }
  return outcome;
}

/** Moves to the next character. Returns true when that ends the chapter. */
function advance(session: ShanshuiSession, entry: HanziEntry): boolean {
  if (isFreePlay(session)) {
    const next = CURRICULUM[(CURRICULUM.indexOf(entry) + 1) % CURRICULUM.length];
    session.queue = [{ entryId: next.id, revisit: false }];
    beginEncounter(session);
    return false;
  }

  const { mistakes, hints } = statsFor(session, entry.id);
  const weak = mistakes >= WEAK_MISTAKES || hints > 0;
  if (weak && !session.queue[session.queueIndex].revisit) session.queue.push({ entryId: entry.id, revisit: true });

  session.queueIndex++;
  if (session.queueIndex >= session.queue.length) {
    session.finished = true;
    return true;
  }
  beginEncounter(session);
  return false;
}

/** Free play only: switches to any character and starts it from the beginning. */
export function selectFreeChar(session: ShanshuiSession, entryId: string): ActionOutcome {
  if (!isFreePlay(session) || !BY_ID.has(entryId)) return ignored();
  session.queue = [{ entryId, revisit: false }];
  session.queueIndex = 0;
  beginEncounter(session);
  return { ok: true, audio: [{ kind: "ui-tap" }], world: [] };
}

/** Three stars allow about one slip per three characters, two stars about three slips per two. */
export function calculateStars(session: ShanshuiSession): 1 | 2 | 3 {
  const characters = isFreePlay(session)
    ? Math.max(1, session.completed)
    : session.queue.filter((item) => !item.revisit).length;
  const slips = session.mistakes + session.hints;
  if (slips <= Math.floor(characters / 3)) return 3;
  return slips <= Math.floor(characters * 1.5) ? 2 : 1;
}
