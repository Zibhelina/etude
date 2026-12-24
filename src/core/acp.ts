// A small Agent Client Protocol client (agentclientprotocol.com): JSON-RPC 2.0, one message per line, over
// an agent's stdin and stdout. Etude is the client; the agent (Hermes, Gemini CLI, an adapter for Claude
// Code or Codex) is the subprocess. Etude offers no file system or terminal of its own: the agent reaches the
// collection through the `etude mcp` server Etude hands it in session/new.
//
// One process per configured agent, started on first use and kept for later chats; all of them stop when
// the collection closes or this process exits.

import { spawn, type ChildProcess } from "node:child_process";
import { statSync } from "node:fs";
import { basename } from "node:path";
import { ACP_PRESETS, type AcpAgentDef } from "./acp-agents.ts";
import { ACP_PROTOCOL_VERSION, type AcpBackgroundTask, type AcpElicitationRequest, AcpError, type AcpInit, type AcpMcpServer, type AcpPermissionOutcome, type AcpPermissionRequest, type AcpSessionInfo, type AcpTurnHandlers, type AcpUpdate, cleanCommands, cleanModes, cleanOptions, LEGACY_MODE_ID } from "./acp-types.ts";
import { agentCwd, agentEnv, killGroup, track, untrack } from "./acp-process.ts";

export { acpAvailable } from "./acp-agents.ts";
export { ACP_MCP_NAME, agentCwd, deleteAgentSession, etudeMcpServer, runningAgents, sessionDeleteCommand } from "./acp-process.ts";
export { ACP_PROTOCOL_VERSION, AcpError, LEGACY_MODE_ID } from "./acp-types.ts";
export type {
  AcpBackgroundTask,
  AcpCommand,
  AcpConfigOption,
  AcpElicitationRequest,
  AcpElicitationResponse,
  AcpInit,
  AcpMcpServer,
  AcpPermissionOption,
  AcpPermissionOutcome,
  AcpPermissionRequest,
  AcpSessionInfo,
  AcpTurnHandlers,
  AcpUpdate,
} from "./acp-types.ts";

/** The longest line kept from an agent: above a 50 MB attachment sent back as base64. An agent that never ends its line is stopped. */
const MAX_LINE_CHARS = 96 * 1024 * 1024;

type Pending = { resolve(v: unknown): void; reject(e: Error): void; method: string; onSettle?(): void };

/** Extras some agents declare outside the protocol: Codex-style steering, Antigravity. */
type AcpMeta = { steering?: { supported?: unknown }; antigravity?: unknown };

/** A JSON-RPC line from the agent: an answer, a request or a notification. */
interface AcpMessage {
  id?: number | string;
  method?: string;
  params?: Partial<AcpParams>;
  result?: unknown;
  error?: { message?: unknown; code?: number; data?: { details?: unknown } };
}
interface AcpParams { sessionId: string; update?: unknown; requestId?: number | string; mode?: string }

export class AcpConnection {
  readonly def: AcpAgentDef;
  private child: ChildProcess | null = null;
  private nextId = 1;
  private pending = new Map<number, Pending>();
  /** Active server-initiated requests (such as form elicitations) tracked by JSON-RPC id for `$/cancel_request`. */
  private inFlight = new Map<string | number, { sessionId?: string; ctl: AbortController }>();
  private buf = "";
  private started: Promise<AcpInit> | null = null;
  private turns = new Map<string, { handlers: AcpTurnHandlers; chained: Promise<{ stopReason?: string }>[] }>();
  /** True when the agent steers a running turn via a second concurrent `session/prompt` (Antigravity `agy acp`). */
  private promptSteer = false;
  /** True when the agent advertises the pre-standard `_session/steering` extension (Claude Code, Codex). */
  private metaSteer = false;
  /** Who answers a permission request that comes while a pick is being made (no turn running): Hermes asks before a
   * switch it thinks costs something (a large context re-read on the new model). Without one, the ask is cancelled. */
  private picking = new Map<string, (req: AcpPermissionRequest) => Promise<AcpPermissionOutcome>>();
  /** Steers on their way to a session's running turn: the agent's one-line answer to each isn't part of the reply. */
  private steering = new Map<string, { n: number; said: string }>();
  /** Sessions whose history is being replayed by session/load: their updates aren't a live turn. */
  private loading = new Set<string>();
  /** Callbacks notified as historical replay updates arrive during/right after session/load, so we drain before prompting. */
  private loadDrain = new Map<string, () => void>();
  /** Sessions this process created or loaded, so a chat can keep using its own. */
  readonly sessions = new Set<string>();
  /** When each session was first opened in this process; background work from before then ended with the last one. */
  readonly sessionOpened = new Map<string, number>();
  /** Each open session's pickers and context use, kept current from what the agent sends. */
  readonly sessionInfo = new Map<string, AcpSessionInfo>();
  /** In-flight tool calls per session; ones still running after a turn ends become visible background tasks. */
  private activeTools = new Map<string, Map<string, AcpBackgroundTask & { status: "pending" | "in_progress"; background: boolean }>>();
  private taskListeners = new Set<(sessionId: string, tasks: AcpBackgroundTask[]) => void>();
  private infoListeners = new Set<(sessionId: string, info: AcpSessionInfo) => void>();
  private stderrTail = "";
  private exited: string | null = null;
  /** Sessions whose stopped prompt never ended: whatever they still say belongs to that prompt. */
  private stuck = new Set<string>();
  info: AcpInit | null = null;
  /** For tests and the panel's error text. */
  get pid() {
    return this.child?.pid;
  }
  get alive() {
    return !!this.child && this.exited === null;
  }

  constructor(def: AcpAgentDef) {
    this.def = def;
  }

  /** Starts the agent and runs `initialize` once; later calls share the result. */
  start(): Promise<AcpInit> {
    if (this.started && this.alive) return this.started;
    const started = this.started = this.boot();
    started.catch(() => {
      if (this.started === started) this.close();
    });
    return started;
  }

  private async boot(): Promise<AcpInit> {
    const def = this.def;
    this.exited = null;
    this.stderrTail = "";
    if (def.cwd) {
      let isDir = false;
      try {
        isDir = statSync(agentCwd(def)).isDirectory();
      } catch {}
      if (!isDir) throw new AcpError(`${def.name} works in ${def.cwd}, which doesn't exist on this computer; change the folder in Settings → AI → Agents`);
    }
    const child = spawn(def.command, def.args, {
      cwd: agentCwd(def),
      env: agentEnv(def),
      stdio: ["pipe", "pipe", "pipe"],
      // Its own process group, so stopping it also stops what it started (its MCP servers, shells).
      detached: process.platform !== "win32",
      windowsHide: true,
    });
    this.child = child;
    track(this);
    child.stdout!.setEncoding("utf8");
    child.stdout!.on("data", (chunk: string) => {
      if (this.child === child) this.onData(chunk);
    });
    child.stderr!.setEncoding("utf8");
    child.stderr!.on("data", (s: string) => {
      if (this.child === child) this.stderrTail = (this.stderrTail + s).slice(-4000);
    });
    child.stdin!.on("error", () => {});
    const failed = new Promise<never>((_, reject) => {
      // A process can report more than one error, and one without a listener would end Etude.
      child.on("error", (e: NodeJS.ErrnoException) => {
        const preset = ACP_PRESETS.find((p) => p.id === def.preset || (p.id !== "custom" && p.make().command === def.command));
        const hint = preset?.needs ? `. Install it with: ${preset.needs}` : "";
        const why = e.code === "ENOENT" ? `couldn't start "${def.command}": it isn't installed or isn't on the PATH${hint}` : `couldn't start "${def.command}": ${e.message}`;
        reject(new AcpError(why));
        // With a pid it's running: a signal that couldn't be sent, say. Its exit is what ends it.
        if (this.child !== child || child.pid !== undefined) return;
        this.exited = e.message;
        untrack(this);
        this.abortInFlight();
        this.clearAllTasks();
        this.rejectPending(why);
      });
    });
    // Nobody waits for it once the agent has started.
    failed.catch(() => {});
    child.once("exit", (code, signal) => {
      if (this.child !== child) return;
      this.exited = `exit ${code ?? signal}`;
      untrack(this);
      this.abortInFlight();
      this.clearAllTasks();
      const why = this.lastError() ?? `${def.name} stopped (${code !== null ? `exit code ${code}` : signal})`;
      this.rejectPending(why);
    });
    const init = (await Promise.race([
      this.request("initialize", {
        protocolVersion: ACP_PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } },
        clientInfo: { name: "etude", title: "Etude", version: "1" },
      }, 60_000),
      failed,
    ])) as AcpInit;
    this.info = init ?? { protocolVersion: ACP_PROTOCOL_VERSION };
    this.metaSteer = Boolean((this.info._meta as AcpMeta | undefined)?.steering?.supported || (this.info.agentCapabilities as { _meta?: AcpMeta } | undefined)?._meta?.steering?.supported);
    this.promptSteer =
      Boolean((this.info.agentCapabilities as { _meta?: AcpMeta } | undefined)?._meta?.antigravity) ||
      this.def.preset === "antigravity" ||
      /^agy(\.exe|\.cmd)?$/i.test(basename(this.def.command));
    return this.info;
  }

  /** The agent's last stderr line that looks like an error, for messages. */
  private lastError(): string | null {
    const lines = this.stderrTail.split("\n").map((l) => l.trim()).filter(Boolean);
    const err = [...lines].reverse().find((l) => /error|not found|denied|fail/i.test(l));
    return err ? `${this.def.name}: ${err.slice(0, 300)}` : null;
  }

  private onData(chunk: string) {
    // What was kept has no line end, so only the new part is searched: a long message comes in thousands of parts.
    const child = this.child;
    let rest = chunk;
    let i: number;
    while ((i = rest.indexOf("\n")) >= 0) {
      const line = (this.buf + rest.slice(0, i)).trim();
      this.buf = "";
      rest = rest.slice(i + 1);
      if (!line) continue;
      let m: unknown;
      try {
        m = JSON.parse(line);
      } catch {
        continue; // a stray log line on stdout
      }
      if (m && typeof m === "object" && !Array.isArray(m)) this.onMessage(m as AcpMessage);
      if (this.child !== child) return;
    }
    this.buf += rest;
    if (this.buf.length > MAX_LINE_CHARS) {
      this.rejectPending(`${this.def.name} sent a message that's too long, so it was stopped`);
      this.close();
    }
  }

  private onMessage(m: AcpMessage) {
    if (m.method === undefined && m.id !== undefined) {
      const p = this.pending.get(Number(m.id));
      if (!p) return;
      this.pending.delete(Number(m.id));
      p.onSettle?.();
      if (m.error) p.reject(new AcpError(String(m.error.message ?? "the agent answered with an error") + (m.error.data?.details ? `: ${m.error.data.details}` : ""), m.error.code));
      else p.resolve(m.result ?? null);
      return;
    }
    const params = (m.params ?? {}) as AcpParams;
    if (m.method === "session/update") {
      // Pickers and context use are the session's state, whether or not a turn is running.
      const u = (params.update ?? {}) as AcpUpdate;
      if (u.sessionUpdate === "usage_update" || u.sessionUpdate === "config_option_update") {
        const info = this.sessionInfo.get(params.sessionId) ?? { options: [] };
        if (u.sessionUpdate === "usage_update" && Number(u.size) > 0) info.usage = { used: Math.max(0, Number(u.used) || 0), size: Number(u.size) };
        if (u.sessionUpdate === "config_option_update") info.options = cleanOptions(u.configOptions);
        this.sessionInfo.set(params.sessionId, info);
      }
      if (u.sessionUpdate === "available_commands_update" || u.sessionUpdate === "current_mode_update") {
        const info = this.sessionInfo.get(params.sessionId) ?? { options: [] };
        if (u.sessionUpdate === "available_commands_update") {
          info.commandList = cleanCommands(u.availableCommands);
          info.commands = info.commandList.map((c) => c.name);
        } else if (info.modes && typeof u.currentModeId === "string") info.modes = { ...info.modes, current: u.currentModeId };
        this.sessionInfo.set(params.sessionId, info);
        for (const fn of this.infoListeners) {
          try {
            fn(params.sessionId, info);
          } catch {}
        }
        // A running turn hears it too, so the message box can show the new list or mode at once.
        if (!this.loading.has(params.sessionId)) this.turns.get(params.sessionId)?.handlers.onUpdate(u);
        return;
      }
      if (this.loading.has(params.sessionId)) {
        this.loadDrain.get(params.sessionId)?.();
        return;
      }
      if (u.sessionUpdate === "tool_call" || u.sessionUpdate === "tool_call_update") {
        this.trackToolUpdate(String(params.sessionId ?? ""), u);
      }
      // What the agent says back to a /steer ("queued for the active turn") comes as a message of its own, outside
      // the reply being written (whose pieces carry the reply's messageId).
      const st = this.steering.get(params.sessionId);
      if (st && u.sessionUpdate === "agent_message_chunk" && u.messageId === undefined) {
        if (u.content?.type === "text") st.said += String(u.content.text ?? "");
        return;
      }
      this.turns.get(params.sessionId)?.handlers.onUpdate(u);
      return;
    }
    if (m.method === "$/cancel_request") {
      if (params.requestId !== undefined) this.inFlight.get(params.requestId)?.ctl.abort();
      return;
    }
    if (m.method === "elicitation/complete") return;
    if (m.id === undefined) return; // other notifications
    if (m.method === "session/request_permission") {
      const h = this.turns.get(params.sessionId)?.handlers.onPermission ?? this.picking.get(params.sessionId);
      const answer = h ? h(params as unknown as AcpPermissionRequest) : Promise.resolve<AcpPermissionOutcome>({ outcome: "cancelled" });
      answer.then(
        (outcome) => this.write({ jsonrpc: "2.0", id: m.id, result: { outcome } }),
        () => this.write({ jsonrpc: "2.0", id: m.id, result: { outcome: { outcome: "cancelled" } } }),
      );
      return;
    }
    if (m.method === "elicitation/create") {
      if (params.mode !== "form") {
        this.write({ jsonrpc: "2.0", id: m.id, result: { action: "decline" } });
        return;
      }
      const sessionId =
        typeof params.sessionId === "string" && params.sessionId ? params.sessionId : this.turns.size === 1 ? [...this.turns.keys()][0] : undefined;
      const h = sessionId ? this.turns.get(sessionId)?.handlers.onElicitation : undefined;
      if (!h) {
        this.write({ jsonrpc: "2.0", id: m.id, result: { action: "cancel" } });
        return;
      }
      const ctl = new AbortController();
      const entry = { sessionId, ctl };
      const { id } = m;
      this.inFlight.set(id, entry);
      Promise.resolve()
        .then(() => h(params as unknown as AcpElicitationRequest, ctl.signal))
        .then(
          (response) => this.write({ jsonrpc: "2.0", id: m.id, result: response }),
          () => this.write({ jsonrpc: "2.0", id: m.id, result: { action: "cancel" } }),
        )
        .finally(() => {
          if (this.inFlight.get(id) === entry) this.inFlight.delete(id);
        });
      return;
    }
    // Etude offers no file system, terminal or anything else to the agent.
    this.write({ jsonrpc: "2.0", id: m.id, error: { code: -32601, message: `Etude doesn't offer ${m.method}` } });
  }

  /** False when the agent can't take messages anymore. */
  private write(m: unknown): boolean {
    const stdin = this.alive ? this.child!.stdin : null;
    if (!stdin?.writable || stdin.destroyed) return false;
    stdin.write(JSON.stringify(m) + "\n");
    return true;
  }

  request<T = unknown>(method: string, params: unknown, timeoutMs = 0, onSettle?: () => void): Promise<T> {
    if (!this.child || this.exited !== null) return Promise.reject(new AcpError(`${this.def.name} isn't running`));
    const id = this.nextId++;
    return new Promise<T>((resolve, reject) => {
      let timer: ReturnType<typeof setTimeout> | null = null;
      this.pending.set(id, {
        method,
        onSettle,
        resolve: (v) => (timer && clearTimeout(timer), resolve(v as T)),
        reject: (e) => (timer && clearTimeout(timer), reject(e)),
      });
      if (timeoutMs) {
        timer = setTimeout(() => {
          this.pending.delete(id);
          onSettle?.();
          reject(new AcpError(`${this.def.name} didn't answer ${method} within ${Math.round(timeoutMs / 1000)} s`));
        }, timeoutMs);
        timer.unref?.();
      }
      if (!this.write({ jsonrpc: "2.0", id, method, params })) {
        const p = this.pending.get(id);
        this.pending.delete(id);
        onSettle?.();
        p?.reject(new AcpError(`${this.def.name} isn't running`));
      }
    });
  }

  notify(method: string, params: unknown) {
    this.write({ jsonrpc: "2.0", method, params });
  }

  async newSession(cwd: string, mcpServers: AcpMcpServer[]): Promise<string> {
    const r = await this.request<{ sessionId: string; configOptions?: unknown; modes?: unknown }>("session/new", { cwd, mcpServers }, 120_000);
    if (!r?.sessionId) throw new AcpError(`${this.def.name} didn't return a session`);
    this.sessions.add(r.sessionId);
    if (!this.sessionOpened.has(r.sessionId)) this.sessionOpened.set(r.sessionId, Date.now());
    this.sessionInfo.set(r.sessionId, { ...this.sessionInfo.get(r.sessionId), options: cleanOptions(r.configOptions), modes: cleanModes(r.modes) });
    return r.sessionId;
  }

  /** Reopens an earlier session. The history the agent replays is dropped: the chat already shows it. */
  async loadSession(sessionId: string, cwd: string, mcpServers: AcpMcpServer[]): Promise<void> {
    if (this.stuck.has(sessionId)) throw new AcpError(`${this.def.name} is still busy with a stopped reply in this session`);
    this.loading.add(sessionId);
    let sawReplay = false;
    this.loadDrain.set(sessionId, () => {
      sawReplay = true;
    });
    try {
      const opened = Date.now();
      const r = await this.request<{ configOptions?: unknown; modes?: unknown } | null>("session/load", { sessionId, cwd, mcpServers }, 120_000);
      this.sessions.add(sessionId);
      if (!this.sessionOpened.has(sessionId)) this.sessionOpened.set(sessionId, opened);
      this.sessionInfo.set(sessionId, { ...this.sessionInfo.get(sessionId), options: cleanOptions(r?.configOptions), modes: cleanModes(r?.modes) });
      // Some agents (e.g. Antigravity `agy acp`) answer `session/load` while historical `session/update`
      // notifications are still flushing on stdout. Wait for replay updates to go quiet before leaving `loading`,
      // so the previous reply can never spill into the next prompt turn.
      await this.drainLoadReplay(sessionId, sawReplay);
    } finally {
      this.loadDrain.delete(sessionId);
      this.loading.delete(sessionId);
    }
  }

  private drainLoadReplay(sessionId: string, sawReplay: boolean): Promise<void> {
    if (!this.alive) return Promise.resolve();
    return new Promise((resolve) => {
      let quietMs = sawReplay ? 250 : 80;
      let timer: ReturnType<typeof setTimeout> | null = null;
      const done = () => {
        if (timer) clearTimeout(timer);
        clearTimeout(cap);
        this.loadDrain.delete(sessionId);
        resolve();
      };
      const bump = () => {
        quietMs = 250;
        if (timer) clearTimeout(timer);
        timer = setTimeout(done, quietMs);
        timer.unref?.();
      };
      const cap = setTimeout(done, 10_000);
      cap.unref?.();
      this.loadDrain.set(sessionId, bump);
      timer = setTimeout(done, quietMs);
      timer.unref?.();
    });
  }

  /** Background tasks currently running in a session. */
  backgroundTasks(sessionId: string): AcpBackgroundTask[] {
    const m = this.activeTools.get(sessionId);
    if (!m) return [];
    const out: AcpBackgroundTask[] = [];
    for (const t of m.values()) {
      if (t.background) out.push({ id: t.id, name: t.name, title: t.title, ...(t.kind ? { kind: t.kind } : {}), startedAt: t.startedAt });
    }
    return out;
  }

  /**
   * Gives up on a session whose stopped prompt hasn't ended. Until it does the session can't be used again, so
   * the late words of that reply never land in the next one; the chat goes on in a new session.
   */
  abandonSession(sessionId: string, prompt: Promise<unknown>) {
    this.stuck.add(sessionId);
    const over = () => void this.stuck.delete(sessionId);
    prompt.then(over, over);
    this.forgetSession(sessionId);
  }

  forgetSession(sessionId: string) {
    this.sessions.delete(sessionId);
    this.sessionOpened.delete(sessionId);
    this.sessionInfo.delete(sessionId);
    this.activeTools.delete(sessionId);
  }

  /** Subscribes to a session's slash commands or mode changing outside a pick (the agent sends them when it likes). */
  onSessionInfo(fn: (sessionId: string, info: AcpSessionInfo) => void): () => void {
    this.infoListeners.add(fn);
    return () => void this.infoListeners.delete(fn);
  }

  /** Subscribes to changes in any session's background tasks. */
  onBackgroundTasks(fn: (sessionId: string, tasks: AcpBackgroundTask[]) => void): () => void {
    this.taskListeners.add(fn);
    return () => void this.taskListeners.delete(fn);
  }

  private notifyTasks(sessionId: string) {
    if (!this.taskListeners.size) return;
    const list = this.backgroundTasks(sessionId);
    for (const fn of this.taskListeners) {
      try {
        fn(sessionId, list);
      } catch {}
    }
  }

  private clearAllTasks() {
    const had: string[] = [];
    for (const [sid, m] of this.activeTools) {
      if ([...m.values()].some((t) => t.background)) had.push(sid);
    }
    this.activeTools.clear();
    for (const sid of had) this.notifyTasks(sid);
  }

  private trackToolUpdate(sessionId: string, u: Extract<AcpUpdate, { sessionUpdate: "tool_call" | "tool_call_update" }>) {
    if (!sessionId) return;
    const id = typeof u.toolCallId === "string" && u.toolCallId ? u.toolCallId : "";
    if (!id) return;
    const st = typeof u.status === "string" ? u.status : "";
    if (st === "in_progress" || st === "pending") {
      let m = this.activeTools.get(sessionId);
      if (!m) {
        m = new Map();
        this.activeTools.set(sessionId, m);
      }
      const prev = m.get(id);
      const rawTitle = u.args?.toolSummary || (u.rawInput as { toolSummary?: string } | undefined)?.toolSummary || u.title || prev?.title || u.name || u.kind || "Background process";
      const title = String(rawTitle).replace(/\s+/g, " ").trim().slice(0, 120) || prev?.title || "Background process";
      const name = String(u.name ?? prev?.name ?? u.kind ?? "tool").slice(0, 60);
      const kind = typeof u.kind === "string" ? u.kind : undefined;
      const outOfTurn = !this.turns.has(sessionId);
      const background = prev ? prev.background || (outOfTurn && st === "in_progress") : outOfTurn && st === "in_progress";
      m.set(id, { id, name, title, ...(kind ? { kind } : prev?.kind ? { kind: prev.kind } : {}), startedAt: prev?.startedAt ?? Date.now(), status: st, background });
      if (background) this.notifyTasks(sessionId);
    } else if (st === "completed" || st === "failed" || st === "cancelled") {
      const m = this.activeTools.get(sessionId);
      const prev = m?.get(id);
      if (!prev) return;
      m!.delete(id);
      if (m!.size === 0) this.activeTools.delete(sessionId);
      if (prev.background) this.notifyTasks(sessionId);
    }
  }

  /** One prompt turn. Updates and permission requests for the session go to `handlers` until it ends (including chained prompt-steers). */
  async prompt(sessionId: string, prompt: unknown[], handlers: AcpTurnHandlers): Promise<{ stopReason: string }> {
    const entry = { handlers, chained: [] as Promise<{ stopReason?: string }>[] };
    this.turns.set(sessionId, entry);
    let settled = false;
    try {
      let cur = this.request<{ stopReason?: string }>("session/prompt", { sessionId, prompt });
      for (;;) {
        const r = await cur;
        const next = entry.chained.shift();
        if (!next) {
          settled = r?.stopReason !== "cancelled";
          return { stopReason: r?.stopReason ?? "end_turn" };
        }
        cur = next;
      }
    } finally {
      if (this.turns.get(sessionId) === entry) {
        this.turns.delete(sessionId);
        this.abortInFlight(sessionId);
        const m = this.activeTools.get(sessionId);
        if (m) {
          let changed = false;
          for (const [id, t] of [...m]) {
            if (settled && t.status === "in_progress") {
              if (!t.background) {
                t.background = true;
                changed = true;
              }
            } else if (!t.background) {
              m.delete(id);
            }
          }
          if (m.size === 0) this.activeTools.delete(sessionId);
          if (changed) this.notifyTasks(sessionId);
        }
      }
    }
  }

  /** Picks a value in one of the session's pickers. Agents refuse while a turn is running. `onPermission` answers
   * what the agent asks before applying the pick (Hermes' warning before a costly model switch). */
  async setOption(sessionId: string, id: string, value: string, onPermission?: (req: AcpPermissionRequest) => Promise<AcpPermissionOutcome>): Promise<AcpSessionInfo> {
    if (id === LEGACY_MODE_ID) {
      await this.request("session/set_mode", { sessionId, modeId: value }, 60_000);
      const info = this.sessionInfo.get(sessionId) ?? { options: [] };
      if (info.modes) info.modes = { ...info.modes, current: value };
      this.sessionInfo.set(sessionId, info);
      return info;
    }
    if (onPermission) this.picking.set(sessionId, onPermission);
    let r: { configOptions?: unknown } | null;
    try {
      r = await this.request<{ configOptions?: unknown } | null>("session/set_config_option", { sessionId, configId: id, value }, 60_000);
    } finally {
      if (onPermission && this.picking.get(sessionId) === onPermission) this.picking.delete(sessionId);
    }
    const info = this.sessionInfo.get(sessionId) ?? { options: [] };
    const next = cleanOptions(r?.configOptions);
    // An agent that answers with no list keeps its list; only the pick moved.
    info.options = next.length ? next : info.options.map((o) => (o.id === id ? { ...o, currentValue: value } : o));
    this.sessionInfo.set(sessionId, info);
    return info;
  }

  /** True when words can reach this session's running turn (Hermes `/steer`, ACP `_session/steering` for Claude Code/Codex, or Antigravity concurrent `session/prompt`). */
  canSteer(sessionId: string): boolean {
    return this.turns.has(sessionId) && (!!this.sessionInfo.get(sessionId)?.commands?.includes("steer") || this.metaSteer || this.promptSteer);
  }

  /**
   * Hands the user's words to the turn that's running: through `/steer` when the agent advertises that
   * command (Hermes), through `_session/steering` when the agent advertises `_meta.steering.supported`
   * (Claude Code, Codex), or through a second concurrent `session/prompt` (Antigravity `agy acp`).
   */
  async steer(sessionId: string, text: string): Promise<boolean> {
    if (!this.canSteer(sessionId)) return false;
    const hasSlashSteer = !!this.sessionInfo.get(sessionId)?.commands?.includes("steer");
    if (!hasSlashSteer && this.metaSteer) {
      try {
        const r = await this.request<{ outcome?: string }>(
          "_session/steering",
          { sessionId, prompt: [{ type: "text", text }], _meta: { steering: { idleBehavior: "promptRequired" } } },
          30_000,
        );
        return r?.outcome === "injected" || r?.outcome === "startedNewTurn";
      } catch {
        return false;
      }
    }
    if (!hasSlashSteer && this.promptSteer) {
      const turn = this.turns.get(sessionId);
      if (!turn) return false;
      const next = this.request<{ stopReason?: string }>("session/prompt", { sessionId, prompt: [{ type: "text", text }] });
      let rejected = false;
      next.catch(() => {
        rejected = true;
      });
      turn.chained.push(next);
      // Give the agent a short beat to reject immediately (e.g. while waiting on a permission request).
      const early = await Promise.race([
        next.then(() => "ok" as const, () => "err" as const),
        new Promise<"pending">((r) => setTimeout(() => r("pending"), 150)),
      ]);
      if (early === "err" || rejected) {
        const idx = turn.chained.indexOf(next);
        if (idx >= 0) turn.chained.splice(idx, 1);
        return false;
      }
      return true;
    }
    const st = this.steering.get(sessionId) ?? { n: 0, said: "" };
    st.n++;
    this.steering.set(sessionId, st);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      if (--st.n <= 0) this.steering.delete(sessionId);
    };
    try {
      // A second session/prompt while the first runs; release runs synchronously on the response so follow-up
      // chunks in the same stdout buffer aren't swallowed as part of the steer receipt.
      await this.request("session/prompt", { sessionId, prompt: [{ type: "text", text: `/steer ${text}` }] }, 30_000, release);
      // Its answer quotes the words back, so only how the answer opens says whether it took them.
      return !/^\s*(no active turn|⚠|usage:)/i.test(st.said);
    } catch {
      return false;
    } finally {
      release();
    }
  }

  cancel(sessionId: string) {
    this.notify("session/cancel", { sessionId });
  }

  private abortInFlight(sessionId?: string) {
    if (sessionId === undefined) {
      for (const entry of this.inFlight.values()) entry.ctl.abort();
      this.inFlight.clear();
      return;
    }
    for (const [id, entry] of this.inFlight) {
      if (entry.sessionId === sessionId) {
        entry.ctl.abort();
        this.inFlight.delete(id);
      }
    }
  }

  private rejectPending(why: string) {
    for (const p of this.pending.values()) {
      p.onSettle?.();
      p.reject(new AcpError(why));
    }
    this.pending.clear();
  }

  /** Stops the agent and everything it started. */
  close() {
    const child = this.child;
    this.child = null;
    this.started = null;
    this.buf = "";
    this.abortInFlight();
    this.rejectPending(`${this.def.name} stopped`);
    this.sessions.clear();
    this.sessionOpened.clear();
    this.sessionInfo.clear();
    this.clearAllTasks();
    untrack(this);
    if (!child || child.exitCode !== null || child.signalCode !== null) return;
    try {
      child.stdin?.end();
    } catch {}
    killGroup(child, "SIGTERM");
    const t = setTimeout(() => {
      if (child.exitCode === null && child.signalCode === null) killGroup(child, "SIGKILL");
    }, 3000);
    t.unref?.();
  }
}

// ------------------------------------------------------------- one pool per collection

export class AcpPool {
  private conns = new Map<string, { key: string; conn: AcpConnection }>();
  private taskListeners = new Set<(agentId: string, sessionId: string, tasks: AcpBackgroundTask[]) => void>();
  private infoListeners = new Set<(agentId: string, sessionId: string, info: AcpSessionInfo) => void>();

  /** Subscribes to slash-command and mode updates across every connection in this pool. */
  onSessionInfo(fn: (agentId: string, sessionId: string, info: AcpSessionInfo) => void): () => void {
    this.infoListeners.add(fn);
    return () => void this.infoListeners.delete(fn);
  }

  /** Subscribes to background task updates across every connection in this pool. */
  onBackgroundTasks(fn: (agentId: string, sessionId: string, tasks: AcpBackgroundTask[]) => void): () => void {
    this.taskListeners.add(fn);
    return () => void this.taskListeners.delete(fn);
  }

  /** Background tasks currently running for an agent's session, without starting the agent. */
  backgroundTasks(agentId: string, sessionId: string): AcpBackgroundTask[] {
    return this.peek(agentId)?.backgroundTasks(sessionId) ?? [];
  }

  /** When a running agent first opened a session, or null when it isn't running or hasn't opened it. */
  sessionOpened(agentId: string, sessionId: string): number | null {
    return this.peek(agentId)?.sessionOpened.get(sessionId) ?? null;
  }

  /** The running connection for an agent, started if needed; restarted when its definition changed. */
  get(def: AcpAgentDef): AcpConnection {
    const key = JSON.stringify([def.command, def.args, def.env ?? {}, def.cwd ?? ""]);
    const have = this.conns.get(def.id);
    if (have && have.key === key && (have.conn.alive || !have.conn.info)) {
      (have.conn as { def: AcpAgentDef }).def = def;
      return have.conn;
    }
    have?.conn.close();
    const conn = new AcpConnection(def);
    conn.onSessionInfo((sessionId, info) => {
      for (const fn of this.infoListeners) {
        try {
          fn(def.id, sessionId, info);
        } catch {}
      }
    });
    conn.onBackgroundTasks((sessionId, tasks) => {
      for (const fn of this.taskListeners) {
        try {
          fn(def.id, sessionId, tasks);
        } catch {}
      }
    });
    this.conns.set(def.id, { key, conn });
    return conn;
  }

  /** The connection for an agent if it's running; nothing is started. */
  peek(id: string): AcpConnection | null {
    const c = this.conns.get(id)?.conn;
    return c?.alive ? c : null;
  }

  /** What an agent told us about itself, once it has started. */
  info(id: string): AcpInit | null {
    return this.conns.get(id)?.conn.info ?? null;
  }

  /** Stops one agent; the next use starts it again. */
  forget(id: string) {
    this.conns.get(id)?.conn.close();
    this.conns.delete(id);
  }

  closeAll() {
    for (const { conn } of this.conns.values()) conn.close();
    this.conns.clear();
  }
}
