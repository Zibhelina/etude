import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import vm from "node:vm";
import { zipSync } from "fflate";
import { Etude } from "../src/core/engine.ts";
import { AccountError } from "../src/core/account.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { drain, install, localEvent, receive, rowFor, rows, type Change } from "../src/core/sync/log.ts";
import { project, projectChanges, projectDirty } from "../src/core/sync/project.ts";
import { FolderTransport } from "../src/core/sync/transport.ts";
import { shareFor, type Member, type RemoteSpace, type ShareTransport } from "../src/core/share/client.ts";
import { shareIndex, spaceNotes, stateHash, stateOf } from "../src/core/share/local.ts";
import { docFromText, docText, emptyScene } from "../src/core/notes.ts";
import { notePaths } from "../src/core/notes-edit.ts";
import { docToMarkdown, markdownToDoc } from "../src/core/notes-md.ts";
import { fsId } from "../src/core/folders.ts";
import { bringIntoNotebook } from "../src/core/folder-bring.ts";
import { addElement, editElement } from "../src/core/canvas-edit.ts";
import { agentFor } from "../src/core/agent.ts";
import { readBackup, safeBackupMediaPath } from "../src/browser/backup-zip.ts";
import { routeOf } from "../src/browser/native-shell.ts";
import { collectPrecacheAssets, renderServiceWorker } from "../src/browser/vite.config.ts";
import { allReady, existsSync as vfsExists, flush as vfsFlush, mkdirSync as vfsMkdir, mountOpfs, readFileSync as vfsRead, rmSync as vfsRm, writeFileSync as vfsWrite } from "../src/browser/shims/vfs.ts";
import { createWasmConnection } from "../src/core/sql-wasm.ts";

const makeTemp = (prefix = "bughunt-w4-") => realpathSync(mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), prefix)));
const PASS = "sync-test-passphrase-123";
const LINKS = process.platform !== "win32";

function cleanup(dir: string) {
  rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
}

// ── Minimal in-memory ShareTransport for multi-device / rotation / viewer tests ──
type Acc = { id: string; email: string };
type Dev = Acc & { device: string };
type MemberRow = { id: string; email: string; name: null; role: "owner" | "edit" | "view"; status: "invited" | "active"; accountId: string | null; created: null };

class TestShareServer {
  identities = new Map<string, { account: string; publicKey: string }>();
  spaces = new Map<
    string,
    {
      id: string;
      owner: Acc;
      epoch: number;
      meta: { epoch: number; ct: string };
      members: MemberRow[];
      keys: Map<string, Record<string, string>>;
      events: any[];
      blobs: Map<string, Uint8Array>;
    }
  >();
  accounts: Acc[] = [];
  seq = 0;
  n = 0;
  id = (p: string) => `${p}_${String(++this.n).padStart(16, "0")}`;
  err(status: number, code: string): never {
    throw new AccountError(code, status, code);
  }
  devicesOf = (account: string | null) =>
    [...this.identities].filter(([, i]) => account && i.account === account).map(([id, i]) => ({ id, publicKey: i.publicKey }));

  transport(me: Dev): ShareTransport {
    const s = this;
    const space = (id: string, roles = ["owner", "edit", "view"]) => {
      const sp = s.spaces.get(id);
      const m = sp?.members.find((x) => x.accountId === me.id && x.status === "active");
      if (!sp || !m) return s.err(404, "space_not_found");
      if (!roles.includes(m.role)) return s.err(403, "forbidden");
      return { sp, m };
    };
    const view = (sp: any, m: any): RemoteSpace => {
      const mine = sp.keys.get(me.device) ?? {};
      const cur = mine[sp.epoch] ? { epoch: sp.epoch, wrapped: mine[sp.epoch] } : null;
      return {
        id: sp.id,
        role: m.role,
        status: m.status,
        epoch: sp.epoch,
        owner: { email: sp.owner.email, name: null },
        meta: sp.meta,
        key: cur,
        keys: { ...mine },
        lastSeq: sp.events.length ? sp.events.at(-1).seq : 0,
        created: null,
        updated: null,
      };
    };
    const member = (sp: any, m: MemberRow): Member => {
      const devices = s.devicesOf(m.accountId).map((d) => ({ ...d, hasKey: !!sp.keys.get(d.id)?.[sp.epoch] }));
      return { ...m, devices, hasKey: devices.length > 0 && devices.every((d) => d.hasKey) };
    };
    const link = () => {
      for (const sp of s.spaces.values()) for (const m of sp.members) if (!m.accountId && m.email === me.email) m.accountId = me.id;
    };
    const addKeys = (sp: any, epoch: number, keys: Record<string, string>) => {
      for (const [d, w] of Object.entries(keys)) {
        const k = sp.keys.get(d) ?? {};
        k[epoch] ??= w;
        sp.keys.set(d, k);
      }
    };
    return {
      async getIdentity() {
        const i = s.identities.get(me.device);
        return i ? { deviceId: me.device, publicKey: i.publicKey } : null;
      },
      async putIdentity(body) {
        s.identities.set(me.device, { account: me.id, publicKey: body.publicKey });
      },
      async list() {
        link();
        const spaces: RemoteSpace[] = [];
        const invites: any[] = [];
        for (const sp of s.spaces.values()) {
          const m = sp.members.find((x) => x.accountId === me.id);
          if (!m) continue;
          if (m.status === "active") spaces.push(view(sp, m));
          else invites.push({ spaceId: sp.id, memberId: m.id, role: m.role, owner: { email: sp.owner.email, name: null }, meta: sp.meta, key: view(sp, m).key, created: null });
        }
        return { spaces, invites };
      },
      async detail(id) {
        const { sp, m } = space(id);
        return { ...view(sp, m), members: sp.members.map((x) => member(sp, x)) };
      },
      async create(body) {
        const id = s.id("spc");
        const sp = {
          id,
          owner: me,
          epoch: 1,
          meta: body.meta,
          members: [{ id: s.id("mem"), email: me.email, name: null, role: "owner" as const, status: "active" as const, accountId: me.id, created: null }],
          keys: new Map([[me.device, { 1: body.key }]]),
          events: [],
          blobs: new Map(),
        };
        s.spaces.set(id, sp);
        return view(sp, sp.members[0]);
      },
      async remove(id) {
        space(id, ["owner"]);
        s.spaces.delete(id);
      },
      async invite(id, body) {
        const { sp } = space(id, ["owner", "edit"]);
        const acc = s.accounts.find((a) => a.email === body.email) ?? null;
        const m: MemberRow = { id: s.id("mem"), email: body.email, name: null, role: body.role, status: "invited", accountId: acc?.id ?? null, created: null };
        sp.members.push(m);
        if (body.keys) addKeys(sp, sp.epoch, body.keys);
        return member(sp, m);
      },
      async setRole(id, mid, role) {
        const { sp } = space(id, ["owner"]);
        const m = sp.members.find((x) => x.id === mid)!;
        m.role = role;
        return member(sp, m);
      },
      async removeMember(id, mid) {
        const { sp, m: me_ } = space(id);
        const m = mid === "me" ? me_ : sp.members.find((x) => x.id === mid)!;
        sp.members = sp.members.filter((x) => x !== m);
        for (const d of s.devicesOf(m.accountId)) sp.keys.delete(d.id);
      },
      async accept(id) {
        link();
        const sp = s.spaces.get(id)!;
        const m = sp.members.find((x) => x.accountId === me.id)!;
        m.status = "active";
        return view(sp, m);
      },
      async decline(id) {
        const sp = s.spaces.get(id)!;
        sp.members = sp.members.filter((x) => x.accountId !== me.id);
      },
      async putKeys(id, epoch, keys) {
        const { sp } = space(id);
        if (epoch !== sp.epoch) s.err(409, "epoch_mismatch");
        addKeys(sp, epoch, keys);
      },
      async rotate(id, body) {
        const { sp, m } = space(id, ["owner"]);
        if (body.epoch !== sp.epoch + 1) s.err(409, "epoch_mismatch");
        addKeys(sp, body.epoch, body.keys);
        sp.epoch = body.epoch;
        sp.meta = body.meta;
        return view(sp, m);
      },
      async push(id, events) {
        const { sp } = space(id, ["owner", "edit"]);
        return {
          events: events.map((e) => {
            const old = sp.events.find((x) => x.id === e.id);
            if (old) return { id: e.id, seq: old.seq, duplicate: true };
            const seq = ++s.seq;
            sp.events.push({ ...e, seq, author: me.email, at: new Date().toISOString() });
            return { id: e.id, seq, duplicate: false };
          }),
        };
      },
      async pull(id, after, limit = 200) {
        const { sp } = space(id);
        const page = sp.events.filter((e) => e.seq > after).slice(0, limit);
        return { events: page, cursor: page.length ? page.at(-1).seq : after, more: sp.events.filter((e) => e.seq > after).length > page.length };
      },
      async putBlob(id, hash, bytes) {
        const { sp } = space(id, ["owner", "edit"]);
        assert.equal(createHash("sha256").update(bytes).digest("hex"), hash);
        sp.blobs.set(hash, bytes);
      },
      async getBlob(id, hash) {
        const { sp } = space(id);
        return sp.blobs.get(hash) ?? s.err(404, "not_found");
      },
    };
  }
}

async function shareDevice(t: { after(fn: () => void): void }, server: TestShareServer, acc: Acc, deviceId = "dev_" + acc.id) {
  const dir = makeTemp("share-dev-");
  const home = join(dir, "home");
  mkdirSync(home, { recursive: true });
  writeFileSync(join(home, "account.json"), JSON.stringify({ server: "https://share.example", token: "tok-" + deviceId, email: acc.email, accountId: acc.id, deviceId }));
  const e = await Etude.open(join(dir, "etude.db"), { home });
  t.after(() => {
    e.close();
    cleanup(dir);
  });
  const sh = shareFor(e);
  sh.transport = server.transport({ ...acc, device: deviceId });
  return { e, sh, home, dir, deviceId };
}

// ── 1. P0-6: Sync prototype-key safety without bricking the vault ──────────────
test("P0-6: constructor, prototype, and __proto__ keys never brick sync or pollute Object.prototype", async (t) => {
  const dir = makeTemp("p0-6-");
  const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "ha") });
  const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "hb") });
  t.after(() => {
    a.close();
    b.close();
    cleanup(dir);
  });
  const folder = join(dir, "vault");
  for (const e of [a, b]) {
    syncFor(e).setup({ folder });
    await syncFor(e).unlock({ password: PASS });
  }
  a.upsertItem({
    id: "proto-item",
    deck: "Test",
    type: "basic",
    fields: { front: "Q", back: "A" },
    tags: ["constructor", "prototype", "__proto__", "normal"],
  });
  await syncFor(a).now({ waitMedia: true });
  await syncFor(b).now({ waitMedia: true });

  assert.equal(({} as any).polluted, undefined);
  assert.deepEqual(b.item("proto-item").tags.sort(), ["__proto__", "constructor", "normal", "prototype"]);

  // Inject malicious nested prototype-pollution attempts via raw sync registers.
  receive(b.db, "atk-1", {
    v: 1,
    table: "future_table",
    key: "k1",
    stamp: [Date.now() + 10_000, 0, "zz"],
    fields: {
      "/__proto__/polluted": true,
      "/constructor/prototype/polluted": true,
      "/prototype/x": 1,
    },
  });
  const rebuilt = rows(b.db, "future_table").get("k1")!;
  assert.ok(rebuilt);
  assert.equal(({} as any).polluted, undefined);
  assert.equal(Object.getPrototypeOf(rebuilt), Object.prototype);

  // Removing a tag named "__proto__" / "constructor" works cleanly without polluting or crashing.
  a.upsertItem({
    id: "proto-item",
    deck: "Test",
    type: "basic",
    fields: { front: "Q", back: "A" },
    tags: ["normal"],
  });
  await syncFor(a).now({ waitMedia: true });
  await syncFor(b).now({ waitMedia: true });
  assert.deepEqual(b.item("proto-item").tags, ["normal"]);
  assert.equal(({} as any).polluted, undefined);

  // Tombstoned items are skipped in rows() before assign() runs.
  receive(b.db, "atk-del-1", {
    v: 1,
    table: "items",
    key: "gone-item",
    stamp: [100, 0, "a"],
    fields: { "/tags/constructor": true },
  });
  receive(b.db, "atk-del-2", {
    v: 1,
    table: "items",
    key: "gone-item",
    stamp: [200, 0, "a"],
    fields: {},
    deleted: true,
  });
  assert.equal(rows(b.db, "items").has("gone-item"), false);
  project(b);
  assert.equal(({} as any).polluted, undefined);
});

// ── 2. P0-7: cards.sync_id collision fallback in install() & sync_cards_insert ──
test("P0-7: cards.sync_id install backfill and sync_cards_insert trigger handle face-rename sync_id collisions without UNIQUE crash", async (t) => {
  const dir = makeTemp("p0-7-");
  const e = await Etude.open(join(dir, "a.db"), { home: join(dir, "h") });
  t.after(() => {
    e.close();
    cleanup(dir);
  });
  e.upsertItem({ id: "card-item", deck: "Test", type: "basic", fields: { front: "Q", back: "A" } });
  install(e.db);

  // Card 1 originally had face='main' (sync_id='["card-item","main"]'), then type switch renamed its face to 'f1'.
  e.db.run("UPDATE cards SET face = 'f1' WHERE item_id = 'card-item'");

  // 1) Simulate install() backfill when a second card has face='main' and sync_id IS NULL while Card 1 already holds '["card-item","main"]'.
  e.db.sql.exec("DROP TRIGGER sync_cards_insert");
  e.db.run("INSERT INTO cards (item_id, face, due, sync_id) VALUES ('card-item', 'main', '2026-01-01T00:00:00.000Z', NULL)");
  // Also install an old trigger lacking EXISTS(...) to verify install() upgrades it AND self-heals the NULL sync_id row.
  e.db.sql.exec("CREATE TRIGGER sync_cards_insert AFTER INSERT ON cards BEGIN SELECT 1; END;");
  install(e.db);

  const ids = e.db.all<{ face: string; sync_id: string }>("SELECT face, sync_id FROM cards WHERE item_id='card-item' ORDER BY id");
  assert.equal(ids.length, 2);
  assert.equal(ids[0].sync_id, '["card-item","main"]');
  assert.match(ids[1].sync_id, /^[0-9a-f]{32}$/, "backfill assigns random hex sync_id on collision");

  const triggerSql = e.db.get("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='sync_cards_insert'")!.sql as string;
  assert.match(triggerSql, /EXISTS\(/);

  // 2) Rename Card 2's face to 'f2' and insert a fresh face='main' card -> sync_cards_insert fires and avoids UNIQUE crash!
  e.db.run("UPDATE cards SET face = 'f2' WHERE item_id = 'card-item' AND face = 'main'");
  assert.doesNotThrow(() => {
    e.db.run("INSERT INTO cards (item_id, face, due) VALUES ('card-item', 'main', '2026-01-02T00:00:00.000Z')");
  });
  const allIds = e.db.all<{ sync_id: string }>("SELECT sync_id FROM cards WHERE item_id='card-item' ORDER BY id").map((r) => r.sync_id);
  assert.equal(allIds.length, 3);
  assert.equal(new Set(allIds).size, 3);
  assert.match(allIds[2], /^[0-9a-f]{32}$/, "trigger assigns random hex sync_id on collision");
});

// ── 3. P0-8: Shared space key rotation no longer deadlocks new invitees & new devices ──
test("P0-8: after member removal and key rotation, new invitees and new devices sync notes and media cleanly", async (t) => {
  const server = new TestShareServer();
  const ownerAcc = { id: "acc_owner", email: "owner@example.test" };
  const removedAcc = { id: "acc_old", email: "old@example.test" };
  const newAcc = { id: "acc_new", email: "new@example.test" };
  server.accounts.push(ownerAcc, removedAcc, newAcc);

  const A = await shareDevice(t, server, ownerAcc, "dev_owner_1");
  const B = await shareDevice(t, server, removedAcc, "dev_old_1");
  const C = await shareDevice(t, server, newAcc, "dev_new_1");

  const folder = A.e.notes.create({ title: "Shared Root", kind: "folder" });
  const picBytes = new TextEncoder().encode("fake-png-bytes-for-rotation");
  const pic = A.e.storeMedia("diagram.png", picBytes).file;
  const page = A.e.notes.create({
    title: "Lecture Notes",
    parentId: folder.id,
    doc: {
      type: "doc",
      content: [
        { type: "paragraph", content: [{ type: "text", text: "Pre-rotation content" }] },
        { type: "image", attrs: { src: `/media/${pic}` } },
      ],
    },
  });

  const sp = await A.sh.create(folder.id);
  await B.sh.ensureIdentity();
  await A.sh.invite(sp.id, removedAcc.email, "edit");
  await B.sh.accept(sp.id);
  assert.equal(docText(B.e.notes.get(page.id).doc), "Pre-rotation content");
  assert.equal(server.spaces.get(sp.id)!.epoch, 2);

  // Remove B -> rotates to epoch 3 and re-emits live notes + media under epoch 3.
  await A.sh.removeMember(sp.id, removedAcc.email);
  assert.equal(server.spaces.get(sp.id)!.epoch, 3);
  assert.ok(server.spaces.get(sp.id)!.events.some((ev) => ev.epoch === 3), "live notes re-emitted at epoch 3");

  // Invite C AFTER rotation: C will only ever receive epoch 3 key (never epoch 2).
  await C.sh.ensureIdentity();
  await A.sh.invite(sp.id, newAcc.email, "edit");
  await C.sh.refresh();
  await C.sh.accept(sp.id);

  assert.equal(C.sh.spaces()[0].waitingKey, false);
  assert.equal(C.sh.spaces()[0].error, null);
  assert.equal(C.e.notes.get(page.id).title, "Lecture Notes");
  assert.equal(docText(C.e.notes.get(page.id).doc), "Pre-rotation content");
  assert.deepEqual(new Uint8Array(readFileSync(join(C.e.mediaDir, pic))), picBytes);

  // Owner's second device signing in AFTER rotation (holds only epoch 3) also gets all notes and media.
  const A2 = await shareDevice(t, server, ownerAcc, "dev_owner_2");
  await A2.sh.refresh();
  await A.sh.refresh(); // wraps epoch 3 key for dev_owner_2
  await A2.sh.auto(true);
  assert.equal(A2.sh.spaces()[0].waitingKey, false);
  assert.equal(A2.sh.spaces()[0].error, null);
  assert.equal(A2.e.notes.get(page.id).title, "Lecture Notes");
  assert.deepEqual(new Uint8Array(readFileSync(join(A2.e.mediaDir, pic))), picBytes);

  // A brand-new device that does NOT yet hold epoch 3 still waits cleanly instead of skipping past everything.
  const D = await shareDevice(t, server, ownerAcc, "dev_owner_3");
  await D.sh.refresh();
  assert.equal(D.sh.spaces()[0].waitingKey, true);
  assert.equal(D.sh.spaces()[0].error, null);
});

// ── 4. P1-8: Natural-key rows resurrect after deletion when newer registers arrive ──
test("P1-8: natural-key rows (type_folders, type_placement, type_assets, types, schedulers, cards) resurrect after delete+recreate", async (t) => {
  const dir = makeTemp("p1-8-");
  const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "ha") });
  const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "hb") });
  t.after(() => {
    a.close();
    b.close();
    cleanup(dir);
  });
  const folder = join(dir, "vault");
  for (const e of [a, b]) {
    syncFor(e).setup({ folder });
    await syncFor(e).unlock({ password: PASS });
  }
  const both = async () => {
    await syncFor(a).now({ waitMedia: true });
    await syncFor(b).now({ waitMedia: true });
    await syncFor(a).now({ waitMedia: true });
  };

  // Create custom type with asset, folder, placement, and custom scheduler.
  a.createTypeFolder("TopicA");
  a.saveType({
    ...a.type("basic"),
    id: "custom-nat",
    name: "Custom Natural",
    assets: { "data.json": Buffer.from('{"v":1}').toString("base64") },
  });
  a.moveType("custom-nat", "TopicA");
  a.saveScheduler({ id: "nat-sched", name: "Nat Sched", schedule: "return { due: Date.now() + 60000, state: {} };" });
  await both();

  assert.ok(b.db.get("SELECT 1 FROM type_folders WHERE path='TopicA'"));
  assert.equal(b.db.get("SELECT folder FROM type_placement WHERE type_id='custom-nat'")?.folder, "TopicA");
  assert.equal(Buffer.from(b.typeAsset("custom-nat", "data.json")!.bytes).toString(), '{"v":1}');
  assert.ok(b.db.get("SELECT 1 FROM schedulers WHERE id='nat-sched'"));

  // Delete them all and sync (writes tombstones to sync_deleted).
  a.moveType("custom-nat", "");
  a.deleteTypeFolder("TopicA");
  a.deleteType("custom-nat");
  a.deleteScheduler("nat-sched");
  await both();

  assert.equal(b.db.get("SELECT 1 FROM type_folders WHERE path='TopicA'"), undefined);
  assert.equal(b.db.get("SELECT 1 FROM type_placement WHERE type_id='custom-nat'"), undefined);
  assert.equal(b.db.get("SELECT 1 FROM types WHERE id='custom-nat'"), undefined);
  assert.equal(b.db.get("SELECT 1 FROM type_assets WHERE type_id='custom-nat'"), undefined);
  assert.equal(b.db.get("SELECT 1 FROM schedulers WHERE id='nat-sched'"), undefined);

  // Recreate with the EXACT same natural keys and new content/asset bytes!
  a.createTypeFolder("TopicA");
  a.saveType({
    ...a.type("basic"),
    id: "custom-nat",
    name: "Custom Natural Reborn",
    assets: { "data.json": Buffer.from('{"v":2}').toString("base64") },
  });
  a.moveType("custom-nat", "TopicA");
  a.saveScheduler({ id: "nat-sched", name: "Nat Sched v2", schedule: "return { due: Date.now() + 120000, state: {} };" });
  await both();

  // Verify resurrection via incremental projectDirty AND full project() rebuild!
  assert.ok(b.db.get("SELECT 1 FROM type_folders WHERE path='TopicA'"), "type_folders resurrected");
  assert.equal(b.db.get("SELECT folder FROM type_placement WHERE type_id='custom-nat'")?.folder, "TopicA", "type_placement resurrected");
  assert.equal(b.type("custom-nat").name, "Custom Natural Reborn", "types resurrected");
  assert.equal(Buffer.from(b.typeAsset("custom-nat", "data.json")!.bytes).toString(), '{"v":2}', "type_assets resurrected and blob downloaded");
  assert.equal(JSON.parse(b.db.get("SELECT def FROM schedulers WHERE id='nat-sched'")!.def).name, "Nat Sched v2", "schedulers resurrected");

  project(b);
  assert.equal(b.db.get("SELECT folder FROM type_placement WHERE type_id='custom-nat'")?.folder, "TopicA");
  assert.equal(Buffer.from(b.typeAsset("custom-nat", "data.json")!.bytes).toString(), '{"v":2}');

  // Verify stale pre-delete fields are NOT leaked into resurrected rows.
  receive(b.db, "nat-pre-del", { v: 1, table: "types", key: "stale-test", stamp: [100, 0, "a"], fields: { "/id": "stale-test", "/def/extra": "old", "/def/name": "Old", "/updated": "2026-01-01" } });
  receive(b.db, "nat-del", { v: 1, table: "types", key: "stale-test", stamp: [200, 0, "a"], fields: {}, deleted: true });
  receive(b.db, "nat-reborn", { v: 1, table: "types", key: "stale-test", stamp: [300, 0, "a"], fields: { "/id": "stale-test", "/def/name": "New", "/updated": "2026-01-02" } });
  const reborn = rowFor(b.db, "types", "stale-test")!;
  assert.equal(reborn.def.name, "New");
  assert.equal(reborn.def.extra, undefined, "pre-delete register must not leak into resurrected row");
});

// ── 5. P1-9: Incremental projectDirty does not cascade-delete live child notes ──
test("P1-9: projectDirty detaches live children before deleting a tombstoned parent note", async (t) => {
  const dir = makeTemp("p1-9-");
  const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "ha") });
  const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "hb") });
  t.after(() => {
    a.close();
    b.close();
    cleanup(dir);
  });
  const folder = join(dir, "vault");
  for (const e of [a, b]) {
    syncFor(e).setup({ folder });
    await syncFor(e).unlock({ password: PASS });
  }
  const parent = a.notes.create({ title: "Folder", kind: "folder" });
  const oldChild = a.notes.create({ title: "Old Child", parentId: parent.id, doc: docFromText("old") });
  await syncFor(a).now({ waitMedia: true });
  await syncFor(b).now({ waitMedia: true });

  // Offline: A deletes Folder (and Old Child); B concurrently adds Live Child under Folder.
  a.notes.delete(parent.id);
  const liveChild = b.notes.create({ title: "Live Child", parentId: parent.id, doc: docFromText("keep me") });

  await syncFor(a).now({ waitMedia: true });
  await syncFor(b).now({ waitMedia: true });
  await syncFor(a).now({ waitMedia: true });

  // Verify no fallback happened, liveChild survived on BOTH devices with parentId = null, and oldChild is gone.
  for (const e of [a, b]) {
    assert.equal(e.db.get("SELECT value FROM sync_meta WHERE key='fallback'"), undefined);
    assert.throws(() => e.notes.get(parent.id), /no note/);
    assert.throws(() => e.notes.get(oldChild.id), /no note/);
    const kept = e.notes.get(liveChild.id);
    assert.equal(kept.parentId, null);
    assert.equal(kept.text, "keep me");
  }
});

// ── 6. P1-10: Concurrent folder move cycles broken deterministically + traversal guards ──
test("P1-10: concurrent folder moves break parent_id cycles deterministically and all traversals tolerate cycles", async (t) => {
  const dir = makeTemp("p1-10-");
  const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "ha") });
  const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "hb") });
  t.after(() => {
    a.close();
    b.close();
    cleanup(dir);
  });
  const folder = join(dir, "vault");
  for (const e of [a, b]) {
    syncFor(e).setup({ folder });
    await syncFor(e).unlock({ password: PASS });
  }
  const f1 = a.notes.create({ title: "Alpha", kind: "folder" });
  const f2 = a.notes.create({ title: "Beta", kind: "folder" });
  await syncFor(a).now({ waitMedia: true });
  await syncFor(b).now({ waitMedia: true });

  // Concurrent conflicting moves offline: A moves f1 under f2, B moves f2 under f1.
  a.notes.move(f1.id, f2.id);
  b.notes.move(f2.id, f1.id);
  await syncFor(a).now({ waitMedia: true });
  await syncFor(b).now({ waitMedia: true });
  await syncFor(a).now({ waitMedia: true });

  const [smaller, larger] = f1.id < f2.id ? [f1.id, f2.id] : [f2.id, f1.id];
  for (const e of [a, b]) {
    assert.equal(e.notes.get(smaller).parentId, null, "lexicographically smaller id detached to break cycle");
    assert.equal(e.notes.get(larger).parentId, smaller, "other folder stays child of smaller id");
    assert.equal(e.notes.list().length, 2);
  }
  // Full rebuild produces the exact same acyclic tree.
  project(b);
  assert.equal(b.notes.get(smaller).parentId, null);
  assert.equal(b.notes.get(larger).parentId, smaller);

  // Manually corrupt a DB with a raw parent_id cycle and ensure list, notePaths, move, delete, shareIndex, spaceNotes all terminate!
  const c = await Etude.open(":memory:");
  t.after(() => c.close());
  const x = c.notes.create({ title: "X", kind: "folder" });
  const y = c.notes.create({ title: "Y", kind: "folder" });
  const z = c.notes.create({ title: "Z", kind: "folder" });
  c.db.run("UPDATE notes SET parent_id = ? WHERE id = ?", y.id, x.id);
  c.db.run("UPDATE notes SET parent_id = ? WHERE id = ?", x.id, y.id);

  const listed = c.notes.list();
  assert.equal(listed.length, 3);
  const paths = notePaths(listed);
  assert.equal(paths.size, 3);
  assert.doesNotThrow(() => c.notes.move(z.id, x.id));
  assert.deepEqual(spaceNotes(c.db, x.id).sort(), [x.id, y.id, z.id].sort());
  c.db.sql.exec("CREATE TABLE IF NOT EXISTS share_spaces (id TEXT PRIMARY KEY, root_id TEXT, role TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'active')");
  c.db.run("INSERT INTO share_spaces (id, root_id, role, status) VALUES ('sp1', ?, 'owner', 'active')", x.id);
  assert.equal(shareIndex(c.db, [z.id]).get(z.id)?.space, "sp1");
  assert.equal(shareIndex(c.db).get(y.id)?.space, "sp1");
  assert.doesNotThrow(() => c.notes.delete(x.id));
});

// ── 7. P1-11: Notes.move() rejects nesting shared folders ──
test("P1-11: Notes.move() refuses nesting a shared folder (or ancestor containing one) inside another shared folder", async (t) => {
  const server = new TestShareServer();
  const acc = { id: "acc_1", email: "user@example.test" };
  server.accounts.push(acc);
  const A = await shareDevice(t, server, acc, "dev_1");

  const r1 = A.e.notes.create({ title: "Space One", kind: "folder" });
  const r2 = A.e.notes.create({ title: "Space Two", kind: "folder" });
  const sub2 = A.e.notes.create({ title: "Sub Two", parentId: r2.id, kind: "folder" });
  const wrapper = A.e.notes.create({ title: "Private Wrapper", kind: "folder" });
  const otherPrivate = A.e.notes.create({ title: "Other Private", kind: "folder" });

  await A.sh.create(r1.id);
  await A.sh.create(r2.id);

  // Moving shared root r1 into private wrapper is allowed.
  assert.doesNotThrow(() => A.e.notes.move(r1.id, wrapper.id));
  assert.equal(A.e.notes.get(r1.id).parentId, wrapper.id);

  // Moving shared root r1 directly inside r2 or sub2 is refused with 409.
  assert.throws(() => A.e.notes.move(r1.id, r2.id), (err: any) => err.status === 409 && /nest/i.test(err.message));
  assert.throws(() => A.e.notes.move(r1.id, sub2.id), (err: any) => err.status === 409 && /nest/i.test(err.message));

  // Moving private wrapper (which contains shared root r1) inside r2 or sub2 is ALSO refused with 409!
  assert.throws(() => A.e.notes.move(wrapper.id, r2.id), (err: any) => err.status === 409 && /nest/i.test(err.message));
  assert.throws(() => A.e.notes.move(wrapper.id, sub2.id), (err: any) => err.status === 409 && /nest/i.test(err.message));

  // Moving wrapper into another private folder is still allowed.
  assert.doesNotThrow(() => A.e.notes.move(wrapper.id, otherPrivate.id));
});

// ── 8. P1-12: Remote shared-space deletes never leak tombstones into personal Sync ──
test("P1-12: ShareClient.apply mutes personal Sync triggers and projectNotes skips active shared-space notes", async (t) => {
  const server = new TestShareServer();
  const aAcc = { id: "acc_a", email: "a@example.test" };
  const bAcc = { id: "acc_b", email: "b@example.test" };
  server.accounts.push(aAcc, bAcc);

  const A = await shareDevice(t, server, aAcc, "dev_a");
  const B = await shareDevice(t, server, bAcc, "dev_b");

  // Enable personal Sync on Device A!
  syncFor(A.e).setup({ folder: join(A.dir, "personal-vault") });
  await syncFor(A.e).unlock({ password: PASS });
  await syncFor(A.e).now({ waitMedia: true });

  const root = A.e.notes.create({ title: "Team", kind: "folder" });
  const page = A.e.notes.create({ title: "Doc", parentId: root.id, doc: docFromText("v1") });
  const sp = await A.sh.create(root.id);
  await B.sh.ensureIdentity();
  await A.sh.invite(sp.id, bAcc.email, "edit");
  await B.sh.accept(sp.id);

  // Drain any pre-share outbox rows and clear personal Sync outbox cleanly.
  drain(A.e.db);
  A.e.db.run("DELETE FROM sync_outbox");
  A.e.db.run("DELETE FROM sync_deleted WHERE tbl='notes'");

  // B edits and creates a note, then deletes `page` in the shared space -> A pulls!
  const bNote = B.e.notes.create({ title: "From B", parentId: root.id, doc: docFromText("hello") });
  B.e.notes.delete(page.id);
  await B.sh.syncSpace(sp.id);
  await A.sh.syncSpace(sp.id);

  // Verify A's sync_outbox and sync_deleted have ZERO leaked entries from ShareClient.apply().
  assert.equal(A.e.db.get("SELECT count(*) n FROM sync_outbox WHERE tbl='notes'")!.n, 0, "apply() muted sync triggers");
  drain(A.e.db);
  assert.equal(A.e.db.get("SELECT 1 FROM sync_deleted WHERE tbl='notes' AND key=?", page.id), undefined, "remote delete did not leak tombstone");

  // Verify personal Sync projectNotes skips active shared-space notes (neither deletes nor overwrites bNote).
  receive(A.e.db, "personal-del-shared", { v: 1, table: "notes", key: bNote.id, stamp: [Date.now() + 50_000, 0, "zz"], fields: {}, deleted: true });
  projectDirty(A.e);
  assert.equal(A.e.notes.get(bNote.id).title, "From B", "projectDirty did not delete active shared-space note");
  project(A.e);
  assert.equal(A.e.notes.get(bNote.id).title, "From B", "full project() did not delete active shared-space note");
});

// ── 9. P1-13: Share viewer never gets permanently dirty after concurrent remote edits ──
test("P1-13: share viewer stays clean after concurrent remote edits and cleanly applies subsequent edits and deletes", async (t) => {
  const server = new TestShareServer();
  const aAcc = { id: "acc_a", email: "a@example.test" };
  const bAcc = { id: "acc_b", email: "b@example.test" };
  const vAcc = { id: "acc_v", email: "v@example.test" };
  server.accounts.push(aAcc, bAcc, vAcc);

  const A = await shareDevice(t, server, aAcc, "dev_a");
  const B = await shareDevice(t, server, bAcc, "dev_b");
  const V = await shareDevice(t, server, vAcc, "dev_v");

  const root = A.e.notes.create({ title: "Shared", kind: "folder" });
  const page = A.e.notes.create({ title: "Notes", parentId: root.id, doc: docFromText("top\n\nmid\n\nbot") });
  const sp = await A.sh.create(root.id);

  await B.sh.ensureIdentity();
  await V.sh.ensureIdentity();
  await A.sh.invite(sp.id, bAcc.email, "edit");
  await A.sh.invite(sp.id, vAcc.email, "view");
  await B.sh.accept(sp.id);
  await V.sh.accept(sp.id);

  // Concurrent offline edits by A and B from the same base.
  A.e.notes.update(page.id, { doc: docFromText("TOP\n\nmid\n\nbot") });
  B.e.notes.update(page.id, { doc: docFromText("top\n\nmid\n\nBOT") });

  // A pushes first, V pulls A; B pushes without pulling A, V pulls B (remote-vs-remote merge on viewer!).
  await A.sh.syncSpace(sp.id);
  await V.sh.syncSpace(sp.id);
  // Push B directly before B pulls A (simulating simultaneous pushes arriving at server in order A, B).
  const realPullB = B.sh.transport.pull;
  B.sh.transport.pull = async (_id, after) => ({ events: [], cursor: after, more: false });
  await B.sh.syncSpace(sp.id);
  B.sh.transport.pull = realPullB;

  await V.sh.syncSpace(sp.id);
  assert.equal(V.e.notes.get(page.id).text, "TOP\nmid\nBOT");

  // Viewer's share_state hash must match its local state hash (NOT stuck dirty!).
  const vRow = V.e.db.get("SELECT * FROM notes WHERE id = ?", page.id);
  const vHash = stateHash(stateOf(vRow, root.id));
  const vState = V.e.db.get<{ hash: string }>("SELECT hash FROM share_state WHERE space_id = ? AND note_id = ?", sp.id, page.id)!;
  assert.equal(vState.hash, vHash, "viewer share_state stays clean after deterministic merge");

  // Subsequent edit by A must apply cleanly on V without reverting.
  await A.sh.syncSpace(sp.id);
  A.e.notes.update(page.id, { title: "Updated Title", doc: docFromText("final text") });
  await A.sh.syncSpace(sp.id);
  await V.sh.syncSpace(sp.id);
  assert.equal(V.e.notes.get(page.id).title, "Updated Title");
  assert.equal(V.e.notes.get(page.id).text, "final text");

  // Subsequent delete by A must NOT be ignored by V!
  A.e.notes.delete(page.id);
  await A.sh.syncSpace(sp.id);
  await V.sh.syncSpace(sp.id);
  assert.throws(() => V.e.notes.get(page.id), /no note/, "viewer applied remote delete cleanly");
});

// ── 10. P2-12: Sync projection preserves machine-local agent_conversations.cwd ──
test("P2-12: Sync excludes and preserves machine-local agent_conversations.cwd across projectDirty and project", async (t) => {
  const dir = makeTemp("p2-12-");
  const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "ha") });
  const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "hb") });
  t.after(() => {
    a.close();
    b.close();
    cleanup(dir);
  });
  const folder = join(dir, "vault");
  for (const e of [a, b]) {
    syncFor(e).setup({ folder });
    await syncFor(e).unlock({ password: PASS });
  }
  const conv = agentFor(a).createConversation("etude:fast");
  a.db.run("UPDATE agent_conversations SET cwd = ? WHERE id = ?", "/tmp/local-workspace", conv.id);

  await syncFor(a).now({ waitMedia: true });
  await syncFor(b).now({ waitMedia: true });

  // cwd must NOT travel over sync registers.
  assert.equal(a.db.get("SELECT 1 FROM sync_registers WHERE tbl='agent_conversations' AND key=? AND field='/cwd'", conv.id), undefined);
  assert.equal(b.db.get("SELECT cwd FROM agent_conversations WHERE id=?", conv.id)!.cwd, null);

  // Device B renames the conversation; syncing back to A must preserve A's local cwd in both projectDirty and project!
  agentFor(b).renameConversation(conv.id, "Renamed remotely");
  await syncFor(b).now({ waitMedia: true });
  await syncFor(a).now({ waitMedia: true });
  assert.equal(a.db.get("SELECT title, cwd FROM agent_conversations WHERE id=?", conv.id)!.title, "Renamed remotely");
  assert.equal(a.db.get("SELECT cwd FROM agent_conversations WHERE id=?", conv.id)!.cwd, "/tmp/local-workspace");

  project(a);
  assert.equal(a.db.get("SELECT cwd FROM agent_conversations WHERE id=?", conv.id)!.cwd, "/tmp/local-workspace");

  // Upgrade path: a legacy trigger capturing 'cwd' is automatically replaced on install().
  a.db.sql.exec("DROP TRIGGER sync_agent_conversations_insert; CREATE TRIGGER sync_agent_conversations_insert AFTER INSERT ON agent_conversations BEGIN SELECT 'cwd'; END;");
  install(a.db);
  const sql = a.db.get("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='sync_agent_conversations_insert'")!.sql as string;
  assert.equal(sql.includes("'cwd'"), false);
});

// ── 11. P2-13: FolderTransport.pull ignores .DS_Store / desktop.ini / subdirs ──
test("P2-13: FolderTransport.pull skips non-directory files like .DS_Store/desktop.ini and non-file entries", async (t) => {
  const dir = makeTemp("p2-13-");
  t.after(() => cleanup(dir));
  const writer = new FolderTransport(dir, "dev1");
  await writer.push([{ id: "dev1:100:0", ciphertext: "abc" }]);

  writeFileSync(join(dir, "events", ".DS_Store"), "junk");
  writeFileSync(join(dir, "events", "desktop.ini"), "[.ShellClassInfo]\n");
  writeFileSync(join(dir, "events", "dev1", ".DS_Store"), "junk");
  mkdirSync(join(dir, "events", "dev1", "not-a-file.json"));

  const reader = new FolderTransport(dir, "dev2");
  const pulled = await reader.pull("");
  assert.deepEqual(pulled.events, [{ id: "dev1:100:0", ciphertext: "abc" }]);
});

// ── 12. P2-14 & P3-10: notes-md.ts %% in code, URIError, backtick escaping ──
test("P2-14 & P3-10: notes-md preserves %% in code, handles malformed % URIs, and escapes backticks cleanly", () => {
  const md = [
    "Visible %%hidden comment%% text",
    "",
    "Inline `printf(\"%%s %%d\")` stays intact.",
    "",
    "```python",
    'fmt = "100%% ready %% keep"',
    "```",
    "",
    "~~~sql",
    "SELECT '%%literal%%';",
    "~~~",
    "",
    "Bad URI [percent](100%_notes.md) and ![pic](50%off.png)",
  ].join("\n");

  const doc = markdownToDoc(md, { media: (p) => `/media/${p}` });
  const plain = docText(doc);
  assert.equal(plain.includes("hidden comment"), false);
  assert.ok(plain.includes('printf("%%s %%d")'), "inline code %% preserved");
  assert.ok(plain.includes('fmt = "100%% ready %% keep"'), "backtick fenced code %% preserved");
  assert.ok(plain.includes("SELECT '%%literal%%';"), "tilde fenced code %% preserved");
  assert.ok(JSON.stringify(doc).includes("100%_notes"), "malformed % link decoded safely without URIError");
  assert.ok(JSON.stringify(doc).includes("/media/50%off.png"), "malformed % image decoded safely without URIError");

  // docToMarkdown inline code with backticks & fenced codeBlock with triple backticks round-trip cleanly.
  const backtickDoc = {
    type: "doc",
    content: [
      {
        type: "paragraph",
        content: [
          { type: "text", text: "use " },
          { type: "text", text: "`inner`", marks: [{ type: "code" }] },
          { type: "text", text: " and " },
          { type: "text", text: "a``b", marks: [{ type: "code" }] },
        ],
      },
      {
        type: "codeBlock",
        attrs: { language: "md" },
        content: [{ type: "text", text: "```js\nconsole.log(1)\n```" }],
      },
    ],
  };
  const exported = docToMarkdown(backtickDoc);
  assert.ok(exported.includes("`` `inner` ``"), `expected padded double-backtick span, got: ${exported}`);
  assert.ok(exported.includes("```a``b```"), `expected triple-backtick span, got: ${exported}`);
  assert.ok(exported.includes("````md\n```js\nconsole.log(1)\n```\n````"), `expected 4-backtick fence, got: ${exported}`);

  const roundTripped = markdownToDoc(exported);
  assert.equal(roundTripped.content?.[0].content?.[1].text, "`inner`");
  assert.equal(roundTripped.content?.[0].content?.[3].text, "a``b");
  assert.equal(roundTripped.content?.[1].type, "codeBlock");
  assert.equal(roundTripped.content?.[1].content?.[0].text, "```js\nconsole.log(1)\n```");
});

// ── 13. P2-15, P3-7, P3-23: Local Folders rename, synced move guard, out-of-root symlinks ──
test("P2-15, P3-7, P3-23: Folders rename keeps extension family, blocks nested synced moves, and hides escaping symlinks", async (t) => {
  const dir = makeTemp("p2-15-");
  const vault = join(dir, "Vault");
  const outside = join(dir, "Outside");
  mkdirSync(join(vault, "S1"), { recursive: true });
  mkdirSync(join(vault, "S2", "Sub"), { recursive: true });
  mkdirSync(join(vault, "Wrap", "S3"), { recursive: true });
  mkdirSync(join(vault, "dir.md"), { recursive: true });
  mkdirSync(outside, { recursive: true });
  writeFileSync(join(outside, "secret.md"), "secret");
  writeFileSync(join(vault, "inroot.md"), "inside");
  if (LINKS) {
    symlinkSync(outside, join(vault, "escape-dir"));
    symlinkSync(join(outside, "secret.md"), join(vault, "escape-file.md"));
    symlinkSync(join(vault, "inroot.md"), join(vault, "good-link.md"));
  }

  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    cleanup(dir);
  });
  syncFor(e).setup({ folder: join(dir, "sync-vault") });
  const f = e.folders.open(vault, { name: "Vault" });

  // P3-7: rename checks file type & matching extension family.
  const page = e.folders.create(fsId(f.id), { kind: "page", title: "Plan" });
  const pageRenamed = e.folders.rename(page.id, "notes.md");
  assert.equal(pageRenamed.local.name, "notes.md.etude");
  const mdFile = e.folders.create(fsId(f.id), { kind: "file", title: "doc.md", content: "hi" });
  const mdRenamed = e.folders.rename(mdFile.id, "other.etude");
  assert.equal(mdRenamed.local.name, "other.etude.md");
  const dirRenamed = e.folders.rename(fsId(f.id, "dir.md"), "plain-dir");
  assert.equal(dirRenamed.local.name, "plain-dir");
  assert.equal(dirRenamed.kind, "folder");

  // P3-23: children() skips escaping symlinks while keeping in-root symlinks and preserving security rejection on get().
  if (LINKS) {
    const names = e.folders.children(fsId(f.id)).map((c) => c.local.name);
    assert.equal(names.includes("escape-dir"), false, "escaping dir symlink hidden from tree");
    assert.equal(names.includes("escape-file.md"), false, "escaping file symlink hidden from tree");
    assert.equal(names.includes("good-link.md"), true, "in-root symlink stays visible");
    assert.throws(() => e.folders.get(fsId(f.id, "escape-file.md")), /leaves the folder/i);
  }

  // P2-15: beforeMove blocks moving a synced folder (or ancestor containing one) inside another synced folder.
  e.folderSync.mark("Vault/S1");
  e.folderSync.mark("Vault/S2");
  e.folderSync.mark("Vault/Wrap/S3");

  assert.throws(() => e.folders.move(fsId(f.id, "S1"), fsId(f.id, "S2")), (err: any) => err.status === 409);
  assert.throws(() => e.folders.move(fsId(f.id, "S1"), fsId(f.id, "S2/Sub")), (err: any) => err.status === 409);
  assert.throws(() => e.folders.move(fsId(f.id, "Wrap"), fsId(f.id, "S2")), (err: any) => err.status === 409);

  // Renaming S1 in place still works!
  const renamedSync = e.folders.rename(fsId(f.id, "S1"), "S1-Renamed");
  assert.equal(renamedSync.id, fsId(f.id, "S1-Renamed"));
});

// ── 14. P2-16: bringIntoNotebook deduplicates ancestor + descendant selections ──
test("P2-16: bringIntoNotebook ignores descendants inside selected directories in any order", async (t) => {
  const dir = makeTemp("p2-16-");
  const vault = join(dir, "Vault");
  mkdirSync(join(vault, "A", "Sub"), { recursive: true });
  writeFileSync(join(vault, "A", "one.md"), "one");
  writeFileSync(join(vault, "A", "Sub", "two.md"), "two");
  mkdirSync(join(vault, "B", "Sub"), { recursive: true });
  writeFileSync(join(vault, "B", "Sub", "three.md"), "three");

  const e = await Etude.open(join(dir, "etude.db"), { home: join(dir, "home") });
  t.after(() => {
    e.close();
    cleanup(dir);
  });
  const f = e.folders.open(vault, { name: "Vault" });

  // Ancestor before descendant
  const r1 = await bringIntoNotebook(e, [fsId(f.id, "A"), fsId(f.id, "A/one.md"), fsId(f.id, "A/Sub"), fsId(f.id, "A/Sub/two.md")], null);
  assert.equal(r1.moved.length, 4);
  assert.equal(r1.trashed.length, 1);
  assert.equal(r1.trashed[0].file, fsId(f.id, "A"));

  // Descendant before ancestor
  const r2 = await bringIntoNotebook(e, [fsId(f.id, "B/Sub/three.md"), fsId(f.id, "B/Sub"), fsId(f.id, "B")], null);
  assert.equal(r2.moved.length, 3);
  assert.equal(r2.trashed.length, 1);
  assert.equal(r2.trashed[0].file, fsId(f.id, "B"));
});

// ── 15. P2-17 & P3-9: Browser backup restore & VFS fixes ──
test("P2-17 & P3-9: backup-zip rejects traversal paths, restore drops sync triggers/tables, and VFS handles wx & reopen removals", async () => {
  // backup-zip path validation
  assert.equal(safeBackupMediaPath("a.png"), true);
  assert.equal(safeBackupMediaPath("anki/pic.png"), true);
  for (const bad of ["", ".", "..", "../home/.env", "a/../b.png", "./a.png", "a//b.png", "a\\b.png", "a/./b.png"]) {
    assert.equal(safeBackupMediaPath(bad), false, `should reject: ${bad}`);
  }
  const dbMagic = new TextEncoder().encode("SQLite format 3\u0000 rest");
  const parsed = readBackup(
    zipSync({
      "etude.db": dbMagic,
      "media/ok.png": new Uint8Array([1]),
      "media/../home/.env": new Uint8Array([2]),
      "media/./dot.png": new Uint8Array([3]),
      "media/a//empty.png": new Uint8Array([4]),
      "media/win\\slash.png": new Uint8Array([5]),
    }),
  );
  assert.deepEqual(Object.keys(parsed).sort(), ["etude.db", "media/ok.png"]);

  // Verify worker-core.ts drops all sync_* triggers and tables (and test the SQL on a real WASM DB!).
  const workerCoreSrc = readFileSync(new URL("../src/browser/worker-core.ts", import.meta.url), "utf8");
  assert.match(workerCoreSrc, /DROP TRIGGER IF EXISTS/);
  assert.match(workerCoreSrc, /DROP TABLE IF EXISTS/);
  const probe = await createWasmConnection();
  try {
    probe.exec("CREATE TABLE items (id TEXT PRIMARY KEY); CREATE TABLE cards (id INTEGER PRIMARY KEY);");
    probe.exec("CREATE TABLE sync_control (id INTEGER PRIMARY KEY); CREATE TABLE sync_outbox (seq INTEGER PRIMARY KEY, k TEXT);");
    probe.exec("CREATE TRIGGER sync_items_insert AFTER INSERT ON items BEGIN INSERT INTO sync_outbox(k) VALUES(NEW.id); END;");
    const triggers = (probe.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'sync_%'").all() as { name: string }[]).map((r) => r.name);
    const tables = (probe.prepare("SELECT name FROM sqlite_master WHERE type = 'table'").all() as { name: string }[]).map((r) => r.name);
    for (const tr of triggers) probe.exec(`DROP TRIGGER IF EXISTS "${tr}"`);
    for (const tb of tables) if (tb.startsWith("sync_")) probe.exec(`DROP TABLE IF EXISTS "${tb}"`);
    assert.equal((probe.prepare("SELECT count(*) n FROM sqlite_master WHERE name LIKE 'sync_%'").get() as any).n, 0);
    probe.exec("INSERT INTO items VALUES ('after-restore')");
  } finally {
    probe.close();
  }

  // VFS: writeFileSync wx on a pending file throws EEXIST without deleting pending; parent ENOENT preserves state.
  let net = 1;
  let failRemove = false;
  const notFound = () => Object.assign(new Error("not found"), { name: "NotFoundError" });
  const live = (made: number) => {
    if (made !== net) throw notFound();
  };
  const tree: any = { media: { "locked.png": "orig", "delete-me.png": "bye" } };
  const folder = (entries: any, made = net): any => ({
    kind: "directory",
    async *entries() {
      live(made);
      for (const [name, v] of Object.entries(entries)) yield [name, v && typeof v === "object" ? folder(v, made) : { kind: "file", name, entries, made }];
    },
    async getDirectoryHandle(name: string, o?: { create?: boolean }) {
      live(made);
      if (!(name in entries)) {
        if (!o?.create) throw notFound();
        entries[name] = {};
      }
      return folder(entries[name], made);
    },
    async getFileHandle(name: string, o?: { create?: boolean }) {
      live(made);
      if (!(name in entries) && !o?.create) throw notFound();
      return {
        kind: "file",
        name,
        entries,
        made,
        createWritable: async () => ({
          write: async (d: Uint8Array) => {
            live(made);
            entries[name] = new TextDecoder().decode(d);
          },
          close: async () => {},
        }),
      };
    },
    async removeEntry(name: string) {
      live(made);
      if (failRemove) throw new Error("permission denied");
      if (!(name in entries)) throw notFound();
      delete entries[name];
    },
  });
  let releaseGate!: () => void;
  const gate = new Promise<void>((r) => (releaseGate = r));
  await mountOpfs("/vfs-bughunt", {
    root: async () => folder(tree),
    later: (p) => p.startsWith("/vfs-bughunt/media/"),
    file: async (h: any) => {
      await gate;
      live(h.made);
      const txt = h.entries[h.name];
      return { size: txt.length, mtime: 10, read: () => new TextEncoder().encode(txt) };
    },
  });

  // While locked.png is still in `pending`, wx MUST throw EEXIST and keep it intact!
  assert.throws(() => vfsWrite("/vfs-bughunt/media/locked.png", "overwrite", { flag: "wx" }), (e: any) => e.code === "EEXIST");
  assert.equal(vfsExists("/vfs-bughunt/media/locked.png"), true);
  releaseGate();
  await allReady();
  assert.equal(vfsRead("/vfs-bughunt/media/locked.png", "utf8"), "orig");

  // Missing parent dir throws ENOENT.
  assert.throws(() => vfsWrite("/vfs-bughunt/no-such-dir/x.txt", "x"), (e: any) => e.code === "ENOENT");

  // Simulate WebKit restart (`net++`), then rmSync + flush -> MUST reopen mount root and delete from OPFS!
  net++;
  vfsRm("/vfs-bughunt/media/delete-me.png");
  await vfsFlush();
  assert.equal("delete-me.png" in tree.media, false, "OPFS entry removed after reopen");

  // Non-NotFoundError on removal rejects flush() instead of being silently swallowed, and retries on next flush!
  vfsMkdir("/vfs-bughunt/media", { recursive: true });
  vfsWrite("/vfs-bughunt/media/temp.png", "tmp");
  await vfsFlush();
  failRemove = true;
  vfsRm("/vfs-bughunt/media/temp.png");
  await assert.rejects(vfsFlush(), /permission denied/);
  failRemove = false;
  await vfsFlush();
  assert.equal("temp.png" in tree.media, false, "retried removal succeeded");

  // Genuine NotFoundError on removal (file created and removed before ever reaching OPFS) is cleanly ignored.
  vfsWrite("/vfs-bughunt/media/ephemeral.png", "never-flushed");
  vfsRm("/vfs-bughunt/media/ephemeral.png");
  await vfsFlush();
});

// ── 16. P2-18: Service worker offline precaching & safe deploys ──
test("P2-18: vite injects core precache assets into sw.js and sw.js avoids breaking active clients on deploy", async () => {
  const bundle: Record<string, any> = {
    "index.html": { type: "asset", source: "<html></html>" },
    "assets/index-aaa.js": {
      type: "chunk",
      isEntry: true,
      facadeModuleId: "/src/browser/index.html",
      imports: ["assets/shared-bbb.js"],
      viteMetadata: { importedCss: new Set(["assets/index-ccc.css"]), importedAssets: new Set() },
    },
    "assets/shared-bbb.js": { type: "chunk", isEntry: false, imports: [], viteMetadata: { importedCss: new Set(), importedAssets: new Set() } },
    "assets/main-ddd.js": {
      type: "chunk",
      isEntry: false,
      facadeModuleId: "/repo/web/src/main.tsx",
      imports: ["assets/shared-bbb.js"],
      viteMetadata: { importedCss: new Set(["assets/main-eee.css"]), importedAssets: new Set() },
    },
    "assets/lazy-heavy.js": { type: "chunk", isEntry: false, facadeModuleId: "/repo/web/src/pages/canvas.tsx", imports: [] },
    "assets/pt.js": { type: "chunk", facadeModuleId: "C:\\repo\\i18n\\locales\\pt-BR.json" },
    "assets/ja.js": { type: "chunk", facadeModuleId: "/repo/i18n/locales/ja.json" },
    "assets/worker-fff.js": { type: "asset", source: 'import("./worker-core-ggg.js");' },
    "assets/worker-core-ggg.js": { type: "asset", source: 'import "./sql-wasm-hhh.js";' },
    "assets/sql-wasm-hhh.js": { type: "asset", source: 'const w = "./sqlite3-iii.wasm";' },
    "assets/sqlite3-iii.wasm": { type: "asset", source: new Uint8Array([0, 97, 115, 109]) },
  };
  const precache = collectPrecacheAssets(bundle, "/app");
  assert.deepEqual(precache, [
    "/app/assets/index-aaa.js",
    "/app/assets/index-ccc.css",
    "/app/assets/main-ddd.js",
    "/app/assets/main-eee.css",
    "/app/assets/shared-bbb.js",
    "/app/assets/sql-wasm-hhh.js",
    "/app/assets/sqlite3-iii.wasm",
    "/app/assets/worker-core-ggg.js",
    "/app/assets/worker-fff.js",
  ]);
  assert.equal(precache.includes("/app/assets/lazy-heavy.js"), false);

  const template = readFileSync(new URL("../src/browser/sw.js", import.meta.url), "utf8");
  const rendered = renderServiceWorker(template, "/app", bundle);
  const changed = renderServiceWorker(template, "/app", { ...bundle, "index.html": { type: "asset", source: "updated page" } });
  assert.notEqual(changed.match(/const CACHE = .+/)?.[0], rendered.match(/const CACHE = .+/)?.[0]);
  assert.equal(rendered.includes("__ENTRY__"), false);
  assert.equal(rendered.includes("__BASE__"), false);
  assert.equal(rendered.includes("__BUILD__"), false);
  assert.equal(rendered.includes("/*__PRECACHE__*/"), false);

  // Execute the rendered SW in a VM sandbox to verify install, activate (with & without open clients), and fetch fallback.
  const store = new Map<string, Map<string, string | Response>>();
  store.set("etude-web-previous", new Map([["/app/assets/old-chunk.js", "old-js"]]));
  let skipWaitingCalled = false;
  let claimed = false;
  let openClients = [{ id: "tab-1" }];
  const listeners = new Map<string, (ev: any) => void>();
  const makeCache = (name: string) => {
    if (!store.has(name)) store.set(name, new Map());
    const map = store.get(name)!;
    return {
      async addAll(urls: (string | Request)[]) {
        for (const url of urls) {
          const u = typeof url === "string" ? url : new URL(url.url).pathname;
          map.set(u, new Response(`cached:${u}`, { headers: { "content-type": "text/javascript" } }));
        }
      },
      async match(req: any) {
        const key = typeof req === "string" ? req : new URL(req.url).pathname;
        return map.get(key) ?? undefined;
      },
      async put(req: any, res: any) {
        const key = typeof req === "string" ? req : new URL(req.url).pathname;
        map.set(key, res);
      },
    };
  };
  const swGlobal: any = {
    location: { origin: "https://etude.study", href: "https://etude.study/app/sw.js?lang=pt-BR" },
    fetch: async () => new Response('<script type="module" src="/app/assets/index-aaa.js"></script>'),
    Request,
    URL,
    Response,
    addEventListener(name: string, fn: (ev: any) => void) {
      listeners.set(name, fn);
    },
    skipWaiting() {
      skipWaitingCalled = true;
    },
    clients: {
      async matchAll() {
        return openClients;
      },
      async claim() {
        claimed = true;
      },
    },
    caches: {
      async open(name: string) {
        return makeCache(name);
      },
      async keys() {
        return [...store.keys()];
      },
      async delete(name: string) {
        return store.delete(name);
      },
      async match(req: any) {
        const key = typeof req === "string" ? req : new URL(req.url).pathname;
        for (const m of store.values()) if (m.has(key)) return m.get(key);
        return undefined;
      },
    },
  };
  swGlobal.self = swGlobal;
  vm.runInNewContext(rendered, swGlobal);

  // 1. Install precaches shell + core assets, without calling skipWaiting() mid-session.
  let waitP: Promise<any> = Promise.resolve();
  listeners.get("install")!({ waitUntil: (p: Promise<any>) => (waitP = p) });
  await waitP;
  assert.equal(skipWaitingCalled, false, "install must not skipWaiting automatically");
  const newCacheName = [...store.keys()].find((k) => k !== "etude-web-previous")!;
  const newCache = store.get(newCacheName)!;
  assert.ok(newCache.has("/app/assets/pt.js"), "keep the active translation, even on the very first visit");
  assert.ok(!newCache.has("/app/assets/ja.js"), "other languages remain lazy");
  assert.ok(newCache.has("/app/app.webmanifest"));
  assert.ok(newCache.has("/app/apple-touch-icon.png"));
  assert.ok(newCache.has("/app/icon-512.png"));
  for (const url of ["/app/", "/app/csp-boot.js", "/app/theme-boot.js", "/app/etude-logo-fold.js", ...precache]) {
    assert.ok(newCache.has(url), `expected precached URL: ${url}`);
  }

  // 2. Activate while an older client is still open preserves the previous cache!
  listeners.get("activate")!({ waitUntil: (p: Promise<any>) => (waitP = p) });
  await waitP;
  assert.ok(store.has("etude-web-previous"), "previous cache kept while clients are open");
  assert.equal(claimed, false);

  // 3. Built asset fetch falls back to previous cache for older hashed chunks.
  let fetchRes: Promise<any> | undefined;
  listeners.get("fetch")!({
    request: { method: "GET", url: "https://etude.study/app/assets/old-chunk.js", mode: "cors" },
    respondWith: (p: Promise<any>) => (fetchRes = p),
  });
  assert.equal(await fetchRes, "old-js");

  // 4. Activate with NO open clients cleans up old caches and claims.
  openClients = [];
  listeners.get("activate")!({ waitUntil: (p: Promise<any>) => (waitP = p) });
  await waitP;
  assert.equal(store.has("etude-web-previous"), false, "old cache purged when no clients remain");
  assert.equal(claimed, true);
});

// ── 17. P2-19: canvas-edit.ts bound arrow points override & frame moves ──
test("P2-19: canvas-edit detaches bindings when editing arrow points, sets label frameId, and moves labels & arrows with frame", () => {
  let s = emptyScene();
  const frame = addElement(s, "frame", { x: 0, y: 0, width: 400, height: 300, text: "Group" });
  s = frame.scene;
  const a = addElement(s, "rectangle", { x: 20, y: 20, width: 120, height: 60, text: "Inside", frame: frame.id });
  s = a.scene;
  const b = addElement(s, "rectangle", { x: 500, y: 20, width: 120, height: 60, text: "Outside" });
  s = b.scene;
  const ar = addElement(s, "arrow", { from: a.id, to: b.id, text: "connects" });
  s = ar.scene;

  // Bound label created inside frame inherits frameId.
  const aLabelBefore = s.elements.find((e) => e.id === a.label)! as any;
  assert.equal(aLabelBefore.frameId, frame.id);

  // Also add a legacy contained shape whose bound label lacks frameId to verify frame move handles both.
  const c = addElement(s, "rectangle", { x: 20, y: 120, width: 120, height: 60, text: "Legacy", frame: frame.id });
  s = c.scene;
  const cLabelBefore = s.elements.find((e) => e.id === c.label)! as any;
  const cLabelX0 = cLabelBefore.x;
  const cLabelY0 = cLabelBefore.y;
  cLabelBefore.frameId = null;

  const aLabelX0 = aLabelBefore.x;
  const aLabelY0 = aLabelBefore.y;
  const arBefore = structuredClone(s.elements.find((e) => e.id === ar.id)!) as any;

  // Move the frame by (+100, +50).
  s = editElement(s, frame.id, { dx: 100, dy: 50 }).scene;
  const aAfter = s.elements.find((e) => e.id === a.id)! as any;
  const aLabelAfter = s.elements.find((e) => e.id === a.label)! as any;
  const cLabelAfter = s.elements.find((e) => e.id === c.label)! as any;
  const arAfter = s.elements.find((e) => e.id === ar.id)! as any;

  assert.equal(aAfter.x, 120);
  assert.equal(aAfter.y, 70);
  assert.equal(aLabelAfter.x, aLabelX0 + 100, "framed label moved exactly once");
  assert.equal(aLabelAfter.y, aLabelY0 + 50, "framed label moved exactly once");
  assert.equal(cLabelAfter.x, cLabelX0 + 100, "legacy label without frameId still moved with frame");
  assert.equal(cLabelAfter.y, cLabelY0 + 50, "legacy label without frameId still moved with frame");
  assert.notDeepEqual([arAfter.x, arAfter.y], [arBefore.x, arBefore.y], "arrow bound to contained shape rerouted");
  assert.ok(arAfter.x > arBefore.x, "arrow start moved right with contained shape");

  // Editing bound arrow with explicit `points` (no from/to) detaches old bindings and honors points.
  s = editElement(s, ar.id, { points: [[0, 0], [50, 60], [100, 0]] }).scene;
  const arManual = s.elements.find((e) => e.id === ar.id)! as any;
  const aNow = s.elements.find((e) => e.id === a.id)! as any;
  const bNow = s.elements.find((e) => e.id === b.id)! as any;
  assert.equal(arManual.startBinding, null);
  assert.equal(arManual.endBinding, null);
  assert.deepEqual(arManual.points, [[0, 0], [50, 60], [100, 0]]);
  assert.equal(aNow.boundElements.some((be: any) => be.id === ar.id), false);
  assert.equal(bNow.boundElements.some((be: any) => be.id === ar.id), false);
});

// ── 18. P2-20: Browser startCore() rejects pending promises & closes streams on worker crash ──
test("P2-20: startCore handles worker.onerror and worker.onmessageerror without hanging requests", async (t) => {
  const prevWorker = (globalThis as any).Worker;
  const prevLocation = (globalThis as any).location;
  const prevBC = (globalThis as any).BroadcastChannel;
  const instances: any[] = [];
  class FakeWorker {
    onmessage: ((ev: any) => void) | null = null;
    onerror: ((ev: any) => void) | null = null;
    onmessageerror: ((ev: any) => void) | null = null;
    posted: any[] = [];
    constructor() {
      instances.push(this);
    }
    postMessage(msg: any) {
      this.posted.push(msg);
    }
    terminate() {}
  }
  (globalThis as any).Worker = FakeWorker;
  (globalThis as any).location = { href: "https://etude.study/app/" };
  (globalThis as any).BroadcastChannel = undefined;
  t.after(() => {
    (globalThis as any).Worker = prevWorker;
    (globalThis as any).location = prevLocation;
    (globalThis as any).BroadcastChannel = prevBC;
  });

  const clientModPath = "../src/browser/client.ts";
  const { startCore } = (await import(clientModPath)) as { startCore: (opts?: Record<string, unknown>) => any };

  // Case 1: worker.onerror rejects pending call, errors active stream, and rejects subsequent calls.
  const core1 = startCore();
  const pCall = core1.call("decks");
  const pStream = core1.fetch("/api/stream");
  await new Promise((r) => setTimeout(r, 10));
  const w1 = instances[0];
  const streamMsg = w1.posted.find((m: any) => m.http?.url?.endsWith("/api/stream"));
  assert.ok(streamMsg);
  w1.onmessage({ target: w1, data: { id: streamMsg.id, ok: true, value: { status: 200, headers: { "content-type": "text/event-stream" }, stream: true } } });
  const res = await pStream;
  const reader = res.body!.getReader();
  const pRead = reader.read();

  w1.onerror({ message: "WASM OOM" });
  await assert.rejects(pCall, /WASM OOM/);
  await assert.rejects(pRead, /WASM OOM/);
  await assert.rejects(core1.call("decks"), /WASM OOM/);

  // Case 2: worker.onmessageerror rejects pending requests and marks worker failed.
  const core2 = startCore();
  const pCall2 = core2.call("stats");
  await new Promise((r) => setTimeout(r, 10));
  const w2 = instances[1];
  w2.onmessageerror({});
  await assert.rejects(pCall2, /could not be deserialized/);
  await assert.rejects(core2.call("stats"), /could not be deserialized/);
});

// ── 19. P3-8: Mobile deep links support notes, calendar, agenda, course, start, home, plugin ──
test("P3-8: routeOf accepts notes, calendar, agenda, course, start, home, and plugin deep links", () => {
  for (const seg of ["notes", "calendar", "agenda", "course", "start", "home", "plugin"]) {
    assert.equal(routeOf(`etude://${seg}`), `/${seg}`);
    assert.equal(routeOf(`etude://${seg}/item-1?x=1`), `/${seg}/item-1?x=1`);
    assert.equal(routeOf(`https://etude.study/app/${seg}`), `/${seg}`);
    assert.equal(routeOf(`https://etude.study/app/${seg}/item-1?x=1`), `/${seg}/item-1?x=1`);
  }
  assert.equal(routeOf("etude://unknown/path?a=1"), "/?a=1");
  assert.equal(routeOf("https://other.example/app/notes"), null);
});
