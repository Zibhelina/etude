// Live SSE + polling subscription for /api/agent/cluster-graph/events.
// Uses fetch-based SSE through etudeFetch when a remote agent host is configured
// (e.g. Capacitor mobile over Tailscale) so Authorization headers and remote routing work cleanly.
import { safeJsonParse } from "@/lib/http";
import { isRemoteAgentCooldownActive, REMOTE_AGENT_EVENT, remoteAgentNow } from "@/lib/remote-agent";
import { withBase } from "@/lib/router";
import { etudeFetch, withApiToken } from "@/lib/transport";
import type { ClusterGraphSnapshot, StreamStatus } from "@/lib/agent-graph-api";

export interface ClusterGraphSubscriptionDeps {
  fetchGraph(signal?: AbortSignal): Promise<ClusterGraphSnapshot>;
  normalizeSnapshot(input: unknown): ClusterGraphSnapshot;
}

export interface ClusterGraphSubscriptionHandlers {
  onSnapshot(snapshot: ClusterGraphSnapshot): void;
  onStatus?(status: StreamStatus): void;
  onError?(error: Error): void;
}

async function readFetchSse(
  body: ReadableStream<Uint8Array>,
  onPayload: (data: string) => void,
  signal: AbortSignal,
): Promise<void> {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const emitBlock = (block: string) => {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trimStart())
      .join("\n")
      .trim();
    if (data) onPayload(data);
  };
  const onAbort = () => {
    void reader.cancel().catch(() => {});
  };
  signal.addEventListener("abort", onAbort, { once: true });
  try {
    while (!signal.aborted) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += dec.decode(value, { stream: true });
      const parts = buf.split(/\r?\n\r?\n/);
      buf = parts.pop() ?? "";
      for (const block of parts) emitBlock(block);
    }
    buf += dec.decode();
    if (buf.trim()) emitBlock(buf);
  } finally {
    signal.removeEventListener("abort", onAbort);
    try {
      await reader.cancel();
    } catch {}
  }
}

export function createClusterGraphSubscription(
  handlers: ClusterGraphSubscriptionHandlers,
  deps: ClusterGraphSubscriptionDeps,
): () => void {
  let closed = false;
  let es: EventSource | null = null;
  let fetchSseAbort: AbortController | null = null;
  let pollTimer: number | null = null;
  let reconnectTimer: number | null = null;
  let reconnectAttempt = 0;
  let pollAbort: AbortController | null = null;
  let lastRemoteUrl = remoteAgentNow().url;
  let lastRemoteToken = remoteAgentNow().token;

  const stopPolling = () => {
    if (pollTimer !== null) {
      window.clearInterval(pollTimer);
      pollTimer = null;
    }
    if (pollAbort) {
      pollAbort.abort();
      pollAbort = null;
    }
  };

  const pollOnce = async () => {
    if (closed || document.hidden) return;
    pollAbort?.abort();
    const ctl = new AbortController();
    pollAbort = ctl;
    try {
      const snap = await deps.fetchGraph(ctl.signal);
      if (!closed) {
        handlers.onSnapshot(snap);
        handlers.onStatus?.(snap.hubConnected ? "polling" : "offline");
      }
    } catch (err) {
      if (!closed && !ctl.signal.aborted) {
        handlers.onStatus?.("offline");
        handlers.onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    }
  };

  const startPolling = () => {
    if (closed || document.hidden || pollTimer !== null) return;
    handlers.onStatus?.("polling");
    void pollOnce();
    pollTimer = window.setInterval(() => {
      if (document.hidden) return stopPolling();
      void pollOnce();
    }, 4000);
  };

  const closeSse = () => {
    es?.close();
    es = null;
    if (fetchSseAbort) {
      fetchSseAbort.abort();
      fetchSseAbort = null;
    }
  };

  const clearReconnect = () => {
    if (reconnectTimer !== null) window.clearTimeout(reconnectTimer);
    reconnectTimer = null;
  };

  const scheduleReconnect = () => {
    if (closed || reconnectTimer !== null) return;
    const delay = Math.min(20_000, 3_000 * Math.pow(1.6, reconnectAttempt));
    reconnectAttempt += 1;
    reconnectTimer = window.setTimeout(() => {
      reconnectTimer = null;
      if (!closed && !document.hidden) connectSse();
    }, delay);
  };

  const handlePayload = (rawText: string) => {
    const parsed = safeJsonParse<unknown>(rawText);
    if (!parsed) return;
    const payload =
      parsed && typeof parsed === "object" && "snapshot" in parsed
        ? (parsed as { snapshot: unknown }).snapshot
        : parsed;
    const snap = deps.normalizeSnapshot(payload);
    handlers.onSnapshot(snap);
    handlers.onStatus?.(snap.hubConnected ? "live" : "offline");
  };

  const connectFetchSse = () => {
    closeSse();
    // Never fall back to the local browser worker's infinite SSE stream while remote host is in cooldown;
    // keep polling/retrying until cooldown clears or REMOTE_AGENT_EVENT reports connected.
    if (isRemoteAgentCooldownActive()) {
      startPolling();
      scheduleReconnect();
      return;
    }
    handlers.onStatus?.("connecting");
    const ctl = new AbortController();
    fetchSseAbort = ctl;
    void (async () => {
      try {
        const res = await etudeFetch("/api/agent/cluster-graph/events", {
          method: "GET",
          headers: { Accept: "text/event-stream" },
          signal: ctl.signal,
        });
        const ct = res.headers.get("content-type") ?? "";
        if (!res.ok || !res.body || !ct.includes("text/event-stream")) {
          void res.body?.cancel().catch(() => {});
          throw new Error(`Cluster graph SSE unavailable (${res.status})`);
        }
        if (closed || ctl.signal.aborted) {
          void res.body.cancel().catch(() => {});
          return;
        }
        reconnectAttempt = 0;
        stopPolling();
        handlers.onStatus?.("live");
        await readFetchSse(
          res.body,
          (data) => {
            if (closed || ctl.signal.aborted) return;
            reconnectAttempt = 0;
            stopPolling();
            handlePayload(data);
          },
          ctl.signal,
        );
      } catch {
        // Handled uniformly below when stream terminates unexpectedly.
      }
      if (closed || ctl.signal.aborted) return;
      if (fetchSseAbort === ctl) fetchSseAbort = null;
      startPolling();
      scheduleReconnect();
    })();
  };

  const connectSse = () => {
    if (closed || document.hidden) return;
    if (remoteAgentNow().url) {
      connectFetchSse();
      return;
    }
    if (typeof EventSource === "undefined") {
      startPolling();
      return;
    }
    closeSse();
    handlers.onStatus?.("connecting");
    try {
      const source = new EventSource(withApiToken(withBase("/api/agent/cluster-graph/events")));
      es = source;
      const markLive = () => {
        reconnectAttempt = 0;
        stopPolling();
      };
      source.addEventListener("open", () => {
        if (closed) return;
        markLive();
        handlers.onStatus?.("live");
      });
      source.addEventListener("graph", (ev) => {
        if (closed) return;
        markLive();
        handlePayload((ev as MessageEvent<string>).data);
      });
      source.onmessage = (ev) => {
        if (closed || !ev.data) return;
        markLive();
        handlePayload(String(ev.data));
      };
      source.onerror = () => {
        if (closed) return;
        closeSse();
        startPolling();
        scheduleReconnect();
      };
    } catch {
      startPolling();
    }
  };

  const onVisibility = () => {
    if (closed) return;
    if (document.hidden) {
      closeSse();
      stopPolling();
      clearReconnect();
      return;
    }
    reconnectAttempt = 0;
    void pollOnce();
    if (!es && !fetchSseAbort && reconnectTimer === null) connectSse();
  };

  const onRemoteChange = () => {
    if (closed || document.hidden) return;
    const cur = remoteAgentNow();
    const urlChanged = cur.url !== lastRemoteUrl;
    const tokenChanged = cur.token !== lastRemoteToken;
    lastRemoteUrl = cur.url;
    lastRemoteToken = cur.token;
    if (urlChanged || tokenChanged || (cur.url && cur.status === "connected" && !fetchSseAbort)) {
      reconnectAttempt = 0;
      clearReconnect();
      void pollOnce();
      connectSse();
    }
  };

  if (!document.hidden) {
    void pollOnce();
    connectSse();
  }
  document.addEventListener("visibilitychange", onVisibility);
  window.addEventListener(REMOTE_AGENT_EVENT, onRemoteChange);

  return () => {
    closed = true;
    closeSse();
    stopPolling();
    clearReconnect();
    document.removeEventListener("visibilitychange", onVisibility);
    window.removeEventListener(REMOTE_AGENT_EVENT, onRemoteChange);
  };
}
