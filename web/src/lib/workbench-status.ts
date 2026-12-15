// Reactive Workbench presence store: tracks open documents, open AI chats, and busy/streaming
// chats across Workbench panes so the desktop Sidebar can render quiet open-work indicators while
// viewing App Rooms without forcing full-tree re-renders.
import { useSyncExternalStore } from "react";
import { panes, type Layout } from "./note-layout.ts";

interface WorkbenchCounts {
  readonly openDocs: number;
  readonly openChats: number;
  readonly busyChats: number;
}

export interface WorkbenchStatus extends WorkbenchCounts {
  readonly finishedChats: number;
}

export function badgeNumber(count: number) {
  return count > 9 ? "9+" : String(count);
}

const CHAT_PREFIX = "chat:";
const START_PREFIX = "new:";
const SCREEN_PREFIX = "screen:";

/** Computes unique open Notebook document count across all Notebook panes (excluding start, chat, and screen tabs). */
export function computeNotebookStatus(layout: Layout): { openDocs: number } {
  const docs = new Set<string>();
  for (const pane of panes(layout.root)) {
    for (const tid of pane.tabs) {
      if (!tid.startsWith(CHAT_PREFIX) && !tid.startsWith(START_PREFIX) && !tid.startsWith(SCREEN_PREFIX)) {
        docs.add(tid);
      }
    }
  }
  return { openDocs: docs.size };
}

/**
 * Computes unique open & busy AI chat counts across all Etudex panes.
 * When `dockedChats` is provided, a lone unstarted blank home chat (`conv === null` and idle) is treated
 * as Etudex's empty home screen (`openChats: 0`) so the sidebar badge stays quiet until a chat starts or
 * multiple chat tabs are open.
 */
export function computeEtudexStatus(
  layout: Layout,
  chatMetas: Readonly<Record<string, { busy?: boolean } | undefined>>,
  dockedChats?: readonly { key: string; conv: string | null }[],
): { openChats: number; busyChats: number } {
  const allChats = new Set<string>();
  const busy = new Set<string>();
  for (const pane of panes(layout.root)) {
    for (const tid of pane.tabs) {
      if (!tid.startsWith(CHAT_PREFIX)) continue;
      allChats.add(tid);
      if (chatMetas[tid.slice(CHAT_PREFIX.length)]?.busy === true) {
        busy.add(tid);
      }
    }
  }
  if (dockedChats && allChats.size === 1 && busy.size === 0) {
    const [onlyTid] = allChats;
    const key = onlyTid.slice(CHAT_PREFIX.length);
    const entry = dockedChats.find((c) => c.key === key);
    if (entry && entry.conv === null) {
      return { openChats: 0, busyChats: 0 };
    }
  }
  return { openChats: allChats.size, busyChats: busy.size };
}

/** Computes unique open-work counts across all Workbench panes. */
export function computeWorkbenchStatus(
  layout: Layout,
  chatMetas: Readonly<Record<string, { busy?: boolean } | undefined>>,
): WorkbenchCounts {
  const { openDocs } = computeNotebookStatus(layout);
  const { openChats, busyChats } = computeEtudexStatus(layout, chatMetas);
  return { openDocs, openChats, busyChats };
}

const EMPTY: WorkbenchCounts = { openDocs: 0, openChats: 0, busyChats: 0 };

let current: WorkbenchCounts = EMPTY;
const listeners = new Set<() => void>();

function sameStatus(a: WorkbenchCounts, b: WorkbenchCounts): boolean {
  return a.openDocs === b.openDocs && a.openChats === b.openChats && a.busyChats === b.busyChats;
}

export function getWorkbenchStatus(): WorkbenchCounts {
  return current;
}

export function setWorkbenchStatus(next: WorkbenchCounts): boolean {
  if (sameStatus(current, next)) return false;
  current = next;
  for (const fn of listeners) fn();
  return true;
}

export function setNotebookStatus(next: { openDocs: number }): boolean {
  return setWorkbenchStatus({ ...current, openDocs: next.openDocs });
}

export function setEtudexStatus(next: { openChats: number; busyChats: number }): boolean {
  return setWorkbenchStatus({ ...current, openChats: next.openChats, busyChats: next.busyChats });
}

export function resetWorkbenchStatus(): void {
  threads.reset();
  setWorkbenchStatus(EMPTY);
}

export function subscribeWorkbenchStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

// Conversation IDs survive a move between Ask and Etudex. A tab key does not.
const FINISHED_LIMIT = 200;
export class ChatCompletions {
  private running = new Map<string, string>();
  private finished = new Set<string>();
  private notifyOnDone = new Set<string>();
  private visible = new Map<string, string>();
  private version = 0;
  private generation = 0;
  private subscribers = new Set<() => void>();

  get observationClock() { return this.generation; }
  get busyChats() { return this.running.size; }
  get finishedChats() { return this.finished.size; }
  wantsNotification(id: string) { return this.notifyOnDone.has(id); }
  isRunning(id: string) { return this.running.has(id); }
  subscribe = (fn: () => void) => {
    this.subscribers.add(fn);
    return () => { this.subscribers.delete(fn); };
  };
  snapshot = () => this.version;
  private publish() {
    this.version++;
    for (const fn of this.subscribers) fn();
  }

  start(id: string, title: string) {
    const started = !this.running.has(id);
    this.running.set(id, title);
    if (started) this.publish();
  }

  toggle(id: string) {
    if (!this.running.has(id)) return;
    if (!this.notifyOnDone.delete(id)) this.notifyOnDone.add(id);
    this.publish();
  }

  focus(slot: string, id: string | null) {
    if (!id) this.visible.delete(slot);
    else {
      if (this.visible.get(slot) !== id) this.generation++;
      this.visible.set(slot, id);
      if (this.finished.delete(id)) this.publish();
    }
  }

  finish(id: string, notify: (input: { title: string; chatId: string; kind: "done" }) => void) {
    this.generation++;
    const title = this.running.get(id);
    if (title === undefined) return;
    this.running.delete(id);
    if (![...this.visible.values()].includes(id)) {
      this.finished.delete(id);
      this.finished.add(id);
      if (this.finished.size > FINISHED_LIMIT) this.finished.delete(this.finished.values().next().value!);
    }
    const send = this.notifyOnDone.delete(id);
    this.publish();
    if (send) notify({ title, chatId: id, kind: "done" });
  }

  reconcileFinished(ids: Pick<ReadonlySet<string>, "has">) {
    const before = this.finished.size;
    for (const id of this.finished) if (!ids.has(id)) this.finished.delete(id);
    if (this.finished.size !== before) this.publish();
  }

  forget(id: string) {
    this.generation++;
    this.notifyOnDone.delete(id);
    const busy = this.running.delete(id);
    if (this.finished.delete(id) || busy) this.publish();
  }

  reset() {
    this.generation++;
    this.running.clear();
    this.finished.clear();
    this.visible.clear();
    this.notifyOnDone.clear();
    this.publish();
  }
}

export const threads = new ChatCompletions();

export function useWorkbenchStatus(): WorkbenchStatus {
  const counts = useSyncExternalStore(subscribeWorkbenchStatus, getWorkbenchStatus, () => EMPTY);
  useSyncExternalStore(threads.subscribe, threads.snapshot, threads.snapshot);
  return { ...counts, busyChats: Math.max(counts.busyChats, threads.busyChats), finishedChats: threads.finishedChats };
}
