// What the valley looks like in each mode: the light and weather, the corner of the map, and the life passing through it.

import { chapterById, entriesForChapter } from "./engine.ts";
import { BIOME_PRESETS, type BiomeId, type GameMode } from "./modes.ts";
import { AWAKENING_KEYS, type AwakeningKey, type ChapterId, type Selection, type WorldAwakening } from "./types.ts";

export type AmbientLife = "koi-leap" | "petal-gust" | "lantern-wave" | "lightning";

/** Weather and night sky earned in one chapter would blur the character of the others, so they stay home. */
const LOCAL: ReadonlySet<AwakeningKey> = new Set(["rain", "wind", "snow", "moon"]);
/** Share of a chapter's scenery already awake before its first character. */
const FIRST_LIGHT = 0.5;

const restyle = (base: WorldAwakening, timeOfDay: number, elements: Partial<Record<AwakeningKey, number>>): WorldAwakening =>
  ({ ...base, timeOfDay, elements: { ...base.elements, ...elements } });

/** Twilight and embers for the demons; rain, moon and snow stay out of the way of the labels. */
const SIEGE = restyle(BIOME_PRESETS.grove.awakening, 0.78, {
  braziers: 1, lanterns: 1, mountains: 1, river: 0.8, bridgeGlow: 0.9, wind: 0.55, sun: 0.3, blossoms: 0.5,
});
/** Golden dusk over the pond, with the pavilion's lamps already lit. */
const STUDY = restyle(BIOME_PRESETS.bond.awakening, 0.6, { lanterns: 1, braziers: 0.8, wind: 0.15 });

/** The chapter's own scene, waking from half light to full as its characters are mastered, over what was earned elsewhere. */
export function chapterAwakening(earned: WorldAwakening, chapter: ChapterId, mastered: ReadonlySet<string>): WorldAwakening {
  const scene = BIOME_PRESETS[chapter].awakening;
  const entries = entriesForChapter(chapter);
  const done = entries.filter((e) => mastered.has(e.id)).length / entries.length;
  const awake = FIRST_LIGHT + (1 - FIRST_LIGHT) * done;
  const own = new Set(entries.map((e) => e.awaken));
  const elements = { ...scene.elements };
  for (const key of AWAKENING_KEYS) {
    elements[key] = Math.max(scene.elements[key] * awake, LOCAL.has(key) && !own.has(key) ? 0 : earned.elements[key]);
  }
  return { elements, overall: Math.max(earned.overall, scene.overall * awake), timeOfDay: scene.timeOfDay };
}

export interface Scene {
  readonly awakening: WorldAwakening;
  /** Corner of the valley the camera works in, or null for the shared view. */
  readonly biome: BiomeId | null;
}

export function sceneFor(
  mode: GameMode, selection: Selection, freeBiome: BiomeId, earned: WorldAwakening, mastered: ReadonlySet<string>,
): Scene {
  if (mode === "demons") return { awakening: SIEGE, biome: null };
  if (mode === "listen") return { awakening: STUDY, biome: null };
  if (mode === "lanterns") return { awakening: BIOME_PRESETS.echo.awakening, biome: null };
  if (selection === "free") return { awakening: BIOME_PRESETS[freeBiome].awakening, biome: freeBiome };
  return { awakening: chapterAwakening(earned, chapterById(selection).id, mastered), biome: selection };
}

const BIOME_LIFE: Readonly<Record<BiomeId, readonly AmbientLife[]>> = {
  dawn: ["koi-leap", "petal-gust"],
  grove: ["petal-gust", "lantern-wave"],
  bond: ["koi-leap", "petal-gust"],
  sky: ["lightning", "koi-leap"],
  echo: ["lantern-wave", "koi-leap"],
  verse: ["lantern-wave", "petal-gust"],
};
const MODE_LIFE: Readonly<Record<Exclude<GameMode, "journey">, readonly AmbientLife[]>> = {
  demons: ["lightning", "lantern-wave"],
  // Indoors: nothing leaps out of the floor, but petals can blow about the courtyard.
  listen: ["petal-gust"],
  lanterns: ["lantern-wave", "koi-leap"],
};

/** What may stir next. `roll` is in [0, 1). */
export function ambientLife(mode: GameMode, biome: BiomeId | null, roll: number): AmbientLife {
  const options = mode === "journey" ? BIOME_LIFE[biome ?? "dawn"] : MODE_LIFE[mode];
  return options[Math.floor(roll * options.length)];
}

/** Seconds until the next stir, 7 to 10. */
export const ambientGap = (roll: number): number => 7 + 3 * roll;
