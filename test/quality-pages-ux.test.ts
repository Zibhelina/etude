import assert from "node:assert/strict";
import { createRequire } from "node:module";
import test, { type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { JSDOM } from "jsdom";
import { rolldown } from "rolldown";
import { applySettingsPatch, DEFAULT_SETTINGS } from "../src/core/engine-settings.ts";
import { isInsideCodeOrSpecial } from "../web/src/lib/composer-spellcheck.ts";
import { getLocalRunningConvs, setLocalRunningConv, settleLocalRunningConvs } from "../web/src/lib/phone-nav.ts";

const { window } = new JSDOM("<main></main>", { url: "https://example.test/", pretendToBeVisual: true });
const { document } = window;
const main = document.querySelector("main")!;
Object.assign(globalThis, {
  window, document, location: window.location, localStorage: window.localStorage, sessionStorage: window.sessionStorage,
  CustomEvent: window.CustomEvent, getComputedStyle: window.getComputedStyle,
  requestAnimationFrame: window.requestAnimationFrame, cancelAnimationFrame: window.cancelAnimationFrame, IS_REACT_ACT_ENVIRONMENT: true,
});
const { act, createElement: h } = await import("react");
const { createRoot } = await import("react-dom/client");
const require = createRequire(import.meta.url);
test.after(() => window.close());

const noop = () => undefined;
const children = (props: { children?: unknown }) => props.children;
const common: Record<string, unknown> = {
  cn: (...parts: unknown[]) => parts.filter(Boolean).join(" "), t: String, fmtNumber: String,
  useI18n: () => ({ t: String, fmtNumber: String }), usePhone: () => false,
  toast: Object.assign(noop, { error: noop, success: noop }),
  Button: ({ variant: _v, size: _s, ...props }: Record<string, unknown>) => h("button", props),
  Input: "input", Textarea: "textarea", Section: children, Panel: children,
};

/** Runs the real module with its imports stubbed by name; `inline` keeps those files real too. */
async function load(file: string, mocks: Record<string, unknown> = {}, expose = "", inline: RegExp | null = null) {
  const bundle = await rolldown({
    input: fileURLToPath(new URL(`../web/src/${file}`, import.meta.url)),
    external: (id, importer) => !!importer && !inline?.test(id),
    transform: { jsx: { runtime: "automatic" } },
    plugins: expose ? [{ name: "test-entry", transform: (code) => `${code}\nexport { ${expose} };` }] : [],
  });
  try {
    const { output } = await bundle.generate({ format: "cjs" });
    const exports: Record<string, any> = {};
    const deps = new Proxy({ ...common, ...mocks }, { get: (obj, key: string) => (key in obj ? (obj as Record<string, unknown>)[key] : noop) });
    new Function("exports", "require", output[0].code)(exports, (id: string) => (id.startsWith("react") ? require(id) : deps));
    return exports;
  } finally {
    await bundle.close();
  }
}

function mount(t: TestContext) {
  const root = createRoot(main);
  t.after(async () => { await act(() => root.unmount()); });
  return (component: any, props = {}) => act(async () => root.render(h(component, props)));
}

/** Renders a hook and returns a getter for its latest result. */
async function hook<T>(t: TestContext, use: () => T) {
  let now!: T;
  const render = mount(t);
  const Probe = () => { now = use(); return null; };
  await render(Probe);
  return { now: () => now, again: () => render(Probe) };
}

const button = (label: string) => [...main.querySelectorAll("button")].find((b) => b.textContent === label)!;
async function type(el: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, "value")!.set!.call(el, value);
    el.dispatchEvent(new window.Event("input", { bubbles: true }));
  });
}

// ------------------------------------------------------------------ Settings

test("removing the local AI address clears it and keeps agents added since the page loaded", async (t) => {
  const url = "http://127.0.0.1:11434/v1/chat/completions";
  const agent = { id: "helper", name: "Helper", command: "helper", args: [] };
  let server: any = { ...DEFAULT_SETTINGS, ai: { ...DEFAULT_SETTINGS.ai, localUrl: url, agents: [agent] } };
  const sent: unknown[] = [];
  const { LocalProviderRow } = await load("components/settings-agents.tsx", {
    api: { saveSettings: async (patch: unknown) => {
      const wire = JSON.parse(JSON.stringify(patch));
      sent.push(wire);
      server = applySettingsPatch(server, wire as Parameters<typeof applySettingsPatch>[1]);
    } },
    HARNESS_PRESETS: [], DIRECT_PROVIDERS: [], LOCAL_SERVER_PRESETS: [{ id: "p", label: "Preset", chatUrl: "http://127.0.0.1:1234/v1/chat/completions" }], isLocalUrl: () => true, isOpenAiChat: () => false, normalizeChatCompletionsUrl: (s: string) => s, serverless: () => false,
    Block: ({ aside, children: body }: any) => h("div", null, aside, body),
  }, "LocalProviderRow");
  let announced: unknown;
  const heard = (e: Event) => { announced = (e as CustomEvent).detail; };
  window.addEventListener("etude:ai-settings-changed", heard);
  t.after(() => window.removeEventListener("etude:ai-settings-changed", heard));
  // The page's copy is from before the agent was added.
  await mount(t)(LocalProviderRow, { saved: { ai: { ...DEFAULT_SETTINGS.ai, localUrl: url, agents: [] } }, models: null, onChanged: noop });
  const remove = [...main.querySelectorAll("button")].find((b) => /remove|clear/i.test(b.textContent + (b.getAttribute("aria-label") ?? "") + (b.title ?? "")))!;
  assert.ok(remove);
  await act(async () => remove.click());
  assert.deepEqual(sent, [{ ai: { localUrl: "" } }]);
  assert.equal(server.ai.agents?.length, 1);
  assert.ok(!server.ai.localUrl);
  assert.deepEqual(announced, { localUrl: "" });
});

test("an older failed save doesn't undo a newer choice, and a failed newest one returns to the last saved", async (t) => {
  const { useRevertibleSave } = await load("components/settings-appearance.tsx", {});
  const shown: string[] = [];
  const view = await hook(t, () => useRevertibleSave("a", (v: string) => shown.push(v)));
  const first = Promise.withResolvers<void>(), second = Promise.withResolvers<void>();
  const one = view.now().save("b", () => first.promise), two = view.now().save("c", () => second.promise);
  first.reject(new Error("offline"));
  await assert.rejects(one);
  assert.deepEqual(shown, []);
  second.resolve();
  await two;
  await assert.rejects(view.now().save("d", async () => { throw new Error("offline"); }));
  assert.deepEqual(shown, ["c"]);
});

// ------------------------------------------------------------------ Ask

async function askPanel(t: TestContext, transport: Record<string, (...args: any[]) => any>) {
  const conversation = (id: string, messages: unknown[] = []) => ({ id, messages, profile: "p", running: null });
  const agentApi: Record<string, (...args: any[]) => any> = {
    list: async () => ({ conversations: [] }), models: async () => ({}), controls: async () => ({ controls: [] }),
    get: async (id: string) => conversation(id), ...transport,
  };
  const { useAgentChat } = await load("components/agent/use-agent-chat.ts", {
    agentApi, useAiConsent: () => ({}), profileFrom: () => ({ brain: { kind: "model" }, available: true, id: "p" }), readRecentFolders: () => [],
    useAgentReadiness: () => ({ status: "ready" }), permissionStore: { subscribe: () => noop, get: () => "" }, btwQuestion: () => null,
    remoteAgentNow: () => ({ status: "idle" }), formatQuotedMessage: (q: string, m: string) => `${q}\n${m}`,
    SYNC_RECEIVED_EVENT: "etude:sync-received", REMOTE_AGENT_EVENT: "etude:remote-agent", tabKey: () => "tab",
  }, "", /use-(chat-draft|turn-stream|chat-controls)/);
  const kept: { id: string | null } = { id: null };
  const store = { get: () => kept.id, set: (id: string | null) => { kept.id = id; } };
  const view = await hook<any>(t, () => useAgentChat({ store, lastWith: false, takeAsk: false, onClose: noop, onChanged: noop, active: false }));
  return { chat: view.now, agentApi, conversation, kept };
}

test("a steer refused after another chat opened returns to the chat it was typed in", async (t) => {
  const refused = Promise.withResolvers<{ steered: boolean }>();
  const { chat, agentApi, conversation } = await askPanel(t, {
    follow: (_: string, __: unknown, signal: AbortSignal) => new Promise((resolve) => signal.addEventListener("abort", resolve)),
    steer: () => refused.promise,
  });
  agentApi.get = async (id: string) => ({ ...conversation(id), running: id === "a" ? "turn" : null });
  await act(() => chat().openConv("a"));
  await act(() => chat().setText("look at chapter two"));
  let steering!: Promise<void>;
  await act(async () => { steering = chat().steer(); });
  assert.equal(chat().text, "");
  await act(() => chat().openConv("b"));
  await act(async () => { refused.resolve({ steered: false }); await steering; });
  assert.equal(chat().text, "");
  await act(() => chat().openConv("a"));
  assert.equal(chat().text, "look at chapter two");
});

for (const arrived of [false, true]) {
  test(`a send let go of by opening another chat ${arrived ? "isn't offered twice when it arrived" : "keeps its words when it never arrived"}`, async (t) => {
    const { chat, agentApi, conversation } = await askPanel(t, {
      send: (_: string, __: unknown, ___: unknown, signal: AbortSignal) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))),
    });
    await act(() => chat().openConv("a"));
    await act(() => chat().setText("what is osmosis?"));
    if (arrived) agentApi.get = async (id: string) => conversation(id, id === "a" ? [{ id: 5, role: "user", content: { text: "what is osmosis?" } }] : []);
    let sending!: Promise<void>;
    await act(async () => { sending = chat().send(); });
    await act(() => chat().openConv("b"));
    await act(async () => { await sending; });
    assert.equal(chat().text, "");
    await act(() => chat().openConv("a"));
    assert.equal(chat().text, arrived ? "" : "what is osmosis?");
  });
}

test("only a deleted chat is forgotten; a passing failure keeps its place", async (t) => {
  const { chat, agentApi, kept } = await askPanel(t, {});
  agentApi.get = async () => { throw Object.assign(new Error("busy"), { status: 503 }); };
  await act(() => chat().openConv("a"));
  assert.equal(kept.id, "a");
  agentApi.get = async () => { throw Object.assign(new Error("gone"), { status: 404 }); };
  await act(() => chat().openConv("a"));
  assert.equal(kept.id, null);
});

test("running marks end with the server's list, except for a turn that just started", () => {
  const now = Date.now();
  for (const id of ["done", "running"]) setLocalRunningConv(id, true);
  settleLocalRunningConvs([], now);
  assert.deepEqual(getLocalRunningConvs(), ["done", "running"]);
  settleLocalRunningConvs(["running"], now + 60_000);
  assert.deepEqual(getLocalRunningConvs(), ["running"]);
  setLocalRunningConv("running", false);
});

// ------------------------------------------------------------------ dictation

async function dictation(t: TestContext) {
  const seq = { current: 1 };
  let conv = "a";
  const opened: { cancelled: boolean; grant(): void }[] = [];
  const said = Promise.withResolvers<string>();
  const heard: unknown[] = [], stashed: unknown[] = [];
  const { useDictation } = await load("lib/use-dictation.ts", {
    startVoiceRecording: () => {
      const permission = Promise.withResolvers<object>();
      const mic = { cancelled: false, grant: () => permission.resolve({ cancel: () => { mic.cancelled = true; }, stop: async () => ({ data: "", format: "wav" }) }) };
      opened.push(mic);
      return permission.promise;
    },
    transcribeAudio: () => said.promise,
  });
  let voice: any;
  const owner = { seq, conv: () => conv, stash: (...args: unknown[]) => stashed.push(args) };
  function Probe() {
    voice = useDictation({ bars: 3, owner, model: () => "m", onText: (...args: unknown[]) => heard.push(args), onStartError: noop, onSilent: noop, onError: noop });
    return null;
  }
  const render = mount(t);
  await render(Probe);
  return { voice: () => voice, opened, said, heard, stashed, unmount: () => render(() => null), switchChat: () => { seq.current++; conv = "b"; return render(Probe); } };
}

test("words dictated before opening another chat go to the first chat's draft and are never sent", async (t) => {
  const d = await dictation(t);
  let starting!: Promise<void>;
  await act(async () => { starting = d.voice().begin(); d.opened[0].grant(); await starting; });
  assert.equal(d.voice().state, "recording");
  let finishing!: Promise<void>;
  await act(async () => { finishing = d.voice().finish(true); });
  await d.switchChat();
  await act(async () => { d.said.resolve("from the first chat"); await finishing; });
  assert.deepEqual(d.heard, []);
  assert.deepEqual(d.stashed, [["a", "from the first chat"]]);
  assert.equal(d.voice().state, "idle");
});

test("the microphone closes when the screen goes away while permission is pending, and a double tap opens it once", async (t) => {
  const d = await dictation(t);
  let starting!: Promise<unknown>;
  await act(async () => { starting = Promise.all([d.voice().begin(), d.voice().begin()]); });
  assert.equal(d.opened.length, 1);
  await d.unmount();
  await act(async () => { d.opened[0].grant(); await starting; });
  assert.equal(d.opened[0].cancelled, true);
});

test("the microphone closes when another chat opens during a recording", async (t) => {
  const d = await dictation(t);
  await act(async () => { const starting = d.voice().begin(); d.opened[0].grant(); await starting; });
  await d.switchChat();
  assert.equal(d.opened[0].cancelled, true);
  assert.equal(d.voice().state, "idle");
});

// ------------------------------------------------------------------ Deck and Stats

test("deck text survives a tab switch, and typing during a save isn't thrown away", async (t) => {
  const { TextSection } = await load("pages/deck.tsx", { usePhone: () => true }, "TextSection");
  const drafts = new Map<string, string>();
  const saved: { text: string; done: PromiseWithResolvers<void> }[] = [];
  const props = {
    drafts, draftKey: "d:description", title: "Note", empty: "Empty", value: "old",
    onSave: (text: string) => { const done = Promise.withResolvers<void>(); saved.push({ text, done }); return done.promise; },
  };
  const render = mount(t);
  const area = () => main.querySelector("textarea");
  await render(TextSection, props);
  await act(async () => button("decks.common.edit").click());
  await type(area()!, "draft");
  await render(() => null);
  await render(TextSection, props);
  assert.equal(area()!.value, "draft");

  const save = () => act(async () => [...main.querySelectorAll("button")].find((b) => /save/i.test(b.textContent!))!.click());
  await save();
  await type(area()!, "draft and more");
  await act(async () => saved[0].done.resolve());
  assert.equal(saved[0].text, "draft");
  assert.equal(area()!.value, "draft and more");
  await save();
  await act(async () => saved[1].done.resolve());
  assert.equal(area(), null);
  assert.equal(drafts.size, 0);
});

test("deck totals match a scan per deck and read each row once", async () => {
  const { rollUp } = await load("pages/stats.tsx", {}, "rollUp");
  let reads = 0;
  const row = (deck: string, n: number) => ({
    get deck() { reads++; return deck; },
    cards: n, new: 1, learning: 2, review: n, mature: n / 2, seen: n, due: 3, scripted: 0, recall: n % 3 ? n / 1000 : null,
  });
  const names = Array.from({ length: 600 }, (_, i) => (i % 3 ? (i % 3 === 1 ? `D${i - 1}::Sub` : `D${i - 2}::Sub::Leaf`) : `D${i}`));
  const rows = names.map((name, i) => row(name, i + 2));
  const rolls = names.map((name) => rollUp(rows, name));
  assert.ok(reads <= rows.length, `${reads} reads`);
  for (const [i, name] of names.entries()) {
    const mine = rows.filter((r, j) => names[j] === name || names[j].startsWith(name + "::"));
    const sum = (key: "cards" | "mature" | "seen" | "due") => mine.reduce((a, r) => a + r[key], 0);
    assert.deepEqual([rolls[i].cards, rolls[i].mature, rolls[i].seen, rolls[i].due], [sum("cards"), sum("mature"), sum("seen"), sum("due")]);
    assert.ok(Math.abs(rolls[i].recall - mine.reduce((a, r) => a + (r.recall ?? 0) * r.seen, 0) / sum("seen")) < 1e-9);
  }
  assert.equal(rollUp(rows, "Missing").cards, 0);
});

// ------------------------------------------------------------------ Calendar and Home

const donePath = "../web/src/pages/calendar/calendar-done.ts";
const calendarPath = "../web/src/pages/calendar/calendar-utils.ts";

test("marking an event done on Home keeps the marks made in Calendar", async (t) => {
  const { usePhoneCalendarDone, togglePhoneCalendarDone, readPhoneCalendarDone } = await import(donePath);
  localStorage.clear();
  const home = await hook<any>(t, usePhoneCalendarDone);
  togglePhoneCalendarDone("a");
  let done: unknown;
  await act(async () => { done = home.now().toggle("b"); });
  assert.equal(done, true);
  assert.deepEqual([...readPhoneCalendarDone()], ["a", "b"]);
  assert.deepEqual([...home.now().keys], ["a", "b"]);
  togglePhoneCalendarDone("a");
  await act(async () => document.dispatchEvent(new window.Event("visibilitychange")));
  assert.deepEqual([...home.now().keys], ["b"]);
});

test("date formats are built once per locale and options", async (t) => {
  const { dateFormat, formatShortTime } = await import(calendarPath);
  const real = Intl.DateTimeFormat;
  let built = 0;
  t.mock.method(Intl, "DateTimeFormat", function (...args: ConstructorParameters<typeof real>) { built++; return new real(...args); });
  const at = new Date(2026, 4, 1, 9, 30);
  const expected = new real("fr-CA", { hour: "numeric", minute: "2-digit" }).format(at);
  for (let i = 0; i < 300; i++) assert.equal(formatShortTime(at, "fr-CA"), expected);
  assert.equal(built, 1);
  assert.notEqual(dateFormat("fr-CA", { month: "short" }), dateFormat("fr-CA", { month: "long" }));
  assert.notEqual(dateFormat("fr-CA", { month: "short" }), dateFormat("de", { month: "short" }));
});

test("a calendar load from before a toggle doesn't bring the old visibility back", async () => {
  const { createVisibilityEdits } = await import(calendarPath);
  const edits = createVisibilityEdits();
  const server = (visible: boolean) => [{ id: "c", visible }];
  const early = edits.startLoad();
  const hide = edits.edit("c", true, false);
  assert.deepEqual(early(server(true)), server(false));
  hide.saved();
  assert.deepEqual(early(server(true)), server(false));
  assert.deepEqual(edits.startLoad()(server(true)), server(true));
  // Two quick toggles: only the newest decides what a failure goes back to.
  const one = edits.edit("c", true, false), two = edits.edit("c", false, true);
  assert.equal(one.failed(), null);
  assert.equal(two.failed(), true);
});

// ------------------------------------------------------------------ Market

test("overlapping installs stay busy until each finishes, and one key runs once", async (t) => {
  const { useBusyKeys } = await load("lib/use-busy-keys.ts");
  const view = await hook<any>(t, () => useBusyKeys());
  const jobs = { a: Promise.withResolvers<void>(), b: Promise.withResolvers<void>() };
  let runs = 0;
  const start = (key: "a" | "b") => void view.now()[1](key, () => { runs++; return jobs[key].promise; });
  await act(async () => { start("a"); start("b"); start("a"); });
  assert.equal(runs, 2);
  await act(async () => jobs.a.resolve());
  assert.deepEqual([...view.now()[0]], ["b"]);
  await act(async () => jobs.b.resolve());
  assert.equal(view.now()[0].size, 0);
});

test("slow first Market numbers don't replace a vote", async (t) => {
  const first = Promise.withResolvers<object>();
  const { useEntryStats } = await load("components/market-social.tsx", { social: { entry: () => first.promise } });
  const view = await hook<any>(t, () => useEntryStats("deck/x"));
  await act(async () => view.now()[1]({ likes: 1, myVote: 1 }));
  await act(async () => first.resolve({ likes: 0, myVote: 0 }));
  assert.deepEqual(view.now()[0], { likes: 1, myVote: 1 });
});

// ------------------------------------------------------------------ spellcheck

test("the address check matches the old patterns and stays linear on one long run", () => {
  const old = (before: string) => /(?:https?|ftp|file):\/\/\S*$/i.test(before) || /(?:^|\s)www\.\S*$/i.test(before);
  for (const before of ["see https://a.b?c=", "see https://a.b then ", "HTTP://x?", "www.site?", "a www.site?", "xwww.site?", "(www.site?", "a\nftp://h?", "https:?", "plain "])
    assert.equal(isInsideCodeOrSpecial(before + "teh", before.length, before.length + 3), old(before), before);
  const time = (n: number) => {
    const text = "http://a?".repeat(n) + " ";
    let best = Infinity;
    for (let i = 0; i < 3; i++) {
      const from = performance.now();
      isInsideCodeOrSpecial(text + "teh", text.length, text.length + 3);
      best = Math.min(best, performance.now() - from);
    }
    return best;
  };
  // 100 KB took over a second when every "://" rescanned the rest of the run.
  const ms = time(11_000);
  assert.ok(ms < 200, `${ms} ms`);
});
