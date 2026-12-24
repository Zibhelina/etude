// The Agent Client Protocol's messages as Etude uses them, and reading the lists an agent sends.


export const ACP_PROTOCOL_VERSION = 1;

export interface AcpMcpServer {
  name: string;
  command: string;
  args: string[];
  env: { name: string; value: string }[];
}

export interface AcpInit {
  protocolVersion: number;
  agentInfo?: { name?: string; title?: string; version?: string };
  agentCapabilities?: { loadSession?: boolean; promptCapabilities?: { image?: boolean; audio?: boolean; embeddedContext?: boolean }; [k: string]: unknown };
  authMethods?: { id: string; name: string; description?: string }[];
  _meta?: Record<string, unknown>;
}

export interface AcpPermissionOption {
  optionId: string;
  name: string;
  kind: "allow_once" | "allow_always" | "reject_once" | "reject_always" | string;
}

export interface AcpPermissionRequest {
  sessionId: string;
  toolCall: { toolCallId: string; title?: string; kind?: string; status?: string; rawInput?: unknown; content?: unknown[] };
  options: AcpPermissionOption[];
}

/** What the client answers a permission request with: one of the offered options, or cancelled. */
/** One of the session's pickers (the model, the reasoning effort, the speed), as the agent offers it. */
export interface AcpConfigOption {
  id: string;
  name: string;
  category?: string;
  currentValue: string;
  options: { value: string; name: string; description?: string }[];
}

/** One of the agent's slash commands, as `available_commands_update` lists it. */
export interface AcpCommand {
  name: string;
  description?: string;
  /** What goes after the name ("[instructions]"), when it takes words. */
  hint?: string;
}

/** The id Etude gives the mode picker it makes from an agent's older `modes` (set with `session/set_mode`). */
export const LEGACY_MODE_ID = "_mode";

/** What's known about a session besides its messages: its pickers and how full its context window is. */
export interface AcpSessionInfo {
  options: AcpConfigOption[];
  usage?: { used: number; size: number };
  /** The agent's own slash commands, by name ("steer", "compress"). */
  commands?: string[];
  /** The same commands with what they do, for the message box's menu. */
  commandList?: AcpCommand[];
  /** Modes as the agent offered them before config options had a `mode` category: shown as one more picker. */
  modes?: { current: string; available: { id: string; name: string; description?: string }[] };
}

/** An entry of a list an agent sends, before its values are checked. */
type Named = { name?: unknown; description?: unknown };
type RawOption = Named & { value?: unknown; options?: RawOption[] };

export function cleanModes(input: unknown): AcpSessionInfo["modes"] {
  const raw = input as { availableModes?: (Named & { id?: unknown })[]; currentModeId?: unknown } | null | undefined;
  if (!raw || !Array.isArray(raw.availableModes)) return undefined;
  const available = raw.availableModes.filter((x): x is Named & { id: string } => !!x && typeof x.id === "string").map((x) => ({ id: x.id, name: String(x.name ?? x.id), ...(x.description ? { description: String(x.description) } : {}) }));
  return available.length ? { current: String(raw.currentModeId ?? available[0].id), available } : undefined;
}

export function cleanCommands(raw: unknown): AcpCommand[] {
  if (!Array.isArray(raw)) return [];
  const out: AcpCommand[] = [];
  for (const c of raw) {
    const name = String(c?.name ?? "").replace(/^\//, "").trim();
    if (!name || /\s/.test(name) || out.some((x) => x.name === name)) continue;
    const hint = c?.input?.hint;
    out.push({ name, ...(c?.description ? { description: String(c.description).slice(0, 300) } : {}), ...(typeof hint === "string" && hint.trim() ? { hint: hint.trim().slice(0, 80) } : {}) });
  }
  return out.slice(0, 300);
}

/** A tool call still running in the background after its turn ended (or started out of turn). */
export interface AcpBackgroundTask {
  id: string;
  name: string;
  title: string;
  kind?: string;
  startedAt: number;
}

export function cleanOptions(raw: unknown): AcpConfigOption[] {
  if (!Array.isArray(raw)) return [];
  const out: AcpConfigOption[] = [];
  for (const o of raw) {
    if (!o || typeof o.id !== "string" || !Array.isArray(o.options)) continue;
    // Options may come grouped ({ group, name, options }); the groups are flattened.
    const flat = (o.options as (RawOption | null)[]).flatMap((x) => (Array.isArray(x?.options) ? x.options : [x]));
    out.push({ id: o.id, name: String(o.name ?? o.id), category: typeof o.category === "string" ? o.category : undefined, currentValue: String(o.currentValue ?? ""), options: flat.filter((x): x is RawOption => !!x && x.value !== undefined).map((x) => ({ value: String(x.value), name: String(x.name ?? x.value), ...(x.description ? { description: String(x.description) } : {}) })) });
  }
  return out;
}

export type AcpPermissionOutcome = { outcome: "selected"; optionId: string } | { outcome: "cancelled" };

export interface AcpElicitationRequest {
  sessionId?: string;
  toolCallId?: string;
  mode: "form" | "url" | string;
  message: string;
  requestedSchema?: Record<string, unknown>;
  elicitationId?: string;
  url?: string;
  _meta?: Record<string, unknown>;
}

export type AcpElicitationResponse =
  | { action: "accept"; content: Record<string, string | number | boolean | string[]> }
  | { action: "decline" }
  | { action: "cancel" };

type AcpToolUpdate = Partial<AcpPermissionRequest["toolCall"]> & { name?: string; args?: { toolSummary?: string }; rawOutput?: unknown };

/** What `session/update` carries, by kind. Values come from the agent, so readers check them. */
export type AcpUpdate =
  | { sessionUpdate: "agent_message_chunk" | "agent_thought_chunk"; messageId?: unknown; content?: { type?: string; data?: unknown; mimeType?: string; text?: unknown } }
  | { sessionUpdate: "usage_update"; used?: unknown; size?: unknown }
  | { sessionUpdate: "config_option_update"; configOptions?: unknown }
  | { sessionUpdate: "available_commands_update"; availableCommands?: unknown }
  | { sessionUpdate: "current_mode_update"; currentModeId?: unknown }
  | { sessionUpdate: "plan"; entries?: unknown }
  | ({ sessionUpdate: "tool_call" | "tool_call_update" } & AcpToolUpdate);

export interface AcpTurnHandlers {
  onUpdate(update: AcpUpdate): void;
  onPermission(req: AcpPermissionRequest): Promise<AcpPermissionOutcome>;
  onElicitation?(req: AcpElicitationRequest, signal: AbortSignal): Promise<AcpElicitationResponse>;
}

export class AcpError extends Error {
  code?: number;
  constructor(message: string, code?: number) {
    super(message);
    this.name = "AcpError";
    this.code = code;
  }
}
