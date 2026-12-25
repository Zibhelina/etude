// Agent Cluster Graph (/agents/graph): interactive cluster topology, live room steering,
// permission controls, and task logs built natively in Etude's Dec 2026 design system.
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  ArrowLeft,
  BookOpen,
  CheckCircle2,
  ChevronRight,
  CirclePause,
  Clock,
  Eye,
  KeyRound,
  LayoutGrid,
  List,
  Loader2,
  Lock,
  Maximize2,
  MessageSquare,
  Minus,
  Network,
  OctagonAlert,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldPlus,
  Square,
  Terminal,
  TriangleAlert,
  WifiOff,
  Wrench,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { ChoiceContent, ChoiceTrigger, SearchField } from "@/components/ui/workspace";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { fmtTime } from "@/lib/i18n";
import { navigate } from "@/lib/router";
import {
  GRAPH_MAX_SCALE,
  GRAPH_MIN_SCALE,
  zoomCameraAt,
  type CameraState,
} from "@/lib/agent-graph-nav";
import { ShortcutsPopover } from "./agent-graph/shortcuts-popover";
import { useAgentGraphNav } from "./agent-graph/use-agent-graph-nav";
import { useVisibleInterval } from "@/lib/use-visible-interval";
import { prefersReducedMotion } from "@/lib/motion-presence";
import {
  controlClusterTask,
  fetchClusterGraph,
  fetchClusterRoom,
  fetchTaskLogs,
  parseTimestampMs,
  patchAgentPermissions,
  steerClusterRoom,
  subscribeClusterGraph,
  type ClusterGraphEdge,
  type ClusterGraphGroup,
  type ClusterGraphNode,
  type ClusterGraphRoom,
  type ClusterGraphSnapshot,
  type ClusterPermissionTier,
  type ClusterRunState,
  type RoomDetailResponse,
  type StreamStatus,
  type TaskLogsResponse,
} from "@/lib/agent-graph-api";
import "./agent-graph.css";

export interface AgentGraphPageProps {
  initialClusterId?: string;
  initialNodeId?: string;
}

type StatusFilter = "all" | "active" | "finished" | "halted";
type ViewMode = "graph" | "list";
type LinkMode = "all" | "comms" | "hierarchy";

/**
 * Extended edge view supporting optional Agent↔Agent communication metadata
 * (`lastMessageAt`, `lastMessagePreview`, `roomSlugs`, `bidirectional`) plus
 * collapsed bidirectional counts (`sentCount`, `receivedCount`).
 */
interface EnrichedEdge extends ClusterGraphEdge {
  lastMessageAt?: string;
  lastMessagePreview?: string;
  roomSlugs?: string[];
  bidirectional?: boolean;
  sentCount?: number;
  receivedCount?: number;
}

interface Point {
  x: number;
  y: number;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

interface HullLayout {
  id: string;
  label: string;
  x: number;
  y: number;
  w: number;
  h: number;
  completed: number;
  active: number;
  halted: number;
  total: number;
  activeBreakdown: string;
  startedAtMs: number | null;
  elapsedSeconds: number;
  hasActive: boolean;
  nodeIds: string[];
}

interface GraphLayout {
  hulls: HullLayout[];
  boxes: Map<string, Box>;
  nodeClusterMap: Map<string, string>;
  bounds: Box;
}

type Camera = CameraState;

interface QuickToggleSpec {
  id: string;
  label: string;
  helper: string;
  capability: string;
}

interface EdgeRoute {
  d: string;
  midX: number;
  midY: number;
  gutterX?: number;
}

const UNGROUPED_CLUSTER_ID = "__ungrouped__";
const MIN_SCALE = GRAPH_MIN_SCALE;
const MAX_SCALE = GRAPH_MAX_SCALE;
const COORD_W = 264;
const WORKER_W = 292;
const ROOM_W = 236;
const COL_GAP = 96;
const ROW_GAP = 28;
const HULL_PAD_X = 22;
const HULL_PAD_TOP = 60;
const HULL_PAD_BOTTOM = 18;
const HULL_GAP = 28;

const LIVE_STATES = new Set<ClusterRunState>(["queued", "running", "waiting", "stalled", "retrying"]);
const HALTED_STATES = new Set<ClusterRunState>(["halted", "failed", "revoked"]);

const ACRONYMS = new Set(["ui", "ux", "qa", "api", "e2e", "3d", "2d", "sse", "cli", "mcp", "ai", "ios", "css", "sql"]);

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

function formatDurationMs(ms: number | null): string {
  if (ms === null || !Number.isFinite(ms)) return "";
  const totalSec = Math.max(0, Math.floor(ms / 1000));
  if (totalSec < 60) return `${totalSec}s`;
  const hours = Math.floor(totalSec / 3600);
  const mins = Math.floor((totalSec % 3600) / 60);
  const secs = totalSec % 60;
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, "0")}m`;
  return `${mins}m ${String(secs).padStart(2, "0")}s`;
}

function formatClockTime(epochMs: number): string {
  try { return fmtTime(epochMs, { hour: "2-digit", minute: "2-digit" }); } catch { return ""; }
}

function formatMsgCount(n: number): string {
  return `${n} ${n === 1 ? "msg" : "msgs"}`;
}

function formatRelativeAge(epochMs: number, now: number): string {
  const diffSec = Math.max(0, Math.floor((now - epochMs) / 1000));
  if (diffSec < 10) return "just now";
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  return formatClockTime(epochMs);
}

function edgeTotalMessages(edge: EnrichedEdge): number {
  if (typeof edge.weight === "number" && Number.isFinite(edge.weight) && edge.weight > 0) {
    return Math.trunc(edge.weight);
  }
  const sum = (edge.sentCount ?? 0) + (edge.receivedCount ?? 0);
  return sum > 0 ? sum : 0;
}

function formatCommBadge(edge: EnrichedEdge): string {
  const count = edgeTotalMessages(edge);
  if (edge.bidirectional) {
    return count > 0 ? `↔ ${formatMsgCount(count)}` : "↔";
  }
  return count > 0 ? formatMsgCount(count) : "1 msg";
}

function toEnrichedEdge(e: ClusterGraphEdge, from: string, to: string): EnrichedEdge {
  const extra: Partial<EnrichedEdge> = e;
  const cleanRooms = Array.isArray(extra.roomSlugs)
    ? [...new Set(extra.roomSlugs.map((s) => s.replace(/^#/, "").trim()).filter(Boolean))]
    : undefined;
  return {
    ...e,
    from,
    to,
    ...(extra.lastMessageAt ? { lastMessageAt: extra.lastMessageAt } : {}),
    ...(extra.lastMessagePreview ? { lastMessagePreview: extra.lastMessagePreview } : {}),
    ...(cleanRooms && cleanRooms.length > 0 ? { roomSlugs: cleanRooms } : {}),
    ...(extra.bidirectional ? { bidirectional: true } : {}),
  };
}

function formatRoomCounts(messages: number, artifacts: number): string {
  const base = formatMsgCount(messages);
  if (artifacts > 0) {
    return `${base} · ${artifacts} ${artifacts === 1 ? "artifact" : "artifacts"}`;
  }
  return base;
}

function formatScopeCount(n: number): string {
  return `${n} ${n === 1 ? "scope" : "scopes"}`;
}

function formatRetryBadge(node: ClusterGraphNode): string | null {
  const attempt = node.task?.attempt ?? 1;
  const maxRetries = node.task?.maxRetries ?? 0;
  if (attempt > 1) {
    return maxRetries > 0 ? `Attempt ${attempt}/${1 + maxRetries}` : `Attempt ${attempt}`;
  }
  if (node.runState === "retrying") return "Retrying";
  return null;
}

function looksLikeSlug(value: string): boolean {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (trimmed.includes(" ")) return false;
  return /^[a-z0-9][a-z0-9._:-]*$/.test(trimmed);
}

function titleCaseSlug(slug: string): string {
  const cleaned = slug.replace(/^(?:cluster|room|chat):/i, "").replace(/[_-]+/g, " ").trim();
  if (!cleaned) return slug;
  return cleaned
    .split(/\s+/)
    .map((word) => {
      const lower = word.toLowerCase();
      if (ACRONYMS.has(lower)) return lower.toUpperCase();
      if (/^\d+(?:\.\d+)*$/.test(word)) return word;
      return word.charAt(0).toUpperCase() + word.slice(1);
    })
    .join(" ");
}

function formatClusterTitle(
  cid: string,
  meta: ClusterGraphGroup | undefined,
  groupNodes: ClusterGraphNode[],
  roomBySlug: Map<string, ClusterGraphRoom>,
): string {
  if (cid === UNGROUPED_CLUSTER_ID) return "Ungrouped / Channels";

  // 1. Prefer a human-readable primary room title if the cluster has a room.
  const candidateRoomSlugs = new Set<string>();
  for (const s of meta?.roomSlugs ?? []) candidateRoomSlugs.add(s.replace(/^#/, ""));
  for (const n of groupNodes) {
    if (n.nodeType === "room" && n.roomSlug) candidateRoomSlugs.add(n.roomSlug);
    for (const s of n.rooms) candidateRoomSlugs.add(s.replace(/^#/, ""));
  }
  for (const slug of candidateRoomSlugs) {
    const room = roomBySlug.get(slug);
    if (room?.title && !looksLikeSlug(room.title)) return room.title;
  }

  // 2. Use meta.label if it is human-readable (including conversation titles for chat clusters).
  const isHexUuidPrefix = (v: string) => /^(?:chat:)?[0-9a-f]{8}(?:-[0-9a-f]{4}){0,3}(?:-[0-9a-f]{12})?$/i.test(v.trim());
  if (meta?.label && !looksLikeSlug(meta.label) && !isHexUuidPrefix(meta.label)) {
    return meta.label;
  }

  // 3. Fall back to a cleanly title-cased room slug, coordinator name, or cluster id.
  for (const slug of candidateRoomSlugs) {
    if (slug && slug !== "*") return titleCaseSlug(slug);
  }
  const coordDisplay = groupNodes.find(
    (n) => (n.nodeType === "coordinator" || n.nodeType === "session") && n.displayName && !isHexUuidPrefix(n.displayName),
  )?.displayName;
  if (coordDisplay) return coordDisplay;
  if (meta?.label && !isHexUuidPrefix(meta.label)) {
    return titleCaseSlug(meta.label);
  }
  return titleCaseSlug(cid);
}

function nodeElapsedMs(node: ClusterGraphNode, now: number): number | null {
  if (node.nodeType === "room") return null;
  const startMs = parseTimestampMs(node.startedAt);
  if (startMs !== null) {
    if (LIVE_STATES.has(node.runState)) return Math.max(0, now - startMs);
    const finMs = parseTimestampMs(node.finishedAt);
    if (finMs !== null) return Math.max(0, finMs - startMs);
  }
  return node.elapsedSeconds > 0 ? Math.round(node.elapsedSeconds * 1000) : null;
}

function stateLabel(state: ClusterRunState): string {
  switch (state) {
    case "queued":
      return "Queued";
    case "running":
      return "Running";
    case "waiting":
      return "Waiting";
    case "stalled":
      return "Stalled";
    case "retrying":
      return "Retrying";
    case "finished":
      return "Finished";
    case "halted":
      return "Halted";
    case "failed":
      return "Failed";
    case "revoked":
      return "Revoked";
    default:
      return "Idle";
  }
}

function harnessModelText(node: ClusterGraphNode): string | null {
  const harness = node.harness && node.harness !== "unknown" ? node.harness : "";
  const model = node.model || "";
  const parts = [harness, model].filter(Boolean);
  if (!parts.length) return null;
  if (parts.length === 2 && model.toLowerCase().includes(harness.toLowerCase())) return model;
  return parts.join(" · ");
}

function permissionTierLabel(tier: ClusterPermissionTier): string {
  switch (tier) {
    case "root":
      return "Root";
    case "elevated":
      return "Elevated";
    case "role-skills":
      return "Role Skills R/W";
    case "blind-firewall":
      return "Blind Firewall";
    case "native":
      return "Etude Chat";
    default:
      return "Read-Only Tools";
  }
}

const CAPABILITY_GROUPS: readonly { key: string; label: string; match(cap: string): boolean }[] = [
  { key: "rooms", label: "Rooms", match: (c) => /^(?:rooms?|hub:room):/i.test(c) },
  { key: "notebook", label: "Etude Notebook", match: (c) => /^(?:etude|notes?):/i.test(c) },
  { key: "memory", label: "Team Memory", match: (c) => /^(?:team_memory|memory):/i.test(c) },
  { key: "docs", label: "Docs & Web", match: (c) => /^(?:docs|repo_wiki|web):/i.test(c) },
  { key: "skills", label: "Role Skills & Craft Memory", match: (c) => /^(?:role_skills|skills|craft_memory):/i.test(c) },
  { key: "elevated", label: "Elevated", match: () => true },
];

function groupCapabilities(capabilities: string[]): { key: string; label: string; items: string[] }[] {
  const buckets = new Map<string, string[]>();
  for (const g of CAPABILITY_GROUPS) buckets.set(g.key, []);
  for (const cap of capabilities) {
    const target = CAPABILITY_GROUPS.find((g) => g.match(cap)) ?? CAPABILITY_GROUPS[CAPABILITY_GROUPS.length - 1];
    buckets.get(target.key)!.push(cap);
  }
  return CAPABILITY_GROUPS.map((g) => ({ key: g.key, label: g.label, items: buckets.get(g.key)! })).filter(
    (g) => g.items.length > 0,
  );
}

function quickToggleSpecsFor(node: ClusterGraphNode): QuickToggleSpec[] {
  const roleSlug = (node.role || "worker").toLowerCase().replace(/[^a-z0-9_-]/g, "") || "worker";
  return [
    {
      id: "skills",
      label: "Role Skills Write",
      helper: "Edit own role skills & craft memory",
      capability: `skills:write:${roleSlug}`,
    },
    {
      id: "assets",
      label: "Design Assets Write",
      helper: "Save visual assets to Etude Team",
      capability: "etude:write:Etude Team/Design/Assets",
    },
    {
      id: "memory",
      label: "Team Memory Write",
      helper: "Write to shared Etude team memory",
      capability: "team_memory:write",
    },
    {
      id: "image",
      label: "Image Generation",
      helper: "Generate images",
      capability: "media:image_generate",
    },
  ];
}

function estimateNodeHeight(node: ClusterGraphNode): number {
  if (node.nodeType === "room") return 78;
  const secondaryText = node.activity || node.task?.summary || "";
  if (node.nodeType === "coordinator" || node.nodeType === "session") {
    return secondaryText ? 136 : 106;
  }
  const hasPerms = node.permissionTier !== "native" || node.capabilities.length > 0;
  let h = 80;
  if (hasPerms) h += 28;
  if (secondaryText) h += 30;
  return h;
}

/**
 * Merges `snapshot.rooms` into graph room nodes and resolves room edge endpoints
 * (accepting both bare room `slug` and `room:${slug}` targets from `routes-agent-hub.ts`).
 */
function mergeRoomNodes(snapshot: ClusterGraphSnapshot): {
  nodes: ClusterGraphNode[];
  edges: EnrichedEdge[];
  roomBySlug: Map<string, ClusterGraphRoom>;
} {
  const roomBySlug = new Map<string, ClusterGraphRoom>();
  for (const r of snapshot.rooms) roomBySlug.set(r.slug, r);

  const roomClusterMap = new Map<string, string>();
  for (const c of snapshot.clusters) {
    for (const slug of c.roomSlugs) {
      const clean = slug.replace(/^#/, "");
      if (clean && !roomClusterMap.has(clean)) roomClusterMap.set(clean, c.clusterId);
    }
  }
  for (const n of snapshot.nodes) {
    if (!n.clusterId) continue;
    for (const slug of n.rooms) {
      const clean = slug.replace(/^#/, "");
      if (clean && clean !== "*" && !roomClusterMap.has(clean)) roomClusterMap.set(clean, n.clusterId);
    }
  }

  const roomNodeIdBySlug = new Map<string, string>();
  const nodes: ClusterGraphNode[] = snapshot.nodes.map((n) => {
    if (n.nodeType === "room") {
      const slug = (n.roomSlug || n.id.replace(/^room:/, "")).replace(/^#/, "");
      roomNodeIdBySlug.set(slug, n.id);
      const meta = roomBySlug.get(slug);
      return {
        ...n,
        roomSlug: slug,
        clusterId: n.clusterId || roomClusterMap.get(slug) || "",
        etudeNoteId: n.etudeNoteId || meta?.etudeNoteId || "",
        visibility: n.visibility ?? meta?.visibility ?? "etude-team",
        messageCount: n.messageCount || meta?.messageCount || 0,
        artifactCount: n.artifactCount ?? meta?.artifactCount ?? 0,
        memberCount: n.memberCount ?? meta?.memberCount ?? 0,
        topic: n.topic || meta?.topic || "",
      };
    }
    return n;
  });

  const existingIds = new Set(nodes.map((n) => n.id));
  for (const room of snapshot.rooms) {
    if (roomNodeIdBySlug.has(room.slug)) continue;
    const nodeId = `room:${room.slug}`;
    roomNodeIdBySlug.set(room.slug, nodeId);
    if (!existingIds.has(nodeId)) {
      existingIds.add(nodeId);
      nodes.push({
        id: nodeId,
        nodeType: "room",
        displayName: room.title || room.slug,
        role: "channel",
        harness: "",
        model: "",
        team: room.visibility === "etude-team" ? "etude" : "",
        runState: "idle",
        activity: room.topic,
        capabilities: [],
        permissionTier: "view-only",
        rooms: [room.slug],
        parentId: "",
        clusterId: roomClusterMap.get(room.slug) || "",
        startedAt: "",
        finishedAt: "",
        lastSeenAt: "",
        elapsedSeconds: 0,
        messageCount: room.messageCount,
        roomSlug: room.slug,
        etudeNoteId: room.etudeNoteId,
        visibility: room.visibility,
        artifactCount: room.artifactCount,
        memberCount: room.memberCount,
        topic: room.topic,
      });
    }
  }

  const nodeById = new Map<string, ClusterGraphNode>();
  for (const n of nodes) nodeById.set(n.id, n);

  const resolveEndpoint = (rawId: string, isRoomEdge: boolean): string | null => {
    if (!rawId || rawId === "*") return null;
    if (existingIds.has(rawId)) return rawId;
    const bare = rawId.replace(/^room:/, "").replace(/^#/, "");
    const mapped = roomNodeIdBySlug.get(bare);
    if (mapped) return mapped;
    return isRoomEdge ? null : rawId;
  };

  const rawEdges: EnrichedEdge[] = [];
  const seenEdge = new Set<string>();
  for (const e of snapshot.edges) {
    const isRoomEdge = e.kind === "member_of" || e.kind === "subscribed_to" || e.kind === "messaged";
    const from = resolveEndpoint(e.from, false);
    const to = resolveEndpoint(e.to, isRoomEdge);
    if (!from || !to || from === to) continue;
    if (!existingIds.has(from) || !existingIds.has(to)) continue;
    const dedupeKey = `${e.kind}:${from}->${to}`;
    if (e.kind !== "messaged") {
      if (seenEdge.has(dedupeKey)) continue;
      seenEdge.add(dedupeKey);
    } else {
      seenEdge.add(dedupeKey);
    }
    rawEdges.push(toEnrichedEdge(e, from, to));
  }

  for (const n of nodes) {
    if (n.nodeType === "room") continue;
    for (const slug of n.rooms) {
      const clean = slug.replace(/^#/, "");
      if (!clean || clean === "*") continue;
      const roomNodeId = roomNodeIdBySlug.get(clean);
      if (!roomNodeId) continue;
      const hasAnyRoomLink =
        seenEdge.has(`member_of:${n.id}->${roomNodeId}`) ||
        seenEdge.has(`subscribed_to:${n.id}->${roomNodeId}`) ||
        seenEdge.has(`messaged:${n.id}->${roomNodeId}`);
      if (!hasAnyRoomLink) {
        const key = `member_of:${n.id}->${roomNodeId}`;
        seenEdge.add(key);
        rawEdges.push({ id: key, from: n.id, to: roomNodeId, kind: "member_of" });
      }
    }
  }

  // Keep `spawned_by` (hierarchy) and `messaged` (agent↔agent comms) visually distinct — never swallow
  // `messaged` into `spawned_by`. Instead, collapse reciprocal A -> B + B -> A `messaged` pairs into
  // a single clean bidirectional comm link with directional counts and combined preview/room metadata.
  const spawnedDirection = new Map<string, { from: string; to: string }>();
  const messagedByPair = new Map<string, EnrichedEdge[]>();
  const edges: EnrichedEdge[] = [];

  for (const e of rawEdges) {
    const pairKey = e.from < e.to ? `${e.from}|${e.to}` : `${e.to}|${e.from}`;
    if (e.kind === "spawned_by") {
      if (!spawnedDirection.has(pairKey)) {
        spawnedDirection.set(pairKey, { from: e.from, to: e.to });
        edges.push(e);
      }
      continue;
    }
    if (e.kind === "messaged") {
      const list = messagedByPair.get(pairKey);
      if (list) list.push(e);
      else messagedByPair.set(pairKey, [e]);
      continue;
    }
    edges.push(e);
  }

  for (const [pairKey, group] of messagedByPair) {
    const first = group[0];
    const hasDirA = group.some((e) => e.from === first.from && e.to === first.to);
    const hasDirB = group.some((e) => e.from === first.to && e.to === first.from);
    const explicitBidirectional = group.some((e) => Boolean(e.bidirectional));
    const isBidirectional = (hasDirA && hasDirB) || explicitBidirectional;

    // For bidirectional links, prefer parent/coordinator as `from` so labels read naturally (Coord ↔ Worker).
    // For one-way links, preserve exact sender -> receiver direction so the arrowhead is truthful.
    let primaryFrom = first.from;
    let primaryTo = first.to;
    if (isBidirectional) {
      const spawned = spawnedDirection.get(pairKey);
      if (spawned) {
        primaryFrom = spawned.from;
        primaryTo = spawned.to;
      } else {
        const fromNode = nodeById.get(first.from);
        const toNode = nodeById.get(first.to);
        const fromIsLead = fromNode?.nodeType === "coordinator" || fromNode?.nodeType === "session";
        const toIsLead = toNode?.nodeType === "coordinator" || toNode?.nodeType === "session";
        if (toIsLead && !fromIsLead) {
          primaryFrom = first.to;
          primaryTo = first.from;
        }
      }
    }

    let sentCount = 0;
    let receivedCount = 0;
    let hasForward = false;
    let hasReverse = false;
    let bestTimeMs = -Infinity;
    let bestLastMessageAt = "";
    let bestPreview = "";
    let fallbackPreview = "";
    let firstLabel = "";
    const roomSlugSet = new Set<string>();

    for (const e of group) {
      const w =
        typeof e.weight === "number" && Number.isFinite(e.weight) && e.weight > 0 ? Math.trunc(e.weight) : 1;
      if (e.from === primaryFrom && e.to === primaryTo) {
        hasForward = true;
        sentCount += w;
      } else {
        hasReverse = true;
        receivedCount += w;
      }
      if (!firstLabel && e.label) firstLabel = e.label;
      if (e.roomSlugs) {
        for (const rs of e.roomSlugs) {
          const clean = rs.replace(/^#/, "").trim();
          if (clean) roomSlugSet.add(clean);
        }
      }
      if (e.lastMessagePreview && !fallbackPreview) fallbackPreview = e.lastMessagePreview;
      const ts = parseTimestampMs(e.lastMessageAt);
      if (ts !== null && ts >= bestTimeMs) {
        bestTimeMs = ts;
        bestLastMessageAt = e.lastMessageAt ?? "";
        if (e.lastMessagePreview) bestPreview = e.lastMessagePreview;
      } else if (ts === null && !bestLastMessageAt && e.lastMessageAt) {
        bestLastMessageAt = e.lastMessageAt;
      }
    }

    const totalWeight = sentCount + receivedCount;
    const finalPreview = bestPreview || fallbackPreview;
    const roomSlugs = [...roomSlugSet];
    const hasSplitCounts = hasForward && hasReverse;

    edges.push({
      id: isBidirectional ? `messaged:${primaryFrom}<->${primaryTo}` : `messaged:${primaryFrom}->${primaryTo}`,
      from: primaryFrom,
      to: primaryTo,
      kind: "messaged",
      weight: totalWeight,
      bidirectional: isBidirectional,
      ...(hasSplitCounts ? { sentCount, receivedCount } : !isBidirectional ? { sentCount: totalWeight, receivedCount: 0 } : {}),
      ...(firstLabel ? { label: firstLabel } : {}),
      ...(bestLastMessageAt ? { lastMessageAt: bestLastMessageAt } : {}),
      ...(finalPreview ? { lastMessagePreview: finalPreview } : {}),
      ...(roomSlugs.length > 0 ? { roomSlugs } : {}),
    });
  }

  return { nodes, edges, roomBySlug };
}

function computeClusterLayout(
  clusters: ClusterGraphGroup[],
  visibleNodes: ClusterGraphNode[],
  roomBySlug: Map<string, ClusterGraphRoom>,
  manualOffsets: Record<string, Point>,
): GraphLayout {
  const clusterMeta = new Map<string, ClusterGraphGroup>();
  for (const c of clusters) clusterMeta.set(c.clusterId, c);

  const grouped = new Map<string, ClusterGraphNode[]>();
  const orderedIds: string[] = [];

  for (const c of clusters) {
    orderedIds.push(c.clusterId);
    grouped.set(c.clusterId, []);
  }

  for (const node of visibleNodes) {
    const cid = node.clusterId && node.clusterId.trim() ? node.clusterId : UNGROUPED_CLUSTER_ID;
    if (!grouped.has(cid)) {
      grouped.set(cid, []);
      orderedIds.push(cid);
    }
    grouped.get(cid)!.push(node);
  }

  const activeClusterIds = orderedIds
    .filter((id) => (grouped.get(id)?.length ?? 0) > 0)
    .sort((a, b) => {
      if (a === UNGROUPED_CLUSTER_ID) return 1;
      if (b === UNGROUPED_CLUSTER_ID) return -1;
      return 0;
    });

  interface LocalCluster {
    id: string;
    label: string;
    w: number;
    h: number;
    localBoxes: Map<string, Box>;
    nodes: ClusterGraphNode[];
    meta: ClusterGraphGroup | undefined;
  }

  const locals: LocalCluster[] = [];

  for (const cid of activeClusterIds) {
    const groupNodes = grouped.get(cid)!;
    const coords = groupNodes.filter((n) => n.nodeType === "coordinator" || n.nodeType === "session");
    const workers = groupNodes.filter((n) => n.nodeType === "worker" || n.nodeType === "subagent");
    const rooms = groupNodes.filter((n) => n.nodeType === "room");

    const workerCols: ClusterGraphNode[][] = [];
    if (workers.length > 6) {
      const half = Math.ceil(workers.length / 2);
      workerCols.push(workers.slice(0, half), workers.slice(half));
    } else if (workers.length > 0) {
      workerCols.push(workers);
    }

    const columns: { width: number; items: ClusterGraphNode[] }[] = [];
    if (coords.length > 0) columns.push({ width: COORD_W, items: coords });
    for (const wCol of workerCols) columns.push({ width: WORKER_W, items: wCol });
    if (rooms.length > 0) columns.push({ width: ROOM_W, items: rooms });

    const colHeights = columns.map((col) =>
      col.items.reduce((sum, n, idx) => sum + estimateNodeHeight(n) + (idx > 0 ? ROW_GAP : 0), 0),
    );
    const maxColH = Math.max(88, ...colHeights);

    const localBoxes = new Map<string, Box>();
    let curX = HULL_PAD_X;
    for (let cIdx = 0; cIdx < columns.length; cIdx++) {
      const col = columns[cIdx];
      const colH = colHeights[cIdx];
      let curY = HULL_PAD_TOP + Math.round((maxColH - colH) / 2);
      for (const n of col.items) {
        const h = estimateNodeHeight(n);
        localBoxes.set(n.id, { x: curX, y: curY, w: col.width, h });
        curY += h + ROW_GAP;
      }
      curX += col.width + (cIdx < columns.length - 1 ? COL_GAP : 0);
    }

    const innerW = Math.max(320, curX + HULL_PAD_X);
    const innerH = HULL_PAD_TOP + maxColH + HULL_PAD_BOTTOM;
    const meta = clusterMeta.get(cid);
    const label = formatClusterTitle(cid, meta, groupNodes, roomBySlug);

    locals.push({ id: cid, label, w: innerW, h: innerH, localBoxes, nodes: groupNodes, meta });
  }

  const hulls: HullLayout[] = [];
  const boxes = new Map<string, Box>();
  const nodeClusterMap = new Map<string, string>();

  const MAX_ROW_W = 1560;
  let rowX = 0;
  let rowY = 0;
  let rowH = 0;

  for (const loc of locals) {
    if (rowX > 0 && rowX + loc.w > MAX_ROW_W) {
      rowX = 0;
      rowY += rowH + HULL_GAP;
      rowH = 0;
    }

    let minX = loc.localBoxes.size > 0 ? Infinity : rowX;
    let minY = loc.localBoxes.size > 0 ? Infinity : rowY;
    let maxX = loc.localBoxes.size > 0 ? -Infinity : rowX + loc.w;
    let maxY = loc.localBoxes.size > 0 ? -Infinity : rowY + loc.h;

    for (const [id, lb] of loc.localBoxes) {
      const off = manualOffsets[id];
      const bx = rowX + lb.x + (off?.x ?? 0);
      const by = rowY + lb.y + (off?.y ?? 0);
      boxes.set(id, { x: bx, y: by, w: lb.w, h: lb.h });
      nodeClusterMap.set(id, loc.id);
      minX = Math.min(minX, bx - HULL_PAD_X);
      minY = Math.min(minY, by - HULL_PAD_TOP);
      maxX = Math.max(maxX, bx + lb.w + HULL_PAD_X);
      maxY = Math.max(maxY, by + lb.h + HULL_PAD_BOTTOM);
    }
    if (maxX - minX < 320) maxX = minX + 320;

    const agentNodes = loc.nodes.filter((n) => n.nodeType !== "room");
    const completed = agentNodes.filter((n) => n.runState === "finished").length;
    const active = agentNodes.filter((n) => LIVE_STATES.has(n.runState)).length;
    const halted = agentNodes.filter((n) => HALTED_STATES.has(n.runState)).length;
    const total = agentNodes.length;
    const hasActive = active > 0;

    // Build detailed hover breakdown for cluster active count.
    const breakdownParts: string[] = [];
    const runningN = agentNodes.filter((n) => n.runState === "running").length;
    const retryingN = agentNodes.filter((n) => n.runState === "retrying").length;
    const waitingN = agentNodes.filter((n) => n.runState === "waiting" || n.runState === "queued").length;
    const stalledN = agentNodes.filter((n) => n.runState === "stalled").length;
    if (runningN > 0) breakdownParts.push(`${runningN} running`);
    if (retryingN > 0) breakdownParts.push(`${retryingN} retrying`);
    if (waitingN > 0) breakdownParts.push(`${waitingN} waiting`);
    if (stalledN > 0) breakdownParts.push(`${stalledN} stalled`);

    const startedAtMs =
      parseTimestampMs(loc.meta?.startedAt) ??
      (() => {
        const starts = agentNodes.map((n) => parseTimestampMs(n.startedAt)).filter((v): v is number => v !== null);
        return starts.length ? Math.min(...starts) : null;
      })();

    hulls.push({
      id: loc.id,
      label: loc.label,
      x: minX,
      y: minY,
      w: maxX - minX,
      h: maxY - minY,
      completed,
      active,
      halted,
      total,
      activeBreakdown: breakdownParts.join(", "),
      startedAtMs,
      elapsedSeconds: loc.meta?.elapsedSeconds ?? 0,
      hasActive,
      nodeIds: loc.nodes.map((n) => n.id),
    });

    rowX += loc.w + HULL_GAP;
    rowH = Math.max(rowH, loc.h);
  }

  let bMinX = Infinity;
  let bMinY = Infinity;
  let bMaxX = -Infinity;
  let bMaxY = -Infinity;
  for (const h of hulls) {
    bMinX = Math.min(bMinX, h.x);
    bMinY = Math.min(bMinY, h.y);
    bMaxX = Math.max(bMaxX, h.x + h.w);
    bMaxY = Math.max(bMaxY, h.y + h.h);
  }

  const bounds: Box =
    hulls.length > 0 && Number.isFinite(bMinX)
      ? { x: bMinX, y: bMinY, w: Math.max(1, bMaxX - bMinX), h: Math.max(1, bMaxY - bMinY) }
      : { x: 0, y: 0, w: 600, h: 400 };

  return { hulls, boxes, nodeClusterMap, bounds };
}

const EDGE_KIND_ORDER: Record<ClusterGraphEdge["kind"], number> = {
  spawned_by: 0,
  messaged: 1,
  member_of: 2,
  subscribed_to: 3,
};

/**
 * Computes obstacle-free SVG paths for all visible edges:
 * - Parallel `spawned_by` + `messaged` edges between the same pair receive symmetric `±14px` separation.
 * - Same-column adjacent peer `messaged` edges route on a tight `24px` right clearance anchored near
 *   the facing corners (staggered well away from `member_of` channel fan-in ports) so they NEVER collide
 *   with `#room` channel links.
 * - Same-column non-adjacent `messaged` edges in an inner column use a dedicated inner-left lane so they
 *   stay inside the cluster hull and never overlap `#room` links on the right.
 * - Cross-cluster edges use the outer-left gutter corridor.
 */
function computeAllEdgeRoutes(
  edges: EnrichedEdge[],
  layout: GraphLayout,
): { routes: Map<string, EdgeRoute>; minGutterX: number | null } {
  const routes = new Map<string, EdgeRoute>();
  if (edges.length === 0) return { routes, minGutterX: null };

  // Group parallel edges between the same unordered node pair in deterministic order (`spawned_by` above `messaged`).
  const pairGroups = new Map<string, EnrichedEdge[]>();
  for (const e of edges) {
    const key = e.from < e.to ? `${e.from}|${e.to}` : `${e.to}|${e.from}`;
    let list = pairGroups.get(key);
    if (!list) {
      list = [];
      pairGroups.set(key, list);
    }
    list.push(e);
  }
  for (const list of pairGroups.values()) {
    list.sort((a, b) => EDGE_KIND_ORDER[a.kind] - EDGE_KIND_ORDER[b.kind] || a.id.localeCompare(b.id));
  }

  // Track which nodes have an adjacent same-column `messaged` peer above or below so rightward `member_of`
  // ports can gently stagger away from the facing corner gap.
  const hasPeerAbove = new Set<string>();
  const hasPeerBelow = new Set<string>();
  for (const e of edges) {
    if (e.kind !== "messaged") continue;
    const a = layout.boxes.get(e.from);
    const b = layout.boxes.get(e.to);
    if (!a || !b) continue;
    if ((layout.nodeClusterMap.get(e.from) ?? "") !== (layout.nodeClusterMap.get(e.to) ?? "")) continue;
    const hGap = b.x - (a.x + a.w);
    const rGap = a.x - (b.x + b.w);
    if (hGap < -12 && rGap < -12) {
      const aCy = a.y + a.h / 2;
      const bCy = b.y + b.h / 2;
      if (aCy <= bCy) {
        hasPeerBelow.add(e.from);
        hasPeerAbove.add(e.to);
      } else {
        hasPeerAbove.add(e.from);
        hasPeerBelow.add(e.to);
      }
    }
  }

  const baseGutterX =
    layout.hulls.length > 0 ? Math.min(...layout.hulls.map((h) => h.x)) - 28 : -28;
  let gutterLaneIdx = 0;
  let innerLeftLaneIdx = 0;
  let outerRightLaneIdx = 0;
  let minGutterX: number | null = null;

  const hasObstacleOnHorizontalSegment = (
    y: number,
    minX: number,
    maxX: number,
    ignoreA: string,
    ignoreB: string,
  ): boolean => {
    for (const [id, b] of layout.boxes) {
      if (id === ignoreA || id === ignoreB) continue;
      if (y >= b.y - 6 && y <= b.y + b.h + 6 && b.x + b.w > minX + 2 && b.x < maxX - 2) {
        return true;
      }
    }
    return false;
  };

  for (const edge of edges) {
    const from = layout.boxes.get(edge.from);
    const to = layout.boxes.get(edge.to);
    if (!from || !to) continue;

    const pairKey = edge.from < edge.to ? `${edge.from}|${edge.to}` : `${edge.to}|${edge.from}`;
    const siblings = pairGroups.get(pairKey) ?? [edge];
    const pIdx = siblings.indexOf(edge);
    const pCount = siblings.length;
    // Exact ±14px symmetric curve separation when `spawned_by` and `messaged` share the same pair.
    const pOff = pCount > 1 ? (pIdx - (pCount - 1) / 2) * 28 : 0;
    const tipGap = edge.kind === "messaged" ? 1.5 : 0;

    const fromCx = from.x + from.w / 2;
    const fromCy = from.y + from.h / 2;
    const toCx = to.x + to.w / 2;
    const toCy = to.y + to.h / 2;

    const fromCluster = layout.nodeClusterMap.get(edge.from) ?? "";
    const toCluster = layout.nodeClusterMap.get(edge.to) ?? "";
    const isCrossCluster = fromCluster !== toCluster;

    const horizontalGap = to.x - (from.x + from.w);
    const reverseGap = from.x - (to.x + to.w);
    const isSameColumn = horizontalGap < -12 && reverseGap < -12;

    let skipsIntermediate = false;
    if (isSameColumn) {
      const topY = Math.min(from.y + from.h, to.y + to.h);
      const botY = Math.max(from.y, to.y);
      const colLeft = Math.min(from.x, to.x);
      const colRight = Math.max(from.x + from.w, to.x + to.w);
      for (const [id, b] of layout.boxes) {
        if (id === edge.from || id === edge.to) continue;
        if (b.x + b.w > colLeft + 8 && b.x < colRight - 8 && b.y + b.h > topY + 2 && b.y < botY - 2) {
          skipsIntermediate = true;
          break;
        }
      }
    }

    // 1. Same-column non-adjacent peer edge inside the same cluster:
    //    Keep inside the cluster hull using a dedicated inner-left lane (away from `#room` links on the right)
    //    when an inner column has a left gap, or a clean right arc if it is already the rightmost column.
    if (isSameColumn && skipsIntermediate && !isCrossCluster) {
      const colLeft = Math.min(from.x, to.x);
      const colRight = Math.max(from.x + from.w, to.x + to.w);
      let hasLeftCol = false;
      let hasRightCol = false;
      let nearestLeftColRight = -Infinity;

      for (const [id, b] of layout.boxes) {
        if (layout.nodeClusterMap.get(id) !== fromCluster) continue;
        if (b.x + b.w <= colLeft - 12) {
          hasLeftCol = true;
          nearestLeftColRight = Math.max(nearestLeftColRight, b.x + b.w);
        } else if (b.x >= colRight + 12) {
          hasRightCol = true;
        }
      }

      const goingDown = toCy >= fromCy;
      // Anchor skip-lane ports cleanly near facing card corners so they never collide with center-band
      // `Coord ↔ Worker` arrowheads on the same left edge.
      const y1 = goingDown
        ? clamp(from.y + from.h - 14 + pOff * 0.25, from.y + from.h * 0.66, from.y + from.h - 11)
        : clamp(from.y + 14 + pOff * 0.25, from.y + 11, from.y + from.h * 0.34);
      const y2 = goingDown
        ? clamp(to.y + 14 + pOff * 0.25, to.y + 11, to.y + to.h * 0.34)
        : clamp(to.y + to.h - 14 + pOff * 0.25, to.y + to.h * 0.66, to.y + to.h - 11);

      // Position badge neatly in the open vertical slot near the lower card's top gap (clear of middle card edges).
      const lowerTopY = goingDown ? to.y : from.y;
      const badgeGapY = clamp(lowerTopY - ROW_GAP / 2, Math.min(y1, y2) + 22, Math.max(y1, y2) - 22);

      if (hasLeftCol && colLeft - nearestLeftColRight >= 44) {
        const laneX = colLeft - 22 - innerLeftLaneIdx * 12;
        innerLeftLaneIdx += 1;
        const x1 = from.x - tipGap;
        const x2 = to.x - tipGap;
        const dy = y2 - y1;
        const dir = dy >= 0 ? 1 : -1;
        const r = Math.min(12, Math.abs(dy) / 2, Math.max(4, (x1 - laneX) / 2), Math.max(4, (x2 - laneX) / 2));
        const d =
          `M ${x1.toFixed(1)} ${y1.toFixed(1)} ` +
          `L ${(laneX + r).toFixed(1)} ${y1.toFixed(1)} ` +
          `Q ${laneX.toFixed(1)} ${y1.toFixed(1)}, ${laneX.toFixed(1)} ${(y1 + dir * r).toFixed(1)} ` +
          `L ${laneX.toFixed(1)} ${(y2 - dir * r).toFixed(1)} ` +
          `Q ${laneX.toFixed(1)} ${y2.toFixed(1)}, ${(laneX + r).toFixed(1)} ${y2.toFixed(1)} ` +
          `L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        routes.set(edge.id, { d, midX: laneX, midY: badgeGapY });
        continue;
      }

      if (!hasRightCol) {
        const laneX = colRight + 32 + outerRightLaneIdx * 14;
        outerRightLaneIdx += 1;
        const x1 = from.x + from.w + tipGap;
        const x2 = to.x + to.w + tipGap;
        const dy = y2 - y1;
        const dir = dy >= 0 ? 1 : -1;
        const r = Math.min(12, Math.abs(dy) / 2, Math.max(4, (laneX - x1) / 2), Math.max(4, (laneX - x2) / 2));
        const d =
          `M ${x1.toFixed(1)} ${y1.toFixed(1)} ` +
          `L ${(laneX - r).toFixed(1)} ${y1.toFixed(1)} ` +
          `Q ${laneX.toFixed(1)} ${y1.toFixed(1)}, ${laneX.toFixed(1)} ${(y1 + dir * r).toFixed(1)} ` +
          `L ${laneX.toFixed(1)} ${(y2 - dir * r).toFixed(1)} ` +
          `Q ${laneX.toFixed(1)} ${y2.toFixed(1)}, ${(laneX - r).toFixed(1)} ${y2.toFixed(1)} ` +
          `L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        routes.set(edge.id, { d, midX: laneX, midY: badgeGapY });
        continue;
      }
    }

    // 2. Cross-cluster OR leftmost-column skipping over intermediate cards → clean outer-left gutter corridor.
    if (isCrossCluster || skipsIntermediate) {
      const gx = baseGutterX - gutterLaneIdx * 10;
      gutterLaneIdx += 1;
      minGutterX = minGutterX === null ? gx : Math.min(minGutterX, gx);

      const y1 = clamp(fromCy + pOff * 0.5, from.y + 18, from.y + from.h - 18);
      const y2 = clamp(toCy + pOff * 0.5, to.y + 18, to.y + to.h - 18);
      const x1 = from.x - tipGap;
      const x2 = to.x - tipGap;

      const blockedExit = hasObstacleOnHorizontalSegment(y1, gx, x1, edge.from, edge.to);
      const blockedEntry = hasObstacleOnHorizontalSegment(y2, gx, x2, edge.from, edge.to);

      if (!blockedExit && !blockedEntry) {
        const dy = y2 - y1;
        const dir = dy >= 0 ? 1 : -1;
        const r = Math.min(14, Math.abs(dy) / 2, Math.max(4, (x1 - gx) / 2), Math.max(4, (x2 - gx) / 2));
        const d =
          Math.abs(dy) < 2
            ? `M ${x1.toFixed(1)} ${y1.toFixed(1)} L ${x2.toFixed(1)} ${y2.toFixed(1)}`
            : `M ${x1.toFixed(1)} ${y1.toFixed(1)} ` +
              `L ${(gx + r).toFixed(1)} ${y1.toFixed(1)} ` +
              `Q ${gx.toFixed(1)} ${y1.toFixed(1)}, ${gx.toFixed(1)} ${(y1 + dir * r).toFixed(1)} ` +
              `L ${gx.toFixed(1)} ${(y2 - dir * r).toFixed(1)} ` +
              `Q ${gx.toFixed(1)} ${y2.toFixed(1)}, ${(gx + r).toFixed(1)} ${y2.toFixed(1)} ` +
              `L ${x2.toFixed(1)} ${y2.toFixed(1)}`;
        routes.set(edge.id, { d, midX: gx, midY: (y1 + y2) / 2, gutterX: gx });
        continue;
      }

      // Fallback when source or target sits in an inner column: dip out to cluster edge, then use gutter.
      const exitY = blockedExit ? from.y + from.h + 12 : y1;
      const startX = blockedExit ? fromCx : x1;
      const startY = blockedExit ? from.y + from.h + tipGap : y1;
      const endY = blockedEntry ? to.y + to.h + 12 : y2;
      const finalX = blockedEntry ? toCx : x2;
      const finalY = blockedEntry ? to.y + to.h + tipGap : y2;
      const d =
        `M ${startX.toFixed(1)} ${startY.toFixed(1)} ` +
        `L ${startX.toFixed(1)} ${exitY.toFixed(1)} ` +
        `L ${gx.toFixed(1)} ${exitY.toFixed(1)} ` +
        `L ${gx.toFixed(1)} ${endY.toFixed(1)} ` +
        `L ${finalX.toFixed(1)} ${endY.toFixed(1)} ` +
        `L ${finalX.toFixed(1)} ${finalY.toFixed(1)}`;
      routes.set(edge.id, { d, midX: gx, midY: (exitY + endY) / 2, gutterX: gx });
      continue;
    }

    // 3. Same-column adjacent peer edge → tight 24px right clearance anchored near the facing card corners
    //    (staggered well below/above center `member_of` channel ports) so it never collides with `#room` wires.
    if (isSameColumn) {
      const goingDown = toCy >= fromCy;
      const x1 = from.x + from.w + tipGap;
      const x2 = to.x + to.w + tipGap;
      const y1 = goingDown
        ? clamp(from.y + from.h - 14 + pOff * 0.25, from.y + from.h * 0.66, from.y + from.h - 11)
        : clamp(from.y + 14 + pOff * 0.25, from.y + 11, from.y + from.h * 0.34);
      const y2 = goingDown
        ? clamp(to.y + 14 + pOff * 0.25, to.y + 11, to.y + to.h * 0.34)
        : clamp(to.y + to.h - 14 + pOff * 0.25, to.y + to.h * 0.66, to.y + to.h - 11);
      // Cubic Bezier apex sits at 0.75 * bowOffset => bowOffset = 32 gives crisp 24px right clearance.
      const bowX = Math.max(from.x + from.w, to.x + to.w) + 32 + Math.abs(pOff) * 0.5;
      const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${bowX.toFixed(1)} ${y1.toFixed(1)}, ${bowX.toFixed(1)} ${y2.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
      const midX = 0.125 * x1 + 0.75 * bowX + 0.125 * x2;
      const midY = (y1 + y2) / 2;
      routes.set(edge.id, { d, midX, midY });
      continue;
    }

    // 4. Standard same-cluster cross-column curved Bezier with symmetric ±14px parallel separation
    //    and clean fan-in clearance for `member_of` channel links.
    const isChannelEdge = edge.kind === "member_of" || edge.kind === "subscribed_to";
    let channelNudgeY = 0;
    if (isChannelEdge && horizontalGap >= -12) {
      const below = hasPeerBelow.has(edge.from);
      const above = hasPeerAbove.has(edge.from);
      if (below && !above) channelNudgeY = -8;
      else if (above && !below) channelNudgeY = 8;
    }

    let x1: number;
    let y1: number;
    let x2: number;
    let y2: number;
    let c1x: number;
    let c1y: number;
    let c2x: number;
    let c2y: number;

    // Gentle directional fan offset on source port so multi-target fan-out arrowheads
    // (e.g. Coordinator -> Worker 1 / Worker 2 / Worker 3) never pile onto one pixel.
    const fanFromY = isChannelEdge ? 0 : clamp((toCy - fromCy) * 0.08, -14, 14);
    const fanToY = isChannelEdge ? clamp((fromCy - toCy) * 0.06, -12, 12) : 0;

    if (horizontalGap >= -12) {
      x1 = from.x + from.w + tipGap;
      y1 = clamp(fromCy + pOff + channelNudgeY + fanFromY, from.y + 14, from.y + from.h - 14);
      x2 = to.x - tipGap;
      y2 = clamp(toCy + pOff + fanToY, to.y + 14, to.y + to.h - 14);
      const span = Math.abs(x2 - x1);
      if (isChannelEdge) {
        // Long horizontal exit tangent keeps channel fan-in high & clear above tight peer arcs.
        c1x = x1 + clamp(span * 0.62, 36, 120);
        c2x = x2 - clamp(span * 0.30, 24, 96);
        c1y = y1;
        c2y = y2;
      } else {
        const ctrl = clamp(span * 0.48, 42, 160);
        c1x = x1 + ctrl;
        c1y = y1 + pOff * 0.85;
        c2x = x2 - ctrl;
        c2y = y2 + pOff * 0.85;
      }
    } else {
      x1 = from.x - tipGap;
      y1 = clamp(fromCy + pOff + fanFromY, from.y + 14, from.y + from.h - 14);
      x2 = to.x + to.w + tipGap;
      y2 = clamp(toCy + pOff + fanToY, to.y + 14, to.y + to.h - 14);
      const ctrl = clamp(Math.abs(x1 - x2) * 0.48, 42, 160);
      c1x = x1 - ctrl;
      c1y = y1 + pOff * 0.85;
      c2x = x2 + ctrl;
      c2y = y2 + pOff * 0.85;
    }

    const midX = 0.125 * x1 + 0.375 * c1x + 0.375 * c2x + 0.125 * x2;
    const midY = 0.125 * y1 + 0.375 * c1y + 0.375 * c2y + 0.125 * y2;
    const d = `M ${x1.toFixed(1)} ${y1.toFixed(1)} C ${c1x.toFixed(1)} ${c1y.toFixed(1)}, ${c2x.toFixed(1)} ${c2y.toFixed(1)}, ${x2.toFixed(1)} ${y2.toFixed(1)}`;
    routes.set(edge.id, { d, midX, midY });
  }

  return { routes, minGutterX };
}

/** Distinct shape + color semantic mark for every run state (never relies on color alone). */
function StatusMark({ state, size = 14 }: { state: ClusterRunState; size?: number }) {
  return (
    <span className="ag-status-mark" data-state={state} aria-hidden="true">
      {state === "running" ? (
        <Loader2 size={size} strokeWidth={2} className="ag-spin" />
      ) : state === "retrying" ? (
        <RefreshCw size={size - 1} strokeWidth={2} />
      ) : state === "waiting" || state === "queued" ? (
        <Clock size={size - 1} strokeWidth={1.9} />
      ) : state === "stalled" ? (
        <TriangleAlert size={size - 1} strokeWidth={2} />
      ) : state === "finished" ? (
        <CheckCircle2 size={size} strokeWidth={2} />
      ) : state === "halted" ? (
        <CirclePause size={size} strokeWidth={2} />
      ) : state === "failed" || state === "revoked" ? (
        <OctagonAlert size={size} strokeWidth={2} />
      ) : (
        <svg width={size} height={size} viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="4.5" stroke="currentColor" strokeWidth="1.6" />
        </svg>
      )}
    </span>
  );
}

/** Distinct Lucide icon per permission tier (zero duplicate circles). */
function PermissionTierIcon({ tier }: { tier: ClusterPermissionTier }) {
  if (tier === "root") return <KeyRound size={11.5} strokeWidth={1.85} aria-hidden="true" />;
  if (tier === "elevated") return <ShieldPlus size={12} strokeWidth={1.85} aria-hidden="true" />;
  if (tier === "role-skills") return <Wrench size={11.5} strokeWidth={1.85} aria-hidden="true" />;
  if (tier === "blind-firewall") return <Lock size={11.5} strokeWidth={1.85} aria-hidden="true" />;
  if (tier === "native") return <MessageSquare size={11.5} strokeWidth={1.85} aria-hidden="true" />;
  return <Eye size={12} strokeWidth={1.85} aria-hidden="true" />;
}

function ClusterProgressTrack({ completed, halted, total }: { completed: number; halted: number; total: number }) {
  const donePct = total > 0 ? clamp((completed / total) * 100, 0, 100) : 0;
  const haltedPct = total > 0 ? clamp((halted / total) * 100, 0, Math.max(0, 100 - donePct)) : 0;
  return (
    <div className="ag-progress-track" aria-hidden="true">
      {donePct > 0 && <div className="ag-progress-seg" data-tone="finished" style={{ width: `${donePct}%` }} />}
      {haltedPct > 0 && <div className="ag-progress-seg" data-tone="halted" style={{ width: `${haltedPct}%` }} />}
    </div>
  );
}

function ArchitecturalSkeleton() {
  return (
    <div className="ag-skel-stage" role="status" aria-label="Loading agent clusters">
      <div className="ag-skel-hull">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <div className="ag-bone" style={{ width: 170, height: 14 }} />
          <div className="ag-bone" style={{ width: 58, height: 12 }} />
        </div>
        <div className="ag-skel-cols">
          {[0, 1, 2].map((col) => (
            <div key={col} className="ag-skel-card">
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                <div className="ag-bone" style={{ width: "62%", height: 13 }} />
                <div className="ag-bone" style={{ width: 42, height: 11 }} />
              </div>
              <div className="ag-bone" style={{ width: "48%", height: 11 }} />
              <div className="ag-bone" style={{ width: "84%", height: 11 }} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

interface NodeInspectorProps {
  node: ClusterGraphNode;
  allNodesById: Map<string, ClusterGraphNode>;
  edges: EnrichedEdge[];
  roomBySlug: Map<string, ClusterGraphRoom>;
  now: number;
  onClose(): void;
  onSelectPeer(peerId: string, edgeId: string): void;
  onHoverPeerEdge(edgeId: string | null): void;
  onRefreshGraph(): Promise<void>;
}

function NodeInspector({
  node,
  allNodesById,
  edges,
  roomBySlug,
  now,
  onClose,
  onSelectPeer,
  onHoverPeerEdge,
  onRefreshGraph,
}: NodeInspectorProps) {
  const [optimisticCaps, setOptimisticCaps] = useState<string[] | null>(null);
  const [pendingToggle, setPendingToggle] = useState<string | null>(null);
  const [scopesOpen, setScopesOpen] = useState(false);
  const [taskBusy, setTaskBusy] = useState<"halt" | "retry" | null>(null);

  const commPeers = useMemo(() => {
    if (node.nodeType === "room") return [];
    const rows: {
      edge: EnrichedEdge;
      peer: ClusterGraphNode;
      pillText: string;
      splitTitle?: string;
      total: number;
      lastMs: number;
    }[] = [];

    for (const e of edges) {
      if (e.kind !== "messaged") continue;
      if (e.from !== node.id && e.to !== node.id) continue;
      const peerId = e.from === node.id ? e.to : e.from;
      const peer = allNodesById.get(peerId);
      if (!peer || peer.nodeType === "room") continue;

      const total = edgeTotalMessages(e);
      let pillText: string;
      let splitTitle: string | undefined;
      if (e.bidirectional) {
        pillText = total > 0 ? `↔ ${formatMsgCount(total)}` : "↔";
        if (typeof e.sentCount === "number" && typeof e.receivedCount === "number" && e.sentCount > 0 && e.receivedCount > 0) {
          const outCount = e.from === node.id ? e.sentCount : e.receivedCount;
          const inCount = e.from === node.id ? e.receivedCount : e.sentCount;
          splitTitle = `${outCount} sent · ${inCount} received`;
        }
      } else if (e.from === node.id) {
        pillText = `→ ${total > 0 ? total : 1}`;
        splitTitle = `${formatMsgCount(total > 0 ? total : 1)} sent`;
      } else {
        pillText = `← ${total > 0 ? total : 1}`;
        splitTitle = `${formatMsgCount(total > 0 ? total : 1)} received`;
      }

      rows.push({
        edge: e,
        peer,
        pillText,
        splitTitle,
        total,
        lastMs: parseTimestampMs(e.lastMessageAt) ?? 0,
      });
    }

    rows.sort((a, b) => b.lastMs - a.lastMs || b.total - a.total || a.peer.displayName.localeCompare(b.peer.displayName));
    return rows;
  }, [node.id, node.nodeType, edges, allNodesById]);

  const relatedRoomSlugs = useMemo(() => {
    const out: string[] = [];
    const push = (slug: string | null | undefined) => {
      if (!slug || slug === "*") return;
      const clean = slug.replace(/^room:/, "").replace(/^#/, "");
      if (clean && !out.includes(clean)) out.push(clean);
    };
    if (node.nodeType === "room") push(node.roomSlug || node.id);
    for (const r of node.rooms) push(r);
    for (const e of edges) {
      if (e.from === node.id && (e.kind === "member_of" || e.kind === "subscribed_to" || e.kind === "messaged")) {
        if (e.to.startsWith("room:")) push(e.to);
      }
      if (e.to === node.id && e.from.startsWith("room:")) push(e.from);
    }
    return out;
  }, [node, edges]);

  const [activeRoomSlug, setActiveRoomSlug] = useState<string | null>(() => relatedRoomSlugs[0] ?? null);
  useEffect(() => {
    setOptimisticCaps(null);
    setScopesOpen(false);
    setActiveRoomSlug(relatedRoomSlugs[0] ?? null);
  }, [node.id, relatedRoomSlugs]);

  const [roomDetail, setRoomDetail] = useState<RoomDetailResponse | null>(null);
  const [roomLoading, setRoomLoading] = useState(false);
  const [roomError, setRoomError] = useState<string | null>(null);
  const [steerBody, setSteerBody] = useState("");
  const [steerSending, setSteerSending] = useState(false);

  const [logsOpen, setLogsOpen] = useState(false);
  const [logsData, setLogsData] = useState<TaskLogsResponse | null>(null);
  const [logsLoading, setLogsLoading] = useState(false);
  const [logsError, setLogsError] = useState<string | null>(null);

  useEffect(() => {
    setLogsOpen(false);
    setLogsData(null);
    setLogsError(null);
    setSteerBody("");
  }, [node.id]);

  const loadRoom = useCallback(async (slug: string, signal?: AbortSignal) => {
    setRoomLoading(true);
    setRoomError(null);
    try {
      const detail = await fetchClusterRoom(slug, signal);
      if (!signal?.aborted) setRoomDetail(detail);
    } catch (err) {
      if (!signal?.aborted) {
        setRoomDetail(null);
        setRoomError(err instanceof Error ? err.message : "Could not load channel thread.");
      }
    } finally {
      if (!signal?.aborted) setRoomLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!activeRoomSlug) {
      setRoomDetail(null);
      setRoomError(null);
      return;
    }
    const ctl = new AbortController();
    void loadRoom(activeRoomSlug, ctl.signal);
    return () => ctl.abort();
  }, [activeRoomSlug, loadRoom]);

  const loadLogs = useCallback(async (taskId: string, signal?: AbortSignal) => {
    setLogsLoading(true);
    setLogsError(null);
    try {
      const res = await fetchTaskLogs(taskId, 100, signal);
      if (!signal?.aborted) setLogsData(res);
    } catch (err) {
      if (!signal?.aborted) {
        setLogsError(err instanceof Error ? err.message : "Could not load task logs.");
      }
    } finally {
      if (!signal?.aborted) setLogsLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!logsOpen || !node.task?.taskId) return;
    const ctl = new AbortController();
    void loadLogs(node.task.taskId, ctl.signal);
    return () => ctl.abort();
  }, [logsOpen, node.task?.taskId, loadLogs]);

  const showPermissions = node.nodeType !== "room" && node.permissionTier !== "native";
  const isRoot = node.permissionTier === "root";
  const isBlindFirewall = node.permissionTier === "blind-firewall";
  const canEditPerms = showPermissions && !isRoot && !isBlindFirewall;

  const activeCaps = optimisticCaps ?? node.capabilities;
  const capGroups = useMemo(() => groupCapabilities(activeCaps), [activeCaps]);
  const quickToggles = useMemo(() => quickToggleSpecsFor(node), [node]);

  const applyPermissionToggle = async (spec: QuickToggleSpec, checked: boolean, isUndo = false) => {
    setPendingToggle(spec.capability);
    const prevCaps = optimisticCaps ?? node.capabilities;
    const nextCaps = checked
      ? [...new Set([...prevCaps, spec.capability])]
      : prevCaps.filter((c) => c !== spec.capability);
    setOptimisticCaps(nextCaps);
    try {
      const result = await patchAgentPermissions(
        node.id,
        checked ? { grantCapabilities: [spec.capability] } : { revokeCapabilities: [spec.capability] },
      );
      if (result.capabilities) setOptimisticCaps(result.capabilities);
      if (isUndo) {
        toast.success(`Reverted ${spec.label}`, { id: "ag-toast", position: "bottom-center" });
      } else {
        toast.success(`${checked ? "Granted" : "Revoked"} ${spec.label}`, {
          id: "ag-toast",
          position: "bottom-center",
          action: {
            label: "Undo",
            onClick: () => {
              void applyPermissionToggle(spec, !checked, true);
            },
          },
        });
      }
      void onRefreshGraph();
    } catch (err) {
      setOptimisticCaps(prevCaps);
      toast.error(err instanceof Error ? err.message : "Permission update rejected", {
        id: "ag-toast",
        position: "bottom-center",
      });
    } finally {
      setPendingToggle(null);
    }
  };

  const handleToggleCapability = (spec: QuickToggleSpec, checked: boolean) => {
    if (pendingToggle) return;
    void applyPermissionToggle(spec, checked, false);
  };

  const handleTaskControl = async (action: "halt" | "retry") => {
    if (!node.task?.taskId || taskBusy) return;
    setTaskBusy(action);
    try {
      await controlClusterTask(node.task.taskId, { action });
      toast.success(action === "halt" ? `Halted ${node.displayName}` : `Retrying ${node.displayName}`, {
        id: "ag-toast",
        position: "bottom-center",
      });
      await onRefreshGraph();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : `Could not ${action} task`, {
        id: "ag-toast",
        position: "bottom-center",
      });
    } finally {
      setTaskBusy(null);
    }
  };

  const handleSteerSubmit = async (e: FormEvent) => {
    e.preventDefault();
    const trimmed = steerBody.trim();
    if (!activeRoomSlug || !trimmed || steerSending) return;
    setSteerSending(true);
    try {
      const mentions = node.nodeType !== "room" ? [node.id] : undefined;
      await steerClusterRoom(activeRoomSlug, { body: trimmed, mentions });
      setSteerBody("");
      toast.success(
        node.nodeType !== "room"
          ? `Steered @${node.id} in #${activeRoomSlug}`
          : `Steer posted to #${activeRoomSlug}`,
        { id: "ag-toast", position: "bottom-center" },
      );
      await loadRoom(activeRoomSlug);
      void onRefreshGraph();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send steer", {
        id: "ag-toast",
        position: "bottom-center",
      });
    } finally {
      setSteerSending(false);
    }
  };

  const elapsed = formatDurationMs(nodeElapsedMs(node, now));
  const modelText = harnessModelText(node);
  const retryBadge = formatRetryBadge(node);
  // Resolve Etude Team note link from node itself OR its primary room (works for both workers and rooms).
  const etudeNoteId =
    node.etudeNoteId ||
    (activeRoomSlug ? roomBySlug.get(activeRoomSlug)?.etudeNoteId : "") ||
    roomDetail?.room.etudeNoteId ||
    "";
  const latestMessages = useMemo(() => (roomDetail?.messages ?? []).slice(-12), [roomDetail]);
  const summaryText = node.activity || node.task?.summary || "";

  const hasActions = Boolean(
    node.conversationId || etudeNoteId || node.task?.canHalt || node.task?.canRetry,
  );

  return (
    <>
      <div className="ag-inspector-backdrop" onClick={onClose} aria-hidden="true" />
      <aside className="ag-inspector" role="complementary" aria-label={`Inspector for ${node.displayName}`}>
        <div className="ag-sheet-handle" aria-hidden="true" />
        <header className="ag-insp-head">
          <div className="ag-insp-head-main">
            <div className="ag-insp-title-row">
              {node.nodeType === "room" ? (
                <h2 className="ag-insp-name">
                  <span className="ag-room-hash">#</span>
                  {node.roomSlug || node.displayName}
                </h2>
              ) : (
                <h2 className="ag-insp-name">{node.displayName}</h2>
              )}
            </div>

            <div className="ag-insp-sub">
              {node.nodeType === "room" ? (
                <span>{node.visibility === "private" ? "Private channel" : "Etude Team channel"}</span>
              ) : (
                <>
                  {node.role && <span>{node.role}</span>}
                  <span className="ag-insp-handle">@{node.id}</span>
                  {modelText && <span className="ag-model-tag">{modelText}</span>}
                </>
              )}
            </div>

            <div className="ag-insp-status-row">
              {node.nodeType !== "room" && (
                <span className="ag-state-badge">
                  <StatusMark state={node.runState} size={13} />
                  <span>{stateLabel(node.runState)}</span>
                </span>
              )}
              {elapsed && <span className="ag-verify-badge ag-tabular">{elapsed}</span>}
              {retryBadge && <span className="ag-retry-pill">{retryBadge}</span>}
              {node.task?.verifyStatus && <span className="ag-verify-badge">{node.task.verifyStatus}</span>}
            </div>
          </div>

          <button type="button" className="ag-close-btn" onClick={onClose} aria-label="Close inspector">
            <X size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>
        </header>

        <div className="ag-insp-body">
          {/* 1. Compact Current Activity + Error */}
          {(summaryText || node.task?.error) && (
            <section className="ag-sec" aria-label="Activity summary">
              {summaryText && <p className="ag-summary-copy">{summaryText}</p>}
              {node.task?.error && (
                <div className="ag-perm-notice" role="alert">
                  <OctagonAlert size={15} strokeWidth={1.85} aria-hidden="true" />
                  <span>{node.task.error}</span>
                </div>
              )}
            </section>
          )}

          {/* 2. Action Buttons Row right below Activity */}
          {hasActions && (
            <div className="ag-insp-actions">
              {node.task?.canHalt && (
                <button
                  type="button"
                  className="ag-act-btn"
                  data-tone="danger"
                  disabled={taskBusy !== null}
                  onClick={() => void handleTaskControl("halt")}
                >
                  {taskBusy === "halt" ? (
                    <Loader2 size={14} className="ag-spin" aria-hidden="true" />
                  ) : (
                    <Square size={13} strokeWidth={2} aria-hidden="true" />
                  )}
                  <span>Halt</span>
                </button>
              )}
              {node.task?.canRetry && (
                <button
                  type="button"
                  className="ag-act-btn"
                  data-tone="primary"
                  disabled={taskBusy !== null}
                  onClick={() => void handleTaskControl("retry")}
                >
                  {taskBusy === "retry" ? (
                    <Loader2 size={14} className="ag-spin" aria-hidden="true" />
                  ) : (
                    <RotateCcw size={13.5} strokeWidth={1.9} aria-hidden="true" />
                  )}
                  <span>Retry</span>
                </button>
              )}
              {node.conversationId && (
                <button
                  type="button"
                  className="ag-act-btn"
                  onClick={() => navigate("/agents", { top: true })}
                >
                  <MessageSquare size={14} strokeWidth={1.85} aria-hidden="true" />
                  <span>Open chat</span>
                </button>
              )}
              {etudeNoteId && (
                <button
                  type="button"
                  className="ag-act-btn"
                  onClick={() => navigate(`/notes?id=${encodeURIComponent(etudeNoteId)}`, { top: true })}
                >
                  <BookOpen size={14} strokeWidth={1.85} aria-hidden="true" />
                  <span>Open in Etude Team</span>
                </button>
              )}
            </div>
          )}

          {/* 3. Permissions (4 plain-English toggles + collapsed scopes disclosure) */}
          {showPermissions && (
            <section className="ag-sec" aria-label="Permissions">
              <div className="ag-sec-head">
                <h3 className="ag-sec-title">Permissions</h3>
                <span className="ag-sec-meta">
                  {permissionTierLabel(node.permissionTier)} · {formatScopeCount(activeCaps.length)}
                </span>
              </div>

              {isBlindFirewall ? (
                <div className="ag-perm-notice" role="note">
                  <Lock size={15} strokeWidth={1.85} aria-hidden="true" />
                  <span>
                    Blind evaluation firewall active. Context, notebook, and team memory capabilities are locked to
                    preserve unbiased review.
                  </span>
                </div>
              ) : isRoot ? (
                <div className="ag-perm-notice" role="note">
                  <KeyRound size={15} strokeWidth={1.85} aria-hidden="true" />
                  <span>Root coordinator privileges are managed by the host session and cannot be toggled here.</span>
                </div>
              ) : canEditPerms ? (
                <div className="ag-toggle-list" role="group" aria-label="Quick capability toggles">
                  {quickToggles.map((spec) => {
                    const enabled = activeCaps.includes(spec.capability);
                    const busy = pendingToggle === spec.capability;
                    return (
                      <div key={spec.id} className="ag-toggle-row">
                        <div className="ag-toggle-copy">
                          <span className="ag-toggle-label">{spec.label}</span>
                          <span className="ag-toggle-help" title={spec.capability}>
                            {spec.helper}
                          </span>
                        </div>
                        <Switch
                          size="sm"
                          checked={enabled}
                          disabled={busy || pendingToggle !== null}
                          aria-label={`Toggle ${spec.label}`}
                          onCheckedChange={(next) => handleToggleCapability(spec, next)}
                        />
                      </div>
                    );
                  })}
                </div>
              ) : null}

              {capGroups.length > 0 && (
                <>
                  <button
                    type="button"
                    className="ag-scopes-disclosure"
                    aria-expanded={scopesOpen}
                    onClick={() => setScopesOpen((v) => !v)}
                  >
                    <ChevronRight size={13.5} aria-hidden="true" />
                    <span>{activeCaps.length} granted {activeCaps.length === 1 ? "scope" : "scopes"}</span>
                  </button>
                  {scopesOpen && (
                    <div className="ag-cap-groups">
                      {capGroups.map((group) => (
                        <div key={group.key} className="ag-cap-group">
                          <span className="ag-cap-group-label">{group.label}</span>
                          <div className="ag-cap-chips">
                            {group.items.map((cap) => (
                              <span key={cap} className="ag-cap-chip">
                                {cap}
                              </span>
                            ))}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              )}
            </section>
          )}

          {/* 3.5. Communicating With (direct Agent↔Agent peers) */}
          {commPeers.length > 0 && (
            <section className="ag-sec" aria-label="Communicating with">
              <div className="ag-sec-head">
                <h3 className="ag-sec-title">
                  Communicating with <span className="ag-sec-count">({commPeers.length})</span>
                </h3>
              </div>

              <div className="ag-peer-list">
                {commPeers.map(({ edge, peer, pillText, splitTitle }) => (
                  <button
                    key={edge.id}
                    type="button"
                    className="ag-peer-row"
                    title={splitTitle}
                    aria-label={`Select ${peer.displayName} (@${peer.id}), ${splitTitle ?? pillText}`}
                    onPointerEnter={() => onHoverPeerEdge(edge.id)}
                    onPointerLeave={() => onHoverPeerEdge(null)}
                    onClick={() => {
                      onHoverPeerEdge(null);
                      onSelectPeer(peer.id, edge.id);
                    }}
                  >
                    <div className="ag-peer-top">
                      <span className="ag-peer-id">
                        <StatusMark state={peer.runState} size={13} />
                        <span className="ag-peer-name-wrap">
                          <span className="ag-peer-name">{peer.displayName}</span>
                          <span className="ag-peer-handle">@{peer.id}</span>
                        </span>
                      </span>
                      <span className="ag-peer-pill">{pillText}</span>
                    </div>
                    {edge.lastMessagePreview && (
                      <span className="ag-peer-preview">{edge.lastMessagePreview}</span>
                    )}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* 4. Channel Feed + Shared Artifacts (visible above the fold!) */}
          {relatedRoomSlugs.length > 0 && activeRoomSlug && (
            <section className="ag-sec" aria-label="Channel thread">
              <div className="ag-sec-head">
                <h3 className="ag-sec-title">
                  Channel <span className="ag-room-hash">#</span>
                  {activeRoomSlug}
                </h3>
                <button
                  type="button"
                  className="ag-icon-mini"
                  onClick={() => void loadRoom(activeRoomSlug)}
                  disabled={roomLoading}
                  aria-label="Refresh channel thread"
                >
                  <RefreshCw size={13.5} className={roomLoading ? "ag-spin" : undefined} aria-hidden="true" />
                </button>
              </div>

              {relatedRoomSlugs.length > 1 && (
                <div className="ag-room-switcher" role="group" aria-label="Select channel">
                  {relatedRoomSlugs.map((slug) => (
                    <button
                      key={slug}
                      type="button"
                      className="ag-room-chip"
                      aria-pressed={activeRoomSlug === slug}
                      onClick={() => setActiveRoomSlug(slug)}
                    >
                      #{slug}
                    </button>
                  ))}
                </div>
              )}

              {roomLoading && !roomDetail ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <div className="ag-bone" style={{ height: 48 }} />
                  <div className="ag-bone" style={{ height: 42 }} />
                </div>
              ) : roomError ? (
                <p className="ag-summary-copy">{roomError}</p>
              ) : latestMessages.length === 0 ? (
                <p className="ag-summary-copy">No messages in #{activeRoomSlug} yet.</p>
              ) : (
                <div className="ag-thread-list" role="log" aria-label={`Messages in #${activeRoomSlug}`}>
                  {latestMessages.map((msg) => {
                    const isSteer = msg.kind === "human_steer";
                    return (
                      <article key={msg.id} className="ag-msg" data-steer={isSteer || undefined}>
                        <div className="ag-msg-head">
                          <span className="ag-msg-author-wrap">
                            <span className="ag-msg-author">{msg.author}</span>
                            {isSteer && <span className="ag-steer-tag">Steer</span>}
                          </span>
                          <time className="ag-msg-time">{formatClockTime(msg.createdAt)}</time>
                        </div>
                        <p className="ag-msg-body">{msg.body}</p>
                      </article>
                    );
                  })}
                </div>
              )}

              {roomDetail && roomDetail.artifacts.length > 0 && (
                <details className="ag-artifacts ag-scopes-details">
                  <summary className="ag-scopes-summary">
                    <ChevronRight size={13} className="ag-scopes-chevron" aria-hidden="true" />
                    <span>
                      Shared {roomDetail.artifacts.length === 1 ? "artifact" : "artifacts"} ({roomDetail.artifacts.length})
                    </span>
                  </summary>
                  <div className="ag-artifacts-list">
                    {roomDetail.artifacts.slice(-4).map((art) => (
                      <div key={art.id} className="ag-artifact-row">
                        <span className="truncate">{art.title}</span>
                        {art.noteId && (
                          <button
                            type="button"
                            className="ag-offline-retry"
                            onClick={() => navigate(`/notes?id=${encodeURIComponent(art.noteId!)}`, { top: true })}
                          >
                            Open
                          </button>
                        )}
                      </div>
                    ))}
                  </div>
                </details>
              )}
            </section>
          )}

          {/* 5. Collapsible Task Logs */}
          {node.task?.taskId && (
            <section className="ag-sec" aria-label="Task logs">
              <div className="ag-sec-head">
                <button
                  type="button"
                  className="ag-logs-toggle"
                  aria-expanded={logsOpen}
                  onClick={() => setLogsOpen((v) => !v)}
                >
                  <span className="ag-logs-toggle-left">
                    <ChevronRight size={14} className="ag-logs-chevron" aria-hidden="true" />
                    <Terminal size={13.5} strokeWidth={1.8} aria-hidden="true" />
                    <span>Task logs</span>
                  </span>
                </button>
                {logsOpen && (
                  <button
                    type="button"
                    className="ag-icon-mini"
                    onClick={() => void loadLogs(node.task!.taskId)}
                    disabled={logsLoading}
                    aria-label="Refresh task logs"
                  >
                    <RefreshCw size={13.5} className={logsLoading ? "ag-spin" : undefined} aria-hidden="true" />
                  </button>
                )}
              </div>

              {logsOpen &&
                (logsLoading && !logsData ? (
                  <div className="ag-bone" style={{ height: 110 }} />
                ) : logsError ? (
                  <p className="ag-summary-copy">{logsError}</p>
                ) : (
                  <pre className="ag-log-box">{logsData?.text?.trim() || "No log output yet."}</pre>
                ))}
            </section>
          )}
        </div>

        {/* 6. Sticky Bottom Steer Composer — always reachable without scrolling */}
        {relatedRoomSlugs.length > 0 && activeRoomSlug && (
          <footer className="ag-insp-footer">
            <form className="ag-steer-form" onSubmit={(e) => void handleSteerSubmit(e)}>
              <input
                type="text"
                className="ag-steer-input"
                value={steerBody}
                onChange={(e) => setSteerBody(e.target.value)}
                placeholder={
                  node.nodeType !== "room"
                    ? `Steer @${node.id} in #${activeRoomSlug}…`
                    : `Post steer to #${activeRoomSlug}…`
                }
                aria-label={
                  node.nodeType !== "room"
                    ? `Steer @${node.id} in #${activeRoomSlug}`
                    : `Post steer message to #${activeRoomSlug}`
                }
                disabled={steerSending}
              />
              <button
                type="submit"
                className="ag-act-btn"
                data-tone="primary"
                disabled={steerSending || !steerBody.trim()}
              >
                {steerSending ? (
                  <Loader2 size={13.5} className="ag-spin" aria-hidden="true" />
                ) : (
                  <Send size={13} strokeWidth={1.9} aria-hidden="true" />
                )}
                <span>Send</span>
              </button>
            </form>
          </footer>
        )}
      </aside>
    </>
  );
}

export function AgentGraphPage({ initialClusterId, initialNodeId }: AgentGraphPageProps = {}) {
  const initialParams = useMemo(() => {
    const isSmallPhone = typeof window !== "undefined" && window.innerWidth < 640;
    if (typeof location === "undefined") {
      return {
        cluster: initialClusterId ?? "all",
        chatId: null as string | null,
        node: initialNodeId ?? null,
        view: (isSmallPhone ? "list" : "graph") as ViewMode,
      };
    }
    const sp = new URLSearchParams(location.search);
    const rawView = sp.get("view");
    const view: ViewMode =
      rawView === "list" || rawView === "graph" ? rawView : isSmallPhone ? "list" : "graph";
    const chatId = sp.get("chat")?.trim() || null;
    const rawScope = sp.get("scope");
    const scopeCluster =
      initialClusterId ??
      sp.get("cluster") ??
      (chatId && rawScope === "chat" ? `chat:${chatId}` : "all");
    return {
      cluster: scopeCluster,
      chatId,
      node: initialNodeId ?? sp.get("node") ?? null,
      view,
    };
  }, [initialClusterId, initialNodeId]);

  const [snapshot, setSnapshot] = useState<ClusterGraphSnapshot | null>(null);
  const [streamStatus, setStreamStatus] = useState<StreamStatus>("connecting");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>("all");
  const autoScopedRef = useRef(false);
  const [selectedCluster, setSelectedCluster] = useState<string>(initialParams.cluster);
  const [query, setQuery] = useState("");
  const [viewMode, setViewMode] = useState<ViewMode>(initialParams.view);
  const [linkMode, setLinkMode] = useState<LinkMode>("all");
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(initialParams.node);
  const [hoveredNodeId, setHoveredNodeId] = useState<string | null>(null);
  const [hoveredEdgeId, setHoveredEdgeId] = useState<string | null>(null);
  const [pinnedEdgeId, setPinnedEdgeId] = useState<string | null>(null);
  const [inspectorHoverEdgeId, setInspectorHoverEdgeId] = useState<string | null>(null);
  const [focusedEdgeId, setFocusedEdgeId] = useState<string | null>(null);
  const [manualOffsets, setManualOffsets] = useState<Record<string, Point>>({});
  const [camera, setCamera] = useState<Camera>({ x: 32, y: 32, scale: 1, animate: false });
  const [canvasSize, setCanvasSize] = useState<{ w: number; h: number }>({ w: 960, h: 640 });
  const [isPanning, setIsPanning] = useState(false);
  const [spacePan, setSpacePan] = useState(false);
  const [draggingNodeId, setDraggingNodeId] = useState<string | null>(null);
  const [draggingHullId, setDraggingHullId] = useState<string | null>(null);
  const [shortcutsOpen, setShortcutsOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  const pageRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [canvasEl, setCanvasEl] = useState<HTMLDivElement | null>(null);
  const setCanvasNode = useCallback((el: HTMLDivElement | null) => {
    canvasRef.current = el;
    setCanvasEl(el);
  }, []);
  const hasAutoFitRef = useRef(false);
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  const spacePanRef = useRef(false);
  spacePanRef.current = spacePan;
  const lastFocusedClusterRef = useRef<number>(-1);
  const edgeLeaveTimerRef = useRef<number | null>(null);

  const isMac = useMemo(
    () => typeof navigator !== "undefined" && /Mac|iPhone|iPad|iPod/i.test(navigator.platform || navigator.userAgent),
    [],
  );

  const clearEdgeLeaveTimer = useCallback(() => {
    if (edgeLeaveTimerRef.current !== null) {
      window.clearTimeout(edgeLeaveTimerRef.current);
      edgeLeaveTimerRef.current = null;
    }
  }, []);

  const enterEdgeHover = useCallback(
    (edgeId: string) => {
      clearEdgeLeaveTimer();
      setHoveredEdgeId(edgeId);
    },
    [clearEdgeLeaveTimer],
  );

  const leaveEdgeHover = useCallback(
    (edgeId: string) => {
      clearEdgeLeaveTimer();
      edgeLeaveTimerRef.current = window.setTimeout(() => {
        edgeLeaveTimerRef.current = null;
        setHoveredEdgeId((prev) => (prev === edgeId ? null : prev));
      }, 95);
    },
    [clearEdgeLeaveTimer],
  );

  useEffect(() => () => clearEdgeLeaveTimer(), [clearEdgeLeaveTimer]);

  useEffect(() => {
    return subscribeClusterGraph({
      onSnapshot: (snap) => setSnapshot(snap),
      onStatus: (st) => setStreamStatus(st),
    });
  }, []);

  const refreshNow = useCallback(async () => {
    try {
      const snap = await fetchClusterGraph();
      setSnapshot(snap);
      setStreamStatus((prev) => (snap.hubConnected ? (prev === "live" ? "live" : "polling") : "offline"));
    } catch {
      setStreamStatus("offline");
    }
  }, []);

  const merged = useMemo(() => {
    if (!snapshot) {
      return {
        nodes: [] as ClusterGraphNode[],
        edges: [] as EnrichedEdge[],
        roomBySlug: new Map<string, ClusterGraphRoom>(),
      };
    }
    return mergeRoomNodes(snapshot);
  }, [snapshot]);

  const allNodesById = useMemo(() => new Map(merged.nodes.map((n) => [n.id, n])), [merged.nodes]);

  const hasLiveNodes = useMemo(
    () => merged.nodes.some((n) => n.nodeType !== "room" && LIVE_STATES.has(n.runState)),
    [merged.nodes],
  );
  useVisibleInterval(() => setNow(Date.now()), 1000, hasLiveNodes);

  const clusterOptions = useMemo(() => {
    if (!snapshot) return [] as { clusterId: string; label: string; group: ClusterGraphGroup }[];
    const seen = new Set<string>();
    const rawList: ClusterGraphGroup[] = [];
    for (const c of snapshot.clusters) {
      seen.add(c.clusterId);
      rawList.push(c);
    }
    for (const n of merged.nodes) {
      if (n.clusterId && !seen.has(n.clusterId)) {
        seen.add(n.clusterId);
        rawList.push({
          clusterId: n.clusterId,
          label: n.clusterId,
          nodeIds: [],
          roomSlugs: [],
          runningCount: 0,
          waitingCount: 0,
          stalledCount: 0,
          finishedCount: 0,
          haltedCount: 0,
          failedCount: 0,
          totalCount: 0,
          startedAt: "",
          elapsedSeconds: 0,
        });
      }
    }
    return rawList.map((group) => {
      const groupNodes = merged.nodes.filter((n) => n.clusterId === group.clusterId);
      return {
        clusterId: group.clusterId,
        label: formatClusterTitle(group.clusterId, group, groupNodes, merged.roomBySlug),
        group,
      };
    });
  }, [snapshot, merged.nodes, merged.roomBySlug]);

  // Auto-focus Active tab on first load when historical finished runs would otherwise bury live work.
  useEffect(() => {
    if (autoScopedRef.current || !snapshot) return;
    autoScopedRef.current = true;
    const agents = merged.nodes.filter((n) => n.nodeType !== "room");
    const activeCnt = agents.filter((n) => LIVE_STATES.has(n.runState)).length;
    const finishedCnt = agents.filter((n) => n.runState === "finished").length;
    if (activeCnt > 0 && finishedCnt > 3) {
      setStatusFilter("active");
    }
  }, [snapshot, merged.nodes]);

  const chatClusterId = useMemo(() => {
    if (!initialParams.chatId) return null;
    const byConv = merged.nodes.find((n) => n.conversationId === initialParams.chatId);
    if (byConv?.clusterId) return byConv.clusterId;
    const direct = `chat:${initialParams.chatId}`;
    return clusterOptions.some((c) => c.clusterId === direct) ? direct : null;
  }, [initialParams.chatId, merged.nodes, clusterOptions]);

  const effectiveCluster =
    selectedCluster !== "all" && clusterOptions.some((c) => c.clusterId === selectedCluster)
      ? selectedCluster
      : "all";

  const { visibleNodes, visibleEdges } = useMemo(() => {
    const q = query.trim().toLowerCase();

    const clusterScoped =
      effectiveCluster === "all"
        ? merged.nodes
        : merged.nodes.filter((n) => n.clusterId === effectiveCluster);

    const matchesFilter = (n: ClusterGraphNode) => {
      if (statusFilter === "all") return true;
      if (statusFilter === "active") return LIVE_STATES.has(n.runState);
      if (statusFilter === "finished") return n.runState === "finished";
      if (statusFilter === "halted") return HALTED_STATES.has(n.runState);
      return true;
    };

    const matchesQuery = (n: ClusterGraphNode) => {
      if (!q) return true;
      const hay = [
        n.displayName,
        n.id,
        n.role,
        n.harness,
        n.model,
        n.roomSlug ?? "",
        n.activity,
        n.task?.summary ?? "",
        ...n.capabilities,
      ]
        .join(" ")
        .toLowerCase();
      return hay.includes(q);
    };

    const matchedIds = new Set<string>();
    for (const n of clusterScoped) {
      if (n.nodeType !== "room" && matchesFilter(n) && matchesQuery(n)) {
        matchedIds.add(n.id);
      } else if (n.nodeType === "room" && statusFilter === "all" && matchesQuery(n)) {
        matchedIds.add(n.id);
      }
    }

    if (statusFilter !== "all" && !q) {
      for (const e of merged.edges) {
        if (matchedIds.has(e.from) && clusterScoped.some((n) => n.id === e.to && n.nodeType === "room")) {
          matchedIds.add(e.to);
        }
        if (matchedIds.has(e.to) && clusterScoped.some((n) => n.id === e.from && n.nodeType === "room")) {
          matchedIds.add(e.from);
        }
      }
    }

    const vNodes = clusterScoped.filter((n) => matchedIds.has(n.id));
    const vEdges = merged.edges.filter((e) => matchedIds.has(e.from) && matchedIds.has(e.to));
    return { visibleNodes: vNodes, visibleEdges: vEdges };
  }, [merged.nodes, merged.edges, effectiveCluster, statusFilter, query]);

  const displayedEdges = useMemo(() => {
    if (linkMode === "comms") return visibleEdges.filter((e) => e.kind === "messaged");
    if (linkMode === "hierarchy") return visibleEdges.filter((e) => e.kind !== "messaged");
    return visibleEdges;
  }, [visibleEdges, linkMode]);

  const communicatingNodeIds = useMemo(() => {
    const ids = new Set<string>();
    for (const e of displayedEdges) {
      if (e.kind === "messaged") {
        ids.add(e.from);
        ids.add(e.to);
      }
    }
    return ids;
  }, [displayedEdges]);

  const layout = useMemo(
    () =>
      computeClusterLayout(
        clusterOptions.map((c) => c.group),
        visibleNodes,
        merged.roomBySlug,
        manualOffsets,
      ),
    [clusterOptions, visibleNodes, merged.roomBySlug, manualOffsets],
  );

  const edgeRouting = useMemo(
    () => computeAllEdgeRoutes(displayedEdges, layout),
    [displayedEdges, layout],
  );

  // Include any outer-left gutter wires in the fit bounding box so Fit never clips gutter lines.
  const fullFitBounds = useMemo<Box>(() => {
    if (edgeRouting.minGutterX === null) return layout.bounds;
    const minX = Math.min(layout.bounds.x, edgeRouting.minGutterX - 10);
    const maxX = layout.bounds.x + layout.bounds.w;
    return { ...layout.bounds, x: minX, w: Math.max(1, maxX - minX) };
  }, [layout.bounds, edgeRouting.minGutterX]);

  const selectedNode = useMemo(
    () => (selectedNodeId ? merged.nodes.find((n) => n.id === selectedNodeId) ?? null : null),
    [selectedNodeId, merged.nodes],
  );

  // Track canvas container dimensions for edge popover viewport clamping without reading refs during render.
  useEffect(() => {
    const el = canvasEl;
    if (!el || viewMode !== "graph") return;
    const update = () => {
      setCanvasSize({ w: el.clientWidth || 960, h: el.clientHeight || 640 });
    };
    update();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [canvasEl, viewMode]);

  const computeFitCamera = useCallback((box: Box, animate = true, minFitScale = MIN_SCALE): Camera | null => {
    const el = canvasRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return null;
    const isNarrow = rect.width < 520;
    const padX = rect.width >= 1024 ? 28 : 20;
    const padTop = rect.width >= 1024 ? 28 : 18;
    // Reserve clean bottom clearance so floating bottom-left link HUD & bottom-right zoom HUD never cover cards.
    const padBottom = isNarrow ? 88 : rect.width >= 1024 ? 58 : 62;
    const availW = Math.max(120, rect.width - padX * 2);
    const availH = Math.max(120, rect.height - padTop - padBottom);
    const maxAutoScale = rect.width >= 1024 ? 1.12 : 1.04;
    const rawScale = Math.min(availW / box.w, availH / box.h, maxAutoScale);
    const scale = clamp(Math.max(rawScale, minFitScale), MIN_SCALE, MAX_SCALE);
    const x =
      rawScale < minFitScale
        ? Math.round(padX - box.x * scale)
        : Math.round(rect.width / 2 - (box.x + box.w / 2) * scale);
    const y =
      rawScale < minFitScale
        ? Math.round(padTop - box.y * scale)
        : Math.round(padTop + availH / 2 - (box.y + box.h / 2) * scale);
    return { x, y, scale, animate: animate && !prefersReducedMotion() };
  }, []);

  const fitBox = useCallback(
    (box: Box, animate = true, minFitScale = MIN_SCALE) => {
      const next = computeFitCamera(box, animate, minFitScale);
      if (next) setCamera(next);
    },
    [computeFitCamera],
  );

  // Smart Fit: on phones (< 520px), fit the entire first active cluster horizontally (including rooms)
  // and top-align it when multiple clusters stack vertically so the upper viewport isn't blank.
  const computeSmartFitCamera = useCallback(
    (animate = true): Camera | null => {
      const el = canvasRef.current;
      const isNarrowPhone = el ? el.getBoundingClientRect().width < 520 : false;
      if (isNarrowPhone && layout.hulls.length > 0) {
        const primaryHull = layout.hulls.find((h) => h.hasActive) ?? layout.hulls[0];
        const cam = computeFitCamera(primaryHull, animate, 0.42);
        if (cam && layout.hulls.length > 1) {
          return { ...cam, y: Math.round(18 - primaryHull.y * cam.scale) };
        }
        return cam;
      }
      return computeFitCamera(fullFitBounds, animate);
    },
    [layout.hulls, fullFitBounds, computeFitCamera],
  );

  const fitSmart = useCallback(
    (animate = true) => {
      const next = computeSmartFitCamera(animate);
      if (next) setCamera(next);
    },
    [computeSmartFitCamera],
  );

  const focusNode = useCallback(
    (nodeId: string, animate = true) => {
      const el = canvasRef.current;
      const box = layout.boxes.get(nodeId);
      if (!el || !box) {
        fitSmart(animate);
        return;
      }
      const rect = el.getBoundingClientRect();
      if (rect.width < 20 || rect.height < 20) return;
      const targetScale = clamp(Math.max(cameraRef.current.scale, 1.05), MIN_SCALE, MAX_SCALE);
      const cx = box.x + box.w / 2;
      const cy = box.y + box.h / 2;
      setCamera({
        x: Math.round(rect.width / 2 - cx * targetScale),
        y: Math.round(rect.height / 2 - cy * targetScale),
        scale: targetScale,
        animate: animate && !prefersReducedMotion(),
      });
    },
    [layout.boxes, fitSmart],
  );

  const cycleCluster = useCallback(
    (dir: -1 | 1) => {
      if (layout.hulls.length === 0) return;
      const total = layout.hulls.length;
      const cur = lastFocusedClusterRef.current;
      const nextIdx = cur < 0 || cur >= total ? (dir > 0 ? 0 : total - 1) : (cur + dir + total) % total;
      lastFocusedClusterRef.current = nextIdx;
      fitBox(layout.hulls[nextIdx], true);
    },
    [layout.hulls, fitBox],
  );

  // Refit cleanly inside the resized flex canvas when the desktop inspector opens or closes
  // so right-column room cards (#piano-hero) are never clipped behind the drawer.
  const inspectorOpenDesktop = Boolean(selectedNode);
  const prevInspectorOpenRef = useRef(inspectorOpenDesktop);
  useEffect(() => {
    const changed = prevInspectorOpenRef.current !== inspectorOpenDesktop;
    prevInspectorOpenRef.current = inspectorOpenDesktop;
    if (!changed || viewMode !== "graph" || !hasAutoFitRef.current) return;
    if (typeof window !== "undefined" && window.innerWidth < 1024) return;
    const raf = window.requestAnimationFrame(() => {
      fitBox(fullFitBounds, true);
    });
    return () => window.cancelAnimationFrame(raf);
  }, [inspectorOpenDesktop, viewMode, fullFitBounds, fitBox]);

  // Auto-fit once when switching into Graph mode with nodes loaded.
  useEffect(() => {
    if (viewMode !== "graph" || !canvasEl) {
      hasAutoFitRef.current = false;
      return;
    }
    if (visibleNodes.length === 0 || hasAutoFitRef.current) return;
    const raf = window.requestAnimationFrame(() => {
      fitSmart(false);
      hasAutoFitRef.current = true;
    });
    return () => window.cancelAnimationFrame(raf);
  }, [canvasEl, viewMode, visibleNodes.length, fitSmart]);

  const handleNodeKeyDown = (nodeId: string, e: ReactKeyboardEvent<HTMLButtonElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      setFocusedEdgeId(null);
      setPinnedEdgeId(null);
      setSelectedNodeId((prev) => (prev === nodeId ? null : nodeId));
    }
  };

  const zoomBy = useCallback((factor: number) => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setCamera((prev) => zoomCameraAt(prev, cx, cy, prev.scale * factor, !prefersReducedMotion()));
  }, []);

  const resetZoom100 = useCallback(() => {
    const el = canvasRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.width / 2;
    const cy = rect.height / 2;
    setCamera((prev) => zoomCameraAt(prev, cx, cy, 1, !prefersReducedMotion()));
  }, []);

  const nudgeSelectedNode = useCallback(
    (dx: number, dy: number) => {
      if (!selectedNodeId || !layout.boxes.has(selectedNodeId)) return;
      setManualOffsets((prev) => {
        const cur = prev[selectedNodeId] ?? { x: 0, y: 0 };
        return { ...prev, [selectedNodeId]: { x: cur.x + dx, y: cur.y + dy } };
      });
    },
    [selectedNodeId, layout.boxes],
  );

  const {
    handleCanvasPointerDown,
    handleCanvasPointerMove,
    handleCanvasPointerUp,
    handleCanvasDoubleClick,
    handleHullPointerDown,
    handleHullPointerMove,
    handleHullPointerUp,
    handleNodePointerDown,
    handleNodePointerMove,
    handleNodePointerUp,
    isRecentTouchAction,
  } = useAgentGraphNav({
    pageRef,
    canvasRef,
    canvasEl,
    cameraRef,
    setCamera,
    spacePanRef,
    setSpacePan,
    setIsPanning,
    setDraggingNodeId,
    setDraggingHullId,
    manualOffsets,
    setManualOffsets,
    viewMode,
    selectedNodeId,
    setSelectedNodeId,
    pinnedEdgeId,
    setPinnedEdgeId,
    focusedEdgeId,
    setFocusedEdgeId,
    shortcutsOpen,
    setShortcutsOpen,
    lastFocusedClusterRef,
    zoomBy,
    resetZoom100,
    computeSmartFitCamera,
    fitSmart,
    fitBox,
    focusNode,
    focusHullByIndex: (hullIdx) => {
      const h = layout.hulls[hullIdx];
      if (!h) return;
      lastFocusedClusterRef.current = hullIdx;
      fitBox(h, true);
    },
    cycleCluster,
    nudgeSelectedNode,
  });

  const activePopoverEdgeId = hoveredEdgeId ?? pinnedEdgeId;
  const activePopoverEdge = useMemo(() => {
    if (!activePopoverEdgeId) return null;
    const found = displayedEdges.find((e) => e.id === activePopoverEdgeId && e.kind === "messaged");
    if (!found) return null;
    const route = edgeRouting.routes.get(found.id);
    if (!route) return null;
    return { edge: found, route };
  }, [activePopoverEdgeId, displayedEdges, edgeRouting.routes]);

  const spotlight = useMemo(() => {
    if (hoveredNodeId) {
      const adjNodes = new Set<string>([hoveredNodeId]);
      const adjEdges = new Set<string>();
      for (const e of displayedEdges) {
        if (e.from === hoveredNodeId || e.to === hoveredNodeId) {
          adjNodes.add(e.from);
          adjNodes.add(e.to);
          adjEdges.add(e.id);
        }
      }
      return { adjNodes, adjEdges };
    }
    const edgeTarget = inspectorHoverEdgeId ?? activePopoverEdgeId ?? focusedEdgeId;
    if (edgeTarget) {
      const edge = displayedEdges.find((e) => e.id === edgeTarget);
      if (edge) {
        return {
          adjNodes: new Set<string>([edge.from, edge.to]),
          adjEdges: new Set<string>([edge.id]),
        };
      }
    }
    return null;
  }, [hoveredNodeId, inspectorHoverEdgeId, activePopoverEdgeId, focusedEdgeId, displayedEdges]);

  const nodeMap = useMemo(() => new Map(visibleNodes.map((n) => [n.id, n])), [visibleNodes]);

  const handleSelectPeerFromInspector = useCallback((peerId: string, edgeId: string) => {
    setPinnedEdgeId(null);
    setHoveredEdgeId(null);
    setInspectorHoverEdgeId(null);
    setSelectedNodeId(peerId);
    setFocusedEdgeId(edgeId);
  }, []);

  // Reconciled counts matching cluster headers 1:1 (Active = running + retrying + waiting + queued + stalled).
  const counts = useMemo(() => {
    const agents = merged.nodes.filter((n) => n.nodeType !== "room");
    const active = agents.filter((n) => LIVE_STATES.has(n.runState)).length;
    const finished = agents.filter((n) => n.runState === "finished").length;
    const halted = agents.filter((n) => HALTED_STATES.has(n.runState)).length;
    return { all: merged.nodes.length, active, finished, halted };
  }, [merged.nodes]);

  const hasManualOffsets = Object.keys(manualOffsets).length > 0;
  const liveLabel =
    streamStatus === "live"
      ? "Live"
      : streamStatus === "polling"
        ? "Polling"
        : streamStatus === "connecting"
          ? "Connecting"
          : "Offline";

  const canvasStyle = useMemo<CSSProperties>(() => {
    const step = clamp(24 * camera.scale, 14, 48);
    return {
      "--ag-grid-step": `${step.toFixed(1)}px`,
      "--ag-grid-x": `${(camera.x % step).toFixed(1)}px`,
      "--ag-grid-y": `${(camera.y % step).toFixed(1)}px`,
    } as CSSProperties;
  }, [camera.x, camera.y, camera.scale]);

  const filterTabs: readonly { id: StatusFilter; label: string; count?: number; dotTone?: "active" | "finished" | "halted" }[] = [
    { id: "all", label: "All" },
    { id: "active", label: "Active", count: counts.active, dotTone: "active" },
    { id: "finished", label: "Finished", count: counts.finished, dotTone: "finished" },
    { id: "halted", label: "Halted", count: counts.halted, dotTone: "halted" },
  ];

  const listGroups = useMemo(() => {
    return layout.hulls.map((hull) => ({
      hull,
      nodes: hull.nodeIds.map((id) => nodeMap.get(id)).filter((n): n is ClusterGraphNode => Boolean(n)),
    }));
  }, [layout.hulls, nodeMap]);

  return (
    <div ref={pageRef} className="ag-page">
      {/* Top Editorial Command Bar — rock-solid 52px single row on desktop, 0px Graph/List jitter */}
      <header className="ag-bar">
        <div className="ag-bar-left">
          <button
            type="button"
            data-phone-back
            className="note-nav-btn ag-back-btn"
            onClick={() => navigate("/agents", { top: true })}
            aria-label="Back to Etudex"
          >
            <ArrowLeft size={16} strokeWidth={1.9} aria-hidden="true" />
          </button>

          <h1 className="ag-title">Agent Clusters</h1>

          <span
            className="ag-live-pill"
            data-stream={streamStatus}
            role="status"
            aria-live="polite"
            aria-label={liveLabel}
            title={liveLabel}
          >
            <span className="ag-live-dot" aria-hidden="true" />
            <span className="ag-live-label">{liveLabel}</span>
          </span>
        </div>

        <div className="ag-tabs" role="tablist" aria-label="Filter agents by state">
          {filterTabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              className="ag-tab"
              aria-selected={statusFilter === tab.id}
              onClick={() => setStatusFilter(tab.id)}
            >
              {tab.dotTone && tab.count != null && tab.count > 0 && (
                <span className="ag-tab-dot" data-tone={tab.dotTone} aria-hidden="true" />
              )}
              <span>{tab.label}</span>
              {tab.count != null && tab.count > 0 && <span className="ag-tab-count">{tab.count}</span>}
            </button>
          ))}
        </div>

        <div className="ag-bar-tools">
          <div className="ag-bar-filters">
            {chatClusterId && (
              <div className="ag-view-seg ag-scope-seg" role="radiogroup" aria-label="Thread scope">
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveCluster === chatClusterId}
                  onClick={() => setSelectedCluster(chatClusterId)}
                >
                  <span>This chat</span>
                </button>
                <button
                  type="button"
                  role="radio"
                  aria-checked={effectiveCluster === "all"}
                  onClick={() => setSelectedCluster("all")}
                >
                  <span>All threads</span>
                </button>
              </div>
            )}

            {clusterOptions.length > 1 && (
              <Select value={effectiveCluster} onValueChange={setSelectedCluster}>
                <ChoiceTrigger className="ag-cluster-select" aria-label="Select thread or cluster">
                  <SelectValue placeholder="All threads" />
                </ChoiceTrigger>
                <ChoiceContent>
                  <SelectItem value="all">All threads</SelectItem>
                  {clusterOptions.map((c) => (
                    <SelectItem key={c.clusterId} value={c.clusterId}>
                      {c.label}
                    </SelectItem>
                  ))}
                </ChoiceContent>
              </Select>
            )}

            <SearchField
              aria-label="Filter agents, roles, or scopes"
              placeholder="Filter nodes…"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              containerClassName="ag-search"
              clear={query ? { label: "Clear search", run: () => setQuery("") } : undefined}
            />
          </div>

          <div className="ag-view-seg ag-mode-seg" role="radiogroup" aria-label="Display mode">
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === "graph"}
              onClick={() => setViewMode("graph")}
            >
              <LayoutGrid size={13} strokeWidth={1.85} aria-hidden="true" />
              <span>Graph</span>
            </button>
            <button
              type="button"
              role="radio"
              aria-checked={viewMode === "list"}
              onClick={() => setViewMode("list")}
            >
              <List size={13.5} strokeWidth={1.85} aria-hidden="true" />
              <span>List</span>
            </button>
          </div>
        </div>
      </header>

      {/* Quiet Offline Notice */}
      {snapshot && !snapshot.hubConnected && merged.nodes.length > 0 && (
        <div className="ag-offline-bar" role="status">
          <span className="ag-offline-copy">
            <WifiOff size={13.5} strokeWidth={1.8} aria-hidden="true" />
            <span>Local hub offline — showing active Etude chats</span>
          </span>
          <button type="button" className="ag-offline-retry" onClick={() => void refreshNow()}>
            Retry
          </button>
        </div>
      )}

      {/* Main Stage */}
      <div className="ag-stage">
        {!snapshot ? (
          <ArchitecturalSkeleton />
        ) : merged.nodes.length === 0 ? (
          <div className="ag-empty">
            <Network size={40} strokeWidth={1.4} className="ag-empty-icon" aria-hidden="true" />
            <h2>No active agent clusters</h2>
            <p>
              {snapshot.hubConnected
                ? "Running coordinators, subagents, and team channels will appear here automatically."
                : "Local hub offline — active Etude chats and background workers will appear here once started."}
            </p>
            <button
              type="button"
              className="ag-act-btn"
              data-tone="primary"
              onClick={() => navigate("/agents", { top: true })}
            >
              Back to Etudex
            </button>
          </div>
        ) : visibleNodes.length === 0 ? (
          <div className="ag-empty">
            <Network size={36} strokeWidth={1.4} className="ag-empty-icon" aria-hidden="true" />
            <h2>No matching agents or channels</h2>
            <p>Try clearing your filter or search query to inspect the full cluster graph.</p>
            <button
              type="button"
              className="ag-act-btn"
              onClick={() => {
                setStatusFilter("all");
                setSelectedCluster("all");
                setQuery("");
              }}
            >
              Clear filters
            </button>
          </div>
        ) : viewMode === "graph" ? (
          <div
            ref={setCanvasNode}
            className="ag-canvas-wrap"
            style={canvasStyle}
            data-no-swipe="all"
            data-panning={isPanning || undefined}
            data-space-pan={spacePan || undefined}
            onPointerDown={handleCanvasPointerDown}
            onPointerMove={handleCanvasPointerMove}
            onPointerUp={handleCanvasPointerUp}
            onPointerCancel={handleCanvasPointerUp}
            onDoubleClick={handleCanvasDoubleClick}
            onAuxClick={(e) => {
              if (e.button === 1) e.preventDefault();
            }}
          >
            <div
              className="ag-world"
              data-animate={camera.animate || undefined}
              style={{ transform: `translate3d(${camera.x}px, ${camera.y}px, 0) scale(${camera.scale})` }}
            >
              {/* Layer 0: Cluster Hulls */}
              {layout.hulls.map((hull, hullIdx) => {
                const hullDim =
                  (spotlight !== null && !hull.nodeIds.some((id) => spotlight.adjNodes.has(id))) ||
                  (linkMode === "comms" &&
                    spotlight === null &&
                    !hull.nodeIds.some((id) => communicatingNodeIds.has(id)));
                const hullElapsedMs =
                  hull.hasActive && hull.startedAtMs !== null
                    ? Math.max(0, now - hull.startedAtMs)
                    : hull.elapsedSeconds > 0
                      ? Math.round(hull.elapsedSeconds * 1000)
                      : null;
                const hullElapsed = formatDurationMs(hullElapsedMs);

                const readoutParts: string[] = [];
                if (hull.total > 0) readoutParts.push(`${hull.completed}/${hull.total} done`);
                if (hull.active > 0) readoutParts.push(`${hull.active} active`);
                if (hull.halted > 0) readoutParts.push(`${hull.halted} halted`);

                return (
                  <section
                    key={hull.id}
                    className="ag-hull"
                    data-dim={hullDim || undefined}
                    data-dragging={draggingHullId === hull.id || undefined}
                    style={{ left: hull.x, top: hull.y, width: hull.w, height: hull.h }}
                    aria-label={`Cluster ${hull.label}`}
                  >
                    <button
                      type="button"
                      className="ag-hull-head"
                      data-hull-idx={hullIdx}
                      onPointerDown={(e) => handleHullPointerDown(hull, hullIdx, e)}
                      onPointerMove={(e) => handleHullPointerMove(hull.id, e)}
                      onPointerUp={(e) => handleHullPointerUp(hull.id, e)}
                      onPointerCancel={(e) => handleHullPointerUp(hull.id, e)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          lastFocusedClusterRef.current = hullIdx;
                          fitBox(hull, true);
                        }
                      }}
                      title={
                        hull.activeBreakdown
                          ? `Click to focus ${hull.label} (${hull.activeBreakdown}) · Drag to move cluster`
                          : `Click to focus ${hull.label} · Drag to move cluster`
                      }
                    >
                      <div className="ag-hull-row">
                        <span className="ag-hull-title-wrap">
                          <span className="ag-hull-title">{hull.label}</span>
                          {readoutParts.length > 0 && (
                            <span className="ag-hull-meta">{readoutParts.join(" · ")}</span>
                          )}
                        </span>
                        {hullElapsed && <span className="ag-hull-elapsed">{hullElapsed}</span>}
                      </div>
                      <ClusterProgressTrack completed={hull.completed} halted={hull.halted} total={hull.total} />
                    </button>
                  </section>
                );
              })}

              {/* Layer 1: Crisp World-Space Obstacle-Free SVG Edges */}
              <svg className="ag-edges-svg" width="1" height="1" aria-hidden="true">
                <defs>
                  <marker
                    id="ag-arrow-muted"
                    viewBox="0 0 8 8"
                    refX="7"
                    refY="4"
                    markerWidth="5.5"
                    markerHeight="5.5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 1 1.5 L 7 4 L 1 6.5 z" fill="currentColor" opacity="0.34" />
                  </marker>
                  <marker
                    id="ag-arrow-hi"
                    viewBox="0 0 8 8"
                    refX="7"
                    refY="4"
                    markerWidth="6"
                    markerHeight="6"
                    orient="auto-start-reverse"
                  >
                    <path d="M 1 1.5 L 7 4 L 1 6.5 z" fill="currentColor" opacity="0.88" />
                  </marker>
                  <marker
                    id="ag-arrow-comms"
                    viewBox="0 0 8 8"
                    refX="6.5"
                    refY="4"
                    markerWidth="5.5"
                    markerHeight="5.5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 1 1.5 L 7 4 L 1 6.5 L 2.2 4 z" className="ag-marker-comms" />
                  </marker>
                  <marker
                    id="ag-arrow-comms-hi"
                    viewBox="0 0 8 8"
                    refX="6.5"
                    refY="4"
                    markerWidth="5.5"
                    markerHeight="5.5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 1 1.5 L 7 4 L 1 6.5 L 2.2 4 z" className="ag-marker-comms-hi" />
                  </marker>
                  <marker
                    id="ag-arrow-comms-dim"
                    viewBox="0 0 8 8"
                    refX="6.5"
                    refY="4"
                    markerWidth="5.5"
                    markerHeight="5.5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 1 1.5 L 7 4 L 1 6.5 L 2.2 4 z" className="ag-marker-comms-dim" />
                  </marker>
                </defs>

                {displayedEdges.map((edge) => {
                  const route = edgeRouting.routes.get(edge.id);
                  if (!route) return null;
                  const isComm = edge.kind === "messaged";
                  const isChannel = edge.kind === "member_of" || edge.kind === "subscribed_to";
                  const isDirectFocus =
                    activePopoverEdgeId === edge.id ||
                    inspectorHoverEdgeId === edge.id ||
                    focusedEdgeId === edge.id;
                  const isDim = spotlight !== null && !spotlight.adjEdges.has(edge.id);
                  const isHi =
                    !isDim &&
                    (isDirectFocus ||
                      (spotlight !== null && spotlight.adjEdges.has(edge.id)) ||
                      (selectedNodeId !== null && (edge.from === selectedNodeId || edge.to === selectedNodeId)) ||
                      (isComm && linkMode === "comms" && spotlight === null));
                  const fromNode = nodeMap.get(edge.from);
                  const toNode = nodeMap.get(edge.to);
                  const isRunningEdge = fromNode?.runState === "running" || toNode?.runState === "running";
                  const lastMsgMs = parseTimestampMs(edge.lastMessageAt);
                  const isRecentComm = isComm && lastMsgMs !== null && now - lastMsgMs <= 120_000;
                  const styleKind = isChannel ? "member_of" : edge.kind;

                  // Calm animated pulse dash ONLY on active/recent/spotlighted `messaged` links (and active `spawned_by`).
                  const shouldAnimateFlow = isComm
                    ? isRunningEdge ||
                      isRecentComm ||
                      isDirectFocus ||
                      (spotlight !== null && spotlight.adjEdges.has(edge.id))
                    : edge.kind === "spawned_by" && isRunningEdge;

                  const commMarker = isDim
                    ? "url(#ag-arrow-comms-dim)"
                    : isHi
                      ? "url(#ag-arrow-comms-hi)"
                      : "url(#ag-arrow-comms)";
                  const markerEnd = isComm
                    ? commMarker
                    : isChannel
                      ? undefined
                      : isHi
                        ? "url(#ag-arrow-hi)"
                        : "url(#ag-arrow-muted)";
                  const markerStart = isComm && edge.bidirectional ? commMarker : undefined;

                  return (
                    <g key={edge.id}>
                      <path
                        d={route.d}
                        className="ag-edge-path"
                        data-kind={styleKind}
                        data-highlight={isHi || undefined}
                        data-dim={isDim || undefined}
                        markerStart={markerStart}
                        markerEnd={markerEnd}
                      />
                      {shouldAnimateFlow && (
                        <path
                          d={route.d}
                          className="ag-edge-flow"
                          data-kind={styleKind}
                          data-dim={isDim || undefined}
                        />
                      )}
                      {isComm && (
                        <path
                          d={route.d}
                          className="ag-edge-hit"
                          data-edge-id={edge.id}
                          onPointerEnter={(e) => { if (e.pointerType !== "touch") enterEdgeHover(edge.id); }}
                          onPointerLeave={(e) => { if (e.pointerType !== "touch") leaveEdgeHover(edge.id); }}
                          onPointerDown={(e) => {
                            if (e.pointerType === "touch" || spacePanRef.current || (e.pointerType === "mouse" && e.button === 1)) return;
                            e.stopPropagation();
                          }}
                          onClick={(e) => {
                            if (spacePanRef.current || isRecentTouchAction()) return;
                            e.stopPropagation();
                            setFocusedEdgeId(null);
                            setPinnedEdgeId((prev) => (prev === edge.id ? null : edge.id));
                          }}
                        />
                      )}
                    </g>
                  );
                })}
              </svg>

              {/* Layer 2: Interactive Agent↔Agent Comm Pill Badges */}
              {displayedEdges.map((edge) => {
                if (edge.kind !== "messaged") return null;
                const route = edgeRouting.routes.get(edge.id);
                if (!route) return null;
                const isDirectFocus =
                  activePopoverEdgeId === edge.id ||
                  inspectorHoverEdgeId === edge.id ||
                  focusedEdgeId === edge.id;
                const isDim = spotlight !== null && !spotlight.adjEdges.has(edge.id);
                const isHi =
                  !isDim &&
                  (isDirectFocus ||
                    (spotlight !== null && spotlight.adjEdges.has(edge.id)) ||
                    (selectedNodeId !== null && (edge.from === selectedNodeId || edge.to === selectedNodeId)) ||
                    (linkMode === "comms" && spotlight === null));
                const isPinned = pinnedEdgeId === edge.id;
                const fromName = nodeMap.get(edge.from)?.displayName ?? edge.from;
                const toName = nodeMap.get(edge.to)?.displayName ?? edge.to;
                const badgeLabel = formatCommBadge(edge);

                return (
                  <button
                    key={`${edge.id}:badge`}
                    type="button"
                    className="ag-edge-badge"
                    data-edge-id={edge.id}
                    data-kind="messaged"
                    data-highlight={isHi || undefined}
                    data-pinned={isPinned || undefined}
                    data-dim={isDim || undefined}
                    aria-label={`${fromName} ${edge.bidirectional ? "and" : "to"} ${toName}: ${badgeLabel}`}
                    aria-expanded={activePopoverEdgeId === edge.id}
                    aria-pressed={isPinned}
                    style={{ left: route.midX, top: route.midY }}
                    onPointerEnter={(e) => { if (e.pointerType !== "touch") enterEdgeHover(edge.id); }}
                    onPointerLeave={(e) => { if (e.pointerType !== "touch") leaveEdgeHover(edge.id); }}
                    onFocus={() => enterEdgeHover(edge.id)}
                    onBlur={() => leaveEdgeHover(edge.id)}
                    onPointerDown={(e) => {
                      if (e.pointerType === "touch" || spacePanRef.current || (e.pointerType === "mouse" && e.button === 1)) return;
                      e.stopPropagation();
                    }}
                    onClick={(e) => {
                      if (spacePanRef.current || isRecentTouchAction()) return;
                      e.stopPropagation();
                      setFocusedEdgeId(null);
                      setPinnedEdgeId((prev) => (prev === edge.id ? null : edge.id));
                    }}
                  >
                    {badgeLabel}
                  </button>
                );
              })}

              {/* Layer 3: Crisp HTML Tactile Matte Node Cards */}
              {visibleNodes.map((node) => {
                const box = layout.boxes.get(node.id);
                if (!box) return null;
                const isSelected = selectedNodeId === node.id;
                const isCommsDim =
                  linkMode === "comms" &&
                  spotlight === null &&
                  !isSelected &&
                  !communicatingNodeIds.has(node.id);
                const isDim = (spotlight !== null && !spotlight.adjNodes.has(node.id)) || isCommsDim;
                const elapsed = formatDurationMs(nodeElapsedMs(node, now));
                const modelText = harnessModelText(node);
                const retryBadge = formatRetryBadge(node);
                const secondaryText = node.activity || node.task?.summary || "";
                const showTierRow = node.permissionTier !== "native" || node.capabilities.length > 0;
                const childCount =
                  node.nodeType === "coordinator" || node.nodeType === "session"
                    ? visibleEdges.filter((e) => e.from === node.id && e.kind === "spawned_by").length
                    : 0;

                return (
                  <button
                    key={node.id}
                    type="button"
                    className="ag-node"
                    data-node-id={node.id}
                    data-kind={node.nodeType}
                    data-selected={isSelected || undefined}
                    data-dim={isDim || undefined}
                    data-dragging={draggingNodeId === node.id || undefined}
                    aria-pressed={isSelected}
                    style={{ left: box.x, top: box.y, width: box.w }}
                    onPointerEnter={(e) => { if (e.pointerType !== "touch") setHoveredNodeId(node.id); }}
                    onPointerLeave={(e) => { if (e.pointerType !== "touch") setHoveredNodeId((prev) => (prev === node.id ? null : prev)); }}
                    onPointerDown={(e) => handleNodePointerDown(node.id, e)}
                    onPointerMove={(e) => handleNodePointerMove(node.id, e)}
                    onPointerUp={(e) => handleNodePointerUp(node.id, e)}
                    onPointerCancel={(e) => handleNodePointerUp(node.id, e)}
                    onKeyDown={(e) => handleNodeKeyDown(node.id, e)}
                  >
                    {node.nodeType === "room" ? (
                      <>
                        <div className="ag-node-row1">
                          <span className="ag-node-name">
                            <span className="ag-room-hash">#</span>
                            {node.roomSlug || node.displayName}
                          </span>
                          <BookOpen
                            size={13.5}
                            strokeWidth={1.8}
                            className="ag-room-note-ico"
                            data-linked={Boolean(node.etudeNoteId) || undefined}
                            aria-hidden="true"
                          />
                        </div>
                        <div className="ag-node-row3" style={{ paddingTop: 6 }}>
                          <span>{node.visibility === "private" ? "Private" : "Etude Team"}</span>
                          <span className="ag-cap-count">
                            {formatRoomCounts(node.messageCount, node.artifactCount ?? 0)}
                          </span>
                        </div>
                      </>
                    ) : node.nodeType === "coordinator" || node.nodeType === "session" ? (
                      <>
                        <div className="ag-node-row1">
                          <StatusMark state={node.runState} />
                          <span className="ag-node-name">{node.displayName}</span>
                          {elapsed && <span className="ag-node-elapsed">{elapsed}</span>}
                        </div>
                        <div className="ag-node-row2">
                          <span className="ag-node-role">
                            {node.role || (node.nodeType === "session" ? "Session" : "Coordinator")}
                          </span>
                          {modelText && <span className="ag-model-tag">{modelText}</span>}
                        </div>
                        <div className="ag-node-row3">
                          <span className="ag-perm-tier">
                            <PermissionTierIcon tier={node.permissionTier} />
                            <span>{permissionTierLabel(node.permissionTier)}</span>
                          </span>
                          {childCount > 0 && (
                            <span className="ag-cap-count">
                              {childCount} {childCount === 1 ? "worker" : "workers"}
                            </span>
                          )}
                        </div>
                        {secondaryText && <p className="ag-node-activity">{secondaryText}</p>}
                      </>
                    ) : (
                      <>
                        <div className="ag-node-row1">
                          <StatusMark state={node.runState} />
                          <span className="ag-node-name">{node.displayName}</span>
                          {elapsed && <span className="ag-node-elapsed">{elapsed}</span>}
                        </div>
                        <div className="ag-node-row2">
                          {node.role && <span className="ag-node-role">{node.role}</span>}
                          {modelText && <span className="ag-model-tag">{modelText}</span>}
                          {retryBadge && <span className="ag-retry-pill">{retryBadge}</span>}
                        </div>
                        {showTierRow && (
                          <div className="ag-node-row3">
                            <span className="ag-perm-tier">
                              <PermissionTierIcon tier={node.permissionTier} />
                              <span>{permissionTierLabel(node.permissionTier)}</span>
                            </span>
                            <span className="ag-cap-count">{formatScopeCount(node.capabilities.length)}</span>
                          </div>
                        )}
                        {secondaryText && <p className="ag-node-activity">{secondaryText}</p>}
                      </>
                    )}
                  </button>
                );
              })}
            </div>

            {/* Canvas-Space Floating Comm Link Popover (1:1 crisp type at any zoom, clamped to viewport) */}
            {activePopoverEdge && (() => {
              const { edge, route } = activePopoverEdge;
              const fromNode = nodeMap.get(edge.from) ?? allNodesById.get(edge.from);
              const toNode = nodeMap.get(edge.to) ?? allNodesById.get(edge.to);
              const fromName = fromNode?.displayName ?? edge.from;
              const toName = toNode?.displayName ?? edge.to;
              const total = edgeTotalMessages(edge);
              const countText = formatMsgCount(total > 0 ? total : 1);
              const roomText =
                edge.roomSlugs && edge.roomSlugs.length > 0
                  ? edge.roomSlugs.map((s) => `#${s}`).join(", ")
                  : "";
              const hasSplit =
                Boolean(edge.bidirectional) &&
                typeof edge.sentCount === "number" &&
                typeof edge.receivedCount === "number" &&
                edge.sentCount > 0 &&
                edge.receivedCount > 0;
              const lastMsgMs = parseTimestampMs(edge.lastMessageAt);
              const ageText = lastMsgMs !== null ? formatRelativeAge(lastMsgMs, now) : "";
              const isPinned = pinnedEdgeId === edge.id;

              const rawX = camera.x + route.midX * camera.scale;
              const rawY = camera.y + route.midY * camera.scale;
              const clampedX = clamp(rawX, 156, Math.max(156, canvasSize.w - 156));
              const flipBelow = rawY < 138;
              const clampedY = clamp(rawY, 24, Math.max(24, canvasSize.h - 68));

              return (
                <div
                  className="ag-comm-popover"
                  role={isPinned ? "region" : "tooltip"}
                  aria-label={`${fromName} ${edge.bidirectional ? "and" : "to"} ${toName} communication details`}
                  data-placement={flipBelow ? "below" : "above"}
                  style={{ left: clampedX, top: clampedY }}
                  onPointerEnter={() => enterEdgeHover(edge.id)}
                  onPointerLeave={() => leaveEdgeHover(edge.id)}
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <div className="ag-comm-pop-head">
                    <div className="ag-comm-pop-title">
                      <button
                        type="button"
                        className="ag-comm-pop-node"
                        onClick={() => {
                          setSelectedNodeId(edge.from);
                          setFocusedEdgeId(edge.id);
                          setPinnedEdgeId(null);
                          setHoveredEdgeId(null);
                        }}
                      >
                        {fromName}
                      </button>
                      <span className="ag-comm-pop-arrow" aria-hidden="true">
                        {edge.bidirectional ? "↔" : "→"}
                      </span>
                      <button
                        type="button"
                        className="ag-comm-pop-node"
                        onClick={() => {
                          setSelectedNodeId(edge.to);
                          setFocusedEdgeId(edge.id);
                          setPinnedEdgeId(null);
                          setHoveredEdgeId(null);
                        }}
                      >
                        {toName}
                      </button>
                    </div>
                    {isPinned && (
                      <button
                        type="button"
                        className="ag-comm-pop-close"
                        aria-label="Dismiss link details"
                        onClick={() => {
                          setPinnedEdgeId(null);
                          setHoveredEdgeId(null);
                        }}
                      >
                        <X size={12.5} strokeWidth={2} aria-hidden="true" />
                      </button>
                    )}
                  </div>

                  <div className="ag-comm-pop-meta">
                    <span className="ag-comm-pop-primary ag-tabular">
                      {roomText ? `${countText} · ${roomText}` : countText}
                    </span>
                    {hasSplit && (
                      <span className="ag-comm-pop-split ag-tabular">
                        {edge.sentCount} → · {edge.receivedCount} ←
                      </span>
                    )}
                    {ageText && <span className="ag-comm-pop-age ag-tabular">{ageText}</span>}
                  </div>

                  {edge.lastMessagePreview && (
                    <p className="ag-comm-pop-preview">“{edge.lastMessagePreview}”</p>
                  )}
                </div>
              );
            })()}

            {/* Calm bottom-left Link Filter & Legend HUD (matches .ag-zoom-hud 34px height & 10px radius) */}
            <div className="ag-canvas-hud">
              <div className="ag-link-hud" role="toolbar" aria-label="Edge layers">
                <div className="ag-link-seg" role="radiogroup" aria-label="Filter link types">
                  {(
                    [
                      { id: "all", label: "All" },
                      { id: "comms", label: "Comms" },
                      { id: "hierarchy", label: "Hierarchy" },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      role="radio"
                      className="ag-link-btn"
                      data-mode={opt.id}
                      aria-checked={linkMode === opt.id}
                      onClick={() => {
                        setLinkMode(opt.id);
                        if (opt.id === "hierarchy") {
                          setPinnedEdgeId(null);
                          setHoveredEdgeId(null);
                          setFocusedEdgeId(null);
                        }
                      }}
                    >
                      {opt.id === "comms" && <span className="ag-link-comms-dot" aria-hidden="true" />}
                      <span>{opt.label}</span>
                    </button>
                  ))}
                </div>

                <span className="ag-hud-sep ag-link-legend-sep" aria-hidden="true" />

                <div className="ag-link-legend" aria-hidden="true">
                  <span className="ag-leg-item">
                    <svg width="16" height="8" viewBox="0 0 16 8">
                      <line x1="1" y1="4" x2="15" y2="4" className="ag-leg-spawn" />
                    </svg>
                    <span>Spawn</span>
                  </span>
                  <span className="ag-leg-item">
                    <svg width="18" height="8" viewBox="0 0 18 8">
                      <line x1="1" y1="4" x2="12.5" y2="4" className="ag-leg-comms" />
                      <path d="M 11 1.6 L 16.8 4 L 11 6.4 L 12.1 4 z" className="ag-leg-comms-tip" />
                    </svg>
                    <span>Comms</span>
                  </span>
                  <span className="ag-leg-item">
                    <svg width="16" height="8" viewBox="0 0 16 8">
                      <line x1="1" y1="4" x2="15" y2="4" className="ag-leg-room" />
                    </svg>
                    <span>Room</span>
                  </span>
                </div>
              </div>

              {hasManualOffsets && (
                <button type="button" className="ag-ctrl-btn" onClick={() => setManualOffsets({})}>
                  <RotateCcw size={13} strokeWidth={1.85} aria-hidden="true" />
                  <span>Reset positions</span>
                </button>
              )}
            </div>

            {/* Navigation Shortcuts Cheatsheet Popover (toggled via `?` key or HUD button) */}
            {shortcutsOpen && <ShortcutsPopover isMac={isMac} onClose={() => setShortcutsOpen(false)} />}

            {/* Calm bottom-right floating Fit & Zoom HUD */}
            <div className="ag-zoom-hud" role="toolbar" aria-label="Canvas zoom controls">
              <button
                type="button"
                className="ag-hud-btn"
                onClick={() => fitSmart(true)}
                disabled={visibleNodes.length === 0}
                aria-label="Fit clusters to view"
                title="Fit all clusters (F)"
              >
                <Maximize2 size={13} strokeWidth={1.85} aria-hidden="true" />
                <span className="ag-hud-fit-label">Fit</span>
              </button>
              <span className="ag-hud-sep" aria-hidden="true" />
              <button
                type="button"
                className="ag-hud-btn is-icon"
                onClick={() => zoomBy(0.84)}
                disabled={camera.scale <= MIN_SCALE + 0.01}
                aria-label="Zoom out"
                title={`Zoom out (- / ${isMac ? "⌘" : "Ctrl"}-)`}
              >
                <Minus size={13.5} strokeWidth={2} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="ag-hud-btn ag-hud-readout"
                onClick={resetZoom100}
                aria-label="Reset zoom to 100%"
                title={`Reset zoom to 100% (0 / ${isMac ? "⌘" : "Ctrl"}0)`}
              >
                {Math.round(camera.scale * 100)}%
              </button>
              <button
                type="button"
                className="ag-hud-btn is-icon"
                onClick={() => zoomBy(1.19)}
                disabled={camera.scale >= MAX_SCALE - 0.01}
                aria-label="Zoom in"
                title={`Zoom in (+ / ${isMac ? "⌘" : "Ctrl"}+)`}
              >
                <Plus size={13.5} strokeWidth={2} aria-hidden="true" />
              </button>
              <span className="ag-hud-sep ag-hud-help-sep" aria-hidden="true" />
              <button
                type="button"
                className="ag-hud-btn is-icon ag-hud-help-btn"
                aria-label="Navigation shortcuts"
                aria-expanded={shortcutsOpen}
                aria-pressed={shortcutsOpen}
                title="Navigation shortcuts (?)"
                onClick={() => setShortcutsOpen((v) => !v)}
              >
                ?
              </button>
            </div>
          </div>
        ) : (
          /* Clean Booktabs List Fallback View */
          <div className="ag-list-wrap">
            <div className="ag-list-inner">
              {listGroups.map(({ hull, nodes }) => {
                const hullElapsedMs =
                  hull.hasActive && hull.startedAtMs !== null
                    ? Math.max(0, now - hull.startedAtMs)
                    : hull.elapsedSeconds > 0
                      ? Math.round(hull.elapsedSeconds * 1000)
                      : null;
                const hullElapsed = formatDurationMs(hullElapsedMs);

                const readoutParts: string[] = [];
                if (hull.total > 0) readoutParts.push(`${hull.completed}/${hull.total} done`);
                if (hull.active > 0) readoutParts.push(`${hull.active} active`);
                if (hull.halted > 0) readoutParts.push(`${hull.halted} halted`);

                return (
                  <section key={hull.id} className="ag-list-cluster" aria-label={`Cluster ${hull.label}`}>
                    <div className="ag-list-cluster-head">
                      <div className="ag-hull-row">
                        <span className="ag-hull-title-wrap">
                          <span className="ag-hull-title">{hull.label}</span>
                          {readoutParts.length > 0 && (
                            <span className="ag-hull-meta">{readoutParts.join(" · ")}</span>
                          )}
                        </span>
                        {hullElapsed && <span className="ag-hull-elapsed">{hullElapsed}</span>}
                      </div>
                      <ClusterProgressTrack completed={hull.completed} halted={hull.halted} total={hull.total} />
                    </div>

                    <table className="ag-table">
                      <colgroup>
                        <col style={{ width: "35%" }} />
                        <col className="ag-col-hide-sm" style={{ width: "11%" }} />
                        <col className="ag-col-hide-sm" style={{ width: "20%" }} />
                        <col className="ag-col-hide-sm" style={{ width: "14%" }} />
                        <col className="ag-col-state-sm" style={{ width: "10%" }} />
                        <col style={{ width: "10%" }} />
                      </colgroup>
                      <thead>
                        <tr>
                          <th>Name</th>
                          <th className="ag-col-hide-sm">Role</th>
                          <th className="ag-col-hide-sm">Model / Harness</th>
                          <th className="ag-col-hide-sm">Permissions</th>
                          <th className="ag-col-state-sm">State</th>
                          <th className="is-num">Elapsed</th>
                        </tr>
                      </thead>
                      <tbody>
                        {nodes.map((node) => {
                          const modelText = harnessModelText(node);
                          const elapsed = formatDurationMs(nodeElapsedMs(node, now));
                          const isSelected = selectedNodeId === node.id;
                          const secondaryText = node.activity || node.task?.summary || "";
                          const roleText =
                            node.nodeType === "room"
                              ? node.visibility === "private"
                                ? "Private"
                                : "Etude Team"
                              : node.role || (node.nodeType === "coordinator" ? "Coordinator" : "Agent");
                          return (
                            <tr
                              key={node.id}
                              aria-selected={isSelected}
                              tabIndex={0}
                              onClick={() => setSelectedNodeId((prev) => (prev === node.id ? null : node.id))}
                              onKeyDown={(e) => {
                                if (e.key === "Enter" || e.key === " ") {
                                  e.preventDefault();
                                  setSelectedNodeId((prev) => (prev === node.id ? null : node.id));
                                }
                              }}
                            >
                              <td>
                                <div className="ag-cell-name">
                                  {node.nodeType === "room" ? (
                                    <BookOpen size={14} strokeWidth={1.8} className="ag-room-note-ico" aria-hidden="true" />
                                  ) : (
                                    <StatusMark state={node.runState} />
                                  )}
                                  <div className="ag-cell-name-text">
                                    <span className="ag-cell-title">
                                      {node.nodeType === "room"
                                        ? `#${node.roomSlug || node.displayName}`
                                        : node.displayName}
                                    </span>
                                    {secondaryText && <span className="ag-cell-sub">{secondaryText}</span>}
                                    <span className="ag-cell-mobile-meta">
                                      {[
                                        roleText,
                                        modelText,
                                        node.nodeType !== "room" ? permissionTierLabel(node.permissionTier) : null,
                                      ]
                                        .filter(Boolean)
                                        .join(" · ")}
                                    </span>
                                  </div>
                                </div>
                              </td>
                              <td className="ag-col-hide-sm">{roleText}</td>
                              <td className="ag-col-hide-sm">
                                {modelText ? <span className="ag-model-tag">{modelText}</span> : "—"}
                              </td>
                              <td className="ag-col-hide-sm">
                                {node.nodeType !== "room" ? (
                                  <span className="ag-perm-tier">
                                    <PermissionTierIcon tier={node.permissionTier} />
                                    <span>{permissionTierLabel(node.permissionTier)}</span>
                                  </span>
                                ) : (
                                  "—"
                                )}
                              </td>
                              <td>
                                {node.nodeType === "room" ? (
                                  <span className="ag-list-state ag-tabular" data-tone="room">
                                    {formatMsgCount(node.messageCount)}
                                  </span>
                                ) : (
                                  <span className="ag-list-state-stack">
                                    <span className="ag-list-state" data-tone={node.runState}>
                                      {stateLabel(node.runState)}
                                    </span>
                                    {formatRetryBadge(node) && formatRetryBadge(node) !== "Retrying" && (
                                      <span className="ag-list-retry-sub">{formatRetryBadge(node)}</span>
                                    )}
                                  </span>
                                )}
                              </td>
                              <td className="is-num">{elapsed || "—"}</td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>

                    {/* Full-width stacked mobile list cards (< 640px) — zero activity truncation */}
                    <div className="ag-mobile-list" role="list">
                      {nodes.map((node) => {
                        const modelText = harnessModelText(node);
                        const elapsed = formatDurationMs(nodeElapsedMs(node, now));
                        const isSelected = selectedNodeId === node.id;
                        const secondaryText = node.activity || node.task?.summary || "";
                        const roleText =
                          node.nodeType === "room"
                            ? node.visibility === "private"
                              ? "Private"
                              : "Etude Team"
                            : node.role || (node.nodeType === "coordinator" ? "Coordinator" : "Agent");
                        const metaLine = [
                          roleText,
                          modelText,
                          node.nodeType !== "room" ? permissionTierLabel(node.permissionTier) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ");

                        return (
                          <button
                            key={`${node.id}:mob`}
                            type="button"
                            role="listitem"
                            className="ag-mobile-row"
                            aria-selected={isSelected}
                            onClick={() => setSelectedNodeId((prev) => (prev === node.id ? null : node.id))}
                          >
                            <div className="ag-mobile-row-top">
                              <span className="ag-mobile-row-title-wrap">
                                {node.nodeType === "room" ? (
                                  <BookOpen size={14} strokeWidth={1.8} className="ag-room-note-ico" aria-hidden="true" />
                                ) : (
                                  <StatusMark state={node.runState} />
                                )}
                                <span className="ag-mobile-row-title">
                                  {node.nodeType === "room"
                                    ? `#${node.roomSlug || node.displayName}`
                                    : node.displayName}
                                </span>
                              </span>
                              <span className="ag-mobile-row-status">
                                {node.nodeType === "room" ? (
                                  <span className="ag-list-state" data-tone="room">
                                    {formatMsgCount(node.messageCount)}
                                  </span>
                                ) : (
                                  <>
                                    <span className="ag-list-state" data-tone={node.runState}>
                                      {stateLabel(node.runState)}
                                    </span>
                                    {elapsed && <span className="ag-mobile-row-elapsed">· {elapsed}</span>}
                                  </>
                                )}
                              </span>
                            </div>
                            {secondaryText && <p className="ag-mobile-row-activity">{secondaryText}</p>}
                            {metaLine && <span className="ag-mobile-row-meta">{metaLine}</span>}
                          </button>
                        );
                      })}
                    </div>
                  </section>
                );
              })}
            </div>
          </div>
        )}

        {/* Solid Slide-Over Inspector Drawer */}
        {selectedNode && (
          <NodeInspector
            node={selectedNode}
            allNodesById={allNodesById}
            edges={merged.edges}
            roomBySlug={merged.roomBySlug}
            now={now}
            onClose={() => {
              setSelectedNodeId(null);
              setFocusedEdgeId(null);
              setInspectorHoverEdgeId(null);
            }}
            onSelectPeer={handleSelectPeerFromInspector}
            onHoverPeerEdge={setInspectorHoverEdgeId}
            onRefreshGraph={refreshNow}
          />
        )}
      </div>
    </div>
  );
}

export default AgentGraphPage;
