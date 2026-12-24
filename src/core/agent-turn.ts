import { validateQuestionResponse } from "./agent-questions.ts";
import { AgentError, type AgentEvent, type AgentItem, type AttachmentMeta, type LookResult, type QuestionResponse } from "./agent-types.ts";

interface PendingConfirm {
  item: AgentItem & { type: "tool" };
  resolve(allow: boolean, optionId?: string): void;
}

export interface PendingQuestion {
  item: AgentItem & { type: "tool" };
  resolve(res: QuestionResponse): void;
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
  questions: Map<string, PendingQuestion>;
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

/** Register before emitting so even a synchronous answer reaches this question. */
export async function askQuestion(
  turn: Turn,
  item: PendingQuestion["item"],
  emit: Emit,
  extraSignal?: AbortSignal,
): Promise<QuestionResponse> {
  const { signal } = turn.abort;
  if (signal.aborted || extraSignal?.aborted) return { action: "cancel" };
  const onAbort = () => turn.questions.get(item.id)?.resolve({ action: "cancel" });
  try {
    return await new Promise<QuestionResponse>((resolve) => {
      let done = false;
      const finish = (res: QuestionResponse) => {
        if (done) return;
        done = true;
        resolve(res);
      };
      turn.questions.set(item.id, { item, resolve: finish });
      signal.addEventListener("abort", onAbort, { once: true });
      extraSignal?.addEventListener("abort", onAbort, { once: true });
      emit({ type: "confirm", item: { ...item } });
    });
  } finally {
    turn.questions.delete(item.id);
    signal.removeEventListener("abort", onAbort);
    extraSignal?.removeEventListener("abort", onAbort);
  }
}

/** How long the app gets to answer a look before the tool gives up. */
const LOOK_TIMEOUT_MS = 12_000;

/** Asks the app on screen for its text or a picture, and waits a little for the answer. */
export function askLook(turn: Turn, callId: string, mode: "text" | "image", emit: (e: AgentEvent) => void): Promise<LookResult | null> {
  return new Promise((resolve) => {
    let done = false;
    const finish = (r: LookResult | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      turn.looks.delete(callId);
      turn.abort.signal.removeEventListener("abort", onAbort);
      resolve(r);
    };
    const onAbort = () => finish(null);
    const timer = setTimeout(() => finish(null), LOOK_TIMEOUT_MS);
    turn.looks.set(callId, finish);
    turn.abort.signal.addEventListener("abort", onAbort);
    emit({ type: "look", id: callId, mode });
  });
}

/** Ends a turn: whatever it waits for is refused, and an external agent is told. */
export function stopTurn(t: Turn) {
  t.abort.abort();
  for (const p of t.pending.values()) p.resolve(false);
  for (const q of t.questions.values()) q.resolve({ action: "cancel" });
  t.onStop?.();
}

/** False when nothing waits under `callId`, or the option named doesn't match the answer. With the assistant off, the answer is no. */
export function answerConfirmation(turn: Turn | undefined, callId: string, allow: boolean, optionId: string | undefined, off: boolean): boolean {
  const p = turn?.pending.get(callId);
  if (!p) return false;
  if (optionId !== undefined) {
    const option = p.item.options?.find((o) => o.id === optionId);
    if (!option || option.kind.startsWith("allow") !== allow) return false;
  }
  if (off) p.resolve(false);
  else p.resolve(allow, optionId);
  return true;
}

/** False when no question waits under `callId`. With the assistant off, the question is cancelled. */
export function answerQuestion(turn: Turn | undefined, callId: string, raw: unknown, off: boolean): boolean {
  const p = turn?.questions.get(callId);
  if (!p || !p.item.question) return false;
  if (off) {
    p.resolve({ action: "cancel" });
    return true;
  }
  const validated = validateQuestionResponse(p.item.question, raw);
  if (!validated) throw new AgentError("invalid question response", 400);
  p.resolve(validated);
  return true;
}
