import { createdCards, isCardCreationCommand } from "./home-recent.ts";
import { AiError } from "./ai.ts";
import { deniedCommand, helpText, loadCommands } from "./agent-command-adapter.ts";
import { agentRefusal } from "./agent-guard.ts";
import { changeLabel, commandLine, consequence, lastPart, packDeck, splitArgs, truncate } from "./agent-labels.ts";
import type { ToolCall } from "./agent-llm.ts";
import { cleanPlan, setPlan } from "./agent-steps.ts";
import { questionsFromToolArgs, summarizeQuestionAnswer } from "./agent-questions.ts";
import { askConfirmation, askQuestion, type TurnContext } from "./agent-turn.ts";
import type { AgentItem, AgentPermission, LookResult, SendInput } from "./agent-types.ts";
import type { Etude } from "./engine.ts";

const ROUTES = ["/", "/deck", "/browse", "/types", "/market", "/stats", "/agenda", "/calendar", "/settings", "/study", "/watch", "/notes"];

/** Tools that need the app on screen (not the CLI). */
const SCREEN_TOOLS = new Set(["read_screen", "screenshot"]);
/** A screenshot is a JPEG data URL; past this it's refused (about 3 MB). */
const MAX_SHOT_CHARS = 4_000_000;
const SCREEN_TEXT_CHARS = 12_000;

type ToolContext = Pick<TurnContext, "turn" | "items" | "emit"> & { beforeWrite(): void };

export interface ToolResult {
  output: string;
  wrote: boolean;
  change?: string;
  image?: string;
}

export interface ToolHost {
  etude: Etude;
  attachmentDir: string;
  attachmentName(id: string): string;
  readAttachment(args: Record<string, unknown>): Promise<string>;
  requestLook(id: string, mode: "text" | "image"): Promise<LookResult | null>;
  permission(): AgentPermission;
  assertEnabled(): void;
}

function commandArgs(argv: unknown): string[] {
  const args = Array.isArray(argv) ? argv.map(String) : typeof argv === "string" ? splitArgs(argv) : [];
  return args[0] === "etude" ? args.slice(1) : args;
}

function parsedOutput(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** True for a call that only reads (help, attachments, read-only commands, dry runs). */
export async function isReadOnly(call: ToolCall): Promise<boolean> {
  if (call.name === "etude_help" || call.name === "read_attachment" || call.name === "plan" || SCREEN_TOOLS.has(call.name)) return true;
  if (call.name !== "etude_run") return false;
  try {
    const args: Record<string, unknown> = JSON.parse(call.arguments || "{}");
    const argsOnly = commandArgs(args.argv);
    const { parseInvocation, wantsHelp } = await loadCommands();
    const inv = parseInvocation(argsOnly);
    return !!inv && !inv.cmd.confirm && (!inv.cmd.writes || inv.values["dry-run"] === true || wantsHelp(argsOnly, inv.cmd));
  } catch {
    return false;
  }
}

export async function executeTool(call: ToolCall, host: ToolHost, ctx: ToolContext, input: SendInput): Promise<ToolResult> {
  const { items, emit } = ctx;
  let args: Record<string, unknown>;
  try {
    args = call.arguments ? JSON.parse(call.arguments) : {};
  } catch {
    return { output: `arguments were not valid JSON: ${call.arguments.slice(0, 200)}`, wrote: false };
  }
  if (!args || typeof args !== "object" || Array.isArray(args)) return { output: "arguments must be a JSON object", wrote: false };
  if (call.name === "etude_help") {
    const q = typeof args.query === "string" ? args.query : "";
    const item: AgentItem & { type: "tool" } = { type: "tool", id: call.id, tool: "etude_help", label: q ? `help ${q}` : "help", status: "done", lookup: true };
    const out = await helpText(q);
    item.output = truncate(out, 3000);
    items.push(item);
    emit({ type: "tool_start", item });
    emit({ type: "tool_end", item });
    return { output: out, wrote: false };
  }
  if (call.name === "read_attachment") {
    const item: AgentItem & { type: "tool" } = { type: "tool", id: call.id, tool: "read_attachment", label: `read ${args.id}${args.page ? ` p.${args.page}` : ""}`, status: "running" };
    try {
      const name = host.attachmentName(String(args.id ?? ""));
      item.label = `read ${name}${args.page ? `, page ${args.page}` : args.offset ? ` from ${args.offset}` : ""}`;
    } catch {
      // Keep the id in the label if the file is gone.
    }
    items.push(item);
    emit({ type: "tool_start", item });
    let out: string;
    try {
      out = await host.readAttachment(args);
      item.status = "done";
    } catch (e) {
      out = (e as Error).message;
      item.status = "error";
    }
    item.output = truncate(out, 1500);
    emit({ type: "tool_end", item });
    return { output: out, wrote: false };
  }
  if (SCREEN_TOOLS.has(call.name)) {
    const mode = call.name === "screenshot" ? "image" : "text";
    const item: AgentItem & { type: "tool" } = { type: "tool", id: call.id, tool: call.name, label: mode === "image" ? "screenshot" : "screen", status: "running", lookup: false };
    items.push(item);
    emit({ type: "tool_start", item });
    const r = input.view ? await host.requestLook(call.id, mode) : null;
    let out: string;
    let image: string | undefined;
    if (!r) out = input.view ? "The app didn't answer in time (the window may be hidden or closed). Use the page lines you have, or note read." : "Nothing is on screen here: this message didn't come from the app.";
    else if (r.error) out = `The app couldn't ${mode === "image" ? "take the picture" : "read the screen"}: ${r.error}`;
    else if (mode === "image") {
      if (typeof r.image === "string" && /^data:image\/(png|jpeg|webp);base64,/.test(r.image) && r.image.length <= MAX_SHOT_CHARS) {
        image = r.image;
        out = `Screenshot taken${r.width ? ` (${r.width}×${r.height})` : ""}; it follows as an image.`;
      } else out = "The picture came back empty or too large.";
    } else out = truncate(String(r.text ?? "").trim() || "(nothing readable on screen)", SCREEN_TEXT_CHARS);
    item.status = r && !r.error && (mode === "text" || image) ? "done" : "error";
    item.output = mode === "image" ? out : truncate(out, 1500);
    emit({ type: "tool_end", item });
    return { output: out, wrote: false, ...(image ? { image } : {}) };
  }
  if (call.name === "plan") {
    const entries = cleanPlan(args.steps);
    if (!entries.length) return { output: "steps must be a non-empty list of { content, status }", wrote: false };
    setPlan(items, entries);
    emit({ type: "plan", entries });
    return { output: "ok", wrote: false };
  }
  if (call.name === "ask_question") {
    if (Object.hasOwn(input, "autoConfirm") || !input.view) {
      return { output: "Interactive questions are not available here because there is no interactive app screen attached to this turn.", wrote: false };
    }
    const built = questionsFromToolArgs(args);
    if (!built) {
      return { output: "Provide 1–8 distinct question texts, each with 1–12 options: [{ question, options: [{ label, description?, recommended? }] }]", wrote: false };
    }
    const { prompt, questions } = built;
    const item: AgentItem & { type: "tool" } = {
      type: "tool",
      id: call.id,
      tool: "ask_question",
      label: prompt.title || prompt.message || questions[0].question,
      status: "waiting",
      question: prompt,
    };
    items.push(item);
    const res = await askQuestion(ctx.turn, item, emit);
    delete item.question;
    const summary = summarizeQuestionAnswer(prompt, res);
    if (summary.chose) item.chose = summary.chose;
    else delete item.chose;
    item.output = summary.output;
    if (res.action === "decline") item.skipped = true;
    else delete item.skipped;
    item.status = res.action === "accept" ? "done" : "denied";
    emit({ type: "tool_end", item: { ...item } });
    if (ctx.turn.abort.signal.aborted) {
      throw new AiError("stopped");
    }
    if (res.action === "decline") {
      return { output: JSON.stringify({ answered: false, skipped: true }), wrote: false };
    }
    if (res.action === "cancel") {
      return { output: JSON.stringify({ answered: false, cancelled: true }), wrote: false };
    }
    const answers: Record<string, string | string[]> = Object.create(null);
    for (const q of questions) {
      const val = res.content[q.key];
      const other = q.otherKey && typeof res.content[q.otherKey] === "string" ? String(res.content[q.otherKey]) : "";
      if (q.multiSelect) {
        const list = Array.isArray(val) ? [...val] : [];
        if (other) list.push(other);
        answers[q.question] = list;
      } else {
        answers[q.question] = other || (typeof val === "string" ? val : "");
      }
    }
    return { output: JSON.stringify({ answered: true, answers }), wrote: false };
  }
  if (call.name === "ui") {
    const action = String(args.action ?? "");
    const path = typeof args.path === "string" ? args.path : undefined;
    if (action === "navigate") {
      if (!path || !path.startsWith("/") || !ROUTES.includes(path.split("?")[0].replace(/^\/types\/.+/, "/types"))) return { output: `unknown path "${path}"`, wrote: false };
    } else if (action !== "refresh") return { output: `unknown ui action "${action}"`, wrote: false };
    const it: AgentItem = { type: "ui", action, ...(path ? { path } : {}) };
    items.push(it);
    emit({ type: "ui", action, ...(path ? { path } : {}) });
    return { output: "ok", wrote: false };
  }
  if (call.name !== "etude_run") return { output: `unknown tool "${call.name}"`, wrote: false };
  return runCommand(call.id, args, host, ctx, input);
}

async function runCommand(id: string, args: Record<string, unknown>, host: ToolHost, ctx: ToolContext, input: SendInput): Promise<ToolResult> {
  const { items, emit, turn, beforeWrite } = ctx;
  let argv = commandArgs(args.argv);
  const stdin = args.json !== undefined && args.json !== null ? (typeof args.json === "string" ? args.json : JSON.stringify(args.json)) : typeof args.stdin === "string" ? args.stdin : "";
  const item: AgentItem & { type: "tool" } = { type: "tool", id, tool: "etude_run", label: commandLine(argv), argv, status: "running" };
  items.push(item);

  const { resolveCommand, parseInvocation, wantsHelp, execute } = await loadCommands();
  const cmd = resolveCommand(argv);
  const reject = (status: "error" | "denied", output: string, suffix = "") => {
    item.status = status;
    item.output = output;
    emit({ type: "tool_start", item });
    emit({ type: "tool_end", item });
    return { output: output + suffix, wrote: false };
  };
  if (argv.some((a) => a === "--db" || a.startsWith("--db="))) return reject("error", "--db can't be used here: the agent works on the open collection.");
  if (cmd && deniedCommand(cmd.name)) return reject("denied", `\`etude ${cmd.name}\` isn't available to the assistant. Ask the user to do it themselves.`);
  const isHelp = wantsHelp(argv, cmd ?? undefined);
  let parsedInv: ReturnType<typeof parseInvocation> = null;
  if (cmd && !isHelp) {
    let refusal: string | null = null;
    let parseErr: string | null = null;
    try {
      parsedInv = parseInvocation(argv);
    } catch (e) {
      parseErr = (e as Error)?.message || "invalid arguments";
    }
    try {
      if (parsedInv) {
        refusal = agentRefusal({ cmd: parsedInv.cmd, values: parsedInv.values, named: parsedInv.named, extra: parsedInv.extra, attachmentDir: host.attachmentDir });
      } else {
        // Still enforce command-level guards even when argument parsing fails.
        refusal = agentRefusal({ cmd, values: {}, named: {}, attachmentDir: host.attachmentDir });
      }
    } catch (e) {
      refusal = `command guard failed: ${(e as Error)?.message || String(e)}`;
    }
    if (refusal) return reject("denied", `Not allowed: ${refusal}`, " Don't work around this; tell the user.");
    if (parseErr || !parsedInv) return reject("error", parseErr || "couldn't parse command arguments");
  }
  const dry = !!parsedInv?.values["dry-run"];
  const writes = !!cmd?.writes && !dry && !isHelp;
  item.writes = writes;
  if (isHelp || cmd?.name === "commands") item.lookup = true;

  const exec = (a: string[]) => execute(a, stdin, host.etude, host.attachmentDir);

  // What gets asked first: always what the command itself marks (deletes, resets); under "ask", every change.
  const ownAutoConfirm = Object.hasOwn(input, "autoConfirm") ? input.autoConfirm : undefined;
  const level: AgentPermission = ownAutoConfirm === true ? "allow" : host.permission();
  if (cmd && (cmd.confirm || (level === "ask" && writes)) && !dry && !isHelp) {
    // A trailing flag after `--` becomes data. Preserve literal values, including "--yes".
    if (cmd.dryRun) {
      const p = await exec(["--dry-run", ...argv]);
      if (turn.abort.signal.aborted) {
        item.status = "denied";
        item.output = "Stopped.";
        throw new AiError("stopped");
      }
      item.preview = truncate((p.out || p.err).trim(), 3000);
      // A dry run that fails would fail for real too: tell the model, don't ask the user.
      if (p.code !== 0) {
        item.status = "error";
        item.exit = p.code;
        item.output = truncate((p.out || p.err).trim(), 4000);
        emit({ type: "tool_start", item });
        emit({ type: "tool_end", item });
        return { output: `exit ${p.code} (checked with --dry-run, nothing was changed and the user wasn't asked)\n${truncate((p.out || p.err).trim())}`, wrote: false };
      }
      const c = consequence(host.etude, cmd.name, argv, parsedOutput(p.out), null);
      item.summary = c.summary;
      item.action = c.action;
      if (c.target) item.target = c.target;
    }
    if (turn.abort.signal.aborted) {
      item.status = "denied";
      item.output = "Stopped.";
      throw new AiError("stopped");
    }
    if (!item.summary && !cmd.confirm) {
      const c = consequence(host.etude, cmd.name, argv, null, null);
      item.summary = c.summary;
      item.action = c.action;
    }
    let allow: boolean;
    if (ownAutoConfirm === "deny") allow = false;
    else if (level === "allow") allow = true;
    else {
      item.status = "waiting";
      allow = (await askConfirmation(turn, item, emit)).allow;
      if (turn.abort.signal.aborted) {
        item.status = "denied";
        item.output = "Stopped.";
        emit({ type: "tool_end", item });
        throw new AiError("stopped");
      }
    }
    if (!allow) {
      item.status = "denied";
      item.output = "The user denied this command.";
      emit({ type: "tool_end", item });
      return { output: "The user denied this command. Don't run it or work around it; tell them it was not done.", wrote: false };
    }
    if (cmd.confirm && !parsedInv?.values.yes) argv = argv.includes("--") ? ["--yes", ...argv] : [...argv, "--yes"];
    item.argv = argv;
    item.label = commandLine(argv);
    item.status = "running";
  }
  emit({ type: "tool_start", item });
  host.assertEnabled();
  if (writes) beforeWrite();
  const target = writes && cmd?.name === "pack import" ? packDeck(stdin) : "";
  const targetExisted = !!target && !!host.etude.db.get("SELECT 1 FROM decks WHERE name = ?", target);
  const command = cmd?.aliasOf ?? cmd?.name;
  const countsCards = isCardCreationCommand(command);
  // The CLI's --upsert receipt lists every face, including the ones that already existed.
  const upsertId: unknown = writes && command === "item add" && parsedInv?.values.upsert && parsedInv.values.id;
  const prior = typeof upsertId === "string"
    ? host.etude.db.get<{ n: number }>("SELECT COUNT(*) AS n FROM cards WHERE item_id = ?", upsertId)!.n : undefined;
  const r = await exec(argv);
  const output = (r.out + (r.err ? (r.out ? "\n" : "") + r.err : "")).trim() || "(no output)";
  item.status = r.code === 0 ? "done" : "error";
  item.exit = r.code;
  item.output = truncate(output, 4000);
  if (dry && countsCards && r.code === 0) item.createdCardsCount = 0;
  if (writes && cmd && r.code === 0) {
    const result = parsedOutput(r.out);
    if (countsCards) item.createdCardsCount = createdCards(command, result, prior);
    item.change = (target && !targetExisted ? `created deck ${lastPart(target).slice(0, 40)}` : changeLabel(cmd.name, argv, result, stdin)) ?? undefined;
  }
  emit({ type: "tool_end", item });
  // A pack that put new cards in one deck: open that deck for the user right away, so the model needn't.
  let opened = "";
  if (target && r.code === 0 && host.etude.db.get("SELECT 1 FROM decks WHERE name = ?", target)) {
    const path = `/deck?name=${encodeURIComponent(target)}`;
    items.push({ type: "ui", action: "navigate", path });
    emit({ type: "ui", action: "navigate", path });
    opened = `\nThe app has opened the deck "${target}" for the user; don't navigate to it again.`;
  }
  return { output: `exit ${r.code}\n${truncate(output)}${opened}`, wrote: writes && r.code === 0, change: item.change };
}
