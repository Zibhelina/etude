import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  COMPACT_NAVIGATION_KEY,
  DEFAULT_SIDEBAR_LAYOUT,
  SHOW_ALL_TOOLS_KEY,
  SIDEBAR_HIDDEN_KEY,
  SIDEBAR_ITEM_BY_ROUTE,
  SIDEBAR_LAYOUT_KEY,
  SIDEBAR_ROUTES,
  WORKSPACE_HOME_KEY,
  WORKSPACE_HOME_MIGRATED_KEY,
  WORKSPACE_MODE_KEY,
  WORKSPACE_PRESETS,
  WORKSPACE_PRESETS_BY_ID,
  addSidebarLabel,
  addSidebarSpacer,
  applySidebarItemsPatch,
  applyWorkspacePreset,
  convertSpacerToLabel,
  getCompactNavigation,
  getHiddenSidebarRoutes,
  getShowAllTools,
  getSidebarLayout,
  getSidebarPrefs,
  getVisibleSidebarEntries,
  getVisibleSidebarRoutes,
  getWorkspaceHome,
  getWorkspaceMode,
  isDefaultSidebarLayout,
  isSidebarItemVisible,
  markDesktopHomeMigrationDone,
  matchWorkspacePreset,
  migrateExistingDesktopHome,
  moveSidebarEntry,
  needsAsyncDesktopHomeMigration,
  removeSidebarEntry,
  renameSidebarLabel,
  resetSidebarItems,
  resetSidebarLayout,
  resetSidebarPrefs,
  seedCompactNavigation,
  setCompactNavigation,
  setShowAllTools,
  setSidebarItemVisible,
  setWorkspaceHome,
  sidebarEntryKey,
  subscribeSidebarLayout,
  subscribeSidebarPrefs,
  syncSidebarPrefsFromStorage,
  toggleSidebarItem,
  type SidebarRoute,
} from "../web/src/lib/sidebar-prefs.ts";

class MemoryStorage {
  private map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.has(key) ? this.map.get(key)! : null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, String(value));
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
  clear(): void {
    this.map.clear();
  }
}

let originalDescriptor: PropertyDescriptor | undefined;
let store: MemoryStorage;

describe("sidebar-prefs store", () => {
  beforeEach(() => {
    originalDescriptor = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
    store = new MemoryStorage();
    Object.defineProperty(globalThis, "localStorage", { value: store, configurable: true, writable: true });
    syncSidebarPrefsFromStorage();
  });

  afterEach(() => {
    if (originalDescriptor) Object.defineProperty(globalThis, "localStorage", originalDescriptor);
    else delete (globalThis as Record<string, unknown>).localStorage;
    syncSidebarPrefsFromStorage();
  });

  it("starts with all 8 items visible, study mode, and /start home", () => {
    assert.equal(SIDEBAR_ROUTES.length, 8);
    assert.equal(SIDEBAR_ROUTES[0], "/start");
    assert.equal(SIDEBAR_ROUTES[2], "/courses");
    assert.deepEqual(getHiddenSidebarRoutes(), []);
    assert.deepEqual(getVisibleSidebarRoutes(), [...SIDEBAR_ROUTES]);
    assert.equal(getWorkspaceMode(), "study");
    assert.equal(getWorkspaceHome(), "/start");
    for (const route of SIDEBAR_ROUTES) {
      assert.equal(isSidebarItemVisible(route), true, `${route} should be visible`);
    }
    assert.equal(isSidebarItemVisible("/settings"), true, "unknown routes stay visible");
  });

  it("seeds only a claimed, uncustomized workspace and keeps the new dock through expansion and reload", () => {
    seedCompactNavigation(false);
    assert.equal(store.getItem(COMPACT_NAVIGATION_KEY), null);
    assert.equal(getCompactNavigation(), false);
    assert.equal(getShowAllTools(), false);
    assert.equal(SIDEBAR_ITEM_BY_ROUTE["/"].label, "Decks");
    assert.equal(SIDEBAR_ITEM_BY_ROUTE["/"].labelKey, "shell.nav.library");
    assert.equal(SIDEBAR_ITEM_BY_ROUTE["/notes"].label, "Notes");
    assert.equal(SIDEBAR_ITEM_BY_ROUTE["/notes"].labelKey, "shell.nav.notebook");

    // Both writes can precede the async claim on a genuinely new desktop.
    markDesktopHomeMigrationDone();
    store.setItem("etude.sidebar.mode", "open");
    seedCompactNavigation(true);
    assert.equal(getCompactNavigation(), true);
    assert.deepEqual(getVisibleSidebarRoutes(), ["/start", "/", "/courses", "/notes", "/agenda", "/games", "/market"]);
    assert.equal(getWorkspaceHome(), "/start");
    setShowAllTools(true);
    setShowAllTools(true);
    seedCompactNavigation(true);
    syncSidebarPrefsFromStorage();
    assert.equal(getCompactNavigation(), true);
    assert.equal(getShowAllTools(), true);
    assert.deepEqual(getVisibleSidebarRoutes(), SIDEBAR_ROUTES);
    setShowAllTools(false);
    syncSidebarPrefsFromStorage();
    assert.deepEqual(getVisibleSidebarRoutes(), ["/start", "/", "/courses", "/notes", "/agenda", "/games", "/market"]);
    setCompactNavigation(false);
    seedCompactNavigation(true);
    assert.equal(getCompactNavigation(), false);
    assert.deepEqual(getVisibleSidebarRoutes(), SIDEBAR_ROUTES);
  });

  it("does not seed over partial, invalid or late-arriving local choices", () => {
    for (const [key, value] of [
      [WORKSPACE_MODE_KEY, "study"], [WORKSPACE_HOME_KEY, "/"], [SIDEBAR_HIDDEN_KEY, "[]"],
      [SIDEBAR_LAYOUT_KEY, "bad"], [SHOW_ALL_TOOLS_KEY, "0"], ["etude.sidebar.mode", "rail"],
      ["etude.sidebar.collapsed", "1"], ["etude.sidebar.width", "280"],
    ]) {
      store.clear();
      store.setItem(key, value);
      seedCompactNavigation(true);
      assert.equal(store.getItem(COMPACT_NAVIGATION_KEY), null, key);
      assert.equal(store.getItem(key), value);
    }
    store.clear();
    addSidebarLabel("Library");
    seedCompactNavigation(true);
    assert.equal(getCompactNavigation(), false);
  });

  it("restores a preset, custom home, order, headers and spacers without rewriting them", () => {
    applyWorkspacePreset("calendar");
    setWorkspaceHome("/notes");
    moveSidebarEntry("route:/agenda", "route:/start");
    addSidebarLabel("Notebook", "route:/notes");
    addSidebarSpacer("route:/agenda");
    const prior = getSidebarPrefs();
    const layout = getSidebarLayout();
    const saved = () => [WORKSPACE_HOME_KEY, WORKSPACE_MODE_KEY, SIDEBAR_HIDDEN_KEY, SIDEBAR_LAYOUT_KEY].map((k) => store.getItem(k));
    const before = saved();
    seedCompactNavigation(true);
    assert.equal(getCompactNavigation(), false);
    setShowAllTools(true);
    assert.deepEqual(getVisibleSidebarEntries(), layout);
    assert.equal(getWorkspaceHome(), "/notes");
    assert.equal(getWorkspaceMode(), "calendar");
    assert.deepEqual(saved(), before);
    syncSidebarPrefsFromStorage();
    setShowAllTools(false);
    assert.deepEqual(getSidebarPrefs(), prior);
    setCompactNavigation(true);
    assert.deepEqual(getVisibleSidebarRoutes(), ["/agenda", "/start", "/", "/courses", "/notes", "/games", "/market"]);
    setCompactNavigation(false);
    assert.deepEqual(getSidebarPrefs(), prior);
    assert.deepEqual(getSidebarLayout(), layout);
    assert.deepEqual(saved(), before);
  });

  it("ignores no-op or rejected changes while expanded and reacts to other tabs and storage clear", () => {
    applyWorkspacePreset("agents");
    const before = getSidebarPrefs();
    setShowAllTools(true);
    assert.throws(() => applySidebarItemsPatch({ compactNavigation: true, showAllTools: true }));
    assert.throws(() => applySidebarItemsPatch({ showAllTools: false, only: ["/notes"] }));
    assert.throws(() => applySidebarItemsPatch({ hide: SIDEBAR_ROUTES }));
    applySidebarItemsPatch({ show: ["/start"] });
    assert.equal(setWorkspaceHome("/agents"), false);
    assert.equal(moveSidebarEntry("route:/start", "route:/"), false);
    assert.equal(getShowAllTools(), true);
    const seen: boolean[] = [];
    const unsub = subscribeSidebarPrefs(() => seen.push(getShowAllTools()));
    try {
      store.setItem(SHOW_ALL_TOOLS_KEY, "0");
      syncSidebarPrefsFromStorage();
      assert.deepEqual(getSidebarPrefs(), before);
      store.setItem(SHOW_ALL_TOOLS_KEY, "1");
      syncSidebarPrefsFromStorage();
      assert.deepEqual(getVisibleSidebarRoutes(), SIDEBAR_ROUTES);
      store.clear();
      syncSidebarPrefsFromStorage();
      assert.equal(getCompactNavigation(), false);
      assert.deepEqual(seen, [false, true, false]);
    } finally {
      unsub();
    }
  });

  it("adopts edits made while expanded instead of restoring stale visibility", () => {
    seedCompactNavigation(true);
    for (const edit of [
      () => setSidebarItemVisible("/market", false),
      () => applySidebarItemsPatch({ hide: ["/agenda"] }),
      () => setWorkspaceHome("/agents"),
      () => moveSidebarEntry("route:/notes", "route:/start"),
      () => addSidebarLabel("Library"),
      () => addSidebarSpacer(),
      () => resetSidebarLayout(),
      () => applyWorkspacePreset("study"),
      () => resetSidebarItems(),
    ]) {
      applyWorkspacePreset("calendar");
      setShowAllTools(true);
      edit();
      assert.equal(getShowAllTools(), false, String(edit));
      assert.equal(getCompactNavigation(), true);
      const current = getSidebarPrefs();
      assert.notEqual(current.mode, "calendar");
      assert.ok(!current.hidden.includes(current.home));
      setShowAllTools(false);
      syncSidebarPrefsFromStorage();
      assert.deepEqual(getSidebarPrefs(), current);
    }
  });

  it("works safely when localStorage is unavailable", () => {
    Object.defineProperty(globalThis, "localStorage", { value: undefined, configurable: true, writable: true });
    syncSidebarPrefsFromStorage();
    assert.equal(getWorkspaceMode(), "study");
    assert.equal(setSidebarItemVisible("/market", false), true);
    assert.deepEqual(getHiddenSidebarRoutes(), ["/market"]);
    assert.equal(getWorkspaceMode(), "custom");
    resetSidebarItems();
    assert.deepEqual(getHiddenSidebarRoutes(), []);
  });

  it("hides and shows individual items and persists to localStorage", () => {
    let calls = 0;
    const unsub = subscribeSidebarPrefs(() => calls++);
    try {
      assert.equal(setSidebarItemVisible("/market", false), true);
      assert.equal(calls, 1);
      assert.equal(isSidebarItemVisible("/market"), false);
      assert.deepEqual(JSON.parse(store.getItem(SIDEBAR_HIDDEN_KEY)!), ["/market"]);
      assert.equal(store.getItem(WORKSPACE_MODE_KEY), "custom");
      assert.equal(store.getItem(WORKSPACE_HOME_KEY), "/start");

      // Idempotent call does not re-emit.
      assert.equal(setSidebarItemVisible("/market", false), false);
      assert.equal(calls, 1);

      // Toggle off another item and toggle back on.
      assert.equal(toggleSidebarItem("/agenda"), true);
      assert.deepEqual(getHiddenSidebarRoutes(), ["/agenda", "/market"]);
      assert.equal(toggleSidebarItem("/market"), true);
      assert.deepEqual(getHiddenSidebarRoutes(), ["/agenda"]);
      assert.equal(toggleSidebarItem("/agenda"), true);
      assert.deepEqual(getHiddenSidebarRoutes(), []);
      assert.equal(getWorkspaceMode(), "study");
    } finally {
      unsub();
    }
  });

  it("never hides the last remaining visible sidebar item", () => {
    const keep: SidebarRoute = "/agenda";
    for (const route of SIDEBAR_ROUTES) {
      if (route !== keep) assert.equal(setSidebarItemVisible(route, false), true);
    }
    assert.deepEqual(getVisibleSidebarRoutes(), [keep]);
    assert.equal(getWorkspaceHome(), keep);

    // Attempting to hide the sole remaining item is a no-op.
    let calls = 0;
    const unsub = subscribeSidebarPrefs(() => calls++);
    try {
      assert.equal(setSidebarItemVisible(keep, false), false);
      assert.equal(toggleSidebarItem(keep), false);
      assert.equal(calls, 0);
      assert.deepEqual(getVisibleSidebarRoutes(), [keep]);
      assert.equal(isSidebarItemVisible(keep), true);
    } finally {
      unsub();
    }
  });

  it("applies all 5 workspace presets with exact visible routes and home", () => {
    assert.equal(WORKSPACE_PRESETS.length, 5);
    const expected: Record<string, { visible: SidebarRoute[]; home: SidebarRoute }> = {
      study: { visible: [...SIDEBAR_ROUTES], home: "/start" },
      agents: { visible: ["/notes", "/agents"], home: "/agents" },
      calendar: { visible: ["/notes", "/agenda"], home: "/agenda" },
      flashcards: { visible: ["/", "/market"], home: "/" },
      notes: { visible: ["/notes"], home: "/notes" },
    };

    for (const preset of WORKSPACE_PRESETS) {
      applyWorkspacePreset(preset.id);
      assert.equal(getWorkspaceMode(), preset.id);
      assert.equal(getWorkspaceHome(), expected[preset.id].home);
      assert.deepEqual(getVisibleSidebarRoutes(), expected[preset.id].visible);
      assert.equal(store.getItem(WORKSPACE_MODE_KEY), preset.id);
      assert.equal(store.getItem(WORKSPACE_HOME_KEY), expected[preset.id].home);
      assert.equal(matchWorkspacePreset(getHiddenSidebarRoutes()), preset.id);
    }
  });

  it("transitions to custom on manual edits and snaps back when visible set matches a preset", () => {
    applyWorkspacePreset("agents");
    assert.equal(getWorkspaceMode(), "agents");

    // Adding Agenda leaves {notes, agents, agenda} -> custom.
    assert.equal(setSidebarItemVisible("/agenda", true), true);
    assert.equal(getWorkspaceMode(), "custom");

    // Removing Agents leaves {notes, agenda} -> snaps to "calendar" preset regardless of toggle order.
    assert.equal(setSidebarItemVisible("/agents", false), true);
    assert.equal(getWorkspaceMode(), "calendar");
    assert.equal(store.getItem(WORKSPACE_MODE_KEY), "calendar");

    // Toggling from scratch into flashcards preset snaps automatically.
    resetSidebarItems();
    for (const r of ["/start", "/courses", "/notes", "/agents", "/agenda", "/games"] as SidebarRoute[]) {
      setSidebarItemVisible(r, false);
    }
    assert.equal(getWorkspaceMode(), "flashcards");
    assert.deepEqual(
      new Set(getVisibleSidebarRoutes()),
      new Set(WORKSPACE_PRESETS_BY_ID.flashcards.visible),
    );
  });

  it("falls back home to the first visible route when the current home is hidden", () => {
    applyWorkspacePreset("agents");
    assert.equal(getWorkspaceHome(), "/agents");
    // Hiding /agents leaves only /notes visible.
    assert.equal(setSidebarItemVisible("/agents", false), true);
    assert.equal(getWorkspaceHome(), "/notes");
    assert.equal(store.getItem(WORKSPACE_HOME_KEY), "/notes");

    // From study mode (home "/start"), hiding "/start" falls back to "/" (first visible in canonical order).
    resetSidebarItems();
    assert.equal(setSidebarItemVisible("/start", false), true);
    assert.equal(getWorkspaceHome(), "/");

    // From flashcards (visible: /, /market), hiding "/" falls back to "/market".
    applyWorkspacePreset("flashcards");
    assert.equal(setSidebarItemVisible("/", false), true);
    assert.equal(getWorkspaceHome(), "/market");

    // setWorkspaceHome refuses hidden or unknown routes, accepts visible ones.
    assert.equal(setSidebarItemVisible("/", true), true);
    assert.equal(setWorkspaceHome("/agents"), false);
    assert.equal(setWorkspaceHome("/bogus" as SidebarRoute), false);
    assert.equal(setWorkspaceHome("/"), true);
    assert.equal(getWorkspaceHome(), "/");
  });

  it("resets all 7 items, study mode, and /start home", () => {
    applyWorkspacePreset("calendar");
    setSidebarItemVisible("/market", true);
    assert.equal(getWorkspaceMode(), "custom");
    assert.equal(getWorkspaceHome(), "/agenda");

    resetSidebarPrefs();
    assert.deepEqual(getSidebarPrefs(), { hidden: [], mode: "study", home: "/start" });
    assert.deepEqual(JSON.parse(store.getItem(SIDEBAR_HIDDEN_KEY)!), []);
    assert.equal(store.getItem(WORKSPACE_MODE_KEY), "study");
    assert.equal(store.getItem(WORKSPACE_HOME_KEY), "/start");
  });

  it("degrades gracefully on corrupt, unknown, or all-hidden localStorage values", () => {
    store.setItem(SIDEBAR_HIDDEN_KEY, "{not valid json");
    store.setItem(WORKSPACE_MODE_KEY, "nonsense");
    store.setItem(WORKSPACE_HOME_KEY, "/nonexistent");
    syncSidebarPrefsFromStorage();
    assert.deepEqual(getSidebarPrefs(), { hidden: [], mode: "study", home: "/start" });

    store.setItem(SIDEBAR_HIDDEN_KEY, JSON.stringify({ not: "an array" }));
    syncSidebarPrefsFromStorage();
    assert.deepEqual(getHiddenSidebarRoutes(), []);

    // Duplicates, non-strings, removed legacy routes (/archive), and unknown routes are stripped.
    store.setItem(SIDEBAR_HIDDEN_KEY, JSON.stringify(["/market", 42, null, "/archive", "/unknown", "/market"]));
    store.setItem(WORKSPACE_MODE_KEY, "study"); // stale mode is ignored
    store.setItem(WORKSPACE_HOME_KEY, "/market"); // hidden home falls back
    syncSidebarPrefsFromStorage();
    assert.deepEqual(getHiddenSidebarRoutes(), ["/market"]);
    assert.equal(getWorkspaceMode(), "custom");
    assert.equal(getWorkspaceHome(), "/start");

    // Attempting to hide every single route via storage still preserves Library ("/").
    store.setItem(SIDEBAR_HIDDEN_KEY, JSON.stringify([...SIDEBAR_ROUTES]));
    store.setItem(WORKSPACE_HOME_KEY, "/agents");
    syncSidebarPrefsFromStorage();
    assert.deepEqual(getVisibleSidebarRoutes(), ["/"]);
    assert.equal(getWorkspaceHome(), "/");
    assert.equal(getWorkspaceMode(), "custom");
  });

  it("applies atomic sidebar-items batches and enforces min-1 guard and valid routes", () => {
    applySidebarItemsPatch({ only: ["/agents", "/notes"] });
    assert.equal(getWorkspaceMode(), "agents");
    assert.deepEqual(getVisibleSidebarRoutes(), ["/notes", "/agents"]);

    // Swap when only one item is visible: show runs before hide so the batch succeeds.
    applySidebarItemsPatch({ only: ["/"] });
    assert.deepEqual(getVisibleSidebarRoutes(), ["/"]);
    applySidebarItemsPatch({ show: ["/agenda"], hide: ["/"] });
    assert.deepEqual(getVisibleSidebarRoutes(), ["/agenda"]);
    assert.equal(getWorkspaceHome(), "/agenda");

    // Hiding the final item or passing an empty `only` or unknown route throws without changing state.
    assert.throws(() => applySidebarItemsPatch({ hide: ["/agenda"] }), /at least one/);
    assert.throws(() => applySidebarItemsPatch({ only: [] }), /at least one/);
    assert.throws(() => applySidebarItemsPatch({ show: ["/nope"] }), /unknown sidebar route/);
    assert.deepEqual(getVisibleSidebarRoutes(), ["/agenda"]);

    applySidebarItemsPatch({ reset: true });
    assert.deepEqual(getSidebarPrefs(), { hidden: [], mode: "study", home: "/start" });
  });

  it("preserves '/' on one-time upgrade for seasoned desktop installs while keeping '/start' for fresh and mobile installs", () => {
    // Fresh desktop install (no prior keys, no existing data): stays on "/start".
    assert.equal(migrateExistingDesktopHome({ phone: false }), false);
    assert.equal(getWorkspaceHome(), "/start");
    markDesktopHomeMigrationDone();
    assert.equal(store.getItem(WORKSPACE_HOME_MIGRATED_KEY), "1");

    // Existing seasoned desktop user (had sidebar.collapsed or workspace.mode without explicit home): pins "/".
    store.clear();
    store.setItem("etude.sidebar.collapsed", "1");
    syncSidebarPrefsFromStorage();
    assert.equal(migrateExistingDesktopHome({ phone: false }), true);
    assert.equal(getWorkspaceHome(), "/");
    assert.equal(store.getItem(WORKSPACE_HOME_KEY), "/");
    assert.equal(store.getItem(WORKSPACE_HOME_MIGRATED_KEY), "1");

    // Subsequent runs are idempotent and honor user choice to switch back to "/start".
    assert.equal(setWorkspaceHome("/start"), true);
    assert.equal(migrateExistingDesktopHome({ phone: false, hasExistingData: true }), false);
    assert.equal(getWorkspaceHome(), "/start");

    // Existing desktop install detected asynchronously via completed onboarding / existing data: pins "/".
    store.clear();
    syncSidebarPrefsFromStorage();
    assert.equal(migrateExistingDesktopHome({ phone: false, hasExistingData: true }), true);
    assert.equal(getWorkspaceHome(), "/");

    // Mobile installs never pin "/" during migration (always land on "/start").
    store.clear();
    store.setItem(WORKSPACE_MODE_KEY, "study");
    syncSidebarPrefsFromStorage();
    assert.equal(migrateExistingDesktopHome({ phone: true, hasExistingData: true }), false);
    assert.equal(getWorkspaceHome(), "/start");
  });

  it("defers initial desktop '/' redirect until async onboarding confirms seasoned vs fresh install", () => {
    // 1. Fresh localStorage on desktop: sync migration returns false and async migration is still pending.
    assert.equal(migrateExistingDesktopHome({ phone: false }), false);
    assert.equal(needsAsyncDesktopHomeMigration({ phone: false }), true);
    assert.equal(needsAsyncDesktopHomeMigration({ phone: true }), false, "mobile never defers");

    // 2. Async onboarding reports seasoned install (done && !show) -> pins '/' and clears pending state.
    assert.equal(migrateExistingDesktopHome({ phone: false, hasExistingData: true }), true);
    assert.equal(needsAsyncDesktopHomeMigration({ phone: false }), false);
    assert.equal(getWorkspaceHome(), "/");
    assert.equal(store.getItem(WORKSPACE_HOME_KEY), "/");
    assert.equal(store.getItem(WORKSPACE_HOME_MIGRATED_KEY), "1");

    // 3. Fresh localStorage on desktop where async onboarding reports a brand-new install -> marks done, keeps '/start'.
    store.clear();
    syncSidebarPrefsFromStorage();
    assert.equal(migrateExistingDesktopHome({ phone: false }), false);
    assert.equal(needsAsyncDesktopHomeMigration({ phone: false }), true);
    markDesktopHomeMigrationDone();
    assert.equal(needsAsyncDesktopHomeMigration({ phone: false }), false);
    assert.equal(getWorkspaceHome(), "/start");
    assert.equal(store.getItem(WORKSPACE_HOME_KEY), null);

    // 4. Desktop with explicit workspace home already saved never defers.
    store.clear();
    store.setItem(WORKSPACE_HOME_KEY, "/notes");
    syncSidebarPrefsFromStorage();
    assert.equal(needsAsyncDesktopHomeMigration({ phone: false }), false);
  });

  it("exposes Etudex labels on the /agents sidebar item and agents preset while preserving route & preset IDs", () => {
    assert.equal(SIDEBAR_ITEM_BY_ROUTE["/agents"].label, "Etudex");
    assert.equal(WORKSPACE_PRESETS_BY_ID.agents.label, "Etudex");
    assert.equal(WORKSPACE_PRESETS_BY_ID.agents.shortLabel, "Etudex");
    assert.equal(WORKSPACE_PRESETS_BY_ID.agents.onboardingTitle, "Etudex");
  });

  it("starts with a flat default layout without labels or spacers and supports reordering & custom grouping", () => {
    assert.equal(isDefaultSidebarLayout(), true);
    assert.deepEqual(getSidebarLayout(), DEFAULT_SIDEBAR_LAYOUT);
    assert.equal(getSidebarLayout().every((e) => e.type === "route"), true);
    assert.equal(store.getItem(SIDEBAR_LAYOUT_KEY), null);

    let layoutCalls = 0;
    const unsub = subscribeSidebarLayout(() => layoutCalls++);
    try {
      // Move /agents before /start (top).
      assert.equal(moveSidebarEntry("route:/agents", "route:/start"), true);
      assert.equal(layoutCalls, 1);
      assert.equal(isDefaultSidebarLayout(), false);
      assert.equal(getVisibleSidebarRoutes()[0], "/agents");
      assert.equal(getVisibleSidebarRoutes()[1], "/start");
      assert.ok(store.getItem(SIDEBAR_LAYOUT_KEY));

      const findLabel = (id: string) =>
        getSidebarLayout().find((e): e is Extract<typeof e, { type: "label" }> => e.type === "label" && e.id === id);

      // Add a label above /market and a spacer above /agenda.
      const lblId = addSidebarLabel("  Tools  ", "route:/market");
      const spcId = addSidebarSpacer("route:/agenda");
      const entries = getSidebarLayout();
      assert.equal(findLabel(lblId)?.text, "Tools");
      assert.equal(entries.some((e) => e.type === "spacer" && e.id === spcId), true);
      assert.equal(entries[entries.findIndex((e) => sidebarEntryKey(e) === lblId) + 1]?.type, "route");

      // Rename label and convert spacer to label in-place.
      assert.equal(renameSidebarLabel(lblId, "Build"), true);
      assert.equal(findLabel(lblId)?.text, "Build");
      const convertedId = convertSpacerToLabel(spcId, "Insights");
      assert.ok(convertedId);
      assert.equal(getSidebarLayout().some((e) => e.type === "spacer" && e.id === spcId), false);
      assert.equal(findLabel(convertedId!)?.text, "Insights");

      // Hiding a route omits it from visible entries while keeping its custom slot when restored.
      assert.equal(setSidebarItemVisible("/agents", false), true);
      assert.equal(getVisibleSidebarEntries().some((e) => e.type === "route" && e.route === "/agents"), false);
      assert.equal(setSidebarItemVisible("/agents", true), true);
      assert.equal(getVisibleSidebarRoutes()[0], "/agents");

      // Remove custom labels cleanly; route entries cannot be removed.
      assert.equal(removeSidebarEntry("route:/start"), false);
      assert.equal(removeSidebarEntry(lblId), true);
      assert.equal(removeSidebarEntry(convertedId!), true);

      // Reset layout preserves visibility; resetSidebarItems resets everything.
      assert.equal(setSidebarItemVisible("/market", false), true);
      resetSidebarLayout();
      assert.equal(isDefaultSidebarLayout(), true);
      assert.deepEqual(getHiddenSidebarRoutes(), ["/market"]);
      assert.equal(store.getItem(SIDEBAR_LAYOUT_KEY), null);

      addSidebarSpacer("route:/agenda");
      assert.equal(isDefaultSidebarLayout(), false);
      resetSidebarItems();
      assert.equal(isDefaultSidebarLayout(), true);
      assert.deepEqual(getHiddenSidebarRoutes(), []);
    } finally {
      unsub();
    }
  });

  it("normalizes corrupt or partial stored sidebar layouts without losing canonical routes", () => {
    store.setItem(SIDEBAR_LAYOUT_KEY, "{broken json");
    syncSidebarPrefsFromStorage();
    assert.equal(isDefaultSidebarLayout(), true);

    store.setItem(
      SIDEBAR_LAYOUT_KEY,
      JSON.stringify([
        { type: "route", route: "/notes" },
        { type: "route", route: "/notes" }, // duplicate
        { type: "route", route: "/unknown" }, // unknown
        { type: "label", id: "lbl-1", text: "  Focus  " },
        { type: "label", id: "lbl-1", text: "Dup" }, // duplicate id
        { type: "label", id: "lbl-empty", text: "   " }, // blank mid-edit reload artifact
        { type: "label", id: "route:/start", text: "Collision" }, // reserved route: prefix
        { type: "spacer", id: "route:/notes" }, // reserved route: prefix
        { type: "spacer", id: "spc-1" },
      ]),
    );
    syncSidebarPrefsFromStorage();
    const layout = getSidebarLayout();
    assert.equal(layout[0]?.type === "route" && layout[0].route, "/notes");
    assert.equal(layout[1]?.type === "label" && layout[1].text, "Focus");
    assert.equal(layout[2]?.type === "spacer" && layout[2].id, "spc-1");
    assert.equal(layout.some((e) => e.type !== "route" && (e.id === "lbl-empty" || e.id.startsWith("route:"))), false);
    assert.equal(layout.filter((e) => e.type === "route").length, SIDEBAR_ROUTES.length);
  });

  it("migrates legacy /browse, /stats, and /types entries in localStorage cleanly without crashing", () => {
    // Legacy hidden list containing removed Flashcards subpages strips them cleanly.
    store.setItem(SIDEBAR_HIDDEN_KEY, JSON.stringify(["/browse", "/stats", "/types", "/market"]));
    store.setItem(WORKSPACE_HOME_KEY, "/stats");
    store.setItem(
      SIDEBAR_LAYOUT_KEY,
      JSON.stringify([
        { type: "label", id: "lbl-study", text: "Study" },
        { type: "route", route: "/browse" },
        { type: "route", route: "/stats" },
        { type: "route", route: "/notes" },
        { type: "spacer", id: "spc-1" },
        { type: "route", route: "/types" },
        { type: "route", route: "/" },
      ]),
    );
    syncSidebarPrefsFromStorage();
    assert.deepEqual(getHiddenSidebarRoutes(), ["/market"]);
    assert.equal(getWorkspaceHome(), "/start");
    const layout = getSidebarLayout();
    assert.equal(layout.some((e) => e.type === "route" && (e.route as string) === "/browse"), false);
    assert.equal(layout.some((e) => e.type === "route" && (e.route as string) === "/stats"), false);
    assert.equal(layout.some((e) => e.type === "route" && (e.route as string) === "/types"), false);
    assert.equal(layout.filter((e) => e.type === "route").length, SIDEBAR_ROUTES.length);
    assert.equal(layout[0]?.type === "label" && layout[0].text, "Study");
    assert.equal(layout[1]?.type === "route" && layout[1].route, "/notes");
    assert.equal(layout[2]?.type === "spacer" && layout[2].id, "spc-1");
    assert.equal(layout[3]?.type === "route" && layout[3].route, "/");

    // Legacy flashcards preset hidden list (previously hid /types) still matches the flashcards preset.
    store.setItem(SIDEBAR_HIDDEN_KEY, JSON.stringify(["/start", "/courses", "/notes", "/agents", "/agenda", "/games", "/types"]));
    store.setItem(WORKSPACE_HOME_KEY, "/browse");
    syncSidebarPrefsFromStorage();
    assert.equal(getWorkspaceMode(), "flashcards");
    assert.deepEqual(getVisibleSidebarRoutes().sort(), ["/", "/market"]);
    assert.equal(getWorkspaceHome(), "/");

    // Legacy /types home falls back cleanly to a visible canonical route.
    store.setItem(SIDEBAR_HIDDEN_KEY, JSON.stringify(["/start"]));
    store.setItem(WORKSPACE_HOME_KEY, "/types");
    syncSidebarPrefsFromStorage();
    assert.equal(getWorkspaceHome(), "/");
  });
});
