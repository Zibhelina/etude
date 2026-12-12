export type ItemReceipt = { deck: string; itemId: string; cardIds: number[]; created: boolean; deckId?: number };

/** getRandomValues works even on local HTTP origins without randomUUID. */
export function draftId() {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return "card." + Array.from(bytes, (n) => n.toString(16).padStart(2, "0")).join("");
}

export type Destination = { name: string; id: number | null };
export type Candidate = { name: string; id: number; mode: "study" | "watch"; archived: boolean; examples?: boolean };
export const normalized = (path: string) => path.split("::").map((s) => s.trim()).filter(Boolean).join("::");
export const samePath = (a: string, b: string) => normalized(a).toLowerCase() === normalized(b).toLowerCase();
export function archivedPath(path: string, decks: Candidate[]) {
  const name = normalized(path).toLowerCase();
  return decks.some((d) => d.archived && (name === d.name.toLowerCase() || name.startsWith(d.name.toLowerCase() + "::")));
}
export function destination(decks: Candidate[], fallback: string, explicit?: string, last?: Destination): Destination {
  const active = decks.filter((d) => !d.archived && d.mode === "study");
  const personal = active.filter((d) => !d.examples);
  const match = explicit ? active.find((d) => d.name === explicit)
    : active.find((d) => last && d.name === last.name && d.id === last.id) ?? (personal.length === 1 ? personal[0] : null);
  if (match) return { name: match.name, id: match.id };
  if (!explicit && !personal.length && !decks.some((d) => samePath(d.name, fallback))) return { name: fallback, id: null };
  return { name: "", id: null };
}

/** Count actual faces, never items. Keep the engine's request bound even for unusually large imports. */
export function receiptGroups(saved: ItemReceipt[]) {
  const byDeck = new Map<string, Set<number>>();
  for (const { deck, cardIds } of saved) {
    const ids = byDeck.get(deck) ?? new Set<number>();
    for (const id of cardIds) if (Number.isSafeInteger(id) && id > 0) ids.add(id);
    byDeck.set(deck, ids);
  }
  return [...byDeck].flatMap(([deck, ids]) => {
    const list = [...ids];
    return Array.from({ length: Math.ceil(list.length / 1000) }, (_, i) => ({ deck, cardIds: list.slice(i * 1000, i * 1000 + 1000) }));
  });
}

/** Commit one complete item at a time; an uncertain acknowledgement keeps its original key. */
export async function saveRows<T>(rows: T[], save: (row: T) => Promise<ItemReceipt>, acknowledge: (item: ItemReceipt) => void) {
  for (const [i, row] of rows.entries()) {
    try { acknowledge(await save(row)); }
    catch (error) { return { remaining: rows.slice(i), error }; }
  }
  return { remaining: [], error: null };
}
