// The market: themes, decks and card types other people shared, from a public GitHub repository.
// Discover is a featured carousel and one shelf per kind; each entry opens its own page (?entry=kind/id).
// Themes can be tried on: the whole app repaints until you keep it or take it off. Publish opens a pull
// request with the user's GitHub CLI.
import "./market-ui.css";
import { ChoiceContent, ChoiceTrigger, SearchField, PageTitle } from "@/components/ui/workspace";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CloudOff, ListFilter, Loader2, RefreshCw, SearchX, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { Page } from "@/components/page";
import { fmtNumber, useI18n } from "@/lib/i18n";
import { ThemeSwatches } from "@/components/settings-theme-preview";
import { api, type MarketKind } from "@/lib/api";
import { copy, EntryMenu, HiddenNotice, withSlot } from "@/components/market-detail";
import { sameAuthor } from "../../../src/core/util.ts";
import { DEFAULT_MARKET_SORT, isMarketSort, MARKET_SORTS, sortMarket, type MarketSort } from "../../../src/core/market-sort.ts";
import { useBusyKeys } from "@/lib/use-busy-keys";
import { useMarketStats } from "@/lib/market-social";
import { navigate, useLocation } from "@/lib/router";
import { announceDataChange } from "@/lib/agent-events";
import { cn } from "@/lib/utils";
import { serverless } from "@/lib/native";
import { canShowPurchases, isIOSApp, isNativeApp } from "@/lib/platform";
import { usePhone } from "@/lib/device";
import { track, trackEvent } from "@/lib/telemetry";
import { notifyPluginsChanged } from "@/lib/plugins";
import { FILTER_KEY, isSoon, summaryOf, type MarketAnyItem, type MarketFilter, type MarketItem, type MarketSoonItem, type MarketTab } from "@/lib/market-helpers";
import { PhoneTypePreviewLoader } from "./market/type-preview.tsx";
import { PaidDetail, SellingView, usePaidIndex } from "@/components/market-paid";
import { SoonDetail } from "@/components/market-soon";
import { PhoneDetailSkeleton, PhoneFreeEntryDetail, PhoneMarketBrowse, PhoneMarketState, PhonePaidEntryDetail, PhoneSoonEntryDetail } from "@/components/phone-market";
import { FEATURED, featRank, installDescription, matches, official, openInstalledEntry, prefetchItem, words } from "./market/model.ts";
import { DetailSkeleton, StoreSkeleton } from "./market/skeletons.tsx";
import { Row, ThemeCard } from "./market/cards.tsx";
import { Featured, Shelf } from "./market/featured.tsx";
import { Yours } from "./market/yours.tsx";
import { EntryDetail } from "./market/entry-detail.tsx";
import { PublishDialog } from "./market/publish-dialog.tsx";
import { type MarketCatalog, useMarketCatalog } from "./market/use-market-catalog.ts";
import { useThemeTryon } from "./market/use-theme-tryon.ts";

export function MarketPage() {
  const { t } = useI18n();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => {
    track("market.open");
    trackEvent("market.open", { screen: "market" });
  }, []);
  const phone = usePhone();
  const { params } = useLocation();
  const filter = (params.get("kind") as MarketFilter) || "all";
  const freeOnly = params.get("filter") === "free";
  const sortParam = params.get("sort");
  const sort: MarketSort = isMarketSort(sortParam) ? sortParam : DEFAULT_MARKET_SORT;
  /** The list's address: ?kind=, ?filter=free, and ?sort= when they aren't the defaults. */
  const listUrl = (f: MarketFilter, s: MarketSort, free = freeOnly) => {
    const q = new URLSearchParams();
    if (f !== "all") q.set("kind", f);
    if (free) q.set("filter", "free");
    if (s !== DEFAULT_MARKET_SORT) q.set("sort", s);
    return q.size ? `/market?${q}` : "/market";
  };
  // Store apps never sell, so they don't get the Selling tab.
  const tabs: MarketTab[] = isNativeApp() ? ["browse", "library"] : ["browse", "library", "selling"];
  const tab: MarketTab = tabs.includes(params.get("tab") as MarketTab) ? (params.get("tab") as MarketTab) : "browse";
  const paid = usePaidIndex();
  const { stats, reload: reloadStats } = useMarketStats();
  const [data, setData] = useState<MarketCatalog | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [busyKeys, whileBusy] = useBusyKeys();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const loadVersion = useRef(0);
  /** Hiding and showing authors: the newest change asked for, and the newest one shown. */
  const authorEdits = useRef({ asked: 0, shown: 0 });

  const { load } = useMarketCatalog({ setData, setError, setRefreshing, loadVersion, authorEdits });

  const { trying, takeOff, tryOn, keep, keeping } = useThemeTryon({ t, load });

  // ---- the open entry, from ?entry=<kind>/<id> (shareable links); paid decks are paid/<listing>.
  const want = params.get("entry");
  const openFree = useMemo(() => {
    if (!want || !data) return null;
    const [k, id] = want.split("/");
    return data.entries.find((e) => e.kind === k && e.id === id) ?? null;
  }, [data, want]);
  const openPaid = useMemo(() => (want?.startsWith("paid/") ? paid.entries.find((e) => e.listing === want.slice(5)) ?? null : null), [paid.entries, want]);
  // Coming soon decks only where purchases may be shown and not filtered to free-only.
  const soon = useMemo<MarketSoonItem[]>(() => (canShowPurchases() && !freeOnly ? (data?.comingSoon ?? []).map((e): MarketSoonItem => ({ paid: false, soon: true, key: `soon/${e.id}`, e: { ...e, author: "Etude", installed: null } })) : []), [data, freeOnly]);
  const openSoon = useMemo(() => (want?.startsWith("soon/") ? soon.find((x) => x.e.id === want.slice(5))?.e ?? null : null), [soon, want]);
  // Keys are the ?entry= value: kind/id, paid/<listing> or soon/<id>.
  const [phoneNavDir, setPhoneNavDir] = useState<"push" | "pop" | null>(null);
  const list = listUrl(filter, sort);
  const open = useCallback((it: MarketAnyItem) => {
    if (phone) setPhoneNavDir("push");
    navigate(`${list}${list.includes("?") ? "&" : "?"}entry=${it.key}`);
  }, [list, phone]);
  const leaveDetail = () => {
    if (phone) setPhoneNavDir("pop");
    navigate(list);
  };

  // ---- authors you hid: left out of every list here (Discover, shelves, search); Yours and a direct link still reach them.
  const hiddenAuthors = data?.hiddenAuthors ?? [];
  const isHidden = (author: string) => hiddenAuthors.some((a) => sameAuthor(a, author));
  const changeHidden = async (ask: () => Promise<{ hiddenAuthors: string[] }>) => {
    const mine = ++authorEdits.current.asked;
    const { hiddenAuthors: list } = await ask();
    if (mine < authorEdits.current.shown) return;
    authorEdits.current.shown = mine;
    setData((d) => (d ? { ...d, hiddenAuthors: list } : d));
  };
  const showAuthor = async (author: string) => {
    try {
      await changeHidden(() => api.showAuthor(author));
    } catch (e) {
      toast.error(t("market.toast.showAuthorFailed"), { description: (e as Error).message });
    }
  };
  const hideAuthor = async (author: string) => {
    try {
      await changeHidden(() => api.hideAuthor(author));
      toast(t("market.toast.authorHidden", { author }), { description: t("market.toast.authorHiddenDesc"), action: { label: t("market.action.undo"), onClick: () => void showAuthor(author) } });
      leaveDetail();
    } catch (e) {
      toast.error(t("market.toast.hideAuthorFailed"), { description: (e as Error).message });
    }
  };
  /** The entry's menu; `author` only for entries other people made. */
  const menuFor = (key: string, name: string, author: string | null) => (
    <EntryMenu name={name} entryKey={key} author={author} hidden={!!author && isHidden(author)} onHide={() => author && void hideAuthor(author)} onShow={() => author && void showAuthor(author)} />
  );
  const noticeFor = (author: string | null) => (author && isHidden(author) ? <HiddenNotice author={author} onShow={() => void showAuthor(author)} /> : null);

  // ---- what Discover shows (phones stay plugin-free; ?filter=free strictly excludes paid listings)
  const items = useMemo<MarketItem[]>(() => [
    ...(freeOnly ? [] : paid.entries.map((e): MarketItem => ({ paid: true, key: `paid/${e.listing}`, e }))),
    ...(data?.entries ?? []).filter((e) => !isNativeApp() || e.kind !== "plugin").map((e): MarketItem => ({ paid: false, key: `${e.kind}/${e.id}`, e })),
  ].filter((it) => !(data?.hiddenAuthors ?? []).some((a) => sameAuthor(a, it.e.author))), [paid.entries, data, freeOnly]);
  const kindOf = (it: MarketAnyItem): MarketKind => (it.paid ? "deck" : it.e.kind);
  const counts = useMemo(() => {
    const c = { all: 0, theme: 0, deck: 0, type: 0, plugin: 0, course: 0 } as Record<MarketFilter, number>;
    for (const it of [...items, ...soon]) (c.all++, c[kindOf(it)]++);
    return c;
  }, [items, soon]);
  const sorted = useCallback(<T extends MarketAnyItem>(list: T[]) => [...list].sort((a, b) => featRank(a.key, !!a.e.installed, kindOf(a)) - featRank(b.key, !!b.e.installed, kindOf(b))), []);
  // Curated order first, then the chosen sort on top of it (stable, so ties and entries without counts stay curated).
  const ordered = useCallback(
    <T extends MarketAnyItem>(list: T[], by: MarketSort) =>
      sortMarket(sorted(list), by, (it) => ({ name: it.e.name, updated: "updated" in it.e ? it.e.updated : undefined, downloads: stats[it.key]?.downloads, likes: stats[it.key]?.likes })),
    [sorted, stats],
  );
  const shown = useMemo(() => ordered([...items, ...soon].filter((it) => (filter === "all" || kindOf(it) === filter) && matches(it.e, words(query))), sort), [items, soon, filter, query, sort, ordered]);
  const shelves = useMemo(() => {
    const freeDecks: MarketItem[] = [];
    const freeCourses: MarketItem[] = [];
    const paidItems: MarketItem[] = [];
    const freeTypes: MarketItem[] = [];
    const freePlugins: MarketItem[] = [];
    const freeThemes: MarketItem[] = [];
    for (const it of items) {
      if (it.paid) {
        paidItems.push(it);
      } else if (it.e.kind === "deck") {
        freeDecks.push(it);
      } else if (it.e.kind === "course") {
        freeCourses.push(it);
      } else if (it.e.kind === "type") {
        freeTypes.push(it);
      } else if (it.e.kind === "plugin") {
        freePlugins.push(it);
      } else if (it.e.kind === "theme") {
        freeThemes.push(it);
      }
    }
    return {
      decks: ordered(freeDecks, DEFAULT_MARKET_SORT),
      courses: sorted(freeCourses),
      paid: paidItems,
      types: sorted(freeTypes),
      plugins: sorted(freePlugins),
      themes: sorted(freeThemes),
    };
  }, [items, ordered, sorted]);
  // Featured: paid decks (Human Anatomy 3D, etc.) always lead, then the free picks in FEATURED order, then the most
  // liked of the rest, up to eight. Only entries with a cover, so every card has a picture.
  const featured = useMemo(() => {
    const paidFeatured = canShowPurchases()
      ? sorted(items.filter((it) => it.paid && it.e.cover)).sort((a, b) => Number(a.paid && a.e.owned) - Number(b.paid && b.e.owned))
      : [];
    const picks = items.filter((it) => !it.paid && it.e.cover && FEATURED.includes(it.e.id)).sort((a, b) => FEATURED.indexOf(a.e.id) - FEATURED.indexOf(b.e.id));
    const liked = items.filter((it) => !it.paid && it.e.cover && !FEATURED.includes(it.e.id) && (stats[it.key]?.likes ?? 0) > 0).sort((a, b) => (stats[b.key]?.likes ?? 0) - (stats[a.key]?.likes ?? 0));
    return [...paidFeatured, ...picks, ...liked].slice(0, 8);
  }, [items, stats]);

  const setTab = (next: MarketTab) => navigate(next === "browse" ? "/market" : `/market?tab=${next}`, { replace: true });
  const setFilter = (f: MarketFilter) => navigate(listUrl(f, sort), { replace: true });
  const setSort = (s: MarketSort) => navigate(listUrl(filter, s), { replace: true });
  const sortLabel: Record<MarketSort, string> = { popular: t("market.sort.popular"), liked: t("market.sort.liked"), new: t("market.sort.new"), name: t("market.sort.name") };
  const yoursCount = useMemo(
    () => (data?.entries ?? []).filter((e) => e.installed && e.kind !== "theme").length + paid.entries.filter((e) => e.owned).length,
    [data?.entries, paid.entries],
  );
  const detail = !!want && (openFree || openPaid || openSoon);
  /** Typing searches from Yours and Selling too. */
  const search = (q: string) => {
    setQuery(q);
    if (tab !== "browse") navigate(list, { replace: true });
  };

  // Warm the lead featured entry's showcase gallery right after Browse loads so opening it is instant.
  const leadFeatured = featured[0];
  useEffect(() => {
    if (!leadFeatured || detail) return;
    const id = setTimeout(() => prefetchItem(leadFeatured), 200);
    return () => clearTimeout(id);
  }, [leadFeatured?.key, detail]);

  const filterKinds = useMemo<MarketFilter[]>(() => {
    const base: MarketFilter[] = isNativeApp() ? ["all", "deck", "course", "theme", "type"] : ["all", "deck", "course", "theme", "type", "plugin"];
    return data ? base.filter((k) => k === "all" || counts[k] > 0 || filter === k) : base.filter((k) => k === "all" || k !== "course");
  }, [counts, data, filter]);

  const handleQuickAction = useCallback(async (it: MarketAnyItem) => {
    if (isSoon(it)) return void open(it);
    if (it.paid) {
      if (it.e.installed === "installed") return void navigate("/?library=1");
      return void open(it);
    }
    const f = it.e;
    if (f.kind === "theme") {
      if (f.installed === "installed") openInstalledEntry(f);
      else if (trying?.id === f.id) takeOff();
      else tryOn(f);
      return;
    }
    if (f.installed === "installed") return void openInstalledEntry(f);
    await whileBusy(it.key, async () => {
      try {
        const r = await api.marketInstall(f.id, f.kind);
        if (f.kind === "plugin") notifyPluginsChanged();
        if (f.kind === "deck") announceDataChange();
        toast.success(r.result === "updated" ? t("market.toast.updatedEntry", { name: f.name }) : t("market.toast.installedEntry", { name: f.name }), {
          description: f.kind === "deck" && r.report?.items
            ? installDescription("deck", r.report, false)
            : f.kind === "deck" || f.kind === "course"
              ? t("market.toast.inLibrary")
              : undefined,
        });
        void load(true);
        void reloadStats();
      } catch (err) {
        toast.error(t("market.toast.installFailed"), { description: (err as Error).message });
      }
    });
  }, [load, reloadStats, t, open, trying?.id, takeOff, whileBusy]);

  // "/" searches; Esc takes a theme off, then leaves an entry's page.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.altKey) return;
      if (rootRef.current?.closest("[inert], .notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const el = e.target instanceof Element ? e.target : document.activeElement;
      const typing = !!el?.closest("input, textarea, select, [contenteditable], [role=textbox], .cm-editor");
      // An open dialog or menu (the entry's …) takes Escape for itself.
      if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog[open]")) return;
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && !detail) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "Escape") {
        if (typing) {
          if (el === searchRef.current) searchRef.current?.blur();
          return;
        }
        if (trying) return void (e.preventDefault(), takeOff());
        if (detail) return void (e.preventDefault(), leaveDetail());
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [tab, detail, trying, takeOff, list]);

  const tryBar = trying && (
    <div className="mk-trybar" role="status" data-tryon={trying.id}>
      <span><ThemeSwatches theme={summaryOf(trying).theme} /><span className="truncate">{withSlot(copy("market.tryBar.trying", "market.tryBar.tryingOn", { name: "\0" }), <b>{trying.name}</b>)}</span></span>
      <div>
        <button type="button" className="mk-pill is-sm is-primary" onClick={() => void keep()} disabled={keeping} data-keep>{keeping && <Loader2 className="size-3.5 animate-spin" />}{copy("market.tryBar.keepTheme", "market.tryBar.keep")}</button>
        <button type="button" className="mk-pill is-sm is-quiet" onClick={takeOff} data-tryoff>{copy("market.tryBar.revert", "market.tryBar.takeOff")}</button>
      </div>
    </div>
  );

  const act = (it: MarketAnyItem) => void handleQuickAction(it);
  const row = (it: MarketAnyItem) => <Row key={it.key} it={it} busy={busyKeys.has(it.key)} onOpen={() => open(it)} onAct={freeOnly && kindOf(it) === "deck" ? undefined : () => act(it)} />;
  const themeCard = (it: MarketAnyItem) => <ThemeCard key={it.key} it={it} busy={busyKeys.has(it.key)} trying={trying?.id === it.e.id} onOpen={() => open(it)} onAct={() => act(it)} />;

  const repo = data?.repo ?? "";
  let body: React.ReactNode;
  if (phone) {
    let phoneContent: React.ReactNode;
    let phoneViewKey = "browse";
    if (detail && openFree) {
      const by = official(openFree.author) ? null : openFree.author;
      phoneViewKey = `free:${openFree.kind}/${openFree.id}`;
      phoneContent = (
        <PhoneFreeEntryDetail
          key={`${openFree.kind}/${openFree.id}`}
          entry={openFree}
          all={data?.entries ?? []}
          repo={repo}
          inUse={openFree.kind === "theme" && openFree.installedIds[0] === data?.selectedTheme}
          trying={trying?.id === openFree.id && openFree.kind === "theme"}
          signedIn={paid.signedIn}
          notice={noticeFor(by)}
          authorToHide={by}
          authorHidden={!!by && isHidden(by)}
          onHideAuthor={() => by && void hideAuthor(by)}
          onShowAuthor={() => by && void showAuthor(by)}
          onTry={() => tryOn(openFree)}
          onKeep={() => void keep()}
          onBack={leaveDetail}
          onOpen={(e) => open({ paid: false, key: `${e.kind}/${e.id}`, e })}
          onInstalled={() => (void load(true), void reloadStats())}
          typePreview={openFree.kind === "type" ? <PhoneTypePreviewLoader entry={openFree} /> : undefined}
        />
      );
    } else if (detail && openSoon) {
      phoneViewKey = `soon:${openSoon.id}`;
      phoneContent = <PhoneSoonEntryDetail key={openSoon.id} entry={openSoon} onBack={leaveDetail} />;
    } else if (detail && openPaid) {
      const by = openPaid.soldBy === "etude" || official(openPaid.author) ? null : openPaid.author;
      phoneViewKey = `paid:${openPaid.listing}`;
      phoneContent = (
        <PhonePaidEntryDetail
          key={openPaid.listing}
          entry={openPaid}
          signedIn={paid.signedIn}
          notice={noticeFor(by)}
          authorToHide={by}
          authorHidden={!!by && isHidden(by)}
          onHideAuthor={() => by && void hideAuthor(by)}
          onShowAuthor={() => by && void showAuthor(by)}
          onBack={leaveDetail}
          onChanged={() => (void paid.reload(), void reloadStats())}
        />
      );
    } else {
      phoneContent = (
        <PhoneMarketBrowse
          data={data}
          error={error}
          refreshing={refreshing}
          tab={tab}
          filter={filter}
          freeOnly={freeOnly}
          onClearFreeOnly={() => navigate(listUrl(filter, sort, false), { replace: true })}
          query={query}
          setQuery={setQuery}
          setTab={setTab}
          setFilter={setFilter}
          items={sorted(items)}
          decks={ordered(items.filter((it) => !it.paid && it.e.kind === "deck"), DEFAULT_MARKET_SORT)}
          sort={sort}
          setSort={setSort}
          soon={soon}
          featured={featured}
          shown={shown}
          counts={counts}
          yoursCount={yoursCount}
          hiddenAuthorsCount={hiddenAuthors.length}
          paidAvailable={paid.available}
          paidSignedIn={paid.signedIn}
          onRefresh={() => void load(true)}
          onOpen={open}
          onTry={tryOn}
          onChanged={() => (void load(true), void reloadStats())}
          YoursComponent={
            <Yours
              data={data}
              error={error}
              onRetry={() => void load(true)}
              showBought={paid.available || paid.signedIn || isIOSApp()}
              onOpen={(e) => open({ paid: false, key: `${e.kind}/${e.id}`, e })}
              onChanged={() => void load(true)}
              onThemes={() => {
                setTab("browse");
                setFilter("theme");
              }}
            />
          }
          SellingComponent={<SellingView />}
        />
      );
    }
    body = (
      <div key={phoneViewKey} className={phoneNavDir === "push" ? "m-nav-push" : phoneNavDir === "pop" ? "m-nav-pop" : ""}>
        {phoneContent}
      </div>
    );
  } else if (detail && openFree) {
    const by = official(openFree.author) ? null : openFree.author;
    body = (
      <EntryDetail
        key={`${openFree.kind}/${openFree.id}`}
        menu={menuFor(`${openFree.kind}/${openFree.id}`, openFree.name, by)}
        notice={noticeFor(by)}
        entry={openFree}
        all={data?.entries ?? []}
        repo={repo}
        inUse={openFree.kind === "theme" && openFree.installedIds[0] === data?.selectedTheme}
        trying={trying?.id === openFree.id && openFree.kind === "theme"}
        onTry={() => tryOn(openFree)}
        onKeep={() => void keep()}
        onBack={leaveDetail}
        onOpen={(e) => open({ paid: false, key: `${e.kind}/${e.id}`, e })}
        onInstalled={() => (void load(true), void reloadStats())}
        signedIn={paid.signedIn}
      />
    );
  } else if (detail && openSoon) {
    body = <SoonDetail key={openSoon.id} entry={openSoon} menu={menuFor(`soon/${openSoon.id}`, openSoon.name, null)} onBack={leaveDetail} />;
  } else if (detail && openPaid) {
    // Decks Etude sells are its own; a creator's can be hidden like any author's.
    const by = openPaid.soldBy === "etude" || official(openPaid.author) ? null : openPaid.author;
    body = <PaidDetail key={openPaid.listing} entry={openPaid} menu={menuFor(`paid/${openPaid.listing}`, openPaid.name, by)} notice={noticeFor(by)} signedIn={paid.signedIn} onBack={leaveDetail} onChanged={() => (void paid.reload(), void reloadStats())} />;
  } else {
    const filtering = !!query || filter !== "all";
    body = (
      <div className="mk-wrap">
        <header className="mk-head">
          <PageTitle className="mk-title">Market</PageTitle>
          <div className="mk-search">
            <SearchField ref={searchRef} value={query} onChange={(e) => search(e.target.value)}
              placeholder={`${t("market.search.ariaLabel")}...`} aria-label={t("market.search.ariaLabel")} autoComplete="off" spellCheck={false} aria-keyshortcuts="/"
              clear={query ? { label: t("market.search.clear"), run: () => setQuery("") } : undefined} />
            <kbd aria-hidden="true">/</kbd>
          </div>
          <div className="mk-head-actions" data-market-tabs>
            <button type="button" className="mk-pill is-quiet" aria-pressed={tab === "library"} onClick={() => setTab(tab === "library" ? "browse" : "library")}>
              {t("market.tab.yours")}
              {yoursCount > 0 && <span className="mk-pill-count">{fmtNumber(yoursCount)}</span>}
            </button>
            {tabs.includes("selling") && (
              <button type="button" className="mk-pill is-quiet" aria-pressed={tab === "selling"} onClick={() => setTab(tab === "selling" ? "browse" : "selling")}>{t("market.tab.selling")}</button>
            )}
            {!serverless() && (
              <button type="button" className="mk-pill is-quiet" onClick={() => setPublishing(true)}><Upload className="size-[15px]" />{t("market.action.publish")}</button>
            )}
            <button type="button" className="mk-pill is-quiet is-icon" aria-label={t("market.action.refresh")} onClick={() => void load(true)} disabled={refreshing}>
              <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
            </button>
          </div>
        </header>
        <div className="mk-cats" role="group" aria-label={t("market.filter.ariaLabel")}>
          {filterKinds.map((f) => (
            <button key={f} type="button" className="mk-cat" aria-pressed={tab === "browse" && filter === f} onClick={() => setFilter(f)}>{t(FILTER_KEY[f])}</button>
          ))}
          {freeOnly && (
            <button type="button" className="mk-cat" aria-pressed="true" onClick={() => navigate(listUrl(filter, sort, false), { replace: true })}>
              {t("home.market.freeOnlyChip")}<X className="size-3" aria-hidden="true" />
            </button>
          )}
        </div>

        {tab === "library" ? (
          <div key="library" className="mk-tab-in">
            <Yours data={data} error={error} onRetry={() => void load(true)} showBought={paid.available || paid.signedIn || isIOSApp()} onOpen={(e) => open({ paid: false, key: `${e.kind}/${e.id}`, e })} onChanged={() => void load(true)} onThemes={() => setFilter("theme")} />
          </div>
        ) : tab === "selling" ? (
          <div key="selling" className="mk-tab-in"><SellingView /></div>
        ) : error ? (
          <section key="offline" className="mk-empty mk-tab-in">
            <CloudOff strokeWidth={1.5} aria-hidden="true" />
            <h2>{t("market.error.offlineTitle")}</h2>
            <p role="alert">{t("market.error.offlineBody", { error })}</p>
            <div className="mk-empty-actions">
              <button type="button" className="mk-pill is-primary is-lg" disabled={refreshing} onClick={() => void load(true)}>{refreshing && <Loader2 className="size-4 animate-spin" />}{t("market.action.retry")}</button>
              {freeOnly ? (
                <button type="button" className="mk-pill is-quiet" onClick={() => navigate("/start")}>{t("market.action.back")}</button>
              ) : (
                <button type="button" className="mk-pill is-quiet" onClick={() => setTab("library")}>{t("market.error.seeWhatYouHave")}</button>
              )}
            </div>
          </section>
        ) : !data ? (
          <StoreSkeleton filter={filter} />
        ) : filtering ? (
          <div key={`filter:${filter}:${query ? "q" : "all"}`} className="mk-tab-in">
            {shown.length === 0 ? (
              <section className="mk-empty is-compact">
                <h2>{t("market.search.emptyTitle", { query: query || t(FILTER_KEY[filter]) })}</h2>
                <p>{t("market.search.emptyBody")}</p>
                <div className="mk-empty-actions">
                  <button type="button" className="mk-pill is-primary" onClick={() => (setQuery(""), setFilter("all"))}>{t("market.search.clear")}</button>
                  {!serverless() && <button type="button" className="mk-pill is-quiet" onClick={() => setPublishing(true)}>{t("market.search.publishOne")}</button>}
                </div>
              </section>
            ) : (
              <>
                <div className="mk-results-bar">
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    {filter !== "all" && <h2>{t(FILTER_KEY[filter])}</h2>}
                    <span className="mk-results-count" role="status">
                      {query
                        ? t("market.search.resultsForQuery", { count: shown.length, n: fmtNumber(shown.length), query })
                        : t("market.search.results", { count: shown.length, n: fmtNumber(shown.length) })}
                    </span>
                  </div>
                  {shown.length > 1 && (
                    <Select value={sort} onValueChange={(v) => setSort(v as MarketSort)}>
                      <ChoiceTrigger className="mk-sort" aria-label={t("market.sort.label")} data-market-sort>
                        <ListFilter className="size-3.5" />
                        <SelectValue />
                      </ChoiceTrigger>
                      <ChoiceContent align="end">
                        {MARKET_SORTS.map((s) => <SelectItem key={s} value={s}>{sortLabel[s]}</SelectItem>)}
                      </ChoiceContent>
                    </Select>
                  )}
                </div>
                {filter === "theme" ? <div className="mk-theme-grid">{shown.map(themeCard)}</div> : <div className="mk-grid">{shown.map(row)}</div>}
              </>
            )}
          </div>
        ) : (
          <div key="home" className="mk-tab-in">
            <Featured items={featured} busyKeys={busyKeys} onOpen={open} onAct={act} />
            <Shelf title={t("market.filter.decks")} items={shelves.decks} rows={3} card={row} onAll={() => setFilter("deck")} data-decks-grid />
            <Shelf title={t("market.filter.themes")} items={shelves.themes} rows={1} card={themeCard} onAll={() => setFilter("theme")} />
            <Shelf title={shelves.plugins.length ? `${t("market.filter.types")} & ${t("market.filter.plugins")}` : t("market.filter.types")} items={[...shelves.types, ...shelves.plugins]} rows={2} card={row} onAll={() => setFilter("type")} />
            <Shelf title={t("market.filter.courses")} items={shelves.courses} rows={2} card={row} onAll={() => setFilter("course")} />
            <Shelf title={canShowPurchases() || shelves.paid.some((it) => it.paid && !it.e.owned) ? t("market.shelf.paidDecksTitle") : t("market.shelf.yourDecksTitle")} items={shelves.paid} rows={2} card={row} data-paid-section />
            <Shelf title={t("market.shelf.comingSoonTitle")} items={soon} rows={2} card={row} data-soon-section />
          </div>
        )}
        {tab === "browse" && data && !error && (
          <p className="mk-fine" data-age-note>
            {t("market.footer.ageRating")}{" "}
            <a href={`https://github.com/${data.repo}`} target="_blank" rel="noreferrer">{t("market.header.browseOnGithub")}</a>
            {hiddenAuthors.length > 0 && <>{" · "}{withSlot(t("market.footer.hiddenAuthors", { count: hiddenAuthors.length, n: fmtNumber(hiddenAuthors.length), link: "\0" }), <a href="/settings#privacy" onClick={(x) => (x.preventDefault(), navigate("/settings#privacy"))}>{t("market.footer.showAgainLink")}</a>)}</>}
          </p>
        )}
      </div>
    );
  }

  if (phone) {
    return (
      <div className="mk-page mx-auto w-full px-4">
        {tryBar}
        {want && !detail && data && (!want.startsWith("paid/") || paid.loaded) ? (
          <div className="m-market-phone pt-[calc(4rem+env(safe-area-inset-top))]">
            <PhoneMarketState icon={<SearchX />} title={t("market.notFound.title")} text={t("market.notFound.body")}>
              <button type="button" className="pmk-sample-button pmk-pill-primary" onClick={() => navigate("/market")}>{t("market.notFound.back")}</button>
            </PhoneMarketState>
          </div>
        ) : want && !detail && !error ? (
          <PhoneDetailSkeleton label={t("market.publish.loading")} />
        ) : (
          body
        )}
      </div>
    );
  }

  return (
    <Page ref={rootRef} wide className="ui-page mk-page">
      {want && !detail && data && (!want.startsWith("paid/") || paid.loaded) ? (
        <section className="mk-empty">
          <h2>{t("market.notFound.title")}</h2>
          <p>{t("market.notFound.body")}</p>
          <button type="button" className="mk-pill is-primary" onClick={leaveDetail}>{t("market.notFound.back")}</button>
        </section>
      ) : want && !detail && !error ? (
        <DetailSkeleton />
      ) : (
        body
      )}
      {tryBar}
      <PublishDialog open={publishing} repo={repo} onClose={() => setPublishing(false)} />
    </Page>
  );
}
