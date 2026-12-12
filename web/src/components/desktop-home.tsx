import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Calendar,
  CircleCheck,
  Clock3,
  CopyPlus,
  FilePlus2,
  FileText,
  Layers,
  ListFilter,
  MessageSquare,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { api, type DeckNode, type NoteSummary, type TypeSummary } from "@/lib/api";
import {
  homeApi,
  publishHomeSummary,
  readEarlyDiscoveryHidden,
  readSeasonedDiscoveryShown,
  writeEarlyDiscoveryHidden,
  writeSeasonedDiscoveryShown,
  type HomeDeckRow,
  type HomeSummary,
  type HomeUpcomingItem,
} from "@/lib/home";
import { homeNotes } from "@/lib/home-notes";
import { usePhone } from "@/lib/phone";
import { navigate } from "@/lib/router";
import { isNativeApp } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";
import { FINDER_KEY, openDeckFinder } from "@/components/deck-finder";
import { AGENT_SHORTCUT, announceDataChange, prefillAskEtude } from "@/components/agent-panel";
import { useImportPicker } from "@/pages/deck-helpers";
import { NewItemDialog } from "@/components/item-editor";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  HomeAsk,
  HomeBreakdown,
  HomeCoverShelf,
  HomeErrorBlock,
  HomeLoadingSkeleton,
  HomeNotebook,
  HomeOpenList,
  HomePathList,
  HomeProgress,
  HomeSection,
  HomeShowcase,
  HomeTimeline,
  type HomePathRow,
} from "@/components/home-primitives";

const enc = encodeURIComponent;

function isTypingTarget(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  return (
    !!el &&
    (el.isContentEditable ||
      /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName) ||
      !!el.closest?.("[contenteditable=true], .cm-editor, iframe, .excalidraw"))
  );
}

/** Observes whether the desktop sidebar is collapsed to rail or hidden, so Home never shows a duplicate Search box. */
function useSidebarCollapsed(): boolean {
  const read = () => {
    const el = document.querySelector<HTMLElement>("[data-shell-sidebar]");
    if (!el) return false;
    return el.hasAttribute("data-collapsed") || el.hasAttribute("data-none");
  };
  const [collapsed, setCollapsed] = useState<boolean>(() => (typeof document === "undefined" ? false : read()));
  useEffect(() => {
    const el = document.querySelector<HTMLElement>("[data-shell-sidebar]");
    if (!el) return;
    setCollapsed(read());
    const obs = new MutationObserver(() => setCollapsed(read()));
    obs.observe(el, { attributes: true, attributeFilter: ["data-collapsed", "data-none"] });
    return () => obs.disconnect();
  }, []);
  return collapsed;
}

export function DesktopHome() {
  const { t, locale, fmtDate, fmtNumber } = useI18n();
  const native = isNativeApp();
  const phone = usePhone();
  const sidebarCollapsed = useSidebarCollapsed();

  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pins, setPins] = useState<NoteSummary[]>([]);
  const [showAllPins, setShowAllPins] = useState(false);
  const [loading, setLoading] = useState(true);

  const [hideEarlyDiscovery, setHideEarlyDiscovery] = useState<boolean>(readEarlyDiscoveryHidden);
  const [showSeasonedDiscovery, setShowSeasonedDiscovery] = useState<boolean>(readSeasonedDiscoveryShown);

  const [tourBusy, setTourBusy] = useState(false);
  const [installingSlug, setInstallingSlug] = useState<string | null>(null);

  const [spreadOpen, setSpreadOpen] = useState(false);
  const [spreadBusy, setSpreadBusy] = useState(false);
  const [triageOpen, setTriageOpen] = useState(false);
  const [triageDecks, setTriageDecks] = useState<DeckNode[] | null>(null);
  const [pausingDeck, setPausingDeck] = useState<string | null>(null);

  const [newCardOpen, setNewCardOpen] = useState(false);
  const [cardDecks, setCardDecks] = useState<string[]>([]);
  const [cardTypes, setCardTypes] = useState<TypeSummary[]>([]);

  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    // The study queue is ready independently of local file pins.
    void api.pinnedNotes().then((items) => {
      if (current === request.current) setPins(items);
    }).catch(() => {});
    try {
      const data = await homeApi.summary();
      if (current !== request.current) return;
      setSummary(data);
      setError(null);
      publishHomeSummary(data);
    } catch (e) {
      if (current === request.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => {
      request.current++;
      window.removeEventListener("focus", onFocus);
    };
  }, [load]);

  const pickImport = useImportPicker(announceDataChange);

  const openQuickCard = useCallback(async () => {
    try {
      const [decks, types] = await Promise.all([api.decks(), api.types()]);
      setCardDecks(decks.filter((d) => !d.archived).map((d) => d.name));
      setCardTypes(types);
      setNewCardOpen(true);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    }
  }, [t]);

  const createQuickNote = useCallback(async () => {
    try {
      const note = await api.createNote({ title: "" });
      announceDataChange();
      navigate(`/notes?id=${enc(note.id)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    }
  }, [t]);

  const launchShowcaseTour = useCallback(async () => {
    if (tourBusy) return;
    setTourBusy(true);
    try {
      const decks = await api.decks();
      const existing = decks.find((d) => d.name === "Etude Showcase" && !d.archived);
      if (!existing) {
        const pack = JSON.parse((await import("../../../examples/showcase.pack.json?raw")).default);
        await api.importPack(pack);
        announceDataChange();
      }
      navigate(`/watch?deck=${enc("Etude Showcase")}`);
    } catch (e) {
      toast.error(t("settings.onboarding.showcaseFailed"), {
        description: e instanceof Error ? e.message.slice(0, 240) : undefined,
      });
    } finally {
      setTourBusy(false);
    }
  }, [tourBusy, t]);

  const handleInstallMarketDeck = useCallback(
    async (deck: HomeSummary["discovery"]["freeMarketDecks"][number]) => {
      if (deck.installed && deck.deckName) {
        navigate(`/deck?name=${enc(deck.deckName)}`);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        toast.info(t("home.market.offlineNotice"));
        return;
      }
      setInstallingSlug(deck.slug);
      try {
        const res = await api.marketInstall(deck.slug, "deck");
        announceDataChange();
        const installedName = res.ids?.[0] ?? deck.title;
        toast.success(t("home.market.installedToast", { title: deck.title }), {
          action: {
            label: t("home.market.open"),
            onClick: () => navigate(`/deck?name=${enc(installedName)}`),
          },
        });
      } catch (e) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          toast.info(t("home.market.offlineNotice"));
        } else {
          toast.error(t("home.market.installFailed"), {
            description: e instanceof Error ? e.message : undefined,
          });
        }
      } finally {
        setInstallingSlug(null);
      }
    },
    [t],
  );

  const handleSpreadBacklog = useCallback(async () => {
    if (spreadBusy) return;
    setSpreadBusy(true);
    try {
      const res = await homeApi.spreadBacklog(7);
      setSpreadOpen(false);
      announceDataChange();
      toast.success(t("home.returning.spreadDoneToast", { count: res.count, n: fmtNumber(res.count), days: fmtNumber(res.days) }), {
        action: {
          label: t("home.returning.undo"),
          onClick: () => {
            void homeApi
              .undoSpreadBacklog(res.token, res.previous)
              .then(() => {
                announceDataChange();
                toast.success(t("home.returning.spreadUndoneToast"));
              })
              .catch((e) => toast.error(e instanceof Error ? e.message : t("home.error.title")));
          },
        },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    } finally {
      setSpreadBusy(false);
    }
  }, [spreadBusy, t, fmtNumber]);

  const openTriage = useCallback(async () => {
    setTriageDecks(null);
    setTriageOpen(true);
    try {
      const all = await api.decks();
      const roots = all.filter((d) => !d.archived && d.depth === 0 && d.mode !== "watch" && d.review + d.learning + d.new > 0);
      roots.sort((a, b) => b.review + b.learning - (a.review + a.learning));
      setTriageDecks(roots);
    } catch {
      setTriageDecks([]);
    }
  }, []);

  const pauseDeckNewToday = useCallback(
    async (deckName: string) => {
      if (!summary) return;
      setPausingDeck(deckName);
      try {
        const detail = await api.deck(deckName);
        await api.updateDeck(deckName, {
          config: {
            ...detail.config,
            todayLimits: {
              ...(detail.config.todayLimits?.day === summary.today.day ? detail.config.todayLimits : {}),
              day: summary.today.day,
              newPerDay: 0,
            },
          },
        });
        setTriageDecks((rows) => rows?.map((d) => d.name === deckName ? { ...d, new: 0 } : d) ?? null);
        announceDataChange();
        toast.success(t("home.returning.pausedNewToast", { deck: deckName.split("::").pop() ?? deckName }));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t("home.error.title"));
      } finally {
        setPausingDeck(null);
      }
    },
    [summary, t],
  );

  const toggleDiscovery = useCallback(() => {
    if (!summary) return;
    if (summary.state === "early") {
      setHideEarlyDiscovery((prev) => {
        const next = !prev;
        writeEarlyDiscoveryHidden(next);
        return next;
      });
    } else {
      setShowSeasonedDiscovery((prev) => {
        const next = !prev;
        writeSeasonedDiscoveryShown(next);
        return next;
      });
    }
  }, [summary]);

  // Both the button and R use the current session mode.
  const triggerPrimaryAction = useCallback(() => {
    if (!summary) return;
    if (summary.state === "blank") {
      void launchShowcaseTour();
      return;
    }
    if (summary.state === "returning") {
      navigate("/study?mode=warmup&limit=15&noNew=1&order=retrievability");
      return;
    }
    if (summary.state === "caught_up") {
      navigate("/study?ahead=1");
      return;
    }
    if (summary.progress.totalCards === 0) {
      if (summary.progress.latestNote) navigate(`/notes?id=${enc(summary.progress.latestNote.id)}`);
      else void createQuickNote();
      return;
    }
    navigate("/study");
  }, [summary, launchShowcaseTour, createQuickNote]);

  const root = useRef<HTMLDivElement>(null);

  // Desktop-only Home shortcuts: R (primary CTA), N (new note), C (new card). Never bound on native mobile.
  useEffect(() => {
    if (native) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (isTypingTarget(e.target)) return;
      if (root.current?.closest(".notes-split.is-multi .note-pane:not(.is-focus)")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      const k = e.key.toLowerCase();
      if (k === "r") {
        e.preventDefault();
        triggerPrimaryAction();
      } else if (k === "n") {
        e.preventDefault();
        void createQuickNote();
      } else if (k === "c") {
        e.preventDefault();
        void openQuickCard();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [native, triggerPrimaryAction, createQuickNote, openQuickCard]);

  const greetingText = useMemo(() => {
    if (!summary?.greetingName) return "";
    const h = new Date().getHours();
    const bucket = h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
    return t(`home.greeting.${bucket}Named`, { name: summary.greetingName });
  }, [summary, locale, t]);

  if (loading && !summary) return <HomeLoadingSkeleton />;
  if (error && !summary) {
    return (
      <HomeErrorBlock
        onRetry={() => {
          setLoading(true);
          void load();
        }}
        onOpenLibrary={() => navigate("/")}
        onOpenNotebook={() => navigate("/notes")}
      />
    );
  }
  if (!summary) return null;

  const { today, progress, state: st } = summary;
  const date = fmtDate(new Date(), { weekday: "long", month: "short", day: "numeric" });
  const blank = st === "blank";
  const returning = st === "returning";
  const caughtUp = st === "caught_up";
  const notesOnly = !blank && progress.totalCards === 0;
  const studying = !blank && !returning && !caughtUp && !notesOnly;
  const { notes, hidden } = homeNotes(pins, summary.jumpBackIn, showAllPins);
  const chat = summary.jumpBackIn.find((item) => item.kind === "chat");
  const latest = progress.latestNote;
  const untouched = progress.hasUntouchedDeck;
  const kbdHint = (key: string) => native || phone ? null : <kbd aria-hidden="true">{key}</kbd>;
  const openNote = (id: string) => navigate(`/notes?id=${enc(id)}`);
  const openMarket = () => navigate("/market?kind=deck&filter=free");
  const openDeck = (deck: HomeDeckRow) => {
    if (deck.mode === "watch") navigate(`/watch?deck=${enc(deck.name)}`);
    else if (st === "returning") navigate(`/study?deck=${enc(deck.name)}&mode=warmup&limit=${Math.max(1, deck.due)}&noNew=1&order=retrievability`);
    else if (st === "caught_up") navigate(`/deck?name=${enc(deck.name)}`);
    else navigate(`/study?deck=${enc(deck.name)}`);
  };

  const openUpcoming = (item: HomeUpcomingItem) => {
    if (item.kind === "exam") navigate(`/study?deck=${enc(item.deck)}`);
    else if (item.kind === "task") openNote(item.noteId);
    else navigate("/agenda");
  };

  const day0Paths: HomePathRow[] = [
    {
      id: "market",
      icon: <Layers className="size-[19px]" strokeWidth={1.85} />,
      title: t("home.blank.pathMarketTitle"),
      description: t("home.blank.pathMarketDesc"),
      onClick: openMarket,
    },
    {
      id: "notes",
      icon: <FileText className="size-[19px]" strokeWidth={1.85} />,
      title: t("home.blank.pathNotesTitle"),
      description: t("home.blank.pathNotesDesc"),
      onClick: () => navigate("/notes"),
    },
    {
      id: "anki",
      icon: <Upload className="size-[19px]" strokeWidth={1.85} />,
      title: t("home.blank.pathImportTitle"),
      description: t("home.blank.pathImportDesc"),
      onClick: pickImport,
    },
  ];

  const pillarRows: HomePathRow[] = summary.discovery.unactivatedPillars
    .filter((p) => p !== "ask" && !(native && p === "types"))
    .slice(0, 2)
    .map((pillar) => {
      if (pillar === "notes") {
        return {
          id: "notes",
          icon: <FileText className="size-[19px]" strokeWidth={1.85} />,
          title: t("home.discovery.pillarNotesTitle"),
          description: t("home.discovery.pillarNotesDesc"),
          onClick: () => navigate("/notes"),
        };
      }
      if (pillar === "calendar") {
        return {
          id: "calendar",
          icon: <Calendar className="size-[19px]" strokeWidth={1.85} />,
          title: t("home.discovery.pillarCalendarTitle"),
          description: t("home.discovery.pillarCalendarDesc"),
          onClick: () => navigate("/agenda"),
        };
      }
      return {
        id: "types",
        icon: <SlidersHorizontal className="size-[19px]" strokeWidth={1.85} />,
        title: t("home.discovery.pillarTypesTitle"),
        description: t("home.discovery.pillarTypesDesc"),
        onClick: () => navigate("/types"),
      };
    });

  const showSuggestionsToggle = !blank && !returning;
  const discoveryExpanded =
    st === "early" ? !hideEarlyDiscovery : (st === "seasoned" || st === "caught_up") && showSeasonedDiscovery;

  const decks = returning ? today.warmupDecks : caughtUp ? today.tomorrowDecks : today.topDecks;
  const deckTitle = returning ? t("home.returning.warmupLabel") : caughtUp ? t("home.caughtUp.tomorrowLabel") : t("home.hero.upNext");
  const primaryLabel = blank ? t("home.blank.cta")
    : returning ? t("home.returning.cta")
    : caughtUp ? t("home.caughtUp.practiceAhead")
    : notesOnly ? t(latest ? "home.notesOnly.openLatestNote" : "home.notesOnly.newNote")
    : t(today.done ? "home.hero.continueCta" : "home.hero.startCta");
  const primaryAction = (
    <button type="button" className="home-cta" disabled={tourBusy} onClick={triggerPrimaryAction}
      aria-keyshortcuts={native ? undefined : "R"}>
      {caughtUp ? <ArrowRight size={17} /> : notesOnly ? <FileText size={17} /> : <Play size={15} fill="currentColor" />}
      <span>{primaryLabel}</span>
      {kbdHint("R")}
    </button>
  );

  const market = (
    <HomeSection title={t("home.market.title")} link={t("home.market.seeAll")} onOpen={openMarket}>
      <HomeCoverShelf compact decks={summary.discovery.freeMarketDecks} installingSlug={installingSlug}
        onSelect={(deck) => void handleInstallMarketDeck(deck)} />
    </HomeSection>
  );
  const showPillars = st === "early" && discoveryExpanded && pillarRows.length > 0;

  return (
    <div ref={root} className="home-root" data-home-state={st}>
      <div className="home-col">
        <header className="home-head">
          <div className="home-day">
            <button type="button" className="home-date" onClick={() => navigate("/agenda")} title={t("shell.nav.agenda")}>
              <Calendar size={16} aria-hidden="true" />
              {date.charAt(0).toUpperCase() + date.slice(1)}
            </button>
            {summary.greetingName && !blank && <span className="home-greeting">{greetingText}</span>}
          </div>
          <div className="home-tools">
            {(sidebarCollapsed || phone) && !native && (
              <button type="button" className="home-tool home-search" onClick={() => openDeckFinder()}
                aria-label={t("home.header.search")} title={t("home.header.search")}>
                <Search size={17} /><span>{t("home.header.search")}</span>{kbdHint(FINDER_KEY)}
              </button>
            )}
            <button type="button" className="home-tool" onClick={() => void createQuickNote()}
              aria-label={t("home.notesOnly.newNote")} title={t("home.notesOnly.newNote")} aria-keyshortcuts={native ? undefined : "N"}>
              <FilePlus2 size={17} /><span>{t("home.actions.note")}</span>{kbdHint("N")}
            </button>
            <button type="button" className="home-tool" onClick={() => void openQuickCard()}
              aria-label={t("editor.browse.newCard")} title={t("editor.browse.newCard")} aria-keyshortcuts={native ? undefined : "C"}>
              <CopyPlus size={17} /><span>{t("home.actions.card")}</span>{kbdHint("C")}
            </button>
            {!phone && (
              <button type="button" className="home-tool" onClick={() => prefillAskEtude("")}
                aria-label={t("shell.dock.askAria")} title={t("shell.dock.askAria")}>
                <MessageSquare size={17} /><span>{t("home.actions.ask")}</span>{kbdHint(AGENT_SHORTCUT)}
              </button>
            )}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button type="button" className="home-tool" aria-label={t("home.header.optionsAria")}>
                  <MoreHorizontal size={19} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-60">
                {showSuggestionsToggle && (
                  <DropdownMenuItem onSelect={toggleDiscovery}>
                    {discoveryExpanded ? t("home.footer.hideSuggestions") : t("home.footer.showSuggestions")}
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={openMarket}>{t("home.footer.exploreFreeMarket")}</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => void launchShowcaseTour()}>{t("home.menu.runInteractiveTour")}</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => navigate("/settings#appearance")}>
                  {t("home.menu.defaultStartScreen")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </header>

        {blank ? (
          <>
            <div className="home-hero home-welcome">
              <div>
                <h1>{t("home.greeting.welcome")}</h1>
                <p className="home-copy">{t("home.blank.body")}</p>
                <div className="home-actions">
                  {primaryAction}
                  <button type="button" className="home-tool" onClick={() => navigate("/")}>
                    <Plus size={16} />{t("home.blank.startFromScratch")}
                  </button>
                </div>
              </div>
              <HomeShowcase />
            </div>
            <div className="home-grid">
              <HomeSection title={t("home.blank.startHere")}><HomePathList rows={day0Paths} /></HomeSection>
              {market}
            </div>
          </>
        ) : (
          <>
            <div className="home-hero">
              <div className="min-w-0">
                {studying && (
                  <>
                    <h1 className="home-session">
                      <span className="sr-only">{t(st === "early" ? "home.hero.earlyKicker" : "home.hero.seasonedKicker")} </span>
                      <span>{fmtNumber(today.dueTotal)} {t("home.hero.cardsWord", { count: today.dueTotal })}</span>
                      <span className="home-duration">
                        <Clock3 size={17} />
                        ≈ {t("stats.duration.minutes", { count: today.estimatedMinutes, n: fmtNumber(today.estimatedMinutes) })}
                      </span>
                    </h1>
                    <HomeBreakdown review={today.dueReview} learning={today.dueLearning} news={today.dueNew} />
                  </>
                )}
                {returning && (
                  <>
                    <h1>{t("home.returning.headlineB")}</h1>
                    <p className="home-copy">{t("home.returning.warmupFootnote")}</p>
                  </>
                )}
                {caughtUp && (
                  <>
                    <h1 className="home-complete">
                      <CircleCheck size={34} strokeWidth={1.6} className="text-review" />
                      {t(today.done ? "home.caughtUp.headlineDone" : "home.caughtUp.headlineIdle")}
                    </h1>
                    <p className="home-copy">
                      {today.done > 0 && t("home.caughtUp.reviewedCount", { count: today.done, n: fmtNumber(today.done) })}{" "}
                      {today.tomorrowDue > 0
                        ? t("home.caughtUp.tomorrowScheduled", { count: today.tomorrowDue, n: fmtNumber(today.tomorrowDue) })
                        : t("home.caughtUp.tomorrowEmpty")}
                    </p>
                  </>
                )}
                {notesOnly && (
                  <>
                    <h1>{latest?.title || t("home.notesOnly.headline")}</h1>
                    <p className="home-copy">{t("home.notesOnly.body")}</p>
                  </>
                )}
              </div>
              <div className="home-launch">
                {primaryAction}
                {studying && today.done > 0 && <HomeProgress done={today.done} due={today.dueTotal} />}
                {returning && <span className="home-progress"><Clock3 size={15} />{t("home.returning.warmupMinutes")}</span>}
              </div>
              {returning && (
                <div className="home-options">
                  <button type="button" className="home-tool" onClick={() => setSpreadOpen(true)}>
                    <SlidersHorizontal size={16} />{t("home.returning.spreadAction")}
                  </button>
                  <button type="button" className="home-tool" onClick={() => void openTriage()}>
                    <ListFilter size={16} />{t("home.returning.triageAction")}
                  </button>
                </div>
              )}
              {caughtUp && (latest || untouched) && (
                <div className="home-options">
                  {latest && (
                    <button type="button" className="home-tool" onClick={() => openNote(latest.id)}>
                      <FileText size={16} />{t("home.caughtUp.openRecentNote")}
                    </button>
                  )}
                  {untouched && (
                    <button type="button" className="home-tool"
                      onClick={() => navigate(`/${untouched.mode === "watch" ? "watch" : "study"}?deck=${enc(untouched.name)}`)}>
                      <Layers size={16} />{t("home.caughtUp.playUntouchedDeck")}
                    </button>
                  )}
                </div>
              )}
            </div>

            <div className="home-grid">
              {decks.length > 0 && (
                <HomeSection title={deckTitle} link={t("shell.nav.library")} onOpen={() => navigate("/")}>
                  <HomeOpenList decks={decks} onSelect={openDeck} />
                  {returning && (
                    <p className="home-footnote">
                      {today.overdueDeckCount === 1
                        ? t("editor.common.reviewCount", { count: today.overdueReview, n: fmtNumber(today.overdueReview) })
                        : t("home.returning.body", { overdue: fmtNumber(today.overdueReview), decks: fmtNumber(today.overdueDeckCount) })}
                    </p>
                  )}
                  {studying && today.extraDueDecksCount > 0 && (
                    <button type="button" className="home-link" onClick={() => navigate("/")}>
                      {t("home.hero.moreDecks", { count: today.extraDueDecksCount, n: fmtNumber(today.extraDueDecksCount) })}
                    </button>
                  )}
                </HomeSection>
              )}
              {summary.upcoming.length > 0 && (
                <HomeSection title={t("home.upcoming.title")} link={t("shell.nav.agenda")} onOpen={() => navigate("/agenda")}>
                  <HomeTimeline items={summary.upcoming} onOpen={openUpcoming} />
                </HomeSection>
              )}
              {notes.length > 0 && (
                <HomeSection title={t("home.notebook.title")} link={t("shell.nav.notebook")} onOpen={() => navigate("/notes")}>
                  <HomeNotebook notes={notes} hidden={hidden} onExpand={() => setShowAllPins(true)} onOpen={openNote} />
                </HomeSection>
              )}
              <HomeSection title={t("home.discovery.pillarAskTitle")} link={t("agent.newChat")} onOpen={() => prefillAskEtude("")}>
                <HomeAsk chat={chat} onAsk={(text, convId) => prefillAskEtude(text, { convId })} />
              </HomeSection>
              {showPillars && (
                <HomeSection title={t("home.discovery.alsoInEtude")} link={t("home.discovery.hide")} onOpen={toggleDiscovery}>
                  <HomePathList rows={pillarRows} />
                </HomeSection>
              )}
              {discoveryExpanded && market}
            </div>
            {st === "early" && !discoveryExpanded && (
              <footer className="home-footer">
                <button type="button" onClick={toggleDiscovery}>
                  <Plus size={15} />{t("home.footer.showSuggestions")}
                </button>
                <button type="button" onClick={openMarket}>{t("home.footer.exploreFreeMarket")}</button>
                <button type="button" onClick={() => void launchShowcaseTour()}>{t("home.footer.interactiveShowcase")}</button>
              </footer>
            )}
          </>
        )}
      </div>

      {/* Spread Backlog Confirmation Dialog */}
      <Dialog open={spreadOpen} onOpenChange={setSpreadOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("home.returning.spreadDialogTitle")}</DialogTitle>
            <DialogDescription>
              {t("home.returning.spreadDialogBody", {
                overdue: fmtNumber(summary.today.overdueReview),
              })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSpreadOpen(false)} disabled={spreadBusy}>
              {t("decks.common.cancel")}
            </Button>
            <Button onClick={() => void handleSpreadBacklog()} disabled={spreadBusy}>
              {t("home.returning.spreadDialogConfirm")}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Triage Decks Dialog */}
      <Dialog open={triageOpen} onOpenChange={setTriageOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle>{t("home.returning.triageDialogTitle")}</DialogTitle>
            <DialogDescription>{t("home.returning.triageDialogBody")}</DialogDescription>
          </DialogHeader>
          <div className="max-h-72 divide-y divide-border/70 overflow-y-auto">
            {triageDecks === null ? (
              <div className="py-6 text-center text-sm text-muted-foreground">{t("decks.common.loading")}</div>
            ) : triageDecks.length === 0 ? (
              <div className="py-6 text-center text-sm text-muted-foreground">{t("home.caughtUp.headlineIdle")}</div>
            ) : (
              triageDecks.map((d) => {
                const leaf = d.name.split("::").pop() ?? d.name;
                return (
                  <div key={d.id} className="flex flex-wrap items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1 basis-28">
                      <div className="truncate text-sm font-medium text-foreground">{leaf}</div>
                      <div className="text-xs text-muted-foreground tabular-nums">
                        {t("home.returning.triageCounts", {
                          review: fmtNumber(d.review + d.learning),
                          newCount: fmtNumber(d.new),
                        })}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {d.new > 0 && (
                        <Button
                          size="sm"
                          variant="ghost"
                          disabled={pausingDeck === d.name}
                          onClick={() => void pauseDeckNewToday(d.name)}
                        >
                          {t("home.returning.pauseNewToday")}
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setTriageOpen(false);
                          navigate(`/study?deck=${enc(d.name)}&noNew=1&order=retrievability`);
                        }}
                      >
                        {t("home.returning.studyDeck")}
                      </Button>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* Quick-add Card Modal (+ Card / C shortcut) */}
      <NewItemDialog
        open={newCardOpen}
        onOpenChange={setNewCardOpen}
        decks={cardDecks}
        types={cardTypes}
        defaultDeck={summary.today.topDecks[0]?.name}
        onCreated={announceDataChange}
      />
    </div>
  );
}
