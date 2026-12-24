// Runs sync in the background and tells the rest of the app what came in. It draws nothing and keeps its own
// state, so a status read or a media tick never re-renders the shell.
import { useCallback, useEffect, useRef, useState } from "react";
import { profilesApi } from "@/lib/agent-profiles";
import { loadAvatar } from "@/lib/avatar";
import { onWindowWake } from "@/lib/focus-wake";
import { loadFunMode } from "@/lib/fun";
import { loadHoliday } from "@/lib/holiday";
import { loadMinimiFace } from "@/lib/minimi-face";
import { useLocation } from "@/lib/router";
import { autoSync, MEDIA_EVENT, setMediaPending, SYNC_RECEIVED_EVENT, type SyncSeen } from "@/lib/sync";
import { refreshSyncStatus, subscribeSyncStatus, type SyncStatusSource } from "@/lib/sync-status-store";
import { refreshTheme } from "@/lib/theme";

const MEDIA_POLL_MS = 2_000;
const MEDIA_POLL_HIDDEN_MS = 15_000;

/** Pages that can refresh when sync brings in changes. */
const RELOAD_ON_SYNC = new Set(["/start", "/", "/decks", "/deck", "/browse", "/home", "/stats", "/agenda", "/calendar", "/more"]);

/** Reads the status while media files come in, one read at a time however slow the server is. Returns the stop. */
export function pollMedia(read: () => Promise<void>): () => void {
  let stopped = false;
  let reading = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule = () => {
    timer = setTimeout(() => void run(), document.visibilityState === "hidden" ? MEDIA_POLL_HIDDEN_MS : MEDIA_POLL_MS);
  };
  const run = async () => {
    if (reading || stopped) return;
    reading = true;
    clearTimeout(timer);
    try {
      await read();
    } finally {
      reading = false;
      if (!stopped) schedule();
    }
  };
  schedule();
  // A hidden window reads less often, so catch up as soon as it is looked at again.
  const offWake = onWindowWake(() => void run(), { visibility: true, cooldownMs: 500 });
  return () => {
    stopped = true;
    clearTimeout(timer);
    offWake();
  };
}

export function SyncCoordinator({ onRemoteData }: { onRemoteData(): void }) {
  const { path } = useLocation();
  const studying = path === "/study" || path === "/watch";
  const pathRef = useRef(path);
  pathRef.current = path;
  const onRemoteRef = useRef(onRemoteData);
  onRemoteRef.current = onRemoteData;
  // Sync on its own, so every device shows the same collection without anyone pressing Sync:
  // local changes go up within ~10 s, other devices' changes come down every 30 s and whenever
  // the app comes back to the front. Not during a study session, which syncs when it ends.
  const received = useRef<number | null>(null);
  // Media files follow the collection in the background. While they come in, the status is read every few
  // seconds, also during a study session, and open cards and pages hear when files arrive.
  const mediaReceived = useRef<number | null>(null);
  const wasMediaActive = useRef(false);
  const [mediaActive, setMediaActive] = useState(false);
  // The first read only sets the baseline counters and watches any media already in flight.
  const noteSync = useCallback((st: SyncSeen, source: SyncStatusSource) => {
    if (typeof st.received === "number") {
      const before = received.current;
      if (before === null || st.received > before) received.current = st.received;
      const gotRemote = before === null ? source === "event" && st.received > 0 : st.received > before;
      if (gotRemote) {
        void profilesApi.load().catch(() => {});
        void loadAvatar();
        void loadFunMode();
        void loadHoliday();
        void loadMinimiFace();
        void refreshTheme();
        window.dispatchEvent(new Event(SYNC_RECEIVED_EVENT));
        // Changes came in: reload the page's data where nothing is being edited.
        if (RELOAD_ON_SYNC.has(pathRef.current)) onRemoteRef.current();
      }
    }
    const m = st.media;
    if (!m) return;
    const prevMedia = mediaReceived.current;
    const prevActive = wasMediaActive.current;
    const gotMedia = prevMedia === null ? source === "event" && m.received > 0 : m.received > prevMedia;
    const finishedMedia = prevActive && !m.active;
    if (prevMedia === null || m.received > prevMedia) mediaReceived.current = m.received;
    wasMediaActive.current = m.active;
    if (gotMedia || finishedMedia) window.dispatchEvent(new Event(MEDIA_EVENT));
    setMediaActive(m.active);
    setMediaPending(m.active || !!m.error);
  }, []);
  useEffect(() => {
    const off = subscribeSyncStatus(noteSync);
    void refreshSyncStatus();
    return off;
  }, [noteSync]);
  useEffect(() => (mediaActive ? pollMedia(() => refreshSyncStatus(true)) : undefined), [mediaActive]);
  useEffect(() => {
    if (studying) return;
    // Each answer reaches the store above through its status event.
    const run = (o?: { pendingOnly?: boolean }) => void autoSync(o);
    let pull: ReturnType<typeof setInterval> | null = null;
    let push: ReturnType<typeof setInterval> | null = null;
    const stopTimers = () => {
      if (pull !== null) {
        clearInterval(pull);
        pull = null;
      }
      if (push !== null) {
        clearInterval(push);
        push = null;
      }
    };
    const startTimers = () => {
      if (document.hidden || pull !== null) return;
      pull = setInterval(() => {
        if (!document.hidden) run();
      }, 30_000);
      push = setInterval(() => {
        if (!document.hidden) run({ pendingOnly: true });
      }, 10_000);
    };
    if (!document.hidden) {
      run();
      startTimers();
    }
    const onVisibility = () => {
      if (document.hidden) stopTimers();
      else startTimers();
    };
    const wake = () => !document.hidden && document.visibilityState === "visible" && run();
    const offWake = onWindowWake(wake, { visibility: true, cooldownMs: 1500 });
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("online", wake);
    return () => {
      stopTimers();
      offWake();
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("online", wake);
    };
  }, [studying]);
  return null;
}
