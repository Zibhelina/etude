/**
 * SQLite compiled to WebAssembly (@sqlite.org/sqlite-wasm) behind the same shape as node:sqlite.
 *
 * The database lives in WebAssembly memory. A `persist` hook decides where its bytes go after each
 * committed write: a file under Node (so the test suite can run the whole core on this driver),
 * OPFS in a browser (added with the browser storage layer).
 */
import type { Database, PreparedStatement, SAHPoolUtil, Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import type { SqlConnection, SqlRunResult, SqlStatement, SqlValue } from "./sql-types.ts";

/** The package's own types, with the statement class they leave out. */
type Sqlite3 = Omit<Sqlite3Static, "oo1"> & { oo1: Sqlite3Static["oo1"] & { Stmt: typeof PreparedStatement } };
/** `pointer` goes away when these close; every use after that is behind a check. */
type OpenDatabase = Database & { pointer: number };
type OpenStatement = PreparedStatement & { pointer: number };
/** What Etude uses of the pool of OPFS files. Older builds have no pause. */
interface OpfsPool {
  isPaused?(): boolean;
  pauseVfs?(): unknown;
  unpauseVfs?(): Promise<unknown>;
  OpfsSAHPoolDb?: new (path: string) => Database;
  importDb?: SAHPoolUtil["importDb"];
}
interface PoolOptions {
  name: string;
  directory: string;
  initialCapacity: number;
  preserveOnInitFailure: boolean;
  forceReinitIfPreviouslyFailed: boolean;
  verbosity: number;
}
interface PoolInstaller { installOpfsSAHPoolVfs(options: PoolOptions): Promise<OpfsPool> }
/** The package types `setupModule` as a plain object; it's a function. */
interface VtabModules { setupModule(definition: { catchExceptions: boolean; methods: object }): { pointer: number; dispose(): void } }
/** The conflict and extended codes node:sqlite puts on its errors. */
type SqliteError = Error & { code?: string; errcode?: number };

/** The package types its loader without the Emscripten options it takes. */
type InitSqlite = (options: { print: () => void; printErr: () => void }) => Promise<Sqlite3>;

/** Compiled statements kept per connection. */
const STATEMENT_CACHE = 200;
let sqlite3: Promise<Sqlite3> | null = null;

let loaded: Sqlite3 | null = null;

/** Loads the WebAssembly module once per process (about 40 ms). */
export function loadSqliteWasm(): Promise<Sqlite3> {
  if (!sqlite3) {
    sqlite3 = import("@sqlite.org/sqlite-wasm")
      .then(async (m) => (loaded = await (m.default as unknown as InitSqlite)({ print: () => {}, printErr: () => {} })))
      .catch((err) => {
        sqlite3 = null;
        throw err;
      });
  }
  return sqlite3;
}

/**
 * Opens an SQLite file image in memory, synchronously (the module must already be loaded, which
 * opening a collection on this driver does). `patch` runs first with the schema writable, for
 * files whose schema needs fixing before it can be read (Anki's `COLLATE unicase`).
 */
export function openImageSync(bytes: Uint8Array, patch?: string): SqlConnection {
  if (!loaded) throw new Error("the SQLite WebAssembly module isn't loaded yet");
  const conn = new WasmConnection(loaded, { bytes });
  if (!patch) return conn;
  try {
    const { db } = conn;
    loaded.capi.sqlite3_db_config(db.pointer, loaded.capi.SQLITE_DBCONFIG_DEFENSIVE, 0, 0);
    db.exec("PRAGMA writable_schema = ON;" + patch + "PRAGMA writable_schema = OFF;");
    // The schema change only takes effect for statements compiled after a reload of it.
    db.exec("PRAGMA schema_version = " + (Number(db.selectValue("PRAGMA schema_version")) + 1));
  } catch (err) {
    conn.close();
    throw err;
  }
  return conn;
}

export interface WasmOptions {
  /** The collection's bytes to start from (an existing file). */
  bytes?: Uint8Array | null;
  /** Called with the whole database after each write that leaves no transaction open. */
  persist?: (bytes: Uint8Array) => void;
  /**
   * Called before each statement while no transaction is open. Returns the file's bytes when
   * someone else (another connection or process) rewrote it since this connection last read or
   * wrote it, so this copy picks up their changes instead of overwriting them on its next write.
   */
  changed?: () => Uint8Array | null;
}

/** Same message node:sqlite gives ("UNIQUE constraint failed: t.a"), so callers and tests see one error text. */
function sqlError(s: Sqlite3, db: OpenDatabase, e: unknown): Error {
  const msg = db.pointer ? s.capi.sqlite3_errmsg(db.pointer) : null;
  const err: SqliteError = new Error(msg && msg !== "not an error" ? msg : e instanceof Error ? e.message : String(e));
  err.code = "ERR_SQLITE_ERROR";
  if (db.pointer) err.errcode = s.capi.sqlite3_extended_errcode(db.pointer);
  return err;
}

class WasmStatement implements SqlStatement {
  private readonly conn: WasmConnection;
  private readonly sql: string;
  private readonly lock: boolean;
  private readonly returnsWrite: boolean;
  private readonly inserts: boolean;
  constructor(conn: WasmConnection, sql: string, lock: boolean, returnsWrite: boolean, inserts: boolean) {
    this.returnsWrite = returnsWrite;
    this.inserts = inserts;
    this.lock = lock;
    this.conn = conn;
    this.sql = sql;
  }

  private step<T>(params: SqlValue[], collect: (stmt: OpenStatement) => T): T {
    const execute = () => this.execute(params, collect);
    const step = this.returnsWrite || this.inserts ? () => this.conn.atomicRows(execute) : execute;
    return this.lock ? this.conn.withWriteLock(step) : step();
  }

  private execute<T>(params: SqlValue[], collect: (stmt: OpenStatement) => T): T {
    let writes = false;
    const out = this.conn.withStatement(this.sql, (stmt) => {
      if (params.length) stmt.bind(params.map(bindable));
      writes = this.conn.needsFlush(stmt);
      return collect(stmt);
    });
    // A write with RETURNING can also run through get/all. Reset finishes it.
    if (writes) this.conn.afterWrite();
    return out;
  }

  all(...params: SqlValue[]): unknown[] {
    return this.step(params, (stmt) => {
      const rows: unknown[] = [];
      if (!stmt.step()) return rows;
      const read = rowReader(this.conn.sqlite, stmt);
      do rows.push(read());
      while (stmt.step());
      return rows;
    });
  }

  get(...params: SqlValue[]): unknown {
    return this.step(params, (stmt) => (stmt.step() ? rowReader(this.conn.sqlite, stmt)() : undefined));
  }

  run(...params: SqlValue[]): SqlRunResult {
    return this.step(params, (stmt) => {
      while (stmt.step()) {}
      return this.conn.counts(this.inserts);
    });
  }
}

/** node:sqlite refuses booleans and undefined; so does this driver, with the same wording. */
function bindable(v: SqlValue, i: number): SqlValue {
  if (v === null || typeof v === "number" || typeof v === "bigint" || typeof v === "string" || v instanceof Uint8Array) return v;
  throw new TypeError(`Provided value cannot be bound to SQLite parameter ${i + 1}.`);
}

function safeInteger(value: bigint): number {
  if (value > Number.MAX_SAFE_INTEGER || value < Number.MIN_SAFE_INTEGER) {
    throw new RangeError(`Value is too large to be represented as a JavaScript number: ${value}`);
  }
  return Number(value);
}

// node:sqlite keeps a leading byte-order mark.
const utf8 = new TextDecoder("utf-8", { ignoreBOM: true });

/**
 * Reads the current row of `stmt` as node:sqlite returns it: a null-prototype object; blobs as
 * Uint8Array, integers as numbers. The column names are read once per query and the values straight
 * from the WebAssembly exports: the sqlite3 JS wrappers cost more than the query on big reads.
 */
function rowReader(s: Sqlite3, stmt: OpenStatement): () => Record<string, unknown> {
  const n: number = stmt.columnCount;
  const names: string[] = [];
  for (let i = 0; i < n; i++) names.push(stmt.getColumnName(i));
  const x = s.wasm.exports;
  const p = stmt.pointer;
  return () => {
    const out: Record<string, unknown> = Object.create(null);
    for (let i = 0; i < n; i++) {
      let v: unknown;
      switch (x.sqlite3_column_type(p, i)) {
        case 1: {
          const d = x.sqlite3_column_double(p, i);
          if (!Number.isSafeInteger(d)) throw new RangeError(`Value is too large to be represented as a JavaScript number: ${x.sqlite3_column_int64(p, i)}`);
          v = d;
          break;
        }
        case 2:
          v = x.sqlite3_column_double(p, i);
          break;
        case 3: {
          const ptr = x.sqlite3_column_text(p, i);
          const len = x.sqlite3_column_bytes(p, i);
          v = len ? utf8.decode(s.wasm.heap8u().subarray(ptr, ptr + len)) : "";
          break;
        }
        case 4: {
          const ptr = x.sqlite3_column_blob(p, i);
          const len = x.sqlite3_column_bytes(p, i);
          v = len ? s.wasm.heap8u().slice(ptr, ptr + len) : new Uint8Array(0);
          break;
        }
        default:
          v = null;
      }
      out[names[i]] = v;
    }
    return out;
  };
}

// Deserializing a replacement snapshot resets SQLite's data_version. Expose the connection's
// reload counter through the same one-row virtual table, including pragma_data_version().
function snapshotVersionTable({ capi, vtab }: Sqlite3, db: OpenDatabase, version: () => number) {
  const active = new Set<number>();
  const table = (vtab as unknown as VtabModules).setupModule({
    catchExceptions: true,
    methods: {
      xConnect(handle: number, _aux: number, _argc: number, _argv: number, out: number) {
        const rc = capi.sqlite3_declare_vtab(handle, "CREATE TABLE x(data_version)");
        if (!rc) vtab.xVtab.create(out);
        return rc;
      },
      xDisconnect(ptr: number) { vtab.xVtab.dispose(ptr); },
      xBestIndex() { return 0; },
      xOpen(_table: number, out: number) { vtab.xCursor.create(out); },
      xClose(ptr: number) { active.delete(ptr); vtab.xCursor.dispose(ptr); },
      xFilter(ptr: number) { active.add(ptr); },
      xNext(ptr: number) { active.delete(ptr); },
      xEof(ptr: number) { return Number(!active.has(ptr)); },
      xColumn(_ptr: number, ctx: number) { capi.sqlite3_result_int(ctx, version()); },
      xRowid(_ptr: number, out: number) { vtab.xRowid(out, 1); },
    },
  });
  try {
    const rc = capi.sqlite3_create_module(db.pointer, "pragma_data_version", table.pointer, 0);
    if (rc) throw new Error(`could not register pragma_data_version (sqlite rc ${rc})`);
    return table;
  } catch (err) {
    table.dispose();
    throw err;
  }
}

class WasmConnection implements SqlConnection {
  private readonly s: Sqlite3;
  readonly db: OpenDatabase;
  get sqlite(): Sqlite3 {
    return this.s;
  }
  private readonly persist?: (bytes: Uint8Array) => void;
  private readonly changed?: () => Uint8Array | null;
  private readonly versionTable?: { dispose(): void };
  private dirty = false;
  // Only the serialized-image driver commits SQLite before its durable write.
  private committed?: Uint8Array;
  private readonly acquire?: () => () => void;
  private release?: () => void;
  private writing = false;

  constructor(s: Sqlite3, opts: WasmOptions & { db?: Database; acquire?: () => () => void }) {
    this.s = s;
    this.db = (opts.db ?? new s.oo1.DB(":memory:", "c")) as OpenDatabase;
    this.persist = opts.persist;
    this.changed = opts.changed;
    this.acquire = opts.acquire;
    try {
      if (opts.bytes?.length) this.load(opts.bytes);
      if (this.persist) this.committed = opts.bytes?.length ? new Uint8Array(opts.bytes) : this.serialize();
      if (this.changed) this.versionTable = snapshotVersionTable(s, this.db, () => 1 + this.reloads);
    } catch (err) {
      this.db.close();
      throw err;
    }
  }

  /** See SqlConnection.reloads. */
  reloads = 0;

  /** Mirrors node:sqlite's DatabaseSync.isTransaction for cross-driver parity. */
  get isTransaction(): boolean {
    return Boolean(this.db.pointer && !this.s.capi.sqlite3_get_autocommit(this.db.pointer));
  }

  /** Replaces the in-memory database with these bytes (an SQLite file image). */
  private load(bytes: Uint8Array) {
    const { capi, wasm } = this.s;
    this.forget();
    // Header bytes 18-19 say "WAL" (2) for a file node:sqlite wrote; SQLite can't open that from
    // memory, so mark the image as a rollback-journal database (1). The pages are the same.
    if (bytes[18] === 2 || bytes[19] === 2) {
      bytes = bytes.slice();
      bytes[18] = 1;
      bytes[19] = 1;
    }
    const p = wasm.allocFromTypedArray(bytes);
    const flags = capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE;
    const rc = capi.sqlite3_deserialize(this.db.pointer, "main", p, bytes.length, bytes.length, flags);
    if (rc) throw sqlError(this.s, this.db, new Error(`could not load the database (sqlite rc ${rc})`));
    this.db.exec("PRAGMA journal_mode = MEMORY;");
  }

  private ensureOpen() {
    if (!this.db.pointer) throw new Error("SQLite connection is closed");
  }

  /** Reloads the file if another writer changed it (only between transactions). */
  private refresh() {
    this.ensureOpen();
    if (!this.changed || this.isTransaction) return;
    const bytes = this.changed();
    if (bytes) {
      this.load(bytes);
      if (this.persist) this.committed = new Uint8Array(bytes);
      this.reloads++;
    }
  }

  /** Compiled statements by SQL text, least recently used first, and the ones running now. */
  private cache = new Map<string, OpenStatement>();
  private running = new Set<OpenStatement>();

  /** Finalizes the cached statements that aren't running. */
  private forget() {
    for (const stmt of this.cache.values()) if (!this.running.has(stmt)) stmt.finalize();
    this.cache.clear();
  }

  /** Runs fn with a compiled statement, reset and unbound again afterwards so it can be reused. */
  withStatement<T>(sql: string, fn: (stmt: OpenStatement) => T): T {
    this.refresh();
    let stmt = this.cache.get(sql)!;
    // The same statement asked for again while it runs (from an SQL function) gets its own copy.
    const own = !stmt || this.running.has(stmt);
    if (own) {
      try {
        stmt = this.db.prepare(sql) as OpenStatement;
      } catch (e) {
        throw sqlError(this.s, this.db, e);
      }
    }
    const cached = own && !this.cache.has(sql);
    if (cached || !own) {
      this.cache.delete(sql);
      this.cache.set(sql, stmt);
      if (this.cache.size > STATEMENT_CACHE) {
        const [oldest, old] = this.cache.entries().next().value!;
        this.cache.delete(oldest);
        if (!this.running.has(old)) old.finalize();
      }
    }
    this.running.add(stmt);
    try {
      return fn(stmt);
    } catch (e) {
      if (e instanceof TypeError || e instanceof RangeError) throw e;
      throw sqlError(this.s, this.db, e);
    } finally {
      this.running.delete(stmt);
      // After a failed step, reset reports the same error again; the original one is already on its way.
      if (this.cache.get(sql) === stmt && this.db.pointer) stmt.resetNoThrow(true);
      else if (this.db.pointer) stmt.finalize();
    }
  }

  /** Only an insert sets the row id. Another write repeats whichever came last, which isn't its own to refuse. */
  counts(inserted: boolean): SqlRunResult {
    const { capi } = this.s;
    const changes: number = capi.sqlite3_changes(this.db.pointer);
    const id: bigint = capi.sqlite3_last_insert_rowid(this.db.pointer);
    return { changes, lastInsertRowid: inserted && changes ? safeInteger(id) : Number(id) };
  }

  // Hold across BEGIN/SAVEPOINT through the final flush, including rollback and error paths.
  withWriteLock<T>(fn: () => T): T {
    if (!this.acquire || this.writing) return fn();
    this.release ??= this.acquire();
    this.writing = true;
    try {
      return fn();
    } finally {
      this.writing = false;
      if (!this.isTransaction) this.unlock();
    }
  }

  private unlock() {
    const release = this.release;
    this.release = undefined;
    release?.();
  }

  exec(sql: string): void {
    this.withWriteLock(() => this.execBatch(sql));
  }

  private execBatch(sql: string) {
    this.refresh();
    try {
      this.db.exec(sql);
    } catch (e) {
      const error = sqlError(this.s, this.db, e);
      // Earlier statements in this batch may already have committed.
      if (sql.includes(";")) this.afterWrite();
      throw error;
    }
    this.afterWrite();
  }

  prepare(sql: string): SqlStatement {
    if (this.changed && /^\s*PRAGMA\s+(?:main\s*\.\s*)?data_version\s*;?\s*$/i.test(sql)) sql = "SELECT data_version FROM pragma_data_version";
    // Compile now so a bad query fails here, the way node:sqlite does.
    // SQLite calls deferred BEGIN and SAVEPOINT read-only, but they pin a writable snapshot.
    return this.withStatement(sql, (stmt) => {
      const writes = !this.s.capi.sqlite3_stmt_readonly(stmt.pointer);
      const lock = !!this.acquire && (writes || !/^\s*(?:SELECT|WITH|PRAGMA|EXPLAIN|VALUES)\b/i.test(sql));
      // Some PRAGMAs (journal_mode) return rows but must run outside a transaction.
      const returnsWrite = writes && stmt.columnCount > 0 && !/^\s*PRAGMA\b/i.test(sql);
      const inserts = writes && /\b(?:INSERT|REPLACE)\b/i.test(sql) && !/^\s*(?:PRAGMA|CREATE|DROP|ALTER)\b/i.test(sql);
      return new WasmStatement(this, sql, lock, returnsWrite, inserts);
    });
  }

  private control(sql: string) {
    this.withStatement(sql, (stmt) => stmt.step());
  }

  /** A row is stored before its id or its RETURNING values convert to JS, and the conversion can throw. */
  atomicRows<T>(execute: () => T): T {
    const { capi } = this.s;
    const last: bigint = capi.sqlite3_last_insert_rowid(this.db.pointer);
    // SQLite keeps the last rowid through a rollback, and every later write reports it again.
    const forgetRowid = (error: unknown) => {
      if (error instanceof RangeError) capi.sqlite3_set_last_insert_rowid(this.db.pointer, last);
    };
    if (this.isTransaction) {
      this.control("SAVEPOINT etude_write");
      try {
        const result = execute();
        this.control("RELEASE etude_write");
        return result;
      } catch (error) {
        if (this.isTransaction) {
          this.control("ROLLBACK TO etude_write");
          this.control("RELEASE etude_write");
        }
        forgetRowid(error);
        throw error;
      }
    }
    this.refresh();
    this.db.exec("BEGIN IMMEDIATE");
    try {
      const result = execute();
      this.db.exec("COMMIT");
      this.afterWrite();
      return result;
    } catch (error) {
      if (this.isTransaction) this.db.exec("ROLLBACK");
      this.dirty = false;
      forgetRowid(error);
      throw error;
    }
  }

  function(name: string, options: { deterministic?: boolean }, fn: (...args: SqlValue[]) => SqlValue): void {
    this.ensureOpen();
    this.db.createFunction({
      name,
      deterministic: !!options.deterministic,
      // The wrapper's own arity would be 0; SQLite must see the function's real one (-1 = any).
      arity: fn.length || -1,
      xFunc: (_ctx: number, ...args) => fn(...(args as SqlValue[])),
    });
  }

  needsFlush(stmt: OpenStatement): boolean {
    // SQLite classifies COMMIT as read-only even when it commits pending writes.
    return !!this.persist && (this.dirty || !this.s.capi.sqlite3_stmt_readonly(stmt.pointer));
  }

  /** Writes the database out once no transaction is open. */
  afterWrite() {
    if (!this.persist) return;
    this.dirty = !this.s.capi.sqlite3_get_autocommit(this.db.pointer);
    if (this.dirty) return;
    try {
      const image = this.serialize();
      this.persist(image);
      this.committed = image;
    } catch (error) {
      // SQLite is already in autocommit. Reload main on the same handle to retain
      // connection-local functions and pragmas, invalidating all compiled statements.
      try {
        this.load(this.committed!);
        this.reloads++;
      } catch (restore) {
        this.close();
        throw new AggregateError([error, restore], "Could not restore the last committed SQLite image");
      }
      throw error;
    }
  }

  /** The whole database as an SQLite file image. */
  serialize(): Uint8Array {
    this.ensureOpen();
    return this.s.capi.sqlite3_js_db_export(this.db.pointer);
  }

  /** `ATTACH` for an image in memory: there are no files for ATTACH to open here. */
  attachImage(schema: string, bytes: Uint8Array) {
    this.ensureOpen();
    // Validate SQLite header before attaching so corrupt bytes never poison an attached schema slot.
    if (bytes.length > 0) {
      const MAGIC = "SQLite format 3\0";
      const okMagic = bytes.length >= 100 && MAGIC.split("").every((ch, i) => bytes[i] === ch.charCodeAt(0));
      const rawPs = okMagic ? (bytes[16] << 8) | bytes[17] : 0;
      const ps = rawPs === 1 ? 65536 : rawPs;
      if (!okMagic || ps < 512 || ps > 65536 || (ps & (ps - 1)) !== 0 || bytes.length < ps) {
        throw sqlError(this.s, this.db, new Error("file is not a database"));
      }
    }
    const quoted = `"${schema.replace(/"/g, '""')}"`;
    this.db.exec(`ATTACH DATABASE ':memory:' AS ${quoted}`);
    try {
      const { capi, wasm } = this.s;
      if (bytes[18] === 2 || bytes[19] === 2) {
        bytes = bytes.slice();
        bytes[18] = 1;
        bytes[19] = 1;
      }
      const p = wasm.allocFromTypedArray(bytes);
      const flags = capi.SQLITE_DESERIALIZE_FREEONCLOSE | capi.SQLITE_DESERIALIZE_RESIZEABLE;
      const rc = capi.sqlite3_deserialize(this.db.pointer, schema, p, bytes.length, bytes.length, flags);
      if (rc) throw sqlError(this.s, this.db, new Error(`could not attach the image (sqlite rc ${rc})`));
    } catch (err) {
      try {
        this.db.exec(`DETACH DATABASE ${quoted}`);
      } catch {}
      throw err;
    }
  }

  close(): void {
    if (!this.db.pointer) return;
    // SQLite rolls back an open transaction on close. Never export its pending pages.
    try {
      this.forget();
      this.db.close();
      this.versionTable?.dispose();
      this.committed = undefined;
    } finally {
      this.unlock();
    }
  }
}

export async function createWasmConnection(opts: WasmOptions = {}): Promise<SqlConnection> {
  return new WasmConnection(await loadSqliteWasm(), opts);
}

const inBrowser = () => typeof process === "undefined" || !process.versions?.node;
let opfsPool: Promise<OpfsPool> | null = null;
let opfsPoolPreviouslyFailed = false;

/**
 * Releases all OPFS SyncAccessHandle locks held by the pool (without deleting any files) so a
 * reloading or resuming WebView can open the collection immediately without InvalidStateError.
 */
export async function releaseOpfsPool(): Promise<void> {
  const pending = opfsPool;
  opfsPool = null;
  if (!pending) return;
  try {
    const pool = await pending;
    if (pool && typeof pool.pauseVfs === "function" && !pool.isPaused?.()) {
      pool.pauseVfs();
    }
  } catch {
    // Pool never finished initializing or was already torn down; nothing left to release.
  }
}

/**
 * The pool holds exclusive handles on its OPFS files. Right after a reload the previous page's
 * worker may still hold them for a moment, so retry briefly (~7 s budget) instead of failing.
 */
async function installPool(s: PoolInstaller, budgetMs = 7000): Promise<OpfsPool> {
  let last: unknown;
  const deadline = Date.now() + budgetMs;
  for (let i = 0; ; i++) {
    try {
      // preserveOnInitFailure: without it, a failed start (the old tab's worker still holding the
      // files) deletes the pool's storage, which is the whole collection.
      const pool = await s.installOpfsSAHPoolVfs({
        name: "etude-opfs",
        directory: "/etude-sqlite",
        initialCapacity: 8,
        preserveOnInitFailure: true,
        forceReinitIfPreviouslyFailed: i > 0 || opfsPoolPreviouslyFailed,
        // Quiet: while the old worker still holds the files, each try logs NoModificationAllowedError.
        // A real failure is thrown below after the last try.
        verbosity: 0,
      });
      if (pool?.isPaused?.()) await pool.unpauseVfs!();
      opfsPoolPreviouslyFailed = false;
      return pool;
    } catch (e) {
      last = e;
      opfsPoolPreviouslyFailed = true;
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      await new Promise((r) => setTimeout(r, Math.min(40 + i * 35, 300, remaining)));
    }
  }
  opfsPool = null;
  throw new Error(`couldn't open the collection storage (is Etude open in another tab?): ${last}`);
}

/** Installs (or reuses/unpauses) the OPFS SAH pool, clearing the cache on failure so the next call retries cleanly. */
export function installOpfsPool(s: PoolInstaller, budgetMs = 7000): Promise<OpfsPool> {
  if (!opfsPool) {
    opfsPool = installPool(s, budgetMs).catch((err) => {
      opfsPool = null;
      throw err;
    });
  }
  return opfsPool;
}

/**
 * In a browser (a worker): the collection is a real SQLite file in OPFS, through SQLite's
 * "opfs-sahpool" VFS, so each commit writes only the pages it changed.
 */
async function openOpfs(path: string): Promise<SqlConnection> {
  const s = await loadSqliteWasm();
  const pool = await installOpfsPool(s);
  const db = new pool.OpfsSAHPoolDb!(path);
  try {
    db.exec("PRAGMA journal_mode = DELETE; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16000;");
    return new WasmConnection(s, { db });
  } catch (err) {
    db.close();
    throw err;
  }
}

/** In a browser: replaces a collection file in OPFS with an SQLite image (restoring a backup). Close its connection first. */
export async function importOpfsImage(path: string, bytes: Uint8Array): Promise<void> {
  if (!inBrowser()) throw new Error("importOpfsImage only runs in a browser");
  const s = await loadSqliteWasm();
  const pool = await installOpfsPool(s);
  await pool.importDb!(path, bytes);
}

// SQLite's OS locks have bounded contention waits and disappear on process exit. Keep the
// empty sidecar in place: unlinking it could let two processes lock different inodes.
const heldLocks = new Map<string, { db: import("node:sqlite").DatabaseSync; users: number }>();

function acquireFileLock(path: string, DatabaseSync: typeof import("node:sqlite").DatabaseSync) {
  let lock = heldLocks.get(path);
  if (!lock) {
    const db = new DatabaseSync(path + ".wasm-lock", { timeout: 5000 });
    try {
      db.exec("BEGIN IMMEDIATE");
    } catch (err) {
      db.close();
      throw err;
    }
    lock = { db, users: 0 };
    heldLocks.set(path, lock);
  }
  // Synchronous callers on the same thread cannot wait on one another. Overlapping
  // connections still compare their snapshot signatures before replacing the file.
  lock.users++;
  return () => {
    if (--lock.users === 0) {
      heldLocks.delete(path);
      lock.db.close();
    }
  };
}

/** A collection file: OPFS in a browser; under Node, kept in WebAssembly memory and written back after every commit. */
export async function openWasm(path: string): Promise<SqlConnection> {
  if (path === ":memory:") return createWasmConnection();
  if (inBrowser()) return openOpfs(path);
  const { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } = await import("node:fs");
  const { dirname, resolve } = await import("node:path");
  const { DatabaseSync } = await import("node:sqlite");
  const s = await loadSqliteWasm();
  path = resolve(path);
  mkdirSync(dirname(path), { recursive: true });
  const acquire = () => acquireFileLock(path, DatabaseSync);
  // Every write replaces the file by rename, so inode + size + mtime change whenever anyone writes.
  const signature = (file = path) => {
    try {
      const st = statSync(file, { bigint: true });
      return `${st.ino}:${st.size}:${st.mtimeNs}`;
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return "";
      throw err;
    }
  };
  const read = () => {
    const b = readFileSync(path);
    return new Uint8Array(b.buffer, b.byteOffset, b.byteLength);
  };
  const release = acquire();
  let seen: string, bytes: Uint8Array | null;
  try {
    // Fold any previous native WAL into the image before reading its signature.
    if (existsSync(path + "-wal")) {
      const d = new DatabaseSync(path);
      try {
        d.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;");
      } finally {
        d.close();
      }
    }
    seen = signature();
    bytes = seen ? read() : null;
  } finally {
    release();
  }
  return new WasmConnection(s, {
    bytes, acquire,
    persist: (b) => {
      const tmp = `${path}.tmp-${process.pid}-${Math.random().toString(36).slice(2)}`;
      try {
        writeFileSync(tmp, b, { mode: 0o600 });
        // A transaction works on its own image. Refuse to replace a newer commit.
        if (signature() !== seen) throw new Error("collection changed during this transaction; retry the operation");
        // No fallible filesystem work after the atomic replacement.
        const next = signature(tmp);
        // A new WAL since opening belongs to a concurrent native writer.
        if (existsSync(path + "-wal")) throw new Error("collection changed during this transaction; retry the operation");
        renameSync(tmp, path);
        seen = next;
      } catch (err) {
        rmSync(tmp, { force: true });
        throw err;
      }
    },
    // Two connections to one file under Node (the CLI next to an open collection, tests) each hold
    // a copy in memory; without this, one would never see the other's writes and would overwrite them.
    changed: () => {
      const now = signature();
      if (!now || now === seen) return null;
      const bytes = read();
      seen = now;
      return bytes;
    },
  });
}
