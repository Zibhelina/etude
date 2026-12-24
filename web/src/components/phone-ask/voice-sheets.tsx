import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, KeyRound, Loader2, Mic, RotateCw, Volume2, X } from "lucide-react";
import { toast } from "sonner";
import { useAiConsent } from "@/components/ai-consent";
import { useReadableOn } from "@/components/agent/message-list";
import { useSheetDetent } from "@/components/phone-shell";
import { haptic } from "@/lib/haptics";
import { saveApiKey } from "@/lib/native";
import { DEVICE_TTS_ID, fetchSttCatalog, fetchTtsCatalog, isDirectSttModel, isLocalSttModel, RECOMMENDED_STT_IDS, RECOMMENDED_TTS_IDS, type SttCatalog, type TtsCatalog } from "@/lib/voice-dictation";
import { cn } from "@/lib/utils";

const RECOMMENDED_STT_SET = new Set(RECOMMENDED_STT_IDS);
const RECOMMENDED_TTS_SET = new Set(RECOMMENDED_TTS_IDS);

/** Liquid Glass sheet for configuring OpenRouter Speech-to-Text model & API key. */
export function VoiceDictationSheet({
  open,
  onClose,
  selectedModel,
  onSelectModel,
  onStartDictation,
  startPrompt,
}: {
  open: boolean;
  onClose(): void;
  selectedModel: string | null;
  onSelectModel(id: string): void;
  onStartDictation(modelId: string): void;
  startPrompt: boolean;
}) {
  const consent = useAiConsent();
  const [catalog, setCatalog] = useState<SttCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [editingKey, setEditingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const sheet = useSheetDetent({ open, onClose });
  const btnInk = useReadableOn("--primary");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchSttCatalog();
      setCatalog(res);
      if (!res.hasKey) setEditingKey(true);
    } finally {
      setLoading(false);
    }
  }, []);

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  useEffect(() => {
    if (!open) {
      setFilter("");
      setKeyDraft("");
      setEditingKey(false);
      return;
    }
    void load();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onCloseRef.current();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, load]);

  const availableModels = useMemo(
    () => (catalog?.models ?? []).filter((m) => !isLocalSttModel(m.id) && !isDirectSttModel(m.id)),
    [catalog?.models],
  );
  const validSelectedModel =
    selectedModel && !isLocalSttModel(selectedModel) && !isDirectSttModel(selectedModel) ? selectedModel : null;
  const effectiveModel = validSelectedModel || availableModels[0]?.id || RECOMMENDED_STT_IDS[0];

  const visibleModels = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return availableModels;
    return availableModels.filter((m) => m.name.toLowerCase().includes(q) || m.id.toLowerCase().includes(q));
  }, [availableModels, filter]);

  const saveKey = async () => {
    const v = keyDraft.trim();
    if (!v) return;
    setSavingKey(true);
    try {
      await saveApiKey("OPENROUTER_API_KEY", v);
      haptic("success");
      toast.success("OpenRouter API key saved");
      setKeyDraft("");
      setEditingKey(false);
      setCatalog((cur) => (cur ? { ...cur, hasKey: true } : cur));
      void load();
    } catch (e) {
      haptic("error");
      toast.error("Couldn't save API key", { description: (e as Error).message });
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveKey = () => {
    if (!keyDraft.trim()) return;
    consent.confirm(["openrouter.ai"], () => void saveKey());
  };

  if (!open || typeof document === "undefined") return null;

  const hasKey = !!catalog?.hasKey;

  const startDictating = () => {
    consent.confirm(["openrouter.ai"], () => {
      haptic("medium");
      onSelectModel(effectiveModel);
      onClose();
      onStartDictation(effectiveModel);
    });
  };

  const commitModel = () => {
    consent.confirm(["openrouter.ai"], () => {
      haptic("light");
      onSelectModel(effectiveModel);
      onClose();
    });
  };

  return (
    <>
      {createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Voice dictation" data-voice-sheet>
      <div className="m-scrim-in score-scrim absolute inset-0" onClick={onClose} />
      <div
        ref={sheet.ref}
        style={sheet.style}
        {...sheet.handlers}
        className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[82dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t"
        onClick={(e) => e.stopPropagation()}
      >
        <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-2.5 active:cursor-grabbing">
          <span className="h-1 w-10 rounded-full bg-foreground/22" />
        </div>

        <div data-grab className="flex shrink-0 touch-none items-center justify-between gap-2 px-5 pb-3">
          <div>
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-foreground">Voice dictation</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Speech-to-text powered by OpenRouter</p>
          </div>
          <button
            type="button"
            aria-label="Close voice dictation settings"
            onClick={() => {
              haptic("light");
              onClose();
            }}
            className="grid size-8 place-items-center rounded-full bg-foreground/10 text-foreground/80 active:scale-90"
          >
            <X className="size-4" strokeWidth={2.2} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-3">
          {/* OpenRouter API key card */}
          <div className="mb-4 rounded-[var(--et-r-lg)] border border-border/80 bg-foreground/[0.035] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <KeyRound className={cn("size-4 shrink-0", hasKey ? "text-primary" : "text-muted-foreground")} />
                <span className="truncate text-[14px] font-medium text-foreground">
                  {hasKey ? "OpenRouter connected" : "OpenRouter API key needed"}
                </span>
              </div>
              {hasKey && (
                <button
                  type="button"
                  onClick={() => setEditingKey((v) => !v)}
                  className="shrink-0 text-[12.5px] font-medium text-muted-foreground active:text-foreground"
                >
                  {editingKey ? "Cancel" : "Change"}
                </button>
              )}
            </div>
            {(!hasKey || editingKey) && (
              <div className="mt-2.5">
                <p className="mb-2 text-[12.5px] leading-snug text-muted-foreground">
                  Paste your OpenRouter key (<code className="font-mono text-[11.5px]">sk-or-…</code>) to transcribe speech directly from Ask.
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
                    className="h-10 min-w-0 flex-1 rounded-[var(--et-r-control)] border border-border bg-background/75 px-3.5 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
                  />
                  <button
                    type="button"
                    disabled={!keyDraft.trim() || savingKey}
                    onClick={() => void handleSaveKey()}
                    style={keyDraft.trim() && btnInk ? { color: btnInk } : undefined}
                    className={cn(
                      "h-10 shrink-0 rounded-[var(--et-r-control)] px-4 text-[14px] font-semibold transition-transform active:scale-95 disabled:opacity-45",
                      keyDraft.trim() ? "bg-primary" : "bg-foreground/12 text-muted-foreground",
                    )}
                  >
                    {savingKey ? <Loader2 className="size-4 animate-spin" /> : "Save"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Voice model catalog */}
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <span className="text-[12.5px] font-medium text-muted-foreground">Voice model</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                haptic("light");
                void load();
              }}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground active:text-foreground disabled:opacity-50"
            >
              <RotateCw className={cn("size-3", loading && "animate-spin")} />
              Refresh
            </button>
          </div>

          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter voice models…"
            aria-label="Filter voice models"
            enterKeyHint="search"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="mb-2.5 h-10 w-full rounded-[var(--et-r-control)] border border-border bg-background/70 px-4 text-[15.5px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
          />

          <div className="overflow-hidden rounded-[var(--et-r-lg)] border border-border/80 bg-foreground/[0.035]">
            {loading && !catalog ? (
              <div className="flex items-center justify-center gap-2 py-8 text-[14px] text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                <span>Loading OpenRouter voice models…</span>
              </div>
            ) : visibleModels.length === 0 ? (
              <p className="px-4 py-4 text-[14px] text-muted-foreground">No voice models matching “{filter.trim()}”.</p>
            ) : (
              visibleModels.map((m, i) => {
                const active = m.id === effectiveModel;
                const rec = RECOMMENDED_STT_SET.has(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      haptic("selection");
                      onSelectModel(m.id);
                    }}
                    className={cn(
                      "flex min-h-[50px] w-full items-center gap-2.5 px-4 py-2 text-left transition-colors active:bg-foreground/10",
                      i > 0 && "border-t border-border/50",
                      active && "bg-primary/[0.09]",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={cn("truncate text-[14.5px]", active ? "font-semibold text-primary" : "font-medium text-foreground")}>
                          {m.name}
                        </span>
                        {rec && (
                          <span className="shrink-0 rounded-full bg-foreground/8 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Top
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[11.5px] text-muted-foreground">{m.id}</div>
                    </div>
                    {active && <Check className="size-4 shrink-0 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 px-5 pt-2.5 pb-[max(1.1rem,env(safe-area-inset-bottom))]">
          {hasKey ? (
            <>
              <button
                type="button"
                onClick={startDictating}
                style={btnInk ? { color: btnInk } : undefined}
                className="flex h-11 flex-1 items-center justify-center gap-2 rounded-[var(--et-r-md)] bg-primary text-primary-foreground px-5 text-[15px] font-semibold transition-transform active:scale-[0.97]"
              >
                <Mic className="size-4" strokeWidth={2.2} />
                <span>{startPrompt ? "Start dictating" : "Dictate now"}</span>
              </button>
              {!startPrompt && (
                <button
                  type="button"
                  onClick={commitModel}
                  className="m-glass-pill flex h-11 shrink-0 items-center justify-center rounded-[var(--et-r-control)] px-5 text-[15px] font-semibold text-foreground active:scale-[0.97]"
                >
                  Done
                </button>
              )}
            </>
          ) : (
            <button
              type="button"
              onClick={() => {
                haptic("light");
                onClose();
              }}
              className="m-glass-pill flex h-11 w-full items-center justify-center rounded-[var(--et-r-control)] text-[15px] font-semibold text-foreground active:scale-[0.97]"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>,
        document.body,
      )}
      {consent.dialog}
    </>
  );
}

/** Liquid Glass sheet for configuring Read Aloud (Text-to-Speech) model, voice & OpenRouter API key. */
export function ReadAloudSheet({
  open,
  onClose,
  selectedModel,
  selectedVoice,
  onSave,
  playOnConfirm,
}: {
  open: boolean;
  onClose(): void;
  selectedModel: string | null;
  selectedVoice: string | null;
  onSave(model: string, voice: string | null, playNow: boolean): void;
  playOnConfirm: boolean;
}) {
  const consent = useAiConsent();
  const [catalog, setCatalog] = useState<TtsCatalog | null>(null);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState("");
  const [draftModel, setDraftModel] = useState<string>(selectedModel || RECOMMENDED_TTS_IDS[0]);
  const [draftVoice, setDraftVoice] = useState<string | null>(selectedVoice);
  const [editingKey, setEditingKey] = useState(false);
  const [keyDraft, setKeyDraft] = useState("");
  const [savingKey, setSavingKey] = useState(false);
  const sheet = useSheetDetent({ open, onClose });
  const btnInk = useReadableOn("--primary");

  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
  const draftModelRef = useRef(draftModel);
  draftModelRef.current = draftModel;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetchTtsCatalog();
      setCatalog(res);
      if (!res.hasKey && draftModelRef.current !== DEVICE_TTS_ID) setEditingKey(true);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      setFilter("");
      setKeyDraft("");
      setEditingKey(false);
      return;
    }
    setDraftModel(selectedModel || RECOMMENDED_TTS_IDS[0]);
    setDraftVoice(selectedVoice);
    void load();
    const esc = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) onCloseRef.current();
    };
    window.addEventListener("keydown", esc);
    return () => window.removeEventListener("keydown", esc);
  }, [open, selectedModel, selectedVoice, load]);

  const activeEntry = useMemo(
    () => catalog?.models.find((m) => m.id === draftModel) ?? null,
    [catalog?.models, draftModel],
  );
  const voices = activeEntry?.voices ?? [];
  const effectiveVoice =
    draftModel === DEVICE_TTS_ID
      ? null
      : voices.length > 0
        ? voices.includes(draftVoice || "")
          ? draftVoice
          : voices[0]
        : null;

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
      haptic("success");
      toast.success("OpenRouter API key saved");
      setKeyDraft("");
      setEditingKey(false);
      setCatalog((cur) => (cur ? { ...cur, hasKey: true } : cur));
      void load();
    } catch (e) {
      haptic("error");
      toast.error("Couldn't save API key", { description: (e as Error).message });
    } finally {
      setSavingKey(false);
    }
  };

  const handleSaveKey = () => {
    if (!keyDraft.trim()) return;
    consent.confirm(["openrouter.ai"], () => void saveKey());
  };

  if (!open || typeof document === "undefined") return null;

  const hasKey = !!catalog?.hasKey;
  const readyToSpeak = draftModel === DEVICE_TTS_ID || hasKey;

  const finishSave = () => {
    haptic("medium");
    onSave(draftModel, effectiveVoice, playOnConfirm);
    onClose();
  };

  const commit = () => {
    if (draftModel === DEVICE_TTS_ID) finishSave();
    else consent.confirm(["openrouter.ai"], finishSave);
  };

  return (
    <>
      {createPortal(
    <div className="fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Read aloud voice" data-tts-sheet>
      <div className="m-scrim-in score-scrim absolute inset-0" onClick={onClose} />
      <div
        ref={sheet.ref}
        style={sheet.style}
        {...sheet.handlers}
        className="m-glass-sheet-in score-sheet absolute inset-x-0 bottom-0 mx-auto flex max-h-[84dvh] w-full max-w-md flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t"
        onClick={(e) => e.stopPropagation()}
      >
        <div data-grab className="flex shrink-0 cursor-grab touch-none justify-center pt-3 pb-2.5 active:cursor-grabbing">
          <span className="h-1 w-10 rounded-full bg-foreground/22" />
        </div>

        <div data-grab className="flex shrink-0 touch-none items-center justify-between gap-2 px-5 pb-3">
          <div>
            <h2 className="text-[19px] font-semibold tracking-[-0.02em] text-foreground">Read aloud</h2>
            <p className="mt-0.5 text-[13px] text-muted-foreground">Text-to-speech via OpenRouter or device voice</p>
          </div>
          <button
            type="button"
            aria-label="Close read aloud settings"
            onClick={() => {
              haptic("light");
              onClose();
            }}
            className="grid size-8 place-items-center rounded-full bg-foreground/10 text-foreground/80 active:scale-90"
          >
            <X className="size-4" strokeWidth={2.2} />
          </button>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-3">
          {/* OpenRouter API key card */}
          <div className="mb-4 rounded-[var(--et-r-lg)] border border-border/80 bg-foreground/[0.035] p-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-2">
                <KeyRound className={cn("size-4 shrink-0", hasKey ? "text-primary" : "text-muted-foreground")} />
                <span className="truncate text-[14px] font-medium text-foreground">
                  {hasKey ? "OpenRouter connected" : "OpenRouter key for AI voices"}
                </span>
              </div>
              {hasKey && (
                <button
                  type="button"
                  onClick={() => setEditingKey((v) => !v)}
                  className="shrink-0 text-[12.5px] font-medium text-muted-foreground active:text-foreground"
                >
                  {editingKey ? "Cancel" : "Change"}
                </button>
              )}
            </div>
            {(!hasKey || editingKey) && (
              <div className="mt-2.5">
                <p className="mb-2 text-[12.5px] leading-snug text-muted-foreground">
                  Add your OpenRouter key (<code className="font-mono text-[11.5px]">sk-or-…</code>) for natural AI voices, or pick Device voice below.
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
                    className="h-10 min-w-0 flex-1 rounded-[var(--et-r-control)] border border-border bg-background/75 px-3.5 text-[15px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
                  />
                  <button
                    type="button"
                    disabled={!keyDraft.trim() || savingKey}
                    onClick={() => void handleSaveKey()}
                    style={keyDraft.trim() && btnInk ? { color: btnInk } : undefined}
                    className={cn(
                      "h-10 shrink-0 rounded-[var(--et-r-control)] px-4 text-[14px] font-semibold transition-transform active:scale-95 disabled:opacity-45",
                      keyDraft.trim() ? "bg-primary" : "bg-foreground/12 text-muted-foreground",
                    )}
                  >
                    {savingKey ? <Loader2 className="size-4 animate-spin" /> : "Save"}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Voice picker chips when selected OpenRouter model exposes voices */}
          {voices.length > 0 && draftModel !== DEVICE_TTS_ID && (
            <div className="mb-4">
              <div className="mb-1.5 px-1 text-[12.5px] font-medium text-muted-foreground">Voice</div>
              <div className="-mx-5 flex gap-1.5 overflow-x-auto px-5 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
                {voices.map((v) => {
                  const active = v === effectiveVoice;
                  return (
                    <button
                      key={v}
                      type="button"
                      onClick={() => {
                        haptic("selection");
                        setDraftVoice(v);
                      }}
                      className={cn(
                        "h-8 shrink-0 rounded-full border px-3 text-[13px] font-medium transition-[transform,background-color,border-color,color] active:scale-95",
                        active
                          ? "border-transparent bg-primary font-semibold text-primary-foreground"
                          : "border-border bg-foreground/[0.04] text-foreground/85",
                      )}
                    >
                      {v}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* TTS Model list */}
          <div className="mb-2 flex items-center justify-between gap-2 px-1">
            <span className="text-[12.5px] font-medium text-muted-foreground">Speech model</span>
            <button
              type="button"
              disabled={loading}
              onClick={() => {
                haptic("light");
                void load();
              }}
              className="inline-flex items-center gap-1 text-[12.5px] font-medium text-muted-foreground active:text-foreground disabled:opacity-50"
            >
              <RotateCw className={cn("size-3", loading && "animate-spin")} />
              Refresh
            </button>
          </div>

          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter speech models…"
            aria-label="Filter speech models"
            enterKeyHint="search"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            className="mb-2.5 h-10 w-full rounded-[var(--et-r-control)] border border-border bg-background/70 px-4 text-[15.5px] text-foreground outline-none placeholder:text-muted-foreground focus:border-primary/50"
          />

          <div className="overflow-hidden rounded-[var(--et-r-lg)] border border-border/80 bg-foreground/[0.035]">
            {!filter.trim() && (
              <button
                type="button"
                onClick={() => {
                  haptic("selection");
                  setDraftModel(DEVICE_TTS_ID);
                  setDraftVoice(null);
                }}
                className={cn(
                  "flex min-h-[50px] w-full items-center gap-2.5 px-4 py-2 text-left transition-colors active:bg-foreground/10",
                  draftModel === DEVICE_TTS_ID && "bg-primary/[0.09]",
                )}
              >
                <div className="min-w-0 flex-1">
                  <div className={cn("truncate text-[14.5px]", draftModel === DEVICE_TTS_ID ? "font-semibold text-primary" : "font-medium text-foreground")}>
                    Device voice
                  </div>
                  <div className="truncate text-[12px] text-muted-foreground">Built-in iOS / browser speech · free, offline</div>
                </div>
                {draftModel === DEVICE_TTS_ID && <Check className="size-4 shrink-0 text-primary" />}
              </button>
            )}

            {loading && !catalog ? (
              <div className="flex items-center justify-center gap-2 border-t border-border/50 py-8 text-[14px] text-muted-foreground">
                <Loader2 className="size-4 animate-spin" />
                <span>Loading OpenRouter speech models…</span>
              </div>
            ) : visibleModels.length === 0 ? (
              <p className="border-t border-border/50 px-4 py-4 text-[14px] text-muted-foreground">
                No speech models matching “{filter.trim()}”.
              </p>
            ) : (
              visibleModels.map((m, i) => {
                const active = m.id === draftModel;
                const rec = RECOMMENDED_TTS_SET.has(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => {
                      haptic("selection");
                      setDraftModel(m.id);
                      setDraftVoice(m.voices[0] ?? null);
                    }}
                    className={cn(
                      "flex min-h-[50px] w-full items-center gap-2.5 border-t border-border/50 px-4 py-2 text-left transition-colors active:bg-foreground/10",
                      i === 0 && filter.trim() && "border-t-0",
                      active && "bg-primary/[0.09]",
                    )}
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5">
                        <span className={cn("truncate text-[14.5px]", active ? "font-semibold text-primary" : "font-medium text-foreground")}>
                          {m.name}
                        </span>
                        {rec && (
                          <span className="shrink-0 rounded-full bg-foreground/8 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-muted-foreground uppercase">
                            Top
                          </span>
                        )}
                      </div>
                      <div className="truncate font-mono text-[11.5px] text-muted-foreground">
                        {m.id}
                        {m.voices.length > 0 ? ` · ${m.voices.length} voices` : ""}
                      </div>
                    </div>
                    {active && <Check className="size-4 shrink-0 text-primary" />}
                  </button>
                );
              })
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2 px-5 pt-2.5 pb-[max(1.1rem,env(safe-area-inset-bottom))]">
          {readyToSpeak ? (
            <button
              type="button"
              onClick={commit}
              style={btnInk ? { color: btnInk } : undefined}
              className="flex h-11 w-full items-center justify-center gap-2 rounded-[var(--et-r-md)] bg-primary text-primary-foreground px-5 text-[15px] font-semibold transition-transform active:scale-[0.97]"
            >
              <Volume2 className="size-4" strokeWidth={2.2} />
              <span>{playOnConfirm ? "Save & read aloud" : "Save voice"}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => {
                haptic("light");
                onClose();
              }}
              className="m-glass-pill flex h-11 w-full items-center justify-center rounded-[var(--et-r-control)] text-[15px] font-semibold text-foreground active:scale-[0.97]"
            >
              Done
            </button>
          )}
        </div>
      </div>
    </div>,
        document.body,
      )}
      {consent.dialog}
    </>
  );
}
