import { truncate } from "./agent-labels.ts";
import type { LlmMessage } from "./agent-llm.ts";
import type { AgentItem, AgentMessage, AssistantContent, UserContent } from "./agent-types.ts";

/** History (in characters) past which a chat with a model is compacted before the next message: about 100k tokens. */
export const AGENT_COMPACT_AT = 400_000;
/** Messages kept as they are when a chat is compacted on its own (the latest exchanges). */
export const COMPACT_KEEP = 6;

/**
 * Drops any assistant tool-call batch whose `toolCalls` lack complete matching `role: "tool"`
 * results immediately following it, and drops stray `role: "tool"` messages without an active batch.
 */
export function sanitizeLlmHistory(msgs: LlmMessage[]): LlmMessage[] {
  const out: LlmMessage[] = [];
  let i = 0;
  while (i < msgs.length) {
    const m = msgs[i];
    if (m.role === "assistant" && m.toolCalls?.length) {
      const needed = new Set(m.toolCalls.map((c) => c.id));
      const matched = new Map<string, LlmMessage>();
      let j = i + 1;
      while (j < msgs.length && msgs[j].role === "tool") {
        const t = msgs[j] as Extract<LlmMessage, { role: "tool" }>;
        if (needed.has(t.toolCallId) && !matched.has(t.toolCallId)) {
          matched.set(t.toolCallId, t);
        }
        j++;
      }
      if (matched.size === needed.size) {
        out.push(m);
        for (const c of m.toolCalls) out.push(matched.get(c.id)!);
      } else if (j < msgs.length && m.content.trim()) {
        out.push({ role: "assistant", content: m.content });
      }
      i = j;
      continue;
    }
    if (m.role === "tool") {
      i++;
      continue;
    }
    out.push(m);
    i++;
  }
  return out;
}

/** A message as the app and the CLI see it: a side chat's copy of the main chat stays on the server. */
export function shownMessage(m: AgentMessage): AgentMessage {
  const c = m.content as UserContent;
  if (m.role !== "user" || !c.btw?.context) return m;
  const { context: _c, ...btw } = c.btw;
  return { ...m, content: { ...c, btw } };
}

/** Keep item positions stable: they key the text and widgets that stay mounted when a work fold opens. */
export function compactMessage(message: AgentMessage) {
  if (message.role === "user") return shownMessage(message);
  const { llm: _llm, shown: _shown, items, ...content } = message.content as AssistantContent;
  let deferredWork = false;
  const summary = items.map((item) => {
    if (item.type === "tool") {
      if (!item.lookup) deferredWork = true;
      return { type: item.type, id: item.id, tool: item.tool, status: item.status, lookup: item.lookup, label: "" };
    }
    if (item.type === "thought") {
      const deferred = item.text.trim() ? true : undefined;
      if (deferred) deferredWork = true;
      return { type: item.type, ms: item.ms, text: "", deferred };
    }
    return item;
  });
  return { ...message, content: { ...content, items: summary, ...(deferredWork ? { deferredWork } : {}) } };
}

/** The deferred items for a compact reply, at their original positions. */
export function deferredItems(items: AgentItem[]) {
  if (!Array.isArray(items)) return [];
  return items.map((item) => (item.type === "tool" && !item.lookup) || (item.type === "thought" && item.text.trim()) ? item : null);
}

export function sideChatContext(lines: string[], who: string, turn?: { items?: AgentItem[] }): string {
  const out: string[] = [];
  if (lines.length) out.push(`<main-chat>\n${lines.join("\n\n")}\n</main-chat>`);
  if (turn) {
    const steps: string[] = [];
    let said = "";
    for (const it of turn.items ?? []) {
      if (it.type === "text") said += it.text;
      else if (it.type === "tool") steps.push(`- ${it.label || it.tool}${it.summary ? `: ${it.summary}` : ""} (${it.status === "done" ? "done" : it.status === "running" ? "running now" : it.status})`);
      else if (it.type === "plan") steps.push(`- plan: ${it.entries.map((e) => `${e.content} [${e.status}]`).join("; ")}`);
      else if (it.type === "steer") steps.push(`- the user added: ${it.text}`);
    }
    const doing = [
      `${who} was still working on its reply to the last user message when the side question was asked.`,
      steps.length ? `Steps so far:\n${steps.slice(-30).join("\n")}` : "No steps yet.",
      said.trim() ? `Written so far:\n${truncate(said.trim(), 6000)}` : "",
    ].filter(Boolean);
    out.push(`<main-chat-now>\n${doing.join("\n\n")}\n</main-chat-now>`);
  } else if (lines.length) out.push(`<main-chat-now>\nThe main chat was idle: its last reply had finished.\n</main-chat-now>`);
  return out.join("\n\n");
}

/** About how much a history costs to send, in characters. */
export function historySize(h: LlmMessage[]): number {
  return h.reduce((n, m) => n + m.content.length + (m.role === "assistant" && m.toolCalls ? m.toolCalls.reduce((a, c) => a + c.arguments.length, 0) : 0), 0);
}

/** The messages eligible to be compacted before `before` (leaving out the newest `keep`, ending on a reply). */
export function compactableMessages(messages: AgentMessage[], cleared: number, prev: { upTo: number } | null, opts: { before?: number; keep?: number }): AgentMessage[] {
  let rows = messages.filter((m) => m.id > cleared && (!prev || m.id > prev.upTo) && (opts.before === undefined || m.id < opts.before));
  if (opts.keep) rows = rows.slice(0, Math.max(0, rows.length - opts.keep));
  while (rows.length && rows[rows.length - 1].role === "user") rows.pop();
  return rows;
}

export function compactionTranscript(messages: LlmMessage[]): string {
  const lines: string[] = [];
  for (const m of messages) {
    if (m.role === "tool") lines.push(`[${m.name} result] ${truncate(m.content, 600)}`);
    else if (m.role === "assistant") {
      if (m.content.trim()) lines.push(`Assistant: ${m.content.trim()}`);
      for (const c of m.toolCalls ?? []) lines.push(`[called ${c.name} ${truncate(c.arguments, 400)}]`);
    } else lines.push(`User: ${m.content.trim()}`);
  }
  let chat = lines.join("\n\n");
  if (chat.length > 240_000) chat = `…\n${chat.slice(-240_000)}`;
  return chat;
}

export function titleTranscript(messages: LlmMessage[]): string {
  return messages
    .filter((m) => m.role !== "tool")
    .map((m) => `${m.role === "user" ? "User" : "Assistant"}: ${m.content.replace(/<file[\s\S]*?<\/file>/g, "[file]").slice(0, 600)}`)
    .filter((l) => !/^Assistant: $/.test(l))
    .join("\n")
    .slice(-4000);
}

export function cleanTitle(text: string): string {
  return text
    .replace(/^["'“”‘’\s#*]+|["'“”‘’\s.]+$/g, "")
    .split(/\s+/)
    .slice(0, 6)
    .join(" ")
    .slice(0, 60);
}
