import { EtudeError } from "./errors.ts";
import { validateConfig } from "./scheduler.ts";
import { validateScheduler } from "./schedulers.ts";
import { plainLabel } from "./engine-labels.ts";
import { BUILTIN_THEMES, ThemeError, normalizeTheme, type Theme } from "./themes.ts";
import { validateType } from "./types.ts";
import type { CardTypeDef, Item, PresetConfig } from "./model.ts";
import { checkPlugin, matchesMarketPluginHash, pluginHash, type PluginPackage } from "./plugins.ts";
import {
  checkCourse,
  courseHash,
  deriveCourseV2Lessons,
  isStructuredCourse,
  normalizeCourseMedia,
  serializeCourseMedia,
  type CoursePackage,
} from "./courses.ts";

export class MarketError extends EtudeError {}

export const MARKET_KINDS = ["theme", "deck", "type", "plugin", "course"] as const;
export type MarketKind = (typeof MARKET_KINDS)[number];
export const ENTRY_ID = /^[a-z0-9][a-z0-9-]{1,63}$/;

export interface MarketMeta {
  id: string;
  kind: MarketKind;
  name: string;
  description: string;
  author: string;
  tags: string[];
  version: string;
  updated: string;
}

type PackItem = Pick<Item, "id" | "deck" | "type"> & Partial<Pick<Item, "fields" | "tags" | "source" | "notes" | "archived">>;
type PackConfig = { config?: Partial<PresetConfig> };

export interface MarketPack {
  etude: "pack/1";
  name?: string;
  items?: PackItem[];
  types?: CardTypeDef[];
  decks?: (PackConfig & { name: string; description?: string; instructions?: string; preset?: string | null })[];
  presets?: (PackConfig & { id: string; name?: string })[];
}

interface MarketContent {
  theme: Partial<Theme> & { id: string; items?: never };
  plugin: PluginPackage & { hash?: string; items?: never };
  course: CoursePackage & { hash?: string; items?: never };
  deck: MarketPack & { items: PackItem[] };
  type: MarketPack & { types: CardTypeDef[] };
}

export type MarketFile<K extends MarketKind = MarketKind> = {
  [P in K]: MarketMeta & { etudeMarket: 1; kind: P; content: MarketContent[P] };
}[K];

export function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function isMarketKind(kind: unknown): kind is MarketKind {
  return MARKET_KINDS.some((k) => k === kind);
}

export type MarketSummary =
  | { theme: Theme }
  | { decks: string[]; items: number; cards?: number; cardTypes: Record<string, number>; types: { id: string; name: string }[]; watch: boolean; samples: string[] }
  | { types: { id: string; name: string; description: string; grader: string; fields: string[]; assets?: { files: number; bytes: number } }[]; items: number; samples: string[] }
  | { plugin: { id: string; version: string; permissions: string[]; platforms: string[]; hash: string; files: number } }
  | { course: { id: string; subtitle?: string; version: string; lessons: number; units: string[]; lessonTitles: string[]; language?: string; kit?: string; hash: string } };

/** A one-line label for an item, from its first text-like field. */
function sampleOf(item: PackItem): string {
  const f = item?.fields ?? {};
  for (const k of ["prompt", "front", "question", "note", "text", "letter", "title"]) if (typeof f[k] === "string" && f[k].trim()) return plainLabel(f[k]).slice(0, 90);
  const first = Object.values(f).find((v) => typeof v === "string" && v.trim()) as string | undefined;
  return first ? plainLabel(first).slice(0, 90) : "";
}
/** How many asset files a type carries and their decoded size, for the index. */
function assetSummary(t: CardTypeDef): { assets?: { files: number; bytes: number } } {
  const a = t?.assets;
  if (!a || typeof a !== "object" || !Object.keys(a).length) return {};
  const vals = Object.values(a).filter((v): v is string => typeof v === "string");
  return { assets: { files: vals.length, bytes: vals.reduce((n, b) => n + Buffer.byteLength(b, "base64"), 0) } };
}
const samplesOf = (items: PackItem[]) => [...new Set(items.map(sampleOf).filter(Boolean))].slice(0, 3);

export interface IndexEntry extends MarketMeta {
  path: string;
  bytes: number;
  /** Optional picture of the entry in use, `covers/<kind>s/<id>.<webp|png|jpg>`. */
  cover?: string;
  /** Ordered screenshots and optional silent preview clips, discovered by market index. */
  media?: string[];
  /** Catalogs predating previews omit the summary. */
  summary?: MarketSummary;
}

export interface MarketIndex {
  etude: "market/1";
  generated: string;
  repo: string;
  entries: IndexEntry[];
}

export const entryPath = (kind: MarketKind, id: string) => `entries/${kind}s/${id}.json`;

const text = (x: unknown): x is string => typeof x === "string";
const optionalText = (x: unknown) => x === undefined || text(x);
const strings = (x: unknown): x is string[] => Array.isArray(x) && x.every(text);
const count = (x: unknown) => typeof x === "number" && Number.isSafeInteger(x) && x >= 0;

function themeFields(t: Record<string, unknown>) {
  return text(t.id) && optionalText(t.name) && optionalText(t.css) && optionalText(t.base) &&
    (t.scheme === undefined || t.scheme === "light" || t.scheme === "dark") &&
    (t.vars === undefined || (isRecord(t.vars) && Object.values(t.vars).every(text))) &&
    (t.pair === undefined || (isRecord(t.pair) && text(t.pair.light) && text(t.pair.dark)));
}

function validSummary(kind: MarketKind, s: unknown): s is MarketSummary {
  if (!isRecord(s)) return false;
  if (kind === "theme") {
    const t = s.theme;
    return isRecord(t) && themeFields(t) && text(t.name) && t.scheme !== undefined && t.vars !== undefined;
  }
  if (kind === "plugin") {
    const p = s.plugin;
    return isRecord(p) && text(p.id) && text(p.version) && text(p.hash) && strings(p.permissions) && strings(p.platforms) && count(p.files);
  }
  if (kind === "course") {
    const c = s.course;
    return isRecord(c) && text(c.id) && text(c.version) && text(c.hash) && count(c.lessons) && strings(c.units) && strings(c.lessonTitles) &&
      optionalText(c.subtitle) && optionalText(c.language) && optionalText(c.kit);
  }
  if (!count(s.items) || !strings(s.samples) || !Array.isArray(s.types)) return false;
  if (!s.types.every((t: unknown) => isRecord(t) && text(t.id) && text(t.name) && (kind === "deck" ||
    (text(t.description) && text(t.grader) && strings(t.fields) &&
      (t.assets === undefined || (isRecord(t.assets) && count(t.assets.files) && count(t.assets.bytes))))))) return false;
  return kind === "type" || (strings(s.decks) && isRecord(s.cardTypes) && Object.values(s.cardTypes).every(count) && typeof s.watch === "boolean" && (s.cards === undefined || count(s.cards)));
}

function isIndexEntry(x: unknown): x is IndexEntry {
  return isRecord(x) && isMarketKind(x.kind) && text(x.id) && ENTRY_ID.test(x.id) &&
    text(x.name) && text(x.description) && text(x.author) && text(x.version) && text(x.updated) && strings(x.tags) &&
    text(x.path) && (!x.path || x.path === entryPath(x.kind, x.id)) && count(x.bytes) && optionalText(x.cover) && (x.media === undefined || strings(x.media)) &&
    (x.summary === undefined || validSummary(x.kind, x.summary));
}

export function marketEntryIdentity(entry: Pick<MarketMeta, "kind" | "id">) {
  return entry.kind + ":" + entry.id;
}

export function isMarketIndex(value: unknown): value is MarketIndex {
  return isRecord(value) && value.etude === "market/1" && text(value.generated) && text(value.repo) &&
    Array.isArray(value.entries) && value.entries.every(isIndexEntry) &&
    new Set(value.entries.map(marketEntryIdentity)).size === value.entries.length;
}

/** Default only omitted legacy metadata. Malformed values still fail validation. */
export function parseMarketIndex(raw: unknown): MarketIndex | null {
  if (!isRecord(raw) || raw.etude !== "market/1" || !Array.isArray(raw.entries)) return null;
  const entries: IndexEntry[] = [];
  const seen = new Set<string>();
  for (const x of raw.entries as unknown[]) {
    if (!isRecord(x) || !isMarketKind(x.kind) || !text(x.id)) return null;
    const entry = { name: x.id, description: "", author: "", tags: [], version: "1", updated: "", bytes: 0, path: entryPath(x.kind, x.id), ...x };
    if (!isIndexEntry(entry)) return null;
    const key = marketEntryIdentity(entry);
    if (seen.has(key)) throw new MarketError(`index.json contains a duplicate ${entry.kind} "${entry.id}"`);
    seen.add(key);
    entries.push(entry);
  }
  const { generated = "", repo = "" } = raw;
  return text(generated) && text(repo) ? { etude: "market/1", generated, repo, entries } : null;
}

function packConfig(value: unknown) {
  if (value === undefined) return true;
  if (!isRecord(value) || (value.deadline != null && !text(value.deadline)) || value.weights === null) return false;
  if (["enableShortTerm", "enableFuzz", "autoApply"].some((key) => value[key] !== undefined && typeof value[key] !== "boolean")) return false;
  const rate = value.autoRate;
  if (rate !== undefined && (!isRecord(rate) || !Number.isFinite(rate.good) || !Number.isFinite(rate.hard))) return false;
  return validateConfig(value).length === 0;
}

/** Problems with an entry file's shape and content (empty when it's fine). Doesn't touch a database. */
function entryErrors(file: unknown): string[] {
  const errors: string[] = [];
  if (!isRecord(file)) return ["an entry must be a JSON object"];
  if (file.etudeMarket !== 1) errors.push('expected "etudeMarket": 1');
  if (!isMarketKind(file.kind)) errors.push(`kind must be one of ${MARKET_KINDS.join(", ")}`);
  if (typeof file.id !== "string" || !ENTRY_ID.test(file.id)) errors.push("id must be a lowercase slug (a-z, 0-9, -), 2 to 64 characters");
  if (typeof file.name !== "string" || !file.name.trim()) errors.push("name is required");
  else if (file.name.length > 80) errors.push("name is longer than 80 characters");
  if (file.description !== undefined && typeof file.description !== "string") errors.push("description must be text");
  if (typeof file.description === "string" && file.description.length > 2000) errors.push("description is longer than 2000 characters");
  if (typeof file.author !== "string" || !file.author.trim()) errors.push("author is required");
  if (file.tags !== undefined && (!Array.isArray(file.tags) || file.tags.some((t: unknown) => typeof t !== "string" || t.length > 32) || file.tags.length > 12)) errors.push("tags must be a list of at most 12 short words");
  if (file.updated !== undefined && typeof file.updated !== "string") errors.push("updated must be text");
  if (file.version !== undefined && typeof file.version !== "string") errors.push("version must be text");
  const c = file.content;
  if (!isRecord(c)) {
    errors.push("content is required");
    return errors;
  }
  if (file.kind !== "deck" && file.kind !== "type" && c.items !== undefined) errors.push("unexpected content.items");
  if ((file.kind === "plugin" || file.kind === "course") && !optionalText(c.hash)) errors.push("content.hash must be text");
  if (file.kind === "theme") {
    if (!themeFields(c)) errors.push("invalid theme fields");
    try {
      const { removed } = normalizeTheme(c);
      if (removed.length) errors.push(`theme CSS has remote references that would be removed: ${removed.join(", ")}`);
    } catch (e) {
      errors.push(`theme: ${e instanceof ThemeError ? e.message : String(e)}`);
    }
    if (BUILTIN_THEMES.some((t) => t.id === c.id)) errors.push(`theme id "${c.id}" is a built-in theme; pick another`);
  } else if (file.kind === "deck" || file.kind === "type") {
    if (c.etude !== "pack/1") errors.push('content must be an Etude pack ("etude": "pack/1")');
    if (!optionalText(c.name)) errors.push("content.name must be text");
    if (c.items !== undefined && !Array.isArray(c.items)) errors.push("content.items must be a list");
    if (c.types !== undefined && !Array.isArray(c.types)) errors.push("content.types must be a list");
    const items: unknown[] = Array.isArray(c.items) ? c.items : [];
    const types: unknown[] = Array.isArray(c.types) ? c.types : [];
    for (const [i, item] of items.entries()) {
      if (!isRecord(item) || typeof item.id !== "string" || typeof item.type !== "string" || typeof item.deck !== "string" ||
          (item.fields !== undefined && !isRecord(item.fields))) errors.push(`content.items[${i}] must be an item with id, type and deck`);
      else {
        if (item.tags !== undefined && !strings(item.tags)) errors.push(`content.items[${i}].tags must be a list of strings`);
        if (!optionalText(item.source) || !optionalText(item.notes) || (item.archived !== undefined && typeof item.archived !== "boolean"))
          errors.push(`content.items[${i}] has invalid source, notes or archived state`);
      }
    }
    if (c.decks !== undefined && (!Array.isArray(c.decks) || !c.decks.every((d: unknown) => isRecord(d) && text(d.name) &&
      optionalText(d.description) && optionalText(d.instructions) && (d.tags === undefined || strings(d.tags)) &&
      (d.preset === null || optionalText(d.preset)) && packConfig(d.config))))
      errors.push("content.decks must be a list of named decks with valid settings");
    if (c.presets !== undefined && (!Array.isArray(c.presets) || !c.presets.every((p: unknown) =>
      isRecord(p) && text(p.id) && optionalText(p.name) && packConfig(p.config)))) errors.push("content.presets must be a list of presets");
    if (c.tags !== undefined && (!Array.isArray(c.tags) || !c.tags.every((t: unknown) =>
      isRecord(t) && text(t.name) && optionalText(t.instructions) && optionalText(t.description)))) errors.push("content.tags must be a list of named tags");
    if (c.schedulers !== undefined) {
      if (!Array.isArray(c.schedulers)) errors.push("content.schedulers must be a list of schedulers");
      else for (const [i, scheduler] of c.schedulers.entries()) {
        for (const error of validateScheduler(scheduler)) errors.push(`content.schedulers[${i}].${error}`);
      }
    }
    if (c.mediaFiles !== undefined && (!isRecord(c.mediaFiles) || !Object.values(c.mediaFiles).every(text))) errors.push("content.mediaFiles must map names to data");
    for (const t of types) {
      const te = validateType(t);
      if (te.length) errors.push(`type ${isRecord(t) && text(t.id) ? t.id : "?"}: ${te.join("; ")}`);
    }
    if (file.kind === "deck" && !items.length) errors.push("a deck needs at least one item");
    if (file.kind === "type" && !types.length) errors.push("a card type entry needs at least one type in content.types");
  } else if (file.kind === "plugin") {
    const pe = checkPlugin(c);
    if (pe.length) errors.push(...pe.map((x) => `plugin: ${x}`));
    else if (isRecord(c.manifest) && c.manifest.id !== file.id) errors.push(`plugin manifest.id "${c.manifest.id}" must match entry id "${file.id}"`);
    if (c.hash !== undefined && typeof c.hash === "string" && pe.length === 0) {
      const actual = pluginHash(file.content as PluginPackage);
      if (!matchesMarketPluginHash(actual, c.hash)) errors.push(`plugin hash mismatch (manifest/files changed since hash was computed)`);
    }
  } else if (file.kind === "course") {
    const ce = checkCourse(c);
    if (ce.length) errors.push(...ce.map((x) => `course: ${x}`));
    else if (isRecord(c.manifest) && c.manifest.id !== file.id) errors.push(`course manifest.id "${c.manifest.id}" must match entry id "${file.id}"`);
    if (c.hash !== undefined && typeof c.hash === "string" && ce.length === 0) {
      const actual = courseHash(file.content as CoursePackage);
      if (c.hash !== actual) errors.push(`course hash mismatch (manifest/html changed since hash was computed)`);
    }
  }
  return errors;
}

export function checkEntry(file: unknown): string[] {
  try {
    return entryErrors(file);
  } catch (err) {
    // Nested validators may reject malformed JSON values while formatting diagnostics.
    return [`invalid entry: ${err instanceof Error ? err.message : String(err)}`];
  }
}

function checkedFile(file: unknown, errors: string[]): file is MarketFile {
  errors.push(...checkEntry(file));
  return !errors.length && isRecord(file) && strings(file.tags) && text(file.description) && text(file.version) && text(file.updated);
}

export function validateEntry(raw: unknown) {
  if (!isRecord(raw)) return { errors: checkEntry(raw), file: null };
  const { description = "", tags = [], updated = "", version = "1" } = raw;
  const file = { ...raw, description, tags, updated, version: version === "" ? "1" : version };
  const errors: string[] = [];
  if (!checkedFile(file, errors)) return { errors, file: null };
  return { errors, file };
}

export function metaOf(file: MarketFile): MarketMeta {
  return {
    id: file.id,
    kind: file.kind,
    name: file.name.trim(),
    description: (file.description ?? "").trim(),
    author: file.author.trim(),
    tags: (file.tags ?? []).map((t) => t.trim()).filter(Boolean),
    version: file.version || "1",
    updated: file.updated || "",
  };
}

/** What the index says about an entry, so the app can show it without downloading it. */
export function summarize(file: MarketFile): MarketSummary {
  if (file.kind === "theme") return { theme: normalizeTheme(file.content).theme };
  if (file.kind === "plugin") {
    const pkg = file.content;
    return {
      plugin: {
        id: pkg.manifest.id,
        version: pkg.manifest.version,
        permissions: pkg.manifest.permissions,
        platforms: pkg.manifest.platforms,
        hash: pluginHash(pkg),
        files: Object.keys(pkg.files).length,
      },
    };
  }
  if (file.kind === "course") {
    const pkg = file.content;
    const lessons = pkg.manifest.lessons?.length ? pkg.manifest.lessons : isStructuredCourse(pkg.manifest) ? deriveCourseV2Lessons(pkg.manifest) : [];
    const units = isStructuredCourse(pkg.manifest)
      ? pkg.manifest.units.map((u) => `Unit ${u.number} · ${u.title}`)
      : (pkg.manifest.units ?? []);
    const kit = isStructuredCourse(pkg.manifest) ? undefined : pkg.manifest.kit;
    return {
      course: {
        id: pkg.manifest.id,
        ...(pkg.manifest.subtitle ? { subtitle: pkg.manifest.subtitle } : {}),
        version: pkg.manifest.version,
        lessons: lessons.length,
        units,
        lessonTitles: lessons.slice(0, 12).map((l) => l.title),
        ...(pkg.manifest.language ? { language: pkg.manifest.language } : {}),
        ...(kit ? { kit } : {}),
        hash: courseHash(pkg),
      },
    };
  }
  const c = file.content;
  const items = c.items ?? [];
  const types = c.types ?? [];
  if (file.kind === "type") {
    return {
      types: types.map((t) => ({ id: t.id, name: t.name, description: t.description ?? "", grader: t.grader?.kind ?? "self", fields: (t.fields ?? []).map((f) => f.name), ...assetSummary(t) })),
      items: items.length,
      samples: samplesOf(items),
    };
  }
  const cardTypes: Record<string, number> = {};
  for (const it of items) cardTypes[it.type] = (Object.hasOwn(cardTypes, it.type) ? cardTypes[it.type] : 0) + 1;
  const facesByType = new Map<string, number>();
  for (const t of types) {
    if (!t.facesWhen) facesByType.set(t.id, Math.max(1, t.faces?.length ?? 1));
  }
  const canCountCards = items.length > 0 && items.every((it) => facesByType.has(it.type));
  const cards = canCountCards ? items.reduce((sum, it) => sum + (facesByType.get(it.type) ?? 1), 0) : undefined;
  const decks = [...new Set([...(c.decks ?? []).map((d) => d.name), ...items.map((i) => i.deck)])].filter(Boolean).sort();
  const watch = (c.presets ?? []).some((p) => p?.config?.mode === "watch") || (c.decks ?? []).some((d) => d?.config?.mode === "watch");
  return { decks, items: items.length, ...(cards && cards > items.length ? { cards } : {}), cardTypes, types: types.map((t) => ({ id: t.id, name: t.name })), watch, samples: samplesOf(items) };
}

/** Validates and normalizes a course package into Market entry content with deterministic hash and base64 media. */
export function prepareCourseSubmission(
  pkg: CoursePackage,
  idOverride?: string,
): { id: string; content: MarketContent["course"]; name: string; description: string } {
  const ce = checkCourse(pkg);
  if (ce.length) throw new MarketError(`course check failed: ${ce.join("; ")}`);
  const id = idOverride?.trim() || pkg.manifest.id;
  const assets = normalizeCourseMedia(pkg.media);
  const finalPkg: CoursePackage = {
    manifest: { ...pkg.manifest, id },
    html: pkg.html ?? "",
    ...(assets.length ? { media: serializeCourseMedia(assets) } : {}),
  };
  const content: MarketContent["course"] = {
    manifest: finalPkg.manifest,
    html: finalPkg.html ?? "",
    ...(finalPkg.media ? { media: finalPkg.media } : {}),
    hash: courseHash(finalPkg),
  };
  return { id, content, name: finalPkg.manifest.name, description: finalPkg.manifest.description ?? "" };
}
