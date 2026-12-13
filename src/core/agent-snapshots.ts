// Database snapshot creation, retention pruning, diff detection, and transactional restore for agent undo.
// Uses only VFS-supported node:fs operations and leaves agent_* and sync_* tables untouched.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AgentError } from "./agent-types.ts";
import type { Db } from "./db.ts";
import type { SqlConnection } from "./sql.ts";

export const KEEP_SNAPSHOTS = 10;

/** Writes a database snapshot file and prunes older snapshots beyond KEEP_SNAPSHOTS. */
export function createSnapshot(sql: SqlConnection, snapshotDir: string, convId: string): string {
  mkdirSync(snapshotDir, { recursive: true });
  const file = join(snapshotDir, `${new Date().toISOString().replace(/[:.]/g, "-")}-${convId}-${randomUUID().slice(0, 4)}.db`);
  if (sql.serialize) writeFileSync(file, sql.serialize());
  else sql.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
  // Reserve a slot for this snapshot even on a clock rollback or a timestamp tie.
  const older = readdirSync(snapshotDir)
    .filter((f) => f.endsWith(".db") && join(snapshotDir, f) !== file)
    .sort();
  for (const f of older.slice(0, Math.max(0, older.length + 1 - KEEP_SNAPSHOTS))) rmSync(join(snapshotDir, f), { force: true });
  return file;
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
    const names = (s: string) => (db.prepare(`SELECT name FROM ${s}.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE 'agent_%' AND name NOT LIKE 'sync_%'`).all() as { name: string }[]).map((r) => r.name);
    const main = names("main");
    const snap = new Set(names("snapcmp"));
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

/** Copies every non-agent, non-sync table back from a snapshot, on the open connection, then invalidates caches. */
export function restoreSnapshot(etudeDb: Db, file: string, invalidateCaches: () => void, beforeCommit?: () => void): void {
  const sync = etudeDb.get("SELECT 1 FROM sqlite_master WHERE name='sync_meta'");
  if (sync) {
    const raw = etudeDb.get("SELECT value FROM sync_meta WHERE key='config'")?.value;
    let enabled = false;
    if (raw) {
      try {
        enabled = JSON.parse(String(raw))?.enabled === true;
      } catch {}
    }
    if (enabled) throw new AgentError("Snapshot undo is unavailable in a synced collection. Edit the affected items to reverse the change.", 409);
  }
  const db = etudeDb.sql;
  if (db.attachImage) db.attachImage("snap", new Uint8Array(readFileSync(file)));
  else db.exec(`ATTACH DATABASE '${file.replace(/'/g, "''")}' AS snap`);
  try {
    const mainTables = (db.prepare("SELECT name FROM main.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name);
    const snapTables = new Set((db.prepare("SELECT name FROM snap.sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[]).map((r) => r.name));
    // SQLite accepts a zero-byte file as an empty database.
    if (!snapTables.has("decks") || !snapTables.has("cards") || !snapTables.has("meta")) throw new AgentError("that snapshot is not a collection", 409);
    db.exec("PRAGMA foreign_keys = OFF");
    let inTx = false;
    try {
      db.exec("BEGIN IMMEDIATE");
      inTx = true;
      for (const t of mainTables) {
        if (t.startsWith("agent_") || t.startsWith("sync_")) continue;
        db.exec(`DELETE FROM main."${t}"`);
        if (!snapTables.has(t)) continue;
        const cols = (db.prepare(`PRAGMA snap.table_info("${t}")`).all() as { name: string }[]).map((c) => `"${c.name}"`);
        const mainCols = new Set((db.prepare(`PRAGMA main.table_info("${t}")`).all() as { name: string }[]).map((c) => `"${c.name}"`));
        const shared = cols.filter((c) => mainCols.has(c)).join(", ");
        db.exec(`INSERT INTO main."${t}" (${shared}) SELECT ${shared} FROM snap."${t}"`);
      }
      beforeCommit?.();
      db.exec("COMMIT");
      inTx = false;
    } catch (e) {
      if (inTx) {
        try {
          db.exec("ROLLBACK");
        } catch {}
      }
      throw e;
    } finally {
      try {
        db.exec("PRAGMA foreign_keys = ON");
      } catch {}
    }
  } finally {
    try {
      db.exec("DETACH DATABASE snap");
    } catch {}
  }
  invalidateCaches();
}
