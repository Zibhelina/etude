// Typed client and live SSE/polling stream for the Agent Cluster Graph (/api/agent/cluster-graph/*).
// Aligns directly with `src/server/routes-agent-hub.ts`.
import { jsonFetch, safeJsonParse } from "@/lib/http";
import { withBase } from "@/lib/router";
import { etudeFetch, withApiToken } from "@/lib/transport";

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
  /** Enriched metadata populated for synthesized room nodes. */
  roomSlug?: string;
  etudeNoteId?: string;
  visibility?: "etude-team" | "private";
  artifactCount?: number;
  memberCount?: number;
  topic?: string;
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

export interface ClusterGraphSummary {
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
}

export interface ClusterGraphSnapshot {
  generatedAt: string;
  hubConnected: boolean;
  summary: ClusterGraphSummary;
  clusters: ClusterGraphGroup[];
  rooms: ClusterGraphRoom[];
  nodes: ClusterGraphNode[];
  edges: ClusterGraphEdge[];
}

export interface RoomMessage {
  id: string;
  author: string;
  authorRole?: string | null;
  kind: "message" | "human_steer" | "artifact" | "system" | string;
  body: string;
  mentions?: string[];
  createdAt: number;
}

export interface RoomArtifact {
  id: string;
  title: string;
  kind?: string | null;
  url?: string | null;
  noteId?: string | null;
  path?: string | null;
  summary?: string | null;
  author?: string | null;
  createdAt?: number | null;
}

export interface RoomMember {
  id: string;
  displayName: string;
  role?: string | null;
  runState?: ClusterRunState;
}

export interface RoomDetailResponse {
  room: ClusterGraphRoom;
  messages: RoomMessage[];
  artifacts: RoomArtifact[];
  members: RoomMember[];
}

export interface SteerRoomInput {
  body: string;
  mentions?: string[];
}

export interface UpdatePermissionsInput {
  grantCapabilities?: string[];
  revokeCapabilities?: string[];
  addRooms?: string[];
  removeRooms?: string[];
}

export interface TaskControlInput {
  action: "halt" | "retry";
  reason?: string;
  promptExtra?: string;
}

export interface TaskLogsResponse {
  lines: string[];
  text: string;
}

export type StreamStatus = "connecting" | "live" | "polling" | "offline";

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

const VALID_NODE_TYPES = new Set<ClusterNodeType>(["coordinator", "worker", "subagent", "session", "room"]);

const VALID_TIERS = new Set<ClusterPermissionTier>([
  "root",
  "elevated",
  "role-skills",
  "view-only",
  "blind-firewall",
  "native",
]);

const VALID_EDGE_KINDS = new Set<ClusterGraphEdge["kind"]>([
  "spawned_by",
  "member_of",
  "subscribed_to",
  "messaged",
]);

function str(v: unknown): string {
  return typeof v === "string" ? v.trim() : "";
}

function strArr(v: unknown): string[] {
  if (!Array.isArray(v)) return [];
  return v.filter((x): x is string => typeof x === "string" && x.trim().length > 0).map((x) => x.trim());
}

function num(v: unknown, fallback = 0): number {
  return typeof v === "number" && Number.isFinite(v) ? v : fallback;
}

export function parseTimestampMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value > 1e11 ? value : value * 1000;
  }
  if (typeof value === "string" && value.trim()) {
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
    const asNum = Number(value);
    if (Number.isFinite(asNum)) return asNum > 1e11 ? asNum : asNum * 1000;
  }
  return null;
}

function normalizeRunState(raw: unknown): ClusterRunState {
  const s = str(raw).toLowerCase();
  if (VALID_RUN_STATES.has(s as ClusterRunState)) return s as ClusterRunState;
  if (s === "done" || s === "completed" || s === "succeeded") return "finished";
  if (s === "error" || s === "errored") return "failed";
  if (s === "stopped" || s === "cancelled" || s === "canceled" || s === "aborted") return "halted";
  if (s === "active" || s === "in_progress") return "running";
  if (s === "pending") return "queued";
  return "idle";
}

function normalizeNodeType(raw: unknown): ClusterNodeType {
  const t = str(raw).toLowerCase();
  if (VALID_NODE_TYPES.has(t as ClusterNodeType)) return t as ClusterNodeType;
  if (t === "chat") return "session";
  if (t === "channel") return "room";
  return "worker";
}

function normalizeTier(raw: unknown): ClusterPermissionTier {
  const t = str(raw).toLowerCase().replace(/_/g, "-");
  if (VALID_TIERS.has(t as ClusterPermissionTier)) return t as ClusterPermissionTier;
  if (t === "role-rw") return "role-skills";
  return "view-only";
}

function normalizeRoom(raw: Record<string, unknown>): ClusterGraphRoom {
  const slug = str(raw.slug ?? raw.id).replace(/^#/, "");
  return {
    slug,
    title: str(raw.title ?? raw.name) || slug,
    topic: str(raw.topic),
    visibility: raw.visibility === "etude-team" ? "etude-team" : "private",
    status: str(raw.status) || "active",
    etudeNoteId: str(raw.etudeNoteId ?? raw.etude_note_id),
    messageCount: num(raw.messageCount ?? raw.message_count, 0),
    artifactCount: num(raw.artifactCount ?? raw.artifact_count, 0),
    memberCount: num(raw.memberCount ?? raw.member_count, 0),
  };
}

function normalizeTask(raw: unknown): ClusterGraphNodeTask | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const r = raw as Record<string, unknown>;
  const taskId = str(r.taskId ?? r.task_id ?? r.id);
  if (!taskId) return undefined;
  const rawExit = r.exitCode ?? r.exit_code;
  return {
    taskId,
    attempt: Math.max(1, Math.trunc(num(r.attempt, 1))),
    maxRetries: Math.max(0, Math.trunc(num(r.maxRetries ?? r.max_retries, 0))),
    verifyStatus: str(r.verifyStatus ?? r.verify_status),
    exitCode: typeof rawExit === "number" && Number.isFinite(rawExit) ? Math.trunc(rawExit) : null,
    summary: str(r.summary),
    error: str(r.error),
    canHalt: Boolean(r.canHalt ?? r.can_halt),
    canRetry: Boolean(r.canRetry ?? r.can_retry),
  };
}

const CLUSTER_UI_HEADERS = { "X-Etude-Cluster-UI": "1" };

function idStr(v: unknown): string {
  if (typeof v === "string") return v.trim();
  if (typeof v === "number" && Number.isFinite(v)) return String(v);
  return "";
}

function normalizeNode(raw: Record<string, unknown>): ClusterGraphNode {
  const id = str(raw.id);
  const nodeType = normalizeNodeType(raw.nodeType ?? raw.node_type ?? raw.kind);
  const taskObj = raw.task ?? raw.managed_task ?? raw.managedTask;
  const task = normalizeTask(taskObj);
  const taskRec = taskObj && typeof taskObj === "object" ? (taskObj as Record<string, unknown>) : null;
  const rooms = strArr(raw.rooms).map((r) => r.replace(/^#/, ""));
  const capabilities = strArr(raw.capabilities);
  const conversationId = str(raw.conversationId ?? raw.conversation_id) || undefined;

  return {
    id,
    nodeType,
    displayName: str(raw.displayName ?? raw.display_name ?? raw.name) || id,
    role: str(raw.role),
    harness: str(raw.harness),
    model: str(raw.model ?? raw.model_name ?? raw.modelName ?? taskRec?.model),
    team: str(raw.team),
    runState: normalizeRunState(raw.runState ?? raw.run_state ?? raw.state),
    activity: str(raw.activity),
    capabilities,
    permissionTier: normalizeTier(raw.permissionTier ?? raw.permission_tier),
    rooms,
    parentId: str(raw.parentId ?? raw.parent_id),
    clusterId: str(raw.clusterId ?? raw.cluster_id),
    ...(conversationId ? { conversationId } : {}),
    startedAt: str(raw.startedAt ?? raw.started_at),
    finishedAt: str(raw.finishedAt ?? raw.finished_at),
    lastSeenAt: str(raw.lastSeenAt ?? raw.last_seen_at),
    elapsedSeconds: Math.max(0, num(raw.elapsedSeconds ?? raw.elapsed_seconds, 0)),
    messageCount: Math.max(0, Math.trunc(num(raw.messageCount ?? raw.message_count, 0))),
    ...(task ? { task } : {}),
  };
}

const MAX_EDGE_PREVIEW_CHARS = 140;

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

function normalizeEdge(raw: Record<string, unknown>, idx: number): ClusterGraphEdge | null {
  const from = str(raw.from ?? raw.source);
  const to = str(raw.to ?? raw.target);
  const rawKind = str(raw.kind ?? raw.type);
  const kind: ClusterGraphEdge["kind"] = VALID_EDGE_KINDS.has(rawKind as ClusterGraphEdge["kind"])
    ? (rawKind as ClusterGraphEdge["kind"])
    : "spawned_by";
  if (!from || !to) return null;
  const id = str(raw.id) || `${kind}:${from}->${to}:${idx}`;
  const rawWeight = raw.weight ?? raw.count;
  const lastMessageAt =
    kind === "messaged" ? str(raw.lastMessageAt ?? raw.last_at) || undefined : undefined;
  const lastMessagePreview =
    kind === "messaged" ? normalizeEdgePreview(raw.lastMessagePreview ?? raw.last_preview) : undefined;
  const rawRoomSlugs =
    kind === "messaged" ? strArr(raw.roomSlugs ?? raw.rooms ?? raw.room_slugs) : [];
  const roomSlugs =
    rawRoomSlugs.length > 0
      ? [...new Set(rawRoomSlugs.map((slug) => slug.replace(/^#/, "")).filter(Boolean))]
      : undefined;
  const bidirectional =
    kind === "messaged" && typeof raw.bidirectional === "boolean" ? raw.bidirectional : undefined;
  return {
    id,
    from,
    to,
    kind,
    ...(typeof rawWeight === "number" && Number.isFinite(rawWeight) ? { weight: rawWeight } : {}),
    ...(str(raw.label) ? { label: str(raw.label) } : {}),
    ...(lastMessageAt ? { lastMessageAt } : {}),
    ...(lastMessagePreview ? { lastMessagePreview } : {}),
    ...(roomSlugs ? { roomSlugs } : {}),
    ...(bidirectional !== undefined ? { bidirectional } : {}),
  };
}

export function normalizeClusterGraphSnapshot(input: unknown): ClusterGraphSnapshot {
  const raw = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;

  const clusters: ClusterGraphGroup[] = Array.isArray(raw.clusters)
    ? raw.clusters
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === "object"))
        .map((c) => {
          const clusterId = str(c.clusterId ?? c.cluster_id ?? c.id);
          return {
            clusterId,
            label: str(c.label ?? c.title) || clusterId,
            nodeIds: strArr(c.nodeIds ?? c.node_ids),
            roomSlugs: strArr(c.roomSlugs ?? c.room_slugs).map((s) => s.replace(/^#/, "")),
            runningCount: Math.max(0, Math.trunc(num(c.runningCount ?? c.running_count, 0))),
            waitingCount: Math.max(0, Math.trunc(num(c.waitingCount ?? c.waiting_count, 0))),
            stalledCount: Math.max(0, Math.trunc(num(c.stalledCount ?? c.stalled_count, 0))),
            finishedCount: Math.max(0, Math.trunc(num(c.finishedCount ?? c.finished_count, 0))),
            haltedCount: Math.max(0, Math.trunc(num(c.haltedCount ?? c.halted_count, 0))),
            failedCount: Math.max(0, Math.trunc(num(c.failedCount ?? c.failed_count, 0))),
            totalCount: Math.max(0, Math.trunc(num(c.totalCount ?? c.total_count, 0))),
            startedAt: str(c.startedAt ?? c.started_at),
            elapsedSeconds: Math.max(0, num(c.elapsedSeconds ?? c.elapsed_seconds, 0)),
          };
        })
        .filter((c) => c.clusterId.length > 0)
    : [];

  const rooms: ClusterGraphRoom[] = Array.isArray(raw.rooms)
    ? raw.rooms
        .filter((r): r is Record<string, unknown> => Boolean(r && typeof r === "object"))
        .map(normalizeRoom)
        .filter((r) => r.slug.length > 0)
    : [];

  const nodes: ClusterGraphNode[] = Array.isArray(raw.nodes)
    ? raw.nodes
        .filter((n): n is Record<string, unknown> => Boolean(n && typeof n === "object"))
        .map(normalizeNode)
        .filter((n) => n.id.length > 0)
    : [];

  const edges: ClusterGraphEdge[] = Array.isArray(raw.edges)
    ? raw.edges
        .filter((e): e is Record<string, unknown> => Boolean(e && typeof e === "object"))
        .map(normalizeEdge)
        .filter((e): e is ClusterGraphEdge => e !== null)
    : [];

  const rawSummary = (raw.summary && typeof raw.summary === "object" ? raw.summary : {}) as Record<string, unknown>;
  const countState = (st: ClusterRunState) => nodes.filter((n) => n.nodeType !== "room" && n.runState === st).length;

  const summary: ClusterGraphSummary = {
    running: Math.trunc(num(rawSummary.running, countState("running"))),
    waiting: Math.trunc(num(rawSummary.waiting, countState("waiting"))),
    stalled: Math.trunc(num(rawSummary.stalled, countState("stalled"))),
    retrying: Math.trunc(num(rawSummary.retrying, countState("retrying"))),
    finished: Math.trunc(num(rawSummary.finished, countState("finished"))),
    halted: Math.trunc(num(rawSummary.halted, countState("halted"))),
    failed: Math.trunc(num(rawSummary.failed, countState("failed"))),
    totalNodes: Math.trunc(num(rawSummary.totalNodes, nodes.length)),
    totalClusters: Math.trunc(num(rawSummary.totalClusters, clusters.length)),
    totalRooms: Math.trunc(num(rawSummary.totalRooms, rooms.length)),
  };

  return {
    generatedAt: str(raw.generatedAt ?? raw.generated_at) || new Date().toISOString(),
    hubConnected: Boolean(raw.hubConnected ?? raw.hub_connected),
    summary,
    clusters,
    rooms,
    nodes,
    edges,
  };
}

function errorMessageFrom(data: unknown, fallback: string): string {
  if (data && typeof data === "object") {
    const rec = data as Record<string, unknown>;
    if (typeof rec.error === "string" && rec.error.trim()) return rec.error;
    if (typeof rec.message === "string" && rec.message.trim()) return rec.message;
  }
  return fallback;
}

export async function fetchClusterGraph(signal?: AbortSignal): Promise<ClusterGraphSnapshot> {
  const { res, data } = await jsonFetch<unknown>("GET", "/api/agent/cluster-graph", undefined, { signal });
  if (!res.ok) {
    throw new Error(errorMessageFrom(data, `Could not load cluster graph (${res.status})`));
  }
  return normalizeClusterGraphSnapshot(data);
}

export async function fetchClusterRoom(slug: string, signal?: AbortSignal): Promise<RoomDetailResponse> {
  const cleanSlug = slug.replace(/^#/, "");
  const { res, data } = await jsonFetch<Record<string, unknown>>(
    "GET",
    `/api/agent/cluster-graph/rooms/${encodeURIComponent(cleanSlug)}`,
    undefined,
    { signal },
  );
  if (!res.ok) {
    throw new Error(errorMessageFrom(data, `Could not load channel #${cleanSlug} (${res.status})`));
  }
  const rec = data ?? {};
  const roomObj = (rec.room && typeof rec.room === "object" ? rec.room : { slug: cleanSlug }) as Record<string, unknown>;
  const messages: RoomMessage[] = Array.isArray(rec.messages)
    ? rec.messages
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object"))
        .map((m, i) => ({
          id: idStr(m.id ?? m.message_id) || `msg-${i}`,
          author:
            str(m.author_display_name ?? m.sender_id ?? m.sender ?? m.author ?? m.from_agent ?? m.from) || "agent",
          authorRole: str(m.authorRole ?? m.author_role ?? m.sender_role ?? m.role) || null,
          kind: str(m.kind ?? m.type) || "message",
          body: typeof m.body === "string" ? m.body : typeof m.text === "string" ? m.text : typeof m.content === "string" ? m.content : "",
          mentions: Array.isArray(m.mentions) ? m.mentions.map(String) : undefined,
          createdAt: parseTimestampMs(m.createdAt ?? m.created_at ?? m.timestamp) ?? Date.now(),
        }))
    : [];
  const artifacts: RoomArtifact[] = Array.isArray(rec.artifacts)
    ? rec.artifacts
        .filter((a): a is Record<string, unknown> => Boolean(a && typeof a === "object"))
        .map((a, i) => ({
          id: idStr(a.id) || `art-${i}`,
          title: str(a.title ?? a.name ?? a.label) || "Artifact",
          kind: str(a.kind) || null,
          url: str(a.url) || null,
          noteId: str(a.noteId ?? a.etudeNoteId ?? a.etude_note_id) || null,
          path: str(a.path) || null,
          summary: str(a.summary ?? a.note) || null,
          author: str(a.author ?? a.added_by ?? a.created_by) || null,
          createdAt: parseTimestampMs(a.createdAt ?? a.created_at),
        }))
    : [];
  const members: RoomMember[] = Array.isArray(rec.members)
    ? rec.members
        .filter((m): m is Record<string, unknown> => Boolean(m && typeof m === "object"))
        .map((m) => ({
          id: str(m.id ?? m.agent_id ?? m.agentId),
          displayName: str(m.displayName ?? m.display_name ?? m.name ?? m.agent_id ?? m.id),
          role: str(m.role) || null,
          runState: m.run_state || m.runState || m.state ? normalizeRunState(m.run_state ?? m.runState ?? m.state) : undefined,
        }))
        .filter((m) => m.id.length > 0)
    : [];
  return {
    room: normalizeRoom(roomObj),
    messages,
    artifacts,
    members,
  };
}

export async function steerClusterRoom(slug: string, input: SteerRoomInput): Promise<{ ok: boolean }> {
  const cleanSlug = slug.replace(/^#/, "");
  const { res, data } = await jsonFetch<Record<string, unknown>>(
    "POST",
    `/api/agent/cluster-graph/rooms/${encodeURIComponent(cleanSlug)}/steer`,
    input,
    { headers: CLUSTER_UI_HEADERS },
  );
  if (!res.ok) {
    throw new Error(errorMessageFrom(data, `Failed to send steer (${res.status})`));
  }
  return { ok: true };
}

export async function patchAgentPermissions(
  agentId: string,
  patch: UpdatePermissionsInput,
): Promise<{ ok: boolean; capabilities?: string[] }> {
  const { res, data } = await jsonFetch<Record<string, unknown>>(
    "PATCH",
    `/api/agent/cluster-graph/agents/${encodeURIComponent(agentId)}/permissions`,
    patch,
    { headers: CLUSTER_UI_HEADERS },
  );
  if (!res.ok) {
    throw new Error(errorMessageFrom(data, `Could not update permissions (${res.status})`));
  }
  const agentRec = data?.agent && typeof data.agent === "object" ? (data.agent as Record<string, unknown>) : null;
  const caps = Array.isArray(data?.capabilities)
    ? data.capabilities.map(String)
    : Array.isArray(agentRec?.capabilities)
      ? agentRec.capabilities.map(String)
      : undefined;
  return { ok: true, capabilities: caps };
}

export async function controlClusterTask(taskId: string, input: TaskControlInput): Promise<{ ok: boolean }> {
  const { res, data } = await jsonFetch<Record<string, unknown>>(
    "POST",
    `/api/agent/cluster-graph/tasks/${encodeURIComponent(taskId)}/control`,
    input,
    { headers: CLUSTER_UI_HEADERS },
  );
  if (!res.ok) {
    throw new Error(errorMessageFrom(data, `Task ${input.action} failed (${res.status})`));
  }
  return { ok: true };
}

export async function fetchTaskLogs(taskId: string, tail = 120, signal?: AbortSignal): Promise<TaskLogsResponse> {
  const res = await etudeFetch(
    `/api/agent/cluster-graph/tasks/${encodeURIComponent(taskId)}/logs?tail=${encodeURIComponent(String(tail))}`,
    { method: "GET", signal },
  );
  const rawText = await res.text();
  const parsed = safeJsonParse<Record<string, unknown>>(rawText);
  if (!res.ok) {
    throw new Error(errorMessageFrom(parsed, rawText.trim() || `Could not load task logs (${res.status})`));
  }
  if (parsed && (Array.isArray(parsed.lines) || typeof parsed.text === "string")) {
    const lines = Array.isArray(parsed.lines)
      ? parsed.lines.map(String)
      : typeof parsed.text === "string" && parsed.text.length > 0
        ? parsed.text.split(/\r?\n/)
        : [];
    const text = typeof parsed.text === "string" ? parsed.text : lines.join("\n");
    return { lines, text };
  }
  const lines = rawText.length > 0 ? rawText.split(/\r?\n/) : [];
  return { lines, text: rawText };
}

export interface ClusterGraphSubscriptionHandlers {
  onSnapshot(snapshot: ClusterGraphSnapshot): void;
  onStatus?(status: StreamStatus): void;
  onError?(error: Error): void;
}

/**
 * Streams live ClusterGraphSnapshot updates over SSE (`/api/agent/cluster-graph/events`),
 * falling back cleanly to 4s visibility-aware polling if SSE disconnects or is unavailable.
 */
export function subscribeClusterGraph(handlers: ClusterGraphSubscriptionHandlers): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let pollTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let reconnectAttempt = 0;
  let pollAbort: AbortController | null = null;

  const stopPolling = () => {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (pollAbort) {
      pollAbort.abort();
      pollAbort = null;
    }
  };

  const pollOnce = async () => {
    if (closed || document.hidden) return;
    pollAbort?.abort();
    const ctl = new AbortController();
    pollAbort = ctl;
    try {
      const snap = await fetchClusterGraph(ctl.signal);
      if (!closed) {
        handlers.onSnapshot(snap);
        handlers.onStatus?.(snap.hubConnected ? "polling" : "offline");
      }
    } catch (err) {
      if (!closed && !ctl.signal.aborted) {
        handlers.onStatus?.("offline");
        handlers.onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  const startPolling = () => {
    if (closed || document.hidden || pollTimer !== null) return;
    handlers.onStatus?.("polling");
    void pollOnce();
    pollTimer = window.setInterval(() => {
      if (document.hidden) return stopPolling();
      void pollOnce();
    }, 4000);
  };

  const closeSse = () => {
    es?.close();
    es = null;
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    const delay = Math.min(20_000, 3_000 * Math.pow(1.6, reconnectAttempt));
    reconnectAttempt += 1;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      if (!closed && !document.hidden) connectSse();
    }, delay);
  };

  const handlePayload = (rawText: string) => {
    const parsed = safeJsonParse<unknown>(rawText);
    if (!parsed) return;
    const payload =
      parsed && typeof parsed === "object" && "snapshot" in parsed
        ? (parsed as { snapshot: unknown }).snapshot
        : parsed;
    const snap = normalizeClusterGraphSnapshot(payload);
    handlers.onSnapshot(snap);
    handlers.onStatus?.(snap.hubConnected ? "live" : "offline");
  };

  const connectSse = () => {
    if (closed || document.hidden) return;
    if (typeof EventSource === "undefined") {
      startPolling();
      return;
    }
    closeSse();
    handlers.onStatus?.("connecting");
    try {
      const source = new EventSource(withApiToken(withBase("/api/agent/cluster-graph/events")));
      es = source;
      const markLive = () => {
        reconnectAttempt = 0;
        stopPolling();
      };
      source.addEventListener("open", () => {
        if (closed) return;
        markLive();
        handlers.onStatus?.("live");
      });
      source.addEventListener("graph", (ev) => {
        if (closed) return;
        markLive();
        handlePayload((ev as MessageEvent<string>).data);
      });
      source.onmessage = (ev) => {
        if (closed || !ev.data) return;
        markLive();
        handlePayload(String(ev.data));
      };
      source.onerror = () => {
        if (closed) return;
        closeSse();
        startPolling();
        scheduleReconnect();
      };
    } catch {
      startPolling();
    }
  };

  const clearReconnect = () => {
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  };

  const onVisibility = () => {
    if (closed) return;
    if (document.hidden) {
      closeSse();
      stopPolling();
      clearReconnect();
      return;
    }
    reconnectAttempt = 0;
    void pollOnce();
    if (!es && reconnectTimer === null) connectSse();
  };

  if (!document.hidden) {
    void pollOnce();
    connectSse();
  }
  document.addEventListener("visibilitychange", onVisibility);

  return () => {
    closed = true;
    closeSse();
    stopPolling();
    clearReconnect();
    document.removeEventListener("visibilitychange", onVisibility);
  };
}
