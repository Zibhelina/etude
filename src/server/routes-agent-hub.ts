// Optional local Agent Hub cluster graph bridge: merges live Agent Hub telemetry with native Etude
// conversations and background tasks, plus guarded proxy routes for room steering, permissions, and tasks.
import type { Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import { EtudeError } from "../core/errors.ts";
import type { BackgroundTask, Conversation } from "../core/agent-types.ts";
import { body } from "./http.ts";
import type { AppOptions } from "./route-ctx.ts";

export type ClusterNodeType = "coordinator" | "worker" | "subagent" | "session" | "room";

export type ClusterRunState =
  | "queued"
  | "running"
  | "waiting"
  | "stalled"
  | "retrying"
  | "finished"
  | "halted"
  | "failed"
  | "idle"
  | "revoked";

export type ClusterPermissionTier =
  | "root"
  | "elevated"
  | "role-skills"
  | "view-only"
  | "blind-firewall"
  | "native";

export interface ClusterGraphNodeTask {
  taskId: string;
  attempt: number;
  maxRetries: number;
  verifyStatus: string;
  exitCode: number | null;
  summary: string;
  error: string;
  canHalt: boolean;
  canRetry: boolean;
}

export interface ClusterGraphNode {
  id: string;
  nodeType: ClusterNodeType;
  displayName: string;
  role: string;
  harness: string;
  model: string;
  team: string;
  runState: ClusterRunState;
  activity: string;
  capabilities: string[];
  permissionTier: ClusterPermissionTier;
  rooms: string[];
  parentId: string;
  clusterId: string;
  conversationId?: string;
  startedAt: string;
  finishedAt: string;
  lastSeenAt: string;
  elapsedSeconds: number;
  messageCount: number;
  task?: ClusterGraphNodeTask;
}

export interface ClusterGraphRoom {
  slug: string;
  title: string;
  topic: string;
  visibility: "etude-team" | "private";
  status: string;
  etudeNoteId: string;
  messageCount: number;
  artifactCount: number;
  memberCount: number;
}

export interface ClusterGraphEdge {
  id: string;
  from: string;
  to: string;
  kind: "spawned_by" | "member_of" | "subscribed_to" | "messaged";
  weight?: number;
  label?: string;
  lastMessageAt?: string;
  lastMessagePreview?: string;
  roomSlugs?: string[];
  bidirectional?: boolean;
}

export interface ClusterGraphGroup {
  clusterId: string;
  label: string;
  nodeIds: string[];
  roomSlugs: string[];
  runningCount: number;
  waitingCount: number;
  stalledCount: number;
  finishedCount: number;
  haltedCount: number;
  failedCount: number;
  totalCount: number;
  startedAt: string;
  elapsedSeconds: number;
}

export interface ClusterGraphSnapshot {
  generatedAt: string;
  hubConnected: boolean;
  summary: {
    running: number;
    waiting: number;
    stalled: number;
    retrying: number;
    finished: number;
    halted: number;
    failed: number;
    totalNodes: number;
    totalClusters: number;
    totalRooms: number;
  };
  clusters: ClusterGraphGroup[];
  rooms: ClusterGraphRoom[];
  nodes: ClusterGraphNode[];
  edges: ClusterGraphEdge[];
}

export interface ClusterGraphAgentLike {
  listConversations(): Conversation[];
  backgroundTasks(convId: string): BackgroundTask[];
  backgroundTasksBatch?(convIds: Iterable<string>): Map<string, BackgroundTask[]>;
  runningTurn(convId: string): string | null;
  backgroundConversationIds?(): string[];
  profileOf?(id: string | null | undefined): {
    id: string;
    name: string;
    brain: { kind: string; agent?: string; model?: string | null };
  };
}

export interface AgentHubBridgeOptions {
  now?: () => number;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  pollIntervalMs?: number;
  pingIntervalMs?: number;
  maxStreams?: number;
  maxResponseBytes?: number;
  env?: NodeJS.ProcessEnv;
  homeDir?: string;
  appOptions?: AppOptions;
  token?: string;
  localOnly?: boolean;
  isHostAllowed?: (host: string) => boolean;
}

const DEFAULT_HUB_URL = "http://127.0.0.1:8785";
const DESKTOP_ORIGIN = "app://etude";
const HUB_TIMEOUT_MS = 1500;
const SSE_POLL_INTERVAL_MS = 2000;
const SSE_PING_INTERVAL_MS = 20_000;
const MAX_SSE_STREAMS = 16;
const MAX_HUB_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_UPSTREAM_ERROR_CHARS = 400;
const MAX_EDGE_PREVIEW_CHARS = 140;
const MAX_STEER_BODY_CHARS = 8000;
const MAX_REASON_CHARS = 2000;
const MAX_MENTIONS = 50;
const MAX_TAIL_LINES = 10_000;
const MAX_NATIVE_CONVERSATIONS = 200;

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);
const FORWARDING_HEADERS = ["forwarded", "x-forwarded-host", "x-forwarded-for", "x-forwarded-proto", "x-forwarded-port"];
const LOOPBACK_AUTHORITY_RE = /^(localhost|127\.0\.0\.1|\[::1\])(:\d{1,5})?$/i;
const AUTHORITY_RE = /^(?:[a-z0-9.-]+|\[[a-f0-9:.]+\])(?::\d{1,5})?$/i;
const DNS_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;
const SAFE_PARAM_RE = /^[A-Za-z0-9_.-]{1,100}$/;

const VALID_RUN_STATES = new Set<ClusterRunState>([
  "queued",
  "running",
  "waiting",
  "stalled",
  "retrying",
  "finished",
  "halted",
  "failed",
  "idle",
  "revoked",
]);

const ACTIVE_RUN_STATES = new Set<ClusterRunState>(["queued", "running", "waiting", "stalled", "retrying"]);

const VALID_NODE_TYPES = new Set<ClusterNodeType>(["coordinator", "worker", "subagent", "session", "room"]);

const VALID_EDGE_KINDS = new Set<ClusterGraphEdge["kind"]>(["spawned_by", "member_of", "subscribed_to", "messaged"]);

const guardedApps = new WeakSet<Hono>();

function isRecord(v: unknown): v is Record<string, unknown> {
  return v !== null && typeof v === "object" && !Array.isArray(v);
}

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function strArray(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  const out: string[] = [];
  for (const item of v) {
    if (typeof item === "string" && item.trim()) out.push(item.trim());
  }
  return out;
}

function nonNegInt(v: unknown, fallback = 0): number {
  const n = typeof v === "number" ? v : Number.NaN;
  return Number.isFinite(n) && n >= 0 ? Math.trunc(n) : fallback;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

function parseIsoMs(iso: string): number | null {
  if (!iso) return null;
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : null;
}

function isRawSessionId(value: string): boolean {
  return /^(?:agy-)?[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value.trim());
}

function formatRoleLabel(role: string): string {
  const clean = role.trim();
  if (!clean) return "Agent";
  return clean
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((w) => (w.length <= 2 ? w.toUpperCase() : w.charAt(0).toUpperCase() + w.slice(1)))
    .join(" ");
}

function humanizeSessionDisplayName(node: ClusterGraphNode): string {
  if (node.displayName && !isRawSessionId(node.displayName)) return node.displayName;
  const roleLabel = formatRoleLabel(node.role || "worker");
  const cleanId = node.id.replace(/^agy-/i, "");
  const shortTag = cleanId.slice(0, 6);
  return shortTag ? `${roleLabel} · ${shortTag}` : roleLabel;
}

function effectiveToken(opts: Pick<AgentHubBridgeOptions, "appOptions" | "token">): string | undefined {
  return opts.appOptions?.token ?? opts.token;
}

function effectiveLocalOnly(opts: Pick<AgentHubBridgeOptions, "appOptions" | "localOnly">): boolean | undefined {
  return opts.appOptions?.localOnly ?? opts.localOnly;
}

/** Matches Electron desktop app origin (`app://etude`) on cluster graph routes when server token auth is active. */
export function desktopClusterGraphOrigin(path: string, origin: string | undefined, token?: string): boolean {
  return Boolean(token) && origin === DESKTOP_ORIGIN && (path === "/api/agent/cluster-graph" || path.startsWith("/api/agent/cluster-graph/"));
}

/** Returns true only when Agent Hub integration has been explicitly opted into on a local-only server. */
export function isAgentHubEnabled(
  env: NodeJS.ProcessEnv = process.env,
  opts?: { localOnly?: boolean },
): boolean {
  if (opts?.localOnly === false) return false;
  return Boolean(
    env.ETUDE_AGENT_HUB_TOKEN?.trim() ||
    env.ETUDE_AGENT_HUB_TOKEN_FILE?.trim() ||
    env.ETUDE_AGENT_HUB_ENABLED === "1" ||
    env.ETUDE_AGENT_HUB_URL?.trim(),
  );
}

/** Strictly validates that an Agent Hub base URL targets loopback only (prevents SSRF). */
export function resolveHubUrl(raw?: string | null): string | null {
  const candidate = (raw ?? "").trim() || DEFAULT_HUB_URL;
  let parsed: URL;
  try {
    parsed = new URL(candidate);
  } catch {
    return null;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") return null;
  if (parsed.username || parsed.password) return null;
  if (!LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) return null;
  if ((parsed.pathname && parsed.pathname !== "/") || parsed.search || parsed.hash) return null;
  return parsed.origin;
}

/**
 * Resolves the optional local Agent Hub bearer token.
 * Disk `root.token` is ONLY read when Agent Hub is explicitly opted into (`ETUDE_AGENT_HUB_TOKEN`,
 * `ETUDE_AGENT_HUB_TOKEN_FILE`, `ETUDE_AGENT_HUB_ENABLED=1`, or `ETUDE_AGENT_HUB_URL`) AND `localOnly !== false`.
 */
export function resolveHubToken(
  env: NodeJS.ProcessEnv = process.env,
  homeDir = homedir(),
  opts?: { localOnly?: boolean },
): string | null {
  if (opts?.localOnly === false) return null;
  const direct = env.ETUDE_AGENT_HUB_TOKEN?.trim();
  if (direct) return direct;
  const explicitFile = env.ETUDE_AGENT_HUB_TOKEN_FILE?.trim();
  if (explicitFile) {
    try {
      const content = readFileSync(explicitFile, "utf8").trim();
      return content || null;
    } catch {
      return null;
    }
  }
  const optedIn = env.ETUDE_AGENT_HUB_ENABLED === "1" || Boolean(env.ETUDE_AGENT_HUB_URL?.trim());
  if (!optedIn) return null;
  const defaultFile = join(homeDir, ".local", "share", "agent-hub", "root.token");
  try {
    const content = readFileSync(defaultFile, "utf8").trim();
    return content || null;
  } catch {
    return null;
  }
}

/**
 * Validates Host, Origin, Sec-Fetch-Site, forwarding headers, and UI header / Bearer auth for cluster-graph routes,
 * mirroring `routes-terminal.ts` (`terminalHost`) to prevent cross-port / cross-origin confused-deputy attacks.
 */
export function validateAgentHubRequest(
  header: (name: string) => string | undefined,
  method: string,
  opts: { token?: string; env?: NodeJS.ProcessEnv } = {},
): { ok: true; host?: string } | { ok: false } {
  const env = opts.env ?? process.env;
  const upperMethod = method.toUpperCase();
  const isRead = upperMethod === "GET" || upperMethod === "HEAD";

  const forwarded = FORWARDING_HEADERS.some((name) => header(name) !== undefined);
  const allowProxied = env.ETUDE_ALLOW_PROXIED_AGENT_HUB === "1" || env.ETUDE_ALLOW_PROXIED_TERMINAL === "1";
  if (forwarded && !allowProxied) return { ok: false };

  const origin = header("origin")?.trim();
  if (origin?.toLowerCase() === "null") return { ok: false };

  const rawHost = (forwarded ? (header("x-forwarded-host") ?? header("host")) : header("host"))?.trim();
  const hasUiHeader = header("x-etude-cluster-ui") === "1";
  const hasValidBearer = Boolean(opts.token && header("authorization") === `Bearer ${opts.token}`);
  const nativeMobileOrigin =
    ((origin === "capacitor://localhost" || origin === "ionic://localhost") && (forwarded || hasValidBearer)) ||
    (origin === "https://localhost" && hasValidBearer);

  const site = header("sec-fetch-site");
  if (site !== undefined && site !== "same-origin" && site !== "none" && !(nativeMobileOrigin && site === "cross-site")) {
    return { ok: false };
  }
  if (!isRead && !hasUiHeader && !hasValidBearer) return { ok: false };

  if (!rawHost) return forwarded || origin !== undefined ? { ok: false } : { ok: true };
  if (!(forwarded ? AUTHORITY_RE : LOOPBACK_AUTHORITY_RE).test(rawHost)) return { ok: false };

  const safeBrowserRead = forwarded && isRead && origin === undefined && site === "same-origin";
  const proto = header("x-forwarded-proto");
  if (forwarded && proto !== undefined && proto !== "https" && proto !== "http") return { ok: false };
  const https = forwarded && (origin === `https://${rawHost}` || ((safeBrowserRead || nativeMobileOrigin) && proto !== "http"));
  const exactOriginMatch =
    origin === `http://${rawHost}` || origin === `https://${rawHost}` ||
    nativeMobileOrigin || (Boolean(opts.token) && origin === DESKTOP_ORIGIN);

  if (forwarded) {
    if (!safeBrowserRead) {
      if (!exactOriginMatch) return { ok: false };
      if (origin !== DESKTOP_ORIGIN && !nativeMobileOrigin && proto !== undefined && proto !== (https ? "https" : "http")) {
        return { ok: false };
      }
    }
  } else {
    if (origin !== undefined && !exactOriginMatch) return { ok: false };
    if (!isRead && origin === undefined && !hasValidBearer) return { ok: false };
  }

  const parsed = URL.parse(`${https ? "https://" : "http://"}${rawHost}`);
  if (!parsed || parsed.hostname.length > 253) return { ok: false };
  if (!parsed.hostname.startsWith("[") && !parsed.hostname.split(".").every((label) => DNS_LABEL_RE.test(label))) {
    return { ok: false };
  }
  return { ok: true, host: parsed.host };
}

/** Installs strict same-origin / loopback / anti-CSRF middleware on `/api/agent/cluster-graph*` (idempotent per app). */
export function agentHubGuard(
  app: Hono,
  opts: Pick<AgentHubBridgeOptions, "appOptions" | "token" | "localOnly" | "env" | "isHostAllowed"> = {},
) {
  if (guardedApps.has(app)) return;
  guardedApps.add(app);
  const token = effectiveToken(opts);
  const guard = async (c: Context, next: () => Promise<void>) => {
    const check = validateAgentHubRequest((name) => c.req.header(name), c.req.method, { token, env: opts.env });
    if (!check.ok) return c.json({ error: "Forbidden" }, 403, { "Cache-Control": "no-store" });
    if (check.host && check.host !== c.req.header("host")) {
      if (!(token && effectiveLocalOnly(opts) === false) && opts.isHostAllowed && !opts.isHostAllowed(check.host)) {
        return c.json({ error: `host "${check.host}" refused` }, 421, { "Cache-Control": "no-store" });
      }
      c.req.raw.headers.set("host", check.host);
    }
    c.header("Cache-Control", "no-store");
    return next();
  };
  app.use("/api/agent/cluster-graph", guard);
  app.use("/api/agent/cluster-graph/*", guard);
}

/** Validates path parameters forwarded into Agent Hub URLs to prevent path traversal. */
export function validateHubParam(raw: string, label: string): string {
  if (!SAFE_PARAM_RE.test(raw) || raw === "." || raw === ".." || raw.includes("..")) {
    throw new EtudeError(`Invalid ${label}`, 400);
  }
  return raw;
}

/** Classifies an agent's effective permission tier from its capabilities and role. */
export function classifyPermissionTier(
  capabilities: readonly string[],
  role: string,
  opts: { native?: boolean } = {},
): ClusterPermissionTier {
  if (capabilities.includes("*")) return "root";
  if (role.trim().toLowerCase() === "audience") return "blind-firewall";
  if (
    capabilities.some(
      (cap) =>
        cap === "etude:write" ||
        cap.startsWith("etude:write:") ||
        cap === "team_memory:write" ||
        cap === "media:image_generate",
    )
  ) {
    return "elevated";
  }
  if (capabilities.some((cap) => cap === "skills:write" || cap.startsWith("skills:write:"))) {
    return "role-skills";
  }
  return opts.native ? "native" : "view-only";
}

function normalizeRunState(rawState: unknown, rawStatus?: unknown): ClusterRunState {
  const status = str(rawStatus).toLowerCase();
  const state = str(rawState).toLowerCase();
  if (status === "revoked" || state === "revoked") return "revoked";
  if (VALID_RUN_STATES.has(state as ClusterRunState)) return state as ClusterRunState;
  if (state === "done" || state === "completed" || state === "succeeded" || state === "success") return "finished";
  if (state === "error" || state === "errored" || state === "crashed") return "failed";
  if (state === "stopped" || state === "cancelled" || state === "canceled" || state === "aborted" || state === "killed") return "halted";
  if (state === "pending" || state === "starting") return "queued";
  if (state === "active" || state === "in_progress") return "running";
  return status === "active" ? "idle" : "finished";
}

function normalizeNodeType(rawType: unknown, role: string, capabilities: readonly string[]): ClusterNodeType {
  const t = str(rawType).toLowerCase();
  if (VALID_NODE_TYPES.has(t as ClusterNodeType)) return t as ClusterNodeType;
  const r = role.trim().toLowerCase();
  if (capabilities.includes("*") || r === "root" || r === "coordinator") return "coordinator";
  return "worker";
}

function normalizeEdgeKind(rawKind: unknown): ClusterGraphEdge["kind"] | null {
  const k = str(rawKind);
  return VALID_EDGE_KINDS.has(k as ClusterGraphEdge["kind"]) ? (k as ClusterGraphEdge["kind"]) : null;
}

function normalizeEdgePreview(raw: unknown): string | undefined {
  const rawStr = str(raw);
  if (!rawStr) return undefined;
  let flattened = "";
  for (let i = 0; i < rawStr.length; i++) {
    const code = rawStr.charCodeAt(i);
    flattened += code < 32 || code === 127 || code === 0x85 || code === 0x2028 || code === 0x2029 ? " " : rawStr[i];
  }
  const clean = flattened.replace(/\s+/g, " ").trim();
  if (!clean) return undefined;
  return clean.length <= MAX_EDGE_PREVIEW_CHARS
    ? clean
    : `${clean.slice(0, MAX_EDGE_PREVIEW_CHARS - 1).trimEnd()}…`;
}

function normalizeNodeTask(raw: unknown): ClusterGraphNodeTask | undefined {
  if (!isRecord(raw)) return undefined;
  const taskId = str(raw.task_id ?? raw.taskId ?? raw.id);
  if (!taskId) return undefined;
  const rawExit = raw.exit_code ?? raw.exitCode;
  const exitCode = typeof rawExit === "number" && Number.isFinite(rawExit) ? Math.trunc(rawExit) : null;
  return {
    taskId,
    attempt: nonNegInt(raw.attempt, 1),
    maxRetries: nonNegInt(raw.max_retries ?? raw.maxRetries, 0),
    verifyStatus: str(raw.verify_status ?? raw.verifyStatus),
    exitCode,
    summary: str(raw.summary),
    error: str(raw.error),
    canHalt: Boolean(raw.can_halt ?? raw.canHalt),
    canRetry: Boolean(raw.can_retry ?? raw.canRetry),
  };
}

function computeElapsedSeconds(startedAt: string, finishedAt: string, nowMs: number): number {
  const startMs = parseIsoMs(startedAt);
  if (startMs === null) return 0;
  const endMs = parseIsoMs(finishedAt) ?? nowMs;
  return round2(Math.max(0, (endMs - startMs) / 1000));
}

function inferConversationBrain(
  conv: Conversation,
  agent: ClusterGraphAgentLike,
): { harness: string; model: string } {
  if (conv.model?.startsWith("agent:")) {
    return { harness: conv.model.slice(6) || "external", model: "" };
  }
  let profile: ReturnType<NonNullable<ClusterGraphAgentLike["profileOf"]>> | undefined;
  try {
    profile = agent.profileOf?.(conv.profile);
  } catch {
    profile = undefined;
  }
  if (profile?.brain?.kind === "external" && profile.brain.agent) {
    return { harness: profile.brain.agent, model: "" };
  }
  const model = conv.model || (profile?.brain?.kind === "model" ? profile.brain.model || "" : "");
  return { harness: "etude", model };
}

/** Merges raw Agent Hub graph telemetry with native Etude conversations and background tasks. */
export function mergeClusterGraph(
  hubRaw: unknown,
  hubConnected: boolean,
  agent: ClusterGraphAgentLike,
  nowMs = Date.now(),
): ClusterGraphSnapshot {
  const nowIso = new Date(nowMs).toISOString();
  const nodesById = new Map<string, ClusterGraphNode>();
  const roomsBySlug = new Map<string, ClusterGraphRoom>();
  const edgesById = new Map<string, ClusterGraphEdge>();
  const clusterLabels = new Map<string, string>();

  if (hubConnected && isRecord(hubRaw)) {
    const sidecarTasksByNode = new Map<string, ClusterGraphNodeTask>();
    const sidecarModelByNode = new Map<string, string>();
    if (Array.isArray(hubRaw.tasks)) {
      for (const item of hubRaw.tasks) {
        if (!isRecord(item)) continue;
        const parsed = normalizeNodeTask(item);
        const owner = str(item.agent_id ?? item.agentId ?? item.node_id ?? item.nodeId);
        if (parsed && owner && !sidecarTasksByNode.has(owner)) {
          sidecarTasksByNode.set(owner, parsed);
          const tm = str(item.model ?? item.model_name ?? item.modelName);
          if (tm) sidecarModelByNode.set(owner, tm);
        }
      }
    }

    if (Array.isArray(hubRaw.clusters)) {
      for (const rawCluster of hubRaw.clusters) {
        if (!isRecord(rawCluster)) continue;
        const cid = str(rawCluster.cluster_id ?? rawCluster.clusterId);
        const label = str(rawCluster.label ?? rawCluster.title);
        if (cid && label) clusterLabels.set(cid, label);
      }
    }

    if (Array.isArray(hubRaw.rooms)) {
      for (const rawRoom of hubRaw.rooms) {
        if (!isRecord(rawRoom)) continue;
        const slug = str(rawRoom.slug);
        if (!slug) continue;
        roomsBySlug.set(slug, {
          slug,
          title: str(rawRoom.title) || slug,
          topic: str(rawRoom.topic),
          visibility: rawRoom.visibility === "etude-team" ? "etude-team" : "private",
          status: str(rawRoom.status) || "active",
          etudeNoteId: str(rawRoom.etude_note_id ?? rawRoom.etudeNoteId),
          messageCount: nonNegInt(rawRoom.message_count ?? rawRoom.messageCount),
          artifactCount: nonNegInt(rawRoom.artifact_count ?? rawRoom.artifactCount),
          memberCount: nonNegInt(rawRoom.member_count ?? rawRoom.memberCount),
        });
      }
    }

    if (Array.isArray(hubRaw.nodes)) {
      for (const rawNode of hubRaw.nodes) {
        if (!isRecord(rawNode)) continue;
        const id = str(rawNode.id ?? rawNode.agent_id ?? rawNode.session_id);
        if (!id) continue;
        const role = str(rawNode.role) || "worker";
        const capabilities = strArray(rawNode.capabilities);
        const rooms = strArray(rawNode.rooms);
        const rawTaskObj = isRecord(rawNode.task)
          ? rawNode.task
          : isRecord(rawNode.managed_task)
            ? rawNode.managed_task
            : isRecord(rawNode.managedTask)
              ? rawNode.managedTask
              : undefined;
        const task = normalizeNodeTask(rawTaskObj) ?? sidecarTasksByNode.get(id);
        const taskModel = rawTaskObj ? str(rawTaskObj.model ?? rawTaskObj.model_name ?? rawTaskObj.modelName) : "";
        const taskLastOutput = rawTaskObj ? str(rawTaskObj.last_output_at ?? rawTaskObj.lastOutputAt) : "";

        const startedAt = str(rawNode.started_at ?? rawNode.startedAt ?? rawNode.created_at ?? rawNode.createdAt);
        const finishedAt = str(rawNode.finished_at ?? rawNode.finishedAt);
        const lastSeenAt = str(rawNode.last_seen_at ?? rawNode.lastSeenAt) || taskLastOutput;
        const rawElapsed = rawNode.elapsed_seconds ?? rawNode.elapsedSeconds;
        const elapsedSeconds =
          typeof rawElapsed === "number" && Number.isFinite(rawElapsed) && rawElapsed >= 0
            ? round2(rawElapsed)
            : computeElapsedSeconds(startedAt, finishedAt, nowMs);
        const conversationId = str(rawNode.conversation_id ?? rawNode.conversationId) || undefined;
        const model =
          str(rawNode.model ?? rawNode.model_name ?? rawNode.modelName) ||
          taskModel ||
          sidecarModelByNode.get(id) ||
          "";

        nodesById.set(id, {
          id,
          nodeType: normalizeNodeType(rawNode.node_type ?? rawNode.nodeType, role, capabilities),
          displayName: str(rawNode.display_name ?? rawNode.displayName) || id,
          role,
          harness: str(rawNode.harness) || "unknown",
          model,
          team: str(rawNode.team),
          runState: normalizeRunState(rawNode.run_state ?? rawNode.runState, rawNode.status),
          activity: str(rawNode.activity),
          capabilities,
          permissionTier: classifyPermissionTier(capabilities, role),
          rooms,
          parentId: str(rawNode.parent_id ?? rawNode.parentId),
          clusterId: str(rawNode.cluster_id ?? rawNode.clusterId),
          ...(conversationId ? { conversationId } : {}),
          startedAt,
          finishedAt,
          lastSeenAt,
          elapsedSeconds,
          messageCount: nonNegInt(rawNode.message_count ?? rawNode.messageCount),
          ...(task ? { task } : {}),
        });
      }
    }

    if (Array.isArray(hubRaw.edges)) {
      for (const rawEdge of hubRaw.edges) {
        if (!isRecord(rawEdge)) continue;
        const rawFrom = str(rawEdge.from);
        const rawTo = str(rawEdge.to);
        const kind = normalizeEdgeKind(rawEdge.kind);
        if (!rawFrom || !rawTo || !kind) continue;

        let from = rawFrom;
        let to = rawTo;
        let flipped = false;
        if (kind === "spawned_by") {
          const fromNode = nodesById.get(rawFrom);
          const toNode = nodesById.get(rawTo);
          // Live Agent Hub emits child -> parent (`fromNode.parentId === rawTo`).
          // Normalize all `spawned_by` edges to parent -> child for consistent graph layout.
          if (fromNode?.parentId && fromNode.parentId === rawTo && toNode?.parentId !== rawFrom) {
            from = rawTo;
            to = rawFrom;
            flipped = true;
          }
        }

        const id = flipped || !str(rawEdge.id) ? `${kind}:${from}->${to}` : str(rawEdge.id);
        const rawWeight = rawEdge.weight ?? rawEdge.count;
        const weight = typeof rawWeight === "number" && Number.isFinite(rawWeight) ? rawWeight : undefined;
        const label = str(rawEdge.label ?? rawEdge.notify_mode ?? rawEdge.notifyMode) || undefined;
        const lastMessageAt =
          kind === "messaged" ? str(rawEdge.lastMessageAt ?? rawEdge.last_at) || undefined : undefined;
        const lastMessagePreview =
          kind === "messaged"
            ? normalizeEdgePreview(rawEdge.lastMessagePreview ?? rawEdge.last_preview)
            : undefined;
        const rawRoomSlugs =
          kind === "messaged" ? strArray(rawEdge.roomSlugs ?? rawEdge.rooms ?? rawEdge.room_slugs) : [];
        const roomSlugs =
          rawRoomSlugs.length > 0
            ? [...new Set(rawRoomSlugs.map((slug) => slug.replace(/^#/, "")).filter(Boolean))]
            : undefined;
        const bidirectional =
          kind === "messaged" && typeof rawEdge.bidirectional === "boolean" ? rawEdge.bidirectional : undefined;
        edgesById.set(id, {
          id,
          from,
          to,
          kind,
          ...(weight !== undefined ? { weight } : {}),
          ...(label ? { label } : {}),
          ...(lastMessageAt ? { lastMessageAt } : {}),
          ...(lastMessagePreview ? { lastMessagePreview } : {}),
          ...(roomSlugs ? { roomSlugs } : {}),
          ...(bidirectional !== undefined ? { bidirectional } : {}),
        });
      }
    }
  }

  // Merge native Etude conversations and background tasks.
  let conversations: Conversation[] = [];
  try {
    conversations = agent.listConversations();
  } catch {
    conversations = [];
  }

  const bgConvIds = new Set<string>();
  try {
    for (const id of agent.backgroundConversationIds?.() ?? []) bgConvIds.add(id);
  } catch {
    // Best-effort hint; recent conversations are still inspected below.
  }

  const findHubMatchForConversation = (conv: Conversation): ClusterGraphNode | undefined => {
    const byConvPrefix = nodesById.get(`agy-${conv.id}`);
    if (byConvPrefix) return byConvPrefix;
    if (conv.acpSession) {
      const bySessionPrefix = nodesById.get(`agy-${conv.acpSession}`);
      if (bySessionPrefix) return bySessionPrefix;
      const bySessionDirect = nodesById.get(conv.acpSession);
      if (bySessionDirect) return bySessionDirect;
    }
    for (const node of nodesById.values()) {
      if (node.conversationId === conv.id) return node;
    }
    return undefined;
  };

  const findHubMatchForTask = (convId: string, taskId: string): ClusterGraphNode | undefined => {
    const direct =
      nodesById.get(taskId) ??
      nodesById.get(`agy-${taskId}`) ??
      nodesById.get(`task:${convId}:${taskId}`);
    if (direct) return direct;
    for (const node of nodesById.values()) {
      if (node.task?.taskId === taskId) return node;
    }
    return undefined;
  };

  const inspectIds: string[] = [];
  const metaByConv = conversations.map((conv, i) => {
    const matchedHubNode = findHubMatchForConversation(conv);
    const isRunning = Boolean(agent.runningTurn(conv.id));
    const shouldInspectTasks = i < MAX_NATIVE_CONVERSATIONS || bgConvIds.has(conv.id) || isRunning || Boolean(matchedHubNode);
    if (shouldInspectTasks) inspectIds.push(conv.id);
    return { conv, matchedHubNode, isRunning, shouldInspectTasks };
  });
  const batchedTasks = agent.backgroundTasksBatch?.(inspectIds) ?? null;

  for (const { conv, matchedHubNode, isRunning, shouldInspectTasks } of metaByConv) {
    let tasks: BackgroundTask[] = [];
    if (shouldInspectTasks) {
      try { tasks = batchedTasks ? (batchedTasks.get(conv.id) ?? []) : agent.backgroundTasks(conv.id); } catch { tasks = []; }
    }
    if (!matchedHubNode && !isRunning && tasks.length === 0) continue;

    const convTitle = conv.title?.trim() || "Agent chat";
    let convNodeId: string, clusterId: string, parentHarness: string;

    if (matchedHubNode) {
      matchedHubNode.conversationId = conv.id;
      matchedHubNode.nodeType = "coordinator";
      if (conv.title?.trim() && (!matchedHubNode.displayName || matchedHubNode.displayName === matchedHubNode.id || isRawSessionId(matchedHubNode.displayName))) {
        matchedHubNode.displayName = conv.title.trim();
      }
      if (isRunning || tasks.length > 0) {
        matchedHubNode.runState = "running";
        matchedHubNode.finishedAt = "";
        matchedHubNode.elapsedSeconds = computeElapsedSeconds(matchedHubNode.startedAt, "", nowMs);
        if (!matchedHubNode.activity) {
          matchedHubNode.activity = isRunning
            ? "Active turn"
            : `${tasks.length} background task${tasks.length === 1 ? "" : "s"}`;
        }
      } else if (
        matchedHubNode.runState === "running" ||
        matchedHubNode.runState === "waiting" ||
        matchedHubNode.runState === "queued"
      ) {
        matchedHubNode.runState = "finished";
        matchedHubNode.finishedAt = matchedHubNode.finishedAt || matchedHubNode.lastSeenAt || conv.updated || nowIso;
        matchedHubNode.elapsedSeconds = computeElapsedSeconds(matchedHubNode.startedAt, matchedHubNode.finishedAt, nowMs);
      }
      if (!matchedHubNode.clusterId) {
        matchedHubNode.clusterId = `chat:${conv.id}`;
      }
      // A conversation coordinator anchors its own thread cluster rather than hanging off a global auth principal.
      if (matchedHubNode.parentId && !nodesById.get(matchedHubNode.parentId)?.conversationId && nodesById.get(matchedHubNode.parentId)?.role === "root") {
        const staleEdgeId = `spawned_by:${matchedHubNode.parentId}->${matchedHubNode.id}`;
        edgesById.delete(staleEdgeId);
        matchedHubNode.parentId = "";
      }
      convNodeId = matchedHubNode.id;
      clusterId = matchedHubNode.clusterId;
      parentHarness = matchedHubNode.harness;
      if (conv.title?.trim() && !clusterLabels.has(clusterId)) {
        clusterLabels.set(clusterId, conv.title.trim());
      }
    } else {
      const brain = inferConversationBrain(conv, agent);
      convNodeId = `chat:${conv.id}`;
      clusterId = `chat:${conv.id}`;
      parentHarness = brain.harness;
      const validTaskStarts = tasks.map((t) => t.startedAt).filter((ms) => Number.isFinite(ms) && ms > 0);
      const startedAt =
        validTaskStarts.length > 0
          ? new Date(Math.min(...validTaskStarts)).toISOString()
          : conv.updated || conv.created || nowIso;
      const lastSeenAt = conv.updated || startedAt;
      const activity = isRunning
        ? "Active turn"
        : `${tasks.length} background task${tasks.length === 1 ? "" : "s"}`;

      nodesById.set(convNodeId, {
        id: convNodeId,
        nodeType: "coordinator",
        displayName: convTitle,
        role: "coordinator",
        harness: brain.harness,
        model: brain.model,
        team: "",
        runState: isRunning || tasks.length > 0 ? "running" : "idle",
        activity,
        capabilities: [],
        permissionTier: classifyPermissionTier([], "coordinator", { native: true }),
        rooms: [],
        parentId: "",
        clusterId,
        conversationId: conv.id,
        startedAt,
        finishedAt: "",
        lastSeenAt,
        elapsedSeconds: computeElapsedSeconds(startedAt, "", nowMs),
        messageCount: 0,
      });
      clusterLabels.set(clusterId, convTitle);
    }

    for (const task of tasks) {
      const existing = findHubMatchForTask(conv.id, task.id);
      if (existing) {
        existing.conversationId = conv.id;
        existing.clusterId = clusterId;
        if (existing.nodeType === "session") existing.nodeType = "subagent";
        if (existing.runState === "finished" || existing.runState === "idle") {
          existing.runState = "running";
          existing.finishedAt = "";
        }
        if (task.title?.trim() && (!existing.displayName || existing.displayName === existing.id || isRawSessionId(existing.displayName))) {
          existing.displayName = task.title.trim();
        }
        if (task.title?.trim() && !existing.activity) {
          existing.activity = task.title.trim();
        }
        if (existing.parentId && existing.parentId !== convNodeId) {
          edgesById.delete(`spawned_by:${existing.parentId}->${existing.id}`);
        }
        existing.parentId = convNodeId;
        const edgeId = `spawned_by:${convNodeId}->${existing.id}`;
        edgesById.set(edgeId, { id: edgeId, from: convNodeId, to: existing.id, kind: "spawned_by" });
        continue;
      }

      const taskNodeId = `task:${conv.id}:${task.id}`;
      const taskRole = task.kind?.trim() || "subagent";
      const taskStartedAt =
        Number.isFinite(task.startedAt) && task.startedAt > 0
          ? new Date(task.startedAt).toISOString()
          : conv.updated || nowIso;
      const taskElapsed =
        Number.isFinite(task.startedAt) && task.startedAt > 0
          ? round2(Math.max(0, (nowMs - task.startedAt) / 1000))
          : 0;
      const summary = task.title?.trim() || task.name || "";

      nodesById.set(taskNodeId, {
        id: taskNodeId,
        nodeType: "subagent",
        displayName: summary || task.id,
        role: taskRole,
        harness: parentHarness,
        model: "",
        team: "",
        runState: "running",
        activity: summary || "Running background task",
        capabilities: [],
        permissionTier: classifyPermissionTier([], taskRole, { native: true }),
        rooms: [],
        parentId: convNodeId,
        clusterId,
        conversationId: conv.id,
        startedAt: taskStartedAt,
        finishedAt: "",
        lastSeenAt: taskStartedAt,
        elapsedSeconds: taskElapsed,
        messageCount: 0,
        task: {
          taskId: task.id,
          attempt: 1,
          maxRetries: 0,
          verifyStatus: "",
          exitCode: null,
          summary,
          error: "",
          canHalt: false,
          canRetry: false,
        },
      });

      const edgeId = `spawned_by:${convNodeId}->${taskNodeId}`;
      edgesById.set(edgeId, {
        id: edgeId,
        from: convNodeId,
        to: taskNodeId,
        kind: "spawned_by",
      });
    }
  }

  // Clean up raw UUID session display names and drop service-only root auth anchors when real chat coordinators exist.
  const hasRealCoordinators = [...nodesById.values()].some((n) => Boolean(n.conversationId));
  const droppedRootIds = new Set<string>();
  for (const node of nodesById.values()) {
    if (isRawSessionId(node.displayName || node.id)) {
      node.displayName = humanizeSessionDisplayName(node);
    }
    if (
      hasRealCoordinators &&
      node.role === "root" &&
      !node.conversationId &&
      !node.task &&
      !node.clusterId &&
      node.parentId === ""
    ) {
      droppedRootIds.add(node.id);
    }
  }
  if (droppedRootIds.size > 0) {
    for (const id of droppedRootIds) nodesById.delete(id);
    for (const node of nodesById.values()) {
      if (node.parentId && droppedRootIds.has(node.parentId)) {
        node.parentId = "";
      }
    }
    for (const [edgeId, edge] of edgesById.entries()) {
      if (droppedRootIds.has(edge.from) || droppedRootIds.has(edge.to)) {
        edgesById.delete(edgeId);
      }
    }
  }

  const nodes = [...nodesById.values()];
  const rooms = [...roomsBySlug.values()];
  const edges = [...edgesById.values()];

  // Group nodes into clusters and compute aggregate progress counts.
  const clusterNodesMap = new Map<string, ClusterGraphNode[]>();
  for (const node of nodes) {
    if (!node.clusterId) continue;
    let list = clusterNodesMap.get(node.clusterId);
    if (!list) {
      list = [];
      clusterNodesMap.set(node.clusterId, list);
    }
    list.push(node);
  }

  const roomEdgesByNode = new Map<string, Set<string>>();
  for (const edge of edges) {
    if ((edge.kind === "member_of" || edge.kind === "subscribed_to") && edge.to && edge.to !== "*") {
      let set = roomEdgesByNode.get(edge.from);
      if (!set) {
        set = new Set<string>();
        roomEdgesByNode.set(edge.from, set);
      }
      set.add(edge.to);
    }
  }

  const clusters: ClusterGraphGroup[] = [];
  for (const [clusterId, groupNodes] of clusterNodesMap.entries()) {
    const nodeIds = groupNodes.map((n) => n.id);
    const roomSet = new Set<string>();
    let runningCount = 0;
    let waitingCount = 0;
    let stalledCount = 0;
    let finishedCount = 0;
    let haltedCount = 0;
    let failedCount = 0;
    let earliestStartMs: number | null = null;
    let earliestStartIso = "";
    let latestFinishedMs: number | null = null;
    let hasActive = false;

    for (const node of groupNodes) {
      for (const r of node.rooms) if (r && r !== "*") roomSet.add(r);
      for (const r of roomEdgesByNode.get(node.id) ?? []) roomSet.add(r);

      if (ACTIVE_RUN_STATES.has(node.runState)) hasActive = true;
      if (node.runState === "running") runningCount++;
      else if (node.runState === "waiting") waitingCount++;
      else if (node.runState === "stalled") stalledCount++;
      else if (node.runState === "finished") finishedCount++;
      else if (node.runState === "halted") haltedCount++;
      else if (node.runState === "failed") failedCount++;

      const startMs = parseIsoMs(node.startedAt);
      if (startMs !== null && (earliestStartMs === null || startMs < earliestStartMs)) {
        earliestStartMs = startMs;
        earliestStartIso = node.startedAt;
      }
      const finMs = parseIsoMs(node.finishedAt);
      if (finMs !== null && (latestFinishedMs === null || finMs > latestFinishedMs)) {
        latestFinishedMs = finMs;
      }
    }

    let elapsedSeconds = 0;
    if (earliestStartMs !== null) {
      if (hasActive) {
        elapsedSeconds = round2(Math.max(0, (nowMs - earliestStartMs) / 1000));
      } else if (latestFinishedMs !== null) {
        elapsedSeconds = round2(Math.max(0, (latestFinishedMs - earliestStartMs) / 1000));
      } else {
        elapsedSeconds = Math.max(0, ...groupNodes.map((n) => n.elapsedSeconds));
      }
    } else {
      elapsedSeconds = Math.max(0, ...groupNodes.map((n) => n.elapsedSeconds));
    }

    const label =
      clusterLabels.get(clusterId) ||
      roomsBySlug.get(clusterId)?.title ||
      groupNodes.find((n) => n.nodeType === "coordinator")?.displayName ||
      clusterId;

    clusters.push({
      clusterId,
      label,
      nodeIds,
      roomSlugs: [...roomSet],
      runningCount,
      waitingCount,
      stalledCount,
      finishedCount,
      haltedCount,
      failedCount,
      totalCount: groupNodes.length,
      startedAt: earliestStartIso,
      elapsedSeconds,
    });
  }

  let running = 0;
  let waiting = 0;
  let stalled = 0;
  let retrying = 0;
  let finished = 0;
  let halted = 0;
  let failed = 0;
  for (const node of nodes) {
    if (node.runState === "running") running++;
    else if (node.runState === "waiting") waiting++;
    else if (node.runState === "stalled") stalled++;
    else if (node.runState === "retrying") retrying++;
    else if (node.runState === "finished") finished++;
    else if (node.runState === "halted") halted++;
    else if (node.runState === "failed") failed++;
  }

  return {
    generatedAt: nowIso,
    hubConnected,
    summary: {
      running,
      waiting,
      stalled,
      retrying,
      finished,
      halted,
      failed,
      totalNodes: nodes.length,
      totalClusters: clusters.length,
      totalRooms: rooms.length,
    },
    clusters,
    rooms,
    nodes,
    edges,
  };
}

/** Deterministic structural hash of a snapshot (ignoring volatile clock ticks) for SSE diffing. */
export function snapshotHash(snapshot: ClusterGraphSnapshot): string {
  const stable = {
    hubConnected: snapshot.hubConnected,
    summary: snapshot.summary,
    clusters: snapshot.clusters.map(({ elapsedSeconds: _e, ...rest }) => rest),
    rooms: snapshot.rooms,
    nodes: snapshot.nodes.map(({ elapsedSeconds: _e, ...rest }) => rest),
    edges: snapshot.edges,
  };
  return createHash("sha256").update(JSON.stringify(stable)).digest("hex");
}

function validateStringListField(value: unknown, field: string, maxItems = 100): string[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value)) throw new EtudeError(`${field} must be an array of strings`, 400);
  if (value.length > maxItems) throw new EtudeError(`${field} must have at most ${maxItems} entries`, 400);
  const out: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string" || !entry.trim()) {
      throw new EtudeError(`${field} entries must be non-empty strings`, 400);
    }
    out.push(entry.trim());
  }
  return out;
}

/** Reads an upstream response body up to `maxBytes`; aborts and returns `null` if exceeded. */
async function readBoundedText(res: Response, maxBytes: number): Promise<string | null> {
  const declared = Number(res.headers.get("content-length") ?? Number.NaN);
  if (Number.isFinite(declared) && declared > maxBytes) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const reader = res.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const merged = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    merged.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(merged);
}

function truncateErrorSnippet(raw: string, maxChars = MAX_UPSTREAM_ERROR_CHARS): string {
  const trimmed = raw.trim();
  if (!trimmed) return "";
  return trimmed.length <= maxChars ? trimmed : trimmed.slice(0, maxChars);
}

interface HubFetchResult {
  ok: boolean;
  status: number;
  contentType: string;
  bodyText: string;
  json: unknown;
  hasJson: boolean;
  oversized?: boolean;
}

async function fetchAgentHub(
  path: string,
  init: { method?: string; jsonBody?: unknown; signal?: AbortSignal } = {},
  opts: AgentHubBridgeOptions = {},
): Promise<HubFetchResult | null> {
  const env = opts.env ?? process.env;
  const localOnly = effectiveLocalOnly(opts);
  if (!isAgentHubEnabled(env, { localOnly })) return null;

  const hubUrl = resolveHubUrl(env.ETUDE_AGENT_HUB_URL);
  if (!hubUrl) return null;

  const token = resolveHubToken(env, opts.homeDir ?? homedir(), { localOnly });
  const headers: Record<string, string> = { Accept: "application/json" };
  if (token) headers.Authorization = `Bearer ${token}`;
  let payload: string | undefined;
  if (init.jsonBody !== undefined) {
    headers["Content-Type"] = "application/json";
    payload = JSON.stringify(init.jsonBody);
  }

  const doFetch = opts.fetchImpl ?? globalThis.fetch;
  const timeoutMs = opts.timeoutMs ?? HUB_TIMEOUT_MS;
  const maxBytes = opts.maxResponseBytes ?? MAX_HUB_RESPONSE_BYTES;
  const timeoutSignal = AbortSignal.timeout(timeoutMs);
  const signal = init.signal ? AbortSignal.any([init.signal, timeoutSignal]) : timeoutSignal;
  try {
    const res = await doFetch(`${hubUrl}${path}`, {
      method: init.method ?? "GET",
      headers,
      body: payload,
      redirect: "error",
      signal,
    });
    const contentType = res.headers.get("content-type") ?? "";
    const bodyText = await readBoundedText(res, maxBytes);
    if (bodyText === null) {
      return {
        ok: false,
        status: 502,
        contentType: "",
        bodyText: "Agent Hub response exceeded size limit",
        json: undefined,
        hasJson: false,
        oversized: true,
      };
    }
    let json: unknown = undefined;
    let hasJson = false;
    if (bodyText.trim()) {
      try {
        json = JSON.parse(bodyText);
        hasJson = true;
      } catch {
        hasJson = false;
      }
    }
    return { ok: res.ok, status: res.status, contentType, bodyText, json, hasJson };
  } catch {
    return null;
  }
}

export async function buildClusterGraphSnapshot(
  agent: ClusterGraphAgentLike,
  opts: AgentHubBridgeOptions = {},
  signal?: AbortSignal,
): Promise<ClusterGraphSnapshot> {
  const res = await fetchAgentHub("/v1/graph", { method: "GET", signal }, opts);
  const connected = Boolean(res && res.ok && res.hasJson && isRecord(res.json));
  const nowMs = opts.now ? opts.now() : Date.now();
  return mergeClusterGraph(connected ? res!.json : null, connected, agent, nowMs);
}

function hubStatusCode(status: number): ContentfulStatusCode {
  if (status >= 200 && status <= 599 && status !== 204 && status !== 205 && status !== 304) {
    return status as ContentfulStatusCode;
  }
  return 502;
}

function proxyHubResponse(
  c: Context,
  res: HubFetchResult | null,
  allowPlainText = false,
) {
  const headers = { "Cache-Control": "no-store" };
  if (!res) return c.json({ error: "Agent Hub is unavailable", code: "hub_unavailable" }, 503, headers);
  if (res.oversized) {
    return c.json({ error: "Agent Hub response exceeded size limit", code: "hub_response_too_large" }, 502, headers);
  }
  if (res.status === 204) return c.body(null, 204, headers);
  if (res.hasJson) return c.json(res.json, hubStatusCode(res.status), headers);
  if (allowPlainText && res.ok && res.contentType.toLowerCase().includes("text/plain")) {
    return c.text(res.bodyText, hubStatusCode(res.status), headers);
  }
  const snippet = truncateErrorSnippet(res.bodyText);
  return c.json(
    { error: snippet || `Agent Hub returned ${res.status}`, code: "hub_upstream_error" },
    hubStatusCode(res.status),
    headers,
  );
}

interface GraphStreamSubscriber {
  lastSentAt: number;
  pushGraph(json: string): void;
  pushPing(): void;
}

/** Single coalesced poller shared across all active SSE streams (capped at `maxStreams`). */
class ClusterGraphBroadcaster {
  private readonly subscribers = new Set<GraphStreamSubscriber>();
  private readonly agent: ClusterGraphAgentLike;
  private readonly opts: AgentHubBridgeOptions;
  private readonly pollIntervalMs: number;
  private readonly pingIntervalMs: number;
  readonly maxStreams: number;

  private latestHash: string | null = null;
  private latestJson: string | null = null;
  private pollTimer: ReturnType<typeof setTimeout> | null = null;
  private pollInFlight: Promise<void> | null = null;
  private pollAbort: AbortController | null = null;

  constructor(agent: ClusterGraphAgentLike, opts: AgentHubBridgeOptions) {
    this.agent = agent;
    this.opts = opts;
    this.pollIntervalMs = opts.pollIntervalMs ?? SSE_POLL_INTERVAL_MS;
    this.pingIntervalMs = opts.pingIntervalMs ?? SSE_PING_INTERVAL_MS;
    this.maxStreams = opts.maxStreams ?? MAX_SSE_STREAMS;
  }

  get size(): number {
    return this.subscribers.size;
  }

  add(sub: GraphStreamSubscriber): boolean {
    if (this.subscribers.size >= this.maxStreams) return false;
    const wasEmpty = this.subscribers.size === 0;
    this.subscribers.add(sub);

    if (this.latestJson !== null) {
      sub.lastSentAt = Date.now();
      sub.pushGraph(this.latestJson);
    }

    if (wasEmpty) {
      this.triggerPoll();
    }
    return true;
  }

  remove(sub: GraphStreamSubscriber): void {
    if (!this.subscribers.delete(sub)) return;
    if (this.subscribers.size === 0) {
      this.stopPolling();
    }
  }

  private stopPolling(): void {
    if (this.pollTimer !== null) {
      clearTimeout(this.pollTimer);
      this.pollTimer = null;
    }
    if (this.pollAbort) {
      this.pollAbort.abort();
      this.pollAbort = null;
    }
    this.latestHash = null;
    this.latestJson = null;
  }

  private scheduleNext(): void {
    if (this.subscribers.size === 0 || this.pollTimer !== null) return;
    this.pollTimer = setTimeout(() => {
      this.pollTimer = null;
      this.triggerPoll();
    }, this.pollIntervalMs);
    this.pollTimer.unref?.();
  }

  private triggerPoll(): void {
    if (this.subscribers.size === 0 || this.pollInFlight !== null) return;
    const ctl = new AbortController();
    this.pollAbort = ctl;
    const run = (async () => {
      try {
        const snapshot = await buildClusterGraphSnapshot(this.agent, this.opts, ctl.signal);
        if (ctl.signal.aborted || this.subscribers.size === 0) return;

        const nextHash = snapshotHash(snapshot);
        const now = Date.now();
        if (nextHash !== this.latestHash || this.latestJson === null) {
          const json = JSON.stringify(snapshot);
          this.latestHash = nextHash;
          this.latestJson = json;
          for (const sub of this.subscribers) {
            sub.lastSentAt = now;
            sub.pushGraph(json);
          }
        } else {
          for (const sub of this.subscribers) {
            if (now - sub.lastSentAt >= this.pingIntervalMs) {
              sub.lastSentAt = now;
              sub.pushPing();
            }
          }
        }
      } catch {
        // Poll errors are isolated from stream liveness; next tick retries cleanly.
      } finally {
        if (this.pollAbort === ctl) this.pollAbort = null;
        this.pollInFlight = null;
        if (this.subscribers.size > 0) this.scheduleNext();
      }
    })();
    this.pollInFlight = run;
  }
}

export function registerAgentHubRoutes(
  app: Hono,
  agent: ClusterGraphAgentLike,
  opts: AgentHubBridgeOptions = {},
) {
  agentHubGuard(app, opts);
  const broadcaster = new ClusterGraphBroadcaster(agent, opts);

  app.get("/api/agent/cluster-graph", async (c) => {
    const snapshot = await buildClusterGraphSnapshot(agent, opts, c.req.raw.signal);
    return c.json(snapshot, 200, { "Cache-Control": "no-store" });
  });

  app.get("/api/agent/cluster-graph/events", (c) => {
    c.header("Cache-Control", "no-store");
    if (broadcaster.size >= broadcaster.maxStreams) {
      return c.json({ error: "too_many_streams" }, 503, { "Cache-Control": "no-store" });
    }

    let pendingGraph: string | null = null;
    let pendingPing = false;
    let gone = false;
    let wake: (() => void) | null = null;

    const subscriber: GraphStreamSubscriber = {
      lastSentAt: Date.now(),
      pushGraph(json: string) {
        pendingGraph = json;
        pendingPing = false;
        wake?.();
      },
      pushPing() {
        if (pendingGraph === null) {
          pendingPing = true;
          wake?.();
        }
      },
    };

    if (!broadcaster.add(subscriber)) {
      return c.json({ error: "too_many_streams" }, 503, { "Cache-Control": "no-store" });
    }

    let cleaned = false;
    const cleanup = () => {
      if (cleaned) return;
      cleaned = true;
      gone = true;
      broadcaster.remove(subscriber);
      c.req.raw.signal?.removeEventListener("abort", cleanup);
      wake?.();
    };
    c.req.raw.signal?.addEventListener("abort", cleanup, { once: true });

    return streamSSE(c, async (sse) => {
      sse.onAbort(cleanup);
      try {
        while (!gone) {
          if (pendingGraph !== null) {
            const payload = pendingGraph;
            pendingGraph = null;
            await sse.writeSSE({ event: "graph", data: payload });
            continue;
          }
          if (pendingPing) {
            pendingPing = false;
            await sse.write(": ping\n\n");
            continue;
          }
          await new Promise<void>((resolve) => {
            if (gone || pendingGraph !== null || pendingPing) return resolve();
            wake = () => {
              wake = null;
              resolve();
            };
          });
        }
      } catch {
        // Client disconnected.
      } finally {
        cleanup();
      }
    });
  });

  app.get("/api/agent/cluster-graph/rooms/:slug", async (c) => {
    const slug = validateHubParam(c.req.param("slug"), "room slug");
    const res = await fetchAgentHub(
      `/v1/rooms/${encodeURIComponent(slug)}`,
      { method: "GET", signal: c.req.raw.signal },
      opts,
    );
    return proxyHubResponse(c, res);
  });

  app.post("/api/agent/cluster-graph/rooms/:slug/steer", async (c) => {
    const slug = validateHubParam(c.req.param("slug"), "room slug");
    const b = await body<{ body?: unknown; mentions?: unknown }>(c);
    if (typeof b.body !== "string") throw new EtudeError("body must be a non-empty string", 400);
    const text = b.body.trim();
    if (!text) throw new EtudeError("body must be a non-empty string", 400);
    if (text.length > MAX_STEER_BODY_CHARS) {
      throw new EtudeError(`body must be ${MAX_STEER_BODY_CHARS} characters or fewer`, 400);
    }
    const mentions = validateStringListField(b.mentions, "mentions", MAX_MENTIONS);

    const payload: Record<string, unknown> = {
      body: text,
      kind: "human_steer",
      priority: "high",
      source: "etude-ui",
    };
    if (mentions !== undefined) payload.mentions = mentions;

    const res = await fetchAgentHub(
      `/v1/rooms/${encodeURIComponent(slug)}/messages`,
      { method: "POST", jsonBody: payload, signal: c.req.raw.signal },
      opts,
    );
    return proxyHubResponse(c, res);
  });

  app.patch("/api/agent/cluster-graph/agents/:id/permissions", async (c) => {
    const id = validateHubParam(c.req.param("id"), "agent id");
    const b = await body<Record<string, unknown>>(c);
    const grantCapabilities = validateStringListField(
      b.grantCapabilities ?? b.grant_capabilities,
      "grantCapabilities",
    );
    const revokeCapabilities = validateStringListField(
      b.revokeCapabilities ?? b.revoke_capabilities,
      "revokeCapabilities",
    );
    const addRooms = validateStringListField(b.addRooms ?? b.add_rooms, "addRooms");
    const removeRooms = validateStringListField(b.removeRooms ?? b.remove_rooms, "removeRooms");

    const payload: Record<string, string[]> = {};
    if (grantCapabilities !== undefined) payload.grant_capabilities = grantCapabilities;
    if (revokeCapabilities !== undefined) payload.revoke_capabilities = revokeCapabilities;
    if (addRooms !== undefined) payload.add_rooms = addRooms;
    if (removeRooms !== undefined) payload.remove_rooms = removeRooms;

    if (Object.keys(payload).length === 0) {
      throw new EtudeError(
        "Provide at least one of grantCapabilities, revokeCapabilities, addRooms, or removeRooms",
        400,
      );
    }

    const res = await fetchAgentHub(
      `/v1/tokens/${encodeURIComponent(id)}/permissions`,
      { method: "PATCH", jsonBody: payload, signal: c.req.raw.signal },
      opts,
    );
    return proxyHubResponse(c, res);
  });

  app.post("/api/agent/cluster-graph/tasks/:taskId/control", async (c) => {
    const taskId = validateHubParam(c.req.param("taskId"), "task id");
    const b = await body<{
      action?: unknown;
      reason?: unknown;
      promptExtra?: unknown;
      prompt_extra?: unknown;
    }>(c);
    if (b.action !== "halt" && b.action !== "retry") {
      throw new EtudeError("action must be 'halt' or 'retry'", 400);
    }

    const payload: Record<string, string> = {};
    if (b.reason !== undefined) {
      if (typeof b.reason !== "string") throw new EtudeError("reason must be a string", 400);
      const reason = b.reason.trim();
      if (reason.length > MAX_REASON_CHARS) {
        throw new EtudeError(`reason must be ${MAX_REASON_CHARS} characters or fewer`, 400);
      }
      if (reason) payload.reason = reason;
    }

    const rawPromptExtra = b.promptExtra ?? b.prompt_extra;
    if (b.action === "retry" && rawPromptExtra !== undefined) {
      if (typeof rawPromptExtra !== "string") throw new EtudeError("promptExtra must be a string", 400);
      const promptExtra = rawPromptExtra.trim();
      if (promptExtra.length > MAX_STEER_BODY_CHARS) {
        throw new EtudeError(`promptExtra must be ${MAX_STEER_BODY_CHARS} characters or fewer`, 400);
      }
      if (promptExtra) payload.prompt_extra = promptExtra;
    }

    const res = await fetchAgentHub(
      `/v1/tasks/${encodeURIComponent(taskId)}/${b.action}`,
      { method: "POST", jsonBody: payload, signal: c.req.raw.signal },
      opts,
    );
    return proxyHubResponse(c, res);
  });

  app.get("/api/agent/cluster-graph/tasks/:taskId/logs", async (c) => {
    const taskId = validateHubParam(c.req.param("taskId"), "task id");
    const rawTail = c.req.query("tail");
    let query = "";
    if (rawTail !== undefined && rawTail !== "") {
      if (!/^\d+$/.test(rawTail)) throw new EtudeError("tail must be a positive integer", 400);
      const parsed = Number(rawTail);
      if (!Number.isSafeInteger(parsed) || parsed < 1) {
        throw new EtudeError("tail must be a positive integer", 400);
      }
      query = `?tail=${Math.min(parsed, MAX_TAIL_LINES)}`;
    }

    const res = await fetchAgentHub(
      `/v1/tasks/${encodeURIComponent(taskId)}/logs${query}`,
      { method: "GET", signal: c.req.raw.signal },
      opts,
    );
    return proxyHubResponse(c, res, true);
  });
}
