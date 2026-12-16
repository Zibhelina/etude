import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { EventEmitter } from "node:events";
import fs, { appendFileSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, symlinkSync, utimesSync, writeFileSync } from "node:fs";
import http, { type RequestOptions } from "node:http";
import { syncBuiltinESMExports } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { Duplex, Readable } from "node:stream";
import { test, type TestContext } from "node:test";
import { run as cliRun } from "../src/cli/run.ts";
import { accountFor } from "../src/core/account.ts";
import { AcpConnection, deleteAgentSession } from "../src/core/acp.ts";
import { agentFor } from "../src/core/agent.ts";
import { llmTurn } from "../src/core/agent-llm.ts";
import { createSnapshot } from "../src/core/agent-snapshots.ts";
import { claudeBackgroundTasks, claudeTranscriptPath, resetClaudeTaskCache } from "../src/core/claude-tasks.ts";
import { hermesBackgroundTasks } from "../src/core/hermes-tasks.ts";
import { expandRRule, parseIcs, parseRRule } from "../src/core/calendar.ts";
import { fetchSubscribedIcs } from "../src/core/calendar-ics.ts";
import { addElement, editElement } from "../src/core/canvas-edit.ts";
import { Etude } from "../src/core/engine.ts";
import { addCard, checkBoard, emptyBoard, findCard } from "../src/core/kanban.ts";
import { checkDoc, emptyScene } from "../src/core/notes.ts";
import { patchDoc } from "../src/core/notes-edit.ts";
import { docToMarkdown, markdownToDoc } from "../src/core/notes-md.ts";
import { pushViewCommand, viewCommandsAfter, viewDir, writeViewState } from "../src/core/view-remote.ts";
import { createApp } from "../src/server/app.ts";
import { attachRealtimeWs } from "../src/server/realtime.ts";
import { onViewOwnerChange, setViewOwner } from "../src/server/view-owner.ts";
import { attachWsServer } from "../src/server/ws.ts";

async function collection(t: TestContext) {
  const dir = mkdtempSync(join(import.meta.dirname, ".sweep-"));
  let e: Etude | undefined;
  t.after(() => {
    e?.close();
    rmSync(dir, { recursive: true, force: true });
  });
  e = await Etude.open(join(dir, "test.db"), { home: dir });
  return e;
}

function timeZone(t: TestContext, zone: string) {
  const original = process.env.TZ;
  process.env.TZ = zone;
  t.after(() => {
    if (original === undefined) delete process.env.TZ;
    else process.env.TZ = original;
  });
}

function jsonRequest(app: ReturnType<typeof createApp>, path: string, data: unknown, method = "POST") {
  return app.request(path, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) });
}

test("same-millisecond edits cannot reuse a stale note revision", async (t) => {
  const { notes } = await collection(t);
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() });
  const n = notes.create({ kind: "file", content: "original" });
  const edit = (content: string) => notes.update(n.id, { base: n.updated, content });
  edit("first");
  assert.throws(() => edit("stale"), { status: 409 });
  assert.equal(notes.get(n.id).text, "first");
});

test("resolving a link changes page and board revisions before stale saves", async (t) => {
  const { notes } = await collection(t);
  const doc = markdownToDoc("[[Destination]]");
  const page = notes.create({ doc });
  const { board } = addCard(emptyBoard(), undefined, { title: "Link", doc });
  const plan = notes.create({ kind: "kanban", board });
  notes.create({ title: "Destination" });
  assert.throws(() => notes.update(page.id, { base: page.updated, doc }), { status: 409 });
  assert.throws(() => notes.update(plan.id, { base: plan.updated, board }), { status: 409 });
});

test("Markdown files sharing a page or folder stem retain distinct bodies", async (t) => {
  const { notes } = await collection(t);
  const result = notes.importMarkdown([
    { path: "a.md", text: "first" }, { path: "a.txt", text: "second" },
    { path: "a/a.md", text: "third" }, { path: "b/b.md", text: "fourth" },
  ]);
  assert.deepEqual(result.ids.map((id) => notes.get(id).text.trim()).sort(), ["first", "fourth", "second", "third"]);
  assert.equal(result.folders, 0);
  assert.equal(result.pages, 4);
});

test("patching a paragraph break rewrites both sides and preserves the next block", () => {
  const doc = markdownToDoc("one\n\ntwo\n\nthree");
  const result = patchDoc(doc, "one\n\n", "one ");
  assert.deepEqual(result.blocks, [0, 1]);
  assert.deepEqual(result.doc, markdownToDoc("one two\n\nthree"));
  assert.deepEqual(patchDoc(doc, "\n\n", " ", { all: true }).doc, markdownToDoc("one two three"));
});

test("inline code preserves literal entity text", () => {
  const source = "`&lt; &amp; &gt;`";
  assert.equal(docToMarkdown(markdownToDoc(source)).trim(), source);
});

test("nested lists under multi-digit markers round-trip and a partial delimiter keeps text", () => {
  const doc = markdownToDoc("11. Parent\n    - nested\n12. End");
  assert.deepEqual(markdownToDoc(docToMarkdown(doc)), doc);
  assert.match(docToMarkdown(markdownToDoc("---\nkept\n---body")), /kept/);
});

test("image-only pages cannot be hidden by converting them to folders", async (t) => {
  const { notes } = await collection(t);
  const p = notes.create({ doc: { type: "doc", content: [{ type: "image", attrs: { src: "image.png" } }] } });
  assert.equal(p.empty, false);
  assert.equal(notes.list().find((n) => n.id === p.id)?.empty, false);
  assert.throws(() => notes.update(p.id, { kind: "folder" }), /empty page/);
});

test("imports resolve paths before ambiguous page titles", async (t) => {
  const { notes } = await collection(t);
  notes.importMarkdown([
    { path: "A/Info.md", text: "first" },
    { path: "B/Info.md", text: "second" },
    { path: "A/Summary.md", text: "[[B/Info]] [Info](../B/Info.md) [Info](Info.md)" },
  ]);
  const links = notes.resolve("A/Summary").doc.content![0].content!.filter((n) => n.type === "noteLink");
  const a = notes.resolve("A/Info").id, b = notes.resolve("B/Info").id;
  assert.deepEqual(links.map((n) => n.attrs?.id), [b, b, a]);
});

test("new and moved notes reject archived or missing parents without changing the tree", async (t) => {
  const { notes } = await collection(t);
  const folder = notes.create({ kind: "folder" });
  const live = notes.create();
  notes.setArchived(folder.id, true);
  assert.throws(() => notes.create({ parentId: folder.id }), { status: 409 });
  assert.throws(() => notes.move(live.id, folder.id), { status: 409 });
  assert.throws(() => notes.move(live.id, "missing"), { status: 404 });
  assert.equal(notes.get(live.id).parentId, null);
});

test("board columns without ids get distinct ids and inherited properties never count as cards", () => {
  const board = checkBoard({ columns: [{ name: "Open" }, { name: "Closed" }] }, checkDoc);
  assert.notEqual(board.columns[0].id, board.columns[1].id);
  const next = addCard(board, undefined, { title: "constructor" });
  assert.equal(findCard(next.board, "constructor").id, next.card.id);
  assert.throws(() => findCard(board, "toString"), { status: 404 });
  const unusual = checkBoard({ columns: [{ cards: ["__proto__"] }], cards: { ["__proto__"]: { title: "test" } } }, checkDoc);
  assert.equal(Object.hasOwn(unusual.cards, "__proto__"), true);
  assert.equal(findCard(JSON.parse(JSON.stringify(unusual)), "__proto__").title, "test");
});

test("bound arrows preserve their free end across style changes and moves, then detach cleanly", () => {
  const box = addElement(emptyScene(), "rectangle", { x: 300, y: 100 });
  const incoming = addElement(box.scene, "arrow", { x: 100, y: 200, to: box.id });
  const outgoing = addElement(incoming.scene, "arrow", { from: box.id, width: 100, height: 90 });
  const styled = editElement(outgoing.scene, box.id, { color: "#cccccc" });
  assert.deepEqual(styled.scene.elements.slice(1), outgoing.scene.elements.slice(1));
  const moved = editElement(styled.scene, box.id, { dx: 90 });
  const end = (el: Record<string, any>) => [el.x + el.points.at(-1)[0], el.y + el.points.at(-1)[1]];
  assert.deepEqual(end(moved.scene.elements[2]), end(outgoing.scene.elements[2]));
  assert.deepEqual([moved.scene.elements[1].x, moved.scene.elements[1].y], [100, 200]);
  const detached = editElement(moved.scene, incoming.id, { from: "", to: "" });
  assert.equal(detached.scene.elements[1].endBinding, null);
  assert.equal(detached.scene.elements[1].startBinding, null);
});

test("resizing a bound label updates its bounds and keeps it centered", () => {
  const box = addElement(emptyScene(), "rectangle", { text: "Label", fontSize: 20, height: 100 });
  const { scene } = editElement(box.scene, box.label!, { fontSize: 36 });
  assert.equal(scene.elements[1].height, 45);
  assert.equal(scene.elements[1].y, 27.5);
});

test("a mixed file and page patch fails before writing to disk", async (t) => {
  const e = await collection(t);
  const dir = join(e.home, "folder");
  mkdirSync(dir);
  const file = join(dir, "file.txt");
  writeFileSync(file, "original");
  const folder = e.folders.open(dir);
  const path = "/api/notes/" + encodeURIComponent("fs:" + folder.id + "/file.txt");
  const app = createApp(e);
  assert.equal((await app.request(path)).status, 200);
  const response = await jsonRequest(app, path, { content: "changed", doc: markdownToDoc("page") }, "PATCH");
  assert.equal(response.status, 400);
  assert.equal(readFileSync(file, "utf8"), "original");
});

function icsEvent(lines: string) {
  return parseIcs("BEGIN:VCALENDAR\nBEGIN:VEVENT\n" + lines + "\nEND:VEVENT\nEND:VCALENDAR").events[0];
}

test("date-only UNTIL includes the last evening in the event's zone", () => {
  const slots = expandRRule({
    startAt: "2026-12-12T02:00:00.000Z", endAt: "2026-12-12T03:00:00.000Z",
    timezone: "America/Phoenix", allDay: false, rrule: "FREQ=DAILY;UNTIL=20261212", exdates: [],
  }, "2026-12-11T00:00:00Z", "2026-12-15T00:00:00Z");
  assert.deepEqual(slots.map((s) => s.startAt), ["2026-12-12T02:00:00.000Z", "2026-12-13T02:00:00.000Z"]);
});

test("floating recurrence cutoffs use the same clock as their start", (t) => {
  timeZone(t, "America/Phoenix");
  const dates = (suffix: string) => expandRRule(
    icsEvent("DTSTART:20261211T190000\nRRULE:FREQ=DAILY;UNTIL=20261212T190000" + suffix),
    "2026-12-11", "2026-12-15",
  ).map((s) => s.startAt);
  assert.deepEqual(dates("Z"), ["2026-12-12T02:00:00.000Z"]);
  assert.deepEqual(dates(""), ["2026-12-12T02:00:00.000Z", "2026-12-13T02:00:00.000Z"]);
});

test("yearly month-day rules consider every month and intersect weekday filters", () => {
  const dates = (filter: string) => expandRRule({
    startAt: "2026-01-01", endAt: "2026-01-02", allDay: true, timezone: "",
    rrule: "FREQ=YEARLY;BYMONTHDAY=1;COUNT=3" + filter, exdates: [],
  }, "2026-01-01", "2027-01-01").map((s) => s.startAt);
  assert.deepEqual(dates(""), ["2026-01-01", "2026-02-01", "2026-03-01"]);
  assert.deepEqual(dates(";BYDAY=TH,SU"), ["2026-01-01", "2026-02-01", "2026-03-01"]);
  assert.deepEqual(dates(";BYDAY=1TH"), ["2026-01-01"]);
});

test("spring gap times are omitted without using COUNT and an explicit fall instant is retained", () => {
  const slots = (startAt: string) => expandRRule({
    startAt, endAt: startAt, timezone: "America/New_York", allDay: false,
    rrule: "FREQ=DAILY;COUNT=2", exdates: [],
  }, "2026-01-01", "2027-01-01").map((s) => s.startAt);
  assert.deepEqual(slots("2026-03-07T07:30:00.000Z"), ["2026-03-07T07:30:00.000Z", "2026-03-09T06:30:00.000Z"]);
  assert.deepEqual(slots("2026-11-01T06:30:00.000Z"), ["2026-11-01T06:30:00.000Z", "2026-11-02T06:30:00.000Z"]);
});

test("switching all-day events to timed events picks 09:00 across both clock changes", async (t) => {
  timeZone(t, "America/New_York");
  const { calendar } = await collection(t);
  for (const [day, expected] of [["2026-03-08", "2026-03-08T13:00:00.000Z"], ["2026-11-01", "2026-11-01T14:00:00.000Z"]]) {
    const ev = calendar.createEvent({ title: "Start", startAt: day, allDay: true });
    assert.equal(calendar.updateEvent(ev.id, { allDay: false }).startAt, expected);
  }
  const series = () => calendar.createEvent({ title: "Daily", startAt: "2026-03-07", allDay: true, rrule: "FREQ=DAILY;COUNT=3" });
  for (const scope of ["this", "following"] as const) {
    assert.equal(calendar.updateEvent(series().id, { allDay: false }, scope, "2026-03-08").startAt, "2026-03-08T13:00:00.000Z");
  }
  assert.throws(() => calendar.updateEvent(series().id, { allDay: false, startAt: "bad" }), { status: 400 });
});

test("invalid compact recurrence cutoffs cannot silently roll to another date", () => {
  for (const end of ["20260230T070000Z", "20260228T256000Z"]) {
    assert.throws(() => parseRRule("FREQ=DAILY;UNTIL=" + end), { status: 400 });
  }
});

test("ICS resolves ambiguous and nonexistent local timestamps using the pre-transition offset", () => {
  assert.equal(icsEvent("DTSTART;TZID=Europe/Berlin:20261025T023000").startAt, "2026-10-25T00:30:00.000Z");
  assert.equal(icsEvent("DTSTART;TZID=Europe/Berlin:20260329T023000").startAt, "2026-03-29T01:30:00.000Z");
});

test("ICS nominal days preserve local time while an explicit 24 hours stays elapsed time", () => {
  const end = (duration: string) => icsEvent("DTSTART;TZID=America/New_York:20260307T090000\nDURATION:" + duration).endAt;
  assert.equal(end("P1D"), "2026-03-08T13:00:00.000Z");
  assert.equal(end("P1DT1H"), "2026-03-08T14:00:00.000Z");
  assert.equal(end("PT24H"), "2026-03-08T14:00:00.000Z");
});

test("subscription transport connects only to the checked addresses and keeps the original host", async (t) => {
  const records = [{ address: "93.184.216.34", family: 4 }];
  const used: unknown[] = [];
  let host: string | undefined;
  const feed = "BEGIN:VCALENDAR\r\nEND:VCALENDAR\r\n";
  t.mock.method(globalThis, "fetch", async () => { throw new Error("unexpected fetch"); });
  t.mock.method(http, "get", (url: URL, opts: RequestOptions, callback: (response: Readable) => void) => {
    host = url.hostname;
    opts.lookup!(url.hostname, { all: true }, (_, list) => used.push(list));
    opts.lookup!(url.hostname, {}, (_, address) => used.push(address));
    callback(Object.assign(Readable.from([Buffer.from(feed)]), { statusCode: 200, headers: {} }));
    return new EventEmitter();
  });
  assert.equal(await fetchSubscribedIcs("http://feed.example/calendar", { lookup: async () => records }), feed);
  assert.equal(host, "feed.example");
  assert.deepEqual(used, [records, records[0].address]);
});

test("subscription timeout covers DNS and failures during redirects or streaming have gateway statuses", async () => {
  const url = "https://feed.example/calendar";
  const lookup = async () => [{ address: "93.184.216.34", family: 4 }];
  let release!: () => void;
  const wait = new Promise<void>((resolve) => { release = resolve; });
  let expired = false;
  const guard = setTimeout(() => { expired = true; release(); }, 1000);
  try {
    const request = fetchSubscribedIcs(url, { lookup: async () => { await wait; return lookup(); }, timeoutMs: 10, fetchImpl: async () => new Response("late") });
    await assert.rejects(request, { status: 504 });
    assert.equal(expired, false);
  } finally {
    clearTimeout(guard);
    release();
  }
  const redirect = () => new Response(null, { status: 302, headers: { Location: "http://[" } });
  await assert.rejects(fetchSubscribedIcs(url, { lookup, fetchImpl: async () => redirect() }), { status: 502 });
  const broken = (name: string) => new Response(new ReadableStream({ start(c) { c.error(new DOMException("stream failed", name)); } }));
  for (const [name, status] of [["TimeoutError", 504], ["NetworkError", 502]] as const) {
    await assert.rejects(fetchSubscribedIcs(url, { lookup, fetchImpl: async () => broken(name) }), { status });
  }
});

test("Ask and retained sessions use the local calendar day on both sides of UTC midnight", async (t) => {
  const e = await collection(t);
  const agent = agentFor(e);
  agent["marketThemes"] = async () => [];
  timeZone(t, "America/Phoenix");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-12-12T19:07:00-07:00") });
  const prompts = async () => [
    agent["acpContext"](undefined, "etude", undefined, undefined, undefined, { sessionId: "retained" }).match(/Today is ([\d-]+)/)?.[1],
    (await agent["systemPrompt"](undefined, undefined, e.agentProfiles().profiles[0])).match(/Today: ([\d-]+)/)?.[1],
  ];
  assert.deepEqual(await prompts(), ["2026-12-12", "2026-12-12"]);
  process.env.TZ = "Asia/Tokyo";
  t.mock.timers.setTime(Date.parse("2026-12-13T00:05:00+09:00"));
  assert.deepEqual(await prompts(), ["2026-12-13", "2026-12-13"]);
});

function setupSession(e: Etude) {
  const def = { id: "fixture", name: "Fixture", command: process.execPath, cwd: process.cwd(), args: [join(import.meta.dirname, "fixtures", "fake-acp-agent.mjs")] };
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, agents: [def] } });
  e.addAgentProfile({ id: "fixture", name: "Fixture", brain: { kind: "external", agent: def.id } });
  const agent = agentFor(e);
  return { agent, chat: agent.createConversation(null, def.id) };
}

test("ACP stop during startup prevents launching a process or opening a session", async (t) => {
  const { agent, chat } = setupSession(await collection(t));
  await agent.send(chat.id, { text: "hello" }, (ev) => {
    if (ev.type === "start") agent.stop(ev.turnId);
  });
  assert.equal(agent["acp"]?.peek("fixture"), null);
  assert.equal(agent.conversation(chat.id).acpSession, undefined);
});

test("ACP cancellation drops unfinished foreground work and deleted chats release local sessions", async (t) => {
  const { agent, chat } = setupSession(await collection(t));
  const reply = await agent.send(chat.id, { text: "wait" }, (ev) => {
    if (ev.type === "text") agent.stop(agent.runningTurn(chat.id)!);
  });
  assert.ok("stopped" in reply.content && reply.content.stopped);
  assert.deepEqual(agent.backgroundTasks(chat.id), []);
  const conn = agent["acp"]!.peek("fixture")!;
  const sid = agent.conversation(chat.id).acpSession!;
  assert.ok(conn.sessions.has(sid));
  await agent.deleteConversation(chat.id);
  assert.ok(!conn.sessions.has(sid) && !conn.sessionInfo.has(sid) && !conn.sessionOpened.has(sid));
});

test("ACP startup tolerates stray JSON, cleans failed requests and isolates a restarted process", async () => {
  const def = { id: "fixture", name: "Fixture", cwd: process.cwd(), command: process.execPath, args: [join(import.meta.dirname, "fixtures", "fake-acp-agent.mjs")] };
  const missing = new AcpConnection({ ...def, command: join(import.meta.dirname, "missing-program") });
  await assert.rejects(missing.start());
  assert.equal(missing["pending"].size, 0);
  const conn = new AcpConnection(def);
  try {
    conn["onData"]("null\n");
    const first = conn.start();
    conn.close();
    await Promise.all([assert.rejects(first), conn.start()]);
    assert.ok(conn.alive);
  } finally {
    conn.close();
  }
});

test("ACP session deletion reports synchronous launch failures", async () => {
  const result = await deleteAgentSession({ id: "fixture", name: "Fixture", command: "bad\0command", args: ["acp"], preset: "hermes", cwd: process.cwd() }, "session");
  assert.equal(result.deleted, false);
  assert.ok(result.error);
});

test("Ask rejects non-boolean confirmations and conflicting permission options", async (t) => {
  const e = await collection(t);
  const { agent, chat } = setupSession(e);
  const response = await createApp(e).request("/api/agent/turns/missing/confirm", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ callId: "x", allow: "false" }) });
  assert.equal(response.status, 400);
  let accepted: boolean | undefined;
  const reply = await agent.send(chat.id, { text: "ask" }, (ev) => {
    if (ev.type !== "confirm") return;
    const id = agent.runningTurn(chat.id)!;
    accepted = agent.confirm(id, ev.item.id, false, "yes");
    agent.confirm(id, ev.item.id, false, "no");
  });
  assert.equal(accepted, false);
  assert.equal(reply.content.text, "denied");
});

async function setupUndo(t: TestContext) {
  const e = await collection(t);
  const agent = agentFor(e);
  const chat = agent.createConversation();
  const snapshot = createSnapshot(e.db.sql, agent.snapshotDir, chat.id);
  const id = Number(agent.store.run("INSERT INTO agent_messages (conversation_id,role,content,created,snapshot) VALUES (?, 'assistant', '{}', ?, ?)", chat.id, chat.created, snapshot).lastInsertRowid);
  e.db.run("INSERT INTO decks (name) VALUES ('After')");
  return { e, agent, chat, snapshot, id, hasDeck: () => !!e.db.get("SELECT 1 FROM decks WHERE name='After'") };
}

test("Ask undo refuses malformed message IDs instead of restoring the latest reply", async (t) => {
  const { e, chat, hasDeck } = await setupUndo(t);
  const app = createApp(e);
  for (const messageId of [0, null, "invalid", true]) {
    const res = await app.request(`/api/agent/conversations/${chat.id}/undo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ messageId }) });
    assert.equal(res.status, 400);
    assert.ok(hasDeck());
  }
});

test("snapshot pruning keeps the new undo point after a clock rollback", async (t) => {
  const e = await collection(t);
  const dir = agentFor(e).snapshotDir;
  mkdirSync(dir, { recursive: true });
  for (let i = 0; i < 10; i++) writeFileSync(join(dir, `9999-01-0${i}.db`), "");
  const latest = createSnapshot(e.db.sql, dir, "chat");
  assert.equal(readdirSync(dir).length, 10);
  assert.ok(readFileSync(latest).length);
});

test("Ask undo preserves the collection when the snapshot is empty", async (t) => {
  const { agent, chat, snapshot, hasDeck } = await setupUndo(t);
  writeFileSync(snapshot, "");
  assert.throws(() => agent.undo(chat.id), /snapshot/);
  assert.ok(hasDeck());
});

test("Ask undo rolls back the restore if marking a message fails", async (t) => {
  const { e, agent, chat, id, hasDeck } = await setupUndo(t);
  e.db.sql.exec("CREATE TEMP TRIGGER refuse BEFORE UPDATE OF undone ON agent_messages BEGIN SELECT RAISE(ABORT, 'failed update'); END");
  assert.throws(() => agent.undo(chat.id), /failed update/);
  assert.ok(hasDeck());
  e.db.sql.exec("DROP TRIGGER refuse");
  assert.deepEqual(agent.undo(chat.id).undone, [id]);
  assert.equal(hasDeck(), false);
});

test("Ask attachments use the local copy even when the old absolute path still exists", async (t) => {
  const e = await collection(t);
  const agent = agentFor(e);
  const chat = agent.createConversation();
  const file = agent.addAttachment(chat.id, "doc.txt", Buffer.from("new"));
  const old = join(e.home, `${file.id}-${file.name}`);
  writeFileSync(old, "old");
  writeFileSync(join(agent.attachmentDir, chat.id, `${file.id}.json`), JSON.stringify({ ...file, path: old }));
  assert.equal(readFileSync(agent.attachmentFile(chat.id, file.id), "utf8"), "new");
});

test("Ask stops reading both streaming formats at their terminal event", async (t) => {
  for (const [kind, end] of [["openai-chat", "[DONE]"], ["anthropic", '{"type":"message_stop"}']] as const) {
    const mock = t.mock.method(globalThis, "fetch", async () => new Response(`data: ${end}\n\ndata: {"type":"error","error":{"message":"late"}}\n\n`));
    const result = await llmTurn({ provider: { kind, url: "http://localhost", model: "test" }, home: process.cwd(), system: "", messages: [], tools: [] });
    assert.equal(result.text, "");
    mock.mock.restore();
  }
});

test("Ask cancels the response when stopped between headers and the first stream read", async (t) => {
  const abort = new AbortController();
  let cancelled = false;
  const body = new ReadableStream({ pull(c) { c.close(); }, cancel() { cancelled = true; } }, { highWaterMark: 0 });
  t.mock.method(globalThis, "fetch", async () => {
    abort.abort();
    return new Response(body);
  });
  await assert.rejects(llmTurn({ provider: { kind: "openai-chat", url: "http://localhost", model: "test" }, home: process.cwd(), system: "", messages: [], tools: [], signal: abort.signal }), /stopped/);
  assert.ok(cancelled);
});

test("Background tasks handle split UTF-8 and same-size transcript replacement", (t) => {
  const dir = mkdtempSync(join(import.meta.dirname, ".sweep-"));
  t.after(() => { resetClaudeTaskCache(); rmSync(dir, { recursive: true, force: true }); });
  const project = join(dir, "projects", "fallback");
  mkdirSync(project, { recursive: true });
  const file = join(project, "session.jsonl");
  const tasks = () => claudeBackgroundTasks({ id: "fixture", name: "Fixture", command: "claude-agent-acp", args: [], cwd: dir, env: { CLAUDE_CONFIG_DIR: dir } }, "session");
  const bytes = Buffer.from([
    JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", name: "Bash", id: "a", input: { description: "résumé" } }] } }),
    JSON.stringify({ type: "user", toolUseResult: { backgroundTaskId: "a" }, message: { content: [{ type: "tool_result", tool_use_id: "a" }] } }),
    "",
  ].join("\n"));
  const split = bytes.indexOf("é") + 1;
  writeFileSync(file, bytes.subarray(0, split));
  assert.deepEqual(tasks(), []);
  appendFileSync(file, bytes.subarray(split));
  assert.equal(tasks()[0].title, "résumé");
  writeFileSync(file + ".next", Buffer.alloc(bytes.length, 10));
  renameSync(file + ".next", file);
  assert.deepEqual(tasks(), []);
});

test("Background transcript lookup keeps the cache scoped to the configured profile", (t) => {
  const dir = mkdtempSync(join(import.meta.dirname, ".sweep-"));
  t.after(() => { resetClaudeTaskCache(); rmSync(dir, { recursive: true, force: true }); });
  const project = join(dir, "projects", "fallback");
  mkdirSync(project, { recursive: true });
  writeFileSync(join(project, "session.jsonl"), "");
  const find = (root: string) => claudeTranscriptPath({ env: { CLAUDE_CONFIG_DIR: root } }, "session", "cwd");
  assert.ok(find(dir));
  assert.equal(find(join(dir, "other")), null);
});

test("Background session IDs match literally, including underscores", (t) => {
  const dir = mkdtempSync(join(import.meta.dirname, ".sweep-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const db = new DatabaseSync(join(dir, "state.db"));
  try {
    db.exec(`CREATE TABLE async_delegations(delegation_id, origin_session, state, dispatched_at, owner_pid, task_json, parent_session_id, origin_session_id);
      INSERT INTO async_delegations VALUES ('first','session:a_b','running',1,NULL,NULL,NULL,NULL),('second','session:axb','running',2,NULL,NULL,NULL,NULL);`);
  } finally {
    db.close();
  }
  const tasks = hermesBackgroundTasks({ command: "hermes", id: "fixture", name: "Fixture", args: [], env: { HERMES_HOME: dir } }, "a_b");
  assert.deepEqual(tasks.map((x) => x.id), ["first"]);
});

test("Ask returns a tool error for null arguments without aborting the turn", async (t) => {
  const agent = agentFor(await collection(t));
  const turn = { id: "t", conversationId: "c", abort: new AbortController(), pending: new Map(), questions: new Map(), looks: new Map() };
  const result = await agent["execute"]({ id: "1", name: "etude_help", arguments: "null" }, "c", turn, { text: "" }, [], () => {}, () => {});
  assert.equal(result.wrote, false);
  assert.match(result.output, /object/);
});

test("Ask previews never turn flags into positional arguments or write on denial", async (t) => {
  const e = await collection(t);
  const a = agentFor(e);
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true } });
  a.setPermission("ask");
  const turn = { id: "t", conversationId: "c", abort: new AbortController(), pending: new Map(), questions: new Map(), looks: new Map() };
  const call = (argv: string[]) => ({ id: "1", name: "etude_run", arguments: JSON.stringify({ argv }) });
  const run = (args: string[], autoConfirm: "deny" | true) => a["execute"](call(args), "c", turn, { text: "", autoConfirm }, [], () => {}, () => {});
  const result = await run(["market", "hide-author", "--", "example"], "deny");
  assert.match(result.output, /denied/);
  assert.deepEqual(e.hiddenAuthors(), []);
  assert.equal(await a["isReadOnly"](call(["deck", "create", "--", "--dry-run"])), false);
  e.createDeck("--yes");
  const deletion = await run(["deck", "delete", "--", "--yes"], true);
  assert.equal(deletion.wrote, true, deletion.output);
  assert.throws(() => e.deck("--yes"), { status: 404 });
});

async function cliInvoke(e: Etude, argv: string[], stdin: string | (() => string) = "", expected = 0) {
  let out = "", err = "", json = false;
  const code = await cliRun(argv, {
    stdout: (s, format) => { out += s; json = format === "json"; },
    stderr: (s) => { err += s; }, stdin: typeof stdin === "string" ? () => stdin : stdin, isTTY: false, env: { ETUDE_HOME: e.home },
  }, { etude: e });
  assert.equal(code, expected, argv.join(" ") + "\n" + err);
  if (code) return JSON.parse(err);
  return json ? JSON.parse(out) : out;
}

test("CLI previews on a fresh shared collection leave usable stores and no imported records", async (t) => {
  const e = await collection(t);
  const md = join(e.home, "preview.md"), ics = join(e.home, "preview.ics");
  writeFileSync(md, "Text");
  writeFileSync(ics, "BEGIN:VCALENDAR\r\nVERSION:2.0\r\nBEGIN:VEVENT\r\nUID:sample\r\nDTSTART;VALUE=DATE:20260307\r\nSUMMARY:Imported\r\nEND:VEVENT\r\nEND:VCALENDAR\r\n");
  assert.equal((await cliInvoke(e, ["note", "new", "Page", "--dry-run"])).dryRun, true);
  assert.equal((await cliInvoke(e, ["note", "import", md, "--dry-run"])).pages, 1);
  assert.equal((await cliInvoke(e, ["calendar", "import", ics, "--dry-run"])).created, 1);
  assert.deepEqual(e.notes.list(), []);
  assert.deepEqual(e.calendar.listEvents({ start: "2026-03-07", end: "2026-03-08" }), []);
  await cliInvoke(e, ["folder", "edit", "Missing", "--dry-run"], "", 3);
  assert.deepEqual(e.folders.list(), []);
});

test("CLI profile changes roll back when a later option fails", async (t) => {
  const e = await collection(t);
  const original = e.settings().agentProfiles;
  await cliInvoke(e, ["agents", "add", "Sample", "--id", "sample", "--cwd", "none"], "", 4);
  assert.deepEqual(e.settings().agentProfiles, original);
  e.addAgentProfile({ id: "sample", name: "Original" });
  await cliInvoke(e, ["agents", "edit", "sample", "--name", "Changed", "--harness", "Mode=missing"], "", 4);
  assert.equal(e.agentProfile("sample").name, "Original");
});

test("CLI patch preserves intervening changes to collection notes, local files and local pages", async (t) => {
  const e = await collection(t);
  const dir = join(e.home, "files");
  mkdirSync(dir);
  e.folders.open(dir);
  const root = e.folders.ref(dir);
  const stored = e.notes.create({ title: "Stored.txt", kind: "file", content: "Before" });
  const file = e.folders.create(root, { title: "Text.txt", kind: "file", content: "Before" });
  const page = e.folders.create(root, { title: "Page", kind: "page", doc: markdownToDoc("Before") });
  for (const n of [stored, file, page]) {
    await cliInvoke(e, ["note", "patch", n.id, "--old=Before", "--new=-"], () => {
      if (n === stored) e.notes.update(n.id, { content: "Later" });
      else {
        if (n === file) e.folders.write(n.id, "Later");
        else e.folders.writePage(n.id, { doc: markdownToDoc("Later") });
        utimesSync(e.folders.pathOf(n.id), 1000, 1000);
      }
      return "Stale";
    }, 5);
  }
  assert.equal(e.notes.get(stored.id).content, "Later");
  assert.equal(e.folders.get(file.id).content, "Later");
  assert.equal(e.folders.get(page.id).text, "Later");
});

test("CLI folder imports keep internal links but skip cycles and outside targets", { skip: process.platform === "win32" }, async (t) => {
  const e = await collection(t);
  const dir = join(e.home, "source");
  mkdirSync(dir);
  writeFileSync(join(dir, "article.md"), "Text");
  writeFileSync(join(e.home, "external.md"), "Outside");
  symlinkSync(join(dir, "article.md"), join(dir, "copy.md"));
  symlinkSync(join(e.home, "external.md"), join(dir, "external.md"));
  symlinkSync(dir, join(dir, "loop"));
  await cliInvoke(e, ["note", "import", dir]);
  assert.deepEqual(e.notes.list().map((n) => n.title).sort(), ["article", "copy", "source"]);
});

test("CLI canvas and kanban previews return results without changing the board", async (t) => {
  const e = await collection(t);
  await cliInvoke(e, ["note", "new", "Sketch", "--canvas"]);
  await cliInvoke(e, ["note", "new", "Board", "--kanban"]);
  await cliInvoke(e, ["note", "kanban", "add", "Board", "Card"]);
  const before = e.notes.resolve("Board").board;
  for (const args of [
    ["canvas", "add", "Sketch", "rectangle"], ["kanban", "add", "Board", "Work"],
    ["kanban", "move", "Board", "Card", "Doing"], ["kanban", "edit", "Board", "Card", "--title", "Other"],
    ["kanban", "archive", "Board", "Card"], ["kanban", "column", "Board", "Later"],
  ]) assert.equal((await cliInvoke(e, ["note", ...args, "--dry-run"])).dryRun, true);
  assert.deepEqual(e.notes.resolve("Board").board, before);
  assert.deepEqual(e.notes.resolve("Sketch").scene?.elements, []);
});

test("CLI note flags accept rich blocks and HTML alongside global output flags", async (t) => {
  const e = await collection(t);
  await cliInvoke(e, ["note", "new", "Page"]);
  const block = { type: "paragraph", content: [{ type: "text", text: "Text" }] };
  assert.equal((await cliInvoke(e, ["note", "append", "Page", "--json=-"], JSON.stringify(block))).added, 1);
  await cliInvoke(e, ["--json", "note", "append", "Page", "--md", "More"]);
  const html = await cliInvoke(e, ["--format", "table", "note", "export", "Page", "--format", "html", "--json"]);
  assert.match(html, /^<!doctype html>/);
  assert.match(html, /<p>Text<\/p>\s*<p>More<\/p>/);
});

test("CLI rejects malformed global flags and invalid calendar ranges with stable exit codes", async (t) => {
  const e = await collection(t);
  for (const args of [["--unknown"], ["--db"]]) assert.equal((await cliInvoke(e, args, "", 2)).code, "usage");
  assert.equal((await cliInvoke(e, ["calendar", "events", "--start", "bad"], "", 4)).code, "validation");
});

test("CLI patch commands distinguish omitted repeated flags from explicit replacements", async (t) => {
  const e = await collection(t);
  const { id } = await cliInvoke(e, ["calendar", "add", "Event", "--start", "2026-02-08", "--reminder=15"]);
  assert.deepEqual((await cliInvoke(e, ["calendar", "update", id, "--title", "New"])).reminders, [15]);
  assert.deepEqual((await cliInvoke(e, ["calendar", "update", id, "--reminder="])).reminders, []);
  const patches: unknown[] = [];
  t.mock.method(accountFor(e), "json", async (method: string, _path: string, body: unknown) => {
    if (method === "PATCH") patches.push(body);
    return {};
  });
  await cliInvoke(e, ["account", "edit-listing", "test", "--name", "Changed"]);
  await cliInvoke(e, ["account", "edit-listing", "test", "--tag", "tag"]);
  assert.deepEqual(patches, [{ name: "Changed" }, { tags: ["tag"] }]);
});

test("CLI tomorrow follows calendar and study days across both clock changes", async (t) => {
  const e = await collection(t);
  timeZone(t, "America/New_York");
  t.mock.timers.enable({ apis: ["Date"], now: Date.parse("2026-03-07T23:30:00-05:00") });
  e.createItem({ type: "basic", id: "q", deck: "Deck", fields: { front: "Q", back: "A" } });
  e.updateSettings({ dayStartHour: 4 });
  assert.equal((await cliInvoke(e, ["card", "bury", "q"])).until, "2026-03-08T08:00:00.000Z");
  await cliInvoke(e, ["note", "new", "Board", "--kanban"]);
  const due = async () => (await cliInvoke(e, ["note", "kanban", "add", "Board", "Work", "--due", "tomorrow", "--dry-run"])).card.due;
  assert.equal(await due(), "2026-03-08");
  t.mock.timers.setTime(Date.parse("2026-03-08T12:30:00-04:00"));
  e.updateSettings({ dayStartHour: 2 });
  assert.equal((await cliInvoke(e, ["card", "due", "q", "--date", "tomorrow"])).due, "2026-03-09T06:00:00.000Z");
  t.mock.timers.setTime(Date.parse("2026-11-01T00:30:00-04:00"));
  assert.equal(await due(), "2026-11-02");
});

test("CLI invalid scheduled days and ratings fail before changing cards or recording attempts", async (t) => {
  const e = await collection(t);
  const { cardIds } = e.createItem({ type: "basic", id: "q", deck: "Deck", fields: { front: "Q", back: "A" } });
  const before = e.cardSchedule(cardIds[0]).due;
  await cliInvoke(e, ["card", "due", "q", "--date", "2026-02-30"], "", 4);
  await cliInvoke(e, ["note", "new", "Board", "--kanban"]);
  await cliInvoke(e, ["note", "kanban", "add", "Board", "Work", "--due", "2026-02-30"], "", 2);
  for (const rate of ["bad", "constructor"]) {
    await cliInvoke(e, ["study", "answer", "q", "--seed", "1", "--answer", "A", "--rate", rate], "", 4);
  }
  assert.equal(e.cardSchedule(cardIds[0]).due, before);
  assert.deepEqual(e.db.all("SELECT id FROM attempts"), []);
});

test("MCP rejects non-boolean deletion confirmations, missing replacements and malformed single steps", (t) => {
  const home = mkdtempSync(join(import.meta.dirname, ".sweep-"));
  t.after(() => rmSync(home, { recursive: true, force: true }));
  const card = { board: "Board", card: "Card" };
  const calls: [string, object, boolean][] = [
    ["notes_create", { title: "Page", markdown: "Keep" }, false],
    ["notes_patch", { note: "Page", old: "Keep" }, true],
    ["notes_organize", { note: "Page", action: "delete", confirm: "false" }, true],
    ["notes_patch", { note: "Page", old: "Keep", new: "" }, false],
    ["notes_create", { title: "Board", kind: "kanban" }, false],
    ["notes_kanban", { ...card, action: "add", markdown: "Keep" }, false],
    ["notes_kanban", { ...card, action: "edit", old: "Keep" }, true],
    ["notes_kanban", { ...card, action: "edit", old: "Keep", new: "Edited" }, false],
    ["calendar_write", { action: "create_calendar", name: "Extra" }, false],
    ["calendar_write", { action: "delete_calendar", calendar: "Extra", confirm: "false" }, true],
    ["calendar_write", { action: "delete_calendar", calendar: "Extra", confirm: true }, false],
    ["etude_run", { argv: ["deck", "create", 42] }, true],
    ["etude_run", { argv: ["deck", "create", "Other"], stdin: {} }, true],
    ["etude_run", { argv: [] }, true],
    ["etude_run", { batch: [{ argv: ["--unknown"] }, { argv: ["deck", "create", "Later"] }] }, true],
    ["etude_run", { argv: ["deck", "list"] }, false],
  ];
  const proc = spawnSync(process.execPath, [join(import.meta.dirname, "../src/cli/main.ts"), "mcp"], {
    cwd: home, env: { ...process.env, ETUDE_HOME: home, ETUDE_DB: join(home, "test.db") }, encoding: "utf8", timeout: 30_000,
    input: calls.map(([name, args], id) => JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })).join("\n") + "\n",
  });
  assert.equal(proc.status, 0, proc.stderr);
  const replies = proc.stdout.trim().split("\n").map((line) => JSON.parse(line).result);
  assert.deepEqual(replies.map((r) => r.isError), calls.map((c) => c[2]));
  assert.deepEqual(JSON.parse(replies.at(-1).content[0].text), []);
});

test("destructive HTTP options require booleans and card IDs cannot be coerced from flags", async (t) => {
  const e = await collection(t);
  const app = createApp(e);
  e.saveType({ id: "custom", name: "custom", faces: ["a"], fields: [{ name: "claim", kind: "markdown" }], template: { html: "{{claim}}" }, grader: { kind: "self" } });
  e.upsertItem({ id: "x", type: "custom", deck: "Deck", fields: { claim: "x" } });
  assert.equal((await jsonRequest(app, "/api/types/custom", { items: "false" }, "DELETE")).status, 400);
  assert.equal(e.typeUsage("custom").items, 1);
  for (const invalid of [true, null, [1], 1.5, 0]) {
    assert.equal((await jsonRequest(app, "/api/cards-bulk", { action: "reset", cardIds: [invalid] })).status, 400);
    assert.equal((await jsonRequest(app, "/api/study/rate", { cardId: invalid, rating: 3 })).status, 400);
    for (const route of ["study/submit", "study/record", "watch/grade"]) {
      assert.equal((await jsonRequest(app, "/api/" + route, { cardId: invalid, seed: 1 })).status, 400);
    }
    assert.equal((await jsonRequest(app, "/api/study/feedback", { attemptId: invalid })).status, 400);
  }
  const optimize = t.mock.method(e, "optimizeWeights", () => assert.fail("invalid request reached optimizer"));
  for (const key of ["apply", "reschedule"]) {
    assert.equal((await jsonRequest(app, "/api/optimize", { deck: "Deck", [key]: "false" })).status, 400);
  }
  assert.equal(optimize.mock.callCount(), 0);
});

const upgrade = {
  method: "GET", url: "/api/ws",
  headers: { host: "localhost", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": "dGhlIHNhbXBsZSBub25jZQ==" },
};

function testSocket(writes: Buffer[]) {
  return new Duplex({ read() {}, write(data, _enc, done) { writes.push(Buffer.from(data)); done(); } });
}

function textFrame(text: string | Buffer, opcode = 0x81) {
  const body = Buffer.from(text);
  return Buffer.concat([Buffer.from([opcode, 0x80 | body.length, 0, 0, 0, 0]), body]);
}

test("WebSocket rejects malformed upgrades and handles a reset while sending the rejection", async () => {
  const server = new EventEmitter();
  let accepted = false;
  const stop = attachWsServer(server, { path: "/api/ws", onConnection: () => { accepted = true; } });
  const socket = new Duplex({ read() {}, write(_data, _enc, done) { done(new Error("reset")); } });
  try {
    server.emit("upgrade", { ...upgrade, headers: { ...upgrade.headers, "sec-websocket-key": "short" } }, socket, Buffer.alloc(0));
    assert.equal(accepted, false);
    await new Promise<void>((resolve) => setImmediate(resolve));
    assert.ok(socket.destroyed);
  } finally {
    stop();
    socket.destroy();
  }
});

test("WebSocket validates UTF-8 across fragments before dispatching text", () => {
  const server = new EventEmitter(), received: string[] = [], writes: Buffer[] = [];
  const socket = testSocket(writes);
  const stop = attachWsServer(server, { path: "/api/ws", onConnection: (conn) => conn.onMessage((s) => received.push(s)) });
  try {
    server.emit("upgrade", upgrade, socket, textFrame(Buffer.from([0xc3]), 0x01));
    socket.emit("data", textFrame(Buffer.from([0xa9]), 0x80));
    socket.emit("data", textFrame(Buffer.from([0xff])));
    assert.deepEqual(received, ["é"]);
    assert.equal(writes.at(-1)!.readUInt16BE(2), 1007);
  } finally {
    stop();
    socket.destroy();
  }
});

test("an old view unsubscribe cannot detach a new owner watcher", async (t) => {
  const e = await collection(t);
  const old = onViewOwnerChange(e, () => {});
  old();
  const seen: (string | null)[] = [];
  const current = onViewOwnerChange(e, (owner) => seen.push(owner));
  old();
  setViewOwner(e, "window");
  current();
  assert.deepEqual(seen, ["window"]);
});

test("realtime closes a failed initial subscription so the client can reconnect", async (t) => {
  const e = await collection(t);
  mkdirSync(join(viewDir(e.home, e.path), "commands.jsonl"));
  const server = new EventEmitter(), writes: Buffer[] = [];
  const socket = testSocket(writes);
  const stop = attachRealtimeWs(server, e);
  try {
    server.emit("upgrade", upgrade, socket, textFrame('{"type":"view.sub"}'));
    assert.equal(writes.at(-1)!.readUInt16BE(2), 1011);
  } finally {
    stop();
    socket.destroy();
  }
});

test("realtime catches a command appended during subscription and retries after transient read errors", async (t) => {
  const e = await collection(t);
  const dir = viewDir(e.home, e.path), file = join(dir, "commands.jsonl");
  writeFileSync(file, "");
  const server = new EventEmitter(), writes: Buffer[] = [];
  const socket = testSocket(writes);
  t.mock.timers.enable({ apis: ["setInterval"] });
  const stop = attachRealtimeWs(server, e);
  const read = fs.readFileSync;
  let count = 0;
  const intercepted = t.mock.method(fs, "readFileSync", (...args: Parameters<typeof read>) => {
    const data = read(...args);
    if (args[0] === file) {
      if (++count === 1) writeFileSync(file, JSON.stringify({ action: "go", route: "/notes", seq: 1, at: new Date().toISOString() }) + "\n");
      if (count === 3) throw new Error("temporarily unavailable");
    }
    return data;
  });
  try {
    syncBuiltinESMExports();
    server.emit("upgrade", upgrade, socket, textFrame('{"type":"view.sub","after":0}'));
    t.mock.timers.tick(1000);
    assert.ok(writes.at(-1)!.includes("/notes"));
    fs.appendFileSync(file, JSON.stringify({ action: "go", route: "/stats", seq: 2, at: new Date().toISOString() }) + "\n");
    t.mock.timers.tick(1000);
    assert.ok(!writes.at(-1)!.includes("/stats"));
    t.mock.timers.tick(1000);
    assert.ok(writes.at(-1)!.includes("/stats"));
  } finally {
    intercepted.mock.restore();
    syncBuiltinESMExports();
    stop();
    socket.destroy();
  }
});

test("CLI view sequence allocation holds the collection write lock and compaction replaces the queue atomically", async (t) => {
  const e = await collection(t);
  const dir = viewDir(e.home, e.path), file = join(dir, "commands.jsonl");
  writeViewState(dir, { route: "/", panes: [], applied: 202 });
  for (let i = 0; i < 201; i++) pushViewCommand(dir, { action: "open", where: "tab" });
  // Holding an open fd across renameSync works on POSIX (testing unlink-over-open) but throws EPERM/EBUSY on Windows.
  const reader = process.platform === "win32" ? null : fs.openSync(file, "r");
  const read = fs.readFileSync;
  const rename = fs.renameSync;
  let locked = false;
  let renamed = false;
  const intercepted = t.mock.method(fs, "readFileSync", (...args: Parameters<typeof read>) => {
    if (args[0] === file) locked = Boolean(e.db.sql.isTransaction);
    return read(...args);
  });
  const interceptedRename = t.mock.method(fs, "renameSync", (...args: Parameters<typeof rename>) => {
    if (args[1] === file) renamed = true;
    return rename(...args);
  });
  try {
    syncBuiltinESMExports();
    await cliInvoke(e, ["view", "open"]);
    assert.ok(locked);
    assert.ok(renamed);
    if (reader !== null) assert.equal(read(reader, "utf8").trim().split("\n").length, 201);
    assert.deepEqual(viewCommandsAfter(dir, 201).commands.map((c) => c.seq), [202]);
  } finally {
    intercepted.mock.restore();
    interceptedRename.mock.restore();
    syncBuiltinESMExports();
    if (reader !== null) fs.closeSync(reader);
  }
});
