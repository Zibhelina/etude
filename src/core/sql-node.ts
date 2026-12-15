import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { SqlConnection } from "./sql-types.ts";

// SQLite can commit RETURNING on statement reset even if converting a row
// to JS threw. Keep the write reversible until the last requested row decodes.
function atomicRows<T>(db: DatabaseSync, read: () => T): T {
  if (db.isTransaction) return read();
  db.exec("BEGIN IMMEDIATE");
  try {
    const rows = read();
    db.exec("COMMIT");
    return rows;
  } catch (error) {
    if (db.isTransaction) db.exec("ROLLBACK");
    throw error;
  }
}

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
    const rawPrepare = db.prepare.bind(db);
    // Keep the real DatabaseSync instance intact so node:sqlite's backup() C++ unwrap always receives a native Database object.
    db.prepare = ((sql: string) => {
      const stmt = rawPrepare(sql);
      // WITH may precede the mutation. Leave ordinary reads and PRAGMAs alone.
      if (!/\bRETURNING\b/i.test(sql) || /^\s*(?:SELECT|VALUES|EXPLAIN|PRAGMA)\b/i.test(sql) ||
          !/\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i.test(sql) || !stmt.columns().length) return stmt;
      return {
        get: (...args: unknown[]) => atomicRows(db, () => stmt.get(...(args as Parameters<typeof stmt.get>))),
        all: (...args: unknown[]) => atomicRows(db, () => stmt.all(...(args as Parameters<typeof stmt.all>))),
        run: (...args: unknown[]) => atomicRows(db, () => {
          const res = stmt.run(...(args as Parameters<typeof stmt.run>));
          // Node 24 rounds overflowing lastInsertRowid to an unsafe Number instead of throwing like Node 26 and WASM.
          if (typeof res.lastInsertRowid === "number" && !Number.isSafeInteger(res.lastInsertRowid)) {
            throw new RangeError("Value is too large to be represented as a JavaScript number");
          }
          return res;
        }),
      };
    }) as typeof db.prepare;
    return db as unknown as SqlConnection;
  } catch (err) {
    db.close();
    throw err;
  }
}
