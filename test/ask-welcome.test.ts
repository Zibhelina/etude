import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
  ASK_WELCOME_KEYS,
  detectHoliday,
  gregorianEaster,
  isLeapYear,
  msUntilNextWelcomeBoundary,
  pickAskWelcome,
  selectAskWelcome,
  timeBandForHour,
} from "../web/src/lib/ask-welcome.ts";
import { APPROVED_LOCALES, createTranslator, type MessageCatalog } from "../src/i18n/index.ts";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const LOCALES_DIR = join(ROOT, "i18n", "locales");

function readCatalog(locale: string): MessageCatalog {
  return JSON.parse(readFileSync(join(LOCALES_DIR, `${locale}.json`), "utf8")) as MessageCatalog;
}

describe("Ask welcome catalog", () => {
  it("computes Gregorian Easter accurately across multiple years", () => {
    assert.deepEqual(gregorianEaster(2025), [4, 20]);
    assert.deepEqual(gregorianEaster(2026), [4, 5]);
    assert.deepEqual(gregorianEaster(2027), [3, 28]);
    assert.deepEqual(gregorianEaster(2028), [4, 16]);
    assert.deepEqual(gregorianEaster(2029), [4, 1]);
  });

  it("detects fixed holidays, movable holidays, leap day, programmer's day, and Friday the 13th", () => {
    assert.equal(detectHoliday(new Date(2026, 0, 1, 10)), "newYear");
    assert.equal(detectHoliday(new Date(2026, 1, 17, 10)), "lunarNewYear");
    assert.equal(detectHoliday(new Date(2027, 1, 6, 10)), "lunarNewYear");
    assert.equal(detectHoliday(new Date(2028, 0, 26, 10)), "lunarNewYear");
    assert.equal(detectHoliday(new Date(2026, 1, 14, 10)), "valentines");
    assert.equal(detectHoliday(new Date(2028, 1, 29, 10)), "leapDay");
    assert.equal(detectHoliday(new Date(2026, 2, 8, 10)), "womensDay");
    assert.equal(detectHoliday(new Date(2026, 2, 14, 10)), "piDay");
    assert.equal(detectHoliday(new Date(2026, 3, 1, 10)), "aprilFools");
    assert.equal(detectHoliday(new Date(2026, 3, 5, 10)), "easter");
    assert.equal(detectHoliday(new Date(2027, 2, 28, 10)), "easter");
    assert.equal(detectHoliday(new Date(2026, 3, 22, 10)), "earthDay");
    assert.equal(detectHoliday(new Date(2026, 4, 1, 10)), "mayDay");
    // Programmer's Day: Sep 13 in common years, Sep 12 in leap years.
    assert.equal(isLeapYear(2026), false);
    assert.equal(detectHoliday(new Date(2026, 8, 13, 10)), "programmersDay");
    assert.equal(detectHoliday(new Date(2026, 8, 12, 10)), null);
    assert.equal(isLeapYear(2028), true);
    assert.equal(detectHoliday(new Date(2028, 8, 12, 10)), "programmersDay");
    assert.equal(detectHoliday(new Date(2028, 8, 13, 10)), null);
    assert.equal(detectHoliday(new Date(2026, 9, 31, 10)), "halloween");
    assert.equal(detectHoliday(new Date(2026, 11, 24, 10)), "christmasEve");
    assert.equal(detectHoliday(new Date(2026, 11, 25, 10)), "christmas");
    assert.equal(detectHoliday(new Date(2026, 11, 31, 10)), "newYearsEve");
    // Feb 13, 2026 is a Friday; Dec 4, 2026 is a normal Friday.
    assert.equal(detectHoliday(new Date(2026, 1, 13, 10)), "friday13");
    assert.equal(detectHoliday(new Date(2026, 11, 4, 18)), null);
  });

  it("maps every hour 0..23 to the right time band", () => {
    assert.equal(timeBandForHour(0), "lateNight");
    assert.equal(timeBandForHour(4), "lateNight");
    assert.equal(timeBandForHour(5), "earlyMorning");
    assert.equal(timeBandForHour(7), "earlyMorning");
    assert.equal(timeBandForHour(8), "morning");
    assert.equal(timeBandForHour(11), "morning");
    assert.equal(timeBandForHour(12), "midday");
    assert.equal(timeBandForHour(13), "midday");
    assert.equal(timeBandForHour(14), "afternoon");
    assert.equal(timeBandForHour(17), "afternoon");
    assert.equal(timeBandForHour(18), "evening");
    assert.equal(timeBandForHour(21), "evening");
    assert.equal(timeBandForHour(22), "night");
    assert.equal(timeBandForHour(23), "night");
  });

  it("gives holidays top priority over weekday, time of day, and study status", () => {
    const christmas = new Date(2026, 11, 25, 2, 30); // Friday 02:30 on Christmas
    for (let seed = 0; seed < 20; seed++) {
      const picked = selectAskWelcome({ now: christmas, today: { decks: 5, due: 0 }, seed });
      assert.equal(picked.category, "holiday");
      assert.equal(picked.id, "holiday.christmas");
      assert.equal(picked.titleKey, "agent.welcome.holiday.christmas.title");
      assert.equal(picked.subtitleKey, "agent.welcome.holiday.christmas.sub");
    }
  });

  it("produces weekday, time-of-day, first-of-month, and all-caught-up variety across seeds", () => {
    // Friday Dec 4, 2026 18:45 (regular evening)
    const fridayEvening = new Date(2026, 11, 4, 18, 45);
    const categories = new Set<string>();
    const titles = new Set<string>();
    for (let seed = 0; seed < 80; seed++) {
      const picked = selectAskWelcome({ now: fridayEvening, today: { decks: 4, due: 0 }, seed });
      categories.add(picked.category);
      titles.add(picked.titleKey);
    }
    assert.ok(categories.has("weekday"), "expected weekday greetings in regular pool");
    assert.ok(categories.has("timeOfDay"), "expected time-of-day greetings in regular pool");
    assert.ok(categories.has("study"), "expected all-caught-up study greeting when decks>0 and due===0");
    assert.ok(titles.has("agent.welcome.weekday.fri.1"), "expected Happy Friday in Friday pool");

    // Non-holiday 1st of month (June 1, 2026)
    const firstOfJune = new Date(2026, 5, 1, 10, 0);
    const juneCats = new Set<string>();
    for (let seed = 0; seed < 80; seed++) {
      juneCats.add(selectAskWelcome({ now: firstOfJune, seed }).category);
    }
    assert.ok(juneCats.has("milestone"), "expected first-of-month milestone on June 1");
  });

  it("is deterministic for a given seed and computes sensible next boundary delays", () => {
    const now = new Date(2026, 11, 4, 18, 45, 0, 0);
    const a = selectAskWelcome({ now, seed: "conv-123" });
    const b = selectAskWelcome({ now, seed: "conv-123" });
    assert.deepEqual(a, b);

    // Next boundary after 18:45 is 22:00 (3h 15m = 11_700_000ms + 500ms cushion).
    const delay = msUntilNextWelcomeBoundary(now);
    assert.equal(delay, 3 * 3600_000 + 15 * 60_000 + 500);
    // Next boundary after 23:30 is midnight (30m = 1_800_000ms + 500ms).
    assert.equal(msUntilNextWelcomeBoundary(new Date(2026, 11, 4, 23, 30, 0, 0)), 30 * 60_000 + 500);
  });

  it("ships every ASK_WELCOME_KEYS entry across all approved locales with non-empty text", () => {
    const en = readCatalog("en");
    for (const key of ASK_WELCOME_KEYS) {
      assert.equal(typeof en[key], "string", `en.json missing ${key}`);
      assert.ok((en[key] as string).trim().length > 0, `en.json empty ${key}`);
    }

    for (const locale of APPROVED_LOCALES) {
      const cat = readCatalog(locale);
      const t = createTranslator({ locale, catalog: cat, fallbackCatalog: en });
      for (const key of ASK_WELCOME_KEYS) {
        assert.equal(typeof cat[key], "string", `${locale}.json missing ${key}`);
        assert.ok((cat[key] as string).trim().length > 0, `${locale}.json empty ${key}`);
      }
      const sample = pickAskWelcome(t, { now: new Date(2026, 11, 25, 10, 0), seed: 1 });
      assert.ok(sample.title.length > 0 && sample.subtitle.length > 0);
    }
  });
});
