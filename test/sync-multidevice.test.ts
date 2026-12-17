// Multi-device Sync regression suite: 3-device convergence, fresh-device settings protection,
// offline concurrent field edits & conflict resolution, tombstones/archive propagation, and snapshot catch-up.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { Etude } from "../src/core/engine.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { rows, TABLES } from "../src/core/sync/log.ts";
import { DEFAULT_THEME } from "../src/core/themes.ts";

const password = "multi-device-sync-password";
const doc = (text: string) => ({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text }] }] });

/** Minimal local etude-cloud double: auth, vault keys, paged events, blobs, and snapshot pointer. */
function cloud() {
  let keys: unknown = null;
  const events: { seq: number; id: string; ciphertext: string }[] = [];
  const blobs = new Map<string, Buffer>();
  let pointer: { v: 1; id: string; seq: number; parts: string[]; size: number } | null = null;
  let etag = 0;
  const c = {
    log: [] as string[],
    get pointer() { return pointer; },
    blobs,
    events,
  };
  const srv = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const raw = Buffer.concat(chunks);
    const url = new URL(req.url ?? "/", "http://x");
    const p = url.pathname;
    c.log.push(`${req.method} ${p}${url.search}`);
    const send = (status: number, data: unknown, headers: Record<string, string> = {}) => {
      res.writeHead(status, { "content-type": "application/json", ...headers });
      res.end(JSON.stringify(data));
    };
    const err = (status: number, code: string) => send(status, { error: { code, message: code } });
    const body = raw.length && req.headers["content-type"]?.includes("json") ? JSON.parse(raw.toString()) : {};
    if (p === "/v1/server") return send(200, { sync: { withoutPassword: false } });
    if (p === "/v1/auth/email/start") return send(200, { ok: true });
    if (p === "/v1/auth/email/verify") return send(200, { token: "etd_" + randomBytes(8).toString("hex"), account: { id: "acc_1", email: "sync@example.test" } });
    if (p === "/v1/vault") return send(200, { hasKeys: !!keys, mode: keys ? "password" : null, usedBytes: [...blobs.values()].reduce((n, b) => n + b.length, 0) });
    if (p === "/v1/vault/keys") {
      if (req.method === "GET") return keys ? send(200, keys, { etag: '"k"' }) : err(404, "no_keys");
      keys = body;
      return send(201, { ok: true, etag: '"k"' });
    }
    if (p === "/v1/vault/snapshot") {
      const current = () => `"s${etag}"`;
      if (req.method === "GET") return pointer ? send(200, pointer, { etag: current() }) : err(404, "no_snapshot");
      if (pointer && req.headers["if-match"] !== current()) return err(412, "etag_mismatch");
      if (!pointer && req.headers["if-match"]) return err(412, "etag_mismatch");
      if (pointer && body.seq <= pointer.seq) return err(409, "not_newer");
      if (body.parts.some((h: string) => !blobs.has(h))) return err(422, "missing_part");
      const old = pointer?.parts ?? [];
      pointer = { v: 1, id: body.id, seq: body.seq, parts: body.parts, size: body.parts.reduce((n: number, h: string) => n + blobs.get(h)!.length, 0) };
      for (const h of old) if (!body.parts.includes(h)) blobs.delete(h);
      etag++;
      return send(200, { ok: true, etag: current() }, { etag: current() });
    }
    if (p === "/v1/sync/events" && req.method === "POST") {
      let duplicates = 0;
      for (const e of body.events) {
        if (events.some((x) => x.id === e.id)) duplicates++;
        else events.push({ seq: events.length + 1, id: e.id, ciphertext: e.ciphertext });
      }
      return send(200, { accepted: body.events.length - duplicates, duplicates, lastSeq: events.length });
    }
    if (p === "/v1/sync/events") {
      const after = Number(url.searchParams.get("after") ?? 0);
      const limit = Math.min(Number(url.searchParams.get("limit") ?? 200), 50);
      const rest = events.filter((e) => e.seq > after);
      const page = rest.slice(0, limit);
      return send(200, {
        events: page.map((e) => ({ ...e, at: new Date().toISOString() })),
        cursor: page.at(-1)?.seq ?? after,
        more: rest.length > page.length,
      });
    }
    if (p.startsWith("/v1/blobs/")) {
      const name = p.slice("/v1/blobs/".length);
      if (req.method === "PUT") {
        blobs.set(name, raw);
        return send(201, { ok: true, hash: name });
      }
      if (req.method === "DELETE") {
        if (pointer?.parts.includes(name)) return err(409, "in_snapshot");
        return blobs.delete(name) ? send(200, { ok: true }) : err(404, "not_found");
      }
      return blobs.has(name) ? (res.writeHead(200), res.end(blobs.get(name))) : err(404, "not_found");
    }
    return err(404, "not_found");
  });
  return Object.assign(c, {
    async start() {
      await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
      return `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    },
    stop: () => new Promise<void>((r) => srv.close(() => r())),
  });
}

async function withEnv<T>(env: Record<string, string>, fn: () => Promise<T>): Promise<T> {
  const old = Object.fromEntries(Object.keys(env).map((k) => [k, process.env[k]]));
  Object.assign(process.env, env);
  try {
    return await fn();
  } finally {
    for (const [k, v] of Object.entries(old)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

interface DeviceHandle {
  name: string;
  e: Etude;
  s: ReturnType<typeof syncFor>;
  sync: () => Promise<unknown>;
  twice: () => Promise<unknown>;
}

function setup(t: { after(fn: () => Promise<void>): void }) {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-multidevice-"));
  const c = cloud();
  const open: Etude[] = [];
  let url = "";
  t.after(async () => {
    for (const e of open) e.close();
    await c.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  return {
    c,
    dir,
    async openRaw(name: string) {
      const root = join(dir, name);
      mkdirSync(root, { recursive: true });
      const e = await Etude.open(join(root, `${name}.db`), { home: join(root, "home") });
      open.push(e);
      return e;
    },
    async connect(name: string, e: Etude): Promise<DeviceHandle> {
      url ||= await c.start();
      const s = syncFor(e);
      s.setup({ server: url });
      await s.signin("sync@example.test");
      await s.verify("123456");
      await s.unlock({ password });
      const sync = () => s.now({ waitMedia: true });
      return { name, e, s, sync, twice: async () => (await sync(), sync()) };
    },
    async device(name: string): Promise<DeviceHandle> {
      const e = await this.openRaw(name);
      return this.connect(name, e);
    },
  };
}

async function converge(...devices: DeviceHandle[]) {
  for (let round = 0; round < 2; round++) {
    for (const d of devices) await d.sync();
  }
}

function canonical(e: Etude) {
  const out: Record<string, unknown> = {};
  for (const t of TABLES) out[t] = [...rows(e.db, t)].sort(([a], [b]) => a.localeCompare(b));
  out.cardState = e.db.all(
    "SELECT item_id,face,state,due,stability,difficulty,reps,lapses,last_review,sched_state,suspended FROM cards ORDER BY item_id,face",
  );
  out.decksView = e.db.all("SELECT name,archived,description FROM decks ORDER BY name");
  out.itemsView = e.db.all("SELECT id,fields,archived FROM items ORDER BY id");
  out.notesView = e.db.all("SELECT id,parent_id,title,kind,doc,text,position,archived,pinned,look,scene,file FROM notes ORDER BY id");
  return JSON.parse(JSON.stringify(out));
}

const pulls = (log: string[]) =>
  log
    .filter((l) => l.startsWith("GET /v1/sync/events"))
    .map((l) => Number(new URL(l.split(" ")[1], "http://x").searchParams.get("after")));

test("3 devices converge across decks/sub-decks, concurrent FSRS reviews, notes, and media bytes", async (t) => {
  const env = setup(t);
  const desktop = await env.device("desktop");
  const web = await env.device("web");
  const phone = await env.device("phone");

  // Desktop creates nested decks, cards, notes, and binary media.
  desktop.e.ensureDeck("Languages::Japanese::Kanji");
  desktop.e.ensureDeck("Science::Physics");
  desktop.e.upsertItem({
    id: "kanji-water",
    deck: "Languages::Japanese::Kanji",
    type: "basic",
    fields: { front: "水", back: "water (mizu)" },
    tags: ["jlpt-n5"],
  });
  desktop.e.upsertItem({
    id: "physics-force",
    deck: "Science::Physics",
    type: "basic",
    fields: { front: "F = ?", back: "m * a" },
    tags: ["mechanics"],
  });
  const folder = desktop.e.notes.create({ title: "Study Notebook", kind: "folder" });
  const page = desktop.e.notes.create({
    title: "Kanji radicals",
    parentId: folder.id,
    doc: doc("Water radical appears in river and ocean."),
  });
  const codeNote = desktop.e.notes.create({
    title: "formulas.txt",
    parentId: folder.id,
    kind: "file",
    content: "F = m * a\nE = m * c^2\n",
  });
  const pngBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x01, 0x02, 0x03, 0xff, 0xfe]);
  const storedPng = desktop.e.storeMedia("diagram.png", pngBytes);

  // Local calendar event on Desktop stays local without interfering with Sync convergence.
  const cal = desktop.e.calendar.defaultCalendar();
  desktop.e.calendar.createEvent({
    calendarId: cal.id,
    title: "Kanji review block",
    startAt: "2027-03-10T09:00:00.000Z",
    endAt: "2027-03-10T10:00:00.000Z",
  });

  await converge(desktop, web, phone);

  // All 3 devices review the SAME card concurrently while offline at deterministic timestamps.
  const cardId = (e: Etude, itemId: string) => e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id=?", itemId)!.id;
  desktop.e.rate(cardId(desktop.e, "kanji-water"), 3, { at: new Date("2027-03-01T08:00:00.000Z") });
  web.e.rate(cardId(web.e, "kanji-water"), 2, { at: new Date("2027-03-02T09:30:00.000Z") });
  phone.e.rate(cardId(phone.e, "kanji-water"), 4, { at: new Date("2027-03-04T18:15:00.000Z") });

  // Web adds a sub-deck + card; Phone adds a note and a second binary media file.
  web.e.ensureDeck("Languages::Japanese::Grammar");
  web.e.upsertItem({
    id: "grammar-wa",
    deck: "Languages::Japanese::Grammar",
    type: "basic",
    fields: { front: "Topic particle", back: "は (wa)" },
    tags: ["jlpt-n5"],
  });
  const phoneNote = phone.e.notes.create({
    title: "Commute thoughts",
    parentId: folder.id,
    doc: doc("Review particles before verbs."),
  });
  const audioBytes = Buffer.from([0x49, 0x44, 0x33, 0x03, 0x00, 0x11, 0x22, 0x33, 0x44, 0x55]);
  const storedAudio = phone.e.storeMedia("pronunciation.mp3", audioBytes);

  await converge(desktop, web, phone);

  const expected = canonical(desktop.e);
  assert.deepEqual(canonical(web.e), expected);
  assert.deepEqual(canonical(phone.e), expected);

  // Verify FSRS state for the concurrently reviewed card is identical and reflects all 3 reviews.
  const kanjiStates = [desktop, web, phone].map((d) =>
    d.e.db.get<{ state: number; reps: number; stability: number; difficulty: number; due: string; last_review: string }>(
      "SELECT state,reps,stability,difficulty,due,last_review FROM cards WHERE item_id='kanji-water'",
    ),
  );
  assert.equal(kanjiStates[0]!.reps, 3);
  assert.equal(kanjiStates[0]!.last_review, "2027-03-04T18:15:00.000Z");
  assert.deepEqual(kanjiStates[1], kanjiStates[0]);
  assert.deepEqual(kanjiStates[2], kanjiStates[0]);

  // Verify notes converged across all 3 devices.
  for (const d of [desktop, web, phone]) {
    assert.equal(d.e.notes.get(page.id).title, "Kanji radicals");
    assert.equal(d.e.notes.get(codeNote.id).content, "F = m * a\nE = m * c^2\n");
    assert.equal(d.e.notes.get(phoneNote.id).title, "Commute thoughts");
    assert.equal(d.e.db.get<{ n: number }>("SELECT count(*) n FROM sync_outbox")!.n, 0);
  }

  // Verify media bytes are byte-for-byte identical on all 3 devices.
  for (const d of [desktop, web, phone]) {
    assert.deepEqual(readFileSync(join(d.e.mediaDir, storedPng.file)), pngBytes);
    assert.deepEqual(readFileSync(join(d.e.mediaDir, storedAudio.file)), audioBytes);
  }
});

test("fresh device joining an existing vault does not overwrite remote settings with local defaults", async (t) => {
  const env = setup(t);
  const desktop = await env.device("desktop");

  assert.notEqual("paper", DEFAULT_THEME);
  desktop.e.updateSettings({
    theme: "paper",
    vim: true,
    dayStartHour: 6,
    newPerDay: 35,
    desiredRetention: 0.92,
    sounds: false,
  });
  await desktop.twice();

  // Phone opens a fresh DB (defaults: theme=midnight, vim=false, dayStartHour=4),
  // completes local onboarding (which inserts a settings row), then joins the existing vault.
  const phoneEngine = await env.openRaw("phone");
  phoneEngine.updateSettings({ onboarding: { ...phoneEngine.settings().onboarding, done: true } });
  assert.equal(phoneEngine.settings().theme, DEFAULT_THEME);
  assert.equal(phoneEngine.settings().vim, false);
  const phone = await env.connect("phone", phoneEngine);
  await converge(phone, desktop);

  for (const d of [desktop, phone]) {
    const s = d.e.settings();
    assert.equal(s.theme, "paper", `${d.name} kept remote theme`);
    assert.equal(s.vim, true, `${d.name} kept remote vim`);
    assert.equal(s.dayStartHour, 6, `${d.name} kept remote dayStartHour`);
    assert.equal(s.newPerDay, 35, `${d.name} kept remote newPerDay`);
    assert.equal(s.desiredRetention, 0.92, `${d.name} kept remote desiredRetention`);
    assert.equal(s.sounds, false, `${d.name} kept remote sounds`);
  }

  // A 3rd fresh device configures Sync, then makes a live settings toggle before its first sync:
  // untouched local defaults must NOT clobber remote settings, while its explicit toggle propagates.
  const webEngine = await env.openRaw("web");
  const web = await env.connect("web", webEngine);
  webEngine.updateSettings({
    onboarding: { ...webEngine.settings().onboarding, done: true },
    showCardTimer: true,
  });
  await converge(web, desktop, phone);

  for (const d of [desktop, web, phone]) {
    const s = d.e.settings();
    assert.equal(s.theme, "paper", `${d.name} kept remote theme after live toggle on fresh device`);
    assert.equal(s.vim, true, `${d.name} kept remote vim after live toggle on fresh device`);
    assert.equal(s.dayStartHour, 6, `${d.name} kept remote dayStartHour`);
    assert.equal(s.showCardTimer, true, `${d.name} received fresh device's explicit toggle`);
  }
});

test("offline edits on independent fields preserve both; same-field conflicts converge identically", async (t) => {
  const env = setup(t);
  const desktop = await env.device("desktop");
  const web = await env.device("web");
  const phone = await env.device("phone");

  desktop.e.upsertItem({
    id: "shared-item",
    deck: "Shared",
    type: "basic",
    fields: { front: "Original front", back: "Original back" },
    tags: ["v1"],
  });
  const note = desktop.e.notes.create({
    title: "Original title",
    doc: doc("Original body"),
  });
  await converge(desktop, web, phone);

  // Independent fields edited offline on different devices.
  desktop.e.upsertItem({
    id: "shared-item",
    deck: "Shared",
    type: "basic",
    fields: { front: "Desktop front", back: "Original back" },
    tags: ["v1"],
  });
  desktop.e.notes.update(note.id, { title: "Desktop title" });

  web.e.upsertItem({
    id: "shared-item",
    deck: "Shared",
    type: "basic",
    fields: { front: "Original front", back: "Web back" },
    tags: ["v1"],
  });
  web.e.notes.update(note.id, { doc: doc("Web body") });

  await phone.sync();
  await desktop.sync();
  await web.sync();
  await converge(phone, desktop, web);

  for (const d of [desktop, web, phone]) {
    assert.deepEqual(d.e.item("shared-item").fields, { front: "Desktop front", back: "Web back" });
    assert.equal(d.e.notes.get(note.id).title, "Desktop title");
    assert.equal(d.e.notes.get(note.id).text.trim(), "Web body");
  }

  // Concurrent offline edits to the exact same field on all 3 devices converge to one winning value.
  desktop.e.upsertItem({
    id: "shared-item",
    deck: "Shared",
    type: "basic",
    fields: { front: "Conflict A", back: "Web back" },
    tags: ["v1"],
  });
  desktop.e.notes.update(note.id, { title: "Title A" });

  web.e.upsertItem({
    id: "shared-item",
    deck: "Shared",
    type: "basic",
    fields: { front: "Conflict B", back: "Web back" },
    tags: ["v1"],
  });
  web.e.notes.update(note.id, { title: "Title B" });

  phone.e.upsertItem({
    id: "shared-item",
    deck: "Shared",
    type: "basic",
    fields: { front: "Conflict C", back: "Web back" },
    tags: ["v1"],
  });
  phone.e.notes.update(note.id, { title: "Title C" });

  await phone.sync();
  await desktop.sync();
  await web.sync();
  await converge(desktop, web, phone);

  const winnerFront = desktop.e.item("shared-item").fields.front;
  const winnerTitle = desktop.e.notes.get(note.id).title;
  assert.ok(["Conflict A", "Conflict B", "Conflict C"].includes(String(winnerFront)));
  assert.ok(["Title A", "Title B", "Title C"].includes(winnerTitle));

  const expected = canonical(desktop.e);
  assert.deepEqual(canonical(web.e), expected);
  assert.deepEqual(canonical(phone.e), expected);
});

test("deletion tombstones and archive/unarchive propagate and converge across all 3 devices", async (t) => {
  const env = setup(t);
  const desktop = await env.device("desktop");
  const web = await env.device("web");
  const phone = await env.device("phone");

  desktop.e.ensureDeck("ArchiveDeck::Sub");
  desktop.e.upsertItem({
    id: "item-delete",
    deck: "Active",
    type: "basic",
    fields: { front: "Delete me", back: "Soon gone" },
  });
  desktop.e.upsertItem({
    id: "item-archive",
    deck: "Active",
    type: "basic",
    fields: { front: "Archive me", back: "Toggle archive" },
  });
  desktop.e.upsertItem({
    id: "item-in-deck",
    deck: "ArchiveDeck::Sub",
    type: "basic",
    fields: { front: "Subdeck item", back: "Inside" },
  });
  const noteDelete = desktop.e.notes.create({ title: "Note to delete", doc: doc("Temporary") });
  const noteArchive = desktop.e.notes.create({ title: "Note to archive", doc: doc("Keep safe") });

  await converge(desktop, web, phone);

  // Desktop deletes item + note while Web edits the deleted item offline: tombstone wins permanently.
  desktop.e.deleteItems(["item-delete"]);
  desktop.e.notes.delete(noteDelete.id);
  web.e.upsertItem({
    id: "item-delete",
    deck: "Active",
    type: "basic",
    fields: { front: "Offline edit after delete", back: "Should not resurrect" },
  });

  await converge(desktop, web, phone);

  for (const d of [desktop, web, phone]) {
    assert.equal(d.e.db.get("SELECT 1 FROM items WHERE id='item-delete'"), undefined);
    assert.equal(d.e.db.get("SELECT 1 FROM notes WHERE id=?", noteDelete.id), undefined);
  }

  // Web archives deck+subdeck, item, and note.
  web.e.setDeckArchived("ArchiveDeck", true, { subdecks: true });
  web.e.setArchived(["item-archive"], true);
  web.e.notes.setArchived(noteArchive.id, true);

  await converge(web, desktop, phone);

  for (const d of [desktop, web, phone]) {
    assert.equal(d.e.deck("ArchiveDeck")?.archived, true);
    assert.equal(d.e.deck("ArchiveDeck::Sub")?.archived, true);
    assert.equal(d.e.item("item-archive").archived, true);
    assert.equal(d.e.notes.get(noteArchive.id).archived, true);
  }

  // Phone unarchives all three.
  phone.e.setDeckArchived("ArchiveDeck", false, { subdecks: true });
  phone.e.setArchived(["item-archive"], false);
  phone.e.notes.setArchived(noteArchive.id, false);

  await converge(phone, desktop, web);

  for (const d of [desktop, web, phone]) {
    assert.equal(d.e.deck("ArchiveDeck")?.archived, false);
    assert.equal(d.e.deck("ArchiveDeck::Sub")?.archived, false);
    assert.equal(d.e.item("item-archive").archived, false);
    assert.equal(d.e.notes.get(noteArchive.id).archived, false);
  }

  const expected = canonical(desktop.e);
  assert.deepEqual(canonical(web.e), expected);
  assert.deepEqual(canonical(phone.e), expected);
});

test("4th fresh device syncs from multi-part snapshot plus incremental events and converges 100%", async (t) => {
  const env = setup(t);
  const desktop = await env.device("desktop");
  const web = await env.device("web");
  const phone = await env.device("phone");

  // Populate enough state across 3 devices so the snapshot spans multiple parts.
  desktop.e.updateSettings({ theme: "paper", vim: true, dayStartHour: 5 });
  for (let i = 0; i < 30; i++) {
    desktop.e.upsertItem({
      id: `snap-${i}`,
      deck: i % 2 === 0 ? "DeckA::Part1" : "DeckB",
      type: "basic",
      fields: { front: `Front ${i}`, back: `Back ${i}` },
      tags: ["snap"],
    });
  }
  const preNote = desktop.e.notes.create({ title: "Pre-snapshot note", doc: doc("Captured in snapshot") });
  const preMediaBytes = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0a, 0x0b, 0x0c, 0x0d]);
  const preMedia = desktop.e.storeMedia("pre-snap.png", preMediaBytes);
  await converge(desktop, web, phone);

  // Concurrent reviews and a deletion before taking the snapshot.
  const c0 = (e: Etude) => e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id='snap-0'")!.id;
  desktop.e.rate(c0(desktop.e), 3, { at: new Date("2027-04-01T10:00:00.000Z") });
  web.e.rate(c0(web.e), 4, { at: new Date("2027-04-02T10:00:00.000Z") });
  phone.e.deleteItems(["snap-3"]);
  await converge(desktop, web, phone);

  // Desktop writes a multi-part snapshot.
  await withEnv({ ETUDE_SYNC_SNAPSHOT_EVERY: "1", ETUDE_SYNC_SNAPSHOT_PART: "40" }, desktop.twice);
  const snap = env.c.pointer;
  assert.ok(snap, "snapshot pointer created");
  assert.ok(snap.parts.length > 1, `expected multi-part snapshot, got ${snap.parts.length}`);
  assert.equal(snap.seq, env.c.events.length);

  // Post-snapshot incremental events from Desktop and Web (without replacing the snapshot).
  desktop.e.upsertItem({
    id: "snap-1",
    deck: "DeckB",
    type: "basic",
    fields: { front: "Edited after snapshot", back: "Back 1" },
    tags: ["snap", "after"],
  });
  desktop.e.notes.setArchived(preNote.id, true);
  web.e.upsertItem({
    id: "after-snap-card",
    deck: "DeckA::Part1",
    type: "basic",
    fields: { front: "Created after snapshot", back: "Fresh" },
  });
  web.e.rate(
    web.e.db.get<{ id: number }>("SELECT id FROM cards WHERE item_id='after-snap-card'")!.id,
    3,
    { at: new Date("2027-04-05T12:00:00.000Z") },
  );
  const postMediaBytes = Buffer.from([0x01, 0x02, 0x03, 0x04, 0x05, 0x06]);
  const postMedia = web.e.storeMedia("post-snap.png", postMediaBytes);

  await withEnv({ ETUDE_SYNC_SNAPSHOT_EVERY: "1000000" }, () => converge(desktop, web, phone));
  assert.equal(env.c.pointer!.id, snap.id, "snapshot pointer stays unchanged during incremental sync");
  assert.ok(env.c.events.length > snap.seq, "incremental events exist after snapshot");

  // 4th fresh device catches up from the snapshot + incremental tail.
  env.c.log.length = 0;
  const tablet = await env.device("tablet");
  await withEnv({ ETUDE_SYNC_SNAPSHOT_EVERY: "1000000" }, tablet.sync);

  assert.ok(env.c.log.includes("GET /v1/vault/snapshot"), "tablet fetched snapshot pointer");
  for (const part of snap.parts) {
    assert.ok(env.c.log.includes(`GET /v1/blobs/${part}`), `tablet downloaded snapshot part ${part}`);
  }
  assert.equal(pulls(env.c.log)[0], snap.seq, "tablet pulled only events after snapshot seq");
  assert.equal(tablet.e.db.get("SELECT value FROM sync_meta WHERE key='snapshot_error'"), undefined);

  const expected = canonical(desktop.e);
  assert.deepEqual(canonical(web.e), expected);
  assert.deepEqual(canonical(phone.e), expected);
  assert.deepEqual(canonical(tablet.e), expected);
  assert.equal(tablet.e.settings().theme, "paper");
  assert.equal(tablet.e.settings().vim, true);
  assert.equal(tablet.e.notes.get(preNote.id).archived, true);
  assert.equal(tablet.e.item("snap-1").fields.front, "Edited after snapshot");
  assert.equal(tablet.e.item("after-snap-card").fields.front, "Created after snapshot");
  assert.deepEqual(readFileSync(join(tablet.e.mediaDir, preMedia.file)), preMediaBytes);
  assert.deepEqual(readFileSync(join(tablet.e.mediaDir, postMedia.file)), postMediaBytes);
});
