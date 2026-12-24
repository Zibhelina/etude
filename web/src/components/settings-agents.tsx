// Settings → AI → Agents: one card per agent you can talk to in Ask, Minimi first. Each card is that agent's
// own space: its name, its brain (Hermes, a ChatGPT/OpenRouter/custom model, or another ACP agent), its
// personality and its look. Everything saves as you change it. Below, Providers: the ChatGPT sign-in, the
// OpenRouter key and the custom endpoint that model brains run on.
//
// Hermes and other agents become the card's own entry in this device's `ai.agents` (the server does it, see
// Etude.setAgentBrain): the user never manages that list, and the command never syncs.
import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronRight, CircleAlert, CircleCheck, Copy, Ellipsis, ExternalLink, Film, ImageMinus, Loader2, LogOut, Plus, RefreshCw, RotateCw, Server, Star, Trash2, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Switch } from "@/components/ui/switch";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { Block, Card, Field, GroupLabel, REVEAL_EVENT, rich } from "@/components/settings-ui";
import { fmtNumber, t as translate, useI18n } from "@/lib/i18n";
import { AgentAvatar } from "@/components/agent-avatar";
import { ModelPicker } from "@/components/agent/message-list";
import { PhotoPanel, readPhoto, savePhoto, type PhotoDraft } from "@/components/avatar";
import { useChatGptSignIn } from "@/components/settings-chatgpt";
import { useAiConsent } from "@/components/ai-consent";
import { aiProviderId, DIRECT_PROVIDERS, isLocalUrl, isOpenAiChat, LOCAL_SERVER_PRESETS, normalizeChatCompletionsUrl, type SettingsResponse } from "@/components/settings-model";
import { AI_KEYS_EVENT } from "@/lib/ai-settings-events";
import { agentApi, type ModelGroup, type ModelProvider } from "@/lib/agent";
import { api } from "@/lib/api";
import { chatGptSignInHere, saveApiKey, serverless } from "@/lib/native";
import { canShowPurchases, isNativeApp } from "@/lib/platform";
import { EtudeImg } from "@/lib/local-url";
import { HARNESS_PRESETS, mediaUrl, MINIMI_PROFILE_ID, profilesApi, useAgentProfiles, type BrainPick, type ExternalVia, type HarnessPresetId, type ProfileView } from "@/lib/agent-profiles";
import {
  clearRemoteAgent,
  normalizeRemoteAgentUrl,
  probeRemoteAgent,
  REMOTE_AGENT_EVENT,
  remoteAgentNow,
  saveRemoteAgent,
  useRemoteAgent,
} from "@/lib/remote-agent";
import { usePhone } from "@/lib/phone";
import { cn } from "@/lib/utils";
import minimiLook from "@/assets/minimi/look.webp";
import { holidayArt } from "@/lib/holiday";
import { ACP_PRESETS, type LocalAgentDiscovery } from "../../../src/core/acp-agents.ts";
import {
  CLIP_FILE_NAMES,
  CLIP_NAMES,
  clipProblem,
  PROFILE_NAME_MAX,
  PROFILE_PERSONALITY_MAX,
  type AgentClips,
  type BrainEffort,
  type ClipName,
  type ClipRef,
} from "../../../src/core/agent-profiles.ts";
import { ProfileClips, clipsOk } from "@/components/minimi-clips";

type Models = {
  configured: boolean;
  default: string | null;
  groups: ModelGroup[];
};
type Hermes = Partial<LocalAgentDiscovery> & Pick<LocalAgentDiscovery, "available" | "installed" | "profiles">;
type BrainGroupSeg = "chatgpt" | "api" | "local";
type Seg = "harness" | BrainGroupSeg;

const API_MODEL_PROVIDERS = new Set<ModelProvider>(["etude", "anthropic", "openai", "gemini", "openrouter", "groq", "deepseek", "xai"]);
const LOCAL_MODEL_PROVIDERS = new Set<ModelProvider>(["local", "custom"]);

const SEGS: { id: Seg; label?: string; labelKey?: string }[] = [
  { id: "harness", labelKey: "settings.agents.brain.harness" },
  { id: "chatgpt", label: "ChatGPT" },
  { id: "api", labelKey: "settings.agents.brain.api" },
  { id: "local", labelKey: "settings.agents.brain.local" },
];
const HARNESS_LIST = HARNESS_PRESETS.map((id) => ACP_PRESETS.find((p) => p.id === id)!);
const HERMES_URL = "https://hermes-agent.nousresearch.com/";

const EFFORTS: { value: BrainEffort; labelKey: string }[] = [
  { value: "low", labelKey: "settings.agents.effort.low" },
  { value: "minimal", labelKey: "settings.agents.effort.minimal" },
  { value: "medium", labelKey: "settings.agents.effort.medium" },
  { value: "high", labelKey: "settings.agents.effort.high" },
  { value: "default", labelKey: "settings.agents.effort.default" },
];

/** Shell-like words: spaces split, quotes keep a phrase together. */
function splitWords(s: string): string[] {
  return [...s.matchAll(/"([^"]*)"|'([^']*)'|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
}
const joinWords = (a: string[]) => a.map((w) => (/[\s"']/.test(w) || !w ? JSON.stringify(w) : w)).join(" ");
const envText = (env?: Record<string, string>) =>
  Object.entries(env ?? {})
    .map(([k, v]) => `${k}=${/\s/.test(v) ? JSON.stringify(v) : v}`)
    .join(" ");
function parseEnv(s: string): Record<string, string> | undefined {
  const out: Record<string, string> = {};
  for (const w of splitWords(s)) {
    const i = w.indexOf("=");
    if (i > 0) out[w.slice(0, i)] = w.slice(i + 1);
  }
  return Object.keys(out).length ? out : undefined;
}
const slug = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
const refProvider = (ref: string | null | undefined): ModelProvider | null =>
  (ref?.match(/^(etude|chatgpt|anthropic|openai|gemini|groq|deepseek|xai|openrouter|local|custom):/)?.[1] as ModelProvider | undefined) ?? null;

const brainGroupOf = (ref: string | null | undefined): BrainGroupSeg | null => {
  const p = refProvider(ref);
  if (!p) return null;
  if (p === "chatgpt") return "chatgpt";
  if (LOCAL_MODEL_PROVIDERS.has(p)) return "local";
  if (API_MODEL_PROVIDERS.has(p)) return "api";
  return null;
};

const groupsForSeg = (seg: BrainGroupSeg, models: Models | null): ModelGroup[] => {
  const all = models?.groups ?? [];
  if (seg === "chatgpt") return all.filter((g) => g.provider === "chatgpt");
  if (seg === "local") return all.filter((g) => LOCAL_MODEL_PROVIDERS.has(g.provider));
  return all.filter((g) => API_MODEL_PROVIDERS.has(g.provider));
};

/** A card's brain as a pick (what the card shows and changes). */
function pickOf(p: ProfileView): BrainPick {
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

function segOf(pick: BrainPick, models: Models | null, hideLocal = isNativeApp()): Seg {
  if (pick.kind === "hermes" || pick.kind === "agent") return "harness";
  const g = brainGroupOf(pick.model) ?? brainGroupOf(models?.default) ?? (groupsForSeg("api", models).length ? "api" : "chatgpt");
  return hideLocal && g === "local" ? "api" : g;
}

function brainWords(pick: BrainPick, models: Models | null): string {
  if (pick.kind === "hermes") return `Hermes · ${pick.profile}`;
  if (pick.kind === "agent") return ACP_PRESETS.find((p) => p.id === pick.preset)?.label ?? translate("settings.agents.brain.aHarness");
  const ref = pick.model ?? models?.default ?? null;
  for (const g of models?.groups ?? []) for (const m of g.models) if (m.ref === ref) return m.name;
  return ref ? ref.replace(/^[a-z]+:/, "") : translate("settings.agents.brain.defaultModel");
}

/** Connects a serverless mobile/web app's Ask panel to a user's remote Etude server while keeping decks, notes and Sync local. */
function RemoteAgentHostSection({ onChanged }: { onChanged(): void }) {
  const { t } = useI18n();
  const remote = useRemoteAgent();
  const consent = useAiConsent();
  const [urlInput, setUrlInput] = useState(() => remote.url ?? "");
  const [tokenInput, setTokenInput] = useState(() => remote.token);
  const [busy, setBusy] = useState<"connect" | "retry" | null>(null);
  const [inlineError, setInlineError] = useState<string | null>(null);

  useEffect(() => {
    if (remote.url !== null) setUrlInput(remote.url);
    else setUrlInput("");
    setTokenInput(remote.token);
  }, [remote.url, remote.token]);

  const doConnect = async (normalized: string) => {
    setInlineError(null);
    setBusy("connect");
    try {
      const res = await probeRemoteAgent(normalized, tokenInput);
      if (!res.ok || !res.url) {
        const msg = res.error ?? t("settings.agents.remote.connectFailedDesc");
        setInlineError(msg);
        toast.error(t("settings.agents.remote.connectFailedTitle"), { description: msg });
        return;
      }
      saveRemoteAgent(res.url, tokenInput, { connected: true, agentsCount: res.agentsCount });
      if (res.profilesData) profilesApi.apply(res.profilesData);
      await profilesApi.load().catch(() => {});
      onChanged();
      toast.success(
        typeof res.agentsCount === "number"
          ? t("settings.agents.remote.connectedCount", { count: res.agentsCount, n: fmtNumber(res.agentsCount) })
          : t("settings.agents.remote.connectedToast"),
      );
    } finally {
      setBusy(null);
    }
  };

  const connect = () => {
    const normalized = normalizeRemoteAgentUrl(urlInput);
    if (!normalized) {
      const msg = t("settings.agents.remote.invalidUrlDesc");
      setInlineError(msg);
      toast.error(t("settings.agents.remote.invalidUrlTitle"), { description: msg });
      return;
    }
    const provider = aiProviderId({ kind: "openai-chat", url: normalized });
    consent.confirm([provider], () => void doConnect(normalized));
  };

  const doRetry = async () => {
    setInlineError(null);
    setBusy("retry");
    try {
      const res = await probeRemoteAgent();
      if (!res.ok) {
        const msg = res.error ?? t("settings.agents.remote.stillOfflineDesc");
        setInlineError(msg);
        toast.error(t("settings.agents.remote.stillOfflineTitle"), { description: msg });
        return;
      }
      if (res.profilesData) profilesApi.apply(res.profilesData);
      await profilesApi.load().catch(() => {});
      onChanged();
      toast.success(
        typeof res.agentsCount === "number"
          ? t("settings.agents.remote.connectedCount", { count: res.agentsCount, n: fmtNumber(res.agentsCount) })
          : t("settings.agents.remote.reconnectedToast"),
      );
    } finally {
      setBusy(null);
    }
  };

  const retry = () => {
    const provider = remote.url ? aiProviderId({ kind: "openai-chat", url: remote.url }) : null;
    consent.confirm([provider], () => void doRetry());
  };

  const disconnect = () => {
    setInlineError(null);
    clearRemoteAgent();
    void profilesApi.load().catch(() => {});
    onChanged();
    toast.success(t("settings.agents.remote.disconnectedToast"));
  };

  const shownError = inlineError ?? (remote.status === "offline" ? remote.error ?? t("settings.agents.remote.unreachable") : null);
  const statusBadge =
    remote.status === "connected" ? (
      <span
        data-remote-agent-status="connected"
        className="inline-flex items-center gap-1.5 rounded-full border border-success/30 bg-success/10 px-2.5 py-1 text-xs font-medium text-success"
      >
        <CircleCheck className="size-3.5 shrink-0" />
        <span>
          {typeof remote.agentsCount === "number"
            ? t("settings.agents.remote.connectedCount", { count: remote.agentsCount, n: fmtNumber(remote.agentsCount) })
            : t("settings.agents.providers.connected")}
        </span>
      </span>
    ) : remote.status === "checking" || busy ? (
      <span
        data-remote-agent-status="checking"
        className="inline-flex items-center gap-1.5 rounded-full border border-border bg-muted/50 px-2.5 py-1 text-xs font-medium text-muted-foreground"
      >
        <Loader2 className="size-3.5 shrink-0 animate-spin" />
        <span>{t("settings.agents.remote.checking")}</span>
      </span>
    ) : remote.status === "offline" ? (
      <span
        data-remote-agent-status="offline"
        className="inline-flex items-center gap-1.5 rounded-full border border-amber-500/35 bg-amber-500/10 px-2.5 py-1 text-xs font-medium text-amber-600 dark:text-amber-400"
      >
        <CircleAlert className="size-3.5 shrink-0" />
        <span>{t("settings.agents.remote.offline")}</span>
      </span>
    ) : null;

  return (
    <div id="ai-remote-host" className="scroll-mt-24" data-remote-agent-section data-settings-title aria-label={t("settings.agents.remote.title")}>
      <GroupLabel>{t("settings.agents.remote.title")}</GroupLabel>
      <Card>
        <Block
          title={
            <span className="inline-flex items-center gap-2">
              <Server className="size-4 shrink-0 text-muted-foreground" />
              <span>{t("settings.agents.remote.title")}</span>
            </span>
          }
          description={t("settings.agents.remote.description")}
          aside={statusBadge}
          stackAside
        >
          <div className="flex flex-col gap-3">
            <Field label={t("settings.agents.remote.urlLabel")} htmlFor="remote-agent-url">
              <Input
                id="remote-agent-url"
                type="url"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                placeholder="https://etude.example.com:4610"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value);
                  if (inlineError) setInlineError(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && !busy && connect()}
                className="phone:h-10 h-9 font-mono text-[13px]"
                data-remote-agent-url
              />
            </Field>
            <Field
              label={t("settings.agents.remote.tokenLabel")}
              htmlFor="remote-agent-token"
              hint={t("settings.agents.remote.tokenHint")}
            >
              <Input
                id="remote-agent-token"
                type="password"
                autoCapitalize="none"
                autoCorrect="off"
                autoComplete="off"
                spellCheck={false}
                placeholder={t("settings.agents.remote.tokenPlaceholder")}
                value={tokenInput}
                onChange={(e) => {
                  setTokenInput(e.target.value);
                  if (inlineError) setInlineError(null);
                }}
                onKeyDown={(e) => e.key === "Enter" && !busy && connect()}
                className="phone:h-10 h-9 font-mono text-[13px]"
                data-remote-agent-token
              />
            </Field>

            {shownError && (
              <div
                role="alert"
                data-remote-agent-error
                className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-[13px] text-destructive"
              >
                <CircleAlert className="mt-0.5 size-4 shrink-0" />
                <span>{shownError}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <Button
                size="sm"
                className="phone:h-10 h-9 gap-1.5"
                disabled={busy !== null || !urlInput.trim()}
                onClick={connect}
                data-remote-agent-connect
              >
                {busy === "connect" && <Loader2 className="size-3.5 animate-spin" />}
                {t("settings.agents.remote.connect")}
              </Button>
              {remote.url && remote.status === "offline" && (
                <Button
                  size="sm"
                  variant="outline"
                  className="phone:h-10 h-9 gap-1.5"
                  disabled={busy !== null}
                  onClick={retry}
                  data-remote-agent-retry
                >
                  <RotateCw className={cn("size-3.5", busy === "retry" && "animate-spin")} />
                  {t("settings.agents.remote.retry")}
                </Button>
              )}
              {remote.url && (
                <Button
                  size="sm"
                  variant="outline"
                  className="phone:h-10 h-9"
                  disabled={busy !== null}
                  onClick={disconnect}
                  data-remote-agent-disconnect
                >
                  {t("settings.agents.remote.disconnect")}
                </Button>
              )}
            </div>
          </div>
          {consent.dialog}
        </Block>
      </Card>
    </div>
  );
}

/** The Ask part of Settings → AI: the agents, then the providers their models run on. */
export function AskSettings({ saved, hermes }: { saved: SettingsResponse; hermes: Hermes | null }) {
  const { t } = useI18n();
  const { profiles, default: def } = useAgentProfiles();
  const remote = useRemoteAgent();
  const remoteConnected = remote.status === "connected";
  const [models, setModels] = useState<Models | null>(null);
  const [remoteHermes, setRemoteHermes] = useState<Hermes | null>(null);
  const [adding, setAdding] = useState(false);
  const effectiveHermes = remoteHermes ?? hermes;
  // Only the newest read of each counts: a slow earlier one must not bring back an old list.
  const modelsRead = useRef(0);
  const hermesRead = useRef(0);
  const loadModels = (force = false) => {
    const read = ++modelsRead.current;
    const take = (m: Models) => {
      if (read === modelsRead.current) setModels(m);
    };
    return agentApi.models(force).then(take, () => take({ configured: false, default: null, groups: [] }));
  };
  const loadRemoteHermes = () => {
    const read = ++hermesRead.current;
    if (remoteAgentNow().status !== "connected") return setRemoteHermes(null);
    void profilesApi.hermes().then((h) => {
      if (read === hermesRead.current) setRemoteHermes(h);
    });
  };
  const reloadAsk = () => {
    void loadModels(true);
    loadRemoteHermes();
  };
  useEffect(() => {
    if (saved.ai.assistantEnabled === false) return;
    void loadModels();
    if (remoteAgentNow().status === "connected") loadRemoteHermes();
    const onRemote = () => {
      if (remoteAgentNow().status === "checking") return;
      reloadAsk();
    };
    const onKeys = () => void loadModels(true);
    window.addEventListener(REMOTE_AGENT_EVENT, onRemote);
    window.addEventListener(AI_KEYS_EVENT, onKeys);
    return () => {
      window.removeEventListener(REMOTE_AGENT_EVENT, onRemote);
      window.removeEventListener(AI_KEYS_EVENT, onKeys);
    };
  }, [saved.ai.assistantEnabled]);
  return (
    <>
      {serverless() && <RemoteAgentHostSection onChanged={reloadAsk} />}
      <div id="ai-agents" className="scroll-mt-24" data-agents-section data-settings-title aria-label={t("settings.agents.title")}>
        <GroupLabel>{t("settings.agents.title")}</GroupLabel>
        <div className="flex flex-col gap-4">
          {profiles.map((p) => (
            <AgentCard key={p.id} p={p} isDefault={p.id === def} models={models} hermes={effectiveHermes} remoteConnected={remoteConnected} />
          ))}
          {adding ? (
            <NewAgentCard models={models} hermes={effectiveHermes} remoteConnected={remoteConnected} onDone={() => setAdding(false)} />
          ) : (
            <div>
              <Button size="sm" variant="outline" className="phone:h-10 h-9 gap-1.5 rounded-full" onClick={() => setAdding(true)} data-agent-new>
                <Plus className="size-3.5" />
                {t("settings.agents.newButton")}
              </Button>
            </div>
          )}
        </div>
        <p className="mt-2.5 px-0.5 text-[13px] leading-relaxed text-muted-foreground">{t("settings.agents.footnote")}</p>
      </div>
      <div id="ai-providers" className="scroll-mt-24" data-settings-title aria-label={t("settings.agents.providers.title")}>
        <GroupLabel>{t("settings.agents.providers.title")}</GroupLabel>
        <ProvidersCard saved={saved} models={models} onChanged={() => void loadModels(true)} />
      </div>
    </>
  );
}

async function run(fn: () => Promise<unknown>, done?: string) {
  try {
    await fn();
    if (done) toast.success(done);
    return true;
  } catch (e) {
    toast.error(translate("settings.common.couldNotSave"), { description: (e as Error).message });
    return false;
  }
}

/** One agent's space: header (picture, name, default, menu), brain, personality, look. */
function AgentCard({ p, isDefault, models, hermes, remoteConnected }: { p: ProfileView; isDefault: boolean; models: Models | null; hermes: Hermes | null; remoteConnected: boolean }) {
  const { t } = useI18n();
  const minimi = p.id === MINIMI_PROFILE_ID;
  const pick = useMemo(() => pickOf(p), [p]);
  const external = pick.kind !== "model";
  const [lookOpen, setLookOpen] = useState(false);
  // What the brain control shows, which can be ahead of what's saved (a provider or agent still to pick).
  const [shown, setShown] = useState<Seg | null>(null);
  const setBrain = (next: BrainPick) => run(() => profilesApi.setBrain(p.id, next), `${p.name} · ${brainWords(next, models)}`);
  const setupHere = !external || p.available || (serverless() && !remoteConnected) ? undefined : () => void setBrain(pick);

  return (
    <div data-agent-card={p.id} className="@container/agent">
      <Card className="flex flex-col">
        <CardHeader p={p} isDefault={isDefault} minimi={minimi} />
        <div className="flex flex-col gap-5 border-t border-[var(--et-hairline)] px-4 py-4 sm:px-5">
          <BrainEditor profile={p} name={p.name} pick={pick} onPick={setBrain} onSeg={setShown} models={models} hermes={hermes} remoteConnected={remoteConnected} unavailable={external && !p.available ? { setupHere } : undefined} />
          <PersonalityField p={p} seg={shown ?? segOf(pick, models, isNativeApp() && !remoteConnected)} pick={pick} />
          <TutorField p={p} />
        </div>
        <div className="border-t border-[var(--et-hairline)]">
          <button
            type="button"
            aria-expanded={lookOpen}
            onClick={() => setLookOpen((o) => !o)}
            className="flex w-full items-center gap-2 rounded-b-[16px] px-4 py-3 text-left text-[13.5px] outline-ring transition-colors hover:bg-accent/40 focus-visible:outline-2 sm:px-5"
            data-agent-look-toggle
          >
            <span className="font-medium text-foreground">{t("settings.agents.look.toggleTitle")}</span>
            <span className="min-w-0 flex-1 truncate text-muted-foreground">{t("settings.agents.look.toggleSubtitle")}</span>
            <ChevronRight className={cn("size-4 shrink-0 text-muted-foreground transition-transform", lookOpen && "rotate-90")} />
          </button>
          <SmoothFold open={lookOpen} unmountWhenClosed>
            <LookEditor p={p} />
          </SmoothFold>
        </div>
      </Card>
    </div>
  );
}

/** Text that's saved on its own: a reply is taken unless the person has typed since what it answers. */
export function useSavedText(saved: string) {
  const [text, setText] = useState(saved);
  const settled = useRef(saved);
  useEffect(() => {
    const from = settled.current;
    settled.current = saved;
    setText((cur) => (cur === from ? saved : cur));
  }, [saved]);
  return { text, setText, submitted: () => void (settled.current = text) };
}

function CardHeader({ p, isDefault, minimi }: { p: ProfileView; isDefault: boolean; minimi: boolean }) {
  const { t } = useI18n();
  const { text: name, setText: setName, submitted } = useSavedText(p.name);
  const input = useRef<HTMLInputElement>(null);
  const commit = () => {
    const n = name.trim();
    if (!n) return setName(p.name);
    if (n === p.name) return;
    submitted();
    void run(() => profilesApi.edit(p.id, { name: n }), t("settings.agents.renamedToast"));
  };
  return (
    <div className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
      <AgentAvatar profile={p} size={40} className={cn(!p.available && "opacity-60")} />
      <input
        ref={input}
        aria-label={t("settings.agents.nameAria", { name: p.name })}
        value={name}
        maxLength={PROFILE_NAME_MAX}
        onChange={(e) => setName(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => {
          if (e.key === "Enter") input.current?.blur();
          if (e.key === "Escape") {
            setName(p.name);
            requestAnimationFrame(() => input.current?.blur());
          }
        }}
        className="h-8 min-w-[5rem] flex-1 rounded-md border border-transparent bg-transparent px-1.5 text-[15.5px] font-semibold text-foreground outline-none transition-colors hover:border-border focus:border-ring"
        data-agent-name
      />
      {isDefault ? (
        <span className="shrink-0 rounded-full border border-border px-2 py-0.5 text-[11.5px] font-medium text-muted-foreground" data-agent-default>
          {t("settings.agents.defaultBadge")}
        </span>
      ) : (
        <Button
          size="sm"
          variant="ghost"
          className="hidden h-8 shrink-0 gap-1.5 px-2 text-[13px] text-muted-foreground hover:text-foreground @[26rem]/agent:inline-flex"
          onClick={() => void run(() => profilesApi.setDefault(p.id), t("settings.agents.defaultSetToast", { name: p.name }))}
          data-agent-make-default
        >
          <Star className="size-3.5" />
          {t("settings.agents.makeDefault")}
        </Button>
      )}
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button size="icon" variant="ghost" className="size-8 shrink-0" aria-label={t("settings.agents.moreAria", { name: p.name })} data-agent-menu>
            <Ellipsis className="size-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-44">
          {!isDefault && (
            <DropdownMenuItem onSelect={() => void run(() => profilesApi.setDefault(p.id), t("settings.agents.defaultSetToast", { name: p.name }))}>
              <Star />
              {t("settings.agents.makeDefault")}
            </DropdownMenuItem>
          )}
          <DropdownMenuItem onSelect={() => void run(() => profilesApi.duplicate(p.id), t("settings.common.copied"))}>
            <Copy />
            {t("settings.agents.duplicate")}
          </DropdownMenuItem>
          {!minimi && (
            <>
              <DropdownMenuSeparator />
              <DropdownMenuItem variant="destructive" onSelect={() => void run(() => profilesApi.remove(p.id), t("settings.agents.removedToast", { name: p.name }))}>
                <Trash2 />
                {t("settings.common.delete")}
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuContent>
      </DropdownMenu>
    </div>
  );
}

/**
 * The brain: one segmented control (a select on phones) and what that choice needs. `onPick` gets complete picks
 * only; a choice that still needs something (a provider to connect, an agent to pick) stays on the card until then.
 */
function BrainEditor({
  profile,
  name,
  pick,
  onPick,
  onSeg,
  models,
  hermes,
  remoteConnected = false,
  unavailable,
}: {
  profile?: ProfileView;
  name: string;
  pick: BrainPick;
  onPick(p: BrainPick): void;
  onSeg?(s: Seg): void;
  models: Models | null;
  hermes: Hermes | null;
  remoteConnected?: boolean;
  unavailable?: { setupHere?: () => void };
}) {
  const { t } = useI18n();
  const hideDesktopBrains = isNativeApp() && !remoteConnected;
  const segs = useMemo(() => (hideDesktopBrains ? SEGS.filter((s) => s.id !== "harness" && s.id !== "local") : SEGS), [hideDesktopBrains]);
  const [seg, setSeg] = useState<Seg>(() => segOf(pick, models, hideDesktopBrains));
  // What each choice was last, so going Harness → OpenRouter → Harness comes back to the same setup.
  const last = useRef<Partial<Record<Seg, BrainPick>>>({});
  const key = JSON.stringify(pick);
  useEffect(() => {
    const s = segOf(pick, models, hideDesktopBrains);
    last.current[s] = pick;
    setSeg(s);
  }, [key, !!models, hideDesktopBrains]);
  useEffect(() => onSeg?.(seg), [seg]);
  const effort: BrainEffort = (pick.kind === "model" ? pick.effort : undefined) ?? "low";

  const choose = (s: Seg) => {
    if (s === seg) return;
    setSeg(s);
    const remembered = last.current[s];
    if (s === "harness") {
      if (remembered) return onPick(remembered);
      const firstInstalled = HARNESS_PRESETS.find((id) => hermes?.presets?.[id]);
      if (!firstInstalled || firstInstalled === "hermes") {
        const guess = hermes?.profiles.find((x) => x === slug(name)) ?? hermes?.profiles.find((x) => x === "default") ?? hermes?.profiles[0] ?? "default";
        return onPick({ kind: "hermes", profile: guess });
      }
      return onPick({ kind: "agent", preset: firstInstalled });
    }
    const groups = groupsForSeg(s, models);
    if (!groups.some((g) => g.models.length > 0)) return;
    // The model it had there before, or the default when it's in this group; else it waits for a pick.
    const model = remembered?.kind === "model" ? remembered.model : brainGroupOf(models?.default) === s ? models!.default : null;
    if (model) onPick({ kind: "model", model, effort });
  };

  return (
    <div className="flex flex-col gap-3" data-agent-brain={seg}>
      {/* Segments when the card has room for all four on one line, else a select (phones, a narrow settings column). */}
      <div className="flex items-center gap-3">
        <span className="hidden w-24 shrink-0 text-xs font-medium text-muted-foreground @[38rem]/agent:block">{t("settings.agents.brain.label")}</span>
        <ToggleGroup type="single" variant="outline" value={segs.some((s) => s.id === seg) ? seg : ""} onValueChange={(v) => v && choose(v as Seg)} aria-label={t("settings.agents.brain.label")} className="hidden @[38rem]/agent:flex">
          {segs.map((s) => (
            <ToggleGroupItem key={s.id} value={s.id} className="h-8 px-3 text-[13px]" data-brain-seg={s.id}>
              {s.labelKey ? t(s.labelKey) : s.label}
            </ToggleGroupItem>
          ))}
        </ToggleGroup>
        <div className="w-full @[38rem]/agent:hidden">
          <Field label={t("settings.agents.brain.label")}>
            <Select value={segs.some((s) => s.id === seg) ? seg : undefined} onValueChange={(v) => choose(v as Seg)}>
              <SelectTrigger className="phone:h-10 h-9 w-full" aria-label={t("settings.agents.brain.label")} data-brain-select>
                <SelectValue placeholder={t("settings.agents.brain.label")} />
              </SelectTrigger>
              <SelectContent>
                {segs.map((s) => (
                  <SelectItem key={s.id} value={s.id}>
                    {s.labelKey ? t(s.labelKey) : s.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
        </div>
      </div>
      <div className="flex flex-col gap-2 @[38rem]/agent:pl-[108px]">
        {seg === "harness" && (unavailable || hideDesktopBrains) ? (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2 text-[13px] text-muted-foreground" data-agent-elsewhere>
            <span>{t("settings.agents.brain.runsElsewhere")}</span>
            {!hideDesktopBrains && unavailable?.setupHere && (
              <Button size="sm" variant="outline" className="h-8 rounded-full" onClick={unavailable.setupHere}>
                {t("settings.agents.brain.setupHere")}
              </Button>
            )}
          </div>
        ) : seg === "harness" ? (
          <HarnessBrain profile={profile} name={name} pick={pick.kind === "model" ? null : pick} hermes={hermes} remoteConnected={remoteConnected} onPick={onPick} />
        ) : (
          <ModelBrain seg={hideDesktopBrains && seg === "local" ? "api" : seg} pick={pick.kind === "model" && brainGroupOf(pick.model ?? models?.default) === seg ? pick : null} models={models} effort={effort} onPick={onPick} />
        )}
      </div>
    </div>
  );
}

/**
 * Unified local-agent harness selector: Hermes, Antigravity, Claude Code, Codex and Gemini CLI live together
 * in one list. On an existing agent card, toggle any combination on/off and pick which one new chats start in;
 * on a new agent card, pick the starting harness. Custom ACP commands and environment live under one disclosure.
 */
function HarnessBrain({
  profile,
  name,
  pick,
  hermes,
  remoteConnected = false,
  onPick,
}: {
  profile?: ProfileView;
  name: string;
  pick: Exclude<BrainPick, { kind: "model" }> | null;
  hermes: Hermes | null;
  remoteConnected?: boolean;
  onPick(p: BrainPick): void;
}) {
  const { t } = useI18n();
  const savedBrain = profile?.brain.kind === "external" ? profile.brain : null;
  const canMulti = (!serverless() || remoteConnected) && !!savedBrain;
  const primaryVia: ExternalVia | null =
    savedBrain ? (profile!.setup?.via ?? savedBrain.via ?? null) : pick?.kind === "hermes" ? "hermes" : pick?.kind === "agent" ? pick.preset : null;

  const guessHermes = () =>
    (pick?.kind === "hermes" ? pick.profile : savedBrain?.hermes) ||
    hermes?.profiles.find((x) => x === slug(name)) ||
    hermes?.profiles.find((x) => x === "default") ||
    hermes?.profiles[0] ||
    "default";

  const [hermesProf, setHermesProf] = useState(guessHermes);
  useEffect(() => {
    const cur = pick?.kind === "hermes" ? pick.profile : savedBrain?.hermes;
    if (cur) setHermesProf(cur);
  }, [pick?.kind === "hermes" ? pick.profile : savedBrain?.hermes]);

  const [line, setLine] = useState(() => (pick?.kind === "agent" && pick.command ? joinWords([pick.command, ...(pick.args ?? [])]) : ""));
  const [env, setEnv] = useState(() => (pick?.kind === "agent" || pick?.kind === "hermes" ? envText(pick.env) : ""));
  const [cwd, setCwd] = useState(() => (pick?.kind === "agent" || pick?.kind === "hermes" ? (pick.cwd ?? "") : ""));
  const [customOpen, setCustomOpen] = useState(() => primaryVia === "custom" || ((pick?.kind === "agent" || pick?.kind === "hermes") && (!!pick.env || !!pick.cwd)));
  useEffect(() => {
    setLine(pick?.kind === "agent" && pick.command ? joinWords([pick.command, ...(pick.args ?? [])]) : "");
    setEnv(pick?.kind === "agent" || pick?.kind === "hermes" ? envText(pick.env) : "");
    setCwd(pick?.kind === "agent" || pick?.kind === "hermes" ? (pick.cwd ?? "") : "");
    if (primaryVia === "custom") setCustomOpen(true);
  }, [JSON.stringify(pick), primaryVia]);

  const isEnabled = (id: HarnessPresetId, label: string): boolean => {
    if (primaryVia === id) return true;
    if (!savedBrain) return false;
    const suf = id === "antigravity" ? "agy" : id;
    return (savedBrain.harnesses ?? []).some((h) => h.agent !== savedBrain.agent && (h.name.toLowerCase() === label.toLowerCase() || h.agent.endsWith(`-${suf}`)));
  };

  const enabledList = HARNESS_LIST.filter((h) => isEnabled(h.id as HarnessPresetId, h.label));
  const enabledCount = enabledList.length + (primaryVia === "custom" ? 1 : 0);
  const hermesList = hermes?.profiles ?? [];
  const hermesOptions = hermesProf && !hermesList.includes(hermesProf) ? [hermesProf, ...hermesList] : hermesList;

  const toggle = (id: HarnessPresetId, label: string, on: boolean) => {
    if (!canMulti || !profile) {
      if (!on) return;
      if (id === "hermes") return onPick({ kind: "hermes", profile: hermesProf || "default" });
      return onPick({ kind: "agent", preset: id });
    }
    void run(
      () => profilesApi.toggleHarness(profile.id, id, on, id === "hermes" ? hermesProf || "default" : undefined),
      on ? t("settings.agents.harness.enabledToast", { name: profile.name, harness: label }) : t("settings.agents.harness.removedToast", { harness: label }),
    );
  };

  const setDefault = (id: HarnessPresetId, label: string) => {
    if (!profile) return;
    void run(() => profilesApi.setDefaultHarness(profile.id, id, id === "hermes" ? hermesProf || "default" : undefined), t("settings.agents.harness.startsInToast", { name: profile.name, harness: label }));
  };

  const changeHermesProfile = (nextProf: string) => {
    const v = nextProf.trim();
    if (!v) return;
    setHermesProf(v);
    if (!canMulti || !profile) return onPick({ kind: "hermes", profile: v });
    void run(() => profilesApi.toggleHarness(profile.id, "hermes", true, v), `Hermes · ${v}`);
  };

  const commitCustom = () => {
    const parsed = parseEnv(env);
    const folder = cwd.trim();
    if (primaryVia === "custom" || line.trim()) {
      const words = splitWords(line);
      if (!words.length) return;
      const same =
        pick?.kind === "agent" &&
        pick.preset === "custom" &&
        pick.command === words[0] &&
        JSON.stringify(pick.args ?? []) === JSON.stringify(words.slice(1)) &&
        envText(pick.env) === envText(parsed) &&
        (pick.cwd ?? "") === folder;
      if (!same) onPick({ kind: "agent", preset: "custom", command: words[0], args: words.slice(1), ...(parsed ? { env: parsed } : {}), ...(folder ? { cwd: folder } : {}) });
    } else if (pick?.kind === "agent" && pick.preset !== "custom") {
      if (envText(pick.env) !== envText(parsed) || (pick.cwd ?? "") !== folder) onPick({ kind: "agent", preset: pick.preset, ...(parsed ? { env: parsed } : {}), ...(folder ? { cwd: folder } : {}) });
    } else if (pick?.kind === "hermes") {
      if (envText(pick.env) !== envText(parsed) || (pick.cwd ?? "") !== folder) onPick({ kind: "hermes", profile: pick.profile, ...(parsed ? { env: parsed } : {}), ...(folder ? { cwd: folder } : {}) });
    }
  };

  const defaultLabel = HARNESS_LIST.find((h) => h.id === primaryVia)?.label ?? (primaryVia === "custom" ? t("settings.agents.harness.customCommandShort") : null);

  return (
    <div className="flex flex-col gap-2.5" data-agent-harnesses>
      <div className="divide-y divide-[var(--et-hairline)] rounded-[12px] bg-foreground/[0.04]">
        {HARNESS_LIST.map((h) => {
          const id = h.id as HarnessPresetId;
          const on = isEnabled(id, h.label);
          const isDefault = primaryVia === id;
          const missing = on && !!hermes?.available && hermes.presets?.[id] === false;
          const lockedOn = on && (!canMulti || enabledCount <= 1);
          return (
            <div key={id} className="flex flex-col gap-1.5 px-3 py-2.5" data-harness-row={id}>
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <label className={cn("flex items-center gap-2.5 text-[13.5px] font-medium", lockedOn ? "cursor-default" : "cursor-pointer", on ? "text-foreground" : "text-muted-foreground")} data-harness-toggle={id}>
                  <Switch checked={on} disabled={lockedOn} onCheckedChange={(v) => toggle(id, h.label, v)} aria-label={t("settings.agents.harness.runInAria", { name: name || t("settings.agents.harness.agentFallback"), harness: h.label })} />
                  <span>{h.label}</span>
                </label>
                {id === "hermes" && on && (
                  hermesOptions.length ? (
                    <Select value={hermesProf || undefined} onValueChange={changeHermesProfile}>
                      <SelectTrigger className="h-7 w-40 text-xs" aria-label={t("settings.agents.harness.hermesProfileAria")} data-hermes-profile>
                        <SelectValue placeholder={t("settings.agents.harness.pickProfile")} />
                      </SelectTrigger>
                      <SelectContent className="max-h-72">
                        {hermesOptions.map((x) => (
                          <SelectItem key={x} value={x}>{x}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  ) : (
                    <Input
                      aria-label={t("settings.agents.harness.hermesProfileAria")}
                      value={hermesProf}
                      placeholder="default"
                      className="h-7 w-40 font-mono text-xs"
                      onChange={(e) => setHermesProf(e.target.value)}
                      onBlur={() => changeHermesProfile(hermesProf || "default")}
                      onKeyDown={(e) => e.key === "Enter" && changeHermesProfile(hermesProf || "default")}
                      data-hermes-profile
                    />
                  )
                )}
                <div className="ml-auto flex items-center gap-2">
                  {isDefault && (
                    <span className="rounded-full border border-border px-2 py-0.5 text-[11px] font-medium text-muted-foreground" data-harness-default={id}>
                      {t("settings.agents.defaultBadge")}
                    </span>
                  )}
                  {canMulti && on && !isDefault && (
                    <button
                      type="button"
                      onClick={() => setDefault(id, h.label)}
                      className="rounded-md px-2 py-0.5 text-[11.5px] text-muted-foreground outline-ring transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-2"
                      data-harness-make-default={id}
                    >
                      {t("settings.agents.makeDefault")}
                    </button>
                  )}
                </div>
              </div>
              {missing && (
                <p className="pl-10 text-[12px] leading-relaxed text-amber-500/90" data-harness-missing={id}>
                  {id === "hermes" ? (
                    <>
                      {t("settings.agents.harness.hermesNotInstalled")}{" "}
                      <a href={HERMES_URL} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-foreground underline-offset-4 hover:underline">
                        {t("settings.agents.harness.getHermes")}
                        <ExternalLink className="size-3" />
                      </a>
                    </>
                  ) : h.needs ? (
                    rich(t("settings.agents.harness.needsAdapter", { cmd: h.needs }), {
                      code: (c) => <code className="inline-block font-mono text-foreground">{c}</code>,
                    })
                  ) : (
                    t("settings.agents.harness.notInstalled", { harness: h.label })
                  )}
                </p>
              )}
            </div>
          );
        })}
      </div>

      {serverless() || (hermes && !hermes.available) ? (
        <p className="text-[12.5px] text-muted-foreground">{t("settings.agents.harness.desktopNote")}</p>
      ) : (
        <p className="text-[12.5px] leading-relaxed text-muted-foreground">
          {enabledCount > 1 && defaultLabel ? (
            t("settings.agents.harness.multiHint", { harness: defaultLabel })
          ) : (
            rich(t("settings.agents.harness.localAccessHint"), {
              code: (c) => <code className="font-mono text-foreground/85">{c}</code>,
            })
          )}
        </p>
      )}

      <div>
        <button
          type="button"
          className="text-[12.5px] text-muted-foreground underline-offset-4 outline-ring hover:text-foreground hover:underline focus-visible:outline-2"
          aria-expanded={customOpen}
          onClick={() => setCustomOpen((o) => !o)}
        >
          {t("settings.agents.harness.customToggle")}
        </button>
        <SmoothFold open={customOpen} unmountWhenClosed>
          <div className="flex flex-col gap-2.5 pt-2">
            <Field label={t("settings.agents.harness.customCommandLabel")} hint={t("settings.agents.harness.customCommandHint")}>
              <Input
                aria-label={t("settings.agents.harness.commandAria")}
                value={line}
                placeholder="my-agent --acp"
                spellCheck={false}
                className="phone:h-10 h-9 font-mono text-[13px]"
                onChange={(e) => setLine(e.target.value)}
                onBlur={commitCustom}
                onKeyDown={(e) => e.key === "Enter" && commitCustom()}
                data-agent-command
              />
            </Field>
            <Field label={t("settings.agents.harness.cwdLabel")} hint={t("settings.agents.harness.cwdHint")}>
              <Input
                aria-label={t("settings.agents.harness.cwdLabel")}
                value={cwd}
                placeholder="~/Projects/my-project"
                spellCheck={false}
                className="phone:h-10 h-9 font-mono text-[13px]"
                onChange={(e) => setCwd(e.target.value)}
                onBlur={commitCustom}
                onKeyDown={(e) => e.key === "Enter" && commitCustom()}
                data-agent-cwd
              />
            </Field>
            <Field label={t("settings.agents.harness.envLabel")} hint={t("settings.agents.harness.envHint")}>
              <Input
                aria-label={t("settings.agents.harness.envLabel")}
                value={env}
                placeholder={t("settings.agents.harness.envPlaceholder")}
                spellCheck={false}
                className="phone:h-10 h-9 font-mono text-[13px]"
                onChange={(e) => setEnv(e.target.value)}
                onBlur={commitCustom}
                onKeyDown={(e) => e.key === "Enter" && commitCustom()}
              />
            </Field>
          </div>
        </SmoothFold>
      </div>
    </div>
  );
}

function ModelBrain({
  seg,
  pick,
  models,
  effort,
  onPick,
}: {
  seg: BrainGroupSeg;
  pick: { kind: "model"; model: string | null; effort?: BrainEffort } | null;
  models: Models | null;
  effort: BrainEffort;
  onPick(p: BrainPick): void;
}) {
  const { t } = useI18n();
  const groups = groupsForSeg(seg, models);
  if (!models) return <Loader2 className="size-4 animate-spin text-muted-foreground" />;
  if (!groups.length)
    return (
      <p className="text-[13px] text-muted-foreground" data-provider-missing={seg}>
        <a
          href="#ai-providers"
          onClick={(e) => {
            e.preventDefault();
            document.getElementById("ai-providers")?.scrollIntoView({ behavior: "smooth", block: "start" });
          }}
          className="text-foreground underline decoration-muted-foreground/50 underline-offset-4 hover:decoration-foreground"
        >
          {seg === "local"
            ? t("settings.agents.brain.connectLocalBelow")
            : seg === "api"
              ? t("settings.agents.brain.connectApiBelow")
              : t("settings.agents.brain.connectProviderBelow", { provider: "ChatGPT" })}
        </a>
      </p>
    );
  const value = pick?.model ?? (brainGroupOf(models.default) === seg ? models.default : null);
  const firstError = groups.find((g) => g.error)?.error;
  return (
    <div className="grid gap-3 @[30rem]/agent:grid-cols-[minmax(0,1fr)_12rem]">
      <Field label={t("settings.ai.field.model")}>
        <ModelPicker
          models={{ groups, default: null }}
          value={value}
          onPick={(ref) => onPick({ kind: "model", model: ref, effort })}
          placeholder={t("settings.agents.brain.pickModel")}
          side="bottom"
          className="phone:h-10 h-9 w-full max-w-none justify-between rounded-full border border-input px-3.5 text-[13.5px]"
        />
        {firstError && <p className="text-xs text-destructive">{firstError}</p>}
      </Field>
      <Field label={t("settings.agents.effort.label")} hint={!value ? t("settings.agents.effort.pickModelFirst") : undefined}>
        <Select value={effort} disabled={!value} onValueChange={(v) => value && onPick({ kind: "model", model: value, effort: v as BrainEffort })}>
          <SelectTrigger className="phone:h-10 h-9 w-full" aria-label={t("settings.agents.effort.label")} data-agent-effort>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            {EFFORTS.map((e) => (
              <SelectItem key={e.value} value={e.value}>
                {t(e.labelKey)}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </Field>
    </div>
  );
}

/** Personality for a model brain; for a harness, notes added in Etude. Follows the brain shown on the card. */
function PersonalityField({ p, seg, pick }: { p: ProfileView; seg: Seg; pick: BrainPick }) {
  const { t } = useI18n();
  const { text, setText, submitted } = useSavedText(p.personality);
  const external = seg === "harness";
  const where =
    !external
      ? null
      : (p.brain.kind === "external" && (p.brain.harnesses?.length ?? 0) > 1)
      ? t("settings.agents.personality.itsHarness")
      : pick.kind === "hermes"
      ? "Hermes"
      : pick.kind === "agent"
      ? (ACP_PRESETS.find((x) => x.id === pick.preset)?.label ?? null)
      : null;
  return (
    <Field
      label={external ? t("settings.agents.personality.notesFor", { name: p.name }) : t("settings.agents.personality.label")}
      htmlFor={`agent-personality-${p.id}`}
      hint={
        external
          ? where
            ? t("settings.agents.personality.livesInHint", { name: p.name, where })
            : t("settings.agents.personality.notesHint")
          : !text.trim()
          ? p.id === MINIMI_PROFILE_ID
            ? t("settings.agents.personality.emptyMinimiHint")
            : t("settings.agents.personality.emptyDefaultHint")
          : undefined
      }
    >
      <Textarea
        id={`agent-personality-${p.id}`}
        value={text}
        maxLength={PROFILE_PERSONALITY_MAX}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => {
          if (text.trim() === p.personality.trim()) return;
          submitted();
          void run(() => profilesApi.edit(p.id, { personality: text.trim() }), t("settings.common.saved"));
        }}
        placeholder={external ? t("settings.agents.personality.notesPlaceholder") : t("settings.agents.personality.placeholder")}
        className="min-h-20 text-[14px] md:text-[14px]"
      />
    </Field>
  );
}

/** Optional toggle enabling Etude's built-in tutoring skill and visual-first Etudim guidance on this profile. */
function TutorField({ p }: { p: ProfileView }) {
  const { t } = useI18n();
  const checked = !!p.tutor;
  return (
    <div className="flex items-start justify-between gap-4 pt-1" data-agent-tutor={p.id}>
      <div className="min-w-0 flex-1">
        <label htmlFor={`agent-tutor-${p.id}`} className="block cursor-pointer text-[13.5px] font-medium text-foreground">
          {t("settings.agents.tutor.label")}
        </label>
        <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{t("settings.agents.tutor.description")}</p>
      </div>
      <Switch
        id={`agent-tutor-${p.id}`}
        checked={checked}
        onCheckedChange={(next) =>
          void run(
            () => profilesApi.edit(p.id, { tutor: next }),
            next ? t("settings.agents.tutor.enabledToast") : t("settings.agents.tutor.disabledToast"),
          )
        }
        aria-label={t("settings.agents.tutor.label")}
        className="mt-0.5 shrink-0"
        data-agent-tutor-switch
      />
    </div>
  );
}

/** A new agent, before it exists: name, brain, personality; Create makes it. */
function NewAgentCard({ models, hermes, remoteConnected, onDone }: { models: Models | null; hermes: Hermes | null; remoteConnected: boolean; onDone(): void }) {
  const { t } = useI18n();
  const [name, setName] = useState("");
  const [personality, setPersonality] = useState("");
  const [tutor, setTutor] = useState(false);
  const [busy, setBusy] = useState(false);
  const firstModel = (seg: BrainGroupSeg) => {
    const groups = groupsForSeg(seg, models);
    if (brainGroupOf(models?.default) === seg && models?.default) return models.default;
    const first = groups.find((g) => g.models.length > 0);
    return first ? first.models[0].ref : null;
  };
  const initial = (): BrainPick => {
    const gpt = firstModel("chatgpt");
    if (gpt) return { kind: "model", model: gpt, effort: "low" };
    const hideDesktopBrains = isNativeApp() && !remoteConnected;
    if (!hideDesktopBrains && hermes?.installed)
      return {
        kind: "hermes",
        profile: hermes.profiles.includes("default") ? "default" : hermes.profiles[0] ?? "default",
      };
    for (const seg of hideDesktopBrains ? (["api"] as const) : (["api", "local"] as const)) {
      const m = firstModel(seg);
      if (m) return { kind: "model", model: m, effort: "low" };
    }
    return { kind: "model", model: null, effort: "low" };
  };
  const [pick, setPick] = useState<BrainPick>(initial);
  const touched = useRef(false);
  useEffect(() => {
    if (!touched.current) setPick(initial());
  }, [!!models, !!hermes]);
  const input = useRef<HTMLInputElement>(null);
  useEffect(() => input.current?.focus(), []);

  // The agent this card already made: a retry after its brain failed to save finishes that one.
  const created = useRef<string | null>(null);
  const creating = useRef(false);
  const create = async () => {
    const n = name.trim();
    if (!n) return toast.error(t("settings.validation.nameRequired"));
    if (creating.current) return;
    creating.current = true;
    setBusy(true);
    const ok = await run(async () => {
      if (created.current) {
        await profilesApi.edit(created.current, { name: n, personality: personality.trim(), tutor });
        await profilesApi.setBrain(created.current, pick);
        return;
      }
      const r = await profilesApi.add({
        name: n,
        personality: personality.trim(),
        ...(tutor ? { tutor: true } : {}),
        avatar: null,
        body: null,
        banner: null,
        ...(pick.kind === "model"
          ? {
              brain: {
                kind: "model",
                model: pick.model,
                ...(pick.effort ? { effort: pick.effort } : {}),
              },
            }
          : {}),
      });
      created.current = r.created ?? null;
      if (pick.kind !== "model" && r.created) await profilesApi.setBrain(r.created, pick);
    }, t("settings.agents.readyInAskToast", { name: n }));
    creating.current = false;
    setBusy(false);
    if (ok) onDone();
  };
  const view = { id: "new", name: name || "?", avatar: null };
  return (
    <div data-agent-card="new" className="@container/agent">
      <Card className="flex flex-col">
        <div className="flex items-center gap-3 px-4 py-3.5 sm:px-5">
          <AgentAvatar profile={view} size={40} />
          <input
            ref={input}
            aria-label={t("settings.agents.newNameLabel")}
            value={name}
            maxLength={PROFILE_NAME_MAX}
            placeholder={t("settings.agents.newNameLabel")}
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") void create();
              if (e.key === "Escape") onDone();
            }}
            className="h-8 min-w-0 flex-1 rounded-md border border-border bg-transparent px-1.5 text-[15.5px] font-semibold text-foreground outline-none placeholder:font-normal placeholder:text-muted-foreground focus:border-ring"
            data-agent-new-name
          />
        </div>
        <div className="flex flex-col gap-5 border-t border-[var(--et-hairline)] px-4 py-4 sm:px-5">
          <BrainEditor
            name={name}
            pick={pick}
            onPick={(p) => {
              touched.current = true;
              setPick(p);
            }}
            models={models}
            hermes={hermes}
            remoteConnected={remoteConnected}
          />
          <Field
            label={pick.kind === "model" ? t("settings.agents.personality.label") : name.trim() ? t("settings.agents.personality.notesFor", { name: name.trim() }) : t("settings.agents.personality.notesLabel")}
            htmlFor="agent-personality-new"
            hint={pick.kind !== "model" ? t("settings.agents.personality.newLivesInHint", { where: pick.kind === "hermes" ? "Hermes" : t("settings.agents.personality.theAgent") }) : undefined}
          >
            <Textarea
              id="agent-personality-new"
              value={personality}
              maxLength={PROFILE_PERSONALITY_MAX}
              onChange={(e) => setPersonality(e.target.value)}
              placeholder={t("settings.agents.personality.newPlaceholder")}
              className="min-h-20 text-[14px] md:text-[14px]"
            />
          </Field>
          <div className="flex items-start justify-between gap-4 pt-1" data-agent-tutor="new">
            <div className="min-w-0 flex-1">
              <label htmlFor="agent-tutor-new" className="block cursor-pointer text-[13.5px] font-medium text-foreground">
                {t("settings.agents.tutor.label")}
              </label>
              <p className="mt-0.5 text-[12.5px] leading-relaxed text-muted-foreground">{t("settings.agents.tutor.description")}</p>
            </div>
            <Switch
              id="agent-tutor-new"
              checked={tutor}
              onCheckedChange={setTutor}
              aria-label={t("settings.agents.tutor.label")}
              className="mt-0.5 shrink-0"
              data-agent-tutor-switch
            />
          </div>
        </div>
        <div className="flex justify-end gap-2 border-t border-[var(--et-hairline)] px-4 py-3 sm:px-5">
          <Button variant="ghost" disabled={busy} onClick={onDone}>
            {t("settings.common.cancel")}
          </Button>
          <Button disabled={busy || !name.trim()} onClick={create} data-agent-create>
            {busy && <Loader2 className="size-4 animate-spin" />}
            {t("settings.agents.createButton")}
          </Button>
        </div>
      </Card>
    </div>
  );
}

const CLIP_LABEL_KEY: Record<ClipName, string> = {
  read: "settings.agents.look.clip.read",
  lookUp: "settings.agents.look.clip.lookUp",
  look: "settings.agents.look.clip.look",
  lookDown: "settings.agents.look.clip.lookDown",
};
const CLIP_HINT_KEY: Record<ClipName, string> = {
  read: "settings.agents.look.clipHint.read",
  lookUp: "settings.agents.look.clipHint.lookUp",
  look: "settings.agents.look.clipHint.look",
  lookDown: "settings.agents.look.clipHint.lookDown",
};

/** Picture, body and animation, each saved as soon as it's picked. */
function LookEditor({ p }: { p: ProfileView }) {
  const phone = usePhone();
  const { t } = useI18n();
  const minimi = p.id === MINIMI_PROFILE_ID;
  const [draft, setDraft] = useState<PhotoDraft | null>(null);
  const [busy, setBusy] = useState(false);
  const [clips, setClips] = useState<Partial<AgentClips>>(p.clips ?? {});
  useEffect(() => setClips(p.clips ?? {}), [JSON.stringify(p.clips)]);
  const avatarInput = useRef<HTMLInputElement>(null);
  const bodyInput = useRef<HTMLInputElement>(null);
  const bannerInput = useRef<HTMLInputElement>(null);
  const bodyPicture = !!p.body && p.body !== "minimi";
  const edit = async (patch: Parameters<typeof profilesApi.edit>[1], done: string) => {
    setBusy(true);
    await run(() => profilesApi.edit(p.id, patch), done);
    setBusy(false);
  };
  const pickAvatar = async (f: File | undefined) => {
    if (!f) return;
    try {
      setDraft(await readPhoto(f));
    } catch (e) {
      toast.error((e as Error).message);
    }
  };
  const useDraft = async () => {
    if (!draft) return;
    setBusy(true);
    try {
      const saved = await savePhoto(draft);
      if (saved.kind === "photo") await profilesApi.edit(p.id, { avatar: saved.media });
      toast.success(t("settings.agents.look.pictureSaved"));
      setDraft(null);
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const pickBody = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\/(png|webp)$/.test(f.type) && !/\.(png|webp)$/i.test(f.name)) return toast.error(t("settings.agents.look.bodyFormatError"));
    setBusy(true);
    try {
      const m = await api.uploadMedia(f);
      await profilesApi.edit(p.id, { body: m.file });
      toast.success(t("settings.agents.look.bodySaved"));
    } catch (e) {
      toast.error(t("settings.agents.look.uploadFailed"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const pickBanner = async (f: File | undefined) => {
    if (!f) return;
    if (!/^image\//.test(f.type)) return toast.error(t("settings.agents.look.bannerFormatError"));
    setBusy(true);
    try {
      const m = await api.uploadMedia(f);
      await profilesApi.edit(p.id, { banner: m.file });
      toast.success(t("settings.agents.look.bannerSaved"));
    } catch (e) {
      toast.error(t("settings.agents.look.uploadFailed"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };
  const onClips = (next: Partial<AgentClips>) => {
    setClips(next);
    const set = CLIP_NAMES.filter((k) => next[k]);
    if (set.length === CLIP_NAMES.length) void edit({ clips: next as AgentClips }, t("settings.agents.look.animationSaved"));
    else if (!set.length && p.clips) void edit({ clips: null }, t("settings.agents.look.animationRemoved"));
  };

  return (
    <div className="flex flex-col gap-5 px-4 pt-1 pb-4 sm:px-5" data-agent-look>
      {draft ? (
        <div className="flex flex-col items-center gap-3" data-agent-crop>
          <PhotoPanel draft={draft} onDraft={setDraft} saved={null} onRemove={() => setDraft(null)} />
          <div className="flex gap-2">
            <Button variant="ghost" size="sm" disabled={busy} onClick={() => setDraft(null)}>
              {t("settings.common.cancel")}
            </Button>
            <Button size="sm" disabled={busy} onClick={useDraft} data-agent-crop-save>
              {busy && <Loader2 className="size-4 animate-spin" />}
              {t("settings.agents.look.usePicture")}
            </Button>
          </div>
        </div>
      ) : (
        <div className="flex flex-wrap items-start gap-x-10 gap-y-5">
          <Field label={t("settings.agents.look.pictureLabel")}>
            <div className="flex items-center gap-3">
              <AgentAvatar profile={p} size={64} />
              <div className="flex flex-col items-start gap-1">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full" disabled={busy} onClick={() => avatarInput.current?.click()} data-agent-avatar-upload>
                  <Upload className="size-3.5" />
                  {t("settings.agents.look.upload")}
                </Button>
                <div className="flex gap-1">
                  {p.avatar && p.avatar !== "minimi" && (
                    <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[12.5px]" disabled={busy} onClick={() => void edit({ avatar: null }, t("settings.common.saved"))}>
                      <ImageMinus className="size-3.5" />
                      {t("settings.agents.look.letter")}
                    </Button>
                  )}
                </div>
              </div>
            </div>
            <input ref={avatarInput} type="file" accept="image/*" hidden aria-label={t("settings.agents.look.pictureFileAria")} onChange={(e) => (void pickAvatar(e.target.files?.[0]), (e.target.value = ""))} />
          </Field>
          {!phone && (
          <Field label={t("settings.agents.look.bodyLabel")} hint={p.body ? t("settings.agents.look.bodyHintSet") : t("settings.agents.look.bodyHintNone")}>
            <div className="flex items-end gap-3">
              <div className="agent-body-well grid h-[124px] w-[84px] place-items-end overflow-hidden rounded-xl" data-agent-body-preview>
                {p.body && p.body !== "minimi" ? (
                  <EtudeImg src={mediaUrl(p.body)} alt="" className="size-full object-contain object-bottom" />
                ) : null}
              </div>
              <div className="flex flex-col items-start gap-1">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full" disabled={busy} onClick={() => bodyInput.current?.click()} data-agent-body-upload>
                  <Upload className="size-3.5" />
                  PNG
                </Button>
                {p.body && p.body !== "minimi" && (
                  <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[12.5px]" disabled={busy} onClick={() => void edit({ body: null }, t("settings.common.saved"))}>
                    <ImageMinus className="size-3.5" />
                    {t("settings.common.none")}
                  </Button>
                )}
              </div>
            </div>
            <input ref={bodyInput} type="file" accept="image/png,image/webp" hidden aria-label={t("settings.agents.look.bodyFileAria")} onChange={(e) => (void pickBody(e.target.files?.[0]), (e.target.value = ""))} />
          </Field>
          )}
          <Field label={t("settings.agents.look.bannerLabel")} hint={p.banner ? t("settings.agents.look.bannerHintSet") : t("settings.agents.look.bannerHintNone")}>
            <div className="flex items-end gap-3">
              <div className="agent-body-well grid h-[84px] w-[200px] place-items-center overflow-hidden rounded-xl" data-agent-banner-preview>
                {p.banner ? <EtudeImg src={mediaUrl(p.banner)} alt="" className="size-full object-cover" /> : null}
              </div>
              <div className="flex flex-col items-start gap-1">
                <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full" disabled={busy} onClick={() => bannerInput.current?.click()} data-agent-banner-upload>
                  <Upload className="size-3.5" />
                  {t("settings.agents.look.upload")}
                </Button>
                {p.banner && (
                  <Button size="sm" variant="ghost" className="h-7 gap-1 px-2 text-[12.5px]" disabled={busy} onClick={() => void edit({ banner: null }, t("settings.common.saved"))}>
                    <ImageMinus className="size-3.5" />
                    {t("settings.common.none")}
                  </Button>
                )}
              </div>
            </div>
            <input ref={bannerInput} type="file" accept="image/*" hidden aria-label={t("settings.agents.look.bannerFileAria")} onChange={(e) => (void pickBanner(e.target.files?.[0]), (e.target.value = ""))} />
          </Field>
        </div>
      )}
      {!draft && bodyPicture && <AnimationField clips={clips} poster={p.body!} onClips={onClips} busy={busy} />}
    </div>
  );
}

/** Which clip and height a file is, from its name: read-loop-248.webm, look-up-533.webm, look-loop.webm… */
function clipOf(name: string): { k: ClipName; h: "248" | "533" | null } | null {
  const n = name.toLowerCase().replace(/\.webm$/, "");
  for (const k of CLIP_NAMES) {
    const base = CLIP_FILE_NAMES[k];
    if (n === base) return { k, h: null };
    const m = n.match(new RegExp(`^${base}-(248|533)$`));
    if (m) return { k, h: m[1] as "248" | "533" };
  }
  return null;
}

/**
 * The body's animation: four slots (reading, looking up, looking at you, looking down), each one WebM or the two
 * sizes Minimi's come in (pick both files at once). "Choose all…" takes a folder's eight files and sorts them by
 * name. The preview plays them as the corner will: hover it to make the body look up.
 */
function AnimationField({ clips, poster, onClips, busy }: { clips: Partial<AgentClips>; poster: string; onClips(c: Partial<AgentClips>): void; busy: boolean }) {
  const { t } = useI18n();
  const [uploading, setUploading] = useState<ClipName | "all" | null>(null);
  const [hover, setHover] = useState(false);
  const one = useRef<HTMLInputElement>(null);
  const all = useRef<HTMLInputElement>(null);
  const slot = useRef<ClipName>("read");
  const complete = CLIP_NAMES.every((k) => clips[k]);
  const playable = clipsOk();

  const upload = async (f: File) => {
    const why = clipProblem(new Uint8Array(await f.arrayBuffer()));
    if (why) throw new Error(`${f.name}: ${why}`);
    return (await api.uploadMedia(f)).file;
  };
  /** Files for one clip: one WebM, or two (the smaller and bigger sizes, by name or by file size). */
  const refFor = async (files: File[]): Promise<ClipRef> => {
    if (files.length === 1) return upload(files[0]);
    const named = (h: string) => files.find((f) => clipOf(f.name)?.h === h);
    const [small, big] = named("248") && named("533") ? [named("248")!, named("533")!] : [...files].sort((a, b) => a.size - b.size);
    return { "248": await upload(small), "533": await upload(big) };
  };
  const pickOne = async (list: FileList | null) => {
    const files = [...(list ?? [])].slice(0, 2);
    if (!files.length) return;
    const k = slot.current;
    setUploading(k);
    try {
      onClips({ ...clips, [k]: await refFor(files) });
    } catch (e) {
      toast.error(t("settings.agents.look.addClipFailed"), {
        description: (e as Error).message,
      });
    } finally {
      setUploading(null);
    }
  };
  const pickAll = async (list: FileList | null) => {
    const files = [...(list ?? [])];
    if (!files.length) return;
    const by = new Map<ClipName, File[]>();
    for (const f of files) {
      const c = clipOf(f.name);
      if (c) by.set(c.k, [...(by.get(c.k) ?? []), f]);
    }
    if (!by.size)
      return toast.error(t("settings.agents.look.clipNamesMismatch"), {
        description: "read-loop, look-up, look-loop, look-down (-248/-533).webm",
      });
    setUploading("all");
    try {
      const next = { ...clips };
      for (const [k, fs] of by) next[k] = await refFor(fs.slice(0, 2));
      onClips(next);
      const left = CLIP_NAMES.filter((k) => !next[k]);
      if (left.length) toast(t("settings.agents.look.stillMissingClips", { clips: left.map((k) => t(CLIP_LABEL_KEY[k])).join(", ") }));
    } catch (e) {
      toast.error(t("settings.agents.look.addClipsFailed"), {
        description: (e as Error).message,
      });
    } finally {
      setUploading(null);
    }
  };

  return (
    <Field
      label={t("settings.agents.look.animationLabel")}
      hint={
        complete
          ? playable
            ? t("settings.agents.look.animationHintPlayable")
            : t("settings.agents.look.animationHintFallback")
          : t("settings.agents.look.animationHintEmpty")
      }
    >
      <div className="flex flex-col gap-3 @[30rem]/agent:flex-row @[30rem]/agent:items-start" data-agent-animation>
        <div
          className="minimi agent-body-well relative h-[124px] w-[84px] shrink-0 self-start overflow-hidden rounded-xl transform-none!"
          onPointerEnter={() => setHover(true)}
          onPointerLeave={() => setHover(false)}
          data-agent-clip-preview
        >
          <div className="minimi-btn relative size-full">
            {complete ? (
              <ProfileClips clips={clips as AgentClips} poster={poster} attention={hover} />
            ) : (
              <EtudeImg src={mediaUrl(poster)} alt="" className="size-full object-contain object-bottom opacity-50" />
            )}
          </div>
        </div>
        <div className="flex w-full min-w-0 flex-1 flex-col gap-1">
          <ul className="flex flex-col">
            {CLIP_NAMES.map((k) => (
              <li key={k} className="flex min-h-8 items-center gap-2 py-1 text-[13px] @[30rem]/agent:py-0.5" data-clip-slot={k}>
                {clips[k] ? <Check className="size-3.5 shrink-0 text-primary" aria-label={t("settings.agents.look.clipAddedAria")} /> : <Film className="size-3.5 shrink-0 text-muted-foreground opacity-60" aria-hidden />}
                {/* One line on a wide card; on a narrow one what the clip does goes under its name. */}
                <span className="min-w-0 flex-1 @[30rem]/agent:truncate">
                  {t(CLIP_LABEL_KEY[k])} <span className="block text-[12px] text-muted-foreground @[30rem]/agent:inline @[30rem]/agent:text-[13px]"><span className="hidden @[30rem]/agent:inline">· </span>{t(CLIP_HINT_KEY[k])}</span>
                </span>
                {uploading === k ? (
                  <Loader2 className="size-3.5 animate-spin text-muted-foreground" />
                ) : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="h-7 px-2 text-[12.5px]"
                    disabled={busy || !!uploading}
                    onClick={() => {
                      slot.current = k;
                      one.current?.click();
                    }}
                  >
                    {clips[k] ? t("settings.agents.look.clipReplace") : t("settings.agents.look.clipAdd")}
                  </Button>
                )}
              </li>
            ))}
          </ul>
          <div className="flex gap-1">
            <Button size="sm" variant="outline" className="h-8 gap-1.5 rounded-full" disabled={busy || !!uploading} onClick={() => all.current?.click()} data-agent-clips-all>
              {uploading === "all" ? <Loader2 className="size-3.5 animate-spin" /> : <Upload className="size-3.5" />}
              {t("settings.agents.look.chooseAll")}
            </Button>
            {CLIP_NAMES.some((k) => clips[k]) && (
              <Button size="sm" variant="ghost" className="h-8 gap-1 px-2 text-[12.5px]" disabled={busy || !!uploading} onClick={() => onClips({})}>
                <X className="size-3.5" />
                {t("settings.common.remove")}
              </Button>
            )}
          </div>
        </div>
        <input ref={one} type="file" accept="video/webm,.webm" multiple hidden aria-label={t("settings.agents.look.clipFileAria")} onChange={(e) => (void pickOne(e.target.files), (e.target.value = ""))} />
        <input ref={all} type="file" accept="video/webm,.webm" multiple hidden aria-label={t("settings.agents.look.clipFilesAria")} data-agent-clips-input onChange={(e) => (void pickAll(e.target.files), (e.target.value = ""))} />
      </div>
    </Field>
  );
}

/** Where model brains run: ChatGPT sign-in, direct/router API keys, and local/custom servers. */
function ProvidersCard({ saved, models, onChanged }: { saved: SettingsResponse; models: Models | null; onChanged(): void }) {
  const { t } = useI18n();
  return (
    <Card>
      {chatGptSignInHere() ? <ChatGptRow onChanged={onChanged} /> : <Block title="ChatGPT" description={t("settings.agents.providers.chatgptDesktopOnly")} />}
      <ApiProvidersBlock saved={saved} onChanged={onChanged} />
      {!isNativeApp() && <LocalProviderRow saved={saved} models={models} onChanged={onChanged} />}
    </Card>
  );
}

function ChatGptRow({ onChanged }: { onChanged(): void }) {
  const { t } = useI18n();
  const { status, busy, failure, remote, waitingUrl, start: signIn, cancel, signOut } = useChatGptSignIn();
  const consent = useAiConsent();
  const start = () => consent.confirm(["chatgpt"], () => void signIn());
  const signedIn = !!status?.signedIn;
  const was = useRef<boolean | null>(null);
  useEffect(() => {
    if (status && was.current !== null && was.current !== signedIn) onChanged();
    if (status) was.current = signedIn;
  }, [status, signedIn]);
  return (
    <Block
      title="ChatGPT"
      description={signedIn ? undefined : t("settings.agents.providers.chatgptDescription")}
      stackAside
      aside={
        signedIn ? (
          <Button size="sm" variant="ghost" className="phone:h-10 h-8 gap-1.5" onClick={signOut} disabled={busy !== null}>
            {busy === "logout" ? <Loader2 className="size-4 animate-spin" /> : <LogOut className="size-4" />}
            {t("settings.ai.chatgpt.signOut")}
          </Button>
        ) : (
          <div className="flex items-center gap-2">
            {waitingUrl && (
              <Button size="sm" variant="ghost" className="phone:h-10 h-8" onClick={cancel} disabled={busy !== null}>
                {t("settings.common.cancel")}
              </Button>
            )}
            <Button
              size="sm"
              variant="outline"
              className="phone:h-10 h-8"
              onClick={start}
              disabled={busy !== null}
              data-provider-chatgpt
            >
              {busy === "login" || waitingUrl ? <Loader2 className="size-4 animate-spin" /> : null}
              {waitingUrl ? t("settings.ai.chatgpt.reopenSignIn") : status?.needsReauth ? t("settings.agents.providers.signInAgain") : t("settings.agents.providers.signIn")}
            </Button>
          </div>
        )
      }
    >
      {signedIn && status && (
        <div className="flex min-w-0 items-center gap-2 text-sm">
          <CircleCheck className={cn("size-4 shrink-0", status.plan === "enabled" ? "text-success" : "text-warning")} />
          <span className="min-w-0 truncate">{status.email ?? t("settings.ai.chatgpt.signedInFallback")}</span>
          {status.plan !== "enabled" && <span className="text-xs text-warning">{t("settings.agents.providers.planNotGrantedInline")}</span>}
        </div>
      )}
      {!signedIn && status?.needsReauth && !waitingUrl && (
        <p className="text-[13px] text-warning">{t("settings.agents.providers.chatgptExpired")}</p>
      )}
      {waitingUrl && <p className="text-[13px] text-muted-foreground">{t("settings.agents.providers.chatgptWaiting")}</p>}
      {remote && (
        <p className="text-[13px] text-muted-foreground">
          {remote.message}
          {remote.cli && (
            <>
              {" "}
              <code className="font-mono text-foreground/85">{remote.cli}</code>
            </>
          )}
        </p>
      )}
      {failure && <p className="text-[13px] text-destructive">{failure}</p>}
      {consent.dialog}
    </Block>
  );
}

type ApiProviderRowSpec = {
  id: string;
  label: string;
  host: string;
  env: string;
  placeholder: string;
  docsUrl: string;
};

const API_PROVIDER_ROWS: ApiProviderRowSpec[] = [
  {
    id: "openrouter",
    label: "OpenRouter",
    host: "openrouter.ai",
    env: "OPENROUTER_API_KEY",
    placeholder: "sk-or-…",
    docsUrl: "https://openrouter.ai/keys",
  },
  ...DIRECT_PROVIDERS.map((p) => ({
    id: p.id,
    label: p.label,
    host: p.host,
    env: p.apiKeyEnv,
    placeholder: p.keyPlaceholder,
    docsUrl: p.docsUrl,
  })),
];

function ApiProvidersBlock({ saved, onChanged }: { saved: SettingsResponse; onChanged(): void }) {
  const { t } = useI18n();
  const consent = useAiConsent();
  const [status, setStatus] = useState<Record<string, boolean>>(() => ({ ...saved.keyStatus }));
  const [openId, setOpenId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => setStatus((prev) => ({ ...prev, ...saved.keyStatus })), [saved.keyStatus]);
  useEffect(() => {
    const onKeys = (e: Event) => {
      const detail = (e as CustomEvent<{ name: string; set: boolean }>).detail;
      if (detail?.name) setStatus((s) => ({ ...s, [detail.name]: detail.set }));
    };
    window.addEventListener(AI_KEYS_EVENT, onKeys);
    return () => window.removeEventListener(AI_KEYS_EVENT, onKeys);
  }, []);

  const saveKey = (row: ApiProviderRowSpec, v: string) => {
    if (!v.trim()) return void save(row, v);
    consent.confirm([row.host], () => void save(row, v));
  };

  const save = async (row: ApiProviderRowSpec, v: string) => {
    setBusy(row.id);
    try {
      await saveApiKey(row.env, v);
      const isSet = !!v.trim();
      setStatus((s) => ({ ...s, [row.env]: isSet }));
      setValues((prev) => ({ ...prev, [row.id]: "" }));
      window.dispatchEvent(new CustomEvent(AI_KEYS_EVENT, { detail: { name: row.env, set: isSet } }));
      toast.success(
        isSet
          ? t("settings.agents.providers.keySaved", { provider: row.label })
          : t("settings.agents.providers.keyRemoved", { provider: row.label }),
      );
      if (isSet) setOpenId(null);
      onChanged();
    } catch (e) {
      toast.error(t("settings.ai.keys.saveFailed"), {
        description: (e as Error).message,
      });
    } finally {
      setBusy(null);
    }
  };

  return (
    <Block
      title={t("settings.agents.providers.apiTitle")}
      description={
        serverless()
          ? t("settings.agents.providers.apiDescDevice")
          : rich(t("settings.agents.providers.apiDescLocal"), {
              code: (c) => <code className="font-mono text-foreground/90">{c}</code>,
            })
      }
    >
      <div className="divide-y divide-[var(--et-hairline)] rounded-[12px] bg-foreground/[0.04]">
        {API_PROVIDER_ROWS.map((row) => {
          const isSet = !!status[row.env];
          const expanded = openId === row.id;
          const val = values[row.id] ?? "";
          return (
            <div key={row.id} className="flex flex-col gap-2.5 px-3.5 py-2.5" data-provider-row={row.id} {...(row.id === "openrouter" ? { "data-provider-openrouter": "" } : {})}>
              <div className="flex items-center gap-2.5">
                {isSet ? (
                  <CircleCheck className="size-4 shrink-0 text-success" />
                ) : (
                  <CircleAlert className="size-4 shrink-0 text-muted-foreground opacity-60" />
                )}
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-baseline gap-x-2">
                    <span className="text-[13.5px] font-medium text-foreground">{row.label}</span>
                    <span className="font-mono text-[11.5px] text-muted-foreground">{row.env}</span>
                  </div>
                </div>
                {isSet && (
                  <span className="hidden text-xs text-success sm:inline">{t("settings.agents.providers.connected")}</span>
                )}
                <Button
                  size="sm"
                  variant={expanded ? "ghost" : "outline"}
                  className="h-7 px-2.5 text-xs"
                  onClick={() => setOpenId(expanded ? null : row.id)}
                  data-provider-toggle={row.id}
                >
                  {expanded ? t("settings.common.cancel") : isSet ? t("settings.agents.providers.manageKey") : t("settings.agents.providers.addKey")}
                </Button>
              </div>
              {expanded && (
                <div className="@container/key flex flex-col gap-2 pl-6.5">
                  <div className="flex flex-wrap gap-2">
                    <Input
                      type="password"
                      aria-label={t("settings.ai.keys.inputAria", { name: row.env })}
                      autoComplete="off"
                      spellCheck={false}
                      placeholder={isSet ? t("settings.ai.keys.placeholderReplace") : row.placeholder}
                      className="phone:h-10 h-8.5 w-full font-mono text-[13px] @[24rem]/key:w-auto @[24rem]/key:flex-1"
                      value={val}
                      onChange={(e) => setValues((prev) => ({ ...prev, [row.id]: e.target.value }))}
                      onKeyDown={(e) => e.key === "Enter" && val.trim() && saveKey(row, val)}
                    />
                    <Button size="sm" className="phone:h-10 h-8.5" disabled={busy === row.id || !val.trim()} onClick={() => saveKey(row, val)}>
                      {busy === row.id ? <Loader2 className="size-3.5 animate-spin" /> : null}
                      {t("settings.common.save")}
                    </Button>
                    {isSet && (
                      <Button size="sm" variant="outline" className="phone:h-10 h-8.5" disabled={busy === row.id} onClick={() => void save(row, "")}>
                        {t("settings.common.remove")}
                      </Button>
                    )}
                  </div>
                  {canShowPurchases() && (
                    <div>
                      <a
                        href={row.docsUrl}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
                      >
                        {t("settings.agents.providers.getKey")}
                        <ExternalLink className="size-3" />
                      </a>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
      {consent.dialog}
    </Block>
  );
}

function LocalProviderRow({ saved, models, onChanged }: { saved: SettingsResponse; models: Models | null; onChanged(): void }) {
  const { t } = useI18n();
  const savedLocalUrl = saved.ai.localUrl?.trim() || (isOpenAiChat(saved.ai.feedback) && isLocalUrl(saved.ai.feedback.url) ? saved.ai.feedback.url : "");
  const [url, setUrl] = useState(savedLocalUrl);
  const [busy, setBusy] = useState(false);
  const [detecting, setDetecting] = useState(false);
  const [noneFound, setNoneFound] = useState(false);

  useEffect(() => {
    setUrl(savedLocalUrl);
  }, [savedLocalUrl]);

  const localGroup = models?.groups.find((g) => g.provider === "local");
  const customGroup = models?.groups.find((g) => g.provider === "custom");

  const persistUrl = async (nextUrl: string) => {
    setBusy(true);
    setNoneFound(false);
    try {
      const normalized = nextUrl.trim() ? normalizeChatCompletionsUrl(nextUrl) : undefined;
      // Only this field: the rest of `saved` is from when the page loaded. An empty string clears it.
      await api.saveSettings({ ai: { localUrl: normalized ?? "" } });
      setUrl(normalized ?? "");
      // The page's own copy of the settings takes the new address.
      window.dispatchEvent(new CustomEvent("etude:ai-settings-changed", { detail: { localUrl: normalized ?? "" } }));
      toast.success(normalized ? t("settings.agents.providers.localSaved") : t("settings.agents.providers.localCleared"));
      onChanged();
    } catch (e) {
      toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
    } finally {
      setBusy(false);
    }
  };

  const detect = async () => {
    setDetecting(true);
    setNoneFound(false);
    try {
      const res = await api.detectLocalAi();
      const hit = res.servers.find((s) => s.reachable && s.models.length > 0) ?? res.servers.find((s) => s.reachable);
      if (hit) {
        await persistUrl(hit.chatUrl);
      } else {
        setNoneFound(true);
      }
    } catch {
      setNoneFound(true);
    } finally {
      setDetecting(false);
    }
  };

  const dirty = normalizeChatCompletionsUrl(url) !== normalizeChatCompletionsUrl(savedLocalUrl);

  return (
    <Block
      title={t("settings.agents.providers.localTitle")}
      description={
        localGroup && localGroup.models.length > 0
          ? `${localGroup.label} · ${t("settings.agents.providers.localModelsCount", { count: localGroup.models.length })}`
          : customGroup
            ? rich(t("settings.agents.providers.customConfigured", { label: customGroup.label, models: customGroup.models.map((m) => m.name).join(", ") }), {
                mono: (c) => <span className="font-mono text-foreground/85">{c}</span>,
              })
            : t("settings.agents.providers.localDescription")
      }
      stackAside
      aside={
        <div className="flex items-center gap-1.5">
          {!serverless() && (
            <Button size="sm" variant="outline" className="phone:h-10 h-8 gap-1.5" disabled={detecting || busy} onClick={() => void detect()} data-provider-local-detect>
              {detecting ? <Loader2 className="size-3.5 animate-spin" /> : <RefreshCw className="size-3.5" />}
              {detecting ? t("settings.ai.local.detecting") : t("settings.ai.local.detect")}
            </Button>
          )}
          <Button
            size="sm"
            variant="ghost"
            className="phone:h-10 h-8 text-muted-foreground hover:text-foreground"
            onClick={() => {
              window.dispatchEvent(new CustomEvent(REVEAL_EVENT, { detail: "ai-endpoints" }));
              requestAnimationFrame(() => document.querySelector('[data-disclosure="ai-endpoints"]')?.scrollIntoView({ behavior: "smooth", block: "start" }));
            }}
            data-provider-custom
          >
            {t("settings.agents.providers.advancedEndpoints")}
          </Button>
        </div>
      }
    >
      <div className="flex flex-col gap-2.5" data-provider-local>
        <div className="flex flex-wrap gap-1.5">
          {LOCAL_SERVER_PRESETS.map((p) => {
            const active = normalizeChatCompletionsUrl(url) === p.chatUrl;
            return (
              <button
                key={p.id}
                type="button"
                onClick={() => setUrl(p.chatUrl)}
                className={cn(
                  "rounded-full border px-2.5 py-1 text-xs font-medium transition-colors",
                  active
                    ? "border-foreground/50 bg-foreground/10 text-foreground"
                    : "border-border/80 text-muted-foreground hover:border-foreground/30 hover:text-foreground",
                )}
              >
                {p.label}
              </button>
            );
          })}
        </div>
        <div className="flex flex-wrap gap-2">
          <Input
            aria-label={t("settings.ai.field.url")}
            spellCheck={false}
            placeholder={LOCAL_SERVER_PRESETS[0].chatUrl}
            className="phone:h-10 h-8.5 min-w-0 flex-1 font-mono text-[13px]"
            value={url}
            onChange={(e) => setUrl(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && url.trim() && void persistUrl(url)}
          />
          <Button size="sm" className="phone:h-10 h-8.5" disabled={busy || (!dirty && !!savedLocalUrl) || !url.trim()} onClick={() => void persistUrl(url)}>
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : null}
            {t("settings.common.save")}
          </Button>
          {saved.ai.localUrl && (
            <Button size="sm" variant="outline" className="phone:h-10 h-8.5" disabled={busy} onClick={() => void persistUrl("")}>
              {t("settings.common.remove")}
            </Button>
          )}
        </div>
        {noneFound && <p className="text-xs text-muted-foreground">{t("settings.ai.local.noneFound")}</p>}
      </div>
    </Block>
  );
}
