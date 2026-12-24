// Settings → AI → Agents: one card per agent you can talk to in Ask, Minimi first. Each card is that agent's
// own space: its name, its brain (Hermes, a ChatGPT/OpenRouter/custom model, or another ACP agent), its
// personality and its look. Everything saves as you change it. Below, Providers: the ChatGPT sign-in, the
// OpenRouter key and the custom endpoint that model brains run on.
//
// Hermes and other agents become the card's own entry in this device's `ai.agents` (the server does it, see
// Etude.setAgentBrain): the user never manages that list, and the command never syncs.
import { useEffect, useRef, useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { GroupLabel } from "@/components/settings-ui";
import { useI18n } from "@/lib/i18n";
import type { SettingsResponse } from "@/components/settings-model";
import { AI_KEYS_EVENT } from "@/lib/ai-settings-events";
import { agentApi } from "@/lib/agent";
import { serverless } from "@/lib/native";
import { profilesApi, useAgentProfiles } from "@/lib/agent-profiles";
import { REMOTE_AGENT_EVENT, remoteAgentNow, useRemoteAgent } from "@/lib/remote-agent";
import type { Hermes, Models } from "./agents/brain-model.ts";
import { RemoteAgentHostSection } from "./agents/remote-host.tsx";
export { useSavedText } from "./agents/run.ts";
import { AgentCard } from "./agents/agent-card.tsx";
import { NewAgentCard } from "./agents/new-agent-card.tsx";
import { ProvidersCard } from "./agents/providers.tsx";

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
