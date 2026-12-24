// The market: themes, decks and card types other people shared, from a public GitHub repository.
// Discover is a featured carousel and one shelf per kind; each entry opens its own page (?entry=kind/id).
// Themes can be tried on: the whole app repaints until you keep it or take it off. Publish opens a pull
// request with the user's GitHub CLI.
import "./market-ui.css";
import { Action, ChoiceContent, ChoiceTrigger, Field, SearchField, PageTitle } from "@/components/ui/workspace";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { Blocks, Check, ChevronLeft, ChevronRight, CloudDownload, CloudOff, Download, ExternalLink, Eye, GitPullRequest, GraduationCap, Hourglass, Layers, ListFilter, Loader2, Palette, Puzzle, RefreshCw, SearchX, Upload, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { Field as FormRow, Page } from "@/components/page";
import { fmtFixed, fmtList, fmtNumber, t, useI18n } from "@/lib/i18n";
import { themeStyle, ThemeSwatches } from "@/components/settings-theme-preview";
import { CardPreview } from "@/components/card-preview";
import { download } from "@/components/type-editor/starter";
import { api, ApiError, type CardType, type ComingSoonEntry, type MarketEntry, type MarketFile, type MarketKind, type PublishResult } from "@/lib/api";
import { EtudeImg } from "@/lib/local-url";
import { MarketGallery, mediaForDevice, prefetchFreeGallery, prefetchMediaUrls } from "@/components/market-gallery";
import { About, AGE_CELL, ALL_PLATFORMS, copy, DetailLayout, EntryMenu, HiddenNotice, specRows, withSlot, type InfoCell } from "@/components/market-detail";
import { sameAuthor } from "../../../src/core/util.ts";
import { DEFAULT_MARKET_SORT, isMarketSort, MARKET_SORTS, sortMarket, type MarketSort } from "../../../src/core/market-sort.ts";
import { Reviews, socialCells, useEntryStats, Votes } from "@/components/market-social";
import { useBusyKeys } from "@/lib/use-busy-keys";
import { useMarketStats } from "@/lib/market-social";
import { useHScroll } from "@/lib/hscroll";
import { applyTheme, currentTheme, setPreviewing, type Theme } from "@/lib/theme";
import { navigate, useLocation } from "@/lib/router";
import { announceDataChange } from "@/lib/agent-events";
import { cn } from "@/lib/utils";
import { serverless } from "@/lib/native";
import { LibraryView, PaidDetail, prefetchPaidGallery, RowBones, SellingView, usePaidIndex } from "@/components/market-paid";
import { money, type PaidEntry } from "@/lib/account";
import { canShowPurchases, isIOSApp, isNativeApp } from "@/lib/platform";
import { SoonDetail } from "@/components/market-soon";
import { PhoneDetailSkeleton, PhoneFreeEntryDetail, PhoneMarketBrowse, PhoneMarketState, PhonePaidEntryDetail, PhoneSoonEntryDetail } from "@/components/phone-market";
import { usePhone } from "@/lib/device";
import { track, trackEvent } from "@/lib/telemetry";
import { notifyPluginsChanged } from "@/lib/plugins";
import { isOfficial, OfficialSeal } from "@/components/market-official";
import { TitledCover } from "@/components/market-titled";
import { useRetainedValue } from "@/lib/motion-presence";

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
const FEATURED = ["anatomy-3d", "piano-hero", "kanji-mage", "countries-of-the-world", "chess", "typing-test", "flippy-bit", "periodic-table", "piano", "logic-puzzles", "geometry-puzzles", "etude-showcase", "morse-code-letters"];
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
function firstSentence(d: string, max = 96) {
  let s = (d || "").split(/(?<=[.!?])\s/)[0] ?? "";
  if (s.length > max) s = s.slice(0, max - 3).replace(/\s\S*$/, "") + "…";
  return s;
}
function deckCountSegments(items: number, cards: unknown, hasCustomTypes: boolean): string[] {
  const cardCount = typeof cards === "number" && Number.isFinite(cards) && cards > 0 ? cards : null;
  if (cardCount != null && cardCount !== items) {
    return [
      t("editor.common.itemCount", { count: items, n: fmtNumber(items) }),
      t("market.count.cards", { count: cardCount, n: fmtNumber(cardCount) }),
    ];
  }
  if (hasCustomTypes) {
    return [t("editor.common.itemCount", { count: items, n: fmtNumber(items) })];
  }
  return [t("market.count.cards", { count: items, n: fmtNumber(items) })];
}

function itemMeta(it: AnyItem): string {
  if (isSoon(it)) {
    return it.e.facts.slice(0, 2).map((f) => `${f.value} ${f.label.toLowerCase()}`).join(" · ") || t("market.shelf.comingSoonTitle");
  }
  if (it.paid) {
    const s = it.e.summary as { items?: number; cards?: number; types?: unknown[] } | undefined;
    const n = s?.items ?? 0;
    const by = isOfficial(it.e.author, it.e.soldBy) ? "Etude" : it.e.author;
    return `${deckCountSegments(n, s?.cards, (s?.types?.length ?? 0) > 0).join(" · ")} · ${by}`;
  }
  return metaLine(it.e);
}
function openInstalledEntry(e: MarketEntry) {
  const s = s_(e);
  if (e.kind === "deck") {
    const name = e.installedIds[0] ?? s.decks[0];
    navigate(name ? `/deck?name=${encodeURIComponent(name)}` : "/?library=1");
  } else if (e.kind === "course") navigate(`/course?id=${encodeURIComponent(e.installedIds[0] ?? e.id)}`);
  else if (e.kind === "plugin") navigate("/settings#plugins");
  else if (e.kind === "theme") navigate("/settings#appearance");
  else navigate(`/types/${encodeURIComponent(s.types[0].id)}`);
}
function prefetchItem(it: AnyItem) {
  if (isSoon(it)) {
    const media = it.e.media ?? [];
    if (media.length) {
      prefetchMediaUrls(mediaForDevice(media).filter((i) => !/\.(mp4|webm)$/.test(media[i])).slice(0, 3).map((i) => api.comingSoonUrl(it.e.id, i)), 3);
    }
    return;
  }
  if (it.paid) void prefetchPaidGallery(it.e.id, 3);
  else prefetchFreeGallery(it.e, 3);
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
  const segments = deckCountSegments(Number(s.items ?? 0), s.cards, Array.isArray(s.types) && s.types.length > 0);
  if (p > 1) segments.push(t("market.count.parts", { count: p, n: fmtNumber(p) }));
  if (s.watch) segments.push(t("market.meta.tour"));
  return segments.join(" · ");
}
export function MarketPage() {
  const { t } = useI18n();
  // Usage count (only when the person turned usage stats on).
  useEffect(() => {
    track("market.open");
    trackEvent("market.open", { screen: "market" });
  }, []);
  const phone = usePhone();
  const { params } = useLocation();
  const filter = (params.get("kind") as Filter) || "all";
  const freeOnly = params.get("filter") === "free";
  const sortParam = params.get("sort");
  const sort: MarketSort = isMarketSort(sortParam) ? sortParam : DEFAULT_MARKET_SORT;
  /** The list's address: ?kind=, ?filter=free, and ?sort= when they aren't the defaults. */
  const listUrl = (f: Filter, s: MarketSort, free = freeOnly) => {
    const q = new URLSearchParams();
    if (f !== "all") q.set("kind", f);
    if (free) q.set("filter", "free");
    if (s !== DEFAULT_MARKET_SORT) q.set("sort", s);
    return q.size ? `/market?${q}` : "/market";
  };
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
  const [busyKeys, whileBusy] = useBusyKeys();
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const loadVersion = useRef(0);
  /** Hiding and showing authors: the newest change asked for, and the newest one shown. */
  const authorEdits = useRef({ asked: 0, shown: 0 });

  const load = useCallback(async (refresh = false) => {
    const version = ++loadVersion.current;
    const authorsFrom = authorEdits.current.shown;
    setRefreshing(refresh);
    try {
      const d = await api.market(refresh);
      if (version !== loadVersion.current) return null;
      // An author hidden meanwhile isn't in this answer yet.
      setData((now) => (now && authorEdits.current.shown !== authorsFrom ? { ...d, hiddenAuthors: now.hiddenAuthors } : d));
      setError(null);
      return d;
    } catch (e) {
      if (version === loadVersion.current) setError((e as Error).message);
      return null;
    } finally {
      if (version === loadVersion.current) setRefreshing(false);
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
  // Coming soon decks only where purchases may be shown and not filtered to free-only.
  const soon = useMemo<Soon[]>(() => (canShowPurchases() && !freeOnly ? (data?.comingSoon ?? []).map((e): Soon => ({ paid: false, soon: true, key: `soon/${e.id}`, e: { ...e, author: "Etude", installed: null } })) : []), [data, freeOnly]);
  const openSoon = useMemo(() => (want?.startsWith("soon/") ? soon.find((x) => x.e.id === want.slice(5))?.e ?? null : null), [soon, want]);
  // Keys are the ?entry= value: kind/id, paid/<listing> or soon/<id>.
  const [phoneNavDir, setPhoneNavDir] = useState<"push" | "pop" | null>(null);
  const list = listUrl(filter, sort);
  const open = useCallback((it: AnyItem) => {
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
  const items = useMemo<Item[]>(() => [
    ...(freeOnly ? [] : paid.entries.map((e): Item => ({ paid: true, key: `paid/${e.listing}`, e }))),
    ...(data?.entries ?? []).filter((e) => !isNativeApp() || e.kind !== "plugin").map((e): Item => ({ paid: false, key: `${e.kind}/${e.id}`, e })),
  ].filter((it) => !(data?.hiddenAuthors ?? []).some((a) => sameAuthor(a, it.e.author))), [paid.entries, data, freeOnly]);
  const kindOf = (it: AnyItem): MarketKind => (it.paid ? "deck" : it.e.kind);
  const counts = useMemo(() => {
    const c = { all: 0, theme: 0, deck: 0, type: 0, plugin: 0, course: 0 } as Record<Filter, number>;
    for (const it of [...items, ...soon]) (c.all++, c[kindOf(it)]++);
    return c;
  }, [items, soon]);
  const sorted = useCallback(<T extends AnyItem>(list: T[]) => [...list].sort((a, b) => featRank(a.key, !!a.e.installed, kindOf(a)) - featRank(b.key, !!b.e.installed, kindOf(b))), []);
  // Curated order first, then the chosen sort on top of it (stable, so ties and entries without counts stay curated).
  const ordered = useCallback(
    <T extends AnyItem>(list: T[], by: MarketSort) =>
      sortMarket(sorted(list), by, (it) => ({ name: it.e.name, updated: "updated" in it.e ? it.e.updated : undefined, downloads: stats[it.key]?.downloads, likes: stats[it.key]?.likes })),
    [sorted, stats],
  );
  const shown = useMemo(() => ordered([...items, ...soon].filter((it) => (filter === "all" || kindOf(it) === filter) && matches(it.e, words(query))), sort), [items, soon, filter, query, sort, ordered]);
  const shelves = useMemo(() => {
    const freeDecks: Item[] = [];
    const freeCourses: Item[] = [];
    const paidItems: Item[] = [];
    const freeTypes: Item[] = [];
    const freePlugins: Item[] = [];
    const freeThemes: Item[] = [];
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

  const setTab = (next: Tab) => navigate(next === "browse" ? "/market" : `/market?tab=${next}`, { replace: true });
  const setFilter = (f: Filter) => navigate(listUrl(f, sort), { replace: true });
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

  const filterKinds = useMemo<Filter[]>(() => {
    const base: Filter[] = isNativeApp() ? ["all", "deck", "course", "theme", "type"] : ["all", "deck", "course", "theme", "type", "plugin"];
    return data ? base.filter((k) => k === "all" || counts[k] > 0 || filter === k) : base.filter((k) => k === "all" || k !== "course");
  }, [counts, data, filter]);

  const handleQuickAction = useCallback(async (it: AnyItem) => {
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
      <span><ThemeSwatches theme={s_(trying).theme} /><span className="truncate">{withSlot(copy("market.tryBar.trying", "market.tryBar.tryingOn", { name: "\0" }), <b>{trying.name}</b>)}</span></span>
      <div>
        <button type="button" className="mk-pill is-sm is-primary" onClick={() => void keep()} disabled={keeping} data-keep>{keeping && <Loader2 className="size-3.5 animate-spin" />}{copy("market.tryBar.keepTheme", "market.tryBar.keep")}</button>
        <button type="button" className="mk-pill is-sm is-quiet" onClick={takeOff} data-tryoff>{copy("market.tryBar.revert", "market.tryBar.takeOff")}</button>
      </div>
    </div>
  );

  const act = (it: AnyItem) => void handleQuickAction(it);
  const row = (it: AnyItem) => <Row key={it.key} it={it} busy={busyKeys.has(it.key)} onOpen={() => open(it)} onAct={freeOnly && kindOf(it) === "deck" ? undefined : () => act(it)} />;
  const themeCard = (it: AnyItem) => <ThemeCard key={it.key} it={it} busy={busyKeys.has(it.key)} trying={trying?.id === it.e.id} onOpen={() => open(it)} onAct={() => act(it)} />;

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

// ------------------------------------------------------------------ loading

const bone = (w: number | string, h: number, cls = "") => <i className={cn("mk-sk et-shimmer", cls)} style={{ width: w, height: h }} />;

/** Discover (or one kind's list) before the catalog arrives, in the same places the real thing takes. */
function StoreSkeleton({ filter }: { filter: Filter }) {
  const head = (w: number) => <div className="mk-shelf-head">{bone(w, 20)}{bone(72, 14)}</div>;
  const themes = (n: number) => (
    <div className="mk-theme-grid">
      {Array.from({ length: n }, (_, i) => (
        <div key={i} className="mk-theme-card et-sk-plate">{bone(112, 104, "is-aa")}<div className="mk-sk-lines">{bone("72%", 14)}{bone("50%", 11)}{bone(66, 30)}</div></div>
      ))}
    </div>
  );
  return (
    <div aria-busy="true" data-market-loading>
      {filter === "all" ? (
        <>
          <div className="mk-feat-stage">
            <div className="mk-feat-track is-static">
              <div className="mk-fcard et-sk-plate"><div className="mk-fcard-body is-sk">{bone(104, 11)}{bone("78%", 34)}{bone("92%", 14)}{bone("70%", 14)}<div className="mt-3 flex items-center gap-[18px]">{bone(112, 40)}{bone(56, 14)}</div></div></div>
              <div className="mk-fcard et-sk-plate" />
            </div>
          </div>
          <div className="mk-dots">{bone(22, 7)}{bone(7, 7)}{bone(7, 7)}</div>
          <section className="mk-shelf">{head(72)}<div className="mk-grid"><RowBones n={9} /></div></section>
          <section className="mk-shelf">{head(84)}{themes(3)}</section>
        </>
      ) : (
        <>
          <div className="mk-results-bar">{bone(120, 20)}{bone(132, 34)}</div>
          {filter === "theme" ? themes(9) : <div className="mk-grid"><RowBones n={15} /></div>}
        </>
      )}
    </div>
  );
}

function DetailSkeleton() {
  return (
    <div className="mk-detail" aria-busy="true">
      <div className="mk-backdrop et-sk-plate" />
      <div className="mk-wrap is-detail">
        <div className="mk-detail-bar" />
        <div className="mk-hero-id">
          {bone(88, 88, "mk-ico")}
          <div className="mk-sk-lines">{bone("46%", 28)}{bone("24%", 13)}{bone("58%", 13)}</div>
          <div className="flex gap-2">{bone(118, 42)}{bone(118, 42)}</div>
        </div>
        <div className="mk-facts">{[0, 1, 2, 3, 4].map((i) => <div key={i} className="grid justify-items-center gap-2">{bone(56, 10)}{bone(44, 15)}</div>)}</div>
        <div className="mk-section">{bone(88, 20)}<div className="mk-trio mt-3.5">{[0, 1, 2].map((i) => <div key={i} className="et-sk-plate aspect-[16/10] !rounded-[18px] !border-0" />)}</div></div>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ discover

/** An entry's icon: its cover, a theme's "Aa" in its own colors, or its kind. */
function ItemIcon({ it }: { it: AnyItem }) {
  if (!isSoon(it) && !it.paid && it.e.kind === "theme") {
    return <span className="mk-ico is-aa" style={{ ...themeStyle(s_(it.e).theme), background: "var(--background)", color: "var(--foreground)" }} aria-hidden="true">Aa</span>;
  }
  const Icon = isSoon(it) ? Hourglass : KIND_ICON[it.paid ? "deck" : it.e.kind];
  return <span className="mk-ico" aria-hidden="true">{it.e.cover ? <CoverImage it={it} lazy /> : <Icon />}</span>;
}

/** The entry's cover from wherever its kind of entry keeps it. */
function CoverImage({ it, lazy }: { it: AnyItem; lazy?: boolean }) {
  const loading = lazy ? "lazy" as const : undefined;
  if (it.paid) return <img src={it.e.cover} alt="" loading={loading} draggable={false} />;
  return <EtudeImg src={isSoon(it) ? api.comingSoonUrl(it.e.id, "cover") : api.marketCoverUrl(it.e.kind, it.e.id)} alt="" loading={loading} draggable={false} />;
}

const hasSeal = (it: AnyItem) => isSoon(it) || (it.paid ? isOfficial(it.e.author, it.e.soldBy) : it.e.kind !== "theme" && official(it.e.author));

/** The one word on an entry's button: Get, Open, Update, Try on, or the price. */
function actionLabel(it: Item, trying = false): string {
  if (it.e.installed === "installed") return t("market.action.open");
  if (it.paid) {
    if (it.e.installed === "update") return t("market.action.update");
    if (it.e.owned) return copy("market.action.get", "market.action.getIt");
    return canShowPurchases() ? money(it.e.price, it.e.currency) : t("market.action.details");
  }
  if (it.e.kind === "theme") return trying ? copy("market.tryBar.revert", "market.tryBar.takeOff") : copy("market.action.tryOnShort", "market.action.tryOn");
  return it.e.installed === "update" ? t("market.action.update") : copy("market.action.get", "market.action.getIt");
}

function ActionPill({ it, busy, trying, onAct }: { it: AnyItem; busy: boolean; trying?: boolean; onAct(): void }) {
  useI18n();
  if (isSoon(it)) return <span className="mk-row-soon">{t("market.shelf.comingSoonTitle")}</span>;
  const download = it.paid && it.e.owned && !it.e.installed;
  const label = actionLabel(it, trying);
  return (
    <button type="button" disabled={busy} className="mk-pill is-sm is-tonal" aria-pressed={trying || undefined} aria-label={`${label}, ${it.e.name}`} onClick={(e) => (e.stopPropagation(), onAct())}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : download ? <CloudDownload className="size-4" /> : label}
    </button>
  );
}

/** Opens the entry from anywhere on its card; the name is the button a keyboard reaches. */
const cardProps = (it: AnyItem, onOpen: () => void) => ({ onClick: onOpen, onMouseEnter: () => prefetchItem(it), onFocus: () => prefetchItem(it), "data-entry": it.key });

/** One shelf row: icon, name, a line about it and its action. */
function Row({ it, busy, onOpen, onAct }: { it: AnyItem; busy: boolean; onOpen(): void; /** Without one, the button opens the entry's page. */ onAct?(): void }) {
  const { t } = useI18n();
  const subtitle = isSoon(it) ? it.e.tagline || itemMeta(it) : firstSentence(it.e.description, 72) || itemMeta(it);
  return (
    <article className="mk-row" {...cardProps(it, onOpen)}>
      <ItemIcon it={it} />
      <div className="mk-row-body">
        <h3><button type="button" className="mk-name">{it.e.name}</button>{hasSeal(it) && <OfficialSeal size={13} />}</h3>
        <p>{subtitle}</p>
      </div>
      {onAct ? <ActionPill it={it} busy={busy} onAct={onAct} /> : <span className="mk-pill is-sm is-tonal">{t("market.action.details")}</span>}
    </article>
  );
}

/** A theme: "Aa" on its own page color with its review colors, and Try on. */
function ThemeCard({ it, busy, trying, onOpen, onAct }: { it: AnyItem; busy: boolean; trying: boolean; onOpen(): void; onAct(): void }) {
  useI18n();
  if (isSoon(it) || it.paid) return null;
  const theme: Theme = s_(it.e).theme;
  return (
    <article className={cn("mk-theme-card", trying && "is-trying")} {...cardProps(it, onOpen)}>
      <div className="mk-aa" style={{ ...themeStyle(theme), background: "var(--background)", color: "var(--foreground)" }} aria-hidden="true">
        <span>Aa</span>
        <ThemeSwatches theme={theme} />
      </div>
      <div className="mk-theme-info">
        <h3><button type="button" className="mk-name">{it.e.name}</button></h3>
        <p>{itemMeta(it)}</p>
        <ActionPill it={it} busy={busy} trying={trying} onAct={onAct} />
      </div>
    </article>
  );
}

/** Where each slide rests: the first at the start, the last at the end, the rest centered. */
function slideStops(track: HTMLElement): number[] {
  const max = track.scrollWidth - track.clientWidth;
  const slides = [...track.children] as HTMLElement[];
  const first = slides[0]?.offsetLeft ?? 0;
  return slides.map((el, i) => (i === 0 ? 0 : i === slides.length - 1 ? max : el.offsetLeft - first - (track.clientWidth - el.offsetWidth) / 2));
}

/** The featured carousel: one wide slide with the next peeking in. The art follows the scroll, so the next cover already fills the peek. */
function Featured({ items, busyKeys, onOpen, onAct }: { items: Item[]; busyKeys: ReadonlySet<string>; onOpen(it: Item): void; onAct(it: Item): void }) {
  const { t } = useI18n();
  const track = useRef<HTMLDivElement>(null);
  const userScrolled = useRef(false);
  const [at, setAt] = useState(0);
  const hs = useHScroll(track, { dep: items.length });
  const firstKey = items[0]?.key ?? "";
  const sync = useCallback(() => {
    const el = track.current;
    if (!el?.children.length) return;
    const stops = slideStops(el);
    let p = stops.length - 1;
    for (let i = 1; i < stops.length; i++) {
      if (el.scrollLeft < stops[i]) {
        p = i - 1 + Math.max(0, (el.scrollLeft - stops[i - 1]) / (stops[i] - stops[i - 1]));
        break;
      }
    }
    [...el.children].forEach((slide, i) => {
      const d = i - p;
      (slide as HTMLElement).style.setProperty("--shift", Math.max(0, Math.min(1, d)).toFixed(3));
      (slide as HTMLElement).style.setProperty("--show", Math.max(0, 1 - Math.abs(d) * 1.7).toFixed(3));
    });
    setAt(Math.round(p));
  }, []);
  // Paid entries load after the rest and go first; stay at the start so they lead, unless the reader has moved.
  useLayoutEffect(() => {
    const el = track.current;
    if (!el) return;
    if (!userScrolled.current) el.scrollLeft = 0;
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, [firstKey, items.length, sync]);
  const frame = useRef(0);
  const onScroll = useCallback(() => {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0;
      sync();
    });
  }, [sync]);
  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    frame.current = 0;
  }, []);
  if (!items.length) return null;
  const moved = () => { userScrolled.current = true; };
  const go = (i: number) => {
    const el = track.current;
    if (!el) return;
    moved();
    const smooth = !matchMedia("(prefers-reduced-motion: reduce)").matches;
    el.scrollTo({ left: slideStops(el)[Math.max(0, Math.min(items.length - 1, i))], behavior: smooth ? "smooth" : "instant" });
  };
  return (
    <section className="mk-feat" aria-label={t("market.featured.title")} data-featured>
      <div className="mk-feat-stage">
        <div
          className="mk-feat-track"
          ref={track}
          {...hs.rowProps}
          onPointerDown={moved}
          onWheel={moved}
          onScroll={onScroll}
          // Before the shared row handler, which pages by left edges; these slides rest centered.
          onKeyDownCapture={(e) => {
            if (e.target !== e.currentTarget || (e.key !== "ArrowRight" && e.key !== "ArrowLeft")) return;
            e.preventDefault();
            e.stopPropagation();
            go(at + (e.key === "ArrowRight" ? 1 : -1));
          }}
          aria-label={t("market.featured.rowAria")}
          data-featured-row
        >
          {items.map((it, i) => {
            const e = it.e;
            const buying = it.paid && canShowPurchases() && !it.e.owned && !it.e.installed;
            const kicker = it.paid ? (canShowPurchases() && !it.e.owned ? t("market.hero.newPaidDeck") : t("market.tab.yours")) : t(HERO_FEATURED_KEY[it.e.kind]);
            const label = actionLabel(it);
            const cta = buying ? t("market.paid.buyWithPrice", { price: label }) : !it.paid && !it.e.installed && it.e.kind !== "theme" ? `${label} · ${t("market.state.free")}` : label;
            const by = hasSeal(it) ? "Etude" : e.author;
            const meta = itemMeta(it);
            return (
              <article
                key={it.key}
                className="mk-fcard"
                onClick={() => (i === at ? onOpen(it) : go(i))}
                onMouseEnter={() => prefetchItem(it)}
                onFocus={() => prefetchItem(it)}
                data-market-hero={it.key}
              >
                <div className="mk-fcard-art" aria-hidden="true"><CoverImage it={it} /></div>
                <div className="mk-fcard-body" inert={i !== at}>
                  <span className="mk-fcard-eyebrow">{kicker}</span>
                  <h2>{e.name}{hasSeal(it) && <OfficialSeal size={17} />}</h2>
                  <p>{firstSentence(e.description, 190) || e.name}</p>
                  <span className="mk-fcard-meta">{it.paid ? meta : `${meta} · ${by}`}</span>
                  <div className="mk-fcard-actions">
                    <button type="button" className="mk-fcta" disabled={busyKeys.has(it.key)} onClick={(ev) => (ev.stopPropagation(), onAct(it))}>
                      {busyKeys.has(it.key) && <Loader2 className="size-4 animate-spin" />}{cta}
                    </button>
                    <button type="button" className="mk-ftext" onClick={(ev) => (ev.stopPropagation(), onOpen(it))}>{t("market.action.details")}</button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
        {items.length > 1 && (
          <>
            <button type="button" className="mk-orb is-glass is-prev" disabled={at === 0} aria-label={t("shell.hscroll.previousAria", { label: t("market.featured.arrowLabel") })} onClick={() => go(at - 1)}><ChevronLeft className="size-[18px]" /></button>
            <button type="button" className="mk-orb is-glass is-next" disabled={at === items.length - 1} aria-label={t("shell.hscroll.nextAria", { label: t("market.featured.arrowLabel") })} onClick={() => go(at + 1)}><ChevronRight className="size-[18px]" /></button>
          </>
        )}
      </div>
      {items.length > 1 && (
        <div className="mk-dots" role="group" aria-label={t("market.featured.title")}>
          {items.map((it, i) => <button key={it.key} type="button" className="mk-dot" aria-label={it.e.name} aria-pressed={i === at} onClick={() => go(i)} />)}
        </div>
      )}
    </section>
  );
}

/** A shelf: up to `rows` lines of three, filled column by column and paged sideways. */
function Shelf({ title, items, rows, card, onAll, ...rest }: {
  title: string;
  items: AnyItem[];
  rows: number;
  card(it: AnyItem): React.ReactNode;
  onAll?(): void;
  "data-decks-grid"?: boolean;
  "data-paid-section"?: boolean;
  "data-soon-section"?: boolean;
}) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const hs = useHScroll(row, { page: "view", dep: items.length });
  if (!items.length) return null;
  const canScroll = !hs.edge.start || !hs.edge.end;
  return (
    <section className="mk-shelf" {...rest}>
      <div className="mk-shelf-head">
        <h2>{title}</h2>
        <div className="mk-shelf-nav">
          {canScroll && (
            <>
              <button type="button" className="mk-orb" disabled={hs.edge.start} aria-label={t("shell.hscroll.previousAria", { label: title })} onClick={() => hs.page(-1)}><ChevronLeft className="size-4" /></button>
              <button type="button" className="mk-orb" disabled={hs.edge.end} aria-label={t("shell.hscroll.nextAria", { label: title })} onClick={() => hs.page(1)}><ChevronRight className="size-4" /></button>
            </>
          )}
          {onAll && <button type="button" className="mk-pill is-quiet is-sm mk-see-all" aria-label={`${t("market.action.seeAll")}, ${title}`} onClick={onAll}>{t("market.action.seeAll")}<ChevronRight className="size-3.5" /></button>}
        </div>
      </div>
      {/* Three or fewer spread across one line instead of stacking in the first column. */}
      <div className="mk-scroller" style={{ "--rows": Math.min(rows, Math.ceil(items.length / 3)) } as React.CSSProperties} ref={row} {...hs.rowProps} aria-label={t("market.shelf.rowAria", { title })}>
        {items.map(card)}
      </div>
    </section>
  );
}

/** What stands in for previews when an entry has none: its cover with its name, or its first sample cards. */
function EntryCover({ entry }: { entry: MarketEntry }) {
  useI18n();
  if (entry.cover) return <TitledCover src={api.marketCoverUrl(entry.kind, entry.id)} eyebrow={kindLabel(entry.kind)} name={entry.name} official={official(entry.author)} />;
  const samples: string[] = s_(entry).samples ?? [];
  return (
    <div className="flex size-full flex-col justify-center gap-2 p-5">
      {(samples.length ? samples : [entry.name]).slice(0, 3).map((line, i) => (
        <div key={i} className="truncate rounded-[12px] bg-[var(--et-matte)] px-4 py-2.5 text-[14.5px] font-semibold">{line}</div>
      ))}
    </div>
  );
}

const RATING_KEYS = [["again", "settings.appearance.preview.ratingAgain"], ["hard", "settings.appearance.preview.ratingHard"], ["good", "settings.appearance.preview.ratingGood"], ["easy", "settings.appearance.preview.ratingEasy"]] as const;

/** A theme drawn three ways in its own colors: the app, its type and its review colors. */
function themePreviews(entry: MarketEntry): React.ReactNode[] {
  const style = themeStyle(s_(entry).theme);
  return [
    <div className="mk-tm" style={style} aria-hidden="true">
      <div className="mk-tm-app">
        <div className="mk-tm-rail"><b /><i className="is-on" /><i /><i /></div>
        <div className="mk-tm-stage">
          <div className="mk-tm-card"><span>Aa</span><i /><i className="is-short" /></div>
          <div className="mk-tm-ratings">{RATING_KEYS.map(([k]) => <span key={k} style={{ background: `var(--${k})` }} />)}</div>
        </div>
      </div>
    </div>,
    <div className="mk-tm" style={style}><div className="mk-tm-type"><span>Aa</span><p>{firstSentence(entry.description, 80) || entry.name}</p></div></div>,
    <div className="mk-tm" style={style}>
      <div className="mk-tm-palette">{RATING_KEYS.map(([k, label]) => <div key={k}><span style={{ background: `var(--${k})` }} />{t(label)}</div>)}</div>
    </div>,
  ];
}

// ------------------------------------------------------------------ yours

function Yours({ data, error, onRetry, showBought, onOpen, onChanged, onThemes }: { data: { selectedTheme: string; entries: MarketEntry[] } | null; error: string | null; onRetry(): void; showBought: boolean; onOpen(e: MarketEntry): void; onChanged(): void; onThemes(): void }) {
  const { t } = useI18n();
  const [busy, setBusy] = useState<string | null>(null);
  if (!data) {
    return (
      <div data-yours>
        {showBought && <LibraryView />}
        {error ? (
          <section className="mk-empty is-compact">
            <h2>{t("market.error.offlineTitle")}</h2>
            <p role="alert">{t("market.error.offlineBody", { error })}</p>
            <button type="button" className="mk-pill is-primary" onClick={onRetry}>{t("market.action.retry")}</button>
          </section>
        ) : (
          <section className="mk-shelf" aria-busy="true"><div className="mk-shelf-head">{bone(180, 20)}</div><div className="mk-list"><RowBones n={5} /></div></section>
        )}
      </div>
    );
  }
  const inst = [...data.entries.filter((e) => e.installed && e.kind !== "theme")].sort((a, b) => featRank(a.id, false, a.kind) - featRank(b.id, false, b.kind));
  const themes = data.entries.filter((e) => e.installed && e.kind === "theme");
  const ups = inst.filter((e) => e.installed === "update");
  const install = async (list: MarketEntry[], key: string, use = false) => {
    setBusy(key);
    try {
      for (const e of list) {
        const r = await api.marketInstall(e.id, e.kind, { use });
        if (e.kind === "plugin") notifyPluginsChanged();
        if (e.kind === "deck") announceDataChange();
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
    if (e.kind === "deck") navigate(`/deck?name=${encodeURIComponent(e.installedIds[0] ?? s.decks[0])}`);
    else if (e.kind === "course") navigate(`/course?id=${encodeURIComponent(e.installedIds[0] ?? e.id)}`);
    else if (e.kind === "plugin") navigate("/settings#plugins");
    else navigate(`/types/${encodeURIComponent(s.types[0].id)}`);
  };
  const rowOf = (e: MarketEntry, sub: React.ReactNode, action: React.ReactNode) => {
    const it: Item = { paid: false, key: `${e.kind}/${e.id}`, e };
    return (
      <article key={it.key} className="mk-row" {...cardProps(it, () => onOpen(e))}>
        <ItemIcon it={it} />
        <div className="mk-row-body">
          <h3><button type="button" className="mk-name">{e.name}</button>{hasSeal(it) && <OfficialSeal size={13} />}</h3>
          <p>{sub}{e.installed === "update" && <em> · {t("market.yours.newVersion")}</em>}</p>
        </div>
        <div className="mk-row-acts" onClick={(x) => x.stopPropagation()}>{action}</div>
      </article>
    );
  };
  const spinner = <Loader2 className="size-3.5 animate-spin" />;
  return (
    <div data-yours>
      {showBought && <LibraryView />}
      <section className={cn("mk-shelf", !showBought && "is-first")}>
        <div className="mk-shelf-head">
          <h2>{t("market.yours.installedHeading")}{inst.length > 0 && <i>{fmtNumber(inst.length)}</i>}</h2>
          {ups.length > 0 && (
            <button type="button" className="mk-pill is-sm is-primary" disabled={!!busy} title={t("market.yours.updatesSummary", { names: fmtList(ups.map((e) => e.name)) })} onClick={() => void install(ups, "all")} data-updates>
              {busy === "all" && spinner}{t("market.yours.updateAll")} ({fmtNumber(ups.length)})
            </button>
          )}
        </div>
        <div className="mk-list">
          {inst.length === 0 && <div className="mk-list-note">{isNativeApp() ? t("market.yours.emptyNative") : t("market.yours.emptyWeb")}</div>}
          {inst.map((e) => rowOf(e, `${metaLine(e)} · v${e.version}`, e.installed === "update" ? (
            <button type="button" className="mk-pill is-sm is-primary" disabled={!!busy} onClick={() => void install([e], e.id)}>{busy === e.id ? spinner : t("market.action.update")}</button>
          ) : (
            <button type="button" className="mk-pill is-sm is-tonal" onClick={() => goTo(e)}>{t("market.action.open")}</button>
          )))}
        </div>
      </section>
      <section className="mk-shelf">
        <div className="mk-shelf-head">
          <h2>{t("market.filter.themes")}{themes.length > 0 && <i>{fmtNumber(themes.length)}</i>}</h2>
          <button type="button" className="mk-pill is-quiet is-sm mk-see-all" onClick={onThemes}>{t("market.yours.browseThemes")}<ChevronRight className="size-3.5" /></button>
        </div>
        <div className="mk-list">
          {themes.length === 0 && <div className="mk-list-note">{t("market.yours.noThemes", { name: currentTheme().name })}</div>}
          {themes.map((e) => {
            const inUse = e.installedIds[0] === data.selectedTheme;
            return rowOf(e, metaLine(e), <button type="button" className="mk-pill is-sm is-tonal" disabled={inUse || !!busy} onClick={() => void install([e], e.id, true)}>{busy === e.id ? spinner : inUse ? t("market.state.inUse") : t("market.action.use")}</button>);
          })}
        </div>
      </section>
    </div>
  );
}

// ------------------------------------------------------------------ detail

function installDescription(kind: MarketKind, report: Awaited<ReturnType<typeof api.marketInstall>>["report"], use: boolean) {
  if (kind === "theme") return use ? t("market.toast.themeOnNow") : t("market.toast.themePickSettings");
  if (kind === "course") return t("market.toast.courseInLibrary");
  if (kind === "plugin") return report.pausedForPermissions ? t("market.toast.pluginPaused") : t("market.toast.pluginManage");
  const { created, updated } = report.items;
  const typesCreated = report.types.created;
  const base = typesCreated
    ? t("market.toast.itemsAndTypesReport", { count: updated, created: fmtNumber(created), updated: fmtNumber(updated), types: t("market.count.cardTypes", { count: typesCreated, n: fmtNumber(typesCreated) }) })
    : t("market.toast.itemsReport", { count: updated, created: fmtNumber(created), updated: fmtNumber(updated) });
  const cardsCreated = typeof report.cardsCreated === "number" && Number.isFinite(report.cardsCreated) ? report.cardsCreated : 0;
  if (cardsCreated > 0 && cardsCreated !== created) {
    const cardsLabel = t("market.count.cards", { count: cardsCreated, n: fmtNumber(cardsCreated) });
    return `${base.replace(/\.$/, "")} (${cardsLabel}).`;
  }
  return base;
}

function EntryDetail({ entry, all, repo, inUse, trying, signedIn, menu, notice, onTry, onKeep, onBack, onOpen, onInstalled }: { entry: MarketEntry; all: MarketEntry[]; repo: string; inUse: boolean; trying: boolean; signedIn: boolean; menu: React.ReactNode; notice: React.ReactNode; onTry(): void; onKeep(): void; onBack(): void; onOpen(e: MarketEntry): void; onInstalled(): void }) {
  const { t } = useI18n();
  const [file, setFile] = useState<MarketFile | null>(null);
  const [busy, setBusy] = useState<null | "install" | "use">(null);
  const [installError, setInstallError] = useState<string | null>(null);
  const { params } = useLocation();
  const starter = entry.kind === "deck" && params.get("filter") === "free";
  const actionsRef = useRef<HTMLDivElement>(null);
  const s = s_(entry);
  const sKey = `${entry.kind}/${entry.id}`;
  const [stats, setStats] = useEntryStats(sKey);

  useEffect(() => {
    if (entry.kind === "type") api.marketEntry(entry.kind, entry.id).then(setFile).catch((e) => toast.error(t("market.detail.loadTypeFailed"), { description: (e as Error).message }));
  }, [entry.kind, entry.id, t]);

  const install = async (use = false) => {
    if (busy) return;
    const from = location.href;
    setBusy(use ? "use" : "install");
    try {
      const r = await api.marketInstall(entry.id, entry.kind, { use });
      if (entry.kind === "theme" && use) {
        const themesRes = await api.themes();
        const sel = themesRes.themes.find((x) => x.id === r.ids[0]);
        if (sel) applyTheme(sel);
      }
      if (entry.kind === "plugin") notifyPluginsChanged();
      toast.success(r.result === "unchanged" ? t(ALREADY_LATEST_KEY[entry.kind]) : r.result === "updated" ? t("market.toast.updatedEntry", { name: entry.name }) : t("market.toast.installedEntry", { name: entry.name }), {
        description: installDescription(entry.kind, r.report, use),
      });
      setInstallError(null);
      if (entry.kind === "deck") announceDataChange();
      // Respect a Back while downloading. Deck Overview decides whether to offer Study or Watch.
      if (starter && location.href === from && actionsRef.current?.isConnected) {
        openInstalledEntry({ ...entry, installedIds: r.ids });
      } else {
        onInstalled();
      }
    } catch (e) {
      if (starter) setInstallError((e as Error).message || t("market.error.requestFailed"));
      else toast.error(t("market.toast.installFailed"), { description: (e as Error).message });
    } finally {
      setBusy(null);
    }
  };

  const goTo = () => openInstalledEntry(entry);

  const spin = <Loader2 className="size-4 animate-spin" />;
  let actions: React.ReactNode;
  if (starter && installError) {
    actions = (
      <>
        <p role="alert" className="basis-full text-sm text-danger [overflow-wrap:anywhere]">{t("market.toast.installFailed")} {installError}</p>
        <Action disabled={!!busy} onClick={() => install(false)}>{busy && spin}{t("market.action.retry")}</Action>
        <Action variant="ghost" onClick={onBack}>{t("market.action.back")}</Action>
      </>
    );
  } else if (entry.kind === "theme") {
    actions = (
      <>
        {inUse ? (
          <Button className="mk-big gap-1.5" disabled><Check className="size-4" />{t("market.state.inUse")}</Button>
        ) : trying ? (
          <Button className="mk-big" onClick={onKeep} data-keep-detail>{copy("market.tryBar.keepTheme", "market.tryBar.keep")}</Button>
        ) : (
          <Button className="mk-big" onClick={onTry} data-try-on={entry.id}>{copy("market.action.tryOnShort", "market.action.tryOn")}</Button>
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
        {busy ? spin : <Download className="size-4" />}{starter ? t("market.action.install") : copy("market.action.get", "market.action.getIt")}
      </Button>
    );
  }

  const p = parts(entry.kind === "deck" ? s.decks : []);
  const types: { id: string; name: string }[] = entry.kind === "deck" ? s.types : [];
  // The numbers row, App Store style: what people think first, then what you get, then the file facts.
  const info: InfoCell[] = [...socialCells(stats), AGE_CELL];
  // Parts and card types have their own sections below; keep item vs card counts explicit when multi-face types apply.
  if (entry.kind === "deck") {
    const itemsCount = Number(s.items);
    const cardsCount = typeof s.cards === "number" && Number.isFinite(s.cards) && s.cards > 0 ? s.cards : null;
    if (cardsCount != null && cardsCount !== itemsCount) {
      info.push({ label: t("market.detail.included"), value: t("editor.common.itemCount", { count: itemsCount, n: fmtNumber(itemsCount) }) });
      info.push({ label: t("market.detail.cardsLabel", { count: cardsCount }), value: fmtNumber(cardsCount) });
    } else if (types.length > 0) {
      info.push({ label: t("market.detail.included"), value: t("editor.common.itemCount", { count: itemsCount, n: fmtNumber(itemsCount) }) });
    } else {
      info.push({ label: t("market.detail.cardsLabel", { count: itemsCount }), value: fmtNumber(itemsCount) });
    }
  }
  if (entry.kind === "course" && Number(s.course?.lessons ?? 0) > 0) info.push({ label: t("market.detail.lessonsLabel", { count: Number(s.course.lessons) }), value: fmtNumber(Number(s.course.lessons)) });
  if (entry.kind === "type") info.push({ label: t("market.detail.checks"), value: (s.types as any[]).map((ty) => graderWord(ty.grader)).join(", ") });
  if (entry.kind === "theme") info.push({ label: t("market.detail.look"), value: s.theme.scheme === "light" ? t("market.detail.schemeLight") : t("market.detail.schemeDark") });
  const item: Item = { paid: false, key: sKey, e: entry };
  const source = `https://github.com/${repo}/blob/main/${entry.path}`;
  const platforms: string = entry.kind === "plugin" ? fmtList((s.plugin?.platforms ?? []).map((x: string) => x.charAt(0).toUpperCase() + x.slice(1))) : ALL_PLATFORMS;
  const contents: string[] = entry.kind === "course" ? (s.course?.units?.length ? s.course.units : s.course?.lessonTitles ?? []) : p;

  return (
    <DetailLayout
      onBack={onBack}
      menu={menu}
      notice={notice}
      backdrop={entry.cover ? <CoverImage it={item} /> : null}
      tint={entry.kind === "theme" ? s.theme.vars["--highlight"] ?? s.theme.vars["--primary"] : undefined}
      icon={<ItemIcon it={item} />}
      head={
        <>
          <h1>{entry.name}{hasSeal(item) && <OfficialSeal size={18} />}</h1>
          <div className="mk-byline">
            <span>{withSlot(t("market.detail.by", { author: "\0" }), <b>{official(entry.author) ? "Etude" : entry.author}</b>)}</span>
            <span>{kindLabel(entry.kind)}</span>
            {entry.installed && <b>{t(entry.installed === "update" ? "market.state.update" : "market.state.installed")}</b>}
          </div>
          {entry.description && <p className="mk-tagline">{firstSentence(entry.description, 110)}</p>}
        </>
      }
      actions={
        <>
          <Votes k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
          <div className="mk-hero-cta">
            <div ref={actionsRef} className="mk-actions">{actions}</div>
            {!entry.installed && !installError && <small>{t("market.state.free")}</small>}
          </div>
        </>
      }
      note={entry.kind === "theme" && (
        <>
          {t("market.detail.themeTryNote")}{" "}
          {!entry.installed && <button type="button" className="mk-link" disabled={!!busy} onClick={() => install(false)}>{t("market.detail.installThemeQuiet")}</button>}
        </>
      )}
      info={info}
      gallery={<MarketGallery entry={entry} cover={<EntryCover entry={entry} />} lead={entry.kind === "theme" ? themePreviews(entry) : undefined} />}
      specs={specRows({
        creator: official(entry.author) ? "Etude" : entry.author,
        version: entry.version,
        updated: entry.updated,
        category: kindLabel(entry.kind),
        size: kb(entry.bytes),
        platforms,
        // The catalog doesn't carry a license field; each entry's own files are where its author states one.
        license: <a className="mk-link" href={source} target="_blank" rel="noreferrer">{copy("market.detail.licenseInFiles", "market.detail.seeFilesOnGithub")}</a>,
      })}
      footer={
        <>
          <a className="mk-link" href={source} target="_blank" rel="noreferrer"><ExternalLink className="size-3.5" />{t("market.detail.seeFilesOnGithub")}</a>
          {entry.tags.length > 0 && <span>{entry.tags.slice(0, 6).map((tag) => `#${tag}`).join(" ")}</span>}
        </>
      }
    >
      <About title={t(ABOUT_KIND_KEY[entry.kind])} text={entry.description || t("market.detail.noDescription")} parts={contents} />
      {types.length > 0 && (
        <section className="mk-section">
          <h2>{t("market.detail.comesWithTypes", { count: types.length, n: fmtNumber(types.length) })}</h2>
          <div className="mk-parts">
            {types.map((ty) => {
              const m = all.find((x) => x.kind === "type" && (x.summary as any).types?.[0]?.id === ty.id);
              return m ? <button key={ty.id} type="button" onClick={() => onOpen(m)}>{ty.name}<ChevronRight className="size-3.5" /></button> : <span key={ty.id}>{ty.name}</span>;
            })}
          </div>
        </section>
      )}
      {entry.kind === "plugin" && (s.plugin?.permissions?.length ?? 0) > 0 && (
        <section className="mk-section">
          <h2>{t("market.detail.permissions")}</h2>
          <div className="mk-parts">{(s.plugin.permissions as string[]).map((perm: string) => <span key={perm}>{perm}</span>)}</div>
        </section>
      )}
      {entry.kind === "type" && (
        <section className="mk-section">
          <h2>{t("market.action.tryIt")}</h2>
          <TypePreview file={file} />
        </section>
      )}
      <Reviews k={sKey} stats={stats} setStats={setStats} signedIn={signedIn} />
    </DetailLayout>
  );
}

/** Loads a card type's full file on demand for the phone detail page's interactive demo. */
function PhoneTypePreviewLoader({ entry }: { entry: MarketEntry }) {
  const [file, setFile] = useState<MarketFile | null>(null);
  useEffect(() => {
    let live = true;
    api
      .marketEntry(entry.kind, entry.id)
      .then((f) => live && setFile(f))
      .catch((e) => toast.error(t("market.detail.loadTypeFailed"), { description: (e as Error).message }));
    return () => {
      live = false;
    };
  }, [entry.kind, entry.id]);
  return <TypePreview file={file} />;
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
  if (err) return <div className="mk-callout text-destructive" role="alert">{err}</div>;
  if (!def || !html) return <div className="et-shimmer h-72 rounded-[18px]" />;
  return (
    <div data-type-preview>
      <div className="mb-2 flex items-center gap-1.5 text-xs text-muted-foreground"><Eye className="size-3.5" /> {t("market.detail.typePreviewNote")}</div>
      <CardPreview html={html} version={`market:${def.id}`} load={load} faces={def.faces} generated={!!def.prepare} grade={def.grader.kind === "script" || def.grader.kind === "hybrid" ? grade : undefined} />
    </div>
  );
}

// ------------------------------------------------------------------ publish

function PublishDialog({ open, repo, onClose }: { open: boolean; repo: string; onClose(): void }) {
  const { t } = useI18n();
  const shownRepo = useRetainedValue(repo || null) ?? repo;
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
    if (!open) return;
    setKind("deck");
    setOptions(null);
    setRef("");
    setName("");
    setDescription("");
    setTags("");
    setVersion("1");
    setAuthor("");
    setGh(null);
    setPreview(null);
    setProblem(null);
    setSending(false);
    setDone(null);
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
  }, [open, t]);

  useEffect(() => {
    setRef("");
    setPreview(null);
    setProblem(null);
  }, [kind]);

  const input = () => ({ kind, ref, name: name || undefined, description: description || undefined, author: author || undefined, version: version || undefined, tags: tags.split(/[,\s]+/).filter(Boolean) });

  // Check the submission as it's filled in, so problems show before anything is sent.
  useEffect(() => {
    if (!open || !ref) return;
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
  }, [open, kind, ref, name, description, tags, version, author]);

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

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onClose()}>
      {done ? (
        <DialogContent className="mk-dialog sm:max-w-md">
          <DialogHeader>
            <DialogTitle>{t("market.publish.doneTitle")}</DialogTitle>
            <DialogDescription>
              {done.fork
                ? t("market.publish.doneDescFork", { name: done.entry.name, fork: done.fork })
                : t("market.publish.doneDesc", { name: done.entry.name })}
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Action variant="outline" onClick={onClose}>{t("market.action.close")}</Action>
            <Button className="gap-1.5" asChild>
              <a href={done.url} target="_blank" rel="noreferrer"><GitPullRequest className="size-4" /> {t("market.publish.seePr", { number: done.number })}</a>
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : (
        <DialogContent className="mk-dialog max-h-[92dvh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>{t("market.publish.title")}</DialogTitle>
            <DialogDescription>
              {withSlot(t("market.publish.desc", { repo: "\0" }), <span className="text-foreground">{shownRepo}</span>)}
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

            <FormRow label={kindLabel(kind)} hint={list.length === 0 && options ? (kind === "theme" ? t("market.publish.emptyTheme") : kind === "course" ? t("market.publish.emptyCourse") : kind === "type" ? t("market.publish.emptyType") : t("market.publish.emptyDeck")) : undefined}>
              <Select value={ref} onValueChange={setRef} disabled={!list.length}>
                <ChoiceTrigger className="w-full"><SelectValue placeholder={options ? t("market.publish.chooseOne") : t("market.publish.loading")} /></ChoiceTrigger>
                <ChoiceContent>
                  {list.map((o) => <SelectItem key={o.value} value={o.value}><span className="whitespace-pre">{o.label}</span></SelectItem>)}
                </ChoiceContent>
              </Select>
            </FormRow>

            <FormRow label={t("market.form.name")} hint={t("market.publish.nameHint")}>
              <Field value={name} onChange={(e) => setName(e.target.value)} placeholder={preview?.entry.name} />
            </FormRow>
            <FormRow label={t("market.form.description")}>
              <Textarea value={description} onChange={(e) => setDescription(e.target.value)} placeholder={preview?.entry.description || t("market.publish.descriptionPlaceholder")} rows={3} />
            </FormRow>
            <div className="grid grid-cols-[1fr_auto] gap-3">
              <FormRow label={t("market.form.tags")} hint={t("market.publish.tagsHint")}>
                <Field value={tags} onChange={(e) => setTags(e.target.value)} placeholder={t("market.publish.tagsPlaceholder")} />
              </FormRow>
              <FormRow label={t("market.detail.version")}>
                <Field value={version} onChange={(e) => setVersion(e.target.value)} className="w-20" />
              </FormRow>
            </div>
            <FormRow label={t("market.publish.creditAs")} hint={gh?.ok ? t("market.publish.creditHint", { login: gh.login }) : undefined}>
              <Field value={author} onChange={(e) => setAuthor(e.target.value)} placeholder={gh?.login ?? t("market.publish.creditPlaceholder")} />
            </FormRow>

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
            <Action variant="ghost" onClick={onClose}>{t("market.action.cancel")}</Action>
            {preview && (
              <Action variant="outline" onClick={saveFile}>
                <Download className="size-4" /> {t("market.publish.saveFile")}
              </Action>
            )}
            {gh && !gh.ok && preview ? (
              <Button className="gap-1.5" asChild>
                <a href={preview.manualUrl} target="_blank" rel="noreferrer"><ExternalLink className="size-4" /> {t("market.publish.addOnGithub")}</a>
              </Button>
            ) : (
              <Action disabled={!preview || sending || !gh?.ok} onClick={send}>
                {sending ? <Loader2 className="size-4 animate-spin" /> : <GitPullRequest className="size-4" />} {t("market.publish.openPr")}
              </Action>
            )}
          </DialogFooter>
        </DialogContent>
      )}
    </Dialog>
  );
}
