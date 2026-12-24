import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import { Calendar, ChevronRight, FileText, Play, SlidersHorizontal, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api, type DeckNode, type TypeSummary } from "@/lib/api";
import { readEarlyDiscoveryHidden, readSeasonedDiscoveryShown, type HomeDeckRow, type HomeRecentItem, type HomeSummary } from "@/lib/home";
import { navigate } from "@/lib/router";
import { serverless } from "@/lib/native";
import { isNativeApp } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import {
  clearOpenedFromMore,
  markOpenedFromHub,
  setPhoneNavDir,
} from "@/lib/phone-nav";
import { PhoneCardGlyph, PhoneImportIcon, PhoneMarketIcon, PhoneNotebookIcon, PhonePenIcon } from "@/components/phone-icons";
import { PhoneGlassButton, PhoneMenuButton } from "@/components/phone-shell";
import { AskEtudeSheet } from "./phone-ask-popup";
import { Logo } from "@/components/logo";
import homeHorizonUrl from "@/assets/home-horizon.webp?url";
import { announceDataChange, prefillAskEtude } from "@/lib/agent-events";
import { useImportPicker } from "@/pages/deck-helpers";
import "./phone-home.css";
import { CustomizeTodaySheet, DeckArtImage, DEFAULT_PHONE_HOME_MODULES, HomeCoverShelf, HomeErrorBlock, HomeLoadingSkeleton, HomeTopBar, HomePathList, HomeShowcaseRibbon, PhoneAgendaModule, PhoneEtudexModule, PhoneNotebookRail, PhoneQuickCaptureModule, readPhoneHomeModules, sizeForModuleView, writePhoneHomeModules, type HomePathRow, type PhoneHomeAgendaView, type PhoneHomeCaptureView, type PhoneHomeEtudexView, type PhoneHomeFlashcardsView, type PhoneHomeModule, type PhoneHomeModuleId, type PhoneHomeModuleView, type PhoneHomeNotebookView } from "@/components/phone-home-primitives";
import { cn } from "@/lib/utils";
import { HomeSheet } from "./phone-home/home-sheet";
import { TriageDecksSheet } from "./phone-home/triage-sheet";
import { useTitleMorph } from "./phone-home/use-title-morph";
import { enc } from "./phone-home/shared";
import { useHomeSummary } from "./phone-home/use-home-summary";
import { useHomeActions } from "./phone-home/use-home-actions";
import { FlashcardsModule } from "./phone-home/flashcards-module";

const LazyCard = lazy(() => import("@/components/item-editor").then((m) => ({ default: m.NewItemDialog })));

function pushFromHome(path: string) {
  markOpenedFromHub("/start");
  setPhoneNavDir("push");
  navigate(path);
}

function PhoneSlidersIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M4 7h4m4 0h8M4 17h10m4 0h2M10 7a2 2 0 1 1-4 0 2 2 0 1 1 4 0ZM18 17a2 2 0 1 1-4 0 2 2 0 1 1 4 0Z" />
    </svg>
  );
}

/** True while the device reports no network. */
function useOffline(): boolean {
  const [offline, setOffline] = useState(() => typeof navigator !== "undefined" && navigator.onLine === false);
  useEffect(() => {
    const update = () => setOffline(navigator.onLine === false);
    window.addEventListener("online", update);
    window.addEventListener("offline", update);
    return () => {
      window.removeEventListener("online", update);
      window.removeEventListener("offline", update);
    };
  }, []);
  return offline;
}

export function PhoneHome() {
  const { t, fmtNumber } = useI18n();
  const native = isNativeApp();
  const offline = useOffline();

  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [hideEarlyDiscovery, setHideEarlyDiscovery] = useState<boolean>(readEarlyDiscoveryHidden);
  const [showSeasonedDiscovery, setShowSeasonedDiscovery] = useState<boolean>(readSeasonedDiscoveryShown);

  const [tourBusy, setTourBusy] = useState(false);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);

  const [customizeOpen, setCustomizeOpen] = useState(false);
  const [askSheetOpen, setAskSheetOpen] = useState(false);
  const [modules, setModules] = useState<PhoneHomeModule[]>(readPhoneHomeModules);
  const [activeDeckIdx, setActiveDeckIdx] = useState(0);
  const [spreadOpen, setSpreadOpen] = useState(false);
  const [spreadBusy, setSpreadBusy] = useState(false);
  const [spreadUndo, setSpreadUndo] = useState<(() => void) | null>(null);
  const [scratchOpen, setScratchOpen] = useState(false);
  const [triageOpen, setTriageOpen] = useState(false);
  const [triageDecks, setTriageDecks] = useState<DeckNode[] | null>(null);
  const [triageFailed, setTriageFailed] = useState(false);
  const [pausedDecks, setPausedDecks] = useState<ReadonlySet<string>>(new Set());
  const [pausingDeck, setPausingDeck] = useState<string | null>(null);

  const [newCardOpen, setNewCardOpen] = useState(false);
  const [cardDecks, setCardDecks] = useState<string[]>([]);
  const [cardTypes, setCardTypes] = useState<TypeSummary[]>([]);

  const updateModules = useCallback((next: PhoneHomeModule[]) => {
    setModules(next);
    writePhoneHomeModules(next);
  }, []);

  const setModuleView = useCallback((id: PhoneHomeModuleId, view: PhoneHomeModuleView) => {
    setModules((prev) => {
      const next = prev.map((m) =>
        m.id === id ? { ...m, view, size: sizeForModuleView(id, view) } : m,
      );
      writePhoneHomeModules(next);
      return next;
    });
  }, []);

  const resetModules = useCallback(() => {
    const defaults = DEFAULT_PHONE_HOME_MODULES.map((m) => ({ ...m }));
    setModules(defaults);
    writePhoneHomeModules(defaults);
  }, []);

  const { rootRef, morphReady, folded, navTitleRef, headerRef, h1Ref } = useTitleMorph({ summary, loading });

  const { load } = useHomeSummary({ setSummary, setError, setLoading });

  const pickImport = useImportPicker(() => {
    announceDataChange();
    void load();
  });

  const openQuickCard = useCallback(async () => {
    haptic("light");
    try {
      const [decks, types] = await Promise.all([api.decks(), api.types()]);
      setCardDecks(decks.filter((d) => !d.archived).map((d) => d.name));
      setCardTypes(types);
      setNewCardOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    }
  }, [t]);

  const creatingNote = useRef(false);
  const createQuickNote = useCallback(async () => {
    if (creatingNote.current) return;
    creatingNote.current = true;
    haptic("light");
    try {
      const note = await api.createNote({ title: "" });
      announceDataChange();
      setPhoneNavDir("push");
      navigate(`/notes?id=${enc(note.id)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    } finally {
      creatingNote.current = false;
    }
  }, [t]);

  const { toggleDiscovery, handleInstallMarketDeck, openTriage, launchShowcaseTour, handleSpreadBacklog, pauseDeckNewToday } = useHomeActions({ t, fmtNumber, summary, setHideEarlyDiscovery, setShowSeasonedDiscovery, tourBusy, setTourBusy, setInstallingSlug, setSpreadOpen, spreadBusy, setSpreadBusy, setSpreadUndo, setTriageOpen, setTriageDecks, setTriageFailed, setPausedDecks, setPausingDeck, load });

  const openAskPrefill = useCallback((prompt: string, opts?: { convId?: string | null }) => {
    haptic("light");
    clearOpenedFromMore();
    setPhoneNavDir("push");
    prefillAskEtude(prompt, opts);
    navigate("/ask");
  }, []);

  const goFreeMarket = useCallback(() => {
    haptic("light");
    markOpenedFromHub("/start");
    setPhoneNavDir("push");
    navigate("/market?kind=deck&filter=free");
  }, []);

  if (loading && !summary) return <HomeLoadingSkeleton />;
  if (error && !summary) {
    return (
      <HomeErrorBlock
        mobile
        onRetry={() => {
          setLoading(true);
          void load();
        }}
        onOpenLibrary={() => navigate("/?library=1")}
        onOpenNotebook={() => navigate("/notes")}
      />
    );
  }
  if (!summary) return null;

  const st = summary.state;
  const notesOnly = (st === "early" || st === "seasoned") && summary.progress.totalCards === 0;
  const chatItem =
    summary.jumpBackIn.find((x): x is Extract<HomeRecentItem, { kind: "chat" }> => x.kind === "chat") ??
    null;
  const returning = st === "returning";
  const decks = returning ? summary.today.warmupDecks : st === "caught_up" ? summary.today.tomorrowDecks : summary.today.topDecks;
  const deckCount = summary.today.warmupDeckCount ?? decks.length;
  const minutes = returning ? 4 : summary.today.estimatedMinutes;
  const duration = `≈ ${t("stats.duration.minutes", { count: minutes, n: fmtNumber(minutes) })}`;
  const studyTitle = returning ? t("home.returning.headlineB") : summary.today.dueTotal > 0
    ? t("home.upcoming.cardsTotal", { count: summary.today.dueTotal, n: fmtNumber(summary.today.dueTotal) }) : undefined;
  const startStudy = () => {
    haptic("medium");
    pushFromHome(returning ? "/study?mode=warmup&limit=15&noNew=1&order=retrievability" : "/study");
  };

  const openDeck = (deck: HomeDeckRow) => {
    haptic("light");
    markOpenedFromHub("/start");
    setPhoneNavDir("push");
    if (deck.mode === "watch") navigate(`/watch?deck=${enc(deck.name)}`);
    else if (st === "returning")
      navigate(
        `/study?deck=${enc(deck.name)}&mode=warmup&limit=${Math.max(1, deck.due)}&noNew=1&order=retrievability`,
      );
    else if (st === "caught_up") navigate(`/deck?name=${enc(deck.name)}`);
    else navigate(`/study?deck=${enc(deck.name)}`);
  };

  const day0Paths: HomePathRow[] = [
    {
      id: "market",
      icon: <PhoneMarketIcon />,
      title: t("home.blank.pathMarketTitle"),
      onClick: goFreeMarket,
    },
    {
      id: "notes-ask",
      icon: <PhonePenIcon />,
      title: t("home.blank.pathNotesTitle"),
      onClick: () => {
        haptic("light");
        navigate("/notes");
      },
    },
    {
      id: "anki",
      icon: <PhoneImportIcon />,
      title: t("home.blank.pathImportTitle"),
      onClick: () => {
        haptic("light");
        pickImport();
      },
    },
  ];

  const scratchRows: HomePathRow[] = [
    { id: "page", icon: <PhoneNotebookIcon className="size-[19px]" />, title: t("notes.menu.newPage"), onClick: () => {
      setScratchOpen(false);
      void createQuickNote();
    } },
    { id: "card", icon: <PhoneCardGlyph />, title: t("home.phone.newCard"), onClick: () => {
      setScratchOpen(false);
      void openQuickCard();
    } },
  ];

  const pillarRows: HomePathRow[] = summary.discovery.unactivatedPillars
    .filter((p) => !(native && p === "types"))
    .slice(0, 2)
    .map((pillar) => {
      if (pillar === "notes") {
        return {
          id: "notes",
          icon: <FileText className="size-[19px]" strokeWidth={1.85} />,
          title: t("home.discovery.pillarNotesTitle"),
          description: t("home.discovery.pillarNotesDesc"),
          onClick: () => {
            haptic("light");
            navigate("/notes");
          },
        };
      }
      if (pillar === "calendar") {
        return {
          id: "calendar",
          icon: <Calendar className="size-[19px]" strokeWidth={1.85} />,
          title: t("home.discovery.pillarCalendarTitle"),
          description: t("home.discovery.pillarCalendarDesc"),
          onClick: () => {
            haptic("light");
            markOpenedFromHub("/start");
            setPhoneNavDir("push");
            navigate("/agenda");
          },
        };
      }
      if (pillar === "ask") {
        return {
          id: "ask",
          icon: <Sparkles className="size-[19px]" strokeWidth={1.85} />,
          title: t("home.discovery.pillarAskTitle"),
          description: t("home.discovery.pillarAskDesc"),
          onClick: () => openAskPrefill(t("agent.starter.notesToCards")),
        };
      }
      return {
        id: "types",
        icon: <SlidersHorizontal className="size-[19px]" strokeWidth={1.85} />,
        title: t("home.discovery.pillarTypesTitle"),
        description: t("home.discovery.pillarTypesDesc"),
        onClick: () => {
          haptic("light");
          markOpenedFromHub("/start");
          setPhoneNavDir("push");
          navigate("/types");
        },
      };
    });

  const homeClear = st !== "blank" && modules.every((mod) => !mod.enabled);
  const discoveryExpanded = !homeClear && (
    st === "early"
      ? !hideEarlyDiscovery
      : (st === "seasoned" || st === "caught_up") && showSeasonedDiscovery
  );

  const safeDeckIdx = decks.length > 0 ? Math.min(activeDeckIdx, decks.length - 1) : 0;
  const activeDeck = decks[safeDeckIdx] ?? null;
  const flashcardsMod = modules.find((m) => m.id === "flashcards");
  const showS1Carousel =
    !notesOnly &&
    (st === "early" || st === "seasoned" || st === "returning") &&
    decks.length > 0 &&
    Boolean(flashcardsMod?.enabled) &&
    flashcardsMod?.view === "carousel";

  const renderMarketShelf = (headingId: string, withHide = false) => (
    <section className="home-p-sec" aria-labelledby={headingId}>
      <div className="home-label home-p-label">
        <h2 id={headingId}>{t("home.market.title")}</h2>
        {withHide ? (
          <button type="button" className="home-lnk" onClick={toggleDiscovery}>
            {t("home.discovery.hide")}
          </button>
        ) : (
          <button type="button" className="home-lnk" onClick={goFreeMarket}>
            {t("home.market.seeAll")}
            <ChevronRight className="size-3.5" aria-hidden="true" />
          </button>
        )}
      </div>
      <HomeCoverShelf
        decks={summary.discovery.freeMarketDecks}
        installingSlug={installingSlug}
        onSelect={(d) => void handleInstallMarketDeck(d)}
        mobile
      />
    </section>
  );

  return (
    <div
      ref={rootRef}
      className="home-root home-phone-root min-h-dvh pb-[calc(2rem+env(safe-area-inset-bottom))]"
      data-phone-home
      data-home-state={st}
      data-home-clear={homeClear || undefined}
      data-title-morph={morphReady && !askSheetOpen ? "true" : undefined}
      aria-labelledby="home-greeting"
    >
      {/* Full-bleed horizon backdrop for All Caught Up — scrolls naturally offscreen behind Agenda/Notebook */}
      {st === "caught_up" && (
        <div className="home-p-cu-backdrop" aria-hidden="true">
          <img src={homeHorizonUrl} alt="" />
        </div>
      )}

      {/* Subtle cover aura inside the scrollable flow — scrolls naturally offscreen behind Agenda/Notebook */}
      {showS1Carousel && activeDeck && (
        <div className="home-p-aura" aria-hidden="true">
          <DeckArtImage deck={activeDeck} />
        </div>
      )}

      {/* Floating scroll-fold top bar: frameless Menu left, morphing Home title, Customize + Oru right */}
      <HomeTopBar hidden={askSheetOpen} folded={folded}>
        <PhoneMenuButton className="-ml-2" />
        <span
          ref={navTitleRef}
          aria-hidden={!folded}
          className="phone-collapse-nav-title home-p-morph-title pointer-events-none absolute left-1/2 -translate-x-1/2 truncate text-[17px] font-[620] tracking-[-0.018em] text-foreground"
        >
          {st === "blank" ? t("home.phone.welcome") : t("shell.nav.home")}
        </span>
        <div className="flex shrink-0 items-center gap-0">
          {st !== "blank" && (
            <PhoneGlassButton
              label={t("home.phone.customize")}
              data-phone-home-customize
              onClick={() => setCustomizeOpen(true)}
            >
              <PhoneSlidersIcon className="size-[19px]" />
            </PhoneGlassButton>
          )}
          <PhoneGlassButton
            label={t("shell.dock.askAria")}
            data-phone-home-ask
            className="-mr-2"
            onClick={() => setAskSheetOpen(true)}
          >
            <Logo className="size-[22px] text-current" />
          </PhoneGlassButton>
        </div>
      </HomeTopBar>

      {/* Display Greeting Header */}
      <header className="home-p-pad pt-[calc(55px+env(safe-area-inset-top))]">
        <div ref={headerRef} className="phone-collapse-title">
          <h1 id="home-greeting" ref={h1Ref} className={cn("home-p-h1", morphReady && !askSheetOpen && "opacity-0")}>
            {st === "blank" ? t("home.phone.welcome") : t("shell.nav.home")}
          </h1>
        </div>
      </header>

      {offline && (
        <div className="home-p-pad">
          <p className="home-p-offline" role="status">
            <i aria-hidden="true" />
            <span>
              <strong>{t("shell.phone.offlineTitle")}</strong>
              {(native || serverless()) && ` · ${t("shell.phone.offlineBody")}`}
            </span>
          </p>
        </div>
      )}

      {st === "blank" && (
        <>
          <section className="home-p-blank-head home-p-pad" aria-labelledby="home-p-hero-blank">
            <h2 id="home-p-hero-blank" className="home-p-blank-h">
              {t("home.blank.headline")}
            </h2>
          </section>
          <HomeShowcaseRibbon onLaunch={() => void launchShowcaseTour()} busy={tourBusy} />
          <div className="home-p-pad">
            <button
              type="button"
              className="home-p-cta"
              disabled={tourBusy}
              onClick={() => void launchShowcaseTour()}
            >
              <Play className="size-3.5 fill-current" aria-hidden="true" />
              <span>{t("home.phone.tryDemo")}</span>
            </button>
            <button
              type="button"
              className="home-p-link"
              onClick={() => {
                haptic("light");
                setScratchOpen(true);
              }}
            >
              {t("home.blank.startFromScratch")}
            </button>
          </div>
        </>
      )}

      {/* ─────────── BODY SECTIONS ─────────── */}
      {st === "blank" && (
        <>
          <section className="home-p-sec" aria-labelledby="home-p-start-here">
            <div className="home-label home-p-label">
              <h2 id="home-p-start-here">{t("home.blank.startHereMobile")}</h2>
            </div>
            <div className="home-p-paths">
              <HomePathList rows={day0Paths} />
            </div>
          </section>
          {renderMarketShelf("home-p-market-blank")}
        </>
      )}

      {st !== "blank" && (
        <div className="home-phone-desk">
          {homeClear && (
            <section className="home-p-empty">
              <Logo className="size-12 text-current" />
              <h2>{t("home.phone.clearTitle")}</h2>
              <p className="home-hero-body">{t("home.phone.clearHint")}</p>
              <button type="button" className="home-p-cta" onClick={() => setCustomizeOpen(true)}>
                {t("home.phone.customize")}
              </button>
            </section>
          )}
          {modules
            .filter((mod) => mod.enabled)
            .map((mod) => {
              if (mod.id === "flashcards") {
                return (
                  <div key={mod.id}>
                    <FlashcardsModule
                      view={mod.view as PhoneHomeFlashcardsView}
                      t={t}
                      fmtNumber={fmtNumber}
                      summary={summary}
                      setActiveDeckIdx={setActiveDeckIdx}
                      setSpreadOpen={setSpreadOpen}
                      spreadUndo={spreadUndo}
                      setModuleView={setModuleView}
                      createQuickNote={createQuickNote}
                      openTriage={openTriage}
                      openAskPrefill={openAskPrefill}
                      st={st}
                      notesOnly={notesOnly}
                      decks={decks}
                      deckCount={deckCount}
                      duration={duration}
                      studyTitle={studyTitle}
                      startStudy={startStudy}
                      openDeck={openDeck}
                      safeDeckIdx={safeDeckIdx}
                      activeDeck={activeDeck}
                    />
                  </div>
                );
              }
              if (mod.id === "agenda") {
                return (
                  <PhoneAgendaModule
                    key={mod.id}
                    summary={summary}
                    view={mod.view as PhoneHomeAgendaView}
                    onChangeView={(next) => setModuleView("agenda", next)}
                    onOpenAgenda={(day) => pushFromHome(`/calendar?day=${enc(day)}`)}
                    onOpenNote={(id) => pushFromHome(`/notes?id=${enc(id)}`)}
                    onStudyDeck={(deck) => pushFromHome(`/study?deck=${enc(deck)}`)}
                  />
                );
              }
              if (mod.id === "notebook") {
                return (
                  <PhoneNotebookRail
                    key={mod.id}
                    items={summary.jumpBackIn}
                    view={mod.view as PhoneHomeNotebookView}
                    onChangeView={(next) => setModuleView("notebook", next)}
                    onOpenNote={(id) => pushFromHome(`/notes?id=${enc(id)}`)}
                    onOpenNotebook={() => navigate("/notes")}
                    onCreateNote={() => void createQuickNote()}
                  />
                );
              }
              if (mod.id === "etudex") {
                return (
                  <PhoneEtudexModule
                    key={mod.id}
                    chatItem={chatItem}
                    view={mod.view as PhoneHomeEtudexView}
                    onChangeView={(next) => setModuleView("etudex", next)}
                    onPrefillAsk={openAskPrefill}
                  />
                );
              }
              return (
                <PhoneQuickCaptureModule
                  key={mod.id}
                  view={mod.view as PhoneHomeCaptureView}
                  onChangeView={(next) => setModuleView("capture", next)}
                  onCard={() => void openQuickCard()}
                  onNote={() => void createQuickNote()}
                  onAgenda={() => pushFromHome("/agenda")}
                  onImport={() => {
                    haptic("light");
                    pickImport();
                  }}
                />
              );
            })}
        </div>
      )}

      {st === "early" && discoveryExpanded && (
        <>
          {pillarRows.length > 0 && (
            <section className="home-p-sec" aria-labelledby="home-p-also">
              <div className="home-label home-p-label">
                <h2 id="home-p-also">{t("home.discovery.alsoInEtude")}</h2>
                <button type="button" className="home-lnk" onClick={toggleDiscovery}>
                  {t("home.discovery.hide")}
                </button>
              </div>
              <div className="home-p-paths">
                <HomePathList rows={pillarRows} />
              </div>
            </section>
          )}
          {renderMarketShelf("home-p-market-early", pillarRows.length === 0)}
        </>
      )}

      {(st === "seasoned" || st === "caught_up" || returning) && discoveryExpanded && (
        renderMarketShelf("home-p-market", true)
      )}

      {/* Quick Ask Etude iPhone bottom sheet (matches Phase 1 mockup) */}
      <AskEtudeSheet
        topDeck={decks[0] ?? null}
        open={askSheetOpen}
        onClose={() => setAskSheetOpen(false)}
        onLaunchPrompt={(prompt) => openAskPrefill(prompt)}
      />

      {/* Simplified Customize Today Sheet (draggable module toggles, zero preset tabs) */}
      <CustomizeTodaySheet
        open={customizeOpen}
        onClose={() => setCustomizeOpen(false)}
        modules={modules}
        onChange={updateModules}
        onReset={resetModules}
      />

      <HomeSheet
        open={spreadOpen}
        onClose={() => !spreadBusy && setSpreadOpen(false)}
        title={t("home.returning.spreadAction")}
      >
        <p className="home-p-hint">
          {t("home.returning.spreadDialogBody", { overdue: fmtNumber(summary.today.overdueReview) })}
        </p>
        <button type="button" className="home-p-cta" disabled={spreadBusy} onClick={() => void handleSpreadBacklog()}>
          {t("home.returning.spreadDialogConfirm")}
        </button>
        <button type="button" className="home-p-link" disabled={spreadBusy} onClick={() => setSpreadOpen(false)}>
          {t("decks.common.cancel")}
        </button>
      </HomeSheet>

      <HomeSheet open={scratchOpen} onClose={() => setScratchOpen(false)} title={t("home.blank.startFromScratch")}>
        <HomePathList rows={scratchRows} />
      </HomeSheet>

      <TriageDecksSheet
        open={triageOpen}
        onClose={() => setTriageOpen(false)}
        decks={triageDecks}
        failed={triageFailed}
        onRetry={() => void openTriage()}
        pausedDecks={pausedDecks}
        pausingDeck={pausingDeck}
        onPauseNew={(name) => void pauseDeckNewToday(name)}
        onStudyDeck={(name) => {
          setTriageOpen(false);
          markOpenedFromHub("/start");
          setPhoneNavDir("push");
          navigate(`/study?deck=${enc(name)}&noNew=1&order=retrievability`);
        }}
      />

      {/* Quick-add Card Modal */}
      {newCardOpen && (
        <Suspense fallback={null}>
          <LazyCard
            open={newCardOpen}
            onOpenChange={setNewCardOpen}
            decks={cardDecks}
            types={cardTypes}
            defaultDeck={summary.today.topDecks[0]?.name}
            onCreated={() => {
              announceDataChange();
              void load();
            }}
          />
        </Suspense>
      )}
    </div>
  );
}
