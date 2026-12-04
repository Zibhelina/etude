import { useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { Check, KeyRound, Loader2, Mic, RotateCw, Search, Volume2, X } from "lucide-react";
import { toast } from "sonner";
import { saveApiKey } from "@/lib/native";
import {
  DEVICE_TTS_ID,
  fetchSttCatalog,
  fetchTtsCatalog,
  isLocalSttModel,
  RECOMMENDED_STT_IDS,
  RECOMMENDED_TTS_IDS,
  type SttCatalog,
  type TtsCatalog,
} from "@/lib/voice-dictation";
import { cn } from "@/lib/utils";

export function VoiceDictationDialog({
  open,
  selectedModel,
  startOnPick,
  onSelectModel,
  onStart,
  onClose,
}: {
  open: boolean;
  selectedModel: string | null;
  startOnPick: boolean;
  onSelectModel(id: string): void;
  onStart(modelId: string): void;
  onClose(): void;
}) {
  const [catalog, setCatalog] = useState<SttCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [savingKey, setSavingKey] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      setCatalog(await fetchSttCatalog());
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    void load();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, load, onClose]);

  const effectiveModel = selectedModel || catalog?.models[0]?.id || RECOMMENDED_STT_IDS[0];

  const visibleModels = useMemo(() => {
    const list = catalog?.models ?? [];
    const q = filter.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
  }, [catalog?.models, filter]);

  const handleSaveKey = async () => {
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

  if (!open || typeof document === "undefined") return null;

  const hasKey = !!catalog?.hasKey;
  const ready = isLocalSttModel(effectiveModel) || hasKey;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Voice dictation"
      data-voice-dialog
    >
      <div className="fixed inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} />
      <div
        className="relative z-10 flex max-h-[82vh] w-full max-w-[440px] flex-col overflow-hidden rounded-[22px] border border-[var(--et-glass-border)] bg-[var(--et-glass-bg-strong)] shadow-[var(--et-glass-shadow)] backdrop-blur-[20px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-3">
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-foreground">Voice dictation</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">Local offline voice or OpenRouter speech-to-text</p>
          </div>
          <button
            type="button"
            aria-label="Close voice dictation settings"
            onClick={onClose}
            className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <X className="size-4" strokeWidth={2.1} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3">
          <div className="mb-3.5 rounded-[16px] border border-[var(--et-tile-border)] bg-foreground/[0.03] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <KeyRound className={cn("size-4 shrink-0", hasKey ? "text-primary" : "text-muted-foreground")} />
                <span className="truncate text-[13.5px] font-medium text-foreground">
                  {hasKey ? "OpenRouter connected" : "OpenRouter API key needed"}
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
              <div className="mt-2.5">
                <p className="mb-2 text-[12px] leading-snug text-muted-foreground">
                  Paste your OpenRouter key (<code className="font-mono text-[11px]">sk-or-…</code>) to transcribe speech directly in Ask.
                </p>
                <div className="flex items-center gap-2">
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
                    className="h-9 min-w-0 flex-1 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3.5 text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
                  />
                  <button
                    type="button"
                    disabled={!keyDraft.trim() || savingKey}
                    onClick={() => void handleSaveKey()}
                    className={cn(
                      "h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors disabled:opacity-45",
                      keyDraft.trim() ? "bg-primary text-primary-foreground" : "bg-foreground/10 text-muted-foreground",
                    )}
                  >
                    {savingKey ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                  </button>
                </div>
              </div>
            )}
          </div>

          <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
            <span className="text-[12px] font-medium text-muted-foreground">Voice model</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              aria-label="Refresh voice models"
              className="grid size-6 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:opacity-40"
            >
              <RotateCw className={cn("size-3.5", loading && "animate-spin")} />
            </button>
          </div>

          <div className="mb-2.5 flex h-9 items-center gap-2 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3">
            <Search className="size-3.5 shrink-0 text-muted-foreground" />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter models…"
              aria-label="Filter voice models"
              className="min-w-0 flex-1 bg-transparent text-[13px] text-foreground outline-none placeholder:text-muted-foreground"
            />
          </div>

          <div className="flex flex-col gap-0.5">
            {visibleModels.map((m) => {
              const on = m.id === effectiveModel;
              return (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => onSelectModel(m.id)}
                  className={cn(
                    "flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left transition-colors",
                    on ? "bg-primary/14 text-foreground ring-1 ring-primary/30" : "hover:bg-foreground/[0.05]",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium text-foreground">{m.name}</div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">{m.id}</div>
                  </div>
                  {on && <Check className="size-4 shrink-0 text-primary" />}
                </button>
              );
            })}
            {!loading && visibleModels.length === 0 && (
              <p className="py-6 text-center text-[13px] text-muted-foreground">No matching voice models</p>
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
            onClick={() => {
              onSelectModel(effectiveModel);
              onClose();
              if (startOnPick) onStart(effectiveModel);
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-opacity hover:brightness-105 disabled:opacity-45"
          >
            <Mic className="size-3.5" strokeWidth={2.1} />
            <span>{startOnPick ? "Start dictating" : "Use model"}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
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
      if (e.key === "Escape") onClose();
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

  const handleSaveKey = async () => {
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

  if (!open || typeof document === "undefined") return null;

  const hasKey = !!catalog?.hasKey;
  const ready = draftModel === DEVICE_TTS_ID || hasKey;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Read aloud"
      data-tts-dialog
    >
      <div className="fixed inset-0 bg-black/55 backdrop-blur-sm" onClick={onClose} />
      <div
        className="relative z-10 flex max-h-[82vh] w-full max-w-[440px] flex-col overflow-hidden rounded-[22px] border border-[var(--et-glass-border)] bg-[var(--et-glass-bg-strong)] shadow-[var(--et-glass-shadow)] backdrop-blur-[20px]"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex shrink-0 items-center justify-between gap-2 px-5 pt-4 pb-3">
          <div>
            <h2 className="text-[17px] font-semibold tracking-[-0.02em] text-foreground">Read aloud</h2>
            <p className="mt-0.5 text-[12.5px] text-muted-foreground">Text-to-speech via OpenRouter or device voice</p>
          </div>
          <button
            type="button"
            aria-label="Close read aloud settings"
            onClick={onClose}
            className="grid size-8 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
          >
            <X className="size-4" strokeWidth={2.1} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-5 pb-3">
          <div className="mb-3.5 rounded-[16px] border border-[var(--et-tile-border)] bg-foreground/[0.03] p-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <KeyRound className={cn("size-4 shrink-0", hasKey ? "text-primary" : "text-muted-foreground")} />
                <span className="truncate text-[13.5px] font-medium text-foreground">
                  {hasKey ? "OpenRouter connected" : "OpenRouter key for AI voices"}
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
              <div className="mt-2.5">
                <p className="mb-2 text-[12px] leading-snug text-muted-foreground">
                  Paste your OpenRouter key (<code className="font-mono text-[11px]">sk-or-…</code>) for natural AI voices, or pick Device voice below.
                </p>
                <div className="flex items-center gap-2">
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
                    className="h-9 min-w-0 flex-1 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3.5 text-[13.5px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
                  />
                  <button
                    type="button"
                    disabled={!keyDraft.trim() || savingKey}
                    onClick={() => void handleSaveKey()}
                    className={cn(
                      "h-9 shrink-0 rounded-full px-3.5 text-[13px] font-semibold transition-colors disabled:opacity-45",
                      keyDraft.trim() ? "bg-primary text-primary-foreground" : "bg-foreground/10 text-muted-foreground",
                    )}
                  >
                    {savingKey ? <Loader2 className="size-3.5 animate-spin" /> : "Save"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {voices.length > 0 && draftModel !== DEVICE_TTS_ID && (
            <div className="mb-3.5">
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
                          ? "border-transparent bg-primary font-semibold text-primary-foreground"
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

          <div className="mb-2 flex items-center justify-between gap-2 px-0.5">
            <span className="text-[12px] font-medium text-muted-foreground">Speech model</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => void load()}
              aria-label="Refresh speech models"
              className="grid size-6 place-items-center rounded-full text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:opacity-40"
            >
              <RotateCw className={cn("size-3.5", loading && "animate-spin")} />
            </button>
          </div>

          <div className="mb-2.5 flex h-9 items-center gap-2 rounded-full border border-[var(--et-tile-border)] bg-[var(--et-input-bg)] px-3">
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

          <div className="flex flex-col gap-0.5">
            <button
              type="button"
              onClick={() => setDraftModel(DEVICE_TTS_ID)}
              className={cn(
                "flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left transition-colors",
                draftModel === DEVICE_TTS_ID ? "bg-primary/14 text-foreground ring-1 ring-primary/30" : "hover:bg-foreground/[0.05]",
              )}
            >
              <div className="min-w-0 flex-1">
                <div className="truncate text-[13.5px] font-medium text-foreground">Device voice (built-in)</div>
                <div className="truncate text-[11px] text-muted-foreground">Free, offline browser speech synthesis</div>
              </div>
              {draftModel === DEVICE_TTS_ID && <Check className="size-4 shrink-0 text-primary" />}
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
                    "flex w-full items-center gap-2.5 rounded-[12px] px-3 py-2 text-left transition-colors",
                    on ? "bg-primary/14 text-foreground ring-1 ring-primary/30" : "hover:bg-foreground/[0.05]",
                  )}
                >
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13.5px] font-medium text-foreground">{m.name}</div>
                    <div className="truncate font-mono text-[11px] text-muted-foreground">{m.id}</div>
                  </div>
                  {on && <Check className="size-4 shrink-0 text-primary" />}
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
            onClick={() => {
              onSave(draftModel, effectiveVoice);
              onClose();
            }}
            className="inline-flex h-9 items-center gap-1.5 rounded-full bg-primary px-4 text-[13px] font-semibold text-primary-foreground transition-opacity hover:brightness-105 disabled:opacity-45"
          >
            <Volume2 className="size-3.5" strokeWidth={2.1} />
            <span>{speakOnPick ? "Read aloud" : "Use voice"}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
