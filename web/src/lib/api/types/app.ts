/** A change to the Notebook or the app around it, asked from outside (`etude view`, an agent over MCP). Same shapes as src/core/view-remote.ts. */
export type ViewTarget = { pane: number } | { note: string } | { chat: true } | { panel: true };

export type ViewSide = "left" | "right" | "top" | "bottom";

export type ViewCommand =
  | { action: "open"; note?: string; where: ViewSide | "tab" | "replace"; beside?: ViewTarget; before?: string | null }
  | { action: "close"; target: ViewTarget }
  | { action: "close-others"; tab: string }
  | { action: "focus"; target: ViewTarget }
  | { action: "pin"; tab: string; on: boolean }
  | { action: "icon"; tab: string; icon: string | null }
  | { action: "move"; tab: string; to: ViewTarget; before?: string | null; side?: ViewSide }
  | { action: "group"; tabs: string[]; group?: string; name?: string; color?: string }
  | { action: "group-edit"; group: string; name?: string; color?: string; collapsed?: boolean }
  | { action: "ungroup"; group?: string; tab?: string }
  | { action: "group-close"; group: string }
  | { action: "group-move"; group: string; to: ViewTarget; before?: string | null }
  | { action: "resize"; target: ViewTarget; size: number }
  | { action: "zoom"; target: ViewTarget; zoom: "in" | "out" | "reset" | number }
  | { action: "sidebar"; mode: "open" | "rail" | "none" }
  | { action: "pages"; open: boolean }
  | { action: "panel"; open: boolean }
  | { action: "go"; route: string }
  | { action: "sidebar-items"; show?: string[]; hide?: string[]; only?: string[]; reset?: boolean; compactNavigation?: boolean; showAllTools?: boolean }
  | { action: "workspace"; preset: "study" | "agents" | "calendar" | "flashcards" | "notes"; go?: boolean }
  | { action: "workspace-home"; home: string; go?: boolean };

export type ViewShell = {
  sidebar: "open" | "rail" | "none";
  pages: boolean;
  panel: boolean;
  sidebarHidden?: string[];
  compactNavigation?: boolean;
  showAllTools?: boolean;
  workspaceMode?: "study" | "agents" | "calendar" | "flashcards" | "notes" | "custom";
  workspaceHome?: string;
};

export type InboxUpdate = { ok: true; unread: number };

export interface UpdateCommit {
  sha: string;
  subject: string;
  date: string;
}

export type UpdateStatus = { canRestart: boolean; checked: string | null; checkError?: string; version: string } & (
  | { kind: "git"; branch: string | null; upstream: string | null; commit: string; incoming: UpdateCommit[]; behind: number; ahead: number; dirty: string[]; kept?: string[]; clash?: string[]; blocked?: string }
  | { kind: "package"; latest: string | null; url: string }
  // The desktop app's own updates (see DesktopUpdateState); `ready` once a "self" update is downloaded.
  | { kind: "desktop"; mode: "self" | "link" | "system"; latest: string | null; ready: boolean; percent: number | null; url: string }
);

/** A theme as the server stores it (see src/core/themes.ts). */
export interface ThemeData {
  id: string;
  name: string;
  scheme: "dark" | "light";
  vars: Record<string, string>;
  css?: string;
  base?: string;
}
