import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { aiFeedback, aiVerdict, type AiSettings, type GradingContext } from "../src/core/ai.ts";
import { aiProviderId, aiProviderName, ALL_PROVIDER_KEY_ENVS } from "../src/core/ai-providers.ts";
import { agentFor, type AssistantContent } from "../src/core/agent.ts";
import { isModelRef } from "../src/core/agent-profiles.ts";
import "../src/cli/registry.ts";
import { createApp } from "../src/server/app.ts";
import { draftOf, keyVars, matchPreset, normalize, presetAi, validate, type AiSettings as WebAiSettings } from "../web/src/components/settings-model.ts";

async function startServer(handler: (req: IncomingMessage, body: string, res: ServerResponse) => void) {
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const chunk of req) raw += chunk;
    handler(req, raw, res);
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

const sampleCtx: GradingContext = {
  card: [
    { label: "Prompt", text: "What is the time complexity of binary search?" },
    { label: "Reference", text: "O(log n)" },
  ],
  instructions: [],
  answerText: "O(log n)",
  answerImage: null,
};

test("Anthropic Messages API grades text and vision answers with x-api-key and anthropic-version", async () => {
  const requests: { headers: IncomingMessage["headers"]; body: any }[] = [];
  const srv = await startServer((req, raw, res) => {
    const body = JSON.parse(raw || "{}");
    requests.push({ headers: req.headers, body });
    res.writeHead(200, { "Content-Type": "application/json" });
    const text =
      body.system?.includes("Reply with JSON only")
        ? JSON.stringify({ verdict: "correct", score: 1, feedback: "Spot on." })
        : "Correct — halving the range gives $O(\\log n)$.";
    res.end(JSON.stringify({ id: "msg_1", model: "claude-sonnet-4-6", content: [{ type: "text", text }] }));
  });

  const prev = process.env.TEST_ANTHROPIC_KEY;
  process.env.TEST_ANTHROPIC_KEY = "sk-ant-test-123";
  try {
    const settings: AiSettings = {
      decision: null,
      feedback: {
        kind: "anthropic",
        url: `${srv.base}/v1/messages`,
        model: "claude-sonnet-4-6",
        apiKeyEnv: "TEST_ANTHROPIC_KEY",
        vision: true,
        temperature: 0.2,
      },
      vision: null,
      autoFeedback: "ai-graded",
      language: "English",
    };
    const v = await aiVerdict(settings, {
      ...sampleCtx,
      answerText: null,
      answerImage: "data:image/png;base64,AAAA",
    });
    assert.equal(v.verdict, "correct");
    assert.equal(v.score, 1);
    assert.equal(v.model, "claude-sonnet-4-6");
    assert.equal(requests[0].headers["x-api-key"], "sk-ant-test-123");
    assert.equal(requests[0].headers["anthropic-version"], "2023-06-01");
    assert.equal(requests[0].body.messages[0].content[0].type, "image");
    assert.equal(requests[0].body.messages[0].content[0].source.media_type, "image/png");
    assert.equal(requests[0].body.messages[0].content[0].source.data, "AAAA");

    const fb = await aiFeedback(settings, sampleCtx);
    assert.match(fb.feedback, /O\(\\log n\)/);
  } finally {
    if (prev === undefined) delete process.env.TEST_ANTHROPIC_KEY;
    else process.env.TEST_ANTHROPIC_KEY = prev;
    await srv.close();
  }
});

test("Anthropic Messages API streaming tool loop works end-to-end in Ask Etude", async () => {
  const bodies: any[] = [];
  let step = 0;
  const srv = await startServer((req, raw, res) => {
    const body = JSON.parse(raw || "{}");
    const isTitle = /name chat conversations/.test(body.system ?? "");
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (ev: string, data: unknown) => res.write(`event: ${ev}\ndata: ${JSON.stringify(data)}\n\n`);
    if (isTitle) {
      send("message_start", { type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 10 } } });
      send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Deck Setup" } });
      send("message_delta", { type: "message_delta", usage: { output_tokens: 4 } });
      res.end();
      return;
    }
    bodies.push(body);
    if (step++ === 0) {
      send("message_start", { type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 120 } } });
      send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
      send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Creating deck." } });
      send("content_block_start", {
        type: "content_block_start",
        index: 1,
        content_block: { type: "tool_use", id: "toolu_01", name: "etude_run", input: {} },
      });
      send("content_block_delta", {
        type: "content_block_delta",
        index: 1,
        delta: { type: "input_json_delta", partial_json: '{"argv":["deck","create","Physics::Optics"]}' },
      });
      send("message_delta", { type: "message_delta", usage: { output_tokens: 30 } });
      res.end();
      return;
    }
    send("message_start", { type: "message_start", message: { model: "claude-sonnet-4-6", usage: { input_tokens: 180 } } });
    send("content_block_start", { type: "content_block_start", index: 0, content_block: { type: "text", text: "" } });
    send("content_block_delta", { type: "content_block_delta", index: 0, delta: { type: "text_delta", text: "Created **Physics::Optics**." } });
    send("message_delta", { type: "message_delta", usage: { output_tokens: 12 } });
    res.end();
  });

  const prev = process.env.TEST_ANTHROPIC_KEY;
  process.env.TEST_ANTHROPIC_KEY = "sk-ant-stream";
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-anth-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  e.updateSettings({
    ai: {
      ...e.settings().ai,
      assistantEnabled: true,
      decision: null,
      feedback: {
        kind: "anthropic",
        url: `${srv.base}/v1/messages`,
        model: "claude-sonnet-4-6",
        apiKeyEnv: "TEST_ANTHROPIC_KEY",
        vision: true,
      },
    },
  });
  try {
    const a = agentFor(e);
    const conv = a.createConversation("anthropic:claude-sonnet-4-6");
    const msg = await a.send(conv.id, { text: "make a Physics::Optics deck" }, () => {});
    const c = msg.content as AssistantContent;
    assert.equal(c.error, undefined);
    assert.match(c.text, /Physics::Optics/);
    assert.equal(bodies.length, 2);
    assert.ok(bodies[0].tools.some((t: any) => t.name === "etude_run" && t.input_schema));
    // Second turn must send Anthropic tool_result inside a user message
    const lastMsg = bodies[1].messages[bodies[1].messages.length - 1];
    assert.equal(lastMsg.role, "user");
    assert.equal(lastMsg.content[0].type, "tool_result");
    assert.equal(lastMsg.content[0].tool_use_id, "toolu_01");
    const decks = e.db.all("SELECT name FROM decks ORDER BY name").map((r) => r.name);
    assert.ok(decks.includes("Physics::Optics"));
  } finally {
    e.close();
    if (prev === undefined) delete process.env.TEST_ANTHROPIC_KEY;
    else process.env.TEST_ANTHROPIC_KEY = prev;
    await srv.close();
  }
});

test("Direct OpenAI-compatible grading omits OpenRouter usage field and retries without response_format on 400", async () => {
  const bodies: any[] = [];
  const srv = await startServer((_req, raw, res) => {
    const body = JSON.parse(raw || "{}");
    bodies.push(body);
    if (body.response_format) {
      res.writeHead(400, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: { message: "response_format is not supported" } }));
      return;
    }
    res.writeHead(200, { "Content-Type": "application/json" });
    res.end(JSON.stringify({ model: "qwen3:8b", choices: [{ message: { content: '{"verdict":"correct","score":1,"feedback":"Nice."}' } }] }));
  });
  try {
    const settings: AiSettings = {
      decision: null,
      feedback: { kind: "openai-chat", url: `${srv.base}/v1/chat/completions`, model: "qwen3:8b" },
      vision: null,
      autoFeedback: "ai-graded",
      language: "English",
    };
    const v = await aiVerdict(settings, sampleCtx);
    assert.equal(v.verdict, "correct");
    assert.equal(bodies.length, 2);
    assert.equal(bodies[0].usage, undefined, "non-OpenRouter endpoints must not receive OpenRouter-only usage.include");
    assert.equal(bodies[1].response_format, undefined, "retry omits unsupported response_format");
  } finally {
    await srv.close();
  }
});

test("Agent resolves direct and local model refs and discovers live local models", async () => {
  const srv = await startServer((req, _raw, res) => {
    if (req.url === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "qwen3:8b" }, { id: "gemma3-vl:12b" }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });

  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-local-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  e.updateSettings({
    ai: {
      ...e.settings().ai,
      assistantEnabled: true,
      decision: null,
      feedback: null,
      localUrl: `${srv.base}/v1/chat/completions`,
    },
  });
  try {
    const a = agentFor(e);
    assert.equal(a.configured(), true);
    const listed = await a.models(true);
    const localGroup = listed.groups.find((g) => g.provider === "local");
    assert.ok(localGroup, "local group discovered from ai.localUrl");
    assert.deepEqual(
      localGroup.models.map((m) => m.ref),
      ["local:qwen3:8b", "local:gemma3-vl:12b"],
    );
    assert.equal(localGroup.models[1].vision, true);

    const resolvedLocal = a.resolveModel("local:qwen3:8b");
    assert.equal(resolvedLocal.kind, "openai-chat");
    assert.equal(resolvedLocal.url, `${srv.base}/v1/chat/completions`);
    assert.equal(resolvedLocal.model, "qwen3:8b");

    const resolvedAnth = a.resolveModel("anthropic:claude-sonnet-4-6");
    assert.equal(resolvedAnth.kind, "anthropic");
    assert.equal(resolvedAnth.apiKeyEnv, "ANTHROPIC_API_KEY");

    const resolvedGemini = a.resolveModel("gemini:gemini-2.5-flash");
    assert.equal(resolvedGemini.kind, "openai-chat");
    assert.match(resolvedGemini.url, /generativelanguage\.googleapis\.com/);
    assert.equal(resolvedGemini.apiKeyEnv, "GEMINI_API_KEY");

    for (const ref of ["anthropic:claude-sonnet-4-6", "openai:gpt-6-luna", "gemini:gemini-2.5-flash", "groq:llama-3.3-70b-versatile", "deepseek:deepseek-chat", "xai:grok-3", "trustedrouter:anthropic/claude-sonnet-5.5", "local:qwen3:8b"]) {
      assert.equal(isModelRef(ref), true, `isModelRef should accept ${ref}`);
    }
  } finally {
    e.close();
    await srv.close();
  }
});

test("TrustedRouter lists its live tool-capable models and resolves refs to its own endpoint and key", async () => {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-trustedrouter-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, decision: null, feedback: null } });
  const prevKey = process.env.TRUSTEDROUTER_API_KEY;
  const prevFetch = globalThis.fetch;
  process.env.TRUSTEDROUTER_API_KEY = "sk-tr-test";
  let status = 200;
  const asked: { url: string; auth: string | null }[] = [];
  globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.startsWith("https://api.trustedrouter.com/")) throw new Error("network is off in this test");
    asked.push({ url, auth: new Headers(init?.headers).get("authorization") });
    const row = (id: string, name: string, supported_parameters: string[], input_modalities: string[]) => ({ id, name, supported_parameters, architecture: { input_modalities } });
    return Response.json(
      {
        object: "list",
        data: [
          row("anthropic/claude-sonnet-5.5", "Anthropic: Claude Sonnet 5.5", ["tools", "max_tokens"], ["text", "image"]),
          row("deepseek/deepseek-v4-flash", "DeepSeek: DeepSeek V4 Flash", ["tools", "temperature"], ["text"]),
          row("openai/gpt-image-2.6-flare", "GPT Image 2.6 Flare", [], ["text"]),
        ],
      },
      { status },
    );
  }) as typeof fetch;
  try {
    const a = agentFor(e);
    const live = (await a.models(true)).groups.find((g) => g.provider === "trustedrouter");
    assert.deepEqual(live?.models, [
      { ref: "trustedrouter:anthropic/claude-sonnet-5.5", name: "Anthropic: Claude Sonnet 5.5", vision: true },
      { ref: "trustedrouter:deepseek/deepseek-v4-flash", name: "DeepSeek: DeepSeek V4 Flash", vision: false },
    ]);
    assert.deepEqual(asked, [{ url: "https://api.trustedrouter.com/v1/models", auth: "Bearer sk-tr-test" }]);

    const resolved = a.resolveModel("trustedrouter:anthropic/claude-sonnet-5.5");
    assert.equal(resolved.kind, "openai-chat");
    assert.equal(resolved.url, "https://api.trustedrouter.com/v1/chat/completions");
    assert.equal(resolved.model, "anthropic/claude-sonnet-5.5");
    assert.equal(resolved.apiKeyEnv, "TRUSTEDROUTER_API_KEY");
    assert.equal(aiProviderName(aiProviderId(resolved)!), "TrustedRouter");

    status = 503;
    const offline = (await a.models(true)).groups.find((g) => g.provider === "trustedrouter");
    assert.equal(offline?.models[0].ref, "trustedrouter:deepseek/deepseek-v4-flash", "falls back to the curated list");
  } finally {
    globalThis.fetch = prevFetch;
    if (prevKey === undefined) delete process.env.TRUSTEDROUTER_API_KEY;
    else process.env.TRUSTEDROUTER_API_KEY = prevKey;
    e.close();
  }
});

test("aiProviderId/Name, /api/settings keyStatus, and /api/ai/local/detect work cleanly and guard against SSRF", async () => {
  assert.equal(aiProviderId({ kind: "anthropic" }), "api.anthropic.com");
  assert.equal(aiProviderName("api.anthropic.com"), "Anthropic");
  assert.equal(aiProviderName("generativelanguage.googleapis.com"), "Google Gemini");
  assert.equal(aiProviderId({ kind: "anthropic", url: "http://127.0.0.1:8080/v1/messages" }), null);

  const srv = await startServer((req, _raw, res) => {
    if (req.url === "/v1/models") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ data: [{ id: "llama3.2:latest" }] }));
      return;
    }
    res.writeHead(404);
    res.end();
  });
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-routes-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  const app = createApp(e);
  try {
    const sRes = await app.request("/api/settings");
    assert.equal(sRes.status, 200);
    const sJson = (await sRes.json()) as { keyStatus: Record<string, boolean> };
    for (const env of ALL_PROVIDER_KEY_ENVS) {
      assert.ok(env in sJson.keyStatus, `/api/settings keyStatus includes ${env}`);
    }

    const okRes = await app.request(`/api/ai/local/detect?url=${encodeURIComponent(srv.base)}`);
    assert.equal(okRes.status, 200);
    const okJson = (await okRes.json()) as { servers: { reachable: boolean; models: string[] }[] };
    assert.equal(okJson.servers[0].reachable, true);
    assert.deepEqual(okJson.servers[0].models, ["llama3.2:latest"]);

    const badRes = await app.request("/api/ai/local/detect?url=https://example.com");
    assert.equal(badRes.status, 400);
  } finally {
    e.close();
    await srv.close();
  }
});

test("settings-model presets, matchPreset, keyVars, and validation cover Anthropic, Gemini, and Local", () => {
  const base: WebAiSettings = {
    decision: { kind: "openrouter-decisions", url: "https://openrouter.ai/api/alpha/decisions", model: "liquid/d1-ultra", apiKeyEnv: "OPENROUTER_API_KEY" },
    feedback: { kind: "openai-chat", url: "https://openrouter.ai/api/v1/chat/completions", model: "deepseek/deepseek-v4.1-flash-1017", apiKeyEnv: "OPENROUTER_API_KEY", vision: true },
    vision: null,
    autoFeedback: "ai-graded",
    language: "English",
  };

  const anth = presetAi("anthropic", base, base);
  assert.equal(anth.feedback?.kind, "anthropic");
  assert.equal(matchPreset(anth, base), "anthropic");
  assert.deepEqual(keyVars(anth).map((k) => k.name), ["ANTHROPIC_API_KEY"]);
  assert.deepEqual(validate(draftOf({ ai: anth, dayStartHour: 4, learnAheadMinutes: 20, newPerDay: 20, reviewsPerDay: 200 })), {});

  const gem = presetAi("gemini", base, base);
  assert.equal(matchPreset(gem, base), "gemini");
  assert.deepEqual(keyVars(gem).map((k) => k.name), ["GEMINI_API_KEY"]);
  assert.deepEqual(validate(draftOf({ ai: gem, dayStartHour: 4, learnAheadMinutes: 20, newPerDay: 20, reviewsPerDay: 200 })), {});

  const loc = presetAi("local", base, base);
  assert.equal(matchPreset(loc, base), "local");
  assert.deepEqual(keyVars(loc), []);
  const norm = normalize(draftOf({ ai: { ...anth, localUrl: "   " }, dayStartHour: 4, learnAheadMinutes: 20, newPerDay: 20, reviewsPerDay: 200 }));
  assert.equal(norm.ai.localUrl, undefined);
});
