import { navigate } from "./router";
import { api, type Counts, type StudyCard } from "./api";
import { studyRemainingCounts } from "./study-counts";

const PREFIX = "etude.study.batch.";
const GUIDE = "etude.study.guide";
const LAST = "etude.study.lastReview";
const validId = (id: number) => Number.isSafeInteger(id) && id > 0;

interface Review { cardId: number; reviewId: number }
export interface StudyBatch {
  token: string;
  deck: string;
  cardIds: number[];
  firstReview: boolean;
  continuing: boolean;
  history: (Review & { continuing: boolean; due: string | null })[];
}

export const batchDeckUrl = (deck: string, add = false) =>
  deck ? `/deck?${new URLSearchParams({ name: deck, ...(add ? { add: "1" } : {}) })}` : "/?library=1";

/** Only a short opaque key travels through history (including Notebook pane routes). */
export function startBatch(deck: string, cardIds: number[], firstReview: boolean): void {
  const token = Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, "0")).join("");
  const batch: StudyBatch = { token, deck, cardIds: [...new Set(cardIds)], firstReview, continuing: false, history: [] };
  if (!deck || !batch.cardIds.length || batch.cardIds.length > 1000 || !batch.cardIds.every(validId) || !saveBatch(batch)) {
    navigate(batchDeckUrl(deck));
    return;
  }
  navigate(`/study?${new URLSearchParams({ deck, batch: token })}`);
}

export function saveBatch(batch: StudyBatch): boolean {
  try {
    sessionStorage.setItem(PREFIX + batch.token, JSON.stringify(batch));
    return true;
  } catch {
    // Do not let a reload replay an old first pass after a quota error.
    try { sessionStorage.removeItem(PREFIX + batch.token); } catch {}
    return false;
  }
}

export function readBatch(token: string, deck?: string): StudyBatch | null {
  if (!deck || !/^[a-f0-9]{32}$/.test(token)) return null;
  try {
    const b: StudyBatch = JSON.parse(sessionStorage.getItem(PREFIX + token) ?? "null");
    if (!b || b.token !== token || b.deck !== deck || typeof b.firstReview !== "boolean" || typeof b.continuing !== "boolean") return null;
    if (!Array.isArray(b.cardIds) || !b.cardIds.length || b.cardIds.length > 1000 || !b.cardIds.every(validId)) return null;
    const ids = new Set(b.cardIds);
    if (ids.size !== b.cardIds.length || (b.continuing && ids.size === 1)) return null;
    if (!Array.isArray(b.history) || !b.history.every((r) => ids.has(r.cardId) && validId(r.reviewId) && typeof r.continuing === "boolean" && (r.due === null || typeof r.due === "string"))) return null;
    return b;
  } catch { return null; }
}

export function reviewed(batch: StudyBatch) {
  return new Set(batch.history.map((r) => r.cardId));
}

/** Never use a starting card, practice or ahead to simulate a bounded queue. */
export async function batchNext(batch: StudyBatch, exclude?: number): Promise<{ card: StudyCard | null; counts: Counts | null }> {
  const { deck, cardIds, continuing } = batch;
  const seen = reviewed(batch);
  const allowedCardIds = continuing ? cardIds : cardIds.filter((id) => !seen.has(id));
  if (allowedCardIds.length) {
    const next = await api.next({ deck, allowedCardIds }, exclude);
    if (!next?.counts || (next.card !== null && !allowedCardIds.includes(next.card.cardId))) throw new Error("Invalid scoped queue");
    if (next.card || continuing || !seen.size) return next;
  }
  // End of the first pass. Ask only whether repeats are possible; never fetch one before Continue.
  return { card: null, counts: cardIds.length === 1 ? null : await api.counts({ deck, allowedCardIds: cardIds }) };
}

export async function batchEligible(batch: StudyBatch, cardId: number) {
  if (!batch.cardIds.includes(cardId) || (!batch.continuing && reviewed(batch).has(cardId))) return false;
  const counts = await api.counts({ deck: batch.deck, allowedCardIds: [cardId] });
  return studyRemainingCounts(counts).total > 0;
}

// Guide progress survives the one-card receipt and later sessions. Only the first
// successful rating of a distinct card consumes a caption (not a repeat or drill).
export function guideReviews(): Review[] | null {
  try {
    const rows = JSON.parse(localStorage.getItem(GUIDE) ?? "null");
    if (Array.isArray(rows) && rows.length <= 2 && rows.every((r) => validId(r.cardId) && validId(r.reviewId))) return rows;
  } catch {}
  return null;
}

export function rememberReview(review: Review, guided: boolean) {
  try {
    localStorage.setItem(LAST, String(review.reviewId));
    if (!guided) return;
    const rows = guideReviews() ?? [];
    if (rows.length < 2 && !rows.some((r) => r.cardId === review.cardId)) localStorage.setItem(GUIDE, JSON.stringify([...rows, review]));
  } catch {}
}

export function lastReviewId() {
  try { return Number(localStorage.getItem(LAST)) || null; } catch { return null; }
}

export function forgetReview(cardId: number, reviewId: number | null, previous?: number) {
  try {
    if (previous) localStorage.setItem(LAST, String(previous));
    else localStorage.removeItem(LAST);
    const rows = guideReviews();
    if (rows) localStorage.setItem(GUIDE, JSON.stringify(rows.filter((r) => r.cardId !== cardId || r.reviewId !== reviewId)));
  } catch {}
}
