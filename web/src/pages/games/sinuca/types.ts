// Shared geometry, types, and palette constants for Etude Sinuca (Pool & Brazilian Billiards).
// All physics coordinates live in a canonical 2:1 landscape playfield (1000 × 500) independent of screen size or portrait rotation.

export const TABLE_W = 1000;
export const TABLE_H = 500;
export const RAIL_THICKNESS = 54;
export const BALL_R = 14.5;
export const CORNER_POCKET_R = 26.5;
export const SIDE_POCKET_R = 24.5;
export const CORNER_MOUTH_GAP = 33;
export const SIDE_MOUTH_GAP = 30;
export const HEAD_STRING_X = TABLE_W * 0.25;
export const FOOT_SPOT_X = TABLE_W * 0.74;
export const FOOT_SPOT_Y = TABLE_H * 0.5;
export const MAX_SHOT_SPEED = 1420;
export const MIN_SHOT_SPEED = 110;

export type PlayMode = "2p" | "bot" | "free";
export type Ruleset = "8ball" | "sinuca7" | "9ball";
export type BotDifficulty = "casual" | "club" | "shark";
export type FeltTheme = "emerald" | "slate" | "navy";
export type AimGuideMode = "standard" | "pro";
export type BallGroup = "solids" | "stripes";
export type PlayerId = 1 | 2;

export interface Vec2 {
  x: number;
  y: number;
}

export interface Quat {
  w: number;
  x: number;
  y: number;
  z: number;
}

export interface Pocket {
  readonly id: number;
  readonly x: number;
  readonly y: number;
  readonly r: number;
  readonly kind: "corner" | "side";
}

export interface JawPost {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

export interface Ball {
  id: number; // 0 = cue ball, 1..15 = numbered balls
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Cue spin carried after strike: spinX = side english (-1..1), spinY = follow (+) / draw (-). */
  spinX: number;
  spinY: number;
  /** 3D orientation quaternion so stripes and numbers roll realistically on the 2D canvas. */
  quat: Quat;
  potted: boolean;
  /** Target pocket coordinates & smooth sink animation progress (0 = falling, 1 = gone). */
  pocketX: number;
  pocketY: number;
  sinkProgress: number;
}

export type CollisionKind = "ball" | "rail" | "pocket";

export interface PhysicsEvent {
  kind: CollisionKind;
  ballA: number;
  ballB?: number;
  pocketId?: number;
  intensity: number; // 0..1 normalized for audio
}

export interface ShotRecord {
  firstContactId: number | null;
  pottedIds: number[];
  cuePotted: boolean;
  railAfterContact: boolean;
}

export interface AimPreview {
  angle: number;
  cueStart: Vec2;
  ghost: Vec2;
  hitKind: "ball" | "rail";
  targetBallId: number | null;
  objectEnd: Vec2 | null;
  deflectEnd: Vec2 | null;
  bankEnd: Vec2 | null;
}

export type TurnPhase = "aiming" | "ball-in-hand" | "shooting" | "bot-thinking" | "game-over";

export interface MatchState {
  mode: PlayMode;
  ruleset: Ruleset;
  difficulty: BotDifficulty;
  phase: TurnPhase;
  currentPlayer: PlayerId;
  groups: Record<PlayerId, BallGroup | null>;
  scores: Record<PlayerId, number>;
  isBreakShot: boolean;
  kitchenOnly: boolean;
  turnCount: number;
  currentRun: number;
  maxRun: number;
  totalPotted: number;
  winner: PlayerId | null;
  winReasonKey: string | null;
  bannerKey: string | null;
  bannerTone: "neutral" | "good" | "foul";
  shotRecord: ShotRecord;
  balls: Ball[];
}

export const POCKETS: readonly Pocket[] = [
  { id: 0, x: 4, y: 4, r: CORNER_POCKET_R, kind: "corner" },
  { id: 1, x: TABLE_W / 2, y: -5, r: SIDE_POCKET_R, kind: "side" },
  { id: 2, x: TABLE_W - 4, y: 4, r: CORNER_POCKET_R, kind: "corner" },
  { id: 3, x: 4, y: TABLE_H - 4, r: CORNER_POCKET_R, kind: "corner" },
  { id: 4, x: TABLE_W / 2, y: TABLE_H + 5, r: SIDE_POCKET_R, kind: "side" },
  { id: 5, x: TABLE_W - 4, y: TABLE_H - 4, r: CORNER_POCKET_R, kind: "corner" },
];

/** Rounded rubber cushion jaw tips framing each pocket mouth so angled balls bounce naturally. */
export const JAW_POSTS: readonly JawPost[] = [
  // Top-left corner
  { x: CORNER_MOUTH_GAP, y: -3, r: 5 },
  { x: -3, y: CORNER_MOUTH_GAP, r: 5 },
  // Top-center side
  { x: TABLE_W / 2 - SIDE_MOUTH_GAP, y: -3, r: 5 },
  { x: TABLE_W / 2 + SIDE_MOUTH_GAP, y: -3, r: 5 },
  // Top-right corner
  { x: TABLE_W - CORNER_MOUTH_GAP, y: -3, r: 5 },
  { x: TABLE_W + 3, y: CORNER_MOUTH_GAP, r: 5 },
  // Bottom-left corner
  { x: CORNER_MOUTH_GAP, y: TABLE_H + 3, r: 5 },
  { x: -3, y: TABLE_H - CORNER_MOUTH_GAP, r: 5 },
  // Bottom-center side
  { x: TABLE_W / 2 - SIDE_MOUTH_GAP, y: TABLE_H + 3, r: 5 },
  { x: TABLE_W / 2 + SIDE_MOUTH_GAP, y: TABLE_H + 3, r: 5 },
  // Bottom-right corner
  { x: TABLE_W - CORNER_MOUTH_GAP, y: TABLE_H + 3, r: 5 },
  { x: TABLE_W + 3, y: TABLE_H - CORNER_MOUTH_GAP, r: 5 },
];

export interface BallStyle {
  readonly color: string;
  readonly stripe: boolean;
}

/** Traditional tournament phenolic ball palette (refined for crisp dark & light legibility). */
export const BALL_STYLES: Readonly<Record<number, BallStyle>> = {
  0: { color: "#f6f3eb", stripe: false },
  1: { color: "#e5b528", stripe: false },
  2: { color: "#2b63b8", stripe: false },
  3: { color: "#cc3b34", stripe: false },
  4: { color: "#6c439c", stripe: false },
  5: { color: "#df6c24", stripe: false },
  6: { color: "#217a4d", stripe: false },
  7: { color: "#7d2d2a", stripe: false },
  8: { color: "#1d1e22", stripe: false },
  9: { color: "#e5b528", stripe: true },
  10: { color: "#2b63b8", stripe: true },
  11: { color: "#cc3b34", stripe: true },
  12: { color: "#6c439c", stripe: true },
  13: { color: "#df6c24", stripe: true },
  14: { color: "#217a4d", stripe: true },
  15: { color: "#7d2d2a", stripe: true },
};

export interface FeltPalette {
  readonly feltBase: string;
  readonly feltCenter: string;
  readonly feltEdge: string;
  readonly cushion: string;
  readonly cushionInner: string;
  readonly woodOuter: string;
  readonly woodInner: string;
  readonly woodHighlight: string;
  readonly lineColor: string;
}

export const FELT_PALETTES: Readonly<Record<FeltTheme, FeltPalette>> = {
  emerald: {
    feltBase: "#14533e",
    feltCenter: "#1b694f",
    feltEdge: "#0d3a2b",
    cushion: "#114735",
    cushionInner: "#0b2f23",
    woodOuter: "#3b2418",
    woodInner: "#5b3824",
    woodHighlight: "#7a4e35",
    lineColor: "rgba(244, 240, 228, 0.22)",
  },
  slate: {
    feltBase: "#1b4447",
    feltCenter: "#23575b",
    feltEdge: "#112e30",
    cushion: "#173c3f",
    cushionInner: "#0e2628",
    woodOuter: "#2b2522",
    woodInner: "#433934",
    woodHighlight: "#5e5049",
    lineColor: "rgba(235, 242, 242, 0.22)",
  },
  navy: {
    feltBase: "#183354",
    feltCenter: "#21446e",
    feltEdge: "#102239",
    cushion: "#142c49",
    cushionInner: "#0c1c30",
    woodOuter: "#2e201a",
    woodInner: "#4a3327",
    woodHighlight: "#674939",
    lineColor: "rgba(235, 241, 248, 0.22)",
  },
};

export function identityQuat(): Quat {
  return { w: 1, x: 0, y: 0, z: 0 };
}

export function createBall(id: number, x: number, y: number): Ball {
  // Give each ball a slightly varied starting orientation so the rack looks natural.
  const a = id * 0.43;
  const s = Math.sin(a * 0.5);
  return {
    id,
    x,
    y,
    vx: 0,
    vy: 0,
    spinX: 0,
    spinY: 0,
    quat: { w: Math.cos(a * 0.5), x: s * 0.55, y: s * 0.65, z: s * 0.52 },
    potted: false,
    pocketX: 0,
    pocketY: 0,
    sinkProgress: 0,
  };
}
