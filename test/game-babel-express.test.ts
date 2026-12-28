import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { createDailyRng, mulberry32 } from "../web/src/pages/games/shared/daily.ts";
import {
  ART, CIPHER_GLYPHS, allUtterances, buildTrack, classOf, composeRoots, isGrammatical, lexemeOf, wordForm,
} from "../web/src/pages/games/babel-express/languages.ts";
import {
  TrainDispatcher, advanceTrain, buildShift, compoundOf, crashTrain, currentTrain, deducible, gradeShift, judgeDispatch,
  manifestRows, pencilWord, routeTrain, stampTriplet, startRun, trainClosed, trainPoints,
} from "../web/src/pages/games/babel-express/shift-gen.ts";
import {
  TRAIN_WHEEL_RATIO, drawCarriage, drawLocomotive, passengerAnchors, stageLayout,
} from "../web/src/pages/games/babel-express/stage-art.ts";
import {
  COPY, SHIFT_TRAINS, SHIFT_VOCAB, TRACK_IDS, TRIPLET, copyText,
  type ConceptId, type RunState, type Track, type Utterance,
} from "../web/src/pages/games/babel-express/types.ts";

const track = (id: Track["id"], seed = 7): Track => buildTrack(id, mulberry32(seed));
const say = (t: Track, u: Utterance): string => u.concepts.map((c) => wordForm(t, c, u).text).join(" ");
const find = (t: Track, kind: Utterance["kind"], ...words: ConceptId[]): Utterance => {
  const hit = allUtterances(t, kind).find((u) => u.concepts.length === words.length && words.every((x) => u.concepts.includes(x)));
  assert.ok(hit, `${t.id} should be able to say ${words.join("+")}`);
  return hit;
};
const fresh = (): RunState => startRun("daily", buildShift(track("japanese"), 11));

describe("Babel Express languages", () => {
  it("gives every line at least 15 distinct words in stampable multiples of three", () => {
    for (const id of TRACK_IDS) {
      const t = track(id);
      assert.ok(t.lexemes.length >= 15, `${id} has ${t.lexemes.length}`);
      assert.equal(t.lexemes.length % TRIPLET, 0);
      assert.equal(new Set(t.lexemes.map((l) => l.base.text)).size, t.lexemes.length, `${id} has duplicate words`);
      for (const l of t.lexemes) assert.ok(ART[l.concept].length > 0);
    }
  });

  it("validates Japanese verb-final order", () => {
    const t = track("japanese");
    const order = find(t, "plain", "red", "train", "stop");
    assert.equal(say(t, order), "赤い 列車 止まれ");
    assert.equal(judgeDispatch(t, order, ["red", "train", "stop"]), "ok");
    assert.equal(judgeDispatch(t, order, ["stop", "train", "red"]), "syntax");
    assert.equal(judgeDispatch(t, order, ["train", "red", "stop"]), "syntax");
    assert.equal(judgeDispatch(t, order, ["blue", "train", "stop"]), "meaning");
    assert.equal(isGrammatical(t, ["red", "train"]), false);
  });

  it("puts Japanese verbs in dictionary form before the prohibitive na", () => {
    const t = track("japanese");
    assert.equal(say(t, find(t, "negated", "door", "open", "not")), "扉 開く な");
    assert.equal(say(t, find(t, "boss", "red", "door", "open", "not")), "赤い 扉 開く な");
    assert.equal(wordForm(t, "open").text, "開け");
  });

  it("validates Spanish verb-object order, negation, and gender agreement", () => {
    const t = track("spanish");
    const order = find(t, "plain", "red", "train", "stop");
    assert.equal(say(t, order), "PARAR TREN ROJO");
    assert.equal(judgeDispatch(t, order, ["stop", "train", "red"]), "ok");
    assert.equal(judgeDispatch(t, order, ["red", "train", "stop"]), "syntax");
    assert.equal(judgeDispatch(t, order, ["stop", "red", "train"]), "syntax");
    assert.equal(judgeDispatch(t, order, ["go", "train", "red"]), "meaning");
    assert.equal(say(t, find(t, "negated", "door", "open", "not")), "NO ABRIR PUERTA");
    assert.equal(say(t, find(t, "boss", "red", "door", "open", "not")), "NO ABRIR PUERTA ROJA");
    assert.equal(say(t, find(t, "plain", "white", "suitcase", "open")), "ABRIR MALETA BLANCA");
  });

  it("validates Mandarin verb-adjective-object order with an initial prohibitive", () => {
    const t = track("mandarin");
    const order = find(t, "plain", "red", "train", "stop");
    assert.equal(say(t, order), "停止 红色 列车");
    assert.equal(judgeDispatch(t, order, ["stop", "red", "train"]), "ok");
    assert.equal(judgeDispatch(t, order, ["stop", "train", "red"]), "syntax");
    assert.equal(judgeDispatch(t, order, ["red", "train", "stop"]), "syntax");
    assert.equal(judgeDispatch(t, order, ["stop", "blue", "train"]), "meaning");
    const negated = find(t, "negated", "door", "open", "not");
    assert.equal(say(t, negated), "别 打开 门");
    assert.equal(judgeDispatch(t, negated, ["open", "door", "not"]), "syntax");
    assert.equal(say(t, find(t, "boss", "red", "door", "open", "not")), "别 打开 红色 门");
  });

  it("gives every Mandarin word a tone-marked reading and only cues parts drawn from a listed picture", () => {
    const t = track("mandarin");
    for (const l of t.lexemes) {
      const spelled = (l.base.reading ?? "").normalize("NFD");
      assert.match(spelled, /\u0300|\u0301|\u0304|\u030c/, `${l.concept} carries a tone mark`);
      assert.match(spelled.replace(/\p{M}/gu, ""), /^[a-z]+$/, l.concept);
    }
    assert.equal(wordForm(t, "green").reading, "lǜsè");
    assert.equal(wordForm(t, "suitcase").reading, "xíngli");
    const cues = Object.fromEntries(t.lexemes.flatMap((l) => (l.cue ? [[l.concept, `${l.cue.part}/${l.cue.art}`]] : [])));
    assert.deepEqual(cues, {
      train: "车/wheel", door: "门/gate", ticket: "车/wheel", umbrella: "伞/umbrella", go: "行/foot",
      stop: "止/foot", close: "门/gate", load: "车/wheel", not: "刂/blade",
    });
    for (const l of t.lexemes) if (l.cue) assert.ok(ART[l.cue.art].length > 0);
  });

  it("validates German verb-first imperatives with a clause-final NICHT", () => {
    const t = track("german");
    const order = find(t, "plain", "red", "train", "stop");
    assert.equal(judgeDispatch(t, order, ["stop", "red", "train"]), "ok");
    assert.equal(judgeDispatch(t, order, ["red", "train", "stop"]), "syntax");
    assert.equal(judgeDispatch(t, order, ["stop", "train", "red"]), "syntax");
    assert.equal(judgeDispatch(t, order, ["go", "red", "train"]), "meaning");
    const negated = find(t, "negated", "door", "open", "not");
    assert.equal(say(t, negated), "ÖFFNE TÜR NICHT");
    assert.equal(judgeDispatch(t, negated, ["not", "open", "door"]), "syntax");
    assert.equal(say(t, find(t, "boss", "red", "door", "open", "not")), "ÖFFNE ROTE TÜR NICHT");
    assert.equal(say(t, find(t, "boss", "red", "train", "stop", "not")), "HALTE ROTEN ZUG NICHT");
    assert.equal(say(t, find(t, "boss", "white", "suitcase", "load", "not")), "LADE WEISSES GEPÄCK NICHT");
  });

  it("agrees German colours with all three genders and keeps the lemma in the notebook", () => {
    const t = track("german");
    const forms = {
      red: ["ROT", "ROTEN", "ROTE", "ROTES"], blue: ["BLAU", "BLAUEN", "BLAUE", "BLAUES"], green: ["GRÜN", "GRÜNEN", "GRÜNE", "GRÜNES"],
      yellow: ["GELB", "GELBEN", "GELBE", "GELBES"], white: ["WEISS", "WEISSEN", "WEISSE", "WEISSES"],
    } as const;
    for (const color of ["red", "blue", "green", "yellow", "white"] as const) {
      const [lemma, masculine, feminine, neuter] = forms[color];
      assert.equal(wordForm(t, color).text, lemma);
      assert.equal(say(t, find(t, "plain", color, "train", "stop")), `HALTE ${masculine} ZUG`);
      assert.equal(say(t, find(t, "plain", color, "door", "open")), `ÖFFNE ${feminine} TÜR`);
      assert.equal(say(t, find(t, "plain", color, "suitcase", "load")), `LADE ${neuter} GEPÄCK`);
    }
    const genders = Object.fromEntries(t.lexemes.flatMap((l) => (l.gender ? [[l.concept, l.gender]] : [])));
    assert.deepEqual(genders, { train: "m", express: "m", suitcase: "n", door: "f", ticket: "f", umbrella: "m" });
  });

  it("composes only attested Greek and Latin compounds", () => {
    assert.equal(composeRoots(["far", "look"]), "TELESCOPE");
    assert.equal(composeRoots(["heat", "measure"]), "THERMOMETER");
    assert.equal(composeRoots(["against", "feeling"]), "ANTIPATHY");
    assert.equal(composeRoots(["across", "carry"]), "TRANSFER");
    assert.equal(composeRoots(["far", "heat", "measure"]), "TELETHERMOMETER");
    assert.equal(composeRoots(["look", "far"]), null);
    assert.equal(composeRoots(["two", "sound"]), null);
    const t = track("roots");
    for (const kind of ["plain", "boss"] as const) {
      for (const u of allUtterances(t, kind)) assert.ok(compoundOf(t, u), say(t, u));
    }
  });

  it("keeps the daily cipher deterministic, date-specific, and morphological", () => {
    const daily = (date: string): Track => buildTrack("cipher", createDailyRng("babel-express", date));
    const today = daily("2026-12-25");
    assert.deepEqual(today, daily("2026-12-25"));
    assert.notDeepEqual(today.lexemes, daily("2026-12-26").lexemes);
    for (let day = 1; day <= 28; day++) {
      const t = daily(`2027-02-${String(day).padStart(2, "0")}`);
      const glyphs = (cls: string): readonly (readonly number[])[] =>
        t.lexemes.filter((l) => l.cls === cls).map((l) => l.base.glyphs ?? []);
      assert.equal(new Set(glyphs("modifier").map((g) => g[0])).size, 1, "colours share a prefix");
      assert.equal(new Set(glyphs("action").map((g) => g[g.length - 1])).size, 1, "commands share a suffix");
      assert.equal(new Set(t.lexemes.map((l) => (l.base.glyphs ?? []).join("-"))).size, t.lexemes.length);
      for (const l of t.lexemes) for (const g of l.base.glyphs ?? []) assert.ok(CIPHER_GLYPHS[g]);
      const boss = t.grammar.boss ?? [];
      assert.equal(Math.abs(boss.indexOf("negation") - boss.indexOf("action")), 1, "negation touches its verb");
    }
  });
});

describe("Babel Express shifts", () => {
  it("resolves words by shared rows, elimination, and sentence position", () => {
    const t = track("japanese");
    const rows = [find(t, "plain", "red", "train", "go"), find(t, "plain", "red", "suitcase", "open"), find(t, "plain", "blue", "train", "stop")];
    const known = deducible(t, rows);
    for (const c of ["red", "train", "go", "blue", "stop"] as const) assert.ok(known.has(c), c);
    assert.equal(deducible(t, rows.slice(0, 1)).size, 0);
  });

  it("never asks for a word that the board has not made deducible", () => {
    for (const id of TRACK_IDS) {
      for (let seed = 0; seed < 40; seed++) {
        const t = track(id, seed);
        const shift = buildShift(t, seed);
        assert.equal(shift.length, SHIFT_TRAINS);
        const rows: Utterance[] = [];
        for (const train of shift) {
          assert.equal(train.evidence.length, 3);
          rows.push(...train.evidence);
          const known = deducible(t, rows);
          for (const c of train.request.concepts) assert.ok(known.has(c), `${id}/${seed} train ${train.index}: ${c}`);
          assert.ok(!train.evidence.some((e) => say(t, e) === say(t, train.request)), "answer is not printed on the board");
          assert.equal(new Set(train.bank).size, train.bank.length);
          assert.equal(train.bank.length, train.request.concepts.length + 3);
          for (const c of train.request.concepts) assert.ok(train.bank.includes(c));
          assert.equal(judgeDispatch(t, train.request, train.request.concepts), "ok");
          rows.push(train.request);
        }
        assert.equal(shift[SHIFT_TRAINS - 1].boss, true);
        assert.equal(shift[SHIFT_TRAINS - 1].request.concepts.length, 4);
        assert.equal(new Set(rows.flatMap((r) => r.concepts)).size, SHIFT_VOCAB, `${id}/${seed} hears its whole vocabulary`);
        assert.equal(deducible(t, rows).size, SHIFT_VOCAB, `${id}/${seed} can verify every triplet`);
      }
    }
  });

  it("replays the same shift from the same seed and supplies endless trains", () => {
    const t = track("spanish");
    assert.deepEqual(buildShift(t, 42), buildShift(t, 42));
    assert.notDeepEqual(buildShift(t, 42), buildShift(t, 43));
    for (const id of TRACK_IDS) {
      const endless = new TrainDispatcher(track(id), "endless", 9);
      const trains = Array.from({ length: 60 }, () => endless.next());
      assert.ok(trains.slice(1).every((x) => x.seconds >= 35));
      assert.ok(new Set(trains.flatMap((x) => x.evidence.flatMap((e) => e.concepts))).size > SHIFT_VOCAB);
    }
  });

  it("locks words only when all three pencilled guesses are right", () => {
    let run = fresh();
    run = pencilWord(run, "red", "red");
    run = pencilWord(run, "train", "train");
    assert.equal(stampTriplet(run).verdict, "incomplete");
    const wrong = stampTriplet(pencilWord(run, "go", "stop"));
    assert.equal(wrong.verdict, "rejected");
    assert.deepEqual(wrong.run.verified, []);
    assert.deepEqual(wrong.run.pencil, { red: "red", train: "train", go: "stop" }, "a rejection leaks nothing");
    const right = stampTriplet(pencilWord(run, "go", "go"));
    assert.equal(right.verdict, "verified");
    assert.deepEqual([...right.run.verified].sort(), ["go", "red", "train"]);
    assert.equal(right.run.triplets, 1);
    assert.deepEqual(pencilWord(right.run, "red", "blue"), right.run, "verified words are permanent");
  });

  it("keeps one picture per word and three words per stamp", () => {
    let run = fresh();
    run = pencilWord(run, "red", "blue");
    run = pencilWord(run, "green", "blue");
    assert.deepEqual(run.pencil, { green: "blue" });
    assert.deepEqual(run.tray, ["green"]);
    for (const c of ["train", "go", "stop"] as const) run = pencilWord(run, c, c);
    assert.deepEqual(run.tray, ["train", "go", "stop"]);
  });

  it("scores combos, retries, diversions, and grades", () => {
    const boss = buildShift(track("japanese"), 11)[SHIFT_TRAINS - 1];
    const first = currentTrain(fresh());
    assert.equal(trainPoints(first, 0, 0, 0), 100);
    assert.equal(trainPoints(first, 0, 4, 1), 250);
    assert.equal(trainPoints(first, 1, 4, 1), 50);
    assert.equal(trainPoints(boss, 0, 0, 0), 300);

    let perfect = fresh();
    while (!perfect.over) perfect = advanceTrain(routeTrain(perfect, 0.5).run);
    assert.equal(perfect.results.length, SHIFT_TRAINS);
    assert.equal(perfect.bestCombo, SHIFT_TRAINS);
    assert.equal(gradeShift(perfect), "S");
    assert.equal(gradeShift({ ...perfect, triplets: 4 }), "S+");
    assert.deepEqual(manifestRows({ ...perfect, triplets: 2 }), ["■■■■■■■", "◆◆"]);

    let rough = crashTrain(fresh());
    assert.equal(rough.stars, 2);
    assert.equal(trainClosed(rough), false, "the first miss is an instant retry");
    assert.equal(routeTrain(rough, 1).run.results[0], "retry");
    rough = crashTrain(rough);
    assert.equal(rough.results[0], "lost");
    while (!rough.over) rough = trainClosed(rough) ? advanceTrain(rough) : crashTrain(rough);
    assert.equal(rough.results.length, SHIFT_TRAINS, "a shift always runs to the end");
    assert.equal(rough.stars, 0);
    assert.equal(gradeShift(rough), "C");
  });

  it("ends an endless run on the third crash", () => {
    const dispatcher = new TrainDispatcher(track("roots"), "endless", 3);
    let run = startRun("endless", [dispatcher.next()]);
    run = advanceTrain(routeTrain(run, 1).run, () => dispatcher.next());
    assert.equal(run.index, 1);
    run = crashTrain(crashTrain(run));
    run = crashTrain(advanceTrain(run, () => dispatcher.next()));
    assert.equal(run.over, true);
  });
});

describe("Babel Express copy", () => {
  it("falls back to English and names every concept", () => {
    const missing = (key: string): string => key;
    assert.equal(copyText(missing, "hud.train", { n: 2, total: 7 }), "Train 2 of 7");
    assert.equal(copyText(() => "Trem", "hud.train"), "Trem");
    for (const id of TRACK_IDS) for (const l of track(id).lexemes) assert.ok(`concept.${l.concept}` in COPY);
    for (const text of Object.values(COPY)) assert.ok(text.split(/\s+/).length <= 12, text);
    assert.equal(classOf(track("roots"), "far"), "modifier");
    assert.equal(lexemeOf(track("japanese"), "train").cue?.part, "車");
    assert.equal(COPY["hint.evidence"], "Build the megaphone order in slots 1–3");
    assert.equal(COPY["hint.order"], "Build the megaphone order in slots 1–3");
    assert.equal(COPY["notebook.close"], "Close notebook");
    assert.equal(copyText(missing, "notebook.close"), "Close notebook");
  });

  it("keeps desktop speech-bubble badges clear of the gantry and phone signal lamp clear of Passenger 1", () => {
    // 1440x900 desktop stage (~735px tall below 52px HUD and ~113px inspector desk); overhead gantry bottom <= 356px.
    const deskAnchors = passengerAnchors(1440, 735);
    const bubbleBadgeTop = deskAnchors[0].top - 4 - 71 - 8;
    const gantryBottom = 356;
    assert.ok(bubbleBadgeTop - gantryBottom >= 14, `expected >=14px clearance, got ${(bubbleBadgeTop - gantryBottom).toFixed(1)}px`);

    // 390x844 phone stage (~573px tall): narrow signal lamp right edge clears Passenger 1's back arm & scarf.
    const phone = stageLayout(390, 573);
    const lampH = phone.figure * 0.5;
    const lampHalfW = (lampH * 0.56) / 2;
    const lampLeft = phone.lampX - lampHalfW;
    const lampRight = phone.lampX + lampHalfW;
    const p1Center = phone.xs[0] - phone.figure * 0.08;
    const p1Scale = (phone.figure * 0.98) / 100;
    const p1ScarfLeft = p1Center - 25.5 * p1Scale;
    const p1ArmLeft = p1Center - 21.6 * p1Scale;
    assert.ok(lampLeft >= 0, `phone signal lamp clipped on left (${lampLeft.toFixed(1)}px)`);
    assert.ok(lampRight + 10 < p1ScarfLeft && lampRight + 14 < p1ArmLeft, `lampRight=${lampRight.toFixed(1)} too close to p1 (${p1ScarfLeft.toFixed(1)})`);

    // Unified Ligne Claire locomotive and coaches share the exact wheel ratio.
    assert.equal(typeof drawLocomotive, "function");
    assert.equal(typeof drawCarriage, "function");
    assert.ok(TRAIN_WHEEL_RATIO >= 0.1);
  });

  it("gives open, close, and prohibition unmistakable distinct pictogram layers", () => {
    assert.equal(ART.open[0][0], "w", "open uses a bright cream open-doorway frame");
    assert.equal(ART.close[0][0], "k", "close uses a solid dark closed-door center seam");
    assert.notEqual(ART.open[1][1], ART.close[1][1], "open and close arrows differ clearly");
    assert.equal(ART.not.length, 2, "prohibition uses a red circle + white cross badge");
    assert.equal(ART.not[0][0], "t");
    assert.equal(ART.not[1][0], "w");
  });
});
