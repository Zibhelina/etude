import type { Row } from "./db.ts";
import { EtudeError } from "./errors.ts";
import type { CardTypeDef, SchedulerDef, Preset, PresetConfig } from "./model.ts";
import { TYPE_ID } from "./types.ts";
import * as sched from "./scheduler.ts";
import { fitWeights, MIN_REVIEWS, OptimizerMissing } from "./optimize.ts";
import { deckParts, parse } from "./util.ts";
import type { Settings } from "./engine-settings.ts";
import type { ConfigCapabilities, StoredType, WeightsSource, OptimizeResult } from "./engine-contracts.ts";

export interface ConfigHost {
  engine: ConfigCapabilities;
  checkSchedulerRef(config: Partial<PresetConfig> | undefined): void;
  defaultPresetLayer(): Partial<PresetConfig>;
  deckRead(): DeckRead | undefined;
  configLayers(deckName: string, opts?: { excludeOwn?: boolean; excludePreset?: boolean }): Partial<PresetConfig>[];
  typeSchedulerLayer(typeId: string): Partial<PresetConfig> | null;
  scriptFor(cfg: PresetConfig): SchedulerDef | null;
  replayCards(cards: Row[]): { rescheduled: number };
}

const json = (v: unknown) => JSON.stringify(v ?? null);

export const normDeck = (name: string) => deckParts(String(name ?? "").replace(/\u0000/g, "")).join("::");

export interface DeckReadAccess {
  withDeckRead<T>(fn: () => T): T;
}

/** Single-deck results can use indexed lookups without loading the entire collection. */
export function withResultDecks<T>(access: DeckReadAccess, rows: readonly { deck: string }[], read: () => T): T {
  return rows.some((r) => r.deck !== rows[0].deck) ? access.withDeckRead(read) : read();
}

/** Script definitions depend on the scheduler id alone, even across types and presets. */
export function scriptReader(host: Pick<ConfigHost, "scriptFor">) {
  const scripts = new Map<string, SchedulerDef | null>();
  return (cfg: PresetConfig) => {
    if (!scripts.has(cfg.scheduler)) scripts.set(cfg.scheduler, host.scriptFor(cfg));
    return scripts.get(cfg.scheduler)!;
  };
}

export interface DeckRead {
  stamp: string;
  settings?: Settings;
  decks?: Map<string, Row>;
  presets?: Map<string, Row>;
  seenDecks?: Map<string, Row | null>;
  seenPresets?: Map<string, Row | null>;
  configs: Map<string, PresetConfig>;
  types: Map<string, StoredType>;
}

export function listPresets(host: ConfigHost): Preset[] {
  return host.engine.db.all("SELECT * FROM presets ORDER BY name").map((r) => ({ id: r.id, name: r.name, config: parse(r.config, {}) }));
}

export function preset(host: ConfigHost, id: string): Preset {
  const r = host.engine.db.get("SELECT * FROM presets WHERE id = ?", id);
  if (!r) throw new EtudeError(`unknown preset "${id}"`, 404);
  return { id: r.id, name: r.name, config: parse(r.config, {}) };
}

export function savePreset(host: ConfigHost, p: Preset): Preset {
  if (!TYPE_ID.test(p.id ?? "")) throw new EtudeError("preset id must be a lowercase slug");
  const e = sched.validateConfig(p.config ?? {});
  if (e.length) throw new EtudeError(e.join("; "));
  host.checkSchedulerRef(p.config);
  host.engine.db.run(
    "INSERT INTO presets (id, name, config) VALUES (?, ?, ?) ON CONFLICT(id) DO UPDATE SET name = excluded.name, config = excluded.config",
    p.id,
    p.name || p.id,
    json(p.config ?? {}),
  );
  return host.engine.preset(p.id);
}

/** Deletes a preset nobody uses. Decks (archived ones too) must be moved off it first. */
export function deletePreset(host: ConfigHost, id: string) {
  host.engine.preset(id);
  const used = host.engine.db.all("SELECT name FROM decks WHERE preset_id = ? ORDER BY name", id);
  if (used.length) throw new EtudeError(`preset "${id}" is used by ${used.length} deck(s): ${used.slice(0, 5).map((d) => d.name).join(", ")}${used.length > 5 ? ", …" : ""}`, 409);
  host.engine.db.run("DELETE FROM presets WHERE id = ?", id);
}

/** Collection-wide scheduling defaults: built-in defaults layered with Settings' scheduling knobs. */
export function defaultPreset(host: ConfigHost): PresetConfig {
  return sched.resolveConfig(host.defaultPresetLayer());
}

export function defaultPresetLayer(host: ConfigHost): Partial<PresetConfig> {
  const s = host.engine.settings();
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
export function configFor(host: ConfigHost, deckName: string, opts: { excludeOwn?: boolean; excludePreset?: boolean } = {}): PresetConfig {
  const read = host.deckRead();
  const cache = !opts.excludeOwn && !opts.excludePreset ? read?.configs : undefined;
  const hit = cache?.get(deckName);
  if (hit) return hit;
  const cfg = sched.resolveConfig(...host.configLayers(deckName, opts));
  cache?.set(deckName, cfg);
  return cfg;
}

/**
 * A card's settings: its deck's, with its type's preferred scheduler underneath, so the type's
 * choice applies only when no deck layer (its own, its preset's or a parent's) sets `scheduler`.
 */
export function cardConfig(host: ConfigHost, deckName: string, typeId: string): PresetConfig {
  const layers = host.configLayers(deckName);
  if (layers.some((l) => l.scheduler !== undefined)) return sched.resolveConfig(...layers);
  return sched.resolveConfig(host.typeSchedulerLayer(typeId), ...layers);
}

export function typeSchedulerLayer(host: ConfigHost, typeId: string): Partial<PresetConfig> | null {
  let def: CardTypeDef;
  try {
    def = host.engine.type(typeId);
  } catch {
    return null;
  }
  return def.scheduler ? { scheduler: def.scheduler, ...(def.schedulerOptions ? { schedulerOptions: def.schedulerOptions } : {}) } : null;
}

export function configLayers(host: ConfigHost, deckName: string, opts: { excludeOwn?: boolean; excludePreset?: boolean } = {}): Partial<PresetConfig>[] {
  const read = host.deckRead();
  // A single-deck read can turn out to span a large subtree. Promote it once.
  if (read && !read.decks && read.configs.size >= 4) {
    read.decks = new Map(host.engine.db.all("SELECT * FROM decks").map((r) => [r.name, r]));
    read.presets = new Map(host.engine.db.all("SELECT id, config FROM presets").map((r) => [r.id, r]));
  }
  const parts = deckParts(deckName);
  const layers: Partial<PresetConfig>[] = [host.defaultPresetLayer()];
  for (let i = 1; i <= parts.length; i++) {
    const name = parts.slice(0, i).join("::");
    let r: Row | undefined;
    if (read?.decks) r = read.decks.get(name);
    else if (read) {
      read.seenDecks ??= new Map();
      if (read.seenDecks.has(name)) r = read.seenDecks.get(name) ?? undefined;
      else {
        r = host.engine.db.get("SELECT preset_id, config FROM decks WHERE name = ?", name);
        read.seenDecks.set(name, r ?? null);
      }
    } else r = host.engine.db.get("SELECT preset_id, config FROM decks WHERE name = ?", name);
    if (!r) continue;
    const own = i === parts.length;
    if (r.preset_id && !(own && opts.excludePreset)) {
      let p: Row | undefined;
      if (read?.presets) p = read.presets.get(r.preset_id);
      else if (read) {
        read.seenPresets ??= new Map();
        if (read.seenPresets.has(r.preset_id)) p = read.seenPresets.get(r.preset_id) ?? undefined;
        else {
          p = host.engine.db.get("SELECT config FROM presets WHERE id = ?", r.preset_id);
          read.seenPresets.set(r.preset_id, p ?? null);
        }
      } else p = host.engine.db.get("SELECT config FROM presets WHERE id = ?", r.preset_id);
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

/**
 * Where a deck's FSRS weights come from: the last preset or deck, root first, that sets them.
 * When none does, the deck shares the weights of its nearest preset (the defaults until that preset gets some).
 */
export function weightsSource(host: ConfigHost, deckName: string): WeightsSource {
  const parts = deckParts(deckName);
  let source: WeightsSource | null = null;
  let nearest: string | null = null;
  for (let i = 1; i <= parts.length; i++) {
    const name = parts.slice(0, i).join("::");
    const r = host.engine.db.get("SELECT preset_id, config FROM decks WHERE name = ?", name);
    if (!r) continue;
    if (r.preset_id) {
      nearest = r.preset_id;
      const p = host.engine.db.get("SELECT config FROM presets WHERE id = ?", r.preset_id);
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
export async function optimizeWeights(host: ConfigHost, target: { preset: string } | { deck: string }, opts: { apply?: boolean; reschedule?: boolean } = {}) {
  let source: WeightsSource;
  if ("preset" in target) {
    host.engine.preset(target.preset);
    source = { kind: "preset", id: target.preset };
  } else source = host.engine.weightsSource(host.engine.deck(target.deck).name);
  if (source.kind === "defaults") throw new EtudeError("this deck uses no preset and no weights of its own: attach a preset first (etude deck preset)");
  const key = JSON.stringify(source);
  const decks = host.engine.db
    .all<{ id: number; name: string }>("SELECT id, name FROM decks ORDER BY name")
    .filter((d) => JSON.stringify(host.engine.weightsSource(d.name)) === key && !host.scriptFor(host.engine.configFor(d.name)));
  const fsrsOf = new Map<string, boolean>();
  const onFsrs = (deck: string, type: string) => {
    const key = `${deck}\0${type}`;
    if (!fsrsOf.has(key)) fsrsOf.set(key, !host.scriptFor(host.engine.cardConfig(deck, type)));
    return fsrsOf.get(key)!;
  };
  if (!decks.length) throw new EtudeError(`no FSRS deck takes its weights from ${source.kind === "preset" ? `preset "${source.id}"` : `deck "${source.name}"`}`);
  const ids = decks.map((d) => d.id);
  const marks = ids.map(() => "?").join(", ");
  const cfg = "deck" in target ? host.engine.configFor(host.engine.deck(target.deck).name) : host.engine.configFor(decks[0].name);
  const ignoreBeforeMs = cfg.optimizeIgnoreBefore ? Date.parse(new Date(cfg.optimizeIgnoreBefore).toISOString()) : null;
  const reviews = host.engine.db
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
      dayStartHour: host.engine.settings().dayStartHour,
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
      const p = host.engine.preset(source.id);
      host.engine.savePreset({ ...p, config: { ...p.config, weights: fit.weights } });
    } else {
      const d = host.engine.deck(source.name);
      host.engine.updateDeck(d.name, { config: { ...d.config, weights: fit.weights } });
    }
    out.applied = true;
    if (opts.reschedule) {
      out.rescheduled = host.replayCards(
        host.engine.db.all(`SELECT c.*, d.name AS deck, i.type, i.created FROM cards c JOIN items i ON i.id = c.item_id JOIN decks d ON d.id = i.deck_id WHERE d.id IN (${marks})`, ...ids)
          .filter((c) => onFsrs(c.deck, c.type)),
      ).rescheduled;
    }
  }
  return out;
}
