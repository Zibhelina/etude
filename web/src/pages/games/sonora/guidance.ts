// What the harmony bar tells the player: what is sounding, and how that differs from what the chamber wants.

import { goalMet, isConsonantPair, readHarmony, type Chamber, type HarmonyReading } from "./acoustics";

export interface Guidance {
  readonly harmony: HarmonyReading | null;
  /** The bells hold the harmony this stage asks for. */
  readonly matched: boolean;
  /** At least one sounding pair beats, so the light between the bells is rough. */
  readonly rough: boolean;
  /** Signed semitones to the target when a single bell can be tuned, otherwise null. */
  readonly semitones: number | null;
}

export function readGuidance(chamber: Chamber, stage: number, midis: readonly number[], singing: readonly number[]): Guidance {
  const goal = chamber.stages[stage];
  const matched = goal !== undefined && goalMet(goal.goal, midis, chamber.tonic);
  const tunable = chamber.bells.flatMap((b, i) => (b.role === "tunable" ? [i] : []));
  const only = tunable.length === 1 ? tunable[0] : undefined;
  const target = only === undefined ? undefined : goal?.reference[only];
  const now = only === undefined ? undefined : midis[only];
  return {
    harmony: readHarmony(singing, chamber.tonic),
    matched,
    rough: singing.some((a, i) => singing.slice(i + 1).some((b) => !isConsonantPair(a, b))),
    semitones: matched || target === undefined || now === undefined ? null : target - now,
  };
}

/** "3 semitones higher", or nothing when several bells could move. */
export function distanceText(semitones: number | null): string {
  if (!semitones) return "";
  const n = Math.abs(semitones);
  return `${n} semitone${n === 1 ? "" : "s"} ${semitones > 0 ? "higher" : "lower"}`;
}
