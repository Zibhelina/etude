// Database snapshot creation, retention pruning, diff detection, and transactional restore for agent undo.
// Uses only VFS-supported node:fs operations and leaves agent_* and sync_* tables untouched.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { openImageSync } from "./sql-wasm.ts";
import { AgentError } from "./agent-types.ts";
import type { Db } from "./db.ts";
import { preserveTelemetryPrivacy } from "./privacy-effects.ts";
import type { SqlConnection } from "./sql.ts";

export const KEEP_SNAPSHOTS = 10;

/** Writes a database snapshot file and prunes older snapshots beyond KEEP_SNAPSHOTS. */
export function createSnapshot(sql: SqlConnection, snapshotDir: string, convId: string): string {
  mkdirSync(snapshotDir, { recursive: true });
  const file = join(snapshotDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${convId}-${randomUUID().slice(0, 4)}.db`);
  // Strip local alerts on a private copy. The live Inbox and its subscribers never change.
  const strip = "PRAGMA secure_delete = ON; DROP TABLE IF EXISTS notifications";
  if (sql.attachImage && sql.serialize) {
    const copy = openImageSync(sql.serialize());
    try {
      copy.exec(strip);
      writeFileSync(file, copy.serialize!());
    } finally {
      copy.close();
    }
  } else {
    const tmp = file + ".tmp";
    try {
      sql.exec(`VACUUM INTO '${tmp.replaceAll("'", "''")}'`);
      const copy = new DatabaseSync(tmp);
      try {
        copy.exec(strip);
      } finally {
        copy.close();
      }
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  // Reserve a slot for this snapshot even on a clock rollback or a timestamp tie.
  const older = readdirSync(snapshotDir)
    .filter((f) => f.endsWith(".db") && join(snapshotDir, f) !== file)
    .sort();
  for (const f of older.slice(0, Math.max(0, older.length + 1 - KEEP_SNAPSHOTS))) rmSync(join(snapshotDir, f), { force: true });
  return file;
}

function collectionTables(db: SqlConnection, schema: string) {
  const names = db.prepare(`SELECT name FROM ${schema}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'`).all() as { name: string }[];
  return names.map((r) => r.name).filter((t) => t !== "notifications" && !t.startsWith("agent_") && !t.startsWith("sync_"));
}

/**
 * Whether the collection differs from a snapshot, table by table (the chat's own tables and Sync's bookkeeping
 * aside). Another process moving data_version isn't enough: `etude mcp` opening the collection can commit fresh
 * query-planner statistics (sqlite_stat1) while only reading.
 */
export function changedSinceSnapshot(db: SqlConnection, file: string): boolean {
  if (!existsSync(file)) return true;
  if (db.attachImage) db.attachImage("snapcmp", new Uint8Array(readFileSync(file)));
  else db.exec(`ATTACH DATABASE '${file.replace(/'/g, "''")}' AS snapcmp`);
  try {
    const main = collectionTables(db, "main");
    const snap = new Set(collectionTables(db, "snapcmp"));
    if (main.length !== snap.size || main.some((t) => !snap.has(t))) return true;
    for (const t of main) {
      const cols = (s: string) => (db.prepare(`PRAGMA ${s}.table_info("${t}")`).all() as { name: string }[]).map((c) => `"${c.name}"`).join(", ");
      const c = cols("main");
      if (c !== cols("snapcmp")) return true;
      const q = `SELECT EXISTS (SELECT ${c} FROM main."${t}" EXCEPT SELECT ${c} FROM snapcmp."${t}") OR EXISTS (SELECT ${c} FROM snapcmp."${t}" EXCEPT SELECT ${c} FROM main."${t}") AS d`;
      if ((db.prepare(q).get() as { d: number }).d) return true;
    }
    return false;
  } finally {
    db.exec("DETACH DATABASE snapcmp");
  }
}

/** The same Sync policy gates capture, saved replies, chat history and restore. */
export function snapshotBlockReason(db: Db): string | null {
  if (!db.get("SELECT 1 FROM main.sqlite_master WHERE name='sync_meta'")) return null;
  const raw = db.get("SELECT value FROM main.sync_meta WHERE key='config'")?.value;
  if (raw == null) return null;
  let config: unknown;
  try {
    config = JSON.parse(raw);
  } catch {
    return "Cannot verify Sync settings for snapshot undo.";
  }
  if (!config || typeof config !== "object" || !("enabled" in config) || config.enabled !== false) {
    return "Snapshot undo is unavailable in a synced collection. Edit the affected items to reverse the change.";
  }
  return null;
}

/** Copies collection tables back from a snapshot, on the open connection, then invalidates caches. */
export function restoreSnapshot(etudeDb: Db, file: string, invalidateCaches: () => void, beforeRestore?: () => void): void {
  const db = etudeDb.sql;
  db.exec("PRAGMA foreign_keys = OFF");
  let attached = false;
  try {
    db.exec("BEGIN IMMEDIATE");
    try {
      if (!existsSync(file)) throw new AgentError("That snapshot is no longer available.", 409);
      const blocked = snapshotBlockReason(etudeDb);
      if (blocked) throw new AgentError(blocked, 409);
      if (db.attachImage) db.attachImage("snap", new Uint8Array(readFileSync(file)));
      else db.exec(`ATTACH DATABASE '${file.replace(/'/g, "''")}' AS snap`);
      attached = true;
      const mainTables = collectionTables(db, "main");
      const snapTables = new Set(collectionTables(db, "snap"));
      // SQLite accepts a zero-byte file as an empty database.
      if (!snapTables.has("decks") || !snapTables.has("cards") || !snapTables.has("meta")) throw new AgentError("that snapshot is not a collection", 409);
      beforeRestore?.();
      const restorePrivacy = preserveTelemetryPrivacy(etudeDb);
      for (const t of mainTables) {
        db.exec(`DELETE FROM main."${t}"`);
        if (!snapTables.has(t)) continue;
        const cols = (db.prepare(`PRAGMA snap.table_info("${t}")`).all() as { name: string }[]).map((c) => `"${c.name}"`);
        const mainCols = new Set((db.prepare(`PRAGMA main.table_info("${t}")`).all() as { name: string }[]).map((c) => `"${c.name}"`));
        const shared = cols.filter((c) => mainCols.has(c)).join(", ");
        db.exec(`INSERT INTO main."${t}" (${shared}) SELECT ${shared} FROM snap."${t}"`);
      }
      restorePrivacy();
      db.exec("COMMIT");
    } catch (error) {
      if (db.isTransaction !== false) db.exec("ROLLBACK");
      throw error;
    }
  } finally {
    try {
      if (attached) db.exec("DETACH DATABASE snap");
    } finally {
      db.exec("PRAGMA foreign_keys = ON");
    }
  }
  invalidateCaches();
}
