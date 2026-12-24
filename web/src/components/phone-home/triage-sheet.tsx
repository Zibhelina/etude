import { Play } from "lucide-react";
import type { DeckNode } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { DeckArtImage } from "@/components/phone-home-primitives";
import { HomeSheet } from "./home-sheet";

/** Overdue decks one by one in the `returning` state: study it, or pause its new cards for today. */
export function TriageDecksSheet({
  open,
  onClose,
  decks,
  failed,
  onRetry,
  pausedDecks,
  pausingDeck,
  onPauseNew,
  onStudyDeck,
}: {
  open: boolean;
  onClose(): void;
  decks: DeckNode[] | null;
  failed: boolean;
  onRetry(): void;
  pausedDecks: ReadonlySet<string>;
  pausingDeck: string | null;
  onPauseNew(name: string): void;
  onStudyDeck(name: string): void;
}) {
  const { t, fmtNumber } = useI18n();
  return (
    <HomeSheet open={open} onClose={onClose} title={t("home.phone.triageDecks")}>
      <p className="home-p-hint">{t("home.returning.triageDialogBody")}</p>
      {failed ? (
        <div className="flex min-h-14 items-center justify-between gap-3 text-[14px] text-muted-foreground" role="alert">
          <span>{t("winter.greeting.loadError")}</span>
          <button type="button" className="min-h-11 shrink-0 font-semibold text-foreground" onClick={onRetry}>{t("home.error.tryAgain")}</button>
        </div>
      ) : decks === null ? (
        <div role="status" aria-label={t("decks.common.loading")}>
          {[150, 122, 138].map((width) => (
            <div key={width} className="home-p-triage-row" aria-hidden="true">
              <span className="m-shimmer size-10 shrink-0 rounded-[10px]" />
              <span className="flex flex-1 flex-col gap-2">
                <span className="m-shimmer h-[14px] rounded-[4px]" style={{ width }} />
                <span className="m-shimmer h-[11px] w-12 rounded-[3px]" />
              </span>
            </div>
          ))}
        </div>
      ) : decks.length === 0 ? (
        <p className="home-p-hint">{t("home.caughtUp.headlineIdle")}</p>
      ) : (
        decks.map((d) => {
          const leaf = d.name.split("::").pop() ?? d.name;
          const paused = pausedDecks.has(d.name);
          return (
            <div key={d.id} className="home-p-triage-row">
              <button
                type="button"
                className="home-p-triage-main"
                onClick={() => {
                  haptic("light");
                  onStudyDeck(d.name);
                }}
              >
                <span className="home-p-triage-thumb" aria-hidden="true">
                  <DeckArtImage deck={{ skin: d.config?.skin ?? null, name: d.name }} loading="lazy" decoding="async" />
                </span>
                <span className="home-p-triage-meta">
                  <strong>{leaf}</strong>
                  <small>
                    {t("decks.common.countDue", { n: fmtNumber(d.review + d.learning) })}
                    {paused && ` · ${t("home.phone.newPaused")}`}
                  </small>
                </span>
              </button>
              {(paused || d.new > 0) && (
                <button
                  type="button"
                  className="home-p-triage-pause"
                  aria-pressed={paused}
                  disabled={paused || pausingDeck === d.name}
                  onClick={() => {
                    haptic("light");
                    onPauseNew(d.name);
                  }}
                >
                  {t(paused ? "home.phone.paused" : "home.phone.pauseNew")}
                </button>
              )}
              <button
                type="button"
                className="home-p-triage-play"
                aria-label={`${t("home.returning.studyDeck")}: ${leaf}`}
                onClick={() => {
                  haptic("light");
                  onStudyDeck(d.name);
                }}
              >
                <Play className="ml-0.5 size-[13px] fill-current" aria-hidden="true" />
              </button>
            </div>
          );
        })
      )}
    </HomeSheet>
  );
}
