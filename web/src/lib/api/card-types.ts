import type { Grade } from "./types/study";
import type { LeftoverReport, CleanupReport, CardType, TypeSummary } from "./types/card-types";
import { call } from "./client";

export const cardTypesApi = {
  types: () => call<TypeSummary[]>("GET", "/api/types"),
  type: (id: string) => call<CardType>("GET", `/api/types/${encodeURIComponent(id)}`),
  /** `leftover`: cards on faces the saved type no longer makes (null when the definition didn't change). */
  saveType: (def: CardType) => call<CardType & { leftover: { cards: number; reviews: number } | null }>("PUT", `/api/types/${encodeURIComponent(def.id)}`, def),
  typePrefs: (id: string) => call<Record<string, unknown>>("GET", `/api/types/${encodeURIComponent(id)}/prefs`),
  setTypePref: (id: string, key: string, value: unknown) => call<Record<string, unknown>>("PUT", `/api/types/${encodeURIComponent(id)}/prefs`, { key, value }),
  resetTypePrefs: (id: string) => call<Record<string, unknown>>("DELETE", `/api/types/${encodeURIComponent(id)}/prefs`),
  typeLeftover: (id: string) => call<LeftoverReport>("GET", `/api/types/${encodeURIComponent(id)}/leftover`),
  cleanup: () => call<CleanupReport>("GET", "/api/cleanup"),
  deleteLeftoverCards: (only: { type?: string; face?: string } = {}) => call<{ cards: number; reviews: number }>("POST", "/api/cleanup/cards", only),
  deleteUnusedMedia: () => call<{ files: number; bytes: number }>("POST", "/api/cleanup/media", {}),
  /** `items`: also delete the items using the type (archived ones too), with their cards and history. */
  deleteType: (id: string, opts: { items?: boolean } = {}) => call<{ ok: true; items: number; cards: number; reviews: number }>("DELETE", `/api/types/${encodeURIComponent(id)}`, opts),
  typeDecks: (id: string) => call<{ deck: string; items: number; cards: number }[]>("GET", `/api/types/${encodeURIComponent(id)}/decks`),
  typeUsage: (id: string) => call<{ items: number; archived: number; cards: number; reviews: number }>("GET", `/api/types/${encodeURIComponent(id)}/usage`),
  typeFolders: () => call<string[]>("GET", "/api/type-folders"),
  createTypeFolder: (path: string) => call<{ path: string }>("POST", "/api/type-folders", { path }),
  renameTypeFolder: (from: string, to: string) => call<{ from: string; to: string }>("POST", "/api/type-folders/rename", { from, to }),
  deleteTypeFolder: (path: string) => call<{ deleted: string; moved: string[] }>("POST", "/api/type-folders/delete", { path }),
  moveType: (id: string, folder: string) => call<{ id: string; folder: string }>("POST", `/api/types/${encodeURIComponent(id)}/move`, { folder }),
  resetType: (id: string) => call<CardType>("POST", `/api/types/${encodeURIComponent(id)}/reset`, {}),
  previewType: (def: CardType, fields: Record<string, unknown>, opts: { seed?: number; face?: string; answer?: unknown } = {}) =>
    call<{ errors: string[]; view?: Record<string, unknown>; key?: Record<string, unknown>; grade?: Grade | null; seed?: number }>("POST", "/api/types-preview", { def, fields, ...opts }),
  frameHtml: (def: CardType) => call<{ html: string }>("POST", "/api/frame", { def }),
  frameDoc: (html: string) => call<{ url: string }>("POST", "/api/frame-doc", { html }),
};
