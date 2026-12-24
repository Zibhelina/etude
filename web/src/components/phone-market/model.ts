import { isOfficial } from "@/components/market-official";
import type { MarketEntry } from "@/lib/api";
import { navigate } from "@/lib/router";
import { fmtNumber, t } from "@/lib/i18n";
import { graderWords, isSoon, partsOf, summaryOf, type MarketAnyItem, type MarketFilter, type MarketItem, type MarketSoonEntry, type MarketTab } from "@/lib/market-helpers";

export type PhoneMarketFilter = MarketFilter;
export type PhoneMarketTab = MarketTab;
export type PhoneMarketItem = MarketItem;
export type PhoneSoonItem = MarketSoonEntry;
export type PhoneMarketAnyItem = MarketAnyItem;

export function firstSentence(d: string, max = 96) {
  let s = (d || "").split(/(?<=[.!?])\s/)[0] ?? "";
  if (s.length > max) s = s.slice(0, max - 1).replace(/\s\S*$/, "") + "…";
  return s;
}

export function itemMeta(it: PhoneMarketAnyItem): string {
  if (isSoon(it)) {
    return it.e.facts.slice(0, 2).map((f) => `${f.value} ${f.label.toLowerCase()}`).join(" · ") || t("market.shelf.comingSoonTitle");
  }
  if (it.paid) {
    const n = it.e.summary?.items ?? 0;
    return `${t("market.count.cards", { count: n, n: fmtNumber(n) })} · ${isOfficial(it.e.author, it.e.soldBy) ? "Etude" : it.e.author}`;
  }
  const e = it.e;
  const s = summaryOf(e);
  if (e.kind === "theme") return s.theme.scheme === "light" ? t("market.meta.lightTheme") : t("market.meta.darkTheme");
  if (e.kind === "type") return t("market.meta.cardType", { graders: graderWords(s.types) });
  if (e.kind === "plugin") {
    const n = s.plugin?.permissions?.length ?? 0;
    return t("market.meta.plugin", { count: n, n: fmtNumber(n) });
  }
  if (e.kind === "course") {
    const n = Number(s.course?.lessons ?? 0);
    return n > 0 ? t("market.meta.courseWithLessons", { count: n, n: fmtNumber(n) }) : t("market.meta.interactiveCourse");
  }
  const p = partsOf(s.decks).length;
  const count = Number(s.items ?? 0);
  const partsText = p > 1 ? ` · ${t("market.count.parts", { count: p, n: fmtNumber(p) })}` : "";
  return `${t("market.count.cards", { count, n: fmtNumber(count) })}${partsText}`;
}

export function openInstalledEntry(e: MarketEntry) {
  const s = summaryOf(e);
  if (e.kind === "deck") navigate(`/deck?name=${encodeURIComponent(e.installedIds[0] ?? s.decks![0])}`);
  else if (e.kind === "course") navigate(`/course?id=${encodeURIComponent(e.installedIds[0] ?? e.id)}`);
  else if (e.kind === "plugin") navigate("/settings#plugins");
  else if (e.kind === "theme") navigate("/settings#appearance");
  else navigate(`/types/${encodeURIComponent(s.types![0].id)}`);
}
