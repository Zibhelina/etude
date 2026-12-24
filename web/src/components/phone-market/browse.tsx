import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownUp, Check, Loader2, RefreshCw, Search, SearchX, WifiOff, X } from "lucide-react";
import { toast } from "sonner";
import { ActionSheet, PhoneAskButton, PhoneGlassButton, PhoneMenuButton } from "@/components/phone-shell";
import { withSlot } from "@/components/market-detail";
import { useBusyKeys } from "@/lib/use-busy-keys";
import { api, type MarketEntry } from "@/lib/api";
import { appleDecks, STOREKIT_EVENT } from "@/lib/storekit";
import { haptic } from "@/lib/haptics";
import { navigate } from "@/lib/router";
import { canShowPurchases, isIOSApp, isNativeApp } from "@/lib/platform";
import { announceDataChange } from "@/lib/agent-events";
import { notifyPluginsChanged } from "@/lib/plugins";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { MARKET_SORTS, type MarketSort } from "../../../../src/core/market-sort.ts";
import { cn } from "@/lib/utils";
import { FILTER_KEY, isSoon } from "@/lib/market-helpers";
import { type PhoneMarketAnyItem, type PhoneMarketFilter, type PhoneMarketItem, type PhoneMarketTab, type PhoneSoonItem, openInstalledEntry } from "./model.ts";
import { AppStoreRow, AppStoreShelf, PhoneFeaturedCarousel } from "./rows.tsx";
import { PhoneMarketSkeleton, PhoneMarketState } from "./states.tsx";

// ============================================================================
// MOBILE MARKET BROWSE (HOME + SEARCH + CATEGORY + YOURS)
// ============================================================================

export function PhoneMarketBrowse({
  data,
  error,
  refreshing,
  tab,
  filter,
  freeOnly = false,
  onClearFreeOnly,
  query,
  setQuery,
  setTab,
  setFilter,
  items,
  decks,
  sort,
  setSort,
  soon,
  featured,
  shown,
  counts,
  yoursCount,
  hiddenAuthorsCount,
  paidAvailable,
  paidSignedIn,
  onRefresh,
  onOpen,
  onTry,
  onChanged,
  YoursComponent,
  SellingComponent,
}: {
  data: { repo: string; url: string; selectedTheme: string; entries: MarketEntry[] } | null;
  error: string | null;
  refreshing: boolean;
  tab: PhoneMarketTab;
  filter: PhoneMarketFilter;
  freeOnly?: boolean;
  onClearFreeOnly?(): void;
  query: string;
  setQuery(q: string): void;
  setTab(t: PhoneMarketTab): void;
  setFilter(f: PhoneMarketFilter): void;
  items: PhoneMarketItem[];
  /** The free decks, most downloaded first. */
  decks: PhoneMarketItem[];
  sort: MarketSort;
  setSort(s: MarketSort): void;
  soon: { paid: false; soon: true; key: string; e: PhoneSoonItem }[];
  featured: PhoneMarketItem[];
  shown: PhoneMarketAnyItem[];
  counts: Record<PhoneMarketFilter, number>;
  yoursCount: number;
  hiddenAuthorsCount: number;
  paidAvailable: boolean;
  paidSignedIn: boolean;
  onRefresh(): void;
  onOpen(it: PhoneMarketAnyItem): void;
  onTry(e: MarketEntry): void;
  onChanged(): void;
  YoursComponent: React.ReactNode;
  SellingComponent: React.ReactNode;
}) {
  const { t } = useI18n();
  const [sortOpen, setSortOpen] = useState(false);
  const sortLabel: Record<MarketSort, string> = { popular: t("market.sort.popular"), liked: t("market.sort.liked"), new: t("market.sort.new"), name: t("market.sort.name") };
  const [busyKeys, whileBusy] = useBusyKeys();
  const marketRootRef = useRef<HTMLDivElement>(null);
  const [applePrices, setApplePrices] = useState<Record<string, string>>({});
  const searchInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const measure = () => {
      const y = window.scrollY || document.documentElement.scrollTop || 0;
      const c = Math.min(1, Math.max(0, y / 56));
      marketRootRef.current?.style.setProperty("--phone-collapse", String(c));
    };
    window.addEventListener("scroll", measure, { passive: true });
    measure();
    return () => window.removeEventListener("scroll", measure);
  }, []);

  const handleQuickAction = useCallback(
    async (it: PhoneMarketAnyItem) => {
      if (isSoon(it)) {
        onOpen(it);
        return;
      }
      if (it.paid) {
        if (it.e.installed === "installed") {
          navigate("/?library=1");
          return;
        }
        onOpen(it);
        return;
      }
      const f = it.e;
      if (f.kind === "theme") {
        if (f.installed === "installed") openInstalledEntry(f);
        else onTry(f);
        return;
      }
      if (f.installed === "installed") {
        openInstalledEntry(f);
        return;
      }
      await whileBusy(it.key, async () => {
        try {
          const r = await api.marketInstall(f.id, f.kind);
          if (f.kind === "plugin") notifyPluginsChanged();
          if (f.kind === "deck") announceDataChange();
          haptic("success");
          toast.success(
            r.result === "updated"
              ? t("market.toast.updatedEntry", { name: f.name })
              : t("market.toast.installedEntry", { name: f.name }),
            {
              description:
                f.kind === "deck" || f.kind === "course"
                  ? t("market.toast.inLibrary")
                  : f.kind === "plugin"
                    ? t(r.report?.pausedForPermissions ? "market.toast.pluginPaused" : "market.toast.pluginManage")
                    : undefined,
            },
          );
          onChanged();
        } catch (err) {
          haptic("error");
          toast.error(t("market.toast.installFailed"), { description: (err as Error).message });
        }
      });
    },
    [onOpen, onTry, onChanged, t, whileBusy],
  );

  const filterKinds: PhoneMarketFilter[] = useMemo(() => {
    const base: PhoneMarketFilter[] = isNativeApp()
      ? ["all", "deck", "course", "type", "theme"]
      : ["all", "deck", "course", "plugin", "type", "theme"];
    return base.filter((k) => k === "all" || counts[k] > 0);
  }, [counts]);

  const courses = useMemo(() => items.filter((it) => !it.paid && it.e.kind === "course"), [items]);
  const plugins = useMemo(() => items.filter((it) => !it.paid && it.e.kind === "plugin"), [items]);
  const cardTypes = useMemo(() => items.filter((it) => !it.paid && it.e.kind === "type"), [items]);
  const themes = useMemo(() => items.filter((it) => !it.paid && it.e.kind === "theme"), [items]);
  const paidDecks = useMemo(() => (freeOnly ? [] : items.filter((it) => it.paid)), [items, freeOnly]);
  const visibleSoon = useMemo(() => (freeOnly ? [] : soon), [soon, freeOnly]);
  const visibleFeatured = useMemo(() => (freeOnly ? featured.filter((it) => !it.paid) : featured), [featured, freeOnly]);
  const visibleShown = useMemo(() => (freeOnly ? shown.filter((it) => !it.paid && !isSoon(it)) : shown), [shown, freeOnly]);
  const hasUnownedPaid = useMemo(() => !freeOnly && paidDecks.some((it) => it.paid && !it.e.owned), [paidDecks, freeOnly]);

  useEffect(() => {
    if (freeOnly || canShowPurchases() || !hasUnownedPaid) {
      setApplePrices({});
      return;
    }
    let live = true;
    const loadPrices = () => {
      appleDecks()
        .then((ds) => {
          if (!live) return;
          const next: Record<string, string> = {};
          for (const d of ds) if (d.product?.displayPrice) next[d.listing] = d.product.displayPrice;
          setApplePrices(next);
        })
        .catch(() => {});
    };
    loadPrices();
    window.addEventListener(STOREKIT_EVENT, loadPrices);
    return () => {
      live = false;
      window.removeEventListener(STOREKIT_EVENT, loadPrices);
    };
  }, [freeOnly, hasUnownedPaid, paidSignedIn]);

  const headerTitle = tab === "library" ? t("market.tab.yours") : tab === "selling" ? t("market.tab.selling") : "Market";

  return (
    <div ref={marketRootRef} className="m-market-phone -mx-4 min-h-[100dvh] pb-10" data-phone-market>
      {/* Floating sticky top bar optically aligned flush with Market H1 */}
      <div className="m-top-scrim sticky top-0 z-30 flex items-center justify-between gap-2 px-4 pt-[calc(8px+env(safe-area-inset-top))] pb-[3px]">
        <div className="-ml-2.5 flex items-center gap-1.5">
          <PhoneMenuButton />
        </div>
        <span
          className="phone-collapse-nav-title pointer-events-none absolute left-1/2 -translate-x-1/2 truncate text-[17px] font-[620] tracking-[-0.018em] text-foreground"
        >
          {headerTitle}
        </span>

        <div className="flex items-center gap-0.5">
          {tab === "browse" && (
            <PhoneGlassButton
              label={t("market.search.ariaLabel")}
              onClick={() => {
                searchInputRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" });
                searchInputRef.current?.focus();
              }}
            >
              <Search className="size-[19px]" />
            </PhoneGlassButton>
          )}
          {tab !== "browse" && (
            <PhoneGlassButton label={t("market.action.refresh")} onClick={onRefresh} disabled={refreshing}>
              <RefreshCw className={cn("size-[17px]", refreshing && "animate-spin")} />
            </PhoneGlassButton>
          )}
          <PhoneAskButton />
        </div>
      </div>

      {/* App Store Large Display Title */}
      <div className="phone-collapse-title flex items-end justify-between px-5 pb-5">
        <h1 className="text-[34px] leading-[1.06] font-[640] tracking-[-0.035em] text-foreground">
          {headerTitle}
        </h1>
        {tab === "browse" && (yoursCount > 0 || isIOSApp()) && (
          <button
            type="button"
            onClick={() => {
              haptic("selection");
              setTab("library");
            }}
            className="mb-1 inline-flex items-center gap-1 rounded-[var(--et-r-sm)] bg-[var(--phone-wash)] px-3 py-1 text-[13px] font-semibold text-foreground/85 active:scale-95"
          >
            <span>{t("market.tab.yours")}</span>
            {yoursCount > 0 && <span className="text-foreground tabular-nums">{yoursCount}</span>}
          </button>
        )}
        {tab !== "browse" && (
          <button
            type="button"
            onClick={() => {
              haptic("selection");
              setTab("browse");
            }}
            className="mb-1 inline-flex items-center gap-1 rounded-[var(--et-r-sm)] bg-[var(--phone-wash)] px-3 py-1 text-[13px] font-semibold text-foreground active:scale-95"
          >
            {t("market.tab.discover")}
          </button>
        )}
      </div>

      {tab === "library" && <div key="mk-library" className="m-tab-in px-5">{YoursComponent}</div>}
      {tab === "selling" && <div key="mk-selling" className="m-tab-in px-5">{SellingComponent}</div>}

      {tab === "browse" && (
        <>
          {/* Always-visible Full-Pill Inline Search Market Bar */}
          <div className="mb-3.5 px-5">
            <div className="pmk-search-pill group">
              <Search className="size-[16px] shrink-0 text-muted-foreground" aria-hidden="true" />
              <input
                ref={searchInputRef}
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder={isNativeApp() ? t("market.search.placeholderNative") : t("market.search.placeholderWeb")}
                aria-label={t("market.search.ariaLabel")}
                enterKeyHint="search"
                autoComplete="off"
                className="min-w-0 flex-1 truncate bg-transparent text-[16px] text-foreground outline-none placeholder:text-[13px] placeholder:tracking-[-0.01em] placeholder:text-muted-foreground [&::-webkit-search-cancel-button]:hidden"
              />
              {!query && (
                <button
                  type="button"
                  aria-label={t("market.action.refresh")}
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={onRefresh}
                  disabled={refreshing}
                  className="hidden size-9 shrink-0 place-items-center text-muted-foreground group-focus-within:grid disabled:grid"
                >
                  <RefreshCw className={cn("size-[17px]", refreshing && "animate-spin")} />
                </button>
              )}
              {query && (
                <button
                  type="button"
                  aria-label={t("market.search.clear")}
                  onClick={() => {
                    haptic("light");
                    setQuery("");
                    searchInputRef.current?.focus();
                  }}
                  className="grid size-6 shrink-0 place-items-center rounded-full bg-foreground/15 text-foreground"
                >
                  <X className="size-3.5" />
                </button>
              )}
            </div>
          </div>

          {/* Clean Borderless Tonal Text-Only Category Filter Chips */}
          <div
            hidden={!!error}
            className="mb-6 flex gap-2 overflow-x-auto px-5 pb-0.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
            role="group"
            aria-label={t("market.filter.ariaLabel")}
          >
            {freeOnly && onClearFreeOnly && (
              <button
                type="button"
                data-phone-free-only
                onClick={() => {
                  haptic("selection");
                  onClearFreeOnly();
                }}
                className="inline-flex h-[34px] shrink-0 items-center gap-1.5 rounded-full border-0 bg-[var(--phone-wash-strong)] px-3.5 text-[13.5px] font-semibold text-foreground active:scale-[0.94]"
              >
                <span>{t("home.market.freeOnlyChip")}</span>
                <X className="size-3.5" />
              </button>
            )}
            {filterKinds.map((f) => {
              const active = filter === f;
              const label = t(FILTER_KEY[f]);
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    haptic("selection");
                    setFilter(f);
                  }}
                  className={cn(
                    "inline-flex h-[34px] shrink-0 items-center rounded-full border-0 px-3.5 text-[13.5px] tracking-[-0.01em] transition-[transform,background-color,color] duration-150 active:scale-[0.94]",
                    active
                      ? "pmk-pill-primary font-semibold"
                      : "bg-[var(--phone-wash)] font-medium text-foreground/85",
                  )}
                >
                  <span>{label}</span>
                </button>
              );
            })}
          </div>

          {error ? (
            <PhoneMarketState icon={<WifiOff />} title={t("market.error.offlineTitle")} text={t("market.error.offlineBody", { error })}>
              <button type="button" onClick={onRefresh} disabled={refreshing} className="pmk-sample-button pmk-pill-primary">
                {refreshing ? <Loader2 className="size-4 animate-spin" /> : t("market.action.tryAgain")}
              </button>
              <button type="button" onClick={() => setTab("library")} className="pmk-sample-button pmk-pill-surface">
                {t("market.error.seeWhatYouHave")}
              </button>
            </PhoneMarketState>
          ) : !data ? (
            <PhoneMarketSkeleton label={t("market.publish.loading")} />
          ) : query || filter !== "all" ? (
            <div key={`mk-filter:${filter}`} className="m-tab-in px-5">
              {visibleShown.length === 0 ? (
                <PhoneMarketState
                  icon={<SearchX />}
                  title={query ? t("market.search.emptyTitle", { query }) : t("market.search.results", { count: 0, n: fmtNumber(0) })}
                  text={t("market.phone.searchEmptyHint")}
                >
                  <button
                    type="button"
                    onClick={() => {
                      setQuery("");
                      setFilter("all");
                    }}
                    className="pmk-sample-button pmk-pill-surface"
                  >
                    {t("market.search.showEverything")}
                  </button>
                </PhoneMarketState>
              ) : (
                <>
                  <div className="mb-1 flex items-center gap-3 text-[13px] font-medium text-muted-foreground">
                    <span>
                      {t("market.search.results", { count: visibleShown.length, n: fmtNumber(visibleShown.length) })}
                    </span>
                    {filter !== "all" && (
                      <button type="button" onClick={() => setFilter("all")} className="font-semibold text-primary">
                        {t("market.search.showEverything")}
                      </button>
                    )}
                    {visibleShown.length > 1 && (
                      <button
                        type="button"
                        onClick={() => (haptic("light"), setSortOpen(true))}
                        aria-label={`${t("market.sort.label")}: ${sortLabel[sort]}`}
                        className="ml-auto inline-flex h-8 items-center gap-1.5 rounded-[var(--et-r-sm)] bg-foreground/[0.07] px-3 font-semibold text-foreground active:scale-95"
                        data-market-sort
                      >
                        <ArrowDownUp className="size-3.5 text-muted-foreground" />
                        {sortLabel[sort]}
                      </button>
                    )}
                  </div>
                  <ActionSheet
                    open={sortOpen}
                    onClose={() => setSortOpen(false)}
                    title={t("market.sort.label")}
                    groups={[MARKET_SORTS.map((s) => ({ label: sortLabel[s], hint: s === sort ? <Check className="size-4 text-primary" /> : undefined, onClick: () => setSort(s) }))]}
                  />
                  <div>
                    {visibleShown.map((it, idx) => (
                      <AppStoreRow
                        key={it.key}
                        it={it}
                        busy={busyKeys.has(it.key)}
                        applePrice={it.paid ? applePrices[it.e.listing] : undefined}
                        onOpen={() => onOpen(it)}
                        onQuickAction={() => void handleQuickAction(it)}
                        divider={idx < visibleShown.length - 1}
                      />
                    ))}
                  </div>
                </>
              )}
            </div>
          ) : (
            <div key="mk-all" className="m-tab-in">
              <PhoneFeaturedCarousel
                items={visibleFeatured}
                busyKeys={busyKeys}
                applePrices={applePrices}
                onOpen={onOpen}
                onQuickAction={(it) => void handleQuickAction(it)}
              />

              <AppStoreShelf
                title={t("market.filter.decks")}
                items={decks}
                busyKeys={busyKeys}
                onSeeAll={() => setFilter("deck")}
                onOpen={onOpen}
                onQuickAction={(it) => void handleQuickAction(it)}
              />

              {plugins.length > 0 && (
                <AppStoreShelf
                  title={t("market.filter.plugins")}
                  items={plugins}
                  busyKeys={busyKeys}
                  onSeeAll={() => setFilter("plugin")}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {courses.length > 0 && (
                <AppStoreShelf
                  title={t("market.filter.courses")}
                  items={courses}
                  busyKeys={busyKeys}
                  onSeeAll={() => setFilter("course")}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {paidDecks.length > 0 && (
                <AppStoreShelf
                  title={canShowPurchases() || hasUnownedPaid ? t("market.shelf.paidDecksTitle") : t("market.shelf.yourDecksTitle")}
                  items={paidDecks}
                  busyKeys={busyKeys}
                  applePrices={applePrices}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {cardTypes.length > 0 && (
                <AppStoreShelf
                  title={t("market.filter.types")}
                  items={cardTypes}
                  busyKeys={busyKeys}
                  onSeeAll={() => setFilter("type")}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {themes.length > 0 && (
                <AppStoreShelf
                  title={t("market.filter.themes")}
                  items={themes}
                  busyKeys={busyKeys}
                  onSeeAll={() => setFilter("theme")}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}

              {visibleSoon.length > 0 && (
                <AppStoreShelf
                  title={t("market.shelf.comingSoonTitle")}
                  items={visibleSoon}
                  busyKeys={busyKeys}
                  onOpen={onOpen}
                  onQuickAction={(it) => void handleQuickAction(it)}
                />
              )}
            </div>
          )}

          {data && !error && (
            <p className="mt-6 px-5 text-[12px] leading-relaxed text-muted-foreground" data-age-note>
              {t("market.footer.ageRating")}
              {hiddenAuthorsCount > 0 && (
                <>
                  {" "}
                  {withSlot(
                    t("market.footer.hiddenAuthors", { count: hiddenAuthorsCount, n: fmtNumber(hiddenAuthorsCount), link: "\0" }),
                    <button
                      type="button"
                      className="text-primary underline underline-offset-2"
                      onClick={() => navigate("/settings#privacy")}
                    >
                      {t("market.footer.showAgainLink")}
                    </button>,
                  )}
                </>
              )}
              {paidAvailable && !paidSignedIn ? "" : ""}
            </p>
          )}
        </>
      )}
    </div>
  );
}
