import { randomUUID } from "node:crypto";
import { existsSync, rmSync } from "node:fs";
import { basename } from "node:path";
import type { Db } from "./db.ts";
import type { SqlConnection, SqlValue } from "./sql.ts";
import { KEEP_SNAPSHOTS, restoreSnapshot, snapshotBlockReason } from "./agent-snapshots.ts";
import { ensureAgentSchema } from "./agent-schema.ts";
import { MINIMI_PROFILE_ID } from "./agent-profiles.ts";
import { compactableMessages, compactMessage, deferredItems, shownMessage } from "./agent-history.ts";
import { AgentError, type AgentMessage, type AssistantContent, type ContextUse, type Conversation, type SideOrigin, type UserContent } from "./agent-types.ts";

export type SessionRow = { acp_agent: string | null; acp_session: string | null; cwd: string | null };
type ConversationRow = SessionRow & Pick<Conversation, "id" | "title" | "model" | "created" | "updated"> & {
  auto_title: number;
  profile: string | null;
  pinned: number;
};
type MessageRow = Pick<AgentMessage, "id" | "role" | "created" | "snapshot"> & {
  conversation_id: string;
  content: string;
  undone: number;
};

interface UserWrite {
  text: string;
  attachments: UserContent["attachments"];
  replace?: number;
  model?: string;
  /** Only an explicit model pick updates the preference. A harness switch is local to the chat. */
  modelBase?: string | null;
}

export class AgentStorage {
  readonly sql: SqlConnection;
  private readonly database: Db;
  private ready = false;

  constructor(db: Db) {
    this.database = db;
    this.sql = db.sql;
    this.ensureSchema();
  }

  private ensureSchema() {
    ensureAgentSchema(this.database);
    this.database.afterCommit(() => { this.ready = true; }, this);
  }

  // Keep the Agent and its live sessions even if its first transaction was rolled back.
  private get db() {
    if (!this.ready) this.ensureSchema();
    return this.database;
  }

  all<T = Record<string, unknown>>(q: string, ...p: SqlValue[]) {
    return this.db.all<T>(q, ...p);
  }

  get<T = Record<string, unknown>>(q: string, ...p: SqlValue[]) {
    return this.db.get<T>(q, ...p);
  }

  run(q: string, ...p: SqlValue[]) {
    return this.db.run(q, ...p);
  }

  kv(key: string): string | null {
    return this.get<{ value: string }>("SELECT value FROM agent_kv WHERE key = ?", key)?.value ?? null;
  }

  setKv(key: string, value: string | null) {
    if (value === null) this.run("DELETE FROM agent_kv WHERE key = ?", key);
    else this.run("INSERT INTO agent_kv (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", key, value);
  }

  private conv(row: ConversationRow): Conversation {
    return {
      id: row.id,
      title: row.title,
      autoTitle: row.auto_title !== 0,
      model: row.model ?? null,
      created: row.created,
      updated: row.updated,
      profile: row.profile || MINIMI_PROFILE_ID,
      ...(row.pinned ? { pinned: true } : {}),
      ...(row.acp_session ? { acpSession: row.acp_session } : {}),
      ...(row.cwd ? { cwd: row.cwd } : {}),
    };
  }

  createConversation(ref: string | null, profile: string, cwd: string | null): Conversation {
    const id = randomUUID().slice(0, 8);
    const t = new Date().toISOString();
    this.run("INSERT INTO agent_conversations (id, title, model, created, updated, profile, cwd) VALUES (?, '', ?, ?, ?, ?, ?)", id, ref, t, t, profile, cwd);
    return this.conversation(id);
  }

  setCwd(id: string, cwd: string | null) {
    this.run("UPDATE agent_conversations SET cwd = ?, acp_session = NULL WHERE id = ?", cwd, id);
    return this.conversationMeta(id);
  }

  session(id: string): SessionRow {
    return this.get<SessionRow>("SELECT acp_agent, acp_session, cwd FROM agent_conversations WHERE id = ?", id)
      ?? { acp_agent: null, acp_session: null, cwd: null };
  }

  setSession(id: string, agentId: string, sessionId: string) {
    this.run("UPDATE agent_conversations SET acp_agent = ?, acp_session = ? WHERE id = ?", agentId, sessionId, id);
  }

  sessionConversations(agentId: string, sessionId: string) {
    return this.all<{ id: string }>("SELECT id FROM agent_conversations WHERE acp_agent = ? AND acp_session = ?", agentId, sessionId);
  }

  linkedSessions() {
    return this.all<SessionRow & { id: string }>(
      "SELECT id, acp_agent, acp_session, cwd FROM agent_conversations WHERE acp_agent IS NOT NULL AND acp_session IS NOT NULL ORDER BY updated DESC",
    );
  }

  conversationModel(id: string) {
    return this.get<{ model: string | null }>("SELECT model FROM agent_conversations WHERE id = ?", id);
  }

  replyContents(id: string, messageId?: number) {
    return messageId
      ? this.all<{ content: string }>("SELECT content FROM agent_messages WHERE conversation_id = ? AND role = 'assistant' AND id = ?", id, messageId)
      : this.all<{ content: string }>("SELECT content FROM agent_messages WHERE conversation_id = ? AND role = 'assistant' ORDER BY id DESC", id);
  }

  deleteConversation(id: string) {
    return this.db.tx(() => {
      const session = this.session(id);
      this.run("DELETE FROM agent_conversations WHERE id = ?", id);
      for (const key of ["compact", "cleared", "btw"]) this.setKv(`${key}:${id}`, null);
      return session;
    });
  }

  /** Pins a chat to the top of the list, or lets it go back among the others. Its place in time doesn't change. */
  pinConversation(id: string, pinned: boolean): Conversation {
    this.conversationMeta(id);
    this.run("UPDATE agent_conversations SET pinned = ? WHERE id = ?", pinned ? 1 : 0, id);
    return this.conversationMeta(id);
  }

  /** Chats whose title or words (yours and the replies') have `q`, newest first, each with the bit that matched. */
  searchConversations(q: string, limit = 40): { id: string; snippet: string; role: "title" | "user" | "assistant" }[] {
    const needle = String(q ?? "").replace(/\s+/g, " ").trim().toLowerCase();
    if (!needle) return [];
    const out = new Map<string, { id: string; snippet: string; role: "title" | "user" | "assistant" }>();
    for (const c of this.listConversations()) if (c.title.toLowerCase().includes(needle)) out.set(c.id, { id: c.id, snippet: c.title, role: "title" });
    const like = `%${needle.replace(/[\\%_]/g, (m) => "\\" + m)}%`;
    const rows = this.all<{ conv: string; role: string; content: string }>("SELECT m.conversation_id AS conv, m.role, m.content FROM agent_messages m JOIN agent_conversations c ON c.id = m.conversation_id WHERE m.undone = 0 AND lower(m.content) LIKE ? ESCAPE '\\' ORDER BY c.updated DESC, m.id DESC LIMIT 3000", like);
    for (const r of rows) {
      if (out.size >= limit) break;
      const prev = out.get(r.conv);
      if (prev && prev.role !== "title") continue;
      let text = "";
      try {
        text = String(JSON.parse(r.content)?.text ?? "");
      } catch {
        continue;
      }
      const at = text.toLowerCase().indexOf(needle);
      if (at < 0) continue;
      const from = Math.max(0, at - 36);
      const flat = (s: string) => s.replace(/\s+/g, " ");
      const snippet = (from > 0 ? "…" : "") + flat(text.slice(from, at + needle.length + 64)).trim() + (at + needle.length + 64 < text.length ? "…" : "");
      // A title hit stays first; the words add what was said.
      out.set(r.conv, prev ? { ...prev, snippet: `${prev.snippet} · ${snippet}`, role: prev.role } : { id: r.conv, snippet, role: r.role === "user" ? "user" : "assistant" });
    }
    return [...out.values()].slice(0, limit);
  }

  listConversations(): Conversation[] {
    return this.all<ConversationRow>("SELECT * FROM agent_conversations ORDER BY updated DESC").map((r) => this.conv(r));
  }

  /** Lightweight existence check without loading or parsing any messages. */
  hasConversation(id: string): boolean {
    return !!this.get("SELECT 1 FROM agent_conversations WHERE id = ?", id);
  }

  /** Reads a conversation's metadata row (throwing 404 if absent) without loading or parsing its messages. */
  conversationMeta(id: string): Conversation {
    const row = this.get<ConversationRow>("SELECT * FROM agent_conversations WHERE id = ?", id);
    if (!row) throw new AgentError(`no conversation "${id}"`, 404);
    return this.conv(row);
  }

  conversation(id: string): Conversation & { messages: AgentMessage[] } {
    return { ...this.conversationMeta(id), messages: this.messages(id).map(shownMessage) };
  }

  compactConversation(id: string) {
    return { ...this.conversationMeta(id), messages: this.messages(id).map(compactMessage) };
  }

  /** An edit can delete the last rows and SQLite can reuse their ids. Check the original timestamp too. */
  messageWork(convId: string, messageId: number, created?: string) {
    if (!Number.isSafeInteger(messageId) || !created) throw new AgentError("invalid message");
    const row = this.get<{ content: string }>("SELECT content FROM agent_messages WHERE conversation_id = ? AND id = ? AND created = ? AND role = 'assistant'", convId, messageId, created);
    if (!row) throw new AgentError("no such reply", 404);
    const { items } = JSON.parse(row.content) as AssistantContent;
    return deferredItems(items);
  }

  /** Where a side chat came from, waiting for its first message; taken (once) as that message is saved. */
  private pendingOrigin(convId: string): SideOrigin | null {
    const raw = this.kv(`btw:${convId}`);
    if (!raw) return null;
    try {
      const j = JSON.parse(raw);
      return j && typeof j.from === "string" ? { from: j.from, title: String(j.title ?? ""), context: String(j.context ?? "") } : null;
    } catch {
      return null;
    }
  }

  /** Names a conversation by hand; automatic titles stop for it. */
  renameConversation(id: string, title: string): Conversation {
    this.conversationMeta(id);
    const t = String(title ?? "").replace(/\s+/g, " ").trim().slice(0, 80);
    if (!t) throw new AgentError("the title is empty");
    this.run("UPDATE agent_conversations SET title = ?, auto_title = 0 WHERE id = ?", t, id);
    return this.conversationMeta(id);
  }

  setConversationModel(id: string, model: string, base?: string | null) {
    this.run("UPDATE agent_conversations SET model = ? WHERE id = ?", model, id);
    if (base !== undefined) {
      this.setKv("lastModel", model);
      this.setKv("lastModelBase", JSON.stringify(base));
    }
  }

  autoTitle(id: string, title: string): Conversation | null {
    const result = this.run("UPDATE agent_conversations SET title = ? WHERE id = ? AND auto_title != 0", title, id);
    return result.changes ? this.conversationMeta(id) : null;
  }

  messages(convId: string, before?: number): AgentMessage[] {
    const rows = before === undefined
      ? this.all<MessageRow>("SELECT * FROM agent_messages WHERE conversation_id = ? ORDER BY id", convId)
      : this.all<MessageRow>("SELECT * FROM agent_messages WHERE conversation_id = ? AND id < ? ORDER BY id", convId, before);
    const eligible = rows.some(r => r.snapshot && !r.undone) && !snapshotBlockReason(this.db);
    return rows.map((r) => this.message(r, eligible));
  }

  private message(r: MessageRow, eligible: boolean): AgentMessage {
    const content = JSON.parse(r.content) as AgentMessage["content"];
    if (r.role === "assistant" && content && typeof content === "object") {
      const reply = content as AssistantContent;
      if (!Array.isArray(reply.items)) reply.items = typeof reply.text === "string" && reply.text ? [{ type: "text", text: reply.text }] : [];
      if (!Array.isArray(reply.llm)) reply.llm = [];
    }
    const snap = r.snapshot;
    return {
      id: r.id,
      conversationId: r.conversation_id,
      role: r.role,
      content,
      created: r.created,
      snapshot: snap ? basename(snap) : null,
      undone: !!r.undone,
      canUndo: eligible && r.role === "assistant" && !r.undone && !!snap && existsSync(snap),
    };
  }

  private messageById(id: number, eligible = false) {
    const row = this.get<MessageRow>("SELECT * FROM agent_messages WHERE id = ?", id);
    if (!row) throw new AgentError("message was not saved");
    return this.message(row, eligible);
  }

  userCount(id: string) {
    return this.get<{ n: number }>("SELECT COUNT(*) AS n FROM agent_messages WHERE conversation_id = ? AND role = 'user'", id)?.n ?? 0;
  }

  /** Rewind only inside saveUser. The old session still belongs to the chat until commit. */
  private rewind(convId: string, messageId: number) {
    const row = this.get<Pick<MessageRow, "role" | "content">>("SELECT role, content FROM agent_messages WHERE id = ? AND conversation_id = ?", messageId, convId);
    if (!row) throw new AgentError("that message isn't in this conversation", 404);
    if (row.role !== "user") throw new AgentError("only the user's own messages can be edited");
    this.run("DELETE FROM agent_messages WHERE conversation_id = ? AND id >= ?", convId, messageId);
    if (this.clearedAt(convId) >= messageId) this.setKv(`cleared:${convId}`, null);
    if ((this.compaction(convId)?.upTo ?? 0) >= messageId) this.setKv(`compact:${convId}`, null);
    const session = this.session(convId);
    if (session.acp_session) this.run("UPDATE agent_conversations SET acp_session = NULL WHERE id = ?", convId);
    // Server-only side context must survive an edit, even though the client never sees it.
    let origin: SideOrigin | undefined;
    try {
      const content = JSON.parse(row.content) as UserContent;
      if (typeof content?.btw?.from === "string") origin = content.btw;
    } catch {
      // An unreadable old message can still be replaced.
    }
    return { origin, session };
  }

  saveUser(id: string, { text, attachments, replace, model, modelBase }: UserWrite) {
    // Db.tx joins an enclosing transaction. Never hand out a session for disposal before its commit.
    if (replace !== undefined && this.sql.isTransaction) throw new AgentError("cannot edit a message inside another transaction", 409);
    return this.db.tx(() => {
      const conv = this.conversationMeta(id);
      const edit = replace === undefined ? undefined : this.rewind(id, replace);
      if (model && model !== conv.model) this.setConversationModel(id, model, modelBase);
      const empty = !this.get("SELECT 1 FROM agent_messages WHERE conversation_id = ? LIMIT 1", id);
      const pending = empty ? this.pendingOrigin(id) : null;
      const origin = edit?.origin ?? pending;
      const content: UserContent = { text, attachments, ...(origin ? { btw: origin } : {}) };
      const now = new Date().toISOString();
      const inserted = this.run("INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, 'user', ?, ?)", id, JSON.stringify(content), now);
      if (!inserted.changes) throw new AgentError("message was not saved");
      if (pending) this.setKv(`btw:${id}`, null);
      const title = !conv.title || (edit && empty && conv.autoTitle)
        ? (text || attachments[0]?.name || "New chat").replace(/\s+/g, " ").slice(0, 60)
        : conv.title;
      if (!this.run("UPDATE agent_conversations SET title = ?, updated = ? WHERE id = ?", title, now, id).changes) throw new AgentError("conversation was not updated");
      const message = this.messageById(Number(inserted.lastInsertRowid));
      return { message: shownMessage(message), content, conversation: this.conversationMeta(id), detached: edit?.session };
    });
  }

  private readonly obsoleteSnapshots = new Set<string>();

  private cleanSnapshots(obsolete: string | null) {
    if (obsolete) this.obsoleteSnapshots.add(obsolete);
    for (const file of this.obsoleteSnapshots) {
      try {
        rmSync(file, { force: true });
        this.obsoleteSnapshots.delete(file);
      } catch {
        // A busy snapshot can wait for the next reply. Normal snapshot rotation also prunes old files.
        if (this.obsoleteSnapshots.size > KEEP_SNAPSHOTS) this.obsoleteSnapshots.delete(file);
      }
    }
  }

  saveReply(id: string, content: AssistantContent, snapshot: string | null, boundary?: "clear" | "compact") {
    return this.db.tx(() => {
      const now = new Date().toISOString();
      const keep = snapshot && content.changed && !snapshotBlockReason(this.db) ? snapshot : null;
      if (snapshot || this.obsoleteSnapshots.size) this.db.afterCommit(() => {
        if (keep) this.obsoleteSnapshots.delete(keep);
        this.cleanSnapshots(keep ? null : snapshot);
      });
      const inserted = this.run("INSERT INTO agent_messages (conversation_id, role, content, created, snapshot) VALUES (?, 'assistant', ?, ?, ?)", id, JSON.stringify(content), now, keep);
      if (!inserted.changes) throw new AgentError("reply was not saved");
      const message = this.messageById(Number(inserted.lastInsertRowid), !!keep);
      this.run("UPDATE agent_conversations SET updated = ? WHERE id = ?", now, id);
      if (boundary === "clear") this.setKv(`cleared:${id}`, String(message.id));
      if (boundary === "compact") {
        const prev = this.compaction(id);
        if (prev) this.setCompaction(id, message.id, prev.summary);
      }
      return message;
    });
  }

  clearContext(id: string) {
    this.setKv(`compact:${id}`, null);
    this.run("UPDATE agent_conversations SET acp_session = NULL WHERE id = ?", id);
  }

  setCompaction(id: string, upTo: number, summary: string) {
    this.setKv(`compact:${id}`, JSON.stringify({ upTo, summary }));
  }

  /** The last message before the chat's latest /clear (0 when it was never cleared): the brain hears nothing up to it. */
  clearedAt(convId: string): number {
    return Number(this.kv(`cleared:${convId}`) ?? 0) || 0;
  }

  /** Where a compacted chat's summary stops: the messages up to `upTo` are in `summary`. */
  compaction(convId: string): { upTo: number; summary: string } | null {
    const raw = this.kv(`compact:${convId}`);
    if (!raw) return null;
    try {
      const j = JSON.parse(raw);
      return j && typeof j.upTo === "number" && typeof j.summary === "string" ? j : null;
    } catch {
      return null;
    }
  }

  compactableRows(convId: string, opts: { before?: number; keep?: number }): AgentMessage[] {
    const prev = this.compaction(convId);
    const cleared = this.clearedAt(convId);
    return compactableMessages(this.messages(convId), cleared, prev, opts);
  }

  /** The context window after the chat's latest reply that reported it (since any /clear or /compact). */
  lastUsage(convId: string): ContextUse | undefined {
    const floor = Math.max(this.clearedAt(convId), this.compaction(convId)?.upTo ?? 0);
    const rows = this.all<{ content: string }>("SELECT content FROM agent_messages WHERE conversation_id = ? AND role = 'assistant' AND id > ? ORDER BY id DESC LIMIT 8", convId, floor);
    for (const r of rows) {
      const u = (JSON.parse(r.content) as AssistantContent).usage;
      if (u) return u;
    }
    return undefined;
  }

  undoTarget(convId: string, messageId?: number) {
    this.conversationMeta(convId);
    if (messageId !== undefined && (!Number.isSafeInteger(messageId) || messageId <= 0)) throw new AgentError("messageId must be a positive integer");
    const row = messageId
      ? this.get<MessageRow>("SELECT * FROM agent_messages WHERE id = ? AND conversation_id = ?", messageId, convId)
      : this.get<MessageRow>("SELECT * FROM agent_messages WHERE conversation_id = ? AND role = 'assistant' AND snapshot IS NOT NULL AND undone = 0 ORDER BY id DESC LIMIT 1", convId);
    if (!row) throw new AgentError(messageId ? `no message ${messageId} in this conversation` : "nothing to undo in this conversation", 404);
    if (row.undone) throw new AgentError("those changes were already undone", 409);
    if (!row.snapshot) throw new AgentError("that reply didn't change anything", 409);
    if (!existsSync(row.snapshot)) throw new AgentError("that snapshot is gone (only the last 10 are kept)", 410);
    return { id: row.id, snapshot: row.snapshot };
  }

  markUndone(from: number) {
    const later: number[] = [];
    for (const { id } of this.all<{ id: number }>("SELECT id FROM agent_messages WHERE role = 'assistant' AND snapshot IS NOT NULL AND undone = 0 AND id >= ? ORDER BY id", from)) {
      this.run("UPDATE agent_messages SET undone = 1 WHERE id = ?", id);
      later.push(id);
    }
    return later;
  }

  /** Restores the snapshot of a reply `undoTarget` found, and marks that reply and later ones undone. */
  undoTurn(row: ReturnType<AgentStorage["undoTarget"]>, convId: string, messageId: number | undefined, invalidateCaches: () => void): { restored: string; undone: number[] } {
    let later: number[] = [];
    restoreSnapshot(this.db, row.snapshot, invalidateCaches, () => {
      // The selected turn may have been undone, removed or superseded while waiting for the lock.
      let target;
      try {
        target = this.undoTarget(convId, messageId);
      } catch (error) {
        if (!(error instanceof AgentError)) throw error;
        throw new AgentError(error.message, 409);
      }
      if (target.id !== row.id || target.snapshot !== row.snapshot) {
        throw new AgentError("The undo target changed. Refresh the conversation and try again.", 409);
      }
      later = this.markUndone(row.id);
    });
    return { restored: basename(row.snapshot), undone: later };
  }
}
