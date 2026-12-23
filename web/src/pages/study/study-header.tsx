import { useVisibleInterval } from "@/lib/use-visible-interval";
import { memo, useEffect, useState, type RefObject } from "react";
import { reviewed, type StudyBatch } from "@/lib/study-batch";
import { BadgeHelp, EyeOff, Flag, Info, Maximize2, MoreHorizontal, Pause, Pencil, PenLine, SlidersHorizontal, TriangleAlert, Undo2 } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Counts, StudyCard } from "@/lib/api";
import { studyRemainingCounts } from "@/lib/study-counts";
import { navigate } from "@/lib/router";
import { clearOpenedFromMore, isOpenedFromMore, setPhoneNavDir } from "@/lib/phone-nav";
import { ActionSheet, Tally } from "@/components/phone-shell";
import { IconButton, modKey, StudyTop } from "@/components/study-shell";
import { useI18n } from "@/lib/i18n";
import type { StudySheet } from "./phone-sheets";
import { formatTimer, type Phase } from "./session";
import { SessionTop } from "./session-top";
import type { SettingsDraft } from "@/components/settings-model";

interface StudyActions {
  card: StudyCard | null;
  batch?: StudyBatch;
  typeLabel(type: string): string;
  setTools(open: boolean): void;
  undo(): void;
  setAside(how: "bury" | "suspend", note: boolean): void;
  enterFocus(): void;
  reportCard: (() => void) | null;
}

/** Leaf timer so the 500 ms interval never re-renders StudyPage or StudyHeader while studying. */
const CardElapsedTimer = memo(function CardElapsedTimer({
  shownAt,
  active,
  resetKey,
  maxSeconds,
  ariaLabel,
  className = "tabular text-[13px] font-medium text-muted-foreground",
}: {
  shownAt: RefObject<number>;
  active: boolean;
  resetKey: string;
  maxSeconds: number;
  ariaLabel: string;
  className?: string;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);
  const sync = () => {
    const next = Math.max(0, Math.floor((Date.now() - shownAt.current) / 1000));
    setElapsedSec((prev) => (prev === next ? prev : next));
  };
  useEffect(() => {
    if (!document.hidden) sync();
  }, [active, resetKey, shownAt]);
  useVisibleInterval(sync, 500, active);
  return (
    <span className={className} aria-label={ariaLabel}>
      {formatTimer(maxSeconds > 0 ? Math.min(elapsedSec, maxSeconds) : elapsedSec)}
    </span>
  );
});

export function StudyHeader({
  card, batch, typeLabel, setTools, undo, setAside, enterFocus, reportCard,
  phase, title, deckPath, exit, studyPrefs, shownAt, timerResetKey, counts, phone, transparent, failed = false,
}: StudyActions & {
  phase: Phase;
  title: string;
  deckPath: string[];
  exit(): void;
  studyPrefs: Pick<SettingsDraft, "showCardTimer" | "showRemainingCount">;
  shownAt: RefObject<number>;
  timerResetKey: string;
  counts: Counts | null;
  phone: boolean;
  transparent?: boolean;
  failed?: boolean;
}) {
  const { t, fmtNumber } = useI18n();
  const remaining = studyRemainingCounts(counts);
  const total = remaining.total;
  const done = batch ? reviewed(batch).size : (counts?.doneToday ?? 0);
  const canAct = !!card && (phase === "answer" || phase === "result");
  const timer = studyPrefs.showCardTimer && card && phase !== "done" && phase !== "loading" && (
    <CardElapsedTimer
      shownAt={shownAt}
      active={phase === "answer"}
      resetKey={timerResetKey}
      maxSeconds={card.maxAnswerSeconds}
      ariaLabel={t("study.timer.aria")}
    />
  );
  const undoButton = (
    <IconButton label={t("study.action.undoRating")} title={t("study.action.undoRatingTitle", { shortcut: `${modKey()} Z` })} disabled={phase === "loading" || phase === "grading" || (!!batch && !batch.history.length)} onClick={undo}>
      <Undo2 className="size-5" strokeWidth={1.8} />
    </IconButton>
  );

  if (!phone) {
    const firstPass = !!batch && !batch.continuing;
    const reviewedLabel = t("reviewGuide.progress", { done: fmtNumber(done), total: fmtNumber(done + total) });
    const marks = [
      ["new", remaining.new, t("study.counts.new")],
      ["learn", remaining.learning, t("study.counts.learning")],
      ["review", remaining.review, t("study.counts.review")],
    ] as const;
    const showCount = !!counts && total > 0 && phase !== "done" && studyPrefs.showRemainingCount;
    return (
      <SessionTop
        title={title}
        crumb={deckPath}
        back={batch ? t("reviewGuide.openDeck") : undefined}
        backLabel={batch ? t("reviewGuide.openDeck") : t("study.backAria", { title })}
        onBack={exit}
        progress={phase === "done" || (batch && !firstPass) ? null : done + total ? done / (done + total) : 0}
        progressLabel={reviewedLabel}
        meta={(showCount || timer) && <>
          {showCount && (firstPass
            ? <span className="tabular" aria-label={reviewedLabel}>{fmtNumber(done)} / {fmtNumber(done + total)}</span>
            : <span className="sx-tally tabular">
                {marks.map(([kind, n, label]) => (
                  <Tooltip key={kind}><TooltipTrigger asChild><span><i className={kind} aria-hidden />{fmtNumber(n)}<span className="sr-only"> {label}</span></span></TooltipTrigger><TooltipContent>{label}</TooltipContent></Tooltip>
                ))}
              </span>)}
          {timer}
        </>}
      >
        {/* The card's own eyebrow shows its type; here it is only announced. */}
        {card && phase !== "done" && <span className="st-tag sr-only">{typeLabel(card.type)}</span>}
        {!(batch && !card) && <>
          {card && (
            <IconButton label={t("study.action.editCard")} disabled={!canAct} onClick={() => navigate(`/browse?item=${encodeURIComponent(card.itemId)}`)}>
              <Pencil className="size-4" strokeWidth={1.8} />
            </IconButton>
          )}
          {reportCard && (
            <IconButton label={t("feedback.reportCard")} disabled={!canAct} onClick={reportCard}>
              <Flag className="size-4" strokeWidth={1.8} />
            </IconButton>
          )}
          {undoButton}
          {phase !== "done" && <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button className="st-ib" aria-label={t("study.action.more")} title={t("study.action.more")} disabled={!canAct}>
                <MoreHorizontal className="size-5" strokeWidth={1.8} />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuItem onClick={() => setAside("bury", false)}><EyeOff />{t("study.action.buryCard")}<kbd className="ml-auto pl-4 text-xs opacity-60">-</kbd></DropdownMenuItem>
              <DropdownMenuItem onClick={() => setAside("bury", true)}><EyeOff />{t("study.action.buryNote")}<kbd className="ml-auto pl-4 text-xs opacity-60">=</kbd></DropdownMenuItem>
              <DropdownMenuItem onClick={() => setAside("suspend", false)}><Pause />{t("study.action.suspendCard")}<kbd className="ml-auto pl-4 text-xs opacity-60">@</kbd></DropdownMenuItem>
              <DropdownMenuItem onClick={() => setAside("suspend", true)}><Pause />{t("study.action.suspendNote")}<kbd className="ml-auto pl-4 text-xs opacity-60">!</kbd></DropdownMenuItem>
              <DropdownMenuSeparator />
              <DropdownMenuItem onClick={enterFocus}><Maximize2 />{t("study.action.focusCard")}<kbd className="ml-auto pl-4 text-xs opacity-60">{t("study.action.escLeaves", { key: "Esc" })}</kbd></DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>}
        </>}
      </SessionTop>
    );
  }

  return (
    <StudyTop
      title={title}
      crumb={deckPath}
      backLabel={batch ? t("reviewGuide.openDeck") : undefined}
      transparent={transparent}
      onBack={() => {
        setPhoneNavDir("pop");
        if (batch) {
          exit();
          return;
        }
        if (isOpenedFromMore("/study")) {
          clearOpenedFromMore();
          navigate("/more");
        } else {
          exit();
        }
      }}
      phoneMeta={
        (studyPrefs.showRemainingCount && counts && total > 0) || (studyPrefs.showCardTimer && card && phase !== "done" && phase !== "loading") ? (
          <span className="inline-flex items-center gap-2">
            {studyPrefs.showRemainingCount && counts && total > 0 && (
              batch && !batch.continuing ? (
                <span className="tabular text-[11.5px] font-medium text-muted-foreground" aria-label={t("reviewGuide.progress", { done: fmtNumber(done), total: fmtNumber(done + total) })}>
                  {fmtNumber(done)} / {fmtNumber(done + total)}
                </span>
              ) : (
                <Tally n={remaining.new} l={remaining.learning} r={remaining.review} className="text-[11.5px]" />
              )
            )}
            {studyPrefs.showCardTimer && card && phase !== "done" && phase !== "loading" && (
              <CardElapsedTimer
                shownAt={shownAt}
                active={phase === "answer"}
                resetKey={timerResetKey}
                maxSeconds={card.maxAnswerSeconds}
                ariaLabel={t("study.timer.aria")}
                className="tabular text-[11.5px] font-medium text-muted-foreground"
              />
            )}
          </span>
        ) : undefined
      }
      progress={counts ? (done + total ? done / (done + total) : 0) : undefined}
    >
      {!(batch && !card) && !failed && (
        <div className="flex items-center gap-0">
          <IconButton label={t("study.action.undoRating")} title={t("study.action.undoRatingTitle", { shortcut: `${modKey()} Z` })} disabled={phase === "loading" || phase === "grading" || (!!batch && !batch.history.length)} onClick={undo}>
            <Undo2 className="size-[18px]" strokeWidth={1.8} />
          </IconButton>
          {/* With no card on the screen there's nothing for it to act on. */}
          {phase !== "done" && (
            <IconButton label={t("study.action.cardActions")} disabled={!canAct} onClick={() => setTools(true)}>
              <MoreHorizontal className="size-[19px]" strokeWidth={1.8} />
            </IconButton>
          )}
        </div>
      )}
    </StudyTop>
  );
}

export function PhoneActions({ card, batch, typeLabel, setTools, undo, setAside, enterFocus, reportCard, tools, flagged, toggleFlag, open, scratchpad }: StudyActions & {
  card: StudyCard;
  tools: boolean;
  flagged: boolean;
  toggleFlag(): void;
  /** Opens one of the sheets behind this one. */
  open(sheet: StudySheet): void;
  /** Only where the bottom bar has no + for it. */
  scratchpad?(): void;
}) {
  const { t } = useI18n();
  return (
    <ActionSheet
      open={tools}
      onClose={() => setTools(false)}
      title={card.deck.split("::").pop()}
      description={card.generated ? t("study.sheet.typeVariant", { type: typeLabel(card.type) }) : typeLabel(card.type)}
      groups={[
        ...(!batch || batch.history.length ? [[{ label: t("study.action.undoRating"), icon: Undo2, onClick: undo }]] : []),
        [
          { label: t("study.action.buryCardShort"), icon: EyeOff, hint: t("study.action.untilTomorrow"), onClick: () => setAside("bury", false) },
          { label: t("study.action.buryNote"), icon: EyeOff, onClick: () => setAside("bury", true) },
          { label: t("study.action.suspendCard"), icon: Pause, onClick: () => setAside("suspend", false) },
          { label: t("study.action.suspendNote"), icon: Pause, onClick: () => setAside("suspend", true) },
        ],
        [
          { label: t(flagged ? "study.action.unflag" : "study.action.flag"), icon: Flag, onClick: toggleFlag },
          { label: t("study.action.cardInfo"), icon: Info, onClick: () => open("info") },
          { label: t("study.action.editCard"), icon: Pencil, onClick: () => navigate(`/browse?item=${encodeURIComponent(card.itemId)}`) },
        ],
        [
          ...(scratchpad ? [{ label: t("study.action.scratchpad"), icon: PenLine, onClick: scratchpad }] : []),
          { label: t("study.action.focusCard"), icon: Maximize2, hint: t("study.action.hideEverythingElse"), onClick: enterFocus },
          { label: t("study.action.options"), icon: SlidersHorizontal, onClick: () => open("options") },
          ...(card.scheduler.ratings ? [{ label: t("study.action.ratingGuide"), icon: BadgeHelp, onClick: () => open("ratings") }] : []),
        ],
        ...(reportCard ? [[{ label: t("feedback.reportCard"), icon: TriangleAlert, tone: "danger" as const, onClick: reportCard }]] : []),
      ]}
    />
  );
}
