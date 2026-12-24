export type FeedbackKind = "content" | "translation" | "bug" | "idea";

export interface FeedbackInput {
  kind: FeedbackKind;
  message: string;
  contact?: string;
  cardId?: number;
  side?: "front" | "back";
  screen?: string;
  locale?: string;
}

/** A report to the Etude team exactly as sent (src/core/feedback.ts). */
export interface FeedbackPayload {
  kind: FeedbackKind;
  message: string;
  contact?: string;
  version: string;
  platform: string;
  os: string;
  locale?: string;
  screen?: string;
  card?: { deckId: string; deckVersion: string; deck: string; item: string; type: string; side?: "front" | "back"; fields: Record<string, string> };
}

/** Activity (src/core/activity.ts): counts per hour and note id or screen; never text. */
export type ActivityKind = "page" | "file" | "pdf" | "canvas" | "kanban" | "database" | "web" | "chat" | "screen";

export interface ActivityEntry { kind: ActivityKind; ref: string; hour: number; ms: number; typed: number; pasted: number; deleted: number; words: number }

export interface ActivityStatus { on: boolean; keepDays: number; rows: number; since: string | null }

export interface ActivitySummary {
  on: boolean;
  keepDays: number;
  today: string;
  days: { day: string; ms: number; typed: number; words: number; pasted: number }[];
  totals: { ms: number; typed: number; pasted: number; deleted: number; words: number };
  kinds: { kind: ActivityKind; ms: number; typed: number; words: number }[];
  screens: { screen: string; ms: number }[];
  hours: { hour: number; ms: number; typed: number }[];
  top: { kind: ActivityKind; ref: string; title: string; path?: string; missing?: boolean; ms: number; typed: number; words: number; pasted: number; last: string }[];
}
