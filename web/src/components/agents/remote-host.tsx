import { useEffect, useState } from "react";
import { CircleAlert, CircleCheck, Loader2, RotateCw, Server } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Block, Card, Field, GroupLabel } from "@/components/settings-ui";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { useAiConsent } from "@/components/ai-consent";
import { aiProviderId } from "@/components/settings-model";
import { profilesApi } from "@/lib/agent-profiles";
import { clearRemoteAgent, normalizeRemoteAgentUrl, probeRemoteAgent, saveRemoteAgent, useRemoteAgent } from "@/lib/remote-agent";
import { cn } from "@/lib/utils";

/** Connects a serverless mobile/web app's Ask panel to a user's remote Etude server while keeping decks, notes and Sync local. */
export function RemoteAgentHostSection({ onChanged }: { onChanged(): void }) {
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
