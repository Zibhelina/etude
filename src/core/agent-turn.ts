import type { AgentEvent, AgentItem, AttachmentMeta, LookResult } from "./agent-types.ts";

interface PendingConfirm {
  item: AgentItem & { type: "tool" };
  resolve(allow: boolean, optionId?: string): void;
}

export interface Turn {
  id: string;
  /** Hands words to the turn while it runs; false when they couldn't be taken. Unset until the turn can take them. */
  onSteer?: (text: string, attachments: AttachmentMeta[]) => Promise<boolean>;
  /** An external agent's turn: what Stop has to tell it. */
  onStop?: () => void;
  conversationId: string;
  abort: AbortController;
  pending: Map<string, PendingConfirm>;
  /** Looks waiting for the app to answer, by tool call id. */
  looks: Map<string, (r: LookResult | null) => void>;
  /** The reply so far, so a file it names can be shown while it's still being written. */
  items?: AgentItem[];
  /** Saves the reply as far as it got, marked as cut short. Called when the collection closes under a running turn. */
  cut?: () => void;
}

export type Emit = (event: AgentEvent) => void;

export interface TurnContext {
  turn: Turn;
  items: AgentItem[];
  emit: Emit;
  beforeWrite(): string;
  onChanged(): void;
}

/** Register before emitting so even a synchronous answer reaches this request. */
export async function askConfirmation(turn: Turn, item: PendingConfirm["item"], emit: Emit) {
  const { signal } = turn.abort;
  if (signal.aborted) return { allow: false, optionId: undefined };
  const onAbort = () => turn.pending.get(item.id)?.resolve(false);
  try {
    return await new Promise<{ allow: boolean; optionId?: string }>((resolve) => {
      turn.pending.set(item.id, { item, resolve: (allow, optionId) => resolve({ allow, optionId }) });
      signal.addEventListener("abort", onAbort, { once: true });
      emit({ type: "confirm", item });
    });
  } finally {
    turn.pending.delete(item.id);
    signal.removeEventListener("abort", onAbort);
  }
}
