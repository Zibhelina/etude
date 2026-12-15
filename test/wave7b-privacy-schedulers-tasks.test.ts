import assert from "node:assert/strict";
import { appendFileSync, mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { setImmediate } from "node:timers/promises";
import { JSDOM } from "jsdom";
import { act, createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rolldown } from "rolldown";
import type { AgentTasks } from "../src/core/agent-tasks.ts";
import type * as agy from "../src/core/agy-tasks.ts";
import type * as claude from "../src/core/claude-tasks.ts";
import { Etude } from "../src/core/engine.ts";
import { createApp } from "../src/server/app.ts";

const require = createRequire(import.meta.url);

// Expose private renderers and retained state only in the test bundle.
async function bundle(path: string, expose = "") {
  const url = new URL("../" + path, import.meta.url);
  const build = await rolldown({
    input: fileURLToPath(url),
    external: (_id, importer) => !!importer,
    transform: { define: { "import.meta.url": JSON.stringify(url.href) } },
    plugins: [{ name: "inspect", transform: code => code + expose }],
  });
  try {
    const { output } = await build.generate({ format: "cjs", dynamicImportInCjs: false });
    return output[0].code;
  } finally {
    await build.close();
  }
}

function scratch(t: TestContext) {
  const dir = mkdtempSync(join(tmpdir(), "etude-wave7b-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const id = "legacy-scheduler";
const bad = { text: "bad" };
const legacy = {
  id, name: bad, description: bad, author: bad, version: bad, schedule: "return { due: ctx.now }",
  stats: { groupBy: "level", label: bad }, settings: [{ label: bad, help: bad, options: [bad] }],
  options: [
    { name: "caption", kind: "text", default: bad, label: bad, description: bad, help: bad, options: [bad] },
    { name: "count", kind: "number", default: 2, suffix: bad, min: bad },
    { name: "visible", kind: "boolean", default: true },
    { name: "mode", kind: "text", default: "fast", label: "Mode" },
    null, { name: bad, kind: "text" },
  ],
};

async function collection(t: TestContext) {
  const home = mkdtempSync(join(tmpdir(), "etude-legacy-"));
  const e = await Etude.open(":memory:", { home });
  t.after(() => {
    e.close();
    rmSync(home, { recursive: true, force: true });
  });
  e.db.run("INSERT INTO schedulers(id, def, builtin, updated) VALUES (?, ?, 0, ?)", id, JSON.stringify(legacy), "1");
  e.upsertItem({ id: "example", deck: "Demo", type: "basic", fields: { front: "A", back: "B" } });
  e.updateDeck("Demo", { config: { scheduler: id } });
  return e;
}

test("legacy scheduler reads preserve valid settings without changing the row or relaxing imports", async t => {
  const e = await collection(t);
  const app = createApp(e);
  const expected = [
    { name: "caption", kind: "text" }, { name: "count", kind: "number", default: 2 },
    { name: "visible", kind: "boolean", default: true }, { name: "mode", kind: "text", default: "fast", label: "Mode" },
  ];
  for (const route of ["/api/schedulers", "/api/schedulers/" + id]) {
    const data = await (await app.request(route)).json();
    const def = Array.isArray(data) ? data.find(row => row.id === id) : data;
    assert.equal(def.name, id);
    assert.equal(def.description ?? "", "");
    assert.deepEqual(def.stats, { groupBy: "level" });
    assert.deepEqual(def.options, expected);
    assert.doesNotMatch(JSON.stringify(def), /"bad"/);
  }
  assert.equal(e.scheduler(id).schedule, legacy.schedule);
  assert.equal((await app.request("/api/schedulers/" + id, {
    method: "PUT", headers: { "content-type": "application/json" }, body: JSON.stringify(legacy),
  })).status, 400);
  assert.equal(e.db.get("SELECT def FROM schedulers WHERE id=?", id)?.def, JSON.stringify(legacy));
  for (const name of ["  ", null, undefined, 42]) {
    e.db.run("UPDATE schedulers SET def=?, updated=updated || 'x' WHERE id=?", JSON.stringify({
      ...legacy, name, id: bad, options: bad, stats: { groupBy: bad },
    }), id);
    assert.equal(e.scheduler(id).name, id);
    assert.equal(e.scheduler(id).id, id);
    assert.equal(e.scheduler(id).stats, undefined);
    assert.deepEqual(e.listSchedulers().find(row => row.id === id)?.options, []);
  }
});

type Component = ComponentType<Record<string, unknown>>;
async function ui(path: string, api = {}, expose = "") {
  const code = await bundle("web/src/" + path + ".tsx", expose);
  const children = (props: { children?: ReactNode }) => props.children;
  const shell: Record<string, unknown> = {
    api, peekSettings: () => ({}), useReportTypeLabel: () => String, t: String, fmtNumber: String,
    fmtPercent: String, fmtList: String, fmtFixed: String, fmtDateTime: String,
    useI18n: () => ({ t: String, locale: "en", fmtNumber: String, fmtPercent: String }),
    cn: () => "", useRetainedValue: (v: unknown) => v, clearPending() {}, fieldDefaults: () => ({}),
    exportShape: (v: unknown) => v, builtinTypeName: () => "Basic",
    Tabs: children, TabsContent: (props: { value: string; children: ReactNode }) => props.value === "info" && props.children,
    Select: children, SelectContent: children, SelectItem: children,
  };
  const mod = {} as { Eyebrow: Component; cardEyebrow(card: object, opts: object): object[]; Schedulers: Component; DeckOptions: Component; TypeEditor: Component };
  new Function("exports", "require", code)(mod, (key: string) => {
    if (key.startsWith("react") || key === "lucide-react") return require(key);
    return new Proxy(shell, { get: (obj, prop) => typeof prop === "string" ? obj[prop] ?? (() => null) : undefined });
  });
  return mod;
}

for (const page of ["Study", "Watch"]) test(page + " renders the stored scheduler in the card eyebrow", async t => {
  const e = await collection(t);
  const { Eyebrow, cardEyebrow } = await ui("components/study-shell");
  const study = e.next({ deck: "Demo" }).card!;
  const card = page === "Study" ? study : e.watchCard(study.cardId).card;
  const items = cardEyebrow(card, page === "Watch" ? { variant: false } : {});
  assert.match(renderToStaticMarkup(createElement(Eyebrow, { items })), />legacy-scheduler</);
});

test("Stats renders the legacy scheduler list", async t => {
  const e = await collection(t);
  const { Schedulers } = await ui("pages/stats", {}, "\nexport { Schedulers };");
  assert.match(renderToStaticMarkup(createElement(Schedulers, { list: e.stats({}).schedulers })), />legacy-scheduler</);
});

for (const page of ["DeckOptions", "TypeEditor"] as const) test(page + " renders the legacy scheduler choice", async t => {
  const e = await collection(t);
  const { window } = new JSDOM("<main/>", { url: "https://example.test/" });
  const globals = { window, document: window.document, MutationObserver: window.MutationObserver, IS_REACT_ACT_ENVIRONMENT: true };
  const previous = new Map(Object.keys(globals).map(key => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  Object.assign(globalThis, globals);
  t.after(() => {
    window.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });
  const { createRoot } = await import("react-dom/client");
  const main = window.document.querySelector("main")!;
  const root = createRoot(main);
  const api = {
    schedulers: async () => e.listSchedulers(), deckFaces: async () => [], settings: async () => ({}),
    types: async () => [], type: async () => e.type("basic"), search: async () => ({ rows: [] }),
    typeLeftover: async () => null, typePrefs: async () => null,
  };
  const deck = { ...e.deck("Demo"), typeSchedulers: [] };
  const isDeck = page === "DeckOptions";
  const components = await ui(isDeck ? "components/deck-options" : "components/type-editor/editor", api);
  try {
    await act(async () => root.render(createElement(components[page], isDeck
      ? { deck, decks: [deck], presets: [], onChanged() {}, renderInstructions: () => null }
      : { id: "basic" })));
    assert.match(main.textContent, /legacy-scheduler/);
    assert.doesNotMatch(main.textContent, /\[object Object\]/);
  } finally {
    await act(() => root.unmount());
  }
});

for (const [failed, trigger] of [["hermes", "list"], ["claude", "get"], ["agy", "poll"]] as const) {
  test(`ordinary ${trigger} retries only the failed ${failed} store after cooldown`, async () => {
    const code = await bundle("src/core/agent-tasks.ts");
    const calls = new Map<string, number>();
    let now = 100;
    let tick: (() => void) | undefined;
    const task = { id: "job", name: "task", title: "Example", startedAt: now };
    const failures = trigger === "poll" ? 2 : 1;
    const load = (path: string) => {
      if (path === "./acp-agents.ts") return { acpAvailable: () => true };
      const key = path.replace(/^\.\//, "").replace(/-tasks\.ts$/, "");
      const count = (calls.get(key) ?? 0) + 1;
      calls.set(key, count);
      if (key === failed && count <= failures) throw new Error("temporarily unavailable");
      const match = () => key === failed;
      return {
        isHermesAgent: match, isClaudeAgent: match, isAntigravityAgent: match,
        hermesProfileDir: () => "", hermesBackgroundSessions: () => ({}), hermesHasBackgroundTask: () => true,
        agyAppDataDir: () => "", agyBackgroundSnapshot: () => ({}),
        hermesBackgroundTasks: () => [task], claudeBackgroundTasks: () => [task], agyBackgroundTasks: () => [task],
      };
    };
    const mod = {} as { AgentTasks: typeof AgentTasks };
    new Function("exports", "require", "setInterval", "clearInterval", code)(mod, load,
      (fn: () => void) => { tick = fn; return {}; }, () => { tick = undefined; });
    const row = { id: "chat", acp_agent: failed, acp_session: "session", cwd: null };
    const tasks = new mod.AgentTasks({
      store: { session: () => row, linkedSessions: () => [row], sessionConversations: () => [] },
      pool: () => ({ sessionOpened: () => 1, backgroundTasks: () => [] }),
      agentDefs: () => [{ id: failed, name: "Example", command: "sample", args: [] }],
    }, () => now);
    try {
      await setImmediate();
      const seen: string[][] = [];
      if (trigger === "poll") tasks.followTasks("chat", list => seen.push(list.map(x => x.id)));
      const read = () => trigger === "poll" ? tick!() : trigger === "list" ? tasks.backgroundConversationIds() : tasks.backgroundTasks("chat");
      for (let attempt = 1; attempt <= failures; attempt++) {
        now += 2499;
        read();
        await setImmediate();
        assert.equal(calls.get(failed), attempt);
        now++;
        for (let i = 0; i < 100; i++) read();
        await setImmediate();
      }
      if (trigger === "poll") assert.deepEqual(seen, [[], ["job"]]);
      assert.deepEqual(tasks.backgroundTasks("chat"), [task]);
      assert.deepEqual(tasks.backgroundConversationIds(), ["chat"]);
      now += 5000;
      read();
      await setImmediate();
      for (const key of ["hermes", "claude", "agy"]) assert.equal(calls.get(key), key === failed ? failures + 1 : 1);
    } finally {
      tasks.close();
      assert.equal(tick, undefined);
    }
  });
}

type Retained = { open: Map<string, unknown>; openSubagents: Map<string, unknown>; subagentMeta: Map<string, unknown>; bySender: Map<string, unknown>; anySender: Set<string> };

async function transcript<T>(name: string, file: string) {
  mkdirSync(dirname(file), { recursive: true });
  const code = await bundle("src/core/" + name + "-tasks.ts", "\nexport { files };");
  const mod = {} as T & { files: Map<string, Retained> };
  new Function("exports", "require", code)(mod, createRequire(new URL("../src/core/agent-tasks.ts", import.meta.url)));
  return { mod, state: () => mod.files.get(file)! };
}

const line = (value: object) => JSON.stringify(value) + "\n";
const many = (count: number, record: (i: number) => string) => Array.from({ length: count }, (_, i) => record(i)).join("");

test("Claude deletes expired monitors, prunes past sessions and replays an explicitly earlier session", async t => {
  const home = scratch(t);
  const def = { id: "cc", command: "claude-agent-acp", name: "Example", args: [], env: { CLAUDE_CONFIG_DIR: home } };
  const file = join(home, "projects", "test", "session.jsonl");
  const { mod, state } = await transcript<typeof claude>("claude", file);
  const read = (since: number, now: number) => mod.claudeBackgroundTasks(def, "session", home, since, now).map(task => task.id);
  const start = (name: string, at: number, toolUseResult: object) =>
    line({ type: "assistant", message: { content: [{ type: "tool_use", id: "call", name }] } }) +
    line({ type: "user", timestamp: new Date(at).toISOString(), toolUseResult, message: { content: [{ type: "tool_result", tool_use_id: "call" }] } });
  writeFileSync(file, many(5000, i => start("Bash", 1000, { backgroundTaskId: "old" + i })) +
    many(32000, i => start("Monitor", 3000, { taskId: "expired" + i, timeoutMs: 1000 })) +
    start("Agent", 3000, { isAsync: true, agentId: "active" }) +
    start("Monitor", 3001, { taskId: "persistent", timeoutMs: 1, persistent: true }));
  assert.equal(read(0, 3500).length, 37002);
  assert.equal(read(0, 4000).length, 5002);
  assert.equal(state().open.size, 5002);
  assert.equal(read(0, 3500).length, 5002);
  assert.deepEqual(read(3000, 4000), ["active", "persistent"]);
  assert.equal(state().open.size, 2);
  assert.deepEqual(read(3000, 3500), ["active", "persistent"]);
  assert.equal(read(0, 4000).length, 5002);
  assert.deepEqual(read(5000, 5000), []);
  assert.equal(state().open.size, 0);
});

async function agySession(t: TestContext) {
  const home = scratch(t);
  const def = { id: "agy", command: "agy", name: "Example", args: ["--app-data-dir", home] };
  const file = join(home, "brain", "session", ".system_generated", "logs", "transcript.jsonl");
  const { mod, state } = await transcript<typeof agy>("agy", file);
  const read = (since = 0) => mod.agyBackgroundTasks(def, "session", since, 10000);
  return { file, home, read, state };
}
const planner = (name: string, args: object) => line({ type: "PLANNER_RESPONSE", tool_calls: [{ name, args }] });
const launch = (id: string, at: number) => line({ type: "GENERIC", created_at: at, status: "RUNNING", content: "Tool is running as a background task with task id: " + id });
const child = (id: string, at: number) => planner("invoke_subagent", { Role: "Role " + id }) +
  line({ type: "GENERIC", created_at: at, content: "Created the following subagent: " + JSON.stringify({ conversationId: id }) });

for (const hasDb of [true, false]) test(`Antigravity prunes previous sessions and timer indexes (summary DB ${hasDb ? "available" : "missing"})`, async t => {
  const { file, home, read, state } = await agySession(t);
  if (hasDb) {
    const db = new DatabaseSync(join(home, "conversation_summaries.db"));
    try {
      db.exec(`
        CREATE TABLE conversation_summaries (conversation_id, parent_conversation_id, agent_name, title, last_modified_time, killed, status, not_fully_idle);
        INSERT INTO conversation_summaries VALUES ('child0', 'session', '', 'Summary', 9000, 0, 'CASCADE_RUN_STATUS_RUNNING', 0);
      `);
    } finally {
      db.close();
    }
  }
  writeFileSync(file, many(5000, i => launch("old" + i, 1000) + child("child" + i, 1000)) +
    planner("schedule", { TimerCondition: "any" }) + launch("any", 1000) +
    planner("schedule", { TimerCondition: "old0" }) + launch("timer", 1000) +
    launch("current", 9000) + child("new", 9000));
  assert.equal(read().length, hasDb ? 5005 : 10004);
  const current = read(9850);
  assert.deepEqual(current.map(x => x.id), hasDb ? ["child0", "current", "new"] : ["current", "new"]);
  if (hasDb) assert.equal(current[0].title, "Role child0");
  assert.equal(state().open.size, 1);
  assert.equal(state().bySender.size + state().anySender.size, 0);
  assert.equal(state().openSubagents.size, hasDb ? 2 : 1);
  assert.equal(state().subagentMeta.size, hasDb ? 258 : 257);
  assert.ok(read().some(task => task.id === "old0"));
  assert.deepEqual(read(11000), []);
  assert.equal(state().open.size + state().openSubagents.size, 0);
  assert.ok(state().subagentMeta.size <= 256);
});

test("Antigravity notices equal-length transcript replacement and drops pending tool calls", async t => {
  const { file, read, state } = await agySession(t);
  const old = Buffer.concat([Buffer.from(launch("old", 1000) + planner("schedule", { TimerCondition: "any" }) + "partial"), Buffer.from([0xc3])]);
  writeFileSync(file, old);
  assert.deepEqual(read().map(task => task.id), ["old"]);
  const first = state();
  writeFileSync(file + ".next", launch("new", 1000).padEnd(old.length, "\n"));
  renameSync(file + ".next", file);
  assert.deepEqual(read().map(task => task.id), ["new"]);
  assert.notEqual(state(), first);
  appendFileSync(file, launch("after", 2000));
  assert.deepEqual(read().map(task => [task.id, task.name]), [["new", "run_command"], ["after", "run_command"]]);
  writeFileSync(file, launch("short", 2000));
  assert.deepEqual(read().map(task => task.name), ["run_command"]);
  appendFileSync(file, launch("append", 3000));
  assert.deepEqual(read().map(task => task.id), ["short", "append"]);
});
