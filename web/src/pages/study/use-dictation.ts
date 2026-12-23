// Dictating into Study on a phone: the reply under a graded card and the long written answer share it. Holds the
// microphone from the tap to the transcript, asks before audio goes to a provider that needs a yes (iPhone app),
// and lets go of the microphone whenever the screen goes away, also while permission is still being asked.
import { useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { asksAiConsent, consentProvider, useAiConsent } from "@/components/ai-consent";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import {
  getSavedLocalSttUrl,
  getSavedSttModel,
  RECOMMENDED_STT_IDS,
  startVoiceRecording,
  sttProviderId,
  transcribeAudio,
  type ActiveRecording,
} from "@/lib/voice-dictation";

export type VoiceState = "idle" | "recording" | "transcribing";
type Audio = { data: string; format: string };

export function useDictation({ bars: count, onText }: { bars: number; onText(text: string, send: boolean): void }) {
  const { t } = useI18n();
  const consent = useAiConsent();
  const [state, setState] = useState<VoiceState>("idle");
  /** Which button is finishing: it carries the spinner. */
  const [sending, setSending] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [bars, setBars] = useState<number[]>(() => Array(count).fill(0));
  const recorder = useRef<ActiveRecording | null>(null);
  const run = useRef(0);
  const starting = useRef(false);
  const abort = useRef<AbortController | null>(null);
  const deliver = useRef(onText);
  deliver.current = onText;

  useEffect(() => () => {
    run.current++;
    abort.current?.abort();
    recorder.current?.cancel();
    recorder.current = null;
  }, []);

  useEffect(() => {
    if (state !== "recording") return;
    setSeconds(0);
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [state]);

  const model = () => getSavedSttModel() || RECOMMENDED_STT_IDS[0];

  const begin = async () => {
    if (starting.current || recorder.current) return;
    starting.current = true;
    const mine = ++run.current;
    try {
      setBars(Array(count).fill(0));
      const rec = await startVoiceRecording((level) => {
        if (run.current === mine) setBars((prev) => [...prev.slice(1), level]);
      });
      // Left, or put away, while the microphone was still being opened.
      if (run.current !== mine) return rec.cancel();
      recorder.current = rec;
      setState("recording");
    } catch (e) {
      if (run.current === mine) toast.error(t("study.voice.unavailable"), { description: (e as Error)?.message || undefined });
    } finally {
      starting.current = false;
    }
  };

  const start = () => {
    if (state !== "idle" || starting.current) return;
    haptic("medium");
    consent.confirm([sttProviderId(model(), getSavedLocalSttUrl())], () => void begin());
  };

  const cancel = () => {
    haptic("light");
    run.current++;
    recorder.current?.cancel();
    recorder.current = null;
    setState("idle");
  };

  const transcribe = async (audio: Audio, send: boolean, mine: number) => {
    setState("transcribing");
    const ctl = new AbortController();
    abort.current = ctl;
    try {
      const text = (await transcribeAudio({ ...audio, model: model() }, ctl.signal)).trim();
      if (run.current !== mine) return;
      setState("idle");
      if (text) deliver.current(text, send);
      else toast(t("notes.lecture.silent"));
    } catch (e) {
      if (run.current !== mine) return;
      setState("idle");
      const provider = asksAiConsent() ? consentProvider(e) : null;
      if (provider) consent.confirm([provider], () => void transcribe(audio, send, mine), true);
      else toast.error(t("study.voice.failed"), { description: (e as Error)?.message || undefined });
    }
  };

  const finish = async (send: boolean) => {
    const rec = recorder.current;
    if (!rec) return;
    recorder.current = null;
    haptic("light");
    const mine = run.current;
    setSending(send);
    setState("transcribing");
    const audio = await rec.stop();
    if (run.current !== mine) return;
    if (audio) return transcribe(audio, send, mine);
    setState("idle");
    toast(t("notes.lecture.silent"));
  };

  return { state, sending, seconds, bars, start, cancel, finish, dialog: consent.dialog };
}
