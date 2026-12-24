// Read-only inspection of the background work of a Claude Code ACP session: background shell commands, Monitor
// watchers and async subagents. Each returns at once as a completed tool call, so the ACP stream never shows it
// running; Claude Code's transcript (<config>/projects/<cwd>/<session>.jsonl) records when each starts and stops.
import { closeSync, existsSync, openSync, readdirSync, readSync, statSync } from "node:fs";
import { homedir } from "node:os";
import { basename, join } from "node:path";
import type { AcpAgentDef } from "./acp-agents.ts";
import { agentCwd, type AcpBackgroundTask } from "./acp.ts";

export function isClaudeAgent(def: AcpAgentDef): boolean {
  return def.preset === "claude" || /^claude-(agent|code)-acp(\.exe|\.cmd)?$/i.test(basename(def.command));
}

export function claudeConfigDir(def: Pick<AcpAgentDef, "env">): string {
  return def.env?.CLAUDE_CONFIG_DIR || process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude");
}

/** Claude Code's folder name for a working directory. */
export function claudeProjectDirName(cwd: string): string {
  return cwd.replace(/[^a-zA-Z0-9]/g, "-");
}

const TRACKED_TOOLS = new Set(["Bash", "Monitor", "Agent", "Task", "TaskStop", "KillShell", "KillBash"]);
const MARKERS = ['"tool_use"', "backgroundTaskId", '"taskId"', '"isAsync"', "<task-notification>", "task_id", "shell_id"];
const MAX_CHUNK = 8 * 1024 * 1024;
const MAX_PENDING_TOOLS = 500;
const MAX_CACHED_FILES = 128;

interface OpenTask extends AcpBackgroundTask {
  expiresAt?: number;
}

/**
 * What a transcript started with and what came last before the point it was read to. An append leaves both where
 * they were. A rewrite of the same file doesn't, even one that ends up longer.
 */
export interface ReadMark {
  head: Buffer;
  tail: Buffer;
}
const MARK_BYTES = 1024;
export const newMark = (): ReadMark => ({ head: Buffer.alloc(0), tail: Buffer.alloc(0) });

export function extendMark(mark: ReadMark, chunk: Buffer) {
  if (mark.head.length < MARK_BYTES) mark.head = Buffer.concat([mark.head, chunk.subarray(0, MARK_BYTES - mark.head.length)]);
  // Copied, so the mark doesn't keep a whole chunk alive.
  mark.tail = Buffer.from(Buffer.concat([mark.tail, chunk.subarray(-MARK_BYTES)]).subarray(-MARK_BYTES));
}

export function markHolds(fd: number, mark: ReadMark, offset: number): boolean {
  const same = (want: Buffer, at: number) => {
    const got = Buffer.alloc(want.length);
    return readSync(fd, got, 0, want.length, at) === want.length && got.equals(want);
  };
  return same(mark.head, 0) && same(mark.tail, offset - mark.tail.length);
}

/** What a tracked tool was called with. */
interface ToolInput {
  description?: unknown;
  command?: unknown;
  prompt?: unknown;
  timeout_ms?: unknown;
  persistent?: unknown;
  task_id?: unknown;
  shell_id?: unknown;
}

/** One line of a transcript, as Claude Code writes it. */
interface TranscriptEntry {
  type?: string;
  timestamp?: string;
  isSidechain?: boolean;
  content?: unknown;
  message?: { content?: string | (TranscriptBlock | null)[] };
  toolUseResult?: Record<string, unknown>;
}
interface TranscriptBlock { type?: string; id?: string; name: string; input?: ToolInput; tool_use_id?: string; is_error?: boolean }

interface FileState {
  mark: ReadMark;
  ino: number;
  ctimeMs: number;
  mtimeMs: number;
  since: number;
  decoder: TextDecoder;
  offset: number;
  rest: string;
  tools: Map<string, { name: string; input: ToolInput }>;
  open: Map<string, OpenTask>;
}

const files = new Map<string, FileState>();
const located = new Map<string, string>();

function remember<T>(cache: Map<string, T>, key: string, value: T): T {
  cache.delete(key);
  cache.set(key, value);
  if (cache.size > MAX_CACHED_FILES) cache.delete(cache.keys().next().value!);
  return value;
}

function title(raw: unknown, fallback: string): string {
  return (String(raw ?? "").replace(/\s+/g, " ").trim() || fallback).slice(0, 120);
}

function decode(s: string): string {
  return s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&amp;/g, "&");
}

/** The tasks a `<task-notification>` input ends: one with a `<status>`, or a Monitor that expired. */
function endedTasks(text: string): string[] {
  const out: string[] = [];
  const re = /<task-notification>([\s\S]*?)<\/task-notification>/g;
  for (let m = re.exec(text); m; m = re.exec(text)) {
    const body = m[1].split("<result>", 1)[0];
    const id = /<task-id>\s*([^<\s]+)\s*<\/task-id>/.exec(body)?.[1];
    if (!id) continue;
    if (/<status>\s*[^<\s]/.test(body) || /<event>\s*\[Monitor (expired|stopped)/.test(decode(body))) out.push(id);
  }
  return out;
}

function textsOf(content: unknown): string[] {
  if (typeof content === "string") return [content];
  if (!Array.isArray(content)) return [];
  const out: string[] = [];
  for (const b of content) {
    if (b?.type === "text" && typeof b.text === "string") out.push(b.text);
    else if (b?.type === "tool_result") out.push(...textsOf(b.content));
  }
  return out;
}

function apply(st: FileState, r: TranscriptEntry | null) {
  if (!r || typeof r !== "object" || r.isSidechain) return;
  const at = Date.parse(r.timestamp!) || Date.now();
  if (r.type === "queue-operation") {
    if (typeof r.content === "string") for (const id of endedTasks(r.content)) st.open.delete(id);
    return;
  }
  const content = r.message?.content;
  if (r.type === "assistant" && Array.isArray(content)) {
    for (const b of content) {
      if (b?.type === "tool_use" && typeof b.id === "string" && TRACKED_TOOLS.has(b.name)) st.tools.set(b.id, { name: b.name, input: b.input ?? {} });
    }
    // Results that open or close nothing never come back through here; the oldest calls are dropped.
    for (const id of st.tools.keys()) {
      if (st.tools.size <= MAX_PENDING_TOOLS) break;
      st.tools.delete(id);
    }
    return;
  }
  if (r.type !== "user") return;
  for (const text of textsOf(content)) {
    if (text.includes("<task-notification>")) for (const id of endedTasks(text)) st.open.delete(id);
  }
  if (!Array.isArray(content)) return;
  const res = r.toolUseResult && typeof r.toolUseResult === "object" ? r.toolUseResult : {};
  for (const b of content) {
    if (b?.type !== "tool_result" || typeof b.tool_use_id !== "string") continue;
    const use = st.tools.get(b.tool_use_id);
    if (!use) continue;
    st.tools.delete(b.tool_use_id);
    if (b.is_error || at < st.since) continue;
    const input = use.input;
    if (use.name === "Bash" && typeof res.backgroundTaskId === "string") {
      st.open.set(res.backgroundTaskId, { id: res.backgroundTaskId, name: "Bash", kind: "execute", title: title(input.description || input.command, "Background command"), startedAt: at });
    } else if (use.name === "Monitor" && typeof res.taskId === "string") {
      const ms = Number(res.timeoutMs ?? input.timeout_ms);
      const persistent = res.persistent === true || input.persistent === true;
      st.open.set(res.taskId, { id: res.taskId, name: "Monitor", kind: "monitor", title: title(input.description || input.command, "Monitor"), startedAt: at, ...(!persistent && ms > 0 ? { expiresAt: at + ms } : {}) });
    } else if ((use.name === "Agent" || use.name === "Task") && res.isAsync === true && typeof res.agentId === "string") {
      st.open.set(res.agentId, { id: res.agentId, name: use.name, kind: "subagent", title: title(input.description || input.prompt, "Subagent"), startedAt: at });
    } else if (use.name === "TaskStop" || use.name === "KillShell" || use.name === "KillBash") {
      const id = res.task_id ?? res.shell_id ?? input.task_id ?? input.shell_id;
      if (typeof id === "string") st.open.delete(id);
    }
  }
}

/** Reads what was appended to a transcript since the last call. */
function update(path: string, since: number): FileState | null {
  let size: number, ino: number, ctimeMs: number, mtimeMs: number;
  try {
    ({ size, ino, ctimeMs, mtimeMs } = statSync(path));
  } catch {
    files.delete(path);
    return null;
  }
  const fresh = (): FileState => ({ mark: newMark(), ino, ctimeMs, mtimeMs, since, decoder: new TextDecoder(), offset: 0, rest: "", tools: new Map(), open: new Map() });
  let st = files.get(path);
  // A wider query needs records discarded by the previous process boundary.
  if (!st || ino !== st.ino || size < st.offset || since < st.since ||
      (size === st.offset && (ctimeMs !== st.ctimeMs || mtimeMs !== st.mtimeMs))) {
    st = fresh();
  }
  st.ctimeMs = ctimeMs;
  st.mtimeMs = mtimeMs;
  st.since = since;
  remember(files, path, st);
  if (size === st.offset) return st;
  let fd: number | null = null;
  try {
    fd = openSync(path, "r");
    if (st.offset && !markHolds(fd, st.mark, st.offset)) remember(files, path, (st = fresh()));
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
        if (!MARKERS.some((m) => line.includes(m))) continue;
        try {
          apply(st, JSON.parse(line));
        } catch {}
      }
    }
  } catch {
  } finally {
    if (fd !== null) closeSync(fd);
  }
  return st;
}

/** The transcript of a session: under its working directory's folder, else wherever Claude Code put it. */
export function claudeTranscriptPath(def: Pick<AcpAgentDef, "env">, sessionId: string, cwd: string): string | null {
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(sessionId)) return null;
  const projects = join(claudeConfigDir(def), "projects");
  const direct = join(projects, claudeProjectDirName(cwd), `${sessionId}.jsonl`);
  if (existsSync(direct)) return direct;
  const key = join(projects, `${sessionId}.jsonl`);
  const known = located.get(key);
  if (known && existsSync(known)) return remember(located, key, known);
  if (known) located.delete(key);
  try {
    for (const d of readdirSync(projects)) {
      const p = join(projects, d, `${sessionId}.jsonl`);
      if (existsSync(p)) return remember(located, key, p);
    }
  } catch {}
  return null;
}

/**
 * Background work still running in a Claude Code session (read-only, never throws). `chatCwd` is the chat's own
 * folder, if it has one. `since` drops what an earlier agent process started: its tasks ended with it.
 */
export function claudeBackgroundTasks(def: AcpAgentDef, sessionId: string, chatCwd?: string | null, since = 0, now = Date.now()): AcpBackgroundTask[] {
  if (!sessionId || !isClaudeAgent(def)) return [];
  try {
    const cwd = chatCwd?.trim() ? agentCwd({ cwd: chatCwd }) : agentCwd(def);
    const path = claudeTranscriptPath(def, sessionId, cwd);
    const st = path ? update(path, since) : null;
    if (!st) return [];
    const out: AcpBackgroundTask[] = [];
    for (const t of st.open.values()) {
      if (t.startedAt < since || (t.expiresAt !== undefined && t.expiresAt <= now)) {
        st.open.delete(t.id);
        continue;
      }
      out.push({ id: t.id, name: t.name, title: t.title, ...(t.kind ? { kind: t.kind } : {}), startedAt: t.startedAt });
    }
    return out.sort((a, b) => a.startedAt - b.startedAt);
  } catch {
    return [];
  }
}

/** For tests: forgets every transcript read so far. */
export function resetClaudeTaskCache() {
  files.clear();
  located.clear();
}
