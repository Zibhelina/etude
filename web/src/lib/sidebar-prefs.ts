// Desktop sidebar item visibility and workspace presets. Pure, reactive (useSyncExternalStore),
// safe when localStorage/window are absent (Node unit tests), and synced across browser tabs.
// Hiding a sidebar item never deletes data or blocks direct navigation.
import { useSyncExternalStore } from "react";

export const SIDEBAR_ROUTES = [
  "/start",
  "/",
  "/notes",
  "/agents",
  "/browse",
  "/stats",
  "/agenda",
  "/archive",
  "/types",
  "/market",
] as const;

export type SidebarRoute = (typeof SIDEBAR_ROUTES)[number];

export const WORKSPACE_HOME_CHOICES = ["/start", "/", "/notes", "/agents", "/agenda"] as const;
export type WorkspaceHomeChoice = (typeof WORKSPACE_HOME_CHOICES)[number];

export type SidebarGroupId = "study" | "make";

export interface SidebarItemMeta {
  readonly route: SidebarRoute;
  readonly label: string;
  readonly labelKey?: string;
  readonly group: SidebarGroupId;
}

export const SIDEBAR_ITEMS: readonly SidebarItemMeta[] = [
  { route: "/start", label: "Home", labelKey: "shell.nav.home", group: "study" },
  { route: "/", label: "Decks", labelKey: "shell.nav.library", group: "study" },
  { route: "/notes", label: "Notes", labelKey: "shell.nav.notebook", group: "study" },
  { route: "/agents", label: "Etudex", labelKey: "shell.nav.agents", group: "study" },
  { route: "/browse", label: "Browse", labelKey: "shell.nav.browse", group: "study" },
  { route: "/stats", label: "Stats", labelKey: "shell.nav.stats", group: "study" },
  { route: "/agenda", label: "Agenda", labelKey: "shell.nav.agenda", group: "study" },
  { route: "/archive", label: "Archive", labelKey: "shell.nav.archive", group: "study" },
  { route: "/types", label: "Card types", labelKey: "shell.nav.cardTypes", group: "make" },
  { route: "/market", label: "Market", group: "make" },
];

export const SIDEBAR_ITEM_BY_ROUTE: Readonly<Record<SidebarRoute, SidebarItemMeta>> = Object.fromEntries(
  SIDEBAR_ITEMS.map((item) => [item.route, item]),
) as Record<SidebarRoute, SidebarItemMeta>;

export type WorkspacePresetId = "study" | "agents" | "calendar" | "flashcards" | "notes";
export type WorkspaceMode = WorkspacePresetId | "custom";

export interface WorkspacePreset {
  readonly id: WorkspacePresetId;
  readonly label: string;
  readonly shortLabel: string;
  readonly description: string;
  readonly onboardingTitle: string;
  readonly onboardingHint: string;
  readonly visible: readonly SidebarRoute[];
  readonly home: WorkspaceHomeChoice;
}

export const WORKSPACE_PRESETS: readonly WorkspacePreset[] = [
  {
    id: "study",
    label: "Study (Full Etude)",
    shortLabel: "Study",
    description: "Flashcards, notes, AI agents, calendar, and stats working together.",
    onboardingTitle: "Study (Full suite)",
    onboardingHint: "Flashcards, notes, AI agents, calendar, and stats together.",
    visible: SIDEBAR_ROUTES,
    home: "/start",
  },
  {
    id: "agents",
    label: "Etudex",
    shortLabel: "Etudex",
    description: "A clean workspace built around talking to AI agents alongside your notes.",
    onboardingTitle: "Etudex",
    onboardingHint: "A faster, richer desktop workspace for your AI agents and chats.",
    visible: ["/agents", "/notes"],
    home: "/agents",
  },
  {
    id: "calendar",
    label: "Calendar",
    shortLabel: "Calendar",
    description: "Deadlines, schedules, tasks, and optional quick notes without study clutter.",
    onboardingTitle: "Calendar",
    onboardingHint: "Schedules, deadlines, and tasks in a focused calendar.",
    visible: ["/agenda", "/notes"],
    home: "/agenda",
  },
  {
    id: "flashcards",
    label: "Simple Flashcards",
    shortLabel: "Flashcards",
    description: "Just spaced repetition, card browsing, stats, and Market decks.",
    onboardingTitle: "Simple Flashcards",
    onboardingHint: "Clean spaced repetition without the extra tabs.",
    visible: ["/", "/browse", "/stats", "/market"],
    home: "/",
  },
  {
    id: "notes",
    label: "Note-Taking",
    shortLabel: "Notes",
    description: "Local-first Markdown pages, canvases, PDFs, and boards.",
    onboardingTitle: "Note-Taking",
    onboardingHint: "Local-first Markdown pages, canvases, boards, and PDFs.",
    visible: ["/notes", "/archive"],
    home: "/notes",
  },
];

export const WORKSPACE_PRESETS_BY_ID: Readonly<Record<WorkspacePresetId, WorkspacePreset>> = Object.fromEntries(
  WORKSPACE_PRESETS.map((p) => [p.id, p]),
) as Record<WorkspacePresetId, WorkspacePreset>;

export const SIDEBAR_HIDDEN_KEY = "etude.sidebar.hidden";
export const SIDEBAR_LAYOUT_KEY = "etude.sidebar.layout";
export const COMPACT_NAVIGATION_KEY = "etude.sidebar.compactNavigation";
export const SHOW_ALL_TOOLS_KEY = "etude.sidebar.showAllTools";
export const WORKSPACE_MODE_KEY = "etude.workspace.mode";
export const WORKSPACE_HOME_KEY = "etude.workspace.home";
export const WORKSPACE_HOME_MIGRATED_KEY = "etude.workspace.homeMigratedV1";

export type SidebarLayoutEntry =
  | { readonly type: "route"; readonly route: SidebarRoute }
  | { readonly type: "label"; readonly id: string; readonly text: string }
  | { readonly type: "spacer"; readonly id: string };

export const DEFAULT_SIDEBAR_LAYOUT: readonly SidebarLayoutEntry[] = SIDEBAR_ROUTES.map((route) => ({
  type: "route" as const,
  route,
}));

export const SIDEBAR_LABEL_MAX_LENGTH = 48;

export function sidebarEntryKey(entry: SidebarLayoutEntry): string {
  return entry.type === "route" ? `route:${entry.route}` : entry.id;
}

export interface SidebarPrefs {
  readonly hidden: readonly SidebarRoute[];
  readonly mode: WorkspaceMode;
  readonly home: SidebarRoute;
}

type StorageLike = {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
};

type StorageEventLike = { key?: string | null };
type WindowLike = {
  addEventListener?: (type: string, listener: (e: StorageEventLike) => void) => void;
};

const ROUTE_SET = new Set<string>(SIDEBAR_ROUTES);

export function isSidebarRoute(value: string): value is SidebarRoute {
  return ROUTE_SET.has(value);
}

function getStorage(): StorageLike | null {
  try {
    const s = (globalThis as { localStorage?: StorageLike }).localStorage;
    return s && typeof s.getItem === "function" && typeof s.setItem === "function" ? s : null;
  } catch {
    return null;
  }
}

function safeGet(key: string): string | null {
  try {
    return getStorage()?.getItem(key) ?? null;
  } catch {
    return null;
  }
}

function safeSet(key: string, value: string): void {
  try {
    getStorage()?.setItem(key, value);
  } catch {}
}

/** Canonical hidden list in SIDEBAR_ROUTES order, ensuring at least one route stays visible. */
function normalizeHidden(routes: Iterable<string>): SidebarRoute[] {
  const picked = new Set<SidebarRoute>();
  for (const r of routes) {
    if (isSidebarRoute(r)) picked.add(r);
  }
  if (picked.size >= SIDEBAR_ROUTES.length) {
    // Keep Library ("/") visible if storage tried to hide every item.
    picked.delete("/");
  }
  return SIDEBAR_ROUTES.filter((r) => picked.has(r));
}

function parseHidden(raw: string | null): SidebarRoute[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return normalizeHidden(parsed.filter((item): item is string => typeof item === "string"));
  } catch {
    return [];
  }
}

let nextLayoutIdSeq = 1;
function makeLayoutId(prefix: "lbl" | "spc", existing: Set<string>): string {
  let id: string;
  do {
    id = `${prefix}-${Date.now().toString(36)}-${(nextLayoutIdSeq++).toString(36)}`;
  } while (existing.has(id));
  return id;
}

function sanitizeLabelText(raw: string): string {
  return raw.replace(/\s+/g, " ").trim().slice(0, SIDEBAR_LABEL_MAX_LENGTH);
}

/** Normalizes any raw/partial layout list so every canonical route appears exactly once and all IDs are unique. */
export function normalizeSidebarLayout(entries: readonly unknown[]): SidebarLayoutEntry[] {
  const seenRoutes = new Set<SidebarRoute>();
  const seenIds = new Set<string>();
  const out: SidebarLayoutEntry[] = [];
  for (const raw of entries) {
    if (!raw || typeof raw !== "object") continue;
    const rec = raw as Record<string, unknown>;
    if (rec.type === "route" && typeof rec.route === "string" && isSidebarRoute(rec.route)) {
      if (seenRoutes.has(rec.route)) continue;
      seenRoutes.add(rec.route);
      out.push({ type: "route", route: rec.route });
    } else if (rec.type === "label" && typeof rec.id === "string" && rec.id.trim().length > 0 && typeof rec.text === "string") {
      const id = rec.id.trim();
      if (id.startsWith("route:") || seenIds.has(id)) continue;
      seenIds.add(id);
      out.push({ type: "label", id, text: sanitizeLabelText(rec.text) });
    } else if (rec.type === "spacer" && typeof rec.id === "string" && rec.id.trim().length > 0) {
      const id = rec.id.trim();
      if (id.startsWith("route:") || seenIds.has(id)) continue;
      seenIds.add(id);
      out.push({ type: "spacer", id });
    }
  }
  for (const route of SIDEBAR_ROUTES) {
    if (!seenRoutes.has(route)) {
      out.push({ type: "route", route });
    }
  }
  return out;
}

function parseLayout(raw: string | null): SidebarLayoutEntry[] {
  if (!raw) return [...DEFAULT_SIDEBAR_LAYOUT];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [...DEFAULT_SIDEBAR_LAYOUT];
    // Drop transient blank labels that were left behind by a reload mid-edit.
    return normalizeSidebarLayout(parsed).filter((e) => e.type !== "label" || e.text.length > 0);
  } catch {
    return [...DEFAULT_SIDEBAR_LAYOUT];
  }
}

function sameLayout(a: readonly SidebarLayoutEntry[], b: readonly SidebarLayoutEntry[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    const x = a[i];
    const y = b[i];
    if (x.type !== y.type) return false;
    if (x.type === "route" && y.type === "route" && x.route !== y.route) return false;
    if (x.type === "label" && y.type === "label" && (x.id !== y.id || x.text !== y.text)) return false;
    if (x.type === "spacer" && y.type === "spacer" && x.id !== y.id) return false;
  }
  return true;
}

export function isDefaultSidebarLayout(layout: readonly SidebarLayoutEntry[] = layoutSnapshot): boolean {
  return sameLayout(layout, DEFAULT_SIDEBAR_LAYOUT);
}

export function hiddenForPreset(presetId: WorkspacePresetId): SidebarRoute[] {
  const visible = new Set<SidebarRoute>(WORKSPACE_PRESETS_BY_ID[presetId].visible);
  return SIDEBAR_ROUTES.filter((r) => !visible.has(r));
}

/** Returns the preset whose visible set matches `hidden` (ignoring order), or null if custom. */
export function matchWorkspacePreset(hidden: readonly SidebarRoute[]): WorkspacePresetId | null {
  const hiddenSet = new Set<SidebarRoute>(hidden);
  const visibleCount = SIDEBAR_ROUTES.length - hiddenSet.size;
  for (const preset of WORKSPACE_PRESETS) {
    if (preset.visible.length !== visibleCount) continue;
    if (preset.visible.every((r) => !hiddenSet.has(r))) return preset.id;
  }
  return null;
}

function firstVisibleRoute(hidden: readonly SidebarRoute[]): SidebarRoute {
  const hiddenSet = new Set<SidebarRoute>(hidden);
  for (const r of SIDEBAR_ROUTES) {
    if (!hiddenSet.has(r)) return r;
  }
  return "/";
}

function readPrefsFromStorage(): SidebarPrefs {
  const hidden = parseHidden(safeGet(SIDEBAR_HIDDEN_KEY));
  const matched = matchWorkspacePreset(hidden);
  const mode: WorkspaceMode = matched ?? "custom";
  const rawHome = safeGet(WORKSPACE_HOME_KEY);
  const hiddenSet = new Set<SidebarRoute>(hidden);
  let home: SidebarRoute;
  if (rawHome && isSidebarRoute(rawHome) && !hiddenSet.has(rawHome)) {
    home = rawHome;
  } else if (matched) {
    home = WORKSPACE_PRESETS_BY_ID[matched].home;
  } else {
    home = firstVisibleRoute(hidden);
  }
  return { hidden, mode, home };
}

function samePrefs(a: SidebarPrefs, b: SidebarPrefs): boolean {
  if (a.mode !== b.mode || a.home !== b.home || a.hidden.length !== b.hidden.length) return false;
  for (let i = 0; i < a.hidden.length; i++) {
    if (a.hidden[i] !== b.hidden[i]) return false;
  }
  return true;
}

// The saved workspace is the visibility snapshot. Neither a temporary expansion nor
// opting into the compact defaults rewrites the user's preset, home or layout.
// After an explicit edit, keep the new shell (including its phone dock) but use
// the edited workspace instead of projecting the three default routes.
type Navigation = "classic" | "compact" | "customized";
function readNavigation(): Navigation {
  const value = safeGet(COMPACT_NAVIGATION_KEY);
  return value === "compact" || value === "customized" ? value : "classic";
}

function displayedPrefs(): SidebarPrefs {
  const { home } = workspace;
  if (showAllTools) return { hidden: [], mode: navigation === "compact" ? "custom" : workspace.mode, home };
  if (navigation !== "compact") return workspace;
  const hidden = SIDEBAR_ROUTES.filter((r) => r !== "/start" && r !== "/" && r !== "/notes" && r !== home);
  return { hidden, mode: "custom", home };
}

let workspace = readPrefsFromStorage();
let navigation = readNavigation();
let showAllTools = safeGet(SHOW_ALL_TOOLS_KEY) === "1";
let snapshot: SidebarPrefs = displayedPrefs();
let layoutSnapshot: readonly SidebarLayoutEntry[] = parseLayout(safeGet(SIDEBAR_LAYOUT_KEY));
const listeners = new Set<() => void>();
const layoutListeners = new Set<() => void>();

function emit(): void {
  for (const fn of listeners) fn();
}

function emitLayout(): void {
  for (const fn of layoutListeners) fn();
}

function publish(nextNavigation: Navigation, expanded: boolean): boolean {
  const changed = navigation !== nextNavigation || showAllTools !== expanded;
  navigation = nextNavigation;
  showAllTools = expanded;
  const next = displayedPrefs();
  if (!changed && samePrefs(snapshot, next)) return false;
  snapshot = next;
  emit();
  return true;
}

function saveNavigation(next: Navigation, expanded: boolean): boolean {
  if (next !== navigation) safeSet(COMPACT_NAVIGATION_KEY, next);
  if (expanded !== showAllTools) safeSet(SHOW_ALL_TOOLS_KEY, expanded ? "1" : "0");
  return publish(next, expanded);
}

export const getCompactNavigation = (): boolean => navigation !== "classic";
export const getShowAllTools = (): boolean => showAllTools;

export function setCompactNavigation(value: boolean): void {
  if (value !== getCompactNavigation()) saveNavigation(value ? "compact" : "classic", false);
}

export function setShowAllTools(value: boolean): void {
  if (value !== showAllTools) saveNavigation(navigation, value);
}

/** App owns the one-time database claim. Recheck device choices made while it was pending. */
export function seedCompactNavigation(isFreshInstall: boolean): void {
  if (!isFreshInstall || getCompactNavigation() || showAllTools || !isDefaultSidebarLayout()) return;
  const storage = getStorage();
  if (!storage) return;
  try {
    const keys = [COMPACT_NAVIGATION_KEY, SHOW_ALL_TOOLS_KEY, SIDEBAR_HIDDEN_KEY, SIDEBAR_LAYOUT_KEY,
      WORKSPACE_HOME_KEY, WORKSPACE_MODE_KEY, "etude.sidebar.collapsed", "etude.sidebar.width"];
    if (keys.some((key) => storage.getItem(key) !== null)) return;
    // App writes "open" on mount, even before the database has answered.
    const mode = storage.getItem("etude.sidebar.mode");
    if (mode !== null && mode !== "open") return;
  } catch {
    return;
  }
  setCompactNavigation(true);
}

function commit({ hidden, home }: Pick<SidebarPrefs, "hidden" | "home">): boolean {
  workspace = { hidden, home, mode: matchWorkspacePreset(hidden) ?? "custom" };
  safeSet(SIDEBAR_HIDDEN_KEY, JSON.stringify(workspace.hidden));
  safeSet(WORKSPACE_MODE_KEY, workspace.mode);
  safeSet(WORKSPACE_HOME_KEY, workspace.home);
  return saveNavigation(getCompactNavigation() ? "customized" : "classic", false);
}

function commitLayout(nextRaw: readonly SidebarLayoutEntry[]): boolean {
  const next = normalizeSidebarLayout(nextRaw);
  if (sameLayout(layoutSnapshot, next)) return false;
  if (sameLayout(next, DEFAULT_SIDEBAR_LAYOUT)) {
    try {
      getStorage()?.removeItem(SIDEBAR_LAYOUT_KEY);
    } catch {}
  } else {
    safeSet(SIDEBAR_LAYOUT_KEY, JSON.stringify(next));
  }
  layoutSnapshot = next;
  if (showAllTools) commit(snapshot);
  emitLayout();
  return true;
}

/** Re-reads sidebar preferences and layout from localStorage (used by cross-tab sync and tests). */
export function syncSidebarPrefsFromStorage(): void {
  workspace = readPrefsFromStorage();
  publish(readNavigation(), safeGet(SHOW_ALL_TOOLS_KEY) === "1");
  const nextLayout = parseLayout(safeGet(SIDEBAR_LAYOUT_KEY));
  if (!sameLayout(layoutSnapshot, nextLayout)) {
    layoutSnapshot = nextLayout;
    emitLayout();
  }
}

const win = (globalThis as { window?: WindowLike }).window;
if (win && typeof win.addEventListener === "function") {
  win.addEventListener("storage", (e) => {
    if (
      e.key == null ||
      e.key === SIDEBAR_HIDDEN_KEY ||
      e.key === SIDEBAR_LAYOUT_KEY ||
      e.key === COMPACT_NAVIGATION_KEY ||
      e.key === SHOW_ALL_TOOLS_KEY ||
      e.key === WORKSPACE_MODE_KEY ||
      e.key === WORKSPACE_HOME_KEY
    ) {
      syncSidebarPrefsFromStorage();
    }
  });
}

export function subscribeSidebarPrefs(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function subscribeSidebarLayout(listener: () => void): () => void {
  layoutListeners.add(listener);
  return () => {
    layoutListeners.delete(listener);
  };
}

export function getSidebarPrefs(): SidebarPrefs {
  return snapshot;
}

export function getSidebarLayout(): readonly SidebarLayoutEntry[] {
  return layoutSnapshot;
}

export function getHiddenSidebarRoutes(): readonly SidebarRoute[] {
  return snapshot.hidden;
}

export function getVisibleSidebarRoutes(): SidebarRoute[] {
  const hiddenSet = new Set<SidebarRoute>(snapshot.hidden);
  const out: SidebarRoute[] = [];
  for (const entry of layoutSnapshot) {
    if (entry.type === "route" && !hiddenSet.has(entry.route)) {
      out.push(entry.route);
    }
  }
  return out;
}

export function getVisibleSidebarEntries(
  layout: readonly SidebarLayoutEntry[] = layoutSnapshot,
  hidden: readonly SidebarRoute[] = snapshot.hidden,
): SidebarLayoutEntry[] {
  const hiddenSet = new Set<SidebarRoute>(hidden);
  return layout.filter((entry) => entry.type !== "route" || !hiddenSet.has(entry.route));
}

export function isSidebarItemVisible(route: string): boolean {
  if (!isSidebarRoute(route)) return true;
  return !snapshot.hidden.includes(route);
}

export function getWorkspaceMode(): WorkspaceMode {
  return snapshot.mode;
}

export function getWorkspaceHome(): SidebarRoute {
  return snapshot.home;
}

/** Shows or hides a single desktop sidebar route. Never hides the last remaining visible item. */
export function setSidebarItemVisible(route: SidebarRoute, visible: boolean): boolean {
  if (!isSidebarRoute(route)) return false;
  const hiddenSet = new Set<SidebarRoute>(snapshot.hidden);
  const currentlyVisible = !hiddenSet.has(route);
  if (currentlyVisible === visible) return false;
  if (!visible) {
    const visibleCount = SIDEBAR_ROUTES.length - hiddenSet.size;
    if (visibleCount <= 1) return false;
    hiddenSet.add(route);
  } else {
    hiddenSet.delete(route);
  }
  const hidden = SIDEBAR_ROUTES.filter((r) => hiddenSet.has(r));
  const home: SidebarRoute = hiddenSet.has(snapshot.home) ? firstVisibleRoute(hidden) : snapshot.home;
  return commit({ hidden, home });
}

/** Toggles a single desktop sidebar route. Returns false if blocked by the min-1 visible item guard. */
export function toggleSidebarItem(route: SidebarRoute): boolean {
  if (!isSidebarRoute(route)) return false;
  return setSidebarItemVisible(route, snapshot.hidden.includes(route));
}

/** Applies one of the built-in workspace presets (hidden items, mode, and default home route). */
export function applyWorkspacePreset(presetId: WorkspacePresetId): void {
  const preset = WORKSPACE_PRESETS_BY_ID[presetId];
  if (!preset) return;
  const hidden = hiddenForPreset(presetId);
  commit({ hidden, home: preset.home });
}

/** Updates the default landing route (must be a currently visible sidebar route). */
export function setWorkspaceHome(route: SidebarRoute): boolean {
  if (!isSidebarRoute(route)) return false;
  if (snapshot.hidden.includes(route)) return false;
  if (snapshot.home === route) return false;
  return commit({ ...snapshot, home: route });
}

/** Replaces the full custom sidebar layout (normalized so all canonical routes stay present). */
export function setSidebarLayout(entries: readonly SidebarLayoutEntry[]): boolean {
  return commitLayout(entries);
}

/** Moves an entry (route, label, or spacer) before `beforeKey`, or to the end when `beforeKey` is null. */
export function moveSidebarEntry(sourceKey: string, beforeKey: string | null): boolean {
  const list = [...layoutSnapshot];
  const fromIdx = list.findIndex((e) => sidebarEntryKey(e) === sourceKey);
  if (fromIdx === -1) return false;
  if (beforeKey !== null && beforeKey === sourceKey) return false;
  const [moved] = list.splice(fromIdx, 1);
  if (beforeKey === null) {
    list.push(moved);
  } else {
    const toIdx = list.findIndex((e) => sidebarEntryKey(e) === beforeKey);
    if (toIdx === -1) list.push(moved);
    else list.splice(toIdx, 0, moved);
  }
  return commitLayout(list);
}

/** Inserts a custom section label before `beforeKey` (or at the end when omitted/null). Returns its id. */
export function addSidebarLabel(text = "", beforeKey: string | null = null): string {
  const existingIds = new Set<string>(layoutSnapshot.filter((e) => e.type !== "route").map((e) => e.id));
  const id = makeLayoutId("lbl", existingIds);
  const entry: SidebarLayoutEntry = { type: "label", id, text: sanitizeLabelText(text) };
  const list = [...layoutSnapshot];
  if (beforeKey === null) {
    list.push(entry);
  } else {
    const idx = list.findIndex((e) => sidebarEntryKey(e) === beforeKey);
    if (idx === -1) list.push(entry);
    else list.splice(idx, 0, entry);
  }
  commitLayout(list);
  return id;
}

/** Inserts vertical spacing before `beforeKey` (or at the end when omitted/null). Returns its id. */
export function addSidebarSpacer(beforeKey: string | null = null): string {
  const existingIds = new Set<string>(layoutSnapshot.filter((e) => e.type !== "route").map((e) => e.id));
  const id = makeLayoutId("spc", existingIds);
  const entry: SidebarLayoutEntry = { type: "spacer", id };
  const list = [...layoutSnapshot];
  if (beforeKey === null) {
    list.push(entry);
  } else {
    const idx = list.findIndex((e) => sidebarEntryKey(e) === beforeKey);
    if (idx === -1) list.push(entry);
    else list.splice(idx, 0, entry);
  }
  commitLayout(list);
  return id;
}

/** Renames an existing custom label. Returns false if not found or unchanged. */
export function renameSidebarLabel(id: string, text: string): boolean {
  const nextText = sanitizeLabelText(text);
  const idx = layoutSnapshot.findIndex((e) => e.type === "label" && e.id === id);
  if (idx === -1) return false;
  const list = [...layoutSnapshot];
  list[idx] = { type: "label", id, text: nextText };
  return commitLayout(list);
}

/** Converts an existing spacer into a section label in-place. Returns the new label id or null. */
export function convertSpacerToLabel(id: string, text = ""): string | null {
  const idx = layoutSnapshot.findIndex((e) => e.type === "spacer" && e.id === id);
  if (idx === -1) return null;
  const existingIds = new Set<string>(layoutSnapshot.filter((e) => e.type !== "route").map((e) => e.id));
  const labelId = makeLayoutId("lbl", existingIds);
  const list = [...layoutSnapshot];
  list[idx] = { type: "label", id: labelId, text: sanitizeLabelText(text) };
  commitLayout(list);
  return labelId;
}

/** Converts an existing label back into a spacer in-place. Returns the new spacer id or null. */
export function convertLabelToSpacer(id: string): string | null {
  const idx = layoutSnapshot.findIndex((e) => e.type === "label" && e.id === id);
  if (idx === -1) return null;
  const existingIds = new Set<string>(layoutSnapshot.filter((e) => e.type !== "route").map((e) => e.id));
  const spacerId = makeLayoutId("spc", existingIds);
  const list = [...layoutSnapshot];
  list[idx] = { type: "spacer", id: spacerId };
  commitLayout(list);
  return spacerId;
}

/** Removes a custom label or spacer by id. Route items can never be removed (use setSidebarItemVisible). */
export function removeSidebarEntry(id: string): boolean {
  const next = layoutSnapshot.filter((e) => e.type === "route" || e.id !== id);
  if (next.length === layoutSnapshot.length) return false;
  return commitLayout(next);
}

/** Resets custom order, labels, and spaces back to the default flat list without changing visibility. */
export function resetSidebarLayout(): void {
  commitLayout(DEFAULT_SIDEBAR_LAYOUT);
}

/** Shows all sidebar items and resets workspace mode to "study", home "/start", and default flat layout. */
export function resetSidebarItems(): void {
  commit({ hidden: [], home: "/start" });
  commitLayout(DEFAULT_SIDEBAR_LAYOUT);
}

/** Alias matching DESIGN-SPEC §2.3 for resetting sidebar/workspace prefs to fresh Study defaults. */
export const resetSidebarPrefs = resetSidebarItems;

/**
 * One-time migration protecting existing seasoned Desktop installs from an unexpected start-page hijack.
 * If this is an existing Desktop install (without an explicit `etude.workspace.home`), pin `home = "/"`
 * and mark `etude.workspace.homeMigratedV1 = "1"`. Fresh installs and Mobile always keep `home = "/start"`.
 */
export function migrateExistingDesktopHome(opts: { phone?: boolean; hasExistingData?: boolean } = {}): boolean {
  if (opts.phone) return false;
  if (safeGet(WORKSPACE_HOME_MIGRATED_KEY) === "1") return false;
  const explicitHome = safeGet(WORKSPACE_HOME_KEY);
  if (explicitHome && isSidebarRoute(explicitHome)) {
    safeSet(WORKSPACE_HOME_MIGRATED_KEY, "1");
    return false;
  }
  const hasPersistedDesktopState =
    safeGet(WORKSPACE_MODE_KEY) !== null ||
    safeGet(SIDEBAR_HIDDEN_KEY) !== null ||
    safeGet("etude.sidebar.collapsed") !== null ||
    safeGet("etude.sidebar.mode") !== null;
  if (!hasPersistedDesktopState && !opts.hasExistingData) {
    return false;
  }
  const hidden = parseHidden(safeGet(SIDEBAR_HIDDEN_KEY));
  const hiddenSet = new Set<SidebarRoute>(hidden);
  const pinnedHome: SidebarRoute = hiddenSet.has("/") ? firstVisibleRoute(hidden) : "/";
  safeSet(WORKSPACE_HOME_KEY, pinnedHome);
  safeSet(WORKSPACE_HOME_MIGRATED_KEY, "1");
  syncSidebarPrefsFromStorage();
  return true;
}

/**
 * True on desktop when neither `homeMigratedV1` nor an explicit `workspace.home` is persisted yet,
 * meaning startup must wait for `api.onboarding()` before redirecting `/` to `/start` so an existing
 * seasoned install with empty localStorage can still pin `"/"`.
 */
export function needsAsyncDesktopHomeMigration(opts: { phone?: boolean } = {}): boolean {
  if (opts.phone) return false;
  if (safeGet(WORKSPACE_HOME_MIGRATED_KEY) === "1") return false;
  const explicitHome = safeGet(WORKSPACE_HOME_KEY);
  if (explicitHome && isSidebarRoute(explicitHome)) return false;
  return true;
}

/** Marks the one-time desktop home migration complete (called once a fresh install is confirmed). */
export function markDesktopHomeMigrationDone(): void {
  if (safeGet(WORKSPACE_HOME_MIGRATED_KEY) !== "1") {
    safeSet(WORKSPACE_HOME_MIGRATED_KEY, "1");
  }
}

/**
 * Applies a batch visibility update (`reset`, `only`, or `show`/`hide`) atomically.
 * Throws if an unknown route is passed or if the resulting visible set would be empty (min-1 guard).
 */
export function applySidebarItemsPatch(patch: {
  show?: readonly string[];
  hide?: readonly string[];
  only?: readonly string[];
  reset?: boolean;
  compactNavigation?: boolean;
  showAllTools?: boolean;
}): SidebarPrefs {
  if (patch.compactNavigation !== undefined || patch.showAllTools !== undefined) {
    if (patch.reset || patch.only || patch.show?.length || patch.hide?.length ||
        (patch.compactNavigation !== undefined && patch.showAllTools !== undefined)) {
      throw new Error("use one navigation toggle at a time");
    }
    if (typeof patch.compactNavigation === "boolean") setCompactNavigation(patch.compactNavigation);
    else if (typeof patch.showAllTools === "boolean") setShowAllTools(patch.showAllTools);
    else throw new Error("expected a boolean navigation toggle");
    return snapshot;
  }
  if (patch.reset) {
    resetSidebarItems();
    return snapshot;
  }
  const check = (raw: string): SidebarRoute => {
    if (!isSidebarRoute(raw)) throw new Error(`unknown sidebar route "${raw}"`);
    return raw;
  };
  const hiddenSet = new Set<SidebarRoute>(snapshot.hidden);
  if (patch.only !== undefined) {
    const keep = new Set<SidebarRoute>(patch.only.map(check));
    if (keep.size === 0) throw new Error("at least one sidebar item must stay visible");
    hiddenSet.clear();
    for (const r of SIDEBAR_ROUTES) {
      if (!keep.has(r)) hiddenSet.add(r);
    }
  } else {
    for (const r of patch.show ?? []) hiddenSet.delete(check(r));
    for (const r of patch.hide ?? []) hiddenSet.add(check(r));
    if (hiddenSet.size >= SIDEBAR_ROUTES.length) {
      throw new Error("at least one sidebar item must stay visible");
    }
  }
  const hidden = SIDEBAR_ROUTES.filter((r) => hiddenSet.has(r));
  const home: SidebarRoute = hiddenSet.has(snapshot.home) ? firstVisibleRoute(hidden) : snapshot.home;
  if (!patch.only && samePrefs(snapshot, { ...snapshot, hidden })) return snapshot;
  commit({ hidden, home });
  return snapshot;
}

export const useCompactNavigation = (): boolean => useSyncExternalStore(subscribeSidebarPrefs, getCompactNavigation);
export const useShowAllTools = (): boolean => useSyncExternalStore(subscribeSidebarPrefs, getShowAllTools);
export const useSidebarPrefs = (): SidebarPrefs => useSyncExternalStore(subscribeSidebarPrefs, getSidebarPrefs);
export const useSidebarLayout = (): readonly SidebarLayoutEntry[] => useSyncExternalStore(subscribeSidebarLayout, getSidebarLayout);
export const useHiddenSidebarRoutes = (): readonly SidebarRoute[] => useSyncExternalStore(subscribeSidebarPrefs, getHiddenSidebarRoutes);
export const useWorkspaceMode = (): WorkspaceMode => useSyncExternalStore(subscribeSidebarPrefs, getWorkspaceMode);
export const useWorkspaceHome = (): SidebarRoute => useSyncExternalStore(subscribeSidebarPrefs, getWorkspaceHome);
