import { ChevronRight, FileText, Play, Sparkles } from "lucide-react";
import type { HomeDeckRow, HomeSummary } from "@/lib/home";
import { navigate } from "@/lib/router";
import { haptic } from "@/lib/haptics";
import { markOpenedFromHub, setPhoneNavDir } from "@/lib/phone-nav";
import { PhoneFlashcardsIcon, PhoneNotebookIcon } from "@/components/phone-icons";
import { Logo } from "@/components/logo";
import { DeckArtImage, HomeBreakdown, HomeDeckCarousel, HomeMark, HomePathList, PHONE_HOME_VIEW_OPTIONS, PhoneSectionViewPicker, type HomePathRow, type PhoneHomeFlashcardsView, type PhoneHomeModuleId, type PhoneHomeModuleView } from "@/components/phone-home-primitives";
import { enc } from "./shared";
import type { Dispatch, SetStateAction } from "react";
import type { HomeState } from "@/lib/home";
import type { TranslateParams } from "@/lib/i18n";

interface FlashcardsModuleProps {
  view: PhoneHomeFlashcardsView;
  t: (key: string, params?: TranslateParams) => string;
  fmtNumber: (value: number, options?: Intl.NumberFormatOptions) => string;
  summary: HomeSummary;
  setActiveDeckIdx: Dispatch<SetStateAction<number>>;
  setSpreadOpen: Dispatch<SetStateAction<boolean>>;
  spreadUndo: (() => void) | null;
  setModuleView: (id: PhoneHomeModuleId, view: PhoneHomeModuleView) => void;
  createQuickNote: () => Promise<void>;
  openTriage: () => Promise<void>;
  openAskPrefill: (prompt: string, opts?: { convId?: string | null; }) => void;
  st: HomeState;
  notesOnly: boolean;
  decks: HomeDeckRow[];
  deckCount: number;
  duration: string;
  studyTitle: string | undefined;
  startStudy: () => void;
  openDeck: (deck: HomeDeckRow) => void;
  safeDeckIdx: number;
  activeDeck: HomeDeckRow;
}

export function FlashcardsModule({ view, t, fmtNumber, summary, setActiveDeckIdx, setSpreadOpen, spreadUndo, setModuleView, createQuickNote, openTriage, openAskPrefill, st, notesOnly, decks, deckCount, duration, studyTitle, startStudy, openDeck, safeDeckIdx, activeDeck }: FlashcardsModuleProps) {
  if (st === "caught_up") {
    const tomorrow = summary.today.tomorrowDue;
    const meta = [
      summary.today.done > 0 && t("home.phone.reviewedToday", { n: fmtNumber(summary.today.done) }),
      tomorrow > 0
        ? t("home.phone.dueTomorrow", { n: fmtNumber(tomorrow) })
        : summary.today.done === 0 && t("home.caughtUp.tomorrowEmpty"),
    ].filter(Boolean).join(" · ");
    const caughtUpRows: HomePathRow[] = [
      {
        id: "practice-ahead",
        icon: <Play className="size-[17px] fill-current" aria-hidden="true" />,
        title: t("home.caughtUp.practiceAhead"),
        onClick: () => {
          haptic("light");
          markOpenedFromHub("/start");
          setPhoneNavDir("push");
          navigate("/study?ahead=1");
        },
      },
      ...(summary.progress.latestNote
        ? [
            {
              id: "open-recent-note",
              icon: <PhoneNotebookIcon className="size-[19px]" />,
              title: t("home.caughtUp.openRecentNote"),
              onClick: () => {
                haptic("light");
                setPhoneNavDir("push");
                navigate(`/notes?id=${enc(summary.progress.latestNote!.id)}`);
              },
            },
          ]
        : []),
      ...(summary.progress.hasUntouchedDeck
        ? [
            {
              id: "play-untouched-deck",
              icon: <PhoneFlashcardsIcon className="size-[19px]" />,
              title: t("home.caughtUp.playUntouchedDeck"),
              onClick: () => {
                haptic("light");
                markOpenedFromHub("/start");
                setPhoneNavDir("push");
                const d = summary.progress.hasUntouchedDeck!;
                navigate(
                  d.mode === "watch"
                    ? `/watch?deck=${enc(d.name)}`
                    : `/study?deck=${enc(d.name)}`,
                );
              },
            },
          ]
        : []),
    ];

    return (
      <section className="home-p-cu-wrap home-p-pad" aria-labelledby="home-p-hero-done">
        <div className="home-p-cu-horizon">
          <div className="home-p-cu-mark" aria-hidden="true">
            <Logo className="size-[26px]" />
          </div>
          <h2 id="home-p-hero-done">
            {summary.today.done > 0
              ? t("home.caughtUp.headlineDone")
              : t("home.caughtUp.headlineIdle")}
          </h2>
          <p className="home-p-cu-meta">{meta}</p>
        </div>
        <div className="home-p-cu-actions">
          <HomePathList rows={caughtUpRows} />
        </div>
      </section>
    );
  }

  if (st === "returning") {
    return (
      <section className="home-p-hero" aria-labelledby="home-p-hero-returning">
        {decks.length > 0 && (
          <HomeDeckCarousel
            decks={decks}
            activeIdx={safeDeckIdx}
            onActiveChange={setActiveDeckIdx}
            onOpenDeck={openDeck}
            label={t("home.returning.warmupLabel")}
          />
        )}
        <div className="home-p-pad">
          <h2 id="home-p-hero-returning" className="home-p-hero-h">{studyTitle}</h2>
          <p className="home-phone-brief">
            <span>{duration}</span>
            <span>{t("editor.common.deckCount", { count: deckCount, n: fmtNumber(deckCount) })}</span>
            <span>{t("home.phone.noNewShort")}</span>
          </p>
          <button type="button" className="home-p-cta" onClick={startStudy}>
            <Play className="size-3.5 fill-current" aria-hidden="true" />
            <span>{t("home.returning.cta")}</span>
          </button>
          <div className="home-p-warm-links">
            <button
              type="button"
              className="home-p-link"
              onClick={() => {
                haptic("light");
                if (spreadUndo) spreadUndo();
                else setSpreadOpen(true);
              }}
            >
              {t(spreadUndo ? "home.phone.undoSpread" : "home.phone.spreadBacklog")}
            </button>
            <span className="home-p-warm-sep" aria-hidden="true">·</span>
            <button type="button" className="home-p-link" onClick={() => void openTriage()}>
              {t("home.phone.triageDecks")}
            </button>
          </div>
        </div>
      </section>
    );
  }

  if (notesOnly) {
    return (
      <section className="home-p-hero home-p-pad" aria-labelledby="home-p-hero-notes">
        <div className="home-label mb-1 min-h-0">
          <h2 id="home-p-hero-notes">{t("home.notesOnly.kicker")}</h2>
        </div>
        <h2 className="home-p-hero-h">{t("home.notesOnly.headline")}</h2>
        <p className="home-p-hero-b">{t("home.notesOnly.body")}</p>
        <button
          type="button"
          className="home-p-cta"
          onClick={() => {
            haptic("medium");
            if (summary.progress.latestNote) {
              setPhoneNavDir("push");
              navigate(`/notes?id=${enc(summary.progress.latestNote.id)}`);
            } else {
              void createQuickNote();
            }
          }}
        >
          <FileText className="size-4" aria-hidden="true" />
          <span>
            {summary.progress.latestNote
              ? t("home.notesOnly.openLatestNote")
              : t("home.notesOnly.newNote")}
          </span>
        </button>
        <button
          type="button"
          className="home-p-link gap-1.5"
          onClick={() => openAskPrefill(t("agent.starter.notesToCards"))}
        >
          <Sparkles className="size-3.5 text-primary" aria-hidden="true" />
          <span>{t("home.notesOnly.turnIntoCards")}</span>
        </button>
      </section>
    );
  }

  if (view === "list") {
    return (
      <section className="home-p-mod" aria-label={t("home.phone.flashcards")}>
        <div className="home-p-mod-head">
          <h2>{t("home.phone.flashcards")}</h2>
          <div className="home-p-head-right">
            <PhoneSectionViewPicker
              sectionLabel={t("home.phone.flashcards")}
              value={view}
              options={PHONE_HOME_VIEW_OPTIONS.flashcards}
              onChange={(next) => setModuleView("flashcards", next)}
            />
            <button type="button" className="home-p-mod-link" onClick={() => navigate("/decks")}>
              {t("home.market.seeAll")}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="home-p-deck-list">
          {decks.slice(0, 5).map((deck) => {
            return (
              <button
                key={deck.name}
                type="button"
                className="home-p-deck-row"
                onClick={() => openDeck(deck)}
              >
                <span className="home-p-deck-thumb" aria-hidden="true">
                  <DeckArtImage deck={deck} loading="lazy" decoding="async" />
                </span>
                <span className="home-p-deck-meta">
                  <strong>{deck.leaf}</strong>
                  <small className="tabular-nums">
                    {t("decks.common.countDue", { n: fmtNumber(deck.due) })}
                  </small>
                </span>
                <span className="home-p-deck-marks">
                  {deck.new > 0 && (
                    <span>
                      <HomeMark kind="new" />
                      <b>{fmtNumber(deck.new)}</b>
                    </span>
                  )}
                  {deck.learning > 0 && (
                    <span>
                      <HomeMark kind="learn" />
                      <b>{fmtNumber(deck.learning)}</b>
                    </span>
                  )}
                  {deck.review > 0 && (
                    <span>
                      <HomeMark kind="review" />
                      <b>{fmtNumber(deck.review)}</b>
                    </span>
                  )}
                  <ChevronRight className="size-[15px]" strokeWidth={1.75} aria-hidden="true" />
                </span>
              </button>
            );
          })}
        </div>
        {summary.today.dueTotal > 0 && (
          <button type="button" className="home-p-deck-list-cta" onClick={startStudy}>
            <Play className="size-3.5 fill-current" aria-hidden="true" />
            <span>{t("home.phone.studyAllCount", { n: fmtNumber(summary.today.dueTotal) })}</span>
          </button>
        )}
      </section>
    );
  }

  if (view === "compact") {
    return (
      <section className="home-p-mod" aria-label={t("home.phone.flashcards")}>
        <div className="home-p-mod-head">
          <h2>{t("home.phone.flashcards")}</h2>
          <div className="home-p-head-right">
            <PhoneSectionViewPicker
              sectionLabel={t("home.phone.flashcards")}
              value={view}
              options={PHONE_HOME_VIEW_OPTIONS.flashcards}
              onChange={(next) => setModuleView("flashcards", next)}
            />
            <button type="button" className="home-p-mod-link" onClick={() => navigate("/decks")}>
              {t("home.market.seeAll")}
              <ChevronRight className="size-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
        <div className="home-p-compact-study">
          <div className="home-p-compact-study-left">
            <div className="home-p-compact-study-top">
              <strong className="tabular-nums">
                {t("decks.common.countDue", { n: fmtNumber(summary.today.dueTotal) })}
              </strong>
              <span>{duration}</span>
            </div>
            <HomeBreakdown
              review={summary.today.dueReview}
              learning={summary.today.dueLearning}
              news={summary.today.dueNew}
              compact
            />
          </div>
          <button type="button" className="home-p-compact-cta" onClick={startStudy}>
            <Play className="size-3 fill-current" aria-hidden="true" />
            <span>{t("study.counts.review")}</span>
          </button>
        </div>
      </section>
    );
  }

  const focusDeck = activeDeck;
  const focusReview = focusDeck ? focusDeck.review : summary.today.dueReview;
  const focusLearning = focusDeck ? focusDeck.learning : summary.today.dueLearning;
  const focusNew = focusDeck ? focusDeck.new : summary.today.dueNew;
  const ctaText = focusDeck
    ? t("home.phone.studyDeck")
    : summary.today.done > 0
      ? t("home.hero.continueCta")
      : t("home.hero.startCta");

  return (
    <section aria-label={t("home.hero.upNext")}>
      {decks.length > 0 && (
        <HomeDeckCarousel
          decks={decks}
          activeIdx={safeDeckIdx}
          onActiveChange={setActiveDeckIdx}
          onOpenDeck={openDeck}
          label={t("home.hero.upNext")}
        />
      )}
      <div className="home-s1-cta-area">
        <HomeBreakdown review={focusReview} learning={focusLearning} news={focusNew} />
        <button
          type="button"
          className="home-p-cta"
          onClick={() => (focusDeck ? openDeck(focusDeck) : startStudy())}
        >
          <Play className="size-3.5 fill-current" aria-hidden="true" />
          <span className="truncate">{ctaText}</span>
        </button>
        {focusDeck && decks.length > 1 && summary.today.dueTotal > focusDeck.due && (
          <button type="button" className="home-s1-study-all" onClick={startStudy}>
            <span>{t("home.phone.studyAllDue", { count: summary.today.dueTotal, n: fmtNumber(summary.today.dueTotal) })}</span>
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
    </section>
  );
}
