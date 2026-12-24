// Dictating into Study on a phone: the reply under a graded card and the long written answer share it. Asks before
// audio goes to a provider that needs a yes (iPhone app).
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { asksAiConsent, consentProvider, useAiConsent } from "@/components/ai-consent";
import { haptic } from "@/lib/haptics";
import { useI18n } from "@/lib/i18n";
import { useDictation as useSharedDictation, useVoiceLevels, type VoiceState } from "@/lib/use-dictation";
import { getSavedLocalSttUrl, getSavedSttModel, RECOMMENDED_STT_IDS, sttProviderId } from "@/lib/voice-dictation";

export type { VoiceState };

const model = () => getSavedSttModel() || RECOMMENDED_STT_IDS[0];

export function useDictation({ bars: count, onText }: { bars: number; onText(text: string, send: boolean): void }) {
  const { t } = useI18n();
  const consent = useAiConsent();
  const [seconds, setSeconds] = useState(0);
  const voice = useSharedDictation({
    bars: count,
    model,
    onText,
    onStartError: (e) => toast.error(t("study.voice.unavailable"), { description: (e as Error)?.message || undefined }),
    onSilent: () => toast(t("notes.lecture.silent")),
    onError: (e, retry) => {
      const provider = asksAiConsent() ? consentProvider(e) : null;
      if (provider) consent.confirm([provider], retry, true);
      else toast.error(t("study.voice.failed"), { description: (e as Error)?.message || undefined });
    },
  });
  const { state, sending } = voice;
  const bars = useVoiceLevels(voice.levels);

  useEffect(() => {
    if (state !== "recording") return;
    setSeconds(0);
    const id = window.setInterval(() => setSeconds((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [state]);

  const start = () => {
    if (state !== "idle") return;
    haptic("medium");
    consent.confirm([sttProviderId(model(), getSavedLocalSttUrl())], () => void voice.begin());
  };

  const cancel = () => {
    haptic("light");
    voice.cancel();
  };

  const finish = async (send: boolean) => {
    if (state !== "recording") return;
    haptic("light");
    await voice.finish(send);
  };

  return { state, sending, seconds, bars, start, cancel, finish, dialog: consent.dialog };
}
