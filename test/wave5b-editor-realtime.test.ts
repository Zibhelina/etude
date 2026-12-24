import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { badgeNumber, ChatCompletions } from "../web/src/lib/workbench-status.ts";

type List = { conversations: { id: string; title: string }[]; running: string[]; background?: string[] };
type Client = {
  agentApi: { list(): Promise<List> };
  threads: ChatCompletions;
  observeRunning(id: string, title: string): () => void;
  completeReply(id: string): void;
  observeBackgroundChats(list: List): void;
  listenToInbox(show: (n: { id: string }) => void): () => void;
  subscribeView(sub: { getAfter(): null; onInit(): void; onCommands(): void }): () => void;
};

const build = await rolldown({
  input: "client",
  plugins: [{
    name: "client",
    resolveId(id) { if (id === "client") return "\0client"; },
    load(id) {
      if (id === "\0client") return ["notifications", "agent", "workbench-status", "realtime"]
        .map(name => `export * from "@/lib/${name}";`).join("\n");
    },
  }],
  resolve: { alias: { "@": fileURLToPath(new URL("../web/src", import.meta.url)) } },
  external: id => id === "sonner" || id === "react"
    || /^(?:\.\.?\/|@\/lib\/)(?:agent-dock|agent-events|device|i18n|router|home|kanban-template)$/.test(id),
});
const { output } = await build.generate({ format: "cjs", codeSplitting: false });
await build.close();

const settle = () => new Promise<void>(resolve => setImmediate(resolve));
const active = { conversations: [{ id: "a", title: "A" }], running: ["a"] };
const idle = { ...active, running: [] };

function fixture(t: TestContext) {
  t.mock.timers.enable({ apis: ["setTimeout", "setInterval"] });
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout, setInterval, clearInterval });
  const document = Object.assign(new EventTarget(), { visibilityState: "visible", hidden: false });
  const sockets: Socket[] = [];
  class Socket extends EventTarget {
    static OPEN = 1;
    static CONNECTING = 0;
    readyState = 0;
    onopen?: () => void;
    onclose?: () => void;
    constructor(url: string) {
      super();
      assert.equal(String(url), "wss://example.test/api/ws");
      sockets.push(this);
    }
    send() {}
    open() {
      this.readyState = 1;
      this.dispatchEvent(new Event("open"));
      this.onopen?.();
    }
    message(msg: object) {
      this.dispatchEvent(new MessageEvent("message", { data: JSON.stringify(msg) }));
    }
    close() {
      this.readyState = 3;
      this.dispatchEvent(new Event("close"));
      this.onclose?.();
    }
  }
  const lists: ReturnType<typeof Promise.withResolvers<Response>>[] = [];
  let fetches = 0;
  const fetch = async (path: string) => {
    if (path === "/api/agent/conversations") {
      const request = Promise.withResolvers<Response>();
      lists.push(request);
      return request.promise;
    }
    assert.match(path, /^\/api\/notifications/);
    fetches++;
    return Response.json({ notifications: [], unread: 0 });
  };
  const client = {} as Client;
  Function("exports", "require", "window", "document", "location", "fetch", "WebSocket", "localStorage", output[0].code)(
    client, () => ({ t: String, withBase: String }), window, document, new URL("https://example.test/"), fetch, Socket, { getItem: () => null },
  );
  const shown: string[] = [];
  const off = client.listenToInbox(n => shown.push(n.id));
  t.after(() => window.dispatchEvent(new Event("pagehide")));
  const visibility = (hidden: boolean) => {
    document.hidden = hidden;
    document.visibilityState = hidden ? "hidden" : "visible";
    document.dispatchEvent(new Event("visibilitychange"));
  };
  return { client, sockets, off, visibility, shown, lists, window, fetches: () => fetches };
}

test("Inbox multiplexes with view, batches frames, sleeps on disconnect and cleans up", async t => {
  const { client, sockets, visibility, off, shown, fetches } = fixture(t);
  let views = 0;
  const unsubscribe = client.subscribeView({ getAfter: () => null, onInit: () => views++, onCommands() {} });
  assert.equal(sockets.length, 1);
  const socket = sockets[0];
  socket.open();
  socket.message({ type: "view.init", seq: 0 });
  await settle();
  assert.equal(views, 1);
  assert.equal(fetches(), 1);
  for (const id of ["a", "b", "b"]) {
    socket.message({ type: "notification", notification: { id, readAt: null } });
    await settle();
    socket.message({ type: "notifications.changed" });
  }
  t.mock.timers.tick(250);
  await settle();
  assert.deepEqual(shown, ["a", "b"]);
  assert.equal(fetches(), 2);
  visibility(true);
  socket.close();
  t.mock.timers.tick(60_000);
  assert.equal(sockets.length, 1);
  visibility(false);
  assert.equal(sockets.length, 2);
  sockets[1].open();
  t.mock.timers.tick(250);
  await settle();
  assert.equal(fetches(), 3);
  sockets[1].message({ type: "notifications.changed" });
  off();
  sockets[1].message({ type: "view.init", seq: 1 });
  sockets[1].message({ type: "notification", notification: { id: "late", readAt: null } });
  t.mock.timers.tick(250);
  assert.equal(views, 2);
  assert.deepEqual(shown, ["a", "b"]);
  assert.equal(fetches(), 3);
  unsubscribe();
  assert.equal(sockets[1].readyState, 3);
  t.mock.timers.tick(60_000);
  assert.equal(sockets.length, 2);
});

test("Inbox alone resumes after page restoration without reconnecting after disposal", async t => {
  const { sockets, window, off, fetches } = fixture(t);
  sockets[0].open();
  await settle();
  window.dispatchEvent(new Event("pagehide"));
  window.dispatchEvent(Object.assign(new Event("pageshow"), { persisted: true }));
  sockets[1].open();
  t.mock.timers.tick(250);
  await settle();
  assert.equal(fetches(), 2);
  sockets[1].close();
  off();
  t.mock.timers.tick(60_000);
  assert.equal(sockets.length, 2);
});

test("a focus change during list confirmation invalidates that confirmation too", async t => {
  const { client, lists, off } = fixture(t);
  client.threads.start("a", "A");
  client.completeReply("a");
  client.observeBackgroundChats(active);
  assert.equal(lists.length, 1);
  client.threads.focus("pane", "a");
  lists[0].resolve(Response.json(active));
  await settle();
  assert.equal(client.threads.busyChats, 0);
  assert.equal(client.threads.finishedChats, 0);
  off();
});

test("a deferred sidebar list cannot restart a viewed completion or duplicate its badge", async t => {
  const { client, lists, off } = fixture(t);
  const { threads } = client;
  const detach = client.observeRunning("a", "A");
  const stale = client.agentApi.list().then(client.observeBackgroundChats);
  client.completeReply("a");
  detach();
  assert.equal(threads.finishedChats, 1);
  threads.focus("pane", "a");
  threads.focus("pane", null);
  lists[0].resolve(Response.json(active));
  await stale;
  assert.equal(threads.busyChats, 0);
  assert.equal(threads.finishedChats, 0);
  lists[1]?.resolve(Response.json(idle));
  await settle();
  assert.equal(threads.finishedChats, 0);
  const fresh = client.agentApi.list().then(client.observeBackgroundChats);
  lists.at(-1)!.resolve(Response.json(active));
  await fresh;
  await settle();
  assert.equal(threads.busyChats, 1);
  lists.at(-1)!.resolve(Response.json(idle));
  await settle();
  assert.equal(threads.finishedChats, 1);
  off();
});

test("10,000 completions retain the newest 200 and a full list prunes only deleted finished IDs", async t => {
  const { client, lists, off } = fixture(t);
  const { threads } = client;
  threads.start("live", "Live");
  threads.toggle("live");
  for (let i = 0; i < 10_000; i++) {
    threads.start(String(i), "Chat");
    threads.finish(String(i), () => assert.fail());
  }
  assert.equal(threads.finishedChats, 200);
  assert.equal(badgeNumber(threads.finishedChats), "9+");
  threads.focus("pane", "0");
  assert.equal(threads.finishedChats, 200);
  threads.focus("pane", "9999");
  assert.equal(threads.finishedChats, 199);
  const remaining = { conversations: [{ id: "9998", title: "Kept" }], running: [] };
  client.observeBackgroundChats(remaining);
  lists.at(-1)?.resolve(Response.json(remaining));
  await settle();
  assert.equal(threads.finishedChats, 1);
  assert.ok(threads.isRunning("live"));
  assert.ok(threads.wantsNotification("live"));
  threads.forget("9998");
  assert.equal(threads.finishedChats, 0);
  threads.reset();
  assert.equal(threads.busyChats, 0);
  assert.ok(!threads.wantsNotification("live"));
  off();
});
