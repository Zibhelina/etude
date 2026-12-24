// Shared shapes for the engine, the server and the web client.

export type FieldKind = "markdown" | "text" | "number" | "boolean" | "list" | "json" | "code" | "html";

export interface FieldSpec {
  name: string;
  kind: FieldKind;
  label?: string;
  description?: string;
  required?: boolean;
  /** Private fields never reach the card before an answer is graded. */
  private?: boolean;
  default?: unknown;
  /** Hint for editors: a structured form for common JSON shapes. */
  editor?: "choices" | "pairs" | "parts" | "occlusion";
  /** For `code` fields: the language to highlight, or `field:<name>` to read it from another field. */
  language?: string;
}

export interface Template {
  html: string;
  css?: string;
  js?: string;
}

/** How a deck or subdeck opens: the normal study queue, a built-in catalog, a card type's home, or a custom home template. */
export type DeckHomeSpec = "queue" | "catalog" | { type: string } | Template;

/** How an answer becomes a score. */
export type GraderSpec =
  | { kind: "self" }
  | { kind: "script"; code: string }
  | { kind: "ai"; vision?: boolean; instructions?: string }
  | { kind: "hybrid"; code: string; vision?: boolean; instructions?: string };

export interface CardTypeDef {
  id: string;
  name: string;
  description?: string;
  /** Each face becomes its own scheduled card (e.g. forward and reverse). */
  faces?: string[];
  /**
   * Body of `function (fields)` returning the faces this item has, a subset of `faces`.
   * Without it every item gets every face.
   */
  facesWhen?: string;
  fields: FieldSpec[];
  /**
   * The field that names an item in lists (Browse, search results). Without it, the first public
   * markdown field, then the first other public text field without a default (one with a default is
   * a setting). Studying never shows a private one.
   */
  titleField?: string;
  /** Body of `function (fields, face, rng)` returning `{ view, key }`. Runs sandboxed on the server. */
  prepare?: string;
  template: Template;
  grader: GraderSpec;
  /** Default instructions for AI grading of this type (lowest layer of the cascade). */
  instructions?: string;
  /**
   * Body of `function (view, key, fields, rng)` returning an example answer, in the shape the
   * card's `getAnswer` produces. Watch mode shows it, graded, so a reader sees how the card works.
   */
  demo?: string;
  /**
   * Show "Correct / Not quite" and the grader's feedback after an answer. Default true. Off for cards
   * whose result is a measurement (a typing test), where the card's own result screen says it all.
   */
  showVerdict?: boolean;
  /**
   * The card is made to fill one screen, like a game: the study page shows it in focus mode (no header,
   * no idle bottom bar) and tells it the screen's height (`etude.screen`). Default false.
   */
  fitScreen?: boolean;
  /**
   * Faces that come first: while an item's card on one of these faces is new and not suspended, the item's
   * other new cards wait (a lesson before its exercises). Quick checks and placement probes don't wait.
   */
  leadFaces?: string[];
  /**
   * Numbers the grader puts in `details` that are worth tracking over time (WPM, accuracy...).
   * Practice decks chart them. Without it, every top-level numeric detail is tracked.
   */
  metrics?: MetricSpec[];
  /**
   * The scheduler this type's cards use when their deck doesn't pick one (a typing test: "drill").
   * A deck, its preset or a parent deck that sets `scheduler` wins, FSRS included.
   */
  scheduler?: string;
  /** Default settings for `scheduler`; a deck's `schedulerOptions` override them key by key. */
  schedulerOptions?: Record<string, unknown>;
  /**
   * Optional default Deck Home for decks whose cards use this type ("catalog", or a custom sandboxed
   * home.html/css/js view). A deck's own `home` setting always wins (and never inherits down to subdecks).
   */
  home?: "catalog" | Template;
  /**
   * Files shipped once with the type, `{ name: base64 }`. Cards load them with `etude.asset(name)`.
   * Stored apart from the definition; omitted on save means "keep the stored ones".
   */
  assets?: Record<string, string>;
  /** The skill each face trains (`{ read: "reading", listen: "listening" }`), for adaptive decks. Faces left out train "general". */
  skills?: Record<string, string>;
  /**
   * The score an answer needs to pass, for types whose scores give partial credit (a share of characters
   * right, stars). On adaptive decks it decides what passed, and the skill estimates count passes, so
   * `_p` is the chance an answer passes. Without it an unrated answer passes at the deck's target success.
   */
  passAt?: number;
  /**
   * A list field whose entries are interchangeable variants (sentences, contexts). On adaptive decks
   * each entry gets `_p` (predicted success), `_known` (share of its `requires` items the learner
   * knows), `_seen` and `_difficulty` before prepare runs.
   */
  variants?: VariantSpec;
}

export interface VariantSpec {
  field: string;
  /** Key of each entry's stable id. Default "id". */
  id?: string;
  /** Key of each entry's list of item ids it relies on. Default "requires". */
  requires?: string;
  /** Key of each entry's prior difficulty, 0 (easy) to 1 (hard). Default "difficulty". */
  difficulty?: string;
}

export interface MetricSpec {
  /** Key in the grade's `details` (dots reach nested values), or `score`. */
  key: string;
  label?: string;
  unit?: string;
  /** Which way is progress. Default higher. */
  better?: "higher" | "lower";
  digits?: number;
}

/**
 * When a card comes back. FSRS is built in; any other scheduler is a script, like a grader.
 * `schedule` is the body of `function (card, attempt, options, ctx)` returning `{ due, state }`.
 */
export interface SchedulerDef {
  id: string;
  name: string;
  description?: string;
  /** Offer Again/Hard/Good/Easy after an answer. Off: the result itself is what's recorded, and the learner picks Again or Next. */
  ratings?: boolean;
  /** Settings a deck can give this scheduler, shown in the deck's Options. */
  options?: SchedulerOption[];
  /** What Stats can show about the cards' state: `groupBy` names a value in the state the script returns (dots reach nested ones), e.g. Leitner's `box`. */
  stats?: SchedulerStats;
  schedule: string;
}

export interface SchedulerStats {
  groupBy: string;
  /** What one group is called, e.g. "Box". */
  label?: string;
}

export interface SchedulerOption {
  name: string;
  kind: "number" | "boolean" | "text";
  label?: string;
  description?: string;
  default?: unknown;
  min?: number;
  max?: number;
  /** Unit shown after a number, e.g. "days". */
  suffix?: string;
}

export interface PresetConfig {
  desiredRetention: number;
  learningSteps: string[];
  relearningSteps: string[];
  maximumInterval: number;
  enableFuzz: boolean;
  enableShortTerm: boolean;
  /** FSRS-6 weights; omitted means the published defaults. */
  weights?: number[];
  newPerDay: number;
  /**
   * Separate daily limits for new cards on some faces, by face name, within `newPerDay`: `{ t1: 5 }`
   * introduces at most 5 new t1 cards a day. Faces without one share `newPerDay`. Layers merge face by
   * face; `null` drops a limit inherited from a preset or parent deck.
   */
  newPerFace: Record<string, number | null>;
  reviewsPerDay: number;
  newOrder: "added" | "added-desc" | "random" | "deck";
  reviewOrder: "due" | "retrievability" | "retrievability-desc" | "random";
  /** Show new cards between reviews ("mix"), before them, or after them. */
  newMix: "mix" | "first" | "last";
  /** When false, remaining new cards today cannot exceed remaining review budget. */
  newCardsIgnoreReviewLimit: boolean;
  /** Deck-only temporary daily limit override for one study day (YYYY-MM-DD). Never inherited by subdecks. */
  todayLimits?: { day: string; newPerDay?: number | null; reviewsPerDay?: number | null } | null;
  /** Number of review lapses before a card is flagged as a leech (0 disables leech detection). */
  leechThreshold: number;
  /** What happens when a card becomes a leech: tag only, or tag and suspend. */
  leechAction: "tag" | "suspend";
  /** Maximum answer time recorded per review, in seconds (0 = uncapped). */
  maxAnswerSeconds: number;
  /** Automatically play audio on cards in this deck. */
  audioAutoplay: boolean;
  /** Ignore reviews older than this ISO date/timestamp when optimizing FSRS weights. */
  optimizeIgnoreBefore?: string | null;
  /** Per-weekday workload multipliers for Sun=0..Sat=6, each in [0, 1] (null = normal every day). */
  easyDays?: number[] | null;
  /** Spread scheduled reviews across lighter days within the FSRS fuzz window. */
  enableLoadBalance: boolean;
  /** Exam mode: no card is scheduled past this moment minus `deadlineMargin` hours. */
  deadline?: string | null;
  deadlineMargin: number;
  /** Score thresholds that turn a graded score into a suggested rating. */
  autoRate: { good: number; hard: number };
  /** After grading, apply the suggested rating without waiting for confirmation. */
  autoApply: boolean;
  /** Once a card is reviewed, hide its new siblings (other faces of the same item) until tomorrow. */
  burySiblings: boolean;
  /** The same for siblings in review. */
  buryReviewSiblings: boolean;
  /** "watch": a tour deck. Every card is shown once with an example answer and nothing is scheduled. */
  mode: "study" | "watch";
  /** Own deck home ("queue" default, "catalog", `{ type }`, or custom template). Never inherited from parent decks. */
  home?: DeckHomeSpec;
  /** Which scheduler decides when cards come back: "fsrs" (spaced repetition) or another scheduler's id. */
  scheduler: string;
  /** Settings for a non-FSRS scheduler, by option name. */
  schedulerOptions: Record<string, unknown>;
  /** Card types get a `learner` argument and can choose easier or harder variants. Off: `learner` is null. */
  adaptiveChallenge: boolean;
  /** The day's new-card limit follows recent success and study time, between `newPerDayMin` and `newPerDayMax`. */
  adaptivePace: boolean;
  /**
   * Share of answers that should pass when practice sets the challenge, and what the adaptive pace holds a drill's
   * young runs to. A drill's run passes at its type's `passAt`, else at this score. Null: the desired retention.
   */
  targetSuccess: number | null;
  /** Study time the adaptive pace aims for. */
  minutesPerDay: number;
  newPerDayMin: number;
  newPerDayMax: number;
  /** Ordered levels by tag (`level::1`, `level::2`...), each with an optional tag for its level check. */
  levels: LevelSpec[];
  /** Share of a level's cards that must be stable before the next level's new cards start to appear. */
  levelAdvanceAt: number;
  /** Share of new cards taken from the next level once it opens. */
  levelMix: number;
  /** Quick checks after a placement: earlier cards it judged known, offered on top of `newPerDay`. */
  quickChecksPerDay: number;
  /** New cards wait until the concepts their item `needs::` are mastered, and come in prerequisite order. */
  prerequisites: boolean;
  /** A card is mastered when it's in review and its last this-many answers passed. */
  masteryStreak: number;
  /** Share of a concept's cards that must be mastered for the concept to be. */
  masteryShare: number;
  /** While this many concepts are in progress, new cards come only from them. 0: no limit. */
  conceptsInProgress: number;
  /** Leave out a due review when a card that needs its concept was just answered correctly. */
  implicitReviews: boolean;
}

export interface LevelSpec {
  tag: string;
  check?: string;
}

export const DEFAULT_PRESET: PresetConfig = {
  desiredRetention: 0.9,
  learningSteps: ["1m", "10m"],
  relearningSteps: ["10m"],
  maximumInterval: 36500,
  enableFuzz: true,
  enableShortTerm: true,
  newPerDay: 20,
  newPerFace: {},
  reviewsPerDay: 200,
  newOrder: "added",
  reviewOrder: "due",
  newMix: "mix",
  newCardsIgnoreReviewLimit: true,
  todayLimits: null,
  leechThreshold: 8,
  leechAction: "tag",
  maxAnswerSeconds: 60,
  audioAutoplay: true,
  optimizeIgnoreBefore: null,
  easyDays: null,
  enableLoadBalance: false,
  deadline: null,
  deadlineMargin: 12,
  autoRate: { good: 0.95, hard: 0.5 },
  autoApply: false,
  burySiblings: true,
  buryReviewSiblings: false,
  mode: "study",
  scheduler: "fsrs",
  schedulerOptions: {},
  adaptiveChallenge: false,
  adaptivePace: false,
  targetSuccess: null,
  minutesPerDay: 20,
  newPerDayMin: 5,
  newPerDayMax: 25,
  levels: [],
  levelAdvanceAt: 0.8,
  levelMix: 0.2,
  quickChecksPerDay: 30,
  prerequisites: false,
  masteryStreak: 1,
  masteryShare: 1,
  conceptsInProgress: 2,
  implicitReviews: false,
};

export interface Preset {
  id: string;
  name: string;
  config: Partial<PresetConfig>;
}

export type DeckSkinSlot = "card" | "square" | "banner";
export type DeckSkinBundle = Partial<Record<DeckSkinSlot, string>>;

export interface Deck {
  id: number;
  name: string;
  presetId: string | null;
  config: Partial<PresetConfig> & { skin?: string | null; skinBundle?: DeckSkinBundle | null };
  description: string;
  instructions: string;
  archived: boolean;
  /** Order among sibling decks (null: unordered, after the ordered ones, by name). */
  position: number | null;
  /** The deck's picture in the Library: `art:<id>` (a built-in illustration), `emoji:<emoji>`, or null for none. */
  icon: string | null;
}

export interface Item {
  id: string;
  type: string;
  deck: string;
  fields: Record<string, unknown>;
  tags: string[];
  source: string;
  notes: string;
  archived: boolean;
  created: string;
  updated: string;
}

export const State = { New: 0, Learning: 1, Review: 2, Relearning: 3 } as const;
export type StateValue = (typeof State)[keyof typeof State];
export const STATE_NAMES = ["new", "learning", "review", "relearning"] as const;

export interface CardRow {
  id: number;
  item_id: string;
  face: string;
  state: number;
  due: string;
  stability: number;
  difficulty: number;
  elapsed_days: number;
  scheduled_days: number;
  reps: number;
  lapses: number;
  learning_steps: number;
  last_review: string | null;
  suspended: number;
  buried_until: string | null;
  /** State owned by a non-FSRS scheduler (JSON), null for FSRS cards. */
  sched_state?: string | null;
}

export type Rating = 1 | 2 | 3 | 4;
export const RATING_NAMES: Record<Rating, string> = { 1: "again", 2: "hard", 3: "good", 4: "easy" };

export type Verdict = "correct" | "partial" | "incorrect" | "ungraded";

export interface Grade {
  /** 0..1, or null when the learner rates themselves. */
  score: number | null;
  verdict: Verdict;
  feedback?: string;
  /** Type-specific marks a template can show inline (per part, per option...). */
  details?: unknown;
  suggested: Rating | null;
  confidence?: number;
  /** `example`: a recorded grade shown in watch mode, not one made for this answer. */
  grader: { kind: string; model?: string; ms?: number; cost?: number; error?: string; example?: boolean };
  /** The grader asked for another try instead of grading: the hint is shown and nothing is recorded. */
  retry?: { hint: string };
  /** On adaptive decks: what was chosen for this showing and why, as of when it was shown. */
  adaptive?: AdaptiveChoice;
}

/** What prepare returns as `retry`: when a grader may ask for another try, and how the hint is shown. */
export interface RetrySpec {
  /** For AI graders: when to ask for another try instead of grading. Without it, only a script grader can. */
  when?: string;
  /** Text the hint must never show, such as the expected answer: each one is replaced by "…". */
  conceal?: string[];
  /** The hint as shown, with `{hint}` for the grader's text. Default `{hint}`. */
  format?: string;
  /** An optional text field the hint is saved to, so later showings can include it. */
  hintField?: string;
}

export interface AdaptiveChoice {
  asOf: string;
  skill: string;
  variant?: string;
  /** The variant's prior difficulty, 0 to 1, so later estimates can start from it. */
  difficulty?: number;
  /** What the answer was for (teach, measure, practice). Teaching answers don't feed the skill estimates. */
  goal?: "teach" | "measure" | "practice";
  reason?: string;
  /** A placement probe: the session it belongs to (`true` from before sessions had names). */
  placement?: string | boolean;
  /** A quick check after a placement. */
  quickCheck?: boolean;
}

export interface Prepared {
  view: Record<string, unknown>;
  key: Record<string, unknown>;
  seed: number;
  /** Set when prepare returned `grader: "self"`: this variant is revealed and self-rated, whatever the type's grader. */
  selfGraded?: boolean;
  /** From prepare: how this showing may ask for another try. Stays on the server. */
  retry?: RetrySpec;
  /** Set on adaptive decks: what prepare chose, from the learner it was given. */
  adaptive?: AdaptiveChoice;
}
