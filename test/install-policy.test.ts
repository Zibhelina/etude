import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Etude } from "../src/core/engine.ts";
import { agentFor } from "../src/core/agent.ts";
import { agentSettingRefusal, agentsSettingRefusal } from "../src/core/agent-guard.ts";
import { openSql } from "../src/core/sql.ts";
import { buildHomeSummary } from "../src/core/home.ts";

function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "install-policy-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const path = join(home, "collection.db");
  return { path, open: () => Etude.open(path, { home }) };
}

test("creation stamps the local policy once; changing one capability never grants another", async (t) => {
  const { open } = collection(t);
  const e = await open();
  try {
    assert.equal(e.db.isFreshInstall, true);
    assert.equal(e.aiConsentStatus().providers.some((p) => p.ready), false);
    const { ai, fun } = e.settings();
    assert.deepEqual([ai.assistantEnabled, ai.gradingEnabled, ai.floatingAsk, fun], [false, false, false, false]);
    assert.throws(() => e.updateSettings({ ai: { ...ai, gradingEnabled: 1 as any } }), /true or false/);
    e.updateSettings({ ai: { ...ai, gradingEnabled: true, feedback: { kind: "openai-chat", url: "http://localhost:1234/v1/chat/completions", model: "local" } } });
    assert.equal(e.gradingReady(e.settings().ai.feedback), true);
    assert.equal(agentFor(e).readiness().status, "off");
  } finally { e.close(); }
  const reopened = await open();
  try {
    assert.equal(reopened.db.isFreshInstall, true);
    assert.equal(reopened.settings().ai.gradingEnabled, true);
    assert.equal(reopened.settings().ai.feedback?.model, "local");
    assert.equal(reopened.settings().ai.floatingAsk, false);
  } finally { reopened.close(); }
});

test("an existing schema without a version or any content must never receive install defaults", async (t) => {
  const { open, path } = collection(t);
  const sql = await openSql(path);
  sql.exec("CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)");
  sql.prepare("INSERT INTO settings VALUES ('settings', ?)").run(JSON.stringify({ ai: { feedback: { kind: "openai-chat", model: "local", url: "http://localhost:1234/v1/chat/completions" } } }));
  sql.close();
  const e = await open();
  try {
    assert.equal(e.db.isFreshInstall, false);
    assert.equal(e.db.navigationPending, false);
    assert.equal(e.db.claimNavigationDefaults(), false);
    assert.equal(buildHomeSummary(e).isFreshInstall, false);
    const { ai, fun } = e.settings();
    assert.deepEqual([ai.assistantEnabled, ai.gradingEnabled, ai.floatingAsk, fun], [true, true, true, true]);
    assert.equal(agentFor(e).readiness().status, "ready");
    e.updateSettings({ ai: { ...ai, assistantEnabled: false } });
    assert.equal(e.settings().ai.feedback?.model, "local");
    assert.equal(e.gradingReady(ai.feedback), true);
  } finally { e.close(); }
});

test("Ask and MCP cannot grant consent or set capability switches", () => {
  for (const key of ["ai.assistantEnabled", "ai.gradingEnabled", "ai.floatingAsk", "aiConsent", "aiConsent.provider", "ai"]) {
    assert.ok(agentSettingRefusal(key), key);
    assert.ok(agentsSettingRefusal(key), key);
  }
});

test("Home distinguishes writable empties from watch, archived, suspended and future content", async (t) => {
  const { open } = collection(t);
  const e = await open();
  const summary = () => buildHomeSummary(e, { now: new Date("2026-01-01T12:00:00Z") });
  try {
    const fresh = summary();
    assert.equal(fresh.isFreshInstall, true);
    assert.deepEqual([fresh.hasStudyCards, fresh.hasNotes, fresh.hasCalendarEvents], [false, false, false]);
    assert.deepEqual(fresh.writableEmptyDecks, { count: 0, soleName: null });
    for (const deck of ["Watch", "Archive", "New"]) e.ensureDeck(deck);
    e.updateDeck("Watch", { config: { mode: "watch" } });
    e.updateDeck("Archive", { archived: true });
    e.upsertItem({ id: "example.watch", type: "basic", deck: "Watch", fields: { front: "Q", back: "A" } });
    assert.equal(summary().hasStudyCards, false);
    assert.deepEqual(summary().writableEmptyDecks, { count: 1, soleName: "New" });
    e.ensureDeck("Second");
    assert.deepEqual(summary().writableEmptyDecks, { count: 2, soleName: null });
    e.upsertItem({ id: "example.study", type: "basic", deck: "New::Sub", fields: { front: "Q", back: "A" } });
    e.setSuspended(e.item("example.study").cards.map((c) => c.id), true);
    e.notes.create({ title: "A page" });
    e.calendar.createEvent({ calendarId: e.calendar.listCalendars()[0].id, startAt: "2026-06-01", allDay: true, title: "Future plan" });
    const populated = summary();
    assert.deepEqual([populated.hasStudyCards, populated.hasNotes, populated.hasCalendarEvents], [true, true, true]);
    assert.deepEqual(populated.writableEmptyDecks, { count: 1, soleName: "Second" });
    e.setArchived(["example.study"], true);
    assert.equal(summary().hasStudyCards, false);
  } finally { e.close(); }
});
