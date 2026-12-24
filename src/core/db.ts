import { openSql, type SqlConnection, type SqlDriver, type SqlStatement, type SqlValue } from "./sql.ts";
import { registerSearchFunctions } from "./query.ts";
import { install as installSync } from "./sync/log.ts";
import { ensureCalendarSchema } from "./calendar-schema.ts";

const SCHEMA_VERSION = 1;

/** Compiled statements kept per connection. */
const STATEMENT_CACHE = 200;

const SCHEMA = `
CREATE TABLE IF NOT EXISTS meta (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS presets (
  id     TEXT PRIMARY KEY,
  name   TEXT NOT NULL,
  config TEXT NOT NULL DEFAULT '{}'
);

CREATE TABLE IF NOT EXISTS decks (
  id           INTEGER PRIMARY KEY,
  name         TEXT NOT NULL UNIQUE,
  preset_id    TEXT REFERENCES presets(id) ON DELETE SET NULL,
  config       TEXT NOT NULL DEFAULT '{}',
  description  TEXT NOT NULL DEFAULT '',
  instructions TEXT NOT NULL DEFAULT '',
  archived     INTEGER NOT NULL DEFAULT 0,
  -- Order among sibling decks; NULL sorts after positioned decks, by name.
  position     INTEGER
);

CREATE TABLE IF NOT EXISTS types (
  id      TEXT PRIMARY KEY,
  def     TEXT NOT NULL,
  builtin INTEGER NOT NULL DEFAULT 0,
  updated TEXT NOT NULL
);

-- Schedulers other than FSRS: scripts that decide when a card comes back.
CREATE TABLE IF NOT EXISTS schedulers (
  id      TEXT PRIMARY KEY,
  def     TEXT NOT NULL,
  builtin INTEGER NOT NULL DEFAULT 0,
  updated TEXT NOT NULL
);

-- Folders that organize card types in the Types page. A path is "A::B", like a deck name.
-- Folders exist on their own (they can be empty); a type sits in at most one folder.
CREATE TABLE IF NOT EXISTS type_folders (
  path TEXT PRIMARY KEY
);
CREATE TABLE IF NOT EXISTS type_placement (
  type_id TEXT PRIMARY KEY,
  folder  TEXT NOT NULL
);

-- Files a card type ships with (meshes, data, images), served to its cards at /type-assets/<type>/<name>.
CREATE TABLE IF NOT EXISTS type_assets (
  type_id TEXT NOT NULL,
  name    TEXT NOT NULL,
  hash    TEXT NOT NULL,
  size    INTEGER NOT NULL,
  bytes   BLOB NOT NULL,
  PRIMARY KEY (type_id, name)
);

CREATE TABLE IF NOT EXISTS items (
  id       TEXT PRIMARY KEY,
  type     TEXT NOT NULL REFERENCES types(id),
  deck_id  INTEGER NOT NULL REFERENCES decks(id),
  fields   TEXT NOT NULL DEFAULT '{}',
  tags     TEXT NOT NULL DEFAULT '[]',
  source   TEXT NOT NULL DEFAULT '',
  notes    TEXT NOT NULL DEFAULT '',
  archived INTEGER NOT NULL DEFAULT 0,
  created  TEXT NOT NULL,
  updated  TEXT NOT NULL,
  ord      INTEGER NOT NULL DEFAULT 0,
  -- Derived from the fields on save (see Etude.reindexItems): the label lists show, and what free-text search matches.
  title    TEXT NOT NULL DEFAULT '',
  search   TEXT NOT NULL DEFAULT ''
);
CREATE INDEX IF NOT EXISTS items_deck ON items(deck_id);
CREATE INDEX IF NOT EXISTS items_type ON items(type);

CREATE TABLE IF NOT EXISTS item_tags (
  item_id TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  tag     TEXT NOT NULL,
  PRIMARY KEY (item_id, tag)
);
CREATE INDEX IF NOT EXISTS item_tags_tag ON item_tags(tag);

-- Per-tag grading instructions and notes. Tags themselves live on items.
CREATE TABLE IF NOT EXISTS tag_meta (
  tag          TEXT PRIMARY KEY,
  instructions TEXT NOT NULL DEFAULT '',
  description  TEXT NOT NULL DEFAULT ''
);

CREATE TABLE IF NOT EXISTS cards (
  id             INTEGER PRIMARY KEY,
  item_id        TEXT NOT NULL REFERENCES items(id) ON DELETE CASCADE,
  face           TEXT NOT NULL DEFAULT 'main',
  state          INTEGER NOT NULL DEFAULT 0,
  due            TEXT NOT NULL,
  stability      REAL NOT NULL DEFAULT 0,
  difficulty     REAL NOT NULL DEFAULT 0,
  elapsed_days   REAL NOT NULL DEFAULT 0,
  scheduled_days REAL NOT NULL DEFAULT 0,
  reps           INTEGER NOT NULL DEFAULT 0,
  lapses         INTEGER NOT NULL DEFAULT 0,
  learning_steps INTEGER NOT NULL DEFAULT 0,
  last_review    TEXT,
  suspended      INTEGER NOT NULL DEFAULT 0,
  buried_until   TEXT,
  -- State a non-FSRS scheduler keeps for this card (JSON). NULL for FSRS.
  sched_state    TEXT,
  UNIQUE (item_id, face)
);
CREATE INDEX IF NOT EXISTS cards_due ON cards(state, due);

-- An attempt is one graded answer. It becomes a review once a rating is applied.
CREATE TABLE IF NOT EXISTS attempts (
  id        INTEGER PRIMARY KEY,
  card_id   INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  ts        TEXT NOT NULL,
  seed      INTEGER NOT NULL,
  view      TEXT NOT NULL,
  answer    TEXT NOT NULL,
  grade     TEXT NOT NULL,
  practice  INTEGER NOT NULL DEFAULT 0,
  review_id INTEGER
);
CREATE INDEX IF NOT EXISTS attempts_card_ts ON attempts(card_id, ts);
CREATE INDEX IF NOT EXISTS attempts_review ON attempts(review_id);

CREATE TABLE IF NOT EXISTS reviews (
  id          INTEGER PRIMARY KEY,
  card_id     INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  attempt_id  INTEGER,
  ts          TEXT NOT NULL,
  rating      INTEGER NOT NULL,
  state       INTEGER NOT NULL,
  card_before TEXT NOT NULL,
  due_after   TEXT NOT NULL,
  duration_ms INTEGER,
  score       REAL,
  practice    INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS reviews_card ON reviews(card_id, ts);
CREATE INDEX IF NOT EXISTS reviews_ts ON reviews(ts);
CREATE INDEX IF NOT EXISTS reviews_practice_ts ON reviews(practice, ts);

CREATE TABLE IF NOT EXISTS notifications (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  body TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL DEFAULT 'info',
  chat_id TEXT,
  note_id TEXT,
  route TEXT,
  silent INTEGER NOT NULL DEFAULT 0,
  source TEXT NOT NULL DEFAULT 'app',
  created INTEGER NOT NULL,
  read_at INTEGER,
  dismissed_at INTEGER
);
CREATE INDEX IF NOT EXISTS notifications_inbox ON notifications(dismissed_at, read_at, created DESC);

CREATE TABLE IF NOT EXISTS settings (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`;

export type Row = Record<string, any>;

export class Db {
  readonly sql: SqlConnection;

  /** Opens a collection file (or ":memory:") on node:sqlite or the WebAssembly build. */
  static async open(path: string, driver?: SqlDriver): Promise<Db> {
    const sql = await openSql(path, driver);
    try {
      return new Db(sql);
    } catch (err) {
      sql.close();
      throw err;
    }
  }

  constructor(sql: SqlConnection) {
    this.sql = sql;
    this.sql.exec("PRAGMA foreign_keys = ON;");
    // Check before CREATE IF NOT EXISTS: an empty or partially migrated collection is not an install.
    if (this.get("SELECT 1 FROM sqlite_master LIMIT 1")) this.sql.exec(SCHEMA);
    else this.tx(() => {
      // Another window may have initialized this file while we waited for the write lock.
      const fresh = !this.get("SELECT 1 FROM sqlite_master LIMIT 1");
      this.sql.exec(SCHEMA);
      if (fresh) this.run("INSERT INTO meta (key, value) VALUES ('fresh_install', '1'), ('navigation_pending', '1')");
    });
    ensureCalendarSchema(this);
    // Columns added after a table first shipped.
    if (!this.all("PRAGMA table_info(decks)").some((c) => c.name === "position")) this.sql.exec("ALTER TABLE decks ADD COLUMN position INTEGER");
    if (!this.all("PRAGMA table_info(cards)").some((c) => c.name === "sched_state")) this.sql.exec("ALTER TABLE cards ADD COLUMN sched_state TEXT");
    if (!this.all("PRAGMA table_info(decks)").some((c) => c.name === "icon")) {
      this.sql.exec("ALTER TABLE decks ADD COLUMN icon TEXT");
      // Sync triggers list a table's columns when they're made; these get remade below with the icon.
      for (const op of ["insert", "update", "delete"]) this.sql.exec(`DROP TRIGGER IF EXISTS sync_decks_${op}`);
    }
    const itemCols = new Set(this.all("PRAGMA table_info(items)").map((c) => c.name));
    if (!itemCols.has("title")) this.sql.exec("ALTER TABLE items ADD COLUMN title TEXT NOT NULL DEFAULT ''");
    if (!itemCols.has("search")) this.sql.exec("ALTER TABLE items ADD COLUMN search TEXT NOT NULL DEFAULT ''");
    registerSearchFunctions(this.sql);
    const v = this.get("SELECT value FROM meta WHERE key = 'schema_version'");
    if (!v) this.run("INSERT INTO meta (key, value) VALUES ('schema_version', ?)", String(SCHEMA_VERSION));
    if (this.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'")) installSync(this);
    // Statistics for the query planner, gathered only where missing or stale and within a budget.
    // Without them SQLite reads every card to list one deck's.
    this.sql.exec("PRAGMA analysis_limit = 1000; PRAGMA optimize = 0x10002;");
  }

  all<T = Row>(query: string, ...params: SqlValue[]): T[] {
    return this.use(query, (s) => s.all(...params) as T[]);
  }

  get<T = Row>(query: string, ...params: SqlValue[]): T | undefined {
    return this.use(query, (s) => s.get(...params) as T | undefined);
  }

  run(query: string, ...params: SqlValue[]) {
    return this.use(query, (s) => s.run(...params));
  }

  get isFreshInstall(): boolean {
    return !!this.get("SELECT 1 FROM meta WHERE key = 'fresh_install' AND value = '1'");
  }

  /** Local only. Clearing browser storage or reopening an empty file cannot claim it again. */
  get navigationPending(): boolean {
    return this.isFreshInstall && !!this.get("SELECT 1 FROM meta WHERE key = 'navigation_pending'");
  }

  claimNavigationDefaults(): boolean {
    return this.isFreshInstall && !!this.run("DELETE FROM meta WHERE key = 'navigation_pending'").changes;
  }

  /** Compiled statements by SQL text, least recently used first. Some SQL is built per call, so the map is capped. */
  private statements = new Map<string, SqlStatement>();
  private running = new Set<SqlStatement>();
  private use<T>(query: string, fn: (s: SqlStatement) => T): T {
    let s = this.statements.get(query);
    if (s) this.statements.delete(query);
    else s = this.sql.prepare(query);
    this.statements.set(query, s);
    if (this.statements.size > STATEMENT_CACHE) this.statements.delete(this.statements.keys().next().value!);
    // The same statement asked for again while it runs (from an SQL function) gets its own copy.
    if (this.running.has(s)) return fn(this.sql.prepare(query));
    this.running.add(s);
    try {
      return fn(s);
    } finally {
      this.running.delete(s);
    }
  }

  /**
   * Changes whenever the data may have: this connection's writes (total_changes) or another one's
   * commits (data_version: the CLI, an agent), or a rollback here, which moves neither. Cheap, so caches check it before anything costlier.
   */
  changeStamp(): string {
    const r = this.get<{ d: number; t: number }>("SELECT (SELECT data_version FROM pragma_data_version) AS d, total_changes() AS t")!;
    return `${r.d}:${r.t}:${this.sql.reloads ?? 0}:${this.rollbacks}`;
  }

  private rollbacks = 0;
  private commitHooks = new Map<unknown, () => void>();
  private savepointId = 0;

  /** Nested transactions share the outer commit and its effects. */
  afterCommit(fn: () => void, key: unknown = Symbol()) {
    if (!this.depth && !this.sql.isTransaction) return fn();
    if (!this.commitHooks.has(key)) this.commitHooks.set(key, fn);
  }

  /** A preview owns its rollback even when ordinary nested writes join the caller's transaction. */
  dryRunTx<T>(fn: () => T): T {
    const name = `etude_dry_run_${++this.savepointId}`;
    const hooks = this.commitHooks;
    this.sql.exec(`SAVEPOINT ${name}`);
    this.depth++;
    this.commitHooks = new Map();
    try {
      return fn();
    } finally {
      this.depth--;
      this.commitHooks = hooks;
      this.rollbacks++;
      this.sql.exec(`ROLLBACK TO SAVEPOINT ${name}; RELEASE SAVEPOINT ${name}`);
    }
  }

  /**
   * Like `tx`, but a failure undoes only what `fn` wrote even when a caller's transaction is open and the caller
   * goes on to commit. Effects queued for after the commit are dropped with it.
   */
  savepoint<T>(fn: () => T): T {
    if (!this.depth && !this.sql.isTransaction) return this.tx(fn);
    const name = `etude_savepoint_${++this.savepointId}`;
    const hooks = new Map(this.commitHooks);
    this.sql.exec(`SAVEPOINT ${name}`);
    this.depth++;
    try {
      const out = fn();
      this.sql.exec(`RELEASE SAVEPOINT ${name}`);
      return out;
    } catch (e) {
      this.commitHooks = hooks;
      this.rollbacks++;
      // Some failures (a full disk) make SQLite end the whole transaction itself.
      if (this.sql.isTransaction !== false) {
        try {
          this.sql.exec(`ROLLBACK TO SAVEPOINT ${name}; RELEASE SAVEPOINT ${name}`);
        } catch (rollback) {
          throw new AggregateError([e, rollback], "Savepoint and rollback failed");
        }
      }
      throw e;
    } finally {
      this.depth--;
    }
  }

  /** Runs `fn` in a transaction; nested calls join the outer one. */
  tx<T>(fn: () => T): T {
    if (this.depth > 0) return fn();
    this.sql.exec("BEGIN IMMEDIATE");
    this.depth++;
    let out: T;
    try {
      out = fn();
      this.sql.exec("COMMIT");
    } catch (e) {
      this.commitHooks.clear();
      this.rollbacks++;
      if (this.sql.isTransaction !== false) {
        try {
          this.sql.exec("ROLLBACK");
        } catch (rollback) {
          throw new AggregateError([e, rollback], "Transaction and rollback failed");
        }
      }
      throw e;
    } finally {
      this.depth--;
    }
    if (!this.commitHooks.size) return out;
    // Detach before dispatch so a hook can start another transaction.
    const hooks = this.commitHooks;
    this.commitHooks = new Map();
    const failures: unknown[] = [];
    for (const hook of hooks.values()) {
      try {
        hook();
      } catch (error) {
        failures.push(error);
      }
    }
    if (failures.length) throw new AggregateError(failures, "Transaction committed but a post-commit hook failed");
    return out;
  }
  private depth = 0;

  setting<T>(key: string, fallback: T): T {
    const row = this.get("SELECT value FROM settings WHERE key = ?", key);
    return row ? (JSON.parse(row.value) as T) : fallback;
  }

  setSetting(key: string, value: unknown) {
    this.run(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value",
      key,
      JSON.stringify(value),
    );
  }

  private closed = false;

  close() {
    if (this.closed) return;
    this.closed = true;
    this.sql.close();
  }
}
