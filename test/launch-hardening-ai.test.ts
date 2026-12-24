import assert from "node:assert/strict";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { registerHooks } from "node:module";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import { transformSync } from "rolldown/experimental";
import { isLocalUrl, modelsUrlForChatUrl, normalizeChatCompletionsUrl } from "../src/core/ai-providers.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import {
  buildQuickApiAiSettings,
  buildQuickChatGptAiSettings,
  buildQuickEtudeAiSettings,
  buildQuickLocalAiSettings,
} from "../web/src/components/ai-quick-connect-model.ts";
import { settingsChanges } from "../web/src/components/settings-changes.ts";
import { draftOf, type AiSettings, type SettingsResponse } from "../web/src/components/settings-model.ts";
import { mergeCommittedAiIntoDraft, mergeSettingsDraft } from "../web/src/pages/settings/use-settings-draft.ts";

async function freshCollection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-lh-ai-"));
  const e = await Etude.open(join(home, "etude.db"), { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { e, home, app: createApp(e) };
}

async function startLocalServer(t: TestContext, handler: (req: IncomingMessage, body: string, res: ServerResponse) => void) {
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    handler(req, raw, res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise<void>((r) => server.close(() => r())));
  const port = (server.address() as AddressInfo).port;
  return { port, base: `http://127.0.0.1:${port}` };
}

// ---------------------------------------------------------------------------
// Fix 1: Fresh-install Quick AI Connect enables gradingEnabled + assistantEnabled
// ---------------------------------------------------------------------------

test("Fix 1: all Quick AI Connect builders enable both assistantEnabled and gradingEnabled on fresh installs", async (t) => {
  const { e } = await freshCollection(t);
  const fresh = e.settings();
  assert.equal(fresh.ai.assistantEnabled, false);
  assert.equal(fresh.ai.gradingEnabled, false);
  const defaults = e.settingsDefaults().ai;

  for (const provider of ["anthropic", "openai", "gemini", "openrouter"] as const) {
    const next = buildQuickApiAiSettings(provider, defaults, fresh.ai);
    assert.equal(next.assistantEnabled, true, `${provider} enables assistantEnabled`);
    assert.equal(next.gradingEnabled, true, `${provider} enables gradingEnabled`);
  }

  const etudeNext = buildQuickEtudeAiSettings(defaults, fresh.ai);
  assert.equal(etudeNext.assistantEnabled, true);
  assert.equal(etudeNext.gradingEnabled, true);
  assert.equal(etudeNext.feedback?.kind, "etude-cloud");

  const chatgptNext = buildQuickChatGptAiSettings(fresh.ai);
  assert.equal(chatgptNext.assistantEnabled, true);
  assert.equal(chatgptNext.gradingEnabled, true);
  assert.equal(chatgptNext.feedback?.kind, "chatgpt");

  const localNext = buildQuickLocalAiSettings("127.0.0.1:11434", "qwen3:8b", { ...fresh.ai, feedback: null, decision: null });
  assert.equal(localNext.assistantEnabled, true);
  assert.equal(localNext.gradingEnabled, true);
  assert.equal(localNext.localUrl, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(localNext.feedback?.kind, "openai-chat");
});

test("Fix 1: fresh-install zero-arg POST /api/ai/test succeeds after Quick AI Connect saves settings", async (t) => {
  const { e, app } = await freshCollection(t);
  const prevKey = process.env.ANTHROPIC_API_KEY;
  t.after(() => {
    if (prevKey === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevKey;
  });

  // Before Quick Connect, fresh install rejects zero-arg testAi with "AI grading is off".
  const beforeRes = await app.request("/api/ai/test", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(beforeRes.status, 200);
  const beforeJson = (await beforeRes.json()) as { verdictError?: string; feedbackError?: string };
  assert.match(String(beforeJson.verdictError), /AI grading is off/);
  assert.match(String(beforeJson.feedbackError), /AI grading is off/);

  const srv = await startLocalServer(t, (_req, raw, res) => {
    const parsed = JSON.parse(raw || "{}") as { system?: string };
    const text = parsed.system?.includes("Reply with JSON only")
      ? JSON.stringify({ verdict: "correct", score: 1, feedback: "Exact match." })
      : "Correct — HTTP stands for HyperText Transfer Protocol.";
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ id: "msg_1", model: "claude-sonnet-4-6", content: [{ type: "text", text }] }));
  });

  const keyRes = await app.request("/api/settings/key", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ name: "ANTHROPIC_API_KEY", value: "sk-ant-fresh-valid" }),
  });
  assert.equal(keyRes.status, 200);

  const quickAi = buildQuickApiAiSettings("anthropic", e.settingsDefaults().ai, e.settings().ai);
  const withMockUrl: AiSettings = {
    ...quickAi,
    feedback: quickAi.feedback?.kind === "anthropic" ? { ...quickAi.feedback, url: `${srv.base}/v1/messages` } : quickAi.feedback,
  };
  const saveRes = await app.request("/api/settings", {
    method: "PATCH",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ai: withMockUrl }),
  });
  assert.equal(saveRes.status, 200);
  assert.equal(e.settings().ai.gradingEnabled, true);
  assert.equal(e.settings().ai.assistantEnabled, true);

  const afterRes = await app.request("/api/ai/test", { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
  assert.equal(afterRes.status, 200);
  const afterJson = (await afterRes.json()) as {
    verdict?: { verdict: string };
    feedback?: { model: string };
    verdictError?: string;
    feedbackError?: string;
  };
  assert.equal(afterJson.verdictError, undefined);
  assert.equal(afterJson.feedbackError, undefined);
  assert.equal(afterJson.verdict?.verdict, "correct");
  assert.equal(afterJson.feedback?.model, "claude-sonnet-4-6");
});

// ---------------------------------------------------------------------------
// Fix 2: Candidate dry-run POST /api/ai/test (zero mutations, SSRF & consent guards)
// ---------------------------------------------------------------------------

test("Fix 2: candidate dry-run POST /api/ai/test verifies valid/invalid keys without mutating .env, process.env, or SQLite", async (t) => {
  const { e, home, app } = await freshCollection(t);
  const prevAnth = process.env.ANTHROPIC_API_KEY;
  delete process.env.ANTHROPIC_API_KEY;
  t.after(() => {
    if (prevAnth === undefined) delete process.env.ANTHROPIC_API_KEY;
    else process.env.ANTHROPIC_API_KEY = prevAnth;
  });

  const seenHeaders: IncomingMessage["headers"][] = [];
  const srv = await startLocalServer(t, (req, _raw, res) => {
    seenHeaders.push(req.headers);
    if (req.url === "/redirect") {
      res.writeHead(302, { Location: "http://169.254.169.254/latest/meta-data" });
      res.end();
      return;
    }
    if (req.url === "/v1/messages") {
      if (req.headers["x-api-key"] !== "sk-ant-good-key") {
        res.writeHead(401, { "Content-Type": "application/json" });
        // Echo the submitted key to prove error redaction strips secrets.
        res.end(JSON.stringify({ error: { message: `invalid key ${String(req.headers["x-api-key"])}` } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ model: "claude-sonnet-4-6", content: [{ type: "text", text: "Looks right." }] }));
      return;
    }
    if (req.url === "/v1/chat/completions") {
      if (req.headers.authorization && req.headers.authorization !== "Bearer sk-proj-good") {
        res.writeHead(401, { "Content-Type": "application/json" });
        res.end(JSON.stringify({ error: { message: "Incorrect API key provided" } }));
        return;
      }
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ model: "qwen3:8b", choices: [{ message: { content: "Exact match." } }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const postTest = (payload?: unknown) =>
    app.request("/api/ai/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: payload === undefined ? "" : JSON.stringify(payload),
    });

  const settingsBefore = structuredClone(e.settings());

  // 1. Invalid Anthropic key returns 401 feedbackError, redacts key, and leaves all state untouched.
  const badRes = await postTest({
    provider: "anthropic",
    apiKey: "sk-ant-invalid-secret",
    model: "claude-sonnet-4-6",
    baseUrl: `${srv.base}/v1/messages`,
  });
  assert.equal(badRes.status, 200);
  const badJson = (await badRes.json()) as { feedback?: unknown; feedbackError?: string };
  assert.equal(badJson.feedback, undefined);
  assert.match(String(badJson.feedbackError), /HTTP 401/);
  assert.doesNotMatch(String(badJson.feedbackError), /sk-ant-invalid-secret/, "candidate key must be redacted from error text");
  assert.equal(existsSync(join(home, ".env")), false, ".env must not be written on dry-run");
  assert.equal(process.env.ANTHROPIC_API_KEY, undefined, "process.env must not be mutated on dry-run");
  assert.deepEqual(e.settings(), settingsBefore, "SQLite settings must remain untouched");

  // 2. Valid Anthropic key succeeds even when saved gradingEnabled is still false, still without mutating state.
  const okAnth = await postTest({
    provider: "anthropic",
    apiKey: "sk-ant-good-key",
    model: "claude-sonnet-4-6",
    baseUrl: `${srv.base}/v1/messages`,
  });
  assert.equal(okAnth.status, 200);
  const okAnthJson = (await okAnth.json()) as { feedback?: { model: string; feedback: string }; feedbackError?: string };
  assert.equal(okAnthJson.feedbackError, undefined);
  assert.equal(okAnthJson.feedback?.model, "claude-sonnet-4-6");
  assert.equal(existsSync(join(home, ".env")), false);
  assert.equal(process.env.ANTHROPIC_API_KEY, undefined);
  assert.deepEqual(e.settings(), settingsBefore);

  // 3. Valid OpenAI candidate key and bare-loopback local candidate both work.
  const okOpenAi = await postTest({
    provider: "openai",
    apiKey: "sk-proj-good",
    model: "gpt-6-luna",
    baseUrl: `${srv.base}/v1/chat/completions`,
  });
  assert.equal(okOpenAi.status, 200);
  assert.ok(((await okOpenAi.json()) as { feedback?: unknown }).feedback);

  const okLocal = await postTest({
    provider: "local",
    model: "qwen3:8b",
    baseUrl: `127.0.0.1:${srv.port}`,
  });
  assert.equal(okLocal.status, 200);
  assert.equal(((await okLocal.json()) as { feedback?: { model: string } }).feedback?.model, "qwen3:8b");

  // 4. Redirects are never followed (prevents redirect-based SSRF).
  const redir = await postTest({
    provider: "anthropic",
    apiKey: "sk-ant-good-key",
    baseUrl: `${srv.base}/redirect`,
  });
  assert.equal(redir.status, 200);
  assert.match(String(((await redir.json()) as { feedbackError?: string }).feedbackError), /HTTP 302/);

  // 5. Backwards-compatible empty-body call still invokes zero-arg etude.testAi().
  const emptyRes = await postTest(undefined);
  assert.equal(emptyRes.status, 200);
  assert.match(String(((await emptyRes.json()) as { verdictError?: string }).verdictError), /AI grading is off/);
});

test("Fix 2: POST /api/ai/test enforces SSRF/local-URL guards, schema validation, and AI consent", async (t) => {
  const { e, app } = await freshCollection(t);
  const fetchCalls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: unknown) => {
    fetchCalls.push(String(url));
    return Response.json({ model: "claude-sonnet-4-6", content: [{ type: "text", text: "ok" }] });
  });

  const post = (payload: unknown) =>
    app.request("/api/ai/test", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(payload),
    });

  const badPayloads: unknown[] = [
    { provider: "unknown", apiKey: "sk-123" },
    { provider: "openai", apiKey: "sk-123", extra: true },
    { provider: "openai", apiKey: 123 },
    { provider: "openai", apiKey: "   " },
    { provider: "openai", apiKey: "sk-123\ninjected" },
    { provider: "openai", apiKey: "sk-123", baseUrl: "https://evil.example/v1/chat/completions" },
    { provider: "openai", apiKey: "sk-123", baseUrl: "http://api.openai.com/v1/chat/completions" },
    { provider: "openai", apiKey: "sk-123", baseUrl: "https://user:pass@api.openai.com/v1/chat/completions" },
    { provider: "anthropic", apiKey: "sk-ant-123", baseUrl: "http://169.254.169.254/latest/meta-data" },
    { provider: "anthropic", apiKey: "sk-ant-123", baseUrl: "file://127.0.0.1/etc/passwd" },
    { provider: "local", model: "qwen3:8b", baseUrl: "file://127.0.0.1/etc/passwd" },
    { provider: "local", model: "qwen3:8b", baseUrl: "http://169.254.169.254/latest/meta-data" },
    { provider: "local", model: "qwen3:8b", baseUrl: "https://example.com/v1/chat/completions" },
    { provider: "local", model: "qwen3:8b", baseUrl: "http://10.0.0.1:11434" },
    { provider: "local", model: "qwen3:8b" },
    { provider: "local", baseUrl: "http://127.0.0.1:11434" },
  ];
  for (const payload of badPayloads) {
    const res = await post(payload);
    assert.equal(res.status, 400, `expected 400 for ${JSON.stringify(payload)}`);
  }
  assert.deepEqual(fetchCalls, [], "rejected requests must never invoke fetch");

  // Consent enforcement when requireAiConsent is true.
  e.requireAiConsent = true;
  const blocked = await post({ provider: "anthropic", apiKey: "sk-ant-ok" });
  assert.equal(blocked.status, 200);
  assert.match(String(((await blocked.json()) as { feedbackError?: string }).feedbackError), /Anthropic/);
  assert.deepEqual(fetchCalls, [], "unconsented candidate must not invoke fetch");

  e.agreeToAi("api.anthropic.com");
  const allowed = await post({ provider: "anthropic", apiKey: "sk-ant-ok" });
  assert.equal(allowed.status, 200);
  assert.ok(((await allowed.json()) as { feedback?: unknown }).feedback);
  assert.deepEqual(fetchCalls, ["https://api.anthropic.com/v1/messages"]);
});

// ---------------------------------------------------------------------------
// Fix 3: Settings dirty-state / discard desync race
// ---------------------------------------------------------------------------

test("Fix 3: mergeCommittedAiIntoDraft keeps Settings clean after Quick Connect and preserves unrelated edits", () => {
  const baseSaved: SettingsResponse = {
    ...draftOf({
      dayStartHour: 4,
      learnAheadMinutes: 20,
      ai: {
        assistantEnabled: false,
        gradingEnabled: false,
        floatingAsk: false,
        decision: { kind: "openrouter-decisions", url: "https://openrouter.ai/api/alpha/decisions", model: "liquid/d1-ultra", apiKeyEnv: "OPENROUTER_API_KEY" },
        feedback: { kind: "openai-chat", url: "https://openrouter.ai/api/v1/chat/completions", model: "deepseek/deepseek-v4.1-flash-1017", apiKeyEnv: "OPENROUTER_API_KEY", vision: true },
        vision: null,
        autoFeedback: "ai-graded",
        language: "English",
      },
    }),
    reduceMotion: "system",
    theme: "midnight",
    themes: [],
    market: { url: "", repo: "" },
    typePrefs: {},
    onboarding: { done: true, level: "standard" },
    privacy: { errorReports: false, usageStats: false },
    fun: false,
    minimi: "",
    minimiFace: "hi",
    accent: null,
    avatar: null,
    banner: null,
    name: "",
    vim: false,
    sounds: true,
    holiday: "off",
    holidayDecor: "none",
    holidaySnow: false,
    agentProfiles: [],
    agentProfile: "minimi",
    hiddenAuthors: {},
    aiConsent: {},
    isFreshInstall: true,
    navigationPending: false,
    itemEditReady: false,
    feedbackReady: false,
    keyStatus: {},
    dbPath: "",
    mediaDir: "",
    version: "1.0.0",
    defaults: {} as SettingsResponse["defaults"],
  };

  // Case A: clean Settings -> Ollama Quick Connect -> immediately clean AND stays clean after async reload.
  const committedOllama = buildQuickLocalAiSettings("http://127.0.0.1:11434/v1/chat/completions", "qwen3:8b", baseSaved.ai);
  const nextSavedA: SettingsResponse = { ...baseSaved, ai: structuredClone(committedOllama) };
  const nextDraftA = mergeCommittedAiIntoDraft(baseSaved.ai, committedOllama, draftOf(baseSaved));
  assert.equal(settingsChanges(nextSavedA, nextDraftA).dirty, false, "dirty bar must not appear immediately after Ollama Quick Connect");
  const afterLoadA = mergeSettingsDraft(nextSavedA, draftOf(nextSavedA), nextDraftA);
  assert.equal(settingsChanges(nextSavedA, afterLoadA).dirty, false, "dirty bar must stay clean after reload settles");

  // Case B: unrelated unsaved Study edit stays dirty, while AI stays clean; Discard reverts Study only.
  const dirtyStudyDraft = { ...draftOf(baseSaved), newPerDay: 50 };
  const nextDraftB = mergeCommittedAiIntoDraft(baseSaved.ai, committedOllama, dirtyStudyDraft);
  const changesB = settingsChanges(nextSavedA, nextDraftB);
  assert.equal(changesB.dirty, true);
  assert.deepEqual(changesB.patch, { newPerDay: 50 }, "only Study edit should remain in patch");
  const discardedB = draftOf(nextSavedA);
  assert.equal(discardedB.newPerDay, 20);
  assert.equal(discardedB.ai.localUrl, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(discardedB.ai.gradingEnabled, true);

  // Case C: unrelated unsaved AI edit (language) is preserved when Quick Connect switches provider,
  // while Quick-Connect-owned fields (feedback, decision, assistantEnabled, gradingEnabled) update cleanly.
  const committedAnth = buildQuickApiAiSettings("anthropic", undefined, baseSaved.ai);
  const nextSavedC: SettingsResponse = { ...baseSaved, ai: structuredClone(committedAnth) };
  const dirtyAiDraft = { ...draftOf(baseSaved), ai: { ...baseSaved.ai, language: "Portuguese" } };
  const nextDraftC = mergeCommittedAiIntoDraft(baseSaved.ai, committedAnth, dirtyAiDraft);
  assert.equal(nextDraftC.ai.language, "Portuguese");
  assert.equal(nextDraftC.ai.feedback?.kind, "anthropic");
  assert.equal(nextDraftC.ai.gradingEnabled, true);
  assert.equal(nextDraftC.ai.assistantEnabled, true);
  const changesC = settingsChanges(nextSavedC, nextDraftC);
  assert.equal(changesC.dirty, true);
  assert.equal(changesC.patch.ai?.language, "Portuguese");
  assert.equal(changesC.patch.ai?.feedback?.kind, "anthropic");

  // Case D: invalid unsaved localUrl draft is overwritten cleanly when Ollama Quick Connect commits a valid localUrl.
  const badLocalDraft = { ...draftOf(baseSaved), ai: { ...baseSaved.ai, localUrl: "not-a-url" } };
  const nextDraftD = mergeCommittedAiIntoDraft(baseSaved.ai, committedOllama, badLocalDraft);
  assert.equal(nextDraftD.ai.localUrl, "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(settingsChanges(nextSavedA, nextDraftD).dirty, false);
});

// ---------------------------------------------------------------------------
// Fix 4: isLocalUrl protocol guard & scheme-less loopback normalization
// ---------------------------------------------------------------------------

test("Fix 4: isLocalUrl requires http(s) and bare loopback normalization works without breaking SSRF guards", async (t) => {
  // Non-http(s) schemes must be rejected even with loopback hostnames.
  for (const bad of [
    undefined,
    "",
    "file://127.0.0.1/etc/passwd",
    "file:///etc/passwd",
    "ftp://localhost:21/models",
    "ftp://127.0.0.1/v1/models",
    "javascript://localhost/%0aalert(1)",
    "data:text/plain,localhost",
    "http://127.evil.com/steal",
    "https://127.169.254.169.254.nip.io/v1/models",
    "http://127.999.0.1/v1/models",
    "http://127.0.0.1@evil.example/v1/models",
    "https://localhost.evil.example/v1/models",
    "http://169.254.169.254/latest/meta-data",
  ]) {
    assert.equal(isLocalUrl(bad), false, `isLocalUrl(${String(bad)}) must be false`);
  }

  for (const good of [
    "http://127.0.0.1:11434/v1/chat/completions",
    "https://localhost:8443/v1/chat/completions",
    "http://[::1]:11434/v1/models",
    "http://ollama.localhost:11434",
  ]) {
    assert.equal(isLocalUrl(good), true, `isLocalUrl(${good}) must be true`);
  }

  // Scheme-less loopback normalization.
  assert.equal(normalizeChatCompletionsUrl("127.0.0.1:11434"), "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(normalizeChatCompletionsUrl("127.0.0.1:11434/v1"), "http://127.0.0.1:11434/v1/chat/completions");
  assert.equal(normalizeChatCompletionsUrl("localhost:11434"), "http://localhost:11434/v1/chat/completions");
  assert.equal(normalizeChatCompletionsUrl("[::1]:11434"), "http://[::1]:11434/v1/chat/completions");
  assert.equal(normalizeChatCompletionsUrl("sub.localhost:1234"), "http://sub.localhost:1234/v1/chat/completions");
  assert.equal(modelsUrlForChatUrl("127.0.0.1:11434"), "http://127.0.0.1:11434/v1/models");
  assert.equal(modelsUrlForChatUrl("localhost:11434/v1/chat/completions"), "http://localhost:11434/v1/models");
  assert.equal(modelsUrlForChatUrl("[::1]:11434"), "http://[::1]:11434/v1/models");

  // Non-loopback or non-http(s) inputs must NOT be turned into local http:// URLs.
  for (const unsafe of [
    "file://127.0.0.1/etc/passwd",
    "ftp://localhost:21",
    "127.0.0.1@evil.example",
    "localhost.evil.example:11434",
    "127.999.0.1:11434",
    "//127.0.0.1:11434",
  ]) {
    assert.equal(isLocalUrl(normalizeChatCompletionsUrl(unsafe)), false, `normalize(${unsafe}) must stay non-local`);
    assert.equal(isLocalUrl(modelsUrlForChatUrl(unsafe)), false, `modelsUrl(${unsafe}) must stay non-local`);
  }

  // Live /api/ai/local/detect route checks.
  const srv = await startLocalServer(t, (req, _raw, res) => {
    if (req.url === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "llama3.2:latest" }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const { app } = await freshCollection(t);

  const fileRes = await app.request(`/api/ai/local/detect?url=${encodeURIComponent("file://127.0.0.1/etc/passwd")}`);
  assert.equal(fileRes.status, 400);
  const ftpRes = await app.request(`/api/ai/local/detect?url=${encodeURIComponent("ftp://localhost:21")}`);
  assert.equal(ftpRes.status, 400);
  const spoofDetectRes = await app.request(`/api/ai/local/detect?url=${encodeURIComponent("http://127.evil.com")}`);
  assert.equal(spoofDetectRes.status, 400);
  const spoofAnthRes = await app.request("/api/ai/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider: "anthropic", apiKey: "sk-ant-test", baseUrl: "http://127.evil.com/steal" }),
  });
  assert.equal(spoofAnthRes.status, 400);
  const spoofLocalRes = await app.request("/api/ai/test", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ provider: "local", model: "llama3", baseUrl: "http://127.evil.com" }),
  });
  assert.equal(spoofLocalRes.status, 400);

  const bareRes = await app.request(`/api/ai/local/detect?url=${encodeURIComponent(`127.0.0.1:${srv.port}`)}`);
  assert.equal(bareRes.status, 200);
  const bareJson = (await bareRes.json()) as { servers: { reachable: boolean; chatUrl: string; modelsUrl: string; models: string[] }[] };
  assert.equal(bareJson.servers[0].reachable, true);
  assert.equal(bareJson.servers[0].chatUrl, `http://127.0.0.1:${srv.port}/v1/chat/completions`);
  assert.equal(bareJson.servers[0].modelsUrl, `http://127.0.0.1:${srv.port}/v1/models`);
  assert.deepEqual(bareJson.servers[0].models, ["llama3.2:latest"]);
});

// ---------------------------------------------------------------------------
// End-to-end UI regression tests for AiQuickConnect (Fixes 1, 2, 3)
// ---------------------------------------------------------------------------

test("Fixes 1, 2 & 3 (UI): AiQuickConnect dry-run blocks bad keys without corrupting state, and Settings mode bases saves on saved.ai without dirtying", async (t) => {
  const dom = new JSDOM('<div id="root"></div>', { url: "https://example.org/settings" });
  const { window } = dom;
  const { document } = window;
  const prevGlobals = {
    window: globalThis.window,
    document: globalThis.document,
    IS_REACT_ACT_ENVIRONMENT: (globalThis as Record<string, unknown>).IS_REACT_ACT_ENVIRONMENT,
  };
  Object.assign(globalThis, { window, document, IS_REACT_ACT_ENVIRONMENT: true });
  for (const key of ["HTMLInputElement", "HTMLElement", "Element", "Node", "Event", "CustomEvent", "MutationObserver", "getComputedStyle"]) {
    Object.assign(globalThis, { [key]: (window as unknown as Record<string, unknown>)[key] });
  }

  const savedAiBase: AiSettings = {
    assistantEnabled: false,
    gradingEnabled: false,
    floatingAsk: false,
    decision: null,
    feedback: null,
    vision: null,
    autoFeedback: "wrong-or-partial",
    language: "English",
  };

  const calls = {
    testAi: [] as unknown[],
    saveKey: [] as [string, string][],
    saveSettings: [] as unknown[],
    setBrain: [] as unknown[],
    onChange: [] as unknown[],
    onApplied: [] as unknown[],
    onConnected: 0,
    aiEvents: [] as unknown[],
  };

  const { act, createElement } = await import("react");
  const { createRoot } = await import("react-dom/client");

  const uiFixture = {
    h: createElement,
    savedResponse: {
      ai: savedAiBase,
      keyStatus: {} as Record<string, boolean>,
      defaults: { ai: savedAiBase },
    },
    testReply: { feedbackError: "HTTP 401: invalid x-api-key" } as Record<string, unknown>,
    detectServers: [
      { id: "ollama", label: "Ollama", chatUrl: "http://127.0.0.1:11434/v1/chat/completions", modelsUrl: "http://127.0.0.1:11434/v1/models", reachable: true, models: ["qwen3:8b"] },
    ],
    api: {
      settings: async () => uiFixture.savedResponse,
      testAi: async (candidate?: unknown) => {
        calls.testAi.push(candidate);
        return uiFixture.testReply;
      },
      saveSettings: async (patch: { ai: AiSettings }) => {
        calls.saveSettings.push(patch);
        return { ai: patch.ai };
      },
      detectLocalAi: async () => ({ servers: uiFixture.detectServers }),
    },
    saveApiKey: async (name: string, value: string) => {
      calls.saveKey.push([name, value]);
    },
    profilesApi: {
      setBrain: async (id: string, brain: unknown) => {
        calls.setBrain.push([id, brain]);
      },
      connectLocal: async () => {},
    },
  };
  (globalThis as Record<string, unknown>).__etudeQuickConnectFixture = uiFixture;

  const stubs: Record<string, string> = {
    "sonner": "export const toast = { success: () => {}, error: () => {} }",
    "@/components/ai-consent": "export const useAiConsent = () => ({ confirm: (_p, fn) => fn(), dialog: null })",
    "@/components/local-agents": "export const useLocalAgents = () => ({ result: null, checking: false, recheck: () => {} })",
    "@/components/logo": "export const Logo = () => null",
    "@/components/settings-chatgpt": "export const useChatGptSignIn = () => ({ status: null, busy: null, waitingUrl: null, failure: null, remote: null, start: async () => {}, cancel: async () => {}, signOut: async () => {} })",
    "@/components/settings-account": "export const ACCOUNT_EVENT = 'account'",
    "@/components/ui/button": "const h = globalThis.__etudeQuickConnectFixture.h; export const Button = (p) => h('button', p)",
    "@/components/ui/input": "const h = globalThis.__etudeQuickConnectFixture.h; export const Input = (p) => h('input', p)",
    "@/components/ui/smooth-fold": "const h = globalThis.__etudeQuickConnectFixture.h; export const SmoothFold = ({ open, children }) => open ? h('div', null, children) : null",
    "@/lib/account": "export const account = { status: async () => ({ signedIn: false }) }",
    "@/lib/agent-profiles": "export const profilesApi = globalThis.__etudeQuickConnectFixture.profilesApi; export const useDefaultProfile = () => ({ id: 'minimi', available: false, brain: { kind: 'model', model: null } })",
    "@/lib/ai-settings-events": "export const AI_KEYS_EVENT = 'etude:ai-keys-changed'",
    "@/lib/api": "export const api = globalThis.__etudeQuickConnectFixture.api",
    "@/lib/device": "export const isPhone = () => false",
    "@/lib/i18n": "export const fmtFixed = (n) => String(n), fmtNumber = (n) => String(n), useI18n = () => ({ t: (k) => k })",
    "@/lib/native": "export const chatGptSignInHere = () => false, serverless = () => false, saveApiKey = (...a) => globalThis.__etudeQuickConnectFixture.saveApiKey(...a)",
    "@/lib/platform": "export const isNativeApp = () => false, canShowPurchases = () => true",
    "@/lib/router": "export const navigate = () => {}",
    "@/lib/storekit": "export const STOREKIT_EVENT = 'storekit'",
  };

  const hooks = registerHooks({
    resolve(id, context, next) {
      if (id.endsWith(".css")) return { shortCircuit: true, url: "data:text/javascript," };
      if (stubs[id]) return { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(stubs[id])}` };
      if (id.startsWith("@/components/settings-model")) {
        return { shortCircuit: true, url: new URL("../web/src/components/settings-model.ts", import.meta.url).href };
      }
      if (id.startsWith("./ai-quick-connect-")) {
        const name = id.endsWith("cards") ? "ai-quick-connect-cards.tsx" : "ai-quick-connect-model.ts";
        return { shortCircuit: true, url: new URL(`../web/src/components/${name}`, import.meta.url).href };
      }
      return next(id, context);
    },
    load(url, context, next) {
      if (!url.endsWith(".tsx")) return next(url, context);
      const out = transformSync(url, readFileSync(new URL(url), "utf8"), { lang: "tsx", jsx: { runtime: "automatic" } });
      return { shortCircuit: true, format: "module", source: out.code };
    },
  });

  const modPath = "../web/src/components/ai-quick-connect.tsx";
  const { AiQuickConnect } = await import(modPath);
  hooks.deregister();

  const root = createRoot(document.getElementById("root")!);

  const onAiEvent = (e: Event) => {
    calls.aiEvents.push((e as CustomEvent).detail);
  };
  window.addEventListener("etude:ai-settings-changed", onAiEvent);

  t.after(async () => {
    window.removeEventListener("etude:ai-settings-changed", onAiEvent);
    await act(async () => root.unmount());
    delete (globalThis as Record<string, unknown>).__etudeQuickConnectFixture;
    Object.assign(globalThis, prevGlobals);
  });

  const dirtyDraftAi: AiSettings = {
    ...savedAiBase,
    language: "Portuguese",
    localUrl: "not-a-valid-url",
  };

  await act(async () => {
    root.render(
      createElement(AiQuickConnect, {
        variant: "settings",
        ai: dirtyDraftAi,
        saved: uiFixture.savedResponse as unknown as SettingsResponse,
        onChange: (ai: AiSettings) => calls.onChange.push(ai),
        onApplied: (ai: AiSettings) => calls.onApplied.push(ai),
        onConnected: () => {
          calls.onConnected += 1;
        },
      }),
    );
  });

  // 1. Open Direct API Key card and submit an INVALID key.
  await act(async () => {
    document.querySelector<HTMLButtonElement>('[data-quick-action="api"]')!.click();
  });
  const input = document.querySelector<HTMLInputElement>("[data-quick-api-input]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, "sk-ant-bad-key");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await act(async () => {
    document.querySelector<HTMLButtonElement>("[data-quick-api-save]")!.click();
  });

  assert.equal(calls.testAi.length, 1);
  assert.deepEqual(calls.testAi[0], { provider: "anthropic", apiKey: "sk-ant-bad-key", model: "claude-sonnet-4-6" });
  assert.equal(calls.saveKey.length, 0, "invalid key must NOT be persisted to .env");
  assert.equal(calls.saveSettings.length, 0, "invalid key must NOT corrupt saved AI settings");
  assert.equal(calls.setBrain.length, 0, "invalid key must NOT change profile brain");
  assert.equal(calls.onConnected, 0, "invalid key must NOT fire onConnected");
  assert.equal(document.querySelector('[data-quick-card="api"] [data-status="connected"]'), null, "must NOT show fake green Connected badge");
  assert.match(document.querySelector('[data-quick-card="api"] .qc-feedback')!.textContent!, /HTTP 401/);
  assert.equal(document.querySelector<HTMLInputElement>("[data-quick-api-input]")!.value, "sk-ant-bad-key");

  // 2. Now submit a VALID key — dry-run passes, then persists using authoritative saved.ai (not dirtyDraftAi!).
  uiFixture.testReply = { feedback: { feedback: "Correct.", model: "claude-sonnet-4-6", ms: 250 } };
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value")!.set!.call(input, "sk-ant-good-key");
    input.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
  await act(async () => {
    document.querySelector<HTMLButtonElement>("[data-quick-api-save]")!.click();
  });

  assert.equal(calls.testAi.length, 2);
  assert.deepEqual(calls.saveKey, [["ANTHROPIC_API_KEY", "sk-ant-good-key"]]);
  assert.equal(calls.saveSettings.length, 1);
  const savedPatch = calls.saveSettings[0] as { ai: AiSettings };
  assert.equal(savedPatch.ai.assistantEnabled, true);
  assert.equal(savedPatch.ai.gradingEnabled, true);
  assert.equal(savedPatch.ai.language, "English", "must base Quick Connect on saved.ai, NOT dirty draft.ai");
  assert.equal(savedPatch.ai.localUrl, undefined, "must NOT save invalid dirty draft localUrl");
  assert.equal(calls.onChange.length, 0, "settings variant must NOT call dirty-only onChange");
  assert.equal(calls.onApplied.length, 1, "onApplied receives committed AI settings");
  assert.equal(calls.aiEvents.length, 1, "dispatches etude:ai-settings-changed with committed AI payload");
  assert.equal((calls.aiEvents[0] as { ai: AiSettings }).ai.gradingEnabled, true);
  assert.equal(calls.onConnected, 1);
  assert.ok(document.querySelector('[data-quick-card="api"] [data-status="connected"]'), "valid key shows Connected badge");
});
