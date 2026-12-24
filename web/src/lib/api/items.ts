import type { ItemReceipt } from "../composer";
import type { Scope } from "./types/study";
import type { SearchRow, ItemEditProposal, StoredMedia, ItemDetail, ItemWrite, PackImportReport, AnkiImportReport } from "./types/items";
import { call, qs } from "./client";
import { refreshQueueBadge } from "@/lib/home";
import { withApiToken } from "../transport";

function createItem(id: string, item: ItemWrite & { expectedDeckId?: number | null }) {
  return call<ItemReceipt>("POST", "/api/items", { ...item, id, createOnly: true });
}

function saveItem(id: string, item: ItemWrite & { createOnly: true }): Promise<ItemReceipt>;
function saveItem(id: string, item: ItemWrite & { tags: string[]; createOnly?: false }): Promise<{ result: string; item: ItemDetail }>;
function saveItem(id: string, item: ItemWrite & { createOnly?: boolean }) {
  return item.createOnly ? createItem(id, item) : call<{ result: string; item: ItemDetail }>("PUT", `/api/items/${encodeURIComponent(id)}`, item);
}

export const itemsApi = {
  uploadMedia: (file: File) => call<StoredMedia>("POST", `/api/media${qs({ name: file.name })}`, undefined, file),
  importMedia: (path: string) => call<StoredMedia>("POST", "/api/media/import", { path }),
  search: (q: string, opts: { limit?: number; offset?: number; order?: string; reverse?: boolean } = {}) => call<{ total: number; rows: SearchRow[] }>("GET", `/api/items${qs({ q, ...opts, reverse: opts.reverse ? 1 : undefined })}`),
  item: (id: string) => call<ItemDetail>("GET", `/api/items/${encodeURIComponent(id)}`),
  createItem,
  saveItem,
  suggestItemEdit: (id: string, instruction: string, fields: Record<string, unknown>) => call<ItemEditProposal>("POST", `/api/items/${encodeURIComponent(id)}/ai-edit`, { instruction, fields }),
  previewItem: (id: string, seed: number, face = "main") => call<{ view: Record<string, unknown>; key: Record<string, unknown>; seed: number }>("POST", `/api/items/${encodeURIComponent(id)}/preview`, { seed, face }),
  bulkItems: (action: string, ids: string[], extra: Record<string, unknown> = {}) => call("POST", "/api/items-bulk", { action, ids, ...extra }).then(refreshQueueBadge),
  bulkCards: (action: string, cardIds: number[]) => call("POST", "/api/cards-bulk", { action, cardIds }).then(refreshQueueBadge),
  /** Buries cards or whole notes; returns only newly buried ids so Undo preserves existing burials. */
  buryCards: (cardIds: number[], note: boolean) => call<{ count: number; cardIds: number[] }>("POST", "/api/cards-bulk", { action: note ? "bury-note" : "bury", cardIds }),
  suspendCards: (cardIds: number[], note: boolean) => call<{ count: number; cardIds: number[] }>("POST", "/api/cards-bulk", { action: note ? "suspend-note" : "suspend", cardIds }),
  tags: () => call<{ tag: string; items: number; instructions: string | null; description: string | null }[]>("GET", "/api/tags"),
  saveTag: (tag: string, instructions: string, description = "") => call("PUT", "/api/tags", { tag, instructions, description }),
  renameTag: (from: string, to: string) => call("POST", "/api/tags/rename", { from, to }),
  importPack: (pack: unknown, dryRun = false) => call<PackImportReport>("POST", `/api/import${dryRun ? "?dryRun=1" : ""}`, pack),
  /** The package is the request body; the flags ride in the query. */
  importAnki: (pkg: Blob, opts: { dryRun?: boolean; scheduling?: boolean; deckPrefix?: string } = {}) =>
    call<AnkiImportReport>(
      "POST",
      `/api/anki/import${qs({ dryRun: opts.dryRun ? 1 : undefined, scheduling: opts.scheduling === false ? 0 : undefined, deckPrefix: opts.deckPrefix })}`,
      undefined,
      pkg,
    ),
  exportUrl: (s: Scope) => withApiToken(`/api/export${qs({ deck: s.deck, q: s.q })}`),
};
