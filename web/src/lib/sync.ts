import { etudeFetch } from "./transport";

/** Collection and media status used by the shell. */
export type SyncSeen = {
  received?: number;
  lastSync?: string | null;
  configured?: boolean;
  signedIn?: boolean;
  kind?: string | null;
  unlocked?: boolean;
  busy?: boolean;
  error?: string | null;
  media?: { active: boolean; received: number; error?: string | null };
};

/** Fired on window when media files from another device were written, so images and sounds that were missing ask again. */
export const MEDIA_EVENT = "etude:media";
/** Fired on window with each sync status the app gets (an automatic sync, Settings → Sync), so it can watch the media that follows. */
export const STATUS_EVENT = "etude:sync-status";
/** Fresh status reads include media completion and errors after an automatic sync. */
export const STATUS_REFRESH_EVENT = "etude:sync-status-refresh";
/** Fired on window when Sync received remote events, so live views (Ask chats, sidebars, profiles) can refresh. */
export const SYNC_RECEIVED_EVENT = "etude:sync-received";
const SYNC_STATUS_CACHE_MS = 2_000;

export const shareStatus = (st: SyncSeen) => {
  syncStatusGen++;
  syncStatusCache = { at: Date.now(), value: st };
  window.dispatchEvent(new CustomEvent(STATUS_EVENT, { detail: st }));
};

/** Fired on window when media files start or stop being on their way (see `mediaPending`). */
export const MEDIA_STATE_EVENT = "etude:media-state";
let pending = false;
/** Whether media files are still on their way: the media sync runs, or failed and tries again at the next sync. */
export const mediaPending = () => pending;
export function setMediaPending(p: boolean) {
  if (p === pending) return;
  pending = p;
  window.dispatchEvent(new Event(MEDIA_STATE_EVENT));
}

let pullInflight: Promise<SyncSeen | null> | null = null;

/**
 * Runs a sync if Sync is set up and unlocked here. `pendingOnly` skips it when nothing local is waiting.
 * Returns once the collection is in step (media files follow in the background), with the status, or null offline.
 */
export function autoSync(o: { pendingOnly?: boolean } = {}): Promise<SyncSeen | null> {
  // Focus, visibility and the push timer can coincide. A full pull also pushes, never the reverse.
  if (pullInflight) return pullInflight;
  if (o.pendingOnly) return runAutoSync(o);
  pullInflight = runAutoSync(o).finally(() => { pullInflight = null; });
  return pullInflight;
}

async function runAutoSync(o: { pendingOnly?: boolean }): Promise<SyncSeen | null> {
  syncStatusGen++;
  syncStatusCache = null;
  try {
    const r = await etudeFetch("/api/sync/auto", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(o) });
    if (!r.ok) return null;
    const st: SyncSeen = await r.json();
    shareStatus(st);
    return st;
  } catch {
    return null;
  }
}

let syncStatusGen = 0;
let syncStatusInflight: Promise<SyncSeen | null> | null = null;
let syncStatusCache: { at: number; value: SyncSeen | null } | null = null;

/** The sync status, or null when it can't be read. Shares a 2 s cache and inflight promise across callers. */
export async function syncStatus(fresh = false): Promise<SyncSeen | null> {
  if (!fresh && syncStatusCache && Date.now() - syncStatusCache.at < SYNC_STATUS_CACHE_MS) return syncStatusCache.value;
  if (!fresh && syncStatusInflight) return syncStatusInflight;
  const gen = ++syncStatusGen;
  const p = (async () => {
    try {
      const r = await etudeFetch("/api/sync/status");
      const val = r.ok ? ((await r.json()) as SyncSeen) : null;
      if (val && gen === syncStatusGen) {
        syncStatusCache = { at: Date.now(), value: val };
        if (fresh && typeof window !== "undefined") window.dispatchEvent(new CustomEvent(STATUS_REFRESH_EVENT, { detail: val }));
      }
      return val;
    } catch {
      return null;
    }
  })().finally(() => {
    if (syncStatusInflight === p) syncStatusInflight = null;
  });
  syncStatusInflight = p;
  return p;
}
