import type { InboxNotification, NotificationInput } from "../../../../src/core/notifications.ts";
import type { ViewCommand, ViewShell, InboxUpdate, UpdateCommit, UpdateStatus } from "./types/app";
import { call, qs } from "./client";

export const appApi = {
  notifications: {
    list: () => call<{ notifications: InboxNotification[]; unread: number }>("GET", "/api/notifications?limit=200"),
    send: (input: NotificationInput) => call<{ notification: InboxNotification; unread: number }>("POST", "/api/notifications", input),
    read: (id: string) => call<InboxUpdate>("POST", `/api/notifications/${encodeURIComponent(id)}/read`),
    readAll: () => call<InboxUpdate>("POST", "/api/notifications/read-all"),
    dismiss: (id: string) => call<InboxUpdate>("DELETE", `/api/notifications/${encodeURIComponent(id)}`),
    clear: () => call<InboxUpdate>("POST", "/api/notifications/clear"),
  },
  viewCommands: (after?: number, opts?: { wait?: number; signal?: AbortSignal }) =>
    call<{ seq: number; commands: (ViewCommand & { seq: number })[]; owner?: string | null }>(
      "GET",
      `/api/view/commands${qs({ after, wait: opts?.wait })}`,
      undefined,
      undefined,
      opts?.signal,
    ),
  /** This window was used last, of all the windows on every computer showing this collection. */
  viewOwner: (who: string) => call<{ owner: string }>("PUT", "/api/view/owner", { who }),
  viewState: (state: { route: string; panes: unknown[]; applied?: number; shell?: ViewShell; failed?: { seq: number; error: string } }) => call<{ ok: true }>("PUT", "/api/view/state", state),
  /** The web app build the server hands out now (its entry script), to notice a new one. */
  appBuild: () => call<{ entry: string | null }>("GET", "/api/app-build"),
  updateStatus: (check = false, force = false) => call<UpdateStatus>("GET", `/api/update${qs({ check: check ? 1 : undefined, force: force ? 1 : undefined })}`),
  applyUpdate: () => call<{ result: "updated" | "current"; from: string; to: string; commits: UpdateCommit[]; restarting: boolean }>("POST", "/api/update", {}),
};
