import { Shield, ShieldOff, ShieldQuestion } from "lucide-react";
import { fmtNumber } from "@/lib/i18n";
import { displayProfileName } from "@/components/agent-avatar";
import type { RemoteAgentState } from "@/lib/remote-agent";
import { navigate } from "@/lib/router";
import type { ProfileView } from "@/lib/agent-profiles";
import type { AssistantContent, Message, Permission } from "@/lib/agent";

const PINNED_MODELS_KEY = "etude.phone.pinnedModels";

export function isGenericModelName(raw: string | null | undefined): boolean {
  const s = (raw ?? "").trim().toLowerCase();
  return !s || s === "auto" || s === "default";
}

export function loadPinnedModels(): string[] {
  try {
    const raw = localStorage.getItem(PINNED_MODELS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

export function savePinnedModels(ids: string[]) {
  try {
    localStorage.setItem(PINNED_MODELS_KEY, JSON.stringify(ids));
  } catch {}
}

export function messagePlainText(m: Message): string {
  if (m.role !== "assistant") return "";
  const c = m.content as AssistantContent;
  return c.items
    .filter((i) => i.type === "text")
    .map((i) => i.text)
    .join("\n\n")
    .trim();
}

export function openRemoteHostSettings() {
  navigate("/settings#ai-remote-host");
}

export function formatHarnessOptions(options: { value: string; name: string }[]): { value: string; name: string; tag?: string }[] {
  const counts = new Map<string, number>();
  for (const o of options) {
    const k = o.name.trim().toLowerCase();
    counts.set(k, (counts.get(k) ?? 0) + 1);
  }
  return options.map((o) => {
    if ((counts.get(o.name.trim().toLowerCase()) ?? 0) <= 1) return { value: o.value, name: o.name };
    const parts = o.value.split(/[-_]/).filter(Boolean);
    const tag = parts.length > 1 ? parts[parts.length - 1] : o.value;
    return { value: o.value, name: o.name, tag };
  });
}

export function profileSubtitle(p: ProfileView, remote?: RemoteAgentState, activeHarnessLabel?: string | null): string {
  if (!p.available) {
    if (remote?.url && remote.status === "offline") return "Remote host offline";
    if (remote?.url && remote.status === "checking") return "Connecting to host…";
    return p.note || "Runs on desktop";
  }
  if (p.brain.kind === "external") {
    const name = displayProfileName(p);
    if (activeHarnessLabel) return `${name} (${activeHarnessLabel})`;
    const label = p.agentName?.trim();
    if (label && label.toLowerCase() !== name.toLowerCase()) return label;
    return "External agent";
  }
  return "Default workspace companion";
}

export const PHONE_PERMISSIONS: { value: Permission; short: string; nameKey: string; saysKey: string; Icon: typeof Shield }[] = [
  { value: "ask", short: "Ask", nameKey: "agent.permission.ask.name", saysKey: "agent.permission.ask.desc", Icon: ShieldQuestion },
  { value: "dangerous", short: "Dangerous", nameKey: "agent.permission.dangerous.name", saysKey: "agent.permission.dangerous.desc", Icon: Shield },
  { value: "allow", short: "Allow", nameKey: "agent.permission.allow.name", saysKey: "agent.permission.allow.desc", Icon: ShieldOff },
];

export function formatCompactTokens(n: number): string {
  if (n >= 1_000_000) return `${+(n / 1_000_000).toFixed(n % 1_000_000 ? 1 : 0)}M`;
  if (n >= 1_000) return `${Math.round(n / 1_000)}k`;
  return fmtNumber(n);
}
