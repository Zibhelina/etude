import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { SqlConnection } from "./sql-types.ts";

export function openNode(path: string): SqlConnection {
  if (path !== ":memory:") mkdirSync(dirname(path), { recursive: true });
  // The timeout lets the CLI and the server write at the same time: one waits instead of failing.
  const db = new DatabaseSync(path, { timeout: 5000 });
  try {
    db.exec("PRAGMA journal_mode = WAL;");
    // In WAL mode NORMAL can't corrupt the database; it only skips the disk sync on each commit, which on
    // some filesystems (btrfs with compression) stalls a single answer for seconds.
    if (path !== ":memory:") db.exec("PRAGMA synchronous = NORMAL;");
    db.exec("PRAGMA cache_size = -16000; PRAGMA temp_store = MEMORY;");
    return db as unknown as SqlConnection;
  } catch (err) {
    db.close();
    throw err;
  }
}
