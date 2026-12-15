import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parseInvocation, run } from "../src/cli/run.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { lectureBlocks } from "../src/core/lecture.ts";
import { checkBlocks } from "../src/core/notes-edit.ts";

const sections = [{ heading: "Phase changes", points: ["Water evaporates.", "Vapor condenses."] }];
const visual = { kind: "graph", title: "Evaporation", nodes: [{ id: "a", label: "Water" }, { id: "b", label: "Vapor" }], edges: [{ from: "a", to: "b", label: "Heat" }] };
for (const summary of [true, false]) for (const visuals of [true, false]) {
  test(`lecture output selection: summary=${summary}, visuals=${visuals}`, () => {
    const { blocks, warnings } = lectureBlocks(JSON.stringify({ sections, visual }), { summary, visuals });
    assert.deepEqual(warnings, []);
    assert.deepEqual(blocks.map(b => b.type), [...(summary ? ["heading", "bulletList"] : []), ...(visuals ? ["htmlEmbed"] : [])]);
    if (blocks.length) assert.equal(checkBlocks(blocks).length, blocks.length);
  });
}
test("a broken diagram does not throw away the written notes", () => {
  const result = lectureBlocks(JSON.stringify({ sections, visual: { kind: "graph", script: "invalid" } }), { summary: true, visuals: true });
  assert.deepEqual(result.blocks.map(b => b.type), ["heading", "bulletList"]);
  assert.deepEqual(result.warnings, ["Skipped an invalid Etudim diagram."]);
  assert.deepEqual(result.warningCodes, ["invalidDiagram"]);
  assert.throws(() => lectureBlocks("not json", { summary: true, visuals: false }), /unreadable/);
});

test("lecture CLI and HTTP validate before sending, require consent and never offer tools", async t => {
  const home = mkdtempSync(join(tmpdir(), "etude-lecture-"));
  const e = await Etude.open(join(home, "test.db"), { home, requireAiConsent: true });
  t.after(() => { e.close(); rmSync(home, { recursive: true, force: true }); });
  const endpoint = "https://model.example.test/v1/chat/completions";
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, decision: null, feedback: { kind: "openai-chat", url: endpoint, model: "test" } } });
  const app = createApp(e);
  const post = (transcript: unknown, summary = true) => app.request("/api/agent/lecture", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ transcript, summary }),
  });
  const transcript = "Water evaporates. Vapor condenses.";
  const cli = async (input: string, ...args: string[]) => {
    let out = "", err = "";
    const code = await run(["note", "lecture", ...args], {
      env: { ETUDE_HOME: home }, isTTY: false, stdin: () => input, stdout: s => { out += s; }, stderr: s => { err += s; },
    }, { etude: e });
    return { code, data: JSON.parse(out || err) };
  };
  const inv = parseInvocation(["note", "lecture", "--visuals"]);
  assert.ok(inv);
  assert.ok(agentRefusal({ ...inv, attachmentDir: home }));
  assert.ok(mcpRefusal(inv.cmd, inv.values, inv.named));
  let modelReply = JSON.stringify({ sections, visual });
  const requests: { tools?: unknown; messages: { content: string }[] }[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, init: RequestInit) => {
    assert.equal(url, endpoint);
    requests.push(JSON.parse(String(init.body)));
    const chunk = { choices: [{ delta: { content: modelReply }, finish_reason: "stop" }] };
    return new Response(`data: ${JSON.stringify(chunk)}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  });
  for (const bad of [" ", null, 3, "x".repeat(120001)]) assert.equal((await post(bad)).status, 400);
  assert.equal((await post(transcript, false)).status, 400);
  assert.equal((await cli(" ")).code, 4);
  assert.equal((await post(transcript)).status, 409);
  assert.equal((await cli(transcript)).code, 5);
  assert.equal(requests.length, 0);
  e.agreeToAi("model.example.test");
  const response = await post(transcript);
  assert.equal(response.status, 200);
  assert.deepEqual(await response.json(), lectureBlocks(JSON.stringify({ sections }), { summary: true, visuals: false }));
  for (const flag of ["--visuals", "--visuals-only"]) {
    const result = await cli(transcript, flag);
    assert.equal(result.code, 0);
    assert.deepEqual(result.data.blocks.map((b: { type: string }) => b.type),
      flag === "--visuals" ? ["heading", "bulletList", "htmlEmbed"] : ["htmlEmbed"]);
  }
  assert.equal(requests.length, 3);
  modelReply = "{}";
  const empty = await cli(transcript, "--visuals");
  assert.equal(empty.code, 0);
  assert.deepEqual(empty.data.warningCodes, ["noNotes", "noDiagram"]);
  assert.deepEqual(empty.data.warnings, ["The model returned no usable lecture notes.", "No diagram was suggested for this lecture."]);
  modelReply = "not json";
  const unreadable = await post(transcript);
  assert.equal(unreadable.status, 502);
  assert.deepEqual(await unreadable.json(), { code: "lecture_unreadable", error: "The model returned unreadable lecture notes. Try a model with JSON support." });
  const failed = await cli(transcript);
  assert.equal(failed.code, 6);
  assert.equal(failed.data.code, "external");
  assert.match(failed.data.error, /unreadable lecture notes/);
  for (const body of requests) {
    assert.equal(body.tools, undefined);
    assert.equal(body.messages.at(-1)?.content, transcript);
  }
});
