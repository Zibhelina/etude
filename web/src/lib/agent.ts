// Client for the in-app assistant: conversations, attachments, and the streamed turn.
import type { LocalAgentDiscovery } from "../../../src/core/acp-agents.ts";
import type {
  QuestionField,
  QuestionOption,
  QuestionPrompt,
  QuestionResponse,
  QuestionValue,
} from "../../../src/core/agent-questions.ts";
import { useCallback, useEffect, useState } from "react";

export type { QuestionField, QuestionOption, QuestionPrompt, QuestionResponse, QuestionValue };
import { onWindowWake } from "@/lib/focus-wake";
import { REMOTE_AGENT_EVENT, remoteAgentNow } from "@/lib/remote-agent";
import { apiToken, etudeFetch, isLocal } from "./transport";
import { safeJsonParse } from "./http";
import { translateApiError } from "./i18n";
import { ensureRealtimeReady, isRealtimeConnected, subscribeTasks, subscribeTurn } from "./realtime";

export interface Attachment {
  id: string;
  name: string;
  kind: "image" | "pdf" | "text" | "anki" | "file";
  mime: string;
  bytes: number;
  pages?: number;
  url?: string;
}

/** A file an external agent changed in one step: before (null for a new file) and after. */
export interface FileDiff {
  path: string;
  oldText: string | null;
  newText: string;
  startLine?: number;
  cut?: boolean;
}

/** One step of the plan a reply works through. */
export interface PlanEntry {
  content: string;
  status: "pending" | "in_progress" | "completed" | "skipped" | "failed";
  priority?: "high" | "medium" | "low";
}

/** A slash command the message box offers: the agent's own, or Etude's (`builtin`). */
export interface ChatCommand {
  name: string;
  description?: string;
  hint?: string;
  builtin?: boolean;
}

export interface ToolItem {
  type: "tool";
  id: string;
  tool: string;
  label: string;
  argv?: string[];
  status: "running" | "done" | "error" | "denied" | "waiting";
  exit?: number;
  output?: string;
  writes?: boolean;
  preview?: string;
  summary?: string;
  action?: string;
  target?: string;
  change?: string;
  lookup?: boolean;
  /** An external agent asking permission: its own choices. */
  options?: { id: string; name: string; kind: string }[];
  /** An interactive question waiting for the user's answer. */
  question?: QuestionPrompt;
  chose?: string;
  skipped?: boolean;
  /** Files the step changed. */
  diffs?: FileDiff[];
}

export type Item =
  | { type: "text"; text: string }
  | ToolItem
  | { type: "ui"; action: string; path?: string }
  | { type: "thought"; text: string; ms: number; deferred?: boolean }
  | { type: "steer"; text: string; attachments?: Attachment[] }
  | { type: "plan"; entries: PlanEntry[] };

/** How much Ask asks before it acts: before every change, only before what could do harm, or never. */
export type Permission = "ask" | "dangerous" | "allow";

/** How full the context window is; `size` is null when the provider doesn't say how big the window is. */
export interface ContextUse {
  used: number;
  size: number | null;
}

/** Live local-model preload / prompt prefill telemetry polled while a local turn is waiting. */
export interface LocalProgress {
  phase: "idle" | "queued" | "loading" | "prefill" | "generating";
  model: string | null;
  progress: number | null;
  etaSec: number | null;
  elapsedSec: number | null;
  processedTokens: number | null;
  cachedTokens: number | null;
  totalTokens: number | null;
  tokensPerSec: number | null;
  estimated?: boolean;
}

import type { ChatControl } from "./agent-control-types.ts";
export type { ChatControl } from "./agent-control-types.ts";

export interface ChatControls {
  controls: ChatControl[];
  usage?: ContextUse;
  live: boolean;
  commands?: ChatCommand[];
}

export interface UserContent {
  text: string;
  attachments: Attachment[];
  /** The first message of a side chat (/btw): the chat it was asked beside. */
  btw?: { from: string; title: string };
}

/** `/btw <question>`: the question ("" for a bare /btw); null for any other message. */
export function btwQuestion(text: string): string | null {
  const m = /^\/btw(?:\s+([\s\S]*))?$/i.exec(text.trim());
  return m ? (m[1] ?? "").trim() : null;
}

export interface AssistantContent {
  text: string;
  items: Item[];
  deferredWork?: boolean;
  model: string;
  ms: number;
  error?: string;
  stopped?: boolean;
  /** The server closed before the reply finished: this is as far as it got. */
  cut?: boolean;
  changed: boolean;
  changes?: string[];
  modelRef?: string;
  usage?: ContextUse;
}

export interface Message {
  id: number;
  conversationId: string;
  role: "user" | "assistant";
  content: UserContent | AssistantContent;
  created: string;
  snapshot: string | null;
  undone: boolean;
  canUndo: boolean;
}

export interface Conversation {
  id: string;
  title: string;
  autoTitle?: boolean;
  model: string | null;
  created: string;
  updated: string;
  acpSession?: string;
  /** Pinned to the top of the chat list. */
  pinned?: boolean;
  /** The agent profile the chat is with (settings.agentProfiles); older chats are Minimi's. */
  profile: string;
  /** Working folder on this computer for an external agent, when this chat overrides the agent's default. */
  cwd?: string;
}

export type ModelProvider =
  | "etude"
  | "chatgpt"
  | "anthropic"
  | "openai"
  | "gemini"
  | "groq"
  | "deepseek"
  | "xai"
  | "trustedrouter"
  | "openrouter"
  | "local"
  | "custom"
  | "agent";

export interface ModelGroup {
  provider: ModelProvider;
  label: string;
  models: { ref: string; name: string; vision?: boolean }[];
  error?: string;
}

export interface BackgroundTask {
  id: string;
  name: string;
  title: string;
  kind?: string;
  startedAt: number;
}

export type AgentEvent =
  | { type: "start"; turnId: string; conversation: Conversation; userMessage: Message }
  | { type: "text"; delta: string }
  | { type: "tool_start"; item: ToolItem }
  | { type: "tool_end"; item: ToolItem }
  | { type: "confirm"; item: ToolItem }
  | { type: "ui"; action: string; path?: string }
  | { type: "changed" }
  | { type: "title"; conversation: Conversation }
  | { type: "done"; message: Message }
  | { type: "error"; error: string }
  | { type: "look"; id: string; mode: "text" | "image" }
  | { type: "thought"; delta: string; ms: number }
  | { type: "plan"; entries: PlanEntry[] }
  | { type: "steer"; text: string; attachments?: Attachment[] }
  | { type: "usage"; usage: ContextUse | null }
  | { type: "controls"; controls: ChatControls }
  | { type: "tasks"; tasks: BackgroundTask[] };

function headers(json = true): Record<string, string> {
  return json ? { "Content-Type": "application/json" } : {};
}

type AgentErrorData = { error?: string | { message?: string; code?: string }; code?: string; provider?: string };

/** Keep agent-specific metadata while translating only recognized backend codes. */
function agentHttpError(res: Response, data: AgentErrorData | null): Error {
  const nested = typeof data?.error === "object" && data.error !== null ? data.error : undefined;
  const message = typeof data?.error === "string" ? data.error : nested?.message ?? (res.statusText || `HTTP ${res.status}`);
  const code = typeof data?.code === "string" ? data.code : typeof nested?.code === "string" ? nested.code : undefined;
  return Object.assign(new Error(translateApiError(message, code)), code ? { code } : {}, data?.provider ? { provider: data.provider } : {});
}

async function call<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const res = await etudeFetch(path, {
    method,
    headers: headers(body !== undefined || method !== "GET"),
    body: body !== undefined ? JSON.stringify(body) : method !== "GET" ? "{}" : undefined,
    ...(signal ? { signal } : {}),
  });
  const text = await res.text();
  const data = safeJsonParse<T & AgentErrorData>(text);
  if (!res.ok) throw agentHttpError(res, data);
  return data as T;
}

const enc = encodeURIComponent;
type ConvListResponse = { conversations: Conversation[]; running: string[]; background?: string[] };
type ConversationRequest = Promise<ConvListResponse> & { readonly startedAtGen: number };
let listInflight: ConversationRequest | null = null;
let chatGeneration = 0;
export const nextChatGeneration = () => ++chatGeneration;

export interface AgentTarget {
  conversation?: string | null;
  profile?: string | null;
  model?: string | null;
  harness?: string | null;
}

export interface AgentReadiness {
  status: "loading" | "off" | "unconfigured" | "ready" | "unavailable" | "error";
  reason?: string;
}

const readinessEvents = ["etude:ai-settings-changed", "etude:ai-keys-changed", "etude:ai-consent", "etude:agent-profiles"];

/** A null target defers the check (e.g. until a restored conversation loads); {} checks the default assistant. */
export function useAgentReadiness(target: AgentTarget | null = {}) {
  const params = new URLSearchParams();
  for (const key of ["conversation", "profile", "model", "harness"] as const) {
    const value = target?.[key];
    if (value) params.set(key, value);
  }
  const query = target === null ? null : params.toString();
  const [revision, setRevision] = useState(0);
  const retry = useCallback(() => setRevision((n) => n + 1), []);
  const [result, setResult] = useState<{ query: string; revision: number; value: AgentReadiness }>();
  useEffect(() => {
    if (query === null) return;
    let current: AbortController | undefined;
    const initialRemote = remoteAgentNow();
    let lastRemoteUrl = initialRemote.url;
    let lastRemoteStatus = initialRemote.status;
    const check = () => {
      current?.abort();
      const ctl = (current = new AbortController());
      const save = (value: AgentReadiness) => {
        if (!ctl.signal.aborted) setResult({ query, revision, value });
      };
      void call<AgentReadiness>("GET", `/api/agent/readiness${query ? `?${query}` : ""}`, undefined, ctl.signal)
        .then((r) => save(["off", "unconfigured", "ready", "unavailable", "error"].includes(r?.status) ? r : { status: "error" }))
        .catch(() => save({ status: "error" }));
    };
    const onRemote = () => {
      const next = remoteAgentNow();
      if (next.status === "checking") return;
      if (next.url === lastRemoteUrl && next.status === lastRemoteStatus) return;
      lastRemoteUrl = next.url;
      lastRemoteStatus = next.status;
      check();
    };
    check();
    // Revalidate silently on external window focus or iOS/mobile foreground wake, revoking immediately for policy changes.
    const offWake = onWindowWake(check, { cooldownMs: 1500, visibility: true });
    window.addEventListener(REMOTE_AGENT_EVENT, onRemote);
    for (const event of readinessEvents) window.addEventListener(event, retry);
    return () => {
      current?.abort();
      offWake();
      window.removeEventListener(REMOTE_AGENT_EVENT, onRemote);
      for (const event of readinessEvents) window.removeEventListener(event, retry);
    };
  }, [query, revision, retry]);
  // Never lend the last profile's permission to a different target for even one render.
  const value: AgentReadiness = result && result.query === query && result.revision === revision ? result.value : { status: "loading" };
  return { ...value, retry };
}

export const agentApi = {
  hermes: (signal?: AbortSignal) => call<LocalAgentDiscovery>("GET", "/api/agent/hermes", undefined, signal),
  models: (force = false) => call<{ configured: boolean; default: string | null; groups: ModelGroup[] }>("GET", `/api/agent/models${force ? "?force=1" : ""}`),
  localProgress: (model?: string | null) => call<LocalProgress>("GET", `/api/agent/local-progress${model ? `?model=${enc(model)}` : ""}`),
  list: () => {
    if (listInflight) return listInflight;
    const startedAtGen = nextChatGeneration();
    const p = Object.assign(call<ConvListResponse>("GET", "/api/agent/conversations").finally(() => {
      if (listInflight === p) listInflight = null;
    }), { startedAtGen });
    listInflight = p;
    return p;
  },
  get: (id: string, compact = false) => call<Conversation & { messages: Message[]; running: string | null; tasks?: BackgroundTask[] }>("GET", `/api/agent/conversations/${enc(id)}${compact ? "?compact=1" : ""}`),
  work: (conv: string, message: number, created: string, signal: AbortSignal) =>
    call<{ items: (ToolItem | Extract<Item, { type: "thought" }> | null)[] }>("GET", `/api/agent/conversations/${enc(conv)}/messages/${message}/work?created=${enc(created)}`, undefined, signal),
  create: (model: string | null, profile?: string | null, cwd?: string | null) =>
    call<Conversation>("POST", "/api/agent/conversations", { model, ...(profile ? { profile } : {}), ...(cwd ? { cwd } : {}) }),
  /** `agentSession`: the chat's session in the agent's own history (Hermes), deleted with it or why not. */
  remove: (id: string) => call<{ deleted: string; agentSession?: { id: string; deleted: boolean; error?: string } }>("DELETE", `/api/agent/conversations/${enc(id)}`),
  setModel: (id: string, model: string) => call<Conversation>("PATCH", `/api/agent/conversations/${enc(id)}`, { model }),
  setCwd: (id: string, cwd: string | null) => call<Conversation>("PATCH", `/api/agent/conversations/${enc(id)}`, { cwd }),
  checkCwd: (path: string) => call<{ path: string }>("POST", "/api/agent/cwd/check", { path }),
  pin: (id: string, pinned: boolean) => call<Conversation>("PATCH", `/api/agent/conversations/${enc(id)}`, { pinned }),
  search: (q: string) => call<{ results: { id: string; snippet: string; role: "title" | "user" | "assistant" }[] }>("GET", `/api/agent/conversations/search?q=${enc(q)}`),
  rename: (id: string, title: string) => call<Conversation>("PATCH", `/api/agent/conversations/${enc(id)}`, { title }),
  controls: (conv: string | null, profile: string, warm = false, harness?: string, signal?: AbortSignal) =>
    call<ChatControls>("GET", `/api/agent/controls?${conv ? `conv=${enc(conv)}` : `profile=${enc(profile)}`}${warm ? "&warm=1" : ""}${harness ? `&harness=${enc(harness)}` : ""}`, undefined, signal),
  refreshControls: (conv: string | null, profile: string, harness?: string) =>
    call<ChatControls>("POST", `/api/agent/controls/refresh?${conv ? `conv=${enc(conv)}` : `profile=${enc(profile)}`}${!conv && harness ? `&harness=${enc(harness)}` : ""}`),
  setControl: (conv: string, id: string, value: string, confirmed = false) => call<ChatControls>("PUT", `/api/agent/conversations/${enc(conv)}/controls/${enc(id)}`, { value, ...(confirmed ? { confirmed } : {}) }),
  confirm: (turn: string, callId: string, allow: boolean, optionId?: string) => call("POST", `/api/agent/turns/${enc(turn)}/confirm`, { callId, allow, ...(optionId ? { optionId } : {}) }),
  answerQuestion: (turn: string, callId: string, response: QuestionResponse) =>
    call("POST", `/api/agent/turns/${enc(turn)}/answer`, { callId, ...response }),
  look: (turn: string, callId: string, r: { text?: string; image?: string; width?: number; height?: number; error?: string }) => call("POST", `/api/agent/turns/${enc(turn)}/look`, { callId, ...r }),
  stop: (turn: string) => call("POST", `/api/agent/turns/${enc(turn)}/stop`, {}),
  /** /btw: a side chat beside `conv`, asked `text` right away; follow its turn like any running one. */
  btw: (conv: string, body: { text: string; model?: string | null; effort?: string; controls?: Record<string, string>; page?: string; view?: unknown }) =>
    call<{ turnId: string; conversation: Conversation; userMessage: Message }>("POST", `/api/agent/conversations/${enc(conv)}/btw`, body),
  /** Words for the reply being written; `steered` is false when its agent can't take them mid-reply. */
  steer: (turn: string, text: string, attachments: string[] = []) => call<{ steered: boolean }>("POST", `/api/agent/turns/${enc(turn)}/steer`, { text, attachments }),
  permission: () => call<{ permission: Permission }>("GET", "/api/agent/permission"),
  setPermission: (permission: Permission) => call<{ permission: Permission }>("PUT", "/api/agent/permission", { permission }),
  undo: (id: string, messageId: number) => call<{ restored: string; undone: number[] }>("POST", `/api/agent/conversations/${enc(id)}/undo`, { messageId }),
  attachmentUrl: (conv: string, id: string) => `/api/agent/conversations/${enc(conv)}/attachments/${enc(id)}${apiToken() ? `?token=${enc(apiToken()!)}` : ""}`,
  async upload(conv: string, file: File): Promise<Attachment> {
    const res = await etudeFetch(`/api/agent/conversations/${enc(conv)}/attachments?name=${enc(file.name || "pasted.png")}`, {
      method: "POST",
      headers: { ...headers(false), "Content-Type": "application/octet-stream" },
      body: file,
    });
    const data = safeJsonParse<Attachment & AgentErrorData>(await res.text());
    if (!res.ok) throw agentHttpError(res, data);
    return data as Attachment;
  },
  /** Posts a message and calls `on` for every streamed event. Resolves when the stream ends. */
  async send(
    conv: string,
    body: { text: string; attachments: string[]; model?: string | null; effort?: string; controls?: Record<string, string>; page?: string; view?: { lines: string[]; selection?: string } },
    on: (e: AgentEvent) => void,
    signal?: AbortSignal,
  ): Promise<void> {
    // Prefer multiplexed WebSocket streaming so parallel agent turns consume 0 HTTP/1.1 pool slots.
    if (!isLocal() && (isRealtimeConnected() || (await ensureRealtimeReady(150)))) {
      const res = await etudeFetch(`/api/agent/conversations/${enc(conv)}/messages`, {
        method: "POST",
        headers: headers(),
        body: JSON.stringify({ ...body, async: true }),
        signal,
      });
      if (!res.ok) {
        const data = safeJsonParse<AgentErrorData>(await res.text());
        throw agentHttpError(res, data);
      }
      if ((res.headers.get("content-type") ?? "").includes("text/event-stream") && res.body) {
        await readEvents(res.body, on, signal);
        return;
      }
      const started = safeJsonParse<{ turnId?: string; conversation?: Conversation; userMessage?: Message }>(await res.text());
      if (!started?.turnId || !started.conversation || !started.userMessage) {
        throw new Error("unexpected response starting agent turn");
      }
      if (signal?.aborted) return;
      on({ type: "start", turnId: started.turnId, conversation: started.conversation, userMessage: started.userMessage });
      if (signal?.aborted) return;
      const reason = await subscribeTurn(started.turnId, { fresh: true }, (e) => on(e), signal);
      if (reason === "disconnected") {
        // Signal mid-turn disconnect to callers: Study surfaces the error; AgentPanel enters savedAfterBreak/resume.
        throw new Error("realtime stream disconnected");
      }
      return;
    }
    const res = await etudeFetch(`/api/agent/conversations/${enc(conv)}/messages`, { method: "POST", headers: headers(), body: JSON.stringify(body), signal });
    if (!res.ok || !res.body) {
      const data = safeJsonParse<AgentErrorData>(await res.text());
      // `ai_consent` (the iPhone app): nothing was sent; `provider` is who the person has to agree to first.
      throw agentHttpError(res, data);
    }
    await readEvents(res.body, on, signal);
  },
  /**
   * Picks up a turn that's still running (the window reloaded mid-reply): `on` gets what it did so far with `replay`
   * true, then the rest live. False when the turn is already over.
   */
  async follow(turn: string, on: (e: AgentEvent, replay: boolean) => void, signal?: AbortSignal): Promise<boolean> {
    if (!isLocal() && (isRealtimeConnected() || (await ensureRealtimeReady(150)))) {
      const reason = await subscribeTurn(turn, { fresh: false }, on, signal);
      return reason !== "missing";
    }
    const res = await etudeFetch(`/api/agent/turns/${enc(turn)}/events`, { headers: headers(false), signal });
    if (res.status === 404) return false;
    if (!res.ok || !res.body) {
      const data = safeJsonParse<AgentErrorData>(await res.text());
      throw agentHttpError(res, data);
    }
    await readEvents(res.body, (e) => on(e, !!(e as { replay?: boolean }).replay), signal);
    return true;
  },
  /** Streams live updates to a conversation's background processes until aborted (multiplexed over /api/ws). */
  watchTasks(convId: string, on: (tasks: BackgroundTask[]) => void, signal?: AbortSignal): Promise<void> {
    if (signal?.aborted || isLocal()) return Promise.resolve();
    return new Promise<void>((resolve) => {
      const unsub = subscribeTasks(convId, on);
      const stop = () => {
        unsub();
        resolve();
      };
      if (signal) signal.addEventListener("abort", stop, { once: true });
    });
  },
};

/** Reads a server-sent event stream, calling `on` with each event's JSON. */
async function readEvents(body: ReadableStream<Uint8Array>, on: (e: AgentEvent) => void, signal?: AbortSignal) {
  const reader = body.getReader();
  const dec = new TextDecoder();
  let buf = "";
  const emitBlock = (block: string) => {
    const data = block
      .split(/\r?\n/)
      .filter((l) => l.startsWith("data:"))
      .map((l) => l.slice(5).trimStart())
      .join("\n");
    if (!data || signal?.aborted) return;
    const parsed = safeJsonParse<AgentEvent>(data);
    if (parsed) on(parsed);
  };
  const drain = () => {
    for (;;) {
      const match = /\r?\n\r?\n/.exec(buf);
      if (!match) break;
      const block = buf.slice(0, match.index);
      buf = buf.slice(match.index + match[0].length);
      emitBlock(block);
    }
  };
  try {
    for (;;) {
      if (signal?.aborted) {
        void reader.cancel().catch(() => {});
        return;
      }
      const { value, done } = await reader.read();
      if (done) {
        buf += dec.decode();
        drain();
        if (buf.trim()) emitBlock(buf);
        break;
      }
      buf += dec.decode(value, { stream: true });
      drain();
    }
  } finally {
    try {
      reader.releaseLock();
    } catch {}
  }
}

// How much Ask asks before acting is one setting for every chat, so every open chat shows the same pick.
let permission: Permission = "dangerous";
let permissionAsked = false;
const permissionSubs = new Set<() => void>();
const setPermissionLocal = (p: Permission) => {
  permission = p;
  for (const f of permissionSubs) f();
};
export const permissionStore = {
  get: () => permission,
  subscribe(f: () => void) {
    permissionSubs.add(f);
    if (!permissionAsked) permissionStore.refresh();
    return () => void permissionSubs.delete(f);
  },
  /** Reads it again from the server (it may have been set from the CLI or another window). */
  refresh() {
    permissionAsked = true;
    agentApi.permission().then((r) => setPermissionLocal(r.permission), () => (permissionAsked = false));
  },
  async set(p: Permission) {
    const before = permission;
    setPermissionLocal(p);
    try {
      setPermissionLocal((await agentApi.setPermission(p)).permission);
    } catch (e) {
      setPermissionLocal(before);
      throw e;
    }
  },
};

/** Fired after the assistant changed the collection, so pages can reload. */
export const DATA_EVENT = "etude:data-changed";

/** After a chat is deleted: says so when the agent kept its copy of the chat. */
export function agentKeptSession(r: { agentSession?: { deleted: boolean; error?: string } }): string | null {
  return r.agentSession && !r.agentSession.deleted ? `The chat is gone here, but the agent kept it in its own history${r.agentSession.error ? `: ${r.agentSession.error}` : "."}` : null;
}
