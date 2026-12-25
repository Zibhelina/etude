// Full-screen mobile Ask experience (Liquid Glass, fully theme-driven):
// - Floating circular glass chrome (= menu, controls/effort or ... overflow)
// - Centered greeting on active theme canvas when empty (or agent banner when set)
// - Morphing floating glass composer: collapsed pill at rest -> 2-row card with attachments,
//   Agent/Model/Effort pill, PermissionPicker, ContextRing, Mic, and Send / Stop / Steer
// - Frosted Effort, Harness, Model & Agent overlay with tactile detent slider
// - Borderless assistant replies with Copy / Read aloud / Undo / More & theme-tinted user bubbles
// - Pull-up-at-bottom radial progress ring that snaps into a solid accent New Chat disc
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Maximize2, Mic, Plus, Square } from "lucide-react";
import { toast } from "sonner";
import { useAgentChat } from "@/components/agent-panel";
import { openAiSettings } from "@/components/agent/helpers";
import { ComposerEditor, type ComposerEditorHandle } from "@/components/agent/composer-editor";
import { t, useI18n } from "@/lib/i18n";
import { useAiConsent } from "@/components/ai-consent";
import { AttachmentChip, LiveView, MessageView, ProfileContext, useReadableOn, YouContext } from "@/components/agent/message-list";
import { RichContext } from "@/components/agent-rich";
import { ActionSheet, useSheetDetent } from "@/components/phone-shell";
import { Logo } from "@/components/logo";
import { PhoneAskStarters, takePhoneAskTool } from "./phone-ask-starters";
import { PhoneAskAttach } from "@/components/phone-ask-attach";
import { askOriginLines, clearAskOrigin, useAskOrigin } from "@/components/phone-ask-context";
import { PhoneAskHistory } from "@/components/phone-ask-history";
import { askBlock, PhoneAskBlocked, PhoneAskOriginChip, PhoneAskRemoteBanner, PhoneAskRetry, useOnline } from "@/components/phone-ask-states";
import { api } from "@/lib/api";
import { launchAsks } from "@/lib/consent-launch";
import { useScreenLines } from "@/lib/screen";
import { usePhoneViewport } from "@/lib/phone";
import { haptic } from "@/lib/haptics";
import { serverless } from "@/lib/native";
import { isNativeApp } from "@/lib/platform";
import { useRemoteAgent } from "@/lib/remote-agent";
import { EtudeImg } from "@/lib/local-url";
import { mediaUrl } from "@/lib/agent-profiles";
import { getSavedSttModel, getSavedTtsModel, getSavedTtsVoice, isDirectSttModel, isLocalSttModel, saveTtsModel, saveTtsVoice } from "@/lib/voice-dictation";
import type { UserContent } from "@/lib/agent";
import { cn } from "@/lib/utils";
import "./phone-notebook-ask-rework.css";
import "./phone-etudex-parity.css";
import { ControlsOverlay } from "./phone-ask/controls-overlay";
import { ReadAloudSheet, VoiceDictationSheet } from "./phone-ask/voice-sheets";
import { PullNewChatCue } from "./phone-ask/pull-new-chat";
import { PhoneMessageLog } from "./phone-ask/message-log";
import { useRemoteHostRetry } from "./phone-ask/use-remote-host-retry";
import { openRemoteHostSettings } from "./phone-ask/model";
import { useAskLabels } from "./phone-ask/use-ask-labels";
import { usePullNewChat } from "./phone-ask/use-pull-new-chat";
import { useVoiceInput } from "./phone-ask/use-voice-input";
import { useComposerDrag } from "./phone-ask/use-composer-drag";
import { AskEmptyState, AskTopBar, RenameChatDialog } from "./phone-ask/page-parts";
import { ComposerTray, FullscreenComposer } from "./phone-ask/composer-parts";
import { useChatMenu } from "./phone-ask/use-chat-menu";
import { useStickToBottom } from "./phone-ask/use-stick-to-bottom";
import { useComposerSubmit } from "./phone-ask/use-composer-submit";
import { BackgroundTasksSheet } from "./phone-ask/background-tasks-sheet";
import { ChatLoading } from "./phone-ask/chat-loading";
import { LiveVoiceDeck } from "./phone-ask/live-voice-deck";

const NATIVE_ATTACH = isNativeApp() ? "image/*,application/pdf,text/*,.md,.csv,.json,.apkg" : undefined;

export function PhoneAskPage({
  onChanged,
  onProfile,
}: {
  onChanged(final: boolean): void;
  onProfile?(id: string | null): void;
}) {
  const chat = useAgentChat({
    onClose: () => {},
    onChanged,
    takeAsk: true,
    active: true,
    lastWith: true,
  });
  const {
    conv,
    convLoading,
    models,
    model,
    showModel,
    profile,
    profiles,
    text,
    setText,
    atts,
    setAtts,
    busy,
    live,
    scroller,
    fileInput,
    stick,
    openConv,
    pickModel,
    addFiles,
    send,
    stop,
    steer,
    canSteer,
    canSend,
    answer,
    answerQuestion,
    undo,
    edit,
    rename,
    removeConv,
    touchConv,
    readiness,
    pickProfile,
    unavailable,
    notConfigured,
    messages,
    empty,
    suggest,
    controls,
    pickControl,
    usage,
    reloadModels,
    reloadControls,
  } = chat;

  useI18n();
  const origin = useAskOrigin();
  useScreenLines("phone-ask-origin", useMemo(() => askOriginLines(origin), [origin]));
  const block = askBlock(readiness, useOnline());
  const [historyOpen, setHistoryOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const photoInput = useRef<HTMLInputElement>(null);
  const newChat = useCallback(() => {
    clearAskOrigin();
    void openConv(null);
  }, [openConv]);
  const nativeApp = isNativeApp();
  const remote = useRemoteAgent();
  const remoteUnavailable = !!remote.url && (remote.status === "offline" || remote.status === "checking");
  const hideComposer = empty && !remoteUnavailable && (block === "off" || block === "unconfigured");
  const consent = useAiConsent();
  const confirmAiRef = useRef(consent.confirm);
  confirmAiRef.current = consent.confirm;
  const confirmAi = useCallback(
    (providers: (string | null | undefined)[], action: () => void, ask = false) => {
      confirmAiRef.current(providers, action, ask);
    },
    [],
  );
  const [retryingHost, setRetryingHost] = useState(false);
  const vp = usePhoneViewport(!nativeApp);
  const [focused, setFocused] = useState(false);
  const [composerOverride, setComposerOverride] = useState<"open" | "closed" | null>(null);
  const [canExpand, setCanExpand] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const [fullscreenHost, setFullscreenHost] = useState<HTMLDivElement | null>(null);
  const fullscreenRef = useRef(false);
  fullscreenRef.current = fullscreen;
  const attsRef = useRef(atts);
  attsRef.current = atts;
  const editorRef = useRef<ComposerEditorHandle>(null);
  const composerRef = useRef<HTMLDivElement>(null);
  const composerDrag = useRef<{ x: number; y: number; active: boolean; dir: "up" | "down" | null; fired: boolean; dragY: number; raf: number } | null>(null);
  const [controlsOpen, setControlsOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [bgTasksOpen, setBgTasksOpen] = useState(false);
  const bgSheet = useSheetDetent({ open: bgTasksOpen, onClose: () => setBgTasksOpen(false) });
  const [renaming, setRenaming] = useState(false);
  const [renameDraft, setRenameDraft] = useState("");
  const [sttModel, setSttModel] = useState<string | null>(() => {
    const saved = getSavedSttModel();
    return saved && !isLocalSttModel(saved) && !isDirectSttModel(saved) ? saved : null;
  });
  const [ttsModel, setTtsModel] = useState<string | null>(() => getSavedTtsModel());
  const [ttsVoice, setTtsVoice] = useState<string | null>(() => getSavedTtsVoice());
  const [ttsSheetOpen, setTtsSheetOpen] = useState(false);
  const pendingTtsPlayRef = useRef<((model: string, voice: string | null, confirmed?: boolean) => void) | null>(null);
  const openTtsSheet = useCallback((playAfter?: (model: string, voice: string | null, confirmed?: boolean) => void) => {
    pendingTtsPlayRef.current = playAfter ?? null;
    setTtsSheetOpen(true);
  }, []);
  const handleSaveTts = useCallback((model: string, voice: string | null, playNow: boolean) => {
    saveTtsModel(model);
    saveTtsVoice(voice);
    setTtsModel(model);
    setTtsVoice(voice);
    const cb = pendingTtsPlayRef.current;
    pendingTtsPlayRef.current = null;
    if (playNow && cb) cb(model, voice, true);
  }, []);
  const textRef = useRef(text);
  textRef.current = text;
  const [voiceSheetOpen, setVoiceSheetOpen] = useState(false);
  const [voiceStartPrompt, setVoiceStartPrompt] = useState(false);

  // Consume the Home sheet action once, after the full composer has mounted.
  const attachRequested = useRef(false);
  useEffect(() => {
    const tool = takePhoneAskTool();
    if (tool === "model") setControlsOpen(true);
    if (tool === "history") setHistoryOpen(true);
    if (tool === "voice") {
      setVoiceStartPrompt(true);
      setVoiceSheetOpen(true);
    }
    if (tool === "attach") attachRequested.current = true;
  }, []);
  useEffect(() => {
    if (!attachRequested.current || notConfigured || unavailable) return;
    attachRequested.current = false;
    setAttachOpen(true);
  }, [notConfigured, unavailable]);

  const [pullReady, setPullReady] = useState(false);
  const pullStart = useRef<number | null>(null);
  const pullVibrated = useRef(false);
  const pullProgressRef = useRef(0);
  const pullReadyRef = useRef(false);
  const pullRafRef = useRef(0);
  const pullWrapRef = useRef<HTMLDivElement>(null);
  const pullRingRef = useRef<SVGCircleElement>(null);
  const logRef = useRef<HTMLDivElement>(null);
  const userTouchingRef = useRef(false);
  const settlingUntilRef = useRef(0);
  const sendInk = useReadableOn("--primary");

  const { retryRemoteHost } = useRemoteHostRetry({ onProfile, profile, openConv, remote, confirmAi, retryingHost, setRetryingHost });

  const { activeEffortLabel, activeModelLabel, profileName, activeModelInfo, harnessControl, effortControl, modelControl, extraControls, external } = useAskLabels({ models, model, profile, messages, controls });

  const { onTouchStartScroll, onTouchMoveScroll, onTouchEndScroll, resetPullCue } = usePullNewChat({ busy, scroller, empty, newChat, setPullReady, pullStart, pullVibrated, pullProgressRef, pullReadyRef, pullRafRef, pullWrapRef, pullRingRef, userTouchingRef, settlingUntilRef });

  const { voiceState, voice, cancelDictation, finishDictation, toggleMic, handleSelectSttModel, startDictation } = useVoiceInput({ chat, setText, busy, suggest, confirmAi, setFocused, setComposerOverride, setFullscreen, fullscreenRef, editorRef, sttModel, setSttModel, textRef, setVoiceSheetOpen, setVoiceStartPrompt });

  const { expanded, onComposerTouchStart, onComposerTouchMove, onComposerTouchEnd } = useComposerDrag({ text, atts, focused, setFocused, composerOverride, setComposerOverride, editorRef, composerRef, composerDrag, pullRafRef, voiceState });
  // Ask the last question again: the chat goes back to it and a new reply takes the old one's place.
  const lastAsked = useMemo(() => {
    for (let i = messages.length - 1; i >= 0; i--) if (messages[i].role === "user") return messages[i];
    return null;
  }, [messages]);
  const canRegenerate = !busy && readiness.status === "ready" && !!(lastAsked?.content as UserContent | undefined)?.text.trim();
  const regenerate = useCallback(() => {
    if (!lastAsked) return;
    stick.current = true;
    edit(lastAsked, (lastAsked.content as UserContent).text);
  }, [lastAsked, edit, stick]);

  const reviewConsent = useCallback(() => {
    void api.aiConsent().then(
      (status) => confirmAi(launchAsks(status, []), readiness.retry, true),
      (e: Error) => toast.error(e.message),
    );
  }, [confirmAi, readiness.retry]);

  const host = useMemo(() => ({ conv: conv?.id ?? "", send: suggest }), [conv?.id, suggest]);

  const { chatMenuGroups } = useChatMenu({ chat, conv, removeConv, newChat, setControlsOpen, setBgTasksOpen, setRenaming, setRenameDraft, sttModel, ttsModel, ttsVoice, openTtsSheet, setVoiceSheetOpen, setVoiceStartPrompt, activeEffortLabel, activeModelLabel });

  useStickToBottom({ conv, convLoading, scroller, stick, logRef, settlingUntilRef });

  const { handlePrimarySubmit } = useComposerSubmit({ send, steer, canSteer, canSend, setFocused, setComposerOverride, setFullscreen, editorRef });

  // A deck or note fills in its own name when it opens Ask; until the person adds to it, the suggestions still help.
  const draft = text.trim();
  const untouched = !draft || (!!origin?.title && (draft === `${origin.title}:` || draft === `Help me outline "${origin.title}"`));

  const showExpandBtn = expanded && canExpand && !fullscreen && voiceState === "idle" && !notConfigured && !unavailable;
  const showRemoteBanner =
    !empty &&
    remoteUnavailable &&
    (unavailable || block === "agent" || block === "error" || block === "unconfigured" || block === "off");
  const composerPlaceholder = unavailable
    ? remote.url && remote.status === "checking"
      ? "Connecting to host…"
      : remote.url && remote.status === "offline"
        ? "Remote host offline"
        : !remote.url && serverless()
          ? "Connect host to chat"
          : "Desktop only"
    : busy
      ? `Steer ${profileName}…`
      : empty
        ? "Ask Etudex anything…"
        : "Send a message";

  const handleSubmitTouchEnd = useCallback(
    (e: React.TouchEvent<HTMLButtonElement>) => {
      const d = composerDrag.current;
      const touch = e.changedTouches[0];
      if (d?.active || (d && touch && Math.hypot(touch.clientX - d.x, touch.clientY - d.y) >= 14)) return;
      if (e.cancelable) e.preventDefault();
      handlePrimarySubmit();
    },
    [handlePrimarySubmit],
  );

  const voiceDeck = (
    <LiveVoiceDeck
      transcribing={voiceState === "transcribing"}
      action={voice.sending ? "send" : "stop"}
      startedAt={voice.startedAt}
      levels={voice.levels}
      sendInk={sendInk}
      onCancel={cancelDictation}
      onFinish={(send) => void finishDictation(send)}
    />
  );

  return (
    <ProfileContext.Provider value={profile}>
      {chat.consentDialog}
      {consent.dialog}
      <div
        data-phone-ask
        data-empty={empty ? "true" : "false"}
        className="m-ask-chat fixed inset-x-0 flex flex-col overflow-hidden bg-background text-foreground overscroll-none"
        style={
          nativeApp
            ? { top: 0, bottom: 0 }
            : {
                top: vp.top,
                height: vp.keyboardOpen ? vp.height : "100dvh",
              }
        }
      >
        {/* Top frameless 3-column chrome over tight safe-area cap */}
        <AskTopBar
          chat={chat}
          setHistoryOpen={setHistoryOpen}
          newChat={newChat}
          setControlsOpen={setControlsOpen}
          setMenuOpen={setMenuOpen}
          setBgTasksOpen={setBgTasksOpen}
          activeModelLabel={activeModelLabel}
        />

        {/* Main conversation scroll area */}
        <div
          ref={scroller}
          data-agent-scroll
          onClick={() => {
            if (composerOverride === "open") setComposerOverride(null);
          }}
          onTouchStart={onTouchStartScroll}
          onTouchMove={onTouchMoveScroll}
          onTouchEnd={() => {
            userTouchingRef.current = false;
            onTouchEndScroll();
          }}
          onTouchCancel={() => {
            userTouchingRef.current = false;
            onTouchEndScroll();
          }}
          onWheel={() => {
            settlingUntilRef.current = 0;
          }}
          onScroll={(e) => {
            const el = e.currentTarget;
            const atBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 48;
            if (performance.now() < settlingUntilRef.current && !userTouchingRef.current) {
              if (!atBottom) el.scrollTop = el.scrollHeight;
              stick.current = true;
              return;
            }
            stick.current = atBottom;
            // If the user scrolls upward away from the bottom, dismiss any pull-up cue immediately.
            if (!atBottom && pullProgressRef.current > 0) {
              resetPullCue();
            }
          }}
          className={cn(
            "flex min-h-0 flex-1 flex-col overflow-x-hidden overflow-y-auto overscroll-x-none overscroll-y-contain px-4 pt-[calc(5.2rem+env(safe-area-inset-top))]",
            hideComposer ? "pb-[max(24px,env(safe-area-inset-bottom))]" : "pb-2",
          )}
        >
          {convLoading ? (
            <ChatLoading />
          ) : empty ? (
            block && block !== "agent" && !(remoteUnavailable && (unavailable || block === "error" || block === "unconfigured" || block === "off")) ? (
              <PhoneAskBlocked kind={block} onSettings={openAiSettings} onRetry={readiness.retry} onConsent={reviewConsent} />
            ) : unavailable || block === "agent" || (remoteUnavailable && (block === "error" || block === "unconfigured" || block === "off")) ? (
              <AskEmptyState
                profile={profile}
                profiles={profiles}
                pickProfile={pickProfile}
                remote={remote}
                retryingHost={retryingHost}
                sendInk={sendInk}
                retryRemoteHost={retryRemoteHost}
                profileName={profileName}
              />
            ) : profile.banner && profile.available ? (
              <div className="agent-rise my-auto w-full py-3" data-agent-empty>
                <EtudeImg src={mediaUrl(profile.banner)} alt={profileName} draggable={false} className="agent-banner" />
              </div>
            ) : (
              <div className="m-reveal mx-auto mt-auto flex w-full max-w-[608px] flex-col px-0.5 pb-1.5 text-left" data-agent-empty data-ask-welcome="etudex">
                <div className="mb-3.5 ml-1 text-muted-foreground/85" aria-hidden="true">
                  <Logo className="size-11 text-current" />
                </div>
                <h1 className="mb-2 px-1.5 text-[20px] leading-[1.3] font-[580] tracking-[-0.028em] text-foreground">
                  How can I help today?
                </h1>
                {!convLoading && voiceState === "idle" && untouched && (
                  <div data-ask-starters data-no-swipe className="flex flex-col">
                    <PhoneAskStarters
                      origin={origin}
                      onPick={(prompt) => {
                        haptic("light");
                        setText(prompt);
                        setComposerOverride("open");
                        requestAnimationFrame(() => editorRef.current?.focus());
                      }}
                    />
                  </div>
                )}
              </div>
            )
          ) : (
            <RichContext.Provider value={host}>
              <YouContext.Provider value>
                <div ref={logRef} key={conv?.id ?? "live"} className="m-reveal mx-auto flex w-full max-w-[608px] flex-1 flex-col gap-5" data-agent-log>
                  <PhoneMessageLog
                    messages={messages}
                    convId={conv!.id}
                    hasLive={!!live}
                    groups={models?.groups}
                    onUndo={undo}
                    onRegenerate={canRegenerate ? regenerate : undefined}
                    ttsModel={ttsModel}
                    ttsVoice={ttsVoice}
                    onConfigureTts={openTtsSheet}
                    onConfirmAi={confirmAi}
                  />
                  {live && (
                    <>
                      {live.user && <MessageView m={live.user} conv={conv?.id ?? ""} />}
                      <LiveView live={live} onAnswer={answer} onAnswerQuestion={answerQuestion} />
                      {live.error && !busy && canRegenerate && <PhoneAskRetry onRetry={regenerate} />}
                    </>
                  )}
                </div>
              </YouContext.Provider>
            </RichContext.Provider>
          )}
        </div>

        <input ref={fileInput} type="file" multiple hidden accept={NATIVE_ATTACH} onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />
        <input ref={photoInput} type="file" multiple hidden accept="image/*" onChange={(e) => { addFiles([...(e.target.files ?? [])]); e.target.value = ""; }} />

        {/* Floating morphing glass composer: ONE persistent, unmoving textarea so iOS opens the keyboard on tap #1 */}
        {!hideComposer && <div
          className={cn(
            "relative shrink-0 touch-none overscroll-none px-3.5 pt-1",
            !nativeApp && vp.keyboardOpen ? "pb-2" : "pb-[max(32px,env(safe-area-inset-bottom))]",
          )}
          data-agent-composer-wrap
          data-above-keyboard
        >
          {!empty && !busy && (
            <PullNewChatCue
              ready={pullReady}
              wrapRef={pullWrapRef}
              ringRef={pullRingRef}
            />
          )}
          {showRemoteBanner ? (
            <PhoneAskRemoteBanner
              remote={remote}
              retrying={retryingHost}
              onRetry={retryRemoteHost}
              onSettings={openRemoteHostSettings}
            />
          ) : (
            !empty && block && (
              <PhoneAskBlocked kind={block} compact onSettings={openAiSettings} onRetry={readiness.retry} onConsent={reviewConsent} />
            )
          )}
          {origin && !block && !showRemoteBanner && voiceState === "idle" && <PhoneAskOriginChip origin={origin} onClear={clearAskOrigin} />}

          <div
            ref={composerRef}
            data-agent-composer
            className={cn(
              "m-composer mx-auto max-w-md touch-none overscroll-none",
              expanded ? "is-expanded" : "is-collapsed",
              showExpandBtn && "has-expand",
              voiceState !== "idle" && "is-voice",
            )}
            onTouchStart={onComposerTouchStart}
            onTouchMove={onComposerTouchMove}
            onTouchEnd={onComposerTouchEnd}
            onTouchCancel={onComposerTouchEnd}
            onClick={(e) => {
              if (e.target === e.currentTarget) {
                setComposerOverride(null);
                editorRef.current?.focus();
              }
            }}
          >
            {showExpandBtn && (
              <button
                type="button"
                data-agent-composer-expand
                aria-label={t("agent.composer.expandAria")}
                title={t("agent.composer.expandAria")}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  haptic("light");
                  setFullscreen(true);
                }}
                className="achat-expand-btn m-composer-expand-btn"
              >
                <Maximize2 className="size-[14px]" strokeWidth={2.1} />
              </button>
            )}

            {atts.length > 0 && (
              <div data-agent-atts className={cn("mb-2 flex flex-wrap items-center gap-2", showExpandBtn && "pr-10")}>
                {atts.map((a) => (
                  <AttachmentChip
                    key={"key" in a ? a.key : a.id}
                    a={a}
                    conv={conv?.id}
                    onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined}
                  />
                ))}
              </div>
            )}

            {/* Main input row: persistent live-Markdown CodeMirror editor so iOS opens the keyboard on tap #1 */}
            <div className={cn("m-composer-row relative flex items-center", expanded ? "min-h-[26px]" : "min-h-[38px]")}>
              <ComposerEditor
                ref={editorRef}
                value={text}
                onChange={(next) => {
                  if (composerOverride === "closed") setComposerOverride(null);
                  setText(next);
                }}
                onFocusChange={(f) => {
                  if (f) {
                    setComposerOverride(null);
                    setFocused(true);
                  } else if (!fullscreenRef.current && !textRef.current.trim() && attsRef.current.length === 0) {
                    setFocused(false);
                    setComposerOverride(null);
                  }
                }}
                onSubmit={handlePrimarySubmit}
                onPasteFiles={addFiles}
                onEscape={() => {
                  if (fullscreenRef.current) {
                    setFullscreen(false);
                    return true;
                  }
                  return false;
                }}
                onToggleExpand={() => {
                  if (fullscreenRef.current || canExpand) setFullscreen((v) => !v);
                }}
                onCanExpandChange={setCanExpand}
                expanded={fullscreen}
                phone
                fullscreenHost={fullscreenHost}
                hasExpandBtn={showExpandBtn && atts.length === 0}
                placeholder={composerPlaceholder}
                ariaLabel="Message"
                disabled={!!notConfigured || unavailable}
                hidden={voiceState !== "idle" && !fullscreen}
                compactStyle={expanded ? "phone-expanded" : "phone-pill"}
                className={cn(
                  "m-composer-input min-w-0 flex-1",
                  text.includes("\n") || text.length > 80 || canExpand ? "touch-pan-y" : "touch-none",
                )}
              />

              <button
                type="button"
                aria-label="Attach files"
                aria-hidden={expanded || voiceState !== "idle"}
                tabIndex={expanded || voiceState !== "idle" ? -1 : 0}
                disabled={!!notConfigured || unavailable}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  haptic("light");
                  setAttachOpen(true);
                }}
                className={cn(
                  "absolute left-0 grid size-9 place-items-center rounded-full text-foreground/85 transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 active:bg-foreground/12",
                  expanded || voiceState !== "idle"
                    ? "pointer-events-none translate-y-4 scale-75 opacity-0 disabled:opacity-0"
                    : "translate-y-0 scale-100 opacity-100 disabled:opacity-40",
                )}
              >
                <Plus className="size-[21px]" strokeWidth={2} />
              </button>

              {busy ? (
                <button
                  type="button"
                  aria-label="Stop"
                  aria-hidden={expanded || voiceState !== "idle"}
                  tabIndex={expanded || voiceState !== "idle" ? -1 : 0}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    haptic("rigid");
                    stop();
                  }}
                  style={sendInk ? { color: sendInk } : undefined}
                  className={cn(
                    "absolute right-0 grid size-9 place-items-center rounded-full bg-primary transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90",
                    expanded || voiceState !== "idle"
                      ? "pointer-events-none translate-y-4 scale-75 opacity-0"
                      : "translate-y-0 scale-100 opacity-100",
                  )}
                >
                  <Square className="size-3.5 fill-current" />
                </button>
              ) : (
                <button
                  type="button"
                  aria-label="Voice input"
                  aria-hidden={expanded || voiceState !== "idle"}
                  tabIndex={expanded || voiceState !== "idle" ? -1 : 0}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={(e) => {
                    e.stopPropagation();
                    haptic("light");
                    toggleMic();
                  }}
                  className={cn(
                    "absolute right-0 grid size-9 place-items-center rounded-full text-foreground/85 transition-[opacity,transform] duration-[280ms] ease-[cubic-bezier(0.22,1,0.36,1)] active:scale-90 active:bg-foreground/12",
                    expanded || voiceState !== "idle"
                      ? "pointer-events-none translate-y-4 scale-75 opacity-0"
                      : "translate-y-0 scale-100 opacity-100",
                  )}
                >
                  <Mic className="size-[20px]" strokeWidth={1.9} />
                </button>
              )}

            </div>

            {voiceState !== "idle" && !fullscreen && voiceDeck}

            {/* Smooth 120Hz grid-row morph tray */}
            <ComposerTray
              chat={chat}
              busy={busy}
              stop={stop}
              canSteer={canSteer}
              canSend={canSend}
              unavailable={unavailable}
              notConfigured={notConfigured}
              setAttachOpen={setAttachOpen}
              sendInk={sendInk}
              voiceState={voiceState}
              toggleMic={toggleMic}
              expanded={expanded}
              handlePrimarySubmit={handlePrimarySubmit}
              handleSubmitTouchEnd={handleSubmitTouchEnd}
            />
          </div>
        </div>}

        {/* Distraction-free fullscreen live-Markdown composer portal (Liquid Glass floating controls) */}
        {fullscreen &&
          typeof document !== "undefined" &&
          createPortal(
            <FullscreenComposer
              chat={chat}
              conv={conv}
              atts={atts}
              setAtts={setAtts}
              busy={busy}
              stop={stop}
              canSteer={canSteer}
              canSend={canSend}
              unavailable={unavailable}
              notConfigured={notConfigured}
              setAttachOpen={setAttachOpen}
              nativeApp={nativeApp}
              vp={vp}
              setFullscreen={setFullscreen}
              setFullscreenHost={setFullscreenHost}
              editorRef={editorRef}
              sendInk={sendInk}
              voiceState={voiceState}
              toggleMic={toggleMic}
              handlePrimarySubmit={handlePrimarySubmit}
              handleSubmitTouchEnd={handleSubmitTouchEnd}
              voiceDeck={voiceDeck}
            />,
            document.body,
          )}

        {/* Clean 2-Level Agent & Controls Sheet + Full-Height Searchable Model Picker */}
        <ControlsOverlay
          open={controlsOpen}
          onClose={() => setControlsOpen(false)}
          vp={vp}
          modelLabel={activeModelLabel}
          modelProviderLabel={activeModelInfo.provider}
          harnessControl={harnessControl}
          effortControl={effortControl}
          modelControl={modelControl}
          extraControls={extraControls}
          showBuiltinModels={showModel}
          builtinModels={models}
          builtinModelValue={model}
          onPickBuiltinModel={pickModel}
          onPickControl={pickControl}
          onReloadModels={reloadModels}
          onReloadControls={reloadControls}
          profiles={profiles.profiles}
          currentProfile={profile}
          onPickProfile={(id) => pickProfile(id)}
          usage={usage}
          canCompact={!empty && !busy && !unavailable && !notConfigured}
          onCompactThread={() => {
            setControlsOpen(false);
            suggest("/compact");
          }}
          external={external ? profileName : undefined}
          notConfigured={!!notConfigured}
          busy={busy}
        />

        {/* Voice dictation model & OpenRouter key sheet */}
        <VoiceDictationSheet
          open={voiceSheetOpen}
          onClose={() => setVoiceSheetOpen(false)}
          selectedModel={sttModel}
          onSelectModel={handleSelectSttModel}
          onStartDictation={(modelId) => startDictation(modelId, true)}
          startPrompt={voiceStartPrompt}
        />

        {/* Read aloud (TTS) model, voice & OpenRouter key sheet */}
        <ReadAloudSheet
          open={ttsSheetOpen}
          onClose={() => {
            pendingTtsPlayRef.current = null;
            setTtsSheetOpen(false);
          }}
          selectedModel={ttsModel}
          selectedVoice={ttsVoice}
          onSave={handleSaveTts}
          playOnConfirm={!!pendingTtsPlayRef.current}
        />

        <PhoneAskHistory
          open={historyOpen}
          onClose={() => setHistoryOpen(false)}
          vp={vp}
          activeId={conv?.id ?? null}
          onPick={(id) => {
            haptic("light");
            setHistoryOpen(false);
            clearAskOrigin();
            void openConv(id);
          }}
          onChanged={touchConv}
          onRemove={removeConv}
        />

        <PhoneAskAttach
          open={attachOpen}
          onClose={() => setAttachOpen(false)}
          vp={vp}
          onPhotos={() => photoInput.current?.click()}
          onFiles={() => fileInput.current?.click()}
          onAdd={addFiles}
        />

        {/* Chat options ActionSheet */}
        <ActionSheet
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          title={conv?.title || "Chat"}
          description={activeEffortLabel ? `${activeModelLabel} · ${activeEffortLabel}` : activeModelLabel}
          groups={chatMenuGroups}
        />

        {/* Background tasks sheet (moved out of composer area into top-right ... menu) */}
        {bgTasksOpen && typeof document !== "undefined" && createPortal(
          <BackgroundTasksSheet chat={chat} setBgTasksOpen={setBgTasksOpen} bgSheet={bgSheet} />,
          document.body,
        )}

        {/* Inline rename dialog (portaled so overflow-hidden never clips it) */}
        {renaming && typeof document !== "undefined" && createPortal(
          <RenameChatDialog rename={rename} setRenaming={setRenaming} renameDraft={renameDraft} setRenameDraft={setRenameDraft} sendInk={sendInk} />,
          document.body,
        )}
      </div>
    </ProfileContext.Provider>
  );
}
