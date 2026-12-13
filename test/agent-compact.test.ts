import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { agentFor } from "../src/core/agent.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";

async function setup(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-compact-"));
  const e = await Etude.open(join(home, "etude.db"), { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  const app = createApp(e);
  const agent = agentFor(e);
  const chat = agent.createConversation();
  const add = (role: string, content: unknown, snapshot: string | null = null) => Number(agent.store.run(
    "INSERT INTO agent_messages (conversation_id, role, content, created, snapshot) VALUES (?, ?, ?, ?, ?)",
    chat.id, role, JSON.stringify(content), chat.created, snapshot,
  ).lastInsertRowid);
  return { app, agent, chat, add, home, path: `/api/agent/conversations/${chat.id}` };
}

test("compact Ask history preserves visible items and undo, defers work and leaves the full contract intact", async (t) => {
  const { app, agent, chat, add, home, path } = await setup(t);
  const snapshot = join(home, "undo.db");
  writeFileSync(snapshot, "");
  const large = "detail".repeat(16000);
  const text = "Visible α\n```widget\n{\"file\":\"demo.html\"}\n```";
  const items = [
    { type: "plan", entries: [{ content: "Plan", status: "completed" }] },
    { type: "thought", text: large, ms: 2100 },
    { type: "tool", id: "one", tool: "acp", label: large, status: "error", output: large, diffs: [{ path: "a", oldText: null, newText: large }] },
    { type: "ui", action: "navigate", path: "/study" },
    { type: "text", text },
    { type: "steer", text: "More", attachments: [] },
    { type: "thought", text: "  ", ms: 30 },
    { type: "tool", id: "two", tool: "etude_help", label: "help", lookup: true, status: "done", output: large },
    { type: "thought", text: "single thought", ms: 780 },
  ];
  add("user", { text: "Question", attachments: [], btw: { from: "source", title: "Side", context: "hidden" } });
  const id = add("assistant", { text, items, llm: [{ role: "tool", content: large }], shown: { "demo.html": "copy" }, changed: true, changes: ["created deck"], cut: true }, snapshot);
  add("assistant", { text: "Legacy" });
  const full = await (await app.request(path)).json();
  const compact = await (await app.request(`${path}?compact=1`)).json();
  assert.ok(JSON.stringify(compact).length < JSON.stringify(full).length / 100);
  assert.deepEqual(compact.messages[0].content.btw, { from: "source", title: "Side" });
  const reply = compact.messages[1];
  assert.equal(reply.canUndo, true);
  assert.equal(reply.snapshot, "undo.db");
  assert.equal(reply.content.deferredWork, true);
  assert.equal(reply.content.text, text);
  assert.deepEqual(reply.content.changes, ["created deck"]);
  assert.equal(reply.content.cut, true);
  assert.equal(reply.content.llm, undefined);
  assert.equal(reply.content.shown, undefined);
  const summary = reply.content.items;
  for (const i of [0, 3, 4, 5]) assert.deepEqual(summary[i], items[i]);
  assert.equal(summary[1].ms, 2100);
  assert.equal(summary[1].deferred, true);
  assert.equal(summary[2].status, "error");
  assert.equal(summary[6].deferred, undefined);
  assert.equal(summary[7].lookup, true);
  assert.equal(summary[8].deferred, true);
  assert.deepEqual(compact.messages[2].content.items, [{ type: "text", text: "Legacy" }]);
  assert.equal(compact.messages[2].content.deferredWork, undefined);
  assert.equal(agent.searchConversations("Visible")[0].id, chat.id);
  const work = await (await app.request(`${path}/messages/${id}/work?created=${encodeURIComponent(chat.created)}`)).json();
  assert.deepEqual(work.items, [null, items[1], items[2], null, null, null, null, null, items[8]]);
  assert.deepEqual((await (await app.request(`${path}?compact=0`)).json()), full);
  assert.deepEqual(full.messages[1].content.items, items);
  assert.equal(full.messages[1].content.llm[0].content.length, large.length);
});

test("work is scoped to the exact saved assistant reply, even after row id reuse", async (t) => {
  const { app, agent, chat, add, path } = await setup(t);
  const user = add("user", { text: "Question", attachments: [] });
  const id = add("assistant", { items: [{ type: "thought", text: "body", ms: 1000 }] });
  const other = agent.createConversation();
  const url = (base: string, message: number) => `${base}/messages/${message}/work?created=${encodeURIComponent(chat.created)}`;
  assert.equal((await app.request(url(path, id))).status, 200);
  assert.equal((await app.request(url(path, user))).status, 404);
  assert.equal((await app.request(url(`/api/agent/conversations/${other.id}`, id))).status, 404);
  agent.store.run("UPDATE agent_messages SET created = ? WHERE id = ?", "replacement", id);
  assert.equal((await app.request(url(path, id))).status, 404);
});
