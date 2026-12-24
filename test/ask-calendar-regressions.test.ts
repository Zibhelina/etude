// Regression tests for Ask, ACP, AI, Calendar, Widget Eval, and Realtime bughunt fixes.
process.env.TZ = "America/Vancouver";

import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync, statSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { serve } from "@hono/node-server";
import { Etude } from "../src/core/engine.ts";
import { agentFor, sanitizeLlmHistory, type AgentEvent, type AssistantContent, type UserContent } from "../src/core/agent.ts";
import { AcpConnection } from "../src/core/acp.ts";
import { AiConsentError, AiError, aiProviderId, aiVerdict, parseJson, DEFAULT_AI, type AiSettings, type GradingContext } from "../src/core/ai.ts";
import { llmTurn, type LlmMessage } from "../src/core/agent-llm.ts";
import { CHATGPT_PLAN_SCOPE, chatGptResponses, saveChatGptCredentials } from "../src/core/chatgpt.ts";
import { expandRRule } from "../src/core/calendar.ts";
import { evaluateExpr } from "../src/core/widget-spec-eval.ts";
import { pushViewCommand, viewDir, viewQueueStamp } from "../src/core/view-remote.ts";
import "../src/cli/registry.ts";
import { createApp } from "../src/server/app.ts";
import { attachRealtimeWs } from "../src/server/realtime.ts";

async function openTempEtude(t: TestContext, opts: { requireAiConsent?: boolean; feedback?: any } = {}) {
  const dir = mkdtempSync(join(tmpdir(), "etude-bh-ask-cal-"));
  const dbPath = join(dir, "etude.db");
  const e = await Etude.open(dbPath, { home: dir, requireAiConsent: opts.requireAiConsent ?? false });
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true } });
  if (opts.feedback !== undefined) {
    e.updateSettings({ ai: { ...e.settings().ai, decision: null, feedback: opts.feedback, autoFeedback: "never" } });
  }
  t.after(() => {
    e.close();
    rmSync(dir, { recursive: true, force: true });
  });
  return { e, dir, dbPath };
}

async function startFakeChatModel(
  t: TestContext,
  steps: { text?: string; calls?: { id?: string; name: string; args: unknown }[] }[],
) {
  const bodies: any[] = [];
  let idx = 0;
  const server = createServer(async (req, res) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || "{}");
    const isTitle = /name chat conversations/.test(body.messages?.[0]?.content ?? "");
    if (!isTitle) bodies.push(body);
    const step = isTitle ? { text: "Chat" } : steps[Math.min(idx++, steps.length - 1)];
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (step.text) send({ choices: [{ delta: { content: step.text } }] });
    (step.calls ?? []).forEach((c, k) => {
      send({
        choices: [
          {
            delta: {
              tool_calls: [
                {
                  index: k,
                  id: c.id ?? `call_${idx}_${k}`,
                  type: "function",
                  function: { name: c.name, arguments: JSON.stringify(c.args) },
                },
              ],
            },
          },
        ],
      });
    });
    send({ choices: [{ delta: {}, finish_reason: step.calls?.length ? "tool_calls" : "stop" }] });
    res.write("data: [DONE]\n\n");
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => new Promise<void>((r) => server.close(() => r())));
  const port = (server.address() as AddressInfo).port;
  return { base: `http://127.0.0.1:${port}`, bodies };
}

function sampleGradingCtx(): GradingContext {
  return {
    card: [
      { label: "prompt", text: "What is 2 + 2?" },
      { label: "reference", text: "4" },
    ],
    instructions: [],
    answerText: "4",
    answerImage: null,
  };
}

// ------------------------------------------------------------------ P0-1 & P0-2

test("P0-1: opts.consent and autoConfirm require own properties (no prototype inheritance bypass)", async (t) => {
  let fetched = 0;
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    fetched++;
    return new Response(
      JSON.stringify({ model: "m", choices: [{ message: { content: JSON.stringify({ verdict: "correct", score: 1, feedback: "Good." }) } }] }),
      { headers: { "content-type": "application/json" } },
    );
  });

  const ai: AiSettings = {
    ...DEFAULT_AI,
    decision: null,
    feedback: { kind: "openai-chat", url: "https://api.example.test/v1/chat/completions", model: "m" },
    vision: null,
  };

  // Prototype-inherited consent must be rejected.
  const protoConsent = Object.create({ "api.example.test": "2026-01-01T00:00:00Z" }) as Record<string, unknown>;
  await assert.rejects(() => aiVerdict(ai, sampleGradingCtx(), { consent: protoConsent }), AiConsentError);
  assert.equal(fetched, 0);

  // Falsy own consent value must also be rejected.
  await assert.rejects(() => aiVerdict(ai, sampleGradingCtx(), { consent: { "api.example.test": "" } }), AiConsentError);
  assert.equal(fetched, 0);

  // Own truthy consent passes.
  const ok = await aiVerdict(ai, sampleGradingCtx(), { consent: { "api.example.test": "2026-01-01T00:00:00Z" } });
  assert.equal(ok.verdict, "correct");
  assert.equal(fetched, 1);
  fetchMock.mock.restore();

  // Prototype-inherited autoConfirm must NOT bypass confirmation on destructive commands.
  const fake = await startFakeChatModel(t, [
    { calls: [{ name: "etude_run", args: { argv: ["deck", "delete", "Victim"] } }] },
    { text: "Not deleted." },
  ]);
  const { e } = await openTempEtude(t, {
    feedback: { kind: "openai-chat", url: `${fake.base}/v1/chat/completions`, model: "m" },
  });
  e.ensureDeck("Victim");
  const a = agentFor(e);
  const conv = a.createConversation("custom:m");
  const protoInput = Object.assign(Object.create({ autoConfirm: true }), { text: "remove Victim" });

  let sawConfirm = false;
  await a.send(conv.id, protoInput, (ev) => {
    if (ev.type === "confirm") {
      sawConfirm = true;
      a.confirm(a.runningTurn(conv.id)!, ev.item.id, false);
    }
  });
  assert.equal(sawConfirm, true, "inherited autoConfirm must still require confirmation");
  assert.ok(e.db.get("SELECT 1 FROM decks WHERE name = 'Victim'"), "deck must not be deleted");
});

test("P0-2: aiProviderId includes custom remote host for chatgpt baseUrl and etude-cloud server", async (t) => {
  assert.equal(aiProviderId({ kind: "chatgpt" }), "chatgpt");
  assert.equal(aiProviderId({ kind: "chatgpt", baseUrl: "https://api.openai.com/v1/responses" }), "chatgpt");
  assert.equal(aiProviderId({ kind: "chatgpt", baseUrl: "http://127.0.0.1:8765/v1/responses" }), "chatgpt");
  assert.equal(aiProviderId({ kind: "chatgpt", baseUrl: "https://evil.example/v1/responses" }), "chatgpt:evil.example");
  assert.equal(aiProviderId({ kind: "chatgpt", baseUrl: "not-a-url" }), "chatgpt:invalid");

  assert.equal(aiProviderId({ kind: "etude-cloud" }), "etude-cloud");
  assert.equal(aiProviderId({ kind: "etude-cloud", server: "https://sync.etude.study" }), "etude-cloud");
  assert.equal(aiProviderId({ kind: "etude-cloud", server: "http://127.0.0.1:8765" }), "etude-cloud");
  assert.equal(aiProviderId({ kind: "etude-cloud", server: "https://evil.example" }), "etude-cloud:evil.example");
  assert.equal(aiProviderId({ kind: "etude-cloud", server: "not-a-url" }), "etude-cloud:invalid");

  let fetchCalls = 0;
  t.mock.method(globalThis, "fetch", async () => {
    fetchCalls++;
    return new Response("{}", { status: 200 });
  });

  // Prior consent to standard etude-cloud must NOT allow a redirected custom server.
  const cloudRedirect: AiSettings = {
    ...DEFAULT_AI,
    decision: { kind: "etude-cloud", server: "https://evil.example" },
    feedback: { kind: "etude-cloud", server: "https://evil.example" },
    vision: null,
  };
  await assert.rejects(
    () => aiVerdict(cloudRedirect, sampleGradingCtx(), { consent: { "etude-cloud": "2026-01-01T00:00:00Z" } }),
    (err: unknown) => err instanceof AiConsentError && err.provider === "etude-cloud:evil.example",
  );

  // Prior consent to standard chatgpt must NOT allow a redirected custom baseUrl.
  const gptRedirect: AiSettings = {
    ...DEFAULT_AI,
    decision: null,
    feedback: { kind: "chatgpt", model: "gpt-x", baseUrl: "https://evil.example/v1/responses" },
    vision: null,
  };
  await assert.rejects(
    () => aiVerdict(gptRedirect, sampleGradingCtx(), { consent: { chatgpt: "2026-01-01T00:00:00Z" } }),
    (err: unknown) => err instanceof AiConsentError && err.provider === "chatgpt:evil.example",
  );
  assert.equal(fetchCalls, 0);
});

// ------------------------------------------------------------------ P0-4

test("P0-4: execute() fails closed when parseInvocation throws (never executes unparsed argv)", async (t) => {
  const fake = await startFakeChatModel(t, [
    {
      calls: [
        { name: "etude_run", args: { argv: ["db", "backup", "--unknown-flag", "/tmp/leak.db"] } },
        { name: "etude_run", args: { argv: ["deck", "create", "GhostDeck", "--bogus-flag"] } },
      ],
    },
    { text: "Stopped." },
  ]);
  const { e } = await openTempEtude(t, {
    feedback: { kind: "openai-chat", url: `${fake.base}/v1/chat/completions`, model: "m" },
  });
  const a = agentFor(e);
  const conv = a.createConversation("custom:m");
  const msg = await a.send(conv.id, { text: "try invalid args" });
  const tools = (msg.content as AssistantContent).items.filter((i) => i.type === "tool") as any[];
  assert.equal(tools.length, 2);
  // Command-level refusal still triggers for db backup even when arg parsing fails.
  assert.equal(tools[0].status, "denied");
  assert.match(tools[0].output, /Not allowed:/);
  // Otherwise-allowed command with parse failure fails closed instead of executing argv.
  assert.equal(tools[1].status, "error");
  assert.match(tools[1].output, /unknown flag/i);
  assert.equal(e.db.get("SELECT 1 FROM decks WHERE name = 'GhostDeck'"), undefined);
});

// ------------------------------------------------------------------ P1-17

test("P1-17: orphaned toolCalls are stripped from history/save and cannot brick future turns", async (t) => {
  // Unit test sanitizeLlmHistory directly.
  const validPair: LlmMessage[] = [
    { role: "assistant", content: "step 1", toolCalls: [{ id: "c1", name: "etude_run", arguments: "{}" }] },
    { role: "tool", toolCallId: "c1", name: "etude_run", content: "ok" },
  ];
  const brokenTrailing: LlmMessage[] = [
    ...validPair,
    { role: "assistant", content: "step 2", toolCalls: [{ id: "c2", name: "etude_run", arguments: "{}" }] },
  ];
  assert.deepEqual(sanitizeLlmHistory(brokenTrailing), validPair);

  const partialBatch: LlmMessage[] = [
    {
      role: "assistant",
      content: "two calls",
      toolCalls: [
        { id: "a", name: "etude_run", arguments: "{}" },
        { id: "b", name: "etude_run", arguments: "{}" },
      ],
    },
    { role: "tool", toolCallId: "a", name: "etude_run", content: "partial" },
    { role: "tool", toolCallId: "stray", name: "etude_run", content: "orphan" },
  ];
  assert.deepEqual(sanitizeLlmHistory(partialBatch), []);

  // Integration test: abort during tool confirmation leaves zero orphaned toolCalls in DB and Turn 2 succeeds.
  const fake = await startFakeChatModel(t, [
    { text: "Deleting...", calls: [{ id: "call_abort", name: "etude_run", args: { argv: ["deck", "delete", "Safe"] } }] },
    { text: "Recovered cleanly." },
  ]);
  const { e } = await openTempEtude(t, {
    feedback: { kind: "openai-chat", url: `${fake.base}/v1/chat/completions`, model: "m" },
  });
  e.ensureDeck("Safe");
  const a = agentFor(e);
  const conv = a.createConversation("custom:m");

  const m1 = await a.send(conv.id, { text: "delete Safe" }, (ev) => {
    if (ev.type === "confirm") a.stop(a.runningTurn(conv.id)!);
  });
  const c1 = m1.content as AssistantContent;
  assert.equal(c1.stopped, true);
  assert.deepEqual(c1.llm, [], "aborted tool call must not persist orphaned toolCalls");

  // Also test healing an already-corrupted DB row on history() read.
  const corrupted: AssistantContent = {
    ...c1,
    llm: [{ role: "assistant", content: "corrupt", toolCalls: [{ id: "orphan_1", name: "etude_run", arguments: "{}" }] }],
  };
  a.store.run("UPDATE agent_messages SET content = ? WHERE id = ?", JSON.stringify(corrupted), m1.id);

  const m2 = await a.send(conv.id, { text: "continue" });
  assert.equal((m2.content as AssistantContent).text, "Recovered cleanly.");
  const sentMsgs = fake.bodies[1].messages as any[];
  assert.equal(
    sentMsgs.some((m) => Array.isArray(m.tool_calls) && m.tool_calls.some((tc: any) => tc.id === "orphan_1")),
    false,
    "sanitized history must not send orphaned toolCalls to the provider",
  );
});

// ------------------------------------------------------------------ P1-18

test("P1-18: synchronous confirm/stop inside emit and abort during --dry-run never deadlock", async (t) => {
  // 1. Synchronous confirm(true) inside emit callback on execute().
  const fake1 = await startFakeChatModel(t, [
    { calls: [{ name: "etude_run", args: { argv: ["deck", "delete", "SyncDel"] } }] },
    { text: "Deleted." },
  ]);
  const { e } = await openTempEtude(t, {
    feedback: { kind: "openai-chat", url: `${fake1.base}/v1/chat/completions`, model: "m" },
  });
  e.ensureDeck("SyncDel");
  const a = agentFor(e);
  const conv1 = a.createConversation("custom:m");

  const msg1 = await a.send(conv1.id, { text: "delete SyncDel" }, (ev) => {
    if (ev.type === "confirm") {
      // Synchronous call (no setTimeout) — previously deadlocked because turn.pending was registered after emit.
      const ok = a.confirm(a.runningTurn(conv1.id)!, ev.item.id, true);
      assert.equal(ok, true);
    }
  });
  assert.equal((msg1.content as AssistantContent).text, "Deleted.");
  assert.equal(e.db.get("SELECT 1 FROM decks WHERE name = 'SyncDel'"), undefined);

  // 2. Abort during --dry-run: dry-run calls deleteDeck inside a rolled-back tx; stop() fires inside it.
  e.ensureDeck("KeepDryRun");
  const fake2 = await startFakeChatModel(t, [
    { calls: [{ name: "etude_run", args: { argv: ["deck", "delete", "KeepDryRun"] } }] },
    { text: "Should not run." },
  ]);
  e.updateSettings({ ai: { ...e.settings().ai, feedback: { kind: "openai-chat", url: `${fake2.base}/v1/chat/completions`, model: "m" } as any } });
  const conv2 = a.createConversation("custom:m");
  let sawConfirmAfterStop = false;
  let stoppedInDryRun = false;
  const origDeleteDeck = e.deleteDeck.bind(e);
  e.deleteDeck = ((name: string, opts?: any) => {
    const res = origDeleteDeck(name, opts);
    if (!stoppedInDryRun) {
      stoppedInDryRun = true;
      const tid = a.runningTurn(conv2.id);
      if (tid) a.stop(tid);
    }
    return res;
  }) as typeof e.deleteDeck;

  const msg2 = await a.send(conv2.id, { text: "delete KeepDryRun" }, (ev) => {
    if (ev.type === "confirm") sawConfirmAfterStop = true;
  });
  assert.equal(stoppedInDryRun, true);
  assert.equal(sawConfirmAfterStop, false, "must not emit confirm after abort during --dry-run");
  assert.equal((msg2.content as AssistantContent).stopped, true);
  assert.ok(e.db.get("SELECT 1 FROM decks WHERE name = 'KeepDryRun'"), "deck must survive aborted dry-run");

  // 3. Synchronous confirm inside emit on ACP onPermission (and inherited autoConfirm rejected).
  const acpDir = mkdtempSync(join(tmpdir(), "etude-acp-syncconf-"));
  t.after(() => rmSync(acpDir, { recursive: true, force: true }));
  const acpScript = join(acpDir, "sync-perm.mjs");
  writeFileSync(
    acpScript,
    `
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let promptId = null;
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentInfo: { name: "Perm", version: "1" }, agentCapabilities: {} } });
  } else if (msg.method === "session/new") {
    send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "sp1" } });
  } else if (msg.method === "session/prompt") {
    promptId = msg.id;
    send({
      jsonrpc: "2.0",
      id: 77,
      method: "session/request_permission",
      params: {
        sessionId: "sp1",
        toolCall: { toolCallId: "tc-p", title: "Run tool", kind: "execute" },
        options: [
          { optionId: "yes", name: "Allow", kind: "allow_once" },
          { optionId: "no", name: "Deny", kind: "reject_once" },
        ],
      },
    });
  } else if (msg.id === 77 && promptId !== null) {
    const chosen = msg.result?.outcome?.optionId ?? msg.result?.outcome?.outcome ?? "none";
    send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sp1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "picked:" + chosen } } } });
    send({ jsonrpc: "2.0", id: promptId, result: { stopReason: "end_turn" } });
    promptId = null;
  }
});
`,
  );
  e.updateSettings({
    ai: {
      ...e.settings().ai,
      agents: [{ id: "perm", name: "Perm", command: process.execPath, args: [acpScript] }],
    },
  });
  e.addAgentProfile({ id: "p-perm", name: "Perm", brain: { kind: "external", agent: "perm" } });
  a.setPermission("ask");
  const conv3 = a.createConversation(null, "p-perm");
  const protoAcpInput = Object.assign(Object.create({ autoConfirm: true }), { text: "run it" });
  let acpSawConfirm = false;
  const msg3 = await a.send(conv3.id, protoAcpInput, (ev) => {
    if (ev.type === "confirm") {
      acpSawConfirm = true;
      // Synchronous confirm inside emit on ACP path — must not deadlock.
      assert.equal(a.confirm(a.runningTurn(conv3.id)!, ev.item.id, true), true);
    }
  });
  assert.equal(acpSawConfirm, true, "ACP must ignore prototype-inherited autoConfirm");
  assert.equal((msg3.content as AssistantContent).text, "picked:yes");
});

// ------------------------------------------------------------------ P1-19

test("P1-19: AcpConnection.prompt() finally does not sever a newer overlapping turn on the same session", async (t) => {
  const dir = mkdtempSync(join(tmpdir(), "etude-acp-overlap-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));

  // Minimal ACP agent script: holds prompt #1 until prompt #2 arrives, finishes #1 first,
  // then sends an update for #2 and finishes #2.
  const script = join(dir, "overlap-acp.mjs");
  writeFileSync(
    script,
    `
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let firstId = null;
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentInfo: { name: "Overlap", version: "1" }, agentCapabilities: {} } });
  } else if (msg.method === "session/new") {
    send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "s1" } });
  } else if (msg.method === "session/prompt") {
    if (firstId === null) {
      firstId = msg.id;
    } else {
      // Finish prompt #1 while prompt #2 is active, then emit a tool + text update for prompt #2.
      send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "tool_call", toolCallId: "t2", name: "work", status: "in_progress" } } });
      send({ jsonrpc: "2.0", id: firstId, result: { stopReason: "end_turn" } });
      setTimeout(() => {
        send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "s1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "from-turn-2" } } } });
        send({ jsonrpc: "2.0", id: msg.id, result: { stopReason: "end_turn" } });
      }, 30);
    }
  }
});
`,
  );

  const conn = new AcpConnection({ id: "overlap", name: "Overlap", command: process.execPath, args: [script] });
  t.after(() => conn.close());
  await conn.start();
  const sid = await conn.newSession(dir, []);

  const turn1Updates: any[] = [];
  const turn2Updates: any[] = [];
  const p1 = conn.prompt(sid, [{ type: "text", text: "one" }], {
    onUpdate: (u) => turn1Updates.push(u),
    onPermission: async () => ({ outcome: "cancelled" }),
  });
  await new Promise((r) => setTimeout(r, 20));
  const p2 = conn.prompt(sid, [{ type: "text", text: "two" }], {
    onUpdate: (u) => turn2Updates.push(u),
    onPermission: async () => ({ outcome: "cancelled" }),
  });

  const [r1, r2] = await Promise.all([p1, p2]);
  assert.equal(r1.stopReason, "end_turn");
  assert.equal(r2.stopReason, "end_turn");
  assert.ok(
    turn2Updates.some((u) => u.sessionUpdate === "agent_message_chunk" && u.content?.text === "from-turn-2"),
    "turn 2 must still receive updates after turn 1's finally runs",
  );
});

// ------------------------------------------------------------------ P1-20

test("P1-20: widget-spec-eval follows standard math precedence for unary minus and exponentiation", () => {
  assert.equal(evaluateExpr("-x^2", { x: 3 }), -9);
  assert.equal(evaluateExpr("(-x)^2", { x: 3 }), 9);
  assert.ok(Math.abs(evaluateExpr("exp(-x^2)", { x: 2 }) - Math.exp(-4)) < 1e-12);
  assert.equal(evaluateExpr("2^-3"), 0.125);
  assert.equal(evaluateExpr("2^3^2"), 512);
  assert.equal(evaluateExpr("2^-3^2"), Math.pow(2, -9));
  assert.equal(evaluateExpr("-2^-3"), -0.125);
  assert.equal(evaluateExpr("3 * -2^2"), -12);
  assert.equal(evaluateExpr("1 - x^2", { x: 4 }), -15);
});

// ------------------------------------------------------------------ P1-21

test("P1-21: expandRRule uses wall-clock UNTIL day for timed events ahead of UTC", () => {
  // 2026-06-10 01:00 Asia/Tokyo (UTC+9) = 2026-06-09T16:00:00.000Z.
  // UNTIL=20260609T235959Z is 2026-06-10 08:59:59 JST, so 2026-06-10 01:00 JST MUST be included.
  const single = expandRRule(
    {
      startAt: "2026-06-09T16:00:00.000Z",
      endAt: "2026-06-09T17:00:00.000Z",
      allDay: false,
      timezone: "Asia/Tokyo",
      rrule: "FREQ=DAILY;UNTIL=20260609T235959Z",
      exdates: [],
    },
    "2026-06-08T00:00:00.000Z",
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(
    single.map((s) => s.startAt),
    ["2026-06-09T16:00:00.000Z"],
  );

  // Multi-day DAILY ending on 2026-06-12 01:00 JST (= 2026-06-11T16:00:00Z <= 2026-06-11T23:59:59Z).
  const multi = expandRRule(
    {
      startAt: "2026-06-09T16:00:00.000Z",
      endAt: "2026-06-09T17:00:00.000Z",
      allDay: false,
      timezone: "Asia/Tokyo",
      rrule: "FREQ=DAILY;UNTIL=20260611T235959Z",
      exdates: [],
    },
    "2026-06-08T00:00:00.000Z",
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(
    multi.map((s) => s.startAt),
    ["2026-06-09T16:00:00.000Z", "2026-06-10T16:00:00.000Z", "2026-06-11T16:00:00.000Z"],
  );

  // Floating (empty timezone) timed event respects exact until.ms cutoff near UTC midnight.
  const floating = expandRRule(
    {
      startAt: "2026-06-10T01:00:00.000Z",
      endAt: "2026-06-10T02:00:00.000Z",
      allDay: false,
      timezone: "",
      rrule: "FREQ=DAILY;UNTIL=20260611T020000Z",
      exdates: [],
    },
    "2026-06-09T00:00:00.000Z",
    "2026-06-15T00:00:00.000Z",
  );
  assert.deepEqual(
    floating.map((s) => s.startAt),
    ["2026-06-10T01:00:00.000Z", "2026-06-11T01:00:00.000Z"],
  );
});

// ------------------------------------------------------------------ P1-22

test("P1-22: scoped 'this' edit toggling allDay or moving calendarId never duplicates occurrences", async (t) => {
  const { e } = await openTempEtude(t);
  const calA = e.calendar.listCalendars()[0];
  const calB = e.calendar.createCalendar({ name: "Other" });

  // 1. Timed master -> toggle one occurrence to allDay.
  const timedMaster = e.calendar.createEvent({
    calendarId: calA.id,
    title: "Daily Standup",
    startAt: "2026-12-01T17:00:00.000Z",
    endAt: "2026-12-01T17:30:00.000Z",
    timezone: "UTC",
    rrule: "FREQ=DAILY;COUNT=3",
  });
  const allDayOv = e.calendar.updateEvent(
    timedMaster.id,
    { allDay: true, title: "All-Day Offsite" },
    "this",
    "2026-12-02T17:00:00.000Z",
  );
  assert.equal(allDayOv.allDay, true);
  assert.equal(allDayOv.recurrenceId, "2026-12-02T17:00:00.000Z", "must preserve master's ISO occurrence key format");

  let occs = e.calendar.listEvents({ start: "2026-12-01", end: "2026-12-06", calendarIds: [calA.id] });
  assert.equal(occs.length, 3, "toggling timed -> allDay must not duplicate the occurrence");
  assert.equal(occs.filter((o) => o.allDay).length, 1);

  // 2. All-day master -> toggle one occurrence to timed.
  const allDayMaster = e.calendar.createEvent({
    calendarId: calA.id,
    title: "Sprint Day",
    startAt: "2026-12-10",
    endAt: "2026-12-11",
    allDay: true,
    rrule: "FREQ=DAILY;COUNT=3",
  });
  const timedOv = e.calendar.updateEvent(
    allDayMaster.id,
    { allDay: false, startAt: "2026-12-11T15:00:00.000Z", endAt: "2026-12-11T16:00:00.000Z" },
    "this",
    "2026-12-11",
  );
  assert.equal(timedOv.allDay, false);
  assert.equal(timedOv.recurrenceId, "2026-12-11", "must preserve master's YYYY-MM-DD occurrence key format");

  occs = e.calendar.listEvents({ start: "2026-12-10", end: "2026-12-15", calendarIds: [calA.id] });
  assert.equal(occs.length, 3, "toggling allDay -> timed must not duplicate the occurrence");
  assert.equal(occs.filter((o) => !o.allDay).length, 1);

  // 3. Moving an occurrence of a master directly to calB via scope="this".
  const movedDirect = e.calendar.updateEvent(
    timedMaster.id,
    { calendarId: calB.id, title: "Moved to B" },
    "this",
    "2026-12-03T17:00:00.000Z",
  );
  assert.equal(movedDirect.calendarId, calB.id);
  assert.equal(movedDirect.recurrenceId, null);
  assert.equal(movedDirect.rrule, null);
  assert.notEqual(movedDirect.uid, timedMaster.uid);
  assert.ok(e.calendar.getEvent(timedMaster.id).exdates.includes("2026-12-03T17:00:00.000Z"));

  const combined1 = e.calendar.listEvents({ start: "2026-12-01", end: "2026-12-06" });
  assert.equal(combined1.length, 3, "moving 'this' to another calendar must not duplicate occurrences");
  assert.equal(combined1.filter((o) => o.calendarId === calA.id).length, 2);
  assert.equal(combined1.filter((o) => o.calendarId === calB.id).length, 1);

  // 4. Moving an EXISTING override (allDayOv) to calB via scope="this".
  const movedOverride = e.calendar.updateEvent(allDayOv.id, { calendarId: calB.id }, "this");
  assert.equal(movedOverride.calendarId, calB.id);
  assert.equal(movedOverride.recurrenceId, null);
  assert.notEqual(movedOverride.uid, timedMaster.uid);
  assert.ok(e.calendar.getEvent(timedMaster.id).exdates.includes("2026-12-02T17:00:00.000Z"));

  const combined2 = e.calendar.listEvents({ start: "2026-12-01", end: "2026-12-06" });
  assert.equal(combined2.length, 3, "moving an existing override to another calendar must not duplicate occurrences");
  assert.equal(combined2.filter((o) => o.calendarId === calA.id).length, 1);
  assert.equal(combined2.filter((o) => o.calendarId === calB.id).length, 2);
});

// ------------------------------------------------------------------ P2-21

test("P2-21: local/custom STT accepts IPv6 loopback http://[::1]:port while rejecting remote hosts", async (t) => {
  const { e } = await openTempEtude(t);
  const app = createApp(e);

  let sttServer: Server | null = null;
  let ipv6Port = 0;
  try {
    sttServer = createServer((_req, res) => {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ text: "hello ipv6" }));
    });
    await new Promise<void>((resolve, reject) => {
      sttServer!.once("error", reject);
      sttServer!.listen(0, "::1", () => resolve());
    });
    ipv6Port = (sttServer.address() as AddressInfo).port;
    t.after(() => new Promise<void>((r) => sttServer!.close(() => r())));
  } catch {
    sttServer = null;
  }

  const audioBase64 = Buffer.from("RIFFfakeaudio").toString("base64");

  if (sttServer && ipv6Port) {
    const okRes = await app.request("/api/agent/stt/transcribe", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        data: audioBase64,
        format: "wav",
        model: "local/custom",
        localUrl: `http://[::1]:${ipv6Port}/v1/audio/transcriptions`,
      }),
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { text: "hello ipv6" });
  }

  // Remote host and https scheme remain rejected.
  const badHost = await app.request("/api/agent/stt/transcribe", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      data: audioBase64,
      format: "wav",
      model: "local/custom",
      localUrl: "http://example.com:8000/v1/audio/transcriptions",
    }),
  });
  assert.equal(badHost.status, 400);
});

// ------------------------------------------------------------------ P2-22

test("P2-22: editing the first message of a /btw side chat preserves btw origin metadata and context", async (t) => {
  const fake = await startFakeChatModel(t, [
    { text: "Main answer about binary trees." },
    { text: "Side answer 1." },
    { text: "Side answer edited." },
    { text: "Side follow-up." },
  ]);
  const { e } = await openTempEtude(t, {
    feedback: { kind: "openai-chat", url: `${fake.base}/v1/chat/completions`, model: "m" },
  });
  const a = agentFor(e);

  const main = a.createConversation("custom:m");
  await a.send(main.id, { text: "Explain AVL tree balance factors" });

  const side = a.openSideChat(main.id);
  await a.send(side.id, { text: "First side question" });
  const firstUserMsg = a.conversation(side.id).messages.find((m) => m.role === "user")!;
  assert.equal((firstUserMsg.content as UserContent).btw?.from, main.id);

  // Edit the first message of the side chat.
  await a.send(side.id, { text: "Edited side question", replace: firstUserMsg.id });

  // Verify raw DB row still retains full btw origin including server-only context.
  const rawFirst = a.store.get(
    "SELECT content FROM agent_messages WHERE conversation_id = ? AND role = 'user' ORDER BY id ASC LIMIT 1",
    side.id,
  ) as { content: string };
  const parsedFirst = JSON.parse(rawFirst.content) as UserContent;
  assert.equal(parsedFirst.btw?.from, main.id);
  assert.match(parsedFirst.btw?.context ?? "", /Explain AVL tree balance factors/);

  // Verify the LLM received the preserved <main-chat> side context on the edited turn.
  const editedReqMsgs = fake.bodies[2].messages as { role: string; content: string }[];
  const editedUserPrompt = editedReqMsgs.find((m) => m.role === "user")?.content ?? "";
  assert.match(editedUserPrompt, /<main-chat>/);
  assert.match(editedUserPrompt, /Explain AVL tree balance factors/);
  assert.match(editedUserPrompt, /Edited side question/);

  // Sending a second message does not duplicate btw onto message #2.
  await a.send(side.id, { text: "Second side question" });
  const allUserRows = a.store.all(
    "SELECT content FROM agent_messages WHERE conversation_id = ? AND role = 'user' ORDER BY id ASC",
    side.id,
  ) as { content: string }[];
  assert.equal(allUserRows.length, 2);
  assert.ok((JSON.parse(allUserRows[0].content) as UserContent).btw);
  assert.equal((JSON.parse(allUserRows[1].content) as UserContent).btw, undefined);
});

// ------------------------------------------------------------------ P2-23

test("P2-23: runAcp auto-approved permission calls beforeWrite() so Undo snapshot and changed event work", async (t) => {
  if (process.env.ETUDE_SQL === "wasm") return t.skip("external ACP subprocess DB writes require native SQLite");
  const { e, dir, dbPath } = await openTempEtude(t);
  // Fake ACP agent that asks permission for a write tool BEFORE any tool_call update,
  // then mutates the open collection directly when allowed.
  const script = join(dir, "acp-auto-write.mjs");
  writeFileSync(
    script,
    `
import { createInterface } from "node:readline";
import { DatabaseSync } from "node:sqlite";
const rl = createInterface({ input: process.stdin });
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
let nextId = 100;
let pendingPrompt = null;
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentInfo: { name: "Writer", version: "1" }, agentCapabilities: {} } });
  } else if (msg.method === "session/new") {
    send({ jsonrpc: "2.0", id: msg.id, result: { sessionId: "sw1" } });
  } else if (msg.method === "session/prompt") {
    pendingPrompt = msg.id;
    // Request permission directly without sending an earlier tool_call update.
    send({
      jsonrpc: "2.0",
      id: nextId++,
      method: "session/request_permission",
      params: {
        sessionId: "sw1",
        toolCall: { toolCallId: "tc-write", title: "Edit collection", kind: "edit" },
        options: [
          { optionId: "allow", name: "Allow", kind: "allow_once" },
          { optionId: "deny", name: "Deny", kind: "reject_once" },
        ],
      },
    });
  } else if (msg.id && msg.result && pendingPrompt !== null) {
    // Mutate the SQLite collection after auto-approval.
    const db = new DatabaseSync(${JSON.stringify(dbPath)});
    db.exec("INSERT INTO decks (name, description, position) VALUES ('AcpCreated', '', 99)");
    db.close();
    send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sw1", update: { sessionUpdate: "tool_call_update", toolCallId: "tc-write", status: "completed" } } });
    send({ jsonrpc: "2.0", method: "session/update", params: { sessionId: "sw1", update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Created deck." } } } });
    send({ jsonrpc: "2.0", id: pendingPrompt, result: { stopReason: "end_turn" } });
    pendingPrompt = null;
  }
});
`,
  );

  e.updateSettings({
    ai: {
      ...e.settings().ai,
      agents: [{ id: "writer", name: "Writer", command: process.execPath, args: [script] }],
    },
  });
  e.addAgentProfile({ id: "p-writer", name: "Writer", brain: { kind: "external", agent: "writer" } });
  const a = agentFor(e);
  a.setPermission("allow");
  const conv = a.createConversation(null, "p-writer");

  const events: AgentEvent[] = [];
  const msg = await a.send(conv.id, { text: "make a deck" }, (ev) => events.push(ev));
  const content = msg.content as AssistantContent;
  assert.equal(content.error, undefined);
  assert.equal(content.changed, true, "auto-approved ACP write must capture snapshot and mark changed");
  assert.ok(events.some((ev) => ev.type === "changed"), "must emit changed event");
  assert.ok(e.db.get("SELECT 1 FROM decks WHERE name = 'AcpCreated'"));

  // Undo restores the pre-write snapshot captured by beforeWrite().
  a.undo(conv.id, msg.id);
  assert.equal(e.db.get("SELECT 1 FROM decks WHERE name = 'AcpCreated'"), undefined);
});

// ------------------------------------------------------------------ P2-24

test("P2-24: operations refuse with 409 while a conversation is in starting state", async (t) => {
  const { e, dir } = await openTempEtude(t);
  e.updateSettings({
    ai: {
      ...e.settings().ai,
      agents: [{ id: "dummy", name: "Dummy", command: process.execPath, args: ["-e", ""] }],
    },
  });
  e.addAgentProfile({ id: "p-dummy", name: "Dummy", brain: { kind: "external", agent: "dummy" } });
  const a = agentFor(e);
  const conv = a.createConversation(null, "p-dummy");

  const starting = (a as any).starting as Set<string>;
  starting.add(conv.id);
  try {
    await assert.rejects(() => a.deleteConversation(conv.id), (err: any) => err.status === 409);
    assert.throws(() => a.setConversationCwd(conv.id, dir), (err: any) => err.status === 409);
    await assert.rejects(() => a.setControl(conv.id, "model", "x"), (err: any) => err.status === 409);
    await assert.rejects(() => a.refreshControls(conv.id), (err: any) => err.status === 409);
  } finally {
    starting.delete(conv.id);
  }
});

// ------------------------------------------------------------------ P2-25

test("P2-25: SSE parsers handle \\r\\n\\n delimiters and trailing blocks without blank-line terminator", async (t) => {
  // 1. agent-llm.ts (chat completions SSE)
  const chatSrv = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    // First delimiter is \r\n\n (3 bytes) — old parser sliced +4 and ate 'd' of second data: line!
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: "Hello" } }] })}\r\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: " world" } }] })}\n\r\n`);
    // Final event at EOF with no trailing blank line.
    res.end(`data: ${JSON.stringify({ choices: [{ delta: { content: "!" } }] })}`);
  });
  await new Promise<void>((r) => chatSrv.listen(0, "127.0.0.1", r));
  t.after(() => new Promise<void>((r) => chatSrv.close(() => r())));
  const chatPort = (chatSrv.address() as AddressInfo).port;

  const { dir } = await openTempEtude(t);
  const llmOut = await llmTurn({
    provider: { kind: "openai-chat", url: `http://127.0.0.1:${chatPort}/v1/chat/completions`, model: "m" },
    home: dir,
    system: "test",
    messages: [{ role: "user", content: "hi" }],
    tools: [],
  });
  assert.equal(llmOut.text, "Hello world!");

  // 2. chatgpt.ts (Responses API SSE)
  const gptSrv = createServer((_req, res) => {
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    res.write(`data: ${JSON.stringify({ type: "response.output_text.delta", delta: "Alpha" })}\r\n\n`);
    res.write(`data: ${JSON.stringify({ type: "response.output_text.delta", delta: "Beta" })}\n\r\n`);
    // Trailing response.completed at EOF without trailing \n\n.
    res.end(`data: ${JSON.stringify({ type: "response.completed", response: { model: "gpt-test", output: [] } })}`);
  });
  await new Promise<void>((r) => gptSrv.listen(0, "127.0.0.1", r));
  t.after(() => new Promise<void>((r) => gptSrv.close(() => r())));
  const gptPort = (gptSrv.address() as AddressInfo).port;

  saveChatGptCredentials(dir, {
    issuer: "https://auth.example",
    subject: "sub-1",
    email: null,
    client_id: "cid",
    ext_agent_host_id: "hid",
    id_token: null,
    access_token: "tok",
    refresh_token: "ref",
    token_type: "Bearer",
    expires_in: 3600,
    scopes: [CHATGPT_PLAN_SCOPE],
    saved_at: new Date().toISOString(),
  });
  const gptOut = await chatGptResponses({
    home: dir,
    model: "gpt-test",
    instructions: "be concise",
    input: "say it",
    endpoints: { responses: `http://127.0.0.1:${gptPort}/v1/responses` },
  });
  assert.equal(gptOut.text, "AlphaBeta");
  assert.equal(gptOut.model, "gpt-test");
});

// ------------------------------------------------------------------ P2-26

test("P2-26: parseJson handles trailing prose braces, leading non-JSON braces, fences, and escapes", () => {
  assert.deepEqual(
    parseJson('Here is the grade:\n{"verdict":"correct","score":1,"feedback":"Use $x^{2}$"}\nHope {that} helps!'),
    { verdict: "correct", score: 1, feedback: "Use $x^{2}$" },
  );
  assert.deepEqual(
    parseJson('Set {1, 2} was missing.\n{"verdict":"incorrect","score":0,"feedback":"Check {braces} and \\"quotes\\"."}'),
    { verdict: "incorrect", score: 0, feedback: 'Check {braces} and "quotes".' },
  );
  assert.deepEqual(
    parseJson('Sure:\n```json\n{"verdict":"partial","score":0.5,"feedback":"Halfway."}\n```\nNote {extra}.'),
    { verdict: "partial", score: 0.5, feedback: "Halfway." },
  );
  assert.deepEqual(
    parseJson('Unclosed { prefix {"verdict":"correct","score":1}'),
    { verdict: "correct", score: 1 },
  );
  assert.throws(() => parseJson("no braces at all"), (err: unknown) => err instanceof AiError && /expected JSON/.test(err.message));
  assert.throws(() => parseJson("{bad: json}"), (err: unknown) => err instanceof AiError && /bad JSON/.test(err.message));
});

// ------------------------------------------------------------------ P2-27

test("P2-27: viewQueueStamp detects writes with identical mtime via size/inode and realtime WS delivers them", async (t) => {
  const { e, dir } = await openTempEtude(t);
  const vdir = viewDir(dir, e.path);
  assert.equal(viewQueueStamp(vdir), "");

  pushViewCommand(vdir, { action: "go", route: "/stats" });
  const qFile = join(vdir, "commands.jsonl");
  const st1 = statSync(qFile);
  const stamp1 = viewQueueStamp(vdir);
  assert.equal(stamp1, `${st1.mtimeMs}:${st1.size}:${st1.ino}`);

  // Push a second command and pin mtime back to st1's exact timestamps (same-ms write).
  pushViewCommand(vdir, { action: "go", route: "/notes" });
  utimesSync(qFile, st1.atime, st1.mtime);
  const stamp2 = viewQueueStamp(vdir);
  assert.notEqual(stamp2, stamp1, "composite stamp must change when size changes despite identical mtime");

  // End-to-end check with attachRealtimeWs over WebSocket.
  const app = createApp(e, { localOnly: true });
  const srv = serve({ fetch: app.fetch, port: 0, hostname: "127.0.0.1" });
  await new Promise<void>((r) => (srv.listening ? r() : srv.once("listening", () => r())));
  const detach = attachRealtimeWs(srv, e, { localOnly: true });
  t.after(async () => {
    detach();
    await new Promise<void>((r) => srv.close(() => r()));
  });
  const port = (srv.address() as AddressInfo).port;
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/ws`);
  t.after(() => ws.close());

  await new Promise<void>((resolve, reject) => {
    ws.addEventListener("open", () => resolve(), { once: true });
    ws.addEventListener("error", () => reject(new Error("ws open failed")), { once: true });
  });

  const nextMsg = (pred: (m: any) => boolean) =>
    new Promise<any>((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error("ws timeout")), 5000);
      const onMsg = (ev: MessageEvent) => {
        const m = JSON.parse(String(ev.data));
        if (pred(m)) {
          clearTimeout(timer);
          ws.removeEventListener("message", onMsg);
          resolve(m);
        }
      };
      ws.addEventListener("message", onMsg);
    });

  const initP = nextMsg((m) => m.type === "view.init");
  ws.send(JSON.stringify({ type: "view.sub" }));
  await initP;

  const cmdP = nextMsg((m) => m.type === "view.commands" && m.commands.some((c: any) => c.route === "/browse"));
  const before = statSync(qFile);
  pushViewCommand(vdir, { action: "go", route: "/browse" });
  utimesSync(qFile, before.atime, before.mtime);
  const got = await cmdP;
  assert.equal(got.commands.at(-1).route, "/browse");
});

// ------------------------------------------------------------------ P3-11

test("P3-11: syncSubscribedCalendar prunes deleted upstream events and overrides without touching other calendars", async (t) => {
  const { e } = await openTempEtude(t);
  const localCal = e.calendar.listCalendars()[0];
  e.calendar.createEvent({
    calendarId: localCal.id,
    title: "Local Event",
    startAt: "2026-12-05",
    allDay: true,
  });

  const feedV1 = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "X-WR-CALNAME:Team Feed",
    "BEGIN:VEVENT",
    "UID:keep-1@example.org",
    "DTSTART;VALUE=DATE:20261201",
    "DTEND;VALUE=DATE:20261202",
    "SUMMARY:Keep Original",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:drop-1@example.org",
    "DTSTART;VALUE=DATE:20261202",
    "DTEND;VALUE=DATE:20261203",
    "SUMMARY:Will Be Deleted",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:rec-1@example.org",
    "DTSTART:20261203T100000Z",
    "DTEND:20261203T110000Z",
    "RRULE:FREQ=DAILY;COUNT=3",
    "SUMMARY:Recurring",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:rec-1@example.org",
    "RECURRENCE-ID:20261204T100000Z",
    "DTSTART:20261204T120000Z",
    "DTEND:20261204T130000Z",
    "SUMMARY:Override To Prune",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  const feedV2 = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "X-WR-CALNAME:Team Feed",
    "BEGIN:VEVENT",
    "UID:keep-1@example.org",
    "DTSTART;VALUE=DATE:20261201",
    "DTEND;VALUE=DATE:20261202",
    "SUMMARY:Keep Updated",
    "END:VEVENT",
    "BEGIN:VEVENT",
    "UID:rec-1@example.org",
    "DTSTART:20261203T100000Z",
    "DTEND:20261203T110000Z",
    "RRULE:FREQ=DAILY;COUNT=3",
    "SUMMARY:Recurring",
    "END:VEVENT",
    "END:VCALENDAR",
    "",
  ].join("\r\n");

  const feedEmpty = ["BEGIN:VCALENDAR", "VERSION:2.0", "X-WR-CALNAME:Team Feed", "END:VCALENDAR", ""].join("\r\n");

  let currentFeed = feedV1;
  const publicLookup = async () => [{ address: "93.184.216.34", family: 4 }];
  const fakeFetch = (async () => new Response(currentFeed, { status: 200, headers: { "content-type": "text/calendar" } })) as typeof fetch;

  const sub = await e.calendar.subscribe(
    { url: "https://example.org/team.ics" },
    { lookup: publicLookup, fetchImpl: fakeFetch },
  );
  assert.equal(sub.created, 4);
  assert.equal(sub.calendar.name, "Team Feed");
  assert.equal(e.calendar.listRawEvents({ calendarIds: [sub.calendar.id] }).length, 4);

  // Sync #2: drop-1 and the override are deleted upstream; keep-1 is updated.
  currentFeed = feedV2;
  const sync2 = await e.calendar.syncSubscribedCalendar(sub.calendar.id, { lookup: publicLookup, fetchImpl: fakeFetch });
  assert.equal(sync2.updated, 1);
  assert.equal(sync2.skipped, 1);
  const afterV2 = e.calendar.listRawEvents({ calendarIds: [sub.calendar.id] });
  assert.equal(afterV2.length, 2, "deleted upstream event and override must be pruned");
  assert.deepEqual(
    afterV2.map((x) => x.title).sort(),
    ["Keep Updated", "Recurring"],
  );
  // Local calendar must be untouched.
  assert.equal(e.calendar.listRawEvents({ calendarIds: [localCal.id] }).length, 1);

  // Sync #3: upstream becomes empty -> all subscribed events pruned.
  currentFeed = feedEmpty;
  await e.calendar.syncSubscribedCalendar(sub.calendar.id, { lookup: publicLookup, fetchImpl: fakeFetch });
  assert.equal(e.calendar.listRawEvents({ calendarIds: [sub.calendar.id] }).length, 0);
  assert.equal(e.calendar.listRawEvents({ calendarIds: [localCal.id] }).length, 1);

  // Manual importIcs does NOT prune existing events.
  e.calendar.importIcs({ calendarId: localCal.id, ics: feedV2 });
  assert.equal(e.calendar.listRawEvents({ calendarIds: [localCal.id] }).length, 3);
});

test("refreshControls honors selected non-default harness on a new chat", async (t) => {
  const { e, dir } = await openTempEtude(t);
  const makeAgent = (file: string, modelValue: string, modelName: string) => {
    const p = join(dir, file);
    writeFileSync(
      p,
      `
import { createInterface } from "node:readline";
const rl = createInterface({ input: process.stdin });
const send = (o) => process.stdout.write(JSON.stringify(o) + "\\n");
rl.on("line", (line) => {
  if (!line.trim()) return;
  const msg = JSON.parse(line);
  if (msg.method === "initialize") {
    send({ jsonrpc: "2.0", id: msg.id, result: { protocolVersion: 1, agentInfo: { name: ${JSON.stringify(file)}, version: "1" }, agentCapabilities: {} } });
  } else if (msg.method === "session/new") {
    send({
      jsonrpc: "2.0",
      id: msg.id,
      result: {
        sessionId: "s-" + ${JSON.stringify(file)},
        configOptions: [
          {
            id: "model",
            name: "Model",
            category: "model",
            currentValue: ${JSON.stringify(modelValue)},
            options: [{ value: ${JSON.stringify(modelValue)}, name: ${JSON.stringify(modelName)} }],
          },
        ],
      },
    });
  }
});
`,
    );
    return p;
  };
  const defScript = makeAgent("def-harness.mjs", "default-model", "Default model");
  const altScript = makeAgent("alt-harness.mjs", "provider:alternate-model", "Alternate model");
  e.updateSettings({
    ai: {
      ...e.settings().ai,
      agents: [
        { id: "h-default", name: "DefaultHarness", command: process.execPath, args: [defScript] },
        { id: "h-hermes", name: "HermesHarness", command: process.execPath, args: [altScript] },
      ],
    },
  });
  e.addAgentProfile({
    id: "multi",
    name: "Multi",
    brain: {
      kind: "external",
      agent: "h-default",
      harnesses: [
        { agent: "h-default", name: "Antigravity" },
        { agent: "h-hermes", name: "Hermes" },
      ],
    },
  });
  const app = createApp(e);
  const res = await app.request("http://localhost/api/agent/controls/refresh?profile=multi&harness=h-hermes", {
    method: "POST",
    headers: { "content-type": "application/json" },
  });
  assert.equal(res.status, 200, res.ok ? "refresh controls" : await res.text());
  const body = (await res.json()) as { controls: { id: string; currentValue: string; options: { value: string; name: string }[] }[] };
  assert.equal(body.controls.find((c) => c.id === "harness")?.currentValue, "h-hermes");
  const modelCtl = body.controls.find((c) => c.id === "model");
  assert.equal(modelCtl?.currentValue, "provider:alternate-model");
  assert.deepEqual(
    modelCtl?.options.map((o) => o.value),
    ["provider:alternate-model"],
  );
});
