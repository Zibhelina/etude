// Tracks which open Etude window was used last across tabs, browsers, and computers for one collection.
// Shared between the REST routes (PUT /api/view/owner, GET /api/view/commands) and the WebSocket hub.
import type { Etude } from "../core/engine.ts";

const OWNER_TTL_MS = 60_000;

interface OwnerState {
  who: string;
  at: number;
}

const owners = new WeakMap<Etude, OwnerState>();
const listeners = new WeakMap<Etude, Set<(owner: string | null) => void>>();

/** Current active window id, or null once it goes quiet for 60 s. */
export function getViewOwner(etude: Etude): string | null {
  const cur = owners.get(etude);
  return cur && Date.now() - cur.at < OWNER_TTL_MS ? cur.who : null;
}

/** Records `who` as the last-used window and notifies realtime listeners when the owner changes. */
export function setViewOwner(etude: Etude, who: string): string {
  const prev = getViewOwner(etude);
  owners.set(etude, { who, at: Date.now() });
  if (prev !== who) {
    const subs = listeners.get(etude);
    if (subs) {
      for (const fn of subs) {
        try {
          fn(who);
        } catch {}
      }
    }
  }
  return who;
}

/** Subscribes to owner changes for this collection. */
export function onViewOwnerChange(etude: Etude, fn: (owner: string | null) => void): () => void {
  let set = listeners.get(etude);
  if (!set) {
    set = new Set();
    listeners.set(etude, set);
  }
  set.add(fn);
  return () => {
    set!.delete(fn);
    if (set!.size === 0 && listeners.get(etude) === set) listeners.delete(etude);
  };
}
