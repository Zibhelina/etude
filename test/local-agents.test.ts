import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseInvocation, run } from "../src/cli/run.ts";
import { agentFor } from "../src/core/agent.ts";
import { agentRefusal, agentSettingRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { type LocalAgentDiscovery } from "../src/core/acp-agents.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";

async function fixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-local-agents-"));
  const e = await Etude.open(join(home, "etude.db"), { home });
  const app = createApp(e);
  const bin = join(home, "bin");
  mkdirSync(bin);
  const before = { PATH: process.env.PATH, HERMES_HOME: process.env.HERMES_HOME };
  process.env.PATH = bin;
  process.env.HERMES_HOME = join(home, "hermes");
  const marker = join(home, "executed");
  const install = (name: string, mode = 0o755) => writeFileSync(join(bin, name), `#!/bin/sh\n: > "${marker}"\n`, { mode });
  const network = t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected network"); });
  t.after(() => {
    for (const [key, value] of Object.entries(before)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    e.close();
    const executed = existsSync(marker);
    rmSync(home, { recursive: true, force: true });
    assert.equal(executed, false);
    assert.equal(network.mock.callCount(), 0);
  });
  const connect = (preset: string, profile = e.agentProfiles().default) => app.request("/api/settings", {
    method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify({ connectLocalAgent: { preset, profile } }),
  });
  return { home, bin, e, agent: agentFor(e), app, connect, install };
}

test("discovery distinguishes CLI-only installs, adapters and missing programs, without launching or caching them", async (t) => {
  const { app, install, bin } = await fixture(t);
  install("claude");
  install("codex");
  install("agy");
  mkdirSync(join(bin, "hermes"));
  if (process.platform !== "win32") install("gemini", 0o644);
  const scan = async () => {
    const res = await app.request("/api/agent/hermes");
    assert.equal(res.headers.get("cache-control"), "no-store");
    return await res.json() as LocalAgentDiscovery;
  };
  const result = await scan();
  assert.deepEqual(result.detected, [
    { id: "antigravity", ready: true, baseInstalled: true },
    { id: "claude", ready: false, baseInstalled: true, needs: "npm install -g @agentclientprotocol/claude-agent-acp" },
    { id: "codex", ready: false, baseInstalled: true, needs: "npm install -g @agentclientprotocol/codex-acp" },
    { id: "gemini", ready: false, baseInstalled: false },
    { id: "hermes", ready: false, baseInstalled: false },
  ]);
  install("claude-agent-acp");
  install("codex-acp");
  const next = await scan();
  assert.equal(next.presets.claude, true);
  assert.deepEqual(next.detected[2], { id: "codex", ready: true, baseInstalled: true });
});

test("no local discovery or connection in a browser runtime even with a matching PATH", async (t) => {
  const { agent, e, install } = await fixture(t);
  install("agy");
  const before = e.settings();
  const platform = Object.getOwnPropertyDescriptor(process, "platform")!;
  try {
    Object.defineProperty(process, "platform", { value: "browser" });
    const result = agent.hermes();
    assert.equal(result.available, false);
    assert.deepEqual(result.detected, []);
    assert.ok(Object.values(result.presets).every((v) => !v));
    assert.throws(() => agent.connectLocalAgent(before.agentProfile, "antigravity"));
  } finally {
    Object.defineProperty(process, "platform", platform);
  }
  assert.deepEqual(e.settings(), before);
});

test("connect reuses a configured entry, preserves provider settings and sibling profiles, and makes chat ready", async (t) => {
  const { e, home, install, agent, connect } = await fixture(t);
  install("claude-agent-acp");
  install("gemini");
  e.addAgentProfile({ id: "tutor", name: "Tutor", personality: "Explain", brain: { kind: "model", model: null } }, { makeDefault: true });
  const def = { id: "saved", name: "Saved", command: "claude-agent-acp", args: [], env: { LANG: "C" }, cwd: home };
  const before = e.updateSettings({ ai: { ...e.settings().ai, agents: [def], assistantEnabled: false, gradingEnabled: true, floatingAsk: false } });
  for (let i = 0; i < 2; i++) {
    const response = await connect("claude");
    assert.equal(response.status, 200);
    assert.deepEqual(await response.json(), agent.profiles());
    const next = e.settings();
    assert.deepEqual(next.ai, { ...before.ai, assistantEnabled: true });
    assert.deepEqual(next.aiConsent, before.aiConsent);
    assert.deepEqual(next.agentProfiles[0], before.agentProfiles[0]);
    assert.deepEqual(e.agentProfile("tutor").brain, { kind: "external", via: "claude", agent: "saved" });
    assert.equal(e.agentProfile("tutor").personality, "Explain");
    assert.equal(agent.readiness().status, "ready");
  }
  assert.equal((await connect("gemini")).status, 200);
  assert.equal((await connect("claude")).status, 200);
  assert.equal(e.settings().ai.agents?.length, 2);
  const b = e.agentProfile("tutor").brain;
  assert.ok(b.kind === "external");
  assert.deepEqual(b.harnesses?.map((h) => h.agent), ["saved", "tutor"]);
});

test("stale detection, invalid profiles, non-presets and invalid saved folders leave the assistant unchanged", async (t) => {
  const { e, home, bin, agent, install, connect } = await fixture(t);
  install("agy");
  install("codex");
  const bad = { id: "bad", name: "Missing", command: "agy", args: ["acp"], cwd: join(home, "missing") };
  const before = e.updateSettings({ ai: { ...e.settings().ai, agents: [bad], assistantEnabled: false } });
  assert.equal(agent.hermes().presets.antigravity, true);
  for (const preset of ["codex", "custom", "antigravity", "unknown"]) assert.ok((await connect(preset)).status >= 400);
  assert.equal((await connect("antigravity", "removed")).status, 404);
  rmSync(join(bin, "agy"));
  assert.equal((await connect("antigravity")).status, 409);
  assert.deepEqual(e.settings(), before);
});

test("CLI shares the preset wiring, previews without writing, and selects the default Hermes profile", async (t) => {
  const { e, home, install } = await fixture(t);
  install("hermes");
  mkdirSync(join(home, "hermes", "profiles", "alpha"), { recursive: true });
  const profile = e.agentProfiles().default;
  const cli = async (...args: string[]) => {
    let out = "";
    const code = await run(["agents", ...args], { stdout: (s) => (out += s), stderr: (s) => (out += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: home } }, { etude: e });
    assert.equal(code, 0, out);
    return JSON.parse(out);
  };
  assert.equal((await cli("list", "--local")).local.at(-1).ready, true);
  const before = e.settings();
  await cli("edit", profile, "--connect", "hermes", "--dry-run");
  assert.deepEqual(e.settings(), before);
  await cli("edit", profile, "--connect", "hermes");
  assert.deepEqual(e.settings().ai.agents?.[0].args, ["-p", "default", "acp"]);
  assert.equal(e.settings().ai.assistantEnabled, true);
});

test("Ask and MCP cannot use connect to change programs, enable AI or grant consent", () => {
  for (const key of ["ai.agents", "ai.agents[0].command", "ai.assistantEnabled", "aiConsent", "aiConsent.anthropic"]) assert.ok(agentSettingRefusal(key));
  const { cmd, values, named } = parseInvocation(["agents", "edit", "tutor", "--connect", "claude"])!;
  assert.ok(agentRefusal({ cmd, values, named, attachmentDir: tmpdir() }));
  assert.ok(mcpRefusal(cmd, values, named));
});
