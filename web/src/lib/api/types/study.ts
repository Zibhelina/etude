export type Rating = 1 | 2 | 3 | 4;

export type Verdict = "correct" | "partial" | "incorrect" | "ungraded";

export interface Grade {
  score: number | null;
  verdict: Verdict;
  /** Compare the submitted response with the key and ask the learner to rate it. */
  selfReview?: true;
  noAi?: true;
  feedback?: string;
  details?: unknown;
  suggested: Rating | null;
  confidence?: number;
  /** `example`: a recorded grade shown in watch mode, not one made for this answer. */
  grader: { kind: string; model?: string; ms?: number; cost?: number; error?: string; example?: boolean };
  retry?: { hint: string };
  /** On adaptive decks: what was picked for this showing and why. */
  adaptive?: { asOf: string; skill: string; variant?: string; reason?: string; placement?: string | boolean; quickCheck?: boolean };
}

export interface Counts {
  new: number;
  learning: number;
  learningSoon: number;
  review: number;
  doneToday: number;
  nextDue: string | null;
  /** New cards waiting for a needed concept (prerequisites on). */
  locked?: number;
  /** Due reviews left out because a dependent card's right answer exercised them. */
  credited?: number;
  /** The unmet concepts holding back the most locked cards. */
  unlockWith?: string[];
}

export interface WatchEntry {
  cardId: number;
  itemId: string;
  type: string;
  deck: string;
  title: string;
}

export interface StudyCard {
  cardId: number;
  itemId: string;
  face: string;
  type: string;
  typeVersion: string;
  deck: string;
  tags: string[];
  source: string;
  state: number;
  seed: number;
  view: Record<string, unknown>;
  intervals: Record<Rating, string>;
  scheduler: { id: string; name: string; ratings: boolean; next: string | null };
  grader: string;
  showVerdict: boolean;
  /** The card fills one screen, like a game (the type's `fitScreen`): study shows it in focus mode. */
  fitScreen: boolean;
  audioAutoplay: boolean;
  maxAnswerSeconds: number;
  generated: boolean;
  title: string;
  /** Adaptive decks: when the learner estimates were taken; sent back on submit. */
  asOf?: string;
  /** The placement session this card was shown for. */
  placement?: string;
  quickCheck?: boolean;
  /** Scheduler-computed progress (`cards.sched_state`), replayed from its attempt log. */
  progress?: unknown;
  /** The Market deck this card came from (its slug): study offers "Report a problem with this card". */
  market?: string;
}

export interface Scope {
  /** Only these cards from the normal queue. An empty list means none. */
  allowedCardIds?: number[];
  deck?: string;
  q?: string;
  /** Study ahead: nothing has to be due. */
  ahead?: boolean;
  /** Placement on an adaptive deck, by session: only probes that find the learner's level. */
  placement?: string;
  /** Warm-up mode for returning learners: pauses new cards and orders by descending retrievability. */
  warmup?: boolean;
  /** Optional cap on review cards served in this queue. */
  limit?: number;
  /** Pause new cards for this session. */
  noNew?: boolean;
  /** Review sort override. */
  order?: "retrievability";
}

export interface OptimizeResult {
  source: { kind: "preset"; id: string } | { kind: "deck"; name: string };
  decks: string[];
  cards: number;
  reviews: number;
  items: number;
  current: number[] | null;
  weights: number[];
  before: { logLoss: number; rmse: number };
  after: { logLoss: number; rmse: number };
  better: boolean;
  applied: boolean;
  rescheduled?: number;
}
