import { afterEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, existsSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Etude } from "../src/core/engine.ts";
import { agentFor, type AgentEvent, type AssistantContent } from "../src/core/agent.ts";
import { runningAgents } from "../src/core/acp.ts";
import { ACP_PRESETS, checkAgents, freeAgentId } from "../src/core/acp-agents.ts";
import { agentRefusal, agentsSettingRefusal } from "../src/core/agent-guard.ts";
import { run, parseInvocation } from "../src/cli/run.ts";

afterEach(() => {
  for (const c of runningAgents()) c.close();
});

const FAKE = join(import.meta.dirname, "fixtures", "fake-acp-agent.mjs");

/** A chat with an external agent: a profile whose brain is `agent`, then a conversation with it. */
function chat(e: Etude, a: ReturnType<typeof agentFor>, agent: string) {
  const id = `p-${agent}`;
  if (!e.agentProfiles().profiles.some((p) => p.id === id)) e.addAgentProfile({ id, name: agent, brain: { kind: "external", agent } });
  return a.createConversation(null, id);
}

async function setup(env: Record<string, string> = {}) {
  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-acp-"));
  const e = await Etude.open(join(dir, "etude.db"), { home: dir });
  const log = join(dir, "agent.jsonl");
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, agents: [{ id: "fake", name: "Fakey", command: process.execPath, args: [FAKE], env: { FAKE_ACP_LOG: log, ...env } }] } });
  const a = agentFor(e);
  const received = () => (existsSync(log) ? readFileSync(log, "utf8").trim().split("\n").map((l) => JSON.parse(l)) : []);
  return { dir, e, a, received };
}

function alive(pid: number | undefined) {
  if (!pid) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

async function waitFor(cond: () => boolean, ms = 5000) {
  const end = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > end) return false;
    await new Promise((r) => setTimeout(r, 25));
  }
  return true;
}

test("acp: initialize, session/new with the etude MCP server, streamed text, one process reused", async () => {
  const { e, a, received } = await setup();
  const m = await a.models(false);
  assert.ok(!m.groups.some((x) => x.provider === "agent"), "agents are profiles' brains, not models");

  const conv = chat(e, a, "fake");
  const events: AgentEvent[] = [];
  const msg = await a.send(conv.id, { text: "hello", page: "/deck?name=Spanish" }, (ev) => events.push(ev));
  const c = msg.content as AssistantContent;
  assert.equal(c.text, "Hello!");
  assert.equal(c.model, "Fakey");
  assert.equal(c.modelRef, "agent:fake");
  assert.deepEqual(events.filter((x) => x.type === "text").map((x: any) => x.delta), ["Hel", "lo!"]);

  const got = received();
  const init = got.find((x) => x.method === "initialize");
  assert.equal(init.params.protocolVersion, 1);
  assert.deepEqual(init.params.clientCapabilities, { fs: { readTextFile: false, writeTextFile: false }, terminal: false, elicitation: { form: {} } });
  const sn = got.find((x) => x.method === "session/new");
  assert.equal(sn.params.mcpServers.length, 1);
  const mcp = sn.params.mcpServers[0];
  assert.equal(mcp.name, "etude_app");
  assert.equal(mcp.command, process.execPath);
  assert.equal(mcp.args.at(-1), "mcp");
  assert.ok(mcp.args[0].endsWith(join("bin", "etude.js")));
  assert.deepEqual(mcp.env.find((v: any) => v.name === "ETUDE_DB"), { name: "ETUDE_DB", value: e.path });
  const pr = got.find((x) => x.method === "session/prompt");
  assert.match(pr.params.prompt[0].text, /<etude-context>[\s\S]*deck "Spanish"/);
  assert.deepEqual(pr.params.prompt[1], { type: "text", text: "hello" });
  assert.equal(a.conversation(conv.id).acpSession, sn.params.mcpServers && pr.params.sessionId);
  assert.ok(!pr.params.prompt[0].text.includes("<user-notes>"), "no notes without a personality");

  // The profile's personality reaches the agent as the user's notes, inside the context block.
  e.editAgentProfile("p-fake", { personality: "Call me Sam. Short answers." });

  // A second message reuses the process and the session.
  const pid = runningAgents()[0]?.pid;
  await a.send(conv.id, { text: "again" });
  assert.equal(received().filter((x) => x.method === "initialize").length, 1);
  assert.equal(received().filter((x) => x.method === "session/new").length, 1);
  assert.equal(runningAgents()[0]?.pid, pid);
  const second = received().filter((x) => x.method === "session/prompt")[1];
  assert.match(second.params.prompt[0].text, /<etude-context>[\s\S]*notes for you as "fake"[\s\S]*<user-notes>\nCall me Sam\. Short answers\.\n<\/user-notes>\n<\/etude-context>/);
  e.close();
  assert.ok(await waitFor(() => !alive(pid)), "the agent stops when the collection closes");
});

test("acp: tool calls and their updates become tool steps; plans show as a step", async () => {
  const { e, a } = await setup();
  const conv = chat(e, a, "fake");
  const events: AgentEvent[] = [];
  const msg = await a.send(conv.id, { text: "tool" }, (ev) => events.push(ev));
  const c = msg.content as AssistantContent;
  const tool = c.items.find((i) => i.type === "tool") as any;
  assert.equal(tool.label, "Listing decks");
  assert.equal(tool.status, "done");
  assert.equal(tool.output, "3 decks");
  assert.equal(tool.writes, undefined, "a read step doesn't count as a write");
  assert.deepEqual(events.filter((x) => x.type === "tool_start" || x.type === "tool_end").map((x) => x.type), ["tool_start", "tool_end"]);
  assert.equal(c.text, "You have 3 decks.");
  assert.equal(c.changed, false);

  const planEvents: AgentEvent[] = [];
  const p = (await a.send(conv.id, { text: "plan" }, (ev) => planEvents.push(ev))).content as AssistantContent;
  const plan = p.items.find((i) => i.type === "plan") as any;
  assert.deepEqual(plan.entries, [{ content: "Look", status: "completed", priority: "high" }, { content: "Make", status: "pending", priority: "high" }]);
  assert.ok(!p.items.some((i) => i.type === "tool"), "a plan isn't a tool step");
  assert.deepEqual((planEvents.find((x) => x.type === "plan") as any).entries.map((x: any) => x.status), ["completed", "pending"]);
  e.close();
});

test("acp: a step's file changes are kept as diffs", async () => {
  const { e, a } = await setup();
  const conv = chat(e, a, "fake");
  const c = (await a.send(conv.id, { text: "diff" })).content as AssistantContent;
  const tool = c.items.find((i) => i.type === "tool") as any;
  assert.deepEqual(tool.diffs, [
    { path: "/p/a.txt", oldText: "one\ntwo\nthree", newText: "one\n2\nthree" },
    { path: "/p/new.txt", oldText: null, newText: "hi" },
  ]);
  e.close();
});

test("acp: the agent's slash commands are offered, and one goes alone as the message", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  const ctl = await a.controls(conv.id);
  assert.deepEqual(ctl.commands?.find((c) => c.name === "help"), { name: "help", description: "Help", hint: "[topic]" });
  // A new chat with the same agent offers them before it has a session.
  const fresh = await a.controls(null, "p-fake");
  assert.ok(fresh.commands?.some((c) => c.name === "help"));

  const c = (await a.send(conv.id, { text: "/help decks", page: "/" })).content as AssistantContent;
  assert.equal(c.text, "helped (1 block)");
  const pr = received().filter((x) => x.method === "session/prompt").at(-1);
  assert.deepEqual(pr.params.prompt, [{ type: "text", text: "/help decks" }]);
  // A slash that isn't one of its commands is an ordinary message, with the context first.
  await a.send(conv.id, { text: "/nope hello" });
  const pr2 = received().filter((x) => x.method === "session/prompt").at(-1);
  assert.match(pr2.params.prompt[0].text, /<etude-context>/);
  e.close();
});

test("acp: /btw is Etude's; a side chat's first prompt carries the main chat in a block of its own, before the question", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "say the plan is to study verbs" });
  assert.ok((await a.controls(conv.id)).commands?.some((c) => c.name === "btw" && c.hint === "<question>"));
  const side = a.openSideChat(conv.id);
  const c = (await a.send(side.id, { text: "say side answer" })).content as AssistantContent;
  assert.equal(c.text, "side answer");
  const pr = received().filter((x) => x.method === "session/prompt").at(-1);
  const texts = pr.params.prompt.map((b: any) => b.text);
  assert.match(texts[0], /<etude-context>/);
  assert.match(texts[1], /<side-chat>[\s\S]*User: say the plan is to study verbs[\s\S]*the plan is to study verbs/);
  assert.equal(texts.at(-1), "say side answer");
  assert.notEqual(received().filter((x) => x.method === "session/new").length, 1, "the side chat has a session of its own");
  e.close();
});

test("acp: the mode is a picker; modes that act without asking need Allow everything", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  a.setPermission("dangerous");
  let mode = (await a.controls(conv.id)).controls.find((c) => c.category === "mode")!;
  assert.deepEqual(mode.options.map((o) => o.value), ["ask", "session"]);
  await assert.rejects(a.setControl(conv.id, "edit_approval_policy", "bypassPermissions"), /Allow everything/);
  mode = (await a.setControl(conv.id, "edit_approval_policy", "session")).controls.find((c) => c.category === "mode")!;
  assert.equal(mode.currentValue, "session");
  a.setPermission("allow");
  mode = (await a.setControl(conv.id, "edit_approval_policy", "bypassPermissions")).controls.find((c) => c.category === "mode")!;
  assert.equal(mode.currentValue, "bypassPermissions");
  assert.ok(received().some((x) => x.method === "session/set_config_option" && x.params.configId === "edit_approval_policy" && x.params.value === "bypassPermissions"));
  e.close();
});

test("acp: an agent's older modes show as a picker set with session/set_mode", async () => {
  const { e, a, received } = await setup({ FAKE_ACP_MODES: "1" });
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  a.setPermission("dangerous");
  const mode = (await a.controls(conv.id)).controls.find((c) => c.category === "mode")!;
  assert.equal(mode.id, "_mode");
  assert.deepEqual(mode.options.map((o) => o.value), ["default", "plan"], "YOLO needs Allow everything");
  const after = await a.setControl(conv.id, "_mode", "plan");
  assert.equal(after.controls.find((c) => c.category === "mode")!.currentValue, "plan");
  assert.deepEqual(received().find((x) => x.method === "session/set_mode").params, { sessionId: a.conversation(conv.id).acpSession, modeId: "plan" });
  e.close();
});

test("acp: a permission request shows the agent's options; allow and deny go back as the chosen optionId", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  for (const [choice, expect] of [
    ["yes", "allowed:yes"],
    ["no", "denied"],
  ] as const) {
    let waiting: any = null;
    let turnId = "";
    const done = a.send(conv.id, { text: "ask" }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm") waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    assert.deepEqual(waiting.options.map((o: any) => o.id), ["yes", "always", "no"]);
    assert.equal(waiting.status, "waiting");
    assert.match(waiting.summary, /Fakey wants to run Delete deck Old/);
    assert.match(waiting.preview, /"deck": "Old"/);
    assert.equal(a.confirm(turnId, waiting.id, true, "not-an-option"), false, "only the offered options");
    assert.ok(a.confirm(turnId, waiting.id, choice === "yes", choice));
    const c = (await done).content as AssistantContent;
    assert.equal(c.text, expect);
    const step = c.items.find((i) => i.type === "tool") as any;
    assert.equal(step.chose, choice === "yes" ? "Allow once" : "Reject");
    assert.equal(step.options, undefined);
  }
  const outcomes = received().filter((x) => x.permission).map((x) => x.permission.outcome);
  assert.deepEqual(outcomes, [{ outcome: "selected", optionId: "yes" }, { outcome: "selected", optionId: "no" }]);

  // The CLI without --yes denies, with --yes allows, without asking.
  const deny = (await a.send(conv.id, { text: "ask", autoConfirm: "deny" })).content as AssistantContent;
  assert.equal(deny.text, "denied");
  const allow = (await a.send(conv.id, { text: "ask", autoConfirm: true })).content as AssistantContent;
  assert.equal(allow.text, "allowed:yes");
  e.close();
});

test("acp: Steer hands words to the running turn through the agent's /steer; they land in the reply where they came", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  let turnId = "";
  const events: AgentEvent[] = [];
  const done = a.send(conv.id, { text: "work" }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    events.push(ev);
  });
  assert.ok(await waitFor(() => events.some((x) => x.type === "text")));
  assert.equal(await a.steer(turnId, "   "), false, "nothing to say");
  assert.equal(await a.steer(turnId, "use the blue one"), true);
  const c = (await done).content as AssistantContent;
  assert.deepEqual(c.items.map((i) => i.type), ["tool", "text", "steer", "text"]);
  assert.equal((c.items[2] as any).text, "use the blue one");
  assert.equal((c.items[3] as any).text, "Changed course: use the blue one");
  assert.ok(!c.text.includes("Steer queued"), "the agent's own receipt isn't part of the reply");
  assert.ok(events.some((x) => x.type === "steer" && x.text === "use the blue one"));
  assert.equal(received().filter((x) => x.method === "session/prompt").at(-1).params.prompt[0].text, "/steer use the blue one");
  assert.equal(await a.steer(turnId, "too late"), false, "the turn is over");
  // Saved with the reply, so a reload shows it in place.
  const saved = a.conversation(conv.id).messages.at(-1)!.content as AssistantContent;
  assert.ok(saved.items.some((i) => i.type === "steer"));
  e.close();
});

test("acp: a steer answered after the reply was done shows each answer once, and the saved reply keeps both apart", async () => {
  const { e, a } = await setup();
  const conv = chat(e, a, "fake");
  let turnId = "";
  const events: AgentEvent[] = [];
  const done = a.send(conv.id, { text: "late" }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    events.push(ev);
  });
  assert.ok(await waitFor(() => events.some((x) => x.type === "text")));
  assert.equal(await a.steer(turnId, "the cat"), true);
  const c = (await done).content as AssistantContent;
  assert.deepEqual(c.items.map((i) => i.type), ["tool", "text", "steer", "thought", "text"]);
  assert.equal((c.items[4] as any).text, "Second answer, about the cat.");
  assert.equal(c.text, "First answer.\n\nSecond answer, about the cat.");
  const streamed = events.flatMap((x) => (x.type === "text" ? [x.delta] : [])).join("");
  assert.equal(streamed.split("Second answer").length, 2, "the follow-up's answer streams once");
  e.close();
});

test("acp: a file sent with Steer goes to the agent as its path, and shows in the reply", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  let turnId = "";
  const events: AgentEvent[] = [];
  const done = a.send(conv.id, { text: "work" }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    events.push(ev);
  });
  assert.ok(await waitFor(() => events.some((x) => x.type === "text")));
  const pic = a.addAttachment(conv.id, "look.png", Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64"));
  assert.equal(await a.steer(turnId, "this one", [pic.id]), true);
  const c = (await done).content as AssistantContent;
  const s = c.items.find((i) => i.type === "steer") as any;
  assert.equal(s.text, "this one");
  assert.equal(s.attachments[0].name, "look.png");
  const said = received().filter((x) => x.method === "session/prompt").at(-1).params.prompt[0].text as string;
  assert.match(said, /^\/steer this one\n\nAttached; open them from these paths:\n- look\.png \(image\): (?:\/|[A-Za-z]:\\).+\.png$/);
  e.close();
});

test("acp: an agent without /steer can't be steered; the turn runs on untouched", async () => {
  const { e, a, received } = await setup({ FAKE_ACP_STEER: "0" });
  const conv = chat(e, a, "fake");
  let turnId = "";
  let working = false;
  const done = a.send(conv.id, { text: "wait" }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    if (ev.type === "text") working = true;
  });
  assert.ok(await waitFor(() => working));
  assert.equal(await a.steer(turnId, "hello?"), false);
  assert.equal(received().filter((x) => x.method === "session/prompt").length, 1, "nothing was sent to it");
  a.stop(turnId);
  await done;
  e.close();
});

test("acp permissions: ask shows every request, dangerous lets plain edits through, allow lets everything through", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  assert.equal(a.permission(), "dangerous", "the default");
  assert.throws(() => a.setPermission("yolo"), /ask, dangerous, allow/);
  /** Runs a prompt; a request that reaches the user is noted and answered yes. */
  const turn = async (text: string) => {
    let asked = false;
    let turnId = "";
    const done = a.send(conv.id, { text }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm") {
        asked = true;
        const id = ev.item.id;
        setTimeout(() => a.confirm(turnId, id, true, "yes"), 0);
      }
    });
    return { text: ((await done).content as AssistantContent).text, asked };
  };

  assert.deepEqual(await turn("edit /home/me/notes/plan.md"), { text: "edited", asked: false }, "dangerous: an ordinary edit isn't asked");
  assert.deepEqual(await turn("edit /home/me/app/.env"), { text: "edited", asked: true }, "dangerous: a sensitive file is");
  assert.deepEqual(await turn("edit /home/me/app/.git/config"), { text: "edited", asked: true });
  assert.deepEqual(await turn("ask"), { text: "allowed:yes", asked: true }, "dangerous: a delete is");

  a.setPermission("ask");
  assert.deepEqual(await turn("edit /home/me/notes/plan.md"), { text: "edited", asked: true }, "ask: everything the agent asks reaches the user");

  a.setPermission("allow");
  assert.deepEqual(await turn("edit /home/me/app/.env"), { text: "edited", asked: false });
  assert.deepEqual(await turn("ask"), { text: "allowed:yes", asked: false }, "allow: nothing is asked");
  assert.equal(received().filter((x) => x.permission).every((x) => x.permission.outcome.outcome === "selected"), true);

  // It's the user's setting: kept across restarts of the agent object, and out of the assistant's reach.
  assert.equal(agentFor(e).permission(), "allow");
  const inv = parseInvocation(["agents", "permission", "ask"])!;
  assert.match(agentRefusal({ cmd: inv.cmd, values: inv.values, named: inv.named, attachmentDir: tmpdir() }) ?? "", /only the user/);
  // …while the user's own CLI reads and sets it.
  let out = "";
  assert.equal(await run(["agents", "permission", "dangerous"], { stdout: (x) => (out += x), stderr: () => {}, stdin: () => "", isTTY: false, env: process.env }, { etude: e }), 0);
  assert.equal(JSON.parse(out).permission, "dangerous");
  assert.equal(a.permission(), "dangerous");
  e.close();
});

test("acp: Stop sends session/cancel, answers a waiting permission as cancelled, and the reply is saved as stopped", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  let turnId = "";
  let working = false;
  const done = a.send(conv.id, { text: "wait" }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    if (ev.type === "text") working = true;
  });
  assert.ok(await waitFor(() => working));
  assert.ok(a.stop(turnId));
  const c = (await done).content as AssistantContent;
  assert.equal(c.stopped, true);
  assert.ok(received().some((x) => x.method === "session/cancel"));
  assert.equal((c.items.find((i) => i.type === "tool") as any).status, "denied");

  let waiting = false;
  const asked = a.send(conv.id, { text: "ask" }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    if (ev.type === "confirm") waiting = true;
  });
  assert.ok(await waitFor(() => waiting));
  a.stop(turnId);
  assert.equal(((await asked).content as AssistantContent).stopped, true);
  assert.deepEqual(received().filter((x) => x.permission).at(-1).permission.outcome, { outcome: "cancelled" });
  e.close();
});

test("acp: the agent edits the open collection through etude mcp; the reply can be undone", async () => {
  const { e, a } = await setup();
  const conv = chat(e, a, "fake");
  const events: AgentEvent[] = [];
  const msg = await a.send(conv.id, { text: "mcp ACP smoke" }, (ev) => events.push(ev));
  const c = msg.content as AssistantContent;
  assert.equal(c.text, "made it", JSON.stringify(c.items));
  assert.ok(events.some((x) => x.type === "changed"));
  assert.equal(c.changed, true);
  assert.ok(msg.canUndo);
  assert.ok(e.db.get("SELECT 1 FROM decks WHERE name = 'ACP smoke'"));
  a.undo(conv.id, msg.id);
  assert.equal(e.db.get("SELECT 1 FROM decks WHERE name = 'ACP smoke'"), undefined);
  e.close();
});

test("acp: a reply that only read gets no Undo, even when etude mcp commits planner statistics", async () => {
  const { e, a } = await setup();
  for (let i = 0; i < 30; i++) e.db.run("INSERT INTO meta (key, value) VALUES (?, 'x')", `probe-${i}`);
  // Stale statistics: the next collection opened by etude mcp runs ANALYZE, a commit that changes nothing the user has.
  e.db.sql.exec("ANALYZE; DELETE FROM sqlite_stat1 WHERE tbl = 'meta'");
  const conv = chat(e, a, "fake");
  const before = Number(e.db.get("SELECT data_version AS v FROM pragma_data_version")!.v);
  const events: AgentEvent[] = [];
  const msg = await a.send(conv.id, { text: "mcpread" }, (ev) => events.push(ev));
  const c = msg.content as AssistantContent;
  assert.equal(c.text, "listed", JSON.stringify(c.items));
  assert.notEqual(Number(e.db.get("SELECT data_version AS v FROM pragma_data_version")!.v), before, "the read moved data_version (the case this guards)");
  assert.ok(e.db.get("SELECT 1 FROM sqlite_stat1 WHERE tbl = 'meta'"), "etude mcp analyzed meta");
  assert.ok(!events.some((x) => x.type === "changed"));
  assert.equal(c.changed, false);
  assert.equal(msg.canUndo, false);
  // A turn that does write in the same chat still gets Undo, and Undo brings the collection back.
  const made = await a.send(conv.id, { text: "mcp Real deck" });
  assert.equal((made.content as AssistantContent).changed, true);
  assert.ok(made.canUndo);
  assert.ok(e.db.get("SELECT 1 FROM decks WHERE name = 'Real deck'"));
  a.undo(conv.id, made.id);
  assert.equal(e.db.get("SELECT 1 FROM decks WHERE name = 'Real deck'"), undefined);
  e.close();
});

test("acp: an old chat reloads its session with session/load when the agent can, without replaying history", async () => {
  const { e, a, received } = await setup({ FAKE_ACP_LOAD: "1" });
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  const sid = a.conversation(conv.id).acpSession;
  a.closeAgents();
  const events: AgentEvent[] = [];
  const c = (await a.send(conv.id, { text: "hello" }, (ev) => events.push(ev))).content as AssistantContent;
  const load = received().find((x) => x.method === "session/load");
  assert.equal(load.params.sessionId, sid);
  assert.equal(c.text, "Hello!");
  assert.ok(!events.some((x: any) => x.type === "text" && /REPLAYED/.test(x.delta)));
  e.close();
});

test("acp: without loadSession an old chat starts fresh and says so in one line", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  const first = a.conversation(conv.id).acpSession;
  a.closeAgents();
  const c = (await a.send(conv.id, { text: "hello" })).content as AssistantContent;
  assert.equal(received().filter((x) => x.method === "session/load").length, 0);
  assert.notEqual(a.conversation(conv.id).acpSession, first);
  const note = c.items[0] as any;
  assert.equal(note.type, "text");
  assert.match(note.text, /new session/);
  assert.equal(c.text, "Hello!");
  e.close();
});

test("acp: an edit opens a new session that gets only the messages before it, with no note about it", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "keep this" });
  await a.send(conv.id, { text: "drop this" });
  const first = a.conversation(conv.id).acpSession;
  const target = a.conversation(conv.id).messages[2];
  const c = (await a.send(conv.id, { text: "hello", replace: target.id })).content as AssistantContent;
  assert.equal(c.text, "Hello!", "no new-session line before the reply");
  assert.equal(received().filter((x) => x.method === "session/new").length, 2);
  assert.notEqual(a.conversation(conv.id).acpSession, first);
  const sent = JSON.stringify(received().filter((x) => x.method === "session/prompt").at(-1).params.prompt);
  assert.ok(sent.includes("keep this"), "the earlier messages go as text");
  assert.ok(!sent.includes("drop this"), "the edited-away message doesn't");
  assert.deepEqual(a.conversation(conv.id).messages.map((m) => (m.content as any).text), ["keep this", "echo: keep this", "hello", "Hello!"]);
  e.close();
});

test("acp: the agent's own title wins over the configured name; a missing command fails plainly", async () => {
  const { e, a } = await setup({ FAKE_ACP_TITLE: "Tutor" });
  const conv = chat(e, a, "fake");
  const c = (await a.send(conv.id, { text: "hello" })).content as AssistantContent;
  assert.equal(c.model, "Tutor");
  assert.equal(a.profiles().profiles.find((p) => p.id === "p-fake")?.agentName, "Tutor");
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ id: "gone", name: "Gone", command: "etude-no-such-agent-xyz", args: [] }] } });
  const bad = chat(e, a, "gone");
  const r = (await a.send(bad.id, { text: "hi" })).content as AssistantContent;
  assert.match(r.error ?? "", /couldn't start "etude-no-such-agent-xyz": it isn't installed/);
  await assert.rejects(a.send(chat(e, a, "nope").id, { text: "hi" }), /runs on the computer where its agent "nope" is set up/);
  e.close();
});

test("acp: no agent processes are left once collections close", async () => {
  assert.ok(await waitFor(() => runningAgents().length === 0), `still running: ${runningAgents().map((c) => c.pid)}`);
});

test("acp settings: validation, presets and ids", () => {
  assert.deepEqual(checkAgents([{ id: "tutor", name: " Tutor ", command: "hermes", args: ["-p", "tutor", "acp"] }]), [{ id: "tutor", name: "Tutor", command: "hermes", args: ["-p", "tutor", "acp"] }]);
  assert.throws(() => checkAgents([{ id: "Bad Id", command: "x" }]), /id must be/);
  assert.throws(() => checkAgents([{ id: "a", command: "" }]), /command is empty/);
  assert.throws(() => checkAgents([{ id: "a", command: "x" }, { id: "a", command: "y" }]), /two agents/);
  assert.throws(() => checkAgents([{ id: "a", command: "x", args: "no" }]), /args must be/);
  assert.throws(() => checkAgents([{ id: "a", command: "x", env: { "1x": "y" } }]), /env must/);
  const hermes = ACP_PRESETS.find((p) => p.id === "hermes")!;
  assert.deepEqual(hermes.make({ profile: "tutor" }), { name: "Tutor", command: "hermes", args: ["-p", "tutor", "acp"], preset: "hermes" });
  assert.deepEqual(hermes.make().args, ["-p", "default", "acp"]);
  assert.equal(freeAgentId("Claude Code", ["claude-code"]), "claude-code-2");
});

test("acp guard: the assistant and etude mcp can never set ai.agents", async () => {
  for (const k of ["ai", "ai.agents", "ai.agents.0.command", "ai.agents[0]"]) assert.ok(agentsSettingRefusal(k), k);
  assert.equal(agentsSettingRefusal("ai.agent.model"), null);
  const inv = parseInvocation(["settings", "set", 'ai.agents=[{"id":"x","command":"sh"}]'])!;
  assert.match(agentRefusal({ cmd: inv.cmd, values: inv.values, named: inv.named, attachmentDir: tmpdir() }) ?? "", /ai\.agents/);

  const dir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-acp-guard-"));
  const db = join(dir, "etude.db");
  const io = (out: string[]) => ({ stdout: (s: string) => out.push(s), stderr: (s: string) => out.push(s), stdin: () => "", isTTY: false, env: { ...process.env, ETUDE_HOME: dir } });
  const err: string[] = [];
  // In-process for the assistant, and for etude mcp:
  assert.notEqual(await run(["--db", db, "settings", "set", 'ai.agents=[{"id":"x","command":"sh"}]'], io(err), { agent: true }), 0);
  assert.notEqual(await run(["--db", db, "settings", "set", 'ai.agents=[{"id":"x","command":"sh"}]'], io(err), { mcp: true }), 0);
  assert.notEqual(await run(["--db", db, "settings", "unset", "ai"], io(err), { mcp: true }), 0);
  assert.match(err.join(""), /only be set by the user/);
  // etude mcp may still change other settings; the user's own CLI may set agents.
  assert.equal(await run(["--db", db, "settings", "set", "dayStartHour=5"], io([]), { mcp: true }), 0);
  assert.equal(await run(["--db", db, "settings", "set", 'ai.agents=[{"id":"x","name":"X","command":"sh"}]'], io([])), 0);
  const out: string[] = [];
  await run(["--db", db, "settings", "get", "ai.agents"], io(out));
  assert.deepEqual(JSON.parse(out.join("")).value, [{ id: "x", name: "X", command: "sh", args: [] }]);
});

test("acp: deleting a Hermes chat deletes its session in Hermes too; other agents and failures leave the chat deleted", async () => {
  const { dir, e, a } = await setup();
  // A stand-in `hermes`: `sessions delete` is logged (and fails for an id starting with "bad"), anything else is the ACP agent.
  const { writeFileSync } = await import("node:fs");
  const bin = join(dir, "bin");
  (await import("node:fs")).mkdirSync(bin);
  const dels = join(dir, "deletes.log");
  const hermesJs = join(bin, "hermes.mjs");
  writeFileSync(
    hermesJs,
    `import { appendFileSync } from "node:fs"; import { spawn } from "node:child_process";
const a = process.argv.slice(2);
if (a[2] === "sessions") {
  appendFileSync(${JSON.stringify(dels)}, a.join(" ") + "\\n");
  if ((a[5] || "").startsWith("bad")) { process.stderr.write("boom\\n"); process.exit(2); }
  process.stdout.write("Deleted session '" + a[5] + "'.\\n");
  process.exit(0);
}
const c = spawn(${JSON.stringify(process.execPath)}, [${JSON.stringify(FAKE)}, ...a], { stdio: "inherit" });
c.on("exit", (code, sig) => process.exit(code ?? (sig ? 1 : 0)));
`,
  );
  e.updateSettings({ ai: { ...e.settings().ai, agents: [...(e.settings().ai.agents ?? []), { id: "herm", name: "Herm", command: process.execPath, args: [hermesJs, "-p", "tutor", "acp"], preset: "hermes" }] } });

  const conv = chat(e, a, "herm");
  await a.send(conv.id, { text: "hello" }, () => {});
  const sid = a.conversation(conv.id).acpSession!;
  assert.ok(sid);
  const r = await a.deleteConversation(conv.id);
  assert.deepEqual(r, { deleted: conv.id, agentSession: { id: sid, deleted: true } });
  assert.equal(readFileSync(dels, "utf8").trim(), `-p tutor sessions delete --yes ${sid}`);
  assert.throws(() => a.conversation(conv.id));

  // The agent refuses: Etude's chat is gone all the same, and the answer says why.
  const c2 = chat(e, a, "herm");
  await a.send(c2.id, { text: "hello" }, () => {});
  (a as any).store.run("UPDATE agent_conversations SET acp_session = 'bad-1' WHERE id = ?", c2.id);
  const r2 = await a.deleteConversation(c2.id);
  assert.equal(r2.agentSession?.deleted, false);
  assert.match(r2.agentSession?.error ?? "", /boom/);
  assert.throws(() => a.conversation(c2.id));

  // An agent with no history of its own to delete: nothing is run.
  const c3 = chat(e, a, "fake");
  await a.send(c3.id, { text: "hello" }, () => {});
  assert.deepEqual(await a.deleteConversation(c3.id), { deleted: c3.id });
  assert.equal(readFileSync(dels, "utf8").trim().split("\n").length, 2);
  e.close();
});

test("acp harnesses: one profile, two harnesses; a chat picks one, switches mid-chat and the new one gets the earlier messages", async () => {
  const { dir, e, a, received } = await setup();
  const log2 = join(dir, "agent2.jsonl");
  const s = e.settings();
  e.updateSettings({ ai: { ...s.ai, agents: [...(s.ai.agents ?? []), { id: "fake2", name: "Fakey Two", command: process.execPath, args: [FAKE], env: { FAKE_ACP_LOG: log2 } }] } });
  e.addAgentProfile({ id: "pal", name: "Pal", brain: { kind: "external", agent: "fake" } });
  // Only the user's own commands set harnesses, and each must be an agent on this device.
  assert.throws(() => e.setAgentHarnesses("pal", [{ agent: "nope", name: "Nope" }]), /no agent "nope"/);
  e.setAgentHarnesses("pal", [{ agent: "fake", name: "Hermes" }, { agent: "fake2", name: "Antigravity" }]);

  // A new chat offers the harness picker first, on the profile's own agent.
  const before = await a.controls(null, "pal");
  assert.deepEqual(before.controls[0], { id: "harness", name: "Harness", category: "harness", currentValue: "fake", options: [{ value: "fake", name: "Hermes" }, { value: "fake2", name: "Antigravity" }] });
  assert.equal((await a.controls(null, "pal", false, "fake2")).controls[0].currentValue, "fake2");

  // Picked before the first message, it goes with that message.
  const conv = a.createConversation(null, "pal");
  await a.send(conv.id, { text: "hello", controls: { harness: "fake2" } });
  const received2 = () => readFileSync(log2, "utf8").trim().split("\n").map((l) => JSON.parse(l));
  assert.equal(received2().filter((x) => x.method === "session/prompt").length, 1);
  assert.equal(received().filter((x) => x.method === "session/prompt").length, 0, "the first harness never got it");
  assert.equal(a.conversation(conv.id).model, "agent:fake2");

  // Switching mid-chat: the next message opens a session in the other harness, with the chat so far as text.
  const c = await a.setControl(conv.id, "harness", "fake");
  assert.equal(c.controls[0].currentValue, "fake");
  const reply = (await a.send(conv.id, { text: "still there?" })).content as AssistantContent;
  const p = received().find((x) => x.method === "session/prompt");
  const sent = p.params.prompt.map((b: any) => b.text ?? "").join("\n");
  assert.match(sent, /<earlier-in-this-chat>[\s\S]*User: hello[\s\S]*Pal: Hello!/);
  assert.match(sent, /still there\?/);
  assert.match((reply.items[0] as any).text, /new session/);
  await assert.rejects(a.setControl(conv.id, "harness", "nope"), /isn't one of Pal's harnesses/);

  // The profile's agent entries stay while a harness uses them.
  e.setAgentHarnesses("pal", []);
  assert.equal((await a.controls(null, "pal")).controls.some((x) => x.id === "harness"), false);

  // One-click harness toggle works across Hermes, Antigravity, Claude Code, Codex and Gemini CLI, adding/pruning entries.
  e.setAgentBrain("pal", { kind: "hermes", profile: "pal" });
  const toggled = e.toggleAgentHarness("pal", "antigravity", { enabled: true });
  assert.equal(toggled.brain.kind, "external");
  assert.deepEqual(
    (toggled.brain as any).harnesses.map((h: any) => h.name),
    ["Hermes", "Antigravity"],
  );
  const withClaude = e.toggleAgentHarness("pal", "claude", { enabled: true });
  const withCodex = e.toggleAgentHarness("pal", "codex", { enabled: true });
  assert.deepEqual(
    (withClaude.brain as any).harnesses.map((h: any) => h.name),
    ["Hermes", "Antigravity", "Claude Code"],
  );
  assert.deepEqual(
    (withCodex.brain as any).harnesses.map((h: any) => h.name),
    ["Hermes", "Antigravity", "Claude Code", "Codex"],
  );
  assert.ok(e.settings().ai.agents?.some((x) => x.command === "agy" && x.preset === "antigravity"));
  assert.ok(e.settings().ai.agents?.some((x) => x.command === "claude-agent-acp" && x.preset === "claude"));
  assert.ok(e.settings().ai.agents?.some((x) => x.command === "codex-acp" && x.preset === "codex"));
  e.toggleAgentHarness("pal", "antigravity", { enabled: false });
  e.toggleAgentHarness("pal", "claude", { enabled: false });
  const off = e.toggleAgentHarness("pal", "codex", { enabled: false });
  assert.equal((off.brain as any).harnesses, undefined);
  assert.equal(e.settings().ai.agents?.some((x) => x.command === "agy" || x.command === "claude-agent-acp" || x.command === "codex-acp"), false);

  // Starting from Claude Code as main brain, promoting Codex to default, and disabling the primary harness.
  e.setAgentBrain("pal", { kind: "agent", preset: "claude" });
  const ccCodex = e.toggleAgentHarness("pal", "codex", { enabled: true });
  assert.deepEqual(
    (ccCodex.brain as any).harnesses.map((h: any) => h.name),
    ["Claude Code", "Codex"],
  );
  assert.throws(() => e.toggleAgentHarness("pal", "claude", { enabled: true }), /already runs in Claude Code/);
  const promoted = e.setDefaultAgentHarness("pal", "codex");
  assert.equal((promoted.brain as any).via, "codex");
  assert.deepEqual(
    (promoted.brain as any).harnesses.map((h: any) => h.name),
    ["Codex", "Claude Code"],
  );
  const droppedDefault = e.toggleAgentHarness("pal", "codex", { enabled: false });
  assert.equal((droppedDefault.brain as any).via, "claude");
  assert.equal((droppedDefault.brain as any).harnesses, undefined);
  assert.throws(() => e.toggleAgentHarness("pal", "claude", { enabled: false }), /at least one harness/);
  e.close();
});

test("acp: trailing session/load replay updates are drained before the next prompt turn", async () => {
  const { e, a } = await setup({ FAKE_ACP_LOAD: "1", FAKE_ACP_LATE_REPLAY: "1" });
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  a.closeAgents();
  const c = (await a.send(conv.id, { text: "say fresh reply" })).content as AssistantContent;
  assert.equal(c.text, "fresh reply");
  assert.equal(c.items.some((i) => i.type === "tool" && i.label === "Old step"), false, "trailing replay tool call must not leak into next turn");
  e.close();
});

test("acp: Claude Code / Codex _session/steering injects mid-turn when advertised", async () => {
  const { e, a, received } = await setup({ FAKE_ACP_STEER: "0", FAKE_ACP_META_STEER: "1" });
  const conv = chat(e, a, "fake");
  let turnId = "";
  const events: AgentEvent[] = [];
  const done = a.send(conv.id, { text: "work" }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    events.push(ev);
  });
  assert.ok(await waitFor(() => events.some((x) => x.type === "text")));
  assert.equal(await a.steer(turnId, "switch to codex"), true);
  const c = (await done).content as AssistantContent;
  assert.deepEqual(c.items.map((i) => i.type), ["tool", "text", "steer", "text"]);
  assert.equal((c.items[3] as any).text, "Changed course: switch to codex");
  const req = received().find((x) => x.method === "_session/steering");
  assert.ok(req, "used _session/steering method");
  assert.equal(req.params.prompt[0].text, "switch to codex");
  assert.equal(req.params._meta?.steering?.idleBehavior, "promptRequired");
  e.close();
});

test("acp: missing Claude Code / Codex adapter surfaces the install command", async () => {
  const { e, a } = await setup();
  const s = e.settings();
  e.updateSettings({
    ai: {
      ...s.ai,
      agents: [...(s.ai.agents ?? []), { id: "missing-claude", name: "Claude Code", command: "nonexistent-claude-agent-acp-xyz", args: [], preset: "claude" }],
    },
  });
  const conv = chat(e, a, "missing-claude");
  const r = (await a.send(conv.id, { text: "hello" })).content as AssistantContent;
  assert.match(r.error ?? "", /npm install -g @agentclientprotocol\/claude-agent-acp/);
  e.close();
});

test("acp: Antigravity-style prompt-steer sends a plain concurrent session/prompt and chains the turn", async () => {
  const { e, a, received } = await setup({ FAKE_ACP_STEER: "0", FAKE_ACP_PROMPT_STEER: "1" });
  const conv = chat(e, a, "fake");
  let turnId = "";
  const events: AgentEvent[] = [];
  const done = a.send(conv.id, { text: "work" }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    events.push(ev);
  });
  assert.ok(await waitFor(() => events.some((x) => x.type === "text")));
  assert.equal(await a.steer(turnId, "say banana instead"), true);
  const c = (await done).content as AssistantContent;
  assert.deepEqual(c.items.map((i) => i.type), ["tool", "text", "steer", "text"]);
  assert.equal((c.items[3] as any).text, "Changed course: say banana instead");
  const prompts = received().filter((x) => x.method === "session/prompt");
  assert.equal(prompts.at(-1).params.prompt[0].text, "say banana instead", "no /steer prefix for prompt-steer agents");
  e.close();
});

test("acp: tool calls left in_progress after end_turn surface as live background tasks and clear on completion", async (t) => {
  const gateDir = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-acp-bg-"));
  const gate = join(gateDir, "release");
  t.after(() => rmSync(gateDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const { e, a } = await setup({ FAKE_BG_FILE: gate });
  const conv = chat(e, a, "fake");
  const events: AgentEvent[] = [];
  try {
    await a.send(conv.id, { text: "background" }, (ev) => events.push(ev));

    const taskEvent = events.find((ev) => ev.type === "tasks");
    assert.ok(taskEvent && taskEvent.type === "tasks");
    assert.equal(taskEvent.tasks.length, 1);
    assert.equal(taskEvent.tasks[0].id, "bg1");
    assert.equal(taskEvent.tasks[0].title, "Building bundle");

    const active = a.backgroundTasks(conv.id);
    assert.equal(active.length, 1);
    assert.equal(active[0].title, "Building bundle");

    const updates: number[] = [];
    const stop = a.followTasks(conv.id, (tasks) => updates.push(tasks.length));
    try {
      assert.equal(updates[0], 1, "subscriber gets current background tasks immediately");
      writeFileSync(gate, "1");
      assert.ok(await waitFor(() => a.backgroundTasks(conv.id).length === 0, 3000));
      assert.equal(updates.at(-1), 0, "subscriber is notified when the background task finishes");
    } finally {
      stop();
    }
  } finally {
    e.close();
  }
});

test("hermes background tasks: reads live async_delegations subagents and processes.json, ignoring dead PIDs", async (t) => {
  const { mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { DatabaseSync } = await import("node:sqlite");
  const { hermesBackgroundTasks } = await import("../src/core/hermes-tasks.ts");
  const root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-hermes-bg-"));
  t.after(() => rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 }));
  const prof = join(root, "profiles", "tutor");
  mkdirSync(prof, { recursive: true });
  const db = new DatabaseSync(join(prof, "state.db"));
  db.exec(`
    CREATE TABLE async_delegations (
      delegation_id TEXT PRIMARY KEY,
      origin_session TEXT NOT NULL,
      origin_ui_session_id TEXT NOT NULL DEFAULT '',
      parent_session_id TEXT,
      state TEXT NOT NULL,
      dispatched_at REAL NOT NULL,
      completed_at REAL,
      updated_at REAL NOT NULL,
      owner_pid INTEGER,
      task_json TEXT,
      origin_session_id TEXT
    );
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      title TEXT,
      parent_session_id TEXT,
      started_at REAL,
      ended_at REAL
    );
  `);
  const nowSec = Date.now() / 1000;
  const sid = "local-abc123";
  // Live delegation with 2 children: 1 finished, 1 still running
  db.prepare("INSERT INTO async_delegations (delegation_id, origin_session, parent_session_id, state, dispatched_at, updated_at, owner_pid, task_json, origin_session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "deleg_live1",
    `agent:tutor:local:dm:${sid}`,
    sid,
    "running",
    nowSec - 10,
    nowSec,
    process.pid,
    JSON.stringify({ goal: "2 parallel subagents", goals: ["Render cover A", "Render cover B"] }),
    sid,
  );
  // Stale delegation with an impossible dead PID: must be ignored
  db.prepare("INSERT INTO async_delegations (delegation_id, origin_session, parent_session_id, state, dispatched_at, updated_at, owner_pid, task_json, origin_session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)").run(
    "deleg_dead1",
    `agent:tutor:local:dm:${sid}`,
    sid,
    "running",
    nowSec - 100,
    nowSec - 100,
    9999999,
    JSON.stringify({ goal: "Dead job" }),
    sid,
  );
  db.prepare("INSERT INTO sessions (id, title, parent_session_id, started_at, ended_at) VALUES (?, ?, ?, ?, ?)").run("child_done", "Subagent: Render cover A", sid, nowSec - 9, nowSec - 2);
  db.prepare("INSERT INTO sessions (id, title, parent_session_id, started_at, ended_at) VALUES (?, ?, ?, ?, ?)").run("child_run", "Subagent: Render cover B", sid, nowSec - 9, null);
  db.close();

  writeFileSync(
    join(prof, "processes.json"),
    JSON.stringify([
      { task_id: "proc_live", command: "blender -b scene.blend", pid: process.pid, started_at: nowSec - 5, parent_session_id: sid },
      { task_id: "proc_other", command: "other chat cmd", pid: process.pid, started_at: nowSec - 5, parent_session_id: "local-other" },
    ]),
  );

  const def = { id: "tutor", name: "Tutor", command: "hermes", args: ["-p", "tutor", "acp"], preset: "hermes" as const, env: { HERMES_HOME: root } };
  const tasks = hermesBackgroundTasks(def, sid);
  assert.deepEqual(
    tasks.map((x) => ({ id: x.id, kind: x.kind, title: x.title })),
    [
      { id: "child_run", kind: "subagent", title: "Render cover B" },
      { id: "proc_live", kind: "execute", title: "blender -b scene.blend" },
    ],
  );
});

test("hermes background tasks (batched): matches single-conversation semantics and powers backgroundConversationIds()", async (t) => {
  const { mkdirSync, rmSync, writeFileSync } = await import("node:fs");
  const { DatabaseSync } = await import("node:sqlite");
  const { hermesBackgroundSessions, hermesBackgroundTasks, hermesHasBackgroundTask } = await import("../src/core/hermes-tasks.ts");
  const { createApp } = await import("../src/server/app.ts");
  const root = mkdtempSync(join(process.env.TMPDIR ?? tmpdir(), "etude-hermes-batch-"));
  let e: Etude | null = null;
  t.after(() => {
    try {
      e?.close();
    } finally {
      rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 50 });
    }
  });

  const prof = join(root, "profiles", "helper");
  mkdirSync(prof, { recursive: true });
  const db = new DatabaseSync(join(prof, "state.db"));
  db.exec(`
    CREATE TABLE async_delegations (
      delegation_id TEXT PRIMARY KEY,
      origin_session TEXT NOT NULL,
      parent_session_id TEXT,
      state TEXT NOT NULL,
      dispatched_at REAL NOT NULL,
      updated_at REAL NOT NULL,
      owner_pid INTEGER,
      task_json TEXT,
      origin_session_id TEXT
    );
    CREATE TABLE sessions (
      id TEXT PRIMARY KEY,
      title TEXT,
      parent_session_id TEXT,
      started_at REAL,
      ended_at REAL
    );
  `);
  const nowSec = Date.now() / 1000;
  const ins = db.prepare(
    "INSERT INTO async_delegations (delegation_id, origin_session, parent_session_id, state, dispatched_at, updated_at, owner_pid, task_json, origin_session_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)",
  );
  // 1. Live match via parent_session_id (running)
  ins.run("d_parent", "unrelated:origin", "sid-parent", "running", nowSec - 10, nowSec, process.pid, JSON.stringify({ goal: "A" }), null);
  // 2. Live match via origin_session_id (finalizing)
  ins.run("d_origin_id", "unrelated:origin2", null, "finalizing", nowSec - 10, nowSec, process.pid, JSON.stringify({ goal: "B" }), "sid-origin-id");
  // 3. Live match via origin_session substring
  ins.run("d_origin_sub", "agent:helper:local:dm:sid-origin-sub", null, "running", nowSec - 10, nowSec, process.pid, JSON.stringify({ goal: "C" }), null);
  // 4. Dead owner_pid: must be ignored
  ins.run("d_dead", "agent:helper:local:dm:sid-dead-deleg", "sid-dead-deleg", "running", nowSec - 10, nowSec, 9999999, JSON.stringify({ goal: "Dead" }), "sid-dead-deleg");
  // 5. Completed state: must be ignored
  ins.run("d_done", "agent:helper:local:dm:sid-completed", "sid-completed", "completed", nowSec - 10, nowSec, process.pid, JSON.stringify({ goal: "Done" }), "sid-completed");
  db.close();

  writeFileSync(
    join(prof, "processes.json"),
    JSON.stringify([
      { task_id: "p_parent", command: "sleep 10", pid: process.pid, started_at: nowSec - 5, parent_session_id: "sid-proc-parent" },
      { task_id: "p_key", command: "sleep 20", pid: process.pid, started_at: nowSec - 5, session_key: "agent:helper:local:dm:sid-proc-key" },
      { task_id: "p_dead", command: "stale", pid: 9999999, started_at: nowSec - 5, parent_session_id: "sid-proc-dead", session_key: "sid-proc-dead" },
      { command: "no-id-entry", parent_session_id: "sid-proc-noid" },
    ]),
  );

  const def = { id: "helper", name: "Helper", command: "hermes", args: ["-p", "helper", "acp"], preset: "hermes" as const, env: { HERMES_HOME: root } };
  const snap = hermesBackgroundSessions(def);
  assert.equal(snap.hasAny, true);

  const allSids = [
    "sid-parent",
    "sid-origin-id",
    "sid-origin-sub",
    "sid-dead-deleg",
    "sid-completed",
    "sid-proc-parent",
    "sid-proc-key",
    "sid-proc-dead",
    "sid-proc-noid",
    "sid-idle",
    "",
  ];
  for (const sid of allSids) {
    assert.equal(
      hermesHasBackgroundTask(snap, sid),
      hermesBackgroundTasks(def, sid).length > 0,
      `batched match must equal single-conversation check for ${JSON.stringify(sid)}`,
    );
  }
  assert.equal(hermesHasBackgroundTask(snap, "sid-parent"), true);
  assert.equal(hermesHasBackgroundTask(snap, "sid-origin-id"), true);
  assert.equal(hermesHasBackgroundTask(snap, "sid-origin-sub"), true);
  assert.equal(hermesHasBackgroundTask(snap, "sid-proc-parent"), true);
  assert.equal(hermesHasBackgroundTask(snap, "sid-proc-key"), true);
  assert.equal(hermesHasBackgroundTask(snap, "sid-dead-deleg"), false);
  assert.equal(hermesHasBackgroundTask(snap, "sid-completed"), false);
  assert.equal(hermesHasBackgroundTask(snap, "sid-proc-dead"), false);
  assert.equal(hermesHasBackgroundTask(snap, "sid-proc-noid"), false);
  assert.equal(hermesHasBackgroundTask(snap, "sid-idle"), false);

  // Missing profile directory and non-Hermes definitions return empty snapshots silently
  const emptyDef = { id: "missing", name: "Missing", command: "hermes", args: ["-p", "nope", "acp"], preset: "hermes" as const, env: { HERMES_HOME: root } };
  assert.equal(hermesBackgroundSessions(emptyDef).hasAny, false);
  const nonHermes = { id: "other", name: "Other", command: "claude-agent-acp", args: [] };
  assert.equal(hermesBackgroundSessions(nonHermes).hasAny, false);

  // Verify Agent.backgroundConversationIds() and GET /api/agent/conversations equivalence
  const etudeDir = join(root, "etude");
  mkdirSync(etudeDir, { recursive: true });
  e = await Etude.open(join(etudeDir, "etude.db"), { home: etudeDir });
  e.updateSettings({ ai: { ...e.settings().ai, assistantEnabled: true, agents: [def, emptyDef] } });
  const a = agentFor(e);
  // Wait for Agent's async hermes-tasks module import to settle
  assert.ok(await waitFor(() => a.backgroundTasks("nonexistent").length === 0 && (a as any).hermesTasksMod !== null, 2000));

  const convBySid = new Map<string, string>();
  for (const sid of allSids.filter(Boolean)) {
    const c = chat(e, a, def.id);
    a.store.run("UPDATE agent_conversations SET acp_agent = ?, acp_session = ? WHERE id = ?", def.id, sid, c.id);
    convBySid.set(sid, c.id);
  }
  // Also add a conversation with no acp_session and one on an empty profile
  const plainConv = a.createConversation();
  const emptyProfConv = chat(e, a, emptyDef.id);
  a.store.run("UPDATE agent_conversations SET acp_agent = ?, acp_session = ? WHERE id = ?", emptyDef.id, "sid-parent", emptyProfConv.id);

  const expectedIds = new Set(
    [...convBySid.values(), plainConv.id, emptyProfConv.id].filter((id) => a.backgroundTasks(id).length > 0),
  );
  const batchedIds = a.backgroundConversationIds();
  assert.deepEqual(new Set(batchedIds), expectedIds);
  assert.equal(batchedIds.length, 5);

  const app = createApp(e);
  const res = await app.request("/api/agent/conversations");
  assert.equal(res.status, 200);
  const body = (await res.json()) as { conversations: { id: string }[]; background: string[] };
  assert.deepEqual(
    body.background,
    body.conversations.filter((c) => expectedIds.has(c.id)).map((c) => c.id),
  );
});

test("acp: an agent works in its folder; a folder that's gone says so", async () => {
  const { e, a, dir, received } = await setup();
  const work = join(dir, "project");
  (await import("node:fs")).mkdirSync(work);
  const agents = e.settings().ai.agents!;
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ ...agents[0], cwd: work }] } });
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  assert.equal(received().find((x) => x.method === "session/new").params.cwd, work);
  a.closeAgents();
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ ...agents[0], cwd: join(dir, "gone") }] } });
  const r = (await a.send(chat(e, a, "fake").id, { text: "hello" })).content as AssistantContent;
  assert.match(r.error ?? "", /doesn't exist on this computer/);
  e.close();
});

test("acp: /clear opens a new session for the chat's next message, without the earlier messages", async () => {
  const { e, a, received } = await setup();
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  const first = a.conversation(conv.id).acpSession;
  assert.ok((await a.controls(conv.id)).commands?.some((c) => c.name === "clear" && c.builtin));
  const prompts = () => received().filter((x) => x.method === "session/prompt");
  const before = prompts().length;
  const events: AgentEvent[] = [];
  const c = (await a.send(conv.id, { text: "/clear" }, (ev) => events.push(ev))).content as AssistantContent;
  assert.equal((c.items[0] as any).tool, "clear");
  assert.equal(prompts().length, before, "/clear isn't sent to the agent");
  assert.ok(events.some((ev) => ev.type === "usage" && ev.usage === null), "/clear clears the live usage ring");
  assert.equal((await a.controls(conv.id)).usage, undefined, "lastUsage ignores messages before /clear");
  await a.send(conv.id, { text: "hello" });
  const last = prompts().at(-1);
  assert.notEqual(last.params.sessionId, first);
  assert.ok(!JSON.stringify(last.params.prompt).includes("earlier-in-this-chat"), "no transcript of the cleared messages");
  e.close();
});

test("acp: large-file diffs trim unchanged prefix/suffix so edits past 60k chars still show with real line numbers", async () => {
  const { diffsOf } = await import("../src/core/agent.ts");
  const lines = Array.from({ length: 2000 }, (_, i) => `line ${String(i + 1).padStart(4, "0")}: ${"x".repeat(40)}`);
  const oldText = lines.join("\n");
  assert.ok(oldText.length > 60_000);
  const edited = [...lines];
  edited[1950] = "line 1951: CHANGED HERE";
  const [d] = diffsOf([{ type: "diff", path: "/p/big.ts", oldText, newText: edited.join("\n") }]);
  assert.equal(d.cut, undefined);
  assert.equal(d.startLine, 1948);
  assert.match(d.newText, /CHANGED HERE/);
  assert.ok(d.oldText!.includes("line 1951: xxxx"));
});

test("acp: cwd pointing to a file (not a folder) is rejected", async () => {
  const { e, a, dir } = await setup();
  const file = join(dir, "not-a-dir.txt");
  (await import("node:fs")).writeFileSync(file, "hi");
  const agents = e.settings().ai.agents!;
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ ...agents[0], cwd: file }] } });
  const r = (await a.send(chat(e, a, "fake").id, { text: "hello" })).content as AssistantContent;
  assert.match(r.error ?? "", /doesn't exist on this computer/);
  e.close();
});

test("acp: a slash command on a fresh session doesn't emit a false 'earlier messages as text' note", async () => {
  const { e, a } = await setup();
  const conv = chat(e, a, "fake");
  await a.send(conv.id, { text: "hello" });
  // Restart agent so the chat opens a fresh session on the next turn (fake agent doesn't advertise loadSession).
  a.closeAgents();
  const c = (await a.send(conv.id, { text: "/help decks" })).content as AssistantContent;
  assert.equal(c.text, "helped (1 block)");
  assert.ok(!c.text.includes("earlier messages as text"));
  e.close();
});

test("acp: per-chat cwd overrides agent default, skips mismatched spare session, and switches mid-chat", async () => {
  const { mkdirSync } = await import("node:fs");
  const { e, a, dir, received } = await setup();
  const defaultDir = join(dir, "default-dir");
  const dirA = join(dir, "proj-a");
  const dirB = join(dir, "proj-b");
  mkdirSync(defaultDir);
  mkdirSync(dirA);
  mkdirSync(dirB);
  const agents = e.settings().ai.agents!;
  e.updateSettings({ ai: { ...e.settings().ai, agents: [{ ...agents[0], cwd: defaultDir }] } });

  const profileId = e.addAgentProfile({ name: "Coder", brain: { kind: "external", agent: "fake" } }).id;
  // Warm controls first so a spare session exists for defaultDir; a chat opened in dirA must NOT reuse it.
  await a.controls(null, profileId, true);
  const conv = a.createConversation(null, profileId, dirA);
  assert.equal(conv.cwd, dirA);

  await a.send(conv.id, { text: "hello" });
  const newSessions = () => received().filter((x) => x.method === "session/new");
  assert.equal(newSessions().at(-1).params.cwd, dirA);
  const firstSid = a.conversation(conv.id).acpSession;
  assert.ok(firstSid);

  // Switch folder mid-chat: resets acp_session and next turn starts a fresh session in dirB.
  const moved = a.setConversationCwd(conv.id, dirB);
  assert.equal(moved.cwd, dirB);
  assert.equal(moved.acpSession, undefined);

  await a.send(conv.id, { text: "hello" });
  assert.equal(newSessions().at(-1).params.cwd, dirB);
  assert.notEqual(a.conversation(conv.id).acpSession, firstSid);
  const lastPrompt = received().filter((x) => x.method === "session/prompt").at(-1);
  assert.ok(lastPrompt.params.prompt.some((b: any) => typeof b.text === "string" && b.text.includes(dirB)));

  // Clear folder override: falls back to the agent's defaultDir (reusing the waiting defaultDir spare session!).
  const reset = a.setConversationCwd(conv.id, null);
  assert.equal(reset.cwd, undefined);
  await a.send(conv.id, { text: "hello" });
  const resetSid = a.conversation(conv.id).acpSession;
  assert.ok(resetSid);
  assert.notEqual(resetSid, firstSid);
  // The session used after reset must be the one opened with defaultDir (reused from the initial warm spare).
  assert.equal(newSessions()[0].params.cwd, defaultDir);
  assert.equal(received().filter((x) => x.method === "session/prompt").at(-1).params.sessionId, resetSid);
  // Opening a fresh chat after the spare is consumed creates a new session in defaultDir.
  const conv2 = a.createConversation(null, profileId);
  await a.send(conv2.id, { text: "hello" });
  assert.equal(newSessions().at(-1).params.cwd, defaultDir);
  e.close();
});

test("acp: per-chat cwd validation, HTTP routes, and CLI commands", async () => {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { createApp } = await import("../src/server/app.ts");
  const { e, a, dir, received } = await setup();
  const proj = join(dir, "workspace");
  const proj2 = join(dir, "workspace-2");
  const file = join(dir, "plain.txt");
  mkdirSync(proj);
  mkdirSync(proj2);
  writeFileSync(file, "not a directory");

  const profileId = e.addAgentProfile({ name: "Coder", brain: { kind: "external", agent: "fake" } }).id;
  // Model-brain profile (Minimi) rejects cwd.
  assert.throws(() => a.createConversation(null, "minimi", proj), /only external agents/);
  // Missing folder or file rejected.
  assert.throws(() => a.checkCwd(join(dir, "missing")), /not an existing folder/);
  assert.throws(() => a.checkCwd(file), /not an existing folder/);

  // HTTP: checkCwd, create with cwd, patch cwd, clear cwd.
  const app = createApp(e);
  const checkOk = await app.request("/api/agent/cwd/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: proj }) });
  assert.equal(checkOk.status, 200);
  assert.equal((await checkOk.json()).path, proj);

  const checkBad = await app.request("/api/agent/cwd/check", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: file }) });
  assert.equal(checkBad.status, 400);

  const created = await app.request("/api/agent/conversations", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ model: null, profile: profileId, cwd: proj }),
  });
  assert.equal(created.status, 200);
  const conv = await created.json();
  assert.equal(conv.cwd, proj);

  const patched = await app.request(`/api/agent/conversations/${conv.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd: proj2 }),
  });
  assert.equal(patched.status, 200);
  assert.equal((await patched.json()).cwd, proj2);

  const cleared = await app.request(`/api/agent/conversations/${conv.id}`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ cwd: null }),
  });
  assert.equal(cleared.status, 200);
  assert.equal((await cleared.json()).cwd, undefined);

  // CLI: `agent ask --cwd`, `agent cwd`, and guard refusal for agent/mcp callers.
  const runJson = async (argv: string[], opts?: { agent?: boolean; mcp?: boolean }) => {
    let out = "";
    let err = "";
    const code = await run(argv, { stdout: (x) => (out += x), stderr: (x) => (err += x), stdin: () => "", isTTY: false, env: process.env }, { etude: e, ...opts });
    return { code, out: out ? JSON.parse(out) : null, err };
  };

  const askRes = await runJson(["agent", "ask", "--profile", profileId, "--cwd", proj, "hello"]);
  assert.equal(askRes.code, 0, askRes.err);
  assert.equal(askRes.out.cwd, proj);
  assert.equal(received().filter((x) => x.method === "session/new").at(-1).params.cwd, proj);

  const setRes = await runJson(["agent", "cwd", askRes.out.conversation, proj2]);
  assert.equal(setRes.code, 0, setRes.err);
  assert.equal(setRes.out.cwd, proj2);

  const blockedMcp = await runJson(["agent", "cwd", askRes.out.conversation, proj], { mcp: true });
  assert.notEqual(blockedMcp.code, 0);

  const clearRes = await runJson(["agent", "cwd", askRes.out.conversation, "none"]);
  assert.equal(clearRes.code, 0, clearRes.err);
  assert.equal(clearRes.out.cwd, undefined);
  e.close();
});

test("acp elicitation: single-select works even under permission=allow, preserves original const, pairs custom answer", async () => {
  const { e, a, received } = await setup();
  a.setPermission("allow");
  const conv = chat(e, a, "fake");
  let turnId = "";
  let waiting: any = null;
  const done = a.send(conv.id, { text: "elicit", view: {} }, (ev) => {
    if (ev.type === "start") turnId = ev.turnId;
    if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
  });
  assert.ok(await waitFor(() => !!waiting));
  assert.equal(waiting.status, "waiting");
  assert.equal(waiting.tool, "ask_question");
  assert.equal(waiting.question.fields.length, 1);
  const f = waiting.question.fields[0];
  assert.equal(f.key, "question_0");
  assert.equal(f.kind, "single");
  assert.equal(f.otherKey, "question_0_custom");
  assert.equal(f.options[0].value, "basic (Recommended)");
  assert.equal(f.options[0].label, "Basic");
  assert.equal(f.options[0].recommended, true);
  assert.equal(f.options[0].preview, "Q: Bonjour\nA: Hello");

  assert.throws(() => a.answerQuestion(turnId, waiting.id, { action: "accept", content: { question_0: "bogus" } }), /invalid question response/);
  assert.equal(a.answerQuestion(turnId, waiting.id, { action: "accept", content: { question_0: "basic (Recommended)" } }), true);

  const c = (await done).content as AssistantContent;
  assert.equal(c.text, 'elicited:{"action":"accept","content":{"question_0":"basic (Recommended)"}}');
  const step = c.items.find((i) => i.type === "tool") as any;
  assert.equal(step.status, "done");
  assert.equal(step.chose, "Basic");
  assert.equal(step.question, undefined);
  assert.deepEqual(received().filter((x) => x.elicitation).at(-1).elicitation, { action: "accept", content: { question_0: "basic (Recommended)" } });
  e.close();
});

test("acp elicitation: multi-select + Other, decline, stop cancel, $/cancel_request, CLI autoConfirm, and follow() replay", async () => {
  const { e, a, received } = await setup({ FAKE_CANCEL_MS: "80" });
  const conv = chat(e, a, "fake");

  // 1. Multi-select + 2nd question + Other text.
  {
    let turnId = "";
    let waiting: any = null;
    const done = a.send(conv.id, { text: "elicit-multi", view: {} }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    assert.equal(waiting.question.fields.length, 2);
    assert.equal(waiting.question.fields[0].kind, "multi");
    assert.equal(waiting.question.fields[0].otherKey, "topics_other");
    assert.equal(waiting.question.fields[1].kind, "single");
    assert.equal(waiting.question.fields[1].options[1].recommended, true);
    assert.equal(waiting.question.fields[1].options[1].label, "Steady");
    assert.equal(
      a.answerQuestion(turnId, waiting.id, {
        action: "accept",
        content: { topics: ["verbs", "idioms"], topics_other: "pronunciation", pace: "steady" },
      }),
      true,
    );
    const c = (await done).content as AssistantContent;
    assert.match(c.text, /^elicited-multi:/);
    const payload = JSON.parse(c.text.slice("elicited-multi:".length));
    assert.deepEqual(payload, {
      action: "accept",
      content: { topics: ["verbs", "idioms"], topics_other: "pronunciation", pace: "steady" },
    });
    const step = c.items.find((i) => i.type === "tool") as any;
    assert.equal(step.status, "done");
  }

  // 2. Decline / skip.
  {
    let turnId = "";
    let waiting: any = null;
    const done = a.send(conv.id, { text: "elicit", view: {} }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    assert.equal(a.answerQuestion(turnId, waiting.id, { action: "decline" }), true);
    const c = (await done).content as AssistantContent;
    assert.equal(c.text, 'elicited:{"action":"decline"}');
    const step = c.items.find((i) => i.type === "tool") as any;
    assert.equal(step.status, "denied");
    assert.equal(step.chose, undefined);
    assert.equal(step.skipped, true);
  }

  // 3. Cancel via stop() while waiting.
  {
    let turnId = "";
    let waiting: any = null;
    const done = a.send(conv.id, { text: "elicit", view: {} }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    assert.equal(a.stop(turnId), true);
    const c = (await done).content as AssistantContent;
    assert.equal(c.stopped, true);
    assert.deepEqual(received().filter((x) => x.elicitation).at(-1).elicitation, { action: "cancel" });
  }

  // 4. Agent-initiated $/cancel_request aborts the pending elicitation cleanly.
  {
    const c = (await a.send(conv.id, { text: "elicit-cancel", view: {} })).content as AssistantContent;
    assert.equal(c.text, "elicit-cancelled:cancel");
    const step = c.items.find((i) => i.type === "tool") as any;
    assert.equal(step.status, "denied");
    assert.equal(step.question, undefined);
  }

  // 5. Non-interactive CLI autoConfirm declines immediately without blocking.
  {
    const c = (await a.send(conv.id, { text: "elicit", autoConfirm: true })).content as AssistantContent;
    assert.equal(c.text, 'elicited:{"action":"decline"}');
    // A client with no screen attached can't answer either, so it declines too instead of waiting forever.
    const headless = (await a.send(conv.id, { text: "elicit" })).content as AssistantContent;
    assert.equal(headless.text, 'elicited:{"action":"decline"}');
  }

  // 6. follow() replay preserves question payload for a reloaded window.
  {
    let turnId = "";
    let waiting: any = null;
    const done = a.send(conv.id, { text: "elicit", view: {} }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    const replayed: AgentEvent[] = [];
    const unsub = a.follow(turnId, (ev, replay) => {
      if (replay) replayed.push(ev);
    });
    assert.ok(unsub);
    const replayedConfirm = replayed.find((ev) => ev.type === "confirm") as any;
    assert.ok(replayedConfirm?.item?.question);
    assert.equal(replayedConfirm.item.question.fields[0].key, "question_0");
    assert.equal(a.answerQuestion(turnId, replayedConfirm.item.id, { action: "accept", content: { question_0_custom: "audio cards" } }), true);
    const c = (await done).content as AssistantContent;
    assert.equal(c.text, 'elicited:{"action":"accept","content":{"question_0_custom":"audio cards"}}');
    unsub();
  }

  // 7. Reusing a toolCallId clears writes, sets tool=ask_question, ignores in_progress tool_call_update while waiting, and ignores elicitation/complete.
  {
    let turnId = "";
    let waiting: any = null;
    const eventsAfterConfirm: AgentEvent[] = [];
    const done = a.send(conv.id, { text: "elicit-reuse", view: {} }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (waiting) eventsAfterConfirm.push(ev);
      if (ev.type === "confirm" && ev.item.question) waiting = ev.item;
    });
    assert.ok(await waitFor(() => !!waiting));
    assert.equal(waiting.id, "el-reuse");
    assert.equal(waiting.tool, "ask_question");
    assert.equal(waiting.writes, undefined);
    assert.equal(waiting.status, "waiting");
    assert.equal(waiting.label, "Confirm target deck");
    // Wait past the 20ms in_progress tool_call_update sent by the fake agent while still waiting.
    await new Promise((r) => setTimeout(r, 80));
    assert.equal(eventsAfterConfirm.some((ev) => ev.type === "tool_start" || ev.type === "tool_end"), false, "tool_call_update must not emit tool events while waiting");
    assert.equal(waiting.status, "waiting");
    assert.equal(waiting.label, "Confirm target deck");
    assert.equal(a.answerQuestion(turnId, waiting.id, { action: "accept", content: { deck: "Spanish" } }), true);
    const c = (await done).content as AssistantContent;
    assert.equal(c.text, 'reused:{"action":"accept","content":{"deck":"Spanish"}}');
    const step = c.items.find((i) => i.type === "tool" && i.id === "el-reuse") as any;
    assert.equal(step.tool, "ask_question");
    assert.equal(step.status, "done");
    assert.equal(step.chose, "Spanish");
    assert.equal(step.label, "Confirm target deck");
    assert.equal(step.writes, undefined);
  }

  // Two consecutive forms from the same tool must keep independent answers and card identities.
  {
    let turnId = "";
    const ids: string[] = [];
    const done = a.send(conv.id, { text: "elicit-twice", view: {} }, (ev) => {
      if (ev.type === "start") turnId = ev.turnId;
      if (ev.type !== "confirm" || !ev.item.question) return;
      ids.push(ev.item.id);
      a.answerQuestion(turnId, ev.item.id, { action: "accept", content: { language: ids.length === 1 ? "French" : "English" } });
    });
    const c = (await done).content as AssistantContent;
    assert.equal(new Set(ids).size, 2);
    assert.deepEqual(c.items.filter((i) => i.type === "tool").map((i) => [i.label, i.chose]), [
      ["Front language", "French"],
      ["Back language", "English"],
    ]);
  }

  // Non-form elicitation (mode: "url") is declined automatically.
  {
    const c = (await a.send(conv.id, { text: "elicit-url" })).content as AssistantContent;
    assert.equal(c.text, "url-elicit:decline");
  }

  e.close();
});
