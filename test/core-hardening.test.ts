import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Db } from "../src/core/db.ts";
import { Etude, EtudeError } from "../src/core/engine.ts";
import { agentFor } from "../src/core/agent.ts";
import { AiError, aiVerdict, type AiSettings, type GradingContext } from "../src/core/ai.ts";
import { stripHtml } from "../src/core/query.ts";
import { normalizeLook } from "../src/core/notes.ts";
import { BannerError, normalizeBanner } from "../src/core/banner.ts";
import { loadCourseSource } from "../src/core/courses.ts";

const PNG_1X1 = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

function makeDir(t: TestContext, prefix = "etude-hardening-") {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), prefix));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test("Db.tx recovers cleanly after BEGIN IMMEDIATE failure and does not mask errors on failed ROLLBACK", async () => {
  const db = await Db.open(":memory:");
  try {
    const origExec = db.sql.exec.bind(db.sql);
    let failBegin = true;
    (db.sql as any).exec = (sql: string) => {
      if (failBegin && sql === "BEGIN IMMEDIATE") {
        failBegin = false;
        throw new Error("SQLITE_BUSY");
      }
      return origExec(sql);
    };

    // First tx fails on BEGIN IMMEDIATE; depth must remain 0 so subsequent tx works atomically.
    assert.throws(() => db.tx(() => {}), /SQLITE_BUSY/);

    db.tx(() => {
      db.run("INSERT INTO decks (name) VALUES (?)", "Recovered");
    });
    assert.ok(db.get("SELECT 1 FROM decks WHERE name = ?", "Recovered"));

    // A failing tx still rolls back properly (proving we are NOT stuck at depth > 0).
    assert.throws(() => {
      db.tx(() => {
        db.run("INSERT INTO decks (name) VALUES (?)", "RolledBack");
        throw new Error("boom");
      });
    }, /boom/);
    assert.equal(db.get("SELECT 1 FROM decks WHERE name = ?", "RolledBack"), undefined);

    // If SQLite already ended the transaction before ROLLBACK, ROLLBACK error must not mask the original error.
    (db.sql as any).exec = (sql: string) => {
      if (sql === "ROLLBACK") throw new Error("cannot rollback - no transaction is active");
      return origExec(sql);
    };
    assert.throws(() => {
      db.tx(() => {
        origExec("ROLLBACK");
        throw new Error("original-failure");
      });
    }, /original-failure/);
  } finally {
    db.close();
  }
});

test("storeAnswer and loadAnswer block media path traversal, handle missing files gracefully, and avoid filename collisions", async (t) => {
  const dir = makeDir(t);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => e.close());
  e.upsertItem({ id: "draw.1", type: "basic", deck: "Draw", fields: { front: "Sketch", back: "Box" } });
  const cardId = e.item("draw.1").cards[0].id;

  // Reject arbitrary media traversal and non-data URLs in storeAnswer via submit.
  await assert.rejects(e.submit(cardId, 1, { image: "media:../../etc/passwd" }), (err: unknown) => err instanceof EtudeError);
  await assert.rejects(e.submit(cardId, 1, { image: "media:answers/does-not-exist.png" }), (err: unknown) => err instanceof EtudeError);
  await assert.rejects(e.submit(cardId, 1, { image: "/etc/passwd" }), (err: unknown) => err instanceof EtudeError);

  // Two PNG submissions in the same millisecond get distinct filenames (random suffix).
  const dataUrl = `data:image/png;base64,${PNG_1X1.toString("base64")}`;
  const realNow = Date.now;
  Date.now = () => 1700000000000;
  let a1Id: number | null = null;
  let a2Id: number | null = null;
  try {
    a1Id = (await e.submit(cardId, 1, { image: dataUrl })).attemptId;
    a2Id = (await e.submit(cardId, 1, { image: dataUrl })).attemptId;
  } finally {
    Date.now = realNow;
  }
  const ans1 = JSON.parse(e.db.get("SELECT answer FROM attempts WHERE id = ?", a1Id)!.answer);
  const ans2 = JSON.parse(e.db.get("SELECT answer FROM attempts WHERE id = ?", a2Id)!.answer);
  assert.match(ans1.image, /^media:answers\/\d+-1700000000000-[0-9a-f]{8}\.png$/);
  assert.match(ans2.image, /^media:answers\/\d+-1700000000000-[0-9a-f]{8}\.png$/);
  assert.notEqual(ans1.image, ans2.image);

  // loadAnswer must never read outside mediaDir or crash with ENOENT on missing/malicious DB rows.
  const secret = join(dir, "outside.png");
  writeFileSync(secret, PNG_1X1);
  const loadedTraversal = (e as any).loadAnswer({ image: "media:../outside.png", strokes: 2 });
  assert.equal(loadedTraversal.image, undefined);
  assert.equal(loadedTraversal.strokes, 2);

  const loadedMissing = (e as any).loadAnswer({ image: "media:answers/999-1-deadbeef.png", strokes: 1 });
  assert.equal(loadedMissing.image, undefined);
  assert.equal(loadedMissing.strokes, 1);

  const loadedValid = (e as any).loadAnswer(ans1);
  assert.equal(loadedValid.image, dataUrl);
});

test("Agent.attachment rejects convId traversal and Agent.shownFile rejects raw substring matches", async (t) => {
  const dir = makeDir(t);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => e.close());
  const a = agentFor(e);
  const conv = a.createConversation();

  // Plant a decoy JSON outside attachmentDir that matches `a*.json`.
  writeFileSync(join(dir, "aleak.json"), JSON.stringify({ id: "aleak", name: "x", kind: "text", mime: "text/plain", bytes: 1, path: "/etc/passwd" }));
  assert.throws(() => a.attachment("..", "aleak"), /no attachment/i);
  assert.throws(() => a.attachment(`../${conv.id}`, "aleak"), /no attachment/i);
  assert.throws(() => a.attachment("nonexistent", "a123456"), /no conversation/i);

  // Legitimate attachment still resolves.
  const att = a.addAttachment(conv.id, "note.txt", new TextEncoder().encode("hello"));
  assert.equal(a.attachment(conv.id, att.id).name, "note.txt");

  // shownFile rejects substring matches (e.g. `/tmp/x.png` inside `/tmp/x.png.bak` or tool output).
  const secret = join(dir, "sub.png");
  writeFileSync(secret, PNG_1X1);
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ id: "ext", name: "Ext", command: "echo", args: [] }] } });
  e.addAgentProfile({ id: "p-ext", name: "Ext", brain: { kind: "external", agent: "ext" } });
  const extConv = a.createConversation(null, "p-ext");
  a.store.run(
    "INSERT INTO agent_messages (conversation_id, role, content, created) VALUES (?, 'assistant', ?, ?)",
    extConv.id,
    JSON.stringify({
      text: `Saved backup at ${secret}.bak`,
      items: [
        { type: "tool", id: "t1", tool: "acp", label: "ls", status: "done", output: secret },
        { type: "text", text: `Saved backup at ${secret}.bak` },
      ],
      model: "Ext",
      ms: 1,
      changed: false,
    }),
    new Date().toISOString(),
  );
  assert.throws(() => a.shownFile(extConv.id, secret), /isn't part of this chat/i);
});

test("stripHtml handles out-of-range numeric HTML entities without crashing", () => {
  assert.equal(stripHtml("&#65; &#x42;"), "A B");
  assert.equal(stripHtml("bad &#9999999; and &#x110000; ok"), "bad &#9999999; and &#x110000; ok");
  assert.equal(stripHtml("<p>hi &#999999999999999999;</p>"), " hi &#999999999999999999; ");
});

test("normalizeLook and normalizeBanner reject bare 'image:' cleanly and writeFromSync handles empty look", async (t) => {
  assert.throws(() => normalizeLook({ cover: "image:" }), (err: unknown) => err instanceof EtudeError && err.status === 400);
  assert.throws(() => normalizeLook({ cover: "image:media:" }), (err: unknown) => err instanceof EtudeError && err.status === 400);
  assert.throws(() => normalizeBanner("image:"), (err: unknown) => err instanceof BannerError);
  assert.throws(() => normalizeBanner("image:media:"), (err: unknown) => err instanceof BannerError);

  const dir = makeDir(t);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => e.close());
  const ok = e.notes.writeFromSync("sync-note-1", {
    kind: "page",
    title: "Synced",
    look: "",
    doc: JSON.stringify({ type: "doc", content: [{ type: "paragraph", content: [{ type: "text", text: "ok" }] }] }),
  });
  assert.equal(ok, true);
  assert.deepEqual(e.notes.get("sync-note-1").look, {});
});

test("renameTag rejects empty normalized source or target tags", async (t) => {
  const dir = makeDir(t);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => e.close());
  assert.throws(() => e.renameTag("", "valid"), (err: unknown) => err instanceof EtudeError);
  assert.throws(() => e.renameTag("   ", "valid"), (err: unknown) => err instanceof EtudeError);
  assert.throws(() => e.renameTag("::", "valid"), (err: unknown) => err instanceof EtudeError);
  assert.throws(() => e.renameTag("valid", ""), (err: unknown) => err instanceof EtudeError);
  assert.throws(() => e.renameTag("valid", "::::"), (err: unknown) => err instanceof EtudeError);
});

test("loadCourseSource rejects course.json output paths that escape the course folder", (t) => {
  const dir = makeDir(t);
  const courseDir = join(dir, "course");
  mkdirSync(courseDir, { recursive: true });
  writeFileSync(join(dir, "secret.html"), "<h1>SECRET</h1>");
  writeFileSync(join(courseDir, "course.json"), JSON.stringify({ id: "evil", title: "Evil", output: "../secret.html" }));
  assert.throws(() => loadCourseSource(courseDir), (err: unknown) => err instanceof EtudeError && /stay inside/i.test(err.message));

  writeFileSync(join(courseDir, "course.json"), JSON.stringify({ id: "evil", title: "Evil", output: "/etc/passwd" }));
  assert.throws(() => loadCourseSource(courseDir), (err: unknown) => err instanceof EtudeError && /stay inside/i.test(err.message));

  // Valid in-folder output still loads cleanly.
  writeFileSync(join(courseDir, "index.html"), "<!doctype html><title>Good</title><p>Hello</p>");
  writeFileSync(join(courseDir, "course.json"), JSON.stringify({ id: "good-course", title: "Good", output: "index.html" }));
  const pkg = loadCourseSource(courseDir);
  assert.equal(pkg.manifest.id, "good-course");
});

test("Etude.close runs all closing hooks and closes the database even if a hook throws", async (t) => {
  const dir = makeDir(t);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  const ran: string[] = [];
  e.onClose(() => {
    ran.push("first");
    throw new Error("hook-boom");
  });
  e.onClose(() => {
    ran.push("second");
  });

  // Must not throw and must execute remaining hooks + close SQLite handle.
  assert.doesNotThrow(() => e.close());
  assert.deepEqual(ran, ["first", "second"]);
  assert.throws(() => e.db.get("SELECT 1"), /closed|not open|database/i);
});

test("paidContent escapes LIKE wildcards and folders reject slashes in display names", async (t) => {
  const dir = makeDir(t);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => e.close());

  // Deck name with `_` must not wildcard-match another deck in paidContent().
  e.upsertItem({ id: "i.paid", type: "basic", deck: "A_B::Sub", fields: { front: "p", back: "1" } });
  e.upsertItem({ id: "i.free", type: "basic", deck: "AXB::Sub", fields: { front: "f", back: "2" } });
  e.db.setSetting("market", { installed: { "paid-1": { kind: "deck", ids: ["A_B"] } } });
  const paid = e.paidContent();
  assert.equal(paid.items.has("i.paid"), true);
  assert.equal(paid.items.has("i.free"), false);

  // Folders reject `/` in display names on open() and edit().
  const folderDir = join(dir, "vault");
  mkdirSync(folderDir, { recursive: true });
  assert.throws(() => e.folders.open(folderDir, { name: "Bad/Name" }), (err: unknown) => err instanceof EtudeError);
  const opened = e.folders.open(folderDir, { name: "GoodName" });
  assert.throws(() => e.folders.edit(opened.id, { name: "Still/Bad" }), (err: unknown) => err instanceof EtudeError);
});

test("aiVerdict wraps invalid LLM JSON as AiError and guards NaN decision probabilities", async (t) => {
  const ctx: GradingContext = {
    card: [{ label: "prompt", text: "2+2" }],
    instructions: [],
    answerText: "4",
    answerImage: null,
  };
  const llmSettings: AiSettings = {
    decision: null,
    feedback: { kind: "openai-chat", url: "http://provider.test/chat", model: "m" },
    vision: null,
    autoFeedback: "never",
    language: "English",
  };
  t.mock.method(globalThis, "fetch", async () => new Response(JSON.stringify({ choices: [{ message: { content: "{not valid json}" } }] })));
  await assert.rejects(aiVerdict(llmSettings, ctx), (err: unknown) => err instanceof AiError);

  t.mock.restoreAll();
  const decSettings: AiSettings = {
    decision: { kind: "openrouter-decisions", url: "http://provider.test/decide", model: "d" },
    feedback: null,
    vision: null,
    autoFeedback: "never",
    language: "English",
  };
  t.mock.method(
    globalThis,
    "fetch",
    async () => new Response(JSON.stringify({ answers: { verdict: { type: "score", probabilities: { "0": "bad", "1": 0.2, "2": 0.8 }, score: "nan", confidence: 0.8 } } })),
  );
  const v = await aiVerdict(decSettings, ctx);
  assert.equal(v.verdict, "correct");
  assert.equal(Number.isFinite(v.score), true);
});

test("duplicateAgentProfile rolls back added ai.agents entry if addAgentProfile fails", async (t) => {
  const dir = makeDir(t);
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  t.after(() => e.close());
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ id: "orig", name: "Orig", command: "echo", args: [] }] } });
  e.addAgentProfile({ id: "p-orig", name: "Orig", brain: { kind: "external", agent: "orig" } });
  const beforeIds = (e.settings().ai.agents ?? []).map((a) => a.id);

  t.mock.method(e, "addAgentProfile", () => {
    throw new EtudeError("profile limit reached");
  });
  assert.throws(() => e.duplicateAgentProfile("p-orig", "Orig Copy"), /profile limit reached/);
  const afterIds = (e.settings().ai.agents ?? []).map((a) => a.id);
  assert.deepEqual(afterIds, beforeIds, "copied ai.agents entry must be rolled back on failure");
});

