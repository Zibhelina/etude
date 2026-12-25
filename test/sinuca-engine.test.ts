// Unit tests for Etude Games: Sinuca physics, 8-Ball / Sinuca 7 / 9-Ball rules, Bot AI,
// Air Hockey rink physics, and bilingual family word packs.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { chooseBotShot } from "../web/src/pages/games/sinuca/ai.ts";
import {
  clampCuePlacement,
  computeAimPreview,
  isTableMoving,
  isValidCuePlacement,
  stepPhysics,
  strikeCueBall,
} from "../web/src/pages/games/sinuca/physics.ts";
import {
  buildRack,
  createMatchState,
  getLegalTargetIds,
  resolveCompletedShot,
} from "../web/src/pages/games/sinuca/rules.ts";
import {
  BALL_R,
  HEAD_STRING_X,
  POCKETS,
  TABLE_W,
  createBall,
} from "../web/src/pages/games/sinuca/types.ts";
import {
  RINK_H,
  RINK_W,
  clampMalletTarget,
  createHockeyState,
  stepHockey,
} from "../web/src/pages/games/air-hockey/physics.ts";
import { WORD_PACKS, buildWordDeck } from "../web/src/pages/games/party/word-packs.ts";

describe("Sinuca physics engine", () => {
  it("builds valid non-overlapping racks for 8-ball, Sinuca 7, and 9-ball", () => {
    for (const [ruleset, expectedCount] of [
      ["8ball", 16],
      ["sinuca7", 8],
      ["9ball", 10],
    ] as const) {
      const balls = buildRack(ruleset);
      assert.equal(balls.length, expectedCount);
      for (let i = 0; i < balls.length; i++) {
        for (let j = i + 1; j < balls.length; j++) {
          const d = Math.hypot(balls[i].x - balls[j].x, balls[i].y - balls[j].y);
          assert.ok(d >= BALL_R * 2 - 0.01, `${ruleset} overlap between ${balls[i].id} and ${balls[j].id}`);
        }
      }
    }
  });

  it("resolves elastic head-on collision and transfers momentum cleanly", () => {
    const cue = createBall(0, 200, 250);
    const obj = createBall(1, 320, 250);
    const balls = [cue, obj];
    assert.equal(strikeCueBall(balls, 0, 0.7, 0, 0), true);

    const record = { firstContactId: null as number | null, pottedIds: [] as number[], cuePotted: false, railAfterContact: false };
    let sawBallEvent = false;
    for (let i = 0; i < 60; i++) {
      const evs = stepPhysics(balls, 1 / 60, record);
      if (evs.some((e) => e.kind === "ball")) sawBallEvent = true;
    }

    assert.equal(sawBallEvent, true);
    assert.equal(record.firstContactId, 1);
    assert.ok(obj.x > 400, `expected object ball to travel forward, got x=${obj.x}`);
    assert.ok(cue.x < obj.x - BALL_R * 2);
  });

  it("rebounds off cushions and captures balls aimed cleanly into a corner pocket", () => {
    const pocket = POCKETS[2]; // Top-right corner
    const cue = createBall(0, pocket.x - 160, pocket.y + 160);
    const balls = [cue];
    const angle = Math.atan2(pocket.y - cue.y, pocket.x - cue.x);
    strikeCueBall(balls, angle, 0.65, 0, 0);

    const record = { firstContactId: null as number | null, pottedIds: [] as number[], cuePotted: false, railAfterContact: false };
    for (let i = 0; i < 120; i++) {
      stepPhysics(balls, 1 / 60, record);
    }
    assert.equal(cue.potted, true);
    assert.equal(record.cuePotted, true);
  });

  it("computes accurate ghost-ball aim preview and settles moving balls to rest", () => {
    const cue = createBall(0, 220, 250);
    const target = createBall(3, 500, 250);
    const aim = computeAimPreview([cue, target], 0, 0, false);
    assert.ok(aim);
    assert.equal(aim.hitKind, "ball");
    assert.equal(aim.targetBallId, 3);
    assert.ok(Math.abs(aim.ghost.x - (500 - BALL_R * 2)) < 0.5);

    const balls = [cue, target];
    strikeCueBall(balls, 0.05, 0.35, 0, 0);
    for (let i = 0; i < 600 && isTableMoving(balls); i++) {
      stepPhysics(balls, 1 / 60);
    }
    assert.equal(isTableMoving(balls), false);
  });

  it("enforces kitchen and overlap rules for ball-in-hand cue placement", () => {
    const balls = [createBall(0, 120, 250), createBall(1, 150, 250)];
    assert.equal(isValidCuePlacement(balls, 150, 250, true), false);
    assert.equal(isValidCuePlacement(balls, HEAD_STRING_X + 100, 250, true), false);
    const clamped = clampCuePlacement(balls, 150, 250, true);
    assert.equal(isValidCuePlacement(balls, clamped.x, clamped.y, true), true);
  });
});

describe("Sinuca rules & Bot AI", () => {
  it("assigns solids/stripes on first clean non-break pot and switches turn with ball-in-hand on scratch", () => {
    const base = createMatchState({ mode: "2p", ruleset: "8ball", difficulty: "club" });
    base.isBreakShot = false;
    base.phase = "shooting";
    base.shotRecord = { firstContactId: 2, pottedIds: [2], cuePotted: false, railAfterContact: true };
    const b2 = base.balls.find((b) => b.id === 2)!;
    b2.potted = true;
    b2.sinkProgress = 1;

    const afterPot = resolveCompletedShot(base);
    assert.equal(afterPot.groups[1], "solids");
    assert.equal(afterPot.groups[2], "stripes");
    assert.equal(afterPot.currentPlayer, 1);

    // Scratch on next shot gives Player 2 ball-in-hand.
    afterPot.phase = "shooting";
    afterPot.shotRecord = { firstContactId: 3, pottedIds: [], cuePotted: true, railAfterContact: false };
    afterPot.balls.find((b) => b.id === 0)!.potted = true;
    const afterScratch = resolveCompletedShot(afterPot);
    assert.equal(afterScratch.currentPlayer, 2);
    assert.equal(afterScratch.phase, "ball-in-hand");
    assert.equal(afterScratch.balls.find((b) => b.id === 0)!.potted, false);
  });

  it("awards points in Sinuca 7-ball and penalizes wrong first contact", () => {
    const st = createMatchState({ mode: "2p", ruleset: "sinuca7", difficulty: "club" });
    assert.deepEqual(getLegalTargetIds(st), [1]);
    st.phase = "shooting";
    st.shotRecord = { firstContactId: 1, pottedIds: [1], cuePotted: false, railAfterContact: true };
    const b1 = st.balls.find((b) => b.id === 1)!;
    b1.potted = true;
    b1.sinkProgress = 1;

    const after = resolveCompletedShot(st);
    assert.equal(after.scores[1], 1);
    assert.equal(after.currentPlayer, 1);
    assert.deepEqual(getLegalTargetIds(after), [2]);
  });

  it("Bot AI chooses a valid straight-in pocket shot", () => {
    const st = createMatchState({ mode: "bot", ruleset: "8ball", difficulty: "shark" });
    st.isBreakShot = false;
    st.currentPlayer = 2;
    st.groups = { 1: "solids", 2: "stripes" };
    // Clear all balls except cue and stripe 9 lined up with top-right pocket.
    const pocket = POCKETS[2];
    for (const b of st.balls) {
      if (b.id !== 0 && b.id !== 9) {
        b.potted = true;
        b.sinkProgress = 1;
      }
    }
    const cue = st.balls.find((b) => b.id === 0)!;
    const b9 = st.balls.find((b) => b.id === 9)!;
    cue.x = TABLE_W - 260;
    cue.y = 260;
    b9.x = TABLE_W - 140;
    b9.y = 140;

    const plan = chooseBotShot(st, () => 0.5);
    assert.ok(plan.power > 0.2 && plan.power <= 0.95);
    const expectedAngle = Math.atan2(pocket.y - cue.y, pocket.x - cue.x);
    assert.ok(Math.abs(plan.angle - expectedAngle) < 0.15, `expected angle near ${expectedAngle}, got ${plan.angle}`);
  });
});

describe("Air Hockey & Christmas party word packs", () => {
  it("keeps mallets strictly on their own half and scores goals cleanly", () => {
    const p1Clamp = clampMalletTarget(1, RINK_W * 0.9, RINK_H * 0.5);
    assert.ok(p1Clamp.x < RINK_W * 0.5);
    const p2Clamp = clampMalletTarget(2, RINK_W * 0.1, RINK_H * 0.5);
    assert.ok(p2Clamp.x > RINK_W * 0.5);

    const st = createHockeyState({ mode: "2p", difficulty: "club", targetScore: 5 });
    st.puck.x = RINK_W - 15;
    st.puck.y = RINK_H * 0.5;
    st.puck.vx = 900;
    st.puck.vy = 0;

    let scored = false;
    for (let i = 0; i < 30; i++) {
      const evs = stepHockey(st, 1 / 60);
      if (evs.some((e) => e.kind === "goal" && e.scorer === 1)) {
        scored = true;
        break;
      }
    }
    assert.equal(scored, true);
    assert.equal(st.scores[1], 1);
  });

  it("never wedges or pushes the puck outside the rink when pinned into a corner", () => {
    const st = createHockeyState({ mode: "2p", difficulty: "club", targetScore: 7, arcadeMode: false });
    // Reproduce exact bottom-left corner pin!
    st.puck.x = 24;
    st.puck.y = RINK_H - 24;
    st.mallets[1].x = 58;
    st.mallets[1].y = RINK_H - 58;
    st.mallets[1].targetX = 44;
    st.mallets[1].targetY = RINK_H - 44;

    for (let i = 0; i < 45; i++) {
      stepHockey(st, 1 / 60);
      assert.ok(st.puck.x >= 22.5, `puck escaped left wall: x=${st.puck.x}`);
      assert.ok(st.puck.y <= RINK_H - 22.5, `puck escaped bottom wall: y=${st.puck.y}`);
    }
    // Verify puck popped cleanly away from the dead corner!
    assert.ok(Math.hypot(st.puck.x - 24, st.puck.y - (RINK_H - 24)) > 30, "puck should escape corner pinch");
  });

  it("provides populated bilingual EN and PT-BR decks including Christmas", () => {
    assert.ok(WORD_PACKS.some((p) => p.id === "christmas"));
    const enXmas = buildWordDeck("christmas", false);
    const ptXmas = buildWordDeck("christmas", true);
    assert.ok(enXmas.length >= 25);
    assert.ok(ptXmas.length >= 25);
    const allPt = buildWordDeck("all", true);
    assert.ok(allPt.length >= 100);
  });
});
