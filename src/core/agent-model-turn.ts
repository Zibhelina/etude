import { readFileSync } from "node:fs";
import { AiError, type AgentEffort, type ChatProvider } from "./ai.ts";
import { publicMeta } from "./agent-attachments.ts";
import { sanitizeLlmHistory } from "./agent-history.ts";
import { steerNote, truncate } from "./agent-labels.ts";
import { llmTurn, type LlmMessage, type ToolCall } from "./agent-llm.ts";
import type { ToolResult } from "./agent-tool-runner.ts";
import { toolSpecsFor } from "./agent-tool-specs.ts";
import type { TurnContext } from "./agent-turn.ts";
import type { AttachmentMeta, ContextUse, UserContent } from "./agent-types.ts";

export const AGENT_MAX_TOOL_CALLS = 25;
const SHOT_NOTE = "(The screenshot of the Etude window you asked for.)";

interface ModelTurnHost {
  home: string;
  assertCanSend(): void;
  assertEnabled(): void;
  isReadOnly(call: ToolCall): Promise<boolean>;
  execute(call: ToolCall): Promise<ToolResult>;
  userText(content: UserContent): string;
}

export interface ModelTurn {
  provider: ChatProvider;
  system: string;
  messages: LlmMessage[];
  effort: AgentEffort;
  screen: boolean;
  changes: string[];
  modelName?: string;
  usage?: ContextUse;
}

/** Keep text and complete tool exchanges. Neither screenshots nor steered image bytes enter history. */
export function savedExchanges(messages: LlmMessage[]): LlmMessage[] {
  return sanitizeLlmHistory(messages.map((m): LlmMessage => {
    if (m.role === "tool") return { ...m, content: truncate(m.content, 2000) };
    if (m.role !== "user" || !m.images?.length) return m;
    return { role: "user", content: m.content === SHOT_NOTE ? `${SHOT_NOTE} (not kept after this reply)` : m.content };
  }));
}

export function modelMessage(content: string, atts: AttachmentMeta[], provider: ChatProvider): LlmMessage {
  const images = provider.vision === false ? [] : atts.filter((a) => a.kind === "image").map((a) => `data:${a.mime};base64,${readFileSync(a.path).toString("base64")}`);
  return { role: "user", content, ...(images.length ? { images } : {}) };
}

export async function runModelTurn(host: ModelTurnHost, ctx: TurnContext, state: ModelTurn): Promise<string> {
  const { turn, items, emit } = ctx;
  const { provider, messages, system, effort, changes } = state;
  const tools = toolSpecsFor(state.screen, provider);
  let calls = 0;
  // Steer, for a model Etude runs itself: the words wait here and go in after the step that's running.
  const steers: { words: string; atts: AttachmentMeta[] }[] = [];
  // What was steered, as the next user message: the words, the files listed (small ones inline), pictures as pictures.
  const steerMessage = (): LlmMessage => {
    const list = steers.splice(0);
    const atts = list.flatMap((x) => x.atts);
    const content = host.userText({ text: steerNote(list.map((x) => x.words).filter(Boolean)), attachments: atts.map(publicMeta) });
    return modelMessage(content, atts, provider);
  };
  let cutText = false;
  turn.onSteer = async (words, atts) => {
    steers.push({ words, atts });
    const shown = atts.map(publicMeta);
    items.push({ type: "steer", text: words, ...(shown.length ? { attachments: shown } : {}) });
    cutText = true;
    emit({ type: "steer", text: words, ...(shown.length ? { attachments: shown } : {}) });
    return true;
  };

  for (let round = 0; round < AGENT_MAX_TOOL_CALLS + 2; round++) {
    let textItem: { type: "text"; text: string } | null = null;
    host.assertCanSend();
    const res = await llmTurn({
      provider,
      home: host.home,
      system,
      messages,
      tools: calls >= AGENT_MAX_TOOL_CALLS ? [] : tools,
      signal: turn.abort.signal,
      effort,
      onText: (d) => {
        if (!textItem || cutText) {
          textItem = { type: "text", text: "" };
          items.push(textItem);
          cutText = false;
        }
        textItem.text += d;
        emit({ type: "text", delta: d });
      },
    });
    state.modelName = res.model;
    if (res.tokens) {
      state.usage = { used: res.tokens, size: null };
      emit({ type: "usage", usage: state.usage });
    }
    if (process.env.ETUDE_AGENT_TRACE) process.stderr.write(`[agent] step ${round + 1}: ${res.ms} ms, ${res.toolCalls.length} call(s), ${res.text.length} chars\n`);
    if (res.text && !textItem) items.push({ type: "text", text: res.text });
    if (!res.toolCalls.length) {
      // Words that came while the answer was being written: it isn't the last word yet.
      if (steers.length) {
        messages.push({ role: "assistant", content: res.text }, steerMessage());
        continue;
      }
      return res.text;
    }
    // Calls in one step run together when none of them writes or asks the user; otherwise in order.
    const shots: string[] = [];
    const runOne = async (call: ToolCall): Promise<string> => {
      if (turn.abort.signal.aborted) throw new AiError("stopped");
      host.assertEnabled();
      // Keeping the plan current isn't work: it doesn't count toward the limit.
      if (call.name !== "plan") calls++;
      if (calls > AGENT_MAX_TOOL_CALLS) return `Tool-call limit (${AGENT_MAX_TOOL_CALLS}) reached for this message. Stop and tell the user what is done and what is left.`;
      const r = await host.execute(call);
      if (r.image) shots.push(r.image);
      if (r.change && !changes.includes(r.change)) changes.push(r.change);
      if (r.wrote) ctx.onChanged();
      return r.output;
    };
    // A step that is the reply plus only ui calls (open the deck) ends the turn: there's nothing left for the model to read.
    const uiOnly = res.text.trim().length > 0 && res.toolCalls.every((c) => c.name === "ui");
    const readOnly = await Promise.all(res.toolCalls.map((c) => host.isReadOnly(c)));
    let outputs: string[];
    if (res.toolCalls.length > 1 && readOnly.every(Boolean)) outputs = await Promise.all(res.toolCalls.map(runOne));
    else {
      outputs = [];
      for (const call of res.toolCalls) outputs.push(await runOne(call));
    }
    // Push assistant toolCalls atomically with their tool results so an abort/error never leaves orphaned calls.
    messages.push(
      { role: "assistant", content: res.text, toolCalls: res.toolCalls },
      ...res.toolCalls.map((call, i): LlmMessage => ({ role: "tool", toolCallId: call.id, name: call.name, content: outputs[i] })),
    );
    // Tool results are text, so a screenshot reaches the model as a picture in the next message.
    if (shots.length) messages.push({ role: "user", content: SHOT_NOTE, images: shots });
    const steered = steers.length > 0;
    if (steered) messages.push(steerMessage());
    if (uiOnly && !steered && outputs.every((o) => o === "ok")) {
      return res.text;
    }
  }
  return "";
}
