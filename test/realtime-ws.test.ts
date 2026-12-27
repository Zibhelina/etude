import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { createServer as createNetServer } from "node:net";
import { serve } from "@hono/node-server";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { attachRealtimeWs } from "../src/server/realtime.ts";
import { pushViewCommand, viewDir } from "../src/core/view-remote.ts";
import { agentFor } from "../src/core/agent.ts";

const ROOT = resolve(import.meta.dirname, "..");

async function freePort(): Promise<number> {
  return new Promise((resolvePort) => {
    const s = createNetServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => resolvePort(p));
    });
  });
}

async function startTestServer(
  t: test.TestContext,
  opts: { token?: string; withFakeAcp?: boolean } = {},
) {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-ws-"));
  const db = join(dir, "etude.db");
  const e = await Etude.open(db, { home: dir });
  if (opts.withFakeAcp) {
    e.updateSettings({
      ai: {
        ...e.settings().ai,
        assistantEnabled: true,
        agents: [{ id: "fake", name: "Fakey", command: process.execPath, args: [join(ROOT, "test/fixtures/fake-acp-agent.mjs")] }],
      },
    });
    e.addAgentProfile({ id: "p-fake", name: "Fakey", brain: { kind: "external", agent: "fake" } });
    e.setDefaultAgentProfile("p-fake");
  }
  const app = createApp(e, { token: opts.token, localOnly: true });
  const port = await freePort();
  const server = serve({ fetch: app.fetch, port, hostname: "127.0.0.1" });
  const detach = attachRealtimeWs(server, e, { token: opts.token, localOnly: true });
  t.after(async () => {
    detach();
    await new Promise<void>((r) => server.close(() => r()));
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { dir, db, e, port, base: `http://127.0.0.1:${port}`, wsBase: `ws://127.0.0.1:${port}` };
}

function nextMsg(ws: WebSocket, predicate: (msg: any) => boolean, timeoutMs = 6000): Promise<any> {
  return new Promise((resolveMsg, rejectMsg) => {
    const timer = setTimeout(() => {
      cleanup();
      rejectMsg(new Error("timed out waiting for WebSocket message"));
    }, timeoutMs);
    const onMessage = (ev: MessageEvent) => {
      try {
        const parsed = JSON.parse(String(ev.data));
        if (predicate(parsed)) {
          cleanup();
          resolveMsg(parsed);
        }
      } catch {}
    };
    const onClose = () => {
      cleanup();
      rejectMsg(new Error("WebSocket closed before matching message"));
    };
    const cleanup = () => {
      clearTimeout(timer);
      ws.removeEventListener("message", onMessage);
      ws.removeEventListener("close", onClose);
    };
    ws.addEventListener("message", onMessage);
    ws.addEventListener("close", onClose);
  });
}

async function openWs(url: string): Promise<WebSocket> {
  const ws = new WebSocket(url);
  await new Promise<void>((resolveOpen, rejectOpen) => {
    const onOpen = () => {
      cleanup();
      resolveOpen();
    };
    const onError = () => {
      cleanup();
      rejectOpen(new Error("WebSocket failed to open"));
    };
    const cleanup = () => {
      ws.removeEventListener("open", onOpen);
      ws.removeEventListener("error", onError);
    };
    ws.addEventListener("open", onOpen);
    ws.addEventListener("error", onError);
  });
  return ws;
}

/** Raw HTTP upgrade helper to assert exact status codes on rejected WS handshakes (Host/Origin/Token). */
async function rawUpgrade(port: number, path: string, headers: Record<string, string>): Promise<number> {
  const { createConnection } = await import("node:net");
  return new Promise((resolveStatus, rejectStatus) => {
    const sock = createConnection(port, "127.0.0.1", () => {
      const lines = [
        `GET ${path} HTTP/1.1`,
        `Host: ${headers.Host ?? `127.0.0.1:${port}`}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version: 13",
        ...Object.entries(headers)
          .filter(([k]) => k !== "Host")
          .map(([k, v]) => `${k}: ${v}`),
        "",
        "",
      ];
      sock.write(lines.join("\r\n"));
    });
    let raw = "";
    sock.on("data", (chunk) => {
      raw += chunk.toString("utf8");
      const m = /^HTTP\/1\.1 (\d{3})/.exec(raw);
      if (m) {
        sock.destroy();
        resolveStatus(Number(m[1]));
      }
    });
    sock.on("error", rejectStatus);
  });
}

test("WebSocket handshake enforces Host, Origin, and bearer token checks", async (t) => {
  const { port } = await startTestServer(t, { token: "secret-ws-token" });

  // Wrong path -> 404
  assert.equal(await rawUpgrade(port, "/api/other", { Authorization: "Bearer secret-ws-token" }), 404);
  // Foreign Host (DNS rebinding) -> 421
  assert.equal(await rawUpgrade(port, "/api/ws", { Host: "evil.example", Authorization: "Bearer secret-ws-token" }), 421);
  // Foreign Origin (CSWSH) -> 403
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: "https://evil.example", Authorization: "Bearer secret-ws-token" }), 403);
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: "null", Authorization: "Bearer secret-ws-token" }), 403);
  // Missing or wrong token -> 401
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: `http://127.0.0.1:${port}` }), 401);
  assert.equal(await rawUpgrade(port, "/api/ws?token=wrong", { Origin: `http://127.0.0.1:${port}` }), 401);
  // Valid token in query or header -> 101
  assert.equal(await rawUpgrade(port, "/api/ws?token=secret-ws-token", { Origin: `http://127.0.0.1:${port}` }), 101);
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: "capacitor://localhost", Authorization: "Bearer secret-ws-token" }), 101);
});

test("tokenless /api/ws rejects other loopback ports and requires exact Origin/Host match", async (t) => {
  const { port } = await startTestServer(t);

  // Another loopback port or mismatched loopback host -> 403
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: "http://localhost:5173" }), 403);
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: "http://127.0.0.1:5173" }), 403);
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: "http://[::1]:5173" }), 403);
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: `http://localhost:${port}` }), 403);
  // Exact same host+port origin -> 101
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: `http://127.0.0.1:${port}` }), 101);
  // Vite dev proxy preserves original Host header -> exact match succeeds
  assert.equal(await rawUpgrade(port, "/api/ws", { Host: "localhost:4611", Origin: "http://localhost:4611" }), 101);
  // Native Capacitor shell origin still allowed
  assert.equal(await rawUpgrade(port, "/api/ws", { Origin: "capacitor://localhost" }), 101);
});

test("multiplexed /api/ws delivers view commands, owner changes, and non-blocking wait=0 fallback", async (t) => {
  const { e, base, wsBase } = await startTestServer(t);
  const ws = await openWs(`${wsBase}/api/ws`);
  t.after(() => ws.close());

  const initP = nextMsg(ws, (m) => m.type === "view.init");
  ws.send(JSON.stringify({ type: "view.sub" }));
  const init = await initP;
  assert.equal(init.seq, 0);
  assert.equal(init.owner, null);

  // Changing owner over REST pushes immediately to subscribed WS clients.
  const ownerP = nextMsg(ws, (m) => m.type === "view.commands" && m.owner === "win-a");
  const ownerRes = await fetch(`${base}/api/view/owner`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ who: "win-a" }),
  });
  assert.equal(ownerRes.status, 200);
  const ownerMsg = await ownerP;
  assert.equal(ownerMsg.owner, "win-a");

  // Pushing a CLI view command delivers over WS quickly without any long-poll HTTP request.
  const cmdP = nextMsg(ws, (m) => m.type === "view.commands" && m.commands.length === 1);
  pushViewCommand(viewDir(e.home, e.path), { action: "go", route: "/stats" });
  const cmdMsg = await cmdP;
  assert.equal(cmdMsg.commands[0].action, "go");
  assert.equal(cmdMsg.commands[0].route, "/stats");

  // Non-blocking HTTP fallback (`wait=0`) returns immediately instead of holding a socket for 20 s.
  const t0 = Date.now();
  const pollRes = await fetch(`${base}/api/view/commands?after=${cmdMsg.seq}&wait=0`);
  const elapsed = Date.now() - t0;
  assert.equal(pollRes.status, 200);
  assert.ok(elapsed < 1000, `wait=0 should return immediately, took ${elapsed}ms`);
  const pollData = (await pollRes.json()) as { commands: unknown[]; owner: string };
  assert.equal(pollData.commands.length, 0);
  assert.equal(pollData.owner, "win-a");
});

test("POST /messages with async=true frees HTTP immediately and streams turn events + tasks over /api/ws", async (t) => {
  const { e, base, wsBase } = await startTestServer(t, { withFakeAcp: true });
  const agent = agentFor(e);
  const conv = agent.createConversation(null, "p-fake");

  const ws = await openWs(`${wsBase}/api/ws`);
  t.after(() => ws.close());

  // Subscribe to background tasks over WS (initial empty snapshot arrives immediately).
  const taskInitP = nextMsg(ws, (m) => m.type === "tasks" && m.convId === conv.id);
  ws.send(JSON.stringify({ type: "tasks.sub", convId: conv.id }));
  const taskInit = await taskInitP;
  assert.deepEqual(taskInit.tasks, []);

  // Batched fallback endpoint returns tasks map immediately.
  const batchRes = await fetch(`${base}/api/agent/tasks?ids=${encodeURIComponent(conv.id)}`);
  assert.equal(batchRes.status, 200);
  const batchJson = (await batchRes.json()) as { tasks: Record<string, unknown[]> };
  assert.deepEqual(batchJson.tasks[conv.id], []);

  // Start a turn with async=true: HTTP response returns immediately with turnId.
  const postRes = await fetch(`${base}/api/agent/conversations/${encodeURIComponent(conv.id)}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello", attachments: [], async: true }),
  });
  assert.equal(postRes.status, 200);
  const started = (await postRes.json()) as { turnId: string; conversation: { id: string }; userMessage: { id: number } };
  assert.ok(started.turnId);
  assert.equal(started.conversation.id, conv.id);

  // Subscribe to the turn over WS and collect events until turn.end.
  const events: { event: any; replay: boolean }[] = [];
  const doneP = new Promise<void>((resolveDone, rejectDone) => {
    const timer = setTimeout(() => rejectDone(new Error("timed out waiting for turn.end")), 10_000);
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.type === "turn.event" && m.turnId === started.turnId) {
        events.push({ event: m.event, replay: !!m.replay });
      } else if (m.type === "turn.end" && m.turnId === started.turnId) {
        clearTimeout(timer);
        resolveDone();
      }
    });
  });
  ws.send(JSON.stringify({ type: "turn.sub", turnId: started.turnId, fresh: true }));
  await doneP;

  // `fresh: true` suppresses duplicate `start` and delivers live events with replay=false.
  assert.ok(!events.some((x) => x.event.type === "start"), "fresh attach should not duplicate start");
  assert.ok(events.some((x) => x.event.type === "done"), "turn delivered done event");
  assert.ok(events.every((x) => x.replay === false), "fresh attach events keep replay=false");

  // Re-subscribing after completion replays from the 60s stream buffer and ends cleanly.
  const replayEvents: any[] = [];
  const replayDoneP = new Promise<void>((resolveDone, rejectDone) => {
    const timer = setTimeout(() => rejectDone(new Error("timed out waiting for replay turn.end")), 4000);
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.type === "turn.event" && m.turnId === started.turnId) replayEvents.push(m);
      else if (m.type === "turn.end" && m.turnId === started.turnId) {
        clearTimeout(timer);
        resolveDone();
      }
    });
  });
  ws.send(JSON.stringify({ type: "turn.sub", turnId: started.turnId, fresh: false }));
  await replayDoneP;
  assert.ok(replayEvents.some((m) => m.event.type === "done" && m.replay === true));

  // Unknown turn returns turn.missing immediately.
  const missingP = nextMsg(ws, (m) => m.type === "turn.missing" && m.turnId === "nope-123");
  ws.send(JSON.stringify({ type: "turn.sub", turnId: "nope-123" }));
  await missingP;
});

function encodeMaskedClientFrame(opcode: number, payload: Buffer): Buffer {
  const mask = Buffer.from([0x12, 0x34, 0x56, 0x78]);
  const len = payload.length;
  let hdr: Buffer;
  if (len < 126) {
    hdr = Buffer.from([0x80 | (opcode & 0x0f), 0x80 | len]);
  } else {
    hdr = Buffer.alloc(4);
    hdr[0] = 0x80 | (opcode & 0x0f);
    hdr[1] = 0x80 | 126;
    hdr.writeUInt16BE(len, 2);
  }
  const masked = Buffer.alloc(len);
  for (let i = 0; i < len; i++) masked[i] = payload[i] ^ mask[i & 3];
  return Buffer.concat([hdr, mask, masked]);
}

test("X-Forwarded-Host normalizes default :443/:80 ports and rejects untrusted forwarded hosts", async (t) => {
  const { port } = await startTestServer(t);

  // Tailscale HTTPS default port :443 normalized to match Origin without :443 -> 101
  assert.equal(
    await rawUpgrade(port, "/api/ws", {
      Origin: "https://mybox.tailnet.ts.net",
      "X-Forwarded-Host": "mybox.tailnet.ts.net:443",
    }),
    101,
  );
  // HTTP default port :80 normalized -> 101
  assert.equal(
    await rawUpgrade(port, "/api/ws", {
      Host: "mybox.tailnet.ts.net:80",
      Origin: "http://mybox.tailnet.ts.net",
    }),
    101,
  );
  // Untrusted X-Forwarded-Host on local server -> 403 (must not bypass hostAllowed)
  assert.equal(
    await rawUpgrade(port, "/api/ws", {
      Origin: "https://evil.example",
      "X-Forwarded-Host": "evil.example",
    }),
    403,
  );
  // Prepended spoofed entry before trusted proxy entry still validates rightmost entry
  assert.equal(
    await rawUpgrade(port, "/api/ws", {
      Origin: "https://evil.example",
      "X-Forwarded-Host": "evil.example, mybox.tailnet.ts.net:443",
    }),
    403,
  );
});

test("pipelined upgrade head frames are delivered and early close tears down cleanly", async (t) => {
  const { port } = await startTestServer(t);
  const { createConnection } = await import("node:net");

  // 1. Pipelined ping text frame arrives in the same write as the HTTP Upgrade -> server replies pong.
  const pongReceived = await new Promise<boolean>((resolveRes, rejectRes) => {
    const pingFrame = encodeMaskedClientFrame(0x1, Buffer.from(JSON.stringify({ type: "ping" }), "utf8"));
    const reqHead = Buffer.from(
      [
        "GET /api/ws HTTP/1.1",
        `Host: 127.0.0.1:${port}`,
        `Origin: http://127.0.0.1:${port}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version: 13",
        "",
        "",
      ].join("\r\n"),
      "utf8",
    );
    const sock = createConnection(port, "127.0.0.1", () => {
      sock.write(Buffer.concat([reqHead, pingFrame]));
    });
    let acc = Buffer.alloc(0);
    const timer = setTimeout(() => {
      sock.destroy();
      resolveRes(false);
    }, 3000);
    sock.on("data", (chunk) => {
      acc = Buffer.concat([acc, Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)]);
      if (acc.toString("utf8").includes('"pong"')) {
        clearTimeout(timer);
        sock.destroy();
        resolveRes(true);
      }
    });
    sock.on("error", (err) => {
      clearTimeout(timer);
      rejectRes(err);
    });
  });
  assert.ok(pongReceived, "pipelined head text frame must be processed after onConnection wires handlers");

  // 2. Pipelined Close frame in head triggers clean close without leaking.
  const closedCleanly = await new Promise<boolean>((resolveRes, rejectRes) => {
    const closePayload = Buffer.alloc(2);
    closePayload.writeUInt16BE(1000, 0);
    const closeFrame = encodeMaskedClientFrame(0x8, closePayload);
    const reqHead = Buffer.from(
      [
        "GET /api/ws HTTP/1.1",
        `Host: 127.0.0.1:${port}`,
        `Origin: http://127.0.0.1:${port}`,
        "Upgrade: websocket",
        "Connection: Upgrade",
        "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==",
        "Sec-WebSocket-Version: 13",
        "",
        "",
      ].join("\r\n"),
      "utf8",
    );
    const sock = createConnection(port, "127.0.0.1", () => {
      sock.write(Buffer.concat([reqHead, closeFrame]));
    });
    sock.resume();
    const timer = setTimeout(() => {
      sock.destroy();
      resolveRes(false);
    }, 3000);
    sock.on("end", () => {
      clearTimeout(timer);
      resolveRes(true);
    });
    sock.on("close", () => {
      clearTimeout(timer);
      resolveRes(true);
    });
    sock.on("error", (err) => {
      clearTimeout(timer);
      rejectRes(err);
    });
  });
  assert.ok(closedCleanly, "pipelined head Close frame must close cleanly");
});

test("dual turn.sub subscriptions with distinct subIds coexist without kicking each other", async (t) => {
  const { e, base, wsBase } = await startTestServer(t, { withFakeAcp: true });
  const agent = agentFor(e);
  const conv = agent.createConversation(null, "p-fake");
  const ws = await openWs(`${wsBase}/api/ws`);
  t.after(() => ws.close());

  const postRes = await fetch(`${base}/api/agent/conversations/${encodeURIComponent(conv.id)}/messages`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ text: "hello", attachments: [], async: true }),
  });
  assert.equal(postRes.status, 200);
  const { turnId } = (await postRes.json()) as { turnId: string };

  const gotA: string[] = [];
  const gotB: string[] = [];
  let endA = false;
  let endB = false;
  const bothDone = new Promise<void>((resolveDone, rejectDone) => {
    const timer = setTimeout(() => rejectDone(new Error("timed out waiting for dual turn.end")), 10_000);
    ws.addEventListener("message", (ev) => {
      const m = JSON.parse(String(ev.data));
      if (m.type === "turn.event" && m.subId === "sub-a") gotA.push(m.event.type);
      if (m.type === "turn.event" && m.subId === "sub-b") gotB.push(m.event.type);
      if (m.type === "turn.end" && m.subId === "sub-a") endA = true;
      if (m.type === "turn.end" && m.subId === "sub-b") endB = true;
      if (endA && endB) {
        clearTimeout(timer);
        resolveDone();
      }
    });
  });

  ws.send(JSON.stringify({ type: "turn.sub", turnId, subId: "sub-a", fresh: true }));
  ws.send(JSON.stringify({ type: "turn.sub", turnId, subId: "sub-b", fresh: false }));
  await bothDone;

  assert.ok(gotA.includes("done"), "sub-a received done");
  assert.ok(gotB.includes("done"), "sub-b received done");
});

test("graceful WS close flushes large payloads with close code 1001 and unblocks server.close quickly", async () => {
  const { createServer } = await import("node:http");
  const { attachWsServer } = await import("../src/server/ws.ts");
  const httpServer = createServer((_req, res) => res.end("ok"));
  const port = await freePort();
  await new Promise<void>((r) => httpServer.listen(port, "127.0.0.1", r));

  const big = "x".repeat(512 * 1024);
  let detach!: () => void;
  detach = attachWsServer(httpServer, {
    path: "/api/ws",
    onConnection: (conn) => {
      conn.send(big);
      conn.close(1001, "server closing");
    },
  });

  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws`);
  let receivedLen = 0;
  const closeInfo = await new Promise<{ code: number; reason: string; wasClean: boolean }>((resolveClose, rejectClose) => {
    const timer = setTimeout(() => rejectClose(new Error("timed out waiting for close")), 5000);
    ws.addEventListener("message", (ev) => {
      receivedLen += String(ev.data).length;
    });
    ws.addEventListener("close", (ev) => {
      clearTimeout(timer);
      resolveClose({ code: ev.code, reason: ev.reason, wasClean: ev.wasClean });
    });
  });
  assert.equal(receivedLen, big.length, "full 512 KB payload must flush before close");
  assert.equal(closeInfo.code, 1001);
  assert.equal(closeInfo.wasClean, true);

  const t0 = Date.now();
  detach();
  await new Promise<void>((r) => httpServer.close(() => r()));
  assert.ok(Date.now() - t0 < 500, "server.close after detach must finish immediately");
});

test("view owner expiry broadcasts owner=null over /api/ws", async (t) => {
  const { base, wsBase } = await startTestServer(t);
  const ws = await openWs(`${wsBase}/api/ws`);
  t.after(() => ws.close());

  const initP = nextMsg(ws, (m) => m.type === "view.init");
  ws.send(JSON.stringify({ type: "view.sub" }));
  await initP;

  const claimedP = nextMsg(ws, (m) => m.type === "view.commands" && m.owner === "win-expire");
  await fetch(`${base}/api/view/owner`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ who: "win-expire" }),
  });
  await claimedP;

  // Advance Date.now past the 60 s owner TTL without freezing real setInterval timers.
  const realNow = Date.now;
  Date.now = () => realNow() + 65_000;
  t.after(() => {
    Date.now = realNow;
  });

  const expiredP = nextMsg(ws, (m) => m.type === "view.commands" && m.owner === null);
  const expired = await expiredP;
  assert.equal(expired.owner, null);
});

