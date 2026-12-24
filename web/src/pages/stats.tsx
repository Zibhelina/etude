// Stats (Etude 3, "Answers"): every section asks a plain question, answers it in one sentence, and puts
// the chart under it. Memory and today first, then habits, the forecast, the forgetting curve and weak spots;
// quieter sections after. Each scheduler gets its own page: FSRS has a memory model, a rated script
// (Leitner) has due dates and ratings but no recall, a drill is measured by its runs.
// Desktop is one open page (figures, a year of activity, charts, decks) with the deeper sections in tabs under it;
// phones keep the tabbed questions.
import { Action } from "@/components/ui/workspace";
import { useEffect, useId, useMemo, useState } from "react";
import { studyRemainingCounts } from "@/lib/study-counts";
import { Play, Plus } from "lucide-react";
import { useDeckComposer } from "./deck-helpers";
import "./collection-empty.css";
import "./stats-ui.css";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { api, type DeckNode, type Stats } from "@/lib/api";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { t, translateApiError, useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import { track } from "@/lib/telemetry";
import { type PhoneStatsRange, type RangeKey, WEEKS, YEAR, derive, studyUrl } from "./stats/model";
import { Stack } from "./stats/layout";
import { DrillBody, RatedBody } from "./stats/practice";
import { ActivityStats } from "./stats/activity";
import { DeskHeader, DeskLoading, DeskRangeBar } from "./stats/desktop-ui";
import { DeskBody } from "./stats/desktop-cards";
import { PhoneLoadError } from "@/components/phone-decks-sheets";
import "./phone-stats.css";
import { Header, PhoneLoading, PhoneStatsBody } from "./stats/phone";

export function StatsPage({ deck, embedded = false }: { deck?: string; embedded?: boolean }) {
  const phone = usePhone();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => track("stats.open"), []);
  const [phoneRange, setPhoneRange] = useState<PhoneStatsRange>("30d");
  const fetchDays = phone ? Math.max(WEEKS * 7, phoneRange === "1y" ? 365 : phoneRange === "all" ? 3650 : WEEKS * 7) : YEAR;
  const [snapshot, setSnapshot] = useState<{ deck?: string; stats: Stats & { hasStudyHistory?: boolean }; decks: DeckNode[] }>();
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  const reload = () => setRevision((n) => n + 1);
  const { composer, start } = useDeckComposer(reload, deck);
  const [range, setRange] = useState<RangeKey>("30d");
  useEffect(() => {
    let alive = true;
    setError(null);
    Promise.all([api.stats({ deck }, fetchDays), api.decks()])
      .then(([stats, decks]) => {
        if (alive) setSnapshot({ deck, stats, decks });
      })
      .catch((e) => {
        if (!alive) return;
        const msg = translateApiError((e as Error).message, (e as { code?: string }).code);
        setError(msg);
        if (!phone) toast.error(msg);
      });
    return () => {
      alive = false;
    };
  }, [deck, revision, fetchDays, phone]);

  const stats = snapshot?.deck === deck ? snapshot?.stats : undefined;
  const decks = snapshot?.decks ?? [];
  const scoped = decks.filter((d) => !d.archived && (!deck || d.name === deck));
  // Scheduler totals omit suspended cards. Deck counts include those but never archived cards.
  const active = stats?.schedulers.some((s) => s.cards > 0);
  const hasCards = active || scoped.some((d) => d.cards > 0);
  // Only a positive, scoped queue count warrants a study link. Forecast and unseen ignore limits.
  const ready = scoped.find((d) => d.mode === "study" && studyRemainingCounts(d).total > 0);
  const suspendedHistory = !active && scoped.some((d) => d.cards > d.unseen);
  const empty = !active || stats?.hasStudyHistory === false;
  if (!phone) return (
    <div className={cn("stats-page sd-page", embedded && "is-embedded")}>
      {embedded ? (
        !error && stats && !empty && <DeskRangeBar range={range} onRange={setRange} />
      ) : (
        <DeskHeader deck={deck} decks={decks} hideScope={!!stats && !deck && !hasCards} range={error || (stats && empty) ? null : range} onRange={setRange} />
      )}
      {composer}
      {error ? (
        <div role="alert" className="sd-error">
          <p>{error}</p>
          <Action variant="outline" onClick={reload}>{t("compose.retry")}</Action>
        </div>
      ) : !stats ? <DeskLoading /> : empty ? (
        <div className="sd-more">
          <EmptyState hasCards={hasCards} paused={suspendedHistory} studyDeck={ready?.name} onMake={() => start()} />
          {!deck && <div className="sd-flow" data-activity-stats><ActivityStats onlyRecorded /></div>}
        </div>
      ) : <DeskBody key={revision} base={stats} deck={deck} decks={decks} range={range} onError={setError} />}
    </div>
  );
  return (
    <div className={cn("ui-page stats-page @container mx-auto w-full max-w-[1104px] px-[clamp(18px,4vw,52px)] pb-24 phone-stats")}>
      <Header deck={deck} decks={decks} hideScope={!deck && !hasCards} phoneRange={phoneRange} onPhoneRangeChange={setPhoneRange} />
      {composer}
      {error ? (
        <PhoneLoadError title={t("stats.phone.loadErrorTitle")} message={error} onRetry={reload} />
      ) : !stats ? <PhoneLoading /> : empty ? (
        <Stack>
          <EmptyState hasCards={hasCards} paused={suspendedHistory} studyDeck={ready?.name} onMake={() => start()} />
          {!deck && <div className="stats-flow !py-0" data-activity-stats><ActivityStats onlyRecorded /></div>}
        </Stack>
      ) : <Body stats={stats} deck={deck} phoneRange={phoneRange} />}
    </div>
  );
}

function Body({ stats: s, deck, phoneRange }: { stats: Stats; deck?: string; phoneRange: PhoneStatsRange }) {
  const d = useMemo(() => derive(s), [s]);
  const kind = s.scheduler ? (s.schedulers.find((x) => x.id === s.scheduler)?.kind ?? (s.scheduler === "fsrs" ? "fsrs" : null)) : null;
  if (kind === "rated") return <RatedBody stats={s} d={d} deck={deck!} summary={s.schedulers[0]} />;
  if (s.scheduler && s.scheduler !== "fsrs") return <DrillBody stats={s} d={d} deck={deck!} />;
  return <PhoneStatsBody stats={s} d={d} deck={deck} phoneRange={phoneRange} />;
}

function EmptyState({ hasCards, paused, studyDeck, onMake }: { hasCards: boolean; paused: boolean; studyDeck?: string; onMake(): void }) {
  const { t } = useI18n();
  const deckId = useId();
  return (
    <section className="collection-empty" data-stats-empty>
      <h2>{t(paused ? "stats.empty.paused" : hasCards ? "stats.empty.firstReview" : "stats.empty.heading")}</h2>
      {!paused && <p>{t(hasCards ? "stats.empty.firstReviewBody" : "stats.empty.body")}</p>}
      <div className="collection-empty-actions">
        {!hasCards && <Button onClick={onMake}><Plus aria-hidden />{t("deckEntry.make")}</Button>}
        {studyDeck ? (
          <Button onClick={() => navigate(studyUrl(studyDeck))} aria-describedby={deckId}><Play aria-hidden />{t("stats.empty.studyNow")}</Button>
        ) : (
          <Button variant={hasCards ? "default" : "outline"} onClick={() => navigate("/?library=1")}>{t("stats.empty.openDecks")}</Button>
        )}
      </div>
      {studyDeck && <p id={deckId} dir="auto">{studyDeck}</p>}
    </section>
  );
}
