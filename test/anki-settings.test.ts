import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DEFAULT_SETTINGS, Etude, EtudeError } from "../src/core/engine.ts";
import { DEFAULT_PRESET } from "../src/core/model.ts";
import { pickBalancedInterval, studyDayKey, studyDayStart, validateConfig } from "../src/core/scheduler.ts";
import { AGENT_SETTINGS, agentSettingRefusal } from "../src/core/agent-guard.ts";
import { SCHEDULING, drain, receive, type Change } from "../src/core/sync/log.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { project, projectChanges } from "../src/core/sync/project.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";
import { draftOf, validate } from "../web/src/components/settings-model.ts";

function tempDir(prefix: string) {
  return mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), prefix));
}

function cli(dir: string) {
  return async (args: string[]) => {
    let out = "", err = "";
    const code = await run(args, {
      stdout: (s) => (out += s),
      stderr: (s) => (err += s),
      stdin: () => "",
      isTTY: false,
      env: { ETUDE_HOME: dir },
    });
    let json: any = null;
    try {
      json = JSON.parse(out);
    } catch {}
    return { code, out, err, json };
  };
}

function rng(seed: number) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

test("global scheduling defaults cascade through defaultPresetLayer with precedence deck > preset > parent > global settings", async (t) => {
  const dir = tempDir("etude-anki-cascade-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // Built-in defaults match DEFAULT_PRESET and DEFAULT_SETTINGS
  assert.equal(DEFAULT_PRESET.newOrder, "added");
  assert.equal(DEFAULT_PRESET.reviewOrder, "due");
  assert.equal(DEFAULT_PRESET.newCardsIgnoreReviewLimit, true);
  assert.equal(DEFAULT_PRESET.todayLimits, null);
  assert.equal(DEFAULT_PRESET.leechThreshold, 8);
  assert.equal(DEFAULT_PRESET.leechAction, "tag");
  assert.equal(DEFAULT_PRESET.maxAnswerSeconds, 60);
  assert.equal(DEFAULT_PRESET.audioAutoplay, true);
  assert.equal(DEFAULT_PRESET.optimizeIgnoreBefore, null);
  assert.equal(DEFAULT_PRESET.easyDays, null);
  assert.equal(DEFAULT_PRESET.enableLoadBalance, false);

  assert.equal(DEFAULT_SETTINGS.showButtonIntervals, true);
  assert.equal(DEFAULT_SETTINGS.showRemainingCount, true);
  assert.equal(DEFAULT_SETTINGS.showCardTimer, false);
  assert.equal(DEFAULT_SETTINGS.spaceAnswersCard, true);
  assert.equal(DEFAULT_SETTINGS.audioInterruptOnAnswer, true);
  assert.equal(DEFAULT_SETTINGS.minimalReviewChrome, false);
  assert.equal(DEFAULT_SETTINGS.reduceMotion, "system");

  // Update all 13 new collection-wide scheduling defaults + global UX preferences
  e.updateSettings({
    desiredRetention: 0.87,
    learningSteps: ["2m", "15m"],
    relearningSteps: ["15m", "1h"],
    newOrder: "added-desc",
    reviewOrder: "retrievability-desc",
    newMix: "last",
    burySiblings: false,
    buryReviewSiblings: true,
    newCardsIgnoreReviewLimit: false,
    leechThreshold: 6,
    leechAction: "suspend",
    maxAnswerSeconds: 90,
    audioAutoplay: false,
    showButtonIntervals: false,
    showRemainingCount: false,
    showCardTimer: true,
    spaceAnswersCard: false,
    audioInterruptOnAnswer: false,
    minimalReviewChrome: true,
    reduceMotion: "on",
  });

  const dp = e.defaultPreset();
  assert.equal(dp.desiredRetention, 0.87);
  assert.deepEqual(dp.learningSteps, ["2m", "15m"]);
  assert.deepEqual(dp.relearningSteps, ["15m", "1h"]);
  assert.equal(dp.newOrder, "added-desc");
  assert.equal(dp.reviewOrder, "retrievability-desc");
  assert.equal(dp.newMix, "last");
  assert.equal(dp.burySiblings, false);
  assert.equal(dp.buryReviewSiblings, true);
  assert.equal(dp.newCardsIgnoreReviewLimit, false);
  assert.equal(dp.leechThreshold, 6);
  assert.equal(dp.leechAction, "suspend");
  assert.equal(dp.maxAnswerSeconds, 90);
  assert.equal(dp.audioAutoplay, false);

  e.ensureDeck("Parent");
  e.ensureDeck("Parent::Child");
  e.savePreset({
    id: "custom",
    name: "Custom",
    config: { desiredRetention: 0.92, leechThreshold: 5, audioAutoplay: true },
  });

  // Plain inheritance from global settings
  const plain = e.configFor("Parent::Child");
  assert.equal(plain.desiredRetention, 0.87);
  assert.equal(plain.leechThreshold, 6);
  assert.equal(plain.leechAction, "suspend");
  assert.equal(plain.maxAnswerSeconds, 90);
  assert.equal(plain.audioAutoplay, false);

  // Parent deck overrides global settings
  e.updateDeck("Parent", { config: { desiredRetention: 0.85, maxAnswerSeconds: 45 } });
  assert.equal(e.configFor("Parent::Child").desiredRetention, 0.85);
  assert.equal(e.configFor("Parent::Child").maxAnswerSeconds, 45);
  assert.equal(e.configFor("Parent::Child").leechThreshold, 6);

  // Preset on child overrides parent for fields it sets, keeps parent's others
  e.updateDeck("Parent::Child", { presetId: "custom" });
  assert.equal(e.configFor("Parent::Child").desiredRetention, 0.92);
  assert.equal(e.configFor("Parent::Child").leechThreshold, 5);
  assert.equal(e.configFor("Parent::Child").audioAutoplay, true);
  assert.equal(e.configFor("Parent::Child").maxAnswerSeconds, 45);

  // Deck's own override wins over preset and parent
  e.updateDeck("Parent::Child", { config: { desiredRetention: 0.95, maxAnswerSeconds: 30 } });
  assert.equal(e.configFor("Parent::Child").desiredRetention, 0.95);
  assert.equal(e.configFor("Parent::Child").maxAnswerSeconds, 30);
  assert.equal(e.configFor("Parent::Child").leechThreshold, 5);

  // present() and HTTP API surface audioAutoplay and maxAnswerSeconds
  e.upsertItem({ id: "c1", deck: "Parent::Child", type: "basic", fields: { front: "Q", back: "A" } });
  const cardId = e.item("c1").cards[0].id;
  const presented = e.present(cardId);
  assert.equal(presented.audioAutoplay, true);
  assert.equal(presented.maxAnswerSeconds, 30);

  const app = createApp(e);
  const apiCard = await (await app.request(`/api/study/card/${cardId}`)).json();
  assert.equal(apiCard.audioAutoplay, true);
  assert.equal(apiCard.maxAnswerSeconds, 30);

  const apiDefaults = await (await app.request("/api/defaults")).json();
  assert.equal(apiDefaults.desiredRetention, 0.87);
  assert.equal(apiDefaults.leechAction, "suspend");
});

test("newOrder added-desc and reviewOrder retrievability-desc sort queues properly (script cards still after FSRS)", async (t) => {
  const dir = tempDir("etude-anki-order-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  e.ensureDeck("Order");
  for (let i = 1; i <= 4; i++) {
    e.upsertItem({ id: `n${i}`, deck: "Order", type: "basic", fields: { front: `N${i}`, back: `A${i}` } });
  }
  assert.deepEqual(
    e.queue({ deck: "Order" }).news.map((c) => c.item_id),
    ["n1", "n2", "n3", "n4"],
  );
  e.updateDeck("Order", { config: { newOrder: "added-desc" } });
  assert.deepEqual(
    e.queue({ deck: "Order" }).news.map((c) => c.item_id),
    ["n4", "n3", "n2", "n1"],
  );

  // Build 3 FSRS review cards with distinct retrievabilities + 1 script-scheduled card
  e.ensureDeck("Rev");
  e.ensureDeck("Rev::Script");
  e.updateDeck("Rev::Script", { config: { scheduler: "leitner" } });
  const nowMs = Date.now();
  const makeRev = (id: string, deck: string, daysAgo: number, rating: 3 | 4) => {
    e.upsertItem({ id, deck, type: "basic", fields: { front: id, back: id } });
    const cid = e.item(id).cards[0].id;
    e.rate(cid, rating, { at: new Date(nowMs - daysAgo * 86400_000) });
    e.setDue([cid], new Date(nowMs - 3600_000));
    return cid;
  };
  // High R: rated Easy (high stability) 1 day ago
  makeRev("highR", "Rev", 1, 4);
  // Medium R: rated Easy 8 days ago
  makeRev("midR", "Rev", 8, 4);
  // Low R: rated Easy 40 days ago (much lower retrievability)
  makeRev("lowR", "Rev", 40, 4);
  // Script card in subdeck
  makeRev("scriptCard", "Rev::Script", 2, 3);

  e.updateDeck("Rev", { config: { reviewOrder: "retrievability" } });
  assert.deepEqual(
    e.queue({ deck: "Rev" }).reviews.map((c) => c.item_id),
    ["lowR", "midR", "highR", "scriptCard"],
  );

  e.updateDeck("Rev", { config: { reviewOrder: "retrievability-desc" } });
  assert.deepEqual(
    e.queue({ deck: "Rev" }).reviews.map((c) => c.item_id),
    ["highR", "midR", "lowR", "scriptCard"],
  );
});

test("newCardsIgnoreReviewLimit=false caps new cards by remaining review budget", async (t) => {
  const dir = tempDir("etude-anki-budget-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  e.ensureDeck("Budget");
  for (let i = 0; i < 6; i++) {
    e.upsertItem({ id: `new-${i}`, deck: "Budget", type: "basic", fields: { front: `N${i}`, back: `A${i}` } });
  }
  const revIds: number[] = [];
  for (let i = 0; i < 4; i++) {
    e.upsertItem({ id: `rev-${i}`, deck: "Budget", type: "basic", fields: { front: `R${i}`, back: `A${i}` } });
    const cid = e.item(`rev-${i}`).cards[0].id;
    e.rate(cid, 4, { at: new Date(Date.now() - 5 * 86400_000) });
    e.setDue([cid], new Date(Date.now() - 3600_000));
    revIds.push(cid);
  }

  // With newCardsIgnoreReviewLimit=true (default), reviewsPerDay=5 & 4 due reviews still allows all 5 newPerDay
  e.updateDeck("Budget", { config: { newPerDay: 5, reviewsPerDay: 5, newCardsIgnoreReviewLimit: true } });
  assert.equal(e.counts({ deck: "Budget" }).review, 4);
  assert.equal(e.counts({ deck: "Budget" }).new, 5);

  // With newCardsIgnoreReviewLimit=false, remaining review budget = 5 - 0 - 4 = 1
  e.updateDeck("Budget", { config: { newPerDay: 5, reviewsPerDay: 5, newCardsIgnoreReviewLimit: false } });
  assert.equal(e.counts({ deck: "Budget" }).review, 4);
  assert.equal(e.counts({ deck: "Budget" }).new, 1);

  // Complete 1 review today: doneRevToday=1, remaining reviews=3 -> budget still 5 - 1 - 3 = 1
  e.rate(revIds[0], 3);
  assert.equal(e.counts({ deck: "Budget" }).review, 3);
  assert.equal(e.counts({ deck: "Budget" }).new, 1);

  // When review limit is completely full (reviewsPerDay=4, 1 done + 3 due), new cards drop to 0
  e.updateDeck("Budget", { config: { newPerDay: 5, reviewsPerDay: 4, newCardsIgnoreReviewLimit: false } });
  assert.equal(e.counts({ deck: "Budget" }).review, 3);
  assert.equal(e.counts({ deck: "Budget" }).new, 0);

  // Rating new cards decrements counts().new by 1 each time and hits 0 at the review-limit cap
  // reviewsPerDay=7, doneRevToday=1, due reviews=3 -> initial new cap = 7 - 1 - 3 - 0 = 3 (below newPerDay=5)
  e.updateDeck("Budget", { config: { newPerDay: 5, reviewsPerDay: 7, newCardsIgnoreReviewLimit: false } });
  assert.equal(e.counts({ deck: "Budget" }).new, 3);
  for (let expectedAfter = 2; expectedAfter >= 0; expectedAfter--) {
    const nextNew = e.queue({ deck: "Budget" }).news[0];
    assert.ok(nextNew, `expected a new card when ${expectedAfter + 1} remaining`);
    e.rate(nextNew.id, 3);
    assert.equal(e.counts({ deck: "Budget" }).new, expectedAfter);
  }
});

test("todayLimits applies only today, is never inherited by subdecks, and works via CLI --today", async (t) => {
  const dir = tempDir("etude-anki-today-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  e.ensureDeck("Spanish");
  e.ensureDeck("Spanish::Verbs");
  for (let i = 0; i < 10; i++) {
    e.upsertItem({ id: `sp-${i}`, deck: "Spanish", type: "basic", fields: { front: `Q${i}`, back: `A${i}` } });
    e.upsertItem({ id: `vb-${i}`, deck: "Spanish::Verbs", type: "basic", fields: { front: `VQ${i}`, back: `VA${i}` } });
  }
  e.updateDeck("Spanish", { config: { newPerDay: 2, reviewsPerDay: 20 } });
  assert.equal(e.counts({ deck: "Spanish" }).new, 2);
  assert.equal(e.counts({ deck: "Spanish::Verbs" }).new, 2);

  const todayStr = e.studyDay();
  e.updateDeck("Spanish", { config: { newPerDay: 2, reviewsPerDay: 20, todayLimits: { day: todayStr, newPerDay: 7, reviewsPerDay: null } } });
  // Active today on Spanish
  assert.equal(e.counts({ deck: "Spanish" }).new, 7);
  // Never inherited by subdeck Spanish::Verbs
  assert.equal(e.configFor("Spanish::Verbs").todayLimits, null);
  assert.equal(e.counts({ deck: "Spanish::Verbs" }).new, 2);

  // Ignored when todayLimits.day is a different study day
  e.updateDeck("Spanish", { config: { newPerDay: 2, reviewsPerDay: 20, todayLimits: { day: "2020-01-01", newPerDay: 9, reviewsPerDay: 9 } } });
  assert.equal(e.counts({ deck: "Spanish" }).new, 2);

  // CLI deck set --today and deck unset --today
  const cliDir = tempDir("etude-anki-today-cli-");
  t.after(() => rmSync(cliDir, { recursive: true, force: true }));
  const runCli = cli(cliDir);

  assert.equal((await runCli(["deck", "create", "French"])).code, 0);
  const setToday = await runCli(["deck", "set", "French", "--today", "newPerDay=40", "reviewsPerDay=300"]);
  assert.equal(setToday.code, 0, setToday.err);
  assert.equal(setToday.json.config.todayLimits.newPerDay, 40);
  assert.equal(setToday.json.config.todayLimits.reviewsPerDay, 300);
  assert.match(setToday.json.config.todayLimits.day, /^\d{4}-\d{2}-\d{2}$/);

  // Rejects non-limit keys with --today
  const badKey = await runCli(["deck", "set", "French", "--today", "desiredRetention=0.95"]);
  assert.notEqual(badKey.code, 0);

  // Rejects combining --today and --to-preset
  assert.equal((await runCli(["preset", "create", "fr"])).code, 0);
  assert.equal((await runCli(["deck", "preset", "French", "fr"])).code, 0);
  const badCombo = await runCli(["deck", "set", "French", "--today", "--to-preset", "newPerDay=10"]);
  assert.notEqual(badCombo.code, 0);

  // deck unset --today clears todayLimits
  const unsetToday = await runCli(["deck", "unset", "French", "--today"]);
  assert.equal(unsetToday.code, 0, unsetToday.err);
  assert.ok(unsetToday.json.removed.includes("todayLimits"));
  assert.equal(unsetToday.json.config.todayLimits, undefined);

  // preset set / preset create reject todayLimits as deck-only
  const badPresetSet = await runCli(["preset", "set", "fr", 'todayLimits={"day":"2026-12-09","newPerDay":5}']);
  assert.notEqual(badPresetSet.code, 0);
  assert.match(badPresetSet.err, /todayLimits is deck-only/);
  const badPresetCreate = await runCli(["preset", "create", "fr2", 'todayLimits={"day":"2026-12-09","newPerDay":5}']);
  assert.notEqual(badPresetCreate.code, 0);
  assert.match(badPresetCreate.err, /todayLimits is deck-only/);

  // Even if a preset row in DB contains todayLimits, configLayers strips it unconditionally (own or inherited)
  e.savePreset({ id: "sneaky", name: "Sneaky", config: { newPerDay: 3, todayLimits: { day: todayStr, newPerDay: 99 } } });
  e.ensureDeck("DirectPreset");
  e.updateDeck("DirectPreset", { presetId: "sneaky" });
  assert.equal(e.configFor("DirectPreset").todayLimits, null);
  assert.equal(e.configFor("DirectPreset").newPerDay, 3);
});

test("leech detection tags, optionally suspends, follows Anki repeat cadence, and respects threshold=0", async (t) => {
  const dir = tempDir("etude-anki-leech-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  e.ensureDeck("TagOnly");
  // Empty relearningSteps so lapsing stays in/returns to review cleanly or we graduate back to review
  e.updateDeck("TagOnly", { config: { leechThreshold: 4, leechAction: "tag", relearningSteps: [] } });
  e.upsertItem({ id: "L1", deck: "TagOnly", type: "basic", fields: { front: "Hard", back: "Card" } });
  const cid = e.item("L1").cards[0].id;

  // Graduate card to Review (state = 2)
  let ts = Date.UTC(2026, 0, 1, 12);
  e.rate(cid, 4, { at: new Date(ts) });
  assert.equal(e.db.get("SELECT state FROM cards WHERE id = ?", cid)!.state, 2);

  // Lapse 1, 2, 3: no leech yet
  for (let k = 1; k <= 3; k++) {
    ts += 86400_000;
    const r = e.rate(cid, 1, { at: new Date(ts) });
    assert.equal(r.leech, undefined, `lapse ${k} should not trigger`);
    // Ensure card is back in review state for next lapse
    e.db.run("UPDATE cards SET state = 2 WHERE id = ?", cid);
  }
  assert.ok(!e.item("L1").tags.includes("leech"));

  // Practice lapse must not trigger leech
  const prac = e.rate(cid, 1, { at: new Date(ts + 3600_000), practice: true });
  assert.equal(prac.leech, undefined);

  // Lapse 4: triggers leech (threshold=4, step=floor(4/2)=2)
  ts += 86400_000;
  const r4 = e.rate(cid, 1, { at: new Date(ts) });
  assert.deepEqual(r4.leech, { action: "tag", lapses: 4 });
  assert.ok(e.item("L1").tags.includes("leech"));
  assert.ok(e.db.get("SELECT 1 FROM item_tags WHERE item_id = 'L1' AND tag = 'leech'"));
  assert.equal(e.db.get("SELECT suspended FROM cards WHERE id = ?", cid)!.suspended, 0);

  // Lapse 5: does NOT trigger (5 - 4) % 2 !== 0
  e.db.run("UPDATE cards SET state = 2 WHERE id = ?", cid);
  ts += 86400_000;
  const r5 = e.rate(cid, 1, { at: new Date(ts) });
  assert.equal(r5.leech, undefined);

  // Lapse 6: triggers again (6 - 4) % 2 === 0, without duplicating tag
  e.db.run("UPDATE cards SET state = 2 WHERE id = ?", cid);
  ts += 86400_000;
  const r6 = e.rate(cid, 1, { at: new Date(ts) });
  assert.deepEqual(r6.leech, { action: "tag", lapses: 6 });
  assert.equal(e.item("L1").tags.filter((x) => x === "leech").length, 1);

  // leechAction = "suspend" suspends the card and tags it
  e.ensureDeck("SuspendLeech");
  e.updateDeck("SuspendLeech", { config: { leechThreshold: 2, leechAction: "suspend", relearningSteps: [] } });
  e.upsertItem({ id: "L2", deck: "SuspendLeech", type: "basic", fields: { front: "Q", back: "A" } });
  const cid2 = e.item("L2").cards[0].id;
  e.rate(cid2, 4, { at: new Date(ts) });
  e.rate(cid2, 1, { at: new Date(ts + 86400_000) });
  e.db.run("UPDATE cards SET state = 2 WHERE id = ?", cid2);
  const trig = e.rate(cid2, 1, { at: new Date(ts + 2 * 86400_000) });
  assert.deepEqual(trig.leech, { action: "suspend", lapses: 2 });
  assert.ok(e.item("L2").tags.includes("leech"));
  assert.equal(e.db.get("SELECT suspended FROM cards WHERE id = ?", cid2)!.suspended, 1);

  // Undoing the leech-suspending review restores BOTH lapses AND suspended === 0
  const undone = e.undo();
  assert.equal(undone?.cardId, cid2);
  const afterUndo = e.db.get("SELECT lapses, suspended FROM cards WHERE id = ?", cid2)!;
  assert.equal(afterUndo.lapses, 1);
  assert.equal(afterUndo.suspended, 0);

  // leechThreshold = 0 disables leech detection
  e.ensureDeck("NoLeech");
  e.updateDeck("NoLeech", { config: { leechThreshold: 0, leechAction: "suspend", relearningSteps: [] } });
  e.upsertItem({ id: "L3", deck: "NoLeech", type: "basic", fields: { front: "Q", back: "A" } });
  const cid3 = e.item("L3").cards[0].id;
  e.rate(cid3, 4, { at: new Date(ts) });
  for (let k = 1; k <= 5; k++) {
    const res = e.rate(cid3, 1, { at: new Date(ts + k * 86400_000) });
    assert.equal(res.leech, undefined);
    e.db.run("UPDATE cards SET state = 2 WHERE id = ?", cid3);
  }
  assert.ok(!e.item("L3").tags.includes("leech"));
  assert.equal(e.db.get("SELECT suspended FROM cards WHERE id = ?", cid3)!.suspended, 0);
});

test("maxAnswerSeconds clamps recorded reviews.duration_ms and 0 leaves it uncapped", async (t) => {
  const dir = tempDir("etude-anki-maxsec-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  e.ensureDeck("Timer");
  e.updateDeck("Timer", { config: { maxAnswerSeconds: 30 } });
  e.upsertItem({ id: "t1", deck: "Timer", type: "basic", fields: { front: "Q", back: "A" } });
  const cid = e.item("t1").cards[0].id;

  const r1 = e.rate(cid, 3, { durationMs: 120_000 });
  assert.equal(e.db.get("SELECT duration_ms FROM reviews WHERE id = ?", r1.reviewId)!.duration_ms, 30_000);

  const r2 = e.rate(cid, 3, { durationMs: 12_500 });
  assert.equal(e.db.get("SELECT duration_ms FROM reviews WHERE id = ?", r2.reviewId)!.duration_ms, 12_500);

  // 0 = uncapped
  e.updateDeck("Timer", { config: { maxAnswerSeconds: 0 } });
  const r3 = e.rate(cid, 3, { durationMs: 450_000 });
  assert.equal(e.db.get("SELECT duration_ms FROM reviews WHERE id = ?", r3.reviewId)!.duration_ms, 450_000);
});

test("easyDays and enableLoadBalance shift reviews off zero-weight days and spread load within fuzz window", async (t) => {
  // 1. Pure unit tests on pickBalancedInterval
  // Pick a local Wednesday at noon: 2026-06-10 is Wednesday (dow=3)
  const wed = new Date(2026, 5, 10, 12, 0, 0, 0);
  assert.equal(wed.getDay(), 3);
  const sundayOff = [0, 1, 1, 1, 1, 1, 1]; // Sun=0, rest=1

  // scheduledDays=4 from Wed lands on Sunday (dow=0) -> must shift to Sat (3) or Mon (5)
  const shiftedOffSun = pickBalancedInterval(4, wed, 36500, null, 12, 4, new Map(), sundayOff, false);
  assert.notEqual(shiftedOffSun, 4);
  const shiftedDay = new Date(studyDayStart(wed, 4));
  shiftedDay.setDate(shiftedDay.getDate() + shiftedOffSun);
  assert.notEqual(shiftedDay.getDay(), 0);

  // scheduledDays=2 from Friday (2026-06-12) lands on Sunday -> delta>=2 shifts it off Sunday!
  const fri = new Date(2026, 5, 12, 12, 0, 0, 0);
  const shifted2 = pickBalancedInterval(2, fri, 36500, null, 12, 4, new Map(), sundayOff, false);
  assert.notEqual(shifted2, 2);

  // Load balancing picks the lightest day in the fuzz window
  const baseDay = studyDayStart(wed, 4);
  const keyAt = (offset: number) => {
    const d = new Date(baseDay);
    d.setDate(d.getDate() + offset);
    return studyDayKey(d);
  };
  const counts = new Map<string, number>([
    [keyAt(19), 20],
    [keyAt(20), 25],
    [keyAt(21), 2],
  ]);
  const balanced = pickBalancedInterval(20, wed, 36500, null, 12, 4, counts, null, true);
  assert.equal(balanced, 21);

  // Deadline cap prevents shifting past deadline - margin
  const deadline = new Date(wed.getTime() + 20.6 * 86400_000).toISOString(); // latest = +20.1d -> max 20d
  const capped = pickBalancedInterval(20, wed, 36500, deadline, 12, 4, counts, null, true);
  assert.ok(capped <= 20, `expected <= 20, got ${capped}`);

  // 2. End-to-end rate() test with easyDays and enableLoadBalance
  const dir = tempDir("etude-anki-balance-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  e.ensureDeck("EasySun");
  e.updateDeck("EasySun", { config: { easyDays: sundayOff, enableFuzz: false } });
  // Find a date where rating Easy on a new card lands on Sunday without easyDays
  let testNow: Date | null = null;
  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const probe = new Date(2026, 5, 10 + dayOffset, 12, 0, 0, 0);
    e.upsertItem({ id: `p${dayOffset}`, deck: "EasySun", type: "basic", fields: { front: "Q", back: "A" } });
    // Temporarily test with normal deck
    e.ensureDeck("Probe");
    e.updateDeck("Probe", { config: { enableFuzz: false } });
    e.upsertItem({ id: `np${dayOffset}`, deck: "Probe", type: "basic", fields: { front: "Q", back: "A" } });
    const pcid = e.item(`np${dayOffset}`).cards[0].id;
    const pr = e.rate(pcid, 4, { at: probe });
    if (e.dayStart(new Date(pr.due)).getDay() === 0) {
      testNow = probe;
      break;
    }
  }
  assert.ok(testNow, "found a start date whose raw Easy interval lands on Sunday");
  e.upsertItem({ id: "es-card", deck: "EasySun", type: "basic", fields: { front: "Q", back: "A" } });
  const esCid = e.item("es-card").cards[0].id;
  const esRes = e.rate(esCid, 4, { at: testNow! });
  assert.notEqual(e.dayStart(new Date(esRes.due)).getDay(), 0, "easyDays=[0,...] moved review off Sunday");

  // Load balance end-to-end: saturate the raw due day and verify rate() shifts to a lighter neighbor
  e.ensureDeck("Balanced");
  e.updateDeck("Balanced", { config: { enableLoadBalance: true, enableFuzz: false } });
  const baseAt = new Date(2026, 6, 1, 12, 0, 0, 0);
  // First measure raw Easy interval on an empty collection
  e.ensureDeck("RawRef");
  e.updateDeck("RawRef", { config: { enableFuzz: false } });
  e.upsertItem({ id: "ref", deck: "RawRef", type: "basic", fields: { front: "Q", back: "A" } });
  const refCid = e.item("ref").cards[0].id;
  e.rate(refCid, 4, { at: baseAt });
  const rawSchedDays = e.db.get("SELECT scheduled_days FROM cards WHERE id = ?", refCid)!.scheduled_days as number;
  assert.ok(rawSchedDays >= 3, `expected raw Easy interval >= 3, got ${rawSchedDays}`);

  // Stack 15 due review cards on that exact day
  const heavyDay = new Date(baseAt);
  heavyDay.setDate(heavyDay.getDate() + rawSchedDays);
  for (let i = 0; i < 15; i++) {
    e.upsertItem({ id: `heavy-${i}`, deck: "Balanced", type: "basic", fields: { front: `H${i}`, back: "A" } });
    const hc = e.item(`heavy-${i}`).cards[0].id;
    e.db.run("UPDATE cards SET state = 2, due = ? WHERE id = ?", heavyDay.toISOString(), hc);
  }
  e.upsertItem({ id: "target", deck: "Balanced", type: "basic", fields: { front: "T", back: "A" } });
  const tCid = e.item("target").cards[0].id;
  const balRes = e.rate(tCid, 4, { at: baseAt });
  assert.notEqual(
    e.studyDay(new Date(balRes.due)),
    e.studyDay(heavyDay),
    "loadBalance moved review off the heavily loaded day",
  );
});

test("easyDays-shifted due date survives sync replay (drain + projectChanges) and reschedule()", async (t) => {
  const dir = tempDir("etude-anki-easydays-sync-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const sundayOff = [0, 1, 1, 1, 1, 1, 1];
  const dayStartHour = e.settings().dayStartHour;
  // Probe a noon-UTC timestamp whose raw Easy interval lands on Sunday in UTC (and local in typical timezones)
  e.ensureDeck("ProbeRaw");
  e.updateDeck("ProbeRaw", { config: { enableFuzz: false } });
  let utcSunStart: Date | null = null;
  for (let dayOffset = 0; dayOffset < 7; dayOffset++) {
    const probe = new Date(Date.UTC(2026, 5, 10 + dayOffset, 12, 0, 0, 0));
    e.upsertItem({ id: `probe-${dayOffset}`, deck: "ProbeRaw", type: "basic", fields: { front: "Q", back: "A" } });
    const pcid = e.item(`probe-${dayOffset}`).cards[0].id;
    const pr = e.rate(pcid, 4, { at: probe });
    if (studyDayStart(new Date(pr.due), dayStartHour, true).getUTCDay() === 0) {
      utcSunStart = probe;
      break;
    }
  }
  assert.ok(utcSunStart, "found a noon-UTC date whose raw Easy interval lands on UTC Sunday");

  // Also verify UTC studyDayKey / pickBalancedInterval directly
  const wedUtc = new Date(Date.UTC(2026, 5, 10, 12, 0, 0, 0));
  assert.equal(studyDayKey(studyDayStart(wedUtc, 4, true), true), "2026-06-10");
  const utcShifted = pickBalancedInterval(4, wedUtc, 36500, null, 12, 4, new Map(), sundayOff, false, true);
  assert.notEqual(utcShifted, 4);

  const shared = join(dir, "shared");
  syncFor(e).setup({ folder: shared });

  e.ensureDeck("EasySync");
  e.updateDeck("EasySync", { config: { easyDays: sundayOff, enableFuzz: false } });
  e.upsertItem({ id: "es-sync", deck: "EasySync", type: "basic", fields: { front: "Q", back: "A" } });
  const cid = e.item("es-sync").cards[0].id;
  e.rate(cid, 4, { at: utcSunStart! });

  const dueAfterRate = e.db.get("SELECT due FROM cards WHERE id = ?", cid)!.due as string;
  assert.notEqual(e.dayStart(new Date(dueAfterRate)).getDay(), 0, "rate() moved due off local Sunday");

  // Sync round-trip: drain + projectChanges invokes canonical UTC replay()
  drain(e.db);
  projectChanges(e);
  const dueAfterSync = e.db.get("SELECT due FROM cards WHERE id = ?", cid)!.due as string;
  assert.notEqual(studyDayStart(new Date(dueAfterSync), dayStartHour, true).getUTCDay(), 0, "sync replay preserved easyDays off UTC Sunday");

  // Local reschedule() invokes replayCards() with local study day
  e.reschedule({ deck: "EasySync" });
  const dueAfterReschedule = e.db.get("SELECT due FROM cards WHERE id = ?", cid)!.due as string;
  assert.notEqual(e.dayStart(new Date(dueAfterReschedule)).getDay(), 0, "reschedule() preserved easyDays off local Sunday");
});

test("optimizeIgnoreBefore filters old reviews out of optimizeWeights", async (t) => {
  const dir = tempDir("etude-anki-opt-ignore-");
  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  e.savePreset({ id: "opt", name: "Opt", config: {} });
  e.ensureDeck("History");
  e.updateDeck("History", { presetId: "opt" });

  // Insert 90 cards * 6 reviews = 540 reviews: half in 2024, half in 2025
  const r = rng(42);
  const addBatch = (prefix: string, count: number, startUtc: number) => {
    for (let k = 0; k < count; k++) {
      const id = `${prefix}.${k}`;
      e.upsertItem({ id, type: "basic", deck: "History", fields: { front: `q${k}`, back: `a${k}` } });
      const cardId = e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", id)!.id;
      let ts = startUtc + k * 3600_000;
      let state = 0;
      for (let step = 0; step < 6; step++) {
        e.db.run(
          "INSERT INTO reviews (card_id, ts, rating, state, card_before, due_after, duration_ms, practice) VALUES (?, ?, ?, ?, '{}', ?, 3000, 0)",
          cardId,
          new Date(ts).toISOString(),
          r() < 0.2 ? 1 : 3,
          state,
          new Date(ts).toISOString(),
        );
        ts += 2 * 86400_000;
        state = 2;
      }
    }
  };
  addBatch("old", 40, Date.UTC(2024, 0, 1, 12)); // 240 reviews in early 2024
  addBatch("recent", 75, Date.UTC(2025, 3, 1, 12)); // 450 reviews in April 2025

  // Ignore reviews before 2025-01-01 -> only 450 recent reviews remain
  e.savePreset({ id: "opt", name: "Opt", config: { optimizeIgnoreBefore: "2025-01-01" } });
  const res = await e.optimizeWeights({ preset: "opt" });
  assert.equal(res.reviews, 450);
  assert.equal(res.cards, 75);

  // Ignore reviews before 2026-01-01 -> 0 reviews remain, rejects with clear count
  e.savePreset({ id: "opt", name: "Opt", config: { optimizeIgnoreBefore: "2026-01-01" } });
  await assert.rejects(e.optimizeWeights({ preset: "opt" }), /at least 400 reviews; this deck has 0/);
});

test("validateConfig rejects invalid values for all new PresetConfig fields", () => {
  assert.ok(validateConfig({ newOrder: "bogus" as any }).length > 0);
  assert.ok(validateConfig({ reviewOrder: "bogus" as any }).length > 0);
  assert.ok(validateConfig({ newMix: "bogus" as any }).length > 0);
  assert.ok(validateConfig({ leechThreshold: -1 }).length > 0);
  assert.ok(validateConfig({ leechThreshold: 2.5 }).length > 0);
  assert.ok(validateConfig({ leechAction: "delete" as any }).length > 0);
  assert.ok(validateConfig({ maxAnswerSeconds: -5 }).length > 0);
  assert.ok(validateConfig({ maxAnswerSeconds: 1.2 }).length > 0);
  assert.ok(validateConfig({ audioAutoplay: "yes" as any }).length > 0);
  assert.ok(validateConfig({ newCardsIgnoreReviewLimit: 1 as any }).length > 0);
  assert.ok(validateConfig({ enableLoadBalance: "true" as any }).length > 0);
  assert.ok(validateConfig({ optimizeIgnoreBefore: "not-a-date" }).length > 0);
  assert.ok(validateConfig({ easyDays: [1, 1, 1] }).length > 0);
  assert.ok(validateConfig({ easyDays: [0, 0, 0, 0, 0, 0, 0] }).length > 0);
  assert.ok(validateConfig({ easyDays: [1, 1.5, 1, 1, 1, 1, 1] }).length > 0);
  assert.ok(validateConfig({ easyDays: [-0.1, 1, 1, 1, 1, 1, 1] }).length > 0);
  assert.ok(validateConfig({ todayLimits: { day: "2026/12/09", newPerDay: 10 } }).length > 0);
  assert.ok(validateConfig({ todayLimits: { day: "2026-12-09", newPerDay: -1 } }).length > 0);
  assert.ok(validateConfig({ todayLimits: { day: "2026-12-09", reviewsPerDay: 2.5 } }).length > 0);

  // Valid values pass cleanly
  assert.deepEqual(
    validateConfig({
      newOrder: "added-desc",
      reviewOrder: "retrievability-desc",
      newMix: "last",
      newCardsIgnoreReviewLimit: false,
      todayLimits: { day: "2026-12-09", newPerDay: 40, reviewsPerDay: null },
      leechThreshold: 0,
      leechAction: "suspend",
      maxAnswerSeconds: 0,
      audioAutoplay: false,
      optimizeIgnoreBefore: "2025-06-01",
      easyDays: [0, 1, 1, 1, 1, 1, 0.5],
      enableLoadBalance: true,
    }),
    [],
  );
});

test("Sync replicates all new global settings, triggers replay on retention/steps changes, and ignores invalid remote values", async (t) => {
  const dir = tempDir("etude-anki-sync-");
  const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "home-a") });
  const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "home-b") });
  t.after(() => {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  });

  // SCHEDULING.settings includes desiredRetention, learningSteps, relearningSteps
  assert.ok(SCHEDULING.settings.includes("/value/desiredRetention"));
  assert.ok(SCHEDULING.settings.includes("/value/learningSteps"));
  assert.ok(SCHEDULING.settings.includes("/value/relearningSteps"));

  const shared = join(dir, "shared");
  syncFor(a).setup({ folder: shared });
  syncFor(b).setup({ folder: shared });

  const deliver = (from: Etude, to: Etude) => {
    drain(from.db);
    for (const r of from.db.all("SELECT id,body FROM sync_events ORDER BY id")) {
      receive(to.db, r.id, JSON.parse(r.body) as Change);
    }
    projectChanges(to);
  };

  // Seed a reviewed card on A and sync to B
  a.upsertItem({ id: "s1", deck: "General", type: "basic", fields: { front: "Q", back: "A" } });
  const cardIdA = a.item("s1").cards[0].id;
  a.rate(cardIdA, 4, { at: new Date("2026-05-01T12:00:00.000Z") });
  deliver(a, b);
  const dueBefore = b.db.get("SELECT due FROM cards WHERE item_id = 's1'")!.due as string;

  // Update all new global settings on A (including desiredRetention -> should replay card on B!)
  a.updateSettings({
    desiredRetention: 0.96,
    learningSteps: ["2m", "20m"],
    relearningSteps: ["20m"],
    newOrder: "added-desc",
    reviewOrder: "retrievability-desc",
    newMix: "first",
    burySiblings: false,
    buryReviewSiblings: true,
    newCardsIgnoreReviewLimit: false,
    leechThreshold: 5,
    leechAction: "suspend",
    maxAnswerSeconds: 120,
    audioAutoplay: false,
    showButtonIntervals: false,
    showRemainingCount: false,
    showCardTimer: true,
    spaceAnswersCard: false,
    audioInterruptOnAnswer: false,
    minimalReviewChrome: true,
    reduceMotion: "off",
  });
  deliver(a, b);

  const bs = b.settings();
  assert.equal(bs.desiredRetention, 0.96);
  assert.deepEqual(bs.learningSteps, ["2m", "20m"]);
  assert.deepEqual(bs.relearningSteps, ["20m"]);
  assert.equal(bs.newOrder, "added-desc");
  assert.equal(bs.reviewOrder, "retrievability-desc");
  assert.equal(bs.newMix, "first");
  assert.equal(bs.burySiblings, false);
  assert.equal(bs.buryReviewSiblings, true);
  assert.equal(bs.newCardsIgnoreReviewLimit, false);
  assert.equal(bs.leechThreshold, 5);
  assert.equal(bs.leechAction, "suspend");
  assert.equal(bs.maxAnswerSeconds, 120);
  assert.equal(bs.audioAutoplay, false);
  assert.equal(bs.showButtonIntervals, false);
  assert.equal(bs.showRemainingCount, false);
  assert.equal(bs.showCardTimer, true);
  assert.equal(bs.spaceAnswersCard, false);
  assert.equal(bs.audioInterruptOnAnswer, false);
  assert.equal(bs.minimalReviewChrome, true);
  assert.equal(bs.reduceMotion, "off");

  // Card schedule on B was replayed with the higher desiredRetention (due pulled earlier)
  const dueAfter = b.db.get("SELECT due FROM cards WHERE item_id = 's1'")!.due as string;
  assert.notEqual(dueAfter, dueBefore, "changing global desiredRetention replayed synced cards");

  // Invalid remote values must be ignored during projection
  receive(b.db, "bad-anki-settings", {
    v: 1,
    table: "settings",
    key: "settings",
    stamp: [Date.now() + 60_000, 0, "zz"],
    fields: {
      "/value/desiredRetention": 1.5,
      "/value/learningSteps": ["invalid"],
      "/value/relearningSteps": "10m",
      "/value/newOrder": "nope",
      "/value/reviewOrder": "nope",
      "/value/newMix": "nope",
      "/value/leechThreshold": -3,
      "/value/leechAction": "explode",
      "/value/maxAnswerSeconds": 1.5,
      "/value/showCardTimer": "yes",
      "/value/reduceMotion": "fast",
    },
  });
  project(b);
  const afterBad = b.settings();
  assert.equal(afterBad.desiredRetention, 0.96);
  assert.deepEqual(afterBad.learningSteps, ["2m", "20m"]);
  assert.deepEqual(afterBad.relearningSteps, ["20m"]);
  assert.equal(afterBad.newOrder, "added-desc");
  assert.equal(afterBad.reviewOrder, "retrievability-desc");
  assert.equal(afterBad.newMix, "first");
  assert.equal(afterBad.leechThreshold, 5);
  assert.equal(afterBad.leechAction, "suspend");
  assert.equal(afterBad.maxAnswerSeconds, 120);
  assert.equal(afterBad.showCardTimer, true);
  assert.equal(afterBad.reduceMotion, "off");
});

test("CLI settings set/get/unset, deck config parsing (easyDays/optimizeIgnoreBefore), and agent-guard allowlist", async (t) => {
  const dir = tempDir("etude-anki-cli-");
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const runCli = cli(dir);

  const setRes = await runCli([
    "settings",
    "set",
    "desiredRetention=0.88",
    "learningSteps=2m 15m",
    "relearningSteps=15m",
    "newOrder=added-desc",
    "reviewOrder=retrievability-desc",
    "newMix=last",
    "burySiblings=false",
    "buryReviewSiblings=true",
    "newCardsIgnoreReviewLimit=false",
    "leechThreshold=6",
    "leechAction=suspend",
    "maxAnswerSeconds=45",
    "audioAutoplay=false",
    "showButtonIntervals=false",
    "showRemainingCount=false",
    "showCardTimer=true",
    "spaceAnswersCard=false",
    "audioInterruptOnAnswer=false",
    "minimalReviewChrome=true",
    "reduceMotion=on",
  ]);
  assert.equal(setRes.code, 0, setRes.err);
  assert.equal((await runCli(["settings", "get", "desiredRetention"])).json.value, 0.88);
  assert.deepEqual((await runCli(["settings", "get", "learningSteps"])).json.value, ["2m", "15m"]);
  assert.equal((await runCli(["settings", "get", "reduceMotion"])).json.value, "on");
  assert.equal((await runCli(["settings", "get", "showCardTimer"])).json.value, true);

  // Validation error via CLI
  assert.notEqual((await runCli(["settings", "set", "reduceMotion=turbo"])).code, 0);
  assert.notEqual((await runCli(["settings", "set", "leechThreshold=-1"])).code, 0);

  // Unset resets to defaults
  const unsetRes = await runCli(["settings", "unset", "desiredRetention", "reduceMotion", "showCardTimer"]);
  assert.equal(unsetRes.code, 0, unsetRes.err);
  assert.equal((await runCli(["settings", "get", "desiredRetention"])).json.value, 0.9);
  assert.equal((await runCli(["settings", "get", "reduceMotion"])).json.value, "system");
  assert.equal((await runCli(["settings", "get", "showCardTimer"])).json.value, false);

  // Deck set supports easyDays (comma-separated and JSON), optimizeIgnoreBefore, enableLoadBalance
  assert.equal((await runCli(["deck", "create", "Math"])).code, 0);
  const deckEasy = await runCli([
    "deck",
    "set",
    "Math",
    "easyDays=0,1,1,1,1,1,0.5",
    "enableLoadBalance=true",
    "optimizeIgnoreBefore=2025-02-01",
  ]);
  assert.equal(deckEasy.code, 0, deckEasy.err);
  assert.deepEqual(deckEasy.json.config.easyDays, [0, 1, 1, 1, 1, 1, 0.5]);
  assert.equal(deckEasy.json.config.enableLoadBalance, true);
  assert.equal(deckEasy.json.config.optimizeIgnoreBefore, "2025-02-01");

  const clearEasy = await runCli(["deck", "set", "Math", "easyDays=null", "optimizeIgnoreBefore=null"]);
  assert.equal(clearEasy.code, 0, clearEasy.err);
  assert.equal(clearEasy.json.config.easyDays, null);
  assert.equal(clearEasy.json.config.optimizeIgnoreBefore, null);

  // Agent guard allows all 20 new global settings keys
  const allNewKeys = [
    "desiredRetention",
    "learningSteps",
    "relearningSteps",
    "newOrder",
    "reviewOrder",
    "newMix",
    "burySiblings",
    "buryReviewSiblings",
    "newCardsIgnoreReviewLimit",
    "leechThreshold",
    "leechAction",
    "maxAnswerSeconds",
    "audioAutoplay",
    "showButtonIntervals",
    "showRemainingCount",
    "showCardTimer",
    "spaceAnswersCard",
    "audioInterruptOnAnswer",
    "minimalReviewChrome",
    "reduceMotion",
  ];
  for (const k of allNewKeys) {
    assert.ok(AGENT_SETTINGS.includes(k), `AGENT_SETTINGS missing ${k}`);
    assert.equal(agentSettingRefusal(k), null, `agentSettingRefusal refused ${k}`);
  }
});

test("settings-model draftOf fallbacks and validate cover all new Study settings", () => {
  const d = draftOf({ ai: DEFAULT_SETTINGS.ai as any, dayStartHour: 4, learnAheadMinutes: 20 });
  assert.equal(d.desiredRetention, DEFAULT_SETTINGS.desiredRetention);
  assert.deepEqual(d.learningSteps, DEFAULT_SETTINGS.learningSteps);
  assert.deepEqual(d.relearningSteps, DEFAULT_SETTINGS.relearningSteps);
  assert.equal(d.newOrder, DEFAULT_SETTINGS.newOrder);
  assert.equal(d.reviewOrder, DEFAULT_SETTINGS.reviewOrder);
  assert.equal(d.newMix, DEFAULT_SETTINGS.newMix);
  assert.equal(d.burySiblings, DEFAULT_SETTINGS.burySiblings);
  assert.equal(d.buryReviewSiblings, DEFAULT_SETTINGS.buryReviewSiblings);
  assert.equal(d.newCardsIgnoreReviewLimit, DEFAULT_SETTINGS.newCardsIgnoreReviewLimit);
  assert.equal(d.leechThreshold, DEFAULT_SETTINGS.leechThreshold);
  assert.equal(d.leechAction, DEFAULT_SETTINGS.leechAction);
  assert.equal(d.maxAnswerSeconds, DEFAULT_SETTINGS.maxAnswerSeconds);
  assert.equal(d.audioAutoplay, DEFAULT_SETTINGS.audioAutoplay);
  assert.equal(d.showButtonIntervals, DEFAULT_SETTINGS.showButtonIntervals);
  assert.equal(d.showRemainingCount, DEFAULT_SETTINGS.showRemainingCount);
  assert.equal(d.showCardTimer, DEFAULT_SETTINGS.showCardTimer);
  assert.equal(d.spaceAnswersCard, DEFAULT_SETTINGS.spaceAnswersCard);
  assert.equal(d.audioInterruptOnAnswer, DEFAULT_SETTINGS.audioInterruptOnAnswer);
  assert.equal(d.minimalReviewChrome, DEFAULT_SETTINGS.minimalReviewChrome);
  assert.deepEqual(validate(d), {});

  assert.equal(validate({ ...d, desiredRetention: 0.5 }).desiredRetention, "Between 51% and 99%");
  assert.equal(validate({ ...d, desiredRetention: 1 }).desiredRetention, "Between 51% and 99%");
  assert.equal(validate({ ...d, desiredRetention: Number.NaN }).desiredRetention, "Between 51% and 99%");
  assert.equal(validate({ ...d, desiredRetention: 0.85 }).desiredRetention, undefined);

  assert.equal(validate({ ...d, leechThreshold: -1 }).leechThreshold, "A whole number, 0 or more");
  assert.equal(validate({ ...d, leechThreshold: 2.5 }).leechThreshold, "A whole number, 0 or more");
  assert.equal(validate({ ...d, leechThreshold: 0 }).leechThreshold, undefined);

  assert.equal(validate({ ...d, maxAnswerSeconds: -5 }).maxAnswerSeconds, "A whole number, 0 or more");
  assert.equal(validate({ ...d, maxAnswerSeconds: Number.NaN }).maxAnswerSeconds, "A whole number, 0 or more");
  assert.equal(validate({ ...d, maxAnswerSeconds: 0 }).maxAnswerSeconds, undefined);
});
