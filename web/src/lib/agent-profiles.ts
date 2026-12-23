// Agent profiles in the app: who you talk to in Ask (src/core/agent-profiles.ts). One shared copy of the list,
// kept in step after every change; a localStorage copy avoids a flash of Minimi before the list loads.
import { useEffect, useState } from "react";
import { onWindowWake } from "@/lib/focus-wake";
import { api, ApiError } from "./api";
import { agentApi } from "./agent";
import type { LocalAgentDiscovery } from "../../../src/core/acp-agents.ts";
import { jsonFetch, safeJsonParse } from "./http";
import { isRemoteAgentConnected, noteRemoteAgentCount, REMOTE_AGENT_EVENT, remoteAgentNow } from "./remote-agent";
import { t } from "./i18n";
import { HARNESS_PRESETS, MINIMI_PROFILE, MINIMI_PROFILE_ID, type AgentProfile, type BrainPick, type ExternalVia, type HarnessPresetId } from "../../../src/core/agent-profiles.ts";

export { HARNESS_PRESETS, MINIMI_PROFILE_ID, type AgentBrain, type AgentProfile, type BrainPick, type ExternalVia, type HarnessPresetId } from "../../../src/core/agent-profiles.ts";

/** A profile as the app shows it: whether it can answer on this device, whether its brain is ready, its agent's own name, and its entry here. */
export type ProfileView = AgentProfile & { available: boolean; ready?: boolean; note?: string; agentName?: string; setup?: { command: string; args: string[]; env?: Record<string, string>; cwd?: string; via: ExternalVia } };
export interface ProfilesState {
  default: string;
  profiles: ProfileView[];
}

const KEY = "etude.agentProfiles";
const EVENT = "etude:agent-profiles";
const FALLBACK: ProfilesState = { default: MINIMI_PROFILE_ID, profiles: [{ ...MINIMI_PROFILE, available: true }] };

let state: ProfilesState = (() => {
  try {
    const v = safeJsonParse<ProfilesState>(localStorage.getItem(KEY));
    return v && Array.isArray(v.profiles) && v.profiles.length ? v : FALLBACK;
  } catch {
    return FALLBACK;
  }
})();

let stateJson = JSON.stringify(state);

function set(next: ProfilesState) {
  const nextJson = JSON.stringify(next);
  if (nextJson === stateJson) return state;
  state = next;
  stateJson = nextJson;
  try {
    localStorage.setItem(KEY, nextJson);
  } catch {}
  window.dispatchEvent(new Event(EVENT));
  return next;
}

async function call(method: string, path: string, body?: unknown): Promise<ProfilesState & { created?: string }> {
  const { res, data } = await jsonFetch<any>(method, path, body);
  if (!res.ok) {
    const message = typeof data?.error === "string" ? data.error : data?.error?.message ?? (res.statusText || `Request failed (${res.status})`);
    const rawCode = data?.code ?? data?.error?.code;
    throw new ApiError(message, res.status, typeof rawCode === "string" ? rawCode : undefined);
  }
  if (!data || !Array.isArray(data.profiles)) throw new ApiError(t("agent.error.invalidProfilesResponse"), res.status);
  if (isRemoteAgentConnected()) noteRemoteAgentCount(data.profiles.length);
  set({ default: data.default, profiles: data.profiles });
  return data;
}

export const profilesApi = {
  load: () => call("GET", "/api/agent/profiles"),
  apply: (data: { default: string; profiles: unknown[] }) => {
    if (Array.isArray(data.profiles) && data.profiles.length) {
      if (isRemoteAgentConnected()) noteRemoteAgentCount(data.profiles.length);
      set({ default: data.default, profiles: data.profiles as ProfileView[] });
    }
  },
  add: (p: Partial<AgentProfile> & { makeDefault?: boolean }) => call("POST", "/api/agent/profiles", p),
  duplicate: (id: string, name?: string) => call("POST", "/api/agent/profiles", { duplicate: id, ...(name ? { name } : {}) }),
  edit: (id: string, patch: Partial<Omit<AgentProfile, "id">>) => call("PATCH", `/api/agent/profiles/${encodeURIComponent(id)}`, patch),
  remove: (id: string) => call("DELETE", `/api/agent/profiles/${encodeURIComponent(id)}`),
  setDefault: (id: string) => call("POST", `/api/agent/profiles/${encodeURIComponent(id)}/default`),
  /** The brain from an agent's card: a model, Hermes with a profile, or another agent (its entry stays on this device). */
  setBrain: (id: string, pick: BrainPick) => call("PUT", `/api/agent/profiles/${encodeURIComponent(id)}/brain`, pick),
  /** Toggle a harness (Hermes, Antigravity, Claude Code, Codex, Gemini CLI) on or off for an external agent. */
  toggleHarness: (id: string, toggle: HarnessPresetId, enabled: boolean, hermesProfile?: string) =>
    call("PUT", `/api/agent/profiles/${encodeURIComponent(id)}/harnesses`, { toggle, enabled, ...(hermesProfile ? { hermesProfile } : {}) }),
  /** Make one of an external agent's harnesses the default for new chats, keeping the other enabled harnesses. */
  setDefaultHarness: (id: string, harness: HarnessPresetId, hermesProfile?: string) =>
    call("PUT", `/api/agent/profiles/${encodeURIComponent(id)}/harnesses`, { default: harness, ...(hermesProfile ? { hermesProfile } : {}) }),
  /** saveSettings invalidates the settings cache and notifies all readiness subscribers. */
  connectLocal: async (profile: string, preset: HarnessPresetId) => {
    const next: ProfilesState = await api.saveSettings({ connectLocalAgent: { profile, preset } });
    if (!Array.isArray(next?.profiles)) throw new Error(t("agent.error.invalidProfilesResponse"));
    return set(next);
  },
  hermes: async (): Promise<Partial<LocalAgentDiscovery> & Pick<LocalAgentDiscovery, "available" | "installed" | "profiles">> => agentApi.hermes().catch(() => ({ installed: false, available: false, profiles: [] })),
};

export const profilesNow = () => state;
/** A profile by id; a missing one (removed, or not synced yet) is Minimi. Null is the default one. */
export const profileFrom = (s: ProfilesState, id: string | null | undefined): ProfileView => s.profiles.find((p) => p.id === (id ?? s.default)) ?? s.profiles[0] ?? FALLBACK.profiles[0];

let loading: Promise<unknown> | null = null;
let focusSubscribers = 0;
let stopFocusWake: (() => void) | null = null;
let focusInflight: Promise<unknown> | null = null;
const refreshOnFocus = () => {
  if (focusInflight) return;
  focusInflight = profilesApi
    .load()
    .catch(() => {})
    .finally(() => {
      focusInflight = null;
    });
};

const refreshOnRemoteAgent = () => {
  if (remoteAgentNow().status === "checking") return;
  refreshOnFocus();
};

export function useAgentProfiles(): ProfilesState {
  const [s, setS] = useState(state);
  useEffect(() => {
    const h = () => setS(state);
    window.addEventListener(EVENT, h);
    setS((cur) => (cur === state ? cur : state));
    // Once per page load, once per window focus, and whenever the remote agent host connects/disconnects.
    loading ??= profilesApi.load().catch(() => {});
    if (focusSubscribers === 0) {
      stopFocusWake = onWindowWake(refreshOnFocus, { cooldownMs: 1500 });
      window.addEventListener(REMOTE_AGENT_EVENT, refreshOnRemoteAgent);
    }
    focusSubscribers++;
    return () => {
      window.removeEventListener(EVENT, h);
      focusSubscribers--;
      if (focusSubscribers === 0) {
        stopFocusWake?.();
        stopFocusWake = null;
        window.removeEventListener(REMOTE_AGENT_EVENT, refreshOnRemoteAgent);
      }
    };
  }, []);
  return s;
}

/** The default profile: the one the corner shows and new chats start with. */
export const useDefaultProfile = () => {
  const s = useAgentProfiles();
  return profileFrom(s, null);
};

/** A media ref (files/…) as a URL the app can load. */
export const mediaUrl = (ref: string) => `/media/${ref}`;

/** Profiles the empty-state coin/banner cycles through: prefer ready agents so cycling wraps cleanly instead of landing on an unconfigured launchpad. */
export function coinCycleProfiles(profiles: ProfileView[]): ProfileView[] {
  const avail = profiles.filter((p) => p.available);
  const ready = avail.filter((p) => p.ready !== false);
  return ready.length ? ready : avail;
}

/** Opens Settings → AI at the agents. */
export const AGENTS_ANCHOR = "/settings#ai-agents";
