import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { Etude, deckIcon } from "../src/core/engine.ts";
import { summarize, type MarketFile } from "../src/core/market-entry.ts";
import { cleanIcon } from "../src/core/notes.ts";
import { compile } from "../src/core/query.ts";
import { isValidEmojiIcon, sanitizeBareNoteIcon } from "../web/src/lib/note-icon-sanitize.ts";
import { readCss } from "./helpers/read-css.ts";
import {
  calendarClockKey,
  dateFromCalendarClockKey,
  dueBadgeDestination,
  dueBadgeTitle,
  formatRolloverHour,
  isPreRolloverWindow,
  rolloverNoticeText,
  studyDayKey,
} from "../web/src/pages/calendar/study-day.ts";

describe("note icon sanitization & overflow containment", () => {
  it("accepts single emojis, ZWJ sequences, flags, keycaps, ℹ️, and single symbols in frontend + backend parity", async () => {
    const validIcons = [
      "📘",
      "📄",
      "🗺️",
      "🇯🇵",
      "👩‍🔬",
      "👨🏽‍💻",
      "👨‍👩‍👧‍👦",
      "👩🏽‍👩🏻‍👧🏼‍👦🏾",
      "1️⃣",
      "#️⃣",
      "*️⃣",
      "★",
      "✦",
      "⚡",
      "✓",
      "❤️",
      "ℹ️",
    ];
    const e = await Etude.open(":memory:");
    try {
      for (const icon of validIcons) {
        assert.equal(isValidEmojiIcon(icon), true, `expected valid emoji/symbol: ${icon}`);
        assert.equal(sanitizeBareNoteIcon(icon), icon);
        assert.equal(deckIcon(`emoji:${icon}`), `emoji:${icon}`, `expected deckIcon parity for emoji:${icon}`);
        const bareNote = e.notes.create({ title: `Bare ${icon}`, icon });
        assert.equal(bareNote.icon, icon, `expected notes.create bare parity for ${icon}`);
        const prefixedNote = e.notes.create({ title: `Prefixed ${icon}`, icon: `emoji:${icon}` });
        assert.equal(prefixedNote.icon, `emoji:${icon}`, `expected notes.create prefixed parity for emoji:${icon}`);
      }
    } finally {
      e.close();
    }
  });

  it("rejects arbitrary ASCII words like 'megaphone', multi-emoji text, whitespace, and markup", () => {
    for (const bad of ["", " ", "megaphone", "book-open", "bell_ring", "a", "123", "📄abc", "ℹ️a", "📚✏️", "<svg>", "none", "default", "art:world", "emoji:megaphone", "media:files/abc.png"]) {
      assert.equal(sanitizeBareNoteIcon(bad), null, `expected rejected bare icon: ${bad}`);
    }
    assert.equal(isValidEmojiIcon("megaphone"), false);
    assert.equal(isValidEmojiIcon("📄abc"), false);
    assert.equal(isValidEmojiIcon("📚✏️"), false);
    assert.throws(() => deckIcon("emoji:megaphone"), /deck icon/);
    assert.throws(() => deckIcon("emoji: 📘"), /deck icon/);
  });

  it("returns null on ANY invalid icon when cleanIcon({ lenient: true }) is used (sync safety)", () => {
    assert.equal(cleanIcon("emoji:megaphone", { lenient: true }), null);
    assert.equal(cleanIcon("bar-chart-horizontal", { lenient: true }), null);
    assert.equal(cleanIcon("my icon", { lenient: true }), null);
    assert.equal(cleanIcon("art:../traversal", { lenient: true }), null);
    assert.equal(cleanIcon("media:files/bad.png", { lenient: true }), null);
    assert.equal(cleanIcon("👩🏽‍👩🏻‍👧🏼‍👦🏾"), "👩🏽‍👩🏻‍👧🏼‍👦🏾");
    assert.equal(cleanIcon("emoji:👩🏽‍👩🏻‍👧🏼‍👦🏾"), "emoji:👩🏽‍👩🏻‍👧🏼‍👦🏾");
    assert.throws(() => cleanIcon("emoji:megaphone"), /deck icon/);
    assert.throws(() => cleanIcon("bar-chart-horizontal"), /a note icon is an emoji/);
    assert.throws(() => cleanIcon("my icon"), /a note icon is an emoji/);
  });

  it("rejects plain words on notes.create/update while letting legacy synced notes fall back to null", async () => {
    const e = await Etude.open(":memory:");
    try {
      assert.throws(() => e.notes.create({ title: "Announcements", icon: "megaphone" }), /a note icon is an emoji/);
      const page = e.notes.create({ title: "Announcements", icon: "📢" });
      assert.equal(page.icon, "📢");
      assert.throws(() => e.notes.update(page.id, { icon: "megaphone" }), /a note icon is an emoji/);

      for (const [id, icon] of [
        ["legacy-sync-word", "megaphone"],
        ["legacy-sync-prefixed", "emoji:megaphone"],
        ["legacy-sync-long", "bar-chart-horizontal"],
        ["legacy-sync-space", "my icon"],
      ]) {
        const syncedOk = e.notes.writeFromSync(id, {
          kind: "page",
          title: `Legacy ${id}`,
          icon,
          doc: { type: "doc", content: [] },
          archived: 0,
          position: 0,
        });
        assert.equal(syncedOk, true, `expected writeFromSync not to fail for ${icon}`);
        assert.equal(e.notes.get(id)?.icon, null, `expected null fallback for ${icon}`);
      }
    } finally {
      e.close();
    }
  });

  it("enforces overflow-hidden bounding boxes in note-icon.tsx and index.css", () => {
    const iconTsx = readFileSync("web/src/editor/note-icon.tsx", "utf8");
    assert.match(iconTsx, /overflow-hidden/);
    assert.match(iconTsx, /shrink-0/);
    const css = readCss();
    assert.match(css, /\.note-page-icon\s*\{[^}]*overflow:\s*hidden/s);
    assert.match(css, /\.note-tab-icon\s*\{[^}]*overflow:\s*hidden/s);
  });
});

describe("calendar due-badge navigation & study-day rollover helpers", () => {
  it("routes today/overdue due badges to /study?noNew=1 and future badges to inclusive scheduled Browse", () => {
    assert.equal(dueBadgeDestination("2026-12-14", "2026-12-14"), "/study?noNew=1");
    assert.equal(dueBadgeDestination("2026-12-13", "2026-12-14"), "/study?noNew=1");
    const futureUrl = dueBadgeDestination("2026-12-17", "2026-12-14");
    assert.equal(futureUrl, "/browse?q=-is%3Anew%20prop%3Adue%3C%3D4");

    // Verify the compiled Browse query includes evening cards on the target study day (e.g., Dec 17 at 23:00
    // when viewed from Dec 14 at 09:00) instead of dropping cards due after 09:00 on Dec 17.
    const q = new URLSearchParams(futureUrl.split("?")[1]).get("q")!;
    const morningNow = new Date(2026, 11, 14, 9, 0, 0);
    const compiled = compile(q, morningNow);
    const cutoffIso = String(compiled.params[0]);
    const eveningTargetCardIso = new Date(2026, 11, 17, 23, 0, 0).toISOString();
    const preRolloverTargetCardIso = new Date(2026, 11, 18, 3, 30, 0).toISOString();
    assert.ok(eveningTargetCardIso <= cutoffIso, `expected ${eveningTargetCardIso} <= ${cutoffIso}`);
    assert.ok(preRolloverTargetCardIso <= cutoffIso, `expected ${preRolloverTargetCardIso} <= ${cutoffIso}`);
  });

  it("encodes hour-granularity primitive clock keys so 30s ticks bail out until hour/day changes", () => {
    const t1 = new Date(2026, 11, 15, 1, 12, 5);
    const t2 = new Date(2026, 11, 15, 1, 59, 55);
    const t3 = new Date(2026, 11, 15, 2, 0, 0);
    assert.equal(calendarClockKey(t1), "2026-12-15|1");
    assert.equal(calendarClockKey(t1), calendarClockKey(t2));
    assert.notEqual(calendarClockKey(t1), calendarClockKey(t3));
    assert.equal(studyDayKey(dateFromCalendarClockKey("2026-12-15|1"), 4), "2026-12-14");
    assert.equal(isPreRolloverWindow(dateFromCalendarClockKey("2026-12-15|1"), 4), true);
    assert.equal(studyDayKey(dateFromCalendarClockKey("2026-12-15|4"), 4), "2026-12-15");
    assert.equal(isPreRolloverWindow(dateFromCalendarClockKey("2026-12-15|4"), 4), false);
  });

  it("detects pre-rollover window (00:00–03:59), maps studyDayKey, and honors localized i18n keys with safe fallback", () => {
    const lateNight = new Date(2026, 11, 15, 1, 38, 0);
    const morning = new Date(2026, 11, 15, 4, 0, 0);

    assert.equal(isPreRolloverWindow(lateNight, 4), true);
    assert.equal(studyDayKey(lateNight, 4), "2026-12-14");
    assert.equal(isPreRolloverWindow(morning, 4), false);
    assert.equal(studyDayKey(morning, 4), "2026-12-15");
    assert.equal(isPreRolloverWindow(lateNight, 0), false);
    assert.equal(studyDayKey(lateNight, 0), "2026-12-15");

    const label = formatRolloverHour(4, "en-US");
    assert.match(label, /4:00/);
    const tip = dueBadgeTitle(4, "2026-12-14", "2026-12-14", label);
    assert.match(tip, /4 cards due/);
    assert.match(tip, /study due cards only/);
    assert.match(tip, /rolls over at/);

    const calls: string[] = [];
    const mockT = (key: string, params?: Record<string, string | number>) => {
      calls.push(key);
      return `${key}:${JSON.stringify(params)}`;
    };
    assert.equal(
      dueBadgeTitle(3, "2026-12-14", "2026-12-14", null, mockT),
      'calendar.dueBadge.studyTitle:{"count":3}',
    );
    assert.equal(
      dueBadgeTitle(3, "2026-12-14", "2026-12-14", label, mockT),
      `calendar.dueBadge.studyRolloverTitle:${JSON.stringify({ count: 3, hour: label })}`,
    );
    assert.equal(
      dueBadgeTitle(3, "2026-12-17", "2026-12-14", null, mockT),
      'calendar.dueBadge.futureTitle:{"count":3}',
    );
    const notice = rolloverNoticeText("Dec 14", label, mockT);
    assert.equal(notice.label, `calendar.rollover.label:${JSON.stringify({ date: "Dec 14", hour: label })}`);
    assert.equal(notice.detail, `calendar.rollover.detail:${JSON.stringify({ date: "Dec 14", hour: label })}`);
    assert.deepEqual(calls, [
      "calendar.dueBadge.studyTitle",
      "calendar.dueBadge.studyRolloverTitle",
      "calendar.dueBadge.futureTitle",
      "calendar.rollover.label",
      "calendar.rollover.detail",
    ]);

    // Missing catalog keys fall back cleanly instead of leaking raw key names.
    const identityT = (key: string) => key;
    assert.match(rolloverNoticeText("Dec 14", label, identityT).label, /Study day stays on Dec 14 until/);
    assert.match(dueBadgeTitle(2, "2026-12-17", "2026-12-14", null, identityT), /2 cards due on 2026-12-17/);
  });

  it("renders the rollover notice pill in calendar/index.tsx and not duplicated in agenda-view.tsx", () => {
    const calIndex = readFileSync("web/src/pages/calendar/index.tsx", "utf8");
    const agendaView = readFileSync("web/src/pages/calendar/agenda-view.tsx", "utf8");
    assert.match(calIndex, /className="cal-rollover-note"/);
    assert.doesNotMatch(agendaView, /cal-rollover-note/);
  });
});

describe("market multi-face item vs card summary", () => {
  it("emits cards count in deck summary when static multi-face types produce more cards than items", () => {
    const file: MarketFile<"deck"> = {
      etudeMarket: 1,
      kind: "deck",
      id: "geo-sample",
      name: "Geography Sample",
      description: "Places with four faces each.",
      author: "tester",
      version: "1.0.0",
      updated: "2026-12-15",
      tags: ["geography"],
      content: {
        etude: "pack/1",
        types: [{ id: "geo-place", name: "Place", fields: [{ name: "name" }], faces: ["capital", "flag", "map", "region"] } as any],
        decks: [{ name: "Geography" }],
        items: [
          { id: "p1", type: "geo-place", deck: "Geography", fields: { name: "Brazil" } },
          { id: "p2", type: "geo-place", deck: "Geography", fields: { name: "Japan" } },
        ],
      },
    };
    const summary = summarize(file);
    assert.ok("decks" in summary);
    assert.equal(summary.items, 2);
    assert.equal(summary.cards, 8);
  });
});
