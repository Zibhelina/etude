// Who AI grading and Ask send cards and answers to, plus the catalog of direct API and local providers.
// No Node imports: the web app and browser build use this directly too.

type ProviderLike = { kind: string; url?: string; baseUrl?: string; server?: string } | null | undefined;

export type DirectProviderId = "anthropic" | "openai" | "gemini" | "groq" | "deepseek" | "xai" | "trustedrouter";

export interface DirectProviderSpec {
  id: DirectProviderId;
  label: string;
  /** Protocol spoken by this provider's chat endpoint. */
  kind: "anthropic" | "openai-chat";
  /** Chat completions / messages endpoint. */
  url: string;
  /** Models listing endpoint. */
  modelsUrl: string;
  /** Hostname matched against saved URLs. */
  host: string;
  /** Environment variable holding the user's API key. */
  apiKeyEnv: string;
  /** Default model id when picking this provider as a preset. */
  defaultModel: string;
  /** Key prefix hint for the Settings input placeholder. */
  keyPlaceholder: string;
  /** Where the user can create an API key. */
  docsUrl: string;
  /** Fallback chat models when live /models listing is unreachable or empty. */
  fallbackModels: { id: string; name: string; vision?: boolean }[];
}

export const DIRECT_PROVIDERS: readonly DirectProviderSpec[] = [
  {
    id: "anthropic",
    label: "Anthropic",
    kind: "anthropic",
    url: "https://api.anthropic.com/v1/messages",
    modelsUrl: "https://api.anthropic.com/v1/models",
    host: "api.anthropic.com",
    apiKeyEnv: "ANTHROPIC_API_KEY",
    defaultModel: "claude-sonnet-4-6",
    keyPlaceholder: "sk-ant-…",
    docsUrl: "https://console.anthropic.com/settings/keys",
    fallbackModels: [
      { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", vision: true },
      { id: "claude-opus-4-6", name: "Claude Opus 4.6", vision: true },
      { id: "claude-haiku-4-5", name: "Claude Haiku 4.5", vision: true },
    ],
  },
  {
    id: "openai",
    label: "OpenAI",
    kind: "openai-chat",
    url: "https://api.openai.com/v1/chat/completions",
    modelsUrl: "https://api.openai.com/v1/models",
    host: "api.openai.com",
    apiKeyEnv: "OPENAI_API_KEY",
    defaultModel: "gpt-6-luna",
    keyPlaceholder: "sk-…",
    docsUrl: "https://platform.openai.com/api-keys",
    fallbackModels: [
      { id: "gpt-6-luna", name: "GPT-6 Luna", vision: true },
      { id: "gpt-5.4", name: "GPT-5.4", vision: true },
      { id: "gpt-4.1", name: "GPT-4.1", vision: true },
      { id: "o4-mini", name: "o4-mini", vision: true },
    ],
  },
  {
    id: "gemini",
    label: "Google Gemini",
    kind: "openai-chat",
    url: "https://generativelanguage.googleapis.com/v1beta/openai/chat/completions",
    modelsUrl: "https://generativelanguage.googleapis.com/v1beta/openai/models",
    host: "generativelanguage.googleapis.com",
    apiKeyEnv: "GEMINI_API_KEY",
    defaultModel: "gemini-2.5-flash",
    keyPlaceholder: "AIza…",
    docsUrl: "https://aistudio.google.com/apikey",
    fallbackModels: [
      { id: "gemini-2.5-flash", name: "Gemini 2.5 Flash", vision: true },
      { id: "gemini-2.5-pro", name: "Gemini 2.5 Pro", vision: true },
      { id: "gemini-2.5-flash-lite", name: "Gemini 2.5 Flash-Lite", vision: true },
    ],
  },
  {
    id: "groq",
    label: "Groq",
    kind: "openai-chat",
    url: "https://api.groq.com/openai/v1/chat/completions",
    modelsUrl: "https://api.groq.com/openai/v1/models",
    host: "api.groq.com",
    apiKeyEnv: "GROQ_API_KEY",
    defaultModel: "llama-3.3-70b-versatile",
    keyPlaceholder: "gsk_…",
    docsUrl: "https://console.groq.com/keys",
    fallbackModels: [
      { id: "llama-3.3-70b-versatile", name: "Llama 3.3 70B Versatile", vision: false },
      { id: "meta-llama/llama-4-scout-17b-16e-instruct", name: "Llama 4 Scout 17B", vision: true },
    ],
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    kind: "openai-chat",
    url: "https://api.deepseek.com/chat/completions",
    modelsUrl: "https://api.deepseek.com/models",
    host: "api.deepseek.com",
    apiKeyEnv: "DEEPSEEK_API_KEY",
    defaultModel: "deepseek-chat",
    keyPlaceholder: "sk-…",
    docsUrl: "https://platform.deepseek.com/api_keys",
    fallbackModels: [
      { id: "deepseek-chat", name: "DeepSeek Chat", vision: false },
      { id: "deepseek-reasoner", name: "DeepSeek Reasoner", vision: false },
    ],
  },
  {
    id: "xai",
    label: "xAI",
    kind: "openai-chat",
    url: "https://api.x.ai/v1/chat/completions",
    modelsUrl: "https://api.x.ai/v1/models",
    host: "api.x.ai",
    apiKeyEnv: "XAI_API_KEY",
    defaultModel: "grok-3-mini",
    keyPlaceholder: "xai-…",
    docsUrl: "https://console.x.ai/",
    fallbackModels: [
      { id: "grok-3", name: "Grok 3", vision: true },
      { id: "grok-3-mini", name: "Grok 3 Mini", vision: false },
    ],
  },
  {
    id: "trustedrouter",
    label: "TrustedRouter",
    kind: "openai-chat",
    url: "https://api.trustedrouter.com/v1/chat/completions",
    modelsUrl: "https://api.trustedrouter.com/v1/models",
    host: "api.trustedrouter.com",
    apiKeyEnv: "TRUSTEDROUTER_API_KEY",
    defaultModel: "deepseek/deepseek-v4-flash",
    keyPlaceholder: "sk-tr-…",
    docsUrl: "https://trustedrouter.com/console/api-keys?utm_source=etude",
    fallbackModels: [
      { id: "deepseek/deepseek-v4-flash", name: "DeepSeek V4 Flash", vision: false },
      { id: "anthropic/claude-sonnet-5.5", name: "Claude Sonnet 5.5", vision: true },
      { id: "openai/gpt-6-luna", name: "GPT-6 Luna", vision: true },
      { id: "google/gemini-3.8-flash", name: "Gemini 3.8 Flash", vision: true },
    ],
  },
];

export const DIRECT_PROVIDER_IDS: readonly DirectProviderId[] = DIRECT_PROVIDERS.map((p) => p.id);

export const ALL_PROVIDER_KEY_ENVS: readonly string[] = [
  "OPENROUTER_API_KEY",
  ...DIRECT_PROVIDERS.map((p) => p.apiKeyEnv),
];

export interface LocalServerPreset {
  id: "ollama" | "lmstudio" | "llamacpp";
  label: string;
  /** OpenAI-compatible chat completions URL. */
  chatUrl: string;
  /** OpenAI-compatible models listing URL. */
  modelsUrl: string;
}

export const LOCAL_SERVER_PRESETS: readonly LocalServerPreset[] = [
  {
    id: "ollama",
    label: "Ollama",
    chatUrl: "http://127.0.0.1:11434/v1/chat/completions",
    modelsUrl: "http://127.0.0.1:11434/v1/models",
  },
  {
    id: "lmstudio",
    label: "LM Studio",
    chatUrl: "http://127.0.0.1:1234/v1/chat/completions",
    modelsUrl: "http://127.0.0.1:1234/v1/models",
  },
  {
    id: "llamacpp",
    label: "llama.cpp / vLLM",
    chatUrl: "http://127.0.0.1:8080/v1/chat/completions",
    modelsUrl: "http://127.0.0.1:8080/v1/models",
  },
];

export function directProviderById(id: string): DirectProviderSpec | undefined {
  return DIRECT_PROVIDERS.find((p) => p.id === id);
}

export function directProviderForUrl(url: string | undefined): DirectProviderSpec | undefined {
  if (!url) return undefined;
  let host: string;
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "");
  } catch {
    return undefined;
  }
  return DIRECT_PROVIDERS.find((p) => p.host === host);
}

export function isLocalUrl(url: string | undefined): boolean {
  if (!url) return false;
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    return false;
  }
  if (u.protocol !== "http:" && u.protocol !== "https:") return false;
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return !!host && isLocalHost(host);
}

/** Auto-prepends `http://` for scheme-less loopback hosts (`127.0.0.1:11434`, `localhost:11434`, `[::1]:11434`). */
function prependHttpIfBareLoopback(s: string): string {
  if (!s || /^[a-z][a-z0-9+.-]*:\/\//i.test(s) || s.startsWith("//")) return s;
  if (!/^(?:localhost|(?:[a-z0-9-]+\.)+localhost|127\.\d{1,3}\.\d{1,3}\.\d{1,3}|\[::1\])(?::\d{1,5})?(?:\/|$)/i.test(s)) {
    return s;
  }
  const candidate = `http://${s}`;
  return isLocalUrl(candidate) ? candidate : s;
}

/** Normalizes any local/OpenAI-compatible base or chat URL into a `/chat/completions` URL. */
export function normalizeChatCompletionsUrl(raw: string): string {
  const s = prependHttpIfBareLoopback(raw.trim().replace(/\/+$/, ""));
  if (!s) return "";
  if (/\/chat\/completions$/i.test(s)) return s;
  if (/\/v1$/i.test(s)) return `${s}/chat/completions`;
  if (/\/models$/i.test(s)) return s.replace(/\/models$/i, "/chat/completions");
  return `${s}/v1/chat/completions`;
}

/** Derives an OpenAI-compatible `/models` URL from a `/chat/completions` (or base) URL. */
export function modelsUrlForChatUrl(raw: string): string {
  const s = prependHttpIfBareLoopback(raw.trim().replace(/\/+$/, ""));
  if (!s) return "";
  if (/\/chat\/completions$/i.test(s)) return s.replace(/\/chat\/completions$/i, "/models");
  if (/\/models$/i.test(s)) return s;
  if (/\/v1$/i.test(s)) return `${s}/models`;
  return `${s}/v1/models`;
}

const NAMES: Record<string, string> = {
  "openrouter.ai": "OpenRouter",
  "api.anthropic.com": "Anthropic",
  "api.openai.com": "OpenAI",
  "generativelanguage.googleapis.com": "Google Gemini",
  "api.groq.com": "Groq",
  "api.deepseek.com": "DeepSeek",
  "api.x.ai": "xAI",
  "api.trustedrouter.com": "TrustedRouter",
  chatgpt: "ChatGPT (OpenAI)",
  "etude-cloud": "Etude AI (hosted)",
};

function extractHost(url: string): string | null {
  try {
    return new URL(url).hostname.toLowerCase().replace(/^\[|\]$/g, "") || null;
  } catch {
    return null;
  }
}

const IPV4_LOOPBACK = /^127(?:\.(?:25[0-5]|2[0-4]\d|1?\d?\d)){3}$/;

function isLocalHost(host: string): boolean {
  return host === "localhost" || host.endsWith(".localhost") || IPV4_LOOPBACK.test(host) || host === "::1";
}

/** "chatgpt", "etude-cloud", the host a provider posts to ("openrouter.ai", "api.anthropic.com"), or null when nothing leaves this machine. */
export function aiProviderId(p: ProviderLike): string | null {
  if (!p) return null;
  if (p.kind === "chatgpt") {
    const customUrl = p.baseUrl?.trim();
    if (!customUrl) return "chatgpt";
    const host = extractHost(customUrl);
    if (!host) return "chatgpt:invalid";
    if (host === "api.openai.com" || isLocalHost(host)) return "chatgpt";
    return `chatgpt:${host}`;
  }
  if (p.kind === "etude-cloud") {
    const customUrl = p.server?.trim();
    if (!customUrl) return "etude-cloud";
    const host = extractHost(customUrl);
    if (!host) return "etude-cloud:invalid";
    if (host === "sync.etude.study" || isLocalHost(host)) return "etude-cloud";
    return `etude-cloud:${host}`;
  }
  const url = p.url ?? (p.kind === "anthropic" ? "https://api.anthropic.com/v1/messages" : undefined);
  // The "llm" decision kind has no URL of its own: it asks the chat model.
  if (!url) return null;
  const host = extractHost(url);
  if (!host || isLocalHost(host)) return null;
  return host;
}

/** The name people know a provider by: Etude AI, OpenRouter, Anthropic, OpenAI, Google Gemini, or its host. */
export const aiProviderName = (id: string) => NAMES[id] ?? id;

/** Every provider these AI settings would send to, each once. */
export function aiProvidersOf(ai: { decision?: ProviderLike; feedback?: ProviderLike; vision?: ProviderLike } | null | undefined): string[] {
  if (!ai) return [];
  const decision = ai.decision?.kind === "openrouter-decisions" || ai.decision?.kind === "etude-cloud" ? ai.decision : null;
  return [...new Set([decision, ai.feedback, ai.vision].map(aiProviderId).filter((x): x is string => !!x))];
}

/** A provider id as aiProviderId makes them: "chatgpt" or a host name. */
export const AI_PROVIDER_ID = /^[a-z0-9][a-z0-9.:-]{0,252}$/;
