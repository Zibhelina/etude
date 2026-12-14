import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gunzipSync } from "node:zlib";
import { Etude } from "../src/core/engine.ts";
import { agentFor } from "../src/core/agent.ts";
import { fsId } from "../src/core/folders.ts";
import { buildHomeSummary, recordHomeVisit } from "../src/core/home.ts";
import { createApp } from "../src/server/app.ts";
import { isImmutableAssetRel } from "../src/server/routes-frames.ts";

test("perf: Notes.stamp, treeStamp cache invalidation, and update link extraction", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const app = createApp(e);

  const target = e.notes.create({ title: "Target Page" });
  const a = e.notes.create({
    title: "Canvas Doc",
    kind: "canvas",
    scene: { elements: [{ id: "e1", type: "text", text: "big scene" }], appState: {} },
  });
  const s1 = e.notes.stamp(a.id);
  assert.deepEqual(s1, { updated: a.updated });
  assert.throws(() => e.notes.stamp("missing-id"), (err: any) => err.status === 404);

  const httpStamp = await app.request(`/api/notes/${a.id}/stamp`);
  assert.equal(httpStamp.status, 200);
  assert.deepEqual(await httpStamp.json(), { updated: a.updated });
  assert.equal((await app.request("/api/notes/missing-id/stamp")).status, 404);

  // treeStamp stays identical on repeated reads and body-only edits, and invalidates immediately on tree changes.
  const t0 = e.notes.treeStamp();
  assert.equal(e.notes.treeStamp(), t0);
  const page = e.notes.create({ title: "Note A" });
  const t1 = e.notes.treeStamp();
  assert.notEqual(t1, t0);

  // Updating doc extracts links from the validated doc without re-reading JSON, and does not alter treeStamp.
  e.notes.update(page.id, {
    doc: {
      type: "doc",
      content: [
        {
          type: "paragraph",
          content: [{ type: "noteLink", attrs: { id: target.id, title: target.title } }],
        },
      ],
    },
  });
  assert.equal(e.notes.treeStamp(), t1);
  assert.deepEqual(e.notes.backlinks(target.id).map((b) => b.id), [page.id]);

  // Renaming invalidates treeStamp immediately.
  e.notes.update(page.id, { title: "Note A Renamed" });
  const t2 = e.notes.treeStamp();
  assert.notEqual(t2, t1);
  assert.equal(e.notes.treeStamp(), t2);
});

test("perf: Folders batch entries/stamps parity, orderStamp cache, and async file streaming", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "etude-perf-folder-")));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  mkdirSync(join(dir, "Alpha"));
  mkdirSync(join(dir, "Beta"));
  writeFileSync(join(dir, "Alpha", "a.md"), "alpha note\n");
  writeFileSync(join(dir, "Alpha", "b.md"), "beta note\n");
  writeFileSync(join(dir, "Beta", "x.md"), "x\n");
  writeFileSync(join(dir, "empty.txt"), "");
  const payload = Buffer.alloc(128 * 1024, 0x41);
  payload.set(Buffer.from("HELLO-START"), 0);
  payload.set(Buffer.from("WORLD-END"), payload.length - 9);
  writeFileSync(join(dir, "large.bin"), payload);

  const f = e.folders.open(dir, { name: "PerfVault" });
  const rootId = fsId(f.id);
  const alphaId = fsId(f.id, "Alpha");
  const betaId = fsId(f.id, "Beta");
  const app = createApp(e);

  const post = async (path: string, body: unknown) => {
    const r = await app.request(path, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });
    return { status: r.status, body: (await r.json()) as any };
  };

  // Batch entries: expanded child dir gets exact count; unexpanded child dir gets -1 (skips eager readdir).
  const ent = await post("/api/folders/entries", { dirs: [rootId, alphaId, fsId(f.id, "Nope")] });
  assert.equal(ent.status, 200);
  assert.equal(ent.body.dirs[rootId].find((r: any) => r.id === alphaId).children, 2);
  assert.equal(ent.body.dirs[rootId].find((r: any) => r.id === betaId).children, -1);
  assert.equal(ent.body.dirs[fsId(f.id, "Nope")], null);

  // Critical invariant: /api/folders/entries stamps and /api/folders/stamps must be byte-identical.
  const st = await post("/api/folders/stamps", { dirs: [rootId, alphaId, fsId(f.id, "Nope")] });
  assert.deepEqual(ent.body.stamps, st.body);

  // orderStamp cache invalidates immediately on arrange and sortByName.
  const ord0 = e.folders.orderStamp();
  assert.equal(e.folders.orderStamp(), ord0);
  e.folders.arrange(rootId, ["Beta", "Alpha"], 0);
  const ord1 = e.folders.orderStamp();
  assert.notEqual(ord1, ord0);
  e.folders.sortByName(rootId);
  assert.notEqual(e.folders.orderStamp(), ord1);

  // Async file streaming: whole file, 206 range, suffix range, 416, 0-byte, and ETag 304.
  const binId = fsId(f.id, "large.bin");
  const whole = await app.request(`/api/folders/raw?id=${encodeURIComponent(binId)}`);
  assert.equal(whole.status, 200);
  assert.equal(whole.headers.get("content-length"), String(payload.length));
  assert.match(whole.headers.get("content-security-policy") ?? "", /sandbox/);
  const wholeBuf = Buffer.from(await whole.arrayBuffer());
  assert.equal(wholeBuf.compare(payload), 0);

  const etag = whole.headers.get("etag")!;
  const notMod = await app.request(`/api/folders/raw?id=${encodeURIComponent(binId)}`, {
    headers: { "if-none-match": etag },
  });
  assert.equal(notMod.status, 304);

  const rangeRes = await app.request(`/api/folders/raw?id=${encodeURIComponent(binId)}`, {
    headers: { range: "bytes=0-10" },
  });
  assert.equal(rangeRes.status, 206);
  assert.equal(rangeRes.headers.get("content-range"), `bytes 0-10/${payload.length}`);
  assert.equal(rangeRes.headers.get("content-length"), "11");
  assert.equal(await rangeRes.text(), "HELLO-START");

  const suffixRes = await app.request(`/api/folders/raw?id=${encodeURIComponent(binId)}`, {
    headers: { range: "bytes=-9" },
  });
  assert.equal(suffixRes.status, 206);
  assert.equal(await suffixRes.text(), "WORLD-END");

  const badRange = await app.request(`/api/folders/raw?id=${encodeURIComponent(binId)}`, {
    headers: { range: `bytes=${payload.length + 10}-` },
  });
  assert.equal(badRange.status, 416);

  const emptyRes = await app.request(`/api/folders/raw?id=${encodeURIComponent(fsId(f.id, "empty.txt"))}`);
  assert.equal(emptyRes.status, 200);
  assert.equal(emptyRes.headers.get("content-length"), "0");
  assert.equal((await emptyRes.arrayBuffer()).byteLength, 0);
});

test("perf: libraryStats matches full stats and invalidates on DB changes and study day rollover", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-06-10T15:00:00.000Z") });
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const app = createApp(e);

  e.ensureDeck("Bio");
  for (let i = 0; i < 6; i++) {
    e.upsertItem({ id: `bio-${i}`, type: "basic", deck: "Bio", fields: { front: `Q${i}`, back: `A${i}` } });
  }
  const q1 = e.next({ deck: "Bio" }).card!;
  e.rate(q1.cardId, 3, { durationMs: 2500 });

  // Advance to next study day and do another review to build a 2-day streak.
  t.mock.timers.setTime(new Date("2026-06-11T15:00:00.000Z").getTime());
  const q2 = e.next({ deck: "Bio" }).card!;
  e.rate(q2.cardId, 1, { durationMs: 1800 });

  // Set one card explicitly due tomorrow and one overdue.
  const cIds = e.db.all<{ id: number }>("SELECT id FROM cards ORDER BY id").map((r) => r.id);
  e.db.run("UPDATE cards SET state = 2, due = ?, stability = 5, difficulty = 5, last_review = ? WHERE id = ?", "2026-06-09T12:00:00.000Z", "2026-06-05T12:00:00.000Z", cIds[2]);
  e.db.run("UPDATE cards SET state = 2, due = ?, stability = 5, difficulty = 5, last_review = ? WHERE id = ?", "2026-06-12T15:00:00.000Z", "2026-06-10T12:00:00.000Z", cIds[3]);

  const full = e.stats({}, 14);
  const lib = e.libraryStats({}, 14);

  assert.deepEqual(lib.today, full.today);
  assert.deepEqual(lib.days, full.days);
  assert.equal(lib.streak, full.streak);
  assert.equal(lib.streak, 2);
  assert.deepEqual(lib.forecast, full.forecast.slice(0, 2));

  // Cached return is identical object reference when unchanged.
  assert.equal(e.libraryStats({}, 14), lib);

  // HTTP endpoint returns the exact same shape.
  const res = await app.request("/api/stats/library?days=14");
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), lib);

  // Mutating DB invalidates cache immediately.
  const q3 = e.next({ deck: "Bio" }).card!;
  e.rate(q3.cardId, 3, { durationMs: 1200 });
  const libAfter = e.libraryStats({}, 14);
  assert.notEqual(libAfter, lib);
  assert.equal(libAfter.today.reviews, lib.today.reviews + 1);

  // Rolling over to the next study day invalidates cache even without a DB write.
  t.mock.timers.setTime(new Date("2026-06-12T15:00:00.000Z").getTime());
  const libNextDay = e.libraryStats({}, 14);
  assert.equal(libNextDay.today.reviews, 0);
  assert.notEqual(libNextDay.today.day, libAfter.today.day);
});

test("perf: Calendar SQL date-window filtering uses partial indexes and preserves all edge cases", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());

  const cal = e.calendar.listCalendars()[0];

  // Historical non-recurring events outside the query window.
  for (let i = 0; i < 40; i++) {
    const day = String((i % 28) + 1).padStart(2, "0");
    e.calendar.createEvent({
      calendarId: cal.id,
      title: `Old ${i}`,
      startAt: `2025-01-${day}T10:00:00.000Z`,
      endAt: `2025-01-${day}T11:00:00.000Z`,
    });
  }

  // Edge cases around [2026-08-10T00:00:00.000Z, 2026-08-15T00:00:00.000Z):
  // 1. Zero-duration event at exact window start (included)
  e.calendar.createEvent({
    calendarId: cal.id,
    title: "Zero at start",
    startAt: "2026-08-10T00:00:00.000Z",
    endAt: "2026-08-10T00:00:00.000Z",
  });
  // 2. Zero-duration event at exact window end (excluded)
  e.calendar.createEvent({
    calendarId: cal.id,
    title: "Zero at end",
    startAt: "2026-08-15T00:00:00.000Z",
    endAt: "2026-08-15T00:00:00.000Z",
  });
  // 3. Positive-duration event ending right at window start (excluded)
  e.calendar.createEvent({
    calendarId: cal.id,
    title: "Touches start",
    startAt: "2026-08-09T23:00:00.000Z",
    endAt: "2026-08-10T00:00:00.000Z",
  });
  // 4. Multi-day all-day event starting before window and overlapping window start (included)
  e.calendar.createEvent({
    calendarId: cal.id,
    title: "All-day overlap",
    allDay: true,
    startAt: "2026-08-08",
    endAt: "2026-08-11",
  });
  // 5. Cancelled plain event (excluded unless includeCancelled)
  e.calendar.createEvent({
    calendarId: cal.id,
    title: "Cancelled plain",
    startAt: "2026-08-12T10:00:00.000Z",
    endAt: "2026-08-12T11:00:00.000Z",
    status: "cancelled",
  });
  // 6. Recurring weekly master from 2025 with one occurrence moved OUT of window
  const rec = e.calendar.createEvent({
    calendarId: cal.id,
    title: "Weekly Sync",
    startAt: "2025-01-06T14:00:00.000Z",
    endAt: "2025-01-06T15:00:00.000Z",
    timezone: "UTC",
    rrule: "FREQ=WEEKLY;BYDAY=MO,WE",
  });
  // 2026-08-10 is Monday, 2026-08-12 is Wednesday. Move Monday occurrence OUT to 2026-08-20 (must suppress 2026-08-10).
  e.calendar.updateEvent(
    rec.id,
    {
      startAt: "2026-08-20T14:00:00.000Z",
      endAt: "2026-08-20T15:00:00.000Z",
    },
    "this",
    "2026-08-10T14:00:00.000Z",
  );

  // Verify SQLite uses our partial indexes rather than full table scan.
  const planPlain = e.db
    .all<{ detail: string }>(
      "EXPLAIN QUERY PLAN SELECT * FROM calendar_events WHERE rrule IS NULL AND recurrence_id IS NULL AND all_day = 0 AND end_at >= ? AND start_at < ?",
      "2026-08-10T00:00:00.000Z",
      "2026-08-15T00:00:00.000Z",
    )
    .map((r) => r.detail)
    .join(" ");
  assert.match(planPlain, /calendar_events_plain_range/);

  const planRec = e.db
    .all<{ detail: string }>(
      "EXPLAIN QUERY PLAN SELECT * FROM calendar_events WHERE (rrule IS NOT NULL OR recurrence_id IS NOT NULL)",
    )
    .map((r) => r.detail)
    .join(" ");
  assert.match(planRec, /calendar_events_recurring/);

  const occs = e.calendar.listEvents({
    start: "2026-08-10T00:00:00.000Z",
    end: "2026-08-15T00:00:00.000Z",
  });
  const titles = occs.map((o) => `${o.title}@${o.startAt}`);
  assert.equal(titles.includes("Zero at start@2026-08-10T00:00:00.000Z"), true);
  assert.equal(titles.some((x) => x.startsWith("Zero at end@")), false);
  assert.equal(titles.some((x) => x.startsWith("Touches start@")), false);
  assert.equal(titles.includes("All-day overlap@2026-08-08"), true);
  assert.equal(titles.some((x) => x.startsWith("Cancelled plain@")), false);
  // Monday 2026-08-10 was moved to 2026-08-20 so must be suppressed; Wednesday 2026-08-12 stays!
  assert.equal(titles.includes("Weekly Sync@2026-08-10T14:00:00.000Z"), false);
  assert.equal(titles.includes("Weekly Sync@2026-08-12T14:00:00.000Z"), true);

  const withCancelled = e.calendar.listEvents({
    start: "2026-08-10T00:00:00.000Z",
    end: "2026-08-15T00:00:00.000Z",
    includeCancelled: true,
  });
  assert.equal(withCancelled.some((o) => o.title === "Cancelled plain"), true);

  // reviewForecast SQL bounds: past window returns {}, future window excludes overdue, inclusive window rolls overdue onto today.
  e.ensureDeck("Calc");
  for (let i = 0; i < 4; i++) {
    e.upsertItem({ id: `calc-${i}`, type: "basic", deck: "Calc", fields: { front: `Q${i}`, back: `A${i}` } });
  }
  const cIds = e.db.all<{ id: number }>("SELECT id FROM cards ORDER BY id").map((r) => r.id);
  // Anchor relative days to Etude's study day (shifted by dayStartHour) so the test stays stable between 00:00 and rollover.
  const now = new Date();
  const rollover = Math.max(0, Math.min(23, Math.floor(e.settings().dayStartHour ?? 4)));
  const studyAnchor = new Date(now.getFullYear(), now.getMonth(), now.getDate(), now.getHours() - rollover, now.getMinutes(), now.getSeconds());
  const localDay = (offset: number) => {
    const d = new Date(studyAnchor.getFullYear(), studyAnchor.getMonth(), studyAnchor.getDate() + offset, 12, 0, 0, 0);
    return {
      iso: d.toISOString(),
      key: `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`,
    };
  };
  const past5 = localDay(-5);
  const today = localDay(0);
  const plus3 = localDay(3);
  const plus30 = localDay(30);
  e.db.run("UPDATE cards SET state = 2, due = ? WHERE id = ?", past5.iso, cIds[0]);
  e.db.run("UPDATE cards SET state = 2, due = ? WHERE id = ?", today.iso, cIds[1]);
  e.db.run("UPDATE cards SET state = 2, due = ? WHERE id = ?", plus3.iso, cIds[2]);
  e.db.run("UPDATE cards SET state = 2, due = ? WHERE id = ?", plus30.iso, cIds[3]);

  assert.deepEqual(e.calendar.reviewForecast(localDay(-10).key, localDay(-1).key), {});
  assert.deepEqual(e.calendar.reviewForecast(localDay(1).key, localDay(5).key), { [plus3.key]: 1 });
  assert.deepEqual(e.calendar.reviewForecast(today.key, localDay(5).key), { [today.key]: 2, [plus3.key]: 1 });
});

test("perf: Home summary caches on unchanged DB and invalidates on writes", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());

  for (let i = 0; i < 6; i++) {
    e.notes.create({
      title: `Page ${i}`,
      doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: `Body ${i}` }] }] },
    });
  }
  const canvas = e.notes.create({
    title: "Sketch",
    kind: "canvas",
    scene: { elements: [{ id: "1", type: "rectangle" }, { id: "2", type: "text", text: "hi" }], appState: {} },
  });

  const s1 = buildHomeSummary(e);
  const s2 = buildHomeSummary(e);
  assert.equal(s1, s2, "unchanged DB reuses cached HomeSummary");
  assert.equal(s1.jumpBackIn.some((x) => x.kind === "canvas" && x.id === canvas.id && x.itemCount === 2), true);
  assert.equal(s1.jumpBackIn.some((x) => x.kind === "page"), true);

  // Mutating DB (home visit or new note) invalidates cache immediately.
  recordHomeVisit(e, { kind: "canvas", id: canvas.id, dwellMs: 10_000, mutated: false });
  const s3 = buildHomeSummary(e);
  assert.notEqual(s3, s1);
});

test("perf: agent metadata lookups, deckTags, search pagination >1000, and gzip compression", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const app = createApp(e);
  const agent = agentFor(e);

  // 1. Agent hasConversation & conversationMeta
  const conv = agent.createConversation(null);
  assert.equal(agent.hasConversation(conv.id), true);
  assert.equal(agent.hasConversation("no-such-conv"), false);
  const meta = agent.conversationMeta(conv.id);
  assert.equal(meta.id, conv.id);
  assert.equal("messages" in meta, false);
  assert.throws(() => agent.conversationMeta("no-such-conv"), (err: any) => err.status === 404);

  const tasksRes = await app.request(`/api/agent/tasks?ids=${conv.id},no-such-conv`);
  assert.equal(tasksRes.status, 200);
  const tasksJson = (await tasksRes.json()) as any;
  assert.ok(Array.isArray(tasksJson.tasks[conv.id]));
  assert.equal(tasksJson.tasks["no-such-conv"], undefined);
  assert.equal((await app.request("/api/agent/conversations/no-such-conv/tasks")).status, 404);

  // 2. deckTags & pagination past 1,000 items
  e.ensureDeck("Math");
  e.ensureDeck("Math::Calculus");
  e.ensureDeck("History");
  e.db.tx(() => {
    for (let i = 0; i < 1105; i++) {
      const deck = i % 10 === 0 ? "Math::Calculus" : "Math";
      const tags = i === 1100 ? ["zeta-late"] : i % 10 === 0 ? ["calc", "stem"] : ["algebra"];
      e.upsertItem({ id: `m-${String(i).padStart(4, "0")}`, type: "basic", deck, fields: { front: `Q${i}`, back: `A${i}` }, tags });
    }
    e.upsertItem({ id: "hist-1", type: "basic", deck: "History", fields: { front: "H", back: "1" }, tags: ["history-only"] });
    e.upsertItem({ id: "arch-1", type: "basic", deck: "Math", fields: { front: "A", back: "1" }, tags: ["archived-tag"] });
    e.setArchived(["arch-1"], true);
  });

  // deckTags sees tags across deck + subdecks (even past 1,000 items) and excludes archived / other decks.
  assert.deepEqual(e.deckTags("Math"), ["algebra", "calc", "stem", "zeta-late"]);
  assert.deepEqual(e.deckTags("math::calculus"), ["calc", "stem", "zeta-late"]);
  const tagsRes = await app.request(`/api/decks/${encodeURIComponent("Math::Calculus")}/tags`);
  assert.equal(tagsRes.status, 200);
  assert.deepEqual(await tagsRes.json(), { tags: ["calc", "stem", "zeta-late"] });

  // Pagination past 1,000 items via GET /api/items with offset & deterministic tie-breaking.
  const page1 = (await (await app.request("/api/items?q=deck:Math&limit=600&offset=0&order=updated")).json()) as any;
  const page2 = (await (await app.request("/api/items?q=deck:Math&limit=600&offset=600&order=updated")).json()) as any;
  assert.equal(page1.total, 1105);
  assert.equal(page1.rows.length, 600);
  assert.equal(page2.rows.length, 505);
  const allIds = new Set([...page1.rows.map((r: any) => r.cardId), ...page2.rows.map((r: any) => r.cardId)]);
  assert.equal(allIds.size, 1105, "no duplicate or skipped rows across page boundary past 1,000");

  // 3. Gzip compression: compresses >= 4 KiB JSON, skips tiny JSON and gzip;q=0.
  const bigRes = await app.request("/api/items?q=deck:Math&limit=200&offset=0", {
    headers: { "accept-encoding": "gzip, deflate" },
  });
  assert.equal(bigRes.status, 200);
  assert.equal(bigRes.headers.get("content-encoding"), "gzip");
  assert.match(bigRes.headers.get("vary") ?? "", /accept-encoding/i);
  const bigBytes = Buffer.from(await bigRes.arrayBuffer());
  assert.equal(Number(bigRes.headers.get("content-length")), bigBytes.byteLength);
  const decoded = JSON.parse(gunzipSync(bigBytes).toString("utf8"));
  assert.equal(decoded.rows.length, 200);

  // Static sendFile responses set an uncompressed Content-Length before gzip runs:
  // verify Hono does not overwrite the compressed Content-Length back to the raw size.
  const webDistDir = mkdtempSync(join(tmpdir(), "etude-perf-webdist-"));
  t.after(() => rmSync(webDistDir, { recursive: true, force: true }));
  const sampleHtml = `<!doctype html><html><body>${"hello etude ".repeat(600)}</body></html>`;
  writeFileSync(join(webDistDir, "index.html"), sampleHtml);
  const appWithDist = createApp(e, { webDist: webDistDir });
  const htmlRes = await appWithDist.request("/", { headers: { "accept-encoding": "gzip" } });
  assert.equal(htmlRes.status, 200);
  assert.equal(htmlRes.headers.get("content-encoding"), "gzip");
  const htmlGzipBytes = Buffer.from(await htmlRes.arrayBuffer());
  assert.equal(Number(htmlRes.headers.get("content-length")), htmlGzipBytes.byteLength);
  assert.equal(gunzipSync(htmlGzipBytes).toString("utf8"), sampleHtml);

  const rejectedRes = await app.request("/api/items?q=deck:Math&limit=200&offset=0", {
    headers: { "accept-encoding": "gzip;q=0" },
  });
  assert.equal(rejectedRes.headers.get("content-encoding"), null);

  const tinyRes = await app.request("/api/tags", {
    headers: { "accept-encoding": "gzip" },
  });
  assert.equal(tinyRes.status, 200);
  assert.equal(tinyRes.headers.get("content-encoding"), null);
});

test("perf: static assets handle Windows separators, emit ETag/304, and serve repeat immutable gzip hits", async (t) => {
  assert.equal(isImmutableAssetRel("assets/app-123.js", "/"), true);
  assert.equal(isImmutableAssetRel("assets\\app-123.js", "\\"), true);
  assert.equal(isImmutableAssetRel("index.html", "\\"), false);
  assert.equal(isImmutableAssetRel("assets-extra\\app.js", "\\"), false);

  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const webDistDir = mkdtempSync(join(tmpdir(), "etude-perf-static-"));
  t.after(() => rmSync(webDistDir, { recursive: true, force: true }));
  mkdirSync(join(webDistDir, "assets"), { recursive: true });
  const jsPayload = `export const payload = "${"etude-static-chunk ".repeat(400)}";`;
  writeFileSync(join(webDistDir, "assets", "app-abc12345.js"), jsPayload);
  writeFileSync(join(webDistDir, "index.html"), "<!doctype html><html><body>ok</body></html>");

  const app = createApp(e, { webDist: webDistDir });

  // 1. Immutable Cache-Control, weak ETag, and gzipped response on first request.
  const first = await app.request("/assets/app-abc12345.js", { headers: { "accept-encoding": "gzip" } });
  assert.equal(first.status, 200);
  assert.equal(first.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal(first.headers.get("content-encoding"), "gzip");
  const etag = first.headers.get("etag") ?? "";
  assert.match(etag, /^W\/"\d+-\d+"$/);
  const firstBytes = Buffer.from(await first.arrayBuffer());
  assert.equal(gunzipSync(firstBytes).toString("utf8"), jsPayload);

  // 2. Second gzipped request hits the immutable LRU cache and still decompresses cleanly.
  const second = await app.request("/assets/app-abc12345.js", { headers: { "accept-encoding": "gzip" } });
  assert.equal(second.status, 200);
  assert.equal(second.headers.get("content-encoding"), "gzip");
  assert.equal(gunzipSync(Buffer.from(await second.arrayBuffer())).toString("utf8"), jsPayload);

  // 3. Matching If-None-Match returns 304 Not Modified without a body.
  const notMod = await app.request("/assets/app-abc12345.js", { headers: { "if-none-match": etag } });
  assert.equal(notMod.status, 304);
  assert.equal(notMod.headers.get("etag"), etag);
  assert.equal(notMod.headers.get("cache-control"), "public, max-age=31536000, immutable");
  assert.equal((await notMod.arrayBuffer()).byteLength, 0);

  // 4. Non-asset files keep no-cache and also support ETag/304.
  const idx = await app.request("/");
  assert.equal(idx.status, 200);
  assert.equal(idx.headers.get("cache-control"), "no-cache");
  const idxEtag = idx.headers.get("etag") ?? "";
  assert.match(idxEtag, /^W\/"\d+-\d+"$/);
  assert.equal((await app.request("/", { headers: { "if-none-match": idxEtag } })).status, 304);
});

test("perf: Etude.settings() caches across reads without mutation leakage or rollback poisoning", async (t) => {
  const e = await Etude.open(":memory:");
  t.after(() => e.close());

  const first = e.settings();
  first.newPerDay = 9999;
  first.learningSteps.push("99m");
  first.privacy.usageStats = false;

  // Cached reads must not leak caller mutations.
  const second = e.settings();
  assert.notEqual(second.newPerDay, 9999);
  assert.equal(second.learningSteps.includes("99m"), false);
  assert.equal(second.privacy.usageStats, true);

  // Real writes invalidate immediately.
  e.updateSettings({ newPerDay: 42 });
  assert.equal(e.settings().newPerDay, 42);

  // Rolled-back transactions must never poison the cache.
  assert.throws(() => {
    e.db.tx(() => {
      e.updateSettings({ newPerDay: 77 });
      assert.equal(e.settings().newPerDay, 77);
      throw new Error("rollback");
    });
  }, /rollback/);
  assert.equal(e.settings().newPerDay, 42);
});
