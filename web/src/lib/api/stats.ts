import type { Scope } from "./types/study";
import type { ConceptMap, LearnerSummary, LibraryStats, Stats } from "./types/stats";
import { call, qs } from "./client";

export const statsApi = {
  stats: (s: Scope, days = 30) => call<Stats>("GET", `/api/stats${qs({ deck: s.deck, q: s.q, days })}`),
  libraryStats: (days = 14) => call<LibraryStats>("GET", `/api/stats/library${qs({ days })}`),
  skills: (deck: string) => call<LearnerSummary>("GET", `/api/stats/skills${qs({ deck })}`),
  concepts: (deck: string) => call<ConceptMap>("GET", `/api/stats/concepts${qs({ deck })}`),
};
