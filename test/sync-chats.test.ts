import { tmpdir } from "node:os";
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { agentFor } from "../src/core/agent.ts";
import { syncFor } from "../src/core/sync/client.ts";
import { drain, install, receive, rows, type Change } from "../src/core/sync/log.ts";
import { project, projectChanges } from "../src/core/sync/project.ts";

const temp = () => mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "sync-chats-"));
const password = "a test Sync password";

async function pair(dir: string) {
  const a = await Etude.open(join(dir, "a.db"), { home: join(dir, "ha") });
  const b = await Etude.open(join(dir, "b.db"), { home: join(dir, "hb") });
  return { a, b, folder: join(dir, "shared") };
}

const both = async (a: Etude, b: Etude) => {
  await syncFor(a).now({ waitMedia: true });
  await syncFor(b).now({ waitMedia: true });
  await syncFor(a).now({ waitMedia: true });
};

/** Relational chat view keyed by stable identities (conversation id, message sync_id), preserving message order. */
function chatRelational(e: Etude) {
  const convs = e.db.all("SELECT id,title,model,created,updated,auto_title,acp_agent,acp_session,profile,pinned FROM agent_conversations ORDER BY id");
  const msgs = e.db.all("SELECT conversation_id,role,content,created,snapshot,undone,sync_id FROM agent_messages ORDER BY conversation_id,id");
  return JSON.parse(JSON.stringify({ convs, msgs }));
}

let copies = 0;
async function rebuiltChats(e: Etude, dir: string) {
  const file = join(dir, `copy-${copies++}.db`);
  if (e.db.sql.serialize) writeFileSync(file, e.db.sql.serialize());
  else e.db.run("VACUUM INTO ?", file);
  const copy = await Etude.open(file, { home: join(dir, `copy-home-${copies}`) });
  try {
    project(copy);
    return chatRelational(copy);
  } finally {
    copy.close();
    for (const f of [file, file + "-wal", file + "-shm"]) rmSync(f, { force: true });
  }
}

test("fresh device joining existing vault does not clobber remote agentProfiles, theme, or vim", async () => {
  const dir = temp();
  const { a, b, folder } = await pair(dir);
  try {
    a.updateSettings({
      theme: "paper",
      vim: true,
      dayStartHour: 6,
      ai: { ...a.settings().ai, agents: [{ id: "tutor", name: "Tutor", command: "hermes", args: ["-p", "tutor", "acp"] }] },
    });
    a.addAgentProfile({ name: "Tutor", personality: "Concise.", brain: { kind: "external", agent: "tutor", via: "hermes", hermes: "tutor" } }, { makeDefault: true });
    syncFor(a).setup({ folder });
    await syncFor(a).unlock({ password });
    await syncFor(a).now({ waitMedia: true });

    // Time advances before Device B installs and completes onboarding (which writes a default settings row).
    await new Promise((r) => setTimeout(r, 25));
    b.updateSettings({ onboarding: { done: true, level: "standard" } });
    assert.equal(b.settings().theme, "midnight");
    assert.equal(b.settings().vim, false);
    assert.deepEqual(b.settings().agentProfiles.map((p) => p.id), ["minimi"]);

    syncFor(b).setup({ folder });
    await syncFor(b).unlock({ password });
    await syncFor(b).now({ waitMedia: true });
    await syncFor(a).now({ waitMedia: true });

    for (const e of [b, a]) {
      const s = e.settings();
      assert.deepEqual(s.agentProfiles.map((p) => p.id), ["minimi", "tutor"]);
      assert.equal(s.agentProfile, "tutor");
      assert.equal(s.theme, "paper");
      assert.equal(s.vim, true);
      assert.equal(s.dayStartHour, 6);
    }
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("fresh device edits after setup() before first sync preserve remote settings while applying explicit local edits", async () => {
  const dir = temp();
  const { a, b, folder } = await pair(dir);
  try {
    a.updateSettings({ theme: "paper", vim: false });
    a.addAgentProfile({ name: "Coach", personality: "Direct.", brain: { kind: "model", model: null } }, { makeDefault: true });
    syncFor(a).setup({ folder });
    await syncFor(a).unlock({ password });
    await syncFor(a).now({ waitMedia: true });

    await new Promise((r) => setTimeout(r, 25));
    // Device B sets up Sync on a fresh DB, runs local-only onboarding, and explicitly enables vim before first sync.
    syncFor(b).setup({ folder });
    b.updateSettings({ onboarding: { done: true, level: "simple" } });
    b.updateSettings({ vim: true });
    await syncFor(b).unlock({ password });
    await both(b, a);

    for (const e of [b, a]) {
      const s = e.settings();
      assert.deepEqual(s.agentProfiles.map((p) => p.id), ["minimi", "coach"]);
      assert.equal(s.agentProfile, "coach");
      assert.equal(s.theme, "paper");
      assert.equal(s.vim, true);
    }
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("brand-new vault still uploads pre-existing settings and agentProfiles cleanly", async () => {
  const dir = temp();
  const { a, b, folder } = await pair(dir);
  try {
    a.updateSettings({ theme: "paper", dayStartHour: 7 });
    a.addAgentProfile({ name: "Study Buddy", personality: "Helpful.", brain: { kind: "model", model: null } }, { makeDefault: true });
    syncFor(a).setup({ folder });
    // An explicit local edit after setup() and before the first sync must not prevent bootstrapping prior settings.
    a.updateSettings({ vim: true });
    await syncFor(a).unlock({ password });
    await syncFor(a).now({ waitMedia: true });

    syncFor(b).setup({ folder });
    await syncFor(b).unlock({ password });
    await syncFor(b).now({ waitMedia: true });

    const s = b.settings();
    assert.deepEqual(s.agentProfiles.map((p) => p.id), ["minimi", "study-buddy"]);
    assert.equal(s.agentProfile, "study-buddy");
    assert.equal(s.theme, "paper");
    assert.equal(s.dayStartHour, 7);
    assert.equal(s.vim, true);
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("Ask chats sync bidirectionally: compact wire payload, local traces/snapshots/ACP preserved, rename/pin/delete, project parity", async () => {
  const dir = temp();
  const { a, b, folder } = await pair(dir);
  try {
    for (const e of [a, b]) {
      syncFor(e).setup({ folder });
      await syncFor(e).unlock({ password });
    }
    a.addAgentProfile({ name: "Tutor", personality: "Clear.", brain: { kind: "model", model: null } });
    const agA = agentFor(a);
    const agB = agentFor(b);

    const conv = agA.createConversation("etude:fast", "tutor");
    // Attach machine-local ACP binding on A; updating acp_agent/acp_session must not emit sync events.
    drain(a.db);
    const beforeAcp = a.db.get("SELECT count(*) n FROM sync_outbox")!.n;
    a.db.run("UPDATE agent_conversations SET acp_agent=?, acp_session=? WHERE id=?", "tutor-acp", "sess-local-1", conv.id);
    assert.equal(a.db.get("SELECT count(*) n FROM sync_outbox")!.n, beforeAcp, "ACP binding writes stay local");

    const hugeOutput = "tool-trace-".repeat(20_000); // ~220 KB tool output
    const richAssistant = {
      text: "Here is your study plan.",
      items: [
        { type: "tool", id: "t1", tool: "etude_run", label: "etude decks", status: "done", output: hugeOutput },
        { type: "text", text: "Here is your study plan." },
      ],
      llm: [{ role: "assistant", content: "", toolCalls: [{ id: "t1", name: "etude_run", arguments: "{}" }] }, { role: "tool", toolCallId: "t1", content: hugeOutput.slice(0, 2000) }],
      model: "gpt-test",
      modelRef: "etude:fast",
      ms: 420,
      changed: true,
      changes: ["created deck Review"],
      usage: { used: 1200, size: 128000 },
      shown: { "/local/path/chart.png": "chart.png" },
    };
    const snapPath = join(dir, "local-snap.db");
    a.db.run(
      "INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, 'user', ?, ?)",
      conv.id,
      JSON.stringify({ text: "Make me a study plan", attachments: [] }),
      "2026-12-01T10:00:00.000Z",
    );
    a.db.run(
      "INSERT INTO agent_messages (conversation_id, role, content, created, snapshot) VALUES (?, 'assistant', ?, ?, ?)",
      conv.id,
      JSON.stringify(richAssistant),
      "2026-12-01T10:00:05.000Z",
      snapPath,
    );
    a.db.run(
      "INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, 'user', ?, ?)",
      conv.id,
      JSON.stringify({ text: "Thanks!", attachments: [] }),
      "2026-12-01T10:01:00.000Z",
    );
    a.db.run("UPDATE agent_conversations SET title=?, updated=? WHERE id=?", "Study plan", "2026-12-01T10:01:00.000Z", conv.id);

    await both(a, b);

    // Wire register stripped bulky `items` and `llm`, while keeping compact `shown` file pointers.
    const syncedMsgs = [...rows(a.db, "agent_messages").values()];
    const wireAssistant = syncedMsgs.find((m) => m.role === "assistant")!;
    assert.ok(wireAssistant.content.length < 1000, `expected compact wire content, got ${wireAssistant.content.length} bytes`);
    const wireParsed = JSON.parse(wireAssistant.content);
    assert.equal(wireParsed.text, "Here is your study plan.");
    assert.equal(wireParsed.model, "gpt-test");
    assert.equal(wireParsed.modelRef, "etude:fast");
    assert.deepEqual(wireParsed.usage, { used: 1200, size: 128000 });
    assert.equal("items" in wireParsed, false);
    assert.equal("llm" in wireParsed, false);
    assert.deepEqual(wireParsed.shown, { "/local/path/chart.png": "chart.png" });

    // Device B received the conversation & ordered messages with renderable `items`, and no local ACP/snapshot state.
    const convB = agB.conversation(conv.id);
    assert.equal(convB.title, "Study plan");
    assert.equal(convB.profile, "tutor");
    assert.equal(convB.acpSession, undefined);
    const rowConvB = b.db.get("SELECT acp_agent, acp_session FROM agent_conversations WHERE id=?", conv.id)!;
    assert.equal(rowConvB.acp_agent, null);
    assert.equal(rowConvB.acp_session, null);
    assert.deepEqual(convB.messages.map((m) => [m.role, (m.content as any).text]), [
      ["user", "Make me a study plan"],
      ["assistant", "Here is your study plan."],
      ["user", "Thanks!"],
    ]);
    const assistantB = convB.messages[1];
    assert.deepEqual((assistantB.content as any).items, [{ type: "text", text: "Here is your study plan." }]);
    assert.deepEqual((assistantB.content as any).llm, []);
    assert.deepEqual((assistantB.content as any).shown, { "/local/path/chart.png": "chart.png" });
    assert.equal(assistantB.snapshot, null);

    // Device A preserved its local ACP binding, full tool trace `items`, `llm`, `shown`, and `snapshot`.
    const rowConvA = a.db.get("SELECT acp_agent, acp_session FROM agent_conversations WHERE id=?", conv.id)!;
    assert.equal(rowConvA.acp_agent, "tutor-acp");
    assert.equal(rowConvA.acp_session, "sess-local-1");
    const assistantRowA = a.db.get("SELECT content, snapshot FROM agent_messages WHERE conversation_id=? AND role='assistant'", conv.id)!;
    assert.equal(assistantRowA.snapshot, snapPath);
    assert.deepEqual(JSON.parse(assistantRowA.content), richAssistant);

    // Rename, pin, and mark undone on Device B -> sync back to Device A without losing A's local state.
    agB.renameConversation(conv.id, "Renamed on mobile");
    agB.pinConversation(conv.id, true);
    b.db.run("UPDATE agent_messages SET undone=1 WHERE conversation_id=? AND role='assistant'", conv.id);
    await both(b, a);

    const updatedConvA = agA.conversation(conv.id);
    assert.equal(updatedConvA.title, "Renamed on mobile");
    assert.equal(updatedConvA.autoTitle, false);
    assert.equal(updatedConvA.pinned, true);
    assert.equal(a.db.get("SELECT acp_agent, acp_session FROM agent_conversations WHERE id=?", conv.id)!.acp_session, "sess-local-1");
    const updatedAssistantA = a.db.get("SELECT content, snapshot, undone FROM agent_messages WHERE conversation_id=? AND role='assistant'", conv.id)!;
    assert.equal(updatedAssistantA.undone, 1);
    assert.equal(updatedAssistantA.snapshot, snapPath);
    assert.deepEqual(JSON.parse(updatedAssistantA.content), richAssistant);

    // Incremental projection matches full rebuild on both devices, with zero fallback.
    for (const e of [a, b]) {
      assert.equal(e.db.get("SELECT value FROM sync_meta WHERE key='fallback'"), undefined);
      assert.deepEqual(chatRelational(e), await rebuiltChats(e, dir));
    }

    // Deleting the conversation on B deletes it and its messages on A too, without emitting orphaned message tombstones.
    await agB.deleteConversation(conv.id);
    drain(b.db);
    assert.equal(b.db.get("SELECT count(*) n FROM sync_deleted WHERE tbl='agent_messages'")!.n, 0, "cascade delete skips individual message tombstones");
    await both(b, a);
    assert.equal(a.db.get("SELECT 1 FROM agent_conversations WHERE id=?", conv.id), undefined);
    assert.equal(a.db.get("SELECT count(*) n FROM agent_messages WHERE conversation_id=?", conv.id)!.n, 0);
    for (const e of [a, b]) assert.deepEqual(chatRelational(e), await rebuiltChats(e, dir));
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("out-of-order chat delivery: messages before conversation arrive cleanly on projectDirty and match full rebuild", async () => {
  const dir = temp();
  const { a, b, folder } = await pair(dir);
  try {
    for (const e of [a, b]) syncFor(e).setup({ folder });
    const deliver = (from: Etude, to: Etude, filter: (e: Change) => boolean) => {
      drain(from.db);
      for (const r of from.db.all("SELECT id,body FROM sync_events ORDER BY id")) {
        const ev = JSON.parse(r.body) as Change;
        if (filter(ev)) receive(to.db, r.id, ev);
      }
      projectChanges(to);
    };
    const conv = agentFor(a).createConversation("etude:fast");
    a.db.run("INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, 'user', ?, ?)", conv.id, JSON.stringify({ text: "Second", attachments: [] }), "2026-12-01T10:02:00.000Z");
    a.db.run("INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, 'user', ?, ?)", conv.id, JSON.stringify({ text: "First", attachments: [] }), "2026-12-01T10:01:00.000Z");

    // Establish initial projection fingerprint on B so subsequent delivery uses projectDirty().
    projectChanges(b);
    deliver(a, b, (ev) => ev.table === "agent_messages");
    assert.equal(b.db.get("SELECT count(*) n FROM agent_messages")!.n, 0);
    assert.equal(b.db.get("SELECT value FROM sync_meta WHERE key='fallback'"), undefined);

    deliver(a, b, (ev) => ev.table === "agent_conversations");
    assert.deepEqual(
      agentFor(b).conversation(conv.id).messages.map((m) => (m.content as any).text),
      ["First", "Second"],
      "messages sorted by (created, sync_id) when parent conversation arrives",
    );
    assert.equal(b.db.get("SELECT value FROM sync_meta WHERE key='fallback'"), undefined);
    assert.deepEqual(chatRelational(b), await rebuiltChats(b, dir));
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});

test("late-joiner upgrade (chatsLate) migrates pre-existing chats once and rebuilds sync_registers_ref index", async () => {
  const dir = temp();
  const { a, b, folder } = await pair(dir);
  try {
    for (const e of [a, b]) {
      syncFor(e).setup({ folder });
      await syncFor(e).unlock({ password });
    }
    await both(a, b);

    // Simulate an older synced DB: no chat triggers, old sync_registers_ref index without /conversation_id, pre-existing local chat.
    const conv = agentFor(a).createConversation("etude:fast");
    a.db.run("INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, 'user', ?, ?)", conv.id, JSON.stringify({ text: "Before upgrade", attachments: [] }), "2026-12-01T09:00:00.000Z");
    a.db.run("UPDATE agent_conversations SET title=? WHERE id=?", "Legacy chat", conv.id);
    for (const t of ["agent_conversations", "agent_messages"]) {
      for (const op of ["insert", "update", "delete"]) a.db.sql.exec(`DROP TRIGGER sync_${t}_${op}`);
      a.db.run("DELETE FROM sync_outbox WHERE tbl=?", t);
      a.db.run("DELETE FROM sync_registers WHERE tbl=?", t);
    }
    a.db.sql.exec("DROP INDEX sync_registers_ref; CREATE INDEX sync_registers_ref ON sync_registers(tbl,field,value) WHERE field IN ('/deck_id','/preset_id','/item_id','/card_id','/review_id','/attempt_id','/type');");

    // Full rebuild before migration must not drop unsent local chats.
    project(a);
    assert.ok(a.db.get("SELECT 1 FROM agent_conversations WHERE id=?", conv.id));
    assert.equal(a.db.get("SELECT count(*) n FROM agent_messages WHERE conversation_id=?", conv.id)!.n, 1);

    // Upgrading installs triggers, rebuilds sync_registers_ref, and enqueues existing chats exactly once.
    install(a.db);
    install(a.db);
    assert.match(a.db.get("SELECT sql FROM sqlite_master WHERE type='index' AND name='sync_registers_ref'")!.sql, /\/conversation_id/);
    assert.equal(a.db.get("SELECT count(*) n FROM sync_outbox WHERE tbl='agent_conversations' AND key=?", conv.id)!.n, 1);
    assert.equal(a.db.get("SELECT count(*) n FROM sync_outbox WHERE tbl='agent_messages'")!.n, 1);

    await both(a, b);
    const convB = agentFor(b).conversation(conv.id);
    assert.equal(convB.title, "Legacy chat");
    assert.equal(convB.messages.length, 1);
    assert.equal((convB.messages[0].content as any).text, "Before upgrade");
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
