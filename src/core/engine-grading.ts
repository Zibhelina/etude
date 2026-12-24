import { EtudeError } from "./errors.ts";
import type { CardRow, SchedulerDef, Grade, Prepared, PresetConfig, Rating, Verdict } from "./model.ts";
import { runScript, ScriptError } from "./sandbox.ts";
import * as sched from "./scheduler.ts";
import type { AdaptContext } from "./adaptive.ts";
import { deckParts, hashString, parse } from "./util.ts";
import { ANTHROPIC_VERSION, DEFAULT_AI, aiFeedback, aiProviderId, aiProviderName, aiVerdict, AiError, type AiRunOptions, type AiSettings, type ChatProvider, type GradingContext } from "./ai.ts";
import { directProviderById, isLocalUrl, normalizeChatCompletionsUrl } from "./ai-providers.ts";
import type { marketDeckFor } from "./feedback.ts";
import { retryHint } from "./engine-retry.ts";
import { loadAnswerMedia, storeAnswerMedia } from "./engine-media.ts";
import type { GradingCapabilities, StudyCard, StudyGrade } from "./engine-contracts.ts";

export interface GradingHost {
  engine: GradingCapabilities;
  marketDeckFor(deck: string): ReturnType<typeof marketDeckFor>;
  previewFor(c: CardRow & { deck: string; created?: string }, cfg: PresetConfig, t: Date): { intervals: Record<Rating, string>; scheduler: StudyCard["scheduler"] };
  cardWithDeck(cardId: number): CardRow & { deck: string; type: string; tags: string; item_fields: string };
  scriptFor(cfg: PresetConfig): SchedulerDef | null;
  verdictOf(score: number | null): Verdict;
  loadAnswer(stored: unknown): unknown;
  feedbackProvider(ai: AiSettings, images: boolean): ChatProvider | null;
  storeAnswer(answer: unknown, cardId: number): unknown;
  scriptScore(value: unknown): number | null;
  verdictProvider(ai: AiSettings, images: boolean, retry: boolean): ChatProvider | null;
  gradingContext(c: { item_id: string; deck: string; type: string; tags: string }, prep: Prepared & { fields: Record<string, unknown> }, answer: unknown): GradingContext;
  aiRun(extra?: { vision?: boolean }): AiRunOptions;
  requireGradingProvider(p: ChatProvider | null, images?: boolean): void;
}

const now = () => new Date();
const iso = (d = now()) => d.toISOString();
const json = (v: unknown) => JSON.stringify(v ?? null);

export type { StudyGrade } from "./engine-contracts.ts";

/** Prepares a specific card for display. A new seed gives a new variant of generated items. */
export function present(host: GradingHost, cardId: number, seed?: number, opts: { placement?: string | boolean } = {}): StudyCard {
  const c = host.engine.db.get<CardRow & { type: string; deck: string; tags: string; source: string; created: string }>(
    "SELECT c.*, i.type, i.tags, i.source, i.created, d.name AS deck FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE c.id = ?",
    cardId,
  );
  if (!c) throw new EtudeError(`unknown card ${cardId}`, 404);
  const s = seed ?? Math.floor(Math.random() * 2 ** 31);
  const asOf = iso(now());
  const adapt = host.engine.adaptContext(cardId, asOf, opts);
  const p = host.engine.prepare(c.item_id, c.face, s, adapt);
  const def = host.engine.type(c.type);
  const cfg = host.engine.cardConfig(c.deck, c.type);
  const market = host.marketDeckFor(c.deck);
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
    ...host.previewFor(c, cfg, now()),
    grader: p.selfGraded ? "self" : def.grader.kind,
    showVerdict: def.showVerdict !== false,
    fitScreen: def.fitScreen === true,
    audioAutoplay: cfg.audioAutoplay,
    maxAnswerSeconds: cfg.maxAnswerSeconds,
    generated: typeof p.fields.generator === "string" || typeof parse<Record<string, unknown>>(host.engine.db.get("SELECT fields FROM items WHERE id = ?", c.item_id)!.fields, {}).generator === "string",
    title: host.engine.titleOf(c.type, p.fields),
    progress: parse(c.sched_state ?? null, null),
    ...(adapt ? { asOf, ...(adapt.session ? { placement: adapt.session } : {}), ...(adapt.learner.quickCheck ? { quickCheck: true } : {}) } : {}),
    ...(market ? { market: market.slug } : {}),
  };
}

/**
 * Grades and records a practice/game run in one step (`etude.record()` inside a card): stores the
 * attempt, folds the scheduler state into `cards.sched_state`, logs the review, and returns the
 * updated progress so the card can stay open.
 */
export async function recordRun(
  host: GradingHost,
  cardId: number,
  seed: number,
  answer: unknown,
  opts: { durationMs?: number; practice?: boolean; asOf?: string; noAi?: boolean } = {},
): Promise<{ attemptId: number | null; reviewId: number | null; grade: StudyGrade; key?: Record<string, unknown>; progress: unknown; due: string; state: number; retry?: { hint: string; view: Record<string, unknown> } | null }> {
  const sub = await host.engine.submit(cardId, seed, answer, opts);
  if (sub.retry || sub.attemptId == null || sub.grade.selfReview) {
    // No implicit Good for a response that still needs the learner's rating.
    const c = host.cardWithDeck(cardId);
    return { attemptId: sub.attemptId, reviewId: null, grade: sub.grade, ...(sub.grade.selfReview ? { key: sub.key } : {}), progress: parse(c.sched_state ?? null, null), due: c.due, state: c.state, retry: sub.retry };
  }
  const c = host.cardWithDeck(cardId);
  const cfg = host.engine.cardConfig(c.deck, c.type);
  const script = host.scriptFor(cfg);
  const rating: Rating | 0 = script && script.ratings === false ? 0 : ((sub.grade.suggested ?? 3) as Rating);
  const rated = host.engine.rate(cardId, rating, { attemptId: sub.attemptId, durationMs: opts.durationMs, practice: opts.practice });
  const updated = host.engine.db.get<{ sched_state: string | null }>("SELECT sched_state FROM cards WHERE id = ?", cardId);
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
 * A card for watch mode: what it shows plus an example answer. The answer is the item's own
 * `fields.demo` when it has one, otherwise what the type's `demo` script makes from the key.
 * `demoGrade` is a recorded grade an AI-graded item can show instead of calling a model.
 */
export function watchCard(host: GradingHost, cardId: number, seed?: number): { card: StudyCard; demo: { answer: unknown; grade: Grade | null } } {
  const card = host.engine.present(cardId, seed);
  const c = host.cardWithDeck(cardId);
  const raw = parse<Record<string, unknown>>(c.item_fields, {});
  const def = host.engine.type(c.type);
  let answer: unknown = null;
  if (raw.demo !== undefined) answer = raw.demo;
  else if (def.demo) {
    const prep = host.engine.prepare(c.item_id, c.face, card.seed);
    answer = runScript(def.demo, {
      params: ["view", "key", "fields", "rng"],
      args: { view: prep.view, key: prep.key, fields: prep.fields },
      seed: hashString(`${card.seed}:${c.item_id}:demo`),
      where: `${def.id}/demo`,
    }) ?? null;
  }
  const g = raw.demoGrade as Partial<Grade> | undefined;
  const grade: Grade | null = g && typeof g === "object"
    ? { score: g.score ?? null, verdict: g.verdict ?? host.verdictOf(g.score ?? null), feedback: g.feedback, suggested: null, grader: { kind: def.grader.kind, model: g.grader?.model, example: true } as Grade["grader"] }
    : null;
  return { card, demo: { answer, grade } };
}

/** Grades an answer in watch mode: nothing is stored, and AI is called only when `ai` is set. */
export async function watchGrade(host: GradingHost, cardId: number, seed: number, answer: unknown, opts: { ai?: boolean } = {}) {
  const { grade, prep } = await host.engine.grade(cardId, seed, answer, { noAi: !opts.ai });
  return { grade, key: prep.key };
}

export function cardWithDeck(host: GradingHost, cardId: number) {
  const c = host.engine.db.get<CardRow & { deck: string; type: string; tags: string; item_fields: string }>(
    "SELECT c.*, d.name AS deck, i.type, i.tags, i.fields AS item_fields FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE c.id = ?",
    cardId,
  );
  if (!c) throw new EtudeError(`unknown card ${cardId}`, 404);
  return c;
}

export function gradingContext(host: GradingHost, c: { item_id: string; deck: string; type: string; tags: string }, prep: Prepared & { fields: Record<string, unknown> }, answer: unknown): GradingContext {
  const def = host.engine.type(c.type);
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
      const m = host.engine.db.get("SELECT instructions FROM tag_meta WHERE tag = ?", parts.slice(0, i).join("::"));
      if (m?.instructions && !instructions.some((x) => x.text === m.instructions)) instructions.push({ from: `tag ${parts.slice(0, i).join("::")}`, text: m.instructions });
    }
  }
  const dp = deckParts(c.deck);
  for (let i = dp.length; i >= 1; i--) {
    const r = host.engine.db.get("SELECT instructions FROM decks WHERE name = ?", dp.slice(0, i).join("::"));
    if (r?.instructions) instructions.push({ from: `deck ${dp.slice(0, i).join("::")}`, text: r.instructions });
  }
  if (def.instructions) instructions.push({ from: `type ${def.id}`, text: def.instructions });
  let answerText: string | null = null;
  let answerImage: string | null = null;
  if (typeof answer === "string") answerText = answer;
  else if (answer && typeof answer === "object" && "image" in answer && typeof answer.image === "string") {
    const img = answer.image;
    if (img.startsWith("data:image/")) answerImage = img;
    else if (img.startsWith("media:")) {
      const rel = img.slice(6);
      if (!/^answers\/[A-Za-z0-9_-]+\.png$/.test(rel) || !host.engine.readMediaFile(rel)) {
        throw new EtudeError("invalid answer media reference");
      }
      answerImage = (host.loadAnswer({ image: img }) as { image?: string }).image ?? null;
    } else if (img) {
      throw new EtudeError("answer image must be a data:image/ URL or a stored answer reference");
    }
  }
  else if (answer != null) answerText = JSON.stringify(answer);
  return { card, instructions, answerText, answerImage, ...(prep.retry?.when ? { retryWhen: prep.retry.when } : {}) };
}

export function scriptScore(value: unknown): number | null {
  if (value == null) return null;
  const score = typeof value === "number" || (typeof value === "string" && value.trim()) ? Number(value) : NaN;
  if (!Number.isFinite(score)) throw new EtudeError("grader score must be a finite number or null");
  return Math.max(0, Math.min(1, score));
}

export function verdictOf(score: number | null): Verdict {
  if (score == null) return "ungraded";
  if (score >= 0.999) return "correct";
  if (score <= 0.001) return "incorrect";
  return "partial";
}

/** Match aiFeedback and aiVerdict: only an explicitly vision-capable feedback model doubles as a drawing grader. */
export function feedbackProvider(ai: AiSettings, images: boolean): ChatProvider | null {
  if (!images) return ai.feedback;
  return ai.vision ?? (ai.feedback?.kind === "etude-cloud" || ai.feedback?.vision ? ai.feedback : null);
}

export function verdictProvider(host: GradingHost, ai: AiSettings, images: boolean, retry: boolean): ChatProvider | null {
  const d = ai.decision;
  if (images || retry || !d || d.kind === "llm") return host.feedbackProvider(ai, images);
  // Decisions use the same credentials and consent scope as chat at the same endpoint.
  if (d.kind === "etude-cloud") return { ...d, kind: "etude-cloud" };
  return { ...d, kind: "openai-chat", model: d.model ?? "", url: d.url ?? "" };
}

/** Direct requests (unlike automatic grading) should explain why they cannot run. */
export function requireGradingProvider(host: GradingHost, p: ChatProvider | null, images = false) {
  if (host.engine.gradingReady(p, images)) return;
  const s = host.engine.settings();
  if (s.ai.gradingEnabled === false) throw new EtudeError("AI grading is off", 403);
  if (!p) throw new EtudeError("no language model configured");
  const id = aiProviderId(p);
  if (host.engine.requireAiConsent && id && !s.aiConsent[id]) throw new EtudeError(`Etude needs your OK before it sends cards and answers to ${aiProviderName(id)}.`, 403);
  throw new EtudeError("AI grading is unavailable", 409);
}

/** Grades an answer and stores the attempt, or, when the grader asks for another try, stores nothing and returns its hint. Scheduling waits for `rate`. */
export async function submit(host: GradingHost, cardId: number, seed: number, answer: unknown, opts: { noAi?: boolean; practice?: boolean; asOf?: string; placement?: string | boolean } = {}) {
  const { grade, prep, adapt } = await host.engine.grade(cardId, seed, answer, opts);
  if (grade.retry) {
    const c = host.cardWithDeck(cardId);
    const field = prep.retry?.hintField;
    if (field) {
      // Saved only if the card is still the one graded: an edit made while the grader ran wins.
      const current = host.engine.prepare(c.item_id, c.face, seed, adapt);
      if (JSON.stringify(current.key) !== JSON.stringify(prep.key) || JSON.stringify(current.retry) !== JSON.stringify(prep.retry))
        throw new EtudeError("this card changed while grading; show it again before answering", 409);
      const item = host.engine.item(c.item_id);
      host.engine.upsertItem({ ...item, fields: { ...item.fields, [field]: grade.retry.hint } });
    }
    return { attemptId: null, grade, key: {}, wantsFeedback: false, retry: { hint: grade.retry.hint, view: host.engine.prepare(c.item_id, c.face, seed, adapt).view } };
  }
  const stored = host.storeAnswer(answer, cardId);
  const id = Number(
    host.engine.db.run("INSERT INTO attempts (card_id, ts, seed, view, answer, grade, practice) VALUES (?, ?, ?, ?, ?, ?, ?)", cardId, iso(), seed, json(prep.view), json(stored), json(grade), Number(!!opts.practice))
      .lastInsertRowid,
  );
  const quiet = host.engine.type(host.cardWithDeck(cardId).type).showVerdict === false;
  const ai = host.engine.settings().ai;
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
    (auto === "always" || (grade.grader.kind === "ai" && aiWants)) && host.engine.gradingReady(host.feedbackProvider(ai, images), images);
  return { attemptId: id, grade, key: prep.key, wantsFeedback, retry: null };
}

/** Grades an answer against a card variant without storing anything. */
export async function grade(
  host: GradingHost,
  cardId: number,
  seed: number,
  answer: unknown,
  opts: { noAi?: boolean; asOf?: string; placement?: string | boolean } = {},
): Promise<{ grade: StudyGrade; prep: Prepared & { fields: Record<string, unknown> }; adapt: AdaptContext | null }> {
  const c = host.cardWithDeck(cardId);
  const def = host.engine.type(c.type);
  const cfg = host.engine.configFor(c.deck);
  // The estimates as of when the card was shown, so prepare picks the same variant again.
  const asOf = opts.asOf && opts.asOf < iso(now()) ? opts.asOf : iso(now());
  const adapt = host.engine.adaptContext(cardId, asOf, { placement: opts.placement });
  const prep = host.engine.prepare(c.item_id, c.face, seed, adapt);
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
          const score = host.scriptScore(scriptOut.score);
          grade = { score, verdict: host.verdictOf(score), feedback: scriptOut.feedback, details: scriptOut.details, suggested: sched.suggestRating(score, cfg), grader: { kind: "script", ms: Date.now() - t0 } };
        }
      } else {
        const ai = host.engine.settings().ai;
        const images = ("vision" in g && !!g.vision) || !!(answer && typeof answer === "object" && "image" in answer && answer.image);
        if (opts.noAi || !host.engine.gradingReady(host.verdictProvider(ai, images, !!prep.retry?.when), images)) {
          grade = { score: null, verdict: "ungraded", suggested: null, grader: { kind: "self" }, selfReview: true };
        } else {
          const ctx = host.gradingContext(c, prep, answer);
          // A failed decision can fall back to chat. Never hand it an unavailable or unconsented fallback.
          const settings = !images && ai.decision && !host.engine.gradingReady(ai.feedback) ? { ...ai, feedback: null } : ai;
          const v = await aiVerdict(settings, ctx, host.aiRun({ vision: images }));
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
export function storeAnswer(host: GradingHost, answer: unknown, cardId: number): unknown {
  return storeAnswerMedia(host.engine.mediaDir, answer, cardId);
}

export function loadAnswer(host: GradingHost, stored: unknown): unknown {
  return loadAnswerMedia(host.engine.mediaDir, stored);
}

/** Writes AI feedback for an attempt (on demand, or right after an AI verdict). */
export async function feedback(host: GradingHost, attemptId: number, opts: { noAi?: boolean } = {}) {
  const a = host.engine.db.get("SELECT * FROM attempts WHERE id = ?", attemptId);
  if (!a) throw new EtudeError(`unknown attempt ${attemptId}`, 404);
  const grade = parse<StudyGrade>(a.grade, {} as StudyGrade);
  if (grade.feedback) return { feedback: grade.feedback, cached: true };
  if (opts.noAi || grade.noAi || grade.selfReview) throw new EtudeError("AI feedback is off for this attempt", 403);
  const c = host.cardWithDeck(a.card_id);
  const adapt = grade.adaptive ? host.engine.adaptContext(a.card_id, grade.adaptive.asOf, { placement: grade.adaptive.placement }) : null;
  const prep = host.engine.prepare(c.item_id, c.face, a.seed, adapt);
  // An adaptive card's state has moved on since: describe the view that was actually shown.
  if (grade.adaptive) prep.view = parse(a.view, prep.view);
  const answer = host.loadAnswer(parse(a.answer, null));
  const ctx = host.gradingContext(c, prep, answer);
  ctx.verdict = grade.verdict;
  ctx.score = grade.score;
  let out;
  try {
    const ai = host.engine.settings().ai;
    host.requireGradingProvider(host.feedbackProvider(ai, !!ctx.answerImage), !!ctx.answerImage);
    out = await aiFeedback(ai, ctx, host.aiRun());
  } catch (e) {
    if (e instanceof AiError) throw new EtudeError(`feedback failed: ${e.message}`, 502);
    throw e;
  }
  grade.feedback = out.feedback;
  grade.grader = { ...grade.grader, model: grade.grader.model ? `${grade.grader.model} + ${out.model}` : out.model, cost: (grade.grader.cost ?? 0) + (out.cost ?? 0) };
  host.engine.db.run("UPDATE attempts SET grade = ? WHERE id = ?", json(grade), attemptId);
  return { feedback: out.feedback, model: out.model, ms: out.ms, cost: out.cost };
}

/** Grades a fixed sample answer with the configured providers, to check keys and models. */
export async function testAi(host: GradingHost) {
  const ctx: GradingContext = {
    card: [
      { label: "prompt", text: "What does HTTP stand for?" },
      { label: "reference (hidden from the student)", text: "HyperText Transfer Protocol" },
    ],
    instructions: [],
    answerText: "hypertext transfer protocol",
    answerImage: null,
  };
  const ai = host.engine.settings().ai;
  const out: Record<string, unknown> = {};
  try {
    host.requireGradingProvider(host.verdictProvider(ai, false, false));
    const v = await aiVerdict(host.engine.gradingReady(ai.feedback) ? ai : { ...ai, feedback: null }, ctx, host.aiRun());
    out.verdict = v;
    ctx.verdict = v.verdict;
    ctx.score = v.score;
  } catch (e) {
    out.verdictError = (e as Error).message;
  }
  try {
    host.requireGradingProvider(ai.feedback);
    out.feedback = await aiFeedback(ai, ctx, host.aiRun());
  } catch (e) {
    out.feedbackError = (e as Error).message;
  }
  return out;
}

export type AiTestCandidateProvider = "anthropic" | "openai" | "gemini" | "openrouter" | "local";

export interface AiTestCandidate {
  provider: AiTestCandidateProvider;
  apiKey?: string;
  model?: string;
  baseUrl?: string;
}

export interface CandidateTestAccess {
  requireAiConsent: boolean;
  settings(): { aiConsent: Record<string, string>; ai: AiSettings };
}

const CANDIDATE_PROVIDERS = new Set<string>(["anthropic", "openai", "gemini", "openrouter", "local"]);
const CANDIDATE_KEYS = new Set<string>(["provider", "apiKey", "model", "baseUrl"]);
const OPENROUTER_CHAT_URL = "https://openrouter.ai/api/v1/chat/completions";
const OPENROUTER_HOST = "openrouter.ai";

function checkCandidateUrl(raw: string, expectedHost: string | null): string {
  if (expectedHost === null) {
    const normalized = normalizeChatCompletionsUrl(raw);
    if (!isLocalUrl(normalized)) throw new EtudeError("local provider only allows loopback URLs (localhost / 127.0.0.1)", 400);
    const parsed = new URL(normalized);
    if (parsed.username || parsed.password) throw new EtudeError("baseUrl must not include credentials", 400);
    return normalized;
  }
  const trimmed = raw.trim();
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new EtudeError("baseUrl must be a valid http(s) URL", 400);
  }
  if (parsed.username || parsed.password) throw new EtudeError("baseUrl must not include credentials", 400);
  if (isLocalUrl(trimmed)) return trimmed;
  if (parsed.protocol === "https:" && parsed.hostname.toLowerCase() === expectedHost) return trimmed;
  throw new EtudeError(`baseUrl must match ${expectedHost} or a loopback URL`, 400);
}

function redactSecret(text: string, secret: string): string {
  return secret.length >= 6 ? text.replaceAll(secret, "[redacted]") : text;
}

/**
 * Dry-run probes a candidate provider + API key BEFORE persisting `.env`, settings, or profile brain.
 * Enforces SSRF/local-URL guards and AI consent without mutating process.env or SQLite.
 */
export async function testAiCandidate(access: CandidateTestAccess, raw: Record<string, unknown>): Promise<Record<string, unknown>> {
  for (const key of Object.keys(raw)) {
    if (!CANDIDATE_KEYS.has(key)) throw new EtudeError(`unknown field "${key}"`, 400);
  }
  const provider = raw.provider;
  if (typeof provider !== "string" || !CANDIDATE_PROVIDERS.has(provider)) {
    throw new EtudeError("provider must be anthropic, openai, gemini, openrouter, or local", 400);
  }
  for (const field of ["apiKey", "model", "baseUrl"] as const) {
    if (raw[field] !== undefined && typeof raw[field] !== "string") {
      throw new EtudeError(`${field} must be text`, 400);
    }
  }
  const apiKey = typeof raw.apiKey === "string" ? raw.apiKey.trim() : "";
  if (/[\r\n\0]/.test(apiKey)) throw new EtudeError("a key can't contain line breaks", 400);
  const rawModel = typeof raw.model === "string" ? raw.model.trim() : "";
  const rawBaseUrl = typeof raw.baseUrl === "string" ? raw.baseUrl.trim() : "";

  let protocol: "anthropic" | "openai-chat";
  let url: string;
  let model: string;

  if (provider === "local") {
    if (!rawBaseUrl) throw new EtudeError("baseUrl is required for local provider", 400);
    url = checkCandidateUrl(rawBaseUrl, null);
    if (!rawModel) throw new EtudeError("model is required for local provider", 400);
    model = rawModel;
    protocol = "openai-chat";
  } else if (provider === "openrouter") {
    if (!apiKey) throw new EtudeError("apiKey is required", 400);
    url = rawBaseUrl ? checkCandidateUrl(rawBaseUrl, OPENROUTER_HOST) : OPENROUTER_CHAT_URL;
    const defaultModel = DEFAULT_AI.feedback?.kind === "openai-chat" ? DEFAULT_AI.feedback.model : "deepseek/deepseek-v4.1-flash-1017";
    model = rawModel || defaultModel;
    protocol = "openai-chat";
  } else {
    const spec = directProviderById(provider)!;
    if (!apiKey) throw new EtudeError("apiKey is required", 400);
    url = rawBaseUrl ? checkCandidateUrl(rawBaseUrl, spec.host) : spec.url;
    model = rawModel || spec.defaultModel;
    protocol = spec.kind;
  }

  const consentId = aiProviderId({ kind: protocol, url });
  if (access.requireAiConsent && consentId && !access.settings().aiConsent[consentId]) {
    return { feedbackError: `Etude needs your OK before it sends cards and answers to ${aiProviderName(consentId)}.` };
  }

  const system = "Write concise feedback in English confirming whether the student answer matches the reference.";
  const user = "## Prompt\nWhat does HTTP stand for?\n\n## Reference\nHyperText Transfer Protocol\n\n## Student answer\nhypertext transfer protocol";
  const timeoutMs = 30_000;
  const t0 = Date.now();
  try {
    const reqInit: RequestInit =
      protocol === "anthropic"
        ? {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "anthropic-version": ANTHROPIC_VERSION,
              ...(apiKey ? { "x-api-key": apiKey } : {}),
            },
            body: JSON.stringify({ model, max_tokens: 64, temperature: 0.3, system, messages: [{ role: "user", content: user }] }),
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
          }
        : {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "X-Title": "Etude",
              ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
            },
            body: JSON.stringify({
              model,
              max_tokens: 64,
              temperature: 0.3,
              messages: [
                { role: "system", content: system },
                { role: "user", content: user },
              ],
            }),
            redirect: "manual",
            signal: AbortSignal.timeout(timeoutMs),
          };
    const res = await fetch(url, reqInit);
    const text = await res.text();
    if (!res.ok) return { feedbackError: `HTTP ${res.status}: ${redactSecret(text.slice(0, 300), apiKey)}` };
    let reply: { model?: string; content?: { type?: string; text?: string }[]; choices?: { message?: { content?: string } }[] };
    try {
      reply = JSON.parse(text) as typeof reply;
    } catch {
      return { feedbackError: `bad JSON from provider: ${redactSecret(text.slice(0, 200), apiKey)}` };
    }
    const content =
      protocol === "anthropic"
        ? Array.isArray(reply?.content)
          ? reply.content.filter((b) => b?.type === "text" && typeof b.text === "string").map((b) => b.text).join("").trim()
          : ""
        : String(reply?.choices?.[0]?.message?.content ?? "").trim();
    if (!content) return { feedbackError: "language model returned no text" };
    return { feedback: { feedback: content, model: reply.model ?? model, ms: Date.now() - t0 } };
  } catch (e) {
    const err = e as { name?: string; message?: string };
    const msg = err?.name === "TimeoutError" ? `timed out after ${timeoutMs} ms` : String(err?.message ?? e);
    return { feedbackError: redactSecret(msg, apiKey) };
  }
}
