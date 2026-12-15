// Settings are restored tolerantly from older collections, but validated strictly on writes.
import { ACP_PRESETS, checkAgents, type AcpAgentDef } from "./acp-agents.ts";
import { checkProfile, checkProfiles, isModelRef, MINIMI_PROFILE, MINIMI_PROFILE_ID, PROFILES_MAX, ProfileError, type AgentProfile } from "./agent-profiles.ts";
import { AGENT_EFFORTS, DEFAULT_AI, type AiSettings } from "./ai.ts";
import { AI_PROVIDER_ID } from "./ai-providers.ts";
import { AvatarError, normalizeAvatar, type Avatar } from "./avatar.ts";
import { BannerError, normalizeBanner, type Banner } from "./banner.ts";
import { checkThemes, findTheme } from "./engine-themes.ts";
import { EtudeError } from "./errors.ts";
import { MINIMI_FACE_DEFAULT, MINIMI_FACES, MINIMI_MAX, type MinimiFace } from "./minimi.ts";
import { DEFAULT_PRESET, type PresetConfig } from "./model.ts";
import { DEFAULT_PRIVACY, type Privacy } from "./privacy.ts";
import { validateConfig } from "./scheduler.ts";
import { KNOWN_SETTINGS_KEYS, type SettingsPatch } from "./settings-contract.ts";
import { ACCENTS, DEFAULT_ACCENT, DEFAULT_THEME, builtinTheme, isAccent, type Theme } from "./themes.ts";
import { sameAuthor } from "./util.ts";

export { KNOWN_SETTINGS_KEYS, type SettingsPatch };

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
  /** Settings → Privacy: anonymous error reports and usage counts. Defaults live in privacy.ts. */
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

function freezeDefaults(value: unknown) {
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) freezeDefaults(child);
  Object.freeze(value);
}
freezeDefaults(DEFAULT_SETTINGS);

function baseSettingsDefaults(isFreshInstall: boolean): Settings {
  const legacy = !isFreshInstall;
  return { ...DEFAULT_SETTINGS, fun: legacy, ai: { ...DEFAULT_AI, assistantEnabled: legacy, gradingEnabled: legacy, floatingAsk: legacy } };
}

export function settingsDefaults(isFreshInstall: boolean): Settings {
  return structuredClone(baseSettingsDefaults(isFreshInstall));
}

export function restoreSettingsFor(isFreshInstall: boolean, s: SettingsPatch): Settings {
  return restoreSettings(baseSettingsDefaults(isFreshInstall), s);
}

const wholeNumber = (n: unknown, max = Number.MAX_VALUE): n is number => typeof n === "number" && Number.isInteger(n) && n >= 0 && n <= max;
const holidays = ["auto", "on", "off"];
const decorations = ["none", "few", "cozy"];
const motionModes = ["system", "on", "off"];

function checkedName(value: unknown) {
  if (typeof value !== "string") throw new EtudeError("name must be text");
  const name = value.replace(/\s+/g, " ").trim();
  if ([...name].length > 40) throw new EtudeError("name is too long (at most 40 characters)");
  return name;
}

function checkedAccent(value: unknown) {
  const accent = typeof value === "string" ? value.trim().toLowerCase() || null : value;
  if (!isAccent(accent)) throw new EtudeError(`accent must be null (the theme's own), one of ${ACCENTS.map((a) => a.id).join(", ")}, or a #rrggbb color`);
  return accent;
}

function recover<T>(read: () => T, fallback: T): T {
  try {
    return read();
  } catch (e) {
    // Old normalizers coerce some fields with String(), which can throw on malformed JSON objects.
    if (e instanceof EtudeError || e instanceof AvatarError || e instanceof BannerError || e instanceof ProfileError || e instanceof TypeError) return fallback;
    throw e;
  }
}

function restoreRecord<T>(value: unknown, check: (v: unknown) => Record<string, T>, limit = Infinity) {
  if (!isObject(value)) return {};
  const valid = recover(() => check(value), null);
  if (valid) return valid;
  // Salvage valid entries, then reapply collection-wide rules such as author name deduplication.
  const entries = Object.entries(value).filter(([key, v]) => recover(() => check({ [key]: v }), null));
  return check(Object.fromEntries(entries.slice(0, limit)));
}

function restoreProfiles(value: unknown, minimi: string): AgentProfile[] {
  const profiles = new Map<string, AgentProfile>();
  if (Array.isArray(value)) {
    for (const raw of value) {
      const p = recover(() => checkProfile(raw), null);
      if (p && !profiles.has(p.id)) profiles.set(p.id, { ...p, personality: p.personality ?? "" });
      if (profiles.size === PROFILES_MAX) break;
    }
  }
  const first = profiles.get(MINIMI_PROFILE_ID) ?? MINIMI_PROFILE;
  profiles.delete(MINIMI_PROFILE_ID);
  return [{ ...first, personality: minimi }, ...profiles.values()].slice(0, PROFILES_MAX);
}

export function restoreSettings(defaults: Settings, s: SettingsPatch): Settings {
  if (!isObject(s)) return structuredClone(defaults);
  const groups = mergeGroups(defaults, s, true);
  const restored = { ...defaults, ...s, ...groups };
  for (const key of [...studyFlags, "sounds", "fun", "vim", "holidaySnow"] as const) {
    if (typeof restored[key] !== "boolean") restored[key] = defaults[key];
  }
  const config = studyConfig(restored);
  if (validateConfig(config).length) {
    for (const key of Object.keys(config) as (keyof typeof config)[]) {
      if (validateConfig({ [key]: config[key] }).length) Object.assign(restored, { [key]: defaults[key] });
    }
  }
  const minimi = typeof s.minimi === "string" && s.minimi.length <= MINIMI_MAX ? s.minimi : defaults.minimi;
  const profiles = restoreProfiles(s.agentProfiles, minimi);
  const themes = checkThemes(restored.themes, true);
  const theme = builtinTheme(restored.theme) || themes.some((t) => t.id === restored.theme) ? restored.theme : defaults.theme;
  // Before agents had their own brains, Minimi ran on `ai.agent.model` (and its effort): that's his brain still.
  const old = restored.ai.agent;
  const mb = profiles[0].brain;
  if (mb.kind === "model" && mb.model === null && mb.effort === undefined && isModelRef(old?.model)) profiles[0] = { ...profiles[0], brain: { kind: "model", model: old.model, ...(old.effort ? { effort: old.effort } : {}) } };
  return structuredClone({
    ...restored,
    minimi,
    minimiFace: MINIMI_FACES.includes(restored.minimiFace) ? restored.minimiFace : defaults.minimiFace,
    holiday: holidays.includes(restored.holiday) ? restored.holiday : defaults.holiday,
    holidayDecor: decorations.includes(restored.holidayDecor) ? restored.holidayDecor : defaults.holidayDecor,
    reduceMotion: motionModes.includes(restored.reduceMotion) ? restored.reduceMotion : defaults.reduceMotion,
    name: recover(() => checkedName(restored.name), defaults.name),
    accent: recover(() => checkedAccent(restored.accent), defaults.accent),
    avatar: recover(() => normalizeAvatar(restored.avatar), defaults.avatar),
    banner: recover(() => normalizeBanner(restored.banner), defaults.banner),
    theme, themes,
    dayStartHour: wholeNumber(s.dayStartHour, 23) ? s.dayStartHour : defaults.dayStartHour,
    learnAheadMinutes: wholeNumber(s.learnAheadMinutes, 1440) ? s.learnAheadMinutes : defaults.learnAheadMinutes,
    newPerDay: wholeNumber(s.newPerDay) ? s.newPerDay : defaults.newPerDay,
    reviewsPerDay: wholeNumber(s.reviewsPerDay) ? s.reviewsPerDay : defaults.reviewsPerDay,
    typePrefs: restoreRecord(s.typePrefs, checkTypePrefs),
    hiddenAuthors: restoreRecord(s.hiddenAuthors, checkHiddenAuthors, HIDDEN_AUTHORS_MAX),
    aiConsent: restoreRecord(s.aiConsent, checkAiConsent),
    agentProfiles: profiles,
    agentProfile: profiles.some((p) => p.id === s.agentProfile) ? s.agentProfile! : MINIMI_PROFILE_ID,
  });
}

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

function normalizeProfiles(next: Settings, cur: Settings, patch: SettingsPatch) {
  if (typeof next.minimi !== "string") throw new EtudeError("minimi must be text");
  if (next.minimi.length > MINIMI_MAX) throw new EtudeError(`minimi is too long (at most ${MINIMI_MAX} characters)`);
  if (!MINIMI_FACES.includes(next.minimiFace)) throw new EtudeError(`minimiFace must be one of ${MINIMI_FACES.join(", ")}`);
  // Agent profiles. Minimi's personality lives in `minimi`: an explicit `minimi` change wins, else an edit of his profile's.
  if (!Array.isArray(next.agentProfiles)) throw new EtudeError("agentProfiles must be a list");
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
}

function normalizeAppearance(next: Settings, patch: SettingsPatch) {
  next.accent = checkedAccent(next.accent);
  if (typeof next.vim !== "boolean") throw new EtudeError("vim must be true or false");
  if (typeof next.sounds !== "boolean") throw new EtudeError("sounds must be true or false");
  if (!holidays.includes(next.holiday)) throw new EtudeError("holiday must be auto, on or off");
  if (!decorations.includes(next.holidayDecor)) throw new EtudeError("holidayDecor must be none, few or cozy");
  if (typeof next.holidaySnow !== "boolean") throw new EtudeError("holidaySnow must be true or false");
  next.name = checkedName(next.name);
  const { avatar, banner } = patch;
  if (isObject(avatar)) {
    if (avatar.kind === "char") checkedFields("avatar", avatar, { kind: text, id: text });
    if (avatar.kind === "emoji") checkedFields("avatar", avatar, { kind: text, e: text, bg: text });
    if (avatar.kind === "photo") checkedFields("avatar", avatar, { kind: text, media: text });
  }
  if (isObject(banner)) {
    if (banner.kind === "preset") checkedFields("banner", banner, { kind: text, id: text });
    if (banner.kind === "image") checkedFields("banner", banner, { kind: text, media: text, y: Number.isFinite });
  }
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
}

const studyFlags = ["showButtonIntervals", "showRemainingCount", "showCardTimer", "spaceAnswersCard", "audioInterruptOnAnswer", "minimalReviewChrome"] as const;

function studyConfig(next: Settings) {
  return {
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
  };
}

function checkStudySettings(next: Settings) {
  if (!wholeNumber(next.dayStartHour, 23)) throw new EtudeError("dayStartHour must be a whole hour from 0 to 23");
  if (!wholeNumber(next.learnAheadMinutes, 1440)) throw new EtudeError("learnAheadMinutes must be whole minutes from 0 to 1440");
  if (!wholeNumber(next.newPerDay)) throw new EtudeError("newPerDay must be a whole number, 0 or more");
  if (!wholeNumber(next.reviewsPerDay)) throw new EtudeError("reviewsPerDay must be a whole number, 0 or more");
  const presetErrors = validateConfig(studyConfig(next));
  if (presetErrors.length) throw new EtudeError(presetErrors.join("; "));
  for (const k of studyFlags) {
    if (typeof next[k] !== "boolean") throw new EtudeError(`${k} must be true or false`);
  }
}

type FieldCheck = (value: unknown, path: string) => boolean;
type GroupChecks<T> = { [K in keyof T]-?: FieldCheck };

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);
const text = (v: unknown) => typeof v === "string";
const flag = (v: unknown) => typeof v === "boolean";
const endpoint = (v: unknown) => text(v) && URL.canParse(v) && /^https?:$/i.test(new URL(v).protocol);
const positiveInteger = (v: unknown) => typeof v === "number" && Number.isSafeInteger(v) && v > 0;

// Only the four mergeable groups inherit omitted fields. A provider is replaced as a unit.
function checkedFields(path: string, raw: unknown, checks: Record<string, FieldCheck>, restore = false) {
  const out: Record<string, unknown> = {};
  if (!isObject(raw)) {
    if (restore) return out;
    throw new EtudeError(`${path} must be an object`);
  }
  for (const [key, value] of Object.entries(raw)) {
    const field = path + "." + key;
    if (!Object.hasOwn(checks, key)) {
      if (restore) continue;
      throw new EtudeError(`unknown setting "${field}"`);
    }
    try {
      if (!checks[key](value, field)) {
        throw new EtudeError(checks[key] === flag ? `${field} must be true or false` : `invalid value for ${field}`);
      }
      out[key] = value;
    } catch (e) {
      if (!restore || !(e instanceof EtudeError)) throw e;
    }
  }
  return out;
}

const decisionChecks: GroupChecks<NonNullable<AiSettings["decision"]>> = {
  kind: (v) => v === "openrouter-decisions" || v === "etude-cloud" || v === "llm",
  url: endpoint, model: text, apiKeyEnv: text, server: endpoint, timeoutMs: positiveInteger,
};
const commonChat = { kind: text, model: text, vision: flag, timeoutMs: positiveInteger };
type Chat = NonNullable<AiSettings["feedback"]>;
const chatChecks: { [K in Chat["kind"]]: GroupChecks<Extract<Chat, { kind: K }>> } = {
  "openai-chat": { ...commonChat, url: endpoint, apiKeyEnv: text, temperature: Number.isFinite },
  anthropic: { ...commonChat, url: endpoint, apiKeyEnv: text, temperature: Number.isFinite, maxTokens: positiveInteger },
  chatgpt: { ...commonChat, baseUrl: endpoint },
  "etude-cloud": { ...commonChat, server: endpoint, temperature: Number.isFinite },
};

function checkChat(raw: unknown, path: string) {
  if (raw === null) return true;
  if (!isObject(raw) || !text(raw.kind) || !Object.hasOwn(chatChecks, raw.kind)) throw new EtudeError(`invalid ${path}.kind`);
  checkedFields(path, raw, chatChecks[raw.kind as Chat["kind"]]);
  if (raw.kind !== "etude-cloud" && !text(raw.model)) throw new EtudeError(`${path}.model must be text`);
  if (raw.kind === "openai-chat" && !Object.hasOwn(raw, "url")) throw new EtudeError(`${path}.url must be an HTTP(S) URL`);
  return true;
}

const aiChecks: GroupChecks<AiSettings> = {
  assistantEnabled: flag, gradingEnabled: flag, floatingAsk: flag, language: text,
  localUrl: (v) => v === "" || endpoint(v),
  autoFeedback: (v) => v === "ai-graded" || v === "wrong-or-partial" || v === "always" || v === "never",
  feedback: checkChat, vision: checkChat,
  decision(value, path) {
    return value === null || Object.hasOwn(checkedFields(path, value, decisionChecks), "kind");
  },
  agent(value, path) {
    const agent = checkedFields(path, value, {
      model: (v) => v === null || isModelRef(v),
      effort: (v) => AGENT_EFFORTS.some((e) => e === v),
    });
    return Object.hasOwn(agent, "model");
  },
  agents: Array.isArray,
};

function validatedAgents(value: unknown[]) {
  for (const [i, agent] of value.entries()) {
    checkedFields(`ai.agents[${i}]`, agent, {
      id: text, name: text, command: text, args: Array.isArray, env: isObject, cwd: text,
      preset: (v) => ACP_PRESETS.some((p) => p.id === v),
    });
  }
  try {
    return checkAgents(value);
  } catch (e) {
    throw new EtudeError((e as Error).message);
  }
}

function restoreAgents(value: unknown[]) {
  const valid = recover(() => validatedAgents(value), null);
  if (valid) return valid;
  const agents = new Map<string, AcpAgentDef>();
  for (const raw of value) {
    const agent = recover(() => validatedAgents([raw])[0], null);
    if (agent && !agents.has(agent.id)) agents.set(agent.id, agent);
  }
  return checkAgents([...agents.values()]);
}

function mergeGroups(base: Settings, patch: SettingsPatch, restore = false) {
  function merge<K extends "market" | "privacy" | "onboarding">(key: K, checks: GroupChecks<Settings[K]>): Settings[K] {
    if (patch[key] === undefined) return { ...base[key] };
    return { ...base[key], ...checkedFields(key, patch[key], checks, restore) };
  }
  const fields = patch.ai === undefined ? {} : checkedFields("ai", patch.ai, aiChecks, restore);
  const ai = { ...base.ai, ...fields };
  // Never redirect a malformed saved provider to the default endpoint.
  if (restore && isObject(patch.ai)) {
    for (const key of ["decision", "feedback", "vision"] as const) {
      if (Object.hasOwn(patch.ai, key) && !Object.hasOwn(fields, key)) ai[key] = null;
    }
  }
  ai.agents = restore ? restoreAgents(ai.agents ?? []) : validatedAgents(ai.agents ?? []);
  return {
    ai,
    privacy: merge("privacy", { errorReports: flag, usageStats: flag }),
    onboarding: merge("onboarding", { done: flag, level: (v) => ONBOARDING_LEVELS.some((level) => level === v) }),
    market: merge("market", { url: text, repo: (v) => text(v) && (!v || /^[\w.-]+\/[\w.-]+$/.test(v)) }),
  };
}

export function checkSettingKey(key: string) {
  if (!KNOWN_SETTINGS_KEYS.has(key)) throw new EtudeError(`unknown setting "${key}" (settings: ${[...KNOWN_SETTINGS_KEYS].join(", ")})`);
}

/** Validate in order, normalizing only the merged copy. Some synced fields are checked only when patched. */
export function applySettingsPatch(cur: Settings, patch: SettingsPatch): Settings {
  if (!patch || typeof patch !== "object" || Array.isArray(patch)) throw new EtudeError("settings must be an object");
  for (const key of Object.keys(patch)) checkSettingKey(key);
  const next: Settings = { ...cur, ...patch, ...mergeGroups(cur, patch) };
  if (typeof next.fun !== "boolean") throw new EtudeError("fun must be true or false");
  normalizeProfiles(next, cur, patch);
  normalizeAppearance(next, patch);
  checkStudySettings(next);
  if (!motionModes.includes(next.reduceMotion)) throw new EtudeError("reduceMotion must be system, on or off");
  if (patch.themes !== undefined) next.themes = checkThemes(patch.themes);
  if (patch.theme !== undefined || patch.themes !== undefined) {
    if (typeof next.theme !== "string" || !findTheme(next.theme, next.themes)) throw new EtudeError(`unknown theme "${next.theme}"`, 404);
  }
  if (patch.typePrefs !== undefined) next.typePrefs = checkTypePrefs(patch.typePrefs);
  if (patch.hiddenAuthors !== undefined) next.hiddenAuthors = checkHiddenAuthors(patch.hiddenAuthors);
  if (patch.aiConsent !== undefined) next.aiConsent = checkAiConsent(patch.aiConsent);
  return structuredClone(next);
}

/** Keep Minimi's personality in `minimi` so a synced profile list can't overwrite it. */
export function settingsForStorage(next: Settings) {
  const agentProfiles = next.agentProfiles.map(({ personality, ...p }) => (p.id === MINIMI_PROFILE_ID ? p : { ...p, personality }));
  return structuredClone({ ...next, agentProfiles });
}
