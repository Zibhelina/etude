import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { parseSync } from "vite";
import { serveMcp } from "../src/cli/commands/mcp-protocol.ts";
import { createMcpTools } from "../src/cli/commands/mcp-tools.ts";
import { COMMANDS } from "../src/cli/registry.ts";
import { run } from "../src/cli/run.ts";
import { agentFor } from "../src/core/agent.ts";
import { executeTool } from "../src/core/agent-tool-runner.ts";
import type { AgentItem } from "../src/core/agent-types.ts";
import { expandRRule } from "../src/core/calendar-recurrence.ts";
import { applySettingsPatch, type SettingsPatch } from "../src/core/engine-settings.ts";
import { Etude, EtudeError } from "../src/core/engine.ts";
import { buildHomeSummary, libraryDueBadge, recordHomeVisit } from "../src/core/home.ts";
import { readHomeRecent } from "../src/core/home-recent.ts";
import { readHomeTimeline } from "../src/core/home-timeline.ts";
import { buildIndex, buildSubmission, entryJson, fetchIndex, installFile } from "../src/core/market.ts";
import { checkEntry, isMarketIndex, parseMarketIndex, summarize, validateEntry } from "../src/core/market-entry.ts";
import { resolveNote, resolveParentId, resolvedPath, updateNote } from "../src/core/note-operations.ts";
import { docFromText } from "../src/core/notes.ts";
import { createSpeech } from "../src/core/speech.ts";
import { parseVoxtypeStdout, transcribeGemini, transcribeMultipart, transcribeOpenRouter, transcribeVoxtype, speakOpenRouter } from "../src/core/speech-providers.ts";
import { createApp } from "../src/server/app.ts";

async function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-domains-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return { e, home };
}

test("speech strips Voxtype diagnostics and releases the audio file even on failure", async () => {
  assert.equal(parseVoxtypeStdout("Loading audio file: x\nAudio format: wav\n hello "), "hello");
  for (const fail of [false, true]) {
    let path = "";
    const result = transcribeVoxtype({ data: "YWJj", format: "wav" }, async (file) => {
      path = file;
      assert.equal(readFileSync(file, "utf8"), "abc");
      if (fail) throw new Error("transcription failed");
      return "Processing 3 samples\r\n first line\r\nsecond line ";
    });
    if (fail) await assert.rejects(result, /transcription failed/);
    else assert.equal(await result, "first line\nsecond line");
    assert.ok(path.endsWith(".wav"));
    assert.equal(existsSync(path), false);
  }
});

test("speech validates clips and local URLs before requesting consent or contacting providers", async (t) => {
  const { e } = await collection(t);
  e.requireAiConsent = true;
  const speech = createSpeech(e);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({}));
  await assert.rejects(speech.transcribe({ data: 1 }), { status: 400 });
  await assert.rejects(speech.transcribe({ data: "a".repeat(24 * 1024 * 1024 + 1) }), { status: 413 });
  const local = await speech.transcribe({ data: "AAAA", model: "local/custom", localUrl: "https://example.invalid" });
  assert.ok("error" in local && local.status === 400);
  const remote = await speech.transcribe({ data: "AAAA", model: "direct:groq/whisper" });
  assert.ok("error" in remote && remote.status === 409 && remote.provider === "api.groq.com");
  const speak = await speech.speak({ text: "hello" });
  assert.ok("error" in speak && speak.status === 409 && speak.code === "ai_consent");
  assert.equal(fetch.mock.callCount(), 0);
});

test("Home combines deck, recent and calendar sections while the badge skips the agenda", async (t) => {
  const { e } = await collection(t);
  const now = new Date(2026, 2, 7, 12);
  e.upsertItem({ id: "one", deck: "Study::Unit", type: "basic", fields: { front: "Q", back: "A" } });
  e.db.run("UPDATE cards SET due = ?", now.toISOString());
  const note = e.notes.create({ title: "Outline", doc: docFromText("First paragraph") });
  recordHomeVisit(e, { kind: "page", id: note.id, dwellMs: 12_000, now });
  e.calendar.createEvent({ title: "Group study", startAt: "2026-03-08", allDay: true });
  const agenda = t.mock.method(e, "agenda");
  const badge = libraryDueBadge(e);
  assert.equal(agenda.mock.callCount(), 0);
  assert.equal(badge.dueTotal, buildHomeSummary(e).today.dueTotal);
  const home = buildHomeSummary(e, { now });
  assert.deepEqual(home.today.topDecks.map((d) => [d.name, d.cards]), [["Study", 1]]);
  assert.equal(home.progress.latestNote?.id, note.id);
  assert.ok(home.jumpBackIn.some((n) => n.kind === "page" && n.excerpt === "First paragraph"));
  assert.deepEqual(home.upcoming, readHomeTimeline(e, now, true));
  assert.deepEqual(home.upcoming.map((x) => [x.title, x.daysUntil]), [["Group study", 1]]);
});

test("recurrence counts excluded slots and carries future exceptions across a DST split", async (t) => {
  const { e } = await collection(t);
  const master = e.calendar.createEvent({
    title: "Session", startAt: "2026-03-07T17:00:00Z", endAt: "2026-03-07T18:00:00Z",
    timezone: "America/Los_Angeles", rrule: "FREQ=DAILY;COUNT=5", exdates: ["2026-03-10T16:00:00Z"],
  });
  const start = "2026-03-06T00:00:00Z", end = "2026-03-14T00:00:00Z";
  assert.deepEqual(expandRRule(master, start, end).map((s) => s.startAt), [
    "2026-03-07T17:00:00.000Z", "2026-03-08T16:00:00.000Z", "2026-03-09T16:00:00.000Z", "2026-03-11T16:00:00.000Z",
  ]);
  e.calendar.updateEvent(master.id, { title: "Final" }, "this", "2026-03-11T16:00:00Z");
  const next = e.calendar.updateEvent(master.id, { startAt: "2026-03-09T17:00:00Z" }, "following", "2026-03-09T16:00:00Z");
  assert.deepEqual(next.exdates, ["2026-03-10T17:00:00.000Z"]);
  const events = e.calendar.listEvents({ start, end });
  assert.equal(events.length, 4);
  assert.equal(events.at(-1)?.title, "Final");
  assert.equal(events.at(-1)?.startAt, "2026-03-11T17:00:00.000Z");
});

test("MCP processes fragmented lines in order, ignores notifications and enforces tool policy", async () => {
  const tools = await createMcpTools({ flags: { slim: true, "read-only": true }, dbPath: ":memory:" });
  const replies: string[] = [];
  async function* chunks() {
    yield '\n{\n{"method":"notifications/initialized"}\r\n{"method":"pi';
    yield 'ng","id":"a"}\n{"method":"tools/list","id":2}\n';
    yield '{"method":"tools/call","id":3,"params":{"name":"etude_run","arguments":{"argv":["note","new","Test"]}}}\n';
    yield '{"method":"ping","id":4}';
  }
  await serveMcp(tools, chunks(), (line) => replies.push(line));
  assert.equal(replies.length, 4);
  assert.ok(replies.every((line) => line.endsWith("\n")));
  assert.equal(JSON.parse(replies[0]).error.code, -32700);
  assert.deepEqual(JSON.parse(replies[1]), { jsonrpc: "2.0", id: "a", result: {} });
  assert.deepEqual(JSON.parse(replies[2]).result.tools.map((x: { name: string }) => x.name), ["etude_help", "etude_run"]);
  assert.match(JSON.parse(replies[3]).result.content[0].text, /read-only/);
});

test("note operations preserve collection paths, dry runs, local renames and stale-write checks", async (t) => {
  const { e, home } = await collection(t);
  const root = e.notes.create({ title: "Root", kind: "folder" });
  const page = e.notes.create({ title: "Draft", parentId: resolveParentId(e, "Root") });
  assert.equal(page.parentId, root.id);
  const note = resolveNote(e, "Root/Draft");
  assert.equal(resolvedPath(e, note), "Root/Draft");
  assert.equal(updateNote(e, note, { title: "Preview" }, true).title, "Preview");
  assert.equal(e.notes.get(page.id).title, "Draft");
  assert.throws(() => updateNote(e, { ...note, updated: "stale" }, { doc: docFromText("changed") }), { status: 409 });
  const dir = join(home, "files");
  mkdirSync(dir);
  writeFileSync(join(dir, "sample.txt"), "before");
  e.folders.open(dir, { name: "Files" });
  const file = resolveNote(e, "Files/sample.txt");
  assert.equal(file.local?.path, "sample.txt");
  updateNote(e, file, { content: "preview" }, true);
  assert.equal(readFileSync(join(dir, "sample.txt"), "utf8"), "before");
  const renamed = updateNote(e, file, { content: "after", title: "final.txt" });
  assert.equal(readFileSync(join(dir, resolvedPath(e, renamed)), "utf8"), "after");
  assert.equal(existsSync(join(dir, "sample.txt")), false);
});

test("Market validates unknown pack data before summarizing it", () => {
  const meta = { etudeMarket: 1, id: "sample", kind: "deck", name: "Sample", author: "Example" };
  const item = { id: "one", deck: "Sample", type: "basic", fields: { front: "Question" } };
  const content = { etude: "pack/1", items: [item] };
  const { file } = validateEntry({ ...meta, content });
  assert.ok(file && file.kind === "deck");
  assert.equal(file.content.items[0].id, "one");
  const summary = summarize(file);
  assert.ok("decks" in summary);
  assert.deepEqual(summary.samples, ["Question"]);
  assert.deepEqual(checkEntry({ ...meta, content: { ...content, types: {} } }), ["content.types must be a list"]);
  assert.match(checkEntry({ ...meta, content: { ...content, items: [null] } }).join(), /items\[0\]/);
  assert.equal(validateEntry({ ...meta, kind: "plugin", content }).file, null);
});

test("Market preserves the distinction between omitted and explicitly empty assets", async (t) => {
  const { e } = await collection(t);
  const def = {
    id: "sample", name: "Sample", fields: [{ name: "front", kind: "markdown" as const }],
    template: { html: "<div></div>", js: "" }, grader: { kind: "self" as const },
  };
  e.saveType(def);
  const entry = buildSubmission(e, { kind: "type", ref: def.id });
  assert.doesNotMatch(entryJson(entry), /"assets":/);
  e.saveType({ ...def, assets: { "data.txt": "YQ==" } });
  installFile(e, entry);
  assert.ok(e.typeAsset(def.id, "data.txt"));
  const cleared = { ...entry, content: { ...entry.content, types: [{ ...def, assets: {} }] } };
  assert.equal(installFile(e, cleared).report.assets.removed, 1);
  const theme = installFile(e, { ...entry, kind: "theme", content: { id: "sample" } }, { dryRun: true });
  assert.deepEqual(JSON.parse(JSON.stringify(theme.report)), { theme: "sample" });
});

test("backend boundaries have no explicit any types or runtime Market imports of engine", () => {
  for (const file of ["cli/commands/note", "core/note-operations", "core/market", "core/market-entry", "core/engine-packs", "core/home-recent", "cli/commands/market", "cli/commands/mcp-tools"]) {
    const code = readFileSync(new URL(`../src/${file}.ts`, import.meta.url), "utf8");
    const parsed = parseSync(file + ".ts", code);
    assert.deepEqual(parsed.errors, []);
    assert.doesNotMatch(JSON.stringify(parsed.program), /"type":"TSAnyKeyword"/, file);
    if (file.startsWith("core/market")) {
      const runtime = parsed.module.staticImports.filter(({ entries }) => !entries.length || entries.some((entry) => !entry.isType));
      assert.ok(!runtime.some(({ moduleRequest }) => moduleRequest.value === "./engine.ts"));
    }
  }
});

async function cli(e: Etude, argv: string[], stdin = "") {
  let out = "", err = "";
  const code = await run(argv, {
    stdout: (s) => (out += s), stderr: (s) => (err += s), isTTY: false, env: {}, stdin: () => stdin,
  }, { etude: e });
  return { code, out, err };
}

test("pack envelope errors stop before transactions and map to HTTP and CLI validation", async (t) => {
  const { e } = await collection(t);
  const app = createApp(e);
  const tx = t.mock.method(e.db, "tx");
  const dryRunTx = t.mock.method(e.db, "dryRunTx");
  const marker = { etude: "pack/1" };
  const invalid: unknown[] = [null, [], { etude: "pack/2" }, { ...marker, tags: 7 }, { ...marker, tags: [{}] },
    { ...marker, decks: [{ name: 3 }] }, { ...marker, presets: [{ id: "p", config: [] }] },
    { ...marker, items: [{ id: "a", type: "basic", deck: "A", tags: [7] }] }];
  for (const key of ["presets", "decks", "schedulers", "types", "assets", "items", "tags"]) {
    for (const value of [{}, null, [null], [[]], [false]]) invalid.push({ ...marker, [key]: value });
  }
  for (const input of invalid) {
    const body = JSON.stringify(input);
    const calls = tx.mock.callCount();
    assert.throws(() => e.importPack(input), { constructor: EtudeError, status: 400 }, body);
    assert.equal(tx.mock.callCount(), calls, body);
    assert.throws(() => e.importPack(input, { dryRun: true }), { constructor: EtudeError, status: 400 }, body);
    assert.equal(dryRunTx.mock.callCount(), 0, body);
    const res = await app.request("/api/import", { method: "POST", headers: { "content-type": "application/json" }, body });
    assert.equal(res.status, 400, body);
    const result = await cli(e, ["pack", "import", "-"], body);
    assert.equal(result.code, 4, body);
    assert.equal(JSON.parse(result.err).code, "validation");
    if (input && !Array.isArray(input)) assert.equal(JSON.parse(result.err).error, (await res.json()).error);
  }
  assert.throws(() => e.importPack(Object.create(marker)), EtudeError);
  const tags = ["plain", { name: "named", instructions: "Hint" }];
  assert.equal(e.importPack({ ...marker, tags }).tags, 2);
  assert.deepEqual(e.db.all("SELECT tag FROM tag_meta ORDER BY tag").map((r) => r.tag), ["named", "plain"]);
});

for (const kind of ["pack", "Anki"]) {
  test(`nested ${kind} previews roll back all rows while the outer writes commit`, async (t) => {
    const { e } = await collection(t);
    const { db } = e;
    const counts = () => ["items", "cards", "reviews", "decks", "types", "presets"].map((table) =>
      db.get<{ n: number }>(`SELECT count(*) AS n FROM ${table}`)!.n);
    const before = counts();
    assert.deepEqual(before.slice(0, 3), [0, 0, 0]);
    db.tx(() => {
      db.setSetting("before", true);
      if (kind === "pack") {
        const item = { id: "example", deck: "Preview", type: "basic", fields: { front: "Question", back: "Answer" } };
        const preview = e.importPack({ etude: "pack/1", items: [item] }, { dryRun: true });
        assert.equal(preview.items.created, 1);
        assert.equal(preview.cardsCreated, 0);
        assert.deepEqual(counts(), before);
        const invalid = { ...item, id: "bad", type: "missing" };
        assert.throws(() => e.importPack({ etude: "pack/1", items: [item, invalid] }, { dryRun: true }), /import failed/);
      } else {
        const bytes = readFileSync(new URL("./fixtures/anki/sample.apkg", import.meta.url));
        const preview = e.importAnki(bytes, { dryRun: true });
        assert.deepEqual([preview.items.created, preview.cards, preview.reviews], [10, 14, 16]);
        assert.ok(preview.media.bytes > 0);
        assert.equal(existsSync(join(e.mediaDir, "anki")), false);
      }
      assert.deepEqual(counts(), before);
      db.setSetting("after", true);
    });
    assert.deepEqual(counts(), before);
    assert.ok(db.setting("before", false) && db.setting("after", false));
  });
}

test("closed settings reject unknown fields and invalid values atomically across engine, HTTP and CLI", async (t) => {
  const { e } = await collection(t);
  const app = createApp(e);
  const current = e.settings();
  const before = e.db.setting("settings", null);
  for (const invalid of [
    { ai: { langauge: "xx" } }, { privacy: { usageStat: false } }, { ai: { language: 7 } },
    { ai: null }, { onboarding: [] }, { market: "test" }, { privacy: false }, { privacy: { errorReports: 1 } },
    { onboarding: { finish: true } }, { market: { source: "" } }, { market: { url: 1 } },
    { agentProfiles: null }, { avatar: { kind: "char", id: "fox", extra: 1 } }, { banner: { kind: "preset", id: "sky", extra: 1 } },
    { ai: { localUrl: "bad URL" } }, { ai: { decision: { kind: "llm", url: 1 } } },
    { ai: { feedback: { kind: "etude-cloud", timeoutMs: -1 } } }, { ai: { agent: { model: null, effort: "bad" } } },
    { ai: { localUrl: false } }, { ai: { autoFeedback: "sometimes" } }, { ai: { assistantEnabled: "no" } },
    { ai: { agent: { model: "missing-prefix" } } }, { ai: { agent: { model: null, efforts: "low" } } },
    { ai: { decision: { kind: "llm", modle: "test" } } }, { ai: { decision: { kind: "invalid" } } },
    { ai: { feedback: { kind: "chatgpt", model: 5 } } }, { ai: { feedback: { kind: "openai-chat", model: "test" } } },
    { ai: { feedback: { kind: "chatgpt", model: "test", url: "https://example.invalid" } } },
    { ai: { vision: { kind: "anthropic", model: "test", maxTokens: "1" } } },
    { ai: { feedback: { kind: "etude-cloud", vision: 1 } } }, { ai: { decision: { kind: "llm", timeoutMs: "1" } } },
    { ai: { agents: [{ id: "a", name: "A", args: [], command: 1 }] } },
  ]) {
    const patch = { sounds: false, ...invalid };
    assert.throws(() => applySettingsPatch(current, patch as SettingsPatch), { constructor: EtudeError, status: 400 }, JSON.stringify(invalid));
    const res = await app.request("/api/settings", { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(patch) });
    assert.equal(res.status, 400, JSON.stringify(invalid));
  }
  for (const pair of ["ai.language=42", "ai.langauge=xx", "privacy.usageStat=false"]) {
    const result = await cli(e, ["settings", "set", "sounds=false", pair]);
    assert.equal(result.code, 4);
    assert.equal(JSON.parse(result.err).code, "validation");
  }
  assert.deepEqual(e.db.setting("settings", null), before);
  const next = applySettingsPatch(current, { privacy: { usageStats: false }, typePrefs: { demo: { extra: { value: 1 } } },
    hiddenAuthors: { Example: "today" }, ai: { feedback: null, agent: { model: "local:test" } } });
  assert.deepEqual(next.privacy, { ...current.privacy, usageStats: false });
  assert.deepEqual(next.typePrefs.demo.extra, { value: 1 });
  assert.equal(next.hiddenAuthors.Example, "today");
});

test("Market rejects duplicate kind and id before caching, but allows another kind", async (t) => {
  const { home } = await collection(t);
  const entry = { kind: "deck", id: "sample" };
  const index = { etude: "market/1", entries: [entry, { ...entry }] };
  const path = join(home, "index.json");
  writeFileSync(path, JSON.stringify(index));
  assert.throws(() => parseMarketIndex(index), /duplicate.*deck.*sample/i);
  await assert.rejects(fetchIndex(home), /duplicate.*deck.*sample/i);
  index.entries[1].kind = "theme";
  writeFileSync(path, JSON.stringify(index));
  const valid = await fetchIndex(home);
  assert.equal(valid.entries.length, 2);
  assert.ok(isMarketIndex(valid));
  assert.ok(!isMarketIndex({ ...valid, entries: [valid.entries[0], valid.entries[0]] }));
  for (const kind of ["deck", "theme"]) {
    const dir = join(home, "entries", kind + "s");
    mkdirSync(dir, { recursive: true });
    const content = kind === "theme" ? { id: "sample" } : { etude: "pack/1", items: [{ id: "one", type: "basic", deck: "Sample" }] };
    writeFileSync(join(dir, "sample.json"), JSON.stringify({ etudeMarket: 1, kind, id: "sample", name: "Sample", author: "Example", content }));
  }
  const built = await buildIndex(home);
  assert.deepEqual(built.problems, []);
  assert.equal(built.index.entries.length, 2);
});

test("Market list searches legacy metadata and rejects malformed indexes before filtering", async (t) => {
  const { e, home } = await collection(t);
  const entry = { kind: "deck", id: "sample", name: "Sample" };
  const list = (data: unknown) => {
    writeFileSync(join(home, "index.json"), JSON.stringify({ etude: "market/1", entries: [data] }));
    return cli(e, ["market", "list", "--url", home, "--query", "sample", "--refresh"]);
  };
  const result = await list(entry);
  assert.equal(result.code, 0, result.err);
  assert.deepEqual(JSON.parse(result.out)[0].tags, []);
  assert.equal(isMarketIndex({ etude: "market/1", entries: [entry] }), false);
  for (const patch of [{ tags: 42 }, { tags: [false] }, { media: [1] }, { summary: { decks: ["a"], items: "1" } }]) {
    const invalid = await list({ ...entry, ...patch });
    assert.notEqual(invalid.code, 0);
    assert.match(invalid.err, /market index/);
    assert.doesNotMatch(invalid.err, /not iterable|TypeError/);
  }
});

test("Market entries supply legacy defaults and check nested pack fields", () => {
  const item = { deck: "Sample", id: "one", type: "basic" };
  const entry = (patch: object) => validateEntry({
    etudeMarket: 1, id: "sample", name: "Sample", kind: "deck", author: "Example",
    content: { etude: "pack/1", items: [item], ...patch },
  });
  for (const patch of [{ tags: 42 }, { tags: ["a", 2] }, { fields: [] }, { archived: "no" }, { source: {} }, { notes: false }]) {
    assert.equal(entry({ items: [{ ...item, ...patch }] }).file, null);
  }
  for (const patch of [{ config: [] }, { config: { mode: 5 } }, { description: 2 }, { instructions: [] }, { tags: [false] }]) {
    assert.equal(entry({ decks: [{ name: "Sample", ...patch }] }).file, null);
  }
  const { file } = entry({});
  assert.ok(file);
  assert.deepEqual([file.tags, file.description, file.updated, file.version], [[], "", "", "1"]);
});

test("Home counts only successful, structured creations in today's chat", async (t) => {
  const { e } = await collection(t);
  const { id } = agentFor(e).createConversation();
  const add = (argv: string[], output: unknown, undone = 0) => {
    const item = { type: "tool", tool: "etude_run", status: "done", argv, output: JSON.stringify(output) };
    e.db.run("INSERT INTO agent_messages (conversation_id, role, content, created, undone) VALUES (?, 'assistant', ?, ?, ?)",
      id, JSON.stringify({ items: [item] }), new Date().toISOString(), undone);
  };
  const count = () => {
    const { jumpBackIn } = readHomeRecent(e.db, {
      roots: new Map(), dayStartIso: e.dayStart().toISOString(), secPerCard: 1, hasNotesTable: false, hasAgentTables: true, hasVisits: false,
    });
    const chat = jumpBackIn.find((i) => i.kind === "chat");
    assert.ok(chat);
    return chat.createdCardsCount;
  };
  add(["item", "add", "--dry-run"], { result: "created" });
  add(["item", "add"], { dryRun: true, created: true });
  add(["item", "add"], { result: "unchanged" });
  add(["item", "add"], { result: "skipped" });
  add(["pack", "import"], "99 cards");
  add(["pack", "import"], { items: { created: 2 } }, 1);
  add(["deck", "create"], { created: 1 });
  assert.equal(count(), undefined);
  add(["pack", "import", "-"], { items: { created: 12, updated: 4 } });
  assert.equal(count(), 12);
  add(["item", "add"], { result: "created" });
  add(["item", "add"], { created: true });
  assert.equal(count(), 14);
  add(["pack", "import"], [{ items: { created: 3 } }, { created: 2, skipped: 1, unchanged: 5 }]);
  assert.equal(count(), 19);
  add(["pack", "import"], [{ items: { created: 4 }, cardsCreated: 0 }, { items: { created: 1 }, cardsCreated: 2 }]);
  add(["item", "add"], { created: true, cardIds: [1, 2] });
  assert.equal(count(), 23);
});

test("speech detects HTTP 200 error envelopes and preserves genuine silence", async (t) => {
  const clip = { data: "AAAA", format: "wav" };
  const url = "https://example.invalid";
  let body: unknown;
  t.mock.method(globalThis, "fetch", async () => Response.json(body));
  for (const transcribe of [
    () => transcribeMultipart(clip, url, "model"),
    () => transcribeOpenRouter(clip, url, "model", ""),
    () => transcribeGemini(clip, url, ""),
  ]) {
    for (const error of [{ message: "declined" }, "declined"]) {
      body = { error, text: "bad" };
      assert.deepEqual(await transcribe(), { status: 502, error: "declined" });
    }
    body = { text: "", candidates: [{ content: { parts: [{ text: "" }] } }] };
    assert.deepEqual(await transcribe(), { text: "" });
  }
  body = { error: { message: "declined" } };
  assert.deepEqual(await speakOpenRouter(url, "", "model", "hello"), { status: 502, error: "declined" });
});

test("speech validates each success envelope and detects mislabeled JSON audio", async (t) => {
  const clip = { data: "AAAA", format: "wav" };
  const url = "https://example.invalid";
  let raw = "";
  let mime = "application/json";
  t.mock.method(globalThis, "fetch", async () => new Response(raw, { headers: { "Content-Type": mime } }));
  const multipart = () => transcribeMultipart(clip, url, "model");
  const router = () => transcribeOpenRouter(clip, url, "model", "");
  const gemini = () => transcribeGemini(clip, url, "");
  for (const [transcribe, silence, invalid] of [
    [multipart, { text: "" }, { text: 7 }],
    [router, { choices: [{ message: { content: "" } }] }, { choices: [{}] }],
    [gemini, { candidates: [{ content: { parts: [{ text: "" }] } }] }, { candidates: [{ content: { parts: [{}] } }] }],
  ] as const) {
    mime = "application/json; charset=utf-8";
    for (raw of ["{}", "broken", '"words"', JSON.stringify(invalid)]) assert.partialDeepStrictEqual(await transcribe(), { status: 502 });
    raw = JSON.stringify(silence);
    assert.deepEqual(await transcribe(), { text: "" });
    mime = "text/plain";
    for (raw of ["  {broken", "[broken"]) assert.partialDeepStrictEqual(await transcribe(), { status: 502 });
  }
  raw = " actual words ";
  assert.deepEqual(await multipart(), { text: "actual words" });
  mime = "application/octet-stream";
  for (raw of ['  {"error":{"message":"declined"}}', '{"message":"declined"}']) {
    assert.deepEqual(await speakOpenRouter(url, "", "model", "hello"), { status: 502, error: "declined" });
  }
  raw = "ID3";
  assert.ok("audio" in await speakOpenRouter(url, "", "model", "hello"));
});

test("multipart restricts plain transcripts and Gemini requires a text part", async (t) => {
  const clip = { data: "AAAA", format: "wav" };
  const url = "https://example.invalid";
  let response: Response;
  t.mock.method(globalThis, "fetch", async () => response);
  const multipart = () => transcribeMultipart(clip, url, "model");
  for (const mime of ["text/html", "application/xhtml+xml", "text/xml", "application/xml", "application/octet-stream"]) {
    response = new Response("service unavailable", { headers: { "content-type": mime } });
    assert.partialDeepStrictEqual(await multipart(), { status: 502 });
  }
  for (const raw of [" <html>Error</html>", "<!doctype html>", "<?xml version='1.0'?>", "<error>failed</error>", '{"error":"failed"}']) {
    response = new Response(new TextEncoder().encode(raw));
    assert.partialDeepStrictEqual(await multipart(), { status: 502 });
  }
  for (const headers of [undefined, { "content-type": "Text/Plain; charset=utf-8" }]) {
    response = new Response(new TextEncoder().encode(" actual words "), { headers });
    assert.deepEqual(await multipart(), { text: "actual words" });
  }
  response = Response.json({ candidates: [{ content: { parts: [] } }] });
  assert.partialDeepStrictEqual(await transcribeGemini(clip, url, ""), { status: 502 });
});

test("TTS rejects JSON scalars and markup under binary MIME types and preserves audio bytes", async (t) => {
  let response: Response;
  t.mock.method(globalThis, "fetch", async () => response);
  const speak = () => speakOpenRouter("https://example.invalid", "", "model", "hello");
  for (const contentType of ["audio/mpeg", "application/octet-stream"]) {
    const headers = { "content-type": contentType };
    for (const raw of ['"service unavailable"', "null", "true", "false", "-3.5e2", "0", "[]", "{}", "<HTML>", "<!DOCTYPE html>"]) {
      response = new Response("  " + raw, { headers });
      assert.partialDeepStrictEqual(await speak(), { status: 502 }, raw);
    }
    for (const signature of ["ID3", "\xff\xfb", "OggS", "RIFF", "fLaC", "\0\0\0\x18ftypM4A ", "\x1a\x45\xdf\xa3", "OpusHead"]) {
      const bytes = Uint8Array.from(Buffer.from(signature + "\0\xff", "latin1"));
      response = new Response(bytes, { headers });
      assert.deepEqual(await speak(), { audio: bytes.buffer, contentType });
    }
  }
});

test("speech CLI exposes both catalogs and enforces assistant and provider consent", async (t) => {
  const { e } = await collection(t);
  assert.deepEqual(COMMANDS.filter((c) => c.name.startsWith("speech ")).map((c) => c.name), ["speech models", "speech transcribe", "speech speak"]);
  const fetch = t.mock.method(globalThis, "fetch", async () => Response.json({ data: [] }));
  e.requireAiConsent = true;
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: false } });
  assert.equal((await cli(e, ["speech", "models"])).code, 5);
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true } });
  for (const argv of [["speech", "transcribe", "-", "--model", "direct:groq/whisper"], ["speech", "speak", "Hello"]]) {
    const result = await cli(e, argv, "AAAA");
    assert.equal(result.code, 5, result.err);
    assert.equal(JSON.parse(result.err).details.code, "ai_consent");
    assert.equal(result.out, "");
  }
  assert.equal(fetch.mock.callCount(), 0);
  const catalogs = await cli(e, ["speech", "models"]);
  assert.equal(catalogs.code, 0, catalogs.err);
  const { stt, tts } = JSON.parse(catalogs.out);
  assert.ok(stt.models.length && tts.models.length);
});

test("Ask records exact creation counts before the tool preview is truncated", async (t) => {
  const { e, home } = await collection(t);
  const id = agentFor(e).createConversation().id;
  const items: AgentItem[] = [];
  const pack = { etude: "pack/1", items: Array.from({ length: 12 }, (_, i) => ({
    id: "item-" + i, type: "basic", deck: "Practice", fields: { front: "Question " + i, back: "Answer" },
  })) };
  const invoke = (argv: string[], json: unknown = pack) => executeTool({ id: String(items.length), name: "etude_run", arguments: JSON.stringify({ argv, json }) }, {
    etude: e, attachmentDir: home, permission: () => "allow", assertEnabled: () => {},
    attachmentName: () => assert.fail(), readAttachment: () => assert.fail(), requestLook: () => assert.fail(),
  }, {
    items, turn: { id: "turn", conversationId: id, abort: new AbortController(), pending: new Map(), questions: new Map(), looks: new Map() },
    emit: () => {}, beforeWrite: () => {},
  }, { text: "Import" });
  const argv = ["pack", "import", "-"];
  await invoke([...argv, "--dry-run"]);
  await invoke(argv);
  await invoke(argv);
  const boxes = [{ id: "one" }, { id: "two" }];
  const fields = { image: "image.png", boxes };
  const occlusion = { id: "diagram", type: "occlusion", deck: "Practice", fields };
  const multi = { etude: "pack/1", items: [occlusion] };
  assert.equal(e.importPack(multi, { dryRun: true }).cardsCreated, 0);
  await invoke(argv, multi);
  await invoke(argv, multi);
  boxes.push({ id: "three" });
  await invoke(argv, multi);
  const add = ["item", "add", "--deck", "Practice", "--type", "occlusion", "--id", "other", "--fields", JSON.stringify(fields)];
  await invoke(add);
  await invoke([...add, "--create-only"]);
  boxes.push({ id: "four" });
  await invoke([...add.slice(0, -1), JSON.stringify(fields), "--upsert"]);
  const create = { ...occlusion, id: "receipt" };
  for (const expected of [4, 0]) {
    const receipt = e.createItem(create);
    assert.equal(receipt.created, expected > 0);
    assert.ok("cardsCreated" in receipt);
    assert.equal(receipt.cardsCreated, expected);
  }
  const tools = items.filter((i) => i.type === "tool");
  assert.deepEqual(tools.map((tool) => tool.status), Array(9).fill("done"));
  assert.deepEqual(tools.map((tool) => tool.createdCardsCount), [0, 12, 0, 2, 0, 1, 3, 0, 1]);
  for (const tool of tools) tool.output = "[truncated]";
  e.db.run("INSERT INTO agent_messages (conversation_id, role, content, created, undone) VALUES (?, 'assistant', ?, ?, 0)",
    id, JSON.stringify({ items }), new Date().toISOString());
  const chat = buildHomeSummary(e).jumpBackIn.find((i) => i.kind === "chat");
  assert.equal(chat?.createdCardsCount, 19);
});

test("speech CLI maps provider failures to external errors and serializes results as JSON", async (t) => {
  const { e } = await collection(t);
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true } });
  const original = process.env.OPENROUTER_API_KEY;
  process.env.OPENROUTER_API_KEY = "fixture";
  t.after(() => {
    if (original === undefined) delete process.env.OPENROUTER_API_KEY;
    else process.env.OPENROUTER_API_KEY = original;
  });
  let response = Response.json({ error: { message: "provider unavailable" } });
  t.mock.method(globalThis, "fetch", async () => response);
  const argv = ["speech", "transcribe", "-"];
  const failure = await cli(e, argv, "AAAA");
  assert.equal(failure.code, 6, failure.err);
  assert.deepEqual(JSON.parse(failure.err), { code: "external", error: "provider unavailable", details: { status: 502 } });
  response = Response.json({ text: " words " });
  assert.deepEqual(JSON.parse((await cli(e, argv, "AAAA")).out), { text: "words" });
  response = new Response(new Uint8Array([1, 2, 3]), { headers: { "Content-Type": "audio/mpeg" } });
  assert.deepEqual(JSON.parse((await cli(e, ["speech", "speak", "-"], "Hello")).out), { audio: "AQID", contentType: "audio/mpeg" });
});
