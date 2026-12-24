import { useEffect, useRef, useState } from "react";
import { CircleAlert, CircleCheck, ExternalLink, Loader2, LogOut, RefreshCw } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Block, Card, REVEAL_EVENT, rich } from "@/components/settings-ui";
import { useI18n } from "@/lib/i18n";
import { useChatGptSignIn } from "@/components/settings-chatgpt";
import { useAiConsent } from "@/components/ai-consent";
import { DIRECT_PROVIDERS, isLocalUrl, isOpenAiChat, LOCAL_SERVER_PRESETS, normalizeChatCompletionsUrl, type SettingsResponse } from "@/components/settings-model";
import { AI_KEYS_EVENT } from "@/lib/ai-settings-events";
import { api } from "@/lib/api";
import { chatGptSignInHere, saveApiKey, serverless } from "@/lib/native";
import { canShowPurchases, isNativeApp } from "@/lib/platform";
import { cn } from "@/lib/utils";
import type { Models } from "./brain-model.ts";

/** Where model brains run: ChatGPT sign-in, direct/router API keys, and local/custom servers. */
export function ProvidersCard({ saved, models, onChanged }: { saved: SettingsResponse; models: Models | null; onChanged(): void }) {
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
