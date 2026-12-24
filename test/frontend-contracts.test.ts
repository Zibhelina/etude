import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { parseSync } from "vite";
import { AGENT_EFFORTS, type AgentEffort, type AiSettings } from "../src/core/ai.ts";
import { BRAIN_EFFORTS } from "../src/core/agent-profiles.ts";
import type { EngineSettingsWriter } from "../src/core/engine-contracts.ts";
import { Etude } from "../src/core/engine.ts";
import { DEFAULT_SETTINGS, type Settings } from "../src/core/engine-settings.ts";
import type * as Contract from "../src/core/settings-contract.ts";
import { settingsChanges } from "../web/src/components/settings-changes.ts";
import { draftOf, type AiSettings as FormAi, type SettingsDraft } from "../web/src/components/settings-model.ts";
import { syncFlow, syncStage, type SyncStatus } from "../web/src/components/sync/flow.ts";
import { clip, formatTimer, warmupLimit } from "../web/src/pages/study/session.ts";

const read = (path: string) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;

test("settings form, wire types and engine agree on every field and effort", () => {
  const matches: [
    Equal<Contract.AgentEffort, AgentEffort>,
    Equal<NonNullable<FormAi["agent"]>["effort"], AgentEffort | undefined>,
    Equal<Contract.AiSettings, AiSettings>,
    Equal<FormAi, Contract.AiSettings>,
    Equal<Contract.Settings, Settings>,
    Equal<SettingsDraft, Contract.SettingsDraft>,
  ] = [true, true, true, true, true, true];
  assert.ok(matches.every(Boolean));
  assert.deepEqual(BRAIN_EFFORTS, AGENT_EFFORTS);
  const draft = draftOf(DEFAULT_SETTINGS);
  assert.deepEqual(draft.ai, DEFAULT_SETTINGS.ai);
  assert.notEqual(draft.ai, DEFAULT_SETTINGS.ai);
  assert.doesNotMatch(read("web/src/components/settings-model.ts"), /interface (?:AiSettings|SettingsDraft|SettingsResponse|\w+Provider)\b/);
  const apiFiles = readdirSync(new URL("../web/src/lib/api/", import.meta.url), { recursive: true, encoding: "utf8" }).filter((file) => file.endsWith(".ts"));
  assert.ok(apiFiles.length > 0);
  for (const file of ["web/src/lib/api.ts", ...apiFiles.map((file) => `web/src/lib/api/${file}`)]) assert.doesNotMatch(read(file), /\b(?:call|jsonFetch)<any>/, file);
  const contract = parseSync("settings-contract.ts", read("src/core/settings-contract.ts"));
  assert.deepEqual(contract.errors, []);
  for (const dep of contract.module.staticImports) assert.ok(dep.entries.length && dep.entries.every((entry) => entry.isType));
});

test("partial settings groups match the engine writer and corrupt legacy settings remain editable", async (t) => {
  const samePatch: Equal<Contract.SettingsPatch, Parameters<EngineSettingsWriter["updateSettings"]>[0]> = true;
  const patch: Contract.SettingsPatch = { privacy: { usageStats: true } };
  assert.ok(samePatch && patch.privacy?.usageStats);
  const e = await Etude.open(":memory:");
  t.after(() => e.close());
  const defaults = e.settingsDefaults();
  const legacy = {
    ai: { language: 7, langauge: "bad", localUrl: 4, gradingEnabled: "yes", autoFeedback: "sometimes",
      agent: { model: 2 }, feedback: { kind: "chatgpt", model: 1 }, agents: [{}], decision: null },
    market: { url: 3, repo: "sample/decks" }, privacy: { usageStat: false, usageStats: "yes", errorReports: false },
    onboarding: { done: true, level: 5 },
    learningSteps: [2], newPerDay: "two", showCardTimer: "no", reviewsPerDay: 12,
  };
  e.db.setSetting("settings", legacy);
  const restored = e.settings();
  assert.deepEqual(e.db.setting("settings", null), legacy);
  assert.equal(restored.ai.feedback, null);
  assert.deepEqual(restored.ai.agents, []);
  assert.equal(restored.newPerDay, defaults.newPerDay);
  assert.equal(restored.reviewsPerDay, 12);
  assert.deepEqual(restored.learningSteps, defaults.learningSteps);
  assert.equal(restored.showCardTimer, defaults.showCardTimer);
  assert.equal(restored.ai.language, defaults.ai.language);
  assert.equal(restored.ai.gradingEnabled, defaults.ai.gradingEnabled);
  assert.equal(restored.ai.decision, null);
  assert.ok(!Object.hasOwn(restored.ai, "langauge"));
  assert.deepEqual(restored.market, { url: "", repo: "sample/decks" });
  assert.deepEqual(restored.privacy, { ...defaults.privacy, errorReports: false });
  assert.deepEqual(restored.onboarding, { ...defaults.onboarding, done: true });
  const draft = draftOf(restored);
  assert.deepEqual(settingsChanges(draft, { ...draft, newPerDay: 5 }).patch, { newPerDay: 5 });
});

interface SettingsClient {
  api: {
    settings(opts?: { fresh?: boolean }): Promise<Contract.SettingsResponse>;
    saveSettings(patch: Contract.SettingsPatch): Promise<Contract.Settings>;
    saveKey(name: string, value: string): Promise<{ name: string; set: boolean }>;
    chatgptStatus(): Promise<{ signedIn: boolean }>;
    chatgptCancel(): Promise<{ cancelled: boolean }>;
    telemetry(): Promise<unknown>;
  };
  peekSettings(): Contract.SettingsResponse | null;
  invalidateApiCache(...keys: string[]): void;
}

// Bundle both halves of the real client together, injecting only the HTTP and browser boundary.
async function client(respond: (method: string, path: string, body: unknown) => unknown, now = Date.now) {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/lib/api.ts", import.meta.url)),
    external: (id, importer) => !!importer && !/\/lib\/api\//.test(path.resolve(path.dirname(importer), id).replaceAll("\\", "/")),
  });
  const events: string[] = [];
  const deps = {
    translateApiError: String,
    jsonFetch: async (method: string, path: string, body: unknown) => {
      const data = await respond(method, path, body);
      return { res: { ok: !data || typeof data !== "object" || !("error" in data), status: 400 }, data };
    },
  };
  try {
    const { output } = await bundle.generate({ format: "cjs" });
    const exports = {};
    new Function("exports", "require", "window", "Date", output[0].code)(exports, () => deps, { dispatchEvent: (event: Event) => events.push(event.type) }, { now });
    return { ...exports as SettingsClient, events };
  } finally {
    await bundle.close();
  }
}

test("concurrent settings reads share a request, fresh reads supersede it, and invalidation detaches pending reads", async () => {
  const reads = Array.from({ length: 4 }, () => Promise.withResolvers<{ newPerDay: number }>());
  let index = 0;
  const { api, peekSettings, invalidateApiCache } = await client((method, path) => {
    assert.equal(method, "GET");
    assert.equal(path, "/api/settings");
    return reads[index++].promise;
  });
  assert.equal(peekSettings(), null);
  const old = api.settings();
  assert.equal(api.settings(), old);
  const fresh = api.settings({ fresh: true });
  reads[1].resolve({ newPerDay: 30 });
  assert.equal(await fresh, peekSettings());
  reads[0].resolve({ newPerDay: 1 });
  assert.equal((await old).newPerDay, 1);
  assert.equal((await api.settings()).newPerDay, 30);
  const pending = api.settings({ fresh: true });
  assert.equal(peekSettings()?.newPerDay, 30);
  invalidateApiCache();
  reads[2].resolve({ newPerDay: 8 });
  await pending;
  assert.equal(peekSettings(), null);
  reads[3].resolve({ newPerDay: 5 });
  assert.equal((await api.settings()).newPerDay, 5);
  assert.equal(index, 4);
});

test("expired settings retry after a failed read and keep the last snapshot available", async () => {
  let time = 0;
  let reads = 0;
  const { api, peekSettings } = await client(() => {
    if (++reads === 2) throw new Error("offline");
    return { newPerDay: reads };
  }, () => time);
  const first = await api.settings();
  time = 2499;
  assert.equal(await api.settings(), first);
  time = 2500;
  await assert.rejects(api.settings(), /offline/);
  assert.equal(peekSettings(), first);
  assert.equal((await api.settings()).newPerDay, 3);
});

test("only successful writes invalidate their own settings caches and announce changes", async () => {
  const paths: string[] = [];
  const { api, peekSettings, events } = await client((method, path, body) => {
    paths.push(method + " " + path);
    if (method === "PATCH") {
      if (paths.length === 3) return { error: { message: "invalid", code: "validation" } };
      assert.deepEqual(body, { ai: { agent: { model: null, effort: "low" } } });
    }
    return { newPerDay: 20 };
  });
  const original = await api.settings();
  await api.telemetry();
  await assert.rejects(api.saveSettings({ newPerDay: -1 }), { message: "invalid", code: "validation", status: 400 });
  assert.equal(peekSettings(), original);
  assert.deepEqual(events, []);
  await api.saveSettings({ ai: { agent: { model: null, effort: "low" } } });
  assert.equal(peekSettings(), null);
  assert.deepEqual(events, ["etude:ai-settings-changed"]);
  await api.telemetry();
  await api.settings();
  await api.chatgptStatus();
  await api.chatgptStatus();
  await api.chatgptCancel();
  await api.chatgptStatus();
  assert.ok(peekSettings());
  await api.saveKey("EXAMPLE_KEY", "");
  assert.equal(peekSettings(), null);
  assert.deepEqual(paths, [
    "GET /api/settings", "GET /api/telemetry", "PATCH /api/settings", "PATCH /api/settings",
    "GET /api/telemetry", "GET /api/settings", "GET /api/chatgpt/status", "POST /api/chatgpt/cancel",
    "GET /api/chatgpt/status", "POST /api/settings/key",
  ]);
});

test("warm-up counts distinct reviews, restores undo capacity, and bounds the timer and chat display", () => {
  const reviewed = new Set([1, 1, 2]);
  assert.equal(warmupLimit(1, reviewed), 0);
  reviewed.delete(1);
  assert.equal(warmupLimit(2, reviewed), 1);
  assert.equal(formatTimer(125), "2:05");
  assert.equal(clip("study", 5), "study");
  assert.equal(clip({ step: 2 }, 7), '{"step"…');
});

test("Sync keeps recovery ahead of reauthentication and waits for account status before choosing a plan", () => {
  const cloud: SyncStatus = {
    configured: true, bound: true, kind: "cloud", signedIn: true, unlocked: false, hasKeys: true,
    mode: "password", passwordOptional: false, lastSync: null, error: null, pending: 0, busy: false, progress: null,
  };
  const idle = { choosing: false, hasRecoveryKey: false, reauth: false, codeSent: false };
  assert.equal(syncStage(null, idle), "setup");
  assert.equal(syncStage(cloud, { ...idle, choosing: true }), "setup");
  assert.equal(syncStage(cloud, { ...idle, hasRecoveryKey: true, reauth: true, codeSent: true }), "recovery");
  assert.equal(syncStage(cloud, { ...idle, reauth: true }), "signin");
  assert.equal(syncStage(cloud, { ...idle, reauth: true, codeSent: true }), "code");
  assert.equal(syncStage({ ...cloud, kind: "folder", signedIn: false }, idle), "unlock");
  assert.equal(syncStage({ ...cloud, unlocked: true }, idle), "ready");
  assert.equal(syncFlow("unlock", { waitingForAccount: true, needsPlan: true }), "loading");
  assert.equal(syncFlow("unlock", { waitingForAccount: false, needsPlan: true }), "plan");
  assert.equal(syncFlow("unlock", { waitingForAccount: false, needsPlan: false }), "password");
  assert.equal(syncFlow("recovery", { waitingForAccount: true, needsPlan: true }), "recovery");
});

test("Linux CI runs the WASM suite and the Notebook and Ask browser journey", () => {
  const workflow = read(".github/workflows/ci.yml").replaceAll("\r\n", "\n");
  assert.match(workflow, /if: matrix\.os == 'ubuntu-latest'\n +run: npm run test:wasm\n/);
  assert.match(workflow, /- name: Browser journeys[^\n]*\n[\s\S]*?run: \|\n(?:          .*\n)*?          node test\/e2e\/notebook-ask\.ts\n/);
});

test("desktop TypeScript has no explicit any types, including nested generic arguments", () => {
  for (const file of readdirSync(new URL("../desktop/", import.meta.url)).filter((file) => file.endsWith(".ts"))) {
    const parsed = parseSync(file, read("desktop/" + file));
    assert.deepEqual(parsed.errors, [], file);
    assert.doesNotMatch(JSON.stringify(parsed.program), /"type":"TSAnyKeyword"/, file);
  }
});
