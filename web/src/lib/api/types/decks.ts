export interface PresetConfig {
  desiredRetention: number;
  learningSteps: string[];
  relearningSteps: string[];
  maximumInterval: number;
  enableFuzz: boolean;
  enableShortTerm: boolean;
  weights?: number[];
  newPerDay: number;
  /** A face's own daily limit for new cards, within newPerDay. `null` drops an inherited one. */
  newPerFace: Record<string, number | null>;
  reviewsPerDay: number;
  newOrder: "added" | "added-desc" | "random" | "deck";
  reviewOrder: "due" | "retrievability" | "retrievability-desc" | "random";
  newMix: "mix" | "first" | "last";
  newCardsIgnoreReviewLimit: boolean;
  todayLimits?: { day: string; newPerDay?: number | null; reviewsPerDay?: number | null } | null;
  leechThreshold: number;
  leechAction: "tag" | "suspend";
  maxAnswerSeconds: number;
  audioAutoplay: boolean;
  optimizeIgnoreBefore?: string | null;
  easyDays?: number[] | null;
  enableLoadBalance: boolean;
  deadline?: string | null;
  deadlineMargin: number;
  autoRate: { good: number; hard: number };
  autoApply: boolean;
  burySiblings: boolean;
  buryReviewSiblings: boolean;
  /** "watch": a tour deck, shown card by card with example answers and never scheduled. */
  mode: "study" | "watch";
  /** Own deck home ("queue" default, "catalog", `{ type }`, or custom template). Never inherited from parent decks. */
  home?: DeckHomeSpec;
  /** Who decides when cards come back: "fsrs" or a scheduler id. */
  scheduler: string;
  schedulerOptions: Record<string, unknown>;
  adaptiveChallenge: boolean;
  adaptivePace: boolean;
  /** Practice aims for this share of right answers; null follows desiredRetention. */
  targetSuccess: number | null;
  minutesPerDay: number;
  newPerDayMin: number;
  newPerDayMax: number;
  levels: { tag: string; check?: string }[];
  levelAdvanceAt: number;
  levelMix: number;
  quickChecksPerDay: number;
  prerequisites: boolean;
  masteryStreak: number;
  masteryShare: number;
  conceptsInProgress: number;
  implicitReviews: boolean;
}

export interface SchedulerOption {
  name: string;
  kind: "number" | "boolean" | "text";
  label?: string;
  description?: string;
  default?: unknown;
  min?: number;
  max?: number;
  suffix?: string;
}

/** A deck with its settings resolved, and the card types in it that pick their own scheduler. */
export type DeckDetail = DeckNode & {
  resolved: PresetConfig;
  inherited: PresetConfig;
  presetBase: PresetConfig;
  typeSchedulers: { type: string; name: string; scheduler: string; cards: number }[];
};

export interface SchedulerSummary {
  id: string;
  name: string;
  description: string;
  ratings: boolean;
  options: SchedulerOption[];
  builtin: boolean;
  script: boolean;
  decks: number;
}

export type DeckHomeSpec = "queue" | "catalog" | { type: string } | { html: string; css?: string; js?: string };

export interface DeckHomeSubdeck {
  name: string;
  title: string;
  icon: string | null;
  description: string;
  home: "queue" | "catalog" | "custom";
  mode: "study" | "watch";
  cards: number;
  unseen: number;
  new: number;
  learning: number;
  learningSoon?: number;
  review: number;
  doneToday: number;
}

export interface DeckHomeData {
  deck: {
    name: string;
    title: string;
    parent: string | null;
    description: string;
    icon: string | null;
    mode: "study" | "watch";
    home: "queue" | "catalog" | "custom";
    homeSource: "deck" | "type" | "default";
    typeId: string | null;
  };
  subdecks: DeckHomeSubdeck[];
  cards: {
    cardId: number;
    itemId: string;
    face: string;
    type: string;
    title: string;
    fields: Record<string, unknown>;
    tags: string[];
    state: number;
    due: string;
    reps: number;
    lapses: number;
    lastReview: string | null;
    progress: unknown;
    suspended: boolean;
    buried: boolean;
  }[];
  stats: {
    totalCards: number;
    dueCount: number;
    newCount: number;
    learningCount: number;
    reviewCount: number;
    doneToday: number;
    totalReps: number;
  };
}

export type DeckSkinSlot = "card" | "square" | "banner";
export type DeckSkinBundle = Partial<Record<DeckSkinSlot, string>>;

export interface DeckNode {
  /** Contains bundled example cards. Never infer this from a translated deck name. */
  examples?: boolean;
  id: number;
  name: string;
  presetId: string | null;
  config: Partial<PresetConfig> & { skin?: string | null; skinBundle?: DeckSkinBundle | null };
  description: string;
  instructions: string;
  position: number | null;
  archived: boolean;
  depth: number;
  cards: number;
  unseen: number;
  new: number;
  learning: number;
  learningSoon: number;
  review: number;
  doneToday: number;
  nextDue: string | null;
  deadline: string | null;
  mode: "study" | "watch";
  home?: "queue" | "catalog" | "custom";
  /** `art:<id>`, `emoji:<emoji>` or null. */
  icon: string | null;
}

/** An archived deck with its subdecks folded in (GET /api/decks/archive). */
export interface ArchivedDeck {
  id: number;
  name: string;
  icon: string | null;
  cards: number;
  studied: number;
  recall: number | null;
  lastReview: string | null;
  due: number;
  subdecks: { name: string; cards: number }[];
  curve: { days: number; recall: number }[];
}

export interface DeckFace {
  face: string;
  types: { id: string; name: string }[];
  cards: number;
  new: number;
}

export interface Preset {
  id: string;
  name: string;
  config: Partial<PresetConfig>;
}
