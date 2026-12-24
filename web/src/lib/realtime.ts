// Single multiplexed WebSocket client (/api/ws) per Etude window.
// Moves view remote commands, external-agent background tasks, and streaming agent turns off
// Chromium's 6-connection-per-origin HTTP/1.1 pool so opening many chats or windows can never
// deadlock normal API requests (decks, notes, saves, stop/confirm).
import { apiToken, etudeFetch, isLocal } from "./transport";
import { safeJsonParse } from "./http";
import type { AgentEvent, BackgroundTask } from "./agent";
import type { InboxNotification } from "../../../src/core/notifications.ts";
import type { ViewCommand } from "./api";

type ViewCommandWithSeq = ViewCommand & { seq: number };

interface ViewSubscriber {
  getAfter(): number | null;
  onInit(seq: number, owner: string | null): void;
  onCommands(seq: number, commands: ViewCommandWithSeq[], owner: string | null): void;
}

interface TurnSubscriber {
  turnId: string;
  onEvent(e: AgentEvent, replay: boolean): void;
  onDone(reason: "done" | "missing" | "disconnected" | "aborted"): void;
}

type ServerMsg =
  | { type: "pong" }
  | { type: "notification"; notification: InboxNotification }
  | { type: "notifications.changed" }
  | { type: "view.init"; seq: number; owner: string | null }
  | { type: "view.commands"; seq: number; commands: ViewCommandWithSeq[]; owner: string | null }
  | { type: "tasks"; convId: string; tasks: BackgroundTask[] }
  | { type: "turn.event"; turnId: string; subId?: string; event: AgentEvent; replay?: boolean }
  | { type: "turn.end"; turnId: string; subId?: string }
  | { type: "turn.missing"; turnId: string; subId?: string };

const RECONNECT_STEPS_MS = [400, 800, 1500, 3000, 5000, 15_000, 30_000];
const FALLBACK_TASKS_POLL_MS = 4000;
const PING_EVERY_MS = 30_000;
const PONG_TIMEOUT_MS = 5_000;

let ws: WebSocket | null = null;
let dropCurrentSocket: (() => void) | null = null;
let reconnectAttempt = 0;
let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
let pingTimer: ReturnType<typeof setInterval> | null = null;
let pongDeadline: ReturnType<typeof setTimeout> | null = null;
let started = false;
let listenersBound = false;
let subSeq = 0;

const stateSubs = new Set<(connected: boolean) => void>();
const openWaiters = new Set<() => void>();
const notificationSubs = new Set<(item?: InboxNotification) => void>();
const viewSubs = new Set<ViewSubscriber>();
const taskSubs = new Map<string, Set<(tasks: BackgroundTask[]) => void>>();
const lastTasks = new Map<string, BackgroundTask[]>();
const turnSubs = new Map<string, TurnSubscriber>();

// Shared non-blocking HTTP fallback for background tasks when WS is unavailable (NEVER per-chat SSE).
let fallbackTaskTimer: ReturnType<typeof setInterval> | null = null;
let fallbackTaskBusy = false;

function canUseWs(): boolean {
  return typeof window !== "undefined" && typeof WebSocket !== "undefined" && !isLocal();
}

function isHidden(): boolean {
  return typeof document !== "undefined" && document.visibilityState === "hidden";
}

function wsUrl(): string {
  const proto = location.protocol === "https:" ? "wss:" : "ws:";
  const token = apiToken();
  return `${proto}//${location.host}/api/ws${token ? `?token=${encodeURIComponent(token)}` : ""}`;
}

function notifyState(connected: boolean) {
  for (const fn of stateSubs) {
    try {
      fn(connected);
    } catch {}
  }
}

function flushOpenWaiters() {
  const list = [...openWaiters];
  openWaiters.clear();
  for (const fn of list) fn();
}

function sendMsg(msg: unknown): boolean {
  if (!ws || ws.readyState !== WebSocket.OPEN) return false;
  try {
    ws.send(JSON.stringify(msg));
    return true;
  } catch {
    return false;
  }
}

function clearPingTimers() {
  if (pingTimer) {
    clearInterval(pingTimer);
    pingTimer = null;
  }
  if (pongDeadline) {
    clearTimeout(pongDeadline);
    pongDeadline = null;
  }
}

/** Sends an application-level ping and forces reconnect if the socket is half-open (sleep/wake, Tailscale drop). */
function probeAlive() {
  const sock = ws;
  if (!sock || sock.readyState !== WebSocket.OPEN || pongDeadline) return;
  if (!sendMsg({ type: "ping" })) return;
  pongDeadline = setTimeout(() => {
    pongDeadline = null;
    if (ws === sock) {
      try {
        sock.close();
      } catch {}
      // Don't wait 30-60 s for a blackholed TCP close handshake before detaching & reconnecting.
      dropCurrentSocket?.();
    }
  }, PONG_TIMEOUT_MS);
}

function startPingLoop() {
  clearPingTimers();
  if (typeof window === "undefined") return;
  pingTimer = window.setInterval(() => {
    if (!isHidden() && isRealtimeConnected()) probeAlive();
  }, PING_EVERY_MS);
}

function stopFallbackTaskPoll() {
  if (fallbackTaskTimer) {
    clearInterval(fallbackTaskTimer);
    fallbackTaskTimer = null;
  }
}

async function pollFallbackTasks() {
  if (fallbackTaskBusy || isRealtimeConnected() || !taskSubs.size || isHidden()) return;
  fallbackTaskBusy = true;
  try {
    const ids = [...taskSubs.keys()];
    const res = await etudeFetch(`/api/agent/tasks?ids=${encodeURIComponent(ids.join(","))}`);
    if (!res.ok) return;
    const data = safeJsonParse<{ tasks?: Record<string, BackgroundTask[]> }>(await res.text());
    const map = data?.tasks;
    if (!map) return;
    for (const [convId, tasks] of Object.entries(map)) {
      const subs = taskSubs.get(convId);
      if (!subs || !Array.isArray(tasks)) continue;
      lastTasks.set(convId, tasks);
      for (const fn of subs) {
        try {
          fn(tasks);
        } catch {}
      }
    }
  } catch {
    // Offline or server restarting: next tick retries.
  } finally {
    fallbackTaskBusy = false;
  }
}

function syncFallbackTaskPoll() {
  if (!taskSubs.size || isRealtimeConnected() || isLocal()) {
    stopFallbackTaskPoll();
    return;
  }
  if (!fallbackTaskTimer && typeof window !== "undefined") {
    fallbackTaskTimer = window.setInterval(() => void pollFallbackTasks(), FALLBACK_TASKS_POLL_MS);
  }
}

function handleServerMsg(raw: string) {
  if (pongDeadline) {
    clearTimeout(pongDeadline);
    pongDeadline = null;
  }
  const msg = safeJsonParse<ServerMsg>(raw);
  if (!msg || typeof msg !== "object" || typeof msg.type !== "string") return;
  switch (msg.type) {
    case "pong":
      return;
    case "notification":
    case "notifications.changed":
      for (const subscriber of notificationSubs) {
        try {
          subscriber(msg.type === "notification" ? msg.notification : undefined);
        } catch (error) {
          console.error(error);
        }
      }
      return;
    case "view.init":
      for (const sub of viewSubs) {
        try {
          sub.onInit(msg.seq, msg.owner ?? null);
        } catch {}
      }
      return;
    case "view.commands":
      for (const sub of viewSubs) {
        try {
          sub.onCommands(msg.seq, Array.isArray(msg.commands) ? msg.commands : [], msg.owner ?? null);
        } catch {}
      }
      return;
    case "tasks": {
      const subs = taskSubs.get(msg.convId);
      if (!subs || !Array.isArray(msg.tasks)) return;
      lastTasks.set(msg.convId, msg.tasks);
      for (const fn of subs) {
        try {
          fn(msg.tasks);
        } catch {}
      }
      return;
    }
    case "turn.event": {
      const key = msg.subId ?? msg.turnId;
      const sub = turnSubs.get(key);
      if (!sub) return;
      try {
        sub.onEvent(msg.event, !!msg.replay);
      } catch {}
      return;
    }
    case "turn.end": {
      const key = msg.subId ?? msg.turnId;
      const sub = turnSubs.get(key);
      if (!sub) return;
      turnSubs.delete(key);
      sub.onDone("done");
      return;
    }
    case "turn.missing": {
      const key = msg.subId ?? msg.turnId;
      const sub = turnSubs.get(key);
      if (!sub) return;
      turnSubs.delete(key);
      sub.onDone("missing");
      return;
    }
  }
}

function scheduleReconnect() {
  if (!started || reconnectTimer || !canUseWs() || isHidden()) return;
  const base = RECONNECT_STEPS_MS[Math.min(reconnectAttempt, RECONNECT_STEPS_MS.length - 1)];
  reconnectAttempt++;
  const jitter = Math.round(base * (0.85 + Math.random() * 0.3));
  reconnectTimer = setTimeout(() => {
    reconnectTimer = null;
    if (!isHidden()) openSocket();
  }, jitter);
}

/** Lets go of the current socket and tells everyone who was relying on it. Every way a connection ends comes through here. */
function detachSocket(): WebSocket | null {
  const sock = ws;
  ws = null;
  dropCurrentSocket = null;
  clearPingTimers();
  // Notify any active turn streams so the chat recovers cleanly.
  const dropped = [...turnSubs.values()];
  turnSubs.clear();
  for (const sub of dropped) {
    try {
      sub.onDone("disconnected");
    } catch {}
  }
  if (sock) notifyState(false);
  flushOpenWaiters();
  return sock;
}

function openSocket() {
  if (!canUseWs()) return;
  if (ws && (ws.readyState === WebSocket.OPEN || ws.readyState === WebSocket.CONNECTING)) return;
  let sock: WebSocket;
  try {
    sock = new WebSocket(wsUrl());
  } catch {
    scheduleReconnect();
    return;
  }
  ws = sock;

  sock.addEventListener("open", () => {
    if (ws !== sock) return;
    reconnectAttempt = 0;
    stopFallbackTaskPoll();
    startPingLoop();
    // Re-register view and background-task subscriptions on the fresh socket.
    for (const sub of viewSubs) {
      const after = sub.getAfter();
      sendMsg(after === null ? { type: "view.sub" } : { type: "view.sub", after });
    }
    for (const convId of taskSubs.keys()) {
      sendMsg({ type: "tasks.sub", convId });
    }
    notifyState(true);
    flushOpenWaiters();
  });

  sock.addEventListener("message", (ev) => {
    if (ws !== sock || typeof ev.data !== "string") return;
    handleServerMsg(ev.data);
  });

  const handleClose = () => {
    if (ws !== sock) return;
    detachSocket();
    syncFallbackTaskPoll();
    scheduleReconnect();
  };
  dropCurrentSocket = handleClose;

  sock.addEventListener("close", handleClose);
  sock.addEventListener("error", () => {
    // Browser always follows error with close; closing explicitly avoids lingering sockets.
    try {
      if (sock.readyState === WebSocket.OPEN || sock.readyState === WebSocket.CONNECTING) sock.close();
    } catch {}
  });
}

function stopSocket() {
  started = false;
  if (reconnectTimer) clearTimeout(reconnectTimer);
  reconnectTimer = null;
  // Detach before closing: the close event of a page entering the back/forward cache can arrive after it returns.
  detachSocket()?.close(1000);
  stopFallbackTaskPoll();
}

function hasSubscribers(): boolean {
  return !!(notificationSubs.size || viewSubs.size || taskSubs.size || turnSubs.size || openWaiters.size || stateSubs.size);
}

function stopIfIdle() {
  if (!hasSubscribers()) stopSocket();
}

function bindGlobalListeners() {
  if (listenersBound || typeof window === "undefined") return;
  listenersBound = true;
  const nudge = () => {
    if (!started || !canUseWs() || isHidden()) return;
    if (isRealtimeConnected()) {
      // Verify the connection survived sleep/wake or a network switch.
      probeAlive();
      return;
    }
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    reconnectAttempt = 0;
    openSocket();
  };
  window.addEventListener("online", nudge);
  document.addEventListener("visibilitychange", nudge);
  window.addEventListener("pageshow", (e) => {
    if ((e as PageTransitionEvent).persisted && hasSubscribers()) {
      reconnectAttempt = 0;
      connectRealtime();
      syncFallbackTaskPoll();
    }
  });
  window.addEventListener("pagehide", stopSocket);
}

/** True when the shared `/api/ws` socket is currently open and ready. */
export function isRealtimeConnected(): boolean {
  return !!ws && ws.readyState === WebSocket.OPEN;
}

/** Starts the shared WebSocket connection (idempotent). */
export function connectRealtime(): void {
  if (!canUseWs()) return;
  started = true;
  bindGlobalListeners();
  openSocket();
}

/**
 * Ensures the shared WebSocket is connecting and waits briefly if it is mid-handshake,
 * returning whether it is ready to carry a multiplexed turn stream.
 */
export async function ensureRealtimeReady(waitMs = 150): Promise<boolean> {
  if (!canUseWs()) return false;
  connectRealtime();
  if (isRealtimeConnected()) return true;
  if (!ws || ws.readyState !== WebSocket.CONNECTING || waitMs <= 0) return false;
  await new Promise<void>((resolve) => {
    let done = false;
    const finish = () => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      openWaiters.delete(finish);
      resolve();
    };
    const timer = setTimeout(finish, waitMs);
    openWaiters.add(finish);
  });
  return isRealtimeConnected();
}

/** Subscribes to WebSocket connection state changes. */
export function onRealtimeState(fn: (connected: boolean) => void): () => void {
  stateSubs.add(fn);
  return () => void stateSubs.delete(fn);
}

// The server broadcasts Inbox changes to every connected window.
export function subscribeNotifications(fn: (item?: InboxNotification) => void) {
  notificationSubs.add(fn);
  connectRealtime();
  return () => {
    notificationSubs.delete(fn);
    stopIfIdle();
  };
}

/** Subscribes to view remote commands over the shared WebSocket. */
export function subscribeView(sub: ViewSubscriber): () => void {
  viewSubs.add(sub);
  connectRealtime();
  if (isRealtimeConnected()) {
    const after = sub.getAfter();
    sendMsg(after === null ? { type: "view.sub" } : { type: "view.sub", after });
  }
  return () => {
    viewSubs.delete(sub);
    if (!viewSubs.size) sendMsg({ type: "view.unsub" });
    stopIfIdle();
  };
}

/**
 * Subscribes to live background tasks for a conversation over the shared WebSocket
 * (falling back to a single batched non-blocking poll when WS is unavailable).
 */
export function subscribeTasks(convId: string, onTasks: (tasks: BackgroundTask[]) => void): () => void {
  let set = taskSubs.get(convId);
  const first = !set;
  if (!set) {
    set = new Set();
    taskSubs.set(convId, set);
  }
  set.add(onTasks);
  // Deliver cached snapshot immediately when a second subscriber joins an already-watched conversation.
  const cached = lastTasks.get(convId);
  if (!first && cached) {
    try {
      onTasks(cached);
    } catch {}
  }
  connectRealtime();
  if (first && isRealtimeConnected()) {
    sendMsg({ type: "tasks.sub", convId });
  } else {
    syncFallbackTaskPoll();
  }
  return () => {
    set!.delete(onTasks);
    if (set!.size === 0) {
      taskSubs.delete(convId);
      lastTasks.delete(convId);
      sendMsg({ type: "tasks.unsub", convId });
      syncFallbackTaskPoll();
      stopIfIdle();
    }
  };
}

/**
 * Streams a running agent turn over the shared WebSocket until it ends, disconnects, or `signal` aborts.
 * Each caller gets an independent `subId` so two views showing the same chat never kick each other off.
 */
export function subscribeTurn(
  turnId: string,
  opts: { fresh?: boolean },
  onEvent: (e: AgentEvent, replay: boolean) => void,
  signal?: AbortSignal,
): Promise<"done" | "missing" | "disconnected" | "aborted"> {
  if (signal?.aborted) return Promise.resolve("aborted");
  if (!isRealtimeConnected()) return Promise.resolve("disconnected");

  const subId = `t${++subSeq}`;
  return new Promise((resolve) => {
    let settled = false;
    const finish = (reason: "done" | "missing" | "disconnected" | "aborted") => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener("abort", onAbort);
      if (turnSubs.get(subId)?.onDone === finish) turnSubs.delete(subId);
      resolve(reason);
    };
    const onAbort = () => {
      sendMsg({ type: "turn.unsub", turnId, subId });
      finish("aborted");
    };
    signal?.addEventListener("abort", onAbort, { once: true });

    turnSubs.set(subId, { turnId, onEvent, onDone: finish });
    if (!sendMsg({ type: "turn.sub", turnId, subId, fresh: !!opts.fresh })) {
      finish("disconnected");
    }
  });
}
