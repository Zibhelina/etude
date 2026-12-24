import type { ConnectLocalAgent, Onboarding, Settings, SettingsPatch, SettingsResponse, TestResult } from "../../../../src/core/settings-contract.ts";
import type { ProfilesState } from "../agent-profiles";

export interface AiTestCandidate {
  provider: "anthropic" | "openai" | "gemini" | "openrouter" | "local";
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export interface AiConsentStatus {
  required: boolean;
  providers: { id: string; name: string; for: ("grading" | "assistant")[]; ready: boolean; agreed: string | null }[];
  agreed: Record<string, string>;
}

interface ChatGptAccount {
  signedIn: boolean;
  email: string | null;
  subject: string | null;
  clientId: string | null;
  plan: "enabled" | "disabled" | "none";
  planType: string | null;
  expiresAt: string | null;
  needsReauth: boolean;
  usageUrl: string;
  credentialsPath: string;
}
type LoginState = { state: "pending"; url: string } | { state: "error"; error: string } | null;
type LoginReply =
  | { pending: true; url: string; host: string; opened?: boolean }
  | { remote: true; host: string; message: string; cli: string };

export interface SettingsReads {
  settings: SettingsResponse;
  chatgptStatus: ChatGptAccount & { hostId: string | null; models: { slug: string; displayName: string }[]; login: LoginState };
  telemetry: { active: boolean; allowed: boolean; forced: boolean; prefs: SettingsResponse["privacy"]; pending: { errors: number; counters: number; events: number } };
}

export interface ReadSlot<T> {
  hit?: { at: number; value: T };
  pending?: Promise<T>;
}
export type ReadCache<Reads> = { [K in keyof Reads]?: ReadSlot<Reads[K]> };
export const settingsCache: ReadCache<SettingsReads> = {};

// Preference listeners may short-circuit or return a save promise in the same callback.
export type SettingsRequest = Promise<SettingsResponse> & {
  then<R>(read: (settings: SettingsResponse) => R): Promise<R | Awaited<R>>;
};

interface Transport {
  call<T>(method: string, path: string, body?: unknown): Promise<T>;
  read<K extends keyof SettingsReads>(key: K, ttl: number, path: string, fresh?: boolean): Promise<SettingsReads[K]>;
  invalidate(...keys: (keyof SettingsReads)[]): void;
}

export function settingsApi({ call, read, invalidate }: Transport) {
  async function write<T>(path: string, body: unknown, ...keys: (keyof SettingsReads)[]) {
    const result = await call<T>("POST", path, body);
    invalidate(...keys);
    return result;
  }

  function saveSettings(patch: ConnectLocalAgent): Promise<ProfilesState>;
  function saveSettings(patch: SettingsPatch): Promise<Settings>;
  async function saveSettings(patch: SettingsPatch | ConnectLocalAgent) {
    const next = await call<Settings | ProfilesState>("PATCH", "/api/settings", patch);
    invalidate("settings", "telemetry");
    window.dispatchEvent(new Event("etude:ai-settings-changed"));
    return next;
  }

  return {
    settings: (opts?: { fresh?: boolean }): SettingsRequest => read("settings", 2500, "/api/settings", opts?.fresh),
    saveSettings,
    telemetry: () => read("telemetry", 2000, "/api/telemetry"),
    testAi: (candidate?: AiTestCandidate) => call<TestResult>("POST", "/api/ai/test", candidate ?? {}),
    detectLocalAi: (url?: string) =>
      call<{ servers: { id: string; label: string; chatUrl: string; modelsUrl: string; reachable: boolean; models: string[] }[] }>(
        "GET",
        `/api/ai/local/detect${url?.trim() ? "?" + new URLSearchParams({ url: url.trim() }) : ""}`,
      ),
    aiConsent: () => call<AiConsentStatus>("GET", "/api/ai/consent"),
    agreeToAi: (provider: string) => call<AiConsentStatus>("POST", "/api/ai/consent", { provider }),
    withdrawAiConsent: (provider: string) => call<AiConsentStatus>("POST", "/api/ai/consent/withdraw", { provider }),
    /** Empty removes the key. The response never carries it. */
    saveKey: (name: string, value: string) => write<{ name: string; set: boolean }>("/api/settings/key", { name, value }, "settings"),
    claimNavigationDefaults: () => call<{ claimed: boolean }>("POST", "/api/settings/navigation/claim", {}),
    onboarding: () => call<Onboarding & { show: boolean; decks: number }>("GET", "/api/onboarding"),
    chatgptStatus: () => read("chatgptStatus", 2000, "/api/chatgpt/status"),
    chatgptLogin: (opts?: { restart?: boolean }) => write<LoginReply>("/api/chatgpt/login", opts ?? {}, "chatgptStatus", "settings"),
    chatgptCancel: () => write<ChatGptAccount & { cancelled: true; login: LoginState }>("/api/chatgpt/cancel", {}, "chatgptStatus"),
    chatgptLogout: () => write<ChatGptAccount & { signedIn: false; revoked: boolean; warning?: string }>("/api/chatgpt/logout", {}, "chatgptStatus", "settings"),
  };
}
