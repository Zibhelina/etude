import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { EtudeError } from "./errors.ts";
import { EnvKeyError, setEnvKey } from "./env-file.ts";
import { aiProviderId, aiProviderName, type ChatProvider } from "./ai.ts";
import { AI_PROVIDER_ID, isLocalUrl } from "./ai-providers.ts";
import {
  beginChatGptLogin,
  chatGptLogout,
  chatGptStatus,
  importChatGptCredentials,
  listChatGptModels,
  readChatGptCredentials,
  type ChatGptEndpoints,
  type ChatGptLoginOptions,
  type ChatGptLogoutResult,
  type ChatGptModel,
  type ChatGptStatus,
} from "./chatgpt.ts";
import type { AiAccessCapabilities } from "./engine-contracts.ts";

export interface AiAccessHost {
  engine: AiAccessCapabilities;
  etudeCloudSignedIn(): boolean;
  chatgptSignedIn(): boolean;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();

/**
 * Saves one API key to `$ETUDE_HOME/.env` (mode 0600) and the running environment, so it works
 * without a restart. An empty value removes it. The key itself is never returned.
 */
export function setApiKey(host: AiAccessHost, name: string, value: string | null): { name: string; set: boolean } {
  try {
    const r = setEnvKey(host.engine.home, name, value);
    return { name: r.name, set: r.set };
  } catch (e) {
    if (e instanceof EnvKeyError) throw new EtudeError(e.message);
    throw e;
  }
}

/** Local evidence only. Never contact a provider to decide whether to offer AI. */
export function providerReady(host: AiAccessHost, p: ChatProvider | null | undefined, images = false): boolean {
  if (!p || (images && p.vision === false)) return false;
  if (p.kind === "etude-cloud") return host.etudeCloudSignedIn();
  if (!p.model?.trim()) return false;
  if (p.kind === "chatgpt") return host.chatgptSignedIn();
  const url = p.url ?? (p.kind === "anthropic" ? "https://api.anthropic.com/v1/messages" : "");
  if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) return false;
  return p.apiKeyEnv ? !!process.env[p.apiKeyEnv]?.trim() : isLocalUrl(url);
}

export function gradingReady(host: AiAccessHost, p: ChatProvider | null | undefined, images = false): boolean {
  const s = host.engine.settings();
  if (s.ai.gradingEnabled === false || !host.engine.providerReady(p, images)) return false;
  const id = aiProviderId(p);
  return !host.engine.requireAiConsent || !id || (Object.hasOwn(s.aiConsent, id) && !!s.aiConsent[id]);
}

/**
 * Who AI grading sends cards and answers to with these settings, and Ask (`ask`: the provider its default profile
 * uses, from src/core/agent.ts), with what each is for, whether it can send now (`ready`: its key is set, or ChatGPT
 * is signed in) and when you agreed to it (null: not yet). One OK covers both.
 */
export function aiConsentStatus(host: AiAccessHost, ask: (ChatProvider | null)[] = []): { required: boolean; providers: { id: string; name: string; for: ("grading" | "assistant")[]; ready: boolean; agreed: string | null }[]; agreed: Record<string, string> } {
  const s = host.engine.settings();
  const grading = [s.ai.decision?.kind === "openrouter-decisions" || s.ai.decision?.kind === "etude-cloud" ? s.ai.decision : null, s.ai.feedback, s.ai.vision].filter((p) => !!p) as { kind: string; url?: string; apiKeyEnv?: string }[];
  const assistant = ask.filter((p): p is ChatProvider => !!p);
  let signedIn: boolean | null = null;
  let cloudSignedIn: boolean | null = null;
  const live = (p: { kind: string; apiKeyEnv?: string }) =>
    p.kind === "chatgpt"
      ? (signedIn ??= host.chatgptSignedIn())
      : p.kind === "etude-cloud"
        ? (cloudSignedIn ??= host.etudeCloudSignedIn())
        : !p.apiKeyEnv || !!process.env[p.apiKeyEnv];
  const configuredIds = [...grading, ...assistant].map(aiProviderId).filter((x): x is string => !!x);
  const agreedIds = Object.entries(s.aiConsent)
    .filter(([id, when]) => !!id.trim() && !!when)
    .map(([id]) => id);
  const ids = [...new Set([...configuredIds, ...agreedIds])];
  const uses = (id: string) => [...(grading.some((p) => aiProviderId(p) === id) ? ["grading" as const] : []), ...(assistant.some((p) => aiProviderId(p) === id) ? ["assistant" as const] : [])];
  // The launch consent dialog must never prompt for disabled capabilities, even with ambient keys.
  const ready = (id: string) =>
    (s.ai.gradingEnabled !== false && grading.some((p) => aiProviderId(p) === id && live(p))) ||
    (s.ai.assistantEnabled !== false && assistant.some((p) => aiProviderId(p) === id && live(p)));
  return { required: host.engine.requireAiConsent, providers: ids.map((id) => ({ id, name: aiProviderName(id), for: uses(id), ready: ready(id), agreed: s.aiConsent[id] ?? null })), agreed: s.aiConsent };
}

export function chatgptSignedIn(host: AiAccessHost): boolean {
  try {
    return !!host.engine.chatgptStatus().signedIn;
  } catch {
    return false;
  }
}

export function etudeCloudSignedIn(host: AiAccessHost): boolean {
  try {
    const f = join(host.engine.home, "account.json");
    if (!existsSync(f)) return false;
    const saved = JSON.parse(readFileSync(f, "utf8")) as { token?: string };
    return !!saved?.token;
  } catch {
    return false;
  }
}

/** You agree to send cards and your answers to this provider (chatgpt or a host such as openrouter.ai). Kept until withdrawn. */
export function agreeToAi(host: AiAccessHost, provider: unknown) {
  const id = String(provider ?? "").trim().toLowerCase();
  if (!AI_PROVIDER_ID.test(id)) throw new EtudeError(`"${id.slice(0, 40)}" isn't a provider: chatgpt or a host name such as openrouter.ai`);
  const all = host.engine.settings().aiConsent;
  if (!all[id]) host.engine.updateSettings({ aiConsent: { ...all, [id]: iso() } });
  return host.engine.aiConsentStatus();
}

/** Takes your OK back: nothing more goes to that provider until you agree again. */
export function withdrawAiConsent(host: AiAccessHost, provider: unknown) {
  const id = String(provider ?? "").trim().toLowerCase();
  const all = { ...host.engine.settings().aiConsent };
  if (id in all) {
    delete all[id];
    host.engine.updateSettings({ aiConsent: all });
  }
  return host.engine.aiConsentStatus();
}

/** How the AI calls run: this engine's home and, where the host asks for it, only to providers you agreed to. */
export function aiRun(host: AiAccessHost, extra: { vision?: boolean } = {}) {
  return { ...extra, home: host.engine.home, ...(host.engine.requireAiConsent ? { consent: host.engine.settings().aiConsent } : {}) };
}

// ------------------------------------------------------- ChatGPT plan

/** Where ChatGPT-plan sign-in stands for this install. */
export function chatgptStatus(host: AiAccessHost): ChatGptStatus {
  return chatGptStatus(host.engine.home);
}

/** Starts the sign-in loopback listener. The browser must be on this machine. */
export function chatgptLogin(host: AiAccessHost, opts: Omit<ChatGptLoginOptions, "home"> = {}) {
  return beginChatGptLogin({ home: host.engine.home, ...opts });
}

export function chatgptLogout(host: AiAccessHost, endpoints: Partial<ChatGptEndpoints> = {}): Promise<ChatGptLogoutResult> {
  return chatGptLogout(host.engine.home, endpoints);
}

export function chatgptModels(host: AiAccessHost, endpoints: Partial<ChatGptEndpoints> = {}): Promise<ChatGptModel[]> {
  return listChatGptModels(host.engine.home, endpoints);
}

/** Adopts a credential file from another machine, with a host id for this one. */
export function chatgptImport(host: AiAccessHost, file: string) {
  return importChatGptCredentials(host.engine.home, file);
}

/** The stored registration, for reauthorization hints (no network). */
export function chatgptCredentials(host: AiAccessHost) {
  return readChatGptCredentials(host.engine.home);
}
