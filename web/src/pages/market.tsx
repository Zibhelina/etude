// The market: themes, decks and card types other people shared, from a public GitHub repository.
// Discover is a featured entry and one shelf per kind; each entry opens its own page (?entry=kind/id).
// Themes can be tried on: the whole app repaints until you keep it or take it off. Publish opens a pull
// request with the user's GitHub CLI.
import { Action, ChoiceContent, ChoiceTrigger, Field, SearchField, PageTitle } from "@/components/ui/workspace";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownUp, Blocks, Check, ChevronLeft, ChevronRight, CloudDownload, Download, ExternalLink, Eye, GitPullRequest, GraduationCap, Hourglass, Layers, Loader2, Palette, Puzzle, RefreshCw, Upload, X, SearchX } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { ToggleGroup, ToggleGroupItem } from "@/components/ui/toggle-group";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Select, SelectItem, SelectValue } from "@/components/ui/select";
import { Field as FormRow, Page } from "@/components/page";
import { fmtFixed, fmtList, fmtNumber, t, useI18n } from "@/lib/i18n";
import { ThemeMiniature, ThemeSwatches } from "@/components/settings-theme-preview";
import { CardPreview } from "@/components/card-preview";
import { download } from "@/components/type-editor/starter";
import { api, ApiError, type CardType, type ComingSoonEntry, type MarketEntry, type MarketFile, type MarketKind, type PublishResult } from "@/lib/api";
import { EtudeImg } from "@/lib/local-url";
import { MarketGallery, mediaForDevice, prefetchFreeGallery, prefetchMediaUrls } from "@/components/market-gallery";
import { AGE_CELL, DetailLayout, EntryMenu, HiddenNotice, niceDate, paragraphs, withSlot, type InfoCell } from "@/components/market-detail";
import { sameAuthor } from "../../../src/core/util.ts";
import { DEFAULT_MARKET_SORT, isMarketSort, MARKET_SORTS, sortMarket, type MarketSort } from "../../../src/core/market-sort.ts";
import { Comments, socialCells, useEntryStats, Votes } from "@/components/market-social";
import { useMarketStats } from "@/lib/market-social";
import { HArrows, nearestIndex, useHScroll } from "@/lib/hscroll";
import { applyTheme, currentTheme, setPreviewing, type Theme } from "@/lib/theme";
import { navigate, useLocation } from "@/lib/router";
import { announceDataChange } from "@/lib/agent-events";
import { cn } from "@/lib/utils";
import { serverless } from "@/lib/native";
import { LibraryView, PaidDetail, prefetchPaidGallery, SellingView, usePaidIndex } from "@/components/market-paid";
import { money, type PaidEntry } from "@/lib/account";
import { canShowPurchases, isIOSApp, isNativeApp } from "@/lib/platform";
import { SoonDetail } from "@/components/market-soon";
import { PhoneGlassButton, PhoneMenuButton } from "@/components/phone-shell";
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
function By({ author }: { author: string }) {
  return official(author) ? <span className="inline-flex items-center gap-1.5 whitespace-nowrap"><OfficialSeal size={18} />Etude</span> : <span className="whitespace-nowrap">{author}</span>;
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
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const loadVersion = useRef(0);

  const load = useCallback(async (refresh = false) => {
    const version = ++loadVersion.current;
    setRefreshing(refresh);
    try {
      const d = await api.market(refresh);
      if (version !== loadVersion.current) return null;
      setData(d);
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
  const tabLabel: Record<Tab, string> = { browse: t("market.tab.discover"), library: t("market.tab.yours"), selling: t("market.tab.selling") };
  const yoursCount = useMemo(
    () => (data?.entries ?? []).filter((e) => e.installed && e.kind !== "theme").length + paid.entries.filter((e) => e.owned).length,
    [data?.entries, paid.entries],
  );
  const detail = !!want && (openFree || openPaid || openSoon);

  // Warm the lead featured entry's showcase gallery right after Browse loads so opening it is instant.
  const leadFeatured = featured[0];
  useEffect(() => {
    if (!leadFeatured || detail) return;
    const id = setTimeout(() => prefetchItem(leadFeatured), 200);
    return () => clearTimeout(id);
  }, [leadFeatured?.key, detail]);

  const filterKinds = useMemo<Filter[]>(() => {
    const base: Filter[] = isNativeApp() ? ["all", "deck", "course", "type", "theme"] : ["all", "deck", "course", "plugin", "type", "theme"];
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
      else tryOn(f);
      return;
    }
    if (f.installed === "installed") return void openInstalledEntry(f);
    setBusyKey(it.key);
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
    } finally {
      setBusyKey(null);
    }
  }, [load, reloadStats, t, open]);

  // "/" searches; Esc takes a theme off, then leaves an entry's page.
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing || e.keyCode === 229 || e.altKey) return;
      if (rootRef.current?.closest("[inert], .notes-split.is-multi .note-pane:not(.is-focus)")) return;
      const el = e.target instanceof Element ? e.target : document.activeElement;
      const typing = !!el?.closest("input, textarea, select, [contenteditable], [role=textbox], .cm-editor");
      // An open dialog or menu (the entry's …) takes Escape for itself.
      if (document.querySelector("[role=dialog], [role=alertdialog], [role=menu], [role=listbox], dialog[open]")) return;
      if (e.key === "/" && !typing && !e.metaKey && !e.ctrlKey && tab === "browse" && !detail) {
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
      <span><ThemeSwatches theme={s_(trying).theme} />{withSlot(t("market.tryBar.tryingOn", { name: "\0" }), <b className="truncate">{trying.name}</b>)}</span>
      <Action variant="outline" onClick={takeOff} data-tryoff>{t("market.tryBar.takeOff")}</Action>
      <Action onClick={() => void keep()} disabled={keeping} data-keep>{keeping && <Loader2 className="size-4 animate-spin" />}{t("market.tryBar.keep")}</Action>
    </div>
  );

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
    body = (
      <>
        <div className="mb-4 hidden items-center justify-between gap-2 phone:flex">
          <PhoneMenuButton />
          <h1 className="text-[18px] font-semibold tracking-[-0.02em] text-foreground">Market</h1>
          <PhoneGlassButton label="Refresh" onClick={() => load(true)} disabled={refreshing}>
            <RefreshCw className={cn("size-[18px]", refreshing && "animate-spin")} />
          </PhoneGlassButton>
        </div>
        {tab !== "browse" && (
          <button type="button" className="mk-ghost-btn mk-back-top phone:hidden" onClick={() => setTab("browse")}>
            <ChevronLeft className="size-4" />Market
          </button>
        )}
        <header className="mk-head-bar phone:hidden">
          <PageTitle>{tab === "browse" ? "Market" : tabLabel[tab]}</PageTitle>
          <div className="mk-head-actions" data-market-tabs>
            {tab === "browse" && (
              <SearchField containerClassName="mk-search" ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)}
                placeholder={t("market.search.ariaLabel")} aria-label={t("market.search.ariaLabel")} autoComplete="off" aria-keyshortcuts="/"
                clear={query ? { label: t("market.search.clear"), run: () => setQuery("") } : undefined} />
            )}
            {tab !== "library" && (
              <Action variant="ghost" onClick={() => setTab("library")}>
                {tabLabel.library}
                {yoursCount > 0 && <span className="mk-ghost-count">{fmtNumber(yoursCount)}</span>}
              </Action>
            )}
            {tabs.includes("selling") && tab !== "selling" && (
              <Action variant="ghost" onClick={() => setTab("selling")}>
                {tabLabel.selling}
              </Action>
            )}
            {tab === "browse" && !serverless() && (
              <Action variant="ghost" className="mk-publish" onClick={() => setPublishing(true)} aria-label={t("market.action.publish")}>
                <Upload className="size-4" />
                <span className="max-md:hidden">{t("market.action.publish")}</span>
              </Action>
            )}
            <Action icon variant="ghost" aria-label={t("market.action.refresh")} onClick={() => load(true)} disabled={refreshing}>
              <RefreshCw className={cn("size-4", refreshing && "animate-spin")} />
            </Action>
          </div>
        </header>

        {tab === "library" && (
          <div key="mk-tab-library" className="mk-tab-in">
            <Yours data={data} showBought={paid.available || paid.signedIn || isIOSApp()} onOpen={(e) => open({ paid: false, key: `${e.kind}/${e.id}`, e })} onChanged={() => void load(true)} onThemes={() => (setTab("browse"), setFilter("theme"))} />
          </div>
        )}
        {tab === "selling" && (
          <div key="mk-tab-selling" className="mk-tab-in">
            <SellingView />
          </div>
        )}

        {tab === "browse" && (
          <div key="mk-tab-browse" className="mk-tab-in">
            <div className="mk-chips" role="group" aria-label={t("market.filter.ariaLabel")}>
              {filterKinds.map((f) => (
                <button key={f} type="button" aria-pressed={filter === f} onClick={() => setFilter(f)}>
                  {t(FILTER_KEY[f])}
                </button>
              ))}
              {freeOnly && (
                <button
                  type="button"
                  aria-pressed="true"
                  onClick={() => navigate(listUrl(filter, sort, false), { replace: true })}
                  className="mk-free-only"
                >
                  <span>{t("home.market.freeOnlyChip")}</span>
                  <X className="size-3" aria-hidden="true" />
                </button>
              )}
            </div>

            {error ? (
              <section className="mk-panel mk-none">
                <h3 className="mk-serif">{t("market.error.offlineTitle")}</h3>
                <p role="alert">{t("market.error.offlineBody", { error })}</p>
                <div className="flex flex-wrap items-center gap-3">
                  <Action variant="outline" disabled={refreshing} onClick={() => load(true)}>{t("market.action.retry")}</Action>
                  {freeOnly ? (
                    <Action variant="ghost" onClick={() => navigate("/start")}>{t("market.action.back")}</Action>
                  ) : (
                    <Action variant="ghost" onClick={() => setTab("library")}>{t("market.error.seeWhatYouHave")}</Action>
                  )}
                </div>
              </section>
            ) : !data ? (
              <div className="space-y-8" aria-busy="true">
                <div className="mk-feat">
                  <div className="mk-feat-row overflow-hidden">
                    <div className="et-shimmer h-[clamp(320px,40cqw,400px)] w-full rounded-[22px]" />
                    <div className="et-shimmer h-[clamp(320px,40cqw,400px)] w-full rounded-[22px]" />
                  </div>
                </div>
                <div>
                  <div className="et-shimmer mb-4 h-5 w-24 rounded-full" />
                  <div className="grid gap-x-6 gap-y-2 md:grid-cols-2 lg:grid-cols-3">
                    {[0, 1, 2, 3, 4, 5, 6, 7, 8].map((i) => (
                      <div key={i} className="flex items-center gap-3.5 py-2">
                        <div className="et-shimmer size-14 shrink-0 rounded-[13px]" />
                        <div className="flex-1 space-y-2">
                          <div className="et-shimmer h-4 w-3/5 rounded-full" />
                          <div className="et-shimmer h-3 w-4/5 rounded-full" />
                        </div>
                        <div className="et-shimmer h-[30px] w-[68px] shrink-0 rounded-full" />
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            ) : query || filter !== "all" ? (
              <div key={`mk-filter:${filter}:${query ? "q" : "all"}`} className="mk-tab-in">
                {shown.length === 0 ? (
                  <section className="mk-panel mk-none">
                    <h3 className="mk-serif">{t("market.search.emptyTitle", { query })}</h3>
                    <p>{t("market.search.emptyBody")}</p>
                    <div className="flex flex-wrap items-center gap-3">
                      <Action variant="outline" onClick={() => (setQuery(""), setFilter("all"))}>{t("market.search.clear")}</Action>
                      {!serverless() && <Action variant="ghost" onClick={() => setPublishing(true)}>{t("market.search.publishOne")}</Action>}
                    </div>
                  </section>
                ) : (
                  <>
                    <div className="mk-results-head">
                      <span>
                        {query
                          ? t("market.search.resultsForQuery", { count: shown.length, n: fmtNumber(shown.length), query })
                          : t("market.search.results", { count: shown.length, n: fmtNumber(shown.length) })}
                      </span>
                      {filter !== "all" && <button type="button" className="mk-ghost-btn h-8 px-3 text-[13px]" onClick={() => setFilter("all")}>{t("market.search.showEverything")}</button>}
                      {shown.length > 1 && (
                        <Select value={sort} onValueChange={(v) => setSort(v as MarketSort)}>
                          <ChoiceTrigger className="mk-sort ml-auto" aria-label={t("market.sort.label")} data-market-sort>
                            <ArrowDownUp className="size-3.5" />
                            <SelectValue />
                          </ChoiceTrigger>
                          <ChoiceContent align="end">
                            {MARKET_SORTS.map((s) => <SelectItem key={s} value={s}>{sortLabel[s]}</SelectItem>)}
                          </ChoiceContent>
                        </Select>
                      )}
                    </div>
                    <div className="mk-list-grid">
                      {shown.map((it) => (
                        <AppStoreRow key={it.key} it={it} busy={busyKey === it.key} onOpen={() => open(it)}
                          onQuickAction={freeOnly && kindOf(it) === "deck" ? undefined : () => void handleQuickAction(it)} divider />
                      ))}
                    </div>
                  </>
                )}
              </div>
            ) : (
              <div key="mk-home" className="mk-tab-in">
                <Featured items={featured} busyKey={busyKey} onOpen={open} onQuickAction={(it) => void handleQuickAction(it)} />
                <AppStoreShelf title={t("market.filter.decks")} items={shelves.decks} busyKey={busyKey} onAll={() => setFilter("deck")} onOpen={open} onQuickAction={(it) => void handleQuickAction(it)} data-decks-grid />
                <AppStoreShelf title={t("market.filter.courses")} items={shelves.courses} busyKey={busyKey} onAll={() => setFilter("course")} onOpen={open} onQuickAction={(it) => void handleQuickAction(it)} />
                <SpotlightShelf
                  title={canShowPurchases() || shelves.paid.some((it) => it.paid && !it.e.owned) ? t("market.shelf.paidDecksTitle") : t("market.shelf.yourDecksTitle")}
                  items={shelves.paid}
                  busyKey={busyKey}
                  onOpen={open}
                  onQuickAction={(it) => void handleQuickAction(it)}
                  data-paid-section
                />
                <VisualShelf title={t("market.filter.types")} items={shelves.types} busyKey={busyKey} onAll={() => setFilter("type")} onOpen={open} onQuickAction={(it) => void handleQuickAction(it)} />
                {!isNativeApp() && <SpotlightShelf title={t("market.filter.plugins")} items={shelves.plugins} busyKey={busyKey} onAll={() => setFilter("plugin")} onOpen={open} onQuickAction={(it) => void handleQuickAction(it)} />}
                <VisualShelf title={t("market.filter.themes")} items={shelves.themes} busyKey={busyKey} onAll={() => setFilter("theme")} onOpen={open} onQuickAction={(it) => void handleQuickAction(it)} themes />
                <SpotlightShelf title={t("market.shelf.comingSoonTitle")} items={soon} busyKey={busyKey} onOpen={open} onQuickAction={(it) => void handleQuickAction(it)} data-soon-section />
              </div>
            )}
            {data && !error && (
              <p className="mk-fine mt-10" data-age-note>
                {t("market.footer.ageRating")}{" "}
                <a className="underline decoration-muted-foreground/35 underline-offset-2 transition-colors hover:text-foreground" href={`https://github.com/${data.repo}`} target="_blank" rel="noreferrer">{t("market.header.browseOnGithub")}</a>
                {hiddenAuthors.length > 0 && <>{" · "}{withSlot(t("market.footer.hiddenAuthors", { count: hiddenAuthors.length, n: fmtNumber(hiddenAuthors.length), link: "\0" }), <a href="/settings#privacy" className="underline underline-offset-2 hover:text-foreground" onClick={(x) => (x.preventDefault(), navigate("/settings#privacy"))}>{t("market.footer.showAgainLink")}</a>)}</>}
              </p>
            )}
          </div>
        )}
      </>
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
      {tryBar}
      {want && !detail && data && (!want.startsWith("paid/") || paid.loaded) ? (
        <section className="mk-panel mk-none">
          <h3 className="mk-serif">{t("market.notFound.title")}</h3>
          <p>{t("market.notFound.body")}</p>
          <Action variant="outline" onClick={leaveDetail}>{t("market.notFound.back")}</Action>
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
      <PublishDialog open={publishing} repo={repo} onClose={() => setPublishing(false)} />
    </Page>
  );
}

// ------------------------------------------------------------------ discover (App Store-inspired, flat matte)

/** 4-swatch square icon for themes at squircle size. */
function ThemeSquircle({ theme }: { theme: Theme }) {
  const v = theme.vars;
  return (
    <div className="relative grid size-full grid-cols-2 grid-rows-2 overflow-hidden">
      <span style={{ background: v["--background"] }} />
      <span style={{ background: v["--highlight"] ?? v["--primary"] }} />
      <span style={{ background: v["--card"] }} />
      <span style={{ background: v["--again"] ?? v["--accent"] }} />
      <span className="pointer-events-none absolute inset-0 grid place-items-center">
        <span className="grid size-6 place-items-center rounded-full" style={{ background: v["--card"], color: v["--primary"] }}>
          <Palette className="size-3.5" />
        </span>
      </span>
    </div>
  );
}

/** Rounded-squircle artwork icon for any Market item (44px, 56px, 80px, or 104px). */
function MarketSquircle({ it, size = 56, className }: { it: AnyItem; size?: number; className?: string }) {
  const radius = size >= 96 ? "rounded-[22px]" : size >= 72 ? "rounded-[18px]" : size >= 52 ? "rounded-[13px]" : "rounded-[10px]";
  let content: React.ReactNode;
  if (isSoon(it)) {
    content = it.e.cover ? (
      <EtudeImg src={api.comingSoonUrl(it.e.id, "cover")} alt="" loading="lazy" className="size-full object-cover object-[76%_50%]" />
    ) : (
      <div className="grid size-full place-items-center bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_20%,var(--card))_0%,var(--card)_58%,var(--card)_100%)] text-primary">
        <Hourglass className="size-[42%]" strokeWidth={1.9} />
      </div>
    );
  } else if (it.paid) {
    content = it.e.cover ? (
      <img src={it.e.cover} alt="" loading="lazy" className="size-full object-cover object-[76%_50%]" />
    ) : (
      <div className="grid size-full place-items-center bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_20%,var(--card))_0%,var(--card)_58%,var(--card)_100%)] text-primary">
        <Layers className="size-[42%]" strokeWidth={1.9} />
      </div>
    );
  } else {
    const e = it.e;
    if (e.kind === "theme") {
      content = <ThemeSquircle theme={s_(e).theme} />;
    } else if (e.cover) {
      content = <EtudeImg src={api.marketCoverUrl(e.kind, e.id)} alt="" loading="lazy" className="size-full object-cover object-[76%_50%]" />;
    } else {
      const Icon = KIND_ICON[e.kind];
      content = (
        <div className="grid size-full place-items-center bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_18%,var(--card))_0%,var(--card)_52%,var(--background)_100%)] text-primary">
          <Icon className="size-[44%]" />
        </div>
      );
    }
  }
  return (
    <div style={{ width: size, height: size }} className={cn("mk-squircle", radius, className)}>
      {content}
    </div>
  );
}

/** Compact pill CTA button ("Get", "Open", "Update", "Try", price, or cloud download). */
function RowActionPill({ it, busy, onAction, tone = "surface" }: { it: AnyItem; busy: boolean; onAction: (e: React.MouseEvent) => void; tone?: "surface" | "frosted" }) {
  const { t } = useI18n();
  if (isSoon(it)) {
    return <span className="mk-row-soon">{t("market.shelf.comingSoonTitle")}</span>;
  }
  let label: React.ReactNode = t("market.action.getIt");
  let iconOnly = false;
  if (it.paid) {
    const p = it.e;
    if (p.installed === "installed") label = t("market.action.open");
    else if (p.installed === "update") label = t("market.action.update");
    else if (p.owned) {
      iconOnly = true;
      label = <CloudDownload className="size-5" strokeWidth={1.9} />;
    } else if (canShowPurchases()) {
      label = money(p.price, p.currency);
    } else {
      label = t("market.action.details");
    }
  } else {
    const f = it.e;
    if (f.kind === "theme") label = f.installed === "installed" ? t("market.action.open") : t("market.action.tryOn");
    else if (f.installed === "installed") label = t("market.action.open");
    else if (f.installed === "update") label = t("market.action.update");
  }
  if (iconOnly && tone === "surface") {
    return (
      <button type="button" aria-label={t("market.action.getIt")} disabled={busy} onClick={onAction} className="mk-ghost-btn mk-ghost-icon text-primary">
        {busy ? <Loader2 className="size-4 animate-spin" /> : label}
      </button>
    );
  }
  return (
    <button type="button" disabled={busy} onClick={onAction} className={cn("mk-row-cta", tone === "frosted" && "frosted")}>
      {busy ? <Loader2 className="size-3.5 animate-spin" /> : label}
    </button>
  );
}

/** One App Store list row: 56px squircle + title & 1-line subtitle + right pill CTA. */
function AppStoreRow({ it, busy, onOpen, onQuickAction, divider }: { it: AnyItem; busy: boolean; onOpen(): void; onQuickAction?(): void; divider?: boolean }) {
  const showSeal = !isSoon(it) && (it.paid ? isOfficial(it.e.author, it.e.soldBy) : it.e.kind !== "theme" && official(it.e.author));
  const subtitle = isSoon(it) ? it.e.tagline || itemMeta(it) : firstSentence(it.e.description, 72) || itemMeta(it);
  return (
    <div
      role="link"
      tabIndex={0}
      onClick={onOpen}
      onMouseEnter={() => prefetchItem(it)}
      onFocus={() => prefetchItem(it)}
      onKeyDown={(e) => e.key === "Enter" && e.target === e.currentTarget && onOpen()}
      className={cn("mk-as-row", divider && "divided")}
      data-entry={it.key}
    >
      <MarketSquircle it={it} size={56} />
      <div className="mk-as-row-body">
        <div className="min-w-0 flex-1">
          <div className="mk-as-row-title">
            <span>{it.e.name}</span>
            {showSeal && <OfficialSeal size={15} className="shrink-0" />}
          </div>
          <p className="mk-as-row-sub">{subtitle}</p>
        </div>
        {onQuickAction ? (
          <RowActionPill it={it} busy={busy} onAction={(e) => { e.stopPropagation(); onQuickAction(); }} />
        ) : (
          <span className="mk-row-cta">{t("market.action.details")}</span>
        )}
      </div>
    </div>
  );
}

/** Editorial Featured Card carousel (1 large hero card peeking the next, flat matte). */
function Featured({ items, busyKey, onOpen, onQuickAction }: { items: Item[]; busyKey: string | null; onOpen(it: Item): void; onQuickAction(it: Item): void }) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const userScrolled = useRef(false);
  const [at, setAt] = useState(0);
  const hs = useHScroll(row, { dep: items.length });
  const firstKey = items[0]?.key ?? "";
  // Paid entries (e.g. Human Anatomy 3D) load asynchronously and prepend at index 0; keep scroll at 0 so they lead.
  useEffect(() => {
    if (userScrolled.current || !row.current) return;
    row.current.scrollLeft = 0;
    setAt(0);
    row.current.dispatchEvent(new Event("scroll"));
  }, [firstKey, items.length]);
  if (!items.length) return null;
  const markScrolled = () => { userScrolled.current = true; };
  return (
    <section className={cn("mk-feat", items.length === 1 && "one")} aria-label={t("market.featured.title")} data-featured>
      <div className="hs-wrap">
        <div
          className="mk-feat-row"
          ref={row}
          {...hs.rowProps}
          onPointerDown={markScrolled}
          onWheel={markScrolled}
          onScroll={() => row.current && setAt(nearestIndex(row.current))}
          aria-label={t("market.featured.rowAria")}
          data-featured-row
        >
          {items.map((it) => {
            const e = it.e;
            const kicker = it.paid
              ? canShowPurchases() && !it.e.owned
                ? t("market.hero.newPaidDeck")
                : t("market.tab.yours")
              : t(HERO_FEATURED_KEY[it.e.kind]);
            const headline = firstSentence(e.description, 190) || e.name;
            const showSeal = it.paid ? isOfficial(e.author, it.e.soldBy) : it.e.kind !== "theme" && official(e.author);
            const primaryLabel = it.paid
              ? it.e.installed === "installed"
                ? t("market.action.open")
                : it.e.installed === "update"
                  ? t("market.action.update")
                  : canShowPurchases() && !it.e.owned
                    ? t("market.paid.buyWithPrice", { price: money(it.e.price, it.e.currency) })
                    : t("market.action.open")
              : it.e.kind === "theme"
                ? it.e.installed === "installed"
                  ? t("market.action.open")
                  : t("market.action.tryOn")
                : it.e.installed === "installed"
                  ? t("market.action.open")
                  : it.e.installed === "update"
                    ? t("market.action.update")
                    : t("market.action.getIt");
            return (
              <div
                key={it.key}
                role="link"
                tabIndex={0}
                onClick={() => onOpen(it)}
                onMouseEnter={() => prefetchItem(it)}
                onFocus={() => prefetchItem(it)}
                onKeyDown={(x) => x.key === "Enter" && x.target === x.currentTarget && onOpen(it)}
                className="mk-fcard"
                data-market-hero={it.key}
              >
                <div className="mk-fcard-art" data-hs-anchor>
                  {it.paid ? (
                    it.e.cover ? <img src={it.e.cover} alt="" /> : null
                  ) : it.e.kind === "theme" ? (
                    <ThemeMiniature theme={s_(it.e).theme} />
                  ) : (
                    <EtudeImg src={api.marketCoverUrl(it.e.kind, it.e.id)} alt="" />
                  )}
                  <div className="mk-fcard-scrim" aria-hidden="true" />
                  <div className="mk-fcard-copy">
                    <div className="mk-fcard-kicker">{kicker}</div>
                    <h2 className="mk-serif">
                      {e.name}
                      {showSeal && <OfficialSeal size={24} className="mk-seal-title" />}
                    </h2>
                    <p>{headline}</p>
                    <div className="mk-fcard-meta">{itemMeta(it)}</div>
                    <div className="mk-fcard-acts">
                      <button
                        type="button"
                        className="mk-fcard-primary"
                        disabled={busyKey === it.key}
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onQuickAction(it);
                        }}
                      >
                        {busyKey === it.key && <Loader2 className="size-4 animate-spin" />}
                        {primaryLabel}
                      </button>
                      <button
                        type="button"
                        className="mk-fcard-details"
                        onClick={(ev) => {
                          ev.stopPropagation();
                          onOpen(it);
                        }}
                      >
                        {t("market.action.details")}
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
        <HArrows edge={hs.edge} page={(d) => (markScrolled(), hs.page(d))} label={t("market.featured.arrowLabel")} />
      </div>
      {items.length > 1 && (
        <div className="mk-feat-dots" role="tablist" aria-label={t("market.featured.title")}>
          {items.map((it, i) => <button key={it.key} role="tab" aria-label={it.e.name} aria-current={i === at} aria-selected={i === at} onClick={() => (markScrolled(), hs.to(i))} />)}
        </div>
      )}
    </section>
  );
}

/** Header controls for horizontally scrollable shelves: clean ghost-pill < > arrows + See all (never overlapping cards). */
function ShelfHeader({
  title,
  onAll,
  edge,
  onPage,
}: {
  title: string;
  onAll?(): void;
  edge?: { start: boolean; end: boolean };
  onPage?: (dir: -1 | 1) => void;
}) {
  const { t } = useI18n();
  const canScroll = !!edge && !!onPage && (!edge.start || !edge.end);
  return (
    <div className="mk-shelf-head">
      <h2 className="mk-serif">{title}</h2>
      <div className="mk-shelf-head-right">
        {canScroll && (
          <div className="mk-shelf-nav">
            <button type="button" className="mk-ghost-btn mk-ghost-icon" disabled={edge.start} onClick={() => onPage(-1)} aria-label="Previous">
              <ChevronLeft className="size-4" />
            </button>
            <button type="button" className="mk-ghost-btn mk-ghost-icon" disabled={edge.end} onClick={() => onPage(1)} aria-label="Next">
              <ChevronRight className="size-4" />
            </button>
          </div>
        )}
        {onAll && (
          <button type="button" className="mk-ghost-btn h-8 gap-0.5 px-3 text-[13.5px]" onClick={onAll}>
            {t("market.action.seeAll")}
            <ChevronRight className="size-3.5 opacity-70" />
          </button>
        )}
      </div>
    </div>
  );
}

/** App Store horizontal snap-scrolling section with 3 stacked rows per column. */
function AppStoreShelf({
  title,
  items,
  busyKey,
  onAll,
  onOpen,
  onQuickAction,
  ...rest
}: {
  title: string;
  items: AnyItem[];
  busyKey: string | null;
  onAll?(): void;
  onOpen(it: AnyItem): void;
  onQuickAction(it: AnyItem): void;
  "data-decks-grid"?: boolean;
  "data-paid-section"?: boolean;
  "data-soon-section"?: boolean;
}) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const pages = useMemo(() => {
    const out: AnyItem[][] = [];
    for (let i = 0; i < items.length; i += 3) out.push(items.slice(i, i + 3));
    return out;
  }, [items]);
  const hs = useHScroll(row, { page: "view", dep: pages.length });
  if (!items.length) return null;
  return (
    <section className="mk-shelf" {...rest}>
      <ShelfHeader title={title} onAll={onAll} edge={hs.edge} onPage={hs.page} />
      <div className={cn("mk-as-cols", pages.length === 1 && "single")} ref={row} {...hs.rowProps} aria-label={t("market.shelf.rowAria", { title })}>
        {pages.map((chunk, pi) => (
          <div key={pi} className="mk-as-col">
            {chunk.map((it, ri) => (
              <AppStoreRow
                key={it.key}
                it={it}
                busy={busyKey === it.key}
                onOpen={() => onOpen(it)}
                onQuickAction={() => onQuickAction(it)}
                divider={ri < chunk.length - 1}
              />
            ))}
          </div>
        ))}
      </div>
    </section>
  );
}

/** Spotlight shelf: horizontal editorial feature banner(s) for small curated shelves (Plugins, Paid decks, Coming soon). */
function SpotlightShelf({
  title,
  items,
  busyKey,
  onAll,
  onOpen,
  onQuickAction,
  ...rest
}: {
  title: string;
  items: AnyItem[];
  busyKey: string | null;
  onAll?(): void;
  onOpen(it: AnyItem): void;
  onQuickAction(it: AnyItem): void;
  "data-paid-section"?: boolean;
  "data-soon-section"?: boolean;
}) {
  if (!items.length) return null;
  return (
    <section className="mk-shelf" {...rest}>
      <ShelfHeader title={title} onAll={onAll} />
      <div className={cn("mk-spot-grid", items.length === 1 && "single")}>
        {items.slice(0, 2).map((it) => {
          const e = it.e;
          const showSeal = !isSoon(it) && (it.paid ? isOfficial(e.author, it.e.soldBy) : e.kind !== "theme" && official(e.author));
          const eyebrow = isSoon(it)
            ? t("market.shelf.comingSoonTitle")
            : it.paid
              ? t("market.hero.newPaidDeck")
              : kindLabel(e.kind);
          const desc = isSoon(it) ? it.e.tagline || it.e.description : firstSentence(it.e.description, 150) || itemMeta(it);
          return (
            <div
              key={it.key}
              role="link"
              tabIndex={0}
              className="mk-spot-card"
              onClick={() => onOpen(it)}
              onMouseEnter={() => prefetchItem(it)}
              onFocus={() => prefetchItem(it)}
              onKeyDown={(x) => x.key === "Enter" && x.target === x.currentTarget && onOpen(it)}
              data-entry={it.key}
            >
              <div className="mk-spot-bg" aria-hidden="true">
                {isSoon(it) ? (
                  it.e.cover ? <EtudeImg src={api.comingSoonUrl(it.e.id, "cover")} alt="" loading="lazy" /> : null
                ) : it.paid ? (
                  it.e.cover ? <img src={it.e.cover} alt="" loading="lazy" /> : null
                ) : (
                  <Cover entry={it.e} />
                )}
              </div>
              <div className="mk-spot-scrim" aria-hidden="true" />
              <div className="mk-spot-body">
                <div className="mk-spot-eyebrow">{eyebrow}</div>
                <div className="mk-spot-title">
                  <span>{e.name}</span>
                  {showSeal && <OfficialSeal size={17} className="shrink-0" />}
                </div>
                <p className="mk-spot-desc">{desc}</p>
                <div className="mk-spot-foot">
                  <RowActionPill
                    it={it}
                    busy={busyKey === it.key}
                    tone="frosted"
                    onAction={(ev) => {
                      ev.stopPropagation();
                      onQuickAction(it);
                    }}
                  />
                  <span className="mk-spot-meta">{itemMeta(it)}</span>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** Visual card gallery shelf (borderless rounded artwork + editorial text directly on canvas, like macOS App Store). */
function VisualShelf({
  title,
  items,
  busyKey,
  onAll,
  onOpen,
  onQuickAction,
  themes,
}: {
  title: string;
  items: AnyItem[];
  busyKey: string | null;
  onAll?(): void;
  onOpen(it: AnyItem): void;
  onQuickAction(it: AnyItem): void;
  themes?: boolean;
}) {
  const { t } = useI18n();
  const row = useRef<HTMLDivElement>(null);
  const hs = useHScroll(row, { page: "view", dep: items.length });
  if (!items.length) return null;
  return (
    <section className={cn("mk-shelf", themes && "themes")}>
      <ShelfHeader title={title} onAll={onAll} edge={hs.edge} onPage={hs.page} />
      <div className={cn("mk-vis-row", themes && "themes")} ref={row} {...hs.rowProps} aria-label={t("market.shelf.rowAria", { title })}>
        {items.map((it) => {
          const e = it.e;
          const showSeal = !isSoon(it) && !themes && (it.paid ? isOfficial(e.author, it.e.soldBy) : official(e.author));
          const eyebrow = !isSoon(it) && !it.paid ? kindLabel(it.e.kind) : "";
          const sub = themes ? itemMeta(it) : firstSentence(e.description, 88) || itemMeta(it);
          return (
            <div
              key={it.key}
              role="link"
              tabIndex={0}
              className="mk-vis-card"
              onClick={() => onOpen(it)}
              onMouseEnter={() => prefetchItem(it)}
              onFocus={() => prefetchItem(it)}
              onKeyDown={(x) => x.key === "Enter" && x.target === x.currentTarget && onOpen(it)}
              data-entry={it.key}
            >
              <div className="mk-vis-art">
                {!isSoon(it) && !it.paid ? <Cover entry={it.e} /> : null}
              </div>
              <div className="mk-vis-foot">
                <div className="min-w-0 flex-1">
                  {!themes && eyebrow && <div className="mk-vis-eyebrow">{eyebrow}</div>}
                  <div className="mk-vis-title">
                    <span>{e.name}</span>
                    {showSeal && <OfficialSeal size={14} className="shrink-0" />}
                  </div>
                  <div className="mk-vis-sub">{sub}</div>
                </div>
                {themes && (
                  <RowActionPill
                    it={it}
                    busy={busyKey === it.key}
                    onAction={(ev) => {
                      ev.stopPropagation();
                      onQuickAction(it);
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>
    </section>
  );
}

/** The entry's cover: its image, its theme in miniature, or its first sample cards (used by Yours & Detail). */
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
    <div className="flex size-full min-w-0 flex-col gap-2.5 overflow-hidden bg-[linear-gradient(135deg,color-mix(in_oklab,var(--primary)_14%,var(--et-tile-bg))_0%,var(--et-tile-bg)_52%,var(--et-tile-elevated)_100%)] p-4">
      <div className="mk-eyebrow flex items-center gap-1.5 text-primary"><Icon className="size-3.5" />{kindLabel(entry.kind)}</div>
      <div className="flex min-h-0 flex-1 flex-col justify-center gap-1.5">
        {(samples.length ? samples : [entry.name]).slice(0, 2).map((line, i) => (
          <div key={i} className="mk-serif truncate rounded-[12px] border border-[var(--et-tile-border)] bg-[var(--et-tile-elevated)] px-3.5 py-2 text-[14.5px] text-foreground" style={{ marginLeft: i * 10, marginRight: -i * 10, opacity: 1 - i * 0.28 }}>{line}</div>
        ))}
      </div>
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
        <div className="mk-lhead"><span>{t("market.filter.themes")}{themes.length > 0 && <i>{themes.length}</i>}</span><Action variant="ghost" className="text-foreground" onClick={onThemes}>{t("market.yours.browseThemes")}</Action></div>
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
        {busy ? spin : <Download className="size-4" />}{starter ? t("market.action.install") : t("market.action.getIt")}<span aria-hidden={starter} className="rounded-full bg-primary-foreground/20 px-2 py-0.5 text-[12px] font-semibold opacity-90">{t("market.state.free")}</span>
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
  info.push({ label: t("market.detail.size"), value: kb(entry.bytes) });
  if (entry.updated) info.push({ label: t("market.detail.updated"), value: niceDate(entry.updated) });
  info.push({ label: t("market.detail.version"), value: `v${entry.version}` });

  return (
    <DetailLayout
      onBack={onBack}
      menu={menu}
      notice={notice}
      icon={<MarketSquircle it={{ paid: false, key: `${entry.kind}/${entry.id}`, e: entry }} size={104} />}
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
          <div ref={actionsRef} className="mk-actions">{actions}</div>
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
            <Action variant="outline" onClick={onClose}>{t("market.action.close")}</Action>
            <Button className="gap-1.5" asChild>
              <a href={done.url} target="_blank" rel="noreferrer"><GitPullRequest className="size-4" /> {t("market.publish.seePr", { number: done.number })}</a>
            </Button>
          </DialogFooter>
        </DialogContent>
      ) : (
        <DialogContent className="max-h-[92dvh] overflow-y-auto sm:max-w-lg">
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
