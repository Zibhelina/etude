import { fmtNumber, t } from "@/lib/i18n";
import { api, type MarketEntry, type MarketKind } from "@/lib/api";
import { mediaForDevice, prefetchFreeGallery, prefetchMediaUrls } from "@/components/market-gallery";
import { copy } from "@/components/market-detail";
import { navigate } from "@/lib/router";
import { prefetchPaidGallery } from "@/components/market-paid";
import { money } from "@/lib/account";
import { canShowPurchases } from "@/lib/platform";
import { isOfficial } from "@/components/market-official";
import { graderWords, hasThemeSummary, isSoon, kindLabel, partsOf, summaryOf, type MarketAnyItem, type MarketItem } from "@/lib/market-helpers";

/** The shelves' order: these first, the rest after, what you already have last. */
export const FEATURED = ["anatomy-3d", "piano-hero", "kanji-mage", "countries-of-the-world", "chess", "typing-test", "flippy-bit", "periodic-table", "piano", "logic-puzzles", "geometry-puzzles", "etude-showcase", "morse-code-letters"];
export const official = (author: string) => isOfficial(author);

export const words = (q: string) => q.toLowerCase().split(/\s+/).filter(Boolean);
export const matches = (e: { name: string; description: string; author: string; tags: string[]; tagline?: string }, w: string[]) => w.every((x) => [e.name, e.tagline ?? "", e.description, e.author, ...e.tags].join(" ").toLowerCase().includes(x));
export function firstSentence(d: string, max = 96) {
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

export function itemMeta(it: MarketAnyItem): string {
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
export function openInstalledEntry(e: MarketEntry) {
  const s = summaryOf(e);
  if (e.kind === "deck") {
    const name = e.installedIds[0] ?? s.decks?.[0];
    navigate(name ? `/deck?name=${encodeURIComponent(name)}` : "/?library=1");
  } else if (e.kind === "course") navigate(`/course?id=${encodeURIComponent(e.installedIds[0] ?? e.id)}`);
  else if (e.kind === "plugin") navigate("/settings#plugins");
  else if (e.kind === "theme") navigate("/settings#appearance");
  else {
    const typeId = e.installedIds[0] ?? s.types?.[0]?.id;
    navigate(typeId ? `/types/${encodeURIComponent(typeId)}` : "/types");
  }
}
export function prefetchItem(it: MarketAnyItem) {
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
export function featRank(key: string, installed: boolean, kind: MarketKind) {
  const i = FEATURED.indexOf(key.split("/").pop()!);
  return (i < 0 ? 99 + (kind === "theme" ? 50 : 0) : i) + (installed ? 500 : 0);
}
export function metaLine(e: MarketEntry): string {
  const s = summaryOf(e);
  if (e.kind === "theme") {
    if (!hasThemeSummary(e)) return kindLabel("theme");
    return s.theme.scheme === "light" ? t("market.meta.lightTheme") : t("market.meta.darkTheme");
  }
  if (e.kind === "type") {
    const graders = graderWords(s.types);
    return graders ? t("market.meta.cardType", { graders }) : kindLabel("type");
  }
  if (e.kind === "plugin") {
    const perms = s.plugin?.permissions?.length ?? 0;
    return t("market.meta.plugin", { count: perms, n: fmtNumber(perms) });
  }
  if (e.kind === "course") {
    const n = Number(s.course?.lessons ?? 0);
    return n > 0 ? t("market.meta.courseWithLessons", { count: n, n: fmtNumber(n) }) : t("market.meta.interactiveCourse");
  }
  if (typeof s.items !== "number" || !Number.isFinite(s.items)) return kindLabel("deck");
  const p = partsOf(s.decks).length;
  const segments = deckCountSegments(s.items, s.cards, Array.isArray(s.types) && s.types.length > 0);
  if (p > 1) segments.push(t("market.count.parts", { count: p, n: fmtNumber(p) }));
  if (s.watch) segments.push(t("market.meta.tour"));
  return segments.join(" · ");
}

export const hasSeal = (it: MarketAnyItem) => isSoon(it) || (it.paid ? isOfficial(it.e.author, it.e.soldBy) : it.e.kind !== "theme" && official(it.e.author));

/** The one word on an entry's button: Get, Open, Update, Try on, or the price. */
export function actionLabel(it: MarketItem, trying = false): string {
  if (it.e.installed === "installed") return t("market.action.open");
  if (it.paid) {
    if (it.e.installed === "update") return t("market.action.update");
    if (it.e.owned) return copy("market.action.get", "market.action.getIt");
    return canShowPurchases() ? money(it.e.price, it.e.currency) : t("market.action.details");
  }
  if (it.e.kind === "theme") return trying ? copy("market.tryBar.revert", "market.tryBar.takeOff") : copy("market.action.tryOnShort", "market.action.tryOn");
  return it.e.installed === "update" ? t("market.action.update") : copy("market.action.get", "market.action.getIt");
}

// ------------------------------------------------------------------ detail

export function installDescription(kind: MarketKind, report: Awaited<ReturnType<typeof api.marketInstall>>["report"], use: boolean) {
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
