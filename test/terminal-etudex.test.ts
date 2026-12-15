import assert from "node:assert/strict";
import { EventEmitter, once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex } from "node:stream";
import { test, type TestContext } from "node:test";
import { build } from "vite";
import { createMcpTools } from "../src/cli/commands/mcp-tools.ts";
import { resolveCommand, run } from "../src/cli/run.ts";
import { deniedCommand } from "../src/core/agent-command-adapter.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { Etude } from "../src/core/engine.ts";
import { defaultDriver } from "../src/core/sql.ts";
import { createApp } from "../src/server/app.ts";
import { attachRealtimeWs } from "../src/server/realtime.ts";
import { TerminalHistory, terminals, type TerminalSession } from "../src/server/terminal.ts";
import web from "../web/vite.config.ts";

const host = "127.0.0.1:4610";
const origin = "http://" + host;
const wasm = defaultDriver() === "wasm";

async function fixture(t: TestContext, opts: { localOnly?: boolean; token?: string } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "etude-terminal-"));
  const home = process.env.HOME;
  process.env.HOME = dir;
  t.after(() => {
    if (home === undefined) delete process.env.HOME;
    else process.env.HOME = home;
  });
  const e = await Etude.open(join(dir, "test.db"), { home: dir });
  const app = createApp(e, opts);
  const server = new EventEmitter();
  const detach = attachRealtimeWs(server, e, opts);
  t.after(async () => {
    const pool = terminals(e);
    const closed = pool.list().map((s) => pool.get(s.id)!.closed);
    detach();
    e.close();
    await Promise.all(closed);
    rmSync(dir, { recursive: true, force: true });
  });
  function request(method = "GET", path = "sessions", data?: unknown, headers: Record<string, string> = {}) {
    return app.request(origin + "/api/terminal/" + path, {
      method, headers: { host, origin, "Content-Type": "application/json", ...headers }, body: JSON.stringify(data),
    });
  }
  async function create() {
    const res = await request("POST", "sessions", { cwd: dir, cols: 88, rows: 27 });
    assert.equal(res.status, 201);
    return (await res.json() as { session: TerminalSession }).session;
  }
  return { app, server, e, dir, request, create };
}

// Drive the production HTTP upgrade listener and the masked RFC 6455 frame parser without a TCP port.
function connect(server: EventEmitter, id: string, headers: Record<string, string> = {}) {
  const events = new EventEmitter();
  let status = 0, output = "", replay = "", exit: number | undefined;
  const socket = new Duplex({
    read() {},
    write(data: Buffer, _, done) {
      if (!status) status = Number(data.toString().split(" ")[1]);
      else if (data[0] === 0x81) {
        const offset = data[1] === 127 ? 10 : data[1] === 126 ? 4 : 2;
        const msg = JSON.parse(data.toString("utf8", offset));
        if (msg.type === "replay") replay = msg.data;
        if (msg.type === "data") output += msg.data;
        if (msg.type === "exit") exit = msg.code;
        events.emit("message");
      }
      done();
    },
  });
  server.emit("upgrade", {
    method: "GET", url: "/api/terminal/ws?id=" + id,
    headers: { host, origin, upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "AAAAAAAAAAAAAAAAAAAAAA==", ...headers },
  }, socket, Buffer.alloc(0));
  return {
    status, socket, replay,
    send(message: object) {
      const data = Buffer.from(JSON.stringify(message));
      assert.ok(data.length < 126);
      socket.emit("data", Buffer.concat([Buffer.from([0x81, 0x80 | data.length, 0, 0, 0, 0]), data]));
    },
    async wait(pattern: RegExp) {
      const signal = AbortSignal.timeout(8000);
      while (!pattern.test(output)) await once(events, "message", { signal });
      return output;
    },
    async exit() {
      const signal = AbortSignal.timeout(8000);
      while (exit === undefined) await once(events, "message", { signal });
      return exit;
    },
  };
}

test("Ask and MCP refuse terminal operations and PTY route names", async () => {
  const tools = await createMcpTools({ flags: {}, dbPath: ":memory:" });
  for (const verb of ["list", "new", "close"]) {
    const argv = ["terminal", verb];
    const response = await tools.dispatch("etude_run", { argv });
    assert.equal(response.isError, true);
    assert.match(response.text, /isn't available over MCP/);
    const cmd = resolveCommand(argv);
    assert.ok(cmd && deniedCommand(cmd.name));
    assert.ok(agentRefusal({ cmd, values: {}, named: {}, attachmentDir: tmpdir() }));
    assert.ok(mcpRefusal(cmd));
  }
  for (const name of ["terminal", "terminal create", "terminal input", "/api/terminal/ws", "/api/terminal/sessions"]) {
    const cmd = { name, summary: "" };
    assert.ok(agentRefusal({ cmd, values: {}, named: {}, attachmentDir: tmpdir() }));
    assert.ok(mcpRefusal(cmd));
  }
});

test("terminal history wraps on Unicode boundaries and retains only the final 128 KiB", () => {
  const history = new TerminalHistory();
  history.append("before" + "界".repeat(70_000));
  history.append("😀".repeat(2048) + "end");
  const replay = history.replay();
  assert.match(replay, /^界+😀+end$/u);
  assert.ok(Buffer.byteLength(replay) <= 131072 && Buffer.byteLength(replay) >= 131070);
});

test("remote listeners and WASM expose no shell routes", async (t) => {
  const { request, server } = await fixture(t, { localOnly: wasm });
  assert.equal((await request("GET", "available")).status, 404);
  assert.equal((await request()).status, 404);
  assert.equal((await request("POST", "sessions", {})).status, 404);
  assert.equal((await request("POST", "sessions/preview", {})).status, 404);
  assert.equal((await request("GET", "sessions/missing")).status, 404);
  assert.equal((await request("DELETE", "sessions/missing")).status, 404);
  assert.equal(connect(server, "missing").status, 404);
});

test("terminal CLI uses the local HTTP contract and cannot write through previews, Ask or MCP", async (t) => {
  const { app, dir } = await fixture(t, { token: "fixture" });
  const fetch = t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(new URL(url).origin, origin);
    const headers = new Headers(init.headers);
    headers.set("host", host);
    return app.request(url, { ...init, headers });
  });
  async function cli(args: string[], expected: number, opts = {}) {
    let out = "";
    const exit = await run(["terminal", ...args], {
      env: { ETUDE_TOKEN: "fixture", ETUDE_HOME: dir }, stdout: (s) => out += s, stderr: () => {}, stdin: () => "", isTTY: false,
    }, opts);
    assert.equal(exit, expected);
    return out ? JSON.parse(out) : undefined;
  }
  await cli(["new"], 2, { agent: true });
  await cli(["list"], 2, { mcp: true });
  await cli(["new", "--port", "0"], 4);
  assert.equal(fetch.mock.callCount(), 0);
  if (wasm) {
    await cli(["new"], 3);
    return;
  }
  await cli(["new", "--cols", "2"], 4);
  const args = ["new", "--cwd", dir, "--title", "Build"];
  const preview = await cli([...args, "--dry-run"], 0);
  assert.equal(preview.dryRun, true);
  assert.equal(preview.title, "Build");
  assert.deepEqual(await cli(["list"], 0), { sessions: [] });
  const { session } = await cli(args, 0);
  const close = ["close", session.id];
  await cli(close, 2);
  assert.deepEqual(await cli([...close, "--dry-run"], 0), { dryRun: true, session });
  assert.deepEqual(await cli([], 0), { sessions: [session] });
  assert.deepEqual(await cli([...close, "--yes"], 0), { ok: true });
  assert.deepEqual(await cli([], 0), { sessions: [] });
});

if (!wasm) {
  test("terminal HTTP and upgrades require a local Host, trusted Origin and the launch token", async (t) => {
    const { request, server } = await fixture(t, { token: "fixture" });
    assert.equal((await request()).status, 401);
    assert.equal(connect(server, "missing").status, 401);
    const auth = { authorization: "Bearer fixture" };
    assert.equal((await request("GET", "available", undefined, auth)).status, 200);
    assert.equal(connect(server, "missing", auth).status, 404);
    const desktop = { ...auth, origin: "app://etude" };
    assert.equal((await request("POST", "sessions/preview", {}, desktop)).status, 200);
    assert.equal(connect(server, "missing", desktop).status, 404);
    const denied: Record<string, string>[] = [{ origin: "null" }, { origin: "https://foreign.invalid" }, { origin: "http://localhost:9999" },
      { origin: "capacitor://localhost" }, { host: "foreign.invalid", origin: "http://foreign.invalid" }, { "x-forwarded-host": "foreign.invalid" }];
    for (const headers of denied) {
      const h = { ...auth, ...headers };
      for (const [method, path] of [["GET", "available"], ["GET", "sessions"], ["POST", "sessions"], ["POST", "sessions/preview"], ["GET", "sessions/missing"], ["DELETE", "sessions/missing"], ["OPTIONS", "sessions"]])
        assert.equal((await request(method, path, undefined, h)).status, 403);
      assert.equal(connect(server, "missing", h).status, 403);
    }
  });

  test("rejects invalid terminal sizes, titles and working directories without spawning", async (t) => {
    const { request, dir } = await fixture(t);
    assert.equal((await request("POST", "sessions", {}, { origin: "app://etude" })).status, 403);
    for (const body of [{ cols: 9 }, { cols: 501 }, { rows: 3 }, { rows: 201 }, { rows: 5.5 }, { cols: "80" },
      { rows: null }, { cwd: false }, { cwd: "" }, { cwd: "." }, { cwd: join(dir, "missing") }, { cwd: join(dir, "test.db") },
      { cwd: dir + "\0" }, { title: "bad\n" }, { title: 42 }])
      assert.equal((await request("POST", "sessions", body)).status, 400, JSON.stringify(body));
    assert.deepEqual(await (await request()).json(), { sessions: [] });
  });

  test("simultaneous opens reserve exactly 12 slots, then DELETE frees a slot", async (t) => {
    const { request, dir } = await fixture(t);
    const responses = await Promise.all(Array.from({ length: 13 }, () => request("POST", "sessions", { cwd: dir })));
    assert.equal(responses.filter((r) => r.status === 201).length, 12);
    assert.equal(responses.filter((r) => r.status === 429).length, 1);
    const { sessions } = await (await request()).json() as { sessions: TerminalSession[] };
    assert.equal(sessions.length, 12);
    const id = sessions[0].id;
    assert.equal((await request("DELETE", "sessions/" + id)).status, 200);
    assert.equal((await request("DELETE", "sessions/" + id)).status, 404);
    assert.equal((await request("POST", "sessions", { cwd: dir })).status, 201);
  });

  if (process.platform !== "win32") {
    test("real login PTY, UTF-8, resize, replay and DELETE reap the same shell", async (t) => {
      const { create, server, request, dir } = await fixture(t);
      const s = await create();
      assert.equal(s.cwd, dir);
      const ws = connect(server, s.id);
      assert.equal(ws.status, 101);
      ws.send({ type: "input", data: "echo hello; echo shellpid=$$; stty size\r" });
      const out = await ws.wait(/27 88\r?\n/);
      assert.ok(out.includes("hello\r\nshellpid="));
      const pid = Number(out.match(/shellpid=(\d+)/)?.[1]);
      assert.ok(pid > 0);
      process.kill(pid, 0);
      ws.send({ type: "resize", cols: 119, rows: 42 });
      ws.send({ type: "input", data: "echo 'é界'; stty size\r" });
      await ws.wait(/é界\r?\n42 119/);
      ws.socket.destroy();
      const resumed = connect(server, s.id);
      assert.match(resumed.replay, /é界\r?\n42 119/);
      resumed.send({ type: "input", data: "echo same=$$\r" });
      await resumed.wait(new RegExp("same=" + pid));
      const deleted = await request("DELETE", "sessions/" + s.id);
      assert.deepEqual(await deleted.json(), { ok: true });
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
      assert.equal(connect(server, s.id).status, 404);
    });

    test("server close reaps a shell even after invalid input closes its socket", async (t) => {
      const { create, server, e } = await fixture(t);
      const s = await create();
      const ws = connect(server, s.id);
      ws.send({ type: "input", data: "echo shellpid=$$\r" });
      const pid = Number((await ws.wait(/shellpid=\d+/)).match(/shellpid=(\d+)/)?.[1]);
      const session = terminals(e).get(s.id)!;
      ws.send({ type: "resize", rows: 0, cols: -3 });
      assert.ok(ws.socket.destroyed);
      assert.equal(session.info.rows, 27);
      server.emit("close");
      await session.closed;
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    });

    test("DELETE escalates when a login shell ignores the graceful shutdown signals", async (t) => {
      const { create, server, request } = await fixture(t);
      const { id } = await create();
      const ws = connect(server, id);
      ws.send({ type: "input", data: "trap '' HUP TERM; echo stubborn=$$; exec sleep 10\r" });
      const pid = Number((await ws.wait(/stubborn=\d+/)).match(/stubborn=(\d+)/)?.[1]);
      assert.ok(pid > 0);
      assert.equal((await request("DELETE", "sessions/" + id)).status, 200);
      assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
    });

    for (const natural of [true, false]) test(`${natural ? "shell exit" : "DELETE"} reaps background jobs before reporting closure`, async (t) => {
      const { create, server, request } = await fixture(t);
      const { id } = await create();
      const ws = connect(server, id);
      ws.send({ type: "input", data: "trap '' HUP TERM; sleep 30 & echo background=$!\r" });
      const pid = Number((await ws.wait(/background=\d+/)).match(/background=(\d+)/)?.[1]);
      assert.ok(pid > 0);
      try {
        process.kill(pid, 0);
        if (natural) {
          ws.send({ type: "input", data: "exit 7\r" });
          assert.equal(await ws.exit(), 7);
          assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
        }
        assert.equal((await request("DELETE", "sessions/" + id)).status, 200);
        assert.throws(() => process.kill(pid, 0), { code: "ESRCH" });
      } finally {
        try { process.kill(pid, "SIGKILL"); }
        catch (err) { assert.equal((err as NodeJS.ErrnoException).code, "ESRCH"); }
      }
    });

    test("exit status survives a reconnect", async (t) => {
      const { create, server } = await fixture(t);
      const { id } = await create();
      const ws = connect(server, id);
      ws.send({ type: "input", data: "exit 7\r" });
      assert.equal(await ws.exit(), 7);
      assert.equal(await connect(server, id).exit(), 7);
    });
  }
}

test("the Node web UI loads xterm only in the lazy terminal graph", async (t) => {
  const result = await build({ ...web, configFile: false, logLevel: "error", build: { ...web.build, write: false } });
  assert.ok(!Array.isArray(result) && "output" in result);
  const chunks = result.output.filter((c) => c.type === "chunk");
  const initial = new Set(chunks.filter((c) => c.isEntry));
  assert.ok(initial.size);
  for (const c of initial) for (const name of c.imports) {
    const dependency = chunks.find((other) => other.fileName === name);
    assert.ok(dependency, name);
    initial.add(dependency);
  }
  const terminal = chunks.filter((c) => c.moduleIds.some((id) => /[\\/]@xterm[\\/]|terminal-panel\.tsx/.test(id)));
  assert.ok(terminal.length);
  assert.ok(terminal.every((c) => !initial.has(c)));
  assert.ok(initial.size <= 15);
  t.diagnostic(`${initial.size} initial chunks, ${[...initial].reduce((n, c) => n + Buffer.byteLength(c.code), 0)} bytes, 0 initial xterm modules`);
});
