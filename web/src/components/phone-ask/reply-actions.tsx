import { useMemo, useState } from "react";
import { Check, Copy, Loader2, RotateCcw, RotateCw, Volume2, VolumeX } from "lucide-react";
import { toast } from "sonner";
import { useReadAloud } from "@/components/agent/use-read-aloud";
import { t } from "@/lib/i18n";
import { asksAiConsent, consentProvider } from "@/components/ai-consent";
import { haptic } from "@/lib/haptics";
import { DEVICE_TTS_ID } from "@/lib/voice-dictation";
import type { AssistantContent, Message } from "@/lib/agent";
import { cn } from "@/lib/utils";
import { messagePlainText } from "./model";

/** Monochrome Copy / Regenerate / Read aloud row under each finished assistant reply. */
export function ReplyActions({
  m,
  onUndo,
  onRegenerate,
  ttsModel,
  ttsVoice,
  onConfigureTts,
  onConfirmAi,
}: {
  m: Message;
  onUndo?: () => void;
  onRegenerate?: () => void;
  ttsModel: string | null;
  ttsVoice: string | null;
  onConfigureTts: (playAfter?: (model: string, voice: string | null, confirmed?: boolean) => void) => void;
  onConfirmAi: (providers: (string | null | undefined)[], action: () => void, ask?: boolean) => void;
}) {
  const [copied, setCopied] = useState(false);
  const plain = useMemo(() => messagePlainText(m), [m]);
  const c = m.content as AssistantContent;
  const canUndo = !!c.changed && !m.undone && !!m.canUndo && !!onUndo;
  const wasUndone = !!c.changed && !!m.undone;

  const { state: speakState, speak: runSpeak, stop: stopAudio } = useReadAloud(plain, (e, model, voice) => {
    const provider = asksAiConsent() ? consentProvider(e) : null;
    if (provider) {
      onConfirmAi([provider], () => void runSpeak(model, voice), true);
      return;
    }
    haptic("error");
    const err = e as Error & { needsKey?: boolean };
    if (err.needsKey) {
      toast.error("Add your OpenRouter API key for AI voices");
      onConfigureTts((nextModel, nextVoice, confirmed) => speakWith(nextModel, nextVoice, confirmed));
    } else {
      toast.error("Read aloud failed", { description: err.message });
    }
  });

  if (!plain && !canUndo && !wasUndone) return null;

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(plain);
      haptic("success");
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      haptic("error");
      toast.error("Couldn't copy message");
    }
  };

  const speakWith = (model: string, voice: string | null, confirmed = false) => {
    if (model !== DEVICE_TTS_ID && !confirmed) {
      onConfirmAi(["openrouter.ai"], () => void runSpeak(model, voice));
      return;
    }
    void runSpeak(model, voice);
  };

  const toggleSpeak = () => {
    if (speakState !== "idle") {
      haptic("light");
      stopAudio();
      return;
    }
    if (!ttsModel) {
      haptic("light");
      onConfigureTts((nextModel, nextVoice, confirmed) => speakWith(nextModel, nextVoice, confirmed));
      return;
    }
    haptic("light");
    speakWith(ttsModel, ttsVoice);
  };

  return (
    <>
      <div className="-ml-2 mt-0.5 flex flex-wrap items-center gap-1 text-foreground/65">
        {plain && (
          <button
            type="button"
            aria-label="Copy reply"
            onClick={() => void copy()}
            className="grid size-9 place-items-center rounded-full transition-colors active:bg-foreground/10 active:text-foreground"
          >
            {copied ? <Check className="size-[17px] text-primary" /> : <Copy className="size-[17px]" strokeWidth={1.8} />}
          </button>
        )}
        {onRegenerate && (
          <button
            type="button"
            aria-label={t("agent.phone.reply.regenerate")}
            data-ask-regenerate
            onClick={() => {
              haptic("light");
              onRegenerate();
            }}
            className="grid size-9 place-items-center rounded-full transition-colors active:bg-foreground/10 active:text-foreground"
          >
            <RotateCw className="size-[17px]" strokeWidth={1.8} />
          </button>
        )}
        {plain && (
          <button
            type="button"
            aria-label={speakState !== "idle" ? "Stop reading" : "Read aloud"}
            onClick={toggleSpeak}
            className={cn(
              "grid size-9 place-items-center rounded-full transition-colors active:bg-foreground/10 active:text-foreground",
              speakState !== "idle" && "text-primary",
            )}
          >
            {speakState === "loading" ? (
              <Loader2 className="size-[17px] animate-spin" strokeWidth={2} />
            ) : speakState === "playing" ? (
              <VolumeX className="size-[18px]" strokeWidth={1.8} />
            ) : (
              <Volume2 className="size-[18px]" strokeWidth={1.8} />
            )}
          </button>
        )}
        {canUndo ? (
          <button
            type="button"
            aria-label="Undo changes"
            onClick={() => onUndo?.()}
            className="inline-flex h-8 items-center gap-1.5 rounded-[var(--et-r-sm)] px-2.5 text-[13px] font-medium text-foreground/75 active:bg-foreground/10 active:text-foreground"
          >
            <RotateCcw className="size-3.5" />
            <span>Undo</span>
          </button>
        ) : wasUndone ? (
          <span className="px-2 text-[12.5px] text-muted-foreground">
            {c.changes?.length ? t("agent.undo.undoneWithList", { list: c.changes.join(", ") }) : t("agent.undo.undone")}
          </span>
        ) : null}
      </div>
    </>
  );
}
