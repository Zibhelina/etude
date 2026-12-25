import assert from "node:assert/strict";
import { describe, it } from "node:test";
import * as fc from "fast-check";
import {
  expandRRule,
  parseRRule,
  resolveQueryRange,
  serializeRRule,
  type RRuleFreq,
} from "../src/core/calendar-recurrence.ts";
import {
  addDays,
  dayOfWeek,
  daysInMonth,
  diffDays,
  formatDay,
  isValidDay,
  localDayKey,
  localDayStartMs,
  parseDay,
  resolveTimezone,
  utcToWallClock,
  wallClockToUtc,
} from "../src/core/calendar-time.ts";
import {
  QueryError,
  cardText,
  compile,
  fold,
  isMediaRef,
  itemSearchText,
  quoteQueryValue,
  searchText,
  stripHtml,
} from "../src/core/query.ts";

const SEED = 20260422;

const dayArb = fc
  .integer({ min: 0, max: 365 * 40 })
  .map((offset) => addDays("2005-01-01", offset));

const freqArb = fc.constantFrom<RRuleFreq>("DAILY", "WEEKLY", "MONTHLY", "YEARLY");
const dowArb = fc.constantFrom("SU", "MO", "TU", "WE", "TH", "FR", "SA");
const tzArb = fc.constantFrom("UTC", "America/New_York", "Europe/Berlin", "Asia/Tokyo", "");

const rruleArb = fc
  .record({
    freq: freqArb,
    interval: fc.integer({ min: 1, max: 6 }),
    byDay: fc.option(fc.uniqueArray(dowArb, { minLength: 1, maxLength: 4 }), { nil: undefined }),
    byMonth: fc.option(fc.uniqueArray(fc.integer({ min: 1, max: 12 }), { minLength: 1, maxLength: 3 }), { nil: undefined }),
    byMonthDay: fc.option(fc.uniqueArray(fc.integer({ min: 1, max: 28 }), { minLength: 1, maxLength: 2 }), { nil: undefined }),
    boundKind: fc.constantFrom("none", "count", "until"),
    count: fc.integer({ min: 1, max: 40 }),
    untilOffset: fc.integer({ min: 1, max: 400 }),
    wkst: fc.constantFrom("MO", "SU"),
  })
  .map((r) => {
    const parts = [`FREQ=${r.freq}`];
    if (r.interval > 1) parts.push(`INTERVAL=${r.interval}`);
    if (r.byMonth && r.freq !== "DAILY") parts.push(`BYMONTH=${r.byMonth.join(",")}`);
    if (r.byMonthDay && (r.freq === "MONTHLY" || r.freq === "YEARLY")) parts.push(`BYMONTHDAY=${r.byMonthDay.join(",")}`);
    if (r.byDay && r.freq !== "DAILY") parts.push(`BYDAY=${r.byDay.join(",")}`);
    if (r.boundKind === "count") parts.push(`COUNT=${r.count}`);
    if (r.wkst !== "MO") parts.push(`WKST=${r.wkst}`);
    return { baseRule: parts.join(";"), untilOffset: r.boundKind === "until" ? r.untilOffset : null };
  });

describe("calendar time and recurrence properties", () => {
  it("satisfies calendar-time invertibility and validity invariants", async () => {
    await fc.assert(
      fc.property(
        dayArb,
        fc.integer({ min: -5000, max: 5000 }),
        tzArb,
        fc.integer({ min: 0, max: 23 }),
        fc.integer({ min: 0, max: 59 }),
        (day, delta, tz, hour, minute) => {
          const shifted = addDays(day, delta);
          assert.equal(isValidDay(shifted), true);
          assert.equal(addDays(shifted, -delta), day);
          assert.equal(diffDays(day, shifted), delta);

          const [year, month, d] = shifted.split("-").map(Number);
          assert.equal(formatDay(year, month, d), shifted);
          const dow = dayOfWeek(year, month, d);
          assert.ok(dow >= 0 && dow <= 6);

          const ms = wallClockToUtc({ year, month, day: d, hour, minute, second: 0 }, tz);
          assert.ok(Number.isFinite(ms));
          const round = utcToWallClock(ms, tz);
          assert.ok(round.month >= 1 && round.month <= 12);
          assert.ok(round.day >= 1 && round.day <= 31);
          assert.ok(round.hour >= 0 && round.hour <= 23);
        },
      ),
      { seed: SEED, numRuns: 150 },
    );

    // Deterministic edge checks for timezone resolution, leap years, and local helpers.
    assert.equal(daysInMonth(2024, 2), 29);
    assert.equal(daysInMonth(2025, 2), 28);
    assert.equal(isValidDay("2024-02-29"), true);
    assert.equal(isValidDay("2025-02-29"), false);
    assert.equal(isValidDay("2025-00-10"), false);
    assert.equal(isValidDay("2025-13-10"), false);
    assert.equal(isValidDay("2025-01-00"), false);
    assert.equal(isValidDay("not-a-day"), false);
    assert.throws(() => parseDay("bad"));
    assert.equal(resolveTimezone("Eastern Standard Time"), "America/New_York");
    assert.equal(resolveTimezone("/freeassociation.sourceforge.net/Europe/Berlin"), "Europe/Berlin");
    assert.equal(resolveTimezone("Not/A_Real_Zone"), null);
    assert.equal(resolveTimezone(""), null);
    assert.equal(resolveTimezone(null), null);
    const localDt = new Date(2026, 4, 15, 0, 0, 0, 0);
    assert.equal(localDayKey(localDt), "2026-05-15");
    assert.equal(localDayStartMs("2026-05-15"), localDt.getTime());
    assert.equal(dayOfWeek(2026, 1, 1), 4);
    assert.equal(dayOfWeek(2026, 7, 4), 6);
    assert.equal(
      wallClockToUtc({ year: 2026, month: 5, day: 15, hour: 0, minute: 0, second: 0 }, ""),
      localDt.getTime(),
    );
    assert.equal(
      wallClockToUtc({ year: 2026, month: 1, day: 15, hour: 12, minute: 0, second: 0 }, "America/New_York"),
      Date.UTC(2026, 0, 15, 17, 0, 0),
    );
    assert.equal(
      wallClockToUtc({ year: 2026, month: 7, day: 15, hour: 12, minute: 0, second: 0 }, "America/New_York"),
      Date.UTC(2026, 6, 15, 16, 0, 0),
    );
    const fallbackWall = utcToWallClock(Date.UTC(2026, 5, 1, 9, 15, 30), "Invalid/Zone");
    assert.deepEqual(fallbackWall, { year: 2026, month: 6, day: 1, hour: 9, minute: 15, second: 30 });
    assert.equal(
      wallClockToUtc(fallbackWall, "Invalid/Zone"),
      Date.UTC(2026, 5, 1, 9, 15, 30),
    );
    // Repeated fall-back hour in America/New_York picks first occurrence cleanly.
    const dstFall = wallClockToUtc({ year: 2026, month: 11, day: 1, hour: 1, minute: 30, second: 0 }, "America/New_York");
    assert.equal(utcToWallClock(dstFall, "America/New_York").hour, 1);
  });

  it("expands all-day and timed RRULEs into strictly sorted, unique, window-bounded occurrences", async () => {
    await fc.assert(
      fc.property(
        dayArb,
        rruleArb,
        fc.boolean(),
        tzArb,
        fc.integer({ min: -30, max: 180 }),
        fc.integer({ min: 1, max: 180 }),
        fc.integer({ min: 1, max: 50 }),
        (startDay, spec, allDay, tz, winOffset, winSpan, maxOcc) => {
          const untilDay = spec.untilOffset !== null ? addDays(startDay, spec.untilOffset) : null;
          const rrule = untilDay ? `${spec.baseRule};UNTIL=${untilDay.replaceAll("-", "")}` : spec.baseRule;

          const parsed = parseRRule(rrule);
          const canonical = serializeRRule(parsed);
          assert.equal(serializeRRule(parseRRule(canonical)), canonical, "parseRRule/serializeRRule must be idempotent");

          const qStart = addDays(startDay, winOffset);
          const qEnd = addDays(qStart, winSpan);
          const bounds = resolveQueryRange(qStart, qEnd);

          const event = allDay
            ? {
                startAt: startDay,
                endAt: addDays(startDay, 1),
                allDay: true,
                timezone: "",
                rrule,
                exdates: [] as string[],
              }
            : (() => {
                const [year, month, day] = startDay.split("-").map(Number);
                const startMs = wallClockToUtc({ year, month, day, hour: 10, minute: 30, second: 0 }, tz);
                return {
                  startAt: new Date(startMs).toISOString(),
                  endAt: new Date(startMs + 3_600_000).toISOString(),
                  allDay: false,
                  timezone: tz,
                  rrule,
                  exdates: [] as string[],
                };
              })();

          const slots = expandRRule(event, qStart, qEnd, { maxOccurrences: maxOcc });
          assert.ok(slots.length <= maxOcc, `exceeded maxOccurrences: ${slots.length} > ${maxOcc}`);
          if (parsed.count !== null) {
            assert.ok(slots.length <= parsed.count, `exceeded COUNT: ${slots.length} > ${parsed.count}`);
          }

          const seen = new Set<string>();
          for (let i = 0; i < slots.length; i++) {
            const s = slots[i];
            assert.ok(!seen.has(s.occurrenceKey), `duplicate occurrenceKey: ${s.occurrenceKey}`);
            seen.add(s.occurrenceKey);
            if (i > 0) {
              assert.ok(
                slots[i - 1].startAt < s.startAt,
                `occurrences not strictly sorted: ${slots[i - 1].startAt} >= ${s.startAt}`,
              );
            }
            if (allDay) {
              assert.ok(s.endAt > bounds.startDay && s.startAt < bounds.endDay, `all-day slot outside window: ${s.startAt}..${s.endAt}`);
              assert.ok(s.startAt >= event.startAt, `occurrence precedes DTSTART: ${s.startAt} < ${event.startAt}`);
            } else {
              const sMs = Date.parse(s.startAt);
              const eMs = Date.parse(s.endAt);
              assert.ok(Number.isFinite(sMs) && Number.isFinite(eMs) && eMs >= sMs);
              assert.ok(eMs > bounds.rangeStartMs && sMs < bounds.rangeEndMs, `timed slot outside window: ${s.startAt}..${s.endAt}`);
              assert.ok(sMs >= Date.parse(event.startAt), `timed slot precedes DTSTART: ${s.startAt} < ${event.startAt}`);
            }
          }
        },
      ),
      { seed: SEED + 1, numRuns: 150 },
    );
  });
});

describe("query parser properties", () => {
  const fixedNow = new Date(Date.UTC(2026, 3, 15, 12, 0, 0));
  const lookup = {
    fieldNames: (k: string) => (["front", "back", "prompt"].includes(k.toLowerCase()) ? [k.toLowerCase()] : []),
    leftoverCards: () => [1, 2],
    laterTimedReviews: () => [],
  };

  it("never throws unhandled errors on arbitrary query strings (only returns Compiled or throws QueryError)", async () => {
    const tokenPiece = fc.oneof(
      fc.string({ minLength: 0, maxLength: 32 }),
      fc.constantFrom(
        "(",
        ")",
        "-",
        "OR",
        "or",
        '"',
        '\\"',
        "deck:math",
        "tag:a::b*",
        "is:due",
        "is:archived",
        "is:unknown",
        "prop:lapses>=2",
        "prop:due<=1e30",
        "rated:7:3",
        "rated:0",
        "front:hello",
        "bogus:123",
      ),
    );
    const queryArb = fc.oneof(
      fc.string({ minLength: 0, maxLength: 120 }),
      fc.array(tokenPiece, { minLength: 0, maxLength: 16 }).map((xs) => xs.join(" ")),
    );

    await fc.assert(
      fc.property(queryArb, (q) => {
        try {
          const compiled = compile(q, fixedNow, lookup);
          assert.equal(typeof compiled.where, "string");
          assert.ok(compiled.where.length > 0);
          assert.ok(Array.isArray(compiled.params));
          for (const p of compiled.params) {
            if (typeof p === "number") assert.ok(Number.isFinite(p));
          }
          if (compiled.rank !== null) {
            assert.ok(compiled.rank.sql.length > 0);
            assert.ok(Array.isArray(compiled.rank.params));
          }
        } catch (err) {
          assert.ok(err instanceof QueryError, `unexpected non-QueryError thrown for ${JSON.stringify(q)}: ${err}`);
        }
      }),
      { seed: SEED + 2, numRuns: 200 },
    );
  });

  it("always compiles quoteQueryValue() output and folds text idempotently", async () => {
    await fc.assert(
      fc.property(fc.string({ minLength: 0, maxLength: 60 }), (raw) => {
        const quoted = quoteQueryValue(raw);
        const compiled = compile(`deck:${quoted}`, fixedNow, lookup);
        assert.ok(compiled.where.includes("d.name"));
        assert.ok(compiled.params.length >= 2);

        const f1 = fold(raw);
        assert.equal(fold(f1), f1, "fold must be idempotent");
        assert.equal(typeof stripHtml(raw), "string");
        assert.equal(typeof cardText(raw), "string");
        assert.equal(typeof searchText(raw), "string");
      }),
      { seed: SEED + 3, numRuns: 150 },
    );
  });

  it("compiles every query clause, operator, negation, entity decoder, and media filter accurately", () => {
    // HTML & entity decoding
    assert.equal(stripHtml("<p>Hello&nbsp;<b>&amp;&lt;&gt;&quot;&#39;&#x41;</b></p>"), " Hello &<>\"'A ");
    assert.equal(stripHtml("&#x110000; &unknown;"), "&#x110000; &unknown;");
    assert.equal(isMediaRef("clip.mp3"), true);
    assert.equal(isMediaRef("[sound:a.ogg]"), true);
    assert.equal(isMediaRef("plain text"), false);
    assert.equal(isMediaRef(""), false);
    assert.equal(cardText("![caption](/media/files/img.png)").trim(), "caption");
    assert.equal(cardText("![photo.png](/media/files/img.png)").trim(), "");
    assert.equal(itemSearchText({ a: ["Hi", 42], b: { nested: "World" }, c: "clip.mp3" }), "hi\n42\nworld");

    // Structured clauses & negation
    const deckWild = compile("deck:net*", fixedNow, lookup);
    assert.match(deckWild.where, /d\.name LIKE/);
    assert.deepEqual(deckWild.params, ["net%", "net%::%"]);
    const deckExact = compile('deck:"Bio 101"', fixedNow, lookup);
    assert.match(deckExact.where, /d\.name = \?/);
    assert.deepEqual(deckExact.params, ["Bio 101", "Bio 101::%"]);
    const quotedColon = compile('"deck:notakey"', fixedNow, lookup);
    assert.match(quotedColon.where, /i\.search LIKE/);
    assert.equal(quotedColon.rank?.params.length, 5);
    const emptyQ = compile("   ", fixedNow, lookup);
    assert.equal(emptyQ.where, "(1) AND i.archived = 0");
    assert.equal(emptyQ.rank, null);
    assert.equal(quoteQueryValue("plain"), "plain");
    assert.equal(quoteQueryValue('a "b"\\c'), '"a \\"b\\"\\\\c"');

    const tagQ = compile("tag:cs::algo type:basic id:abc* source:ch1 face:front", fixedNow, lookup);
    assert.match(tagQ.where, /item_tags/);
    assert.match(tagQ.where, /i\.type = \?/);
    assert.match(tagQ.where, /i\.id LIKE \?/);
    assert.match(tagQ.where, /i\.source LIKE \?/);
    assert.match(tagQ.where, /c\.face = \?/);

    for (const flag of ["new", "learning", "learn", "review", "relearning", "due", "suspended", "buried", "archived", "leftover"]) {
      const c = compile(`is:${flag}`, fixedNow, { ...lookup, laterTimedReviews: () => [9] });
      assert.ok(c.where.length > 0);
      if (flag === "archived") assert.ok(!c.where.includes("i.archived = 0"));
      else assert.ok(c.where.includes("i.archived = 0"));
    }
    assert.throws(() => compile("is:leftover", fixedNow, {}), QueryError);
    assert.throws(() => compile("is:bogus", fixedNow, lookup), QueryError);

    const propDue = compile("prop:due=1 prop:lapses>=2 prop:stability<3", fixedNow, lookup);
    assert.match(propDue.where, /c\.due <= \?/);
    assert.match(propDue.where, /c\.lapses >= \?/);
    assert.match(propDue.where, /c\.stability < \?/);
    assert.throws(() => compile("prop:nope=1", fixedNow, lookup), QueryError);
    assert.throws(() => compile("prop:bad", fixedNow, lookup), QueryError);

    const rated = compile("rated:7:3", fixedNow, lookup);
    assert.match(rated.where, /r\.rating = \?/);
    assert.equal(rated.params[2], 3);
    const ratedAny = compile("rated:2", fixedNow, lookup);
    assert.ok(!ratedAny.where.includes("r.rating = ?"));
    assert.equal(ratedAny.params.length, 2);
    assert.throws(() => compile("rated:7:5", fixedNow, lookup), QueryError);
    assert.throws(() => compile("rated:7:0", fixedNow, lookup), QueryError);
    assert.throws(() => compile("rated:0", fixedNow, lookup), QueryError);
    assert.throws(() => compile("rated:1:2:3", fixedNow, lookup), QueryError);

    const fieldEmpty = compile("front:", fixedNow, lookup);
    assert.match(fieldEmpty.where, /= ''/);
    const fieldVal = compile("front:hello", fixedNow, lookup);
    assert.match(fieldVal.where, /LIKE \?/);
    assert.throws(() => compile("unknownfield:x", fixedNow, lookup), QueryError);

    const grouped = compile('-(alpha OR "beta\\"gamma")', fixedNow, lookup);
    assert.match(grouped.where, /NOT \(/);
    assert.match(grouped.where, / OR /);
    assert.equal(grouped.rank, null);
    const lowerOr = compile("alpha or beta", fixedNow, lookup);
    assert.match(lowerOr.where, / OR /);
    assert.equal(lowerOr.rank?.params.length, 10);
    const escapedLike = compile("100%_ok", fixedNow, lookup);
    assert.equal(escapedLike.params[0], "%100\\%\\_ok%");

    const ranked = compile("alpha beta", fixedNow, lookup);
    assert.ok(ranked.rank !== null && ranked.rank.params.length === 10);

    assert.throws(() => compile('unclosed "quote', fixedNow, lookup), QueryError);
    assert.throws(() => compile("(alpha", fixedNow, lookup), QueryError);
    assert.throws(() => compile("alpha)", fixedNow, lookup), QueryError);
    assert.throws(() => compile("OR alpha", fixedNow, lookup), QueryError);
    assert.throws(() => compile("(".repeat(70) + "a" + ")".repeat(70), fixedNow, lookup), QueryError);
  });
});
