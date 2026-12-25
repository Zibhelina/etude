import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Hono } from "hono";
import { EtudeError } from "../src/core/errors.ts";
import { Etude } from "../src/core/engine.ts";
import type { BackgroundTask, Conversation } from "../src/core/agent-types.ts";
import { createApp } from "../src/server/app.ts";
import {
  classifyPermissionTier,
  isAgentHubEnabled,
  mergeClusterGraph,
  registerAgentHubRoutes,
  resolveHubToken,
  resolveHubUrl,
  snapshotHash,
  validateAgentHubRequest,
  validateHubParam,
  type AgentHubBridgeOptions,
  type ClusterGraphAgentLike,
  type ClusterGraphSnapshot,
} from "../src/server/routes-agent-hub.ts";

interface RecordedHubRequest {
  method: string;
  url: string;
  auth: string | undefined;
  body: unknown;
}

const UI_JSON_HEADERS = {
  "Content-Type": "application/json",
  "X-Etude-Cluster-UI": "1",
};

async function startMockHub(
  t: TestContext,
  handler: (req: RecordedHubRequest, rawReq: IncomingMessage, res: ServerResponse) => void,
) {
  const requests: RecordedHubRequest[] = [];
  const server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (chunk: Buffer) => chunks.push(chunk));
    req.on("end", () => {
      const rawBody = Buffer.concat(chunks).toString("utf8");
      let parsed: unknown = undefined;
      if (rawBody.trim()) {
        try {
          parsed = JSON.parse(rawBody);
        } catch {
          parsed = rawBody;
        }
      }
      const record: RecordedHubRequest = {
        method: req.method ?? "GET",
        url: req.url ?? "/",
        auth: req.headers.authorization,
        body: parsed,
      };
      requests.push(record);
      handler(record, req, res);
    });
  });

  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", () => resolve()));
  const { port } = server.address() as AddressInfo;
  t.after(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });
  return { url: `http://127.0.0.1:${port}`, requests };
}

function createBridgeApp(agent: ClusterGraphAgentLike, opts: AgentHubBridgeOptions = {}) {
  const app = new Hono();
  app.onError((err, c) => {
    if (err instanceof EtudeError) return c.json({ error: err.message }, err.status as 400);
    return c.json({ error: String(err?.message ?? err) }, 500);
  });
  registerAgentHubRoutes(app, agent, opts);
  return app;
}

function makeFakeAgent(opts: {
  conversations?: Conversation[];
  tasksByConv?: Record<string, BackgroundTask[]>;
  runningByConv?: Record<string, string | null>;
} = {}): ClusterGraphAgentLike {
  const conversations = opts.conversations ?? [];
  const tasksByConv = opts.tasksByConv ?? {};
  const runningByConv = opts.runningByConv ?? {};
  return {
    listConversations: () => conversations,
    backgroundTasks: (convId: string) => tasksByConv[convId] ?? [],
    runningTurn: (convId: string) => runningByConv[convId] ?? null,
    backgroundConversationIds: () => Object.keys(tasksByConv).filter((k) => (tasksByConv[k]?.length ?? 0) > 0),
  };
}

test("resolveHubUrl allows only loopback origins and rejects SSRF targets", () => {
  assert.equal(resolveHubUrl(undefined), "http://127.0.0.1:8785");
  assert.equal(resolveHubUrl(""), "http://127.0.0.1:8785");
  assert.equal(resolveHubUrl("http://127.0.0.1:9999/"), "http://127.0.0.1:9999");
  assert.equal(resolveHubUrl("http://localhost:8785"), "http://localhost:8785");
  assert.equal(resolveHubUrl("http://[::1]:8785"), "http://[::1]:8785");

  for (const bad of [
    "http://169.254.169.254/latest/meta-data",
    "https://example.com:8785",
    "http://localhost.example.com:8785",
    "http://0.0.0.0:8785",
    "http://127.0.0.2:8785",
    "http://user:pass@127.0.0.1:8785",
    "http://127.0.0.1:8785/extra",
    "http://127.0.0.1:8785?foo=bar",
    "file:///etc/passwd",
    "not-a-url",
  ]) {
    assert.equal(resolveHubUrl(bad), null, `expected rejection for ${bad}`);
  }
});

test("resolveHubToken requires explicit opt-in and respects localOnly before reading disk root.token", (t) => {
  const fakeHome = mkdtempSync(join(tmpdir(), "etude-hub-token-"));
  t.after(() => rmSync(fakeHome, { recursive: true, force: true }));

  const defaultDir = join(fakeHome, ".local", "share", "agent-hub");
  mkdirSync(defaultDir, { recursive: true });
  writeFileSync(join(defaultDir, "root.token"), "default-file-token\n", "utf8");

  const customFile = join(fakeHome, "custom.token");
  writeFileSync(customFile, "  custom-file-token  \n", "utf8");

  // Default install without opt-in NEVER auto-reads root.token on disk.
  assert.equal(isAgentHubEnabled({}), false);
  assert.equal(resolveHubToken({}, fakeHome), null);

  // Explicit opt-in unlocks default root.token when localOnly !== false.
  assert.equal(isAgentHubEnabled({ ETUDE_AGENT_HUB_ENABLED: "1" }), true);
  assert.equal(resolveHubToken({ ETUDE_AGENT_HUB_ENABLED: "1" }, fakeHome), "default-file-token");
  assert.equal(resolveHubToken({ ETUDE_AGENT_HUB_URL: "http://127.0.0.1:8785" }, fakeHome), "default-file-token");

  // Non-localOnly server (e.g. exposed on LAN) never loads root.token.
  assert.equal(isAgentHubEnabled({ ETUDE_AGENT_HUB_ENABLED: "1" }, { localOnly: false }), false);
  assert.equal(resolveHubToken({ ETUDE_AGENT_HUB_ENABLED: "1" }, fakeHome, { localOnly: false }), null);
  assert.equal(resolveHubToken({ ETUDE_AGENT_HUB_TOKEN: "direct" }, fakeHome, { localOnly: false }), null);

  // Explicit token file and direct token precedence.
  assert.equal(resolveHubToken({ ETUDE_AGENT_HUB_TOKEN_FILE: customFile }, fakeHome), "custom-file-token");
  assert.equal(
    resolveHubToken({ ETUDE_AGENT_HUB_TOKEN_FILE: join(fakeHome, "missing.token") }, fakeHome),
    null,
  );
  assert.equal(
    resolveHubToken(
      { ETUDE_AGENT_HUB_TOKEN: "direct-env-token", ETUDE_AGENT_HUB_TOKEN_FILE: customFile },
      fakeHome,
    ),
    "direct-env-token",
  );
});

test("agentHubGuard blocks cross-port localhost, cross-origin, forwarding headers, and missing UI header", async (t) => {
  const hub = await startMockHub(t, (req, _rawReq, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/v1/graph") {
      res.end(JSON.stringify({ nodes: [], rooms: [], edges: [], clusters: [] }));
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });

  const home = mkdtempSync(join(tmpdir(), "etude-cluster-guard-"));
  const etude = await Etude.open(join(home, "etude.db"), { home });
  const prevUrl = process.env.ETUDE_AGENT_HUB_URL;
  const prevToken = process.env.ETUDE_AGENT_HUB_TOKEN;
  process.env.ETUDE_AGENT_HUB_URL = hub.url;
  process.env.ETUDE_AGENT_HUB_TOKEN = "hub-guard-token";

  t.after(() => {
    if (prevUrl === undefined) delete process.env.ETUDE_AGENT_HUB_URL;
    else process.env.ETUDE_AGENT_HUB_URL = prevUrl;
    if (prevToken === undefined) delete process.env.ETUDE_AGENT_HUB_TOKEN;
    else process.env.ETUDE_AGENT_HUB_TOKEN = prevToken;
    etude.close();
    rmSync(home, { recursive: true, force: true });
  });

  const app = createApp(etude, { localOnly: true });

  // 1. Cross-port localhost website (localhost:3000 -> localhost:4610) rejected with 403 on GET & POST!
  const crossPortGet = await app.request("/api/agent/cluster-graph", {
    headers: { Host: "localhost:4610", Origin: "http://localhost:3000" },
  });
  assert.equal(crossPortGet.status, 403);

  const crossPortPost = await app.request("/api/agent/cluster-graph/rooms/sprint-1/steer", {
    method: "POST",
    headers: {
      Host: "localhost:4610",
      Origin: "http://localhost:3000",
      "Content-Type": "application/json",
      "X-Etude-Cluster-UI": "1",
    },
    body: JSON.stringify({ body: "hijack attempt" }),
  });
  assert.equal(crossPortPost.status, 403);

  // 2. Non-loopback host (e.g. Tailscale peer) and cross-site Sec-Fetch-Site rejected with 403.
  const remoteHost = await app.request("/api/agent/cluster-graph", {
    headers: { Host: "peer.example.ts.net:4610" },
  });
  assert.equal(remoteHost.status, 403);

  const crossSite = await app.request("/api/agent/cluster-graph", {
    headers: { Host: "localhost:4610", "Sec-Fetch-Site": "cross-site" },
  });
  assert.equal(crossSite.status, 403);

  // 3. Forwarding headers rejected unless ETUDE_ALLOW_PROXIED_AGENT_HUB=1.
  const proxiedDenied = await app.request("/api/agent/cluster-graph", {
    headers: { Host: "127.0.0.1:4610", "X-Forwarded-For": "203.0.113.10" },
  });
  assert.equal(proxiedDenied.status, 403);

  // 4. Mutating routes without X-Etude-Cluster-UI: 1 rejected with 403.
  for (const req of [
    { path: "/api/agent/cluster-graph/rooms/sprint-1/steer", method: "POST", body: { body: "hi" } },
    { path: "/api/agent/cluster-graph/agents/w-1/permissions", method: "PATCH", body: { grantCapabilities: ["room:read"] } },
    { path: "/api/agent/cluster-graph/tasks/t-1/control", method: "POST", body: { action: "halt" } },
  ]) {
    const missingUi = await app.request(req.path, {
      method: req.method,
      headers: {
        Host: "localhost:4610",
        Origin: "http://localhost:4610",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(req.body),
    });
    assert.equal(missingUi.status, 403, `expected 403 without UI header on ${req.path}`);
  }

  // 5. Mutating route with Host present but missing Origin rejected with 403.
  const missingOriginPost = await app.request("/api/agent/cluster-graph/rooms/sprint-1/steer", {
    method: "POST",
    headers: {
      Host: "localhost:4610",
      "Content-Type": "application/json",
      "X-Etude-Cluster-UI": "1",
    },
    body: JSON.stringify({ body: "no origin" }),
  });
  assert.equal(missingOriginPost.status, 403);

  // Zero upstream requests reached Agent Hub from any rejected request!
  assert.equal(hub.requests.length, 0);

  // 6. Exact same-origin localhost + X-Etude-Cluster-UI: 1 succeeds!
  const sameOriginOk = await app.request("/api/agent/cluster-graph/rooms/sprint-1/steer", {
    method: "POST",
    headers: {
      Host: "localhost:4610",
      Origin: "http://localhost:4610",
      "Sec-Fetch-Site": "same-origin",
      "Content-Type": "application/json",
      "X-Etude-Cluster-UI": "1",
    },
    body: JSON.stringify({ body: "legitimate steer" }),
  });
  assert.equal(sameOriginOk.status, 200);
  assert.equal(sameOriginOk.headers.get("cache-control"), "no-store");
  assert.equal(hub.requests.length, 1);

  // 7. Electron desktop origin (app://etude) works when server token is active, and fails without token.
  const tokenApp = createApp(etude, { token: "srv-token-123", localOnly: true });
  const desktopOk = await tokenApp.request("/api/agent/cluster-graph/rooms/sprint-1/steer", {
    method: "POST",
    headers: {
      Host: "127.0.0.1:4610",
      Origin: "app://etude",
      Authorization: "Bearer srv-token-123",
      "Content-Type": "application/json",
      "X-Etude-Cluster-UI": "1",
    },
    body: JSON.stringify({ body: "from desktop shell" }),
  });
  assert.equal(desktopOk.status, 200);

  const desktopNoToken = await app.request("/api/agent/cluster-graph", {
    headers: { Host: "127.0.0.1:4610", Origin: "app://etude" },
  });
  assert.equal(desktopNoToken.status, 403);

  // 8. Pure validator check for opted-in reverse proxy mode.
  const proxiedOk = validateAgentHubRequest(
    (k) =>
      ({
        host: "127.0.0.1:4610",
        "x-forwarded-host": "hub.example.test",
        "x-forwarded-proto": "https",
        origin: "https://hub.example.test",
        "sec-fetch-site": "same-origin",
        "x-etude-cluster-ui": "1",
      })[k.toLowerCase()],
    "POST",
    { env: { ETUDE_ALLOW_PROXIED_AGENT_HUB: "1" } },
  );
  assert.equal(proxiedOk.ok, true);
});

test("classifyPermissionTier maps all tiers accurately", () => {
  assert.equal(classifyPermissionTier(["*"], "root"), "root");
  assert.equal(classifyPermissionTier(["*", "room:read"], "audience"), "root");
  assert.equal(classifyPermissionTier(["room:read", "room:post"], "audience"), "blind-firewall");
  assert.equal(classifyPermissionTier(["room:read", "etude:write:notes"], "coder"), "elevated");
  assert.equal(classifyPermissionTier(["etude:write:*"], "designer"), "elevated");
  assert.equal(classifyPermissionTier(["team_memory:write"], "analyst"), "elevated");
  assert.equal(classifyPermissionTier(["media:image_generate"], "asset-maker"), "elevated");
  assert.equal(classifyPermissionTier(["room:read", "skills:write:coder"], "coder"), "role-skills");
  assert.equal(classifyPermissionTier(["room:read", "docs:read"], "researcher"), "view-only");
  assert.equal(classifyPermissionTier([], "subagent", { native: true }), "native");
});

test("offline graceful fallback works via full createApp(etude) when Agent Hub is unconfigured or down", async (t) => {
  const home = mkdtempSync(join(tmpdir(), "etude-cluster-offline-"));
  const etude = await Etude.open(join(home, "etude.db"), { home });

  // Bind then close an ephemeral loopback port to guarantee ECONNREFUSED without slow timeouts.
  const closedServer = createServer();
  await new Promise<void>((resolve) => closedServer.listen(0, "127.0.0.1", () => resolve()));
  const closedPort = (closedServer.address() as AddressInfo).port;
  await new Promise<void>((resolve) => closedServer.close(() => resolve()));

  const prevUrl = process.env.ETUDE_AGENT_HUB_URL;
  const prevToken = process.env.ETUDE_AGENT_HUB_TOKEN;
  const prevEnabled = process.env.ETUDE_AGENT_HUB_ENABLED;
  const prevFile = process.env.ETUDE_AGENT_HUB_TOKEN_FILE;
  delete process.env.ETUDE_AGENT_HUB_URL;
  delete process.env.ETUDE_AGENT_HUB_TOKEN;
  delete process.env.ETUDE_AGENT_HUB_ENABLED;
  delete process.env.ETUDE_AGENT_HUB_TOKEN_FILE;

  t.after(() => {
    if (prevUrl === undefined) delete process.env.ETUDE_AGENT_HUB_URL;
    else process.env.ETUDE_AGENT_HUB_URL = prevUrl;
    if (prevToken === undefined) delete process.env.ETUDE_AGENT_HUB_TOKEN;
    else process.env.ETUDE_AGENT_HUB_TOKEN = prevToken;
    if (prevEnabled === undefined) delete process.env.ETUDE_AGENT_HUB_ENABLED;
    else process.env.ETUDE_AGENT_HUB_ENABLED = prevEnabled;
    if (prevFile === undefined) delete process.env.ETUDE_AGENT_HUB_TOKEN_FILE;
    else process.env.ETUDE_AGENT_HUB_TOKEN_FILE = prevFile;
    etude.close();
    rmSync(home, { recursive: true, force: true });
  });

  const app = createApp(etude);

  // Without opt-in, returns native-only snapshot cleanly (hubConnected: false).
  const defaultRes = await app.request("/api/agent/cluster-graph");
  assert.equal(defaultRes.status, 200);
  assert.equal(defaultRes.headers.get("cache-control"), "no-store");
  assert.equal(((await defaultRes.json()) as ClusterGraphSnapshot).hubConnected, false);

  // Opted-in but daemon offline: returns hubConnected: false and 503 on proxy routes.
  process.env.ETUDE_AGENT_HUB_URL = `http://127.0.0.1:${closedPort}`;
  process.env.ETUDE_AGENT_HUB_TOKEN = "hub-test-offline-token";

  const res = await app.request("/api/agent/cluster-graph");
  assert.equal(res.status, 200);
  const snap = (await res.json()) as ClusterGraphSnapshot;
  assert.equal(snap.hubConnected, false);
  assert.deepEqual(snap.nodes, []);
  assert.deepEqual(snap.rooms, []);
  assert.deepEqual(snap.edges, []);
  assert.deepEqual(snap.clusters, []);
  assert.equal(snap.summary.totalNodes, 0);

  const roomRes = await app.request("/api/agent/cluster-graph/rooms/sprint-1");
  assert.equal(roomRes.status, 503);
  assert.equal((await roomRes.json()).code, "hub_unavailable");

  // Non-loopback URL never makes an outbound fetch and gracefully returns hubConnected: false.
  process.env.ETUDE_AGENT_HUB_URL = "https://remote.example.test:8785";
  const ssrfRes = await app.request("/api/agent/cluster-graph");
  assert.equal(ssrfRes.status, 200);
  assert.equal(((await ssrfRes.json()) as ClusterGraphSnapshot).hubConnected, false);
});

test("native Etude background tasks and active turns merge cleanly into cluster graph", () => {
  const nowMs = Date.parse("2026-12-24T12:00:30.000Z");
  const taskStartMs = Date.parse("2026-12-24T12:00:00.000Z");

  const agent = makeFakeAgent({
    conversations: [
      {
        id: "conv-active",
        title: "Refactor sync module",
        autoTitle: false,
        model: "agent:claude-code",
        created: "2026-12-24T11:55:00.000Z",
        updated: "2026-12-24T12:00:10.000Z",
        profile: "coder",
      },
      {
        id: "conv-stream",
        title: "",
        autoTitle: true,
        model: "openai:gpt-5",
        created: "2026-12-24T12:00:20.000Z",
        updated: "2026-12-24T12:00:20.000Z",
        profile: "minimi",
      },
      {
        id: "conv-idle",
        title: "Old finished chat",
        autoTitle: false,
        model: "openai:gpt-5",
        created: "2026-12-20T09:00:00.000Z",
        updated: "2026-12-20T09:05:00.000Z",
        profile: "minimi",
      },
    ],
    tasksByConv: {
      "conv-active": [
        { id: "bg-1", name: "run_tests", title: "Run integration suite", kind: "worker", startedAt: taskStartMs },
        { id: "bg-2", name: "lint", title: "Check strict types", startedAt: taskStartMs + 5000 },
      ],
    },
    runningByConv: {
      "conv-stream": "turn-99",
    },
  });

  const snap = mergeClusterGraph(null, false, agent, nowMs);
  assert.equal(snap.hubConnected, false);
  assert.equal(snap.nodes.length, 4);
  assert.equal(snap.clusters.length, 2);
  assert.equal(snap.summary.running, 4);

  const coord = snap.nodes.find((n) => n.id === "chat:conv-active");
  assert.ok(coord);
  assert.equal(coord.nodeType, "coordinator");
  assert.equal(coord.displayName, "Refactor sync module");
  assert.equal(coord.conversationId, "conv-active");
  assert.equal(coord.harness, "claude-code");
  assert.equal(coord.permissionTier, "native");

  const sub1 = snap.nodes.find((n) => n.id === "task:conv-active:bg-1");
  assert.ok(sub1);
  assert.equal(sub1.nodeType, "subagent");
  assert.equal(sub1.parentId, "chat:conv-active");
  assert.equal(sub1.elapsedSeconds, 30);
  assert.equal(sub1.task?.taskId, "bg-1");
  assert.equal(sub1.task?.canHalt, false);

  const edge1 = snap.edges.find((e) => e.from === "chat:conv-active" && e.to === "task:conv-active:bg-1");
  assert.ok(edge1);
  assert.equal(edge1.kind, "spawned_by");

  const streamCoord = snap.nodes.find((n) => n.id === "chat:conv-stream");
  assert.ok(streamCoord);
  assert.equal(streamCoord.displayName, "Agent chat");
  assert.equal(streamCoord.model, "openai:gpt-5");
});

test("live Agent Hub managed_task schema, model fallback, spawned_by normalization, and deduplication work cleanly", async (t) => {
  const nowMs = Date.parse("2026-12-24T12:10:00.000Z");
  const hubGraphPayload = {
    generated_at: "2026-12-24T12:10:00.000Z",
    clusters: [{ cluster_id: "sprint-ui", label: "UI Cluster Sprint" }],
    rooms: [
      {
        slug: "sprint-ui",
        title: "UI Sprint Room",
        topic: "Coordinate frontend and backend",
        visibility: "etude-team",
        status: "active",
        etude_note_id: "note-101",
        message_count: 14,
        artifact_count: 3,
        member_count: 4,
      },
      {
        slug: "review-blind-1",
        title: "Blind QA Room",
        topic: "Independent cold check",
        visibility: "private",
        status: "active",
        etude_note_id: "",
        message_count: 2,
        artifact_count: 1,
        member_count: 1,
      },
    ],
    nodes: [
      {
        id: "agy-conv-linked",
        node_type: "session",
        display_name: "agy-conv-linked",
        role: "root",
        harness: "antigravity",
        model: "gemini-pro",
        team: "all",
        status: "active",
        run_state: "running",
        activity: "Orchestrating cluster",
        capabilities: ["*"],
        rooms: ["sprint-ui"],
        parent_id: "",
        cluster_id: "sprint-ui",
        started_at: "2026-12-24T12:00:00.000Z",
        finished_at: "",
        last_seen_at: "2026-12-24T12:09:58.000Z",
        elapsed_seconds: 600,
        message_count: 6,
        managed_task: null,
      },
      {
        // Real Agent Hub daemon emits `managed_task` (with `model` inside it) rather than `task`!
        id: "worker-api",
        node_type: "agent",
        display_name: "API Engineer",
        role: "coder",
        harness: "claude-code",
        team: "etude",
        status: "active",
        run_state: "waiting",
        activity: "Waiting for schema review",
        capabilities: ["room:read", "room:post", "etude:write:notes"],
        rooms: ["sprint-ui"],
        parent_id: "agy-conv-linked",
        cluster_id: "sprint-ui",
        started_at: "2026-12-24T12:01:00.000Z",
        finished_at: "",
        last_seen_at: null,
        elapsed_seconds: 540,
        message_count: 4,
        managed_task: {
          task_id: "task-shared-1",
          attempt: 2,
          max_retries: 3,
          verify_status: "passed",
          exit_code: 0,
          summary: "Implemented cluster graph bridge",
          error: "",
          can_halt: true,
          can_retry: false,
          model: "claude-opus-5",
          last_output_at: "2026-12-24T12:09:50.000Z",
        },
      },
      {
        id: "worker-skills",
        node_type: "agent",
        display_name: "Skill Maintainer",
        role: "designer",
        harness: "codex",
        model: "gpt-codex",
        team: "etude",
        status: "active",
        run_state: "stalled",
        activity: "Idle past heartbeat threshold",
        capabilities: ["room:read", "skills:write:designer"],
        rooms: ["sprint-ui"],
        parent_id: "agy-conv-linked",
        cluster_id: "sprint-ui",
        started_at: "2026-12-24T12:02:00.000Z",
        finished_at: "",
        last_seen_at: "2026-12-24T12:04:00.000Z",
        elapsed_seconds: 480,
        message_count: 1,
      },
      {
        id: "worker-retry",
        node_type: "agent",
        display_name: "Retry Worker",
        role: "qa-security",
        harness: "claude-code",
        model: "claude-sonnet",
        team: "etude",
        status: "active",
        run_state: "retrying",
        activity: "Retrying test suite",
        capabilities: ["room:read"],
        rooms: ["sprint-ui"],
        parent_id: "agy-conv-linked",
        cluster_id: "sprint-ui",
        started_at: "2026-12-24T12:03:00.000Z",
        finished_at: "",
        last_seen_at: "2026-12-24T12:09:55.000Z",
        elapsed_seconds: 420,
        message_count: 1,
      },
      {
        id: "worker-done",
        node_type: "agent",
        display_name: "Finished Worker",
        role: "reviewer",
        harness: "codex",
        model: "gpt-codex",
        team: "etude",
        status: "active",
        run_state: "finished",
        activity: "Completed diff audit",
        capabilities: ["room:read"],
        rooms: ["sprint-ui"],
        parent_id: "agy-conv-linked",
        cluster_id: "sprint-ui",
        started_at: "2026-12-24T12:01:00.000Z",
        finished_at: "2026-12-24T12:06:00.000Z",
        last_seen_at: "2026-12-24T12:06:00.000Z",
        elapsed_seconds: 300,
        message_count: 2,
      },
      {
        id: "worker-halted",
        node_type: "agent",
        display_name: "Halted Worker",
        role: "worker",
        harness: "codex",
        model: "gpt-codex",
        team: "etude",
        status: "active",
        run_state: "halted",
        activity: "Halted by operator",
        capabilities: ["room:read"],
        rooms: ["sprint-ui"],
        parent_id: "agy-conv-linked",
        cluster_id: "sprint-ui",
        started_at: "2026-12-24T12:02:00.000Z",
        finished_at: "2026-12-24T12:05:00.000Z",
        last_seen_at: "2026-12-24T12:05:00.000Z",
        elapsed_seconds: 180,
        message_count: 0,
      },
      {
        id: "worker-failed",
        node_type: "agent",
        display_name: "Blind Evaluator",
        role: "audience",
        harness: "claude-code",
        model: "claude-sonnet",
        team: "etude",
        status: "active",
        run_state: "failed",
        activity: "Verification failed",
        capabilities: ["room:read", "room:post"],
        rooms: ["review-blind-1"],
        parent_id: "agy-conv-linked",
        cluster_id: "sprint-ui",
        started_at: "2026-12-24T12:04:00.000Z",
        finished_at: "2026-12-24T12:07:00.000Z",
        last_seen_at: "2026-12-24T12:07:00.000Z",
        elapsed_seconds: 180,
        message_count: 1,
      },
    ],
    edges: [
      // Live Agent Hub emits child -> parent; bridge must normalize to parent -> child!
      { from: "worker-api", to: "agy-conv-linked", kind: "spawned_by" },
      { from: "worker-api", to: "sprint-ui", kind: "member_of" },
      { from: "worker-api", to: "sprint-ui", kind: "subscribed_to", notify_mode: "all" },
      { from: "worker-api", to: "agy-conv-linked", kind: "messaged", count: 3 },
    ],
  };

  const hub = await startMockHub(t, (req, _rawReq, res) => {
    assert.equal(req.auth, "Bearer hub-test-live-token");
    if (req.method === "GET" && req.url === "/v1/graph") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(hubGraphPayload));
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  const agent = makeFakeAgent({
    conversations: [
      {
        id: "conv-linked",
        title: "Cluster Control Session",
        autoTitle: false,
        model: "agent:antigravity",
        created: "2026-12-24T12:00:00.000Z",
        updated: "2026-12-24T12:09:59.000Z",
        profile: "lead",
      },
    ],
    tasksByConv: {
      "conv-linked": [
        // Duplicates worker-api's task-shared-1 -> must NOT produce a duplicate node!
        { id: "task-shared-1", name: "shared", title: "Already tracked in hub", startedAt: nowMs - 60_000 },
        // Native-only background task -> MUST attach under agy-conv-linked in cluster sprint-ui!
        { id: "local-watcher", name: "watch", title: "Local file watcher", kind: "subagent", startedAt: nowMs - 15_000 },
      ],
    },
  });

  const app = createBridgeApp(agent, {
    now: () => nowMs,
    env: { ETUDE_AGENT_HUB_URL: hub.url, ETUDE_AGENT_HUB_TOKEN: "hub-test-live-token" },
  });

  const res = await app.request("/api/agent/cluster-graph");
  assert.equal(res.status, 200);
  const snap = (await res.json()) as ClusterGraphSnapshot;

  assert.equal(snap.hubConnected, true);
  assert.equal(snap.nodes.length, 8);
  assert.equal(snap.rooms.length, 2);
  assert.equal(snap.clusters.length, 1);

  const apiNode = snap.nodes.find((n) => n.id === "worker-api");
  assert.ok(apiNode);
  assert.equal(apiNode.nodeType, "worker");
  assert.equal(apiNode.permissionTier, "elevated");
  assert.equal(apiNode.model, "claude-opus-5");
  assert.equal(apiNode.lastSeenAt, "2026-12-24T12:09:50.000Z");
  assert.equal(apiNode.task?.taskId, "task-shared-1");
  assert.equal(apiNode.task?.attempt, 2);
  assert.equal(apiNode.task?.canHalt, true);

  // `spawned_by` edge from live daemon normalized to parent -> child!
  const normalizedSpawn = snap.edges.find((e) => e.kind === "spawned_by" && e.to === "worker-api");
  assert.ok(normalizedSpawn);
  assert.equal(normalizedSpawn.from, "agy-conv-linked");
  assert.equal(normalizedSpawn.to, "worker-api");

  // Native background task edge also parent -> child!
  const nativeSpawn = snap.edges.find((e) => e.kind === "spawned_by" && e.to === "task:conv-linked:local-watcher");
  assert.ok(nativeSpawn);
  assert.equal(nativeSpawn.from, "agy-conv-linked");

  assert.deepEqual(snap.summary, {
    running: 2,
    waiting: 1,
    stalled: 1,
    retrying: 1,
    finished: 1,
    halted: 1,
    failed: 1,
    totalNodes: 8,
    totalClusters: 1,
    totalRooms: 2,
  });

  const group = snap.clusters[0];
  assert.equal(group.clusterId, "sprint-ui");
  assert.equal(group.label, "UI Cluster Sprint");
  assert.equal(group.runningCount, 2);
  assert.equal(group.totalCount, 8);
  assert.deepEqual(group.roomSlugs.sort(), ["review-blind-1", "sprint-ui"]);
});

test("proxy endpoints forward room inspect, steer, permissions, task control, and logs cleanly", async (t) => {
  const hub = await startMockHub(t, (req, _rawReq, res) => {
    assert.equal(req.auth, "Bearer hub-proxy-token");
    if (req.method === "GET" && req.url === "/v1/rooms/sprint-1") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          room: { slug: "sprint-1" },
          messages: [{ id: 1, sender_id: "worker-01", sender_role: "coder", body: "hello" }],
          artifacts: [],
          members: [],
        }),
      );
      return;
    }
    if (req.method === "POST" && req.url === "/v1/rooms/sprint-1/messages") {
      res.writeHead(201, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ message: { id: 42, ...(req.body as Record<string, unknown>) } }));
      return;
    }
    if (req.method === "PATCH" && req.url === "/v1/tokens/worker-01/permissions") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ agent: { agent_id: "worker-01", applied: req.body } }));
      return;
    }
    if (req.method === "POST" && req.url === "/v1/tasks/task-99/halt") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ halted: true, received: req.body }));
      return;
    }
    if (req.method === "POST" && req.url === "/v1/tasks/task-99/retry") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ retried: true, received: req.body }));
      return;
    }
    if (req.method === "GET" && req.url === "/v1/tasks/task-99/logs?tail=50") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ task_id: "task-99", lines: ["line 1", "line 2"] }));
      return;
    }
    if (req.method === "GET" && req.url === "/v1/tasks/task-plain/logs") {
      res.writeHead(200, { "Content-Type": "text/plain" });
      res.end("raw log output\n");
      return;
    }
    res.writeHead(404, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ error: "not_found" }));
  });

  const app = createBridgeApp(makeFakeAgent(), {
    env: { ETUDE_AGENT_HUB_URL: hub.url, ETUDE_AGENT_HUB_TOKEN: "hub-proxy-token" },
  });

  const roomRes = await app.request("/api/agent/cluster-graph/rooms/sprint-1");
  assert.equal(roomRes.status, 200);
  const roomJson = await roomRes.json();
  assert.equal(roomJson.room.slug, "sprint-1");
  assert.equal(roomJson.messages[0].sender_id, "worker-01");

  const steerRes = await app.request("/api/agent/cluster-graph/rooms/sprint-1/steer", {
    method: "POST",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({ body: "Prioritize test coverage first", mentions: ["worker-01"] }),
  });
  assert.equal(steerRes.status, 201);
  const steerJson = await steerRes.json();
  assert.equal(steerJson.message.kind, "human_steer");
  assert.equal(steerJson.message.priority, "high");
  assert.equal(steerJson.message.source, "etude-ui");
  assert.deepEqual(steerJson.message.mentions, ["worker-01"]);

  const permRes = await app.request("/api/agent/cluster-graph/agents/worker-01/permissions", {
    method: "PATCH",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({
      grantCapabilities: ["etude:write:notes"],
      revokeCapabilities: ["web:read"],
      addRooms: ["sprint-1"],
      removeRooms: ["old-room"],
    }),
  });
  assert.equal(permRes.status, 200);
  assert.deepEqual((await permRes.json()).agent.applied, {
    grant_capabilities: ["etude:write:notes"],
    revoke_capabilities: ["web:read"],
    add_rooms: ["sprint-1"],
    remove_rooms: ["old-room"],
  });

  const haltRes = await app.request("/api/agent/cluster-graph/tasks/task-99/control", {
    method: "POST",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({ action: "halt", reason: "Superseded by new plan" }),
  });
  assert.equal(haltRes.status, 200);
  assert.deepEqual(await haltRes.json(), { halted: true, received: { reason: "Superseded by new plan" } });

  const retryRes = await app.request("/api/agent/cluster-graph/tasks/task-99/control", {
    method: "POST",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({ action: "retry", promptExtra: "Include timeout edge case" }),
  });
  assert.equal(retryRes.status, 200);
  assert.deepEqual(await retryRes.json(), { retried: true, received: { prompt_extra: "Include timeout edge case" } });

  const logsRes = await app.request("/api/agent/cluster-graph/tasks/task-99/logs?tail=50");
  assert.equal(logsRes.status, 200);
  assert.deepEqual(await logsRes.json(), { task_id: "task-99", lines: ["line 1", "line 2"] });

  const plainLogsRes = await app.request("/api/agent/cluster-graph/tasks/task-plain/logs");
  assert.equal(plainLogsRes.status, 200);
  assert.equal(await plainLogsRes.text(), "raw log output\n");
});

test("param validation and payload validation reject traversal and malformed inputs before contacting hub", async (t) => {
  const hub = await startMockHub(t, (_req, _rawReq, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ ok: true }));
  });

  const app = createBridgeApp(makeFakeAgent(), {
    env: { ETUDE_AGENT_HUB_URL: hub.url, ETUDE_AGENT_HUB_TOKEN: "hub-val-token" },
  });

  assert.equal(validateHubParam("room_1-a.b", "room slug"), "room_1-a.b");
  for (const bad of ["", ".", "..", "a..b", "a/b", "a\\b", "has space", "bad$char", "x".repeat(101)]) {
    assert.throws(() => validateHubParam(bad, "id"), EtudeError, `expected rejection for ${bad}`);
  }

  for (const badPath of [
    "/api/agent/cluster-graph/rooms/foo..bar",
    "/api/agent/cluster-graph/rooms/..secret",
    "/api/agent/cluster-graph/rooms/bad%20slug",
    `/api/agent/cluster-graph/rooms/${"a".repeat(101)}`,
    "/api/agent/cluster-graph/tasks/bad$task/logs",
  ]) {
    const res = await app.request(badPath);
    assert.equal(res.status, 400, `expected 400 for ${badPath}`);
  }

  const encodedDots = await app.request("/api/agent/cluster-graph/rooms/%2e%2e");
  assert.ok(encodedDots.status === 400 || encodedDots.status === 404);

  const emptySteer = await app.request("/api/agent/cluster-graph/rooms/sprint-1/steer", {
    method: "POST",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({ body: "   " }),
  });
  assert.equal(emptySteer.status, 400);

  const hugeSteer = await app.request("/api/agent/cluster-graph/rooms/sprint-1/steer", {
    method: "POST",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({ body: "x".repeat(8001) }),
  });
  assert.equal(hugeSteer.status, 400);

  const badMentions = await app.request("/api/agent/cluster-graph/rooms/sprint-1/steer", {
    method: "POST",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({ body: "hello", mentions: "not-an-array" }),
  });
  assert.equal(badMentions.status, 400);

  const emptyPerm = await app.request("/api/agent/cluster-graph/agents/worker-1/permissions", {
    method: "PATCH",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({}),
  });
  assert.equal(emptyPerm.status, 400);

  const badAgentPerm = await app.request("/api/agent/cluster-graph/agents/..%2Froot/permissions", {
    method: "PATCH",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({ grantCapabilities: ["room:read"] }),
  });
  assert.equal(badAgentPerm.status, 400);

  const badAction = await app.request("/api/agent/cluster-graph/tasks/task-1/control", {
    method: "POST",
    headers: UI_JSON_HEADERS,
    body: JSON.stringify({ action: "delete" }),
  });
  assert.equal(badAction.status, 400);

  const badTailZero = await app.request("/api/agent/cluster-graph/tasks/task-1/logs?tail=0");
  assert.equal(badTailZero.status, 400);

  const badTailAlpha = await app.request("/api/agent/cluster-graph/tasks/task-1/logs?tail=abc");
  assert.equal(badTailAlpha.status, 400);

  assert.equal(hub.requests.length, 0);
});

test("upstream response size cap (2 MiB) and non-JSON error truncation (<= 400 chars) are enforced", async (t) => {
  const hub = await startMockHub(t, (req, _rawReq, res) => {
    if (req.url === "/v1/rooms/huge-stream") {
      // Chunked response without Content-Length exceeding cap
      res.writeHead(200, { "Content-Type": "application/json" });
      res.write('{"pad":"');
      for (let i = 0; i < 40; i++) res.write("A".repeat(1024));
      res.end('"}');
      return;
    }
    if (req.url === "/v1/rooms/huge-declared") {
      const big = "B".repeat(40_000);
      res.writeHead(200, { "Content-Type": "text/plain", "Content-Length": String(big.length) });
      res.end(big);
      return;
    }
    if (req.url === "/v1/rooms/ugly-error") {
      res.writeHead(500, { "Content-Type": "text/html" });
      res.end(`<html><body>${"E".repeat(1500)}</body></html>`);
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const app = createBridgeApp(makeFakeAgent(), {
    env: { ETUDE_AGENT_HUB_URL: hub.url, ETUDE_AGENT_HUB_TOKEN: "hub-cap-token" },
    maxResponseBytes: 4096,
  });

  const hugeStreamRes = await app.request("/api/agent/cluster-graph/rooms/huge-stream");
  assert.equal(hugeStreamRes.status, 502);
  assert.equal((await hugeStreamRes.json()).code, "hub_response_too_large");

  const hugeDeclaredRes = await app.request("/api/agent/cluster-graph/rooms/huge-declared");
  assert.equal(hugeDeclaredRes.status, 502);
  assert.equal((await hugeDeclaredRes.json()).code, "hub_response_too_large");

  const uglyErrRes = await app.request("/api/agent/cluster-graph/rooms/ugly-error");
  assert.equal(uglyErrRes.status, 500);
  const uglyBody = (await uglyErrRes.json()) as { error: string; code: string };
  assert.equal(uglyBody.code, "hub_upstream_error");
  assert.ok(uglyBody.error.length > 0 && uglyBody.error.length <= 400);
});

test("SSE stream coalesces a single shared poller, caps concurrent streams at 16, and cleans up on disconnect", async (t) => {
  let runState = "running";
  let graphFetches = 0;

  const hub = await startMockHub(t, (req, _rawReq, res) => {
    if (req.method === "GET" && req.url === "/v1/graph") {
      graphFetches++;
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          generated_at: new Date(Date.parse("2026-12-24T12:00:00.000Z") + graphFetches * 2000).toISOString(),
          rooms: [],
          clusters: [],
          edges: [],
          nodes: [
            {
              id: "worker-sse",
              node_type: "agent",
              display_name: "SSE Worker",
              role: "coder",
              harness: "codex",
              status: "active",
              run_state: runState,
              activity: runState === "running" ? "Working" : "Done",
              capabilities: ["room:read"],
              rooms: [],
              parent_id: "",
              cluster_id: "cluster-sse",
              started_at: "2026-12-24T12:00:00.000Z",
              elapsed_seconds: graphFetches * 2,
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const app = createBridgeApp(makeFakeAgent(), {
    env: { ETUDE_AGENT_HUB_URL: hub.url, ETUDE_AGENT_HUB_TOKEN: "hub-sse-token" },
    pollIntervalMs: 30,
    pingIntervalMs: 70,
  });

  type StreamHandle = {
    ac: AbortController;
    reader: ReadableStreamDefaultReader<Uint8Array>;
    events: ClusterGraphSnapshot[];
    sawPing: () => boolean;
    readUntil: (predicate: () => boolean, timeoutMs?: number) => Promise<void>;
    close: () => Promise<void>;
  };

  const openStream = async (): Promise<StreamHandle> => {
    const ac = new AbortController();
    const res = await app.request("/api/agent/cluster-graph/events", { signal: ac.signal });
    assert.equal(res.status, 200);
    assert.ok(res.headers.get("content-type")?.includes("text/event-stream"));
    const reader = res.body!.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    const events: ClusterGraphSnapshot[] = [];
    let pinged = false;

    const readUntil = async (predicate: () => boolean, timeoutMs = 2000) => {
      const deadline = Date.now() + timeoutMs;
      while (!predicate()) {
        if (Date.now() > deadline) throw new Error("Timed out waiting for SSE chunk");
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        let idx = buffer.indexOf("\n\n");
        while (idx !== -1) {
          const frame = buffer.slice(0, idx);
          buffer = buffer.slice(idx + 2);
          if (frame.trim() === ": ping") {
            pinged = true;
          } else {
            const lines = frame.split("\n");
            const evLine = lines.find((l) => l.startsWith("event:"));
            const dataLine = lines.find((l) => l.startsWith("data:"));
            if (evLine?.slice(6).trim() === "graph" && dataLine) {
              events.push(JSON.parse(dataLine.slice(5).trim()) as ClusterGraphSnapshot);
            }
          }
          idx = buffer.indexOf("\n\n");
        }
      }
    };

    return {
      ac,
      reader,
      events,
      sawPing: () => pinged,
      readUntil,
      close: async () => {
        ac.abort();
        await reader.cancel().catch(() => {});
      },
    };
  };

  // 1. Open 16 concurrent streams (default cap); verify coalesced initial delivery and 17th rejected with 503.
  const streams: StreamHandle[] = [];
  for (let i = 0; i < 16; i++) {
    streams.push(await openStream());
  }

  const seventeenth = await app.request("/api/agent/cluster-graph/events");
  assert.equal(seventeenth.status, 503);
  assert.deepEqual(await seventeenth.json(), { error: "too_many_streams" });

  // Both stream 0 and stream 15 receive the initial graph event from the shared poller.
  await Promise.all([
    streams[0].readUntil(() => streams[0].events.length >= 1),
    streams[15].readUntil(() => streams[15].events.length >= 1),
  ]);
  assert.equal(streams[0].events[0].nodes[0].runState, "running");
  assert.equal(streams[15].events[0].nodes[0].runState, "running");

  // Unchanged polls emit ping without duplicate graph events.
  await streams[0].readUntil(() => streams[0].sawPing());
  assert.equal(streams[0].events.length, 1);

  // State transition broadcasts to all subscribers on a single shared poll tick.
  runState = "finished";
  await Promise.all([
    streams[0].readUntil(() => streams[0].events.length >= 2),
    streams[15].readUntil(() => streams[15].events.length >= 2),
  ]);
  assert.equal(streams[0].events[1].nodes[0].runState, "finished");
  assert.equal(streams[15].events[1].nodes[0].runState, "finished");
  assert.notEqual(snapshotHash(streams[0].events[0]), snapshotHash(streams[0].events[1]));

  // Coalescing check: 16 concurrent streams ran on ONE shared poller (far fewer than 16x polls).
  assert.ok(graphFetches < 16, `expected shared coalesced poller (<16 fetches), got ${graphFetches}`);

  // Close all 16 streams -> poller stops completely (zero further hub fetches) and capacity frees up!
  await Promise.all(streams.map((s) => s.close()));
  const fetchesAfterClose = graphFetches;
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(graphFetches, fetchesAfterClose, "poller must stop immediately when last subscriber disconnects");

  // Re-opening a stream after disconnect works cleanly.
  const reopened = await openStream();
  await reopened.readUntil(() => reopened.events.length >= 1);
  assert.equal(reopened.events[0].nodes[0].runState, "finished");
  await reopened.close();
});

test("rich messaged edge metadata flows cleanly through /api/agent/cluster-graph with preview truncation", async (t) => {
  const longPreview = `Handoff complete for layout tokens\nwith extra diagnostics ${"detail ".repeat(30)}`;
  const hub = await startMockHub(t, (req, _rawReq, res) => {
    if (req.method === "GET" && req.url === "/v1/graph") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          generated_at: "2026-12-24T12:20:00.000Z",
          clusters: [{ cluster_id: "sprint-comm", label: "Comm Sprint" }],
          rooms: [
            {
              slug: "sprint-alpha",
              title: "Sprint Alpha",
              visibility: "etude-team",
              status: "active",
              message_count: 5,
              artifact_count: 0,
              member_count: 3,
            },
          ],
          nodes: [
            {
              id: "worker-coder",
              node_type: "agent",
              display_name: "Coder",
              role: "coder",
              harness: "claude",
              status: "active",
              run_state: "running",
              capabilities: ["room:read", "room:post"],
              rooms: ["sprint-alpha"],
              cluster_id: "sprint-comm",
              started_at: "2026-12-24T12:00:00.000Z",
            },
            {
              id: "worker-designer",
              node_type: "agent",
              display_name: "Designer",
              role: "designer",
              harness: "codex",
              status: "active",
              run_state: "running",
              capabilities: ["room:read", "room:post"],
              rooms: ["sprint-alpha"],
              cluster_id: "sprint-comm",
              started_at: "2026-12-24T12:00:00.000Z",
            },
            {
              id: "worker-qa",
              node_type: "agent",
              display_name: "QA",
              role: "qa-security",
              harness: "claude",
              status: "active",
              run_state: "waiting",
              capabilities: ["room:read"],
              rooms: ["sprint-alpha"],
              cluster_id: "sprint-comm",
              started_at: "2026-12-24T12:00:00.000Z",
            },
          ],
          edges: [
            {
              from: "worker-coder",
              to: "worker-designer",
              kind: "messaged",
              count: 4,
              weight: 4,
              last_at: "2026-12-24T12:19:45.000Z",
              last_preview: longPreview,
              rooms: ["#sprint-alpha", "sprint-beta", "sprint-alpha"],
              bidirectional: true,
            },
            {
              from: "worker-designer",
              to: "worker-qa",
              kind: "messaged",
              count: 2,
              lastMessageAt: "2026-12-24T12:18:00.000Z",
              lastMessagePreview: "Ready for adversarial audit",
              roomSlugs: ["sprint-alpha"],
              bidirectional: false,
            },
            {
              from: "worker-coder",
              to: "sprint-alpha",
              kind: "member_of",
              last_preview: "should not attach to non-messaged edges",
              bidirectional: true,
            },
          ],
        }),
      );
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const app = createBridgeApp(makeFakeAgent(), {
    env: { ETUDE_AGENT_HUB_URL: hub.url, ETUDE_AGENT_HUB_TOKEN: "hub-rich-edge-token" },
  });

  const res = await app.request("/api/agent/cluster-graph");
  assert.equal(res.status, 200);
  const snap = (await res.json()) as ClusterGraphSnapshot;

  const coderToDesigner = snap.edges.find(
    (e) => e.kind === "messaged" && e.from === "worker-coder" && e.to === "worker-designer",
  );
  assert.ok(coderToDesigner);
  assert.equal(coderToDesigner.weight, 4);
  assert.equal(coderToDesigner.lastMessageAt, "2026-12-24T12:19:45.000Z");
  assert.ok(coderToDesigner.lastMessagePreview);
  assert.ok(coderToDesigner.lastMessagePreview.length <= 140);
  assert.ok(!coderToDesigner.lastMessagePreview.includes("\n"));
  assert.ok(coderToDesigner.lastMessagePreview.startsWith("Handoff complete for layout tokens with extra diagnostics"));
  assert.deepEqual(coderToDesigner.roomSlugs, ["sprint-alpha", "sprint-beta"]);
  assert.equal(coderToDesigner.bidirectional, true);

  const designerToQa = snap.edges.find(
    (e) => e.kind === "messaged" && e.from === "worker-designer" && e.to === "worker-qa",
  );
  assert.ok(designerToQa);
  assert.equal(designerToQa.weight, 2);
  assert.equal(designerToQa.lastMessageAt, "2026-12-24T12:18:00.000Z");
  assert.equal(designerToQa.lastMessagePreview, "Ready for adversarial audit");
  assert.deepEqual(designerToQa.roomSlugs, ["sprint-alpha"]);
  assert.equal(designerToQa.bidirectional, false);

  const memberEdge = snap.edges.find((e) => e.kind === "member_of" && e.from === "worker-coder");
  assert.ok(memberEdge);
  assert.equal(memberEdge.lastMessagePreview, undefined);
  assert.equal(memberEdge.bidirectional, undefined);
});

test("native Capacitor mobile origins can read, stream, and steer cluster-graph through proxied server while keeping strict guards", async (t) => {
  const hub = await startMockHub(t, (req, _rawReq, res) => {
    res.writeHead(200, { "Content-Type": "application/json" });
    if (req.url === "/v1/graph") {
      res.end(
        JSON.stringify({
          clusters: [{ cluster_id: "c-mob", label: "Mobile Watch" }],
          rooms: [{ slug: "mob-room", title: "Mob Room", visibility: "private", status: "active" }],
          nodes: [
            {
              id: "coord-1",
              node_type: "coordinator",
              display_name: "Coordinator",
              role: "coordinator",
              run_state: "running",
              cluster_id: "c-mob",
              rooms: ["mob-room"],
              capabilities: ["*"],
            },
          ],
          edges: [],
        }),
      );
      return;
    }
    res.end(JSON.stringify({ ok: true }));
  });

  const home = mkdtempSync(join(tmpdir(), "etude-cluster-mobile-"));
  const etude = await Etude.open(join(home, "etude.db"), { home });
  const prevUrl = process.env.ETUDE_AGENT_HUB_URL;
  const prevToken = process.env.ETUDE_AGENT_HUB_TOKEN;
  const prevProxied = process.env.ETUDE_ALLOW_PROXIED_AGENT_HUB;
  process.env.ETUDE_AGENT_HUB_URL = hub.url;
  process.env.ETUDE_AGENT_HUB_TOKEN = "hub-mobile-token";
  process.env.ETUDE_ALLOW_PROXIED_AGENT_HUB = "1";

  t.after(() => {
    if (prevUrl === undefined) delete process.env.ETUDE_AGENT_HUB_URL;
    else process.env.ETUDE_AGENT_HUB_URL = prevUrl;
    if (prevToken === undefined) delete process.env.ETUDE_AGENT_HUB_TOKEN;
    else process.env.ETUDE_AGENT_HUB_TOKEN = prevToken;
    if (prevProxied === undefined) delete process.env.ETUDE_ALLOW_PROXIED_AGENT_HUB;
    else process.env.ETUDE_ALLOW_PROXIED_AGENT_HUB = prevProxied;
    etude.close();
    rmSync(home, { recursive: true, force: true });
  });

  const app = createApp(etude, { localOnly: true });
  const proxyHost = "my-host.tailnet.ts.net:10006";

  // 1. CORS OPTIONS preflight passes with X-Etude-Cluster-UI allowed for all Capacitor origins.
  for (const origin of ["capacitor://localhost", "ionic://localhost", "https://localhost"]) {
    const pre = await app.request("/api/agent/cluster-graph/rooms/mob-room/steer", {
      method: "OPTIONS",
      headers: {
        Host: "127.0.0.1:4610",
        "X-Forwarded-Host": proxyHost,
        "X-Forwarded-Proto": "https",
        "X-Forwarded-For": "203.0.113.10",
        Origin: origin,
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type, x-etude-cluster-ui",
      },
    });
    assert.equal(pre.status, 204, origin);
    assert.equal(pre.headers.get("access-control-allow-origin"), origin);
    assert.match(pre.headers.get("access-control-allow-headers") ?? "", /\bX-Etude-Cluster-UI\b/);
  }

  // 2. Proxied GET /api/agent/cluster-graph and SSE /events succeed with CORS headers for iOS shells;
  // Android's https://localhost requires a valid Bearer token even when proxied.
  for (const origin of ["capacitor://localhost", "ionic://localhost"]) {
    const res = await app.request("/api/agent/cluster-graph", {
      headers: {
        Host: "127.0.0.1:4610",
        "X-Forwarded-Host": proxyHost,
        "X-Forwarded-Proto": "https",
        "X-Forwarded-For": "203.0.113.10",
        Origin: origin,
        "Sec-Fetch-Site": "cross-site",
      },
    });
    assert.equal(res.status, 200, origin);
    assert.equal(res.headers.get("access-control-allow-origin"), origin);
    const snap = (await res.json()) as ClusterGraphSnapshot;
    assert.equal(snap.hubConnected, true);
    assert.equal(snap.nodes.length, 1);
  }

  const proxiedAndroidNoToken = await app.request("/api/agent/cluster-graph", {
    headers: {
      Host: "127.0.0.1:4610",
      "X-Forwarded-Host": proxyHost,
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "203.0.113.10",
      Origin: "https://localhost",
      "Sec-Fetch-Site": "cross-site",
    },
  });
  assert.equal(proxiedAndroidNoToken.status, 403);

  const tokenApp = createApp(etude, { localOnly: true, token: "mobile-srv-tok" });
  const proxiedAndroidWithToken = await tokenApp.request("/api/agent/cluster-graph", {
    headers: {
      Host: "127.0.0.1:4610",
      "X-Forwarded-Host": proxyHost,
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "203.0.113.10",
      Origin: "https://localhost",
      "Sec-Fetch-Site": "cross-site",
      Authorization: "Bearer mobile-srv-tok",
    },
  });
  assert.equal(proxiedAndroidWithToken.status, 200);
  assert.equal(proxiedAndroidWithToken.headers.get("access-control-allow-origin"), "https://localhost");

  const sseRes = await app.request("/api/agent/cluster-graph/events", {
    headers: {
      Host: "127.0.0.1:4610",
      "X-Forwarded-Host": proxyHost,
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "203.0.113.10",
      Origin: "capacitor://localhost",
      "Sec-Fetch-Site": "cross-site",
    },
  });
  assert.equal(sseRes.status, 200);
  assert.equal(sseRes.headers.get("access-control-allow-origin"), "capacitor://localhost");
  assert.match(sseRes.headers.get("content-type") ?? "", /text\/event-stream/);
  await sseRes.body?.cancel();

  // 3. Proxied POST steer succeeds with X-Etude-Cluster-UI: 1 and fails without it.
  const steerOk = await app.request("/api/agent/cluster-graph/rooms/mob-room/steer", {
    method: "POST",
    headers: {
      Host: "127.0.0.1:4610",
      "X-Forwarded-Host": proxyHost,
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "203.0.113.10",
      Origin: "capacitor://localhost",
      "Sec-Fetch-Site": "cross-site",
      "Content-Type": "application/json",
      "X-Etude-Cluster-UI": "1",
    },
    body: JSON.stringify({ body: "steer from phone" }),
  });
  assert.equal(steerOk.status, 200);
  assert.equal(steerOk.headers.get("access-control-allow-origin"), "capacitor://localhost");

  const steerNoUi = await app.request("/api/agent/cluster-graph/rooms/mob-room/steer", {
    method: "POST",
    headers: {
      Host: "127.0.0.1:4610",
      "X-Forwarded-Host": proxyHost,
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "203.0.113.10",
      Origin: "capacitor://localhost",
      "Sec-Fetch-Site": "cross-site",
      "Content-Type": "application/json",
    },
    body: JSON.stringify({ body: "missing ui header" }),
  });
  assert.equal(steerNoUi.status, 403);

  // 4. Security guards still block unproxied native origins without token, foreign X-Forwarded-Host (421),
  // malformed X-Forwarded-Proto, and arbitrary cross-site origins.
  const localCapNoToken = await app.request("/api/agent/cluster-graph", {
    headers: {
      Host: "127.0.0.1:4610",
      Origin: "capacitor://localhost",
      "Sec-Fetch-Site": "cross-site",
    },
  });
  assert.equal(localCapNoToken.status, 403);

  const localHttpsNoToken = await app.request("/api/agent/cluster-graph", {
    headers: {
      Host: "127.0.0.1:4610",
      Origin: "https://localhost",
      "Sec-Fetch-Site": "cross-site",
    },
  });
  assert.equal(localHttpsNoToken.status, 403);

  const foreignForwardedHost = await app.request("/api/agent/cluster-graph", {
    headers: {
      Host: "127.0.0.1:4610",
      "X-Forwarded-Host": "evil.example",
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "203.0.113.10",
      Origin: "capacitor://localhost",
      "Sec-Fetch-Site": "cross-site",
    },
  });
  assert.equal(foreignForwardedHost.status, 421);

  const badProto = await app.request("/api/agent/cluster-graph", {
    headers: {
      Host: "127.0.0.1:4610",
      "X-Forwarded-Host": proxyHost,
      "X-Forwarded-Proto": "ftp",
      "X-Forwarded-For": "203.0.113.10",
      Origin: "capacitor://localhost",
      "Sec-Fetch-Site": "cross-site",
    },
  });
  assert.equal(badProto.status, 403);

  const evilProxied = await app.request("/api/agent/cluster-graph", {
    headers: {
      Host: "127.0.0.1:4610",
      "X-Forwarded-Host": proxyHost,
      "X-Forwarded-Proto": "https",
      "X-Forwarded-For": "203.0.113.10",
      Origin: "https://evil.example",
      "Sec-Fetch-Site": "cross-site",
    },
  });
  assert.equal(evilProxied.status, 403);
});
