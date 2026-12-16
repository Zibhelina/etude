import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import "../src/cli/registry.ts";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import * as agent from "../src/core/agent.ts";
import { btwQuestion, MODEL_COMMANDS, withClear } from "../src/core/agent-commands.ts";
import {
  cleanTitle,
  compactableMessages,
  compactionTranscript,
  historySize,
  sanitizeLlmHistory,
  shownMessage,
  sideChatContext,
  titleTranscript,
} from "../src/core/agent-history.ts";
import type { LlmMessage } from "../src/core/agent-llm.ts";
import type { AcpTurnHandlers } from "../src/core/acp.ts";
import { acpToolOutput, sessionOptionsOf } from "../src/core/agent-acp-turn.ts";
import { commandCatalog } from "../src/core/agent-command-adapter.ts";
import { savedExchanges } from "../src/core/agent-model-turn.ts";
import { executeTool, isReadOnly, type ToolHost } from "../src/core/agent-tool-runner.ts";
import type { Turn } from "../src/core/agent-turn.ts";
import { cleanPlan, diffsOf, setPlan } from "../src/core/agent-steps.ts";
import { toolSpecsFor } from "../src/core/agent-tool-specs.ts";

test("agent re-exports the original domain bindings", () => {
  assert.deepEqual(Object.keys(agent).sort(), [
    "AGENT_COMPACT_AT", "AGENT_DENY", "AGENT_MAX_ATTACHMENT_BYTES", "AGENT_MAX_TOOL_CALLS", "AGENT_PERMISSIONS",
    "Agent", "AgentError", "acpDangerous", "agentFor", "attachmentKind", "btwQuestion", "changeLabel", "cleanPlan",
    "cleanView", "commandLine", "consequence", "copyAttachment", "diffsOf", "ensureAgentSchema", "ensureAgentTables",
    "helpText", "packDeck", "sanitizeLlmHistory",
  ]);
  assert.equal(agent.btwQuestion, btwQuestion);
  assert.equal(agent.cleanPlan, cleanPlan);
  assert.equal(agent.diffsOf, diffsOf);
  assert.equal(agent.sanitizeLlmHistory, sanitizeLlmHistory);
  assert.equal(agent.AGENT_COMPACT_AT, 400_000);
});

test("history keeps the first result per call in call order and only rescues interrupted text mid-history", () => {
  const batch: LlmMessage = { role: "assistant", content: " progress ", toolCalls: ["a", "b"].map((id) => ({ id, name: "plan", arguments: "{}" })) };
  const a: LlmMessage = { role: "tool", toolCallId: "a", name: "plan", content: "first" };
  const b = { ...a, toolCallId: "b" };
  const next: LlmMessage = { role: "user", content: "continue" };
  const kept = sanitizeLlmHistory([a, batch, b, a, { ...a, content: "duplicate" }, batch, b, next, batch, a]);
  assert.deepEqual(kept, [batch, a, b, { role: "assistant", content: " progress " }, next]);
  assert.equal(kept[0], batch);
  assert.equal(kept[1], a);
  assert.equal(kept[2], b);
});

test("compaction excludes cleared and summarized messages, reserves recent rows, then stops on a reply", () => {
  const rows = Array.from({ length: 9 }, (_, i): agent.AgentMessage => ({
    id: i + 1, conversationId: "chat", created: "", snapshot: null, undone: false, canUndo: false,
    ...(i % 2 === 0 ? { role: "user", content: { text: "question", attachments: [] } } :
      { role: "assistant", content: { text: "answer", model: "model", llm: [], ms: 0, changed: false, items: [] } }),
  }));
  const selected = compactableMessages(rows, 2, { upTo: 4 }, { before: 9, keep: 1 });
  assert.deepEqual(selected, [rows[4], rows[5]]);
  assert.equal(selected[0], rows[4]);
  assert.deepEqual(compactableMessages(rows, 6, { upTo: 2 }, { before: 8 }), []);
  assert.equal(rows.length, 9);
});

test("compaction includes bounded tool data while titles omit tools and replace inline files", () => {
  const args = "a".repeat(400);
  const result = "b".repeat(600);
  const messages: LlmMessage[] = [
    { role: "user", content: "read <file>one\ntwo</file>", images: ["image"] },
    { role: "assistant", content: "", toolCalls: [{ id: "a", name: "read", arguments: `${args}!` }] },
    { role: "tool", toolCallId: "a", name: "read", content: `${result}!!` },
    { role: "assistant", content: "done" },
  ];
  assert.equal(historySize(messages), `${messages[0].content}${args}!${result}!!done`.length);
  assert.equal(compactionTranscript(messages), `User: read <file>one\ntwo</file>\n\n[called read ${args}\n… (1 more characters cut)]\n\n[read result] ${result}\n… (2 more characters cut)\n\nAssistant: done`);
  const tail = "x".repeat(240_000);
  assert.equal(compactionTranscript([{ role: "user", content: tail }]), `…\n${tail}`);
  assert.equal(titleTranscript(messages), "User: read [file]\nAssistant: done");
  assert.equal(cleanTitle(" #“One two\nthree four five six seven.” "), "One two three four five six");
});

test("side context distinguishes an empty chat from a running turn and does not leak through shown messages", () => {
  assert.equal(sideChatContext([], "Assistant"), "");
  const context = sideChatContext([], "Assistant", {});
  assert.equal(context, "<main-chat-now>\nAssistant was still working on its reply to the last user message when the side question was asked.\n\nNo steps yet.\n</main-chat-now>");
  const message: agent.AgentMessage = {
    id: 1, conversationId: "side", created: "", snapshot: null, undone: false, canUndo: false, role: "user",
    content: { text: "question", attachments: [], btw: { from: "main", title: "title", context } },
  };
  const shown = shownMessage(message);
  assert.deepEqual(shown.content, { text: "question", attachments: [], btw: { from: "main", title: "title" } });
  assert.equal((message.content as agent.UserContent).btw?.context, context);
  assert.equal(shownMessage(shown), shown);
});

test("plan cleanup caps raw steps before skipping blanks and replaces the same plan in place", () => {
  const entries = cleanPlan([{ content: "  a\n b  ", status: "completed", priority: "high" }, { content: "x".repeat(301), status: "other", priority: "other" }, ...Array(48).fill(null), { content: "late" }]);
  assert.deepEqual(entries, [{ content: "a b", status: "completed", priority: "high" }, { content: "x".repeat(300), status: "pending" }]);
  const items: agent.AgentItem[] = [];
  setPlan(items, []);
  const plan = items[0];
  items.push({ type: "text", text: "later" });
  setPlan(items, entries);
  assert.equal(items.length, 2);
  assert.equal(items[0], plan);
  assert.ok(plan.type === "plan");
  assert.equal(plan.entries, entries);
});

test("only valid diffs consume the eight slots and only oversized text gets a cut marker", () => {
  const limit = "x".repeat(60_000);
  const diffs = diffsOf([null, { type: "diff", path: "missing" }, { type: "diff", path: "new", newText: limit },
    { type: "diff", path: "cut", newText: `${limit}!` }, ...Array.from({ length: 7 }, (_, i) => ({ type: "diff", path: String(i), newText: "" }))]);
  assert.deepEqual(diffs.map((d) => d.path), ["new", "cut", "0", "1", "2", "3", "4", "5"]);
  assert.deepEqual(diffs[0], { path: "new", oldText: null, newText: limit });
  assert.deepEqual(diffs[1], { path: "cut", oldText: null, newText: limit, cut: true });
});

test("chat commands prefer the agent's clear but always use Etude's btw", () => {
  const clear = { name: "clear" };
  const commands = withClear([{ name: "btw" }, clear]);
  assert.deepEqual(MODEL_COMMANDS.map((c) => c.name), ["clear", "compact", "btw"]);
  assert.equal(commands.length, 2);
  assert.equal(commands[0], clear);
  assert.equal(commands[1], MODEL_COMMANDS[2]);
  assert.equal(withClear([])[0], MODEL_COMMANDS[0]);
  assert.equal(btwQuestion("  /BTW  first\nsecond  "), "first\nsecond");
  assert.equal(btwQuestion("/btw"), "");
  assert.equal(btwQuestion("/btwExtra"), null);
});

test("screen tools extend, rather than change, the shared model descriptors", () => {
  const base = toolSpecsFor(false, null);
  const text = toolSpecsFor(true, { vision: false });
  const screen = toolSpecsFor(true, {});
  assert.equal(toolSpecsFor(false, { vision: true }), base);
  assert.deepEqual(base.map((t) => t.name), ["etude_help", "etude_run", "read_attachment", "plan", "ui"]);
  assert.deepEqual(text.slice(base.length).map((t) => t.name), ["read_screen", "ask_question"]);
  assert.deepEqual(screen.slice(base.length).map((t) => t.name), ["read_screen", "screenshot", "ask_question"]);
  assert.equal(screen[0], base[0]);
  assert.equal(screen[base.length], text[base.length]);
  assert.equal(screen.at(-1), text.at(-1));
});

async function editFixture(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-edit-"));
  const e = await Etude.open(join(home, "edit.db"), { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, feedback: { kind: "openai-chat", url: "http://127.0.0.1/v1/chat/completions", model: "original" } } });
  const a = agent.agentFor(e);
  const { store } = a;
  const { id } = a.createConversation("custom:original");
  store.run("UPDATE agent_conversations SET title = 'Original', pinned = 1, acp_agent = 'fixture', acp_session = 'session' WHERE id = ?", id);
  a["guideSent"].add("session");
  a["tutorSent"].add("session");
  const add = (role: string, text: string) => Number(store.run(
    "INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, ?, ?, ?)",
    id, role, JSON.stringify({ text, attachments: [] }), "2026-01-01T00:00:00Z",
  ).lastInsertRowid);
  const first = add("user", "first");
  const cleared = add("assistant", "answer");
  const second = add("user", "second");
  const last = add("assistant", "last");
  store.setKv(`cleared:${id}`, String(cleared));
  store.setKv(`compact:${id}`, JSON.stringify({ upTo: last, summary: "summary" }));
  store.setKv("lastModel", "custom:original");
  const state = () => ({
    messages: store.all("SELECT * FROM agent_messages ORDER BY id"),
    conversations: store.all("SELECT * FROM agent_conversations ORDER BY id"),
    metadata: store.all("SELECT * FROM agent_kv ORDER BY key"),
    guide: [...a["guideSent"]],
    tutor: [...a["tutorSent"]],
  });
  return { a, store, id, first, cleared, second, state };
}

for (const [stage, trigger] of [
  ["after rewind", "AFTER DELETE ON agent_messages"],
  ["during insertion", "BEFORE INSERT ON agent_messages WHEN NEW.role = 'user'"],
  ["during metadata update", "AFTER UPDATE OF updated ON agent_conversations"],
]) {
  test(`editing rolls back the entire turn and keeps the live session on failure ${stage}`, async (t) => {
    const { a, store, id, first, state } = await editFixture(t);
    // FAIL leaves earlier row changes in place until the transaction rolls back.
    store.sql.exec(`CREATE TRIGGER fail_edit ${trigger} BEGIN SELECT RAISE(FAIL, 'edit failed'); END`);
    const before = state();
    const events: agent.AgentEvent[] = [];
    await assert.rejects(a.send(id, { text: "replacement", model: "custom:other", replace: first }, (e) => events.push(e)), /edit failed/);
    assert.deepEqual(state(), before);
    assert.deepEqual(events, []);
    assert.equal(store.sql.isTransaction, false);
    assert.equal(a.runningTurn(id), null);
    a.renameConversation(id, "Available");
    await assert.rejects(a.send(id, { text: "retry", replace: -1 }), /isn't in this conversation/);
  });
}

test("a deferred constraint failure at commit keeps the old session and every row", async (t) => {
  const { a, store, id, first, state } = await editFixture(t);
  store.sql.exec(`
    CREATE TABLE edit_check (chat TEXT REFERENCES agent_conversations(id) DEFERRABLE INITIALLY DEFERRED);
    CREATE TRIGGER fail_commit AFTER INSERT ON agent_messages BEGIN
      INSERT INTO edit_check VALUES ('missing');
    END;
  `);
  const before = state();
  await assert.rejects(a.send(id, { text: "replacement", replace: first }), /FOREIGN KEY constraint failed/i);
  assert.deepEqual(state(), before);
  assert.equal(store.sql.isTransaction, false);
});

test("storage retains earlier boundaries, detaches only the edited session and preserves private side context", async (t) => {
  const { a, store, id, first, cleared, second } = await editFixture(t);
  const other = a.createConversation();
  const origin = { from: other.id, title: "Other", context: "private context" };
  store.run("UPDATE agent_messages SET content = ? WHERE id = ?", JSON.stringify({ text: "first", attachments: [], btw: origin }), first);
  store.setKv(`btw:${other.id}`, JSON.stringify(origin));
  const edit = store.saveUser(id, { replace: second, text: "new second", attachments: [] });
  assert.equal(edit.detached?.acp_session, "session");
  assert.equal(edit.detached?.acp_agent, "fixture");
  assert.equal(edit.conversation.acpSession, undefined);
  assert.equal(edit.conversation.title, "Original");
  assert.equal(store.clearedAt(id), cleared);
  assert.equal(store.compaction(id), null);
  assert.deepEqual(store.messages(id).map((m) => m.content.text), ["first", "answer", "new second"]);
  assert.equal(store.kv(`btw:${other.id}`), JSON.stringify(origin));
  const restart = store.saveUser(id, { replace: first, text: "new first", attachments: [] });
  assert.equal(restart.conversation.title, "new first");
  assert.equal(store.clearedAt(id), 0);
  assert.deepEqual(restart.content.btw, origin);
  assert.deepEqual((restart.message.content as agent.UserContent).btw, { from: other.id, title: "Other" });
  assert.deepEqual(store.messages(id).map((m) => m.content), [restart.content]);
});

test("storage rejects a foreign, assistant or nested edit without changing the chat", async (t) => {
  const { a, store, id, first, cleared, state } = await editFixture(t);
  const other = a.createConversation();
  const before = state();
  const write = { text: "edited", replace: first, attachments: [] };
  assert.throws(() => store.saveUser(other.id, write), { status: 404 });
  assert.throws(() => store.saveUser(id, { ...write, replace: cleared }), /only the user's/);
  assert.throws(() => a.etude.db.tx(() => store.saveUser(id, write)), { status: 409 });
  assert.deepEqual(state(), before);
});

test("a successful edit disposes the old session after commit and streams only the replacement and its tool exchange", async (t) => {
  const { a, store, id, first } = await editFixture(t);
  const disposals: { committed: boolean; text: string[] }[] = [];
  const sent = a["guideSent"];
  t.mock.method(sent, "delete", (key: string) => {
    disposals.push({ committed: !store.sql.isTransaction, text: store.messages(id).map((m) => m.content.text) });
    return Set.prototype.delete.call(sent, key);
  });
  a["marketThemes"] = async () => [];
  const requests: { messages: LlmMessage[] }[] = [];
  t.mock.method(globalThis, "fetch", async (_url: string, init: RequestInit) => {
    requests.push(JSON.parse(String(init.body)));
    const delta = requests.length === 1
      ? { tool_calls: [{ index: 0, id: "call", type: "function", function: { name: "etude_run", arguments: JSON.stringify({ argv: ["deck", "create", "Practice"] }) } }] }
      : { content: "Created" };
    return new Response(`data: ${JSON.stringify({ choices: [{ delta }] })}\n\ndata: [DONE]\n\n`, { headers: { "Content-Type": "text/event-stream" } });
  });
  const events: agent.AgentEvent[] = [];
  const pending = a.send(id, { text: "replacement", model: "custom:other", replace: first }, (event) => events.push(event));
  assert.ok(a.runningTurn(id));
  await assert.rejects(a.send(id, { text: "concurrent" }), { status: 409 });
  const answer = await pending;
  assert.deepEqual(disposals, [{ committed: true, text: ["replacement"] }]);
  assert.deepEqual(requests[0].messages.slice(1), [{ role: "user", content: "replacement" }]);
  assert.equal(requests.length, 2);
  assert.equal(answer.content.text, "Created");
  assert.deepEqual((answer.content as agent.AssistantContent).llm.map((m) => m.role), ["assistant", "tool"]);
  assert.equal(answer.canUndo, true);
  assert.equal(a.defaultModel(), "custom:other");
  assert.equal(events[0].type, "start");
  assert.equal(events.at(-1)?.type, "done");
  assert.equal(a.runningTurn(id), null);
  assert.deepEqual(a.undo(id).undone, [answer.id]);
  assert.throws(() => a.etude.deck("Practice"), { status: 404 });
});

test("tool runner classifies commands and handles invalid input, plans and synchronous denial", async (t) => {
  const { a, id } = await editFixture(t);
  const turn: Turn = { id: "turn", conversationId: id, abort: new AbortController(), pending: new Map(), questions: new Map(), looks: new Map() };
  const host: ToolHost = {
    etude: a.etude, attachmentDir: a.attachmentDir, permission: () => "ask", assertEnabled: () => a.assertEnabled(),
    attachmentName: () => assert.fail(), readAttachment: () => assert.fail(), requestLook: () => assert.fail(),
  };
  const items: agent.AgentItem[] = [];
  const events: string[] = [];
  const emit = (e: agent.AgentEvent) => {
    events.push(e.type);
    if (e.type === "confirm") turn.pending.get(e.item.id)?.resolve(false);
  };
  const run = (name: string, args: unknown) => executeTool({ id: "call", name, arguments: JSON.stringify(args) }, host, {
    turn, items, emit, beforeWrite: () => assert.fail("denied command asked for a snapshot"),
  }, { text: "test" });
  const classify = (argv: string) => isReadOnly({ id: "call", name: "etude_run", arguments: JSON.stringify({ argv }) });
  assert.equal(await classify("etude deck list"), true);
  assert.equal(await classify("deck create Practice"), false);
  assert.equal(await classify("deck create Practice --dry-run"), true);
  assert.deepEqual(await run("plan", null), { output: "arguments must be a JSON object", wrote: false });
  assert.deepEqual(await run("plan", { steps: [{ content: "Read" }] }), { output: "ok", wrote: false });
  const result = await run("etude_run", { argv: ["deck", "create", "Practice"] });
  assert.equal(result.wrote, false);
  assert.match(result.output, /denied/);
  assert.equal(turn.pending.size, 0);
  assert.deepEqual(events, ["plan", "confirm", "tool_end"]);
  assert.throws(() => a.etude.deck("Practice"), { status: 404 });
});

test("command descriptions omit executors and denied commands and include shared flags", async () => {
  const { commands } = await commandCatalog();
  assert.ok(commands.every((c) => !("run" in c) && !c.legacy));
  assert.ok(!commands.some((c) => c.name === "serve" || c.name.startsWith("agent ")));
  const deletion = commands.find((c) => c.name === "deck delete");
  assert.ok(deletion?.flags.some((f) => f.name === "yes"));
});

test("ACP tool output prefers structured content and mode options are added only once", () => {
  assert.equal(acpToolOutput({ content: [
    { type: "content", content: { type: "text", text: "result" } }, { type: "diff", path: "example" }, { type: "terminal", terminalId: "2" },
  ], rawOutput: "fallback" }), "result\nexample changed\nterminal 2");
  assert.equal(acpToolOutput({ rawOutput: { count: 2 } }), '{\n  "count": 2\n}');
  assert.equal(acpToolOutput({}), undefined);
  const modes = { current: "ask", available: [{ id: "ask", name: "Ask" }] };
  const options = sessionOptionsOf({ modes, options: [] });
  assert.equal(options[0].id, "_mode");
  assert.equal(sessionOptionsOf({ modes, options }), options);
});

test("model exchanges strip image data, bound results and discard interrupted tool batches", () => {
  const call: LlmMessage = { role: "assistant", content: "", toolCalls: [{ id: "one", name: "read_screen", arguments: "{}" }] };
  const steer: LlmMessage = { role: "user", content: "more", images: ["image"] };
  const result = savedExchanges([call, { role: "tool", name: "read_screen", content: "a".repeat(4000), toolCallId: "one" }, steer, call]);
  assert.equal(result.length, 3);
  assert.equal(result[0], call);
  assert.match(result[1].content, /2000 more characters cut/);
  assert.deepEqual(result[2], { role: "user", content: "more" });
  assert.deepEqual(steer.images, ["image"]);
});

test("ACP edits retain the open connection on rollback and stream a fresh session after commit", async (t) => {
  const { a, store, id, second } = await editFixture(t);
  const e = a.etude;
  const def = { id: "fixture", name: "Fixture", command: process.execPath, args: [] };
  e.updateSettings({ ai: { ...e.settings().ai, agents: [def] } });
  e.addAgentProfile({ id: "external", name: "Fixture", brain: { kind: "external", agent: def.id } });
  store.run("UPDATE agent_conversations SET profile = 'external', model = 'agent:fixture' WHERE id = ?", id);
  const pool = await a["pool"]();
  const conn = pool.get(def);
  conn.sessions.add("session");
  t.mock.method(pool, "peek", (key: string) => key === def.id ? conn : null);
  t.mock.method(conn, "start", async () => ({ protocolVersion: 1 }));
  const opened = t.mock.method(conn, "newSession", async () => "fresh");
  const calls: string[] = [];
  t.mock.method(conn, "prompt", async (sid: string, _prompt: unknown[], { onUpdate, onPermission }: AcpTurnHandlers) => {
    calls.push(sid);
    onUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "First" } });
    const outcome = await onPermission({
      sessionId: sid, toolCall: { toolCallId: "read", kind: "read", title: "Read" },
      options: [{ optionId: "once", name: "Read once", kind: "allow_once" }],
    });
    assert.deepEqual(outcome, { outcome: "selected", optionId: "once" });
    onUpdate({ sessionUpdate: "tool_call_update", toolCallId: "read", status: "completed", rawOutput: "result" });
    onUpdate({ sessionUpdate: "agent_message_chunk", content: { type: "text", text: "Second" } });
    return { stopReason: "end_turn" };
  });
  const edit = { text: "replacement", replace: second };
  store.sql.exec("CREATE TRIGGER fail_acp AFTER INSERT ON agent_messages BEGIN SELECT RAISE(FAIL, 'stop edit'); END");
  await assert.rejects(a.send(id, edit), /stop edit/);
  assert.ok(conn.sessions.has("session"));
  assert.equal(opened.mock.callCount(), 0);
  assert.equal(a.conversationMeta(id).acpSession, "session");
  store.sql.exec("DROP TRIGGER fail_acp");
  a.setPermission("ask");
  const turn = await a.send(id, edit, (event) => {
    if (event.type === "confirm") assert.ok(a.confirm(a.runningTurn(id)!, event.item.id, true, "once"));
  });
  assert.equal(conn.sessions.has("session"), false);
  assert.deepEqual(calls, ["fresh"]);
  assert.equal(a.conversationMeta(id).acpSession, "fresh");
  const reply = turn.content as agent.AssistantContent;
  assert.equal(reply.error, undefined);
  assert.equal(reply.text, "First\n\nSecond");
  assert.deepEqual(reply.items.map((item) => item.type), ["text", "tool", "text"]);
  assert.ok(reply.items[1].type === "tool");
  assert.equal(reply.items[1].output, "result");
});
