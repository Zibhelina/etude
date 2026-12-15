import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ControlPicker, ContextRing, FolderPicker, PermissionPicker, PILL, useLocalProgress, type SessionFacts } from "@/components/agent-controls";
import { VoiceDictationDialog } from "@/components/voice-dictation-dialog";
import {
  getSavedLocalSttUrl,
  getSavedSttModel,
  RECOMMENDED_STT_IDS,
  saveSttModel,
  startVoiceRecording,
  sttProviderId,
  transcribeAudio,
  type ActiveRecording,
} from "@/lib/voice-dictation";
import { localizedModelControl } from "@/lib/agent-control-labels";
import { ArrowUp, CornerDownRight, CornerUpRight, Loader2, Maximize2, Mic, Minimize2, Paperclip, Plus, Square, X } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { toast } from "sonner";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Markdown } from "@/components/markdown";
import { type AssistantContent, type ChatControls } from "@/lib/agent";
import { cn } from "@/lib/utils";
import { useRetainedValue } from "@/lib/motion-presence";
import { SmoothFold } from "@/components/ui/smooth-fold";
import { isNativeApp } from "@/lib/platform";
import { useFunMode } from "@/lib/fun";
import { AgentSwitcher } from "@/components/agent-avatar";
import { asksAiConsent, consentProvider, useAiConsent } from "@/components/ai-consent";
import { ComposerEditor } from "@/components/agent/composer-editor";
import { WinterComposerDecor } from "@/components/winter-composer";
import { useComposerSnow } from "@/lib/winter";
import { useI18n } from "@/lib/i18n";
import { askName, openAiSettings } from "./helpers";
import { AttachmentChip } from "./attachment-chip";
import { PlanBar } from "./tool-rows";
import { ModelPicker, useReadableOn } from "./message-list";
import { ComposerControlsBar } from "./composer-controls-bar";
import { useComposerSpelling } from "./use-composer-spelling";
import { useSlashMenu } from "./slash-menu";
import { useVisualViewport } from "./panel-viewport";
import type { useAgentChat } from "./use-agent-chat";

// In the iOS app a file input with no accept list offers "Take Video", which needs the microphone; the
// app only takes images, PDFs, text and .apkg, so it asks for those and iOS offers photos, camera and files.
const NATIVE_ATTACH = isNativeApp() ? "image/*,application/pdf,text/*,.md,.csv,.json,.apkg" : undefined;

const EMPTY_CONTROLS: ChatControls["controls"] = [];
const EMPTY_VOICE_BARS = new Array<number>(96).fill(0);

/** The message box: clean input pill with attachments, mic and send inside, and a scrollable faded control strip below. */
export function Composer(props: React.ComponentProps<typeof ReadyComposer>) {
  return props.chat.notConfigured ? null : <ReadyComposer {...props} />;
}

function ReadyComposer({ chat, phone, notebookSidebar = false, compact = false, below = false, active: _active = true, onDelete }: { chat: ReturnType<typeof useAgentChat>; phone: boolean; notebookSidebar?: boolean; /** Narrow (the mini chat): the pills shrink to their icons when there are several. */ compact?: boolean; /** Compact mini-chat variant (no mic button, send hides when empty). */ below?: boolean; /** Whether this chat tab is currently in front. */ active?: boolean; onDelete?(): void }) {
  const [moreOpen, setMoreOpen] = useState(false);
  const { t } = useI18n();
  const { conv, models, model, profile, pickProfile, showModel, text, setText, quote, setQuote, atts, setAtts, busy, input, fileInput, pickModel, cwd, pickCwd, recentFolders, addFiles, send, stop, steer, canSteer, suggest, rename, notConfigured, messages, canSend, controls, commands, askCommands, pickControl, usage, reloadModels, reloadControls, live } = chat;
  useEffect(() => {
    if (text.startsWith("/") && !/\s/.test(text)) askCommands();
  }, [text]); // eslint-disable-line react-hooks/exhaustive-deps
  const focusInput = useCallback(() => input.current?.focus(), [input]);
  const slash = useSlashMenu({ commands, text, setText, run: busy ? null : suggest, focus: focusInput });
  const planItem = live?.items.find((i) => i.type === "plan");
  const planBar = planItem?.type === "plan" && planItem.entries.length > 0 ? <PlanBar entries={planItem.entries} /> : null;
  const sendText = useReadableOn("--highlight");
  const fun = useFunMode();
  const [sttModel, setSttModel] = useState<string | null>(() => getSavedSttModel());
  const [voiceState, setVoiceState] = useState<"idle" | "recording" | "transcribing">("idle");
  const [expanded, setExpanded] = useState(false);
  const [composerSnow, setComposerSnow] = useComposerSnow();
  const handleHideWinterSnow = useCallback(() => setComposerSnow(false), [setComposerSnow]);
  const showWinterSnow = composerSnow && !expanded && voiceState === "idle";
  const [canExpand, setCanExpand] = useState(false);
  const [fsHost, setFsHost] = useState<HTMLDivElement | null>(null);
  const [fsDragging, setFsDragging] = useState(false);
  const fsVv = useVisualViewport(phone && expanded);
  const fsKbOpen = Boolean(phone && fsVv && typeof window !== "undefined" && fsVv.h < window.innerHeight - 100);
  const spelling = useComposerSpelling(chat, !!notConfigured || voiceState !== "idle" || slash.open);
  useEffect(() => {
    if (!_active) setExpanded(false);
  }, [_active]);
  const [voiceAction, setVoiceAction] = useState<"stop" | "send">("stop");
  const [voiceBars, setVoiceBars] = useState<number[]>(EMPTY_VOICE_BARS);
  const [voiceDialogOpen, setVoiceDialogOpen] = useState(false);
  const [voiceStartOnPick, setVoiceStartOnPick] = useState(false);
  const voiceConsent = useAiConsent();
  const activeRecRef = useRef<ActiveRecording | null>(null);
  const startingRecRef = useRef(false);
  const recMountedRef = useRef(true);
  const recGenRef = useRef(0);
  const lastBarTickRef = useRef(0);
  const textRef = useRef(text);
  textRef.current = text;

  const handleSelectSttModel = useCallback((id: string) => {
    saveSttModel(id);
    setSttModel(id);
  }, []);

  const cancelDictation = useCallback(() => {
    recGenRef.current += 1;
    startingRecRef.current = false;
    activeRecRef.current?.cancel();
    activeRecRef.current = null;
    setVoiceBars(EMPTY_VOICE_BARS);
    setVoiceState("idle");
  }, []);

  useEffect(() => {
    recMountedRef.current = true;
    return () => {
      recMountedRef.current = false;
      recGenRef.current += 1;
      startingRecRef.current = false;
      activeRecRef.current?.cancel();
      activeRecRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (voiceState !== "recording") return;
    const onEsc = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        cancelDictation();
      }
    };
    window.addEventListener("keydown", onEsc);
    return () => window.removeEventListener("keydown", onEsc);
  }, [voiceState, cancelDictation]);

  const beginRecording = useCallback(async () => {
    if (voiceState !== "idle" || startingRecRef.current || activeRecRef.current) return;
    startingRecRef.current = true;
    const gen = ++recGenRef.current;
    try {
      lastBarTickRef.current = 0;
      setVoiceBars(EMPTY_VOICE_BARS);
      const rec = await startVoiceRecording((lvl) => {
        if (!recMountedRef.current || recGenRef.current !== gen) return;
        const now = performance.now();
        if (now - lastBarTickRef.current < 58) return;
        lastBarTickRef.current = now;
        setVoiceBars((prev) => [...prev.slice(1), lvl]);
      });
      if (!recMountedRef.current || recGenRef.current !== gen) {
        rec.cancel();
        return;
      }
      activeRecRef.current = rec;
      input.current?.blur();
      setVoiceState("recording");
    } catch (e) {
      if (recMountedRef.current && recGenRef.current === gen) {
        toast.error("Couldn't start dictation", { description: (e as Error).message || "Microphone access was denied." });
      }
    } finally {
      if (recGenRef.current === gen) {
        startingRecRef.current = false;
      }
    }
  }, [voiceState, input]);

  const startDictation = useCallback((modelOverride?: string, confirmed = false) => {
    const chosen = modelOverride || sttModel;
    if (!chosen) {
      setVoiceStartOnPick(true);
      setVoiceDialogOpen(true);
      return;
    }
    if (voiceState !== "idle") return;
    const provider = confirmed ? null : sttProviderId(chosen, getSavedLocalSttUrl());
    if (provider) {
      voiceConsent.confirm([provider], () => void beginRecording());
      return;
    }
    void beginRecording();
  }, [sttModel, voiceState, voiceConsent, beginRecording]);

  const transcribePayload = useCallback(async (payload: { data: string; format: string }, chosen: string, autoSend: boolean) => {
    setVoiceState("transcribing");
    try {
      const transcript = await transcribeAudio({ ...payload, model: chosen });
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      if (transcript) {
        const combined = textRef.current.trim() ? `${textRef.current.trimEnd()} ${transcript}` : transcript;
        if (autoSend && !busy) {
          setExpanded(false);
          suggest(combined);
        } else {
          setText(combined);
          requestAnimationFrame(() => input.current?.focus());
        }
      } else {
        toast("No speech detected");
      }
    } catch (e) {
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      const provider = asksAiConsent() ? consentProvider(e) : null;
      if (provider) {
        voiceConsent.confirm([provider], () => void transcribePayload(payload, chosen, autoSend), true);
        return;
      }
      const err = e as Error & { needsKey?: boolean };
      if (err.needsKey) {
        toast.error("Add your OpenRouter API key to dictate");
        setVoiceStartOnPick(true);
        setVoiceDialogOpen(true);
      } else {
        toast.error("Transcription failed", {
          description: err.message,
          action: {
            label: "Switch model",
            onClick: () => {
              setVoiceStartOnPick(false);
              setVoiceDialogOpen(true);
            },
          },
        });
      }
    }
  }, [setText, input, busy, suggest, voiceConsent]);

  const finishDictation = useCallback(async (autoSend = false) => {
    const rec = activeRecRef.current;
    if (!rec) return;
    activeRecRef.current = null;
    setVoiceAction(autoSend ? "send" : "stop");
    setVoiceState("transcribing");
    const payload = await rec.stop().catch(() => null);
    if (!payload) {
      setVoiceState("idle");
      setVoiceBars(EMPTY_VOICE_BARS);
      toast("Didn't catch any audio");
      return;
    }
    const chosen = sttModel || RECOMMENDED_STT_IDS[0];
    await transcribePayload(payload, chosen, autoSend);
  }, [sttModel, transcribePayload]);

  const toggleDictation = useCallback(() => {
    if (voiceState === "recording") {
      void finishDictation(false);
      return;
    }
    if (voiceState === "transcribing") return;
    if (!sttModel) {
      setVoiceStartOnPick(true);
      setVoiceDialogOpen(true);
      return;
    }
    void startDictation(sttModel);
  }, [voiceState, finishDictation, sttModel, startDictation]);

  const handlePrimarySubmit = useCallback(() => {
    if (voiceState === "recording") cancelDictation();
    if (canSteer) {
      setExpanded(false);
      void steer();
    } else if (canSend) {
      setExpanded(false);
      void send();
    }
  }, [canSteer, canSend, voiceState, cancelDictation, steer, send]);

  useEffect(() => {
    if (!expanded) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return;
      if (e.key === "Escape") {
        if (
          voiceDialogOpen ||
          voiceState === "recording" ||
          document.querySelector("[data-voice-dialog], [role=dialog][data-state=open]:not([data-agent-composer-fullscreen]):not([data-minimi-chat]), [role=alertdialog][data-state=open]")
        ) {
          return;
        }
        e.preventDefault();
        e.stopPropagation();
        setExpanded(false);
        return;
      }
      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
        e.preventDefault();
        handlePrimarySubmit();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [expanded, voiceDialogOpen, voiceState, handlePrimarySubmit]);

  // What the ring's card says about this chat.
  const external = profile.brain.kind === "external";
  const facts = useMemo<SessionFacts>(() => {
    const replies = messages.filter((m) => m.role === "assistant").map((m) => m.content as AssistantContent);
    return {
      title: conv?.title ?? "",
      started: conv?.created ?? null,
      workedMs: replies.reduce((a, c) => a + (c.ms || 0), 0),
      turns: replies.length,
      tools: replies.reduce((a, c) => a + c.items.filter((i) => i.type === "tool" && !i.lookup).length, 0),
      served: replies[replies.length - 1]?.model ?? "",
      folder: external && profile.available ? (cwd ?? profile.setup?.cwd ?? "~") : undefined,
    };
  }, [messages, conv?.title, conv?.created, external, profile.available, profile.setup?.cwd, cwd]);
  const pillControls = useMemo(
    () =>
      controls
        .filter((c) => c.category === "harness" || c.category === "model" || c.category === "thought_level" || c.category === "mode")
        .map((c) => ({ id: c.id, category: c.category, control: localizedModelControl(c, external, t) })),
    [controls, external, t],
  );
  const pillPickers = useMemo(() => {
    const map = new Map<string, (v: string) => void>();
    for (const item of pillControls) map.set(item.id, (v: string) => pickControl(item.id, v));
    return map;
  }, [pillControls, pickControl]);
  const extraControls = useMemo(
    () => (external ? controls.filter((c) => c.category !== "harness" && c.category !== "model" && c.category !== "thought_level" && c.category !== "mode") : EMPTY_CONTROLS),
    [controls, external],
  );
  const filePicker = <input ref={fileInput} type="file" multiple hidden accept={NATIVE_ATTACH} onChange={(e) => (addFiles([...(e.target.files ?? [])]), (e.target.value = ""))} />;
  const actionMode: "steer" | "stop" | "send" = canSteer ? "steer" : busy && chat.sideQuestion === null ? "stop" : "send";
  const showPrimary = canSteer || busy || canSend;
  const primaryAria =
    actionMode === "steer"
      ? t("agent.composer.steerAria")
      : actionMode === "stop"
        ? t("agent.composer.stopAria")
        : t("agent.composer.sendAria");
  const primaryDisabled = !showPrimary || (actionMode === "stop" && !!chat.live?.lost);

  const attachButton = (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={t("agent.composer.attachAria")}
                  tabIndex={0}
                  disabled={!!notConfigured}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    fileInput.current?.click();
                  }}
                  className="achat-ring grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-ring hover:text-foreground focus-visible:outline-2 disabled:opacity-40 pointer-coarse:size-9"
                >
                  <Plus className="size-[18px]" strokeWidth={2.2} />
                </button>
              </TooltipTrigger>
              <TooltipContent>{t("agent.composer.attachTip")}</TooltipContent>
            </Tooltip>
  );
  const primaryModelItem = useMemo(() => pillControls.find((c) => c.category === "model") ?? null, [pillControls]);
  const sessionControls = useMemo(() => pillControls.filter((c) => c.category !== "model"), [pillControls]);
  const hasFolderControl = external && profile.available;
  const hasSessionLeft = sessionControls.length > 0 || hasFolderControl;

  const miniLeftOptions = (
    <>
            <AgentSwitcher current={profile} onPick={pickProfile} disabled={busy} avatar={false} compact={compact && pillControls.length > 1} className={PILL} />
            {showModel && <ModelPicker models={models} value={model} onPick={pickModel} className={PILL} onReload={reloadModels} />}
            {pillControls.map((item) => (
              <ControlPicker key={item.id} control={item.control} onPick={pillPickers.get(item.id)!} disabled={busy && item.category !== "thought_level"} onReload={item.category === "model" ? reloadControls : undefined} />
            ))}
            {hasFolderControl && (
              <FolderPicker value={cwd} defaultCwd={profile.setup?.cwd ?? null} recent={recentFolders} onPick={pickCwd} disabled={busy} />
            )}
    </>
  );
  const sessionLeftOptions = (
    <>
            {sessionControls.map((item) => (
              !(notebookSidebar && item.category === "thought_level") && <ControlPicker key={item.id} control={item.control} onPick={pillPickers.get(item.id)!} disabled={busy && item.category !== "thought_level"} />
            ))}
            {hasFolderControl && (
              <FolderPicker value={cwd} defaultCwd={profile.setup?.cwd ?? null} recent={recentFolders} onPick={pickCwd} disabled={busy} />
            )}
    </>
  );
  const localProgress = useLocalProgress(_active && busy, model, controls);
  const rightMetaOptions = (
    <>
            <PermissionPicker external={external ? profile.name : undefined} />
            <ContextRing usage={usage} facts={facts} extra={extraControls} onPick={pickControl} onRename={conv ? rename : undefined} onDelete={onDelete} onSettings={openAiSettings} busy={busy} localProgress={localProgress} />
    </>
  );
  const micButton = (
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label="Voice dictation"
                  disabled={!!notConfigured}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    setMoreOpen(false);
                    toggleDictation();
                  }}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setMoreOpen(false);
                    setVoiceStartOnPick(false);
                    setVoiceDialogOpen(true);
                  }}
                  className="achat-ring grid size-8 shrink-0 place-items-center rounded-full text-muted-foreground outline-ring transition-colors hover:text-foreground focus-visible:outline-2 disabled:opacity-40 pointer-coarse:size-9"
                >
                  <Mic className="size-[16.5px]" strokeWidth={1.95} />
                </button>
              </TooltipTrigger>
              <TooltipContent>{sttModel ? "Dictate (right-click to change voice model)" : "Set up voice dictation"}</TooltipContent>
            </Tooltip>
  );
  const isMac = typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
  const expandShortcut = isMac ? "⌘⇧E" : "Ctrl+Shift+E";
  const sendShortcut = isMac ? "⌘↵" : "Ctrl+↵";
  // One persistent circular primary action button across Send / Stop / Steer.
  const sendButton = (
            <Tooltip disabled={!canSteer && !expanded}>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  aria-label={primaryAria}
                  tabIndex={showPrimary ? 0 : -1}
                  disabled={primaryDisabled}
                  data-agent-steer-send={actionMode === "steer" ? "" : undefined}
                  data-action-mode={actionMode}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    if (actionMode === "stop") stop();
                    else handlePrimarySubmit();
                  }}
                  style={showPrimary ? { color: sendText } : undefined}
                  className={cn(
                    "achat-send grid size-8 shrink-0 place-items-center rounded-full outline-ring focus-visible:outline-2 pointer-coarse:size-9",
                    showPrimary ? "bg-highlight" : below ? "is-below-hidden pointer-events-none bg-highlight" : "is-idle",
                    showPrimary && actionMode === "stop" && !!chat.live?.lost && "opacity-35",
                  )}
                >
                  <span className="achat-send-glyphs" aria-hidden="true">
                    <span className={cn("achat-send-glyph", actionMode === "send" && "is-on")}>
                      <ArrowUp className="size-[18px]" strokeWidth={2.2} />
                    </span>
                    <span className={cn("achat-send-glyph", actionMode === "steer" && "is-on")}>
                      <CornerUpRight className="size-[17px]" strokeWidth={2.2} />
                    </span>
                    <span className={cn("achat-send-glyph", actionMode === "stop" && "is-on")}>
                      <Square className="size-[13px] fill-current" />
                    </span>
                  </span>
                </button>
              </TooltipTrigger>
              <TooltipContent>
                {canSteer ? t("agent.composer.steerTip", { name: profile.name }) : <>{primaryAria} <span className="opacity-60">{sendShortcut}</span></>}
              </TooltipContent>
            </Tooltip>
  );
  const focusOnBlank = (e: React.MouseEvent) => e.target === e.currentTarget && input.current?.focus();
  const labelName = askName(profile, fun);
  const showExpandButton = canExpand && voiceState === "idle" && !expanded;
  const hasTopMeta = Boolean(quote) || atts.length > 0;

  const handleEditorEscape = useCallback(() => {
    if (expanded) {
      if (
        voiceDialogOpen ||
        voiceState === "recording" ||
        document.querySelector("[data-voice-dialog], [role=dialog][data-state=open]:not([data-agent-composer-fullscreen]):not([data-minimi-chat]), [role=alertdialog][data-state=open]")
      ) {
        return false;
      }
      setExpanded(false);
      return true;
    }
    if (quote && !textRef.current.trim()) {
      setQuote(null);
      return true;
    }
    return false;
  }, [expanded, voiceDialogOpen, voiceState, quote, setQuote]);

  const toggleExpand = useCallback(() => {
    setExpanded((v) => !v);
  }, []);

  const expandButton = showExpandButton ? (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          aria-label={t("agent.composer.expandAria")}
          data-agent-composer-expand
          onMouseDown={(e) => e.preventDefault()}
          onClick={(e) => {
            e.stopPropagation();
            setExpanded(true);
          }}
          className={cn("achat-expand-btn outline-ring focus-visible:outline-2", below && "is-below")}
        >
          <Maximize2 className="size-[13.5px]" strokeWidth={2} />
        </button>
      </TooltipTrigger>
      <TooltipContent>
        {t("agent.composer.expandAria")} <span className="opacity-60">{expandShortcut}</span>
      </TooltipContent>
    </Tooltip>
  ) : null;

  const editorEl = (
    <ComposerEditor
      ref={input}
      value={text}
      {...spelling}
      onSubmit={handlePrimarySubmit}
      onPasteFiles={addFiles}
      onSlashKeyDown={slash.onKeyDown}
      onEscape={handleEditorEscape}
      onToggleExpand={toggleExpand}
      onCanExpandChange={setCanExpand}
      expanded={expanded}
      phone={phone}
      fullscreenHost={fsHost}
      hasExpandBtn={showExpandButton && !hasTopMeta}
      placeholder={busy ? `Steer ${labelName}…` : chat.sideOf ? t("agent.btw.placeholder") : t("agent.composer.placeholder", { name: labelName })}
      ariaLabel={t("agent.composer.messageAria")}
      disabled={!!notConfigured}
      hidden={voiceState !== "idle"}
      compactStyle={below ? "below" : "card"}
    />
  );

  const shownQuote = useRetainedValue(quote);
  const quoteBar = (
    <SmoothFold open={Boolean(quote)} unmountWhenClosed>
      {shownQuote && (
        <div data-agent-quote className="achat-quote-wrap">
          <div className="achat-quote-bar">
            <CornerDownRight className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" strokeWidth={1.9} aria-hidden="true" />
            <Markdown className="achat-quote-md min-w-0 flex-1 line-clamp-2">{shownQuote}</Markdown>
            <button
              type="button"
              aria-label="Clear quote"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                setQuote(null);
                input.current?.focus();
              }}
              className="achat-quote-x"
            >
              <X className="size-3.5" strokeWidth={2} />
            </button>
          </div>
        </div>
      )}
    </SmoothFold>
  );

  const voiceBarEl = voiceState !== "idle" ? (
    <div
      data-voice-bar
      className={cn(
        "z-10 flex items-center gap-2.5 rounded-2xl",
        expanded ? "flex-1" : "absolute inset-x-2.5 inset-y-2",
      )}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        aria-label="Cancel dictation"
        disabled={voiceState === "transcribing"}
        onClick={(e) => {
          e.stopPropagation();
          cancelDictation();
        }}
        className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground/[0.11] text-foreground transition-colors hover:bg-foreground/[0.18] disabled:opacity-40"
      >
        <X className="size-[16px]" strokeWidth={2.1} />
      </button>
      <div
        className="flex h-6 min-w-0 flex-1 items-center justify-end gap-[3px] overflow-hidden px-1"
        style={{
          WebkitMaskImage: "linear-gradient(90deg, transparent 0%, rgb(0 0 0 / 0.25) 2.5%, rgb(0 0 0 / 0.72) 5%, #000 8%, #000 92%, rgb(0 0 0 / 0.72) 95%, rgb(0 0 0 / 0.25) 97.5%, transparent 100%)",
          maskImage: "linear-gradient(90deg, transparent 0%, rgb(0 0 0 / 0.25) 2.5%, rgb(0 0 0 / 0.72) 5%, #000 8%, #000 92%, rgb(0 0 0 / 0.72) 95%, rgb(0 0 0 / 0.25) 97.5%, transparent 100%)",
        }}
        aria-hidden="true"
      >
        {voiceBars.map((lvl, idx) => {
          const h =
            voiceState === "transcribing"
              ? 4 + Math.round((Math.sin(idx * 0.6) + 1) * 2.5)
              : Math.max(4, Math.min(20, Math.round(4 + lvl * 18)));
          return (
            <span
              key={idx}
              className={cn(
                "w-[2.5px] shrink-0 rounded-full transition-[height,opacity] duration-75",
                voiceState === "transcribing"
                  ? "animate-pulse bg-foreground/55"
                  : lvl > 0.08
                    ? "bg-foreground/90"
                    : "bg-foreground/45",
              )}
              style={{ height: h }}
            />
          );
        })}
      </div>
      <div className="flex shrink-0 items-center gap-1.5">
        <button
          type="button"
          aria-label="Stop and transcribe to composer"
          disabled={voiceState === "transcribing"}
          onClick={(e) => {
            e.stopPropagation();
            void finishDictation(false);
          }}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-foreground/[0.11] text-foreground transition-colors hover:bg-foreground/[0.18] disabled:opacity-50"
        >
          {voiceState === "transcribing" && voiceAction === "stop" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <Square className="size-3 fill-current" />
          )}
        </button>
        <button
          type="button"
          aria-label="Transcribe and send"
          disabled={voiceState === "transcribing"}
          onClick={(e) => {
            e.stopPropagation();
            void finishDictation(true);
          }}
          style={{ color: sendText }}
          className="grid size-8 shrink-0 place-items-center rounded-full bg-highlight transition-opacity hover:brightness-105 disabled:opacity-50"
        >
          {voiceState === "transcribing" && voiceAction === "send" ? (
            <Loader2 className="size-4 animate-spin" />
          ) : (
            <ArrowUp className="size-[17px]" strokeWidth={2.2} />
          )}
        </button>
      </div>
    </div>
  ) : null;

  const fullscreenModal = expanded && typeof document !== "undefined"
    ? createPortal(
        <div
          role="dialog"
          aria-modal="true"
          aria-label={t("agent.composer.messageAria")}
          data-state="open"
          data-agent-composer-fullscreen
          data-kb-open={fsKbOpen ? "" : undefined}
          style={phone && fsVv ? { height: fsVv.h, top: fsVv.top, bottom: "auto" } : undefined}
          className={cn("achat-fs-overlay", hasTopMeta && "has-meta", fsDragging && "outline-2 -outline-offset-2 outline-ring/60")}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes("Files")) {
              e.preventDefault();
              setFsDragging(true);
            }
          }}
          onDragLeave={(e) => {
            if (!e.currentTarget.contains(e.relatedTarget as Node)) setFsDragging(false);
          }}
          onDrop={(e) => {
            e.preventDefault();
            setFsDragging(false);
            if (e.dataTransfer.files.length) addFiles([...e.dataTransfer.files]);
          }}
        >
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                aria-label={t("agent.composer.collapseAria")}
                data-agent-composer-collapse
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => setExpanded(false)}
                className="achat-fs-collapse outline-ring focus-visible:outline-2"
              >
                <Minimize2 className="size-[15px]" strokeWidth={2} />
              </button>
            </TooltipTrigger>
            <TooltipContent side="left">
              {t("agent.composer.collapseAria")} <span className="opacity-60">Esc</span>
            </TooltipContent>
          </Tooltip>

          <div
            className="achat-fs-body"
            onMouseDown={(e) => {
              if (e.target === e.currentTarget) {
                e.preventDefault();
                input.current?.focusEnd();
              }
            }}
          >
            {hasTopMeta && (
              <div className="achat-fs-meta">
                {quoteBar}
                {atts.length > 0 && (
                  <div data-agent-atts className="achat-atts px-0 pt-2">
                    {atts.map((a) => (
                      <AttachmentChip key={"key" in a ? a.key : a.id} a={a} conv={conv?.id} onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined} />
                    ))}
                  </div>
                )}
              </div>
            )}
            <div
              ref={setFsHost}
              data-agent-composer-fs-host
              className="achat-fs-editor achat-cm-stage note-md-editor"
              onMouseDown={(e) => {
                if (e.target === e.currentTarget) {
                  e.preventDefault();
                  input.current?.focusEnd();
                }
              }}
            />
          </div>

          <div className={cn("achat-fs-dock", voiceState !== "idle" && "is-voice")}>
            {slash.menu}
            {voiceState !== "idle" ? (
              voiceBarEl
            ) : (
              <>
                {attachButton}
                {!below && micButton}
                {sendButton}
              </>
            )}
          </div>
        </div>,
        document.body,
      )
    : null;

  if (below) {
    return (
      <div className="achat-composer-below">
        {planBar}
        <div
          data-agent-composer
          className="mchat-pill achat-composer is-below relative"
          onClick={(e) => {
            if (e.target === e.currentTarget) input.current?.focus();
          }}
        >
          {filePicker}
          {!expanded && slash.menu}
          {!expanded && quoteBar}
          {!expanded && atts.length > 0 && (
            <div data-agent-atts className="achat-atts">
              {atts.map((a) => (
                <AttachmentChip key={"key" in a ? a.key : a.id} a={a} conv={conv?.id} onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined} />
              ))}
            </div>
          )}
          <div className="relative flex items-end gap-0.5 px-1.5 py-1.5" onClick={focusOnBlank}>
            {attachButton}
            {editorEl}
            {expandButton}
            {sendButton}
          </div>
        </div>
        <ComposerControlsBar left={miniLeftOptions} right={rightMetaOptions} hasLeft onBlankClick={focusOnBlank} />
        {fullscreenModal}
      </div>
    );
  }

  return (
    <div className="achat-composer-below">
      {planBar}
      <div
        data-agent-composer
        data-winter-snow={showWinterSnow ? "" : undefined}
        className={cn("mchat-pill achat-composer is-card relative", notebookSidebar && "is-notebook", showExpandButton && "has-expand-btn", showWinterSnow && "has-winter-snow")}
        onClick={(e) => {
          if (e.target === e.currentTarget) input.current?.focus();
        }}
      >
        {showWinterSnow && <WinterComposerDecor active={_active} suppressPopover={slash.open || !!planBar} onHide={handleHideWinterSnow} />}
        {filePicker}
        {!expanded && slash.menu}
        {expandButton}
        {!expanded && quoteBar}
        {!expanded && atts.length > 0 && (
          <div data-agent-atts className="achat-atts">
            {atts.map((a) => (
              <AttachmentChip key={"key" in a ? a.key : a.id} a={a} conv={conv?.id} onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined} />
            ))}
          </div>
        )}
        <div className="relative" onClick={focusOnBlank}>
          {editorEl}
          <div className={cn("achat-card-bar", voiceState !== "idle" && "pointer-events-none opacity-0")} onClick={focusOnBlank}>
            <div className="achat-card-primary" onClick={focusOnBlank}>
              {notebookSidebar ? (
                <Popover open={moreOpen} onOpenChange={setMoreOpen}>
                  <PopoverTrigger asChild>
                    <button type="button" data-notebook-more aria-label={t("compose.more")} className="achat-ring grid size-8 shrink-0 place-items-center text-muted-foreground outline-ring hover:text-foreground focus-visible:outline-2">
                      <Plus className="size-[18px]" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent data-notebook-options align="start" side="top" sideOffset={10} className="flex max-h-[var(--radix-popover-content-available-height)] w-56 flex-col overflow-y-auto rounded-xl p-1.5">
                    <button type="button" className="flex min-h-8 items-center gap-2 rounded-lg px-2.5 text-[13px] font-medium hover:bg-accent focus-visible:bg-accent" onClick={() => { setMoreOpen(false); fileInput.current?.click(); }}>
                      <Paperclip className="size-4" />{t("agent.composer.attachAria")}
                    </button>
                    <div className="notebook-session-options my-1 flex flex-col border-y border-border py-1">
                      <AgentSwitcher current={profile} onPick={pickProfile} disabled={busy} avatar={false} className={PILL} />
                      {sessionLeftOptions}
                    </div>
                    <div className="flex items-center justify-between px-1">{micButton}{rightMetaOptions}</div>
                  </PopoverContent>
                </Popover>
              ) : <>{attachButton}<AgentSwitcher current={profile} onPick={pickProfile} disabled={busy} avatar={false} className={PILL} /></>}
              {showModel && <ModelPicker models={models} value={model} onPick={pickModel} className={PILL} onReload={reloadModels} />}
              {primaryModelItem && (
                <ControlPicker
                  control={primaryModelItem.control}
                  onPick={pillPickers.get(primaryModelItem.id)!}
                  disabled={busy}
                  onReload={reloadControls}
                />
              )}
              {notebookSidebar && sessionControls.filter(item => item.category === "thought_level").map(item => (
                <ControlPicker key={item.id} control={item.control} onPick={pillPickers.get(item.id)!} />
              ))}
            </div>
            <div className="achat-card-actions">
              {!notebookSidebar && micButton}
              {sendButton}
            </div>
          </div>
          {!expanded && voiceBarEl}
        </div>
      </div>
      {!notebookSidebar && <ComposerControlsBar left={sessionLeftOptions} right={rightMetaOptions} hasLeft={hasSessionLeft} onBlankClick={focusOnBlank} dimmed={voiceState !== "idle"} />}
      {fullscreenModal}
      <VoiceDictationDialog
        open={voiceDialogOpen}
        selectedModel={sttModel}
        startOnPick={voiceStartOnPick}
        onSelectModel={handleSelectSttModel}
        onStart={(id) => startDictation(id, true)}
        onClose={() => setVoiceDialogOpen(false)}
      />
      {voiceConsent.dialog}
    </div>
  );
}
