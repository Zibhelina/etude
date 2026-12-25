// 2D Air Hockey physics engine for simultaneous multi-touch iPad play and vs-Bot matches.
// Canonical rink coordinates: 1000 × 560 (landscape), auto-rotated 90° on portrait screens.

export const RINK_W = 1000;
export const RINK_H = 560;
export const GOAL_HALF_H = 104;
export const PUCK_R = 23;
export const MALLET_R = 38;
export const MAX_PUCK_SPEED = 1480;

export type HockeyMode = "2p" | "bot";
export type HockeyDifficulty = "casual" | "club" | "pro";

export interface HockeyMallet {
  x: number;
  y: number;
  vx: number;
  vy: number;
  targetX: number;
  targetY: number;
}

export interface HockeyPuck {
  x: number;
  y: number;
  vx: number;
  vy: number;
  trail: { x: number; y: number }[];
}

export type PowerUpKind = "giant" | "turbo" | "multipuck";

export interface PowerUpOrb {
  x: number;
  y: number;
  kind: PowerUpKind;
  ttl: number;
}

export interface HockeyState {
  mode: HockeyMode;
  difficulty: HockeyDifficulty;
  arcadeMode: boolean;
  targetScore: number;
  scores: { 1: number; 2: number };
  winner: 1 | 2 | null;
  goalPause: number; // seconds remaining before next faceoff
  lastScorer: 1 | 2 | null;
  lastTouchedBy: 1 | 2;
  puck: HockeyPuck;
  extraPucks: HockeyPuck[];
  mallets: { 1: HockeyMallet; 2: HockeyMallet };
  giantTimer: { 1: number; 2: number };
  powerUp: PowerUpOrb | null;
  nextPowerUpIn: number;
}

export interface HockeyEvent {
  kind: "hit" | "wall" | "goal" | "powerup";
  x: number;
  y: number;
  intensity: number;
  scorer?: 1 | 2;
  powerKind?: PowerUpKind;
}

export function createHockeyState(opts: {
  mode: HockeyMode;
  difficulty: HockeyDifficulty;
  targetScore: number;
  arcadeMode?: boolean;
}): HockeyState {
  return {
    mode: opts.mode,
    difficulty: opts.difficulty,
    arcadeMode: opts.arcadeMode ?? true,
    targetScore: opts.targetScore,
    scores: { 1: 0, 2: 0 },
    winner: null,
    goalPause: 0,
    lastScorer: null,
    lastTouchedBy: 1,
    puck: { x: RINK_W * 0.5, y: RINK_H * 0.5, vx: 0, vy: 0, trail: [] },
    extraPucks: [],
    mallets: {
      1: { x: RINK_W * 0.16, y: RINK_H * 0.5, vx: 0, vy: 0, targetX: RINK_W * 0.16, targetY: RINK_H * 0.5 },
      2: { x: RINK_W * 0.84, y: RINK_H * 0.5, vx: 0, vy: 0, targetX: RINK_W * 0.84, targetY: RINK_H * 0.5 },
    },
    giantTimer: { 1: 0, 2: 0 },
    powerUp: null,
    nextPowerUpIn: 6.5,
  };
}

export function malletRadiusFor(state: HockeyState, player: 1 | 2): number {
  return state.giantTimer[player] > 0 ? MALLET_R * 1.42 : MALLET_R;
}

export function clampMalletTarget(player: 1 | 2, rawX: number, rawY: number): { x: number; y: number } {
  const minX = player === 1 ? MALLET_R + 6 : RINK_W * 0.5 + MALLET_R + 4;
  const maxX = player === 1 ? RINK_W * 0.5 - MALLET_R - 4 : RINK_W - MALLET_R - 6;
  const minY = MALLET_R + 6;
  const maxY = RINK_H - MALLET_R - 6;
  return {
    x: Math.max(minX, Math.min(maxX, rawX)),
    y: Math.max(minY, Math.min(maxY, rawY)),
  };
}

function resetFaceoff(state: HockeyState, serveTo: 1 | 2): void {
  state.puck.x = serveTo === 1 ? RINK_W * 0.34 : RINK_W * 0.66;
  state.puck.y = RINK_H * 0.5;
  state.puck.vx = 0;
  state.puck.vy = 0;
  state.puck.trail = [];
  state.extraPucks = [];
  state.mallets[1].x = RINK_W * 0.14;
  state.mallets[1].y = RINK_H * 0.5;
  state.mallets[1].targetX = RINK_W * 0.14;
  state.mallets[1].targetY = RINK_H * 0.5;
  state.mallets[2].x = RINK_W * 0.86;
  state.mallets[2].y = RINK_H * 0.5;
  state.mallets[2].targetX = RINK_W * 0.86;
  state.mallets[2].targetY = RINK_H * 0.5;
}

const BOT_MAX_SPEED: Record<HockeyDifficulty, number> = {
  casual: 460,
  club: 720,
  pro: 1020,
};

function updateBotMallet(state: HockeyState, dt: number): void {
  const bot = state.mallets[2];
  const puck = state.puck;
  const maxSpd = BOT_MAX_SPEED[state.difficulty];

  let goalX = RINK_W * 0.84;
  let goalY = RINK_H * 0.5;

  if (puck.x > RINK_W * 0.46) {
    // Attack puck when on bot's side!
    if (puck.x < bot.x - 10) {
      goalX = puck.x + 12;
      goalY = puck.y;
    } else {
      // Puck behind bot: step aside slightly to avoid own-goal!
      goalX = Math.min(RINK_W - MALLET_R - 18, puck.x + 65);
      goalY = puck.y < RINK_H * 0.5 ? puck.y + 85 : puck.y - 85;
    }
  } else {
    // Defend goal mouth tracking predicted puck Y.
    goalX = RINK_W * 0.86;
    goalY = RINK_H * 0.5 + (puck.y - RINK_H * 0.5) * 0.65;
  }

  const clamped = clampMalletTarget(2, goalX, goalY);
  const dx = clamped.x - bot.x;
  const dy = clamped.y - bot.y;
  const dist = Math.hypot(dx, dy);
  const step = Math.min(dist, maxSpd * dt);
  if (dist > 0.5) {
    bot.targetX = bot.x + (dx / dist) * step;
    bot.targetY = bot.y + (dy / dist) * step;
  }
}

const CORNER_ARC_R = 46; // Rounded corner deflection radius so pucks glide out of corners

function clampPuckInsideRink(puck: HockeyPuck, events: HockeyEvent[], inGoalMouth: boolean): { hitWall: boolean; wallNx: number; wallNy: number } {
  let hitWall = false;
  let wallNx = 0;
  let wallNy = 0;

  if (puck.y - PUCK_R < 0) {
    puck.y = PUCK_R;
    wallNy = 1;
    hitWall = true;
    if (puck.vy < 0) {
      events.push({ kind: "wall", x: puck.x, y: 0, intensity: Math.min(1, Math.abs(puck.vy) / 900) });
      puck.vy = -puck.vy * 0.92;
    }
  } else if (puck.y + PUCK_R > RINK_H) {
    puck.y = RINK_H - PUCK_R;
    wallNy = -1;
    hitWall = true;
    if (puck.vy > 0) {
      events.push({ kind: "wall", x: puck.x, y: RINK_H, intensity: Math.min(1, Math.abs(puck.vy) / 900) });
      puck.vy = -puck.vy * 0.92;
    }
  }

  if (!inGoalMouth) {
    if (puck.x - PUCK_R < 0) {
      puck.x = PUCK_R;
      wallNx = 1;
      hitWall = true;
      if (puck.vx < 0) {
        events.push({ kind: "wall", x: 0, y: puck.y, intensity: Math.min(1, Math.abs(puck.vx) / 900) });
        puck.vx = -puck.vx * 0.92;
      }
    } else if (puck.x + PUCK_R > RINK_W) {
      puck.x = RINK_W - PUCK_R;
      wallNx = -1;
      hitWall = true;
      if (puck.vx > 0) {
        events.push({ kind: "wall", x: RINK_W, y: puck.y, intensity: Math.min(1, Math.abs(puck.vx) / 900) });
        puck.vx = -puck.vx * 0.92;
      }
    }
  }

  // Smooth rounded corners at all 4 rink corners so pucks can never wedge into a 90° dead spot!
  const cornerCenters: readonly [number, number][] = [
    [CORNER_ARC_R, CORNER_ARC_R],
    [RINK_W - CORNER_ARC_R, CORNER_ARC_R],
    [CORNER_ARC_R, RINK_H - CORNER_ARC_R],
    [RINK_W - CORNER_ARC_R, RINK_H - CORNER_ARC_R],
  ];
  const maxInnerR = CORNER_ARC_R - PUCK_R;
  for (const [cx, cy] of cornerCenters) {
    const inCornerQuad =
      (cx < RINK_W * 0.5 ? puck.x < cx : puck.x > cx) &&
      (cy < RINK_H * 0.5 ? puck.y < cy : puck.y > cy);
    if (!inCornerQuad) continue;
    const dx = puck.x - cx;
    const dy = puck.y - cy;
    const dist = Math.hypot(dx, dy);
    if (dist > maxInnerR && dist > 1e-6) {
      // Push puck back onto the curved corner wall with inward normal (-dx/dist, -dy/dist)
      const inNx = -dx / dist;
      const inNy = -dy / dist;
      puck.x = cx - inNx * maxInnerR;
      puck.y = cy - inNy * maxInnerR;
      const vn = puck.vx * inNx + puck.vy * inNy;
      if (vn < 0) {
        puck.vx -= 1.9 * vn * inNx;
        puck.vy -= 1.9 * vn * inNy;
      }
      wallNx = inNx;
      wallNy = inNy;
      hitWall = true;
    }
  }

  return { hitWall, wallNx, wallNy };
}

export function stepHockey(state: HockeyState, dtSeconds: number): HockeyEvent[] {
  const dt = Math.min(0.035, Math.max(0.001, dtSeconds));
  const events: HockeyEvent[] = [];

  if (state.winner !== null) return events;

  if (state.goalPause > 0) {
    state.goalPause = Math.max(0, state.goalPause - dt);
    if (state.goalPause === 0 && state.lastScorer !== null) {
      resetFaceoff(state, state.lastScorer === 1 ? 2 : 1);
    }
    return events;
  }

  if (state.mode === "bot") {
    updateBotMallet(state, dt);
  }

  // Arcade power-up spawning and timers.
  state.giantTimer[1] = Math.max(0, state.giantTimer[1] - dt);
  state.giantTimer[2] = Math.max(0, state.giantTimer[2] - dt);
  if (state.arcadeMode) {
    if (state.powerUp) {
      state.powerUp.ttl -= dt;
      if (state.powerUp.ttl <= 0) {
        state.powerUp = null;
        state.nextPowerUpIn = 6.5;
      }
    } else {
      state.nextPowerUpIn -= dt;
      if (state.nextPowerUpIn <= 0) {
        const kinds: PowerUpKind[] = ["giant", "turbo", "multipuck"];
        const kind = kinds[Math.floor(Math.random() * kinds.length)];
        state.powerUp = {
          x: RINK_W * (0.36 + Math.random() * 0.28),
          y: RINK_H * (0.22 + Math.random() * 0.56),
          kind,
          ttl: 11,
        };
      }
    }
  } else {
    state.powerUp = null;
    state.extraPucks = [];
  }

  // Smoothly track mallet targets and compute instantaneous mallet velocity.
  const substeps = 6;
  const subDt = dt / substeps;
  const allPucks: HockeyPuck[] = [state.puck, ...state.extraPucks];

  for (let s = 0; s < substeps; s++) {
    for (const pid of [1, 2] as const) {
      const m = state.mallets[pid];
      const clamped = clampMalletTarget(pid, m.targetX, m.targetY);
      const follow = pid === 2 && state.mode === "bot" ? 1 : 0.42;
      const nx = m.x + (clamped.x - m.x) * follow;
      const ny = m.y + (clamped.y - m.y) * follow;
      m.vx = (nx - m.x) / subDt;
      m.vy = (ny - m.y) / subDt;
      m.x = nx;
      m.y = ny;
    }

    for (let pi = 0; pi < allPucks.length; pi++) {
      const puck = allPucks[pi];
      puck.x += puck.vx * subDt;
      puck.y += puck.vy * subDt;

      const damp = Math.exp(-0.28 * subDt);
      puck.vx *= damp;
      puck.vy *= damp;

      const inGoalMouth = Math.abs(puck.y - RINK_H * 0.5) < GOAL_HALF_H - PUCK_R * 0.45;

      // Check goals first when puck crosses deeply into the goal mouth.
      if (inGoalMouth && puck.x < -PUCK_R * 0.55) {
        state.scores[2] += 1;
        state.lastScorer = 2;
        state.goalPause = 1.05;
        if (state.scores[2] >= state.targetScore) state.winner = 2;
        events.push({ kind: "goal", x: 0, y: RINK_H * 0.5, intensity: 1, scorer: 2 });
        return events;
      }
      if (inGoalMouth && puck.x > RINK_W + PUCK_R * 0.55) {
        state.scores[1] += 1;
        state.lastScorer = 1;
        state.goalPause = 1.05;
        if (state.scores[1] >= state.targetScore) state.winner = 1;
        events.push({ kind: "goal", x: RINK_W, y: RINK_H * 0.5, intensity: 1, scorer: 1 });
        return events;
      }

      // 1. Clamp against walls & rounded corners.
      clampPuckInsideRink(puck, events, inGoalMouth);

      // Power-up orb pickup!
      if (state.powerUp) {
        const pd = Math.hypot(puck.x - state.powerUp.x, puck.y - state.powerUp.y);
        if (pd < PUCK_R + 24) {
          const picked = state.powerUp;
          state.powerUp = null;
          state.nextPowerUpIn = 8.5;
          if (picked.kind === "giant") {
            state.giantTimer[state.lastTouchedBy] = 8.0;
          } else if (picked.kind === "turbo") {
            const spd = Math.max(400, Math.hypot(puck.vx, puck.vy));
            const ang = Math.atan2(puck.vy, puck.vx);
            const boost = Math.min(MAX_PUCK_SPEED, spd * 1.45);
            puck.vx = Math.cos(ang) * boost;
            puck.vy = Math.sin(ang) * boost;
          } else if (picked.kind === "multipuck" && state.extraPucks.length < 1) {
            const extra: HockeyPuck = {
              x: picked.x,
              y: picked.y,
              vx: -puck.vx * 0.85,
              vy: -puck.vy * 0.85 + 220,
              trail: [],
            };
            state.extraPucks.push(extra);
            allPucks.push(extra);
          }
          events.push({ kind: "powerup", x: picked.x, y: picked.y, intensity: 0.9, powerKind: picked.kind });
        }
      }

      // 2. Mallet-puck collisions with anti-pinch wall re-clamp so puck can NEVER be pushed out of bounds or stuck!
      for (const pid of [1, 2] as const) {
        const m = state.mallets[pid];
        const mRad = malletRadiusFor(state, pid);
        const minDist = mRad + PUCK_R;
        const dx = puck.x - m.x;
        const dy = puck.y - m.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < minDist * minDist && distSq > 1e-6) {
          const dist = Math.sqrt(distSq);
          const nx = dx / dist;
          const ny = dy / dist;
          puck.x = m.x + nx * (minDist + 0.5);
          puck.y = m.y + ny * (minDist + 0.5);

          const rvx = puck.vx - m.vx;
          const rvy = puck.vy - m.vy;
          const relNormal = rvx * nx + rvy * ny;
          if (relNormal < 0) {
            state.lastTouchedBy = pid;
            const bounce = 1.82;
            puck.vx -= bounce * relNormal * nx;
            puck.vy -= bounce * relNormal * ny;
            puck.vx += m.vx * 0.34;
            puck.vy += m.vy * 0.34;
            const spd = Math.hypot(puck.vx, puck.vy);
            if (spd > MAX_PUCK_SPEED) {
              puck.vx = (puck.vx / spd) * MAX_PUCK_SPEED;
              puck.vy = (puck.vy / spd) * MAX_PUCK_SPEED;
            }
            events.push({ kind: "hit", x: puck.x - nx * PUCK_R, y: puck.y - ny * PUCK_R, intensity: Math.min(1, Math.abs(relNormal) / 950) });
          }

          // Re-clamp puck strictly inside rink after mallet push; if pinched against a wall/corner,
          // squeeze the puck cleanly out along the open wall direction (past the mallet) so it NEVER traps!
          const afterWall = clampPuckInsideRink(puck, events, inGoalMouth);
          if (afterWall.hitWall) {
            const pdx = puck.x - m.x;
            const pdy = puck.y - m.y;
            const pDist = Math.hypot(pdx, pdy);
            if (pDist < minDist) {
              const nearLeft = puck.x < RINK_W * 0.5;
              const nearTop = puck.y < RINK_H * 0.5;
              const escX = nearLeft ? 1 : -1;
              const escY = nearTop ? 1 : -1;
              // Eject along whichever open wall axis (horizontal vs vertical) is further from the mallet center.
              const horizClear = Math.abs(m.y - puck.y);
              const vertClear = Math.abs(m.x - puck.x);
              if (horizClear >= vertClear) {
                puck.x = m.x + escX * (minDist + 3);
                puck.vx = escX * 560;
                puck.vy = escY * 140;
              } else {
                puck.y = m.y + escY * (minDist + 3);
                puck.vx = escX * 140;
                puck.vy = escY * 560;
              }
              clampPuckInsideRink(puck, events, inGoalMouth);
            }
          }
        }
      }
    }
  }

  // Record smooth comet trail points once per frame.
  for (const puck of allPucks) {
    puck.trail.push({ x: puck.x, y: puck.y });
    if (puck.trail.length > 10) puck.trail.shift();
  }

  return events;
}
