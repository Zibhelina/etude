import assert from "node:assert/strict";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { rolldown } from "rolldown";
import { createTranslator, type MessageCatalog } from "../src/i18n/index.ts";
import pt from "../i18n/locales/pt-BR.json" with { type: "json" };
import { lectureBlocks } from "../src/core/lecture.ts";
import type { ChatCompletions } from "../web/src/lib/workbench-status.ts";

type Alert = { id: string; readAt: null };
type Client = {
  api: { notifications: { read(id: string): Promise<unknown>; readAll(): Promise<unknown>; dismiss(id: string): Promise<unknown>; clear(): Promise<unknown> } };
  updateInbox(action: () => Promise<unknown>): Promise<void>;
  listenToInbox(show: (n: Alert) => void): () => void;
  agentApi: { list(): Promise<unknown> };
  threads: ChatCompletions;
  observeRunning(id: string, title: string): () => void;
  generateLecture(transcript: string, options: object, callbacks: object): Promise<void>;
};

const bundle = await rolldown({
  input: "client",
  plugins: [{
    name: "inbox-lecture",
    resolveId(id) { if (id === "client") return "\0client"; },
    load(id) {
      if (id === "\0client") return ["notifications", "agent", "api", "workbench-status", "lecture-capture"]
        .map(name => `export * from "@/lib/${name}";`).join("\n");
    },
  }],
  resolve: { alias: { "@": fileURLToPath(new URL("../web/src", import.meta.url)) } },
  external: id => ["sonner", "react", "./agent-dock", "./agent-events", "./device", "./i18n", "@/lib/i18n", "./router",
    "./home", "./kanban-template", "./realtime", "./voice-dictation"].includes(id),
});
const { output } = await bundle.generate({ format: "cjs", codeSplitting: false });
await bundle.close();

const settle = () => new Promise<void>(resolve => setImmediate(resolve));
function fixture(t: TestContext, connected = true) {
  t.mock.timers.enable({ apis: ["setTimeout"] });
  const window = Object.assign(new EventTarget(), { setTimeout, clearTimeout });
  const document = Object.assign(new EventTarget(), { hidden: false });
  const client = {} as Client;
  const lists: PromiseWithResolvers<Response>[] = [];
  const sent: string[] = [], shown: string[] = [];
  let gets = 0;
  let invalidate: (item?: Alert) => void = () => assert.fail();
  const mutation = Promise.withResolvers<Response>();
  const lecture: Response[] = [];
  const inbox: Promise<Response>[] = [];
  const fetch = async (path: string, init: RequestInit) => {
    if (path === "/api/agent/lecture") return lecture.shift()!;
    if (path === "/api/agent/conversations") {
      const request = Promise.withResolvers<Response>();
      lists.push(request);
      return request.promise;
    }
    assert.match(path, /^\/api\/notifications/);
    if (init.method === "GET") {
      gets++;
      return inbox.shift() ?? Response.json({ notifications: [], unread: 0 });
    }
    if (path === "/api/notifications") {
      sent.push(JSON.parse(String(init.body)).chatId);
      return Response.json({ notification: { id: "done", readAt: null } });
    }
    return mutation.promise;
  };
  const deps = {
    t: createTranslator({ locale: "pt-BR", catalog: pt as MessageCatalog }), withBase: String,
    isRealtimeConnected: () => connected, onRealtimeState: () => () => {},
    subscribeNotifications(fn: typeof invalidate) { invalidate = fn; return () => {}; },
  };
  Function("exports", "require", "window", "document", "location", "fetch", "localStorage", output[0].code)(
    client, () => deps, window, document, new URL("https://example.test/"), fetch, { getItem: () => null },
  );
  const off = client.listenToInbox(n => shown.push(n.id));
  t.after(off);
  return { client, lists, sent, shown, invalidate, mutation, lecture, inbox, off, gets: () => gets };
}

for (const action of ["read", "readAll", "dismiss", "clear"] as const) {
  for (const early of [true, false]) test(`${action} coalesces an echo ${early ? "before" : "after"} the HTTP response`, async t => {
    const { client, gets, mutation, invalidate, shown } = fixture(t);
    await settle();
    assert.equal(gets(), 1);
    const updated = client.updateInbox(() => client.api.notifications[action]("n"));
    if (early) {
      invalidate();
      t.mock.timers.tick(250);
      await settle();
    }
    mutation.resolve(Response.json({ ok: true, unread: 0 }));
    await settle();
    if (!early) invalidate();
    t.mock.timers.tick(250);
    await updated;
    await settle();
    assert.equal(gets(), 2);
    invalidate({ id: "external", readAt: null });
    t.mock.timers.tick(250);
    await settle();
    assert.deepEqual(shown, ["external"]);
    assert.equal(gets(), 3);
    invalidate();
    t.mock.timers.tick(250);
    await settle();
    assert.equal(gets(), 4);
  });
}

test("a disconnected mutation still refreshes without an echo", async t => {
  const { client, gets, mutation } = fixture(t, false);
  await settle();
  const updated = client.updateInbox(client.api.notifications.clear);
  mutation.resolve(Response.json({ ok: true, unread: 0 }));
  await settle();
  t.mock.timers.tick(250);
  await updated;
  assert.equal(gets(), 2);
});

test("a new notification during a mutation refresh gets its own authoritative read", async t => {
  const { client, gets, mutation, inbox, shown, invalidate } = fixture(t);
  await settle();
  const read = Promise.withResolvers<Response>();
  inbox.push(read.promise);
  const updated = client.updateInbox(client.api.notifications.readAll);
  mutation.resolve(Response.json({ ok: true, unread: 0 }));
  await settle();
  invalidate();
  t.mock.timers.tick(250);
  assert.equal(gets(), 2);
  invalidate({ id: "new", readAt: null });
  t.mock.timers.tick(250);
  assert.equal(gets(), 2);
  read.resolve(Response.json({ notifications: [], unread: 0 }));
  await updated;
  await settle();
  assert.equal(gets(), 3);
  assert.deepEqual(shown, ["new"]);
});

test("disposal cancels a pending mutation refresh and its socket echo", async t => {
  const { client, gets, mutation, off, invalidate } = fixture(t);
  await settle();
  const updated = client.updateInbox(client.api.notifications.clear);
  invalidate();
  off();
  mutation.resolve(Response.json({ ok: true, unread: 0 }));
  await updated;
  t.mock.timers.tick(250);
  assert.equal(gets(), 1);
});

const idle = { conversations: [{ id: "chat", title: "Chat" }], running: [] };
const missing = { conversations: [], running: [] };
for (const kind of ["running", "background"]) for (const stale of [idle, missing]) {
  test(`a shared pre-detach ${stale === idle ? "idle" : "missing"} snapshot cannot finish a ${kind} chat`, async t => {
    const { client, lists, sent } = fixture(t);
    const { threads } = client;
    const old = client.agentApi.list();
    const detach = client.observeRunning("chat", "Chat");
    threads.toggle("chat");
    detach();
    await settle();
    assert.equal(lists.length, 1);
    lists[0].resolve(Response.json(stale));
    await old;
    await settle();
    const assertBusy = () => {
      assert.deepEqual(sent, []);
      assert.equal(threads.finishedChats, 0);
      assert.ok(threads.isRunning("chat"));
      assert.ok(threads.wantsNotification("chat"));
    };
    assertBusy();
    assert.equal(lists.length, 2);
    lists[1].resolve(Response.json({ ...idle, [kind]: ["chat"] }));
    await settle();
    assertBusy();
    t.mock.timers.tick(4000);
    lists[2].resolve(Response.json(stale));
    await settle();
    assert.equal(threads.busyChats, 0);
    assert.equal(threads.wantsNotification("chat"), false);
    assert.deepEqual(sent, stale === idle ? ["chat"] : []);
    assert.equal(threads.finishedChats, stale === idle ? 1 : 0);
  });
}

test("a sidebar request begun after turn start but before detach still needs confirmation", async t => {
  const { client, lists, sent } = fixture(t);
  const detach = client.observeRunning("chat", "Chat");
  client.threads.toggle("chat");
  const old = client.agentApi.list();
  detach();
  await settle();
  lists[0].resolve(Response.json(idle));
  await old;
  await settle();
  assert.deepEqual(sent, []);
  assert.equal(lists.length, 2);
  lists[1].resolve(Response.json(idle));
  await settle();
  assert.deepEqual(sent, ["chat"]);
});

test("a new detach does not invalidate a sibling chat's fresh confirmation", async t => {
  const { client, lists, sent } = fixture(t);
  const detach = client.observeRunning("chat", "Chat");
  client.threads.toggle("chat");
  detach();
  await settle();
  client.observeRunning("other", "Other")();
  lists[0].resolve(Response.json(idle));
  await settle();
  assert.deepEqual(sent, ["chat"]);
  assert.ok(client.threads.isRunning("other"));
  lists[1].resolve(Response.json(idle));
  await settle();
  assert.equal(client.threads.busyChats, 0);
});

test("enabling notify during a detached check requires fresh confirmation", async t => {
  const { client, lists, sent } = fixture(t);
  client.observeRunning("chat", "Chat")();
  await settle();
  client.threads.toggle("chat");
  lists[0].resolve(Response.json(idle));
  await settle();
  assert.deepEqual(sent, []);
  assert.ok(client.threads.wantsNotification("chat"));
  lists[1].resolve(Response.json(idle));
  await settle();
  assert.deepEqual(sent, ["chat"]);
});

test("a remount confirms a pending turn again before clearing its notification", async t => {
  const { client, lists, sent, off } = fixture(t);
  client.observeRunning("chat", "Chat")();
  await settle();
  off();
  client.threads.toggle("chat");
  const stop = client.listenToInbox(() => {});
  t.after(stop);
  lists[0].resolve(Response.json(missing));
  await settle();
  assert.ok(client.threads.wantsNotification("chat"));
  lists[1].resolve(Response.json(idle));
  await settle();
  assert.deepEqual(sent, ["chat"]);
});

test("lecture capture translates warnings, unreadable replies and only generated diagram labels in pt-BR", async t => {
  const { client, lecture } = fixture(t);
  const options = { summary: true, visuals: true, transcript: false };
  const warnings: string[] = [], embeds: string[] = [];
  const generate = () => client.generateLecture("test", options, {
    warning: (message: string) => warnings.push(message),
    async append(blocks: { type: string; attrs: { html: string } }[]) {
      for (const b of blocks) if (b.type === "htmlEmbed") embeds.push(b.attrs.html);
    },
  });
  const sections = ["Topics", "Lecture outline"].map(heading => ({ heading, points: ["Text"] }));
  for (const reply of [{}, { sections, visual: { kind: "invalid" } }, { sections },
    { sections, visual: { kind: "tree", title: "Lecture outline", root: { label: "Topics", children: [{ label: "A" }] } } }]) {
    lecture.push(Response.json(lectureBlocks(JSON.stringify(reply), options)));
    await generate();
  }
  assert.deepEqual(warnings, ["O modelo não gerou anotações úteis para a aula.", "O modelo não sugeriu um diagrama para esta aula.", "Um diagrama inválido do Etudim foi ignorado."]);
  assert.match(embeds[0], /<title>Esquema da aula<\/title>/);
  assert.match(embeds[0], /"title":"Esquema da aula"/);
  assert.match(embeds[0], /"root":\{"label":"Tópicos","children":\[\{"label":"Topics"\},\{"label":"Lecture outline"\}/);
  assert.match(embeds[1], /"title":"Lecture outline"/);
  assert.match(embeds[1], /"root":\{"label":"Topics"/);
  lecture.push(Response.json({ blocks: [], warnings: ["Changed wording"], warningCodes: ["invalidDiagram"] }));
  await generate();
  assert.equal(warnings.at(-1), "Um diagrama inválido do Etudim foi ignorado.");
  lecture.push(Response.json({ blocks: [], warnings: ["No diagram was suggested for this lecture."] }));
  await generate();
  assert.equal(warnings.at(-1), "O modelo não sugeriu um diagrama para esta aula.");
  lecture.push(Response.json({ code: "lecture_unreadable", error: "Unreadable" }, { status: 502 }));
  await assert.rejects(generate(), /Não foi possível ler as anotações da aula.*JSON/);
});
