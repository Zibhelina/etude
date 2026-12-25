// Deterministic 480Hz fixed-substep 2D rigid-body billiards physics engine.
// Handles elastic circle collisions, pocket jaw knuckles, cue spin (follow/draw/english),
// 3D quaternion ball rolling, and exact ghost-ball trajectory raycasting.

import {
  BALL_R,
  CORNER_MOUTH_GAP,
  HEAD_STRING_X,
  JAW_POSTS,
  MAX_SHOT_SPEED,
  MIN_SHOT_SPEED,
  POCKETS,
  SIDE_MOUTH_GAP,
  TABLE_H,
  TABLE_W,
  type AimPreview,
  type Ball,
  type PhysicsEvent,
  type Quat,
  type ShotRecord,
  type Vec2,
} from "./types.ts";

const SUBSTEPS = 8;
const BALL_RESTITUTION = 0.945;
const RAIL_RESTITUTION = 0.80;
const LINEAR_DRAG = 0.62; // Exponential damping per second
const ROLLING_DECEL = 42; // Constant felt rolling deceleration (px/s^2)
const STOP_SPEED = 6.5;
const SPIN_DECAY = 2.4;

function multiplyQuat(a: Quat, b: Quat): Quat {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

function normalizeQuat(q: Quat): Quat {
  const len = Math.hypot(q.w, q.x, q.y, q.z) || 1;
  return { w: q.w / len, x: q.x / len, y: q.y / len, z: q.z / len };
}

/** Advances a ball's 3D orientation quaternion according to its displacement (dx, dy) on the felt. */
function rollBallQuat(ball: Ball, dx: number, dy: number): void {
  const dist = Math.hypot(dx, dy);
  if (dist < 1e-5) return;
  // Rolling axis lies perpendicular to motion in the XY plane: (-dy, dx, 0)
  const ax = -dy / dist;
  const ay = dx / dist;
  const angle = dist / BALL_R;
  const half = angle * 0.5;
  const s = Math.sin(half);
  const dq: Quat = { w: Math.cos(half), x: ax * s, y: ay * s, z: 0 };
  ball.quat = normalizeQuat(multiplyQuat(dq, ball.quat));
}

/** Applies a cue strike to the cue ball with normalized power (0..1) and tip spin (-1..1). */
export function strikeCueBall(
  balls: Ball[],
  angle: number,
  power: number,
  spinX: number,
  spinY: number,
): boolean {
  const cue = balls.find((b) => b.id === 0 && !b.potted);
  if (!cue) return false;
  const clamped = Math.max(0.03, Math.min(1, power));
  // Smooth ease-in curve so soft touch shots are controllable and full-power breaks feel explosive.
  const eased = Math.pow(clamped, 1.32);
  const speed = MIN_SHOT_SPEED + (MAX_SHOT_SPEED - MIN_SHOT_SPEED) * eased;
  cue.vx = Math.cos(angle) * speed;
  cue.vy = Math.sin(angle) * speed;
  cue.spinX = Math.max(-1, Math.min(1, spinX)) * eased;
  cue.spinY = Math.max(-1, Math.min(1, spinY)) * eased;
  return true;
}

export function isTableMoving(balls: readonly Ball[]): boolean {
  for (const b of balls) {
    if (b.potted) {
      if (b.sinkProgress < 1) return true;
      continue;
    }
    if (Math.hypot(b.vx, b.vy) > 0.1) return true;
  }
  return false;
}

/** Checks if a coordinate is near an open pocket mouth along a given cushion. */
function inTopBottomMouth(x: number): boolean {
  if (x < CORNER_MOUTH_GAP) return true;
  if (x > TABLE_W - CORNER_MOUTH_GAP) return true;
  if (Math.abs(x - TABLE_W / 2) < SIDE_MOUTH_GAP) return true;
  return false;
}

function inLeftRightMouth(y: number): boolean {
  if (y < CORNER_MOUTH_GAP) return true;
  if (y > TABLE_H - CORNER_MOUTH_GAP) return true;
  return false;
}

/** Advances the entire table by `dt` seconds (clamped for tab switches) using 8 substeps. */
export function stepPhysics(
  balls: Ball[],
  dtSeconds: number,
  shotRecord?: ShotRecord,
): PhysicsEvent[] {
  const dt = Math.min(0.04, Math.max(0, dtSeconds));
  if (dt <= 0) return [];
  const events: PhysicsEvent[] = [];
  const subDt = dt / SUBSTEPS;

  // Advance sink animations for already-potted balls.
  for (const b of balls) {
    if (b.potted && b.sinkProgress < 1) {
      b.sinkProgress = Math.min(1, b.sinkProgress + dt * 4.2);
      b.x += (b.pocketX - b.x) * Math.min(1, dt * 14);
      b.y += (b.pocketY - b.y) * Math.min(1, dt * 14);
    }
  }

  for (let step = 0; step < SUBSTEPS; step++) {
    // 1. Integrate positions, spin roll, and felt friction.
    for (const b of balls) {
      if (b.potted) continue;
      const speed = Math.hypot(b.vx, b.vy);
      if (speed > 0) {
        const dx = b.vx * subDt;
        const dy = b.vy * subDt;
        b.x += dx;
        b.y += dy;
        rollBallQuat(b, dx, dy);

        // Apply gentle follow/draw longitudinal acceleration while sliding.
        if (b.id === 0 && Math.abs(b.spinY) > 0.01) {
          const dirX = b.vx / speed;
          const dirY = b.vy / speed;
          const accel = b.spinY * 145 * subDt;
          b.vx += dirX * accel;
          b.vy += dirY * accel;
        }

        // Exponential drag + constant rolling friction.
        const damp = Math.exp(-LINEAR_DRAG * subDt);
        const nextSpeed = Math.max(0, speed * damp - ROLLING_DECEL * subDt);
        if (nextSpeed <= STOP_SPEED) {
          b.vx = 0;
          b.vy = 0;
          b.spinX = 0;
          b.spinY = 0;
        } else {
          const ratio = nextSpeed / speed;
          b.vx *= ratio;
          b.vy *= ratio;
        }
      }
      if (Math.abs(b.spinX) > 0.005) b.spinX *= Math.exp(-SPIN_DECAY * subDt);
      else b.spinX = 0;
      if (Math.abs(b.spinY) > 0.005) b.spinY *= Math.exp(-SPIN_DECAY * subDt);
      else b.spinY = 0;
    }

    // 2. Pocket capture check.
    for (const b of balls) {
      if (b.potted) continue;
      for (const p of POCKETS) {
        const d = Math.hypot(b.x - p.x, b.y - p.y);
        // Capture when ball center enters the pocket drop zone.
        if (d < p.r - 1.5) {
          const impact = Math.min(1, Math.hypot(b.vx, b.vy) / 550);
          b.potted = true;
          b.vx = 0;
          b.vy = 0;
          b.spinX = 0;
          b.spinY = 0;
          b.pocketX = p.x;
          b.pocketY = p.y;
          b.sinkProgress = 0.01;
          events.push({ kind: "pocket", ballA: b.id, pocketId: p.id, intensity: Math.max(0.3, impact) });
          if (shotRecord) {
            if (b.id === 0) shotRecord.cuePotted = true;
            else if (!shotRecord.pottedIds.includes(b.id)) shotRecord.pottedIds.push(b.id);
          }
          break;
        }
      }
    }

    // 3. Straight cushion bounces (skipping open pocket mouths).
    for (const b of balls) {
      if (b.potted) continue;
      let hitRail = false;
      let impactSpeed = 0;

      if (b.x - BALL_R < 0 && !inLeftRightMouth(b.y)) {
        b.x = BALL_R;
        if (b.vx < 0) {
          impactSpeed = Math.abs(b.vx);
          b.vx = -b.vx * RAIL_RESTITUTION;
          // Side english deflects rebound along the rail tangent.
          if (b.id === 0 && Math.abs(b.spinX) > 0.02) {
            b.vy += b.spinX * impactSpeed * 0.24;
            b.spinX *= 0.45;
          }
          hitRail = true;
        }
      } else if (b.x + BALL_R > TABLE_W && !inLeftRightMouth(b.y)) {
        b.x = TABLE_W - BALL_R;
        if (b.vx > 0) {
          impactSpeed = Math.abs(b.vx);
          b.vx = -b.vx * RAIL_RESTITUTION;
          if (b.id === 0 && Math.abs(b.spinX) > 0.02) {
            b.vy -= b.spinX * impactSpeed * 0.24;
            b.spinX *= 0.45;
          }
          hitRail = true;
        }
      }

      if (b.y - BALL_R < 0 && !inTopBottomMouth(b.x)) {
        b.y = BALL_R;
        if (b.vy < 0) {
          impactSpeed = Math.max(impactSpeed, Math.abs(b.vy));
          b.vy = -b.vy * RAIL_RESTITUTION;
          if (b.id === 0 && Math.abs(b.spinX) > 0.02) {
            b.vx -= b.spinX * impactSpeed * 0.24;
            b.spinX *= 0.45;
          }
          hitRail = true;
        }
      } else if (b.y + BALL_R > TABLE_H && !inTopBottomMouth(b.x)) {
        b.y = TABLE_H - BALL_R;
        if (b.vy > 0) {
          impactSpeed = Math.max(impactSpeed, Math.abs(b.vy));
          b.vy = -b.vy * RAIL_RESTITUTION;
          if (b.id === 0 && Math.abs(b.spinX) > 0.02) {
            b.vx += b.spinX * impactSpeed * 0.24;
            b.spinX *= 0.45;
          }
          hitRail = true;
        }
      }

      // Safety outer clamp behind pocket mouths in case of extreme break angle.
      if (b.x < -12) { b.x = -12; b.vx = Math.abs(b.vx) * 0.5; }
      if (b.x > TABLE_W + 12) { b.x = TABLE_W + 12; b.vx = -Math.abs(b.vx) * 0.5; }
      if (b.y < -12) { b.y = -12; b.vy = Math.abs(b.vy) * 0.5; }
      if (b.y > TABLE_H + 12) { b.y = TABLE_H + 12; b.vy = -Math.abs(b.vy) * 0.5; }

      if (hitRail && impactSpeed > 18) {
        events.push({ kind: "rail", ballA: b.id, intensity: Math.min(1, impactSpeed / 700) });
        if (shotRecord && shotRecord.firstContactId !== null) shotRecord.railAfterContact = true;
      }
    }

    // 4. Pocket jaw knuckle collisions.
    for (const b of balls) {
      if (b.potted) continue;
      for (const jaw of JAW_POSTS) {
        const dx = b.x - jaw.x;
        const dy = b.y - jaw.y;
        const minDist = BALL_R + jaw.r;
        const distSq = dx * dx + dy * dy;
        if (distSq < minDist * minDist && distSq > 1e-8) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          b.x = jaw.x + nx * minDist;
          b.y = jaw.y + ny * minDist;
          const vn = b.vx * nx + b.vy * ny;
          if (vn < 0) {
            const imp = -(1 + RAIL_RESTITUTION * 0.9) * vn;
            b.vx += nx * imp;
            b.vy += ny * imp;
            if (Math.abs(vn) > 20) {
              events.push({ kind: "rail", ballA: b.id, intensity: Math.min(1, Math.abs(vn) / 680) });
              if (shotRecord && shotRecord.firstContactId !== null) shotRecord.railAfterContact = true;
            }
          }
        }
      }
    }

    // 5. Ball-to-ball elastic collisions with positional separation & cue follow/draw response.
    const minDist = BALL_R * 2;
    const minDistSq = minDist * minDist;
    for (let i = 0; i < balls.length; i++) {
      const a = balls[i];
      if (a.potted) continue;
      for (let j = i + 1; j < balls.length; j++) {
        const b = balls[j];
        if (b.potted) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const distSq = dx * dx + dy * dy;
        if (distSq >= minDistSq || distSq < 1e-10) continue;

        const dist = Math.sqrt(distSq);
        const nx = dx / dist;
        const ny = dy / dist;

        // Separate overlap equally so racked balls never fuse.
        const overlap = (minDist - dist) * 0.5 + 0.01;
        a.x -= nx * overlap;
        a.y -= ny * overlap;
        b.x += nx * overlap;
        b.y += ny * overlap;

        const rvx = b.vx - a.vx;
        const rvy = b.vy - a.vy;
        const velAlongNormal = rvx * nx + rvy * ny;
        if (velAlongNormal > 0) continue;

        const impulse = (-(1 + BALL_RESTITUTION) * velAlongNormal) * 0.5;
        a.vx -= impulse * nx;
        a.vy -= impulse * ny;
        b.vx += impulse * nx;
        b.vy += impulse * ny;

        // Record first ball struck by the cue ball for foul adjudication.
        if (shotRecord && shotRecord.firstContactId === null) {
          if (a.id === 0) shotRecord.firstContactId = b.id;
          else if (b.id === 0) shotRecord.firstContactId = a.id;
        }

        // Authentic follow / draw spin kick on cue ball contact.
        const cueBall = a.id === 0 ? a : b.id === 0 ? b : null;
        if (cueBall && Math.abs(cueBall.spinY) > 0.03) {
          const toObjX = cueBall === a ? nx : -nx;
          const toObjY = cueBall === a ? ny : -ny;
          const spinKick = cueBall.spinY * Math.abs(velAlongNormal) * 0.42;
          cueBall.vx += toObjX * spinKick;
          cueBall.vy += toObjY * spinKick;
          cueBall.spinY *= 0.25;
        }

        const impactSpeed = Math.abs(velAlongNormal);
        if (impactSpeed > 12) {
          events.push({
            kind: "ball",
            ballA: a.id,
            ballB: b.id,
            intensity: Math.min(1, impactSpeed / 780),
          });
        }
      }
    }
  }

  return events;
}

/** Validates whether `(x, y)` is a legal ball-in-hand cue-ball placement. */
export function isValidCuePlacement(
  balls: readonly Ball[],
  x: number,
  y: number,
  kitchenOnly: boolean,
): boolean {
  const minX = BALL_R + 4;
  const maxX = kitchenOnly ? HEAD_STRING_X - BALL_R : TABLE_W - BALL_R - 4;
  const minY = BALL_R + 4;
  const maxY = TABLE_H - BALL_R - 4;
  if (x < minX || x > maxX || y < minY || y > maxY) return false;
  for (const b of balls) {
    if (b.id === 0 || b.potted) continue;
    if (Math.hypot(b.x - x, b.y - y) < BALL_R * 2 + 2.5) return false;
  }
  return true;
}

/** Clamps a desired placement point into the nearest valid ball-in-hand spot. */
export function clampCuePlacement(
  balls: readonly Ball[],
  rawX: number,
  rawY: number,
  kitchenOnly: boolean,
): Vec2 {
  const minX = BALL_R + 4;
  const maxX = kitchenOnly ? HEAD_STRING_X - BALL_R : TABLE_W - BALL_R - 4;
  const minY = BALL_R + 4;
  const maxY = TABLE_H - BALL_R - 4;
  let x = Math.max(minX, Math.min(maxX, rawX));
  let y = Math.max(minY, Math.min(maxY, rawY));

  if (isValidCuePlacement(balls, x, y, kitchenOnly)) return { x, y };

  // Spiral search for the closest clear point.
  for (let r = 8; r <= 180; r += 8) {
    for (let a = 0; a < 16; a++) {
      const ang = (a / 16) * Math.PI * 2;
      const cx = Math.max(minX, Math.min(maxX, x + Math.cos(ang) * r));
      const cy = Math.max(minY, Math.min(maxY, y + Math.sin(ang) * r));
      if (isValidCuePlacement(balls, cx, cy, kitchenOnly)) return { x: cx, y: cy };
    }
  }
  return { x: Math.min(maxX, HEAD_STRING_X * 0.6), y: TABLE_H * 0.5 };
}

/**
 * Casts the cue ball along `angle` to find exact first impact (object ball or cushion)
 * and computes the ghost ball, object-ball predicted path, and cue-ball tangent deflection.
 */
export function computeAimPreview(
  balls: readonly Ball[],
  angle: number,
  spinY: number,
  proMode: boolean,
): AimPreview | null {
  const cue = balls.find((b) => b.id === 0 && !b.potted);
  if (!cue) return null;

  const dx = Math.cos(angle);
  const dy = Math.sin(angle);
  const minX = BALL_R;
  const maxX = TABLE_W - BALL_R;
  const minY = BALL_R;
  const maxY = TABLE_H - BALL_R;

  // Distance to cushions.
  let bestT = Infinity;
  let railNormal: Vec2 = { x: 0, y: 0 };

  if (dx < -1e-6) {
    const t = (minX - cue.x) / dx;
    if (t > 0 && t < bestT) { bestT = t; railNormal = { x: 1, y: 0 }; }
  } else if (dx > 1e-6) {
    const t = (maxX - cue.x) / dx;
    if (t > 0 && t < bestT) { bestT = t; railNormal = { x: -1, y: 0 }; }
  }
  if (dy < -1e-6) {
    const t = (minY - cue.y) / dy;
    if (t > 0 && t < bestT) { bestT = t; railNormal = { x: 0, y: 1 }; }
  } else if (dy > 1e-6) {
    const t = (maxY - cue.y) / dy;
    if (t > 0 && t < bestT) { bestT = t; railNormal = { x: 0, y: -1 }; }
  }

  // Distance to nearest swept-circle object ball collision (radius = 2 * BALL_R).
  const hitR = BALL_R * 2;
  const hitRSq = hitR * hitR;
  let hitBall: Ball | null = null;
  for (const b of balls) {
    if (b.id === 0 || b.potted) continue;
    const ocx = b.x - cue.x;
    const ocy = b.y - cue.y;
    const proj = ocx * dx + ocy * dy;
    if (proj <= 0) continue;
    const perpSq = ocx * ocx + ocy * ocy - proj * proj;
    if (perpSq >= hitRSq) continue;
    const thc = Math.sqrt(hitRSq - perpSq);
    const t = proj - thc;
    if (t > 0 && t < bestT) {
      bestT = t;
      hitBall = b;
    }
  }

  if (!Number.isFinite(bestT)) return null;

  const ghost: Vec2 = { x: cue.x + dx * bestT, y: cue.y + dy * bestT };
  const lineScale = proMode ? 0.36 : 1;

  if (hitBall) {
    const nx = (hitBall.x - ghost.x) / hitR;
    const ny = (hitBall.y - ghost.y) / hitR;
    const objLen = 195 * lineScale;
    const objectEnd: Vec2 = { x: hitBall.x + nx * objLen, y: hitBall.y + ny * objLen };

    // Cue ball deflection: tangent vector blended with follow/draw along impact normal.
    const dot = dx * nx + dy * ny;
    let defX = dx - dot * nx;
    let defY = dy - dot * ny;
    // Blend spin kick slightly for visual intuition.
    defX += nx * spinY * 0.42;
    defY += ny * spinY * 0.42;
    const defMag = Math.hypot(defX, defY);
    const deflectEnd: Vec2 | null =
      defMag > 0.04
        ? {
            x: ghost.x + (defX / defMag) * (92 * lineScale),
            y: ghost.y + (defY / defMag) * (92 * lineScale),
          }
        : null;

    return {
      angle,
      cueStart: { x: cue.x, y: cue.y },
      ghost,
      hitKind: "ball",
      targetBallId: hitBall.id,
      objectEnd,
      deflectEnd,
      bankEnd: null,
    };
  }

  // Cushion bank reflection preview.
  const dot = dx * railNormal.x + dy * railNormal.y;
  const rx = dx - 2 * dot * railNormal.x;
  const ry = dy - 2 * dot * railNormal.y;
  const bankLen = 140 * lineScale;
  return {
    angle,
    cueStart: { x: cue.x, y: cue.y },
    ghost,
    hitKind: "rail",
    targetBallId: null,
    objectEnd: null,
    deflectEnd: null,
    bankEnd: { x: ghost.x + rx * bankLen, y: ghost.y + ry * bankLen },
  };
}
