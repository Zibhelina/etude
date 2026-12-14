import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { applySettingsPatch, DEFAULT_SETTINGS, KNOWN_SETTINGS_KEYS } from "../src/core/engine-settings.ts";
import { run } from "../src/cli/run.ts";
import { Etude, EtudeError, type Settings } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";

async function fixture(t: TestContext, legacy = false) {
  const home = mkdtempSync(join(tmpdir(), "etude-parity-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  if (legacy) e.db.run("DELETE FROM meta WHERE key = 'fresh_install'");
  e.db.setSetting("settings", {
    theme: "removed", sounds: false, fun: false, dayStartHour: 6,
    privacy: { errorReports: false, usageStats: true },
    ai: { decision: null, language: "sample", assistantEnabled: false, feedback: { kind: "chatgpt", model: "sample" } },
    aiConsent: { chatgpt: "2026-01-01" }, market: { repo: "sample/decks" },
    typePrefs: { demo: { level: 2, hint: true } },
  });
  return e;
}

async function cli(etude: Etude, args: string[]) {
  let out = "", err = "";
  const code = await run(["settings", ...args], {
    stdout: (s) => { out += s; }, stderr: (s) => { err += s; },
    stdin: () => "", isTTY: false, env: {},
  }, { etude });
  return { code, out, err };
}

interface Scenario {
  args: string[];
  patch: (s: Settings, defaults: Settings) => Partial<Settings>;
  legacy?: boolean;
  selectedCustom?: boolean;
  failure?: { status: number; message: string };
}

const scenarios: Scenario[] = [
  { args: ["set", "sounds=false"], patch: () => ({ sounds: false }) },
  { args: ["set", "sounds=true"], patch: () => ({ sounds: true }) },
  { args: ["unset", "sounds"], patch: () => ({ sounds: true }) },
  {
    args: ["set", "ai.feedback.model=updated", "ai.decision.model=sample", "privacy.usageStats=false", "learningSteps=2m 15m"],
    patch: (s, d) => ({
      ai: { ...s.ai, feedback: { ...s.ai.feedback!, model: "updated" }, decision: { ...d.ai.decision!, model: "sample" } },
      privacy: { ...s.privacy, usageStats: false }, learningSteps: ["2m", "15m"],
    }),
  },
  {
    args: ["unset", "ai.language", "privacy.errorReports", "dayStartHour", "typePrefs.demo.hint"],
    patch: (s, d) => ({
      ai: { ...s.ai, language: d.ai.language }, privacy: d.privacy,
      dayStartHour: d.dayStartHour, typePrefs: { demo: { level: 2 } },
    }),
  },
  { args: ["unset", "fun", "ai.assistantEnabled"], legacy: true, patch: (s) => ({ fun: true, ai: { ...s.ai, assistantEnabled: true } }) },
  { args: ["unset", "ai", "theme"], patch: (_, d) => ({ ai: d.ai, theme: d.theme }) },
  {
    args: ["set", "theme=missing", "dayStartHour=24", "sounds=true"],
    patch: () => ({ theme: "missing", dayStartHour: 24, sounds: true }),
    failure: { status: 400, message: "dayStartHour must be a whole hour from 0 to 23" },
  },
  { args: ["set", "theme=removed"], patch: () => ({ theme: "removed" }), failure: { status: 404, message: 'unknown theme "removed"' } },
  { args: ["unset", "themes"], patch: () => ({ themes: [] }) },
  { args: ["unset", "themes"], selectedCustom: true, patch: () => ({ themes: [] }), failure: { status: 404, message: 'unknown theme "removed"' } },
];

for (const { args, patch, failure, legacy, selectedCustom } of scenarios) {
  test(`settings parity with a ${selectedCustom ? "selected custom" : "stale"} theme: ${args.join(" ")}`, async (t) => {
    const engine = await fixture(t, legacy);
    const api = await fixture(t, legacy);
    const command = await fixture(t, legacy);
    if (selectedCustom) {
      for (const e of [engine, api, command]) e.db.setSetting("settings", { theme: "removed", themes: [{ id: "removed" }] });
    }
    const before = engine.db.setting("settings", null);
    const input = patch(engine.settings(), engine.settingsDefaults());
    const response = await createApp(api).request("/api/settings", {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(input),
    });
    const updates = t.mock.method(command, "updateSettings");
    const { code, out, err } = await cli(command, args);
    if (failure) {
      assert.throws(() => engine.updateSettings(input), { constructor: EtudeError, ...failure });
      assert.equal(response.status, failure.status);
      assert.deepEqual(await response.json(), { error: failure.message });
      assert.equal(code, failure.status === 404 ? 3 : 4);
      assert.equal(out, "");
      assert.deepEqual(JSON.parse(err), { error: failure.message, code: failure.status === 404 ? "not_found" : "validation" });
      assert.deepEqual(engine.db.setting("settings", null), before);
    } else {
      const expected = engine.updateSettings(input);
      assert.equal(response.status, 200);
      assert.deepEqual(await response.json(), expected);
      assert.equal(code, 0, err);
      const result = JSON.parse(out);
      assert.deepEqual(result.settings, expected);
      if (args[0] === "unset") assert.deepEqual(result.reset, args.slice(1));
      else assert.deepEqual(Object.keys(result.changed), args.slice(1).map((pair) => pair.split("=")[0]));
    }
    assert.equal(updates.mock.callCount(), 1);
    assert.deepEqual(updates.mock.calls[0].arguments[0], input);
    for (const e of [api, command]) assert.deepEqual(e.db.setting("settings", null), engine.db.setting("settings", null));
  });
}

test("an unknown setting stops the entire CLI edit before saving", async (t) => {
  const e = await fixture(t);
  const updates = t.mock.method(e, "updateSettings");
  const set = await cli(e, ["set", "sounds=true", "missing.value=1"]);
  assert.equal(set.code, 4);
  assert.match(JSON.parse(set.err).error, /^unknown setting "missing"/);
  const unset = await cli(e, ["unset", "sounds", "typePrefs.demo.missing"]);
  assert.equal(unset.code, 3);
  assert.deepEqual(JSON.parse(unset.err), { error: 'no setting "typePrefs.demo.missing"', code: "not_found" });
  assert.equal(updates.mock.callCount(), 0);
  assert.equal(e.settings().sounds, false);
});

test("settings dry runs return the proposed changes and roll back set and unset", async (t) => {
  const e = await fixture(t);
  const before = e.db.setting("settings", null);
  const set = await cli(e, ["set", "sounds=true", "ai.feedback.model=updated", "--dry-run"]);
  assert.equal(set.code, 0, set.err);
  const preview = JSON.parse(set.out);
  assert.equal(preview.dryRun, true);
  assert.deepEqual(preview.changed, { sounds: { from: false, to: true }, "ai.feedback.model": { from: "sample", to: "updated" } });
  assert.equal(preview.settings.ai.feedback.model, "updated");
  assert.deepEqual(e.db.setting("settings", null), before);
  const unset = await cli(e, ["unset", "sounds", "--dry-run"]);
  assert.equal(unset.code, 0, unset.err);
  assert.deepEqual(JSON.parse(unset.out), { dryRun: true, reset: ["sounds"], settings: { ...e.settings(), sounds: true } });
  assert.deepEqual(e.db.setting("settings", null), before);
});

test("the writable settings contract matches the engine defaults", () => {
  assert.deepEqual(KNOWN_SETTINGS_KEYS, new Set(Object.keys(DEFAULT_SETTINGS)));
});

test("unknown top-level writes fail consistently even when a legacy collection contains that key", async (t) => {
  const e = await fixture(t);
  const before = { sounds: true, soundz: true };
  e.db.setSetting("settings", before);
  const current = e.settings();
  assert.equal(current.sounds, true);
  const patch = { sounds: false, soundz: false };
  const response = await createApp(e).request("/api/settings", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch),
  });
  assert.equal(response.status, 400);
  const { error } = await response.json();
  assert.match(error, /^unknown setting "soundz"/);
  assert.throws(() => applySettingsPatch(current, patch), { constructor: EtudeError, status: 400, message: error });
  assert.throws(() => e.updateSettings(patch), { constructor: EtudeError, status: 400, message: error });
  const result = await cli(e, ["set", "sounds=false", "soundz=false"]);
  assert.equal(result.code, 4);
  assert.deepEqual(JSON.parse(result.err), { code: "validation", error });
  assert.deepEqual(e.db.setting("settings", null), before);
});

test("commit hooks run after the outer transaction, even when an earlier hook fails", async (t) => {
  const { db } = await fixture(t);
  const effects: string[] = [];
  db.afterCommit(() => effects.push("immediate"));
  assert.throws(() => db.tx(() => {
    db.tx(() => db.afterCommit(() => effects.push("discard")));
    throw new Error("cancel");
  }), /cancel/);
  assert.throws(() => db.tx(() => {
    db.setSetting("marker", true);
    db.afterCommit(() => { throw new Error("failed effect"); });
    db.tx(() => db.afterCommit(() => {
      assert.equal(db.sql.isTransaction, false);
      db.tx(() => db.afterCommit(() => effects.push("nested")));
    }));
    assert.deepEqual(effects, ["immediate"]);
  }), AggregateError);
  assert.equal(db.setting("marker", false), true);
  assert.deepEqual(effects, ["immediate", "nested"]);
});

test("legacy appearance errors never prevent HTTP or CLI privacy opt-out", async (t) => {
  const api = await fixture(t, true);
  const command = await fixture(t, true);
  const app = createApp(api);
  for (const invalid of [
    { sounds: "no" }, { sounds: "yes" }, { fun: "nope" }, { accent: "neon" }, { reduceMotion: 9 },
    { minimiFace: "bogus" }, { avatar: { kind: "char", id: "missing" } },
    { avatar: { kind: "char", id: { toString: null } } }, { agentProfiles: [{ id: { toString: null } }] },
    { banner: { kind: "preset", id: "missing" } }, { themes: 3 },
  ]) {
    const stored = { ...invalid, dayStartHour: 7, privacy: { errorReports: false, usageStats: true } };
    for (const e of [api, command]) {
      e.db.setSetting("settings", stored);
      assert.ok(e.listThemes().some((theme) => theme.selected));
      assert.deepEqual(e.db.setting("settings", null), stored);
    }
    const response = await app.request("/api/settings", {
      method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ privacy: { usageStats: false } }),
    });
    const result = await cli(command, ["set", "privacy.usageStats=false"]);
    assert.equal(response.status, 200, JSON.stringify(invalid));
    assert.equal(result.code, 0, result.err);
    assert.deepEqual(await response.json(), JSON.parse(result.out).settings);
    for (const e of [api, command]) {
      const saved = e.settings();
      assert.deepEqual(saved.privacy, { errorReports: false, usageStats: false });
      assert.equal(saved.dayStartHour, 7);
      for (const key of Object.keys(invalid) as (keyof Settings)[]) assert.deepEqual(saved[key], e.settingsDefaults()[key]);
    }
  }
});

test("rollback-only savepoints discard nested writes and hooks on success and failure", async (t) => {
  const { db } = await fixture(t);
  const effects: string[] = [];
  const preview = () => db.dryRunTx(() => {
    db.tx(() => {
      db.setSetting("preview", 1);
      db.afterCommit(() => effects.push("discard"));
    });
    assert.throws(() => db.dryRunTx(() => {
      db.setSetting("preview", 2);
      db.afterCommit(() => effects.push("discard nested"));
      throw new Error("preview failed");
    }), /preview failed/);
    return db.setting("preview", 0);
  });
  assert.equal(preview(), 1);
  assert.equal(db.sql.isTransaction, false);
  db.tx(() => {
    db.afterCommit(() => effects.push("before"));
    assert.equal(preview(), 1);
    assert.equal(db.setting("preview", 0), 0);
    db.afterCommit(() => effects.push("after"));
    assert.deepEqual(effects, []);
  });
  assert.deepEqual(effects, ["before", "after"]);
});
