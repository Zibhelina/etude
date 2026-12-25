import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  DAILY_EPOCH_ISO,
  createDailyRng,
  createRandomSeed,
  dayNumberForDate,
  getDailyChallengeInfo,
  getPreviousDateIso,
  hashSeed,
  mulberry32,
  parseDateIso,
  seededFloat,
  seededInt,
  seededPick,
  seededShuffle,
  toLocalDateIso,
} from "../web/src/pages/games/shared/daily.ts";
import {
  FloatingTextPool,
  HitstopController,
  ParticlePool,
  Spring1D,
  TraumaShake,
} from "../web/src/pages/games/shared/juice.ts";
import {
  GAMES_SCORES_STORAGE_KEY,
  getTodayResult,
  hasCompletedToday,
  loadGameProgress,
  recordGameRun,
} from "../web/src/pages/games/shared/scores.ts";
import { buildShareText, type RunSharePayload } from "../web/src/pages/games/shared/share-card.ts";
import { inlineAsset } from "../web/vite.config.ts";

class MemoryStorage implements Storage {
  private readonly map = new Map<string, string>();
  get length(): number {
    return this.map.size;
  }
  clear(): void {
    this.map.clear();
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  key(index: number): string | null {
    return [...this.map.keys()][index] ?? null;
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
}

function withMockStorage(storage: Storage | undefined, fn: () => void): void {
  const prev = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", {
    value: storage,
    configurable: true,
    writable: true,
  });
  try {
    fn();
  } finally {
    if (prev) Object.defineProperty(globalThis, "localStorage", prev);
    else Reflect.deleteProperty(globalThis, "localStorage");
  }
}

describe("games/shared/daily", () => {
  it("formats local dates and anchors dayNumber = 1 at 2026-12-25", () => {
    assert.equal(DAILY_EPOCH_ISO, "2026-12-25");
    assert.equal(toLocalDateIso(new Date(2026, 0, 5)), "2026-01-05");
    assert.equal(toLocalDateIso(new Date(2026, 11, 25)), "2026-12-25");
    assert.deepEqual(parseDateIso("2026-12-25"), { year: 2026, month: 12, day: 25 });
    assert.equal(parseDateIso("2026-02-30"), null);
    assert.equal(dayNumberForDate("2026-12-25"), 1);
    assert.equal(dayNumberForDate("2026-12-26"), 2);
    assert.equal(dayNumberForDate("2027-01-01"), 8);
    assert.equal(dayNumberForDate("2026-12-24"), 1);
    assert.equal(getPreviousDateIso("2026-03-01"), "2026-02-28");
    assert.equal(getPreviousDateIso("2028-03-01"), "2028-02-29");
  });

  it("produces deterministic mulberry32 and createDailyRng sequences for the same day", () => {
    const s = hashSeed("etude-test-seed");
    assert.equal(s, hashSeed("etude-test-seed"));
    assert.notEqual(s, hashSeed("etude-test-seed-2"));

    const a = mulberry32(s);
    const b = mulberry32(s);
    for (let i = 0; i < 32; i++) {
      const va = a();
      const vb = b();
      assert.equal(va, vb);
      assert.ok(va >= 0 && va < 1);
    }

    const r1 = createDailyRng("orbit-lab", "2026-12-25");
    const r2 = createDailyRng("orbit-lab", "2026-12-25");
    const seq1 = Array.from({ length: 12 }, () => r1());
    const seq2 = Array.from({ length: 12 }, () => r2());
    assert.deepEqual(seq1, seq2);
  });

  it("generates distinct daily seeds across games and consecutive days", () => {
    const infoA = getDailyChallengeInfo("calculus-deck", "2026-12-25");
    const infoB = getDailyChallengeInfo("atom-forge", "2026-12-25");
    const infoNext = getDailyChallengeInfo("calculus-deck", "2026-12-26");

    assert.equal(infoA.dayNumber, 1);
    assert.equal(infoB.dayNumber, 1);
    assert.equal(infoNext.dayNumber, 2);
    assert.notEqual(infoA.seed, infoB.seed);
    assert.notEqual(infoA.seed, infoNext.seed);

    const rngA = createDailyRng("calculus-deck", "2026-12-25");
    const rngB = createDailyRng("atom-forge", "2026-12-25");
    assert.notEqual(rngA(), rngB());
  });

  it("supports seededInt, seededFloat, seededPick, seededShuffle, and createRandomSeed", () => {
    const rng = mulberry32(42);
    for (let i = 0; i < 50; i++) {
      const v = seededInt(rng, 3, 7);
      assert.ok(Number.isInteger(v) && v >= 3 && v <= 7);
      const f = seededFloat(rng, -2.5, 4.5);
      assert.ok(f >= -2.5 && f < 4.5);
    }

    const items = ["alpha", "beta", "gamma", "delta", "epsilon"] as const;
    const picked = seededPick(mulberry32(99), items);
    assert.ok(items.includes(picked));
    assert.throws(() => seededPick(mulberry32(99), []));

    const s1 = seededShuffle(mulberry32(12345), items);
    const s2 = seededShuffle(mulberry32(12345), items);
    assert.deepEqual(s1, s2);
    assert.deepEqual([...items], ["alpha", "beta", "gamma", "delta", "epsilon"]);
    assert.deepEqual([...s1].sort(), [...items].sort());

    const rand = createRandomSeed();
    assert.ok(Number.isInteger(rand) && rand >= 0 && rand <= 0xffffffff);
  });
});

describe("games/shared/scores", () => {
  it("tracks best scores, daily streaks, 60-day history cap, and isolates Sinuca stats", () => {
    const storage = new MemoryStorage();
    storage.setItem("etude.games.sinuca.stats.v1", JSON.stringify({ matchesPlayed: 9 }));

    withMockStorage(storage, () => {
      const initial = loadGameProgress("calc-run");
      assert.equal(initial.runsPlayed, 0);
      assert.equal(hasCompletedToday("calc-run", "2026-12-25"), false);

      const d1 = recordGameRun("calc-run", {
        score: 1200,
        streak: 5,
        mode: "daily",
        grade: "A",
        moves: 18,
        dateIso: "2026-12-25",
        metaPatch: { unlockedRelic: true },
      });
      assert.equal(d1.bestScore, 1200);
      assert.equal(d1.dailyStreak, 1);
      assert.equal(d1.maxDailyStreak, 1);
      assert.equal(d1.meta?.unlockedRelic, true);
      assert.equal(hasCompletedToday("calc-run", "2026-12-25"), true);
      assert.equal(getTodayResult("calc-run", "2026-12-25")?.grade, "A");

      // Replay same day with higher score keeps streak at 1 and upgrades daily score.
      const d1Replay = recordGameRun("calc-run", {
        score: 1550,
        streak: 7,
        mode: "daily",
        grade: "S",
        dateIso: "2026-12-25",
      });
      assert.equal(d1Replay.dailyStreak, 1);
      assert.equal(d1Replay.bestScore, 1550);
      assert.equal(getTodayResult("calc-run", "2026-12-25")?.score, 1550);

      // Consecutive day increments dailyStreak.
      const d2 = recordGameRun("calc-run", {
        score: 900,
        mode: "daily",
        grade: "B",
        dateIso: "2026-12-26",
      });
      assert.equal(d2.dailyStreak, 2);
      assert.equal(d2.maxDailyStreak, 2);

      // Skipping days resets active streak while preserving maxDailyStreak.
      const d5 = recordGameRun("calc-run", {
        score: 1100,
        mode: "daily",
        grade: "A",
        dateIso: "2026-12-29",
      });
      assert.equal(d5.dailyStreak, 1);
      assert.equal(d5.maxDailyStreak, 2);

      // Bounded to <= 60 daily history entries.
      const baseUtc = Date.UTC(2027, 0, 1);
      for (let i = 0; i < 72; i++) {
        const dt = new Date(baseUtc + i * 86_400_000);
        const iso = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, "0")}-${String(dt.getUTCDate()).padStart(2, "0")}`;
        recordGameRun("calc-run", { score: 100 + i, mode: "daily", grade: "A", dateIso: iso });
      }
      const after = loadGameProgress("calc-run");
      assert.equal(Object.keys(after.dailyHistory).length, 60);
      assert.ok(storage.getItem(GAMES_SCORES_STORAGE_KEY) !== null);
      assert.equal(storage.getItem("etude.games.sinuca.stats.v1"), JSON.stringify({ matchesPlayed: 9 }));
    });
  });

  it("never throws when localStorage is unavailable or corrupted", () => {
    withMockStorage(undefined, () => {
      assert.equal(loadGameProgress("any").bestScore, 0);
      const rec = recordGameRun("any", { score: 250, mode: "endless" });
      assert.equal(rec.bestScore, 250);
    });
  });
});

describe("games/shared/share-card", () => {
  it("formats compact spoiler-free share text with etude.study game URL", () => {
    const payload: RunSharePayload = {
      slug: "deriv-forge",
      title: "Deriv Forge",
      mode: "daily",
      dayNumber: 14,
      dateIso: "2027-01-07",
      primaryScoreLabel: "Score",
      primaryScoreText: "14,250",
      grade: "S+",
      stats: [
        { label: "Accuracy", value: "96%" },
        { label: "Max", value: "x7" },
        { label: "Time", value: "2:14" },
      ],
      matrixRows: ["■■■■▣", "◆◆■▣■"],
      accentHex: "#5cc49a",
    };

    const text = buildShareText(payload);
    assert.equal(
      text,
      [
        "Etude · Deriv Forge · Daily #14",
        "Score 14,250 · S+ · Accuracy 96% · Max x7",
        "■■■■▣",
        "◆◆■▣■",
        "etude.study/app/games/deriv-forge",
      ].join("\n"),
    );

    const endlessText = buildShareText({ ...payload, mode: "endless", matrixRows: [] });
    assert.ok(endlessText.startsWith("Etude · Deriv Forge · Endless\n"));
    assert.ok(endlessText.endsWith("\netude.study/app/games/deriv-forge"));
  });
});

describe("games/shared/juice", () => {
  it("stalls simulation dt cleanly during HitstopController freeze frames", () => {
    const hitstop = new HitstopController();
    assert.equal(hitstop.isActive(), false);
    assert.equal(hitstop.step(0.016), 0.016);

    hitstop.trigger(0.05);
    assert.equal(hitstop.isActive(), true);
    assert.equal(hitstop.step(0.02), 0);
    assert.equal(hitstop.step(0.02), 0);
    const exitDt = hitstop.step(0.025);
    assert.ok(Math.abs(exitDt - 0.015) < 1e-9);
    assert.equal(hitstop.isActive(), false);
    assert.equal(hitstop.step(0.016), 0.016);
  });

  it("applies quadratic decay (1 - t/d)^2 in TraumaShake and respects reduced motion", () => {
    const shake = new TraumaShake({ maxOffsetPx: 10, respectReducedMotion: false });
    shake.add(1, 0.4);

    const atQuarter = shake.step(0.1); // t/d = 0.25 -> (0.75)^2 = 0.5625
    assert.ok(Math.abs(atQuarter.intensity - 0.5625) < 1e-9);

    const atHalf = shake.step(0.1); // t/d = 0.5 -> (0.5)^2 = 0.25
    assert.ok(Math.abs(atHalf.intensity - 0.25) < 1e-9);

    const atEnd = shake.step(0.2); // t/d = 1.0 -> 0
    assert.equal(atEnd.intensity, 0);
    assert.equal(atEnd.x, 0);
    assert.equal(atEnd.y, 0);
    assert.equal(shake.isActive(), false);

    // Verify dataset.reduceMotion === "on" suppresses shake completely.
    const prevDoc = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", {
      value: { documentElement: { dataset: { reduceMotion: "on" } } },
      configurable: true,
      writable: true,
    });
    try {
      const gated = new TraumaShake({ maxOffsetPx: 10, respectReducedMotion: true });
      gated.add(1, 0.4);
      const out = gated.step(0.05);
      assert.equal(out.intensity, 0);
      assert.equal(out.x, 0);
      assert.equal(gated.isActive(), false);
    } finally {
      if (prevDoc) Object.defineProperty(globalThis, "document", prevDoc);
      else Reflect.deleteProperty(globalThis, "document");
    }
  });

  it("converges Spring1D stably across both normal frames and large dt spikes", () => {
    const spring = Spring1D.critical(0, 320);
    spring.setTarget(100);
    for (let i = 0; i < 120; i++) spring.step(1 / 60);
    assert.ok(Math.abs(spring.value - 100) < 0.01);
    assert.equal(spring.isSettled(0.05), true);

    // Large dt spike stays finite and converges cleanly.
    const spiky = new Spring1D(0, 500, 30);
    spiky.setTarget(1);
    for (let i = 0; i < 12; i++) spiky.step(0.25);
    assert.ok(Number.isFinite(spiky.value));
    assert.ok(Math.abs(spiky.value - 1) < 0.01);
  });

  it("reuses pre-allocated ring buffers cleanly in FloatingTextPool and ParticlePool", () => {
    const texts = new FloatingTextPool(4);
    for (let i = 0; i < 10; i++) {
      texts.spawn({ x: i * 10, y: 20, text: `+${i}`, maxLife: 0.5 });
    }
    assert.equal(texts.activeCount(), 4);
    texts.step(0.25);
    assert.equal(texts.activeCount(), 4);
    texts.step(0.3);
    assert.equal(texts.activeCount(), 0);

    const particles = new ParticlePool(16);
    particles.burst({ x: 100, y: 100, count: 24, lifeMin: 0.2, lifeMax: 0.2, rng: mulberry32(7) });
    assert.equal(particles.activeCount(), 16);
    particles.step(0.25);
    assert.equal(particles.activeCount(), 0);
  });
});

describe("web/vite.config inlineAsset for game art", () => {
  it("never base64-inlines deck-icons or games assets across POSIX and Windows paths", () => {
    assert.equal(inlineAsset("/repo/web/src/assets/games/orbit/capsule.webp"), false);
    assert.equal(inlineAsset("C:\\repo\\web\\src\\assets\\games\\orbit\\capsule.webp"), false);
    assert.equal(inlineAsset("/repo/web/src/assets/deck-icons/leaf.webp"), false);
    assert.equal(inlineAsset("/repo/web/src/assets/misc/icon.svg"), undefined);
  });
});
