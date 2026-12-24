// The in-app agent: a chat that can run any Etude command in-process, with confirmation for
// destructive commands, a snapshot before the first write of each turn, and undo.
// Conversations are stored in the collection (agent_* tables); undo leaves those tables alone,
// so restoring a snapshot never rewinds the chat itself.
export { ensureAgentSchema, ensureAgentTables } from "./agent-schema.ts";
import { existsSync, readdirSync, readFileSync, rmSync, statSync } from "node:fs";
import { basename, delimiter, dirname, extname, join, resolve } from "node:path";
import { homedir } from "node:os";
import { randomUUID } from "node:crypto";
import { aiProviderId, aiProviderName, DEFAULT_ETUDE_AI_CHAT_MODEL, type AgentEffort, type ChatProvider } from "./ai.ts";
import { isLocalUrl } from "./ai-providers.ts";
import { AgentAttachments, publicMeta } from "./agent-attachments.ts";
import { AgentStorage } from "./agent-storage.ts";
import { AgentModels } from "./agent-models.ts";
import { runAcpTurn, sessionOptionsOf } from "./agent-acp-turn.ts";
import { modelMessage, runModelTurn, savedExchanges, type ModelTurn } from "./agent-model-turn.ts";
import { executeTool, isReadOnly } from "./agent-tool-runner.ts";
import { validateQuestionResponse } from "./agent-questions.ts";
import type { Turn, TurnContext } from "./agent-turn.ts";
export { AGENT_MAX_ATTACHMENT_BYTES, attachmentKind, copyAttachment } from "./agent-attachments.ts";
export { AGENT_MAX_TOOL_CALLS } from "./agent-model-turn.ts";
export { AGENT_DENY, helpText } from "./agent-command-adapter.ts";
import { localDayKey } from "./calendar-time.ts";
import { AgentTasks } from "./agent-tasks.ts";
import { AgentContext, marketThemes, waitForTitle } from "./agent-context.ts";
import { llmTurn, type LlmMessage, type ToolCall } from "./agent-llm.ts";
import type { Etude } from "./engine.ts";
import { acpAvailable, detectLocalAgents, type AcpAgentDef, type LocalAgentDiscovery } from "./acp-agents.ts";
import { harnessesOf, HERMES_PROFILE, viaOf, type AgentProfile, type ExternalVia } from "./agent-profiles.ts";
import type { AcpCommand, AcpConfigOption, AcpConnection, AcpPool } from "./acp.ts";
import { keepShown, localPath, showGuide, shownRefs, SHOW_MIME } from "./agent-show.ts";
import { tutorPromptText } from "./skills.ts";
import {
  AgentError,
  AGENT_PERMISSIONS,
  type AgentEvent,
  type AgentItem,
  type AgentMessage,
  type AgentPermission,
  type AssistantContent,
  type AttachmentMeta,
  type BackgroundTask,
  type ChatControls,
  type ContextUse,
  type Conversation,
  type LookResult,
  type ModelGroup,
  type ScreenView,
  type SendInput,
  type SideOrigin,
} from "./agent-types.ts";
export { AgentError, AGENT_PERMISSIONS } from "./agent-types.ts";
export type {
  AgentEvent,
  AgentItem,
  AgentMessage,
  AgentPermission,
  AssistantContent,
  AttachmentMeta,
  BackgroundTask,
  ChatCommand,
  ChatControls,
  ContextUse,
  Conversation,
  FileDiff,
  LookResult,
  ModelChoice,
  ModelGroup,
  PlanEntry,
  QuestionField,
  QuestionOption,
  QuestionPrompt,
  QuestionResponse,
  QuestionValue,
  ScreenView,
  SendInput,
  SideOrigin,
  UserContent,
} from "./agent-types.ts";
import { permissionText, sideNote, transcriptLines } from "./agent-labels.ts";
export { acpDangerous, changeLabel, cleanView, commandLine, consequence, packDeck } from "./agent-labels.ts";
import { changedSinceSnapshot, createSnapshot, restoreSnapshot, snapshotBlockReason } from "./agent-snapshots.ts";
import { MODEL_COMMANDS, withClear } from "./agent-commands.ts";
export { btwQuestion } from "./agent-commands.ts";
import { AGENT_COMPACT_AT, COMPACT_KEEP, historySize, sideChatContext } from "./agent-history.ts";
export { AGENT_COMPACT_AT, sanitizeLlmHistory } from "./agent-history.ts";
export { cleanPlan, diffsOf } from "./agent-steps.ts";

/** Modes that let an external agent act without asking (Claude Code's bypassPermissions/dontAsk, Codex full-auto/full-access). */
const UNASKED_MODE = /bypass|yolo|full[-_ ]?access|full[-_ ]?auto|dont[-_ ]?ask|dangerous/i;
/** How long the app gets to answer a look before the tool gives up. */
const LOOK_TIMEOUT_MS = 12_000;

/** Check PATH or an explicit path without launching the program. */
function hasBin(cmd: string, path = process.env.PATH ?? "", cwd = homedir()): boolean {
  const dirs = /[\\/]/.test(cmd) ? [cwd] : path.split(delimiter).filter(Boolean);
  const exe = process.platform === "win32" ? [`${cmd}.exe`, `${cmd}.cmd`, cmd] : [cmd];
  return dirs.some((dir) => exe.some((x) => {
    try {
      const file = resolve(cwd, dir, x);
      if (!statSync(file).isFile()) return false;
      if (process.platform !== "win32") {
        const fs = process.getBuiltinModule("node:fs");
        fs.accessSync(file, fs.constants.X_OK);
      }
      return true;
    } catch {
      return false;
    }
  }));
}

/** What a turn has said so far (text and thought deltas run together) and who's listening. Kept a minute after `done`. */
interface TurnStream {
  log: AgentEvent[];
  subs: Set<(e: AgentEvent) => void>;
  endSubs: Set<() => void>;
  over: boolean;
}

const agents = new WeakMap<Etude, Agent>();

export function agentFor(etude: Etude): Agent {
  let a = agents.get(etude);
  if (!a) {
    a = new Agent(etude);
    agents.set(etude, a);
  }
  return a;
}

const EFFORTS: AgentEffort[] = ["default", "minimal", "low", "medium", "high"];

export class Agent {
  readonly etude: Etude;
  readonly store: AgentStorage;
  private readonly catalog: AgentModels;
  private readonly files: AgentAttachments;
  private readonly context: AgentContext;
  readonly snapshotDir: string;
  readonly attachmentDir: string;
  private turns = new Map<string, Turn>();
  /** Conversations currently preparing a turn (before `turns.set`), so concurrent `send()` calls can't race. */
  private starting = new Set<string>();
  /** Every running turn's events so far, so a window that reloads mid-reply can pick it up again. */
  private streams = new Map<string, TurnStream>();
  private acp: AcpPool | null = null;
  private acpLoading: Promise<AcpPool> | null = null;
  private readonly tasks: AgentTasks;
  /** For tests: replaces OpenRouter's model list URL. */
  openRouterModelsUrl = "https://openrouter.ai/api/v1/models";

  constructor(etude: Etude) {
    this.etude = etude;
    this.store = new AgentStorage(etude.db);
    this.snapshotDir = join(etude.home, "agent-snapshots");
    this.attachmentDir = join(etude.home, "agent-attachments");
    this.catalog = new AgentModels(this);
    this.files = new AgentAttachments(this);
    this.context = new AgentContext(etude, this.store, this.files, (provider) => this.assertCanSend(provider));
    this.tasks = new AgentTasks({ store: this.store, pool: () => this.acp, agentDefs: () => this.agentDefs() });
    etude.onClose(() => {
      this.tasks.close();
      this.cutTurns();
    });
  }

  async readyTasks(): Promise<void> {
    await this.tasks.readyTasks();
  }

  private get hermesTasksMod() {
    return this.tasks.hermesTasksMod;
  }

  private get claudeTasksMod() {
    return this.tasks.claudeTasksMod;
  }

  /** Saves every running turn's reply so far, marked as cut short. The turns themselves end with the process. */
  cutTurns(): number {
    let n = 0;
    for (const t of [...this.turns.values()]) {
      try {
        t.cut?.();
        n++;
      } catch {}
    }
    return n;
  }

  // ------------------------------------------------------------ conversations

  /** Expands `~` and checks that `raw` is an existing directory on this computer; returns the resolved path. */
  checkCwd(raw: string): string {
    if (!acpAvailable()) throw new AgentError("working folders are only available in the desktop app or with a local Etude server", 409);
    const trimmed = String(raw ?? "").trim();
    if (!trimmed) throw new AgentError("folder path is empty");
    const expanded = trimmed === "~" ? homedir() : /^~[\\/]/.test(trimmed) ? join(homedir(), trimmed.slice(2)) : resolve(trimmed);
    let isDir = false;
    try {
      isDir = statSync(expanded).isDirectory();
    } catch {}
    if (!isDir) throw new AgentError(`"${trimmed}" is not an existing folder on this computer`);
    return expanded;
  }

  /** Sets or clears a conversation's working folder; resets any open ACP session so the next turn starts there. */
  setConversationCwd(id: string, cwd: string | null): Conversation {
    const conv = this.conversationMeta(id);
    if (this.isBusy(id)) throw new AgentError("wait for the reply to finish, then change the folder", 409);
    const profile = this.profileOf(conv.profile);
    if (profile.brain.kind !== "external") throw new AgentError("only external agents have a working folder", 400);
    const next = cwd && cwd.trim() ? this.checkCwd(cwd) : null;
    return (conv.cwd ?? null) === next ? conv : this.store.setCwd(id, next);
  }

  pinConversation(id: string, pinned: boolean): Conversation {
    return this.store.pinConversation(id, pinned);
  }

  searchConversations(q: string, limit = 40): { id: string; snippet: string; role: "title" | "user" | "assistant" }[] {
    return this.store.searchConversations(q, limit);
  }

  listConversations(): Conversation[] {
    return this.store.listConversations();
  }

  hasConversation(id: string): boolean {
    return this.store.hasConversation(id);
  }

  conversationMeta(id: string): Conversation {
    return this.store.conversationMeta(id);
  }

  conversation(id: string): Conversation & { messages: AgentMessage[] } {
    return this.store.conversation(id);
  }

  compactConversation(id: string) {
    return this.store.compactConversation(id);
  }

  messageWork(convId: string, messageId: number, created?: string) {
    return this.store.messageWork(convId, messageId, created);
  }


  /**
   * A side chat (/btw) beside `parentId`: same profile, model and folder, and its first message carries the main chat
   * as it is now (its messages, and the reply being written, if any). The main chat isn't touched.
   */
  openSideChat(parentId: string): Conversation {
    this.assertEnabled();
    const parent = this.conversationMeta(parentId);
    const side = this.createConversation(parent.model, parent.profile, parent.cwd ?? null);
    const origin: SideOrigin = { from: parent.id, title: parent.title, context: this.sideContext(parent.id) };
    this.store.setKv(`btw:${side.id}`, JSON.stringify(origin));
    return side;
  }

  /** The main chat as text for a side chat: what was said (since any /clear or /compact), and what the reply being written has done so far. */
  private sideContext(convId: string): string {
    const who = this.profileOf(this.conversationMeta(convId).profile).name || "Assistant";
    const lines = transcriptLines(this.context.history(convId), who, 40_000);
    const turn = [...this.turns.values()].find((t) => t.conversationId === convId);
    return sideChatContext(lines, who, turn);
  }

  /**
   * A new chat with a profile (default: the default one). A model brain starts on `model`, else the profile's
   * own model, else the default; an external brain keeps `agent:<id>` as its model, for lists.
   */
  createConversation(model?: string | null, profileId?: string | null, cwd?: string | null): Conversation {
    const profile = profileId ? this.etude.agentProfile(profileId) : this.profileOf(null);
    let cleanCwd: string | null = null;
    if (cwd && cwd.trim()) {
      if (profile.brain.kind !== "external") throw new AgentError("only external agents have a working folder", 400);
      cleanCwd = this.checkCwd(cwd);
    }
    const ref = profile.brain.kind === "external" ? `agent:${profile.brain.agent}` : (model && !model.startsWith("agent:") ? model : null) ?? profile.brain.model ?? this.defaultChatModel();
    return this.store.createConversation(ref, profile.id, cleanCwd);
  }

  /** The harnesses an external profile can run in that are set up on this device; empty when there's no choice. */
  private harnessesHere(profile: AgentProfile): { agent: string; name: string }[] {
    const ids = new Set(this.agentDefs().map((a) => a.id));
    const hs = harnessesOf(profile.brain).filter((h) => ids.has(h.agent));
    return hs.length > 1 ? hs : [];
  }

  /**
   * The agent an external profile's chat runs in: the harness the chat picked (kept as its model, `agent:<id>`),
   * when the profile still lists it, else the profile's own. `pick` is a harness asked for with this message.
   */
  private chatAgent(profile: AgentProfile, conv?: { model: string | null } | null, pick?: string | null): string {
    const brain = profile.brain;
    if (brain.kind !== "external") throw new AgentError(`${profile.name} has no external agent`, 400);
    const ok = (id: string | null | undefined) => !!id && (id === brain.agent || this.harnessesHere(profile).some((h) => h.agent === id));
    if (ok(pick)) return pick!;
    const held = conv?.model?.startsWith("agent:") ? conv.model.slice(6) : null;
    return ok(held) ? held! : brain.agent;
  }

  /** The harness picker a chat shows when its profile can run in more than one program. */
  private harnessControl(profile: AgentProfile, current: string): AcpConfigOption | null {
    const hs = this.harnessesHere(profile);
    if (!hs.length) return null;
    return { id: "harness", name: "Harness", category: "harness", currentValue: current, options: hs.map((h) => ({ value: h.agent, name: h.name })) };
  }

  /** A chat's profile; one that was removed since, or none, is Minimi. Null asks for the default. */
  profileOf(id: string | null | undefined): AgentProfile {
    const { profiles, default: def } = this.etude.agentProfiles();
    return profiles.find((p) => p.id === (id ?? def)) ?? profiles[0];
  }

  /**
   * Profiles with whether each can answer here: an external brain needs its agent set up on this device.
   * `ready` reports whether the profile's brain is actually ready to answer right now (e.g. model provider
   * configured or external agent binary present), so coin cycling wraps cleanly across ready agents.
   * `setup` is that agent's entry on this device (its command never syncs), for the agent's card in Settings.
   */
  profiles(): { default: string; profiles: (AgentProfile & { available: boolean; ready?: boolean; note?: string; agentName?: string; setup?: { command: string; args: string[]; env?: Record<string, string>; cwd?: string; via: ExternalVia } })[] } {
    const { profiles, default: def } = this.etude.agentProfiles();
    const defs = this.agentDefs();
    const here = acpAvailable();
    return {
      default: def,
      profiles: profiles.map((p) => {
        const ready = this.readiness(null, p.id).status === "ready";
        if (p.brain.kind !== "external") return { ...p, available: true, ready };
        const brainAgent = p.brain.agent;
        const d = here ? defs.find((a) => a.id === brainAgent) : undefined;
        if (!d) return { ...p, available: false, ready: false, note: "Runs on the computer where it's set up" };
        return { ...p, available: true, ready, agentName: this.agentName(d), setup: { command: d.command, args: d.args, ...(d.env ? { env: d.env } : {}), ...(d.cwd ? { cwd: d.cwd } : {}), via: viaOf(d) } };
      }),
    };
  }

  /** Whether Hermes and the other built-in ACP adapters are installed here (on PATH), plus Hermes profiles. */
  hermes(): LocalAgentDiscovery {
    const discovery = detectLocalAgents(hasBin);
    if (!discovery.available) return discovery;
    // HERMES_HOME can be one profile's own folder (…/.hermes/profiles/<name>): its profiles are two levels up.
    let home = process.env.HERMES_HOME || join(homedir(), ".hermes");
    if (basename(dirname(home)) === "profiles") home = dirname(dirname(home));
    let profiles: string[] = [];
    try {
      profiles = readdirSync(join(home, "profiles"), { withFileTypes: true })
        .filter((d) => d.isDirectory() && !d.name.startsWith(".") && HERMES_PROFILE.test(d.name))
        .map((d) => d.name)
        .sort();
    } catch {}
    if (existsSync(home) && !profiles.includes("default")) profiles.unshift("default");
    return { ...discovery, profiles };
  }

  /** Recheck the installation on click, including any device-specific PATH or working folder. */
  connectLocalAgent(id: string, preset: string) {
    const { detected, profiles } = this.hermes();
    const found = detected.find((d) => d.id === preset && d.ready);
    if (!found) throw new AgentError("Local agent is not installed", 409);
    const profile = profiles.includes("default") ? "default" : profiles[0] ?? "default";
    return this.etude.connectLocalAgent(id, found.id, profile, (def) => {
      const cwd = def.cwd ? this.checkCwd(def.cwd) : homedir();
      if (!hasBin(def.command, def.env?.PATH, cwd)) throw new AgentError("Configured agent is unavailable", 409);
    });
  }

  /**
   * Deletes a chat here and, for an agent that keeps its own history (Hermes), its session there too, so the
   * agent doesn't remember a chat the user threw away. `agentSession` says how that went; the chat is gone
   * from Etude either way.
   */
  async deleteConversation(id: string): Promise<{ deleted: string; agentSession?: { id: string; deleted: boolean; error?: string } }> {
    this.conversationMeta(id);
    if (this.isBusy(id)) throw new AgentError("wait for the reply to finish, then delete the chat", 409);
    const row = this.store.deleteConversation(id);
    rmSync(join(this.attachmentDir, id), { recursive: true, force: true });
    const agentSession = await this.dropAgentSession(row.acp_agent, row.acp_session);
    return agentSession ? { deleted: id, agentSession } : { deleted: id };
  }

  /** Deletes a session no chat uses anymore from the agent's own history, when the agent keeps one (Hermes). */
  private async dropAgentSession(agentId: string | null | undefined, sessionId: string | null | undefined): Promise<{ id: string; deleted: boolean; error?: string } | undefined> {
    const def = agentId && sessionId ? this.agentDefs().find((a) => a.id === agentId) : undefined;
    if (!agentId || !sessionId || this.store.sessionConversations(agentId, sessionId).length) return undefined;
    this.acp?.peek(agentId)?.forgetSession(sessionId);
    this.tutorSent.delete(sessionId);
    this.guideSent.delete(sessionId);
    if (this.spare.get(agentId)?.sessionId === sessionId) this.spare.delete(agentId);
    if (!def || !acpAvailable() || this.etude.settings().ai.assistantEnabled === false) return undefined;
    const { deleteAgentSession, sessionDeleteCommand } = await import("./acp.ts");
    if (!sessionDeleteCommand(def, sessionId)) return undefined;
    return { id: sessionId, ...(await deleteAgentSession(def, sessionId)) };
  }

  renameConversation(id: string, title: string): Conversation {
    return this.store.renameConversation(id, title);
  }

  setConversationModel(id: string, model: string) {
    this.conversationMeta(id);
    this.store.setConversationModel(id, model, this.etude.settings().ai.agent?.model ?? null);
  }

  // ------------------------------------------------------------------ models

  /** The default for a model brain: the default model unless that's an external agent (agents are profiles now). */
  defaultChatModel(): string | null {
    const m = this.defaultModel();
    return m?.startsWith("agent:") ? null : m;
  }

  /** The model ref a new conversation starts with. */
  defaultModel(): string | null {
    const setting = this.etude.settings().ai.agent?.model ?? null;
    // The last pick wins until the setting itself changes.
    if (this.store.kv("lastModelBase") === JSON.stringify(setting)) return this.store.kv("lastModel") ?? setting;
    return setting;
  }

  clearLastModel() {
    this.store.setKv("lastModel", null);
  }

  clearModelCache() {
    return this.catalog.clearModelCache();
  }

  resolveModel(ref: string | null | undefined): ChatProvider {
    return this.catalog.resolveModel(ref);
  }

  feedbackRef(): string | null {
    return this.catalog.feedbackRef();
  }

  async models(force = false): Promise<{ configured: boolean; default: string | null; groups: ModelGroup[] }> {
    return this.catalog.models(force);
  }

  private agentDefs(): AcpAgentDef[] {
    return this.etude.settings().ai.agents ?? [];
  }

  /** What the panel calls an agent: the title it gives itself, else the name in Settings. */
  agentName(def: AcpAgentDef): string {
    const info = this.acp?.info(def.id)?.agentInfo;
    return (info?.title && info.title.trim()) || def.name;
  }

  private pool(): Promise<AcpPool> {
    if (this.acp) return Promise.resolve(this.acp);
    if (!this.acpLoading) {
      this.acpLoading = import("./acp.ts")
        .then(({ AcpPool }) => {
          const pool = new AcpPool();
          pool.onBackgroundTasks((agentId, sessionId) => this.tasks.emitBackgroundTasks(agentId, sessionId));
          // The agent lists its slash commands when it likes (after session/new); a new chat shows the last list at once.
          pool.onSessionInfo((agentId, _sid, info) => {
            try {
              if (info.commandList?.length) this.store.setKv(`acp-commands:${agentId}`, JSON.stringify(info.commandList));
            } catch {}
          });
          this.acp = pool;
          this.etude.onClose(() => pool.closeAll());
          return pool;
        })
        .finally(() => {
          this.acpLoading = null;
        });
    }
    return this.acpLoading;
  }

  backgroundTasks(convId: string): BackgroundTask[] {
    return this.tasks.backgroundTasks(convId);
  }

  backgroundConversationIds(): string[] {
    return this.tasks.backgroundConversationIds();
  }

  followTasks(convId: string, on: (tasks: BackgroundTask[]) => void): () => void {
    return this.tasks.followTasks(convId, on);
  }

  /** Stops every external agent this collection started (they start again on the next message). */
  closeAgents() {
    this.acp?.closeAll();
  }

  assertEnabled(): void {
    if (this.etude.settings().ai.assistantEnabled === false) {
      throw Object.assign(new AgentError("The assistant is off. Enable it in Settings → AI to continue.", 409), { code: "assistant_off" });
    }
  }

  /** Check the same selection as send(), without listing models, opening a session or exposing configuration. */
  readiness(convId?: string | null, profileId?: string | null, model?: string | null, harness?: string | null): {
    status: "off" | "unconfigured" | "ready" | "unavailable" | "error";
    reason?: string;
  } {
    try {
      if (this.etude.settings().ai.assistantEnabled === false) return { status: "off" };
      const conv = convId ? this.conversationMeta(convId) : null;
      const selected = conv?.profile ?? profileId;
      if (selected && !this.etude.agentProfiles().profiles.some((p) => p.id === selected)) {
        return { status: "unavailable", reason: "profile" };
      }
      const { agentDef, provider } = this.brainFor(conv ?? { profile: profileId, model: null }, harness ? `agent:${harness}` : model);
      if (agentDef) {
        if (!acpAvailable() || (harness && harness !== agentDef.id)) return { status: "unavailable", reason: "agent" };
        try {
          const cwd = agentDef.cwd ? this.checkCwd(agentDef.cwd) : homedir();
          if (conv?.cwd) this.checkCwd(conv.cwd);
          if (!hasBin(agentDef.command, agentDef.env?.PATH, cwd)) return { status: "unavailable", reason: "agent" };
        } catch {
          return { status: "unavailable", reason: "folder" };
        }
      } else {
        if (!this.etude.providerReady(provider)) return { status: "unconfigured", reason: "provider" };
        if (this.consentFor(provider)) return { status: "unavailable", reason: "ai_consent" };
      }
      return { status: "ready" };
    } catch (e) {
      if (e instanceof AgentError) {
        if (e.status === 404) return { status: "unavailable", reason: "not_found" };
        if (e.status === 409) return { status: "unconfigured", reason: "provider" };
      }
      return { status: "error", reason: "configuration" };
    }
  }

  configured(): boolean {
    // The model picker can also discover a local server before a model is selected.
    const ai = this.etude.settings().ai;
    const { status } = this.readiness();
    if (status !== "unconfigured" || ai.feedback || !isLocalUrl(ai.localUrl)) return status === "ready";
    const { brain } = this.profileOf(null);
    return brain.kind === "model" && !brain.model && !this.defaultChatModel();
  }

  // ------------------------------------------------------------ attachments

  addAttachment(convId: string, name: string, data: Uint8Array): Omit<AttachmentMeta, "path"> {
    return this.files.addAttachment(convId, name, data);
  }

  async addAttachmentFile(convId: string, file: string) {
    return this.files.addAttachmentFile(convId, file);
  }

  async prepareAttachment(convId: string, id: string): Promise<Omit<AttachmentMeta, "path">> {
    return this.files.prepareAttachment(convId, id);
  }

  attachment(convId: string, id: string): AttachmentMeta {
    return this.files.attachment(convId, id);
  }

  attachmentFile(convId: string, id: string): string {
    return this.attachment(convId, id).path;
  }

  // ------------------------------------------------------------ files a reply shows

  private shownDir(convId: string): string {
    return join(this.attachmentDir, convId, "shown");
  }

  /**
   * A file on this computer that a reply in this chat pointed at (MEDIA:/path, a picture, a sticker). The copy
   * kept with the reply when there is one; otherwise the file itself, and only for a chat with an agent that
   * runs here and only a path that agent wrote in this chat. A model's reply never opens a local file.
   */
  shownFile(convId: string, raw: string, messageId?: number): { path: string; mime: string } {
    const none = () => new AgentError("that file isn't part of this chat", 404);
    const conv = this.conversationMeta(convId);
    const p = localPath(raw);
    const mime = p ? SHOW_MIME[extname(p).toLowerCase()] : undefined;
    if (!p || !mime) throw none();
    const rows = this.store.replyContents(convId, messageId);
    let matchedSaved = false;
    for (const r of rows) {
      let parsed: AssistantContent;
      try {
        parsed = JSON.parse(r.content) as AssistantContent;
      } catch {
        continue;
      }
      const name = parsed.shown?.[raw];
      if (name && /^[\w.-]+$/.test(name) && existsSync(join(this.shownDir(convId), name))) return { path: join(this.shownDir(convId), name), mime };
      const texts = [
        ...(typeof parsed.text === "string" ? [parsed.text] : []),
        ...(Array.isArray(parsed.items) ? parsed.items.filter((i): i is { type: "text"; text: string } => i?.type === "text" && typeof i.text === "string").map((i) => i.text) : []),
      ];
      if (texts.some((t) => shownRefs(t).some((ref) => ref === raw || localPath(ref) === p))) matchedSaved = true;
    }
    if (this.profileOf(conv.profile).brain.kind !== "external") throw none();
    const live = [...this.turns.values()].some(
      (t) =>
        t.conversationId === convId &&
        (t.items ?? []).some((i) => i.type === "text" && shownRefs(i.text).some((ref) => ref === raw || localPath(ref) === p)),
    );
    if (!live && !matchedSaved) throw none();
    if (!existsSync(p) || !statSync(p).isFile()) throw new AgentError("that file isn't there anymore", 404);
    return { path: p, mime };
  }

  private async readAttachment(convId: string, args: Record<string, unknown>): Promise<string> {
    return this.files.readAttachment(convId, args);
  }

  // ------------------------------------------------------------ snapshots

  private snapshot(convId: string): string {
    // VACUUM INTO requires autocommit. An empty result skips capture for the
    // entire turn, even if Sync is switched off after the first write.
    if (snapshotBlockReason(this.etude.db)) return "";
    return createSnapshot(this.etude.db.sql, this.snapshotDir, convId);
  }

  /**
   * Whether the collection differs from a snapshot, table by table (the chat's own tables and Sync's bookkeeping
   * aside). Another process moving data_version isn't enough: `etude mcp` opening the collection can commit fresh
   * query-planner statistics (sqlite_stat1) while only reading.
   */
  changedSince(file: string): boolean {
    return changedSinceSnapshot(this.etude.db.sql, file);
  }

  /** Puts the collection back as it was before an assistant turn. Later turns' changes go too. */
  undo(convId: string, messageId?: number): { restored: string; undone: number[] } {
    const row = this.store.undoTarget(convId, messageId);
    if (this.turns.size || this.starting.size) throw new AgentError("wait for the agent to finish (or stop it) before undoing", 409);
    let later: number[] = [];
    restoreSnapshot(this.etude.db, row.snapshot, () => this.etude.invalidateCaches(), () => {
      // The selected turn may have been undone, removed or superseded while waiting for the lock.
      let target;
      try {
        target = this.store.undoTarget(convId, messageId);
      } catch (error) {
        if (!(error instanceof AgentError)) throw error;
        throw new AgentError(error.message, 409);
      }
      if (target.id !== row.id || target.snapshot !== row.snapshot) {
        throw new AgentError("The undo target changed. Refresh the conversation and try again.", 409);
      }
      later = this.store.markUndone(row.id);
    });
    return { restored: basename(row.snapshot), undone: later };
  }

  // ------------------------------------------------------------------ turns

  runningTurn(convId: string): string | null {
    for (const t of this.turns.values()) if (t.conversationId === convId) return t.id;
    return null;
  }

  /** True while a conversation has a running turn or is preparing one before `turns.set`. */
  private isBusy(convId: string): boolean {
    return !!this.runningTurn(convId) || this.starting.has(convId);
  }

  /**
   * Follows a turn from another connection (the window reloaded mid-reply): `on` gets everything it said so far with
   * `replay` true, then each new event, ending with `done`. A look already answered isn't replayed. Null when the turn
   * is over and gone; call the returned function to stop listening.
   */
  follow(turnId: string, on: (e: AgentEvent, replay: boolean) => void, onEnd?: () => void): (() => void) | null {
    const s = this.streams.get(turnId);
    if (!s) return null;
    const looks = this.turns.get(turnId)?.looks;
    for (const e of s.log) if (e.type !== "look" || looks?.has(e.id)) on(e, true);
    if (s.over) {
      onEnd?.();
      return () => {};
    }
    const sub = (e: AgentEvent) => on(e, false);
    s.subs.add(sub);
    if (onEnd) s.endSubs.add(onEnd);
    return () => {
      s.subs.delete(sub);
      if (onEnd) s.endSubs.delete(onEnd);
    };
  }

  /** False once a turn has nothing more to say: it sent `done`, or it died without it. */
  turnOpen(turnId: string): boolean {
    const s = this.streams.get(turnId);
    return !!s && !s.over && this.turns.has(turnId);
  }

  private finishStream(turnId: string) {
    const s = this.streams.get(turnId);
    if (!s || s.over) return;
    s.over = true;
    const enders = [...s.endSubs];
    s.subs.clear();
    s.endSubs.clear();
    for (const fn of enders) {
      try {
        fn();
      } catch {}
    }
    setTimeout(() => this.streams.delete(turnId), 60_000).unref?.();
  }

  /** Records a turn's events as they go out, so `follow` can replay them. */
  private recordTurn(turnId: string, emit: (e: AgentEvent) => void): (e: AgentEvent) => void {
    const s: TurnStream = { log: [], subs: new Set(), endSubs: new Set(), over: false };
    this.streams.set(turnId, s);
    return (e) => {
      const last = s.log[s.log.length - 1];
      if (e.type === "text" && last?.type === "text") s.log[s.log.length - 1] = { type: "text", delta: last.delta + e.delta };
      else if (e.type === "thought" && last?.type === "thought") s.log[s.log.length - 1] = { type: "thought", delta: last.delta + e.delta, ms: e.ms };
      else s.log.push(e);
      for (const f of s.subs)
        try {
          f(e);
        } catch {}
      emit(e);
      if (e.type === "done") this.finishStream(turnId);
    };
  }

  stop(turnId: string): boolean {
    const t = this.turns.get(turnId);
    if (!t) return false;
    t.abort.abort();
    for (const p of t.pending.values()) p.resolve(false);
    for (const q of t.questions.values()) q.resolve({ action: "cancel" });
    t.onStop?.();
    return true;
  }

  /**
   * Steer: words for a reply that's still being written. The model reads them after the step it's on (its next
   * tool result), without the turn stopping. False when the turn is over or its agent can't take words mid-reply.
   */
  async steer(turnId: string, text: string, attachments: string[] = []): Promise<boolean> {
    this.assertEnabled();
    const t = this.turns.get(turnId);
    const words = String(text ?? "").trim();
    if (!t || (!words && !attachments.length) || t.abort.signal.aborted || !t.onSteer) return false;
    let atts: AttachmentMeta[];
    try {
      atts = attachments.map((id) => this.attachment(t.conversationId, String(id)));
      for (const a of atts) if (a.kind === "pdf" && a.pages === undefined) await this.prepareAttachment(t.conversationId, a.id);
      atts = atts.map((a) => this.attachment(t.conversationId, a.id));
    } catch {
      return false;
    }
    this.assertEnabled();
    return t.onSteer(words, atts);
  }

  /** How much Ask asks before acting, for every chat on this collection. Kept beside the chats, not in the settings the assistant can reach. */
  permission(): AgentPermission {
    const v = this.store.kv("agent-permission") as AgentPermission | null;
    return v && AGENT_PERMISSIONS.includes(v) ? v : "dangerous";
  }

  setPermission(level: string): AgentPermission {
    if (!AGENT_PERMISSIONS.includes(level as AgentPermission)) throw new AgentError(`permission must be one of ${AGENT_PERMISSIONS.join(", ")}`);
    this.store.setKv("agent-permission", level);
    return level as AgentPermission;
  }

  /** Answers a waiting confirmation. An external agent's request may name one of its options. */
  confirm(turnId: string, callId: string, allow: boolean, optionId?: string): boolean {
    const p = this.turns.get(turnId)?.pending.get(callId);
    if (!p) return false;
    if (optionId !== undefined) {
      const option = p.item.options?.find((o) => o.id === optionId);
      if (!option || option.kind.startsWith("allow") !== allow) return false;
    }
    if (this.etude.settings().ai.assistantEnabled === false) p.resolve(false);
    else p.resolve(allow, optionId);
    return true;
  }

  /** Answers a waiting interactive question (ACP form elicitation or ask_question). */
  answerQuestion(turnId: string, callId: string, raw: unknown): boolean {
    const p = this.turns.get(turnId)?.questions.get(callId);
    if (!p || !p.item.question) return false;
    if (this.etude.settings().ai.assistantEnabled === false) {
      p.resolve({ action: "cancel" });
      return true;
    }
    const validated = validateQuestionResponse(p.item.question, raw);
    if (!validated) throw new AgentError("invalid question response", 400);
    p.resolve(validated);
    return true;
  }

  /** The app's answer to a look the model asked for. False when nothing is waiting for it. */
  look(turnId: string, callId: string, result: LookResult): boolean {
    const r = this.turns.get(turnId)?.looks.get(callId);
    if (!r) return false;
    r(result);
    return true;
  }

  /** Asks the app on screen for its text or a picture, and waits a little for the answer. */
  private requestLook(turn: Turn, callId: string, mode: "text" | "image", emit: (e: AgentEvent) => void): Promise<LookResult | null> {
    return new Promise((resolve) => {
      let done = false;
      const finish = (r: LookResult | null) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        turn.looks.delete(callId);
        turn.abort.signal.removeEventListener("abort", onAbort);
        resolve(r);
      };
      const onAbort = () => finish(null);
      const timer = setTimeout(() => finish(null), LOOK_TIMEOUT_MS);
      turn.looks.set(callId, finish);
      turn.abort.signal.addEventListener("abort", onAbort);
      emit({ type: "look", id: callId, mode });
    });
  }

  private marketThemes() {
    return marketThemes(this.etude);
  }

  private async systemPrompt(page: string | undefined, model: string | undefined, profile: AgentProfile, view?: ScreenView, screen = false): Promise<string> {
    return this.context.systemPrompt(page, model, profile, this.marketThemes(), view, screen);
  }

  /** Names the conversation from everything said so far: a short noun phrase, same model, no tools. */
  async retitle(convId: string, provider: ChatProvider, messages: LlmMessage[], emit: (e: AgentEvent) => void = () => {}): Promise<string | null> {
    return this.context.retitle(convId, provider, messages, emit);
  }

  /** Who answers a message in this chat: its profile, the model ref, and the provider (null for an agent on this computer). */
  private brainFor(conv: { profile?: string | null; model: string | null }, picked?: string | null) {
    // An external brain is its agent; a model brain the chat's model.
    const profile = this.profileOf(conv.profile);
    const external = profile.brain.kind === "external" ? this.chatAgent(profile, conv, picked?.startsWith("agent:") ? picked.slice(6) : null) : null;
    const pick = external ? null : picked && !picked.startsWith("agent:") ? picked : null;
    const model = external ? `agent:${external}` : (pick ?? conv.model ?? (profile.brain.kind === "model" ? profile.brain.model : null) ?? this.defaultChatModel());
    const agentId = model?.startsWith("agent:") ? model.slice(6) : null;
    const agentDef = agentId ? (this.agentDefs().find((a) => a.id === agentId) ?? null) : null;
    if (agentId && !agentDef) throw new AgentError(`${profile.name} runs on the computer where its agent "${agentId}" is set up; add that agent in Settings → AI → Agents to use it here`, 404);
    const provider = agentDef ? null : this.resolveModel(model);
    return { profile, pick, model, agentDef, provider };
  }

  /** The provider still to be agreed to, when the engine asks for that (the iPhone app: requireAiConsent). */
  private consentFor(provider: ChatProvider | null): { provider: string; name: string; message: string } | null {
    if (!this.etude.requireAiConsent || !provider) return null;
    const id = aiProviderId(provider);
    const consent = this.etude.settings().aiConsent;
    if (!id || (Object.hasOwn(consent, id) && consent[id])) return null;
    const name = aiProviderName(id);
    return { provider: id, name, message: `Etude needs your OK before it sends your messages to ${name}. Agree when the app asks, or in Settings → AI grading.` };
  }

  async lecture(transcript: string, options: { summary: boolean; visuals: boolean }, signal?: AbortSignal) {
    if (!transcript.trim() || transcript.length > 120000 || (!options.summary && !options.visuals)) {
      throw new AgentError("Provide a transcript of up to 120,000 characters and choose notes or diagrams.", 400);
    }
    const { lecturePrompt, lectureBlocks } = await import("./lecture.ts");
    const provider = this.resolveModel(this.defaultChatModel() ?? this.feedbackRef());
    this.assertCanSend(provider);
    const reply = await llmTurn({ provider, home: this.etude.home, system: lecturePrompt(options),
      messages: [{ role: "user", content: transcript }], tools: [], effort: "low", signal });
    return lectureBlocks(reply.text, options);
  }

  private assertCanSend(provider: ChatProvider | null) {
    this.assertEnabled();
    const need = this.consentFor(provider);
    if (need) throw Object.assign(new AgentError(need.message, 409), { code: "ai_consent", provider: need.provider });
  }

  /** In the iPhone app: the provider a message in this chat would go to, when the person hasn't agreed to it yet. */
  consentNeeded(convId: string, model?: string | null) {
    if (!this.etude.requireAiConsent) return null;
    return this.consentFor(this.brainFor(this.conversationMeta(convId), model).provider);
  }

  /** The provider Ask sends to with the default profile, for the consent list; null for an agent on this computer or none set up. */
  askProvider(): ChatProvider | null {
    try {
      const profile = this.profileOf(null);
      if (profile.brain.kind === "external") return null;
      return this.resolveModel(profile.brain.model ?? this.defaultChatModel());
    } catch {
      return null;
    }
  }

  private isReadOnly(call: ToolCall) {
    return isReadOnly(call);
  }

  private async execute(
    call: ToolCall,
    convId: string,
    turn: Turn,
    input: SendInput,
    items: AgentItem[],
    emit: (e: AgentEvent) => void,
    beforeWrite: () => void,
  ) {
    return executeTool(call, {
      etude: this.etude,
      attachmentDir: this.attachmentDir,
      attachmentName: (file) => this.attachment(convId, file).name,
      readAttachment: (args) => this.readAttachment(convId, args),
      requestLook: (call, mode) => this.requestLook(turn, call, mode, emit),
      permission: () => this.permission(),
      assertEnabled: () => this.assertEnabled(),
    }, { turn, items, emit, beforeWrite }, input);
  }

  /** Runs one user turn to the end. Events go to `emit`; the returned promise resolves with the saved reply. */
  async send(convId: string, input: SendInput, emit: (e: AgentEvent) => void = () => {}): Promise<AgentMessage> {
    this.assertEnabled();
    const conv = this.conversationMeta(convId);
    if (this.isBusy(convId)) throw new AgentError("the agent is still working on this conversation", 409);
    // Reserve the conversation synchronously before any `await` (e.g. PDF preparation) so concurrent turns can't race.
    this.starting.add(convId);
    let atts: AttachmentMeta[];
    let brain: ReturnType<Agent["brainFor"]>;
    let user: ReturnType<AgentStorage["saveUser"]>;
    let turn: Turn;
    try {
      const text = String(input.text ?? "").trim();
      if (!text && !input.attachments?.length) throw new AgentError("write a message");
      atts = (input.attachments ?? []).map((id) => this.attachment(convId, id));
      for (const a of atts) if (a.kind === "pdf" && a.pages === undefined) await this.prepareAttachment(convId, a.id);
      atts = atts.map((a) => this.attachment(convId, a.id));
      const harnessPick = input.controls?.harness;
      brain = this.brainFor(conv, harnessPick ? `agent:${harnessPick}` : input.model);
      this.assertCanSend(brain.provider);
      user = this.store.saveUser(convId, {
        text, attachments: atts.map(publicMeta), replace: input.replace,
        model: brain.pick ?? (brain.agentDef ? brain.model ?? undefined : undefined),
        modelBase: brain.pick ? this.etude.settings().ai.agent?.model ?? null : undefined,
      });
      const old = user.detached;
      if (old?.acp_session) {
        void this.dropAgentSession(old.acp_agent, old.acp_session).catch(() => {
          // Cleanup is best effort. The replacement has already committed.
        });
      }
      turn = { id: randomUUID().slice(0, 12), conversationId: convId, abort: new AbortController(), pending: new Map(), questions: new Map(), looks: new Map() };
      this.turns.set(turn.id, turn);
    } finally {
      this.starting.delete(convId);
    }
    emit = this.recordTurn(turn.id, emit);
    try {
      const { provider, profile, model, agentDef } = brain;
      const { content: userContent, message: userMessage, conversation } = user;
      const { text } = userContent;
      const uid = userMessage.id;
      let history = this.context.history(convId, uid);
      emit({ type: "start", turnId: turn.id, conversation, userMessage });

      const items: AgentItem[] = [];
      turn.items = items;
      let snapshot: string | null = null;
      let changed = false;
      let modelName = "";
      let finalText = "";
      let error: string | undefined;
      let stopped = false;
      let usage: ContextUse | undefined;
      const t0 = Date.now();
      // Etude's own /clear (an agent with a /clear of its own gets the words instead): the chat starts over for the
      // brain. An agent's next message opens a new session without the earlier messages; a model hears none of them.
      const clearCmd = /^\/clear\s*$/i.test(text) && !(agentDef && this.agentCommands(agentDef, convId).some((k) => k.toLowerCase() === "clear"));
      if (clearCmd) {
        this.store.clearContext(convId);
        const it: AgentItem & { type: "tool" } = { type: "tool", id: "clear", tool: "clear", label: "", status: "done" };
        items.push(it);
        emit({ type: "tool_start", item: { ...it } });
        emit({ type: "tool_end", item: { ...it } });
        emit({ type: "usage", usage: null });
        finalText = "(The chat was cleared: the messages before this point are no longer in your context.)";
      }
      // Etude's own /compact, or a chat with a model grown too long: the earlier messages become a summary first.
      const compactCmd = provider && !agentDef && !clearCmd ? /^\/compact(?:\s+([\s\S]*))?$/i.exec(text) : null;
      const autoCompact = provider && !clearCmd && !compactCmd && historySize(history) > AGENT_COMPACT_AT && this.store.compactableRows(convId, { before: uid, keep: COMPACT_KEEP }).length > 0;
      let compacted = 0;
      if (provider && !agentDef && !clearCmd && (compactCmd || autoCompact)) {
        const it: AgentItem & { type: "tool" } = { type: "tool", id: "compact", tool: "compact", label: "", status: "running" };
        items.push(it);
        emit({ type: "tool_start", item: { ...it } });
        try {
          compacted = await this.context.compact(convId, provider, { before: uid, ...(compactCmd ? { focus: compactCmd[1]?.trim() } : { keep: COMPACT_KEEP }), signal: turn.abort.signal });
          it.status = "done";
          it.label = String(compacted);
          history = this.context.history(convId, uid);
        } catch (e) {
          it.status = "error";
          it.output = (e as Error).message;
          if (compactCmd) error = turn.abort.signal.aborted ? undefined : (e as Error).message;
          if (turn.abort.signal.aborted) stopped = true;
        }
        emit({ type: "tool_end", item: { ...it } });
        if (compactCmd && !error && !stopped) {
          if (compacted > 0) emit({ type: "usage", usage: null });
          finalText = compacted ? "(The earlier messages were compacted into a summary.)" : "(There was nothing to compact yet.)";
        }
      }
      const ctx: TurnContext = {
        turn, items, emit,
        beforeWrite: () => (snapshot ??= this.snapshot(convId)),
        onChanged: () => {
          changed = true;
          emit({ type: "changed" });
        },
      };
      let state: ModelTurn | undefined;
      let titling: Promise<string | null> | null = null;
      if (provider && !compactCmd && !clearCmd && !stopped) {
        const screen = !!input.view;
        const messages = [...history, modelMessage(this.files.userText(userContent, convId), atts, provider)];
        const system = await this.systemPrompt(input.page, provider.model ?? DEFAULT_ETUDE_AI_CHAT_MODEL, profile, input.view, screen);
        const effort = (input.effort && EFFORTS.includes(input.effort) ? input.effort : undefined)
          ?? (profile.brain.kind === "model" ? profile.brain.effort : undefined) ?? this.etude.settings().ai.agent?.effort ?? "low";
        state = { provider, screen, system, messages, effort, changes: [] };
        const userCount = this.store.userCount(convId);
        if (conversation.autoTitle && (userCount === 2 || userCount === 4)) {
          const titleText = [text, ...atts.map((a) => `[attached ${a.name}${a.kind === "text" ? `: ${readFileSync(a.path, "utf8").slice(0, 400)}` : ""}]`)].join("\n");
          titling = this.retitle(convId, provider, [...history, { role: "user", content: titleText }], emit);
        }
      }

      // The reply is saved once: when the turn ends, or as far as it got when the collection closes under it.
      let cut = false;
      let kept: AgentMessage | null = null;
      const save = (): AgentMessage => {
        if (kept) return kept;
        for (const it of items) {
          if (it.type === "tool" && (it.status === "running" || it.status === "waiting")) {
            delete it.question;
            it.status = cut ? "denied" : "error";
          }
        }

        // An agent on this computer can point at files (a picture it made, a voice note): the chat keeps a copy.
        const said = items.filter((i) => i.type === "text").map((i) => i.text).join("\n\n");
        const shown = agentDef ? keepShown(said, this.shownDir(convId)) : {};
        const used = state?.usage ?? usage;
        const content: AssistantContent = {
          text: finalText || said,
          items,
          llm: !cut && state ? savedExchanges(state.messages.slice(history.length + 1)) : [],
          model: state?.modelName || modelName || provider?.model || "",
          ms: Date.now() - t0,
          changed,
          modelRef: model ?? this.feedbackRef() ?? undefined,
          ...(state?.changes.length ? { changes: state.changes } : {}),
          ...(error ? { error } : {}),
          ...(stopped ? { stopped: true } : {}),
          ...(cut ? { cut: true } : {}),
          ...(Object.keys(shown).length ? { shown } : {}),
          ...(used ? { usage: used } : {}),
        };
        const boundary = clearCmd ? "clear" : compactCmd && compacted ? "compact" : undefined;
        return (kept = this.store.saveReply(convId, content, snapshot || null, boundary));
      };
      turn.cut = () => {
        if (kept) return;
        cut = true;
        save();
      };

      try {
        if (agentDef && !clearCmd) {
          const r = await runAcpTurn({
            open: (signal) => this.acpSession(agentDef, convId, signal),
            name: () => this.agentName(agentDef),
            commands: () => this.keptCommands(agentDef).map((c) => c.name),
            safeOptions: (options) => this.safeOptions(options),
            rememberControls: (options) => this.rememberControls(agentDef, options),
            controls: (conn, sid) => this.withHarness(profile, { model: null }, this.controlsOf(conn, sid, agentDef), convId),
            context: (server, { customCwd, fresh, sessionId }) => this.acpContext(input.page, server, profile, input.view, customCwd, { fresh, sessionId, deferMark: true }),
            guideSent: this.guideSent,
            tutorSent: this.tutorSent,
            shownDir: this.shownDir(convId),
            version: () => Number(this.etude.db.get<{ v: number }>("SELECT data_version AS v FROM pragma_data_version")!.v),
            snapshotFile: () => snapshot || null,
            changedSince: (file) => this.changedSince(file),
            assertEnabled: () => this.assertEnabled(),
            permission: () => this.etude.settings().ai.assistantEnabled === false ? null : this.permission(),
            tasks: () => this.backgroundTasks(convId),
          }, ctx, { def: agentDef, earlier: history, input, atts, profile, side: userContent.btw ? sideNote(userContent.btw) : undefined });
          modelName = r.name;
          finalText = r.text;
          usage = r.usage;
          if (r.stopped) stopped = true;
          if (r.error) error = r.error;
        } else if (state) {
          finalText = await runModelTurn({
            home: this.etude.home,
            assertCanSend: () => this.assertCanSend(provider),
            assertEnabled: () => this.assertEnabled(),
            isReadOnly: (call) => this.isReadOnly(call),
            execute: (call) => this.execute(call, convId, turn, input, items, emit, ctx.beforeWrite),
            userText: (content) => this.files.userText(content, convId),
          }, ctx, state);
        }
      } catch (e) {
        if (turn.abort.signal.aborted) stopped = true;
        else error = (e as Error).message;
      } finally {
        this.turns.delete(turn.id);
      }
      const saved = save();
      if (titling) await waitForTitle(titling);
      if (error) emit({ type: "error", error });
      emit({ type: "done", message: saved });
      return saved;
    } catch (err) {
      // Ensure async/WebSocket followers still see the failure reason before finishStream closes the turn.
      try {
        emit({ type: "error", error: (err as Error)?.message ?? String(err) });
      } catch {}
      throw err;
    } finally {
      this.turns.delete(turn.id);
      this.finishStream(turn.id);
    }
  }

  // ------------------------------------------------------------ external agents (ACP)

  /** What an external agent hears with each message: where it is and what the user is looking at. */
  private acpContext(
    page: string | undefined,
    server: string,
    profile?: AgentProfile,
    view?: ScreenView,
    cwd?: string,
    opts: boolean | { fresh?: boolean; sessionId?: string; deferMark?: boolean } = true,
  ): string {
    const fresh = typeof opts === "boolean" ? opts : (opts.fresh ?? true);
    const sessionId = typeof opts === "object" && opts ? opts.sessionId : undefined;
    const deferMark = typeof opts === "object" && !!opts?.deferMark;
    const lines = [
      `You're answering in the Ask panel of Etude, a spaced-repetition, calendar, and notes app. The MCP server "${server}" that Etude gave this session (your tool names may show it with a prefix) is the collection the user has open now: use its tools (home_summary for Home/today, notes_* for Notebook, calendar_read/calendar_write for Calendar/Agenda, etudim/widget_ui for interactive visuals, plugins_info for read-only plugin inspection, etude_help/etude_run for decks, cards, and study) — not any other Etude server you have, which may point at another collection. Today is ${localDayKey(new Date())}.`,
    ];
    if (cwd) lines.push(`The user opened this chat in the folder ${cwd}: work in that directory.`);
    const sendGuide = sessionId ? !this.guideSent.has(sessionId) : fresh;
    if (sendGuide) {
      lines.push(showGuide(true));
      if (sessionId && !deferMark) this.guideSent.add(sessionId);
    }
    const where = this.context.viewText(page, view);
    if (where) lines.push(where);
    const notes = profile?.personality.trim();
    if (notes) lines.push(`The user's notes for you as "${profile!.name}" (their own words, from Etude's agent settings; how they want you to be here):\n<user-notes>\n${notes}\n</user-notes>`);
    if (profile?.tutor) {
      const sendFull = sessionId ? !this.tutorSent.has(sessionId) : fresh;
      if (sendFull) {
        lines.push(`<etude-tutor>\n${tutorPromptText()}\n</etude-tutor>`);
        if (sessionId && !deferMark) this.tutorSent.add(sessionId);
      } else {
        lines.push("Etude Tutor mode is active for this profile.");
      }
    }
    return `<etude-context>\n${lines.join("\n")}\n</etude-context>`;
  }

  // ------------------------------------------------------------ a chat's pickers (model, effort, speed)

  /** Sessions opened to read an agent's pickers before any chat needed one; the next new chat with that agent and cwd takes it. */
  private spare = new Map<string, { sessionId: string; cwd: string }>();
  /** ACP session IDs that have already received the full `<etude-tutor>` playbook. */
  private tutorSent = new Set<string>();
  /** ACP session IDs that have already received the `showGuide(true)` rendering manual. */
  private guideSent = new Set<string>();
  /** In-flight warm session opens keyed by connection + cwd so concurrent controls requests never spawn duplicate ACP sessions. */
  private warming = new WeakMap<AcpConnection, Map<string, Promise<string>>>();

  /** The chat's own session with its agent: still open in this process, reloaded if the agent can, else a new one. */
  private async acpSession(def: AcpAgentDef, convId: string, signal?: AbortSignal): Promise<{ conn: AcpConnection; init: Awaited<ReturnType<AcpConnection["start"]>>; sessionId: string; fresh: boolean; customCwd?: string }> {
    const { agentCwd, etudeMcpServer } = await import("./acp.ts");
    const pool = await this.pool();
    signal?.throwIfAborted();
    const conn = pool.get(def);
    this.assertEnabled();
    const init = await conn.start();
    signal?.throwIfAborted();
    this.assertEnabled();
    const mcp = [etudeMcpServer(this.etude.path, this.etude.home)];
    const row = this.store.session(convId);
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
    const waiting = this.spare.get(def.id);
    let sessionId: string;
    if (waiting && waiting.cwd === cwd && conn.sessions.has(waiting.sessionId)) {
      this.spare.delete(def.id);
      sessionId = waiting.sessionId;
    } else {
      signal?.throwIfAborted();
      this.assertEnabled();
      sessionId = await conn.newSession(cwd, mcp);
    }
    // The session this chat had is over, so nothing asks what it was told.
    if (row.acp_session) {
      this.tutorSent.delete(row.acp_session);
      this.guideSent.delete(row.acp_session);
    }
    this.store.setSession(convId, def.id, sessionId);
    return { conn, init, sessionId, fresh: true, customCwd };
  }

  private controlsOf(conn: AcpConnection, sessionId: string, def: AcpAgentDef): ChatControls {
    const info = conn.sessionInfo.get(sessionId);
    const commands = withClear(info?.commandList?.length ? info.commandList : this.keptCommands(def));
    return { controls: this.safeOptions(sessionOptionsOf(info)), ...(info?.usage ? { usage: info.usage } : {}), live: true, ...(commands.length ? { commands } : {}) };
  }

  /**
   * An agent's mode picker without the modes that act without asking (Claude Code's bypassPermissions, Codex's full
   * access), unless Ask's permission is Allow everything: under the other levels the person wants to be asked. The
   * current mode stays listed, whatever it is.
   */
  private safeOptions(options: AcpConfigOption[]): AcpConfigOption[] {
    if (this.permission() === "allow") return options;
    return options.map((o) => (o.category !== "mode" ? o : { ...o, options: o.options.filter((x) => x.value === o.currentValue || !UNASKED_MODE.test(`${x.value} ${x.name}`)) }));
  }

  /** The names of the commands an agent offers in a chat: its open session's, else the ones it listed last time. */
  private agentCommands(def: AcpAgentDef, convId: string): string[] {
    const row = this.store.session(convId);
    const live = row.acp_agent === def.id && row.acp_session ? this.acp?.peek(def.id)?.sessionInfo.get(row.acp_session)?.commands : undefined;
    return live ?? this.keptCommands(def).map((c) => c.name);
  }

  /** The slash commands an agent listed last time, so a chat that hasn't started offers them at once. */
  private keptCommands(def: AcpAgentDef): AcpCommand[] {
    try {
      const j = JSON.parse(this.store.kv(`acp-commands:${def.id}`) ?? "[]");
      return Array.isArray(j) ? j : [];
    } catch {
      return [];
    }
  }

  /** What an agent offers is kept, so a chat that hasn't started shows its pickers at once. */
  private rememberControls(def: AcpAgentDef, options: AcpConfigOption[]) {
    if (options.length) this.store.setKv(`acp-controls:${def.id}`, JSON.stringify(options));
  }

  /**
   * The pickers for a chat (or, with no chat yet, for a profile). For an external agent: its open session's,
   * else what the agent offered last time; `warm` starts the agent to ask when nothing is known. For a model:
   * the reasoning effort (the model has its own picker).
   */
  async controls(convId: string | null, profileId?: string | null, warm = false, harness?: string | null): Promise<ChatControls> {
    if (warm) this.assertEnabled();
    const c = await this.agentControls(convId, profileId, warm, harness);
    const conv = convId ? this.conversationMeta(convId) : null;
    const profile = this.profileOf(conv ? conv.profile : (profileId ?? undefined));
    if (profile.brain.kind !== "external") return c;
    const h = this.harnessControl(profile, this.chatAgent(profile, conv, harness));
    return h ? { ...c, controls: [h, ...c.controls] } : c;
  }

  private async agentControls(convId: string | null, profileId?: string | null, warm = false, harness?: string | null): Promise<ChatControls> {
    const conv = convId ? this.conversationMeta(convId) : null;
    const profile = this.profileOf(conv ? conv.profile : (profileId ?? undefined));
    const last = convId ? this.store.lastUsage(convId) : undefined;
    if (profile.brain.kind !== "external") {
      const value = profile.brain.effort ?? this.etude.settings().ai.agent?.effort ?? "low";
      return { controls: [{ id: "effort", name: "Reasoning effort", category: "thought_level", currentValue: value, options: EFFORTS.map((e) => ({ value: e, name: e })) }], ...(last ? { usage: last } : {}), live: false, commands: MODEL_COMMANDS };
    }
    const agentId = this.chatAgent(profile, conv, harness);
    const def = this.agentDefs().find((a) => a.id === agentId);
    if (!def) return { controls: [], live: false };
    const row = convId ? this.store.session(convId) : undefined;
    const conn = this.acp?.peek(def.id) ?? null;
    if (conn && row?.acp_agent === def.id && row.acp_session && conn.sessions.has(row.acp_session)) {
      const c = this.controlsOf(conn, row.acp_session, def);
      return { ...c, usage: c.usage ?? last };
    }
    let kept: AcpConfigOption[] = [];
    try {
      kept = JSON.parse(this.store.kv(`acp-controls:${def.id}`) ?? "[]");
    } catch {}
    if (!kept.length && warm) {
      const { acpAvailable, agentCwd, etudeMcpServer } = await import("./acp.ts");
      if (acpAvailable()) {
        const c: AcpConnection = (await this.pool()).get(def);
        this.assertEnabled();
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
              this.assertEnabled();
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
    this.assertEnabled();
    const conv = convId ? this.conversationMeta(convId) : null;
    const profile = this.profileOf(conv ? conv.profile : (profileId ?? undefined));
    if (profile.brain.kind !== "external") return this.controls(convId, profileId, false, harness);
    const agentId = this.chatAgent(profile, conv, harness);
    const def = this.agentDefs().find((a) => a.id === agentId);
    if (!def) throw new AgentError(`${profile.name}'s agent isn't set up on this computer`, 404);
    const activeConvIds = new Set<string>([...[...this.turns.values()].map((t) => t.conversationId), ...this.starting]);
    const busy = (convId ? this.isBusy(convId) : false) || [...activeConvIds].some((cid) => {
      try {
        const tc = this.conversationMeta(cid);
        const p = this.profileOf(tc.profile);
        return p.brain.kind === "external" && this.chatAgent(p, tc) === def.id;
      } catch {
        return true; // can't tell whose it is: don't cut it
      }
    });
    if (busy) throw new AgentError(`${this.agentName(def)} is writing a reply (here or in another chat); reload when it ends`, 409);
    (await this.pool()).forget(def.id);
    this.spare.delete(def.id);
    this.store.setKv(`acp-controls:${def.id}`, "[]");
    if (!convId) return this.controls(null, profile.id, true, harness);
    const { conn, sessionId } = await this.acpSession(def, convId);
    this.rememberControls(def, sessionOptionsOf(conn.sessionInfo.get(sessionId)));
    return this.withHarness(profile, conv ?? { model: null }, this.controlsOf(conn, sessionId, def), convId);
  }

  /** Picks a value in one of a chat's pickers, opening its session with the agent when it isn't open. When the agent
   * asks first (Hermes before a model switch that re-reads a large context at the new model's price), the pick fails
   * with code "confirm_pick" and the agent's warning; `confirmed` sends it again, answering yes. */
  async setControl(convId: string, id: string, value: string, confirmed = false): Promise<ChatControls> {
    this.assertEnabled();
    const conv = this.conversationMeta(convId);
    if (this.isBusy(convId)) throw new AgentError("wait for the reply to finish, then change it", 409);
    const profile = this.profileOf(conv.profile);
    if (profile.brain.kind !== "external") throw new AgentError("this chat's model is picked in the model menu", 400);
    if (id === "harness") {
      // Another harness for the same someone: the chat keeps its messages and the next one opens a session there.
      if (value !== profile.brain.agent && !this.harnessesHere(profile).some((h) => h.agent === value)) throw new AgentError(`"${value}" isn't one of ${profile.name}'s harnesses here`, 400);
      this.store.setConversationModel(convId, `agent:${value}`);
      return this.controls(convId, null, true);
    }
    const agentId = this.chatAgent(profile, conv);
    const def = this.agentDefs().find((a) => a.id === agentId);
    if (!def) throw new AgentError(`${profile.name}'s agent isn't set up on this computer`, 404);
    const { conn, sessionId } = await this.acpSession(def, convId);
    const rawOptions = sessionOptionsOf(conn.sessionInfo.get(sessionId));
    const opt = this.safeOptions(rawOptions).find((o) => o.id === id);
    if (!opt) throw new AgentError(`${this.agentName(def)} has no "${id}" to pick`, 404);
    if (!opt.options.some((o) => o.value === value)) {
      const rawChoice = rawOptions.find((o) => o.id === id)?.options.find((o) => o.value === value);
      const unasked = opt.category === "mode" && UNASKED_MODE.test(rawChoice ? `${rawChoice.value} ${rawChoice.name}` : value);
      throw new AgentError(unasked ? `"${value}" lets ${this.agentName(def)} act without asking; set Ask's permissions to Allow everything first` : `"${value}" isn't one of ${opt.name.toLowerCase()}'s choices`, 400);
    }
    let warning: string | null = null;
    this.assertEnabled();
    try {
      await conn.setOption(sessionId, id, value, async (req) => {
        const options = req.options ?? [];
        const yes = options.find((o) => o.kind === "allow_once") ?? options.find((o) => String(o.kind).startsWith("allow"));
        const no = options.find((o) => o.kind === "reject_once") ?? options.find((o) => String(o.kind).startsWith("reject"));
        if (confirmed && yes) return { outcome: "selected", optionId: yes.optionId };
        warning = permissionText(req) || `${this.agentName(def)} asks before making this change.`;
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

  /** A chat's pickers with the harness picker first, when its profile has more than one harness here. */
  private withHarness(profile: AgentProfile, conv: { model: string | null }, c: ChatControls, convId: string): ChatControls {
    const fresh = this.store.conversationModel(convId);
    const h = this.harnessControl(profile, this.chatAgent(profile, fresh ?? conv));
    return h ? { ...c, controls: [h, ...c.controls] } : c;
  }
}
