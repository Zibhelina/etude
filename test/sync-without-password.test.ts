// Sync without a password: a vault whose key the server keeps opens on a new device after signing in, with no password.
// Adding a password makes it end-to-end (the server's copy goes in the same write); removing it hands the key back.
import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { AddressInfo } from "node:net";
import { Etude } from "../src/core/engine.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { run } from "../src/cli/run.ts";
import { AGENT_DENY } from "../src/core/agent.ts";
import "../src/cli/commands/index.ts";

/** Just enough of etude-cloud's vault for two devices: sign-in, keys (with the server slot), server key, events, blobs. */
function cloud(opts: { keepsKeys: boolean }) {
  const tokens = new Set<string>();
  let keys: Record<string, unknown> | null = null;
  let serverVk: string | null = null;
  let etag = 0;
  const events: { seq: number; id: string; device: string; ciphertext: string }[] = [];
  const blobs = new Map<string, Buffer>();
  const srv = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks);
    const url = new URL(req.url ?? "/", "http://x");
    const send = (status: number, data: unknown, headers: Record<string, string> = {}) => (res.writeHead(status, { "content-type": "application/json", ...headers }), res.end(JSON.stringify(data)));
    const err = (status: number, code: string) => send(status, { error: { code, message: code } });
    const auth = (req.headers.authorization ?? "").replace(/^Bearer /, "");
    const p = url.pathname;
    if (p === "/v1/server") return send(200, { billing: false, sync: { withoutPassword: opts.keepsKeys } });
    if (p === "/v1/auth/email/start") return send(200, { ok: true });
    if (p === "/v1/auth/email/verify") {
      const token = `etd_${tokens.size + 1}`;
      tokens.add(token);
      return send(200, { token, account: { id: "acc_1", email: "a@example.test" } });
    }
    if (!tokens.has(auth)) return err(401, "unauthorized");
    const body = raw.length && req.headers["content-type"]?.includes("json") ? JSON.parse(raw.toString()) : {};
    const ifMatch = req.headers["if-match"];
    const current = () => `"k${etag}"`;
    if (p === "/v1/vault") return send(200, { hasKeys: !!keys, mode: keys ? (keys.server ? "server" : "password") : null, usedBytes: 0 });
    if (p === "/v1/vault/keys" && req.method === "GET") return keys ? send(200, keys.server ? { ...keys, server: true } : keys, { etag: current() }) : err(404, "no_keys");
    if (p === "/v1/vault/keys" && req.method === "PUT") {
      if (keys && ifMatch !== current()) return err(412, "etag_mismatch");
      if (body.server) return err(422, "server_slot");
      const { server, ...slots } = body;
      if (server === null) serverVk = null;
      keys = serverVk ? { ...slots, server: { kept: true } } : slots;
      etag++;
      return send(200, { ok: true, etag: current() });
    }
    if (p === "/v1/vault/server-key" && req.method === "PUT") {
      if (!opts.keepsKeys) return err(503, "server_keys_off");
      if (keys && ifMatch !== current()) return err(keys && !ifMatch ? 428 : 412, "etag_mismatch");
      serverVk = body.vk;
      keys = { v: 1, server: { kept: true } };
      etag++;
      return send(200, { ok: true, etag: current() });
    }
    if (p === "/v1/vault/server-key" && req.method === "GET") return serverVk ? send(200, { vk: serverVk }) : err(404, "no_server_key");
    if (p === "/v1/sync/events" && req.method === "POST") {
      for (const e of body.events) if (!events.some((x) => x.id === e.id)) events.push({ seq: events.length + 1, id: e.id, device: auth, ciphertext: e.ciphertext });
      return send(200, { accepted: body.events.length, duplicates: 0, lastSeq: events.length });
    }
    if (p === "/v1/sync/events") {
      const after = Number(url.searchParams.get("after") ?? 0);
      const page = events.filter((e) => e.seq > after);
      return send(200, { events: page.map((e) => ({ ...e, at: new Date().toISOString() })), cursor: page.at(-1)?.seq ?? after, more: false });
    }
    if (p.startsWith("/v1/blobs/")) {
      const name = p.slice("/v1/blobs/".length);
      if (req.method === "PUT") return blobs.set(name, raw), send(201, { ok: true, hash: name });
      return blobs.has(name) ? (res.writeHead(200), res.end(blobs.get(name))) : err(404, "not_found");
    }
    return err(404, "not_found");
  });
  return {
    get keys() {
      return keys;
    },
    get serverVk() {
      return serverVk;
    },
    async start() {
      await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
      return `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
    },
    stop: () => new Promise<void>((r) => srv.close(() => r())),
  };
}

async function device(dir: string, name: string, url: string) {
  const e = await Etude.open(join(dir, `${name}.db`), { home: join(dir, name) });
  const s = syncFor(e);
  s.setup({ server: url });
  await s.signin("a@example.test");
  await s.verify("123456");
  return { e, s };
}

/** One cleanup per test: close every collection, stop the server, then remove the folder (Windows can't delete open files). */
function cleanup(t: { after(fn: () => Promise<void>): void }, dir: string, c: { stop(): Promise<void> }) {
  const open: Etude[] = [];
  t.after(async () => {
    for (const e of open) e.close();
    await c.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  return (e: Etude) => (open.push(e), e);
}

const pack = (deck: string) => ({ etude: "pack/1", name: deck, decks: [{ name: deck }], items: [{ id: `${deck}-1`, type: "basic", deck, fields: { front: "Q", back: "A" } }] });

test("no password: the first device starts Sync with none; a second one gets the key after signing in and the collection with it", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-nopw-"));
  const c = cloud({ keepsKeys: true });
  const url = await c.start();
  const track = cleanup(t, dir, c);
  const laptop = await device(dir, "laptop", url);
  track(laptop.e);
  assert.equal(laptop.s.status().passwordOptional, true);
  const first = await laptop.s.unlock({});
  assert.equal(first.recoveryKey, undefined, "no recovery key to keep");
  assert.equal(first.status.mode, "server");
  assert.ok(c.serverVk, "the server keeps the key");
  laptop.e.importPack(pack("Physics"));
  await laptop.s.now();

  const phone = await device(dir, "phone", url);
  track(phone.e);
  assert.equal((await phone.s.unlock({})).status.unlocked, true, "no password asked");
  await phone.s.now();
  assert.ok(phone.e.db.get("SELECT 1 FROM decks WHERE name = 'Physics'"), "the collection arrived");
});

test("adding a password makes the vault end-to-end; a new device then needs it; removing it hands the key back", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-protect-"));
  const c = cloud({ keepsKeys: true });
  const url = await c.start();
  const track = cleanup(t, dir, c);
  const laptop = await device(dir, "laptop", url);
  track(laptop.e);
  await laptop.s.unlock({});
  await assert.rejects(laptop.s.protect("short"), /at least 8 characters/);
  const protectedVault = await laptop.s.protect("correct horse battery");
  assert.match(protectedVault.recoveryKey, /\S{4}(-\S{4})+/, "a recovery key, shown once");
  assert.equal(protectedVault.status.mode, "password");
  assert.equal(c.serverVk, null, "the server's copy is gone");
  assert.ok(c.keys?.password && c.keys?.recovery && !c.keys?.server);

  const tablet = await device(dir, "tablet", url);
  track(tablet.e);
  await assert.rejects(tablet.s.unlock({}), /Sync password or recovery key/);
  assert.equal((await tablet.s.unlock({ password: "correct horse battery" })).status.unlocked, true);

  const back = await laptop.s.unprotect();
  assert.equal(back.status.mode, "server");
  assert.ok(c.serverVk && !c.keys?.password, "the server keeps the key again and the password no longer opens the vault");
  assert.ok(!c.keys?.recovery, "removing the password also removes its recovery slot");

  const protectedAgain = await laptop.s.protect("another secure password");
  assert.notEqual(protectedAgain.recoveryKey, protectedVault.recoveryKey);
  const replacement = await device(dir, "replacement", url);
  track(replacement.e);
  await assert.rejects(replacement.s.unlock({ recovery: protectedVault.recoveryKey }), /decryption failed/);
  assert.equal((await replacement.s.unlock({ recovery: protectedAgain.recoveryKey })).status.unlocked, true);
});

test("on a server that can't keep keys, a new vault still needs a password", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-needspw-"));
  const c = cloud({ keepsKeys: false });
  const url = await c.start();
  const track = cleanup(t, dir, c);
  const laptop = await device(dir, "laptop", url);
  track(laptop.e);
  assert.equal(laptop.s.status().passwordOptional, false);
  await assert.rejects(laptop.s.unlock({}), /needs a Sync password/);
  const made = await laptop.s.unlock({ password: "correct horse battery" });
  assert.equal(made.status.mode, "password");
  assert.ok(made.recoveryKey);
  await assert.rejects(laptop.s.unprotect(), /can't keep vault keys/);
});

test("CLI: `sync unlock` with no stdin starts without a password; `sync unprotect` needs --yes", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-cli-nopw-"));
  const c = cloud({ keepsKeys: true });
  const url = await c.start();
  t.after(async () => {
    await c.stop();
    rmSync(dir, { recursive: true, force: true });
  });
  const env = { ...process.env, ETUDE_HOME: join(dir, "home"), ETUDE_TELEMETRY: "0" };
  const cli = async (argv: string[], stdin = "") => {
    let out = "";
    let err = "";
    const code = await run(argv, { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s), stdin: () => stdin, isTTY: false, env });
    return { code, json: out ? JSON.parse(out) : null, err };
  };
  assert.equal((await cli(["sync", "setup", "--server", url])).code, 0);
  await cli(["sync", "signin", "--email", "a@example.test"]);
  await cli(["sync", "verify", "123456"]);
  const unlocked = await cli(["sync", "unlock"]);
  assert.equal(unlocked.code, 0, unlocked.err);
  assert.equal(unlocked.json.status.mode, "server");
  const pw = await cli(["sync", "protect"], "correct horse battery\n");
  assert.equal(pw.json.status.mode, "password");
  assert.ok(pw.json.recoveryKey);
  const refused = await cli(["sync", "unprotect"]);
  assert.notEqual(refused.code, 0, "removing the password asks for --yes");
  assert.equal((await cli(["sync", "unprotect", "--yes"])).json.status.mode, "server");
});

test("Etude's own Sync server always offers Sync without a password, even on a device set up before it did", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-default-keeps-"));
  const e = await Etude.open(join(dir, "a.db"), { home: join(dir, "a") });
  const other = await Etude.open(join(dir, "b.db"), { home: join(dir, "b") });
  t.after(() => (e.close(), other.close(), rmSync(dir, { recursive: true, force: true })));
  const s = syncFor(e);
  s.setup({ server: "https://sync.etude.study/" });
  assert.equal(s.status().passwordOptional, true);
  const o = syncFor(other);
  o.setup({ server: "https://sync.example.test" });
  assert.equal(o.status().passwordOptional, false, "another server says so itself, at setup");
});

test("the in-app assistant can't add, change or remove the Sync password", () => {
  assert.ok(AGENT_DENY.includes("sync protect") && AGENT_DENY.includes("sync unprotect") && AGENT_DENY.includes("sync password"));
});

test("changing the Sync password: the current one or the recovery key proves it; new devices need the new one, the recovery key keeps working", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-chpw-"));
  const c = cloud({ keepsKeys: false });
  const url = await c.start();
  const track = cleanup(t, dir, c);
  const laptop = await device(dir, "laptop", url);
  track(laptop.e);
  const made = await laptop.s.unlock({ password: "correct horse battery" });
  const recoveryKey = made.recoveryKey!;
  laptop.e.importPack(pack("Physics"));
  await laptop.s.now();
  const recoverySlot = JSON.stringify(c.keys?.recovery);

  await assert.rejects(laptop.s.changePassword({ current: "nope nope nope", password: "staple battery horse" }), /current Sync password is wrong/);
  await assert.rejects(laptop.s.changePassword({ current: "correct horse battery", password: "short" }), /at least 8 characters/);
  await assert.rejects(laptop.s.changePassword({ password: "staple battery horse" }), /current Sync password or the recovery key/);
  const changed = await laptop.s.changePassword({ current: "correct horse battery", password: "staple battery horse" });
  assert.equal(changed.status.mode, "password");
  assert.equal(JSON.stringify(c.keys?.recovery), recoverySlot, "the recovery key is the same");

  const tablet = await device(dir, "tablet", url);
  track(tablet.e);
  await assert.rejects(tablet.s.unlock({ password: "correct horse battery" }), "the old password no longer opens the vault");
  assert.equal((await tablet.s.unlock({ password: "staple battery horse" })).status.unlocked, true);
  await tablet.s.now();
  assert.ok(tablet.e.db.get("SELECT 1 FROM decks WHERE name = 'Physics'"), "the collection opens with the new password");

  await assert.rejects(tablet.s.changePassword({ recovery: "0000-0000", password: "another long one" }), /recovery key doesn't open this vault/);
  await tablet.s.changePassword({ recovery: recoveryKey, password: "another long one" });
  const phone = await device(dir, "phone", url);
  track(phone.e);
  assert.equal((await phone.s.unlock({ password: "another long one" })).status.unlocked, true, "forgot it: the recovery key sets a new one");
  await laptop.s.now();
  assert.equal(laptop.s.status().unlocked, true, "a device already unlocked keeps syncing");
});

test("changing the Sync password of a shared folder vault, and from the CLI", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-chpw-folder-"));
  // One cleanup: close the collection, then remove the folder (Windows can't delete open files).
  let other: Etude | null = null;
  t.after(() => {
    other?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  const env = { ...process.env, ETUDE_HOME: join(dir, "home"), ETUDE_TELEMETRY: "0" };
  const cli = async (argv: string[], stdin = "") => {
    let out = "";
    let err = "";
    const code = await run(argv, { stdout: (s: string) => (out += s), stderr: (s: string) => (err += s), stdin: () => stdin, isTTY: false, env });
    return { code, json: out ? JSON.parse(out) : null, err };
  };
  assert.equal((await cli(["sync", "setup", "--folder", join(dir, "shared")])).code, 0);
  const made = await cli(["sync", "unlock"], "correct horse battery\n");
  assert.equal(made.code, 0, made.err);
  assert.notEqual((await cli(["sync", "password"], "correct horse battery\n")).code, 0, "needs both lines");
  const changed = await cli(["sync", "password"], "correct horse battery\nstaple battery horse\n");
  assert.equal(changed.code, 0, changed.err);
  const viaRecovery = await cli(["sync", "password", "--recovery"], `${made.json.recoveryKey}\nanother long one\n`);
  assert.equal(viaRecovery.code, 0, viaRecovery.err);

  other = await Etude.open(join(dir, "other.db"), { home: join(dir, "other") });
  const s = syncFor(other);
  s.setup({ folder: join(dir, "shared") });
  await assert.rejects(s.unlock({ password: "staple battery horse" }));
  assert.equal((await s.unlock({ password: "another long one" })).status.unlocked, true);
});
