export interface ConceptRow {
  concept: string;
  depth: number;
  needs: string[];
  cards: number;
  mastered: number;
  inProgress: boolean;
  state: "mastered" | "in-progress" | "unlocked" | "locked";
  missing: string[];
}

export interface ConceptMap {
  deck: string;
  prerequisites: boolean;
  concepts: ConceptRow[];
  cycles: string[][];
  danglingNeeds: string[];
}

export interface LevelState {
  index: number;
  tag: string;
  progress: number;
  checkPassed: boolean;
  done: boolean;
  nextOpen: boolean;
}

export type LearnerSummary =
  | { deck: string; adaptive: false }
  | {
      deck: string;
      adaptive: true;
      root: string;
      settings: { adaptiveChallenge: boolean; adaptivePace: boolean; targetSuccess: number; minutesPerDay: number; levels: { tag: string; check?: string }[] };
      skills: {
        skill: string;
        answers: number;
        success: number | null;
        ability: number | null;
        typical: number | null;
        level: LevelState | null;
        placement: { probes: number; done: boolean; frontier: string; revised: boolean; checks: { done: number; passed: number } } | null;
      }[];
      known: { items: number; assumed: number };
      pace: { value: number; base: number; youngRetention: number | null; minutesPerDay: number | null; reason: string } | null;
    };

export interface PracticeMetric {
  key: string;
  label: string;
  unit: string;
  better: "higher" | "lower";
  digits: number;
  first: number | null;
  last: number | null;
  best: number | null;
  mean: number | null;
  points: { at: string; value: number }[];
}

export interface PracticeCard {
  cardId: number;
  itemId: string;
  deck: string;
  type: string;
  title: string;
  scheduler: string;
  sessions: number;
  metrics: PracticeMetric[];
  days: { day: string; sessions: number }[];
}

export type LibraryStats = Pick<Stats, "today" | "days" | "streak" | "forecast">;

export interface Stats {
  cards: { total: number; new: number; learning: number; review: number; mature: number };
  /** Pass rate on review-state cards over the requested window. */
  retention: number | null;
  /** Pass rate on review-state cards over the last 30 days. */
  trueRetention: { days: number; reviewed: number; passed: number; rate: number | null };
  recall: number | null;
  /** `reviews` are rated answers; `runs` are a drill's unrated ones. */
  days: { day: string; reviews: number; again: number; runs: number; ms: number }[];
  forecast: { day: string; due: number }[];
  overdue: number;
  tags: { tag: string; cards: number; recall: number }[];
  /** Every tag with its ancestors; recall is over seen cards, null when none are seen. */
  tagTree: { tag: string; depth: number; direct: boolean; cards: number; seen: number; recall: number | null }[];
  /** Each deck's own cards (not its subdecks): FSRS states, recall over seen cards, due before tomorrow, script-scheduled cards. */
  decks?: StatsDeck[];
  today: { day: string; reviews: number; again: number; runs: number; ms: number; new: number };
  ratings: { again: number; hard: number; good: number; easy: number };
  verdicts: { correct: number; partial: number; incorrect: number; ungraded: number };
  streak: number;
  bestStreak: number;
  stability: { upTo: number | null; cards: number }[];
  recallBins: number[];
  difficulty: number[];
  curve: { days: number; recall: number }[];
  desiredRetention: number;
  hours: { hour: number; reviews: number; rated: number; passed: number }[];
  weeks: { reviews: number; reviewed: number; passed: number; ms: number; rate: number | null }[];
  window: { days: number; from: string; to: string };
  deadline: string | null;
  deadlineMargin: number;
  scheduler: string | null;
  schedulers: StatsScheduler[];
  practice: PracticeCard[];
}

export interface StatsDeck {
  deck: string;
  cards: number;
  new: number;
  learning: number;
  review: number;
  mature: number;
  seen: number;
  recall: number | null;
  due: number;
  scripted: number;
}

/** One scheduler's cards in a Stats scope. */
export interface StatsScheduler {
  id: string;
  name: string;
  /** fsrs: memory model. rated: a script with Again/Hard/Good/Easy. drill: a script without ratings. */
  kind: "fsrs" | "rated" | "drill";
  decks: string[];
  cards: number;
  new: number;
  /** rated/fsrs: due before tomorrow. drill: ready right now. */
  due: number;
  answers: number;
  rated: number;
  passed: number;
  passRate: number | null;
  /** Cards counted by a value of the scheduler's state (its `stats.groupBy`), e.g. Leitner boxes. */
  groups: { label: string; bins: { key: string; cards: number }[]; other: number } | null;
}
