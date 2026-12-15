export interface StudyCountsInput {
  new: number;
  learning: number;
  learningSoon?: number;
  review: number;
}

export interface StudyRemaining {
  new: number;
  learning: number;
  review: number;
  total: number;
}

/**
 * Counts shown across Study, Home, and Decks.
 * Includes learning cards within the learn-ahead window (`learningSoon`) because `next()`
 * serves them once nothing else is due, so every screen and progress bar stays consistent.
 */
export function studyRemainingCounts(counts: StudyCountsInput | null | undefined): StudyRemaining {
  if (!counts) return { new: 0, learning: 0, review: 0, total: 0 };
  const learning = Math.max(counts.learning, counts.learningSoon ?? 0);
  return {
    new: counts.new,
    learning,
    review: counts.review,
    total: counts.new + learning + counts.review,
  };
}

export type ReceiptStatus = { kind: "reviewed" } | { kind: "ready"; ready: number };

/**
 * Evaluates a post-creation receipt's scoped card counts (`allowedCardIds`).
 * Once any card in the saved batch has been reviewed (`doneToday > 0`),
 * the "N cards added · Study these" nudge is stale and should clear.
 */
export function evaluateReceiptCounts(counts: StudyCountsInput & { doneToday?: number }): ReceiptStatus {
  if ((counts.doneToday ?? 0) > 0) return { kind: "reviewed" };
  return { kind: "ready", ready: studyRemainingCounts(counts).total };
}
