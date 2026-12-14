import type { AgentEvent, Item, Message } from "@/lib/agent";
import type { Live } from "./helpers";

/** Pure transitions. The stream owns the tool index and only publishes snapshots to React. */
export function reduceTurn(state: Live, event: AgentEvent, resumed = false, toolIndex?: ReadonlyMap<string, number>): Live {
  const { items } = state;
  const last = items.at(-1);
  const put = (item: Item, at = -1): Live => {
    const next = items.slice();
    next[at < 0 ? next.length : at] = item;
    return { ...state, items: next };
  };
  switch (event.type) {
    case "start":
      return { ...state, turnId: event.turnId, user: resumed ? state.user : event.userMessage };
    case "text":
      return last?.type === "text"
        ? put({ type: "text", text: last.text + event.delta }, items.length - 1)
        : put({ type: "text", text: event.delta });
    case "thought":
      return last?.type === "thought"
        ? put({ type: "thought", text: last.text + event.delta, ms: event.ms }, items.length - 1)
        : put({ type: "thought", text: event.delta, ms: event.ms });
    case "tool_start":
    case "tool_end":
    case "confirm": {
      const index = toolIndex ? toolIndex.get(event.item.id) : items.findIndex((item) => item.type === "tool" && item.id === event.item.id);
      return put(event.item, index);
    }
    case "ui": return put({ type: "ui", action: event.action, path: event.path });
    case "steer": return put({ type: "steer", text: event.text, ...(event.attachments?.length ? { attachments: event.attachments } : {}) });
    case "plan": return put({ type: "plan", entries: event.entries }, items.findIndex((item) => item.type === "plan"));
    case "changed": return { ...state, changed: true };
    case "error": return { ...state, error: event.error };
    default: return state;
  }
}

/** A resumed turn may already have its question or answer in saved history. */
export function finishTurn(messages: Message[], user: Message | null, answer: Message) {
  return [...messages.filter((m) => m.id !== answer.id && m.id !== user?.id), ...(user ? [user] : []), answer];
}
