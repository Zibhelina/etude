// Multi-difficulty Sinuca Bot AI (`casual` | `club` | `shark`).
// Evaluates every legal target ball × all 6 pockets, checks cue->ghost and object->pocket clearance,
// computes cut angle & power, supports ball-in-hand placement, and falls back to safe legal contact.

import { clampCuePlacement } from "./physics.ts";
import { getLegalTargetIds } from "./rules.ts";
import {
  BALL_R,
  POCKETS,
  TABLE_H,
  TABLE_W,
  type Ball,
  type BotDifficulty,
  type MatchState,
  type Vec2,
} from "./types.ts";

export interface BotShotPlan {
  angle: number;
  power: number;
  spinX: number;
  spinY: number;
  cuePlacement?: Vec2;
}

const JITTER_RAD: Record<BotDifficulty, number> = {
  casual: 0.048,
  club: 0.022,
  shark: 0.006,
};

/** Checks if the segment from `a` to `b` is blocked by any ball other than `ignoreIds`. */
function isPathClear(
  balls: readonly Ball[],
  a: Vec2,
  b: Vec2,
  ignoreIds: readonly number[],
  clearanceRadius: number,
): boolean {
  const vx = b.x - a.x;
  const vy = b.y - a.y;
  const lenSq = vx * vx + vy * vy;
  if (lenSq < 1e-6) return true;
  const rSq = clearanceRadius * clearanceRadius;
  for (const ball of balls) {
    if (ball.potted || ignoreIds.includes(ball.id)) continue;
    const t = Math.max(0, Math.min(1, ((ball.x - a.x) * vx + (ball.y - a.y) * vy) / lenSq));
    const px = a.x + t * vx;
    const py = a.y + t * vy;
    const dx = ball.x - px;
    const dy = ball.y - py;
    if (dx * dx + dy * dy < rSq) return false;
  }
  return true;
}

/** Slightly pulls pocket aim target inward toward the playfield so shots enter the mouth cleanly. */
function pocketAimPoint(pocketId: number): Vec2 {
  const p = POCKETS[pocketId];
  const inset = p.kind === "corner" ? 13 : 9;
  const cx = TABLE_W * 0.5;
  const cy = TABLE_H * 0.5;
  const dx = cx - p.x;
  const dy = cy - p.y;
  const len = Math.hypot(dx, dy) || 1;
  return { x: p.x + (dx / len) * inset, y: p.y + (dy / len) * inset };
}

interface Candidate {
  score: number;
  angle: number;
  power: number;
  spinY: number;
}

function evaluateShotsFrom(
  balls: readonly Ball[],
  cuePos: Vec2,
  targetIds: readonly number[],
): Candidate | null {
  let best: Candidate | null = null;

  for (const tid of targetIds) {
    const obj = balls.find((b) => b.id === tid && !b.potted);
    if (!obj) continue;

    for (const pocket of POCKETS) {
      const aim = pocketAimPoint(pocket.id);
      const toPocketX = aim.x - obj.x;
      const toPocketY = aim.y - obj.y;
      const distObjPocket = Math.hypot(toPocketX, toPocketY);
      if (distObjPocket < 1) continue;
      const ux = toPocketX / distObjPocket;
      const uy = toPocketY / distObjPocket;

      // Exact ghost ball center behind the object ball.
      const ghost: Vec2 = {
        x: obj.x - ux * (BALL_R * 2),
        y: obj.y - uy * (BALL_R * 2),
      };
      // Reject ghosts outside table bounds.
      if (ghost.x < BALL_R + 2 || ghost.x > TABLE_W - BALL_R - 2 || ghost.y < BALL_R + 2 || ghost.y > TABLE_H - BALL_R - 2) {
        continue;
      }

      const toGhostX = ghost.x - cuePos.x;
      const toGhostY = ghost.y - cuePos.y;
      const distCueGhost = Math.hypot(toGhostX, toGhostY);
      if (distCueGhost < 1) continue;
      const cx = toGhostX / distCueGhost;
      const cy = toGhostY / distCueGhost;

      // Cut angle cosine: 1.0 = dead straight, 0.0 = 90° impossible thin cut.
      const cutCos = cx * ux + cy * uy;
      if (cutCos < 0.24) continue;

      const cueClear = isPathClear(balls, cuePos, ghost, [0, tid], BALL_R * 2.02);
      const objClear = isPathClear(balls, obj, aim, [0, tid], BALL_R * 2.02);
      if (!cueClear || !objClear) continue;

      // Score favors straighter cuts and shorter combined distances.
      const totalDist = distCueGhost + distObjPocket;
      const score = cutCos * 120 - totalDist * 0.085 + (pocket.kind === "corner" ? 4 : 0);
      const rawPower = Math.min(0.84, Math.max(0.28, (totalDist / 1080) * (1.18 - cutCos * 0.28) + 0.16));
      const spinY = cutCos > 0.78 ? 0.12 : 0;

      if (!best || score > best.score) {
        best = {
          score,
          angle: Math.atan2(toGhostY, toGhostX),
          power: rawPower,
          spinY,
        };
      }
    }
  }

  return best;
}

/** Computes a complete shot plan (and optional ball-in-hand spot) for the Bot. */
export function chooseBotShot(state: MatchState, rng: () => number = Math.random): BotShotPlan {
  const cue = state.balls.find((b) => b.id === 0 && !b.potted);
  const targetIds = getLegalTargetIds(state);

  // Powerful break shot if opening.
  if (state.isBreakShot && cue) {
    const jitter = (rng() - 0.5) * 0.03;
    return {
      angle: jitter,
      power: 0.92,
      spinX: 0,
      spinY: 0.18,
    };
  }

  // If bot has ball-in-hand (or cue needs placement), test straight-in spots behind legal targets!
  let cuePos: Vec2 = cue ? { x: cue.x, y: cue.y } : { x: TABLE_W * 0.22, y: TABLE_H * 0.5 };
  let chosenPlacement: Vec2 | undefined;

  if (state.shotRecord.cuePotted || !cue || state.phase === "ball-in-hand") {
    let bestPlacementScore = -Infinity;
    let bestPlan: Candidate | null = null;
    for (const tid of targetIds) {
      const obj = state.balls.find((b) => b.id === tid && !b.potted);
      if (!obj) continue;
      for (const pocket of POCKETS) {
        const aim = pocketAimPoint(pocket.id);
        const dx = aim.x - obj.x;
        const dy = aim.y - obj.y;
        const len = Math.hypot(dx, dy) || 1;
        const desired = clampCuePlacement(
          state.balls,
          obj.x - (dx / len) * 140,
          obj.y - (dy / len) * 140,
          state.kitchenOnly,
        );
        const cand = evaluateShotsFrom(state.balls, desired, [tid]);
        if (cand && cand.score > bestPlacementScore) {
          bestPlacementScore = cand.score;
          bestPlan = cand;
          chosenPlacement = desired;
        }
      }
    }
    if (chosenPlacement && bestPlan) {
      const jitter = (rng() - 0.5) * 2 * JITTER_RAD[state.difficulty];
      return {
        angle: bestPlan.angle + jitter,
        power: bestPlan.power,
        spinX: 0,
        spinY: bestPlan.spinY,
        cuePlacement: chosenPlacement,
      };
    }
    chosenPlacement = clampCuePlacement(state.balls, TABLE_W * 0.24, TABLE_H * 0.5, state.kitchenOnly);
    cuePos = chosenPlacement;
  }

  // Standard shot evaluation from current cue position.
  const best = evaluateShotsFrom(state.balls, cuePos, targetIds);
  if (best) {
    const jitter = (rng() - 0.5) * 2 * JITTER_RAD[state.difficulty];
    return {
      angle: best.angle + jitter,
      power: Math.max(0.22, Math.min(0.95, best.power + (rng() - 0.5) * 0.06)),
      spinX: 0,
      spinY: best.spinY,
      cuePlacement: chosenPlacement,
    };
  }

  // Safety fallback: aim directly at the nearest unobstructed legal target ball.
  let fallbackTarget: Ball | null = null;
  let fallbackDist = Infinity;
  for (const tid of targetIds) {
    const b = state.balls.find((x) => x.id === tid && !x.potted);
    if (!b) continue;
    const d = Math.hypot(b.x - cuePos.x, b.y - cuePos.y);
    const clear = isPathClear(state.balls, cuePos, b, [0, tid], BALL_R * 1.9);
    const effective = clear ? d : d + 600;
    if (effective < fallbackDist) {
      fallbackDist = effective;
      fallbackTarget = b;
    }
  }

  const angle = fallbackTarget
    ? Math.atan2(fallbackTarget.y - cuePos.y, fallbackTarget.x - cuePos.x) + (rng() - 0.5) * 0.05
    : 0;

  return {
    angle,
    power: 0.48,
    spinX: 0,
    spinY: 0,
    cuePlacement: chosenPlacement,
  };
}
