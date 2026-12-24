import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { DEVICE_TTS_ID, synthesizeSpeech } from "@/lib/voice-dictation";

let stopActiveSpeech: (() => void) | null = null;

/** Reads one reply aloud. Starting another reply, stopping or leaving also drops audio that is still loading. */
export function useReadAloud(text: string, onError: (error: unknown, model: string, voice: string | null) => void) {
  const [state, setState] = useState<"idle" | "loading" | "playing">("idle");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef<string | null>(null);
  const seqRef = useRef(0);
  const abortRef = useRef<AbortController | null>(null);
  const failed = useRef(onError);
  failed.current = onError;

  const stop = useCallback(() => {
    seqRef.current += 1;
    abortRef.current?.abort();
    abortRef.current = null;
    if (audioRef.current) {
      audioRef.current.onended = null;
      audioRef.current.onerror = null;
      audioRef.current.pause();
      audioRef.current.src = "";
      audioRef.current = null;
    }
    if (urlRef.current) {
      URL.revokeObjectURL(urlRef.current);
      urlRef.current = null;
    }
    // Device speech is shared by every reply: only its owner may cancel it.
    if (stopActiveSpeech === stop) {
      stopActiveSpeech = null;
      if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
    }
    setState("idle");
  }, []);

  useEffect(() => stop, [stop]);

  const speak = useCallback(async (model: string, voice: string | null) => {
    stopActiveSpeech?.();
    stop();
    const seq = ++seqRef.current;
    const current = () => seq === seqRef.current;
    stopActiveSpeech = stop;
    if (model === DEVICE_TTS_ID) {
      if (typeof speechSynthesis === "undefined") {
        toast("Device speech isn't available here");
        return;
      }
      const u = new SpeechSynthesisUtterance(text);
      u.onend = u.onerror = () => {
        if (current()) setState("idle");
      };
      setState("playing");
      speechSynthesis.speak(u);
      return;
    }
    const ctl = new AbortController();
    abortRef.current = ctl;
    setState("loading");
    try {
      const blob = await synthesizeSpeech({ text, model, voice, signal: ctl.signal });
      if (!current()) return;
      const url = URL.createObjectURL(blob);
      urlRef.current = url;
      const audio = new Audio(url);
      audioRef.current = audio;
      audio.onended = () => {
        if (current()) stop();
      };
      audio.onerror = () => {
        if (!current()) return;
        stop();
        toast.error("Couldn't play audio");
      };
      setState("playing");
      await audio.play();
    } catch (e) {
      if (!current()) return;
      stop();
      if ((e as Error).name !== "AbortError") failed.current(e, model, voice);
    } finally {
      if (abortRef.current === ctl) abortRef.current = null;
    }
  }, [text, stop]);

  return { state, speak, stop };
}
