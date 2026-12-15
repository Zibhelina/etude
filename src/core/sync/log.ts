import type { Db, Row } from "../db.ts";
import { EtudeError } from "../errors.ts";
import { ensureAgentSchema } from "../agent-schema.ts";
import { checkProfiles, MINIMI_PROFILE, MINIMI_PROFILE_ID } from "../agent-profiles.ts";
import { MINIMI_FACE_DEFAULT } from "../minimi.ts";
import { relationRegisters } from "../database-relations.ts";
import { ensureNotesSchema } from "../notes-schema.ts";
import { DEFAULT_THEME } from "../themes.ts";

export type Stamp = [number, number, string];
export function tick(last: Stamp, remote?: Stamp, now = Date.now()): Stamp {
  const wall = Math.max(now, last[0], remote?.[0] ?? 0);
  const count = wall === last[0] && wall === remote?.[0] ? Math.max(last[1], remote[1]) + 1 : wall === last[0] ? last[1] + 1 : wall === remote?.[0] ? remote[1] + 1 : 0;
  return [wall, count, last[2]];
}
export const compare = (a: Stamp, b: Stamp) => a[0] - b[0] || a[1] - b[1] || a[2].localeCompare(b[2]);
export type Change = { v: 1; table: string; key: string; stamp: Stamp; fields: Record<string, unknown>; deleted?: boolean };
export const TABLES = ["presets", "decks", "types", "schedulers", "type_folders", "type_placement", "items", "cards", "attempts", "reviews", "tag_meta", "settings", "type_assets", "notes", "agent_conversations", "agent_messages"];
const UUID_TABLES = ["decks", "cards", "attempts", "reviews", "agent_messages"];
/** The note columns a write to which syncs. When this device last opened a note is its own. */
const NOTE_FIELDS = ["parent_id", "title", "icon", "doc", "text", "position", "archived", "created", "updated", "look", "kind", "scene", "file", "pinned"];
/** Notes whose body is text kept as written; every other kind's text is worked out from its body on each device. */
const CONTENT_KINDS = ["file", "web"];
/** The card columns that sync; the schedule is replayed from reviews instead. */
const CARD_FIELDS = ["item_id", "face", "suspended", "buried_until", "sync_reset", "sync_due", "sync_due_at"];
/** The Ask conversation columns that sync. Machine-local ACP harness bindings stay on the device that owns them. */
const CONV_FIELDS = ["title", "model", "created", "updated", "auto_title", "profile", "pinned"];
/** The Ask message columns that sync. Local DB undo snapshots stay on the device that made them. */
const MSG_FIELDS = ["conversation_id", "role", "content", "created", "undone"];
const q = (s: string) => `'${s.replaceAll("'", "''")}'`;
const id = (s: string) => `"${s}"`;
/** Register fields that point at another entity. The partial index needs this exact term in each query that uses it. */
const REF = "field IN ('/deck_id','/preset_id','/item_id','/card_id','/review_id','/attempt_id','/type','/conversation_id')";
/** Fields a card's schedule depends on, by table. A change to one is recorded with its key, so the projection replays the cards it reaches. */
export const SCHEDULING: Record<string, string[]> = {
  decks: ["/name", "/preset_id", "/config"],
  presets: ["/config"],
  items: ["/deck_id", "/type", "/created"],
  types: ["/def/scheduler", "/def/schedulerOptions"],
  settings: ["/value/dayStartHour", "/value/desiredRetention", "/value/learningSteps", "/value/relearningSteps"],
};
const SETTINGS = new Set([
  "dayStartHour",
  "learnAheadMinutes",
  "newPerDay",
  "reviewsPerDay",
  "desiredRetention",
  "learningSteps",
  "relearningSteps",
  "newOrder",
  "reviewOrder",
  "newMix",
  "burySiblings",
  "buryReviewSiblings",
  "newCardsIgnoreReviewLimit",
  "leechThreshold",
  "leechAction",
  "maxAnswerSeconds",
  "audioAutoplay",
  "showButtonIntervals",
  "showRemainingCount",
  "showCardTimer",
  "spaceAnswersCard",
  "audioInterruptOnAnswer",
  "minimalReviewChrome",
  "reduceMotion",
  "theme",
  "themes",
  "typePrefs",
  "fun",
  "minimi",
  "minimiFace",
  "accent",
  "avatar",
  "banner",
  "name",
  "vim",
  "sounds",
  "holiday",
  "holidayDecor",
  "holidaySnow",
  "agentProfiles",
  "agentProfile",
  "hiddenAuthors",
]);
export const safeSettings = (s: any) => Object.fromEntries(Object.entries(s ?? {}).filter(([k]) => SETTINGS.has(k)));
const DEFAULT_SYNC_SETTINGS = {
  dayStartHour: 4,
  learnAheadMinutes: 20,
  newPerDay: 20,
  reviewsPerDay: 200,
  desiredRetention: 0.9,
  learningSteps: ["1m", "10m"],
  relearningSteps: ["10m"],
  newOrder: "added",
  reviewOrder: "due",
  newMix: "mix",
  burySiblings: true,
  buryReviewSiblings: false,
  newCardsIgnoreReviewLimit: true,
  leechThreshold: 8,
  leechAction: "tag",
  maxAnswerSeconds: 60,
  audioAutoplay: true,
  showButtonIntervals: true,
  showRemainingCount: true,
  showCardTimer: false,
  spaceAnswersCard: true,
  audioInterruptOnAnswer: true,
  minimalReviewChrome: false,
  reduceMotion: "system",
  theme: DEFAULT_THEME,
  themes: [],
  typePrefs: {},
  fun: true,
  minimi: "",
  minimiFace: MINIMI_FACE_DEFAULT,
  accent: null,
  avatar: null,
  banner: null,
  name: "",
  vim: false,
  sounds: true,
  holiday: "auto",
  holidayDecor: "few",
  holidaySnow: false,
  agentProfiles: checkProfiles([MINIMI_PROFILE]).map(({ personality: _, ...p }) => p),
  agentProfile: MINIMI_PROFILE_ID,
  hiddenAuthors: {},
};

/**
 * Strips bulky/machine-local fields (`items` tool traces, `llm` replay turns) from an assistant message's JSON
 * content so Sync carries compact chat history while keeping `shown` file references for synced attachments.
 * User messages pass through as-is.
 */
export function compactMessageContent(role: string, raw: string): string {
  if (role !== "assistant" || typeof raw !== "string") return raw;
  let parsed: any;
  try { parsed = JSON.parse(raw); } catch { return raw; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return raw;
  if (!("text" in parsed) && !("items" in parsed)) return raw;
  let text = typeof parsed.text === "string" ? parsed.text : "";
  if (!text && Array.isArray(parsed.items)) {
    text = parsed.items
      .filter((i: any) => i && i.type === "text" && typeof i.text === "string")
      .map((i: any) => i.text)
      .join("\n\n");
  }
  const out: Record<string, unknown> = {
    text,
    model: typeof parsed.model === "string" ? parsed.model : "",
    ms: typeof parsed.ms === "number" && Number.isFinite(parsed.ms) ? parsed.ms : 0,
    changed: !!parsed.changed,
  };
  if (typeof parsed.modelRef === "string") out.modelRef = parsed.modelRef;
  if (Array.isArray(parsed.changes) && parsed.changes.length) out.changes = parsed.changes;
  if (typeof parsed.error === "string") out.error = parsed.error;
  if (parsed.stopped) out.stopped = true;
  if (parsed.cut) out.cut = true;
  if (parsed.usage && typeof parsed.usage === "object") out.usage = parsed.usage;
  if (parsed.shown && typeof parsed.shown === "object" && !Array.isArray(parsed.shown)) {
    const entries = Object.entries(parsed.shown)
      .filter((e): e is [string, string] => typeof e[1] === "string" && /^[\w.-]+$/.test(e[1]))
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    if (entries.length) out.shown = Object.fromEntries(entries);
  }
  return JSON.stringify(out);
}

/** Restores `items`/`llm` arrays on a compacted assistant message so UI renderers and history replay work seamlessly. */
export function expandMessageContent(role: string, raw: string): string {
  if (role !== "assistant" || typeof raw !== "string") return raw;
  let parsed: any;
  try { parsed = JSON.parse(raw); } catch { return raw; }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return raw;
  if (Array.isArray(parsed.items) && Array.isArray(parsed.llm)) return raw;
  const text = typeof parsed.text === "string" ? parsed.text : "";
  return JSON.stringify({
    ...parsed,
    text,
    items: Array.isArray(parsed.items) ? parsed.items : text ? [{ type: "text", text }] : [],
    llm: Array.isArray(parsed.llm) ? parsed.llm : [],
  });
}

function keyExpr(table: string, prefix: string) {
  if (UUID_TABLES.includes(table)) return `${prefix}.sync_id`;
  if (table === "cards") return `json_array(${prefix}.item_id,${prefix}.face)`;
  if (table === "type_assets") return `json_array(${prefix}.type_id,${prefix}.name)`;
  return `${prefix}.${({ type_folders: "path", type_placement: "type_id", tag_meta: "tag", settings: "key" } as any)[table] ?? "id"}`;
}
function rowExpr(db: Db, table: string, prefix: string) {
  const cols = db.all(`PRAGMA table_info(${id(table)})`).map(r => r.name as string).filter(c =>
    c !== "sync_id" &&
    !(UUID_TABLES.includes(table) && c === "id") &&
    !(table === "cards" && c === "id") &&
    !(table === "type_assets" && c === "bytes") &&
    !(table === "agent_conversations" && (c === "acp_agent" || c === "acp_session" || c === "cwd")) &&
    !(table === "agent_messages" && c === "snapshot"),
  );
  return `json_object(${cols.flatMap(c => {
    let expr = `${prefix}.${id(c)}`;
    if (c === "deck_id") expr = `(SELECT sync_id FROM decks WHERE id=${expr})`;
    if (c === "card_id") expr = `(SELECT sync_id FROM cards WHERE id=${expr})`;
    if (c === "attempt_id") expr = `(SELECT sync_id FROM attempts WHERE id=${expr})`;
    if (c === "review_id") expr = `(SELECT sync_id FROM reviews WHERE id=${expr})`;
    return [q(c), expr];
  }).join(",")})`;
}
function allowed(table: string, p: string) {
  if (table === "settings") return `${p}.key='settings'`;
  if (table === "types" || table === "schedulers") return `${p}.builtin=0`;
  return "1";
}

// Base64 of the UTF-8 JSON plus version, nonce and tag. SQLite can read byte lengths from the record header.
const wireBytes = "coalesce(octet_length(ciphertext), (octet_length(body) + 29 + 2) / 3 * 4)";

export function unsentBytes(db: Db) {
  return db.get<{ n: number }>(`SELECT coalesce(sum(${wireBytes}), 0) AS n FROM sync_events WHERE sent=0`)!.n;
}

type PendingEvent = { id: string } & ({ ciphertext: string; body: null } | { ciphertext: null; body: string });

export function pushBatch(db: Db, budget: number): PendingEvent[] {
  const pending = db.all<{ id: string; bytes: number }>(
    `SELECT id, ${wireBytes} AS bytes FROM sync_events WHERE sent=0 ORDER BY id LIMIT 200`,
  );
  const ids: string[] = [];
  for (const { id, bytes } of pending) {
    if (ids.length && bytes > budget) break;
    ids.push(id);
    budget -= bytes;
  }
  if (!ids.length) return [];
  return db.all<PendingEvent>(
    `SELECT id, ciphertext, CASE WHEN ciphertext IS NULL THEN body END AS body
     FROM sync_events WHERE sent=0 AND id IN (SELECT value FROM json_each(?)) ORDER BY id`,
    JSON.stringify(ids),
  );
}

/** Capture SQL writes before their foreign keys or rows disappear. Triggers join the caller's transaction. */
export function install(db: Db) {
  db.sql.exec(`CREATE TABLE IF NOT EXISTS sync_control (id INTEGER PRIMARY KEY CHECK(id=1), applying INTEGER NOT NULL DEFAULT 0, device TEXT NOT NULL, wall INTEGER NOT NULL DEFAULT 0, counter INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sync_outbox (seq INTEGER PRIMARY KEY, tbl TEXT NOT NULL, key TEXT NOT NULL, old TEXT, value TEXT, wall INTEGER, counter INTEGER);
    CREATE TABLE IF NOT EXISTS sync_events (id TEXT PRIMARY KEY, body TEXT NOT NULL, ciphertext TEXT, sent INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE IF NOT EXISTS sync_registers (tbl TEXT, key TEXT, field TEXT, value TEXT, stamp TEXT NOT NULL, PRIMARY KEY(tbl,key,field));
    CREATE TABLE IF NOT EXISTS sync_deleted (tbl TEXT, key TEXT, stamp TEXT NOT NULL, PRIMARY KEY(tbl,key));
    CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS sync_blobs (hash TEXT PRIMARY KEY, name TEXT NOT NULL, bytes BLOB);
    CREATE INDEX IF NOT EXISTS sync_events_unsent ON sync_events(id) WHERE sent=0;
    CREATE TABLE IF NOT EXISTS sync_dirty (tbl TEXT NOT NULL, key TEXT NOT NULL, field TEXT NOT NULL DEFAULT '', PRIMARY KEY(tbl,key,field)) WITHOUT ROWID;
    CREATE INDEX IF NOT EXISTS sync_registers_ref ON sync_registers(tbl,field,value) WHERE ${REF};
    CREATE TABLE IF NOT EXISTS sync_replay (card TEXT PRIMARY KEY, ts TEXT, review TEXT, row TEXT NOT NULL);
    INSERT OR IGNORE INTO sync_control(id,device) VALUES(1,lower(hex(randomblob(16))));`);
  // Notes joined Sync after collections already synced: one that was set up before gets its notes sent once.
  ensureNotesSchema(db);
  const notesLate = !db.get("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='sync_notes_insert'") && !!db.get("SELECT 1 FROM sync_meta WHERE key='bootstrapped'");
  // Ask chats joined Sync after collections already synced: one that was set up before gets its chats sent once.
  ensureAgentSchema(db);
  const chatsLate = !db.get("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='sync_agent_conversations_insert'") && !!db.get("SELECT 1 FROM sync_meta WHERE key='bootstrapped'");
  // Rebuild the partial reference index when new ref fields (e.g. /conversation_id) are added.
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type='index' AND name='sync_registers_ref' AND sql LIKE '%/conversation_id%'")) {
    db.sql.exec(`DROP INDEX IF EXISTS sync_registers_ref; CREATE INDEX sync_registers_ref ON sync_registers(tbl,field,value) WHERE ${REF};`);
  }
  for (const table of UUID_TABLES) {
    if (!db.all(`PRAGMA table_info(${table})`).some(r => r.name === "sync_id")) db.sql.exec(`ALTER TABLE ${table} ADD COLUMN sync_id TEXT`);
    if (table === "cards") {
      // Assign the natural [item_id, face] identity unless another card already holds it (self-heals duplicate faces).
      const used = new Set(db.all("SELECT sync_id FROM cards WHERE sync_id IS NOT NULL").map(r => r.sync_id as string));
      for (const c of db.all("SELECT id,json_array(item_id,face) AS nat FROM cards WHERE sync_id IS NULL ORDER BY id")) {
        const nat = c.nat as string;
        if (!used.has(nat)) {
          db.run("UPDATE cards SET sync_id=? WHERE id=?", nat, c.id);
          used.add(nat);
        } else {
          const rand = db.get("SELECT lower(hex(randomblob(16))) AS id")!.id as string;
          db.run("UPDATE cards SET sync_id=? WHERE id=?", rand, c.id);
          used.add(rand);
        }
      }
    } else {
      db.run(`UPDATE ${table} SET sync_id=lower(hex(randomblob(16))) WHERE sync_id IS NULL`);
    }
    db.sql.exec(`CREATE UNIQUE INDEX IF NOT EXISTS sync_${table}_uid ON ${table}(sync_id)`);
  }
  for (const col of ["sync_reset", "sync_due", "sync_due_at"]) if (!db.all("PRAGMA table_info(cards)").some(r=>r.name===col)) db.sql.exec(`ALTER TABLE cards ADD COLUMN ${col} TEXT`);
  // A schedule changed here (a review with fuzz, a reschedule) is replayed canonically at the next sync.
  db.sql.exec(`CREATE TRIGGER IF NOT EXISTS sync_cards_replay AFTER UPDATE OF state,due,stability,difficulty,elapsed_days,scheduled_days,reps,lapses,learning_steps,last_review,sched_state ON cards
    WHEN (SELECT applying FROM sync_control WHERE id=1)=0 AND NEW.sync_id IS NOT NULL BEGIN INSERT OR IGNORE INTO sync_dirty VALUES('replay',NEW.sync_id,''); END;`);
  // Media bytes used to be kept here too; they're on disk. Type assets keep theirs for the projection.
  if (!db.get("SELECT 1 FROM sync_meta WHERE key='media_bytes'")) db.tx(() => {
    db.run("DELETE FROM sync_blobs WHERE hash NOT IN (SELECT json_extract(value,'$') FROM sync_registers WHERE tbl='type_assets' AND field='/hash') AND hash NOT IN (SELECT hash FROM type_assets)");
    db.run("INSERT INTO sync_meta VALUES('media_bytes','false')");
  });
  // Before the card trigger listed its columns, every review fired it.
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='sync_cards_update' AND sql LIKE '%UPDATE OF%'")) db.sql.exec("DROP TRIGGER IF EXISTS sync_cards_update");
  // Rebuild sync_cards_insert if it lacks the duplicate sync_id collision fallback.
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name='sync_cards_insert' AND sql LIKE '%EXISTS(%'")) db.sql.exec("DROP TRIGGER IF EXISTS sync_cards_insert");
  // Rebuild agent_conversations triggers if they still capture machine-local cwd.
  for (const op of ["insert", "update", "delete"]) {
    if (db.get("SELECT 1 FROM sqlite_master WHERE type='trigger' AND name=? AND sql LIKE '%''cwd''%'", `sync_agent_conversations_${op}`)) {
      db.sql.exec(`DROP TRIGGER IF EXISTS sync_agent_conversations_${op}`);
    }
  }
  for (const table of TABLES) {
    for (const op of ["INSERT", "UPDATE", "DELETE"]) {
      const p = op === "DELETE" ? "OLD" : "NEW";
      const key = keyExpr(table, p);
      const row = rowExpr(db, table, p);
      const uid = UUID_TABLES.includes(table);
      // INSERT assigns an identity before capturing the row. Its internal UPDATE is suppressed by the null identity.
      const assign = uid && op === "INSERT"
        ? table === "cards"
          ? "UPDATE cards SET sync_id=CASE WHEN EXISTS(SELECT 1 FROM cards WHERE sync_id=json_array(NEW.item_id,NEW.face)) THEN lower(hex(randomblob(16))) ELSE json_array(NEW.item_id,NEW.face) END WHERE id=NEW.id AND sync_id IS NULL;"
          : `UPDATE ${table} SET sync_id=lower(hex(randomblob(16))) WHERE id=NEW.id AND sync_id IS NULL;`
        : "";
      const selectRow = uid && op === "INSERT" ? rowExpr(db, table, "s") : row;
      const selectKey = uid && op === "INSERT" ? "s.sync_id" : key;
      const from = uid && op === "INSERT" ? ` FROM ${table} s WHERE s.id=NEW.id` : "";
      const updateOf =
        op !== "UPDATE" ? "" :
        table === "cards" ? ` OF ${CARD_FIELDS.join(",")}` :
        table === "notes" ? ` OF ${NOTE_FIELDS.join(",")}` :
        table === "agent_conversations" ? ` OF ${CONV_FIELDS.join(",")}` :
        table === "agent_messages" ? ` OF ${MSG_FIELDS.join(",")}` : "";
      const deleteGuard =
        op === "DELETE" && ["attempts", "reviews"].includes(table) ? "AND EXISTS(SELECT 1 FROM cards WHERE id=OLD.card_id)" :
        op === "DELETE" && table === "agent_messages" ? "AND EXISTS(SELECT 1 FROM agent_conversations WHERE id=OLD.conversation_id)" : "";
      db.sql.exec(`CREATE TRIGGER IF NOT EXISTS sync_${table}_${op.toLowerCase()} AFTER ${op}${updateOf} ON ${table}
        WHEN (SELECT applying FROM sync_control WHERE id=1)=0 AND ${op === "UPDATE" && ["types","schedulers"].includes(table) ? "(NEW.builtin=0 OR OLD.builtin=0)" : allowed(table, p)} ${uid && op === "UPDATE" ? "AND OLD.sync_id IS NOT NULL" : ""} ${deleteGuard}
        BEGIN ${assign} UPDATE sync_control SET counter=CASE WHEN wall>=CAST(unixepoch('subsec')*1000 AS INTEGER) THEN counter+1 ELSE 0 END,wall=MAX(wall,CAST(unixepoch('subsec')*1000 AS INTEGER)) WHERE id=1;
        INSERT INTO sync_outbox(tbl,key,old,value,wall,counter) SELECT ${q(table)},${selectKey},${op === "UPDATE" ? rowExpr(db, table, "OLD") : "NULL"},${op === "DELETE" ? "NULL" : selectRow},(SELECT wall FROM sync_control WHERE id=1),(SELECT counter FROM sync_control WHERE id=1)${from}; END;`);
    }
  }
  if (notesLate) db.run(`INSERT INTO sync_outbox(tbl,key,old,value) SELECT 'notes',s.id,NULL,${rowExpr(db, "notes", "s")} FROM notes s`);
  if (chatsLate) {
    db.run(`INSERT INTO sync_outbox(tbl,key,old,value) SELECT 'agent_conversations',s.id,NULL,${rowExpr(db, "agent_conversations", "s")} FROM agent_conversations s`);
    db.run(`INSERT INTO sync_outbox(tbl,key,old,value) SELECT 'agent_messages',s.sync_id,NULL,${rowExpr(db, "agent_messages", "s")} FROM agent_messages s`);
  }
}

export function muted<T>(db: Db, fn: () => T): T {
  const was = db.get("SELECT applying FROM sync_control WHERE id=1")!.applying;
  db.run("UPDATE sync_control SET applying=1 WHERE id=1");
  try { return fn(); } finally { db.run("UPDATE sync_control SET applying=? WHERE id=1", was); }
}
export function bootstrap(db: Db) {
  if (db.get("SELECT 1 FROM sync_meta WHERE key='bootstrapped'")) return;
  // If remote already synced settings into this vault, never overwrite them with a fresh device's untouched defaults.
  const hasRemoteSettings =
    !!db.get("SELECT 1 FROM sync_registers WHERE tbl='settings' AND key='settings' AND json_extract(stamp,'$[2]')<>(SELECT device FROM sync_control WHERE id=1) LIMIT 1") ||
    !!db.get("SELECT 1 FROM sync_events WHERE sent=1 AND json_extract(body,'$.table')='settings' AND json_extract(body,'$.key')='settings' LIMIT 1");
  db.tx(() => {
    for (const table of TABLES) {
      if (table === "settings" && hasRemoteSettings) continue;
      db.run(`INSERT INTO sync_outbox(tbl,key,old,value) SELECT ?,${keyExpr(table, "s")},NULL,${rowExpr(db, table, "s")} FROM ${table} s WHERE ${allowed(table, "s")}`, table);
    }
    db.run("INSERT INTO sync_meta VALUES('bootstrapped','true')");
  });
}
function flatten(value: any, path = "", out: Record<string, unknown> = {}) {
  if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length) for (const [k, v] of Object.entries(value)) flatten(v, path + "/" + k.replaceAll("~", "~0").replaceAll("/", "~1"), out);
  else out[path] = value;
  return out;
}
const DEFAULT_SYNC_SETTINGS_FLAT = flatten({ key: "settings", value: safeSettings(DEFAULT_SYNC_SETTINGS) });
function normal(table: string, raw: Row) {
  const r = { ...raw };
  if (Array.isArray(r.card_id)) r.card_id = JSON.stringify(r.card_id);
  for (const col of ["fields", "config", "def"]) if (typeof r[col] === "string") r[col] = JSON.parse(r[col]);
  if (table === "settings") r.value = safeSettings(JSON.parse(r.value));
  if (table === "items") {
    r.tags = Object.fromEntries((JSON.parse(r.tags) as string[]).map(t => [t, true]));
    delete r.title; delete r.search;
  }
  if (table === "cards") for (const k of Object.keys(r)) if (!CARD_FIELDS.includes(k)) delete r[k];
  if (table === "notes") {
    for (const k of Object.keys(r)) if (!NOTE_FIELDS.includes(k)) delete r[k];
    if (!CONTENT_KINDS.includes(r.kind)) delete r.text;
    if (r.kind === "database" && typeof r.scene === "string" && r.scene.includes('"inverseId"')) {
      r.databaseRelations = relationRegisters(JSON.parse(r.scene));
    }
  }
  if (table === "agent_conversations") {
    for (const k of Object.keys(r)) if (!CONV_FIELDS.includes(k)) delete r[k];
  }
  if (table === "agent_messages") {
    for (const k of Object.keys(r)) if (!MSG_FIELDS.includes(k)) delete r[k];
    if (typeof r.content === "string") r.content = compactMessageContent(String(r.role ?? ""), r.content);
  }
  if (table === "reviews") { delete r.card_before; delete r.due_after; delete r.state; }
  return flatten(r);
}
/**
 * Merges an event into the registers. A key whose registers changed is marked for projection in the same transaction.
 * An event for a table this version doesn't know (a newer app syncs something more) is kept in the registers like any
 * other: the projection leaves it alone, and the version that knows the table builds it from there (`fingerprint`).
 */
export function apply(db: Db, event: Change) {
  if (event.v !== 1 || typeof event.table !== "string" || !event.table || typeof event.key !== "string" || !event.fields || typeof event.fields !== "object" || !Array.isArray(event.stamp) || event.stamp.length !== 3) throw new Error("unsupported sync event");
  // JSON.parse accepts exponents outside the finite range. Reject them before the
  // register or event body can turn them into null and hide them from projection.
  if (event.table === "types") {
    JSON.stringify(event.fields, (_key, value: unknown) => {
      if (typeof value === "number" && !Number.isFinite(value)) {
        throw new EtudeError(`Sync: fix card type "${event.key}" on the source device: numbers must be finite`);
      }
      return value;
    });
  }
  let changed = false;
  const marks = new Set<string>(), watched = Object.hasOwn(SCHEDULING, event.table) ? SCHEDULING[event.table] : undefined;
  if (event.deleted) {
    const old = db.get("SELECT stamp FROM sync_deleted WHERE tbl=? AND key=?", event.table, event.key);
    if (!old || compare(event.stamp, JSON.parse(old.stamp)) > 0) { db.run("INSERT INTO sync_deleted VALUES(?,?,?) ON CONFLICT(tbl,key) DO UPDATE SET stamp=excluded.stamp", event.table, event.key, JSON.stringify(event.stamp)); changed = true; }
  }
  for (const [field, value] of Object.entries(event.fields)) {
    const old = db.get("SELECT stamp FROM sync_registers WHERE tbl=? AND key=? AND field=?", event.table, event.key, field);
    if (!old || compare(event.stamp, JSON.parse(old.stamp)) > 0) {
      db.run("INSERT INTO sync_registers VALUES(?,?,?,?,?) ON CONFLICT(tbl,key,field) DO UPDATE SET value=excluded.value,stamp=excluded.stamp", event.table, event.key, field, JSON.stringify(value), JSON.stringify(event.stamp));
      changed = true;
      for (const w of watched ?? []) if (field === w || field.startsWith(w + "/")) marks.add(w);
    }
  }
  if (changed) for (const field of ["", ...marks]) db.run("INSERT OR IGNORE INTO sync_dirty VALUES(?,?,?)", event.table, event.key, field);
}
export function localEvent(db: Db, table: string, key: string, fields: Record<string, unknown>, deleted = false, captured?: Stamp) {
  const c = db.get("SELECT * FROM sync_control WHERE id=1")!;
  const stamp = captured ?? tick([c.wall, c.counter, c.device]);
  const event: Change = { v: 1, table, key, stamp, fields, ...(deleted ? { deleted: true } : {}) };
  const eventId = `${c.device}:${stamp[0]}:${stamp[1]}`;
  apply(db, event);
  db.run("INSERT INTO sync_events(id,body) VALUES(?,?)", eventId, JSON.stringify(event));
  if (!captured) db.run("UPDATE sync_control SET wall=?,counter=? WHERE id=1", stamp[0], stamp[1]);
  return eventId;
}
/**
 * Notes in a shared space, which the space keeps in step on every member's devices (its own merge, block by block):
 * the space's notes and the notes under its root here.
 */
function sharedNotes(db: Db): (id: string) => boolean {
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='share_spaces'")) return () => false;
  const known = new Set(db.all<{ id: string }>(
    `WITH RECURSIVE down(id) AS (
       SELECT note_id FROM share_state
       UNION SELECT root_id FROM share_spaces WHERE root_id IS NOT NULL
       UNION SELECT n.id FROM notes n JOIN down ON n.parent_id=down.id
     ) SELECT id FROM down`,
  ).map(r => r.id));
  return id => known.has(id);
}
/** Many writes to one note between syncs (an editor saves every few seconds) go up as one change: from its first value to its last. */
function coalesceNotes(rows: Row[]): Row[] {
  const last = new Map<string, number>(), first = new Map<string, Row>();
  rows.forEach((r, i) => { if (r.tbl === "notes") { last.set(r.key, i); if (!first.has(r.key)) first.set(r.key, r); } });
  return rows.flatMap((r, i) => r.tbl !== "notes" ? [r] : last.get(r.key) !== i ? [] : [{ ...r, old: first.get(r.key)!.old }]);
}
export function drain(db: Db) {
  db.tx(() => {
    const outbox = db.all("SELECT * FROM sync_outbox ORDER BY seq");
    const shared = outbox.some(r => r.tbl === "notes") ? sharedNotes(db) : () => false;
    for (const r of coalesceNotes(outbox)) {
      if (r.tbl === "notes" && shared(r.key)) continue;
      // Bootstrap / late-joiner rows (old=NULL, wall=NULL) never resurrect tombstoned entities or overwrite existing registers.
      if (r.old === null && r.wall === null && r.value !== null && db.get("SELECT 1 FROM sync_deleted WHERE tbl=? AND key=?", r.tbl, r.key)) continue;
      const next = r.value ? normal(r.tbl, JSON.parse(r.value)) : {};
      // On a fresh DB, a live INSERT into `settings` (e.g. onboarding or a single toggle) diffs against defaults
      // so untouched defaults don't clobber an existing vault's settings under LWW.
      const old = r.old
        ? normal(r.tbl, JSON.parse(r.old))
        : r.tbl === "settings" && r.wall !== null && r.value !== null
          ? DEFAULT_SYNC_SETTINGS_FLAT
          : {};
      const existing = r.old === null && r.wall === null && r.value !== null
        ? new Set(db.all("SELECT field FROM sync_registers WHERE tbl=? AND key=?", r.tbl, r.key).map(x => x.field as string))
        : null;
      const fields: Record<string, unknown> = {};
      for (const k of new Set([...Object.keys(next), ...Object.keys(old)])) {
        if (existing?.has(k)) continue;
        if (JSON.stringify(next[k]) !== JSON.stringify(old[k])) fields[k] = Object.hasOwn(next, k) ? next[k] : { __etude_sync_deleted__: true };
      }
      if (r.value === null || Object.keys(fields).length) localEvent(db, r.tbl, r.key, fields, r.value === null, r.wall === null ? undefined : [r.wall, r.counter, db.get("SELECT device FROM sync_control WHERE id=1")!.device]);
    }
    db.run("DELETE FROM sync_outbox");
  });
}
export function receive(db: Db, eventId: string, event: Change) {
  if (db.get("SELECT 1 FROM sync_events WHERE id=?", eventId)) return false;
  db.tx(() => {
    apply(db, event);
    db.run("INSERT INTO sync_events(id,body,sent) VALUES(?,?,1)", eventId, JSON.stringify(event));
    const c = db.get("SELECT * FROM sync_control WHERE id=1")!;
    const stamp = tick([c.wall,c.counter,c.device], event.stamp);
    db.run("UPDATE sync_control SET wall=?,counter=? WHERE id=1", stamp[0], stamp[1]);
  });
  return true;
}
/** Tables keyed by reusable natural keys (not fresh UUIDs), where recreating after deletion resurrects the row when registers have stamp > delStamp. */
const RESURRECTABLE = new Set(["type_placement", "type_folders", "type_assets", "types", "schedulers", "cards", "tag_meta", "presets"]);

/** Sets one register on a row being rebuilt. Uses Object.hasOwn + Object.defineProperty so keys like __proto__/constructor/prototype stay safe own data properties without polluting Object.prototype. */
function assign(row: Row, field: string, value: string) {
  const parts = field.split("/").slice(1).map((s: string) => s.replaceAll("~1", "/").replaceAll("~0", "~"));
  if (!parts.length) return;
  const v = JSON.parse(value);
  // A removed descendant must not recreate its parent over a scalar or an array.
  if (v?.__etude_sync_deleted__ === true) return;
  let obj = row;
  for (const p of parts.slice(0, -1)) {
    let next = Object.hasOwn(obj, p) ? obj[p] : undefined;
    if (!next || typeof next !== "object" || Array.isArray(next)) {
      next = {};
      Object.defineProperty(obj, p, { value: next, enumerable: true, writable: true, configurable: true });
    }
    obj = next;
  }
  const leaf = parts.at(-1)!;
  Object.defineProperty(obj, leaf, { value: v, enumerable: true, writable: true, configurable: true });
}
/** Every live row of a table, rebuilt from its registers, in key order. */
export function rows(db: Db, table: string): Map<string, Row> {
  const deleted = new Map<string, Stamp>(
    db.all("SELECT key,stamp FROM sync_deleted WHERE tbl=?", table).map(r => [r.key as string, JSON.parse(r.stamp) as Stamp]),
  );
  const resurrectable = RESURRECTABLE.has(table);
  const out = new Map<string, Row>();
  for (const r of db.all("SELECT key,field,value,stamp FROM sync_registers WHERE tbl=? ORDER BY key,length(field),field", table)) {
    const delStamp = deleted.get(r.key);
    if (delStamp) {
      if (!resurrectable) continue;
      if (compare(JSON.parse(r.stamp), delStamp) <= 0) continue;
    }
    let row = out.get(r.key);
    if (!row) {
      row = {};
      out.set(r.key, row);
    }
    assign(row, r.field, r.value);
  }
  return out;
}
/** One row rebuilt from its registers, or null when it has none or was deleted. Builds the same object `rows` does. */
export function rowFor(db: Db, table: string, key: string): Row | null {
  const del = db.get("SELECT stamp FROM sync_deleted WHERE tbl=? AND key=?", table, key);
  const delStamp = del ? (JSON.parse(del.stamp) as Stamp) : null;
  if (delStamp && !RESURRECTABLE.has(table)) return null;
  const regs = db.all("SELECT field,value,stamp FROM sync_registers WHERE tbl=? AND key=? ORDER BY length(field),field", table, key);
  let row: Row | null = null;
  for (const r of regs) {
    if (delStamp && compare(JSON.parse(r.stamp), delStamp) <= 0) continue;
    if (!row) row = {};
    assign(row, r.field, r.value);
  }
  return row;
}
/**
 * Whether a key of `table` is deleted for good: tombstoned (and not resurrected for natural-key tables), or deleted
 * here and waiting in the outbox (the next drain tombstones it). Null when Sync was never set up on this collection.
 */
export function deletedKeys(db: Db, table: string): ((key: string) => boolean) | null {
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_deleted'")) return null;
  const outboxLast = new Map<string, string | null>();
  for (const r of db.all("SELECT key,value FROM sync_outbox WHERE tbl=? ORDER BY seq", table)) outboxLast.set(r.key as string, r.value as string | null);
  const resurrectable = RESURRECTABLE.has(table);
  return key => {
    if (outboxLast.has(key)) {
      if (outboxLast.get(key) === null) return true;
      if (resurrectable) return false;
    }
    const del = db.get("SELECT stamp FROM sync_deleted WHERE tbl=? AND key=?", table, key);
    if (!del) return false;
    if (!resurrectable) return true;
    const delStamp = JSON.parse(del.stamp) as Stamp;
    return !db.all("SELECT stamp FROM sync_registers WHERE tbl=? AND key=?", table, key).some(r => compare(JSON.parse(r.stamp), delStamp) > 0);
  };
}
/** Keys of `table` whose register `field` points at `target`. */
export function referring(db: Db, table: string, field: string, target: string): string[] {
  return db.all(`SELECT key FROM sync_registers WHERE tbl=? AND field=? AND value=? AND ${REF}`, table, field, JSON.stringify(target)).map(r => r.key);
}
/**
 * Media files (paths in the media folder) deleted here on purpose, `media prune`: each one Sync knows is marked
 * deleted for the other devices with a `/deleted` register, and this device forgets the version it last had in step,
 * so the file coming back later reads as added again (`/deleted` false). A register rather than a tombstone, so the
 * same name (under `files/`, the same bytes) can live again; and a field an Etude from before it doesn't read, so
 * such a device goes on syncing as it did and keeps its own copy. Nothing happens on a collection that never synced.
 */
export function mediaDeleted(db: Db, files: string[]) {
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_control'")) return;
  const seen = !!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='sync_media_seen'");
  db.tx(() => {
    for (const file of files) {
      const r = rowFor(db, "media", file);
      if (r && typeof r.hash === "string" && r.deleted !== true) localEvent(db, "media", file, { "/deleted": true });
      if (seen) db.run("DELETE FROM sync_media_seen WHERE file=?", file);
    }
  });
}
