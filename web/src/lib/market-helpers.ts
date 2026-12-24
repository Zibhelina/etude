// What the desktop and phone Markets share: item shapes, label keys, and the readers of an entry's summary.
import { Blocks, GraduationCap, Layers, Palette, Puzzle } from "lucide-react";
import type { ComponentType } from "react";
import type { PaidEntry } from "@/lib/account";
import type { ComingSoonEntry, MarketEntry, MarketKind } from "@/lib/api";
import { fmtFixed, t } from "@/lib/i18n";
import type { Theme } from "@/lib/theme";

export type MarketFilter = "all" | MarketKind;
export type MarketTab = "browse" | "library" | "selling";
export type MarketItem = { paid: false; key: string; e: MarketEntry } | { paid: true; key: string; e: PaidEntry };
/** A Coming soon deck: shown beside the rest in search and the Decks filter, never installed, never featured. */
export type MarketSoonEntry = ComingSoonEntry & { author: string; installed: null };
export type MarketSoonItem = { paid: false; soon: true; key: string; e: MarketSoonEntry };
export type MarketAnyItem = MarketItem | MarketSoonItem;

export const isSoon = (it: MarketAnyItem): it is MarketSoonItem => "soon" in it;

/** Every kind's summary fields in one shape. Which ones are there depends on `entry.kind`, so check that first. */
export interface MarketSummaryFields {
  theme: Theme;
  decks?: string[];
  items?: number;
  cards?: number;
  types?: { id: string; name: string; grader?: string }[];
  watch?: boolean;
  samples?: string[];
  plugin?: { permissions?: string[]; platforms?: string[] };
  course?: { lessons?: number; units?: string[]; lessonTitles?: string[] };
}
const FALLBACK_THEME: Theme = { id: "default", name: "Theme", scheme: "dark", vars: {} };

export const hasThemeSummary = (e: MarketEntry): boolean =>
  Boolean(e.summary && typeof e.summary === "object" && (e.summary as Partial<MarketSummaryFields>).theme);

/** Safely normalizes `entry.summary`, guarding legacy indexes that omit `summary`. */
export const summaryOf = (e: MarketEntry): MarketSummaryFields => {
  const raw = (e.summary && typeof e.summary === "object" ? e.summary : {}) as Partial<MarketSummaryFields>;
  return {
    ...raw,
    theme: raw.theme ?? { ...FALLBACK_THEME, id: e.id, name: e.name },
    decks: Array.isArray(raw.decks) ? raw.decks : [],
    types: Array.isArray(raw.types) ? raw.types : [],
    samples: Array.isArray(raw.samples) ? raw.samples : [],
  };
};

export const partsOf = (decks: string[] = []) => decks.filter((d) => d.includes("::")).map((d) => d.split("::").pop()!);
export const kb = (b: number) => (b < 1e6 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${fmtFixed(b / 1e6, 1)} MB`);

const KIND_KEY: Record<MarketKind, string> = { theme: "market.kind.theme", deck: "market.kind.deck", type: "market.kind.type", plugin: "market.kind.plugin", course: "market.kind.course" };
export const FILTER_KEY: Record<MarketFilter, string> = { all: "market.filter.all", deck: "market.filter.decks", course: "market.filter.courses", type: "market.filter.types", theme: "market.filter.themes", plugin: "market.filter.plugins" };
export const HERO_FEATURED_KEY: Record<MarketKind, string> = { theme: "market.hero.featured.theme", deck: "market.hero.featured.deck", type: "market.hero.featured.type", plugin: "market.hero.featured.plugin", course: "market.hero.featured.course" };
export const ALREADY_LATEST_KEY: Record<MarketKind, string> = { theme: "market.toast.alreadyLatest.theme", deck: "market.toast.alreadyLatest.deck", course: "market.toast.alreadyLatest.course", plugin: "market.toast.alreadyLatest.plugin", type: "market.toast.alreadyLatest.type" };
export const ABOUT_KIND_KEY: Record<MarketKind, string> = { deck: "market.detail.aboutDeck", course: "market.detail.aboutCourse", type: "market.detail.aboutType", theme: "market.detail.aboutTheme", plugin: "market.detail.aboutPlugin" };
export const KIND_ICON: Record<MarketKind, ComponentType<{ className?: string }>> = { theme: Palette, deck: Layers, type: Blocks, plugin: Puzzle, course: GraduationCap };
const GRADER_KEY: Record<string, string> = { self: "market.grader.self", script: "market.grader.script", ai: "market.grader.ai", hybrid: "market.grader.hybrid" };

export const kindLabel = (k: MarketKind) => t(KIND_KEY[k]);
export const graderWord = (g: string) => (GRADER_KEY[g] ? t(GRADER_KEY[g]) : g);
/** "script, ai": how a card type checks answers, in words. */
export const graderWords = (types: MarketSummaryFields["types"]) =>
  (types ?? []).filter((ty) => Boolean(ty?.grader)).map((ty) => graderWord(ty.grader!)).join(", ");
