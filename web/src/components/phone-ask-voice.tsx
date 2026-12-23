// The two-row dictation deck shared by the phone composer and its fullscreen editor.
import { useEffect, useState } from "react";
import { ArrowUp, Check, Loader2, X } from "lucide-react";
import { useI18n } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const clock = (sec: number) => `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, "0")}`;

export function PhoneVoiceDeck({ transcribing, action, startedAt, bars, sendInk, onCancel, onFinish }: {
  transcribing: boolean;
  /** Which button is waiting for the transcript. */
  action: "stop" | "send";
  startedAt: number;
  bars: number[];
  sendInk?: string | null;
  onCancel(): void;
  onFinish(send: boolean): void;
}) {
  const { t } = useI18n();
  const [seconds, setSeconds] = useState(() => Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
  useEffect(() => {
    if (transcribing) return;
    const tick = () => setSeconds(Math.max(0, Math.floor((Date.now() - startedAt) / 1000)));
    tick();
    const timer = window.setInterval(tick, 500);
    return () => window.clearInterval(timer);
  }, [startedAt, transcribing]);
  return (
    <div data-voice-bar data-state={transcribing ? "transcribing" : "recording"} className="m-voice-deck" onClick={(e) => e.stopPropagation()}>
      <div className="m-voice-top">
        {transcribing ? (
          <span role="status" className="m-voice-status">
            <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
            {t("agent.phone.voice.transcribing")}
          </span>
        ) : (
          <span className="m-voice-clock">
            <i aria-hidden="true" />
            <span role="timer" aria-label={t("agent.phone.voice.recordingAria")}>{clock(seconds)}</span>
          </span>
        )}
        <div className="m-voice-wave" aria-hidden="true">
          {bars.map((level, i) => (
            <i
              key={i}
              className={cn(!transcribing && level > 0.08 && "is-loud")}
              style={{ height: transcribing ? 4 + Math.round((Math.sin(i * 0.6) + 1) * 3) : Math.max(4, Math.min(28, Math.round(4 + level * 24))) }}
            />
          ))}
        </div>
      </div>
      <div className="m-voice-actions">
        <button type="button" aria-label={t("agent.phone.voice.cancelAria")} disabled={transcribing} onClick={onCancel} className="m-voice-orb">
          <X className="size-[18px]" strokeWidth={2.2} />
        </button>
        <span className="flex items-center gap-2">
          <button type="button" aria-label={t("agent.phone.voice.textAria")} disabled={transcribing} onClick={() => onFinish(false)} className="m-voice-text">
            {transcribing && action === "stop" ? <Loader2 className="size-[15px] animate-spin" /> : <Check className="size-[15px]" strokeWidth={2.3} />}
            <span>{t("agent.phone.voice.text")}</span>
          </button>
          <button
            type="button"
            aria-label={t("agent.phone.voice.sendAria")}
            disabled={transcribing}
            onClick={() => onFinish(true)}
            style={sendInk ? { color: sendInk } : undefined}
            className="m-voice-orb is-send"
          >
            {transcribing && action === "send" ? <Loader2 className="size-[17px] animate-spin" /> : <ArrowUp className="size-[19px]" strokeWidth={2.4} />}
          </button>
        </span>
      </div>
    </div>
  );
}
