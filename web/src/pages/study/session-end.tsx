import { autoSync } from "@/lib/sync";
import { refreshSidebarDueBadge } from "@/lib/home";
import { batchDeckUrl, reviewed, type StudyBatch } from "@/lib/study-batch";
import { DISCORD_INVITE, GoldenTicket, hasSeenGoldenTicket, markGoldenTicketSeen } from "@/components/golden-ticket";
import { openOutside } from "@/lib/account";
import { canShowPurchases } from "@/lib/platform";
import homeHorizonArt from "@/assets/home-horizon.webp";
import { useCallback, useEffect, useState } from "react";
import { FastForward, Undo2 } from "lucide-react";
import { api, relative, type Counts, type LearnerSummary, type Scope } from "@/lib/api";
import { studyRemainingCounts } from "@/lib/study-counts";
import { navigate } from "@/lib/router";
import { cn } from "@/lib/utils";
import { OruMark, splitSlot } from "@/components/study-shell";
import { useI18n } from "@/lib/i18n";
import { usePhone } from "@/lib/phone";
import { Logo } from "@/components/logo";
import horizon from "./session-horizon.webp";
import type { SessionTotals } from "./session";

/** What this sitting came to: reviews, how many were right, and the time they took. */
function Totals({ totals }: { totals: SessionTotals }) {
  const { t, fmtNumber, fmtPercent } = useI18n();
  const unit = (n: number, name: "minute" | "second") => fmtNumber(n, { style: "unit", unit: name, unitDisplay: "narrow" });
  const minutes = Math.floor(totals.seconds / 60), seconds = totals.seconds % 60;
  const time = [minutes > 0 && unit(minutes, "minute"), (seconds > 0 || !minutes) && unit(seconds, "second")].filter(Boolean).join(" ");
  const rows = [
    [t("editor.memory.factReviews"), fmtNumber(totals.reviews)],
    ...(totals.correct === null ? [] : [[t("stats.verdict.correct"), fmtPercent(totals.correct, { maximumFractionDigits: 0 })]]),
    [t("stats.today.studied"), time],
  ];
  return (
    <dl className="sx-totals">
      {rows.map(([name, value]) => <div key={name}><dt>{name}</dt><dd>{value}</dd></div>)}
    </dl>
  );
}

/** The dusk ridge behind a finished session, dissolving into the page. */
export function Horizon() {
  return <div className="sx-horizon" aria-hidden><img src={horizon} alt="" decoding="async" /></div>;
}

export function BatchEnd({ totals, batch, counts, failed, onExit, onUndo, onLoad }: {
  totals: SessionTotals | null; batch: StudyBatch; counts: Counts | null; failed: boolean; onExit(): void; onUndo(): void; onLoad(): void;
}) {
  const { t, fmtNumber, fmtDateTime } = useI18n();
  const phone = usePhone();
  const n = reviewed(batch).size;
  const single = batch.cardIds.length === 1;
  const due = single && n ? batch.history.at(-1)?.due : null;
  const again = !failed && n > 0 && !single && studyRemainingCounts(counts).total > 0;
  const [showTicket] = useState(() => !!batch.firstReview && !failed && n > 0 && canShowPurchases() && !hasSeenGoldenTicket());
  useEffect(() => {
    refreshSidebarDueBadge();
    if (n) void autoSync();
  }, [n]);
  useEffect(() => {
    if (showTicket) markGoldenTicketSeen();
  }, [showTicket]);
  const title = !n ? t("reviewGuide.saved", { count: batch.cardIds.length })
    : single ? t("reviewGuide.reviewed", { deck: batch.deck })
    : t("reviewGuide.studied", { count: n, n: fmtNumber(n), deck: batch.deck });
  // On a phone the title wraps, and a line can't open on the dot: what follows it is a line of its own.
  const cut = phone ? title.indexOf(" · ") : -1;
  const ticket = showTicket && <GoldenTicket onOpen={() => openOutside(DISCORD_INVITE)} />;
  return (
    <main className={cn("st-batch-end", phone && "st-batch-phone", showTicket && "has-ticket")}>
      {!phone && ticket}
      {phone && <OruMark className="st-end-mark size-[30px]" />}
      <h2 role="status">{cut < 0 ? title : title.slice(0, cut)}</h2>
      {cut >= 0 && <p>{title.slice(cut + 3)}</p>}
      {failed ? <p role="alert">{t("reviewGuide.failed")}</p> : !n ? <>
        <p>{t("reviewGuide.ready", { saved: fmtNumber(batch.cardIds.length), ready: fmtNumber(0) })}</p>
        <p>{t("reviewGuide.none")}</p>
      </> : again ? <p>{t("reviewGuide.againReady")}</p> : null}
      {due && Number.isFinite(Date.parse(due)) && <p><time dateTime={due}>{t("reviewGuide.nextDue", { when: fmtDateTime(due, { dateStyle: "medium", timeStyle: "short" }) })}</time></p>}
      {!phone && !failed && !single && totals && <Totals totals={totals} />}
      <div className="st-batch-actions">
        {failed || again ? <button className="st-pri" onClick={onLoad}>{t(failed ? "reviewGuide.retry" : "reviewGuide.continue")}</button>
          : single && n > 0 ? <button className="st-pri" onClick={() => navigate(batchDeckUrl(batch.deck, true), { replace: true })}>{t("reviewGuide.add")}</button> : null}
        <button className={failed || again || (single && n) ? "st-sec" : "st-pri"} onClick={onExit}>{t(failed || !n ? "reviewGuide.openDeck" : "reviewGuide.done")}</button>
      </div>
      {n > 0 && <button className="st-batch-undo" onClick={onUndo}><Undo2 className="size-4" />{t("study.toast.undo")}</button>}
      {phone && ticket && <div className="mt-8 w-full max-w-[520px]">{ticket}</div>}
    </main>
  );
}

export function PlacementDone({ deck }: { deck: string }) {
  const phone = usePhone();
  const { t } = useI18n();
  const [summary, setSummary] = useState<LearnerSummary | null>(null);
  // Asked and answered, whatever came back: until then there's no telling whether there was anything to place.
  const [asked, setAsked] = useState(false);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => {
    let live = true;
    setAsked(false);
    setFailed(false);
    api.skills(deck).then(
      (got) => { if (live) { setSummary(got); setAsked(true); } },
      () => { if (live) { setFailed(true); setAsked(true); } },
    );
    return () => { live = false; };
  }, [deck]);
  useEffect(() => load(), [load]);
  const skills = summary?.adaptive ? summary.skills.filter((s) => s.placement) : [];
  const toDeck = () => navigate(`/deck?${new URLSearchParams({ name: deck })}`);
  const toStudy = () => navigate(`/study?${new URLSearchParams({ deck })}`);
  if (phone) {
    return (
      <main className="st-end-phone st-rise">
        <OruMark className="st-end-mark size-7" />
        <h2 role="status">{t("study.placement.doneTitle")}</h2>
        <p>{!asked ? t("study.placement.reading") : failed ? t("study.placement.failed") : skills.length ? t("study.placement.quickChecksHint") : t("study.placement.nothingToPlace")}</p>
        {!asked ? (
          <div className="st-end-rows" aria-hidden="true">
            {[72, 84, 60].map((w) => <div key={w}><span className="m-shimmer h-3.5 rounded-[7px]" style={{ width: `${w / 2}%` }} /><span className="m-shimmer h-3.5 w-14 rounded-[7px]" /></div>)}
          </div>
        ) : skills.length > 0 && (
          <dl className="st-end-rows">
            {skills.map((s) => (
              <div key={s.skill}>
                <dt>{conceptName(s.skill)}</dt>
                <dd>{s.placement!.frontier.split("::").pop()}</dd>
              </div>
            ))}
          </dl>
        )}
        <div className="st-end-actions">
          <button className="st-pri" onClick={toStudy}>{t("study.placement.startStudying")}</button>
          {failed && <button className="st-sec" onClick={load}>{t("compose.retry")}</button>}
          <button className="st-sec" onClick={toDeck}>{t("study.placement.backToDeck")}</button>
        </div>
      </main>
    );
  }
  return (
    <div className="sx-end st-rise flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      <h2 className="st-serif text-4xl font-semibold tracking-tight sm:text-[2.6rem]">{t("study.placement.doneTitle")}</h2>
      {skills.length > 0 ? (
        <ul className="flex flex-col gap-1 text-muted-foreground">
          {skills.map((s) => (
            <li key={s.skill}>
              {splitSlot(
                t("study.placement.skillStart", { skill: "\0", frontier: s.placement!.frontier }),
                <span className="font-medium text-foreground">{s.skill}</span>,
              )}
            </li>
          ))}
        </ul>
      ) : asked && !failed ? (
        <p className="max-w-sm text-muted-foreground">{t("study.placement.nothingToPlace")}</p>
      ) : null}
      <p className="max-w-sm text-sm text-muted-foreground">{t("study.placement.quickChecksHint")}</p>
      <div className="sx-end-actions mt-5 flex flex-wrap justify-center gap-3">
        <button className="st-sec" onClick={toDeck}>{t("study.placement.backToDeck")}</button>
        <button className="st-pri" onClick={toStudy}>{t("study.placement.startStudying")}</button>
      </div>
    </div>
  );
}

/** The next card didn't load, on a phone. The whole screen says so, once: no toast goes with it. */
export function StudyFailed({ batch, onRetry, onExit }: { batch: boolean; onRetry(): void; onExit(): void }) {
  const { t } = useI18n();
  return (
    <main className="st-end-phone st-failed-phone">
      <div role="alert">
        <h2>{t("study.error.title")}</h2>
        <p>{t("study.error.body")}</p>
      </div>
      <div className="st-end-actions">
        <button className="st-pri st-retry" onClick={onRetry}>{t("compose.retry")}</button>
        {batch && <button className="st-sec" onClick={onExit}>{t("reviewGuide.openDeck")}</button>}
      </div>
    </main>
  );
}

/** A concept path as people read it: the last segment, dashes as spaces. */
const conceptName = (path: string) => (path.split("::").pop() ?? path).replace(/[-_]+/g, " ");

export function Done({ counts, scope, totals }: { counts: Counts | null; scope: Scope; totals: SessionTotals | null }) {
  const phone = usePhone();
  const { t, fmtNumber, fmtList } = useI18n();
  useEffect(() => { void autoSync(); }, []);
  const aheadUrl = () => {
    const p = new URLSearchParams();
    if (scope.deck) p.set("deck", scope.deck);
    if (scope.q) p.set("q", scope.q);
    p.set("ahead", "1");
    return `/study?${p}`;
  };
  const unlockConcepts = counts?.unlockWith ?? [];
  const unlockText = counts?.locked
    ? t("study.done.unlockLocked", {
        count: counts.locked,
        n: fmtNumber(counts.locked),
        concepts: fmtList(unlockConcepts.map((_, i) => `\u0001${i}\u0001`)),
      })
    : "";
  if (phone) {
    return (
      <div className="st-done-phone">
        <div className="st-done-horizon-backdrop" aria-hidden="true">
          <img src={homeHorizonArt} alt="" />
        </div>
        <div className="st-done-phone-body st-rise">
          <OruMark className="st-done-oru-mark size-[30px]" />
          <h2 className="st-done-phone-title">{scope.ahead ? t("study.done.aheadTitle") : t("study.done.title")}</h2>
          <p className="st-done-phone-sub">
            {counts?.doneToday ? `${t("study.done.reviewsToday", { count: counts.doneToday, n: fmtNumber(counts.doneToday) })} ` : ""}
            {scope.ahead ? t("study.done.noCardsInDeck") : counts?.nextDue ? t("study.done.nextCardBack", { when: relative(counts.nextDue) }) : t("study.done.nothingScheduled")}
          </p>
          {!!counts?.locked && (
            <p className="st-done-phone-locked">
              {unlockText.split(/(\u0001\d+\u0001)/g).map((part, idx) => {
                const m = /^\u0001(\d+)\u0001$/.exec(part);
                if (!m) return part;
                const c = unlockConcepts[Number(m[1])];
                return <span key={c ?? idx} className="whitespace-nowrap font-medium text-foreground">{conceptName(c)}</span>;
              })}
            </p>
          )}
          <div className="st-done-phone-actions">
            <button className="st-pri" onClick={() => navigate("/?library=1")}>{t("study.backToLibrary")}</button>
            {!scope.ahead && counts?.nextDue && (
              <button className="st-sec" onClick={() => navigate(aheadUrl())} title={t("study.done.practiceAheadTitle")}>
                <FastForward className="size-4" />{t("study.done.practiceAhead")}
              </button>
            )}
          </div>
        </div>
      </div>
    );
  }
  const ahead = !scope.ahead && !!counts?.nextDue;
  return (
    <div className="sx-end st-rise flex flex-1 flex-col items-center justify-center gap-3 px-6 py-24 text-center">
      {!phone && <><Horizon /><Logo className="sx-mark" /></>}
      <h2 className="st-serif text-4xl font-semibold tracking-tight sm:text-[2.9rem]">{scope.ahead ? t("study.done.aheadTitle") : t("study.done.title")}</h2>
      <p className="max-w-sm text-muted-foreground">
        {counts?.doneToday && (phone || !totals) ? `${t("study.done.reviewsToday", { count: counts.doneToday, n: fmtNumber(counts.doneToday) })} ` : ""}
        {scope.ahead ? t("study.done.noCardsInDeck") : counts?.nextDue ? t("study.done.nextCardBack", { when: relative(counts.nextDue) }) : t("study.done.nothingScheduled")}
      </p>
      {!!counts?.locked && (
        <p className="max-w-sm text-sm text-muted-foreground [text-wrap:balance]">
          {unlockText.split(/(\u0001\d+\u0001)/g).map((part, idx) => {
            const m = /^\u0001(\d+)\u0001$/.exec(part);
            if (!m) return part;
            const c = unlockConcepts[Number(m[1])];
            return <span key={c ?? idx} className="whitespace-nowrap text-foreground">{conceptName(c)}</span>;
          })}
        </p>
      )}
      {!phone && totals && <Totals totals={totals} />}
      <div className="sx-end-actions mt-5 flex flex-wrap justify-center gap-3">
        <button className={cn(phone || ahead ? "st-sec" : "st-pri")} onClick={() => navigate("/?library=1")}>{t("study.backToLibrary")}</button>
        {ahead && (
          <button className="st-pri" onClick={() => navigate(aheadUrl())} title={t("study.done.practiceAheadTitle")}>
            <FastForward className="size-4" />{t("study.done.practiceAhead")}
          </button>
        )}
      </div>
    </div>
  );
}
