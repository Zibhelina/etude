import { DatabaseSync } from "node:sqlite";
import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import type { SqlConnection } from "./sql-types.ts";

const INSERT = /\b(?:INSERT|REPLACE)\b/i;
const WRITE = /\b(?:INSERT|UPDATE|DELETE|REPLACE)\b/i;
const NOT_DML = /^\s*(?:SELECT|VALUES|EXPLAIN|PRAGMA|CREATE|DROP|ALTER)\b/i;

// A row is stored before its id or its RETURNING values convert to JS, and the conversion can throw.
// Keep the write reversible until then, inside a caller's transaction too.
function atomicWrites(db: DatabaseSync, prepare: DatabaseSync["prepare"]) {
  const control = (sql: string) => {
    let stmt: ReturnType<typeof prepare> | undefined;
    return () => void (stmt ??= prepare(sql)).run();
  };
  const begin = control("BEGIN IMMEDIATE"), commit = control("COMMIT"), rollback = control("ROLLBACK");
  const save = control("SAVEPOINT etude_write"), release = control("RELEASE etude_write"), undo = control("ROLLBACK TO etude_write");
  return <T>(write: () => T): T => {
    const nested = db.isTransaction;
    if (nested) save();
    else begin();
    try {
      const out = write();
      if (nested) release();
      else commit();
      return out;
    } catch (error) {
      if (db.isTransaction) {
        // SQLite keeps the last rowid through a rollback, and every later write reports it again.
        if (error instanceof RangeError) db.exec("CREATE TEMP TABLE etude_rowid (v); INSERT INTO etude_rowid VALUES (1)");
        if (nested) {
          undo();
          release();
        } else rollback();
      }
      throw error;
    }
  };
}

const unsafeRowid = (id: number | bigint) => new RangeError(`Value is too large to be represented as a JavaScript number: ${id}`);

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
    const atomic = atomicWrites(db, rawPrepare);
    // Keep the real DatabaseSync instance intact so node:sqlite's backup() C++ unwrap always receives a native Database object.
    db.prepare = ((sql: string) => {
      const stmt = rawPrepare(sql);
      // WITH may precede the mutation. Leave ordinary reads, PRAGMAs and schema changes alone.
      if (NOT_DML.test(sql) || !WRITE.test(sql)) return stmt;
      const inserts = INSERT.test(sql);
      if (/\bRETURNING\b/i.test(sql) && stmt.columns().length) {
        return {
          get: (...args: unknown[]) => atomic(() => stmt.get(...(args as Parameters<typeof stmt.get>))),
          all: (...args: unknown[]) => atomic(() => stmt.all(...(args as Parameters<typeof stmt.all>))),
          run: (...args: unknown[]) => atomic(() => {
            const res = stmt.run(...(args as Parameters<typeof stmt.run>));
            // Node 24 rounds an overflowing lastInsertRowid instead of throwing like Node 26 and WASM.
            if (typeof res.lastInsertRowid === "number" && !Number.isSafeInteger(res.lastInsertRowid)) throw unsafeRowid(res.lastInsertRowid);
            return res;
          }),
        };
      }
      const run = stmt.run.bind(stmt);
      stmt.setReadBigInts(true);
      const write = (args: unknown[]) => {
        const { changes, lastInsertRowid: id } = run(...(args as Parameters<typeof stmt.run>));
        // Only an insert sets the id. An update repeats whichever came last, which isn't its own to refuse.
        if (inserts && changes && !Number.isSafeInteger(Number(id))) throw unsafeRowid(id);
        return { changes: Number(changes), lastInsertRowid: Number(id) };
      };
      stmt.run = (inserts ? (...args: unknown[]) => atomic(() => write(args)) : (...args: unknown[]) => write(args)) as typeof stmt.run;
      return stmt;
    }) as typeof db.prepare;
    return db as unknown as SqlConnection;
  } catch (err) {
    db.close();
    throw err;
  }
}
