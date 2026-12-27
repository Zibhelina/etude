import { test } from "node:test";
import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdtempSync, renameSync, rmSync, statSync, symlinkSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { serve } from "@hono/node-server";
import { choose, collectionPath, lastError, portUnusable, probeAt, probeLocal, samePath, usualPort } from "../desktop/find.ts";
import { parseShellEnv } from "../desktop/shell-env.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { handshakePath, removeServeHandshake, writeServeHandshake } from "../src/server/handshake.ts";

test("desktop: the collection is the one the CLI would open", () => {
  assert.equal(collectionPath({}), join(homedir(), ".etude", "etude.db"));
  assert.equal(collectionPath({ ETUDE_HOME: "/data/etude" }), resolve("/data/etude", "etude.db"));
  assert.equal(collectionPath({ ETUDE_HOME: "/data/etude", ETUDE_DB: "/elsewhere/x.db" }), resolve("/elsewhere/x.db"));
  assert.equal(usualPort({}), 4610);
  assert.equal(usualPort({ ETUDE_PORT: "4700" }), 4700);
});

test("desktop: an engine is reused only when it opens this same collection and passes handshake verification", () => {
  const mine = "/home/ana/.etude/etude.db";
  assert.deepEqual(choose({ kind: "etude", db: mine, version: "2.5.0", verified: true }, mine), { reuse: true });
  // Unverified local server claiming the same collection path must NOT be reused.
  assert.deepEqual(choose({ kind: "etude", db: mine, version: "2.5.0" }, mine), { reuse: false, port: "any" });
  assert.deepEqual(choose({ kind: "etude", db: mine, version: "2.5.0", verified: false }, mine), { reuse: false, port: "any" });
  // Another account's engine, or another collection: start our own beside it.
  assert.deepEqual(choose({ kind: "etude", db: "/home/bia/.etude/etude.db", version: "2.5.0", verified: true }, mine), { reuse: false, port: "any" });
  // Something else on the port, or an engine with a password (it answers 401).
  assert.deepEqual(choose({ kind: "other" }, mine), { reuse: false, port: "any" });
  assert.deepEqual(choose({ kind: "free" }, mine), { reuse: false, port: "usual" });
  assert.ok(samePath("/Users/Ana/.etude/etude.db", "/users/ana/.etude/etude.db", "darwin"));
  assert.ok(!samePath("/home/Ana/.etude/etude.db", "/home/ana/.etude/etude.db", "linux"));
});

test("desktop: the error page shows the engine's own error line", () => {
  const out = "node:internal/modules/package_json_reader:331\n  throw new ERR_MODULE_NOT_FOUND(packageName)\n        ^\n\nError [ERR_MODULE_NOT_FOUND]: Cannot find package 'hash-wasm'\n    at resolve (node:internal)\n\nNode.js v24.22.1\n";
  assert.equal(lastError(out), "Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'hash-wasm'");
  assert.equal(lastError("listening\n"), "listening");
  assert.equal(lastError(""), null);
});

test("desktop: a port Windows reserves gives the listen error, not a stack frame, and another port is tried", () => {
  // Issue #197: the engine's output when 4610 is in a Windows excluded port range.
  const out = `node:events:505
    throw er; // Unhandled 'error' event
    ^

Error: listen EACCES: permission denied 127.0.0.1:4610
    at Server.setupListenHandle [as _listen2] (node:net:2368:21)
    at listenInCluster (node:net:2499:12)
Emitted 'error' event on Server instance at:
    at emitErrorNT (node:net:2478:8)
    at process.processTicksAndRejections (node:internal/process/task_queues:90:21) {
  code: 'EACCES',
  errno: -4092,
  syscall: 'listen',
  address: '127.0.0.1',
  port: 4610
}

Node.js v24.22.1
`;
  const line = lastError(out);
  assert.equal(line, "Error: listen EACCES: permission denied 127.0.0.1:4610");
  assert.ok(portUnusable(line!));
  assert.ok(portUnusable("Error: listen EADDRINUSE: address already in use 127.0.0.1:4610"));
  assert.ok(!portUnusable("Error [ERR_MODULE_NOT_FOUND]: Cannot find package 'hash-wasm'"));
});

test("desktop: the login shell's environment is read between the marks, whatever the shell printed around it", () => {
  const env = { PATH: "/opt/homebrew/bin:/usr/bin", ETUDE_HOME: "/data/etude", ELECTRON_RUN_AS_NODE: "1", SHLVL: "2" };
  const got = parseShellEnv(`Welcome back!\n__ETUDE_ENV__${JSON.stringify(env)}__ETUDE_ENV__\nbye`);
  assert.deepEqual(got, { PATH: "/opt/homebrew/bin:/usr/bin", ETUDE_HOME: "/data/etude" });
  assert.equal(parseShellEnv("no marks here"), null);
  assert.equal(parseShellEnv("__ETUDE_ENV__{broken__ETUDE_ENV__"), null);
});

test("desktop: probeAt distinguishes timeout from free and healthy etude", async () => {
  const { createServer } = await import("node:http");
  let stall = false;
  const srv = createServer((req, res) => {
    if (stall) return;
    if (req.url === "/api/settings") {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ dbPath: "/tmp/test.db", version: "3.10.1" }));
    }
  });
  await new Promise<void>((r) => srv.listen(0, "127.0.0.1", r));
  const { port } = srv.address() as { port: number };
  try {
    const ok = await probeAt(`http://127.0.0.1:${port}`);
    assert.deepEqual(ok, { kind: "etude", db: "/tmp/test.db", version: "3.10.1" });
    stall = true;
    const timedOut = await probeAt(`http://127.0.0.1:${port}`, undefined, 50);
    assert.deepEqual(timedOut, { kind: "timeout" });
  } finally {
    srv.closeAllConnections?.();
    await new Promise<void>((r) => srv.close(() => r()));
  }
  const free = await probeAt(`http://127.0.0.1:${port}`);
  assert.deepEqual(free, { kind: "free" });
});

test("desktop: rogue local server spoofing dbPath without handshake proof is never reused", async (t) => {
  const { createServer } = await import("node:http");
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-rogue-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const collection = join(dir, "etude.db");

  let forgedProof: string | undefined;
  const rogue = createServer((req, res) => {
    if (req.url?.startsWith("/api/settings")) {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ dbPath: collection, version: "3.12.1", ...(forgedProof ? { engineProof: forgedProof } : {}) }));
    }
  });
  await new Promise<void>((r) => rogue.listen(0, "127.0.0.1", r));
  const { port } = rogue.address() as { port: number };
  t.after(async () => {
    rogue.closeAllConnections?.();
    await new Promise<void>((r) => rogue.close(() => r()));
  });

  // No handshake file on disk -> unverified -> NOT reused.
  const withoutFile = await probeLocal(port, collection);
  assert.deepEqual(withoutFile, { kind: "etude", db: collection, version: "3.12.1", verified: false });
  assert.deepEqual(choose(withoutFile, collection), { reuse: false, port: "any" });

  // Stale handshake file on disk + rogue server with forged proof -> unverified -> NOT reused.
  writeServeHandshake(collection, { pid: process.pid, port, dbPath: collection, secret: randomBytes(32).toString("hex") });
  forgedProof = "0".repeat(64);
  const withWrongProof = await probeLocal(port, collection);
  assert.deepEqual(withWrongProof, { kind: "etude", db: collection, version: "3.12.1", verified: false });
  assert.deepEqual(choose(withWrongProof, collection), { reuse: false, port: "any" });
});

test("desktop: genuine local server with mode-0600 handshake file is verified and reused", async (t) => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-genuine-"));
  const collection = join(dir, "etude.db");
  const e = await Etude.open(collection, { home: dir });
  const secret = randomBytes(32).toString("hex");
  const app = createApp(e, { localOnly: true, handshakeSecret: secret });
  const { server, port } = await new Promise<{ server: ReturnType<typeof serve>; port: number }>((resolveListen) => {
    const s = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" }, (info) => resolveListen({ server: s, port: info.port }));
  });
  t.after(async () => {
    removeServeHandshake(collection, secret);
    (server as { closeAllConnections?: () => void }).closeAllConnections?.();
    await new Promise<void>((r) => server.close(() => r()));
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });

  const file = writeServeHandshake(collection, { pid: process.pid, port, dbPath: collection, secret });
  assert.equal(file, handshakePath(collection));
  if (process.platform !== "win32") {
    assert.equal(statSync(file).mode & 0o777, 0o600);
  }

  // Genuine server passes challenge-response proof and is chosen for reuse.
  const found = await probeLocal(port, collection);
  assert.equal(found.kind, "etude");
  if (found.kind === "etude") {
    assert.equal(found.verified, true);
    assert.ok(samePath(found.db, collection));
  }
  assert.deepEqual(choose(found, collection), { reuse: true });

  // /api/settings never leaks the raw handshake secret.
  const settingsBody = await (await fetch(`http://127.0.0.1:${port}/api/settings?handshake=${"a".repeat(32)}`)).text();
  assert.ok(!settingsBody.includes(secret), "handshakeSecret must never be returned by /api/settings");

  // Overly permissive handshake file mode and symlinks are rejected on POSIX.
  if (process.platform !== "win32") {
    chmodSync(file, 0o644);
    const loose = await probeLocal(port, collection);
    assert.equal(loose.kind, "etude");
    if (loose.kind === "etude") assert.equal(loose.verified, false);
    assert.deepEqual(choose(loose, collection), { reuse: false, port: "any" });
    chmodSync(file, 0o600);

    const moved = join(dir, "real-handshake.json");
    renameSync(file, moved);
    symlinkSync(moved, file);
    const linked = await probeLocal(port, collection);
    assert.equal(linked.kind, "etude");
    if (linked.kind === "etude") assert.equal(linked.verified, false);
    assert.deepEqual(choose(linked, collection), { reuse: false, port: "any" });
    rmSync(file);
    renameSync(moved, file);
  }

  // Wrong port in handshake record is rejected.
  writeServeHandshake(collection, { pid: process.pid, port: port === 65535 ? 65534 : port + 1, dbPath: collection, secret });
  const wrongPort = await probeLocal(port, collection);
  assert.equal(wrongPort.kind, "etude");
  if (wrongPort.kind === "etude") assert.equal(wrongPort.verified, false);

  // removeServeHandshake only deletes when the secret matches.
  writeServeHandshake(collection, { pid: process.pid, port, dbPath: collection, secret });
  removeServeHandshake(collection, randomBytes(32).toString("hex"));
  assert.equal(existsSync(file), true);
  removeServeHandshake(collection, secret);
  assert.equal(existsSync(file), false);
});
