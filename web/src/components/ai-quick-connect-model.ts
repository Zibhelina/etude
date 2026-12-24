// Pure state derivation and settings patch helpers for 1-click Quick AI Connect.
// Kept DOM/React-free so unit tests verify every provider state and edge case deterministically.
import type { LocalAgentDiscovery, LocalPresetId } from "../../../src/core/acp-agents.ts";
import { ACP_PRESETS } from "../../../src/core/acp-agents.ts";
import type { AiSettings, TestResult } from "../../../src/core/settings-contract.ts";
import {
  CHATGPT_DEFAULT_MODEL,
  directProviderById,
  isLocalUrl,
  isOpenAiChat,
  LOCAL_SERVER_PRESETS,
  normalizeChatCompletionsUrl,
  presetAi,
} from "./settings-model.ts";

export interface QuickAccountLike {
  signedIn?: boolean;
  email?: string | null;
  me?: { email?: string | null; ai?: { plan?: string; totalRemaining?: number } | null } | null;
  ai?: { wallet?: { plan?: string; totalRemaining?: number } | null } | null;
}

export interface QuickChatGptLike {
  signedIn: boolean;
  email: string | null;
  plan: "enabled" | "disabled" | "none";
  needsReauth: boolean;
}

export type QuickStatus = "connected" | "detected" | "needs_adapter" | "setup";

export type QuickApiProviderId = "anthropic" | "openai" | "gemini" | "openrouter";

export interface QuickApiProviderSpec {
  id: QuickApiProviderId;
  label: string;
  shortLabel: string;
  env: string;
  host: string;
  placeholder: string;
  docsUrl: string;
  defaultModelRef: string | null;
}

const anthropicSpec = directProviderById("anthropic")!;
const openaiSpec = directProviderById("openai")!;
const geminiSpec = directProviderById("gemini")!;

export const QUICK_API_PROVIDERS: readonly QuickApiProviderSpec[] = [
  {
    id: "anthropic",
    label: anthropicSpec.label,
    shortLabel: "Anthropic",
    env: anthropicSpec.apiKeyEnv,
    host: anthropicSpec.host,
    placeholder: anthropicSpec.keyPlaceholder,
    docsUrl: anthropicSpec.docsUrl,
    defaultModelRef: `anthropic:${anthropicSpec.defaultModel}`,
  },
  {
    id: "openai",
    label: openaiSpec.label,
    shortLabel: "OpenAI",
    env: openaiSpec.apiKeyEnv,
    host: openaiSpec.host,
    placeholder: openaiSpec.keyPlaceholder,
    docsUrl: openaiSpec.docsUrl,
    defaultModelRef: `openai:${openaiSpec.defaultModel}`,
  },
  {
    id: "gemini",
    label: geminiSpec.label,
    shortLabel: "Gemini",
    env: geminiSpec.apiKeyEnv,
    host: geminiSpec.host,
    placeholder: geminiSpec.keyPlaceholder,
    docsUrl: geminiSpec.docsUrl,
    defaultModelRef: `gemini:${geminiSpec.defaultModel}`,
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    env: "OPENROUTER_API_KEY",
    host: "openrouter.ai",
    placeholder: "sk-or-…",
    docsUrl: "https://openrouter.ai/keys",
    defaultModelRef: null,
  },
];

export const QUICK_LOCAL_PRESETS = LOCAL_SERVER_PRESETS.filter(
  (p): p is (typeof LOCAL_SERVER_PRESETS)[number] & { id: "ollama" | "lmstudio" } =>
    p.id === "ollama" || p.id === "lmstudio",
);

export interface LocalServerProbe {
  id: string;
  label: string;
  chatUrl: string;
  modelsUrl: string;
  reachable: boolean;
  models: string[];
}

export interface DetectedLocalAgentItem {
  id: LocalPresetId;
  label: string;
  status: "connected" | "detected" | "needs_adapter";
  ready: boolean;
  needs?: string;
  consentProvider: string | null;
}

const LOCAL_CONSENT_PROVIDER: Record<LocalPresetId, string | null> = {
  claude: "anthropic",
  codex: "chatgpt",
  antigravity: "gemini",
  gemini: "gemini",
  hermes: null,
};

const LOCAL_AGENT_ORDER: readonly LocalPresetId[] = ["claude", "codex", "antigravity", "hermes", "gemini"];

export function deriveLocalAgentItems(
  discovery: LocalAgentDiscovery | null,
  activeVia: string | null | undefined,
  assistantEnabled: boolean,
): DetectedLocalAgentItem[] {
  if (!discovery?.available || !discovery.detected?.length) return [];
  const items: DetectedLocalAgentItem[] = [];
  for (const d of discovery.detected) {
    if (!d.ready && !d.baseInstalled) continue;
    const label = ACP_PRESETS.find((p) => p.id === d.id)?.label ?? d.id;
    const isConnected = assistantEnabled && d.ready && activeVia === d.id;
    items.push({
      id: d.id,
      label,
      status: isConnected ? "connected" : d.ready ? "detected" : "needs_adapter",
      ready: d.ready,
      ...(d.needs ? { needs: d.needs } : {}),
      consentProvider: LOCAL_CONSENT_PROVIDER[d.id],
    });
  }
  const rank = (id: LocalPresetId) => {
    const idx = LOCAL_AGENT_ORDER.indexOf(id);
    return idx === -1 ? 99 : idx;
  };
  return items.sort((a, b) => {
    if (a.status === "connected" && b.status !== "connected") return -1;
    if (b.status === "connected" && a.status !== "connected") return 1;
    if (a.ready !== b.ready) return a.ready ? -1 : 1;
    return rank(a.id) - rank(b.id);
  });
}

export interface EtudeQuickState {
  status: QuickStatus;
  signedIn: boolean;
  active: boolean;
  email: string | null;
  creditsRemaining: number | null;
}

export function deriveEtudeQuickState(acct: QuickAccountLike | null, ai: AiSettings | null | undefined): EtudeQuickState {
  const signedIn = !!acct?.signedIn;
  const active = signedIn && ai?.assistantEnabled !== false && ai?.feedback?.kind === "etude-cloud";
  const wallet = acct?.ai?.wallet ?? acct?.me?.ai ?? null;
  const creditsRemaining = wallet && wallet.plan !== "free" && typeof wallet.totalRemaining === "number" ? wallet.totalRemaining : null;
  return {
    status: active ? "connected" : signedIn ? "detected" : "setup",
    signedIn,
    active,
    email: acct?.me?.email ?? acct?.email ?? null,
    creditsRemaining,
  };
}

export interface ChatGptQuickState {
  status: QuickStatus;
  signedIn: boolean;
  planEnabled: boolean;
  needsReauth: boolean;
  email: string | null;
}

export function deriveChatGptQuickState(
  chatgpt: QuickChatGptLike | null,
): ChatGptQuickState {
  const signedIn = !!chatgpt?.signedIn;
  const planEnabled = signedIn && chatgpt?.plan === "enabled";
  return {
    status: planEnabled ? "connected" : "setup",
    signedIn,
    planEnabled,
    needsReauth: !signedIn && !!chatgpt?.needsReauth,
    email: chatgpt?.email ?? null,
  };
}

export interface ApiQuickState {
  status: QuickStatus;
  connectedIds: QuickApiProviderId[];
  firstConnected: QuickApiProviderId | null;
}

export function deriveApiQuickState(keyStatus: Record<string, boolean> | null | undefined): ApiQuickState {
  const connectedIds: QuickApiProviderId[] = [];
  if (keyStatus) {
    for (const p of QUICK_API_PROVIDERS) {
      if (keyStatus[p.env]) connectedIds.push(p.id);
    }
  }
  return {
    status: connectedIds.length > 0 ? "connected" : "setup",
    connectedIds,
    firstConnected: connectedIds[0] ?? null,
  };
}

export interface LocalModelQuickState {
  status: QuickStatus;
  activePresetId: "ollama" | "lmstudio";
  url: string;
  reachableServer: LocalServerProbe | null;
  modelCount: number;
}

export function deriveLocalModelQuickState(
  ai: AiSettings | null | undefined,
  detected: LocalServerProbe[] | null,
): LocalModelQuickState {
  const savedUrl =
    ai?.localUrl?.trim() ||
    (isOpenAiChat(ai?.feedback) && isLocalUrl(ai.feedback.url) ? ai.feedback.url.trim() : "");
  const reachableList = (detected ?? []).filter((s) => s.reachable);
  const matchedSaved = savedUrl
    ? reachableList.find((s) => normalizeChatCompletionsUrl(s.chatUrl) === normalizeChatCompletionsUrl(savedUrl)) ?? null
    : null;
  const bestDetected = reachableList.find((s) => s.models.length > 0) ?? reachableList[0] ?? null;
  const reachableServer = matchedSaved ?? bestDetected;
  const url = savedUrl || reachableServer?.chatUrl || QUICK_LOCAL_PRESETS[0].chatUrl;
  const normalizedUrl = normalizeChatCompletionsUrl(url);
  const activePresetId =
    normalizedUrl === QUICK_LOCAL_PRESETS[1].chatUrl ? "lmstudio" : "ollama";
  const savedConfigured = !!savedUrl && ai?.assistantEnabled !== false;
  const status: QuickStatus =
    savedConfigured
      ? "connected"
      : reachableServer
        ? "detected"
        : "setup";
  return {
    status,
    activePresetId,
    url,
    reachableServer,
    modelCount: reachableServer?.models.length ?? 0,
  };
}

/** Recognizes common API key prefixes so pasting a key selects the matching provider automatically. */
export function guessApiProviderFromKey(raw: string): QuickApiProviderId | null {
  const key = raw.trim();
  if (!key) return null;
  if (key.startsWith("sk-ant-")) return "anthropic";
  if (key.startsWith("sk-or-")) return "openrouter";
  if (key.startsWith("AIza")) return "gemini";
  if (key.startsWith("sk-proj-") || (key.startsWith("sk-") && !key.startsWith("sk-ant-") && !key.startsWith("sk-or-"))) {
    return "openai";
  }
  return null;
}

const FALLBACK_OPENROUTER_DEFAULTS: AiSettings = {
  decision: {
    kind: "openrouter-decisions",
    url: "https://openrouter.ai/api/alpha/decisions",
    model: "liquid/d1-ultra",
    apiKeyEnv: "OPENROUTER_API_KEY",
    timeoutMs: 8000,
  },
  feedback: {
    kind: "openai-chat",
    url: "https://openrouter.ai/api/v1/chat/completions",
    model: "deepseek/deepseek-v4.1-flash-1017",
    apiKeyEnv: "OPENROUTER_API_KEY",
    vision: true,
    temperature: 0.3,
    timeoutMs: 45000,
  },
  vision: null,
  autoFeedback: "ai-graded",
  language: "English",
};

export function buildQuickApiAiSettings(
  providerId: QuickApiProviderId,
  defaults: AiSettings | undefined,
  current: AiSettings,
): AiSettings {
  const base = presetAi(providerId, defaults ?? FALLBACK_OPENROUTER_DEFAULTS, current);
  return { ...base, assistantEnabled: true, gradingEnabled: true };
}

export function buildQuickEtudeAiSettings(
  defaults: AiSettings | undefined,
  current: AiSettings,
): AiSettings {
  const base = presetAi("etude", defaults ?? FALLBACK_OPENROUTER_DEFAULTS, current);
  return { ...base, assistantEnabled: true, gradingEnabled: true };
}

export function buildQuickChatGptAiSettings(current: AiSettings): AiSettings {
  return {
    ...current,
    assistantEnabled: true,
    gradingEnabled: true,
    ...(current.feedback?.kind !== "chatgpt"
      ? { feedback: { kind: "chatgpt" as const, model: CHATGPT_DEFAULT_MODEL, vision: true, timeoutMs: 60000 }, decision: null }
      : {}),
  };
}

export function buildQuickLocalAiSettings(
  chatUrl: string,
  detectedModel: string | undefined,
  current: AiSettings,
): AiSettings {
  const normalized = normalizeChatCompletionsUrl(chatUrl);
  const keepFeedback = current.feedback && !isLocalUrl(isOpenAiChat(current.feedback) ? current.feedback.url : undefined);
  return {
    ...current,
    assistantEnabled: true,
    gradingEnabled: true,
    localUrl: normalized,
    ...(!keepFeedback
      ? {
          decision: null,
          feedback: {
            kind: "openai-chat" as const,
            url: normalized,
            model: detectedModel?.trim() || (isOpenAiChat(current.feedback) ? current.feedback.model : ""),
            vision: false,
            temperature: 0.3,
            timeoutMs: 60000,
          },
          vision: null,
        }
      : {}),
  };
}

/** Custom Agent Profiles stay tucked in an advanced disclosure for 1-agent beginners, auto-expanded for multi-profile users or deep links. */
export function shouldAutoExpandCustomProfiles(profilesCount: number, hash = ""): boolean {
  if (profilesCount > 1) return true;
  const clean = hash.replace(/^#/, "");
  return clean === "ai-agents" || clean === "ai-providers";
}

export interface QuickTestSummary {
  ok: boolean;
  model?: string;
  ms?: number;
  error?: string;
}

export function formatQuickTestSummary(result: TestResult): QuickTestSummary {
  const hit = result.feedback ?? result.verdict;
  if (hit) {
    return { ok: true, model: hit.model, ms: hit.ms };
  }
  const error = result.feedbackError ?? result.verdictError;
  return { ok: false, ...(error ? { error } : {}) };
}
