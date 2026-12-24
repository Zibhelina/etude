import type { PresetConfig, DeckDetail, DeckHomeData, DeckNode, DeckSkinBundle, ArchivedDeck, DeckFace, Preset, SchedulerSummary } from "./types/decks";
import { call, qs } from "./client";
import { refreshQueueBadge } from "@/lib/home";

export const decksApi = {
  decks: (archived = false, opts?: { signal?: AbortSignal }) => call<DeckNode[]>("GET", `/api/decks${qs({ archived: archived ? 1 : undefined })}`, undefined, undefined, opts?.signal),
  archive: () => call<ArchivedDeck[]>("GET", "/api/decks/archive"),
  deckUsage: (name: string) => call<{ items: number; cards: number }>("GET", `/api/deck/usage${qs({ name })}`),
  setDeckArchived: (name: string, archived: boolean) => call<{ decks: string[]; archived: boolean }>("POST", `/api/deck/archive${qs({ name })}`, { archived, subdecks: true }).then(refreshQueueBadge),
  deck: (name: string) => call<DeckDetail>("GET", `/api/deck${qs({ name })}`),
  deckHome: (name: string) => call<DeckHomeData>("GET", `/api/decks/${encodeURIComponent(name)}/home`),
  deckTags: (deck: string) => call<{ tags: string[] }>("GET", `/api/decks/${encodeURIComponent(deck)}/tags`),
  /** The faces of the cards in a deck and its subdecks, with the types that make each and how many are new. */
  deckFaces: (name: string) => call<DeckFace[]>("GET", `/api/deck/faces${qs({ name })}`),
  createDeck: (name: string, createOnly = false) => call<DeckDetail>("POST", "/api/decks", { name, createOnly }),
  reorderDecks: (parent: string, order: string[]) => call<{ order: string[] }>("POST", "/api/decks/order", { parent, order }),
  moveDeck: (name: string, parent: string, index?: number) => call<DeckNode>("POST", "/api/decks/move", { name, parent, index }),
  updateDeck: (name: string, patch: Partial<{ name: string; presetId: string | null; config: DeckNode["config"]; description: string; instructions: string; archived: boolean; icon: string | null; skin: string | null; skinBundle: DeckSkinBundle | null }>) =>
    call<DeckNode & { resolved: PresetConfig }>("PATCH", `/api/deck${qs({ name })}`, patch),
  // Mutations must be JSON (the server refuses anything else), so body-less deletes send {}.
  deleteDeck: (name: string, items = false) => call("DELETE", `/api/deck${qs({ name })}`, { items }).then(refreshQueueBadge),
  presets: () => call<{ id: string; name: string; config: Partial<PresetConfig> }[]>("GET", "/api/presets"),
  savePreset: (id: string, name: string, config: Partial<PresetConfig>) => call<Preset>("PUT", `/api/presets/${encodeURIComponent(id)}`, { name, config }),
  deletePreset: (id: string) => call<{ ok: true }>("DELETE", `/api/presets/${encodeURIComponent(id)}`, {}),
  defaults: () => call<PresetConfig>("GET", "/api/defaults"),
  schedulers: () => call<SchedulerSummary[]>("GET", "/api/schedulers"),
};
