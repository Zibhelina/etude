import { test } from "node:test";
import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { cleanPlan, isPlanToolTitle, planEntriesFromToolCall } from "../src/core/agent-steps.ts";
import { agyAppDataDir, agyBackgroundTasks, agyPlanSnapshot, resetAgyTaskCache } from "../src/core/agy-tasks.ts";
import { runAcpTurn } from "../src/core/agent-acp-turn.ts";
import type { AgentEvent, AgentItem } from "../src/core/agent-types.ts";

const homes: string[] = [];
test.after(() => {
  resetAgyTaskCache();
  for (const h of homes) rmSync(h, { recursive: true, force: true });
});

function tmp(prefix: string) {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  homes.push(dir);
  return dir;
}

test("cleanPlan normalizes Etude, Antigravity, Claude, and Codex step shapes and statuses", () => {
  const entries = cleanPlan([
    { title: "Trace event stream", status: "done" },
    { content: "Wire ACP plan extraction", status: "in_progress" },
    { step: "Polish composer bar", status: "pending" },
    { text: "Skip legacy path", status: "skipped" },
    { title: "Check edge case", status: "failed" },
    { title: "Alias error", status: "error" },
    { title: "Alias active", status: "active" },
    { title: "   " },
  ]);
  assert.deepEqual(entries, [
    { content: "Trace event stream", status: "completed" },
    { content: "Wire ACP plan extraction", status: "in_progress" },
    { content: "Polish composer bar", status: "pending" },
    { content: "Skip legacy path", status: "skipped" },
    { content: "Check edge case", status: "failed" },
    { content: "Alias error", status: "failed" },
    { content: "Alias active", status: "in_progress" },
  ]);

  const fromJson = cleanPlan(JSON.stringify([{ title: "Step one", status: "in-progress" }]));
  assert.deepEqual(fromJson, [{ content: "Step one", status: "in_progress" }]);
});

test("isPlanToolTitle matches checklist tools without false positives on shell commands", () => {
  for (const title of ["Run update_steps", "update_steps", "TodoWrite", "todo_write", "update_plan", "write_todos", "create_plan", "todo", "plan", "Run plan"]) {
    assert.equal(isPlanToolTitle(title), true, `expected ${title} to match`);
  }
  for (const title of [
    "cd /tmp && grep -n TODO src/index.ts",
    "cat notes/study-plan.md",
    "python3 script.py --plan foo",
    "Run run_command",
  ]) {
    assert.equal(isPlanToolTitle(title), false, `expected ${title} not to match`);
  }
});

test("planEntriesFromToolCall extracts rawInput todos, steps, and plan arrays", () => {
  assert.deepEqual(
    planEntriesFromToolCall({
      title: "TodoWrite",
      rawInput: {
        todos: [
          { content: "Read code", status: "completed" },
          { content: "Fix bug", status: "in_progress" },
        ],
      },
    }),
    [
      { content: "Read code", status: "completed" },
      { content: "Fix bug", status: "in_progress" },
    ],
  );

  assert.deepEqual(
    planEntriesFromToolCall({
      title: "Run update_steps",
      rawInput: JSON.stringify({
        steps: [
          { title: "One", status: "done" },
          { title: "Two", status: "pending" },
        ],
      }),
    }),
    [
      { content: "One", status: "completed" },
      { content: "Two", status: "pending" },
    ],
  );

  assert.deepEqual(
    planEntriesFromToolCall({
      name: "update_plan",
      args: { plan: [{ step: "Ship it", status: "pending" }] },
    }),
    [{ content: "Ship it", status: "pending" }],
  );

  assert.equal(planEntriesFromToolCall({ title: "echo todo", rawInput: { steps: [{ title: "Nope", status: "pending" }] } }), null);
  assert.equal(planEntriesFromToolCall({ title: "Run update_steps", rawInput: {} }), null);
});

test("agyPlanSnapshot tracks incremental update_steps entries and monotonic seq", () => {
  const home = tmp("etude-agy-plan-");
  const def = {
    id: "agy-test",
    name: "Antigravity",
    preset: "antigravity" as const,
    command: "agy",
    args: ["acp"],
    env: { HOME: home },
  };
  const appData = agyAppDataDir(def);
  const sid = "sess-plan-1";
  const logsDir = join(appData, "brain", sid, ".system_generated", "logs");
  mkdirSync(logsDir, { recursive: true });
  const tx = join(logsDir, "transcript.jsonl");
  writeFileSync(tx, "");

  assert.equal(agyPlanSnapshot(def, sid), null);

  appendFileSync(
    tx,
    JSON.stringify({
      step_index: 1,
      type: "PLANNER_RESPONSE",
      created_at: "2026-12-24T08:00:00Z",
      tool_calls: [
        {
          name: "update_steps",
          args: {
            steps: JSON.stringify([
              { status: "in_progress", title: "Inspect ACP stream" },
              { status: "pending", title: "Render TODO bar" },
            ]),
          },
        },
      ],
    }) + "\n",
  );

  const first = agyPlanSnapshot(def, sid);
  assert.ok(first);
  assert.equal(first.seq, 1);
  assert.deepEqual(first.entries, [
    { content: "Inspect ACP stream", status: "in_progress" },
    { content: "Render TODO bar", status: "pending" },
  ]);

  appendFileSync(
    tx,
    JSON.stringify({
      step_index: 2,
      type: "PLANNER_RESPONSE",
      created_at: "2026-12-24T08:00:05Z",
      tool_calls: [
        {
          name: "update_steps",
          args: {
            steps: JSON.stringify([
              { status: "done", title: "Inspect ACP stream" },
              { status: "skipped", title: "Skip old hook" },
              { status: "failed", title: "Check edge case" },
            ]),
          },
        },
      ],
    }) + "\n",
  );

  const second = agyPlanSnapshot(def, sid);
  assert.ok(second);
  assert.equal(second.seq, 2);
  assert.deepEqual(second.entries, [
    { content: "Inspect ACP stream", status: "completed" },
    { content: "Skip old hook", status: "skipped" },
    { content: "Check edge case", status: "failed" },
  ]);

  assert.equal(
    agyPlanSnapshot({ ...def, preset: "hermes", command: "hermes" }, sid),
    null,
  );
});

test("interleaved agyBackgroundTasks(since > 0) and agyPlanSnapshot preserves cached ReadMark without re-reading from byte 0", () => {
  const home = tmp("etude-agy-cache-");
  const def = {
    id: "agy-cache-test",
    name: "Antigravity",
    preset: "antigravity" as const,
    command: "agy",
    args: ["acp"],
    env: { HOME: home },
  };
  const appData = agyAppDataDir(def);
  const sid = "sess-cache-1";
  const logsDir = join(appData, "brain", sid, ".system_generated", "logs");
  mkdirSync(logsDir, { recursive: true });
  const tx = join(logsDir, "transcript.jsonl");
  const sinceMs = Date.parse("2026-12-24T08:00:00Z");
  const nowMs = Date.parse("2026-12-24T08:01:00Z");

  writeFileSync(
    tx,
    [
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-24T08:00:01Z",
        tool_calls: [
          {
            name: "update_steps",
            args: { steps: JSON.stringify([{ status: "in_progress", title: "Run build" }]) },
          },
          {
            name: "run_command",
            args: { toolSummary: "Package build" },
          },
        ],
      }),
      JSON.stringify({
        step_index: 2,
        type: "GENERIC",
        status: "RUNNING",
        created_at: "2026-12-24T08:00:02Z",
        content: "Tool is running as a background task with task id: bg-1\nTask Description: Package build",
      }),
    ].join("\n") + "\n",
  );

  // 1. Background poll first (establishes st.since = sinceMs and reads to EOF).
  const bg1 = agyBackgroundTasks(def, sid, sinceMs, nowMs);
  assert.equal(bg1.length, 1);
  assert.equal(bg1[0].id, "bg-1");

  // 2. Plan snapshot must reuse the cached FileState (same latestPlan reference, no reset to byte 0).
  const snap1 = agyPlanSnapshot(def, sid);
  assert.ok(snap1);
  assert.equal(snap1.seq, 1);

  // 3. Interleaving another background poll and plan snapshot keeps the exact cached state (no thrashing).
  const bg2 = agyBackgroundTasks(def, sid, sinceMs, nowMs);
  assert.equal(bg2.length, 1);
  const snap2 = agyPlanSnapshot(def, sid);
  assert.strictEqual(snap2, snap1);

  // 4. Appending a new step advances incrementally from the cached offset while preserving open background tasks.
  appendFileSync(
    tx,
    JSON.stringify({
      step_index: 3,
      type: "PLANNER_RESPONSE",
      created_at: "2026-12-24T08:00:10Z",
      tool_calls: [
        {
          name: "update_steps",
          args: { steps: JSON.stringify([{ status: "done", title: "Run build" }]) },
        },
      ],
    }) + "\n",
  );

  const snap3 = agyPlanSnapshot(def, sid);
  assert.ok(snap3);
  assert.equal(snap3.seq, 2);
  assert.deepEqual(snap3.entries, [{ content: "Run build", status: "completed" }]);
  const bg3 = agyBackgroundTasks(def, sid, sinceMs, nowMs);
  assert.equal(bg3.length, 1);
  assert.equal(bg3[0].id, "bg-1");
  assert.strictEqual(agyPlanSnapshot(def, sid), snap3);
});

test("planProgress counts completed, skipped, failed, total, current, and next", async () => {
  const bundle = await rolldown({
    input: fileURLToPath(new URL("../web/src/components/agent/helpers.ts", import.meta.url)),
    external: (id) => id.startsWith("@/"),
  });
  const { output } = await bundle.generate({ format: "cjs" });
  await bundle.close();
  const mod = { exports: {} as { planProgress: (entries: unknown[]) => { done: number; skipped: number; failed: number; total: number; current: { content: string } | null; next: { content: string } | null } } };
  const stubReq = (id: string) => {
    if (id === "@/lib/i18n") return { t: (k: string) => k };
    return {};
  };
  new Function("require", "module", "exports", output[0].code)(stubReq, mod, mod.exports);
  const p = mod.exports.planProgress([
    { content: "A", status: "completed" },
    { content: "B", status: "skipped" },
    { content: "C", status: "in_progress" },
    { content: "D", status: "pending" },
    { content: "E", status: "failed" },
  ]);
  assert.equal(p.done, 1);
  assert.equal(p.skipped, 1);
  assert.equal(p.failed, 1);
  assert.equal(p.total, 5);
  assert.equal(p.current?.content, "C");
  assert.equal(p.next?.content, "D");
});

test("runAcpTurn maps TodoWrite tool_call rawInput and Antigravity update_steps transcript into live plan events", async () => {
  // 1. Generic ACP agent sending TodoWrite rawInput
  {
    const items: AgentItem[] = [];
    const events: AgentEvent[] = [];
    const conn = {
      sessionInfo: new Map([["s1", { options: [] }]]),
      steer: async () => false,
      cancel: () => {},
      setOption: async () => {},
      prompt: async (_sid: string, _prompt: unknown[], handlers: { onUpdate: (u: unknown) => void }) => {
        handlers.onUpdate({
          sessionUpdate: "tool_call",
          toolCallId: "tc-1",
          title: "TodoWrite",
          status: "in_progress",
          rawInput: {
            todos: [
              { content: "Inspect code", status: "completed" },
              { content: "Add TODO bar", status: "in_progress" },
            ],
          },
        });
        handlers.onUpdate({
          sessionUpdate: "tool_call_update",
          toolCallId: "tc-1",
          title: "TodoWrite",
          status: "completed",
        });
        return { stopReason: "end_turn" };
      },
    };
    const host = {
      open: async () => ({ conn: conn as never, init: {} as never, sessionId: "s1", fresh: false }),
      name: () => "Claude Code",
      commands: () => [],
      safeOptions: (o: never) => o,
      rememberControls: () => {},
      controls: () => ({ controls: [], live: true }),
      context: () => "",
      guideSent: new Set<string>(),
      tutorSent: new Set<string>(),
      shownDir: tmp("etude-shown-"),
      version: () => 0,
      snapshotFile: () => null,
      changedSince: () => false,
      assertEnabled: () => {},
      permission: () => "allow" as const,
      tasks: () => [],
    };
    const ctx = {
      turn: { abort: new AbortController() } as never,
      items,
      emit: (e: AgentEvent) => events.push(e),
      beforeWrite: () => {
        throw new Error("plan tool must not trigger beforeWrite snapshot");
      },
      onChanged: () => {},
    };
    await runAcpTurn(host, ctx, {
      def: { id: "claude", name: "Claude", command: "claude", args: [] },
      earlier: [],
      input: { text: "go" } as never,
      atts: [],
      profile: { id: "p", name: "Agent", brain: {} } as never,
    });
    const planEvents = events.filter((e) => e.type === "plan");
    assert.equal(planEvents.length, 1);
    assert.deepEqual(planEvents[0].entries, [
      { content: "Inspect code", status: "completed" },
      { content: "Add TODO bar", status: "in_progress" },
    ]);
    const toolItem = items.find((it) => it.type === "tool");
    assert.ok(toolItem && toolItem.type === "tool");
    assert.equal(toolItem.lookup, true);
    assert.equal(toolItem.writes, undefined);
  }

  // 2. Antigravity agent sending bare "Run update_steps" while writing steps to transcript.jsonl
  {
    const home = tmp("etude-agy-turn-");
    const def = {
      id: "agy",
      name: "Antigravity",
      preset: "antigravity" as const,
      command: "agy",
      args: ["acp"],
      env: { HOME: home },
    };
    const appData = agyAppDataDir(def);
    const sid = "sess-turn-1";
    const logsDir = join(appData, "brain", sid, ".system_generated", "logs");
    mkdirSync(logsDir, { recursive: true });
    const tx = join(logsDir, "transcript.jsonl");
    // Pre-existing plan from an earlier turn must NOT be re-emitted on this new turn.
    writeFileSync(
      tx,
      JSON.stringify({
        step_index: 1,
        type: "PLANNER_RESPONSE",
        created_at: "2026-12-24T07:00:00Z",
        tool_calls: [{ name: "update_steps", args: { steps: JSON.stringify([{ status: "done", title: "Old turn step" }]) } }],
      }) + "\n",
    );

    const items: AgentItem[] = [];
    const events: AgentEvent[] = [];
    const conn = {
      sessionInfo: new Map([[sid, { options: [] }]]),
      steer: async () => false,
      cancel: () => {},
      setOption: async () => {},
      prompt: async (_sid: string, _prompt: unknown[], handlers: { onUpdate: (u: unknown) => void }) => {
        appendFileSync(
          tx,
          JSON.stringify({
            step_index: 2,
            type: "PLANNER_RESPONSE",
            created_at: "2026-12-24T08:00:00Z",
            tool_calls: [
              {
                name: "update_steps",
                args: { steps: JSON.stringify([{ status: "in_progress", title: "Build feature" }, { status: "pending", title: "Verify UI" }]) },
              },
            ],
          }) + "\n",
        );
        handlers.onUpdate({
          sessionUpdate: "tool_call",
          toolCallId: "tc-agy-1",
          title: "Run update_steps",
          status: "completed",
        });
        return { stopReason: "end_turn" };
      },
    };
    const host = {
      open: async () => ({ conn: conn as never, init: {} as never, sessionId: sid, fresh: false }),
      name: () => "Antigravity",
      commands: () => [],
      safeOptions: (o: never) => o,
      rememberControls: () => {},
      controls: () => ({ controls: [], live: true }),
      context: () => "",
      guideSent: new Set<string>(),
      tutorSent: new Set<string>(),
      shownDir: tmp("etude-agy-shown-"),
      version: () => 0,
      snapshotFile: () => null,
      changedSince: () => false,
      assertEnabled: () => {},
      permission: () => "allow" as const,
      tasks: () => [],
    };
    const ctx = {
      turn: { abort: new AbortController() } as never,
      items,
      emit: (e: AgentEvent) => events.push(e),
      beforeWrite: () => {
        throw new Error("update_steps must not trigger beforeWrite snapshot");
      },
      onChanged: () => {},
    };
    await runAcpTurn(host, ctx, {
      def,
      earlier: [],
      input: { text: "go" } as never,
      atts: [],
      profile: { id: "p", name: "Assistant", brain: {} } as never,
    });
    const planEvents = events.filter((e) => e.type === "plan");
    assert.equal(planEvents.length, 1);
    assert.deepEqual(planEvents[0].entries, [
      { content: "Build feature", status: "in_progress" },
      { content: "Verify UI", status: "pending" },
    ]);
    const toolItem = items.find((it) => it.type === "tool");
    assert.ok(toolItem && toolItem.type === "tool");
    assert.equal(toolItem.lookup, true);
    assert.equal(toolItem.writes, undefined);
  }
});
