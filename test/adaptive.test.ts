import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { DEFAULT_PRESET } from "../src/core/model.ts";
import { validateConfig } from "../src/core/scheduler.ts";
import { validateType } from "../src/core/types.ts";
import { initSandbox } from "../src/core/sandbox.ts";
import { checkPack } from "../src/cli/pack-check.ts";
import { fitSkills, levelState, pace, placementState, revisedFrontier } from "../src/core/learner.ts";
import { interleave } from "../src/core/util.ts";

// A sentence type that picks the variant closest to the target when it gets a learner, and a random one otherwise.
const CONTEXT_TYPE = {
  id: "ctx",
  name: "Context",
  faces: ["read", "listen"],
  skills: { read: "reading", listen: "listening" },
  variants: { field: "sentences" },
  fields: [
    { name: "word", kind: "text" as const, required: true },
    { name: "sentences", kind: "json" as const },
  ],
  prepare: `
    const list = fields.sentences;
    let s;
    if (learner) {
      const known = list.filter((x) => x._known >= 1);
      s = (known.length ? known : list).slice().sort((a, b) => Math.abs(a._p - learner.target) - Math.abs(b._p - learner.target) || a._seen - b._seen || a.id.localeCompare(b.id))[0];
    } else s = rng.pick(list);
    return { view: { text: s.de, hasLearner: !!learner, skill: learner ? learner.skill : null, quick: learner ? learner.quickCheck : null }, key: { answer: fields.word, id: s.id }, variant: s.id, reason: learner ? "closest to your level" : undefined };
  `,
  template: { html: "{{text}}" },
  grader: { kind: "script" as const, code: "return { score: String(answer).trim() === key.answer ? 1 : 0 };" },
};

const LEVELS = ["level::1", "level::2", "level::3"];

async function setup(opts: { levels?: boolean; perLevel?: number } = {}) {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-adaptive-"));
  const e = await Etude.open(join(dir, "etude.db"));
  e.saveType(CONTEXT_TYPE);
  const per = opts.perLevel ?? 2;
  let n = 0;
  for (const [li, tag] of LEVELS.entries())
    for (let k = 0; k < per; k++) {
      n++;
      e.upsertItem({
        id: `w${n}`,
        type: "ctx",
        deck: "Course::Unit",
        tags: opts.levels === false ? [] : [tag],
        fields: {
          word: `w${n}`,
          sentences: [
            { id: "easy", de: `easy ${n}`, difficulty: 0.1, requires: [] },
            { id: "hard", de: `hard ${n}`, difficulty: 0.9, requires: n > 1 ? ["w1"] : [] },
          ],
        },
      });
      void li;
    }
  return { e, dir, done: () => (e.close(), rmSync(dir, { recursive: true, force: true })) };
}

const cardOf = (e: Etude, item: string, face = "read") => e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ? AND face = ?", item, face)!.id;

test("adaptive settings are off by default, validated, and a plain deck behaves as before", async () => {
  await initSandbox();
  for (const k of ["adaptiveChallenge", "adaptivePace"] as const) assert.equal(DEFAULT_PRESET[k], false);
  assert.deepEqual(validateConfig({ adaptivePace: true, targetSuccess: null, newPerDayMin: 3, newPerDayMax: 9, levels: [{ tag: "level::1", check: "check::1" }], levelMix: 0.2 }), []);
  for (const bad of [{ adaptivePace: "yes" }, { targetSuccess: 0.3 }, { newPerDayMin: 9, newPerDayMax: 3 }, { levels: [{ tag: "a" }, { tag: "a" }] }, { levels: "a" }, { levelMix: 2 }])
    assert.equal(validateConfig(bad as never).length, 1, JSON.stringify(bad));
  assert.deepEqual(validateType(CONTEXT_TYPE), []);
  assert.ok(validateType({ ...CONTEXT_TYPE, variants: { field: "word" } }).some((m) => m.includes("variants.field")));
  assert.ok(validateType({ ...CONTEXT_TYPE, skills: { read: 3 } }).some((m) => m.includes("skills")));

  const { e, done } = await setup();
  const c = e.present(cardOf(e, "w1"), 5);
  assert.equal(c.asOf, undefined);
  assert.equal(c.view.hasLearner, false);
  const r = await e.submit(c.cardId, c.seed, "w1");
  assert.equal(r.grade.adaptive, undefined);
  assert.equal(r.grade.score, 1);
  assert.deepEqual(e.learnerSummary("Course"), { deck: "Course", adaptive: false });
  // Previews (type editor, `type preview`) run prepare without a learner.
  const pv = await e.previewType(e.type("ctx"), { word: "x", sentences: [{ id: "a", de: "a" }] }, { face: "read" });
  assert.equal((pv as any).view?.hasLearner, false, JSON.stringify(pv));
  done();
});

test("adaptive challenge gives prepare a learner, annotates variants and records the choice", async () => {
  const { e, done } = await setup({ levels: false });
  e.updateDeck("Course", { config: { adaptiveChallenge: true } });
  const id = cardOf(e, "w2");
  const c = e.present(id, 7);
  assert.ok(c.asOf);
  assert.equal(c.view.hasLearner, true);
  assert.equal(c.view.skill, "reading");
  assert.equal(e.present(cardOf(e, "w2", "listen"), 7).view.skill, "listening");

  const prep = e.prepare("w2", "read", 7, e.adaptContext(id, c.asOf!));
  const [easy, hard] = prep.fields.sentences as any[];
  for (const k of ["_p", "_known", "_seen", "_difficulty"]) assert.equal(typeof easy[k], "number", k);
  assert.ok(easy._p > hard._p, "an easier variant is predicted to go better");
  assert.equal(hard._known, 0, "w1 isn't known yet");

  const r = await e.submit(id, c.seed, "w2", { asOf: c.asOf });
  assert.equal(r.grade.adaptive?.variant, (r.key as Record<string, unknown>).id);
  assert.equal(r.grade.adaptive?.reason, "closest to your level");
  assert.equal(r.grade.adaptive?.skill, "reading");
  const stored = JSON.parse(e.db.get<{ grade: string }>("SELECT grade FROM attempts WHERE id = ?", r.attemptId)!.grade);
  assert.equal(stored.adaptive.variant, (r.key as Record<string, unknown>).id);

  // Generators get the learner too.
  e.upsertItem({ id: "gen", type: "basic", deck: "Course", fields: { front: "x", back: "y", generator: "return { front: learner ? 'adaptive ' + learner.skill : 'plain' };" } });
  const g = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = 'gen'")!.id;
  assert.equal(e.present(g, 1).view.front, "adaptive general");
  e.updateDeck("Course", { config: { adaptiveChallenge: false, adaptivePace: true } });
  assert.equal(e.present(g, 1).view.front, "plain", "pace alone doesn't hand the learner to scripts");
  done();
});

test("grading with asOf reproduces the variant shown, even after other answers moved the estimates", async () => {
  const { e, done } = await setup({ levels: false, perLevel: 3 });
  e.updateDeck("Course", { config: { adaptiveChallenge: true } });
  const target = cardOf(e, "w5");
  const shown = e.present(target, 11);
  const key = e.prepare("w5", "read", 11, e.adaptContext(target, shown.asOf!)).key;
  // Several other answers in between, all wrong and rated: the learner's estimates drop.
  for (const item of ["w2", "w3", "w4"]) {
    const c = e.present(cardOf(e, item), 3);
    const r = await e.submit(c.cardId, c.seed, "nope", { asOf: c.asOf });
    e.rate(c.cardId, 1, { attemptId: r.attemptId! });
  }
  const r = await e.submit(target, 11, "w5", { asOf: shown.asOf });
  assert.deepEqual(r.key, key);
  done();
});

test("learner math: Elo-style skills, pace, placement bisection and levels", () => {
  const right = fitSkills(Array.from({ length: 20 }, () => ({ cardId: 1, key: "k", skills: ["reading"], score: 1 })));
  const wrong = fitSkills(Array.from({ length: 20 }, () => ({ cardId: 1, key: "k", skills: ["reading"], score: 0 })));
  assert.ok(right.ability.reading > 0 && wrong.ability.reading < 0);
  assert.ok(right.difficulty.get("k")! < 0 && wrong.difficulty.get("k")! > 0);
  assert.equal(right.answers.reading, 20);
  assert.equal(right.success.reading, 1);

  const cfg = { ...DEFAULT_PRESET, newPerDay: 10, newPerDayMin: 5, newPerDayMax: 25, desiredRetention: 0.9, minutesPerDay: 20 };
  assert.equal(pace(cfg, { activeDays: 1, young: { reviews: 5, passed: 5 }, minutes: 5, newCards: 10 }).value, 10, "too little data: the configured limit");
  const fast = pace(cfg, { activeDays: 7, young: { reviews: 100, passed: 97 }, minutes: 70, newCards: 70 });
  const slow = pace(cfg, { activeDays: 7, young: { reviews: 100, passed: 70 }, minutes: 210, newCards: 70 });
  assert.ok(fast.value > 10 && fast.value <= 25, JSON.stringify(fast));
  assert.ok(slow.value < 10 && slow.value >= 5, JSON.stringify(slow));
  const busy = pace(cfg, { activeDays: 7, young: { reviews: 100, passed: 97 }, minutes: 210, newCards: 70 });
  assert.ok(busy.value < 10, `cards holding well doesn't outweigh being over the time budget: ${JSON.stringify(busy)}`);
  const steady = pace(cfg, { activeDays: 7, young: { reviews: 100, passed: 90 }, minutes: 20, newCards: 70 });
  assert.equal(steady.value, 10, "holding at the desired retention on budget: keep the pace");

  assert.deepEqual(placementState(6, []), { bands: 6, probes: 0, frontier: 0, next: 2 });
  assert.equal(placementState(6, [{ band: 2, score: 1 }, { band: 2, score: 1 }]).frontier, 0, "two answers aren't enough to pass a band");
  const passLow = placementState(6, [{ band: 2, score: 1 }, { band: 2, score: 1 }, { band: 2, score: 1 }]);
  assert.equal(passLow.frontier, 3);
  assert.equal(passLow.next, 4);
  const settled = placementState(6, [2, 2, 2, 4, 4, 4, 3, 3, 3].map((band) => ({ band, score: band >= 4 ? 0 : 1 })));
  assert.equal(settled.frontier, 4);
  assert.equal(settled.next, null);
  void settled;

  const checks = (...bands: boolean[][]) => new Map(bands.map((xs, i) => [i, xs]));
  const n = (k: number, right: boolean) => Array<boolean>(k).fill(right);
  assert.equal(revisedFrontier(3, checks(n(9, false))), 3, "nine quick checks aren't enough to revise");
  assert.equal(revisedFrontier(3, checks([...n(5, true), ...n(5, false)])), 0);
  assert.equal(revisedFrontier(3, checks([...n(6, true), ...n(4, false)])), 3, "60% right holds");
  assert.equal(revisedFrontier(3, checks([...n(10, false), ...n(30, true)])), 0, "a revision stands");
  assert.equal(revisedFrontier(3, checks(n(20, true), n(10, false))), 1, "a later band can fail on its own");

  const levels = [{ tag: "l1" }, { tag: "l2", check: "check::2" }, { tag: "l3" }];
  const counts = [{ total: 10, stable: 9, checks: 0, checksPassed: 0 }, { total: 10, stable: 9, checks: 2, checksPassed: 1 }, { total: 10, stable: 0, checks: 0, checksPassed: 0 }];
  const st = levelState(levels, counts, cfg);
  assert.equal(st.tag, "l2", "l2 is stable enough but its check isn't passed");
  assert.equal(st.nextOpen, true);
  assert.equal(levelState(levels, counts, cfg, 2).tag, "l3", "a placement lifts the floor");
});

test("levels: new cards come from the learner's level, and the next opens once it's mostly stable", async () => {
  const { e, done } = await setup({ perLevel: 3 });
  e.updateDeck("Course", { config: { adaptiveChallenge: true, levels: LEVELS.map((tag) => ({ tag })), levelMix: 0.5, burySiblings: false } });
  const levelOf = (item: string) => LEVELS[Math.floor((Number(item.slice(1)) - 1) / 3)];
  const news = () => e.queue({ deck: "Course" }).news.map((c) => levelOf(c.item_id));
  assert.deepEqual([...new Set(news())], ["level::1"]);
  // Level 1 becomes stable on both faces: level 2 opens and is mixed in; level 3 still waits.
  e.db.run("UPDATE cards SET state = 2, stability = 30, last_review = ? WHERE item_id IN ('w1', 'w2', 'w3')", new Date().toISOString());
  const after = news();
  assert.ok(after.includes("level::2") && !after.includes("level::3"), after.join(","));
  const s = e.learnerSummary("Course");
  assert.equal(s.adaptive, true);
  if (s.adaptive) assert.equal(s.skills.find((x) => x.skill === "reading")?.level?.tag, "level::2");
  done();
});

test("levels: check cards wait until every card of their level has been seen and the level is ready to advance", async () => {
  const { e, done } = await setup({ perLevel: 5 });
  const sentences = [{ id: "a", de: "boss", difficulty: 0.5, requires: [] }];
  e.upsertItem({ id: "boss1", type: "ctx", deck: "Course::Unit", tags: ["level::1", "check::1"], fields: { word: "boss1", sentences } });
  e.upsertItem({ id: "boss2", type: "ctx", deck: "Course::Unit", tags: ["level::2", "check::2"], fields: { word: "boss2", sentences } });
  e.updateDeck("Course", {
    config: {
      adaptiveChallenge: true,
      levels: [{ tag: "level::1", check: "check::1" }, { tag: "level::2", check: "check::2" }, { tag: "level::3" }],
      levelAdvanceAt: 0.8,
      levelMix: 0.2,
      newPerDay: 20,
      newPerFace: { read: 2, listen: 2 },
      burySiblings: false,
    },
  });
  const items = () => e.queue({ deck: "Course" }).news.map((c) => `${c.item_id}:${c.face}`);
  assert.ok(!items().some((x) => x.startsWith("boss")), `no boss at the start: ${items().join(",")}`);
  // 4 of 5 cards stable (80% = levelAdvanceAt), but w5 is still unseen: boss1 must still wait.
  const now = new Date().toISOString();
  e.db.run("UPDATE cards SET state = 2, stability = 30, last_review = ? WHERE item_id IN ('w1', 'w2', 'w3', 'w4')", now);
  assert.ok(!items().some((x) => x.startsWith("boss1")), `boss1 waits while w5 is unseen: ${items().join(",")}`);
  assert.ok(!items().some((x) => x.startsWith("boss2")), `boss2 waits even while level 2 mixes in: ${items().join(",")}`);
  // Once w5 has been seen on reading (still learning, not stable), boss1:read unlocks; boss1:listen still waits for w5:listen.
  e.db.run("UPDATE cards SET state = 1, last_review = ? WHERE item_id = 'w5' AND face = 'read'", now);
  assert.ok(items().includes("boss1:read"), `boss1:read opens once level 1 reading is all seen and 80% stable: ${items().join(",")}`);
  assert.ok(!items().includes("boss1:listen"), `boss1:listen still waits for unseen w5:listen: ${items().join(",")}`);
  // If level 1 is all seen on listen too, but under 80% stable, boss1:listen still waits.
  e.db.run("UPDATE cards SET stability = 5 WHERE item_id = 'w4' AND face = 'listen'");
  e.db.run("UPDATE cards SET state = 1, last_review = ? WHERE item_id = 'w5' AND face = 'listen'", now);
  assert.ok(!items().includes("boss1:listen"), `boss1:listen waits below levelAdvanceAt: ${items().join(",")}`);
  // Even with a boss-only face and leadFaces + newPerFace, the check stays gated while stages remain unseen.
  e.saveType({
    id: "game",
    name: "Game",
    faces: ["learn", "write", "read"],
    facesWhen: 'return fields.boss ? ["write", "read"] : ["learn", "read"];',
    leadFaces: ["learn"],
    skills: { learn: "writing", write: "writing", read: "reading" },
    fields: [{ name: "boss", kind: "boolean" as const }],
    template: { html: "x" },
    grader: { kind: "self" as const },
  });
  e.upsertItem({ id: "g1", type: "game", deck: "Game", tags: ["level::1"], fields: { boss: false } });
  e.upsertItem({ id: "g2", type: "game", deck: "Game", tags: ["level::1"], fields: { boss: false } });
  e.upsertItem({ id: "gboss", type: "game", deck: "Game", tags: ["level::1", "check::1"], fields: { boss: true } });
  e.updateDeck("Game", {
    config: {
      adaptiveChallenge: true,
      levels: [{ tag: "level::1", check: "check::1" }],
      levelAdvanceAt: 0.5,
      newPerDay: 8,
      newPerFace: { learn: 1, write: 1, read: 1 },
      burySiblings: false,
    },
  });
  const gameNews = () => e.queue({ deck: "Game" }).news.map((c) => `${c.item_id}:${c.face}`);
  assert.deepEqual(gameNews(), ["g1:learn"], "boss does not leak into day 1 through an unused face or leadFaces");
  done();
});

test("placement finds the level with real reviews; earlier cards become quick checks that suggest Easy", async () => {
  const { e, done } = await setup({ perLevel: 10 });
  e.updateDeck("Course", { config: { adaptiveChallenge: true, levels: LEVELS.map((tag) => ({ tag })), burySiblings: false } });
  const level = (item: string) => Math.floor((Number(item.slice(1)) - 1) / 10);
  let probes = 0;
  for (let i = 0; i < 40; i++) {
    const { card } = e.next({ deck: "Course", placement: true });
    if (!card) break;
    assert.equal(card.placement, "1", "an unnamed session");
    probes++;
    // Knows levels 1 and 2, not 3.
    const r = await e.submit(card.cardId, card.seed, level(card.itemId) < 2 ? card.itemId : "?", { asOf: card.asOf, placement: true });
    assert.equal(r.grade.adaptive?.placement, "1");
    e.rate(card.cardId, r.grade.suggested!, { attemptId: r.attemptId! });
  }
  assert.ok(probes >= 4 && probes < 40, `${probes} probes`);
  const s = e.learnerSummary("Course");
  assert.ok(s.adaptive);
  if (s.adaptive) for (const k of s.skills) assert.equal(k.placement?.frontier, "level::3", JSON.stringify(k));

  // Untested level 1 and 2 cards are quick checks, ahead of new cards and on top of newPerDay.
  e.updateDeck("Course", { config: { adaptiveChallenge: true, levels: LEVELS.map((tag) => ({ tag })), burySiblings: false, newPerDay: 1 } });
  const q = e.queue({ deck: "Course" }).news;
  const quick = q.filter((c) => level(c.item_id) < 2);
  assert.ok(quick.length > 1, "more quick checks than the one new card a day");
  const c = e.present(quick[0].id, 2);
  assert.equal(c.quickCheck, true);
  assert.equal(c.view.quick, true);
  const r = await e.submit(c.cardId, c.seed, c.itemId, { asOf: c.asOf });
  assert.equal(r.grade.suggested, 4, "known on first sight: Easy");

  // A new session redoes the placement from scratch, and the latest session is the one that counts.
  assert.equal(e.next({ deck: "Course", placement: true }).card, null, "the first session is done");
  let redo = 0;
  for (let i = 0; i < 40; i++) {
    const { card } = e.next({ deck: "Course", placement: "again" });
    if (!card) break;
    assert.equal(card.placement, "again");
    redo++;
    const rr = await e.submit(card.cardId, card.seed, "?", { asOf: card.asOf, placement: card.placement });
    e.rate(card.cardId, 1, { attemptId: rr.attemptId! });
  }
  assert.ok(redo >= 3, `${redo} probes in the second session`);
  const s2 = e.learnerSummary("Course");
  if (s2.adaptive) for (const k of s2.skills) assert.equal(k.placement?.frontier, "level::1", JSON.stringify(k));
  done();
});

test("a placement vouches for the cards it passed until one is missed; missing many lowers it", async () => {
  const { e, done } = await setup({ perLevel: 20 });
  e.updateDeck("Course", { config: { adaptiveChallenge: true, levels: LEVELS.map((tag) => ({ tag })), burySiblings: false, quickChecksPerDay: 100 } });
  const level = (item: string) => Math.floor((Number(item.slice(1)) - 1) / 20);
  for (let i = 0; i < 60; i++) {
    const { card } = e.next({ deck: "Course", placement: "p" });
    if (!card) break;
    const r = await e.submit(card.cardId, card.seed, level(card.itemId) < 2 ? card.itemId : "?", { asOf: card.asOf, placement: card.placement });
    e.rate(card.cardId, r.grade.suggested!, { attemptId: r.attemptId! });
  }
  const fresh = e.db.all<{ id: string }>("SELECT id FROM items i WHERE NOT EXISTS (SELECT 1 FROM reviews r JOIN cards c ON c.id = r.card_id WHERE c.item_id = i.id) ORDER BY ord").map((r) => r.id);
  const known = () => e.adaptContext(cardOf(e, "w1"), new Date().toISOString())!.known;
  const k = known();
  assert.ok(fresh.some((id) => level(id) < 2) && fresh.filter((id) => level(id) < 2).every((id) => k.has(id)), "untested items in passed levels count as known");
  assert.ok(fresh.filter((id) => level(id) === 2).every((id) => !k.has(id)));
  const s = e.learnerSummary("Course");
  assert.ok(s.adaptive && s.known.assumed > 0, JSON.stringify(s));

  const miss = async (item: string) => {
    const c = e.present(cardOf(e, item), 1);
    assert.equal(c.quickCheck, true, item);
    const r = await e.submit(c.cardId, c.seed, "?", { asOf: c.asOf });
    e.rate(c.cardId, 1, { attemptId: r.attemptId! });
  };
  const level1 = fresh.filter((id) => level(id) === 0);
  assert.ok(level1.length >= 11, `${level1.length} untested level 1 items`);
  await miss(level1[0]);
  assert.ok(!known().has(level1[0]), "missed: no longer assumed known");
  assert.ok(known().has(level1[1]));

  // Nine more misses in level 1: the reading placement drops to level 1, and its cards are taught, not checked.
  for (const id of level1.slice(1, 10)) await miss(id);
  const s2 = e.learnerSummary("Course");
  assert.ok(s2.adaptive);
  if (s2.adaptive) {
    const reading = s2.skills.find((x) => x.skill === "reading")!.placement!;
    assert.deepEqual([reading.frontier, reading.revised, reading.checks], ["level::1", true, { done: 10, passed: 0 }]);
    assert.equal(s2.skills.find((x) => x.skill === "listening")!.placement!.frontier, "level::3", "listening has its own placement");
  }
  assert.ok(!e.present(cardOf(e, level1[10]), 1).quickCheck, "no longer a quick check");
  done();
});

test("quick checks mix in with the new cards, so both run out together", async () => {
  assert.equal(interleave(["q1", "q2", "q3", "q4"], ["n1", "n2"]).join(" "), "q1 n1 q2 q3 n2 q4");
  assert.equal(interleave(["q1", "q2"], ["n1", "n2"], 2, 0).join(" "), "n1 q1 n2 q2", "counts what each pile did already");
  // The queue is rebuilt after every answer: answering the first card each time keeps the same order.
  const qs = ["q1", "q2", "q3", "q4", "q5", "q6", "q7"], ns = ["n1", "n2", "n3"];
  let a = qs, b = ns, doneA = 0, doneB = 0;
  const shown: string[] = [];
  while (a.length || b.length) {
    const next = interleave(a, b, doneA, doneB)[0];
    shown.push(next);
    if (next === a[0]) (a = a.slice(1)), doneA++;
    else (b = b.slice(1)), doneB++;
  }
  assert.deepEqual(shown, interleave(qs, ns));

  const { e, done } = await setup({ perLevel: 20 });
  e.updateDeck("Course", { config: { adaptiveChallenge: true, levels: LEVELS.map((tag) => ({ tag })), burySiblings: false, newPerDay: 200 } });
  const level = (item: string) => Math.floor((Number(item.slice(1)) - 1) / 20);
  for (let i = 0; i < 60; i++) {
    const { card } = e.next({ deck: "Course", placement: "p" });
    if (!card) break;
    const r = await e.submit(card.cardId, card.seed, level(card.itemId) < 2 ? card.itemId : "?", { asOf: card.asOf, placement: card.placement });
    e.rate(card.cardId, r.grade.suggested!, { attemptId: r.attemptId! });
  }
  const first = e.queue({ deck: "Course" }).news.slice(0, 6).map((c) => !!e.present(c.id, 1).quickCheck);
  assert.ok(first.includes(true) && first.includes(false), JSON.stringify(first));
  done();
});

test("pack check runs prepare without a learner and with sample learners", async () => {
  await initSandbox();
  const fragile = { ...CONTEXT_TYPE, id: "fragile", prepare: "const t = learner.target; return { view: { t }, key: {} };" };
  const pack = { etude: "pack/1", types: [fragile, CONTEXT_TYPE], items: [
    { id: "f1", type: "fragile", deck: "D", fields: { word: "x", sentences: [{ id: "a", de: "a" }] } },
    { id: "c1", type: "ctx", deck: "D", fields: { word: "x", sentences: [{ id: "a", de: "a", requires: ["elsewhere"] }] } },
  ] };
  const r = checkPack(pack);
  assert.ok(r.errors.some((m) => m.includes("f1") && m.includes("without a learner")), r.errors.join("\n"));
  assert.ok(!r.errors.some((m) => m.includes("c1")), r.errors.join("\n"));
  assert.ok(r.warnings.some((m) => m.includes("c1") && m.includes("elsewhere")), r.warnings.join("\n"));
  const brokenGen = { etude: "pack/1", items: [{ id: "g", type: "basic", deck: "D", fields: { front: "f", back: "b", generator: "if (learner) throw new Error('boom'); return { front: String(rng.int(1, 99)) };" } }] };
  assert.ok(checkPack(brokenGen, "p", { seeds: 20 }).errors.some((m) => m.includes("generator fails for")));
});

test("adaptive pace sets the day's new-card limit within its bounds", async () => {
  const { e, done } = await setup({ levels: false, perLevel: 10 });
  e.updateDeck("Course", { config: { adaptivePace: true, newPerDay: 40, newPerDayMin: 2, newPerDayMax: 6, burySiblings: false } });
  // No week of answers yet: the configured limit, clamped to the bounds.
  assert.equal(e.queue({ deck: "Course" }).news.length, 6);
  const s = e.learnerSummary("Course");
  assert.ok(s.adaptive && s.pace?.value === 6 && /not enough/.test(s.pace.reason));
  e.updateDeck("Course", { config: { newPerDay: 40 } });
  assert.equal(e.queue({ deck: "Course" }).news.length, 40, "off again: newPerDay as set");
  done();
});

test("an adaptive deck's limits count the whole deck's answers, whichever subdeck is open", async () => {
  const { e, done } = await setup({ levels: false, perLevel: 10 });
  for (let n = 31; n <= 40; n++) e.upsertItem({ id: `w${n}`, type: "ctx", deck: "Course::Other", tags: [], fields: { word: `w${n}`, sentences: [{ id: "easy", de: `easy ${n}`, difficulty: 0.1, requires: [] }] } });
  const limits = { newPerDay: 4, newPerFace: { listen: 1 }, burySiblings: false };
  e.updateDeck("Course", { config: limits });
  for (let i = 0; i < 4; i++) {
    const { card } = e.next({ deck: "Course::Unit" });
    const r = await e.submit(card!.cardId, card!.seed, card!.itemId, { asOf: card!.asOf });
    e.rate(card!.cardId, 3, { attemptId: r.attemptId! });
  }
  assert.equal(e.queue({ deck: "Course::Other" }).news.length, 4, "not adaptive: each deck counts its own");
  e.updateDeck("Course", { config: { ...limits, adaptiveChallenge: true } });
  assert.equal(e.queue({ deck: "Course" }).news.length, 0);
  assert.equal(e.queue({ deck: "Course::Other" }).news.length, 0, "used up in another subdeck");
  e.updateDeck("Course", { config: { ...limits, adaptiveChallenge: true, newPerDay: 6 } });
  const other = e.queue({ deck: "Course::Other" }).news;
  assert.deepEqual(other.map((c) => c.face), ["read", "read"], "the one listen card for today came up elsewhere");
  done();
});

test("the pace counts the new cards taught, not placement probes or quick checks", async () => {
  const { e, done } = await setup({ levels: false, perLevel: 10 });
  e.updateDeck("Course", { config: { adaptivePace: true, newPerDay: 10, newPerDayMin: 1, newPerDayMax: 40, minutesPerDay: 60 } });
  const cards = e.db.all<{ id: number }>("SELECT id FROM cards ORDER BY id").map((r) => r.id);
  const day = e.dayStart().getTime();
  const at = (days: number, i: number) => new Date(day - days * 86400_000 + 3600_000 + i * 1000).toISOString();
  let n = 0;
  const answer = (card: number, ts: string, state: number, rating: number, adaptive: object) => {
    n++;
    e.db.run("INSERT INTO attempts (id, card_id, ts, seed, view, answer, grade, review_id) VALUES (?, ?, ?, 1, '{}', '\"a\"', ?, ?)", n, card, ts, JSON.stringify({ score: rating > 1 ? 1 : 0, adaptive: { asOf: ts, skill: "reading", ...adaptive } }), n);
    e.db.run("INSERT INTO reviews (id, card_id, attempt_id, ts, rating, state, card_before, due_after, duration_ms) VALUES (?, ?, ?, ?, ?, ?, ?, ?, 10000)", n, card, n, ts, rating, state, JSON.stringify({ stability: state ? 3 : 0 }), ts);
  };
  // Two days ago: 6 cards taught, 4 placement probes and 20 quick checks.
  cards.slice(0, 6).forEach((c, i) => answer(c, at(2, i), 0, 3, { goal: "teach" }));
  cards.slice(6, 10).forEach((c, i) => answer(c, at(2, 10 + i), 0, 3, { goal: "measure", placement: "p" }));
  cards.slice(10, 30).forEach((c, i) => answer(c, at(2, 20 + i), 0, 3, { goal: "measure", quickCheck: true }));
  // Yesterday: 20 reviews of the taught cards, 18 of them passed, and 20 of the checked ones, all passed.
  for (let i = 0; i < 20; i++) answer(cards[i % 6], at(1, i), 2, i < 18 ? 3 : 1, { goal: "measure" });
  for (let i = 0; i < 20; i++) answer(cards[10 + i], at(1, 30 + i), 2, 3, { goal: "measure" });
  const s = e.learnerSummary("Course");
  assert.ok(s.adaptive && s.pace);
  assert.deepEqual([s.pace.youngRetention, s.pace.base, s.pace.value], [0.9, 3, 3], JSON.stringify(s.pace));
  done();
});

test("estimates over 50,000 attempts stay fast and are cached until something changes", async () => {
  const { e, done } = await setup({ levels: false, perLevel: 10 });
  e.updateDeck("Course", { config: { adaptiveChallenge: true } });
  const cards = e.db.all<{ id: number }>("SELECT id FROM cards").map((r) => r.id);
  const t0 = Date.parse("2026-01-01T00:00:00Z");
  e.db.run("BEGIN");
  for (let i = 0; i < 50_000; i++) {
    const grade = JSON.stringify({ score: i % 7 ? 1 : 0, verdict: "correct", suggested: 3, grader: { kind: "script" }, adaptive: { asOf: "x", skill: "reading", variant: i % 2 ? "easy" : "hard" } });
    e.db.run("INSERT INTO attempts (card_id, ts, seed, view, answer, grade, review_id) VALUES (?, ?, 1, '{}', '\"a\"', ?, ?)", cards[i % cards.length], new Date(t0 + i * 60_000).toISOString(), grade, i + 1);
  }
  e.db.run("COMMIT");
  let t = performance.now();
  const c = e.present(cards[0], 1);
  const first = performance.now() - t;
  t = performance.now();
  e.present(cards[1], 1);
  const cached = performance.now() - t;
  assert.ok(c.view.hasLearner);
  assert.ok(first < 3000, `first estimate took ${Math.round(first)} ms`);
  assert.ok(cached < 100, `a cached one took ${Math.round(cached)} ms`);
  done();
});

test("undo and bury discard the graded answer, and only rated answers count", async () => {
  const { e, done } = await setup({ levels: false });
  e.updateDeck("Course", { config: { adaptiveChallenge: true } });
  const answers = () => (e.learnerSummary("Course") as any).skills.find((k: any) => k.skill === "reading").answers;
  const attempts = (item: string) => e.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM attempts WHERE card_id = ?", cardOf(e, item))!.n;
  const answer = async (item: string) => {
    const c = e.present(cardOf(e, item), 1);
    return (await e.submit(c.cardId, c.seed, "wrong", { asOf: c.asOf })).attemptId!;
  };
  await answer("w1");
  assert.equal(answers(), 0, "answered but not rated yet");
  e.setBuried([cardOf(e, "w1")]);
  assert.equal(attempts("w1"), 0, "burying instead of rating discards the answer");
  // A card in review, so its answer measures memory (a new card's first showing teaches and isn't counted).
  e.db.run("UPDATE cards SET state = 2, stability = 10, difficulty = 5, last_review = ?, reps = 1 WHERE id = ?", new Date(Date.now() - 5 * 86400_000).toISOString(), cardOf(e, "w2"));
  const id = await answer("w2");
  e.rate(cardOf(e, "w2"), 1, { attemptId: id });
  assert.equal(answers(), 1);
  e.setBuried([cardOf(e, "w2")]);
  assert.equal(attempts("w2"), 1, "a rated answer survives a later bury");
  e.undo();
  assert.equal(attempts("w2"), 0, "undo discards the review and its answer");
  assert.equal(answers(), 0);
  assert.equal(e.db.get<{ state: number }>("SELECT state FROM cards WHERE id = ?", cardOf(e, "w2"))!.state, 2, "back in review, as before");
  done();
});

test("goals: a first showing teaches, reviews and placement measure, drill decks practise the rest", async () => {
  const { e, done } = await setup({ levels: false });
  e.updateDeck("Course", { config: { adaptiveChallenge: true } });
  const ctx = (item: string, opts = {}) => e.adaptContext(cardOf(e, item), new Date().toISOString(), opts)!;
  assert.equal(ctx("w1").learner.goal, "teach", "new card");
  assert.equal(ctx("w1", { placement: "p" }).learner.goal, "measure", "placement probe");
  const c = e.present(cardOf(e, "w1"), 1);
  const r = await e.submit(c.cardId, c.seed, "nope", { asOf: c.asOf });
  e.rate(c.cardId, 1, { attemptId: r.attemptId! });
  assert.equal(r.grade.adaptive?.goal, "teach");
  const reading = () => (e.learnerSummary("Course") as any).skills.find((k: any) => k.skill === "reading").answers;
  assert.equal(reading(), 0, "teaching answers don't feed the skill estimates");
  // Unless rated Easy: the learner already knew the word.
  const k = e.present(cardOf(e, "w4"), 1);
  const rk = await e.submit(k.cardId, k.seed, "w4", { asOf: k.asOf });
  e.rate(k.cardId, 4, { attemptId: rk.attemptId! });
  assert.equal(reading(), 1, "a first showing rated Easy counts");
  assert.equal(ctx("w1").learner.goal, "measure", "learning");
  // Variants carry their offset from the item's usual difficulty.
  const f = e.prepare("w2", "read", 1, ctx("w2")).fields.sentences as any[];
  assert.ok(f[0]._offset < 0 && f[1]._offset > 0, JSON.stringify(f.map((x) => x._offset)));
  e.updateDeck("Course", { config: { adaptiveChallenge: true, scheduler: "drill" } });
  assert.equal(ctx("w3").learner.goal, "practice", "no memory model");
  assert.equal(ctx("w3", { placement: "p" }).learner.goal, "measure", "a placement probe measures on a drill too");
  assert.equal(ctx("w3").learner.target, 0.9, "the target follows the desired retention");
  done();
});


// A skill drill: the answer is the score, so a test sets each run's result directly.
const SKILL_TYPE = {
  id: "skill",
  name: "Skill",
  fields: [{ name: "task", kind: "text" as const }],
  template: { html: "{{task}}" },
  grader: { kind: "script" as const, code: "return { score: Number(answer) };" },
};

/** `runs` answers per card with these scores, one day apart, ending yesterday. */
async function practise(e: Etude, cards: number[], scores: number[]) {
  const day = e.dayStart().getTime();
  for (const [k, score] of scores.entries())
    for (const [i, id] of cards.entries()) {
      const s = await e.submit(id, k, score);
      e.rate(id, 0, { attemptId: s.attemptId, at: new Date(day - (scores.length - k) * 86400_000 + 3600_000 + i * 1000) });
    }
}

async function drillSetup(t: { after(fn: () => void): void }, config: Record<string, unknown>, typeScheduler = false, type: { passAt?: number } = {}) {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-adaptive-drill-"));
  const e = await Etude.open(join(dir, "etude.db"));
  t.after(() => (e.close(), rmSync(dir, { recursive: true, force: true })));
  e.saveType({ ...SKILL_TYPE, ...(typeScheduler ? { scheduler: "drill" } : {}), ...type });
  for (let n = 1; n <= 30; n++) e.upsertItem({ id: `s${n}`, type: "skill", deck: "Drills::Set", tags: [n <= 20 ? "level::1" : "level::2"], fields: { task: `t${n}` } });
  e.updateDeck("Drills", { config: { adaptivePace: true, newPerDay: 10, newPerDayMin: 1, newPerDayMax: 40, minutesPerDay: 60, levels: [{ tag: "level::1" }, { tag: "level::2" }], ...config } });
  const level1 = e.db.all("SELECT c.id FROM cards c JOIN items i ON i.id = c.item_id WHERE i.tags LIKE '%level::1%' ORDER BY c.id").map((r) => r.id as number);
  return { e, level1 };
}

test("on a drill, runs at the target count as held: the pace keeps up and the next level opens", async (t) => {
  const { e, level1 } = await drillSetup(t, { scheduler: "drill", schedulerOptions: { perDay: 0 } });
  await practise(e, level1, [1, 1, 1, 1, 1]);
  const s = e.learnerSummary("Drills");
  assert.ok(s.adaptive && s.pace && s.skills[0].level);
  // Runs 2 and 3 of each card are young (not held yet); from the fourth on the card is held.
  assert.equal(s.pace.youngRetention, 1, JSON.stringify(s.pace));
  assert.match(s.pace.reason, /holding well/);
  assert.equal(s.skills[0].level.tag, "level::2", "level 1 is held");
  assert.equal(s.known.items, 20);
});

test("on a drill, runs below the target are misses: the pace slows and the level waits", async (t) => {
  const { e, level1 } = await drillSetup(t, { scheduler: "drill", schedulerOptions: { perDay: 0 } });
  await practise(e, level1, [0.5, 0.5, 0.5, 0.5, 0.5]);
  const s = e.learnerSummary("Drills");
  assert.ok(s.adaptive && s.pace && s.skills[0].level);
  assert.equal(s.pace.youngRetention, 0);
  assert.equal(s.skills[0].level.tag, "level::1");
  assert.equal(s.skills[0].level.progress, 0);
  assert.equal(s.known.items, 0);
});

test("in an FSRS deck, a type's drill cards count by their scores, not as unrated misses", async (t) => {
  const { e, level1 } = await drillSetup(t, {}, true);
  assert.equal(e.configFor("Drills").scheduler, "fsrs");
  await practise(e, level1, [1, 1, 0.95, 1, 1]);
  const s = e.learnerSummary("Drills");
  assert.ok(s.adaptive && s.pace && s.skills[0].level);
  assert.equal(s.pace.youngRetention, 1);
  assert.equal(s.skills[0].level.tag, "level::2");
  // A miss takes the card off known and held again; 19 of 20 held still clears level 1.
  await practise(e, [level1[0]], [0.2]);
  const after = e.learnerSummary("Drills");
  assert.ok(after.adaptive);
  assert.equal(after.known.items, 19);
  assert.equal(after.skills[0].level!.tag, "level::2");
});

/** A placement session on the drill deck: level 1 runs score `known`, level 2 runs `unknown`. Returns each probe's goal. */
async function place(e: Etude, session: string, known: number, unknown: number) {
  const goals: (string | undefined)[] = [];
  for (let i = 0; i < 30; i++) {
    const { card } = e.next({ deck: "Drills", placement: session });
    if (!card) break;
    const r = await e.submit(card.cardId, card.seed, Number(card.itemId.slice(1)) <= 20 ? known : unknown, { asOf: card.asOf, placement: card.placement });
    goals.push(r.grade.adaptive?.goal);
    e.rate(card.cardId, 0, { attemptId: r.attemptId! });
  }
  return goals;
}

test("on a drill, placement probes and quick checks measure; the other runs practise", async (t) => {
  const { e, level1 } = await drillSetup(t, { scheduler: "drill", schedulerOptions: { perDay: 0 }, adaptiveChallenge: true });
  const goals = await place(e, "p", 1, 0);
  assert.ok(goals.length >= 6 && goals.every((g) => g === "measure"), JSON.stringify(goals));
  const s = e.learnerSummary("Drills");
  assert.ok(s.adaptive);
  assert.equal(s.skills[0].placement?.frontier, "level::2", JSON.stringify(s.skills[0]));
  const fresh = level1.find((id) => e.db.get<{ state: number }>("SELECT state FROM cards WHERE id = ?", id)!.state === 0)!;
  const c = e.present(fresh, 1);
  assert.equal(c.quickCheck, true);
  const r = await e.submit(c.cardId, c.seed, 1, { asOf: c.asOf });
  assert.equal(r.grade.adaptive?.goal, "measure", "a quick check");
  e.rate(c.cardId, 0, { attemptId: r.attemptId! });
  assert.equal(e.adaptContext(fresh, new Date().toISOString())!.learner.goal, "practice", "its next run practises");
});

test("a type's passAt decides what passed, and the estimates count passes", async (t) => {
  assert.deepEqual(validateType({ ...SKILL_TYPE, passAt: 0.8 }), []);
  for (const bad of [0, 1.2, "0.8"]) assert.ok(validateType({ ...SKILL_TYPE, passAt: bad as never }).some((m) => m.includes("passAt")), String(bad));
  // Runs of 0.85: under the deck's target (0.9), over the type's pass mark (0.8).
  const { e, level1 } = await drillSetup(t, { scheduler: "drill", schedulerOptions: { perDay: 0 } }, false, { passAt: 0.8 });
  await practise(e, level1, [0.85, 0.85, 0.85, 0.85, 0.85]);
  const s = e.learnerSummary("Drills");
  assert.ok(s.adaptive && s.pace && s.skills[0].level);
  assert.equal(s.skills[0].success, 1, "every run passed, whatever its exact score");
  assert.equal(s.known.items, 20);
  assert.equal(s.skills[0].level.tag, "level::2", "level 1 is held");
  assert.equal(s.pace.youngRetention, 1);
  // Without the pass mark the same runs fall short of the target, and the estimates follow the scores.
  e.saveType(SKILL_TYPE);
  const plain = e.learnerSummary("Drills");
  assert.ok(plain.adaptive);
  assert.equal(plain.known.items, 0);
  assert.equal(plain.skills[0].success, 0.85);
});

test("with a pass mark, a placement band passes only on probes that pass", async (t) => {
  // Probes of 0.85 average above the placement's 0.8, but each one falls under the type's 0.9.
  const { e } = await drillSetup(t, { scheduler: "drill", schedulerOptions: { perDay: 0 } }, false, { passAt: 0.9 });
  await place(e, "p", 0.85, 0.85);
  const s = e.learnerSummary("Drills");
  assert.ok(s.adaptive);
  assert.equal(s.skills[0].placement?.frontier, "level::1", JSON.stringify(s.skills[0]));
});

test("on a drill, the pace holds young runs to the target success, not the desired retention", async (t) => {
  const { e, level1 } = await drillSetup(t, { scheduler: "drill", schedulerOptions: { perDay: 0 }, targetSuccess: 0.8 });
  // Four in five young runs pass: on the target, though under the desired retention (0.9).
  await practise(e, level1, [1, 1, 0.5, 1, 1, 1]);
  const s = e.learnerSummary("Drills");
  assert.ok(s.adaptive && s.pace);
  assert.equal(s.pace.youngRetention, 0.8);
  assert.match(s.pace.reason, /holding as planned/);
});
