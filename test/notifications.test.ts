import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Duplex } from "node:stream";
import { test, type TestContext } from "node:test";
import { Etude, EtudeError } from "../src/core/engine.ts";
import { INBOX_LIMIT, NOTIFICATION_KINDS, type InboxNotification, type NotificationInput } from "../src/core/notifications.ts";
import { changedSinceSnapshot, createSnapshot } from "../src/core/agent-snapshots.ts";
import { agentFor } from "../src/core/agent.ts";
import { agentRefusal, mcpRefusal } from "../src/core/agent-guard.ts";
import { createApp } from "../src/server/app.ts";
import { attachRealtimeWs } from "../src/server/realtime.ts";
import { run, parseInvocation } from "../src/cli/run.ts";
import { createMcpTools } from "../src/cli/commands/mcp-tools.ts";
import "../src/cli/commands/index.ts";
import { badgeNumber, ChatCompletions } from "../web/src/lib/workbench-status.ts";

async function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-inbox-"));
  const path = join(home, "test.db");
  const e = await Etude.open(path, { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  return e;
}

async function cli(e: Etude, argv: string[], expected = 0, shared = true) {
  let out = "", err = "";
  const code = await run(["--db", e.path, "notify", ...argv], {
    stdin: () => "", stdout: (s) => { out += s; }, stderr: (s) => { err += s; },
    env: { ETUDE_HOME: e.home }, isTTY: false,
  }, shared ? { etude: e } : {});
  assert.equal(code, expected, err);
  return JSON.parse(code ? err : out);
}

test("notifications validate inputs before writing and preserve Unicode and targets", async (t) => {
  const e = await collection(t);
  for (const invalid of [
    { title: "" }, { title: "  " }, { title: null }, { title: "x".repeat(161) }, { body: "x".repeat(601) },
    { kind: "other" }, { body: false }, { silent: "true" }, { chatId: " " }, { noteId: "x".repeat(201) },
    { chatId: null }, { route: 1 }, { noteId: "x\0" },
    ...["javascript:alert(1)", "http://example.test", "//evil", "/\\evil", "/a\nb", "/a%0d", "/a/..//evil", "/%2fexample"].map((route) => ({ route })),
  ]) {
    assert.throws(() => e.sendNotification({ title: "Valid", ...invalid } as NotificationInput), EtudeError);
  }
  assert.equal(e.unreadNotificationCount(), 0);
  for (const kind of NOTIFICATION_KINDS) {
    const n = e.sendNotification({ title: "  Já está ✓ ", body: "🌱".repeat(600), kind, chatId: "chat", noteId: "fs:book", route: "/notes?id=1#heading", silent: true });
    assert.equal(n.title, "Já está ✓");
    assert.deepEqual(e.listNotifications({ limit: 1 }), [n]);
  }
  assert.deepEqual(e.db.all("SELECT name FROM sqlite_master WHERE type='trigger' AND tbl_name='notifications'"), []);
  assert.match(e.db.all("EXPLAIN QUERY PLAN SELECT count(*) FROM notifications WHERE dismissed_at IS NULL AND read_at IS NULL").map((r) => r.detail).join(" "), /notifications_inbox/);
});

test("bounded inbox prefers unread rows, orders timestamp ties, and survives reopen", async (t) => {
  const e = await collection(t);
  const first = e.sendNotification({ title: "First" });
  const read = e.sendNotification({ title: "Read" });
  e.markNotificationRead(read.id);
  e.dismissNotification(e.sendNotification({ title: "Hidden" }).id);
  e.db.tx(() => {
    for (let i = 1; i < INBOX_LIMIT; i++) e.sendNotification({ title: String(i) });
  });
  assert.equal(e.unreadNotificationCount(), INBOX_LIMIT);
  assert.equal(e.listNotifications({ limit: INBOX_LIMIT }).at(-1)?.id, first.id);
  const newest = e.sendNotification({ title: "Newest" });
  assert.equal(e.db.get("SELECT count(*) AS n FROM notifications")!.n, INBOX_LIMIT);
  assert.equal(e.listNotifications({ limit: 1 })[0].id, newest.id);
  assert.throws(() => e.markNotificationRead(first.id), /not found/);
  const reopened = await Etude.open(e.path, { home: e.home });
  try {
    assert.equal(reopened.unreadNotificationCount(), INBOX_LIMIT);
    assert.deepEqual(reopened.listNotifications({ limit: 1 }), [newest]);
  } finally {
    reopened.close();
  }
});

test("notify CLI, agent classification and nested rollback leave no ghost notifications", async (t) => {
  const e = await collection(t);
  let commits = 0;
  e.onNotificationsChanged(() => commits++);
  for (const args of [["send", "--title", "Run"], ["list"], ["read", "id"], ["read", "--all"], ["dismiss", "id"], ["clear"]]) {
    const { cmd, values, named } = parseInvocation(["notify", ...args])!;
    assert.equal(agentRefusal({ cmd, values, named, attachmentDir: e.home }), null);
    assert.equal(mcpRefusal(cmd, values, named), null);
  }
  e.db.tx(() => e.db.dryRunTx(() => e.sendNotification({ title: "Preview" })));
  assert.throws(() => e.db.tx(() => {
    e.sendNotification({ title: "Discarded" });
    throw new Error("rollback");
  }), /rollback/);
  assert.equal((await cli(e, ["send", "--title", "Preview", "--dry-run"])).dryRun, true);
  await cli(e, ["send", "--title", "Invalid", "--route", "//external"], 4);
  await cli(e, ["read"], 2);
  await cli(e, ["read", "id", "--all"], 2);
  assert.equal(commits, 0);
  assert.equal(e.unreadNotificationCount(), 0);
  const { notification: n } = await cli(e, ["send", "--title", "Ready", "--body", "Results", "--kind", "done", "--note", "n", "--chat", "c", "--route", "/start", "--silent"]);
  assert.equal(commits, 1);
  assert.equal(n.source, "cli");
  assert.equal(n.silent, true);
  assert.deepEqual(await cli(e, ["list", "--unread", "--limit", "1"]), { notifications: [n], unread: 1 });
  await cli(e, ["read", n.id, "--dry-run"]);
  assert.equal(e.unreadNotificationCount(), 1);
  assert.deepEqual(await cli(e, ["read", n.id]), { ok: true, unread: 0 });
  await cli(e, ["dismiss", n.id]);
  await cli(e, ["dismiss", "missing"], 3);
  await cli(e, ["send", "--title", "Second"]);
  await cli(e, ["read", "--all"]);
  assert.equal(e.unreadNotificationCount(), 0);
  await cli(e, ["clear", "--dry-run"]);
  assert.equal(e.listNotifications().length, 1);
  await cli(e, ["clear"]);
  assert.deepEqual(e.listNotifications(), []);
});

// Drive the actual upgrade handler and decode outbound text frames without binding a TCP port.
function connect(server: EventEmitter) {
  const messages: { type: string; notification?: InboxNotification }[] = [];
  const socket = new Duplex({
    read() {},
    write(chunk: Buffer, _encoding, done) {
      if (chunk[0] === 0x81) messages.push(JSON.parse(chunk.subarray(chunk[1] === 126 ? 4 : 2).toString()));
      else if (chunk[0] !== 0x88) assert.match(chunk.toString(), /^HTTP\/1.1 101/);
      done();
    },
  });
  server.emit("upgrade", {
    method: "GET", url: "/api/ws", headers: {
      host: "localhost", upgrade: "websocket", "sec-websocket-version": "13", "sec-websocket-key": Buffer.alloc(16).toString("base64"),
    },
  }, socket, Buffer.alloc(0));
  return { messages, socket };
}

test("one Inbox reconciliation per committed batch, none on rollback or nested previews", async (t) => {
  const e = await collection(t);
  const server = new EventEmitter();
  const stop = attachRealtimeWs(server, e);
  const client = connect(server);
  try {
    const reads = t.mock.method(e, "listNotifications");
    const batch = () => {
      for (let i = 0; i <= INBOX_LIMIT; i++) e.sendNotification({ title: String(i) });
    };
    assert.throws(() => e.db.tx(() => { batch(); throw new Error("rollback"); }), /rollback/);
    e.db.tx(() => e.db.dryRunTx(batch));
    assert.equal(reads.mock.callCount(), 0);
    e.db.tx(() => {
      e.db.dryRunTx(() => e.sendNotification({ title: "Preview" }));
      batch();
      e.db.dryRunTx(() => e.db.dryRunTx(() => e.clearNotifications()));
      assert.equal(reads.mock.callCount(), 0);
    });
    assert.equal(reads.mock.callCount(), 1);
    assert.equal(client.messages.length, INBOX_LIMIT);
    assert.equal(client.messages.at(-1)?.notification?.title, String(INBOX_LIMIT));
    e.db.tx(() => { e.markAllNotificationsRead(); e.clearNotifications(); });
    assert.equal(reads.mock.callCount(), 2);
    assert.equal(client.messages.at(-1)?.type, "notifications.changed");
  } finally {
    stop();
    client.socket.destroy();
  }
});

for (const legacy of [false, true]) test(`Ask Undo leaves device alerts untouched with a ${legacy ? "legacy" : "new"} snapshot`, async (t) => {
  const e = await collection(t);
  const agent = agentFor(e);
  const chat = agent.createConversation();
  const old = e.sendNotification({ title: "Dismiss before undo" });
  const file = createSnapshot(e.db.sql, agent.snapshotDir, chat.id);
  if (legacy) {
    if (e.db.sql.attachImage) writeFileSync(file, e.db.sql.serialize!());
    else {
      rmSync(file);
      e.db.sql.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
    }
  } else assert.equal(readFileSync(file).includes(old.title), false);
  e.dismissNotification(old.id);
  const keep = e.sendNotification({ title: "Keep after undo" });
  assert.equal(changedSinceSnapshot(e.db.sql, file), false);
  agent.store.saveReply(chat.id, { text: "Changed", items: [], llm: [], model: "test", ms: 1, changed: true }, file);
  e.ensureDeck("Undo this");
  const server = new EventEmitter();
  const stop = attachRealtimeWs(server, e);
  const client = connect(server);
  try {
    agent.undo(chat.id);
    assert.throws(() => e.deck("Undo this"), /unknown deck/);
    assert.deepEqual(e.listNotifications(), [keep]);
    const notification = e.sendNotification({ title: "Next" });
    assert.deepEqual(client.messages, [{ type: "notification", notification }]);
  } finally {
    stop();
    client.socket.destroy();
  }
});

test("HTTP CRUD broadcasts committed sends to every WS window and picks up an external CLI writer", async (t) => {
  const e = await collection(t);
  const app = createApp(e);
  const server = new EventEmitter();
  const stop = attachRealtimeWs(server, e);
  const a = connect(server), b = connect(server);
  const request = (method: string, path = "", body?: unknown) => app.request("/api/notifications" + path, {
    method, headers: { "content-type": "application/json" }, body: JSON.stringify(body),
  });
  try {
    e.db.dryRunTx(() => e.sendNotification({ title: "Not committed" }));
    for (const path of ["?unread=maybe", "?limit=0", "?limit=201", "?limit=1.2"]) assert.equal((await request("GET", path)).status, 400);
    assert.equal((await request("POST", "", { title: "Bad", route: "//example.test" })).status, 400);
    assert.equal(a.messages.length, 0);
    const sent = await request("POST", "", { title: "Ready", route: "/study", kind: "done" });
    assert.equal(sent.status, 201);
    const { notification, unread } = await sent.json();
    assert.equal(unread, 1);
    for (const client of [a, b]) assert.deepEqual(client.messages, [{ type: "notification", notification }]);
    assert.deepEqual(await (await request("GET", "?unread=1&limit=1")).json(), { notifications: [notification], unread: 1 });
    assert.deepEqual(await (await request("POST", "/" + notification.id + "/read")).json(), { ok: true, unread: 0 });
    assert.equal(a.messages.at(-1)?.type, "notifications.changed");
    assert.deepEqual(await (await request("GET", "?unread=1")).json(), { notifications: [], unread: 0 });
    assert.equal((await request("DELETE", "/" + notification.id)).status, 200);
    assert.equal((await request("DELETE", "/absent")).status, 404);
    assert.equal((await request("POST", "/absent/read")).status, 404);
    const external = await cli(e, ["send", "--title", "External"], 0, false);
    await t.waitFor(() => assert.equal(a.messages.at(-1)?.notification?.id, external.notification.id), { timeout: 5000 });
    assert.deepEqual(b.messages, a.messages);
    assert.deepEqual(await (await request("POST", "/read-all")).json(), { ok: true, unread: 0 });
    assert.deepEqual(await (await request("POST", "/clear")).json(), { ok: true, unread: 0 });
    assert.deepEqual(await (await request("GET")).json(), { notifications: [], unread: 0 });
  } finally {
    stop();
    a.socket.destroy();
    b.socket.destroy();
  }
});

test("MCP notify and etude_run share storage and enforce read-only mode", async (t) => {
  const e = await collection(t);
  const tools = await createMcpTools({ flags: {}, dbPath: e.path });
  const call = (action: string, args = {}) => tools.dispatch("notify", { action, ...args });
  const send = await call("send", { title: "Ready", body: "Great", chat_id: "c", note_id: "n", kind: "done", silent: true });
  assert.equal(send.isError, false, send.text);
  const { notification: n } = JSON.parse(send.text);
  assert.equal(n.chatId, "c");
  assert.equal(n.noteId, "n");
  assert.equal(n.source, "mcp");
  assert.deepEqual(JSON.parse((await call("list", { unread: true, limit: 1 })).text).notifications, [n]);
  assert.equal((await call("send", { title: 3 })).isError, true);
  assert.equal((await call("send", { title: "Wrong", route: "https://example.test" })).isError, true);
  assert.equal((await call("read", { id: n.id })).isError, false);
  assert.equal((await call("dismiss", { id: n.id })).isError, false);
  assert.equal((await tools.dispatch("etude_run", { argv: ["notify", "send", "--title", "Second"] })).isError, false);
  const ro = await createMcpTools({ flags: { "read-only": true }, dbPath: e.path });
  assert.equal((await ro.dispatch("notify", { action: "list" })).isError, false);
  assert.equal((await ro.dispatch("notify", { action: "clear" })).isError, true);
  assert.equal(e.unreadNotificationCount(), 1);
  assert.equal((await call("read_all")).isError, false);
  assert.equal(e.unreadNotificationCount(), 0);
  assert.equal((await call("clear")).isError, false);
  assert.deepEqual(e.listNotifications(), []);
});

test("unseen chat finishes replace the busy dot, count distinct IDs, cap at 9+ and clear on focus", () => {
  const chats = new ChatCompletions();
  const alerts: NotificationInput[] = [];
  const finish = (id: string) => chats.finish(id, (n) => alerts.push(n));
  assert.equal(chats.finishedChats, 0);
  chats.start("a", "First");
  assert.equal(chats.busyChats, 1);
  chats.toggle("a");
  chats.start("a", "Revised");
  finish("a");
  finish("a");
  assert.deepEqual(alerts, [{ title: "Revised", kind: "done", chatId: "a" }]);
  assert.equal(chats.busyChats, 0);
  assert.equal(chats.finishedChats, 1);
  chats.start("a", "Again");
  finish("a");
  chats.start("b", "Second");
  chats.toggle("b");
  chats.toggle("b");
  finish("b");
  assert.equal(chats.finishedChats, 2);
  for (let i = 2; i < 10; i++) {
    chats.start(String(i), "Chat");
    finish(String(i));
    assert.equal(badgeNumber(chats.finishedChats), i === 9 ? "9+" : String(i + 1));
  }
  chats.focus("ask", "a");
  chats.focus("etudex", "b");
  assert.equal(chats.finishedChats, 8);
  chats.start("b", "Visible");
  finish("b");
  for (let i = 2; i < 10; i++) chats.focus("etudex", String(i));
  assert.equal(chats.finishedChats, 0);
  assert.equal(alerts.length, 1);
});

test("the mounted inbox filters, marks read, jumps, dismisses and clears against the real API", async (t) => {
  const { build } = await import("vite");
  const { JSDOM } = await import("jsdom");
  const e = await collection(t);
  const app = createApp(e);
  const read = e.sendNotification({ title: "Earlier" });
  e.markNotificationRead(read.id);
  const done = e.sendNotification({ title: "Finished", kind: "done" });
  const note = e.sendNotification({ title: "Read this", noteId: "lesson/2" });
  const result = await build({
    configFile: false, logLevel: "error",
    resolve: { alias: { "@": join(import.meta.dirname, "../web/src") } },
    define: { "process.env.NODE_ENV": '"production"' },
    plugins: [{
      name: "inbox-test",
      resolveId: (id) => id.endsWith("inbox-test") ? "\0inbox-test" : null,
      load: (id) => id === "\0inbox-test" ? `
        import { createElement as h } from "react";
        import { createRoot } from "react-dom/client";
        import { InboxTrigger } from "@/components/notification-center";
        import { NotificationToast } from "@/components/notification-toast";
        import { observeRunning } from "@/lib/notifications";
        import { threads } from "@/lib/workbench-status";
        const root = createRoot(document.querySelector("main"));
        root.render([h(InboxTrigger, {key: "trigger"}), h(NotificationToast, {key: "toast"})]);
        window.complete = (id) => {
          const end = observeRunning(id, "Finished");
          threads.toggle(id);
          end();
        };
        window.unmount = () => root.unmount();
      ` : null,
    }],
    build: { write: false, lib: { entry: "inbox-test", name: "InboxTest", formats: ["iife"], fileName: "inbox" } },
  });
  const built = Array.isArray(result) ? result[0] : result;
  assert.ok("output" in built);
  const entry = built.output.find((chunk) => chunk.type === "chunk");
  assert.ok(entry);
  const { window } = new JSDOM("<main></main>", { url: "https://example.test/", runScripts: "outside-only", pretendToBeVisual: true });
  t.after(() => { window.unmount?.(); window.close(); });
  window.scrollTo = () => {};
  window.HTMLDialogElement.prototype.showModal ??= function () { this.open = true; };
  window.HTMLDialogElement.prototype.close ??= function () { this.open = false; };
  window.__etudeTransport = (path: string, init: RequestInit) => app.request(path, init);
  window.eval(entry.code);
  const find = (selector: string) => window.document.querySelector<HTMLButtonElement>(selector);
  const click = async (selector: string) => {
    await t.waitFor(() => assert.ok(find(selector), selector));
    find(selector)!.click();
  };
  await t.waitFor(() => assert.equal(find("[data-inbox-unread]")?.textContent, "2"));
  await click("[data-inbox-trigger]");
  await t.waitFor(() => assert.ok(find("dialog header button[aria-pressed]")));
  const filter = find("dialog header button[aria-pressed]")!;
  assert.ok(window.document.activeElement === find("[data-notification-center] section[tabindex='-1']"), "inbox sheet focused on open");
  assert.equal(find("dialog")?.getAttribute("aria-labelledby"), "inbox-heading");
  assert.ok(window.document.activeElement?.classList.contains("outline-none"));
  assert.equal(find("dialog select"), null);
  assert.equal(filter.getAttribute("aria-pressed"), "false");
  const actions = window.document.querySelectorAll("dialog header button");
  assert.equal(actions.length, 4);
  for (const action of actions) {
    assert.ok(action.classList.contains("rounded-[6px]"));
    assert.ok(action.classList.contains("focus-visible:outline-2"));
    assert.ok(action.classList.contains("pointer-coarse:size-11"));
  }
  assert.equal(window.document.querySelectorAll("[data-inbox-row]").length, 3);
  filter.focus();
  filter.click();
  await t.waitFor(() => assert.equal(filter.getAttribute("aria-pressed"), "true"));
  assert.ok(window.document.activeElement === filter, "filter button keeps focus");
  assert.equal(window.document.querySelectorAll("[data-inbox-row]").length, 2);
  assert.ok(!find(`[data-inbox-row="${read.id}"]`));
  find(`[data-inbox-row="${done.id}"] [aria-label="Done"]`)!.focus();
  await click(`[data-inbox-row="${done.id}"] [aria-label="Done"]`);
  await t.waitFor(() => assert.equal(find("[data-inbox-unread]")?.textContent, "1"));
  await t.waitFor(() => assert.equal(window.document.querySelectorAll("[data-inbox-row]").length, 1));
  assert.ok(window.document.activeElement === find(`[data-inbox-row="${note.id}"] button`), "next inbox row button focused");
  filter.click();
  await t.waitFor(() => assert.equal(filter.getAttribute("aria-pressed"), "false"));
  assert.ok(find(`[data-inbox-row="${done.id}"]`));
  assert.ok(!find(`[data-inbox-row="${done.id}"] [aria-label="Done"]`));
  await click(`[data-inbox-row="${done.id}"] [aria-label="Dismiss"]`);
  await t.waitFor(() => assert.equal(e.listNotifications().length, 2));
  filter.click();
  await t.waitFor(() => assert.equal(window.document.querySelectorAll("[data-inbox-row]").length, 1));
  await click(`[data-inbox-row="${note.id}"] button`);
  await t.waitFor(() => assert.equal(e.unreadNotificationCount(), 0));
  assert.equal(window.location.search, "?id=lesson%2F2");
  const chat = agentFor(e).createConversation();
  window.complete(chat.id);
  await t.waitFor(() => assert.equal(e.listNotifications()[0].chatId, chat.id));
  assert.equal(e.listNotifications()[0].kind, "done");
  await click("[data-notification-toast] button");
  await t.waitFor(() => assert.equal(window.location.pathname, "/agents"));
  await click("[data-inbox-trigger]");
  await click('[aria-label="Dismiss"]');
  await t.waitFor(() => assert.equal(e.listNotifications().length, 2));
  await click('[aria-label="Clear all"]');
  await t.waitFor(() => assert.match(find("dialog")?.textContent ?? "", /all caught up/));
  assert.deepEqual(e.listNotifications(), []);
  find("dialog")!.dispatchEvent(new window.Event("cancel"));
  await t.waitFor(() => assert.ok(!find("dialog")));
  await click("[data-inbox-trigger]");
  await click("dialog");
  await t.waitFor(() => assert.equal(find("[data-inbox-trigger]")?.getAttribute("aria-expanded"), "false"));
  assert.ok(!find("dialog"));
});
