import { memo, useEffect, useState, type RefObject } from "react";
import { reviewed, type StudyBatch } from "@/lib/study-batch";
import { EyeOff, Flag, Maximize2, MoreHorizontal, Pause, Pencil, Undo2 } from "lucide-react";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import type { Counts, StudyCard } from "@/lib/api";
import { studyRemainingCounts } from "@/lib/study-counts";
import { navigate } from "@/lib/router";
import { ActionSheet, Tally } from "@/components/phone-shell";
import { IconButton, modKey, StudyTop, Track } from "@/components/study-shell";
import { useI18n } from "@/lib/i18n";
import { formatTimer, type Phase } from "./session";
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
}: {
  shownAt: RefObject<number>;
  active: boolean;
  resetKey: string;
  maxSeconds: number;
  ariaLabel: string;
}) {
  const [elapsedSec, setElapsedSec] = useState(0);
  useEffect(() => {
    setElapsedSec(0);
  }, [resetKey]);
  useEffect(() => {
    const sync = () => {
      const next = Math.max(0, Math.floor((Date.now() - shownAt.current) / 1000));
      setElapsedSec((prev) => (prev === next ? prev : next));
    };
    sync();
    if (!active) return;
    const id = window.setInterval(sync, 500);
    return () => window.clearInterval(id);
  }, [active, resetKey, shownAt]);
  return (
    <span className="tabular text-[13px] font-medium text-muted-foreground" aria-label={ariaLabel}>
      {formatTimer(maxSeconds > 0 ? Math.min(elapsedSec, maxSeconds) : elapsedSec)}
    </span>
  );
});

export function StudyHeader({
  card, batch, typeLabel, setTools, undo, setAside, enterFocus, reportCard,
  phase, title, deckPath, exit, studyPrefs, shownAt, timerResetKey, counts, phone,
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
}) {
  const { t, fmtNumber } = useI18n();
  const remaining = studyRemainingCounts(counts);
  const total = remaining.total;
  const done = batch ? reviewed(batch).size : (counts?.doneToday ?? 0);
  const canAct = !!card && (phase === "answer" || phase === "result");
  const tallyTip = counts && (
    <span className="flex items-center gap-2.5 tabular">
      <Tooltip><TooltipTrigger asChild><span className="text-new">{fmtNumber(remaining.new)}</span></TooltipTrigger><TooltipContent>{t("study.counts.new")}</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild><span className="text-learn">{fmtNumber(remaining.learning)}</span></TooltipTrigger><TooltipContent>{t("study.counts.learning")}</TooltipContent></Tooltip>
      <Tooltip><TooltipTrigger asChild><span className="text-review">{fmtNumber(remaining.review)}</span></TooltipTrigger><TooltipContent>{t("study.counts.review")}</TooltipContent></Tooltip>
    </span>
  );

  return (
    <StudyTop title={title} crumb={deckPath} onBack={exit} backLabel={batch ? t("reviewGuide.openDeck") : undefined}>
      {card && phase !== "done" && <span className="st-tag max-md:hidden">{typeLabel(card.type)}</span>}
      {studyPrefs.showCardTimer && card && phase !== "done" && phase !== "loading" && (
        <CardElapsedTimer
          shownAt={shownAt}
          active={phase === "answer"}
          resetKey={timerResetKey}
          maxSeconds={card.maxAnswerSeconds}
          ariaLabel={t("study.timer.aria")}
        />
      )}
      {counts && batch && phase !== "done" && studyPrefs.showRemainingCount && (
        <div className="st-prog">
          {batch.continuing ? <Tally n={remaining.new} l={remaining.learning} r={remaining.review} /> : <>
            <span aria-label={t("reviewGuide.progress", { done: fmtNumber(done), total: fmtNumber(done + total) })}>{fmtNumber(done)} / {fmtNumber(done + total)}</span>
            <Track value={done / Math.max(1, done + total)} />
          </>}
        </div>
      )}
      {counts && !batch && (
        <div className="st-prog">
          {studyPrefs.showRemainingCount && total > 0 && (phone ? <Tally n={remaining.new} l={remaining.learning} r={remaining.review} className="text-[12px]" /> : tallyTip)}
          <Track value={done + total ? done / (done + total) : 0} />
        </div>
      )}
      {!(batch && !card) && <div className="flex items-center gap-0.5">
        <IconButton label={t("study.action.undoRating")} title={t("study.action.undoRatingTitle", { shortcut: `${modKey()} Z` })} disabled={phase === "loading" || phase === "grading" || (!!batch && !batch.history.length)} onClick={undo}>
          <Undo2 className="size-5" strokeWidth={1.8} />
        </IconButton>
        {card && !phone && (
          <IconButton label={t("study.action.editCard")} className="phone:hidden" disabled={!canAct} onClick={() => navigate(`/browse?item=${encodeURIComponent(card.itemId)}`)}>
            <Pencil className="size-5" strokeWidth={1.8} />
          </IconButton>
        )}
        {reportCard && !phone && (
          <IconButton label={t("feedback.reportCard")} disabled={!canAct} onClick={reportCard}>
            <Flag className="size-[18px]" strokeWidth={1.8} />
          </IconButton>
        )}
        {phone ? (
          <IconButton label={t("study.action.cardActions")} disabled={!canAct} onClick={() => setTools(true)}>
            <MoreHorizontal className="size-5" strokeWidth={1.8} />
          </IconButton>
        ) : (
          <DropdownMenu>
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
          </DropdownMenu>
        )}
      </div>}
    </StudyTop>
  );
}

export function PhoneActions({ card, batch, typeLabel, setTools, undo, setAside, enterFocus, reportCard, tools }: StudyActions & { card: StudyCard; tools: boolean }) {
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
          { label: t("study.action.focusCard"), icon: Maximize2, hint: t("study.action.hideEverythingElse"), onClick: enterFocus },
          { label: t("study.action.editCard"), icon: Pencil, onClick: () => navigate(`/browse?item=${encodeURIComponent(card.itemId)}`) },
        ],
        ...(reportCard ? [[{ label: t("feedback.reportCard"), icon: Flag, onClick: reportCard }]] : []),
      ]}
    />
  );
}
