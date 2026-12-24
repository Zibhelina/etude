import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { LocalAgentDiscovery } from "../src/core/acp-agents.ts";
import type { AiSettings } from "../src/core/settings-contract.ts";
import {
  buildQuickApiAiSettings,
  buildQuickEtudeAiSettings,
  buildQuickLocalAiSettings,
  deriveApiQuickState,
  deriveChatGptQuickState,
  deriveEtudeQuickState,
  deriveLocalAgentItems,
  deriveLocalModelQuickState,
  formatQuickTestSummary,
  guessApiProviderFromKey,
  QUICK_API_PROVIDERS,
  QUICK_LOCAL_PRESETS,
  shouldAutoExpandCustomProfiles,
} from "../web/src/components/ai-quick-connect-model.ts";

const baseAi: AiSettings = {
  assistantEnabled: false,
  gradingEnabled: false,
  floatingAsk: false,
  decision: null,
  feedback: null,
  vision: null,
  autoFeedback: "wrong-or-partial",
  language: "English",
};

describe("Quick AI Connect state helpers", () => {
  it("derives detected local agents sorted with connected first, then ready, then adapter-needed", () => {
    const discovery: LocalAgentDiscovery = {
      available: true,
      installed: true,
      profiles: ["default"],
      presets: { hermes: true, antigravity: true, claude: false, codex: true, gemini: false },
      detected: [
        { id: "antigravity", ready: true, baseInstalled: true },
        { id: "claude", ready: false, baseInstalled: true, needs: "npm install -g @agentclientprotocol/claude-agent-acp" },
        { id: "codex", ready: true, baseInstalled: true },
        { id: "gemini", ready: false, baseInstalled: false },
        { id: "hermes", ready: true, baseInstalled: true },
      ],
    };

    const items = deriveLocalAgentItems(discovery, "hermes", true);
    assert.deepEqual(
      items.map((x) => [x.id, x.status]),
      [
        ["hermes", "connected"],
        ["codex", "detected"],
        ["antigravity", "detected"],
        ["claude", "needs_adapter"],
      ],
    );
    assert.equal(items[3].needs, "npm install -g @agentclientprotocol/claude-agent-acp");

    // When assistant is disabled, active via is still shown as detected rather than connected.
    const disabled = deriveLocalAgentItems(discovery, "hermes", false);
    assert.equal(disabled.find((x) => x.id === "hermes")?.status, "detected");
    assert.deepEqual(deriveLocalAgentItems(null, null, true), []);
  });

  it("derives Etude AI status across signed-out, signed-in inactive, and active states", () => {
    assert.deepEqual(deriveEtudeQuickState(null, baseAi), {
      status: "setup",
      signedIn: false,
      active: false,
      email: null,
      creditsRemaining: null,
    });

    const signedIn = deriveEtudeQuickState(
      {
        signedIn: true,
        email: "learner@example.org",
        ai: { wallet: { plan: "pro", totalRemaining: 5000 } },
      },
      baseAi,
    );
    assert.equal(signedIn.status, "detected");
    assert.equal(signedIn.creditsRemaining, 5000);

    const active = deriveEtudeQuickState(
      { signedIn: true, email: "learner@example.org" },
      { ...baseAi, assistantEnabled: true, feedback: { kind: "etude-cloud" } },
    );
    assert.equal(active.status, "connected");
    assert.equal(active.active, true);
  });

  it("derives ChatGPT OAuth status cleanly for enabled plan, missing plan, and reauth", () => {
    assert.equal(deriveChatGptQuickState(null).status, "setup");
    assert.equal(
      deriveChatGptQuickState({ signedIn: true, email: "user@example.org", plan: "enabled", needsReauth: false }).status,
      "connected",
    );
    const disabledPlan = deriveChatGptQuickState({ signedIn: true, email: "user@example.org", plan: "disabled", needsReauth: false });
    assert.equal(disabledPlan.status, "setup");
    assert.equal(disabledPlan.signedIn, true);
    const expired = deriveChatGptQuickState({ signedIn: false, email: null, plan: "none", needsReauth: true });
    assert.equal(expired.needsReauth, true);
    assert.equal(expired.status, "setup");
  });

  it("derives Direct API key status and guesses provider from pasted key prefixes", () => {
    assert.equal(QUICK_API_PROVIDERS.length, 4);
    assert.equal(deriveApiQuickState({}).status, "setup");
    const connected = deriveApiQuickState({ ANTHROPIC_API_KEY: true, GEMINI_API_KEY: true });
    assert.equal(connected.status, "connected");
    assert.deepEqual(connected.connectedIds, ["anthropic", "gemini"]);
    assert.equal(connected.firstConnected, "anthropic");

    assert.equal(guessApiProviderFromKey("sk-ant-api03-abc"), "anthropic");
    assert.equal(guessApiProviderFromKey("sk-or-v1-abc"), "openrouter");
    assert.equal(guessApiProviderFromKey("AIzaSyTestKey"), "gemini");
    assert.equal(guessApiProviderFromKey("sk-proj-xyz"), "openai");
    assert.equal(guessApiProviderFromKey("   "), null);
    assert.equal(guessApiProviderFromKey("random-token"), null);
  });

  it("derives Local Models status for Ollama and LM Studio probes and saved URLs", () => {
    assert.deepEqual(
      QUICK_LOCAL_PRESETS.map((p) => p.id),
      ["ollama", "lmstudio"],
    );
    const empty = deriveLocalModelQuickState(baseAi, null);
    assert.equal(empty.status, "setup");
    assert.equal(empty.activePresetId, "ollama");

    const detected = deriveLocalModelQuickState(baseAi, [
      { id: "ollama", label: "Ollama", chatUrl: "http://127.0.0.1:11434/v1/chat/completions", modelsUrl: "http://127.0.0.1:11434/v1/models", reachable: false, models: [] },
      { id: "lmstudio", label: "LM Studio", chatUrl: "http://127.0.0.1:1234/v1/chat/completions", modelsUrl: "http://127.0.0.1:1234/v1/models", reachable: true, models: ["qwen3:8b", "llama3.2"] },
    ]);
    assert.equal(detected.status, "detected");
    assert.equal(detected.activePresetId, "lmstudio");
    assert.equal(detected.modelCount, 2);

    const connected = deriveLocalModelQuickState(
      { ...baseAi, assistantEnabled: true, localUrl: "http://127.0.0.1:11434/v1/chat/completions" },
      [{ id: "ollama", label: "Ollama", chatUrl: "http://127.0.0.1:11434/v1/chat/completions", modelsUrl: "http://127.0.0.1:11434/v1/models", reachable: true, models: ["qwen3:8b"] }],
    );
    assert.equal(connected.status, "connected");
    assert.equal(connected.activePresetId, "ollama");
  });

  it("builds valid AI settings patches that enable assistantEnabled in one click", () => {
    const apiNext = buildQuickApiAiSettings("anthropic", undefined, baseAi);
    assert.equal(apiNext.assistantEnabled, true);
    assert.equal(apiNext.feedback?.kind, "anthropic");

    const etudeNext = buildQuickEtudeAiSettings(undefined, baseAi);
    assert.equal(etudeNext.assistantEnabled, true);
    assert.equal(etudeNext.feedback?.kind, "etude-cloud");

    const localNext = buildQuickLocalAiSettings("http://127.0.0.1:11434", "qwen3:8b", baseAi);
    assert.equal(localNext.assistantEnabled, true);
    assert.equal(localNext.localUrl, "http://127.0.0.1:11434/v1/chat/completions");
    assert.equal(localNext.feedback?.kind, "openai-chat");
    assert.equal(localNext.feedback?.kind === "openai-chat" ? localNext.feedback.model : "", "qwen3:8b");
  });

  it("keeps Custom profiles collapsed for 1-profile beginners and expands for multi-profile users or deep links", () => {
    assert.equal(shouldAutoExpandCustomProfiles(1, ""), false);
    assert.equal(shouldAutoExpandCustomProfiles(1, "#ai"), false);
    assert.equal(shouldAutoExpandCustomProfiles(2, ""), true);
    assert.equal(shouldAutoExpandCustomProfiles(1, "#ai-agents"), true);
    assert.equal(shouldAutoExpandCustomProfiles(1, "#ai-providers"), true);
  });

  it("formats live API test results cleanly", () => {
    assert.deepEqual(
      formatQuickTestSummary({ feedback: { feedback: "ok", model: "claude-sonnet-4-6", ms: 840 } }),
      { ok: true, model: "claude-sonnet-4-6", ms: 840 },
    );
    assert.deepEqual(
      formatQuickTestSummary({ feedbackError: "401 Unauthorized" }),
      { ok: false, error: "401 Unauthorized" },
    );
  });
});
