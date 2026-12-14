// Browser-safe wire types. The contract tests check these against the Node engine.
import type { AcpAgentDef } from "./acp-agents.ts";
import type { AgentProfile, BrainEffort, HarnessPresetId } from "./agent-profiles.ts";
import type { Avatar } from "./avatar.ts";
import type { Banner } from "./banner.ts";
import type { MinimiFace } from "./minimi.ts";
import type { PresetConfig } from "./model.ts";
import type { Privacy } from "./privacy.ts";
import type { Theme } from "./themes.ts";

export type AgentEffort = BrainEffort;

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
  agent?: { model: string | null; effort?: AgentEffort };
  /** External agents over ACP, used as `agent:<id>`. */
  agents?: AcpAgentDef[];
}

/** Only fields edited together by the Study and AI settings form. */
export interface SettingsDraft extends Pick<PresetConfig,
  | "newPerDay" | "reviewsPerDay" | "desiredRetention" | "learningSteps" | "relearningSteps"
  | "newOrder" | "reviewOrder" | "newMix" | "burySiblings" | "buryReviewSiblings"
  | "newCardsIgnoreReviewLimit" | "leechThreshold" | "leechAction" | "maxAnswerSeconds" | "audioAutoplay"
> {
  ai: AiSettings;
  dayStartHour: number;
  learnAheadMinutes: number;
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

export interface Settings extends SettingsDraft {
  reduceMotion: "system" | "on" | "off";
  theme: string;
  themes: Theme[];
  market: { url: string; repo: string };
  typePrefs: Record<string, Record<string, unknown>>;
  onboarding: Onboarding;
  privacy: Privacy;
  fun: boolean;
  minimi: string;
  minimiFace: MinimiFace;
  accent: string | null;
  avatar: Avatar | null;
  banner: Banner | null;
  name: string;
  vim: boolean;
  sounds: boolean;
  holiday: "auto" | "on" | "off";
  holidayDecor: "none" | "few" | "cozy";
  holidaySnow: boolean;
  agentProfiles: AgentProfile[];
  agentProfile: string;
  hiddenAuthors: Record<string, string>;
  aiConsent: Record<string, string>;
}

export interface SettingsResponse extends Settings {
  isFreshInstall: boolean;
  navigationPending: boolean;
  itemEditReady: boolean;
  feedbackReady: boolean;
  keyStatus: Record<string, boolean>;
  dbPath: string;
  mediaDir: string;
  version: string;
  defaults: Settings;
}

/** applySettingsPatch merges these four groups one level deeper. */
type Merged = "ai" | "market" | "onboarding" | "privacy";
export type SettingsPatch<Groups extends "partial" | "complete" = "partial"> = Partial<Omit<Settings, Merged>> & {
  [K in Merged]?: Groups extends "complete" ? Settings[K] : Partial<Settings[K]>;
};

export const KNOWN_SETTINGS_KEYS: ReadonlySet<string> = new Set([
  "ai", "dayStartHour", "learnAheadMinutes", "newPerDay", "reviewsPerDay", "desiredRetention",
  "learningSteps", "relearningSteps", "newOrder", "reviewOrder", "newMix", "burySiblings",
  "buryReviewSiblings", "newCardsIgnoreReviewLimit", "leechThreshold", "leechAction", "maxAnswerSeconds",
  "audioAutoplay", "showButtonIntervals", "showRemainingCount", "showCardTimer", "spaceAnswersCard",
  "audioInterruptOnAnswer", "minimalReviewChrome", "reduceMotion", "theme", "themes", "market", "typePrefs",
  "onboarding", "privacy", "fun", "minimi", "minimiFace", "accent", "avatar", "banner", "name", "vim",
  "sounds", "holiday", "holidayDecor", "holidaySnow", "agentProfiles", "agentProfile", "hiddenAuthors", "aiConsent",
] satisfies (keyof Settings)[]);

export type ConnectLocalAgent = { connectLocalAgent: { profile: string; preset: HarnessPresetId } };

export interface TestResult {
  verdict?: { verdict: string; score: number; confidence?: number; model: string; ms: number; cost?: number; credits?: number };
  verdictError?: string;
  feedback?: { feedback: string; model: string; ms: number; cost?: number; credits?: number };
  feedbackError?: string;
}
