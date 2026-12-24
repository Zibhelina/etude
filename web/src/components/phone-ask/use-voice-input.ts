import { useCallback } from "react";
import { toast } from "sonner";
import type { ComposerEditorHandle } from "@/components/agent/composer-editor";
import { asksAiConsent, consentProvider } from "@/components/ai-consent";
import { haptic } from "@/lib/haptics";
import { getSavedLocalSttUrl, isDirectSttModel, isLocalSttModel, RECOMMENDED_STT_IDS, saveSttModel, sttProviderId } from "@/lib/voice-dictation";
import { useDictation } from "@/lib/use-dictation";
import type { Dispatch, RefObject, SetStateAction } from "react";
import type { AgentChat } from "./agent-chat";

const VOICE_BAR_COUNT = 36;

interface VoiceInputInput {
  chat: AgentChat;
  setText: (next: SetStateAction<string>) => void;
  busy: boolean;
  suggest: (t: string) => void;
  confirmAi: (providers: (string | null | undefined)[], action: () => void, ask?: boolean) => void;
  setFocused: Dispatch<SetStateAction<boolean>>;
  setComposerOverride: Dispatch<SetStateAction<"open" | "closed" | null>>;
  setFullscreen: Dispatch<SetStateAction<boolean>>;
  fullscreenRef: RefObject<boolean>;
  editorRef: RefObject<ComposerEditorHandle | null>;
  sttModel: string | null;
  setSttModel: Dispatch<SetStateAction<string | null>>;
  textRef: RefObject<string>;
  setVoiceSheetOpen: Dispatch<SetStateAction<boolean>>;
  setVoiceStartPrompt: Dispatch<SetStateAction<boolean>>;
}

export function useVoiceInput({ chat, setText, busy, suggest, confirmAi, setFocused, setComposerOverride, setFullscreen, fullscreenRef, editorRef, sttModel, setSttModel, textRef, setVoiceSheetOpen, setVoiceStartPrompt }: VoiceInputInput) {
  const handleSelectSttModel = useCallback((id: string) => {
    saveSttModel(id);
    setSttModel(id);
  }, []);

  const voice = useDictation({
    bars: VOICE_BAR_COUNT,
    levelMs: 58,
    owner: chat.dictationOwner,
    model: () => (sttModel && !isLocalSttModel(sttModel) && !isDirectSttModel(sttModel) ? sttModel : RECOMMENDED_STT_IDS[0]),
    onStart: () => {
      haptic("medium");
      if (!fullscreenRef.current) setFocused(false);
      editorRef.current?.blur();
    },
    onStartError: (e) => {
      haptic("error");
      toast.error("Couldn't start dictation", { description: (e as Error).message || "Microphone access was denied." });
    },
    onSilent: (what) => toast(what === "audio" ? "Didn't catch any audio" : "No speech detected"),
    onText: (transcript, autoSend) => {
      haptic("success");
      const combined = textRef.current.trim() ? `${textRef.current.trimEnd()} ${transcript}` : transcript;
      if (autoSend && !busy) {
        setFullscreen(false);
        setComposerOverride(null);
        setFocused(false);
        editorRef.current?.blur();
        suggest(combined);
      } else {
        setText(combined);
        setComposerOverride("open");
        setFocused(true);
        requestAnimationFrame(() => editorRef.current?.focusEnd());
      }
    },
    onError: (e, retry) => {
      const provider = asksAiConsent() ? consentProvider(e) : null;
      if (provider) {
        confirmAi([provider], retry, true);
        return;
      }
      haptic("error");
      const err = e as Error & { needsKey?: boolean };
      if (err.needsKey) {
        toast.error("Add your OpenRouter API key to dictate");
        setVoiceStartPrompt(true);
        setVoiceSheetOpen(true);
      } else {
        toast.error("Transcription failed", { description: err.message });
      }
    },
  });
  const { state: voiceState, begin: beginRecording } = voice;
  const cancelDictation = () => {
    haptic("soft");
    voice.cancel();
  };
  const finishDictation = (autoSend: boolean) => {
    haptic(autoSend ? "medium" : "light");
    return voice.finish(autoSend);
  };

  const startDictation = useCallback((modelOverride?: string, confirmed = false) => {
    const raw = modelOverride || sttModel;
    const chosen = raw && !isLocalSttModel(raw) && !isDirectSttModel(raw) ? raw : null;
    if (!chosen) {
      setVoiceStartPrompt(true);
      setVoiceSheetOpen(true);
      return;
    }
    if (voiceState !== "idle") return;
    const provider = confirmed ? null : sttProviderId(chosen, getSavedLocalSttUrl());
    if (provider) {
      confirmAi([provider], () => void beginRecording());
      return;
    }
    void beginRecording();
  }, [sttModel, voiceState, confirmAi, beginRecording]);

  const toggleMic = () => {
    if (voiceState === "recording") {
      void finishDictation(false);
      return;
    }
    if (voiceState === "transcribing") return;
    const chosen = sttModel && !isLocalSttModel(sttModel) && !isDirectSttModel(sttModel) ? sttModel : null;
    if (!chosen) {
      setVoiceStartPrompt(true);
      setVoiceSheetOpen(true);
      return;
    }
    startDictation(chosen);
  };
  return { voiceState, voice, cancelDictation, finishDictation, toggleMic, handleSelectSttModel, startDictation };
}
