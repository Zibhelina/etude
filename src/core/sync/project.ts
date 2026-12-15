import type { Etude } from "../engine.ts";
import type { Db, Row } from "../db.ts";
import { compactMessageContent, compare, drain, expandMessageContent, muted, referring, rowFor, rows, safeSettings, TABLES } from "./log.ts";
import { EtudeError } from "../errors.ts";
import { validateScheduler } from "../schedulers.ts";
import { validateType } from "../types.ts";
import { emptyCard } from "../scheduler.ts";

/** Bump when projection or canonical replay changes. Version 10 preserves note kinds and concurrent page content. */
export const VERSION = 10;

function uniqueDeckName(names: Set<string>, name: string, key: string) {
  const suffix = `${name} [${key.slice(0, 8)}]`;
  let candidate = name;
  for (let n = 1; names.has(candidate); n++) candidate = n === 1 ? suffix : `${suffix} (${n})`;
  names.add(candidate);
  return candidate;
}

/**
 * What the relational view was last built against: this code, the tables it knows and the shipped types and schedulers.
 * The tables are in it because an older version keeps the registers of a table it doesn't know without building it:
 * the first run of a version that knows the table rebuilds the whole view, and the table appears.
 */
export function fingerprint(db: Db, tables: readonly string[] = TABLES) {
  const shipped = db.all("SELECT 't' k,id,updated FROM types WHERE builtin=1 UNION ALL SELECT 's',id,updated FROM schedulers WHERE builtin=1 ORDER BY 1,2");
  return JSON.stringify([VERSION, tables, shipped.map(r => [r.k, r.id, r.updated])]);
}

/** Inserts or replaces a row with every column set: values it lacks get the column default, as on a fresh insert. */
function writer(db: Db) {
  const info = new Map<string, { name: string; dflt: string | null }[]>();
  const columns = (table: string) => {
    let c = info.get(table);
    if (!c) { c = db.all(`PRAGMA table_info("${table}")`).map(r => ({ name: r.name, dflt: r.dflt_value })); info.set(table, c); }
    return c;
  };
  return (table: string, raw: Record<string, any>) => {
    const cols = columns(table), given = cols.filter(c => Object.hasOwn(raw, c.name)), rest = cols.filter(c => !Object.hasOwn(raw, c.name));
    db.run(`INSERT INTO "${table}" (${given.map(c => `"${c.name}"`).join(",")}) VALUES (${given.map(() => "?").join(",")}) ON CONFLICT DO UPDATE SET ${[...given.map(c => `"${c.name}"=excluded."${c.name}"`), ...rest.map(c => `"${c.name}"=${c.dflt ?? "NULL"}`)].join(",")}`, ...given.map(c => raw[c.name]));
  };
}
const jsonCols = (r: any) => Object.fromEntries(Object.entries(r).map(([k,v]) => [k,["fields","config","def"].includes(k) ? JSON.stringify(clean(v)) : v]));
const itemTags = (r: Row) => Object.keys(r.tags ?? {}).filter(t => Object.hasOwn(r.tags, t) && r.tags[t] === true).sort();

class InvalidSyncDefinition extends EtudeError {}

function projectedDefinition(db: Db, table: string, key: string, row: Row | null, established: boolean) {
  if ((table === "types" || table === "schedulers") && row) {
    const type = table === "types";
    const required = type ? ["id", "name", "fields", "template", "grader"] : ["id", "name", "schedule"];
    if (required.some(field => !Object.hasOwn(row.def ?? {}, field))) {
      // An offline rename can leave the pre-delete row live. Only a newer id
      // register (including a later removal) belongs to the recreated definition.
      const stamps = db.get(`SELECT d.stamp deleted, r.stamp identity FROM sync_deleted d
        LEFT JOIN sync_registers r ON r.tbl=d.tbl AND r.key=d.key AND r.field='/def/id'
        WHERE d.tbl=? AND d.key=?`, table, key);
      if (stamps && (!established || !stamps.identity || compare(JSON.parse(stamps.identity), JSON.parse(stamps.deleted)) <= 0)) return null;
    }
    const errors = type ? validateType(row.def) : validateScheduler(row.def);
    if (row.updated == null) errors.push("missing updated timestamp");
    if (!errors.length && row.def.id !== key) errors.push("definition id differs from the Sync key");
    if (errors.length) throw new InvalidSyncDefinition(`Sync: fix ${type ? "card type" : "scheduler"} "${key}" on the source device: ${errors.join("; ")}`);
  }
  if (!hasRequiredColumns(table, row)) return null;
  if (table === "types" || table === "schedulers") row.id = key;
  return jsonCols(row);
}

/** Checks that a rebuilt row (including a resurrected natural-key row) has all required NOT NULL columns before writing. */
function hasRequiredColumns(table: string, r: Row | null): r is Row {
  if (!r) return false;
  switch (table) {
    case "presets": return r.id != null && r.name != null;
    case "type_folders": return r.path != null;
    case "type_placement": return r.type_id != null && r.folder != null;
    case "tag_meta": return r.tag != null;
    case "type_assets": return r.type_id != null && r.name != null && r.hash != null && r.size != null;
    default: return true;
  }
}

/** Another device (or anyone holding the vault key) wrote these settings: only the synced keys are taken, each through the checks a local change gets. */
function applySettings(e: Etude, r: Row) {
  // Provider URLs, key names and the Market catalog stay this device's own, and theme CSS is sanitized again.
  const incoming = safeSettings(clean(r.value));
  const boolKeys = new Set([
    "fun",
    "burySiblings",
    "buryReviewSiblings",
    "newCardsIgnoreReviewLimit",
    "audioAutoplay",
    "showButtonIntervals",
    "showRemainingCount",
    "showCardTimer",
    "spaceAnswersCard",
    "audioInterruptOnAnswer",
    "minimalReviewChrome",
  ]);
  const nonNegIntKeys = new Set(["newPerDay", "reviewsPerDay", "leechThreshold", "maxAnswerSeconds"]);
  for (const k of [
    "themes",
    "theme",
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
  ]) {
    if (!(k in incoming)) continue;
    const v = incoming[k];
    if (k === "learnAheadMinutes" && !(typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 24 * 60)) continue;
    if (k === "dayStartHour" && !(typeof v === "number" && Number.isInteger(v))) continue;
    if (nonNegIntKeys.has(k) && !(typeof v === "number" && Number.isInteger(v) && v >= 0)) continue;
    if (k === "desiredRetention" && !(typeof v === "number" && Number.isFinite(v) && v > 0.5 && v < 1)) continue;
    if ((k === "learningSteps" || k === "relearningSteps") && (!Array.isArray(v) || !v.every((s) => typeof s === "string" && /^\d+(\.\d+)?[mhd]$/.test(s)))) continue;
    if (k === "newOrder" && !["added", "added-desc", "random", "deck"].includes(v as string)) continue;
    if (k === "reviewOrder" && !["due", "retrievability", "retrievability-desc", "random"].includes(v as string)) continue;
    if (k === "newMix" && !["mix", "first", "last"].includes(v as string)) continue;
    if (k === "leechAction" && v !== "tag" && v !== "suspend") continue;
    if (k === "reduceMotion" && !["system", "on", "off"].includes(v as string)) continue;
    if (boolKeys.has(k) && typeof v !== "boolean") continue;
    if ((k === "minimi" || k === "name") && typeof v !== "string") continue;
    try { e.updateSettings({[k]:v}); } catch { /* an invalid value from another device is ignored */ }
  }
}

/**
 * Preserves richer local assistant message content (`items` tool traces, `llm` replay turns, `shown` local file copies)
 * whenever the compacted wire content matches; otherwise expands compacted assistant messages for rendering.
 */
function mergeMessageContent(role: string, incoming: string, local?: string | null): string {
  if (local && compactMessageContent(role, local) === compactMessageContent(role, incoming)) return local;
  return expandMessageContent(role, incoming);
}

/** Notes currently owned by an active shared space (its live tree and tracked state). Personal Sync leaves them alone. */
function activeSharedNotes(db: Db): Set<string> {
  const out = new Set<string>();
  if (!db.get("SELECT 1 FROM sqlite_master WHERE type='table' AND name='share_spaces'")) return out;
  for (const r of db.all<{ note_id: string }>(
    "SELECT st.note_id FROM share_state st JOIN share_spaces sp ON sp.id=st.space_id WHERE sp.status='active'",
  )) out.add(r.note_id);
  for (const r of db.all<{ id: string }>(
    `WITH RECURSIVE down(id) AS (
       SELECT root_id FROM share_spaces WHERE status='active' AND root_id IS NOT NULL
       UNION
       SELECT n.id FROM notes n JOIN down ON n.parent_id=down.id
     ) SELECT id FROM down`,
  )) out.add(r.id);
  return out;
}

/** Breaks any parent_id cycles deterministically by detaching the lexicographically smallest note id in each cycle. */
function breakNoteCycles(db: Db) {
  const parents = new Map<string, string | null>(
    db.all<{ id: string; parent_id: string | null }>("SELECT id, parent_id FROM notes WHERE parent_id IS NOT NULL")
      .map(r => [r.id, r.parent_id]),
  );
  if (!parents.size) return;
  const state = new Map<string, number>(); // 0 = unvisited, 1 = on path, 2 = verified acyclic
  for (const start of [...parents.keys()].sort()) {
    if (state.get(start) === 2) continue;
    const path: string[] = [];
    const index = new Map<string, number>();
    let cur: string | null | undefined = start;
    while (cur && parents.has(cur) && state.get(cur) !== 2) {
      const seenAt = index.get(cur);
      if (seenAt !== undefined) {
        const cycle = path.slice(seenAt);
        const victim = cycle.reduce((min, id) => (id < min ? id : min), cycle[0]);
        db.run("UPDATE notes SET parent_id=NULL WHERE id=?", victim);
        parents.delete(victim);
        break;
      }
      index.set(cur, path.length);
      path.push(cur);
      state.set(cur, 1);
      cur = parents.get(cur);
    }
    for (const id of path) state.set(id, 2);
  }
}

/**
 * Notes from the registers. A note with no registers stays as it is (made before Sync carried notes and not sent yet,
 * or in a shared space, which keeps its own); a deleted one goes without cascade-deleting live children created on
 * another device. A note whose folder isn't here sits at the top until the folder comes, and concurrent move cycles
 * are broken deterministically.
 */
function projectNotes(e: Etude, keys: Iterable<string>, all: Map<string, Row> | null) {
  const db = e.db, notes = e.notes;
  const shared = activeSharedNotes(db);
  const rejected = new Map<string, string>();
  for (const key of keys) {
    if (shared.has(key)) continue;
    const r = all ? all.get(key) ?? null : rowFor(db, "notes", key);
    // A folder may have become shared while another personal device was offline.
    if (r) {
      let reason = "invalid note data";
      const valid = notes.writeFromSync(key, shared.has(r.parent_id) ? { ...r, parent_id: null } : r, message => { reason = message; });
      if (!valid) rejected.set(key, `Sync: fix this note on the source device: ${reason}`);
    } else if (db.get("SELECT 1 FROM sync_deleted WHERE tbl='notes' AND key=?", key)) {
      // Detach children before deleting so SQLite ON DELETE CASCADE never wipes live children created concurrently elsewhere.
      db.run("UPDATE notes SET parent_id=NULL WHERE parent_id=?", key);
      db.run("DELETE FROM notes WHERE id=?", key);
    }
  }
  db.run("UPDATE notes SET parent_id=NULL WHERE parent_id IS NOT NULL AND parent_id NOT IN (SELECT id FROM notes)");
  // A missing parent or a cycle can leave a note temporarily detached. Reconsider its
  // register even when only the parent changed in this batch.
  if (!all) for (const r of db.all(
    `SELECT n.id, p.id AS parent FROM notes n
       JOIN sync_registers g ON g.tbl='notes' AND g.key=n.id AND g.field='/parent_id'
       JOIN notes p ON p.id=json_extract(g.value,'$')
      WHERE n.parent_id IS NULL AND n.id<>p.id`,
  )) {
    if (!rejected.has(r.id) && !shared.has(r.id) && !shared.has(r.parent)) db.run("UPDATE notes SET parent_id=? WHERE id=?", r.parent, r.id);
  }
  breakNoteCycles(db);
  if (rejected.size) {
    db.run("INSERT INTO sync_meta VALUES('rejected_notes',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(Object.fromEntries(rejected)));
  } else db.run("DELETE FROM sync_meta WHERE key='rejected_notes'");
  return rejected;
}

/** Dirty keys the projection handles: the tables, and cards whose schedule changed here. Media keys are the media step's. */
const PROJECTED = [...TABLES, "replay"];

/** A type asset's synced bytes. A missing one hasn't been downloaded, or its blob event hasn't arrived. */
const syncedBytes = (db: Db, hash: string): Uint8Array | undefined => db.get("SELECT bytes FROM sync_blobs WHERE hash=? AND bytes IS NOT NULL", hash)?.bytes;

/** `waiting`: type asset keys whose bytes aren't here yet. They stay marked, for the sync that brings them. */
function projected(e: Etude, waiting: string[], rejected?: Map<string, string>) {
  const db = e.db;
  db.run(`DELETE FROM sync_dirty WHERE tbl IN (${PROJECTED.map(() => "?").join(",")})`, ...PROJECTED);
  // Keep rejected keys pending until a corrected register or tombstone arrives.
  if (rejected) for (const key of rejected.keys()) db.run("INSERT OR IGNORE INTO sync_dirty VALUES('notes',?,'')", key);
  for (const key of waiting) db.run("INSERT OR IGNORE INTO sync_dirty VALUES('type_assets',?,'')", key);
  db.run("INSERT INTO sync_meta VALUES('projection',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(fingerprint(db)));
  db.run("DELETE FROM sync_meta WHERE key='unprojected'");
}

/** Rebuilds the whole relational view from the registers. The reference the incremental projection must match. Local integer handles survive. */
export function project(e: Etude) {
  withProjectionLock(e, () => rebuild(e));
}

function rebuild(e: Etude) {
  const db = e.db;
  muted(db, () => {
    const data = new Map(TABLES.map(t => [t, rows(db,t)]));
    const prior = new Map<string, Map<string, number>>();
    for (const t of ["decks", "cards", "attempts", "reviews"]) prior.set(t, new Map(db.all(`SELECT id,sync_id FROM ${t}`).map(r => [r.sync_id,r.id])));
    const ids = new Map<string, Map<string, number>>();
    for (const t of ["decks", "cards", "attempts", "reviews"]) {
      // Not Math.max(...ids): spreading tens of thousands of arguments overflows the stack in a phone's Worker.
      let max = 0;
      for (const id of prior.get(t)!.values()) if (id > max) max = id;
      ids.set(t,new Map([...data.get(t)!.keys()].map(k => [k,prior.get(t)!.get(k) ?? ++max])));
    }
    const insert = writer(db);
    // This device's own asset bytes, which wait for their upload before they are in sync_blobs.
    const own = new Map<string, Uint8Array>(db.all("SELECT hash,bytes FROM type_assets").map(r => [r.hash, r.bytes]));
    // Keep shipped definitions and device settings; all collection content comes from the log.
    for (const t of ["reviews","attempts","cards","item_tags","items","decks","presets","type_assets","type_folders","type_placement","tag_meta"]) db.run(`DELETE FROM ${t}`);
    // Remember live recreations before clearing the view. A later invalid edit
    // must fail validation just as it would in incremental projection.
    const established = new Map<string, Set<string>>();
    for (const t of ["types","schedulers"]) {
      established.set(t, new Set(db.all(`SELECT id FROM ${t} WHERE builtin=0`).map(r => r.id)));
      db.run(`DELETE FROM ${t} WHERE builtin=0`);
    }
    for (const t of ["presets","types","schedulers","type_folders","type_placement","tag_meta"]) for (const [key,r] of data.get(t)!) {
      const row = projectedDefinition(db, t, key, r, !!established.get(t)?.has(key));
      if (row) insert(t, row);
    }
    const names = new Set<string>();
    for (const [k,r] of data.get("decks")!) {
      const name = uniqueDeckName(names, r.name, k);
      insert("decks",{...jsonCols(r),id:ids.get("decks")!.get(k),sync_id:k,name,preset_id:r.preset_id && hasRequiredColumns("presets", data.get("presets")!.get(r.preset_id) ?? null) ? r.preset_id : null});
    }
    const liveItems = new Set<string>();
    for (const [k,r] of data.get("items")!) {
      if (!ids.get("decks")!.has(r.deck_id) || !db.get("SELECT 1 FROM types WHERE id=?",r.type)) continue;
      const tags = itemTags(r);
      insert("items",{...jsonCols(r),id:k,deck_id:ids.get("decks")!.get(r.deck_id),tags:JSON.stringify(tags),updated:r.updated ?? r.created,title:"",search:""});
      liveItems.add(k);
      for (const tag of tags) insert("item_tags",{item_id:k,tag});
    }
    const liveCards = new Set<string>();
    for (const [k,r] of data.get("cards")!) {
      if (!liveItems.has(r.item_id) || r.face == null) continue;
      const created = data.get("items")!.get(r.item_id)!.created;
      insert("cards",{...emptyCard(new Date(created)),...r,id:ids.get("cards")!.get(k),sync_id:k,sched_state:null});
      liveCards.add(k);
    }
    const liveAttempts = new Set<string>();
    for (const [k,r] of data.get("attempts")!) {
      if (!liveCards.has(r.card_id)) continue;
      insert("attempts",{...r,id:ids.get("attempts")!.get(k),sync_id:k,card_id:ids.get("cards")!.get(r.card_id),review_id:ids.get("reviews")!.get(r.review_id) ?? null});
      liveAttempts.add(k);
    }
    for (const [k,r] of data.get("reviews")!) {
      if (!liveCards.has(r.card_id)) continue;
      insert("reviews",{...r,id:ids.get("reviews")!.get(k),sync_id:k,card_id:ids.get("cards")!.get(r.card_id),attempt_id:liveAttempts.has(r.attempt_id) ? ids.get("attempts")!.get(r.attempt_id) : null,state:0,card_before:"{}",due_after:r.ts});
    }
    for (const [key,r] of data.get("settings")!) if (key === "settings") applySettings(e, r);
    const tombstoned = db.all("SELECT key FROM sync_deleted WHERE tbl='notes'").map(r => r.key as string);
    const rejected = projectNotes(e, [...data.get("notes")!.keys(), ...tombstoned], data.get("notes")!);
    // Ask chats: preserve local ACP session bindings and cwd on conversations, and local tool traces/snapshots on messages.
    // Unsent local chats (pre-upgrade) survive because only tombstoned rows are removed.
    const priorConv = new Map<string, { acp_agent: string | null; acp_session: string | null; cwd: string | null }>(
      db.all("SELECT id,acp_agent,acp_session,cwd FROM agent_conversations").map(r => [r.id as string, { acp_agent: r.acp_agent ?? null, acp_session: r.acp_session ?? null, cwd: r.cwd ?? null }]),
    );
    const priorMsg = new Map<string, { id: number; content: string; snapshot: string | null }>(
      db.all("SELECT id,sync_id,content,snapshot FROM agent_messages WHERE sync_id IS NOT NULL").map(r => [r.sync_id as string, { id: r.id as number, content: r.content as string, snapshot: r.snapshot ?? null }]),
    );
    let msgMax = db.get("SELECT coalesce(max(id),0) n FROM agent_messages")!.n as number;
    for (const r of db.all("SELECT key FROM sync_deleted WHERE tbl='agent_conversations'")) {
      db.run("DELETE FROM agent_messages WHERE conversation_id=?", r.key);
      db.run("DELETE FROM agent_conversations WHERE id=?", r.key);
    }
    for (const [k, r] of data.get("agent_conversations")!) {
      if (r.created == null || r.updated == null) continue;
      const old = priorConv.get(k);
      insert("agent_conversations", { ...r, id: k, acp_agent: old?.acp_agent ?? null, acp_session: old?.acp_session ?? null, cwd: old?.cwd ?? null });
    }
    for (const r of db.all("SELECT key FROM sync_deleted WHERE tbl='agent_messages'")) {
      db.run("DELETE FROM agent_messages WHERE sync_id=?", r.key);
    }
    const liveConvs = new Set(db.all("SELECT id FROM agent_conversations").map(r => r.id as string));
    const msgEntries = [...data.get("agent_messages")!.entries()].sort(
      ([ka, ra], [kb, rb]) => String(ra.created ?? "").localeCompare(String(rb.created ?? "")) || ka.localeCompare(kb),
    );
    for (const [k, r] of msgEntries) {
      if (r.conversation_id == null || r.role == null || r.content == null || r.created == null || !liveConvs.has(r.conversation_id)) {
        if (priorMsg.has(k)) db.run("DELETE FROM agent_messages WHERE sync_id=?", k);
        continue;
      }
      const old = priorMsg.get(k);
      const id = old?.id ?? ++msgMax;
      insert("agent_messages", { ...r, id, sync_id: k, content: mergeMessageContent(r.role, r.content, old?.content), snapshot: old?.snapshot ?? null });
    }
    const waiting: string[] = [];
    for (const [key,r] of data.get("type_assets")!) {
      if (!hasRequiredColumns("type_assets", r)) continue;
      const bytes = syncedBytes(db, r.hash) ?? own.get(r.hash);
      if (bytes) insert("type_assets",{...r,bytes});
      else waiting.push(key);
    }
    e.invalidateCaches();
    e.replaySyncedCards();
    const violations = db.all("PRAGMA foreign_key_check");
    if (violations.length) throw new Error("sync merge has broken references");
    projected(e, waiting, rejected);
  });
}

/**
 * Projects only the keys whose registers changed (`sync_dirty`), plus the rows that depend on them: the
 * items of a deck or type that appears or goes, the cards of such an item, the history of such a card.
 * Writes what `project` would write for those rows, in one transaction with capture muted.
 */
export function projectDirty(e: Etude) {
  withProjectionLock(e, () => incremental(e));
}

function incremental(e: Etude) {
  const db = e.db;
  const upsert = writer(db);
  muted(db, () => {
    const dirty = new Map<string, Set<string>>(TABLES.map(t => [t, new Set<string>()]));
    for (const r of db.all("SELECT DISTINCT tbl,key FROM sync_dirty")) dirty.get(r.tbl)?.add(r.key);
    // Keys whose scheduling fields changed, here or elsewhere: the relational row can't tell, since a local edit is already in it.
    const scheduling = new Map<string, Set<string>>();
    for (const r of db.all("SELECT tbl,key FROM sync_dirty WHERE field!=''")) scheduling.set(r.tbl, (scheduling.get(r.tbl) ?? new Set()).add(r.key));
    const moved = (table: string, key: string) => !!scheduling.get(table)?.has(key);
    const mark = (table: string, field: string, target: string) => { for (const k of referring(db, table, field, target)) dirty.get(table)!.add(k); };
    const sorted = (table: string) => [...dirty.get(table)!].sort();
    const max = (table: string) => db.get(`SELECT coalesce(max(id),0) n FROM ${table}`)!.n as number;
    const reindex = new Set<string>();
    // Cards to replay, each from its earliest changed review (time, sync id), or from the start (null).
    const replay = new Map<number, [string, string] | null>();
    const touch = (card: number, at: [string, string] | null) => {
      const cur = replay.get(card);
      if (!replay.has(card) || (cur !== null && (at === null || at[0] < cur![0] || (at[0] === cur![0] && at[1] < cur![1])))) replay.set(card, at);
    };
    // Decks whose cards (subdecks' too) may have another configuration now.
    const deckNames = new Set<string>(), schedulerTypes = new Set<string>(), presets: string[] = [];
    let replayAll = false;
    const schedulerOf = (def: string | undefined) => { const d = def ? JSON.parse(def) : null; return JSON.stringify([d?.scheduler ?? null, d?.schedulerOptions ?? null]); };

    const pk: Record<string, string> = { presets: "id", types: "id", schedulers: "id", type_folders: "path", type_placement: "type_id", tag_meta: "tag" };
    for (const t of ["presets","types","schedulers","type_folders","type_placement","tag_meta"]) for (const key of sorted(t)) {
      const r = rowFor(db, t, key);
      const where = `${pk[t]}=?${t === "types" || t === "schedulers" ? " AND builtin=0" : ""}`;
      const old = db.get(`SELECT * FROM ${t} WHERE ${pk[t]}=?`, key);
      const row = projectedDefinition(db, t, key, r, old?.builtin === 0);
      if (row) upsert(t, row);
      else db.run(`DELETE FROM ${t} WHERE ${where}`, key);
      const now = db.get(`SELECT * FROM ${t} WHERE ${pk[t]}=?`, key);
      if (t === "presets") {
        if (!!old !== !!now) mark("decks", "/preset_id", key);
        if (moved(t, key) || !!old !== !!now) {
          for (const d of db.all("SELECT name FROM decks WHERE preset_id=?", key)) deckNames.add(d.name);
          presets.push(key);
        }
      }
      if (t === "types") {
        if (!!old !== !!now) mark("items", "/type", key);
        if (old?.def !== now?.def) for (const i of db.all("SELECT id FROM items WHERE type=?", key)) reindex.add(i.id);
        if (moved(t, key) || schedulerOf(old?.def) !== schedulerOf(now?.def)) schedulerTypes.add(key);
      }
      if (t === "schedulers") replayAll = true;
    }

    // Decks: the rows first under placeholder names, then every name, since a duplicate's suffix depends on the others.
    let deckMax = max("decks");
    if (dirty.get("decks")!.size) {
      const prior = new Map<string, Row | undefined>(sorted("decks").map(k => [k, db.get("SELECT name,config,preset_id FROM decks WHERE sync_id=?", k)]));
      for (const key of sorted("decks")) {
        const r = rowFor(db, "decks", key);
        const old = db.get("SELECT id FROM decks WHERE sync_id=?", key);
        if (r) upsert("decks", { ...jsonCols(r), id: old?.id ?? ++deckMax, sync_id: key, name: "\u0001" + key, preset_id: r.preset_id && db.get("SELECT 1 FROM presets WHERE id=?", r.preset_id) ? r.preset_id : null });
        else if (old) db.run("DELETE FROM decks WHERE id=?", old.id);
        if (!!old !== !!r) mark("items", "/deck_id", key);
      }
      const names = new Set<string>(), want = new Map<string, string>();
      for (const r of db.all("SELECT key,value FROM sync_registers WHERE tbl='decks' AND field='/name' AND key NOT IN (SELECT key FROM sync_deleted WHERE tbl='decks') ORDER BY key")) {
        want.set(r.key, uniqueDeckName(names, JSON.parse(r.value), r.key));
      }
      const renamed = db.all("SELECT sync_id,name FROM decks").filter(d => want.has(d.sync_id) && want.get(d.sync_id) !== d.name);
      // Names are unique: clear the old ones before any deck takes another's.
      for (const d of renamed) db.run("UPDATE decks SET name=? WHERE sync_id=?", "\u0001" + d.sync_id, d.sync_id);
      for (const d of renamed) {
        db.run("UPDATE decks SET name=? WHERE sync_id=?", want.get(d.sync_id)!, d.sync_id);
        if (!d.name.startsWith("\u0001")) deckNames.add(d.name);
        deckNames.add(want.get(d.sync_id)!);
      }
      for (const [key, o] of prior) {
        const n = db.get("SELECT name,config,preset_id FROM decks WHERE sync_id=?", key);
        if (moved("decks", key) || !o || !n || o.name !== n.name || o.config !== n.config || o.preset_id !== n.preset_id) for (const d of [o, n]) if (d) deckNames.add(d.name as string);
      }
    }
    for (const key of presets) for (const d of db.all("SELECT name FROM decks WHERE preset_id=?", key)) deckNames.add(d.name);

    for (const key of sorted("items")) {
      const r = rowFor(db, "items", key);
      const old = db.get("SELECT deck_id,type,created FROM items WHERE id=?", key);
      const deck = r?.deck_id != null ? db.get("SELECT id FROM decks WHERE sync_id=?", r.deck_id) : undefined;
      const live = !!(deck && r!.type != null && db.get("SELECT 1 FROM types WHERE id=?", r!.type));
      if (live) {
        const tags = itemTags(r!);
        upsert("items", { ...jsonCols(r), id: key, deck_id: deck!.id, tags: JSON.stringify(tags), updated: r!.updated ?? r!.created, title: "", search: "" });
        db.run("DELETE FROM item_tags WHERE item_id=?", key);
        for (const tag of tags) upsert("item_tags", { item_id: key, tag });
        reindex.add(key);
      } else if (old) db.run("DELETE FROM items WHERE id=?", key);
      if (!!old !== live) mark("cards", "/item_id", key);
      else if (live && (moved("items", key) || old!.created !== r!.created || old!.type !== r!.type || old!.deck_id !== deck!.id)) for (const c of db.all("SELECT id FROM cards WHERE item_id=?", key)) touch(c.id, null);
    }

    let cardMax = max("cards");
    for (const key of sorted("cards")) {
      const r = rowFor(db, "cards", key);
      const old = db.get("SELECT id FROM cards WHERE sync_id=?", key);
      const item = r?.item_id != null && r.face != null ? db.get("SELECT created FROM items WHERE id=?", r.item_id) : undefined;
      if (item) {
        const id = old?.id ?? ++cardMax;
        upsert("cards", { ...emptyCard(new Date(item.created)), ...r, id, sync_id: key, sched_state: null });
        touch(id, null);
      } else if (old) db.run("DELETE FROM cards WHERE id=?", old.id);
      if (!!old !== !!item) { mark("reviews", "/card_id", key); mark("attempts", "/card_id", key); }
    }

    // A review's row names its attempt and the attempt's names its review: a change to either touches both.
    for (let grew = true; grew;) {
      const before = dirty.get("reviews")!.size + dirty.get("attempts")!.size;
      for (const k of [...dirty.get("reviews")!]) mark("attempts", "/review_id", k);
      for (const k of [...dirty.get("attempts")!]) mark("reviews", "/attempt_id", k);
      grew = dirty.get("reviews")!.size + dirty.get("attempts")!.size > before;
    }
    const history = (table: string) => {
      let next = max(table);
      return new Map(sorted(table).map(key => {
        const r = rowFor(db, table, key);
        const card = r?.card_id != null ? db.get("SELECT id FROM cards WHERE sync_id=?", r.card_id)?.id : undefined;
        const old = db.get(`SELECT id FROM ${table} WHERE sync_id=?`, key);
        // A deleted row keeps its registers: they still say which card's history it was in.
        const was = r ? undefined : db.get(`SELECT c.id FROM sync_registers g JOIN cards c ON c.sync_id=json_extract(g.value,'$') WHERE g.tbl=? AND g.key=? AND g.field='/card_id'`, table, key)?.id;
        return [key, { r, card, old, was, id: card ? old?.id ?? ++next : null }];
      }));
    };
    const reviews = history("reviews"), attempts = history("attempts");
    const local = (table: string, batch: typeof reviews, key: unknown) => key == null ? null : batch.has(key as string) ? batch.get(key as string)!.id : db.get(`SELECT id FROM ${table} WHERE sync_id=?`, key as string)?.id ?? null;
    for (const [key, a] of attempts) {
      if (a.card) upsert("attempts", { ...a.r, id: a.id, sync_id: key, card_id: a.card, review_id: local("reviews", reviews, a.r!.review_id) });
      else if (a.old) db.run("DELETE FROM attempts WHERE id=?", a.old.id);
    }
    for (const [key, v] of reviews) {
      if (v.card) {
        upsert("reviews", { ...v.r, id: v.id, sync_id: key, card_id: v.card, attempt_id: local("attempts", attempts, v.r!.attempt_id), state: 0, card_before: "{}", due_after: v.r!.ts });
        touch(v.card, [v.r!.ts, key]);
      } else {
        if (v.old) db.run("DELETE FROM reviews WHERE id=?", v.old.id);
        // An undone review leaves its card's later history to be replayed without it.
        if (v.was) touch(v.was, null);
      }
    }

    if (dirty.get("settings")!.has("settings")) {
      const r = rowFor(db, "settings", "settings");
      const prev = e.settings();
      if (r) applySettings(e, r);
      const cur = e.settings();
      // Script schedulers see study days (dayStartHour); FSRS cards inheriting defaults see retention and steps.
      if (
        moved("settings", "settings") ||
        cur.dayStartHour !== prev.dayStartHour ||
        cur.desiredRetention !== prev.desiredRetention ||
        JSON.stringify(cur.learningSteps) !== JSON.stringify(prev.learningSteps) ||
        JSON.stringify(cur.relearningSteps) !== JSON.stringify(prev.relearningSteps)
      ) {
        replayAll = true;
      }
    }
    const rejected = dirty.get("notes")!.size ? projectNotes(e, sorted("notes"), null) : undefined;
    for (const key of sorted("agent_conversations")) {
      const r = rowFor(db, "agent_conversations", key);
      const old = db.get("SELECT id,acp_agent,acp_session,cwd FROM agent_conversations WHERE id=?", key);
      const live = !!(r && r.created != null && r.updated != null);
      if (live) {
        upsert("agent_conversations", { ...r, id: key, acp_agent: old?.acp_agent ?? null, acp_session: old?.acp_session ?? null, cwd: old?.cwd ?? null });
      } else if (old) {
        db.run("DELETE FROM agent_messages WHERE conversation_id=?", key);
        db.run("DELETE FROM agent_conversations WHERE id=?", key);
      }
      if (!!old !== live) mark("agent_messages", "/conversation_id", key);
    }
    if (dirty.get("agent_messages")!.size) {
      let msgMax = max("agent_messages");
      const msgBatch = sorted("agent_messages")
        .map(key => ({ key, r: rowFor(db, "agent_messages", key) }))
        .sort((a, b) => String(a.r?.created ?? "").localeCompare(String(b.r?.created ?? "")) || a.key.localeCompare(b.key));
      for (const { key, r } of msgBatch) {
        const old = db.get("SELECT id,content,snapshot FROM agent_messages WHERE sync_id=?", key);
        const live = !!(r && r.conversation_id != null && r.role != null && r.content != null && r.created != null && db.get("SELECT 1 FROM agent_conversations WHERE id=?", r.conversation_id));
        if (live) {
          const id = old?.id ?? ++msgMax;
          upsert("agent_messages", { ...r, id, sync_id: key, content: mergeMessageContent(r!.role, r!.content, old?.content), snapshot: old?.snapshot ?? null });
        } else if (old) {
          db.run("DELETE FROM agent_messages WHERE id=?", old.id);
        }
      }
    }
    const waiting: string[] = [];
    for (const key of sorted("type_assets")) {
      const r = rowFor(db, "type_assets", key);
      if (hasRequiredColumns("type_assets", r)) {
        // This device's own copy until its upload puts the bytes in sync_blobs; neither: the row waits as it is.
        const bytes = syncedBytes(db, r.hash) ?? db.get("SELECT bytes FROM type_assets WHERE hash=? LIMIT 1", r.hash)?.bytes;
        if (bytes) upsert("type_assets", { ...r, bytes });
        else waiting.push(key);
      } else { const [type, name] = JSON.parse(key); db.run("DELETE FROM type_assets WHERE type_id=? AND name=?", type, name); }
    }

    e.invalidateCaches({ items: reindex });
    if (replayAll) e.replaySyncedCards();
    else {
      const like = (name: string) => name.replace(/[\\%_]/g, "\\$&") + "::%";
      for (const name of deckNames) for (const c of db.all("SELECT c.id FROM cards c JOIN items i ON i.id=c.item_id JOIN decks d ON d.id=i.deck_id WHERE d.name=? OR d.name LIKE ? ESCAPE '\\'", name, like(name))) touch(c.id, null);
      for (const type of schedulerTypes) for (const c of db.all("SELECT c.id FROM cards c JOIN items i ON i.id=c.item_id WHERE i.type=?", type)) touch(c.id, null);
      // Cards whose schedule this device changed itself: their reviews are already in the history to replay.
      for (const r of db.all("SELECT c.id FROM sync_dirty s JOIN cards c ON c.sync_id=s.key WHERE s.tbl='replay'")) touch(r.id, ["\uffff", ""]);
      e.replaySyncedCards(replay);
    }
    projected(e, waiting, rejected);
  });
}

/**
 * What the relational view needs: the whole of it on the first run of this code, after new shipped
 * definitions, or after a run that stopped in an older version; the changed keys when registers changed.
 */
export function projectionPending(e: Etude): "full" | "changes" | null {
  const db = e.db;
  const built = db.get("SELECT value FROM sync_meta WHERE key='projection'")?.value;
  if (built !== JSON.stringify(fingerprint(db)) || db.get("SELECT 1 FROM sync_meta WHERE key='unprojected' AND value='true'")) return "full";
  return db.get(`SELECT 1 FROM sync_dirty WHERE tbl IN (${PROJECTED.map(() => "?").join(",")}) LIMIT 1`, ...PROJECTED) ? "changes" : null;
}

/** Include writes committed while waiting for BEGIN IMMEDIATE before reading any projection inputs. */
function withProjectionLock<T>(e: Etude, fn: () => T) {
  return e.db.tx(() => {
    drain(e.db);
    // Parents and children can arrive in either order. SQLite resets deferral on commit or rollback.
    e.db.run("PRAGMA defer_foreign_keys=ON");
    return fn();
  });
}

/** A failed incremental pass rolls back. The fallback takes a fresh lock and drains again. */
export function projectChanges(e: Etude) {
  let incrementalAttempt = false;
  try {
    return withProjectionLock(e, () => {
      const pending = projectionPending(e);
      if (pending === "full") rebuild(e);
      else if (pending === "changes") {
        incrementalAttempt = true;
        incremental(e);
      }
      return pending;
    });
  } catch (err) {
    if (!incrementalAttempt || err instanceof InvalidSyncDefinition) throw err;
    withProjectionLock(e, () => {
      rebuild(e);
      e.db.run("INSERT INTO sync_meta VALUES('fallback',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(String((err as Error)?.stack ?? err)));
    });
    return "changes" as const;
  }
}

function clean(value: any): any {
  if (!value || typeof value !== "object" || Array.isArray(value)) return value;
  return Object.fromEntries(Object.entries(value).map(([k,v]) => [k,clean(v)]));
}
