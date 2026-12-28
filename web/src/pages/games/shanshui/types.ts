// Shared domain types for Shanshui (山水), Etude's 3D Living World Mandarin game.
// Pure TypeScript with zero Three.js or DOM dependencies so engine, world, audio, and Node tests share one contract.

import type { GameMode } from "./modes.ts";
import type { DailyStats, DifficultyTier, SrsBank } from "./srs.ts";

export type ChapterId = "dawn" | "grove" | "bond" | "sky" | "echo" | "verse";
export type Selection = ChapterId | "free";
export type ToneId = 1 | 2 | 3 | 4 | 5;
export type EtymologyKind = "pictograph" | "ideograph" | "compound" | "phonosemantic";
export type EncounterPhase = "forge" | "write" | "tone";

export type AwakeningKey =
  | "mountains"
  | "river"
  | "sun"
  | "moon"
  | "lanterns"
  | "bamboo"
  | "braziers"
  | "blossoms"
  | "bridgeGlow"
  | "rain"
  | "wind"
  | "snow"
  | "cranes"
  | "koi"
  | "skyLanterns";

export interface WorldAwakening {
  /** Individual element intensities in [0, 1]. */
  readonly elements: Readonly<Record<AwakeningKey, number>>;
  /** Aggregate valley awakening in [0, 1]. */
  readonly overall: number;
  /** Atmospheric cycle: 0 = misty dawn, 0.5 = golden afternoon, 1 = moonlit lantern twilight. */
  readonly timeOfDay: number;
}

export interface Point2D {
  readonly x: number;
  readonly y: number;
}

/** Normalized stroke polyline with coordinates in [0, 1] x [0, 1] (origin top-left). */
export type StrokeTemplate = readonly Point2D[];

export interface RadicalPart {
  readonly char: string;
  readonly pinyin: string;
  readonly en: string;
  readonly pt: string;
  readonly role: "meaning" | "sound" | "root";
}

export interface CompoundWord {
  readonly hanzi: string;
  readonly pinyin: string;
  readonly en: string;
  readonly pt: string;
  /** Optional tone-sandhi hint when spoken tone differs from lexical citation tone. */
  readonly sandhiNoteEn?: string;
  readonly sandhiNotePt?: string;
}

export interface LookAlikeHint {
  readonly char: string;
  readonly pinyin: string;
  readonly en: string;
  readonly pt: string;
}

export interface HanziEntry {
  readonly id: string;
  readonly char: string;
  readonly pinyin: string;
  readonly tone: ToneId;
  readonly en: string;
  readonly pt: string;
  readonly chapter: ChapterId;
  readonly kind: EtymologyKind;
  readonly originEn: string;
  readonly originPt: string;
  /** Present on compound / phono-semantic characters; drives the Radical Forge pillar. */
  readonly components?: readonly RadicalPart[];
  /** Multi-point stroke-order templates in normalized [0..1] square space. */
  readonly strokes: readonly StrokeTemplate[];
  readonly word: CompoundWord;
  readonly awaken: AwakeningKey;
  readonly lookAlike?: LookAlikeHint;
}

export interface ChapterMeta {
  readonly id: ChapterId;
  readonly index: number;
  readonly hanziTitle: string;
  readonly en: string;
  readonly pt: string;
  readonly subtitleEn: string;
  readonly subtitlePt: string;
  readonly targetTimeOfDay: number;
}

export type AudioEvent =
  | { readonly kind: "stroke-ok"; readonly strokeIndex: number }
  | { readonly kind: "stroke-miss" }
  | { readonly kind: "forge-pick"; readonly step: number }
  | { readonly kind: "forge-complete" }
  | { readonly kind: "forge-miss" }
  | { readonly kind: "char-complete"; readonly combo: number }
  | { readonly kind: "tone-ok"; readonly tone: ToneId }
  | { readonly kind: "tone-miss" }
  | { readonly kind: "world-awaken"; readonly element: AwakeningKey }
  | { readonly kind: "chapter-clear"; readonly stars: number }
  | { readonly kind: "ui-tap" };

export type WorldTriggerEvent =
  | { readonly kind: "stroke-spark"; readonly normX: number; readonly normY: number }
  | { readonly kind: "forge-flash"; readonly char: string }
  | { readonly kind: "talisman-launch"; readonly char: string; readonly awaken: AwakeningKey }
  | { readonly kind: "tone-arc"; readonly tone: ToneId; readonly success: boolean }
  | { readonly kind: "awaken"; readonly element: AwakeningKey; readonly intensity: number }
  | { readonly kind: "mist-ripple" };

export interface StrokeCheckResult {
  readonly accepted: boolean;
  readonly accuracy: number;
  readonly reason: "ok" | "wrong-direction" | "wrong-shape" | "too-short" | "out-of-place";
}

export interface ToneCheckResult {
  readonly detected: ToneId;
  readonly matches: boolean;
  readonly confidence: number;
}

export interface CharacterMastery {
  readonly seen: number;
  readonly mastered: number;
  readonly mistakes: number;
  readonly bestStrokeAccuracy: number;
  readonly toneStreak: number;
}

export interface ShanshuiProgress {
  readonly stars: Partial<Record<ChapterId, number>>;
  readonly bestScore: Partial<Record<ChapterId, number>>;
  readonly mastery: Record<string, CharacterMastery>;
  readonly last: Selection;
  readonly muted: boolean;
  readonly speechEnabled: boolean;
  /** Spaced repetition per character and skill. */
  readonly srs?: SrsBank;
  readonly daily?: DailyStats;
  /** Tier the player chose. Absent while the game picks one. */
  readonly difficulty?: DifficultyTier;
  /** Daily steps finished in each mode. */
  readonly runs?: Partial<Record<GameMode, number>>;
}

export const AWAKENING_KEYS: readonly AwakeningKey[] = [
  "mountains",
  "river",
  "sun",
  "moon",
  "lanterns",
  "bamboo",
  "braziers",
  "blossoms",
  "bridgeGlow",
  "rain",
  "wind",
  "snow",
  "cranes",
  "koi",
  "skyLanterns",
];

export function createEmptyAwakening(timeOfDay = 0.12): WorldAwakening {
  const elements = Object.fromEntries(AWAKENING_KEYS.map((k) => [k, 0])) as Record<AwakeningKey, number>;
  return { elements, overall: 0, timeOfDay };
}
