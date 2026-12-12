import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { run } from "../src/cli/run.ts";
import { runningAgents } from "../src/core/acp.ts";
import { agentFor } from "../src/core/agent.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";

async function setup(t: TestContext, requireAiConsent = false) {
  const home = mkdtempSync(join(tmpdir(), "etude-readiness-"));
  const e = await Etude.open(join(home, "etude.db"), { home, requireAiConsent });
  const fetch = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected network request"); });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
    assert.equal(fetch.mock.callCount(), 0);
  });
  const app = createApp(e);
  const cli = async (...args: string[]) => {
    let out = "", err = "";
    const exit = await run(["agent", ...args], { stdout: (s) => (out += s), stderr: (s) => (err += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: home } }, { etude: e });
    return { exit, data: JSON.parse(out || err) };
  };
  return { e, a: agentFor(e), app, cli };
}

const localUrl = "http://127.0.0.1:12345/v1/chat/completions";
const external = { id: "test-agent", name: "Test", command: process.execPath, args: [join(import.meta.dirname, "fixtures", "fake-acp-agent.mjs")] };

test("readiness checks the selected model, not unrelated providers, without probing or leaking settings", async (t) => {
  const { e, a, app, cli } = await setup(t, true);
  assert.deepEqual(a.readiness(), { status: "off" });
  const apiKeyEnv = "ETUDE_TEST_READINESS_KEY";
  const feedback = { kind: "openai-chat" as const, model: "example", url: "https://example.test/v1/chat/completions", apiKeyEnv };
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, feedback, localUrl, agents: [external] } });
  assert.equal(a.configured(), false);
  assert.equal(a.readiness().status, "unconfigured");
  process.env[apiKeyEnv] = "fixture";
  t.after(() => { delete process.env[apiKeyEnv]; });
  assert.deepEqual(a.readiness(), { status: "unavailable", reason: "ai_consent" });
  e.agreeToAi("example.test");
  assert.deepEqual(a.readiness(), { status: "ready" });
  e.withdrawAiConsent("example.test");
  assert.equal(a.readiness().reason, "ai_consent");
  const conv = a.createConversation();
  e.addAgentProfile({ id: "offline", name: "Offline", brain: { kind: "model", model: "local:example" } }, { makeDefault: true });
  assert.deepEqual(a.readiness(), { status: "ready" });
  assert.equal(a.readiness(conv.id, "offline").reason, "ai_consent");
  assert.equal(a.readiness(null, "minimi").reason, "ai_consent");
  assert.equal(a.readiness(null, "missing").status, "unavailable");
  const res = await app.request(`/api/agent/readiness?conversation=${conv.id}&model=local%3Aexample`);
  assert.equal(res.headers.get("cache-control"), "no-store");
  assert.deepEqual(await res.json(), { status: "ready" });
  assert.deepEqual(await cli("readiness", "-c", conv.id, "-m", "local:example"), { exit: 0, data: { status: "ready" } });
  assert.deepEqual(await (await app.request("/api/agent/readiness?model=invalid-private-value")).json(), { status: "error", reason: "configuration" });
  assert.deepEqual(a.conversation(conv.id).messages, []);
});

test("readiness checks the selected ACP harness on this device without starting it", async (t) => {
  const { e, a, app } = await setup(t);
  const missing = { id: "missing", name: "Missing", command: "etude-nonexistent-acp-test", args: [] };
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, agents: [external, missing] } });
  e.addAgentProfile({ id: "coach", name: "Coach", brain: { kind: "external", agent: missing.id } });
  e.setAgentHarnesses("coach", [{ agent: missing.id, name: missing.name }, { agent: external.id, name: external.name }]);
  const conv = a.createConversation(null, "coach");
  assert.equal(a.readiness(conv.id).status, "unavailable");
  assert.deepEqual(await (await app.request(`/api/agent/readiness?profile=coach&harness=${external.id}`)).json(), { status: "ready" });
  assert.equal(a.readiness(conv.id, null, null, external.id).status, "ready");
  assert.equal(a.conversationMeta(conv.id).model, "agent:missing");
  e.updateSettings({ ai: { ...e.settings().ai, agents: [] } });
  assert.equal(a.readiness(conv.id).status, "unavailable");
  e.removeAgentProfile("coach");
  assert.deepEqual(a.readiness(conv.id), { status: "unavailable", reason: "profile" });
  assert.equal(runningAgents().length, 0);
});

test("off blocks turns, provider discovery, audio and warm-ups before side effects but leaves history readable", async (t) => {
  const { e, a, app, cli } = await setup(t);
  const feedback = { kind: "openai-chat" as const, model: "example", url: localUrl };
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, gradingEnabled: true, feedback, agents: [external] } });
  e.addAgentProfile({ id: "coach", name: "Coach", brain: { kind: "external", agent: external.id } });
  const chat = a.createConversation();
  const acp = a.createConversation(null, "coach");
  assert.equal(a.readiness(chat.id).status, "ready");
  assert.equal(a.readiness(acp.id).status, "ready");
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: false } });
  assert.deepEqual(a.readiness(acp.id), { status: "off" });
  assert.equal(a.askProvider(), null);
  assert.equal(a.configured(), false);
  assert.deepEqual(await a.models(true), { configured: false, default: null, groups: [] });
  assert.equal(await a.retitle(chat.id, feedback, [{ role: "user", content: "hi" }]), null);
  const off = { code: "assistant_off", status: 409 };
  for (const conv of [chat, acp]) await assert.rejects(a.send(conv.id, { text: "hello" }), off);
  await assert.rejects(a.controls(null, "coach", true), off);
  await assert.rejects(a.refreshControls(acp.id), off);
  await assert.rejects(a.setControl(acp.id, "model", "example"), off);
  await assert.rejects(a.steer("turn", "hello"), off);
  for (const path of ["controls?profile=coach&warm=1", "stt/models", "tts/models", "local-progress"]) {
    const res = await app.request(`/api/agent/${path}`);
    assert.equal(res.status, 409, path);
    assert.equal((await res.json()).code, "assistant_off");
  }
  for (const path of [`conversations/${chat.id}/messages`, `conversations/${acp.id}/messages?async=1`, `conversations/${chat.id}/btw`, "controls/refresh", "stt/transcribe", "tts/speak"]) {
    const res = await app.request(`/api/agent/${path}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "hello", data: "AAAA" }) });
    assert.equal(res.status, 409, path);
    assert.equal((await res.json()).code, "assistant_off");
  }
  const ask = await cli("ask", "hello");
  assert.equal(ask.exit, 5);
  assert.equal(ask.data.details.code, "assistant_off");
  assert.equal(a.listConversations().length, 2);
  assert.deepEqual((await (await app.request(`/api/agent/conversations/${chat.id}`)).json()).messages, []);
  assert.equal(runningAgents().length, 0);
});
