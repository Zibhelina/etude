// Installed-state tracking, streaming response byte cap, and Sync-safe item ID remapping for Market entries.
import type { Etude } from "./engine.ts";
import { ITEM_ID } from "./types.ts";
import { deletedKeys } from "./sync/log.ts";
import { pluginsFor } from "./plugins.ts";
import { coursesFor } from "./courses.ts";
import { MARKET_KINDS, MarketError, type MarketKind, type MarketMeta } from "./market-entry.ts";

/** Reads a Response body with a running byte cap, cancelling the stream immediately on overflow. */
export async function readResponseBytes(res: Response, maxBytes: number, tooLargeMsg: string): Promise<Buffer> {
  const cl = Number(res.headers.get("content-length"));
  if (Number.isFinite(cl) && cl > maxBytes) {
    await res.body?.cancel().catch(() => {});
    throw new MarketError(tooLargeMsg);
  }
  if (!res.body) {
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > maxBytes) throw new MarketError(tooLargeMsg);
    return buf;
  }
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => {});
        throw new MarketError(tooLargeMsg);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks, total);
}

export interface InstalledEntry {
  kind: MarketKind;
  name: string;
  version: string;
  updated: string;
  at: string;
  /** What it put in the collection: theme id, top-level deck names, or type ids. */
  ids: string[];
  /** Paid decks: the listing they were bought as, and the item and card type ids the pack put in the collection. */
  listing?: string;
  items?: string[];
  types?: string[];
  /** Paid decks that 3.1.2 to 3.2.0 locked after a refund or dispute: when, why, and the cards it suspended (to restore them). Newer versions take the deck out instead (`removeInstalledDeck`). */
  locked?: { at: string; reason: string; cards: number[] };
  /** Pack items installed under another id because Sync had deleted theirs (pack id → id here). See `packItemIds`. */
  remap?: Record<string, string>;
}

/** Canonical installed-map key: `${kind}/${id}` (paid decks keep their existing `paid-<slug>` key). */
export function installKey(kind: MarketKind, id: string): string {
  return id.startsWith("paid-") ? id : `${kind}/${id}`;
}

/** Looks up an installed record by `${kind}/${id}`, falling back to legacy bare `id` when `rec.kind === kind`. */
export function findInstalled(
  installed: Record<string, InstalledEntry>,
  kind: MarketKind,
  id: string,
): InstalledEntry | undefined {
  const keyed = installed[installKey(kind, id)];
  if (keyed && keyed.kind === kind) return keyed;
  const legacy = installed[id];
  if (legacy && legacy.kind === kind) return legacy;
  return undefined;
}

export function installedEntries(e: Etude): Record<string, InstalledEntry> {
  return e.db.setting<{ installed?: Record<string, InstalledEntry> }>("market", {}).installed ?? {};
}

export function recordInstall(e: Etude, kind: MarketKind, id: string, rec: InstalledEntry) {
  const cur = e.db.setting<{ installed?: Record<string, InstalledEntry> }>("market", {});
  const next: Record<string, InstalledEntry> = { ...(cur.installed ?? {}) };
  const key = installKey(kind, id);
  // Migrate legacy bare key of the same kind without touching a different kind that may share `id`.
  if (key !== id && next[id]?.kind === kind) delete next[id];
  next[key] = rec;
  e.db.setSetting("market", { ...cur, installed: next });
}

/** Merges fields into an installed entry's record (`undefined` removes one). */
export function patchInstall(e: Etude, id: string, patch: Partial<InstalledEntry>, kind?: MarketKind) {
  const cur = e.db.setting<{ installed?: Record<string, InstalledEntry> }>("market", {});
  const installed = cur.installed;
  if (!installed) return;
  let key: string | undefined;
  if (kind) {
    const k = installKey(kind, id);
    if (installed[k]?.kind === kind) key = k;
    else if (installed[id]?.kind === kind) key = id;
  } else if (installed[id]) {
    key = id;
  } else {
    for (const k of MARKET_KINDS) {
      const candidate = `${k}/${id}`;
      if (installed[candidate]) { key = candidate; break; }
    }
  }
  if (!key) return;
  const rec = installed[key];
  const next = { ...rec, ...patch };
  for (const k of Object.keys(patch) as (keyof InstalledEntry)[]) if (patch[k] === undefined) delete next[k];
  e.db.setSetting("market", { ...cur, installed: { ...installed, [key]: next } });
}

export function forgetInstall(e: Etude, id: string, kind?: MarketKind): boolean {
  const cur = e.db.setting<{ installed?: Record<string, InstalledEntry> }>("market", {});
  const installed = cur.installed;
  if (!installed) return false;
  const rest: Record<string, InstalledEntry> = { ...installed };
  let removed = false;
  if (kind) {
    const key = installKey(kind, id);
    if (key in rest) { delete rest[key]; removed = true; }
    if (id in rest && rest[id]?.kind === kind) { delete rest[id]; removed = true; }
  } else {
    if (id in rest) { delete rest[id]; removed = true; }
    for (const k of MARKET_KINDS) {
      const key = `${k}/${id}`;
      if (key in rest) { delete rest[key]; removed = true; }
    }
  }
  if (!removed) return false;
  e.db.setSetting("market", { ...cur, installed: rest });
  return true;
}

/** The items an installed deck put here: the ones its record lists, or for records that don't list them, those in the decks it made. */
export function installedItems(e: Etude, rec: InstalledEntry): string[] {
  if (rec.items) return rec.items;
  return (rec.ids ?? []).flatMap((n) => e.db.all("SELECT i.id FROM items i JOIN decks d ON d.id = i.deck_id WHERE d.name = ? OR d.name LIKE ? ESCAPE '\\'", n, n.replace(/[\\%_]/g, "\\$&") + "::%").map((r) => r.id as string));
}

/** "installed", "update" (the market has a newer version), or null when not installed or locally deleted (`installGone`). */
export function installState(e: Etude, entry: MarketMeta, installed = installedEntries(e)): "installed" | "update" | null {
  const rec = findInstalled(installed, entry.kind, entry.id);
  if (!rec || installGone(e, rec)) return null;
  return rec.version !== entry.version || (entry.updated && rec.updated !== entry.updated) ? "update" : "installed";
}

/** An id through a map, reading only the map's own keys (an item may be called "constructor"). */
export const mapped = (map: Record<string, string> | undefined, id: string) => (map && Object.hasOwn(map, id) ? map[id] : id);

/**
 * Whether an installed Market entry's local artifact(s) have been deleted from this collection (or tombstoned
 * by Sync), so Market offers it for reinstallation instead of staying stuck on "Installed".
 */
export function installGone(e: Etude, rec: InstalledEntry): boolean {
  if (rec.kind === "course") {
    const id = rec.ids?.[0];
    return !!id && !coursesFor(e).get(id);
  }
  if (rec.kind === "plugin") {
    const id = rec.ids?.[0];
    return !!id && !pluginsFor(e).get(id);
  }
  if (rec.kind === "theme") {
    const ids = rec.ids ?? [];
    if (!ids.length) return false;
    const themes = e.settings().themes;
    return !ids.some((id) => themes.some((t) => t.id === id));
  }
  if (rec.kind === "type") {
    const ids = rec.ids ?? [];
    if (!ids.length) return false;
    return !ids.some((id) => !!e.db.get("SELECT 1 FROM types WHERE id = ?", id));
  }
  if (rec.kind !== "deck") return false;
  const dead = deletedKeys(e.db, "items");
  const live = (id: string) => !(dead?.(id)) && !!e.db.get("SELECT 1 FROM items WHERE id = ?", id);
  if (Array.isArray(rec.items) && rec.items.length) return !rec.items.some((id) => live(String(id)));
  // Records that don't list their items: whatever live items remain in the decks they made.
  const tops = rec.ids ?? [];
  return tops.length > 0 && !tops.some((top) =>
    e.db.all<{ id: string }>(
      "SELECT i.id FROM items i JOIN decks d ON d.id = i.deck_id WHERE d.name = ? OR d.name LIKE ? ESCAPE '\\'",
      top,
      top.replace(/[\\%_]/g, "\\$&") + "::%",
    ).some((r) => !(dead?.(r.id))),
  );
}

/** The n-th id tried for an item whose id Sync deleted, cut to fit the 200 characters an item id may have. */
const freshItemId = (id: string, n: number) => id.slice(0, 200 - `.r${n}`.length) + `.r${n}`;

/**
 * The ids a pack's items get here, as the ones that differ (pack id → id here). Sync never shows an item again under
 * an id it deleted (docs/sync.md), so such an item is installed as the first of `<id>.r1`, `<id>.r2`, … that Sync
 * hasn't deleted and the pack doesn't use. That depends only on the pack and the tombstones, which every device ends up
 * with, so devices that install the same pack pick the same ids and their items merge. `prev`, the entry's earlier
 * map, is kept while its ids live, so an update writes the same items. Without Sync, or with nothing deleted, it's empty.
 */
export function packItemIds(e: Etude, items: readonly ({ id?: unknown } | null)[] = [], prev?: Record<string, string>): Record<string, string> {
  const dead = deletedKeys(e.db, "items") ?? (() => false);
  const ids = [...new Set(items.map((it) => it?.id).filter((id): id is string => typeof id === "string" && ITEM_ID.test(id)))];
  const inPack = new Set(ids);
  const used = new Set<string>();
  const out: Record<string, string> = {};
  for (const id of ids) {
    const before = mapped(prev, id);
    const keep = before !== id && typeof before === "string" && ITEM_ID.test(before) && !dead(before) && !used.has(before);
    let to = keep ? before : !dead(id) && !used.has(id) ? id : "";
    for (let n = 1; !to; n++) {
      const next = freshItemId(id, n);
      if (!dead(next) && !used.has(next) && !inPack.has(next)) to = next;
    }
    used.add(to);
    if (to !== id) out[id] = to;
  }
  return out;
}

/** The ids a pack's items have in this collection, after an install's `remap`. */
export const installedItemIds = (items: readonly { id: string }[], remap?: Record<string, string>) => items.map((it) => mapped(remap, String(it?.id)));
