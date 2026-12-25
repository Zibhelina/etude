import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  RELICS, WEATHER_IDS, anteDrops, anteTarget, chainMultiplier, createDailyPlan, createRunPlan, fuseSeconds, scoreReaction,
} from "../web/src/pages/games/exotherm/catalysts.ts";
import {
  REACTIONS, REACTION_BY_ID, SPECIES, SPECIES_IDS, arePartners, countAtoms, countEntries, findCluster,
  findPartialMatches, matchReactions, resolveMethaneBurn, type ClusterNode,
} from "../web/src/pages/games/exotherm/chemistry.ts";
import { ExothermSim, chainGlyphRows, gradeRun } from "../web/src/pages/games/exotherm/physics.ts";
import { computeLayout } from "../web/src/pages/games/exotherm/renderer.ts";
import {
  CX, DANGER_Y, WORLD_H, type ReactionId, type RelicId, type SimEvent, type SpeciesId, type WeatherId,
} from "../web/src/pages/games/exotherm/types.ts";

/** Every orb touches every other orb. */
const pile = (...ids: SpeciesId[]): ClusterNode[] =>
  ids.map((species, i) => ({ species, links: ids.map((_, j) => j).filter((j) => j !== i) }));
const cold: Parameters<typeof matchReactions>[1] = { heat: 20, hasRelic: () => false };
const matched = (nodes: ClusterNode[], ctx = cold) => matchReactions(nodes, ctx).map((m) => m.reaction.id);

/** Finds a seeded plan whose first ante rolls the wanted condition. */
function planWith(weather: WeatherId) {
  for (let seed = 1; seed < 200; seed++) {
    const plan = createRunPlan(seed);
    if (plan.weather(1) === weather) return plan;
  }
  throw new Error(`no seed rolls ${weather}`);
}

/** Places settled orbs in a tight clump and runs until `seconds` pass. */
function react(sim: ExothermSim, ids: readonly SpeciesId[], seconds: number, y = 520): SimEvent[] {
  sim.drainEvents();
  ids.forEach((id, i) => {
    const b = sim.addBody(id, CX + (i % 2 ? 34 : -34), y + Math.floor(i / 2) * 60);
    b.grow = 1;
    b.r = SPECIES[id].radius;
  });
  const events: SimEvent[] = [];
  for (let i = 0; i < seconds * 60; i++) {
    sim.step(1 / 60);
    events.push(...sim.drainEvents());
  }
  return events;
}
const fired = (events: readonly SimEvent[]): ReactionId[] => events.flatMap((e) => (e.type === "reaction" ? [e.reaction.id] : []));

describe("exotherm chemistry", () => {
  it("ships at least 14 reactions and conserves every atom in each one", () => {
    assert.ok(REACTIONS.length >= 14);
    assert.equal(new Set(REACTIONS.map((r) => r.id)).size, REACTIONS.length);
    for (const r of REACTIONS) {
      assert.deepEqual(countAtoms(r.reactants), countAtoms(r.products, r.dissolved), r.id);
    }
  });

  it("matches standard enthalpies of formation", () => {
    // kJ/mol at 298 K; water is liquid except in the steam-driven water-gas reaction.
    const hf: Partial<Record<SpeciesId, number>> = {
      H2: 0, O2: 0, N2: 0, C: 0, Na: 0, Cl2: 0, CH4: -74.8, CO2: -393.5, CO: -110.5, NH3: -45.9, H2O: -285.8,
      HCl: -92.3, NaCl: -411.2, NH4Cl: -314.4, NaOH: -425.6, NaHCO3: -950.8,
    };
    const sum = (side: Parameters<typeof countEntries>[0]) => countEntries(side).reduce((n, [id, k]) => n + (hf[id] ?? Number.NaN) * k, 0);
    const ids: ReactionId[] = [
      "hydrogen-burn", "methane-complete", "methane-co", "methane-soot", "sodium-chlorine", "hydrogen-chlorine",
      "haber", "ammonium-chloride", "carbon-burn", "co-burn", "carbon-methane", "boudouard", "scrub-co2",
    ];
    for (const id of ids) {
      const r = REACTION_BY_ID[id];
      assert.ok(Math.abs(sum(r.reactants) - sum(r.products) - r.kJ) <= 1.5, `${id}: ${sum(r.reactants) - sum(r.products)} vs ${r.kJ}`);
    }
    assert.equal(REACTION_BY_ID["sodium-water"].kJ, 368);
  });

  it("writes equations whose coefficients agree with the stoichiometry", () => {
    for (const r of REACTIONS) {
      if (r.tags.includes("dissolve")) continue;
      const left = r.equation.split("→")[0];
      for (const [id, n] of countEntries(r.reactants)) {
        assert.ok(left.includes(`${n > 1 ? n : ""}${SPECIES[id].formula}`), `${r.equation} lacks ${n} ${id}`);
      }
    }
  });

  it("requires exact reagent counts and leaves the excess behind", () => {
    const burn = REACTION_BY_ID["hydrogen-burn"];
    assert.equal(findCluster(pile("O2", "H2"), 0, burn), null);
    const nodes = pile("O2", "H2", "H2", "H2");
    const members = findCluster(nodes, 0, burn);
    assert.equal(members?.length, 3);
    assert.deepEqual(matched(pile("N2", "H2", "H2")), []);
    assert.deepEqual(matched(pile("N2", "H2", "H2", "H2")), ["haber"]);
  });

  it("ignores reagents that are not in contact", () => {
    assert.deepEqual(matched([{ species: "Na", links: [1] }, { species: "Na", links: [0] }, { species: "H2O", links: [] }, { species: "H2O", links: [] }]), []);
  });

  it("burns methane by its limiting reagent", () => {
    assert.equal(resolveMethaneBurn(1, 2), "methane-complete");
    assert.equal(resolveMethaneBurn(2, 3), "methane-co");
    assert.equal(resolveMethaneBurn(1, 1), "methane-soot");
    assert.equal(resolveMethaneBurn(3, 3), "methane-soot");
    assert.equal(resolveMethaneBurn(1, 0), null);
    assert.deepEqual(matched(pile("CH4", "O2")), ["methane-soot"]);
    assert.deepEqual(matched(pile("CH4", "O2", "O2")), ["methane-complete"]);
    assert.deepEqual(matched(pile("CH4", "CH4", "O2", "O2", "O2")), ["methane-co"]);
  });

  it("gates hot and relic-only reactions", () => {
    assert.deepEqual(matched(pile("C", "CO2")), []);
    assert.deepEqual(matched(pile("C", "CO2"), { ...cold, heat: 80 }), ["boudouard"]);
    assert.deepEqual(matched(pile("C", "H2", "H2")), []);
    assert.deepEqual(matched(pile("C", "H2", "H2"), { ...cold, hasRelic: (id) => id === "stoich-purifier" }), ["carbon-methane"]);
  });

  it("only magnetises real partners", () => {
    assert.ok(arePartners("H2", "O2") && arePartners("O2", "H2") && arePartners("Na", "H2O"));
    assert.ok(!arePartners("H2", "H2") && !arePartners("CO2", "O2"));
  });
});

describe("exotherm simulation", () => {
  it("turns hydrogen and oxygen into two waters", () => {
    const sim = new ExothermSim(createRunPlan(3));
    const events = react(sim, ["H2", "O2", "H2"], 1.2);
    assert.deepEqual(fired(events), ["hydrogen-burn"]);
    assert.deepEqual(sim.bodies.map((b) => b.species), ["H2O", "H2O"]);
    assert.ok(sim.score >= 572);
  });

  it("chokes starved methane into soot after the grace period", () => {
    const sim = new ExothermSim(planWith("high-pressure"));
    const early = react(sim, ["CH4", "O2"], 1.5);
    assert.deepEqual(fired(early), []);
    const late = react(sim, [], 4);
    assert.ok(fired(late).includes("methane-soot"));
    assert.ok(sim.bodies.some((b) => b.species === "C"));
  });

  it("rescues a starved flame when the missing oxygen arrives", () => {
    const sim = new ExothermSim(planWith("high-pressure"));
    react(sim, ["CH4", "O2"], 1);
    const flame = sim.bodies.find((b) => b.species === "CH4");
    assert.ok(flame);
    const o2 = sim.addBody("O2", flame.x, flame.y + 60);
    o2.grow = 1;
    const ids = fired(react(sim, [], 2.5));
    assert.equal(ids[0], "methane-complete");
    assert.ok(!sim.bodies.some((b) => b.species === "C"));
  });

  it("flash-cools the flask with ammonium nitrate and keeps the water", () => {
    const sim = new ExothermSim(createRunPlan(3));
    sim.heat = 90;
    const events = react(sim, ["NH4NO3", "H2O"], 0.8);
    assert.ok(fired(events).includes("nitrate-dissolve"));
    assert.ok(sim.heat < 65, `heat ${sim.heat}`);
    assert.ok(!sim.bodies.some((b) => b.species === "NH4NO3"));
  });

  it("launches neighbours upward when sodium meets water", () => {
    const sim = new ExothermSim(createRunPlan(3));
    const bystander = sim.addBody("NaCl", CX, 640);
    bystander.grow = 1;
    let fastest = 0;
    ["Na", "H2O", "Na", "H2O"].forEach((id, i) => {
      const b = sim.addBody(id as SpeciesId, CX + (i % 2 ? 36 : -36), 700 + (i > 1 ? 30 : 0));
      b.grow = 1;
    });
    for (let i = 0; i < 60; i++) {
      sim.step(1 / 60);
      if (sim.discovered.has("sodium-water")) fastest = Math.min(fastest, bystander.vy);
    }
    assert.ok(sim.discovered.has("sodium-water"));
    assert.ok(fastest < -150, `vy ${fastest}`);
    assert.equal(sim.bodies.filter((b) => b.species === "NaOH").length, 2);
  });

  it("sorts phases by density: gas on top, liquid mid-flask, solid at the base", () => {
    const sim = new ExothermSim(createRunPlan(3));
    react(sim, ["CO2", "H2O", "NaCl"], 1.8, 480);
    const y = (id: SpeciesId) => sim.bodies.find((b) => b.species === id)?.y ?? Number.NaN;
    assert.ok(y("CO2") < y("H2O") && y("H2O") < y("NaCl"), `${y("CO2")} ${y("H2O")} ${y("NaCl")}`);
  });

  it("links only caused reactions into a chain", () => {
    const sim = new ExothermSim(createRunPlan(3));
    const first = react(sim, ["Na", "Na", "HCl", "HCl", "O2"], 2.4);
    const chains = first.flatMap((e) => (e.type === "reaction" ? [e.chain] : []));
    assert.equal(chains[0], 1);
    const separate = new ExothermSim(createRunPlan(3));
    react(separate, ["H2", "O2", "H2"], 3);
    const again = react(separate, ["CH4", "O2", "O2"], 1.5, 420);
    assert.ok(again.some((e) => e.type === "reaction" && e.chain === 1));
  });

  it("shatters at full heat, and a cryo condenser absorbs the first overload", () => {
    const sim = new ExothermSim(createRunPlan(3));
    sim.heat = 98;
    react(sim, ["CH4", "O2", "O2"], 0.9);
    assert.equal(sim.endReason, "meltdown");
    for (let i = 0; i < 90; i++) sim.step(1 / 60);
    assert.equal(sim.phase, "over");

    const safe = new ExothermSim(createRunPlan(3));
    safe.relics = ["cryo-condenser"];
    safe.heat = 98;
    const events = react(safe, ["CH4", "O2", "O2"], 0.9);
    assert.ok(events.some((e) => e.type === "saved"));
    assert.equal(safe.endReason, null);
  });

  it("breaches after 2.5 seconds above the danger line", () => {
    const sim = new ExothermSim(createRunPlan(3));
    for (let i = 0; i < 46; i++) {
      const b = sim.addBody("CO2", CX + ((i % 5) - 2) * 50, 300 + Math.floor(i / 5) * 48);
      b.grow = 1;
    }
    let first = 0;
    for (let i = 0; i < 60 * 12 && sim.phase === "play"; i++) {
      sim.step(1 / 60);
      if (!first && sim.overflow > 0) first = sim.time;
    }
    assert.equal(sim.endReason, "breach");
    assert.ok(sim.time - first >= 2.45);
    assert.ok(sim.bodies.some((b) => b.y < DANGER_Y + 60));
  });

  it("keeps every body finite and inside the flask through a frantic run", () => {
    const sim = new ExothermSim(createRunPlan(11));
    for (let i = 0; i < 60 * 40 && sim.phase !== "over"; i++) {
      if (sim.phase === "draft") sim.draft(sim.offers[0]);
      sim.aim(CX + Math.sin(i) * 200);
      sim.drop();
      sim.step(1 / 60);
      if (sim.phase !== "play") continue;
      for (const b of sim.bodies) assert.ok(b.x > 0 && b.x < 640 && b.y > 0 && b.y < 780, `${b.species} ${b.x},${b.y}`);
    }
  });

  it("runs the ante loop: clear, settle, draft one of three, advance", () => {
    const sim = new ExothermSim(createRunPlan(5));
    sim.target = 100;
    react(sim, ["H2", "O2", "H2"], 5);
    assert.equal(sim.phase, "draft");
    assert.equal(sim.offers.length, 3);
    const missing = RELICS.map((r) => r.id).find((id) => !sim.offers.includes(id));
    assert.ok(missing);
    assert.equal(sim.draft(missing), false);
    assert.equal(sim.draft(sim.offers[1]), true);
    assert.equal(sim.ante, 2);
    assert.equal(sim.phase, "play");
    assert.equal(sim.dropsLeft, anteDrops(2));
    assert.equal(sim.relics.length, 1);
  });

  it("swaps the hovering reagent with the next one", () => {
    const sim = new ExothermSim(createRunPlan(5));
    const [a, b] = [sim.current, sim.upcoming(1)[0]];
    assert.equal(sim.swap(), true);
    assert.deepEqual([sim.current, sim.upcoming(1)[0]], [b, a]);
    sim.dropsLeft = 1;
    assert.equal(sim.swap(), false);
  });
});

describe("exotherm catalysts and weather", () => {
  const score = (id: ReactionId, relics: RelicId[] = [], weather: WeatherId = "high-pressure", chain = 1) =>
    scoreReaction(REACTION_BY_ID[id], { chain, relics, weather });

  it("multiplies gas and Haber reactions with the pressure valve", () => {
    assert.equal(score("haber", ["pressure-valve"], "uv-flash").mult, 2.5);
    assert.equal(score("haber", ["pressure-valve"]).mult, 5);
    assert.equal(score("neutralize", ["pressure-valve"]).mult, 1);
  });

  it("adds 50% energy and lowers activation with platinum mesh", () => {
    const r = REACTION_BY_ID["hydrogen-burn"];
    assert.equal(score("hydrogen-burn", ["platinum-mesh"], "uv-flash").kJ, 858);
    assert.equal(score("nitrate-dissolve", ["platinum-mesh"]).kJ, -26);
    assert.ok(fuseSeconds(r, 20, "uv-flash", ["platinum-mesh"]) < fuseSeconds(r, 20, "uv-flash", []) * 0.5);
    const lean = REACTION_BY_ID["methane-soot"];
    assert.equal(fuseSeconds(lean, 90, "catalyst-storm", ["platinum-mesh"]), lean.fuse);
  });

  it("stacks chain, weather, and relic multipliers", () => {
    const s = score("sodium-chlorine", ["alkali-crown"], "uv-flash", 3);
    assert.equal(s.mult, 18);
    assert.equal(s.points, 822 * 18);
    assert.equal(chainMultiplier(5, ["davy-lamp"]), 7);
    assert.equal(chainMultiplier(0, []), 1);
  });

  it("cools on endothermic reactions and slows heating in a cryo-bath", () => {
    assert.equal(score("nitrate-dissolve").heat, -30);
    assert.ok(score("bicarb-fizz").heat < 0);
    assert.ok(score("methane-complete", [], "cryo-bath").heat < score("methane-complete").heat);
  });

  it("grants three drops once per ante with the cryo condenser", () => {
    const sim = new ExothermSim(createRunPlan(3));
    sim.relics = ["cryo-condenser"];
    const before = sim.dropsLeft;
    react(sim, ["NH4NO3", "H2O"], 1);
    react(sim, ["NH4NO3", "H2O"], 1);
    assert.equal(sim.dropsLeft, before + 3);
  });

  it("raises ante targets without limit", () => {
    for (let a = 1; a < 14; a++) assert.ok(anteTarget(a + 1) > anteTarget(a));
  });
});

describe("exotherm daily seed", () => {
  const date = "2026-12-25";
  it("deals identical queues, weather, and shops for one date", () => {
    const a = createDailyPlan(date), b = createDailyPlan(date);
    for (let ante = 1; ante <= 8; ante++) {
      assert.deepEqual(a.queue(ante), b.queue(ante));
      assert.equal(a.weather(ante), b.weather(ante));
      assert.deepEqual(a.offer(ante, []), b.offer(ante, []));
    }
    assert.notDeepEqual(a.queue(2), createDailyPlan("2026-12-26").queue(2));
  });

  it("opens with a guaranteed hydrogen burn and cycles all five conditions", () => {
    const plan = createDailyPlan(date);
    assert.deepEqual(plan.queue(1).slice(0, 3), ["H2", "O2", "H2"]);
    assert.deepEqual([1, 2, 3, 4, 5].map((n) => plan.weather(n)).sort(), [...WEATHER_IDS].sort());
    for (let ante = 1; ante <= 8; ante++) for (const id of plan.queue(ante)) assert.ok(SPECIES_IDS.includes(id));
  });

  it("never re-offers an owned relic", () => {
    const plan = createDailyPlan(date);
    const owned = plan.offer(1, []);
    assert.ok(plan.offer(1, owned).every((id) => !owned.includes(id)));
  });

  it("replays identical inputs to an identical score", () => {
    const run = () => {
      const sim = new ExothermSim(createDailyPlan(date));
      for (let i = 0; i < 60 * 18; i++) {
        if (i % 45 === 0) { sim.aim(CX + ((i / 45) % 5 - 2) * 50); sim.drop(); }
        sim.step(1 / 60);
      }
      return [sim.score, sim.heat, sim.bodies.map((b) => [b.species, b.x, b.y])];
    };
    assert.deepEqual(run(), run());
  });
});

describe("exotherm share card", () => {
  it("grades by ante and condenses chains into glyph rows", () => {
    assert.deepEqual([1, 2, 4, 5, 7].map(gradeRun), ["D", "C", "B", "A", "S"]);
    assert.deepEqual(chainGlyphRows([{ ante: 1, chains: [1, 2, 5] }, { ante: 2, chains: [] }]), ["■▣◆", "□"]);
    const long = chainGlyphRows([{ ante: 1, chains: Array.from({ length: 40 }, () => 1) }]);
    assert.ok(long[0].length <= 8);
  });
});

describe("exotherm wave 4.5 polish invariants", () => {
  it("opens the catalyst draft within ~0.85s after clearing an ante with no further chain", () => {
    const sim = new ExothermSim(createRunPlan(5));
    sim.target = 100;
    ["H2", "O2", "H2"].forEach((id, i) => {
      const b = sim.addBody(id as SpeciesId, CX + (i % 2 ? 32 : -32), 520 + Math.floor(i / 2) * 56);
      b.grow = 1;
      b.r = SPECIES[id as SpeciesId].radius;
    });
    let clearedAt = -1;
    let draftedAt = -1;
    for (let i = 0; i < 60 * 4 && draftedAt < 0; i++) {
      sim.step(1 / 60);
      if (clearedAt < 0 && sim.phase === "settle") clearedAt = sim.time;
      if (sim.phase === "draft") draftedAt = sim.time;
    }
    assert.ok(clearedAt > 0, "expected settle phase to trigger on ante clear");
    assert.ok(draftedAt > clearedAt, "expected draft phase to open after settle");
    const pause = draftedAt - clearedAt;
    assert.ok(pause >= 0.8 && pause <= 0.96, `settle pause was ${pause.toFixed(3)}s, expected ~0.85s`);
  });

  it("caps post-clear settle pause at <= 1.65s even when follow-up reactions fire mid-settle", () => {
    const sim = new ExothermSim(planWith("high-pressure"));
    sim.target = 100;
    // Place a fast H2+O2 clear plus a slow CH4+O2 lean pair that would otherwise linger for >3s.
    [
      ["H2", CX - 80, 520], ["O2", CX - 40, 520], ["H2", CX - 60, 470],
      ["CH4", CX + 85, 520], ["O2", CX + 135, 520],
    ].forEach(([id, x, y]) => {
      const b = sim.addBody(id as SpeciesId, x as number, y as number);
      b.grow = 1;
      b.r = SPECIES[id as SpeciesId].radius;
    });
    let clearedAt = -1;
    let injected = false;
    let draftedAt = -1;
    for (let i = 0; i < 60 * 5 && draftedAt < 0; i++) {
      sim.step(1 / 60);
      if (clearedAt < 0 && sim.phase === "settle") clearedAt = sim.time;
      if (clearedAt > 0 && !injected && sim.time - clearedAt >= 0.65) {
        injected = true;
        // Drop a quick 2-body neutralization right mid-settle to reset sinceReaction.
        for (const [id, dx] of [["HCl", -24], ["NaOH", 24]] as const) {
          const b = sim.addBody(id, CX + dx, 650);
          b.grow = 1;
          b.r = SPECIES[id].radius;
        }
      }
      if (sim.phase === "draft") draftedAt = sim.time;
    }
    assert.ok(clearedAt > 0 && draftedAt > clearedAt);
    const pause = draftedAt - clearedAt;
    assert.ok(pause <= 1.68, `settle hard ceiling exceeded: ${pause.toFixed(3)}s`);
  });

  it("reports missing-reagent cues for all touching multi-body partial clusters without false positives", () => {
    const cueOf = (nodes: ClusterNode[], ctx = cold) => findPartialMatches(nodes, ctx).map((m) => m.label);
    assert.deepEqual(cueOf(pile("H2", "O2")), ["+H₂"]);
    assert.deepEqual(cueOf(pile("Na", "Na", "H2O")), ["+H₂O"]);
    assert.deepEqual(cueOf(pile("Na", "H2O", "H2O")), ["+Na"]);
    assert.deepEqual(cueOf(pile("Na", "H2O")), ["+Na +H₂O"]);
    assert.deepEqual(cueOf(pile("Na", "Na", "HCl")), ["+HCl"]);
    assert.deepEqual(cueOf(pile("Na", "Cl2")), ["+Na"]);
    assert.deepEqual(cueOf(pile("N2", "H2")), ["+2H₂"]);
    assert.deepEqual(cueOf(pile("N2", "H2", "H2")), ["+H₂"]);
    assert.deepEqual(cueOf(pile("CO", "O2")), ["+CO"]);
    assert.deepEqual(cueOf(pile("CH4", "O2")), ["+O₂"]);
    assert.deepEqual(cueOf(pile("C", "H2")), []);
    assert.deepEqual(cueOf(pile("C", "H2"), { ...cold, hasRelic: (id) => id === "stoich-purifier" }), ["+H₂"]);
    // Identical pairs or complete 2-body reactions never emit spurious partial cues.
    assert.deepEqual(cueOf(pile("H2", "H2")), []);
    assert.deepEqual(cueOf(pile("Na", "Na")), []);
    assert.deepEqual(cueOf(pile("H2O", "H2O")), []);
    assert.deepEqual(cueOf(pile("H2", "Cl2")), []);
    // Closest-to-firing partial match wins when sharing an orb (Na+Cl2 needs 1 vs Na+H2O needs 2).
    assert.deepEqual(cueOf(pile("Na", "H2O", "Cl2")), ["+Na"]);
  });

  it("surfaces live stoichiometry pills and fizzing feedback on touching partial pairs in the flask", () => {
    // H2 + O2 shows a single +H2 pill.
    const h2o2 = new ExothermSim(createRunPlan(3));
    react(h2o2, ["H2", "O2"], 0.3);
    assert.deepEqual(h2o2.tethers.flatMap((t) => (t.need ? [t.need] : [])), ["+H₂"]);

    // 2Na + 1H2O shows a single +H2O pill, marks fizz, emits a fizz event, and fires once a 2nd H2O joins.
    const naWater = new ExothermSim(createRunPlan(3));
    const partialEvents = react(naWater, ["Na", "Na", "H2O"], 0.35, 670);
    assert.deepEqual(naWater.tethers.flatMap((t) => (t.need ? [t.need] : [])), ["+H₂O"]);
    assert.ok(naWater.tethers.some((t) => t.partial && t.fizz));
    assert.ok(partialEvents.some((e) => e.type === "fizz"));
    const naPos = naWater.bodies.find((b) => b.species === "Na");
    assert.ok(naPos);
    const secondWater = naWater.addBody("H2O", naPos.x, naPos.y - 54);
    secondWater.grow = 1;
    secondWater.r = SPECIES.H2O.radius;
    const blastEvents = react(naWater, [], 0.9);
    assert.ok(fired(blastEvents).includes("sodium-water"));

    // N2 + H2 shows +2H2, and CH4 + O2 shows a single starved +O2 ring.
    const haber = new ExothermSim(createRunPlan(3));
    react(haber, ["N2", "H2"], 0.3);
    assert.deepEqual(haber.tethers.flatMap((t) => (t.need ? [t.need] : [])), ["+2H₂"]);

    const lean = new ExothermSim(planWith("high-pressure"));
    react(lean, ["CH4", "O2"], 0.3);
    const starvedCues = lean.tethers.filter((t) => t.starved && t.need);
    assert.equal(starvedCues.length, 1);
    assert.equal(starvedCues[0].need, "+O₂");
  });

  it("keeps Na + H2O stoichiometry pills visible across 1+1, 2+1, 1+2, hot water-boil, salt-dissolve, chains, and drops", () => {
    const pillsOf = (sim: ExothermSim) => sim.tethers.flatMap((t) => (t.need ? [t.need] : []));

    // 1 Na + 1 H2O, 2 Na + 1 H2O, and 1 Na + 2 H2O all display crisp stoichiometry pills even while heat >= 62 (water-boil).
    for (const [species, expected] of [
      [["Na", "H2O"], "+Na +H₂O"],
      [["Na", "Na", "H2O"], "+H₂O"],
      [["Na", "H2O", "H2O"], "+Na"],
    ] as const) {
      for (const heat of [20, 74]) {
        const sim = new ExothermSim(createRunPlan(3));
        sim.heat = heat;
        react(sim, species, 0.25, 670);
        assert.deepEqual(pillsOf(sim), [expected], `${species.join("+")} at heat=${heat}`);
        assert.ok(sim.tethers.some((t) => t.partial && t.fizz && t.need === expected));
      }
    }

    // Passive salt-dissolve on H2O never suppresses an adjacent Na + H2O pill.
    const salty = new ExothermSim(createRunPlan(3));
    for (const [id, x, y] of [["Na", CX - 56, 700], ["H2O", CX, 680], ["NaCl", CX + 56, 700]] as const) {
      const b = salty.addBody(id, x, y);
      b.grow = 1;
      b.r = SPECIES[id].radius;
    }
    for (let i = 0; i < 18; i++) salty.step(1 / 60);
    assert.deepEqual(pillsOf(salty), ["+Na +H₂O"]);

    // Linear chain Na(0) - Na(1) - Na(2) - H2O(3) anchors the partial match on touching Na(2)-H2O(3).
    const chainNodes: ClusterNode[] = [
      { species: "Na", links: [1] },
      { species: "Na", links: [0, 2] },
      { species: "Na", links: [1, 3] },
      { species: "H2O", links: [2] },
    ];
    const chainMatches = findPartialMatches(chainNodes, cold);
    assert.equal(chainMatches.length, 1);
    assert.equal(chainMatches[0].label, "+H₂O");
    assert.ok(chainMatches[0].members.includes(2) && chainMatches[0].members.includes(3));

    // Dropping Na then H2O from the rail clears H2O.falling in liquid and surfaces +Na +H2O.
    const dropped = new ExothermSim(createRunPlan(3));
    for (const sp of ["Na", "H2O"] as const) {
      const b = dropped.addBody(sp, CX, 62);
      b.grow = 1;
      b.r = SPECIES[sp].radius;
      b.vy = 260;
      b.falling = true;
      for (let i = 0; i < 48; i++) dropped.step(1 / 60);
    }
    for (let i = 0; i < 120; i++) dropped.step(1 / 60);
    assert.equal(dropped.bodies.some((b) => b.falling), false);
    assert.deepEqual(pillsOf(dropped), ["+Na +H₂O"]);

    // Two touching partial clusters separated by ~18px (outside BOND_GAP) still render pills instead of bridging into a phantom complete set.
    const split = new ExothermSim(createRunPlan(3));
    for (const [id, x, y] of [
      ["Na", CX - 80, 725], ["Na", CX - 4, 725], ["H2O", CX - 42, 654],
      ["H2O", CX + 48, 636], ["Na", CX + 124, 650],
    ] as const) {
      const b = split.addBody(id, x, y);
      b.grow = 1;
      b.r = SPECIES[id].radius;
    }
    split.step(1 / 20);
    assert.ok(pillsOf(split).includes("+H₂O"), `expected +H₂O pill on split cluster, got ${JSON.stringify(pillsOf(split))}`);
  });

  it("leaves clean top and bottom breathing room for the tripod feet on 1440x900 desktop", () => {
    const stageH = 844;
    const layout = computeLayout(1440, stageH, 14, 20);
    const tripodFeetY = layout.oy + 974 * layout.scale;
    const worldBottomY = layout.oy + WORLD_H * layout.scale;
    assert.ok(layout.oy >= 14, `top offset ${layout.oy} < 14`);
    assert.ok(stageH - worldBottomY >= 19.9, `bottom padding ${stageH - worldBottomY} < 20`);
    assert.ok(stageH - tripodFeetY >= 24, `tripod clearance ${stageH - tripodFeetY} < 24`);
  });
});
