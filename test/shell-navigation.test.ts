import { test } from "node:test";
import assert from "node:assert/strict";
import { DOCK_ROUTES, dockIndex, moreActive, moreRoutes, shellDestination, shellSection, syncProblem } from "../web/src/lib/shell-navigation.ts";
import { SIDEBAR_ROUTES } from "../web/src/lib/sidebar-prefs.ts";

test("the four dock slots and first-level tools cover every sidebar destination, including Etudex", () => {
  assert.deepEqual(DOCK_ROUTES, ["/start", "/", "/notes", "/more"]);
  assert.deepEqual(moreRoutes([]), ["/courses", "/agenda", "/games", "/market", "/agents"]);
  assert.deepEqual(new Set([...DOCK_ROUTES.slice(0, 3), ...moreRoutes([])]), new Set(SIDEBAR_ROUTES));
  assert.equal(shellDestination("/"), "/?library=1");
  for (const route of SIDEBAR_ROUTES.filter((r) => r !== "/")) assert.equal(shellDestination(route), route);
});

test("phone highlights More for unpinned routes and their aliases, and Decks for deck details and Flashcards subpages", () => {
  assert.equal(dockIndex("/start"), 0);
  assert.equal(dockIndex("/notes"), 2);
  for (const path of ["/", "/deck", "/home", "/browse", "/stats", "/types", "/types/basic"]) {
    assert.equal(shellSection(path), "/");
    assert.equal(dockIndex(path), 1);
  }
  for (const path of ["/courses", "/course"]) {
    assert.equal(shellSection(path), "/courses");
    assert.equal(dockIndex(path), 3);
  }
  for (const path of ["/games", "/games/sinuca", "/games/air-hockey", "/games/impostor", "/games/charades"]) {
    assert.equal(shellSection(path), "/games");
    assert.equal(dockIndex(path), 3);
  }
  for (const path of [...moreRoutes([]), "/more", "/settings", "/calendar", "/etudex", "/ask"]) assert.equal(dockIndex(path), 3);
});

test("desktop More covers hidden primary routes once and does not claim pinned tools", () => {
  const hidden = ["/", "/start", "/notes", "/agents", "/agenda"] as const;
  const all = moreRoutes(hidden);
  assert.equal(all.length, SIDEBAR_ROUTES.length);
  assert.deepEqual(new Set(all), new Set(SIDEBAR_ROUTES));
  for (const path of [...hidden, "/deck", "/browse", "/stats", "/types", "/types/basic", "/calendar", "/etudex"]) {
    assert.equal(moreActive(path, hidden), true);
    assert.equal(moreActive(path, []), false);
  }
  assert.equal(moreActive("/market", hidden), false);
  assert.equal(moreActive("/settings", hidden), false);
  assert.equal(moreActive("/more", []), true);
});

test("compact chrome signals real sync problems, never an invitation, loading state or healthy folder", () => {
  assert.equal(syncProblem(null), null);
  assert.equal(syncProblem({ configured: false, signedIn: false, unlocked: false }), null);
  assert.equal(syncProblem({ configured: true, kind: "folder", signedIn: false, unlocked: true }), null);
  assert.equal(syncProblem({ configured: true, kind: "cloud", signedIn: false }), "shell.sync.signedOut");
  assert.equal(syncProblem({ configured: true, unlocked: false }), "shell.sync.locked");
  assert.equal(syncProblem({ configured: true, media: { error: "media" } }), "shell.sync.needsLook");
  assert.equal(syncProblem({ configured: true, error: "failed" }), "shell.sync.needsLook");
});
