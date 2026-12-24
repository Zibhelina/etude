import { useEffect, useState } from "react";
import { Check, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { useAiConsent } from "@/components/ai-consent";
import { Button } from "@/components/ui/button";
import { agentApi } from "@/lib/agent";
import { profilesApi, useDefaultProfile, type ProfileView } from "@/lib/agent-profiles";
import { isPhone } from "@/lib/device";
import { t as translate, useI18n } from "@/lib/i18n";
import { serverless } from "@/lib/native";
import { isNativeApp } from "@/lib/platform";
import { ACP_PRESETS, type LocalAgentDiscovery, type LocalPresetId } from "../../../src/core/acp-agents.ts";

/** The setup block and advanced harness editor share one scan, including manual rechecks. */
export function useLocalAgents(disabled = false) {
  const [result, setResult] = useState<LocalAgentDiscovery | null>(null);
  const [revision, setRevision] = useState(0);
  const [checking, setChecking] = useState(false);
  useEffect(() => {
    if (disabled || serverless() || isNativeApp() || isPhone()) return;
    const ctl = new AbortController();
    setChecking(true);
    void agentApi.hermes(ctl.signal).then((data) => {
      if (!ctl.signal.aborted) setResult(data);
    }, () => {
      if (!ctl.signal.aborted && revision) toast.error(translate("localAgents.scanFailed"));
    }).finally(() => {
      if (!ctl.signal.aborted) setChecking(false);
    });
    return () => ctl.abort();
  }, [disabled, revision]);
  return { result, checking, recheck: () => setRevision((n) => n + 1) };
}

export function LaunchpadAgents({ profile, onConnected }: { profile: ProfileView; onConnected(): void }) {
  const scan = useLocalAgents();
  return <LocalAgents scan={scan} profile={profile} onConnected={onConnected} />;
}

export function LocalAgents({ scan, profile, enabled, onConnected }: {
  scan: ReturnType<typeof useLocalAgents>;
  profile?: ProfileView;
  enabled?: boolean;
  onConnected(): void;
}) {
  const { t } = useI18n();
  const def = useDefaultProfile();
  const consent = useAiConsent();
  const [busy, setBusy] = useState(false);
  const { result, checking, recheck } = scan;
  const launchpad = !!profile;
  const rows = result?.detected?.filter((d) => d.ready || d.baseInstalled) ?? [];
  if (!result?.available || !result.detected || (launchpad && !rows.length)) return null;
  const active = enabled && def.available && def.brain.kind === "external" ? def.setup?.via : null;
  const connect = (id: LocalPresetId) => {
    const providers = { claude: "anthropic", codex: "chatgpt", antigravity: "gemini", gemini: "gemini", hermes: null };
    consent.confirm([providers[id]], async () => {
      setBusy(true);
      try {
        await profilesApi.connectLocal((profile ?? def).id, id);
        onConnected();
      } catch {
        toast.error(t("localAgents.failed"));
        recheck();
      } finally {
        setBusy(false);
      }
    });
  };
  const copy = async (command: string) => {
    try {
      await navigator.clipboard.writeText(command);
      toast.success(t("settings.common.copied"));
    } catch {
      toast.error(t("settings.common.copyFailed"));
    }
  };
  return (
    <section data-local-agents={launchpad ? "launchpad" : "settings"} className={launchpad ? "mt-3 w-full max-w-[32rem] border-t border-[var(--et-hairline)] pt-4 text-left" : "rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] px-5 py-3"}>
      <div className="flex items-center justify-between gap-2">
        <h3 className="text-[15px] font-semibold tracking-tight">{launchpad ? t("localAgents.found") : t("localAgents.title")}</h3>
        {(!launchpad || rows.some((d) => d.needs)) && (
          <Button type="button" variant="ghost" size="sm" className="-mr-2 px-2 text-xs text-muted-foreground" disabled={busy || checking} onClick={recheck}>
            <RefreshCw className="size-3.5" /> {t("localAgents.recheck")}
          </Button>
        )}
      </div>
      {!launchpad && <p className="mt-1 mb-3 text-pretty text-[13px] leading-5 text-muted-foreground">{t("localAgents.description")}</p>}
      {!rows.length && <p className="text-sm text-muted-foreground">{t("localAgents.missing")}</p>}
      <ul className="divide-y divide-[var(--et-hairline)]">
        {rows.map(({ id, ready, needs }) => {
          const name = ACP_PRESETS.find((p) => p.id === id)?.label ?? id;
          return (
            <li key={id} data-local-agent={id} className="flex items-center justify-between gap-3 py-2.5">
              <div className="min-w-0 flex-1">
                <div className="text-sm font-medium">{name}</div>
                {ready && launchpad && <p className="text-[13px] leading-5 text-muted-foreground">{t("localAgents.hint")}</p>}
                {needs && <>
                  <p className="text-xs text-muted-foreground">{t("localAgents.adapter")}</p>
                  <code className="mt-1 block overflow-x-auto font-mono text-xs whitespace-nowrap select-all">{needs}</code>
                </>}
              </div>
              {needs ? (
                <Button type="button" size="sm" variant="outline" onClick={() => void copy(needs)}>{t("settings.common.copy")}</Button>
              ) : ready && (active === id ? (
                <span role="status" className="inline-flex items-center gap-1 text-[13px] font-medium"><Check className="size-4" />{t("localAgents.connected")}</span>
              ) : (
                <Button type="button" variant="outline" size="sm" className="text-[13px]" aria-label={`${t("localAgents.connect")} · ${name}`} disabled={busy || checking} onClick={() => connect(id)}>{t("localAgents.connect")}</Button>
              ))}
            </li>
          );
        })}
      </ul>
      {consent.dialog}
    </section>
  );
}
