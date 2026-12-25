// World constants, shared state shapes, palette, and local copy for Slipstream.
// World units: y points up, y = 0 is the clay baseline of the signed integral.

import type { FloatingTextPool, ParticlePool } from "../shared/juice.ts";
import type { Cycloid, Debris } from "./physics.ts";
import type { TrackSpline } from "./spline.ts";

export const SLUG = "slipstream";
export const GRAVITY = 16;
export const START_SPEED = 5;
/** Normal acceleration limit, in multiples of gravity: v^2 * kappa / g. */
export const G_LIMIT = 6;
/** Suspension travel that converts a normal impact speed into a peak load. */
export const SUSPENSION = 1.5;
export const ROLL_FRICTION = 0.012;
export const AIR_DRAG = 0.0004;
export const RING_RADIUS = 4.6;
export const PERFECT_ANGLE = (8 * Math.PI) / 180;
export const RING_BOOST = 2.5;
export const PERFECT_BOOST = 5;
export const HANDLE_MIN_Y = -26;
export const HANDLE_MAX_Y = 40;
export const RIBBON_THICKNESS = 3;
/** Rings and the sled body float this far above the running surface. */
export const RIDE_HEIGHT = 2.4;

export interface TrackNode { readonly x: number; readonly y: number; readonly kink?: boolean }

export interface BoostRing { readonly x: number; readonly y: number; readonly angle: number }

/** Rising air that cancels part of gravity while the sled flies through it. */
export interface Updraft { readonly from: number; readonly to: number; readonly lift: number }

export interface Course {
  readonly id: string;
  /** Index into `CANYON_NAMES`, or -1 for generated canyons. */
  readonly nameIndex: number;
  readonly length: number;
  readonly startY: number;
  readonly finishY: number;
  readonly rings: readonly BoostRing[];
  readonly initial: readonly TrackNode[];
  /** Track that placed the rings; proves all three medals are reachable. */
  readonly reference: readonly TrackNode[];
  readonly clayBudget: number;
  readonly parTime: number;
  /** Minimum share of clay left in the silo for the Clay medal. */
  readonly parClay: number;
  readonly updraft?: Updraft;
}

export type CrashReason = "cusp" | "gforce" | "landing" | "stalled";
export type RingOutcome = "pending" | "missed" | "hit" | "perfect";
export type RunPhase = "track" | "air" | "crashed" | "finished";

export type RunEvent =
  | { readonly kind: "ring"; readonly index: number; readonly outcome: RingOutcome; readonly chain: number }
  | { readonly kind: "launch" }
  | { readonly kind: "land"; readonly g: number; readonly airTime: number }
  | { readonly kind: "crash"; readonly reason: CrashReason; readonly g: number }
  | { readonly kind: "finish" };

export interface RunState {
  readonly course: Course;
  readonly spline: TrackSpline;
  phase: RunPhase;
  t: number;
  x: number;
  y: number;
  /** Speed along the track, or the magnitude of (vx, vy) in the air. */
  v: number;
  vx: number;
  vy: number;
  angle: number;
  dir: 1 | -1;
  g: number;
  peakG: number;
  airTime: number;
  reverseTime: number;
  chain: number;
  bestChain: number;
  rings: RingOutcome[];
  crash: CrashReason | null;
  events: RunEvent[];
}

export interface Medals { readonly speed: boolean; readonly clay: boolean; readonly chain: boolean }

/** Screen = (ox + x * scale, oy - y * scale), in CSS pixels. */
export interface View { ox: number; oy: number; scale: number }
export interface Insets { readonly left: number; readonly right: number; readonly top: number; readonly bottom: number }

export interface MachCone { x: number; y: number; angle: number; life: number }
export interface TrailPoint { readonly x: number; readonly y: number; readonly v: number }

export interface Scene {
  readonly course: Course;
  spline: TrackSpline;
  stress: Float32Array;
  /** Ring outcomes predicted while editing, or the live ones during a run. */
  rings: readonly RingOutcome[];
  readonly view: View;
  editing: boolean;
  /** Index of the currently selected interior track stone (`1..nodes.length - 2`). */
  activeHandle: number;
  run: RunState | null;
  trail: TrailPoint[];
  previousTrail: readonly TrailPoint[];
  ghost: Cycloid | null;
  debris: readonly Debris[];
  cones: MachCone[];
  readonly particles: ParticlePool;
  readonly texts: FloatingTextPool;
  clock: number;
  shakeX: number;
  shakeY: number;
}

export const PALETTE = {
  ink: "#2c2926",
  slate: "#4c6076",
  ivory: "#fbf5e8",
  brass: "#b98a3a",
  gold: "#dda63a",
  terracotta: "#c0603c",
  amber: "#e79a2b",
  crimson: "#c22f2b",
} as const;

export const CANYON_NAMES = ["mesa", "arch", "valley", "drop", "abyss", "spire"] as const;

/** Local English source copy. Catalog translations win whenever the key exists. */
export const COPY = {
  title: "Slipstream",
  "canyon.mesa": "Red Mesa",
  "canyon.arch": "Tangent Arch",
  "canyon.valley": "Signed Valley",
  "canyon.drop": "Double Drop",
  "canyon.abyss": "Updraft Abyss",
  "canyon.spire": "Brachistochrone Spire",
  "canyon.wild": "Wild Canyon {n}",
  "canyon.daily": "Daily Canyon",
  launch: "Launch",
  edit: "Edit",
  corner: "Corner",
  smooth: "Smooth",
  ghost: "Ghost",
  prev: "Previous canyon",
  next: "Next canyon",
  clay: "Clay",
  clayLeft: "Clay left in the silo",
  clayHint: "Dip low to gain clay",
  handle: "Track stone {n}",
  stage: "Slipstream canyon",
  hint: "Drag the stones, then launch",
  "ring.hit": "Through!",
  "ring.perfect": "Perfect tangent ×2!",
  "crash.cusp": "Sharp corner! {g} G",
  "crash.gforce": "Curve too tight! {g} G",
  "crash.landing": "Hard landing! {g} G",
  "crash.stalled": "Out of speed!",
  stallToast: "Stalled on climb — deepen the drop or smooth the slope",
  "medal.speed": "Speed",
  "medal.clay": "Clay",
  "medal.chain": "Tangents",
  "result.gold": "Gold clear!",
  "result.clear": "Canyon cleared!",
  "result.score": "Score",
  "result.time": "Time",
  "result.peakG": "Peak G",
  "result.streak": "Tangent streak",
  "result.ghostWon": "You beat the golden ghost by {s} s",
  "result.ghostLost": "The golden ghost won by {s} s",
  "result.ghostTie": "Tied with the golden ghost",
  "result.refine": "Refine track",
  seconds: "{s} s",
  "how.1": "Drag stones to sculpt one smooth ramp.",
  "how.2": "Match each ring's angle. Dig valleys to earn clay.",
  "how.3": "Red edges break your skis. Smooth them out.",
  "how.keys": "Space launch · Arrows sculpt · C corner",
} as const;

export type CopyId = keyof typeof COPY;
