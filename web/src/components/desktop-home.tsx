import { Action, CommandItem, CompactMenu } from "@/components/ui/workspace";
import { lazy, Suspense, useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Calendar,
  ChevronDown,
  CircleCheck,
  Clock3,
  FilePlus2,
  FileText,
  Layers,
  ListFilter,
  MoreHorizontal,
  Play,
  Plus,
  Search,
  SlidersHorizontal,
  Store,
  Settings2,
  Lightbulb,
} from "lucide-react";
import type { ComposerHandle } from "@/components/card-composer";
import { BatchReceipt } from "@/components/batch-receipt";
import { HomeEntry } from "@/components/home-entry";
import { ACCOUNT_EVENT } from "@/lib/account";
import { onWindowWake } from "@/lib/focus-wake";
import { STATUS_EVENT, type SyncSeen } from "@/lib/sync";
import { DATA_EVENT } from "@/lib/agent";
import "./home-entry.css";
import { toast } from "sonner";
import { api, type DeckNode, type ItemReceipt } from "@/lib/api";
import {
  homeApi,
  publishHomeSummary,
  readEarlyDiscoveryHidden,
  readSeasonedDiscoveryShown,
  writeEarlyDiscoveryHidden,
  writeSeasonedDiscoveryShown,
  type HomeDeckRow,
  type HomeSummary,
} from "@/lib/home";
import { HomeCalendar } from "@/components/home-calendar";
import { usePhone } from "@/lib/phone";
import { navigate } from "@/lib/router";
import { isNativeApp } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";
import { openDeckFinder } from "@/components/deck-finder";
import { announceDataChange } from "@/lib/agent-events";
import { studyRemainingCounts } from "@/lib/study-counts";

import { LazyHomeShelf } from "@/lib/lazy-pages";
const LazyNewItemDialog = lazy(() => import("@/components/item-editor").then((m) => ({ default: m.NewItemDialog })));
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
  HomeBreakdown,
  HomeCoverShelf,
  HomeErrorBlock,
  HomeLoadingSkeleton,
  HomeHand,
  HomePathList,
  HomeProgress,
  HomeSection,
  HomeRings,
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

export function DesktopHome({ active = true, onEntry }: { active?: boolean; onEntry?(entry: boolean): void }) {
  const { t, fmtDate, fmtNumber } = useI18n();
  const native = isNativeApp();
  const phone = usePhone();
  const sidebarCollapsed = useSidebarCollapsed();

  const [summary, setSummary] = useState<HomeSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [hideEarlyDiscovery, setHideEarlyDiscovery] = useState<boolean>(readEarlyDiscoveryHidden);
  const [showSeasonedDiscovery, setShowSeasonedDiscovery] = useState<boolean>(readSeasonedDiscoveryShown);

  const composer = useRef<ComposerHandle>(null);
  const [inSession, setInSession] = useState(false);
  const [receipt, setReceipt] = useState<ItemReceipt[]>([]);
  const receiptDoneBaseline = useRef(0);
  const [moreDeck, setMoreDeck] = useState<string>();
  const entry = inSession || summary?.lead === "entry";
  useEffect(() => { if (active) onEntry?.(!summary || entry); }, [active, onEntry, entry, summary]);
  const creatingNote = useRef(false);
  const root = useRef<HTMLDivElement>(null);

  const [spreadOpen, setSpreadOpen] = useState(false);
  const [spreadBusy, setSpreadBusy] = useState(false);
  const [triageOpen, setTriageOpen] = useState(false);
  const [triageDecks, setTriageDecks] = useState<DeckNode[] | null>(null);
  const [pausingDeck, setPausingDeck] = useState<string | null>(null);

  const [newCardOpen, setNewCardOpen] = useState(false);
  const [cardMounted, setCardMounted] = useState(false);

  // In-app navigation keeps this pane alive. Leaving the document entirely
  // (including a switch to a different collection host) cannot carry the draft.
  useEffect(() => {
    if (!inSession && !newCardOpen) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = true;
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [inSession, newCardOpen]);

  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
    try {
      const data = await homeApi.summary();
      if (current !== request.current) return;
      if (!data?.lead || !data.writableEmptyDecks) throw new Error("Home data unavailable");
      setSummary(data);
      setError(null);
      publishHomeSummary(data);
      if (data.today.done > receiptDoneBaseline.current) setReceipt([]);
    } catch (e) {
      if (current === request.current) setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (current === request.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!active) return;
    void load();
    let frame = 0;
    let received = 0;
    const refresh = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => void load());
    };
    const onSync = (event: Event) => {
      const n = (event as CustomEvent<SyncSeen>).detail?.received;
      if (n && n !== received) refresh();
      received = n ?? 0;
    };
    const offWake = onWindowWake(() => { if (document.visibilityState === "visible") refresh(); }, { visibility: true, cooldownMs: 1500 });
    window.addEventListener(ACCOUNT_EVENT, refresh);
    window.addEventListener(DATA_EVENT, refresh);
    window.addEventListener(STATUS_EVENT, onSync);
    return () => {
      request.current++;
      cancelAnimationFrame(frame);
      offWake();
      window.removeEventListener(ACCOUNT_EVENT, refresh);
      window.removeEventListener(DATA_EVENT, refresh);
      window.removeEventListener(STATUS_EVENT, onSync);
    };
  }, [load, active]);

  const openQuickCard = useCallback((deck?: string) => {
    if (entry) return composer.current?.focusQuestion();
    setMoreDeck(deck);
    setCardMounted(true);
    setNewCardOpen(true);
  }, [entry]);

  const createQuickNote = useCallback(async () => {
    if (creatingNote.current) return;
    creatingNote.current = true;
    const origin = location.href;
    try {
      const note = await api.createNote({ title: "" });
      announceDataChange();
      if (location.href === origin && root.current?.getClientRects().length) navigate(`/notes?id=${enc(note.id)}`);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    } finally {
      creatingNote.current = false;
    }
  }, [t]);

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
      const roots = all.filter((d) => !d.archived && d.depth === 0 && d.mode !== "watch" && studyRemainingCounts(d).total > 0);
      roots.sort((a, b) => {
        const ra = studyRemainingCounts(a), rb = studyRemainingCounts(b);
        return rb.review + rb.learning - (ra.review + ra.learning);
      });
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
    const earlyLike = summary.state === "early" || (summary.state === "caught_up" && summary.progress.totalDecks <= 1);
    if (earlyLike) {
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

  // Both the button and R use the current session mode. Never treat zero due as zero cards.
  const triggerPrimaryAction = useCallback(() => {
    if (!summary) return;
    if (entry) return composer.current?.focusQuestion();
    switch (summary.lead) {
      case "notes": {
        const note = summary.progress.latestNote;
        return navigate(note ? `/notes?id=${enc(note.id)}` : "/notes");
      }
      case "agenda": return navigate("/agenda");
      case "archive": return navigate("/?library=1&archive=1");
      case "course": return navigate(`/course?id=${enc(summary.course!.id)}`);
      case "watch": return navigate(`/watch?deck=${enc(summary.watchDeck!)}`);
    }
    if (summary.state === "returning") return navigate("/study?mode=warmup&limit=15&noNew=1&order=retrievability");
    if (summary.state === "caught_up") {
      if (summary.canStudyAhead) return navigate("/study?ahead=1");
      return navigate(summary.studyDeck ? `/deck?name=${enc(summary.studyDeck)}` : "/?library=1");
    }
    const only = summary.today.topDecks.length === 1 && summary.today.topDecks[0];
    navigate(only ? `/study?deck=${enc(only.name)}` : "/study");
  }, [summary, entry]);

  // Desktop-only Home shortcuts: R (primary CTA), N (new note), C (new card). Never bound on native mobile.
  useEffect(() => {
    if (native || !active || !summary) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.repeat || e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const home = root.current;
      if (!home?.getClientRects().length || e.keyCode === 229 || isTypingTarget(e.target) || isTypingTarget(document.activeElement)) return;
      if (home.closest("[inert], [hidden], .is-backgrounded, .notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const target = e.target instanceof Element ? e.target : document.activeElement;
      if (target && !home.contains(target) && target.closest(".note-pane, [data-screen-pane], [data-agent-panel], [role=dialog], [role=menu], [role=listbox]")) return;
      if (document.querySelector('[role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"], dialog[open]')) return;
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
  }, [native, active, summary, triggerPrimaryAction, createQuickNote, openQuickCard]);

  if (loading && !summary) return <HomeLoadingSkeleton />;
  if (error && !summary) {
    return (
      <HomeErrorBlock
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

  const refreshError = error && (
    <div className="home-refresh-error" role="alert">
      {t("home.error.title")} <button className="home-tool" onClick={() => void load()}>{t("home.error.tryAgain")}</button>
    </div>
  );
  const { today, progress, state: st, lead, watchDeck, course, studyDeck } = summary;
  const date = fmtDate(new Date(), { weekday: "long", month: "short", day: "numeric" });
  const returning = st === "returning";
  const caughtUp = st === "caught_up";
  const studying = lead === "study" && !returning && !caughtUp;
  const latest = progress.latestNote;
  const openNote = (id: string) => navigate(`/notes?id=${enc(id)}`);
  const openMarket = () => navigate("/market?kind=deck&filter=free");
  const openDeck = (deck: HomeDeckRow) => {
    if (deck.mode === "watch") navigate(`/watch?deck=${enc(deck.name)}`);
    else if (st === "returning") navigate(`/study?deck=${enc(deck.name)}&mode=warmup&limit=${Math.max(1, deck.due)}&noNew=1&order=retrievability`);
    else if (st === "caught_up") navigate(`/deck?name=${enc(deck.name)}`);
    else navigate(`/study?deck=${enc(deck.name)}`);
  };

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

  const tinyCollection = progress.totalDecks <= 1;
  const showSuggestionsToggle = lead === "study" && !returning;
  const discoveryExpanded =
    st === "early" || (st === "caught_up" && tinyCollection)
      ? !hideEarlyDiscovery
      : (st === "seasoned" || st === "caught_up") && showSeasonedDiscovery;

  const decks = returning ? today.warmupDecks : caughtUp ? today.tomorrowDecks : today.topDecks;
  const deckTitle = returning ? t("home.returning.warmupLabel") : caughtUp ? t("home.caughtUp.tomorrowLabel") : t("home.hero.upNext");
  const quiet = caughtUp && !summary.canStudyAhead;
  const primaryLabel = lead === "notes" ? t("home.entry.continue")
    : lead === "agenda" ? t("home.entry.agenda")
    : lead === "archive" ? t("home.entry.archive")
    : lead === "course" ? t("home.entry.course")
    : lead === "watch" ? t("decks.common.watch")
    : returning ? t("home.returning.cta")
    : quiet ? t(studyDeck ? "notes.editor.cards.openDeck" : "decks.common.decks")
    : caughtUp ? t("home.caughtUp.practiceAhead") : t(today.done ? "home.hero.continueCta" : "home.hero.startCta");
  const deckCount = returning ? today.warmupDeckCount : decks.length + (studying ? today.extraDueDecksCount : 0);
  const minutes = returning ? 4 : today.estimatedMinutes;
  const duration = `≈ ${t("stats.duration.minutes", { count: minutes, n: fmtNumber(minutes) })}`;
  const studyTitle = returning ? t("home.returning.headlineB")
    : studying && today.dueTotal > 0 ? t("home.upcoming.cardsTotal", { count: today.dueTotal, n: fmtNumber(today.dueTotal) })
    : undefined;
  const warmupTotal = returning ? today.warmupDecks.reduce((sum, d) => sum + d.due, 0) : 0;
  const progressDue = returning ? Math.max(0, warmupTotal - today.done) : today.dueTotal;
  const showProgress = (studying || returning) && today.done + progressDue > 0;
  const primaryAction = (
    <button type="button" className="home-cta" onClick={triggerPrimaryAction}
      aria-keyshortcuts={native ? undefined : "R"}>
      {lead === "notes" ? <FileText size={17} /> : studying || returning || lead === "watch" ? <Play size={15} fill="currentColor" /> : <ArrowRight size={17} />}
      <span>{primaryLabel}</span>
    </button>
  );

  const market = (
    <HomeSection title={t("home.market.title")} link={t("home.market.seeAll")} onOpen={openMarket}>
      <HomeCoverShelf compact decks={summary.discovery.freeMarketDecks}
        onSelect={(deck) => navigate(deck.installed && deck.deckName ? `/deck?name=${enc(deck.deckName)}`
          : `/market?kind=deck&filter=free&entry=deck/${enc(deck.slug)}`)} />
    </HomeSection>
  );
  const showPillars = st === "early" && discoveryExpanded && pillarRows.length > 0;

  const destinations = [];
  if (watchDeck && lead !== "watch") destinations.push({
    icon: <Play size={15} />, label: t("decks.common.watch"), name: watchDeck, href: `/watch?deck=${enc(watchDeck)}`,
  });
  if (course && lead !== "course") destinations.push({
    icon: <Layers size={16} />, label: t("home.entry.course"), name: course.name, href: `/course?id=${enc(course.id)}`,
  });
  const shelf = summary.hasNotes && <Suspense fallback={null}>
    <LazyHomeShelf items={summary.jumpBackIn} onOpen={openNote} />
  </Suspense>;
  // The dialog owns a separate expanded session, including its receipt, even if the last deck disappears.
  const dialog = cardMounted && <Suspense key="home-add-cards" fallback={null}>
    <LazyNewItemDialog open={newCardOpen} onOpenChange={setNewCardOpen} defaultDeck={moreDeck}
      onCreated={() => { setReceipt([]); announceDataChange(); }} />
  </Suspense>;
  if (entry) return (
    <div ref={root} className="home-root home-entry" data-home-state={st}>
      <div className="home-col">
        {refreshError}
        {dialog}
        <HomeEntry summary={summary} phone={phone} composer={composer} onSessionChange={setInSession}
          onNote={createQuickNote} onFinish={(saved) => {
            setInSession(false);
            if (saved.length) {
              receiptDoneBaseline.current = summary.today.done;
              setReceipt(saved);
              announceDataChange();
            }
          }} />
        <div className="home-destinations">
          {destinations.map(({ icon, label, name, href }) => (
            <button key={href} type="button" className="home-tool" onClick={() => navigate(href)}>
              {icon}{label} · {name}
            </button>
          ))}
          {summary.hasArchive && <button type="button" className="home-tool" onClick={() => navigate("/?library=1&archive=1")}>{t("home.entry.archive")}</button>}
        </div>
        {summary.hasCalendarEvents && <HomeCalendar summary={summary} />}
        {shelf}
      </div>
    </div>
  );
  return (
    <div ref={root} className="home-root" data-home-state={st} data-home-lead={lead}>
      <div className="home-col">
        <header className="home-head">
          <div className="home-day">
            <div className="home-greeting">{t("home.returning.headlineA")}</div>
            <button type="button" className="home-date" onClick={() => navigate("/agenda")} title={t("shell.nav.agenda")}>
              {date.charAt(0).toUpperCase() + date.slice(1)}
            </button>
          </div>
          <div className="home-tools">
            {(sidebarCollapsed || phone) && !native && (
              <Action variant="ghost" className="home-tool home-search" onClick={() => openDeckFinder()}
                aria-label={t("home.header.search")} title={t("home.header.search")}>
                <Search size={17} /><span>{t("home.header.search")}</span>
              </Action>
            )}
            <Action variant="ghost" className="home-tool" onClick={() => void createQuickNote()}
              aria-label={t("home.notesOnly.newNote")} title={t("home.notesOnly.newNote")} aria-keyshortcuts={native ? undefined : "N"}>
              <FilePlus2 size={17} /><span>{t("home.actions.note")}</span>
            </Action>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Action variant="ghost" icon className="home-tool" aria-label={t("home.header.optionsAria")}>
                  <MoreHorizontal size={19} />
                </Action>
              </DropdownMenuTrigger>
              <CompactMenu align="end">
                {destinations.map(({ icon, label, name, href }) => (
                  <CommandItem key={href} icon={icon} detail={name} onSelect={() => navigate(href)} title={name}>{label}</CommandItem>
                ))}
                {destinations.length > 0 && <DropdownMenuSeparator />}
                {showSuggestionsToggle && (
                  <CommandItem icon={<Lightbulb />} onSelect={toggleDiscovery}>
                    {discoveryExpanded ? t("home.footer.hideSuggestions") : t("home.footer.showSuggestions")}
                  </CommandItem>
                )}
                <CommandItem icon={<Store />} onSelect={openMarket}>{t("home.footer.exploreFreeMarket")}</CommandItem>
                <DropdownMenuSeparator />
                <CommandItem icon={<Settings2 />} onSelect={() => navigate("/settings#appearance")}>
                  {t("home.menu.defaultStartScreen")}
                </CommandItem>
              </CompactMenu>
            </DropdownMenu>
          </div>
        </header>

        {refreshError}
        {dialog}
        {receipt.length > 0 && today.done <= receiptDoneBaseline.current && (
          <BatchReceipt saved={receipt} onAddMore={openQuickCard} onReviewed={() => setReceipt([])} />
        )}
        <div className="home-desk">
          <div className="home-focus" data-studying={studying}>
            {lead === "study" && decks.length > 0 && (
              <HomeHand decks={decks} deckCount={deckCount} title={deckTitle} reviews={returning} tomorrow={caughtUp} onSelect={openDeck} />
            )}
            {studying && (
              <>
                <div className="home-session">
                  <h1>
                    <span className="sr-only">{t(st === "early" ? "home.hero.earlyKicker" : "home.hero.seasonedKicker")} </span>
                    <HomeRings today={today} />
                    <span>{studyTitle}</span>
                  </h1>
                  <span className="home-duration"><Clock3 size={16} />{duration}</span>
                </div>
                <HomeBreakdown review={today.dueReview} learning={today.dueLearning} news={today.dueNew} />
              </>
            )}
            {returning && (
              <>
                <div className="home-session">
                  <h1>
                    <HomeRings today={today} />
                    <span>{studyTitle}</span>
                  </h1>
                  <span className="home-duration"><Clock3 size={16} />{duration}</span>
                </div>
                <p className="home-copy home-brief">
                  <span>{t("editor.common.deckCount", { count: deckCount, n: fmtNumber(deckCount) })}</span>
                  <span>{t("home.returning.noNew")}</span>
                </p>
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
            {lead !== "study" && <h1>{lead === "notes" ? latest ? latest.title || t("notes.untitled.page") : t("shell.nav.notebook")
              : lead === "agenda" ? t("shell.nav.agenda") : lead === "archive" ? t("shell.nav.archive")
              : lead === "watch" ? watchDeck : course?.name}</h1>}
            {lead === "study" && !decks.length && studyDeck && (
              <button type="button" className="home-tool home-deck-name" onClick={() => navigate(`/deck?name=${enc(studyDeck)}`)}>{studyDeck}</button>
            )}
            <div className="home-launch">
              {returning ? (
                <div className="home-split">
                  {primaryAction}
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button type="button" className="home-disclose" aria-label={t("home.returning.options")}>
                        <ChevronDown size={17} />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuItem onSelect={() => setSpreadOpen(true)}>
                        <SlidersHorizontal size={16} />{t("home.returning.spreadAction")}
                      </DropdownMenuItem>
                      <DropdownMenuItem onSelect={() => void openTriage()}>
                        <ListFilter size={16} />{t("home.returning.triageAction")}
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              ) : primaryAction}
              {showProgress && <HomeProgress done={today.done} due={progressDue} />}
              <button type="button" className="home-tool home-add" onClick={() => openQuickCard()} aria-keyshortcuts={native ? undefined : "C"}>
                <Plus size={16} />{t(lead === "study" ? "decks.detail.addCards" : "wave1.makeCard")}
              </button>
              {caughtUp && latest && <button type="button" className="home-tool" onClick={() => openNote(latest.id)}>
                <FileText size={16} />{t("home.caughtUp.openRecentNote")}
              </button>}
              {tinyCollection && (
                <button
                  type="button"
                  data-home-market-shortcut
                  onClick={openMarket}
                  className="mt-1 inline-flex min-h-11 max-w-full items-center gap-2.5 rounded-[10px] border border-[var(--home-line)] bg-transparent px-3.5 py-2 text-left text-[13.5px] font-medium text-foreground hover:bg-[var(--home-hover)]"
                >
                  <Store size={15} className="text-[var(--home-muted)]" aria-hidden="true" />
                  <span className="truncate">{t("home.footer.exploreFreeMarket")}</span>
                  <ArrowRight size={14} className="text-[var(--home-muted)]" aria-hidden="true" />
                </button>
              )}
            </div>
          </div>
          <HomeCalendar summary={summary} />
        </div>

        {showSuggestionsToggle && discoveryExpanded && (
          <div className="home-grid">
            {showPillars && (
              <HomeSection title={t("home.discovery.alsoInEtude")} link={t("home.discovery.hide")} onOpen={toggleDiscovery}>
                <HomePathList rows={pillarRows} />
              </HomeSection>
            )}
            {market}
          </div>
        )}
        {shelf}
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
            <Action variant="outline" onClick={() => setSpreadOpen(false)} disabled={spreadBusy}>
              {t("decks.common.cancel")}
            </Action>
            <Action onClick={() => void handleSpreadBacklog()} disabled={spreadBusy}>
              {t("home.returning.spreadDialogConfirm")}
            </Action>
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
                          review: fmtNumber(d.review + studyRemainingCounts(d).learning),
                          newCount: fmtNumber(d.new),
                        })}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1.5">
                      {d.new > 0 && (
                        <Action
                          variant="ghost"
                          disabled={pausingDeck === d.name}
                          onClick={() => void pauseDeckNewToday(d.name)}
                        >
                          {t("home.returning.pauseNewToday")}
                        </Action>
                      )}
                      <Action
                        variant="outline"
                        onClick={() => {
                          setTriageOpen(false);
                          navigate(`/study?deck=${enc(d.name)}&noNew=1&order=retrievability`);
                        }}
                      >
                        {t("home.returning.studyDeck")}
                      </Action>
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </DialogContent>
      </Dialog>

    </div>
  );
}
