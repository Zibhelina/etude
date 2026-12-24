// The in-app agent: a chat that can run any Etude command in-process, with confirmation for
// destructive commands, a snapshot before the first write of each turn, and undo.
// Conversations are stored in the collection (agent_* tables); undo leaves those tables alone,
// so restoring a snapshot never rewinds the chat itself.
export { ensureAgentSchema, ensureAgentTables } from "./agent-schema.ts";
import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { DEFAULT_ETUDE_AI_CHAT_MODEL, type ChatProvider } from "./ai.ts";
import { AgentAttachments, publicMeta } from "./agent-attachments.ts";
import { AgentStorage } from "./agent-storage.ts";
import { AgentModels } from "./agent-models.ts";
import { runAcpTurn } from "./agent-acp-turn.ts";
import { modelMessage, runModelTurn, savedExchanges, type ModelTurn } from "./agent-model-turn.ts";
import { executeTool, isReadOnly } from "./agent-tool-runner.ts";
import { answerConfirmation, answerQuestion, askLook, stopTurn, type Turn, type TurnContext } from "./agent-turn.ts";
export { AGENT_MAX_ATTACHMENT_BYTES, attachmentKind, copyAttachment } from "./agent-attachments.ts";
export { AGENT_MAX_TOOL_CALLS } from "./agent-model-turn.ts";
export { AGENT_DENY, helpText } from "./agent-command-adapter.ts";
import { AgentControls, EFFORTS, type OpenSession } from "./agent-controls.ts";
import { AgentSetup } from "./agent-setup.ts";
import { TurnStreams } from "./agent-streams.ts";
import { AgentTasks } from "./agent-tasks.ts";
import { AgentContext, marketThemes, waitForTitle } from "./agent-context.ts";
import type { LlmMessage, ToolCall } from "./agent-llm.ts";
import type { Etude } from "./engine.ts";
import { acpAvailable, type AcpAgentDef } from "./acp-agents.ts";
import type { AgentProfile } from "./agent-profiles.ts";
import type { AcpPool } from "./acp.ts";
import { findShownFile, keepShown } from "./agent-show.ts";
import { AgentError, AGENT_PERMISSIONS, type AgentEvent, type AgentItem, type AgentMessage, type AgentPermission, type AttachmentMeta, type BackgroundTask, type ChatControls, type ContextUse, type Conversation, type LookResult, type ModelGroup, type ScreenView, type SendInput, type SideOrigin } from "./agent-types.ts";
export { AgentError, AGENT_PERMISSIONS } from "./agent-types.ts";
export type * from "./agent-types.ts";
import { sideNote, transcriptLines } from "./agent-labels.ts";
export { acpDangerous, changeLabel, cleanView, commandLine, consequence, packDeck } from "./agent-labels.ts";
import { changedSinceSnapshot, createSnapshot, snapshotBlockReason } from "./agent-snapshots.ts";
export { btwQuestion } from "./agent-commands.ts";
import { sideChatContext } from "./agent-history.ts";
export { AGENT_COMPACT_AT, sanitizeLlmHistory } from "./agent-history.ts";
import { replyContent, settleTools } from "./agent-steps.ts";
export { cleanPlan, diffsOf } from "./agent-steps.ts";

const agents = new WeakMap<Etude, Agent>();

export function agentFor(etude: Etude): Agent {
  let a = agents.get(etude);
  if (!a) {
    a = new Agent(etude);
    agents.set(etude, a);
  }
  return a;
}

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
  private readonly streams = new TurnStreams();
  private acp: AcpPool | null = null;
  private acpLoading: Promise<AcpPool> | null = null;
  private readonly tasks: AgentTasks;
  readonly setup: AgentSetup;
  private readonly pickers: AgentControls;
  /** For tests: replaces OpenRouter's model list URL. */
  openRouterModelsUrl = "https://openrouter.ai/api/v1/models";

  constructor(etude: Etude) {
    this.etude = etude;
    this.store = new AgentStorage(etude.db);
    this.snapshotDir = join(etude.home, "agent-snapshots");
    this.attachmentDir = join(etude.home, "agent-attachments");
    this.setup = new AgentSetup(this);
    this.pickers = new AgentControls({
      etude, store: this.store, setup: this.setup,
      conversationMeta: (id) => this.conversationMeta(id),
      agentName: (def) => this.agentName(def),
      permission: () => this.permission(),
      assertEnabled: () => this.assertEnabled(),
      isBusy: (id) => this.isBusy(id),
      activeConversations: () => new Set([...[...this.turns.values()].map((t) => t.conversationId), ...this.starting]),
      pool: () => this.pool(),
      peek: (id) => this.acp?.peek(id) ?? null,
      openSession: (def, convId) => this.acpSession(def, convId),
    });
    this.catalog = new AgentModels(this);
    this.files = new AgentAttachments(this);
    this.context = new AgentContext(etude, this.store, this.files, (provider) => this.assertCanSend(provider));
    this.tasks = new AgentTasks({ store: this.store, pool: () => this.acp, agentDefs: () => this.setup.agentDefs() });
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

  checkCwd(raw: string): string {
    return this.setup.checkCwd(raw);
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

  profileOf(id: string | null | undefined): AgentProfile {
    return this.setup.profileOf(id);
  }

  profiles() {
    return this.setup.profiles();
  }

  hermes() {
    return this.setup.hermes();
  }

  connectLocalAgent(id: string, preset: string) {
    return this.setup.connectLocalAgent(id, preset);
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
    const def = agentId && sessionId ? this.setup.agentDefs().find((a) => a.id === agentId) : undefined;
    if (!agentId || !sessionId || this.store.sessionConversations(agentId, sessionId).length) return undefined;
    this.acp?.peek(agentId)?.forgetSession(sessionId);
    this.tutorSent.delete(sessionId);
    this.guideSent.delete(sessionId);
    this.pickers.forgetSpare(agentId, sessionId);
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

  backgroundTasksBatch(convIds: Iterable<string>): Map<string, BackgroundTask[]> {
    return this.tasks.backgroundTasksBatch(convIds);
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

  private assistantOff(): boolean {
    return this.etude.settings().ai.assistantEnabled === false;
  }

  assertEnabled(): void {
    if (this.assistantOff()) {
      throw Object.assign(new AgentError("The assistant is off. Enable it in Settings → AI to continue.", 409), { code: "assistant_off" });
    }
  }

  readiness(convId?: string | null, profileId?: string | null, model?: string | null, harness?: string | null) {
    return this.setup.readiness(convId, profileId, model, harness);
  }

  configured(): boolean {
    return this.setup.configured();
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

  /** A file a reply in this chat pointed at, when the chat may show it (see findShownFile). */
  shownFile(convId: string, raw: string, messageId?: number): { path: string; mime: string } {
    const conv = this.conversationMeta(convId);
    return findShownFile({
      raw, dir: this.shownDir(convId),
      saved: () => this.store.replyContents(convId, messageId).map((r) => r.content),
      live: () => [...this.turns.values()].filter((t) => t.conversationId === convId).flatMap((t) => t.items ?? []),
      local: () => this.profileOf(conv.profile).brain.kind === "external",
    });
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
    return this.store.undoTurn(row, convId, messageId, () => this.etude.invalidateCaches());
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
    return this.streams.follow(turnId, this.turns.get(turnId)?.looks, on, onEnd);
  }

  /** False once a turn has nothing more to say: it sent `done`, or it died without it. */
  turnOpen(turnId: string): boolean {
    return this.streams.open(turnId) && this.turns.has(turnId);
  }

  stop(turnId: string): boolean {
    const t = this.turns.get(turnId);
    if (t) stopTurn(t);
    return !!t;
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
      const named = this.files.ready(t.conversationId, attachments);
      atts = named instanceof Promise ? await named : named;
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
    return answerConfirmation(this.turns.get(turnId), callId, allow, optionId, this.assistantOff());
  }

  /** Answers a waiting interactive question (ACP form elicitation or ask_question). */
  answerQuestion(turnId: string, callId: string, raw: unknown): boolean {
    return answerQuestion(this.turns.get(turnId), callId, raw, this.assistantOff());
  }

  /** The app's answer to a look the model asked for. False when nothing is waiting for it. */
  look(turnId: string, callId: string, result: LookResult): boolean {
    const r = this.turns.get(turnId)?.looks.get(callId);
    if (!r) return false;
    r(result);
    return true;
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

  async lecture(transcript: string, options: { summary: boolean; visuals: boolean }, signal?: AbortSignal) {
    return this.context.lecture(transcript, options, () => this.resolveModel(this.defaultChatModel() ?? this.feedbackRef()), signal);
  }

  private assertCanSend(provider: ChatProvider | null) {
    this.assertEnabled();
    const need = this.setup.consentFor(provider);
    if (need) throw Object.assign(new AgentError(need.message, 409), { code: "ai_consent", provider: need.provider });
  }

  /** In the iPhone app: the provider a message in this chat would go to, when the person hasn't agreed to it yet. */
  consentNeeded(convId: string, model?: string | null) {
    if (!this.etude.requireAiConsent) return null;
    return this.setup.consentFor(this.setup.brainFor(this.conversationMeta(convId), model).provider);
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

  private async readAttachment(convId: string, args: Record<string, unknown>): Promise<string> {
    return this.files.readAttachment(convId, args);
  }

  private async execute(call: ToolCall, convId: string, turn: Turn, input: SendInput, items: AgentItem[], emit: (e: AgentEvent) => void, beforeWrite: () => void) {
    return executeTool(call, {
      etude: this.etude,
      attachmentDir: this.attachmentDir,
      attachmentName: (file) => this.attachment(convId, file).name,
      readAttachment: (args) => this.readAttachment(convId, args),
      requestLook: (call, mode) => askLook(turn, call, mode, emit),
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
    let brain: ReturnType<AgentSetup["brainFor"]>;
    let user: ReturnType<AgentStorage["saveUser"]>;
    let turn: Turn;
    try {
      const text = String(input.text ?? "").trim();
      if (!text && !input.attachments?.length) throw new AgentError("write a message");
      const named = this.files.ready(convId, input.attachments ?? []);
      // Without a PDF to read, the turn is registered before `send` first yields.
      atts = named instanceof Promise ? await named : named;
      const harnessPick = input.controls?.harness;
      brain = this.setup.brainFor(conv, harnessPick ? `agent:${harnessPick}` : input.model);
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
    emit = this.streams.record(turn.id, emit);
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
      const clearCmd = /^\/clear\s*$/i.test(text) && !(agentDef && this.pickers.agentCommands(agentDef, convId).some((k) => k.toLowerCase() === "clear"));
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
      const compact = provider && !agentDef && !clearCmd ? this.context.compactRequest(convId, uid, text, history) : null;
      let compacted = 0;
      if (provider && compact) {
        const r = await this.context.compactForTurn(convId, uid, provider, compact, { turn, items, emit });
        compacted = r.compacted;
        history = r.history ?? history;
        error = r.error;
        stopped = r.stopped;
        finalText = r.text ?? finalText;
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
      if (provider && !compact?.command && !clearCmd && !stopped) {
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
        settleTools(items, cut);
        // An agent on this computer can point at files (a picture it made, a voice note): the chat keeps a copy.
        const said = items.filter((i) => i.type === "text").map((i) => i.text).join("\n\n");
        const shown = agentDef ? keepShown(said, this.shownDir(convId)) : {};
        const content = replyContent({
          text: finalText || said, items, changed, error, stopped, cut, shown,
          llm: !cut && state ? savedExchanges(state.messages.slice(history.length + 1)) : [],
          model: state?.modelName || modelName || provider?.model || "",
          ms: Date.now() - t0,
          modelRef: model ?? this.feedbackRef() ?? undefined,
          changes: state?.changes,
          usage: state?.usage ?? usage,
        });
        const boundary = clearCmd ? "clear" : compact?.command && compacted ? "compact" : undefined;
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
            commands: () => this.pickers.keptCommands(agentDef).map((c) => c.name),
            safeOptions: (options) => this.pickers.safeOptions(options),
            rememberControls: (options) => this.pickers.rememberControls(agentDef, options),
            controls: (conn, sid) => this.pickers.withHarness(profile, { model: null }, this.pickers.controlsOf(conn, sid, agentDef), convId),
            context: (server, { customCwd, fresh, sessionId }) => this.acpContext(input.page, server, profile, input.view, customCwd, { fresh, sessionId, deferMark: true }),
            guideSent: this.guideSent,
            tutorSent: this.tutorSent,
            shownDir: this.shownDir(convId),
            version: () => Number(this.etude.db.get<{ v: number }>("SELECT data_version AS v FROM pragma_data_version")!.v),
            snapshotFile: () => snapshot || null,
            changedSince: (file) => this.changedSince(file),
            assertEnabled: () => this.assertEnabled(),
            permission: () => this.assistantOff() ? null : this.permission(),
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
      this.streams.finish(turn.id);
    }
  }

  // ------------------------------------------------------------ external agents (ACP)

  private acpContext(...args: Parameters<AgentContext["acpText"]> extends [unknown, ...infer Rest] ? Rest : never): string {
    return this.context.acpText({ guide: this.guideSent, tutor: this.tutorSent }, ...args);
  }

  // ------------------------------------------------------------ a chat's pickers (model, effort, speed)

  /** ACP session IDs that have already received the full `<etude-tutor>` playbook. */
  private tutorSent = new Set<string>();
  /** ACP session IDs that have already received the `showGuide(true)` rendering manual. */
  private guideSent = new Set<string>();

  async controls(convId: string | null, profileId?: string | null, warm = false, harness?: string | null): Promise<ChatControls> {
    return this.pickers.controls(convId, profileId, warm, harness);
  }

  async refreshControls(convId: string | null, profileId?: string | null, harness?: string | null): Promise<ChatControls> {
    return this.pickers.refreshControls(convId, profileId, harness);
  }

  async setControl(convId: string, id: string, value: string, confirmed = false): Promise<ChatControls> {
    return this.pickers.setControl(convId, id, value, confirmed);
  }

  /** The chat's own session with its agent: still open in this process, reloaded if the agent can, else a new one. */
  private async acpSession(def: AcpAgentDef, convId: string, signal?: AbortSignal): Promise<OpenSession> {
    let row = this.store.session(convId);
    const session = await this.pickers.open(def, () => (row = this.store.session(convId)), signal);
    if (!session.fresh) return session;
    // The session this chat had is over, so nothing asks what it was told.
    if (row.acp_session) {
      this.tutorSent.delete(row.acp_session);
      this.guideSent.delete(row.acp_session);
    }
    this.store.setSession(convId, def.id, session.sessionId);
    return session;
  }

}
