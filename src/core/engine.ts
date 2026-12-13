// The engine: one object that owns the database and every operation on it.
// The HTTP server and the CLI are thin layers over this class.
import { randomUUID } from "node:crypto";
import { chmodSync, existsSync, readFileSync, rmSync } from "node:fs";
import { importNotionZip, previewNotionZip, type NotionOptions } from "./notion-import.ts";
import { checkDoc, Notes } from "./notes.ts";
import { mergeItemEdit, type ItemEdit, type ItemEditBase } from "./item-edit.ts";
import { DatabaseStore } from "./database-store.ts";
import { CalendarStore } from "./calendar.ts";
import { pluginsFor } from "./plugins.ts";
import { Folders } from "./folders.ts";
import { buildAgenda, type Agenda } from "./agenda.ts";
import { agendaToIcs } from "./ics.ts";
import { FolderFiles } from "./sync/folder-files.ts";
import { installShareGuard } from "./share/local.ts";
import { homedir, tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Db, type Row } from "./db.ts";
import { EtudeError, deckIcon } from "./errors.ts";
export { EtudeError, deckIcon } from "./errors.ts";
import {
  DEFAULT_PRESET,
  type CardRow,
  type CardTypeDef,
  type Deck,
  type DeckHomeSpec,
  type SchedulerDef,
  type Grade,
  type AdaptiveChoice,
  type Item,
  type Prepared,
  type Preset,
  type PresetConfig,
  type Rating,
  type RetrySpec,
  type Template,
  type Verdict,
} from "./model.ts";
import { initSandbox, runScript, ScriptError } from "./sandbox.ts";
import { EnvKeyError, setEnvKey } from "./env-file.ts";
import { fieldDefaults, loadBuiltinTypes, validateFields, validateType, ITEM_ID, TITLE_KINDS, TYPE_ID } from "./types.ts";
import * as sched from "./scheduler.ts";
import {
  DAY_HORIZON,
  FSRS,
  FSRS_SUMMARY,
  loadBuiltinSchedulers,
  resolveOptions,
  runSchedule,
  SchedulerError,
  validateScheduler,
  type ScriptAttempt,
  type ScriptCard,
  type ScriptCtx,
} from "./schedulers.ts";
import { fitWeights, MIN_REVIEWS, OptimizerMissing, type Fit } from "./optimize.ts";
import type { Learner } from "./learner.ts";
import { Adaptive, annotateVariants, placementSession, variantPrior, type AdaptContext } from "./adaptive.ts";
import { Prereqs } from "./prereqs.ts";
import { canonicalJson, deckParts, hashString, interleave, parse, sameAuthor } from "./util.ts";
import { cardText, compile, isMediaRef, itemSearchText, QueryError, type Compiled } from "./query.ts";
import { ACP_PRESETS, checkAgents, freeAgentId, type AcpAgentDef } from "./acp-agents.ts";
import { checkProfile, checkProfiles, cleanCwd, clipFiles, clipProblem, HARNESS_PRESETS, harnessesOf, isModelRef, MINIMI_PROFILE, MINIMI_PROFILE_ID, pickToBrain, ProfileError, profileId, viaLabel, viaOf, type AgentClips, type AgentProfile, type HarnessPresetId } from "./agent-profiles.ts";
import { AGENT_EFFORTS, aiEditFields, aiFeedback, aiProviderId, aiProviderName, aiVerdict, AiError, DEFAULT_AI, type AiSettings, type ChatProvider, type GradingContext } from "./ai.ts";
import { AI_PROVIDER_ID, isLocalUrl } from "./ai-providers.ts";
import {
  beginChatGptLogin,
  chatGptEndpoints,
  chatGptLogout,
  chatGptStatus,
  importChatGptCredentials,
  listChatGptModels,
  readChatGptCredentials,
  type ChatGptEndpoints,
  type ChatGptLoginOptions,
  type ChatGptLogoutResult,
  type ChatGptModel,
  type ChatGptStatus,
} from "./chatgpt.ts";
import { ACCENTS, BUILTIN_THEMES, DEFAULT_ACCENT, DEFAULT_THEME, isAccent, MAX_CUSTOM_THEMES, ThemeError, builtinTheme, normalizeTheme, type Theme } from "./themes.ts";
import type { AssetInfo } from "./assets.ts";
import { DEFAULT_PRIVACY, type Privacy } from "./telemetry.ts";
import { buildFeedback, marketDeckFor, sendFeedback, type FeedbackInput } from "./feedback.ts";
import { muted } from "./sync/log.ts";
import { MINIMI_FACE_DEFAULT, MINIMI_FACES, MINIMI_MAX, type MinimiFace } from "./minimi.ts";
import { AvatarError, normalizeAvatar, type Avatar } from "./avatar.ts";
import { BannerError, normalizeBanner, type Banner } from "./banner.ts";
import {
  addOcclusion as addOcclusionMedia,
  deleteUnusedMedia as deleteUnusedMediaFiles,
  importMedia as importMediaFile,
  loadAnswerMedia,
  mediaInUse as findMediaInUse,
  readMediaFile as readStoredMediaFile,
  storeAnswerMedia,
  storeMedia as storeMediaFile,
  unusedMedia as findUnusedMedia,
  type MediaHost,
} from "./engine-media.ts";
import { archiveSummary as computeArchiveSummary, computeLibraryStats, computeStats, type LibraryStats, type StatsHost } from "./engine-stats.ts";
import {
  assetsChanged,
  assetsDiffer as typeAssetsDiffer,
  exportPack as exportCollectionPack,
  importAnki as importAnkiPackage,
  importPack as importCollectionPack,
  paidContent as computePaidContent,
  splitAssets,
  typeAsset as readTypeAsset,
  typeAssetData as readTypeAssetData,
  typeAssets as listTypeAssets,
  unchangedDelta as unchangedAssetDelta,
  writeAssets as writeTypeAssets,
  type AssetDelta,
  type PackHost,
} from "./engine-packs.ts";
export type { AssetDelta } from "./engine-packs.ts";

/** The card columns a canonical replay computes; the rest of a card comes from its registers. */
const REPLAY_FIELDS = ["state", "due", "stability", "difficulty", "elapsed_days", "scheduled_days", "reps", "lapses", "learning_steps", "last_review", "sched_state"];

/**
 * The collection is its owner's only: on a shared machine the default umask leaves files readable by everyone. The
 * database is 0600 (SQLite gives its -wal and -shm the database's mode), and the Etude home (keys, agent files) and the
 * media folder are 0700. Skipped on Windows, where these modes don't apply, and a no-op in the browser build.
 */
function keepPrivate(files: string[], dirs: string[]) {
  if (process.platform === "win32") return;
  for (const [list, mode] of [[files, 0o600], [dirs, 0o700]] as const) {
    for (const f of list) {
      try {
        if (existsSync(f)) chmodSync(f, mode);
      } catch {
        // Someone else's file, or a file system without modes: leave it.
      }
    }
  }
}

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
export const BUILTIN_TYPES_DIR = join(ROOT, "types");
export const BUILTIN_SCHEDULERS_DIR = join(ROOT, "schedulers");

const now = () => new Date();
/** How long a deck tree is reused while the collection doesn't change: its counts move as cards come due. */
const DECK_TREE_MS = 30_000;
/** A card as the study queue reads it. */
type QueueRow = CardRow & { ord: number; deck: string; type: string };
/** The cards a deck scope can study and today's answers, read once for many decks (see `queueSource`). */
type QueueSource = { at: Date; cards(deck: string): QueueRow[]; answers(deck: string): { id: number; face: string; state: number; deck: string }[]; byDay: Map<string, boolean> };
const clockValue = (n: unknown, max: number): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
const iso = (d = now()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

export const normDeck = (name: string) => deckParts(String(name ?? "").replace(/\u0000/g, "")).join("::");
export const normTag = (t: string) => t.trim().replace(/\s+/g, "-").split("::").filter(Boolean).join("::");

export interface Settings {
  ai: AiSettings;
  /** Hour (local time) at which a new study day starts. */
  dayStartHour: number;
  /** Learning cards due within this many minutes are shown when nothing else is left. */
  learnAheadMinutes: number;
  /** Default new cards introduced per study day for decks that don't set their own limit. */
  newPerDay: number;
  /** Default maximum due reviews scheduled per study day for decks that don't set their own limit. */
  reviewsPerDay: number;
  /** Default FSRS desired retention for decks that don't set their own. */
  desiredRetention: number;
  /** Default learning steps for decks that don't set their own. */
  learningSteps: string[];
  /** Default relearning steps for decks that don't set their own. */
  relearningSteps: string[];
  /** Default new-card ordering for decks that don't set their own. */
  newOrder: PresetConfig["newOrder"];
  /** Default review-card ordering for decks that don't set their own. */
  reviewOrder: PresetConfig["reviewOrder"];
  /** Default new/review interleaving for decks that don't set their own. */
  newMix: PresetConfig["newMix"];
  /** Default bury-new-siblings setting for decks that don't set their own. */
  burySiblings: boolean;
  /** Default bury-review-siblings setting for decks that don't set their own. */
  buryReviewSiblings: boolean;
  /** Default setting for whether new cards ignore the remaining review limit. */
  newCardsIgnoreReviewLimit: boolean;
  /** Default lapse count at which a card is marked as a leech (0 disables). */
  leechThreshold: number;
  /** Default leech action ("tag" or "suspend"). */
  leechAction: PresetConfig["leechAction"];
  /** Default maximum recorded answer duration in seconds (0 = uncapped). */
  maxAnswerSeconds: number;
  /** Default audio autoplay setting for decks that don't set their own. */
  audioAutoplay: boolean;
  /** Show scheduled interval labels on Again/Hard/Good/Easy buttons during study. */
  showButtonIntervals: boolean;
  /** Show remaining card counts during study. */
  showRemainingCount: boolean;
  /** Show an elapsed answer timer during study. */
  showCardTimer: boolean;
  /** Allow Space/Enter to reveal/answer cards in study mode. */
  spaceAnswersCard: boolean;
  /** Interrupt playing card audio when advancing or answering. */
  audioInterruptOnAnswer: boolean;
  /** Hide extra chrome during study for a minimal review screen. */
  minimalReviewChrome: boolean;
  /** Motion preference: follow OS ("system"), force reduced ("on"), or full motion ("off"). */
  reduceMotion: "system" | "on" | "off";
  /** Selected theme id: a built-in (see src/core/themes.ts) or one of `themes`. */
  theme: string;
  /** Custom themes. */
  themes: Theme[];
  /** Where the market is read from and published to; empty values mean the public market (src/core/market.ts). */
  market: { url: string; repo: string };
  /** What card types saved for themselves (`etude.setPref` in a card): type id → key → JSON value. */
  typePrefs: Record<string, Record<string, unknown>>;
  /** First-run setup: whether it was finished or skipped, and the comfort level picked there. */
  onboarding: Onboarding;
  /** Settings → Privacy: anonymous error reports (on) and usage counts (off). See src/core/telemetry.ts. */
  privacy: Privacy;
  /** Fun mode: Minimi, the mascot, sits in the corner and answers instead of the plain ε. */
  fun: boolean;
  /** Minimi's personality, written by the user. Empty keeps his usual one (src/core/minimi.ts). Only used in Fun mode. */
  minimi: string;
  /** The face Minimi wears around the app, one of MINIMI_FACES. */
  minimiFace: MinimiFace;
  /** Settings → Appearance: the accent painted over any theme (a preset id from ACCENTS or #rrggbb); null keeps the theme's own. */
  accent: string | null;
  /** Your picture (src/core/avatar.ts): a character, an emoji on a colour or a photo in the media; null shows your initial. */
  avatar: Avatar | null;
  /** The cover behind your picture (src/core/banner.ts): a colour/pattern preset or an image in the media; null follows your picture. */
  banner: Banner | null;
  /** Your name in the app (the sidebar, your initial). Empty falls back to the account's name or email. Up to 40 characters. */
  name: string;
  /** Vim keys (normal/insert/visual modes, motions, operators) in Notes' file editor. Off by default. */
  vim: boolean;
  /** Sounds: a pop when you tick a to-do in a Notebook page and a chime when a whole list is done. On by default. */
  sounds: boolean;
  /** Holidays: Minimi's Christmas outfit and the extras. auto = Nov 15 to Jan 6, on/off force it. */
  holiday: "auto" | "on" | "off";
  /** Holiday decorations: none, few (a garland and a holly sprig on today's session) or cozy (plus a warm glow). */
  holidayDecor: "none" | "few" | "cozy";
  /** Snow while the holidays are on (never on the study screen). Off by default. */
  holidaySnow: boolean;
  /** Who you talk to in Ask (src/core/agent-profiles.ts). Minimi first, always; his personality is `minimi`. */
  agentProfiles: AgentProfile[];
  /** The profile new chats and the corner use. */
  agentProfile: string;
  /** Market authors whose entries you hid (an entry's menu → Hide everything from…): their name as entries show it → when. Synced. */
  hiddenAuthors: Record<string, string>;
  /** AI providers you agreed to send cards and answers to (aiProviderId → when). In the iPhone app nothing goes to any other (requireAiConsent). This device's own, like `ai`. */
  aiConsent: Record<string, string>;
}

export const ONBOARDING_LEVELS = ["simple", "standard", "tinker"] as const;
export interface Onboarding {
  done: boolean;
  level: (typeof ONBOARDING_LEVELS)[number];
}

export const DEFAULT_SETTINGS: Settings = {
  ai: DEFAULT_AI,
  dayStartHour: 4,
  learnAheadMinutes: 20,
  newPerDay: DEFAULT_PRESET.newPerDay,
  reviewsPerDay: DEFAULT_PRESET.reviewsPerDay,
  desiredRetention: DEFAULT_PRESET.desiredRetention,
  learningSteps: [...DEFAULT_PRESET.learningSteps],
  relearningSteps: [...DEFAULT_PRESET.relearningSteps],
  newOrder: DEFAULT_PRESET.newOrder,
  reviewOrder: DEFAULT_PRESET.reviewOrder,
  newMix: DEFAULT_PRESET.newMix,
  burySiblings: DEFAULT_PRESET.burySiblings,
  buryReviewSiblings: DEFAULT_PRESET.buryReviewSiblings,
  newCardsIgnoreReviewLimit: DEFAULT_PRESET.newCardsIgnoreReviewLimit,
  leechThreshold: DEFAULT_PRESET.leechThreshold,
  leechAction: DEFAULT_PRESET.leechAction,
  maxAnswerSeconds: DEFAULT_PRESET.maxAnswerSeconds,
  audioAutoplay: DEFAULT_PRESET.audioAutoplay,
  showButtonIntervals: true,
  showRemainingCount: true,
  showCardTimer: false,
  spaceAnswersCard: true,
  audioInterruptOnAnswer: true,
  minimalReviewChrome: false,
  reduceMotion: "system",
  theme: DEFAULT_THEME,
  themes: [],
  market: { url: "", repo: "" },
  typePrefs: {},
  onboarding: { done: false, level: "standard" },
  privacy: DEFAULT_PRIVACY,
  fun: true,
  minimi: "",
  minimiFace: MINIMI_FACE_DEFAULT,
  accent: DEFAULT_ACCENT,
  avatar: null,
  banner: null,
  name: "",
  vim: false,
  sounds: true,
  holiday: "off",
  holidayDecor: "none",
  holidaySnow: false,
  agentProfiles: [MINIMI_PROFILE],
  agentProfile: MINIMI_PROFILE_ID,
  hiddenAuthors: {},
  aiConsent: {},
};

const plainRecord = (v: unknown): Record<string, string> => (v && typeof v === "object" && !Array.isArray(v) ? { ...(v as Record<string, string>) } : {});

/** Hidden Market authors: names as long as an entry's author can be, and a generous cap on how many. */
export const HIDDEN_AUTHOR_MAX = 100;
export const HIDDEN_AUTHORS_MAX = 500;

/** A Market author's name as it's kept: spaces collapsed, trimmed, 1 to HIDDEN_AUTHOR_MAX characters. */
export function authorName(v: unknown): string {
  const s = typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "";
  if (!s || [...s].length > HIDDEN_AUTHOR_MAX) throw new EtudeError(`an author's name is 1 to ${HIDDEN_AUTHOR_MAX} characters`);
  return s;
}

/** Checks hidden authors: name → when, one per name whatever its case. */
export function checkHiddenAuthors(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new EtudeError("hiddenAuthors must be an object of author name → when");
  const out: Record<string, string> = {};
  for (const [k, when] of Object.entries(v as Record<string, unknown>)) {
    const name = authorName(k);
    if (typeof when !== "string") throw new EtudeError(`hiddenAuthors.${name} must be a date`);
    if (!Object.keys(out).some((x) => sameAuthor(x, name))) out[name] = when;
  }
  if (Object.keys(out).length > HIDDEN_AUTHORS_MAX) throw new EtudeError(`at most ${HIDDEN_AUTHORS_MAX} hidden authors`);
  return out;
}

/** Checks AI consent: provider id → when. */
export function checkAiConsent(v: unknown): Record<string, string> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new EtudeError("aiConsent must be an object of provider → when");
  for (const [k, when] of Object.entries(v as Record<string, unknown>)) {
    if (!AI_PROVIDER_ID.test(k)) throw new EtudeError(`aiConsent: "${k.slice(0, 40)}" isn't a provider (chatgpt or a host name such as openrouter.ai)`);
    if (typeof when !== "string") throw new EtudeError(`aiConsent.${k} must be a date`);
  }
  return { ...(v as Record<string, string>) };
}

/** Card preferences: short keys, and a few KB per type, since they ride along in the synced settings. */
export const TYPE_PREF_KEY = /^[A-Za-z0-9_.-]{1,64}$/;
export const TYPE_PREFS_MAX_BYTES = 4096;

/** Checks card preferences: plain JSON objects per type id, short keys, at most TYPE_PREFS_MAX_BYTES per type. */
export function checkTypePrefs(v: unknown): Record<string, Record<string, unknown>> {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw new EtudeError("typePrefs must be an object of type id → preferences");
  const out: Record<string, Record<string, unknown>> = {};
  for (const [type, prefs] of Object.entries(v as Record<string, unknown>)) {
    if (!prefs || typeof prefs !== "object" || Array.isArray(prefs)) throw new EtudeError(`typePrefs.${type} must be an object`);
    for (const key of Object.keys(prefs)) if (!TYPE_PREF_KEY.test(key)) throw new EtudeError(`typePrefs.${type}: a preference key is 1 to 64 letters, digits, '_', '.' or '-'`);
    let json: string;
    try { json = JSON.stringify(prefs); } catch { throw new EtudeError(`typePrefs.${type} must be plain JSON`); }
    if (new TextEncoder().encode(json).length > TYPE_PREFS_MAX_BYTES) throw new EtudeError(`typePrefs.${type} is over ${TYPE_PREFS_MAX_BYTES} bytes`);
    if (Object.keys(prefs).length) out[type] = JSON.parse(json);
  }
  return out;
}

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

type ItemInput = Partial<Item> & Pick<Item, "id" | "type" | "deck" | "fields">;

type ReviewSnapshot = CardRow & {
  siblingBurial?: { until: string; previous: { face: string; buried_until: string | null }[] } | null;
};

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

type StudyGrade = Grade & { selfReview?: true; noAi?: true };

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

const TEX_SYMBOLS: Record<string, string> = { times: "×", cdot: "·", div: "÷", pm: "±", le: "≤", leq: "≤", ge: "≥", geq: "≥", ne: "≠", neq: "≠", approx: "≈", equiv: "≡", to: "→", rightarrow: "→", Rightarrow: "⇒", iff: "⇔", infty: "∞", partial: "∂", nabla: "∇", in: "∈", forall: "∀", exists: "∃", cup: "∪", cap: "∩", sum: "Σ", prod: "Π", int: "∫", sqrt: "√", ldots: "…", dots: "…", cdots: "⋯", circ: "°", deg: "°", flat: "♭", sharp: "♯", natural: "♮" };
const TEX_WORDS = new Set(["sin", "cos", "tan", "sec", "csc", "cot", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "ln", "log", "exp", "lim", "max", "min", "det", "gcd", "mod"]);
const GREEK_LETTERS: Record<string, string> = { alpha: "α", beta: "β", gamma: "γ", delta: "δ", epsilon: "ε", varepsilon: "ε", zeta: "ζ", eta: "η", theta: "θ", iota: "ι", kappa: "κ", lambda: "λ", mu: "μ", nu: "ν", xi: "ξ", pi: "π", rho: "ρ", sigma: "σ", tau: "τ", phi: "φ", varphi: "φ", chi: "χ", psi: "ψ", omega: "ω", Gamma: "Γ", Delta: "Δ", Theta: "Θ", Lambda: "Λ", Pi: "Π", Sigma: "Σ", Phi: "Φ", Psi: "Ψ", Omega: "Ω" };
const SUP: Record<string, string> = { "0": "⁰", "1": "¹", "2": "²", "3": "³", "4": "⁴", "5": "⁵", "6": "⁶", "7": "⁷", "8": "⁸", "9": "⁹", "+": "⁺", "-": "⁻", "n": "ⁿ", "i": "ⁱ" };
const SUB: Record<string, string> = { "0": "₀", "1": "₁", "2": "₂", "3": "₃", "4": "₄", "5": "₅", "6": "₆", "7": "₇", "8": "₈", "9": "₉", "+": "₊", "-": "₋" };
const script = (s: string, map: Record<string, string>, mark: string) => ([...s].every((c) => map[c]) ? [...s].map((c) => map[c]).join("") : mark === "_" ? `_${s}` : `^${s.length > 1 ? `(${s})` : s}`);

/** One-line plain text from markdown with math: $x^3 \sin x$ reads x³ sin x, cloze blanks show their answer. */
export function plainLabel(text: string): string {
  // Anki imports keep their HTML.
  return cardText(text)
    .replace(/```[\s\S]*?```/g, " [code] ")
    .replace(/^[ \t]*>+[ \t]?/gm, "")
    .replace(/\{\{([^}|:]+)[^}]*\}\}/g, "[$1]")
    .replace(/\\(?:text|mathrm|mathbf|operatorname|mathit)\{([^}]*)\}/g, "$1")
    .replace(/\\[dt]?frac\{((?:[^{}]|\{[^{}]*\})*)\}\{((?:[^{}]|\{[^{}]*\})*)\}/g, (_, a, b) => `${/^[\w\\]+$/.test(a) ? a : `(${a})`}/${/^[\w\\]+$/.test(b) ? b : `(${b})`}`)
    .replace(/\\sqrt\{([^{}]*)\}/g, (_, a) => `√${a.length > 1 ? `(${a})` : a}`)
    .replace(/\\(left|right|big|Big)\b/g, "")
    .replace(/\\(sum|prod|int)(_\{[^{}]*\}|_\w)?(\^\{[^{}]*\}|\^\w)?/g, (_, n) => TEX_SYMBOLS[n])
    .replace(/\\([a-zA-Z]+)/g, (_, n) => (TEX_WORDS.has(n) ? `${n} ` : GREEK_LETTERS[n] ?? TEX_SYMBOLS[n] ?? ""))
    .replace(/\^\{([^{}]*)\}|\^(\w)/g, (_, a, b) => script((a ?? b).trim(), SUP, "^"))
    .replace(/_\{([^{}]*)\}|_(\w)(?=\W|$)/g, (_, a, b) => script((a ?? b).trim(), SUB, "_"))
    .replace(/\\[,;! ]/g, " ")
    .replace(/[{}$]/g, "")
    .replace(/[*`#|]/g, "")
    .replace(/\s+([,.;:?!)])/g, "$1")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 160);
}

/**
 * The one-line label lists show for an item: the type's `titleField`, else its first public markdown
 * field, then its other public text fields, in the type's order. Fields with a default are settings
 * (a mode, a language), never picked automatically. `withPrivate` lets private fields in (Browse and
 * Stats); a card being studied never gets one.
 */
export function itemTitle(def: CardTypeDef | null, fields: Record<string, unknown>, withPrivate: boolean): string {
  const label = (v: unknown) => {
    const t = typeof v === "string" ? plainLabel(v) : "";
    return t && !isMediaRef(t) ? t : "";
  };
  if (!def) return Object.values(fields).map(label).find(Boolean) ?? "";
  const allowed = def.fields.filter((f) => TITLE_KINDS.has(f.kind) && (withPrivate || !f.private));
  const content = allowed.filter((f) => f.default === undefined);
  const order = [
    ...allowed.filter((f) => f.name === def.titleField),
    ...content.filter((f) => !f.private && f.kind === "markdown"),
    ...content.filter((f) => !f.private),
    ...content,
  ];
  for (const f of order) {
    const t = label(fields[f.name]);
    if (t) return t;
  }
  return "";
}

/**
 * An item's cards on faces its type no longer makes. None when those faces are unknown (`null`, a
 * failing `facesWhen`) or when the item would be left without a card.
 */
function leftoversOf<T extends { face: string }>(cards: T[], faces: string[] | null): T[] {
  if (!faces) return [];
  const gone = cards.filter((c) => !faces.includes(c.face));
  return gone.length === cards.length ? [] : gone;
}

/** Bump when `itemTitle` or `itemSearchText` change, so collections rebuild the stored columns on open. */
export { deckParts };

const ITEM_INDEX_VERSION = "2";


/** Checks what prepare returned as `retry`. */
function retrySpec(def: CardTypeDef, raw: unknown): RetrySpec {
  const bad = (why: string) => new EtudeError(`${def.id}/prepare: retry ${why}`);
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw bad("must be an object");
  const r = raw as Record<string, unknown>;
  const out: RetrySpec = {};
  if (r.when != null) {
    if (typeof r.when !== "string" || !r.when.trim() || r.when.length > 4000) throw bad("when must be text of up to 4000 characters");
    out.when = r.when.trim();
  }
  if (r.conceal != null) {
    const list = Array.isArray(r.conceal) ? r.conceal : [r.conceal];
    if (!list.every((x) => typeof x === "string")) throw bad("conceal must be text or a list of text");
    out.conceal = [...new Set((list as string[]).map((x) => x.trim()).filter(Boolean))];
  }
  if (r.format != null) {
    if (typeof r.format !== "string" || !r.format.includes("{hint}")) throw bad("format must be text containing {hint}");
    out.format = r.format;
  }
  if (r.hintField != null) {
    const f = def.fields.find((f) => f.name === r.hintField);
    if (!f || !["text", "markdown"].includes(f.kind) || f.required) throw bad("hintField must name an optional text field");
    out.hintField = f.name;
  }
  return out;
}

/** A grader's hint as shown: concealed text (with or without accents, any case) becomes "…", then the type's format applies. */
function retryHint(hint: string, spec: RetrySpec | undefined): string {
  let safe = hint.trim().normalize("NFC");
  for (const text of spec?.conceal ?? []) {
    const t = text.normalize("NFC");
    for (const variant of new Set([t, t.normalize("NFD").replace(/\p{M}/gu, "")])) {
      const escaped = variant.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      safe = safe.replace(new RegExp(`(?<![\\p{L}\\p{N}])${escaped}(?![\\p{L}\\p{N}])`, "giu"), "…");
    }
  }
  return (spec?.format ?? "{hint}").replace("{hint}", () => safe);
}

export class Etude {
  readonly db: Db;
  readonly mediaDir: string;
  readonly path: string;
  /** Where per-install files live (ChatGPT credentials): `$ETUDE_HOME`, default `~/.etude`. */
  readonly home: string;
  private typeCache = new Map<string, CardTypeDef>();
  private leftovers: { key: string; cards: LeftoverCard[] } | null = null;
  private readonly adaptive: Adaptive;
  readonly databases = new DatabaseStore(this, checkDoc);
  private notesStore: Notes | null = null;
  /** Notes (beta): pages in a tree of their own. */
  get notes(): Notes {
    if (!this.notesStore) {
      this.notesStore = new Notes(this.db);
      this.notesStore.mirrorDatabase = this.databases.mirror.bind(this.databases);
      // View-only shared folders refuse the user's writes, from the app, the CLI or an agent alike.
      installShareGuard(this.notesStore, this.db);
    }
    return this.notesStore;
  }
  previewNotionZip(bytes: Uint8Array) {
    return previewNotionZip(bytes);
  }
  importNotionZip(bytes: Uint8Array, options?: NotionOptions) {
    return importNotionZip(this, bytes, options);
  }
  private calendarStore: CalendarStore | null = null;
  /** Local-first calendars, recurring events, .ics import/export, subscriptions, and due-card forecasts. */
  get calendar(): CalendarStore {
    if (!this.calendarStore) {
      this.calendarStore = new CalendarStore(this.db, {
        dayStartHour: () => this.settings().dayStartHour,
        dueByDay: (deck, type, cache) => this.dueByDay(deck, type, cache),
        now,
      });
    }
    return this.calendarStore;
  }
  private foldersStore: Folders | null = null;
  /** Folders on this computer that the Notebook shows, read where they are (desktop and `etude serve`). */
  get folders(): Folders {
    if (!this.foldersStore) {
      const f = (this.foldersStore = new Folders(this.db, { mediaDir: this.mediaDir }));
      const sync = (this.folderSyncStore = new FolderFiles(this.db, f));
      f.mirrorDatabase = this.databases.mirror.bind(this.databases);
      f.databaseMoved = this.databases.moved.bind(this.databases);
      f.syncState = (id) => sync.stateOf(id);
      f.beforeClose = (id) => sync.assertNoneIn(id);
      f.afterMove = (from, to) => sync.moved(from, to);
    }
    return this.foldersStore;
  }
  private folderSyncStore: FolderFiles | null = null;
  /** The folders on this computer that Sync carries to the other devices, file by file (src/core/sync/folder-files.ts). */
  get folderSync(): FolderFiles {
    void this.folders;
    return this.folderSyncStore!;
  }
  private readonly prereqs: Prereqs;
  private deckRead?: {
    stamp: string;
    settings?: Settings;
    decks?: Map<string, Row>;
    presets?: Map<string, Row>;
    configs: Map<string, PresetConfig>;
    types: Map<string, ReturnType<Etude["type"]>>;
  };

  /** Share lookups only for the duration of a synchronous, read-only operation. Treat results as immutable. */
  withDeckRead<T>(fn: () => T): T {
    return this.readDecks(fn, true);
  }

  private readDecks<T>(fn: () => T, bulk: boolean, stamp?: string): T {
    if (this.deckRead) return fn();
    this.deckRead = { stamp: stamp ?? this.db.changeStamp(), configs: new Map(), types: new Map() };
    try {
      // A single study queue shouldn't need to fetch unrelated decks and presets.
      if (bulk) {
        this.deckRead.decks = new Map(this.db.all("SELECT * FROM decks").map((r) => [r.name, r]));
        this.deckRead.presets = new Map(this.db.all("SELECT id, config FROM presets").map((r) => [r.id, r]));
      }
      return fn();
    } finally {
      this.deckRead = undefined;
    }
  }
  private readonly mediaHost: MediaHost;
  private readonly statsHost: StatsHost;
  private readonly packHost: PackHost;

  private constructor(db: Db, mediaDir: string, path: string, home: string) {
    this.db = db;
    this.mediaDir = mediaDir;
    this.path = path;
    this.home = home;
    const deckHost = {
      db,
      changeStamp: () => this.deckRead?.stamp ?? db.changeStamp(),
      deckExists: (name: string) => this.deckRead?.decks?.has(name) ?? !!db.get("SELECT 1 FROM decks WHERE name = ?", name),
      configFor: (deck: string) => this.configFor(deck),
    };
    this.adaptive = new Adaptive({
      ...deckHost,
      cardConfig: (deck, type) => this.cardConfig(deck, type),
      type: (id) => this.type(id),
      scriptFor: (cfg) => this.scriptFor(cfg),
      cardWithDeck: (cardId) => this.cardWithDeck(cardId),
      deckName: (deck) => this.deckRow(deck).name,
      dayStartHour: () => this.settings().dayStartHour,
    });
    this.prereqs = new Prereqs(deckHost);
    this.mediaHost = {
      db,
      mediaDir,
      upsertItem: (input) => this.upsertItem(input),
      mediaMentions: (needles, look) => this.folders.mediaMentions(needles, look),
    };
    this.statsHost = {
      db,
      dayStartHour: () => this.settings().dayStartHour,
      dayStart: (at, hour) => this.dayStart(at, hour),
      nextDayStart: (at, hour) => this.nextDayStart(at, hour),
      orderedDecks: (includeArchived) => this.orderedDecks(includeArchived),
      deckFromRow: (r) => this.deckFromRow(r),
      configFor: (deck) => this.configFor(deck),
      cardConfig: (deck, type) => this.cardConfig(deck, type),
      scriptFor: (cfg) => this.scriptFor(cfg),
      dueByDay: (deck, type, cache) => this.dueByDay(deck, type, cache),
      type: (id) => this.type(id),
      titleOf: (typeId, fields, opts) => this.titleOf(typeId, fields, opts),
      scopeWhere: (scope) => this.scopeWhere(scope),
    };
    this.packHost = {
      db,
      mediaDir,
      dayStartHour: () => this.settings().dayStartHour,
      storeMedia: (name, data, opts) => this.storeMedia(name, data, opts),
      saveScheduler: (def) => this.saveScheduler(def),
      savePreset: (p) => this.savePreset(p),
      preset: (id) => this.preset(id),
      saveType: (def) => this.saveType(def),
      saveTypeReport: (def) => this.saveTypeReport(def),
      typeWithAssets: (id) => this.typeWithAssets(id),
      typeSchedulerLayer: (typeId) => this.typeSchedulerLayer(typeId),
      ensureDeck: (name) => this.ensureDeck(name),
      deckRow: (nameOrId) => this.deckRow(nameOrId),
      deckFromRow: (r) => this.deckFromRow(r),
      updateDeck: (nameOrId, patch) => this.updateDeck(nameOrId, patch),
      setTagMeta: (tag, meta) => this.setTagMeta(tag, meta),
      upsertItem: (input, opts) => this.upsertItem(input, opts),
      scopeWhere: (scope) => this.scopeWhere(scope),
    };
  }

  static async open(path: string, opts: { builtinTypesDir?: string; builtinSchedulersDir?: string; home?: string; requireAiConsent?: boolean } = {}): Promise<Etude> {
    await initSandbox();
    const db = await Db.open(path);
    try {
      const media = path === ":memory:" ? join(tmpdir(), `etude-media-${randomUUID()}`) : join(dirname(path), "media");
      const home = resolve(opts.home ?? process.env.ETUDE_HOME ?? join(homedir(), ".etude"));
      const e = new Etude(db, media, path, home);
      if (path === ":memory:") e.onClose(() => rmSync(media, { recursive: true, force: true }));
      e.requireAiConsent = !!opts.requireAiConsent;
      if (path !== ":memory:") keepPrivate([path, `${path}-wal`, `${path}-shm`], [home, media]);
      e.syncBuiltinTypes(opts.builtinTypesDir ?? BUILTIN_TYPES_DIR);
      e.syncBuiltinSchedulers(opts.builtinSchedulersDir ?? BUILTIN_SCHEDULERS_DIR);
      pluginsFor(e);
      // Rows saved by an older version (still running elsewhere, or restored) have blank titles and search text.
      e.reindexItems(db.get("SELECT value FROM meta WHERE key = 'item_index'")?.value === ITEM_INDEX_VERSION ? { blank: true } : {});
      return e;
    } catch (error) {
      db.close();
      throw error;
    }
  }

  close() {
    try {
      for (const fn of this.closing.splice(0)) {
        try {
          fn();
        } catch {}
      }
    } finally {
      this.db.close();
    }
  }
  private closing: (() => void)[] = [];
  /** Runs `fn` when the collection closes, before the database does (background work that should stop). */
  onClose(fn: () => void) {
    this.closing.push(fn);
  }

  /**
   * Drops in-memory caches and rebuilds the stored item columns, after the database was changed
   * underneath (an undo restore, which may come from a snapshot taken before those columns existed).
   */
  invalidateCaches(scope?: { items: Iterable<string> }) {
    this.deckTrees.clear();
    this.libraryStatsCache.clear();
    this.typeCache.clear();
    this.facesKnown.clear();
    this.leftovers = null;
    this.schedulerCache.clear();
    this.reindexItems(scope ? { ids: scope.items } : {});
  }

  /**
   * Rewrites the stored title and search text of every item (or only `type`'s items, only blank ones,
   * or only `ids`), for when what they derive from changed: a type's definition, or the derivation itself.
   */
  private reindexItems(scope: { type?: CardTypeDef; blank?: boolean; ids?: Iterable<string> } = {}) {
    const only = scope.type;
    const defs = new Map<string, CardTypeDef | null>(only ? [[only.id, only]] : []);
    const defFor = (id: string) => {
      if (!defs.has(id)) {
        let def: CardTypeDef | null = null;
        try {
          def = this.type(id);
        } catch {}
        defs.set(id, def);
      }
      return defs.get(id)!;
    };
    const rows = scope.ids
      ? [...scope.ids].flatMap((id) => this.db.all("SELECT id, type, fields, title, search FROM items WHERE id = ?", id))
      : only
        ? this.db.all("SELECT id, type, fields, title, search FROM items WHERE type = ?", only.id)
        : this.db.all(`SELECT id, type, fields, title, search FROM items${scope.blank ? " WHERE title = '' AND search = ''" : ""}`);
    const changed: [string, string, string][] = [];
    for (const r of rows) {
      const fields = parse<Record<string, unknown>>(r.fields, {});
      const title = itemTitle(defFor(r.type), fields, true);
      const search = itemSearchText(fields);
      if (title !== r.title || search !== r.search) changed.push([title, search, r.id]);
    }
    const all = !only && !scope.blank && !scope.ids;
    // Most opens change nothing; skip the write lock then.
    if (!changed.length && !all) return;
    this.db.tx(() => {
      for (const [title, search, id] of changed) this.db.run("UPDATE items SET title = ?, search = ? WHERE id = ?", title, search, id);
      if (all) this.db.run("INSERT INTO meta (key, value) VALUES ('item_index', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value", ITEM_INDEX_VERSION);
    });
  }

  /** A media file's bytes ("files/<sha>.<ext>"), or null when it isn't here or the path leaves the media folder. */
  readMediaFile(file: string): Uint8Array | null {
    return readStoredMediaFile(this.mediaDir, file);
  }

  /** Copies media into the collection. Identical content shares one file. */
  storeMedia(name: string, data: Uint8Array, opts: { dryRun?: boolean; attachment?: boolean } = {}) {
    return storeMediaFile(this.mediaDir, name, data, opts);
  }

  /**
   * Creates (or updates) an image occlusion item in one step: copies the image into media when it's
   * a local path, converts pixel boxes to fractions, then saves the item. `image` may also be an
   * existing `/media/...` URL. Dry runs store nothing.
   */
  addOcclusion(input: { image: string; boxes: unknown[]; deck: string; id?: string; px?: boolean; mode?: string; header?: string; extra?: string; tags?: string[]; source?: string; upsert?: boolean }, opts: { dryRun?: boolean } = {}) {
    return addOcclusionMedia(this.mediaHost, input, opts);
  }

  /** Imports a local file or file URL; the source is left intact. */
  importMedia(input: string, opts: { dryRun?: boolean } = {}) {
    return importMediaFile(this.mediaDir, input, opts);
  }

  /**
   * Files in the media folder that nothing in the collection names: no field, template, deck or tag
   * text, setting, past attempt or conversation, and no page in a folder the Notebook opens. Hidden files,
   * files without an extension, names starting with `_` (Anki's mark for files a template loads itself) and
   * files changed in the last hour (a paste whose card isn't saved yet) are always kept.
   */
  unusedMedia(): { path: string; bytes: number }[] {
    return findUnusedMedia(this.mediaHost);
  }

  /**
   * Which of these media files (paths inside the media folder) something here names: any row of the collection,
   * or a page, Markdown or web file in a folder the Notebook opens (its trash too). Null while one of those
   * folders can't be read (a drive not plugged in): its pages are unknown, so nothing may count as unused.
   */
  mediaInUse(files: string[]): ((file: string) => boolean) | null {
    return findMediaInUse(this.mediaHost, files);
  }

  /**
   * Deletes the media files `unusedMedia` finds. Nothing can bring them back: they aren't in database backups. On a
   * synced collection each one is also marked deleted for the other devices, which delete their copy unless they
   * still use it (then it comes back here).
   */
  deleteUnusedMedia(): { files: number; bytes: number } {
    return deleteUnusedMediaFiles(this.mediaHost);
  }

  // ---------------------------------------------------------------- settings

  /** Legacy collections retain the previous opt-out behavior, even when empty. */
  settingsDefaults(): Settings {
    const legacy = !this.db.isFreshInstall;
    return { ...DEFAULT_SETTINGS, fun: legacy, ai: { ...DEFAULT_AI, assistantEnabled: legacy, gradingEnabled: legacy, floatingAsk: legacy } };
  }

  settings(): Settings {
    return this.deckRead ? (this.deckRead.settings ??= this.readSettings()) : this.readSettings();
  }

  private readSettings(): Settings {
    const defaults = this.settingsDefaults();
    const s = this.db.setting<Partial<Settings>>("settings", {});
    const minimi = typeof s.minimi === "string" ? s.minimi : "";
    let profiles: AgentProfile[];
    try {
      profiles = checkProfiles(s.agentProfiles).map((p) => ({ ...p, personality: p.id === MINIMI_PROFILE_ID ? minimi : (p.personality ?? "") }));
    } catch {
      profiles = [{ ...MINIMI_PROFILE, personality: minimi }];
    }
    // Before agents had their own brains, Minimi ran on `ai.agent.model` (and its effort): that's his brain still.
    const old = s.ai?.agent;
    const mb = profiles[0].brain;
    if (mb.kind === "model" && mb.model === null && mb.effort === undefined && isModelRef(old?.model)) profiles[0] = { ...profiles[0], brain: { kind: "model", model: old.model, ...(old.effort ? { effort: old.effort } : {}) } };
    return {
      ...defaults,
      ...s,
      dayStartHour: clockValue(s.dayStartHour, 23) ? s.dayStartHour : defaults.dayStartHour,
      learnAheadMinutes: clockValue(s.learnAheadMinutes, 1440) ? s.learnAheadMinutes : defaults.learnAheadMinutes,
      learningSteps: Array.isArray(s.learningSteps) ? [...s.learningSteps] : [...DEFAULT_SETTINGS.learningSteps],
      relearningSteps: Array.isArray(s.relearningSteps) ? [...s.relearningSteps] : [...DEFAULT_SETTINGS.relearningSteps],
      ai: { ...defaults.ai, ...(s.ai ?? {}) },
      market: { ...DEFAULT_SETTINGS.market, ...(s.market ?? {}) },
      typePrefs: { ...(s.typePrefs ?? {}) },
      onboarding: { ...DEFAULT_SETTINGS.onboarding, ...(s.onboarding ?? {}) },
      privacy: { ...DEFAULT_PRIVACY, ...(s.privacy ?? {}) },
      hiddenAuthors: plainRecord(s.hiddenAuthors),
      aiConsent: plainRecord(s.aiConsent),
      agentProfiles: profiles,
      agentProfile: profiles.some((p) => p.id === s.agentProfile) ? s.agentProfile! : MINIMI_PROFILE_ID,
    };
  }

  updateSettings(patch: Partial<Settings>): Settings {
    const cur = this.settings();
    const next: Settings = { ...cur, ...patch, ai: { ...cur.ai, ...(patch.ai ?? {}) }, market: { ...cur.market, ...(patch.market ?? {}) }, onboarding: { ...cur.onboarding, ...(patch.onboarding ?? {}) }, privacy: { ...cur.privacy, ...(patch.privacy ?? {}) } };
    if (typeof next.privacy.errorReports !== "boolean" || typeof next.privacy.usageStats !== "boolean") throw new EtudeError("privacy.errorReports and privacy.usageStats must be true or false");
    next.privacy = { errorReports: next.privacy.errorReports, usageStats: next.privacy.usageStats };
    if (typeof next.fun !== "boolean") throw new EtudeError("fun must be true or false");
    if (typeof next.minimi !== "string") throw new EtudeError("minimi must be text");
    if (next.minimi.length > MINIMI_MAX) throw new EtudeError(`minimi is too long (at most ${MINIMI_MAX} characters)`);
    if (!MINIMI_FACES.includes(next.minimiFace)) throw new EtudeError(`minimiFace must be one of ${MINIMI_FACES.join(", ")}`);
    // Agent profiles. Minimi's personality lives in `minimi`: an explicit `minimi` change wins, else an edit of his profile's.
    let profiles: ReturnType<typeof checkProfiles>;
    try {
      profiles = checkProfiles(next.agentProfiles);
    } catch (e) {
      if (e instanceof ProfileError) throw new EtudeError(e.message);
      throw e;
    }
    const minimiPersonality = profiles[0].personality;
    if ((patch.minimi === undefined || patch.minimi === cur.minimi) && minimiPersonality !== undefined) next.minimi = minimiPersonality;
    next.agentProfiles = profiles.map((p) => ({ ...p, personality: p.id === MINIMI_PROFILE_ID ? next.minimi : (p.personality ?? "") }));
    if (typeof next.agentProfile !== "string" || !profiles.some((p) => p.id === next.agentProfile)) {
      if (patch.agentProfile !== undefined) throw new EtudeError(`no agent "${String(patch.agentProfile)}" (agents: ${profiles.map((p) => p.id).join(", ")})`, 404);
      next.agentProfile = MINIMI_PROFILE_ID;
    }
    if (typeof next.accent === "string") next.accent = next.accent.trim().toLowerCase() || null;
    if (!isAccent(next.accent)) throw new EtudeError(`accent must be null (the theme's own), one of ${ACCENTS.map((a) => a.id).join(", ")}, or a #rrggbb color`);
    if (typeof next.vim !== "boolean") throw new EtudeError("vim must be true or false");
    if (typeof next.sounds !== "boolean") throw new EtudeError("sounds must be true or false");
    if (!["auto", "on", "off"].includes(next.holiday)) throw new EtudeError("holiday must be auto, on or off");
    if (!["none", "few", "cozy"].includes(next.holidayDecor)) throw new EtudeError("holidayDecor must be none, few or cozy");
    if (typeof next.holidaySnow !== "boolean") throw new EtudeError("holidaySnow must be true or false");
    if (typeof next.name !== "string") throw new EtudeError("name must be text");
    next.name = next.name.replace(/\s+/g, " ").trim();
    if ([...next.name].length > 40) throw new EtudeError("name is too long (at most 40 characters)");
    try {
      next.avatar = normalizeAvatar(next.avatar);
    } catch (e) {
      if (e instanceof AvatarError) throw new EtudeError(e.message);
      throw e;
    }
    try {
      next.banner = normalizeBanner(next.banner);
    } catch (e) {
      if (e instanceof BannerError) throw new EtudeError(e.message);
      throw e;
    }
    if (typeof next.onboarding.done !== "boolean") throw new EtudeError("onboarding.done must be true or false");
    if (!ONBOARDING_LEVELS.includes(next.onboarding.level)) throw new EtudeError(`onboarding.level must be one of ${ONBOARDING_LEVELS.join(", ")}`);
    if (typeof next.market.url !== "string" || typeof next.market.repo !== "string") throw new EtudeError("market.url and market.repo must be text");
    if (next.market.repo && !/^[\w.-]+\/[\w.-]+$/.test(next.market.repo)) throw new EtudeError("market.repo must look like owner/name");
    if (!clockValue(next.dayStartHour, 23)) throw new EtudeError("dayStartHour must be a whole hour from 0 to 23");
    if (!clockValue(next.learnAheadMinutes, 1440)) throw new EtudeError("learnAheadMinutes must be whole minutes from 0 to 1440");
    if (!(typeof next.newPerDay === "number" && Number.isInteger(next.newPerDay) && next.newPerDay >= 0)) throw new EtudeError("newPerDay must be a whole number, 0 or more");
    if (!(typeof next.reviewsPerDay === "number" && Number.isInteger(next.reviewsPerDay) && next.reviewsPerDay >= 0)) throw new EtudeError("reviewsPerDay must be a whole number, 0 or more");
    const presetErrors = sched.validateConfig({
      desiredRetention: next.desiredRetention,
      learningSteps: next.learningSteps,
      relearningSteps: next.relearningSteps,
      newOrder: next.newOrder,
      reviewOrder: next.reviewOrder,
      newMix: next.newMix,
      burySiblings: next.burySiblings,
      buryReviewSiblings: next.buryReviewSiblings,
      newCardsIgnoreReviewLimit: next.newCardsIgnoreReviewLimit,
      leechThreshold: next.leechThreshold,
      leechAction: next.leechAction,
      maxAnswerSeconds: next.maxAnswerSeconds,
      audioAutoplay: next.audioAutoplay,
    });
    if (presetErrors.length) throw new EtudeError(presetErrors.join("; "));
    for (const k of ["showButtonIntervals", "showRemainingCount", "showCardTimer", "spaceAnswersCard", "audioInterruptOnAnswer", "minimalReviewChrome"] as const) {
      if (typeof next[k] !== "boolean") throw new EtudeError(`${k} must be true or false`);
    }
    if (!["system", "on", "off"].includes(next.reduceMotion)) throw new EtudeError("reduceMotion must be system, on or off");
    for (const key of ["assistantEnabled", "gradingEnabled", "floatingAsk"] as const) {
      if (typeof next.ai[key] !== "boolean") throw new EtudeError(`ai.${key} must be true or false`);
    }
    const effort = next.ai.agent?.effort;
    if (effort !== undefined && !AGENT_EFFORTS.includes(effort)) throw new EtudeError(`ai.agent.effort must be one of ${AGENT_EFFORTS.join(", ")}`);
    try {
      next.ai = { ...next.ai, agents: checkAgents(next.ai.agents) };
    } catch (e) {
      throw new EtudeError((e as Error).message);
    }
    if (patch.themes !== undefined) next.themes = this.checkThemes(patch.themes);
    if (patch.theme !== undefined || patch.themes !== undefined) {
      if (typeof next.theme !== "string" || !this.findTheme(next.theme, next.themes)) throw new EtudeError(`unknown theme "${next.theme}"`, 404);
    }
    if (patch.typePrefs !== undefined) next.typePrefs = checkTypePrefs(patch.typePrefs);
    if (patch.hiddenAuthors !== undefined) next.hiddenAuthors = checkHiddenAuthors(patch.hiddenAuthors);
    if (patch.aiConsent !== undefined) next.aiConsent = checkAiConsent(patch.aiConsent);
    // Stored without Minimi's personality (that's `minimi`), so a list synced from elsewhere can't overwrite it.
    this.db.setSetting("settings", { ...next, agentProfiles: next.agentProfiles.map(({ personality, ...p }) => (p.id === MINIMI_PROFILE_ID ? p : { ...p, personality })) });
    return next;
  }

  // ---------------------------------------------------------------- agent profiles

  /** Who you can talk to in Ask, Minimi first, and the default one. */
  agentProfiles(): { profiles: AgentProfile[]; default: string } {
    const s = this.settings();
    return { profiles: s.agentProfiles, default: s.agentProfile };
  }

  agentProfile(id: string): AgentProfile {
    const p = this.settings().agentProfiles.find((x) => x.id === String(id ?? "").trim());
    if (!p) throw new EtudeError(`no agent "${id}" (see \`etude agents list\`)`, 404);
    return p;
  }

  /** Adds a profile. The id comes from the name unless given; `makeDefault` also makes it the default. */
  addAgentProfile(input: Partial<AgentProfile>, opts: { makeDefault?: boolean; clipsChecked?: boolean } = {}): AgentProfile {
    const s = this.settings();
    const id = input.id ? String(input.id).trim() : profileId(String(input.name ?? ""), s.agentProfiles.map((p) => p.id));
    if (s.agentProfiles.some((p) => p.id === id)) throw new EtudeError(`an agent with the id "${id}" already exists`, 409);
    const p = { id, name: input.name ?? "", avatar: input.avatar ?? null, body: input.body ?? null, clips: input.clips ?? null, banner: input.banner ?? null, personality: input.personality ?? "", ...(input.tutor !== undefined ? { tutor: input.tutor } : {}), brain: input.brain ?? { kind: "model", model: null } };
    const checked = this.checkedProfile(p);
    if (!opts.clipsChecked) this.checkClipMedia(checked.clips);
    const next = this.updateSettings({ agentProfiles: [...s.agentProfiles, p as AgentProfile], ...(opts.makeDefault ? { agentProfile: id } : {}) });
    return next.agentProfiles.find((x) => x.id === id)!;
  }

  /** Changes a profile's name, pictures, clips, banner, personality or brain. The id stays. `clipsChecked`: the caller already checked the clip files (a dry run, which stores none). */
  editAgentProfile(id: string, patch: Partial<Omit<AgentProfile, "id">>, opts: { clipsChecked?: boolean } = {}): AgentProfile {
    const cur = this.agentProfile(id);
    const s = this.settings();
    const known = ["name", "avatar", "body", "clips", "banner", "personality", "brain", "tutor"];
    const clean: Record<string, unknown> = Object.fromEntries(Object.entries(patch ?? {}).filter(([k, v]) => known.includes(k) && v !== undefined));
    // Clips play over a body picture: taking the picture away (or back to Minimi's) takes them too.
    if (clean.body !== undefined && clean.clips === undefined && !(typeof clean.body === "string" && /^(media:|\/media\/)?files\//.test(clean.body))) clean.clips = null;
    const edited = { ...cur, ...clean, id: cur.id };
    if (clean.clips) {
      const checked = this.checkedProfile(edited);
      if (!opts.clipsChecked) this.checkClipMedia(checked.clips);
    }
    const after = s.agentProfiles.map((p) => (p.id === cur.id ? (edited as AgentProfile) : p));
    // The card's own agent entry follows its name; one it stops using goes.
    const agents = this.prunedAgents(s.agentProfiles, after, s.ai.agents ?? []).map((a) => (a.id === cur.id && typeof clean.name === "string" ? { ...a, name: edited.name } : a));
    const next = this.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents } });
    return next.agentProfiles.find((x) => x.id === cur.id)!;
  }

  /**
   * Sets a profile's brain from its card: a model (and effort), Hermes with one of its profiles, or another ACP
   * agent. Hermes and agents get the card's own entry in this device's `ai.agents` (id = the profile's id, never
   * synced); the profile keeps which kind it is, so another device can offer to set it up. An entry the card
   * stops using is removed.
   */
  setAgentBrain(id: string, pick: unknown): AgentProfile {
    const cur = this.agentProfile(id);
    const s = this.settings();
    // Keep the profile's current primary agent id when it has harnesses (setDefaultAgentHarness may have promoted one).
    const targetAgentId = cur.brain.kind === "external" && cur.brain.harnesses?.length ? cur.brain.agent : cur.id;
    let made: ReturnType<typeof pickToBrain>;
    try {
      made = pickToBrain(targetAgentId, cur.name, pick);
    } catch (e) {
      if (e instanceof ProfileError) throw new EtudeError(e.message);
      throw e;
    }
    // A new external brain keeps the profile's harnesses (the other programs it can run in) unless it names its own.
    const keep = cur.brain.kind === "external" && cur.brain.harnesses?.length && made.brain.kind === "external" && !made.brain.harnesses ? { harnesses: cur.brain.harnesses } : {};
    const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain: { ...made.brain, ...keep } as AgentProfile["brain"] } : p));
    const curAgents = s.ai.agents ?? [];
    const prevPrimary = curAgents.find((a) => a.id === targetAgentId);
    let agents = this.prunedAgents(s.agentProfiles, after, curAgents);
    if (made.agent) {
      const def = made.agent;
      agents = agents.some((a) => a.id === def.id) ? agents.map((a) => (a.id === def.id ? def : a)) : [...agents, def];
      // Propagate working folder changes (set or cleared) to sibling harnesses of the same profile.
      if (keep.harnesses && (prevPrimary?.cwd ?? "") !== (def.cwd ?? "")) {
        const siblings = new Set(keep.harnesses.map((h) => h.agent).filter((a) => a !== def.id));
        agents = agents.map((a) => {
          if (!siblings.has(a.id)) return a;
          const next = { ...a };
          if (def.cwd) next.cwd = def.cwd;
          else delete next.cwd;
          return next;
        });
      }
    }
    const next = this.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents } });
    return next.agentProfiles.find((x) => x.id === cur.id)!;
  }

  /** Like setAgentBrain, but keep other harnesses and enable Ask in the same validated settings write. */
  connectLocalAgent(id: string, preset: HarnessPresetId, hermesProfile: string, validate: (def: AcpAgentDef) => void): Settings {
    const cur = this.agentProfile(id);
    const s = this.settings();
    const agents = s.ai.agents ?? [];
    const b = cur.brain;
    const current = b.kind === "external" ? agents.find((a) => a.id === b.agent) : undefined;
    const siblings = harnessesOf(b);
    const matches = (a: AcpAgentDef) => viaOf(a) === preset;
    // Prefer this card's setup, then an existing device entry (including its environment and folder).
    const existing = (current && matches(current) ? current : undefined)
      ?? agents.find((a) => matches(a) && siblings.some((h) => h.agent === a.id))
      ?? agents.find(matches);
    const profile = existing?.args[0] === "-p" ? existing.args[1] : hermesProfile;
    const agentId = existing?.id ?? freeAgentId(agents.some((a) => a.id === cur.id) ? preset : cur.id, agents.map((a) => a.id));
    const pick = preset === "hermes" ? { kind: "hermes", profile } : { kind: "agent", preset };
    let picked: ReturnType<typeof pickToBrain>;
    try {
      picked = pickToBrain(agentId, cur.name, pick);
    } catch (e) {
      if (e instanceof ProfileError) throw new EtudeError(e.message);
      throw e;
    }
    const { brain, agent } = picked;
    if (!agent || brain.kind !== "external") throw new EtudeError("Invalid local agent");
    validate(existing ?? agent);
    if (!siblings.length && current) siblings.push({ agent: current.id, name: viaLabel(viaOf(current), current.name) });
    const others = siblings.filter((h) => h.agent !== agentId);
    if (others.length) brain.harnesses = [{ agent: agentId, name: viaLabel(preset, agent.name) }, ...others];
    return this.updateSettings({
      ai: { ...s.ai, assistantEnabled: true, agents: existing ? agents : [...agents, agent] },
      agentProfiles: s.agentProfiles.map((p) => p.id === cur.id ? { ...p, brain } : p),
    });
  }

  /** Sets or clears the working folder for an external profile's agent (and its harnesses) on this computer. */
  setAgentCwd(id: string, raw: string | null): AgentProfile {
    const cur = this.agentProfile(id);
    if (cur.brain.kind !== "external") throw new EtudeError(`${cur.name} runs on a chat model; working folder is for an external agent`);
    let cwd: string | undefined;
    try {
      cwd = cleanCwd(raw);
    } catch (e) {
      if (e instanceof ProfileError) throw new EtudeError(e.message);
      throw e;
    }
    const s = this.settings();
    const curAgents = s.ai.agents ?? [];
    const ids = new Set([cur.brain.agent, ...(cur.brain.harnesses ?? []).map((h) => h.agent)]);
    if (!curAgents.some((a) => ids.has(a.id))) throw new EtudeError(`${cur.name}'s agent isn't set up on this computer`, 404);
    const agents = curAgents.map((a) => {
      if (!ids.has(a.id)) return a;
      const next = { ...a };
      if (cwd) next.cwd = cwd;
      else delete next.cwd;
      return next;
    });
    const next = this.updateSettings({ ai: { ...s.ai, agents } });
    return next.agentProfiles.find((x) => x.id === cur.id)!;
  }

  /**
   * Sets the harnesses an external profile can run in (Hermes, Antigravity…): each an entry in this device's
   * `ai.agents`, with the name its picker shows. An empty list leaves only the profile's own agent.
   */
  setAgentHarnesses(id: string, harnesses: { agent: string; name: string }[]): AgentProfile {
    const cur = this.agentProfile(id);
    if (cur.brain.kind !== "external") throw new EtudeError(`${cur.name} runs on a chat model; harnesses are for an external agent (--hermes or --external)`);
    const s = this.settings();
    const ids = new Set((s.ai.agents ?? []).map((a) => a.id));
    for (const h of harnesses) if (!ids.has(h.agent)) throw new EtudeError(`no agent "${h.agent}" in this computer's ai.agents (Settings → AI → Agents)`, 404);
    const brain = this.checkedProfile({ ...cur, brain: { ...cur.brain, harnesses } }).brain;
    const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
    const next = this.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: this.prunedAgents(s.agentProfiles, after, s.ai.agents ?? []) } });
    return next.agentProfiles.find((x) => x.id === cur.id)!;
  }

  /**
   * Turns a harness (Hermes, Antigravity, Claude Code, Codex, or Gemini CLI) on or off for an external
   * profile, creating or pruning its `ai.agents` entry on this device automatically so the chat's harness picker
   * works in one click. Turning off the current default harness promotes the next enabled harness to default.
   */
  toggleAgentHarness(id: string, harness: HarnessPresetId, opts: { enabled: boolean; hermesProfile?: string }): AgentProfile {
    if (!HARNESS_PRESETS.includes(harness)) throw new EtudeError(`unknown harness "${String(harness)}"`);
    const cur = this.agentProfile(id);
    if (cur.brain.kind !== "external") throw new EtudeError(`${cur.name} runs on a chat model; harnesses are for an external agent`);
    const curBrain = cur.brain;
    const s = this.settings();
    const curAgents = s.ai.agents ?? [];
    const ownDef = curAgents.find((a) => a.id === curBrain.agent);
    const ownVia = ownDef ? viaOf(ownDef) : curBrain.via;
    const preset = ACP_PRESETS.find((p) => p.id === harness)!;
    const targetLabel = preset.label;
    const ownLabel = viaLabel(ownVia, ownDef?.name || curBrain.agent);
    const baseHarnesses = curBrain.harnesses?.length ? [...curBrain.harnesses] : [{ agent: curBrain.agent, name: ownLabel }];

    if (ownVia === harness) {
      if (opts.enabled) {
        if (harness === "hermes" && opts.hermesProfile) {
          const hp = opts.hermesProfile.trim() || cur.id;
          const made = preset.make({ profile: hp });
          const def: AcpAgentDef = { ...made, id: curBrain.agent, name: cur.name, ...(ownDef?.env ? { env: ownDef.env } : {}), ...(ownDef?.cwd ? { cwd: ownDef.cwd } : {}) };
          const nextAgents = curAgents.some((a) => a.id === def.id) ? curAgents.map((a) => (a.id === def.id ? def : a)) : [...curAgents, def];
          const brain = this.checkedProfile({ ...cur, brain: { ...curBrain, hermes: hp } }).brain;
          const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
          const next = this.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: this.prunedAgents(s.agentProfiles, after, nextAgents) } });
          return next.agentProfiles.find((x) => x.id === cur.id)!;
        }
        throw new EtudeError(`${cur.name} already runs in ${targetLabel} as its main harness`);
      }
      // Turning off the current default harness: promote the next enabled harness if one exists.
      const remaining = baseHarnesses.filter((h) => h.agent !== curBrain.agent);
      if (!remaining.length) throw new EtudeError(`${cur.name} needs at least one harness (or switch Brain to a model)`);
      const nextPrimary = remaining[0];
      const nextPrimaryDef = curAgents.find((a) => a.id === nextPrimary.agent);
      const nextVia = nextPrimaryDef ? viaOf(nextPrimaryDef) : undefined;
      const nextHermes = remaining.some((h) => {
        const d = curAgents.find((a) => a.id === h.agent);
        return (d ? viaOf(d) : null) === "hermes";
      })
        ? curBrain.hermes
        : undefined;
      const nextBrainRaw = {
        kind: "external" as const,
        agent: nextPrimary.agent,
        ...(nextVia ? { via: nextVia } : {}),
        ...(nextHermes ? { hermes: nextHermes } : {}),
        ...(remaining.length > 1 ? { harnesses: remaining } : {}),
      };
      const brain = this.checkedProfile({ ...cur, brain: nextBrainRaw }).brain;
      const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
      const next = this.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: this.prunedAgents(s.agentProfiles, after, curAgents) } });
      return next.agentProfiles.find((x) => x.id === cur.id)!;
    }

    const suffix: Record<HarnessPresetId, string> = { hermes: "hermes", antigravity: "agy", claude: "claude", codex: "codex", gemini: "gemini" };
    const suf = suffix[harness];
    const desiredId = `${cur.id.slice(0, 32 - suf.length - 1)}-${suf}`;
    const existing = baseHarnesses.find((h) => {
      if (h.agent === curBrain.agent) return false;
      const d = curAgents.find((a) => a.id === h.agent);
      return (d ? viaOf(d) : null) === harness || h.name.toLowerCase() === targetLabel.toLowerCase();
    });
    let nextAgents = [...curAgents];
    let nextHarnesses = baseHarnesses.filter((h) => h.agent !== existing?.agent);
    let nextHermes = curBrain.hermes;
    if (opts.enabled) {
      const agentId = existing?.agent ?? desiredId;
      const hp = harness === "hermes" ? (opts.hermesProfile ?? "").trim() || curBrain.hermes || cur.id : undefined;
      if (hp) nextHermes = hp;
      const made = preset.make(hp ? { profile: hp } : undefined);
      const prevDef = nextAgents.find((a) => a.id === agentId);
      const inheritedCwd = prevDef?.cwd ?? ownDef?.cwd;
      const def: AcpAgentDef = { ...made, id: agentId, name: cur.name, ...(prevDef?.env ? { env: prevDef.env } : {}), ...(inheritedCwd ? { cwd: inheritedCwd } : {}) };
      nextAgents = nextAgents.some((a) => a.id === agentId) ? nextAgents.map((a) => (a.id === agentId ? def : a)) : [...nextAgents, def];
      if (!nextHarnesses.some((h) => h.agent === curBrain.agent)) nextHarnesses.unshift({ agent: curBrain.agent, name: ownLabel });
      nextHarnesses.push({ agent: agentId, name: targetLabel });
    } else if (harness === "hermes") {
      nextHermes = undefined;
    }
    // If only the primary harness remains, clear harnesses so no single-option picker appears.
    if (nextHarnesses.length <= 1) nextHarnesses = [];
    const nextBrainRaw = {
      ...curBrain,
      ...(nextHermes ? { hermes: nextHermes } : { hermes: undefined }),
      harnesses: nextHarnesses,
    };
    const brain = this.checkedProfile({ ...cur, brain: nextBrainRaw }).brain;
    const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
    const next = this.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: this.prunedAgents(s.agentProfiles, after, nextAgents) } });
    return next.agentProfiles.find((x) => x.id === cur.id)!;
  }

  /** Makes one of an external profile's harnesses its default (the one new chats start in), keeping the rest enabled. */
  setDefaultAgentHarness(id: string, harness: HarnessPresetId, opts: { hermesProfile?: string } = {}): AgentProfile {
    if (!HARNESS_PRESETS.includes(harness)) throw new EtudeError(`unknown harness "${String(harness)}"`);
    let cur = this.agentProfile(id);
    if (cur.brain.kind !== "external") throw new EtudeError(`${cur.name} runs on a chat model; harnesses are for an external agent`);
    const b0 = cur.brain;
    const s0 = this.settings();
    const agents0 = s0.ai.agents ?? [];
    const ownDef0 = agents0.find((a) => a.id === b0.agent);
    const ownVia0 = ownDef0 ? viaOf(ownDef0) : b0.via;
    if (ownVia0 === harness) return cur;
    const preset = ACP_PRESETS.find((p) => p.id === harness)!;
    const targetLabel = preset.label;
    const alreadyEnabled = (b0.harnesses ?? []).some((h) => {
      const d = agents0.find((a) => a.id === h.agent);
      return (d ? viaOf(d) : null) === harness || h.name.toLowerCase() === targetLabel.toLowerCase();
    });
    if (!alreadyEnabled) cur = this.toggleAgentHarness(id, harness, { enabled: true, hermesProfile: opts.hermesProfile });
    if (cur.brain.kind !== "external") return cur;
    const b = cur.brain;
    const s = this.settings();
    const curAgents = s.ai.agents ?? [];
    const ownDef = curAgents.find((a) => a.id === b.agent);
    const ownVia = ownDef ? viaOf(ownDef) : b.via;
    const ownLabel = viaLabel(ownVia, ownDef?.name || b.agent);
    const hs = b.harnesses?.length ? [...b.harnesses] : [{ agent: b.agent, name: ownLabel }];
    const target = hs.find((h) => {
      const d = curAgents.find((a) => a.id === h.agent);
      return (d ? viaOf(d) : null) === harness || h.name.toLowerCase() === targetLabel.toLowerCase();
    });
    if (!target) throw new EtudeError(`couldn't find ${targetLabel} harness on ${cur.name}`);
    const reordered = [target, ...hs.filter((h) => h.agent !== target.agent)];
    const brain = this.checkedProfile({
      ...cur,
      brain: {
        ...b,
        agent: target.agent,
        via: harness,
        harnesses: reordered.length > 1 ? reordered : undefined,
      },
    }).brain;
    const after = s.agentProfiles.map((p) => (p.id === cur.id ? { ...p, brain } : p));
    const next = this.updateSettings({ agentProfiles: after, ai: { ...s.ai, agents: this.prunedAgents(s.agentProfiles, after, curAgents) } });
    return next.agentProfiles.find((x) => x.id === cur.id)!;
  }

  /** This device's agents after a profile change: an entry the profiles used before and don't now goes with them. */
  private prunedAgents(before: AgentProfile[], after: AgentProfile[], agents: AcpAgentDef[]): AcpAgentDef[] {
    const used = (ps: AgentProfile[]) => new Set(ps.flatMap((p) => (p.brain.kind === "external" ? [p.brain.agent, ...(p.brain.harnesses ?? []).map((h) => h.agent)] : [])));
    const was = used(before);
    const now = used(after);
    return agents.filter((a) => !(was.has(a.id) && !now.has(a.id)));
  }

  /** Removes a profile; Minimi stays. Its chats stay too and continue with Minimi. Its agent entry on this device goes too. */
  removeAgentProfile(id: string): { removed: string; default: string } {
    const cur = this.agentProfile(id);
    if (cur.id === MINIMI_PROFILE_ID) throw new EtudeError("Minimi is built in: he can be changed, not removed");
    const s = this.settings();
    const after = s.agentProfiles.filter((p) => p.id !== cur.id);
    const next = this.updateSettings({ agentProfiles: after, agentProfile: s.agentProfile === cur.id ? MINIMI_PROFILE_ID : s.agentProfile, ai: { ...s.ai, agents: this.prunedAgents(s.agentProfiles, after, s.ai.agents ?? []) } });
    return { removed: cur.id, default: next.agentProfile };
  }

  private checkedProfile(p: unknown) {
    try {
      return checkProfile(p);
    } catch (e) {
      if (e instanceof ProfileError) throw new EtudeError(e.message);
      throw e;
    }
  }

  /** Each clip is in the media, a VP9 WebM with alpha, at most 4 MiB. Checked when a profile's clips are set, not when a synced list arrives. */
  private checkClipMedia(clips: AgentClips | null | undefined) {
    for (const f of clipFiles(clips)) {
      const data = this.readMediaFile(f);
      if (!data) throw new EtudeError(`clip ${f} isn't in the media`, 404);
      const why = clipProblem(data);
      if (why) throw new EtudeError(`clip ${f}: ${why}`);
    }
  }

  setDefaultAgentProfile(id: string): { default: string } {
    const p = this.agentProfile(id);
    return { default: this.updateSettings({ agentProfile: p.id }).agentProfile };
  }

  /** A copy of a profile under a new name ("<name> copy" unless given), with a new id. An external brain gets its own copy of the agent entry here. */
  duplicateAgentProfile(id: string, name?: string): AgentProfile {
    const p = this.agentProfile(id);
    const n = (name ?? "").trim() || `${p.name} copy`.slice(0, 40);
    if (p.brain.kind !== "external") return this.addAgentProfile({ ...p, id: undefined, name: n });
    const s = this.settings();
    const nid = profileId(n, s.agentProfiles.map((x) => x.id));
    const def = (s.ai.agents ?? []).find((a) => a.id === (p.brain as { agent: string }).agent);
    const copy = def && !(s.ai.agents ?? []).some((a) => a.id === nid);
    if (copy) this.updateSettings({ ai: { ...s.ai, agents: [...(s.ai.agents ?? []), { ...def, id: nid, name: n }] } });
    try {
      return this.addAgentProfile({ ...p, id: nid, name: n, brain: { ...p.brain, agent: copy ? nid : p.brain.agent } });
    } catch (e) {
      if (copy) {
        const cur = this.settings();
        this.updateSettings({ ai: { ...cur.ai, agents: (cur.ai.agents ?? []).filter((a) => a.id !== nid) } });
      }
      throw e;
    }
  }

  /**
   * Whether to show first-run setup: only while it isn't done and the collection has no decks. A
   * collection that already has decks (an existing user) is marked done here, silently.
   */
  onboardingStatus(): Onboarding & { show: boolean; decks: number } {
    const decks = Number(this.db.get("SELECT COUNT(*) AS n FROM decks")?.n ?? 0);
    const o = this.settings().onboarding;
    if (!o.done && decks > 0) return { ...this.updateSettings({ onboarding: { ...o, done: true } }).onboarding, show: false, decks };
    return { ...o, show: !o.done && decks === 0, decks };
  }

  /**
   * Saves one API key to `$ETUDE_HOME/.env` (mode 0600) and the running environment, so it works
   * without a restart. An empty value removes it. The key itself is never returned.
   */
  setApiKey(name: string, value: string | null): { name: string; set: boolean } {
    try {
      const r = setEnvKey(this.home, name, value);
      return { name: r.name, set: r.set };
    } catch (e) {
      if (e instanceof EnvKeyError) throw new EtudeError(e.message);
      throw e;
    }
  }

  // ---------------------------------------------------------------- card preferences

  /** What a card type saved for itself (a game's chosen character, a sound switch): read by its cards as `etude.prefs`. */
  typePrefs(typeId: string): Record<string, unknown> {
    this.type(typeId);
    return { ...(this.settings().typePrefs[typeId] ?? {}) };
  }

  /** Saves one of a card type's preferences; `null` removes it. */
  setTypePref(typeId: string, key: string, value: unknown): Record<string, unknown> {
    this.type(typeId);
    if (typeof key !== "string" || !TYPE_PREF_KEY.test(key)) throw new EtudeError("a preference key is 1 to 64 letters, digits, '_', '.' or '-'");
    const all = this.settings().typePrefs;
    const prefs = { ...(all[typeId] ?? {}) };
    if (value === null || value === undefined) delete prefs[key];
    else prefs[key] = value;
    this.updateSettings({ typePrefs: { ...all, [typeId]: prefs } });
    return prefs;
  }

  /** Forgets everything a card type saved. */
  resetTypePrefs(typeId: string): Record<string, unknown> {
    const all = { ...this.settings().typePrefs };
    if (!(typeId in all)) return {};
    delete all[typeId];
    this.updateSettings({ typePrefs: all });
    return {};
  }

  // ---------------------------------------------------------------- Market authors you hid

  /** Market authors whose entries you hid, oldest first. */
  hiddenAuthors(): { author: string; since: string }[] {
    return Object.entries(this.settings().hiddenAuthors)
      .map(([author, since]) => ({ author, since }))
      .sort((a, b) => a.since.localeCompare(b.since));
  }

  /** Hides every Market entry by this author (the name their entries show), in every Market list. Synced. */
  hideAuthor(name: unknown): { author: string; hidden: boolean; hiddenAuthors: string[] } {
    const author = authorName(name);
    const all = this.settings().hiddenAuthors;
    if (!Object.keys(all).some((k) => sameAuthor(k, author))) this.updateSettings({ hiddenAuthors: { ...all, [author]: iso() } });
    return { author, hidden: true, hiddenAuthors: this.hiddenAuthors().map((h) => h.author) };
  }

  /** Shows this author's Market entries again. */
  showAuthor(name: unknown): { author: string; hidden: boolean; hiddenAuthors: string[] } {
    const author = authorName(name);
    const all = this.settings().hiddenAuthors;
    const rest = Object.fromEntries(Object.entries(all).filter(([k]) => !sameAuthor(k, author)));
    if (Object.keys(rest).length !== Object.keys(all).length) this.updateSettings({ hiddenAuthors: rest });
    return { author, hidden: false, hiddenAuthors: this.hiddenAuthors().map((h) => h.author) };
  }

  // ---------------------------------------------------------------- your OK for AI providers

  /**
   * Whether AI calls go only to providers in settings.aiConsent. The host decides: the iPhone app's worker turns it on
   * (src/browser/worker-core.ts); everywhere else it stays off and grading sends as it always did.
   */
  requireAiConsent = false;

  /** Local evidence only. Never contact a provider to decide whether to offer AI. */
  providerReady(p: ChatProvider | null | undefined, images = false): boolean {
    if (!p || (images && p.vision === false)) return false;
    if (p.kind === "etude-cloud") return this.etudeCloudSignedIn();
    if (!p.model?.trim()) return false;
    if (p.kind === "chatgpt") return this.chatgptSignedIn();
    const url = p.url ?? (p.kind === "anthropic" ? "https://api.anthropic.com/v1/messages" : "");
    if (!URL.canParse(url) || !/^https?:$/.test(new URL(url).protocol)) return false;
    return p.apiKeyEnv ? !!process.env[p.apiKeyEnv]?.trim() : isLocalUrl(url);
  }

  gradingReady(p: ChatProvider | null | undefined, images = false): boolean {
    const s = this.settings();
    if (s.ai.gradingEnabled === false || !this.providerReady(p, images)) return false;
    const id = aiProviderId(p);
    return !this.requireAiConsent || !id || (Object.hasOwn(s.aiConsent, id) && !!s.aiConsent[id]);
  }

  /**
   * Who AI grading sends cards and answers to with these settings, and Ask (`ask`: the provider its default profile
   * uses, from src/core/agent.ts), with what each is for, whether it can send now (`ready`: its key is set, or ChatGPT
   * is signed in) and when you agreed to it (null: not yet). One OK covers both.
   */
  aiConsentStatus(ask: (ChatProvider | null)[] = []): { required: boolean; providers: { id: string; name: string; for: ("grading" | "assistant")[]; ready: boolean; agreed: string | null }[]; agreed: Record<string, string> } {
    const s = this.settings();
    const grading = [s.ai.decision?.kind === "openrouter-decisions" || s.ai.decision?.kind === "etude-cloud" ? s.ai.decision : null, s.ai.feedback, s.ai.vision].filter((p) => !!p) as { kind: string; url?: string; apiKeyEnv?: string }[];
    const assistant = ask.filter((p): p is ChatProvider => !!p);
    let signedIn: boolean | null = null;
    let cloudSignedIn: boolean | null = null;
    const live = (p: { kind: string; apiKeyEnv?: string }) =>
      p.kind === "chatgpt"
        ? (signedIn ??= this.chatgptSignedIn())
        : p.kind === "etude-cloud"
          ? (cloudSignedIn ??= this.etudeCloudSignedIn())
          : !p.apiKeyEnv || !!process.env[p.apiKeyEnv];
    const configuredIds = [...grading, ...assistant].map(aiProviderId).filter((x): x is string => !!x);
    const agreedIds = Object.entries(s.aiConsent)
      .filter(([id, when]) => !!id.trim() && !!when)
      .map(([id]) => id);
    const ids = [...new Set([...configuredIds, ...agreedIds])];
    const uses = (id: string) => [...(grading.some((p) => aiProviderId(p) === id) ? ["grading" as const] : []), ...(assistant.some((p) => aiProviderId(p) === id) ? ["assistant" as const] : [])];
    // The launch consent dialog must never prompt for disabled capabilities, even with ambient keys.
    const ready = (id: string) =>
      (s.ai.gradingEnabled !== false && grading.some((p) => aiProviderId(p) === id && live(p))) ||
      (s.ai.assistantEnabled !== false && assistant.some((p) => aiProviderId(p) === id && live(p)));
    return { required: this.requireAiConsent, providers: ids.map((id) => ({ id, name: aiProviderName(id), for: uses(id), ready: ready(id), agreed: s.aiConsent[id] ?? null })), agreed: s.aiConsent };
  }

  private chatgptSignedIn(): boolean {
    try {
      return !!this.chatgptStatus().signedIn;
    } catch {
      return false;
    }
  }

  private etudeCloudSignedIn(): boolean {
    try {
      const f = join(this.home, "account.json");
      if (!existsSync(f)) return false;
      const saved = JSON.parse(readFileSync(f, "utf8")) as { token?: string };
      return !!saved?.token;
    } catch {
      return false;
    }
  }

  /** You agree to send cards and your answers to this provider (chatgpt or a host such as openrouter.ai). Kept until withdrawn. */
  agreeToAi(provider: unknown) {
    const id = String(provider ?? "").trim().toLowerCase();
    if (!AI_PROVIDER_ID.test(id)) throw new EtudeError(`"${id.slice(0, 40)}" isn't a provider: chatgpt or a host name such as openrouter.ai`);
    const all = this.settings().aiConsent;
    if (!all[id]) this.updateSettings({ aiConsent: { ...all, [id]: iso() } });
    return this.aiConsentStatus();
  }

  /** Takes your OK back: nothing more goes to that provider until you agree again. */
  withdrawAiConsent(provider: unknown) {
    const id = String(provider ?? "").trim().toLowerCase();
    const all = { ...this.settings().aiConsent };
    if (id in all) {
      delete all[id];
      this.updateSettings({ aiConsent: all });
    }
    return this.aiConsentStatus();
  }

  /** How the AI calls run: this engine's home and, where the host asks for it, only to providers you agreed to. */
  private aiRun(extra: { vision?: boolean } = {}) {
    return { ...extra, home: this.home, ...(this.requireAiConsent ? { consent: this.settings().aiConsent } : {}) };
  }

  // ------------------------------------------------------------------ themes

  private findTheme(id: string, custom: Theme[]): Theme | undefined {
    return builtinTheme(id) ?? custom.find((t) => t.id === id);
  }

  private checkThemes(list: unknown): Theme[] {
    if (!Array.isArray(list)) throw new EtudeError("themes must be a list");
    if (list.length > MAX_CUSTOM_THEMES) throw new EtudeError(`at most ${MAX_CUSTOM_THEMES} custom themes`);
    const seen = new Set<string>();
    return list.map((raw) => {
      let t: Theme;
      try {
        t = normalizeTheme(raw).theme;
      } catch (e) {
        throw new EtudeError(e instanceof ThemeError ? e.message : String(e));
      }
      if (builtinTheme(t.id)) throw new EtudeError(`"${t.id}" is a built-in theme id; pick another`, 409);
      if (seen.has(t.id)) throw new EtudeError(`two themes share the id "${t.id}"`, 409);
      seen.add(t.id);
      return t;
    });
  }

  /** Built-in themes first, then custom ones. */
  listThemes(): (Theme & { builtin: boolean; selected: boolean })[] {
    const s = this.settings();
    return [...BUILTIN_THEMES.map((t) => ({ ...t, builtin: true })), ...s.themes.map((t) => ({ ...t, builtin: false }))].map((t) => ({ ...t, selected: t.id === s.theme }));
  }

  theme(id: string): Theme & { builtin: boolean } {
    const b = builtinTheme(id);
    if (b) return { ...structuredClone(b), builtin: true };
    const t = this.settings().themes.find((x) => x.id === id);
    if (!t) throw new EtudeError(`unknown theme "${id}"`, 404);
    return { ...t, builtin: false };
  }

  /** The theme the app should use: the selected one, or the default when it was deleted elsewhere. */
  currentTheme(): Theme {
    const s = this.settings();
    return this.findTheme(s.theme, s.themes) ?? builtinTheme(DEFAULT_THEME)!;
  }

  selectTheme(id: string): Theme {
    this.updateSettings({ theme: id });
    return this.currentTheme();
  }

  /** Creates or replaces a custom theme. Returns it as stored, with any CSS that was stripped. */
  saveTheme(input: unknown, opts: { create?: boolean } = {}): { theme: Theme; removed: string[]; created: boolean } {
    let res: { theme: Theme; removed: string[] };
    try {
      res = normalizeTheme(input);
    } catch (e) {
      throw new EtudeError(e instanceof ThemeError ? e.message : String(e));
    }
    if (builtinTheme(res.theme.id)) throw new EtudeError(`"${res.theme.id}" is a built-in theme; save a copy under another id`, 409);
    const list = this.settings().themes;
    const i = list.findIndex((t) => t.id === res.theme.id);
    if (i >= 0 && opts.create) throw new EtudeError(`theme "${res.theme.id}" already exists`, 409);
    const next = i >= 0 ? list.map((t, j) => (j === i ? res.theme : t)) : [...list, res.theme];
    this.updateSettings({ themes: next });
    return { ...res, created: i < 0 };
  }

  /** Removes a custom theme; the app falls back to the default if it was selected. */
  deleteTheme(id: string): { deleted: string; selected: string } {
    if (builtinTheme(id)) throw new EtudeError(`"${id}" is built in and can't be deleted`, 409);
    const s = this.settings();
    if (!s.themes.some((t) => t.id === id)) throw new EtudeError(`unknown theme "${id}"`, 404);
    const selected = s.theme === id ? DEFAULT_THEME : s.theme;
    this.updateSettings({ themes: s.themes.filter((t) => t.id !== id), theme: selected });
    return { deleted: id, selected };
  }

  /** Start of the current study day, in local time. `hour`: the day's start, for a caller that already read it. */
  dayStart(at = now(), hour = this.settings().dayStartHour): Date {
    return sched.studyDayStart(at, hour);
  }

  /** Local YYYY-MM-DD key for the study day containing `at`. */
  studyDay(at = now(), hour = this.settings().dayStartHour): string {
    return sched.studyDayKey(this.dayStart(at, hour));
  }

  /** Start of the study day after the one `at` is in: a review card due before it is due today. */
  nextDayStart(at = now(), hour = this.settings().dayStartHour): Date {
    const d = this.dayStart(at, hour);
    return new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, hour);
  }

  /**
   * Whether a deck's cards of a type are due by study day once in review, like Anki's: FSRS and rated
   * scripts (Leitner) are; a drill (a script without ratings) keeps the exact time its script returned.
   * `cache` keeps the answer per deck and type for a caller that asks for many cards.
   */
  private dueByDay(deck: string, type: string, cache?: Map<string, boolean>): boolean {
    const key = `${deck}\0${type}`;
    const hit = cache?.get(key);
    if (hit !== undefined) return hit;
    const v = this.scriptFor(this.cardConfig(deck, type))?.ratings !== false;
    cache?.set(key, v);
    return v;
  }

  // -------------------------------------------------------------- schedulers
  // FSRS lives in scheduler.ts. Every other scheduler is a script stored here, like a card type.

  private syncBuiltinSchedulers(dir: string) {
    const defs = loadBuiltinSchedulers(dir);
    const stale = defs.filter((def) => {
      const row = this.db.get("SELECT def, builtin FROM schedulers WHERE id = ?", def.id);
      return !row || (row.builtin !== 0 && row.def !== json(def));
    });
    if (stale.length) this.db.tx(() => {
      for (const def of stale) {
        const row = this.db.get("SELECT builtin FROM schedulers WHERE id = ?", def.id);
        if (row && row.builtin === 0) continue;
        this.db.run(
          "INSERT INTO schedulers (id, def, builtin, updated) VALUES (?, ?, 1, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def, updated = excluded.updated",
          def.id,
          json(def),
          iso(),
        );
      }
    });
    this.schedulerCache.clear();
    this.builtinSchedulersDir = dir;
  }
  private builtinSchedulersDir = BUILTIN_SCHEDULERS_DIR;
  private schedulerCache = new Map<string, SchedulerDef & { builtin: boolean; updated: string }>();

  /** FSRS first, then every stored scheduler, with how many decks set each one. */
  listSchedulers() {
    const uses = new Map<string, number>();
    for (const d of this.db.all("SELECT name FROM decks WHERE archived = 0")) {
      const id = this.configFor(d.name).scheduler;
      uses.set(id, (uses.get(id) ?? 0) + 1);
    }
    let shipped: Set<string>;
    try {
      shipped = new Set(loadBuiltinSchedulers(this.builtinSchedulersDir).map((s) => s.id));
    } catch {
      shipped = new Set();
    }
    const stored = this.db.all("SELECT id, def, builtin, updated FROM schedulers ORDER BY builtin DESC, id").map((r) => {
      const def = parse<SchedulerDef>(r.def, {} as SchedulerDef);
      return {
        id: r.id as string,
        name: def.name,
        description: def.description ?? "",
        ratings: def.ratings !== false,
        options: def.options ?? [],
        stats: def.stats ?? null,
        builtin: !!r.builtin,
        shipped: shipped.has(r.id),
        edited: shipped.has(r.id) && !r.builtin,
        script: true,
        updated: r.updated as string,
        decks: uses.get(r.id) ?? 0,
      };
    });
    return [{ ...FSRS_SUMMARY, shipped: true, edited: false, updated: null as string | null, decks: uses.get(FSRS) ?? 0 }, ...stored];
  }

  /** A script scheduler's definition. FSRS has no script; asking for it is an error. */
  scheduler(id: string): SchedulerDef & { builtin: boolean; updated: string } {
    const row = this.db.get("SELECT def, updated, builtin FROM schedulers WHERE id = ?", id);
    if (!row) throw new EtudeError(id === FSRS ? "FSRS is built in and has no script" : `unknown scheduler "${id}"`, 404);
    const cached = this.schedulerCache.get(id);
    if (cached && cached.updated === row.updated) return cached;
    const def = { ...parse<SchedulerDef>(row.def, {} as SchedulerDef), builtin: !!row.builtin, updated: row.updated as string };
    this.schedulerCache.set(id, def);
    return def;
  }

  saveScheduler(def: SchedulerDef): { result: "created" | "updated" | "unchanged"; scheduler: SchedulerDef } {
    const errors = validateScheduler(def);
    if (errors.length) throw new EtudeError(`invalid scheduler: ${errors.join("; ")}`);
    const clean: SchedulerDef = {
      id: def.id,
      name: def.name,
      ...(def.description ? { description: def.description } : {}),
      ratings: def.ratings !== false,
      ...(def.options?.length ? { options: def.options } : {}),
      ...(def.stats ? { stats: { groupBy: def.stats.groupBy, ...(def.stats.label ? { label: def.stats.label } : {}) } } : {}),
      schedule: def.schedule,
    };
    const old = this.db.get("SELECT def FROM schedulers WHERE id = ?", def.id);
    if (old && old.def === json(clean)) return { result: "unchanged", scheduler: clean };
    this.db.run(
      "INSERT INTO schedulers (id, def, builtin, updated) VALUES (?, ?, 0, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def, builtin = 0, updated = excluded.updated",
      clean.id,
      json(clean),
      iso(),
    );
    this.schedulerCache.delete(def.id);
    return { result: old ? "updated" : "created", scheduler: clean };
  }

  /** Puts an edited built-in scheduler back to the shipped version. */
  resetScheduler(id: string) {
    const shipped = loadBuiltinSchedulers(this.builtinSchedulersDir).find((s) => s.id === id);
    if (!shipped) throw new EtudeError(`"${id}" is not a built-in scheduler`);
    this.db.run("UPDATE schedulers SET def = ?, builtin = 1, updated = ? WHERE id = ?", json(shipped), iso(), id);
    this.schedulerCache.delete(id);
  }

  deleteScheduler(id: string) {
    const row = this.db.get("SELECT builtin FROM schedulers WHERE id = ?", id);
    if (!row) throw new EtudeError(`unknown scheduler "${id}"`, 404);
    if (row.builtin) throw new EtudeError("built-in schedulers can't be deleted");
    const users = [
      ...this.db.all("SELECT name, config FROM decks").filter((d) => parse<Partial<PresetConfig>>(d.config, {}).scheduler === id).map((d) => `deck ${d.name}`),
      ...this.db.all("SELECT id, config FROM presets").filter((p) => parse<Partial<PresetConfig>>(p.config, {}).scheduler === id).map((p) => `preset ${p.id}`),
      ...this.db.all("SELECT id, def FROM types").filter((t) => parse<Partial<CardTypeDef>>(t.def, {}).scheduler === id).map((t) => `type ${t.id}`),
    ];
    if (users.length) throw new EtudeError(`scheduler "${id}" is used by ${users.slice(0, 5).join(", ")}${users.length > 5 ? ", …" : ""}`, 409);
    this.db.run("DELETE FROM schedulers WHERE id = ?", id);
    this.schedulerCache.delete(id);
  }

  /** The script scheduler a config uses, or null for FSRS (and for a scheduler that no longer exists). */
  private scriptFor(cfg: PresetConfig): SchedulerDef | null {
    if (!cfg.scheduler || cfg.scheduler === FSRS) return null;
    try {
      return this.scheduler(cfg.scheduler);
    } catch {
      return null;
    }
  }

  private checkSchedulerRef(config: Partial<PresetConfig> | undefined) {
    const id = config?.scheduler;
    if (!id || id === FSRS) return;
    if (!this.db.get("SELECT 1 AS x FROM schedulers WHERE id = ?", id)) throw new EtudeError(`unknown scheduler "${id}" (see \`etude scheduler list\`)`);
  }

  /** Day starts from `at`'s study day onward: what a scheduler script gets as `ctx.day`. */
  private dayStarts(at: Date): string[] {
    const hour = this.settings().dayStartHour;
    const first = this.dayStart(at, hour);
    const out: string[] = [];
    for (let i = 0; i <= DAY_HORIZON; i++) {
      const d = new Date(first.getFullYear(), first.getMonth(), first.getDate() + i, hour);
      out.push(d.toISOString());
    }
    return out;
  }

  /** Runs a card's script scheduler for one answer. */
  private runScheduler(
    def: SchedulerDef,
    cfg: PresetConfig,
    card: CardRow & { created?: string; sync_reset?: string | null },
    attempt: ScriptAttempt,
    t: Date,
    historyOverride?: { at: string; rating: number | null; score: number | null }[],
    countOverride?: number,
  ) {
    const dayStart = iso(this.dayStart(t));
    const history =
      historyOverride !== undefined
        ? historyOverride.slice(-50)
        : this.db
            .all<{ ts: string; rating: number; score: number | null }>(
              "SELECT ts, rating, score FROM reviews WHERE card_id = ? AND practice = 0 AND (? IS NULL OR ts > ?) AND ts <= ? ORDER BY ts DESC LIMIT 50",
              card.id,
              card.sync_reset ?? null,
              card.sync_reset ?? null,
              iso(t),
            )
            .reverse()
            .map((h) => ({ at: h.ts, rating: h.rating || null, score: h.score }));
    // Only the history exposed to a script is capped. A drill can ask for up to 100 runs.
    const doneToday = countOverride ?? (history.length === 50 && history[0].at >= dayStart
      ? this.db.get("SELECT count(*) AS n FROM reviews WHERE card_id=? AND practice=0 AND ts>=? AND ts<=? AND (? IS NULL OR ts>?)",
          card.id, dayStart, iso(t), card.sync_reset ?? null, card.sync_reset ?? null)!.n
      : history.filter((h) => h.at >= dayStart).length);
    const sc: ScriptCard = { state: parse(card.sched_state ?? null, null), reps: card.reps, due: card.due, lastReview: card.last_review, created: card.created ?? card.due };
    const ctx: ScriptCtx = { now: iso(t), day: this.dayStarts(t), doneToday, history };
    try {
      return runSchedule(def, sc, attempt, resolveOptions(def, cfg.schedulerOptions), ctx, sched.cardKey(card));
    } catch (e) {
      if (e instanceof SchedulerError || e instanceof ScriptError) throw new EtudeError(`scheduler "${def.id}": ${e.message}`);
      throw e;
    }
  }

  private scheduleReview(c: CardRow, rating: Rating, t: Date, cfg: PresetConfig) {
    const { next, dueUncapped } = sched.schedule(c, rating, t, cfg);
    const hasEasyDays = Array.isArray(cfg.easyDays) && cfg.easyDays.length === 7 && cfg.easyDays.some((w) => w < 1);
    if (next.state === 2 && next.scheduled_days >= 2 && (cfg.enableLoadBalance || hasEasyDays) && next.due === dueUncapped) {
      const dayStartHour = this.settings().dayStartHour;
      const countsByDay = new Map<string, number>();
      if (cfg.enableLoadBalance) {
        const baseDay = this.dayStart(t, dayStartHour);
        const baseDays = Math.round(next.scheduled_days);
        const delta = Math.max(
          baseDays < 3 ? 0 : baseDays < 7 ? 1 : Math.max(1, Math.min(Math.round(baseDays * 0.05), 14)),
          hasEasyDays ? 2 : 0,
        );
        const boundary = (offset: number) => new Date(baseDay.getFullYear(), baseDay.getMonth(), baseDay.getDate() + offset, dayStartHour);
        const winStart = boundary(Math.max(1, baseDays - delta));
        const winEnd = boundary(Math.min(Math.max(1, Math.floor(cfg.maximumInterval)), baseDays + delta) + 1);
        const dueRows = this.db.all<{ due: string }>(
          `SELECT c.due FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id
           WHERE c.state = 2 AND c.suspended = 0 AND i.archived = 0 AND d.archived = 0
             AND c.id != ? AND c.due >= ? AND c.due < ?`,
          c.id,
          iso(winStart),
          iso(winEnd),
        );
        for (const r of dueRows) {
          const k = sched.studyDayKey(this.dayStart(new Date(r.due), dayStartHour));
          countsByDay.set(k, (countsByDay.get(k) ?? 0) + 1);
        }
      }
      const chosen = sched.pickBalancedInterval(
        next.scheduled_days,
        t,
        cfg.maximumInterval,
        cfg.deadline,
        cfg.deadlineMargin,
        dayStartHour,
        countsByDay,
        cfg.easyDays,
        cfg.enableLoadBalance,
      );
      if (chosen !== next.scheduled_days) {
        const shifted = new Date(t);
        shifted.setDate(shifted.getDate() + chosen);
        next.due = sched.capToDeadline(shifted, t, cfg).toISOString();
        next.scheduled_days = chosen;
      }
    }
    return next;
  }

  /** What the rating buttons (or the single Next) would do for a card right now. */
  private previewFor(c: CardRow & { deck: string; created?: string }, cfg: PresetConfig, t: Date): { intervals: Record<Rating, string>; scheduler: StudyCard["scheduler"] } {
    const def = this.scriptFor(cfg);
    const out = {} as Record<Rating, string>;
    if (!def) {
      const scheduler = { id: FSRS, name: "FSRS", ratings: true, next: null };
      if (!cfg.enableLoadBalance && !cfg.easyDays?.some((w) => w < 1)) return { intervals: sched.preview(c, t, cfg), scheduler };
      for (const r of [1, 2, 3, 4] as const) out[r] = this.scheduleReview(c, r, t, cfg).due;
      return { intervals: out, scheduler };
    }
    let next: string | null = null;
    try {
      if (def.ratings !== false) for (const r of [1, 2, 3, 4] as Rating[]) out[r] = this.runScheduler(def, cfg, c, { rating: r, score: null, verdict: null, details: null, ms: null, at: iso(t) }, t).due;
      else {
        next = this.runScheduler(def, cfg, c, { rating: null, score: null, verdict: null, details: null, ms: null, at: iso(t) }, t).due;
        for (const r of [1, 2, 3, 4] as Rating[]) out[r] = next;
      }
    } catch {
      for (const r of [1, 2, 3, 4] as Rating[]) out[r] ??= iso(t);
    }
    return { intervals: out, scheduler: { id: def.id, name: def.name, ratings: def.ratings !== false, next } };
  }

  // ------------------------------------------------------------------- types

  private syncBuiltinTypes(dir: string) {
    const ts = iso();
    const defs = loadBuiltinTypes(dir).map(splitAssets);
    // Most opens change nothing; skip the write lock then.
    const stale = defs.filter(({ def, assets }) => {
      const row = this.db.get("SELECT def, builtin FROM types WHERE id = ?", def.id);
      return !row || (row.builtin !== 0 && (row.def !== json(def) || this.assetsDiffer(def.id, assets ?? {})));
    });
    if (stale.length) this.db.tx(() => {
      for (const { def, assets } of stale) {
        const row = this.db.get("SELECT builtin FROM types WHERE id = ?", def.id);
        // A built-in the user has edited (builtin = 0) is theirs now; leave it alone.
        if (row && row.builtin === 0) continue;
        const delta = this.writeAssets(def.id, assets ?? {});
        this.db.run(
          "INSERT INTO types (id, def, builtin, updated) VALUES (?, ?, 1, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def, updated = CASE WHEN types.def = excluded.def AND ? = 0 THEN types.updated ELSE excluded.updated END",
          def.id,
          json(def),
          ts,
          Number(assetsChanged(delta)),
        );
        this.reindexItems({ type: def });
      }
    });
    this.typeCache.clear();
    this.builtinDir = dir;
  }
  private builtinDir = BUILTIN_TYPES_DIR;

  /**
   * Every stored type. `shipped`: a type with this id ships in the built-in types directory.
   * `edited`: shipped, but the user saved their own version (builtin = 0), so it can be reset.
   */
  listTypes() {
    let shipped: Set<string>;
    try {
      shipped = new Set(loadBuiltinTypes(this.builtinDir, { assets: false }).map((t) => t.id));
    } catch {
      shipped = new Set();
    }
    const files = new Map<string, { name: string; size: number }[]>();
    for (const a of this.db.all("SELECT type_id, name, size FROM type_assets ORDER BY type_id, name")) {
      const list = files.get(a.type_id) ?? [];
      list.push({ name: a.name, size: a.size });
      files.set(a.type_id, list);
    }
    // One pass over the items for every type's counts (a count per type read the whole table each time).
    const counts = new Map(this.db.all<{ type: string; items: number; archived: number }>("SELECT type, TOTAL(archived = 0) AS items, TOTAL(archived = 1) AS archived FROM items GROUP BY type").map((r) => [r.type, r]));
    return this.db
      .all<{ id: string; def: string; builtin: number; updated: string; folder: string }>("SELECT t.id, t.def, t.builtin, t.updated, COALESCE(p.folder, '') AS folder FROM types t LEFT JOIN type_placement p ON p.type_id = t.id ORDER BY t.builtin DESC, t.id")
      .map((r) => ({ ...r, items: counts.get(r.id)?.items ?? 0, archived: counts.get(r.id)?.archived ?? 0 }))
      .map((r) => {
        const def = parse<CardTypeDef>(r.def, {} as CardTypeDef);
        const isShipped = shipped.has(r.id);
        return {
          id: r.id,
          name: def.name,
          description: def.description ?? "",
          builtin: !!r.builtin,
          shipped: isShipped,
          edited: isShipped && !r.builtin,
          updated: r.updated,
          items: r.items,
          archived: r.archived,
          grader: def.grader?.kind,
          folder: r.folder as string,
          assetFiles: files.get(r.id) ?? [],
          faces: def.faces?.length ? def.faces : ["main"],
          scheduler: def.scheduler ?? null,
          showVerdict: def.showVerdict !== false,
        };
      });
  }

  // ------------------------------------------------------------ type folders
  // Folders only organize the Types page; they never change a type or its items.

  /** Every folder path, sorted, including the parents of nested ones. */
  listTypeFolders(): string[] {
    const paths = new Set<string>();
    const add = (p: string) => {
      const parts = deckParts(p);
      for (let i = 1; i <= parts.length; i++) paths.add(parts.slice(0, i).join("::"));
    };
    for (const r of this.db.all("SELECT path FROM type_folders")) add(r.path);
    for (const r of this.db.all("SELECT folder FROM type_placement")) add(r.folder);
    return [...paths].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  }

  /** Creates a folder (and its parents). Returns the normalized path. */
  createTypeFolder(path: string): string {
    const p = normDeck(path);
    if (!p) throw new EtudeError("folder name can't be empty");
    const parts = deckParts(p);
    this.db.tx(() => {
      for (let i = 1; i <= parts.length; i++) this.db.run("INSERT OR IGNORE INTO type_folders (path) VALUES (?)", parts.slice(0, i).join("::"));
    });
    return p;
  }

  /** Puts a type in a folder ("" takes it out of every folder). The folder is created if needed. */
  moveType(id: string, folder: string): string {
    if (!this.db.get("SELECT 1 AS x FROM types WHERE id = ?", id)) throw new EtudeError(`unknown type "${id}"`, 404);
    const f = normDeck(folder ?? "");
    this.db.tx(() => {
      if (!f) this.db.run("DELETE FROM type_placement WHERE type_id = ?", id);
      else {
        this.createTypeFolder(f);
        this.db.run("INSERT INTO type_placement (type_id, folder) VALUES (?, ?) ON CONFLICT(type_id) DO UPDATE SET folder = excluded.folder", id, f);
      }
    });
    return f;
  }

  private underFolder(path: string) {
    return { eq: path, like: path.replace(/[\\%_]/g, "\\$&") + "::%" };
  }

  /** Renames or moves a folder with everything inside it (A::B → C::B). */
  renameTypeFolder(from: string, to: string): { from: string; to: string; folders: number; types: number } {
    const src = normDeck(from), dst = normDeck(to);
    if (!src || !dst) throw new EtudeError("folder names can't be empty");
    if (!this.listTypeFolders().includes(src)) throw new EtudeError(`no folder "${src}"`, 404);
    if (dst === src) return { from: src, to: dst, folders: 0, types: 0 };
    if (dst.startsWith(src + "::")) throw new EtudeError("a folder can't move inside itself");
    const { eq, like } = this.underFolder(src);
    let folders = 0, types = 0;
    this.db.tx(() => {
      // Implied folders (only parents of placements) become real rows so they survive the move.
      for (const p of this.listTypeFolders()) if (p === src || p.startsWith(src + "::")) this.db.run("INSERT OR IGNORE INTO type_folders (path) VALUES (?)", p);
      for (const r of this.db.all("SELECT path FROM type_folders WHERE path = ? OR path LIKE ? ESCAPE '\\'", eq, like)) {
        this.db.run("DELETE FROM type_folders WHERE path = ?", r.path);
        this.db.run("INSERT OR IGNORE INTO type_folders (path) VALUES (?)", dst + r.path.slice(src.length));
        folders++;
      }
      for (const r of this.db.all("SELECT type_id, folder FROM type_placement WHERE folder = ? OR folder LIKE ? ESCAPE '\\'", eq, like)) {
        this.db.run("UPDATE type_placement SET folder = ? WHERE type_id = ?", dst + r.folder.slice(src.length), r.type_id);
        types++;
      }
      this.createTypeFolder(dst);
    });
    return { from: src, to: dst, folders, types };
  }

  /**
   * Deletes a folder and the folders inside it. Types are never deleted: everything that was
   * inside moves up to the deleted folder's parent.
   */
  deleteTypeFolder(path: string): { deleted: string; folders: number; moved: string[] } {
    const p = normDeck(path);
    if (!this.listTypeFolders().includes(p)) throw new EtudeError(`no folder "${p}"`, 404);
    const parent = deckParts(p).slice(0, -1).join("::");
    const { eq, like } = this.underFolder(p);
    const moved: string[] = [];
    let folders = 0;
    this.db.tx(() => {
      folders = this.listTypeFolders().filter((f) => f === p || f.startsWith(p + "::")).length;
      this.db.run("DELETE FROM type_folders WHERE path = ? OR path LIKE ? ESCAPE '\\'", eq, like);
      for (const r of this.db.all("SELECT type_id FROM type_placement WHERE folder = ? OR folder LIKE ? ESCAPE '\\'", eq, like)) {
        moved.push(r.type_id);
        if (parent) this.db.run("UPDATE type_placement SET folder = ? WHERE type_id = ?", parent, r.type_id);
        else this.db.run("DELETE FROM type_placement WHERE type_id = ?", r.type_id);
      }
      if (parent) this.createTypeFolder(parent);
    });
    return { deleted: p, folders, moved };
  }

  type(id: string): CardTypeDef & { updated: string; builtin: boolean } {
    const hit = this.deckRead?.types.get(id);
    if (hit) return hit;
    const def = this.readType(id);
    this.deckRead?.types.set(id, def);
    return def;
  }

  private readType(id: string) {
    // Called for every card in a queue or the stats: the definition (templates, scripts) is big, so
    // it's read only when the type changed since it was cached.
    const row = this.db.get<{ updated: string; builtin: number }>("SELECT updated, builtin FROM types WHERE id = ?", id);
    if (!row) throw new EtudeError(`unknown type "${id}"`, 404);
    const cached = this.typeCache.get(id) as (CardTypeDef & { updated: string; builtin: boolean }) | undefined;
    if (cached && cached.updated === row.updated && cached.builtin === !!row.builtin) return cached;
    const text = this.db.get<{ def: string }>("SELECT def FROM types WHERE id = ?", id)!.def;
    const def = { ...parse<CardTypeDef>(text, {} as CardTypeDef), updated: row.updated, builtin: !!row.builtin };
    this.typeCache.set(id, def);
    return def;
  }

  saveType(def: CardTypeDef): CardTypeDef {
    return this.saveTypeReport(def).type;
  }

  /**
   * Saves a type and says what changed. `def.assets` replaces the type's asset set (names left out
   * are removed); without `assets` the stored assets stay as they are.
   */
  saveTypeReport(def: CardTypeDef): { type: CardTypeDef; result: "created" | "updated" | "unchanged"; assets: AssetDelta | null; leftover: { cards: number; reviews: number } | null } {
    const errors = validateType(def);
    if (errors.length) throw new EtudeError(`invalid type: ${errors.join("; ")}`);
    const clean: CardTypeDef = {
      id: def.id,
      name: def.name,
      description: def.description ?? "",
      ...(def.faces ? { faces: def.faces } : {}),
      ...(def.facesWhen ? { facesWhen: def.facesWhen } : {}),
      fields: def.fields,
      ...(def.titleField ? { titleField: def.titleField } : {}),
      ...(def.prepare ? { prepare: def.prepare } : {}),
      template: { html: def.template.html, css: def.template.css ?? "", js: def.template.js ?? "" },
      ...(def.home !== undefined ? { home: def.home === "catalog" ? "catalog" : { html: def.home.html, css: def.home.css ?? "", js: def.home.js ?? "" } } : {}),
      grader: def.grader,
      ...(def.instructions ? { instructions: def.instructions } : {}),
      ...(def.demo ? { demo: def.demo } : {}),
      ...(def.metrics?.length ? { metrics: def.metrics } : {}),
      ...(def.showVerdict === false ? { showVerdict: false } : {}),
      ...(def.fitScreen ? { fitScreen: true } : {}),
      ...(def.leadFaces?.length ? { leadFaces: def.leadFaces } : {}),
      ...(def.scheduler ? { scheduler: def.scheduler } : {}),
      ...(def.scheduler && def.schedulerOptions && Object.keys(def.schedulerOptions).length ? { schedulerOptions: def.schedulerOptions } : {}),
      ...(def.skills && Object.keys(def.skills).length ? { skills: def.skills } : {}),
      ...(def.variants ? { variants: def.variants } : {}),
      ...(def.passAt !== undefined ? { passAt: def.passAt } : {}),
    };
    this.checkSchedulerRef({ scheduler: clean.scheduler });
    const old = this.db.get("SELECT def FROM types WHERE id = ?", def.id);
    const sameDef = !!old && old.def === json(clean);
    if (sameDef && (def.assets === undefined || !this.assetsDiffer(def.id, def.assets))) {
      return { type: clean, result: "unchanged", assets: def.assets === undefined ? null : this.unchangedDelta(def.id), leftover: null };
    }
    let assets: AssetDelta | null = null;
    let leftover: { cards: number; reviews: number } | null = null;
    this.db.tx(() => {
      this.db.run(
        "INSERT INTO types (id, def, builtin, updated) VALUES (?, ?, 0, ?) ON CONFLICT(id) DO UPDATE SET def = excluded.def, builtin = 0, updated = excluded.updated",
        clean.id,
        json(clean),
        iso(),
      );
      if (def.assets !== undefined) assets = this.writeAssets(clean.id, def.assets);
      if (!sameDef) {
        leftover = this.ensureCardsForType(clean.id);
        this.reindexItems({ type: clean });
      }
      // A new preferred scheduler: replay the history of the cards it now schedules (or stopped scheduling).
      const was = parse<Partial<CardTypeDef>>(old?.def, {});
      if (old && json([was.scheduler ?? null, was.schedulerOptions ?? null]) !== json([clean.scheduler ?? null, clean.schedulerOptions ?? null])) {
        this.typeCache.delete(clean.id);
        const decks = new Map<string, boolean>();
        const follows = (deck: string) => {
          if (!decks.has(deck)) decks.set(deck, !this.configLayers(deck).some((l) => l.scheduler !== undefined));
          return decks.get(deck)!;
        };
        this.replayCards(
          this.db
            .all(`SELECT c.*, d.name AS deck, i.type, i.created FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE i.type = ?`, clean.id)
            .filter((c) => follows(c.deck)),
        );
      }
    });
    this.typeCache.delete(def.id);
    return { type: clean, result: old ? "updated" : "created", assets, leftover };
  }

  // ------------------------------------------------------------ type assets

  /** A type's asset files: name, size and content hash (never the bytes). */
  typeAssets(id: string): AssetInfo[] {
    return listTypeAssets(this.db, id);
  }

  /** One asset's bytes, or undefined. */
  typeAsset(id: string, name: string): { bytes: Uint8Array; hash: string; size: number } | undefined {
    return readTypeAsset(this.db, id, name);
  }

  /** The type's assets in their JSON form, `{ name: base64 }`. */
  typeAssetData(id: string): Record<string, string> {
    return readTypeAssetData(this.db, id);
  }

  /** The stored definition plus its assets as base64, the way packs, exports and the market carry it. */
  typeWithAssets(id: string): CardTypeDef {
    const { updated: _u, builtin: _b, ...def } = this.type(id) as CardTypeDef & { updated?: string; builtin?: boolean };
    const assets = this.typeAssetData(id);
    return Object.keys(assets).length ? { ...def, assets } : def;
  }

  private assetsDiffer(id: string, assets: Record<string, string>): boolean {
    return typeAssetsDiffer(this.db, id, assets);
  }

  private unchangedDelta(id: string): AssetDelta {
    return unchangedAssetDelta(this.db, id);
  }

  /** Replaces a type's asset set with `assets`. */
  private writeAssets(id: string, assets: Record<string, string>): AssetDelta {
    return writeTypeAssets(this.db, id, assets);
  }

  /** Restores a built-in type that was edited back to the shipped version. */
  resetType(id: string) {
    const found = loadBuiltinTypes(this.builtinDir).find((t) => t.id === id);
    if (!found) throw new EtudeError(`"${id}" is not a built-in type`);
    const { def: shipped, assets } = splitAssets(found);
    this.db.tx(() => {
      this.db.run("UPDATE types SET def = ?, builtin = 1, updated = ? WHERE id = ?", json(shipped), iso(), id);
      this.writeAssets(id, assets ?? {});
      this.reindexItems({ type: shipped });
    });
    this.typeCache.delete(id);
  }

  /** The items using a type (archived ones among them), with their cards and reviews: what deleting it with its items takes. */
  typeUsage(id: string): { items: number; archived: number; cards: number; reviews: number } {
    const r = this.db.get<{ items: number; archived: number; cards: number; reviews: number }>(
      `SELECT COUNT(*) AS items, COALESCE(SUM(i.archived), 0) AS archived,
         (SELECT COUNT(*) FROM cards c JOIN items j ON j.id = c.item_id WHERE j.type = ?) AS cards,
         (SELECT COUNT(*) FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items j ON j.id = c.item_id WHERE j.type = ?) AS reviews
       FROM items i WHERE i.type = ?`,
      id,
      id,
      id,
    )!;
    return { items: r.items, archived: r.archived, cards: r.cards, reviews: r.reviews };
  }

  /** The decks holding a type's items (archived ones left out), most cards first. */
  typeDecks(id: string): { deck: string; items: number; cards: number }[] {
    return this.db
      .all<{ deck: string; items: number; cards: number }>(
        `SELECT d.name AS deck, COUNT(DISTINCT i.id) AS items, COUNT(c.id) AS cards
       FROM items i JOIN decks d ON d.id = i.deck_id LEFT JOIN cards c ON c.item_id = i.id
       WHERE i.type = ? AND i.archived = 0 GROUP BY d.name ORDER BY cards DESC, d.name`,
        id,
      )
      .map((r) => ({ deck: r.deck, items: r.items, cards: r.cards }));
  }

  /**
   * Deletes a custom type. Items using it (archived ones count) stop it, unless `items` deletes them
   * too, with their cards and review history. Returns what went with it.
   */
  deleteType(id: string, opts: { items?: boolean } = {}): { items: number; cards: number; reviews: number } {
    const row = this.db.get("SELECT builtin FROM types WHERE id = ?", id);
    if (row?.builtin) throw new EtudeError("built-in types can't be deleted");
    const used = this.typeUsage(id);
    if (used.items && !opts.items)
      throw new EtudeError(`type "${id}" is used by ${used.items} item(s)${used.archived === used.items ? ", all archived" : used.archived ? `, ${used.archived} of them archived` : ""}`);
    this.db.tx(() => {
      // Cards, their attempts and reviews, and tags go with the items.
      if (opts.items) this.db.run("DELETE FROM items WHERE type = ?", id);
      this.db.run("DELETE FROM types WHERE id = ?", id);
      this.db.run("DELETE FROM type_placement WHERE type_id = ?", id);
      this.db.run("DELETE FROM type_assets WHERE type_id = ?", id);
    });
    this.typeCache.delete(id);
    this.resetTypePrefs(id);
    return opts.items ? { items: used.items, cards: used.cards, reviews: used.reviews } : { items: 0, cards: 0, reviews: 0 };
  }

  /**
   * Creates the cards a type's items are missing, and counts the leftovers: cards on faces it no longer
   * makes, which stay until deleted (see `leftoverCards`).
   */
  private ensureCardsForType(typeId: string): { cards: number; reviews: number } {
    const def = this.type(typeId);
    const ts = iso();
    const gone: number[] = [];
    for (const it of this.db.all("SELECT id, fields, archived FROM items WHERE type = ?", typeId)) {
      const faces = this.facesMade(def, parse<Record<string, unknown>>(it.fields, {}));
      for (const face of faces ?? def.faces ?? ["main"]) this.db.run("INSERT OR IGNORE INTO cards (item_id, face, due) VALUES (?, ?, ?)", it.id, face, ts);
      if (!it.archived) for (const c of leftoversOf(this.db.all<{ id: number; face: string }>("SELECT id, face FROM cards WHERE item_id = ?", it.id), faces)) gone.push(c.id);
    }
    const reviews = gone.length ? this.reviewsPerCard() : new Map<number, number>();
    return { cards: gone.length, reviews: gone.reduce((n, id) => n + (reviews.get(id) ?? 0), 0) };
  }

  /**
   * The faces an item should have. Without `facesWhen` that's the type's `faces`; with it the script
   * is authoritative for the item, so it can leave faces out (an unused cloze) or add one (`c4` in a
   * note that gained a fourth cloze). Cards that already exist are never removed.
   */
  facesFor(def: CardTypeDef, fields: Record<string, unknown>): string[] {
    // A broken script must not stop items from being saved; fall back to every face.
    return this.facesMade(def, fields) ?? def.faces ?? ["main"];
  }

  /** The faces a type makes for an item, or null when its `facesWhen` fails or doesn't return a list. */
  private facesMade(def: CardTypeDef, fields: Record<string, unknown>): string[] | null {
    if (!def.facesWhen) return def.faces ?? ["main"];
    try {
      const out = runScript<string[]>(def.facesWhen!, { params: ["fields"], args: { fields }, where: `${def.id}/facesWhen` });
      return Array.isArray(out) ? [...new Set(out.filter((f) => typeof f === "string" && /^[\w-]+$/.test(f)))] : null;
    } catch {
      return null;
    }
  }

  /**
   * Cards on faces their item's type no longer makes, after its `faces` or `facesWhen` changed. Saving a
   * type never removes them, so their history isn't lost by accident. An item keeps every card when its
   * faces can't be worked out (a failing `facesWhen`) or when it would be left with none. Archived items
   * are left alone, like everywhere else: their cards never come up anyway.
   */
  leftoverCards(opts: { type?: string; face?: string } = {}): LeftoverCard[] {
    // Finding them runs facesWhen for every item, so the answer is kept until items, cards, reviews or types change.
    const key = this.db.get<{ k: string }>(
      "SELECT total_changes() || ':' || (SELECT data_version FROM pragma_data_version) AS k",
    )!.k;
    if (this.leftovers?.key !== key) this.leftovers = { key, cards: this.findLeftoverCards() };
    return this.leftovers.cards.filter((c) => (!opts.type || c.type === opts.type) && (!opts.face || c.face === opts.face));
  }

  /**
   * facesWhen's answer for each item, kept until its fields or its type change: it runs a script per
   * item. Keyed by the fields themselves, since a write (sync) can change them without `updated`.
   */
  private facesKnown = new Map<string, { key: string; faces: string[] | null }>();

  private findLeftoverCards(): LeftoverCard[] {
    const rows = this.db.all<{ id: number; item_id: string; face: string; type: string; fields: string }>(
      "SELECT c.id, c.item_id, c.face, i.type, i.fields FROM cards c JOIN items i ON i.id = c.item_id WHERE i.archived = 0 ORDER BY i.ord, i.id, c.id",
    );
    const defs = new Map<string, CardTypeDef | null>();
    const defFor = (id: string) => {
      if (!defs.has(id)) {
        let def: CardTypeDef | null = null;
        try {
          def = this.type(id);
        } catch {}
        defs.set(id, def);
      }
      return defs.get(id)!;
    };
    const out: LeftoverCard[] = [];
    for (let i = 0; i < rows.length; ) {
      let j = i;
      while (j < rows.length && rows[j].item_id === rows[i].item_id) j++;
      const cards = rows.slice(i, j);
      i = j;
      const def = defFor(cards[0].type);
      if (!def) continue;
      const { item_id: item, fields } = cards[0];
      const key = `${cards[0].type}|${(def as { updated?: string }).updated}|${fields.length}:${hashString(fields)}`;
      let known = this.facesKnown.get(item);
      if (known?.key !== key) this.facesKnown.set(item, (known = { key, faces: this.facesMade(def, parse<Record<string, unknown>>(fields, {})) }));
      for (const c of leftoversOf(cards, known.faces)) out.push({ cardId: c.id, itemId: c.item_id, type: c.type, face: c.face, reviews: 0 });
    }
    if (out.length) {
      const reviews = this.reviewsPerCard();
      for (const c of out) c.reviews = reviews.get(c.cardId) ?? 0;
    }
    return out;
  }

  private reviewsPerCard(): Map<number, number> {
    return new Map(this.db.all<{ card_id: number; n: number }>("SELECT card_id, COUNT(*) AS n FROM reviews GROUP BY card_id").map((r) => [r.card_id, r.n]));
  }

  /** Leftover cards counted per type and face, with the history that would go with them. */
  leftoverReport(opts: { type?: string; face?: string } = {}): LeftoverReport {
    const cards = this.leftoverCards(opts);
    const faces = new Map<string, LeftoverReport["faces"][number]>();
    for (const c of cards) {
      const key = `${c.type}\u0000${c.face}`;
      let f = faces.get(key);
      if (!f) {
        let typeName = c.type;
        try {
          typeName = this.type(c.type).name;
        } catch {}
        faces.set(key, (f = { type: c.type, typeName, face: c.face, cards: 0, reviews: 0 }));
      }
      f.cards++;
      f.reviews += c.reviews;
    }
    return { cards: cards.length, reviewed: cards.filter((c) => c.reviews).length, reviews: cards.reduce((n, c) => n + c.reviews, 0), faces: [...faces.values()] };
  }

  /** Deletes leftover cards (every one, one type's, or one face's) with their review history. */
  deleteLeftoverCards(opts: { type?: string; face?: string } = {}): { cards: number; reviews: number } {
    const doomed = this.leftoverCards(opts);
    this.db.tx(() => {
      for (const c of doomed) this.db.run("DELETE FROM cards WHERE id = ?", c.cardId);
    });
    return { cards: doomed.length, reviews: doomed.reduce((n, c) => n + c.reviews, 0) };
  }

  private ensureCards(itemId: string, def: CardTypeDef, fields: Record<string, unknown>) {
    const ts = iso();
    for (const face of this.facesFor(def, fields)) {
      if (this.db.get("SELECT 1 FROM cards WHERE item_id = ? AND face = ?", itemId, face)) continue;
      this.db.run("INSERT INTO cards (item_id, face, due) VALUES (?, ?, ?)", itemId, face, ts);
    }
  }

  /** After a type change, moves cards on faces the new type lacks onto its unused faces, in order, so their history stays live. */
  private carryCards(itemId: string, faces: string[]) {
    const cards = this.db.all<{ id: number; face: string }>("SELECT id, face FROM cards WHERE item_id = ? ORDER BY id", itemId);
    const open = faces.filter((f) => !cards.some((c) => c.face === f));
    for (const c of cards) {
      if (!open.length) break;
      if (!faces.includes(c.face)) this.db.run("UPDATE cards SET face = ? WHERE id = ?", open.shift()!, c.id);
    }
  }

  // ----------------------------------------------------------- decks/presets

  /** A picker selection identifies a deck, not permission to merge by name. null stages a new path. */
  private checkDestination(name: string, expected: number | null, retry?: string) {
    const parts = deckParts(name);
    for (let i = 1; i <= parts.length; i++) {
      const path = parts.slice(0, i).join("::");
      const row = this.db.get("SELECT id, archived FROM decks WHERE name = ? COLLATE NOCASE", path);
      if (row?.archived) throw new EtudeError("Deck is archived", 409);
      if (i < parts.length || (row?.id ?? null) === expected) continue;
      // An acknowledged or retried first item is allowed to find its own newly-created deck.
      if (row && expected === null && retry && this.db.get("SELECT 1 FROM items WHERE id = ? AND deck_id = ?", retry, row.id)) continue;
      throw new EtudeError("Deck changed. Choose the destination again.", 409);
    }
  }

  createDeck(name: string): number {
    return this.db.tx(() => {
      this.checkDestination(name, null);
      return this.ensureDeck(name);
    });
  }

  ensureDeck(name: string): number {
    if (String(name ?? "").includes("\u0000")) throw new EtudeError("deck name cannot contain NUL bytes");
    const parts = deckParts(name);
    if (!parts.length) throw new EtudeError("deck name is empty");
    if (parts.join("::").length > 500) throw new EtudeError("deck name is too long (at most 500 characters)");
    let id = 0;
    let prefix = "";
    for (let i = 0; i < parts.length; i++) {
      const path = prefix ? `${prefix}::${parts[i]}` : parts[i];
      const row = this.db.get<{ id: number; name: string }>(
        "SELECT id, name FROM decks WHERE name = ? COLLATE NOCASE ORDER BY (name = ?) DESC, id LIMIT 1",
        path,
        path,
      );
      if (row) {
        id = row.id;
        prefix = row.name;
      } else {
        id = Number(this.db.run("INSERT INTO decks (name) VALUES (?)", path).lastInsertRowid);
        prefix = path;
      }
    }
    return id;
  }

  private deckRow(nameOrId: string | number): Row {
    const norm = typeof nameOrId === "number" ? null : normDeck(nameOrId);
    const exact = norm && this.deckRead?.decks?.get(norm);
    if (exact) return exact;
    const row =
      typeof nameOrId === "number"
        ? this.db.get("SELECT * FROM decks WHERE id = ?", nameOrId)
        : this.db.get("SELECT * FROM decks WHERE name = ? COLLATE NOCASE ORDER BY (name = ?) DESC, id LIMIT 1", norm, norm);
    if (!row) throw new EtudeError(`unknown deck "${nameOrId}"`, 404);
    return row;
  }

  deck(nameOrId: string | number): Deck & { resolved: PresetConfig; inherited: PresetConfig; presetBase: PresetConfig } {
    const r = this.deckRow(nameOrId);
    return {
      ...this.deckFromRow(r),
      resolved: this.configFor(r.name),
      /** What applies before this deck's own overrides (parents and its preset). */
      inherited: this.configFor(r.name, { excludeOwn: true }),
      /** What applies before this deck's preset (parents only). */
      presetBase: this.configFor(r.name, { excludeOwn: true, excludePreset: true }),
    };
  }

  /** Card types in a deck (subdecks too) that pick their own scheduler, used while no deck layer sets one. */
  typeSchedulers(nameOrId: string | number): { type: string; name: string; scheduler: string; cards: number }[] {
    const deckName = this.deckRow(nameOrId).name;
    const prefix = deckName + "::";
    return this.db
      .all<{ type: string; cards: number }>(
        "SELECT i.type, COUNT(c.id) AS cards FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE i.archived = 0 AND (d.name = ? OR substr(d.name, 1, length(?)) = ?) GROUP BY i.type ORDER BY i.type",
        deckName,
        prefix,
        prefix,
      )
      .flatMap((r) => {
        const scheduler = this.typeSchedulerLayer(r.type)?.scheduler;
        return scheduler ? [{ type: r.type, name: this.type(r.type).name, scheduler, cards: r.cards }] : [];
      });
  }

  private deckFromRow(r: Row): Deck {
    return { id: r.id, name: r.name, presetId: r.preset_id, config: parse(r.config, {}), description: r.description, instructions: r.instructions, archived: !!r.archived, position: r.position ?? null, icon: r.icon ?? null };
  }

  updateDeck(nameOrId: string | number, patch: Partial<Pick<Deck, "presetId" | "config" | "description" | "instructions" | "archived" | "icon">> & { name?: string; skin?: string | null }) {
    const r = this.deckRow(nameOrId);
    if (patch.config) {
      const e = sched.validateConfig(patch.config);
      if (e.length) throw new EtudeError(e.join("; "));
      this.checkSchedulerRef(patch.config);
    }
    if (patch.presetId) this.preset(patch.presetId);
    const validatedIcon = patch.icon !== undefined ? deckIcon(patch.icon) : undefined;
    // Skin-only writes must not replace scheduling overrides (and vice versa).
    const skin = patch.skin !== undefined ? patch.skin : patch.config?.skin;
    if (skin != null && (typeof skin !== "string" || !/^(?:skin:[a-z0-9][a-z0-9-]{0,39}|media:files\/[0-9a-f]{64}\.(?:png|jpg|gif|webp|avif|svg|bmp))$/.test(skin))) {
      throw new EtudeError("deck skin must be skin:<id>, media:files/<image> or null");
    }
    let targetId: number = r.id;
    this.db.tx(() => {
      if (patch.name !== undefined && (String(patch.name).includes("\u0000") || normDeck(patch.name) !== r.name)) {
        targetId = this.renameDeck(r.name, patch.name);
      }
      const target = targetId === r.id ? r : this.deckRow(targetId);
      const icon = validatedIcon !== undefined ? validatedIcon : target.icon ?? null;
      let config = target.config;
      if (patch.config !== undefined || skin !== undefined) {
        const current = parse<Deck["config"]>(target.config, {});
        const next = { ...(patch.config ?? current) };
        const cover = skin === undefined ? current.skin : skin;
        if (cover == null) delete next.skin;
        else next.skin = cover;
        config = json(next);
      }
      this.db.run(
        "UPDATE decks SET preset_id = ?, config = ?, description = ?, instructions = ?, archived = ?, icon = ? WHERE id = ?",
        patch.presetId !== undefined ? patch.presetId : target.preset_id,
        config,
        patch.description !== undefined ? patch.description : target.description,
        patch.instructions !== undefined ? patch.instructions : target.instructions,
        patch.archived !== undefined ? Number(patch.archived) : target.archived,
        icon,
        targetId,
      );
    });
    return this.deck(targetId);
  }

  renameDeck(from: string, to: string): number {
    if (String(to ?? "").includes("\u0000")) throw new EtudeError("deck name cannot contain NUL bytes");
    const srcRow = this.deckRow(from);
    const src = srcRow.name as string;
    const dstParts = deckParts(to);
    if (!dstParts.length) throw new EtudeError("deck name is empty");
    let dst = dstParts.join("::");
    if (dst.length > 500) throw new EtudeError("deck name is too long (at most 500 characters)");
    if (dst === src) return srcRow.id;
    if (dst.startsWith(src + "::")) throw new EtudeError("can't move a deck inside itself");
    const srcPrefix = src + "::";
    return this.db.tx(() => {
      const parentRaw = dstParts.slice(0, -1).join("::");
      if (parentRaw) {
        const parentId = this.ensureDeck(parentRaw);
        const parentName = this.db.get<{ name: string }>("SELECT name FROM decks WHERE id = ?", parentId)!.name;
        dst = `${parentName}::${dstParts.at(-1)!}`;
        if (dst === src) return srcRow.id;
        if (dst.startsWith(src + "::")) throw new EtudeError("can't move a deck inside itself");
      }
      const rows = this.db.all<{ id: number; name: string }>(
        "SELECT id, name FROM decks WHERE name = ? OR substr(name, 1, length(?)) = ? ORDER BY length(name), id",
        src,
        srcPrefix,
        srcPrefix,
      );
      let targetId: number = srcRow.id;
      const destinations = new Map<string, string>();
      for (const r of rows) {
        const split = r.name.lastIndexOf("::");
        const parent = destinations.get(r.name.slice(0, split));
        const name = parent ? parent + r.name.slice(split) : dst + r.name.slice(src.length);
        if (name.length > 500) throw new EtudeError("deck name is too long (at most 500 characters)");
        const clash = this.db.get<{ id: number; name: string }>(
          "SELECT id, name FROM decks WHERE name = ? COLLATE NOCASE ORDER BY (name = ?) DESC, id LIMIT 1",
          name,
          name,
        );
        if (clash && clash.id !== r.id) {
          // Merge into the existing deck.
          destinations.set(r.name, clash.name);
          this.db.run("UPDATE items SET deck_id = ? WHERE deck_id = ?", clash.id, r.id);
          this.db.run("DELETE FROM decks WHERE id = ?", r.id);
          if (r.id === srcRow.id) targetId = clash.id;
        } else {
          destinations.set(r.name, name);
          this.db.run("UPDATE decks SET name = ? WHERE id = ?", name, r.id);
          if (r.id === srcRow.id) targetId = r.id;
        }
      }
      return targetId;
    });
  }

  /**
   * Moves a deck, with its subdecks, under `parent` ("" for the top level), keeping its own name,
   * and puts it at `index` among its new siblings (the end when left out). Refuses to merge: if
   * the new parent already has a deck of that name, rename one of them first.
   */
  moveDeck(name: string, parent: string, index?: number) {
    const src = this.deckRow(name).name;
    const p = normDeck(parent) ? this.deckRow(parent).name : "";
    if (p === src || p.startsWith(src + "::")) throw new EtudeError("can't move a deck inside itself");
    const leaf = deckParts(src).at(-1)!;
    const dst = p ? `${p}::${leaf}` : leaf;
    return this.db.tx(() => {
      if (dst !== src) {
        if (this.db.get("SELECT 1 FROM decks WHERE name = ? COLLATE NOCASE", dst)) throw new EtudeError(`${p ? `"${p}"` : "The top level"} already has a deck called "${leaf}"`, 409);
        this.renameDeck(src, dst);
      }
      const depth = deckParts(dst).length;
      const siblings = this.orderedDecks()
        .map((r) => r.name as string)
        .filter((n) => n !== dst && deckParts(n).length === depth && (!p || n.startsWith(p + "::")));
      const at = index === undefined || !Number.isFinite(index) ? siblings.length : Math.max(0, Math.min(siblings.length, Math.trunc(index)));
      siblings.splice(at, 0, dst);
      this.reorderDecks(p, siblings);
      return this.deck(dst);
    });
  }

  setDeckArchived(name: string, archived: boolean, opts: { subdecks?: boolean } = {}) {
    const src = this.deckRow(name).name;
    const prefix = src + "::";
    const names = this.db
      .all<{ name: string }>(
        "SELECT name FROM decks WHERE name = ? OR (? AND substr(name, 1, length(?)) = ?) ORDER BY name",
        src,
        Number(!!opts.subdecks),
        prefix,
        prefix,
      )
      .map((r) => r.name);
    this.db.tx(() => {
      for (const n of names) this.db.run("UPDATE decks SET archived = ? WHERE name = ?", Number(archived), n);
    });
    return { decks: names, archived };
  }

  /** All content a deck deletion would remove, including archived items and subdecks. */
  deckUsage(name: string): { items: number; cards: number } {
    const src = this.deckRow(name).name;
    const prefix = src + "::";
    const r = this.db.get<{ items: number; cards: number }>(
      "SELECT COUNT(DISTINCT i.id) AS items, COUNT(c.id) AS cards FROM items i JOIN decks d ON d.id = i.deck_id LEFT JOIN cards c ON c.item_id = i.id WHERE d.name = ? OR substr(d.name, 1, length(?)) = ?",
      src,
      prefix,
      prefix,
    )!;
    return { items: r.items, cards: r.cards };
  }

  /** Deleting content requires an explicit opt-in; cards and history go with their items. */
  deleteDeck(name: string, opts: { items?: boolean } = {}) {
    const src = this.deckRow(name).name;
    const prefix = src + "::";
    this.db.tx(() => {
      const n = this.deckUsage(src).items;
      if (n && !opts.items) throw new EtudeError(`deck "${src}" holds ${n} item(s); use --items to delete them too`);
      if (opts.items) this.db.run("DELETE FROM items WHERE deck_id IN (SELECT id FROM decks WHERE name = ? OR substr(name, 1, length(?)) = ?)", src, prefix, prefix);
      this.db.run("DELETE FROM decks WHERE name = ? OR substr(name, 1, length(?)) = ?", src, prefix, prefix);
    });
  }

  listPresets(): Preset[] {
    return this.db.all("SELECT * FROM presets ORDER BY name").map((r) => ({ id: r.id, name: r.name, config: parse(r.config, {}) }));
  }

  preset(id: string): Preset {
    const r = this.db.get("SELECT * FROM presets WHERE id = ?", id);
    if (!r) throw new EtudeError(`unknown preset "${id}"`, 404);
    return { id: r.id, name: r.name, config: parse(r.config, {}) };
  }

  savePreset(p: Preset): Preset {
    if (!TYPE_ID.test(p.id ?? "")) throw new EtudeError("preset id must be a lowercase slug");
    const e = sched.validateConfig(p.config ?? {});
    if (e.length) throw new EtudeError(e.join("; "));
    this.checkSchedulerRef(p.config);
    this.db.run(
      "INSERT INTO presets (id, name, config) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, config = excluded.config",
      p.id,
      p.name || p.id,
      json(p.config ?? {}),
    );
    return this.preset(p.id);
  }

  /** Deletes a preset nobody uses. Decks (archived ones too) must be moved off it first. */
  deletePreset(id: string) {
    this.preset(id);
    const used = this.db.all("SELECT name FROM decks WHERE preset_id = ? ORDER BY name", id);
    if (used.length) throw new EtudeError(`preset "${id}" is used by ${used.length} deck(s): ${used.slice(0, 5).map((d) => d.name).join(", ")}${used.length > 5 ? ", …" : ""}`, 409);
    this.db.run("DELETE FROM presets WHERE id = ?", id);
  }

  /** Collection-wide scheduling defaults: built-in defaults layered with Settings' scheduling knobs. */
  defaultPreset(): PresetConfig {
    return sched.resolveConfig(this.defaultPresetLayer());
  }

  private defaultPresetLayer(): Partial<PresetConfig> {
    const s = this.settings();
    return {
      newPerDay: s.newPerDay,
      reviewsPerDay: s.reviewsPerDay,
      desiredRetention: s.desiredRetention,
      learningSteps: [...s.learningSteps],
      relearningSteps: [...s.relearningSteps],
      newOrder: s.newOrder,
      reviewOrder: s.reviewOrder,
      newMix: s.newMix,
      burySiblings: s.burySiblings,
      buryReviewSiblings: s.buryReviewSiblings,
      newCardsIgnoreReviewLimit: s.newCardsIgnoreReviewLimit,
      leechThreshold: s.leechThreshold,
      leechAction: s.leechAction,
      maxAnswerSeconds: s.maxAnswerSeconds,
      audioAutoplay: s.audioAutoplay,
    };
  }

  /** Settings for a deck: defaults, then each ancestor's preset and own overrides, root first. */
  configFor(deckName: string, opts: { excludeOwn?: boolean; excludePreset?: boolean } = {}): PresetConfig {
    const cache = !opts.excludeOwn && !opts.excludePreset ? this.deckRead?.configs : undefined;
    const hit = cache?.get(deckName);
    if (hit) return hit;
    const cfg = sched.resolveConfig(...this.configLayers(deckName, opts));
    cache?.set(deckName, cfg);
    return cfg;
  }

  /**
   * A card's settings: its deck's, with its type's preferred scheduler underneath, so the type's
   * choice applies only when no deck layer (its own, its preset's or a parent's) sets `scheduler`.
   */
  cardConfig(deckName: string, typeId: string): PresetConfig {
    const layers = this.configLayers(deckName);
    if (layers.some((l) => l.scheduler !== undefined)) return sched.resolveConfig(...layers);
    return sched.resolveConfig(this.typeSchedulerLayer(typeId), ...layers);
  }

  private typeSchedulerLayer(typeId: string): Partial<PresetConfig> | null {
    let def: CardTypeDef;
    try {
      def = this.type(typeId);
    } catch {
      return null;
    }
    return def.scheduler ? { scheduler: def.scheduler, ...(def.schedulerOptions ? { schedulerOptions: def.schedulerOptions } : {}) } : null;
  }

  private configLayers(deckName: string, opts: { excludeOwn?: boolean; excludePreset?: boolean } = {}): Partial<PresetConfig>[] {
    const parts = deckParts(deckName);
    const layers: Partial<PresetConfig>[] = [this.defaultPresetLayer()];
    for (let i = 1; i <= parts.length; i++) {
      const name = parts.slice(0, i).join("::");
      const r = this.deckRead?.decks ? this.deckRead.decks.get(name) : this.db.get("SELECT preset_id, config FROM decks WHERE name = ?", name);
      if (!r) continue;
      const own = i === parts.length;
      if (r.preset_id && !(own && opts.excludePreset)) {
        const p = this.deckRead?.presets ? this.deckRead.presets.get(r.preset_id) : this.db.get("SELECT config FROM presets WHERE id = ?", r.preset_id);
        if (p) {
          const parsed = parse<Partial<PresetConfig>>(p.config, {});
          if (!own) delete parsed.home;
          delete parsed.todayLimits;
          layers.push(parsed);
        }
      }
      if (!(own && opts.excludeOwn)) {
        const parsed = parse<Partial<PresetConfig>>(r.config, {});
        if (!own) { delete parsed.home; delete parsed.todayLimits; }
        layers.push(parsed);
      }
    }
    return layers;
  }

  // ---------------------------------------------------------------- tags

  listTags() {
    return this.db.all(
      "SELECT t.tag, COUNT(*) AS items, m.instructions, m.description FROM item_tags t JOIN items i ON i.id = t.item_id AND i.archived = 0 LEFT JOIN tag_meta m ON m.tag = t.tag GROUP BY t.tag ORDER BY t.tag",
    );
  }

  /** Distinct tags used by non-archived items in a deck and its subdecks, sorted alphabetically. */
  deckTags(deck: string): string[] {
    const norm = normDeck(deck);
    if (!norm) return [];
    const row = this.db.get<{ name: string }>(
      "SELECT name FROM decks WHERE name = ? COLLATE NOCASE ORDER BY (name = ?) DESC, id LIMIT 1",
      norm,
      norm,
    );
    const resolved = row?.name ?? norm;
    const prefix = resolved + "::";
    return this.db
      .all<{ tag: string }>(
        `SELECT DISTINCT t.tag
           FROM item_tags t
           JOIN items i ON i.id = t.item_id
           JOIN decks d ON d.id = i.deck_id
          WHERE i.archived = 0 AND (d.name = ? OR substr(d.name, 1, length(?)) = ?)
          ORDER BY t.tag`,
        resolved,
        prefix,
        prefix,
      )
      .map((r) => r.tag);
  }

  setTagMeta(tag: string, meta: { instructions?: string; description?: string }) {
    const t = normTag(tag);
    this.db.run(
      "INSERT INTO tag_meta (tag, instructions, description) VALUES (?, ?, ?) ON CONFLICT(tag) DO UPDATE SET instructions = excluded.instructions, description = excluded.description",
      t,
      meta.instructions ?? "",
      meta.description ?? "",
    );
  }

  /** Renames a tag and every tag below it. */
  renameTag(from: string, to: string) {
    const src = normTag(from), dst = normTag(to);
    if (!src || !dst) throw new EtudeError("tag names can't be empty");
    if (src === dst) return;
    const prefix = src + "::";
    const rename = (tag: string) => tag === src || tag.startsWith(prefix) ? dst + tag.slice(src.length) : tag;
    this.db.tx(() => {
      const match = "tag = ? OR substr(tag, 1, length(?)) = ?";
      const rows = this.db.all(`SELECT id, tags FROM items WHERE id IN (SELECT item_id FROM item_tags WHERE ${match})`, src, prefix, prefix);
      for (const r of rows) {
        const tags = [...new Set(parse<string[]>(r.tags, []).map(rename))];
        this.db.run("UPDATE items SET tags = ?, updated = ? WHERE id = ?", json(tags), iso(), r.id);
        this.db.run("DELETE FROM item_tags WHERE item_id = ?", r.id);
        for (const tag of tags) this.db.run("INSERT INTO item_tags (item_id, tag) VALUES (?, ?)", r.id, tag);
      }
      const meta = this.db.all(`SELECT * FROM tag_meta WHERE ${match}`, src, prefix, prefix);
      this.db.run(`DELETE FROM tag_meta WHERE ${match}`, src, prefix, prefix);
      for (const r of meta) {
        this.db.run("INSERT OR IGNORE INTO tag_meta (tag, instructions, description) VALUES (?, ?, ?)", rename(r.tag), r.instructions, r.description);
      }
    });
  }

  // ------------------------------------------------------------------ items

  private itemFromRow(r: Row): Item {
    return {
      id: r.id,
      type: r.type,
      deck: r.deck,
      fields: parse(r.fields, {}),
      tags: parse(r.tags, []),
      source: r.source,
      notes: r.notes,
      archived: !!r.archived,
      created: r.created,
      updated: r.updated,
    };
  }

  item(id: string) {
    const r = this.db.get("SELECT i.*, d.name AS deck FROM items i JOIN decks d ON d.id = i.deck_id WHERE i.id = ?", id);
    if (!r) throw new EtudeError(`unknown item "${id}"`, 404);
    const cards = this.db.all<CardRow>("SELECT * FROM cards WHERE item_id = ? ORDER BY id", id);
    const cfg = this.cardConfig(r.deck, r.type);
    const t = now();
    return {
      ...this.itemFromRow(r),
      cards: cards.map((c) => ({ ...c, retrievability: this.scriptFor(cfg) ? null : sched.retrievability(c, t, cfg) })),
      reviews: this.db.all(
        "SELECT r.id, r.card_id, r.ts, r.rating, r.state, r.due_after, r.duration_ms, r.score, r.practice FROM reviews r JOIN cards c ON c.id = r.card_id WHERE c.item_id = ? ORDER BY r.ts DESC LIMIT 200",
        id,
      ),
      attempts: this.db
        .all("SELECT a.id, a.card_id, a.ts, a.answer, a.grade, a.practice FROM attempts a JOIN cards c ON c.id = a.card_id WHERE c.item_id = ? ORDER BY a.ts DESC LIMIT 50", id)
        .map((a) => ({ ...a, answer: parse(a.answer, null), grade: parse(a.grade, null) })),
    };
  }

  private checkItemFields(id: string, def: CardTypeDef, fields: Record<string, unknown>) {
    const errs = validateFields(def, fields);
    if (errs.length && typeof fields.generator !== "string") throw new EtudeError(`${id}: ${errs.join("; ")}`);
    if (typeof fields.generator === "string") {
      // A generated item must produce valid fields; try a few seeds now so mistakes surface at import.
      for (const seed of [1, 2, 3]) {
        const gen = this.generate(fields, seed, id);
        const e = validateFields(def, gen);
        if (e.length) throw new EtudeError(`${id}: generator output (seed ${seed}): ${e.join("; ")}`);
      }
    }
  }

  /** Returns a validated edit proposal without saving or changing scheduling. */
  async suggestItemEdit(id: string, instruction: string, opts: { fields?: Record<string, unknown> } = {}) {
    const item = this.item(id);
    if (typeof instruction !== "string" || !instruction.trim()) throw new EtudeError("describe how you want to change the card");
    const input = opts.fields === undefined ? item.fields : opts.fields;
    if (!input || typeof input !== "object" || Array.isArray(input)) throw new EtudeError("fields must be an object");
    const before = structuredClone(input);
    const def = this.type(item.type);
    try {
      const ai = this.settings().ai;
      if (ai.assistantEnabled === false) throw new EtudeError("AI assistant is off", 403);
      this.requireGradingProvider(ai.feedback);
      const proposal = await aiEditFields(ai, def, before, instruction.trim(), this.aiRun());
      const allowed = new Set([...def.fields.map((f) => f.name), ...Object.keys(before), "generator"]);
      const fields = { ...before, ...proposal.changes };
      for (const [name, value] of Object.entries(proposal.changes)) {
        if (!allowed.has(name)) throw new AiError(`language model returned an unknown field "${name}"`);
        if (value === null) delete fields[name];
      }
      try {
        if (fields.generator !== undefined && typeof fields.generator !== "string") throw new EtudeError("generator should be code");
        this.checkItemFields(id, def, { ...fieldDefaults(def), ...fields });
      } catch (e) {
        throw new AiError(`proposed edit is invalid: ${(e as Error).message}`);
      }
      const changed = [...new Set([...Object.keys(before), ...Object.keys(fields)])].filter((name) => JSON.stringify(before[name]) !== JSON.stringify(fields[name]));
      return { itemId: id, fields, changed, model: proposal.model, ms: proposal.ms, ...(proposal.cost != null ? { cost: proposal.cost } : {}) };
    } catch (e) {
      if (e instanceof AiError) throw new EtudeError(`couldn't edit the card: ${e.message}`, 502);
      throw e;
    }
  }

  /** The draft ID doubles as a retry key. Acquire the write lock before checking ownership or creating deck paths. */
  createItem(input: ItemInput & { createOnly?: boolean; expectedDeckId?: number | null }): { itemId: string; deck: string; deckId?: number; cardIds: number[]; created: boolean } {
    if (input.createOnly !== undefined && input.createOnly !== true) throw new EtudeError("createOnly must be true; use item edit to update");
    if (typeof input.id !== "string" || !ITEM_ID.test(input.id)) throw new EtudeError("invalid item id");
    if (typeof input.type !== "string" || typeof input.deck !== "string") throw new EtudeError("type and deck must be strings");
    if (!input.fields || typeof input.fields !== "object" || Array.isArray(input.fields)) throw new EtudeError("fields must be an object");
    if (input.tags !== undefined && (!Array.isArray(input.tags) || !input.tags.every((t) => typeof t === "string"))) throw new EtudeError("tags must be an array of strings");
    if ((input.source !== undefined && typeof input.source !== "string") || (input.notes !== undefined && typeof input.notes !== "string")) throw new EtudeError("source and notes must be strings");
    if (input.archived !== undefined && typeof input.archived !== "boolean") throw new EtudeError("archived must be a boolean");
    return this.db.tx(() => {
      if (input.expectedDeckId !== undefined) this.checkDestination(input.deck, input.expectedDeckId, input.id);
      const result = this.writeItem(input, { createOnly: true });
      const { deck, deckId } = this.db.get<{ deck: string; deckId: number }>("SELECT d.name AS deck, d.id AS deckId FROM items i JOIN decks d ON d.id = i.deck_id WHERE i.id = ?", input.id)!;
      const cardIds = this.db.all<{ id: number }>("SELECT id FROM cards WHERE item_id = ? ORDER BY id", input.id).map((c) => c.id);
      return { itemId: input.id, deck, ...(input.expectedDeckId !== undefined ? { deckId } : {}), cardIds, created: result === "created" };
    });
  }

  /** Creates or updates one item. Returns what happened. */
  /** Only update the item the editor opened. A sync or a second window may have changed it. */
  editItem(input: ItemEdit & { id: string; type: string; editBase: ItemEditBase }) {
    const base = input.editBase;
    for (const part of [base, input]) {
      if (!part || !part.fields || typeof part.fields !== "object" || Array.isArray(part.fields)
        || !Array.isArray(part.tags) || !part.tags.every((tag) => typeof tag === "string")
        || typeof part.source !== "string" || typeof part.notes !== "string" || typeof part.deck !== "string") {
        throw new EtudeError("Invalid item edit");
      }
    }
    return this.db.tx(() => {
      const row = this.db.get("SELECT i.*, d.name AS deck FROM items i JOIN decks d ON d.id = i.deck_id WHERE i.id = ?", input.id);
      const current = row && this.itemFromRow(row);
      const merged = current && current.type === input.type && current.type === base.type && current.created === base.created
        ? mergeItemEdit(base, input, current) : null;
      if (!current || !merged) throw new EtudeError("This changed somewhere else. Reload and try again.", 409);
      return this.writeItem({ ...current, ...merged }, {});
    });
  }

  upsertItem(input: ItemInput, opts: { ord?: number } = {}): "created" | "updated" | "unchanged" {
    return this.writeItem(input, { ord: opts.ord });
  }

  private writeItem(input: ItemInput, opts: { ord?: number; createOnly?: boolean }): "created" | "updated" | "unchanged" {
    if (!input.id || !ITEM_ID.test(input.id)) throw new EtudeError(`invalid item id "${input.id}"`);
    const def = this.type(input.type);
    const fields = { ...fieldDefaults(def), ...(input.fields ?? {}) };
    this.checkItemFields(input.id, def, fields);
    const deckId = this.ensureDeck(input.deck);
    const tags = [...new Set((input.tags ?? []).map(normTag).filter(Boolean))];
    const old = this.db.get("SELECT * FROM items WHERE id = ?", input.id);
    const ts = iso();
    const next = { type: input.type, deck_id: deckId, fields: json(fields), tags: json(tags), source: input.source ?? "", notes: input.notes ?? "", archived: Number(input.archived ?? false) };
    const title = itemTitle(def, fields, true);
    const search = itemSearchText(fields);
    let result: "created" | "updated" | "unchanged";
    this.db.tx(() => {
      if (!old) {
        const ord = opts.ord ?? (this.db.get("SELECT COALESCE(MAX(ord), 0) + 1 AS n FROM items")!.n as number);
        this.db.run(
          "INSERT INTO items (id, type, deck_id, fields, tags, source, notes, archived, created, updated, ord, title, search) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          input.id, next.type, next.deck_id, next.fields, next.tags, next.source, next.notes, next.archived, ts, ts, ord, title, search,
        );
        result = "created";
      } else {
        const sameFields = old.fields === next.fields || (opts.createOnly && canonicalJson(JSON.parse(old.fields)) === canonicalJson(fields));
        const same = old.type === next.type && old.deck_id === next.deck_id && sameFields && old.tags === next.tags && old.source === next.source && old.notes === next.notes && old.archived === next.archived;
        if (same) {
          result = "unchanged";
          return;
        }
        if (opts.createOnly) throw new EtudeError(`item "${input.id}" already exists with different content`, 409);
        this.db.run(
          "UPDATE items SET type = ?, deck_id = ?, fields = ?, tags = ?, source = ?, notes = ?, archived = ?, updated = ?, title = ?, search = ? WHERE id = ?",
          next.type, next.deck_id, next.fields, next.tags, next.source, next.notes, next.archived, ts, title, search, input.id,
        );
        result = "updated";
      }
      this.db.run("DELETE FROM item_tags WHERE item_id = ?", input.id);
      for (const t of tags) this.db.run("INSERT INTO item_tags (item_id, tag) VALUES (?, ?)", input.id, t);
      if (old && old.type !== next.type) this.carryCards(input.id, this.facesFor(def, fields));
      this.ensureCards(input.id, def, fields);
    });
    return result!;
  }

  setArchived(ids: string[], archived: boolean) {
    this.db.tx(() => {
      for (const id of ids) this.db.run("UPDATE items SET archived = ?, updated = ? WHERE id = ?", Number(archived), iso(), id);
    });
  }

  /** Permanently deletes items with their cards and history. Prefer archiving for real content. */
  deleteItems(ids: string[]) {
    this.db.tx(() => {
      for (const id of ids) this.db.run("DELETE FROM items WHERE id = ?", id);
    });
  }

  moveItems(ids: string[], deck: string) {
    const deckId = this.ensureDeck(deck);
    this.db.tx(() => {
      for (const id of ids) this.db.run("UPDATE items SET deck_id = ?, updated = ? WHERE id = ?", deckId, iso(), id);
    });
  }

  tagItems(ids: string[], add: string[], remove: string[] = []) {
    const addN = add.map(normTag).filter(Boolean);
    const rmN = new Set(remove.map(normTag));
    this.db.tx(() => {
      for (const id of ids) {
        const r = this.db.get("SELECT tags FROM items WHERE id = ?", id);
        if (!r) continue;
        const tags = [...new Set([...parse<string[]>(r.tags, []).filter((t) => !rmN.has(t)), ...addN])];
        this.db.run("UPDATE items SET tags = ?, updated = ? WHERE id = ?", json(tags), iso(), id);
        this.db.run("DELETE FROM item_tags WHERE item_id = ?", id);
        for (const t of tags) this.db.run("INSERT INTO item_tags (item_id, tag) VALUES (?, ?)", id, t);
      }
    });
  }

  /** Suspends or unsuspends cards. Returns the ids that changed, so an undo leaves the others as they were. */
  setSuspended(cardIds: number[], suspended: boolean): number[] {
    const changed: number[] = [];
    this.db.tx(() => {
      for (const id of new Set(cardIds)) if (this.db.run("UPDATE cards SET suspended = ? WHERE id = ? AND suspended != ?", Number(suspended), id, Number(suspended)).changes) changed.push(id);
    });
    return changed;
  }

  /** Forgets scheduling for cards (they become new again). History stays. */
  resetCards(cardIds: number[]) {
    const ts = iso();
    this.db.tx(() => {
      for (const id of cardIds)
        this.db.run(
          "UPDATE cards SET state = 0, due = ?, stability = 0, difficulty = 0, elapsed_days = 0, scheduled_days = 0, reps = 0, lapses = 0, learning_steps = 0, last_review = NULL, buried_until = NULL, sched_state = NULL WHERE id = ?",
          ts,
          id,
        );
      if (this.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'")) for (const id of cardIds) this.db.run("UPDATE cards SET sync_reset=?,sync_due=NULL,sync_due_at=NULL WHERE id=?",ts,id);
    });
  }

  /** Moves cards' due date without recording a review. New cards stay new and wait until then. */
  setDue(cardIds: number[], due: Date) {
    if (Number.isNaN(due.getTime())) throw new EtudeError("invalid due date");
    const ts = iso(due);
    this.db.tx(() => {
      for (const id of cardIds) {
        const c = this.db.get<CardRow>("SELECT * FROM cards WHERE id = ?", id);
        if (!c) throw new EtudeError(`unknown card ${id}`, 404);
        // Keep stability and difficulty; only the planned interval changes.
        const scheduled = c.last_review ? Math.max(0, Math.round((due.getTime() - new Date(c.last_review).getTime()) / 86400_000)) : c.scheduled_days;
        this.db.run("UPDATE cards SET due = ?, scheduled_days = ?, buried_until = NULL WHERE id = ?", ts, scheduled, id);
        if (this.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'")) this.db.run("UPDATE cards SET sync_due=?,sync_due_at=? WHERE id=?",ts,iso(),id);
      }
    });
  }

  /**
   * Hides cards until the next study day, or `until`; `null` unburies. Returns changed ids. Burying also
   * discards an answer given but not yet rated (bury instead of rating: it doesn't count); rated answers stay.
   */
  setBuried(cardIds: number[], until: Date | null = this.nextDayStart(), opts: { preserveExisting?: boolean } = {}) {
    const changed: number[] = [];
    const ts = iso();
    this.db.tx(() => {
      for (const id of new Set(cardIds)) {
        const r = this.db.run("UPDATE cards SET buried_until = ? WHERE id = ? AND (? = 0 OR buried_until IS NULL OR buried_until <= ?)", until ? iso(until) : null, id, Number(!!opts.preserveExisting), ts);
        if (r.changes) changed.push(id);
        if (until) this.db.run("DELETE FROM attempts WHERE card_id = ? AND review_id IS NULL", id);
      }
    });
    return changed;
  }

  /** All cards belonging to the same items as the selected cards. */
  noteCards(cardIds: number[]): number[] {
    if (!cardIds.length) return [];
    return this.db.all<{ id: number }>(`SELECT id FROM cards WHERE item_id IN (SELECT item_id FROM cards WHERE id IN (${cardIds.map(() => "?").join(", ")})) ORDER BY id`, ...cardIds).map((r) => r.id);
  }

  /** A card's scheduling right now, with what each rating would do. */
  cardSchedule(cardId: number) {
    const c = this.cardWithDeck(cardId);
    const cfg = this.cardConfig(c.deck, c.type);
    const t = now();
    const row: CardRow = { ...c };
    return {
      cardId: c.id,
      itemId: c.item_id,
      face: c.face,
      deck: c.deck,
      state: c.state,
      due: c.due,
      stability: c.stability,
      difficulty: c.difficulty,
      reps: c.reps,
      lapses: c.lapses,
      lastReview: c.last_review,
      suspended: !!c.suspended,
      buriedUntil: c.buried_until && c.buried_until > iso(t) ? c.buried_until : null,
      ...(() => {
        const p = this.previewFor({ ...row, deck: c.deck }, cfg, t);
        return { scheduler: p.scheduler, retrievability: p.scheduler.id === FSRS ? sched.retrievability(row, t, cfg) : null, intervals: p.intervals, schedulerState: parse(c.sched_state ?? null, null) };
      })(),
      deadline: this.scriptFor(cfg) ? null : (cfg.deadline ?? null),
    };
  }

  /**
   * Compiles a search for SQL over `cards c JOIN items i JOIN decks d`. `key:` terms can name any
   * type's field, matched without case.
   */
  compileSearch(query: string): Compiled {
    const fieldNames = (key: string) => {
      const names = new Set<string>();
      for (const r of this.db.all("SELECT def FROM types")) for (const f of parse<CardTypeDef>(r.def, {} as CardTypeDef).fields ?? []) if (f.name.toLowerCase() === key.toLowerCase()) names.add(f.name);
      return [...names];
    };
    try {
      const at = new Date();
      const tomorrow = this.nextDayStart(at);
      const laterTimedReviews = () => {
        const byDay = new Map<string, boolean>();
        return this.db.all<{ id: number; deck: string; type: string }>(
          `SELECT c.id, d.name AS deck, i.type FROM cards c JOIN items i ON i.id=c.item_id JOIN decks d ON d.id=i.deck_id
           WHERE c.state=2 AND c.due>? AND c.due<?`, iso(at), iso(tomorrow),
        ).filter((c) => !this.dueByDay(c.deck, c.type, byDay)).map((c) => c.id);
      };
      return compile(query, at, { fieldNames, leftoverCards: () => this.leftoverCards().map((c) => c.cardId), tomorrow, laterTimedReviews });
    } catch (e) {
      if (e instanceof QueryError) throw new EtudeError(`search: ${e.message}`);
      throw e;
    }
  }

  /** Items (not cards) matching a search. "relevance" (the default) is collection order unless there's free text. */
  searchItems(query: string, opts: { limit?: number; offset?: number; order?: string } = {}) {
    const c = this.compileSearch(query);
    const orders: Record<string, string> = { deck: "d.name, i.ord", updated: "i.updated DESC", created: "i.created DESC", due: "MIN(CASE WHEN c.state = 0 THEN '9999' ELSE c.due END), i.ord", lapses: "MAX(c.lapses) DESC, i.ord", id: "i.id" };
    const ranked = (opts.order ?? "relevance") === "relevance" && c.rank;
    const order = ranked ? `${c.rank!.sql}, i.ord` : opts.order && Object.hasOwn(orders, opts.order) ? orders[opts.order] : "i.ord";
    const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
    const total = this.db.get(`SELECT COUNT(DISTINCT i.id) AS n ${from} WHERE ${c.where}`, ...c.params)!.n;
    const rows = this.db.all(
      `SELECT i.id, i.type, i.fields, i.tags, i.source, i.archived, i.updated, i.title, d.name AS deck, COUNT(c.id) AS cards, SUM(c.suspended) AS suspended ${from} WHERE ${c.where} GROUP BY i.id ORDER BY ${order} LIMIT ? OFFSET ?`,
      ...c.params,
      ...(ranked ? c.rank!.params : []),
      opts.limit ?? 100,
      opts.offset ?? 0,
    );
    return {
      total,
      rows: rows.map((r) => {
        const fields = parse<Record<string, unknown>>(r.fields, {});
        return {
          id: r.id,
          type: r.type,
          deck: r.deck,
          tags: parse<string[]>(r.tags, []),
          title: r.title,
          source: r.source,
          cards: r.cards,
          suspended: Number(r.suspended ?? 0),
          archived: !!r.archived,
          generated: typeof fields.generator === "string",
          updated: r.updated,
        };
      }),
    };
  }

  /** Copies an item's content (not its scheduling) under a new id. */
  duplicateItem(id: string, newId?: string): string {
    const it = this.item(id);
    let target = newId;
    if (!target) {
      let n = 2;
      do {
        const suffix = `-${n++}`;
        target = id.slice(0, 200 - suffix.length) + suffix;
      } while (this.db.get("SELECT 1 FROM items WHERE id = ?", target));
    } else if (this.db.get("SELECT 1 FROM items WHERE id = ?", target)) throw new EtudeError(`item "${target}" already exists`, 409);
    this.upsertItem({ id: target, type: it.type, deck: it.deck, fields: it.fields, tags: it.tags, source: it.source, notes: it.notes });
    return target;
  }

  /** Browse: cards matching a search, with their item. "relevance" (the default) is the order added unless there's free text. */
  search(query: string, opts: { limit?: number; offset?: number; order?: string; reverse?: boolean } = {}) {
    const c = this.compileSearch(query);
    // Each order is a list of [expression, direction]; `reverse` flips every direction except the terms
    // marked fixed, so cards without a value (new, learning, untitled) stay last either way.
    type Term = [string, "ASC" | "DESC", fixed?: true];
    const newLast: Term = ["CASE WHEN c.state = 0 THEN 1 ELSE 0 END", "ASC", true];
    const orders: Record<string, Term[]> = {
      added: [["i.ord", "ASC"], ["c.id", "ASC"]],
      due: [newLast, ["c.due", "ASC"], ["c.id", "ASC", true]],
      deck: [["d.name", "ASC"], ["i.ord", "ASC"], ["c.id", "ASC", true]],
      lapses: [["c.lapses", "DESC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
      difficulty: [["c.difficulty", "DESC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
      updated: [["i.updated", "DESC"], ["c.id", "ASC", true]],
      title: [["CASE WHEN i.title = '' THEN 1 ELSE 0 END", "ASC", true], ["i.title COLLATE NOCASE", "ASC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
      type: [["i.type", "ASC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
      interval: [["CASE WHEN c.state = 2 AND c.scheduled_days > 0 THEN 0 ELSE 1 END", "ASC", true], ["c.scheduled_days", "ASC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
      // Time since the last review over stability: recall falls as it grows, so the weakest come first.
      recall: [["CASE WHEN c.state = 0 OR c.stability <= 0 THEN 1 ELSE 0 END", "ASC", true], ["CASE WHEN c.state = 0 OR c.stability <= 0 THEN 0 ELSE (julianday('now') - julianday(COALESCE(c.last_review, c.due))) / c.stability END", "DESC"], ["i.ord", "ASC", true], ["c.id", "ASC", true]],
    };
    const sql = (terms: Term[]) => terms.map(([e, d, fixed]) => `${e} ${opts.reverse && !fixed ? (d === "ASC" ? "DESC" : "ASC") : d}`).join(", ");
    const ranked = (opts.order ?? "relevance") === "relevance" && c.rank;
    const order = ranked ? `${c.rank!.sql}, ${sql(orders.added)}` : sql(opts.order && Object.hasOwn(orders, opts.order) ? orders[opts.order] : orders.added);
    const limit = opts.limit === undefined ? 100 : Math.max(0, Math.floor(Number(opts.limit) || 0));
    const offset = opts.offset === undefined ? 0 : Math.max(0, Math.floor(Number(opts.offset) || 0));
    const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
    const total = this.db.get(`SELECT COUNT(*) AS n ${from} WHERE ${c.where}`, ...c.params)!.n;
    const rows = this.db.all(
      `SELECT c.*, i.type, i.fields, i.tags, i.source, i.archived, i.title, i.updated, d.name AS deck ${from} WHERE ${c.where} ORDER BY ${order} LIMIT ? OFFSET ?`,
      ...c.params,
      ...(ranked ? c.rank!.params : []),
      limit,
      offset,
    );
    const t = now();
    const cfgs = new Map<string, PresetConfig>();
    return {
      total,
      rows: rows.map((r) => {
        const key = `${r.deck}\0${r.type}`;
        if (!cfgs.has(key)) cfgs.set(key, this.cardConfig(r.deck, r.type));
        const fields = parse<Record<string, unknown>>(r.fields, {});
        return {
          cardId: r.id,
          itemId: r.item_id,
          face: r.face,
          type: r.type,
          deck: r.deck,
          tags: parse(r.tags, []),
          title: r.title,
          state: r.state,
          due: r.due,
          reps: r.reps,
          lapses: r.lapses,
          stability: r.stability,
          difficulty: r.difficulty,
          interval: r.state === 2 ? r.scheduled_days : null,
          updated: r.updated,
          suspended: !!r.suspended,
          archived: !!r.archived,
          generated: typeof fields.generator === "string",
          retrievability: this.scriptFor(cfgs.get(key)!) ? null : sched.retrievability(r as CardRow, t, cfgs.get(key)!),
        };
      }),
    };
  }

  /** A one-line label for an item (see `itemTitle`). Public fields only unless `private` is set. */
  titleOf(typeId: string, fields: Record<string, unknown>, opts: { private?: boolean } = {}): string {
    let def: CardTypeDef | null = null;
    try {
      def = this.type(typeId);
    } catch {}
    return itemTitle(def, fields, !!opts.private);
  }

  // ------------------------------------------------------------ preparation

  private generate(fields: Record<string, unknown>, seed: number, where: string, learner: Learner | null = null): Record<string, unknown> {
    // An item's example answer for watch mode (`demo`, `demoGrade`) never reaches the card.
    if ("demo" in fields || "demoGrade" in fields) {
      fields = { ...fields };
      delete fields.demo;
      delete fields.demoGrade;
    }
    if (typeof fields.generator !== "string") return fields;
    const out = runScript<Record<string, unknown>>(fields.generator, { params: ["rng", "learner"], args: { learner }, seed, where: `${where}/generator` });
    if (!out || typeof out !== "object" || Array.isArray(out)) throw new EtudeError(`${where}: generator must return an object of fields`);
    const merged = { ...fields, ...out };
    delete merged.generator;
    return merged;
  }

  /**
   * Turns an item into what one face of its card shows (`view`) and what grading needs (`key`).
   * On adaptive decks `adapt` carries the learner estimates the scripts see; without it they get null.
   */
  prepare(itemId: string, face: string, seed: number, adapt: AdaptContext | null = null): Prepared & { fields: Record<string, unknown> } {
    const r = this.db.get("SELECT type, fields FROM items WHERE id = ?", itemId);
    if (!r) throw new EtudeError(`unknown item "${itemId}"`, 404);
    const def = this.type(r.type);
    const learner = adapt?.challenge ? adapt.learner : null;
    let fields = this.generate({ ...fieldDefaults(def), ...parse(r.fields, {}) }, seed, itemId, learner);
    if (learner && def.variants) fields = annotateVariants(def, fields, adapt!);
    const adaptive: AdaptiveChoice | undefined = adapt
      ? { asOf: adapt.learner.asOf, skill: adapt.learner.skill, goal: adapt.learner.goal, ...(adapt.session ? { placement: adapt.session } : {}), ...(adapt.learner.quickCheck ? { quickCheck: true } : {}) }
      : undefined;
    if (def.prepare) {
      const out = runScript<{ view?: Record<string, unknown>; key?: Record<string, unknown>; grader?: string; retry?: unknown; variant?: unknown; reason?: unknown }>(def.prepare, {
        params: ["fields", "face", "rng", "learner"],
        args: { fields, face, learner },
        seed: hashString(`${seed}:${itemId}:${face}`),
        where: `${def.id}/prepare`,
      });
      const retry = out?.retry == null ? undefined : retrySpec(def, out.retry);
      if (adaptive && learner) {
        if (typeof out?.variant === "string" && out.variant) {
          adaptive.variant = out.variant.slice(0, 200);
          const prior = variantPrior(def, fields, adaptive.variant);
          if (prior !== undefined) adaptive.difficulty = prior;
        }
        if (typeof out?.reason === "string" && out.reason.trim()) adaptive.reason = out.reason.trim().slice(0, 200);
      }
      return {
        view: out?.view ?? {},
        key: out?.key ?? {},
        seed,
        fields,
        ...(out?.grader === "self" ? { selfGraded: true } : {}),
        ...(retry ? { retry } : {}),
        ...(adaptive ? { adaptive } : {}),
      };
    }
    const priv = new Set(def.fields.filter((f) => f.private).map((f) => f.name));
    const view: Record<string, unknown> = {};
    const key: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) (priv.has(k) ? key : view)[k] = v;
    return { view, key, seed, fields, ...(adaptive ? { adaptive } : {}) };
  }

  /**
   * Runs a type definition that may not be saved yet against sample fields: what the type editor
   * uses for its live preview. Nothing is stored.
   */
  async previewType(def: CardTypeDef, fields: Record<string, unknown>, opts: { seed?: number; face?: string; answer?: unknown } = {}) {
    const errors = validateType(def);
    if (errors.length) return { errors };
    const seed = opts.seed ?? 1;
    const face = opts.face ?? def.faces?.[0] ?? "main";
    let merged: Record<string, unknown>;
    let view: Record<string, unknown> = {}, key: Record<string, unknown> = {};
    let selfGraded = false;
    let retry: RetrySpec | undefined;
    try {
      merged = this.generate({ ...fieldDefaults(def), ...fields }, seed, "preview");
      if (def.prepare) {
        // Previews have no learner: they show what a deck without adaptation shows.
        const out = runScript<any>(def.prepare, { params: ["fields", "face", "rng", "learner"], args: { fields: merged, face, learner: null }, seed: hashString(`${seed}:preview:${face}`), where: `${def.id}/prepare` });
        view = out?.view ?? {};
        key = out?.key ?? {};
        if (out?.grader === "self") selfGraded = true;
        if (out?.retry != null) retry = retrySpec(def, out.retry);
      } else {
        const priv = new Set(def.fields.filter((f) => f.private).map((f) => f.name));
        for (const [k, v] of Object.entries(merged)) (priv.has(k) ? key : view)[k] = v;
      }
    } catch (e) {
      return { errors: [(e as Error).message] };
    }
    const fieldErrors = validateFields(def, merged);
    let grade: Grade | null = null;
    if (opts.answer !== undefined) {
      const g = def.grader;
      if ((g.kind === "script" || g.kind === "hybrid") && !selfGraded) {
        try {
          const out = runScript<any>((g as { code: string }).code, { params: ["answer", "view", "key", "fields"], args: { answer: opts.answer, view, key, fields: merged }, where: `${def.id}/grade`, timeoutMs: 1000 });
          const score = this.scriptScore(out?.score);
          grade = { score, verdict: this.verdictOf(score), details: out?.details, feedback: out?.feedback, suggested: null, grader: { kind: "script" } };
          if (typeof out?.retry === "string" && out.retry.trim()) grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: "script" }, retry: { hint: retryHint(out.retry, retry) } };
        } catch (e) {
          return { errors: [(e as Error).message], view, key };
        }
      } else grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: g.kind } };
    }
    return { errors: fieldErrors, view, key, grade, seed };
  }

  // ----------------------------------------------------------------- study

  /** `deck`: the deck's name as stored, which a name in another case resolves to. */
  private scopeWhere(scope: StudyScope): { where: string; activityWhere: string; params: any[]; cfg: PresetConfig; deck?: string } {
    const parts: string[] = ["i.archived = 0", "d.archived = 0"];
    const params: any[] = [];
    let cfg: PresetConfig;
    let deck: string | undefined;
    if (scope.deck) {
      const d = this.deckRow(scope.deck);
      deck = d.name;
      const prefix = d.name + "::";
      parts.push("(d.name = ? OR substr(d.name, 1, length(?)) = ?)");
      params.push(d.name, prefix, prefix);
      cfg = this.configFor(d.name);
    } else cfg = sched.resolveConfig({ newPerDay: 1e9, reviewsPerDay: 1e9 });
    if (scope.query?.trim()) {
      const c = this.compileSearch(scope.query);
      parts.push(`(${c.where})`);
      params.push(...c.params);
    }
    // Suspending a card removes it from the queue without refunding a review already done.
    const activityWhere = parts.join(" AND ");
    return { where: activityWhere + " AND c.suspended = 0", activityWhere, params, cfg, deck };
  }

  /**
   * The faces of the cards in a deck and its subdecks, with the types that make each and how many of
   * its cards are new and not suspended: what `newPerFace` can limit.
   */
  deckFaces(name: string): { face: string; types: { id: string; name: string }[]; cards: number; new: number }[] {
    const d = this.deckRow(name);
    const prefix = d.name + "::";
    const rows = this.db.all<{ face: string; type: string; cards: number; new: number }>(
      `SELECT c.face, i.type, COUNT(*) AS cards, SUM(c.state = 0 AND c.suspended = 0) AS new FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id
       WHERE i.archived = 0 AND (d.name = ? OR substr(d.name, 1, length(?)) = ?) GROUP BY c.face, i.type ORDER BY c.face, i.type`,
      d.name,
      prefix,
      prefix,
    );
    const out = new Map<string, { face: string; types: { id: string; name: string }[]; cards: number; new: number }>();
    for (const r of rows) {
      const f = out.get(r.face) ?? { face: r.face, types: [], cards: 0, new: 0 };
      let typeName = r.type;
      try {
        typeName = this.type(r.type).name;
      } catch {}
      f.types.push({ id: r.type, name: typeName });
      f.cards += r.cards;
      f.new += r.new;
      out.set(r.face, f);
    }
    return [...out.values()];
  }

  // ------------------------------------------------------------- adaptive

  /** Learner estimates for one showing of a card, as of `asOf`. Null unless the card's deck is adaptive. */
  adaptContext(cardId: number, asOf: string, opts: { placement?: string | boolean } = {}): AdaptContext | null {
    if (Number.isNaN(new Date(asOf).getTime())) throw new EtudeError("asOf must be an ISO date");
    return this.adaptive.adaptContext(cardId, asOf, opts);
  }

  /** Skills, levels, placement and today's pace for an adaptive deck. */
  learnerSummary(deck: string) {
    return this.adaptive.learnerSummary(deck);
  }

  /** Concepts used in a deck tree with their needs and mastery, needs first, plus cycles and needs nothing teaches. */
  conceptMap(deck: string) {
    const name = this.deckRow(deck).name;
    return this.prereqs.conceptMap(name, this.configFor(name));
  }

  /** The queue for a deck or search right now: learning, due reviews and today's new cards, in order. */
  /**
   * `src`: the deck tree's one read of every card and of today's answers, for a deck scope. Without it the
   * queue reads its own; the queue it builds is the same either way.
   */
  queue(scope: StudyScope, src?: QueueSource) {
    return this.readDecks(() => this.scopedQueue(scope, src), false);
  }

  private scopedQueue(scope: StudyScope, src?: QueueSource) {
    const ids = scope.allowedCardIds;
    if (ids === undefined) return this.scheduledQueue(scope, src);
    if (!Array.isArray(ids) || ids.length > 1000 || !ids.every((id) => Number.isSafeInteger(id) && id > 0)) {
      throw new EtudeError("allowedCardIds must be an array of at most 1000 positive integer card ids");
    }
    const allowed = new Set(ids);
    // Intersect the finished piles, including placement and study-ahead, so even next's fallback stays in scope.
    const q = this.scheduledQueue(scope, src, allowed);
    const included = (card: QueueRow) => allowed.has(card.id);
    return { ...q, learning: q.learning.filter(included), reviews: q.reviews.filter(included), news: q.news.filter(included) };
  }

  /** `reportIds` scopes only the summary, never the candidates or daily-limit accounting. */
  private scheduledQueue(scope: StudyScope, src?: QueueSource, reportIds?: Set<number>, countsOnly = false) {
    if (src && (!scope.deck || scope.query || scope.placement || scope.ahead || scope.warmup || scope.noNew || scope.limit != null || scope.order)) src = undefined;
    const t = src?.at ?? now();
    const { where, activityWhere, params, cfg: scopeCfg, deck } = this.scopeWhere(scope);
    let cfg = scopeCfg;
    const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
    const rows = src
      ? src.cards(deck!)
      : (this.db.all(
          `SELECT c.*, i.ord, i.type, d.name AS deck ${from} WHERE ${where} AND (c.buried_until IS NULL OR c.buried_until <= ?)`,
          ...params,
          iso(t),
        ) as QueueRow[]);
    // Watch decks are tours, not study: their cards never enter the queue.
    const watching = new Map<string, boolean>();
    const watch = (deck: string) => {
      if (!watching.has(deck)) watching.set(deck, this.configFor(deck).mode === "watch");
      return watching.get(deck)!;
    };
    for (let i = rows.length - 1; i >= 0; i--) if (watch(rows[i].deck)) rows.splice(i, 1);
    // Review cards are due by study day, like Anki's: one due at any time today (or earlier) is in today's queue
    // from the start of the day. Learning cards keep their exact time (minutes), and new cards their set date.
    const hour = this.settings().dayStartHour;
    const dayStartDate = this.dayStart(t, hour);
    const dayStart = iso(dayStartDate);
    const todayKey = sched.studyDayKey(dayStartDate);
    const tomorrowIso = iso(this.nextDayStart(t, hour));
    const activeTodayLimits = cfg.todayLimits && cfg.todayLimits.day === todayKey ? cfg.todayLimits : null;
    if (activeTodayLimits) {
      cfg = {
        ...cfg,
        ...(activeTodayLimits.newPerDay != null ? { newPerDay: activeTodayLimits.newPerDay } : {}),
        ...(activeTodayLimits.reviewsPerDay != null ? { reviewsPerDay: activeTodayLimits.reviewsPerDay } : {}),
      };
    }
    // Progress for this session only. The independent `answered` query below charges the entire daily budget.
    const done = src
      ? src.answers(deck!).reduce((n, r) => {
          if (!reportIds || reportIds.has(r.id)) {
            n.new += +(r.state === 0);
            n.rev += +(r.state === 2);
          }
          return n;
        }, { new: 0, rev: 0 })
      : this.db.get(
          `SELECT SUM(r.state = 0) AS new, SUM(r.state = 2) AS rev FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE r.practice = 0 AND r.ts >= ? AND ${activityWhere}${reportIds ? " AND c.id IN (SELECT value FROM json_each(?))" : ""}`,
          dayStart,
          ...params,
          ...(reportIds ? [json([...reportIds])] : []),
        )!;
    const doneNew = Number(done.new ?? 0), doneRev = Number(done.rev ?? 0);
    const nowIso = iso(t);
    const aheadIso = iso(new Date(t.getTime() + this.settings().learnAheadMinutes * 60_000));

    const root = deck ? this.adaptive.adaptiveRoot(deck) : null;
    if (scope.placement) {
      const pick = this.adaptive.placementPick(root, rows, dayStart, placementSession(scope.placement));
      return { learning: [] as typeof rows, reviews: [] as typeof rows, news: pick ? [pick] : [], doneNew, doneRev, cfg, nowIso, nextLater: null as string | null, ahead: false, locked: 0, credited: 0, unlockWith: [] as string[] };
    }

    // Prerequisites: new cards whose needed concepts aren't mastered wait; see prereqs.ts.
    const prereqOn = new Map<string, boolean>();
    const onDeck = (deck: string) => {
      if (!prereqOn.has(deck)) prereqOn.set(deck, this.configFor(deck).prerequisites);
      return prereqOn.get(deck)!;
    };
    const gated = rows.some((c) => onDeck(c.deck));
    const gateRoot = gated && cfg.prerequisites && deck ? this.prereqs.root(deck) : null;
    // Tree counts don't depend on order unless a frontier or per-face limit selects among new cards.
    // A mixed subtree takes its mastery threshold from the first gated card.
    const orderNew = !countsOnly || !!root || (gated && !gateRoot) || Object.keys(cfg.newPerFace).length > 0;
    let locked = 0, credited = 0, unlockWith: string[] = [];
    const gate = <T extends CardRow & { ord: number; deck: string }>(news: T[]): T[] => {
      if (!gated || !news.length) return news;
      const plan = this.prereqs.plan(news, onDeck, gateRoot, gateRoot ? cfg : this.configFor(news.find((c) => onDeck(c.deck))?.deck ?? news[0].deck));
      locked = reportIds ? [...plan.locked].filter((id) => reportIds.has(id)).length : plan.locked.size;
      // The plan's reasons are ranked across the whole deck. Don't suggest unrelated concepts.
      if (locked === plan.locked.size) unlockWith = plan.lockedBy.slice(0, 3);
      const open = news.filter((c) => !plan.locked.has(c.id) && !plan.held.has(c.id));
      return gateRoot && orderNew ? plan.sortNew(open) : open;
    };

    if (scope.ahead) {
      // Study ahead: everything in scope, soonest due first, no daily limits. FSRS scales the gain for an early review.
      const byDue = (a: CardRow, b: CardRow) => a.due.localeCompare(b.due);
      const learning = rows.filter((c) => c.state === 1 || c.state === 3).sort(byDue);
      const reviews = rows.filter((c) => c.state === 2).sort(byDue);
      const news = this.leadFirst(gate(rows.filter((c) => c.state === 0).sort((a, b) => a.ord - b.ord || a.id - b.id)));
      return { learning, reviews, news, doneNew, doneRev, cfg, nowIso, nextLater: null as string | null, ahead: true, locked, credited, unlockWith };
    }
    const learning = rows.filter((c) => (c.state === 1 || c.state === 3) && c.due <= aheadIso).sort((a, b) => a.due.localeCompare(b.due));
    const byDay = src?.byDay ?? new Map<string, boolean>();
    const reviewDue = (c: QueueRow) => (this.dueByDay(c.deck, c.type, byDay) ? c.due < tomorrowIso : c.due <= nowIso);
    let reviews = rows.filter((c) => c.state === 2 && reviewDue(c));
    if (gated && cfg.implicitReviews) {
      // A passing answer to a card that needs this card's concept, after it fell due, stands in for its review.
      const skip = this.prereqs.credited(reviews, onDeck, cfg, nowIso);
      credited = reportIds ? [...skip].filter((id) => reportIds.has(id)).length : skip.size;
      if (skip.size) reviews = reviews.filter((c) => !skip.has(c.id));
    }
    const orderByRetrievabilityDesc = scope.warmup || scope.order === "retrievability" || cfg.reviewOrder === "retrievability-desc";
    if (!countsOnly && (orderByRetrievabilityDesc || cfg.reviewOrder === "retrievability")) {
      // Cards on a script scheduler have no predicted recall; they sort after FSRS cards, by due.
      const cfgs = new Map<string, PresetConfig>();
      const cfgOf = (c: (typeof reviews)[number]) => {
        const key = `${c.deck}\0${c.type}`;
        if (!cfgs.has(key)) cfgs.set(key, this.cardConfig(c.deck, c.type));
        return cfgs.get(key)!;
      };
      const desc = orderByRetrievabilityDesc;
      const R = new Map(reviews.map((c) => [c.id, this.scriptFor(cfgOf(c)) ? null : (sched.retrievability(c, t, cfgOf(c)) ?? 1)]));
      reviews.sort((a, b) => {
        const ra = R.get(a.id)!, rb = R.get(b.id)!;
        if (ra === null && rb === null) return a.due.localeCompare(b.due);
        if (ra === null) return 1;
        if (rb === null) return -1;
        return (desc ? rb - ra : ra - rb) || a.due.localeCompare(b.due);
      });
    } else if (!countsOnly && cfg.reviewOrder === "random") {
      const day = dayStart.slice(0, 10);
      reviews.sort((a, b) => hashString(day + a.id) - hashString(day + b.id));
    } else if (!countsOnly) reviews.sort((a, b) => a.due.localeCompare(b.due));
    // Today's answers against the limits. An adaptive deck's limits are for all of it, whichever subdeck is open.
    const limits = root ? this.scopeWhere({ deck: root }) : { activityWhere, params, deck };
    const answered = src
      ? src.answers(limits.deck!).filter((r) => r.state === 0 || r.state === 2).map(({ id, face, state }) => ({ id, face, state }))
      : this.db.all<{ id: number; face: string; state: number }>(
          `SELECT c.id, c.face, r.state FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE r.practice = 0 AND r.state IN (0, 2) AND r.ts >= ? AND ${limits.activityWhere}`,
          dayStart,
          ...limits.params,
        );
    const doneRevToday = answered.filter((r) => r.state === 2).length;
    if (scope.limit != null && Number.isFinite(scope.limit)) {
      const cap = Math.max(0, Math.floor(scope.limit));
      reviews = reviews.slice(0, scope.warmup ? cap : Math.min(cap, Math.max(0, cfg.reviewsPerDay - doneRevToday)));
    } else {
      reviews = reviews.slice(0, Math.max(0, cfg.reviewsPerDay - doneRevToday));
    }

    // A new card given a later due date (setDue) waits until then.
    let news = scope.warmup || scope.noNew ? [] : rows.filter((c) => c.state === 0 && c.due <= nowIso);
    if (orderNew) {
      if (cfg.newOrder === "random") {
        const day = dayStart.slice(0, 10);
        news.sort((a, b) => hashString(day + a.id) - hashString(day + b.id));
      } else if (cfg.newOrder === "deck") news.sort((a, b) => a.deck.localeCompare(b.deck) || a.ord - b.ord || a.id - b.id);
      else if (cfg.newOrder === "added-desc") news.sort((a, b) => b.ord - a.ord || b.id - a.id);
      else news.sort((a, b) => a.ord - b.ord || a.id - b.id);
    }
    news = gate(news);
    // Adaptive decks: the day's pace, quick checks after a placement (on top of the limits), and the level frontier.
    let firsts = answered.filter((r) => r.state === 0);
    let quick: typeof news = [];
    if (root) ({ cfg, news, quick, firsts } = this.adaptive.newCards(root, cfg, news, firsts));
    if (activeTodayLimits?.newPerDay != null) cfg = { ...cfg, newPerDay: activeTodayLimits.newPerDay };
    news = this.leadFirst(news);
    let room = Math.max(0, cfg.newPerDay - firsts.length);
    if (!cfg.newCardsIgnoreReviewLimit) {
      room = Math.min(room, Math.max(0, cfg.reviewsPerDay - doneRevToday - reviews.length - firsts.length));
    }
    if (Object.keys(cfg.newPerFace).length) {
      // Faces with their own limit take what's left of it today, in the same order; the rest share newPerDay.
      const left = new Map(Object.entries(cfg.newPerFace).map(([face, n]) => [face, n ?? Infinity]));
      for (const r of firsts) if (left.has(r.face)) left.set(r.face, left.get(r.face)! - 1);
      news = news.filter((c) => {
        if (room <= 0) return false;
        const n = left.get(c.face);
        if (n !== undefined) {
          if (n <= 0) return false;
          left.set(c.face, n - 1);
        }
        room--;
        return true;
      });
    } else news = news.slice(0, room);
    // Quick checks mix in so both piles run out together: a short session still gets new cards.
    if (quick.length) news = interleave(quick, news, answered.filter((r) => r.state === 0).length - firsts.length, firsts.length);

    // A review card due on a later day comes up when that day starts.
    const nextLater = rows
      .filter((c) => (!reportIds || reportIds.has(c.id)) && (c.state === 2 ? !reviewDue(c) : c.state !== 0 ? c.due > aheadIso : c.due > nowIso))
      .map((c) => (c.state === 2 && this.dueByDay(c.deck, c.type, byDay) ? iso(this.dayStart(new Date(c.due), hour)) : c.due))
      .reduce<string | null>((m, due) => (!m || due < m ? due : m), null);
    return { learning, reviews, news, doneNew, doneRev, cfg, nowIso, nextLater, ahead: false, locked, credited, unlockWith };
  }

  /**
   * New cards less those waiting for their item's lead face (the type's `leadFaces`): while the item has a card
   * on one of those faces that is new and not suspended (buried or not), its other faces' new cards wait.
   */
  private leadFirst<T extends { id: number; item_id: string; face: string; type: string }>(news: T[]): T[] {
    const leads = new Map<string, string[]>();
    const leadOf = (type: string) => {
      if (!leads.has(type)) {
        let f: string[] = [];
        try {
          f = this.type(type).leadFaces ?? [];
        } catch {}
        leads.set(type, f);
      }
      return leads.get(type)!;
    };
    const waiting = news.filter((c) => { const f = leadOf(c.type); return f.length > 0 && !f.includes(c.face); });
    if (!waiting.length) return news;
    const items = [...new Set(waiting.map((c) => c.item_id))], open = new Set<string>();
    for (let k = 0; k < items.length; k += 500) {
      const chunk = items.slice(k, k + 500);
      const rows = this.db.all<{ item_id: string; face: string; type: string }>(
        `SELECT c.item_id, c.face, i.type FROM cards c JOIN items i ON i.id = c.item_id WHERE c.state = 0 AND c.suspended = 0 AND c.item_id IN (${chunk.map(() => "?").join(",")})`,
        ...chunk,
      );
      for (const r of rows) if (leadOf(r.type).includes(r.face)) open.add(r.item_id);
    }
    return open.size ? news.filter((c) => !(open.has(c.item_id) && !leadOf(c.type).includes(c.face))) : news;
  }

  /**
   * Every card a deck scope can study, read once, with today's answers, for building many decks' queues: the same
   * filter as `scopeWhere` for a deck (SQLite's LIKE ignores ASCII case, so a subdeck is matched the same way).
   */
  private queueSource(): QueueSource {
    const at = now();
    const base = "i.archived = 0 AND d.archived = 0";
    const from = "FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id";
    const byDeck = <T extends { deck: string }>(list: T[]) => {
      const m = new Map<string, T[]>();
      for (const r of list) {
        const l = m.get(r.deck);
        if (l) l.push(r);
        else m.set(r.deck, [r]);
      }
      return m;
    };
    const cards = byDeck(this.db.all(`SELECT c.*, i.ord, i.type, d.name AS deck ${from} WHERE ${base} AND c.suspended = 0 AND (c.buried_until IS NULL OR c.buried_until <= ?)`, iso(at)) as QueueRow[]);
    const answers = byDeck(this.db.all<{ id: number; face: string; state: number; deck: string }>(`SELECT c.id, c.face, r.state, d.name AS deck FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE r.practice = 0 AND r.ts >= ? AND ${base}`, iso(this.dayStart(at))));
    const lower = (s: string) => s.replace(/[A-Z]/g, (c) => c.toLowerCase());
    const names = [...new Set([...cards.keys(), ...answers.keys()])].map((n) => [n, lower(n)] as const);
    const within = (deck: string) => {
      const prefix = lower(deck) + "::";
      return names.filter(([n, l]) => n === deck || l.startsWith(prefix)).map(([n]) => n);
    };
    return { at, cards: (deck) => within(deck).flatMap((n) => cards.get(n) ?? []), answers: (deck) => within(deck).flatMap((n) => answers.get(n) ?? []), byDay: new Map() };
  }

  counts(scope: StudyScope, src?: QueueSource) {
    if (src && scope.allowedCardIds === undefined) return this.countsOf(this.scheduledQueue(scope, src, undefined, true));
    return this.countsOf(this.queue(scope, src));
  }

  private countsOf(q: ReturnType<Etude["queue"]>) {
    return {
      new: q.news.length,
      learning: q.ahead ? q.learning.length : q.learning.filter((c) => c.due <= q.nowIso).length,
      learningSoon: q.learning.length,
      review: q.reviews.length,
      doneToday: q.doneNew + q.doneRev,
      nextDue: q.nextLater,
      /** New cards waiting for a needed concept to be mastered (prerequisites on). */
      locked: q.locked,
      /** Due reviews left out today because a dependent card's correct answer exercised them. */
      credited: q.credited,
      /** The unmet concepts holding back the most locked cards, up to three. */
      ...(q.locked ? { unlockWith: q.unlockWith } : {}),
    };
  }

  /** Chooses the next card. `exclude` avoids showing the card that was just answered twice in a row. */
  next(scope: StudyScope, opts: { exclude?: number } = {}): { card: StudyCard | null; counts: ReturnType<Etude["counts"]> } {
    const q = this.queue(scope);
    const counts = this.countsOf(q);
    const not = (list: CardRow[]) => list.filter((c) => c.id !== opts.exclude);
    const learningNow = not(q.ahead ? q.learning : q.learning.filter((c) => c.due <= q.nowIso));
    const reviews = not(q.reviews);
    const news = not(q.news);
    let pick: CardRow | undefined = learningNow[0];
    if (!pick && (reviews.length || news.length)) {
      if (!news.length) pick = reviews[0];
      else if (!reviews.length) pick = news[0];
      else if (q.cfg.newMix === "first") pick = news[0];
      else if (q.cfg.newMix === "last") pick = reviews[0];
      else {
        // Interleave so both piles finish together.
        const newProgress = q.doneNew / (q.doneNew + news.length);
        const revProgress = q.doneRev / (q.doneRev + reviews.length);
        pick = newProgress < revProgress ? news[0] : reviews[0];
      }
    }
    pick ??= not(q.learning)[0];
    // Only the excluded card is left: show it rather than nothing.
    pick ??= q.learning[0] ?? q.reviews[0] ?? q.news[0];
    if (!pick) return { card: null, counts };
    return { card: this.present(pick.id, undefined, { placement: scope.placement }), counts };
  }

  /** Prepares a specific card for display. A new seed gives a new variant of generated items. */
  present(cardId: number, seed?: number, opts: { placement?: string | boolean } = {}): StudyCard {
    const c = this.db.get<CardRow & { type: string; deck: string; tags: string; source: string; created: string }>(
      "SELECT c.*, i.type, i.tags, i.source, i.created, d.name AS deck FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE c.id = ?",
      cardId,
    );
    if (!c) throw new EtudeError(`unknown card ${cardId}`, 404);
    const s = seed ?? Math.floor(Math.random() * 2 ** 31);
    const asOf = iso(now());
    const adapt = this.adaptContext(cardId, asOf, opts);
    const p = this.prepare(c.item_id, c.face, s, adapt);
    const def = this.type(c.type);
    const cfg = this.cardConfig(c.deck, c.type);
    const market = marketDeckFor(this, c.deck);
    return {
      cardId: c.id,
      itemId: c.item_id,
      face: c.face,
      type: c.type,
      typeVersion: def.updated,
      deck: c.deck,
      tags: parse(c.tags, []),
      source: c.source,
      state: c.state,
      seed: s,
      view: p.view,
      ...this.previewFor(c, cfg, now()),
      grader: p.selfGraded ? "self" : def.grader.kind,
      showVerdict: def.showVerdict !== false,
      fitScreen: def.fitScreen === true,
      audioAutoplay: cfg.audioAutoplay,
      maxAnswerSeconds: cfg.maxAnswerSeconds,
      generated: typeof p.fields.generator === "string" || typeof parse<Record<string, unknown>>(this.db.get("SELECT fields FROM items WHERE id = ?", c.item_id)!.fields, {}).generator === "string",
      title: this.titleOf(c.type, p.fields),
      progress: parse(c.sched_state ?? null, null),
      ...(adapt ? { asOf, ...(adapt.session ? { placement: adapt.session } : {}), ...(adapt.learner.quickCheck ? { quickCheck: true } : {}) } : {}),
      ...(market ? { market: market.slug } : {}),
    };
  }

  /** A report to the Etude team exactly as `sendFeedback` would send it (src/core/feedback.ts). */
  feedbackPreview(input: FeedbackInput) {
    return buildFeedback(this, input);
  }

  /** Sends a report (a content or translation error on a Market card, an app bug, an idea) to the Etude team. */
  sendFeedback(input: FeedbackInput) {
    return sendFeedback(this, input);
  }

  /**
   * Grades and records a practice/game run in one step (`etude.record()` inside a card): stores the
   * attempt, folds the scheduler state into `cards.sched_state`, logs the review, and returns the
   * updated progress so the card can stay open.
   */
  async recordRun(
    cardId: number,
    seed: number,
    answer: unknown,
    opts: { durationMs?: number; practice?: boolean; asOf?: string; noAi?: boolean } = {},
  ): Promise<{ attemptId: number | null; reviewId: number | null; grade: StudyGrade; key?: Record<string, unknown>; progress: unknown; due: string; state: number; retry?: { hint: string; view: Record<string, unknown> } | null }> {
    const sub = await this.submit(cardId, seed, answer, opts);
    if (sub.retry || sub.attemptId == null || sub.grade.selfReview) {
      // No implicit Good for a response that still needs the learner's rating.
      const c = this.cardWithDeck(cardId);
      return { attemptId: sub.attemptId, reviewId: null, grade: sub.grade, ...(sub.grade.selfReview ? { key: sub.key } : {}), progress: parse(c.sched_state ?? null, null), due: c.due, state: c.state, retry: sub.retry };
    }
    const c = this.cardWithDeck(cardId);
    const cfg = this.cardConfig(c.deck, c.type);
    const script = this.scriptFor(cfg);
    const rating: Rating | 0 = script && script.ratings === false ? 0 : ((sub.grade.suggested ?? 3) as Rating);
    const rated = this.rate(cardId, rating, { attemptId: sub.attemptId, durationMs: opts.durationMs, practice: opts.practice });
    const updated = this.db.get<{ sched_state: string | null }>("SELECT sched_state FROM cards WHERE id = ?", cardId);
    return {
      attemptId: sub.attemptId,
      reviewId: rated.reviewId,
      grade: sub.grade,
      progress: parse(updated?.sched_state ?? null, null),
      due: rated.due,
      state: rated.state,
    };
  }

  /**
   * Resolves a deck's own Deck Home (never inherited from parent decks so recursion stays clean).
   * Explicit deck config wins; otherwise a single card type in the deck that declares `home` provides the default.
   */
  resolveDeckHome(deckName: string): { kind: "queue" | "catalog" | "custom"; spec: DeckHomeSpec; typeId: string | null; source: "deck" | "type" | "default" } {
    return this.homeForRow(this.deckRow(deckName));
  }

  private homeForRow(row: Row, directTypes?: string[]): ReturnType<Etude["resolveDeckHome"]> {
    const own = parse<Partial<PresetConfig>>(row.config, {}).home;
    if (own !== undefined) {
      if (own === "queue") return { kind: "queue", spec: "queue", typeId: null, source: "deck" };
      if (own === "catalog") return { kind: "catalog", spec: "catalog", typeId: null, source: "deck" };
      if ("type" in own) {
        try {
          const def = this.type(own.type);
          if (def.home === "catalog") return { kind: "catalog", spec: "catalog", typeId: def.id, source: "deck" };
          if (def.home && typeof def.home === "object") return { kind: "custom", spec: { type: def.id }, typeId: def.id, source: "deck" };
        } catch {}
        return { kind: "queue", spec: "queue", typeId: null, source: "deck" };
      }
      return { kind: "custom", spec: own, typeId: null, source: "deck" };
    }
    const types = directTypes ?? this.db
      .all<{ type: string }>("SELECT DISTINCT type FROM items WHERE deck_id = ? AND archived = 0", row.id)
      .map((r) => r.type);
    if (types.length === 1) {
      try {
        const def = this.type(types[0]);
        if (def.home === "catalog") return { kind: "catalog", spec: "catalog", typeId: def.id, source: "type" };
        if (def.home && typeof def.home === "object") return { kind: "custom", spec: { type: def.id }, typeId: def.id, source: "type" };
      } catch {}
    }
    return { kind: "queue", spec: "queue", typeId: null, source: "default" };
  }

  /** Returns the custom home template and optional type assets for a deck, or null if not custom. */
  deckHomeTemplate(deckName: string): { template: Template; typeId: string | null } | null {
    const res = this.resolveDeckHome(deckName);
    if (res.kind !== "custom") return null;
    if (typeof res.spec === "object" && "html" in res.spec) return { template: res.spec, typeId: null };
    if (typeof res.spec === "object" && "type" in res.spec) {
      const def = this.type(res.spec.type);
      if (def.home && typeof def.home === "object") return { template: def.home, typeId: def.id };
    }
    return null;
  }

  /**
   * Read-only Deck Home data for a deck or subdeck: its direct subdecks (with counts and home kind),
   * its direct cards (public fields only, never private fields) with replayable `progress` (`sched_state`),
   * and summary stats.
   */
  deckHome(deckName: string) {
    const row = this.deckRow(deckName);
    const d = this.deckFromRow(row);
    const resolved = this.resolveDeckHome(d.name);
    const cfg = this.configFor(d.name);
    const tree = this.deckTree({ archived: d.archived });
    const selfNode = tree.find((n) => n.name === d.name);
    const prefix = d.name + "::";
    const subdecks = tree
      .filter((n) => n.name.startsWith(prefix) && !n.name.slice(prefix.length).includes("::"))
      .map((n) => ({
        name: n.name,
        title: deckParts(n.name).pop()!,
        icon: n.icon,
        description: n.description,
        home: n.home,
        mode: n.mode,
        cards: n.cards,
        unseen: n.unseen,
        new: n.new,
        learning: n.learning,
        review: n.review,
        doneToday: n.doneToday,
      }));
    const nowIso = iso(now());
    const cardRows = this.db.all<CardRow & { type: string; fields: string; tags: string }>(
      "SELECT c.*, i.type, i.fields, i.tags FROM cards c JOIN items i ON i.id = c.item_id WHERE i.deck_id = ? AND i.archived = 0 ORDER BY i.ord, c.id",
      row.id,
    );
    const typeCache = new Map<string, { def: CardTypeDef | null; priv: Set<string> }>();
    const cards = cardRows.map((c) => {
      if (!typeCache.has(c.type)) {
        let def: CardTypeDef | null = null;
        try {
          def = this.type(c.type);
        } catch {}
        const priv = new Set(["generator", "demo", "demoGrade"]);
        for (const f of def?.fields ?? []) if (f.private) priv.add(f.name);
        typeCache.set(c.type, { def, priv });
      }
      const { def, priv } = typeCache.get(c.type)!;
      const raw = def ? parse<Record<string, unknown>>(c.fields, {}) : {};
      const pub: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(raw)) if (!priv.has(k)) pub[k] = v;
      return {
        cardId: c.id,
        itemId: c.item_id,
        face: c.face,
        type: c.type,
        // The Browse index can use private answers in its cached title.
        title: itemTitle(def, pub, false),
        fields: pub,
        tags: parse<string[]>(c.tags, []),
        state: c.state,
        due: c.due,
        reps: c.reps,
        lapses: c.lapses,
        lastReview: c.last_review,
        progress: parse(c.sched_state ?? null, null),
        suspended: !!c.suspended,
        buried: !!(c.buried_until && c.buried_until > nowIso),
      };
    });
    const parts = deckParts(d.name);
    return {
      deck: {
        name: d.name,
        title: parts.pop()!,
        parent: parts.length ? parts.join("::") : null,
        description: d.description,
        icon: d.icon,
        mode: cfg.mode,
        home: resolved.kind,
        homeSource: resolved.source,
        typeId: resolved.typeId,
      },
      subdecks,
      cards,
      stats: {
        totalCards: selfNode?.cards ?? cards.length,
        dueCount: (selfNode?.new ?? 0) + (selfNode?.learning ?? 0) + (selfNode?.review ?? 0),
        newCount: selfNode?.new ?? 0,
        learningCount: selfNode?.learning ?? 0,
        reviewCount: selfNode?.review ?? 0,
        doneToday: selfNode?.doneToday ?? 0,
        totalReps: cards.reduce((n, c) => n + c.reps, 0),
      },
    };
  }

  // ----------------------------------------------------------------- watch

  /**
   * The cards a watch session shows, in deck order: one per item (its first face), skipping
   * suspended and archived ones. Watching records nothing.
   */
  watchList(scope: StudyScope): { cardId: number; itemId: string; type: string; deck: string; title: string }[] {
    const { where, params } = this.scopeWhere(scope);
    const rows = this.db.all(
      `SELECT c.id, c.item_id, c.face, i.type, i.fields, d.name AS deck FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE ${where} ORDER BY d.name, i.ord, c.id`,
      ...params,
    );
    const seen = new Set<string>();
    const out: { cardId: number; itemId: string; type: string; deck: string; title: string }[] = [];
    for (const r of rows) {
      if (seen.has(r.item_id)) continue;
      seen.add(r.item_id);
      out.push({ cardId: r.id, itemId: r.item_id, type: r.type, deck: r.deck, title: this.titleOf(r.type, parse(r.fields, {})) });
    }
    return out;
  }

  /**
   * A card for watch mode: what it shows plus an example answer. The answer is the item's own
   * `fields.demo` when it has one, otherwise what the type's `demo` script makes from the key.
   * `demoGrade` is a recorded grade an AI-graded item can show instead of calling a model.
   */
  watchCard(cardId: number, seed?: number): { card: StudyCard; demo: { answer: unknown; grade: Grade | null } } {
    const card = this.present(cardId, seed);
    const c = this.cardWithDeck(cardId);
    const raw = parse<Record<string, unknown>>(c.item_fields, {});
    const def = this.type(c.type);
    let answer: unknown = null;
    if (raw.demo !== undefined) answer = raw.demo;
    else if (def.demo) {
      const prep = this.prepare(c.item_id, c.face, card.seed);
      answer = runScript(def.demo, {
        params: ["view", "key", "fields", "rng"],
        args: { view: prep.view, key: prep.key, fields: prep.fields },
        seed: hashString(`${card.seed}:${c.item_id}:demo`),
        where: `${def.id}/demo`,
      }) ?? null;
    }
    const g = raw.demoGrade as Partial<Grade> | undefined;
    const grade: Grade | null = g && typeof g === "object"
      ? { score: g.score ?? null, verdict: g.verdict ?? this.verdictOf(g.score ?? null), feedback: g.feedback, suggested: null, grader: { kind: def.grader.kind, model: g.grader?.model, example: true } as Grade["grader"] }
      : null;
    return { card, demo: { answer, grade } };
  }

  /** Grades an answer in watch mode: nothing is stored, and AI is called only when `ai` is set. */
  async watchGrade(cardId: number, seed: number, answer: unknown, opts: { ai?: boolean } = {}) {
    const { grade, prep } = await this.grade(cardId, seed, answer, { noAi: !opts.ai });
    return { grade, key: prep.key };
  }

  private cardWithDeck(cardId: number) {
    const c = this.db.get<CardRow & { deck: string; type: string; tags: string; item_fields: string }>(
      "SELECT c.*, d.name AS deck, i.type, i.tags, i.fields AS item_fields FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE c.id = ?",
      cardId,
    );
    if (!c) throw new EtudeError(`unknown card ${cardId}`, 404);
    return c;
  }

  private gradingContext(c: { item_id: string; deck: string; type: string; tags: string }, prep: Prepared & { fields: Record<string, unknown> }, answer: unknown): GradingContext {
    const def = this.type(c.type);
    // What the learner saw: which variant prepare picked, not only the item's fields.
    const card: GradingContext["card"] = [{ label: "Prompt shown to the student", text: JSON.stringify(prep.view) }];
    const shown = new Set<string>();
    for (const f of def.fields) {
      const v = prep.fields[f.name];
      if (v === undefined || v === null || v === "" || f.name === "generator") continue;
      shown.add(f.name);
      const text = typeof v === "string" ? v : JSON.stringify(v, null, 1);
      card.push({ label: `${f.label ?? f.name}${f.private ? " (hidden from the student)" : ""}`, text });
    }
    const instructions: GradingContext["instructions"] = [];
    const tags = parse<string[]>(c.tags, []);
    for (const t of tags) {
      // Most specific tag first: a::b::c, then a::b, then a.
      const parts = t.split("::");
      for (let i = parts.length; i >= 1; i--) {
        const m = this.db.get("SELECT instructions FROM tag_meta WHERE tag = ?", parts.slice(0, i).join("::"));
        if (m?.instructions && !instructions.some((x) => x.text === m.instructions)) instructions.push({ from: `tag ${parts.slice(0, i).join("::")}`, text: m.instructions });
      }
    }
    const dp = deckParts(c.deck);
    for (let i = dp.length; i >= 1; i--) {
      const r = this.db.get("SELECT instructions FROM decks WHERE name = ?", dp.slice(0, i).join("::"));
      if (r?.instructions) instructions.push({ from: `deck ${dp.slice(0, i).join("::")}`, text: r.instructions });
    }
    if (def.instructions) instructions.push({ from: `type ${def.id}`, text: def.instructions });
    let answerText: string | null = null;
    let answerImage: string | null = null;
    if (typeof answer === "string") answerText = answer;
    else if (answer && typeof answer === "object" && typeof (answer as any).image === "string") {
      const img = (answer as any).image as string;
      if (img.startsWith("data:image/")) answerImage = img;
      else if (img.startsWith("media:")) {
        const rel = img.slice(6);
        if (!/^answers\/[A-Za-z0-9_-]+\.png$/.test(rel) || !this.readMediaFile(rel)) {
          throw new EtudeError("invalid answer media reference");
        }
        answerImage = (this.loadAnswer({ image: img }) as { image?: string }).image ?? null;
      } else if (img) {
        throw new EtudeError("answer image must be a data:image/ URL or a stored answer reference");
      }
    }
    else if (answer != null) answerText = JSON.stringify(answer);
    return { card, instructions, answerText, answerImage, ...(prep.retry?.when ? { retryWhen: prep.retry.when } : {}) };
  }

  private scriptScore(value: unknown): number | null {
    if (value == null) return null;
    const score = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
    if (!Number.isFinite(score)) throw new EtudeError("grader score must be a finite number or null");
    return Math.max(0, Math.min(1, score));
  }

  private verdictOf(score: number | null): Verdict {
    if (score == null) return "ungraded";
    if (score >= 0.999) return "correct";
    if (score <= 0.001) return "incorrect";
    return "partial";
  }

  /** Match aiFeedback and aiVerdict: only an explicitly vision-capable feedback model doubles as a drawing grader. */
  private feedbackProvider(ai: AiSettings, images: boolean): ChatProvider | null {
    if (!images) return ai.feedback;
    return ai.vision ?? (ai.feedback?.kind === "etude-cloud" || ai.feedback?.vision ? ai.feedback : null);
  }

  private verdictProvider(ai: AiSettings, images: boolean, retry: boolean): ChatProvider | null {
    const d = ai.decision;
    if (images || retry || !d || d.kind === "llm") return this.feedbackProvider(ai, images);
    // Decisions use the same credentials and consent scope as chat at the same endpoint.
    if (d.kind === "etude-cloud") return { ...d, kind: "etude-cloud" };
    return { ...d, kind: "openai-chat", model: d.model ?? "", url: d.url ?? "" };
  }

  /** Direct requests (unlike automatic grading) should explain why they cannot run. */
  private requireGradingProvider(p: ChatProvider | null, images = false) {
    if (this.gradingReady(p, images)) return;
    const s = this.settings();
    if (s.ai.gradingEnabled === false) throw new EtudeError("AI grading is off", 403);
    if (!p) throw new EtudeError("no language model configured");
    const id = aiProviderId(p);
    if (this.requireAiConsent && id && !s.aiConsent[id]) throw new EtudeError(`Etude needs your OK before it sends cards and answers to ${aiProviderName(id)}.`, 403);
    throw new EtudeError("AI grading is unavailable", 409);
  }

  /** Grades an answer and stores the attempt, or, when the grader asks for another try, stores nothing and returns its hint. Scheduling waits for `rate`. */
  async submit(cardId: number, seed: number, answer: unknown, opts: { noAi?: boolean; practice?: boolean; asOf?: string; placement?: string | boolean } = {}) {
    const { grade, prep, adapt } = await this.grade(cardId, seed, answer, opts);
    if (grade.retry) {
      const c = this.cardWithDeck(cardId);
      const field = prep.retry?.hintField;
      if (field) {
        // Saved only if the card is still the one graded: an edit made while the grader ran wins.
        const current = this.prepare(c.item_id, c.face, seed, adapt);
        if (JSON.stringify(current.key) !== JSON.stringify(prep.key) || JSON.stringify(current.retry) !== JSON.stringify(prep.retry))
          throw new EtudeError("this card changed while grading; show it again before answering", 409);
        const item = this.item(c.item_id);
        this.upsertItem({ ...item, fields: { ...item.fields, [field]: grade.retry.hint } });
      }
      return { attemptId: null, grade, key: {}, wantsFeedback: false, retry: { hint: grade.retry.hint, view: this.prepare(c.item_id, c.face, seed, adapt).view } };
    }
    const stored = this.storeAnswer(answer, cardId);
    const id = Number(
      this.db.run("INSERT INTO attempts (card_id, ts, seed, view, answer, grade, practice) VALUES (?, ?, ?, ?, ?, ?, ?)", cardId, iso(), seed, json(prep.view), json(stored), json(grade), Number(!!opts.practice))
        .lastInsertRowid,
    );
    const quiet = this.type(this.cardWithDeck(cardId).type).showVerdict === false;
    const ai = this.settings().ai;
    const hosted = ai.feedback?.kind === "etude-cloud" || ai.decision?.kind === "etude-cloud";
    const auto = ai.autoFeedback;
    const aiWants =
      auto === "never"
        ? false
        : auto === "wrong-or-partial" || (hosted && auto === "ai-graded")
          ? grade.verdict !== "correct"
          : true;
    const images = !!(stored && typeof stored === "object" && "image" in stored && stored.image);
    const wantsFeedback = !quiet && !grade.noAi && !grade.selfReview && !grade.feedback && !grade.grader.error &&
      (auto === "always" || (grade.grader.kind === "ai" && aiWants)) && this.gradingReady(this.feedbackProvider(ai, images), images);
    return { attemptId: id, grade, key: prep.key, wantsFeedback, retry: null };
  }

  /** Grades an answer against a card variant without storing anything. */
  async grade(
    cardId: number,
    seed: number,
    answer: unknown,
    opts: { noAi?: boolean; asOf?: string; placement?: string | boolean } = {},
  ): Promise<{ grade: StudyGrade; prep: Prepared & { fields: Record<string, unknown> }; adapt: AdaptContext | null }> {
    const c = this.cardWithDeck(cardId);
    const def = this.type(c.type);
    const cfg = this.configFor(c.deck);
    // The estimates as of when the card was shown, so prepare picks the same variant again.
    const asOf = opts.asOf && opts.asOf < iso(now()) ? opts.asOf : iso(now());
    const adapt = this.adaptContext(cardId, asOf, { placement: opts.placement });
    const prep = this.prepare(c.item_id, c.face, seed, adapt);
    const g = def.grader;
    let grade: StudyGrade;
    const t0 = Date.now();
    const scripted = () => {
      const out = runScript<{ score?: number | null; details?: unknown; feedback?: string; defer?: boolean; retry?: unknown }>((g as { code: string }).code, {
        params: ["answer", "view", "key", "fields"],
        args: { answer, view: prep.view, key: prep.key, fields: prep.fields },
        where: `${def.id}/grade`,
        timeoutMs: 1000,
      });
      return out ?? {};
    };
    try {
      if (g.kind === "self" || prep.selfGraded) {
        grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: "self" } };
      } else {
        const scriptOut = g.kind === "script" || g.kind === "hybrid" ? scripted() : null;
        const deferred = g.kind === "hybrid" && scriptOut !== null && (scriptOut.defer === true || (scriptOut.score == null && scriptOut.retry == null));
        if (scriptOut !== null && !deferred) {
          if (scriptOut.retry != null) {
            if (typeof scriptOut.retry !== "string" || !scriptOut.retry.trim() || scriptOut.retry.length > 600) throw new EtudeError(`${def.id}/grade: retry must be a hint of up to 600 characters`);
            grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: "script", ms: Date.now() - t0 }, retry: { hint: retryHint(scriptOut.retry, prep.retry) } };
          } else {
            const score = this.scriptScore(scriptOut.score);
            grade = { score, verdict: this.verdictOf(score), feedback: scriptOut.feedback, details: scriptOut.details, suggested: sched.suggestRating(score, cfg), grader: { kind: "script", ms: Date.now() - t0 } };
          }
        } else {
          const ai = this.settings().ai;
          const images = ("vision" in g && !!g.vision) || !!(answer && typeof answer === "object" && "image" in answer && answer.image);
          if (opts.noAi || !this.gradingReady(this.verdictProvider(ai, images, !!prep.retry?.when), images)) {
            grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: "self" }, selfReview: true };
          } else {
            const ctx = this.gradingContext(c, prep, answer);
            // A failed decision can fall back to chat. Never hand it an unavailable or unconsented fallback.
            const settings = !images && ai.decision && !this.gradingReady(ai.feedback) ? { ...ai, feedback: null } : ai;
            const v = await aiVerdict(settings, ctx, this.aiRun({ vision: images }));
            grade = {
              score: v.retry ? null : v.score,
              verdict: v.verdict,
              feedback: v.feedback,
              confidence: v.confidence,
              suggested: v.retry ? null : v.verdict === "correct" ? 3 : v.verdict === "partial" ? 2 : 1,
              grader: { kind: "ai", model: v.model, ms: v.ms, cost: v.cost },
              ...(v.retry ? { retry: { hint: retryHint(v.retry.hint, prep.retry) } } : {}),
            };
          }
        }
      }
    } catch (e) {
      if (!(e instanceof ScriptError || e instanceof AiError || e instanceof EtudeError)) throw e;
      // Grading failed: let the learner rate themselves rather than lose the answer.
      grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: g.kind, error: e.message } };
      if (e instanceof AiError) grade.selfReview = true;
    }
    // Keep the per-attempt opt-out even for script grades: feedback is a separate request.
    if (opts.noAi) grade.noAi = true;
    if (prep.adaptive) {
      grade.adaptive = prep.adaptive;
      // A quick check answered right on first sight was already known: suggest Easy.
      if (prep.adaptive.quickCheck && c.state === 0 && grade.score != null && grade.score >= cfg.autoRate.good && grade.suggested) grade.suggested = 4;
    }
    return { grade, prep, adapt };
  }

  /** Drawings go to disk next to the database, not into it. */
  private storeAnswer(answer: unknown, cardId: number): unknown {
    return storeAnswerMedia(this.mediaDir, answer, cardId);
  }

  private loadAnswer(stored: unknown): unknown {
    return loadAnswerMedia(this.mediaDir, stored);
  }

  /** Writes AI feedback for an attempt (on demand, or right after an AI verdict). */
  async feedback(attemptId: number, opts: { noAi?: boolean } = {}) {
    const a = this.db.get("SELECT * FROM attempts WHERE id = ?", attemptId);
    if (!a) throw new EtudeError(`unknown attempt ${attemptId}`, 404);
    const grade = parse<StudyGrade>(a.grade, {} as StudyGrade);
    if (grade.feedback) return { feedback: grade.feedback, cached: true };
    if (opts.noAi || grade.noAi || grade.selfReview) throw new EtudeError("AI feedback is off for this attempt", 403);
    const c = this.cardWithDeck(a.card_id);
    const adapt = grade.adaptive ? this.adaptContext(a.card_id, grade.adaptive.asOf, { placement: grade.adaptive.placement }) : null;
    const prep = this.prepare(c.item_id, c.face, a.seed, adapt);
    // An adaptive card's state has moved on since: describe the view that was actually shown.
    if (grade.adaptive) prep.view = parse(a.view, prep.view);
    const answer = this.loadAnswer(parse(a.answer, null));
    const ctx = this.gradingContext(c, prep, answer);
    ctx.verdict = grade.verdict;
    ctx.score = grade.score;
    let out;
    try {
      const ai = this.settings().ai;
      this.requireGradingProvider(this.feedbackProvider(ai, !!ctx.answerImage), !!ctx.answerImage);
      out = await aiFeedback(ai, ctx, this.aiRun());
    } catch (e) {
      if (e instanceof AiError) throw new EtudeError(`feedback failed: ${e.message}`, 502);
      throw e;
    }
    grade.feedback = out.feedback;
    grade.grader = { ...grade.grader, model: grade.grader.model ? `${grade.grader.model} + ${out.model}` : out.model, cost: (grade.grader.cost ?? 0) + (out.cost ?? 0) };
    this.db.run("UPDATE attempts SET grade = ? WHERE id = ?", json(grade), attemptId);
    return { feedback: out.feedback, model: out.model, ms: out.ms, cost: out.cost };
  }

  /** Grades a fixed sample answer with the configured providers, to check keys and models. */
  async testAi() {
    const ctx: GradingContext = {
      card: [
        { label: "prompt", text: "What does HTTP stand for?" },
        { label: "reference (hidden from the student)", text: "HyperText Transfer Protocol" },
      ],
      instructions: [],
      answerText: "hypertext transfer protocol",
      answerImage: null,
    };
    const ai = this.settings().ai;
    const out: Record<string, unknown> = {};
    try {
      this.requireGradingProvider(this.verdictProvider(ai, false, false));
      const v = await aiVerdict(this.gradingReady(ai.feedback) ? ai : { ...ai, feedback: null }, ctx, this.aiRun());
      out.verdict = v;
      ctx.verdict = v.verdict;
      ctx.score = v.score;
    } catch (e) {
      out.verdictError = (e as Error).message;
    }
    try {
      this.requireGradingProvider(ai.feedback);
      out.feedback = await aiFeedback(ai, ctx, this.aiRun());
    } catch (e) {
      out.feedbackError = (e as Error).message;
    }
    return out;
  }

  // ------------------------------------------------------- ChatGPT plan

  /** Where ChatGPT-plan sign-in stands for this install. */
  chatgptStatus(): ChatGptStatus {
    return chatGptStatus(this.home);
  }

  /** Starts the sign-in loopback listener. The browser must be on this machine. */
  chatgptLogin(opts: Omit<ChatGptLoginOptions, "home"> = {}) {
    return beginChatGptLogin({ home: this.home, ...opts });
  }

  chatgptLogout(endpoints: Partial<ChatGptEndpoints> = {}): Promise<ChatGptLogoutResult> {
    return chatGptLogout(this.home, endpoints);
  }

  chatgptModels(endpoints: Partial<ChatGptEndpoints> = {}): Promise<ChatGptModel[]> {
    return listChatGptModels(this.home, endpoints);
  }

  /** Adopts a credential file from another machine, with a host id for this one. */
  chatgptImport(file: string) {
    return importChatGptCredentials(this.home, file);
  }

  /** The stored registration, for reauthorization hints (no network). */
  chatgptCredentials() {
    return readChatGptCredentials(this.home);
  }

  /** Records a rating and reschedules the card. Practice ratings are logged but don't move the schedule. */
  /**
   * Records a rating and reschedules the card. Practice ratings are logged but don't move the schedule.
   * A scheduler without ratings (a drill) takes `0`: the graded result is what's recorded.
   */
  rate(cardId: number, rating: Rating | 0, opts: { attemptId?: number | null; durationMs?: number; practice?: boolean; at?: Date } = {}) {
    return this.db.tx(() => {
      const c = this.cardWithDeck(cardId);
      const t = opts.at ?? now();
      const cfg = this.cardConfig(c.deck, c.type);
      const script = this.scriptFor(cfg);
      const rated = !script || script.ratings !== false;
      if (rated && ![1, 2, 3, 4].includes(rating)) throw new EtudeError("rating must be 1 (again), 2 (hard), 3 (good) or 4 (easy)");
      if (!rated) rating = 0;
      const before: ReviewSnapshot = { ...c, siblingBurial: null };
      for (const k of ["deck", "type", "tags", "item_fields"]) delete (before as any)[k];
      let grade: Grade | null = null;
      if (opts.attemptId) {
        const a = this.db.get("SELECT grade, card_id, review_id FROM attempts WHERE id = ?", opts.attemptId);
        if (!a || a.card_id !== cardId) throw new EtudeError("attempt does not belong to this card");
        if (a.review_id) throw new EtudeError("this attempt was already rated", 409);
        grade = parse<Grade>(a.grade, {} as Grade);
      }
      const score = grade?.score ?? null;
      const durationMs =
        opts.durationMs == null
          ? null
          : cfg.maxAnswerSeconds > 0
            ? Math.min(opts.durationMs, cfg.maxAnswerSeconds * 1000)
            : opts.durationMs;
      let dueAfter = c.due;
      let nextLapses = c.lapses;
      if (!opts.practice && script) {
        const created = this.db.get("SELECT created FROM items WHERE id = ?", c.item_id)?.created;
        const out = this.runScheduler(script, cfg, { ...c, created }, { rating: rating || null, score, verdict: grade?.verdict ?? null, details: grade?.details ?? null, ms: durationMs, at: iso(t) }, t);
        dueAfter = out.due;
        nextLapses = c.lapses + (rating === 1 ? 1 : 0);
        const days = (a: string | null, b: string) => (a ? Math.max(0, (new Date(b).getTime() - new Date(a).getTime()) / 86400_000) : 0);
        this.db.run(
          "UPDATE cards SET state = 2, due = ?, elapsed_days = ?, scheduled_days = ?, reps = reps + 1, lapses = lapses + ?, last_review = ?, sched_state = ? WHERE id = ?",
          out.due, days(c.last_review, iso(t)), days(iso(t), out.due), rating === 1 ? 1 : 0, iso(t), json(out.state), cardId,
        );
      } else if (!opts.practice) {
        const next = this.scheduleReview(c, rating as Rating, t, cfg);
        dueAfter = next.due;
        nextLapses = next.lapses;
        this.db.run(
          "UPDATE cards SET state = ?, due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = ?, last_review = ?, sched_state = NULL WHERE id = ?",
          next.state, next.due, next.stability, next.difficulty, next.elapsed_days, next.scheduled_days, next.reps, next.lapses, next.learning_steps, next.last_review, cardId,
        );
      }
      let leech: { action: PresetConfig["leechAction"]; lapses: number } | undefined;
      if (!opts.practice && c.state === 2 && nextLapses > c.lapses && cfg.leechThreshold > 0) {
        const step = Math.max(1, Math.floor(cfg.leechThreshold / 2));
        if (nextLapses >= cfg.leechThreshold && (nextLapses - cfg.leechThreshold) % step === 0) {
          const itemRow = this.db.get<{ tags: string }>("SELECT tags FROM items WHERE id = ?", c.item_id);
          if (itemRow) {
            const tags = parse<string[]>(itemRow.tags, []);
            if (!tags.includes("leech")) {
              tags.push("leech");
              this.db.run("UPDATE items SET tags = ?, updated = ? WHERE id = ?", json(tags), iso(t), c.item_id);
              this.db.run("INSERT OR IGNORE INTO item_tags (item_id, tag) VALUES (?, ?)", c.item_id, "leech");
            }
          }
          if (cfg.leechAction === "suspend") {
            this.db.run("UPDATE cards SET suspended = 1 WHERE id = ?", cardId);
          }
          leech = { action: cfg.leechAction, lapses: nextLapses };
        }
      }
      if (!opts.practice) {
        // Learning siblings are never buried: their steps are under a day (a longer step makes the card a review).
        const states = [cfg.burySiblings && 0, cfg.buryReviewSiblings && 2].filter((s) => s !== false);
        if (states.length) {
          const until = iso(this.nextDayStart(t));
          const matching = `item_id = ? AND id != ? AND state IN (${states.join(", ")}) AND (buried_until IS NULL OR buried_until < ?)`;
          const previous = this.db.all<{ face: string; buried_until: string | null }>(
            `SELECT face, buried_until FROM cards WHERE ${matching}`, c.item_id, cardId, until,
          );
          if (previous.length) {
            before.siblingBurial = { until, previous };
            this.db.run(`UPDATE cards SET buried_until = ? WHERE ${matching}`, until, c.item_id, cardId, until);
          }
        }
      }
      const rid = Number(
        this.db.run(
          "INSERT INTO reviews (card_id, attempt_id, ts, rating, state, card_before, due_after, duration_ms, score, practice) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
          cardId, opts.attemptId ?? null, iso(t), rating, c.state, json(before), dueAfter, durationMs, score, Number(!!opts.practice),
        ).lastInsertRowid,
      );
      if (opts.attemptId) this.db.run("UPDATE attempts SET review_id = ? WHERE id = ?", rid, opts.attemptId);
      return {
        reviewId: rid,
        due: dueAfter,
        state: opts.practice ? c.state : this.db.get("SELECT state FROM cards WHERE id = ?", cardId)!.state,
        ...(leech ? { leech } : {}),
      };
    });
  }

  /**
   * Undoes the most recent review made on this device: the card returns to exactly its previous state. Reviews that came from
   * another device through sync are left alone, even when they arrived after this device's own.
   */
  undo(expectedReviewId?: number): { cardId: number; itemId: string } | null {
    return this.db.tx(() => {
      // In a synced collection a review's `/card_id` register never changes, so its stamp names the device that made it. A review
      // without registers hasn't been synced yet, so it was made here.
      const synced = !!this.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'");
      const r = synced
        ? this.db.get(
            "SELECT r.* FROM reviews r WHERE NOT EXISTS (SELECT 1 FROM sync_registers g WHERE g.tbl='reviews' AND g.key=r.sync_id AND g.field='/card_id' AND json_extract(g.stamp,'$[2]')<>(SELECT device FROM sync_control WHERE id=1)) ORDER BY r.id DESC LIMIT 1",
          )
        : this.db.get("SELECT * FROM reviews ORDER BY id DESC LIMIT 1");
      if (expectedReviewId !== undefined && r?.id !== expectedReviewId) throw new EtudeError("The latest review has changed", 409);
      if (!r) return null;
      const itemId = this.db.get("SELECT item_id FROM cards WHERE id = ?", r.card_id)!.item_id as string;
      // The graded answer goes with its rating: an undone answer didn't happen.
      this.db.run("DELETE FROM attempts WHERE review_id = ? OR id = ?", r.id, r.attempt_id ?? -1);
      this.db.run("DELETE FROM reviews WHERE id = ?", r.id);
      if (!r.practice) {
        const hasNewer =
          synced &&
          !!this.db.get(
            "SELECT 1 FROM reviews WHERE card_id = ? AND practice = 0 AND (ts > ? OR (ts = ? AND id > ?))",
            r.card_id,
            r.ts,
            r.ts,
            r.id,
          );
        if (hasNewer) {
          this.replaySyncedCards(new Map([[r.card_id, null]]));
        } else {
          const b = parse<ReviewSnapshot>(r.card_before, {} as ReviewSnapshot);
          this.db.run(
            "UPDATE cards SET state = ?, due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = ?, last_review = ?, sched_state = ?, suspended = ? WHERE id = ?",
            b.state, b.due, b.stability, b.difficulty, b.elapsed_days, b.scheduled_days, b.reps, b.lapses, b.learning_steps, b.last_review, b.sched_state ?? null, b.suspended ?? 0, r.card_id,
          );
          if (b.siblingBurial) {
            for (const sibling of b.siblingBurial.previous) {
              this.db.run("UPDATE cards SET buried_until = ? WHERE item_id = ? AND face = ? AND buried_until = ?",
                sibling.buried_until, itemId, sibling.face, b.siblingBurial.until);
            }
          } else if (b.siblingBurial === undefined) {
            // Older and replayed reviews lack a snapshot. Only undo the matching rollover.
            this.db.run("UPDATE cards SET buried_until = NULL WHERE item_id = ? AND id != ? AND buried_until = ?",
              itemId, r.card_id, iso(this.nextDayStart(new Date(r.ts))));
          }
        }
      }
      return { cardId: r.card_id, itemId };
    });
  }

  /**
   * Canonical sync replay uses UTC study days, a stable review tie-break, and FSRS fuzz seeded by the card and review number. Without a scope
   * every card is replayed from its first review. A scope maps card ids to the earliest changed review
   * (time, sync id), or null for "from the first review": a card whose changes all come after the last
   * review it was replayed to continues from the state saved then (`sync_replay`).
   */
  replaySyncedCards(scope?: Map<number, [string, string] | null>) {
    // The result is canonical already: it isn't marked for another replay.
    muted(this.db, () => this.replay(scope));
  }

  private replay(scope?: Map<number, [string, string] | null>) {
    const base = "SELECT c.*,i.created,i.type,d.name AS deck FROM cards c JOIN items i ON i.id=c.item_id JOIN decks d ON d.id=i.deck_id";
    const cards = scope ? [...scope.keys()].flatMap((id) => this.db.all(`${base} WHERE c.id=?`, id)) : this.db.all(base);
    if (!scope) this.db.run("DELETE FROM sync_replay");
    const dayStartHour = this.settings().dayStartHour;
    const configs = new Map<string, { cfg: PresetConfig; script: SchedulerDef | null }>();
    for (const c of cards) {
      const ck = `${c.deck}\u0000${c.type}`;
      if (!configs.has(ck)) {
        const cfg = this.cardConfig(c.deck, c.type);
        configs.set(ck, { cfg, script: this.scriptFor(cfg) });
      }
      const { cfg, script } = configs.get(ck)!;
      let row: any = { ...c, ...sched.emptyCard(new Date(c.sync_reset ?? c.created)), sched_state: null };
      let history: { at: string; rating: number | null; score: number | null }[] = [];
      let last: [string, string] | null = null;
      let countedDay = "", doneToday = 0;
      const saved = scope ? this.db.get("SELECT ts,review,row FROM sync_replay WHERE card=?", c.sync_id) : undefined;
      const from = scope?.get(c.id);
      const resume = !!saved && !!from && (saved.ts === null || from[0] > saved.ts || (from[0] === saved.ts && from[1] > saved.review));
      if (resume) {
        row = { ...row, ...JSON.parse(saved.row) };
        if (saved.ts !== null) {
          last = [saved.ts, saved.review];
          if (script) history = this.db.all("SELECT ts,rating,score FROM reviews WHERE card_id=? AND practice=0 AND (? IS NULL OR ts>?) AND (ts,sync_id)<=(?,?) ORDER BY ts DESC,sync_id DESC LIMIT 50", c.id, c.sync_reset, c.sync_reset, saved.ts, saved.review).reverse().map((r) => ({ at: r.ts, rating: r.rating || null, score: r.score }));
          if (script) {
            countedDay = iso(sched.studyDayStart(new Date(saved.ts), dayStartHour, true));
            doneToday = this.db.get("SELECT count(*) AS n FROM reviews WHERE card_id=? AND practice=0 AND ts>=? AND (? IS NULL OR ts>?) AND (ts,sync_id)<=(?,?)",
              c.id, countedDay, c.sync_reset, c.sync_reset, saved.ts, saved.review)!.n;
          }
        }
      }
      const reviews = last
        ? this.db.all("SELECT r.*,a.grade FROM reviews r LEFT JOIN attempts a ON a.id=r.attempt_id WHERE r.card_id=? AND (r.ts,r.sync_id)>(?,?) ORDER BY r.ts,r.sync_id", c.id, last[0], last[1])
        : this.db.all("SELECT r.*,a.grade FROM reviews r LEFT JOIN attempts a ON a.id=r.attempt_id WHERE r.card_id=? ORDER BY r.ts,r.sync_id", c.id);
      for (const r of reviews) {
        const before = json(row);
        if (!r.practice && (!c.sync_reset || r.ts > c.sync_reset)) {
          if (script) {
            const g = parse<Grade | null>(r.grade,null);
            const start = new Date(r.ts);
            start.setUTCHours(dayStartHour,0,0,0);
            if (start > new Date(r.ts)) start.setUTCDate(start.getUTCDate()-1);
            const day = Array.from({length:DAY_HORIZON+1},(_,i) => new Date(start.getTime()+i*86400_000).toISOString());
            const past = history.slice(-50);
            if (countedDay !== day[0]) { countedDay = day[0]; doneToday = 0; }
            const out = runSchedule(script,{state:parse(row.sched_state,null),reps:row.reps,due:row.due,lastReview:row.last_review,created:c.created},{rating:script.ratings === false ? null : r.rating || null,score:r.score,verdict:g?.verdict ?? null,details:g?.details ?? null,ms:r.duration_ms,at:r.ts},resolveOptions(script,cfg.schedulerOptions),{now:r.ts,day,doneToday,history:past},sched.cardKey(c as CardRow));
            doneToday++;
            // The day counts rate() keeps for a script's card.
            const days = (a: string | null, b: string) => (a ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 86400_000) : 0);
            row = {...row,state:2,due:out.due,elapsed_days:days(row.last_review,r.ts),scheduled_days:days(r.ts,out.due),reps:row.reps+1,lapses:row.lapses+(r.rating===1?1:0),last_review:r.ts,sched_state:json(out.state)};
          } else {
            const at = new Date(r.ts);
            const { next, dueUncapped } = sched.schedule(row, r.rating || sched.suggestRating(r.score, cfg) || 3, at, cfg);
            row = { ...row, ...sched.applyEasyDays(next, dueUncapped, at, cfg, dayStartHour, true) };
          }
          history.push({at:r.ts,rating:r.rating || null,score:r.score});
          if (history.length > 100) history = history.slice(-50);
        }
        this.db.run("UPDATE reviews SET state=?,card_before=?,due_after=? WHERE id=?",JSON.parse(before).state,before,row.due,r.id);
        last = [r.ts, r.sync_id];
      }
      const state = Object.fromEntries(REPLAY_FIELDS.map((k) => [k, row[k]]));
      this.db.run("INSERT INTO sync_replay VALUES(?,?,?,?) ON CONFLICT(card) DO UPDATE SET ts=excluded.ts,review=excluded.review,row=excluded.row", c.sync_id, last?.[0] ?? null, last?.[1] ?? null, json(state));
      if (c.sync_due && (!row.last_review || c.sync_due_at >= row.last_review)) { row.due=c.sync_due;row.scheduled_days=row.last_review?Math.max(0,Math.round((Date.parse(c.sync_due)-Date.parse(row.last_review))/86400_000)):0; }
      this.db.run("UPDATE cards SET state=?,due=?,stability=?,difficulty=?,elapsed_days=?,scheduled_days=?,reps=?,lapses=?,learning_steps=?,last_review=?,sched_state=? WHERE id=?",row.state,row.due,row.stability,row.difficulty,row.elapsed_days,row.scheduled_days,row.reps,row.lapses,row.learning_steps,row.last_review,row.sched_state,c.id);
    }
  }

  /** Recomputes cards from their review history with the current settings, e.g. after changing retention. */
  reschedule(scope: StudyScope = {}) {
    const { where, params } = this.scopeWhere({ ...scope });
    return this.replayCards(this.db.all(`SELECT c.*, d.name AS deck, i.type, i.created FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE ${where.replace("c.suspended = 0", "1")}`, ...params));
  }

  private replayCards(cards: Row[]) {
    let n = 0;
    // In a synced collection, follow the sync replay: tied reviews in sync-id order, and history from a card's reset on.
    const synced = !!this.db.get("SELECT 1 FROM sqlite_master WHERE name='sync_control'");
    const dayStartHour = this.settings().dayStartHour;
    this.db.tx(() => {
      for (const c of cards) {
        const reset: string | null = synced ? (c.sync_reset ?? null) : null;
        const reviews = this.db.all<{ ts: string; rating: number; score: number | null; duration_ms: number | null; grade: string | null }>(
          `SELECT r.ts, r.rating, r.score, r.duration_ms, a.grade FROM reviews r LEFT JOIN attempts a ON a.id = r.attempt_id WHERE r.card_id = ? AND r.practice = 0 AND (? IS NULL OR r.ts > ?) ORDER BY r.ts${synced ? ", r.sync_id" : ""}`,
          c.id,
          reset,
          reset,
        );
        if (!reviews.length) continue;
        const start = new Date(reset ?? c.created);
        const cfg = this.cardConfig(c.deck, c.type);
        const script = this.scriptFor(cfg);
        if (script) {
          // Same script, same history: run it again answer by answer, tracking history in memory.
          const row: CardRow & { sync_id?: string | null } = { ...sched.emptyCard(start), id: c.id, item_id: c.item_id, face: c.face, sync_id: c.sync_id, suspended: 0, buried_until: null, sched_state: null };
          let history: { at: string; rating: number | null; score: number | null }[] = [];
          let countedDay = "", doneToday = 0;
          const days = (a: string | null, b: string) => (a ? Math.max(0, (Date.parse(b) - Date.parse(a)) / 86400_000) : 0);
          for (const r of reviews) {
            const g = parse<Grade | null>(r.grade, null);
            const at = new Date(r.ts);
            const day = this.studyDay(at, dayStartHour);
            if (countedDay !== day) { countedDay = day; doneToday = 0; }
            const out = this.runScheduler(
              script,
              cfg,
              { ...row, created: c.created },
              { rating: script.ratings === false ? null : r.rating || null, score: r.score, verdict: g?.verdict ?? null, details: g?.details ?? null, ms: r.duration_ms, at: r.ts },
              at,
              history,
              doneToday++,
            );
            row.state = 2;
            row.due = out.due;
            row.elapsed_days = days(row.last_review, r.ts);
            row.scheduled_days = days(r.ts, out.due);
            row.reps++;
            if (r.rating === 1) row.lapses++;
            row.last_review = r.ts;
            row.sched_state = json(out.state);
            history.push({ at: r.ts, rating: r.rating || null, score: r.score });
            if (history.length > 100) history = history.slice(-50);
          }
          this.db.run(
            "UPDATE cards SET state = 2, due = ?, stability = 0, difficulty = 0, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = 0, last_review = ?, sched_state = ? WHERE id = ?",
            row.due, row.elapsed_days, row.scheduled_days, row.reps, row.lapses, row.last_review, row.sched_state ?? null, c.id,
          );
        } else {
          // A drill's unrated answers count as the rating their score suggests.
          const rated = reviews.map((r) => ({ ts: r.ts, rating: r.rating >= 1 ? r.rating : (sched.suggestRating(r.score, cfg) ?? 3) }));
          const s = sched.replay(rated, start, cfg, sched.cardKey(c as CardRow), { dayStartHour });
          this.db.run(
            "UPDATE cards SET state = ?, due = ?, stability = ?, difficulty = ?, elapsed_days = ?, scheduled_days = ?, reps = ?, lapses = ?, learning_steps = ?, last_review = ?, sched_state = NULL WHERE id = ?",
            s.state, s.due, s.stability, s.difficulty, s.elapsed_days, s.scheduled_days, s.reps, s.lapses, s.learning_steps, s.last_review, c.id,
          );
        }
        n++;
      }
    });
    return { rescheduled: n };
  }

  /**
   * Where a deck's FSRS weights come from: the last preset or deck, root first, that sets them.
   * When none does, the deck shares the weights of its nearest preset (the defaults until that preset gets some).
   */
  weightsSource(deckName: string): WeightsSource {
    const parts = deckParts(deckName);
    let source: WeightsSource | null = null;
    let nearest: string | null = null;
    for (let i = 1; i <= parts.length; i++) {
      const name = parts.slice(0, i).join("::");
      const r = this.db.get("SELECT preset_id, config FROM decks WHERE name = ?", name);
      if (!r) continue;
      if (r.preset_id) {
        nearest = r.preset_id;
        const p = this.db.get("SELECT config FROM presets WHERE id = ?", r.preset_id);
        if (parse<Partial<PresetConfig>>(p?.config, {}).weights !== undefined) source = { kind: "preset", id: r.preset_id };
      }
      if (parse<Partial<PresetConfig>>(r.config, {}).weights !== undefined) source = { kind: "deck", name };
    }
    return source ?? (nearest ? { kind: "preset", id: nearest } : { kind: "defaults" });
  }

  /**
   * Fits FSRS weights to the review history of every deck that shares the target's weights, like Anki's
   * Optimize. `apply` saves them where they come from (the preset, or the deck that overrides them), and
   * only when they fit the history better than the current ones.
   */
  async optimizeWeights(target: { preset: string } | { deck: string }, opts: { apply?: boolean; reschedule?: boolean } = {}) {
    let source: WeightsSource;
    if ("preset" in target) {
      this.preset(target.preset);
      source = { kind: "preset", id: target.preset };
    } else source = this.weightsSource(this.deck(target.deck).name);
    if (source.kind === "defaults") throw new EtudeError("this deck uses no preset and no weights of its own: attach a preset first (etude deck preset)");
    const key = JSON.stringify(source);
    const decks = this.db
      .all<{ id: number; name: string }>("SELECT id, name FROM decks ORDER BY name")
      .filter((d) => JSON.stringify(this.weightsSource(d.name)) === key && !this.scriptFor(this.configFor(d.name)));
    const fsrsOf = new Map<string, boolean>();
    const onFsrs = (deck: string, type: string) => {
      const key = `${deck}\0${type}`;
      if (!fsrsOf.has(key)) fsrsOf.set(key, !this.scriptFor(this.cardConfig(deck, type)));
      return fsrsOf.get(key)!;
    };
    if (!decks.length) throw new EtudeError(`no FSRS deck takes its weights from ${source.kind === "preset" ? `preset "${source.id}"` : `deck "${source.name}"`}`);
    const ids = decks.map((d) => d.id);
    const marks = ids.map(() => "?").join(", ");
    const cfg = "deck" in target ? this.configFor(this.deck(target.deck).name) : this.configFor(decks[0].name);
    const ignoreBeforeMs = cfg.optimizeIgnoreBefore ? Date.parse(new Date(cfg.optimizeIgnoreBefore).toISOString()) : null;
    const reviews = this.db
      .all<{ card_id: number; ts: string; rating: number; state: number; duration_ms: number | null; deck: string; type: string }>(
        `SELECT r.card_id, r.ts, r.rating, r.state, r.duration_ms, d.name AS deck, i.type FROM reviews r JOIN cards c ON c.id = r.card_id JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE r.practice = 0 AND i.deck_id IN (${marks}) ORDER BY r.card_id, r.ts`,
        ...ids,
      )
      .filter((r) => onFsrs(r.deck, r.type) && (ignoreBeforeMs === null || Date.parse(r.ts) >= ignoreBeforeMs))
      .map((r) => ({ cardId: r.card_id, ts: r.ts, rating: r.rating, state: r.state, durationMs: r.duration_ms }));
    if (reviews.length < MIN_REVIEWS) throw new EtudeError(`optimizing needs at least ${MIN_REVIEWS} reviews; ${decks.length === 1 ? "this deck has" : `these ${decks.length} decks have`} ${reviews.length}`);
    let fit;
    try {
      fit = await fitWeights(reviews, {
        current: cfg.weights,
        dayStartHour: this.settings().dayStartHour,
        timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
        enableShortTerm: cfg.enableShortTerm,
        relearningSteps: cfg.relearningSteps.length,
      });
    } catch (e) {
      if (e instanceof OptimizerMissing) throw new EtudeError(e.message, 501);
      throw new EtudeError(`optimizing failed: ${(e as Error).message}`);
    }
    const better = fit.after.rmse < fit.before.rmse;
    const out: OptimizeResult = {
      source,
      decks: decks.map((d) => d.name),
      cards: new Set(reviews.map((r) => r.cardId)).size,
      reviews: reviews.length,
      items: fit.items,
      current: cfg.weights ?? null,
      weights: fit.weights,
      before: fit.before,
      after: fit.after,
      better,
      applied: false,
    };
    if (opts.apply && better) {
      if (source.kind === "preset") {
        const p = this.preset(source.id);
        this.savePreset({ ...p, config: { ...p.config, weights: fit.weights } });
      } else {
        const d = this.deck(source.name);
        this.updateDeck(d.name, { config: { ...d.config, weights: fit.weights } });
      }
      out.applied = true;
      if (opts.reschedule) {
        out.rescheduled = this.replayCards(
          this.db.all(`SELECT c.*, d.name AS deck, i.type, i.created FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE d.id IN (${marks})`, ...ids)
            .filter((c) => onFsrs(c.deck, c.type)),
        ).rescheduled;
      }
    }
    return out;
  }

  // ------------------------------------------------------------- overview

  /** Decks in tree order: parents before children, siblings by position, then name. */
  private orderedDecks(includeArchived = false): Row[] {
    const rows = this.deckRead?.decks
      ? [...this.deckRead.decks.values()].filter((r) => includeArchived || !r.archived)
      : this.db.all(includeArchived ? "SELECT * FROM decks" : "SELECT * FROM decks WHERE archived = 0");
    const byName = new Map(rows.map((r) => [r.name as string, r]));
    const key = (name: string) => {
      const parts = deckParts(name);
      return parts.map((leaf, i) => {
        const pos = byName.get(parts.slice(0, i + 1).join("::"))?.position;
        return { pos: pos == null ? Infinity : Number(pos), leaf: leaf.toLowerCase() };
      });
    };
    const keys = new Map(rows.map((r) => [r.name as string, key(r.name)]));
    return rows.sort((a, b) => {
      const ka = keys.get(a.name)!, kb = keys.get(b.name)!;
      for (let i = 0; i < Math.min(ka.length, kb.length); i++) {
        if (ka[i].pos !== kb[i].pos) return ka[i].pos < kb[i].pos ? -1 : 1;
        if (ka[i].leaf !== kb[i].leaf) return ka[i].leaf < kb[i].leaf ? -1 : 1;
      }
      return ka.length - kb.length;
    });
  }

  /**
   * Puts the subdecks of `parent` ("" for top level) in the given order. `order` holds full deck
   * names; siblings left out keep their current relative order after the listed ones.
   */
  reorderDecks(parent: string, order: string[]): string[] {
    const p: string = normDeck(parent) ? this.deckRow(parent).name : "";
    const depth = p ? deckParts(p).length + 1 : 1;
    const isChild = (n: string) => deckParts(n).length === depth && (!p || n.startsWith(p + "::"));
    const current = this.db
      .all("SELECT id, name, position FROM decks")
      .filter((r) => isChild(r.name))
      .sort((a, b) => (a.position ?? Infinity) - (b.position ?? Infinity) || a.name.localeCompare(b.name));
    // Match SQLite NOCASE, which folds ASCII only.
    const key = (name: string) => name.replace(/[A-Z]/g, (c) => c.toLowerCase());
    const ids = new Map(current.map((r) => [key(r.name), r]));
    const listed: Row[] = [];
    for (const raw of order) {
      const r = ids.get(key(normDeck(raw)));
      if (!r) throw new EtudeError(`"${raw}" isn't a subdeck of ${p ? `"${p}"` : "the top level"}`);
      if (!listed.includes(r)) listed.push(r);
    }
    const final = [...listed, ...current.filter((r) => !listed.includes(r))];
    this.db.tx(() => final.forEach((r, i) => this.db.run("UPDATE decks SET position = ? WHERE id = ?", i, r.id)));
    return final.map((r) => r.name);
  }

  /**
   * Every page asks for the deck tree, and its counts build each deck's study queue. It's reused while nothing in
   * the collection changed (here or through another connection) and for at most DECK_TREE_MS, as cards come due.
   */
  deckTree(opts: { archived?: boolean } = {}) {
    const archived = !!opts.archived, t = now().getTime(), hit = this.deckTrees.get(archived);
    // Stamp before reading: another connection may commit while we build the tree.
    const stamp = this.deckRead?.stamp ?? this.db.changeStamp();
    if (hit && t >= hit.at && t < hit.expires && hit.stamp === stamp) return hit.tree;
    return this.readDecks(() => {
      const expires = Math.min(t + DECK_TREE_MS, this.nextDayStart(new Date(t)).getTime());
      const tree = this.buildDeckTree(archived);
      this.deckTrees.set(archived, { tree, at: t, expires, stamp });
      return tree;
    }, true, stamp);
  }
  private deckTrees = new Map<boolean, { tree: ReturnType<Etude["buildDeckTree"]>; at: number; expires: number; stamp: string }>();

  private buildDeckTree(archived: boolean) {
    const decks = this.orderedDecks(archived);
    const t = now();
    // Recognize bundled cards by provenance, including after a deck rename. Names alone are user data.
    const examples = this.db.all<{ name: string }>(`SELECT DISTINCT d.name FROM items i JOIN decks d ON i.deck_id = d.id
      WHERE i.id GLOB 'notes-tutorial.*' AND i.source GLOB 'note:*'`);
    // Read once on the first deck with cards: every deck's counts come from it.
    let src: QueueSource | undefined;
    const totals = new Map(
      this.db
        .all(`SELECT i.deck_id, COUNT(c.id) AS cards, SUM(c.state = 0) AS new,
                     CASE WHEN MIN(i.type) = MAX(i.type) THEN MIN(i.type) END AS soleType
              FROM items i LEFT JOIN cards c ON c.item_id = i.id WHERE i.archived = 0 GROUP BY i.deck_id`)
        .map((r) => [r.deck_id, r]),
    );
    return decks.map((d) => {
      const prefix = d.name + "::";
      let cards = 0, unseen = 0;
      for (const o of decks) if ((!o.archived || d.archived) && (o.name === d.name || o.name.startsWith(prefix))) {
        const tt = totals.get(o.id);
        cards += Number(tt?.cards ?? 0);
        unseen += Number(tt?.new ?? 0);
      }
      const counts = cards ? this.counts({ deck: d.name }, (src ??= this.queueSource())) : { new: 0, learning: 0, learningSoon: 0, review: 0, doneToday: 0, nextDue: null, locked: 0, credited: 0 };
      const cfg = this.configFor(d.name);
      const bundled = examples.some(({ name }) => name === d.name || name.startsWith(prefix));
      const soleType = totals.get(d.id)?.soleType;
      const home = this.homeForRow(d, soleType == null ? [] : [soleType]).kind;
      return { ...this.deckFromRow(d), ...(bundled ? { examples: true } : {}), depth: deckParts(d.name).length - 1, cards, unseen, ...counts, deadline: cfg.deadline ?? null, mode: cfg.mode, home, at: iso(t) };
    });
  }

  /**
   * What's coming and what's late: the exam deadlines of active decks and the open kanban cards or database rows with dates
   * (src/core/agenda.ts). Read-only, and without the study queues the deck tree counts.
   */
  agenda(opts: { past?: boolean; now?: Date } = {}): Agenda {
    return this.withDeckRead(() => this.buildDeckAgenda(opts));
  }

  private buildDeckAgenda(opts: { past?: boolean; now?: Date }): Agenda {
    const decks = this.orderedDecks();
    const totals = new Map(
      this.db
        .all("SELECT i.deck_id, COUNT(*) AS cards, SUM(c.state = 0) AS new FROM cards c JOIN items i ON i.id = c.item_id WHERE i.archived = 0 GROUP BY i.deck_id")
        .map((r) => [r.deck_id, r]),
    );
    return buildAgenda({
      now: opts.now ?? now(),
      past: opts.past,
      boards: this.notes.liveBoards(),
      localTasks: this.folders.databaseTasks(),
      decks: decks.map((d) => {
        let cards = 0, unseen = 0;
        for (const o of decks) if (o.name === d.name || o.name.startsWith(d.name + "::")) {
          cards += Number(totals.get(o.id)?.cards ?? 0);
          unseen += Number(totals.get(o.id)?.new ?? 0);
        }
        const deadline = this.configFor(d.name).deadline;
        const own = parse<Partial<PresetConfig>>(d.config, {}).deadline !== undefined || deadline !== this.configFor(d.name, { excludeOwn: true, excludePreset: true }).deadline;
        return { name: d.name as string, cards, unseen, deadline, own };
      }),
    });
  }

  /** The agenda as an iCalendar file (src/core/ics.ts), listing what `agenda` lists. */
  agendaIcs(opts: { past?: boolean; kind?: "exam" | "task" } = {}): string {
    const items = this.agenda({ past: opts.past }).items.filter((i) => !opts.kind || i.kind === opts.kind);
    // A synced deck's id is the same on every device; otherwise the local one.
    const ids = new Map(this.orderedDecks().map((d) => [d.name as string, String(d.sync_id ?? d.id)]));
    return agendaToIcs(items, { now: now(), deckId: (name) => ids.get(name) ?? name });
  }

  /**
   * The archive, one entry per archived deck whose parent isn't archived, with its subdecks folded in:
   * how much of it FSRS predicts is still remembered now (`recall`, over studied cards), when it was
   * last studied, how many cards would be due if it came back, and the predicted recall from the last
   * review to some weeks ahead (`curve`, days relative to now, negative in the past).
   */
  archiveSummary() {
    return computeArchiveSummary(this.statsHost);
  }

  /**
   * Overview numbers for a deck or search. `days` sets the activity window (heatmap, ratings,
   * verdicts); true retention always looks at the last 30 days; the forecast covers 30 days.
   */
  stats(scope: StudyScope = {}, days = 30) {
    return computeStats(this.statsHost, scope, days);
  }

  /**
   * Lightweight summary for Library (`today`, `days`, `streak`, `[today, tomorrow]` forecast),
   * cached against `Db.changeStamp()`, scope, days, and study day.
   */
  libraryStats(scope: StudyScope = {}, days = 14): LibraryStats {
    const d = Math.max(1, Math.min(3660, Math.floor(Number(days) || 14)));
    const t = now();
    const stamp = this.db.changeStamp();
    const dayKey = sched.studyDayKey(this.dayStart(t));
    const scopeKey = JSON.stringify({ deck: scope.deck ?? null, query: scope.query ?? null });
    const key = `${scopeKey}|${d}`;
    const hit = this.libraryStatsCache.get(key);
    const queryFresh = !scope.query || (hit && t.getTime() - hit.at >= 0 && t.getTime() - hit.at < DECK_TREE_MS);
    if (hit && hit.stamp === stamp && hit.dayKey === dayKey && queryFresh) return hit.value;
    const value = computeLibraryStats(this.statsHost, scope, d);
    if (this.libraryStatsCache.size >= 32) this.libraryStatsCache.clear();
    this.libraryStatsCache.set(key, { stamp, dayKey, at: t.getTime(), value });
    return value;
  }
  private libraryStatsCache = new Map<string, { stamp: string; dayKey: string; at: number; value: LibraryStats }>();

  // ------------------------------------------------------------- packs

  /** `ids` imports some of the pack's items under another id (pack id → id here); the Market uses it for ids Sync deleted. */
  importPack(pack: any, opts: { dryRun?: boolean; ids?: Record<string, string> } = {}) {
    return importCollectionPack(this.packHost, pack, opts);
  }

  /**
   * Imports an Anki package (.apkg/.colpkg, current or legacy format). Items are keyed by note guid,
   * so importing the same file again updates content instead of duplicating it; cards that already
   * have history keep their scheduling.
   */
  importAnki(source: string | Buffer, opts: { dryRun?: boolean; scheduling?: boolean; deckPrefix?: string } = {}) {
    return importAnkiPackage(this.packHost, source, opts);
  }

  /**
   * What bought decks put in this collection (the Market's install records): their item ids, and the card types that
   * came only with them. Paid content stays out of exports, publishing and sharing; it reaches the buyer's other
   * devices through Sync. Records from before item ids were kept fall back to the decks they installed.
   */
  paidContent(): { items: Set<string>; types: Set<string> } {
    return computePaidContent(this.db);
  }

  exportPack(scope: StudyScope & { name?: string; includeMedia?: boolean } = {}) {
    return exportCollectionPack(this.packHost, scope);
  }
}

export { DEFAULT_PRESET };
