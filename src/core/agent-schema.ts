// The Ask chat tables, in a leaf module of their own so Sync can create them before installing its triggers.
import type { Db } from "./db.ts";
import type { SqlConnection } from "./sql.ts";

export const AGENT_SCHEMA = `
CREATE TABLE IF NOT EXISTS agent_conversations (
  id TEXT PRIMARY KEY, title TEXT NOT NULL DEFAULT '', model TEXT, created TEXT NOT NULL, updated TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS agent_messages (
  id INTEGER PRIMARY KEY, conversation_id TEXT NOT NULL REFERENCES agent_conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL, content TEXT NOT NULL, created TEXT NOT NULL, snapshot TEXT, undone INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS agent_messages_conv ON agent_messages(conversation_id, id);
CREATE INDEX IF NOT EXISTS agent_messages_undone_conv ON agent_messages(undone, conversation_id);
CREATE TABLE IF NOT EXISTS agent_kv (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

/** Creates the agent chat tables and adds columns introduced in later versions. */
export function ensureAgentTables(sql: SqlConnection) {
  sql.exec(AGENT_SCHEMA);
  const cols = (sql.prepare("PRAGMA table_info(agent_conversations)").all() as { name: string }[]).map((c) => c.name);
  if (!cols.includes("auto_title")) sql.exec("ALTER TABLE agent_conversations ADD COLUMN auto_title INTEGER NOT NULL DEFAULT 1");
  // An external agent's own session for the chat (ACP), so it can pick the conversation up again.
  if (!cols.includes("acp_agent")) sql.exec("ALTER TABLE agent_conversations ADD COLUMN acp_agent TEXT");
  if (!cols.includes("acp_session")) sql.exec("ALTER TABLE agent_conversations ADD COLUMN acp_session TEXT");
  // Who the chat is with (settings.agentProfiles); older chats have none and belong to Minimi.
  if (!cols.includes("profile")) sql.exec("ALTER TABLE agent_conversations ADD COLUMN profile TEXT");
  // Pinned to the top of the chat list.
  if (!cols.includes("pinned")) sql.exec("ALTER TABLE agent_conversations ADD COLUMN pinned INTEGER NOT NULL DEFAULT 0");
  // Per-chat working folder for external agents (overrides the agent profile's default cwd).
  if (!cols.includes("cwd")) sql.exec("ALTER TABLE agent_conversations ADD COLUMN cwd TEXT");
}

/** Creates the agent chat tables on a Db instance. */
export function ensureAgentSchema(db: Db) {
  ensureAgentTables(db.sql);
}
