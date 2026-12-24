import type { CardType } from "./card-types";
import type { ThemeData } from "./app";

export type MarketKind = "theme" | "deck" | "type" | "plugin" | "course";

export interface MarketMeta {
  id: string;
  kind: MarketKind;
  name: string;
  description: string;
  author: string;
  tags: string[];
  version: string;
  updated: string;
}

export type MarketSummary =
  | { theme: ThemeData }
  | { decks: string[]; items: number; cardTypes: Record<string, number>; types: { id: string; name: string }[]; watch: boolean; samples: string[] }
  | { types: { id: string; name: string; description: string; grader: string; fields: string[] }[]; items: number; samples: string[] }
  | { plugin: { id: string; version: string; permissions: string[]; platforms: string[]; hash: string; files: number } }
  | { course: { id: string; subtitle?: string; version: string; lessons: number; units: string[]; lessonTitles: string[]; language?: string; kit?: string; hash: string } };

export interface MarketEntry extends MarketMeta {
  path: string;
  bytes: number;
  cover?: string;
  summary: MarketSummary;
  installed: "installed" | "update" | null;
  /** What the install put in this collection (theme id, decks, type ids). */
  installedIds: string[];
}

export interface MarketListing {
  url: string;
  repo: string;
  generated: string;
  selectedTheme: string;
  entries: MarketEntry[];
  /** Decks being made (the catalog's coming-soon.json); missing from older servers. */
  comingSoon?: ComingSoonEntry[];
  /** Authors you hid: the lists leave their entries out. Missing from older servers. */
  hiddenAuthors?: string[];
}

/** A deck on the Coming soon shelf: pictures and words, nothing to install or buy (src/core/market.ts). */
export interface ComingSoonEntry {
  id: string;
  kind: "deck";
  name: string;
  tagline: string;
  description: string;
  tags: string[];
  facts: { label: string; value: string }[];
  parts: string[];
  cover?: string;
  media: string[];
}

export interface MarketFile extends MarketMeta {
  etudeMarket: 1;
  content: Record<string, unknown> & { types?: CardType[]; items?: { type: string; fields: Record<string, unknown> }[] };
}

export interface PublishInput {
  kind: MarketKind;
  ref: string;
  id?: string;
  name?: string;
  description?: string;
  author?: string;
  tags?: string[];
  version?: string;
  examples?: number;
}

export interface PublishResult {
  dryRun?: boolean;
  url?: string;
  number?: number;
  fork?: string | null;
  updated?: boolean;
  path: string;
  bytes: number;
  repo: string;
  manualUrl: string;
  entry: MarketMeta;
  summary: MarketSummary;
  file?: MarketFile;
}

/** What an install did. Decks and card types count their items and types; the other kinds name what they added. */
export interface MarketInstallReport {
  items: { created: number; updated: number; unchanged: number };
  /** Decks and card types only. */
  types: { created: number; updated: number; unchanged: number };
  cardsCreated?: number;
  /** Plugins only: installed, but off until its new permissions are allowed. */
  pausedForPermissions?: boolean;
}

export interface MarketInstallResult {
  entry: MarketMeta;
  result: "created" | "updated" | "unchanged";
  ids: string[];
  report: MarketInstallReport;
}
