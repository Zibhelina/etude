import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { collectPrecacheAssets } from "../src/browser/vite.config.ts";
import { Etude } from "../src/core/engine.ts";
import { buildHomeSummary, libraryDueBadge } from "../src/core/home.ts";
import { queueSource } from "../src/core/queue-source.ts";
import { createApp } from "../src/server/app.ts";

async function fixture(t: TestContext, disk = false) {
  const home = mkdtempSync(join(tmpdir(), "etude-perf-"));
  const e = await Etude.open(disk ? join(home, "test.db") : ":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return e;
}

function card(e: Etude, id: string, deck = "Course") {
  e.upsertItem({ id, type: "basic", deck, fields: { front: id, back: "answer" } });
  return e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id = ?", id)!.id;
}

function review(e: Etude, id: number, at: Date, practice = false) {
  e.db.run("INSERT INTO reviews(card_id,ts,rating,state,card_before,due_after,practice) VALUES(?,?,3,2,'{}',?,?)",
    id, at.toISOString(), at.toISOString(), Number(practice));
}

function timezone(t: TestContext, zone: string) {
  const before = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => {
    if (before === undefined) delete process.env.TZ;
    else process.env.TZ = before;
  });
}

test("the worker loads one shared frame module lazily and its import stays visible to offline install", () => {
  const core = readFileSync(new URL("../src/browser/worker-core.ts", import.meta.url), "utf8");
  assert.doesNotMatch(core, /from\s+["']\.\/frame-local\.ts["']/);
  const load = core.match(/\?\?=\s*(import\(["']\.\/frame-local\.ts["']\))/);
  assert.ok(load);
  const assets = collectPrecacheAssets({
    "assets/worker.js": { type: "asset", source: 'import("./worker-core.js")' },
    "assets/worker-core.js": { type: "asset", source: load[1].replace(".ts", ".js") },
    "assets/frame-local.js": { type: "asset", source: "export {}" },
  }, "/app/");
  assert.ok(assets.includes("/app/assets/frame-local.js"));
});

for (const zone of ["America/New_York", "Asia/Kathmandu"]) {
  test(`scoped streaks stop at a gap and extend past the loaded window in ${zone}`, async (t) => {
    timezone(t, zone);
    t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 2, 10, 12) });
    const e = await fixture(t);
    const id = card(e, "focus");
    const day = (n: number) => new Date(2026, 2, 10 - n, 4, 1);
    const archived = card(e, "old");
    e.setArchived(["old"], true);
    review(e, archived, day(2));
    review(e, card(e, "other", "Other"), day(2));
    review(e, id, day(2), true);
    for (const offset of [1, 3, 45]) review(e, id, day(offset));
    const all = t.mock.method(e.db, "all");
    const scans = () => all.mock.calls.filter(({ arguments: [sql] }) => /FROM reviews r .*r\.ts < \?/s.test(sql)).length;
    const scope = { query: "deck:Course" };
    const check = (days: number, streak: number, expectedScans: number) => {
      all.mock.resetCalls();
      const library = e.libraryStats(scope, days);
      const full = e.stats(scope, days);
      assert.deepEqual(library.days, full.days);
      assert.deepEqual(library.today, full.today);
      assert.deepEqual([library.streak, full.streak], [streak, streak]);
      assert.equal(scans(), expectedScans);
    };
    check(7, 1, 0);
    check(1, 1, 1); // Full stats also has the 30-day retention window.
    review(e, id, day(0));
    check(14, 2, 0);
    for (let i = 2; i <= 34; i++) review(e, id, day(i));
    check(7, 35, 2);
    check(40, 35, 0);
  });
}

test("Home counts study days once per stamp, zone and rollover, including external writes and rollback", async (t) => {
  timezone(t, "UTC");
  const now = new Date("2026-01-12T14:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const e = await fixture(t, true);
  const id = card(e, "sample");
  review(e, id, new Date("2026-01-12T03:59:00Z"));
  review(e, id, new Date("2026-01-12T04:00:00Z"));
  review(e, id, now, true);
  const all = t.mock.method(e.db, "all");
  const get = t.mock.method(e.db, "get");
  const scans = () => all.mock.calls.filter(({ arguments: [sql] }) => /DISTINCT substr\(ts, 1, 16\)/.test(sql)).length;
  const summary = buildHomeSummary(e);
  assert.deepEqual([summary.progress.activeDays, summary.today.done, summary.today.daysSinceLastReview], [2, 1, 0]);
  assert.deepEqual(buildHomeSummary(e, { now }), summary);
  assert.equal(scans(), 1);
  assert.ok(get.mock.calls.some(({ arguments: [sql] }) => /COUNT\(\*\) FROM reviews WHERE practice = 0 AND ts >= \?/i.test(sql)));
  get.mock.resetCalls();
  assert.deepEqual(libraryDueBadge(e), { dueTotal: summary.today.dueTotal, returning: false });
  const badge = get.mock.calls.map((c) => c.arguments[0]).filter((s) => /max\(ts\)/i.test(s));
  assert.equal(badge.length, 1);
  assert.doesNotMatch(badge[0], /sum|count/i);
  process.env.TZ = "Asia/Kathmandu";
  assert.equal(buildHomeSummary(e).progress.activeDays, 1);
  assert.equal(scans(), 2);
  e.updateSettings({ dayStartHour: 10 });
  const active = () => buildHomeSummary(e, { now }).progress.activeDays;
  assert.equal(active(), 1);
  assert.equal(scans(), 3);
  const other = await Etude.open(join(e.home, "test.db"), { home: e.home });
  try { review(other, id, new Date("2026-01-05T12:00:00Z")); } finally { other.close(); }
  assert.equal(active(), 2);
  assert.throws(() => e.db.tx(() => {
    e.db.run("DELETE FROM reviews");
    assert.equal(active(), 0);
    throw new Error("rollback");
  }), /rollback/);
  assert.equal(active(), 2);
  e.rate(id, 3, { at: now });
  assert.equal(active(), 3);
  e.undo();
  assert.equal(active(), 2);
});

test("deck totals match the original prefix rules across missing and archived ancestors", async (t) => {
  const e = await fixture(t);
  const names = ["A::B::X", "A::B", "A", "A::C::D", "A::Z", "Aardvark"];
  names.forEach((name, i) => card(e, "item" + i, name));
  e.db.run("DELETE FROM decks WHERE name='A::C'");
  e.db.run("UPDATE decks SET archived=1 WHERE name IN ('A::B','A::Z')");
  e.db.run("UPDATE cards SET state=2 WHERE item_id='item0'");
  card(e, "notes-tutorial.sample", "Renamed::Leaf");
  e.db.run("UPDATE items SET source='note:sample' WHERE id='notes-tutorial.sample'");
  for (const archived of [false, true]) {
    const tree = e.deckTree({ archived });
    for (const d of tree) {
      const included = names.filter((n) => (n === d.name || n.startsWith(d.name + "::")) &&
        (d.archived || !["A::B", "A::Z"].includes(n)));
      if (d.name.startsWith("Renamed")) {
        assert.equal(d.examples, true);
        continue;
      }
      assert.deepEqual([d.cards, d.unseen], [included.length, included.filter((n) => n !== names[0]).length]);
      assert.equal(d.examples, undefined);
      const counts = e.counts({ deck: d.name });
      assert.deepEqual([d.new, d.review, d.doneToday], [counts.new, counts.review, counts.doneToday]);
    }
  }
});

test("bulk membership preserves deck encounter order, answer-only decks, exact names and ASCII descendants", async (t) => {
  const e = await fixture(t);
  const names = ["Tree::Z", "Tree", "Tree::A::B", "Tree::S", "É::X", "Treehouse"];
  const ids = names.map((n, i) => card(e, "test" + i, n));
  for (const i of [3, 2, 0]) review(e, ids[i], new Date());
  e.setSuspended([ids[3]], true);
  const src = queueSource(e);
  const lower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
  const order = [...names.filter((_, i) => i !== 3), names[3]];
  for (const deck of [...names, "tree", "Tree::A", "é", "É", "Missing"]) {
    const matches = order.filter((n) => n === deck || lower(n).startsWith(lower(deck) + "::"));
    assert.deepEqual(src.cards(deck).map((c) => c.deck), matches.filter((n) => n !== names[3]));
    assert.deepEqual(src.answers(deck).map((c) => c.deck), matches.filter((n) => [3, 2, 0].includes(names.indexOf(n))));
  }
});

test("Watch compaction and day-based nextDue preserve exact queue order and restricted API counts", async (t) => {
  const now = new Date(2026, 5, 10, 12);
  t.mock.timers.enable({ apis: ["Date"], now });
  const e = await fixture(t);
  const ids = Array.from({ length: 14 }, (_, i) => card(e, "row" + i, i % 2 ? "A::Study" : "A::Watch"));
  e.updateDeck("A::Watch", { config: { mode: "watch" } });
  const due = new Date(2026, 5, 12, 17).toISOString();
  e.db.run("UPDATE cards SET state=2, due=? WHERE id >= ?", due, ids[6]);
  const soon = new Date(+now + 5 * 60_000).toISOString();
  e.db.run("UPDATE cards SET state=1, due=? WHERE id=?", soon, ids[5]);
  const day = t.mock.method(e, "dayStart");
  const q = e.queue({ deck: "A" });
  assert.deepEqual(q.news.map((c) => c.id), [ids[1], ids[3]]);
  assert.deepEqual(q.learning.map((c) => c.id), [ids[5]]);
  assert.equal(q.nextLater, new Date(2026, 5, 12, 4).toISOString());
  assert.equal(day.mock.calls.filter((c) => c.arguments[0]?.toISOString() === due).length, 1);
  const scope = { deck: "A", allowedCardIds: [ids[3], ids[6], ids[7]] };
  const app = createApp(e);
  const response = await app.request("/api/study/counts", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(scope) });
  assert.deepEqual(await response.json(), e.counts(scope));
  assert.equal(e.next(scope).card?.cardId, ids[3]);
  assert.equal(e.counts({ ...scope, allowedCardIds: [ids[6]] }).nextDue, null);
  assert.deepEqual(e.queue({ ...scope, ahead: true }).reviews.map((c) => c.id), [ids[7]]);
});

test("note summaries preserve whitespace, child counts, order and shares without reading body columns", async (t) => {
  const e = await fixture(t);
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-03-01T00:00:00Z") });
  const a = e.notes.create({ title: "Page" });
  const b = e.notes.create({ title: "Canvas", kind: "canvas", parentId: a.id });
  const share = { space: "space", role: "edit" as const, root: true, readonly: false };
  e.notes.shareOf = () => new Map([[a.id, share]]);
  e.db.run("UPDATE notes SET text=?, doc=? WHERE id=?", "\t\u00a0\u2003", JSON.stringify({ type: "doc", data: "x".repeat(65536) }), a.id);
  e.db.run("UPDATE notes SET text='drawn', scene=? WHERE id=?", JSON.stringify({ elements: [], data: "x".repeat(65536) }), b.id);
  const all = t.mock.method(e.db, "all");
  const get = t.mock.method(e.db, "get");
  const pinned = e.notes.pin(a.id);
  assert.equal(pinned.children, 1);
  assert.deepEqual(pinned.share, share);
  assert.equal(pinned.empty, true);
  e.notes.pin(b.id);
  e.notes.markOpened(a.id);
  e.notes.markOpened(b.id);
  e.db.run("UPDATE notes SET pinned='2026-01-01', opened='2026-01-01' WHERE id=?", a.id);
  assert.deepEqual(e.notes.pinnedList().map((n) => [n.id, n.empty, n.share]), [[a.id, true, share], [b.id, false, undefined]]);
  assert.deepEqual(e.notes.recent(1).map((n) => n.id), [b.id]);
  assert.equal(e.notes.unpin(a.id).pinned, null);
  assert.throws(() => e.notes.pin("absent"), /no note/);
  assert.throws(() => e.notes.unpin("absent"), /no note/);
  assert.throws(() => e.notes.markOpened("absent"), /no note/);
  const sql = [...all.mock.calls, ...get.mock.calls].map((c) => c.arguments[0]).filter((s) => /FROM notes/i.test(s));
  assert.ok(sql.length >= 7);
  for (const s of sql) assert.doesNotMatch(s, /\b(doc|scene)\b|SELECT\s+(?:n\.)?\*/i);
});
