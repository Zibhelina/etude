import assert from "node:assert/strict";
import { describe, it, type TestContext } from "node:test";
import { mulberry32 } from "../web/src/pages/games/shared/daily.ts";
import { ShanshuiAudio } from "../web/src/pages/games/shanshui/audio.ts";
import {
  CHAPTERS, CURRICULUM, buildForgeChoices, calculateStars, chapterById, computeAwakening, createSession, currentEntry,
  entriesForChapter, entryByChar, entryById, isPartPlaced, requestStrokeHint, selectFreeChar, submitForgePick, submitStroke,
  submitToneGesture, submitToneKey,
  type ActionOutcome, type ShanshuiSession,
} from "../web/src/pages/games/shanshui/engine.ts";
import {
  checkStroke, isDotTemplate, resampleStroke, samplePointOnStroke, strokeLength,
} from "../web/src/pages/games/shanshui/strokes.ts";
import {
  checkToneGesture, classifyToneGesture, toneContourCurve, toneLabel,
} from "../web/src/pages/games/shanshui/tones.ts";
import {
  AWAKENING_KEYS, type ChapterId, type HanziEntry, type Point2D, type StrokeTemplate, type ToneId,
} from "../web/src/pages/games/shanshui/types.ts";
import { SHANSHUI_VOICE_MAP } from "../web/src/pages/games/shanshui/voice-map.ts";

const TONES: readonly ToneId[] = [1, 2, 3, 4, 5];
const pt = (x: number, y: number): Point2D => ({ x, y });
const near = (actual: number, expected: number, epsilon = 1e-9): void =>
  assert.ok(Math.abs(actual - expected) <= epsilon, `${actual} should be close to ${expected}`);

function entry(char: string): HanziEntry {
  const hit = entryByChar(char);
  assert.ok(hit, `${char} should be in the curriculum`);
  return hit;
}

function current(session: ShanshuiSession): HanziEntry {
  const hit = currentEntry(session);
  assert.ok(hit, "session should have a current character");
  return hit;
}

/** A plausible human attempt: shifted, scaled, and jittered. */
function humanize(tpl: StrokeTemplate, seed: number): Point2D[] {
  const rng = mulberry32(seed);
  const spread = (size: number): number => (rng() - 0.5) * 2 * size;
  const scale = 1 + spread(0.1);
  const dx = spread(0.04);
  const dy = spread(0.04);
  const mid = samplePointOnStroke(tpl, 0.5);
  return resampleStroke(tpl, 30).map((p) =>
    pt(mid.x + (p.x - mid.x) * scale + dx + spread(0.008), mid.y + (p.y - mid.y) * scale + dy + spread(0.008)));
}

function forgeAll(session: ShanshuiSession): void {
  if (session.phase !== "forge") return;
  for (const part of current(session).components ?? []) assert.ok(submitForgePick(session, part.char).ok);
}

function writeAll(session: ShanshuiSession): void {
  for (const tpl of current(session).strokes) assert.ok(submitStroke(session, tpl).ok);
}

function completeChar(session: ShanshuiSession): ActionOutcome {
  forgeAll(session);
  writeAll(session);
  return submitToneKey(session, current(session).tone);
}

function finish(session: ShanshuiSession): ActionOutcome {
  for (let guard = 0; guard < 40; guard++) {
    const outcome = completeChar(session);
    if (session.finished) return outcome;
  }
  throw new Error("session never finished");
}

const wrongTone = (e: HanziEntry): ToneId => (e.tone === 1 ? 4 : 1);

describe("Shanshui curriculum", () => {
  it("has 43 unique characters in six ordered chapters", () => {
    assert.equal(CURRICULUM.length, 43);
    assert.equal(new Set(CURRICULUM.map((e) => e.id)).size, 43);
    assert.equal(new Set(CURRICULUM.map((e) => e.char)).size, 43);
    const expected: Record<ChapterId, string> = {
      dawn: "一二三山水日月明", grove: "木林森火土竹花", bond: "人大口女子好休",
      sky: "天云雨风田电雪", echo: "门问马妈目手看", verse: "心中文我你爱学",
    };
    assert.deepEqual(CHAPTERS.map((c) => c.id), Object.keys(expected));
    CHAPTERS.forEach((chapter, i) => {
      assert.equal(chapter.index, i);
      assert.equal(chapterById(chapter.id), chapter);
      assert.equal(entriesForChapter(chapter.id).map((e) => e.char).join(""), expected[chapter.id]);
      if (i > 0) assert.ok(chapter.targetTimeOfDay > CHAPTERS[i - 1].targetTimeOfDay);
    });
    assert.equal(CURRICULUM.map((e) => e.char).join(""), Object.values(expected).join(""));
  });

  it("gives every entry complete bilingual text", () => {
    for (const e of CURRICULUM) {
      assert.equal(entryById(e.id), e);
      const texts = [e.pinyin, e.en, e.pt, e.originEn, e.originPt, e.word.hanzi, e.word.pinyin, e.word.en, e.word.pt];
      for (const part of e.components ?? []) texts.push(part.char, part.pinyin, part.en, part.pt);
      if (e.lookAlike) texts.push(e.lookAlike.char, e.lookAlike.pinyin, e.lookAlike.en, e.lookAlike.pt);
      for (const text of texts) assert.ok(text.trim().length > 0, `${e.char} has an empty text`);
      assert.ok(e.word.hanzi.includes(e.char), `${e.word.hanzi} should use ${e.char}`);
      assert.notEqual(e.lookAlike?.char, e.char);
      assert.ok(AWAKENING_KEYS.includes(e.awaken));
    }
    assert.equal(entryById("nope"), undefined);
    assert.equal(entryByChar("龙"), undefined);
  });

  it("keeps the tone number consistent with the pinyin mark", () => {
    const marks = ["\u0304", "\u0301", "\u030c", "\u0300"];
    for (const e of CURRICULUM) {
      const decomposed = e.pinyin.normalize("NFD");
      const tone = marks.findIndex((m) => decomposed.includes(m)) + 1;
      assert.equal(tone === 0 ? 5 : tone, e.tone, `${e.char} ${e.pinyin}`);
    }
  });

  it("uses the standard stroke count and well-formed templates", () => {
    const counts: Record<string, number> = {
      一: 1, 二: 2, 三: 3, 山: 3, 水: 4, 日: 4, 月: 4, 明: 8, 木: 4, 林: 8, 森: 12, 火: 4, 土: 3, 竹: 6, 花: 7,
      人: 2, 大: 3, 口: 3, 女: 3, 子: 3, 好: 6, 休: 6, 天: 4, 云: 4, 雨: 8, 风: 4, 田: 5, 电: 5, 雪: 11,
      门: 3, 问: 6, 马: 3, 妈: 6, 目: 5, 手: 4, 看: 9, 心: 4, 中: 4, 文: 4, 我: 7, 你: 7, 爱: 10, 学: 8,
    };
    for (const e of CURRICULUM) {
      assert.equal(e.strokes.length, counts[e.char], `${e.char} stroke count`);
      for (const tpl of e.strokes) {
        assert.ok(tpl.length >= 2 && tpl.length <= 5, `${e.char} control points`);
        assert.ok(strokeLength(tpl) > 0.05, `${e.char} has a degenerate stroke`);
        for (const p of tpl) {
          for (const v of [p.x, p.y]) assert.ok(v >= 0.14 && v <= 0.86, `${e.char} leaves the safe area at ${v}`);
        }
      }
    }
  });

  it("teaches every component before the compound that uses it", () => {
    const order = new Map(CURRICULUM.map((e, i) => [e.char, i]));
    CURRICULUM.forEach((e, i) => {
      if (!e.components) return;
      assert.ok(e.components.length >= 2);
      for (const part of e.components) {
        const at = order.get(part.char);
        if (at === undefined) assert.equal(`${e.char}${part.char}`, "雪彐", "only 彐 is taught through its compound");
        else assert.ok(at < i, `${part.char} must come before ${e.char}`);
      }
    });
    const recipes: Record<string, string> = {
      明: "日月", 林: "木木", 森: "木林", 好: "女子", 休: "人木", 天: "一大", 问: "门口", 妈: "女马", 看: "手目",
    };
    for (const [char, parts] of Object.entries(recipes)) {
      assert.equal(entry(char).components?.map((c) => c.char).join(""), parts);
    }
  });

  it("covers the 马/妈 minimal pair and the 你好 sandhi", () => {
    assert.equal(entry("马").lookAlike?.char, "妈");
    assert.equal(entry("妈").lookAlike?.char, "马");
    assert.equal(entry("妈").components?.find((c) => c.char === "马")?.role, "sound");
    const { word } = entry("你");
    assert.equal(word.hanzi, "你好");
    assert.match(word.sandhiNoteEn ?? "", /ní hǎo/);
    assert.match(word.sandhiNotePt ?? "", /ní hǎo/);
  });
});

describe("Shanshui stroke geometry", () => {
  it("resamples evenly and keeps the endpoints", () => {
    const tpl = [pt(0, 0), pt(0.6, 0), pt(0.6, 0.4)];
    near(strokeLength(tpl), 1);
    const out = resampleStroke(tpl, 11);
    assert.equal(out.length, 11);
    assert.deepEqual(out[0], tpl[0]);
    near(out[10].x, 0.6);
    near(out[10].y, 0.4);
    for (let i = 1; i < out.length; i++) near(strokeLength([out[i - 1], out[i]]), 0.1, 1e-6);
    assert.equal(resampleStroke(tpl).length, 24);
  });

  it("handles empty, single-point, and duplicated input", () => {
    assert.deepEqual(resampleStroke([]), []);
    assert.deepEqual(resampleStroke([pt(0.3, 0.4)], 3), [pt(0.3, 0.4), pt(0.3, 0.4), pt(0.3, 0.4)]);
    const out = resampleStroke([pt(0, 0), pt(0, 0), pt(1, 0), pt(1, 0)], 5);
    out.forEach((p, i) => near(p.x, i / 4));
    assert.equal(strokeLength([]), 0);
  });

  it("samples the ghost brush by arc length and clamps t", () => {
    const tpl = [pt(0, 0), pt(0.6, 0), pt(0.6, 0.4)];
    near(samplePointOnStroke(tpl, 0.3).x, 0.3);
    near(samplePointOnStroke(tpl, 0.8).y, 0.2);
    assert.deepEqual(samplePointOnStroke(tpl, -1), pt(0, 0));
    near(samplePointOnStroke(tpl, 2).y, 0.4);
  });
});

describe("Shanshui stroke recognition", () => {
  const each = (fn: (tpl: StrokeTemplate, label: string, seed: number) => void): void => {
    CURRICULUM.forEach((e, c) => e.strokes.forEach((tpl, i) => fn(tpl, `${e.char} stroke ${i + 1}`, c * 100 + i)));
  };

  it("accepts every template drawn exactly, even in strict mode", () => {
    each((tpl, label) => {
      for (const strict of [false, true]) {
        const result = checkStroke(tpl, tpl, { strict });
        assert.equal(result.reason, "ok", label);
        near(result.accuracy, 1, 1e-6);
      }
    });
  });

  it("accepts natural variation on every stroke", () => {
    each((tpl, label, seed) => {
      for (let n = 0; n < 8; n++) {
        const result = checkStroke(humanize(tpl, seed * 10 + n), tpl);
        assert.equal(result.reason, "ok", label);
        assert.ok(result.accepted && result.accuracy > 0.2 && result.accuracy <= 1, `${label}: ${result.accuracy}`);
      }
    });
  });

  it("rejects every non-dot stroke drawn backwards", () => {
    each((tpl, label) => {
      if (isDotTemplate(tpl)) return;
      const result = checkStroke([...tpl].reverse(), tpl);
      assert.equal(result.accepted, false, label);
      assert.equal(result.reason, "wrong-direction", label);
    });
  });

  it("takes a tap or a short flick for a dot, but only in place", () => {
    const dot = entry("雨").strokes[4];
    assert.ok(isDotTemplate(dot));
    assert.ok(!isDotTemplate(entry("一").strokes[0]));
    const center = samplePointOnStroke(dot, 0.5);
    assert.ok(checkStroke([center], dot).accepted);
    assert.ok(checkStroke([...dot].reverse(), dot).accepted);
    assert.equal(checkStroke([pt(center.x + 0.3, center.y)], dot).reason, "out-of-place");
    assert.equal(checkStroke([pt(0.15, 0.5), pt(0.6, 0.55)], dot).reason, "wrong-shape");
  });

  it("explains why a stroke was rejected", () => {
    const line = entry("一").strokes[0];
    assert.equal(checkStroke([], line).reason, "too-short");
    assert.equal(checkStroke([pt(NaN, 0.5)], line).reason, "too-short");
    assert.equal(checkStroke([pt(0.5, 0.5), pt(0.55, 0.5)], line).reason, "too-short");
    assert.equal(checkStroke([pt(0.15, 0.85), pt(0.85, 0.85)], line).reason, "out-of-place");
    assert.equal(checkStroke([pt(0.25, 0.25), pt(0.75, 0.78)], line).reason, "wrong-shape");
    const zigzag = [pt(0.15, 0.5), pt(0.35, 0.2), pt(0.5, 0.8), pt(0.65, 0.2), pt(0.85, 0.5)];
    assert.equal(checkStroke(zigzag, line).reason, "wrong-shape");
    const corner = entry("口").strokes[1];
    assert.equal(checkStroke([corner[0], corner[2]], corner).reason, "wrong-shape");
  });

  it("rejects cut corners but tolerates a missing hook", () => {
    for (const [char, index] of [["口", 1], ["日", 1], ["山", 1], ["女", 0], ["马", 0]] as const) {
      const tpl = entry(char).strokes[index];
      assert.equal(checkStroke([tpl[0], tpl[tpl.length - 1]], tpl).accepted, false, `${char} corner`);
    }
    for (const [char, index] of [["水", 0], ["月", 1], ["子", 1], ["竹", 5], ["门", 2], ["你", 3], ["我", 4]] as const) {
      const tpl = entry(char).strokes[index];
      assert.equal(checkStroke(tpl.slice(0, -1), tpl).reason, "ok", `${char} without its hook`);
    }
  });

  it("is less forgiving in strict mode", () => {
    const line = entry("一").strokes[0];
    const shifted = line.map((p) => pt(p.x, p.y + 0.16));
    assert.ok(checkStroke(shifted, line).accepted);
    assert.equal(checkStroke(shifted, line, { strict: true }).accepted, false);
  });

  it("scores a neat stroke above a sloppy one", () => {
    const line = entry("一").strokes[0];
    const sloppy = line.map((p) => pt(p.x + 0.03, p.y + 0.08));
    assert.ok(checkStroke(line, line).accuracy > checkStroke(sloppy, line).accuracy);
  });
});

describe("Shanshui tone gestures", () => {
  const drawn: Record<ToneId, Point2D[]> = {
    1: [pt(0.1, 0.3), pt(0.5, 0.32), pt(0.9, 0.29)],
    2: [pt(0.2, 0.8), pt(0.5, 0.55), pt(0.8, 0.2)],
    3: [pt(0.1, 0.4), pt(0.3, 0.7), pt(0.45, 0.8), pt(0.65, 0.6), pt(0.85, 0.25)],
    4: [pt(0.2, 0.2), pt(0.5, 0.5), pt(0.75, 0.85)],
    5: [pt(0.5, 0.5), pt(0.51, 0.51)],
  };

  it("recognizes all five tones in normalized and pixel coordinates", () => {
    for (const tone of TONES) {
      const pixels = drawn[tone].map((p) => pt(p.x * 400, p.y * 400));
      for (const points of [drawn[tone], pixels]) {
        for (const expected of TONES) {
          const result = checkToneGesture(points, expected);
          assert.equal(result.detected, tone);
          assert.equal(result.matches, expected === tone, `drew ${tone}, expected ${expected}`);
        }
      }
    }
  });

  it("recognizes its own model contours, with hand jitter", () => {
    const rng = mulberry32(5);
    for (const tone of TONES) {
      const curve = toneContourCurve(tone);
      assert.equal(curve.length, 48);
      for (const p of curve) assert.ok(p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1);
      assert.ok(checkToneGesture(curve, tone).matches, `model contour ${tone}`);
      const noisy = curve.map((p) => pt(p.x + (rng() - 0.5) * 0.02, p.y + (rng() - 0.5) * 0.02));
      assert.ok(checkToneGesture(noisy, tone).matches, `noisy contour ${tone}`);
    }
  });

  it("ignores a small hook at either end of a rise or fall", () => {
    assert.equal(classifyToneGesture([pt(0.2, 0.7), pt(0.25, 0.74), pt(0.8, 0.2)]).detected, 2);
    assert.equal(classifyToneGesture([pt(0.2, 0.2), pt(0.75, 0.8), pt(0.8, 0.74)]).detected, 4);
  });

  it("does not match gestures drawn right to left, humps, or nothing", () => {
    assert.equal(checkToneGesture([...drawn[1]].reverse(), 1).matches, false);
    assert.equal(checkToneGesture([pt(0.1, 0.8), pt(0.5, 0.1), pt(0.9, 0.8)], 1).matches, false);
    for (const tone of TONES) assert.equal(checkToneGesture([], tone).matches, false);
  });

  it("labels each tone in both languages", () => {
    assert.equal(TONES.map((t) => toneLabel(t).mark).join(""), "ˉˊˇˋ·");
    for (const tone of TONES) assert.ok(toneLabel(tone).en && toneLabel(tone).pt);
  });
});

describe("Shanshui Radical Forge", () => {
  it("offers 4-5 distinct tablets containing every component", () => {
    for (const e of CURRICULUM) {
      if (!e.components) {
        assert.deepEqual(buildForgeChoices(e, 1), []);
        continue;
      }
      for (let seed = 0; seed < 25; seed++) {
        const chars = buildForgeChoices(e, seed).map((c) => c.char);
        assert.ok(chars.length >= 4 && chars.length <= 5, `${e.char}: ${chars.join("")}`);
        assert.equal(new Set(chars).size, chars.length);
        assert.ok(!chars.includes(e.char));
        for (const part of e.components) assert.ok(chars.includes(part.char));
        assert.deepEqual(buildForgeChoices(e, seed).map((c) => c.char), chars);
      }
    }
    const orders = Array.from({ length: 10 }, (_, seed) => buildForgeChoices(entry("明"), seed).map((c) => c.char).join(""));
    assert.ok(new Set(orders).size > 1);
  });

  it("accepts components in any order and then opens writing", () => {
    const session = createSession("free", []);
    selectFreeChar(session, entry("明").id);
    assert.equal(session.phase, "forge");
    assert.equal(submitStroke(session, entry("明").strokes[0]).ok, false);
    const first = submitForgePick(session, "月");
    assert.deepEqual(first.audio, [{ kind: "forge-pick", step: 1 }]);
    const second = submitForgePick(session, "日");
    assert.ok(second.audio.some((a) => a.kind === "forge-complete"));
    assert.deepEqual(second.world, [{ kind: "forge-flash", char: "明" }]);
    assert.equal(session.phase, "write");
  });

  it("needs a repeated component twice and counts wrong picks", () => {
    const session = createSession("free", []);
    selectFreeChar(session, entry("林").id);
    const miss = submitForgePick(session, "火");
    assert.equal(miss.ok, false);
    assert.deepEqual(miss.audio, [{ kind: "forge-miss" }]);
    assert.equal(session.mistakes, 1);
    assert.ok(submitForgePick(session, "木").ok);
    assert.equal(session.phase, "forge");
    assert.ok(submitForgePick(session, "木").ok);
    assert.equal(session.phase, "write");

    selectFreeChar(session, entry("明").id);
    submitForgePick(session, "日");
    assert.equal(submitForgePick(session, "日").ok, false);
  });

  it("ignores a component that is already in place", () => {
    const session = createSession("free", []);
    selectFreeChar(session, entry("明").id);
    submitForgePick(session, "日");
    assert.deepEqual(submitForgePick(session, "日"), { ok: false, audio: [], world: [] });
    assert.equal(session.mistakes, 0);
    assert.equal(session.slips, 0);
    assert.deepEqual(session.forged, ["日"]);

    assert.equal(isPartPlaced(entry("林"), ["木"], "木"), false);
    assert.equal(isPartPlaced(entry("林"), ["木", "木"], "木"), true);
    assert.equal(isPartPlaced(entry("林"), ["木"], "火"), false);
    assert.equal(isPartPlaced(entry("一"), [], "一"), false);
  });
});

describe("Shanshui session", () => {
  it("runs a character from writing to tone to awakening", () => {
    const session = createSession("dawn", []);
    const one = current(session);
    assert.equal(one.char, "一");
    assert.equal(session.phase, "write");
    assert.equal(submitToneKey(session, 1).ok, false);
    assert.equal(submitForgePick(session, "一").ok, false);
    assert.equal(session.mistakes, 0);

    const wrote = submitStroke(session, humanize(one.strokes[0], 3));
    assert.deepEqual(wrote.audio, [{ kind: "stroke-ok", strokeIndex: 0 }]);
    assert.equal(wrote.world[0].kind, "stroke-spark");
    assert.equal(session.phase, "tone");

    const done = submitToneGesture(session, toneContourCurve(1));
    assert.ok(done.ok);
    assert.equal(done.completedChar, one);
    assert.equal(done.completedChapter, undefined);
    assert.deepEqual(done.audio.map((a) => a.kind), ["tone-ok", "char-complete", "world-awaken"]);
    assert.deepEqual(done.world.map((w) => w.kind), ["tone-arc", "talisman-launch", "awaken"]);
    assert.ok(session.mastered.has(one.id));
    assert.equal(current(session).char, "二");
  });

  it("clears every chapter cleanly with three stars and no revisits", () => {
    for (const { id } of CHAPTERS) {
      const session = createSession(id, []);
      const size = entriesForChapter(id).length;
      const last = finish(session);
      assert.equal(last.completedChapter, true);
      assert.deepEqual(last.audio.at(-1), { kind: "chapter-clear", stars: 3 });
      assert.equal(session.queue.length, size);
      assert.equal(session.combo, size);
      assert.ok(session.score > 0);
      assert.equal(currentEntry(session), null);
      assert.equal(submitToneKey(session, 1).ok, false);
      assert.equal(requestStrokeHint(session).ok, false);
    }
  });

  it("rejects bad strokes without advancing and forgives stray taps", () => {
    const session = createSession("dawn", []);
    const [tpl] = current(session).strokes;
    const reversed = submitStroke(session, [...tpl].reverse());
    assert.equal(reversed.strokeResult?.reason, "wrong-direction");
    assert.deepEqual(reversed.audio, [{ kind: "stroke-miss" }]);
    assert.equal(session.strokeIndex, 0);
    assert.equal(session.mistakes, 1);
    assert.equal(submitStroke(session, [pt(0.5, 0.5)]).strokeResult?.reason, "too-short");
    assert.equal(session.mistakes, 1);
  });

  it("reports the wrong tone that was drawn", () => {
    const session = createSession("dawn", []);
    writeAll(session);
    const miss = submitToneGesture(session, toneContourCurve(4));
    assert.equal(miss.ok, false);
    assert.equal(miss.toneResult?.detected, 4);
    assert.deepEqual(miss.world[0], { kind: "tone-arc", tone: 4, success: false });
    assert.equal(session.phase, "tone");
    assert.equal(session.stats.one.toneMisses, 1);
    assert.ok(submitToneKey(session, 1).ok);
    assert.equal(session.combo, 0);
  });

  it("forgives a stray tap on the tone pad and keeps the combo", () => {
    const session = createSession("dawn", []);
    completeChar(session);
    writeAll(session);
    const score = session.score;
    for (const tap of [[pt(0.5, 0.5)], [pt(0.5, 0.5), pt(0.53, 0.52)]]) {
      const outcome = submitToneGesture(session, tap);
      assert.equal(outcome.ok, false);
      assert.equal(outcome.forgiven, true);
      assert.equal(outcome.toneResult?.detected, 5);
      assert.deepEqual([outcome.audio, outcome.world], [[], []]);
    }
    assert.equal(session.phase, "tone");
    assert.deepEqual([session.mistakes, session.slips, session.combo, session.score], [0, 0, 1, score]);
    assert.equal(session.stats.two?.toneMisses ?? 0, 0);

    assert.equal(submitToneGesture(session, toneContourCurve(1)).forgiven, undefined);
    assert.equal(session.mistakes, 1);
  });

  it("brings a character back once after two mistakes, without the forge", () => {
    const session = createSession("dawn", []);
    while (current(session).char !== "明") completeChar(session);
    submitForgePick(session, "山");
    submitForgePick(session, "水");
    assert.equal(completeChar(session).completedChapter, undefined);

    assert.equal(session.finished, false);
    assert.deepEqual(session.queue.at(-1), { entryId: entry("明").id, revisit: true });
    assert.equal(current(session).char, "明");
    assert.equal(session.phase, "write");
    writeAll(session);
    for (let i = 0; i < 3; i++) submitToneKey(session, wrongTone(current(session)));
    assert.equal(submitToneKey(session, 2).completedChapter, true);
    assert.equal(session.queue.length, 9);
  });

  it("brings a character back after a hint, but not after one mistake", () => {
    const session = createSession("dawn", []);
    submitStroke(session, [...current(session).strokes[0]].reverse());
    completeChar(session);
    const hint = requestStrokeHint(session);
    assert.ok(hint.ok);
    assert.equal(session.hintStroke, 0);
    requestStrokeHint(session);
    assert.equal(session.hints, 1);
    finish(session);
    assert.deepEqual(session.queue.filter((q) => q.revisit).map((q) => q.entryId), [entry("二").id]);
  });

  it("lowers the stars as slips add up", () => {
    const session = createSession("dawn", []);
    const slip = (times: number): void => {
      for (let i = 0; i < times; i++) submitStroke(session, [...current(session).strokes[0]].reverse());
    };
    slip(2);
    assert.equal(calculateStars(session), 3);
    slip(1);
    assert.equal(calculateStars(session), 2);
    slip(9);
    assert.equal(calculateStars(session), 2);
    slip(1);
    assert.equal(calculateStars(session), 1);
  });

  it("lets free play pick any character and keeps going", () => {
    const session = createSession("free", ["one", "two", "bogus"]);
    assert.deepEqual([...session.mastered], ["one", "two"]);
    assert.equal(current(session).char, "三");
    assert.ok(selectFreeChar(session, entry("学").id).ok);
    requestStrokeHint(session);
    const done = completeChar(session);
    assert.equal(done.completedChar?.char, "学");
    assert.equal(done.completedChapter, undefined);
    assert.equal(session.finished, false);
    assert.equal(current(session).char, "一");
    assert.equal(selectFreeChar(session, "bogus").ok, false);
    assert.equal(selectFreeChar(createSession("dawn", []), "one").ok, false);
  });
});

describe("Shanshui awakening", () => {
  it("starts dark and ends fully lit", () => {
    const empty = computeAwakening(new Set());
    assert.equal(empty.overall, 0);
    near(empty.timeOfDay, 0.12);
    const full = computeAwakening(new Set(CURRICULUM.map((e) => e.id)));
    assert.equal(full.overall, 1);
    near(full.timeOfDay, 1);
    for (const key of AWAKENING_KEYS) {
      assert.equal(empty.elements[key], 0);
      assert.equal(full.elements[key], 1, `${key} should be reachable`);
    }
  });

  it("only ever grows as characters are mastered", () => {
    const mastered = new Set<string>();
    let before = computeAwakening(mastered);
    for (const e of CURRICULUM) {
      mastered.add(e.id);
      const after = computeAwakening(mastered);
      assert.ok(after.overall > before.overall && after.timeOfDay > before.timeOfDay);
      assert.ok(after.elements[e.awaken] > before.elements[e.awaken], `${e.char} should light ${e.awaken}`);
      for (const key of AWAKENING_KEYS) assert.ok(after.elements[key] >= before.elements[key] && after.elements[key] <= 1);
      before = after;
    }
  });

  it("moves the hour through the active chapter and ignores unknown ids", () => {
    const sky = new Set(entriesForChapter("sky").map((e) => e.id));
    near(computeAwakening(new Set(), "sky").timeOfDay, chapterById("bond").targetTimeOfDay);
    near(computeAwakening(sky, "sky").timeOfDay, chapterById("sky").targetTimeOfDay);
    assert.equal(computeAwakening(new Set(["bogus"])).overall, 0);
  });
});

describe("Shanshui audio while pausing", () => {
  it("silences the tone contour with the valley", () => {
    const silenced: string[] = [];
    const gain = (name: string) => ({ gain: { setTargetAtTime: (value: number) => value === 0 && silenced.push(name) } });
    const audio = new ShanshuiAudio();
    audio.hush();
    Object.assign(audio, {
      graph: { ctx: { currentTime: 0 }, ambience: gain("ambience"), sfx: { gain: { cancelScheduledValues() {}, setTargetAtTime() {} } } },
      contourGate: gain("contour"),
    });
    audio.hush();
    assert.deepEqual(silenced, ["ambience", "contour"]);
  });

  it("cancels only speech that is still its own", (t) => {
    class Utterance {
      onend: (() => void) | null = null;
      onerror: (() => void) | null = null;
    }
    const spoken: Utterance[] = [];
    let cancels = 0;
    const fakes = {
      SpeechSynthesisUtterance: Utterance,
      speechSynthesis: { getVoices: () => [{ lang: "zh-CN" }], speak: (u: Utterance) => spoken.push(u), cancel: () => cancels++ },
    };
    for (const [name, value] of Object.entries(fakes)) {
      const before = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, { value, configurable: true });
      t.after(() => (before ? Object.defineProperty(globalThis, name, before) : Reflect.deleteProperty(globalThis, name)));
    }
    const audio = new ShanshuiAudio();
    audio.speakMandarin("一", 1);
    audio.speakMandarin("二", 4);
    assert.equal(cancels, 1);
    // The first utterance ends late, after the second took its place.
    spoken[0].onerror?.();
    audio.hush();
    assert.equal(cancels, 2);
    audio.speakMandarin("三", 1);
    spoken[2].onend?.();
    audio.hush();
    assert.equal(cancels, 2);
  });
});

describe("Shanshui recorded voice", () => {
  interface Played { offset: number; duration: number; stopped: boolean }

  /** A small Web Audio stand-in: the context starts suspended and records every slice of the sprite that plays. */
  function setup(t: TestContext, { ok = true, state = "suspended" } = {}) {
    const log = { clips: [] as Played[], contours: 0, plucks: 0, fetches: 0, decodes: 0, ambience: [] as number[], sfxDuck: [] as number[] };
    const sprite = {};
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const param = () => ({ cancelScheduledValues() {}, setValueAtTime() {}, setTargetAtTime() {}, linearRampToValueAtTime() {}, setValueCurveAtTime() {} });
    class FakeNode {
      gain = param();
      frequency = param();
      playbackRate = param();
      connect<T>(to: T): T { return to; }
      disconnect() {}
      start() {}
      stop() {}
    }
    class Source extends FakeNode {
      private readonly buffer: unknown;
      private clip: Played | null = null;
      constructor(_ctx: unknown, options: { buffer: unknown }) {
        super();
        this.buffer = options.buffer;
      }
      override start(_when?: number, offset = 0, duration = 0) {
        if (this.buffer === "string") log.plucks++;
        if (this.buffer !== sprite) return;
        this.clip = { offset, duration, stopped: false };
        log.clips.push(this.clip);
      }
      override stop() {
        if (this.clip) this.clip.stopped = true;
      }
    }
    class Oscillator extends FakeNode {
      override start() { log.contours++; }
    }
    const ctx = {
      state, currentTime: 0, allowed: true,
      createGain: () => new FakeNode(),
      async resume() {
        if (!this.allowed) throw new Error("no gesture yet");
        this.state = "running";
      },
      async close() {},
      async decodeAudioData() { log.decodes++; return sprite; },
    };
    const fakes = {
      AudioContext: class {}, GainNode: FakeNode, BiquadFilterNode: FakeNode, AudioBufferSourceNode: Source, OscillatorNode: Oscillator,
      fetch: async () => {
        log.fetches++;
        await gate;
        return { ok, status: ok ? 200 : 404, arrayBuffer: async () => new ArrayBuffer(0) };
      },
    };
    for (const [name, value] of Object.entries(fakes)) {
      const before = Object.getOwnPropertyDescriptor(globalThis, name);
      Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
      t.after(() => (before ? Object.defineProperty(globalThis, name, before) : Reflect.deleteProperty(globalThis, name)));
    }
    const audio = new ShanshuiAudio("voice.mp3");
    const ambience = { gain: { setTargetAtTime: (value: number) => log.ambience.push(value) } };
    const sfx = { gain: { cancelScheduledValues() {}, setTargetAtTime: (value: number) => log.sfxDuck.push(value) } };
    const strings = { get: () => "string" };
    const node = () => new FakeNode();
    Object.assign(audio, {
      graph: { ctx, ambience, sfx, strings, master: node(), hall: node(), waterGain: node(), windTone: node(), windGain: node(), rainGain: node() },
    });
    return { audio, log, ctx, release };
  }
  const settle = () => new Promise((resolve) => setTimeout(resolve, 5));

  it("has a well-formed clip for every character and example word", () => {
    for (const e of CURRICULUM) {
      for (const text of [e.char, e.word.hanzi]) assert.ok(SHANSHUI_VOICE_MAP[text], `${text} has no recording`);
    }
    let end = 0;
    for (const [text, [start, duration]] of Object.entries(SHANSHUI_VOICE_MAP)) {
      assert.ok(duration > 0.1, `${text} is too short`);
      // Playback runs 40 ms past each clip, which must not reach the next word.
      assert.ok(start === 0 || start >= end + 0.04, `${text} overlaps the clip before it`);
      end = start + duration;
    }
  });

  it("plays the exact slice, without the flute, once a suspended context runs and the sprite loads", async (t) => {
    const { audio, log, release } = setup(t);
    audio.unlock();
    audio.speakMandarin("山", 1);
    assert.equal(log.clips.length, 0);
    release();
    await settle();
    const [start, duration] = SHANSHUI_VOICE_MAP["山"];
    assert.deepEqual(log.clips, [{ offset: start, duration: duration + 0.04, stopped: false }]);
    assert.deepEqual([log.contours, log.fetches, log.decodes], [0, 1, 1]);
  });

  it("only speaks the latest word, and each new word stops the last", async (t) => {
    const { audio, log, release } = setup(t);
    audio.speakMandarin("一", 1);
    audio.speakMandarin("二", 4);
    release();
    await settle();
    assert.deepEqual(log.clips.map((c) => c.offset), [SHANSHUI_VOICE_MAP["二"][0]]);
    assert.equal(log.fetches, 1);
    audio.speakMandarin("三", 1);
    await settle();
    assert.deepEqual(log.clips.map((c) => c.stopped), [true, false]);
  });

  for (const [name, silence] of [
    ["hush", (a: ShanshuiAudio) => a.hush()],
    ["mute", (a: ShanshuiAudio) => a.setMuted(true)],
    ["dispose", (a: ShanshuiAudio) => a.dispose()],
  ] as const) {
    it(`silences a playing word and a loading word on ${name}`, async (t) => {
      const playing = setup(t);
      playing.release();
      playing.audio.speakMandarin("山", 1);
      await settle();
      silence(playing.audio);
      assert.deepEqual(playing.log.clips.map((c) => c.stopped), [true]);

      const loading = setup(t);
      loading.audio.speakMandarin("山", 1);
      silence(loading.audio);
      loading.release();
      await settle();
      assert.equal(loading.log.clips.length, 0);
    });
  }

  it("falls back to the flute when the sprite fails, and for contour-only requests", async (t) => {
    t.mock.method(console, "warn", () => undefined);
    const broken = setup(t, { ok: false });
    broken.release();
    broken.audio.speakMandarin("山", 1);
    await settle();
    assert.deepEqual([broken.log.clips.length, broken.log.contours], [0, 1]);

    const working = setup(t);
    working.release();
    working.audio.speakMandarin("山", 1, { contourOnly: true });
    await settle();
    assert.deepEqual([working.log.clips.length, working.log.contours], [0, 1]);
  });

  it("keeps sounds from before the first gesture and plays them when the context starts", async (t) => {
    const { audio, log, ctx } = setup(t);
    ctx.allowed = false;
    audio.updateAmbience(0.5, 0);
    audio.playEvent({ kind: "stroke-ok", strokeIndex: 0 });
    await settle();
    assert.deepEqual([log.plucks, log.ambience.length], [0, 0]);
    ctx.allowed = true;
    audio.playEvent({ kind: "stroke-ok", strokeIndex: 1 });
    await settle();
    assert.equal(log.plucks, 2);
    assert.deepEqual(log.ambience, [1]);
  });

  it("does not bring the valley back when it was hushed before the context started", async (t) => {
    const { audio, log } = setup(t);
    audio.updateAmbience(0.5, 0);
    audio.hush();
    await settle();
    assert.deepEqual(log.ambience, [0]);
  });

  it("ducks sound effects while a recorded word is speaking and restores them afterward", async (t) => {
    const { audio, log, release } = setup(t, { state: "running" });
    release();
    audio.speakMandarin("山", 1);
    await settle();
    const [ducked, restored] = log.sfxDuck.slice(-2);
    assert.ok(log.sfxDuck.length >= 2 && ducked < restored, `expected ducked (${ducked}) < restored (${restored})`);
  });
});
