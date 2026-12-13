import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { buildDrawerChatGroups, CHAT_CHUNK_MAX, CHAT_CHUNK_MIN, type ChatGroupFormatters, type ChatGroupLabels } from "../web/src/lib/chat-groups.ts";

const labels: ChatGroupLabels = {
  active: "Active",
  pinned: "Pinned",
  today: "Today",
  yesterday: "Yesterday",
  prev7Days: "Previous 7 days",
  older: "Older",
};

const fmt: ChatGroupFormatters = {
  weekday: (d) => d.toLocaleDateString("en-US", { weekday: "short" }),
  monthDay: (d) => d.toLocaleDateString("en-US", { month: "short", day: "numeric" }),
  month: (d, includeYear) => d.toLocaleDateString("en-US", { month: "long", ...(includeYear ? { year: "numeric" } : {}) }),
};

const localIso = (y: number, mo: number, day: number, h: number, m: number) =>
  new Date(y, mo - 1, day, h, m, 0).toISOString();

const NOW = new Date(2026, 11, 12, 18, 45, 0); // Sat Dec 12, 2026 18:45 local

describe("buildDrawerChatGroups", () => {
  it("keeps light buckets intact without unnecessary splitting", () => {
    const items = [
      { id: "c1", updated: localIso(2026, 12, 12, 18, 30) },
      { id: "c2", updated: localIso(2026, 12, 12, 14, 10) },
      { id: "c3", updated: localIso(2026, 12, 12, 9, 0) },
      { id: "c4", updated: localIso(2026, 12, 11, 20, 0) },
      { id: "c5", updated: localIso(2026, 12, 9, 11, 0) },
    ];
    const { groups } = buildDrawerChatGroups({
      items,
      now: NOW,
      activeIds: new Set(),
      runningIds: new Set(),
      isPinned: () => false,
      visibleLimit: 80,
      labels,
      fmt,
    });
    assert.deepEqual(
      groups.map((g) => [g.label, g.items.length]),
      [["Today", 3], ["Yesterday", 1], ["Previous 7 days", 1]],
    );
  });

  it("places running and open-tab chats into Active ahead of Pinned without duplicating rows", () => {
    const items = [
      { id: "open-1", updated: localIso(2026, 12, 12, 18, 20), pinned: false },
      { id: "run-1", updated: localIso(2026, 12, 10, 10, 0), pinned: true },
      { id: "pin-1", updated: localIso(2026, 12, 12, 15, 0), pinned: true },
      { id: "norm-1", updated: localIso(2026, 12, 12, 12, 0), pinned: false },
    ];
    const { groups } = buildDrawerChatGroups({
      items,
      now: NOW,
      activeIds: new Set(["open-1"]),
      runningIds: new Set(["run-1"]),
      isPinned: (c) => c.pinned,
      visibleLimit: 80,
      labels,
      fmt,
    });
    assert.deepEqual(groups.map((g) => g.label), ["Active", "Pinned", "Today"]);
    assert.deepEqual(groups[0].items.map((c) => c.id), ["run-1", "open-1"]);
    assert.deepEqual(groups[1].items.map((c) => c.id), ["pin-1"]);
    assert.deepEqual(groups[2].items.map((c) => c.id), ["norm-1"]);
  });

  it("dynamically chunks a heavy 47-chat day into balanced clock ranges (no tiny stubs or giant walls)", () => {
    const minutes = [
      // 18:00-18:40 (10 chats)
      ...Array.from({ length: 10 }, (_, i) => [18, 40 - i * 4]),
      // 15:00-17:50 (11 chats)
      ...Array.from({ length: 11 }, (_, i) => [15 + Math.floor((i * 15) / 60), (i * 15) % 60]).reverse(),
      // 12:00-14:50 (9 chats)
      ...Array.from({ length: 9 }, (_, i) => [12 + Math.floor((i * 18) / 60), (i * 18) % 60]).reverse(),
      // 08:00-11:50 (10 chats)
      ...Array.from({ length: 10 }, (_, i) => [8 + Math.floor((i * 22) / 60), (i * 22) % 60]).reverse(),
      // 06:00-07:50 (7 chats)
      ...Array.from({ length: 7 }, (_, i) => [6 + Math.floor((i * 15) / 60), (i * 15) % 60]).reverse(),
    ];
    const items = minutes
      .map(([h, m], idx) => ({ id: `t-${idx}`, updated: localIso(2026, 12, 12, h, m) }))
      .sort((a, b) => b.updated.localeCompare(a.updated));

    const { groups } = buildDrawerChatGroups({
      items,
      now: NOW,
      activeIds: new Set(),
      runningIds: new Set(),
      isPinned: () => false,
      visibleLimit: 80,
      labels,
      fmt,
    });
    assert.ok(groups.length >= 4 && groups.length <= 7, `expected 4-7 chunks, got ${groups.length}`);
    assert.equal(groups.reduce((s, g) => s + g.items.length, 0), 47);
    for (const g of groups) {
      assert.ok(g.items.length >= CHAT_CHUNK_MIN, `chunk "${g.label}" too small: ${g.items.length}`);
      assert.ok(g.items.length <= CHAT_CHUNK_MAX + 2, `chunk "${g.label}" too large: ${g.items.length}`);
      assert.match(g.label, /^Today · \d{2}:\d{2}–\d{2}:\d{2}$/);
    }
  });

  it("merges tiny isolated hour stubs into neighboring time windows", () => {
    // 11 chats in 18:00-18:40 + 2 chats at 09:00 + 5 chats at 13:00-14:30 = 18 total
    const items = [
      ...Array.from({ length: 11 }, (_, i) => ({ id: `e-${i}`, updated: localIso(2026, 12, 12, 18, 40 - i * 3) })),
      ...Array.from({ length: 5 }, (_, i) => ({ id: `a-${i}`, updated: localIso(2026, 12, 12, 14, 30 - i * 10) })),
      { id: "m-1", updated: localIso(2026, 12, 12, 9, 20) },
      { id: "m-2", updated: localIso(2026, 12, 12, 9, 10) },
    ];
    const { groups } = buildDrawerChatGroups({
      items,
      now: NOW,
      activeIds: new Set(),
      runningIds: new Set(),
      isPinned: () => false,
      visibleLimit: 80,
      labels,
      fmt,
    });
    assert.equal(groups.length, 2);
    assert.deepEqual(groups.map((g) => g.items.length), [11, 7]);
  });

  it("handles 20 chats with identical timestamps safely without infinite recursion", () => {
    const same = localIso(2026, 12, 12, 18, 15);
    const items = Array.from({ length: 20 }, (_, i) => ({ id: `dup-${i}`, updated: same }));
    const { groups } = buildDrawerChatGroups({
      items,
      now: NOW,
      activeIds: new Set(),
      runningIds: new Set(),
      isPinned: () => false,
      visibleLimit: 80,
      labels,
      fmt,
    });
    assert.equal(groups.length, 1);
    assert.equal(groups[0].label, "Today");
    assert.equal(groups[0].items.length, 20);
  });

  it("subdivides Previous 7 days by day and merges quiet adjacent days", () => {
    const items = [
      // Thu Dec 10 (7 chats)
      ...Array.from({ length: 7 }, (_, i) => ({ id: `thu-${i}`, updated: localIso(2026, 12, 10, 17 - i, 0) })),
      // Wed Dec 9 (5 chats)
      ...Array.from({ length: 5 }, (_, i) => ({ id: `wed-${i}`, updated: localIso(2026, 12, 9, 16 - i, 0) })),
      // Tue Dec 8 (2 chats)
      { id: "tue-1", updated: localIso(2026, 12, 8, 15, 0) },
      { id: "tue-2", updated: localIso(2026, 12, 8, 11, 0) },
      // Mon Dec 7 (2 chats)
      { id: "mon-1", updated: localIso(2026, 12, 7, 14, 0) },
      { id: "mon-2", updated: localIso(2026, 12, 7, 10, 0) },
    ];
    const { groups } = buildDrawerChatGroups({
      items,
      now: NOW,
      activeIds: new Set(),
      runningIds: new Set(),
      isPinned: () => false,
      visibleLimit: 80,
      labels,
      fmt,
    });
    assert.deepEqual(
      groups.map((g) => [g.label, g.items.length]),
      [["Thu", 7], ["Wed", 5], ["Mon–Tue", 4]],
    );
  });

  it("subdivides busy Older months into week/day ranges and merges quiet months", () => {
    const items = [
      // Nov 2026: 16 chats across the month
      ...Array.from({ length: 8 }, (_, i) => ({ id: `n2-${i}`, updated: localIso(2026, 11, 29 - i, 12, 0) })),
      ...Array.from({ length: 8 }, (_, i) => ({ id: `n1-${i}`, updated: localIso(2026, 11, 12 - i, 12, 0) })),
      // Oct 2026: 2 chats, Sep 2026: 2 chats
      { id: "o-1", updated: localIso(2026, 10, 15, 12, 0) },
      { id: "o-2", updated: localIso(2026, 10, 5, 12, 0) },
      { id: "s-1", updated: localIso(2026, 9, 20, 12, 0) },
      { id: "s-2", updated: localIso(2026, 9, 10, 12, 0) },
    ];
    const { groups } = buildDrawerChatGroups({
      items,
      now: NOW,
      activeIds: new Set(),
      runningIds: new Set(),
      isPinned: () => false,
      visibleLimit: 80,
      labels,
      fmt,
    });
    assert.equal(groups.reduce((s, g) => s + g.items.length, 0), 20);
    assert.ok(groups.every((g) => g.items.length >= CHAT_CHUNK_MIN), JSON.stringify(groups.map((g) => [g.label, g.items.length])));
    assert.equal(groups[groups.length - 1].label, "September–October");
    assert.equal(groups[groups.length - 1].items.length, 4);
  });
});
