// Shanshui action modes: Demon Seal (妖), Listening Scribe (听) and Lantern Riddles (灯), plus the six chapter biomes.
// Like engine.ts, sessions are mutable objects owned by the caller. `step*` advances time, the other actions return
// what to play and show. All randomness comes from the session seed.

import { mulberry32, seededPick, seededShuffle, type Rng } from "../shared/daily.ts";
import { CURRICULUM, entriesForChapter } from "./engine.ts";
import { DIFFICULTY_TUNING, type DifficultyTier, type DifficultyTuning } from "./srs.ts";
import { checkStroke, samplePointOnStroke } from "./strokes.ts";
import {
  createEmptyAwakening,
  type AudioEvent, type AwakeningKey, type ChapterId, type HanziEntry, type Point2D, type StrokeCheckResult,
  type ToneId, type WorldAwakening, type WorldTriggerEvent,
} from "./types.ts";

export type GameMode = "journey" | "demons" | "listen" | "lanterns";
export type BiomeId = ChapterId;

export interface BiomePreset {
  readonly id: BiomeId;
  readonly hanzi: string;
  readonly en: string;
  readonly pt: string;
  readonly awakening: WorldAwakening;
}

// == Biomes ==

/** Landforms stay faintly inked in biomes that do not feature them, so no scene loses its horizon. */
const LANDFORMS = { mountains: 0.6, river: 0.5 };

function scene(
  timeOfDay: number, overall: number, elements: Partial<Record<AwakeningKey, number>>,
): WorldAwakening {
  return { elements: { ...createEmptyAwakening().elements, ...LANDFORMS, ...elements }, overall, timeOfDay };
}

export const BIOME_PRESETS: Readonly<Record<BiomeId, BiomePreset>> = {
  dawn: {
    id: "dawn", hanzi: "晨雾", en: "Misty Sunrise", pt: "Alvorada na Névoa",
    awakening: scene(0.24, 0.35, { sun: 0.72, mountains: 1, river: 0.85, koi: 0.5 }),
  },
  grove: {
    id: "grove", hanzi: "竹林", en: "Bamboo Grove", pt: "Bosque de Bambu",
    awakening: scene(0.44, 0.5, { bamboo: 1, braziers: 1, blossoms: 0.75, sun: 0.85, wind: 0.45 }),
  },
  bond: {
    id: "bond", hanzi: "月桥", en: "Moon Bridge & Koi Pond", pt: "Ponte da Lua e Lago das Carpas",
    awakening: scene(0.52, 0.6, { bridgeGlow: 1, koi: 1, blossoms: 1, river: 1, sun: 0.9 }),
  },
  sky: {
    id: "sky", hanzi: "雷瀑", en: "Storm over the Falls", pt: "Tempestade na Cachoeira",
    awakening: scene(0.72, 0.45, { rain: 0.92, wind: 0.85, mountains: 1, river: 1, lanterns: 0.65 }),
  },
  echo: {
    id: "echo", hanzi: "灯会", en: "Night Lantern Festival", pt: "Festival Noturno das Lanternas",
    awakening: scene(0.94, 0.8, { moon: 0.9, lanterns: 1, skyLanterns: 1, braziers: 1, bridgeGlow: 0.85 }),
  },
  verse: {
    id: "verse", hanzi: "仙峰", en: "Celestial Peak", pt: "Pico Celestial",
    awakening: scene(0.86, 1, {
      moon: 1, cranes: 1, skyLanterns: 0.8, snow: 0.55, lanterns: 1, blossoms: 0.8,
    }),
  },
};

// == Shared rules ==

/** Characters dealt before one may come up again. */
const REPEAT_GAP = 3;

const clamp = (n: number, min: number, max: number): number => Math.min(max, Math.max(min, n));
const poolFor = (scope: ChapterId | "all"): readonly HanziEntry[] =>
  scope === "all" ? CURRICULUM : entriesForChapter(scope);
const validStep = (dt: number): boolean => Number.isFinite(dt) && dt > 0;
const starsFor = (hearts: number): number => clamp(hearts, 1, 3);

/** Independent random stream for the nth unit of a run, so sessions stay plain data. */
const rngFor = (seed: number, n: number): Rng => mulberry32((seed ^ Math.imul(n, 0x9e3779b1)) >>> 0);

/** Deals `count` characters, using the whole pool before repeating any. */
function deal(pool: readonly HanziEntry[], count: number, rng: Rng): HanziEntry[] {
  const out: HanziEntry[] = [];
  while (out.length < count) {
    const recent = out.slice(-REPEAT_GAP);
    const round = seededShuffle(rng, pool);
    out.push(...round.filter((e) => !recent.includes(e)), ...round.filter((e) => recent.includes(e)));
  }
  return out.slice(0, count);
}

export interface ModeOptions {
  /** Defaults to "steady". */
  readonly difficulty?: DifficultyTier;
  /** Ask only for these characters instead of the scope's. An empty list is ignored. */
  readonly entries?: readonly HanziEntry[];
  /** Demons (boss included), lanterns or words in the run. Words round up to whole letters. */
  readonly targetTotal?: number;
  readonly coarse?: boolean;
}

interface Run {
  scope: ChapterId | "all";
  difficulty: DifficultyTier;
  readonly coarse: boolean;
  /** Every character the run may ask for. */
  pool: readonly HanziEntry[];
  queue: HanziEntry[];
  hearts: number;
  maxHearts: number;
  score: number;
  finished: boolean;
  won: boolean;
}

interface Writing {
  strokeIndex: number;
  /** Stroke currently shown as a hint, or null. */
  hintStroke: number | null;
  score: number;
  /** Characters completed in a row without a wrong stroke or a hint. */
  combo: number;
}

const tuningOf = (run: { readonly difficulty: DifficultyTier }): DifficultyTuning => DIFFICULTY_TUNING[run.difficulty];
const targetOf = (opts: ModeOptions, fallback: number): number => Math.max(1, Math.floor(opts.targetTotal || fallback));

function newRun(scope: ChapterId | "all", length: number, seed: number, opts: ModeOptions): Run {
  const difficulty = opts.difficulty ?? "steady";
  const pool = opts.entries?.length ? [...opts.entries] : poolFor(scope);
  const { hearts } = DIFFICULTY_TUNING[difficulty];
  return {
    scope, difficulty, coarse: opts.coarse ?? false, pool, queue: deal(pool, length, rngFor(seed, 0)),
    hearts, maxHearts: hearts, score: 0, finished: false, won: false,
  };
}

interface Outcome {
  /** True when the action was correct or took effect. */
  ok: boolean;
  audio: AudioEvent[];
  world: WorldTriggerEvent[];
  finished?: boolean;
}

interface StrokeOutcome extends Outcome {
  strokeResult: StrokeCheckResult;
}

const ignored = (): Outcome => ({ ok: false, audio: [], world: [] });

function missStroke(writing: Writing, strokeResult: StrokeCheckResult): StrokeOutcome {
  // A stray touch is not an attempt, so it costs nothing.
  if (strokeResult.reason !== "too-short") writing.combo = 0;
  return { ok: false, audio: [{ kind: "stroke-miss" }], world: [{ kind: "mist-ripple" }], strokeResult };
}

function acceptStroke(writing: Writing, entry: HanziEntry, strokeResult: StrokeCheckResult): StrokeOutcome {
  const strokeIndex = writing.strokeIndex++;
  writing.hintStroke = null;
  writing.score += Math.round(50 * strokeResult.accuracy);
  const end = samplePointOnStroke(entry.strokes[strokeIndex], 1);
  return {
    ok: true,
    audio: [{ kind: "stroke-ok", strokeIndex }],
    world: [{ kind: "stroke-spark", normX: end.x, normY: end.y }],
    strokeResult,
  };
}

/** Marks the current stroke as revealed. A hint ends the combo. */
function revealStroke(writing: Writing): void {
  writing.hintStroke = writing.strokeIndex;
  writing.combo = 0;
}

// == Demon Seal ==

export type DemonKind = "imp" | "elite" | "boss";

export interface DemonUnit {
  id: number;
  kind: DemonKind;
  lane: 0 | 1 | 2;
  /** 0 at the treeline, 1 at the pavilion. */
  progress: number;
  /** Progress per second. */
  speed: number;
  /** One seal per character; `promptIndex` is the next to write. */
  prompts: HanziEntry[];
  promptIndex: number;
  /** Seconds left without moving. */
  stunned: number;
  /** Seconds left of the recoil animation. */
  flinch: number;
}

export interface DemonActionOutcome extends Outcome {
  sealedDemon?: DemonUnit;
  struckDemon?: DemonUnit;
  thunderCast?: boolean;
  damaged?: boolean;
  strokeResult?: StrokeCheckResult;
  speakText?: string;
  speakTone?: ToneId;
}

export interface DemonSession extends Run, Writing {
  demons: DemonUnit[];
  /** Imps and elites still to come carry the characters from here on. */
  queuePos: number;
  qi: number;
  maxQi: number;
  bestCombo: number;
  sealed: number;
  /** Demons to seal in the whole run, boss included. */
  targetTotal: number;
  bossSpawned: boolean;
  bossDefeated: boolean;
  lockedDemonId: number | null;
  spawnCooldown: number;
  elapsed: number;
  nextId: number;
  seed: number;
}

const REGULAR_DEMONS = 8;
const ELITE_SEALS = 2;
/** Relative to the tier's base speed. Whoever carries more seals walks slower. */
const DEMON_PACE: Readonly<Record<DemonKind, number>> = { imp: 1, elite: 0.75, boss: 0.6 };
const SEAL_SCORE: Readonly<Record<DemonKind, number>> = { imp: 100, elite: 150, boss: 250 };
/** Longest wait once the field is empty. */
const EMPTY_FIELD_GAP = 1;
const LANES = [0, 1, 2] as const;
const FLINCH_SECONDS = 0.45;
/** Ground a demon loses when one of its seals pops but it survives. */
const STRIKE_KNOCKBACK = 0.12;
/** The boss falls back this far after taking a flame instead of leaving the field. */
const BOSS_RETREAT = 0.5;
const THUNDER_STUN = 3.5;
const THUNDER_KNOCKBACK = 0.35;

export function createDemonSession(scope: ChapterId | "all", seed: number, opts: ModeOptions = {}): DemonSession {
  const targetTotal = targetOf(opts, REGULAR_DEMONS + 1);
  const regulars = targetTotal - 1;
  const elites = Math.ceil(regulars * DIFFICULTY_TUNING[opts.difficulty ?? "steady"].demons.eliteChance);
  return {
    ...newRun(scope, regulars + elites * (ELITE_SEALS - 1), seed, opts),
    demons: [], queuePos: 0, sealed: 0, targetTotal, bossSpawned: false, bossDefeated: false,
    lockedDemonId: null, strokeIndex: 0, hintStroke: null, combo: 0, bestCombo: 0, qi: 0, maxQi: 4,
    spawnCooldown: 0, elapsed: 0, nextId: 1, seed,
  };
}

const byUrgency = (demons: readonly DemonUnit[]): DemonUnit[] => [...demons].sort((a, b) => b.progress - a.progress);
const promptOf = (demon: DemonUnit): HanziEntry => demon.prompts[demon.promptIndex];
const lockedDemon = (s: DemonSession): DemonUnit | undefined => s.demons.find((d) => d.id === s.lockedDemonId);

/** The locked demon, or the one closest to the pavilion while nothing is locked. */
export function activeDemonPrompt(s: DemonSession): { demon: DemonUnit; entry: HanziEntry } | null {
  if (s.finished) return null;
  const demon = lockedDemon(s) ?? byUrgency(s.demons)[0];
  return demon ? { demon, entry: promptOf(demon) } : null;
}

function lockDemon(s: DemonSession, demonId: number | null): void {
  s.lockedDemonId = demonId;
  s.strokeIndex = 0;
  s.hintStroke = null;
}

function removeDemon(s: DemonSession, demon: DemonUnit): void {
  s.demons = s.demons.filter((d) => d !== demon);
  if (s.lockedDemonId === demon.id) lockDemon(s, null);
}

function spawnDemon(s: DemonSession): DemonUnit | null {
  const waiting = s.targetTotal - 1 - s.sealed - s.demons.length;
  const climax = waiting <= 0;
  if (climax && (s.bossSpawned || s.demons.length > 0)) return null;

  const tuning = tuningOf(s).demons;
  const id = s.nextId++;
  const rng = rngFor(s.seed, id);
  let kind: DemonKind = "boss";
  let prompts: HanziEntry[];
  if (climax) {
    prompts = deal(s.pool, tuning.bossSeals, rng);
    s.bossSpawned = true;
  } else {
    // Characters beyond one per waiting demon belong to elites, including those a breach sent back.
    const extra = s.queue.length - s.queuePos - waiting;
    kind = extra > 0 && (id % 3 === 0 || extra >= waiting) ? "elite" : "imp";
    const seals = kind === "elite" ? ELITE_SEALS : 1;
    prompts = s.queue.slice(s.queuePos, s.queuePos + seals);
    s.queuePos += seals;
  }

  const taken = new Set(s.demons.map((d) => d.lane));
  const strokes = prompts.reduce((sum, e) => sum + e.strokes.length, 0) / prompts.length;
  // Dense characters take longer to write, so whoever carries them walks slower. The pace rises as the run goes on.
  const pace = clamp(5 / strokes, 0.55, 1.15) * (1 + 0.25 * (s.sealed / s.targetTotal)) * (0.92 + 0.16 * rng());
  const demon: DemonUnit = {
    id,
    kind,
    lane: climax ? 1 : seededPick(rng, LANES.filter((lane) => !taken.has(lane))),
    progress: 0,
    speed: tuning.baseSpeed * DEMON_PACE[kind] * pace,
    prompts,
    promptIndex: 0,
    stunned: 0,
    flinch: 0,
  };
  s.demons.push(demon);
  s.spawnCooldown = tuning.spawnGap;
  return demon;
}

/** `hits` lists the demons that reached the pavilion, each costing one flame. */
export function stepDemonSession(
  s: DemonSession, dt: number,
): { hits: DemonUnit[]; spawned: DemonUnit[]; finished: boolean } {
  const hits: DemonUnit[] = [];
  const spawned: DemonUnit[] = [];
  if (s.finished || !validStep(dt)) return { hits, spawned, finished: s.finished };

  s.elapsed += dt;
  for (const demon of byUrgency(s.demons)) {
    const moving = Math.max(0, dt - demon.stunned);
    demon.stunned = Math.max(0, demon.stunned - dt);
    demon.flinch = Math.max(0, demon.flinch - dt);
    demon.progress = Math.min(1, demon.progress + demon.speed * moving);
    if (demon.progress < 1) continue;

    hits.push(demon);
    s.hearts--;
    s.combo = 0;
    if (demon.kind === "boss") {
      demon.progress = BOSS_RETREAT;
    } else {
      s.queue.push(...demon.prompts.slice(demon.promptIndex));
      removeDemon(s, demon);
    }
    if (s.hearts <= 0) {
      s.finished = true;
      return { hits, spawned, finished: true };
    }
  }

  s.spawnCooldown = Math.max(0, s.spawnCooldown - dt);
  if (s.demons.length === 0) s.spawnCooldown = Math.min(s.spawnCooldown, EMPTY_FIELD_GAP);
  if (s.spawnCooldown === 0 && s.demons.length < tuningOf(s).demons.maxActive) {
    const demon = spawnDemon(s);
    if (demon) spawned.push(demon);
  }
  return { hits, spawned, finished: false };
}

/** With nothing locked, the first stroke picks its target: the most urgent demon whose character starts that way. */
export function submitDemonStroke(s: DemonSession, drawn: readonly Point2D[]): DemonActionOutcome {
  if (s.finished || s.demons.length === 0) return ignored();

  const locked = lockedDemon(s);
  const attempts = (locked ? [locked] : byUrgency(s.demons)).map((demon) => ({
    demon, result: checkStroke(drawn, promptOf(demon).strokes[locked ? s.strokeIndex : 0], { strict: tuningOf(s).strictStrokes, coarse: s.coarse }),
  }));
  const match = attempts.find((a) => a.result.accepted);
  if (!match) {
    const closest = attempts.reduce((best, a) => (a.result.accuracy > best.result.accuracy ? a : best));
    return missStroke(s, closest.result);
  }

  if (!locked) lockDemon(s, match.demon.id);
  const entry = promptOf(match.demon);
  const outcome: DemonActionOutcome = acceptStroke(s, entry, match.result);
  if (s.strokeIndex >= entry.strokes.length) strikeDemon(s, match.demon, entry, outcome);
  return outcome;
}

function strikeDemon(s: DemonSession, demon: DemonUnit, entry: HanziEntry, outcome: DemonActionOutcome): void {
  s.combo++;
  s.bestCombo = Math.max(s.bestCombo, s.combo);
  s.qi = Math.min(s.maxQi, s.qi + 1);
  s.score += SEAL_SCORE[demon.kind] + 25 * Math.min(s.combo, 8);
  lockDemon(s, null);

  demon.promptIndex++;
  demon.flinch = FLINCH_SECONDS;
  outcome.struckDemon = demon;
  outcome.speakText = entry.char;
  outcome.speakTone = entry.tone;
  outcome.audio.push({ kind: "char-complete", combo: s.combo });
  outcome.world.push({ kind: "talisman-launch", char: entry.char, awaken: entry.awaken });
  if (demon.promptIndex < demon.prompts.length) {
    demon.progress = Math.max(0, demon.progress - STRIKE_KNOCKBACK);
    return;
  }

  removeDemon(s, demon);
  s.sealed++;
  outcome.sealedDemon = demon;
  outcome.world.push({ kind: "forge-flash", char: entry.char });
  if (demon.kind !== "boss") return;
  s.bossDefeated = true;
  s.finished = true;
  s.won = true;
  outcome.finished = true;
  outcome.audio.push({ kind: "chapter-clear", stars: starsFor(s.hearts) });
}

/** Needs full Qi and a demon to strike, so a tap on an empty field does not waste the charge. */
export function castQiThunder(s: DemonSession): DemonActionOutcome {
  if (s.finished || s.qi < s.maxQi || s.demons.length === 0) return ignored();
  s.qi = 0;
  for (const demon of s.demons) {
    demon.stunned = THUNDER_STUN;
    demon.flinch = FLINCH_SECONDS;
    demon.progress = Math.max(0, demon.progress - THUNDER_KNOCKBACK);
  }
  return {
    ok: true,
    audio: [{ kind: "world-awaken", element: "rain" }],
    world: [{ kind: "forge-flash", char: "雷" }, { kind: "awaken", element: "rain", intensity: 1 }],
    thunderCast: true,
  };
}

/** Locks the shown demon and reveals its next stroke. */
export function requestDemonHint(s: DemonSession): DemonActionOutcome {
  const active = activeDemonPrompt(s);
  if (!active) return ignored();
  if (s.lockedDemonId !== active.demon.id) lockDemon(s, active.demon.id);
  revealStroke(s);
  const start = samplePointOnStroke(active.entry.strokes[s.strokeIndex], 0);
  return { ok: true, audio: [{ kind: "ui-tap" }], world: [{ kind: "stroke-spark", normX: start.x, normY: start.y }] };
}

/** Switches target. A half-written character on another demon is lost. */
export function selectDemon(s: DemonSession, demonId: number): void {
  if (s.finished || s.lockedDemonId === demonId || !s.demons.some((d) => d.id === demonId)) return;
  lockDemon(s, demonId);
}

// == Listening Scribe ==

export interface ListenSession extends Run, Writing {
  index: number;
  /** Seconds left for the current character. */
  patience: number;
  /** Seconds given to each character. */
  maxPatience: number;
  lettersDone: number;
  /** Words already written on the current letter. */
  wordInLetter: number;
  wordsPerLetter: number;
  mistakes: number;
}

export interface ListenActionOutcome extends Outcome {
  completedChar?: HanziEntry;
  completedLetter?: boolean;
  strokeResult?: StrokeCheckResult;
}

/** Seconds to write each character at the default difficulty. A session's own limit is `maxPatience`. */
export const LISTEN_PATIENCE = DIFFICULTY_TUNING.steady.listen.patienceSeconds;
const LETTERS_PER_CHAPTER = 3;
const LETTERS_PER_FULL_RUN = 4;

export function createListenSession(scope: ChapterId | "all", seed: number, opts: ModeOptions = {}): ListenSession {
  const { patienceSeconds, wordsPerLetter } = DIFFICULTY_TUNING[opts.difficulty ?? "steady"].listen;
  const usual = (scope === "all" ? LETTERS_PER_FULL_RUN : LETTERS_PER_CHAPTER) * wordsPerLetter;
  const letters = Math.ceil(targetOf(opts, usual) / wordsPerLetter);
  return {
    ...newRun(scope, letters * wordsPerLetter, seed, opts),
    index: 0, strokeIndex: 0, hintStroke: null, combo: 0, mistakes: 0, patience: patienceSeconds,
    maxPatience: patienceSeconds, lettersDone: 0, wordInLetter: 0, wordsPerLetter,
  };
}

export function currentListenEntry(s: ListenSession): HanziEntry | null {
  return s.finished ? null : s.queue[s.index] ?? null;
}

function nextListenEntry(s: ListenSession): void {
  s.index++;
  s.strokeIndex = 0;
  s.hintStroke = null;
  s.patience = s.maxPatience;
}

/** Each timeout moves the character to the end of the queue, so a finished run always has whole letters. */
export function stepListenSession(s: ListenSession, dt: number): { timedOut: boolean; finished: boolean } {
  const entry = currentListenEntry(s);
  if (!entry || !validStep(dt)) return { timedOut: false, finished: s.finished };
  s.patience = Math.max(0, s.patience - dt);
  if (s.patience > 0) return { timedOut: false, finished: false };

  s.hearts--;
  s.combo = 0;
  if (s.hearts <= 0) {
    s.finished = true;
  } else {
    s.queue.push(entry);
    nextListenEntry(s);
  }
  return { timedOut: true, finished: s.finished };
}

export function submitListenStroke(s: ListenSession, drawn: readonly Point2D[]): ListenActionOutcome {
  const entry = currentListenEntry(s);
  if (!entry) return ignored();
  const result = checkStroke(drawn, entry.strokes[s.strokeIndex], { strict: tuningOf(s).strictStrokes, coarse: s.coarse });
  if (!result.accepted) {
    if (result.reason !== "too-short") s.mistakes++;
    return missStroke(s, result);
  }

  const outcome: ListenActionOutcome = acceptStroke(s, entry, result);
  if (s.strokeIndex < entry.strokes.length) return outcome;

  s.combo++;
  // Writing it before the messenger loses patience is worth up to 100 more.
  s.score += 150 + 25 * Math.min(s.combo, 8) + Math.round(100 * (s.patience / s.maxPatience));
  outcome.completedChar = entry;
  outcome.audio.push({ kind: "char-complete", combo: s.combo });
  outcome.world.push({ kind: "talisman-launch", char: entry.char, awaken: entry.awaken });
  nextListenEntry(s);

  s.wordInLetter++;
  if (s.wordInLetter < s.wordsPerLetter) return outcome;
  s.wordInLetter = 0;
  s.lettersDone++;
  s.score += 200;
  outcome.completedLetter = true;
  outcome.audio.push({ kind: "forge-complete" });
  outcome.world.push({ kind: "forge-flash", char: "信" });
  if (s.index < s.queue.length) return outcome;

  s.finished = true;
  s.won = true;
  outcome.finished = true;
  outcome.audio.push({ kind: "chapter-clear", stars: starsFor(s.hearts) });
  return outcome;
}

export function requestListenHint(s: ListenSession): { ok: boolean; audio: AudioEvent[] } {
  if (!currentListenEntry(s)) return { ok: false, audio: [] };
  revealStroke(s);
  return { ok: true, audio: [{ kind: "ui-tap" }] };
}

// == Lantern Riddles ==

export interface LanternChoice {
  readonly pinyin: string;
  readonly tone: ToneId;
  readonly correct: boolean;
  /** Already picked and struck through. */
  wrong: boolean;
  /** The character this reading really belongs to. Absent on the correct reading and the tone trap. */
  readonly trapChar?: string;
}

export interface LanternUnit {
  id: number;
  entry: HanziEntry;
  /** Horizontal position in [-1, 1]. */
  x: number;
  /** 0 at the water, 1 when it escapes into the night. */
  height: number;
  /** Height per second. */
  speed: number;
  choices: LanternChoice[];
  /** A wrong pick or a hint, either of which ends the streak. */
  hadMistake: boolean;
}

export interface LanternSession extends Run {
  lanterns: LanternUnit[];
  queuePos: number;
  lit: number;
  totalTarget: number;
  /** Lanterns lit in a row on the first pick. */
  streak: number;
  /** Bridge lamps, one for each lantern lit on the first pick. */
  lampsLit: number;
  spawnCooldown: number;
  nextId: number;
  seed: number;
}

export interface LanternActionOutcome extends Outcome {
  lit?: LanternUnit;
  wrongChoice?: LanternChoice;
  fireworks?: boolean;
}

const LANTERNS_PER_CHAPTER = 10;
const LANTERNS_PER_FULL_RUN = 15;
const FIREWORKS_STREAK = 5;

/** Combining macron, acute, caron and grave, in tone order. */
const TONE_MARKS = ["\u0304", "\u0301", "\u030c", "\u0300"] as const;
const MARKED_TONES = [1, 2, 3, 4] as const;
/** Tones a character also takes in other words or by sandhi. They would be right answers, so they are never traps. */
const OTHER_VALID_TONES: Readonly<Record<string, readonly ToneId[]>> = {
  一: [2, 4], 好: [4], 看: [1], 中: [4], 雨: [4],
};

const toneOf = (pinyin: string): ToneId => {
  const decomposed = pinyin.normalize("NFD");
  return MARKED_TONES.find((tone) => decomposed.includes(TONE_MARKS[tone - 1])) ?? 5;
};

const baseSyllable = (pinyin: string): string =>
  pinyin.normalize("NFD").replace(/[\u0304\u0301\u030c\u0300]/g, "").normalize("NFC");

/** Marks a syllable by the usual rule: a or e, then the o of ou, otherwise the last vowel. */
const withTone = (base: string, tone: 1 | 2 | 3 | 4): string =>
  base.replace(/[ae]|o(?=u)|[iouü](?=[^aeiouü]*$)/, (vowel) => vowel + TONE_MARKS[tone - 1]).normalize("NFC");

/** The right reading, the same syllable in another tone, and the reading of a look-alike or another character. */
export function buildReadingChoices(entry: HanziEntry, seed: number): LanternChoice[] {
  const rng = mulberry32(seed);
  const base = baseSyllable(entry.pinyin);
  const other = entry.lookAlike && entry.lookAlike.pinyin !== entry.pinyin
    ? entry.lookAlike
    : seededPick(rng, CURRICULUM.filter((e) => baseSyllable(e.pinyin) !== base));
  // A look-alike may share the syllable (妈 and 马), so its tone is taken too.
  const trapTone = seededPick(rng, MARKED_TONES.filter((tone) =>
    tone !== entry.tone && !OTHER_VALID_TONES[entry.char]?.includes(tone) && withTone(base, tone) !== other.pinyin));
  return seededShuffle<LanternChoice>(rng, [
    { pinyin: entry.pinyin, tone: entry.tone, correct: true, wrong: false },
    { pinyin: withTone(base, trapTone), tone: trapTone, correct: false, wrong: false },
    { pinyin: other.pinyin, tone: toneOf(other.pinyin), correct: false, wrong: false, trapChar: other.char },
  ]);
}

export function createLanternSession(scope: ChapterId | "all", seed: number, opts: ModeOptions = {}): LanternSession {
  const totalTarget = targetOf(opts, scope === "all" ? LANTERNS_PER_FULL_RUN : LANTERNS_PER_CHAPTER);
  return {
    ...newRun(scope, totalTarget, seed, opts),
    lanterns: [], queuePos: 0, lit: 0, totalTarget, streak: 0, lampsLit: 0, spawnCooldown: 0, nextId: 1, seed,
  };
}

/** The highest lantern, which is the one being asked. */
export function activeLantern(s: LanternSession): LanternUnit | null {
  if (s.finished) return null;
  return s.lanterns.reduce<LanternUnit | null>((top, l) => (top && top.height >= l.height ? top : l), null);
}

function spawnLantern(s: LanternSession): LanternUnit {
  const { baseSpeed, maxActive, spawnGap } = tuningOf(s).lanterns;
  const id = s.nextId++;
  const rng = rngFor(s.seed, id);
  const lantern: LanternUnit = {
    id,
    entry: s.queue[s.queuePos++],
    // Neighbours rise in different parts of the sky.
    x: clamp(((2 * (id % maxActive)) / (maxActive - 1) - 1) * 0.65 + (rng() - 0.5) * 0.4, -1, 1),
    height: 0,
    // No random speed: a lantern overtaking another would swap the question mid-answer.
    speed: baseSpeed * (1 + 0.3 * (s.lit / s.totalTarget)),
    choices: buildReadingChoices(s.queue[s.queuePos - 1], Math.floor(rng() * 0x100000000)),
    hadMistake: false,
  };
  s.lanterns.push(lantern);
  s.spawnCooldown = spawnGap;
  return lantern;
}

/** An escaped lantern costs one flame, and its character comes back later. */
export function stepLanternSession(
  s: LanternSession, dt: number,
): { escaped: LanternUnit[]; spawned: LanternUnit[]; finished: boolean } {
  const escaped: LanternUnit[] = [];
  const spawned: LanternUnit[] = [];
  if (s.finished || !validStep(dt)) return { escaped, spawned, finished: s.finished };

  for (const lantern of [...s.lanterns]) {
    lantern.height = Math.min(1, lantern.height + lantern.speed * dt);
    if (lantern.height < 1) continue;
    escaped.push(lantern);
    s.lanterns = s.lanterns.filter((l) => l !== lantern);
    s.queue.push(lantern.entry);
    s.streak = 0;
    s.hearts--;
    if (s.hearts <= 0) {
      s.finished = true;
      return { escaped, spawned, finished: true };
    }
  }

  s.spawnCooldown = Math.max(0, s.spawnCooldown - dt);
  if (s.lanterns.length === 0) s.spawnCooldown = Math.min(s.spawnCooldown, EMPTY_FIELD_GAP);
  if (s.spawnCooldown === 0 && s.lanterns.length < tuningOf(s).lanterns.maxActive && s.queuePos < s.queue.length) {
    spawned.push(spawnLantern(s));
  }
  return { escaped, spawned, finished: false };
}

export function answerLantern(s: LanternSession, choiceIndex: number): LanternActionOutcome {
  const lantern = activeLantern(s);
  const choice = lantern?.choices[choiceIndex];
  if (!lantern || !choice || choice.wrong) return ignored();

  if (!choice.correct) {
    choice.wrong = true;
    lantern.hadMistake = true;
    s.streak = 0;
    return {
      ok: false,
      wrongChoice: choice,
      audio: [{ kind: "tone-miss" }],
      world: [{ kind: "tone-arc", tone: choice.tone, success: false }, { kind: "mist-ripple" }],
    };
  }

  const { entry } = lantern;
  s.lanterns = s.lanterns.filter((l) => l !== lantern);
  s.lit++;
  if (!lantern.hadMistake) {
    s.streak++;
    s.lampsLit++;
  }
  s.score += (lantern.hadMistake ? 50 : 150) + 25 * Math.min(s.streak, 8);
  const outcome: LanternActionOutcome = {
    ok: true,
    lit: lantern,
    audio: [{ kind: "tone-ok", tone: entry.tone }],
    world: [
      { kind: "tone-arc", tone: entry.tone, success: true },
      { kind: "talisman-launch", char: entry.char, awaken: "skyLanterns" },
      { kind: "awaken", element: "skyLanterns", intensity: s.lit / s.totalTarget },
    ],
  };

  if (s.lit >= s.totalTarget) {
    s.finished = true;
    s.won = true;
    outcome.finished = true;
    outcome.audio.push({ kind: "chapter-clear", stars: starsFor(s.hearts) });
  }
  if (s.won || (!lantern.hadMistake && s.streak % FIREWORKS_STREAK === 0)) {
    outcome.fireworks = true;
    outcome.world.push({ kind: "forge-flash", char: entry.char });
  }
  return outcome;
}

/** Points at the right reading of the active lantern, or -1 when there is none. The lantern no longer counts as clean. */
export function requestLanternHint(s: LanternSession): { correctIndex: number; audio: AudioEvent[] } {
  const lantern = activeLantern(s);
  if (!lantern) return { correctIndex: -1, audio: [] };
  lantern.hadMistake = true;
  s.streak = 0;
  return { correctIndex: lantern.choices.findIndex((c) => c.correct), audio: [{ kind: "ui-tap" }] };
}
