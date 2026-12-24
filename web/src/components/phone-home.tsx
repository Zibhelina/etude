import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  Calendar,
  ChevronRight,
  FileText,
  History,
  Play,
  SlidersHorizontal,
  Sparkles,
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
} from "@/lib/home";
import { navigate } from "@/lib/router";
import { serverless } from "@/lib/native";
import { isNativeApp } from "@/lib/platform";
import { useI18n } from "@/lib/i18n";
import { haptic } from "@/lib/haptics";
import { EXIT_MS, usePresence } from "@/lib/motion-presence";
import {
  clearOpenedFromMore,
  markOpenedFromHub,
  setPhoneNavDir,
} from "@/lib/phone-nav";
import {
  PhoneCardGlyph,
  PhoneFlashcardsIcon,
  PhoneImportIcon,
  PhoneMarketIcon,
  PhoneNotebookIcon,
  PhonePenIcon,
} from "@/components/phone-icons";
import { PhoneGlassButton, PhoneMenuButton, useSheetDetent } from "@/components/phone-shell";
import { AskEtudeSheet } from "./phone-ask-popup";
import { Logo } from "@/components/logo";
import homeHorizonUrl from "@/assets/home-horizon.webp?url";
import { announceDataChange, prefillAskEtude } from "@/lib/agent-events";
import { SYNC_RECEIVED_EVENT } from "@/lib/sync";
import { useImportPicker } from "@/pages/deck-helpers";
import "./phone-home.css";
import {
  CustomizeTodaySheet,
  DeckArtImage,
  DEFAULT_PHONE_HOME_MODULES,
  HomeBreakdown,
  HomeCoverShelf,
  HomeDeckCarousel,
  HomeErrorBlock,
  HomeLoadingSkeleton,
  HomeMark,
  HomeTopBar,
  HomePathList,
  HomeShowcaseRibbon,
  PHONE_HOME_VIEW_OPTIONS,
  PhoneAgendaModule,
  PhoneEtudexModule,
  PhoneNotebookRail,
  PhoneQuickCaptureModule,
  PhoneSectionViewPicker,
  readPhoneHomeModules,
  sizeForModuleView,
  writePhoneHomeModules,
  type HomePathRow,
  type PhoneHomeAgendaView,
  type PhoneHomeCaptureView,
  type PhoneHomeEtudexView,
  type PhoneHomeFlashcardsView,
  type PhoneHomeModule,
  type PhoneHomeModuleId,
  type PhoneHomeModuleView,
  type PhoneHomeNotebookView,
} from "@/components/phone-home-primitives";
import { cn } from "@/lib/utils";

const enc = encodeURIComponent;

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

/** Titled Home bottom sheet: heading and Done on one line, open content below. */
function HomeSheet({ open, onClose, title, children }: {
  open: boolean;
  onClose(): void;
  title: string;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const presence = usePresence(open, EXIT_MS.drawer);
  const sheet = useSheetDetent({ open, onClose });
  const dialogRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const prior = document.activeElement;
    dialogRef.current?.focus({ preventScroll: true });
    return () => {
      if (prior instanceof HTMLElement && prior.isConnected) prior.focus({ preventScroll: true });
    };
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const h = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, [open, onClose]);

  if (!presence.mounted || typeof document === "undefined") return null;

  return createPortal(
    <div
      ref={dialogRef}
      tabIndex={-1}
      className="fixed inset-0 z-50 outline-none"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      data-state={presence.state}
      data-closing={presence.closing ? "" : undefined}
      aria-hidden={presence.closing || undefined}
      inert={presence.closing || undefined}
    >
      <div
        className="m-scrim-in score-scrim absolute inset-0"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onClick={presence.closing ? undefined : onClose}
      />
      <div
        ref={sheet.ref}
        className="m-glass-sheet-in score-sheet home-phone-root absolute! inset-x-0 bottom-0 flex max-h-[82dvh] flex-col overflow-hidden rounded-t-[var(--et-r-sheet)] border-t px-5 pb-[max(34px,env(safe-area-inset-bottom))]"
        data-state={presence.state}
        data-closing={presence.closing ? "" : undefined}
        onAnimationEnd={presence.onAnimationEnd}
        style={presence.closing ? undefined : sheet.style}
        {...sheet.handlers}
      >
        <div data-grab className="flex h-6 shrink-0 cursor-grab touch-none items-center justify-center active:cursor-grabbing">
          <span className="h-1 w-9 rounded-full bg-foreground/22" />
        </div>
        <header className="home-cust-bar is-start shrink-0">
          <h2 data-grab className="cursor-grab touch-none truncate active:cursor-grabbing">{title}</h2>
          <button
            type="button"
            className="home-cust-btn"
            onClick={() => {
              haptic("light");
              onClose();
            }}
          >
            {t("decks.common.done")}
          </button>
        </header>
        <div className="-mx-5 min-h-0 flex-1 overflow-y-auto overscroll-contain px-5">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

/** Overdue decks one by one in the `returning` state: study it, or pause its new cards for today. */
function TriageDecksSheet({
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

  const rootRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const h1Ref = useRef<HTMLHeadingElement>(null);
  const navTitleRef = useRef<HTMLSpanElement>(null);
  const [folded, setFolded] = useState(false);
  const [morphReady, setMorphReady] = useState(false);

  const summaryState = summary?.state ?? null;

  useEffect(() => {
    const syncMorph = () => {
      const root = rootRef.current;
      const h1 = h1Ref.current;
      const navTitle = navTitleRef.current;
      const bar = navTitle?.parentElement;
      if (!root || !h1 || !bar) {
        setMorphReady(false);
        return;
      }
      const hR = h1.getBoundingClientRect();
      const bR = bar.getBoundingClientRect();
      if (!hR.width || !bR.width) return;
      const scrollY = window.scrollY || document.documentElement.scrollTop || 0;
      const hCx0 = hR.left + hR.width / 2;
      const hCy0 = hR.top + scrollY + hR.height / 2;
      const navCx = bR.left + bR.width / 2;
      const navCy = bR.top + bR.height / 2;
      root.style.setProperty("--home-title-dx", `${(hCx0 - navCx).toFixed(2)}px`);
      root.style.setProperty("--home-title-dy", `${(hCy0 - navCy).toFixed(2)}px`);
      setMorphReady(true);
    };
    const update = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const c = Math.min(1, Math.max(0, y / 64));
      rootRef.current?.style.setProperty("--phone-collapse", String(c));
      rootRef.current?.style.setProperty("--phone-overscroll", `${Math.min(0, y)}px`);
      setFolded(c >= 0.85);
    };
    update();
    const raf = requestAnimationFrame(syncMorph);
    const ro = typeof ResizeObserver !== "undefined" && rootRef.current
      ? new ResizeObserver(syncMorph)
      : null;
    if (ro && rootRef.current) ro.observe(rootRef.current);
    window.addEventListener("scroll", update, { passive: true });
    return () => {
      cancelAnimationFrame(raf);
      ro?.disconnect();
      window.removeEventListener("scroll", update);
    };
  }, [loading, summaryState]);

  const request = useRef(0);
  const load = useCallback(async () => {
    const current = ++request.current;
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
    clearOpenedFromMore();
    void load();
    const onFocus = () => void load();
    const onSync = () => void load();
    window.addEventListener("focus", onFocus);
    window.addEventListener(SYNC_RECEIVED_EVENT, onSync);
    return () => {
      window.removeEventListener("focus", onFocus);
      window.removeEventListener(SYNC_RECEIVED_EVENT, onSync);
    };
  }, [load]);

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

  const launchShowcaseTour = useCallback(async () => {
    if (tourBusy) return;
    haptic("medium");
    setTourBusy(true);
    try {
      const decks = await api.decks();
      const existing = decks.find((d) => d.name === "Etude Showcase" && !d.archived);
      if (!existing) {
        const pack = JSON.parse((await import("../../../examples/showcase.pack.json?raw")).default);
        await api.importPack(pack);
        announceDataChange();
      }
      markOpenedFromHub("/start");
      setPhoneNavDir("push");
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
        haptic("light");
        setPhoneNavDir("push");
        navigate(`/deck?name=${enc(deck.deckName)}`);
        return;
      }
      if (typeof navigator !== "undefined" && navigator.onLine === false) {
        toast.info(t("home.market.offlineNotice"));
        return;
      }
      haptic("medium");
      setInstallingSlug(deck.slug);
      try {
        const res = await api.marketInstall(deck.slug, "deck");
        announceDataChange();
        await load();
        const installedName = res.ids?.[0] ?? deck.title;
        haptic("success");
        toast.success(t("home.market.installedToast", { title: deck.title }), {
          action: {
            label: t("home.market.open"),
            onClick: () => {
              setPhoneNavDir("push");
              navigate(`/deck?name=${enc(installedName)}`);
            },
          },
        });
      } catch (e) {
        if (typeof navigator !== "undefined" && navigator.onLine === false) {
          toast.info(t("home.market.offlineNotice"));
        } else {
          haptic("error");
          toast.error(t("home.market.installFailed"), {
            description: e instanceof Error ? e.message : undefined,
          });
        }
      } finally {
        setInstallingSlug((cur) => (cur === deck.slug ? null : cur));
      }
    },
    [load, t],
  );

  const handleSpreadBacklog = useCallback(async () => {
    if (spreadBusy) return;
    setSpreadBusy(true);
    try {
      const res = await homeApi.spreadBacklog(7);
      const undo = () => {
        setSpreadUndo(null);
        void homeApi
          .undoSpreadBacklog(res.token, res.previous)
          .then(() => {
            announceDataChange();
            void load();
            toast.success(t("home.returning.spreadUndoneToast"));
          })
          .catch((e) => {
            // Still spread: the undo stays on offer, unless a newer one took its place.
            setSpreadUndo((cur) => cur ?? undo);
            toast.error(e instanceof Error ? e.message : t("sync.action.tryAgain"));
          });
      };
      setSpreadUndo(() => undo);
      setSpreadOpen(false);
      announceDataChange();
      await load();
      haptic("success");
      toast.success(
        t("home.returning.spreadDoneToast", {
          count: res.count,
          n: fmtNumber(res.count),
          days: fmtNumber(res.days),
        }),
        {
          icon: <History className="size-[15px] text-[var(--phone-sub)]" strokeWidth={1.75} />,
          action: {
            label: t("home.returning.undo"),
            onClick: undo,
          },
        },
      );
    } catch (e) {
      haptic("error");
      toast.error(e instanceof Error ? e.message : t("home.error.title"));
    } finally {
      setSpreadBusy(false);
    }
  }, [spreadBusy, load, t, fmtNumber]);

  const openTriage = useCallback(async () => {
    haptic("light");
    setTriageFailed(false);
    setTriageDecks(null);
    setTriageOpen(true);
    try {
      const all = await api.decks();
      const roots = all.filter(
        (d) => !d.archived && d.depth === 0 && d.mode !== "watch" && d.review + d.learning + d.new > 0,
      );
      roots.sort((a, b) => b.review + b.learning - (a.review + a.learning));
      setTriageDecks(roots);
    } catch {
      setTriageFailed(true);
    }
  }, []);

  const pauseDeckNewToday = useCallback(
    async (deckName: string) => {
      if (!summary) return;
      setPausingDeck(deckName);
      try {
        const { config } = await api.deck(deckName);
        await api.updateDeck(deckName, {
          config: { ...config, todayLimits: {
            ...(config.todayLimits?.day === summary.today.day ? config.todayLimits : {}),
            day: summary.today.day, newPerDay: 0,
          } },
        });
        announceDataChange();
        setPausedDecks((prev) => new Set(prev).add(deckName));
        await load();
        toast.success(
          t("home.returning.pausedNewToast", { deck: deckName.split("::").pop() ?? deckName }),
        );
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
    haptic("selection");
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

  const renderFlashcardsModule = (view: PhoneHomeFlashcardsView) => {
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
  };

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
                    {renderFlashcardsModule(mod.view as PhoneHomeFlashcardsView)}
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
