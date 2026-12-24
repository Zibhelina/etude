import { ArrowUp, CornerUpRight, Loader2, Mic, Minimize2, Plus, Square } from "lucide-react";
import type { ComposerEditorHandle } from "@/components/agent/composer-editor";
import { t } from "@/lib/i18n";
import { AttachmentChip } from "@/components/agent/message-list";
import { haptic } from "@/lib/haptics";
import { cn } from "@/lib/utils";
import type { Attachment, Conversation, Message } from "@/lib/agent";
import type { Dispatch, JSX, RefObject, SetStateAction } from "react";
import type { VoiceState } from "@/lib/use-dictation";
import type { AgentChat } from "./agent-chat";

interface ComposerTrayProps {
  chat: AgentChat;
  busy: boolean;
  stop: () => Promise<void>;
  canSteer: boolean;
  canSend: boolean;
  unavailable: boolean;
  notConfigured: boolean;
  setAttachOpen: Dispatch<SetStateAction<boolean>>;
  sendInk: string | undefined;
  voiceState: VoiceState;
  toggleMic: () => void;
  expanded: boolean;
  handlePrimarySubmit: () => void;
  handleSubmitTouchEnd: (e: React.TouchEvent<HTMLButtonElement>) => void;
}

export function ComposerTray({ chat, busy, stop, canSteer, canSend, unavailable, notConfigured, setAttachOpen, sendInk, voiceState, toggleMic, expanded, handlePrimarySubmit, handleSubmitTouchEnd }: ComposerTrayProps) {
  return (
    <div className={cn("m-composer-tray", expanded && "is-open")} aria-hidden={!expanded}>
      <div className="m-composer-tray-inner">
      <div className="flex items-center justify-between gap-1.5 pt-2">
          <div className="flex min-w-0 flex-1 items-center gap-1">
            <button
              type="button"
              aria-label="Attach files"
              disabled={!!notConfigured || unavailable}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                haptic("light");
                setAttachOpen(true);
              }}
              className="grid size-9 shrink-0 place-items-center rounded-full text-foreground/75 transition-transform active:scale-90 disabled:opacity-40"
            >
              <Plus className="size-[20px]" strokeWidth={2} />
            </button>
          </div>

          {/* Clean right actions: Mic + Send / Stop / Steer (Permissions & Context live in Agent & controls) */}
          <div className="flex shrink-0 items-center gap-0.5">
            {!busy && (
              <button
                type="button"
                aria-label={voiceState === "recording" ? "Stop dictation" : "Voice input"}
                disabled={voiceState === "transcribing" || !!notConfigured || unavailable}
                onMouseDown={(e) => e.preventDefault()}
                onClick={toggleMic}
                className={cn(
                  "grid size-9 place-items-center rounded-full text-foreground/75 transition-colors disabled:opacity-45",
                  voiceState === "recording" && "text-primary",
                )}
              >
                {voiceState === "transcribing" ? (
                  <Loader2 className="size-[17px] animate-spin text-primary" />
                ) : (
                  <Mic className="size-[18px]" strokeWidth={1.9} />
                )}
              </button>
            )}

            {canSteer ? (
              <button
                type="button"
                aria-label="Steer"
                data-agent-steer-send
                onMouseDown={(e) => e.preventDefault()}
                onTouchEnd={handleSubmitTouchEnd}
                onClick={handlePrimarySubmit}
                style={sendInk ? { color: sendInk } : undefined}
                className="ml-1 grid size-9 place-items-center rounded-full bg-primary transition-transform active:scale-90"
              >
                <CornerUpRight className="size-[18px]" strokeWidth={2.2} />
              </button>
            ) : busy ? (
              <button
                type="button"
                aria-label="Stop"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  haptic("medium");
                  stop();
                }}
                disabled={!!chat.live?.lost}
                style={sendInk ? { color: sendInk } : undefined}
                className="ml-1 grid size-9 place-items-center rounded-full bg-primary transition-transform active:scale-90 disabled:opacity-40"
              >
                <Square className="size-[13px] fill-current" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Send"
                disabled={!canSend}
                onMouseDown={(e) => e.preventDefault()}
                onTouchEnd={handleSubmitTouchEnd}
                onClick={handlePrimarySubmit}
                style={canSend && sendInk ? { color: sendInk } : undefined}
                className="ml-1 grid size-9 place-items-center rounded-full m-ask-send bg-primary text-primary-foreground transition-transform active:scale-90"
              >
                <ArrowUp className="size-[19px]" strokeWidth={2.3} />
              </button>
            )}
          </div>
        </div>
      </div>
      </div>
  );
}

interface FullscreenComposerProps {
  chat: AgentChat;
  conv: (Conversation & { messages: Message[]; }) | null;
  atts: (Attachment | { uploading: string; key: string; })[];
  setAtts: (next: SetStateAction<(Attachment | { uploading: string; key: string; })[]>) => void;
  busy: boolean;
  stop: () => Promise<void>;
  canSteer: boolean;
  canSend: boolean;
  unavailable: boolean;
  notConfigured: boolean;
  setAttachOpen: Dispatch<SetStateAction<boolean>>;
  nativeApp: boolean;
  vp: { height: number; top: number; keyboardOpen: boolean; };
  setFullscreen: Dispatch<SetStateAction<boolean>>;
  setFullscreenHost: Dispatch<SetStateAction<HTMLDivElement | null>>;
  editorRef: RefObject<ComposerEditorHandle | null>;
  sendInk: string | undefined;
  voiceState: VoiceState;
  toggleMic: () => void;
  handlePrimarySubmit: () => void;
  handleSubmitTouchEnd: (e: React.TouchEvent<HTMLButtonElement>) => void;
  voiceDeck: JSX.Element;
}

export function FullscreenComposer({ chat, conv, atts, setAtts, busy, stop, canSteer, canSend, unavailable, notConfigured, setAttachOpen, nativeApp, vp, setFullscreen, setFullscreenHost, editorRef, sendInk, voiceState, toggleMic, handlePrimarySubmit, handleSubmitTouchEnd, voiceDeck }: FullscreenComposerProps) {
  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={t("agent.composer.expandAria")}
      data-agent-composer-fullscreen
      data-phone-fullscreen
      data-kb-open={!nativeApp && vp.keyboardOpen ? "true" : undefined}
      className={cn("achat-fs-overlay m-fs-overlay", atts.length > 0 && "has-meta")}
      style={
        nativeApp
          ? { top: 0, bottom: 0 }
          : {
              top: vp.top,
              height: vp.keyboardOpen ? vp.height : "100dvh",
            }
      }
    >
      <button
        type="button"
        data-agent-composer-collapse
        aria-label={t("agent.composer.collapseAria")}
        title={t("agent.composer.collapseAria")}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => {
          haptic("light");
          setFullscreen(false);
          requestAnimationFrame(() => editorRef.current?.focus());
        }}
        className="m-glass-btn achat-fs-collapse m-fs-collapse"
      >
        <Minimize2 className="size-[16px]" strokeWidth={2.1} />
      </button>

      <div
        className="achat-fs-body"
        onClick={(e) => {
          if (e.target === e.currentTarget) editorRef.current?.focusEnd();
        }}
      >
        {atts.length > 0 && (
          <div className="achat-fs-meta m-fs-meta">
            <div data-agent-atts className="flex flex-wrap items-center gap-2 pr-14">
              {atts.map((a) => (
                <AttachmentChip
                  key={"key" in a ? a.key : a.id}
                  a={a}
                  conv={conv?.id}
                  onRemove={"id" in a ? () => setAtts((x) => x.filter((y) => !("id" in y) || y.id !== a.id)) : undefined}
                />
              ))}
            </div>
          </div>
        )}
        <div ref={setFullscreenHost} className="achat-fs-editor note-md-editor" />
      </div>

      <div className="achat-fs-bottom-fade" aria-hidden="true" />

      <div className={cn("achat-fs-dock m-fs-dock", voiceState !== "idle" && "is-voice")}>
        {voiceState !== "idle" ? (
          voiceDeck
        ) : (
          <>
            <button
              type="button"
              aria-label="Attach files"
              disabled={!!notConfigured || unavailable}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                haptic("light");
                setAttachOpen(true);
              }}
              className="grid size-9 shrink-0 place-items-center rounded-full text-foreground/85 transition-transform active:scale-90 active:bg-foreground/12 disabled:opacity-40"
            >
              <Plus className="size-[20px]" strokeWidth={2} />
            </button>

            {!busy && (
              <button
                type="button"
                aria-label="Voice input"
                onMouseDown={(e) => e.preventDefault()}
                onClick={toggleMic}
                className="grid size-9 shrink-0 place-items-center rounded-full text-foreground/85 transition-transform active:scale-90 active:bg-foreground/12"
              >
                <Mic className="size-[18px]" strokeWidth={1.9} />
              </button>
            )}

            {canSteer ? (
              <button
                type="button"
                aria-label="Steer"
                data-agent-steer-send
                onMouseDown={(e) => e.preventDefault()}
                onTouchEnd={handleSubmitTouchEnd}
                onClick={handlePrimarySubmit}
                style={sendInk ? { color: sendInk } : undefined}
                className="grid size-9 shrink-0 place-items-center rounded-full bg-primary transition-transform active:scale-90"
              >
                <CornerUpRight className="size-[18px]" strokeWidth={2.2} />
              </button>
            ) : busy ? (
              <button
                type="button"
                aria-label="Stop"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  haptic("medium");
                  stop();
                }}
                disabled={!!chat.live?.lost}
                style={sendInk ? { color: sendInk } : undefined}
                className="grid size-9 shrink-0 place-items-center rounded-full bg-primary transition-transform active:scale-90 disabled:opacity-40"
              >
                <Square className="size-[13px] fill-current" />
              </button>
            ) : (
              <button
                type="button"
                aria-label="Send"
                disabled={!canSend}
                onMouseDown={(e) => e.preventDefault()}
                onTouchEnd={handleSubmitTouchEnd}
                onClick={handlePrimarySubmit}
                style={canSend && sendInk ? { color: sendInk } : undefined}
                className={cn(
                  "grid size-9 shrink-0 place-items-center rounded-full transition-[transform,background-color,color,opacity] active:scale-90",
                  canSend ? "bg-primary" : "bg-foreground/12 text-muted-foreground",
                )}
              >
                <ArrowUp className="size-[19px]" strokeWidth={2.3} />
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}
