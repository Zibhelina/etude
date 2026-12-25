// Seeded outbreak scripts and evolution drafts. Plans depend only on (seed, wave), never on how the run is played.

import { createDailyRng, createRandomSeed, hashSeed, mulberry32, seededFloat, seededInt, seededPick, seededShuffle, type Rng } from "../shared/daily.ts";
import {
  EPITOPES, EVOLUTION_IDS, MAX_EVOLUTION_LEVEL, WORLD_H, WORLD_W,
  type Epitope, type EvolutionId, type EvolutionLevels, type RunMode, type SpawnEvent, type WavePlan,
} from "./types.ts";

export const BOSS_WAVE = 6;

export function runSeedFor(mode: RunMode, date?: Date | string): number {
  return mode === "daily" ? Math.floor(createDailyRng("lysis", date)() * 4294967296) >>> 0 : createRandomSeed();
}

/** Short lab designation for the run's strain, e.g. `LX-47`. */
export function strainCode(seed: number): string {
  const rng = mulberry32(hashSeed(`strain:${seed}`));
  const letters = "ABCDEFGHKLMNPRSTVXZ";
  return `${letters[seededInt(rng, 0, letters.length - 1)]}${letters[seededInt(rng, 0, letters.length - 1)]}-${seededInt(rng, 11, 98)}`;
}

export const isBossWave = (wave: number): boolean => wave % BOSS_WAVE === 0;

interface WaveRecipe { duration: number; clusters: number; clusterSize: number; virions: number; carriers: number; shapes: number }

const RECIPES: Readonly<Record<number, WaveRecipe>> = {
  1: { duration: 24, clusters: 8, clusterSize: 4, virions: 0, carriers: 0, shapes: 2 },
  2: { duration: 30, clusters: 11, clusterSize: 4, virions: 12, carriers: 0, shapes: 2 },
  3: { duration: 34, clusters: 14, clusterSize: 5, virions: 20, carriers: 3, shapes: 3 },
  4: { duration: 36, clusters: 18, clusterSize: 6, virions: 32, carriers: 4, shapes: 3 },
  5: { duration: 40, clusters: 24, clusterSize: 7, virions: 38, carriers: 7, shapes: 3 },
};

function recipeFor(wave: number): WaveRecipe {
  const fixed = RECIPES[wave];
  if (fixed) return fixed;
  if (isBossWave(wave)) return { duration: 26, clusters: 8, clusterSize: 4, virions: 16, carriers: 4, shapes: 3 };
  const over = wave - BOSS_WAVE;
  return {
    duration: 40, clusters: Math.min(38, 18 + over * 2), clusterSize: Math.min(8, 5 + Math.floor(over / 3)),
    virions: Math.min(96, 40 + over * 5), carriers: Math.min(40, 8 + over * 2), shapes: 3,
  };
}

function rimPoint(rng: Rng): { x: number; y: number } {
  const along = rng() * (WORLD_W + WORLD_H) * 2;
  if (along < WORLD_W) return { x: along, y: 8 };
  if (along < WORLD_W + WORLD_H) return { x: WORLD_W - 8, y: along - WORLD_W };
  if (along < WORLD_W * 2 + WORLD_H) return { x: along - WORLD_W - WORLD_H, y: WORLD_H - 8 };
  return { x: 8, y: along - WORLD_W * 2 - WORLD_H };
}

export function buildWave(seed: number, wave: number): WavePlan {
  const rng = mulberry32(hashSeed(`lysis:${seed}:wave:${wave}`));
  const recipe = recipeFor(wave);
  const boss = isBossWave(wave);
  // The same shape order for the whole run, so early harvests pay off in the waves right after.
  const order = seededShuffle(mulberry32(hashSeed(`lysis:${seed}:shapes`)), EPITOPES);
  const shapes = order.slice(0, recipe.shapes);
  const spawns: SpawnEvent[] = [];

  if (wave === 1) {
    // Opening bite: one strain drifts in beside the macrophage so the first capture lands within seconds.
    for (let i = 0; i < 5; i++) {
      const a = seededFloat(rng, -0.5, 0.5) + (i % 2) * Math.PI;
      const d = seededFloat(rng, 190, 300);
      spawns.push({ t: 0.1 + i * 0.12, kind: "bacterium", epitope: shapes[0], plasmid: false, x: WORLD_W / 2 + Math.cos(a) * d, y: WORLD_H / 2 + Math.sin(a) * d });
    }
  }
  if (boss) {
    spawns.push({ t: 1.2, kind: "boss", epitope: seededPick(rng, shapes), plasmid: false, x: WORLD_W / 2, y: 40 });
  }

  let carriers = recipe.carriers;
  for (let c = 0; c < recipe.clusters; c++) {
    const t = 1.5 + (c / recipe.clusters) * recipe.duration + rng() * 1.2;
    const at = rimPoint(rng);
    const epitope: Epitope = shapes[c % shapes.length];
    for (let i = 0; i < recipe.clusterSize; i++) {
      const plasmid = carriers > 0 && i === 0 && c % 2 === 1;
      if (plasmid) carriers--;
      spawns.push({
        t: t + i * 0.1, kind: "bacterium", epitope, plasmid,
        x: at.x + seededFloat(rng, -34, 34), y: at.y + seededFloat(rng, -34, 34),
      });
    }
  }
  const volleys = Math.ceil(recipe.virions / 4);
  for (let v = 0; v < volleys; v++) {
    const t = 3 + (v / volleys) * (recipe.duration - 3) + rng();
    const at = rimPoint(rng);
    const epitope = seededPick(rng, shapes);
    for (let i = 0; i < 4 && v * 4 + i < recipe.virions; i++) {
      spawns.push({ t: t + i * 0.16, kind: "virion", epitope, plasmid: false, x: at.x + seededFloat(rng, -26, 26), y: at.y + seededFloat(rng, -26, 26) });
    }
  }
  spawns.sort((a, b) => a.t - b.t);
  const over = Math.max(0, wave - BOSS_WAVE);
  return {
    index: wave, boss, spawns, lastSpawnAt: spawns[spawns.length - 1].t,
    hpBonus: Math.floor(over / 2), speed: 1 + Math.min(0.7, (wave - 1) * 0.035),
  };
}

export const emptyEvolutions = (): EvolutionLevels => ({ memory: 0, phage: 0, complement: 0, interferon: 0, cryo: 0, laser: 0 });

/** Three distinct offers, skipping maxed evolutions. */
export function rollDraft(seed: number, wave: number, levels: Readonly<EvolutionLevels>): EvolutionId[] {
  const rng = mulberry32(hashSeed(`lysis:${seed}:draft:${wave}`));
  return seededShuffle(rng, EVOLUTION_IDS).filter((id) => levels[id] < MAX_EVOLUTION_LEVEL).slice(0, 3);
}
