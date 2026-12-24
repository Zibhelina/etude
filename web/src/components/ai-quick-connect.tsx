// 1–2 click Quick AI Connect: shared by the top of Settings → AI and the unconfigured Etudex / Ask stage.
import { useCallback, useEffect, useRef, useState } from "react";
import { CircleCheck, Loader2, LogOut, MessageSquare, Plus, Settings2, Sparkles } from "lucide-react";
import { toast } from "sonner";
import "./ai-quick-connect.css";
import { useAiConsent } from "@/components/ai-consent";
import { ApiKeyQuickCard, LocalAgentsQuickCard, LocalModelsQuickCard, StatusBadge } from "./ai-quick-connect-cards";
import { useLocalAgents } from "@/components/local-agents";
import { Logo } from "@/components/logo";
import { useChatGptSignIn } from "@/components/settings-chatgpt";
import { ACCOUNT_EVENT } from "@/components/settings-account";
import { Button } from "@/components/ui/button";
import { account, type AccountStatus } from "@/lib/account";
import { profilesApi, useDefaultProfile, type ProfileView } from "@/lib/agent-profiles";
import { AI_KEYS_EVENT } from "@/lib/ai-settings-events";
import { api } from "@/lib/api";
import { isPhone } from "@/lib/device";
import { fmtFixed, fmtNumber, useI18n } from "@/lib/i18n";
import { chatGptSignInHere, saveApiKey, serverless } from "@/lib/native";
import { isNativeApp } from "@/lib/platform";
import { navigate } from "@/lib/router";
import { STOREKIT_EVENT } from "@/lib/storekit";
import { type AiSettings, type SettingsResponse } from "@/components/settings-model";
import {
  buildQuickApiAiSettings,
  buildQuickChatGptAiSettings,
  buildQuickEtudeAiSettings,
  buildQuickLocalAiSettings,
  deriveApiQuickState,
  deriveChatGptQuickState,
  deriveEtudeQuickState,
  deriveLocalAgentItems,
  deriveLocalModelQuickState,
  formatQuickTestSummary,
  guessApiProviderFromKey,
  QUICK_API_PROVIDERS,
  type DetectedLocalAgentItem,
  type LocalServerProbe,
  type QuickApiProviderId,
  type QuickTestSummary,
} from "./ai-quick-connect-model";

export interface AiQuickConnectProps {
  variant: "settings" | "stage";
  ai?: AiSettings;
  saved?: SettingsResponse;
  localScan?: ReturnType<typeof useLocalAgents>;
  profile?: ProfileView;
  onChange?(ai: AiSettings): void;
  onApplied?(ai: AiSettings): void;
  onConnected(): void;
  onOpenSettings?(): void;
  onMakeCard?(): void;
  makeCardLoading?: boolean;
}

/** Switches an unavailable or external profile back to a model brain when connecting a model provider in 1 click. */
async function ensureModelBrain(profile: ProfileView, modelRef: string | null) {
  if (profile.brain.kind === "external" || (modelRef && profile.brain.model !== modelRef)) {
    try {
      await profilesApi.setBrain(profile.id, { kind: "model", model: modelRef });
    } catch {
      // Non-fatal: the provider is still saved and selectable in Ask.
    }
  }
}

export function AiQuickConnect({
  variant,
  ai: propAi,
  saved: propSaved,
  localScan: propScan,
  profile: propProfile,
  onChange,
  onApplied,
  onConnected,
  onOpenSettings,
  onMakeCard,
  makeCardLoading,
}: AiQuickConnectProps) {
  const { t } = useI18n();
  const defaultProfile = useDefaultProfile();
  const targetProfile = propProfile ?? defaultProfile;
  const ownScan = useLocalAgents(!!propScan);
  const scan = propScan ?? ownScan;
  const consent = useAiConsent();

  // Stage mode loads Settings once on its own so it knows current keys, defaults, and localUrl.
  const [loadedSettings, setLoadedSettings] = useState<SettingsResponse | null>(null);
  useEffect(() => {
    if (propSaved) return;
    let alive = true;
    void api.settings().then((s) => { if (alive) setLoadedSettings(s); }, () => {});
    return () => { alive = false; };
  }, [propSaved]);

  const saved = propSaved ?? loadedSettings;
  // Reflect persisted server settings so unsaved draft edits never masquerade as connected state.
  const currentAi: AiSettings = saved?.ai ??
    propAi ?? {
      decision: null,
      feedback: null,
      vision: null,
      autoFeedback: "wrong-or-partial",
      language: "English",
    };

  // Account status for Etude AI card.
  const [acct, setAcct] = useState<AccountStatus | null>(null);
  const loadAcct = useCallback(() => {
    void account.status().then((s) => setAcct(s)).catch(() => setAcct(null));
  }, []);
  useEffect(() => {
    loadAcct();
    window.addEventListener(ACCOUNT_EVENT, loadAcct);
    window.addEventListener(STOREKIT_EVENT, loadAcct);
    return () => {
      window.removeEventListener(ACCOUNT_EVENT, loadAcct);
      window.removeEventListener(STOREKIT_EVENT, loadAcct);
    };
  }, [loadAcct]);

  // Key status mirror for Direct API Key card.
  const [keyStatus, setKeyStatus] = useState<Record<string, boolean>>(() => ({ ...(saved?.keyStatus ?? {}) }));
  useEffect(() => {
    if (saved?.keyStatus) setKeyStatus((prev) => ({ ...prev, ...saved.keyStatus }));
  }, [saved?.keyStatus]);
  useEffect(() => {
    const onKeys = (e: Event) => {
      const detail = (e as CustomEvent<{ name: string; set: boolean }>).detail;
      if (detail?.name) setKeyStatus((prev) => ({ ...prev, [detail.name]: detail.set }));
    };
    window.addEventListener(AI_KEYS_EVENT, onKeys);
    return () => window.removeEventListener(AI_KEYS_EVENT, onKeys);
  }, []);

  // Local models (Ollama / LM Studio) probe on non-native desktop.
  const hideLocalModels = isNativeApp();
  const [localServers, setLocalServers] = useState<LocalServerProbe[] | null>(null);
  useEffect(() => {
    if (hideLocalModels || serverless() || isPhone()) return;
    let alive = true;
    void api.detectLocalAi().then((res) => { if (alive) setLocalServers(res.servers); }).catch(() => {});
    return () => { alive = false; };
  }, [hideLocalModels]);

  // ChatGPT OAuth hook (only shown where supported).
  const showChatGpt = chatGptSignInHere();
  const chatgpt = useChatGptSignIn();
  const chatgptState = deriveChatGptQuickState(chatgpt.status);
  const chatgptSignInInitiated = useRef(false);
  const chatgptWasSignedIn = useRef<boolean | null>(null);

  // Always build Quick Connect patches from authoritative saved.ai (never dirty draft.ai).
  const resolveFreshSettings = useCallback(async (): Promise<{ baseAi: AiSettings; defaultsAi?: AiSettings } | null> => {
    const latest =
      saved ??
      (await api
        .settings()
        .then((s) => {
          setLoadedSettings(s);
          return s;
        })
        .catch(() => null));
    if (!latest) return null;
    return { baseAi: latest.ai, defaultsAi: latest.defaults?.ai };
  }, [saved]);

  // Atomically sync committed Quick Connect AI state to Settings (both saved & draft) without dirtying the form.
  const commitQuickAi = useCallback(
    (appliedAi: AiSettings) => {
      setLoadedSettings((prev) => (prev ? { ...prev, ai: appliedAi } : prev));
      if (onApplied) onApplied(appliedAi);
      else if (variant !== "settings") onChange?.(appliedAi);
      window.dispatchEvent(
        new CustomEvent("etude:ai-settings-changed", {
          detail: { ai: appliedAi, localUrl: appliedAi.localUrl ?? "" },
        }),
      );
    },
    [onApplied, onChange, variant],
  );

  const activateChatGpt = useCallback(async (): Promise<boolean> => {
    const fresh = await resolveFreshSettings();
    if (!fresh) {
      toast.error(t("settings.common.couldNotSave"));
      return false;
    }
    const nextAi = buildQuickChatGptAiSettings(fresh.baseAi);
    const persisted = await api.saveSettings({ ai: nextAi });
    const appliedAi = persisted?.ai ?? nextAi;
    await ensureModelBrain(targetProfile, null);
    commitQuickAi(appliedAi);
    onConnected();
    return true;
  }, [resolveFreshSettings, targetProfile, commitQuickAi, onConnected, t]);

  useEffect(() => {
    if (!showChatGpt || !chatgpt.status) return;
    const now = chatgptState.planEnabled;
    if (chatgptWasSignedIn.current !== null && !chatgptWasSignedIn.current && now) {
      if (chatgptSignInInitiated.current || currentAi.assistantEnabled === false) {
        chatgptSignInInitiated.current = false;
        void activateChatGpt();
      } else {
        onConnected();
      }
    }
    chatgptWasSignedIn.current = now;
  }, [showChatGpt, chatgpt.status, chatgptState.planEnabled, currentAi.assistantEnabled, activateChatGpt, onConnected]);

  // Derived states for all 5 options.
  const activeLocalVia =
    targetProfile.available && targetProfile.brain.kind === "external" ? targetProfile.setup?.via ?? null : null;
  const localAgents = deriveLocalAgentItems(
    scan.result,
    activeLocalVia,
    (saved?.ai.assistantEnabled ?? currentAi.assistantEnabled) !== false,
  );
  const etudeState = deriveEtudeQuickState(acct, currentAi);
  const apiState = deriveApiQuickState(keyStatus);
  const localModelState = deriveLocalModelQuickState(currentAi, localServers);

  // Per-card UI state.
  const [busyLocalAgent, setBusyLocalAgent] = useState<string | null>(null);
  const [busyEtude, setBusyEtude] = useState(false);
  const [busyChatGptActivate, setBusyChatGptActivate] = useState(false);
  const [apiOpen, setApiOpen] = useState(false);
  const [apiProvider, setApiProvider] = useState<QuickApiProviderId>(() => apiState.firstConnected ?? "anthropic");
  const [apiKeyValue, setApiKeyValue] = useState("");
  const [apiBusy, setApiBusy] = useState(false);
  const [apiFeedback, setApiFeedback] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const [localOpen, setLocalOpen] = useState(false);
  const [localPreset, setLocalPreset] = useState<"ollama" | "lmstudio">(localModelState.activePresetId);
  const [localUrl, setLocalUrl] = useState(localModelState.url);
  const [localBusy, setLocalBusy] = useState(false);
  const [localFeedback, setLocalFeedback] = useState<{ tone: "ok" | "error" | "info"; text: string } | null>(null);

  useEffect(() => {
    setLocalPreset(localModelState.activePresetId);
    setLocalUrl(localModelState.url);
  }, [localModelState.activePresetId, localModelState.url]);

  const selectedApiSpec = QUICK_API_PROVIDERS.find((p) => p.id === apiProvider) ?? QUICK_API_PROVIDERS[0];

  const connectLocalAgent = (item: DetectedLocalAgentItem) => {
    consent.confirm([item.consentProvider], async () => {
      setBusyLocalAgent(item.id);
      try {
        await profilesApi.connectLocal(targetProfile.id, item.id);
        toast.success(t("settings.ai.quick.toast.connected", { name: item.label }));
        onConnected();
      } catch {
        toast.error(t("localAgents.failed"));
        scan.recheck();
      } finally {
        setBusyLocalAgent(null);
      }
    });
  };

  const copyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      toast.success(t("settings.common.copied"));
    } catch {
      toast.error(t("settings.common.copyFailed"));
    }
  };

  const handleEtudeAction = async () => {
    if (!etudeState.signedIn) {
      if (variant === "settings") window.location.hash = "#account";
      else navigate("/settings#account");
      return;
    }
    consent.confirm(["etude-cloud"], async () => {
      setBusyEtude(true);
      try {
        const fresh = await resolveFreshSettings();
        if (!fresh) {
          toast.error(t("settings.common.couldNotSave"));
          return;
        }
        const nextAi = buildQuickEtudeAiSettings(fresh.defaultsAi, fresh.baseAi);
        const persisted = await api.saveSettings({ ai: nextAi });
        const appliedAi = persisted?.ai ?? nextAi;
        await ensureModelBrain(targetProfile, null);
        commitQuickAi(appliedAi);
        toast.success(t("settings.ai.quick.toast.connected", { name: t("settings.ai.preset.etudeLabel") }));
        onConnected();
      } catch (e) {
        toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
      } finally {
        setBusyEtude(false);
      }
    });
  };

  const handleChatGptAction = () => {
    if (chatgptState.planEnabled) {
      consent.confirm(["chatgpt"], async () => {
        setBusyChatGptActivate(true);
        try {
          const ok = await activateChatGpt();
          if (ok) toast.success(t("settings.ai.quick.toast.connected", { name: "ChatGPT" }));
        } catch (e) {
          toast.error(t("settings.common.couldNotSave"), { description: (e as Error).message });
        } finally {
          setBusyChatGptActivate(false);
        }
      });
      return;
    }
    consent.confirm(["chatgpt"], () => {
      chatgptSignInInitiated.current = true;
      void chatgpt.start();
    });
  };

  const handleApiInput = (val: string) => {
    setApiKeyValue(val);
    setApiFeedback(null);
    const guessed = guessApiProviderFromKey(val);
    if (guessed && guessed !== apiProvider) setApiProvider(guessed);
  };

  const handleSaveAndTestKey = () => {
    const trimmed = apiKeyValue.trim();
    if (!trimmed) return;
    const spec = selectedApiSpec;
    consent.confirm([spec.host], async () => {
      setApiBusy(true);
      setApiFeedback(null);
      try {
        const fresh = await resolveFreshSettings();
        if (!fresh) {
          const msg = t("settings.common.couldNotSave");
          setApiFeedback({ tone: "error", text: msg });
          toast.error(msg);
          return;
        }
        const nextAi = buildQuickApiAiSettings(spec.id, fresh.defaultsAi, fresh.baseAi);
        const candidateModel =
          nextAi.feedback && "model" in nextAi.feedback && typeof nextAi.feedback.model === "string"
            ? nextAi.feedback.model
            : undefined;

        // Dry-run test the candidate key BEFORE persisting .env, settings, or profile brain.
        let summary: QuickTestSummary;
        try {
          summary = formatQuickTestSummary(
            await api.testAi({
              provider: spec.id,
              apiKey: trimmed,
              ...(candidateModel ? { model: candidateModel } : {}),
            }),
          );
        } catch (testErr) {
          setApiFeedback({ tone: "error", text: (testErr as Error).message || t("settings.ai.quick.api.testFailed") });
          return;
        }
        if (!summary.ok) {
          setApiFeedback({ tone: "error", text: summary.error ?? t("settings.ai.quick.api.testFailed") });
          return;
        }

        const hadKey = !!keyStatus[spec.env];
        await saveApiKey(spec.env, trimmed);
        let appliedAi: AiSettings;
        try {
          const persisted = await api.saveSettings({ ai: nextAi });
          appliedAi = persisted?.ai ?? nextAi;
        } catch (saveErr) {
          if (!hadKey) await saveApiKey(spec.env, "").catch(() => {});
          throw saveErr;
        }
        setKeyStatus((prev) => ({ ...prev, [spec.env]: true }));
        setApiKeyValue("");
        window.dispatchEvent(new CustomEvent(AI_KEYS_EVENT, { detail: { name: spec.env, set: true } }));

        await ensureModelBrain(targetProfile, spec.defaultModelRef);
        commitQuickAi(appliedAi);

        const seconds = summary.ms != null ? fmtFixed(summary.ms / 1000, summary.ms < 10_000 ? 1 : 0) : null;
        setApiFeedback({
          tone: "ok",
          text: summary.model && seconds
            ? t("settings.ai.quick.api.testOkMeta", { model: summary.model, seconds })
            : t("settings.ai.quick.api.testOk"),
        });
        toast.success(t("settings.ai.quick.toast.connected", { name: spec.label }));
        onConnected();
      } catch (e) {
        setApiFeedback({ tone: "error", text: (e as Error).message });
        toast.error(t("settings.ai.keys.saveFailed"), { description: (e as Error).message });
      } finally {
        setApiBusy(false);
      }
    });
  };

  const handleRemoveApiKey = async () => {
    const spec = selectedApiSpec;
    setApiBusy(true);
    setApiFeedback(null);
    try {
      await saveApiKey(spec.env, "");
      setKeyStatus((prev) => ({ ...prev, [spec.env]: false }));
      window.dispatchEvent(new CustomEvent(AI_KEYS_EVENT, { detail: { name: spec.env, set: false } }));
      toast.success(t("settings.agents.providers.keyRemoved", { provider: spec.label }));
    } catch (e) {
      toast.error(t("settings.ai.keys.saveFailed"), { description: (e as Error).message });
    } finally {
      setApiBusy(false);
    }
  };

  const checkAndConnectLocal = async (targetUrl?: string, presetOverride?: "ollama" | "lmstudio") => {
    const probeUrl = (targetUrl ?? localUrl).trim();
    if (!probeUrl) return;
    setLocalBusy(true);
    setLocalFeedback(null);
    try {
      const res = await api.detectLocalAi(probeUrl);
      const hit = res.servers.find((s) => s.reachable);
      if (hit) {
        setLocalServers((prev) => [hit, ...(prev ?? []).filter((s) => s.chatUrl !== hit.chatUrl)]);
        const fresh = await resolveFreshSettings();
        if (!fresh) {
          const msg = t("settings.common.couldNotSave");
          setLocalFeedback({ tone: "error", text: msg });
          toast.error(msg);
          return;
        }
        const nextAi = buildQuickLocalAiSettings(hit.chatUrl, hit.models[0], fresh.baseAi);
        const persisted = await api.saveSettings({ ai: nextAi });
        const appliedAi = persisted?.ai ?? nextAi;
        await ensureModelBrain(targetProfile, hit.models[0] ? `local:${hit.models[0]}` : null);
        commitQuickAi(appliedAi);
        const label = presetOverride === "lmstudio" || localPreset === "lmstudio" ? "LM Studio" : "Ollama";
        setLocalFeedback({
          tone: "ok",
          text: hit.models.length > 0
            ? t("settings.ai.quick.local.connectedModels", { server: label, count: hit.models.length, n: fmtNumber(hit.models.length) })
            : t("settings.ai.quick.local.connectedNoModels", { server: label }),
        });
        toast.success(t("settings.ai.quick.toast.connected", { name: label }));
        onConnected();
      } else {
        setLocalFeedback({ tone: "info", text: t("settings.ai.quick.local.notRunning", { url: probeUrl }) });
      }
    } catch (e) {
      setLocalFeedback({ tone: "error", text: (e as Error).message });
    } finally {
      setLocalBusy(false);
    }
  };

  const showLocalAgentsCard = localAgents.length > 0 || (variant === "settings" && !!scan.result?.available);
  const chatgptNeedsActivate =
    currentAi.assistantEnabled === false ||
    targetProfile?.brain.kind === "external" ||
    currentAi.feedback?.kind !== "chatgpt";
  const etudeActive = etudeState.active && targetProfile?.brain.kind !== "external";

  const grid = (
    <div className="qc-grid">
      {showLocalAgentsCard && (
        <LocalAgentsQuickCard
          agents={localAgents}
          checking={scan.checking}
          busyId={busyLocalAgent}
          onRecheck={scan.recheck}
          onConnect={connectLocalAgent}
          onCopy={(cmd) => void copyCommand(cmd)}
        />
      )}

      <div className="qc-card" data-quick-card="etude">
        <div className="qc-card-top">
          <div className="qc-card-id">
            <span className="qc-icon" aria-hidden="true">
              <Sparkles strokeWidth={1.75} />
            </span>
            <div className="qc-card-title">{t("settings.ai.preset.etudeLabel")}</div>
          </div>
          <StatusBadge status={etudeState.status} />
        </div>
        <p className="qc-card-desc">
          {etudeState.signedIn && etudeState.email
            ? etudeState.creditsRemaining != null
              ? t("settings.ai.quick.etude.signedInCredits", { email: etudeState.email, credits: fmtNumber(etudeState.creditsRemaining) })
              : t("settings.ai.quick.etude.signedInEmail", { email: etudeState.email })
            : t("settings.ai.quick.etude.description")}
        </p>
        <div className="qc-card-actions">
          {etudeActive ? (
            <span role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
              <CircleCheck className="size-3.5" />
              {t("settings.ai.quick.etude.active")}
            </span>
          ) : (
            <Button
              type="button"
              size="sm"
              variant={etudeState.signedIn ? "default" : "outline"}
              className="h-8 text-xs"
              disabled={busyEtude}
              onClick={() => void handleEtudeAction()}
              data-quick-action="etude"
            >
              {busyEtude ? <Loader2 className="size-3.5 animate-spin" /> : null}
              {etudeState.signedIn ? t("settings.ai.quick.etude.activate") : t("settings.ai.quick.etude.signIn")}
            </Button>
          )}
        </div>
      </div>

      {showChatGpt && (
        <div className="qc-card" data-quick-card="chatgpt">
          <div className="qc-card-top">
            <div className="qc-card-id">
              <span className="qc-icon" aria-hidden="true">
                <MessageSquare strokeWidth={1.75} />
              </span>
              <div className="qc-card-title">ChatGPT</div>
            </div>
            <StatusBadge status={chatgptState.status} />
          </div>
          <p className="qc-card-desc">
            {chatgptState.signedIn && chatgptState.email
              ? chatgptState.email
              : chatgptState.needsReauth
                ? t("settings.agents.providers.chatgptExpired")
                : t("settings.ai.quick.chatgpt.description")}
          </p>
          {chatgptState.signedIn && !chatgptState.planEnabled && (
            <p className="text-xs leading-relaxed text-warning">{t("settings.ai.chatgpt.planPermissionMissing")}</p>
          )}
          {chatgpt.waitingUrl && <p className="text-xs text-muted-foreground">{t("settings.agents.providers.chatgptWaiting")}</p>}
          {chatgpt.failure && <p className="text-xs text-destructive">{chatgpt.failure}</p>}
          {chatgpt.remote && <p className="text-xs text-muted-foreground">{chatgpt.remote.message}</p>}
          <div className="qc-card-actions">
            {chatgptState.planEnabled ? (
              chatgptNeedsActivate ? (
                <Button type="button" size="sm" className="h-8 text-xs" disabled={busyChatGptActivate} onClick={handleChatGptAction} data-quick-action="chatgpt">
                  {busyChatGptActivate ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {t("settings.ai.quick.chatgpt.usePlan")}
                </Button>
              ) : (
                <span role="status" className="inline-flex items-center gap-1.5 text-xs font-medium text-success">
                  <CircleCheck className="size-3.5" />
                  {t("settings.ai.quick.badge.connected")}
                </span>
              )
            ) : (
              <>
                <Button type="button" size="sm" variant="outline" className="h-8 gap-1.5 text-xs" disabled={chatgpt.busy !== null} onClick={handleChatGptAction} data-quick-action="chatgpt">
                  {chatgpt.busy === "login" || chatgpt.waitingUrl ? <Loader2 className="size-3.5 animate-spin" /> : null}
                  {chatgpt.waitingUrl ? t("settings.ai.chatgpt.reopenSignIn") : chatgptState.needsReauth ? t("settings.agents.providers.signInAgain") : t("settings.ai.quick.chatgpt.signIn")}
                </Button>
                {chatgpt.waitingUrl && (
                  <Button type="button" size="sm" variant="ghost" className="h-8 text-xs" disabled={chatgpt.busy !== null} onClick={() => void chatgpt.cancel()}>
                    {t("settings.common.cancel")}
                  </Button>
                )}
              </>
            )}
            {chatgptState.signedIn && (
              <Button type="button" size="sm" variant="ghost" className="ml-auto h-8 gap-1 px-2 text-xs text-muted-foreground" disabled={chatgpt.busy !== null} onClick={() => void chatgpt.signOut()} data-quick-action="chatgpt-signout">
                {chatgpt.busy === "logout" ? <Loader2 className="size-3.5 animate-spin" /> : <LogOut className="size-3.5" />}
                {t("settings.ai.chatgpt.signOut")}
              </Button>
            )}
          </div>
        </div>
      )}

      <ApiKeyQuickCard
        state={apiState}
        keyStatus={keyStatus}
        open={apiOpen}
        provider={apiProvider}
        selectedSpec={selectedApiSpec}
        value={apiKeyValue}
        busy={apiBusy}
        feedback={apiFeedback}
        onToggle={() => { setApiOpen((o) => !o); setApiFeedback(null); }}
        onSelectProvider={(id) => { setApiProvider(id); setApiFeedback(null); }}
        onChangeValue={handleApiInput}
        onSaveAndTest={handleSaveAndTestKey}
        onRemove={() => void handleRemoveApiKey()}
      />

      {!hideLocalModels && (
        <LocalModelsQuickCard
          state={localModelState}
          open={localOpen}
          preset={localPreset}
          url={localUrl}
          busy={localBusy}
          feedback={localFeedback}
          onToggle={() => { setLocalOpen((o) => !o); setLocalFeedback(null); }}
          onPickPreset={(id, chatUrl) => {
            setLocalPreset(id);
            setLocalUrl(chatUrl);
            setLocalFeedback(null);
            if (!serverless()) void checkAndConnectLocal(chatUrl, id);
          }}
          onChangeUrl={(val) => { setLocalUrl(val); setLocalFeedback(null); }}
          onCheckConnect={(target) => void checkAndConnectLocal(target)}
        />
      )}
    </div>
  );

  if (variant === "stage") {
    return (
      <section data-quick-connect="stage" className="qc-stage" aria-label={t("settings.ai.quick.stageTitle")}>
        <div className="qc-stage-head">
          <Logo className="size-10" />
          <h2 className="qc-stage-title">{t("settings.ai.quick.stageTitle")}</h2>
          <p className="qc-stage-sub">{t("settings.ai.quick.stageSubtitle")}</p>
        </div>
        {grid}
        {(onOpenSettings || onMakeCard) && (
          <div className="qc-stage-foot">
            {onOpenSettings && (
              <button type="button" className="qc-stage-link" onClick={onOpenSettings}>
                <Settings2 className="size-3.5" aria-hidden="true" />
                {t("settings.ai.quick.stageOpenSettings")}
              </button>
            )}
            {onMakeCard && (
              <button type="button" className="qc-stage-link" disabled={makeCardLoading} onClick={onMakeCard}>
                <Plus className="size-3.5" aria-hidden="true" />
                {t("wave1.makeCard")}
              </button>
            )}
          </div>
        )}
        {consent.dialog}
      </section>
    );
  }

  return (
    <section data-quick-connect="settings" aria-label={t("settings.ai.quick.title")}>
      <div className="qc-settings-head">
        <h3 data-settings-title className="qc-settings-title">{t("settings.ai.quick.title")}</h3>
      </div>
      <p className="qc-settings-sub">{t("settings.ai.quick.subtitle")}</p>
      {grid}
      {consent.dialog}
    </section>
  );
}
