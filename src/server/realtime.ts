// Multiplexed realtime WebSocket hub (/api/ws) for Etude's desktop and browser clients.
// Carries view remote commands, external-agent background tasks, and live agent turn streams
// over ONE WebSocket per window instead of consuming Chromium's 6-connection HTTP/1.1 pool.
import * as fs from "node:fs";
import type { FSWatcher } from "node:fs";
import type { Etude } from "../core/engine.ts";
import { agentFor, type AgentEvent } from "../core/agent.ts";
import { viewCommandsAfter, viewDir, viewQueueStamp } from "../core/view-remote.ts";
import { hostAllowed, isNativeAppOrigin } from "./app.ts";
import type { AppOptions } from "./route-ctx.ts";
import { getViewOwner, onViewOwnerChange } from "./view-owner.ts";
import { attachWsServer, type UpgradeEmitter, type WsConnection } from "./ws.ts";

interface ViewSub {
  conn: WsConnection;
  after: number;
}

type ClientMsg =
  | { type: "ping" }
  | { type: "view.sub"; after?: number }
  | { type: "view.unsub" }
  | { type: "tasks.sub"; convId: string }
  | { type: "tasks.unsub"; convId: string }
  | { type: "turn.sub"; turnId: string; subId?: string; fresh?: boolean }
  | { type: "turn.unsub"; turnId?: string; subId?: string };

/** Strips default `:80` / `:443` port from a Host header to match `new URL(origin).host` normalization. */
function normalizeHostForProtocol(rawHost: string, protocol: string): string {
  const h = rawHost.trim().toLowerCase();
  if (protocol === "https:" && h.endsWith(":443")) return h.slice(0, -4);
  if (protocol === "http:" && h.endsWith(":80")) return h.slice(0, -3);
  return h;
}

/**
 * Attaches Etude's multiplexed `/api/ws` endpoint to an HTTP server, enforcing the same
 * Host, Origin, and bearer-token security checks as `/api/*`.
 */
export function attachRealtimeWs(server: UpgradeEmitter, etude: Etude, opts: AppOptions = {}): () => void {
  const agent = agentFor(etude);
  const allowHosts = new Set((opts.allowHosts ?? []).map((h) => h.toLowerCase()));

  // Shared view-command watcher across every subscribed WS client (zero per-window 20 s long-polls).
  const viewSubs = new Map<WsConnection, ViewSub>();
  let cachedViewDir: string | null = null;
  const getViewDir = () => (cachedViewDir ??= viewDir(etude.home, etude.path));
  let viewTimer: ReturnType<typeof setInterval> | null = null;
  let viewWatcher: FSWatcher | null = null;
  let viewDebounce: ReturnType<typeof setTimeout> | null = null;
  let lastViewStamp: string | null = null;
  let lastOwner: string | null = null;
  let stopOwnerWatch: (() => void) | null = null;

  const sendJson = (conn: WsConnection, msg: unknown) => {
    if (!conn.closed) conn.send(JSON.stringify(msg));
  };

  const broadcastView = (forceOwner = false) => {
    if (!viewSubs.size) return;
    try {
      const owner = getViewOwner(etude);
      const ownerChanged = forceOwner || owner !== lastOwner;
      const dir = getViewDir();
      const stamp = viewQueueStamp(dir);
      if (!ownerChanged && stamp === lastViewStamp) return;
      for (const sub of [...viewSubs.values()]) {
        const r = viewCommandsAfter(dir, sub.after);
        if (r.commands.length || ownerChanged) {
          sub.after = Math.max(sub.after, r.seq);
          sendJson(sub.conn, { type: "view.commands", seq: r.seq, commands: r.commands, owner });
        }
      }
      lastOwner = owner;
      lastViewStamp = stamp;
    } catch {
      // A transient queue read failure must neither escape the timer nor consume the update.
      lastViewStamp = null;
    }
  };

  const stopViewWatcher = () => {
    if (viewTimer) {
      clearInterval(viewTimer);
      viewTimer = null;
    }
    if (viewDebounce) {
      clearTimeout(viewDebounce);
      viewDebounce = null;
    }
    if (viewWatcher) {
      try {
        viewWatcher.close();
      } catch {}
      viewWatcher = null;
    }
    stopOwnerWatch?.();
    stopOwnerWatch = null;
  };

  const syncViewWatcher = () => {
    if (viewSubs.size > 0 && !viewTimer) {
      // Reconcile once even if an external writer appended between the initial read and subscribing.
      lastViewStamp = null;
      lastOwner = getViewOwner(etude);
      const dir = getViewDir();
      try {
        if (typeof fs.watch === "function") {
          viewWatcher = fs.watch(dir, { persistent: false }, (_event, filename) => {
            if (filename && !String(filename).startsWith("commands.jsonl")) return;
            if (viewDebounce) return;
            viewDebounce = setTimeout(() => {
              viewDebounce = null;
              broadcastView(false);
            }, 16);
            viewDebounce.unref?.();
          });
          viewWatcher.on("error", () => {
            try {
              viewWatcher?.close();
            } catch {}
            viewWatcher = null;
          });
        }
      } catch {
        viewWatcher = null;
      }
      // Best-effort fs.watch delivers updates immediately; 1 s interval stays as a low-churn safety net.
      viewTimer = setInterval(() => broadcastView(false), 1000);
      viewTimer.unref?.();
      stopOwnerWatch = onViewOwnerChange(etude, () => broadcastView(true));
    } else if (viewSubs.size === 0 && (viewTimer || viewWatcher || stopOwnerWatch)) {
      stopViewWatcher();
    }
  };

  const detachWs = attachWsServer(server, {
    path: "/api/ws",
    authorize: ({ req, url }) => {
      // Host check: blocks DNS rebinding on localhost, matching app.ts.
      const checkHost = !opts.token || opts.localOnly;
      const rawHost = String(req.headers.host ?? "").toLowerCase();
      if (checkHost && rawHost && !hostAllowed(rawHost, allowHosts)) {
        return { status: 421, message: `host "${rawHost}" refused` };
      }
      // Origin check: blocks cross-site WebSocket hijacking (CSWSH).
      const origin = String(req.headers.origin ?? "").trim();
      if (origin) {
        if (origin.toLowerCase() === "null") {
          return { status: 403, message: "cross-origin websocket refused" };
        }
        if (!isNativeAppOrigin(origin)) {
          // When behind a trusted local reverse proxy (e.g. Tailscale Serve), take the rightmost
          // X-Forwarded-Host entry and STILL validate it against hostAllowed() on local/unauthenticated servers.
          const rawFwdList = String(req.headers["x-forwarded-host"] ?? "")
            .split(",")
            .map((s) => s.trim())
            .filter(Boolean);
          const rawFwd = rawFwdList.length ? rawFwdList[rawFwdList.length - 1] : "";
          const validFwd = rawFwd && (!checkHost || hostAllowed(rawFwd, allowHosts)) ? rawFwd : "";
          try {
            const o = new URL(origin);
            const oHost = o.host.toLowerCase();
            const normHost = rawHost ? normalizeHostForProtocol(rawHost, o.protocol) : "";
            const normFwd = validFwd ? normalizeHostForProtocol(validFwd, o.protocol) : "";
            const sameHost = (normHost && oHost === normHost) || (normFwd && oHost === normFwd);
            const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(oHost);
            if (!sameHost && !loopback) {
              return { status: 403, message: "cross-origin websocket refused" };
            }
          } catch {
            return { status: 403, message: "bad origin" };
          }
        }
      }
      // Bearer token check: matches /api/* middleware.
      if (opts.token) {
        const auth = String(req.headers.authorization ?? "");
        const q = url.searchParams.get("token");
        if (auth !== `Bearer ${opts.token}` && q !== opts.token) {
          return { status: 401, message: "unauthorized" };
        }
      }
      return null;
    },
    onConnection: (conn) => {
      const taskUnsubs = new Map<string, () => void>();
      const turnUnsubs = new Map<string, () => void>();

      const cleanupConn = () => {
        if (viewSubs.delete(conn)) syncViewWatcher();
        for (const stop of taskUnsubs.values()) {
          try {
            stop();
          } catch {}
        }
        taskUnsubs.clear();
        for (const stop of turnUnsubs.values()) {
          try {
            stop();
          } catch {}
        }
        turnUnsubs.clear();
      };
      conn.onClose(cleanupConn);

      conn.onMessage((raw) => {
        let msg: ClientMsg;
        try {
          msg = JSON.parse(raw) as ClientMsg;
        } catch {
          return;
        }
        if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;

        switch (msg.type) {
          case "ping":
            sendJson(conn, { type: "pong" });
            return;

          case "view.sub": {
            try {
              const after = typeof msg.after === "number" && Number.isFinite(msg.after) ? msg.after : undefined;
              const owner = getViewOwner(etude);
              const r = viewCommandsAfter(getViewDir(), after ?? Infinity);
              const seq = Math.max(after ?? 0, r.seq);
              viewSubs.set(conn, { conn, after: seq });
              syncViewWatcher();
              sendJson(conn, after === undefined ? { type: "view.init", seq, owner } : { type: "view.commands", seq, commands: r.commands, owner });
            } catch {
              conn.close(1011, "view queue unavailable");
            }
            return;
          }

          case "view.unsub":
            if (viewSubs.delete(conn)) syncViewWatcher();
            return;

          case "tasks.sub": {
            const convId = typeof msg.convId === "string" ? msg.convId : "";
            if (!convId || taskUnsubs.has(convId)) return;
            if (!agent.hasConversation(convId)) return;
            const stop = agent.followTasks(convId, (tasks) => {
              sendJson(conn, { type: "tasks", convId, tasks });
            });
            if (conn.closed) {
              stop();
              return;
            }
            taskUnsubs.set(convId, stop);
            return;
          }

          case "tasks.unsub": {
            const convId = typeof msg.convId === "string" ? msg.convId : "";
            const stop = taskUnsubs.get(convId);
            if (stop) {
              taskUnsubs.delete(convId);
              stop();
            }
            return;
          }

          case "turn.sub": {
            const turnId = typeof msg.turnId === "string" ? msg.turnId : "";
            if (!turnId) return;
            // Support multiple independent views subscribing to the same turnId via unique subId.
            const subKey = typeof msg.subId === "string" && msg.subId ? msg.subId : turnId;
            const prev = turnUnsubs.get(subKey);
            if (prev) {
              turnUnsubs.delete(subKey);
              prev();
            }
            const fresh = msg.fresh === true;
            const subPayload = typeof msg.subId === "string" && msg.subId ? { subId: msg.subId } : {};
            let ended = false;
            const finish = () => {
              if (ended) return;
              ended = true;
              const unsub = turnUnsubs.get(subKey);
              if (unsub) {
                turnUnsubs.delete(subKey);
                unsub();
              }
              sendJson(conn, { type: "turn.end", turnId, ...subPayload });
            };
            const stop = agent.follow(
              turnId,
              (e: AgentEvent, replay: boolean) => {
                // On initial attach right after POST /messages?async=1, the client already received `start` in the HTTP response.
                if (fresh && replay && e.type === "start") return;
                sendJson(conn, { type: "turn.event", turnId, ...subPayload, event: e, replay: fresh ? false : replay });
                if (e.type === "done") finish();
              },
              () => finish(),
            );
            if (!stop) {
              sendJson(conn, { type: "turn.missing", turnId, ...subPayload });
              return;
            }
            if (ended || conn.closed) {
              stop();
              return;
            }
            turnUnsubs.set(subKey, stop);
            return;
          }

          case "turn.unsub": {
            const subKey =
              typeof msg.subId === "string" && msg.subId
                ? msg.subId
                : typeof msg.turnId === "string"
                  ? msg.turnId
                  : "";
            const stop = turnUnsubs.get(subKey);
            if (stop) {
              turnUnsubs.delete(subKey);
              stop();
            }
            return;
          }
        }
      });
    },
  });

  const closeAll = () => {
    stopViewWatcher();
    viewSubs.clear();
    detachWs();
  };

  etude.onClose(closeAll);
  return closeAll;
}
