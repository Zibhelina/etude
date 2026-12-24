import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";
import { Etude } from "../src/core/engine.ts";
import { accountFor, forgetAccountFile } from "../src/core/account.ts";
import { agentFor } from "../src/core/agent.ts";
import { ensureAgentSchema } from "../src/core/agent-schema.ts";
import { addRow, emptyDatabase } from "../src/core/database.ts";
import { fsId, nativeToText } from "../src/core/folders.ts";
import { hermesBackgroundSessions } from "../src/core/hermes-tasks.ts";
import { buildHomeSummary, recordHomeVisit } from "../src/core/home.ts";
import { syncFor } from "../src/core/sync/client.ts";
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

  // 5. Query-versioned immutable card frames (/frame/:type?v=...) must not collide across versions in gzipCache.
  const pad = "x".repeat(5000);
  e.saveType({
    id: "gzip-versioned-frame",
    name: "Gzip Versioned Frame",
    fields: [{ name: "q", kind: "text" }],
    template: { html: `<div>FRAME_V1 ${pad}</div>` },
    grader: { kind: "self" },
  });
  const v1 = e.type("gzip-versioned-frame");
  assert.ok(v1.updated);
  const frameV1 = await app.request(`/frame/gzip-versioned-frame?v=${encodeURIComponent(v1.updated)}`, {
    headers: { "accept-encoding": "gzip" },
  });
  assert.equal(frameV1.status, 200);
  assert.equal(frameV1.headers.get("content-encoding"), "gzip");
  assert.match(frameV1.headers.get("cache-control") ?? "", /immutable/);
  assert.match(gunzipSync(Buffer.from(await frameV1.arrayBuffer())).toString("utf8"), /FRAME_V1/);

  // Wait 2ms so def.updated advances cleanly, then update the type and request the new ?v= URL.
  await new Promise((r) => setTimeout(r, 2));
  e.saveType({
    id: "gzip-versioned-frame",
    name: "Gzip Versioned Frame",
    fields: [{ name: "q", kind: "text" }],
    template: { html: `<div>FRAME_V2 ${pad}</div>` },
    grader: { kind: "self" },
  });
  const v2 = e.type("gzip-versioned-frame");
  assert.ok(v2.updated && v2.updated !== v1.updated);
  const frameV2 = await app.request(`/frame/gzip-versioned-frame?v=${encodeURIComponent(v2.updated)}`, {
    headers: { "accept-encoding": "gzip" },
  });
  assert.equal(frameV2.status, 200);
  assert.equal(frameV2.headers.get("content-encoding"), "gzip");
  const v2Html = gunzipSync(Buffer.from(await frameV2.arrayBuffer())).toString("utf8");
  assert.match(v2Html, /FRAME_V2/);
  assert.doesNotMatch(v2Html, /FRAME_V1/);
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

test("perf: Notes.treeStamp projects only tree columns and stays exact across edits", async (t) => {
  const notesSrc = readFileSync(resolve(import.meta.dirname, "../src/core/notes.ts"), "utf8");
  assert.equal(notesSrc.includes("FROM (SELECT * FROM notes ORDER BY id)"), false, "treeStamp must not sort full note blobs");
  assert.match(notesSrc, /FROM \(SELECT id, parent_id, title, icon, kind, position, archived, pinned, look FROM notes ORDER BY id\)/);

  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const a = e.notes.create({
    title: "Alpha",
    doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "x".repeat(4096) }] }] },
  });
  const b = e.notes.create({ title: "Beta", parentId: a.id });
  const stamp0 = e.notes.treeStamp();
  assert.equal(e.notes.treeStamp(), stamp0);

  // Body-only edit leaves treeStamp unchanged.
  e.notes.update(a.id, {
    doc: { type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "y".repeat(8192) }] }] },
  });
  assert.equal(e.notes.treeStamp(), stamp0);

  // Tree metadata edits (icon, pin, archive) invalidate immediately.
  e.notes.update(b.id, { icon: "emoji:📘" });
  const stamp1 = e.notes.treeStamp();
  assert.notEqual(stamp1, stamp0);
  e.notes.pin(b.id);
  const stamp2 = e.notes.treeStamp();
  assert.notEqual(stamp2, stamp1);
  e.notes.setArchived(b.id, true);
  assert.notEqual(e.notes.treeStamp(), stamp2);
});

test("perf: AccountClient and SyncClient file caches invalidate immediately on write, external change, and removal", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "etude-perf-acct-sync-"));
  const dbPath = join(home, "etude.db");
  const e = await Etude.open(dbPath, { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });

  // 1. AccountClient cache invalidation
  const acct = accountFor(e);
  assert.equal(acct.token(), undefined);
  acct.setServer("https://sync.example.test");
  assert.equal(acct.server(), "https://sync.example.test");
  acct.adopt("https://sync.example.test", "tok-1", { id: "acc-1", email: "user1@example.test", device: { id: "dev-1" } });
  assert.equal(acct.token(), "tok-1");
  assert.equal(acct.email(), "user1@example.test");
  assert.equal(acct.tokenFor("https://sync.example.test"), "tok-1");

  // External file overwrite (with different length) invalidates cache immediately.
  const acctFile = join(home, "account.json");
  writeFileSync(acctFile, JSON.stringify({ server: "https://sync.example.test", token: "tok-external-2", email: "user2@example.test" }));
  assert.equal(acct.token(), "tok-external-2");
  assert.equal(acct.email(), "user2@example.test");

  // Removal invalidates cache immediately.
  forgetAccountFile(e);
  assert.equal(acct.token(), undefined);
  assert.equal(acct.email(), undefined);

  // 2. SyncClient secrets cache & status() reuse
  const sync = syncFor(e);
  sync.setup({ server: "https://sync.example.test" });
  const dev = (e.db.get("SELECT device FROM sync_control WHERE id = 1") as { device: string }).device;
  const secDir = join(home, "sync");
  const secFile = join(secDir, `${dev}.json`);
  mkdirSync(secDir, { recursive: true });
  assert.equal(sync.status().signedIn, false);
  assert.equal(sync.status().unlocked, false);

  writeFileSync(secFile, JSON.stringify({ token: "sync-tok-1", vk: "dmF1bHQta2V5" }));
  const st1 = sync.status();
  assert.equal(st1.signedIn, true);
  assert.equal(st1.unlocked, true);
  assert.equal(st1.account, false);

  // External update removing vk is reflected immediately.
  writeFileSync(secFile, JSON.stringify({ token: "sync-tok-2-longer" }));
  const st2 = sync.status();
  assert.equal(st2.signedIn, true);
  assert.equal(st2.unlocked, false);

  // Removing secrets file directly invalidates immediately.
  rmSync(secFile, { force: true });
  const st3 = sync.status();
  assert.equal(st3.signedIn, false);
  assert.equal(st3.unlocked, false);

  // off() removes secrets and clears cache cleanly.
  writeFileSync(secFile, JSON.stringify({ vk: "dmF1bHQta2V5" }));
  assert.equal(sync.status().unlocked, true);
  await sync.off();
  const st4 = sync.status();
  assert.equal(st4.configured, false);
  assert.equal(st4.unlocked, false);
});

test("perf: Folders.databaseTasks stale-while-revalidate and peekHead cache invalidation", async (t) => {
  const baseNow = Date.now();
  t.mock.timers.enable({ apis: ["Date"], now: baseNow });
  const dir = realpathSync(mkdtempSync(join(tmpdir(), "etude-perf-dbtasks-")));
  const e = await Etude.open(":memory:");
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const makeDbText = (title: string, rowId: string, rowTitle: string, date: string) => {
    const db = addRow(emptyDatabase(), { id: rowId, props: { title: rowTitle, date: { start: date } } });
    return nativeToText({ kind: "database", title, icon: null, look: {}, database: db });
  };

  writeFileSync(join(dir, "First.etude"), makeDbText("First Board", "r1", "Task One", "2030-05-01"));
  writeFileSync(join(dir, "Head.etude"), nativeToText({ kind: "page", title: "Original Title", icon: null, look: {}, doc: { type: "doc", content: [] } }));

  const folder = e.folders.open(dir, { name: "TasksVault" });
  const rootId = fsId(folder.id);

  // peekHead caches kind + pageTitle and invalidates when file changes (both via writePage and direct disk write).
  const headId = fsId(folder.id, "Head.etude");
  const initialRow = e.folders.children(rootId).find((r) => r.id === headId)!;
  assert.equal(initialRow.kind, "page");
  assert.equal(initialRow.local.pageTitle, "Original Title");
  // Repeat read hits peekHeadCache and returns identical metadata.
  const cachedRow = e.folders.children(rootId).find((r) => r.id === headId)!;
  assert.equal(cachedRow.kind, "page");
  assert.equal(cachedRow.local.pageTitle, "Original Title");

  // In-app update invalidates peekHeadCache immediately.
  e.folders.writePage(headId, { title: "Updated Title" });
  assert.equal(e.folders.summary(headId).local.pageTitle, "Updated Title");

  // External rewrite changing kind & title invalidates peekHeadCache via stat tuple.
  writeFileSync(join(dir, "Head.etude"), nativeToText({ kind: "kanban", title: "External Kanban Board Title", icon: null, look: {} }));
  const changedRow = e.folders.summary(headId);
  assert.equal(changedRow.kind, "kanban");
  assert.equal(changedRow.local.pageTitle, "External Kanban Board Title");

  // Cold cache scan for databaseTasks returns Task One synchronously.
  const cold = e.folders.databaseTasks();
  assert.deepEqual(cold.map((x) => x.title), ["Task One"]);

  // Write a second database directly to disk (external change, no dropNames).
  writeFileSync(join(dir, "Second.etude"), makeDbText("Second Board", "r2", "Task Two", "2030-05-02"));

  // Within 30 s, warm cache serves Task One without rescanning.
  assert.deepEqual(e.folders.databaseTasks().map((x) => x.title), ["Task One"]);

  // Advance past 30 s TTL: returns stale cache immediately (SWR) and triggers async background refresh.
  t.mock.timers.setTime(baseNow + 31_000);
  const swr = e.folders.databaseTasks();
  assert.deepEqual(swr.map((x) => x.title), ["Task One"]);

  // Wait for the background refresh to populate the cache, then verify both tasks appear.
  const deadline = performance.now() + 3000;
  let titles: string[] = [];
  while (performance.now() < deadline) {
    titles = e.folders.databaseTasks().map((x) => x.title).sort();
    if (titles.length === 2) break;
    await new Promise((r) => setTimeout(r, 20));
  }
  assert.deepEqual(titles, ["Task One", "Task Two"]);
});

test("perf: SQLite indexes and PRAGMAs exist on fresh and reopened DBs, and hermesBackgroundSessions memoizes safely", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-perf-sql-"));
  const dbPath = join(dir, "etude.db");
  let e: Etude | null = null;
  t.after(() => {
    e?.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const requiredIndexes = [
    "attempts_card_ts",
    "attempts_review",
    "reviews_practice_ts",
    "items_type",
    "agent_messages_undone_conv",
  ];
  const indexNames = (db: Etude["db"]) =>
    new Set(db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'index'").map((r) => r.name));

  e = await Etude.open(dbPath, { home: dir });
  ensureAgentSchema(e.db);

  const freshIdx = indexNames(e.db);
  for (const name of requiredIndexes) assert.equal(freshIdx.has(name), true, `fresh DB should have index ${name}`);

  if (process.env.ETUDE_SQL !== "wasm") {
    const cacheSize = e.db.get<{ cache_size: number }>("PRAGMA cache_size;")?.cache_size;
    const tempStore = e.db.get<{ temp_store: number }>("PRAGMA temp_store;")?.temp_store;
    assert.equal(cacheSize, -16000);
    assert.equal(tempStore, 2);
  }

  // Drop indexes to simulate an older DB, close, reopen, and verify migration recreates all of them.
  for (const name of requiredIndexes) e.db.sql.exec(`DROP INDEX IF EXISTS ${name}`);
  const afterDrop = indexNames(e.db);
  for (const name of requiredIndexes) assert.equal(afterDrop.has(name), false);
  e.close();
  e = null;

  e = await Etude.open(dbPath, { home: dir });
  ensureAgentSchema(e.db);
  const reopenedIdx = indexNames(e.db);
  for (const name of requiredIndexes) assert.equal(reopenedIdx.has(name), true, `reopened DB should recreate index ${name}`);

  // hermesBackgroundSessions memoizes identical files and refreshes when processes.json changes.
  const prof = join(dir, "hermes", "profiles", "memo");
  mkdirSync(prof, { recursive: true });
  const def = { id: "memo", name: "Memo", command: "hermes", args: ["-p", "memo", "acp"], preset: "hermes" as const, env: { HERMES_HOME: join(dir, "hermes") } };
  const s0 = hermesBackgroundSessions(def);
  assert.equal(s0.hasAny, false);
  assert.equal(hermesBackgroundSessions(def), s0, "unchanged profile dir reuses memoized snapshot");

  writeFileSync(join(prof, "processes.json"), JSON.stringify([{ task_id: "t1", pid: process.pid, parent_session_id: "sid-live" }]));
  const s1 = hermesBackgroundSessions(def);
  assert.equal(s1.hasAny, true);
  assert.equal(s1.exact.has("sid-live"), true);
});
