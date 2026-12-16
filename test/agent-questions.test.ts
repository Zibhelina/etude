import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  normalizeElicitationForm,
  questionsFromToolArgs,
  summarizeQuestionAnswer,
  validateQuestionResponse,
} from "../src/core/agent-questions.ts";
import { Etude } from "../src/core/engine.ts";
import { agentFor, type AgentEvent, type AssistantContent } from "../src/core/agent.ts";
import { createApp } from "../src/server/app.ts";

async function waitFor(cond: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 20));
  }
  return true;
}

test("normalizeElicitationForm: single/multi options, (Recommended) cleaning, preview extraction, and companion Other pairing", () => {
  const form = normalizeElicitationForm({
    message: "Set up your deck",
    requestedSchema: {
      type: "object",
      properties: {
        question_0: {
          type: "string",
          title: "Card layout",
          oneOf: [
            {
              const: "(Recommended) Minimal",
              title: "(Recommended) Minimal",
              description: "Clean single face",
              _meta: { "_claude/askUserQuestionOption": { preview: "Front -> Back" } },
            },
            { const: "detailed", title: "Detailed (Recommended)" },
          ],
        },
        question_0_custom: {
          type: "string",
          title: "Custom layout",
          description: "Describe your layout",
        },
        questionSelectKey: {
          type: "string",
          title: "Difficulty",
          enum: ["easy", "hard"],
          enumNames: ["Easy", "Hard"],
        },
        questionWriteInKey: {
          type: "string",
          title: "Other difficulty",
        },
        q2_select: {
          type: "array",
          title: "Tags",
          minItems: 1,
          maxItems: 2,
          items: {
            anyOf: [
              { const: "grammar", title: "Grammar" },
              { const: "vocab", title: "Vocabulary" },
              { const: "listening", title: "Listening" },
            ],
          },
        },
        q2_write_in: {
          type: "string",
          title: "Extra tag",
        },
        meta_q: {
          type: "string",
          title: "Meta paired",
          enum: ["x", "y"],
        },
        meta_free: {
          type: "string",
          title: "Something else",
          _meta: { jetbrains: { air: { customAnswer: { questionId: "meta_q" } } } },
        },
        title_q: {
          type: "string",
          title: "Title paired",
          enum: ["a", "b"],
        },
        unrelated_key: {
          type: "string",
          title: "Write-in",
        },
        separate_q: {
          type: "string",
          title: "Separate required",
          enum: ["one", "two"],
        },
        separate_q_custom: {
          type: "string",
          title: "Required note",
        },
      },
      required: ["question_0", "separate_q_custom"],
    },
  });

  assert.ok(form);
  assert.equal(form.message, "Set up your deck");
  assert.equal(form.fields.length, 7);

  const [f0, f1, f2, f3, f4, f5, f6] = form.fields;
  assert.equal(f0.kind, "single");
  assert.equal(f0.required, true);
  assert.equal(f0.otherKey, "question_0_custom");
  assert.equal(f0.otherTitle, "Custom layout");
  assert.equal(f0.otherPlaceholder, "Describe your layout");
  assert.equal(f0.options[0].value, "(Recommended) Minimal");
  assert.equal(f0.options[0].label, "Minimal");
  assert.equal(f0.options[0].recommended, true);
  assert.equal(f0.options[0].preview, "Front -> Back");
  assert.equal(f0.options[1].value, "detailed");
  assert.equal(f0.options[1].label, "Detailed");
  assert.equal(f0.options[1].recommended, true);

  assert.equal(f1.kind, "single");
  assert.equal(f1.otherKey, "questionWriteInKey");

  assert.equal(f2.kind, "multi");
  assert.equal(f2.minItems, 1);
  assert.equal(f2.maxItems, 2);
  assert.equal(f2.otherKey, "q2_write_in");

  assert.equal(f3.kind, "single");
  assert.equal(f3.otherKey, "meta_free");

  assert.equal(f4.kind, "single");
  assert.equal(f4.otherKey, "unrelated_key");

  // Required string field must NOT be folded as optional Other.
  assert.equal(f5.kind, "single");
  assert.equal(f5.otherKey, undefined);
  assert.equal(f6.kind, "text");
  assert.equal(f6.key, "separate_q_custom");
  assert.equal(f6.required, true);
});

test("normalizeElicitationForm: text, number, integer, boolean, flat meta, and invalid schemas", () => {
  assert.equal(normalizeElicitationForm({ message: "Empty", requestedSchema: { type: "object", properties: {} } }), null);
  assert.equal(normalizeElicitationForm({ message: "Bad", requestedSchema: null }), null);

  assert.equal(normalizeElicitationForm({
    requestedSchema: { properties: { name: { type: "string" }, nested: { type: "object" } }, required: ["nested"] },
  }), null, "a required field cannot be silently dropped");

  const form = normalizeElicitationForm({
    message: "Details",
    requestedSchema: {
      type: "object",
      title: "Deck settings",
      properties: {
        name: { type: "string", title: "Name", minLength: 2, maxLength: 40, default: "Spanish" },
        limit: { type: "integer", title: "Daily new", minimum: 1, maximum: 100, default: 20 },
        retention: { type: "number", title: "Target retention", minimum: 0.7, maximum: 0.99 },
        shuffle: { type: "boolean", title: "Shuffle", default: false },
        pick: { type: "string", enum: ["a", "b"] },
        pick_note: { type: "string", _meta: { "jetbrains.air.customAnswer": { questionId: "pick" } } },
      },
      required: ["name", "limit", "shuffle"],
    },
  });
  assert.ok(form);
  assert.equal(form.title, "Deck settings");
  assert.deepEqual(
    form.fields.map((f) => f.kind),
    ["text", "number", "number", "boolean", "single"],
  );
  assert.equal(form.fields[1].kind === "number" && form.fields[1].integer, true);
  assert.equal(form.fields[2].kind === "number" && form.fields[2].integer, undefined);
  assert.equal(form.fields[4].kind === "single" && form.fields[4].otherKey, "pick_note");

  // Out-of-options defaultValue is stripped on single and filtered/capped on multi.
  const defaultsForm = normalizeElicitationForm({
    message: "Defaults",
    requestedSchema: {
      type: "object",
      properties: {
        badSingle: { type: "string", enum: ["a", "b"], default: "nope" },
        goodSingle: { type: "string", enum: ["a", "b"], default: "b" },
        mixedMulti: { type: "array", maxItems: 2, items: { enum: ["x", "y", "z"] }, default: ["nope", "x", "x", "y", "z"] },
        badMulti: { type: "array", items: { enum: ["x", "y"] }, default: ["nope"] },
      },
    },
  })!;
  assert.equal(defaultsForm.fields[0].kind === "single" && defaultsForm.fields[0].defaultValue, undefined);
  assert.equal(defaultsForm.fields[1].kind === "single" && defaultsForm.fields[1].defaultValue, "b");
  assert.deepEqual(defaultsForm.fields[2].kind === "multi" ? defaultsForm.fields[2].defaultValue : null, ["x", "y"]);
  assert.equal(defaultsForm.fields[3].kind === "multi" && defaultsForm.fields[3].defaultValue, undefined);
});

test("optional multiple-choice fields only enforce minItems when supplied", () => {
  const form = normalizeElicitationForm({
    requestedSchema: {
      properties: {
        pace: { type: "string", enum: ["steady", "fast"] },
        topics: { type: "array", items: { enum: ["verbs", "nouns"] }, minItems: 2 },
      },
      required: ["pace"],
    },
  })!;
  const action = "accept";
  const content = { pace: "steady" };
  assert.deepEqual(validateQuestionResponse(form, { action, content }), { action, content });
  assert.equal(validateQuestionResponse(form, { action, content: { ...content, topics: [] } }), null);
  assert.equal(validateQuestionResponse(form, { action, content: { ...content, topics: ["verbs"] } }), null);
});

test("validateQuestionResponse and summarizeQuestionAnswer", () => {
  const form = normalizeElicitationForm({
    message: "Setup",
    requestedSchema: {
      type: "object",
      properties: {
        mode: { type: "string", title: "Mode", oneOf: [{ const: "fast", title: "Fast" }, { const: "deep", title: "Deep" }] },
        mode_other: { type: "string", title: "Other" },
        tags: { type: "array", title: "Tags", minItems: 1, maxItems: 2, items: { enum: ["a", "b", "c"] } },
        tags_other: { type: "string", title: "Other" },
        count: { type: "integer", title: "Count", minimum: 1, maximum: 10 },
        ok: { type: "boolean", title: "Confirm" },
      },
      required: ["mode", "tags", "count", "ok"],
    },
  })!;

  assert.deepEqual(validateQuestionResponse(form, { action: "decline" }), { action: "decline" });
  assert.deepEqual(validateQuestionResponse(form, { action: "cancel" }), { action: "cancel" });
  assert.equal(validateQuestionResponse(form, { action: "nope" }), null);
  assert.equal(validateQuestionResponse(form, { action: "accept", content: null }), null);

  // Other text satisfies required on single and multi.
  const valid = validateQuestionResponse(form, {
    action: "accept",
    content: { mode_other: "  balanced  ", tags: ["a"], tags_other: "extra", count: 5, ok: true },
  });
  assert.deepEqual(valid, {
    action: "accept",
    content: { mode_other: "balanced", tags: ["a"], tags_other: "extra", count: 5, ok: true },
  });

  // Invalid cases.
  assert.equal(validateQuestionResponse(form, { action: "accept", content: { mode: "fast", mode_other: "deep", tags: ["a"], count: 5, ok: true } }), null);
  assert.equal(validateQuestionResponse(form, { action: "accept", content: { mode: "unknown", tags: ["a"], count: 5, ok: true } }), null);
  assert.equal(validateQuestionResponse(form, { action: "accept", content: { mode: "fast", tags: ["a", "b", "c"], count: 5, ok: true } }), null);
  assert.equal(validateQuestionResponse(form, { action: "accept", content: { mode: "fast", tags: [], count: 5, ok: true } }), null);
  assert.equal(validateQuestionResponse(form, { action: "accept", content: { mode: "fast", tags: ["a"], count: 2.5, ok: true } }), null);
  assert.equal(validateQuestionResponse(form, { action: "accept", content: { mode: "fast", tags: ["a"], count: 11, ok: true } }), null);
  assert.equal(validateQuestionResponse(form, { action: "accept", content: { mode: "fast", tags: ["a"], count: 5, ok: "yes" } }), null);
  assert.equal(validateQuestionResponse(form, { action: "accept", content: { mode: "fast", tags: ["a"], count: 5, ok: true, stray: 1 } }), null);

  assert.deepEqual(summarizeQuestionAnswer(form, { action: "decline" }), {
    output: "The user skipped this question.",
  });
  const sum = summarizeQuestionAnswer(form, valid!);
  assert.equal(sum.chose, "balanced, a, extra, 5, ✓");
  assert.match(sum.output, /Yes/);
  assert.match(sum.output, /Mode: balanced/);
  assert.match(sum.output, /Tags: a, extra/);
});

test("questionsFromToolArgs validates and converts ask_question tool payloads", () => {
  assert.equal(questionsFromToolArgs({}), null);
  assert.equal(questionsFromToolArgs({ questions: [] }), null);
  assert.equal(questionsFromToolArgs({ questions: [{ question: "Hi", options: [] }] }), null);

  const level = { question: "What level?", options: [{ label: "A" }, { label: "B" }] };
  assert.equal(questionsFromToolArgs({ questions: [
    { ...level, header: "Math" },
    { ...level, header: "Science", question: " What level? " },
  ] }), null, "duplicate normalized questions would overwrite the first answer");
  assert.equal(questionsFromToolArgs({ questions: [{ ...level, options: Array(13).fill({ label: "A" }) }] }), null);
  assert.equal(questionsFromToolArgs({ questions: Array.from({ length: 9 }, (_, i) => ({ ...level, question: String(i) })) }), null);

  const built = questionsFromToolArgs({
    questions: [
      {
        header: "Style",
        question: "Which card style?",
        options: [
          { label: "Cloze (Recommended)", description: "Fill in the blank" },
          { label: "Basic", description: "Front/back" },
        ],
      },
      {
        question: "Focus areas?",
        multiSelect: true,
        allowOther: false,
        options: [{ label: "Listening" }, { label: "Speaking", recommended: true }],
      },
    ],
  });
  assert.ok(built);
  assert.equal(built.prompt.fields.length, 2);
  const [f0, f1] = built.prompt.fields;
  assert.equal(f0.kind, "single");
  assert.equal(f0.header, "Style");
  assert.equal(f0.otherKey, "q_0_other");
  assert.equal(f0.options[0].label, "Cloze");
  assert.equal(f0.options[0].recommended, true);

  assert.equal(f1.kind, "multi");
  assert.equal(f1.otherKey, undefined);
  assert.equal(f1.options[1].recommended, true);
});

async function fakeChatModel(steps: { text?: string; calls?: { name: string; args: unknown }[] }[]) {
  const bodies: any[] = [];
  let i = 0;
  const server = createServer(async (req: IncomingMessage, res: ServerResponse) => {
    let raw = "";
    for await (const c of req) raw += c;
    const body = JSON.parse(raw || "{}");
    const isTitle = /name chat conversations/.test(body.instructions ?? body.messages?.[0]?.content ?? "");
    if (!isTitle) bodies.push(body);
    const step = isTitle ? { text: "Chat" } : steps[Math.min(i++, steps.length - 1)];
    res.writeHead(200, { "Content-Type": "text/event-stream" });
    const send = (o: unknown) => res.write(`data: ${JSON.stringify(o)}\n\n`);
    if (step.text) send({ model: "fake-chat", choices: [{ delta: { content: step.text } }] });
    (step.calls ?? []).forEach((c, k) => {
      send({
        choices: [
          {
            delta: {
              tool_calls: [{ index: k, id: `qcall_${i}_${k}`, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args) } }],
            },
          },
        ],
      });
    });
    send({ choices: [{ delta: {}, finish_reason: step.calls ? "tool_calls" : "stop" }] });
    res.write("data: [DONE]\n\n");
    res.end();
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return { base, bodies, close: () => new Promise<void>((r) => server.close(() => r())) };
}

test("built-in ask_question tool + POST /api/agent/turns/:turn/answer (200/400/404, skip, headless guard)", async () => {
  const fake = await fakeChatModel([
    // Turn 1 (with view): model asks a question, user accepts via HTTP route.
    {
      calls: [
        {
          name: "ask_question",
          args: {
            questions: [
              {
                header: "Format",
                question: "Which deck format?",
                options: [
                  { label: "Basic", description: "Front and back", recommended: true },
                  { label: "Cloze", description: "Fill in the blank" },
                ],
              },
            ],
          },
        },
      ],
    },
    { text: "Great, using Basic." },
    // Turn 2 (with view): model asks, user skips via HTTP route.
    {
      calls: [
        {
          name: "ask_question",
          args: {
            questions: [{ question: "Add audio?", options: [{ label: "Yes" }, { label: "No" }] }],
          },
        },
      ],
    },
    { text: "Skipped audio." },
    // Turn 3 (without view / headless): ask_question is not offered in tool specs.
    { text: "Headless reply." },
  ]);

  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-questions-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  e.updateSettings({
    ai: {
      ...e.settings().ai,
      assistantEnabled: true,
      feedback: { kind: "openai-chat", url: `${fake.base}/v1/chat/completions`, model: "fake-chat" },
      decision: null,
    },
  });
  const app = createApp(e);
  const a = agentFor(e);

  try {
    const conv = a.createConversation("custom:fake-chat");

    // 404 when no turn is waiting.
    const missingRes = await app.request("/api/agent/turns/nonexistent/answer", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId: "c1", action: "decline" }),
    });
    assert.equal(missingRes.status, 404);

    // Turn 1: accept via HTTP route, plus 400 on invalid response first.
    let turnId = "";
    let waiting: any = null;
    const events: AgentEvent[] = [];
    const done1 = a.send(conv.id, { text: "make a deck", view: { path: "/" } }, (ev) => {
      events.push(ev);
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    assert.ok(fake.bodies[0].tools.some((t: any) => t.function.name === "ask_question"));

    const badRes = await app.request(`/api/agent/turns/${turnId}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId: waiting.id, action: "accept", content: { q_0: "InvalidOption" } }),
    });
    assert.equal(badRes.status, 400);

    const wrongCallRes = await app.request(`/api/agent/turns/${turnId}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId: "wrong-id", action: "decline" }),
    });
    assert.equal(wrongCallRes.status, 404);

    const okRes = await app.request(`/api/agent/turns/${turnId}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId: waiting.id, action: "accept", content: { q_0: "Basic" } }),
    });
    assert.equal(okRes.status, 200);
    assert.deepEqual(await okRes.json(), { ok: true });

    const msg1 = await done1;
    const c1 = msg1.content as AssistantContent;
    assert.equal(c1.text, "Great, using Basic.");
    const tool1 = c1.items.find((i) => i.type === "tool") as any;
    assert.equal(tool1.tool, "ask_question");
    assert.equal(tool1.status, "done");
    assert.equal(tool1.chose, "Basic");
    assert.equal(tool1.question, undefined);
    const toolResult1 = JSON.parse(fake.bodies[1].messages.at(-1).content);
    assert.deepEqual(toolResult1, { answered: true, answers: { "Which deck format?": "Basic" } });

    // Turn 2: skip via HTTP route.
    waiting = null;
    const done2 = a.send(conv.id, { text: "more", view: { path: "/" } }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    const skipRes = await app.request(`/api/agent/turns/${turnId}/answer`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ callId: waiting.id, action: "decline" }),
    });
    assert.equal(skipRes.status, 200);
    const msg2 = await done2;
    const c2 = msg2.content as AssistantContent;
    assert.equal(c2.text, "Skipped audio.");
    const tool2 = c2.items.find((i) => i.type === "tool") as any;
    assert.equal(tool2.status, "denied");
    assert.equal(tool2.chose, undefined);
    assert.equal(tool2.status, "denied");
    assert.equal(tool2.skipped, true);
    const toolResult2 = JSON.parse(fake.bodies[3].messages.at(-1).content);
    assert.deepEqual(toolResult2, { answered: false, skipped: true });

    // Turn 3: headless (no view) does not advertise ask_question.
    const msg3 = await a.send(conv.id, { text: "headless" });
    assert.equal((msg3.content as AssistantContent).text, "Headless reply.");
    assert.equal(fake.bodies[4].tools.some((t: any) => t.function.name === "ask_question"), false);
  } finally {
    e.close();
    await fake.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("ask_question: multi-question label, assistantEnabled=false cancel, and view+autoConfirm guard", async () => {
  const fake = await fakeChatModel([
    // Turn 1: 2 questions -> item.label falls back to first question text.
    {
      calls: [
        {
          name: "ask_question",
          args: {
            questions: [
              { question: "First question?", options: [{ label: "A" }, { label: "B" }] },
              { question: "Second question?", multiSelect: true, options: [{ label: "X" }, { label: "Y" }] },
            ],
          },
        },
      ],
    },
    { text: "Got both." },
    // Turn 2: assistant disabled while waiting -> answerQuestion resolves cancel; turn stops before any next model call.
    {
      calls: [
        {
          name: "ask_question",
          args: {
            questions: [{ question: "Continue?", options: [{ label: "Yes" }, { label: "No" }] }],
          },
        },
      ],
    },
    // Turn 3: view + autoConfirm: true -> refuses without blocking.
    {
      calls: [
        {
          name: "ask_question",
          args: {
            questions: [{ question: "Blocked?", options: [{ label: "Yes" }] }],
          },
        },
      ],
    },
    { text: "Proceeded without asking." },
  ]);

  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-questions-edge-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  e.updateSettings({
    ai: {
      ...e.settings().ai,
      assistantEnabled: true,
      feedback: { kind: "openai-chat", url: `${fake.base}/v1/chat/completions`, model: "fake-chat" },
      decision: null,
    },
  });
  const a = agentFor(e);

  try {
    const conv = a.createConversation("custom:fake-chat");

    // 1. Multi-question label + structured answers.
    let turnId = "";
    let waiting: any = null;
    const done1 = a.send(conv.id, { text: "two qs", view: { path: "/" } }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    assert.equal(waiting.label, "First question?");
    assert.equal(
      a.answerQuestion(turnId, waiting.id, { action: "accept", content: { q_0: "B", q_1: ["X"], q_1_other: "Z" } }),
      true,
    );
    const c1 = (await done1).content as AssistantContent;
    assert.equal(c1.text, "Got both.");
    const tool1 = c1.items.find((i) => i.type === "tool") as any;
    assert.equal(tool1.label, "First question?");
    assert.deepEqual(JSON.parse(fake.bodies[1].messages.at(-1).content), {
      answered: true,
      answers: { "First question?": "B", "Second question?": ["X", "Z"] },
    });

    // 2. assistantEnabled === false while question is waiting resolves cancel.
    waiting = null;
    const done2 = a.send(conv.id, { text: "disable mid-turn", view: { path: "/" } }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: false } });
    assert.equal(a.answerQuestion(turnId, waiting.id, { action: "accept", content: { q_0: "Yes" } }), true);
    const c2 = (await done2).content as AssistantContent;
    const tool2 = c2.items.find((i) => i.type === "tool") as any;
    assert.equal(tool2.status, "denied");
    assert.equal(tool2.chose, undefined);
    assert.equal(tool2.skipped, undefined, "a cancelled question isn't shown as skipped");
    assert.match(c2.error ?? "", /assistant is off/i);

    // 3. Re-enable assistant: view + autoConfirm: true refuses ask_question without blocking.
    e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true } });
    const c3 = (await a.send(conv.id, { text: "auto", view: { path: "/" }, autoConfirm: true })).content as AssistantContent;
    assert.equal(c3.text, "Proceeded without asking.");
    assert.match(fake.bodies.at(-1).messages.at(-1).content, /not available/i);
  } finally {
    e.close();
    await fake.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
