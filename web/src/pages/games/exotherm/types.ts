// Shared types, flask geometry, and tuning constants for EXOTHERM.

export type MatterPhase = "gas" | "liquid" | "solid";
export type OrbMaterial = "gas" | "liquid" | "metal" | "crystal" | "soot";

export type SpeciesId =
  | "H2" | "O2" | "N2" | "CH4" | "CO2" | "CO" | "NH3" | "Cl2"
  | "H2O" | "HCl"
  | "Na" | "NaOH" | "NaCl" | "C" | "NH4NO3" | "NH4Cl" | "NaHCO3";

export type SpeciesCounts = Partial<Record<SpeciesId, number>>;

export interface Species {
  readonly id: SpeciesId;
  readonly formula: string;
  readonly phase: MatterPhase;
  readonly material: OrbMaterial;
  readonly radius: number;
  /** Bonding prongs drawn around the orb (0 = closed shell, nothing left to bond). */
  readonly valence: number;
  readonly charge: -1 | 0 | 1;
  readonly core: string;
  readonly glow: string;
  readonly atoms: Readonly<Record<string, number>>;
}

export type ReactionTag =
  | "combustion" | "incomplete" | "gas" | "sodium" | "haber" | "carbon" | "cooling" | "photo" | "dissolve";

export type ReactionId =
  | "hydrogen-burn" | "methane-complete" | "methane-co" | "methane-soot" | "sodium-water"
  | "sodium-acid" | "sodium-chlorine" | "hydrogen-chlorine" | "neutralize" | "haber"
  | "ammonium-chloride" | "carbon-burn" | "co-burn" | "carbon-methane" | "water-gas"
  | "boudouard" | "scrub-co2" | "bicarb-fizz" | "nitrate-dissolve" | "salt-dissolve"
  | "salammoniac-dissolve" | "water-boil";

export type RelicId =
  | "pressure-valve" | "platinum-mesh" | "cryo-condenser" | "tesla-coil"
  | "stoich-purifier" | "alkali-crown" | "davy-lamp" | "vent-stack";

export type WeatherId = "uv-flash" | "high-pressure" | "cryo-bath" | "catalyst-storm" | "oxygen-starvation";

export interface Reaction {
  readonly id: ReactionId;
  /** The first key is the lead species used to seed cluster searches. */
  readonly reactants: SpeciesCounts;
  readonly products: SpeciesCounts;
  /** Species that leave the flask as dissolved ions or steam (kept for mass balance). */
  readonly dissolved?: SpeciesCounts;
  /** Energy released by the equation as written, in kJ. Negative values absorb heat. */
  readonly kJ: number;
  /** Activation delay in seconds while the cluster stays in contact. */
  readonly fuse: number;
  readonly minHeat?: number;
  readonly relic?: RelicId;
  readonly tags: readonly ReactionTag[];
  readonly blast: number;
  /** Flask temperature removed by endothermic reactions, in gauge points. */
  readonly cool?: number;
  readonly equation: string;
}

export interface Body {
  readonly id: number;
  species: SpeciesId;
  x: number;
  y: number;
  vx: number;
  vy: number;
  r: number;
  grow: number;
  age: number;
  angle: number;
  /** Seconds of post-reaction glow left. */
  hot: number;
  /** True until a player-dropped orb first touches something. */
  falling: boolean;
  /** Seconds spent resting above the danger line. */
  over: number;
}

export interface Tether {
  a: Body;
  b: Body;
  strength: number;
  fuse: number;
  starved: boolean;
  /** Floating missing-reagent badge shown once per touching partial cluster (e.g. "+H₂", "+H₂O"). */
  need?: string;
  /** Missing reagent species whose glow color accents the badge. */
  needSpecies?: SpeciesId;
  /** True when this tether belongs to a touching partial multi-body cluster. */
  partial?: boolean;
  /** True when an alkali + water/acid partial pair is fizzing while waiting for its partner. */
  fizz?: boolean;
}

export type SimPhase = "play" | "settle" | "draft" | "shatter" | "over";
export type EndReason = "meltdown" | "breach" | "spent";

export type SimEvent =
  | { type: "drop"; x: number }
  | { type: "splash"; x: number; y: number; speed: number }
  | { type: "impact"; x: number; y: number; speed: number; material: OrbMaterial }
  | {
    type: "reaction"; reaction: Reaction; x: number; y: number; kJ: number; mult: number;
    points: number; chain: number; isNew: boolean;
  }
  | { type: "arc"; x1: number; y1: number; x2: number; y2: number }
  | { type: "fizz"; x: number; y: number }
  | { type: "bonus-drops"; count: number }
  | { type: "saved" }
  | { type: "vent"; x: number; y: number; species: SpeciesId }
  | { type: "ante-start"; ante: number; weather: WeatherId }
  | { type: "ante-clear"; ante: number }
  | { type: "uv-pulse" }
  | { type: "shatter"; reason: EndReason }
  | { type: "over"; reason: EndReason };

// ── World geometry (canonical 640 x 980 units, y pointing down) ─────────────

export const WORLD_W = 640;
export const WORLD_H = 980;
export const CX = 320;
export const RAIL_Y = 62;
export const RIM_Y = 158;
export const SURFACE_Y = 318;
export const DANGER_Y = 262;
export const NECK_HALF = 172;
export const SHOULDER_Y = 330;
export const BASE_Y = 764;
export const BASE_HALF = 288;

/** Left interior wall, top to bottom; the right wall mirrors it around CX. */
export const LEFT_WALL: readonly (readonly [number, number])[] = [
  [CX - NECK_HALF, -160], [CX - NECK_HALF, SHOULDER_Y], [CX - BASE_HALF, 696],
  [CX - BASE_HALF + 4, 730], [CX - BASE_HALF + 34, BASE_Y],
];

/** Interior half-width of the flask at a given height. */
export function halfWidthAt(y: number): number {
  if (y <= SHOULDER_Y) return NECK_HALF;
  if (y >= 696) return BASE_HALF;
  return NECK_HALF + ((y - SHOULDER_Y) / (696 - SHOULDER_Y)) * (BASE_HALF - NECK_HALF);
}

export const OVERFLOW_LIMIT = 2.5;
export const CHAIN_WINDOW = 1.5;
export const FINAL_ANTE = 6;
export const MAX_BODIES = 90;
