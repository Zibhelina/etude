// The market: themes, decks and card types other people shared, from a public GitHub repository.
// Discover is a featured entry and one shelf per kind; each entry opens its own page (?entry=kind/id).
// Themes can be tried on: the whole app repaints until you keep it or take it off. Publish opens a pull
// request with the user's GitHub CLI.
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Blocks, Check, ChevronRight, Download, ExternalLink, Eye, GitPullRequest, GraduationCap, Layers, Loader2, Palette, Puzzle, RefreshCw, Search, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Field, Page } from "@/components/page";
import { fmtFixed, fmtList, fmtNumber, t, useI18n } from "@/lib/i18n";
import { ThemeMiniature, ThemeSwatches } from "@/components/settings-theme-preview";
import { CardPreview } from "@/components/card-preview";
import { download } from "@/components/type-editor/starter";
import { api, ApiError, type CardType, type ComingSoonEntry, type MarketEntry, type MarketFile, type MarketKind, type PublishResult } from "@/lib/api";
import { EtudeImg } from "@/lib/local-url";
import { MarketGallery } from "@/components/market-gallery";
import { AGE_CELL, DetailLayout, EntryMenu, HiddenNotice, niceDate, paragraphs, withSlot, type InfoCell } from "@/components/market-detail";
import { sameAuthor } from "../../../src/core/util.ts";
import { Comments, socialCells, TileCounts, useEntryStats, Votes } from "@/components/market-social";
import { useMarketStats, type EntryCounts } from "@/lib/market-social";
import { HArrows, nearestIndex, useHScroll } from "@/lib/hscroll";
import { applyTheme, currentTheme, setPreviewing, type Theme } from "@/lib/theme";
import { navigate, useLocation } from "@/lib/router";
import { cn } from "@/lib/utils";
import { serverless } from "@/lib/native";
import { LibraryView, PaidDetail, PaidTile, SellingView, usePaidIndex } from "@/components/market-paid";
import { money, type PaidEntry } from "@/lib/account";
import { canShowPurchases, isNativeApp } from "@/lib/platform";
import { SoonDetail, SoonTile } from "@/components/market-soon";
import { track } from "@/lib/telemetry";
import { notifyPluginsChanged } from "@/lib/plugins";
import { isOfficial, OfficialSeal } from "@/components/market-official";
import { TitledCover } from "@/components/market-titled";

const KIND_KEY: Record<MarketKind, string> = { theme: "market.kind.theme", deck: "market.kind.deck", type: "market.kind.type", plugin: "market.kind.plugin", course: "market.kind.course" };
const FILTER_KEY: Record<Filter, string> = { all: "market.filter.all", deck: "market.filter.decks", course: "market.filter.courses", type: "market.filter.types", theme: "market.filter.themes", plugin: "market.filter.plugins" };
const HERO_FEATURED_KEY: Record<MarketKind, string> = { theme: "market.hero.featured.theme", deck: "market.hero.featured.deck", type: "market.hero.featured.type", plugin: "market.hero.featured.plugin", course: "market.hero.featured.course" };
const ALREADY_LATEST_KEY: Record<MarketKind, string> = { theme: "market.toast.alreadyLatest.theme", deck: "market.toast.alreadyLatest.deck", course: "market.toast.alreadyLatest.course", plugin: "market.toast.alreadyLatest.plugin", type: "market.toast.alreadyLatest.type" };
const ABOUT_KIND_KEY: Record<MarketKind, string> = { deck: "market.detail.aboutDeck", course: "market.detail.aboutCourse", type: "market.detail.aboutType", theme: "market.detail.aboutTheme", plugin: "market.detail.aboutPlugin" };
const KIND_ICON: Record<MarketKind, React.ComponentType<{ className?: string }>> = { theme: Palette, deck: Layers, type: Blocks, plugin: Puzzle, course: GraduationCap };
const GRADER_KEY: Record<string, string> = { self: "market.grader.self", script: "market.grader.script", ai: "market.grader.ai", hybrid: "market.grader.hybrid" };
const kindLabel = (k: MarketKind) => t(KIND_KEY[k]);
const graderWord = (g: string) => (GRADER_KEY[g] ? t(GRADER_KEY[g]) : g);
const kb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${fmtFixed(b / 1e6, 1)} MB`);
/** The shelves' order: these first, the rest after, what you already have last. */
const FEATURED = ["piano-hero", "kanji-mage", "countries-of-the-world", "chess", "typing-test", "anatomy-3d", "flippy-bit", "periodic-table", "piano", "logic-puzzles", "geometry-puzzles", "etude-showcase", "morse-code-letters"];
const official = (author: string) => isOfficial(author);

type Filter = "all" | MarketKind;
type Tab = "browse" | "library" | "selling";
type Item = { paid: false; key: string; e: MarketEntry } | { paid: true; key: string; e: PaidEntry };
/** A Coming soon deck: shown beside the rest in search and the Decks filter, never installed, never featured. */
type SoonItem = ComingSoonEntry & { author: string; installed: null };
type Soon = { paid: false; soon: true; key: string; e: SoonItem };
type AnyItem = Item | Soon;
const isSoon = (it: AnyItem): it is Soon => "soon" in it;

const s_ = (e: MarketEntry) => e.summary as any;
const parts = (decks: string[] = []) => decks.filter((d) => d.includes("::")).map((d) => d.split("::").pop()!);
const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
const matches = (e: { name: string; description: string; author: string; tags: string[]; tagline?: string }, w: string[]) => w.every((x) => [e.name, e.tagline ?? "", e.description, e.author, ...e.tags].join(" ").toLowerCase().includes(x));
function firstSentence(d: string, max = 120) {
  let s = (d || "").split(/(?<=[.!?])\s/)[0] ?? "";
  if (s.length > max) s = s.slice(0, max - 3).replace(/\s\S*$/, "") + "…";
  return s;
}
function pitch(d: string) {
  const ss = (d || "").split(/(?<=[.!?])\s+/);
  let out = "";
  for (const s of ss) {
    if (out && (out + " " + s).length > 200) break;
    out += (out ? " " : "") + s;
  }
  return out;
}
function featRank(key: string, installed: boolean, kind: MarketKind) {
  const i = FEATURED.indexOf(key.split("/").pop()!);
  return (i < 0 ? 99 + (kind === "theme" ? 50 : 0) : i) + (installed ? 500 : 0);
}
function metaLine(e: MarketEntry): string {
  const s = s_(e);
  if (e.kind === "theme") return s.theme.scheme === "light" ? t("market.meta.lightTheme") : t("market.meta.darkTheme");
  if (e.kind === "type") return t("market.meta.cardType", { graders: (s.types as any[]).map((ty) => graderWord(ty.grader)).join(", ") });
  if (e.kind === "plugin") {
    const perms = s.plugin?.permissions?.length ?? 0;
    return t("market.meta.plugin", { count: perms, n: fmtNumber(perms) });
  }
  if (e.kind === "course") {
    const n = Number(s.course?.lessons ?? 0);
    return n > 0 ? t("market.meta.courseWithLessons", { count: n, n: fmtNumber(n) }) : t("market.meta.interactiveCourse");
  }
  const p = parts(s.decks).length;
  const segments = [t("market.count.cards", { count: s.items, n: fmtNumber(s.items) })];
  if (p > 1) segments.push(t("market.count.parts", { count: p, n: fmtNumber(p) }));
  if (s.watch) segments.push(t("market.meta.tour"));
  return segments.join(" · ");
}
function By({ author }: { author: string }) {
  return official(author) ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><OfficialSeal size={18} />Etude</span> : <span className="whitespace-nowrap">{author}</span>;
}

export function MarketPage() {
  const { t, locale } = useI18n();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => track("market.open"), []);
  const { params } = useLocation();
  const filter = (params.get("kind") as Filter) || "all";
  // Store apps never sell, so they don't get the Selling tab.
  const tabs: Tab[] = isNativeApp() ? ["browse", "library"] : ["browse", "library", "selling"];
  const tab: Tab = tabs.includes(params.get("tab") as Tab) ? (params.get("tab") as Tab) : "browse";
  const paid = usePaidIndex();
  const { stats, reload: reloadStats } = useMarketStats();
  const [data, setData] = useState<{ repo: string; url: string; selectedTheme: string; entries: MarketEntry[]; comingSoon?: ComingSoonEntry[]; hiddenAuthors?: string[] } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const load = useCallback(async (refresh = false) => {
    setRefreshing(refresh);
    try {
      const d = await api.market(refresh);
      setData(d);
      setError(null);
      return d;
    } catch (e) {
      setError((e as Error).message);
      return null;
    } finally {
      setRefreshing(false);
    }
  }, []);
  useEffect(() => {
    load();
  }, [load]);

  // ---- theme try-on: repaint the whole app with a market theme, then keep it or put the old one back.
  const [trying, setTrying] = useState<MarketEntry | null>(null);
  const before = useRef<Theme | null>(null);
  const takeOff = useCallback(() => {
    if (before.current) applyTheme(before.current, { persist: false });
    before.current = null;
    setPreviewing(false);
    setTrying(null);
  }, []);
  const tryOn = (e: MarketEntry) => {
    if (!before.current) before.current = currentTheme();
    setPreviewing(true);
    applyTheme(s_(e).theme as Theme, { persist: false, pure: true });
    setTrying(e);
  };
  useEffect(() => () => {
    // Leaving the Market takes it off.
    if (before.current) applyTheme(before.current, { persist: false });
    before.current = null;
    setPreviewing(false);
  }, []);
  const [keeping, setKeeping] = useState(false);
  const keep = async () => {
    if (!trying) return;
    setKeeping(true);
    try {
      const r = await api.marketInstall(trying.id, "theme", { use: true });
      const themesRes = await api.themes();
      const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
      before.current = null;
      setPreviewing(false);
      if (sel) applyTheme(sel);
      toast.success(t("market.toast.themeOn", { name: trying.name }), { description: t("market.toast.themeOnDesc") });
      setTrying(null);
      void load(true);
    } catch (e) {
      toast.error(t("market.toast.keepThemeFailed"), { description: (e as Error).message });
    } finally {
      setKeeping(false);
    }
  };

  // ---- the open entry, from ?entry=<kind>/<id> (shareable links); paid decks are paid/<listing>.
  const want = params.get("entry");
  const openFree = useMemo(() => {
    if (!want || !data) return null;
    const [k, id] = want.split("/");
    return data.entries.find((e) => e.kind === k && e.id === id) ?? null;
  }, [data, want]);
  const openPaid = useMemo(() => (want?.startsWith("paid/") ? paid.entries.find((e) => e.listing === want.slice(5)) ?? null : null), [paid.entries, want]);
  // Coming soon decks only where purchases may be shown: the store apps don't list them at all.
  const soon = useMemo<Soon[]>(() => (canShowPurchases() ? (data?.comingSoon ?? []).map((e): Soon => ({ paid: false, soon: true, key: `soon/${e.id}`, e: { ...e, author: "Etude", installed: null } })) : []), [data]);
  const openSoon = useMemo(() => (want?.startsWith("soon/") ? soon.find((x) => x.e.id === want.slice(5))?.e ?? null : null), [soon, want]);
  // Keys are the ?entry= value: kind/id, paid/<listing> or soon/<id>.
  const open = (it: AnyItem) => navigate(`/market?entry=${it.key}`);
  const leaveDetail = () => navigate(filter === "all" ? "/market" : `/market?kind=${filter}`);

  // ---- authors you hid: left out of every list here (Discover, shelves, search); Yours and a direct link still reach them.
  const hiddenAuthors = data?.hiddenAuthors ?? [];
  const isHidden = (author: string) => hiddenAuthors.some((a) => sameAuthor(a, author));
  const setHidden = (list: string[]) => setData((d) => (d ? { ...d, hiddenAuthors: list } : d));
  const showAuthor = async (author: string) => {
    try {
      setHidden((await api.showAuthor(author)).hiddenAuthors);
    } catch (e) {
      toast.error(t("market.toast.showAuthorFailed"), { description: (e as Error).message });
    }
  };
  const hideAuthor = async (author: string) => {
    try {
      setHidden((await api.hideAuthor(author)).hiddenAuthors);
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

  // ---- what Discover shows (phones stay plugin-free)
  const items = useMemo<Item[]>(() => [
    ...paid.entries.map((e): Item => ({ paid: true, key: `paid/${e.listing}`, e })),
    ...(data?.entries ?? []).filter((e) => !isNativeApp() || e.kind !== "plugin").map((e): Item => ({ paid: false, key: `${e.kind}/${e.id}`, e })),
  ].filter((it) => !(data?.hiddenAuthors ?? []).some((a) => sameAuthor(a, it.e.author))), [paid.entries, data]);
  const kindOf = (it: AnyItem): MarketKind => (it.paid ? "deck" : it.e.kind);
  const counts = useMemo(() => {
    const c = { all: 0, theme: 0, deck: 0, type: 0, plugin: 0, course: 0 } as Record<Filter, number>;
    for (const it of [...items, ...soon]) (c.all++, c[kindOf(it)]++);
    return c;
  }, [items, soon]);
  const sorted = <T extends AnyItem>(list: T[]) => [...list].sort((a, b) => featRank(a.key, !!a.e.installed, kindOf(a)) - featRank(b.key, !!b.e.installed, kindOf(b)));
  const shown = useMemo(() => sorted([...items, ...soon].filter((it) => (filter === "all" || kindOf(it) === filter) && matches(it.e, words(query)))), [items, soon, filter, query]);
  // Featured: the paid decks on sale first, then the free picks in FEATURED order (installed or not), then the most
  // liked of the rest, up to eight. Only entries with a cover, so every card has a picture.
  const featured = useMemo(() => {
    const buyable = canShowPurchases() ? sorted(items.filter((it) => it.paid && !it.e.owned && it.e.cover)) : [];
    const picks = items.filter((it) => !it.paid && it.e.cover && FEATURED.includes(it.e.id)).sort((a, b) => FEATURED.indexOf(a.e.id) - FEATURED.indexOf(b.e.id));
    const liked = items.filter((it) => !it.paid && it.e.cover && !FEATURED.includes(it.e.id) && (stats[it.key]?.likes ?? 0) > 0).sort((a, b) => (stats[b.key]?.likes ?? 0) - (stats[a.key]?.likes ?? 0));
    return [...buyable, ...picks, ...liked].slice(0, 8);
  }, [items, stats]);

  const setTab = (next: Tab) => navigate(next === "browse" ? "/market" : `/market?tab=${next}`, { replace: true });
  const setFilter = (f: Filter) => navigate(f === "all" ? "/market" : `/market?kind=${f}`, { replace: true });
  const tabLabel: Record<Tab, string> = { browse: t("market.tab.discover"), library: t("market.tab.yours"), selling: t("market.tab.selling") };
  const yoursCount = (data?.entries ?? []).filter((e) => e.installed && e.kind !== "theme").length + paid.entries.filter((e) => e.owned).length;
  const detail = !!want && (openFree || openPaid || openSoon);

  // "/" searches; Esc takes a theme off, then leaves an entry's page.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el?.closest?.("input, textarea, select, [contenteditable=true]");
      // An open dialog or menu (the entry's …) takes Escape for itself.
      if (document.querySelector("[role=dialog], [role=menu]")) return;
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && tab === "browse" && !detail) {
        e.preventDefault();
        searchRef.current?.focus();
      } else if (e.key === "Escape") {
        if (typing) return void el!.blur();
        if (trying) return void (e.preventDefault(), takeOff());
        if (detail) return void (e.preventDefault(), leaveDetail());
      }
    };
    window.addEventListener("keydown", key);
    return () => window.removeEventListener("keydown", key);
  }, [tab, detail, trying, takeOff, filter]);

  const tryBar = trying && (
    <div className="mk-trybar" role="status" data-tryon={trying.id}>
      <span><ThemeSwatches theme={s_(trying).theme} />{withSlot(t("market.tryBar.tryingOn", { name: "\0" }), <b className="truncate">{trying.name}</b>)}</span>
      <Button variant="outline" onClick={takeOff} data-tryoff>{t("market.tryBar.takeOff")}</Button>
      <Button onClick={() => void keep()} disabled={keeping} data-keep>{keeping && <Loader2 className="size-4 animate-spin" />}{t("market.tryBar.keep")}</Button>
    </div>
  );

  const repo = data?.repo ?? "";
  let body: React.ReactNode;
  if (detail && openFree) {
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
    body = (
      <>
        <header className="mk-head-bar">
          <div className="min-w-0 flex-1">
            <h1 className="mk-serif">Market</h1>
            <p className="mt-2 max-w-[560px] text-[14.5px] leading-snug text-muted-foreground">
              {canShowPurchases()
                ? isNativeApp()
                  ? t("market.header.descPaidNative")
                  : t("market.header.descPaidWeb")
                : isNativeApp()
                  ? t("market.header.descFreeNative")
                  : t("market.header.descFreeWeb")}{" "}
              {data && <a className="whitespace-nowrap underline decoration-muted-foreground/40 underline-offset-2 transition-colors hover:text-foreground" href={`https://github.com/${data.repo}`} target="_blank" rel="noreferrer">{t("market.header.browseOnGithub")}</a>}
            </p>
          </div>
          <button type="button" className="et-glass-btn size-10 shrink-0 disabled:opacity-45" aria-label={t("market.action.refresh")} onClick={() => load(true)} disabled={refreshing}>
            <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
          </button>
          {/* Publishing opens a pull request with the GitHub CLI on the desktop. */}
          {tab === "browse" && !serverless() && (
            <Button variant="outline" className="h-10 gap-1.5 px-4 max-md:w-10 max-md:px-0" onClick={() => setPublishing(true)} aria-label={t("market.action.publish")}>
              <Upload className="size-4" /> <span className="max-md:hidden">{t("market.action.publish")}</span>
            </Button>
          )}
        </header>

        <MarketTabs tabs={tabs} tab={tab} labels={tabLabel} yoursCount={yoursCount} locale={locale} onSelect={setTab} ariaLabel={t("market.nav.ariaLabel")} />

        {tab === "library" && (
          <div key="mk-tab-library" className="mk-tab-in">
            <Yours data={data} showBought={paid.available || paid.signedIn} onOpen={(e) => open({ paid: false, key: `${e.kind}/${e.id}`, e })} onChanged={() => void load(true)} onThemes={() => setFilter("theme")} />
          </div>
        )}
        {tab === "selling" && (
          <div key="mk-tab-selling" className="mk-tab-in">
            <SellingView />
          </div>
        )}

        {tab === "browse" && (
          <div key="mk-tab-browse" className="mk-tab-in">
            <label className="mk-search">
              <Search className="size-[18px]" />
              <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder={isNativeApp() ? t("market.search.placeholderNative") : t("market.search.placeholderWeb")} aria-label={t("market.search.ariaLabel")} autoComplete="off" />
              {query ? <button type="button" aria-label={t("market.search.clear")} onClick={() => (setQuery(""), searchRef.current?.focus())}><X className="size-4" /></button> : <kbd>/</kbd>}
            </label>
            <div className="mk-chips" role="group" aria-label={t("market.filter.ariaLabel")}>
              {((isNativeApp() ? ["all", "deck", "course", "type", "theme"] : ["all", "deck", "course", "type", "theme", "plugin"]) as Filter[]).map((f) => {
                const Icon = f === "all" ? null : KIND_ICON[f];
                return (
                  <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                    {Icon && <Icon className="size-[14px]" />}
                    {t(FILTER_KEY[f])}
                    {data && <span>{counts[f]}</span>}
                  </button>
                );
              })}
            </div>

            {error ? (
              <section className="mk-panel mk-none">
                <h3 className="mk-serif">{t("market.error.offlineTitle")}</h3>
                <p>{t("market.error.offlineBody", { error })}</p>
                <div className="flex flex-wrap items-center gap-3"><Button variant="outline" onClick={() => load(true)}>{t("market.action.tryAgain")}</Button><Button variant="ghost" onClick={() => setTab("library")}>{t("market.error.seeWhatYouHave")}</Button></div>
              </section>
            ) : !data ? (
              <div className="space-y-8" aria-busy="true">
                <div className="et-shimmer h-[380px] rounded-[24px]" />
                <div className="grid gap-[22px] sm:grid-cols-3">
                  {[0, 1, 2].map((i) => (
                    <div key={i} className="overflow-hidden rounded-[22px] border border-[var(--et-tile-border)] bg-[var(--et-tile-bg)]">
                      <div className="et-shimmer aspect-[16/10] w-full" />
                      <div className="space-y-2.5 p-4">
                        <div className="et-shimmer h-4 w-3/5 rounded-full" />
                        <div className="et-shimmer h-3 w-4/5 rounded-full" />
                        <div className="et-shimmer h-3 w-2/5 rounded-full" />
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ) : query || filter !== "all" ? (
              <div key={`mk-filter:${filter}:${query ? "q" : "all"}`} className="mk-tab-in">
                {shown.length === 0 ? (
                  <section className="mk-panel mk-none">
                    <h3 className="mk-serif">{t("market.search.emptyTitle", { query })}</h3>
                    <p>{t("market.search.emptyBody")}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <Button variant="outline" onClick={() => (setQuery(""), setFilter("all"))}>{t("market.search.clear")}</Button>
                      {!serverless() && <Button variant="ghost" onClick={() => setPublishing(true)}>{t("market.search.publishOne")}</Button>}
                    </div>
                  </section>
                ) : (
                  <>
                    <div className="mk-results-head">
                      {query
                        ? t("market.search.resultsForQuery", { count: shown.length, n: fmtNumber(shown.length), query })
                        : t("market.search.results", { count: shown.length, n: fmtNumber(shown.length) })}
                      {filter !== "all" && <Button variant="ghost" size="sm" className="text-foreground" onClick={() => setFilter("all")}>{t("market.search.showEverything")}</Button>}
                    </div>
                    <div className="mk-grid">{shown.map((it) => <AnyTile key={it.key} it={it} counts={stats[it.key]} onOpen={() => open(it)} onTry={tryOn} />)}</div>
                  </>
                )}
              </div>
            ) : (
              <div key="mk-home" className="mk-tab-in">
                <Featured items={featured} stats={stats} onOpen={open} onChanged={() => (void load(true), void reloadStats())} />
                <section className="mk-shelf" data-decks-grid>
                  <div className="mk-shelf-head">
                    <div className="min-w-0 flex-1">
                      <h2 className="mk-serif">{t("market.filter.decks")}</h2>
                      <p>{t("market.shelf.decksSub")}</p>
                    </div>
                  </div>
                  <div className="mk-grid">{sorted(items.filter((it) => !it.paid && it.e.kind === "deck")).map((it) => <AnyTile key={it.key} it={it} counts={stats[it.key]} onOpen={() => open(it)} onTry={tryOn} />)}</div>
                </section>
                <Shelf title={t("market.filter.courses")} sub={t("market.shelf.coursesSub")} items={sorted(items.filter((it) => !it.paid && it.e.kind === "course"))} stats={stats} onAll={() => setFilter("course")} onOpen={open} onTry={tryOn} />
                <Shelf
                  title={canShowPurchases() ? t("market.shelf.paidDecksTitle") : t("market.shelf.yourDecksTitle")}
                  sub={canShowPurchases() ? t("market.shelf.paidDecksSub") : t("market.shelf.yourDecksSub")}
                  items={items.filter((it) => it.paid)}
                  stats={stats}
                  onOpen={open}
                  onTry={tryOn}
                  data-paid-section
                />
                <Shelf title={t("market.shelf.comingSoonTitle")} sub={t("market.shelf.comingSoonSub")} items={soon} stats={stats} onOpen={open} onTry={tryOn} data-soon-section />
                {!isNativeApp() && <Shelf title={t("market.filter.plugins")} sub={t("market.shelf.pluginsSub")} items={sorted(items.filter((it) => !it.paid && it.e.kind === "plugin"))} stats={stats} onAll={() => setFilter("plugin")} onOpen={open} onTry={tryOn} />}
                <Shelf title={t("market.filter.themes")} sub={t("market.shelf.themesSub")} items={sorted(items.filter((it) => !it.paid && it.e.kind === "theme"))} stats={stats} onAll={() => setFilter("theme")} onOpen={open} onTry={tryOn} themes />
              </div>
            )}
            {data && !error && (
              <p className="mk-fine mt-10" data-age-note>
                {t("market.footer.ageRating")}
                {hiddenAuthors.length > 0 && <>{" "}{withSlot(t("market.footer.hiddenAuthors", { count: hiddenAuthors.length, n: fmtNumber(hiddenAuthors.length), link: "\0" }), <a href="/settings#privacy" className="underline underline-offset-2 hover:text-foreground" onClick={(x) => (x.preventDefault(), navigate("/settings#privacy"))}>{t("market.footer.showAgainLink")}</a>)}</>}
              </p>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <Page wide className="mk-page">
      {tryBar}
      {want && !detail && data && (!want.startsWith("paid/") || paid.loaded) ? (
        <section className="mk-panel mk-none">
          <h3 className="mk-serif">{t("market.notFound.title")}</h3>
          <p>{t("market.notFound.body")}</p>
          <Button variant="outline" onClick={() => navigate("/market")}>{t("market.notFound.back")}</Button>
        </section>
      ) : want && !detail && !error ? (
        <div className="space-y-6" aria-busy="true">
          <div className="flex items-center justify-between">
            <div className="et-shimmer h-9 w-28 rounded-full" />
            <div className="et-shimmer size-9 rounded-full" />
          </div>
          <div className="space-y-3">
            <div className="et-shimmer h-3.5 w-20 rounded-full" />
            <div className="et-shimmer h-10 w-64 rounded-xl" />
            <div className="et-shimmer h-11 w-48 rounded-full" />
          </div>
          <div className="et-shimmer h-20 rounded-[22px]" />
          <div className="et-shimmer h-80 rounded-[20px]" />
        </div>
      ) : (
        body
      )}
      {publishing && <PublishDialog repo={repo} onClose={() => setPublishing(false)} />}
    </Page>
  );
}

// ------------------------------------------------------------------ segmented tabs

/** Sliding-lens pill segmented bar with ResizeObserver measurement and keyboard arrow navigation. */
function MarketTabs({
  tabs,
  tab,
  labels,
  yoursCount,
  locale,
  onSelect,
  ariaLabel,
}: {
  tabs: Tab[];
  tab: Tab;
  labels: Record<Tab, string>;
  yoursCount: number;
  locale: string;
  onSelect(t: Tab): void;
  ariaLabel: string;
}) {
  const navRef = useRef<HTMLElement>(null);
  const btnRefs = useRef(new Map<Tab, HTMLButtonElement>());
  const [lens, setLens] = useState<{ x: number; w: number } | null>(null);
  const [ready, setReady] = useState(false);

  useLayoutEffect(() => {
    const place = () => {
      const btn = btnRefs.current.get(tab);
      if (btn) setLens({ x: btn.offsetLeft, w: btn.offsetWidth });
    };
    place();
    const ro = new ResizeObserver(place);
    if (navRef.current) ro.observe(navRef.current);
    for (const el of btnRefs.current.values()) ro.observe(el);
    return () => ro.disconnect();
  }, [tab, tabs.length, yoursCount, locale]);

  // Enable spring slide transitions after the initial resting position is painted.
  useEffect(() => {
    if (!lens || ready) return;
    const id = requestAnimationFrame(() => setReady(true));
    return () => cancelAnimationFrame(id);
  }, [lens, ready]);

  const onKeyDown = (e: React.KeyboardEvent, idx: number) => {
    let next = -1;
    if (e.key === "ArrowRight") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    const target = tabs[next];
    onSelect(target);
    btnRefs.current.get(target)?.focus();
  };

  return (
    <nav ref={navRef} className="mk-tabs" aria-label={ariaLabel} data-market-tabs>
      {lens && (
        <span
          aria-hidden="true"
          className="mk-tabs-lens"
          data-ready={ready || undefined}
          style={{ width: lens.w, transform: `translate3d(${lens.x}px, 0, 0)` }}
        />
      )}
      {tabs.map((tb, idx) => (
        <button
          key={tb}
          type="button"
          ref={(el) => {
            if (el) btnRefs.current.set(tb, el);
            else btnRefs.current.delete(tb);
          }}
          className={cn(!lens && "mk-tab-fallback")}
          onClick={() => onSelect(tb)}
          onKeyDown={(e) => onKeyDown(e, idx)}
          aria-current={tab === tb ? "page" : undefined}
        >
          {labels[tb]}
          {tb === "library" && yoursCount > 0 && <span>{yoursCount}</span>}
        </button>
      ))}
    </nav>
  );
}

// ------------------------------------------------------------------ discover

/** Featured: the big cards in one row that scrolls sideways, with dots under it and arrows on hover. */
function Featured({ items, stats, onOpen, onChanged }: { items: Item[]; stats: Record<string, EntryCounts>; onOpen(it: Item): void; onChanged(): void }) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState(0);
  const hs = useHScroll(row, { dep: items.length });
  if (!items.length) return null;
  return (
    <section className={cn("mk-feat", items.length === 1 && "one")} aria-label={t("market.featured.title")} data-featured>
      <div className="mk-shelf-head">
        <div className="min-w-0 flex-1">
          <h2 className="mk-serif">{t("market.featured.title")}</h2>
          <p>{t("market.featured.sub")}</p>
        </div>
      </div>
      <div className="hs-wrap">
        <div className="mk-feat-row" ref={row} {...hs.rowProps} aria-label={t("market.featured.rowAria")} onScroll={() => row.current && setAt(nearestIndex(row.current))} data-featured-row>
          {items.map((it) => <Hero key={it.key} it={it} counts={stats[it.key]} onOpen={() => onOpen(it)} onChanged={onChanged} />)}
        </div>
        <HArrows edge={hs.edge} page={hs.page} label={t("market.featured.arrowLabel")} />
      </div>
      {items.length > 1 && (
        <div className="mk-feat-dots" role="tablist" aria-label={t("market.featured.title")}>
          {items.map((it, i) => <button key={it.key} role="tab" aria-label={it.e.name} aria-current={i === at} aria-selected={i === at} onClick={() => hs.to(i)} />)}
        </div>
      )}
    </section>
  );
}

function Hero({ it, counts, onOpen, onChanged }: { it: Item; counts?: EntryCounts; onOpen(): void; onChanged(): void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState(false);
  const e = it.e;
  const stop = (x: React.MouseEvent) => x.stopPropagation();
  let cover: React.ReactNode, meta: string, btn: React.ReactNode, eyebrow: string;
  if (it.paid) {
    const p = it.e;
    const itemCount = p.summary?.items ?? 0;
    cover = <img src={p.cover} alt="" />;
    meta = t("market.count.cards", { count: itemCount, n: fmtNumber(itemCount) });
    eyebrow = canShowPurchases() && !p.owned ? t("market.hero.newPaidDeck") : t("market.tab.yours");
    btn = <Button className="mk-big gap-1.5" onClick={(x) => (stop(x), onOpen())}>{p.owned || !canShowPurchases() ? t("market.action.open") : t("market.paid.buyWithPrice", { price: money(p.price, p.currency) })}</Button>;
  } else {
    const f = it.e;
    cover = <EtudeImg src={api.marketCoverUrl(f.kind, f.id)} alt="" />;
    meta = metaLine(f);
    eyebrow = t(HERO_FEATURED_KEY[f.kind]);
    const get = async () => {
      setBusy(true);
      try {
        const r = await api.marketInstall(f.id, f.kind);
        toast.success(r.result === "updated" ? t("market.toast.updatedEntry", { name: f.name }) : t("market.toast.installedEntry", { name: f.name }), { description: f.kind === "deck" || f.kind === "course" ? t("market.toast.inLibrary") : undefined });
        onChanged();
      } catch (err) {
        toast.error(t("market.toast.installFailed"), { description: (err as Error).message });
      } finally {
        setBusy(false);
      }
    };
    const goTo = () =>
      navigate(
        f.kind === "deck"
          ? `/deck?name=${encodeURIComponent(s_(f).decks[0])}`
          : f.kind === "course"
            ? `/course?id=${encodeURIComponent(f.installedIds[0] ?? f.id)}`
            : f.kind === "plugin"
              ? "/settings#plugins"
              : `/types/${encodeURIComponent(s_(f).types[0].id)}`,
      );
    btn = f.installed === "installed"
      ? <Button className="mk-big" onClick={(x) => (stop(x), goTo())}>{t("market.action.open")}</Button>
      : <Button className="mk-big gap-1.5" disabled={busy} onClick={(x) => (stop(x), void get())}>{busy ? <Loader2 className="size-4 animate-spin" /> : f.installed === "update" ? <RefreshCw className="size-4" /> : <Download className="size-4" />}{f.installed === "update" ? t("market.action.update") : t("market.action.getIt")}</Button>;
  }
  return (
    <div className="mk-hero" role="link" tabIndex={0} onClick={onOpen} onKeyDown={(x) => x.key === "Enter" && x.target === x.currentTarget && onOpen()} data-market-hero={it.key}>
      <div className="mk-hero-cover" data-hs-anchor>{cover}</div>
      <div className="mk-hero-text">
        <div className="mk-eyebrow">{eyebrow}</div>
        <h2 className="mk-serif">{e.name}{(it.paid ? isOfficial(e.author, (e as PaidEntry).soldBy) : e.kind !== "theme" && official(e.author)) && <OfficialSeal size={26} className="mk-seal-title" />}</h2>
        <p>{pitch(e.description)}</p>
        <div className="mk-meta mb-[18px]">{meta}<span aria-hidden="true">·</span><By author={e.author} /><TileCounts c={counts} /></div>
        <div className="mk-actions">
          {btn}
          <Button variant="ghost" className="mk-hero-ghost" onClick={(x) => (x.stopPropagation(), onOpen())}>{t("market.action.details")}</Button>
        </div>
      </div>
    </div>
  );
}

function Shelf({ title, sub, items, stats, onAll, onOpen, onTry, themes, ...rest }: { title: string; sub?: string; items: AnyItem[]; stats: Record<string, EntryCounts>; onAll?(): void; onOpen(it: AnyItem): void; onTry(e: MarketEntry): void; themes?: boolean; "data-paid-section"?: boolean; "data-soon-section"?: boolean }) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const hs = useHScroll(row, { page: "view", dep: items.length });
  if (!items.length) return null;
  return (
    <section className={cn("mk-shelf", themes && "themes")} {...rest}>
      <div className="mk-shelf-head">
        <div className="min-w-0 flex-1">
          <h2 className="mk-serif">{title}</h2>
          {sub && <p>{sub}</p>}
        </div>
        {onAll && <Button variant="ghost" size="sm" className="text-foreground" onClick={onAll}>{t("market.action.seeAll")}</Button>}
      </div>
      <div className="hs-wrap mk-row-wrap">
        <div className="mk-row" ref={row} {...hs.rowProps} aria-label={t("market.shelf.rowAria", { title })}>
          {items.map((it) => <AnyTile key={it.key} it={it} counts={stats[it.key]} onOpen={() => onOpen(it)} onTry={onTry} />)}
        </div>
        <HArrows edge={hs.edge} page={hs.page} label={title.toLowerCase()} />
      </div>
    </section>
  );
}

function AnyTile({ it, counts, onOpen, onTry }: { it: AnyItem; counts?: EntryCounts; onOpen(): void; onTry(e: MarketEntry): void }) {
  if (isSoon(it)) return <SoonTile entry={it.e} onOpen={onOpen} />;
  return it.paid ? <PaidTile entry={it.e} counts={counts} onOpen={onOpen} /> : <EntryTile entry={it.e} counts={counts} onOpen={onOpen} onTry={() => onTry(it.e)} />;
}

function StateMark({ state }: { state: MarketEntry["installed"] }) {
  const { t } = useI18n();
  if (state === "installed") return <span className="mk-state"><Check className="size-3.5" strokeWidth={3} />{t("market.state.installed")}</span>;
  if (state === "update") return <span className="mk-state update">{t("market.state.update")}</span>;
  return <span className="mk-price">{t("market.state.free")}</span>;
}

/** The entry's cover: its image, its theme in miniature, or its first sample cards. */
function TitledEntryCover({ entry }: { entry: MarketEntry }) {
  useI18n();
  return <TitledCover src={api.marketCoverUrl(entry.kind, entry.id)} eyebrow={kindLabel(entry.kind)} name={entry.name} official={official(entry.author)} />;
}

function Cover({ entry }: { entry: MarketEntry }) {
  useI18n();
  const s = s_(entry);
  if (entry.kind === "theme") return <ThemeMiniature theme={s.theme} />;
  if (entry.cover) return <EtudeImg src={api.marketCoverUrl(entry.kind, entry.id)} alt="" loading="lazy" />;
  const Icon = KIND_ICON[entry.kind];
  const samples: string[] = s.samples ?? [];
  return (
    <div className="flex size-full min-w-0 flex-col gap-2.5 overflow-hidden bg-gradient-to-br from-primary/14 via-[var(--et-tile-bg)] to-[var(--et-tile-elevated)] p-4">
      <div className="mk-eyebrow flex items-center gap-1.5 text-primary"><Icon className="size-3.5" />{kindLabel(entry.kind)}</div>
      <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
        {(samples.length ? samples : [entry.name]).slice(0, 2).map((line, i) => (
          <div key={i} className="mk-serif truncate rounded-[12px] border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-3.5 py-2 text-[14.5px] text-foreground" style={{ marginLeft: i * 10, marginRight: -i * 10, opacity: 1 - i * 0.28 }}>{line}</div>
        ))}
      </div>
    </div>
  );
}

function EntryTile({ entry, counts, onOpen, onTry }: { entry: MarketEntry; counts?: EntryCounts; onOpen(): void; onTry(): void }) {
  const { t } = useI18n();
  const isTheme = entry.kind === "theme";
  return (
    <div role="link" tabIndex={0} className="mk-tile" onClick={onOpen} onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()} data-entry={`${entry.kind}/${entry.id}`}>
      <div className="mk-cover" data-hs-anchor>{entry.cover && !isTheme ? <TitledEntryCover entry={entry} /> : <Cover entry={entry} />}</div>
      <div className="mk-tile-body">
        <div className="mk-tile-title"><b>{entry.name}{!isTheme && official(entry.author) && <OfficialSeal className="mk-seal-title" />}</b><StateMark state={entry.installed} /></div>
        <p>{firstSentence(entry.description) || kindLabel(entry.kind)}</p>
        <div className="mk-tile-meta">
          <span>{metaLine(entry)}</span>
          {!isTheme && !official(entry.author) && <><span aria-hidden="true">·</span><span>{entry.author}</span></>}
          <TileCounts c={counts} />
          {isTheme && <ThemeSwatches theme={s_(entry).theme} className={counts?.likes || counts?.downloads ? undefined : "ml-auto"} />}
        </div>
      </div>
      {isTheme ? (
        <button type="button" className="mk-try" onClick={(e) => (e.stopPropagation(), onTry())} data-try-on={entry.id}>{t("market.action.tryOn")}</button>
      ) : entry.kind === "type" ? (
        <span className="mk-try" aria-hidden="true">{t("market.action.tryIt")}</span>
      ) : null}
    </div>
  );
}

// ------------------------------------------------------------------ yours

/** A theme at thumbnail size: four of its colours in a square. */
function Palette4({ theme }: { theme: Theme }) {
  const v = theme.vars;
  return (
    <span className="grid size-full grid-cols-2" aria-hidden="true">
      {[v["--background"], v["--highlight"] ?? v["--primary"], v["--card"], v["--again"]].map((c, i) => <i key={i} style={{ background: c }} />)}
    </span>
  );
}

function Yours({ data, showBought, onOpen, onChanged, onThemes }: { data: { selectedTheme: string; entries: MarketEntry[] } | null; showBought: boolean; onOpen(e: MarketEntry): void; onChanged(): void; onThemes(): void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) return <div className="et-shimmer h-64 rounded-[24px]" />;
  const inst = [...data.entries.filter((e) => e.installed && e.kind !== "theme")].sort((a, b) => featRank(a.id, false, a.kind) - featRank(b.id, false, b.kind));
  const themes = data.entries.filter((e) => e.installed && e.kind === "theme");
  const ups = inst.filter((e) => e.installed === "update");
  const install = async (list: MarketEntry[], key: string, use = false) => {
    setBusy(key);
    try {
      for (const e of list) {
        const r = await api.marketInstall(e.id, e.kind, { use });
        if (use && e.kind === "theme") {
          const themesRes = await api.themes();
          const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
          if (sel) applyTheme(sel);
        }
      }
      toast.success(use ? t("market.toast.themeOn", { name: list[0].name }) : list.length > 1 ? t("market.yours.updatedMultiple", { count: list.length, n: fmtNumber(list.length) }) : t("market.toast.updatedEntry", { name: list[0].name }), use ? undefined : { description: t("market.yours.reviewsPreserved") });
      onChanged();
    } catch (e) {
      toast.error(t("market.toast.failed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };
  const goTo = (e: MarketEntry) => {
    const s = s_(e);
    if (e.kind === "deck") navigate(`/deck?name=${encodeURIComponent(s.decks[0])}`);
    else if (e.kind === "course") navigate(`/course?id=${encodeURIComponent(e.installedIds[0] ?? e.id)}`);
    else if (e.kind === "plugin") navigate("/settings#plugins");
    else navigate(`/types/${encodeURIComponent(s.types[0].id)}`);
  };
  return (
    <div data-yours>
      {ups.length > 0 && (
        <div className="mk-panel mk-update" data-updates>
          <div>
            <b>{t("market.yours.updatesCount", { count: ups.length, n: fmtNumber(ups.length) })}</b>
            <span>{t("market.yours.updatesSummary", { names: fmtList(ups.map((e) => e.name)) })}</span>
          </div>
          <Button className="mk-big" disabled={!!busy} onClick={() => void install(ups, "all")}>{busy === "all" && <Loader2 className="size-4 animate-spin" />}{ups.length === 1 ? t("market.action.update") : t("market.yours.updateAll")}</Button>
        </div>
      )}
      {showBought && <LibraryView />}
      <section className="mk-lsec">
        <div className="mk-lhead"><span>{t("market.yours.installedHeading")}{inst.length > 0 && <i>{inst.length}</i>}</span></div>
        <div className="mk-panel mk-list">
          {inst.length === 0 && <div className="px-3 py-3 text-sm text-muted-foreground">{isNativeApp() ? t("market.yours.emptyNative") : t("market.yours.emptyWeb")}</div>}
          {inst.map((e) => (
            <div key={`${e.kind}/${e.id}`} className="mk-li" role="button" tabIndex={0} onClick={() => onOpen(e)} onKeyDown={(x) => x.key === "Enter" && x.target === x.currentTarget && onOpen(e)}>
              <div className="mk-li-thumb"><Cover entry={e} /></div>
              <div className="mk-li-text"><b>{e.name}</b><small>{metaLine(e)} · v{e.version}{e.installed === "update" && <em> · {t("market.yours.newVersion")}</em>}</small></div>
              <div className="mk-li-acts" onClick={(x) => x.stopPropagation()}>
                {e.installed === "update" ? (
                  <button type="button" className="mk-get" disabled={!!busy} onClick={() => void install([e], e.id)}>{busy === e.id ? <Loader2 className="size-4 animate-spin" /> : t("market.action.update")}</button>
                ) : (
                  <button type="button" className="mk-get ghost" onClick={() => goTo(e)}>{t("market.action.open")}</button>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>
      <section className="mk-lsec">
        <div className="mk-lhead"><span>{t("market.filter.themes")}{themes.length > 0 && <i>{themes.length}</i>}</span><Button variant="ghost" size="sm" className="text-foreground" onClick={onThemes}>{t("market.yours.browseThemes")}</Button></div>
        <div className="mk-panel mk-list">
          {themes.length === 0 && <div className="px-3 py-3 text-sm text-muted-foreground">{t("market.yours.noThemes", { name: currentTheme().name })}</div>}
          {themes.map((e) => {
            const inUse = e.installedIds[0] === data.selectedTheme;
            return (
              <div key={e.id} className="mk-li" role="button" tabIndex={0} onClick={() => onOpen(e)} onKeyDown={(x) => x.key === "Enter" && x.target === x.currentTarget && onOpen(e)}>
                <div className="mk-li-thumb"><Palette4 theme={s_(e).theme} /></div>
                <div className="mk-li-text"><b>{e.name}</b><small>{metaLine(e)}{e.installed === "update" && <em> · {t("market.yours.newVersion")}</em>}</small></div>
                <div className="mk-li-acts" onClick={(x) => x.stopPropagation()}>
                  <button type="button" className={cn("mk-get", inUse && "ghost")} disabled={inUse || !!busy} onClick={() => void install([e], e.id, true)}>{busy === e.id ? <Loader2 className="size-4 animate-spin" /> : inUse ? t("market.state.inUse") : t("market.action.use")}</button>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ detail

function EntryDetail({ entry, all, repo, inUse, trying, signedIn, menu, notice, onTry, onKeep, onBack, onOpen, onInstalled }: { entry: MarketEntry; all: MarketEntry[]; repo: string; inUse: boolean; trying: boolean; signedIn: boolean; menu: React.ReactNode; notice: React.ReactNode; onTry(): void; onKeep(): void; onBack(): void; onOpen(e: MarketEntry): void; onInstalled(): void }) {
  const { t } = useI18n();
  const [file, setFile] = useState<MarketFile | null>(null);
  const [busy, setBusy] = useState<null | "install" | "use">(null);
  const s = s_(entry);
  const sKey = `${entry.kind}/${entry.id}`;
  const [stats, setStats] = useEntryStats(sKey);

  useEffect(() => {
    if (entry.kind === "type") api.marketEntry(entry.kind, entry.id).then(setFile).catch((e) => toast.error(t("market.detail.loadTypeFailed"), { description: (e as Error).message }));
  }, [entry.kind, entry.id, t]);

  const install = async (use = false) => {
    setBusy(use ? "use" : "install");
    try {
      const r = await api.marketInstall(entry.id, entry.kind, { use });
      if (entry.kind === "theme" && use) {
        const themesRes = await api.themes();
        const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
        if (sel) applyTheme(sel);
      }
      if (entry.kind === "plugin") notifyPluginsChanged();
      const created = r.report.items.created;
      const updated = r.report.items.updated;
      const typesCreated = r.report.types.created;
      toast.success(r.result === "unchanged" ? t(ALREADY_LATEST_KEY[entry.kind]) : r.result === "updated" ? t("market.toast.updatedEntry", { name: entry.name }) : t("market.toast.installedEntry", { name: entry.name }), {
        description:
          entry.kind === "theme"
            ? use ? t("market.toast.themeOnNow") : t("market.toast.themePickSettings")
            : entry.kind === "course"
              ? t("market.toast.courseInLibrary")
              : entry.kind === "plugin"
                ? r.report?.pausedForPermissions ? t("market.toast.pluginPaused") : t("market.toast.pluginManage")
                : typesCreated
                  ? t("market.toast.itemsAndTypesReport", { count: updated, created: fmtNumber(created), updated: fmtNumber(updated), types: t("market.count.cardTypes", { count: typesCreated, n: fmtNumber(typesCreated) }) })
                  : t("market.toast.itemsReport", { count: updated, created: fmtNumber(created), updated: fmtNumber(updated) }),
      });
      onInstalled();
    } catch (e) {
      toast.error(t("market.toast.installFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const goTo = () => {
    if (entry.kind === "deck") navigate(`/deck?name=${encodeURIComponent(s.decks[0])}`);
    else if (entry.kind === "course") navigate(`/course?id=${encodeURIComponent(entry.installedIds[0] ?? entry.id)}`);
    else if (entry.kind === "type") navigate(`/types/${encodeURIComponent(s.types[0].id)}`);
    else if (entry.kind === "plugin") navigate("/settings#plugins");
    else navigate("/settings#appearance");
  };

  const spin = <Loader2 className="size-4 animate-spin" />;
  let actions: React.ReactNode;
  if (entry.kind === "theme") {
    actions = (
      <>
        {inUse ? (
          <Button className="mk-big gap-1.5" disabled><Check className="size-4" />{t("market.state.inUse")}</Button>
        ) : trying ? (
          <Button className="mk-big" onClick={onKeep} data-keep-detail>{t("market.tryBar.keep")}</Button>
        ) : (
          <Button className="mk-big" onClick={onTry} data-try-on={entry.id}>{t("market.action.tryOn")}</Button>
        )}
        {!inUse && (
          <Button variant="outline" className="mk-big gap-1.5" disabled={!!busy} onClick={() => install(true)}>
            {busy === "use" ? spin : <Download className="size-4" />}
            {entry.installed === "installed" ? t("market.action.use") : entry.installed === "update" ? t("market.action.updateAndUse") : t("market.action.installAndUse")}
          </Button>
        )}
      </>
    );
  } else if (entry.installed === "installed") {
    actions = <Button className="mk-big" onClick={goTo}>{entry.kind === "deck" ? t("market.action.openInLibrary") : entry.kind === "course" ? t("market.action.openCourse") : t("market.action.open")}</Button>;
  } else if (entry.installed === "update") {
    actions = (
      <>
        <Button className="mk-big gap-1.5" disabled={!!busy} onClick={() => install(false)}>{busy ? spin : <RefreshCw className="size-4" />}{t("market.action.updateToVersion", { version: entry.version })}</Button>
        <Button variant="outline" className="mk-big" onClick={goTo}>{t("market.action.open")}</Button>
      </>
    );
  } else {
    actions = (
      <Button className="mk-big gap-2" disabled={!!busy} onClick={() => install(false)} data-install={entry.id}>
        {busy ? spin : <Download className="size-4" />}{t("market.action.getIt")}<span className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-[12px] font-semibold opacity-90">{t("market.state.free")}</span>
      </Button>
    );
  }

  const p = parts(entry.kind === "deck" ? s.decks : []);
  const types: { id: string; name: string }[] = entry.kind === "deck" ? s.types : [];
  // The numbers row, App Store style: what people think first, then what you get, then the file facts.
  const info: InfoCell[] = [...socialCells(stats), AGE_CELL];
  // Parts and card types have their own sections below, so the row only counts the cards.
  if (entry.kind === "deck") info.push({ label: t("market.detail.cardsLabel", { count: Number(s.items) }), value: fmtNumber(Number(s.items)) });
  if (entry.kind === "course" && Number(s.course?.lessons ?? 0) > 0) info.push({ label: t("market.detail.lessonsLabel", { count: Number(s.course.lessons) }), value: fmtNumber(Number(s.course.lessons)) });
  if (entry.kind === "type") info.push({ label: t("market.detail.checks"), value: (s.types as any[]).map((ty) => graderWord(ty.grader)).join(", ") });
  if (entry.kind === "theme") info.push({ label: t("market.detail.look"), value: s.theme.scheme === "light" ? t("market.detail.schemeLight") : t("market.detail.schemeDark") });
  info.push({ label: t("market.detail.size"), value: kb(entry.bytes) });
  if (entry.updated) info.push({ label: t("market.detail.updated"), value: niceDate(entry.updated) });
  info.push({ label: t("market.detail.version"), value: `v${entry.version}` });

  return (
    <DetailLayout
      onBack={onBack}
      menu={menu}
      notice={notice}
      head={
        <>
          <div className="mk-eyebrow">{kindLabel(entry.kind)}</div>
          <h1 className="mk-serif">{entry.name}{entry.kind !== "theme" && official(entry.author) && <OfficialSeal size={28} className="mk-seal-title" />}</h1>
          <div className="mk-by">
            {withSlot(t("market.detail.by", { author: "\0" }), <By author={entry.author} />)}
            {entry.installed === "installed" && <span className="mk-pill"><Check className="size-3" strokeWidth={3} />{t("market.state.installed")}</span>}
            {entry.installed === "update" && <span className="mk-pill update"><RefreshCw className="size-3" />{t("market.state.update")}</span>}
          </div>
        </>
      }
      gallery={<MarketGallery entry={entry} cover={entry.kind === "theme" ? <div className="mk-theme-big"><ThemeMiniature theme={s.theme} /></div> : entry.cover ? <TitledEntryCover entry={entry} /> : <Cover entry={entry} />} />}
      actions={
        <>
          <div className="mk-actions">{actions}</div>
          <Votes k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
          {entry.kind === "theme" && !entry.installed && <Button variant="link" className="h-auto basis-full justify-start p-0 text-xs text-muted-foreground" disabled={!!busy} onClick={() => install(false)}>{t("market.detail.installThemeQuiet")}</Button>}
          {entry.kind === "theme" && <p className="mk-fine">{t("market.detail.themeTryNote")}</p>}
        </>
      }
      info={info}
    >
      <section id="market-about" className="mk-sec">
        <h3 className="mk-serif">{t(ABOUT_KIND_KEY[entry.kind])}</h3>
        {paragraphs(entry.description || t("market.detail.noDescription")).map((x, i) => <p key={i}>{x}</p>)}
      </section>
      {p.length > 1 && (
        <section className="mk-sec">
          <h3 className="mk-serif">{t("market.detail.whatsInside")}</h3>
          <div className="mk-parts">{p.map((x, i) => <span key={i}>{x}</span>)}</div>
        </section>
      )}
      {types.length > 0 && (
        <section className="mk-sec">
          <h3 className="mk-serif">{t("market.detail.comesWithTypes", { count: types.length, n: fmtNumber(types.length) })}</h3>
          <div className="mk-parts">
            {types.map((ty) => {
              const m = all.find((x) => x.kind === "type" && (x.summary as any).types?.[0]?.id === ty.id);
              return m ? <button key={ty.id} onClick={() => onOpen(m)}>{ty.name}<ChevronRight className="size-3.5" /></button> : <span key={ty.id}>{ty.name}</span>;
            })}
          </div>
        </section>
      )}
      {entry.kind === "course" && ((s.course?.units?.length ?? 0) > 0 || (s.course?.lessonTitles?.length ?? 0) > 0) && (
        <section className="mk-sec">
          <h3 className="mk-serif">{t("market.detail.whatsInside")}</h3>
          <div className="mk-parts">
            {((s.course.units?.length ? s.course.units : s.course.lessonTitles) as string[]).map((x: string, i: number) => (
              <span key={i}>{x}</span>
            ))}
          </div>
        </section>
      )}
      {entry.kind === "plugin" && (s.plugin?.permissions?.length ?? 0) > 0 && (
        <section className="mk-sec">
          <h3 className="mk-serif">{t("market.detail.permissions")}</h3>
          <div className="mk-parts">{(s.plugin.permissions as string[]).map((perm: string) => <span key={perm}>{perm}</span>)}</div>
        </section>
      )}
      {entry.kind === "type" && (
        <section className="mk-sec">
          <h3 className="mk-serif">{t("market.action.tryIt")}</h3>
          <TypePreview file={file} />
        </section>
      )}
      <Comments k={sKey} signedIn={signedIn} onCount={(d) => stats && setStats({ ...stats, comments: Math.max(0, stats.comments + d) })} />
      <div className="mk-source">
        <a href={`https://github.com/${repo}/blob/main/${entry.path}`} target="_blank" rel="noreferrer"><ExternalLink className="size-4" />{t("market.detail.seeFilesOnGithub")}</a>
        {entry.tags.length > 0 && <span>{entry.tags.slice(0, 6).map((tag) => `#${tag}`).join(" ")}</span>}
      </div>
    </DetailLayout>
  );
}

/** The type's first example card, running for real: try it before installing. */
function TypePreview({ file }: { file: MarketFile | null }) {
  const { t } = useI18n();
  const def: CardType | undefined = file?.content.types?.[0];
  const sample = useMemo(() => file?.content.items?.find((i: any) => i.type === def?.id)?.fields ?? {}, [file, def?.id]);
  const [html, setHtml] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!def) return;
    api.frameHtml(def).then((r) => setHtml(r.html)).catch((e) => setErr((e as Error).message));
  }, [def]);
  const load = useCallback(async (seed: number, face: string) => {
    if (!def) return null;
    const r = await api.previewType(def, sample, { seed, face });
    if (!r.view) throw new Error(r.errors.join("\n"));
    return { view: r.view, key: r.key ?? {}, seed: r.seed ?? seed };
  }, [def, sample]);
  const grade = useCallback(async (answer: unknown, d: { seed: number }) => {
    if (!def) return null;
    const r = await api.previewType(def, sample, { seed: d.seed, answer });
    return r.grade ?? null;
  }, [def, sample]);
  if (err) return <div className="rounded-[16px] border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">{err}</div>;
  if (!def || !html) return <div className="et-shimmer h-72 rounded-[18px]" />;
  return (
    <div data-type-preview>
      <div className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Eye className="size-3.5" /> {t("market.detail.typePreviewNote")}</div>
      <CardPreview html={html} version={`market:${def.id}`} load={load} faces={def.faces} generated={!!def.prepare} grade={def.grader.kind === "script" || def.grader.kind === "hybrid" ? grade : undefined} />
    </div>
  );
}

// ------------------------------------------------------------------ publish

function PublishDialog({ repo, onClose }: { repo: string; onClose(): void }) {
  const { t } = useI18n();
  const [kind, setKind] = useState<MarketKind>("deck");
  const [options, setOptions] = useState<Record<MarketKind, { value: string; label: string }[]> | null>(null);
  const [ref, setRef] = useState("");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [version, setVersion] = useState("1");
  const [author, setAuthor] = useState("");
  const [gh, setGh] = useState<{ ok: boolean; login?: string; reason?: string } | null>(null);
  const [preview, setPreview] = useState<PublishResult | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [done, setDone] = useState<PublishResult | null>(null);

  useEffect(() => {
    let live = true;
    api.publishStatus().then((s) => live && setGh(s)).catch(() => live && setGh({ ok: false, reason: t("market.publish.ghCheckFailed") }));
    Promise.all([
      api.themes(),
      api.decks(),
      api.types(),
      api.plugins().catch(() => ({ plugins: [], bundled: [] })),
      api.courses().catch(() => ({ courses: [] })),
    ])
      .then(([th, d, ty, pl, co]) => {
        if (!live) return;
        setOptions({
          theme: th.themes.filter((x) => !x.builtin).map((x) => ({ value: x.id, label: x.name })),
          deck: d.filter((x) => x.cards > 0).map((x) => ({ value: x.name, label: `${"  ".repeat(x.depth)}${x.name.split("::").pop()}` })),
          type: ty.filter((x) => !x.builtin).map((x) => ({ value: x.id, label: `${x.name} (${x.id})` })),
          plugin: pl.plugins.map((x) => ({ value: x.id, label: `${x.manifest.name} (${x.id})` })),
          course: co.courses.map((x) => ({ value: x.id, label: `${x.manifest.name} (${x.id})` })),
        });
      })
      .catch((e) => {
        if (!live) return;
        setOptions({ theme: [], deck: [], type: [], plugin: [], course: [] });
        setProblem((e as Error).message || t("market.publish.loadFailed"));
      });
    return () => {
      live = false;
    };
  }, [t]);

  useEffect(() => {
    setRef("");
    setPreview(null);
    setProblem(null);
  }, [kind]);

  const input = () => ({ kind, ref, name: name || undefined, description: description || undefined, author: author || undefined, version: version || undefined, tags: tags.split(/[,\s]+/).filter(Boolean) });

  // Check the submission as it's filled in, so problems show before anything is sent.
  useEffect(() => {
    if (!ref) return;
    let live = true;
    const timer = setTimeout(async () => {
      try {
        const r = await api.publish({ ...input(), dryRun: true });
        if (!live) return;
        setPreview(r);
        setProblem(null);
      } catch (e) {
        if (!live) return;
        setPreview(null);
        setProblem((e as Error).message);
      }
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
  }, [kind, ref, name, description, tags, version, author]);

  const send = async () => {
    setSending(true);
    try {
      const r = await api.publish(input());
      setDone(r);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : String(e);
      toast.error(t("market.publish.prFailed"), { description: msg });
    } finally {
      setSending(false);
    }
  };

  const saveFile = async () => {
    try {
      const r = await api.publish({ ...input(), dryRun: true, full: true });
      if (r.file) download(`${r.file.id}.json`, r.file);
    } catch (e) {
      const msg = e instanceof ApiError ? e.message : String(e);
      toast.error(t("market.publish.buildFileFailed"), { description: msg });
    }
  };

  const list = options?.[kind] ?? [];

  if (done) {
    return (
      <Dialog open onOpenChange={(o) => !o && onClose()}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("market.publish.doneTitle")}</DialogTitle>
            <DialogDescription>
              {done.fork
                ? t("market.publish.doneDescFork", { name: done.entry.name, fork: done.fork })
                : t("market.publish.doneDesc", { name: done.entry.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={onClose}>{t("market.action.close")}</Button>
            <Button className="gap-1.5" asChild>
              <a href={done.url} target="_blank" rel="noreferrer"><GitPullRequest className="size-4" /> {t("market.publish.seePr", { number: done.number })}</a>
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    );
  }

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("market.publish.title")}</DialogTitle>
          <DialogDescription>
            {withSlot(t("market.publish.desc", { repo: "\0" }), <span className="text-foreground">{repo}</span>)}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-col gap-4">
          <ToggleGroup type="single" variant="outline" value={kind} onValueChange={(v) => v && setKind(v as MarketKind)} className="w-full">
            {(["deck", "course", "type", "theme"] as MarketKind[]).map((k) => {
              const Icon = KIND_ICON[k];
              return (
                <ToggleGroupItem key={k} value={k} className="flex-1 gap-1.5 text-[13px]">
                  <Icon className="size-4" /> {kindLabel(k)}
                </ToggleGroupItem>
              );
            })}
          </ToggleGroup>

          <Field label={kindLabel(kind)} hint={list.length === 0 && options ? (kind === "theme" ? t("market.publish.emptyTheme") : kind === "course" ? t("market.publish.emptyCourse") : kind === "type" ? t("market.publish.emptyType") : t("market.publish.emptyDeck")) : undefined}>
            <Select value={ref} onValueChange={setRef} disabled={!list.length}>
              <SelectTrigger className="h-10 w-full"><SelectValue placeholder={options ? t("market.publish.chooseOne") : t("market.publish.loading")} /></SelectTrigger>
              <SelectContent>
                {list.map((o) => <SelectItem key={o.value} value={o.value}><span className="whitespace-pre">{o.label}</span></SelectItem>)}
              </SelectContent>
            </Select>
          </Field>

          <Field label={t("market.form.name")} hint={t("market.publish.nameHint")}>
            <Input value={name} onChange={(e) => setName(e.target.value)} placeholder={preview?.entry.name} className="h-10" />
          </Field>
          <Field label={t("market.form.description")}>
            <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={preview?.entry.description || t("market.publish.descriptionPlaceholder")} rows={3} />
          </Field>
          <div className="grid grid-cols-[1fr_auto] gap-3">
            <Field label={t("market.form.tags")} hint={t("market.publish.tagsHint")}>
              <Input value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("market.publish.tagsPlaceholder")} className="h-10" />
            </Field>
            <Field label={t("market.detail.version")}>
              <Input value={version} onChange={(e) => setVersion(e.target.value)} className="h-10 w-20" />
            </Field>
          </div>
          <Field label={t("market.publish.creditAs")} hint={gh?.ok ? t("market.publish.creditHint", { login: gh.login }) : undefined}>
            <Input value={author} onChange={(e) => setAuthor(e.target.value)} placeholder={gh?.login ?? t("market.publish.creditPlaceholder")} className="h-10" />
          </Field>

          {problem && <p className="rounded-md border border-destructive/30 px-3 py-2 text-[13px] text-destructive">{problem}</p>}
          {preview && (
            <p className="text-[13px] text-muted-foreground">
              {withSlot(t("market.publish.addsFile", { path: "\0", size: kb(preview.bytes) }), <code className="text-foreground">{preview.path}</code>)}
            </p>
          )}
          {gh && !gh.ok && (
            <p className="rounded-md border px-3 py-2 text-[13px] text-muted-foreground">
              {t("market.publish.ghMissing", { reason: gh.reason })}
            </p>
          )}
        </div>

        <DialogFooter className="sticky -bottom-[calc(1.25rem+env(safe-area-inset-bottom))] -mx-5 -mb-[calc(1.25rem+env(safe-area-inset-bottom))] gap-2 border-t bg-background/95 px-5 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom))] backdrop-blur sm:-bottom-6 sm:-mx-6 sm:-mb-6 sm:px-6 sm:pb-6">
          <Button variant="ghost" onClick={onClose}>{t("market.action.cancel")}</Button>
          {preview && (
            <Button variant="outline" className="gap-1.5" onClick={saveFile}>
              <Download className="size-4" /> {t("market.publish.saveFile")}
            </Button>
          )}
          {gh && !gh.ok && preview ? (
            <Button className="gap-1.5" asChild>
              <a href={preview.manualUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-4" /> {t("market.publish.addOnGithub")}</a>
            </Button>
          ) : (
            <Button className="gap-1.5" disabled={!preview || sending || !gh?.ok} onClick={send}>
              {sending ? <Loader2 className="size-4 animate-spin" /> : <GitPullRequest className="size-4" />} {t("market.publish.openPr")}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
