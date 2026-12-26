import { t as translate } from "@/lib/i18n";
import type { ModelGroup, ModelProvider } from "@/lib/agent";
import { isNativeApp } from "@/lib/platform";
import { HARNESS_PRESETS, type BrainPick, type ProfileView } from "@/lib/agent-profiles";
import { ACP_PRESETS, type LocalAgentDiscovery } from "../../../../src/core/acp-agents.ts";
import type { BrainEffort } from "../../../../src/core/agent-profiles.ts";

export type Models = {
  configured: boolean;
  default: string | null;
  groups: ModelGroup[];
};
export type Hermes = Partial<LocalAgentDiscovery> & Pick<LocalAgentDiscovery, "available" | "installed" | "profiles">;
export type BrainGroupSeg = "chatgpt" | "api" | "local";
export type Seg = "harness" | BrainGroupSeg;

const API_MODEL_PROVIDERS = new Set<ModelProvider>(["etude", "anthropic", "openai", "gemini", "openrouter", "groq", "deepseek", "xai", "trustedrouter"]);
const LOCAL_MODEL_PROVIDERS = new Set<ModelProvider>(["local", "custom"]);

export const SEGS: { id: Seg; label?: string; labelKey?: string }[] = [
  { id: "harness", labelKey: "settings.agents.brain.harness" },
  { id: "chatgpt", label: "ChatGPT" },
  { id: "api", labelKey: "settings.agents.brain.api" },
  { id: "local", labelKey: "settings.agents.brain.local" },
];
export const HARNESS_LIST = HARNESS_PRESETS.map((id) => ACP_PRESETS.find((p) => p.id === id)!);
export const HERMES_URL = "https://hermes-agent.nousresearch.com/";

export const EFFORTS: { value: BrainEffort; labelKey: string }[] = [
  { value: "low", labelKey: "settings.agents.effort.low" },
  { value: "minimal", labelKey: "settings.agents.effort.minimal" },
  { value: "medium", labelKey: "settings.agents.effort.medium" },
  { value: "high", labelKey: "settings.agents.effort.high" },
  { value: "default", labelKey: "settings.agents.effort.default" },
];

/** Shell-like words: spaces split, quotes keep a phrase together. */
export function splitWords(s: string): string[] {
  return [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}
export const joinWords = (a: string[]) => a.map((w) => (/[\s"']/.test(w) || !w ? JSON.stringify(w) : w)).join(" ");
export const envText = (env?: Record<string, string>) =>
  Object.entries(env ?? {})
    .map(([k, v]) => `${k}=${/\s/.test(v) ? JSON.stringify(v) : v}`)
    .join(" ");
export function parseEnv(s: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const w of splitWords(s)) {
    const i = w.indexOf("=");
    if (i > 0) out[w.slice(0, i)] = w.slice(i + 1);
  }
  return Object.keys(out).length ? out : undefined;
}
export const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const refProvider = (ref: string | null | undefined): ModelProvider | null =>
  (ref?.match(/^(etude|chatgpt|anthropic|openai|gemini|groq|deepseek|xai|trustedrouter|openrouter|local|custom):/)?.[1] as ModelProvider | undefined) ?? null;

export const brainGroupOf = (ref: string | null | undefined): BrainGroupSeg | null => {
  const p = refProvider(ref);
  if (!p) return null;
  if (p === "chatgpt") return "chatgpt";
  if (LOCAL_MODEL_PROVIDERS.has(p)) return "local";
  if (API_MODEL_PROVIDERS.has(p)) return "api";
  return null;
};

export const groupsForSeg = (seg: BrainGroupSeg, models: Models | null): ModelGroup[] => {
  const all = models?.groups ?? [];
  if (seg === "chatgpt") return all.filter((g) => g.provider === "chatgpt");
  if (seg === "local") return all.filter((g) => LOCAL_MODEL_PROVIDERS.has(g.provider));
  return all.filter((g) => API_MODEL_PROVIDERS.has(g.provider));
};

/** A card's brain as a pick (what the card shows and changes). */
export function pickOf(p: ProfileView): BrainPick {
  const b = p.brain;
  if (b.kind === "model")
    return {
      kind: "model",
      model: b.model,
      ...(b.effort ? { effort: b.effort } : {}),
    };
  const via = p.setup?.via ?? b.via;
  if (via === "hermes")
    return {
      kind: "hermes",
      profile: b.hermes ?? (p.setup?.args[0] === "-p" ? p.setup.args[1] : "default"),
      ...(p.setup?.env ? { env: p.setup.env } : {}),
      ...(p.setup?.cwd ? { cwd: p.setup.cwd } : {}),
    };
  return {
    kind: "agent",
    preset: via ?? "custom",
    ...(p.setup && via === "custom" ? { command: p.setup.command, args: p.setup.args } : {}),
    ...(p.setup?.env ? { env: p.setup.env } : {}),
    ...(p.setup?.cwd ? { cwd: p.setup.cwd } : {}),
  };
}

export function segOf(pick: BrainPick, models: Models | null, hideLocal = isNativeApp()): Seg {
  if (pick.kind === "hermes" || pick.kind === "agent") return "harness";
  const g = brainGroupOf(pick.model) ?? brainGroupOf(models?.default) ?? (groupsForSeg("api", models).length ? "api" : "chatgpt");
  return hideLocal && g === "local" ? "api" : g;
}

export function brainWords(pick: BrainPick, models: Models | null): string {
  if (pick.kind === "hermes") return `Hermes · ${pick.profile}`;
  if (pick.kind === "agent") return ACP_PRESETS.find((p) => p.id === pick.preset)?.label ?? translate("settings.agents.brain.aHarness");
  const ref = pick.model ?? models?.default ?? null;
  for (const g of models?.groups ?? []) for (const m of g.models) if (m.ref === ref) return m.name;
  return ref ? ref.replace(/^[a-z]+:/, "") : translate("settings.agents.brain.defaultModel");
}
