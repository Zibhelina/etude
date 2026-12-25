// Rack builders and authentic rule adjudication for:
// - 8-Ball (Solids 1-7 vs Stripes 9-15 + Black 8)
// - Sinuca Brasileira (7 numbered balls 1-7 potted in ascending order for points)
// - 9-Ball (hit lowest ball first, pot 9 legally to win)
// - Free Table (practice sandbox with zero fouls)

import { clampCuePlacement } from "./physics.ts";
import {
  BALL_R,
  FOOT_SPOT_X,
  FOOT_SPOT_Y,
  HEAD_STRING_X,
  TABLE_H,
  createBall,
  type Ball,
  type BallGroup,
  type BotDifficulty,
  type MatchState,
  type PlayMode,
  type PlayerId,
  type Ruleset,
  type ShotRecord,
} from "./types.ts";

export function emptyShotRecord(): ShotRecord {
  return {
    firstContactId: null,
    pottedIds: [],
    cuePotted: false,
    railAfterContact: false,
  };
}

export function ballGroupOf(id: number): BallGroup | null {
  if (id >= 1 && id <= 7) return "solids";
  if (id >= 9 && id <= 15) return "stripes";
  return null;
}

export function otherPlayer(p: PlayerId): PlayerId {
  return p === 1 ? 2 : 1;
}

/** Builds a crisp, non-overlapping tournament rack for the chosen ruleset. */
export function buildRack(ruleset: Ruleset): Ball[] {
  const cue = createBall(0, HEAD_STRING_X * 0.72, FOOT_SPOT_Y);
  const gap = BALL_R * 2 + 0.8;
  const rowDx = gap * Math.sqrt(3) * 0.5;

  if (ruleset === "8ball") {
    // 15-ball triangle: 8 in center (row 2 col 1), 1 solid & 1 stripe in rear corners.
    const order = [1, 9, 2, 10, 8, 3, 4, 11, 12, 5, 13, 6, 14, 7, 15];
    const balls: Ball[] = [cue];
    let idx = 0;
    for (let row = 0; row < 5; row++) {
      const x = FOOT_SPOT_X + row * rowDx;
      const startY = FOOT_SPOT_Y - (row * gap) / 2;
      for (let col = 0; col <= row; col++) {
        balls.push(createBall(order[idx++], x, startY + col * gap));
      }
    }
    return balls;
  }

  if (ruleset === "9ball") {
    // 9-ball diamond: 1 at apex, 9 in center.
    const layout: { id: number; row: number; offset: number }[] = [
      { id: 1, row: 0, offset: 0 },
      { id: 2, row: 1, offset: -0.5 },
      { id: 3, row: 1, offset: 0.5 },
      { id: 4, row: 2, offset: -1 },
      { id: 9, row: 2, offset: 0 },
      { id: 5, row: 2, offset: 1 },
      { id: 6, row: 3, offset: -0.5 },
      { id: 7, row: 3, offset: 0.5 },
      { id: 8, row: 4, offset: 0 },
    ];
    return [
      cue,
      ...layout.map((slot) =>
        createBall(slot.id, FOOT_SPOT_X + slot.row * rowDx, FOOT_SPOT_Y + slot.offset * gap),
      ),
    ];
  }

  // Sinuca Brasileira (7 numbered colored balls 1..7 in classic symmetric hexagon rack):
  // Ball 1 at the front apex, ball 7 in the center, balls 2-6 evenly around the 60° ring.
  const centerX = FOOT_SPOT_X + gap;
  const centerY = FOOT_SPOT_Y;
  const ringOrder = [1, 2, 3, 6, 5, 4]; // 1 faces cue ball at angle PI
  const ringBalls = ringOrder.map((id, i) => {
    const ang = Math.PI + (i * Math.PI) / 3;
    return createBall(id, centerX + Math.cos(ang) * gap, centerY + Math.sin(ang) * gap);
  });
  return [cue, ...ringBalls, createBall(7, centerX, centerY)];
}

export function createMatchState(opts: {
  mode: PlayMode;
  ruleset: Ruleset;
  difficulty: BotDifficulty;
}): MatchState {
  return {
    mode: opts.mode,
    ruleset: opts.ruleset,
    difficulty: opts.difficulty,
    phase: "aiming",
    currentPlayer: 1,
    groups: { 1: null, 2: null },
    scores: { 1: 0, 2: 0 },
    isBreakShot: true,
    kitchenOnly: true,
    turnCount: 1,
    currentRun: 0,
    maxRun: 0,
    totalPotted: 0,
    winner: null,
    winReasonKey: null,
    bannerKey: "games.sinuca.banner.break",
    bannerTone: "neutral",
    shotRecord: emptyShotRecord(),
    balls: buildRack(opts.ruleset),
  };
}

/** Returns the IDs of object balls that are legal first-contact targets for the current player. */
export function getLegalTargetIds(state: MatchState): number[] {
  const active = state.balls.filter((b) => b.id !== 0 && !b.potted);
  if (active.length === 0) return [];

  if (state.mode === "free") {
    return active.map((b) => b.id);
  }

  if (state.ruleset === "sinuca7" || state.ruleset === "9ball") {
    const lowest = Math.min(...active.map((b) => b.id));
    return [lowest];
  }

  // 8-ball
  const myGroup = state.groups[state.currentPlayer];
  if (!myGroup) {
    // Open table: any non-8 ball is legal (8 only if somehow no other balls remain).
    const nonEight = active.filter((b) => b.id !== 8);
    return nonEight.length > 0 ? nonEight.map((b) => b.id) : [8];
  }
  const mine = active.filter((b) => ballGroupOf(b.id) === myGroup);
  if (mine.length > 0) return mine.map((b) => b.id);
  return active.some((b) => b.id === 8) ? [8] : [];
}

/** Returns remaining object balls belonging to a player for HUD display. */
export function getPlayerRemainingBalls(state: MatchState, player: PlayerId): number[] {
  const active = state.balls.filter((b) => b.id !== 0 && !b.potted).map((b) => b.id).sort((a, b) => a - b);
  if (state.ruleset !== "8ball") return active;
  const g = state.groups[player];
  if (!g) return [];
  const mine = active.filter((id) => ballGroupOf(id) === g);
  if (mine.length === 0 && active.includes(8)) return [8];
  return mine;
}

/** Respots a ball cleanly near the foot spot if rules require returning it to the table. */
function respotBall(balls: Ball[], id: number): void {
  const b = balls.find((x) => x.id === id);
  if (!b) return;
  const spot = clampCuePlacement(balls, FOOT_SPOT_X, FOOT_SPOT_Y, false);
  b.potted = false;
  b.sinkProgress = 0;
  b.x = spot.x;
  b.y = spot.y;
  b.vx = 0;
  b.vy = 0;
  b.spinX = 0;
  b.spinY = 0;
}

/** Restores a scratched cue ball to a valid default placement ready for ball-in-hand dragging. */
function restoreCueBall(balls: Ball[], kitchenOnly: boolean): void {
  const cue = balls.find((b) => b.id === 0);
  if (!cue) return;
  const pos = clampCuePlacement(balls, HEAD_STRING_X * 0.72, TABLE_H * 0.5, kitchenOnly);
  cue.potted = false;
  cue.sinkProgress = 0;
  cue.x = pos.x;
  cue.y = pos.y;
  cue.vx = 0;
  cue.vy = 0;
  cue.spinX = 0;
  cue.spinY = 0;
}

/** Evaluates a completed shot once all balls have come to rest, returning the next MatchState. */
export function resolveCompletedShot(prev: MatchState): MatchState {
  const balls = prev.balls.map((b) => ({ ...b, quat: { ...b.quat } }));
  const rec = prev.shotRecord;
  const player = prev.currentPlayer;
  const opp = otherPlayer(player);
  const pottedCount = rec.pottedIds.length;
  const totalPotted = prev.totalPotted + pottedCount;

  // --- Free Table Mode ---
  if (prev.mode === "free") {
    const anyLeft = balls.some((b) => b.id !== 0 && !b.potted);
    if (rec.cuePotted) restoreCueBall(balls, false);
    const nextRun = pottedCount > 0 && !rec.cuePotted ? prev.currentRun + pottedCount : 0;
    const maxRun = Math.max(prev.maxRun, nextRun);
    if (!anyLeft) {
      return {
        ...prev,
        balls: buildRack(prev.ruleset),
        isBreakShot: true,
        kitchenOnly: true,
        phase: "aiming",
        currentRun: 0,
        maxRun,
        totalPotted,
        bannerKey: "games.sinuca.banner.rackCleared",
        bannerTone: "good",
        shotRecord: emptyShotRecord(),
      };
    }
    return {
      ...prev,
      balls,
      isBreakShot: false,
      kitchenOnly: false,
      phase: rec.cuePotted ? "ball-in-hand" : "aiming",
      currentRun: nextRun,
      maxRun,
      totalPotted,
      bannerKey: rec.cuePotted
        ? "games.sinuca.banner.placeCue"
        : pottedCount > 0
          ? "games.sinuca.banner.nicePot"
          : null,
      bannerTone: rec.cuePotted ? "neutral" : pottedCount > 0 ? "good" : "neutral",
      shotRecord: emptyShotRecord(),
    };
  }

  // Compute legal targets BEFORE this shot's pots changed the table.
  const preActiveIds = balls
    .filter((b) => b.id !== 0 && (!b.potted || rec.pottedIds.includes(b.id)))
    .map((b) => b.id);

  // --- Sinuca Brasileira (7-Ball Points in Order) ---
  if (prev.ruleset === "sinuca7") {
    const lowestBefore = preActiveIds.length > 0 ? Math.min(...preActiveIds) : 1;
    const hitWrong = rec.firstContactId === null || rec.firstContactId !== lowestBefore;
    const foul = rec.cuePotted || hitWrong;
    const scores = { ...prev.scores };
    let bannerKey: string | null = null;
    let bannerTone: "neutral" | "good" | "foul" = "neutral";

    if (foul) {
      // Opponent gets penalty points (4 pts or fouled ball value) + ball-in-hand.
      const penalty = Math.max(4, lowestBefore);
      scores[opp] += penalty;
      // Respot any illegally potted object balls if not all cleared.
      for (const id of rec.pottedIds) {
        if (id !== lowestBefore) respotBall(balls, id);
      }
      if (rec.cuePotted) restoreCueBall(balls, false);
      bannerKey = rec.cuePotted ? "games.sinuca.banner.foulScratch" : "games.sinuca.banner.foulWrongBall";
      bannerTone = "foul";
    } else if (pottedCount > 0) {
      for (const id of rec.pottedIds) scores[player] += id;
      bannerKey = "games.sinuca.banner.nicePot";
      bannerTone = "good";
    }

    const remaining = balls.some((b) => b.id !== 0 && !b.potted);
    if (!remaining) {
      const winner: PlayerId = scores[1] >= scores[2] ? 1 : 2;
      return {
        ...prev,
        balls,
        scores,
        phase: "game-over",
        winner,
        winReasonKey: "games.sinuca.win.points",
        bannerKey: null,
        bannerTone: "good",
        isBreakShot: false,
        kitchenOnly: false,
        totalPotted,
        maxRun: Math.max(prev.maxRun, foul ? prev.currentRun : prev.currentRun + pottedCount),
        shotRecord: emptyShotRecord(),
      };
    }

    const keepTurn = !foul && pottedCount > 0;
    const nextPlayer = keepTurn ? player : opp;
    const nextRun = keepTurn ? prev.currentRun + pottedCount : 0;
    const nextPhase =
      foul
        ? nextPlayer === 2 && prev.mode === "bot"
          ? "bot-thinking"
          : "ball-in-hand"
        : nextPlayer === 2 && prev.mode === "bot"
          ? "bot-thinking"
          : "aiming";

    return {
      ...prev,
      balls,
      scores,
      currentPlayer: nextPlayer,
      phase: nextPhase,
      isBreakShot: false,
      kitchenOnly: false,
      turnCount: prev.turnCount + 1,
      currentRun: nextRun,
      maxRun: Math.max(prev.maxRun, nextRun),
      totalPotted,
      bannerKey: bannerKey ?? (keepTurn ? "games.sinuca.banner.continueTurn" : "games.sinuca.banner.turnSwitch"),
      bannerTone,
      shotRecord: emptyShotRecord(),
    };
  }

  // --- 9-Ball ---
  if (prev.ruleset === "9ball") {
    const lowestBefore = preActiveIds.length > 0 ? Math.min(...preActiveIds) : 1;
    const hitWrong = rec.firstContactId === null || rec.firstContactId !== lowestBefore;
    const foul = rec.cuePotted || hitWrong;
    const ninePotted = rec.pottedIds.includes(9);

    if (ninePotted && !foul) {
      return {
        ...prev,
        balls,
        phase: "game-over",
        winner: player,
        winReasonKey: "games.sinuca.win.nineBall",
        bannerKey: null,
        bannerTone: "good",
        isBreakShot: false,
        kitchenOnly: false,
        totalPotted,
        maxRun: Math.max(prev.maxRun, prev.currentRun + pottedCount),
        shotRecord: emptyShotRecord(),
      };
    }

    if (ninePotted && foul) {
      respotBall(balls, 9);
    }
    if (rec.cuePotted) restoreCueBall(balls, false);

    const keepTurn = !foul && pottedCount > 0;
    const nextPlayer = keepTurn ? player : opp;
    const nextRun = keepTurn ? prev.currentRun + pottedCount : 0;
    const nextPhase =
      nextPlayer === 2 && prev.mode === "bot"
        ? "bot-thinking"
        : foul
          ? "ball-in-hand"
          : "aiming";

    return {
      ...prev,
      balls,
      currentPlayer: nextPlayer,
      phase: nextPhase,
      isBreakShot: false,
      kitchenOnly: false,
      turnCount: prev.turnCount + 1,
      currentRun: nextRun,
      maxRun: Math.max(prev.maxRun, nextRun),
      totalPotted,
      bannerKey: foul
        ? rec.cuePotted
          ? "games.sinuca.banner.foulScratch"
          : "games.sinuca.banner.foulWrongBall"
        : keepTurn
          ? "games.sinuca.banner.nicePot"
          : "games.sinuca.banner.turnSwitch",
      bannerTone: foul ? "foul" : keepTurn ? "good" : "neutral",
      shotRecord: emptyShotRecord(),
    };
  }

  // --- Classic 8-Ball (Solids 1-7 vs Stripes 9-15 + Black 8) ---
  const myGroup = prev.groups[player];
  const myBallsBefore = myGroup ? preActiveIds.filter((id) => ballGroupOf(id) === myGroup) : [];
  const onEightBefore = myGroup !== null && myBallsBefore.length === 0;
  const eightPotted = rec.pottedIds.includes(8);

  const firstHitGroup = rec.firstContactId !== null ? ballGroupOf(rec.firstContactId) : null;
  let badFirstHit = rec.firstContactId === null;
  if (!badFirstHit && !prev.isBreakShot) {
    if (onEightBefore) {
      badFirstHit = rec.firstContactId !== 8;
    } else if (myGroup !== null) {
      badFirstHit = firstHitGroup !== myGroup;
    } else {
      // Open table: cannot hit 8 first unless no other balls exist.
      badFirstHit = rec.firstContactId === 8 && preActiveIds.some((id) => id !== 8);
    }
  }

  const foul = rec.cuePotted || badFirstHit;

  // 8-ball potted resolution.
  if (eightPotted) {
    if (prev.isBreakShot && !rec.cuePotted) {
      // 8-ball on clean break -> respot 8 and keep turn (friendly tournament rule).
      respotBall(balls, 8);
    } else if (onEightBefore && !foul) {
      return {
        ...prev,
        balls,
        phase: "game-over",
        winner: player,
        winReasonKey: "games.sinuca.win.eightBall",
        bannerKey: null,
        bannerTone: "good",
        isBreakShot: false,
        kitchenOnly: false,
        totalPotted,
        maxRun: Math.max(prev.maxRun, prev.currentRun + pottedCount),
        shotRecord: emptyShotRecord(),
      };
    } else {
      // Early 8-ball or foul while potting 8-ball -> opponent wins!
      return {
        ...prev,
        balls,
        phase: "game-over",
        winner: opp,
        winReasonKey: foul ? "games.sinuca.win.eightBallFoul" : "games.sinuca.win.earlyEight",
        bannerKey: null,
        bannerTone: "foul",
        isBreakShot: false,
        kitchenOnly: false,
        totalPotted,
        maxRun: Math.max(prev.maxRun, prev.currentRun),
        shotRecord: emptyShotRecord(),
      };
    }
  }

  // Group assignment on first clean non-break pot while table is open.
  const groups = { ...prev.groups };
  let claimedGroupBanner = false;
  if (!prev.isBreakShot && !foul && groups[1] === null) {
    const firstNonEight = rec.pottedIds.find((id) => id !== 8);
    if (firstNonEight !== undefined) {
      const assigned = ballGroupOf(firstNonEight);
      if (assigned) {
        groups[player] = assigned;
        groups[opp] = assigned === "solids" ? "stripes" : "solids";
        claimedGroupBanner = true;
      }
    }
  }

  if (rec.cuePotted) restoreCueBall(balls, false);

  // Determine whether the current player potted at least one of their own balls cleanly.
  const ownPotted =
    !foul &&
    rec.pottedIds.some((id) => {
      if (id === 8) return false;
      const g = groups[player];
      return g === null || ballGroupOf(id) === g;
    });

  const keepTurn = ownPotted;
  const nextPlayer = keepTurn ? player : opp;
  const nextRun = keepTurn ? prev.currentRun + pottedCount : 0;
  const nextPhase =
    nextPlayer === 2 && prev.mode === "bot"
      ? "bot-thinking"
      : foul
        ? "ball-in-hand"
        : "aiming";

  let bannerKey: string;
  let bannerTone: "neutral" | "good" | "foul";
  if (foul) {
    bannerKey = rec.cuePotted ? "games.sinuca.banner.foulScratch" : "games.sinuca.banner.foulWrongBall";
    bannerTone = "foul";
  } else if (claimedGroupBanner) {
    bannerKey = groups[player] === "solids" ? "games.sinuca.banner.claimedSolids" : "games.sinuca.banner.claimedStripes";
    bannerTone = "good";
  } else if (keepTurn) {
    bannerKey = "games.sinuca.banner.nicePot";
    bannerTone = "good";
  } else {
    bannerKey = "games.sinuca.banner.turnSwitch";
    bannerTone = "neutral";
  }

  return {
    ...prev,
    balls,
    groups,
    currentPlayer: nextPlayer,
    phase: nextPhase,
    isBreakShot: false,
    kitchenOnly: false,
    turnCount: prev.turnCount + 1,
    currentRun: nextRun,
    maxRun: Math.max(prev.maxRun, nextRun),
    totalPotted,
    bannerKey,
    bannerTone,
    shotRecord: emptyShotRecord(),
  };
}
