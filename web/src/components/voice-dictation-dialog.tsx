import { t } from "@/lib/i18n";
import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, Cpu, Globe, KeyRound, Loader2, Mic, RotateCw, Search, Server, Volume2, X } from "lucide-react";
import { toast } from "sonner";
import { useAiConsent } from "@/components/ai-consent";
import { saveApiKey } from "@/lib/native";
import { isNativeApp } from "@/lib/platform";
import {
  DEVICE_TTS_ID,
  fetchSttCatalog,
  fetchTtsCatalog,
  getSavedLocalSttModel,
  getSavedLocalSttUrl,
  isDirectSttModel,
  isLocalSttModel,
  RECOMMENDED_STT_IDS,
  RECOMMENDED_TTS_IDS,
  saveLocalSttModel,
  saveLocalSttUrl,
  sttProviderId,
  type SttCatalog,
  type SttKeys,
  type TtsCatalog,
} from "@/lib/voice-dictation";
import { cn } from "@/lib/utils";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import "./voice-dictation-dialog.css";

type SttTab = "local" | "direct" | "openrouter";

const DIRECT_PROVIDERS = [
  { id: "groq" as const, label: "Groq", env: "GROQ_API_KEY", host: "api.groq.com", placeholder: "gsk_…", hint: "Fast Whisper v3 Turbo (free tier)" },
  { id: "openai" as const, label: "OpenAI", env: "OPENAI_API_KEY", host: "api.openai.com", placeholder: "sk-…", hint: "GPT-4o Transcribe & Whisper" },
  { id: "gemini" as const, label: "Gemini", env: "GEMINI_API_KEY", host: "generativelanguage.googleapis.com", placeholder: "AIza…", hint: "Gemini 2.5 Flash audio" },
];

function tabOfModel(id: string | null, allowLocal: boolean): SttTab {
  if (allowLocal && isLocalSttModel(id)) return "local";
  if (isDirectSttModel(id)) return "direct";
  if (!allowLocal && (!id || isLocalSttModel(id))) return "direct";
  return "openrouter";
}

function directProviderOf(id: string | null): "groq" | "openai" | "gemini" {
  if (id?.startsWith("direct:openai/")) return "openai";
  if (id?.startsWith("direct:gemini/")) return "gemini";
  return "groq";
}

export function VoiceDictationDialog({
  purpose = "dictation",
  open,
  selectedModel,
  startOnPick,
  onSelectModel,
  onStart,
  onClose,
}: {
  open: boolean;
  purpose?: "dictation" | "lecture" | "existing";
  selectedModel: string | null;
  startOnPick: boolean;
  onSelectModel(id: string): void;
  onStart(modelId: string): void;
  onClose(): void;
}) {
  const presence = usePresence(open, EXIT_MS.modal);
  const consent = useAiConsent();
  const allowLocal = !isNativeApp();
  const [catalog, setCatalog] = useState<SttCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [tab, setTab] = useState<SttTab>(() => tabOfModel(selectedModel, allowLocal));
  const [draftModel, setDraftModel] = useState<string>(
    selectedModel && (allowLocal || !isLocalSttModel(selectedModel))
      ? selectedModel
      : allowLocal
        ? "local/voxtype"
        : RECOMMENDED_STT_IDS.find((id) => !isLocalSttModel(id)) || "direct:groq/whisper-large-v3-turbo",
  );
  const [filter, setFilter] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [localUrl, setLocalUrl] = useState<string>(() => getSavedLocalSttUrl());
  const [localModel, setLocalModel] = useState<string>(() => getSavedLocalSttModel());

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const cat = await fetchSttCatalog();
      setCatalog(cat);
      const pool = allowLocal ? cat.models : cat.models.filter((m) => !isLocalSttModel(m.id));
      setDraftModel((cur) => {
        if (cur && pool.some((m) => m.id === cur)) return cur;
        return pool[0]?.id || RECOMMENDED_STT_IDS.find((id) => allowLocal || !isLocalSttModel(id)) || "";
      });
    } finally {
      setLoading(false);
    }
  }, [allowLocal]);

  useEffect(() => {
    if (!open) return;
    setTab(tabOfModel(selectedModel, allowLocal));
    if (selectedModel && (allowLocal || !isLocalSttModel(selectedModel))) setDraftModel(selectedModel);
    setLocalUrl(getSavedLocalSttUrl());
    setLocalModel(getSavedLocalSttModel());
    setEditingKey(false);
    setKeyDraft("");
    void load();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, selectedModel, allowLocal, load, onClose]);

  const keys: SttKeys = catalog?.keys ?? {
    openrouter: !!catalog?.hasKey,
    openai: false,
    groq: false,
    gemini: false,
  };

  const localModels = useMemo(() => (catalog?.models ?? []).filter((m) => isLocalSttModel(m.id)), [catalog?.models]);
  const directModels = useMemo(() => (catalog?.models ?? []).filter((m) => isDirectSttModel(m.id)), [catalog?.models]);
  const openRouterModels = useMemo(
    () => (catalog?.models ?? []).filter((m) => !isLocalSttModel(m.id) && !isDirectSttModel(m.id)),
    [catalog?.models],
  );

  const switchTab = (next: SttTab) => {
    setTab(next);
    setEditingKey(false);
    setKeyDraft("");
    const pool = next === "local" ? localModels : next === "direct" ? directModels : openRouterModels;
    if (pool.length && !pool.some((m) => m.id === draftModel)) {
      setDraftModel(pool[0].id);
    }
  };

  const visibleOpenRouter = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return openRouterModels;
    return openRouterModels.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
  }, [openRouterModels, filter]);

  const activeDirectProvider = directProviderOf(draftModel);
  const directProviderMeta = DIRECT_PROVIDERS.find((p) => p.id === activeDirectProvider)!;

  const activeKeyEnv =
    tab === "openrouter" ? "OPENROUTER_API_KEY" : tab === "direct" ? directProviderMeta.env : null;
  const activeKeyHost =
    tab === "openrouter" ? "openrouter.ai" : tab === "direct" ? directProviderMeta.host : null;
  const activeKeyConnected =
    tab === "openrouter" ? keys.openrouter : tab === "direct" ? keys[activeDirectProvider] : true;
  const activeKeyPlaceholder =
    tab === "openrouter" ? "sk-or-v1-…" : directProviderMeta.placeholder;
  const activeKeyLabel =
    tab === "openrouter" ? "OpenRouter" : directProviderMeta.label;

  const saveKey = async () => {
    const v = keyDraft.trim();
    if (!v || !activeKeyEnv) return;
    setSavingKey(true);
    try {
      await saveApiKey(activeKeyEnv, v);
      toast.success(`${activeKeyLabel} API key saved`);
      setKeyDraft("");
      setEditingKey(false);
      await load();
    } catch (e) {
      toast.error("Couldn't save API key", { description: (e as Error).message });
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveKey = () => {
    if (!keyDraft.trim() || !activeKeyEnv) return;
    consent.confirm([activeKeyHost], () => void saveKey());
  };

  if (!presence.mounted || typeof document === "undefined") return null;

  const effectiveModel =
    (tab === "local"
      ? localModels.find((m) => m.id === draftModel)?.id ?? localModels[0]?.id
      : tab === "direct"
        ? directModels.find((m) => m.id === draftModel)?.id ?? directModels[0]?.id
        : openRouterModels.find((m) => m.id === draftModel)?.id ?? openRouterModels[0]?.id) || draftModel;

  const ready = tab === "local" ? !!effectiveModel : activeKeyConnected;

  const finishCommit = () => {
    if (effectiveModel === "local/custom") {
      saveLocalSttUrl(localUrl);
      saveLocalSttModel(localModel);
    }
    onSelectModel(effectiveModel);
    onClose();
    if (startOnPick) onStart(effectiveModel);
  };

  const commit = () => {
    const provider = sttProviderId(effectiveModel, localUrl);
    if (provider) consent.confirm([provider], finishCommit);
    else finishCommit();
  };

  return (
    <>
      {createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label={purpose === "dictation" ? "Voice dictation" : t("notes.lecture.model")}
      data-state={presence.state}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      data-voice-dialog
    >
      <div
        className="et-modal-scrim fixed inset-0 bg-black/60"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={onClose}
      />
      <div
        className="et-modal-box relative z-10 flex max-h-[82vh] w-full max-w-[440px] flex-col overflow-hidden rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] shadow-[var(--et-glass-shadow-lg)]"
        onClick={(e) => e.stopPropagation()}
        {...presence.props}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-3">
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-foreground">{purpose === "dictation" ? "Voice dictation" : t("notes.lecture.model")}</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">
              {purpose === "existing" ? t("notes.lecture.below") : purpose === "lecture" ? t("notes.lecture.select") : allowLocal ? "Choose local offline, direct API, or OpenRouter" : "Choose direct API or OpenRouter"}
            </p>
          </div>
          <button
            type="button"
            aria-label={purpose === "dictation" ? "Close voice dictation settings" : t("editor.common.close")}
            onClick={onClose}
            className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <X className="size-4" strokeWidth={2} />
          </button>
        </div>

        {/* Segmented provider tabs */}
        <div className="px-5 pb-3">
          <div data-voice-tabs className={cn("grid gap-1 rounded-[12px] bg-foreground/[0.05] p-1", allowLocal ? "grid-cols-3" : "grid-cols-2")}>
            {(
              [
                ...(allowLocal ? [{ id: "local" as const, label: "Local", Icon: Cpu }] : []),
                { id: "direct" as const, label: "Direct API", Icon: KeyRound },
                { id: "openrouter" as const, label: "OpenRouter", Icon: Globe },
              ]
            ).map(({ id, label, Icon }) => {
              const on = tab === id;
              return (
                <button
                  key={id}
                  type="button"
                  aria-pressed={on}
                  onClick={() => switchTab(id)}
                  className={cn(
                    "inline-flex h-8 items-center justify-center gap-1.5 rounded-[9px] text-[12.5px] font-medium transition-colors",
                    on ? "bg-foreground/[0.11] text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  <Icon className="size-3.5" strokeWidth={1.9} />
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3">
          {allowLocal && tab === "local" && (
            <div className="flex flex-col gap-1.5">
              {localModels.map((m) => {
                const on = m.id === effectiveModel;
                const isCustom = m.id === "local/custom";
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setDraftModel(m.id)}
                    className={cn(
                      "flex w-full items-center gap-3 rounded-[12px] px-3 py-2.5 text-left transition-colors",
                      on ? "bg-foreground/[0.08] text-foreground" : "hover:bg-foreground/[0.04]",
                    )}
                  >
                    <div className="grid size-8 shrink-0 place-items-center rounded-[9px] bg-foreground/[0.06] text-foreground/80">
                      {isCustom ? <Server className="size-4" /> : <Cpu className="size-4" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-[13.5px] font-medium text-foreground">{m.name}</div>
                      <div className="truncate text-[11.5px] text-muted-foreground">
                        {isCustom ? "whisper-server, speaches, mlx-audio (localhost)" : "Runs locally on this machine · free & offline"}
                      </div>
                    </div>
                    {on && <Check className="size-4 shrink-0 text-foreground" strokeWidth={2.2} />}
                  </button>
                );
              })}

              {effectiveModel === "local/custom" && (
                <div className="mt-2 flex flex-col gap-2 rounded-[14px] border border-[var(--et-tile-border)] bg-foreground/[0.025] p-3">
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-muted-foreground">Endpoint URL (localhost)</label>
                    <input
                      type="text"
                      value={localUrl}
                      onChange={(e) => setLocalUrl(e.target.value)}
                      placeholder="http://127.0.0.1:8000/v1/audio/transcriptions"
                      spellCheck={false}
                      className="h-9 w-full rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3 font-mono text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground/30"
                    />
                  </div>
                  <div>
                    <label className="mb-1 block text-[11.5px] font-medium text-muted-foreground">Model name</label>
                    <input
                      type="text"
                      value={localModel}
                      onChange={(e) => setLocalModel(e.target.value)}
                      placeholder="whisper-1"
                      spellCheck={false}
                      className="h-9 w-full rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3 font-mono text-[12px] text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground/30"
                    />
                  </div>
                </div>
              )}
            </div>
          )}

          {tab === "direct" && (
            <div className="flex flex-col gap-3">
              {/* Compact provider key status */}
              <div className="rounded-[14px] border border-[var(--et-tile-border)] bg-foreground/[0.025] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cn("size-2 shrink-0 rounded-full", activeKeyConnected ? "bg-emerald-400" : "bg-muted-foreground/45")} />
                    <span className="truncate text-[13px] font-medium text-foreground">
                      {activeKeyLabel} · {activeKeyConnected ? "Connected" : "API key needed"}
                    </span>
                  </div>
                  {activeKeyConnected && (
                    <button
                      type="button"
                      onClick={() => setEditingKey((v) => !v)}
                      className="shrink-0 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {editingKey ? "Cancel" : "Change"}
                    </button>
                  )}
                </div>
                {(!activeKeyConnected || editingKey) && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      type="password"
                      value={keyDraft}
                      onChange={(e) => setKeyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && keyDraft.trim()) void handleSaveKey();
                      }}
                      placeholder={`${activeKeyPlaceholder} (${activeKeyEnv})`}
                      aria-label={`${activeKeyLabel} API key`}
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      className="h-9 min-w-0 flex-1 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground/30"
                    />
                    <button
                      type="button"
                      disabled={!keyDraft.trim() || savingKey}
                      onClick={() => void handleSaveKey()}
                      className="h-9 shrink-0 rounded-[10px] bg-foreground px-3.5 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-40"
                    >
                      {savingKey ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                    </button>
                  </div>
                )}
              </div>

              <div className="flex flex-col gap-0.5">
                {directModels.map((m) => {
                  const on = m.id === effectiveModel;
                  const prov = directProviderOf(m.id);
                  const connected = keys[prov];
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => {
                        setDraftModel(m.id);
                        setEditingKey(false);
                        setKeyDraft("");
                      }}
                      className={cn(
                        "flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left transition-colors",
                        on ? "bg-foreground/[0.08] text-foreground" : "hover:bg-foreground/[0.04]",
                      )}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate text-[13.5px] font-medium text-foreground">{m.name}</div>
                        <div className="truncate font-mono text-[11px] text-muted-foreground">
                          {m.id.replace(/^direct:/, "")}
                        </div>
                      </div>
                      {connected && !on && <span className="size-1.5 shrink-0 rounded-full bg-emerald-400/80" title="Key connected" />}
                      {on && <Check className="size-4 shrink-0 text-foreground" strokeWidth={2.2} />}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {tab === "openrouter" && (
            <div className="flex flex-col gap-3">
              <div className="rounded-[14px] border border-[var(--et-tile-border)] bg-foreground/[0.025] p-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex min-w-0 items-center gap-2">
                    <span className={cn("size-2 shrink-0 rounded-full", keys.openrouter ? "bg-emerald-400" : "bg-muted-foreground/45")} />
                    <span className="truncate text-[13px] font-medium text-foreground">
                      OpenRouter · {keys.openrouter ? "Connected" : "API key needed"}
                    </span>
                  </div>
                  {keys.openrouter && (
                    <button
                      type="button"
                      onClick={() => setEditingKey((v) => !v)}
                      className="shrink-0 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                    >
                      {editingKey ? "Cancel" : "Change"}
                    </button>
                  )}
                </div>
                {(!keys.openrouter || editingKey) && (
                  <div className="mt-2.5 flex items-center gap-2">
                    <input
                      type="password"
                      value={keyDraft}
                      onChange={(e) => setKeyDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" && keyDraft.trim()) void handleSaveKey();
                      }}
                      placeholder="sk-or-v1-…"
                      aria-label="OpenRouter API key"
                      autoCapitalize="off"
                      autoCorrect="off"
                      spellCheck={false}
                      className="h-9 min-w-0 flex-1 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground/30"
                    />
                    <button
                      type="button"
                      disabled={!keyDraft.trim() || savingKey}
                      onClick={() => void handleSaveKey()}
                      className="h-9 shrink-0 rounded-[10px] bg-foreground px-3.5 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-40"
                    >
                      {savingKey ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                    </button>
                  </div>
                )}
              </div>

              <div>
                <div className="mb-2 flex items-center gap-2">
                  <div className="flex h-9 flex-1 items-center gap-2 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3">
                    <Search className="size-3.5 shrink-0 text-muted-foreground" />
                    <input
                      type="text"
                      value={filter}
                      onChange={(e) => setFilter(e.target.value)}
                      placeholder="Filter OpenRouter models…"
                      aria-label="Filter voice models"
                      className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
                    />
                  </div>
                  <button
                    type="button"
                    disabled={loading}
                    onClick={() => void load()}
                    aria-label="Refresh voice models"
                    className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-[var(--et-tile-border)] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40"
                  >
                    <RotateCw className={cn("size-3.5", loading && "animate-spin")} />
                  </button>
                </div>

                <div className="flex flex-col gap-0.5">
                  {visibleOpenRouter.map((m) => {
                    const on = m.id === effectiveModel;
                    return (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => setDraftModel(m.id)}
                        className={cn(
                          "flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left transition-colors",
                          on ? "bg-foreground/[0.08] text-foreground" : "hover:bg-foreground/[0.04]",
                        )}
                      >
                        <div className="min-w-0 flex-1">
                          <div className="truncate text-[13.5px] font-medium text-foreground">{m.name}</div>
                          <div className="truncate font-mono text-[11px] text-muted-foreground">{m.id}</div>
                        </div>
                        {on && <Check className="size-4 shrink-0 text-foreground" strokeWidth={2.2} />}
                      </button>
                    );
                  })}
                  {!loading && visibleOpenRouter.length === 0 && (
                    <p className="py-5 text-center text-[13px] text-muted-foreground">No matching voice models</p>
                  )}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--et-tile-border)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-full px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={commit}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-35"
          >
            <Mic className="size-3.5" strokeWidth={2.1} />
            <span>{!startOnPick ? t("notes.lecture.use") : purpose === "existing" ? t("notes.lecture.transcribe") : purpose === "lecture" ? t("notes.lecture.start") : "Start dictating"}</span>
          </button>
        </div>
      </div>
    </div>,
        document.body,
      )}
      {consent.dialog}
    </>
  );
}

export function ReadAloudDialog({
  open,
  selectedModel,
  selectedVoice,
  speakOnPick,
  onSave,
  onClose,
}: {
  open: boolean;
  selectedModel: string | null;
  selectedVoice: string | null;
  speakOnPick: boolean;
  onSave(modelId: string, voice: string | null): void;
  onClose(): void;
}) {
  const presence = usePresence(open, EXIT_MS.modal);
  const consent = useAiConsent();
  const [catalog, setCatalog] = useState<TtsCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const [draftModel, setDraftModel] = useState<string>(selectedModel || RECOMMENDED_TTS_IDS[0]);
  const [draftVoice, setDraftVoice] = useState<string | null>(selectedVoice);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCatalog(await fetchTtsCatalog());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setDraftModel(selectedModel || RECOMMENDED_TTS_IDS[0]);
    setDraftVoice(selectedVoice);
    void load();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) {
        e.preventDefault();
        onClose();
      }
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, selectedModel, selectedVoice, load, onClose]);

  const activeModelObj = useMemo(
    () => catalog?.models.find((m) => m.id === draftModel) ?? null,
    [catalog?.models, draftModel],
  );
  const voices = activeModelObj?.voices ?? [];
  const effectiveVoice =
    draftModel === DEVICE_TTS_ID
      ? null
      : voices.length
        ? draftVoice && voices.includes(draftVoice)
          ? draftVoice
          : voices[0]
        : draftVoice;

  const visibleModels = useMemo(() => {
    const list = catalog?.models ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
  }, [catalog?.models, filter]);

  const saveKey = async () => {
    const v = keyDraft.trim();
    if (!v) return;
    setSavingKey(true);
    try {
      await saveApiKey("OPENROUTER_API_KEY", v);
      toast.success("OpenRouter API key saved");
      setKeyDraft("");
      setEditingKey(false);
      setCatalog((cur) => (cur ? { ...cur, hasKey: true } : cur));
      void load();
    } catch (e) {
      toast.error("Couldn't save API key", { description: (e as Error).message });
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveKey = () => {
    if (!keyDraft.trim()) return;
    consent.confirm(["openrouter.ai"], () => void saveKey());
  };

  if (!presence.mounted || typeof document === "undefined") return null;

  const hasKey = !!catalog?.hasKey;
  const ready = draftModel === DEVICE_TTS_ID || hasKey;

  const finishSave = () => {
    onSave(draftModel, effectiveVoice);
    onClose();
  };

  const commit = () => {
    if (draftModel === DEVICE_TTS_ID) finishSave();
    else consent.confirm(["openrouter.ai"], finishSave);
  };

  return (
    <>
      {createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Read aloud"
      data-state={presence.state}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
      data-tts-dialog
    >
      <div
        className="et-modal-scrim fixed inset-0 bg-black/60"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={onClose}
      />
      <div
        className="et-modal-box relative z-10 flex max-h-[82vh] w-full max-w-[440px] flex-col overflow-hidden rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)] shadow-[var(--et-glass-shadow-lg)]"
        onClick={(e) => e.stopPropagation()}
        {...presence.props}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-3">
          <div>
            <h2 className="text-[16px] font-semibold tracking-[-0.02em] text-foreground">Read aloud</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">Built-in device voice or OpenRouter text-to-speech</p>
          </div>
          <button
            type="button"
            aria-label="Close read aloud settings"
            onClick={onClose}
            className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <X className="size-4" strokeWidth={2} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3">
          <div className="mb-3 rounded-[14px] border border-[var(--et-tile-border)] bg-foreground/[0.025] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <span className={cn("size-2 shrink-0 rounded-full", hasKey ? "bg-emerald-400" : "bg-muted-foreground/45")} />
                <span className="truncate text-[13px] font-medium text-foreground">
                  OpenRouter · {hasKey ? "Connected" : "API key needed for AI voices"}
                </span>
              </div>
              {hasKey && (
                <button
                  type="button"
                  onClick={() => setEditingKey((v) => !v)}
                  className="shrink-0 text-[12px] font-medium text-muted-foreground transition-colors hover:text-foreground"
                >
                  {editingKey ? "Cancel" : "Change"}
                </button>
              )}
            </div>
            {(!hasKey || editingKey) && (
              <div className="mt-2.5 flex items-center gap-2">
                <input
                  type="password"
                  value={keyDraft}
                  onChange={(e) => setKeyDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" && keyDraft.trim()) void handleSaveKey();
                  }}
                  placeholder="sk-or-v1-…"
                  aria-label="OpenRouter API key"
                  autoCapitalize="off"
                  autoCorrect="off"
                  spellCheck={false}
                  className="h-9 min-w-0 flex-1 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3 text-[13px] text-foreground outline-none placeholder:text-muted-foreground focus:border-foreground/30"
                />
                <button
                  type="button"
                  disabled={!keyDraft.trim() || savingKey}
                  onClick={() => void handleSaveKey()}
                  className="h-9 shrink-0 rounded-[10px] bg-foreground px-3.5 text-[12.5px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-40"
                >
                  {savingKey ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                </button>
              </div>
            )}
          </div>

          {voices.length > 0 && draftModel !== DEVICE_TTS_ID && (
            <div className="mb-3">
              <div className="mb-1.5 px-0.5 text-[12px] font-medium text-muted-foreground">Voice</div>
              <div className="flex flex-wrap gap-1.5">
                {voices.map((v) => {
                  const active = v === effectiveVoice;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => setDraftVoice(v)}
                      className={cn(
                        "h-7 rounded-full border px-2.5 text-[12px] font-medium transition-colors",
                        active
                          ? "border-transparent bg-foreground font-semibold text-background"
                          : "border-[var(--et-tile-border)] bg-foreground/[0.04] text-foreground/85 hover:bg-foreground/[0.08]",
                      )}
                    >
                      {v}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="mb-2 flex items-center gap-2">
            <div className="flex h-9 flex-1 items-center gap-2 rounded-[10px] border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3">
              <Search className="size-3.5 shrink-0 text-muted-foreground" />
              <input
                type="text"
                value={filter}
                onChange={(e) => setFilter(e.target.value)}
                placeholder="Filter speech models…"
                aria-label="Filter speech models"
                className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
              />
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              aria-label="Refresh speech models"
              className="grid size-9 shrink-0 place-items-center rounded-[10px] border border-[var(--et-tile-border)] text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground disabled:opacity-40"
            >
              <RotateCw className={cn("size-3.5", loading && "animate-spin")} />
            </button>
          </div>

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => setDraftModel(DEVICE_TTS_ID)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left transition-colors",
                draftModel === DEVICE_TTS_ID ? "bg-foreground/[0.08] text-foreground" : "hover:bg-foreground/[0.04]",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium text-foreground">Device voice (built-in)</div>
                <div className="truncate text-[11px] text-muted-foreground">Free, offline browser speech synthesis</div>
              </div>
              {draftModel === DEVICE_TTS_ID && <Check className="size-4 shrink-0 text-foreground" strokeWidth={2.2} />}
            </button>
            {visibleModels.map((m) => {
              const on = m.id === draftModel;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => {
                    setDraftModel(m.id);
                    setDraftVoice(m.voices[0] ?? null);
                  }}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-[11px] px-3 py-2 text-left transition-colors",
                    on ? "bg-foreground/[0.08] text-foreground" : "hover:bg-foreground/[0.04]",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium text-foreground">{m.name}</div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">{m.id}</div>
                  </div>
                  {on && <Check className="size-4 shrink-0 text-foreground" strokeWidth={2.2} />}
                </button>
              );
            })}
            {!loading && visibleModels.length === 0 && (
              <p className="py-5 text-center text-[13px] text-muted-foreground">No matching speech models</p>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center justify-end gap-2 border-t border-[var(--et-tile-border)] px-5 py-3">
          <button
            type="button"
            onClick={onClose}
            className="h-9 rounded-full px-4 text-[13px] font-medium text-muted-foreground transition-colors hover:bg-foreground/[0.06] hover:text-foreground"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!ready}
            onClick={commit}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-foreground px-4 text-[13px] font-semibold text-background transition-opacity hover:opacity-90 disabled:opacity-35"
          >
            <Volume2 className="size-3.5" strokeWidth={2.1} />
            <span>{speakOnPick ? "Read aloud" : "Use voice"}</span>
          </button>
        </div>
      </div>
    </div>,
        document.body,
      )}
      {consent.dialog}
    </>
  );
}
