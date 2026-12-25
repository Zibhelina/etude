import assert from "node:assert/strict";
import test from "node:test";
import {
  agentPanelPageKey,
  isAgentPanelOpenForPage,
  parseAgentPanelOpenState,
  resolveLegacyAgentPanelOpenState,
  serializeAgentPanelOpenState,
  setAgentPanelOpenForPage,
} from "../web/src/lib/agent-panel-state.ts";

test("agentPanelPageKey isolates top-level pages and groups section subpages", () => {
  assert.equal(agentPanelPageKey("/notes"), "/notes");
  assert.equal(agentPanelPageKey("/notes?id=abc-123"), "/notes");
  assert.equal(agentPanelPageKey("/market"), "/market");
  assert.equal(agentPanelPageKey("/market/"), "/market");
  assert.equal(agentPanelPageKey("///"), "/");
  assert.equal(agentPanelPageKey("/agenda"), "/agenda");
  assert.equal(agentPanelPageKey("/calendar"), "/agenda");
  assert.equal(agentPanelPageKey("/start"), "/start");
  assert.equal(agentPanelPageKey("/settings"), "/settings");
  assert.equal(agentPanelPageKey("/study"), "/study");
  assert.equal(agentPanelPageKey("/watch"), "/watch");
  assert.equal(agentPanelPageKey("/plugin/timer/timer"), "/plugin/timer/timer");
  assert.equal(agentPanelPageKey("/agents"), "/agents");
  assert.equal(agentPanelPageKey("/etudex"), "/agents");
  assert.equal(agentPanelPageKey("/ask"), "/agents");

  for (const courseRoute of ["/courses", "/course"]) {
    assert.equal(agentPanelPageKey(courseRoute), "/courses");
  }

  for (const gamesRoute of ["/games", "/games/sinuca", "/games/impostor"]) {
    assert.equal(agentPanelPageKey(gamesRoute), "/games");
  }

  for (const decksRoute of ["/", "/archive", "/deck", "/home", "/browse", "/stats", "/types", "/types/basic"]) {
    assert.equal(agentPanelPageKey(decksRoute), "/");
  }
});

test("opening the AI sidebar on one page leaves other pages closed and remembers per-page state", () => {
  let state = parseAgentPanelOpenState(null);
  assert.equal(isAgentPanelOpenForPage(state, "/notes"), false);
  assert.equal(isAgentPanelOpenForPage(state, "/market"), false);
  assert.equal(isAgentPanelOpenForPage(state, "/agenda"), false);

  state = setAgentPanelOpenForPage(state, "/notes", true);
  assert.equal(isAgentPanelOpenForPage(state, "/notes"), true);
  assert.equal(isAgentPanelOpenForPage(state, "/notes?id=other"), true);
  assert.equal(isAgentPanelOpenForPage(state, "/market"), false);
  assert.equal(isAgentPanelOpenForPage(state, "/agenda"), false);
  assert.equal(isAgentPanelOpenForPage(state, "/"), false);
  assert.equal(isAgentPanelOpenForPage(state, "/start"), false);

  // Opening on Market remembers both Notebook and Market while keeping Calendar closed.
  state = setAgentPanelOpenForPage(state, "/market", true);
  assert.equal(isAgentPanelOpenForPage(state, "/notes"), true);
  assert.equal(isAgentPanelOpenForPage(state, "/market"), true);
  assert.equal(isAgentPanelOpenForPage(state, "/agenda"), false);

  // Round-trip through storage serialization.
  const reloaded = parseAgentPanelOpenState(serializeAgentPanelOpenState(state.pages));
  assert.equal(isAgentPanelOpenForPage(reloaded, "/notes"), true);
  assert.equal(isAgentPanelOpenForPage(reloaded, "/market"), true);
  assert.equal(isAgentPanelOpenForPage(reloaded, "/agenda"), false);

  // Closing Notebook keeps Market open.
  const afterClose = setAgentPanelOpenForPage(reloaded, "/notes", false);
  assert.equal(isAgentPanelOpenForPage(afterClose, "/notes"), false);
  assert.equal(isAgentPanelOpenForPage(afterClose, "/market"), true);
});

test("legacy global OPEN_KEY values migrate cleanly to only the landing page", () => {
  const legacyOpen = parseAgentPanelOpenState("1");
  assert.equal(legacyOpen.kind, "legacy-open");
  assert.equal(isAgentPanelOpenForPage(legacyOpen, "/notes"), true);
  assert.equal(isAgentPanelOpenForPage(legacyOpen, "/agents"), false);

  const migrated = resolveLegacyAgentPanelOpenState(legacyOpen, "/notes");
  assert.equal(isAgentPanelOpenForPage(migrated, "/notes"), true);
  assert.equal(isAgentPanelOpenForPage(migrated, "/market"), false);
  assert.equal(isAgentPanelOpenForPage(migrated, "/agenda"), false);

  // Landing on full-screen Etudex (/agents) with legacy "1" does not leave sidebar open everywhere.
  const migratedFromEtudex = resolveLegacyAgentPanelOpenState(legacyOpen, "/agents");
  assert.deepEqual(migratedFromEtudex.pages, {});

  assert.deepEqual(parseAgentPanelOpenState("0"), { kind: "map", pages: {} });
  assert.deepEqual(parseAgentPanelOpenState("not-json"), { kind: "map", pages: {} });
  assert.deepEqual(parseAgentPanelOpenState("[]"), { kind: "map", pages: {} });
});

test("full-screen Etudex (/agents) never reports open or persists into the map", () => {
  const parsed = parseAgentPanelOpenState('{"/agents":true,"/etudex":true,"/calendar":true}');
  assert.equal(parsed.kind, "map");
  assert.equal(isAgentPanelOpenForPage(parsed, "/agents"), false);
  assert.equal(isAgentPanelOpenForPage(parsed, "/agenda"), true);
  assert.deepEqual(parsed.pages, { "/agenda": true });

  const state = setAgentPanelOpenForPage(parsed, "/agents", true);
  assert.equal(isAgentPanelOpenForPage(state, "/agents"), false);
  assert.deepEqual(state.pages, { "/agenda": true });
  assert.equal(isAgentPanelOpenForPage(state, "toString"), false);
});
