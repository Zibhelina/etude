import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  CHAMBERS,
  COMPOSER_PRESETS,
  beatFrequency,
  bellSteps,
  centsBetween,
  chordProportion,
  composerChamber,
  consonance,
  equalFrequency,
  frequencyOf,
  goalMet,
  identifyChord,
  intervalName,
  isConsonantPair,
  noteName,
  overtoneBeat,
  ratioBetween,
  readHarmony,
  roughness,
  stepPitch,
  type Chamber,
  type Goal,
} from "../web/src/pages/games/sonora/acoustics.ts";

const near = (a: number, b: number, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} is not within ${eps} of ${b}`);

/** Shortest number of tuning steps from a voicing to the goal, using only moves the player has. */
function solve(chamber: Chamber, goal: Goal, start: readonly number[]): { moves: number; state: number[] } | null {
  const seen = new Set([start.join()]);
  let frontier = [[...start]];
  for (let moves = 0; frontier.length; moves++) {
    const next: number[][] = [];
    for (const state of frontier) {
      if (goalMet(goal, state, chamber.tonic)) return { moves, state };
      chamber.bells.forEach((bell, i) => {
        for (const dir of [1, -1] as const) {
          const moved = [...state];
          moved[i] = stepPitch(chamber, bell, state[i]!, dir);
          const key = moved.join();
          if (seen.has(key)) continue;
          seen.add(key);
          next.push(moved);
        }
      });
    }
    frontier = next;
  }
  return null;
}

describe("sonora pitch and ratios", () => {
  it("matches concert pitch in equal temperament", () => {
    near(equalFrequency(69), 440);
    near(equalFrequency(60), 261.6255653, 1e-6);
    assert.equal(noteName(60), "C4");
    assert.equal(noteName(59), "B3");
  });

  it("produces exact just ratios", () => {
    const expected: [number, string][] = [[0, "1:1"], [3, "6:5"], [4, "5:4"], [5, "4:3"], [7, "3:2"], [12, "2:1"]];
    for (const [semis, text] of expected) {
      const r = ratioBetween(60, 60 + semis, 60);
      assert.equal(`${r.n}:${r.d}`, text);
      near(frequencyOf(60 + semis, 60) / frequencyOf(60, 60), r.n / r.d, 1e-12);
    }
  });

  it("handles pitches below the tonic", () => {
    near(frequencyOf(55, 60) / frequencyOf(60, 60), 3 / 4, 1e-12);
    near(frequencyOf(48, 60) * 2, frequencyOf(60, 60), 1e-9);
  });

  it("stays within a comma of equal temperament", () => {
    for (let m = 48; m <= 84; m++) assert.ok(Math.abs(centsBetween(frequencyOf(m, 60), frequencyOf(m, 60, "equal"))) < 22);
    near(centsBetween(frequencyOf(64, 60, "equal"), frequencyOf(64, 60)), -13.686, 0.01);
  });
});

describe("sonora beating and roughness", () => {
  it("beats at the difference of two frequencies", () => {
    assert.equal(beatFrequency(440, 443), 3);
    assert.equal(beatFrequency(443, 440), 3);
  });

  it("is still for every pure interval and beats when tempered or dissonant", () => {
    const c = frequencyOf(60, 60);
    for (const semis of [3, 4, 5, 7, 8, 9, 12, 19, 24]) near(overtoneBeat(c, frequencyOf(60 + semis, 60)), 0, 1e-6);
    const tempered = overtoneBeat(equalFrequency(60), equalFrequency(67));
    assert.ok(tempered > 0.5 && tempered < 1.5, `tempered fifth beats at ${tempered}`);
    for (const semis of [1, 2, 6, 10, 11]) assert.ok(overtoneBeat(c, frequencyOf(60 + semis, 60)) > 5);
  });

  it("orders intervals by sensory roughness", () => {
    const r = (semis: number) => roughness([frequencyOf(60, 60), frequencyOf(60 + semis, 60)]);
    assert.ok(r(12) < r(7), "octave < fifth");
    assert.ok(r(7) < r(5), "fifth < fourth");
    assert.ok(r(7) < r(4), "fifth < major third");
    assert.ok(r(5) < r(6), "fourth < tritone");
    assert.ok(r(12) < r(6) && r(7) < r(6), "octave and fifth < tritone");
    assert.ok(r(6) < r(1), "tritone < minor second");
    assert.ok(consonance([261.6, 523.2]) > consonance([261.6, 277.2]));
    assert.equal(consonance([440]), 1);
  });

  it("classes pairs the way the filaments show them", () => {
    for (const s of [0, 3, 4, 5, 7, 8, 9, 12, 19]) assert.equal(isConsonantPair(60, 60 + s), true);
    for (const s of [1, 2, 6, 10, 11, 13]) assert.equal(isConsonantPair(60 + s, 60), false);
  });
});

describe("sonora recognition", () => {
  it("names intervals, including compound ones", () => {
    assert.equal(intervalName(60, 67), "Perfect 5th");
    assert.equal(intervalName(67, 60), "Perfect 5th");
    assert.equal(intervalName(60, 64), "Major 3rd");
    assert.equal(intervalName(60, 66), "Tritone");
    assert.equal(intervalName(60, 72), "Octave");
    assert.equal(intervalName(48, 67), "Perfect 12th");
  });

  it("recognizes chords in any inversion and doubling", () => {
    const cases: [number[], number, string, number][] = [
      [[60, 64, 67], 0, "major", 0],
      [[64, 67, 72], 0, "major", 1],
      [[48, 55, 60, 64], 0, "major", 0],
      [[57, 60, 64], 9, "minor", 0],
      [[60, 65, 67], 0, "sus4", 0],
      [[60, 62, 67], 0, "sus2", 0],
      [[55, 59, 62, 65], 7, "dom7", 0],
      [[50, 55, 59, 65], 7, "dom7", 2],
      [[60, 64, 67, 71], 0, "maj7", 0],
      [[57, 60, 64, 67], 9, "min7", 0],
      [[59, 62, 65], 11, "diminished", 0],
      [[60, 64, 68], 0, "augmented", 0],
      [[60, 67], 0, "power", 0],
    ];
    for (const [midis, root, quality, inversion] of cases) {
      const chord = identifyChord(midis);
      assert.deepEqual([chord?.root, chord?.quality, chord?.inversion], [root, quality, inversion], midis.join());
    }
    assert.equal(identifyChord([60, 61, 62]), null);
    assert.equal(identifyChord([60]), null);
  });

  it("reduces chords to whole-number proportions", () => {
    assert.deepEqual(chordProportion([60, 64, 67], 60), [4, 5, 6]);
    assert.deepEqual(chordProportion([57, 60, 64], 57), [10, 12, 15]);
    assert.deepEqual(chordProportion([60, 65, 67], 60), [6, 8, 9]);
    assert.deepEqual(chordProportion([48, 60, 67, 72], 48), [1, 2, 3, 4]);
    assert.deepEqual(chordProportion([55, 59, 62, 65], 60), [36, 45, 54, 64]);
  });

  it("writes the telemetry line", () => {
    const fifth = readHarmony([67, 60], 60);
    assert.ok(fifth);
    assert.equal(`${fifth.notes} · ${fifth.name} · ${fifth.ratio} · ${fifth.beatHz.toFixed(1)} Hz beat`, "C4 + G4 · Perfect 5th · 3:2 · 0.0 Hz beat");
    assert.equal(readHarmony([60, 64, 67], 60)?.name, "C major");
    assert.equal(readHarmony([48, 60, 67, 72], 48)?.name, "Harmonic series");
    assert.equal(readHarmony([], 60), null);
  });
});

describe("sonora chambers", () => {
  it("has eight distinct chambers", () => {
    assert.equal(CHAMBERS.length, 8);
    assert.equal(new Set(CHAMBERS.map((c) => c.id)).size, 8);
  });

  for (const chamber of CHAMBERS) {
    it(`${chamber.title} is well formed and solvable`, () => {
      const tunable = chamber.bells.filter((b) => b.role === "tunable");
      assert.equal(chamber.bells.filter((b) => b.role === "anchor").length, 1);
      assert.ok(tunable.length >= 1 && tunable.length <= 3);
      for (const bell of tunable) assert.ok(bellSteps(chamber, bell).includes(bell.midi), `${noteName(bell.midi)} is on its own ladder`);

      let state = chamber.bells.map((b) => b.midi);
      for (const stage of chamber.stages) {
        assert.equal(goalMet(stage.goal, state, chamber.tonic), false, `${stage.label} is not already solved`);
        assert.ok(goalMet(stage.goal, stage.reference, chamber.tonic), `${stage.label} reference satisfies its goal`);
        stage.reference.forEach((midi, i) => {
          const bell = chamber.bells[i]!;
          assert.ok(bellSteps({ ...chamber, scale: bell.role === "tunable" ? chamber.scale : "chromatic" }, bell).includes(midi), `${noteName(midi)} is reachable on bell ${i}`);
        });
        const solved = solve(chamber, stage.goal, state);
        assert.ok(solved, `${stage.label} can be reached`);
        assert.ok(solved.moves >= 1 && solved.moves <= 12, `${stage.label} takes ${solved.moves} steps`);
        state = solved.state;
      }
    });

    it(`${chamber.title} can be finished from any tuning`, () => {
      // Every bell can walk its whole ladder both ways, so no position is a dead end.
      const extremes = [chamber.bells.map((b) => b.min), chamber.bells.map((b) => b.max)];
      for (const start of extremes) {
        const onLadder = chamber.bells.map((b, i) => (b.role === "tunable" ? stepPitch(chamber, b, stepPitch(chamber, b, start[i]!, 1), -1) : b.midi));
        for (const stage of chamber.stages) assert.ok(solve(chamber, stage.goal, onLadder));
      }
    });
  }

  it("resolves the suspension with one half-step down", () => {
    const tide = CHAMBERS[4]!;
    assert.equal(stepPitch(tide, tide.bells[1]!, 65, -1), 64);
    assert.deepEqual(solve(tide, tide.stages[1]!.goal, tide.stages[0]!.reference), { moves: 1, state: [60, 64, 67] });
  });

  it("never retunes anchors or leaves a bell's range", () => {
    const first = CHAMBERS[0]!;
    assert.equal(stepPitch(first, first.bells[0]!, 60, 1), 60);
    assert.equal(stepPitch(first, first.bells[1]!, 76, 1), 76);
    assert.equal(stepPitch(first, first.bells[1]!, 64, -1), 64);
  });

  it("offers eight bells in every composer garden", () => {
    for (const preset of COMPOSER_PRESETS) {
      const garden = composerChamber(preset);
      assert.equal(garden.bells.length, 8);
      assert.equal(garden.stages.length, 0);
      assert.ok(garden.bells.every((b) => bellSteps(garden, b).includes(b.midi)));
    }
  });
});
