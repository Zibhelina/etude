// Reactive Workbench presence store: tracks open documents, open AI chats, and busy/streaming
// chats across Workbench panes so the desktop Sidebar can render quiet open-work indicators while
// viewing App Rooms without forcing full-tree re-renders.
import { useSyncExternalStore } from "react";
import { panes, type Layout } from "./note-layout.ts";

export interface WorkbenchStatus {
  readonly openDocs: number;
  readonly openChats: number;
  readonly busyChats: number;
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
): WorkbenchStatus {
  const { openDocs } = computeNotebookStatus(layout);
  const { openChats, busyChats } = computeEtudexStatus(layout, chatMetas);
  return { openDocs, openChats, busyChats };
}

const EMPTY: WorkbenchStatus = { openDocs: 0, openChats: 0, busyChats: 0 };

let current: WorkbenchStatus = EMPTY;
const listeners = new Set<() => void>();

function sameStatus(a: WorkbenchStatus, b: WorkbenchStatus): boolean {
  return a.openDocs === b.openDocs && a.openChats === b.openChats && a.busyChats === b.busyChats;
}

export function getWorkbenchStatus(): WorkbenchStatus {
  return current;
}

export function setWorkbenchStatus(next: WorkbenchStatus): boolean {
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
  setWorkbenchStatus(EMPTY);
}

export function subscribeWorkbenchStatus(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function useWorkbenchStatus(): WorkbenchStatus {
  return useSyncExternalStore(subscribeWorkbenchStatus, getWorkbenchStatus, () => EMPTY);
}
