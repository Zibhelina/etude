// What Shanshui remembers between visits, read defensively because saved data can be edited or damaged.

import { loadGameProgress, saveGameProgress } from "../shared3d/studio3d";
import { readStudy } from "./daily-progress";
import { CHAPTERS, CURRICULUM } from "./engine";
import type { GameMode } from "./modes";
import type { CharacterMastery, Selection, ShanshuiProgress } from "./types";

export interface SavedGame extends ShanshuiProgress {
  /** Best score of each action mode. */
  readonly modeBest: Partial<Record<GameMode, number>>;
}

const PROGRESS_KEY = "etude.games.shanshui.v1";
const NOTHING: SavedGame = {
  stars: {}, bestScore: {}, mastery: {}, last: "dawn", muted: false, speechEnabled: true, modeBest: {},
};
export const NO_MASTERY: CharacterMastery = { seen: 0, mastered: 0, mistakes: 0, bestStrokeAccuracy: 0, toneStreak: 0 };

export const masteredIds = (progress: ShanshuiProgress) => CURRICULUM.filter((e) => (progress.mastery[e.id]?.mastered ?? 0) > 0).map((e) => e.id);
const isSelection = (value: string): value is Selection => value === "free" || CHAPTERS.some((c) => c.id === value);
const asRecord = <T extends object>(value: T): T => (value && typeof value === "object" && !Array.isArray(value) ? value : ({} as T));

export function loadProgress(): SavedGame {
  const saved = loadGameProgress(PROGRESS_KEY, NOTHING);
  return {
    ...saved,
    stars: asRecord(saved.stars),
    bestScore: asRecord(saved.bestScore),
    mastery: asRecord(saved.mastery),
    last: isSelection(saved.last) ? saved.last : "dawn",
    modeBest: asRecord(saved.modeBest),
    ...readStudy(saved),
  };
}

export const storeProgress = (progress: SavedGame): void => saveGameProgress(PROGRESS_KEY, progress);
