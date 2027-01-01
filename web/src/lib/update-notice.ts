import { useSyncExternalStore } from "react";
import type { UpdateStatus } from "./api/types/app.ts";

export interface WebUpdateHandle {
  readonly ready: boolean;
  apply(): void;
}

export interface UpdateNoticePrefs {
  dismissedKey: string | null;
  readKey: string | null;
  clearedKey: string | null;
  reopenedKey: string | null;
}

export interface ResolvedUpdateNotice {
  key: string | null;
  popup: boolean;
  reopened: boolean;
  inInbox: boolean;
  unread: boolean;
}

const STORAGE_KEY = "etude.update.notice.v1";

/** Stable identifier for the currently available update so dismiss/clear stays scoped to one release. */
export function updateNoticeKey(st: UpdateStatus | null, webReady = false): string | null {
  if (webReady) return "web:ready";
  if (!st || !("kind" in st) || !st.kind) return null;
  if (st.kind === "desktop") {
    if (st.mode === "self") return st.ready && st.latest ? `desktop:${st.latest}` : null;
    return st.latest ? `desktop:${st.latest}` : null;
  }
  if (st.kind === "git") {
    if (!(st.behind > 0)) return null;
    const tip = Array.isArray(st.incoming) && st.incoming[0]?.sha ? st.incoming[0].sha : String(st.behind);
    return `git:${tip}`;
  }
  if (st.kind === "package") {
    return st.latest ? `package:${st.latest}` : null;
  }
  return null;
}

/** Pure state resolution: new updates show as a pop-up; dismissing moves them into the Inbox until cleared or updated. */
export function resolveUpdateNotice(key: string | null, prefs: UpdateNoticePrefs): ResolvedUpdateNotice {
  if (!key) return { key: null, popup: false, reopened: false, inInbox: false, unread: false };
  if (prefs.reopenedKey === key) {
    const inInbox = prefs.dismissedKey === key && prefs.clearedKey !== key;
    return { key, popup: true, reopened: true, inInbox, unread: inInbox && prefs.readKey !== key };
  }
  if (prefs.clearedKey === key) return { key, popup: false, reopened: false, inInbox: false, unread: false };
  if (prefs.dismissedKey !== key) return { key, popup: true, reopened: false, inInbox: false, unread: false };
  return { key, popup: false, reopened: false, inInbox: true, unread: prefs.readKey !== key };
}

function loadPrefs(): UpdateNoticePrefs {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(STORAGE_KEY) : null;
    if (!raw) return { dismissedKey: null, readKey: null, clearedKey: null, reopenedKey: null };
    const parsed = JSON.parse(raw) as Partial<UpdateNoticePrefs>;
    return {
      dismissedKey: typeof parsed.dismissedKey === "string" ? parsed.dismissedKey : null,
      readKey: typeof parsed.readKey === "string" ? parsed.readKey : null,
      clearedKey: typeof parsed.clearedKey === "string" ? parsed.clearedKey : null,
      reopenedKey: null,
    };
  } catch {
    return { dismissedKey: null, readKey: null, clearedKey: null, reopenedKey: null };
  }
}

function savePrefs(next: UpdateNoticePrefs) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(
        STORAGE_KEY,
        JSON.stringify({
          dismissedKey: next.dismissedKey,
          readKey: next.readKey,
          clearedKey: next.clearedKey,
        }),
      );
    }
  } catch {
    // Private browsing or disabled storage still keeps in-memory state for the session.
  }
}

interface NoticeStore {
  prefs: UpdateNoticePrefs;
  webUpdate: WebUpdateHandle | null;
}

let store: NoticeStore = { prefs: loadPrefs(), webUpdate: null };
const listeners = new Set<() => void>();

function emit() {
  for (const fn of listeners) fn();
}

function setPrefs(patch: Partial<UpdateNoticePrefs>) {
  const prefs = { ...store.prefs, ...patch };
  store = { ...store, prefs };
  savePrefs(prefs);
  emit();
}

export function setWebUpdateHandle(handle: WebUpdateHandle | null, forceShow = false) {
  let prefs = store.prefs;
  if (forceShow && handle?.ready) {
    prefs = { ...prefs, dismissedKey: null, readKey: null, clearedKey: null, reopenedKey: null };
    savePrefs(prefs);
  }
  store = { prefs, webUpdate: handle?.ready ? handle : null };
  emit();
}

export function dismissUpdatePopup(key: string) {
  setPrefs({
    dismissedKey: key,
    reopenedKey: null,
    clearedKey: store.prefs.clearedKey === key ? null : store.prefs.clearedKey,
  });
}

export function reopenUpdatePopup(key: string) {
  setPrefs({ reopenedKey: key, readKey: key });
}

export function markUpdateRead(key: string) {
  if (store.prefs.readKey === key) return;
  setPrefs({ readKey: key });
}

export function clearUpdateFromInbox(key: string) {
  setPrefs({ dismissedKey: key, clearedKey: key, readKey: key, reopenedKey: null });
}

export function useUpdateNoticeStore() {
  return useSyncExternalStore(
    (fn) => {
      listeners.add(fn);
      return () => {
        listeners.delete(fn);
      };
    },
    () => store,
  );
}
