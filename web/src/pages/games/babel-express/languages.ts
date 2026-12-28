// Lexicons, grammars, and concept artwork for the six Babel Express lines.
// Word order and inflection are real: Japanese verb-final with the prohibitive na, Spanish verb-object-adjective
// with gender agreement, Mandarin verb-adjective-object after the prohibitive bié, German verb-first imperatives with
// strong accusative adjectives and a final nicht, and attested Greek/Latin compounds. The daily cipher invents its own.

import { seededPick, seededShuffle, type Rng } from "../shared/daily.ts";
import type {
  ArtId, ConceptId, Grammar, Lexeme, RailConcept, RootConcept, Track, TrackId, Utterance, UtteranceKind, WordClass, WordForm,
} from "./types.ts";

const RAIL_CLASS: Readonly<Record<RailConcept, WordClass>> = {
  red: "modifier", blue: "modifier", green: "modifier", yellow: "modifier", white: "modifier",
  train: "thing", express: "thing", suitcase: "thing", door: "thing", ticket: "thing", umbrella: "thing",
  go: "action", stop: "action", open: "action", close: "action", load: "action", show: "action", not: "negation",
};

/** Only pairings that make sense in every language (nobody loads a door). */
export const RAIL_PAIRS: readonly (readonly [RailConcept, RailConcept])[] = [
  ["train", "go"], ["train", "stop"], ["express", "go"], ["express", "stop"],
  ["suitcase", "open"], ["suitcase", "close"], ["suitcase", "load"], ["suitcase", "show"],
  ["door", "open"], ["door", "close"], ["ticket", "show"], ["umbrella", "open"], ["umbrella", "close"], ["umbrella", "show"],
];
const RAIL_COLORS: readonly RailConcept[] = ["red", "blue", "green", "yellow", "white"];

const w = (text: string, reading?: string): WordForm => (reading ? { text, reading } : { text });

const JAPANESE: readonly Lexeme[] = [
  { concept: "red", cls: "modifier", base: w("赤い", "akai") },
  { concept: "blue", cls: "modifier", base: w("青い", "aoi") },
  { concept: "green", cls: "modifier", base: w("緑の", "midori no") },
  { concept: "yellow", cls: "modifier", base: w("黄色い", "kiiroi") },
  { concept: "white", cls: "modifier", base: w("白い", "shiroi") },
  { concept: "train", cls: "thing", base: w("列車", "ressha"), cue: { part: "車", art: "wheel" } },
  { concept: "express", cls: "thing", base: w("急行", "kyūkō") },
  { concept: "suitcase", cls: "thing", base: w("荷物", "nimotsu") },
  { concept: "door", cls: "thing", base: w("扉", "tobira"), cue: { part: "戸", art: "gate" } },
  { concept: "ticket", cls: "thing", base: w("切符", "kippu"), cue: { part: "刀", art: "blade" } },
  { concept: "umbrella", cls: "thing", base: w("傘", "kasa"), cue: { part: "傘", art: "umbrella" } },
  { concept: "go", cls: "action", base: w("進め", "susume"), negated: w("進む", "susumu"), cue: { part: "辶", art: "foot" } },
  { concept: "stop", cls: "action", base: w("止まれ", "tomare"), negated: w("止まる", "tomaru"), cue: { part: "止", art: "foot" } },
  { concept: "open", cls: "action", base: w("開け", "hirake"), negated: w("開く", "hiraku"), cue: { part: "門", art: "gate" } },
  { concept: "close", cls: "action", base: w("閉じろ", "tojiro"), negated: w("閉じる", "tojiru"), cue: { part: "門", art: "gate" } },
  { concept: "load", cls: "action", base: w("積め", "tsume"), negated: w("積む", "tsumu") },
  { concept: "show", cls: "action", base: w("見せろ", "misero"), negated: w("見せる", "miseru"), cue: { part: "目", art: "look" } },
  { concept: "not", cls: "negation", base: w("な", "na") },
];

const SPANISH: readonly Lexeme[] = [
  { concept: "red", cls: "modifier", base: w("ROJO"), feminine: w("ROJA") },
  { concept: "blue", cls: "modifier", base: w("AZUL") },
  { concept: "green", cls: "modifier", base: w("VERDE") },
  { concept: "yellow", cls: "modifier", base: w("AMARILLO"), feminine: w("AMARILLA") },
  { concept: "white", cls: "modifier", base: w("BLANCO"), feminine: w("BLANCA") },
  { concept: "train", cls: "thing", base: w("TREN"), gender: "m" },
  { concept: "express", cls: "thing", base: w("EXPRESO"), gender: "m" },
  { concept: "suitcase", cls: "thing", base: w("MALETA"), gender: "f" },
  { concept: "door", cls: "thing", base: w("PUERTA"), gender: "f" },
  { concept: "ticket", cls: "thing", base: w("BILLETE"), gender: "m" },
  { concept: "umbrella", cls: "thing", base: w("PARAGUAS"), gender: "m" },
  { concept: "go", cls: "action", base: w("ENVIAR") },
  { concept: "stop", cls: "action", base: w("PARAR") },
  { concept: "open", cls: "action", base: w("ABRIR") },
  { concept: "close", cls: "action", base: w("CERRAR") },
  { concept: "load", cls: "action", base: w("CARGAR") },
  { concept: "show", cls: "action", base: w("MOSTRAR") },
  { concept: "not", cls: "negation", base: w("NO") },
];

const MANDARIN: readonly Lexeme[] = [
  { concept: "red", cls: "modifier", base: w("红色", "hóngsè") },
  { concept: "blue", cls: "modifier", base: w("蓝色", "lánsè") },
  { concept: "green", cls: "modifier", base: w("绿色", "lǜsè") },
  { concept: "yellow", cls: "modifier", base: w("黄色", "huángsè") },
  { concept: "white", cls: "modifier", base: w("白色", "báisè") },
  { concept: "train", cls: "thing", base: w("列车", "lièchē"), cue: { part: "车", art: "wheel" } },
  { concept: "express", cls: "thing", base: w("特快", "tèkuài") },
  { concept: "suitcase", cls: "thing", base: w("行李", "xíngli") },
  { concept: "door", cls: "thing", base: w("门", "mén"), cue: { part: "门", art: "gate" } },
  { concept: "ticket", cls: "thing", base: w("车票", "chēpiào"), cue: { part: "车", art: "wheel" } },
  { concept: "umbrella", cls: "thing", base: w("雨伞", "yǔsǎn"), cue: { part: "伞", art: "umbrella" } },
  { concept: "go", cls: "action", base: w("放行", "fàngxíng"), cue: { part: "行", art: "foot" } },
  { concept: "stop", cls: "action", base: w("停止", "tíngzhǐ"), cue: { part: "止", art: "foot" } },
  { concept: "open", cls: "action", base: w("打开", "dǎkāi") },
  { concept: "close", cls: "action", base: w("关闭", "guānbì"), cue: { part: "门", art: "gate" } },
  { concept: "load", cls: "action", base: w("装载", "zhuāngzài"), cue: { part: "车", art: "wheel" } },
  { concept: "show", cls: "action", base: w("出示", "chūshì") },
  { concept: "not", cls: "negation", base: w("别", "bié"), cue: { part: "刂", art: "blade" } },
];

/** Colours carry strong accusative endings: every noun here is the bare object of an imperative. */
const GERMAN: readonly Lexeme[] = [
  { concept: "red", cls: "modifier", base: w("ROT"), masculine: w("ROTEN"), feminine: w("ROTE"), neuter: w("ROTES") },
  { concept: "blue", cls: "modifier", base: w("BLAU"), masculine: w("BLAUEN"), feminine: w("BLAUE"), neuter: w("BLAUES") },
  { concept: "green", cls: "modifier", base: w("GRÜN"), masculine: w("GRÜNEN"), feminine: w("GRÜNE"), neuter: w("GRÜNES") },
  { concept: "yellow", cls: "modifier", base: w("GELB"), masculine: w("GELBEN"), feminine: w("GELBE"), neuter: w("GELBES") },
  { concept: "white", cls: "modifier", base: w("WEISS"), masculine: w("WEISSEN"), feminine: w("WEISSE"), neuter: w("WEISSES") },
  { concept: "train", cls: "thing", base: w("ZUG"), gender: "m" },
  { concept: "express", cls: "thing", base: w("EILZUG"), gender: "m" },
  { concept: "suitcase", cls: "thing", base: w("GEPÄCK"), gender: "n" },
  { concept: "door", cls: "thing", base: w("TÜR"), gender: "f" },
  { concept: "ticket", cls: "thing", base: w("KARTE"), gender: "f" },
  { concept: "umbrella", cls: "thing", base: w("SCHIRM"), gender: "m" },
  { concept: "go", cls: "action", base: w("FAHRE") },
  { concept: "stop", cls: "action", base: w("HALTE") },
  { concept: "open", cls: "action", base: w("ÖFFNE") },
  { concept: "close", cls: "action", base: w("SCHLIESSE") },
  { concept: "load", cls: "action", base: w("LADE") },
  { concept: "show", cls: "action", base: w("ZEIGE") },
  { concept: "not", cls: "negation", base: w("NICHT") },
];

const ROOTS: readonly Lexeme[] = [
  { concept: "far", cls: "modifier", base: w("TELE") },
  { concept: "small", cls: "modifier", base: w("MICRO") },
  { concept: "self", cls: "modifier", base: w("AUTO") },
  { concept: "two", cls: "modifier", base: w("BI") },
  { concept: "against", cls: "modifier", base: w("ANTI") },
  { concept: "light", cls: "modifier", base: w("PHOTO") },
  { concept: "heat", cls: "modifier", base: w("THERMO") },
  { concept: "water", cls: "modifier", base: w("HYDRO") },
  { concept: "time", cls: "modifier", base: w("CHRONO") },
  { concept: "life", cls: "modifier", base: w("BIO") },
  { concept: "across", cls: "modifier", base: w("TRANS") },
  { concept: "spark", cls: "modifier", base: w("ELECTRO") },
  { concept: "write", cls: "thing", base: w("GRAPH") },
  { concept: "look", cls: "thing", base: w("SCOPE") },
  { concept: "measure", cls: "thing", base: w("METER") },
  { concept: "wheel", cls: "thing", base: w("CYCLE") },
  { concept: "feeling", cls: "thing", base: w("PATHY") },
  { concept: "carry", cls: "thing", base: w("FER") },
  { concept: "sound", cls: "thing", base: w("PHONE") },
  { concept: "flow", cls: "action", base: w("FLUX") },
  { concept: "stand", cls: "action", base: w("STASIS") },
];

/** Attested two-part compounds, `[modifier, head]`. */
const COMPOUNDS: readonly (readonly [RootConcept, RootConcept])[] = [
  ["far", "look"], ["far", "write"], ["far", "sound"], ["far", "measure"], ["far", "feeling"],
  ["small", "look"], ["small", "sound"], ["small", "measure"], ["small", "write"],
  ["self", "write"], ["self", "wheel"], ["two", "wheel"], ["against", "feeling"],
  ["light", "write"], ["light", "measure"], ["heat", "measure"], ["heat", "write"], ["heat", "look"],
  ["water", "measure"], ["water", "write"], ["water", "sound"], ["water", "feeling"], ["water", "wheel"],
  ["time", "measure"], ["time", "write"], ["time", "look"], ["life", "write"], ["life", "look"],
  ["spark", "look"], ["spark", "measure"], ["spark", "write"], ["across", "carry"],
];
/** Attested three-part compounds for the boss: telethermometer, photomicrograph, and friends. */
const BOSS_COMPOUNDS: readonly (readonly [RootConcept, RootConcept, RootConcept])[] = [
  ["far", "heat", "measure"], ["light", "small", "write"], ["far", "light", "write"],
  ["time", "heat", "measure"], ["small", "light", "measure"],
];
const SIGNALS: readonly RootConcept[] = ["flow", "stand"];

const JAPANESE_GRAMMAR: Grammar = {
  plain: ["modifier", "thing", "action"],
  negated: ["thing", "action", "negation"],
  boss: ["modifier", "thing", "action", "negation"],
};
const SPANISH_GRAMMAR: Grammar = {
  plain: ["action", "thing", "modifier"],
  negated: ["negation", "action", "thing"],
  boss: ["negation", "action", "thing", "modifier"],
};
const MANDARIN_GRAMMAR: Grammar = {
  plain: ["action", "modifier", "thing"],
  negated: ["negation", "action", "thing"],
  boss: ["negation", "action", "modifier", "thing"],
};
const GERMAN_GRAMMAR: Grammar = {
  plain: ["action", "modifier", "thing"],
  negated: ["action", "thing", "negation"],
  boss: ["action", "modifier", "thing", "negation"],
};
const ROOTS_GRAMMAR: Grammar = {
  plain: ["modifier", "thing", "action"],
  negated: null,
  boss: ["modifier", "modifier", "thing", "action"],
};

// ── Daily Babel Cipher ──────────────────────────────────────────────────────

const SYLLABLES = ["ka", "lo", "mi", "su", "ne", "ti", "ra", "vo", "pe", "zu", "ha", "ri", "bo", "ke", "yu", "da"] as const;
const CIPHER_ORDERS: readonly (readonly WordClass[])[] = [
  ["modifier", "thing", "action"], ["thing", "modifier", "action"],
  ["action", "thing", "modifier"], ["action", "modifier", "thing"],
];

/** Stroke glyphs on a 24-unit grid, indexed by the cipher's `glyphs` numbers. */
export const CIPHER_GLYPHS: readonly string[] = [
  "M12 4v16M5 9h14", "M5 19C5 9 19 9 19 19M12 4v5", "M6 5h12L6 19h12", "M12 4a8 8 0 1 0 8 8M12 12h8",
  "M5 5v14h14M12 5v7h7", "M4 14c4-8 6 4 8 0s4-8 8 0M12 18v2", "M12 4 5 12l7 8 7-8zM12 11v2", "M6 4v16M6 12h6a5 5 0 0 0 5-5V4",
  "M5 7h14M5 17h14M12 7v10", "M19 5C8 5 5 9 5 19M12 12l7 7", "M8 5a4 4 0 1 0 .01 0M8 13v7M8 17h10", "M5 5l7 7 7-7M12 12v8M7 20h10",
  "M5 20V9a7 7 0 0 1 14 0v11M12 13v3", "M18 4 6 12l12 8M6 5v14", "M5 12h14M9 5v14M15 5v14", "M12 20V10M5 5c0 7 14 7 14 0",
];

function cipherWord(syllables: readonly number[], glyphOf: readonly number[]): WordForm {
  const text = syllables.map((s) => SYLLABLES[s]).join("");
  return { text, reading: text, glyphs: syllables.map((s) => glyphOf[s]) };
}

/**
 * Builds a script with real morphology: every colour shares a prefix, every command shares a suffix,
 * and negation is its own particle standing on a fixed side of the verb.
 */
function buildCipher(rng: Rng): Track {
  const indices = SYLLABLES.map((_, i) => i);
  const glyphOf = seededShuffle(rng, indices);
  const [colorMark, commandMark, negation, ...stems] = seededShuffle(rng, indices);
  const colorStems = seededShuffle(rng, stems);
  const commandStems = seededShuffle(rng, stems);
  const firsts = seededShuffle(rng, stems);
  const seconds = seededShuffle(rng, stems);
  let c = 0, a = 0, n = 0;
  const lexemes = (Object.keys(RAIL_CLASS) as RailConcept[]).map((concept): Lexeme => {
    const cls = RAIL_CLASS[concept];
    const syllables = cls === "modifier" ? [colorMark, colorStems[c++]]
      : cls === "action" ? [commandStems[a++], commandMark]
        : cls === "negation" ? [negation] : [firsts[n], seconds[n++]];
    return { concept, cls, base: cipherWord(syllables, glyphOf) };
  });
  const plain = seededPick(rng, CIPHER_ORDERS);
  const before = rng() < 0.5;
  const withNegation = (order: readonly WordClass[]): WordClass[] =>
    order.flatMap((cls) => (cls !== "action" ? [cls] : before ? ["negation" as const, cls] : [cls, "negation" as const]));
  return {
    id: "cipher", lexemes,
    grammar: { plain, negated: withNegation(plain.filter((cls) => cls !== "modifier")), boss: withNegation(plain) },
  };
}

/** Builds a line. Only the cipher consumes `rng`; the other five are fixed real languages. */
export function buildTrack(id: TrackId, rng: Rng): Track {
  if (id === "japanese") return { id, lexemes: JAPANESE, grammar: JAPANESE_GRAMMAR };
  if (id === "spanish") return { id, lexemes: SPANISH, grammar: SPANISH_GRAMMAR };
  if (id === "mandarin") return { id, lexemes: MANDARIN, grammar: MANDARIN_GRAMMAR };
  if (id === "german") return { id, lexemes: GERMAN, grammar: GERMAN_GRAMMAR };
  if (id === "roots") return { id, lexemes: ROOTS, grammar: ROOTS_GRAMMAR };
  return buildCipher(rng);
}

const lexemeIndex = new WeakMap<Track, ReadonlyMap<ConceptId, Lexeme>>();

export function lexemeOf(track: Track, concept: ConceptId): Lexeme {
  let index = lexemeIndex.get(track);
  if (!index) lexemeIndex.set(track, (index = new Map(track.lexemes.map((l) => [l.concept, l]))));
  const lex = index.get(concept);
  if (!lex) throw new Error(`${track.id} has no word for ${concept}`);
  return lex;
}

export function classOf(track: Track, concept: ConceptId): WordClass {
  return lexemeOf(track, concept).cls;
}

/** Inflects a word for the sentence it stands in: verbs under negation, adjectives by the noun's gender. */
export function wordForm(track: Track, concept: ConceptId, context?: Utterance): WordForm {
  const lex = lexemeOf(track, concept);
  if (!context) return lex.base;
  if (lex.negated && context.concepts.includes("not")) return lex.negated;
  if (lex.cls !== "modifier") return lex.base;
  const gender = context.concepts.map((c) => lexemeOf(track, c)).find((l) => l.cls === "thing")?.gender;
  const agreed = gender === "m" ? lex.masculine : gender === "f" ? lex.feminine : gender === "n" ? lex.neuter : undefined;
  return agreed ?? lex.base;
}

/** The finished English word for a root compound (TELE + SCOPE gives TELESCOPE), or null when it is not a real one. */
export function composeRoots(morphemes: readonly ConceptId[]): string | null {
  const real = [...COMPOUNDS, ...BOSS_COMPOUNDS].some(
    (parts) => parts.length === morphemes.length && parts.every((p, i) => p === morphemes[i]),
  );
  if (!real) return null;
  return morphemes.map((m) => ROOTS.find((l) => l.concept === m)?.base.text ?? "").join("");
}

function arrange(track: Track, kind: UtteranceKind, words: readonly ConceptId[]): Utterance | null {
  const pattern = track.grammar[kind];
  if (!pattern || pattern.length !== words.length) return null;
  const left = [...words];
  const concepts: ConceptId[] = [];
  for (const cls of pattern) {
    const at = left.findIndex((c) => classOf(track, c) === cls);
    if (at < 0) return null;
    concepts.push(...left.splice(at, 1));
  }
  return { kind, concepts };
}

/** Every sensible sentence of a kind, already in the line's word order. */
export function allUtterances(track: Track, kind: UtteranceKind): Utterance[] {
  const sets: ConceptId[][] = [];
  if (track.id === "roots") {
    const parts: readonly (readonly RootConcept[])[] = kind === "plain" ? COMPOUNDS : kind === "boss" ? BOSS_COMPOUNDS : [];
    for (const p of parts) for (const s of SIGNALS) sets.push([...p, s]);
  } else {
    for (const pair of RAIL_PAIRS) {
      if (kind === "negated") sets.push([...pair, "not"]);
      else for (const color of RAIL_COLORS) sets.push(kind === "boss" ? [color, ...pair, "not"] : [color, ...pair]);
    }
  }
  return sets.map((s) => arrange(track, kind, s)).filter((u): u is Utterance => u !== null);
}

/** True when the word classes follow one of the line's real sentence patterns. */
export function isGrammatical(track: Track, concepts: readonly ConceptId[]): boolean {
  const classes = concepts.map((c) => classOf(track, c));
  return Object.values(track.grammar).some(
    (pattern) => pattern !== null && pattern.length === classes.length && pattern.every((cls, i) => cls === classes[i]),
  );
}

// ── Concept artwork ─────────────────────────────────────────────────────────

/** `t` tinted fill + ink outline, `w` cream fill + outline, `l` ink line, `k` solid ink. */
export type ArtLayer = readonly ["t" | "w" | "l" | "k", string];

const DROP: readonly ArtLayer[] = [
  ["t", "M12 2.5c4 5 6.5 8.2 6.5 12a6.5 6.5 0 0 1-13 0c0-3.8 2.5-7 6.5-12z"], ["l", "M8.6 14.5c0 2 1.2 3.4 3 3.7"],
];
const dot = (x: number, y: number, r: number): string => `M${x - r} ${y}a${r} ${r} 0 1 0 ${r * 2} 0a${r} ${r} 0 1 0 ${-r * 2} 0z`;

export const ART: Readonly<Record<ArtId, readonly ArtLayer[]>> = {
  red: DROP, blue: DROP, green: DROP, yellow: DROP, white: DROP,
  train: [["t", "M2.5 7.5A3 3 0 0 1 5.5 4.5H15c4 0 6.5 4.5 6.5 9V17h-19z"], ["w", "M5 7.5h4v4H5zM11 7.5h4c1.6 0 2.7 1.8 3 4h-7z"], ["l", "M2.5 14h19"], ["k", dot(7, 18.5, 2) + dot(16.5, 18.5, 2)]],
  express: [["t", "M5 7.5c6-1.8 12 .2 17.3 9H5z"], ["w", "M7.5 9.3c3-.5 5.8 0 8.3 2.2H7.5z"], ["l", "M.8 8.5h2.6M.8 12h2.6M.8 15.5h2.6"], ["k", dot(9, 18.3, 1.8) + dot(16.5, 18.3, 1.8)]],
  suitcase: [["l", "M9 7.5V4.5h6v3"], ["t", "M4 7.5h16a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 20 20H4a1.5 1.5 0 0 1-1.5-1.5V9A1.5 1.5 0 0 1 4 7.5z"], ["l", "M7 7.5V20M17 7.5V20"], ["w", "M10.5 11.5h3v3h-3z"]],
  door: [["w", "M4.5 2.5h15v19h-15z"], ["t", "M7 5h10v16.5H7z"], ["l", "M9.3 7.5h5.4v4.5H9.3z"], ["k", dot(14.8, 14.8, 1)]],
  ticket: [["t", "M2.5 7h19v3.2a1.8 1.8 0 0 0 0 3.6V17h-19v-3.2a1.8 1.8 0 0 0 0-3.6z"], ["l", "M15.5 8.5v1.5M15.5 11.3v1.5M15.5 14v1.5M6 10.5h6M6 13.5h4"]],
  umbrella: [["l", "M12 11.5v7.3c0 2.6 3.6 2.6 3.6 0M12 4V2.3"], ["t", "M12 4c5.5 0 9.5 3.8 9.5 8.8-1.6-1.7-3.3-1.7-4.7 0-1.5-1.7-3.3-1.7-4.8 0-1.5-1.7-3.3-1.7-4.8 0-1.4-1.7-3.1-1.7-4.7 0C2.5 7.8 6.5 4 12 4z"]],
  go: [["t", "M3 9h9V4.5l9 7.5-9 7.5V15H3z"]],
  stop: [["t", "M8 2.5h8L21.5 8v8L16 21.5H8L2.5 16V8z"], ["w", "M7 10.3h10v3.4H7z"]],
  open: [["w", "M9.2 4h5.6v16H9.2z"], ["t", "M7.8 9.2H6.4V5L1 12l5.4 7v-4.2h1.4zM16.2 9.2h1.4V5L23 12l-5.4 7v-4.2h-1.4z"]],
  close: [["k", "M10.7 3h2.6v18h-2.6z"], ["t", "M1.2 9.2h2.2V5L9.4 12l-6 7v-4.2H1.2zM22.8 9.2h-2.2V5L14.6 12l6 7v-4.2h2.2z"]],
  load: [["w", "M3.5 13h17v8h-17z"], ["t", "M10 2.5h4V8h3.5L12 14.5 6.5 8H10z"]],
  show: [["w", "M1.8 12C6 5 18 5 22.2 12 18 19 6 19 1.8 12z"], ["t", dot(12, 12, 3.6)], ["k", dot(12, 12, 1.4)]],
  not: [["t", dot(12, 12, 9.6)], ["w", "M8.8 6.6 12 9.8 15.2 6.6 17.4 8.8 14.2 12 17.4 15.2 15.2 17.4 12 14.2 8.8 17.4 6.6 15.2 9.8 12 6.6 8.8z"]],
  far: [["k", dot(3.8, 17.8, 1.9)], ["l", "M7.5 18.5h1.3M10.5 18.5h1.3"], ["t", "M12.5 19.5 17 8.5l5 11z"], ["l", "M17 8.5V3.5l3.5 1.5L17 6.5M2 21.5h20"]],
  small: [["w", dot(12, 12, 9.5)], ["l", "M12 5v3M12 16v3M5 12h3M16 12h3"], ["k", dot(12, 12, 1.5)]],
  self: [["t", dot(12, 9.5, 3.2)], ["t", "M5.5 21c0-8 13-8 13 0z"], ["l", "M3 11C3 .8 21 .8 21 11M18.5 8.7 21 11.2l2-2.8"]],
  two: [["t", dot(6.8, 12, 4.8)], ["t", dot(17.2, 12, 4.8)]],
  against: [["t", "M12 2.5 20.5 5.5V12c0 5-4 8-8.5 9.5C7.5 20 3.5 17 3.5 12V5.5z"], ["l", "M8.5 8.5l7 7M15.5 8.5l-7 7"]],
  light: [["l", "M12 1.5v3M12 19.5v3M1.5 12h3M19.5 12h3M4.6 4.6l2 2M17.4 17.4l2 2M19.4 4.6l-2 2M6.6 17.4l-2 2"], ["t", dot(12, 12, 4.8)]],
  heat: [["t", "M12 2c1 4.5 6.5 6.5 6.5 12.5a6.5 6.5 0 0 1-13 0c0-3 1.5-4.8 2.8-6.3.4 1.5 1 2.3 2 2.8C10 8 10 5 12 2z"], ["w", "M12 13c.5 2 2.6 2.6 2.6 5a2.6 2.6 0 0 1-5.2 0c0-2 1.8-2.8 2.6-5z"]],
  water: [["l", "M2 7c2.5-3 5-3 7.5 0s5 3 7.5 0 3.5-2.5 5-1.5"], ["t", "M2 12.5c2.5-3 5-3 7.5 0s5 3 7.5 0c1.5-1.8 3.5-2.5 5-1.5v10H2z"]],
  time: [["t", dot(12, 12, 9.5)], ["w", dot(12, 12, 6.8)], ["l", "M12 7.5V12l3.5 2"]],
  life: [["l", "M12 21.5V11"], ["t", "M12 13C12 8 8.5 5.5 3 5.5 3 11 6.5 13 12 13zM12 10c0-5 3.5-7.5 9-7.5C21 8 17.5 10 12 10z"], ["l", "M6 21.5h12"]],
  across: [["w", "M1.5 15h6v6h-6zM16.5 15h6v6h-6z"], ["l", "M4.5 12C6 3.5 18 3.5 19.5 11.5M16.3 9l3.3 3 2.4-3.8"]],
  spark: [["t", "M13.5 1.5 4.5 13.5H11L9.5 22.5l10-13H13z"]],
  write: [["t", "M3 21l1.5-6L16 3.5 20.5 8 9 19.5z"], ["l", "M13.5 6l4.5 4.5M4.5 15 9 19.5M13 21.5h8.5"]],
  look: [["w", "M1.8 12C6 5 18 5 22.2 12 18 19 6 19 1.8 12z"], ["t", dot(12, 12, 3.6)], ["k", dot(12, 12, 1.4)]],
  measure: [["t", "M1.5 8h21v8.5h-21z"], ["l", "M5 8v4M8.5 8v2.5M12 8v4M15.5 8v2.5M19 8v4"]],
  wheel: [["t", dot(12, 12, 9.5)], ["w", dot(12, 12, 6.5)], ["l", "M12 5.5v13M5.5 12h13M7.4 7.4l9.2 9.2M16.6 7.4l-9.2 9.2"], ["k", dot(12, 12, 1.7)]],
  feeling: [["t", "M12 21C5 16 2 12.5 2 8.5 2 3.5 9 2 12 7c3-5 10-3.5 10 1.5 0 4-3 7.5-10 12.5z"]],
  carry: [["t", "M6 2.5h12v9H6z"], ["l", "M12 2.5v4M2.5 10.5v4c0 2 1.5 3 3.5 3h12c2 0 3.5-1 3.5-3v-4M8 17.5v4M16 17.5v4"]],
  sound: [["t", "M2.5 9H7l5.5-5v16L7 15H2.5z"], ["l", "M15.5 9c1.5 1.8 1.5 4.2 0 6M18.5 6.5c3 3.3 3 7.7 0 11"]],
  flow: [["l", "M1.5 5.5c3-2.5 5 2.5 8 0M1.5 18.5c3-2.5 5 2.5 8 0"], ["t", "M2 9.5h10V5l9.5 7-9.5 7v-4.5H2z"]],
  stand: [["t", "M4.5 3h15v3.5h-15zM7 6.5h10v11H7zM4.5 17.5h15V21h-15z"], ["l", "M10.3 8.5v7M13.7 8.5v7"]],
  gate: [["t", "M3 3h7.5v18H3zM13.5 3H21v18h-7.5z"], ["l", "M3 8h7.5M13.5 8H21"]],
  foot: [["t", "M9 3c4 0 5 4 4.5 8-.3 2.5 6.5 3 6.5 7 0 2-1.5 3-4 3H8c-2 0-3-1.5-3-4C5 12 5 3 9 3z"]],
  blade: [["t", "M4 20 17 3c3 3 3 7 0 10z"], ["l", "M2.5 21.5 8 16"]],
};

/** Ligne claire fills. Colours stay literal; every other concept gets a stable, quiet tint. */
export const TINT: Readonly<Partial<Record<ArtId, string>>> = {
  red: "#d8432f", blue: "#3277bd", green: "#3f935e", yellow: "#f0b62f", white: "#fffdf6",
  go: "#3f935e", flow: "#3f935e", stop: "#d8432f", stand: "#d8432f", not: "#d8432f", open: "#e39a3b", close: "#7a6bb0",
  load: "#4e8fa8", show: "#5a9fb8", look: "#5a9fb8", far: "#8fb58a", small: "#f4e6c4", self: "#e8a06a", two: "#e8a06a",
  against: "#7a6bb0", light: "#f5c945", heat: "#ea6a3a", water: "#62acd0", time: "#cfa24a", life: "#6fae62", across: "#c98a4b",
  spark: "#f5c945", write: "#e8b04a", measure: "#efc96a", wheel: "#b98452", feeling: "#df6b74", carry: "#c98a4b", sound: "#8f86c4",
  gate: "#b98452", foot: "#e8b48a", blade: "#b9c4c9",
};
export const PLAIN_TINT = "#d3ccbf";
