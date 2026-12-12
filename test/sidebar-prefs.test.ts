import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  SIDEBAR_HIDDEN_KEY,
  SIDEBAR_ITEM_BY_ROUTE,
  SIDEBAR_ROUTES,
  WORKSPACE_HOME_KEY,
  WORKSPACE_HOME_MIGRATED_KEY,
  WORKSPACE_MODE_KEY,
  WORKSPACE_PRESETS,
  WORKSPACE_PRESETS_BY_ID,
  applySidebarItemsPatch,
  applyWorkspacePreset,
  getHiddenSidebarRoutes,
  getSidebarPrefs,
  getVisibleSidebarRoutes,
  getWorkspaceHome,
  getWorkspaceMode,
  isSidebarItemVisible,
  markDesktopHomeMigrationDone,
  matchWorkspacePreset,
  migrateExistingDesktopHome,
  needsAsyncDesktopHomeMigration,
  resetSidebarItems,
  resetSidebarPrefs,
  setSidebarItemVisible,
  setWorkspaceHome,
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

  it("starts with all 10 items visible, study mode, and /start home", () => {
    assert.equal(SIDEBAR_ROUTES[0], "/start");
    assert.deepEqual(getHiddenSidebarRoutes(), []);
    assert.deepEqual(getVisibleSidebarRoutes(), [...SIDEBAR_ROUTES]);
    assert.equal(getWorkspaceMode(), "study");
    assert.equal(getWorkspaceHome(), "/start");
    for (const route of SIDEBAR_ROUTES) {
      assert.equal(isSidebarItemVisible(route), true, `${route} should be visible`);
    }
    assert.equal(isSidebarItemVisible("/settings"), true, "unknown routes stay visible");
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
      assert.equal(toggleSidebarItem("/types"), true);
      assert.deepEqual(getHiddenSidebarRoutes(), ["/types", "/market"]);
      assert.equal(toggleSidebarItem("/market"), true);
      assert.deepEqual(getHiddenSidebarRoutes(), ["/types"]);
      assert.equal(toggleSidebarItem("/types"), true);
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
      flashcards: { visible: ["/", "/browse", "/stats", "/market"], home: "/" },
      notes: { visible: ["/notes", "/archive"], home: "/notes" },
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

    // Adding Archive leaves {notes, agents, archive} -> custom.
    assert.equal(setSidebarItemVisible("/archive", true), true);
    assert.equal(getWorkspaceMode(), "custom");

    // Removing Agents leaves {notes, archive} -> snaps to "notes" preset regardless of toggle order.
    assert.equal(setSidebarItemVisible("/agents", false), true);
    assert.equal(getWorkspaceMode(), "notes");
    assert.equal(store.getItem(WORKSPACE_MODE_KEY), "notes");

    // Toggling from scratch into flashcards preset snaps automatically.
    resetSidebarItems();
    for (const r of ["/start", "/notes", "/agents", "/agenda", "/archive", "/types"] as SidebarRoute[]) {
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

    // From flashcards (visible: /, /browse, /stats, /market), hiding "/" falls back to "/browse".
    applyWorkspacePreset("flashcards");
    assert.equal(setSidebarItemVisible("/", false), true);
    assert.equal(getWorkspaceHome(), "/browse");

    // setWorkspaceHome refuses hidden or unknown routes, accepts visible ones.
    assert.equal(setWorkspaceHome("/agents"), false);
    assert.equal(setWorkspaceHome("/bogus" as SidebarRoute), false);
    assert.equal(setWorkspaceHome("/stats"), true);
    assert.equal(getWorkspaceHome(), "/stats");
  });

  it("resets all 10 items, study mode, and /start home", () => {
    applyWorkspacePreset("calendar");
    setSidebarItemVisible("/stats", true);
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

    // Duplicates, non-strings, and unknown routes are stripped.
    store.setItem(SIDEBAR_HIDDEN_KEY, JSON.stringify(["/market", 42, null, "/unknown", "/market"]));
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
});
