// Shared data model and tuning constants for LYSIS. No runtime imports: every other module depends on this one.

export const WORLD_W = 1500;
export const WORLD_H = 1000;
export const HEX_R = 60;
export const SIM_DT = 1 / 60;

export const MAX_PATHOGENS = 190;
export const MAX_ANTIBODIES = 110;
export const MAX_PHAGES = 16;
export const MAX_BACTERIA = 105;
export const MAX_VIRIONS = 95;

export const EPITOPES = [0, 1, 2] as const;
/** 0 = Triangle-Barb, 1 = Crescent-Hook, 2 = Hex-Crown. */
export type Epitope = (typeof EPITOPES)[number];

export const EPITOPE_COLORS: Readonly<Record<Epitope, string>> = { 0: "#ffa262", 1: "#f5a8e4", 2: "#d3ef86" };
export const DIGESTS_PER_HARVEST = 3;
export const BASE_CELL_CAP = 3;

export const BASE_TEMP = 37;
export const FEVER_MIN = 38;
export const FEVER_MAX = 40.4;
export const STORM_TEMP = 41;
export const STORM_EXIT_TEMP = 40.2;
export const MAX_TEMP = 41.5;

export const ANTIBIOTIC_KILL_RATIO = 0.85;
export const ANTIBIOTIC_COOLDOWN = 15;
export const SUPERBUG_AGE = 5;

export type PathogenKind = "bacterium" | "virion" | "boss";
export type FeverBand = "normal" | "fever" | "high" | "storm";
export type RunMode = "daily" | "endless";
export type Phase = "play" | "draft" | "won" | "lost";

export type EvolutionId = "memory" | "phage" | "complement" | "interferon" | "cryo" | "laser";
export const EVOLUTION_IDS: readonly EvolutionId[] = ["memory", "phage", "complement", "interferon", "cryo", "laser"];
export const MAX_EVOLUTION_LEVEL = 3;
export type EvolutionLevels = Record<EvolutionId, number>;

export interface Pathogen {
  active: boolean;
  id: number;
  kind: PathogenKind;
  epitope: Epitope;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  r: number;
  hp: number;
  maxHp: number;
  /** Antibodies currently bound to the surface. */
  tags: number;
  tagClock: number;
  plasmid: boolean;
  plasmidAge: number;
  superbug: boolean;
  /** Fission generation: 0 -> 1 -> 2 means one cell became four. */
  generation: number;
  fission: number;
  fissionAt: number;
  conjugateCd: number;
  targetHex: number;
  latchDelay: number;
  /** Sim time of a scheduled complement detonation, or -1. */
  detonateAt: number;
  /** Digestion progress inside the macrophage, or -1 while free. */
  engulf: number;
  flash: number;
  seed: number;
  mutateClock: number;
  mutations: number;
  spawnClock: number;
}

export interface Antibody {
  active: boolean;
  epitope: Epitope;
  x: number;
  y: number;
  vx: number;
  vy: number;
  life: number;
  targetId: number;
}

export interface Phage {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  targetId: number;
  inject: number;
  /** Remaining life in seconds; Infinity for drafted hunters. */
  life: number;
  slot: number;
}

export type HexState = "healthy" | "infected" | "cleared" | "dead";
export interface HexCell {
  readonly index: number;
  readonly x: number;
  readonly y: number;
  state: HexState;
  hp: number;
  clock: number;
  duration: number;
  beam: number;
  epitope: Epitope;
}

export interface Player {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hurt: number;
  held: number;
}

export type SimEventType =
  | "engulf" | "digest" | "harvest" | "capped" | "tag" | "pop" | "fission" | "transfer" | "superbug"
  | "infect" | "rupture" | "beam-clear" | "antibiotic" | "phage" | "hurt" | "storm-start" | "storm-wave"
  | "storm-end" | "fever" | "mutate" | "boss" | "boss-dead" | "wave" | "wave-clear" | "blocked" | "hex-dead";

export interface SimEvent {
  type: SimEventType;
  x: number;
  y: number;
  value: number;
  epitope: Epitope;
  x2: number;
  y2: number;
}

export interface SpawnEvent {
  readonly t: number;
  readonly kind: PathogenKind;
  readonly epitope: Epitope;
  readonly plasmid: boolean;
  readonly x: number;
  readonly y: number;
}

export interface WavePlan {
  readonly index: number;
  readonly boss: boolean;
  readonly spawns: readonly SpawnEvent[];
  readonly lastSpawnAt: number;
  readonly hpBonus: number;
  readonly speed: number;
}

export interface RunStats {
  kills: number;
  digested: number;
  maxChain: number;
  cellsSaved: number;
  cellsLost: number;
  superbugs: number;
  antibioticUses: number;
  peakTemp: number;
  storms: number;
  /** Host integrity at the end of each wave, for the autopsy card. */
  waveIntegrity: number[];
}

export interface LysisState {
  readonly mode: RunMode;
  readonly seed: number;
  readonly rng: () => number;
  phase: Phase;
  time: number;
  waveTime: number;
  wave: number;
  plan: WavePlan;
  spawnCursor: number;
  nextId: number;
  score: number;
  integrity: number;
  temp: number;
  storming: boolean;
  stormClock: number;
  player: Player;
  pathogens: Pathogen[];
  antibodies: Antibody[];
  phages: Phage[];
  hexes: HexCell[];
  digests: [number, number, number];
  cellLevels: [number, number, number];
  fireClock: [number, number, number];
  haloAngle: number;
  evolutions: EvolutionLevels;
  draft: EvolutionId[];
  antibioticCd: number;
  chain: number;
  chainClock: number;
  bossId: number;
  events: SimEvent[];
  stats: RunStats;
}

export interface MoveInput {
  /** Desired velocity as a vector with length <= 1. */
  x: number;
  y: number;
}
