// Read-only inspection of the background work of an Antigravity CLI (`agy acp`) session: background commands,
// scheduled timers/crons, workflows, and async subagents. Each returns immediately as a completed tool call,
// so the ACP stream never shows it running; Antigravity records background tasks in the session's transcript
// (<appDataDir>/brain/<session>/.system_generated/logs/transcript.jsonl) and live subagent run state in
// <appDataDir>/conversation_summaries.db.
import { closeSync, existsSync, openSync, readSync, statSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import type { DatabaseSync } from "node:sqlite";
import type { AcpAgentDef } from "./acp-agents.ts";
import type { AcpBackgroundTask } from "./acp.ts";
import { extendMark, markHolds, newMark, type ReadMark } from "./claude-tasks.ts";
import { cleanPlan } from "./agent-steps.ts";
import type { PlanEntry } from "./agent-types.ts";

const require = createRequire(import.meta.url);
const PRESET = "antigravity";
const SESSION_ID_RE = /^[A-Za-z0-9._-]{1,128}$/;
const isSafeSessionId = (id: string) => SESSION_ID_RE.test(id) && id !== "." && id !== "..";
const MAX_CHUNK = 8 * 1024 * 1024;
const MAX_CACHED_FILES = 128;
const MAX_INACTIVE_SUBAGENTS = 256;
/** Grace window after spawn for a new subagent row to flush to conversation_summaries.db. */
const SUBAGENT_DB_GRACE_MS = 2500;

export function isAntigravityAgent(def: AcpAgentDef): boolean {
  return def.preset === PRESET || /^agy(\.exe|\.cmd)?$/i.test(basename(def.command));
}

function readFlag(args: string[], names: string[]): string | null {
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    for (const n of names) {
      if (a === n && i + 1 < args.length) return args[i + 1];
      if (a.startsWith(`${n}=`)) return a.slice(n.length + 1);
    }
  }
  return null;
}

function expandHome(p: string, home: string): string {
  if (p === "~") return home;
  if (p.startsWith("~/") || p.startsWith("~\\")) return join(home, p.slice(2));
  return p;
}

/** Resolves Antigravity's application data directory. */
export function agyAppDataDir(def: Pick<AcpAgentDef, "args" | "env">): string {
  const home = def.env?.HOME || def.env?.USERPROFILE || homedir();
  const args = def.args ?? [];
  const geminiDir = expandHome(readFlag(args, ["--gemini-dir", "--gemini_dir"])?.trim() || ".gemini", home);
  const appDataDir = expandHome(readFlag(args, ["--app-data-dir", "--app_data_dir"])?.trim() || `${PRESET}-cli`, home);
  if (isAbsolute(appDataDir)) return appDataDir;
  const geminiBase = isAbsolute(geminiDir) ? geminiDir : join(home, geminiDir);
  return join(geminiBase, appDataDir);
}

/** Path to an Antigravity session's incremental transcript file, or null when missing or invalid. */
export function agyTranscriptPath(def: Pick<AcpAgentDef, "args" | "env">, sessionId: string): string | null {
  if (!isSafeSessionId(sessionId)) return null;
  const p = join(agyAppDataDir(def), "brain", sessionId, ".system_generated", "logs", "transcript.jsonl");
  return existsSync(p) ? p : null;
}

interface PendingCall {
  name: string;
  args: Record<string, unknown>;
}

interface OpenTask extends AcpBackgroundTask {
  expiresAt?: number;
  timerCondition?: string;
  isCron?: boolean;
  maxIterations?: number;
  fires?: number;
}

interface SubagentMeta {
  id: string;
  title: string;
  startedAt: number;
}

interface FileState {
  mark: ReadMark;
  identity: string;
  ctimeMs: number;
  since: number;
  offset: number;
  rest: string;
  decoder: TextDecoder;
  pending: PendingCall[];
  open: Map<string, OpenTask>;
  bySender: Map<string, Set<string>>;
  anySender: Set<string>;
  subagentMeta: Map<string, SubagentMeta>;
  openSubagents: Map<string, AcpBackgroundTask>;
  planSeq: number;
  latestPlan: { seq: number; entries: PlanEntry[]; at: number } | null;
}

export interface AgyPlanSnapshot {
  seq: number;
  entries: PlanEntry[];
  at: number;
}

export interface AgySubagentRow {
  id: string;
  parentId: string;
  agentName: string;
  title: string;
  lastModifiedMs: number;
}

export interface AgyBackgroundSnapshot {
  /** Whether `conversation_summaries.db` was readable in this pass. */
  hasDb: boolean;
  /** Active (non-killed, running or not_fully_idle) child conversations grouped by parent session ID. */
  byParent: Map<string, AgySubagentRow[]>;
}

const files = new Map<string, FileState>();
const SNAPSHOT_CACHE_TTL_MS = 2_000;
const SNAPSHOT_CACHE_MAX = 32;
const snapshotCache = new Map<string, { at: number; stamp: string; value: AgyBackgroundSnapshot }>();

function statOrNull(path: string): { mtimeMs: number; size: number } | null {
  try {
    return statSync(path);
  } catch {
    return null;
  }
}

function cleanTitle(raw: unknown, fallback: string): string {
  const s = String(raw ?? "")
    .replace(/\s+/g, " ")
    .trim();
  return (s || fallback).slice(0, 120);
}

function parseTimestamp(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return raw;
  if (typeof raw !== "string" || !raw.trim()) return 0;
  // Normalize SQLite timestamps like "2026-12-11 18:42:55.920175584+00:00" to ISO-8601 ms precision.
  const iso = raw
    .trim()
    .replace(" ", "T")
    .replace(/(\.\d{3})\d+/, "$1");
  const ms = Date.parse(iso);
  return Number.isFinite(ms) ? ms : 0;
}

function decodeArg(raw: unknown): unknown {
  if (typeof raw !== "string") return raw;
  const trimmed = raw.trim();
  if (!trimmed) return "";
  const first = trimmed[0];
  if (first === '"' || first === "[" || first === "{" || trimmed === "true" || trimmed === "false" || trimmed === "null" || /^-?\d+(\.\d+)?$/.test(trimmed)) {
    try {
      return JSON.parse(trimmed);
    } catch { /* Some tool arguments arrive as unquoted text. */ }
  }
  return raw;
}

function decodeArgs(raw: unknown): Record<string, unknown> {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    out[k] = decodeArg(v);
  }
  return out;
}

function parseTimerDurationSec(desc: string): number {
  const m = /^Timer:\s*([^,]+)/i.exec(desc);
  if (!m) return 0;
  let total = 0;
  const re = /(\d+)\s*([hms])/gi;
  for (let hit = re.exec(m[1]); hit; hit = re.exec(m[1])) {
    const val = Number(hit[1]);
    const unit = hit[2].toLowerCase();
    if (unit === "h") total += val * 3600;
    else if (unit === "m") total += val * 60;
    else total += val;
  }
  return total;
}

function strArg(args: Record<string, unknown> | undefined, key: string): string {
  const v = args?.[key];
  return typeof v === "string" ? v : "";
}

function numArg(args: Record<string, unknown> | undefined, key: string): number {
  const v = Number(args?.[key]);
  return Number.isFinite(v) ? v : 0;
}

function stripStepHeader(content: string): string {
  return content.replace(/^(?:(?:Created|Completed) At:[^\r\n]*\r?\n)+/, "");
}

function closeTask(st: FileState, id: string) {
  const condition = st.open.get(id)?.timerCondition;
  st.open.delete(id);
  if (condition === "any") st.anySender.delete(id);
  else if (condition) {
    const timers = st.bySender.get(condition);
    timers?.delete(id);
    if (!timers?.size) st.bySender.delete(condition);
  }
}

function apply(st: FileState, r: Record<string, unknown>) {
  if (!r || typeof r !== "object") return;
  const at = parseTimestamp(r.created_at) || Date.now();
  const type = r.type;

  if (type === "PLANNER_RESPONSE") {
    if (Array.isArray(r.tool_calls) && r.tool_calls.length > 0) {
      const calls = r.tool_calls.map((tc: { name?: unknown; args?: unknown }) => ({ name: String(tc?.name ?? ""), args: decodeArgs(tc?.args) }));
      for (const tc of calls) {
        if (tc.name === "update_steps") {
          const entries = cleanPlan(tc.args.steps);
          if (entries.length) {
            st.planSeq += 1;
            st.latestPlan = { seq: st.planSeq, entries, at };
          }
        }
      }
      st.pending = calls.reverse();
    } else {
      st.pending = [];
    }
    return;
  }

  if (type === "GENERIC") {
    const call = st.pending.pop();
    const content = typeof r.content === "string" ? r.content : "";
    if (!content) return;
    const body = stripStepHeader(content);

    // 1. Background task launched (run_command, schedule, run_workflow, etc.)
    // Only match when the step itself is RUNNING and begins with Antigravity's task header (not stdout/file contents).
    const bgMatch = r.status === "RUNNING" ? /^Tool is running as a background task with task id:\s*([^\s\r\n]+)/.exec(body) : null;
    if (bgMatch) {
      if (at < st.since) return;
      const taskId = bgMatch[1];
      if (st.open.has(taskId)) closeTask(st, taskId);
      const descLine = /^Task Description:\s*([^\r\n]+)/m.exec(body)?.[1]?.trim() ?? "";
      const isSchedule = call?.name === "schedule" || /^(Timer|Cron):/i.test(descLine);
      const schedArgs = call?.name === "schedule" ? call.args : undefined;
      const cmdArgs = call?.name === "run_command" ? call.args : undefined;

      if (isSchedule) {
        const cronExpr = strArg(schedArgs, "CronExpression").trim();
        const isCron = Boolean(cronExpr) || /^Cron:/i.test(descLine);
        const durationSec = numArg(schedArgs, "DurationSeconds") || parseTimerDurationSec(descLine);
        const maxIterations = Math.floor(numArg(schedArgs, "MaxIterations"));
        const rawCond = strArg(schedArgs, "TimerCondition").trim();
        const timerCondition = rawCond && rawCond !== "never" ? rawCond : undefined;
        if (timerCondition === "any") st.anySender.add(taskId);
        else if (timerCondition) {
          let timers = st.bySender.get(timerCondition);
          if (!timers) st.bySender.set(timerCondition, timers = new Set());
          timers.add(taskId);
        }
        const promptText = strArg(schedArgs, "Prompt").trim() || descLine.replace(/^(Timer|Cron):[^,]*,\s*Prompt:\s*/i, "").trim();
        st.open.set(taskId, {
          id: taskId,
          name: "schedule",
          kind: "monitor",
          title: cleanTitle(promptText || descLine, isCron ? "Scheduled job" : "Timer"),
          startedAt: at,
          ...(!isCron && durationSec > 0 ? { expiresAt: at + durationSec * 1000 } : {}),
          ...(timerCondition ? { timerCondition } : {}),
          ...(isCron ? { isCron: true } : {}),
          ...(isCron && maxIterations > 0 ? { maxIterations, fires: 0 } : {}),
        });
      } else if (call?.name === "run_workflow") {
        st.open.set(taskId, {
          id: taskId,
          name: "run_workflow",
          kind: "execute",
          title: cleanTitle(strArg(call.args, "Description") || descLine, "Workflow"),
          startedAt: at,
        });
      } else {
        const label = strArg(cmdArgs, "toolSummary") || descLine || strArg(cmdArgs, "CommandLine");
        st.open.set(taskId, {
          id: taskId,
          name: "run_command",
          kind: "execute",
          title: cleanTitle(label, "Background command"),
          startedAt: at,
        });
      }
      return;
    }

    // 2. Async subagent spawned (invoke_subagent)
    if (body.startsWith("Created the following subagent:")) {
      const idMatch = /"conversationId"\s*:\s*"([A-Za-z0-9._-]{1,128})"/.exec(body);
      if (idMatch) {
        const childId = idMatch[1];
        const subArgs = call?.name === "invoke_subagent" ? call.args : undefined;
        const label = cleanTitle(strArg(subArgs, "Role") || strArg(subArgs, "TypeName") || strArg(subArgs, "Prompt"), "Subagent");
        st.subagentMeta.delete(childId);
        st.subagentMeta.set(childId, { id: childId, title: label, startedAt: at });
        st.openSubagents.set(childId, { id: childId, name: "invoke_subagent", kind: "subagent", title: label, startedAt: at });
      }
      return;
    }

    // 3. Follow-up message waking an existing subagent
    if (call?.name === "send_message") {
      const recipient = strArg(call.args, "Recipient").trim();
      const meta = recipient ? st.subagentMeta.get(recipient) : undefined;
      if (meta && !/error|not found|failed/i.test(body)) {
        st.subagentMeta.delete(meta.id);
        st.subagentMeta.set(meta.id, meta);
        st.openSubagents.set(meta.id, { id: meta.id, name: "invoke_subagent", kind: "subagent", title: meta.title, startedAt: at });
      }
      return;
    }

    // 4. manage_task kill / status / list reconciliation
    const killedMatch = /^Task\s+"([^"]+)"\s+(?:cancelled|canceled)/i.exec(body);
    if (killedMatch) {
      closeTask(st, killedMatch[1]);
      return;
    }
    if (call?.name === "manage_task") {
      const action = strArg(call.args, "Action").toLowerCase();
      if (action === "kill") {
        const tid = strArg(call.args, "TaskId").trim();
        if (tid && !/error|not found|failed/i.test(body)) closeTask(st, tid);
        return;
      }
      if (action === "status") {
        const statusMatch = /^Task:\s*([^\s\r\n]+)\s*\r?\nStatus:\s*([A-Z_]+)/i.exec(body);
        if (statusMatch && statusMatch[2].toUpperCase() !== "RUNNING") closeTask(st, statusMatch[1]);
        return;
      }
      if (action === "list") {
        if (/^You have 0 background task/i.test(body)) {
          st.open.clear();
          st.bySender.clear();
          st.anySender.clear();
          return;
        }
        const truncated = Array.isArray(r.truncated_fields) && r.truncated_fields.includes("content");
        if (!truncated && /^You have \d+ background task\(s\) currently running:/i.test(body) && body.trimEnd().endsWith("]")) {
          const live = new Set<string>();
          const re = /"taskId"\s*:\s*"([^"]+)"/g;
          for (let m = re.exec(body); m; m = re.exec(body)) live.add(m[1]);
          for (const id of st.open.keys()) {
            if (!live.has(id)) closeTask(st, id);
          }
        }
        return;
      }
    }

    // 5. manage_subagents kill / kill_all / list
    if (call?.name === "manage_subagents") {
      const action = strArg(call.args, "Action").toLowerCase();
      if (action === "kill_all") {
        st.openSubagents.clear();
      } else if (action === "kill" && Array.isArray(call.args.ConversationIds)) {
        for (const cid of call.args.ConversationIds) {
          if (typeof cid === "string") st.openSubagents.delete(cid);
        }
      } else if (action === "list" && /^You have 0 active subagent/i.test(body)) {
        st.openSubagents.clear();
      }
      return;
    }
    return;
  }

  if (type === "SYSTEM_MESSAGE" && typeof r.content === "string" && r.content.includes("[Message]")) {
    const re = /\[Message\]\s+[^\n]*?\bsender=([^\s]+)\s+[^\n]*?\bcontent=([\s\S]*?)(?=(?:\n\[Message\]|\n<\/SYSTEM_MESSAGE>|$))/g;
    for (let m = re.exec(r.content); m; m = re.exec(r.content)) {
      const sender = m[1];
      const body = m[2].trimStart();

      // Any timer whose TimerCondition matches this sender (or "any") is cancelled early by agy.
      for (const tid of st.anySender) if (tid !== sender) closeTask(st, tid);
      const timers = st.bySender.get(sender);
      if (timers) for (const tid of timers) if (tid !== sender) closeTask(st, tid);

      const task = st.open.get(sender);
      if (task) {
        // NotificationTimeoutSeconds sends a progress reminder while the command is still running.
        if (/^Background command is still running/i.test(body)) continue;
        if (task.isCron) {
          if (/was cancel(?:l)?ed|finished with result:/i.test(body)) {
            closeTask(st, sender);
          } else if (task.maxIterations && task.maxIterations > 0) {
            task.fires = (task.fires ?? 0) + 1;
            if (task.fires >= task.maxIterations) closeTask(st, sender);
          }
        } else {
          closeTask(st, sender);
        }
      }

      // Transcript fallback: when a subagent sends its message back to the parent, mark it idle unless DB says otherwise.
      if (st.openSubagents.has(sender)) {
        st.openSubagents.delete(sender);
      }
    }
  }
}

/** Reads what was appended to an Antigravity transcript since the last call. */
function updateTranscript(path: string, since?: number): FileState | null {
  let stat;
  try {
    stat = statSync(path);
  } catch {
    files.delete(path);
    return null;
  }
  const { size, dev, ino, birthtimeMs, ctimeMs } = stat;
  const identity = `${dev}:${ino}:${birthtimeMs}`;
  const fresh = (): FileState => ({ mark: newMark(), identity, ctimeMs, since: since ?? 0, offset: 0, rest: "", decoder: new TextDecoder(), pending: [], open: new Map(), bySender: new Map(), anySender: new Set(), subagentMeta: new Map(), openSubagents: new Map(), planSeq: 0, latestPlan: null });
  let st = files.get(path);
  // ctime can change on append. Use it for same-size rewrites, never as an append boundary.
  if (!st || identity !== st.identity || size < st.offset || (since !== undefined && since < st.since) || (size === st.offset && ctimeMs !== st.ctimeMs)) {
    st = fresh();
  }
  if (since !== undefined) st.since = since;
  st.ctimeMs = ctimeMs;
  files.delete(path);
  files.set(path, st);
  if (files.size > MAX_CACHED_FILES) files.delete(files.keys().next().value!);
  if (size === st.offset) return st;
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    if (st.offset && !markHolds(fd, st.mark, st.offset)) files.set(path, (st = fresh()));
    while (st.offset < size) {
      const len = Math.min(size - st.offset, MAX_CHUNK);
      const buf = Buffer.alloc(len);
      const n = readSync(fd, buf, 0, len, st.offset);
      if (n <= 0) break;
      st.offset += n;
      extendMark(st.mark, buf.subarray(0, n));
      const lines = (st.rest + st.decoder.decode(buf.subarray(0, n), { stream: true })).split("\n");
      st.rest = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          apply(st, JSON.parse(line));
        } catch { /* Ignore incomplete or malformed transcript records. */ }
      }
    }
  } catch {
    // Retry from the last readable offset on the next poll.
  } finally {
    if (fd !== null) closeSync(fd);
  }
  return st;
}

/**
 * Inspects an Antigravity app-data directory's `conversation_summaries.db` once and returns all currently active
 * child subagents grouped by parent session ID (read-only, never throws).
 */
export function agyBackgroundSnapshot(def: Pick<AcpAgentDef, "args" | "env" | "command" | "preset">): AgyBackgroundSnapshot {
  const byParent = new Map<string, AgySubagentRow[]>();
  if (!isAntigravityAgent(def as AcpAgentDef)) return { hasDb: false, byParent };
  const dbPath = join(agyAppDataDir(def), "conversation_summaries.db");
  const dbStat = statOrNull(dbPath);
  if (!dbStat) return { hasDb: false, byParent };
  const walStat = statOrNull(`${dbPath}-wal`);
  const stamp = `${dbStat.mtimeMs}:${dbStat.size}|${walStat ? `${walStat.mtimeMs}:${walStat.size}` : ""}`;
  const now = Date.now();
  const cached = snapshotCache.get(dbPath);
  if (cached && cached.stamp === stamp && now - cached.at < SNAPSHOT_CACHE_TTL_MS) {
    return cached.value;
  }
  let db: DatabaseSync | null = null;
  try {
    const { DatabaseSync } = require("node:sqlite") as typeof import("node:sqlite");
    db = new DatabaseSync(dbPath, { readOnly: true });
    const rows = db
      .prepare(
        `SELECT conversation_id, parent_conversation_id, agent_name, title, last_modified_time
         FROM conversation_summaries
         WHERE parent_conversation_id != ''
           AND killed = 0
           AND (status = 'CASCADE_RUN_STATUS_RUNNING' OR not_fully_idle = 1)
         ORDER BY last_modified_time ASC`,
      )
      .all() as {
      conversation_id: string;
      parent_conversation_id: string;
      agent_name: string | null;
      title: string | null;
      last_modified_time: string | null;
    }[];
    for (const r of rows) {
      if (!r.conversation_id || !r.parent_conversation_id) continue;
      let list = byParent.get(r.parent_conversation_id);
      if (!list) {
        list = [];
        byParent.set(r.parent_conversation_id, list);
      }
      list.push({
        id: r.conversation_id,
        parentId: r.parent_conversation_id,
        agentName: String(r.agent_name ?? ""),
        title: String(r.title ?? ""),
        lastModifiedMs: parseTimestamp(r.last_modified_time),
      });
    }
    const result: AgyBackgroundSnapshot = { hasDb: true, byParent };
    if (snapshotCache.has(dbPath)) snapshotCache.delete(dbPath);
    else if (snapshotCache.size >= SNAPSHOT_CACHE_MAX) snapshotCache.delete(snapshotCache.keys().next().value!);
    snapshotCache.set(dbPath, { at: now, stamp, value: result });
    return result;
  } catch {
    return { hasDb: false, byParent };
  } finally {
    try {
      db?.close();
    } catch { /* The optional task store may have disappeared. */ }
  }
}

/**
 * Background work still running in an Antigravity (`agy acp`) session (read-only, never throws).
 * `since` drops tasks started before the current agent process opened the session; Antigravity transcript timestamps
 * have 1-second resolution, so `since` is floored to the second.
 */
export function agyBackgroundTasks(
  def: AcpAgentDef,
  sessionId: string,
  since = 0,
  now = Date.now(),
  snapshot?: AgyBackgroundSnapshot,
): AcpBackgroundTask[] {
  if (!sessionId || !isSafeSessionId(sessionId) || !isAntigravityAgent(def)) return [];
  try {
    const sinceSec = since > 0 ? Math.floor(since / 1000) * 1000 : 0;
    const path = agyTranscriptPath(def, sessionId);
    const st = path ? updateTranscript(path, sinceSec) : null;
    const snap = snapshot ?? agyBackgroundSnapshot(def);
    const out: AcpBackgroundTask[] = [];
    const seen = new Set<string>();

    // 1. Background commands, timers/crons, and workflows from the transcript.
    if (st) {
      for (const t of st.open.values()) {
        if (t.startedAt < sinceSec || (t.expiresAt !== undefined && t.expiresAt <= now)) {
          closeTask(st, t.id);
          continue;
        }
        seen.add(t.id);
        out.push({ id: t.id, name: t.name, title: t.title, ...(t.kind ? { kind: t.kind } : {}), startedAt: t.startedAt });
      }
    }

    // 2. Active subagents from conversation_summaries.db (enriched with Role titles from transcript).
    const dbChildren = snap.byParent.get(sessionId) ?? [];
    for (const ch of dbChildren) {
      const meta = st?.subagentMeta.get(ch.id);
      const latest = Math.max(ch.lastModifiedMs, meta?.startedAt ?? 0);
      if (sinceSec > 0 && latest < sinceSec) continue;
      if (seen.has(ch.id)) continue;
      seen.add(ch.id);
      out.push({
        id: ch.id,
        name: "invoke_subagent",
        kind: "subagent",
        title: meta?.title || cleanTitle(ch.title || ch.agentName, "Subagent"),
        startedAt: meta?.startedAt || ch.lastModifiedMs || now,
      });
    }

    // 3. Transcript fallback for subagents when conversation_summaries.db is absent, or during the brief spawn flush window.
    if (st) {
      for (const sub of st.openSubagents.values()) {
        if (seen.has(sub.id)) continue;
        if (sub.startedAt < sinceSec || (snap.hasDb && now - sub.startedAt >= SUBAGENT_DB_GRACE_MS)) {
          st.openSubagents.delete(sub.id);
          continue;
        }
        seen.add(sub.id);
        out.push({ id: sub.id, name: sub.name, kind: "subagent", title: sub.title, startedAt: sub.startedAt });
      }
      // Keep active titles even when the transcript and the DB disagree about completion.
      if (st.subagentMeta.size > MAX_INACTIVE_SUBAGENTS) {
        const inactive: string[] = [];
        for (const id of st.subagentMeta.keys()) {
          if (!st.openSubagents.has(id) && !seen.has(id)) inactive.push(id);
        }
        for (let i = 0; i < inactive.length - MAX_INACTIVE_SUBAGENTS; i++) st.subagentMeta.delete(inactive[i]);
      }
    }

    return out.sort((a, b) => a.startedAt - b.startedAt);
  } catch {
    return [];
  }
}

/**
 * Latest structured `update_steps` checklist recorded in an Antigravity (`agy acp`) session transcript
 * (read-only, never throws).
 */
export function agyPlanSnapshot(def: AcpAgentDef, sessionId: string): AgyPlanSnapshot | null {
  if (!sessionId || !isSafeSessionId(sessionId) || !isAntigravityAgent(def)) return null;
  try {
    const path = agyTranscriptPath(def, sessionId);
    if (!path) return null;
    const st = updateTranscript(path);
    return st?.latestPlan ?? null;
  } catch {
    return null;
  }
}

/** For tests: forgets every transcript and snapshot read so far. */
export function resetAgyTaskCache() {
  files.clear();
  snapshotCache.clear();
}
