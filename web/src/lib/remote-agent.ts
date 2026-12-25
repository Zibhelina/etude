// Device-only configuration and connection state for a remote Etude server handling /api/agent/*
// while decks, study, notes and Sync stay 100% local in the serverless mobile/web app.
import { useEffect, useState } from "react";

export const REMOTE_AGENT_URL_KEY = "etude.remoteAgent.url";
export const REMOTE_AGENT_TOKEN_KEY = "etude.remoteAgent.token";
export const REMOTE_AGENT_EVENT = "etude:remote-agent";

const OFFLINE_COOLDOWN_MS = 4_000;
const DEFAULT_PROBE_TIMEOUT_MS = 8_000;
const RECONNECT_BACKOFF_MS = [3_000, 6_000, 12_000, 25_000, 45_000];

export type RemoteAgentStatus = "off" | "checking" | "connected" | "offline";

export interface RemoteAgentState {
  url: string | null;
  token: string;
  status: RemoteAgentStatus;
  error?: string;
  unauthorized?: boolean;
  agentsCount?: number;
  lastCheckedAt?: number;
}

export interface RemoteAgentProbeResult {
  ok: boolean;
  status: RemoteAgentStatus;
  url?: string;
  agentsCount?: number;
  profilesData?: { default: string; profiles: unknown[] };
  error?: string;
  unauthorized?: boolean;
}

/** Validates an http(s) remote Etude server URL and strips trailing slashes, query, and hash. */
export function normalizeRemoteAgentUrl(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  let u: URL;
  try {
    u = new URL(trimmed);
  } catch {
    return null;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return null;
  if (!u.hostname || u.username || u.password) return null;
  return (u.origin + u.pathname).replace(/\/+$/, "");
}

function readStorage(): { url: string | null; token: string } {
  if (typeof window === "undefined" || typeof localStorage === "undefined") return { url: null, token: "" };
  try {
    const rawUrl = localStorage.getItem(REMOTE_AGENT_URL_KEY) ?? "";
    const url = normalizeRemoteAgentUrl(rawUrl);
    const token = url ? (localStorage.getItem(REMOTE_AGENT_TOKEN_KEY) ?? "").trim() : "";
    return { url, token };
  } catch {
    return { url: null, token: "" };
  }
}

function initialState(): RemoteAgentState {
  const { url, token } = readStorage();
  return url ? { url, token, status: "checking" } : { url: null, token: "", status: "off" };
}

let state: RemoteAgentState = initialState();
let offlineUntil = 0;
let appBackgrounded = false;
let backgroundSeq = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let reconnectAttempt = 0;
let inflightProbe: { key: string; promise: Promise<RemoteAgentProbeResult> } | null = null;

function stateChanged(prev: RemoteAgentState, next: RemoteAgentState): boolean {
  return (
    prev.url !== next.url ||
    prev.token !== next.token ||
    prev.status !== next.status ||
    prev.error !== next.error ||
    prev.unauthorized !== next.unauthorized ||
    prev.agentsCount !== next.agentsCount
  );
}

function updateState(next: RemoteAgentState, forceEmit = false) {
  const prev = state;
  state = next;
  if ((forceEmit || stateChanged(prev, next)) && typeof window !== "undefined") {
    window.dispatchEvent(new Event(REMOTE_AGENT_EVENT));
  }
}

function clearReconnectTimer(): void {
  if (reconnectTimer !== null) {
    clearTimeout(reconnectTimer);
    reconnectTimer = null;
  }
}

export function isRemoteHostBackgrounded(): boolean {
  if (appBackgrounded) return true;
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return true;
  return false;
}

export function remoteHostBackgroundSeq(): number {
  return backgroundSeq;
}

function scheduleReconnect(): void {
  clearReconnectTimer();
  if (!state.url || state.status !== "offline" || state.unauthorized) return;
  if (isRemoteHostBackgrounded()) return;
  if (typeof navigator !== "undefined" && navigator.onLine === false) return;
  const delay = RECONNECT_BACKOFF_MS[Math.min(reconnectAttempt, RECONNECT_BACKOFF_MS.length - 1)];
  reconnectAttempt++;
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!state.url || state.status !== "offline" || state.unauthorized) return;
    if (isRemoteHostBackgrounded()) return;
    if (typeof navigator !== "undefined" && navigator.onLine === false) return;
    void probeRemoteAgent(undefined, undefined, DEFAULT_PROBE_TIMEOUT_MS, { silent: true });
  }, delay);
  (reconnectTimer as { unref?: () => void }).unref?.();
}

export function handleRemoteHostAppState(active: boolean): void {
  if (!active) {
    if (!appBackgrounded) {
      appBackgrounded = true;
      backgroundSeq++;
    }
    clearReconnectTimer();
    return;
  }
  appBackgrounded = false;
  reconnectAttempt = 0;
  clearReconnectTimer();
  clearRemoteAgentCooldown();
  if (state.url && !state.unauthorized && (state.status === "offline" || state.status === "checking")) {
    void probeRemoteAgent();
  }
}

export function remoteAgentNow(): RemoteAgentState {
  return state;
}

export function isRemoteAgentConfigured(): boolean {
  return !!state.url;
}

export function isRemoteAgentConnected(): boolean {
  return !!state.url && state.status === "connected";
}

export function isRemoteAgentCooldownActive(now = Date.now()): boolean {
  return offlineUntil > now;
}

export function clearRemoteAgentCooldown(): void {
  offlineUntil = 0;
}

export function markRemoteAgentConnected(agentsCount?: number): void {
  if (!state.url) return;
  offlineUntil = 0;
  reconnectAttempt = 0;
  clearReconnectTimer();
  updateState({
    url: state.url,
    token: state.token,
    status: "connected",
    agentsCount: agentsCount ?? state.agentsCount,
    lastCheckedAt: Date.now(),
  });
}

export function noteRemoteAgentCount(agentsCount: number): void {
  if (!state.url || state.status !== "connected") return;
  if (state.agentsCount === agentsCount) return;
  updateState({ ...state, agentsCount, lastCheckedAt: Date.now() });
}

export function markRemoteAgentOffline(
  error?: string,
  opts: { cooldown?: boolean; unauthorized?: boolean } = {},
): void {
  if (!state.url) return;
  if (opts.cooldown !== false) offlineUntil = Date.now() + OFFLINE_COOLDOWN_MS;
  updateState({
    url: state.url,
    token: state.token,
    status: "offline",
    error: error || "Couldn't reach remote agent host.",
    unauthorized: opts.unauthorized ? true : undefined,
    agentsCount: state.agentsCount,
    lastCheckedAt: Date.now(),
  });
  if (opts.unauthorized || opts.cooldown === false) {
    clearReconnectTimer();
  } else {
    scheduleReconnect();
  }
}

/** Saves a validated remote agent host URL and optional bearer token on this device only. */
export function saveRemoteAgent(
  rawUrl: string,
  rawToken = "",
  opts: { connected?: boolean; agentsCount?: number } = {},
): RemoteAgentState {
  const url = normalizeRemoteAgentUrl(rawUrl);
  if (!url) throw new Error("Enter a valid http:// or https:// server URL.");
  const token = rawToken.trim();
  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      localStorage.setItem(REMOTE_AGENT_URL_KEY, url);
      if (token) localStorage.setItem(REMOTE_AGENT_TOKEN_KEY, token);
      else localStorage.removeItem(REMOTE_AGENT_TOKEN_KEY);
    } catch {}
  }
  offlineUntil = 0;
  reconnectAttempt = 0;
  clearReconnectTimer();
  inflightProbe = null;
  const next: RemoteAgentState = {
    url,
    token,
    status: opts.connected ? "connected" : "checking",
    ...(opts.agentsCount !== undefined ? { agentsCount: opts.agentsCount } : {}),
    ...(opts.connected ? { lastCheckedAt: Date.now() } : {}),
  };
  updateState(next, true);
  return state;
}

/** Removes the saved remote agent host so Ask routes back to this device's local core. */
export function clearRemoteAgent(): RemoteAgentState {
  if (typeof window !== "undefined" && typeof localStorage !== "undefined") {
    try {
      localStorage.removeItem(REMOTE_AGENT_URL_KEY);
      localStorage.removeItem(REMOTE_AGENT_TOKEN_KEY);
    } catch {}
  }
  offlineUntil = 0;
  reconnectAttempt = 0;
  appBackgrounded = false;
  backgroundSeq = 0;
  clearReconnectTimer();
  inflightProbe = null;
  updateState({ url: null, token: "", status: "off" }, true);
  return state;
}

/** Re-reads localStorage (used by tests). */
export function reloadRemoteAgentFromStorage(): RemoteAgentState {
  offlineUntil = 0;
  reconnectAttempt = 0;
  appBackgrounded = false;
  backgroundSeq = 0;
  clearReconnectTimer();
  inflightProbe = null;
  state = initialState();
  return state;
}

async function fetchProbeOnce(
  targetUrl: string,
  targetToken: string,
  timeoutMs: number,
): Promise<{ res: Response } | { timedOut: boolean }> {
  const ctl = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    ctl.abort();
  }, timeoutMs);
  try {
    const res = await fetch(`${targetUrl}/api/agent/profiles`, {
      method: "GET",
      headers: targetToken ? { Authorization: `Bearer ${targetToken}` } : undefined,
      credentials: "omit",
      signal: ctl.signal,
    });
    return { res };
  } catch {
    return { timedOut };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Probes a remote Etude server via GET /api/agent/profiles, distinguishing 401 unauthorized,
 * network/timeout failures, and non-Etude responses.
 */
export async function probeRemoteAgent(
  url?: string,
  token?: string,
  timeoutMs = DEFAULT_PROBE_TIMEOUT_MS,
  opts: { silent?: boolean } = {},
): Promise<RemoteAgentProbeResult> {
  const targetUrl = url !== undefined ? normalizeRemoteAgentUrl(url) : state.url;
  const targetToken = token !== undefined ? token.trim() : state.token;
  if (!targetUrl) {
    return { ok: false, status: "off", error: "Enter a valid http:// or https:// server URL." };
  }

  const isStillSaved = () => state.url === targetUrl && state.token === targetToken;
  const probeKey = `${targetUrl}\0${targetToken}`;
  if (isStillSaved() && inflightProbe && inflightProbe.key === probeKey) {
    return inflightProbe.promise;
  }

  const run = async (): Promise<RemoteAgentProbeResult> => {
    if (isStillSaved()) {
      clearReconnectTimer();
      // Keep any active offline cooldown intact until the probe actually succeeds so parallel
      // UI/folder requests don't stampede a dead host; automatic background probes also stay
      // silent so local fallback chats never flicker into "checking".
      if (!opts.silent && state.status !== "checking") {
        updateState({ ...state, status: "checking", error: undefined, unauthorized: undefined });
      }
    }

    let attempt = await fetchProbeOnce(targetUrl, targetToken, timeoutMs);
    // On mobile (iOS WKWebView / 5G+), the first request after foregrounding often hits a stale
    // keep-alive socket and fails immediately; one fresh retry recovers without tripping offline.
    if (!("res" in attempt) && !attempt.timedOut && timeoutMs >= 500 && !isRemoteHostBackgrounded()) {
      await new Promise((r) => setTimeout(r, 150));
      attempt = await fetchProbeOnce(targetUrl, targetToken, timeoutMs);
    }

    if (!("res" in attempt)) {
      const error = attempt.timedOut
        ? "Timed out reaching the remote host."
        : "Couldn't reach the remote host. Check the address and network.";
      if (isStillSaved()) markRemoteAgentOffline(error);
      return { ok: false, status: "offline", error };
    }

    const { res } = attempt;
    if (res.status === 401) {
      const error = targetToken
        ? "Unauthorized — check your access token."
        : "This server requires an access token.";
      if (isStillSaved()) markRemoteAgentOffline(error, { unauthorized: true });
      return { ok: false, status: "offline", error, unauthorized: true };
    }

    const text = await res.text();
    let data: { profiles?: unknown; error?: string } | null = null;
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }

    if (!res.ok) {
      const error =
        (typeof data?.error === "string" && data.error.trim()) ||
        `Server returned HTTP ${res.status}.`;
      if (isStillSaved()) markRemoteAgentOffline(error);
      return { ok: false, status: "offline", error };
    }

    if (!data || !Array.isArray(data.profiles)) {
      const error = "This server didn't return an Etude agent list.";
      if (isStillSaved()) markRemoteAgentOffline(error);
      return { ok: false, status: "offline", error };
    }

    const agentsCount = data.profiles.length;
    if (isStillSaved()) markRemoteAgentConnected(agentsCount);
    const profilesData =
      typeof (data as { default?: unknown }).default === "string"
        ? { default: (data as { default: string }).default, profiles: data.profiles }
        : undefined;
    return { ok: true, status: "connected", url: targetUrl, agentsCount, profilesData };
  };

  const promise = run().finally(() => {
    if (inflightProbe?.promise === promise) inflightProbe = null;
  });
  if (isStillSaved()) inflightProbe = { key: probeKey, promise };
  return promise;
}

/** Reactive hook for remote agent host configuration and live status. */
export function useRemoteAgent(): RemoteAgentState {
  const [snap, setSnap] = useState<RemoteAgentState>(state);
  useEffect(() => {
    const h = () => setSnap(state);
    window.addEventListener(REMOTE_AGENT_EVENT, h);
    setSnap((cur) => (cur === state ? cur : state));
    return () => window.removeEventListener(REMOTE_AGENT_EVENT, h);
  }, []);
  return snap;
}

// Recover automatically when the device comes back online or returns to the foreground (web & Capacitor).
if (typeof window !== "undefined") {
  window.addEventListener("online", () => {
    reconnectAttempt = 0;
    clearReconnectTimer();
    clearRemoteAgentCooldown();
    if (state.url && !state.unauthorized && (state.status === "offline" || state.status === "checking")) {
      void probeRemoteAgent();
    }
  });
  window.addEventListener("focus", () => {
    clearRemoteAgentCooldown();
    if (state.url && !state.unauthorized && state.status === "offline") {
      reconnectAttempt = 0;
      void probeRemoteAgent();
    }
  });
  window.addEventListener("pageshow", () => {
    handleRemoteHostAppState(true);
  });
  window.addEventListener("etude:app-state", (e) => {
    const isActive = (e as CustomEvent<{ isActive?: boolean }>).detail?.isActive;
    if (typeof isActive === "boolean") handleRemoteHostAppState(isActive);
  });
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => {
      handleRemoteHostAppState(document.visibilityState === "visible");
    });
  }
}
