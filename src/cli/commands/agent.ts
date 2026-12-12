import { agentFor, AgentError, type AgentEvent, type AgentMessage, type AssistantContent, type Conversation, type UserContent } from "../../core/agent.ts";
import { command, group, CliError } from "../registry.ts";

group({ name: "agent", summary: "The in-app assistant: ask it to change your collection, list and manage its conversations", defaultVerb: "list" });

const agentError = (e: unknown) => {
  if (!(e instanceof AgentError)) return e;
  return new CliError(e.message, e.status === 404 ? "not_found" : e.status === 409 ? "conflict" : "validation", e.code ? { code: e.code, provider: e.provider } : undefined);
};

command({
  name: "agent readiness",
  summary: "Check whether the assistant can answer without contacting a provider or starting an external agent.",
  flags: [
    { name: "conversation", type: "string", short: "c", description: "Use this conversation's profile and model.", placeholder: "ID" },
    { name: "profile", type: "string", short: "p", description: "Profile for a new chat (default: the default profile).", placeholder: "ID" },
    { name: "model", type: "string", short: "m", description: "Model ref to check instead of the selected model.", placeholder: "REF" },
    { name: "harness", type: "string", description: "Harness id for an external profile.", placeholder: "ID" },
  ],
  examples: ["etude agent readiness", "etude agent readiness --profile tutor"],
  output: "{ status: off | unconfigured | ready | unavailable | error, reason? }",
  run: (ctx) => agentFor(ctx.e).readiness(ctx.flags.conversation, ctx.flags.profile, ctx.flags.model, ctx.flags.harness),
});

command({
  name: "agent ask",
  summary: "Send a message to the assistant and wait for its reply. It can run Etude commands on the collection.",
  description:
    "Starts a new conversation unless --conversation is given. Destructive commands the assistant wants to run are denied unless --yes is given. The collection is snapshotted before the reply's first write, so `etude agent undo` can put it back. Progress (each command it runs) goes to stderr.",
  args: [{ name: "message", description: "What to ask.", required: true, variadic: true }],
  flags: [
    { name: "conversation", type: "string", short: "c", description: "Continue this conversation.", placeholder: "ID" },
    { name: "profile", type: "string", short: "p", description: "Who to talk to, a profile id from `etude agents` (default: the default profile). Only for a new conversation.", placeholder: "ID" },
    { name: "model", type: "string", short: "m", description: "Model ref for a profile whose brain is a model: chatgpt:<model>, openrouter:<model> or custom:<model>. Default: the conversation's, then the profile's, then the last used, then the agent setting, then the feedback model.", placeholder: "REF" },
    { name: "attach", type: "string", multiple: true, description: "Attach a file (image, PDF, text, .apkg). Repeat for several.", placeholder: "FILE" },
    { name: "cwd", type: "string", description: "For an external agent: working folder on this computer for this chat (a full path or ~/…, or `none` to use the agent's default).", placeholder: "DIR" },
    { name: "yes", type: "boolean", short: "y", description: "Allow destructive commands without asking." },
  ],
  writes: true,
  examples: ['etude agent ask "make a deck from these notes" --attach notes.md', 'etude agent ask -c 1a2b3c4d "now move it under Languages"', 'etude agent ask --profile tutor --cwd ~/Projects/my-app "inspect this repo"', 'etude agent ask --model openrouter:deepseek/deepseek-v4.1-flash-1017 "switch to the Nord theme"'],
  output: "{ conversation, profile, cwd?, reply, commands: [{ command, status, exit }], changed, canUndo, model, ms, error? }",
  async run(ctx) {
    const a = agentFor(ctx.e);
    try {
      a.assertEnabled();
      const cwdArg = ctx.flags.cwd !== undefined ? (["", "none", "null"].includes(String(ctx.flags.cwd).trim()) ? null : String(ctx.flags.cwd)) : undefined;
      let conv = ctx.flags.conversation ? a.conversation(ctx.flags.conversation) : a.createConversation(ctx.flags.model ?? null, ctx.flags.profile ?? null, cwdArg ?? null);
      if (ctx.flags.conversation && cwdArg !== undefined) conv = { ...conv, ...a.setConversationCwd(conv.id, cwdArg) };
      const ids: string[] = [];
      for (const f of ctx.flags.attach ?? []) ids.push((await a.addAttachmentFile(conv.id, f)).id);
      const msg = await a.send(conv.id, { text: ctx.args.message.join(" "), attachments: ids, model: ctx.flags.model ?? undefined, autoConfirm: ctx.flags.yes ? true : "deny" }, (e: AgentEvent) => {
        if (e.type === "tool_start" && e.item.tool === "etude_run") ctx.note(`→ ${e.item.label}`);
        if (e.type === "tool_end" && e.item.status !== "done") ctx.note(`  ${e.item.status}${e.item.exit ? ` (exit ${e.item.exit})` : ""}`);
      });
      return replyOut(conv, msg);
    } catch (e) {
      throw agentError(e);
    }
  },
});

command({
  name: "agent edit",
  summary: "Rewrite one of your messages and send it again: the conversation goes back to just before it, and the assistant answers the new words.",
  description:
    "The message and everything after it are removed from the conversation (an external agent starts a new session that gets the earlier messages as text). The message's attachments go again unless --attach is given. Changes the assistant made to the collection stay; use `etude agent undo` first to put them back.",
  args: [
    { name: "id", description: "Conversation id.", required: true },
    { name: "message", description: "The user message to edit (see `agent show`).", required: true },
    { name: "text", description: "The new words.", required: true, variadic: true },
  ],
  flags: [
    { name: "model", type: "string", short: "m", description: "Model ref for a profile whose brain is a model (see `agent ask`).", placeholder: "REF" },
    { name: "attach", type: "string", multiple: true, description: "Attach these files instead of the message's own. Repeat for several.", placeholder: "FILE" },
    { name: "yes", type: "boolean", short: "y", description: "Allow destructive commands without asking." },
  ],
  writes: true,
  examples: ['etude agent edit 1a2b3c4d 42 "make it 20 cards, not 10"'],
  output: "{ conversation, profile, cwd?, reply, commands: [{ command, status, exit }], changed, canUndo, model, ms, error? }",
  async run(ctx) {
    const a = agentFor(ctx.e);
    try {
      a.assertEnabled();
      const conv = a.conversation(ctx.args.id);
      const id = Number(ctx.args.message);
      const old = conv.messages.find((m) => m.id === id);
      if (!old) throw new CliError(`message ${ctx.args.message} isn't in this conversation`, "not_found");
      if (old.role !== "user") throw new CliError("only your own messages can be edited", "validation");
      let ids = ((old.content as UserContent).attachments ?? []).map((x) => x.id);
      if (ctx.flags.attach?.length) {
        ids = [];
        for (const f of ctx.flags.attach) ids.push((await a.addAttachmentFile(conv.id, f)).id);
      }
      const msg = await a.send(conv.id, { text: ctx.args.text.join(" "), attachments: ids, model: ctx.flags.model ?? undefined, autoConfirm: ctx.flags.yes ? true : "deny", replace: id }, (e: AgentEvent) => {
        if (e.type === "tool_start" && e.item.tool === "etude_run") ctx.note(`→ ${e.item.label}`);
        if (e.type === "tool_end" && e.item.status !== "done") ctx.note(`  ${e.item.status}${e.item.exit ? ` (exit ${e.item.exit})` : ""}`);
      });
      return replyOut(conv, msg);
    } catch (e) {
      throw agentError(e);
    }
  },
});

command({
  name: "agent btw",
  summary: "Ask something on the side of a conversation: a new side chat that knows the conversation as it is now (even mid-reply) answers, and the conversation itself isn't touched.",
  description: "The side chat is a conversation of its own, with the same profile, model and working folder; continue it with `etude agent ask -c <id>`. Destructive commands are denied unless --yes is given.",
  args: [
    { name: "id", description: "The main conversation.", required: true },
    { name: "question", description: "What to ask.", required: true, variadic: true },
  ],
  flags: [{ name: "yes", type: "boolean", short: "y", description: "Allow destructive commands without asking." }],
  writes: true,
  examples: ['etude agent btw 1a2b3c4d "what are you doing right now?"'],
  output: "{ conversation, from, reply, model, ms, error? }",
  async run(ctx) {
    const a = agentFor(ctx.e);
    try {
      const side = a.openSideChat(ctx.args.id);
      const msg = await a.send(side.id, { text: ctx.args.question.join(" "), autoConfirm: ctx.flags.yes ? true : "deny" });
      const c = msg.content as AssistantContent;
      return { conversation: side.id, from: ctx.args.id, reply: c.text, model: c.model, ms: c.ms, ...(c.error ? { error: c.error } : {}) };
    } catch (e) {
      throw agentError(e);
    }
  },
});

function replyOut(conv: Conversation, msg: AgentMessage) {
  const c = msg.content as AssistantContent;
  return {
    conversation: conv.id,
    profile: conv.profile,
    ...(conv.cwd ? { cwd: conv.cwd } : {}),
    reply: c.text,
    commands: c.items.filter((i) => i.type === "tool" && i.tool === "etude_run").map((i: any) => ({ command: i.label, status: i.status, exit: i.exit ?? null })),
    changed: c.changed,
    canUndo: msg.canUndo,
    model: c.model,
    ms: c.ms,
    ...(c.error ? { error: c.error } : {}),
  };
}


command({
  name: "agent list",
  summary: "Conversations with the assistant, newest first.",
  output: "array of { id, title, model, profile, cwd?, created, updated }",
  run: (ctx) => agentFor(ctx.e).listConversations(),
});

command({
  name: "agent search",
  summary: "Search assistant conversations by title or message text, newest first.",
  args: [{ name: "query", description: "Words to look for.", required: true, variadic: true }],
  flags: [{ name: "limit", type: "number", description: "At most this many results.", default: 40 }],
  examples: ['etude agent search "linear algebra"', "etude agent search eigenvalues --limit 10"],
  output: "array of { id, snippet, role }",
  run(ctx) {
    const q = Array.isArray(ctx.args.query) ? ctx.args.query.join(" ") : String(ctx.args.query);
    return agentFor(ctx.e).searchConversations(q, ctx.flags.limit ?? 40);
  },
});

command({
  name: "agent tasks",
  summary: "List active on-disk background tasks (such as Hermes tasks) for one conversation or across all conversations; live Claude Code and ACP-pool tasks are tracked by the running app/server (`/api/agent/tasks`).",
  args: [{ name: "id", description: "Conversation id (omit to inspect every conversation with active background tasks)." }],
  examples: ["etude agent tasks", "etude agent tasks 1a2b3c4d"],
  output: "{ conversation, tasks } (with id) or { conversations, tasks: { [id]: [...] } } (without id)",
  async run(ctx) {
    const a = agentFor(ctx.e);
    await a.readyTasks();
    try {
      if (ctx.args.id) {
        const id = String(ctx.args.id);
        a.conversation(id);
        return { conversation: id, tasks: a.backgroundTasks(id) };
      }
      const ids = a.backgroundConversationIds();
      const tasks: Record<string, ReturnType<typeof a.backgroundTasks>> = {};
      for (const id of ids) tasks[id] = a.backgroundTasks(id);
      return { conversations: ids, tasks };
    } catch (e) {
      throw agentError(e);
    }
  },
});

command({
  name: "agent show",
  summary: "One conversation with all its messages, the commands run and their output.",
  args: [{ name: "id", description: "Conversation id.", required: true }],
  output: "{ id, title, model, profile, cwd?, created, updated, messages: [{ id, role, content, created, snapshot, undone, canUndo }] }",
  run(ctx) {
    try {
      return agentFor(ctx.e).conversation(ctx.args.id);
    } catch (e) {
      throw agentError(e);
    }
  },
});

command({
  name: "agent cwd",
  summary: "Set or clear the working folder for a conversation with an external agent.",
  args: [
    { name: "id", description: "Conversation id.", required: true },
    { name: "dir", description: "Folder path on this computer (a full path or ~/…), or `none` to reset to the agent's default.", required: true },
  ],
  writes: true,
  examples: ["etude agent cwd 1a2b3c4d ~/Projects/my-app", "etude agent cwd 1a2b3c4d none"],
  output: "{ id, title, model, profile, cwd?, created, updated }",
  run(ctx) {
    if (ctx.agent || ctx.mcp) throw new CliError("the assistant can't change a chat's working folder on this computer (`etude agent cwd`). Ask the user to run it themselves if they want it.", "validation");
    try {
      const raw = String(ctx.args.dir ?? "").trim();
      return agentFor(ctx.e).setConversationCwd(ctx.args.id, ["", "none", "null"].includes(raw) ? null : raw);
    } catch (e) {
      throw agentError(e);
    }
  },
});

command({
  name: "agent rename",
  summary: "Give a conversation your own title. Automatic titles stop for it.",
  args: [
    { name: "id", description: "Conversation id.", required: true },
    { name: "title", description: "New title.", required: true },
  ],
  writes: true,
  output: "{ id, title, autoTitle, model, created, updated }",
  run(ctx) {
    try {
      return agentFor(ctx.e).renameConversation(ctx.args.id, ctx.args.title);
    } catch (e) {
      throw agentError(e);
    }
  },
});

command({
  name: "agent delete",
  summary: "Delete a conversation and its attachments, and its session in the agent's own history when the agent keeps one (Hermes). Changes it made to the collection stay.",
  args: [{ name: "id", description: "Conversation id.", required: true }],
  writes: true,
  confirm: true,
  output: "{ deleted, agentSession?: { id, deleted, error? } }",
  async run(ctx) {
    try {
      return await agentFor(ctx.e).deleteConversation(ctx.args.id);
    } catch (e) {
      throw agentError(e);
    }
  },
});

command({
  name: "agent undo",
  summary: "Put the collection back as it was before one of the assistant's replies (default: its latest reply that changed something). Changes made after it are undone too.",
  args: [{ name: "id", description: "Conversation id.", required: true }],
  flags: [{ name: "message", type: "number", description: "The assistant message to undo (see `agent show`).", placeholder: "ID" }],
  writes: true,
  confirm: true,
  output: "{ restored, undone: [message ids] }",
  run(ctx) {
    try {
      return agentFor(ctx.e).undo(ctx.args.id, ctx.flags.message);
    } catch (e) {
      throw agentError(e);
    }
  },
});

command({
  name: "agent models",
  summary: "Models the assistant can use, from every configured provider (ChatGPT plan, OpenRouter tool-capable models, a custom endpoint).",
  flags: [{ name: "search", type: "string", description: "Only models whose ref or name contains this.", placeholder: "TEXT" }],
  output: "{ configured, default, groups: [{ provider, label, models: [{ ref, name, vision }], error? }] }",
  async run(ctx) {
    const m = await agentFor(ctx.e).models(true);
    const q = String(ctx.flags.search ?? "").toLowerCase();
    if (!q) return m;
    return { ...m, groups: m.groups.map((g) => ({ ...g, models: g.models.filter((x) => x.ref.toLowerCase().includes(q) || x.name.toLowerCase().includes(q)) })) };
  },
});
