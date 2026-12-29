import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ambientGap, ambientLife, chapterAwakening, sceneFor } from "../web/src/pages/games/shanshui/atmosphere.ts";
import { CURRICULUM, computeAwakening, entriesForChapter, entryByChar } from "../web/src/pages/games/shanshui/engine.ts";
import {
  BIOME_PRESETS, activeDemonPrompt, activeLantern, answerLantern, buildReadingChoices, castQiThunder,
  createDemonSession, createLanternSession, createListenSession, currentListenEntry, requestDemonHint,
  requestLanternHint, requestListenHint, selectDemon, stepDemonSession, stepLanternSession, stepListenSession,
  submitDemonStroke, submitListenStroke,
  type DemonActionOutcome, type DemonKind, type DemonSession, type DemonUnit, type LanternSession, type LanternUnit,
  type ListenActionOutcome, type ListenSession,
} from "../web/src/pages/games/shanshui/modes.ts";
import { checkStroke } from "../web/src/pages/games/shanshui/strokes.ts";
import { AWAKENING_KEYS, type ChapterId, type HanziEntry, type Point2D } from "../web/src/pages/games/shanshui/types.ts";

const CHAPTER_IDS: readonly ChapterId[] = ["dawn", "grove", "bond", "sky", "echo", "verse"];
const SCOPES: readonly (ChapterId | "all")[] = [...CHAPTER_IDS, "all"];
/** Long enough to be an attempt, and matches no first stroke. */
const SCRIBBLE: readonly Point2D[] = Array.from({ length: 40 }, (_, i) => ({ x: i % 2 ? 0.95 : 0.05, y: 1 - i / 40 }));
const TAP: readonly Point2D[] = [{ x: 0.99, y: 0.01 }];

function entry(char: string): HanziEntry {
  const hit = entryByChar(char);
  assert.ok(hit, `${char} should be in the curriculum`);
  return hit;
}

function near(actual: number, expected: number): void {
  assert.ok(Math.abs(actual - expected) < 1e-9, `${actual} should be close to ${expected}`);
}

function demon(id: number, chars: string, progress: number, kind: DemonKind = "imp"): DemonUnit {
  return {
    id, kind, lane: 0, progress, speed: 0.02, prompts: [...chars].map(entry), promptIndex: 0, stunned: 0, flinch: 0,
  };
}

/** A session with a hand-placed field that will not spawn anything during short steps. */
function field(...demons: DemonUnit[]): DemonSession {
  const s = createDemonSession("dawn", 1);
  s.demons = demons;
  s.nextId = 100;
  s.spawnCooldown = 1000;
  return s;
}

function writePrompt(s: DemonSession): DemonActionOutcome {
  const active = activeDemonPrompt(s);
  assert.ok(active);
  selectDemon(s, active.demon.id);
  let outcome: DemonActionOutcome | undefined;
  for (const stroke of active.entry.strokes.slice(s.strokeIndex)) {
    outcome = submitDemonStroke(s, stroke);
    assert.ok(outcome.ok, `${active.entry.char} stroke`);
  }
  assert.ok(outcome);
  return outcome;
}

describe("Shanshui biomes", () => {
  it("has one valid, distinct preset per chapter", () => {
    assert.deepEqual(Object.keys(BIOME_PRESETS), CHAPTER_IDS);
    const presets = Object.values(BIOME_PRESETS);
    for (const [id, preset] of Object.entries(BIOME_PRESETS)) {
      assert.equal(preset.id, id);
      const { elements, overall, timeOfDay } = preset.awakening;
      assert.deepEqual(Object.keys(elements).sort(), [...AWAKENING_KEYS].sort());
      for (const n of [...Object.values(elements), overall, timeOfDay]) assert.ok(n >= 0 && n <= 1, `${id} ${n}`);
    }
    for (const pick of ["hanzi", "en", "pt"] as const) assert.equal(new Set(presets.map((p) => p[pick])).size, 6);
    assert.equal(new Set(presets.map((p) => p.awakening.timeOfDay)).size, 6);
    assert.equal(new Set(presets.map((p) => JSON.stringify(p.awakening.elements))).size, 6);
  });

  it("uses the art-directed values", () => {
    const expected: Record<ChapterId, Record<string, number>> = {
      dawn: { timeOfDay: 0.24, sun: 0.72, mountains: 1, river: 0.85, koi: 0.5 },
      grove: { timeOfDay: 0.44, bamboo: 1, braziers: 1, blossoms: 0.75, sun: 0.85, wind: 0.45 },
      bond: { timeOfDay: 0.52, bridgeGlow: 1, koi: 1, blossoms: 1, river: 1, sun: 0.9 },
      sky: { timeOfDay: 0.72, rain: 0.92, wind: 0.85, mountains: 1, river: 1, lanterns: 0.65 },
      echo: { timeOfDay: 0.94, moon: 0.9, lanterns: 1, skyLanterns: 1, braziers: 1, bridgeGlow: 0.85 },
      verse: { timeOfDay: 0.86, moon: 1, cranes: 1, skyLanterns: 0.8, snow: 0.55, lanterns: 1, blossoms: 0.8 },
    };
    for (const id of CHAPTER_IDS) {
      const { elements, timeOfDay } = BIOME_PRESETS[id].awakening;
      const actual: Record<string, number> = { ...elements, timeOfDay };
      for (const [key, value] of Object.entries(expected[id])) assert.equal(actual[key], value, `${id} ${key}`);
    }
  });
});

describe("Demon Seal", () => {
  it("is deterministic for a seed and stays in its chapter", () => {
    for (const scope of SCOPES) {
      const a = createDemonSession(scope, 7);
      const b = createDemonSession(scope, 7);
      for (let i = 0; i < 30; i++) {
        stepDemonSession(a, 0.5);
        stepDemonSession(b, 0.5);
      }
      assert.deepEqual(a, b);
      const pool = scope === "all" ? CURRICULUM : entriesForChapter(scope);
      for (const e of [...a.queue, ...a.demons.flatMap((d) => d.prompts)]) assert.ok(pool.includes(e));
      assert.notDeepEqual(createDemonSession(scope, 8).queue, a.queue);
    }
  });

  it("spawns at once, then fills three separate lanes and no more", () => {
    const s = createDemonSession("grove", 3);
    assert.equal(activeDemonPrompt(s), null);
    assert.equal(submitDemonStroke(s, entry("一").strokes[0]).ok, false);
    const first = stepDemonSession(s, 0.1).spawned;
    assert.equal(first.length, 1);
    assert.equal(first[0].progress, 0);
    for (let i = 0; i < 150; i++) {
      stepDemonSession(s, 0.1);
      assert.ok(s.demons.length <= 3);
      assert.equal(new Set(s.demons.map((d) => d.lane)).size, s.demons.length);
    }
    assert.equal(s.demons.length, 3);
    assert.ok(first[0].progress > 0);
    near(s.elapsed, 15.1);
  });

  it("ignores empty and invalid time steps", () => {
    const s = field(demon(1, "山", 0.5));
    for (const dt of [0, -1, Number.NaN, Number.POSITIVE_INFINITY]) {
      assert.deepEqual(stepDemonSession(s, dt), { hits: [], spawned: [], finished: false });
    }
    assert.equal(s.demons[0].progress, 0.5);
    assert.equal(s.elapsed, 0);
  });

  it("asks for the most urgent demon until one is locked", () => {
    const s = field(demon(1, "山", 0.2), demon(2, "月", 0.6));
    assert.equal(activeDemonPrompt(s)?.demon.id, 2);
    selectDemon(s, 1);
    assert.equal(activeDemonPrompt(s)?.entry.char, "山");
    selectDemon(s, 999);
    assert.equal(s.lockedDemonId, 1);
  });

  it("locks the demon whose first stroke was drawn, even when it is not the most urgent", () => {
    const s = field(demon(1, "山", 0.2), demon(2, "一", 0.6));
    const outcome = submitDemonStroke(s, entry("山").strokes[0]);
    assert.ok(outcome.ok);
    assert.equal(outcome.struckDemon, undefined);
    assert.equal(s.lockedDemonId, 1);
    assert.equal(s.strokeIndex, 1);
    assert.equal(submitDemonStroke(s, entry("一").strokes[0]).ok, false, "a locked demon only takes its own strokes");
    assert.equal(s.lockedDemonId, 1);
    assert.equal(s.strokeIndex, 1);
  });

  it("prefers the most urgent demon when several match", () => {
    const s = field(demon(1, "大", 0.2), demon(2, "大", 0.7), demon(3, "大", 0.4));
    submitDemonStroke(s, entry("大").strokes[0]);
    assert.equal(s.lockedDemonId, 2);
  });

  it("seals an imp, charging Qi, score and combo", () => {
    const s = field(demon(1, "山", 0.3));
    const outcome = writePrompt(s);
    assert.equal(outcome.sealedDemon?.id, 1);
    assert.equal(outcome.struckDemon?.id, 1);
    assert.equal(outcome.speakText, "山");
    assert.equal(outcome.speakTone, 1);
    assert.ok(outcome.world.some((w) => w.kind === "talisman-launch" && w.char === "山"));
    assert.deepEqual([s.demons.length, s.sealed, s.qi, s.combo, s.bestCombo], [0, 1, 1, 1, 1]);
    assert.deepEqual([s.lockedDemonId, s.strokeIndex], [null, 0]);
    assert.ok(s.score > 100);
  });

  it("needs two seals for an elite", () => {
    const s = field(demon(1, "山月", 0.5, "elite"));
    const first = writePrompt(s);
    assert.equal(first.struckDemon?.id, 1);
    assert.equal(first.sealedDemon, undefined);
    assert.equal(s.sealed, 0);
    assert.ok(s.demons[0].progress < 0.5 && s.demons[0].flinch > 0);
    assert.equal(activeDemonPrompt(s)?.entry.char, "月");
    assert.equal(writePrompt(s).sealedDemon?.id, 1);
    assert.deepEqual([s.sealed, s.qi, s.combo], [1, 2, 2]);
  });

  it("breaks the combo on a wrong stroke but not on a stray tap", () => {
    const s = field(demon(1, "山", 0.3));
    s.combo = 4;
    const tap = submitDemonStroke(s, TAP);
    assert.equal(tap.strokeResult?.reason, "too-short");
    assert.equal(s.combo, 4);
    const miss = submitDemonStroke(s, SCRIBBLE);
    assert.equal(miss.ok, false);
    assert.deepEqual(miss.audio, [{ kind: "stroke-miss" }]);
    assert.deepEqual([s.combo, s.lockedDemonId, s.hearts], [0, null, 3]);
  });

  it("drops a half-written character when another demon is selected", () => {
    const s = field(demon(1, "山", 0.3), demon(2, "月", 0.2));
    submitDemonStroke(s, entry("山").strokes[0]);
    selectDemon(s, 1);
    assert.equal(s.strokeIndex, 1, "selecting the same demon keeps the writing");
    selectDemon(s, 2);
    assert.deepEqual([s.lockedDemonId, s.strokeIndex], [2, 0]);
  });

  it("hints the next stroke of the shown demon", () => {
    const s = field(demon(1, "山", 0.3), demon(2, "月", 0.6));
    s.combo = 2;
    assert.ok(requestDemonHint(s).ok);
    assert.deepEqual([s.lockedDemonId, s.hintStroke, s.combo], [2, 0, 0]);
    submitDemonStroke(s, entry("月").strokes[0]);
    assert.equal(s.hintStroke, null);
    assert.equal(requestDemonHint(field()).ok, false);
  });

  it("casts Qi thunder only at full charge, stunning and knocking back every demon", () => {
    const s = field(demon(1, "山", 0.6), demon(2, "月", 0.2));
    s.qi = 3;
    assert.equal(castQiThunder(s).ok, false);
    assert.equal(s.qi, 3);
    s.qi = 4;
    const cast = castQiThunder(s);
    assert.ok(cast.ok && cast.thunderCast);
    assert.equal(s.qi, 0);
    near(s.demons[0].progress, 0.25);
    assert.equal(s.demons[1].progress, 0);
    assert.deepEqual(s.demons.map((d) => d.stunned), [3.5, 3.5]);

    stepDemonSession(s, 3);
    near(s.demons[0].progress, 0.25);
    stepDemonSession(s, 1.5);
    near(s.demons[0].progress, 0.25 + 0.02);

    const empty = field();
    empty.qi = 4;
    assert.equal(castQiThunder(empty).ok, false);
    assert.equal(empty.qi, 4, "an empty field keeps the charge");
  });

  it("caps Qi at its maximum", () => {
    const s = field(demon(1, "山", 0.3));
    s.qi = 4;
    writePrompt(s);
    assert.equal(s.qi, 4);
  });

  it("loses a heart on a breach and returns the unwritten characters", () => {
    const elite = demon(1, "山月", 0.995, "elite");
    elite.promptIndex = 1;
    const s = field(elite, demon(2, "日", 0.1));
    selectDemon(s, 1);
    submitDemonStroke(s, entry("月").strokes[0]);
    s.combo = 3;
    const before = s.queue.length;
    const { hits, finished } = stepDemonSession(s, 1);
    assert.deepEqual(hits.map((d) => d.id), [1]);
    assert.equal(finished, false);
    assert.deepEqual([s.hearts, s.combo, s.lockedDemonId, s.strokeIndex], [2, 0, null, 0]);
    assert.deepEqual(s.queue.slice(before).map((e) => e.char), ["月"]);
    assert.deepEqual(s.demons.map((d) => d.id), [2]);
  });

  it("pushes the boss back after a breach instead of removing it", () => {
    const s = field(demon(1, "山月日水", 0.99, "boss"));
    stepDemonSession(s, 1);
    assert.equal(s.hearts, 2);
    assert.equal(s.demons.length, 1);
    assert.ok(s.demons[0].progress > 0 && s.demons[0].progress < 0.99);
  });

  it("ends in defeat with the last heart", () => {
    const s = createDemonSession("bond", 5);
    let hits = 0;
    for (let i = 0; i < 3000 && !s.finished; i++) hits += stepDemonSession(s, 0.1).hits.length;
    assert.deepEqual([s.finished, s.won, s.hearts, hits], [true, false, 0, 3]);
    assert.equal(activeDemonPrompt(s), null);
    assert.equal(submitDemonStroke(s, entry("人").strokes[0]).ok, false);
    assert.equal(castQiThunder(s).ok, false);
    assert.deepEqual(stepDemonSession(s, 1), { hits: [], spawned: [], finished: true });
  });

  it("brings the four-seal boss after the regular waves, in every scope", () => {
    for (const scope of SCOPES) {
      const s = createDemonSession(scope, 11);
      const kinds: DemonKind[] = [];
      let last: DemonActionOutcome | undefined;
      for (let i = 0; i < 200 && !s.finished; i++) {
        for (const d of stepDemonSession(s, 1).spawned) {
          kinds.push(d.kind);
          if (d.kind !== "boss") continue;
          assert.equal(s.sealed, s.targetTotal - 1);
          assert.equal(s.demons.length, 1);
          assert.equal(new Set(d.prompts).size, 4);
        }
        if (s.demons.length > 0) last = writePrompt(s);
      }
      assert.equal(kinds.length, s.targetTotal);
      assert.equal(kinds.filter((k) => k === "elite").length, 2);
      assert.equal(kinds.indexOf("boss"), kinds.length - 1);
      assert.deepEqual([s.won, s.bossDefeated, s.sealed, s.hearts], [true, true, s.targetTotal, 3]);
      assert.equal(last?.sealedDemon?.kind, "boss");
      assert.equal(last?.finished, true);
      assert.ok(last?.audio.some((a) => a.kind === "chapter-clear" && a.stars === 3));
    }
  });

  it("still reaches its exact target when demons breach on the way", () => {
    for (let seed = 1; seed <= 20; seed++) {
      const s = createDemonSession("sky", seed);
      let breaches = 0;
      for (let i = 0; i < 2000 && !s.finished; i++) {
        stepDemonSession(s, 0.5);
        if (s.demons.length === 0) continue;
        const elite = s.demons.find((d) => d.kind === "elite");
        const victim = breaches === 0 ? elite : breaches === 1 ? s.demons.find((d) => d.kind === "imp") : undefined;
        if (!victim) {
          writePrompt(s);
          continue;
        }
        // Half of the runs pop the first seal, so only one character comes back.
        selectDemon(s, victim.id);
        if (victim === elite && seed % 2 === 0) writePrompt(s);
        victim.progress = 1;
        breaches += stepDemonSession(s, 0.01).hits.length;
      }
      assert.equal(breaches, 2);
      assert.deepEqual([s.won, s.sealed, s.hearts], [true, s.targetTotal, 1], `seed ${seed}`);
      assert.equal(s.queuePos, s.queue.length);
    }
  });
});

function writeListen(s: ListenSession): ListenActionOutcome {
  const current = currentListenEntry(s);
  assert.ok(current);
  let outcome: ListenActionOutcome | undefined;
  for (const stroke of current.strokes.slice(s.strokeIndex)) {
    outcome = submitListenStroke(s, stroke);
    assert.ok(outcome.ok, `${current.char} stroke`);
  }
  assert.ok(outcome);
  return outcome;
}

describe("Listening Scribe", () => {
  it("deals whole letters, using every chapter character", () => {
    for (const scope of SCOPES) {
      const s = createListenSession(scope, 4);
      assert.equal(s.queue.length % s.wordsPerLetter, 0);
      if (scope !== "all") assert.deepEqual(new Set(s.queue), new Set(entriesForChapter(scope)));
      s.queue.forEach((e, i) => assert.ok(!s.queue.slice(Math.max(0, i - 3), i).includes(e), "repeats are spaced"));
      assert.deepEqual(createListenSession(scope, 4), s);
    }
  });

  it("writes stroke by stroke", () => {
    const s = createListenSession("dawn", 1);
    s.queue[0] = entry("山");
    const first = submitListenStroke(s, entry("山").strokes[0]);
    assert.ok(first.ok);
    assert.equal(first.completedChar, undefined);
    assert.equal(s.strokeIndex, 1);
    assert.ok(requestListenHint(s).ok);
    assert.equal(s.hintStroke, 1);

    assert.equal(submitListenStroke(s, TAP).strokeResult?.reason, "too-short");
    assert.equal(s.mistakes, 0);
    assert.equal(submitListenStroke(s, SCRIBBLE).ok, false);
    assert.deepEqual([s.mistakes, s.strokeIndex, s.hearts], [1, 1, 3]);

    assert.equal(writeListen(s).completedChar?.char, "山");
    assert.deepEqual([s.index, s.strokeIndex, s.hintStroke, s.wordInLetter, s.combo], [1, 0, null, 1, 1]);
  });

  it("completes a letter every three words and wins with the last", () => {
    const s = createListenSession("verse", 2);
    const words = s.queue.length;
    for (let i = 1; i <= words; i++) {
      stepListenSession(s, 5);
      const outcome = writeListen(s);
      assert.equal(outcome.completedLetter ?? false, i % 3 === 0);
      assert.equal(outcome.finished ?? false, i === words);
      assert.equal(s.lettersDone, Math.floor(i / 3));
      assert.equal(s.wordInLetter, i % 3);
      if (!s.finished) assert.equal(s.patience, 22);
    }
    assert.deepEqual([s.finished, s.won, s.hearts], [true, true, 3]);
    assert.equal(currentListenEntry(s), null);
    assert.equal(requestListenHint(s).ok, false);
    assert.equal(submitListenStroke(s, SCRIBBLE).ok, false);
  });

  it("re-queues a timed-out character and costs one heart", () => {
    const s = createListenSession("dawn", 3);
    s.queue[0] = entry("山");
    const length = s.queue.length;
    submitListenStroke(s, entry("山").strokes[0]);
    assert.deepEqual(stepListenSession(s, 21.9), { timedOut: false, finished: false });
    assert.deepEqual(stepListenSession(s, 0.2), { timedOut: true, finished: false });
    assert.deepEqual([s.hearts, s.index, s.strokeIndex, s.patience, s.wordInLetter], [2, 1, 0, 22, 0]);
    assert.equal(s.queue.length, length + 1);
    assert.equal(s.queue.at(-1)?.char, "山");

    while (!s.finished) writeListen(s);
    assert.deepEqual([s.won, s.lettersDone, s.wordInLetter], [true, length / 3, 0]);
  });

  it("ends in defeat after three timeouts", () => {
    const s = createListenSession("all", 3);
    assert.equal(stepListenSession(s, 22).finished, false);
    assert.equal(stepListenSession(s, 22).finished, false);
    assert.deepEqual(stepListenSession(s, 22), { timedOut: true, finished: true });
    assert.deepEqual([s.hearts, s.won], [0, false]);
    assert.deepEqual(stepListenSession(s, 22), { timedOut: false, finished: true });
  });
});

const plain = (pinyin: string): string =>
  pinyin.normalize("NFD").replace(/[\u0304\u0301\u030c\u0300]/g, "").normalize("NFC");

function shownLantern(s: LanternSession): LanternUnit {
  for (let i = 0; i < 100 && !activeLantern(s); i++) stepLanternSession(s, 0.1);
  const lantern = activeLantern(s);
  assert.ok(lantern);
  return lantern;
}

const pick = (lantern: LanternUnit, correct: boolean): number => lantern.choices.findIndex((c) => c.correct === correct);

describe("Lantern Riddles", () => {
  it("offers three distinct readings with one tone trap for every character", () => {
    const marks = ["\u0304", "\u0301", "\u030c", "\u0300"];
    for (const e of CURRICULUM) {
      for (let seed = 0; seed < 25; seed++) {
        const choices = buildReadingChoices(e, seed);
        assert.equal(choices.length, 3);
        assert.equal(new Set(choices.map((c) => c.pinyin)).size, 3, e.char);
        assert.deepEqual(choices.filter((c) => c.correct).map((c) => [c.pinyin, c.tone]), [[e.pinyin, e.tone]]);
        for (const c of choices) {
          const mark = marks.findIndex((m) => c.pinyin.normalize("NFD").includes(m)) + 1;
          assert.equal(c.tone, mark || 5, `${e.char} ${c.pinyin}`);
          assert.equal(c.wrong, false);
        }
        const trap = choices.find((c) => !c.correct && c.trapChar === undefined);
        assert.ok(trap);
        assert.equal(plain(trap.pinyin), plain(e.pinyin));
        assert.notEqual(trap.tone, e.tone);
        const other = choices.find((c) => c.trapChar !== undefined);
        assert.ok(other);
        if (e.lookAlike && e.lookAlike.pinyin !== e.pinyin) assert.equal(other.trapChar, e.lookAlike.char);
        assert.deepEqual(buildReadingChoices(e, seed), choices);
      }
    }
    const positions = new Set(Array.from({ length: 30 }, (_, i) => buildReadingChoices(entry("山"), i).findIndex((c) => c.correct)));
    assert.equal(positions.size, 3);
  });

  it("never traps with another valid reading, and keeps the ü", () => {
    const traps = (char: string): Set<string> => new Set(Array.from({ length: 60 }, (_, i) =>
      buildReadingChoices(entry(char), i).find((c) => !c.correct && !c.trapChar)?.pinyin ?? ""));
    assert.deepEqual(traps("好"), new Set(["hāo", "háo"]));
    assert.deepEqual(traps("一"), new Set(["yǐ"]));
    assert.deepEqual(traps("女"), new Set(["nǖ", "nǘ", "nǜ"]));
    assert.deepEqual(traps("妈"), new Set(["má", "mà"]), "mǎ is already the look-alike 马");
  });

  it("asks for the highest lantern and never swaps the question by overtaking", () => {
    const s = createLanternSession("bond", 6);
    assert.equal(activeLantern(s), null);
    let shown = 0;
    for (let i = 0; i < 4000 && !s.finished; i++) {
      stepLanternSession(s, 0.1);
      assert.ok(s.lanterns.length <= 3);
      const top = activeLantern(s);
      if (!top) continue;
      assert.equal(top.height, Math.max(...s.lanterns.map((l) => l.height)));
      assert.equal(top.id, Math.min(...s.lanterns.map((l) => l.id)));
      assert.ok(Math.abs(top.x) <= 1);
      shown = Math.max(shown, s.lanterns.length);
      if (top.height > 0.8) answerLantern(s, pick(top, true));
    }
    assert.equal(shown, 3);
    assert.ok(s.won);
  });

  it("strikes through a wrong pick, then accepts the right one without a lamp", () => {
    const s = createLanternSession("sky", 2);
    const lantern = shownLantern(s);
    s.streak = 3;
    const wrong = pick(lantern, false);
    const miss = answerLantern(s, wrong);
    assert.equal(miss.ok, false);
    assert.equal(miss.wrongChoice, lantern.choices[wrong]);
    assert.ok(lantern.choices[wrong].wrong && lantern.hadMistake);
    assert.deepEqual([s.streak, s.hearts, s.lit], [0, 3, 0]);
    assert.deepEqual(answerLantern(s, wrong), { ok: false, audio: [], world: [] }, "a struck choice does nothing");
    assert.equal(answerLantern(s, 9).ok, false);

    const lit = answerLantern(s, pick(lantern, true));
    assert.equal(lit.lit, lantern);
    assert.deepEqual(lit.audio.map((a) => a.kind), ["tone-ok"], "lantern answer plays a light tone chime without a booming bell");
    assert.deepEqual([s.lit, s.streak, s.lampsLit, s.lanterns.length], [1, 0, 0, 0]);
  });

  it("loses a heart when a lantern escapes and asks its character again", () => {
    const s = createLanternSession("dawn", 9);
    const lantern = shownLantern(s);
    s.streak = 2;
    lantern.height = 0.999;
    const { escaped, finished } = stepLanternSession(s, 0.1);
    assert.deepEqual(escaped, [lantern]);
    assert.equal(finished, false);
    assert.deepEqual([s.hearts, s.streak, s.lanterns.includes(lantern)], [2, 0, false]);
    assert.equal(s.queue.at(-1), lantern.entry);

    for (let i = 0; i < 50 && !s.finished; i++) answerLantern(s, pick(shownLantern(s), true));
    assert.deepEqual([s.won, s.lit], [true, s.totalTarget]);
  });

  it("ends in defeat after three escapes", () => {
    const s = createLanternSession("echo", 9);
    let escaped = 0;
    for (let i = 0; i < 2000 && !s.finished; i++) escaped += stepLanternSession(s, 0.1).escaped.length;
    assert.deepEqual([escaped, s.hearts, s.finished, s.won], [3, 0, true, false]);
    assert.equal(activeLantern(s), null);
    assert.equal(answerLantern(s, 0).ok, false);
  });

  it("launches fireworks on streaks and on victory, in every scope", () => {
    for (const scope of SCOPES) {
      const s = createLanternSession(scope, 13);
      const fireworks: number[] = [];
      for (let i = 0; i < 50 && !s.finished; i++) {
        const outcome = answerLantern(s, pick(shownLantern(s), true));
        assert.ok(outcome.ok);
        if (outcome.fireworks) fireworks.push(s.lit);
        assert.equal(outcome.finished ?? false, s.lit === s.totalTarget);
      }
      assert.deepEqual(fireworks, scope === "all" ? [5, 10, 15] : [5, 10]);
      assert.deepEqual([s.won, s.lampsLit, s.hearts], [true, s.totalTarget, 3]);
    }
  });

  it("points out the right reading at the cost of the streak", () => {
    const s = createLanternSession("grove", 1);
    assert.deepEqual(requestLanternHint(s), { correctIndex: -1, audio: [] });
    const lantern = shownLantern(s);
    s.streak = 4;
    const { correctIndex } = requestLanternHint(s);
    assert.ok(lantern.choices[correctIndex].correct);
    assert.ok(answerLantern(s, correctIndex).ok);
    assert.deepEqual([s.streak, s.lampsLit], [0, 0]);
  });
});

describe("shanshui atmosphere", () => {
  const everything = new Set(CURRICULUM.map((e) => e.id));

  it("gives every chapter its own hour and scenery, however much is mastered", () => {
    for (const mastered of [new Set<string>(), everything]) {
      const scenes = CHAPTER_IDS.map((id) => chapterAwakening(computeAwakening(mastered, id), id, mastered));
      assert.equal(new Set(scenes.map((a) => a.timeOfDay)).size, CHAPTER_IDS.length);
      scenes.forEach((a, i) => {
        for (const key of AWAKENING_KEYS) assert.ok(a.elements[key] >= 0 && a.elements[key] <= 1, `${CHAPTER_IDS[i]} ${key}`);
      });
    }
    // Rain earned in the storm chapter doesn't follow the player to sunrise.
    const dawn = chapterAwakening(computeAwakening(everything, "dawn"), "dawn", everything);
    assert.deepEqual([dawn.elements.rain, dawn.elements.snow, dawn.elements.wind], [0, 0, 0]);
  });

  it("wakes a chapter as its characters are mastered", () => {
    const none = new Set<string>();
    const before = chapterAwakening(computeAwakening(none, "sky"), "sky", none);
    const all = new Set(entriesForChapter("sky").map((e) => e.id));
    const after = chapterAwakening(computeAwakening(all, "sky"), "sky", all);
    near(before.elements.rain, BIOME_PRESETS.sky.awakening.elements.rain / 2);
    assert.ok(after.elements.rain >= BIOME_PRESETS.sky.awakening.elements.rain);
    assert.ok(after.overall > before.overall);
  });

  it("puts each mode in its own light", () => {
    const none = new Set<string>();
    const earned = computeAwakening(none);
    const siege = sceneFor("demons", "dawn", "dawn", earned, none);
    assert.equal(siege.biome, null);
    assert.equal(siege.awakening.timeOfDay, 0.78);
    assert.deepEqual(sceneFor("lanterns", "free", "dawn", earned, none).awakening, BIOME_PRESETS.echo.awakening);
    for (const id of CHAPTER_IDS) {
      assert.deepEqual(sceneFor("journey", "free", id, earned, none), { awakening: BIOME_PRESETS[id].awakening, biome: id });
      assert.equal(sceneFor("journey", id, "dawn", earned, none).biome, id);
    }
  });

  it("always has something to stir, every 7 to 10 seconds", () => {
    for (const roll of [0, 0.5, 0.999]) {
      for (const id of CHAPTER_IDS) assert.ok(ambientLife("journey", id, roll));
      for (const mode of ["demons", "listen", "lanterns"] as const) assert.ok(ambientLife(mode, null, roll));
      assert.ok(ambientGap(roll) >= 7 && ambientGap(roll) <= 10);
    }
    assert.equal(ambientLife("journey", "sky", 0), "lightning");
  });

  it("gives coarse touch input slightly wider placement tolerance without accepting reversed strokes", () => {
    const tpl = [{ x: 0.15, y: 0.5 }, { x: 0.85, y: 0.5 }];
    const slightlyOff = [{ x: 0.15, y: 0.7 }, { x: 0.85, y: 0.7 }];
    assert.equal(checkStroke(slightlyOff, tpl).accepted, false);
    assert.equal(checkStroke(slightlyOff, tpl, { coarse: true }).accepted, true);
    const reversed = [{ x: 0.85, y: 0.5 }, { x: 0.15, y: 0.5 }];
    assert.equal(checkStroke(reversed, tpl, { coarse: true }).accepted, false);
  });
});
