// Desktop Home v2 (open canvas first, max 1 filled surface per screen, container-query responsive).
// Pure editorial typography, static bundled artwork, and crisp hairline rules.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowRight,
  Calendar,
  ChevronRight,
  FileText,
  Layers,
  ListFilter,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Sparkles,
  Upload,
} from "lucide-react";
import { toast } from "sonner";
import { api, type DeckNode, type TypeSummary } from "@/lib/api";
import {
  homeApi,
  publishHomeSummary,
  readEarlyDiscoveryHidden,
  readSeasonedDiscoveryShown,
  writeEarlyDiscoveryHidden,
  writeSeasonedDiscoveryShown,
  type HomeDeckRow,
  type HomeRecentItem,
  type HomeSummary,
  type HomeUpcomingItem,
} from "@/lib/home";
import { navigate } from "@/lib/router";
import { isNativeApp } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";
import { FINDER_KEY, openDeckFinder } from "@/components/deck-finder";
import { announceDataChange, prefillAskEtude } from "@/components/agent-panel";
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
  HomeAskWhisper,
  HomeBreakdown,
  HomeCanvasSketch,
  HomeCoverShelf,
  HomeEmblem,
  HomeErrorBlock,
  HomeLoadingSkeleton,
  HomeNoteSheet,
  HomeOpenList,
  HomePathList,
  HomePdfSheet,
  HomeShowcaseRibbon,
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
  const { t, fmtDate, fmtNumber } = useI18n();
  const native = isNativeApp();
  const sidebarCollapsed = useSidebarCollapsed();

  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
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

  const load = useCallback(async () => {
    try {
      const data = await homeApi.summary();
      setSummary(data);
      setError(null);
      publishHomeSummary(data);
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const onFocus = () => void load();
    window.addEventListener("focus", onFocus);
    return () => window.removeEventListener("focus", onFocus);
  }, [load]);

  const pickImport = useImportPicker(() => {
    announceDataChange();
    void load();
  });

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
        await load();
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
    [load, t],
  );

  const handleSpreadBacklog = useCallback(async () => {
    if (spreadBusy) return;
    setSpreadBusy(true);
    try {
      const res = await homeApi.spreadBacklog(7);
      setSpreadOpen(false);
      announceDataChange();
      await load();
      toast.success(t("home.returning.spreadDoneToast", { count: res.count, n: fmtNumber(res.count), days: fmtNumber(res.days) }), {
        action: {
          label: t("home.returning.undo"),
          onClick: () => {
            void homeApi
              .undoSpreadBacklog(res.token, res.previous)
              .then(() => {
                announceDataChange();
                void load();
                toast.success(t("home.returning.spreadUndoneToast"));
              })
              .catch(() => {});
          },
        },
      });
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    } finally {
      setSpreadBusy(false);
    }
  }, [spreadBusy, load, t, fmtNumber]);

  const openTriage = useCallback(async () => {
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
        await api.updateDeck(deckName, { config: { todayLimits: { day: summary.today.day, newPerDay: 0 } } });
        announceDataChange();
        await load();
        toast.success(t("home.returning.pausedNewToast", { deck: deckName.split("::").pop() ?? deckName }));
      } catch (e) {
        toast.error(e instanceof Error ? e.message : t("home.error.title"));
      } finally {
        setPausingDeck(null);
      }
    },
    [summary, load, t],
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

  // Primary Hero action for both button click and desktop `R` shortcut.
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

  const primaryActionRef = useRef(triggerPrimaryAction);
  primaryActionRef.current = triggerPrimaryAction;
  const quickNoteRef = useRef(createQuickNote);
  quickNoteRef.current = createQuickNote;
  const quickCardRef = useRef(openQuickCard);
  quickCardRef.current = openQuickCard;

  // Desktop-only Home shortcuts: R (primary CTA), N (new note), C (new card). Never bound on native mobile.
  useEffect(() => {
    if (native) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      if (isTypingTarget(e.target)) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"]')) return;
      const k = e.key.toLowerCase();
      if (k === "r") {
        e.preventDefault();
        primaryActionRef.current();
      } else if (k === "n") {
        e.preventDefault();
        void quickNoteRef.current();
      } else if (k === "c") {
        e.preventDefault();
        void quickCardRef.current();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [native]);

  const greetingText = useMemo(() => {
    if (!summary) return "";
    if (summary.state === "blank") return t("home.greeting.welcome");
    const h = new Date().getHours();
    const bucket = h < 12 ? "morning" : h < 18 ? "afternoon" : "evening";
    if (summary.greetingName) {
      return t(`home.greeting.${bucket}Named`, { name: summary.greetingName });
    }
    return t(`home.greeting.${bucket}`);
  }, [summary, t]);

  const dateKicker = useMemo(() => {
    const raw = fmtDate(new Date(), { weekday: "long", month: "short", day: "numeric" });
    return raw ? raw.charAt(0).toUpperCase() + raw.slice(1) : "";
  }, [fmtDate]);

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

  const st = summary.state;
  const notesOnly = (st === "early" || st === "seasoned") && summary.progress.totalCards === 0;
  const kbdHint = (key: string) => (native ? null : <span className="home-kbd">{key}</span>);

  // Extract notebook items (strictly max 1 filled sheet + optional edgeless canvas sketch) & Ask whisper.
  const pageItem = summary.jumpBackIn.find((x): x is Extract<HomeRecentItem, { kind: "page" }> => x.kind === "page") ?? null;
  const pdfItem = !pageItem ? (summary.jumpBackIn.find((x): x is Extract<HomeRecentItem, { kind: "pdf" }> => x.kind === "pdf") ?? null) : null;
  const canvasItem = summary.jumpBackIn.find((x): x is Extract<HomeRecentItem, { kind: "canvas" }> => x.kind === "canvas") ?? null;
  const chatItem = summary.jumpBackIn.find((x): x is Extract<HomeRecentItem, { kind: "chat" }> => x.kind === "chat") ?? null;
  const hasNotebookObjects = Boolean(pageItem || pdfItem || canvasItem);

  const openDeck = (deck: HomeDeckRow) => {
    if (deck.mode === "watch") navigate(`/watch?deck=${enc(deck.name)}`);
    else if (st === "returning") navigate(`/study?deck=${enc(deck.name)}&mode=warmup&limit=${Math.max(1, deck.due)}&noNew=1&order=retrievability`);
    else if (st === "caught_up") navigate(`/deck?name=${enc(deck.name)}`);
    else navigate(`/study?deck=${enc(deck.name)}`);
  };

  const openUpcoming = (item: HomeUpcomingItem) => {
    if (item.kind === "exam") navigate(`/study?deck=${enc(item.deck)}`);
    else if (item.kind === "task") navigate(`/notes?id=${enc(item.noteId)}`);
    else navigate("/agenda");
  };

  const day0Paths: HomePathRow[] = [
    {
      id: "market",
      icon: <Layers className="size-[19px]" strokeWidth={1.85} />,
      title: t("home.blank.pathMarketTitle"),
      description: t("home.blank.pathMarketDesc"),
      onClick: () => navigate("/market?kind=deck&filter=free"),
    },
    {
      id: "notes-ask",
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
    .filter((p) => !(native && p === "types"))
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
      if (pillar === "ask") {
        return {
          id: "ask",
          icon: <Sparkles className="size-[19px]" strokeWidth={1.85} />,
          title: t("home.discovery.pillarAskTitle"),
          description: t("home.discovery.pillarAskDesc"),
          onClick: () => prefillAskEtude(t("agent.starter.notesToCards")),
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

  const showSuggestionsToggle = st !== "blank" && st !== "returning";
  const discoveryExpanded =
    st === "early" ? !hideEarlyDiscovery : (st === "seasoned" || st === "caught_up") && showSeasonedDiscovery;

  const progressTotal = summary.today.done + summary.today.dueTotal;
  const progressPct = progressTotal > 0 ? Math.min(100, Math.round((summary.today.done / progressTotal) * 100)) : 0;

  return (
    <main className="home-root" aria-labelledby="home-greeting" data-home-state={st}>
      <div className="home-scroll">
        <div className="home-col">
          {/* Greeting header */}
          <header className="home-head">
            <div className="min-w-0">
              <div className="home-kicker">{dateKicker}</div>
              <h1 id="home-greeting" className="home-h1">
                {greetingText}
              </h1>
              {st === "blank" && <p className="home-sub">{t("home.blank.suiteSubtitle")}</p>}
            </div>

            <div className="flex shrink-0 items-center gap-2">
              {sidebarCollapsed && !native && (
                <button
                  type="button"
                  className="home-search-btn"
                  onClick={() => openDeckFinder()}
                  aria-label={t("home.header.search")}
                >
                  <Search className="size-3.5" strokeWidth={2} aria-hidden="true" />
                  <span>{t("home.header.search")}</span>
                  <span className="home-kbd">{FINDER_KEY}</span>
                </button>
              )}

              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    className="home-ghost-ic"
                    aria-label={t("home.header.optionsAria")}
                  >
                    <MoreHorizontal className="size-[18px]" />
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-56">
                  {showSuggestionsToggle && (
                    <DropdownMenuItem onSelect={toggleDiscovery}>
                      {discoveryExpanded ? t("home.footer.hideSuggestions") : t("home.footer.showSuggestions")}
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem onSelect={() => navigate("/settings#appearance")}>
                    {t("home.menu.defaultStartScreen")}
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem onSelect={() => void launchShowcaseTour()}>
                    {t("home.menu.runInteractiveTour")}
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>
            </div>
          </header>

          {/* ─────────── HERO ROW ─────────── */}
          {st === "blank" && (
            <>
              <div className="home-row home-gap-hero">
                <section aria-labelledby="home-hero-blank">
                  <h2 id="home-hero-blank" className="home-hero-h">
                    {t("home.blank.headline")}
                  </h2>
                  <p className="home-hero-body">{t("home.blank.body")}</p>
                  <div className="home-acts">
                    <button
                      type="button"
                      className="home-cta"
                      disabled={tourBusy}
                      onClick={() => void launchShowcaseTour()}
                    >
                      <Play className="size-3.5 fill-current" aria-hidden="true" />
                      <span>{t("home.blank.cta")}</span>
                      {kbdHint("R")}
                    </button>
                    <button
                      type="button"
                      className="home-tact"
                      onClick={() => navigate("/")}
                    >
                      <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                      {t("home.blank.startFromScratch")}
                    </button>
                  </div>
                </section>
                <section aria-labelledby="home-start-here">
                  <div className="home-label">
                    <h2 id="home-start-here">{t("home.blank.startHere")}</h2>
                  </div>
                  <HomePathList rows={day0Paths} />
                </section>
              </div>
              <div className="home-gap-mid">
                <HomeShowcaseRibbon onLaunch={() => void launchShowcaseTour()} busy={tourBusy} />
              </div>
            </>
          )}

          {st === "caught_up" && (
            <div className="home-row home-gap-hero">
              <section aria-labelledby="home-hero-done" className="flex items-start gap-[22px]">
                <HomeEmblem kind="check" className="mt-1" />
                <div className="min-w-0">
                  <h2 id="home-hero-done" className="home-hero-h">
                    {summary.today.done > 0 ? (
                      <>
                        {t("home.caughtUp.headlineDone")}
                        <br />
                        <span className="home-soft">
                          {t("home.caughtUp.reviewedCount", { count: summary.today.done, n: fmtNumber(summary.today.done) })}
                        </span>
                      </>
                    ) : (
                      t("home.caughtUp.headlineIdle")
                    )}
                  </h2>
                  <p className="home-hero-body mt-3">
                    {summary.today.tomorrowDue > 0
                      ? t("home.caughtUp.tomorrowScheduled", {
                          count: summary.today.tomorrowDue,
                          n: fmtNumber(summary.today.tomorrowDue),
                        })
                      : t("home.caughtUp.tomorrowEmpty")}
                  </p>
                  <div className="home-acts-col">
                    <button type="button" className="home-tact" onClick={() => navigate("/study?ahead=1")}>
                      <ArrowRight className="size-[15px]" strokeWidth={1.9} aria-hidden="true" />
                      {t("home.caughtUp.practiceAhead")}
                    </button>
                    {summary.progress.latestNote && (
                      <button
                        type="button"
                        className="home-tact"
                        onClick={() => navigate(`/notes?id=${enc(summary.progress.latestNote!.id)}`)}
                      >
                        <FileText className="size-[15px]" strokeWidth={1.9} aria-hidden="true" />
                        {t("home.caughtUp.openRecentNote")}
                      </button>
                    )}
                    {summary.progress.hasUntouchedDeck && (
                      <button
                        type="button"
                        className="home-tact"
                        onClick={() => {
                          const d = summary.progress.hasUntouchedDeck!;
                          navigate(d.mode === "watch" ? `/watch?deck=${enc(d.name)}` : `/study?deck=${enc(d.name)}`);
                        }}
                      >
                        <Layers className="size-[15px]" strokeWidth={1.9} aria-hidden="true" />
                        {t("home.caughtUp.playUntouchedDeck")}
                      </button>
                    )}
                  </div>
                </div>
              </section>

              {summary.today.tomorrowDecks.length > 0 && (
                <section aria-labelledby="home-tomorrow">
                  <div className="home-label">
                    <h2 id="home-tomorrow">{t("home.caughtUp.tomorrowLabel")}</h2>
                    <button type="button" className="home-lnk" onClick={() => navigate("/")}>
                      {t("shell.nav.library")}
                      <ChevronRight className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <HomeOpenList decks={summary.today.tomorrowDecks} onSelect={openDeck} />
                </section>
              )}
            </div>
          )}

          {st === "returning" && (
            <div className="home-row home-gap-hero">
              <section aria-labelledby="home-hero-returning">
                <HomeEmblem kind="sunrise" className="mb-4" />
                <h2 id="home-hero-returning" className="home-hero-h">
                  {t("home.returning.headlineA")}
                  <br />
                  {t("home.returning.headlineB")}
                </h2>
                <p className="home-hero-body">
                  {t("home.returning.body", {
                    overdue: fmtNumber(summary.today.overdueReview),
                    decks: fmtNumber(Math.max(1, summary.today.overdueDeckCount)),
                  })}
                </p>
                <div className="home-acts">
                  <button
                    type="button"
                    className="home-cta"
                    onClick={() => navigate("/study?mode=warmup&limit=15&noNew=1&order=retrievability")}
                  >
                    <Play className="size-3.5 fill-current" aria-hidden="true" />
                    <span>{t("home.returning.cta")}</span>
                    {kbdHint("R")}
                  </button>
                  <div className="home-acts-row2">
                    <button type="button" className="home-tact" onClick={() => setSpreadOpen(true)}>
                      <SlidersHorizontal className="size-[15px]" strokeWidth={1.9} aria-hidden="true" />
                      {t("home.returning.spreadAction")}
                    </button>
                    <button type="button" className="home-tact" onClick={() => void openTriage()}>
                      <ListFilter className="size-[15px]" strokeWidth={1.9} aria-hidden="true" />
                      {t("home.returning.triageAction")}
                    </button>
                  </div>
                </div>
              </section>

              {summary.today.warmupDecks.length > 0 && (
                <section aria-labelledby="home-warmup">
                  <div className="home-label">
                    <h2 id="home-warmup">{t("home.returning.warmupLabel")}</h2>
                    <span className="tabular-nums">{t("home.returning.warmupMinutes")}</span>
                  </div>
                  <HomeOpenList
                    decks={summary.today.warmupDecks}
                    onSelect={openDeck}
                    footnote={t("home.returning.warmupFootnote")}
                  />
                </section>
              )}
            </div>
          )}

          {(st === "early" || st === "seasoned") && notesOnly && (
            <div className="home-row home-gap-hero">
              <section aria-labelledby="home-hero-notes">
                <div className="home-label mb-2">
                  <h2 id="home-hero-notes">{t("home.notesOnly.kicker")}</h2>
                </div>
                <h2 className="home-hero-h">{t("home.notesOnly.headline")}</h2>
                <p className="home-hero-body">{t("home.notesOnly.body")}</p>
                <div className="home-acts">
                  <button type="button" className="home-cta" onClick={triggerPrimaryAction}>
                    <FileText className="size-4" aria-hidden="true" />
                    <span>
                      {summary.progress.latestNote
                        ? t("home.notesOnly.openLatestNote")
                        : t("home.notesOnly.newNote")}
                    </span>
                    {kbdHint("R")}
                  </button>
                  <button
                    type="button"
                    className="home-tact"
                    onClick={() => prefillAskEtude(t("agent.starter.notesToCards"))}
                  >
                    <Sparkles className="size-3.5" aria-hidden="true" />
                    {t("home.notesOnly.turnIntoCards")}
                  </button>
                </div>
              </section>
            </div>
          )}

          {(st === "early" || st === "seasoned") && !notesOnly && (
            <div className="home-row home-gap-hero">
              <section aria-labelledby="home-hero-session">
                <div className="home-label mb-0">
                  <h2 id="home-hero-session">
                    {st === "early" ? t("home.hero.earlyKicker") : t("home.hero.seasonedKicker")}
                  </h2>
                </div>
                <div className="home-num-line">
                  <span className="home-big-num tabular-nums">{fmtNumber(summary.today.dueTotal)}</span>
                  <span className="home-num-unit">
                    {t("home.hero.cardsWord", { count: summary.today.dueTotal })}{" "}
                    <span>· ~{fmtNumber(Math.max(1, summary.today.estimatedMinutes))} min</span>
                  </span>
                </div>
                <HomeBreakdown
                  review={summary.today.dueReview}
                  learning={summary.today.dueLearning}
                  news={summary.today.dueNew}
                />
                {summary.today.done > 0 && (
                  <div className="home-rule-line">
                    <div
                      className="home-rule"
                      role="progressbar"
                      aria-valuenow={progressPct}
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-label={t("home.hero.reviewedToday", {
                        count: summary.today.done,
                        n: fmtNumber(summary.today.done),
                      })}
                    >
                      <i style={{ width: `${Math.max(progressPct, 3)}%` }} />
                    </div>
                    <span className="home-rule-cap tabular-nums">
                      {t("home.hero.reviewedToday", {
                        count: summary.today.done,
                        n: fmtNumber(summary.today.done),
                      })}
                    </span>
                  </div>
                )}
                <div className="home-acts">
                  <button type="button" className="home-cta" onClick={() => navigate("/study")}>
                    <Play className="size-3.5 fill-current" aria-hidden="true" />
                    <span>
                      {summary.today.done > 0 ? t("home.hero.continueCta") : t("home.hero.startCta")}
                    </span>
                    {kbdHint("R")}
                  </button>
                  <button type="button" className="home-tact" onClick={() => void createQuickNote()}>
                    <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                    {t("home.actions.note")}
                  </button>
                  <button type="button" className="home-tact" onClick={() => void openQuickCard()}>
                    <Plus className="size-3.5" strokeWidth={2} aria-hidden="true" />
                    {t("home.actions.card")}
                  </button>
                  <button
                    type="button"
                    className="home-tact"
                    onClick={() => prefillAskEtude("")}
                  >
                    <Sparkles className="size-3.5" strokeWidth={1.9} aria-hidden="true" />
                    {t("home.actions.ask")}
                  </button>
                </div>
              </section>

              {summary.today.topDecks.length > 0 && (
                <section aria-labelledby="home-up-next">
                  <div className="home-label">
                    <h2 id="home-up-next">{t("home.hero.upNext")}</h2>
                    <button type="button" className="home-lnk" onClick={() => navigate("/")}>
                      {t("shell.nav.library")}
                      <ChevronRight className="size-3.5" aria-hidden="true" />
                    </button>
                  </div>
                  <HomeOpenList
                    decks={summary.today.topDecks}
                    onSelect={openDeck}
                    footnote={
                      summary.today.extraDueDecksCount > 0
                        ? t("home.hero.moreDecks", {
                            count: summary.today.extraDueDecksCount,
                            n: fmtNumber(summary.today.extraDueDecksCount),
                          })
                        : null
                    }
                  />
                </section>
              )}
            </div>
          )}

          {/* ─────────── BODY ROW (Notebook, Upcoming, Ask Whisper, Discovery) ─────────── */}
          {st === "blank" && (
            <section className="home-gap-sec" aria-labelledby="home-market-blank">
              <div className="home-label">
                <h2 id="home-market-blank">{t("home.market.title")}</h2>
                <button
                  type="button"
                  className="home-lnk"
                  onClick={() => navigate("/market?kind=deck&filter=free")}
                >
                  {t("home.market.seeAll")}
                  <ChevronRight className="size-3.5" aria-hidden="true" />
                </button>
              </div>
              <HomeCoverShelf
                decks={summary.discovery.freeMarketDecks}
                installingSlug={installingSlug}
                onSelect={(d) => void handleInstallMarketDeck(d)}
              />
            </section>
          )}

          {st === "early" && (
            <>
              {(hasNotebookObjects || summary.upcoming.length > 0 || (discoveryExpanded && pillarRows.length > 0) || chatItem) && (
                <div className="home-row home-gap-sec">
                  {hasNotebookObjects && (
                    <section aria-labelledby="home-nb-early">
                      <div className="home-label">
                        <h2 id="home-nb-early">{t("home.notebook.title")}</h2>
                        <button type="button" className="home-lnk" onClick={() => navigate("/notes")}>
                          {t("shell.nav.notebook")}
                          <ChevronRight className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="home-nb-pair">
                        {pageItem && (
                          <HomeNoteSheet item={pageItem} onOpen={() => navigate(`/notes?id=${enc(pageItem.id)}`)} />
                        )}
                        {pdfItem && (
                          <HomePdfSheet item={pdfItem} onOpen={() => navigate(`/notes?id=${enc(pdfItem.id)}`)} />
                        )}
                        {canvasItem && (
                          <HomeCanvasSketch item={canvasItem} onOpen={() => navigate(`/notes?id=${enc(canvasItem.id)}`)} />
                        )}
                      </div>
                    </section>
                  )}

                  {summary.upcoming.length > 0 ? (
                    <section aria-labelledby="home-up-early">
                      <div className="home-label">
                        <h2 id="home-up-early">{t("home.upcoming.title")}</h2>
                        <button type="button" className="home-lnk" onClick={() => navigate("/agenda")}>
                          {t("shell.nav.agenda")}
                          <ChevronRight className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <HomeTimeline items={summary.upcoming} onOpen={openUpcoming} />
                      {chatItem && (
                        <div className="mt-9">
                          <HomeAskWhisper
                            item={chatItem}
                            onOpen={() => prefillAskEtude("", { convId: chatItem.id })}
                          />
                        </div>
                      )}
                    </section>
                  ) : discoveryExpanded && pillarRows.length > 0 ? (
                    <section aria-labelledby="home-also-early">
                      <div className="home-label">
                        <h2 id="home-also-early">{t("home.discovery.alsoInEtude")}</h2>
                        <button type="button" className="home-lnk" onClick={toggleDiscovery}>
                          {t("home.discovery.hide")}
                        </button>
                      </div>
                      <HomePathList rows={pillarRows} />
                    </section>
                  ) : chatItem ? (
                    <section aria-labelledby="home-ask-early">
                      <h2 id="home-ask-early" className="sr-only">{t("home.ask.lastConversation")}</h2>
                      <HomeAskWhisper
                        item={chatItem}
                        onOpen={() => prefillAskEtude("", { convId: chatItem.id })}
                      />
                    </section>
                  ) : null}
                </div>
              )}

              {discoveryExpanded ? (
                <section className="home-gap-sec" aria-labelledby="home-market-early">
                  <div className="home-label">
                    <h2 id="home-market-early">{t("home.market.title")}</h2>
                    <span className="flex items-center gap-4">
                      {pillarRows.length === 0 && (
                        <button type="button" className="home-lnk" onClick={toggleDiscovery}>
                          {t("home.discovery.hide")}
                        </button>
                      )}
                      <button
                        type="button"
                        className="home-lnk"
                        onClick={() => navigate("/market?kind=deck&filter=free")}
                      >
                        {t("home.market.seeAll")}
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                  <HomeCoverShelf
                    decks={summary.discovery.freeMarketDecks}
                    installingSlug={installingSlug}
                    onSelect={(d) => void handleInstallMarketDeck(d)}
                  />
                </section>
              ) : (
                <div className="home-quiet-footer home-gap-sec">
                  <button type="button" onClick={() => navigate("/market?kind=deck&filter=free")}>
                    {t("home.footer.exploreFreeMarket")}
                  </button>
                  <span className="home-sep" aria-hidden="true">·</span>
                  <button type="button" onClick={() => void launchShowcaseTour()}>
                    {t("home.footer.interactiveShowcase")}
                  </button>
                  <span className="home-sep" aria-hidden="true">·</span>
                  <button type="button" onClick={toggleDiscovery}>
                    {t("home.footer.showSuggestions")}
                  </button>
                </div>
              )}
            </>
          )}

          {(st === "seasoned" || st === "caught_up" || st === "returning") && (
            <>
              {(hasNotebookObjects || summary.upcoming.length > 0 || chatItem) && (
                <div className="home-row home-gap-sec">
                  {hasNotebookObjects && (
                    <section aria-labelledby="home-nb-active">
                      <div className="home-label">
                        <h2 id="home-nb-active">{t("home.notebook.title")}</h2>
                        <button type="button" className="home-lnk" onClick={() => navigate("/notes")}>
                          {t("shell.nav.notebook")}
                          <ChevronRight className="size-3.5" aria-hidden="true" />
                        </button>
                      </div>
                      <div className="home-nb-pair">
                        {pageItem && (
                          <HomeNoteSheet item={pageItem} onOpen={() => navigate(`/notes?id=${enc(pageItem.id)}`)} />
                        )}
                        {pdfItem && (
                          <HomePdfSheet item={pdfItem} onOpen={() => navigate(`/notes?id=${enc(pdfItem.id)}`)} />
                        )}
                        {canvasItem && (
                          <HomeCanvasSketch item={canvasItem} onOpen={() => navigate(`/notes?id=${enc(canvasItem.id)}`)} />
                        )}
                      </div>
                    </section>
                  )}

                  {(summary.upcoming.length > 0 || chatItem) && (
                    <section aria-labelledby={summary.upcoming.length > 0 ? "home-up-active" : "home-ask-active"}>
                      {summary.upcoming.length > 0 ? (
                        <>
                          <div className="home-label">
                            <h2 id="home-up-active">{t("home.upcoming.title")}</h2>
                            <button type="button" className="home-lnk" onClick={() => navigate("/agenda")}>
                              {t("shell.nav.agenda")}
                              <ChevronRight className="size-3.5" aria-hidden="true" />
                            </button>
                          </div>
                          <HomeTimeline items={summary.upcoming} onOpen={openUpcoming} />
                        </>
                      ) : (
                        <h2 id="home-ask-active" className="sr-only">
                          {t("home.ask.lastConversation")}
                        </h2>
                      )}
                      {chatItem && (
                        <div className={summary.upcoming.length > 0 ? "mt-9" : ""}>
                          <HomeAskWhisper
                            item={chatItem}
                            onOpen={() => prefillAskEtude("", { convId: chatItem.id })}
                          />
                        </div>
                      )}
                    </section>
                  )}
                </div>
              )}

              {(st === "seasoned" || st === "caught_up") && discoveryExpanded && (
                <section className="home-gap-sec" aria-labelledby="home-market-expanded">
                  <div className="home-label">
                    <h2 id="home-market-expanded">{t("home.market.title")}</h2>
                    <span className="flex items-center gap-4">
                      <button type="button" className="home-lnk" onClick={toggleDiscovery}>
                        {t("home.discovery.hide")}
                      </button>
                      <button
                        type="button"
                        className="home-lnk"
                        onClick={() => navigate("/market?kind=deck&filter=free")}
                      >
                        {t("home.market.seeAll")}
                        <ChevronRight className="size-3.5" aria-hidden="true" />
                      </button>
                    </span>
                  </div>
                  <HomeCoverShelf
                    decks={summary.discovery.freeMarketDecks}
                    installingSlug={installingSlug}
                    onSelect={(d) => void handleInstallMarketDeck(d)}
                  />
                </section>
              )}

              <div className="home-quiet-footer home-gap-sec">
                <button type="button" onClick={() => navigate("/market?kind=deck&filter=free")}>
                  {t("home.footer.exploreFreeMarket")}
                </button>
                <span className="home-sep" aria-hidden="true">·</span>
                <button type="button" onClick={() => void launchShowcaseTour()}>
                  {t("home.footer.interactiveShowcase")}
                </button>
                {showSuggestionsToggle && (
                  <>
                    <span className="home-sep" aria-hidden="true">·</span>
                    <button type="button" onClick={toggleDiscovery}>
                      {discoveryExpanded ? t("home.discovery.hide") : t("home.footer.showSuggestions")}
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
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
                  <div key={d.id} className="flex items-center justify-between gap-3 py-2.5">
                    <div className="min-w-0 flex-1">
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
        onCreated={() => {
          announceDataChange();
          void load();
        }}
      />
    </main>
  );
}
