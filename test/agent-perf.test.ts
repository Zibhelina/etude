import assert from "node:assert/strict";
import { mkdtempSync, rmSync, utimesSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { TurnStreams } from "../src/core/agent-streams.ts";
import { agyBackgroundSnapshot, resetAgyTaskCache } from "../src/core/agy-tasks.ts";
import { mergeClusterGraph } from "../src/server/routes-agent-hub.ts";

test("TurnStreams coalesces repeated tool and singleton updates in place", () => {
  const streams = new TurnStreams();
  const emitted: string[] = [];
  const emit = streams.record("t1", (e) => emitted.push(e.type));

  for (let i = 0; i < 100; i++) {
    emit({ type: "tool_start", item: { id: "call-1", name: "edit_file", input: `diff-${i}` } } as never);
  }
  emit({ type: "tool_end", item: { id: "call-1", name: "edit_file", output: "ok" } } as never);
  for (let i = 0; i < 50; i++) {
    emit({ type: "plan", steps: [{ title: `step-${i}`, status: "in_progress" }] } as never);
    emit({ type: "usage", input: i, output: i } as never);
  }

  const replayed: Array<{ type: string; [k: string]: unknown }> = [];
  streams.follow("t1", undefined, (e) => replayed.push(e as never), () => {});
  streams.finish("t1");

  assert.equal(emitted.length, 201);
  assert.equal(replayed.length, 3, "only latest state per tool id and singleton type should be retained");
  assert.equal(replayed[0].type, "tool_end");
  assert.equal(replayed[1].type, "plan");
  assert.equal(replayed[2].type, "usage");
});

test("agyBackgroundSnapshot caches unchanged DB within TTL and invalidates on mtime change", () => {
  resetAgyTaskCache();
  const dir = mkdtempSync(join(tmpdir(), "etude-agy-cache-"));
  try {
    const dbPath = join(dir, "conversation_summaries.db");
    const db = new DatabaseSync(dbPath);
    db.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        parent_conversation_id TEXT,
        agent_name TEXT,
        title TEXT,
        status TEXT,
        killed INTEGER DEFAULT 0,
        not_fully_idle INTEGER DEFAULT 0,
        last_modified_time TEXT
      );
      INSERT INTO conversation_summaries VALUES ('c1', 'p1', 'worker', 'Worker 1', 'CASCADE_RUN_STATUS_RUNNING', 0, 1, '2026-12-24T12:00:00Z');
    `);
    db.close();

    const def = { command: "agy", args: ["acp", "--app-data-dir", dir], env: {} };
    const s1 = agyBackgroundSnapshot(def);
    const s2 = agyBackgroundSnapshot(def);
    assert.equal(s1.hasDb, true);
    assert.equal(s1, s2, "second read with unchanged mtime/size should return cached snapshot");
    assert.equal(s1.byParent.get("p1")?.length, 1);

    const db2 = new DatabaseSync(dbPath);
    db2.exec(`INSERT INTO conversation_summaries VALUES ('c2', 'p1', 'worker', 'Worker 2', 'CASCADE_RUN_STATUS_RUNNING', 0, 1, '2026-12-24T12:01:00Z');`);
    db2.close();
    const bump = new Date(Date.now() + 5_000);
    utimesSync(dbPath, bump, bump);

    const s3 = agyBackgroundSnapshot(def);
    assert.notEqual(s3, s1, "snapshot should invalidate when DB changes");
    assert.equal(s3.byParent.get("p1")?.length, 2);
  } finally {
    resetAgyTaskCache();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("mergeClusterGraph uses backgroundTasksBatch once per poll instead of N per-conversation lookups", () => {
  let singleCalls = 0;
  let batchCalls = 0;
  let batchSize = 0;
  const convs = Array.from({ length: 12 }, (_, i) => ({
    id: `conv-${i}`,
    title: `Chat ${i}`,
    agent: "assistant",
    updatedAt: 1000 - i,
    createdAt: 1000 - i,
    archived: false,
  }));
  const graph = mergeClusterGraph(null, false, {
    listConversations: () => convs as never,
    backgroundTasks: () => {
      singleCalls++;
      return [];
    },
    backgroundTasksBatch: (ids: Iterable<string>) => {
      batchCalls++;
      const arr = [...ids];
      batchSize = arr.length;
      return new Map(arr.map((id) => [id, []]));
    },
    runningTurn: () => null,
  });
  assert.equal(singleCalls, 0);
  assert.equal(batchCalls, 1);
  assert.equal(batchSize, 12);
  assert.ok(graph);
});
