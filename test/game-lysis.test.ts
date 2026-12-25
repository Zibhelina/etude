import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import {
  SpatialHash, addHeat, antibioticOutcome, canEngulf, coolBody, createTissue, elongation, epitopeMatches, feverBand,
  feverEffects, hexIndexAt, mutateEpitope, pickAntibodyTarget, pickPhageTarget, stormDrain, tryConjugate,
} from "../web/src/pages/games/lysis/biology.ts";
import { createSuspensionState, isSimulationSuspended, setManualPause, setPopoverPause } from "../web/src/pages/games/lysis/pause.ts";
import { chooseEvolution, createRun, damage, fireAntibiotic, spawnPathogen, stepRun } from "../web/src/pages/games/lysis/sim.ts";
import {
  EPITOPES, MAX_ANTIBODIES, MAX_PATHOGENS, MAX_TEMP, SIM_DT, SUPERBUG_AGE,
  type Epitope, type LysisState, type Pathogen, type PathogenKind, type SimEvent,
} from "../web/src/pages/games/lysis/types.ts";
import { BOSS_WAVE, buildWave, emptyEvolutions, rollDraft, runSeedFor } from "../web/src/pages/games/lysis/waves.ts";

const STILL = { x: 0, y: 0 };

/** A run whose script never spawns or ends, so each test controls the whole population. */
function lab(): LysisState {
  const s = createRun("endless", 42);
  s.plan = { index: 1, boss: false, spawns: [{ t: 1e9, kind: "virion", epitope: 0, plasmid: false, x: 0, y: 0 }], lastSpawnAt: 1e9, hpBonus: 0, speed: 1 };
  s.player.x = 100;
  s.player.y = 100;
  return s;
}

function place(s: LysisState, kind: PathogenKind, x: number, y: number, epitope: Epitope = 0, plasmid = false): Pathogen {
  const p = spawnPathogen(s, { kind, epitope, plasmid, x, y });
  assert.ok(p);
  return p;
}

/** Runs for `seconds`, returning every event emitted. */
function advance(s: LysisState, seconds: number, input = STILL, each?: () => void): SimEvent[] {
  const seen: SimEvent[] = [];
  for (let i = 0; i < Math.round(seconds / SIM_DT); i++) {
    stepRun(s, SIM_DT, input);
    seen.push(...s.events);
    s.events.length = 0;
    each?.();
  }
  return seen;
}

const alive = (s: LysisState, kind: PathogenKind) => s.pathogens.filter((p) => p.active && p.kind === kind);

describe("lysis: lock-and-key epitopes", () => {
  it("binds only the identical shape", () => {
    for (const a of EPITOPES) for (const b of EPITOPES) assert.equal(epitopeMatches(a, b), a === b);
  });

  it("targets a distant match over an adjacent mismatch, and nothing when no shape fits", () => {
    const s = lab();
    place(s, "virion", 510, 500, 1);
    const match = place(s, "virion", 700, 500, 0);
    assert.equal(pickAntibodyTarget(0, 500, 500, 460, s.pathogens), match);
    assert.equal(pickAntibodyTarget(2, 500, 500, 460, s.pathogens), null);
  });

  it("arms a B-cell on the third digested pathogen of one shape, not on a mix of three", () => {
    const mixed = lab();
    for (const e of EPITOPES) place(mixed, "virion", 100 + e * 12, 100, e);
    advance(mixed, 1.5);
    assert.deepEqual(mixed.digests, [1, 1, 1]);
    assert.deepEqual(mixed.cellLevels, [0, 0, 0]);

    const same = lab();
    for (let i = 0; i < 3; i++) place(same, "virion", 100 + i * 12, 100, 2);
    const events = advance(same, 1.5);
    assert.deepEqual(same.cellLevels, [0, 0, 1]);
    assert.equal(events.filter((e) => e.type === "harvest").length, 1);
  });

  it("never tags a mismatched pathogen during live fire", () => {
    const s = lab();
    s.cellLevels[0] = 3;
    const wrong = place(s, "bacterium", 320, 100, 1);
    const right = place(s, "bacterium", 380, 140, 0);
    const events = advance(s, 1.6, STILL, () => { if (wrong.active) assert.equal(wrong.tags, 0); });
    assert.ok(events.some((e) => e.type === "tag" && e.epitope === 0));
    assert.equal(wrong.hp, wrong.maxHp);
    assert.ok(right.hp < right.maxHp || !right.active);
  });

  it("chains complement through tagged neighbours and spares untagged ones", () => {
    const s = lab();
    const [a, b, c, bystander] = [0, 60, 120, 60].map((dx, i) => place(s, "bacterium", 700 + dx, i === 3 ? 660 : 600, 0));
    for (const p of [a, b, c]) { p.tags = 1; p.tagClock = 5; }
    damage(s, a, 99);
    const pops = advance(s, 0.6).filter((e) => e.type === "pop");
    assert.deepEqual(pops.map((e) => e.value), [1, 2, 3]);
    assert.equal(bystander.active, true);
    assert.equal(s.stats.maxChain, 3);
  });

  it("mutates the boss to a different shape and clears bound antibodies", () => {
    for (const e of EPITOPES) for (const roll of [0.1, 0.9]) assert.notEqual(mutateEpitope(e, () => roll), e);
    const s = lab();
    const boss = place(s, "boss", 750, 500, 1);
    s.bossId = boss.id;
    boss.hp = boss.maxHp * 0.5;
    boss.tags = 4;
    boss.tagClock = 60;
    const events = advance(s, 4.2);
    assert.equal(events.filter((e) => e.type === "mutate").length, 1);
    assert.notEqual(boss.epitope, 1);
    assert.equal(boss.tags, 0);
  });
});

describe("lysis: binary fission", () => {
  it("turns one bacterium into two, then four, and stops there", () => {
    const s = lab();
    place(s, "bacterium", 900, 600, 2);
    const counts = new Set<number>();
    advance(s, 26, STILL, () => { counts.add(alive(s, "bacterium").length); s.player.x = 100; s.player.y = 100; for (const p of alive(s, "bacterium")) { p.x = Math.max(p.x, 500); } });
    assert.deepEqual([...counts].sort((x, y) => x - y), [1, 2, 3, 4]);
    assert.ok(alive(s, "bacterium").every((p) => p.generation === 2 && p.epitope === 2));
  });

  it("elongates visibly before splitting and passes the plasmid to both daughters", () => {
    const s = lab();
    const mother = place(s, "bacterium", 900, 600, 0, true);
    assert.equal(elongation(mother), 0);
    mother.fission = mother.fissionAt * 0.9;
    assert.ok(elongation(mother) > 0.5);
    advance(s, 1.5);
    assert.equal(alive(s, "bacterium").length, 2);
    assert.ok(alive(s, "bacterium").every((p) => p.plasmid));
  });
});

describe("lysis: antibiotics and resistance", () => {
  it("vaporizes 85% and leaves only plasmid-carrying survivors", () => {
    assert.deepEqual(antibioticOutcome(20), { killed: 17, survivors: 3 });
    assert.deepEqual(antibioticOutcome(0), { killed: 0, survivors: 0 });
    const s = lab();
    for (let i = 0; i < 20; i++) place(s, "bacterium", 400 + (i % 5) * 90, 400 + Math.floor(i / 5) * 90);
    const virion = place(s, "virion", 1200, 300);
    assert.equal(fireAntibiotic(s), true);
    assert.equal(alive(s, "bacterium").length, 3);
    assert.ok(alive(s, "bacterium").every((p) => p.plasmid));
    assert.equal(virion.active, true, "antibiotics must not touch viruses");
    assert.equal(fireAntibiotic(s), false, "cooldown");
    s.antibioticCd = 0;
    fireAntibiotic(s);
    assert.equal(alive(s, "bacterium").length, 3, "resistant cells ignore a second dose");
  });

  it("passes the plasmid on contact only, never to viruses", () => {
    const s = lab();
    const donor = place(s, "bacterium", 600, 600, 0, true);
    const near = place(s, "bacterium", 630, 600);
    const far = place(s, "bacterium", 800, 600);
    const virion = place(s, "virion", 600, 620);
    assert.equal(tryConjugate(donor, far), false);
    assert.equal(tryConjugate(donor, virion), false);
    assert.equal(tryConjugate(near, donor), true);
    assert.equal(near.plasmid, true);
    far.x = 640;
    assert.equal(tryConjugate(donor, far), false, "conjugation needs time to recover");
  });

  it("matures carriers into superbugs that need opsonizing before they can be engulfed", () => {
    const s = lab();
    const p = place(s, "bacterium", 900, 600, 0, true);
    advance(s, SUPERBUG_AGE + 0.1);
    assert.equal(p.superbug, true);
    assert.equal(canEngulf(p), false);
    p.tags = 1;
    assert.equal(canEngulf(p), true);
  });
});

describe("lysis: bacteriophages", () => {
  it("ignores susceptible bacteria and viruses, and prefers superbugs", () => {
    const s = lab();
    place(s, "bacterium", 510, 500);
    place(s, "virion", 505, 500);
    assert.equal(pickPhageTarget(500, 500, s.pathogens), null);
    const carrier = place(s, "bacterium", 560, 500, 0, true);
    assert.equal(pickPhageTarget(500, 500, s.pathogens), carrier);
    const superbug = place(s, "bacterium", 800, 500, 0, true);
    superbug.superbug = true;
    assert.equal(pickPhageTarget(500, 500, s.pathogens), superbug);
  });

  it("hunts down carriers in play and leaves the rest alone", () => {
    const s = lab();
    s.phase = "draft";
    s.draft = ["phage"];
    assert.equal(chooseEvolution(s, "cryo"), false, "only offered evolutions can be drafted");
    assert.equal(chooseEvolution(s, "phage"), true);
    s.plan = lab().plan;
    assert.equal(s.phages.filter((f) => f.active).length, 3);
    const carrier = place(s, "bacterium", 700, 500, 0, true);
    const plain = place(s, "bacterium", 700, 800);
    const events = advance(s, 4);
    assert.equal(carrier.active, false);
    assert.equal(plain.active, true);
    assert.ok(events.some((e) => e.type === "phage"));
  });
});

describe("lysis: viral infection", () => {
  it("ruptures an untreated cell into six virions, and a T-cell strike prevents it", () => {
    const infect = (s: LysisState) => {
      const h = s.hexes[hexIndexAt(800, 500)];
      Object.assign(h, { state: "infected", clock: 0, duration: 3, beam: 0, epitope: 1 });
      return h;
    };
    const lost = lab();
    const burst = infect(lost);
    advance(lost, 3.05);
    assert.equal(burst.state, "dead");
    assert.equal(alive(lost, "virion").length, 6);
    assert.ok(lost.integrity < 100);

    const saved = lab();
    const cell = infect(saved);
    saved.player.x = cell.x + 70;
    saved.player.y = cell.y;
    advance(saved, 3.05);
    assert.equal(cell.state, "cleared");
    assert.equal(alive(saved, "virion").length, 0);
    assert.equal(saved.integrity, 100);
    assert.equal(saved.stats.cellsSaved, 1);
  });

  it("maps world points to the hexagon that contains them", () => {
    for (const h of createTissue()) assert.equal(hexIndexAt(h.x + 20, h.y - 20), h.index);
  });
});

describe("lysis: fever and cytokine storm", () => {
  it("switches bands at the documented temperatures", () => {
    const at = (temp: number) => feverBand(temp);
    assert.deepEqual([37, 37.9, 38, 40.4, 40.5, 40.9, 41, 41.5].map(at), ["normal", "normal", "fever", "fever", "high", "high", "storm", "storm"]);
    assert.equal(feverBand(40.6, true), "storm", "a lit storm holds until it cools below the exit point");
    assert.equal(feverBand(40.1, true), "fever");
  });

  it("slows pathogens and speeds antibodies while febrile", () => {
    const fever = feverEffects("fever");
    assert.ok(fever.pathogenSpeed < 1 && fever.fireRate > 1);
    assert.deepEqual(feverEffects("normal"), { pathogenSpeed: 1, fireRate: 1 });
  });

  it("heats within bounds and cools toward 37 without undershooting", () => {
    assert.equal(addHeat(41.4, 5, false), MAX_TEMP);
    const cooled = coolBody(39, 10, false);
    assert.ok(cooled < 39 && cooled > 37);
  });

  it("ignites above 41, drains the host, and burns out on its own; the cryo sink halves the drain", () => {
    const s = lab();
    s.temp = 41.2;
    const victim = place(s, "bacterium", 300, 100);
    const events = advance(s, 1);
    assert.ok(events.some((e) => e.type === "storm-start") && events.some((e) => e.type === "storm-wave"));
    assert.equal(victim.active, false);
    assert.ok(s.integrity < 99);
    assert.ok(advance(s, 12).some((e) => e.type === "storm-end"));
    assert.equal(stormDrain({ ...emptyEvolutions(), cryo: 1 }), stormDrain(emptyEvolutions()) / 2);
  });
});

describe("lysis: determinism, waves, and bounds", () => {
  const autopilot = (s: LysisState, seconds: number) => {
    for (let i = 0; i < seconds / SIM_DT; i++) {
      if (s.phase === "draft") chooseEvolution(s, s.draft[0]);
      if (i % 900 === 800) fireAntibiotic(s);
      stepRun(s, SIM_DT, { x: Math.cos(i / 90), y: Math.sin(i / 70) });
      s.events.length = 0;
      assert.ok(s.integrity >= 0 && s.integrity <= 100 && Number.isFinite(s.score));
    }
    return s;
  };

  it("derives one seed per calendar day", () => {
    const seed = runSeedFor("daily", "2026-12-25");
    assert.equal(runSeedFor("daily", "2026-12-25"), seed);
    assert.notEqual(runSeedFor("daily", "2026-12-26"), seed);
    assert.deepEqual(buildWave(seed, 3), buildWave(seed, 3));
    assert.notDeepEqual(buildWave(seed, 3).spawns, buildWave(seed + 1, 3).spawns);
  });

  it("replays a daily run bit for bit from the same inputs", () => {
    const seed = runSeedFor("daily", "2026-12-25");
    const [a, b] = [0, 1].map(() => autopilot(createRun("daily", seed), 70));
    for (const s of [a, b]) assert.ok(s.stats.kills > 0);
    const digest = (s: LysisState) => JSON.stringify([s.score, s.integrity, s.temp, s.wave, s.stats, s.pathogens, s.antibodies, s.hexes]);
    assert.equal(digest(a), digest(b));
  });

  it("escalates over five waves into a boss, with every shape in play by wave three", () => {
    const sizes = [1, 2, 3, 4, 5].map((w) => buildWave(7, w).spawns.length);
    assert.deepEqual(sizes, [...sizes].sort((x, y) => x - y));
    assert.equal(buildWave(7, BOSS_WAVE).spawns.filter((e) => e.kind === "boss").length, 1);
    assert.equal(new Set(buildWave(7, 3).spawns.map((e) => e.epitope)).size, 3);
  });

  it("offers three distinct evolutions and never a maxed one", () => {
    const levels = { ...emptyEvolutions(), memory: 3, cryo: 3 };
    for (let w = 1; w < 30; w++) {
      const offer = rollDraft(99, w, levels);
      assert.equal(new Set(offer).size, 3);
      assert.ok(!offer.includes("memory") && !offer.includes("cryo"));
    }
  });

  it("ends a daily run in victory when the boss falls", () => {
    const s = createRun("daily", 5);
    s.wave = BOSS_WAVE;
    s.plan = buildWave(5, BOSS_WAVE);
    for (let i = 0; i < 40 / SIM_DT && s.phase === "play"; i++) {
      s.integrity = 100;
      const boss = s.pathogens.find((p) => p.active && p.kind === "boss");
      if (boss) damage(s, boss, 999);
      stepRun(s, SIM_DT, STILL);
      s.events.length = 0;
    }
    assert.equal(s.phase, "won");
  });

  it("keeps entity pools fixed and the broad phase complete under a full load", () => {
    const s = lab();
    for (let i = 0; i < 400; i++) spawnPathogen(s, { kind: i % 2 ? "bacterium" : "virion", epitope: 0, plasmid: false, x: (i * 97) % 1500, y: (i * 53) % 1000 });
    const count = s.pathogens.filter((p) => p.active).length;
    assert.ok(count >= 180 && count <= MAX_PATHOGENS);
    assert.equal(s.antibodies.length, MAX_ANTIBODIES);
    const hash = new SpatialHash(MAX_PATHOGENS);
    hash.rebuild(s.pathogens);
    const found = new Set<number>();
    hash.query(700, 500, 150, (i) => found.add(i));
    s.pathogens.forEach((p, i) => { if (p.active && Math.hypot(p.x - 700, p.y - 500) <= 150) assert.ok(found.has(i)); });
  });
});

describe("lysis: HUD popover auto-pause, mobile parity, and antibiotic icon", () => {
  it("suspends simulation while any HUD popover is open and preserves manual pause on close", () => {
    const state = createSuspensionState();
    assert.equal(isSimulationSuspended("play", state), false);

    // Opening How-to-Play / Settings / Restart popover halts play immediately.
    setPopoverPause(state, true);
    assert.equal(isSimulationSuspended("play", state), true);

    const s = lab();
    const germ = place(s, "bacterium", 600, 400);
    assert.equal(fireAntibiotic(s), true);
    const cdBefore = s.antibioticCd, tBefore = s.time, xBefore = germ.x;
    for (let i = 0; i < 120; i++) {
      if (!isSimulationSuspended(s.phase, state)) stepRun(s, SIM_DT, STILL);
    }
    assert.equal(s.antibioticCd, cdBefore, "antibiotic cooldown must freeze while popover is open");
    assert.equal(s.time, tBefore, "simulation clock must freeze while popover is open");
    assert.equal(germ.x, xBefore, "pathogens must freeze while popover is open");

    // Closing popover resumes play cleanly when not manually paused.
    setPopoverPause(state, false);
    assert.equal(isSimulationSuspended("play", state), false);
    if (!isSimulationSuspended(s.phase, state)) stepRun(s, SIM_DT, STILL);
    assert.ok(s.antibioticCd < cdBefore && s.time > tBefore);

    // Opening and closing popover while manually paused must keep manual pause active.
    assert.equal(setManualPause(state, "play", true), true);
    setPopoverPause(state, true);
    setPopoverPause(state, false);
    assert.equal(state.manualPaused, true);
    assert.equal(isSimulationSuspended("play", state), true);
    assert.equal(setManualPause(state, "play", false), false);
    assert.equal(isSimulationSuspended("play", state), false);

    // Manual pause cannot be turned on outside play; non-play phases stay suspended.
    assert.equal(setManualPause(state, "draft", true), false);
    assert.equal(isSimulationSuspended("draft", state), true);
    assert.equal(isSimulationSuspended("won", state), true);
    assert.equal(isSimulationSuspended("lost", state), true);
  });

  it("wires GameHud popover callback, keeps mobile pause + mini gauge bars, and replaces Biohazard icon", () => {
    const hudSrc = readFileSync(new URL("../web/src/pages/games/shared/GameHud.tsx", import.meta.url), "utf8");
    const gameSrc = readFileSync(new URL("../web/src/pages/games/lysis/LysisGame.tsx", import.meta.url), "utf8");
    const cssSrc = readFileSync(new URL("../web/src/pages/games/lysis/lysis.css", import.meta.url), "utf8");

    assert.ok(hudSrc.split("\n").length <= 340, "GameHud.tsx must stay <= 340 LOC");
    assert.match(hudSrc, /onPopoverOpenChange\?:\s*\(open:\s*boolean\)\s*=>\s*void/);
    assert.match(hudSrc, /setPop\("restart"/);
    assert.match(hudSrc, /setPop\("help"/);
    assert.match(hudSrc, /setPop\("settings"/);

    assert.match(gameSrc, /onPopoverOpenChange=\{handlePopoverOpenChange\}/);
    assert.doesNotMatch(gameSrc, /querySelector\("\.game-hud-pop"\)/, "must not poll DOM for open popovers");
    assert.doesNotMatch(gameSrc, /\bBiohazard\b/, "Biohazard icon must not be used for Antibiotic button");
    assert.match(gameSrc, /data-lysis-capsule-icon/);
    assert.match(gameSrc, /title=\{say\("games\.lysis\.antibiotic"/);
    assert.match(gameSrc, /games\.lysis\.antibioticLabel",\s*"Antibiotic"/);

    const mobileBlock = cssSrc.slice(cssSrc.indexOf("@media (max-width: 640px)"));
    assert.doesNotMatch(mobileBlock, /\.lysis-pause\s*\{\s*display:\s*none/, "mobile HUD must keep pause button visible");
    assert.doesNotMatch(mobileBlock, /\.lysis-track\s*\{\s*display:\s*none/, "mobile HUD must keep mini progress bars visible");
    assert.match(mobileBlock, /\.lysis-pause\s*\{[^}]*width:\s*40px;[^}]*height:\s*40px;/);
  });
});
