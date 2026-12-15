import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  agyAppDataDir,
  agyBackgroundSnapshot,
  agyBackgroundTasks,
  agyTranscriptPath,
  isAntigravityAgent,
  resetAgyTaskCache,
} from "../src/core/agy-tasks.ts";
import { ACP_PRESETS } from "../src/core/acp-agents.ts";
import { Etude } from "../src/core/engine.ts";
import { AgentTasks } from "../src/core/agent-tasks.ts";
import { agentFor } from "../src/core/agent.ts";

const require = createRequire(import.meta.url);
const FAKE = fileURLToPath(new URL("./fixtures/fake-acp-agent.mjs", import.meta.url));
const T0 = Date.parse("2026-12-11T12:00:00Z");
const at = (s: number) => new Date(T0 + s * 1000).toISOString();

const homes: string[] = [];
test.after(() => {
  resetAgyTaskCache();
  for (const home of homes) rmSync(home, { recursive: true, force: true });
});
function tmp(prefix: string) {
  const home = mkdtempSync(join(tmpdir(), prefix));
  homes.push(home);
  return home;
}

function makeTranscript(appDataDir: string, sid: string) {
  const dir = join(appDataDir, "brain", sid, ".system_generated", "logs");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, "transcript.jsonl");
  writeFileSync(path, "");
  return {
    path,
    add: (...records: object[]) => appendFileSync(path, records.map((r) => JSON.stringify(r) + "\n").join("")),
  };
}

function makeSummaryDb(appDataDir: string) {
  mkdirSync(appDataDir, { recursive: true });
  const dbPath = join(appDataDir, "conversation_summaries.db");
  const { DatabaseSync } = require("node:sqlite");
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id text PRIMARY KEY,
      title text NOT NULL DEFAULT "",
      last_modified_time datetime NOT NULL,
      status text NOT NULL DEFAULT "",
      agent_name text NOT NULL DEFAULT "",
      parent_conversation_id text NOT NULL DEFAULT "",
      not_fully_idle numeric NOT NULL DEFAULT false,
      killed numeric NOT NULL DEFAULT false
    )
  `);
  const upsert = db.prepare(`
    INSERT INTO conversation_summaries (conversation_id, title, last_modified_time, status, agent_name, parent_conversation_id, not_fully_idle, killed)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(conversation_id) DO UPDATE SET
      title = excluded.title,
      last_modified_time = excluded.last_modified_time,
      status = excluded.status,
      agent_name = excluded.agent_name,
      parent_conversation_id = excluded.parent_conversation_id,
      not_fully_idle = excluded.not_fully_idle,
      killed = excluded.killed
  `);
  return {
    set(row: { id: string; parentId?: string; agentName?: string; title?: string; status?: string; notFullyIdle?: number; killed?: number; lastModified: string }) {
      upsert.run(
        row.id,
        row.title ?? "",
        row.lastModified,
        row.status ?? "CASCADE_RUN_STATUS_IDLE",
        row.agentName ?? "",
        row.parentId ?? "",
        row.notFullyIdle ?? 0,
        row.killed ?? 0,
      );
    },
    close() {
      db.close();
    },
  };
}

const planner = (step: number, s: number, toolCalls: Array<{ name: string; args: Record<string, string> }>) => ({
  step_index: step,
  source: "MODEL",
  type: "PLANNER_RESPONSE",
  status: "DONE",
  created_at: at(s),
  tool_calls: toolCalls,
});

const generic = (step: number, s: number, content: string, status = "DONE") => ({
  step_index: step,
  source: "MODEL",
  type: "GENERIC",
  status,
  created_at: at(s),
  content,
});

const sysMsg = (step: number, s: number, sender: string, content: string, priority = "MESSAGE_PRIORITY_HIGH") => ({
  step_index: step,
  source: "SYSTEM",
  type: "SYSTEM_MESSAGE",
  status: "DONE",
  created_at: at(s),
  content: `The following is a <SYSTEM_MESSAGE>\n\n<SYSTEM_MESSAGE>\n[Message] timestamp=${at(s)} sender=${sender} priority=${priority} content=${content}\n</SYSTEM_MESSAGE>`,
});

test("agy tasks: agent detection and app-data directory resolution", () => {
  assert.equal(isAntigravityAgent({ id: "a", name: "Agy", command: "agy", args: ["acp"] }), true);
  assert.equal(isAntigravityAgent({ id: "a", name: "Agy", command: "/opt/bin/agy", args: ["acp"] }), true);
  assert.equal(isAntigravityAgent({ id: "a", name: "Agy", command: "agy.exe", args: ["acp"] }), true);
  assert.equal(isAntigravityAgent({ id: "a", name: "Agy", command: "/usr/bin/wrapper", args: [], preset: "antigravity" }), true);
  assert.equal(isAntigravityAgent({ id: "c", name: "Claude", command: "claude-agent-acp", args: [], preset: "claude" }), false);

  const home = join(tmpdir(), "example-home");
  const custom = join(tmpdir(), "custom-gemini");
  const preset = ACP_PRESETS.find(p => p.make().command === "agy");
  assert.ok(preset);
  const folder = `${preset.id}-cli`;
  const env = { HOME: home };
  assert.equal(agyAppDataDir({ args: ["acp"], env }), join(home, ".gemini", folder));
  assert.equal(agyAppDataDir({ args: ["acp", "--gemini-dir", custom], env }), join(custom, folder));
  assert.equal(agyAppDataDir({ args: ["acp", "--gemini_dir=.gem-alt", "--app-data-dir=cli-2"], env }), join(home, ".gem-alt", "cli-2"));
});

test("agy tasks: background commands, timers, crons, workflows and conditions open and close from the transcript", () => {
  resetAgyTaskCache();
  const gemini = tmp("etude-agy-gem-");
  const appData = join(gemini, "tasks");
  const sid = "11111111-2222-3333-4444-555555555555";
  const def = { id: "agy", name: "Antigravity", command: "agy", args: ["acp", "--gemini-dir", gemini, "--app-data-dir", "tasks"], preset: "antigravity" as const };
  const tr = makeTranscript(appData, sid);

  // 1. Parallel calls: read_file finishes, run_command backgrounds, schedule timer watches that command, run_workflow starts
  tr.add(
    planner(1, 10, [
      { name: "read_file", args: { Path: '"README.md"' } },
      { name: "run_command", args: { CommandLine: '"npm test"', toolSummary: '"Unit test suite"' } },
      { name: "schedule", args: { DurationSeconds: "90", Prompt: '"Check test progress"', TimerCondition: `"${sid}/task-3"` } },
      { name: "run_workflow", args: { Description: '"Audit modules"' } },
    ]),
    generic(2, 10, "Showing lines 1-10 of 10"),
    generic(3, 10, `Created At: ...\nTool is running as a background task with task id: ${sid}/task-3\nTask Description: npm test\nTask logs are available at: file:///tmp/t3.log`, "RUNNING"),
    generic(4, 11, `Created At: ...\nTool is running as a background task with task id: ${sid}/task-4\nTask Description: Timer: 1m 30s, Prompt: Check test progress\nTask logs are available at: file:///tmp/t4.log`, "RUNNING"),
    generic(5, 11, `Created At: ...\nTool is running as a background task with task id: ${sid}/task-5\nTask Description: Workflow run\nTask logs are available at: file:///tmp/t5.log`, "RUNNING"),
  );

  let tasks = agyBackgroundTasks(def, sid, 0, T0 + 20_000);
  assert.deepEqual(
    tasks.map((t) => [t.id, t.kind, t.title]),
    [
      [`${sid}/task-3`, "execute", "Unit test suite"],
      [`${sid}/task-4`, "monitor", "Check test progress"],
      [`${sid}/task-5`, "execute", "Audit modules"],
    ],
  );

  // 2. NotificationTimeoutSeconds progress reminder keeps the background command open (does not close it)
  tr.add(sysMsg(6, 30, `${sid}/task-3`, "Background command is still running after 20s: npm test"));
  // Note: task-4 had TimerCondition matching task-3, so any message from task-3 cancels the waiting timer early.
  tasks = agyBackgroundTasks(def, sid, 0, T0 + 35_000);
  assert.deepEqual(
    tasks.map((t) => t.id),
    [`${sid}/task-3`, `${sid}/task-5`],
  );

  // 3. Command finishes with result; workflow is killed via manage_task
  tr.add(
    sysMsg(7, 40, `${sid}/task-3`, `Task id "${sid}/task-3" finished with result:\nDuration: 30s\nCommand exited with code 0.`),
    planner(8, 41, [{ name: "manage_task", args: { Action: '"kill"', TaskId: `"${sid}/task-5"` } }]),
    generic(9, 41, `Task "${sid}/task-5" cancelled.`),
  );
  assert.deepEqual(agyBackgroundTasks(def, sid, 0, T0 + 45_000), []);

  // 4. One-shot timer expires at DurationSeconds even without a system message
  tr.add(
    planner(10, 50, [{ name: "schedule", args: { DurationSeconds: "60", Prompt: '"Ping later"' } }]),
    generic(11, 50, `Tool is running as a background task with task id: ${sid}/task-11\nTask Description: Timer: 1m, Prompt: Ping later`, "RUNNING"),
  );
  assert.equal(agyBackgroundTasks(def, sid, 0, T0 + 80_000).length, 1);
  assert.equal(agyBackgroundTasks(def, sid, 0, T0 + 111_000).length, 0);

  // 5. Recurring cron stays open after ticks until MaxIterations or manage_task(kill)
  tr.add(
    planner(12, 120, [{ name: "schedule", args: { CronExpression: '"*/5 * * * *"', Prompt: '"Poll CI"', MaxIterations: "2" } }]),
    generic(13, 120, `Tool is running as a background task with task id: ${sid}/task-13\nTask Description: Cron: */5 * * * *, Prompt: Poll CI`, "RUNNING"),
  );
  assert.deepEqual(agyBackgroundTasks(def, sid, 0, T0 + 125_000).map((t) => [t.id, t.kind, t.title]), [[`${sid}/task-13`, "monitor", "Poll CI"]]);
  tr.add(sysMsg(14, 420, `${sid}/task-13`, "Poll CI"));
  assert.equal(agyBackgroundTasks(def, sid, 0, T0 + 425_000).length, 1, "still active after first tick");
  tr.add(sysMsg(15, 720, `${sid}/task-13`, "Poll CI"));
  assert.equal(agyBackgroundTasks(def, sid, 0, T0 + 725_000).length, 0, "closes after MaxIterations reached");

  // 6. Same-second `since` boundary: created_at has 1s precision, so sessionOpened at T+50.800s keeps tasks from T+50.000s
  tr.add(
    planner(16, 800, [{ name: "run_command", args: { CommandLine: '"sleep 60"', toolSummary: '"Long job"' } }]),
    generic(17, 800, `Tool is running as a background task with task id: ${sid}/task-17\nTask Description: sleep 60`, "RUNNING"),
  );
  assert.equal(agyBackgroundTasks(def, sid, T0 + 800_850, T0 + 802_000).length, 1, "floors since to 1s precision");
  assert.equal(agyBackgroundTasks(def, sid, T0 + 801_000, T0 + 802_000).length, 0, "drops tasks from earlier seconds");

  // 7. manage_task(status) terminal state, command-output false-positive guard, and path-traversal safety
  tr.add(
    planner(18, 805, [{ name: "manage_task", args: { Action: '"status"', TaskId: `"${sid}/task-17"` } }]),
    generic(19, 805, `Created At: 2026-12-11T12:13:25Z\nCompleted At: 2026-12-11T12:13:25Z\nTask: ${sid}/task-17\nStatus: DONE\nLog: file:///tmp/t17.log`),
    planner(20, 806, [{ name: "run_command", args: { CommandLine: '"cat other.jsonl"', toolSummary: '"Inspect logs"' } }]),
    generic(
      21,
      806,
      `Created At: 2026-12-11T12:13:26Z\nCompleted At: 2026-12-11T12:13:26Z\nCommand exited with code 0.\n\nCommand output:\nTool is running as a background task with task id: other/task-99\nCreated the following subagent:\n{"conversationId": "fake-sub"}`,
      "DONE",
    ),
  );
  assert.deepEqual(agyBackgroundTasks(def, sid, 0, T0 + 807_000), []);
  assert.deepEqual(agyBackgroundTasks(def, "../escape", 0, T0 + 807_000), []);
});

test("agy tasks: subagents combine conversation_summaries.db live state with transcript Role titles and fallback cleanly", () => {
  resetAgyTaskCache();
  const gemini = tmp("etude-agy-sub-");
  const appData = join(gemini, "tasks");
  const sid = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
  const child1 = "11111111-aaaa-bbbb-cccc-111111111111";
  const child2 = "22222222-aaaa-bbbb-cccc-222222222222";
  const def = { id: "agy", name: "Antigravity", command: "agy", args: ["acp", "--gemini-dir", gemini, "--app-data-dir", "tasks"], preset: "antigravity" as const };
  const tr = makeTranscript(appData, sid);

  // Without conversation_summaries.db yet: falls back to transcript tracking
  tr.add(
    planner(1, 10, [{ name: "invoke_subagent", args: { Role: '"Codebase Researcher"', TypeName: '"researcher"', Prompt: '"Check files"' } }]),
    generic(2, 10, `Created the following subagent:\n{\n  "conversationId": "${child1}",\n  "logAbsoluteUri": "file:///tmp/c1.jsonl"\n}`),
  );
  assert.deepEqual(
    agyBackgroundTasks(def, sid, 0, T0 + 15_000).map((t) => [t.id, t.kind, t.title]),
    [[child1, "subagent", "Codebase Researcher"]],
  );

  // When conversation_summaries.db exists: DB is authoritative for running / not_fully_idle / idle / killed
  const db = makeSummaryDb(appData);
  try {
    // child1 is IDLE but still has not_fully_idle = 1 (waiting on its own background command) -> stays visible with Role title
    db.set({ id: child1, parentId: sid, agentName: "researcher", status: "CASCADE_RUN_STATUS_IDLE", notFullyIdle: 1, killed: 0, lastModified: "2026-12-11 12:00:20.123456789+00:00" });
    // child2 is running without a transcript entry (e.g., spawned earlier or via swarm) -> falls back to agent_name
    db.set({ id: child2, parentId: sid, agentName: "coder", status: "CASCADE_RUN_STATUS_RUNNING", notFullyIdle: 1, killed: 0, lastModified: "2026-12-11 12:00:22.000000000+00:00" });
    const snap1 = agyBackgroundSnapshot(def);
    assert.equal(snap1.hasDb, true);
    assert.deepEqual(
      agyBackgroundTasks(def, sid, T0 + 5_000, T0 + 25_000, snap1).map((t) => [t.id, t.kind, t.title]),
      [
        [child1, "subagent", "Codebase Researcher"],
        [child2, "subagent", "coder"],
      ],
    );

    // Once child1 goes fully idle (not_fully_idle=0) and child2 is killed (killed=1), both disappear
    db.set({ id: child1, parentId: sid, agentName: "researcher", status: "CASCADE_RUN_STATUS_IDLE", notFullyIdle: 0, killed: 0, lastModified: "2026-12-11 12:00:30.000000000+00:00" });
    db.set({ id: child2, parentId: sid, agentName: "coder", status: "CASCADE_RUN_STATUS_IDLE", notFullyIdle: 0, killed: 1, lastModified: "2026-12-11 12:00:31.000000000+00:00" });
    assert.deepEqual(agyBackgroundTasks(def, sid, T0 + 5_000, T0 + 35_000), []);

    // If parent sends a follow-up to child1, DB flips it back to RUNNING -> re-appears with its Role title
    db.set({ id: child1, parentId: sid, agentName: "researcher", status: "CASCADE_RUN_STATUS_RUNNING", notFullyIdle: 1, killed: 0, lastModified: "2026-12-11 12:01:00.000000000+00:00" });
    assert.deepEqual(
      agyBackgroundTasks(def, sid, T0 + 5_000, T0 + 65_000).map((t) => [t.id, t.title]),
      [[child1, "Codebase Researcher"]],
    );

    // Orphaned DB row from before the current agent process opened the session is ignored
    assert.deepEqual(agyBackgroundTasks(def, sid, T0 + 120_000, T0 + 125_000), []);
  } finally {
    db.close();
  }
});

test("agy tasks: half-written transcript line waits for the rest", () => {
  resetAgyTaskCache();
  const gemini = tmp("etude-agy-half-");
  const appData = join(gemini, "tasks");
  const sid = "half-line-session";
  const def = { id: "agy", name: "Antigravity", command: "agy", args: ["acp", "--gemini-dir", gemini, "--app-data-dir", "tasks"] };
  const tr = makeTranscript(appData, sid);

  tr.add(planner(1, 1, [{ name: "run_command", args: { CommandLine: '"make build"', toolSummary: '"Build app"' } }]));
  const line = JSON.stringify(generic(2, 2, `Tool is running as a background task with task id: ${sid}/task-2\nTask Description: make build`, "RUNNING"));
  appendFileSync(tr.path, line.slice(0, 45));
  assert.equal(agyBackgroundTasks(def, sid, 0, T0 + 5_000).length, 0);
  appendFileSync(tr.path, line.slice(45) + "\n");
  assert.deepEqual(agyBackgroundTasks(def, sid, 0, T0 + 5_000).map((t) => t.title), ["Build app"]);
});

test("agy tasks: single, batched and subscribed reads agree across a session handoff", async () => {
  const dir = tmp("etude-agy-handoff-");
  const def = { id: "agy", name: "Antigravity", command: "agy", args: ["acp", "--app-data-dir", dir] };
  const row = { id: "chat", acp_agent: def.id, acp_session: "current", cwd: null };
  makeTranscript(dir, row.acp_session).add(
    planner(1, 1, [{ name: "run_command", args: { toolSummary: '"Build app"' } }]),
    generic(2, 1, "Tool is running as a background task with task id: current/task-2", "RUNNING"),
  );
  let opened: number | null = T0;
  const tasks = new AgentTasks({
    agentDefs: () => [def],
    pool: () => ({ sessionOpened: () => opened, backgroundTasks: () => [] }),
    store: { session: () => row, linkedSessions: () => [row], sessionConversations: () => [row] },
  });
  try {
    await tasks.readyTasks();
    assert.deepEqual(tasks.backgroundTasks(row.id).map(task => task.title), ["Build app"]);
    assert.deepEqual(tasks.backgroundConversationIds(), [row.id]);
    const observed: number[] = [];
    const stop = tasks.followTasks(row.id, list => observed.push(list.length));
    opened = null;
    tasks.emitBackgroundTasks(def.id, row.acp_session);
    assert.deepEqual(observed, [1, 0]);
    assert.deepEqual(tasks.backgroundConversationIds(), []);
    opened = T0 + 2000;
    assert.deepEqual(tasks.backgroundTasks(row.id), []);
    stop();
  } finally {
    tasks.close();
  }
});

test("agy tasks: a chat shows Antigravity background work only while that agent process holds the session", async () => {
  resetAgyTaskCache();
  const dir = tmp("etude-agy-chat-");
  const gemini = join(dir, "gemini");
  const appData = join(gemini, "tasks");
  const cwd = join(dir, "work");
  mkdirSync(cwd);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  try {
    e.updateSettings({
      ai: {
        ...e.settings().ai,
        assistantEnabled: true,
        agents: [{ id: "agy", name: "Antigravity", command: process.execPath, args: [FAKE, "--gemini-dir", gemini, "--app-data-dir", "tasks"], preset: "antigravity", cwd }],
      },
    });
    e.addAgentProfile({ id: "p-agy", name: "agy", brain: { kind: "external", agent: "agy" } });
    const a = agentFor(e);
    const conv = a.createConversation(null, "p-agy");

    // A session that this process never opened shows nothing, whatever its transcript says.
    a.store.run("UPDATE agent_conversations SET acp_agent = 'agy', acp_session = 'old-agy-session' WHERE id = ?", conv.id);
    const oldTr = makeTranscript(appData, "old-agy-session");
    oldTr.add(
      planner(1, 1, [{ name: "run_command", args: { CommandLine: '"old"', toolSummary: '"Old job"' } }]),
      generic(2, 1, "Tool is running as a background task with task id: old-agy-session/task-2\nTask Description: old", "RUNNING"),
    );
    assert.deepEqual(a.backgroundTasks(conv.id), []);
    a.store.run("UPDATE agent_conversations SET acp_agent = NULL, acp_session = NULL WHERE id = ?", conv.id);

    const errors: string[] = [];
    await a.send(conv.id, { text: "hello" }, event => { if (event.type === "error") errors.push(event.error); });
    assert.deepEqual(errors, []);
    const sid = (a.store.get("SELECT acp_session FROM agent_conversations WHERE id = ?", conv.id) as { acp_session: string }).acp_session;
    assert.ok(sid);
    const tr = makeTranscript(appData, sid);
    const nowIso = new Date().toISOString();
    tr.add(
      { step_index: 1, source: "MODEL", type: "PLANNER_RESPONSE", status: "DONE", created_at: nowIso, tool_calls: [{ name: "invoke_subagent", args: { Role: '"QA Auditor"', TypeName: '"reviewer"' } }] },
      { step_index: 2, source: "MODEL", type: "GENERIC", status: "DONE", created_at: nowIso, content: `Created the following subagent:\n{\n  "conversationId": "sub-live-1"\n}` },
    );
    await a.readyTasks();
    assert.deepEqual(
      a.backgroundTasks(conv.id).map((t) => [t.id, t.kind, t.title]),
      [["sub-live-1", "subagent", "QA Auditor"]],
    );
    assert.deepEqual(a.backgroundConversationIds(), [conv.id]);

    const seen: number[] = [];
    const stop = a.followTasks(conv.id, (tasks) => seen.push(tasks.length));
    try {
      assert.equal(seen[0], 1);
      tr.add({
        step_index: 3,
        source: "SYSTEM",
        type: "SYSTEM_MESSAGE",
        status: "DONE",
        created_at: new Date().toISOString(),
        content: `<SYSTEM_MESSAGE>\n[Message] timestamp=${new Date().toISOString()} sender=sub-live-1 priority=MESSAGE_PRIORITY_HIGH content=All checks passed.\n</SYSTEM_MESSAGE>`,
      });
      assert.ok(await waitUntil(() => seen.at(-1) === 0, 6000), "the poller notices the subagent finishing");
    } finally {
      stop();
    }
  } finally {
    e.close();
  }
});

test("agy tasks: rejects dot-segment session IDs", () => {
  resetAgyTaskCache();
  const gemini = tmp("etude-agy-dots-");
  const appData = join(gemini, "tasks");
  const def = { id: "agy", name: "Antigravity", command: "agy", args: ["acp", "--gemini-dir", gemini, "--app-data-dir", "tasks"] };
  mkdirSync(join(appData, ".system_generated", "logs"), { recursive: true });
  writeFileSync(join(appData, ".system_generated", "logs", "transcript.jsonl"), "");
  assert.equal(agyTranscriptPath(def, ".."), null);
  assert.equal(agyTranscriptPath(def, "."), null);
  assert.deepEqual(agyBackgroundTasks(def, ".."), []);
  assert.deepEqual(agyBackgroundTasks(def, "."), []);
});

async function waitUntil(cond: () => boolean, ms = 3000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 25));
  }
  return true;
}
