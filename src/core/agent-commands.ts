import type { AcpCommand } from "./acp.ts";
import type { ChatCommand } from "./agent-types.ts";

/** Etude's own slash commands, for a chat with a model. */
const CLEAR_COMMAND: ChatCommand = { name: "clear", description: "Start over: the earlier messages stay on screen but leave the context", builtin: true };
const BTW_COMMAND: ChatCommand = { name: "btw", description: "Ask something on the side, in a chat beside this one that knows it, without interrupting it", hint: "<question>", builtin: true };
export const MODEL_COMMANDS: ChatCommand[] = [CLEAR_COMMAND, { name: "compact", description: "Summarize the chat so far, so it takes less of the model's context", hint: "[what to keep]", builtin: true }, BTW_COMMAND];
/** An agent's own commands plus Etude's /clear (unless the agent has a /clear of its own) and /btw (always Etude's). */
export const withClear = (commands: AcpCommand[]): ChatCommand[] => [...commands.filter((c) => c.name !== "btw"), ...(commands.some((c) => c.name === "clear") ? [] : [CLEAR_COMMAND]), BTW_COMMAND];
/** `/btw <question>`: the question, or "" for a bare /btw. Null for any other message. */
export function btwQuestion(text: string): string | null {
  const m = /^\/btw(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m ? (m[1] ?? "").trim() : null;
}
