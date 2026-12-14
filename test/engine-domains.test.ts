import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseSync } from "vite";
import { DEFAULT_SETTINGS, Etude, EtudeError, itemTitle, plainLabel, type Settings } from "../src/core/engine.ts";
import { applySettingsPatch, restoreSettings, settingsForStorage } from "../src/core/engine-settings.ts";
import type { CardTypeDef } from "../src/core/model.ts";
import { BUILTIN_THEMES, DEFAULT_THEME } from "../src/core/themes.ts";

async function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-engine-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return e;
}

test("engine, feedback, telemetry and market have no runtime import cycle", () => {
  const graph = new Map<string, string[]>();
  for (const name of ["engine", "feedback", "telemetry", "market"]) {
    const file = `./${name}.ts`;
    const source = readFileSync(new URL(`../src/core/${file}`, import.meta.url), "utf8");
    const parsed = parseSync(file, source);
    assert.deepEqual(parsed.errors, []);
    graph.set(file, parsed.module.staticImports
      .filter(({ entries }) => !entries.length || entries.some((entry) => !entry.isType))
      .map(({ moduleRequest }) => moduleRequest.value));
  }
  function visit(file: string, path: string[]) {
    assert.ok(!path.includes(file), [...path, file].join(" → "));
    for (const dep of graph.get(file) ?? []) if (graph.has(dep)) visit(dep, [...path, file]);
  }
  for (const file of graph.keys()) visit(file, []);
});

test("canonical settings and built-in themes are deeply frozen", () => {
  function check(value: unknown) {
    if (!value || typeof value !== "object") return;
    assert.ok(Object.isFrozen(value));
    for (const child of Object.values(value)) check(child);
  }
  check(DEFAULT_SETTINGS);
  check(BUILTIN_THEMES);
  assert.throws(() => DEFAULT_SETTINGS.learningSteps.push("1d"), TypeError);
  assert.throws(() => { BUILTIN_THEMES[0].vars["--primary"] = "changed"; }, TypeError);
});

test("mutable settings snapshots cannot change later reads or another collection's defaults", async (t) => {
  const a = await collection(t);
  const expected = structuredClone(a.settings());
  const defaults = structuredClone(a.settingsDefaults());
  for (const s of [a.settingsDefaults(), a.settings()]) {
    s.themes.push({ id: "ocean", name: "Ocean", scheme: "dark", vars: {} });
    s.ai.feedback!.model = "changed";
    s.ai.decision!.model = "changed";
    s.ai.agent!.model = "local:changed";
    s.ai.agents!.push({ id: "sample", name: "Sample", command: "sample", args: [] });
    s.privacy.usageStats = false;
    s.learningSteps.push("2d");
    s.relearningSteps.push("3d");
    s.market.repo = "sample/decks";
    s.onboarding.done = true;
    s.typePrefs.demo = { enabled: true };
    const brain = s.agentProfiles[0].brain;
    assert.equal(brain.kind, "model");
    brain.model = "local:changed";
  }
  const saved = a.updateSettings({ sounds: false });
  saved.ai.feedback!.model = "again";
  const b = await collection(t);
  assert.deepEqual(b.settingsDefaults(), defaults);
  assert.deepEqual(b.settings(), expected);
  assert.deepEqual(a.settings(), { ...expected, sounds: false });
});

test("restored, updated and stored settings own their nested values", () => {
  const defaults = structuredClone(DEFAULT_SETTINGS);
  const raw = { typePrefs: { demo: { colors: ["blue"] } } };
  const cur = restoreSettings(defaults, raw);
  cur.ai.feedback!.model = "changed";
  cur.typePrefs.demo.colors = [];
  assert.deepEqual(defaults, DEFAULT_SETTINGS);
  assert.deepEqual(raw.typePrefs.demo.colors, ["blue"]);
  const patch = { learningSteps: ["2m"], ai: { ...cur.ai, assistantEnabled: true, gradingEnabled: false, floatingAsk: false } };
  const next = applySettingsPatch(cur, patch);
  const stored = settingsForStorage(next);
  next.learningSteps.push("5m");
  next.ai.feedback!.model = "updated";
  next.typePrefs.demo.colors = ["red"];
  assert.deepEqual(patch.learningSteps, ["2m"]);
  assert.equal(patch.ai.feedback!.model, "changed");
  assert.deepEqual(cur.typePrefs.demo.colors, []);
  assert.deepEqual(stored.learningSteps, ["2m"]);
  assert.equal(stored.ai.feedback!.model, "changed");
});

test("current and listed themes own their variables and system pair, including fallback", async (t) => {
  const a = await collection(t);
  const expected = structuredClone(a.listThemes());
  const list = a.listThemes();
  list.find((theme) => theme.id === "system")!.vars["--primary"] = "changed";
  assert.notEqual(list.find((theme) => theme.id === "snow")!.vars["--primary"], "changed");
  list.find((theme) => theme.id === "system")!.pair!.dark = "snow";
  a.currentTheme().vars["--primary"] = "changed";
  a.db.setSetting("settings", { theme: "removed" });
  a.currentTheme().vars["--background"] = "changed";
  a.updateSettings({ sounds: false });
  const b = await collection(t);
  assert.deepEqual(b.listThemes(), expected);
  assert.deepEqual(a.currentTheme(), b.currentTheme());
  a.selectTheme(DEFAULT_THEME);
  const { theme } = a.saveTheme({ id: "ocean" });
  a.selectTheme(theme.id).vars["--primary"] = "changed";
  a.listThemes().find((item) => item.selected)!.vars["--primary"] = "changed";
  assert.deepEqual(a.currentTheme(), theme);
});

test("reading partial settings repairs legacy values in memory without rewriting the row", async (t) => {
  const e = await collection(t);
  const stored = {
    dayStartHour: 24, learnAheadMinutes: 0, market: { repo: "sample/decks" },
    minimi: "Use examples", agentProfiles: [{}], agentProfile: "missing",
    ai: { agent: { model: "local:sample", effort: "low" } },
  };
  e.db.setSetting("settings", stored);
  const s = e.settings();
  assert.equal(s.dayStartHour, DEFAULT_SETTINGS.dayStartHour);
  assert.equal(s.learnAheadMinutes, 0);
  assert.deepEqual(s.market, { url: "", repo: "sample/decks" });
  assert.equal(s.agentProfile, "minimi");
  assert.equal(s.agentProfiles[0].personality, stored.minimi);
  assert.deepEqual(s.agentProfiles[0].brain, { kind: "model", ...stored.ai.agent });
  assert.equal(s.ai.assistantEnabled, false);
  assert.notStrictEqual(s.learningSteps, DEFAULT_SETTINGS.learningSteps);
  assert.deepEqual(s.learningSteps, DEFAULT_SETTINGS.learningSteps);
  assert.deepEqual(e.db.setting("settings", null), stored);
});

test("legacy settings recover each invalid field independently while patches remain strict", async (t) => {
  const e = await collection(t);
  const invalid = {
    sounds: "no", fun: "nope", vim: 0, holidaySnow: 1, burySiblings: null, buryReviewSiblings: 0,
    newCardsIgnoreReviewLimit: 1, audioAutoplay: "on", showButtonIntervals: 2, showRemainingCount: "off",
    showCardTimer: 1, spaceAnswersCard: [], audioInterruptOnAnswer: {}, minimalReviewChrome: "false",
    accent: "neon", reduceMotion: 9, minimiFace: "bogus", holiday: "yes", holidayDecor: 1,
    newOrder: "x", reviewOrder: "x", newMix: "x", leechAction: "x", name: "x".repeat(41), minimi: "x".repeat(2001),
    theme: "missing", agentProfile: "unknown", avatar: { kind: "char", id: "missing" }, banner: { kind: "preset", id: "missing" },
    themes: 3, agentProfiles: [null], learningSteps: [1], relearningSteps: {}, hiddenAuthors: [], typePrefs: "bad",
    dayStartHour: -1, learnAheadMinutes: 1441, newPerDay: 0.5, reviewsPerDay: -1, desiredRetention: 2,
    leechThreshold: -1, maxAnswerSeconds: 0.5,
  };
  const stored = { ...invalid, market: { repo: "example/decks" }, ai: { language: "example" } };
  e.db.setSetting("settings", stored);
  const restored = e.settings();
  const defaults = e.settingsDefaults();
  for (const key of Object.keys(invalid) as (keyof typeof invalid)[]) {
    assert.deepEqual(restored[key], defaults[key], key);
    assert.throws(() => applySettingsPatch(defaults, { [key]: invalid[key] }), EtudeError, key);
  }
  assert.equal(restored.market.repo, stored.market.repo);
  assert.equal(restored.ai.language, stored.ai.language);
  assert.deepEqual(e.db.setting("settings", null), stored);
  assert.doesNotThrow(() => e.updateSettings({ privacy: { usageStats: false } }));
});

test("legacy collections keep valid entries beside malformed ones", async (t) => {
  const e = await collection(t);
  const profile = { ...e.settings().agentProfiles[0], id: "sample", name: "Sample" };
  const stored = {
    themes: [null, { id: "ocean" }, { id: "ocean" }, { id: DEFAULT_THEME }], theme: "ocean",
    agentProfiles: [null, profile, profile], agentProfile: "sample",
    hiddenAuthors: { Example: "today", bad: 5 }, typePrefs: { demo: { hint: true }, bad: [] },
    aiConsent: { chatgpt: "today", bad: 1 }, name: "  Test   User  ", accent: " #ABCDEF ",
  };
  e.db.setSetting("settings", stored);
  assert.deepEqual(e.listThemes().filter((t) => t.selected).map((t) => t.id), ["ocean"]);
  const s = e.settings();
  assert.deepEqual(s.themes.map((t) => t.id), ["ocean"]);
  assert.deepEqual(s.agentProfiles.map((p) => p.id), ["minimi", "sample"]);
  assert.equal(s.agentProfile, "sample");
  assert.deepEqual(s.hiddenAuthors, { Example: "today" });
  assert.deepEqual(s.typePrefs, { demo: { hint: true } });
  assert.deepEqual(s.aiConsent, { chatgpt: "today" });
  assert.equal(s.name, "Test User");
  assert.equal(s.accent, "#abcdef");
  assert.deepEqual(e.db.setting("settings", null), stored);
  assert.doesNotThrow(() => e.updateSettings({ sounds: false }));
});

test("a settings write separates the built-in personality from synced profiles and validates before writing", async (t) => {
  const e = await collection(t);
  const profile = { ...e.settings().agentProfiles[0], personality: "Profile edit" };
  const next = e.updateSettings({ agentProfiles: [profile], minimi: "Explicit edit", accent: "  #ABCDEF " });
  assert.equal(next.agentProfiles[0].personality, "Explicit edit");
  assert.equal(next.accent, "#abcdef");
  const stored = e.db.setting<Partial<Settings>>("settings", {});
  assert.equal(stored.minimi, "Explicit edit");
  assert.ok(stored.agentProfiles && !("personality" in stored.agentProfiles[0]));
  assert.throws(() => e.updateSettings({ dayStartHour: 0, aiConsent: { "not a host": "now" } }), { constructor: EtudeError, status: 400 });
  assert.deepEqual(e.db.setting("settings", null), stored);
  assert.equal(e.updateSettings({ agentProfiles: [profile] }).minimi, "Profile edit");
});

test("theme changes join the caller's transaction and cannot orphan a selection", async (t) => {
  const e = await collection(t);
  const original = e.saveTheme({ id: "ocean", name: "Ocean" }).theme;
  e.selectTheme(original.id);
  assert.throws(() => e.db.tx(() => {
    assert.equal(e.saveTheme({ ...original, name: "Revised" }).created, false);
    assert.equal(e.currentTheme().name, "Revised");
    e.updateSettings({ themes: [] });
  }), { constructor: EtudeError, status: 404, message: 'unknown theme "ocean"' });
  assert.deepEqual(e.currentTheme(), original);
  assert.throws(() => e.saveTheme(original, { create: true }), { constructor: EtudeError, status: 409 });
  assert.deepEqual(e.deleteTheme(original.id), { deleted: original.id, selected: DEFAULT_THEME });
});

test("built-in themes are read in isolation and protected before loading settings", async (t) => {
  const e = await collection(t);
  const reads = t.mock.method(e, "settings");
  const builtin = e.theme(DEFAULT_THEME);
  builtin.vars["--primary"] = "changed";
  assert.notEqual(e.theme(DEFAULT_THEME).vars["--primary"], "changed");
  assert.throws(() => e.saveTheme({ id: DEFAULT_THEME }), { constructor: EtudeError, status: 409 });
  assert.throws(() => e.deleteTheme(DEFAULT_THEME), { constructor: EtudeError, status: 409 });
  assert.equal(reads.mock.callCount(), 0);
});

test("a stale theme selection falls back in memory until the next settings write", async (t) => {
  const e = await collection(t);
  e.db.setSetting("settings", { theme: "removed", themes: [] });
  assert.equal(e.currentTheme().id, DEFAULT_THEME);
  assert.equal(e.settings().theme, DEFAULT_THEME);
  assert.deepEqual(e.db.setting("settings", null), { theme: "removed", themes: [] });
  assert.equal(e.updateSettings({ sounds: false }).theme, DEFAULT_THEME);
  assert.equal(e.db.setting<Settings>("settings", DEFAULT_SETTINGS).theme, DEFAULT_THEME);
  assert.throws(() => e.selectTheme("removed"), { constructor: EtudeError, status: 404 });
});

const card: CardTypeDef = {
  id: "example", name: "Example", titleField: "answer",
  fields: [
    { name: "mode", kind: "text", default: "short" },
    { name: "answer", kind: "text", private: true, required: true },
    { name: "prompt", kind: "markdown" },
  ],
  template: { html: "{{prompt}}" },
  grader: { kind: "script", code: 'return { retry: "CAFÉ, cafe, cafeteria, C++ and $&" };' },
};

test("a private title is only used on request; a setting never becomes a study label", () => {
  const fields = { mode: "short", answer: "Private", prompt: "**Power** $x^2 + \\alpha_1$ {{word::hint}}" };
  assert.equal(plainLabel(fields.prompt), "Power x² + α₁ [word]");
  assert.equal(itemTitle(card, fields, false), "Power x² + α₁ [word]");
  assert.equal(itemTitle(card, fields, true), "Private");
  assert.equal(itemTitle(card, { ...fields, prompt: "" }, false), "");
});

test("preview validates retry fields and conceals whole terms before formatting a literal hint", async (t) => {
  const e = await collection(t);
  const fields = { answer: "café" };
  const prepare = 'return { retry: { conceal: [fields.answer, " C++ "], format: "Try: {hint}" } };';
  const result = await e.previewType({ ...card, prepare }, fields, { answer: "guess" });
  assert.deepEqual(result.errors, []);
  assert.equal(result.grade?.retry?.hint, "Try: …, …, cafeteria, … and $&");
  const invalid = await e.previewType({ ...card, prepare: 'return { retry: { hintField: "answer" } };' }, fields);
  assert.deepEqual(invalid.errors, ["example/prepare: retry hintField must name an optional text field"]);
});
