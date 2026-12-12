import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { claudeBackgroundTasks, claudeProjectDirName, resetClaudeTaskCache } from "../src/core/claude-tasks.ts";
import { Etude } from "../src/core/engine.ts";
import { agentFor } from "../src/core/agent.ts";

const FAKE = fileURLToPath(new URL("./fixtures/fake-acp-agent.mjs", import.meta.url));
const T0 = Date.parse("2026-12-11T12:00:00Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();

function tmp(prefix: string) {
  return mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), prefix));
}

function transcript(config: string, cwd: string, sid: string) {
  const dir = join(config, "projects", claudeProjectDirName(cwd));
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `${sid}.jsonl`);
  writeFileSync(path, "");
  return (...records: object[]) => appendFileSync(path, records.map((r) => JSON.stringify(r) + "\n").join(""));
}

const use = (s: number, id: string, name: string, input: object, extra: object = {}) => ({ type: "assistant", timestamp: at(s), ...extra, message: { role: "assistant", content: [{ type: "tool_use", id, name, input }] } });
const result = (s: number, id: string, toolUseResult: object, extra: object = {}) => ({ type: "user", timestamp: at(s), toolUseResult, ...extra, message: { role: "user", content: [{ type: "tool_result", tool_use_id: id, content: "ok" }] } });
const note = (id: string, status?: string, event?: string) => `<task-notification>\n<task-id>${id}</task-id>\n${status ? `<status>${status}</status>\n` : ""}${event ? `<event>${event}</event>\n` : ""}<summary>done</summary>\n</task-notification>`;

test("claude tasks: background commands, monitors and async subagents open and close from the transcript", () => {
  resetClaudeTaskCache();
  const config = tmp("etude-claude-cfg-");
  const cwd = "/home/someone/Projects/app";
  const sid = "11111111-2222-3333-4444-555555555555";
  const def = { id: "cc", name: "Claude Code", command: "claude-agent-acp", args: [], preset: "claude" as const, cwd, env: { CLAUDE_CONFIG_DIR: config } };
  const add = transcript(config, cwd, sid);
  const now = T0 + 60_000;

  add(
    use(1, "tu1", "Bash", { command: "npm run build", description: "Build the app", run_in_background: true }),
    result(2, "tu1", { stdout: "", backgroundTaskId: "bash1" }),
    use(3, "tu2", "Bash", { command: "ls" }),
    result(3, "tu2", { stdout: "a b" }),
    use(4, "tu3", "Monitor", { description: "CI checks on PR 211", command: "gh pr checks 211 --watch", timeout_ms: 1_800_000 }),
    result(5, "tu3", { taskId: "mon1", timeoutMs: 1_800_000, persistent: false }),
    use(6, "tu4", "Agent", { description: "Review the diff", prompt: "…", run_in_background: true }),
    result(7, "tu4", { isAsync: true, agentId: "agent1" }),
    // A subagent's own records belong to it, not to the session.
    use(8, "tu5", "Bash", { command: "sleep 99", run_in_background: true }, { isSidechain: true }),
    result(8, "tu5", { backgroundTaskId: "side1" }, { isSidechain: true }),
  );
  let tasks = claudeBackgroundTasks(def, sid, null, 0, now);
  assert.deepEqual(
    tasks.map((t) => [t.id, t.kind, t.title, t.startedAt]),
    [
      ["bash1", "execute", "Build the app", T0 + 2000],
      ["mon1", "monitor", "CI checks on PR 211", T0 + 5000],
      ["agent1", "subagent", "Review the diff", T0 + 7000],
    ],
  );

  // A monitor event without a status keeps the task; a queued notification with one ends it.
  add({ type: "queue-operation", operation: "enqueue", timestamp: at(10), content: note("mon1", undefined, "check passed") });
  add({ type: "queue-operation", operation: "enqueue", timestamp: at(11), content: note("bash1", "completed") });
  tasks = claudeBackgroundTasks(def, sid, null, 0, now);
  assert.deepEqual(tasks.map((t) => t.id), ["mon1", "agent1"]);

  // TaskStop ends a task; so does the notification reaching the session as a user message.
  add(use(12, "tu6", "TaskStop", { task_id: "agent1" }), result(12, "tu6", { task_id: "agent1", message: "stopped" }));
  add({ type: "user", timestamp: at(13), message: { role: "user", content: [{ type: "text", text: note("mon1", undefined, "[Monitor expired after 30m with 1 events delivered.]") }] } });
  assert.deepEqual(claudeBackgroundTasks(def, sid, null, 0, now), []);

  // A monitor that's not persistent ends at its timeout even if no record says so.
  add(use(20, "tu7", "Monitor", { description: "tail log", command: "tail -f x" }), result(20, "tu7", { taskId: "mon2", timeoutMs: 60_000, persistent: false }));
  assert.equal(claudeBackgroundTasks(def, sid, null, 0, T0 + 30_000).length, 1);
  assert.equal(claudeBackgroundTasks(def, sid, null, 0, T0 + 81_000).length, 0);

  // Work started before the agent process opened the session is gone with the earlier process.
  assert.equal(claudeBackgroundTasks(def, sid, null, T0 + 25_000, T0 + 30_000).length, 0);

  // A chat with a folder of its own looks under that folder; other agents read nothing.
  assert.deepEqual(claudeBackgroundTasks(def, sid, "/elsewhere", 0, T0 + 30_000).map((t) => t.id), ["mon2"], "falls back to finding the session file");
  assert.deepEqual(claudeBackgroundTasks({ ...def, preset: "hermes" as const, command: "hermes" }, sid, null, 0, now), []);
  assert.deepEqual(claudeBackgroundTasks(def, "../escape", null, 0, now), []);
});

test("claude tasks: a half-written line waits for the rest", () => {
  resetClaudeTaskCache();
  const config = tmp("etude-claude-cfg-");
  const cwd = "/tmp/proj";
  const sid = "half-line";
  const def = { id: "cc", name: "Claude Code", command: "claude-agent-acp", args: [], cwd, env: { CLAUDE_CONFIG_DIR: config } };
  const add = transcript(config, cwd, sid);
  const path = join(config, "projects", claudeProjectDirName(cwd), `${sid}.jsonl`);
  add(use(1, "tu1", "Bash", { command: "make", run_in_background: true }));
  const line = JSON.stringify(result(2, "tu1", { backgroundTaskId: "b1" }));
  appendFileSync(path, line.slice(0, 40));
  assert.equal(claudeBackgroundTasks(def, sid, null, 0, T0).length, 0);
  appendFileSync(path, line.slice(40) + "\n");
  assert.deepEqual(claudeBackgroundTasks(def, sid, null, 0, T0).map((t) => t.title), ["make"]);
});

test("claude tasks: a chat shows its Claude Code session's background work only while that agent process holds the session", async () => {
  resetClaudeTaskCache();
  const dir = tmp("etude-claude-chat-");
  const config = join(dir, "claude");
  const cwd = join(dir, "work");
  mkdirSync(cwd);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  try {
    e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, agents: [{ id: "cc", name: "Claude Code", command: process.execPath, args: [FAKE], preset: "claude", cwd, env: { CLAUDE_CONFIG_DIR: config } }] } });
    e.addAgentProfile({ id: "p-cc", name: "cc", brain: { kind: "external", agent: "cc" } });
    const a = agentFor(e);
    const conv = a.createConversation(null, "p-cc");

    // A session that this process never opened shows nothing, whatever its transcript says.
    a.store.run("UPDATE agent_conversations SET acp_agent = 'cc', acp_session = 'old-session' WHERE id = ?", conv.id);
    transcript(config, cwd, "old-session")(use(1, "x", "Bash", { command: "old", run_in_background: true }), result(1, "x", { backgroundTaskId: "old1" }));
    assert.deepEqual(a.backgroundTasks(conv.id), []);
    a.store.run("UPDATE agent_conversations SET acp_agent = NULL, acp_session = NULL WHERE id = ?", conv.id);

    await a.send(conv.id, { text: "hello" }, () => {});
    const sid = (a.store.get("SELECT acp_session FROM agent_conversations WHERE id = ?", conv.id) as { acp_session: string }).acp_session;
    assert.ok(sid);
    const add = transcript(config, cwd, sid);
    const now = new Date().toISOString();
    add(
      { type: "assistant", timestamp: now, message: { content: [{ type: "tool_use", id: "tu1", name: "Monitor", input: { description: "Watch CI", command: "gh run watch" } }] } },
      { type: "user", timestamp: now, toolUseResult: { taskId: "m1", persistent: true }, message: { content: [{ type: "tool_result", tool_use_id: "tu1", content: "armed" }] } },
    );
    assert.ok(await waitUntil(() => (a as any).claudeTasksMod !== null));
    assert.deepEqual(a.backgroundTasks(conv.id).map((t) => [t.id, t.kind, t.title]), [["m1", "monitor", "Watch CI"]]);
    assert.deepEqual(a.backgroundConversationIds(), [conv.id]);

    const seen: number[] = [];
    const stop = a.followTasks(conv.id, (tasks) => seen.push(tasks.length));
    try {
      assert.equal(seen[0], 1);
      add({ type: "queue-operation", operation: "enqueue", timestamp: new Date().toISOString(), content: note("m1", "completed") });
      assert.ok(await waitUntil(() => seen.at(-1) === 0, 6000), "the poller notices the task ending");
    } finally {
      stop();
    }
  } finally {
    e.close();
  }
});

async function waitUntil(cond: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 25));
  }
  return true;
}
