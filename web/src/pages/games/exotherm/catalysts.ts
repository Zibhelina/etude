// Catalyst relics, lab weather, ante curve, scoring multipliers, and the seeded run plan.

import { hashSeed, mulberry32, seededInt, seededShuffle, createDailyRng, type Rng } from "../shared/daily.ts";
import type { Reaction, RelicId, SpeciesId, WeatherId } from "./types.ts";

export type RelicArt = "pressure" | "platinum" | "cryo" | "spark";

export interface RelicDef {
  readonly id: RelicId;
  readonly art: RelicArt;
  /** Short engraved badge that separates relics sharing one medallion casting. */
  readonly mark: string;
}

export const RELICS: readonly RelicDef[] = [
  { id: "pressure-valve", art: "pressure", mark: "N₂" },
  { id: "platinum-mesh", art: "platinum", mark: "Pt" },
  { id: "cryo-condenser", art: "cryo", mark: "−ΔT" },
  { id: "tesla-coil", art: "spark", mark: "kV" },
  { id: "stoich-purifier", art: "platinum", mark: "C" },
  { id: "alkali-crown", art: "spark", mark: "Na" },
  { id: "davy-lamp", art: "cryo", mark: "Δ" },
  { id: "vent-stack", art: "pressure", mark: "CO₂" },
];

export const RELIC_BY_ID = Object.fromEntries(RELICS.map((r) => [r.id, r])) as Record<RelicId, RelicDef>;

export const WEATHER_IDS: readonly WeatherId[] = [
  "uv-flash", "high-pressure", "cryo-bath", "catalyst-storm", "oxygen-starvation",
];

/** Displayed headline multiplier for each condition. */
export const WEATHER_MULT: Record<WeatherId, number> = {
  "uv-flash": 2, "high-pressure": 2, "cryo-bath": 1.5, "catalyst-storm": 1.5, "oxygen-starvation": 2,
};

const ANTE_TARGETS = [1800, 4200, 8500, 16000, 30000, 52000];
const ANTE_DROPS = [18, 19, 20, 21, 22, 22];

export function anteTarget(ante: number): number {
  const i = Math.max(1, Math.floor(ante)) - 1;
  if (i < ANTE_TARGETS.length) return ANTE_TARGETS[i];
  const raw = ANTE_TARGETS[ANTE_TARGETS.length - 1] * Math.pow(1.7, i - ANTE_TARGETS.length + 1);
  return Math.round(raw / 500) * 500;
}

export function anteDrops(ante: number): number {
  return ANTE_DROPS[Math.min(ANTE_DROPS.length, Math.max(1, Math.floor(ante))) - 1];
}

export interface ScoreContext {
  readonly chain: number;
  readonly relics: readonly RelicId[];
  readonly weather: WeatherId;
}

export interface ReactionScore {
  /** Energy after flat bonuses, still signed. */
  readonly kJ: number;
  readonly mult: number;
  readonly points: number;
  /** Gauge change applied to the flask. */
  readonly heat: number;
}

export function chainMultiplier(chain: number, relics: readonly RelicId[]): number {
  const link = Math.min(12, Math.max(1, Math.floor(chain)));
  return relics.includes("davy-lamp") ? link + Math.floor((link - 1) / 2) : link;
}

export function weatherMultiplier(reaction: Reaction, weather: WeatherId): number {
  const has = (tag: Reaction["tags"][number]) => reaction.tags.includes(tag);
  switch (weather) {
    case "uv-flash": return has("photo") || has("combustion") ? 2 : 1;
    case "high-pressure": return has("gas") ? 2 : 1;
    case "cryo-bath": return 1.5;
    case "catalyst-storm": return 1.5;
    case "oxygen-starvation": return has("combustion") ? 2 : 1;
  }
}

export function relicMultiplier(reaction: Reaction, relics: readonly RelicId[]): number {
  const has = (tag: Reaction["tags"][number]) => reaction.tags.includes(tag);
  let mult = 1;
  if (relics.includes("pressure-valve") && has("gas")) mult *= 2.5;
  if (relics.includes("alkali-crown") && has("sodium")) mult *= 3;
  if (relics.includes("stoich-purifier") && has("carbon")) mult *= 3;
  return mult;
}

/** Pure scoring rule: energy bonuses first, then chain x weather x relic multipliers. */
export function scoreReaction(reaction: Reaction, ctx: ScoreContext): ReactionScore {
  const bonus = ctx.relics.includes("platinum-mesh") && reaction.kJ > 0 ? 1.5 : 1;
  const kJ = Math.round(reaction.kJ * bonus);
  const mult = chainMultiplier(ctx.chain, ctx.relics) * weatherMultiplier(reaction, ctx.weather) * relicMultiplier(reaction, ctx.relics);
  let heat: number;
  if (reaction.kJ >= 0) {
    heat = 1.5 + reaction.kJ * 0.021 * (1 + 0.08 * (Math.min(8, ctx.chain) - 1));
    if (ctx.weather === "cryo-bath") heat *= 0.55;
  } else {
    heat = -(reaction.cool ?? 0);
  }
  return { kJ, mult, points: Math.round(Math.abs(kJ) * mult), heat };
}

/** Activation delay after flask heat, weather, and catalysts have lowered the barrier. */
export function fuseSeconds(reaction: Reaction, heat: number, weather: WeatherId, relics: readonly RelicId[]): number {
  // Starved flames keep their full grace period so the player can still deliver the missing oxygen.
  if (reaction.tags.includes("incomplete")) return reaction.fuse;
  let s = reaction.fuse * (1 - 0.35 * Math.min(1, Math.max(0, heat / 100)));
  if (weather === "catalyst-storm") s *= 0.4;
  if (weather === "cryo-bath") s *= 1.4;
  if (weather === "high-pressure" && reaction.tags.includes("gas")) s *= 0.6;
  if (weather === "uv-flash" && reaction.tags.includes("photo")) s *= 0.2;
  if (relics.includes("platinum-mesh")) s *= 0.4;
  return s;
}

// ── Seeded run plan ─────────────────────────────────────────────────────────

interface Pack { readonly from: number; readonly weight: number; readonly orbs: readonly SpeciesId[]; }

const PACKS: readonly Pack[] = [
  { from: 1, weight: 5, orbs: ["H2", "O2", "H2"] },
  { from: 1, weight: 4, orbs: ["O2", "CH4", "O2"] },
  { from: 1, weight: 2, orbs: ["Na", "Na"] },
  { from: 2, weight: 2, orbs: ["Na", "H2O", "Na", "H2O"] },
  { from: 2, weight: 2, orbs: ["NH4NO3"] },
  { from: 3, weight: 2, orbs: ["Na", "Cl2", "Na"] },
  { from: 3, weight: 2, orbs: ["H2", "Cl2"] },
  { from: 3, weight: 2, orbs: ["HCl", "NaOH"] },
  { from: 4, weight: 2, orbs: ["H2", "N2", "H2", "H2"] },
  { from: 4, weight: 2, orbs: ["NaOH"] },
];

export const QUEUE_LENGTH = 64;

function buildQueue(rng: Rng, ante: number, weather: WeatherId): SpeciesId[] {
  const packs = PACKS.filter((p) => p.from <= ante);
  const total = packs.reduce((n, p) => n + p.weight, 0);
  const out: SpeciesId[] = ante === 1 ? ["H2", "O2", "H2"] : [];
  while (out.length < QUEUE_LENGTH) {
    let roll = rng() * total;
    const pack = packs.find((p) => (roll -= p.weight) < 0) ?? packs[0];
    for (const orb of pack.orbs) {
      if (weather === "oxygen-starvation" && orb === "O2" && rng() < 0.3) continue;
      out.push(orb);
    }
  }
  // Light local shuffling keeps recipes solvable while hiding their seams.
  for (let i = ante === 1 ? 4 : 0; i + 2 < out.length; i++) {
    if (rng() < 0.4) {
      const j = i + seededInt(rng, 1, 2);
      [out[i], out[j]] = [out[j], out[i]];
    }
  }
  return out.slice(0, QUEUE_LENGTH);
}

export interface RunPlan {
  readonly seed: number;
  weather: (ante: number) => WeatherId;
  queue: (ante: number) => readonly SpeciesId[];
  /** Three relics for the draft after `ante`, skipping ones already owned. */
  offer: (ante: number, owned: readonly RelicId[]) => readonly RelicId[];
}

/** Every stream is keyed by ante, so player choices never shift what the seed deals later. */
export function createRunPlan(seed: number): RunPlan {
  const stream = (name: string, ante: number) => mulberry32(hashSeed(`exotherm:${seed >>> 0}:${name}:${ante}`));
  const weather = (ante: number): WeatherId => {
    // Conditions run through a full shuffled set before any repeats.
    const cycle = Math.floor((ante - 1) / WEATHER_IDS.length);
    return seededShuffle(stream("weather", cycle), WEATHER_IDS)[(ante - 1) % WEATHER_IDS.length];
  };
  return {
    seed: seed >>> 0,
    weather,
    queue: (ante) => buildQueue(stream("queue", ante), ante, weather(ante)),
    offer: (ante, owned) =>
      seededShuffle(stream("offer", ante), RELICS.map((r) => r.id)).filter((id) => !owned.includes(id)).slice(0, 3),
  };
}

export function createDailyPlan(date?: Date | string): RunPlan {
  return createRunPlan(Math.floor(createDailyRng("exotherm", date)() * 4294967296));
}
