// Settings writes must be able to revoke queued data without loading Telemetry, Market or the engine.
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Db } from "./db.ts";
import type { Privacy } from "./privacy.ts";

export const telemetryQueuePath = (home: string) => join(home, "telemetry-queue.json");

// The browser VFS belongs to a single collection worker. On disk, use SQLite's
// cross-process writer lock on an empty file, independent of the collection DB.
// Closing (including process exit) releases it without a stale-lock timeout.
export function withTelemetryQueueLock<T>(home: string, fn: () => T, timeout = 1000): T {
  if (!process.versions?.node) return fn();
  mkdirSync(home, { recursive: true, mode: 0o700 });
  const { DatabaseSync } = process.getBuiltinModule("node:sqlite");
  const lock = new DatabaseSync(telemetryQueuePath(home) + ".lock", { timeout });
  try {
    // Lock-only empty file: keep cross-process BEGIN IMMEDIATE contention without rollback-journal fsyncs.
    lock.exec("PRAGMA locking_mode = NORMAL; PRAGMA synchronous = OFF; PRAGMA journal_mode = MEMORY; BEGIN IMMEDIATE");
    return fn();
  } finally {
    try {
      if (lock.isTransaction) lock.exec("ROLLBACK");
    } catch {}
    lock.close();
  }
}

function writeTelemetryQueue(home: string, data: string) {
  const path = telemetryQueuePath(home);
  const tmp = `${path}.${randomUUID()}.tmp`;
  mkdirSync(home, { recursive: true, mode: 0o700 });
  try {
    writeFileSync(tmp, data, { mode: 0o600 });
    renameSync(tmp, path);
  } catch (error) {
    rmSync(tmp, { force: true });
    throw error;
  }
}

type PrivacyHost = { home: string; db: Db; settings(): { privacy: Privacy } };
type Revocations = { errors: number; usage: number };

// Sync only projects the "settings" row. This sibling row stays on the device.
const REVOCATIONS = "telemetry_revocations";
const revocations = (db: Db) => db.setting<Revocations>(REVOCATIONS, { errors: 0, usage: 0 });

/** Ask can undo collection edits, but the device's telemetry choices outlive the snapshot. */
export function preserveTelemetryPrivacy(db: Db) {
  const privacy = db.setting<{ privacy?: Privacy }>("settings", {})?.privacy;
  const current = revocations(db);
  return () => {
    const restored = db.setting<{ privacy?: Privacy }>("settings", {});
    if (privacy !== undefined || restored?.privacy !== undefined) db.setSetting("settings", { ...restored, privacy });
    const previous = revocations(db);
    if (current.errors > previous.errors || current.usage > previous.usage) {
      db.setSetting(REVOCATIONS, {
        errors: Math.max(current.errors, previous.errors),
        usage: Math.max(current.usage, previous.usage),
      });
    }
  };
}

export interface StoredQueue {
  reconciledRevocations: Revocations;
  flushClaim?: { ownerId: string; expiresAt: number };
  errors?: unknown[];
  counters?: Record<string, number>;
  events?: unknown[];
  installId?: string;
  deckSalt?: string;
  openDay?: string;
}

function reconcile(queue: StoredQueue, privacy: Privacy, committed: Revocations) {
  const seen = queue.reconciledRevocations;
  if (!privacy.errorReports || committed.errors > seen.errors) queue.errors = [];
  if (!privacy.usageStats || committed.usage > seen.usage) {
    queue.counters = {};
    queue.events = [];
    delete queue.openDay;
    delete queue.installId;
    delete queue.deckSalt;
  }
  seen.errors = Math.max(seen.errors, committed.errors);
  seen.usage = Math.max(seen.usage, committed.usage);
}

type Listener = (privacy: Privacy) => void;
const listeners = new Map<string, Set<Listener>>();

export function onPrivacyOptOut(home: string, listener: Listener) {
  const hooks = listeners.get(home) ?? new Set<Listener>();
  hooks.add(listener);
  listeners.set(home, hooks);
  return () => {
    hooks.delete(listener);
    if (!hooks.size) listeners.delete(home);
  };
}

/** The snapshot, preference check and replacement must share one synchronous lock. */
export function updateTelemetryQueue<T>(
  e: PrivacyHost,
  edit: (stored: StoredQueue, privacy: Privacy, raw: string | null) => { queue: StoredQueue; result: T },
  onCommitted?: (data: string | null) => void,
): T {
  const { home } = e;
  return withTelemetryQueueLock(home, () => {
    const file = telemetryQueuePath(home);
    const raw = existsSync(file) ? readFileSync(file, "utf8") : null;
    let stored: Partial<StoredQueue> | null = null;
    if (raw) {
      try {
        stored = JSON.parse(raw);
      } catch (error) {
        if (!(error instanceof SyntaxError)) throw error;
      }
    }
    if (!stored || typeof stored !== "object" || Array.isArray(stored)) stored = {};
    const { errors, usage } = stored.reconciledRevocations ?? { errors: 0, usage: 0 };
    const current: StoredQueue = {
      ...stored,
      reconciledRevocations: {
        errors: Number.isSafeInteger(errors) ? errors : 0,
        usage: Number.isSafeInteger(usage) ? usage : 0,
      },
    };
    let privacy = e.settings().privacy;
    const committed = revocations(e.db);
    const seen = current.reconciledRevocations;
    // An opt-out can commit between these reads while its hook waits for this lock.
    if (committed.errors > seen.errors || committed.usage > seen.usage) privacy = e.settings().privacy;
    reconcile(current, privacy, committed);
    const { queue, result } = edit(current, privacy, raw);
    const data = JSON.stringify(queue);
    const shouldWrite = raw !== data && (raw !== null || !!(queue.errors?.length || queue.events?.length || queue.installId || Object.keys(queue.counters ?? {}).length));
    if (shouldWrite) {
      writeTelemetryQueue(home, data);
      onCommitted?.(data);
    } else if (raw !== null && raw === data) {
      onCommitted?.(data);
    }
    return result;
  });
}

export function reconcileTelemetryPrivacy(e: PrivacyHost, next: { privacy: Privacy }, patch?: Partial<Privacy>) {
  if (patch) {
    // Commit the revocation with the preference, even if the file cannot be replaced afterwards.
    const errors = patch.errorReports !== undefined && !next.privacy.errorReports;
    const usage = patch.usageStats !== undefined && !next.privacy.usageStats;
    if (!errors && !usage) return;
    const generations = revocations(e.db);
    if (errors) generations.errors++;
    if (usage) generations.usage++;
    e.db.setSetting(REVOCATIONS, generations);
    e.db.afterCommit(() => reconcileTelemetryPrivacy(e, next));
    return;
  }
  if (e.db.sql.isTransaction) return;
  updateTelemetryQueue(e, (queue, privacy) => {
    for (const notify of listeners.get(e.home) ?? []) notify(privacy);
    return { queue, result: undefined };
  });
}
