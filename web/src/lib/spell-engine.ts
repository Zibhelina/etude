// Pure TypeScript offline multilingual spelling & diacritic engine.
// Zero DOM, React, or Web Worker dependencies so unit tests and Web Workers
// import it directly.
import type { PlannedLocale } from "../../../src/i18n/locales.ts";
import {
  applyComposerCorrection,
  extractTargetWord,
  isComposerVocabularyWord,
  isInsideCodeOrSpecial,
  isMissingInternalLetter,
  WORD_CHAR_RE,
  type ComposerCorrection,
  type CorrectionKind,
  type CorrectionLang,
} from "./composer-spellcheck.ts";

export type { ComposerCorrection, CorrectionKind, CorrectionLang };
export { applyComposerCorrection };

export type SpellLocaleMode =
  | "latin-fold"
  | "vi-conservative"
  | "plain"
  | "cyrillic-yo"
  | "cyrillic"
  | "indic"
  | "ime";

export const SPELL_LOCALE_MODE: Record<PlannedLocale, SpellLocaleMode> = {
  "pt-BR": "latin-fold",
  es: "latin-fold",
  fr: "latin-fold",
  de: "latin-fold",
  it: "latin-fold",
  nl: "latin-fold",
  pl: "latin-fold",
  tr: "latin-fold",
  vi: "vi-conservative",
  en: "plain",
  id: "plain",
  ru: "cyrillic-yo",
  uk: "cyrillic",
  hi: "indic",
  ja: "ime",
  ko: "ime",
  "zh-CN": "ime",
  "zh-TW": "ime",
};

/** Matches any Unicode letter, combining mark (including Devanagari matras), or apostrophe. */
export { WORD_CHAR_RE };
const LETTER_RE = /\p{L}/u;
const COMBINING_MARK_RE = /\p{Mn}/gu;
const ANY_DIACRITIC_RE = /\p{M}/u;
const TOKEN_SCAN_RE = /[\p{L}\p{M}']+/gu;
const CAMEL_CASE_RE = /\p{Ll}\p{Lu}/u;
const DIGIT_RE = /\p{N}/u;
const UPPER_START_RE = /^\p{Lu}/u;
const SENTENCE_BREAK_RE = /[.?!;\n]/;

const SYMSPELL_MAX_WORDS = 18_000;
const SYMSPELL_PREFIX_LEN = 7;
const SYMSPELL_DIST2_MIN_ZIPF = 42;
const SYMSPELL_TIE_RANK_GAP = 0.065;
const SYMSPELL_ZIPF_WEIGHT = 0.012;
const KEYSMASH_MIN_PREFIX_ZIPF = 42;
const LATIN_FOLD_RATIO = 4.0;
const VI_FOLD_RATIO = 12.0;

/** High-confidence unambiguous typos not yet present in v1 .dict packs. */
const SUPPLEMENTAL_TYPOS: Partial<Record<PlannedLocale, Readonly<Record<string, string>>>> = {
  en: {
    gud: "good",
    helo: "hello",
    yuo: "you",
    wiht: "with",
    jsut: "just",
    thier: "their",
    untill: "until",
    togehter: "together",
  },
  "pt-BR": {
    brigdo: "obrigado",
    amnha: "amanhã",
    consertndo: "consertando",
  },
};

/** QWERTY adjacency map for weighted single-letter substitution cost. */
const QWERTY_NEIGHBORS: Record<string, string> = {
  q: "wa",
  w: "qeas",
  e: "wrsd",
  r: "etdf",
  t: "ryfg",
  y: "tugh",
  u: "yihj",
  i: "uojk",
  o: "ipkl",
  p: "ol",
  a: "qwsz",
  s: "qweadzx",
  d: "wersfxc",
  f: "ertdgcv",
  g: "rtyfhvb",
  h: "tyugjbn",
  j: "yuihknm",
  k: "uiojlm",
  l: "iopk",
  z: "asx",
  x: "zsdc",
  c: "xdfv",
  v: "cfgb",
  b: "vghn",
  n: "bhjm",
  m: "njk",
};

/** Productive derivational/inflectional suffixes never stripped as trailing keysmash. */
const PRODUCTIVE_SUFFIXES = new Set([
  "es", "ed", "er", "ly", "al", "ic", "en", "fy", "or", "am",
  "ing", "ion", "ity", "ive", "ous", "ful", "ist", "ism", "ize", "ise", "ish", "ary", "ory",
  "ers", "est", "ram", "vam", "mos", "dor",
  "ings", "ized", "izes", "ised", "ises", "ally", "ical", "ance", "ence",
  "tion", "sion", "ment", "ness", "able", "ible", "less", "ship", "ward",
  "ar", "ir", "os", "as", "is", "ns", "ao", "oe", "ez", "ia",
  "ado", "ada", "ido", "ida", "ndo", "cao", "sao", "oes", "ais", "eis", "ois", "uis", "ear", "iar",
  "ando", "endo", "indo", "inho", "inha", "avel", "ivel", "eiro", "eira", "aria", "agem",
  "avam", "aram", "eram", "iram", "dora", "mente",
]);

function isQwertyNeighbor(a: string, b: string): boolean {
  const row = QWERTY_NEIGHBORS[a];
  return row !== undefined && row.includes(b);
}

/**
 * Classifies a Damerau-Levenshtein match into a weighted typo cost so obvious mechanical
 * errors (transpositions, doubled letters, trailing stray keys, nearby QWERTY keys) beat
 * implausible far-keyboard edits and break singular/plural Zipf ties cleanly.
 */
function weightedEditCost(
  typed: string,
  cand: string,
  dist: number,
  mode: SpellLocaleMode,
): number {
  if (mode === "indic") return dist;
  if (dist === 1) {
    if (isAdjacentTransposition(typed, cand, mode)) return 0.6;
    const lt = typed.length;
    const lc = cand.length;
    let cost = 1.0;
    if (lt === lc) {
      let diff = -1;
      for (let i = 0; i < lt; i++) {
        if (typed.charCodeAt(i) !== cand.charCodeAt(i)) {
          diff = i;
          break;
        }
      }
      if (diff >= 0) {
        cost = isQwertyNeighbor(typed[diff], cand[diff]) ? 0.86 : 1.14;
        if (diff === 0) cost += 0.24;
      }
      return cost;
    }
    if (lt === lc + 1) {
      // Extra typed character
      let i = 0;
      while (i < lc && typed.charCodeAt(i) === cand.charCodeAt(i)) i++;
      if (i === lc) {
        // Extra char at end: doubled final letter (coisaa -> coisa) or stray key (diferentej -> diferente)
        if (lc > 0 && typed.charCodeAt(lc) === typed.charCodeAt(lc - 1)) return 0.68;
        return typed[lc] === "s" ? 0.92 : 0.78;
      }
      // Doubled internal letter (e.g. helllo -> hello)
      if ((i > 0 && typed.charCodeAt(i) === typed.charCodeAt(i - 1)) || typed.charCodeAt(i) === typed.charCodeAt(i + 1)) {
        return 0.68;
      }
      return i === 0 ? 1.24 : 0.94;
    }
    if (lc === lt + 1) {
      // Missing character from candidate
      let i = 0;
      while (i < lt && typed.charCodeAt(i) === cand.charCodeAt(i)) i++;
      // Missing doubled letter (helo -> hello, tomorow -> tomorrow, programing -> programming)
      if ((i > 0 && cand.charCodeAt(i) === cand.charCodeAt(i - 1)) || (i + 1 < lc && cand.charCodeAt(i) === cand.charCodeAt(i + 1))) {
        return 0.68;
      }
      if (i > 0 && i < lt) return 0.84;
      return i === 0 ? 1.24 : 0.96;
    }
    return cost;
  }
  // dist === 2
  let cost = typed.startsWith(cand) ? 1.62 : 2.0;
  if (typed.length > 0 && cand.length > 0 && typed.charCodeAt(0) !== cand.charCodeAt(0)) {
    const initialSwap =
      typed.length > 1 &&
      cand.length > 1 &&
      typed.charCodeAt(0) === cand.charCodeAt(1) &&
      typed.charCodeAt(1) === cand.charCodeAt(0);
    if (!initialSwap) cost += 0.24;
  }
  return cost;
}

/** O(log N) check whether `prefix` is a strict prefix of any key in `sortedKeys`. */
function hasLongerPrefix(sortedKeys: readonly string[], prefix: string): boolean {
  let lo = 0;
  let hi = sortedKeys.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (sortedKeys[mid] < prefix) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < sortedKeys.length; i++) {
    const k = sortedKeys[i];
    if (!k.startsWith(prefix)) return false;
    if (k.length > prefix.length) return true;
  }
  return false;
}

/** Universal casual chat abbreviations that should never be flagged across languages. */
const CHAT_SLANG_ALLOW = new Set<string>([
  "ok", "lol", "lmao", "rofl", "idk", "btw", "imo", "imho", "tbh", "fyi", "asap",
  "pls", "plz", "thx", "ty", "np", "yw", "brb", "nvm", "afk", "omg", "wtf",
  "vc", "vcs", "tb", "tmb", "tbm", "pq", "qd", "qnd", "msm", "mto", "mt",
  "blz", "vlw", "flw", "pfv", "pf", "obg", "tmj", "dps", "hj", "fds", "sla", "mds",
  "kk", "kkk", "kkkk",
]);

/** Common English -avel/-ivel words protected from the conservative pt-BR fallback suffix rule. */
const PT_SUFFIX_BLOCK = new Set<string>([
  "unravel", "caravel", "dishevel", "bedevil", "daredevil",
]);

/** High-signal left determiners/prepositions allowing cognate accent restoration (e.g. "o video" -> "vídeo"). */
const COGNATE_DETERMINERS: Partial<Record<PlannedLocale, ReadonlySet<string>>> = {
  "pt-BR": new Set([
    "o", "a", "os", "as", "um", "uma", "uns", "umas", "esse", "essa", "esses", "essas",
    "este", "esta", "estes", "estas", "aquele", "aquela", "no", "na", "nos", "nas",
    "do", "da", "dos", "das", "pelo", "pela", "num", "numa", "pro", "pra",
    "meu", "minha", "seu", "sua", "nosso", "nossa",
  ]),
  es: new Set([
    "el", "la", "los", "las", "un", "una", "unos", "unas", "este", "esta", "estos", "estas",
    "ese", "esa", "esos", "esas", "aquel", "aquella", "del", "al", "mi", "tu", "su",
    "nuestro", "nuestra",
  ]),
  fr: new Set([
    "le", "la", "les", "un", "une", "des", "ce", "cet", "cette", "ces", "du", "au", "aux",
    "mon", "ma", "mes", "ton", "ta", "tes", "son", "sa", "ses", "notre", "votre", "leur",
  ]),
  it: new Set([
    "il", "lo", "la", "gli", "le", "un", "uno", "una", "questo", "questa", "quel", "quello",
    "quella", "del", "dello", "della", "nel", "nello", "nella", "sul", "sulla",
  ]),
  de: new Set([
    "der", "die", "das", "den", "dem", "des", "ein", "eine", "einen", "einem", "einer",
    "dieser", "diese", "dieses", "mein", "meine", "dein", "deine", "sein", "seine", "ihr", "ihre",
  ]),
  nl: new Set(["de", "het", "een", "deze", "dit", "die", "dat", "mijn", "jouw", "zijn", "haar"]),
  pl: new Set(["ten", "ta", "to", "tego", "tej", "tym", "mój", "moja", "moje"]),
  tr: new Set(["bu", "şu", "bir"]),
};

const NON_NFD_FOLD_RE = /[łđıßœæĳ]/g;
const NON_NFD_FOLD_MAP: Record<string, string> = {
  "ł": "l",
  "đ": "d",
  "ı": "i",
  "ß": "ss",
  "œ": "oe",
  "æ": "ae",
  "ĳ": "ij",
};

const DE_DIGRAPH_RE = /[äöüß]/g;
const DE_DIGRAPH_MAP: Record<string, string> = {
  "ä": "ae",
  "ö": "oe",
  "ü": "ue",
  "ß": "ss",
};

const DE_UMLAUT_TEST_RE = /[äöüÄÖÜ]/;

let hiSegmenter: Intl.Segmenter | null | undefined;
function getHindiSegmenter(): Intl.Segmenter | null {
  if (hiSegmenter !== undefined) return hiSegmenter;
  hiSegmenter =
    typeof Intl !== "undefined" && typeof Intl.Segmenter === "function"
      ? new Intl.Segmenter("hi", { granularity: "grapheme" })
      : null;
  return hiSegmenter;
}

function splitUnits(word: string, mode?: SpellLocaleMode): string[] {
  if (mode === "indic") {
    const seg = getHindiSegmenter();
    if (seg) {
      const out: string[] = [];
      for (const part of seg.segment(word)) out.push(part.segment);
      return out;
    }
  }
  return Array.from(word);
}

/** Lowercases NFC text while avoiding the stray U+0307 JS appends for Turkish dotted İ. */
function normalizeLower(s: string, locale?: string): string {
  const nfc = s.normalize("NFC").replace(/\u0130/g, "i");
  return (locale === "tr" ? nfc.replace(/I/g, "\u0131") : nfc).toLowerCase();
}

function isLocaleValidWord(loc: IndexedLocale, word: string, low: string): boolean {
  if (loc.validWords.has(low)) return true;
  if (loc.locale === "tr" && word.includes("I")) {
    return loc.validWords.has(normalizeLower(word, "tr"));
  }
  return false;
}

function upperForLocale(s: string, locale?: string): string {
  if (locale === "tr") {
    return s.replace(/i/g, "\u0130").replace(/\u0131/g, "I").toUpperCase();
  }
  return s.toUpperCase();
}

function upperFirst(s: string, locale?: string): string {
  if (!s) return s;
  const first = s[0];
  return upperForLocale(first, locale) + s.slice(1);
}

function extractLetters(s: string): string {
  return s.replace(/[^\p{L}]/gu, "");
}

function isAllCapsLetters(s: string): boolean {
  const letters = extractLetters(s);
  return letters.length > 1 && letters === letters.toUpperCase() && letters !== letters.toLowerCase();
}

/**
 * Preserves Title Case, ALL CAPS, or lowercase from the typed token while
 * respecting canonical capitalization (e.g. English "I'm", German nouns like
 * "Änderung", and mixed-case phrases like "tiếng Việt").
 */
export function matchCase(source: string, target: string, locale?: string): string {
  if (!source || !target) return target;
  if (/^I'[a-z]+$/.test(target)) {
    if (isAllCapsLetters(source)) return target.toUpperCase();
    return target;
  }
  if (isAllCapsLetters(source)) {
    return upperForLocale(target, locale);
  }
  const first = source[0];
  if (first && first === first.toUpperCase() && first !== first.toLowerCase()) {
    return upperFirst(target, locale);
  }
  return target;
}

/**
 * Script-safe diacritic folding key for O(1) accent restoration.
 * Returns `null` for scripts/modes where combining marks must never be stripped
 * (`indic`, `cyrillic`, `plain`, `ime`).
 */
export function foldForLocale(
  word: string,
  mode: SpellLocaleMode,
  locale?: string,
): string | null {
  if (mode === "indic" || mode === "cyrillic" || mode === "plain" || mode === "ime") {
    return null;
  }
  if (mode === "cyrillic-yo") {
    // NFC keeps й distinct from и while folding ONLY ё -> е (never strips \p{Mn}).
    return word.normalize("NFC").toLowerCase().replace(/ё/g, "е");
  }
  // latin-fold | vi-conservative
  let s = word.normalize("NFC").replace(/\u0130/g, "i");
  if (locale === "tr") {
    s = s.replace(/I/g, "i");
  }
  s = s.toLowerCase().replace(NON_NFD_FOLD_RE, (ch) => NON_NFD_FOLD_MAP[ch] ?? ch);
  return s.normalize("NFD").replace(COMBINING_MARK_RE, "");
}

/** Secondary German digraph folding key (`ä->ae`, `ö->oe`, `ü->ue`, `ß->ss`). */
export function foldGermanDigraph(word: string): string {
  return normalizeLower(word)
    .replace(DE_DIGRAPH_RE, (ch) => DE_DIGRAPH_MAP[ch] ?? ch)
    .normalize("NFD")
    .replace(COMBINING_MARK_RE, "");
}

// ---------------------------------------------------------------- Edit distance

/**
 * Computes optimal string alignment (Damerau-Levenshtein with adjacent
 * transpositions) capped at `maxDist` (returns `maxDist + 1` on early exit).
 * For `mode === "indic"`, operates on Devanagari grapheme clusters so vowel
 * matras are never detached from their base consonant.
 */
export function damerauLevenshtein(
  a: string,
  b: string,
  maxDist = 2,
  mode?: SpellLocaleMode,
): number {
  if (a === b) return 0;
  if (mode === "indic") {
    return dlArray(splitUnits(a, mode), splitUnits(b, mode), maxDist);
  }
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > maxDist) return maxDist + 1;
  if (la === 0) return lb <= maxDist ? lb : maxDist + 1;
  if (lb === 0) return la <= maxDist ? la : maxDist + 1;

  if (maxDist === 1) {
    return isEditDistOneStr(a, b) ? 1 : 2;
  }

  const inf = maxDist + 1;
  let prev2 = new Array<number>(lb + 1).fill(inf);
  let prev1 = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);

  for (let j = 0; j <= lb; j++) prev1[j] = j <= maxDist ? j : inf;

  for (let i = 1; i <= la; i++) {
    curr.fill(inf);
    const from = Math.max(1, i - maxDist);
    const to = Math.min(lb, i + maxDist);
    if (i <= maxDist) curr[0] = i;

    const ca = a.charCodeAt(i - 1);
    let rowMin = curr[0];

    for (let j = from; j <= to; j++) {
      const cb = b.charCodeAt(j - 1);
      const cost = ca === cb ? 0 : 1;
      let val = prev1[j - 1] + cost;
      const del = prev1[j] + 1;
      if (del < val) val = del;
      const ins = curr[j - 1] + 1;
      if (ins < val) val = ins;
      if (
        i > 1 &&
        j > 1 &&
        ca === b.charCodeAt(j - 2) &&
        a.charCodeAt(i - 2) === cb
      ) {
        const trans = prev2[j - 2] + 1;
        if (trans < val) val = trans;
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }

    if (rowMin > maxDist) return inf;
    const tmp = prev2;
    prev2 = prev1;
    prev1 = curr;
    curr = tmp;
  }

  return prev1[lb] <= maxDist ? prev1[lb] : inf;
}

function dlArray(a: readonly string[], b: readonly string[], maxDist: number): number {
  const la = a.length;
  const lb = b.length;
  const inf = maxDist + 1;
  if (Math.abs(la - lb) > maxDist) return inf;
  if (la === 0) return lb <= maxDist ? lb : inf;
  if (lb === 0) return la <= maxDist ? la : inf;

  let prev2 = new Array<number>(lb + 1).fill(inf);
  let prev1 = new Array<number>(lb + 1);
  let curr = new Array<number>(lb + 1);
  for (let j = 0; j <= lb; j++) prev1[j] = j <= maxDist ? j : inf;

  for (let i = 1; i <= la; i++) {
    curr.fill(inf);
    const from = Math.max(1, i - maxDist);
    const to = Math.min(lb, i + maxDist);
    if (i <= maxDist) curr[0] = i;
    let rowMin = curr[0];

    for (let j = from; j <= to; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      let val = prev1[j - 1] + cost;
      const del = prev1[j] + 1;
      if (del < val) val = del;
      const ins = curr[j - 1] + 1;
      if (ins < val) val = ins;
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        const trans = prev2[j - 2] + 1;
        if (trans < val) val = trans;
      }
      curr[j] = val;
      if (val < rowMin) rowMin = val;
    }
    if (rowMin > maxDist) return inf;
    const tmp = prev2;
    prev2 = prev1;
    prev1 = curr;
    curr = tmp;
  }

  return prev1[lb] <= maxDist ? prev1[lb] : inf;
}

function isEditDistOneStr(a: string, b: string): boolean {
  const la = a.length;
  const lb = b.length;
  if (Math.abs(la - lb) > 1 || a === b) return false;
  if (la === lb) {
    let diff = -1;
    for (let i = 0; i < la; i++) {
      if (a.charCodeAt(i) !== b.charCodeAt(i)) {
        if (diff === -1) {
          diff = i;
        } else {
          if (
            i === diff + 1 &&
            a.charCodeAt(diff) === b.charCodeAt(i) &&
            a.charCodeAt(i) === b.charCodeAt(diff)
          ) {
            for (let j = i + 1; j < la; j++) {
              if (a.charCodeAt(j) !== b.charCodeAt(j)) return false;
            }
            return true;
          }
          return false;
        }
      }
    }
    return diff !== -1;
  }
  const short = la < lb ? a : b;
  const long = la < lb ? b : a;
  let i = 0;
  let j = 0;
  let skipped = false;
  while (i < short.length && j < long.length) {
    if (short.charCodeAt(i) === long.charCodeAt(j)) {
      i++;
      j++;
    } else {
      if (skipped) return false;
      skipped = true;
      j++;
    }
  }
  return true;
}

function isAdjacentTransposition(a: string, b: string, mode?: SpellLocaleMode): boolean {
  if (mode === "indic") {
    const ua = splitUnits(a, mode);
    const ub = splitUnits(b, mode);
    if (ua.length !== ub.length) return false;
    let i = 0;
    while (i < ua.length && ua[i] === ub[i]) i++;
    if (i >= ua.length - 1) return false;
    if (ua[i] !== ub[i + 1] || ua[i + 1] !== ub[i]) return false;
    for (let j = i + 2; j < ua.length; j++) if (ua[j] !== ub[j]) return false;
    return true;
  }
  if (a.length !== b.length) return false;
  let i = 0;
  while (i < a.length && a.charCodeAt(i) === b.charCodeAt(i)) i++;
  if (i >= a.length - 1) return false;
  if (a.charCodeAt(i) !== b.charCodeAt(i + 1) || a.charCodeAt(i + 1) !== b.charCodeAt(i)) {
    return false;
  }
  for (let j = i + 2; j < a.length; j++) {
    if (a.charCodeAt(j) !== b.charCodeAt(j)) return false;
  }
  return true;
}

// ---------------------------------------------------------------- .dict parser

export interface DictWord {
  word: string;
  zipf: number;
}

export interface HomographRule {
  plain: string;
  replacement: string;
  wildcard: boolean;
  triggers: ReadonlySet<string>;
}

export interface ParsedSpellDict {
  locale: PlannedLocale;
  mode: SpellLocaleMode;
  words: DictWord[];
  contractions: Map<string, string>;
  phrases: Map<string, string>;
  typos: Map<string, string>;
  homographs: Map<string, HomographRule[]>;
}

type DictSection = "words" | "contractions" | "phrases" | "typos" | "homographs" | "other";

/** Parses the deterministic UTF-8 `.dict` text format emitted by `build-spell-dicts.py`. */
export function parseSpellDict(
  locale: PlannedLocale,
  mode: SpellLocaleMode,
  rawText: string,
): ParsedSpellDict {
  const words: DictWord[] = [];
  const contractions = new Map<string, string>();
  const phrases = new Map<string, string>();
  const typos = new Map<string, string>();
  const homographs = new Map<string, HomographRule[]>();

  let section: DictSection = "other";
  const lines = rawText.split(/\r?\n/);

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i].trim();
    if (!line || line.charCodeAt(0) === 35 /* '#' */) continue;

    if (line.charCodeAt(0) === 91 /* '[' */ && line.charCodeAt(line.length - 1) === 93 /* ']' */) {
      const name = line.slice(1, -1).trim().toLowerCase();
      if (
        name === "words" ||
        name === "contractions" ||
        name === "phrases" ||
        name === "typos" ||
        name === "homographs"
      ) {
        section = name;
      } else {
        section = "other";
      }
      continue;
    }

    if (section === "other") continue;

    const tab1 = line.indexOf("\t");
    if (tab1 <= 0) continue;
    const col0 = line.slice(0, tab1).trim();
    if (!col0) continue;

    if (section === "words") {
      const rest = line.slice(tab1 + 1);
      const tab2 = rest.indexOf("\t");
      const rawZipf = (tab2 >= 0 ? rest.slice(0, tab2) : rest).trim();
      const parsed = Number(rawZipf);
      const zipf = Number.isFinite(parsed) ? Math.round(parsed) : 0;
      words.push({ word: col0.normalize("NFC"), zipf });
    } else if (section === "contractions") {
      const repl = line.slice(tab1 + 1).trim().normalize("NFC");
      if (repl) contractions.set(normalizeLower(col0), repl);
    } else if (section === "phrases") {
      const repl = line.slice(tab1 + 1).trim().normalize("NFC");
      const key = normalizeLower(col0).replace(/\s+/g, " ");
      if (repl && key.includes(" ")) phrases.set(key, repl);
    } else if (section === "typos") {
      const repl = line.slice(tab1 + 1).trim().normalize("NFC");
      if (repl) typos.set(normalizeLower(col0), repl);
    } else if (section === "homographs") {
      const tab2 = line.indexOf("\t", tab1 + 1);
      if (tab2 <= tab1 + 1) continue;
      const repl = line.slice(tab1 + 1, tab2).trim().normalize("NFC");
      const rawTriggers = line.slice(tab2 + 1).trim();
      if (!repl || !rawTriggers) continue;
      const plain = normalizeLower(col0);
      let wildcard = false;
      const triggers = new Set<string>();
      for (const part of rawTriggers.split(",")) {
        const t = part.trim();
        if (!t) continue;
        if (t === "*") wildcard = true;
        else triggers.add(normalizeLower(t));
      }
      if (!wildcard && triggers.size === 0) continue;
      let list = homographs.get(plain);
      if (!list) {
        list = [];
        homographs.set(plain, list);
      }
      list.push({ plain, replacement: repl, wildcard, triggers });
    }
  }

  return { locale, mode, words, contractions, phrases, typos, homographs };
}

// ---------------------------------------------------------------- Indexed pack & SymSpell

interface FoldCandidate {
  word: string;
  low: string;
  zipf: number;
}

interface SymSpellIndex {
  words: string[];
  keys: string[];
  sortedKeys: string[];
  exactKeyIdx: Map<string, number>;
  keyLens: Int32Array;
  zipfs: Int32Array;
  deletes: Map<string, number | number[]>;
  seenEpoch: Uint32Array;
  epoch: number;
}

interface IndexedLocale {
  locale: PlannedLocale;
  mode: SpellLocaleMode;
  rawWords: DictWord[];
  validWords: Set<string>;
  foldMap: Map<string, FoldCandidate[]>;
  digraphMap: Map<string, FoldCandidate[]> | null;
  contractions: Map<string, string>;
  phrases: Map<string, string>;
  typos: Map<string, string>;
  homographs: Map<string, HomographRule[]>;
  sym: SymSpellIndex | null;
}

function insertFoldCandidate(
  map: Map<string, FoldCandidate[]>,
  key: string,
  word: string,
  low: string,
  zipf: number,
): void {
  const bucket = map.get(key);
  if (!bucket) {
    map.set(key, [{ word, low, zipf }]);
    return;
  }
  // Deduplicate casing variants (e.g. änderung vs Änderung) keeping highest-zipf canonical casing.
  for (let i = 0; i < bucket.length; i++) {
    if (bucket[i].low === low) {
      if (zipf > bucket[i].zipf || (zipf === bucket[i].zipf && UPPER_START_RE.test(word))) {
        bucket[i] = { word, low, zipf };
        if (i === 1 && bucket[1].zipf > bucket[0].zipf) {
          const tmp = bucket[0];
          bucket[0] = bucket[1];
          bucket[1] = tmp;
        }
      }
      return;
    }
  }
  if (bucket.length === 1) {
    if (zipf > bucket[0].zipf) bucket.unshift({ word, low, zipf });
    else bucket.push({ word, low, zipf });
    return;
  }
  if (zipf > bucket[0].zipf) {
    bucket[1] = bucket[0];
    bucket[0] = { word, low, zipf };
  } else if (zipf > bucket[1].zipf) {
    bucket[1] = { word, low, zipf };
  }
}

function addDeleteKey(map: Map<string, number | number[]>, key: string, idx: number): void {
  const existing = map.get(key);
  if (existing === undefined) {
    map.set(key, idx);
  } else if (typeof existing === "number") {
    if (existing !== idx) map.set(key, [existing, idx]);
  } else {
    if (existing[existing.length - 1] !== idx) existing.push(idx);
  }
}

function emitDeletesStr(
  prefix: string,
  depth: 1 | 2,
  onKey: (k: string) => void,
): void {
  const n = prefix.length;
  onKey(prefix);
  for (let i = 0; i < n; i++) {
    const d1 = prefix.slice(0, i) + prefix.slice(i + 1);
    onKey(d1);
    if (depth === 2 && d1.length > 1) {
      for (let j = i; j < d1.length; j++) {
        onKey(d1.slice(0, j) + d1.slice(j + 1));
      }
    }
  }
}

function emitDeletesUnits(
  units: readonly string[],
  depth: 1 | 2,
  onKey: (k: string) => void,
): void {
  const n = Math.min(units.length, SYMSPELL_PREFIX_LEN);
  const p = units.slice(0, n);
  onKey(p.join(""));
  for (let i = 0; i < n; i++) {
    const d1 = p.slice(0, i).concat(p.slice(i + 1));
    onKey(d1.join(""));
    if (depth === 2 && d1.length > 1) {
      for (let j = i; j < d1.length; j++) {
        const d2 = d1.slice(0, j).concat(d1.slice(j + 1));
        onKey(d2.join(""));
      }
    }
  }
}

function buildSymSpellIndex(loc: IndexedLocale): SymSpellIndex {
  const { rawWords, mode, locale } = loc;
  // Sort a shallow copy by zipf desc if not already ordered, then take top 18k.
  let sorted = rawWords;
  for (let i = 1; i < rawWords.length; i++) {
    if (rawWords[i].zipf > rawWords[i - 1].zipf) {
      sorted = [...rawWords].sort((a, b) => b.zipf - a.zipf);
      break;
    }
  }

  const limit = Math.min(sorted.length, SYMSPELL_MAX_WORDS);
  const words: string[] = [];
  const keys: string[] = [];
  const lens: number[] = [];
  const zipfsList: number[] = [];
  const seenLow = new Set<string>();
  const deletes = new Map<string, number | number[]>();
  const exactKeyIdx = new Map<string, number>();
  const allPrefixKeys = new Set<string>();
  const useFold = mode === "latin-fold" || mode === "cyrillic-yo";

  for (let i = 0; i < sorted.length; i++) {
    const entry = sorted[i];
    const low = normalizeLower(entry.word);
    if (seenLow.has(low)) continue;
    seenLow.add(low);

    const key = useFold ? (foldForLocale(entry.word, mode, locale) ?? low) : low;
    const isIndic = mode === "indic";
    const units = isIndic ? splitUnits(key, mode) : null;
    const keyLen = units ? units.length : key.length;
    if (keyLen < 4) continue;
    allPrefixKeys.add(key);

    if (i >= limit) continue;

    const idx = words.length;
    words.push(entry.word);
    keys.push(key);
    if (!exactKeyIdx.has(key)) exactKeyIdx.set(key, idx);
    lens.push(keyLen);
    zipfsList.push(entry.zipf);

    // Distance-2 corrections trigger for length >= 6 queries against zipf >= 42 words
    // (minimum matching dict word length is 6 - 2 = 4). Skipping depth-2 keys on low-frequency
    // words keeps index build time and RAM lean without losing real recall.
    const depth: 1 | 2 = entry.zipf >= SYMSPELL_DIST2_MIN_ZIPF && keyLen >= 4 ? 2 : 1;
    if (units) {
      emitDeletesUnits(units, depth, (k) => addDeleteKey(deletes, k, idx));
    } else {
      const prefix = key.length > SYMSPELL_PREFIX_LEN ? key.slice(0, SYMSPELL_PREFIX_LEN) : key;
      emitDeletesStr(prefix, depth, (k) => addDeleteKey(deletes, k, idx));
    }
  }

  const sortedKeys = [...allPrefixKeys].sort();

  return {
    words,
    keys,
    sortedKeys,
    exactKeyIdx,
    keyLens: Int32Array.from(lens),
    zipfs: Int32Array.from(zipfsList),
    deletes,
    seenEpoch: new Uint32Array(words.length),
    epoch: 0,
  };
}

function indexPack(pack: ParsedSpellDict): IndexedLocale {
  const validWords = new Set<string>();
  const foldMap = new Map<string, FoldCandidate[]>();
  const canFold =
    pack.mode === "latin-fold" ||
    pack.mode === "vi-conservative" ||
    pack.mode === "cyrillic-yo";
  const digraphMap = pack.locale === "de" ? new Map<string, FoldCandidate[]>() : null;

  for (let i = 0; i < pack.words.length; i++) {
    const { word, zipf } = pack.words[i];
    const low = normalizeLower(word, pack.locale);
    if (!low) continue;
    validWords.add(low);

    if (canFold) {
      const folded = foldForLocale(word, pack.mode, pack.locale);
      if (folded && folded !== low) {
        insertFoldCandidate(foldMap, folded, word, low, zipf);
      }
    }
    if (digraphMap && DE_UMLAUT_TEST_RE.test(word)) {
      const dg = foldGermanDigraph(word);
      if (dg && dg !== low) {
        insertFoldCandidate(digraphMap, dg, word, low, zipf);
      }
    }
  }

  return {
    locale: pack.locale,
    mode: pack.mode,
    rawWords: pack.words,
    validWords,
    foldMap,
    digraphMap,
    contractions: pack.contractions,
    phrases: pack.phrases,
    typos: pack.typos,
    homographs: pack.homographs,
    sym: null,
  };
}

// ---------------------------------------------------------------- Extraction & guards

function trimOuterApostrophes(text: string, start: number, end: number): { start: number; end: number } | null {
  while (start < end && text[start] === "'") start++;
  while (end > start && text[end - 1] === "'") end--;
  return start < end ? { start, end } : null;
}

function extractPrevAdjacentWord(text: string, wordStart: number): { start: number; end: number; word: string } | null {
  // Require strictly a single space so phrases never bridge punctuation or newlines.
  if (wordStart < 2 || text[wordStart - 1] !== " ") return null;
  const end = wordStart - 1;
  if (!WORD_CHAR_RE.test(text[end - 1])) return null;
  let start = end;
  while (start > 0 && WORD_CHAR_RE.test(text[start - 1])) start--;
  const trimmed = trimOuterApostrophes(text, start, end);
  if (!trimmed) return null;
  return { start: trimmed.start, end: trimmed.end, word: text.slice(trimmed.start, trimmed.end) };
}

function isUnsafeToken(word: string): boolean {
  if (!LETTER_RE.test(word)) return true;
  if (word.includes("'") || word.includes("_")) return true;
  if (DIGIT_RE.test(word)) return true;
  if (CAMEL_CASE_RE.test(word)) return true;
  const letters = extractLetters(word);
  if (
    letters.length >= 2 &&
    letters.length <= 4 &&
    letters === letters.toUpperCase() &&
    letters !== letters.toLowerCase()
  ) {
    return true;
  }
  return false;
}

function isSentenceStart(text: string, start: number): boolean {
  let i = start - 1;
  while (i >= 0 && /[ \t"'“”‘’(\[•*]/.test(text[i])) i--;
  if (i < 0) return true;
  const ch = text[i];
  if (ch === "\n" || ch === "." || ch === "?" || ch === "!") return true;
  // Markdown bullet "- " at start of line
  if (ch === "-" && (i === 0 || text[i - 1] === "\n")) return true;
  return false;
}

function hasDistinctiveMarker(tok: string, locale: PlannedLocale, active: readonly IndexedLocale[]): boolean {
  switch (locale) {
    case "hi":
      return /[\u0900-\u097f]/.test(tok);
    case "ru":
      return /[ёъыэ]/.test(tok) || (/[\u0400-\u04ff]/.test(tok) && !active.some((l) => l.locale === "uk"));
    case "uk":
      return /[іїєґ]/.test(tok) || (/[\u0400-\u04ff]/.test(tok) && !active.some((l) => l.locale === "ru"));
    case "vi":
      return /[\u0103\u0111\u01a1\u01b0\u1ea0-\u1ef9]/.test(tok);
    case "tr":
      return /[ğşı]/.test(tok);
    case "pl":
      return /[łąęćńśźż]/.test(tok);
    case "de":
      return tok.includes("ß") || (/[äöü]/.test(tok) && !active.some((l) => l.locale === "tr"));
    case "pt-BR":
      return /[ãõ]/.test(tok);
    case "es":
      return tok.includes("ñ");
    case "fr":
      return /[œæù]/.test(tok);
    default:
      return false;
  }
}

function scoreLocalContext(
  text: string,
  start: number,
  end: number,
  active: readonly IndexedLocale[],
): Map<PlannedLocale, number> {
  const scores = new Map<PlannedLocale, number>();
  for (const l of active) scores.set(l.locale, 0);
  if (active.length === 0) return scores;

  const pt = active.find((loc) => loc.locale === "pt-BR");
  const beforeSlice = text.slice(Math.max(0, start - 160), start);
  const afterSlice = text.slice(end, Math.min(text.length, end + 160));
  const beforeRaw = (beforeSlice.match(TOKEN_SCAN_RE) ?? []).slice(-4);
  const afterRaw = (afterSlice.match(TOKEN_SCAN_RE) ?? []).slice(0, 4);

  const scoreToken = (raw: string, dist: number) => {
    const clean = normalizeLower(raw).replace(/^'+|'+$/g, "");
    if (!clean) return;
    const weight = dist <= 2 ? 3 : 1;

    let hit: IndexedLocale | null = null;
    let hits = 0;
    for (let i = 0; i < active.length; i++) {
      if (active[i].validWords.has(clean)) {
        hit = active[i];
        hits++;
        if (hits > 1) break;
      }
    }
    // Unaccented Portuguese (e.g. "nao ta") is context too, unless a dictionary owns the plain word.
    if (!hits && pt && topFoldWinner(pt.foldMap.get(clean), clean, LATIN_FOLD_RATIO)) {
      scores.set("pt-BR", (scores.get("pt-BR") ?? 0) + weight + 2);
    }
    const hasAccent = ANY_DIACRITIC_RE.test(clean.normalize("NFD"));
    if (hits === 1 && hit) {
      scores.set(hit.locale, (scores.get(hit.locale) ?? 0) + weight + (hasAccent ? 2 : 0));
    }
    for (let i = 0; i < active.length; i++) {
      const loc = active[i];
      if (hasDistinctiveMarker(clean, loc.locale, active)) {
        // Avoid double-counting the +2 bonus when already added via exclusive accented valid word.
        if (!(hits === 1 && hit === loc && hasAccent)) {
          scores.set(loc.locale, (scores.get(loc.locale) ?? 0) + 2);
        }
      }
    }
  };

  for (let i = 0; i < beforeRaw.length; i++) {
    scoreToken(beforeRaw[i], beforeRaw.length - i);
  }
  for (let i = 0; i < afterRaw.length; i++) {
    scoreToken(afterRaw[i], i + 1);
  }
  return scores;
}

function maxOtherScore(scores: Map<PlannedLocale, number>, self: PlannedLocale): number {
  let max = 0;
  for (const [k, v] of scores) {
    if (k !== self && v > max) max = v;
  }
  return max;
}

function topFoldWinner(
  cands: readonly FoldCandidate[] | undefined,
  low: string,
  minRatio: number,
): FoldCandidate | null {
  if (!cands || cands.length === 0) return null;
  const top = cands[0];
  if (top.low === low) return null;
  if (cands.length >= 2) {
    const ratio = 10 ** ((top.zipf - cands[1].zipf) / 10);
    if (ratio < minRatio) return null;
  }
  return top;
}

function fallbackPortugueseSuffix(low: string, ptScore: number, otherMax: number): string | null {
  if (low.length < 7 || !/^[a-z]+$/.test(low) || PT_SUFFIX_BLOCK.has(low)) return null;
  if (/[aeiournlpct]cao$/.test(low)) return low.slice(0, -3) + "ção";
  if (/[aeiournlpct]coes$/.test(low)) return low.slice(0, -4) + "ções";
  if (ptScore >= otherMax) {
    if (low.endsWith("avel")) return low.slice(0, -4) + "ável";
    if (low.endsWith("ivel")) return low.slice(0, -4) + "ível";
    if (low.endsWith("aveis")) return low.slice(0, -5) + "áveis";
    if (low.endsWith("iveis")) return low.slice(0, -5) + "íveis";
  }
  return null;
}

// ---------------------------------------------------------------- SpellEngine

export interface SuggestOptions {
  languages: readonly PlannedLocale[];
  accents?: boolean;
  typos?: boolean;
  dismissed?: ReadonlySet<string>;
  ignored?: ReadonlySet<string>;
}

/** Multi-language offline spelling & diacritic engine with zero-false-positive code-switching. */
export class SpellEngine {
  private readonly packs = new Map<PlannedLocale, IndexedLocale>();

  loadPack(pack: ParsedSpellDict): void {
    this.packs.set(pack.locale, indexPack(pack));
  }

  hasLocale(locale: PlannedLocale): boolean {
    return this.packs.has(locale);
  }

  unloadLocale(locale: PlannedLocale): void {
    this.packs.delete(locale);
  }

  loadedCount(): number {
    return this.packs.size;
  }

  loadedLocales(): PlannedLocale[] {
    return [...this.packs.keys()];
  }

  suggest(text: string, caret: number, opts: SuggestOptions): ComposerCorrection | null {
    if (!text || caret <= 0) return null;
    const accents = opts.accents !== false;
    const typos = opts.typos !== false;
    if (!accents && !typos) return null;

    const active: IndexedLocale[] = [];
    const seenLoc = new Set<PlannedLocale>();
    for (const id of opts.languages) {
      if (seenLoc.has(id)) continue;
      seenLoc.add(id);
      const indexed = this.packs.get(id);
      if (indexed) active.push(indexed);
    }
    if (active.length === 0) return null;

    // 1. Extract target word at caret.
    const span = extractTargetWord(text, caret);
    if (!span) return null;
    const { start, end, word, afterBoundary } = span;

    // 2. Safety guards on the active token.
    if (isUnsafeToken(word)) return null;
    if (isInsideCodeOrSpecial(text, start, end)) return null;

    const low = normalizeLower(word);
    if (opts.dismissed?.has(low) || opts.ignored?.has(low)) return null;

    // 3. Local ±4-word language context scores across active loaded locales.
    const scores = scoreLocalContext(text, start, end, active);

    // 1b. Two-word phrase lookback (`[phrases]`, e.g. Vietnamese "tieng viet" -> "tiếng Việt").
    if (accents) {
      const prevAdj = extractPrevAdjacentWord(text, start);
      if (prevAdj && !isUnsafeToken(prevAdj.word) && !isInsideCodeOrSpecial(text, prevAdj.start, end)) {
        const prevLow = normalizeLower(prevAdj.word);
        const phraseKey = `${prevLow} ${low}`;
        const hasAnyPhrase = active.some((loc) => loc.phrases.has(phraseKey));
        if (hasAnyPhrase) {
          // If the user explicitly dismissed or ignored this exact phrase, don't nag on its tail word either.
          if (opts.dismissed?.has(phraseKey) || opts.ignored?.has(phraseKey)) return null;
          if (!opts.ignored?.has(prevLow)) {
            // Score external context OUTSIDE the phrase so the phrase's own first word
            // (e.g. "cam" in "cam on") doesn't bias against its own locale.
            const phraseScores = scoreLocalContext(text, prevAdj.start, end, active);
            let bestPhrase: { locale: PlannedLocale; replacement: string; score: number } | null = null;
            for (const loc of active) {
              const repl = loc.phrases.get(phraseKey);
              if (!repl || normalizeLower(repl) === phraseKey) continue;
              const myScore = phraseScores.get(loc.locale) ?? 0;
              // Suppress a phrase if another active locale strictly owns the external context
              // AND both tokens are already valid standalone words in that winning locale.
              let blockedByOther = false;
              for (const other of active) {
                if (other === loc) continue;
                const otherScore = phraseScores.get(other.locale) ?? 0;
                if (
                  otherScore > myScore &&
                  other.validWords.has(prevLow) &&
                  other.validWords.has(low)
                ) {
                  blockedByOther = true;
                  break;
                }
              }
              if (blockedByOther) continue;
              if (!bestPhrase || myScore > bestPhrase.score) {
                bestPhrase = { locale: loc.locale, replacement: repl, score: myScore };
              }
            }
            if (bestPhrase) {
              const original = text.slice(prevAdj.start, end);
              return {
                start: prevAdj.start,
                end,
                original,
                suggestion: matchCase(original, bestPhrase.replacement, bestPhrase.locale),
                lang: bestPhrase.locale,
                kind: "diacritic",
              };
            }
          }
        }
      }
    }

    if (CHAT_SLANG_ALLOW.has(low)) return null;

    // Compute immediate previous word (empty across sentence breaks).
    let prevWord = "";
    const beforeShort = text.slice(Math.max(0, start - 60), start);
    const prevMatches = [...beforeShort.matchAll(TOKEN_SCAN_RE)];
    if (prevMatches.length > 0) {
      const last = prevMatches[prevMatches.length - 1];
      const gap = beforeShort.slice((last.index ?? 0) + last[0].length);
      if (!SENTENCE_BREAK_RE.test(gap)) {
        prevWord = normalizeLower(last[0]).replace(/^'+|'+$/g, "");
      }
    }

    // 4. Phrase-gated / context-gated [homographs] (only after boundary and when accents enabled).
    if (afterBoundary && accents) {
      let bestHomo: { locale: PlannedLocale; replacement: string; priority: number; score: number } | null = null;
      for (const loc of active) {
        const rules = loc.homographs.get(low);
        if (!rules) continue;
        const myScore = scores.get(loc.locale) ?? 0;
        const otherMax = maxOtherScore(scores, loc.locale);
        for (const rule of rules) {
          if (normalizeLower(rule.replacement) === low) continue;
          let priority = 0;
          if (prevWord && rule.triggers.has(prevWord) && myScore >= otherMax) {
            priority = 2;
          } else if (rule.wildcard && myScore > otherMax && myScore >= 2) {
            priority = 1;
          }
          if (priority === 0) continue;
          if (
            !bestHomo ||
            priority > bestHomo.priority ||
            (priority === bestHomo.priority && myScore > bestHomo.score)
          ) {
            bestHomo = { locale: loc.locale, replacement: rule.replacement, priority, score: myScore };
          }
        }
      }
      if (bestHomo) {
        return {
          start,
          end,
          original: word,
          suggestion: matchCase(word, bestHomo.replacement, bestHomo.locale),
          lang: bestHomo.locale,
          kind: "diacritic",
        };
      }
    }

    if (low.length < 2) return null;

    // 5. Union Valid-Word Check (zero false positives while code-switching!).
    let anyValid = false;
    for (const loc of active) {
      if (isLocaleValidWord(loc, word, low)) {
        anyValid = true;
        break;
      }
    }
    if (anyValid) {
      // Narrow cognate exception: word is valid in another locale (e.g. English "video"/"area"/"cafe"),
      // NOT valid unaccented in an active latin-fold locale L, local context strongly favors L,
      // AND immediately preceded by a determiner or exclusive word of L.
      if (accents && low.length >= 4 && prevWord) {
        let bestCognate: { locale: PlannedLocale; word: string; score: number; zipf: number } | null = null;
        for (const loc of active) {
          if (loc.mode !== "latin-fold" || loc.validWords.has(low)) continue;
          const myScore = scores.get(loc.locale) ?? 0;
          const otherMax = maxOtherScore(scores, loc.locale);
          if (myScore < 3 || myScore < otherMax * 2) continue;

          const dets = COGNATE_DETERMINERS[loc.locale];
          const isDeterminer = dets ? dets.has(prevWord) : false;
          const isPrevExclusive =
            loc.validWords.has(prevWord) &&
            active.every((other) => other === loc || !other.validWords.has(prevWord));
          if (!isDeterminer && !isPrevExclusive) continue;

          const key = foldForLocale(word, loc.mode, loc.locale);
          if (!key) continue;
          const winner = topFoldWinner(loc.foldMap.get(key), low, LATIN_FOLD_RATIO);
          if (!winner) continue;
          if (
            !bestCognate ||
            myScore > bestCognate.score ||
            (myScore === bestCognate.score && winner.zipf > bestCognate.zipf)
          ) {
            bestCognate = { locale: loc.locale, word: winner.word, score: myScore, zipf: winner.zipf };
          }
        }
        if (bestCognate) {
          return {
            start,
            end,
            original: word,
            suggestion: matchCase(word, bestCognate.word, bestCognate.locale),
            lang: bestCognate.locale,
            kind: "diacritic",
          };
        }
      }
      // Cross-locale context-gated exception for explicit contractions & short typos that happen
      // to be valid words in a different active locale (e.g. pt-BR "isso eh " -> "é" with en enabled,
      // en "I think dont " -> "don't" with fr enabled, en "I think im " -> "I'm" with de enabled).
      if (afterBoundary && typos) {
        let bestCross: {
          locale: PlannedLocale;
          replacement: string;
          kind: "contraction" | "typo";
          score: number;
        } | null = null;
        for (const loc of active) {
          if (loc.validWords.has(low)) continue;
          const myScore = scores.get(loc.locale) ?? 0;
          const otherMax = maxOtherScore(scores, loc.locale);
          if (myScore < 3 || myScore < otherMax * 2) continue;
          const contr = loc.contractions.get(low);
          const typo = !contr && low.length <= 5 ? loc.typos.get(low) : undefined;
          const repl = contr ?? typo;
          if (!repl || normalizeLower(repl) === low) continue;
          const kind: "contraction" | "typo" = contr ? "contraction" : "typo";
          if (
            !bestCross ||
            myScore > bestCross.score ||
            (myScore === bestCross.score && kind === "contraction" && bestCross.kind === "typo")
          ) {
            bestCross = { locale: loc.locale, replacement: repl, kind, score: myScore };
          }
        }
        if (bestCross) {
          return {
            start,
            end,
            original: word,
            suggestion: matchCase(word, bestCross.replacement, bestCross.locale),
            lang: bestCross.locale,
            kind: bestCross.kind,
          };
        }
      }
      return null;
    }

    // 6. Tier 1A — Explicit [contractions] & [typos].
    if (typos) {
      let bestContr: { locale: PlannedLocale; replacement: string; score: number } | null = null;
      for (const loc of active) {
        const repl = loc.contractions.get(low);
        if (!repl || normalizeLower(repl) === low) continue;
        const myScore = scores.get(loc.locale) ?? 0;
        const otherMax = maxOtherScore(scores, loc.locale);
        const isShort = low === "im" || low === "ive" || low.length <= 2;
        if (isShort && (!afterBoundary || myScore < otherMax)) continue;
        if (!bestContr || myScore > bestContr.score) {
          bestContr = { locale: loc.locale, replacement: repl, score: myScore };
        }
      }
      if (bestContr) {
        return {
          start,
          end,
          original: word,
          suggestion: matchCase(word, bestContr.replacement, bestContr.locale),
          lang: bestContr.locale,
          kind: "contraction",
        };
      }

      let bestTypo: { locale: PlannedLocale; replacement: string; score: number } | null = null;
      for (const loc of active) {
        const repl = loc.typos.get(low) ?? SUPPLEMENTAL_TYPOS[loc.locale]?.[low];
        if (!repl || normalizeLower(repl) === low) continue;
        const myScore = scores.get(loc.locale) ?? 0;
        if (!bestTypo || myScore > bestTypo.score) {
          bestTypo = { locale: loc.locale, replacement: repl, score: myScore };
        }
      }
      if (bestTypo) {
        return {
          start,
          end,
          original: word,
          suggestion: matchCase(word, bestTypo.replacement, bestTypo.locale),
          lang: bestTypo.locale,
          kind: "typo",
        };
      }
    }

    // 7. Tier 1B — O(1) Script-Safe Folded-Key Diacritic Restoration.
    if (accents && low.length >= 3) {
      let bestFold: { locale: PlannedLocale; word: string; score: number; zipf: number } | null = null;
      for (const loc of active) {
        if (
          loc.mode !== "latin-fold" &&
          loc.mode !== "cyrillic-yo" &&
          loc.mode !== "vi-conservative"
        ) {
          continue;
        }
        const key = foldForLocale(word, loc.mode, loc.locale);
        if (!key) continue;
        const minRatio = loc.mode === "vi-conservative" ? VI_FOLD_RATIO : LATIN_FOLD_RATIO;
        const winner = topFoldWinner(loc.foldMap.get(key), low, minRatio);
        if (!winner) continue;
        const myScore = scores.get(loc.locale) ?? 0;
        if (
          !bestFold ||
          myScore > bestFold.score ||
          (myScore === bestFold.score && winner.zipf > bestFold.zipf)
        ) {
          bestFold = { locale: loc.locale, word: winner.word, score: myScore, zipf: winner.zipf };
        }
      }
      if (bestFold) {
        return {
          start,
          end,
          original: word,
          suggestion: matchCase(word, bestFold.word, bestFold.locale),
          lang: bestFold.locale,
          kind: "diacritic",
        };
      }

      // Secondary German digraph restoration (ueber -> über, aenderung -> Änderung).
      const deLoc = active.find((l) => l.locale === "de");
      if (deLoc?.digraphMap) {
        const winner = topFoldWinner(deLoc.digraphMap.get(low), low, LATIN_FOLD_RATIO);
        if (winner) {
          return {
            start,
            end,
            original: word,
            suggestion: matchCase(word, winner.word, "de"),
            lang: "de",
            kind: "diacritic",
          };
        }
      }

      // Conservative Portuguese fallback suffix restoration for rare words beyond top 30k.
      const ptLoc = active.find((l) => l.locale === "pt-BR");
      if (ptLoc) {
        const ptScore = scores.get("pt-BR") ?? 0;
        const otherMax = maxOtherScore(scores, "pt-BR");
        const suffixFix = fallbackPortugueseSuffix(low, ptScore, otherMax);
        if (suffixFix && suffixFix !== low) {
          return {
            start,
            end,
            original: word,
            suggestion: matchCase(word, suffixFix, "pt-BR"),
            lang: "pt-BR",
            kind: "diacritic",
          };
        }
      }
    }

    // 8. Tier 2 — SymSpell Typo Correction (Weighted Edit Distance <= 2 + trailing keysmash).
    if (typos && !isComposerVocabularyWord(low)) {
      const allCaps = isAllCapsLetters(word);
      const midSentenceCap =
        !allCaps && UPPER_START_RE.test(word) && !isSentenceStart(text, start);

      // Lazily ensure SymSpell indices and check if the typed token could still be
      // a valid prefix of a longer word in ANY active language (e.g. "comp" -> "computer").
      // When it's a dead-end prefix (e.g. "morningdk", "becuse", "palavrax", "helol"),
      // we don't need to wait for Space before suggesting the fix.
      let isKnownPrefix = false;
      if (!afterBoundary && low.length >= 4) {
        for (const loc of active) {
          const sym = (loc.sym ??= buildSymSpellIndex(loc));
          if (sym.sortedKeys.length === 0) continue;
          const useFold = loc.mode === "latin-fold" || loc.mode === "cyrillic-yo";
          const qk = useFold ? (foldForLocale(word, loc.mode, loc.locale) ?? low) : low;
          if (hasLongerPrefix(sym.sortedKeys, qk)) {
            isKnownPrefix = true;
            break;
          }
        }
      }
      const allowCompletedEdits = afterBoundary || !isKnownPrefix;

      interface SymHit {
        locale: PlannedLocale;
        word: string;
        low: string;
        dist: number;
        cost: number;
        rank: number;
        zipf: number;
        score: number;
      }
      const perLocaleHits: SymHit[] = [];

      for (const loc of active) {
        if (midSentenceCap && loc.locale !== "de") continue;

        const useFold = loc.mode === "latin-fold" || loc.mode === "cyrillic-yo";
        const queryKey = useFold ? (foldForLocale(word, loc.mode, loc.locale) ?? low) : low;
        const isIndic = loc.mode === "indic";
        const queryUnits = isIndic ? splitUnits(queryKey, loc.mode) : null;
        const queryLen = queryUnits ? queryUnits.length : queryKey.length;
        if (queryLen < 4) continue;

        const allowDist2 = queryLen >= 6 && allowCompletedEdits;
        const allowGeneralDist1 = queryLen >= 4 && allowCompletedEdits;
        const maxD: 1 | 2 = allowDist2 ? 2 : 1;

        const sym = (loc.sym ??= buildSymSpellIndex(loc));
        if (sym.words.length === 0) continue;

        sym.epoch += 1;
        if (sym.epoch === 0xffffffff) {
          sym.seenEpoch.fill(0);
          sym.epoch = 1;
        }
        const epoch = sym.epoch;

        interface LocalCand {
          word: string;
          low: string;
          dist: number;
          cost: number;
          rank: number;
          zipf: number;
        }
        let best: LocalCand | null = null;
        let second: LocalCand | null = null;

        const checkIdx = (idx: number) => {
          if (sym.seenEpoch[idx] === epoch) return;
          sym.seenEpoch[idx] = epoch;

          const candLen = sym.keyLens[idx];
          if (Math.abs(candLen - queryLen) > maxD) return;

          const candWord = sym.words[idx];
          if (midSentenceCap && !UPPER_START_RE.test(candWord)) return;

          const candKey = sym.keys[idx];
          if (candKey === queryKey) return; // Pure accent difference belongs strictly to Tier 1B.

          const candZipf = sym.zipfs[idx];
          // Quick bound when we already have a dist-1 candidate.
          const effectiveMax = best && best.dist === 1 ? 1 : maxD;
          if (Math.abs(candLen - queryLen) > effectiveMax) return;

          const d = damerauLevenshtein(queryKey, candKey, effectiveMax, loc.mode);
          if (d === 0 || d > effectiveMax) return;

          if (d === 1) {
            if (!allowGeneralDist1) {
              const missingLetter = candZipf >= SYMSPELL_DIST2_MIN_ZIPF && isMissingInternalLetter(queryKey, candKey);
              if (!missingLetter && !isAdjacentTransposition(queryKey, candKey, loc.mode)) return;
            } else if (!afterBoundary && candZipf < SYMSPELL_DIST2_MIN_ZIPF && !isAdjacentTransposition(queryKey, candKey, loc.mode)) {
              return;
            } else if (queryLen === 4 && candZipf < 46 && !isAdjacentTransposition(queryKey, candKey, loc.mode)) {
              return;
            }
          }
          if (d === 2) {
            if (!allowDist2 || candZipf < SYMSPELL_DIST2_MIN_ZIPF) return;
            if (queryKey.startsWith(candKey) && PRODUCTIVE_SUFFIXES.has(queryKey.slice(candKey.length))) {
              return;
            }
          }

          const candLow = normalizeLower(candWord);
          if (candLow === low) return;

          const cost = weightedEditCost(queryKey, candKey, d, loc.mode);
          const rank = cost - (candZipf - 45) * SYMSPELL_ZIPF_WEIGHT;
          const cand: LocalCand = { word: candWord, low: candLow, dist: d, cost, rank, zipf: candZipf };

          if (!best || d < best.dist || (d === best.dist && rank < best.rank)) {
            if (best && best.low !== candLow) second = best;
            best = cand;
          } else if (
            candLow !== best.low &&
            (!second || d < second.dist || (d === second.dist && rank < second.rank))
          ) {
            second = cand;
          }
        };

        const visitKey = (k: string) => {
          const entry = sym.deletes.get(k);
          if (entry === undefined) return;
          if (typeof entry === "number") checkIdx(entry);
          else {
            for (let i = 0; i < entry.length; i++) checkIdx(entry[i]);
          }
        };

        if (queryUnits) {
          emitDeletesUnits(queryUnits, maxD, visitKey);
        } else {
          const prefix =
            queryKey.length > SYMSPELL_PREFIX_LEN
              ? queryKey.slice(0, SYMSPELL_PREFIX_LEN)
              : queryKey;
          emitDeletesStr(prefix, maxD, visitKey);
        }

        if (!best) continue;
        // Suppress genuinely ambiguous ties at the same edit distance.
        const b = best as LocalCand;
        const s = second as LocalCand | null;
        if (s && s.dist === b.dist && s.rank - b.rank < SYMSPELL_TIE_RANK_GAP) {
          continue;
        }
        perLocaleHits.push({
          locale: loc.locale,
          word: b.word,
          low: b.low,
          dist: b.dist,
          cost: b.cost,
          rank: b.rank,
          zipf: b.zipf,
          score: scores.get(loc.locale) ?? 0,
        });
      }

      if (perLocaleHits.length > 0) {
        const effectiveScore = (h: SymHit) => h.rank - Math.min(h.score, 8) * 0.06;
        perLocaleHits.sort((a, b) => {
          if (a.dist !== b.dist) return a.dist - b.dist;
          return effectiveScore(a) - effectiveScore(b);
        });
        const top = perLocaleHits[0];
        const runner = perLocaleHits[1];
        if (
          runner &&
          runner.low !== top.low &&
          runner.dist === top.dist &&
          effectiveScore(runner) - effectiveScore(top) < SYMSPELL_TIE_RANK_GAP
        ) {
          return null;
        }
        return {
          start,
          end,
          original: word,
          suggestion: matchCase(word, top.word, top.locale),
          lang: top.locale,
          kind: "typo",
        };
      }

      // 8B. Trailing keysmash rescue (e.g. "morningdkj" -> "morning", "funcionandoasdf" -> "funcionando").
      // Only fires on dead-end unknown tokens >= 7 chars whose prefix (>= 5 chars) is a high-frequency
      // valid word and whose 2-4 char tail is neither a valid word nor a productive suffix.
      if (allowCompletedEdits && word.length >= 7) {
        let bestSmash: { locale: PlannedLocale; word: string; cut: number; zipf: number; score: number } | null = null;
        for (const loc of active) {
          if (midSentenceCap && loc.locale !== "de") continue;
          if (loc.mode === "indic") continue;
          const sym = (loc.sym ??= buildSymSpellIndex(loc));
          if (sym.exactKeyIdx.size === 0) continue;
          const useFold = loc.mode === "latin-fold" || loc.mode === "cyrillic-yo";
          const queryKey = useFold ? (foldForLocale(word, loc.mode, loc.locale) ?? low) : low;
          if (queryKey.length < 7) continue;

          for (let cut = 2; cut <= 4; cut++) {
            const prefixLen = queryKey.length - cut;
            if (prefixLen < 5) break;
            const prefix = queryKey.slice(0, prefixLen);
            const tail = queryKey.slice(prefixLen);
            if (PRODUCTIVE_SUFFIXES.has(tail)) continue;
            let tailIsWord = false;
            for (const other of active) {
              if (other.validWords.has(tail)) {
                tailIsWord = true;
                break;
              }
            }
            if (tailIsWord) continue;

            const idx = sym.exactKeyIdx.get(prefix);
            if (idx === undefined) continue;
            const candWord = sym.words[idx];
            if (midSentenceCap && !UPPER_START_RE.test(candWord)) continue;
            const candZipf = sym.zipfs[idx];
            if (candZipf < KEYSMASH_MIN_PREFIX_ZIPF) continue;
            const score = scores.get(loc.locale) ?? 0;
            if (
              !bestSmash ||
              cut < bestSmash.cut ||
              (cut === bestSmash.cut && (score > bestSmash.score || (score === bestSmash.score && candZipf > bestSmash.zipf)))
            ) {
              bestSmash = { locale: loc.locale, word: candWord, cut, zipf: candZipf, score };
            }
            break;
          }
        }
        if (bestSmash) {
          return {
            start,
            end,
            original: word,
            suggestion: matchCase(word, bestSmash.word, bestSmash.locale),
            lang: bestSmash.locale,
            kind: "typo",
          };
        }
      }
    }

    return null;
  }
}
