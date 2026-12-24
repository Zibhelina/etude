// A chat's session with an external agent and its pickers: model, mode, effort, slash commands, and which program
// the agent runs in.
import { statSync } from "node:fs";
import type { AcpAgentDef } from "./acp-agents.ts";
import type { AcpConnection, AcpPool } from "./acp.ts";
import type { AcpCommand, AcpConfigOption, AcpInit } from "./acp-types.ts";
import { sessionOptionsOf } from "./agent-acp-turn.ts";
import { MODEL_COMMANDS, withClear } from "./agent-commands.ts";
import { permissionText } from "./agent-labels.ts";
import type { AgentProfile } from "./agent-profiles.ts";
import type { AgentSetup } from "./agent-setup.ts";
import type { AgentStorage, SessionRow } from "./agent-storage.ts";
import { AgentError, type AgentPermission, type ChatControls, type Conversation } from "./agent-types.ts";
import type { AgentEffort } from "./ai.ts";
import type { Etude } from "./engine.ts";

/** Modes that let an external agent act without asking (Claude Code's bypassPermissions/dontAsk, Codex full-auto/full-access). */
const UNASKED_MODE = /bypass|yolo|full[-_ ]?access|full[-_ ]?auto|dont[-_ ]?ask|dangerous/i;

export const EFFORTS: AgentEffort[] = ["default", "minimal", "low", "medium", "high"];

export interface OpenSession {
  conn: AcpConnection;
  init: AcpInit;
  sessionId: string;
  /** True when the agent knows nothing of the chat yet. */
  fresh: boolean;
  /** The chat's own folder, when it has one. */
  customCwd?: string;
}

interface ControlsHost {
  etude: Etude;
  store: Pick<AgentStorage, "kv" | "setKv" | "session" | "lastUsage" | "conversationModel" | "setConversationModel">;
  setup: AgentSetup;
  conversationMeta(id: string): Conversation;
  agentName(def: AcpAgentDef): string;
  permission(): AgentPermission;
  assertEnabled(): void;
  isBusy(convId: string): boolean;
  /** Chats with a reply being written or about to start. */
  activeConversations(): Set<string>;
  pool(): Promise<AcpPool>;
  /** The agent's connection when it is already running. */
  peek(agentId: string): AcpConnection | null;
  openSession(def: AcpAgentDef, convId: string): Promise<{ conn: AcpConnection; sessionId: string }>;
}

export class AgentControls {
  private readonly host: ControlsHost;
  private readonly etude: Etude;
  private readonly setup: AgentSetup;
  /** Sessions opened to read an agent's pickers before any chat needed one; the next new chat with that agent and cwd takes it. */
  private spare = new Map<string, { sessionId: string; cwd: string }>();
  /** In-flight warm session opens keyed by connection + cwd so concurrent controls requests never spawn duplicate ACP sessions. */
  private warming = new WeakMap<AcpConnection, Map<string, Promise<string>>>();

  constructor(host: ControlsHost) {
    this.host = host;
    this.etude = host.etude;
    this.setup = host.setup;
  }

  /** A session for a chat with this agent (`saved` reads what the chat had, once the agent runs): the one still open, reloaded, a waiting one, or a new one. */
  async open(def: AcpAgentDef, saved: () => SessionRow, signal?: AbortSignal): Promise<OpenSession> {
    const { agentCwd, etudeMcpServer } = await import("./acp.ts");
    const pool = await this.host.pool();
    signal?.throwIfAborted();
    const conn = pool.get(def);
    this.host.assertEnabled();
    const init = await conn.start();
    signal?.throwIfAborted();
    this.host.assertEnabled();
    const mcp = [etudeMcpServer(this.etude.path, this.etude.home)];
    const row = saved();
    const customCwd = typeof row.cwd === "string" && row.cwd.trim() ? agentCwd({ cwd: row.cwd }) : undefined;
    if (customCwd) {
      let isDir = false;
      try {
        isDir = statSync(customCwd).isDirectory();
      } catch {}
      if (!isDir) throw new AgentError(`this chat's folder (${row.cwd}) doesn't exist on this computer anymore; pick another folder`);
    }
    const cwd = customCwd ?? agentCwd(def);
    if (row.acp_agent === def.id && row.acp_session) {
      if (conn.sessions.has(row.acp_session)) return { conn, init, sessionId: row.acp_session, fresh: false, customCwd };
      if (init.agentCapabilities?.loadSession) {
        try {
          await conn.loadSession(row.acp_session, cwd, mcp);
          return { conn, init, sessionId: row.acp_session, fresh: false, customCwd };
        } catch {}
      }
    }
    let sessionId = this.takeSpare(def.id, cwd, conn);
    if (!sessionId) {
      signal?.throwIfAborted();
      this.host.assertEnabled();
      sessionId = await conn.newSession(cwd, mcp);
    }
    return { conn, init, sessionId, fresh: true, customCwd };
  }

  /** The waiting session for this agent and folder, if it is still open. The caller owns it from here. */
  private takeSpare(agentId: string, cwd: string, conn: AcpConnection): string | undefined {
    const waiting = this.spare.get(agentId);
    if (!waiting || waiting.cwd !== cwd || !conn.sessions.has(waiting.sessionId)) return undefined;
    this.spare.delete(agentId);
    return waiting.sessionId;
  }

  forgetSpare(agentId: string, sessionId: string) {
    if (this.spare.get(agentId)?.sessionId === sessionId) this.spare.delete(agentId);
  }

  /**
   * The pickers for a chat (or, with no chat yet, for a profile). For an external agent: its open session's,
   * else what the agent offered last time; `warm` starts the agent to ask when nothing is known. For a model:
   * the reasoning effort (the model has its own picker).
   */
  async controls(convId: string | null, profileId?: string | null, warm = false, harness?: string | null): Promise<ChatControls> {
    if (warm) this.host.assertEnabled();
    const c = await this.agentControls(convId, profileId, warm, harness);
    const conv = convId ? this.host.conversationMeta(convId) : null;
    const profile = this.setup.profileOf(conv ? conv.profile : (profileId ?? undefined));
    if (profile.brain.kind !== "external") return c;
    const h = this.setup.harnessControl(profile, this.setup.chatAgent(profile, conv, harness));
    return h ? { ...c, controls: [h, ...c.controls] } : c;
  }

  private async agentControls(convId: string | null, profileId?: string | null, warm = false, harness?: string | null): Promise<ChatControls> {
    const conv = convId ? this.host.conversationMeta(convId) : null;
    const profile = this.setup.profileOf(conv ? conv.profile : (profileId ?? undefined));
    const last = convId ? this.host.store.lastUsage(convId) : undefined;
    if (profile.brain.kind !== "external") {
      const value = profile.brain.effort ?? this.etude.settings().ai.agent?.effort ?? "low";
      return { controls: [{ id: "effort", name: "Reasoning effort", category: "thought_level", currentValue: value, options: EFFORTS.map((e) => ({ value: e, name: e })) }], ...(last ? { usage: last } : {}), live: false, commands: MODEL_COMMANDS };
    }
    const agentId = this.setup.chatAgent(profile, conv, harness);
    const def = this.setup.agentDefs().find((a) => a.id === agentId);
    if (!def) return { controls: [], live: false };
    const row = convId ? this.host.store.session(convId) : undefined;
    const conn = this.host.peek(def.id);
    if (conn && row?.acp_agent === def.id && row.acp_session && conn.sessions.has(row.acp_session)) {
      const c = this.controlsOf(conn, row.acp_session, def);
      return { ...c, usage: c.usage ?? last };
    }
    let kept: AcpConfigOption[] = [];
    try {
      kept = JSON.parse(this.host.store.kv(`acp-controls:${def.id}`) ?? "[]");
    } catch {}
    if (!kept.length && warm) {
      const { acpAvailable, agentCwd, etudeMcpServer } = await import("./acp.ts");
      if (acpAvailable()) {
        const c: AcpConnection = (await this.host.pool()).get(def);
        this.host.assertEnabled();
        await c.start();
        const warmCwd = typeof row?.cwd === "string" && row.cwd.trim() ? agentCwd({ cwd: row.cwd }) : agentCwd(def);
        const inflight = this.warming.get(c)?.get(warmCwd);
        let sid: string | undefined;
        if (inflight) {
          sid = await inflight;
        } else {
          const waiting = this.spare.get(def.id);
          sid = waiting && waiting.cwd === warmCwd && c.sessions.has(waiting.sessionId) ? waiting.sessionId : undefined;
        }
        if (!sid) {
          let pending = this.warming.get(c);
          if (!pending) {
            pending = new Map();
            this.warming.set(c, pending);
          }
          let opening = pending.get(warmCwd);
          if (!opening) {
            opening = (async () => {
              this.host.assertEnabled();
              const opened = await c.newSession(warmCwd, [etudeMcpServer(this.etude.path, this.etude.home)]);
              this.spare.set(def.id, { sessionId: opened, cwd: warmCwd });
              // Agents list their slash commands just after the session opens (Claude Code, Hermes): wait a moment for them.
              for (let i = 0; i < 30 && !c.sessionInfo.get(opened)?.commandList; i++) await new Promise((r) => setTimeout(r, 100));
              return opened;
            })().finally(() => {
              if (pending.get(warmCwd) === opening) pending.delete(warmCwd);
            });
            pending.set(warmCwd, opening);
          }
          sid = await opening;
        }
        kept = sessionOptionsOf(c.sessionInfo.get(sid));
        this.rememberControls(def, kept);
      }
    }
    const commands = withClear(this.keptCommands(def));
    return { controls: this.safeOptions(kept), ...(last ? { usage: last } : {}), live: false, ...(commands.length ? { commands } : {}) };
  }

  /**
   * Asks again what a chat (or a profile) can pick. An external agent reads its model list when it starts, so it's
   * started anew; that waits until none of its chats is writing a reply, since they all share the one process.
   */
  async refreshControls(convId: string | null, profileId?: string | null, harness?: string | null): Promise<ChatControls> {
    this.host.assertEnabled();
    const conv = convId ? this.host.conversationMeta(convId) : null;
    const profile = this.setup.profileOf(conv ? conv.profile : (profileId ?? undefined));
    if (profile.brain.kind !== "external") return this.controls(convId, profileId, false, harness);
    const agentId = this.setup.chatAgent(profile, conv, harness);
    const def = this.setup.agentDefs().find((a) => a.id === agentId);
    if (!def) throw new AgentError(`${profile.name}'s agent isn't set up on this computer`, 404);
    const activeConvIds = this.host.activeConversations();
    const busy = (convId ? this.host.isBusy(convId) : false) || [...activeConvIds].some((cid) => {
      try {
        const tc = this.host.conversationMeta(cid);
        const p = this.setup.profileOf(tc.profile);
        return p.brain.kind === "external" && this.setup.chatAgent(p, tc) === def.id;
      } catch {
        return true; // can't tell whose it is: don't cut it
      }
    });
    if (busy) throw new AgentError(`${this.host.agentName(def)} is writing a reply (here or in another chat); reload when it ends`, 409);
    (await this.host.pool()).forget(def.id);
    this.spare.delete(def.id);
    this.host.store.setKv(`acp-controls:${def.id}`, "[]");
    if (!convId) return this.controls(null, profile.id, true, harness);
    const { conn, sessionId } = await this.host.openSession(def, convId);
    this.rememberControls(def, sessionOptionsOf(conn.sessionInfo.get(sessionId)));
    return this.withHarness(profile, conv ?? { model: null }, this.controlsOf(conn, sessionId, def), convId);
  }

  /** Picks a value in one of a chat's pickers, opening its session with the agent when it isn't open. When the agent
   * asks first (Hermes before a model switch that re-reads a large context at the new model's price), the pick fails
   * with code "confirm_pick" and the agent's warning; `confirmed` sends it again, answering yes. */
  async setControl(convId: string, id: string, value: string, confirmed = false): Promise<ChatControls> {
    this.host.assertEnabled();
    const conv = this.host.conversationMeta(convId);
    if (this.host.isBusy(convId)) throw new AgentError("wait for the reply to finish, then change it", 409);
    const profile = this.setup.profileOf(conv.profile);
    if (profile.brain.kind !== "external") throw new AgentError("this chat's model is picked in the model menu", 400);
    if (id === "harness") {
      // Another harness for the same someone: the chat keeps its messages and the next one opens a session there.
      if (value !== profile.brain.agent && !this.setup.harnessesHere(profile).some((h) => h.agent === value)) throw new AgentError(`"${value}" isn't one of ${profile.name}'s harnesses here`, 400);
      this.host.store.setConversationModel(convId, `agent:${value}`);
      return this.controls(convId, null, true);
    }
    const agentId = this.setup.chatAgent(profile, conv);
    const def = this.setup.agentDefs().find((a) => a.id === agentId);
    if (!def) throw new AgentError(`${profile.name}'s agent isn't set up on this computer`, 404);
    const { conn, sessionId } = await this.host.openSession(def, convId);
    const rawOptions = sessionOptionsOf(conn.sessionInfo.get(sessionId));
    const opt = this.safeOptions(rawOptions).find((o) => o.id === id);
    if (!opt) throw new AgentError(`${this.host.agentName(def)} has no "${id}" to pick`, 404);
    if (!opt.options.some((o) => o.value === value)) {
      const rawChoice = rawOptions.find((o) => o.id === id)?.options.find((o) => o.value === value);
      const unasked = opt.category === "mode" && UNASKED_MODE.test(rawChoice ? `${rawChoice.value} ${rawChoice.name}` : value);
      throw new AgentError(unasked ? `"${value}" lets ${this.host.agentName(def)} act without asking; set Ask's permissions to Allow everything first` : `"${value}" isn't one of ${opt.name.toLowerCase()}'s choices`, 400);
    }
    let warning: string | null = null;
    this.host.assertEnabled();
    try {
      await conn.setOption(sessionId, id, value, async (req) => {
        const options = req.options ?? [];
        const yes = options.find((o) => o.kind === "allow_once") ?? options.find((o) => String(o.kind).startsWith("allow"));
        const no = options.find((o) => o.kind === "reject_once") ?? options.find((o) => String(o.kind).startsWith("reject"));
        if (confirmed && yes) return { outcome: "selected", optionId: yes.optionId };
        warning = permissionText(req) || `${this.host.agentName(def)} asks before making this change.`;
        return no ? { outcome: "selected", optionId: no.optionId } : { outcome: "cancelled" };
      });
    } catch (e) {
      if (warning !== null) {
        const err = new AgentError(warning, 409);
        err.code = "confirm_pick";
        throw err;
      }
      throw new AgentError((e as Error).message, 409);
    }
    this.rememberControls(def, sessionOptionsOf(conn.sessionInfo.get(sessionId)));
    return this.withHarness(profile, conv ?? { model: null }, this.controlsOf(conn, sessionId, def), convId);
  }

  controlsOf(conn: AcpConnection, sessionId: string, def: AcpAgentDef): ChatControls {
    const info = conn.sessionInfo.get(sessionId);
    const commands = withClear(info?.commandList?.length ? info.commandList : this.keptCommands(def));
    return { controls: this.safeOptions(sessionOptionsOf(info)), ...(info?.usage ? { usage: info.usage } : {}), live: true, ...(commands.length ? { commands } : {}) };
  }

  /**
   * An agent's mode picker without the modes that act without asking (Claude Code's bypassPermissions, Codex's full
   * access), unless Ask's permission is Allow everything: under the other levels the person wants to be asked. The
   * current mode stays listed, whatever it is.
   */
  safeOptions(options: AcpConfigOption[]): AcpConfigOption[] {
    if (this.host.permission() === "allow") return options;
    return options.map((o) => (o.category !== "mode" ? o : { ...o, options: o.options.filter((x) => x.value === o.currentValue || !UNASKED_MODE.test(`${x.value} ${x.name}`)) }));
  }

  /** The names of the commands an agent offers in a chat: its open session's, else the ones it listed last time. */
  agentCommands(def: AcpAgentDef, convId: string): string[] {
    const row = this.host.store.session(convId);
    const live = row.acp_agent === def.id && row.acp_session ? this.host.peek(def.id)?.sessionInfo.get(row.acp_session)?.commands : undefined;
    return live ?? this.keptCommands(def).map((c) => c.name);
  }

  /** The slash commands an agent listed last time, so a chat that hasn't started offers them at once. */
  keptCommands(def: AcpAgentDef): AcpCommand[] {
    try {
      const j = JSON.parse(this.host.store.kv(`acp-commands:${def.id}`) ?? "[]");
      return Array.isArray(j) ? j : [];
    } catch {
      return [];
    }
  }

  /** What an agent offers is kept, so a chat that hasn't started shows its pickers at once. */
  rememberControls(def: AcpAgentDef, options: AcpConfigOption[]) {
    if (options.length) this.host.store.setKv(`acp-controls:${def.id}`, JSON.stringify(options));
  }

  /** A chat's pickers with the harness picker first, when its profile has more than one harness here. */
  withHarness(profile: AgentProfile, conv: { model: string | null }, c: ChatControls, convId: string): ChatControls {
    const fresh = this.host.store.conversationModel(convId);
    const h = this.setup.harnessControl(profile, this.setup.chatAgent(profile, fresh ?? conv));
    return h ? { ...c, controls: [h, ...c.controls] } : c;
  }
}
