export interface FieldSpec {
  name: string;
  kind: "markdown" | "text" | "number" | "boolean" | "list" | "json" | "code" | "html";
  label?: string;
  description?: string;
  required?: boolean;
  private?: boolean;
  default?: unknown;
  editor?: "choices" | "pairs" | "parts" | "occlusion";
  /** For `code` fields: the language to highlight, or `field:<name>` to read it from another field. */
  language?: string;
}

/** Cards on faces their type no longer makes, per type and face. */
export interface LeftoverReport {
  cards: number;
  reviewed: number;
  reviews: number;
  faces: { type: string; typeName: string; face: string; cards: number; reviews: number }[];
}

export interface CleanupReport {
  leftover: LeftoverReport;
  /** `files` lists the first 200. */
  media: { count: number; bytes: number; files: { path: string; bytes: number }[] };
}

export interface CardType {
  id: string;
  name: string;
  description?: string;
  faces?: string[];
  facesWhen?: string;
  fields: FieldSpec[];
  /** The field that names an item in lists; without it, the first public markdown field. */
  titleField?: string;
  prepare?: string;
  template: { html: string; css?: string; js?: string };
  grader: { kind: "self" } | { kind: "script"; code: string } | { kind: "ai"; vision?: boolean; instructions?: string } | { kind: "hybrid"; code: string; vision?: boolean; instructions?: string };
  instructions?: string;
  showVerdict?: boolean;
  /** The card fills one screen, like a game: study shows it in focus mode. */
  fitScreen?: boolean;
  /** Faces whose new card comes first: the item's other new cards wait for it. */
  leadFaces?: string[];
  /** Body of the script that makes watch mode's example answer. */
  demo?: string;
  /** Grader numbers worth tracking over time. */
  metrics?: { key: string; label?: string; unit?: string; better?: "higher" | "lower"; digits?: number }[];
  /** The scheduler this type's cards use when their deck doesn't pick one. */
  scheduler?: string;
  schedulerOptions?: Record<string, unknown>;
  updated?: string;
  builtin?: boolean;
  /** Files the type ships with (read-only here; packs and `etude type import` set them). */
  assetFiles?: { name: string; size: number; hash: string }[];
}

export interface TypeSummary {
  id: string;
  name: string;
  description: string;
  builtin: boolean;
  /** A type with this id ships with Etude. */
  shipped: boolean;
  /** Shipped, but replaced by the user's own version (can be reset). */
  edited: boolean;
  updated: string;
  items: number;
  /** Archived items using the type: hidden from its item count, but they keep it from being deleted. */
  archived: number;
  grader: string;
  /** Folder path in the Types page ("A::B"), "" when the type isn't in a folder. */
  folder: string;
  /** Asset files the type ships with. */
  assetFiles: { name: string; size: number }[];
  /** The cards each item makes (["main"] for one). */
  faces: string[];
  /** The type's own scheduler (e.g. "drill"), null for the deck's. */
  scheduler: string | null;
  /** false: the card shows its own result, without Correct / Not quite. */
  showVerdict: boolean;
}
