// Public error class, types, interfaces, and permission constants for the in-app agent.
// Kept in a leaf module with type-only imports to avoid circular dependencies.
import type { AcpBackgroundTask, AcpConfigOption } from "./acp.ts";
import type { LlmMessage } from "./agent-llm.ts";
import type { QuestionField, QuestionOption, QuestionPrompt, QuestionResponse, QuestionValue } from "./agent-questions.ts";
import type { AgentEffort } from "./ai.ts";

export type { QuestionField, QuestionOption, QuestionPrompt, QuestionResponse, QuestionValue };

export class AgentError extends Error {
  status: number;
  /** "ai_consent": the message would go to `provider`, which the person hasn't agreed to (the iPhone app). */
  code?: string;
  provider?: string;
  constructor(message: string, status = 400) {
    super(message);
    this.status = status;
  }
}

export interface AttachmentMeta {
  id: string;
  name: string;
  kind: "image" | "pdf" | "text" | "anki" | "file";
  mime: string;
  bytes: number;
  pages?: number;
  path: string;
  /** For images: the media URL in the collection. */
  url?: string;
}

/** A file an external agent changed in one step: the text before (none for a new file) and after. */
export interface FileDiff {
  path: string;
  oldText: string | null;
  newText: string;
  /** First 1-based line number of oldText/newText when leading unchanged lines were trimmed from a large file. */
  startLine?: number;
  /** The texts were cut to fit; the diff shows only their start. */
  cut?: boolean;
}

/** One step of the plan an agent or model keeps while it works. */
export interface PlanEntry {
  content: string;
  status: "pending" | "in_progress" | "completed" | "skipped" | "failed";
  priority?: "high" | "medium" | "low";
}

/** A slash command the message box offers: the agent's own, or one of Etude's (`builtin`). */
export interface ChatCommand {
  name: string;
  description?: string;
  hint?: string;
  builtin?: boolean;
}

export type AgentItem =
  | { type: "text"; text: string }
  | {
      type: "tool";
      id: string;
      tool: string;
      /** `etude …` command line, or the tool's arguments for the other tools. */
      label: string;
      argv?: string[];
      status: "running" | "done" | "error" | "denied" | "waiting";
      exit?: number;
      output?: string;
      writes?: boolean;
      createdCardsCount?: number;
      preview?: string;
      /** Confirmations: the consequence in plain words, and the name of the action ("Delete deck"). */
      summary?: string;
      action?: string;
      /** The name in the summary to set off (the deck, theme or type). */
      target?: string;
      /** Successful writes: a few words on what changed ("created deck Week 3"), for the Undo button. */
      change?: string;
      /** A look-up (help); the panel doesn't list it. */
      lookup?: boolean;
      /** An external agent asking permission: its own choices, shown as buttons. */
      options?: { id: string; name: string; kind: string }[];
      /** An interactive question waiting for the user's answer. */
      question?: QuestionPrompt;
      /** The option the user picked. */
      chose?: string;
      /** The user skipped the question (not set when it was cancelled). */
      skipped?: boolean;
      /** Files the step changed (an external agent's edits). */
      diffs?: FileDiff[];
    }
  /** The plan the reply is working through, as it stands now (the latest one replaces the earlier ones). */
  | { type: "plan"; entries: PlanEntry[] }
  | { type: "ui"; action: string; path?: string }
  /** Words (and files) the user sent while the reply was being written (Steer), where they landed in it. */
  | { type: "steer"; text: string; attachments?: Omit<AttachmentMeta, "path">[] }
  /** What the model thought before answering or between steps, when it shares that; `ms` is how long it took. */
  | { type: "thought"; text: string; ms: number };

/** How full the context window is: tokens held, and the window's size when the agent says it. */
export interface ContextUse {
  used: number;
  size: number | null;
}

/** A chat's pickers besides who it's with: the model, the reasoning effort, the speed. */
export interface ChatControls {
  controls: AcpConfigOption[];
  usage?: ContextUse;
  /** False when these are what the agent offered last time, not this chat's open session. */
  live: boolean;
  /** Slash commands the message box offers when a message starts with "/". */
  commands?: ChatCommand[];
}

/** Where a side chat (/btw) came from: the main chat, and what it looked like when the question was asked. */
export interface SideOrigin {
  from: string;
  title: string;
  /** The main chat as text, for the brain; left out of what the app gets. */
  context?: string;
}

export interface UserContent {
  text: string;
  attachments: Omit<AttachmentMeta, "path">[];
  /** The first message of a side chat (/btw). */
  btw?: SideOrigin;
}

export interface AssistantContent {
  text: string;
  items: AgentItem[];
  /** The model-level messages this turn produced (tool calls and their results), replayed on later turns. */
  llm: LlmMessage[];
  model: string;
  ms: number;
  error?: string;
  stopped?: boolean;
  /** The server closed (a restart, an update) before the reply finished: this is as far as it got. */
  cut?: boolean;
  changed: boolean;
  /** What this reply changed, in a few words each. */
  changes?: string[];
  /** The model ref the reply used (`chatgpt:gpt-6.1-sol`), for showing its display name. */
  modelRef?: string;
  /** The context window after this reply. */
  usage?: ContextUse;
  /** Files on this computer the reply showed, as written → the copy kept with the chat (agent-show.ts). */
  shown?: Record<string, string>;
}

export interface AgentMessage {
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
  /** False once the user named it; auto titles stop then. */
  autoTitle: boolean;
  model: string | null;
  created: string;
  updated: string;
  /** The external agent's session id (ACP), when an agent answered in this chat. */
  acpSession?: string;
  /** Pinned to the top of the chat list. */
  pinned?: boolean;
  /** The agent profile the chat is with. Chats from before profiles are Minimi's. */
  profile: string;
  /** Working folder on this computer for an external agent, when this chat overrides the agent's default. */
  cwd?: string;
}

export type BackgroundTask = AcpBackgroundTask;

export type AgentEvent =
  | { type: "steer"; text: string; attachments?: Omit<AttachmentMeta, "path">[] }
  | { type: "start"; turnId: string; conversation: Conversation; userMessage: AgentMessage }
  | { type: "text"; delta: string }
  | { type: "tool_start"; item: AgentItem & { type: "tool" } }
  | { type: "tool_end"; item: AgentItem & { type: "tool" } }
  | { type: "confirm"; item: AgentItem & { type: "tool" } }
  | { type: "ui"; action: string; path?: string }
  | { type: "changed" }
  | { type: "title"; conversation: Conversation }
  | { type: "done"; message: AgentMessage }
  | { type: "error"; error: string }
  | { type: "thought"; delta: string; ms: number }
  | { type: "plan"; entries: PlanEntry[] }
  | { type: "usage"; usage: ContextUse | null }
  | { type: "controls"; controls: ChatControls }
  | { type: "tasks"; tasks: BackgroundTask[] }
  /** The model asked to see the screen: the app answers with POST /api/agent/turns/:turn/look. */
  | { type: "look"; id: string; mode: "text" | "image" };

export interface ModelChoice {
  ref: string;
  name: string;
  vision?: boolean;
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
  models: ModelChoice[];
  error?: string;
}

/** What the app says is on screen, sent with every message: the route, a few lines about what's open, the selected text. */
export interface ScreenView {
  path?: string;
  lines?: string[];
  selection?: string;
}

/** The app's answer to a look: the visible text, or a picture of the window. */
export interface LookResult {
  text?: string;
  image?: string;
  width?: number;
  height?: number;
  error?: string;
}

/** How much the assistant asks before it acts: before every change, only before what could do harm, or never. */
export type AgentPermission = "ask" | "dangerous" | "allow";
export const AGENT_PERMISSIONS: AgentPermission[] = ["ask", "dangerous", "allow"];

export interface SendInput {
  text: string;
  attachments?: string[];
  model?: string | null;
  /** Context from the app: the page the user is on. */
  page?: string;
  /** What's open on that page (tabs, the card, the selection). Set only by the app, so the screen tools exist only then. */
  view?: ScreenView;
  /** Picks made before the chat's session existed (an external agent's model, effort, speed): set before the message goes. */
  controls?: Record<string, string>;
  /** Reasoning effort for this message, for a chat with a model. */
  effort?: AgentEffort;
  /** Approve every confirmation without asking (CLI --yes). */
  autoConfirm?: boolean | "deny";
  /** An edit: this user message and everything after it go first, and the new message takes its place. */
  replace?: number;
}
