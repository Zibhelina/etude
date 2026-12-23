import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { test, type TestContext } from "node:test";
import { JSDOM } from "jsdom";
import * as React from "react";
import { act } from "react";
import { createRoot } from "react-dom/client";
import { rolldown } from "rolldown";

const noop = () => {};
const dom = new JSDOM("<!doctype html><main></main>", { url: "https://example.test/" });
const { window } = dom;
Object.assign(globalThis, {
  window, document: window.document, location: window.location,
  IS_REACT_ACT_ENVIRONMENT: true, requestAnimationFrame: noop, cancelAnimationFrame: noop,
});
test.after(() => window.close());

// Load real local hooks together. Only the surrounding app services are supplied by the fixture.
const bundle = await rolldown({
  input: fileURLToPath(new URL("../web/src/components/agent/use-agent-chat.ts", import.meta.url)),
  external: (id) => id === "react" || id === "sonner" || id.startsWith("@/") || id === "./helpers",
});
const { output } = await bundle.generate({ format: "cjs" });
await bundle.close();
function load(services: Record<string, unknown>) {
  const exports: Record<string, unknown> = {};
  const mod = { exports };
  const evaluate = Function("require", "exports", "module", "localStorage", output[0].code);
  evaluate((id: string) => id === "react" ? React : services, exports, mod, window.localStorage);
  return mod.exports;
}

interface Chat {
  text: string;
  quote: string | null;
  atts: ({ id: string } | { uploading: string })[];
  addFiles(files: File[]): Promise<void>;
  setAtts(next: React.SetStateAction<Chat["atts"]>): void;
  conv: { id: string; acpSession?: string } | null;
  convLoading: boolean;
  profile: { id: string };
  cwd: string | null;
  recentFolders: string[];
  pickCwd(path: string | null): Promise<void>;
  openConv(id: string | null): Promise<void>;
  pickProfile(id: string): void;
  setText(text: string): void;
  setQuote(quote: string | null): void;
  send(): Promise<void>;
}

async function mount(t: TestContext, phone = false) {
  let activePhoneConvId: string | null = null;
  window.localStorage.clear();
  const side = Promise.withResolvers<object>();
  const upload = Promise.withResolvers<object>();
  const persisted = new Map<string, string>();
  let nextRead: Promise<void> | undefined;
  const delayRead = () => {
    const gate = Promise.withResolvers<void>();
    nextRead = gate.promise;
    return gate.resolve;
  };
  const folders = new Map<string, ReturnType<typeof Promise.withResolvers<object>>>();
  const folder = (path: string) => {
    const check = Promise.withResolvers<object>();
    folders.set(path, check);
    return check.promise;
  };
  const writes = new Map<string, string>();
  const commit = (path: string) => {
    const id = writes.get(path);
    assert.ok(id);
    persisted.set(id, path);
    folders.get(path)!.resolve({ id, cwd: path });
  };
  const events: string[] = [];
  const useChat = load({
    agentApi: {
      get: async (id: string) => {
        const cwd = persisted.get(id);
        const gate = nextRead;
        nextRead = undefined;
        if (gate) await gate;
        return { id, messages: [{ id: 1, content: {} }], profile: "p", cwd, acpSession: cwd ? undefined : "original" };
      },
      list: async () => ({ conversations: [] }), controls: async () => ({ controls: [] }),
      btw: () => side.promise, upload: () => upload.promise, checkCwd: folder,
      setCwd: (id: string, path: string) => {
        writes.set(path, id);
        return folder(path);
      },
      watchTasks: (_: string, __: unknown, signal: AbortSignal) => new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve())),
    },
    usePhone: () => phone, isPhone: () => phone, useAgentProfiles: noop, useAiConsent: () => ({}),
    setActivePhoneConvId: (id: string | null) => { activePhoneConvId = id; }, setLocalRunningConv: noop,
    REMOTE_AGENT_EVENT: "etude:remote-agent", remoteAgentNow: () => ({ status: "idle" }), isRemoteAgentConnected: () => false,
    SYNC_RECEIVED_EVENT: "etude:sync-received", autoSync: async () => null, isLocal: () => false,
    profileFrom: (_: unknown, id: string) => ({ id: id ?? "p", available: true, brain: { kind: "external" } }),
    useAgentReadiness: () => ({ status: "ready" }), permissionStore: { subscribe: noop, get: () => "" },
    holdReload: noop, btwQuestion: (s: string) => s.startsWith("/btw ") ? s.slice(5) : null,
    peekAsked: noop, peekAskedPrefill: noop, appPath: () => "/", currentView: noop, t: String,
    folderBase: String, toast: Object.assign(() => events.push("toast"), { error: () => events.push("error") }),
    announceChat: () => events.push("announce"),
  }).useAgentChat as (options: object) => Chat;
  let chat!: Chat;
  const root = createRoot(window.document.querySelector("main")!);
  function Panel() {
    chat = useChat({
      store: { get: () => null, set: noop }, lastWith: false, takeAsk: false, active: false,
      onClose: noop, onChanged: noop, onSide: () => events.push("side"),
    });
    return null;
  }
  let mounted = true;
  const unmount = async () => {
    if (mounted) await act(() => root.unmount());
    mounted = false;
  };
  t.after(unmount);
  await act(async () => { root.render(React.createElement(Panel)); });
  const ask = async () => {
    await act(() => chat.openConv("a"));
    await act(() => chat.setText("/btw question"));
    let sending!: Promise<void>;
    await act(async () => { sending = chat.send(); });
    assert.equal(chat.text, "");
    return async (success = false) => act(async () => {
      if (success) side.resolve({ conversation: { id: "side" } });
      else side.reject(new Error("offline"));
      await sending;
    });
  };
  return { get chat() { return chat; }, get activePhoneConvId() { return activePhoneConvId; }, ask, events, folders, commit, persisted, delayRead, upload, unmount };
}

for (const scenario of ["switch", "typing", "erase", "profile", "unmount", "reopen", "unchanged"] as const) {
  test("failed /btw restores only an unchanged originating draft - " + scenario, async (t) => {
    const ui = await mount(t);
    const settle = await ui.ask();
    if (scenario === "switch" || scenario === "reopen") await act(() => ui.chat.openConv("b"));
    if (scenario === "reopen") await act(() => ui.chat.openConv("a"));
    if (scenario === "profile") await act(() => ui.chat.pickProfile("q"));
    if (scenario === "unmount") await ui.unmount();
    if (["typing", "switch", "profile", "erase"].includes(scenario)) await act(() => ui.chat.setText("new draft"));
    if (scenario === "erase") await act(() => ui.chat.setText(""));
    await settle();
    const expected = scenario === "unchanged" ? "/btw question" : ["switch", "profile", "typing"].includes(scenario) ? "new draft" : "";
    assert.equal(ui.chat.text, expected);
    if (scenario === "unchanged") assert.deepEqual(ui.events, ["error"]);
    if (["switch", "unmount", "profile", "reopen"].includes(scenario)) assert.deepEqual(ui.events, []);
  });
}

test("late /btw success cannot open a side panel after switching", async (t) => {
  const ui = await mount(t);
  const settle = await ui.ask();
  await act(() => ui.chat.openConv("b"));
  await settle(true);
  assert.deepEqual(ui.events, []);
});

test("current /btw success opens its side conversation", async (t) => {
  const ui = await mount(t);
  const settle = await ui.ask();
  await settle(true);
  assert.deepEqual(ui.events, ["announce", "side"]);
});

for (const success of [true, false]) {
  for (const change of ["quote", "add file", "finish upload", "remove file", "clear files"] as const) {
    test(`late /btw ${success ? "success" : "failure"} leaves a changed draft alone - ${change}`, async (t) => {
      const ui = await mount(t);
      await act(() => ui.chat.openConv("a"));
      let uploading!: Promise<void>;
      const add = () => act(async () => { uploading = ui.chat.addFiles([new File(["text"], "draft.txt")]); });
      const finish = () => act(async () => { ui.upload.resolve({ id: "file" }); await uploading; });
      if (change === "finish upload" || change === "remove file" || change === "clear files") await add();
      if (change === "remove file" || change === "clear files") await finish();
      const settle = await ui.ask();
      if (change === "quote") await act(() => ui.chat.setQuote("next reply"));
      if (change === "add file") await add();
      if (change === "finish upload") await finish();
      if (change === "remove file") await act(() => ui.chat.setAtts((files) => files.filter((f) => !("id" in f))));
      if (change === "clear files") await act(() => ui.chat.setAtts([]));
      await settle(success);
      assert.equal(ui.chat.text, "");
      assert.equal(ui.chat.quote, change === "quote" ? "next reply" : null);
      const files = ui.chat.atts.map((file) => "id" in file ? file.id : file.uploading);
      assert.deepEqual(files, change === "add file" ? ["draft.txt"] : change === "finish upload" ? ["file"] : []);
      assert.deepEqual(ui.events, []);
      if (change === "add file") {
        await finish();
        assert.deepEqual(ui.chat.atts, [{ id: "file" }]);
      }
    });
  }
}

for (const existing of [false, true]) {
  test("only the latest folder choice updates the chat and recents, existing=" + existing, async (t) => {
    const ui = await mount(t);
    if (existing) await act(() => ui.chat.openConv("a"));
    const older = ui.chat.pickCwd("old");
    const newer = ui.chat.pickCwd("new");
    for (const [path, request] of [["new", newer], ["old", older]] as const) {
      await act(async () => {
        ui.folders.get(path)!.resolve({ id: "a", cwd: path, path });
        await request;
      });
    }
    assert.equal(ui.chat.cwd, "new");
    assert.deepEqual(ui.chat.recentFolders, ["new"]);
  });
}

test("switching profiles cancels phone chat loading without disturbing the next open", async (t) => {
  const ui = await mount(t, true);
  const releaseA = ui.delayRead();
  let first!: Promise<void>;
  await act(async () => { first = ui.chat.openConv("a"); });
  assert.equal(ui.chat.convLoading, true);
  assert.equal(ui.activePhoneConvId, "a");

  await act(() => ui.chat.pickProfile("q"));
  assert.equal(ui.chat.convLoading, false);
  assert.equal(ui.activePhoneConvId, null);
  assert.equal(ui.chat.profile.id, "q");

  const releaseB = ui.delayRead();
  let second!: Promise<void>;
  await act(async () => { second = ui.chat.openConv("b"); });
  await act(async () => { releaseA(); await first; });
  assert.equal(ui.chat.convLoading, true);
  assert.equal(ui.activePhoneConvId, "b");
  assert.equal(ui.chat.profile.id, "q");
  assert.equal(ui.chat.conv?.id, undefined);

  await act(async () => { releaseB(); await second; });
  assert.equal(ui.chat.convLoading, false);
  assert.equal(ui.activePhoneConvId, "b");
  assert.equal(ui.chat.conv?.id, "b");
});

test("a profile switch invalidates pending folder validation", async (t) => {
  const ui = await mount(t);
  const request = ui.chat.pickCwd("old");
  await act(() => ui.chat.pickProfile("q"));
  await act(async () => { ui.folders.get("old")!.resolve({ path: "old" }); await request; });
  assert.equal(ui.chat.cwd, null);
  assert.deepEqual(ui.chat.recentFolders, []);
});

test("draft text and quote follow the conversation when returning to it", async (t) => {
  const ui = await mount(t);
  await act(() => ui.chat.openConv("a"));
  await act(() => { ui.chat.setText("draft A"); ui.chat.setQuote("excerpt"); });
  await act(() => ui.chat.openConv("b"));
  assert.equal(ui.chat.text, "");
  assert.equal(ui.chat.quote, null);
  await act(() => ui.chat.setText("draft B"));
  await act(() => ui.chat.openConv("a"));
  assert.equal(ui.chat.text, "draft A");
  assert.equal(ui.chat.quote, "excerpt");
});

const reducerPath = "../web/src/components/agent/turn-reducer.ts";
const { reduceTurn, finishTurn } = await import(reducerPath);
const empty = { turnId: null, user: null, items: [], changed: false, error: null };

test("turn reduction preserves snapshots and coalesces adjacent text and thought only", () => {
  const first = reduceTurn(empty, { type: "text", delta: "a" });
  const second = reduceTurn(first, { type: "text", delta: "b" });
  const thought = reduceTurn(second, { type: "thought", delta: "1", ms: 2 });
  const more = reduceTurn(thought, { type: "thought", delta: "2", ms: 8 });
  assert.deepEqual(reduceTurn(more, { type: "text", delta: "c" }).items, [
    { type: "text", text: "ab" }, { type: "thought", text: "12", ms: 8 }, { type: "text", text: "c" },
  ]);
  assert.deepEqual(first.items, [{ type: "text", text: "a" }]);
  assert.deepEqual(empty.items, []);
});

test("tool, approval and plan updates replace the original row without moving it", () => {
  const tool = { type: "tool", id: "1", status: "running" };
  const started = reduceTurn(empty, { type: "tool_start", item: tool });
  const planned = reduceTurn(started, { type: "plan", entries: [] });
  const waiting = reduceTurn(planned, { type: "confirm", item: { ...tool, status: "waiting" } });
  const done = reduceTurn(waiting, { type: "tool_end", item: { ...tool, status: "done" } });
  const next = reduceTurn(done, { type: "plan", entries: ["new"] });
  assert.deepEqual(next.items, [{ ...tool, status: "done" }, { type: "plan", entries: ["new"] }]);
  assert.equal(waiting.items[0].status, "waiting");
  assert.equal(started.items[0].status, "running");
});

test("resumed turns preserve saved questions and completion deduplicates both messages", () => {
  const user = { id: 1 };
  const message = { id: 2 };
  const start = { type: "start", userMessage: user, turnId: "turn" };
  const fresh = reduceTurn(empty, start);
  const resumed = reduceTurn(empty, start, true);
  assert.equal(fresh.user, user);
  assert.equal(resumed.user, null);
  assert.equal(resumed.turnId, "turn");
  assert.deepEqual(finishTurn([user, message], fresh.user, message), [user, message]);
  assert.deepEqual(finishTurn([user], resumed.user, message), [user, message]);
  const changed = reduceTurn(resumed, { type: "changed" });
  assert.equal(reduceTurn(changed, { type: "error", error: "offline" }).error, "offline");
  assert.equal(changed.changed, true);
  assert.equal(changed.error, null);
});

test("a late side chat cannot take focus from the next draft", async (t) => {
  const ui = await mount(t);
  const settle = await ui.ask();
  await act(() => ui.chat.setText("next draft"));
  await settle(true);
  assert.equal(ui.chat.text, "next draft");
  assert.deepEqual(ui.events, []);
});

test("clearing the working folder invalidates both results and inline errors", async (t) => {
  const ui = await mount(t);
  const stale = ui.chat.pickCwd("old");
  await act(() => ui.chat.pickCwd(null));
  ui.folders.get("old")!.reject(new Error("missing"));
  await stale;
  assert.equal(ui.chat.cwd, null);
  const current = ui.chat.pickCwd("bad");
  ui.folders.get("bad")!.reject(new Error("invalid folder"));
  await assert.rejects(current, /invalid folder/);
});

test("returning to a chat cannot resurrect an earlier working-folder response", async (t) => {
  const ui = await mount(t);
  await act(() => ui.chat.openConv("a"));
  const pending = ui.chat.pickCwd("old");
  await act(() => ui.chat.openConv("b"));
  await act(() => ui.chat.openConv("a"));
  await act(async () => { ui.folders.get("old")!.resolve({ id: "a", cwd: "old" }); await pending; });
  assert.equal(ui.chat.cwd, null);
  assert.deepEqual(ui.chat.recentFolders, []);
});

async function switchWithPendingFolder(t: TestContext) {
  const ui = await mount(t);
  ui.persisted.set("b", "work");
  await act(() => ui.chat.openConv("a"));
  const pending = ui.chat.pickCwd("docs");
  await act(() => ui.chat.openConv("b"));
  assert.equal(ui.chat.cwd, "work");
  const commitDocs = async () => {
    await act(async () => { ui.commit("docs"); await pending; });
    assert.equal(ui.persisted.get("a"), "docs");
    assert.equal(ui.persisted.get("b"), "work");
    assert.deepEqual(ui.chat.recentFolders, []);
    assert.deepEqual(ui.events, []);
  };
  return { ui, pending, commitDocs };
}

test("a folder committed in A leaves B alone", async (t) => {
  const { ui, commitDocs } = await switchWithPendingFolder(t);
  await commitDocs();
  assert.equal(ui.chat.conv?.id, "b");
  assert.equal(ui.chat.cwd, "work");
});

for (const slow of [false, true]) {
  test("reopening A reconciles a folder committed " + (slow ? "during" : "after") + " the open", async (t) => {
    const { ui, commitDocs } = await switchWithPendingFolder(t);
    const release = slow ? ui.delayRead() : null;
    let reopening!: Promise<void>;
    await act(async () => { reopening = ui.chat.openConv("a"); });
    await commitDocs();
    await act(async () => { release?.(); await reopening; });
    assert.equal(ui.chat.conv?.id, "a");
    assert.equal(ui.chat.cwd, "docs");
    assert.equal(ui.chat.conv.acpSession, undefined);
  });
}

test("a rejected folder from a previous visit does not reach the reopened picker", async (t) => {
  const { ui, pending } = await switchWithPendingFolder(t);
  await act(() => ui.chat.openConv("a"));
  await act(async () => { ui.folders.get("docs")!.reject(new Error("missing")); await pending; });
  assert.equal(ui.chat.cwd, null);
  assert.deepEqual(ui.events, []);
});

test("a newer pick on reopening A wins over the previous visit's write", async (t) => {
  const { ui, commitDocs } = await switchWithPendingFolder(t);
  await act(() => ui.chat.openConv("a"));
  const newer = ui.chat.pickCwd("other");
  await commitDocs();
  assert.equal(ui.chat.cwd, null);
  await act(async () => { ui.commit("other"); await newer; });
  assert.equal(ui.persisted.get("a"), "other");
  assert.equal(ui.chat.cwd, "other");
  assert.deepEqual(ui.chat.recentFolders, ["other"]);
  assert.deepEqual(ui.events, ["toast"]);
});

test("a failed replacement leaves the previous visit's committed folder visible", async (t) => {
  const { ui, commitDocs } = await switchWithPendingFolder(t);
  await act(() => ui.chat.openConv("a"));
  const newer = ui.chat.pickCwd("other");
  await commitDocs();
  await act(async () => {
    ui.folders.get("other")!.reject(new Error("invalid folder"));
    await assert.rejects(newer, /invalid folder/);
  });
  assert.equal(ui.chat.cwd, "docs");
  assert.deepEqual(ui.chat.recentFolders, []);
});

test("a late folder revalidation cannot overwrite a newer committed selection", async (t) => {
  const { ui, commitDocs } = await switchWithPendingFolder(t);
  await act(() => ui.chat.openConv("a"));
  const release = ui.delayRead();
  await commitDocs();
  const newer = ui.chat.pickCwd("other");
  await act(async () => { ui.commit("other"); await newer; });
  await act(async () => release());
  assert.equal(ui.persisted.get("a"), "other");
  assert.equal(ui.chat.cwd, "other");
});
