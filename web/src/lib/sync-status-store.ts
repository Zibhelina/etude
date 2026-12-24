// One view of the sync status for the whole shell. Reads and events can finish out of order, so each takes a
// number and an answer older than what is already shown is dropped.
import { useEffect, useRef, useSyncExternalStore } from "react";
import { ACCOUNT_EVENT } from "@/lib/account";
import { onWindowWake } from "@/lib/focus-wake";
import { STATUS_EVENT, STATUS_REFRESH_EVENT, syncStatus, type SyncSeen } from "@/lib/sync";

const POLL_MS = 15_000;

/** `read` is a status the shell asked for; `event` came with a sync that just ran. */
export type SyncStatusSource = "read" | "event";
type Listener = (status: SyncSeen, source: SyncStatusSource) => void;

let current: SyncSeen | null = null;
let generation = 0;
const listeners = new Set<Listener>();
let pollers = 0;
let stopPolling: (() => void) | null = null;

export const getSyncStatus = () => current;

function accept(status: SyncSeen | null | undefined, source: SyncStatusSource) {
  if (!status || typeof status !== "object") return;
  generation++;
  // An event about media alone says nothing about the account.
  if (typeof status.configured === "boolean") current = status;
  for (const listener of [...listeners]) listener(status, source);
}

/** Reads the status now. `fresh` skips the short cache shared with other readers. */
export async function refreshSyncStatus(fresh = false): Promise<void> {
  const mine = ++generation;
  const status = await syncStatus(fresh);
  if (mine === generation) accept(status, "read");
}

const onEvent = (e: Event) => accept((e as CustomEvent<SyncSeen>).detail, "event");
const onFreshRead = (e: Event) => accept((e as CustomEvent<SyncSeen>).detail, "read");

/** Every accepted status in order. Listening alone never asks for one. */
export function subscribeSyncStatus(listener: Listener): () => void {
  if (!listeners.size) {
    window.addEventListener(STATUS_EVENT, onEvent);
    window.addEventListener(STATUS_REFRESH_EVENT, onFreshRead);
  }
  listeners.add(listener);
  return () => {
    if (!listeners.delete(listener) || listeners.size) return;
    window.removeEventListener(STATUS_EVENT, onEvent);
    window.removeEventListener(STATUS_REFRESH_EVENT, onFreshRead);
    // Nobody hears the next events, so what is held here can go stale: read again before showing it.
    generation++;
    current = null;
  };
}

function startPolling() {
  const timer = window.setInterval(() => document.visibilityState === "visible" && void refreshSyncStatus(), POLL_MS);
  const offWake = onWindowWake(() => void refreshSyncStatus(), { cooldownMs: 1500 });
  const onAccount = () => void refreshSyncStatus(true);
  window.addEventListener(ACCOUNT_EVENT, onAccount);
  return () => {
    window.clearInterval(timer);
    offWake();
    window.removeEventListener(ACCOUNT_EVENT, onAccount);
  };
}

/**
 * Part of the status for something on screen, kept current by a single shared poll while anyone shows it.
 * `equal` keeps the previous value, and skips the render, when nothing shown changed.
 */
export function useSyncStatus<T>(select: (status: SyncSeen | null) => T, equal: (a: T, b: T) => boolean = Object.is): T {
  const last = useRef<{ value: T } | null>(null);
  const read = () => {
    const value = select(current);
    if (!last.current || !equal(last.current.value, value)) last.current = { value };
    return last.current.value;
  };
  const value = useSyncExternalStore(subscribeSyncStatus, read, read);
  useEffect(() => {
    if (pollers++ === 0) stopPolling = startPolling();
    void refreshSyncStatus();
    return () => {
      if (--pollers) return;
      stopPolling?.();
      stopPolling = null;
    };
  }, []);
  return value;
}
