import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";
import { run } from "../src/cli/run.ts";

const local = { kind: "openai-chat" as const, model: "test", url: "http://127.0.0.1:9/chat", vision: true };
const png = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";
const sketch = { image: `data:image/png;base64,${png}` };

async function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-grading-"));
  const e = await Etude.open(join(home, "etude.db"), { home });
  t.after(() => { e.close(); rmSync(home, { recursive: true, force: true }); });
  const calls: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: unknown) => {
    calls.push(String(url));
    return new Response("offline", { status: 503 });
  });
  e.updateSettings({ ai: { ...e.settings().ai, decision: null, feedback: local, autoFeedback: "always" } });
  function card(id: string, type: string, fields: Record<string, unknown>) {
    e.upsertItem({ id, type, deck: "Practice", fields: { prompt: "One?", ...fields } });
    return e.item(id).cards[0].id;
  }
  const free = card("q.free", "free", { reference: "One" });
  const draw = card("q.draw", "draw", { reference: "One line" });
  const typed = card("q.typed", "typed", { answers: ["one"] });
  const code = card("q.code", "code", { language: "python", reference: "return 1" });
  const js = card("q.js", "code", { language: "js", tests: [["one()", 1]] });
  return { e, home, calls, free, draw, typed, code, js };
}

test("grading off saves free, draw and deferred code for comparison without any AI or implicit ratings", async (t) => {
  const { e, free, draw, code, calls } = await setup(t);
  assert.equal(e.settings().ai.gradingEnabled, false);
  for (const [id, answer, reference] of [[free, "my answer", "One"], [draw, sketch, "One line"], [code, "pass", "return 1"]] as const) {
    const r = await e.submit(id, 4, answer, { practice: true });
    assert.ok(r.attemptId);
    assert.deepEqual(r.grade, { score: null, verdict: "ungraded", suggested: null, grader: { kind: "self" }, selfReview: true });
    assert.equal(r.key.reference, reference);
    assert.equal(r.wantsFeedback, false);
    assert.equal(r.retry, null);
    const row = e.db.get("SELECT * FROM attempts WHERE id = ?", r.attemptId)!;
    assert.equal(row.practice, 1);
    assert.deepEqual(JSON.parse(row.grade), r.grade);
    const saved = JSON.parse(row.answer);
    if (id === draw) {
      assert.match(saved.image, /^media:answers\//);
      assert.deepEqual(Buffer.from(e.readMediaFile(saved.image.slice(6))!), Buffer.from(png, "base64"));
    } else assert.equal(saved, answer);
    await assert.rejects(e.feedback(r.attemptId), /off/);
  }
  assert.equal(e.db.all("SELECT id FROM reviews").length, 0);
  assert.equal((await e.watchGrade(free, 4, "One", { ai: true })).grade.selfReview, true);
  assert.equal(e.db.all("SELECT id FROM attempts").length, 3);
  assert.match(String((await e.testAi()).verdictError), /off/);
  assert.deepEqual(calls, []);
});

test("local scripts still grade; always-feedback, manual feedback and edits obey independent gates", async (t) => {
  const { e, js, typed, calls } = await setup(t);
  for (const n of [1, 2]) {
    const r = await e.submit(js, 1, `function one() { return ${n}; }`);
    assert.equal(r.grade.grader.kind, "script");
    assert.equal(r.grade.score, n === 1 ? 1 : 0);
    assert.equal(r.wantsFeedback, false);
    assert.equal((await e.feedback(r.attemptId!)).feedback, r.grade.feedback, "local feedback stays readable");
  }
  const r = await e.submit(typed, 2, "one");
  assert.equal(r.grade.score, 1);
  assert.equal(r.wantsFeedback, false);
  await assert.rejects(e.feedback(r.attemptId!), /off/);
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true } });
  await assert.rejects(e.suggestItemEdit("q.free", "Shorten"), /off/);
  e.updateSettings({ ai: { ...e.settings().ai, gradingEnabled: true, assistantEnabled: false } });
  await assert.rejects(e.suggestItemEdit("q.free", "Shorten"), /off/);
  assert.equal((await e.submit(typed, 2, "one")).wantsFeedback, true);
  const optedOut = await e.submit(typed, 2, "one", { noAi: true });
  assert.equal(optedOut.grade.score, 1);
  assert.equal(optedOut.wantsFeedback, false);
  await assert.rejects(e.feedback(optedOut.attemptId!), /off/);
  assert.deepEqual(calls, []);
});

test("missing credentials or image capability bypass the provider; real failures retain diagnostics and the answer", async (t) => {
  const { e, free, draw, typed, calls } = await setup(t);
  e.updateSettings({ ai: { ...e.settings().ai, gradingEnabled: true, assistantEnabled: true, feedback: { ...local, apiKeyEnv: "ETUDE_TEST_MISSING_GRADING_CREDENTIAL" } } });
  const r = await e.submit(free, 1, "one");
  assert.equal(r.grade.selfReview, true);
  assert.equal(r.grade.grader.error, undefined);
  assert.equal(r.wantsFeedback, false);
  assert.equal((await e.submit(typed, 1, "one")).wantsFeedback, false);
  await assert.rejects(e.suggestItemEdit("q.free", "Shorten"), /unavailable/);
  e.updateSettings({ ai: { ...e.settings().ai, feedback: { ...local, vision: false } } });
  assert.equal((await e.submit(draw, 1, sketch)).grade.selfReview, true);
  assert.deepEqual(calls, []);
  const failed = await e.submit(free, 1, "one");
  assert.deepEqual(calls, [local.url]);
  assert.equal(failed.grade.selfReview, true);
  assert.match(failed.grade.grader.error!, /503/);
  assert.equal(failed.wantsFeedback, false);
  assert.equal(JSON.parse(e.db.get("SELECT answer FROM attempts WHERE id = ?", failed.attemptId)!.answer), "one");
});

test("an unconsented decision never falls through to chat; a failed decision cannot send to unavailable feedback", async (t) => {
  const { e, free, calls } = await setup(t);
  e.requireAiConsent = true;
  const key = "ETUDE_TEST_GRADING_DECISIONS_KEY";
  const before = process.env[key];
  process.env[key] = "test";
  t.after(() => void (before === undefined ? delete process.env[key] : (process.env[key] = before)));
  const decision = { kind: "openrouter-decisions" as const, url: "https://decision.example.test/grade", apiKeyEnv: key, model: "test" };
  e.updateSettings({ ai: { ...e.settings().ai, gradingEnabled: true, decision } });
  const r = await e.submit(free, 1, "one");
  assert.equal(r.grade.selfReview, true);
  assert.equal(r.grade.grader.error, undefined);
  assert.equal(r.wantsFeedback, false);
  assert.deepEqual(calls, []);
  e.agreeToAi("decision.example.test");
  e.updateSettings({ ai: { ...e.settings().ai, feedback: { ...local, url: "https://unconfigured.example.test/chat" } } });
  e.agreeToAi("unconfigured.example.test");
  const failed = await e.submit(free, 1, "one");
  assert.match(failed.grade.grader.error!, /503/);
  assert.equal(failed.wantsFeedback, false);
  assert.deepEqual(calls, [decision.url]);
});

test("noAi on submit and record survives a separate feedback request; rating links the saved attempt", async (t) => {
  const { e, free, calls } = await setup(t);
  e.updateSettings({ ai: { ...e.settings().ai, gradingEnabled: true } });
  const app = createApp(e);
  const post = (path: string, body: unknown) => app.request(`/api/study/${path}`, { method: "POST", headers: { "content-type": "application/json", host: "localhost" }, body: JSON.stringify(body) });
  for (const path of ["submit", "record"]) {
    const response = await post(path, { cardId: free, seed: 5, answer: "one", noAi: true });
    assert.equal(response.status, 200);
    const r = await response.json() as any;
    assert.ok(r.attemptId);
    assert.equal(r.grade.selfReview, true);
    assert.equal(r.key.reference, "One");
    if (path === "record") assert.equal(r.reviewId, null);
    else assert.equal(r.wantsFeedback, false);
    assert.equal((await post("feedback", { attemptId: r.attemptId })).status, 403);
    assert.equal((await post("rate", { cardId: free, rating: 2, attemptId: r.attemptId })).status, 200);
  }
  assert.equal(e.db.all("SELECT id FROM reviews WHERE rating = 2").length, 2);
  assert.equal(e.db.all("SELECT id FROM attempts").length, 2);
  assert.deepEqual(calls, []);
});

test("study submit --no-ai overrides --feedback and study answer --no-ai waits for a rating", async (t) => {
  const { e, free, home, calls } = await setup(t);
  e.updateSettings({ ai: { ...e.settings().ai, gradingEnabled: true } });
  for (const cmd of ["submit", "answer"]) {
    let out = "", err = "";
    const args = ["study", cmd, String(free), "--seed", "3", "--answer", "one", "--no-ai"];
    if (cmd === "submit") args.push("--feedback");
    const code = await run(args, { stdout: s => (out += s), stderr: s => (err += s), stdin: () => "", isTTY: false, env: { ETUDE_HOME: home } });
    assert.equal(code, 0, err);
    const r = JSON.parse(out);
    assert.ok(r.attemptId);
    assert.equal(r.grade.selfReview, true);
    assert.equal(r.feedbackError, undefined);
    if (cmd === "answer") assert.equal(r.needsRating, true);
  }
  assert.deepEqual(calls, []);
});
