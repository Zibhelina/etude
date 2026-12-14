import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
  closeTab,
  groupTabs,
  openIn,
  openSplit,
  panes,
  pinTab,
  single,
  type Layout,
} from "../web/src/lib/note-layout.ts";
import {
  canPeekDrawer,
  dispatchWorkbenchNav,
  drawerForPath,
  findBestChatTab,
  findBestDocTab,
  findExistingStartTab,
  isDocTab,
  isEtudexPath,
  isNotesPath,
  isWorkbenchPath,
  migrateChatsFromNotesLayout,
  migrateLegacyWorkbenchLayout,
  planCloseLastTab,
  planSidebarClick,
  registerWorkbenchNav,
  shouldShowPaneTabs,
  visibleDockedDrawer,
} from "../web/src/lib/workbench-nav.ts";
import {
  computeEtudexStatus,
  computeNotebookStatus,
  computeWorkbenchStatus,
  getWorkbenchStatus,
  resetWorkbenchStatus,
  setEtudexStatus,
  setNotebookStatus,
  setWorkbenchStatus,
  subscribeWorkbenchStatus,
} from "../web/src/lib/workbench-status.ts";

function singlePaneLayout(tabs: string[], active?: string | null): Layout {
  return single(tabs, active ?? (tabs[tabs.length - 1] ?? null));
}

describe("workbench-status store & independent room setters", () => {
  afterEach(() => {
    resetWorkbenchStatus();
  });

  it("counts unique docs, chats, and busy chats while excluding start and screen tabs", () => {
    let l = singlePaneLayout(["new:a", "screen:lib", "note-1", "fs:f1/doc.md", "www:1", "chat:c1"]);
    l = openSplit(l, l.focus, "chat:c2", "right")!;
    l = openIn(l, l.focus, "note-2", "new");
    l = openIn(l, l.focus, "screen:stats", "new");

    const status = computeWorkbenchStatus(l, {
      c1: { busy: false },
      c2: { busy: true },
    });
    assert.deepEqual(status, { openDocs: 4, openChats: 2, busyChats: 1 });
    assert.deepEqual(computeNotebookStatus(l), { openDocs: 4 });
    assert.deepEqual(computeEtudexStatus(l, { c1: { busy: false }, c2: { busy: true } }), { openChats: 2, busyChats: 1 });
  });

  it("treats a sole idle blank home chat in Etudex as 0 open chats when dockedChats is provided", () => {
    const homeOnly = singlePaneLayout(["chat:blank1"]);
    assert.deepEqual(
      computeEtudexStatus(homeOnly, { blank1: { busy: false } }, [{ key: "blank1", conv: null }]),
      { openChats: 0, busyChats: 0 },
    );

    // Once the chat starts a conversation or becomes busy, or a second tab opens, it counts.
    assert.deepEqual(
      computeEtudexStatus(homeOnly, { blank1: { busy: false } }, [{ key: "blank1", conv: "conv-1" }]),
      { openChats: 1, busyChats: 0 },
    );
    assert.deepEqual(
      computeEtudexStatus(homeOnly, { blank1: { busy: true } }, [{ key: "blank1", conv: null }]),
      { openChats: 1, busyChats: 1 },
    );
    const twoBlank = singlePaneLayout(["chat:blank1", "chat:blank2"]);
    assert.deepEqual(
      computeEtudexStatus(
        twoBlank,
        {},
        [
          { key: "blank1", conv: null },
          { key: "blank2", conv: null },
        ],
      ),
      { openChats: 2, busyChats: 0 },
    );
  });

  it("returns zeros for an empty or start/screen-only layout", () => {
    const l = singlePaneLayout(["new:1", "screen:home"]);
    assert.deepEqual(computeWorkbenchStatus(l, {}), { openDocs: 0, openChats: 0, busyChats: 0 });
  });

  it("updates Notebook and Etudex statuses independently without clobbering each other", () => {
    let calls = 0;
    const unsub = subscribeWorkbenchStatus(() => {
      calls++;
    });
    try {
      assert.equal(setNotebookStatus({ openDocs: 3 }), true);
      assert.equal(calls, 1);
      assert.deepEqual(getWorkbenchStatus(), { openDocs: 3, openChats: 0, busyChats: 0 });

      assert.equal(setEtudexStatus({ openChats: 2, busyChats: 1 }), true);
      assert.equal(calls, 2);
      assert.deepEqual(getWorkbenchStatus(), { openDocs: 3, openChats: 2, busyChats: 1 });

      // Notebook update preserves Etudex openChats/busyChats.
      assert.equal(setNotebookStatus({ openDocs: 1 }), true);
      assert.equal(calls, 3);
      assert.deepEqual(getWorkbenchStatus(), { openDocs: 1, openChats: 2, busyChats: 1 });

      // Etudex update preserves Notebook openDocs; identical values are no-ops.
      assert.equal(setEtudexStatus({ openChats: 2, busyChats: 1 }), false);
      assert.equal(calls, 3);
      assert.equal(setEtudexStatus({ openChats: 2, busyChats: 0 }), true);
      assert.equal(calls, 4);
      assert.deepEqual(getWorkbenchStatus(), { openDocs: 1, openChats: 2, busyChats: 0 });
    } finally {
      unsub();
    }
  });

  it("keeps backwards-compatible setWorkbenchStatus notifying only on actual changes", () => {
    let calls = 0;
    const unsub = subscribeWorkbenchStatus(() => {
      calls++;
    });
    try {
      assert.equal(setWorkbenchStatus({ openDocs: 0, openChats: 0, busyChats: 0 }), false);
      assert.equal(calls, 0);

      assert.equal(setWorkbenchStatus({ openDocs: 2, openChats: 1, busyChats: 0 }), true);
      assert.equal(calls, 1);
      assert.deepEqual(getWorkbenchStatus(), { openDocs: 2, openChats: 1, busyChats: 0 });

      assert.equal(setWorkbenchStatus({ openDocs: 2, openChats: 1, busyChats: 0 }), false);
      assert.equal(calls, 1);
    } finally {
      unsub();
    }
  });
});

describe("shouldShowPaneTabs", () => {
  it("shows tab bar from the first tab so active tab is visible and 1->2 animates smoothly", () => {
    const l = singlePaneLayout(["note-1"]);
    const p = panes(l.root)[0];
    assert.equal(shouldShowPaneTabs(p, false), true);
  });

  it("hides tab bar only when a single unsplit pane has zero tabs", () => {
    const empty = singlePaneLayout([]);
    assert.equal(shouldShowPaneTabs(panes(empty.root)[0], false), false);
    assert.equal(shouldShowPaneTabs(panes(empty.root)[0], true), true);
  });

  it("keeps tab bar shown when opening and closing back to 1 tab", () => {
    let l = singlePaneLayout(["note-1", "note-2"]);
    assert.equal(shouldShowPaneTabs(panes(l.root)[0], false), true);
    l = closeTab(l, l.focus, "note-2");
    assert.equal(shouldShowPaneTabs(panes(l.root)[0], false), true);
  });

  it("shows tab bar when split into multiple panes even with 1 tab per pane", () => {
    let l = singlePaneLayout(["chat:c1"]);
    l = openSplit(l, l.focus, "chat:c2", "right")!;
    for (const p of panes(l.root)) {
      assert.equal(p.tabs.length, 1);
      assert.equal(shouldShowPaneTabs(p, true), true);
    }
  });

  it("shows tab bar for a single pinned or grouped tab", () => {
    const base = singlePaneLayout(["chat:c1"]);
    const pinned = pinTab(base, base.focus, "chat:c1", true);
    assert.equal(shouldShowPaneTabs(panes(pinned.root)[0], false), true);

    const grouped = groupTabs(base, base.focus, ["chat:c1"], "g1", { name: "Research", color: "blue" });
    assert.equal(shouldShowPaneTabs(panes(grouped.root)[0], false), true);
  });
});

describe("migrateChatsFromNotesLayout", () => {
  it("extracts chat:* tabs into a dedicated Etudex layout with fresh pane IDs and prunes them from Notebook", () => {
    let mixed = singlePaneLayout(["note-1", "chat:c1", "fs:vault/a.md", "chat:c2", "new:s1"], "chat:c2");
    mixed = pinTab(mixed, mixed.focus, "chat:c1", true);

    const { notesLayout, etudexLayout, movedChatTabs } = migrateChatsFromNotesLayout(mixed);
    assert.deepEqual(movedChatTabs, ["chat:c1", "chat:c2"]);
    assert.ok(etudexLayout !== null);

    // Notebook layout has zero chat:* tabs and keeps all docs/start tabs.
    const noteTabs = panes(notesLayout.root).flatMap((p) => p.tabs);
    assert.deepEqual(noteTabs, ["note-1", "fs:vault/a.md", "new:s1"]);
    assert.equal(noteTabs.some((t) => t.startsWith("chat:")), false);

    // Etudex layout holds ONLY the migrated chats, preserving pin and active selection.
    const etudexPanes = panes(etudexLayout.root);
    assert.equal(etudexPanes.length, 1);
    assert.deepEqual(etudexPanes[0].tabs, ["chat:c1", "chat:c2"]);
    assert.deepEqual(etudexPanes[0].pinned, ["chat:c1"]);
    assert.equal(etudexPanes[0].active, "chat:c2");

    // Pane IDs are freshly remapped so Notebook and Etudex never collide in DOM/animation maps.
    const notePaneIds = new Set(panes(notesLayout.root).map((p) => p.id));
    for (const p of etudexPanes) {
      assert.equal(notePaneIds.has(p.id), false);
    }

    // Running again on the cleaned Notebook layout is an idempotent no-op.
    const second = migrateChatsFromNotesLayout(notesLayout);
    assert.equal(second.etudexLayout, null);
    assert.deepEqual(second.movedChatTabs, []);
    assert.equal(second.notesLayout, notesLayout);
  });

  it("preserves split chat panes when migrating from a multi-pane legacy Notebook layout", () => {
    let split = singlePaneLayout(["note-1", "chat:left"]);
    split = openSplit(split, split.focus, "chat:right", "right")!;
    split = openIn(split, split.focus, "note-2", "new");

    const { notesLayout, etudexLayout, movedChatTabs } = migrateChatsFromNotesLayout(split);
    assert.deepEqual(movedChatTabs, ["chat:left", "chat:right"]);
    assert.ok(etudexLayout !== null);
    assert.deepEqual(
      panes(notesLayout.root).map((p) => p.tabs),
      [["note-1"], ["note-2"]],
    );
    assert.deepEqual(
      panes(etudexLayout.root).map((p) => p.tabs),
      [["chat:left"], ["chat:right"]],
    );
  });

  it("handles a chat-only legacy Notebook layout cleanly", () => {
    const onlyChat = singlePaneLayout(["chat:solo"]);
    const { notesLayout, etudexLayout, movedChatTabs } = migrateChatsFromNotesLayout(onlyChat);
    assert.deepEqual(movedChatTabs, ["chat:solo"]);
    assert.ok(etudexLayout !== null);
    assert.deepEqual(panes(notesLayout.root)[0].tabs, []);
    assert.equal(panes(notesLayout.root)[0].active, null);
    assert.deepEqual(panes(etudexLayout.root)[0].tabs, ["chat:solo"]);
  });

  it("returns unchanged when Notebook layout contains no chat:* tabs", () => {
    const docsOnly = singlePaneLayout(["note-1", "www:1", "screen:stats"]);
    const res = migrateChatsFromNotesLayout(docsOnly);
    assert.equal(res.etudexLayout, null);
    assert.deepEqual(res.movedChatTabs, []);
    assert.equal(res.notesLayout, docsOnly);
  });
});

describe("migrateLegacyWorkbenchLayout", () => {
  it("prunes unpinned screen:* tabs in a single-pane layout while preserving docs, web, local files, start, and pinned screens", () => {
    let l = singlePaneLayout([
      "screen:home",
      "screen:pinned-stats",
      "note-1",
      "fs:vault/a.md",
      "www:doc1",
      "new:s1",
      "screen:library",
    ]);
    l = pinTab(l, l.focus, "screen:pinned-stats", true);

    const first = migrateLegacyWorkbenchLayout(l);
    assert.equal(first.changed, true);
    const remaining = panes(first.layout.root)[0].tabs;
    assert.deepEqual(remaining, [
      "screen:pinned-stats",
      "note-1",
      "fs:vault/a.md",
      "www:doc1",
      "new:s1",
    ]);

    const second = migrateLegacyWorkbenchLayout(first.layout);
    assert.equal(second.changed, false);
    assert.equal(second.layout, first.layout);
  });

  it("preserves explicitly split multi-pane layouts untouched even if they contain unpinned screen:* tabs", () => {
    let l = singlePaneLayout(["note-1"]);
    l = openSplit(l, l.focus, "screen:library", "right")!;
    const res = migrateLegacyWorkbenchLayout(l);
    assert.equal(res.changed, false);
    assert.equal(res.layout, l);
  });
});

describe("path classification & tab helpers", () => {
  it("classifies Notebook, Etudex (/agents and /etudex), and App Room paths cleanly", () => {
    assert.equal(isNotesPath("/notes"), true);
    assert.equal(isNotesPath("/agents"), false);
    assert.equal(isNotesPath("/etudex"), false);

    assert.equal(isEtudexPath("/agents"), true);
    assert.equal(isEtudexPath("/etudex"), true);
    assert.equal(isEtudexPath("/notes"), false);
    assert.equal(isEtudexPath("/start"), false);

    assert.equal(isWorkbenchPath("/notes"), true);
    assert.equal(isWorkbenchPath("/agents"), true);
    assert.equal(isWorkbenchPath("/etudex"), true);
    assert.equal(isWorkbenchPath("/start"), false);
    assert.equal(isWorkbenchPath("/"), false);
    assert.equal(isWorkbenchPath("/stats"), false);

    assert.equal(isDocTab("note-123"), true);
    assert.equal(isDocTab("fs:root/file.md"), true);
    assert.equal(isDocTab("www:123"), true);
    assert.equal(isDocTab("new:abc"), false);
    assert.equal(isDocTab("chat:abc"), false);
    assert.equal(isDocTab("screen:abc"), false);
    assert.equal(isDocTab(null), false);
    assert.equal(isDocTab(""), false);
  });

  it("findBestChatTab prioritizes busy/streaming chats over idle ones", () => {
    let l = singlePaneLayout(["chat:idle-front", "chat:busy-bg"], "chat:idle-front");
    assert.deepEqual(findBestChatTab(l, { "idle-front": { busy: false }, "busy-bg": { busy: true } }), {
      paneId: l.focus,
      tabId: "chat:busy-bg",
    });

    assert.deepEqual(findBestChatTab(l, { "idle-front": { busy: false }, "busy-bg": { busy: false } }), {
      paneId: l.focus,
      tabId: "chat:idle-front",
    });

    l = singlePaneLayout(["chat:older", "chat:newer"], "chat:older");
    assert.deepEqual(findBestChatTab(l, {}), { paneId: l.focus, tabId: "chat:older" });
  });

  it("findBestDocTab and findExistingStartTab find tabs across panes", () => {
    let l = singlePaneLayout(["new:s1", "note-a"], "new:s1");
    l = openSplit(l, l.focus, "note-b", "right")!;
    assert.deepEqual(findBestDocTab(l), { paneId: panes(l.root)[1].id, tabId: "note-b" });
    assert.deepEqual(findExistingStartTab(l), { paneId: panes(l.root)[0].id, tabId: "new:s1" });
  });
});

describe("planSidebarClick (honest 1:1 Notebook & Etudex routing)", () => {
  it("routes Notebook plain click independently: enters /notes when away, toggles notes drawer when already on /notes", () => {
    assert.deepEqual(
      planSidebarClick({ route: "/notes", intent: "plain", currentPath: "/start" }),
      { kind: "navigate", to: "/notes" },
    );
    // From Etudex -> enters Notebook directly (never cross-routes).
    assert.deepEqual(
      planSidebarClick({ route: "/notes", intent: "plain", currentPath: "/agents" }),
      { kind: "navigate", to: "/notes" },
    );
    assert.deepEqual(
      planSidebarClick({ route: "/notes", intent: "plain", currentPath: "/etudex" }),
      { kind: "navigate", to: "/notes" },
    );
    // Already on Notebook -> toggles notes drawer.
    assert.deepEqual(
      planSidebarClick({ route: "/notes", intent: "plain", currentPath: "/notes" }),
      { kind: "toggle-drawer", drawer: "notes" },
    );
    // ⌘+Click / middle-click opens a new NoteStart tab; ⌘⇧+Click splits NoteStart.
    assert.deepEqual(
      planSidebarClick({ route: "/notes", intent: "new", currentPath: "/notes" }),
      { kind: "open-start", mode: "new" },
    );
    assert.deepEqual(
      planSidebarClick({ route: "/notes", intent: "side", currentPath: "/start" }),
      { kind: "open-start", mode: "side" },
    );
  });

  it("routes Etudex plain click independently: enters /agents when away, toggles agents drawer when on /agents or /etudex", () => {
    assert.deepEqual(
      planSidebarClick({ route: "/agents", intent: "plain", currentPath: "/start" }),
      { kind: "navigate", to: "/agents" },
    );
    // From Notebook -> enters Etudex directly (never cross-routes to /notes).
    assert.deepEqual(
      planSidebarClick({ route: "/agents", intent: "plain", currentPath: "/notes" }),
      { kind: "navigate", to: "/agents" },
    );
    // Already on Etudex (/agents or /etudex) -> toggles agents drawer.
    assert.deepEqual(
      planSidebarClick({ route: "/agents", intent: "plain", currentPath: "/agents" }),
      { kind: "toggle-drawer", drawer: "agents" },
    );
    assert.deepEqual(
      planSidebarClick({ route: "/agents", intent: "plain", currentPath: "/etudex" }),
      { kind: "toggle-drawer", drawer: "agents" },
    );
    // ⌘+Click / middle-click opens a fresh blank chat tab in Etudex; ⌘⇧+Click splits a new chat in Etudex.
    assert.deepEqual(
      planSidebarClick({ route: "/agents", intent: "new", currentPath: "/agents" }),
      { kind: "open-new-chat", mode: "new" },
    );
    assert.deepEqual(
      planSidebarClick({ route: "/agents", intent: "side", currentPath: "/notes" }),
      { kind: "open-new-chat", mode: "side" },
    );
  });

  it("routes App Rooms full-width on plain/middle click, and opt-in split inside Notebook on ⌘⇧+Click", () => {
    assert.deepEqual(
      planSidebarClick({ route: "/start", intent: "plain", currentPath: "/notes" }),
      { kind: "navigate", to: "/start" },
    );
    assert.deepEqual(
      planSidebarClick({ route: "/", intent: "new", currentPath: "/agents" }),
      { kind: "navigate", to: "/" },
    );
    assert.deepEqual(
      planSidebarClick({ route: "/stats", intent: "side", currentPath: "/agents" }),
      { kind: "open-screen-side", route: "/stats" },
    );
  });
});

describe("planCloseLastTab & nav bridge", () => {
  it("leaves Notebook to workspaceHome when home is not /notes", () => {
    assert.deepEqual(planCloseLastTab("note-1", "/start"), { kind: "leave-workbench", to: "/start" });
    assert.deepEqual(planCloseLastTab("new:s1", "/"), { kind: "leave-workbench", to: "/" });
    assert.deepEqual(planCloseLastTab("note-1", "/agents"), { kind: "leave-workbench", to: "/agents" });
  });

  it("keeps a NoteStart tab when workspaceHome is /notes", () => {
    assert.deepEqual(planCloseLastTab("note-1", "/notes"), { kind: "keep-start" });
    assert.deepEqual(planCloseLastTab("new:s1", "/notes"), { kind: "noop" });
  });

  it("dispatches registered Workbench nav handlers cleanly", () => {
    const calls: Array<{ route: string; intent: string; onWorkbench: boolean }> = [];
    registerWorkbenchNav(null);
    assert.equal(dispatchWorkbenchNav("/notes", "plain", false, () => {}), false);

    registerWorkbenchNav((route, intent, onWorkbench) => {
      calls.push({ route, intent, onWorkbench });
    });
    try {
      assert.equal(dispatchWorkbenchNav("/agents", "side", true, () => {}), true);
      assert.deepEqual(calls, [{ route: "/agents", intent: "side", onWorkbench: true }]);
    } finally {
      registerWorkbenchNav(null);
    }
  });
});

describe("room-scoped docked drawer visibility", () => {
  it("maps only Notebook and Etudex routes to their respective drawers", () => {
    assert.equal(drawerForPath("/notes"), "notes");
    assert.equal(drawerForPath("/agents"), "agents");
    assert.equal(drawerForPath("/etudex"), "agents");
    for (const p of ["/start", "/", "/browse", "/stats", "/agenda", "/types", "/market", "/settings", "/study"]) {
      assert.equal(drawerForPath(p), null);
    }
  });

  it("hides Notebook and Etudex docked drawers on all other pages", () => {
    assert.equal(visibleDockedDrawer("notes", "/notes"), "notes");
    assert.equal(visibleDockedDrawer("agents", "/agents"), "agents");
    assert.equal(visibleDockedDrawer("agents", "/etudex"), "agents");
    assert.equal(visibleDockedDrawer("notes", "/agents"), null);
    assert.equal(visibleDockedDrawer("agents", "/notes"), null);
    assert.equal(visibleDockedDrawer("notes", "/start"), null);
    assert.equal(visibleDockedDrawer("agents", "/start"), null);
    assert.equal(visibleDockedDrawer("notes", "/browse"), null);
    assert.equal(visibleDockedDrawer("agents", "/"), null);
    assert.equal(visibleDockedDrawer(null, "/notes"), null);
  });

  it("allows hover-peek previews only for the page currently open", () => {
    assert.equal(canPeekDrawer("notes", "/notes"), true);
    assert.equal(canPeekDrawer("agents", "/agents"), true);
    assert.equal(canPeekDrawer("agents", "/etudex"), true);
    assert.equal(canPeekDrawer("notes", "/agents"), false);
    assert.equal(canPeekDrawer("notes", "/etudex"), false);
    assert.equal(canPeekDrawer("agents", "/notes"), false);
    for (const p of ["/start", "/", "/browse", "/stats", "/agenda", "/types", "/market", "/settings", "/study"]) {
      assert.equal(canPeekDrawer("notes", p), false);
      assert.equal(canPeekDrawer("agents", p), false);
    }
    assert.equal(canPeekDrawer(null, "/notes"), false);
    assert.equal(canPeekDrawer(null, "/agents"), false);
  });
});
