import { useSyncExternalStore } from "react";
import { toast } from "sonner";
import type { InboxNotification, NotificationInput } from "../../../src/core/notifications.ts";
import { threads } from "./workbench-status";
import { agentApi, nextChatGeneration } from "./agent";
import { api, ApiError } from "./api";
import { dock, dockState, etudexSide } from "./agent-dock";
import { chatToPanel, tabKey } from "./agent-events";
import { isPhone } from "./device";
import { t } from "./i18n";
import { navigate } from "./router";
import { isRealtimeConnected, onRealtimeState, subscribeNotifications } from "./realtime";
import { safeJsonParse } from "./http";
import { onWindowWake } from "./focus-wake";

export type { InboxNotification };
type Target = Pick<InboxNotification, "id" | "chatId" | "noteId" | "route">;
type DesktopNotifications = {
  notify(input: NotificationInput & { id: string }): Promise<boolean>;
  onNotificationClick(fn: (target: Target) => void): () => void;
};
const desktop = (globalThis as { etudeDesktop?: Partial<DesktopNotifications> }).etudeDesktop;

interface Inbox {
  items: InboxNotification[];
  unread: number;
  status: "loading" | "ready" | "failed";
}
let inbox: Inbox = { items: [], unread: 0, status: "loading" };
const subscribers = new Set<() => void>();
const subscribe = (fn: () => void) => {
  subscribers.add(fn);
  return () => { subscribers.delete(fn); };
};
export const useInbox = () => useSyncExternalStore(subscribe, () => inbox);
export const useUnread = () => useSyncExternalStore(subscribe, () => inbox.unread);

let revision = 0;
let refreshing = false;
let queued = false;

// A commit can deliver its HTTP response and several socket frames in separate tasks.
const INBOX_BATCH_MS = 50;
let batch: number | undefined;
let mutations = 0;

function scheduleInbox() {
  if (batch === undefined) batch = window.setTimeout(refreshInbox, INBOX_BATCH_MS);
}

export async function refreshInbox() {
  window.clearTimeout(batch);
  batch = undefined;
  if (refreshing) {
    queued = true;
    return;
  }
  refreshing = true;
  const request = ++revision;
  try {
    const { notifications, unread } = await api.notifications.list();
    if (request !== revision) return;
    inbox = { items: notifications, unread, status: "ready" };
  } catch {
    if (request !== revision) return;
    inbox = { ...inbox, status: "failed" };
  } finally {
    refreshing = false;
    if (queued) {
      queued = false;
      void refreshInbox();
    }
  }
  if (request !== revision) return;
  for (const fn of subscribers) fn();
}

export async function updateInbox(action: () => Promise<unknown>) {
  const listener = receive;
  if (listener) mutations++;
  try {
    await action();
  } catch (err) {
    if (!(err instanceof ApiError && err.status === 404)) toast.error(t("inbox.error"));
  } finally {
    if (listener && listener === receive) mutations--;
    if (receive || !listener) scheduleInbox();
  }
}

export function openNotification({ id, chatId, noteId, route }: Target) {
  void updateInbox(() => api.notifications.read(id));
  if (chatId) {
    const chat = dockState().chats.find((c) => c.conv === chatId) ?? { key: tabKey(), conv: chatId };
    const side = etudexSide();
    if (isPhone()) chatToPanel(chat);
    else if (side) side.open(chat, undefined);
    else {
      dock.addWaiting(chat);
      navigate("/agents", { top: true });
    }
  } else if (noteId) navigate("/notes?id=" + encodeURIComponent(noteId), { top: true });
  else if (route?.startsWith("/") && new URL(route, location.origin).origin === location.origin) navigate(route, { top: true });
}

const recent = new Set<string>();
const storageKey = "etude.inbox.presented";
function claimBrowserAlert(id: string) {
  try {
    const ids = safeJsonParse<unknown>(localStorage.getItem(storageKey));
    const seen = Array.isArray(ids) ? ids : [];
    if (seen.includes(id)) return false;
    localStorage.setItem(storageKey, JSON.stringify([...seen.slice(-199), id]));
  } catch {
    // Private browsing may disable storage. The native tag still replaces a duplicate.
  }
  return true;
}

async function present(n: InboxNotification) {
  const { id, title, body, silent, chatId, noteId, route } = n;
  if (desktop?.notify && await desktop.notify({ id, title, body, silent, chatId: chatId ?? undefined, noteId: noteId ?? undefined, route: route ?? undefined })) return;
  if (!document.hidden || typeof Notification === "undefined" || Notification.permission !== "granted") return;
  const show = () => {
    if (!claimBrowserAlert(id)) return;
    const alert = new Notification(title, { body, silent, tag: id });
    alert.onclick = () => {
      window.focus();
      openNotification(n);
      alert.close();
    };
  };
  if (navigator.locks) await navigator.locks.request(storageKey, show);
  else show();
}

export function watchChatFocus(slot: string, id: string) {
  const sync = () => threads.focus(slot, !document.hidden && document.hasFocus() ? id : null);
  sync();
  window.addEventListener("focus", sync);
  window.addEventListener("blur", sync);
  document.addEventListener("visibilitychange", sync);
  return () => {
    window.removeEventListener("focus", sync);
    window.removeEventListener("blur", sync);
    document.removeEventListener("visibilitychange", sync);
    threads.focus(slot, null);
  };
}

// Changing the conversation detaches the stream while its turn can still be running.
// Only detached turns need follow-up requests. Batch them and ignore stale snapshots.
const attached = new Map<string, number>();
const detached = new Map<string, { generation: number; notify: boolean }>();
let checking = false;
let pendingCheck: number | undefined;

function trackDetached(id: string) {
  detached.set(id, { generation: nextChatGeneration(), notify: threads.wantsNotification(id) });
  window.clearTimeout(pendingCheck);
  queueMicrotask(checkDetached);
}

// A bell toggle can happen during a detached poll. Starts and finishes change
// the busy count and already have their own lifecycle, so skip those broadcasts.
function watchDetachedBells() {
  let busy = threads.busyChats;
  return threads.subscribe(() => {
    if (busy !== threads.busyChats) {
      busy = threads.busyChats;
      return;
    }
    for (const [id, token] of detached) {
      if (threads.wantsNotification(id) !== token.notify && threads.isRunning(id)) trackDetached(id);
    }
  });
}

export function completeReply(id: string) {
  detached.delete(id);
  threads.finish(id, notifyDone);
}

function checkDetached() {
  if (!receive || checking || !detached.size) return;
  checking = true;
  const listener = receive;
  const clock = threads.observationClock;
  const request = agentApi.list();
  // A sidebar poll may have started before this detach, even if we just joined it.
  const needsConfirmation = () => listener !== receive ||
    [...detached.values()].some(token => request.startedAtGen <= token.generation);
  void request.then(({ conversations, running, background }) => {
    if (listener !== receive) return;
    const active = new Set([...running, ...(background ?? [])]);
    const byId = new Map(conversations.map((c) => [c.id, c]));
    if (threads.finishedChats && clock === threads.observationClock && observed === clock && !needsConfirmation()) {
      threads.reconcileFinished(byId);
    }
    for (const [id, token] of detached) {
      if (request.startedAtGen <= token.generation || active.has(id)) continue;
      detached.delete(id);
      const chat = byId.get(id);
      if (!chat) threads.forget(id);
      else {
        if (chat.title && threads.isRunning(id)) threads.start(id, notificationTitle(chat.title));
        threads.finish(id, notifyDone);
      }
    }
  }).catch(() => {
    // A lost connection does not complete the turn. Retry while a detached turn remains.
  }).finally(() => {
    checking = false;
    if (receive && detached.size) {
      if (needsConfirmation()) queueMicrotask(checkDetached);
      else pendingCheck = window.setTimeout(checkDetached, 4000);
    }
  });
}

function notificationTitle(title: string) {
  return [...(title.replace(/\p{Cc}/gu, " ").trim() || t("agent.newChat"))].slice(0, 160).join("");
}

export function observeRunning(id: string, title: string) {
  threads.start(id, notificationTitle(title));
  detached.delete(id);
  attached.set(id, (attached.get(id) ?? 0) + 1);
  return () => {
    const count = (attached.get(id) ?? 1) - 1;
    if (count) attached.set(id, count);
    else {
      attached.delete(id);
      if (threads.isRunning(id)) trackDetached(id);
    }
  };
}

type ConversationList = Awaited<ReturnType<typeof agentApi.list>>;
let observed = threads.observationClock;
const consumed = new WeakSet<ConversationList>();

function applyList(result: ConversationList) {
  consumed.add(result);
  observed = threads.observationClock;
  if (threads.finishedChats) threads.reconcileFinished(new Set(result.conversations.map(c => c.id)));
  const running = new Set([...result.running, ...(result.background ?? [])]);
  for (const c of result.conversations) {
    if (running.has(c.id) && !threads.isRunning(c.id)) {
      threads.start(c.id, notificationTitle(c.title));
      trackDetached(c.id);
    }
  }
}

export function observeBackgroundChats(result: ConversationList) {
  if (consumed.has(result)) return;
  const clock = threads.observationClock;
  if (clock === observed || (!result.running.length && !result.background?.length && !threads.finishedChats)) return applyList(result);
  // A sidebar response can predate a local completion or focus change.
  consumed.add(result);
  void agentApi.list().then(fresh => {
    if (clock === threads.observationClock && !consumed.has(fresh)) applyList(fresh);
  }).catch(() => {
    // Keep the local observation until the next successful poll.
  });
}

let receive: ((n: InboxNotification) => void) | undefined;
export async function notifyDone(input: NotificationInput) {
  try {
    const { notification } = await api.notifications.send(input);
    receive?.(notification);
  } catch {
    toast.error(t("inbox.error"));
  }
}

export function listenToInbox(show: (n: InboxNotification) => void) {
  receive = (n) => {
    if (recent.has(n.id)) return;
    recent.add(n.id);
    if (recent.size > 200) recent.delete(recent.values().next().value!);
    scheduleInbox();
    if (n.readAt !== null) return;
    show(n);
    void present(n).catch(() => toast.error(t("inbox.error")));
  };
  // Reconfirm turns that survived a listener remount, including bell changes while away.
  for (const id of detached.keys()) trackDetached(id);
  const offBells = watchDetachedBells();
  checkDetached();
  const offClick = desktop?.onNotificationClick?.(openNotification);
  const offWake = onWindowWake(scheduleInbox);
  let initialOpen = !isRealtimeConnected();
  const offState = onRealtimeState(connected => {
    if (connected && (!initialOpen || inbox.status === "failed")) scheduleInbox();
    initialOpen = false;
  });
  const offInbox = subscribeNotifications(item => {
    if (item) receive?.(item);
    // A pending write already schedules a read when it settles, including on failure.
    else if (!mutations) scheduleInbox();
  });
  void refreshInbox();
  return () => {
    receive = undefined;
    mutations = 0;
    window.clearTimeout(pendingCheck);
    window.clearTimeout(batch);
    batch = undefined;
    revision++;
    queued = false;
    offBells();
    offClick?.();
    offWake();
    offState();
    offInbox();
  };
}
