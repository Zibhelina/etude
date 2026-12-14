import assert from "node:assert/strict";
import { globSync, readFileSync, readdirSync } from "node:fs";
import { test, type TestContext } from "node:test";
import { parseSync, Visitor } from "vite";
import * as api from "../src/core/engine.ts";
import { queueSource } from "../src/core/queue-source.ts";
import { install } from "../src/core/sync/log.ts";

test("engine retains its runtime exports", () => {
  assert.deepEqual(Object.keys(api).sort(), [
    "BUILTIN_SCHEDULERS_DIR", "BUILTIN_TYPES_DIR", "DEFAULT_PRESET", "DEFAULT_SETTINGS", "Etude", "EtudeError",
    "HIDDEN_AUTHORS_MAX", "HIDDEN_AUTHOR_MAX", "ONBOARDING_LEVELS", "TYPE_PREFS_MAX_BYTES", "TYPE_PREF_KEY",
    "authorName", "checkAiConsent", "checkHiddenAuthors", "checkTypePrefs", "deckIcon", "deckParts",
    "itemTitle", "normDeck", "normTag", "plainLabel",
  ]);
});

test("engine domains have no runtime import cycles or paths back to the facade", () => {
  const core = new URL("../src/core/", import.meta.url);
  const active = new Set<string>();
  const visited = new Set<string>();
  function visit(file: URL, path: string[]) {
    assert.notEqual(file.href, new URL("engine.ts", core).href, path.join(" → "));
    assert.ok(!active.has(file.href), path.join(" → "));
    if (visited.has(file.href)) return;
    active.add(file.href);
    visited.add(file.href);
    const { program } = parseSync(file.pathname, readFileSync(file, "utf8"));
    for (const node of program.body) {
      if (node.type === "ImportDeclaration") {
        if (node.importKind === "type") continue;
      } else if (node.type === "ExportNamedDeclaration" || node.type === "ExportAllDeclaration") {
        if (node.exportKind === "type") continue;
      } else continue;
      const src = node.source?.value;
      if (src?.startsWith(".") && src.endsWith(".ts")) visit(new URL(src, file), [...path, src]);
    }
    active.delete(file.href);
  }
  for (const name of readdirSync(core)) {
    if (/^(engine-.*|queue-source|review-replay)\.ts$/.test(name)) visit(new URL(name, core), [name]);
  }
});

async function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ["Date"], now: new Date(2026, 2, 12, 12).getTime() });
  const e = await api.Etude.open(":memory:");
  t.after(() => e.close());
  const ids = ["A", "A", "B", "B", "Tour"].map((leaf, i) => e.createItem({
    id: `item-${i}`, type: "basic", deck: `Course::${leaf}`, fields: { front: `Prompt ${i}`, back: "Private answer" },
  }).cardIds[0]);
  e.savePreset({ id: "course", name: "Course", config: { newPerDay: 2, newOrder: "added" } });
  e.updateDeck("Course", { presetId: "course" });
  e.updateDeck("Course::Tour", { config: { mode: "watch" } });
  return { e, ids };
}

test("bulk counts match single decks across suspension, restricted scopes, watch mode and rollover", async (t) => {
  const { e, ids } = await fixture(t);
  const check = () => {
    const source = queueSource(e);
    for (const deck of e.deckTree()) {
      const scope = { deck: deck.name };
      assert.deepEqual(e.queue(scope, source), e.queue(scope));
      const counts = e.counts(scope);
      assert.deepEqual(e.counts(scope, source), counts);
      for (const [key, value] of Object.entries(counts)) assert.deepEqual(deck[key as keyof typeof counts], value, deck.name + " " + key);
    }
  };
  e.rate(ids[0], 4);
  e.setSuspended([ids[0]], true);
  check();
  assert.deepEqual(e.queue({ deck: "Course" }).news.map((c) => c.id), [ids[1]]);
  assert.equal(e.next({ deck: "Course", allowedCardIds: ids.slice(2) }).card, null);
  assert.equal(e.counts({ deck: "Course::Tour" }).new, 0);
  t.mock.timers.setTime(e.nextDayStart().getTime());
  check();
  assert.deepEqual(e.queue({ deck: "Course" }).news.map((c) => c.id), ids.slice(1, 3));
});

test("a failed outer transaction rolls back the attempt link, rating, and deck changes together", async (t) => {
  const { e, ids } = await fixture(t);
  const before = e.queue({ deck: "Course" });
  const card = e.present(ids[0], 1);
  assert.ok(!JSON.stringify(card).includes("Private answer"));
  const { attemptId } = await e.submit(card.cardId, card.seed, null);
  assert.ok(attemptId);
  assert.throws(() => e.db.tx(() => {
    e.updateDeck("Course", { config: { newPerDay: 1 } });
    e.rate(card.cardId, 3, { attemptId });
    e.rate(card.cardId, 3, { attemptId });
  }), { constructor: api.EtudeError, status: 409 });
  assert.deepEqual(e.queue({ deck: "Course" }), before);
  assert.equal(e.db.get("SELECT review_id FROM attempts WHERE id = ?", attemptId)!.review_id, null);
  assert.equal(e.undo(), null);
});

test("rating snapshots exclude joined fields and undo restores prior sibling burial and attempts", async (t) => {
  const { e } = await fixture(t);
  e.saveType({ id: "pair", name: "Pair", faces: ["first", "second"], fields: [{ name: "front", kind: "text" }],
    template: { html: "{{front}}" }, grader: { kind: "script", code: "return {score: 1}" } });
  const [id, sibling] = e.createItem({ id: "pair", type: "pair", deck: "Course", fields: { front: "Prompt" } }).cardIds;
  const until = new Date(Date.now() + 60_000);
  e.setBuried([sibling], until);
  const cards = () => e.db.all("SELECT * FROM cards WHERE item_id = 'pair' ORDER BY id");
  const before = cards();
  const { attemptId } = await e.submit(id, 1, "answer");
  const { reviewId } = e.rate(id, 3, { attemptId });
  const snapshot = JSON.parse(e.db.get("SELECT card_before FROM reviews WHERE id = ?", reviewId)!.card_before);
  assert.deepEqual(snapshot, { ...before[0], siblingBurial: {
    until: e.nextDayStart().toISOString(), previous: [{ face: "second", buried_until: until.toISOString() }],
  } });
  assert.throws(() => e.undo(reviewId + 1), { constructor: api.EtudeError, status: 409 });
  assert.deepEqual(e.undo(reviewId), { cardId: id, itemId: "pair" });
  assert.deepEqual(cards(), before);
  assert.equal(e.db.get("SELECT id FROM attempts WHERE id = ?", attemptId), undefined);
});

test("resumed sync replay matches full replay and ignores practice for both scheduler families", async (t) => {
  const { e, ids } = await fixture(t);
  e.updateDeck("Course::B", { config: { scheduler: "leitner" } });
  install(e.db);
  for (const id of [ids[0], ids[2]]) e.rate(id, 3);
  e.replaySyncedCards();
  const changes = new Map<number, [string, string]>();
  for (const id of [ids[0], ids[2]]) {
    const at = new Date(Date.now() + 86_400_000);
    const { reviewId } = e.rate(id, 4, { at });
    const row = e.db.get("SELECT ts, sync_id FROM reviews WHERE id = ?", reviewId)!;
    changes.set(id, [row.ts, row.sync_id]);
    e.rate(id, 1, { practice: true, at: new Date(at.getTime() + 1) });
  }
  const state = () => e.db.all("SELECT * FROM cards WHERE reps > 0 ORDER BY id");
  e.replaySyncedCards(changes);
  const resumed = state();
  assert.deepEqual(resumed.map((c) => [c.id, c.reps]), [[ids[0], 2], [ids[2], 2]]);
  e.replaySyncedCards();
  assert.deepEqual(state(), resumed);
});

test("bulk and direct deck reads preserve preset and local override precedence", async (t) => {
  const { e } = await fixture(t);
  e.savePreset({ id: "child", name: "Child", config: { newPerDay: 7 } });
  e.updateDeck("Course::A", { presetId: "child", config: { newPerDay: 3 } });
  const direct = e.deck("Course::A");
  assert.deepEqual([direct.presetBase.newPerDay, direct.inherited.newPerDay, direct.resolved.newPerDay], [2, 7, 3]);
  assert.deepEqual(e.withDeckRead(() => e.deck("Course::A")), direct);
  assert.equal(e.cardConfig("Course::B", "basic").newPerDay, 2);
});

test("profile edits preserve copies and removing the default restores the built-in selection", async (t) => {
  const { e } = await fixture(t);
  const initial = e.agentProfiles();
  const added = e.addAgentProfile({ name: "Tutor", personality: "Brief" }, { makeDefault: true });
  const copy = e.duplicateAgentProfile(added.id);
  e.editAgentProfile(added.id, { personality: "Detailed" });
  assert.deepEqual(e.agentProfile(copy.id), { ...added, id: copy.id, name: "Tutor copy" });
  assert.equal(e.agentProfile(added.id).personality, "Detailed");
  assert.deepEqual(e.removeAgentProfile(added.id), { removed: added.id, default: initial.default });
  e.removeAgentProfile(copy.id);
  assert.deepEqual(e.agentProfiles(), initial);
});

test("core and shared have no upward dependencies, including type imports and re-exports", () => {
  const root = new URL("../", import.meta.url);
  const files = globSync("src/{core,shared}/**/*.{ts,tsx,mts,cts,js,mjs,cjs}", { cwd: root });
  const domains = new Set(globSync("src/core/{engine-*,queue-source,review-replay}.ts", { cwd: root }));
  assert.ok(domains.size && files.length > domains.size);
  const violations: string[] = [];
  for (const name of files) {
    const file = new URL(name.replaceAll("\\", "/"), root);
    const { program, errors } = parseSync(name, readFileSync(file, "utf8"));
    assert.deepEqual(errors, [], name);
    function check(specifier: string | undefined) {
      if (!specifier) return;
      const target = new URL(specifier, file).href;
      if (!target.startsWith(root.href)) return;
      const path = target.slice(root.href.length);
      if (/^(src\/(cli|server|browser)|web|desktop)\//.test(path) ||
          (domains.has(name) && /^src\/core\/engine(?:\.[jt]s)?$/.test(path))) violations.push(name + " → " + specifier);
    }
    new Visitor({
      ImportDeclaration: (node) => check(node.source.value),
      ExportNamedDeclaration: (node) => check(node.source?.value),
      ExportAllDeclaration: (node) => check(node.source.value),
      TSImportType: (node) => check(node.source.value),
      TSExternalModuleReference: (node) => check(node.expression.value),
      ImportExpression(node) {
        if (node.source.type === "Literal" && typeof node.source.value === "string") check(node.source.value);
      },
      CallExpression(node) {
        const arg = node.arguments[0];
        if (node.callee.type === "Identifier" && node.callee.name === "require" && arg?.type === "Literal" && typeof arg.value === "string") check(arg.value);
      },
    }).visit(program);
  }
  assert.deepEqual(violations, []);
});

test("extracted domains own their types", () => {
  const core = new URL("../src/core/", import.meta.url);
  for (const name of ["engine-contracts", "engine-grading", "engine-queue", "engine-items", "engine-profiles", "engine-decks", "engine-config",
    "engine-types", "engine-faces", "engine-reviews", "engine-schedulers", "engine-search", "engine-ai-access", "queue-source", "review-replay"]) {
    const code = readFileSync(new URL(name + ".ts", core), "utf8");
    assert.doesNotMatch(code, /["']\.\/engine\.ts["']/, name);
    assert.doesNotMatch(JSON.stringify(parseSync(name + ".ts", code).program), /"type":"TSAnyKeyword"/, name);
  }
  assert.doesNotMatch(readFileSync(new URL("etudim.ts", core), "utf8"), /web\/src\//);
  assert.doesNotMatch(readFileSync(new URL("agent-command-adapter.ts", core), "utf8"), /\.\.\/cli\//);
});
