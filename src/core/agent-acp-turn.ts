import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import type { AcpConfigOption, AcpConnection, AcpElicitationRequest, AcpElicitationResponse, AcpPermissionOutcome, AcpPermissionRequest, AcpSessionInfo, AcpUpdate } from "./acp.ts";
import type { AcpAgentDef } from "./acp-agents.ts";
import { AGENT_MAX_ATTACHMENT_BYTES, publicMeta } from "./agent-attachments.ts";
import { acpDangerous, formatTranscript, truncate } from "./agent-labels.ts";
import type { LlmMessage } from "./agent-llm.ts";
import { harnessesOf, type AgentProfile } from "./agent-profiles.ts";
import { normalizeElicitationForm, summarizeQuestionAnswer } from "./agent-questions.ts";
import { SHOW_MIME } from "./agent-show.ts";
import { cleanPlan, diffsOf, isPlanToolTitle, planEntriesFromToolCall, setPlan } from "./agent-steps.ts";
import { askConfirmation, askQuestion, type TurnContext } from "./agent-turn.ts";
import { AgentError, type AgentItem, type AgentPermission, type AttachmentMeta, type BackgroundTask, type ChatControls, type ContextUse, type PlanEntry, type SendInput } from "./agent-types.ts";
import { agyPlanSnapshot, isAntigravityAgent } from "./agy-tasks.ts";

interface Session {
  conn: AcpConnection;
  init: Awaited<ReturnType<AcpConnection["start"]>>;
  sessionId: string;
  fresh: boolean;
  customCwd?: string;
}

interface AcpTurnHost {
  open(signal: AbortSignal): Promise<Session>;
  name(): string;
  commands(): string[];
  safeOptions(options: AcpConfigOption[]): AcpConfigOption[];
  rememberControls(options: AcpConfigOption[]): void;
  controls(conn: AcpConnection, sid: string): ChatControls;
  context(server: string, session: Session): string;
  guideSent: Set<string>;
  tutorSent: Set<string>;
  shownDir: string;
  version(): number;
  snapshotFile(): string | null;
  changedSince(file: string): boolean;
  assertEnabled(): void;
  permission(): AgentPermission | null;
  tasks(): BackgroundTask[];
}

interface AcpTurnInput {
  def: AcpAgentDef;
  earlier: LlmMessage[];
  input: SendInput;
  atts: AttachmentMeta[];
  profile: AgentProfile;
  side?: string;
}

type ToolUpdate = Partial<AcpPermissionRequest["toolCall"]> & { name?: unknown; args?: unknown; rawOutput?: unknown };
type Update = AcpUpdate | ({ sessionUpdate: "tool_call" | "tool_call_update" } & ToolUpdate);
type PromptPart =
  | { type: "text"; text: string }
  | { type: "image"; mimeType: string; data: string; uri: string }
  | { type: "resource"; resource: { uri: string; mimeType: string; text: string } }
  | { type: "resource_link"; uri: string; name: string; mimeType: string; size: number };

/** A session's pickers, with its older `modes` (set with session/set_mode) as one more picker. */
export function sessionOptionsOf(info: AcpSessionInfo | undefined): AcpConfigOption[] {
  const options = info?.options ?? [];
  const m = info?.modes;
  if (!m?.available.length || options.some((o) => o.category === "mode")) return options;
  return [...options, { id: "_mode", name: "Mode", category: "mode", currentValue: m.current, options: m.available.map((x) => ({ value: x.id, name: x.name, ...(x.description ? { description: x.description } : {}) })) }];
}

export function acpToolOutput(u: ToolUpdate): string | undefined {
  const parts: string[] = [];
  for (const entry of Array.isArray(u.content) ? u.content : []) {
    const c = entry as { type?: string; content?: { type?: string; text?: unknown }; path?: string; terminalId?: string };
    if (c?.type === "content" && c.content?.type === "text") parts.push(String(c.content.text));
    else if (c?.type === "diff") parts.push(`${c.path ?? "file"} changed`);
    else if (c?.type === "terminal") parts.push(`terminal ${c.terminalId ?? ""}`.trim());
  }
  if (!parts.length && u.rawOutput !== undefined) parts.push(typeof u.rawOutput === "string" ? u.rawOutput : JSON.stringify(u.rawOutput, null, 2));
  return parts.length ? truncate(parts.join("\n")) : undefined;
}

function toolStatus(status?: string) {
  if (status === "completed") return "done";
  if (status === "failed") return "error";
  if (status === "pending" || status === "in_progress") return "running";
}

const READS = new Set(["read", "search", "think", "fetch"]);

/** One turn with an external agent over ACP. Text and tool steps stream into `items`; writes it makes through `etude mcp` mark the reply as changed. */
export async function runAcpTurn(host: AcpTurnHost, ctx: TurnContext, args: AcpTurnInput): Promise<{ text: string; name: string; stopped?: boolean; error?: string; usage?: ContextUse }> {
  const { turn, items, emit, beforeWrite, onChanged } = ctx;
  const { def, earlier, input, atts, profile, side } = args;
  const { acpAvailable, ACP_MCP_NAME } = await import("./acp.ts");
  if (!acpAvailable()) throw new AgentError("external agents run only in the desktop app or with a local Etude server", 409);
  const signal = turn.abort.signal;
  const stoppedEarly = () => ({ text: "", name: host.name(), stopped: true });
  const open = await host.open(signal).catch((e) => {
    if (signal.aborted) return null;
    throw e;
  });
  if (!open || signal.aborted) return stoppedEarly();
  const { conn, init, fresh } = open;
  const name = host.name() || def.name;
  const sid = open.sessionId;
  const words = input.text.trim();
  const command = /^\/(\S+)/.exec(words)?.[1];
  // A session just opened may not have listed its commands yet: the list it sent last time stands in.
  const known = conn.sessionInfo.get(sid)?.commands ?? host.commands();
  const slash = !!command && known.some((k) => k.toLowerCase() === command.toLowerCase());
  // A new session in a chat that already has messages (another harness picked, or a session the agent couldn't
  // load): the agent gets the conversation so far as text with this message, so it carries on from it.
  const before = fresh && !slash ? formatTranscript(earlier, profile.name) : "";
  // After an edit, the new session is how the chat went back, not news worth a line.
  if (before && input.replace === undefined) {
    const harness = harnessesOf(profile.brain).find((h) => h.agent === def.id)?.name;
    const note = harness ? `_${profile.name} carries on in ${harness}, in a new session that gets the earlier messages as text._\n\n` : `_${name} picks this chat up in a new session, with the earlier messages as text._\n\n`;
    items.push({ type: "text", text: note });
    emit({ type: "text", delta: note });
  }
  // Picks made before the session existed (the model, the effort) are set now, before the message goes.
  for (const [id, value] of Object.entries(input.controls ?? {})) {
    const opt = host.safeOptions(sessionOptionsOf(conn.sessionInfo.get(sid))).find((o) => o.id === id);
    if (!opt || opt.currentValue === value || !opt.options.some((o) => o.value === value)) continue;
    // Picked by hand before sending, so a switch the agent asks about (a costly one) is the person's choice: yes.
    host.assertEnabled();
    await conn.setOption(sid, id, String(value), async (req) => {
      const yes = (req.options ?? []).find((o) => o.kind === "allow_once") ?? (req.options ?? []).find((o) => String(o.kind).startsWith("allow"));
      return yes ? { outcome: "selected", optionId: yes.optionId } : { outcome: "cancelled" };
    }).catch(() => {
      // The session reports its actual option values below.
    });
  }
  host.rememberControls(sessionOptionsOf(conn.sessionInfo.get(sid)));
  emit({ type: "controls", controls: host.controls(conn, sid) });
  if (signal.aborted) return stoppedEarly();
  let usage: ContextUse | undefined;

  // The message: a short context block, the user's words, then the attachments the agent can take. One of the
  // agent's slash commands goes alone and first, the way agents look for one.
  if (fresh || (slash && command && /^(clear|compact|compress|new|reset)$/i.test(command))) {
    host.guideSent.delete(sid);
    host.tutorSent.delete(sid);
  }
  const sentGuide = !slash && !host.guideSent.has(sid);
  const sentTutor = !slash && !!profile.tutor && !host.tutorSent.has(sid);
  const caps = init.agentCapabilities?.promptCapabilities ?? {};
  const prompt: PromptPart[] = [{ type: "text", text: slash ? words : host.context(ACP_MCP_NAME, open) }];
  if (before) prompt.push({ type: "text", text: before });
  if (side && !slash) prompt.push({ type: "text", text: side });
  if (words && !slash) prompt.push({ type: "text", text: words });
  for (const a of atts) {
    const uri = pathToFileURL(a.path).href;
    if (a.kind === "image" && caps.image) prompt.push({ type: "image", mimeType: a.mime, data: readFileSync(a.path).toString("base64"), uri });
    else if (a.kind === "text" && caps.embeddedContext && a.bytes <= 200_000) prompt.push({ type: "resource", resource: { uri, mimeType: "text/plain", text: readFileSync(a.path, "utf8") } });
    else prompt.push({ type: "resource_link", uri, name: a.name, mimeType: a.mime, size: a.bytes });
  }

  // Writes come from another process (etude mcp), so they show up as the database's data_version moving. That
  // also moves for commits that change nothing the user has (planner statistics), so a move is checked against
  // the snapshot taken before the first step that may write.
  let seen = host.version();
  let wrote = false;
  const checkWrites = () => {
    const v = host.version();
    if (v === seen) return;
    seen = v;
    const snap = host.snapshotFile();
    // Without a snapshot nothing could be undone; a later step that may write takes one, and is checked against it.
    if (!snap) return;
    if (!wrote && !host.changedSince(snap)) return;
    wrote = true;
    onChanged();
  };

  let textItem: { type: "text"; text: string } | null = null;
  let thought: { item: AgentItem & { type: "thought" }; since: number } | null = null;
  let text = "";
  const isAgy = isAntigravityAgent(def);
  const basePlanSeq = isAgy ? (agyPlanSnapshot(def, sid)?.seq ?? 0) : 0;
  let lastPlanSeq = basePlanSeq;
  let lastPlanKey = "";
  let sawPlanTool = false;
  let planRetryTimer: ReturnType<typeof setTimeout> | null = null;
  const tools = new Map<string, AgentItem & { type: "tool" }>();
  const toolIsPlan = (u: ToolUpdate) => isPlanToolTitle(u.name) || isPlanToolTitle(u.title);
  const toolFrom = (u: ToolUpdate): AgentItem & { type: "tool" } => {
    const id = String(u.toolCallId ?? randomUUID().slice(0, 8));
    let it = tools.get(id);
    if (!it) {
      const isPlan = toolIsPlan(u);
      it = {
        type: "tool",
        id,
        tool: "acp",
        label: String(u.title ?? u.kind ?? "tool"),
        status: "running",
        ...(READS.has(u.kind ?? "") || isPlan ? {} : { writes: true }),
      };
      tools.set(id, it);
      items.push(it);
      textItem = null;
      thought = null;
    }
    if (it.tool === "ask_question") return it;
    if (u.title) it.label = String(u.title);
    const st = toolStatus(u.status);
    if (st) it.status = st;
    const out = acpToolOutput(u);
    if (out) it.output = out;
    const diffs = diffsOf(u.content);
    if (diffs.length) it.diffs = diffs;
    return it;
  };

  let sentMedia = 0;
  let settled = false;
  const emitPlan = (entries: PlanEntry[], force = false) => {
    if (settled && !force) return;
    const key = JSON.stringify(entries);
    if (key === lastPlanKey) return;
    lastPlanKey = key;
    if (!items.some((i) => i.type === "plan")) {
      textItem = null;
      thought = null;
    }
    setPlan(items, entries);
    emit({ type: "plan", entries });
  };
  const syncAgyPlan = (force = false): boolean => {
    if (!isAgy) return false;
    const snap = agyPlanSnapshot(def, sid);
    if (!snap || snap.seq <= basePlanSeq) return false;
    const fresh = snap.seq > lastPlanSeq;
    lastPlanSeq = snap.seq;
    emitPlan(snap.entries, force);
    return fresh;
  };
  const scheduleAgyPlanRetry = () => {
    if (!isAgy || settled || planRetryTimer) return;
    planRetryTimer = setTimeout(() => {
      planRetryTimer = null;
      if (!settled) syncAgyPlan();
    }, 120);
    planRetryTimer.unref?.();
  };
  const onUpdate = (u: Update) => {
    if (settled) return;
    switch (u.sessionUpdate) {
      case "agent_message_chunk": {
        // A picture or sound the agent sent as data is saved with the chat and shown like a file it named.
        if ((u.content?.type === "image" || u.content?.type === "audio") && typeof u.content.data === "string") {
          const mime = u.content.mimeType;
          const ext = Object.entries(SHOW_MIME).find(([, m]) => m === mime)?.[0];
          if (!ext || sentMedia >= 24) return;
          const buf = Buffer.from(u.content.data, "base64");
          if (buf.length > AGENT_MAX_ATTACHMENT_BYTES) return;
          sentMedia++;
          const file = join(host.shownDir, `sent-${randomUUID().slice(0, 8)}${ext}`);
          mkdirSync(host.shownDir, { recursive: true });
          writeFileSync(file, buf);
          u = { ...u, content: { type: "text", text: `\n\nMEDIA:${file}\n\n` } };
        }
        if (u.content?.type !== "text" || !u.content.text) return;
        const d = String(u.content.text);
        // Hermes' gateway closes a reply with the part it thinks wasn't shown yet. When a steer came too late
        // for the turn and ran as a follow-up, that part is the follow-up's whole answer again, after a blank
        // line, though it has just streamed: a repeat of the text since the last thought or tool is dropped.
        if (textItem && /^\n\n/.test(d) && d.trim() && d.trim() === textItem.text.trim()) return;
        thought = null;
        if (!textItem) {
          textItem = { type: "text", text: "" };
          items.push(textItem);
          // Text after a thought or a step is a new paragraph in the saved reply too.
          if (text.trim() && !/\s$/.test(text) && !/^\s/.test(d)) text += "\n\n";
        }
        textItem.text += d;
        text += d;
        emit({ type: "text", delta: d });
        return;
      }
      case "agent_thought_chunk": {
        if (u.content?.type !== "text" || !u.content.text) return;
        if (!thought) {
          thought = { item: { type: "thought", text: "", ms: 0 }, since: Date.now() };
          items.push(thought.item);
          textItem = null;
        }
        thought.item.text += String(u.content.text);
        thought.item.ms = Date.now() - thought.since;
        emit({ type: "thought", delta: String(u.content.text), ms: thought.item.ms });
        return;
      }
      case "usage_update": {
        if (!(Number(u.size) > 0)) return;
        usage = { used: Math.max(0, Number(u.used) || 0), size: Number(u.size) };
        emit({ type: "usage", usage });
        return;
      }
      case "tool_call":
      case "tool_call_update": {
        const it = toolFrom(u);
        if (it.tool === "ask_question") return;
        const fromTool = planEntriesFromToolCall(u);
        const isPlan = !!fromTool || toolIsPlan(u);
        if (isPlan) {
          sawPlanTool = true;
          delete it.writes;
          if (fromTool) {
            it.lookup = true;
            emitPlan(fromTool);
          } else if (isAgy) {
            it.lookup = true;
            if (!syncAgyPlan()) scheduleAgyPlanRetry();
          }
          emit({ type: it.status === "running" ? "tool_start" : "tool_end", item: { ...it } });
          return;
        }
        if (u.sessionUpdate === "tool_call" && it.writes) beforeWrite();
        emit({ type: it.status === "running" ? "tool_start" : "tool_end", item: { ...it } });
        if (it.status !== "running") checkWrites();
        return;
      }
      case "plan": {
        const entries = cleanPlan(u.entries);
        emitPlan(entries);
        return;
      }
      case "config_option_update":
      case "available_commands_update":
      case "current_mode_update": {
        emit({ type: "controls", controls: host.controls(conn, sid) });
        return;
      }
    }
  };

  const onPermission = async (req: AcpPermissionRequest): Promise<AcpPermissionOutcome> => {
    if (settled || signal.aborted) return { outcome: "cancelled" };
    const level = host.permission();
    if (level === null) return { outcome: "cancelled" };
    const options = (req.options ?? []).map((o) => ({ id: String(o.optionId), name: String(o.name ?? o.optionId), kind: String(o.kind ?? "") }));
    const allowOpt = options.find((o) => o.kind === "allow_once") ?? options.find((o) => o.kind.startsWith("allow"));
    const rejectOpt = options.find((o) => o.kind === "reject_once") ?? options.find((o) => o.kind.startsWith("reject"));
    const it = toolFrom({ ...req.toolCall, status: undefined });
    if (it.tool === "ask_question") return { outcome: "cancelled" };
    // The permission picked for Ask answers for the user: everything, or everything that isn't dangerous.
    const ownAutoConfirm = Object.hasOwn(input, "autoConfirm") ? input.autoConfirm : undefined;
    const auto = ownAutoConfirm !== undefined ? ownAutoConfirm : level === "allow" || (level === "dangerous" && !acpDangerous(req.toolCall)) ? true : undefined;
    if (auto !== undefined) {
      const pick = auto === true ? allowOpt : rejectOpt;
      it.status = auto === true ? "running" : "denied";
      if (auto === true && it.writes) beforeWrite();
      emit({ type: it.status === "running" ? "tool_start" : "tool_end", item: { ...it } });
      return pick ? { outcome: "selected", optionId: pick.id } : { outcome: "cancelled" };
    }
    it.status = "waiting";
    it.options = options;
    it.summary = `${name} wants to run ${it.label}.`;
    it.target = it.label;
    if (req.toolCall?.rawInput !== undefined) it.preview = truncate(typeof req.toolCall.rawInput === "string" ? req.toolCall.rawInput : JSON.stringify(req.toolCall.rawInput, null, 2), 3000);
    if (settled || signal.aborted) return { outcome: "cancelled" };
    const choice = await askConfirmation(turn, it, emit);
    if (settled) return { outcome: "cancelled" };
    const picked = choice.optionId ? options.find((o) => o.id === choice.optionId) : choice.allow ? allowOpt : rejectOpt;
    const allowed = !signal.aborted && !!picked && picked.kind.startsWith("allow");
    delete it.options;
    if (picked) it.chose = picked.name;
    it.status = allowed ? "running" : "denied";
    if (allowed && it.writes) beforeWrite();
    emit({ type: allowed ? "tool_start" : "tool_end", item: { ...it } });
    if (signal.aborted || !picked) return { outcome: "cancelled" };
    return { outcome: "selected", optionId: picked.id };
  };

  const onElicitation = async (req: AcpElicitationRequest, reqSignal: AbortSignal): Promise<AcpElicitationResponse> => {
    if (settled || signal.aborted || reqSignal.aborted) return { action: "cancel" };
    if (host.permission() === null) return { action: "cancel" };
    // Non-interactive runs (`etude agent ask`, or a client with no screen to answer on) decline so they never block.
    if (Object.hasOwn(input, "autoConfirm") || !input.view) return { action: "decline" };
    const form = normalizeElicitationForm(req);
    if (!form) return { action: "decline" };

    const reqToolId = typeof req.toolCallId === "string" && req.toolCallId ? req.toolCallId : undefined;
    const existing = reqToolId ? tools.get(reqToolId) : undefined;
    let it: AgentItem & { type: "tool" };
    // Only convert the original tool placeholder. Each subsequent form needs its own answer and UI state.
    if (existing && existing.tool !== "ask_question" && existing.status !== "waiting") {
      it = existing;
      it.tool = "ask_question";
      delete it.writes;
      it.label = form.title || form.message || it.label;
    } else {
      const id = reqToolId && !tools.has(reqToolId) ? reqToolId : `elicit-${randomUUID().slice(0, 8)}`;
      it = { type: "tool", id, tool: "ask_question", label: form.title || form.message, status: "waiting" };
      tools.set(id, it);
      items.push(it);
      textItem = null;
      thought = null;
    }
    it.question = form;
    it.status = "waiting";
    if (settled || signal.aborted || reqSignal.aborted) {
      delete it.question;
      it.status = "denied";
      return { action: "cancel" };
    }
    const res = await askQuestion(turn, it, emit, reqSignal);
    delete it.question;
    const summary = summarizeQuestionAnswer(form, res);
    if (summary.chose) it.chose = summary.chose;
    else delete it.chose;
    it.output = summary.output;
    if (res.action === "decline") it.skipped = true;
    else delete it.skipped;
    it.status = res.action === "accept" ? "done" : "denied";
    if (!settled) emit({ type: "tool_end", item: { ...it } });
    return res;
  };

  // Steer: the agent's own way of taking words mid-turn, when it has one.
  turn.onSteer = async (words, atts) => {
    // Its place in the reply is where it was sent, whatever the agent writes while it's being handed over.
    const shown = atts.map(publicMeta);
    const mark: AgentItem = { type: "steer", text: words, ...(shown.length ? { attachments: shown } : {}) };
    items.push(mark);
    textItem = null;
    thought = null;
    // /steer only carries text, so files go as their paths on this computer: the agent opens them with its own tools.
    const files = atts.map((a) => `- ${a.name} (${a.kind}${a.pages ? `, ${a.pages} pages` : ""}): ${a.path}`);
    const said = [words, files.length ? `Attached${words ? "" : " (no words, just these)"}; open them from these paths:\n${files.join("\n")}` : ""].filter(Boolean).join("\n\n");
    if (!(await conn.steer(sid, said))) {
      items.splice(items.indexOf(mark), 1);
      return false;
    }
    emit({ type: "steer", text: words, ...(shown.length ? { attachments: shown } : {}) });
    return true;
  };
  // Stop: tell the agent, then give it a little while to wind down before the reply is saved.
  let cancelled = false;
  let promptRun: Promise<{ stopReason: string }> = Promise.resolve({ stopReason: "cancelled" });
  let woundTimer: ReturnType<typeof setTimeout> | null = null;
  const wound = new Promise<{ stopReason: string }>((resolve) => {
    turn.onStop = () => {
      cancelled = true;
      conn.cancel(sid);
      if (!woundTimer) {
        woundTimer = setTimeout(() => {
          conn.abandonSession(sid, promptRun);
          host.guideSent.delete(sid);
          host.tutorSent.delete(sid);
          resolve({ stopReason: "cancelled" });
        }, 8000);
        woundTimer.unref?.();
      }
    };
  });
  host.assertEnabled();
  promptRun = conn.prompt(sid, prompt, { onUpdate, onPermission, onElicitation });
  let r: { stopReason: string };
  try {
    r = await Promise.race([promptRun, wound]);
  } catch (e) {
    if (cancelled) return { text: text.trimStart(), name, stopped: true };
    throw e;
  } finally {
    if (planRetryTimer) {
      clearTimeout(planRetryTimer);
      planRetryTimer = null;
    }
    if (isAgy && sawPlanTool) syncAgyPlan(true);
    settled = true;
    if (woundTimer) clearTimeout(woundTimer);
    checkWrites();
  }
  for (const it of tools.values()) {
    if (it.status === "running" || it.status === "waiting") {
      delete it.question;
      it.status = cancelled ? "denied" : "done";
    }
  }
  emit({ type: "tasks", tasks: host.tasks() });
  usage = conn.sessionInfo.get(sid)?.usage ?? usage;
  if (cancelled || r.stopReason === "cancelled") return { text: text.trimStart(), name, stopped: true, usage };
  if (r.stopReason === "refusal") return { text: text.trimStart(), name, error: `${name} declined to answer`, usage };
  if (sentGuide) host.guideSent.add(sid);
  if (sentTutor) host.tutorSent.add(sid);
  return { text: text.trimStart(), name, usage };
}
