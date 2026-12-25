import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { createApp, isNativeAppOrigin } from "../src/server/app.ts";
import {
  clearRemoteAgent,
  clearRemoteAgentCooldown,
  handleRemoteHostAppState,
  isRemoteAgentCooldownActive,
  markRemoteAgentOffline,
  normalizeRemoteAgentUrl,
  probeRemoteAgent,
  REMOTE_AGENT_EVENT,
  REMOTE_AGENT_TOKEN_KEY,
  REMOTE_AGENT_URL_KEY,
  remoteAgentNow,
  saveRemoteAgent,
} from "../web/src/lib/remote-agent.ts";
import { etudeFetch, isAgentMetadataGet } from "../web/src/lib/transport.ts";

async function openTempCollection() {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-remote-agent-"));
  const etude = await Etude.open(join(dir, "etude.db"), { home: dir });
  return {
    etude,
    cleanup: () => {
      etude.close();
      rmSync(dir, { recursive: true, force: true });
    },
  };
}

function withFakeBrowserEnv(fn: (ctx: { storage: Map<string, string>; events: string[] }) => Promise<void> | void) {
  return async () => {
    const storage = new Map<string, string>();
    const events: string[] = [];
    const g = globalThis as Record<string, unknown>;
    const keys = ["localStorage", "window", "location", "fetch", "__etudeTransport"] as const;
    const saved = keys.map((k) => [k, Object.getOwnPropertyDescriptor(g, k)] as const);

    Object.defineProperty(g, "localStorage", {
      configurable: true,
      value: {
        getItem: (k: string) => storage.get(k) ?? null,
        setItem: (k: string, v: string) => void storage.set(k, v),
        removeItem: (k: string) => void storage.delete(k),
      },
    });
    Object.defineProperty(g, "window", {
      configurable: true,
      value: {
        dispatchEvent: (ev: Event) => {
          events.push(ev.type);
          return true;
        },
        addEventListener: () => {},
        removeEventListener: () => {},
      },
    });
    Object.defineProperty(g, "location", {
      configurable: true,
      value: { origin: "capacitor://localhost", href: "capacitor://localhost/ask", pathname: "/ask", search: "", hash: "" },
    });

    try {
      clearRemoteAgent();
      events.length = 0;
      await fn({ storage, events });
    } finally {
      clearRemoteAgent();
      for (const [k, d] of saved) {
        if (d) Object.defineProperty(g, k, d);
        else delete g[k];
      }
    }
  };
}

test("isNativeAppOrigin allows only exact Capacitor shell origins", () => {
  for (const ok of ["capacitor://localhost", "ionic://localhost", "https://localhost"]) {
    assert.equal(isNativeAppOrigin(ok), true, ok);
  }
  for (const bad of [
    "*",
    "",
    "null",
    "http://localhost",
    "http://localhost:4610",
    "https://localhost:4610",
    "capacitor://localhost/",
    "capacitor://localhost:8080",
    "https://localhost.evil.example",
    "https://evil.example",
    "ionic://other",
  ]) {
    assert.equal(isNativeAppOrigin(bad), false, bad);
  }
});

test("server CORS: preflight, GET, POST, SSE, and errors carry CORS for native origins; evil origins stay blocked", async (t) => {
  const { etude, cleanup } = await openTempCollection();
  t.after(cleanup);

  const app = createApp(etude);
  const host = "my-host.tailnet.ts.net:4610";

  // 1. Preflight OPTIONS for every allowed native origin
  for (const origin of ["capacitor://localhost", "ionic://localhost", "https://localhost"]) {
    const pre = await app.request("/api/agent/profiles", {
      method: "OPTIONS",
      headers: { host, origin },
    });
    assert.equal(pre.status, 204, origin);
    assert.equal(pre.headers.get("access-control-allow-origin"), origin);
    assert.equal(pre.headers.get("access-control-allow-methods"), "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    assert.equal(pre.headers.get("access-control-allow-headers"), "Authorization, Content-Type, X-Etude-Cluster-UI");
    assert.equal(pre.headers.get("access-control-max-age"), "600");
    assert.match(pre.headers.get("vary") ?? "", /\bOrigin\b/i);
  }

  // 2. GET /api/agent/profiles from native origin
  const origin = "capacitor://localhost";
  const getRes = await app.request("/api/agent/profiles", {
    method: "GET",
    headers: { host, origin },
  });
  assert.equal(getRes.status, 200);
  assert.equal(getRes.headers.get("access-control-allow-origin"), origin);
  assert.match(getRes.headers.get("vary") ?? "", /\bOrigin\b/i);
  const profilesJson = (await getRes.json()) as { profiles: unknown[] };
  assert.ok(Array.isArray(profilesJson.profiles));

  // 3. POST /api/agent/conversations from native origin
  const postRes = await app.request("/api/agent/conversations", {
    method: "POST",
    headers: { host, origin, "content-type": "application/json" },
    body: JSON.stringify({ model: null }),
  });
  assert.equal(postRes.status, 200);
  assert.equal(postRes.headers.get("access-control-allow-origin"), origin);
  assert.match(postRes.headers.get("vary") ?? "", /\bOrigin\b/i);
  const conv = (await postRes.json()) as { id: string };
  assert.ok(conv.id);

  // 4. Raw streaming SSE response carries CORS headers
  const sseRes = await app.request(`/api/agent/conversations/${conv.id}/tasks/events`, {
    method: "GET",
    headers: { host, origin },
  });
  assert.equal(sseRes.status, 200);
  assert.equal(sseRes.headers.get("access-control-allow-origin"), origin);
  assert.match(sseRes.headers.get("vary") ?? "", /\bOrigin\b/i);
  await sseRes.body?.cancel();

  // 5. Error responses (onError AgentError 404, unknown API 404) carry CORS headers
  const missingTurn = await app.request("/api/agent/turns/does-not-exist/events", {
    method: "GET",
    headers: { host, origin },
  });
  assert.equal(missingTurn.status, 404);
  assert.equal(missingTurn.headers.get("access-control-allow-origin"), origin);
  assert.match(missingTurn.headers.get("vary") ?? "", /\bOrigin\b/i);

  const missingRoute = await app.request("/api/does-not-exist", {
    method: "GET",
    headers: { host, origin },
  });
  assert.equal(missingRoute.status, 404);
  assert.equal(missingRoute.headers.get("access-control-allow-origin"), origin);

  // 6. Evil cross-origin write is blocked with 403 and gets NO CORS headers
  const evilPost = await app.request("/api/agent/conversations", {
    method: "POST",
    headers: { host, origin: "https://evil.example", "content-type": "application/json" },
    body: JSON.stringify({ model: null }),
  });
  assert.equal(evilPost.status, 403);
  assert.equal(evilPost.headers.get("access-control-allow-origin"), null);

  const evilGet = await app.request("/api/agent/profiles", {
    method: "GET",
    headers: { host, origin: "https://evil.example" },
  });
  assert.equal(evilGet.headers.get("access-control-allow-origin"), null);

  const evilOptions = await app.request("/api/agent/profiles", {
    method: "OPTIONS",
    headers: { host, origin: "https://evil.example" },
  });
  assert.notEqual(evilOptions.status, 204);
  assert.equal(evilOptions.headers.get("access-control-allow-origin"), null);
});

test("server CORS + token auth: OPTIONS preflight passes without token; 401 carries CORS for native origins", async (t) => {
  const { etude, cleanup } = await openTempCollection();
  t.after(cleanup);

  const app = createApp(etude, { token: "test-token-123" });
  const host = "my-host.tailnet.ts.net:4610";
  const origin = "ionic://localhost";

  // Preflight has no Authorization header and must succeed with 204
  const pre = await app.request("/api/agent/profiles", {
    method: "OPTIONS",
    headers: { host, origin },
  });
  assert.equal(pre.status, 204);
  assert.equal(pre.headers.get("access-control-allow-origin"), origin);

  // Unauthenticated GET returns 401 WITH CORS headers so the native app can read the 401 status
  const unauth = await app.request("/api/agent/profiles", {
    method: "GET",
    headers: { host, origin },
  });
  assert.equal(unauth.status, 401);
  assert.equal(unauth.headers.get("access-control-allow-origin"), origin);
  assert.match(unauth.headers.get("vary") ?? "", /\bOrigin\b/i);

  // Authenticated GET succeeds WITH CORS headers
  const authOk = await app.request("/api/agent/profiles", {
    method: "GET",
    headers: { host, origin, authorization: "Bearer test-token-123" },
  });
  assert.equal(authOk.status, 200);
  assert.equal(authOk.headers.get("access-control-allow-origin"), origin);

  // Unauthenticated evil origin returns 401 with NO CORS headers
  const evilUnauth = await app.request("/api/agent/profiles", {
    method: "GET",
    headers: { host, origin: "https://evil.example" },
  });
  assert.equal(evilUnauth.status, 401);
  assert.equal(evilUnauth.headers.get("access-control-allow-origin"), null);
});

test("normalizeRemoteAgentUrl validates schemes and strips trailing slashes", () => {
  assert.equal(normalizeRemoteAgentUrl("https://my-host.tailnet.ts.net:4610"), "https://my-host.tailnet.ts.net:4610");
  assert.equal(normalizeRemoteAgentUrl("  https://my-host.tailnet.ts.net:4610///  "), "https://my-host.tailnet.ts.net:4610");
  assert.equal(normalizeRemoteAgentUrl("http://127.0.0.1:4610/"), "http://127.0.0.1:4610");
  assert.equal(normalizeRemoteAgentUrl("https://my-host.tailnet.ts.net/etude/"), "https://my-host.tailnet.ts.net/etude");
  assert.equal(normalizeRemoteAgentUrl("https://my-host.tailnet.ts.net:4610/?token=abc#x"), "https://my-host.tailnet.ts.net:4610");

  for (const bad of ["", "   ", "my-host.tailnet.ts.net:4610", "ftp://my-host.example", "javascript:alert(1)", "file:///etc/passwd", "https://user:pass@my-host.example"]) {
    assert.equal(normalizeRemoteAgentUrl(bad), null, bad);
  }
});

test(
  "remote agent store: save, clear, probe (ok, 401, non-Etude, network, timeout) and cooldown",
  withFakeBrowserEnv(async ({ storage, events }) => {
    const g = globalThis as Record<string, unknown>;

    // Save persists device-only keys and emits REMOTE_AGENT_EVENT
    saveRemoteAgent("https://my-host.tailnet.ts.net:4610/", "tok-1", { connected: true, agentsCount: 3 });
    assert.equal(storage.get(REMOTE_AGENT_URL_KEY), "https://my-host.tailnet.ts.net:4610");
    assert.equal(storage.get(REMOTE_AGENT_TOKEN_KEY), "tok-1");
    assert.equal(remoteAgentNow().status, "connected");
    assert.equal(remoteAgentNow().agentsCount, 3);
    assert.ok(events.includes(REMOTE_AGENT_EVENT));

    // Probe success verifies Bearer header & profiles array
    let seenAuth: string | null = null;
    g.fetch = async (url: string, init?: RequestInit) => {
      assert.equal(url, "https://my-host.tailnet.ts.net:4610/api/agent/profiles");
      seenAuth = new Headers(init?.headers).get("Authorization");
      return new Response(JSON.stringify({ default: "minimi", profiles: [{ id: "minimi" }, { id: "agent-2" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const ok = await probeRemoteAgent();
    assert.equal(ok.ok, true);
    assert.equal(ok.agentsCount, 2);
    assert.equal(seenAuth, "Bearer tok-1");
    assert.equal(remoteAgentNow().status, "connected");
    assert.equal(remoteAgentNow().agentsCount, 2);

    // Probe 401 unauthorized
    g.fetch = async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    const unauth = await probeRemoteAgent();
    assert.equal(unauth.ok, false);
    assert.equal(unauth.unauthorized, true);
    assert.match(unauth.error ?? "", /unauthorized|token/i);
    assert.equal(remoteAgentNow().status, "offline");
    assert.equal(isRemoteAgentCooldownActive(), true);

    // Clear cooldown works
    clearRemoteAgentCooldown();
    assert.equal(isRemoteAgentCooldownActive(), false);

    // Probe non-Etude JSON
    g.fetch = async () => new Response(JSON.stringify({ hello: "world" }), { status: 200 });
    const nonEtude = await probeRemoteAgent("https://other.example", "");
    assert.equal(nonEtude.ok, false);
    assert.match(nonEtude.error ?? "", /Etude agent list/i);

    // Probe network failure
    g.fetch = async () => {
      throw new TypeError("Failed to fetch");
    };
    const netFail = await probeRemoteAgent();
    assert.equal(netFail.ok, false);
    assert.match(netFail.error ?? "", /Couldn't reach/i);

    // Probe timeout
    g.fetch = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
      });
    const timedOut = await probeRemoteAgent("https://my-host.tailnet.ts.net:4610", "tok-1", 20);
    assert.equal(timedOut.ok, false);
    assert.match(timedOut.error ?? "", /Timed out/i);

    // Clear removes localStorage keys and resets state
    clearRemoteAgent();
    assert.equal(storage.has(REMOTE_AGENT_URL_KEY), false);
    assert.equal(storage.has(REMOTE_AGENT_TOKEN_KEY), false);
    assert.equal(remoteAgentNow().status, "off");
    assert.equal(remoteAgentNow().url, null);
    assert.equal(isRemoteAgentCooldownActive(), false);
  }),
);

test(
  "hybrid transport routing: non-agent stays local, /api/agent/* routes remotely, offline falls back cleanly",
  withFakeBrowserEnv(async () => {
    const g = globalThis as Record<string, unknown>;
    const localCalls: string[] = [];
    const remoteCalls: { url: string; method: string; auth: string | null }[] = [];

    g.__etudeTransport = async (input: RequestInfo | URL, init?: RequestInit) => {
      localCalls.push(`${(init?.method ?? "GET").toUpperCase()} ${String(input)}`);
      return new Response(JSON.stringify({ source: "local", profiles: [] }), { status: 200 });
    };

    // Metadata GET classification checks
    assert.equal(isAgentMetadataGet("GET", "/api/agent/profiles"), true);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/conversations"), true);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/conversations/abc123"), true);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/conversations/search"), true);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/models"), true);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/controls"), false);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/turns/t1/events"), false);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/conversations/abc123/tasks/events"), false);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/conversations/abc123/shown"), false);
    assert.equal(isAgentMetadataGet("GET", "/api/agent/conversations/abc123/attachments/a1"), false);
    assert.equal(isAgentMetadataGet("POST", "/api/agent/conversations"), false);

    saveRemoteAgent("https://my-host.tailnet.ts.net:4610", "tok-abc", { connected: true });

    g.fetch = async (url: string, init?: RequestInit) => {
      remoteCalls.push({
        url,
        method: (init?.method ?? "GET").toUpperCase(),
        auth: new Headers(init?.headers).get("Authorization"),
      });
      return new Response(JSON.stringify({ source: "remote", profiles: [{ id: "minimi" }] }), { status: 200 });
    };

    // Non-agent API stays on local worker
    const decks = await (await etudeFetch("/api/decks")).json();
    assert.equal(decks.source, "local");
    assert.deepEqual(localCalls, ["GET /api/decks"]);
    assert.equal(remoteCalls.length, 0);

    // /api/agent/* routes to remote host with Bearer token
    const profs = await (await etudeFetch("/api/agent/profiles")).json();
    assert.equal(profs.source, "remote");
    assert.equal(remoteCalls.length, 1);
    assert.equal(remoteCalls[0].url, "https://my-host.tailnet.ts.net:4610/api/agent/profiles");
    assert.equal(remoteCalls[0].auth, "Bearer tok-abc");

    // Caller abort on metadata GET does NOT mark remote host offline
    const callerCtl = new AbortController();
    g.fetch = (_url: string, init?: RequestInit) =>
      new Promise<Response>((_res, rej) => {
        init?.signal?.addEventListener("abort", () => rej(new DOMException("Aborted", "AbortError")));
      });
    const abortedPromise = etudeFetch("/api/agent/conversations", { signal: callerCtl.signal });
    callerCtl.abort();
    await assert.rejects(abortedPromise);
    assert.equal(remoteAgentNow().status, "connected");
    assert.equal(isRemoteAgentCooldownActive(), false);

    // Network failure on metadata GET marks offline + starts cooldown + falls back to local
    g.fetch = async () => {
      throw new TypeError("Network down");
    };
    const fallbackProfs = await (await etudeFetch("/api/agent/profiles")).json();
    assert.equal(fallbackProfs.source, "local");
    assert.equal(remoteAgentNow().status, "offline");
    assert.equal(isRemoteAgentCooldownActive(), true);

    // While cooldown is active, offline cloud chats (POST /conversations, POST /messages) fall back to local immediately
    let remoteAttemptedDuringCooldown = false;
    g.fetch = async () => {
      remoteAttemptedDuringCooldown = true;
      throw new Error("should not hit remote during cooldown");
    };
    const localConv = await (await etudeFetch("/api/agent/conversations", { method: "POST", body: "{}" })).json();
    assert.equal(localConv.source, "local");
    const localMsg = await (await etudeFetch("/api/agent/conversations/c1/messages", { method: "POST", body: "{}" })).json();
    assert.equal(localMsg.source, "local");
    assert.equal(remoteAttemptedDuringCooldown, false);

    // When NOT in cooldown, a mutating send failing with network error marks offline and throws clear error
    clearRemoteAgentCooldown();
    g.fetch = async () => {
      throw new TypeError("Connection refused");
    };
    await assert.rejects(
      etudeFetch("/api/agent/conversations/c1/messages", { method: "POST", body: "{}" }),
      /Couldn't reach the remote agent host/i,
    );
    assert.equal(remoteAgentNow().status, "offline");
    assert.equal(isRemoteAgentCooldownActive(), true);

    // When NOT in cooldown, GET /api/agent/controls failing with network error falls back to local
    clearRemoteAgentCooldown();
    const localControls = await (await etudeFetch("/api/agent/controls?profile=minimi")).json();
    assert.equal(localControls.source, "local");
    assert.equal(remoteAgentNow().status, "offline");

    // 401 marks offline with auth error
    markRemoteAgentOffline("reset", { cooldown: false });
    clearRemoteAgentCooldown();
    g.fetch = async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    const after401 = await (await etudeFetch("/api/agent/profiles")).json();
    assert.equal(after401.source, "local");
    assert.equal(remoteAgentNow().status, "offline");
    assert.match(remoteAgentNow().error ?? "", /unauthorized|token/i);
  }),
);

test(
  "iOS WKWebView capacitor:// origin quirks: root-relative /api/agent/* routes cleanly without undefined GET body",
  withFakeBrowserEnv(async () => {
    const g = globalThis as Record<string, unknown>;
    Object.defineProperty(g, "location", {
      configurable: true,
      value: {
        href: "capacitor://localhost/settings#ai-remote-host",
        origin: "null",
        protocol: "capacitor:",
        host: "localhost",
        pathname: "/settings",
        search: "",
        hash: "#ai-remote-host",
      },
    });
    g.__etudeTransport = async () =>
      new Response(JSON.stringify({ source: "local" }), { status: 200, headers: { "Content-Type": "application/json" } });

    saveRemoteAgent("https://my-host.tailnet.ts.net:4610", "", { connected: true, agentsCount: 2 });

    let capturedInit: RequestInit | undefined;
    g.fetch = async (url: string, init?: RequestInit) => {
      assert.equal(url, "https://my-host.tailnet.ts.net:4610/api/agent/profiles");
      capturedInit = init;
      return new Response(
        JSON.stringify({ default: "agent-2", profiles: [{ id: "minimi", available: true }, { id: "agent-2", available: true }] }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    };

    const probe = await probeRemoteAgent();
    assert.equal(probe.ok, true);
    assert.equal(probe.profilesData?.default, "agent-2");
    assert.equal(probe.profilesData?.profiles.length, 2);

    const res = await etudeFetch("/api/agent/profiles", {
      method: "GET",
      headers: {},
      body: undefined,
      signal: undefined,
      keepalive: undefined,
    });
    const body = await res.json();
    assert.equal(body.default, "agent-2");
    assert.equal("body" in (capturedInit ?? {}), false);
    assert.equal("headers" in (capturedInit ?? {}), false);
    assert.equal("keepalive" in (capturedInit ?? {}), false);
  }),
);

test(
  "cluster-graph reads, SSE events, and X-Etude-Cluster-UI mutations route to remote host via etudeFetch",
  withFakeBrowserEnv(async () => {
    const g = globalThis as Record<string, unknown>;
    g.__etudeTransport = async () =>
      new Response(JSON.stringify({ hubConnected: false, nodes: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    saveRemoteAgent("https://my-host.tailnet.ts.net:10006", "secret-tok", { connected: true });

    const seen: { url: string; method: string; auth: string | null; ui: string | null }[] = [];
    g.fetch = async (url: string, init?: RequestInit) => {
      const headers = new Headers(init?.headers);
      seen.push({
        url,
        method: init?.method ?? "GET",
        auth: headers.get("Authorization"),
        ui: headers.get("X-Etude-Cluster-UI"),
      });
      if (url.endsWith("/events")) {
        const enc = new TextEncoder();
        const stream = new ReadableStream<Uint8Array>({
          start(ctl) {
            ctl.enqueue(enc.encode('event: graph\ndata: {"hubConnected":true,"nodes":[]}\n\n'));
            ctl.close();
          },
        });
        return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
      }
      return new Response(JSON.stringify({ hubConnected: true, nodes: [] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };

    const gRes = await etudeFetch("/api/agent/cluster-graph");
    assert.equal((await gRes.json()).hubConnected, true);

    const sseRes = await etudeFetch("/api/agent/cluster-graph/events", {
      method: "GET",
      headers: { Accept: "text/event-stream" },
    });
    assert.match(sseRes.headers.get("content-type") ?? "", /text\/event-stream/);
    assert.match(await sseRes.text(), /"hubConnected":true/);

    const steerRes = await etudeFetch("/api/agent/cluster-graph/rooms/demo/steer", {
      method: "POST",
      headers: { "Content-Type": "application/json", "X-Etude-Cluster-UI": "1" },
      body: JSON.stringify({ body: "hello" }),
    });
    assert.equal(steerRes.status, 200);

    assert.deepEqual(seen, [
      {
        url: "https://my-host.tailnet.ts.net:10006/api/agent/cluster-graph",
        method: "GET",
        auth: "Bearer secret-tok",
        ui: null,
      },
      {
        url: "https://my-host.tailnet.ts.net:10006/api/agent/cluster-graph/events",
        method: "GET",
        auth: "Bearer secret-tok",
        ui: null,
      },
      {
        url: "https://my-host.tailnet.ts.net:10006/api/agent/cluster-graph/rooms/demo/steer",
        method: "POST",
        auth: "Bearer secret-tok",
        ui: "1",
      },
    ]);
  }),
);

test(
  "mobile resilience: /api/agent/readiness is metadata GET, transient socket glitch retries once, background kill & folder poll don't trip offline, foreground auto-recovers",
  withFakeBrowserEnv(async () => {
    const g = globalThis as Record<string, unknown>;
    assert.equal(isAgentMetadataGet("GET", "/api/agent/readiness"), true);

    g.__etudeTransport = async () =>
      new Response(JSON.stringify({ source: "local", status: "unavailable" }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });

    saveRemoteAgent("https://my-host.tailnet.ts.net:10006", "tok-mob", { connected: true, agentsCount: 2 });

    // 1. Transient stale-socket error on metadata GET retries once and stays connected
    let readinessCalls = 0;
    g.fetch = async (url: string) => {
      if (url.includes("/api/agent/readiness")) {
        readinessCalls++;
        if (readinessCalls === 1) throw new TypeError("Load failed");
        return new Response(JSON.stringify({ status: "ready" }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response(JSON.stringify({ profiles: [{ id: "agent-2" }] }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    };
    const r = await (await etudeFetch("/api/agent/readiness?profile=agent-2")).json();
    assert.equal(r.status, "ready");
    assert.equal(readinessCalls, 2);
    assert.equal(remoteAgentNow().status, "connected");

    // 2. Backgrounded iOS socket abort does NOT mark remote host offline
    handleRemoteHostAppState(false);
    g.fetch = async () => {
      throw new TypeError("Load failed");
    };
    await assert.rejects(() => etudeFetch("/api/agent/turns/t1/events"));
    assert.equal(remoteAgentNow().status, "connected");
    assert.equal(isRemoteAgentCooldownActive(), false);
    handleRemoteHostAppState(true);

    // 3. Secondary folder poll failure falls back to local without poisoning remote agent host offline
    const folderRes = await (await etudeFetch("/api/folders/stamps")).json();
    assert.equal(folderRes.source, "local");
    assert.equal(remoteAgentNow().status, "connected");

    // 4. Foreground resume automatically re-probes when offline (unless unauthorized)
    markRemoteAgentOffline("Timed out reaching the remote host.", { cooldown: false });
    assert.equal(remoteAgentNow().status, "offline");
    let probeCalls = 0;
    g.fetch = async (url: string) => {
      if (url.endsWith("/api/agent/profiles")) {
        probeCalls++;
        return new Response(JSON.stringify({ default: "agent-2", profiles: [{ id: "agent-2", available: true }] }), {
          status: 200,
          headers: { "Content-Type": "application/json" },
        });
      }
      return new Response("{}", { status: 200 });
    };
    handleRemoteHostAppState(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(probeCalls, 1);
    assert.equal(remoteAgentNow().status, "connected");
    assert.equal(remoteAgentNow().agentsCount, 1);

    // 5. Unauthorized (401) is NOT auto-probed on foreground resume
    markRemoteAgentOffline("Unauthorized — check your access token.", { cooldown: false, unauthorized: true });
    assert.equal(remoteAgentNow().unauthorized, true);
    handleRemoteHostAppState(true);
    await new Promise((resolve) => setTimeout(resolve, 30));
    assert.equal(probeCalls, 1);
    assert.equal(remoteAgentNow().status, "offline");

    // 6. Dual foreground wake (appStateChange + visibilitychange) does NOT mask a real subsequent failure
    saveRemoteAgent("https://my-host.tailnet.ts.net:10006", "tok-mob", { connected: true });
    handleRemoteHostAppState(false);
    handleRemoteHostAppState(true);
    let dualFailCalls = 0;
    g.fetch = async () => {
      dualFailCalls++;
      // Second wake event fires while the request is already in flight
      if (dualFailCalls === 1) handleRemoteHostAppState(true);
      throw new TypeError("Load failed");
    };
    const dualFallback = await (await etudeFetch("/api/agent/readiness?profile=agent-2")).json();
    assert.equal(dualFallback.source, "local");
    assert.equal(remoteAgentNow().status, "offline");

    // 7. Non-fallback remote folder / fs-note 401 sets unauthorized=true
    saveRemoteAgent("https://my-host.tailnet.ts.net:10006", "tok-bad", { connected: true });
    g.fetch = async () => new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    const fsRes = await etudeFetch("/api/notes/fs%3Afolder1%2Fpage.md");
    assert.equal(fsRes.status, 401);
    assert.equal(remoteAgentNow().status, "offline");
    assert.equal(remoteAgentNow().unauthorized, true);

    // 8. probeRemoteAgent keeps active offline cooldown intact while probing until it succeeds
    saveRemoteAgent("https://my-host.tailnet.ts.net:10006", "tok-mob", { connected: true });
    markRemoteAgentOffline("down");
    assert.equal(isRemoteAgentCooldownActive(), true);
    let releaseProbe!: (r: Response) => void;
    g.fetch = () => new Promise<Response>((resolve) => { releaseProbe = resolve; });
    const pendingProbe = probeRemoteAgent(undefined, undefined, 2000, { silent: true });
    assert.equal(isRemoteAgentCooldownActive(), true);
    assert.equal(remoteAgentNow().status, "offline");
    releaseProbe(new Response(JSON.stringify({ default: "agent-2", profiles: [{ id: "agent-2" }] }), { status: 200 }));
    const resolvedProbe = await pendingProbe;
    assert.equal(resolvedProbe.ok, true);
    assert.equal(isRemoteAgentCooldownActive(), false);
    assert.equal(remoteAgentNow().status, "connected");

    // 9. Stale in-flight probe does NOT overwrite a newly saved remote host
    let finishStale!: () => void;
    g.fetch = () =>
      new Promise<Response>((_resolve, reject) => {
        finishStale = () => reject(new TypeError("Load failed"));
      });
    const staleProbe = probeRemoteAgent("https://my-host.tailnet.ts.net:10006", "tok-mob", 200);
    saveRemoteAgent("https://new-host.tailnet.ts.net:10006", "tok-new", { connected: true, agentsCount: 4 });
    finishStale();
    await staleProbe;
    assert.equal(remoteAgentNow().url, "https://new-host.tailnet.ts.net:10006");
    assert.equal(remoteAgentNow().status, "connected");
    assert.equal(remoteAgentNow().agentsCount, 4);
  }),
);
