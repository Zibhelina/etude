import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { JSDOM } from "jsdom";
import { transformSync } from "rolldown/experimental";
import { createSnapshot, restoreSnapshot } from "../src/core/agent-snapshots.ts";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import type { SqlValue } from "../src/core/sql-types.ts";
import type { CardRow } from "../src/core/model.ts";
import { retrievability } from "../src/core/scheduler.ts";
import { Etude } from "../src/core/engine.ts";
import { buildHomeSummary } from "../src/core/home.ts";
import { createApp } from "../src/server/app.ts";

async function fixture(t: TestContext, disk = false) {
  const home = mkdtempSync(join(tmpdir(), "etude-wave4-"));
  const e = await Etude.open(disk ? join(home, "test.db") : ":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return e;
}

function trace(t: TestContext, e: Etude) {
  const all = e.db.all.bind(e.db);
  const get = e.db.get.bind(e.db);
  let reads: { sql: string; rows: number }[] = [];
  let calls = 0;
  e.db.all = <T>(sql: string, ...params: SqlValue[]) => {
    const rows = all<T>(sql, ...params);
    reads.push({ sql, rows: rows.length });
    calls++;
    return rows;
  };
  e.db.get = <T>(sql: string, ...params: SqlValue[]) => {
    calls++;
    return get<T>(sql, ...params);
  };
  return async <T>(label: string, run: () => T) => {
    calls = 0;
    reads = [];
    const start = performance.now();
    const value = await run();
    const ms = performance.now() - start;
    t.diagnostic(`${label} ${calls} SQL, ${reads.reduce((n, r) => n + r.rows, 0)} rows via all, ${ms.toFixed(1)} ms`);
    return { value, calls, reads };
  };
}

function seed(e: Etude, decks: number, cards: number, watch = false) {
  e.db.sql.exec(`
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < ${decks})
    INSERT INTO decks(id,name,config) SELECT n,'D'||n,CASE WHEN ${Number(watch)} AND n%2=0 THEN '{"mode":"watch"}' ELSE '{}' END FROM seq;
    WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < ${cards})
    INSERT INTO items(id,type,deck_id,fields,created,updated,ord)
      SELECT 'i'||n,'basic',1+(n-1)%${decks},'{"front":"q","back":"a"}','2020-01-01','2020-01-01',n FROM seq;
    INSERT INTO cards(id,item_id,state,due,last_review,stability,difficulty,reps)
      SELECT ord,id,2,'2021-01-01T12:00:00.000Z','2020-12-30T12:00:00.000Z',1+ord%37,4,1 FROM items;
  `);
}

function history(e: Etude) {
  e.db.sql.exec(`WITH RECURSIVE seq(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM seq WHERE n < 200000)
    INSERT INTO reviews(card_id,ts,rating,state,card_before,due_after,duration_ms)
    SELECT 1,strftime('%Y-%m-%dT%H:%M:%fZ','2021-01-01','+'||n||' minutes'),3,2,'{}','2021-01-01',1200 FROM seq`);
}

test("archive folds 500 roots in one card read, including live descendants but excluding archived items", async (t) => {
  const e = await fixture(t);
  seed(e, 502, 1004);
  e.db.run("UPDATE decks SET archived=1");
  e.db.run("UPDATE decks SET name='D1::Child' WHERE id=2");
  e.db.run("UPDATE decks SET name='D1::Child::Leaf', archived=0 WHERE id=3");
  e.db.run("UPDATE items SET archived=1 WHERE id='i3'");
  e.db.run("UPDATE cards SET suspended=1 WHERE id=2");
  const measure = trace(t, e);
  const { value, calls, reads } = await measure("Archive", () => e.archiveSummary());
  const app = createApp(e);
  const count = await measure("Archive count", () => app.request("/api/decks/archive-count"));
  assert.deepEqual(await count.value.json(), { count: value.length });
  assert.ok(!count.reads.some(({ sql }) => /FROM cards/.test(sql)));
  assert.equal(value.length, 500);
  const first = value.find((d) => d.name === "D1")!;
  assert.deepEqual([first.cards, first.studied, first.due, first.curve.length], [5, 5, 4, 25]);
  assert.deepEqual(first.subdecks, [{ name: "D1::Child", cards: 3 }]);
  assert.ok(value.every((d) => d.name === "D1" || (d.cards === 2 && d.due === 2 && d.studied === 2)));
  assert.ok(calls < 20);
  assert.equal(reads.filter((r) => r.sql.includes("FROM cards")).length, 1);
});

test("global next skips Watch rows and broad analytics batch configuration reads", async (t) => {
  const e = await fixture(t);
  seed(e, 2000, 50000, true);
  const app = createApp(e);
  const measure = trace(t, e);
  const next = await measure("GET next", () => app.request("/api/study/next"));
  assert.equal(next.value.status, 200);
  const result = await next.value.json();
  assert.equal(result.counts.review, 25000);
  assert.equal(result.card.cardId, 1);
  const stats = await measure("Library", () => app.request("/api/stats/library"));
  assert.equal((await stats.value.json()).forecast[0].due, 50000);
  const cached = await measure("Library hit", () => app.request("/api/stats/library"));
  const browse = await measure("Browse", () => app.request("/api/items?limit=1000"));
  assert.equal((await browse.value.json()).rows.length, 1000);
  assert.ok(next.calls < 30);
  const bulk = next.reads.filter((r) => r.rows > 2000);
  assert.equal(bulk.length, 1);
  assert.equal(bulk[0].rows, 25000);
  assert.doesNotMatch(bulk[0].sql, /c\.\*/);
  assert.ok(stats.calls < 15 && cached.calls < 5 && browse.calls < 15);
});

test("returning Home shares queue rows with warmup and keeps active days across note opens", async (t) => {
  const e = await fixture(t);
  seed(e, 2000, 50000);
  history(e);
  const note = e.notes.create({ title: "Scratch" });
  const measure = trace(t, e);
  const cold = await measure("Home", () => buildHomeSummary(e));
  e.notes.markOpened(note.id);
  const warm = await measure("Home after note", () => buildHomeSummary(e));
  assert.equal(cold.value.state, "returning");
  assert.equal(cold.value.today.warmupDeckCount, 15);
  assert.deepEqual(warm.value.today.warmupDecks, cold.value.today.warmupDecks);
  for (const { reads } of [cold, warm]) assert.equal(reads.filter((r) => r.rows >= 50000 && /FROM cards/.test(r.sql)).length, 1);
  assert.ok(!warm.reads.some((r) => /DISTINCT substr\(ts/.test(r.sql)));
  assert.ok(cold.reads.every((r) => r.rows <= 50000));
  assert.equal(cold.value.progress.activeDays, warm.value.progress.activeDays);
});

test("Home warmup matches a full FSRS sort across ties, Watch, suspension, burial and cached trees", async (t) => {
  const now = new Date("2026-03-10T12:00:00Z");
  t.mock.timers.enable({ apis: ["Date"], now });
  const e = await fixture(t);
  seed(e, 4, 160);
  e.updateDeck("D4", { config: { mode: "watch" } });
  e.db.run("UPDATE cards SET stability=1+(id%5), suspended=id%7=0, buried_until=CASE WHEN id%9=0 THEN '2099' END");
  const cards = e.db.all<CardRow & { deck: string }>(
    `SELECT c.*, d.name AS deck FROM cards c JOIN items i ON i.id=c.item_id JOIN decks d ON d.id=i.deck_id
     WHERE c.suspended=0 AND c.buried_until IS NULL AND d.name!='D4' ORDER BY c.id`,
  );
  const expected = new Map<string, number>();
  const ranked = cards.map((c) => ({ c, r: retrievability(c, now, e.cardConfig(c.deck, "basic"))! }));
  for (const { c } of ranked.sort((a, b) => b.r - a.r || a.c.due.localeCompare(b.c.due)).slice(0, 15)) {
    expected.set(c.deck, (expected.get(c.deck) ?? 0) + 1);
  }
  const live = buildHomeSummary(e);
  e.updateDeck("D1", { description: "Rebuild" });
  e.deckTree();
  for (const summary of [live, buildHomeSummary(e), buildHomeSummary(e, { now })]) {
    assert.deepEqual(new Map(summary.today.warmupDecks.map((d) => [d.name, d.due])), expected);
  }
});

test("bounded streak extension skips a distant 200k reviews after a gap", async (t) => {
  const e = await fixture(t);
  seed(e, 1, 1);
  history(e);
  for (let i = 0; i < 14; i++) {
    const at = e.dayStart();
    at.setDate(at.getDate() - i);
    e.db.run("INSERT INTO reviews(card_id,ts,rating,state,card_before,due_after) VALUES(1,?,3,2,'{}','')", at.toISOString());
  }
  const measure = trace(t, e);
  const { value, reads } = await measure("Streak", () => e.libraryStats());
  assert.equal(value.streak, 14);
  const probes = reads.filter((r) => r.sql.includes("r.ts < ?"));
  assert.equal(probes.length, 1);
  assert.match(probes[0].sql, /r.ts >= \?/);
  assert.equal(probes[0].rows, 0);
  const plan = e.db.all<{ detail: string }>("EXPLAIN QUERY PLAN " + probes[0].sql, "2025", "2026");
  assert.ok(plan.some(({ detail }) => /SEARCH r .*reviews_practice_ts.*ts>.*ts</.test(detail)));
});

test("active days track corrected history, practice, rollback, import, restore, external writes, zones and undo", async (t) => {
  const zone = process.env.TZ;
  t.after(() => {
    if (zone === undefined) delete process.env.TZ;
    else process.env.TZ = zone;
  });
  process.env.TZ = "UTC";
  const e = await fixture(t, true);
  const id = e.createItem({ id: "sample", type: "basic", deck: "Set", fields: { front: "Q", back: "A" } }).cardIds[0];
  const active = () => buildHomeSummary(e).progress.activeDays;
  const check = () => {
    const rows = e.db.all<{ ts: string }>("SELECT ts FROM reviews WHERE practice=0");
    assert.equal(active(), new Set(rows.map((r) => e.studyDay(new Date(r.ts)))).size);
  };
  const insert = (engine: Etude, ts: string) => engine.db.run(
    "INSERT INTO reviews(card_id,ts,rating,state,card_before,due_after) VALUES(?,?,3,2,'{}',?)", id, ts, ts,
  );
  for (const day of ["01", "02", "04"]) insert(e, `2023-03-${day}T04:01:00.000Z`);
  assert.equal(active(), 3);
  const measure = trace(t, e);
  e.updateDeck("Set", { description: "Changed" });
  const metadata = await measure("deck metadata", active);
  assert.equal(metadata.value, 3);
  assert.ok(!metadata.reads.some(({ sql }) => /DISTINCT substr\(ts/.test(sql)));
  e.db.run("UPDATE reviews SET ts='2023-03-02T03:59:00.000Z' WHERE id=2");
  assert.equal(active(), 2);
  process.env.TZ = "Asia/Kathmandu";
  assert.equal(active(), 3);
  e.updateSettings({ dayStartHour: 10 });
  check();
  e.db.run("UPDATE reviews SET practice=1 WHERE id=3");
  check();
  assert.throws(() => e.db.tx(() => {
    e.db.run("DELETE FROM reviews");
    assert.equal(active(), 0);
    throw new Error("rollback");
  }), /rollback/);
  check();
  const file = createSnapshot(e.db.sql, join(e.home, "snapshots"), "test");
  assert.equal(e.importAnki(join(import.meta.dirname, "fixtures", "anki", "sample.apkg")).reviews, 16);
  check();
  restoreSnapshot(e.db, file, () => e.invalidateCaches());
  check();
  const other = await Etude.open(join(e.home, "test.db"), { home: e.home });
  try { insert(other, "2023-03-14T01:00:00.000Z"); } finally { other.close(); }
  check();
  e.rate(id, 3);
  check();
  e.undo();
  check();
});

test("global and scoped picks preserve inherited Watch overrides, gating, adaptive and timed schedulers", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 2, 12, 12) });
  const e = await fixture(t);
  const add = (deck: string, id: string, tags: string[] = []) =>
    e.createItem({ deck, id, tags, type: "basic", fields: { front: id, back: "A" } }).cardIds[0];
  const tour = add("Tour::Leaf", "tour");
  const base = add("Tour::Study", "base", ["concept::base"]);
  add("Tour::Study", "later", ["needs::base"]);
  e.savePreset({ id: "tour", name: "Tour", config: { mode: "watch" } });
  e.updateDeck("Tour", { presetId: "tour" });
  e.updateDeck("Tour::Study", { config: { mode: "study", prerequisites: true } });
  const timed = add("Timed", "timed");
  e.updateDeck("Timed", { config: { scheduler: "drill" } });
  const due = new Date(Date.now() + 3600000).toISOString();
  e.db.run("UPDATE cards SET state=2, due=? WHERE id=?", due, timed);
  const q = e.queue({});
  assert.deepEqual(q.news.map((c) => c.id), [base]);
  assert.equal(q.locked, 1);
  assert.equal(q.nextLater, due);
  assert.equal(e.next({}).card?.cardId, base);
  assert.equal(e.next({ ahead: true }).card?.cardId, timed);
  assert.equal(e.next({ allowedCardIds: [tour] }).card, null);
  assert.equal(e.next({ query: "deck:Timed" }).card, null);
  const adaptive = add("Adaptive", "start");
  e.updateDeck("Adaptive", { config: { adaptivePace: true } });
  assert.equal(e.next({ deck: "Adaptive" }).card?.cardId, adaptive);
  for (const scope of [{}, { ahead: true }, { deck: "Adaptive" }, { deck: "Adaptive", placement: true }, { warmup: true }, { query: "deck:Tour" }]) {
    assert.deepEqual(e.next(scope).counts, e.counts(scope));
  }
  const measure = trace(t, e);
  const narrow = await measure("single deck", () => e.next({ deck: "Timed" }));
  assert.ok(!narrow.reads.some(({ sql }) => /SELECT \* FROM decks/.test(sql)));
  const mixed = await measure("mixed subtree", () => e.queue({ deck: "tour" }));
  assert.deepEqual(mixed.value.news.map((c) => c.id), [base]);
  assert.equal(mixed.reads.find(({ sql }) => sql.includes("i.ord, i.type"))?.rows, 2);
});

test("Archive on desktop and phone fetches only the root count until expanded", async (t) => {
  const e = await fixture(t);
  e.ensureDeck("Past::Unit");
  e.setDeckArchived("Past", true, { subdecks: true });
  const app = createApp(e);
  const { window } = new JSDOM("<main></main>", { url: "https://example.org/", pretendToBeVisual: true });
  const { document } = window;
  const summary = t.mock.method(e, "archiveSummary");
  const globals = {
    window, document, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true,
    HTMLElement: window.HTMLElement, Node: window.Node, Element: window.Element,
    getComputedStyle: window.getComputedStyle, CustomEvent: window.CustomEvent, MutationObserver: window.MutationObserver,
    __etudeTransport: (path: string) => app.request(path),
  };
  for (const [key, value] of Object.entries(globals)) {
    const before = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { configurable: true, value });
    t.after(() => {
      if (before) Object.defineProperty(globalThis, key, before);
      else Reflect.deleteProperty(globalThis, key);
    });
  }
  const stubs: Record<string, string> = {
    "@/lib/api": "export const api = {archive: async () => (await globalThis.__etudeTransport('/api/decks/archive')).json()}",
    "@/lib/i18n": "export const t = (k,p) => p?.n ?? k, fmtNumber = String, fmtDate = String, fmtPercent = String, useI18n = () => ({t})",
    "@/lib/router": "export const navigate = () => {}",
    "@/lib/phone": "export const usePhone = () => window.innerWidth < 600",
    "@/lib/device": "export const dialogClasses = () => '', isPhone = () => false",
    "@/lib/deck-icons": "export const hasPicture = () => false",
    "@/components/deck-icon": "export const DeckIcon = () => null",
    "@/components/move-deck": "export const leafOf = String, parentOf = () => ''",
  };
  const hooks = registerHooks({
    resolve(id, context, next) {
      if (stubs[id]) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[id])}` };
      if (id.startsWith("@/")) return { shortCircuit: true, url: new URL(`../web/src/${id.slice(2)}.${id.startsWith("@/lib/") ? "ts" : "tsx"}`, import.meta.url).href };
      return next(id, context);
    },
    load(url, context, next) {
      if (!url.endsWith(".tsx")) return next(url, context);
      const out = transformSync(url, readFileSync(new URL(url), "utf8"), { lang: "tsx", jsx: { runtime: "automatic" } });
      return { shortCircuit: true, format: "module", source: out.code };
    },
  });
  const source = "../web/src/pages/archive.tsx";
  const { ArchivePage } = await import(source).finally(() => hooks.deregister());
  const { act, createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");
  for (const width of [1440, 390]) {
    Object.defineProperty(window, "innerWidth", { configurable: true, value: width });
    const root = createRoot(document.querySelector("main")!);
    const focus = () => act(async () => { window.dispatchEvent(new window.Event("focus")); });
    const render = () => act(async () => root.render(createElement(ArchivePage, { decks: [], hideIfEmpty: true })));
    summary.mock.resetCalls();
    try {
      await render();
      await render();
      await focus();
      const button = document.querySelector<HTMLButtonElement>("[data-archive-link]")!;
      assert.match(button.textContent!, /1/);
      assert.equal(summary.mock.callCount(), 0);
      await act(async () => button.click());
      assert.ok(document.querySelector('[data-archived="Past"]'));
      assert.equal(summary.mock.callCount(), 1);
      await focus();
      assert.equal(summary.mock.callCount(), 2);
      await act(async () => button.click());
      await focus();
      assert.equal(summary.mock.callCount(), 2);
      await act(async () => root.render(createElement(ArchivePage, { initiallyOpen: true, decks: [] })));
      assert.equal(summary.mock.callCount(), 3);
      assert.ok(document.querySelector('[data-archived="Past"]'));
    } finally {
      await act(() => root.unmount());
    }
  }
  window.close();
});
