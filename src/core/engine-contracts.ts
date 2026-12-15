import type { AcpAgentDef } from "./acp-agents.ts";
import type { AdaptContext } from "./adaptive.ts";
import type { AgentProfile, HarnessPresetId } from "./agent-profiles.ts";
import type { ChatProvider } from "./ai.ts";
import type { ChatGptStatus } from "./chatgpt.ts";
import type { Db } from "./db.ts";
import type { Settings, SettingsPatch } from "./engine-settings.ts";
import type { Folders } from "./folders.ts";
import type { CardRow, CardTypeDef, Deck, DeckHomeSpec, Grade, Item, Prepared, Preset, PresetConfig, Rating, SchedulerDef } from "./model.ts";
import type { InboxNotification, NotificationInput, NotificationQuery } from "./notifications.ts";
import type { Notes } from "./notes.ts";
import type { Fit } from "./optimize.ts";
import type { Compiled } from "./query.ts";

/** A card on a face its item's type no longer makes. */
export interface LeftoverCard {
  cardId: number;
  itemId: string;
  type: string;
  face: string;
  reviews: number;
}

export interface LeftoverReport {
  cards: number;
  /** Cards with at least one review, and how many reviews they hold: history that goes with them. */
  reviewed: number;
  reviews: number;
  faces: { type: string; typeName: string; face: string; cards: number; reviews: number }[];
}

export interface StudyScope {
  /** Queue only: intersect after scheduling and daily limits. An empty list selects nothing. */
  allowedCardIds?: number[];
  deck?: string;
  query?: string;
  /** Study ahead: nothing has to be due. Every card in the scope is in the queue, soonest due first, with no daily limits. Ratings are real reviews. */
  ahead?: boolean;
  /**
   * A placement on an adaptive deck: only probes that find the learner's level. The value names the
   * session (any text); a new session starts afresh and the latest one is the one that counts.
   */
  placement?: string | boolean;
  /** Warm-up mode for returning learners: pauses new cards, orders due reviews by descending retrievability, and caps the session batch. */
  warmup?: boolean;
  /** Cap the number of review cards returned in the queue (used by warmup sessions). */
  limit?: number;
  /** Pause new cards for this session. */
  noNew?: boolean;
  /** Override review ordering ("retrievability" sorts highest FSRS retrievability first). */
  order?: "retrievability";
}

export type WeightsSource = { kind: "preset"; id: string } | { kind: "deck"; name: string } | { kind: "defaults" };

export interface OptimizeResult {
  /** Where the weights live, and where `apply` saves them. */
  source: WeightsSource;
  /** Every deck that shares them, whose history was used. */
  decks: string[];
  cards: number;
  reviews: number;
  /** Training samples fsrs-rs built from the reviews. */
  items: number;
  current: number[] | null;
  weights: number[];
  before: Fit;
  after: Fit;
  better: boolean;
  applied: boolean;
  rescheduled?: number;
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
  /** Who decides when the card comes back. `ratings: false`: no Again/Hard/Good/Easy, the result is what's recorded and `next` is when it returns. */
  scheduler: { id: string; name: string; ratings: boolean; next: string | null };
  /** How this card is graded: "self" cards show a reveal button instead of Submit. */
  grader: string;
  /** Show the verdict and feedback after an answer (the type's `showVerdict`). */
  showVerdict: boolean;
  /** The card fills one screen, like a game (the type's `fitScreen`): study shows it in focus mode. */
  fitScreen: boolean;
  /** Whether audio on this card should play automatically (resolved from deck/preset/settings). */
  audioAutoplay: boolean;
  /** Maximum answer timer/recording cap in seconds for this card (0 = uncapped). */
  maxAnswerSeconds: number;
  generated: boolean;
  /** One-line plain-text label (for lists and summaries). */
  title: string;
  /** On adaptive decks: the moment the learner estimates were taken. Pass it back when submitting. */
  asOf?: string;
  /** The placement session this card was shown for. */
  placement?: string;
  quickCheck?: boolean;
  /** Scheduler-computed progress for this card (`cards.sched_state`), replayed from its attempt log. */
  progress?: unknown;
  /** The Market deck this card came from (its slug): the study screen offers "Report a problem with this card". */
  market?: string;
}
/** A card as the study queue reads it. */
export type QueueRow = CardRow & { ord: number; deck: string; type: string };
export type QueueAnswer = { id: number; face: string; state: number };

/** The cards a deck scope can study and today's answers, read once for many decks (see `queueSource`). */
export interface QueueSource {
  at: Date;
  cards(deck: string): QueueRow[];
  answers(deck: string): (QueueAnswer & { deck: string })[];
  byDay: Map<string, boolean>;
}

export interface QueueResult {
  learning: QueueRow[];
  reviews: QueueRow[];
  news: QueueRow[];
  doneNew: number;
  doneRev: number;
  cfg: PresetConfig;
  nowIso: string;
  nextLater: string | null;
  ahead: boolean;
  locked: number;
  credited: number;
  unlockWith: string[];
}

interface Counts {
  new: number;
  learning: number;
  learningSoon: number;
  review: number;
  doneToday: number;
  nextDue: string | null;
  locked: number;
  credited: number;
  unlockWith?: string[];
}

export type StoredType = CardTypeDef & { updated: string; builtin: boolean };
export type ResolvedHome = { kind: "queue" | "catalog" | "custom"; spec: DeckHomeSpec; typeId: string | null; source: "deck" | "type" | "default" };
type ResolvedDeck = Deck & { resolved: PresetConfig; inherited: PresetConfig; presetBase: PresetConfig };
export type StudyGrade = Grade & { selfReview?: true; noAi?: true };
type PreparedCard = Prepared & { fields: Record<string, unknown> };
type GradeOptions = { noAi?: boolean; asOf?: string; placement?: string | boolean };

type InboxUpdate = { ok: boolean; unread: number };
export interface NotificationCapabilities {
  sendNotification(input: NotificationInput): InboxNotification;
  listNotifications(query?: NotificationQuery): InboxNotification[];
  unreadNotificationCount(): number;
  markNotificationRead(id: string): InboxUpdate;
  markAllNotificationsRead(): InboxUpdate;
  dismissNotification(id: string): InboxUpdate;
  clearNotifications(): InboxUpdate;
}

interface Storage { readonly db: Db }
interface SettingsReader { settings(): Settings }
export interface EngineSettingsWriter extends SettingsReader { updateSettings(patch: SettingsPatch): Settings }
export interface TypeReader { type(id: string): StoredType }
interface CardConfig { cardConfig(deck: string, type: string): PresetConfig }
interface DeckConfig { configFor(deck: string, opts?: { excludeOwn?: boolean; excludePreset?: boolean }): PresetConfig }
interface DeckReader extends DeckConfig {
  deck(nameOrId: string | number): ResolvedDeck;
  preset(id: string): Preset;
}
interface DayBoundary { nextDayStart(at?: Date, hour?: number): Date }
interface SearchCompiler { compileSearch(query: string): Compiled }
interface Leftovers { leftoverCards(opts?: { type?: string; face?: string }): LeftoverCard[] }
interface Faces { facesFor(def: CardTypeDef, fields: Record<string, unknown>): string[] }
export type ItemInput = Partial<Item> & Pick<Item, "id" | "type" | "deck" | "fields">;
interface ItemWriter {
  item(id: string): Item;
  upsertItem(input: ItemInput): "created" | "updated" | "unchanged";
}
interface CardPresenter {
  titleOf(type: string, fields: Record<string, unknown>): string;
  present(id: number, seed?: number, opts?: { placement?: string | boolean }): StudyCard;
}
interface MediaReader { readMediaFile(file: string): Uint8Array | null }

export interface QueueReader extends Storage { dayStart(at?: Date, hour?: number): Date }
export type QueueSourceCapabilities = DeckConfig & SearchCompiler;
export type FaceCapabilities = Storage & TypeReader & Leftovers & Faces;
export type SearchCapabilities = Storage & TypeReader & DayBoundary & Leftovers & SearchCompiler & CardConfig;

export interface QueueCapabilities extends QueueReader, SettingsReader, DayBoundary, DeckConfig, CardConfig, TypeReader, CardPresenter {
  queue(scope: StudyScope, src?: QueueSource): QueueResult;
}

export interface SchedulerCapabilities extends QueueReader, SettingsReader, CardConfig, DeckConfig {
  scheduler(id: string): SchedulerDef;
}

export interface ReplayCapabilities extends Storage, SettingsReader, CardConfig {
  studyDay(at?: Date, hour?: number): string;
}

export interface ReviewCapabilities extends Storage, CardConfig, DayBoundary {
  replaySyncedCards(scope: Map<number, [string, string] | null>): void;
}

export interface ConfigCapabilities extends Storage, SettingsReader, TypeReader, DeckReader, CardConfig {
  weightsSource(deck: string): WeightsSource;
  savePreset(preset: Preset): Preset;
  updateDeck(name: string, patch: Pick<Deck, "config">): void;
}

export interface DeckCapabilities extends Storage, DeckReader, TypeReader {
  readonly notes: Pick<Notes, "liveBoards">;
  readonly folders: Pick<Folders, "databaseTasks">;
  renameDeck(from: string, to: string): number;
  ensureDeck(name: string): number;
  reorderDecks(parent: string, order: string[]): string[];
  deckUsage(name: string): { items: number; cards: number };
  resolveDeckHome(name: string): ResolvedHome;
  deckTree(opts: { archived: boolean }): (Deck & Counts & { cards: number; unseen: number; home: ResolvedHome["kind"]; mode: PresetConfig["mode"] })[];
  counts(scope: StudyScope, src?: QueueSource): Counts;
}

export interface ItemCapabilities extends Storage, SettingsReader, TypeReader, DayBoundary, CardConfig, Faces, ItemWriter {
  ensureDeck(name: string): number;
}

export interface TypeCapabilities extends Storage, EngineSettingsWriter, TypeReader {
  createTypeFolder(path: string): string;
  listTypeFolders(): string[];
  saveTypeReport(def: CardTypeDef): { type: CardTypeDef };
  typeAssetData(id: string): Record<string, string>;
  typeUsage(id: string): { items: number; archived: number; cards: number; reviews: number };
  resetTypePrefs(id: string): Record<string, unknown>;
}

export interface AddAgentProfileOptions {
  makeDefault?: boolean;
  clipsChecked?: boolean;
  copiedAgent?: AcpAgentDef;
}

export interface ProfileCapabilities extends EngineSettingsWriter, MediaReader {
  agentProfile(id: string): AgentProfile;
  addAgentProfile(input: Partial<AgentProfile>, opts?: AddAgentProfileOptions): AgentProfile;
  toggleAgentHarness(id: string, harness: HarnessPresetId, opts: { enabled: boolean; hermesProfile?: string }): AgentProfile;
}

export interface AiAccessCapabilities extends EngineSettingsWriter {
  readonly home: string;
  readonly requireAiConsent: boolean;
  providerReady(provider: ChatProvider | null | undefined, images?: boolean): boolean;
  chatgptStatus(): ChatGptStatus;
  aiConsentStatus(): {
    required: boolean;
    providers: { id: string; name: string; for: ("grading" | "assistant")[]; ready: boolean; agreed: string | null }[];
    agreed: Record<string, string>;
  };
}

export interface GradingCapabilities extends Storage, SettingsReader, DeckConfig, CardConfig, TypeReader, CardPresenter, ItemWriter, MediaReader {
  readonly mediaDir: string;
  readonly requireAiConsent: boolean;
  gradingReady(provider: ChatProvider | null | undefined, images?: boolean): boolean;
  adaptContext(id: number, asOf: string, opts?: { placement?: string | boolean }): AdaptContext | null;
  prepare(id: string, face: string, seed: number, adapt?: AdaptContext | null): PreparedCard;
  grade(id: number, seed: number, answer: unknown, opts: GradeOptions): Promise<{ grade: StudyGrade; prep: PreparedCard; adapt: AdaptContext | null }>;
  submit(id: number, seed: number, answer: unknown, opts: GradeOptions & { practice?: boolean }): Promise<{
    attemptId: number | null; grade: StudyGrade; key: Record<string, unknown>; retry: { hint: string; view: Record<string, unknown> } | null;
  }>;
  rate(id: number, rating: Rating | 0, opts: { attemptId: number; durationMs?: number; practice?: boolean }): { reviewId: number; due: string; state: number };
}
