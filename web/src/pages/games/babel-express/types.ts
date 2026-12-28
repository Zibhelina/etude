// Shared types, tuning constants, and fallback copy for Babel Express (`/games/babel-express`).

export type TrackId = "japanese" | "spanish" | "mandarin" | "german" | "roots" | "cipher";
export const TRACK_IDS: readonly TrackId[] = ["japanese", "spanish", "mandarin", "german", "roots", "cipher"];
export type RunMode = "daily" | "endless";

export type WordClass = "modifier" | "thing" | "action" | "negation";
/** `plain` = 3 words, `negated` = 3 words with a prohibition, `boss` = 4 words (negation or a double compound). */
export type UtteranceKind = "plain" | "negated" | "boss";

export type RailConcept =
  | "red" | "blue" | "green" | "yellow" | "white"
  | "train" | "express" | "suitcase" | "door" | "ticket" | "umbrella"
  | "go" | "stop" | "open" | "close" | "load" | "show" | "not";
export type RootConcept =
  | "far" | "small" | "self" | "two" | "against" | "light" | "heat" | "water" | "time" | "life" | "across" | "spark"
  | "write" | "look" | "measure" | "wheel" | "feeling" | "carry" | "sound"
  | "flow" | "stand";
export type ConceptId = RailConcept | RootConcept;
export type ArtId = ConceptId | "gate" | "foot" | "blade";

export interface WordForm {
  readonly text: string;
  readonly reading?: string;
  /** Cipher words are drawn from stroke glyphs instead of font characters. */
  readonly glyphs?: readonly number[];
}

export interface Lexeme {
  readonly concept: ConceptId;
  readonly cls: WordClass;
  readonly base: WordForm;
  /** Form taken by a verb under negation (Japanese dictionary form before the prohibitive na). */
  readonly negated?: WordForm;
  /** Agreement forms picked by the noun's gender (Spanish feminine, German strong accusative). Missing ones use `base`. */
  readonly masculine?: WordForm;
  readonly feminine?: WordForm;
  readonly neuter?: WordForm;
  readonly gender?: "m" | "f" | "n";
  /** Visual radical cue: this part of the character is a drawing of that picture. */
  readonly cue?: { readonly part: string; readonly art: ArtId };
}

export type Grammar = Readonly<Record<UtteranceKind, readonly WordClass[] | null>>;

export interface Track {
  readonly id: TrackId;
  readonly lexemes: readonly Lexeme[];
  readonly grammar: Grammar;
}

/** One announcement. `concepts` is always stored in the language's correct spoken order. */
export interface Utterance {
  readonly kind: UtteranceKind;
  readonly concepts: readonly ConceptId[];
}

export interface TrainOrder {
  readonly index: number;
  readonly request: Utterance;
  /** Announcements acted out on the platform while this train approaches. */
  readonly evidence: readonly Utterance[];
  readonly bank: readonly ConceptId[];
  /** Departure clock in seconds; `0` means untimed. */
  readonly seconds: number;
  readonly boss: boolean;
}

export type DispatchVerdict = "ok" | "syntax" | "meaning";
export type TrainResult = "clean" | "retry" | "lost";

export interface RunState {
  readonly mode: RunMode;
  readonly trains: readonly TrainOrder[];
  readonly index: number;
  readonly attempts: number;
  readonly stars: number;
  readonly score: number;
  readonly combo: number;
  readonly bestCombo: number;
  readonly crashes: number;
  readonly results: readonly TrainResult[];
  readonly sightings: readonly Utterance[];
  /** Pencilled guesses, keyed by the word's true concept. */
  readonly pencil: Readonly<Partial<Record<ConceptId, ConceptId>>>;
  /** Up to three pencilled words lined up under the inspector stamp. */
  readonly tray: readonly ConceptId[];
  readonly verified: readonly ConceptId[];
  readonly triplets: number;
  readonly rejected: number;
  readonly over: boolean;
}

export const SLUG = "babel-express";
export const ACCENT_HEX = "#d8432f";
export const MAX_STARS = 3;
export const SHIFT_TRAINS = 7;
export const SHIFT_VOCAB = 12;
export const TRIPLET = 3;

/** English source copy. Locale catalogs override these through the shared `t()` when keys are registered. */
export const COPY = {
  title: "Babel Express",
  "track.japanese": "Japanese",
  "track.japanese.line": "Shinjuku Express",
  "track.spanish": "Spanish",
  "track.spanish.line": "Madrid Sol",
  "track.mandarin": "Mandarin",
  "track.mandarin.line": "Beijing South",
  "track.german": "German",
  "track.german.line": "Berlin Mitte",
  "track.roots": "Greek & Latin",
  "track.roots.line": "Alexandria Line",
  "track.cipher": "Babel Cipher",
  "track.cipher.line": "Babel Central",
  "mode.shift": "Daily shift",
  "mode.endless": "Endless",
  "strip.label": "Choose a line",
  "hud.stars": "Shift stars",
  "hud.score": "Score",
  "hud.train": "Train {n} of {total}",
  "hud.trainEndless": "Train {n}",
  "hud.boss": "Rush-hour boss",
  "hud.combo": "Combo ×{n}",
  "board.label": "Departure board",
  "board.word": "Word {word}",
  "gantry.label": "Track gantry",
  "gantry.request": "Order to announce: {scene}",
  "gantry.slot": "Slot {n}",
  "tray.label": "Enamel tiles",
  "lever": "Dispatch",
  "notebook": "Notebook",
  "notebook.close": "Close notebook",
  "notebook.pick": "Tap a word. Which picture is it?",
  "notebook.seen": "Seen with",
  "notebook.words": "Words heard",
  "notebook.pictures": "Pictures",
  "notebook.tray": "Three guesses per stamp",
  "stamp": "Stamp three",
  "stamp.rejected": "Not all three are right.",
  "stamp.verified": "Three words verified",
  "hint.first": "Say the picture in their language.",
  "hint.evidence": "Build the megaphone order in slots 1–3",
  "hint.order": "Build the megaphone order in slots 1–3",
  "hint.notebook": "Got a hunch? Pencil it in the notebook.",
  "result.syntax": "That is not their word order!",
  "result.meaning": "Good grammar, wrong words!",
  "result.late": "Too late. Mind the croissants!",
  "result.lost": "Diverted. The line read like this.",
  "result.clean": "Right on time!",
  "end.title": "Shift complete",
  "end.endless": "Last call",
  "end.sub": "{track} · {line}",
  "stat.routed": "Trains routed",
  "stat.triplets": "Triplets stamped",
  "stat.crashes": "Croissant spills",
  "how.1": "Board lines describe what each passenger shows. Compare them.",
  "how.2": "Build the pictured order in real word order, then dispatch.",
  "how.3": "Pencil guesses. Stamp three correct ones to lock translations.",
  "how.keys": "Keys: 1–7 place, Backspace undo, Enter dispatch, N notebook",
  "concept.red": "red", "concept.blue": "blue", "concept.green": "green", "concept.yellow": "yellow", "concept.white": "white",
  "concept.train": "train", "concept.express": "express", "concept.suitcase": "luggage", "concept.door": "door",
  "concept.ticket": "ticket", "concept.umbrella": "umbrella",
  "concept.go": "go", "concept.stop": "stop", "concept.open": "open", "concept.close": "close", "concept.load": "load",
  "concept.show": "show", "concept.not": "do not",
  "concept.far": "far", "concept.small": "small", "concept.self": "self", "concept.two": "two", "concept.against": "against",
  "concept.light": "light", "concept.heat": "heat", "concept.water": "water", "concept.time": "time", "concept.life": "life",
  "concept.across": "across", "concept.spark": "electric", "concept.write": "write", "concept.look": "look",
  "concept.measure": "measure", "concept.wheel": "wheel", "concept.feeling": "feeling", "concept.carry": "carry",
  "concept.sound": "sound", "concept.flow": "flow", "concept.stand": "stand still",
} as const;

export type CopyKey = keyof typeof COPY;
type TranslateFn = (key: string, params?: Record<string, string | number>) => string;

/** Resolves `games.babel.<key>` through the active catalog, falling back to the English source copy. */
export function copyText(t: TranslateFn, key: CopyKey, params?: Record<string, string | number>): string {
  const fullKey = `games.babel.${key}`;
  const out = t(fullKey, params);
  if (out !== fullKey) return out;
  return COPY[key].replace(/\{([a-z]+)\}/g, (whole, name: string) =>
    params && Object.hasOwn(params, name) ? String(params[name]) : whole,
  );
}
