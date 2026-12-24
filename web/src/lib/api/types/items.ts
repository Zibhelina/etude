import type { CardRow } from "../../../../../src/core/model.ts";
import type { ItemEditBase } from "../../../../../src/core/item-edit.ts";
import type { Grade } from "./study";

export interface SearchRow {
  cardId: number;
  itemId: string;
  face: string;
  type: string;
  deck: string;
  tags: string[];
  title: string;
  state: number;
  due: string;
  reps: number;
  lapses: number;
  stability: number;
  difficulty: number;
  /** Days between reviews, for cards in review; null while new or learning. */
  interval: number | null;
  /** When the item was last edited. */
  updated: string;
  suspended: boolean;
  archived: boolean;
  generated: boolean;
  retrievability: number | null;
}

export interface ItemEditProposal {
  itemId: string;
  fields: Record<string, unknown>;
  changed: string[];
  model: string;
  ms: number;
  cost?: number;
}

export interface StoredMedia {
  name: string;
  file: string;
  path: string;
  url: string;
  mime: string;
  kind: "image" | "audio" | "video" | "document";
  bytes: number;
  created: boolean;
  dryRun: boolean;
}

export interface ItemDetail {
  id: string;
  type: string;
  deck: string;
  fields: Record<string, unknown>;
  tags: string[];
  source: string;
  notes: string;
  archived: boolean;
  created: string;
  updated: string;
  cards: (CardRow & { retrievability: number | null })[];
  reviews: { id: number; card_id: number; ts: string; rating: number; state: number; due_after: string; duration_ms: number | null; score: number | null; practice: number }[];
  attempts: { id: number; card_id: number; ts: string; answer: unknown; grade: Grade; practice: number }[];
}

export interface PackImportReport {
  items: AnkiImportReport["items"];
  types: AnkiImportReport["types"];
  schedulers: AnkiImportReport["types"];
  assets: AnkiImportReport["types"] & { files: number; bytes: number; removed: number };
  presets: number;
  decks: number;
  tags: number;
  errors: string[];
}

export interface AnkiImportReport {
  format: "new" | "legacy";
  dryRun: boolean;
  scheduling: boolean;
  types: { created: number; updated: number; unchanged: number };
  presets: { created: number; updated: number; unchanged: number };
  decks: number;
  items: { created: number; updated: number; unchanged: number };
  cards: number;
  reviews: number;
  read: { notes: number; cards: number; reviews: number };
  media: { files: number; bytes: number };
  skipped: { what: string; name: string; reason: string }[];
}

export type ItemWrite = { type: string; deck: string; fields: Record<string, unknown>; tags?: string[]; source?: string; notes?: string; archived?: boolean; editBase?: ItemEditBase };
