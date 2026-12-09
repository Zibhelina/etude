export interface StudyCountsInput {
  new: number;
  learning: number;
  learningSoon: number;
  review: number;
}

export interface StudyRemaining {
  new: number;
  learning: number;
  review: number;
  total: number;
}

/**
 * Counts shown during an active study session.
 * Includes learning cards within the learn-ahead window (`learningSoon`) because `next()`
 * serves them once nothing else is due, so the counter and progress bar stay consistent.
 */
export function studyRemainingCounts(counts: StudyCountsInput | null | undefined): StudyRemaining {
  if (!counts) return { new: 0, learning: 0, review: 0, total: 0 };
  const learning = Math.max(counts.learning, counts.learningSoon);
  return {
    new: counts.new,
    learning,
    review: counts.review,
    total: counts.new + learning + counts.review,
  };
}
