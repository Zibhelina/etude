// Shapes and validation for the settings page. Mirrors `Settings` in src/core/engine.ts
// and `AiSettings` in src/core/ai.ts.
import type { AcpAgentDef } from "../../../src/core/acp-agents.ts";
import {
  aiProviderId,
  DIRECT_PROVIDERS,
  directProviderById,
  directProviderForUrl,
  isLocalUrl,
  LOCAL_SERVER_PRESETS,
} from "../../../src/core/ai-providers.ts";

export {
  aiProviderId,
  aiProviderName,
  aiProvidersOf,
  DIRECT_PROVIDERS,
  directProviderById,
  directProviderForUrl,
  isLocalUrl,
  LOCAL_SERVER_PRESETS,
  modelsUrlForChatUrl,
  normalizeChatCompletionsUrl,
  type DirectProviderId,
  type DirectProviderSpec,
  type LocalServerPreset,
} from "../../../src/core/ai-providers.ts";

export interface DecisionProvider {
  kind: "openrouter-decisions" | "etude-cloud" | "llm";
  url?: string;
  model?: string;
  apiKeyEnv?: string;
  server?: string;
  timeoutMs?: number;
}

export interface OpenAiChatProvider {
  kind: "openai-chat";
  url: string;
  model: string;
  apiKeyEnv?: string;
  timeoutMs?: number;
  vision?: boolean;
  temperature?: number;
}

export interface AnthropicProvider {
  kind: "anthropic";
  url?: string;
  model: string;
  apiKeyEnv?: string;
  timeoutMs?: number;
  vision?: boolean;
  temperature?: number;
  maxTokens?: number;
}

/** The user's ChatGPT plan, through the Responses API. No API key. */
export interface ChatGptProvider {
  kind: "chatgpt";
  model: string;
  baseUrl?: string;
  timeoutMs?: number;
  vision?: boolean;
}

/** Etude's hosted AI credits proxy. No API key; uses the signed-in Etude account. */
export interface EtudeCloudProvider {
  kind: "etude-cloud";
  model?: string;
  server?: string;
  timeoutMs?: number;
  vision?: boolean;
  temperature?: number;
}

export type ChatProvider = OpenAiChatProvider | AnthropicProvider | ChatGptProvider | EtudeCloudProvider;

export const CHATGPT_DEFAULT_MODEL = "gpt-6.1-sol";

export const isOpenAiChat = (p: ChatProvider | null | undefined): p is OpenAiChatProvider => p?.kind === "openai-chat";
export const isAnthropic = (p: ChatProvider | null | undefined): p is AnthropicProvider => p?.kind === "anthropic";
export const isChatGpt = (p: ChatProvider | null | undefined): p is ChatGptProvider => p?.kind === "chatgpt";
export const isEtudeCloud = (p: ChatProvider | null | undefined): p is EtudeCloudProvider => p?.kind === "etude-cloud";

export interface AiSettings {
  /** Device-local capabilities, independent of saved providers and profiles. */
  assistantEnabled?: boolean;
  gradingEnabled?: boolean;
  floatingAsk?: boolean;
  decision: DecisionProvider | null;
  feedback: ChatProvider | null;
  vision: ChatProvider | null;
  autoFeedback: "ai-graded" | "wrong-or-partial" | "always" | "never";
  language: string;
  /** Optional local OpenAI-compatible server URL (Ollama, LM Studio, llama.cpp / vLLM) for Ask Etude. */
  localUrl?: string;
  /** The in-app assistant's default model ref (etude:…, chatgpt:…, anthropic:…, openai:…, gemini:…, openrouter:…, local:…, custom:…); null uses the feedback model. */
  agent?: { model: string | null; effort?: string };
  /** External agents over ACP, used as `agent:<id>`. */
  agents?: AcpAgentDef[];
}

export interface SettingsDraft {
  ai: AiSettings;
  dayStartHour: number;
  learnAheadMinutes: number;
  newPerDay: number;
  reviewsPerDay: number;
  desiredRetention: number;
  learningSteps: string[];
  relearningSteps: string[];
  newOrder: "added" | "added-desc" | "random" | "deck";
  reviewOrder: "due" | "retrievability" | "retrievability-desc" | "random";
  newMix: "mix" | "first" | "last";
  burySiblings: boolean;
  buryReviewSiblings: boolean;
  newCardsIgnoreReviewLimit: boolean;
  leechThreshold: number;
  leechAction: "tag" | "suspend";
  maxAnswerSeconds: number;
  audioAutoplay: boolean;
  showButtonIntervals: boolean;
  showRemainingCount: boolean;
  showCardTimer: boolean;
  spaceAnswersCard: boolean;
  audioInterruptOnAnswer: boolean;
  minimalReviewChrome: boolean;
}

/** First-run setup. `level` only changes what setup itself offers. */
export type OnboardingLevel = "simple" | "standard" | "tinker";
export interface Onboarding {
  done: boolean;
  level: OnboardingLevel;
}

export interface SettingsResponse extends SettingsDraft {
  isFreshInstall: boolean;
  itemEditReady: boolean;
  feedbackReady: boolean;
  onboarding?: Onboarding;
  keyStatus: Record<string, boolean>;
  dbPath: string;
  mediaDir: string;
  version?: string;
  defaults?: SettingsDraft;
}

export interface TestResult {
  verdict?: { verdict: string; score: number; confidence?: number; model: string; ms: number; cost?: number; credits?: number };
  verdictError?: string;
  feedback?: { feedback: string; model: string; ms: number; cost?: number; credits?: number };
  feedbackError?: string;
}

export const draftOf = (s: Partial<SettingsResponse | SettingsDraft> & { ai: AiSettings; dayStartHour: number; learnAheadMinutes: number }): SettingsDraft => ({
  ai: structuredClone(s.ai),
  dayStartHour: s.dayStartHour,
  learnAheadMinutes: s.learnAheadMinutes,
  newPerDay: s.newPerDay ?? 20,
  reviewsPerDay: s.reviewsPerDay ?? 200,
  desiredRetention: s.desiredRetention ?? 0.9,
  learningSteps: Array.isArray(s.learningSteps) ? [...s.learningSteps] : ["1m", "10m"],
  relearningSteps: Array.isArray(s.relearningSteps) ? [...s.relearningSteps] : ["10m"],
  newOrder: s.newOrder ?? "added",
  reviewOrder: s.reviewOrder ?? "due",
  newMix: s.newMix ?? "mix",
  burySiblings: s.burySiblings ?? true,
  buryReviewSiblings: s.buryReviewSiblings ?? false,
  newCardsIgnoreReviewLimit: s.newCardsIgnoreReviewLimit ?? true,
  leechThreshold: s.leechThreshold ?? 8,
  leechAction: s.leechAction ?? "tag",
  maxAnswerSeconds: s.maxAnswerSeconds ?? 60,
  audioAutoplay: s.audioAutoplay ?? true,
  showButtonIntervals: s.showButtonIntervals ?? true,
  showRemainingCount: s.showRemainingCount ?? true,
  showCardTimer: s.showCardTimer ?? false,
  spaceAnswersCard: s.spaceAnswersCard ?? true,
  audioInterruptOnAnswer: s.audioInterruptOnAnswer ?? true,
  minimalReviewChrome: s.minimalReviewChrome ?? false,
});

/** The decision provider "llm" grades with the chat model, same as having none. */
export const usesDecisionModel = (ai: AiSettings) => ai.decision?.kind === "openrouter-decisions";

export type PresetId = "etude" | "openrouter" | "anthropic" | "openai" | "gemini" | "chatgpt" | "local";

export function presetAi(id: PresetId, defaults: AiSettings, current: AiSettings): AiSettings {
  const keep = {
    assistantEnabled: current.assistantEnabled,
    gradingEnabled: current.gradingEnabled,
    floatingAsk: current.floatingAsk,
    autoFeedback: current.autoFeedback,
    language: current.language,
    localUrl: current.localUrl,
    agent: current.agent,
    agents: current.agents,
  };
  if (id === "etude")
    return {
      ...keep,
      autoFeedback: current.autoFeedback === "ai-graded" ? "wrong-or-partial" : current.autoFeedback,
      decision: { kind: "etude-cloud", timeoutMs: 12000 },
      feedback: { kind: "etude-cloud", vision: true, timeoutMs: 45000 },
      vision: null,
    };
  if (id === "openrouter") return { ...structuredClone(defaults), ...keep, vision: null };
  if (id === "chatgpt")
    return {
      ...keep,
      decision: null,
      feedback: { kind: "chatgpt", model: CHATGPT_DEFAULT_MODEL, vision: true, timeoutMs: 60000 },
      vision: null,
    };
  if (id === "anthropic") {
    const spec = directProviderById("anthropic")!;
    return {
      ...keep,
      decision: null,
      feedback: { kind: "anthropic", url: spec.url, model: spec.defaultModel, apiKeyEnv: spec.apiKeyEnv, vision: true, temperature: 0.3, timeoutMs: 45000 },
      vision: null,
    };
  }
  if (id === "openai" || id === "gemini") {
    const spec = directProviderById(id)!;
    return {
      ...keep,
      decision: null,
      feedback: { kind: "openai-chat", url: spec.url, model: spec.defaultModel, apiKeyEnv: spec.apiKeyEnv, vision: true, temperature: 0.3, timeoutMs: 45000 },
      vision: null,
    };
  }
  const existingLocal = current.localUrl?.trim() || (isOpenAiChat(current.feedback) && isLocalUrl(current.feedback.url) ? current.feedback.url : "");
  return {
    ...keep,
    decision: null,
    feedback: {
      kind: "openai-chat",
      url: existingLocal || LOCAL_SERVER_PRESETS[0].chatUrl,
      model: isOpenAiChat(current.feedback) && isLocalUrl(current.feedback.url) ? current.feedback.model : "",
      vision: false,
      temperature: 0.3,
      timeoutMs: 60000,
    },
    vision: null,
  };
}

export function matchPreset(ai: AiSettings, defaults: AiSettings | undefined): PresetId | null {
  if (ai.feedback?.kind === "etude-cloud") return "etude";
  if (!usesDecisionModel(ai) && ai.feedback?.kind === "chatgpt") return "chatgpt";
  if (!usesDecisionModel(ai) && ai.feedback?.kind === "anthropic" && (!ai.feedback.url || directProviderForUrl(ai.feedback.url)?.id === "anthropic")) return "anthropic";
  const url = isOpenAiChat(ai.feedback) ? ai.feedback.url : "";
  if (defaults && usesDecisionModel(ai) && url === (isOpenAiChat(defaults.feedback) ? defaults.feedback.url : "")) return "openrouter";
  if (!usesDecisionModel(ai) && directProviderForUrl(url)?.id === "openai") return "openai";
  if (!usesDecisionModel(ai) && directProviderForUrl(url)?.id === "gemini") return "gemini";
  if (!usesDecisionModel(ai) && isLocalUrl(url)) return "local";
  return null;
}

/** Every environment variable the draft would read a key from. */
export function keyVars(ai: AiSettings): { name: string; usedBy: string[] }[] {
  const out = new Map<string, string[]>();
  const add = (name: string | undefined, by: string) => {
    if (!name) return;
    out.set(name, [...(out.get(name) ?? []), by]);
  };
  const keyEnvOf = (p: ChatProvider | null | undefined) => (isOpenAiChat(p) || isAnthropic(p) ? p.apiKeyEnv : undefined);
  if (usesDecisionModel(ai)) add(ai.decision?.apiKeyEnv, "verdicts");
  add(keyEnvOf(ai.feedback), usesDecisionModel(ai) ? "feedback" : "verdicts and feedback");
  add(keyEnvOf(ai.vision), "drawings");
  return [...out].map(([name, usedBy]) => ({ name, usedBy }));
}

/** The providers that would get answers with this key (aiProviderId), for the person's OK before it's saved. */
export function providersForKey(ai: AiSettings, env: string): string[] {
  const uses = [usesDecisionModel(ai) ? ai.decision : null, ai.feedback, ai.vision].filter((p) => !!p && "apiKeyEnv" in p && p.apiKeyEnv === env);
  return [...new Set(uses.map(aiProviderId).filter((x): x is string => !!x))];
}

// --------------------------------------------------------------- validation

export type Errors = Record<string, string>;

const isUrl = (s: string | undefined) => {
  try {
    const u = new URL(s ?? "");
    return u.protocol === "http:" || u.protocol === "https:";
  } catch {
    return false;
  }
};
const ENV_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

function checkChat(p: OpenAiChatProvider, prefix: string, e: Errors) {
  if (!isUrl(p.url)) e[`${prefix}.url`] = "Enter a full http(s) URL";
  if (!p.model?.trim()) e[`${prefix}.model`] = "Enter the model name your endpoint serves";
  if (p.apiKeyEnv && !ENV_NAME.test(p.apiKeyEnv)) e[`${prefix}.apiKeyEnv`] = "Letters, digits and underscores only";
  if (p.temperature != null && !(p.temperature >= 0 && p.temperature <= 2)) e[`${prefix}.temperature`] = "Between 0 and 2";
  if (p.timeoutMs != null && !(p.timeoutMs >= 1000 && p.timeoutMs <= 600_000)) e[`${prefix}.timeoutMs`] = "Between 1 and 600 seconds";
}

function checkAnthropic(p: AnthropicProvider, prefix: string, e: Errors) {
  if (p.url && !isUrl(p.url)) e[`${prefix}.url`] = "Enter a full http(s) URL";
  if (!p.model?.trim()) e[`${prefix}.model`] = "Enter the model name your endpoint serves";
  if (p.apiKeyEnv && !ENV_NAME.test(p.apiKeyEnv)) e[`${prefix}.apiKeyEnv`] = "Letters, digits and underscores only";
  if (p.temperature != null && !(p.temperature >= 0 && p.temperature <= 1)) e[`${prefix}.temperature`] = "Between 0 and 1";
  if (p.timeoutMs != null && !(p.timeoutMs >= 1000 && p.timeoutMs <= 600_000)) e[`${prefix}.timeoutMs`] = "Between 1 and 600 seconds";
}

function checkChatGpt(p: ChatGptProvider, prefix: string, e: Errors) {
  if (!p.model?.trim()) e[`${prefix}.model`] = "Pick a model your ChatGPT plan offers";
  if (p.baseUrl && !isUrl(p.baseUrl)) e[`${prefix}.baseUrl`] = "Enter a full http(s) URL";
  if (p.timeoutMs != null && !(p.timeoutMs >= 1000 && p.timeoutMs <= 600_000)) e[`${prefix}.timeoutMs`] = "Between 1 and 600 seconds";
}

function checkProvider(p: ChatProvider, prefix: string, e: Errors) {
  if (isEtudeCloud(p)) {
    if (p.timeoutMs != null && !(p.timeoutMs >= 1000 && p.timeoutMs <= 600_000)) e[`${prefix}.timeoutMs`] = "Between 1 and 600 seconds";
  } else if (isChatGpt(p)) checkChatGpt(p, prefix, e);
  else if (isAnthropic(p)) checkAnthropic(p, prefix, e);
  else checkChat(p, prefix, e);
}

export function validate(d: SettingsDraft): Errors {
  const e: Errors = {};
  const dec = d.ai.decision;
  if (dec && dec.kind === "openrouter-decisions") {
    if (!isUrl(dec.url)) e["decision.url"] = "Enter a full http(s) URL";
    if (!dec.model?.trim()) e["decision.model"] = "Enter a model id";
    if (dec.apiKeyEnv && !ENV_NAME.test(dec.apiKeyEnv)) e["decision.apiKeyEnv"] = "Letters, digits and underscores only";
    if (dec.timeoutMs != null && !(dec.timeoutMs >= 1000 && dec.timeoutMs <= 600_000)) e["decision.timeoutMs"] = "Between 1 and 600 seconds";
  }
  if (d.ai.feedback) checkProvider(d.ai.feedback, "feedback", e);
  if (d.ai.vision) checkProvider(d.ai.vision, "vision", e);
  if (d.ai.localUrl?.trim() && !isUrl(d.ai.localUrl)) e["localUrl"] = "Enter a full http(s) URL";
  (d.ai.agents ?? []).forEach((a, i) => {
    if (!a.command.trim()) e[`agents.${i}.command`] = "Enter the program to run";
    if (!a.name.trim()) e[`agents.${i}.name`] = "Give it a name";
  });
  if (!d.ai.language.trim()) e.language = "Say which language feedback should use";
  if (!(Number.isInteger(d.dayStartHour) && d.dayStartHour >= 0 && d.dayStartHour <= 23)) e.dayStartHour = "A whole hour from 0 to 23";
  if (!(Number.isInteger(d.learnAheadMinutes) && d.learnAheadMinutes >= 0 && d.learnAheadMinutes <= 1440)) e.learnAheadMinutes = "Whole minutes from 0 to 1440";
  if (!(Number.isInteger(d.newPerDay) && d.newPerDay >= 0)) e.newPerDay = "A whole number, 0 or more";
  if (!(Number.isInteger(d.reviewsPerDay) && d.reviewsPerDay >= 0)) e.reviewsPerDay = "A whole number, 0 or more";
  if (d.desiredRetention !== undefined && !(typeof d.desiredRetention === "number" && Number.isFinite(d.desiredRetention) && d.desiredRetention > 0.5 && d.desiredRetention < 1)) {
    e.desiredRetention = "Between 51% and 99%";
  }
  if (d.leechThreshold !== undefined && !(Number.isInteger(d.leechThreshold) && d.leechThreshold >= 0)) {
    e.leechThreshold = "A whole number, 0 or more";
  }
  if (d.maxAnswerSeconds !== undefined && !(Number.isInteger(d.maxAnswerSeconds) && d.maxAnswerSeconds >= 0)) {
    e.maxAnswerSeconds = "A whole number, 0 or more";
  }
  return e;
}

/** Drops empty optional strings so the saved JSON stays clean. */
export function normalize(d: SettingsDraft): SettingsDraft {
  const clean = <T extends object>(p: T | null): T | null => {
    if (!p) return p;
    const o = { ...p } as Record<string, unknown>;
    for (const k of Object.keys(o)) if (o[k] === "" && k !== "model" && k !== "url") delete o[k];
    if (typeof o.url === "string") o.url = o.url.trim();
    if (typeof o.model === "string") o.model = o.model.trim();
    return o as T;
  };
  // `ai.agents` belongs to the agents' cards (saved at once by the server), never to the page's Save.
  const { agents: _cards, ...ai } = d.ai;
  const localUrl = ai.localUrl?.trim() || undefined;
  return {
    ...d,
    ai: {
      ...ai,
      ...(localUrl ? { localUrl } : { localUrl: undefined }),
      decision: d.ai.decision?.kind === "openrouter-decisions" || d.ai.decision?.kind === "etude-cloud" ? clean(d.ai.decision) : null,
      feedback: clean(d.ai.feedback),
      vision: clean(d.ai.vision),
      language: d.ai.language.trim(),
    },
  };
}
